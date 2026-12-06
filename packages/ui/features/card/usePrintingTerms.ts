import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ipc, type QueryPredicate, type SearchResponse } from "@/lib/ipc";
import { parseQuery } from "@/features/search/queryLanguage";
import { DEBOUNCE_MS, MAX_PAGE_SIZE, searchTerms } from "@/features/search/useCardSearch";

/**
 * The printings modal's text box, read the way every other card search box in this app reads its
 * box — Scryfall's syntax and the app's own (issue #1765).
 *
 * **Two halves, answered in two places, and the split is `useDeckCardQuery`'s.** The deck
 * editor's `Filter this deck` box made this exact cut first (issue #621), and this is the same
 * cut over a different list:
 *
 * - **The free text stays the webview's.** The box has always narrowed on each keystroke to the
 *   printings whose set name, set code, collector number or artist *contains* what was typed
 *   (`printingFilters.ts`' `matchesText`), and that is kept exactly: `alpha` still finds the LEA
 *   printing, `233` its collector number, and plain typing costs no round trip.
 * - **Every typed term is Rust's.** `a:avon`, `s:lea`, `is:foil`, `lang:ja`, `cn>=100`,
 *   `-is:promo`, `(s:lea or s:leb)`, `atag:dragon` and the rest go to `search_cards`, scoped to
 *   this one oracle card, and are answered by the one `filters` SQL the search page, the
 *   collection and the wishlist already share. A second evaluator of them here would be a second
 *   implementation of `is:` and `cn>=` — a client-side dialect, which is the drift
 *   `packages/ui/CLAUDE.md` says the parse/SQL split exists to prevent. Every term a printing can
 *   differ on is a per-row fact there (`collapse: false`), so `a:` and `atag:` really do pick
 *   printings; a term about the *card* (`t:`, `otag:`, `cmc>=`) is the same on every row of this
 *   wall and so passes all of them or none, exactly as it would on Scryfall.
 *
 * **A bare word inside a term is Scryfall's too, not this box's.** `lea or leb` is one `anyOf`
 * whose words Rust matches against the card's name and text, as Scryfall would, so it answers
 * nothing on a card that says neither; `-beta` is a negated name term and passes every printing of
 * a card not called Beta. The substring test is for the plain words *outside* any term. That is
 * the price of not inventing a dialect, and `s:lea or s:leb` is the spelling that says what it
 * means.
 *
 * **The tags need no lookup of their own.** `searchTerms` sends a top-level `atag:`/`otag:` as an
 * `artTag`/`oracleTag` predicate that Rust resolves by name in SQL, so where `useDeckCardQuery`
 * has a `tag_resolve` round trip ahead of its query, this has one request and nothing ahead of it.
 * An unknown name matches nothing, so the wall empties rather than the tag being dropped.
 *
 * **The terms are parsed from the debounced string and the free text from the live one**, so a
 * plain word narrows at once while a term waits out {@link DEBOUNCE_MS} — a query per keystroke
 * of `a:avon` would redraw the wall for `a:a`, `a:av`… on the way. Clearing every term takes
 * effect at once, because a box with no term in it *now* narrows by none whatever the debounced
 * string still says. Until a term's first answer lands the wall is narrowed by the free text
 * alone, and after that the last answer stands while the next is asked (`keepPreviousData`), so
 * the wall does not blink back to whole between two keystrokes.
 *
 * **A refused search fails closed: the wall empties.** This is the one place the choice differs
 * from `useDeckCardQuery`'s query (which falls back to the free text on a refusal) and agrees
 * with its tag lookup (issue #1165), because here the tags ride *in* the search: a refusal that
 * fell open would draw every printing for `atag:dragon`, the tag silently dropped — a wider answer
 * than the reader asked for, which is the one direction a narrowing must never fail in. An empty
 * wall says `No printings match these filters.` beside a live `Reset all`, which is a way out;
 * a wall that quietly ignored the term offers none, because nothing on it says it was ignored.
 */
export interface PrintingTerms {
  /** The free text left once every term is lifted out, trimmed and lowercased — `""` narrows by
   *  nothing. What `filterPrintings` matches against the four fields. */
  needle: string;
  /** The printing ids that answer every typed term, or `null` when no typed term narrows (none
   *  typed, or none answered yet). An empty set is a real answer: nothing matches. */
  matching: ReadonlySet<string> | null;
}

/** No typed term narrows — one frozen value, so the memo below hands back the same object. */
const NO_TERMS: PrintingTerms["matching"] = null;
/** A refused search: nothing is known to match, and one frozen empty set says so. */
const NOTHING: ReadonlySet<string> = Object.freeze(new Set<string>());
/** No predicate typed — one empty list rather than a fresh `[]` per render, so it keys once. */
const NO_PREDICATES: readonly QueryPredicate[] = Object.freeze([]);

/**
 * Every printing of one oracle card that answers `predicates`, by id — as many as `ceiling`.
 *
 * **Swept in pages, because `search_cards` clamps a page at {@link MAX_PAGE_SIZE}** and the wall
 * reads up to `ceiling` (the modal's `PRINTINGS_PAGE`, 1000). The first page says how many there
 * are; the rest are asked together once that is known, so a basic land's 860-odd printings are
 * two round trips deep rather than five. Offset paging is safe here because every `search_cards`
 * order ends in the `c.id` tiebreak (`sorting::order_by`): two pages of one question never
 * overlap or skip a row.
 *
 * **The scope is the modal's own list.** With `oracleId` and the `paperOnly` default,
 * `search_cards` reads `oracle_id = ? AND is_paper = 1` — `card_printings`' `PRINTINGS_WHERE` in
 * `crates/grimoire-core/src/card.rs`, verbatim — so every id answered here is a row the wall can
 * hold, and intersecting the two loses nothing either side.
 *
 * `collapse: false` because the question is per printing (it is the default too, but a fold here
 * would answer one id per card and empty the wall, so it is said out loud). No `text`: the free
 * text is the webview's — see {@link usePrintingTerms}. No `marketplace`: no term's answer moves
 * with it (`usd:` reads the row's own `price_usd`), so it is not in the query key either.
 */
export async function printingIdsMatching(
  oracleId: string,
  predicates: readonly QueryPredicate[],
  ceiling: number,
): Promise<string[]> {
  const request = { oracleId, predicates: [...predicates], collapse: false };
  const ask = (offset: number, limit: number) => ipc.searchCards({ ...request, limit, offset });
  const firstLimit = Math.min(MAX_PAGE_SIZE, ceiling);
  const first = await ask(0, firstLimit);
  const ids = first.items.map((card) => card.id);
  // A short first page is the whole answer.
  if (first.items.length < firstLimit) return ids;
  // `total` is counted no further than 5 000 (`totalIsCapped`), which is far past any ceiling this
  // is handed — so the smaller of the two is the end of the sweep either way, and a first page
  // that already holds every match asks for nothing more.
  const want = Math.min(first.total, ceiling);
  const rest: Promise<SearchResponse>[] = [];
  for (let offset = ids.length; offset < want; offset += MAX_PAGE_SIZE) {
    rest.push(ask(offset, Math.min(MAX_PAGE_SIZE, want - offset)));
  }
  for (const page of await Promise.all(rest)) {
    for (const card of page.items) ids.push(card.id);
  }
  return ids;
}

/**
 * The printings modal's box as `{ needle, matching }` — see {@link PrintingTerms}.
 *
 * `ceiling` is how far the wall itself reads (`AllPrintingsDialog`'s `PRINTINGS_PAGE`), passed in
 * rather than imported because the dialog is the one that owns it, and in the key because two
 * ceilings are two different questions.
 */
export function usePrintingTerms(oracleId: string, input: string, ceiling: number): PrintingTerms {
  const live = useMemo(() => parseQuery(input), [input]);
  const needle = live.text.trim().toLowerCase();
  const liveHasTerms = live.predicates.length > 0 || live.tags.length > 0;

  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(input), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  // `searchTerms` is the wire every chip-less box sends — tags spliced in among the predicates as
  // `artTag`/`oracleTag`, each span dropped so two spellings of one question are one key. Its
  // `text` is ignored on purpose: the free text never leaves the webview.
  const predicates = useMemo(() => searchTerms(debounced).predicates ?? NO_PREDICATES, [debounced]);
  const hasTerms = predicates.length > 0;

  // Under `["card", "printings", oracleId]` beside the wall's own read, so whatever refreshes a
  // card's printings — a card sync, a reset, a collection or wishlist write through `["card"]`
  // — asks this again with it.
  const query = useQuery({
    queryKey: ["card", "printings", oracleId, "terms", ceiling, JSON.stringify(predicates)],
    queryFn: () => printingIdsMatching(oracleId, predicates, ceiling),
    enabled: hasTerms,
    placeholderData: keepPreviousData,
  });

  const answered = query.data;
  const refused = query.isError;
  const matching = useMemo((): PrintingTerms["matching"] => {
    if (!liveHasTerms || !hasTerms) return NO_TERMS;
    if (answered !== undefined) return new Set(answered);
    // Fails closed — see the interface's last paragraph for why this is not the free text alone.
    return refused ? NOTHING : NO_TERMS;
  }, [liveHasTerms, hasTerms, answered, refused]);

  return { needle, matching };
}
