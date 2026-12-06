import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import type { CardDetail } from "@/lib/ipc";
import { MARKETPLACES, type MarketplaceId } from "@/lib/marketplace";
import { pricesAsOf } from "@/lib/prices";

const cardDetail = vi.fn();
const cardPrintings = vi.fn();
const cardMeldParts = vi.fn();
const cardHoldings = vi.fn();
const collectionList = vi.fn();
const wishlistList = vi.fn();
const collectionAdd = vi.fn();
const collectionSetQuantity = vi.fn();
const collectionUpdate = vi.fn();
const collectionSetPrinting = vi.fn();
const wishlistAdd = vi.fn();
const wishlistSetQuantity = vi.fn();
const collectionFolderList = vi.fn();
const wishlistFolderList = vi.fn();
const deckIdsPlaying = vi.fn();
const deckList = vi.fn();
const deckFolderList = vi.fn();
const deckGet = vi.fn();
const deckSetCardQuantity = vi.fn();
const deckToCollection = vi.fn();
const deckCardSetLabel = vi.fn();
const deckLabelAll = vi.fn();
const deckLabelCreate = vi.fn();
const deckCategoryCreate = vi.fn();
const deckMoveCard = vi.fn();
const deckSwapPrinting = vi.fn();
const getMarketplace = vi.fn();
const marketplaceFeedStatus = vi.fn();
/**
 * The one command the rail's last row spends, and the only read in this file a reader has to press
 * a button to make.
 *
 * **Answered at the exact shape the real command answers — `{ productId, etchedProductId }`, both
 * nullable — because `ipc.ts` is a hand-written mirror the compiler checks against nothing.** A
 * spy answering something friendlier would let the two finish cases below pass against a modal
 * wired to a command that cannot answer that way.
 */
const cardTcgplayerIds = vi.fn();
/** The home page's Recently viewed recorder — the one write the modal makes on its own. */
const recordRecentCard = vi.fn();
/** `Set deck image` — the rail's one deck write. */
const deckUpdate = vi.fn();

/**
 * The whole IPC surface this modal reaches, and it is a long list because the modal is the one
 * screen that answers every question about a card at once — what it is, what it costs, what the
 * reader holds, and which decks play it.
 *
 * Mocked rather than faked: `packages/fake` sits under `ipc.ts` and is the workbench's, and a
 * unit test that needed a whole database to assert a class name would be a test about the
 * database.
 */
vi.mock("@/lib/ipc", async (original) => ({
  ...(await original<typeof import("@/lib/ipc")>()),
  ipc: {
    cardDetail: (id: string, marketplace: MarketplaceId) => cardDetail(id, marketplace),
    cardPrintings: (oracleId: string, marketplace: MarketplaceId) =>
      cardPrintings(oracleId, marketplace),
    cardMeldParts: (id: string) => cardMeldParts(id),
    cardHoldings: (oracleId: string) => cardHoldings(oracleId),
    collectionList: (query: unknown) => collectionList(query),
    wishlistList: (query: unknown) => wishlistList(query),
    collectionAdd: (entry: unknown) => collectionAdd(entry),
    collectionSetQuantity: (id: number, quantity: number) => collectionSetQuantity(id, quantity),
    // The two writes `Edit` unlocks on a collection copy — its finish and its printing.
    collectionUpdate: (id: number, patch: unknown) => collectionUpdate(id, patch),
    collectionSetPrinting: (id: number, cardId: string) => collectionSetPrinting(id, cardId),
    wishlistAdd: (wish: unknown) => wishlistAdd(wish),
    wishlistSetQuantity: (id: number, quantity: number) => wishlistSetQuantity(id, quantity),
    collectionFolderList: () => collectionFolderList(),
    wishlistFolderList: () => wishlistFolderList(),
    deckIdsPlaying: (keys: readonly string[]) => deckIdsPlaying(keys),
    deckList: () => deckList(),
    deckFolderList: () => deckFolderList(),
    deckGet: (id: number, variant: string, marketplace: MarketplaceId) =>
      deckGet(id, variant, marketplace),
    deckSetCardQuantity: (...args: unknown[]) => deckSetCardQuantity(...args),
    deckToCollection: (...args: unknown[]) => deckToCollection(...args),
    deckCardSetLabel: (...args: unknown[]) => deckCardSetLabel(...args),
    // **The list `deck_get` cannot answer.** `deckLabelList` only ever sees a label some card is
    // wearing, so the picker's own list is this one — see the modal's `labelOptions`.
    deckLabelAll: () => deckLabelAll(),
    deckUpdate: (...args: unknown[]) => deckUpdate(...args),
    deckLabelCreate: (...args: unknown[]) => deckLabelCreate(...args),
    deckCategoryCreate: (...args: unknown[]) => deckCategoryCreate(...args),
    deckMoveCard: (...args: unknown[]) => deckMoveCard(...args),
    // The Printing picker's write where a deck row is behind the modal — the same command
    // `AllPrintingsDialog`'s tiles press, borrowed through `useDeck`'s one definition of it.
    deckSwapPrinting: (...args: unknown[]) => deckSwapPrinting(...args),
    getMarketplace: () => getMarketplace(),
    marketplaceFeedStatus: () => marketplaceFeedStatus(),
    cardTcgplayerIds: (id: string) => cardTcgplayerIds(id),
    recordRecentCard: (cardId: string) => recordRecentCard(cardId),
  },
}));

/**
 * The app's one call that leaves it, faked at the module that owns it —
 * `CardModalRail.test.tsx`'s shape. **Every URL builder around it is left real**, so the two
 * literals below are the strings a reader's browser would be handed rather than ones this file
 * agreed with itself about.
 */
vi.mock("@/lib/externalLinks", async (original) => ({
  ...(await original<typeof import("@/lib/externalLinks")>()),
  openExternal: vi.fn(() => Promise.resolve()),
}));

import { CardDetailModal } from "./CardDetailModal";
import { CardToDeckProvider } from "./cardMenu";
import { ContextMenuProvider } from "@/components/menu/ContextMenuProvider";
import { LAYER } from "@/lib/layers";
import { LABEL_COLORS } from "@/features/decks/labelColors";
import { openExternal } from "@/lib/externalLinks";
import { useNotifications } from "@/lib/notifications";
import { useAppStore } from "@/lib/store";
import { SWEEP_PAGE } from "@/features/transfer/export/scope";

const detail: CardDetail = {
  id: "c1",
  oracleId: "o1",
  name: "Lightning Bolt",
  setCode: "lea",
  setName: "Limited Edition Alpha",
  collectorNumber: "161",
  rarity: "common",
  layout: "normal",
  lang: "en",
  manaCost: "{R}",
  cmc: 1,
  typeLine: "Instant",
  oracleText: "Lightning Bolt deals 3 damage to any target.",
  illustrationId: "art-a",
  artist: "Christopher Rush",
  releasedAt: "1993-08-05",
  legalities: null,
  finishPrices: { nonfoil: 620, foil: null, etched: null },
  finishes: '["nonfoil"]',
  promoTypes: null,
  imageStatus: "highres_scan",
  faces: [],
};

/**
 * The deck row a card can be opened out of — `PaneDeckContext`'s **six** fields. `DeckVariant` is
 * `"live" | "theory"` and `finish: DeckFinish` is required, which is what makes a four-field
 * fixture fail to compile rather than fail at runtime.
 */
const deckRow = {
  deckId: 1,
  categoryId: 2,
  categoryName: "Burn spells",
  cardId: "c1",
  variant: "live",
  finish: null,
} as const;

/** Just enough of a deck for the modal's four deck controls to have something to draw. */
function deckDetail() {
  return {
    deck: { id: 1, name: "Burn", archived: false, folderId: null },
    cards: [
      {
        id: 9,
        cardId: "c1",
        categoryId: 2,
        categoryName: "Burn spells",
        finish: null,
        quantity: 4,
        labelId: null,
      },
    ],
    categories: [
      { id: 2, name: "Burn spells" },
      { id: 3, name: "Lands" },
    ],
    labels: [{ id: 7, name: "Needs testing", color: "gold" }],
  };
}

function renderModal(cardId: string | null = "c1") {
  if (cardId !== null) useAppStore.getState().setSelectedCardId(cardId);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState());
  cardDetail.mockReset().mockResolvedValue(detail);
  cardPrintings.mockReset().mockResolvedValue({ items: [], total: 0 });
  // `[]` is the answer for 116 518 of the 116 590 live rows, and the command never rejects.
  cardMeldParts.mockReset().mockResolvedValue([]);
  // Three zeros is the honest answer about a card nobody holds, and `card_holdings` never
  // rejects — so this is what almost every test in this file wants behind the block.
  cardHoldings.mockReset().mockResolvedValue({ owned: 0, wished: 0, decks: 0 });
  collectionList.mockReset().mockResolvedValue({ items: [], total: 0 });
  wishlistList.mockReset().mockResolvedValue({ items: [], total: 0 });
  collectionAdd.mockReset().mockResolvedValue({ id: 1, quantity: 1 });
  collectionSetQuantity.mockReset().mockResolvedValue({ id: 1, quantity: 2 });
  collectionUpdate.mockReset().mockResolvedValue({ id: 42, quantity: 2, removed: false });
  collectionSetPrinting.mockReset().mockResolvedValue({ id: 42, quantity: 2, removed: false });
  wishlistAdd.mockReset().mockResolvedValue({ id: 1, quantity: 1 });
  wishlistSetQuantity.mockReset().mockResolvedValue({ id: 1, quantity: 2 });
  collectionFolderList.mockReset().mockResolvedValue([]);
  wishlistFolderList.mockReset().mockResolvedValue([]);
  deckIdsPlaying.mockReset().mockResolvedValue([]);
  deckList.mockReset().mockResolvedValue([]);
  deckFolderList.mockReset().mockResolvedValue([]);
  deckGet.mockReset().mockResolvedValue(null);
  deckSetCardQuantity.mockReset().mockResolvedValue({ quantity: 5, removed: false });
  deckToCollection
    .mockReset()
    .mockResolvedValue({ entryId: null, fromDeck: null, deckCardId: null, quantity: 0 });
  deckCardSetLabel.mockReset().mockResolvedValue(undefined);
  deckLabelAll.mockReset().mockResolvedValue([]);
  deckLabelCreate.mockReset().mockResolvedValue({
    id: 8,
    name: "Cut candidate",
    color: "#d9b95c",
    cardCount: 0,
    deckCount: 0,
  });
  deckCategoryCreate.mockReset().mockResolvedValue({ id: 42, name: "Ramp" });
  deckMoveCard.mockReset().mockResolvedValue(42);
  // A plain swap: the pile held no row of the printing that was picked, so nothing folded.
  deckSwapPrinting.mockReset().mockResolvedValue({ folded: false, quantity: 4, finish: null });
  // Nobody has chosen one, which is what a fresh install reads.
  getMarketplace.mockReset().mockResolvedValue("tcgplayer");
  marketplaceFeedStatus.mockReset().mockResolvedValue([]);
  // Both products, so a case naming `etched` can be told apart from one naming `foil` by the id
  // the link lands on rather than only by a query parameter. 333 real printings carry both.
  cardTcgplayerIds.mockReset().mockResolvedValue({ productId: 1174, etchedProductId: 484936 });
  recordRecentCard.mockReset().mockResolvedValue(undefined);
  vi.mocked(openExternal).mockClear();
});

it("names the panel after the card, and puts the type line in the heading with it", async () => {
  renderModal("c1");

  // `Dialog` sets `aria-labelledby` to its own heading, so the modal is addressed by the card
  // rather than by a category word — which is what every `App.test.tsx` query becomes.
  const dialog = await screen.findByRole("dialog", { name: /lightning bolt/i });
  expect(dialog).toBeInTheDocument();
  // The type line is in the *heading* rather than in `Dialog`'s `subtitle`, which is what makes
  // it stack under the name below the fold and sit beside it above one. A subtitle is one
  // truncating line and could not.
  expect(dialog).toHaveAccessibleName(/instant/i);
});

it("hands the caret back to the opener when dismissed", async () => {
  // **Two different functions, and the difference is the caret.** Escape and the ✕ are the reader
  // saying "put me back"; a press on the scrim means they have already moved on, and pulling
  // focus to a tile they are no longer looking at is the app arguing with them. Wiring
  // `onDismiss` at the plain store clear passes every other assertion in this file and fails
  // this one — which is the failure that shipped once and was found by driving the window.
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();

  renderModal("c1");
  await screen.findByRole("dialog");

  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(opener).toHaveFocus();

  opener.remove();
});

it("hides the step chevrons when the walk holds no stop for the open card", async () => {
  // A card reached from a meld relation or a printing swap has no position in any list, and a
  // chevron that cannot say where it would go is worse than no chevron. Satisfied with
  // `flanks: undefined` — `StepChevron` renders `disabled` at the end of a walk by design, and
  // teaching one to vanish would delete that state from the printings modal too.
  useAppStore.setState({ cardWalk: { label: "Search results", stops: [] } });
  renderModal("c1");
  await screen.findByRole("dialog");

  expect(screen.queryByRole("button", { name: /previous/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /next/i })).not.toBeInTheDocument();
});

it("draws a chevron pair when the walk holds a stop for the open card", async () => {
  useAppStore.setState({
    cardWalk: {
      label: "Search results",
      stops: [
        { cardId: "c0", oracleId: "o0", name: "Ancestral Recall", deck: null },
        { cardId: "c1", oracleId: "o1", name: "Lightning Bolt", deck: null },
        { cardId: "c2", oracleId: "o2", name: "Black Lotus", deck: null },
      ],
    },
  });
  renderModal("c1");
  await screen.findByRole("dialog");

  // jsdom's `matchMedia` never matches, so the window reads as having no room for flanks and the
  // pair is drawn in the action row rather than as `Dialog`'s flanks. Either way there are two
  // of them and each names the list it walks.
  expect(
    screen.getByRole("button", { name: /previous card in search results/i }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /next card in search results/i })).toBeInTheDocument();
});

/**
 * A window of a stated width, for the one question this modal asks the window rather than its own
 * box: `useFlankRoom`'s `(min-width: …px)`.
 *
 * `test-setup.ts`'s stub answers `false` to every query, which is why every other case in this
 * file sees the pair in the action row. This one reads the number out of the query, so the cases
 * below pin *where the threshold is* rather than restating the string the source spells.
 *
 * `resize` is a reader dragging the frame: the width moves and every `change` listener hears it,
 * which is the only way `useSyncExternalStore` learns the answer is different.
 */
function stateWindowWidth(px: number) {
  let width = px;
  const listeners = new Set<() => void>();
  const spy = vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        get matches() {
          return width >= Number(/\(min-width:\s*(\d+)px\)/.exec(query)?.[1] ?? Infinity);
        },
        media: query,
        onchange: null,
        addEventListener: (_: string, heard: () => void) => listeners.add(heard),
        removeEventListener: (_: string, heard: () => void) => listeners.delete(heard),
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  );
  return {
    resize(next: number) {
      width = next;
      act(() => listeners.forEach((heard) => heard()));
    },
    restore: () => spy.mockRestore(),
  };
}

/**
 * **Flanks and the two-column rung may never be drawn together**, which is spec §2.1's table read
 * as a rule: two columns keep the chevrons in the action row, three hang them off the panel.
 *
 * Asking for flanks at a 900px *window* broke that at the desktop's own floor. The flank columns
 * are bought off the panel — 56px each, on top of the scrim's 24px — and the container query
 * reads the panel's content box, inside its 1px border. So a flanked panel is 162px narrower than
 * its window and reaches the 900 rung at **1062**, not 900. Measured in the shipped window on
 * 2026-10-03 at 1024×700: an 864px panel on the two-column rung, grid rows `0px 418px`, the
 * printings column **0px** tall and the rail 26px over the footer. jsdom lays nothing out, so
 * what this pins is the decision that caused it.
 */
it.each([1024, 1061])(
  "keeps the chevrons in the action row at a %ipx window, where flanks would cost the third column",
  async (width) => {
    const media = stateWindowWidth(width);
    try {
      walkOfThree();
      renderModal("c1");
      const dialog = await screen.findByRole("dialog");

      const previous = screen.getByRole("button", { name: /previous card in search results/i });
      expect(previous.closest(".right-full")).toBeNull();
      // The scrim reserved no columns, so the panel keeps the whole padded window.
      expect(dialog.parentElement).not.toHaveClass("grid-cols-[3.5rem_minmax(0,1fr)_3.5rem]");
    } finally {
      media.restore();
    }
  },
);

it("hangs the chevrons off the panel from the width a flanked panel is still three columns", async () => {
  const media = stateWindowWidth(1062);
  try {
    walkOfThree();
    renderModal("c1");
    const dialog = await screen.findByRole("dialog");

    const previous = screen.getByRole("button", { name: /previous card in search results/i });
    const next = screen.getByRole("button", { name: /next card in search results/i });
    expect(previous.closest(".right-full")?.parentElement).toBe(dialog);
    expect(next.closest(".left-full")?.parentElement).toBe(dialog);

    // **The three terms 1062 is 900 plus**, pinned where the number that depends on them is
    // tested: 2 × 3.5rem of flank column, 2 × 1.5rem of scrim padding, and the panel's own 1px
    // border either side. A change to any of them in `Dialog` moves the threshold, and nothing
    // else in either suite would say so.
    expect(dialog.parentElement).toHaveClass("grid-cols-[3.5rem_minmax(0,1fr)_3.5rem]", "sm:px-6");
    expect(dialog).toHaveClass("sm:border");
  } finally {
    media.restore();
  }
});

/**
 * **The crossing is above the window's floor now, so a reader can drag across it** — and the pair
 * is two different elements either side of it. A chevron holding the caret is unmounted by the
 * resize, the caret lands on `<body>`, and the arrows it was walking with are dead: measured in
 * the shipped window on 2026-10-03, `document.activeElement === BODY` after 1024 → 1062 and
 * ArrowRight moving nothing. At 900 the same drop was under the floor and nobody could reach it.
 *
 * The panel takes it back, through the settle `Dialog` already runs for a layer closing above it.
 */
it.each([
  [1024, 1062],
  [1062, 1024],
])(
  "keeps the caret in the panel when a resize from %ipx to %ipx moves the chevron holding it",
  async (from, to) => {
    const media = stateWindowWidth(from);
    try {
      walkOfThree();
      renderModal("c1");
      const dialog = await screen.findByRole("dialog");
      // **Let the settle `Dialog` arms on mount end first**, which it does on its first frame. A
      // resize staged before that frame is rescued by a loop the reader's resize never has: this
      // case passed with no fix behind it until the frame was awaited. `Dialog.test.tsx` carries
      // the same line for the same reason.
      await new Promise((r) => requestAnimationFrame(r));

      const next = screen.getByRole("button", { name: /next card in search results/i });
      next.focus();
      expect(next).toHaveFocus();

      media.resize(to);

      // The pair moved, so the button that held the caret is gone and has dropped it…
      expect(next).not.toBeInTheDocument();
      expect(document.body).toHaveFocus();
      // …and the caret is somewhere the arrows are still heard.
      await waitFor(() => expect(dialog).toHaveFocus());
    } finally {
      media.restore();
    }
  },
);

/** The three-stop walk both arrow tests below step along, with the open card in the middle. */
function walkOfThree() {
  useAppStore.setState({
    cardWalk: {
      label: "Search results",
      stops: [
        { cardId: "c0", oracleId: "o0", name: "Ancestral Recall", deck: null },
        { cardId: "c1", oracleId: "o1", name: "Lightning Bolt", deck: null },
        { cardId: "c2", oracleId: "o2", name: "Black Lotus", deck: null },
      ],
    },
  });
}

/**
 * **The arrows are the chevrons' keyboard twin**, and the reader asked for them by naming the
 * surface that already had them: *"exactly the same way as in the 'View all printings' modal"*.
 * So this is `AllPrintingsDialog`'s handler, on this panel, sharing one `ownsArrowKeys` — a
 * second copy of that exempt-control list would be two lists to keep in agreement, and a control
 * quietly falling off one of them is the whole failure it guards.
 */
it("steps to the next card on ArrowRight and the previous one on ArrowLeft", async () => {
  walkOfThree();
  renderModal("c1");
  await screen.findByRole("dialog");
  await screen.findByRole("button", { name: /next card in search results/i });

  // No `focus()` call: `Dialog` puts the caret on its panel when it opens, which is the entry
  // point a reader actually has. Focusing the panel by hand here would test a caret nobody can
  // reach and would pass over a handler wired to the wrong node.
  await userEvent.keyboard("{ArrowRight}");
  expect(useAppStore.getState().selectedCardId).toBe("c2");

  await userEvent.keyboard("{ArrowLeft}");
  expect(useAppStore.getState().selectedCardId).toBe("c1");
});

/**
 * Issue #1672: a card opened from the deck editor's docked search column walks **that column**,
 * not the desk beside it. The desk's walk is all deck rows, so before the column published one
 * of its own the card found no stop and the arrows did nothing.
 *
 * The step must go through `openCardFromDeckSearch`, which is what keeps `paneFromDeckSearch` set
 * — and so the next press on the same walk rather than dropping onto the desk's.
 */
it("steps along the deck search column for a card opened from it", async () => {
  useAppStore.setState({
    cardWalk: {
      label: "the deck",
      stops: [
        {
          cardId: "c1",
          oracleId: "o1",
          name: "Lightning Bolt",
          deck: {
            deckId: 1,
            cardId: "c1",
            categoryId: 2,
            categoryName: "Burn",
            variant: "live",
            finish: null,
          },
        },
      ],
    },
    deckSearchWalk: {
      label: "the search results",
      stops: [
        { cardId: "c0", oracleId: "o0", name: "Ancestral Recall", deck: null },
        { cardId: "c1", oracleId: "o1", name: "Lightning Bolt", deck: null },
        { cardId: "c2", oracleId: "o2", name: "Black Lotus", deck: null },
      ],
    },
  });
  useAppStore.getState().openCardFromDeckSearch("c1");
  renderModal(null);
  await screen.findByRole("dialog");
  await screen.findByRole("button", { name: /next card in the search results/i });

  await userEvent.keyboard("{ArrowRight}");
  expect(useAppStore.getState().selectedCardId).toBe("c2");
  expect(useAppStore.getState().paneFromDeckSearch).toBe(true);
  expect(useAppStore.getState().paneDeckContext).toBeNull();

  await userEvent.keyboard("{ArrowLeft}");
  await userEvent.keyboard("{ArrowLeft}");
  expect(useAppStore.getState().selectedCardId).toBe("c0");
  expect(useAppStore.getState().paneFromDeckSearch).toBe(true);
});

/** And the column's walk is never read for a card opened some other way — here, plainly. */
it("ignores the deck search column for a card not opened from it", async () => {
  useAppStore.setState({
    deckSearchWalk: {
      label: "the search results",
      stops: [
        { cardId: "c1", oracleId: "o1", name: "Lightning Bolt", deck: null },
        { cardId: "c2", oracleId: "o2", name: "Black Lotus", deck: null },
      ],
    },
  });
  renderModal("c1");
  await screen.findByRole("dialog");
  expect(screen.queryByRole("button", { name: /next card/i })).not.toBeInTheDocument();
});

/**
 * **The half of "one card at a time" that jsdom can see.**
 *
 * The reader's requirement is that the card modal and the printings modal open together still
 * move one card per press. That is structural rather than guarded: both are siblings in `App`,
 * `Dialog` mounts no portal, and the handler is on the **panel** — so a press inside the other
 * dialog reaches neither this panel's DOM node nor its React parent, and whoever holds the caret
 * answers. Nothing in the modal asks whether the other one is open, because nothing in it can be
 * reached while it is.
 *
 * What a suite can pin is the property that makes that true: this is not a `window` listener. A
 * press outside the panel must do nothing — and a `window` handler, which is how this would most
 * naturally have been written and would have stepped twice, fails right here.
 */
it("does not step on an arrow press outside its panel", async () => {
  walkOfThree();
  renderModal("c1");
  await screen.findByRole("dialog");
  await screen.findByRole("button", { name: /next card in search results/i });

  fireEvent.keyDown(document.body, { key: "ArrowRight" });
  expect(useAppStore.getState().selectedCardId).toBe("c1");
});

/**
 * `<select>` is the case the exemption exists for — ArrowLeft on a focused one changes its value
 * in Chromium and in WebView2 with it — but the controls column has no `<select>`: it is
 * `Dropdown`s, whose two arrow-owning shapes are the trigger while its panel is open and
 * anything inside the panel. This modal has more of them than the printings dialog does (the
 * quantity stepper, the printing picker, the category and label pickers), so the exemption
 * matters more here than at the surface it was written for.
 */
it("leaves the arrows to an open dropdown rather than stepping the walk", async () => {
  walkOfThree();
  renderModal("c1");
  await screen.findByRole("dialog");
  await screen.findByRole("button", { name: /next card in search results/i });

  // The shape `ownsArrowKeys` matches, built here rather than by driving a real dropdown open:
  // the predicate is about the *element under the caret*, and a test that opened a picker would
  // be asserting that picker's markup as much as this guard.
  const trigger = document.createElement("button");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "true");
  screen.getByRole("dialog").append(trigger);

  fireEvent.keyDown(trigger, { key: "ArrowRight", bubbles: true });
  expect(useAppStore.getState().selectedCardId).toBe("c1");

  trigger.remove();
});

/**
 * A modifier held means the press was aimed at the browser or at a shortcut, never at a chevron
 * — and at either end of the walk the matching stop is `null` and the press falls through
 * **without** a `preventDefault`, so the key does whatever it would have done. Both are the
 * absence of a claim rather than a swallowed press, which is why they are asserted together.
 */
it("ignores a modified arrow, and both ends of the walk", async () => {
  walkOfThree();
  renderModal("c1");
  await screen.findByRole("dialog");
  const panel = screen.getByRole("dialog");
  await screen.findByRole("button", { name: /next card in search results/i });

  const modified = fireEvent.keyDown(panel, { key: "ArrowRight", ctrlKey: true });
  expect(useAppStore.getState().selectedCardId).toBe("c1");
  expect(modified, "a modified press is left for whatever else wanted it").toBe(true);

  // Walk to the last stop, then press past it.
  await userEvent.keyboard("{ArrowRight}");
  expect(useAppStore.getState().selectedCardId).toBe("c2");
  const pastTheEnd = fireEvent.keyDown(panel, { key: "ArrowRight" });
  expect(useAppStore.getState().selectedCardId).toBe("c2");
  expect(pastTheEnd, "the end of the walk swallows nothing").toBe(true);
});

/**
 * **A step unmounts whatever held the caret** (issue #1559), and the arrows live on the panel.
 *
 * The whole grid is gated on `card !== null` — null for the length of the next `card_detail` —
 * so a reader who had pressed anything in the body walked one card and then nothing: the
 * control under the caret went with the old card, the caret went to `<body>`, and the second
 * ArrowRight reached no handler while the Next chevron was still drawn and enabled. The
 * modal's `caretPulse` moves with the card on screen now, so `Dialog`'s settle takes it back.
 */
it("keeps walking on the arrows after a press inside the body", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  useAppStore.setState({
    cardWalk: {
      label: "Search results",
      stops: [
        { cardId: "c1", oracleId: "o1", name: "Lightning Bolt", deck: null },
        { cardId: "c2", oracleId: "o2", name: "Black Lotus", deck: null },
        { cardId: "c3", oracleId: "o3", name: "Mox Pearl", deck: null },
      ],
    },
  });
  renderModal("c1");
  await screen.findByRole("button", { name: /next card in search results/i });

  await userEvent.click(await screen.findByRole("button", { name: "View as foil" }));
  await userEvent.keyboard("{ArrowRight}");
  expect(useAppStore.getState().selectedCardId).toBe("c2");

  // The settle runs on an animation frame, so the caret is back on the panel a frame after the
  // step rather than at it — the same wait the removal cases below make, for the same reason.
  await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus());
  await userEvent.keyboard("{ArrowRight}");
  expect(useAppStore.getState().selectedCardId).toBe("c3");
});

/**
 * The same drop from the Printings list, where it costs the very first press: the row the reader
 * pressed is the open printing afterwards, and the open printing's row is a `<span>` rather
 * than a `<button>` — so the press that picked it removed the element holding the caret.
 */
it("keeps walking on the arrows after a printing is picked from the list", async () => {
  cardPrintings.mockResolvedValue(printings);
  walkOfThree();
  renderModal("c1");
  await screen.findByRole("button", { name: /next card in search results/i });

  await pickBeta();
  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c2"));

  await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus());
  await userEvent.keyboard("{ArrowLeft}");
  expect(useAppStore.getState().selectedCardId).toBe("c1");
});

it("draws the grimoire counts twice, so exactly one is visible at every rung", async () => {
  // **All four artboards show the counts.** `CardModalRail` draws them `hidden` below
  // `@min-[1200px]/card`, so at the three narrower rungs they *move* rather than vanish — and the
  // inline copy is the other half. jsdom resolves no container query and both are in the DOM at
  // once, so the fold is asserted as a pair of complementary classes: the class **is** the
  // behaviour here, and without the second copy the counts disappear below 1200px with every
  // other test in this file still green.
  renderModal("c1");
  await screen.findByRole("dialog");

  // `findAll`, because the panel is on screen while the card is still a fetch away — the dialog
  // resolves before its body has a card to draw counts about.
  const headings = await screen.findAllByText(/in your grimoire/i);
  expect(headings).toHaveLength(2);

  const boxes = headings.map((h) => h.parentElement as HTMLElement);
  const wide = boxes.find((b) => b.classList.contains("@min-[1200px]/card:flex"));
  const narrow = boxes.find((b) => b.classList.contains("@min-[1200px]/card:hidden"));

  expect(wide).toBeDefined();
  expect(narrow).toBeDefined();
  // The rail's copy is hidden until the widest rung…
  expect(wide?.classList.contains("hidden")).toBe(true);
  // …and the inline copy is hidden from it, which is what makes the pair complementary rather
  // than two copies fighting.
  expect(narrow?.classList.contains("hidden")).toBe(false);
});

it("wires every control a card opened out of a deck draws", async () => {
  // **An unwired handler is silently inert** — the control draws, the reader presses it, and
  // nothing happens with nothing going red. `CardModalControls` takes its nine wiring props
  // optional with inert defaults so that its own test can exist without a deck in the tree, which
  // is exactly what makes a host that forgot one impossible to see from that file. This is the
  // test that sees it: the stepper and the label picker are the two that write, and each is
  // asserted against the command it has to reach.
  deckGet.mockResolvedValue(deckDetail());
  useAppStore.setState({ activeView: "decks" });
  useAppStore.getState().openCardFromDeck(deckRow);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );
  await screen.findByRole("dialog");

  // The stepper is bound to the deck row, and its name says *what* is being counted.
  const up = await screen.findByRole("button", { name: /increase copies of lightning bolt/i });
  await userEvent.click(up);
  await waitFor(() => expect(deckSetCardQuantity).toHaveBeenCalled());
  // deckId, cardId, categoryId, variant, finish, quantity — the row's whole grain plus the
  // absolute the stepper states.
  expect(deckSetCardQuantity).toHaveBeenCalledWith(1, "c1", 2, "live", null, 5);

  // The deck's coloured mark is a **label**, and `deckCardSetLabel` is its writer. It type-checked
  // as `tagId` for a whole wave, because the props are declared locally rather than off
  // `DeckCard` — so a host could have wired `labelId` into a prop named `tagId` with nothing
  // going red.
  expect(screen.getByRole("button", { name: /^category/i })).toBeInTheDocument();
  const label = screen.getByRole("button", { name: /^label/i });
  await userEvent.click(label);
  await userEvent.click(await screen.findByRole("option", { name: "Needs testing" }));
  await waitFor(() => expect(deckCardSetLabel).toHaveBeenCalled());
  expect(deckCardSetLabel).toHaveBeenCalledWith(1, "c1", 2, "live", null, 7);
});

it("seeds the foil view from the finish the surface that opened the card named", async () => {
  // **`CardModalArt` reads no store**, so the seed is this host's to supply: `openCardAsFinish` is
  // what a collection tile that *is* a foil calls, and without the prop the reader who pressed
  // their foil copy was shown the plain photograph of it. One button per finish (issue #1679), and
  // the seeded one is the pressed one.
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  useAppStore.getState().openCardAsFinish("c1", "foil");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole("button", { name: "View as foil" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("button", { name: "View as nonfoil" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

/**
 * Render the modal over whatever the store has already been told, and press the rail's last row.
 *
 * `renderModal` cannot be used for either case below: it calls `setSelectedCardId`, which clears
 * both `paneFinish` and `paneDeckContext` in one `set` — deliberately, so that every other way of
 * opening a card leaves no finish behind — so the opener has to be the *only* write and the
 * render has to come after it.
 */
async function pressOpenOnTcgplayer() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Open on TCGplayer" }));
}

/**
 * **The host is where the rail's `finish` comes from, and this is the collection tile's arm of
 * it.** `CardModalRail` reads no store — the same reason `marketplace` is a prop — so a foil
 * copy opens the plain listing unless this file hands the finish down.
 *
 * The fixture makes the failure a *different URL* rather than an absent one: the printing is sold
 * in both finishes, so a modal that stopped passing `paneFinish` would leave the helper with
 * nothing to go on and open the bare product page, which looks entirely correct and is the wrong
 * listing for the copy the reader pressed.
 */
it("sends the rail's marketplace row to the foil listing for a foil copy", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  useAppStore.getState().openCardAsFinish("c1", "foil");

  await pressOpenOnTcgplayer();

  await waitFor(() =>
    expect(vi.mocked(openExternal)).toHaveBeenCalledExactlyOnceWith(
      "https://www.tcgplayer.com/product/1174?Printing=Foil",
    ),
  );
});

/**
 * The other arm, and the one that cannot be reached from `paneFinish` at all: **a card opened out
 * of a deck row carries the row's own finish**, which the store keeps on `paneDeckContext` and
 * clears `paneFinish` for (`openCardFromDeck` says so at its own site — *the row carries its own
 * finish and the pane reads it off the context*). So the two are mutually exclusive by
 * construction and the modal folds them; this is the half a fold reading only the tile's answer
 * would drop.
 *
 * **Etched rather than foil, because it lands on a different product id and not merely a different
 * query parameter.** Etched foil is a separate TCGplayer product (`484936`), so a modal that
 * stopped reading the deck slot would open `1174` — a URL for the wrong piece of cardboard, which
 * no parameter assertion could catch.
 */
it("sends it to the etched product for a deck row that plays the etched copy", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","etched"]' });
  deckGet.mockResolvedValue(deckDetail());
  useAppStore.setState({ activeView: "decks" });
  useAppStore.getState().openCardFromDeck({ ...deckRow, finish: "etched" });

  await pressOpenOnTcgplayer();

  await waitFor(() =>
    expect(vi.mocked(openExternal)).toHaveBeenCalledExactlyOnceWith(
      "https://www.tcgplayer.com/product/484936?Printing=Foil",
    ),
  );
});

/**
 * **The finish a reader is *looking at* is the one they are shopping for, and the press that
 * changes it is under the art rather than in the store.** `View as foil` is `CardModalArt`'s own
 * state; the host hears it through `onPickFinish` and used to hear it *only* to write a deck row,
 * so on the collection and the wishlist — where there is no row to write — the picture went shiny
 * and the rail's last row went on pointing at the listing the card was **opened** with.
 *
 * The fixture is sold in both finishes, so the failure is a *different URL* rather than an absent
 * one: a host that ignores the press leaves the helper with nothing named, the printing answers
 * `nonfoil` for itself, and `?Printing=Normal` looks entirely correct while being the wrong
 * listing for the copy on screen.
 */
it("sends the rail's marketplace row to the foil listing once the reader views the card as foil", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  renderModal("c1");

  await userEvent.click(await screen.findByRole("button", { name: "View as foil" }));
  await userEvent.click(screen.getByRole("button", { name: "Open on TCGplayer" }));

  await waitFor(() =>
    expect(vi.mocked(openExternal)).toHaveBeenCalledExactlyOnceWith(
      "https://www.tcgplayer.com/product/1174?Printing=Foil",
    ),
  );
});

/**
 * **The same rule read backwards, and the half a fold would quietly drop.** A foil tile opens the
 * card with `paneFinish` set, so the press this test makes turns the view *off* — and the column
 * reports that as `null`, which is the same value as "nobody named a finish". A host folding the
 * press in with `??` would let the tile's foil outrank the reader's own newer statement and keep
 * opening the foil listing under a plain photograph.
 */
it("sends it back to the plain listing when the reader views a foil copy as nonfoil", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  useAppStore.getState().openCardAsFinish("c1", "foil");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );

  await userEvent.click(await screen.findByRole("button", { name: "View as nonfoil" }));
  await userEvent.click(screen.getByRole("button", { name: "Open on TCGplayer" }));

  await waitFor(() =>
    expect(vi.mocked(openExternal)).toHaveBeenCalledExactlyOnceWith(
      "https://www.tcgplayer.com/product/1174?Printing=Normal",
    ),
  );
});

it("asks for meld relations only for a meld card", async () => {
  // The gate is a saved round trip rather than a correctness guard — `card_meld_parts` answers
  // `[]` for every other layout and never rejects — but it is 116 518 cards a reader can open
  // without paying for the call, and an `enabled` that drifted to `true` would be invisible.
  renderModal("c1");
  await screen.findByRole("dialog");
  await waitFor(() => expect(cardPrintings).toHaveBeenCalled());

  expect(cardMeldParts).not.toHaveBeenCalled();
});

it("credits the illustrator of the face on screen, meld view included", async () => {
  // **A licensing requirement rather than a cosmetic one.** Scryfall's usage rules want the artist
  // identifiable wherever the art is shown, and the two halves of a meld are not always the same
  // illustrator — which is the whole reason `MeldRelation` carries an artist. While the melded
  // card's picture is up, the open card's illustrator is the wrong name under the right art.
  //
  // This is also the wiring test for the control itself: `ipc.cardMeldParts` had **zero callers
  // in the app** for a wave, so the query, the button and the credit are asserted in one pass.
  cardDetail.mockResolvedValue({
    ...detail,
    layout: "meld",
    name: "Bruna, the Fading Light",
    artist: "Christopher Rush",
  });
  cardMeldParts.mockResolvedValue([
    {
      id: "r1",
      name: "Brisela, Voice of Nightmares",
      component: "meld_result",
      artist: "Clint Cearley",
    },
  ]);
  renderModal("c1");
  await screen.findByRole("dialog");

  expect(await screen.findByText(/illustrated by christopher rush\./i)).toBeInTheDocument();

  const meld = await screen.findByRole("button", {
    name: "Meld: Brisela, Voice of Nightmares",
  });
  await userEvent.click(meld);

  expect(await screen.findByText(/illustrated by clint cearley\./i)).toBeInTheDocument();
  expect(screen.queryByText(/illustrated by christopher rush\./i)).not.toBeInTheDocument();
  // The frame is a picture of that card too — the alt text is what a screen reader announces.
  expect(screen.getByAltText("Brisela, Voice of Nightmares")).toBeInTheDocument();
});

/**
 * Issue #846: a right-click on the card in the modal opened nothing. Under the two providers
 * `App.tsx` mounts above it — `useContextMenu` answers a no-op with no `ContextMenuProvider`, so
 * without them this test would pass by never being asked.
 */
it("opens the card menu on a right-click of the picture, drawn over the modal's scrim", async () => {
  useAppStore.getState().setSelectedCardId("c1");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardToDeckProvider>
        <ContextMenuProvider>
          <CardDetailModal />
        </ContextMenuProvider>
      </CardToDeckProvider>
    </QueryClientProvider>,
  );

  const picture = await screen.findByAltText("Lightning Bolt");
  const press = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  act(() => {
    picture.dispatchEvent(press);
  });

  expect(press.defaultPrevented).toBe(true);
  const menu = await screen.findByRole("menu");
  expect(within(menu).getByRole("menuitem", { name: "Copy card name" })).toBeInTheDocument();
  expect(within(menu).getByRole("menuitem", { name: "View all printings" })).toBeInTheDocument();
  // The half jsdom cannot see as pixels: the panel is a root-mounted sibling of the scrim, and at
  // `LAYER.popup` it was drawn behind it.
  expect(menu).toHaveClass(LAYER.menuOverDialog);
});

/**
 * Issue #1679: the picture's right-click menu offers every finish other than the one on screen,
 * and a pick there is the same press as the button under the art — the picture follows it.
 */
it("offers the other finishes on a right-click of the picture, and shows the one picked", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil","etched"]' });
  useAppStore.getState().setSelectedCardId("c1");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardToDeckProvider>
        <ContextMenuProvider>
          <CardDetailModal />
        </ContextMenuProvider>
      </CardToDeckProvider>
    </QueryClientProvider>,
  );

  const picture = await screen.findByAltText("Lightning Bolt");
  act(() => {
    picture.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const menu = await screen.findByRole("menu");
  expect(within(menu).getByRole("menuitem", { name: "View as foil" })).toBeInTheDocument();
  expect(within(menu).queryByRole("menuitem", { name: "View as nonfoil" })).not.toBeInTheDocument();
  await userEvent.click(within(menu).getByRole("menuitem", { name: "View as etched" }));

  expect(screen.getByRole("button", { name: "View as etched" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // And the next right-click knows: etched is on screen now, so it is the finish left out.
  act(() => {
    picture.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const again = await screen.findByRole("menu");
  expect(within(again).getByRole("menuitem", { name: "View as nonfoil" })).toBeInTheDocument();
  expect(within(again).queryByRole("menuitem", { name: "View as etched" })).not.toBeInTheDocument();
});

/** Issue #1690: the picture's right-click rows name the kind of foil, as the buttons under it do. */
it("names the kind of foil on a right-click of the picture", async () => {
  cardDetail.mockResolvedValue({
    ...detail,
    finishes: '["nonfoil","foil"]',
    promoTypes: '["surgefoil"]',
  });
  useAppStore.getState().setSelectedCardId("c1");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardToDeckProvider>
        <ContextMenuProvider>
          <CardDetailModal />
        </ContextMenuProvider>
      </CardToDeckProvider>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole("button", { name: "View as surge foil" })).toBeInTheDocument();
  const picture = await screen.findByAltText("Lightning Bolt");
  act(() => {
    picture.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const menu = await screen.findByRole("menu");
  expect(within(menu).getByRole("menuitem", { name: "View as surge foil" })).toBeInTheDocument();
  expect(within(menu).queryByRole("menuitem", { name: "View as foil" })).not.toBeInTheDocument();
});

it("dates the prices it draws, in the footer beside the credit", async () => {
  // **Spec §5: a price is never shown without saying how old it is** — and, with five
  // marketplaces in the picker, whose. This lived under `CardModalArt`'s price cells until
  // 2026-09-03 and is a footnote of the panel now; the obligation did not move with it, so this
  // is that file's assertion in its new home rather than a new test.
  //
  // Through `pricesAsOf` rather than the sentence typed out here, so it pins the function — and
  // with it the right clock, the card-data sync for the blob-backed pair rather than a feed
  // refresh — instead of a copy of its words. **Once**, because the whole point of the move is
  // that one panel says it one time: `CardModalArt.test.tsx`'s negative half guards the other
  // end.
  renderModal("c1");
  await screen.findByRole("dialog");

  const asOf = await screen.findByText(pricesAsOf(MARKETPLACES.tcgplayer));
  expect(screen.getAllByText(pricesAsOf(MARKETPLACES.tcgplayer))).toHaveLength(1);
  // Beside the credit rather than anywhere in the panel: the two are one block, credit above.
  const footnotes = asOf.parentElement as HTMLElement;
  expect(within(footnotes).getByText(/card images © wizards of the coast/i)).toBeInTheDocument();
});

it("says nothing about the age of prices it is not drawing", async () => {
  // `CardModalArt` draws one cell per finish and **no cells at all** for a printing whose
  // `finishes` is empty — nothing is known about how it is sold, which is not the claim that it
  // is free. That arm was this column's and travelled with the sentence: a footer dating prices
  // that are not on screen is a caption about nothing, and it is the half of a moved condition
  // that is easiest to leave behind.
  cardDetail.mockResolvedValue({ ...detail, finishes: null });
  renderModal("c1");
  await screen.findByRole("dialog");

  // The credit is still drawn — this is a card with no known finishes, not a card with no art —
  // so the footnote block being present is what makes the missing line an assertion.
  expect(await screen.findByText(/card images © wizards of the coast/i)).toBeInTheDocument();
  expect(screen.queryByText(pricesAsOf(MARKETPLACES.tcgplayer))).not.toBeInTheDocument();
});

/**
 * **The other half of the same condition, and it did not exist until the printings list did.**
 *
 * The sentence used to be gated on the open card's own `finishes`, because the art column's
 * price cells were the only prices on the panel. The list below the controls prices every *other*
 * printing, so a card with no known finishes of its own now draws a column of figures with the
 * old gate saying nothing about them. The test above is what makes this one an assertion rather
 * than a pair of coincidences: same card, same null `finishes`, and the only difference is
 * whether the list has rows.
 */
it("dates the list's prices for a card that has no finishes of its own", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: null });
  cardPrintings.mockResolvedValue(printings);
  renderModal("c1");
  await screen.findByRole("dialog");

  expect(await screen.findByText(pricesAsOf(MARKETPLACES.tcgplayer))).toBeInTheDocument();
});

it("keeps both footnotes in the action row rather than under it", async () => {
  // **The reader's instruction, and the only part of it a suite can hold.** The two sentences
  // are the footer's left corner and the chevrons and buttons its right — one row — so the
  // footnotes may not add a rung of height beneath the buttons, which is height taken off the
  // picture on a panel whose whole job is to show one.
  //
  // **jsdom has no layout engine**, so this asserts *structure* and one class rather than a
  // measurement: the footnote block is a flex item of the same wrapping row the buttons are in,
  // and its next sibling is the group that holds them. Moving the block back out — under the row
  // as the `<p className="mt-2">` this replaced — leaves it with no next sibling and reparents it
  // onto the footer's padded box, so both halves of this go red. The pixels were read in the
  // running window.
  renderModal("c1");
  await screen.findByRole("dialog");

  const credit = await screen.findByText(/card images © wizards of the coast/i);
  const footnotes = credit.parentElement as HTMLElement;
  const actions = footnotes.nextElementSibling as HTMLElement | null;

  expect(actions).not.toBeNull();
  expect(actions).toContainElement(screen.getByRole("button", { name: "Add to collection" }));
  expect(actions).toContainElement(screen.getByRole("button", { name: "Add to wishlist" }));
  // The shared parent is the row itself and not the footer's box around it — `flex-wrap` is what
  // tells those two apart, and it is also the thing that lets the phone rung stack them instead
  // of crushing the buttons.
  const row = footnotes.parentElement as HTMLElement;
  expect(row.classList.contains("flex")).toBe(true);
  expect(row.classList.contains("flex-wrap")).toBe(true);
});

/**
 * What both copies of the **In your grimoire** block state for one word.
 *
 * Two of them at every rung by construction — the rail's and the inline one, complementary
 * container queries — so an assertion that read only the first would pass while the copy a reader
 * actually sees said something else. The `<dt>`'s next element is its `<dd>`: the two are siblings
 * in a `<dl>` rather than nested, which is also why a bare `getByText` on the number could not
 * say which figure it had found.
 */
function figures(label: string): string[] {
  return screen
    .getAllByRole("heading", { name: /in your grimoire/i })
    .map((heading) => heading.parentElement as HTMLElement)
    .map((box) => within(box).getByText(label).nextElementSibling?.textContent ?? "");
}

it("draws the grimoire figures from one read, and asks for no list to do it", async () => {
  // **The reason this task existed.** The block used to cost `collection_list`, `wishlist_list`
  // and `deck_ids_playing` on every card open — three round trips answering two pages of rows so
  // that the webview could sum a `quantity` column and take the size of a set. `card_holdings`
  // answers all three numbers, at the oracle grain, in one. The three `not.toHaveBeenCalled`
  // lines are the fence: a re-added list read costs a round trip and shows on no screen.
  cardHoldings.mockResolvedValue({ owned: 3, wished: 1, decks: 2 });
  renderModal("c1");
  await screen.findByRole("dialog");

  await waitFor(() => expect(figures("Owned")).toEqual(["3", "3"]));
  expect(figures("Wished")).toEqual(["1", "1"]);
  expect(figures("In decks")).toEqual(["2", "2"]);
  // The oracle id and never the printing — a reader who owns the Alpha Bolt and opens the 2X2 one
  // owns *Lightning Bolt*.
  expect(cardHoldings).toHaveBeenCalledWith("o1");

  expect(collectionList).not.toHaveBeenCalled();
  expect(wishlistList).not.toHaveBeenCalled();
  expect(deckIdsPlaying).not.toHaveBeenCalled();
});

/**
 * Issue #1776: a card opened from the deck editor's docked search column says how many copies of
 * it the list on screen already holds — by **card** (oracle id), every printing and every pile —
 * read under the editor's own `deck_get` key, and not at all while no editor is mounted.
 */
it("counts the open deck's copies of the card while a deck editor is on screen", async () => {
  deckGet.mockResolvedValue({
    ...deckDetail(),
    cards: [
      // Another printing of the same card, in two piles; and a different card, which must not count.
      { id: 9, cardId: "c1-m10", oracleId: "o1", categoryId: 2, finish: null, quantity: 3 },
      { id: 10, cardId: "c1", oracleId: "o1", categoryId: 3, finish: null, quantity: 1 },
      { id: 11, cardId: "c2", oracleId: "o2", categoryId: 2, finish: null, quantity: 4 },
    ],
  });
  useAppStore.getState().showDeckOnScreen(1, "theory");
  useAppStore.getState().openCardFromDeckSearch("c1");
  renderModal(null);
  await screen.findByRole("dialog");

  await waitFor(() => expect(figures("In this deck")).toEqual(["4", "4"]));
  expect(deckGet).toHaveBeenCalledWith(1, "theory", "tcgplayer");
});

it("draws no in-this-deck figure when no deck editor is on screen", async () => {
  renderModal("c1");
  await screen.findByRole("dialog");
  await waitFor(() => expect(figures("In decks")).toEqual(["0", "0"]));

  expect(screen.queryByText("In this deck")).not.toBeInTheDocument();
  expect(deckGet).not.toHaveBeenCalled();
});

it("keeps the collection rows on the collection surface, where the stepper writes to one", async () => {
  // **The judgement call this task turned on.** The figures moved to `card_holdings`, but
  // `collection_set_quantity` is addressed by a **row id** — so deleting the list read along with
  // the count it used to feed would leave the collection surface's stepper drawing a number it
  // could not move: the control draws, the reader presses it, nothing happens, nothing goes red.
  collectionList.mockResolvedValue({ items: [{ id: 42, cardId: "c1", quantity: 2 }], total: 1 });
  useAppStore.setState({ activeView: "collection" });
  renderModal("c1");
  await screen.findByRole("dialog");

  await waitFor(() =>
    expect(collectionList).toHaveBeenCalledWith({ oracleId: "o1", limit: SWEEP_PAGE, offset: 0 }),
  );
  // …and the *other* list is still not asked for. The gate is per surface, not "keep both".
  expect(wishlistList).not.toHaveBeenCalled();

  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt you own/i,
  });
  await userEvent.click(up);
  await waitFor(() => expect(collectionSetQuantity).toHaveBeenCalledWith(42, 3));
});

it("keeps the wishlist rows on the wishlist surface, where its own stepper writes to one", async () => {
  wishlistList.mockResolvedValue({ items: [{ id: 7, cardId: "c1", quantity: 1 }], total: 1 });
  useAppStore.setState({ activeView: "wishlist" });
  renderModal("c1");
  await screen.findByRole("dialog");

  await waitFor(() =>
    expect(wishlistList).toHaveBeenCalledWith({ oracleId: "o1", limit: SWEEP_PAGE, offset: 0 }),
  );
  expect(collectionList).not.toHaveBeenCalled();

  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt on your wishlist/i,
  });
  await userEvent.click(up);
  await waitFor(() => expect(wishlistSetQuantity).toHaveBeenCalledWith(7, 2));
});

/**
 * **Issue #1560: an any-printing wish is the row behind the printing its tile is drawn as.**
 *
 * The wall opens such a wish as its `artCardId`, and its own `cardId` is `null` — matched on
 * `cardId` alone, the stepper read 0 and `+` added a second, pinned wish beside it.
 */
it("steps an any-printing wish opened as the printing it is drawn as", async () => {
  wishlistList.mockResolvedValue({
    items: [{ id: 7, cardId: null, oracleId: "o1", artCardId: "c1", quantity: 3, tags: "" }],
    total: 1,
  });
  useAppStore.setState({ activeView: "wishlist" });
  renderModal("c1");
  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt on your wishlist/i,
  });
  await waitFor(() => expect(screen.getByRole("spinbutton")).toHaveValue(3));

  await userEvent.click(up);
  await waitFor(() => expect(wishlistSetQuantity).toHaveBeenCalledWith(7, 4));
  expect(wishlistAdd).not.toHaveBeenCalled();
});

it("leaves an any-printing wish out of another printing's stepper", async () => {
  wishlistList.mockResolvedValue({
    items: [
      { id: 7, cardId: null, oracleId: "o1", artCardId: "c2", quantity: 3, tags: "" },
      { id: 8, cardId: "c1", oracleId: "o1", artCardId: "c1", quantity: 1, tags: "" },
    ],
    total: 2,
  });
  useAppStore.setState({ activeView: "wishlist" });
  renderModal("c1");
  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt on your wishlist/i,
  });
  await waitFor(() => expect(screen.getByRole("spinbutton")).toHaveValue(1));

  await userEvent.click(up);
  await waitFor(() => expect(wishlistSetQuantity).toHaveBeenCalledWith(8, 2));
});

/**
 * **Issue #1167: quick presses on the owned stepper must not lose increments or add twice.**
 *
 * Both commands take an *absolute* quantity computed from the number the stepper draws. Drawn off
 * the cached rows alone, that number stood still until a refetch landed — so three presses of `+`
 * on one copy sent `set_quantity(42, 2)` three times, and a "12" typed over no row sent
 * `collectionAdd(1)` and then `collectionAdd(12)`. The backend here is a little store behind a
 * gate, so every press is made while the writes before it are still on their way.
 */
function slowCollection(start: { id: number; cardId: string; quantity: number }[]) {
  let held = start;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  collectionList.mockImplementation(async () => ({ items: held, total: held.length }));
  collectionSetQuantity.mockImplementation(async (id: number, quantity: number) => {
    await gate;
    held = held.map((row) => (row.id === id ? { ...row, quantity } : row));
    return { id, quantity, removed: false };
  });
  collectionAdd.mockImplementation(async (entry: { cardId: string; quantity: number }) => {
    await gate;
    held = [...held, { id: 99, cardId: entry.cardId, quantity: entry.quantity }];
    return { id: 99, quantity: entry.quantity, removed: false };
  });
  return { open: () => act(open) };
}

it("draws each press at once and sends them in order, so three presses are three copies", async () => {
  const backend = slowCollection([{ id: 42, cardId: "c1", quantity: 1 }]);
  useAppStore.setState({ activeView: "collection" });
  renderModal("c1");
  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt you own/i,
  });
  await waitFor(() => expect(screen.getByRole("spinbutton")).toHaveValue(1));

  await userEvent.click(up);
  await userEvent.click(up);
  await userEvent.click(up);
  // The number moves with the presses rather than with the backend…
  expect(screen.getByRole("spinbutton")).toHaveValue(4);
  // …and the presses are queued: the second waits for the first to land.
  expect(collectionSetQuantity).toHaveBeenCalledTimes(1);

  await backend.open();
  await waitFor(() => expect(collectionSetQuantity).toHaveBeenCalledTimes(3));
  expect(collectionSetQuantity.mock.calls).toEqual([
    [42, 2],
    [42, 3],
    [42, 4],
  ]);
  await waitFor(() => expect(screen.getByRole("spinbutton")).toHaveValue(4));
});

it("steps the row an add made rather than adding again, when a press is queued behind it", async () => {
  const backend = slowCollection([]);
  useAppStore.setState({ activeView: "collection" });
  renderModal("c1");
  await waitFor(() => expect(screen.getByRole("spinbutton")).toHaveValue(0));

  // Typed and entered twice: "1" sends the add, and "12" is queued behind it while it is out. (A
  // typed number is sent on Enter or blur since issue #1110, not on each keystroke.)
  await userEvent.type(screen.getByRole("spinbutton"), "{selectall}1{Enter}");
  await userEvent.clear(screen.getByRole("spinbutton"));
  await userEvent.type(screen.getByRole("spinbutton"), "12{Enter}");
  expect(screen.getByRole("spinbutton")).toHaveValue(12);

  await backend.open();
  await waitFor(() => expect(collectionSetQuantity).toHaveBeenCalledWith(99, 12));
  // One add, and the rest of the typing landed on the row it made — 12 copies, not 13.
  expect(collectionAdd).toHaveBeenCalledTimes(1);
  expect(collectionAdd).toHaveBeenCalledWith(
    expect.objectContaining({ cardId: "c1", quantity: 1 }),
  );
  await waitFor(() => expect(screen.getByRole("spinbutton")).toHaveValue(12));
});

it("steps a printing whose rows fall past the first page of the oracle's (issue #1169)", async () => {
  // A basic-land collector: a full page of other Island printings, and this printing's one row on
  // the page after. One capped read stopped at the first page, so the stepper read 0 and + added
  // a second row instead of stepping row 42.
  const others = Array.from({ length: SWEEP_PAGE }, (_, i) => ({
    id: 1000 + i,
    cardId: `island-${i}`,
    quantity: 1,
  }));
  collectionList.mockImplementation(async ({ offset }: { offset: number }) =>
    offset === 0
      ? { items: others, total: SWEEP_PAGE + 1 }
      : { items: [{ id: 42, cardId: "c1", quantity: 2 }], total: SWEEP_PAGE + 1 },
  );
  useAppStore.setState({ activeView: "collection" });
  renderModal("c1");
  await screen.findByRole("dialog");

  await waitFor(() =>
    expect(collectionList).toHaveBeenCalledWith({
      oracleId: "o1",
      limit: SWEEP_PAGE,
      offset: SWEEP_PAGE,
    }),
  );
  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt you own/i,
  });
  await userEvent.click(up);
  await waitFor(() => expect(collectionSetQuantity).toHaveBeenCalledWith(42, 3));
  expect(collectionAdd).not.toHaveBeenCalled();
});

/**
 * Issue #1543: the body is not keyed on the card, so a refusal written on one card stood over the
 * next one the walk stepped to. It is reset with the face, the meld view and the foil view.
 */
it("drops a refusal when the reader steps to another card", async () => {
  walkOfThree();
  collectionList.mockResolvedValue({
    items: [
      { id: 41, cardId: "c1", quantity: 1 },
      { id: 42, cardId: "c1", quantity: 1 },
    ],
    total: 2,
  });
  useAppStore.setState({ activeView: "collection" });
  renderModal("c1");
  await screen.findByRole("dialog");

  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt you own/i,
  });
  await waitFor(() => expect(collectionList).toHaveBeenCalled());
  await userEvent.click(up);
  expect(await screen.findByText(/You have this printing in 2 rows/)).toBeInTheDocument();

  await userEvent.keyboard("{ArrowRight}");
  expect(useAppStore.getState().selectedCardId).toBe("c2");
  expect(screen.queryByText(/You have this printing in 2 rows/)).not.toBeInTheDocument();
});

it("re-reads the figures after a write it has no callback to hang off", async () => {
  // **The cost of one read replacing three, paid back.** The old block was three queries, one
  // under each of `["collection"]`, `["wishlist"]` and `["decks"]`, so every writer in the app
  // refreshed it through the invalidation vocabulary it already used. One query can be under only
  // one of those roots — and `Add to wishlist` here goes through `CardMenuDeps`, whose `mutate`
  // returns `void`, so there is nothing to chain an invalidation onto either. `useHoldingsFreshness`,
  // hearing the write settle, is what catches it; without that the figure goes on saying what it said
  // before the press, which is the failure `query.ts`'s 30 s `staleTime` makes look deliberate.
  renderModal("c1");
  await screen.findByRole("dialog");
  await waitFor(() => expect(cardHoldings).toHaveBeenCalledTimes(1));
  expect(figures("Wished")).toEqual(["0", "0"]);

  cardHoldings.mockResolvedValue({ owned: 0, wished: 1, decks: 0 });
  await userEvent.click(screen.getByRole("button", { name: "Add to wishlist" }));
  await waitFor(() => expect(wishlistAdd).toHaveBeenCalled());

  await waitFor(() => expect(figures("Wished")).toEqual(["1", "1"]));
  // And it says so: the owner's rule is that an add to the wishlist always toasts, on this panel
  // too, even though the panel stays open.
  expect(useNotifications.getState().notices[0]).toMatchObject({
    title: expect.stringMatching(/^Added “.+” to your wishlist$/),
    tone: "success",
  });
});

/**
 * **The panel's size rungs are all one variant family, and a named breakpoint among them breaks
 * every rung above it — silently, and only in a browser.**
 *
 * Measured in the shipped window on 2026-09-03: with `sm:` spelling the 640 rung, the panel drew
 * **764px at a 2560px viewport**, and the 900 and 1200 rungs never applied at any width. Tailwind
 * v4 emits arbitrary `min-[…]` variants as one group, sorted ascending, and named breakpoints as
 * a **later** group — so at a wide viewport every rung matched and the last one in source order
 * won, which was `sm:`. Positions in the emitted sheet: `(width >= 900px)` at 84141,
 * `(width >= 1200px)` at 84306, and `width: 47.75rem` at **84628**, after both.
 *
 * **No rendering assertion here can catch it**, which is why this one is about the *source*:
 * jsdom has no layout engine and no cascade, so a test asserting these classes are present passes
 * either way — all four were present and one of them always won. `twMerge` is not the culprit
 * either; it kept all four, and CSS then picked the wrong one.
 *
 * So the invariant is the only testable half: one family, every rung. It is stated as "no named
 * breakpoint sizes this panel" rather than "use `min-[…]`", because the defect is the *mixture* —
 * an all-`sm:`/`lg:` string would be wrong for other reasons but would not be this bug.
 */
it("sizes the panel with one variant family, never a named breakpoint", async () => {
  renderModal("c1");
  const panel = await screen.findByRole("dialog");

  // `min-` as well as the bare utility since 2026-09-03: the heights are `min-h-[…]` floors now,
  // and a sweep that only looked at `h-` would have stopped watching three of the four rungs the
  // moment they changed shape. `max-` is deliberately not swept — `max-h-full`/`max-w-full` are
  // `Dialog`'s own and carry no variant.
  const sized = [...panel.classList].filter((c) => /(^|:)min-(w|h)-|(^|:)(w|h)-/.test(c));
  // Sanity, so the filter below is looking at something: every rung is on this element.
  expect(sized.length).toBeGreaterThanOrEqual(6);

  expect(sized.filter((c) => /^(sm|md|lg|xl|2xl):/.test(c))).toEqual([]);
});

/**
 * **The rule between the options and the content is drawn at exactly the rung where the rail is a
 * column, and the pairing is the whole assertion.**
 *
 * At `@min-[900px]/card` the rail is the grid's third column, standing beside the controls with a
 * gutter between them — a vertical rule there separates two things. Below that rung the rail is
 * `row-start-2`, *under* those controls and in the same column, where a left border would be a
 * line with nothing on either side of it. So the border and the `col-start-3` that earns it have
 * to move together, and this test fails if either is given a rung of its own.
 *
 * **jsdom resolves no container query**, so what is checked is the variant on the class rather
 * than a rendered pixel — the same reason the panel's own rung test is written that way. The
 * border was measured in the shipped window instead: `1px solid oklch(0.3 0.01 270)` at 1400,
 * and `0px` at 820 and 390.
 */
it("draws the rail's divider only at the rung where the rail is a column", async () => {
  renderModal("c1");
  const panel = await screen.findByRole("dialog");
  // **The panel mounts before the card arrives, and the whole body grid is behind `card !== null`
  // — so a rung assertion made on the panel alone is made against an empty box.** `findByRole`
  // above resolves the moment `Dialog` renders, which is several commits early; waiting for a
  // rail entry is waiting for the column this test is about to exist at all.
  await screen.findByRole("button", { name: "Legality" });

  // Found by walking `classList` rather than with `querySelector`, because the class this is
  // about contains `[`, `]`, `/` and `:` — every one of which is CSS syntax, so an attribute
  // selector carrying it has to be escaped to be a *selector* rather than a parse error. The
  // first spelling of this test matched nothing and read as a missing element.
  const rail = [...panel.querySelectorAll("div")].find((d) =>
    d.classList.contains("@min-[900px]/card:col-start-3"),
  );
  expect(rail).toBeDefined();

  const classes = [...(rail as HTMLElement).classList];
  expect(classes).toContain("@min-[900px]/card:border-l");
  // The gutter's own width, so the rule sits midway rather than against the first word.
  expect(classes).toContain("@min-[900px]/card:pl-5");
  // The half that would go wrong quietly: an unprefixed `border-l` draws the line on a phone,
  // down the side of a rail that is one more block in a single scroller.
  expect(classes).not.toContain("border-l");
});

/**
 * **The main area is two columns at the widest rung and one stack below it** — everything that
 * writes to the card on the left, the printings list on the right.
 *
 * jsdom resolves no container query and every box is 0, so this pins the classes and the widths
 * are settled in the window. Measured at a 1240px panel: controls 240px at x=757, list 329px at
 * x=1017, one top, 20px between them; at 1100, 950, 820, 600 and 390 the two share a left edge
 * with the controls above the list.
 *
 * **The scroller moving down a level is the half worth pinning.** As one column this box scrolled
 * everything together, so going looking down Forest's 865 printings took the quantity stepper and
 * the pickers off the screen with it — controls are about the card, not about the list. Measured
 * after the change: the printings column scrolled 4000px and the controls did not move.
 */
it("splits the main area into controls and list at the widest rung only", async () => {
  await renderFromDeck();
  const panel = screen.getByRole("dialog");

  // `classList` rather than a selector, for the reason the divider test above spells out.
  const middle = [...panel.querySelectorAll("div")].find((d) =>
    d.classList.contains("@min-[1200px]/card:grid-cols-[15rem_minmax(0,1fr)]"),
  );
  expect(middle, "the middle column declares no two-column track").toBeDefined();
  const middleClasses = [...(middle as HTMLElement).classList];

  // The row track and the released overflow are what hand the scrolling to the children: an
  // implicit `auto` row sizes to its content, so each child would have all the room it asked for
  // and never scroll — and a parent still carrying `overflow-y-auto` would scroll them together.
  expect(middleClasses).toContain("@min-[1200px]/card:grid-rows-[minmax(0,1fr)]");
  expect(middleClasses).toContain("@min-[1200px]/card:overflow-y-visible");
  // Below the rung it is the stack it always was, and the scroller is this box.
  expect(middleClasses).toContain("@min-[640px]/card:overflow-y-auto");
  expect(middleClasses).toContain("flex-col");

  const child = (n: string) =>
    [...(middle as HTMLElement).children].find((c) =>
      c.classList.contains(`@min-[1200px]/card:${n}`),
    );

  // **Left is the controls and right is the list**, which is the whole of what was asked for.
  // Named on each side rather than counted: the columns shipped the other way round for one
  // commit, and a test that only checked there were two of them passed on both.
  const controls = child("col-start-1");
  const list = child("col-start-2");
  expect(controls, "no column-1 child").toBeDefined();
  expect(list, "no column-2 child").toBeDefined();
  expect(controls).toContainElement(screen.getByRole("button", { name: /^category/i }));
  expect(list).toContainElement(screen.getByRole("heading", { name: "Printings" }));
  expect(list, "the door to the wall belongs above the list it opens more of").toContainElement(
    screen.getByRole("button", { name: /^View all printings/ }),
  );

  // The controls column scrolls itself.
  expect([...(controls as HTMLElement).classList]).toContain("@min-[1200px]/card:overflow-y-auto");

  // **The list column does not — the list inside it does**, which is what keeps the heading, the
  // sort control and the count line on screen while the rows move. A scroller out here takes
  // them with it, and that is exactly the shape this had first.
  const listClasses = [...(list as HTMLElement).classList];
  expect(listClasses).toContain("@min-[1200px]/card:min-h-0");
  expect(listClasses, "the list column must not scroll; its body does").not.toContain(
    "@min-[1200px]/card:overflow-y-auto",
  );

  // Neither claims any scrolling below the rung, where the main column is the one scroller.
  for (const box of [list, controls]) {
    expect(
      [...(box as HTMLElement).classList],
      "a child that scrolls at every rung is a second scroller in the phone's single one",
    ).not.toContain("overflow-y-auto");
  }

  // **The head is outside the body**, named piece by piece rather than by counting children:
  // each is a thing a reader three hundred rows down would otherwise have lost.
  const heading = screen.getByRole("heading", { name: "Printings" });
  const body = heading.closest("section")?.querySelector(".overflow-y-auto");
  expect(body, "the printings section draws no scroller of its own").toBeTruthy();
  expect(body).not.toContainElement(heading);
  expect(body).not.toContainElement(screen.getByRole("button", { name: /group printings by/i }));
  expect(body).not.toContainElement(screen.getByRole("button", { name: /^View all printings/ }));
  // And it is the box that carries the one gold scrollbar in the app.
  expect([...(body as HTMLElement).classList]).toContain("scrollbar-accent");
});

/**
 * **One column where there are no controls, which became reachable the day the button moved.**
 *
 * `CardModalControls` draws a stepper on the surfaces that keep a count and the two pickers on a
 * deck row — on the search and tags walls it draws nothing at all. That was invisible while
 * `View all printings` sat in it unconditionally; once that moved to the list, a two-column split
 * on those walls would be a 15rem hole beside a list squeezed out of the width it was using.
 *
 * The counts are the other half. `InlineCounts` lived inside the controls wrapper and inherited
 * its condition for one commit, which deleted the grimoire figures on exactly the two surfaces
 * this test covers — so it is asserted here rather than left to the pair of tests above.
 */
it("gives the list the whole main area where there are no controls to draw", async () => {
  renderModal("c1");
  const panel = await screen.findByRole("dialog");
  await screen.findByRole("heading", { name: "Printings" });

  expect(screen.queryByRole("button", { name: /^category/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  expect(
    [...panel.querySelectorAll("div")].find((d) =>
      d.classList.contains("@min-[1200px]/card:grid-cols-[15rem_minmax(0,1fr)]"),
    ),
    "an empty controls column still claiming a 15rem track",
  ).toBeUndefined();

  // The counts are not a control and must survive the column that is not drawn.
  expect(screen.getAllByRole("heading", { name: "In your grimoire" })).toHaveLength(2);
});

/**
 * **The panel asks for a floor and lets the content decide the rest — issue "the card scrolls".**
 *
 * Measured live at 2560×1392 before the change: a fixed `h-[50rem]` sat the panel at y=296 with
 * ~590px of window unused, while the art column needed 666px against the 614px it had — 52px of
 * overflow, drawn as a scrollbar down the picture a reader opened the card to look at.
 *
 * **jsdom has no layout engine, so nothing here can go red for the geometry** — the same standing
 * carve-out `Dialog.test.tsx` works under. What is testable is the shape of the rule, and it has
 * three parts that only work together:
 *
 * * a `min-h` floor rather than a fixed `h`, so a tall window is usable at all;
 * * `min(…, 100%)` around every floor, because CSS resolves `min-height` **after** `max-height` —
 *   a bare floor beats `Dialog`'s `max-h-full` and puts the action row off the bottom of a short
 *   window, which is the failure `packages/ui/CLAUDE.md` makes a rule of;
 * * `flex-auto` on the two boxes the height is now driven by, since `flex-1` is `flex-basis: 0%`
 *   and contributes **nothing** to an auto-height column — with `flex-1` the panel sits at its
 *   floor at every window size and the whole change is inert.
 */
it("floors the panel's height instead of fixing it, and clamps every floor to the window", async () => {
  renderModal("c1");
  const panel = await screen.findByRole("dialog");
  const classes = [...panel.classList];

  // Full-bleed on a phone, and content-driven from the 640 rung up.
  expect(classes).toContain("h-full");
  expect(classes).toContain("min-[640px]:h-auto");
  // No rung fixes a height any more; all three are floors.
  expect(classes.filter((c) => /^min-\[\d+px\]:h-\[/.test(c))).toEqual([]);
  expect(classes).toContain("min-[640px]:min-h-[min(52.5rem,80vh,825px)]");
  expect(classes).toContain("min-[900px]:min-h-[min(47.5rem,80vh,825px)]");
  expect(classes).toContain("min-[1200px]:min-h-[min(50rem,80vh,825px)]");

  // **The ceiling, and the reason every floor above carries its two terms.** `min-height` beats
  // `max-height`, so a floor left at a bare `52.5rem` — 840px, 15px over the cap — would win and
  // the ceiling would be a suggestion. Asserted as "no floor names a rem alone" rather than by
  // listing the three again, so a fourth rung added later cannot quietly opt out.
  expect(classes).toContain("min-[640px]:max-h-[min(825px,80vh)]");
  expect(classes.filter((c) => /min-h-\[min\([\d.]+rem,100%\)\]/.test(c))).toEqual([]);
  // Never on the phone, where the panel is full-bleed and a ceiling would put the glass back.
  expect(classes).not.toContain("max-h-[min(825px,80vh)]");

  // The other half. Both boxes, because the panel's height is the sum of what they report — the
  // body wrapper and the column grid inside it, which are this panel's only two `min-h-0`
  // flexible children. Awaited on the card, since the grid is not drawn until there is one.
  await screen.findByRole("button", { name: /view all printings/i });
  expect(panel.querySelectorAll(".min-h-0.flex-auto").length).toBe(2);

  // **`flex-1` is still banned on the height chain and is now allowed off it.** A zero
  // flex-basis reports none of its content, so a box the panel's height is *measured through*
  // must be `flex-auto` — that is what these two are. The printings list's body is the opposite
  // case: it sits inside a column that already has a definite height and its whole job is to
  // take what is left and scroll, which is what `flex-1` means. So the rule is where the class
  // is, not whether it appears.
  for (const box of panel.querySelectorAll(".min-h-0.flex-1")) {
    expect(
      box.closest("section")?.querySelector("h3")?.textContent,
      "a `min-h-0 flex-1` box outside the printings list is on the panel's height chain",
    ).toBe("Printings");
  }
});

/**
 * **A different printing of a card is the same entry in the list it was opened from.**
 *
 * Picking one out of `AllPrintingsDialog` writes a `selectedCardId` the walk has never heard of —
 * the wall published the printing *it* drew — so a lookup by `cardId` alone answered `-1`, both
 * chevrons vanished, and the modal had lost its place in the list behind the scrim. Measured in
 * the shipped window on 2026-09-03: `indexOfSelected: -1`, zero chevrons rendered.
 *
 * The chevrons are asserted by *stepping* rather than by being present, because presence alone
 * would pass on a fix that found the wrong stop: an oracle-only match would land on the first
 * printing of the card on a wall searched with `collapse: false`, which is why the real one tries
 * the exact printing first.
 */
it("keeps its place in the list when another printing of the same card is opened", async () => {
  // The Beta printing of the same oracle card — a card id no stop carries.
  cardDetail.mockImplementation((id: string) =>
    Promise.resolve(
      id === "c1b"
        ? { ...detail, id: "c1b", setCode: "leb", setName: "Limited Edition Beta" }
        : detail,
    ),
  );
  useAppStore.setState({
    cardWalk: {
      label: "Search results",
      stops: [
        { cardId: "c0", oracleId: "o0", name: "Ancestral Recall", deck: null },
        { cardId: "c1", oracleId: "o1", name: "Lightning Bolt", deck: null },
        { cardId: "c2", oracleId: "o2", name: "Black Lotus", deck: null },
      ],
    },
  });
  renderModal("c1");
  await screen.findByRole("dialog");
  await screen.findByRole("button", { name: /next card in search results/i });

  // Exactly what `AllPrintingsDialog` writes on a pick — `setSelectedCardId`, which is also why
  // the `Printing ▾` picker beside it never showed this: `viewPrinting` keeps the deck context,
  // and a card opened out of a deck is found through `sameDeckSlot` instead.
  act(() => {
    useAppStore.getState().setSelectedCardId("c1b");
  });

  const next = await screen.findByRole("button", { name: /next card in search results/i });
  await userEvent.click(next);
  // Still stop 1 of 3, so the step lands on stop 2 rather than on nothing.
  expect(useAppStore.getState().selectedCardId).toBe("c2");
});

/** A card opened out of the deck row above, which is the only surface that draws the two
 *  pickers — `scope.deckControls`, resolved from `paneDeckContext`. `wearing` is the label the
 *  deck row has on, since the fixture's card wears none and the picker's *closed* state is the
 *  only thing that can be asserted about a label already applied. */
async function renderFromDeck({ wearing }: { wearing?: number } = {}) {
  const fixture = deckDetail();
  deckGet.mockResolvedValue(
    wearing === undefined
      ? fixture
      : { ...fixture, cards: fixture.cards.map((c) => ({ ...c, labelId: wearing })) },
  );
  useAppStore.setState({ activeView: "decks" });
  useAppStore.getState().openCardFromDeck(deckRow);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );
  await screen.findByRole("dialog");
  // The panel is on screen while the card is still a fetch away, and the controls column is not
  // drawn until there is a card — so the dialog alone is not far enough to press anything.
  await screen.findByRole("button", { name: /view all printings/i });
}

/**
 * `Set deck image` changes nothing on this panel — the cover is drawn on the gallery and the
 * editor's header — so both of its answers are toasts, and its refusal was silent before them.
 */
it("says a deck image set from the rail, and a refused one", async () => {
  deckUpdate.mockResolvedValue({});
  await renderFromDeck();
  await userEvent.click(screen.getByRole("button", { name: "Set deck image" }));
  await waitFor(() =>
    expect(useNotifications.getState().notices[0]).toMatchObject({
      title: expect.stringMatching(/^Set “.+” as the deck image$/),
      tone: "success",
    }),
  );

  deckUpdate.mockRejectedValue("That deck is gone.");
  await userEvent.click(screen.getByRole("button", { name: "Set deck image" }));
  await waitFor(() =>
    expect(useNotifications.getState().notices[0]).toMatchObject({
      title: "Couldn't set the deck image",
      body: "That deck is gone.",
      tone: "error",
    }),
  );
});

it("offers every label the reader has, not only the ones this deck's list wears", async () => {
  // **The bug, stated as its cause.** The picker was built from `deck.labels`, which comes off
  // `deck_get` — and `ipc.ts` says outright at `deckLabelList` that it *cannot* answer a label
  // nothing is wearing. So the label a reader made and has not used in this deck yet was missing
  // from the one control they would use to apply it, which reads as "my labels are gone".
  deckLabelAll.mockResolvedValue([
    { id: 7, name: "Needs testing", color: "#d9b95c", cardCount: 4, deckCount: 1 },
    { id: 8, name: "Cut candidate", color: "#d3202a", cardCount: 0, deckCount: 0 },
  ]);
  await renderFromDeck();

  await userEvent.click(screen.getByRole("button", { name: "Label" }));

  // **The order is the assertion as much as the membership is.** Both commands answer
  // most-used-first, which `features/decks/CLAUDE.md` names as one of this app's two exemptions
  // from the alphabetical option-list rule — an order that *is* the information. In-use first,
  // then the rest, and no label in both halves.
  // `waitFor` rather than `findAllBy`: the popup opens with whatever has landed, and a query that
  // resolved on the first render would be asserting about a list that is still two reads short.
  await waitFor(() =>
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "No label",
      "Needs testing",
      "Cut candidate",
      "Create new…",
    ]),
  );

  // And it writes: a label offered but not wired would be the silently inert control this file's
  // deck test already exists to catch.
  await userEvent.click(screen.getByRole("option", { name: "Cut candidate" }));
  await waitFor(() => expect(deckCardSetLabel).toHaveBeenCalledWith(1, "c1", 2, "live", null, 8));
});

it("draws the worn label's own colour on the closed picker", async () => {
  // **The gap this closes.** The rows have always carried a swatch; the trigger drew the name
  // alone — so the state a reader spends all their time in, the picker *closed*, was the one
  // place in the app where a label was only a word. Colour is how two labels are told apart
  // everywhere else.
  deckLabelAll.mockResolvedValue([
    { id: 7, name: "Needs testing", color: "#d9b95c", cardCount: 4, deckCount: 1 },
  ]);
  await renderFromDeck({ wearing: 7 });

  const trigger = screen.getByRole("button", { name: "Label" });
  await waitFor(() => expect(trigger).toHaveTextContent("Needs testing"));
  // `span[aria-hidden]` rather than `[aria-hidden]`: the chevron is aria-hidden too, and a
  // selector that matched either would go green on the arrow if the swatch never drew.
  const swatch = trigger.querySelector("span[aria-hidden='true']");
  // The stored hex, not merely *a* colour. `labelColorCss` answers a fallback grey for anything
  // it cannot read, so a presence check would pass while the picker told the reader the wrong
  // thing. jsdom normalises an inline hex to `rgb()`, which is `CardStack.test.tsx`'s spelling.
  expect(swatch?.getAttribute("style")).toContain("background-color: rgb(217, 185, 92)");
});

it("draws no swatch on the closed picker when the card wears no label", async () => {
  // Why the "No label" row carries no icon at all: an unset picker draws its words alone rather
  // than a swatch of some colour standing for the absence of one.
  await renderFromDeck();

  const trigger = screen.getByRole("button", { name: "Label" });
  await waitFor(() => expect(trigger).toHaveTextContent("No label"));
  expect(trigger.querySelector("span[aria-hidden='true']")).toBeNull();
});

it("asks for the app-wide label list only where the pickers are drawn", async () => {
  // A card opened off a wall has no deck behind it and nothing to do with a label, so it must
  // not pay for the read — `scope.deckControls` is the same fact the pickers are drawn on.
  renderModal("c1");
  await screen.findByRole("dialog");
  await waitFor(() => expect(cardPrintings).toHaveBeenCalled());

  expect(deckLabelAll).not.toHaveBeenCalled();
});

it("makes a category from the picker and files the card into it", async () => {
  await renderFromDeck();

  await userEvent.click(screen.getByRole("button", { name: /^category/i }));
  // The typed text is both the filter and the name — one field, two jobs, which is
  // `AddLabelDialog`'s grammar. Nothing in this deck matches it, and the create row is still
  // there: it is the last row of the list at every query rather than one that appears when a
  // search fails.
  await userEvent.type(screen.getByRole("combobox"), "Ramp");
  await userEvent.click(screen.getByRole("option", { name: /^create/i }));

  // …and it travels, so the reader is not asked for the same word twice.
  expect(await screen.findByLabelText("New category")).toHaveValue("Ramp");

  await userEvent.click(screen.getByRole("button", { name: /^Create/ }));
  // Made in the list the card was opened from — `live` here — since each list has its own piles.
  await waitFor(() => expect(deckCategoryCreate).toHaveBeenCalledWith(1, "live", "Ramp"));
  // deckId, cardId, from, to, toName, variant, finish — the new pile is the destination of the
  // very same move a pick would have made, which is the whole point of creating one from here.
  await waitFor(() =>
    expect(deckMoveCard).toHaveBeenCalledWith(1, "c1", 2, 42, null, "live", null),
  );
});

it("makes a label with a colour from the app's own palette, and puts it on the card", async () => {
  // `deck_labels.color` is NOT NULL and `deck_label_create` refuses a name with no colour rather
  // than inventing one — so the picker is not decoration, and the hex it writes comes from
  // `labelColors.ts` rather than from anything typed into this feature.
  await renderFromDeck();

  await userEvent.click(screen.getByRole("button", { name: "Label" }));
  await userEvent.type(screen.getByRole("combobox"), "Cut");
  await userEvent.click(screen.getByRole("option", { name: /^create/i }));

  expect(await screen.findByLabelText("New label")).toHaveValue("Cut");

  await userEvent.click(screen.getByRole("button", { name: "Choose label color" }));
  const ember = LABEL_COLORS.find((c) => c.label === "Ember");
  await userEvent.click(await screen.findByRole("button", { name: "Ember" }));

  await userEvent.click(screen.getByRole("button", { name: /^Create/ }));
  await waitFor(() => expect(deckLabelCreate).toHaveBeenCalledWith(1, "Cut", ember?.hex));
  // The created label is then worn, which is the second half of one act — `mutateAsync` and an
  // explicit chain, because a `mutate`-scoped callback is dropped when its observer unmounts.
  await waitFor(() => expect(deckCardSetLabel).toHaveBeenCalledWith(1, "c1", 2, "live", null, 8));
});

/**
 * The two printings the list offers in the tests below — the open card's own and one other,
 * which is the smallest list on which a pick can mean anything.
 *
 * **Every field of `Printing` is spelled out, and that is not ceremony.** This was four keys per
 * row while the control was a combobox, which read only `id`, `setName`, `setCode` and
 * `collectorNumber`. `CardModalPrintings` draws the whole row, and the first thing it did with
 * the short fixture was throw out of `LangBadge`: `lang` was `undefined`, `undefined !== "en"`
 * is true, and `languageName` calls `.toLowerCase()` on it. That is a **fixture** fault rather
 * than a product one — `lang` is `String` in the crate (`card.rs`) and `string` in `ipc.ts`, so
 * no real row can be missing it — but a partial object behind a cast is exactly how a suite comes
 * to encode a state the app cannot be in, and the fix is the row, not a guard for an impossible
 * value.
 */
const printings = {
  items: [
    {
      id: "c1",
      setCode: "lea",
      setName: "Limited Edition Alpha",
      collectorNumber: "161",
      releasedAt: "1993-08-05",
      rarity: "rare",
      illustrationId: null,
      artist: "Christopher Rush",
      lang: "en",
      finishes: "nonfoil",
      finishPrices: { nonfoil: 620, foil: null, etched: null },
      promo: false,
      promoTypes: null,
      fullArt: false,
    },
    {
      id: "c2",
      setCode: "leb",
      setName: "Limited Edition Beta",
      collectorNumber: "161",
      releasedAt: "1993-10-04",
      rarity: "rare",
      illustrationId: null,
      artist: "Christopher Rush",
      lang: "en",
      finishes: "nonfoil",
      finishPrices: { nonfoil: 410, foil: null, etched: null },
      promo: false,
      promoTypes: null,
      fullArt: false,
    },
  ],
  total: 2,
};

/**
 * Press the Beta row in the printings list.
 *
 * **The control moved and its meaning did not**, which is the whole point of leaving these three
 * tests pointed at the same `pickPrinting`: the combobox in the controls column became a list in
 * the main content area on 2026-09-03, and a press on a row is still a *swap* behind a deck row
 * and a *browse* without one. If that ever stops being true these three go red, which is what
 * they are for.
 *
 * Two names rather than one, because the row says what the press will do: from a deck row it
 * names the pile it will rewrite, and from a wall it only offers to show the printing.
 */
async function pickBeta() {
  await userEvent.click(
    await screen.findByRole("button", {
      name: /^(Use this printing \(LEB 161\) in |Show LEB · 161)/,
    }),
  );
}

it("swaps the deck's printing when one is picked out of the printings list", async () => {
  // **The picker used to browse**, which left `paneDeckContext.cardId` on the printing the deck
  // still played while the panel drew another one — half of what a reader reports as the modal
  // going out of sync. It is the swap now, and it is `useDeck.swapPrinting`: the same command
  // `AllPrintingsDialog`'s tiles press, so the two doors into one act cannot come to disagree.
  cardPrintings.mockResolvedValue(printings);
  await renderFromDeck();

  await pickBeta();

  // deckId, from, to, categoryId, variant, finish — the row's whole address, with the finish
  // carried across rather than cleared: the reader is choosing a printing, not an object.
  await waitFor(() =>
    expect(deckSwapPrinting).toHaveBeenCalledWith(1, "c1", "c2", 2, "live", null),
  );
  // And the modal follows the row, which is the half a swap that only wrote would leave broken:
  // the re-anchor lives on the mutation (`useDeck`'s `reanchorPane`), so this is the same write
  // the printings wall gets for free.
  await waitFor(() =>
    expect(useAppStore.getState().paneDeckContext).toEqual({ ...deckRow, cardId: "c2" }),
  );
  expect(useAppStore.getState().selectedCardId).toBe("c2");
});

it("browses instead of swapping where there is no deck row to write to", async () => {
  // **Only where there is a deck row.** On the search, collection, wishlist and tags walls there
  // is nothing to rewrite, so the pick stays `viewPrinting` — which moves the open card and
  // deliberately leaves the (already empty) deck context alone.
  cardPrintings.mockResolvedValue(printings);
  renderModal("c1");
  await screen.findByRole("button", { name: /view all printings/i });

  await pickBeta();

  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c2"));
  expect(deckSwapPrinting).not.toHaveBeenCalled();
  expect(useAppStore.getState().paneDeckContext).toBeNull();
});

it("says a refused swap rather than swallowing it", async () => {
  // Every write this file makes reports in words; this one has to do it through a `mutate`-scoped
  // callback, because the mutation is `useDeck`'s single definition and a sentence written onto
  // it would appear on the editor's own surfaces too.
  cardPrintings.mockResolvedValue(printings);
  deckSwapPrinting.mockRejectedValue(new Error("deck is gone"));
  await renderFromDeck();

  await pickBeta();

  expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't use that printing/i);
});

/**
 * The Recently viewed recorder. **Counted, not merely called**: the whole claim is *once per
 * distinct card*, and a recorder that fired on every render would pass a `toHaveBeenCalledWith`
 * while writing the list on every keystroke in the modal.
 */
it("records the card it opens once, and refreshes the strip when the write lands", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  useAppStore.getState().setSelectedCardId("c1");
  // **`reactStrictMode: true`, because the ref is what this is about**: without it a mount effect
  // runs once whatever the recorder does, and "exactly once" would pass over a recorder with no
  // guard at all. A `StrictMode` wrapper element does not double-invoke here; the option does.
  render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
    { reactStrictMode: true },
  );

  await screen.findByRole("dialog", { name: /lightning bolt/i });
  await waitFor(() => expect(recordRecentCard).toHaveBeenCalledExactlyOnceWith("c1"));
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["recentCards"] }));
});

it("records each new card once as the open card changes, and again after a close", async () => {
  renderModal("c1");
  await waitFor(() => expect(recordRecentCard).toHaveBeenCalledTimes(1));

  act(() => useAppStore.getState().setSelectedCardId("c2"));
  await waitFor(() => expect(recordRecentCard).toHaveBeenLastCalledWith("c2"));
  expect(recordRecentCard).toHaveBeenCalledTimes(2);

  // Closing and opening the same card again is a new open: it moves the card to the front.
  act(() => useAppStore.getState().setSelectedCardId(null));
  act(() => useAppStore.getState().setSelectedCardId("c2"));
  await waitFor(() => expect(recordRecentCard).toHaveBeenCalledTimes(3));
  expect(recordRecentCard).toHaveBeenLastCalledWith("c2");
});

it("ignores a refused recording and still draws the card", async () => {
  // BUSY under a sync is the realistic refusal, and what it costs is one tile on the home page —
  // never an alert in the card a reader just opened.
  recordRecentCard.mockRejectedValue(new Error("busy"));
  renderModal("c1");

  expect(await screen.findByRole("dialog", { name: /lightning bolt/i })).toBeInTheDocument();
  await waitFor(() => expect(recordRecentCard).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("follows the card into the pile a category pick filed it in", async () => {
  // **The reported case.** The write landed and the context did not move, so the picker went on
  // reading the pile the card had left. Both halves are asserted, because a fix that moved only
  // the id would leave the modal's `4× in …` line naming the old pile — a category is a row the
  // reader named, so nothing downstream can translate the id back into a word.
  await renderFromDeck();

  await userEvent.click(screen.getByRole("button", { name: /^category/i }));
  await userEvent.click(await screen.findByRole("option", { name: "Lands" }));

  await waitFor(() => expect(deckMoveCard).toHaveBeenCalledWith(1, "c1", 2, 3, null, "live", null));
  await waitFor(() =>
    expect(useAppStore.getState().paneDeckContext).toEqual({
      ...deckRow,
      categoryId: 3,
      categoryName: "Lands",
    }),
  );
});

/**
 * **Issue #474 — removing a card must not take the walk away with it.**
 *
 * Every removal in this app deletes a row rather than zeroing one, and a deleted row is not a
 * stop on the walk — so the modal open over it used to lose its place the moment the write
 * landed: `at` went to `-1`, both chevrons unmounted, and `onPanelKeyDown` returned on every
 * press. The reader reported it as *removing the card leaves you on that page and prevents
 * navigation to the next card*, and named it a regression of #178, which is the pass that gave
 * the arrows to this surface in the first place.
 *
 * The deck's stops, in the order the desk draws them. One printing per stop is enough here — the
 * two-rows-of-one-printing case is `sameDeckSlot`'s and is pinned in `cardReturn.test.ts`.
 */
function deckStop(cardId: string, name: string) {
  return { cardId, oracleId: `o-${cardId}`, name, deck: { ...deckRow, cardId } };
}

const DECK_WALK = [
  deckStop("c0", "Ancestral Recall"),
  deckStop("c1", "Lightning Bolt"),
  deckStop("c2", "Black Lotus"),
];

/** Publish a deck walk, the way `DeckEditor` does on every render of the desk. */
function publishDeckWalk(stops: typeof DECK_WALK) {
  act(() => {
    useAppStore.setState({ cardWalk: { label: "the deck", stops } });
  });
}

/**
 * A deck holding a row per stop — **one copy of `opened`, two of the rest.**
 *
 * The single copy is what makes one press of `−` a removal. The others matter for a reason that
 * is easy to miss and cost this file two red tests: `QuantityStepper` sets `disabled` on `−` at
 * its floor, a disabled button drops the caret to `<body>`, and the panel's arrow handler never
 * hears a press made from outside the panel. A deck whose next card had no row would therefore
 * fail the keyboard assertions for a reason the app does not have — every card a reader lands on
 * is a card the deck holds at least one of.
 */
function deckOfThree(opened: string) {
  const fixture = deckDetail();
  return {
    ...fixture,
    cards: DECK_WALK.map((stop, i) => ({
      ...fixture.cards[0],
      id: 9 + i,
      cardId: stop.cardId,
      quantity: stop.cardId === opened ? 1 : 2,
    })),
  };
}

/** The modal open on the deck's middle card, one copy of it in the deck. */
async function renderOnDeckWalk(opened = "c1") {
  deckGet.mockResolvedValue(deckOfThree(opened));
  deckSetCardQuantity.mockResolvedValue({ quantity: 0, removed: true });
  useAppStore.setState({
    activeView: "decks",
    cardWalk: { label: "the deck", stops: DECK_WALK },
  });
  useAppStore.getState().openCardFromDeck({ ...deckRow, cardId: opened });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );
  await screen.findByRole("dialog");
  return screen.findByRole("button", { name: /decrease copies of lightning bolt/i });
}

it("steps onto the next card when the deck row behind the open one is removed", async () => {
  const down = await renderOnDeckWalk();

  await userEvent.click(down);
  // **A cut, not the absolute write** (issue #1494): the stepper hands the row it cuts from, as
  // the editor's does, so the copies the deck held go to `Recently removed` with it.
  await waitFor(() => expect(deckToCollection).toHaveBeenCalledWith(10, 1));
  expect(deckSetCardQuantity).not.toHaveBeenCalled();

  // **The full six-field address, not just the id.** A move that carried only `selectedCardId`
  // would leave the modal drawing the next card with the *removed* row's stepper and pickers
  // still addressed at a row that no longer exists — which is the failure `unanchorPane` existed
  // to prevent, reintroduced one card along.
  await waitFor(() =>
    expect(useAppStore.getState().paneDeckContext).toEqual({ ...deckRow, cardId: "c2" }),
  );
  expect(useAppStore.getState().selectedCardId).toBe("c2");
});

it("keeps the chevrons and the arrow keys alive across a removal", async () => {
  // **The reader's own words, and the half a store assertion cannot make.** Landing on the next
  // card is only the fix if the walk is still walkable from there — the bug was two unmounted
  // chevrons and a dead key, so those are what this asserts.
  const down = await renderOnDeckWalk();
  await userEvent.click(down);
  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c2"));

  // The desk republishes without the row it has just lost, which is what makes the walk two stops.
  publishDeckWalk([DECK_WALK[0], DECK_WALK[2]]);

  expect(await screen.findByRole("button", { name: /previous card in the deck/i })).toBeEnabled();
  // **The half that nearly shipped broken, and the reason it is asserted separately from the
  // press below.** `QuantityStepper` puts the `disabled` attribute on `−` the moment the count
  // reaches its floor, and a `disabled` element holding the caret drops it to `<body>` with no
  // `blur` and no `focusout` — so the very press that removes the card also takes the arrows
  // away, with both chevrons still drawn and enabled. Measured here as
  // `document.activeElement === BODY` before `Dialog`'s `caretPulse` settle was wired.
  await waitFor(() => expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull());

  await userEvent.keyboard("{ArrowLeft}");
  expect(useAppStore.getState().selectedCardId).toBe("c0");
});

it("falls back to the previous card when the last row of the walk is removed", async () => {
  // Every list does this at its end, and the alternative is worse than it looks: a cut of the
  // last card would otherwise leave the reader on a card that is not in the deck, which is
  // exactly the state this whole fix exists to get them out of.
  const down = await renderOnDeckWalk("c2");

  await userEvent.click(down);

  await waitFor(() =>
    expect(useAppStore.getState().paneDeckContext).toEqual({ ...deckRow, cardId: "c1" }),
  );
});

it("walks back onto the removed card when the row comes back", async () => {
  // **What Ctrl+Z has to mean while a card is open.** `DeckEditor` binds undo on `window` and it
  // yields only inside a text field, so the press reaches straight past this panel — and *put
  // that card back* has to include putting the reader back on it, or the app has silently moved
  // them somewhere and kept them there.
  //
  // The walk is driven by hand here because `DeckEditor` is not in this tree: the desk
  // republishes without the row at the press, and with it again when the undo lands.
  const down = await renderOnDeckWalk();
  await userEvent.click(down);
  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c2"));
  publishDeckWalk([DECK_WALK[0], DECK_WALK[2]]);

  publishDeckWalk(DECK_WALK);

  await waitFor(() =>
    expect(useAppStore.getState().paneDeckContext).toEqual({ ...deckRow, cardId: "c1" }),
  );
  // Spent, so a second reappearance of the same row later cannot yank the reader a second time.
  expect(useAppStore.getState().paneReturns).toEqual([]);
});

it("does not walk back onto a card the reader has stepped away from", async () => {
  // **The rule the memory rests on.** It is only live while the app is still standing where it
  // put them; a chevron, an arrow or a close all go through an opener, and every opener spends
  // it. Without that, a row restored in another window ten minutes later would haul the modal
  // off whatever the reader had since opened.
  const down = await renderOnDeckWalk();
  await userEvent.click(down);
  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c2"));
  publishDeckWalk([DECK_WALK[0], DECK_WALK[2]]);
  // The press that removed the card dropped the caret to `<body>`, and `Dialog`'s `caretPulse`
  // settle hands it back to the panel on an animation frame — the case above says why. An arrow
  // pressed before that frame lands on `<body>` and walks nothing: CI's `expected 'c2' to be
  // 'c0'`, reproduced every time with `requestAnimationFrame` delayed by 150ms.
  await waitFor(() => expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull());

  await userEvent.keyboard("{ArrowLeft}");
  expect(useAppStore.getState().selectedCardId).toBe("c0");

  publishDeckWalk(DECK_WALK);

  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c0"));
});

it("steps onto the next card when a collection entry is stepped to zero", async () => {
  // **The same defect on the reader's own lists** — `collection_set_quantity` at zero `DELETE`s
  // the entry, so the tile leaves the wall and the stop leaves the walk exactly as a cut deck row
  // does. It is a second surface rather than a second mechanism: the plan is made off the same
  // walk and spent through the same store action.
  collectionList.mockResolvedValue({ items: [{ id: 42, cardId: "c1", quantity: 1 }], total: 1 });
  collectionSetQuantity.mockResolvedValue({ id: 42, quantity: 0 });
  useAppStore.setState({
    activeView: "collection",
    cardWalk: {
      label: "your collection",
      stops: [
        { cardId: "c1", oracleId: "o1", name: "Lightning Bolt", deck: null },
        { cardId: "c2", oracleId: "o2", name: "Black Lotus", deck: null },
      ],
    },
  });
  renderModal("c1");
  await screen.findByRole("dialog");

  const down = await screen.findByRole("button", {
    name: /decrease copies of lightning bolt you own/i,
  });
  await userEvent.click(down);

  await waitFor(() => expect(collectionSetQuantity).toHaveBeenCalledWith(42, 0));
  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c2"));
  // A wall's stop names no deck row, so the reader lands there the way every non-deck surface in
  // this app opens a card — with no context to address a stepper at somebody's Sideboard.
  expect(useAppStore.getState().paneDeckContext).toBeNull();
});

/**
 * Issue #564 — **a collection card is read-only until the reader presses `Edit`**, and then its
 * foil control and its printing rows write to one row.
 *
 * The rows are as much of `CollectionRow` as the modal reads: the id every write is addressed by,
 * the printing and the finish `Edit` filters on, and the three facts its picker names a row by.
 */
function copyRow(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    cardId: "c1",
    finish: "nonfoil",
    condition: "NM",
    quantity: 2,
    folderName: null,
    ...over,
  };
}

/** Open `c1` on the collection's own surface, as the wall does — `openCardAsFinish`. */
function renderFromCollection(finish: "nonfoil" | "foil" | null = null) {
  useAppStore.setState({ activeView: "collection" });
  useAppStore.getState().openCardAsFinish("c1", finish);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CardDetailModal />
    </QueryClientProvider>,
  );
}

/** The collection's folder census with one deck's group in it — issue #1537's copies. */
const DECK_GROUP = {
  id: 9,
  parentId: null,
  name: "Burn",
  kind: "deck",
  deckId: 3,
  sortOrder: 0,
  locked: false,
};

it("says the deck's sentence rather than stepping a copy held in a deck's group", async () => {
  // Issue #1537 A and B: the only copy of the printing sits in a deck's folder, so a press here
  // would change what the deck owns behind its back. The Collection page refuses it; so does this.
  collectionFolderList.mockResolvedValue([DECK_GROUP]);
  collectionList.mockResolvedValue({
    items: [copyRow(42, { quantity: 1, folderId: 9, folderName: "Burn" })],
    total: 1,
  });
  useAppStore.setState({ activeView: "collection" });
  renderModal("c1");
  await screen.findByRole("dialog");

  const up = await screen.findByRole("button", {
    name: /increase copies of lightning bolt you own/i,
  });
  await waitFor(() => expect(collectionFolderList).toHaveBeenCalled());
  await userEvent.click(up);

  expect(
    await screen.findByText("In Burn. Remove it from the deck to change the quantity."),
  ).toBeInTheDocument();
  expect(collectionSetQuantity).not.toHaveBeenCalled();
  expect(collectionAdd).not.toHaveBeenCalled();
});

it("does not enter Edit on a copy held in a deck's group, and says why", async () => {
  // Issue #1537 C: the deck reads its copy at its printing and finish, so neither may move here.
  collectionFolderList.mockResolvedValue([DECK_GROUP]);
  cardPrintings.mockResolvedValue(printings);
  collectionList.mockResolvedValue({
    items: [copyRow(42, { folderId: 9, folderName: "Burn" })],
    total: 1,
  });
  renderFromCollection("nonfoil");

  const edit = await screen.findByRole("button", { name: "Edit this copy" });
  await waitFor(() => expect(collectionFolderList).toHaveBeenCalled());
  await userEvent.click(edit);

  expect(
    await screen.findByText("In Burn. Remove it from the deck to change this copy."),
  ).toBeInTheDocument();
  expect(useAppStore.getState().paneCopy).toBeNull();
  expect(screen.queryByRole("button", { name: "Done editing" })).toBeNull();
});

it("keeps a collection card read-only until Edit is pressed", async () => {
  cardPrintings.mockResolvedValue(printings);
  collectionList.mockResolvedValue({ items: [copyRow(42)], total: 1 });
  renderFromCollection();

  expect(await screen.findByRole("button", { name: "Edit this copy" })).toBeInTheDocument();
  // The printing row still only offers to show the printing, and pressing it browses.
  await userEvent.click(await screen.findByRole("button", { name: /^Show LEB · 161/ }));
  await waitFor(() => expect(useAppStore.getState().selectedCardId).toBe("c2"));
  expect(collectionSetPrinting).not.toHaveBeenCalled();
  expect(useAppStore.getState().paneCopy).toBeNull();
});

it("moves the copy onto a printing picked once Edit is on, and follows it there", async () => {
  cardPrintings.mockResolvedValue(printings);
  collectionList.mockResolvedValue({ items: [copyRow(42)], total: 1 });
  // A fold: the Beta printing already had a row at this grain, so the answer names *that* row.
  collectionSetPrinting.mockResolvedValue({ id: 77, quantity: 5, removed: false });
  renderFromCollection("nonfoil");

  await userEvent.click(await screen.findByRole("button", { name: "Edit this copy" }));
  expect(await screen.findByRole("button", { name: "Done editing" })).toHaveFocus();
  expect(screen.getByText(/^Editing/)).toBeInTheDocument();

  await userEvent.click(await screen.findByRole("button", { name: "Change this copy to LEB 161" }));
  await waitFor(() => expect(collectionSetPrinting).toHaveBeenCalledWith(42, "c2"));
  await waitFor(() => expect(useAppStore.getState().paneCopy).toEqual({ entryId: 77 }));
  expect(useAppStore.getState().selectedCardId).toBe("c2");
  expect(useAppStore.getState().paneFinish).toBe("nonfoil");
});

it("sets the copy's finish once Edit is on, where it only viewed it before", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  collectionList.mockResolvedValue({ items: [copyRow(42)], total: 1 });
  renderFromCollection("nonfoil");

  expect(await screen.findByRole("button", { name: "View as foil" })).toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: "Edit this copy" }));
  await userEvent.click(await screen.findByRole("button", { name: "Set as foil" }));

  await waitFor(() => expect(collectionUpdate).toHaveBeenCalledWith(42, { finish: "foil" }));
  await waitFor(() => expect(useAppStore.getState().paneFinish).toBe("foil"));
  expect(useAppStore.getState().paneCopy).toEqual({ entryId: 42 });
});

it("sets the copy's finish from the picture's right-click menu too (issue #1679)", async () => {
  // The menu's finish rows are the buttons' handler, so behind a copy being edited they write
  // through the same `collection_update` — and say `Set as`, as the buttons do.
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  collectionList.mockResolvedValue({ items: [copyRow(42)], total: 1 });
  useAppStore.setState({ activeView: "collection" });
  useAppStore.getState().openCardAsFinish("c1", "nonfoil");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CardToDeckProvider>
        <ContextMenuProvider>
          <CardDetailModal />
        </ContextMenuProvider>
      </CardToDeckProvider>
    </QueryClientProvider>,
  );

  await userEvent.click(await screen.findByRole("button", { name: "Edit this copy" }));
  await screen.findByRole("button", { name: "Set as foil" });
  const picture = await screen.findByAltText("Lightning Bolt");
  act(() => {
    picture.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const menu = await screen.findByRole("menu");
  await userEvent.click(within(menu).getByRole("menuitem", { name: "Set as foil" }));

  await waitFor(() => expect(collectionUpdate).toHaveBeenCalledWith(42, { finish: "foil" }));
});

it("asks which copy to edit when the printing is held in more than one row", async () => {
  collectionList.mockResolvedValue({
    items: [copyRow(42), copyRow(43, { condition: "LP", quantity: 1, folderName: "Binder" })],
    total: 2,
  });
  renderFromCollection();

  await userEvent.click(await screen.findByRole("button", { name: /^copy to edit/i }));
  await userEvent.click(await screen.findByRole("option", { name: /1× Lightly played/ }));

  await waitFor(() => expect(useAppStore.getState().paneCopy).toEqual({ entryId: 43 }));
});

it("offers to edit only the rows at the finish the tile named", async () => {
  // A foil tile and a regular tile are two tiles; the foil one must not offer the regular copy.
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  collectionList.mockResolvedValue({
    items: [copyRow(42), copyRow(43, { finish: "foil" })],
    total: 2,
  });
  renderFromCollection("foil");

  await userEvent.click(await screen.findByRole("button", { name: "Edit this copy" }));
  await waitFor(() => expect(useAppStore.getState().paneCopy).toEqual({ entryId: 43 }));
});

it("refuses to move a foil copy onto a printing never made in foil", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["nonfoil","foil"]' });
  cardPrintings.mockResolvedValue({
    ...printings,
    items: printings.items.map((p) => ({ ...p, finishes: '["nonfoil"]' })),
  });
  collectionList.mockResolvedValue({ items: [copyRow(42, { finish: "foil" })], total: 1 });
  renderFromCollection("foil");

  await userEvent.click(await screen.findByRole("button", { name: "Edit this copy" }));
  await userEvent.click(await screen.findByRole("button", { name: "Change this copy to LEB 161" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/has no foil version/);
  expect(collectionSetPrinting).not.toHaveBeenCalled();
});

it("goes back to reading on Done", async () => {
  cardPrintings.mockResolvedValue(printings);
  collectionList.mockResolvedValue({ items: [copyRow(42)], total: 1 });
  renderFromCollection();

  await userEvent.click(await screen.findByRole("button", { name: "Edit this copy" }));
  await userEvent.click(await screen.findByRole("button", { name: "Done editing" }));

  expect(useAppStore.getState().paneCopy).toBeNull();
  expect(await screen.findByRole("button", { name: "Edit this copy" })).toHaveFocus();
  expect(screen.getByRole("button", { name: /^Show LEB · 161/ })).toBeInTheDocument();
});

it("draws no Edit off the collection's own surface", async () => {
  collectionList.mockResolvedValue({ items: [copyRow(42)], total: 1 });
  renderModal("c1");
  await screen.findByRole("button", { name: "Add to collection" });
  expect(screen.queryByRole("button", { name: /^edit/i })).toBeNull();
});

/**
 * Issue #1561 — **`paneFinish` is a view seed, and `viewPrinting` keeps it across a step on
 * purpose**, so a foil tile browsed to a printing never made in foil must not act as a foil copy
 * of it: not in the link, not in the menu's add, and not in which rows `Edit` offers.
 */
it("drops a foil tile's finish on a step to a printing never made in foil", async () => {
  const foiled = { ...detail, finishes: '["nonfoil","foil"]' };
  const plainOnly = { ...detail, id: "c2", setCode: "leb", finishes: '["nonfoil"]' };
  cardDetail.mockImplementation((id: string) => Promise.resolve(id === "c2" ? plainOnly : foiled));
  collectionList.mockResolvedValue({
    items: [copyRow(43, { finish: "foil" }), copyRow(44, { cardId: "c2" })],
    total: 2,
  });
  renderFromCollection("foil");
  await screen.findByRole("button", { name: "View as nonfoil" });

  act(() => useAppStore.getState().viewPrinting("c2"));
  await screen.findByRole("button", { name: "No foil" });
  // The seed is kept in the store — it is the readers that must not take it as a fact.
  expect(useAppStore.getState().paneFinish).toBe("foil");

  // The reader's plain copy of the printing on screen is editable…
  await userEvent.click(await screen.findByRole("button", { name: "Edit this copy" }));
  await waitFor(() => expect(useAppStore.getState().paneCopy).toEqual({ entryId: 44 }));
  await userEvent.click(screen.getByRole("button", { name: "Done editing" }));

  // …and the link shops for the copy that exists.
  await userEvent.click(await screen.findByRole("button", { name: "Open on TCGplayer" }));
  await waitFor(() =>
    expect(vi.mocked(openExternal)).toHaveBeenCalledExactlyOnceWith(
      "https://www.tcgplayer.com/product/1174?Printing=Normal",
    ),
  );
});

it("files a foil+etched printing's added copy as foil, never an assumed nonfoil", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["foil","etched"]' });
  renderModal("c1");

  await userEvent.click(await screen.findByRole("button", { name: "Add to collection" }));

  await waitFor(() =>
    expect(collectionAdd).toHaveBeenCalledWith(
      expect.objectContaining({ cardId: "c1", finish: "foil" }),
    ),
  );
  expect(collectionAdd).not.toHaveBeenCalledWith(expect.objectContaining({ finish: "nonfoil" }));
});

it("steps a foil+etched printing's first copy in as foil from the owned stepper", async () => {
  cardDetail.mockResolvedValue({ ...detail, finishes: '["foil","etched"]' });
  useAppStore.setState({ activeView: "collection" });
  renderModal("c1");

  await userEvent.click(
    await screen.findByRole("button", { name: /increase copies of lightning bolt you own/i }),
  );

  await waitFor(() =>
    expect(collectionAdd).toHaveBeenCalledWith(
      expect.objectContaining({ cardId: "c1", finish: "foil", quantity: 1 }),
    ),
  );
});
