import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import type { SearchRequest } from "@/lib/ipc";

const searchCards = vi.hoisted(() => vi.fn<(req: SearchRequest) => Promise<unknown>>());
vi.mock("@/lib/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ipc")>()),
  ipc: { searchCards },
}));

import { DEBOUNCE_MS, MAX_PAGE_SIZE } from "@/features/search/useCardSearch";
import { printingIdsMatching, usePrintingTerms } from "./usePrintingTerms";

/**
 * One `search_cards` answer: the ids alone, because an id is all the sweep reads of a row, and
 * `total` defaulting to the page's own length — the one-page answer most tests want.
 */
const answer = (ids: string[], total = ids.length) => ({
  items: ids.map((id) => ({ id })),
  total,
  totalIsCapped: false,
});

/**
 * A card with `total` paper printings matching, answered the way `search_cards` pages them: each
 * request gets the slice its `offset`/`limit` name, clamped at {@link MAX_PAGE_SIZE} as Rust's
 * `MAX_LIMIT` clamps it.
 */
function pagedCorpus(total: number) {
  const all = Array.from({ length: total }, (_, i) => `p${i}`);
  return (req: SearchRequest) => {
    const limit = Math.min(req.limit, MAX_PAGE_SIZE);
    return Promise.resolve(answer(all.slice(req.offset, req.offset + limit), total));
  };
}

/** The request of the `n`th call, as the wall's sweep sent it. */
const sent = (n = 0): SearchRequest | undefined => searchCards.mock.calls[n]?.[0];

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  searchCards.mockReset().mockResolvedValue(answer(["b"]));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("printingIdsMatching", () => {
  /**
   * `search_cards` clamps a page at 200 and the wall reads up to 1000, so a card whose matches
   * run past one page is swept — every id collected, the last page asking only for what is left.
   */
  it("sweeps pages of MAX_PAGE_SIZE until it holds every match", async () => {
    searchCards.mockImplementation(pagedCorpus(450));
    const ids = await printingIdsMatching("o1", [], 1000);

    expect(ids).toHaveLength(450);
    expect(new Set(ids).size).toBe(450);
    expect(searchCards.mock.calls.map(([req]) => [req.offset, req.limit])).toEqual([
      [0, 200],
      [200, 200],
      [400, 50],
    ]);
  });

  /** Past the wall's own ceiling there is nothing a match could be drawn on, so it stops there. */
  it("stops at the ceiling the wall reads to", async () => {
    searchCards.mockImplementation(pagedCorpus(1204));
    const ids = await printingIdsMatching("o1", [], 1000);

    expect(ids).toHaveLength(1000);
    expect(searchCards.mock.calls.map(([req]) => req.offset)).toEqual([0, 200, 400, 600, 800]);
  });

  /** A short first page is the whole answer — no second round trip to learn that. */
  it("asks once when the first page is short", async () => {
    searchCards.mockResolvedValue(answer(["a", "b"]));
    expect(await printingIdsMatching("o1", [], 1000)).toEqual(["a", "b"]);
    expect(searchCards).toHaveBeenCalledTimes(1);
  });
});

describe("usePrintingTerms", () => {
  /** Plain words never leave the webview — the half of the box that must stay per keystroke. */
  it("answers free text with no round trip and no narrowing set", async () => {
    const { result } = renderHook(() => usePrintingTerms("o1", "  Christopher  Rush ", 1000), {
      wrapper,
    });
    expect(result.current).toEqual({ needle: "christopher rush", matching: null });
    await new Promise((r) => setTimeout(r, DEBOUNCE_MS + 50));
    expect(searchCards).not.toHaveBeenCalled();
  });

  /**
   * Every typed term is lifted out of the free text and asked of `search_cards` over this one
   * card's printings — a tag as the `artTag` predicate Rust resolves by name, with no lookup ahead
   * of it, and **no `text`**: the words outside a term are the webview's.
   */
  it("sends the typed terms to search_cards over this card, tags included", async () => {
    const { result } = renderHook(
      () => usePrintingTerms("o1", "LEA a:avon atag:dragon -is:promo", 1000),
      { wrapper },
    );
    expect(result.current.needle).toBe("lea");
    await waitFor(() => expect(result.current.matching).toEqual(new Set(["b"])));

    expect(searchCards).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual({
      oracleId: "o1",
      predicates: [
        { field: "artist", op: "colon", value: "avon", negated: false },
        { field: "artTag", op: "colon", value: "dragon", negated: false },
        { field: "is", op: "colon", value: "promo", negated: true },
      ],
      collapse: false,
      limit: MAX_PAGE_SIZE,
      offset: 0,
    });
    expect(sent()).not.toHaveProperty("text");
  });

  /** A group is one term, sent whole — Scryfall's `or`, answered by Rust as one clause. */
  it("sends a parenthesised or as one anyOf term", async () => {
    const { result } = renderHook(() => usePrintingTerms("o1", "(s:lea or s:leb)", 1000), {
      wrapper,
    });
    await waitFor(() => expect(result.current.matching).not.toBeNull());
    expect(sent()?.predicates).toEqual([
      {
        field: "anyOf",
        op: "colon",
        value: "",
        negated: false,
        terms: [
          { field: "setCode", op: "eq", value: "lea", negated: false },
          { field: "setCode", op: "eq", value: "leb", negated: false },
        ],
      },
    ]);
  });

  /** The hook's own sweep: a basic land's matches past the first page all narrow the wall. */
  it("narrows by every page of the answer", async () => {
    searchCards.mockImplementation(pagedCorpus(450));
    const { result } = renderHook(() => usePrintingTerms("o-forest", "is:fullart", 1000), {
      wrapper,
    });
    await waitFor(() => expect(result.current.matching?.size).toBe(450));
    expect(searchCards).toHaveBeenCalledTimes(3);
    expect(result.current.matching?.has("p449")).toBe(true);
  });

  /** A term waits out the debounce, and until its first answer the wall is not narrowed by it. */
  it("does not narrow by a term before the debounce and its answer", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => usePrintingTerms("o1", "s:lea", 1000), { wrapper });
    expect(result.current).toEqual({ needle: "", matching: null });
    expect(searchCards).not.toHaveBeenCalled();
  });

  /** Taking every term out of the box stops narrowing at once, not a debounce later. */
  it("stops narrowing the moment the box holds no term", async () => {
    const { result, rerender } = renderHook(({ text }) => usePrintingTerms("o1", text, 1000), {
      wrapper,
      initialProps: { text: "a:avon" },
    });
    await waitFor(() => expect(result.current.matching).not.toBeNull());
    rerender({ text: "lea" });
    expect(result.current).toEqual({ needle: "lea", matching: null });
  });

  /**
   * A refused search empties the wall rather than dropping the term: `atag:dragon` falling open
   * would draw every printing, a wider answer than the reader asked for and one nothing on the
   * wall would say was wider.
   */
  it("fails closed when the search is refused", async () => {
    searchCards.mockRejectedValue("database is locked");
    const { result } = renderHook(() => usePrintingTerms("o1", "atag:dragon", 1000), {
      wrapper,
    });
    await waitFor(() => expect(result.current.matching).toEqual(new Set()));
  });

  /** The last answer stands while the next term is asked, so the wall does not blink whole. */
  it("keeps the previous answer while a changed term is asked", async () => {
    const { result, rerender } = renderHook(({ text }) => usePrintingTerms("o1", text, 1000), {
      wrapper,
      initialProps: { text: "a:avon" },
    });
    await waitFor(() => expect(result.current.matching).toEqual(new Set(["b"])));

    let settle: (value: ReturnType<typeof answer>) => void = () => {};
    searchCards.mockReturnValue(new Promise((res) => (settle = res)));
    rerender({ text: "a:poole" });
    await waitFor(() => expect(searchCards).toHaveBeenCalledTimes(2));
    expect(result.current.matching).toEqual(new Set(["b"]));

    settle(answer(["a"]));
    await waitFor(() => expect(result.current.matching).toEqual(new Set(["a"])));
  });
});
