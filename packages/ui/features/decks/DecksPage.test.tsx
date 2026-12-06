import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { DeckFolder, DeckRow, FormatSpec, ImportMatch, SyncStatus } from "@/lib/ipc";
import { cardImageUrl } from "@/lib/images";
import { openDropdown, pickOption } from "@/test-dropdown";
import { FOLDER_GUIDE_ATTR } from "./FolderTree";
import { spec } from "./validation/fixtures";

const deckList = vi.hoisted(() => vi.fn());
/** Read by `DeckSettingsDialog`, which the gallery hosts — and **only** while it is open, which
 *  is what one of the cases below asserts. */
const deckGet = vi.hoisted(() => vi.fn());
const deckCreate = vi.hoisted(() => vi.fn());
const deckUpdate = vi.hoisted(() => vi.fn());
const deckDelete = vi.hoisted(() => vi.fn());
const deckDuplicate = vi.hoisted(() => vi.fn());
const deckSetFolder = vi.hoisted(() => vi.fn());
const deckFolderList = vi.hoisted(() => vi.fn());
const deckFolderCreate = vi.hoisted(() => vi.fn());
const deckFolderRename = vi.hoisted(() => vi.fn());
const deckFolderMove = vi.hoisted(() => vi.fn());
/** The folder drag's whole write: one command places a level, `sort_order` from each id's
 *  position and `parent_id` from the argument. */
const deckFolderReorder = vi.hoisted(() => vi.fn());
const deckFolderDelete = vi.hoisted(() => vi.fn());
const formatSpecs = vi.hoisted(() => vi.fn());
/**
 * The three reads the overview added, and the one write.
 *
 * `deckPipCosts` is asked unconditionally — one row set for the whole gallery — while
 * `deckBracketReads` is `enabled`-gated on the caller's id list, which is why one of the cases
 * below can assert it is never called at all. `deckSort`/`setDeckSort` are the one `app_meta`
 * row behind "what order is the wall in", the `listView` pair's arrangement.
 */
const deckPipCosts = vi.hoisted(() => vi.fn());
const deckBracketReads = vi.hoisted(() => vi.fn());
const deckSort = vi.hoisted(() => vi.fn());
const setDeckSort = vi.hoisted(() => vi.fn());
/**
 * The one `app_meta` row behind how wide the folder tree is and whether it is folded to its rail.
 *
 * **It has to be here even for the cases that never touch the sidebar's edge.** The whole `ipc`
 * object is replaced by this mock, so a command left out is `undefined` — `useFolderPane`'s
 * `queryFn` throws a `TypeError`, the read settles in `error`, and the hook falls back to its
 * defaults. Every case in this file would go on passing over a tree whose stored answer can never
 * arrive, which is the shape of vacuous this mock has produced before.
 */
const deckFolderPane = vi.hoisted(() => vi.fn());
const setDeckFolderPane = vi.hoisted(() => vi.fn());
/** The one `app_meta` row behind "what does a new deck start on" — read by this screen and
 *  handed to both surfaces that make a deck. `null` here means no deck has been created on this
 *  install, which is the ordinary gallery's state as far as this preference is concerned. */
const deckLastFormat = vi.hoisted(() => vi.fn());
// The import dialog's three commands and the sync it reads to tell "your list is wrong" from
// "the card database is not filled in yet". Mounted only while the dialog is open, but the
// whole `ipc` object is replaced here, so a command left out is a `TypeError` rather than a
// missing answer.
const importResolve = vi.hoisted(() => vi.fn());
const deckImportCommit = vi.hoisted(() => vi.fn());
const importPickFile = vi.hoisted(() => vi.fn());
const syncStatus = vi.hoisted(() => vi.fn());
const deckSetViewState = vi.hoisted(() => vi.fn());
// The gallery warms the `art` crops its tiles draw. Fire-and-forget, so the stub only has to
// resolve; what it is called with is asserted in its own test below.
const prefetchImages = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@/lib/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ipc")>()),
  ipc: {
    prefetchImages,
    deckList,
    deckGet,
    deckCreate,
    deckUpdate,
    deckDelete,
    deckDuplicate,
    deckSetFolder,
    deckFolderList,
    deckFolderCreate,
    deckFolderRename,
    deckFolderMove,
    deckFolderReorder,
    deckFolderDelete,
    formatSpecs,
    deckLastFormat,
    deckPipCosts,
    deckBracketReads,
    deckSort,
    setDeckSort,
    deckFolderPane,
    setDeckFolderPane,
    importResolve,
    deckImportCommit,
    importPickFile,
    syncStatus,
    deckSetViewState,
  },
}));

import { DecksPage } from "./DecksPage";
import { ContextMenuProvider } from "@/components/menu/ContextMenuProvider";
import {
  TOOLTIP_OPEN_MS,
  TOOLTIP_PANEL_ID,
  TooltipProvider,
} from "@/components/tooltip/TooltipProvider";
import { FOLDER_DROP_LINE_ATTR } from "@/components/FolderDropLine";
import { DEFAULT_SECTION_ZOOMS, DEFAULT_ZOOM, ZOOM_SECTIONS } from "@/lib/cardZoom";
import { useNotifications } from "@/lib/notifications";
import { useAppStore } from "@/lib/store";
import { startPointerDrag } from "@/test-drag";
import { useTileLists } from "./tileLists";

/** Every notice raised so far, newest first — a receipt is asserted on the store, since this
 *  suite mounts no `Toaster`. `test-setup.ts` empties it after every case. */
const notices = () => useNotifications.getState().notices;

/** A deck with a cover, which is the only kind that can carry an artist credit. */
const BURN: DeckRow = {
  gameKey: "any",
  id: 4,
  name: "Burn",
  formatKey: "modern",
  formatName: "Modern",
  description: null,
  coverCardId: "0000419b-0bba-4488-8f7a-6194544ce91d",
  coverArtist: "Rebecca Guay",
  archived: false,
  cardCount: 60,
  updatedAt: 1_800_000_000,
  // The v8 deck columns, the v12 view-state ones, `separateXGroup` from v13 and `tokensOpen`
  // from v35 — the census is `DeckRow` itself rather than a count written here, which said
  // "eight" through two later columns.
  // Every real row carries all of them, so the fixture does too.
  coverKind: "card_art",
  folderId: null,
  notesOpen: false,
  theoryEnabled: false,
  virtualOnly: false,
  theoryMarkExact: true,
  theoryMarkName: true,
  theoryMarkUnplanned: true,
  theoryCardCount: 0,
  managedWishlist: "off",
  managedWishlistTokens: false,
  // How the editor was last read. The gallery draws none of the three — they are here because
  // every real row carries them.
  lastVariant: "live",
  lastGroupBy: "category",
  lastSortBy: "alphabetical",
  separateXGroup: false,
  tokensOpen: false,
  tokenMode: "managed",
  tokenRailIndex: -1,
  statsOpen: true,
  curveCreatures: false,
  todosOpen: false,
  syncUid: null,
  draft: false,
  defaultCategoryId: 0,
  bracket: 0,
  tags: [],
};

/** No cover, so no art and — the plan's ruling — no credit line at all. */
const DRAFT: DeckRow = {
  ...BURN,
  id: 5,
  name: "Sunday draft",
  formatKey: "limited",
  formatName: "Limited",
  coverCardId: null,
  coverArtist: null,
  cardCount: 40,
};

/** Filed away: sorted last by `deck_list`, and behind a disclosure here. */
const FILED: DeckRow = { ...BURN, id: 6, name: "Old Standard", archived: true, cardCount: 60 };

/** Two folders, one inside the other — flat rows, because `deck_folders` has no notion of
 *  depth and the tree is the reader's to build from `parentId`. */
const EDH: DeckFolder = { id: 1, parentId: null, name: "Commander", sortOrder: 0 };
const LEGENDS: DeckFolder = { id: 2, parentId: 1, name: "Legends", sortOrder: 0 };

/** Filed one level down, and the only fixture that keeps a theory list. */
const KENRITH: DeckRow = {
  ...BURN,
  id: 7,
  name: "Kenrith Two-Drops",
  formatKey: "commander",
  formatName: "Commander",
  coverArtist: "Kieran Yanner",
  cardCount: 100,
  folderId: 2,
  theoryEnabled: true,
  virtualOnly: false,
};

/**
 * The third kind: a deck the reader tracks without owning the cardboard.
 *
 * **`theoryEnabled` is spelled out as `false` rather than inherited**, even though `BURN` already
 * carries it, because the pair is the fixture's whole point: `theory_enabled` and `virtual_only`
 * are two columns spelling one three-way choice, and a row with both `true` is what Rust writes
 * the other column in the same patch to keep out. A reader arriving at this fixture should be
 * able to see which of the three rows of `deckKind.ts`'s table it is without opening `BURN`.
 */
const ARENA: DeckRow = {
  ...BURN,
  id: 9,
  name: "Arena Mono-Red",
  theoryEnabled: false,
  virtualOnly: true,
};

/** Two folders, three decks: `Burn` at the top level, `Sunday draft` in Commander and
 *  `Kenrith Two-Drops` one level further down in Legends. */
function withFolders() {
  deckFolderList.mockResolvedValue([EDH, LEGENDS]);
  deckList.mockResolvedValue([BURN, { ...DRAFT, folderId: 1 }, KENRITH]);
}

/**
 * The picker's rows as `format_specs` serves them: every seeded row, in `sort_order`,
 * including the one that is switched off.
 *
 * Only four cells matter to a picker — key, display name, `enabledInPicker` and the order —
 * so the two rows the shared fixture does not carry are built from one that does. The
 * authority for the seed itself is Task 2's Rust test, not this list.
 */
const PICKER: FormatSpec[] = [
  { ...spec("modern"), key: "standard", displayName: "Standard", sortOrder: 1 },
  {
    ...spec("modern"),
    key: "future",
    displayName: "Future Standard",
    enabledInPicker: false,
    sortOrder: 2,
  },
  spec("modern"),
  spec("commander"),
  spec("casual"),
];

/** The one printing `import_resolve` answers with here — everything the plan does not
 *  read filled in as nothing, `plan.test.ts`'s own builder cut to one row. */
const SOL_RING: ImportMatch = {
  cardId: "sol-ring",
  name: "Sol Ring",
  setCode: "ltc",
  collectorNumber: "285",
  lang: "en",
  oracleId: null,
  manaCost: null,
  cmc: null,
  typeLine: "Artifact",
  oracleText: null,
  colors: null,
  colorIdentity: null,
  legalities: null,
  power: null,
  toughness: null,
  layout: null,
  rarity: null,
  faces: null,
  gameChanger: false,
  everUncommon: false,
  printingCount: 1,
  ownedQuantity: 0,
};

/** A card database that is filled in and idle: the import dialog reads this to tell a list
 *  that is wrong from one the app has not synced the cards for yet. */
const SYNCED: SyncStatus = {
  cardCount: 116_695,
  lastCheckAt: null,
  bulkUpdatedAt: null,
  lastError: null,
  lastIngestSkipped: null,
  dataDir: "C:/data",
  syncing: false,
  imageStoreFailures: 0,
};

function wrap(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // The menu provider is `App.tsx`'s in the shipped window, and it is here for the tile's
  // right-click. `useContextMenu` degrades to a no-op without one — deliberately, so that every
  // surface's own suite and story can render alone — so a test that forgot it would find a
  // right-click doing nothing rather than an error saying why.
  const view = render(
    <QueryClientProvider client={client}>
      <ContextMenuProvider>{ui}</ContextMenuProvider>
    </QueryClientProvider>,
  );
  // Handed back for the one case that has to make a *read* answer differently mid-test: a folder
  // deleted by another surface is not something any control on this screen can do.
  return { ...view, client };
}

/**
 * The same render with the app's one tooltip mounted over it — `App.tsx`'s order, the provider
 * **above** `ContextMenuProvider`.
 *
 * **Deliberately not folded into {@link wrap}, and the reason is a clock.** A tooltip opens
 * `TOOLTIP_OPEN_MS` (400ms) after the pointer arrives, and `userEvent.click` fires
 * `pointerover`/`pointerenter` on its way in — so a provider mounted for the whole file would
 * arm a timer on every click every case in it makes. Most never run long enough to fire one;
 * a `waitFor` under `pnpm verify`'s load can, and a panel that opened mid-assertion puts a
 * second copy of a deck's name into the document and turns a `getAllByText` count into a flake.
 * The two cases that are *about* the tooltip mount it and pay for it; nothing else does.
 */
function wrapWithTips(ui: ReactElement) {
  return wrap(<TooltipProvider>{ui}</TooltipProvider>);
}

/**
 * Rest the pointer on an element and read the panel that opens.
 *
 * Real timers and a polling `findByRole`, not `vi.advanceTimersByTime`: this file drives almost
 * everything through `userEvent`, whose own `advanceTimers` contract does not survive a fake
 * clock installed mid-file (a `userEvent` session started under one hangs). So the 400ms is
 * genuinely waited out, once per case, and the query polls rather than sleeping a fixed span —
 * which is what keeps it honest on a loaded machine rather than merely slow on an idle one.
 *
 * `fireEvent.pointerEnter` rather than `userEvent.hover`: `useTooltip` binds React's
 * `onPointerEnter`, which React synthesises from `pointerover` as a **non-bubbling** event, and
 * the element that has to receive it is the frame around the picture rather than whatever
 * `userEvent` decides is on top of it in a layout engine jsdom does not have.
 */
async function hintOn(anchor: Element): Promise<HTMLElement> {
  fireEvent.pointerEnter(anchor);
  return screen.findByRole("tooltip", undefined, { timeout: 2_000 });
}

/** The tile, addressed the way a reader sees it: the deck's name first. */
const tileFor = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });

/**
 * A right-click, and the menu it opens.
 *
 * A real `MouseEvent` rather than `fireEvent.contextMenu`, because the handler reads `clientX`
 * and `clientY` to place the panel — and `bubbles`, because the menu's own suppressor and the
 * surface's handler are on different elements.
 */
async function rightClick(target: HTMLElement) {
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await screen.findByRole("menu");
}

/**
 * The wall's own door to the folder menu — the heading row's one `Folder` control.
 *
 * **`userEvent.click`, not a hand-built `MouseEvent` like {@link rightClick} above.** This
 * trigger is `menuClick`, which reads `detail` to tell a pointer press from a keyboard
 * activation, and `userEvent` supplies it: a press with a pointer behind it anchors under the
 * pointer, one without anchors at the button. Dispatching a bare `MouseEvent` here would test
 * the anchor a reader never gets.
 *
 * Drawn only inside a folder, which is why every caller opens one first.
 *
 * **The name is `Folder actions` and the button prints `Folder`**, which is not a slip in either
 * direction. `CreateDeckDialog`'s own folder select is named exactly `Folder`, and that dialog
 * opens *over* this row — so while it is up, a bare `Folder` matched two controls and
 * `getByRole` threw "found multiple". The fix is on the button rather than in here: a name that
 * says what kind of thing the control is about, the same ruling `Sort decks` and `Filter decks
 * by name` already carry on this screen. This helper is what found it.
 */
async function openFolderMenu() {
  await userEvent.click(screen.getByRole("button", { name: "Folder actions" }));
  await screen.findByRole("menu");
}

beforeEach(() => {
  deckList.mockReset().mockResolvedValue([BURN, DRAFT, FILED]);
  // The hosted settings dialog's own read. Empty lists: this screen's cases are about the deck
  // row, and what the form does with cards, categories and labels is its own suite's.
  deckGet.mockReset().mockResolvedValue({ deck: BURN, cards: [], categories: [], labels: [] });
  deckCreate.mockReset().mockResolvedValue({ ...BURN, id: 9, name: "Sunday burn" });
  deckUpdate.mockReset().mockResolvedValue({ ...BURN, archived: true });
  deckDelete.mockReset().mockResolvedValue(undefined);
  deckDuplicate.mockReset().mockResolvedValue({ ...BURN, id: 10, name: "Burn (copy)" });
  deckSetFolder.mockReset().mockResolvedValue(BURN);
  // No folders by default: the ordinary gallery is one that files nothing, and every case
  // below that is about filing says so by overriding this.
  deckFolderList.mockReset().mockResolvedValue([]);
  deckFolderCreate.mockReset().mockResolvedValue(LEGENDS);
  deckFolderRename.mockReset().mockResolvedValue({ ...EDH, name: "EDH" });
  deckFolderMove.mockReset().mockResolvedValue({ ...LEGENDS, parentId: null });
  deckFolderReorder.mockReset().mockResolvedValue([]);
  deckFolderDelete.mockReset().mockResolvedValue(undefined);
  formatSpecs.mockReset().mockResolvedValue(PICKER);
  // No pips and no bracket reads by default: a colour bar and a bracket are the tile's own
  // suite's to prove, and every case here that is about one says so by overriding these. The
  // empty arrays still have to *resolve* — a wall whose pip read rejects draws no bar, which is
  // fine, but an unhandled rejection is noise across every case in the file.
  deckPipCosts.mockReset().mockResolvedValue([]);
  deckBracketReads.mockReset().mockResolvedValue([]);
  // Nobody has pressed the sort control on this install, so the row is missing and the gallery
  // opens on `DEFAULT_DECK_SORT` — `updated:desc`, which is the order `deck_list` already
  // answers in and therefore the wall a reader knows.
  deckSort.mockReset().mockResolvedValue("");
  setDeckSort.mockReset().mockResolvedValue(undefined);
  // Nobody has dragged the folder tree's edge or folded it either, so the row is missing and the
  // backend answers the shape it answers for one: a `null` width, which this side turns into
  // `DEFAULT_FOLDER_TREE_WIDTH_PX`, and a `collapsed` of false.
  deckFolderPane.mockReset().mockResolvedValue({ width: null, collapsed: false });
  setDeckFolderPane.mockReset().mockResolvedValue(undefined);
  // Nobody has made a deck yet, so there is no remembered format: the two create surfaces get
  // Commander, which is what `newDeckFormat` answers for a reader with no history.
  deckLastFormat.mockReset().mockResolvedValue(null);
  // One printing, so a one-line paste has something to resolve to and the Import button is
  // live. What the plan makes of it is `plan.test.ts`'s and the dialog's own to prove.
  importResolve.mockReset().mockResolvedValue([{ index: 0, matched: SOL_RING, hintMissed: false }]);
  deckImportCommit.mockReset().mockResolvedValue({ added: 1, removed: 0, categoriesCreated: 1 });
  importPickFile.mockReset().mockResolvedValue(null);
  syncStatus.mockReset().mockResolvedValue(SYNCED);
  prefetchImages.mockClear();
  // A **copy** of `DEFAULT_SECTION_ZOOMS`, never the constant itself — a case that wrote through
  // it would resize every wall in every file that has run since. The wall's geometry is a
  // function of this, so a size left behind by the zoom cases below would follow the whole suite.
  useAppStore.setState({
    openDeckId: null,
    returnToDeckId: null,
    cardZoom: { ...DEFAULT_SECTION_ZOOMS },
    // The `View all` wall is session state in the store, so a case that pressed it would leave
    // every later case in the file looking at every deck at once.
    deckWallFlat: false,
    // The quick search's folder hand-off (issue #1098), which this page consumes.
    pendingDeckFolder: null,
    // The rail's re-press (issue #1507), which this page consumes too.
    rootRequest: null,
  });
});

describe("DecksPage", () => {
  /**
   * The gallery warms the `art` crops its tiles draw — the same variant the deck builder
   * uses and a different URL on the CDN from the `grid` the search wall warms.
   *
   * Custom covers are deliberately left out: `/cover/<deckId>` is a file the user picked,
   * served straight off disk, and it touches Scryfall not at all.
   */
  it("warms card covers as art and never asks Scryfall for a custom one", async () => {
    deckList.mockResolvedValue([BURN, DRAFT, { ...BURN, id: 7, coverKind: "custom" }]);

    wrap(<DecksPage />);

    // Exactly the one card cover: the custom-cover deck contributes nothing, and `DRAFT` has
    // no cover at all.
    await waitFor(() => expect(prefetchImages).toHaveBeenCalledWith([BURN.coverCardId], "art"));
  });

  /**
   * An empty wall says it is empty, and the way out of it is where it always is.
   *
   * It used to be a paragraph about what a deck is and what the app would do with one. The
   * affordance was never those words — "New deck" sits in the heading row above on every visit,
   * empty wall or not — so the sentence was an explanation carried by the one screen least able
   * to act on it. Both halves are the claim: the placeholder, and the control still beside it.
   */
  it("says the wall is empty and still offers to make a deck", async () => {
    deckList.mockResolvedValue([]);

    wrap(<DecksPage />);

    expect(await screen.findByText("No decks")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New deck" })).toBeInTheDocument();
  });

  /**
   * Scryfall's image policy, which is not optional: the credit rides the interface that
   * shows art, so the footer is drawn whether or not any deck has a cover yet.
   */
  it("credits Wizards and Scryfall even with nothing on the wall", async () => {
    deckList.mockResolvedValue([]);

    wrap(<DecksPage />);

    expect(
      await screen.findByText("Card images © Wizards of the Coast · Data © Scryfall"),
    ).toBeInTheDocument();
  });

  /** Name in the reading face, format beside it, and the count in the data face. */
  it("draws a deck as its cover art, named, formatted and counted", async () => {
    wrap(<DecksPage />);

    const tile = await tileFor("Burn");
    // The art, the name and the caption are one control — a reader who aims at the name of a
    // deck should not miss it. (`toHaveAccessibleName` is asserted as a prefix rather than in
    // full: the name and the caption are two block spans, and jsdom computes no `display`, so
    // dom-accessibility-api joins them without the space a browser would insert.)
    expect(tile).toHaveAccessibleName(/^Burn/);
    expect(within(tile).getByText("Burn")).toBeInTheDocument();
    // `getByText` reads an element's *direct* text nodes, so the caption is found by the
    // part of it that is not in the mono span and read back whole.
    expect(within(tile).getByText(/Modern/)).toHaveTextContent("Modern · 60 cards");
    expect(within(tile).getByText("60")).toHaveClass("font-mono");
    const img = tile.querySelector("img");
    expect(img).toHaveAttribute("src", cardImageUrl(BURN.coverCardId!, 0, "art"));
  });

  /**
   * The platform, drawn **only when the deck has been given one**.
   *
   * `any` is what every deck is born as, so a tile that printed it would put a word that says
   * nothing on nearly every tile in the gallery — and the caption already truncates in a narrow
   * column. The test asserts both halves against one another because either alone passes on a
   * caption that always draws the game, or never does.
   */
  it("names the deck's game on the tile, and says nothing when it has none", async () => {
    deckList.mockResolvedValue([{ ...BURN, gameKey: "arena" }, KENRITH]);
    wrap(<DecksPage />);

    const pinned = await tileFor("Burn");
    expect(within(pinned).getByText(/Modern/)).toHaveTextContent("Modern · Arena · 60 cards");

    const unpinned = await tileFor("Kenrith Two-Drops");
    expect(within(unpinned).getByText(/Commander/)).toHaveTextContent("Commander · 100 cards");
  });

  /**
   * **The illustrator is on the picture, not under the tile** (2026-09-07).
   *
   * An `art` crop has no printed frame, so Scryfall's image guidelines require the artist to be
   * identifiable *somewhere in the same interface* — and the rule is satisfied two ways, neither
   * of which is "a permanent line under every tile". This gallery takes the first arm: the name
   * moved onto the crop it belongs to, as the frame's tooltip, where a reader who wants to know
   * who painted it already looks. The tile lost a row of chrome, which is what issue #387 asked
   * for.
   *
   * **Both halves are the claim, and asserting either alone would pass on a broken build.** No
   * visible `Art by` line anywhere on the wall — a build that merely kept the old line would fail
   * that — *and* the name reachable on the picture, which a build that simply deleted the credit
   * would fail. The second half is why this case pays for {@link wrapWithTips}.
   *
   * The coverless deck beside it is the other half of the old ruling, unchanged in substance: a
   * frame with nothing to credit binds nothing at all. `useTooltip` refuses falsy content, so
   * `null` can never reach the panel as the word "null" — which is exactly what the old line's
   * guard was for.
   */
  it("credits the cover's artist on the picture and draws no line under the tile", async () => {
    wrapWithTips(<DecksPage />);

    const tile = (await tileFor("Burn")).closest("li")!;
    // Nowhere in the document, not merely absent from this tile: the line is gone from the
    // folder cards too, and a build that moved it rather than deleting it would be caught here.
    expect(screen.queryByText(/^Art by/)).not.toBeInTheDocument();

    // The frame around the picture is the anchor — the element `Cover` binds, which is the
    // `<img>`'s parent whether or not the bytes arrived.
    const frame = tile.querySelector("img")!.parentElement!;
    expect(await hintOn(frame)).toHaveTextContent("Art by Rebecca Guay");
  });

  /**
   * **The credit is all the cover says — the description is the editor's** (issue #912). Issue
   * #840 led this bubble with the deck's description; #912 took it out again and drew it as a
   * band beside the notes and to-do lists in the deck editor. A deck with a description still
   * hovers to the plain credit, and the words appear nowhere on the tile.
   */
  it("keeps the deck's description out of the cover's hint", async () => {
    deckList.mockResolvedValue([{ ...BURN, description: "Bolt the face." }]);
    wrapWithTips(<DecksPage />);

    const tile = (await tileFor("Burn")).closest("li")!;
    const panel = await hintOn(tile.querySelector("img")!.parentElement!);
    expect(panel).toHaveTextContent("Art by Rebecca Guay");
    expect(panel).not.toHaveTextContent(/Bolt the face/);
    expect(screen.queryByText(/Bolt the face/)).not.toBeInTheDocument();
  });

  /**
   * The other half of the same field: a cover with nobody to credit is not drawn, so there is no
   * picture to hover — **and the empty frame binds no hint either.** `useTooltip` refuses falsy
   * content outright, which is what the deleted line's `deck.coverArtist && …` guard used to do,
   * so the word "null" can no more reach a panel than it could reach a paragraph.
   *
   * **A real wait longer than the open delay, and a fixed one on purpose.** This is an *absence*
   * claim about something that arrives on a timer: a `waitFor` returns the instant the assertion
   * holds, which here is immediately and before the timer could ever have fired — so it would
   * pass on a build that binds "Art by null" and merely has not drawn it yet. Sized off
   * {@link TOOLTIP_OPEN_MS} rather than a literal, so the two cannot drift apart, and erring long
   * only makes the claim stricter.
   */
  it("binds no hint at all to a frame it cannot credit", async () => {
    wrapWithTips(<DecksPage />);

    const tile = (await tileFor("Sunday draft")).closest("li")!;
    expect(tile.querySelector("img")).toBeNull();

    fireEvent.pointerEnter(within(tile).getByText("No cover").parentElement!);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, TOOLTIP_OPEN_MS + 100));
    });

    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(screen.queryByText(/null/i)).not.toBeInTheDocument();
  });

  /**
   * **A cover is a card's art crop and nothing else, and three cases here went with the other
   * kind.**
   *
   * A deck could wear a picture the reader had chosen off disk, served at `/cover/<deckId>`, and
   * `coverKind` was the only answer to which of the two a tile drew — a deck carried both at
   * once, since setting either left the other alone. The three deleted cases pinned that half:
   * the route reaching the frame rather than the card id, a deck with *only* a file (no card id,
   * so no artist, which is exactly the row a `coverArtist` gate would have hidden), and the
   * `updatedAt` key that replaced the `<img>` element when new bytes landed behind a URL that
   * had not changed.
   *
   * All of it is deleted, because the picture never survived a sync: the path was stored
   * absolute, so a second device was handed a `D:\\…` and drew the card art instead. This case
   * is what is left to assert — that a row still carrying the retired word draws its card art
   * rather than nothing, which is the state a device on an older rung can still send.
   */
  it("draws card art for a row still carrying the retired cover kind", async () => {
    deckList.mockResolvedValue([{ ...BURN, coverKind: "custom" }]);

    wrap(<DecksPage />);

    const tile = (await tileFor("Burn")).closest("li")!;
    expect(tile.querySelector("img")).toHaveAttribute(
      "src",
      cardImageUrl(BURN.coverCardId!, 0, "art"),
    );
    expect(tile).not.toHaveTextContent("No cover");
    // And no credit *line* with it — the illustrator moved onto the crop as a tooltip on
    // 2026-09-07, which is asserted where the mechanism is. What this case is about is that a row
    // still carrying the retired word draws its card art at all.
    expect(within(tile).queryByText(/^Art by/)).not.toBeInTheDocument();
  });

  /**
   * The credit rides the picture it is about, and `coverArtist` is still the whole test —
   * **what changed is where the answer is visible.**
   *
   * Two decks, identical but for whether the printing they name is one `cards` still has. Until
   * 2026-09-07 the visible difference was a line of text; it is the *crop* now, because the
   * policy runs the other way round — a cover this app cannot name an illustrator for cannot be
   * shown at all, so one deck has a picture and the other has three words. The one field decides
   * both, which is why they cannot come apart.
   *
   * Deliberately still two decks on one render rather than one deck twice: the rule is a fact
   * about a cover, and a build that hid every picture would pass a single-deck version of this.
   */
  it("draws the crop only where there is an illustrator to name", async () => {
    deckList.mockResolvedValue([BURN, { ...BURN, id: 5, name: "Sunday burn", coverArtist: null }]);

    wrap(<DecksPage />);

    const credited = (await tileFor("Burn")).closest("li")!;
    const orphaned = (await tileFor("Sunday burn")).closest("li")!;
    expect(credited.querySelector("img")).toHaveAttribute(
      "src",
      cardImageUrl(BURN.coverCardId!, 0, "art"),
    );
    expect(orphaned.querySelector("img")).toBeNull();
    expect(within(orphaned).getByText("No cover")).toBeInTheDocument();
    // And neither of them draws a line of text: the credit is the frame's tooltip on both
    // builds now, and this wall has none of the old row of chrome left anywhere on it.
    expect(screen.queryByText(/^Art by/)).not.toBeInTheDocument();
  });

  /**
   * **If the credit cannot be shown, neither can the crop.**
   *
   * The deck *has* a cover and the printing it names has left the card database, so `cards`
   * answers no artist for it. The id still resolves to a URL — but Scryfall's image policy is
   * that an `art` crop, having no printed frame, may be shown only where the illustrator is
   * named, and `DeckRow.coverArtist`'s own doc records the ruling: "a cover with no artist is
   * **not drawn** — an orphaned cover heals on the next sync". So the frame stays empty and
   * says "No cover", which is what this is from the reader's side: nothing to show *yet*.
   *
   * **This case asserted the exact opposite until 2026-08-11** — that the `<img>` was present
   * with only the credit line suppressed — and it was wrong from the day it was written, not
   * made wrong by later code. `DeckCoverPicker`'s `CoverPreview` had the policy right on the
   * same picture, so the gallery and the dialog disagreed about one deck row. Corrected on a
   * ruling, deliberately, and recorded here so the old assertion is never restored as a "fix":
   * a tile drawing an uncreditable crop is a policy violation, not a feature.
   *
   * The rule stops at the card-art arm. A custom cover is the reader's own picture, carries no
   * Scryfall artist and needs no credit — {@link
   * "draws a custom cover for a deck that has no card art and no artist"} is that half.
   */
  it("draws no card art at all for a cover it cannot credit", async () => {
    deckList.mockResolvedValue([{ ...BURN, coverArtist: null }]);

    wrap(<DecksPage />);

    const tile = (await tileFor("Burn")).closest("li")!;
    expect(tile.querySelector("img")).toBeNull();
    expect(within(tile).getByText("No cover")).toBeInTheDocument();
    expect(screen.queryByText(/art by/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/null/i)).not.toBeInTheDocument();
  });

  /** A filed deck is kept, not shown: it is behind its own disclosure, shut. */
  it("keeps archived decks in a section of their own, collapsed", async () => {
    wrap(<DecksPage />);

    await tileFor("Burn");
    expect(screen.queryByRole("button", { name: /^Old Standard/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /archived/i }));

    expect(await tileFor("Old Standard")).toBeInTheDocument();
  });

  /**
   * The row under the heading: a name box, a chip per format, the archived disclosure, and the
   * order.
   *
   * **Three decks, and every one of the six sorts puts them in a different order.** That is the
   * point of the fixture rather than an accident of it: with three decks there are exactly six
   * orders, so a key that quietly did nothing — or that fell back to the default — lands on
   * another key's answer and the case that asserts it goes red. Two decks would have made three
   * of the six sorts indistinguishable from each other.
   */
  describe("the filter row", () => {
    /**
     * `bracket` is set on all three, including the two whose format has no command zone.
     *
     * **That is a state the app can really be in**, not a fixture taking a shortcut: the column
     * is written by the editor and kept when a deck's format changes, so a Commander deck moved
     * to Modern still carries the number it was given. It also keeps this case honest about what
     * it is testing — `effectiveBracket` prefers a *set* bracket over any estimate, so the order
     * here is decided by the column alone and no `deck_bracket_reads` answer is involved.
     */
    const ZOO: DeckRow = {
      ...BURN,
      id: 11,
      name: "Zoo",
      formatKey: "modern",
      formatName: "Modern",
      cardCount: 60,
      updatedAt: 1_800_000_300,
      bracket: 4,
    };
    const ALTAR: DeckRow = {
      ...BURN,
      id: 12,
      name: "Altar",
      formatKey: "commander",
      formatName: "Commander",
      cardCount: 40,
      updatedAt: 1_800_000_100,
      bracket: 3,
    };
    const BOLT: DeckRow = {
      ...BURN,
      id: 13,
      name: "Bolt",
      formatKey: "standard",
      formatName: "Standard",
      cardCount: 100,
      updatedAt: 1_800_000_200,
      bracket: 2,
    };

    /** One pip each, in printed order — W, U, B — so the colour sort has three distinct answers
     *  and `sortDecks`' mono-colour arm is what decides them. */
    const PIPS = [
      { deckId: 11, costs: [{ cost: "{W}", copies: 4 }], theoryCosts: [] },
      { deckId: 12, costs: [{ cost: "{U}", copies: 4 }], theoryCosts: [] },
      { deckId: 13, costs: [{ cost: "{B}", copies: 4 }], theoryCosts: [] },
    ];

    /**
     * The wall in the order it is drawn, by deck id.
     *
     * Ids rather than names, off `data-deck-id` — the handle the caret hand-back already uses —
     * because a tile's text content is its name, its format, its bracket and its count, and a
     * sort case has no business going red when the caption gains a segment.
     *
     * **It is also the only handle that works once a deck has pips**, which is worth knowing
     * before reaching for `tileFor` in here: `DeckColorBar` is drawn *inside* the tile's button
     * and carries a `role="img"` whose name is the deck's colours, so a tile with a bar is named
     * `White Zoo Modern · …` and a `^Zoo` anchor matches nothing at all. That is the tile's own
     * decision and the right one — a reader hears the colours on the way in — and it makes every
     * case in this block that seeds {@link PIPS} unable to address a tile by its name.
     */
    const wallIds = () =>
      [...screen.getByRole("list", { name: "Your decks" }).querySelectorAll("[data-deck-id]")].map(
        (el) => Number(el.getAttribute("data-deck-id")),
      );

    /** Handed to `deck_list` scrambled on purpose: the wall's opening order has to be the sort's
     *  work rather than the read's. */
    function threeDecks() {
      deckList.mockResolvedValue([ALTAR, ZOO, BOLT]);
      deckPipCosts.mockResolvedValue(PIPS);
    }

    it.each([
      ["Last updated", [11, 13, 12]],
      ["Name", [12, 13, 11]],
      ["Colors", [11, 12, 13]],
      ["Bracket", [13, 12, 11]],
      ["Cards", [13, 11, 12]],
      ["Format", [12, 11, 13]],
    ])("orders the wall by %s", async (label, expected) => {
      threeDecks();

      wrap(<DecksPage />);
      // The default is `updated:desc`, which is the order `deck_list` already answers in — so a
      // gallery nobody has pressed anything on is the gallery a reader already knows.
      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));

      await pickOption(userEvent.setup(), "Sort decks", label);

      await waitFor(() => expect(wallIds()).toEqual(expected));
    });

    /**
     * The arrow reverses whatever order is on screen, and the claim is stated as a reversal
     * rather than as a literal list — which is what makes it fail on a build that pressed the
     * key back to its default instead of flipping it.
     *
     * `Name` because it is the one key with no ties in this fixture, so the reverse is a single
     * well-defined list.
     */
    it("reverses the wall with the direction arrow", async () => {
      threeDecks();
      const user = userEvent.setup();

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));
      await pickOption(user, "Sort decks", "Name");
      await waitFor(() => expect(wallIds()).toEqual([12, 13, 11]));

      // The button is named for the press rather than for the state alone, so its name is the
      // other half of what the arrow says.
      const arrow = screen.getByRole("button", {
        name: "Sort ascending (click for descending)",
      });
      await user.click(arrow);

      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));
      expect(
        screen.getByRole("button", {
          name: "Sort descending (click for ascending)",
        }),
      ).toBeInTheDocument();
    });

    /**
     * **The sort outlives the window and the filter does not** — the plan's ruling, and the two
     * halves are asserted together because either alone is only half the decision.
     *
     * The `app_meta` cell is faked here rather than mocked flat: `set_deck_sort` writes it and
     * `deck_sort` reads it back, which is the only arrangement that can tell "remembered" from
     * "the press is still in a `useState` nobody remounted".
     */
    it("remembers the order across a remount and forgets the filter", async () => {
      threeDecks();
      let stored = "";
      deckSort.mockImplementation(() => Promise.resolve(stored));
      setDeckSort.mockImplementation((value: string) => {
        stored = value;
        return Promise.resolve(undefined);
      });

      const first = wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));
      await pickOption(userEvent.setup(), "Sort decks", "Name");
      await waitFor(() => expect(wallIds()).toEqual([12, 13, 11]));
      await userEvent.type(screen.getByLabelText("Filter decks by name"), "alt");
      await waitFor(() => expect(wallIds()).toEqual([12]));
      expect(setDeckSort).toHaveBeenCalledWith("name:asc");

      first.unmount();
      wrap(<DecksPage />);

      // The order came back — from the row, since the component that held the press is gone.
      await waitFor(() => expect(wallIds()).toEqual([12, 13, 11]));
      expect(screen.getByRole("button", { name: "Sort decks" })).toHaveTextContent("Name");
      // And the box is empty: a gallery that opened already narrowed, with no memory of having
      // asked for it, is a gallery that looks like it has lost decks.
      expect(screen.getByLabelText("Filter decks by name")).toHaveValue("");
    });

    /** The name box, and the heading count that goes on saying how many decks the drawer has. */
    it("narrows the wall to the decks whose names match", async () => {
      threeDecks();

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));

      await userEvent.type(screen.getByLabelText("Filter decks by name"), "al");

      await waitFor(() => expect(wallIds()).toEqual([12]));
      // Both numbers: the whole is what says the other two decks are still there, and the share
      // is what says the wall is short because the reader asked.
      expect(screen.getByText("1 of 3 decks")).toBeInTheDocument();
    });

    /**
     * The chips, and the one thing about a chip row that has to be got right: **an empty
     * selection is every deck, not none.** The bug shape is an `includes` with no empty check in
     * front of it, which empties the wall the moment the row appears.
     */
    it("narrows to the formats that are ticked, and to everything when none are", async () => {
      threeDecks();
      const user = userEvent.setup();

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));

      // Named by the format and by how many decks it would leave — the count is what tells a
      // reader whether pressing it is worth doing, and the name still *begins* with the word
      // printed on the chip (WCAG 2.5.3).
      await user.click(screen.getByRole("button", { name: "Modern format, 1 deck" }));
      await waitFor(() => expect(wallIds()).toEqual([11]));

      // Multi-select: a second format is added rather than replacing the first.
      await user.click(screen.getByRole("button", { name: "Standard format, 1 deck" }));
      await waitFor(() => expect(wallIds()).toEqual([11, 13]));

      await user.click(screen.getByRole("button", { name: "Modern format, 1 deck" }));
      await user.click(screen.getByRole("button", { name: "Standard format, 1 deck" }));
      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));
    });

    /**
     * The disclosure, moved into the row and still a disclosure — `aria-expanded`, not
     * `aria-pressed`, because "the thing below is open" and "this filter is on" are two different
     * sentences and a reader told the wrong one goes looking for a wall that is not there.
     *
     * And the half the move must not have cost: filed decks are never mixed into the live wall.
     */
    it("reveals the filed wall from the chip and says whether it is open", async () => {
      wrap(<DecksPage />);
      await tileFor("Burn");

      const chip = screen.getByRole("button", { name: "Archived 1" });
      expect(chip).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("list", { name: "Archived decks" })).not.toBeInTheDocument();

      await userEvent.click(chip);

      const filed = await screen.findByRole("list", { name: "Archived decks" });
      expect(within(filed).getByRole("button", { name: /^Old Standard/ })).toBeInTheDocument();
      expect(chip).toHaveAttribute("aria-expanded", "true");
      expect(
        within(screen.getByRole("list", { name: "Your decks" })).queryByRole("button", {
          name: /^Old Standard/,
        }),
      ).toBeNull();
    });

    /**
     * **The fourth empty state.** A wall emptied by a filter is a full drawer narrowed to
     * nothing, and told either of the drawer sentences the reader would go looking for decks
     * that are exactly where they left them. Both halves are the claim: the new sentence, and
     * the three older ones staying quiet.
     */
    it("says the filter emptied the wall rather than letting it read as an empty folder", async () => {
      wrap(<DecksPage />);
      await tileFor("Burn");

      await userEvent.type(screen.getByLabelText("Filter decks by name"), "nothing");

      expect(await screen.findByText("No decks match this filter")).toBeInTheDocument();
      expect(screen.queryByText("No decks")).not.toBeInTheDocument();
      expect(screen.queryByText(/^All your decks are in folders/)).not.toBeInTheDocument();
      // The count still says the drawer holds two, which is the reassurance an emptied wall owes.
      expect(screen.getByText("0 of 2 decks")).toBeInTheDocument();
    });

    /** Nothing to narrow, no row: a filter box over "No decks" is chrome about nothing. */
    it("draws no filter row at all over an empty gallery", async () => {
      deckList.mockResolvedValue([]);

      wrap(<DecksPage />);

      expect(await screen.findByText("No decks")).toBeInTheDocument();
      expect(screen.queryByLabelText("Filter decks by name")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Sort decks" })).not.toBeInTheDocument();
    });

    /**
     * **A gallery with no Commander deck makes no bracket call at all**, which is the whole
     * reason the deck ids are the caller's decision rather than a `WHERE` clause: which decks
     * have a command zone is a fact about `format_specs.commander_rule`, and that vocabulary
     * lives on this side. `useDeckBrackets` is `enabled`-gated on the list, so an empty one is
     * no round trip rather than a round trip that answers `[]`.
     */
    it("asks for no bracket reads when no deck's format has a command zone", async () => {
      deckList.mockResolvedValue([BURN, DRAFT]);

      wrap(<DecksPage />);
      await tileFor("Burn");
      // The gate needs the format table, so wait until the answer that could have opened it has
      // landed — otherwise this passes on a read that simply had not been decided yet.
      await waitFor(() => expect(formatSpecs).toHaveBeenCalled());
      await waitFor(() => expect(deckPipCosts).toHaveBeenCalled());

      expect(deckBracketReads).not.toHaveBeenCalled();
    });

    /**
     * **The two facts a tile cannot read for itself, handed down per tile.**
     *
     * This is the wiring rather than the drawing: `DeckColorBar` and the caption's bracket segment
     * are the tile's own suite's, and what can only be checked from here is that *this* deck's
     * pips and *this* deck's bracket reach *this* tile. A page that read one deck's answer and
     * handed it to every tile passes every test written one level down.
     *
     * The Modern deck is the fence and it carries a `bracket` of its own on purpose: the column
     * is set, so a page that printed `bracketLabel(deck.bracket, …)` without asking the format
     * first would draw `Bracket 4` on it. The fence is `commanderRule`, not the column.
     */
    it("hands each tile its own pips and its own bracket", async () => {
      deckList.mockResolvedValue([ALTAR, ZOO]);
      deckPipCosts.mockResolvedValue(PIPS);

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 12]));

      const commander = (await tileFor("Altar")).closest("li")!;
      const modern = (await tileFor("Zoo")).closest("li")!;

      // One bar each, saying that deck's own colours — `{U}` for Altar, `{W}` for Zoo. The bar
      // itself is `aria-hidden`, so what is asserted is the `sr-only` sentence beside it; which
      // segments it draws is `DeckColorBar`'s own suite's.
      expect(within(commander).getByText("Blue")).toBeInTheDocument();
      expect(within(modern).getByText("White")).toBeInTheDocument();

      // **The caption no longer carries the bracket, and the pill is where it went.** It is the
      // tile's least important line and the first to truncate in a narrow column, so the number
      // moved onto the picture — bottom-right of the art, opposite the theory badge — where it
      // is read at a glance rather than at the end of a string. Both halves are asserted,
      // because a bracket that vanished from the caption and never arrived on the art would
      // leave this case green over a fact the tile stopped telling.
      expect(within(commander).getByText(/^Commander ·/)).toHaveTextContent("Commander · 40 cards");
      // `uppercase` is `text-transform`, so the pill's `textContent` is still the mixed-case
      // label `DecksPage` handed the tile — a query for `BRACKET 3` would find nothing.
      expect(within(commander).getByText("Bracket 3")).toBeInTheDocument();
      // …and nothing at all for the deck whose format has no command zone, `decks.bracket` or
      // not: no pill on the art, and nothing left in the caption either.
      expect(within(modern).queryByText(/Bracket/)).not.toBeInTheDocument();
    });

    /**
     * **A tile is named for its deck, and a bar under the art may not take that away.**
     *
     * The colour bar is drawn between the cover and the name, *inside* the tile's button — so a
     * `role="img"` with a name on it, which is how this shipped first, lands in that button's
     * accessible name ahead of the deck: `"White, Red Zoo"`. What that costs is not cosmetic.
     * `getByRole("button", { name: /^Zoo/ })` stops matching, and so does anyone driving the app
     * by voice saying "click Zoo" — while every test written one level down, over the bar alone,
     * stays green. `DeckTile` had already reasoned this out once for the theory badge and drawn
     * it outside the button for exactly this reason.
     *
     * So the bar is `aria-hidden` and the colours are an `sr-only` span placed **after** the
     * name. Both halves are asserted here, on a deck that really has pips: the name still starts
     * with the deck, and the colours are still said.
     */
    it("keeps a tile addressable by its deck's name, colour bar and all", async () => {
      deckList.mockResolvedValue([ALTAR, ZOO]);
      deckPipCosts.mockResolvedValue(PIPS);

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 12]));

      // **The anchor is the assertion.** An unanchored `/Zoo/` passes against the very defect
      // this test exists for, since `"White, Red Zoo"` contains it.
      const zoo = await screen.findByRole("button", { name: /^Zoo/ });

      // And the colours are still said, after the name. Asserted as DOM order rather than by
      // matching the whole accessible name: jsdom applies no stylesheet, so it joins these parts
      // with no separator at all (`ZooWhiteModern · 60 cards`) where a browser puts a space
      // between block-level parts. The order is the same in both, and the order is the fact.
      const said = within(zoo).getByText("White");
      expect(zoo.textContent?.indexOf("Zoo")).toBeLessThan(zoo.textContent?.indexOf("White") ?? -1);
      expect(said.className).toContain("sr-only");
    });

    /**
     * **The reader's own tags, in a row on the art** (`decks.tags`, user schema v62, issue #834).
     *
     * Three facts, and the third is the one a tile can lose without anything else going red: the
     * tags are drawn in the reader's order, a deck with none draws no row at all, and the row is
     * **outside** the tile's button — the badge's rule, for its reason. Inside it, the tile would
     * be named `Altar … No Gamechangers Budget`, and a deck called *Budget* could not be told
     * from a deck tagged it.
     */
    it("draws a deck's tags on its tile, in order, and leaves the tile named for its deck", async () => {
      deckList.mockResolvedValue([{ ...ALTAR, tags: ["No Gamechangers", "Budget"] }, ZOO]);

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 12]));

      const altar = await screen.findByRole("button", { name: /^Altar/ });
      const row = within(altar.closest("li")!).getByRole("list", { name: "Tags" });
      expect(
        within(row)
          .getAllByRole("listitem")
          .map((tag) => tag.textContent),
      ).toEqual(["No Gamechangers", "Budget"]);
      expect(altar).not.toContainElement(row);
      expect(altar).not.toHaveTextContent("Budget");

      const zoo = (await tileFor("Zoo")).closest("li")!;
      expect(within(zoo).queryByRole("list", { name: "Tags" })).not.toBeInTheDocument();
    });

    /**
     * **Above the marks where there are marks, and in their place where there are none** — the
     * issue's own wording. Altar is a Commander deck and wears a bracket pill; Zoo is a Modern
     * list read against the binder and wears nothing, so its row sits on the art's bottom edge
     * rather than a mark's height above an empty one.
     *
     * `classList.contains` and never a substring match on `className`: the two offsets share
     * most of their spelling, and jsdom has no layout to measure the difference with.
     */
    it("sits the tag row over the marks, and on the art's edge when there are none", async () => {
      deckList.mockResolvedValue([
        { ...ALTAR, tags: ["Budget"] },
        { ...ZOO, tags: ["Meme"] },
      ]);

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 12]));

      const commander = (await tileFor("Altar")).closest("li")!;
      const modern = (await tileFor("Zoo")).closest("li")!;
      // The pill has to be there for the first half to mean anything.
      expect(await within(commander).findByText("Bracket 3")).toBeInTheDocument();

      const raised = "bottom-[calc(1.625rem*var(--mark-scale,1)_+_2px)]";
      const onTheEdge = "bottom-[calc(0.375rem*var(--mark-scale,1))]";
      const over = within(commander).getByRole("list", { name: "Tags" });
      const alone = within(modern).getByRole("list", { name: "Tags" });
      expect(over.classList.contains(raised)).toBe(true);
      expect(over.classList.contains(onTheEdge)).toBe(false);
      expect(alone.classList.contains(onTheEdge)).toBe(true);
      expect(alone.classList.contains(raised)).toBe(false);
    });

    /**
     * **The row is placed by the pill that is coming, not by the pill that has come.** A
     * Commander deck left on Auto has no label until `deck_bracket_reads` answers; placed by the
     * label alone, its tags would be drawn on the art's edge and then lifted a mark's height when
     * the estimate landed — a row moving under the reader's eye every time the gallery opens.
     *
     * The read never answers here, so the pill never arrives: the row has to be raised anyway.
     */
    it("holds the tag row clear of a bracket pill that has not arrived yet", async () => {
      deckBracketReads.mockReturnValue(new Promise(() => {}));
      deckList.mockResolvedValue([{ ...ALTAR, bracket: 0, tags: ["Budget"] }, ZOO]);

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 12]));

      const commander = (await tileFor("Altar")).closest("li")!;
      const row = within(commander).getByRole("list", { name: "Tags" });
      expect(within(commander).queryByText(/Bracket/)).not.toBeInTheDocument();
      await waitFor(() =>
        expect(row.classList.contains("bottom-[calc(1.625rem*var(--mark-scale,1)_+_2px)]")).toBe(
          true,
        ),
      );
    });

    /**
     * **A row that cannot draw every tag says so, and hands the whole list to a hover** (issue
     * #901). jsdom has no layout, so the row is given one: 100px wide, every tag 60px — room
     * for one, so Altar's second tag wraps off the line. The tile has to answer with the `…`
     * pill made visible, room kept clear for it at the row's end, and a hover on the row whose
     * panel lists **every** tag, the hidden one included.
     *
     * Zoo's one tag fits the same row, and the half that is easy to break is that it stays
     * exactly as it was: no pill shown, no hover over the cover's own.
     *
     * The hover is a box **inside the button** — the row itself is `pointer-events-none`, and a
     * press on the strip still has to be a press on the deck — so it is asserted to be there.
     */
    it("marks an overflowing tag row with a pill and lists every tag on hover", async () => {
      const rect = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(function (this: HTMLElement) {
          const width = this.matches("ul[aria-label='Tags']")
            ? 100
            : this.matches("[data-tag]")
              ? 60
              : this.matches("ul[aria-label='Tags'] > li[aria-hidden]")
                ? 16
                : 0;
          return {
            width,
            height: 0,
            top: 0,
            left: 0,
            right: width,
            bottom: 0,
            x: 0,
            y: 0,
          } as DOMRect;
        });
      try {
        deckList.mockResolvedValue([
          { ...ALTAR, tags: ["No Gamechangers", "Budget"] },
          { ...ZOO, tags: ["Meme"] },
        ]);

        wrapWithTips(<DecksPage />);
        await waitFor(() => expect(wallIds()).toEqual([11, 12]));

        const altar = await tileFor("Altar");
        const row = within(altar.closest("li")!).getByRole("list", { name: "Tags" });
        const pill = row.querySelector<HTMLElement>("li[aria-hidden]")!;
        await waitFor(() => expect(pill.classList.contains("invisible")).toBe(false));
        expect(pill).toHaveTextContent("…");
        // The pill's 16px and the row's gap, which jsdom reads as none.
        expect(row.style.paddingRight).toBe("16px");
        // Still every tag in the list a screen reader hears, and still not the pill.
        expect(
          within(row)
            .getAllByRole("listitem")
            .map((tag) => tag.textContent),
        ).toEqual(["No Gamechangers", "Budget"]);

        const hover = altar.querySelector<HTMLElement>("[data-tag-hover]")!;
        expect(altar).toContainElement(hover);
        expect(hover).toBeEmptyDOMElement();
        // A picture of the list rather than a description — the row already says every tag to
        // a screen reader — so the panel is out of the accessibility tree and read by its id.
        fireEvent.pointerEnter(hover);
        const panel = await waitFor(
          () => {
            const found = document.getElementById(TOOLTIP_PANEL_ID);
            expect(found).not.toBeNull();
            return found!;
          },
          { timeout: 2_000 },
        );
        expect([...panel.querySelectorAll("li")].map((tag) => tag.textContent)).toEqual([
          "No Gamechangers",
          "Budget",
        ]);

        const zoo = await tileFor("Zoo");
        const fits = within(zoo.closest("li")!).getByRole("list", { name: "Tags" });
        expect(fits.querySelector("li[aria-hidden]")!.classList.contains("invisible")).toBe(true);
        expect(fits.style.paddingRight).toBe("");
        expect(zoo.querySelector("[data-tag-hover]")).toBeNull();
      } finally {
        rect.mockRestore();
      }
    });

    /** …and it asks about exactly the ones that do, whichever wall they are on. The ids are
     *  sorted and de-duplicated before they enter the query key, so the argument is `[12]` rather
     *  than whatever order `deck_list` answered in. */
    it("asks about exactly the decks whose format has a command zone", async () => {
      threeDecks();

      wrap(<DecksPage />);
      await waitFor(() => expect(wallIds()).toEqual([11, 13, 12]));

      await waitFor(() => expect(deckBracketReads).toHaveBeenCalledWith([12]));
    });
  });

  /** The gallery's whole job: pick one to work on. */
  it("opens the deck a tile is clicked", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await tileFor("Burn"));

    expect(useAppStore.getState().openDeckId).toBe(4);
  });

  /**
   * Coming back from an editor. The tile that opened it unmounted while the editor was up, so
   * the store carries the note and the wall hands the caret back once the tiles exist —
   * without it the caret is on `<body>` and the next Tab restarts from the top of the app.
   */
  it("hands the caret back to the tile of the deck an editor just closed", async () => {
    useAppStore.setState({ returnToDeckId: 4 });

    wrap(<DecksPage />);

    await waitFor(async () => expect(await tileFor("Burn")).toHaveFocus());
    // Used once: a note left standing would yank the caret again on the next render.
    expect(useAppStore.getState().returnToDeckId).toBeNull();
  });

  /** A deck deleted from inside its own editor has no tile to come back to, and the note is
   *  still spent — otherwise it waits forever for a row that is never coming. */
  it("clears the note when the deck it names is gone", async () => {
    useAppStore.setState({ returnToDeckId: 99 });

    wrap(<DecksPage />);

    await tileFor("Burn");
    await waitFor(() => expect(useAppStore.getState().returnToDeckId).toBeNull());
  });

  /**
   * Two questions and no more — a name and a format — and the caret starts in the field the
   * reader has to fill.
   */
  it("opens the create form with the caret in the name field", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await screen.findByRole("button", { name: "New deck" }));

    expect(await screen.findByLabelText("Name")).toHaveFocus();
  });

  /**
   * The seeded table, offered **alphabetically** rather than in the `sortOrder` Rust answers
   * in: the ranking is a fact about `format_specs`, and a reader looking for Modern looks
   * under M. `enabled_in_picker` is what keeps Future Standard — a format you can test
   * against but cannot build for — out of it altogether.
   */
  it("offers the seeded formats alphabetically, without the one that is switched off", async () => {
    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "New deck" }));

    await screen.findByLabelText("Name");
    await openDropdown(userEvent.setup(), "Format");
    await waitFor(() =>
      expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
        "Casual",
        "Commander",
        "Modern",
        "Standard",
      ]),
    );
    // Commander, not Casual: nothing has been created on this install, so there is no remembered
    // format and `newDeckFormat` answers with what a first deck starts on. The value's own rule
    // is the test below.
    expect(screen.getByRole("button", { name: "Format" })).toHaveTextContent("Commander");
  });

  /**
   * **A new deck starts on the format the reader last created a deck in.**
   *
   * The wiring this pins is the one thing neither dialog's own suite can see: the gallery
   * resolves the answer — it is mounted long before the button is pressed, which is what lets
   * the dialog seed its draft at mount rather than overwrite it a beat later — and hands the
   * same value to both surfaces that make a deck.
   */
  it("opens the create form on the format the last deck was created in", async () => {
    deckLastFormat.mockResolvedValue("modern");
    wrap(<DecksPage />);
    // The wall first: the draft is seeded **at mount**, so this claim is only about the wiring
    // if the screen has finished reading before the dialog is opened — which is the state a
    // reader presses the button in, the gallery having been up since the app started.
    await screen.findByRole("list", { name: "Your decks" });
    await userEvent.click(screen.getByRole("button", { name: "New deck" }));

    await screen.findByLabelText("Name");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Format" })).toHaveTextContent("Modern"),
    );
  });

  /** The other door into a new deck, and it starts in the same place: a pasted list makes a deck
   *  too, so the two cannot disagree about what format that deck is. */
  it("opens the import dialog on the same remembered format", async () => {
    deckLastFormat.mockResolvedValue("modern");
    wrap(<DecksPage />);
    await screen.findByRole("list", { name: "Your decks" });
    await userEvent.click(screen.getByRole("button", { name: "Import deck" }));

    // The select belongs to the new-deck **destination** since Task 12 and is drawn on the
    // preview step, beside the tally its format changes — so the list has to be read before
    // there is a select to look at. What the claim is about is unchanged: the answer this
    // screen resolved reaches both surfaces that make a deck.
    await userEvent.click(await screen.findByLabelText("Card list"));
    await userEvent.paste("1 Sol Ring");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));

    await screen.findByRole("button", { name: "Format" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Format" })).toHaveTextContent("Modern"),
    );
  });

  /** Creating a deck is creating it *and* going to it — nobody makes a deck to look at a tile. */
  it("creates the deck and opens it", async () => {
    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "New deck" }));

    await userEvent.type(await screen.findByLabelText("Name"), "Sunday burn");
    await openDropdown(userEvent.setup(), "Format");
    await userEvent.click(await screen.findByRole("option", { name: "Modern" }));
    await userEvent.click(screen.getByRole("button", { name: "Create deck" }));

    // The whole deck in one call, and the answers the reader left alone are the kind group's
    // pair and nothing else: a field left empty is **absent** rather than `""`, because this
    // is an INSERT and an absent field is the column's own default. What each field does on the
    // wire is `CreateDeckDialog.test.tsx`'s subject; this one is about the gallery's own two
    // steps — the write, and going to what it made.
    await waitFor(() =>
      expect(deckCreate).toHaveBeenCalledWith({
        name: "Sunday burn",
        formatKey: "modern",
        // The dialog always sends the game, and `any` is what it always starts on: unlike the
        // format there is no `last_deck_game` to seed it from, because a filter a reader set
        // to find one format must not narrow the next dialog's list for them.
        gameKey: "any",
        // **Both kind columns, always** — every deck is born `Regular`, and the pair is one
        // three-way choice rather than two questions, so the create sends both even where
        // neither was touched. `deckKind.ts` argues why the fourth combination has to be
        // unrepresentable.
        theoryEnabled: false,
        virtualOnly: false,
      }),
    );
    await waitFor(() => expect(useAppStore.getState().openDeckId).toBe(9));
    // The dialog has closed and the editor has opened over the wall, so the receipt is a toast.
    expect(notices()).toMatchObject([{ title: "Created deck “Sunday burn”", tone: "success" }]);
  });

  /**
   * The gallery's second door into a deck: a list somebody else wrote.
   *
   * A quiet control beside the primary one, because making a deck and importing one are the
   * same act with different starting material — and the gallery has exactly one primary action.
   */
  it("opens the import dialog from the gallery heading", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await screen.findByRole("button", { name: "Import deck" }));

    expect(await screen.findByRole("dialog", { name: "Import cards" })).toBeInTheDocument();
    // The gallery has no deck open, so there is nothing to merge into and no choice to offer.
    expect(screen.queryByLabelText(/^Merge/)).not.toBeInTheDocument();
  });

  /**
   * One piece of state for every panel on this screen, which is what makes "never two" a shape
   * rather than a thing to remember: two `"inner"` Escape rungs open at once are not ordered by
   * that protocol at all, and both would consume one press.
   */
  it("never has the create dialog and the import dialog open at once", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await screen.findByRole("button", { name: "New deck" }));
    expect(await screen.findByRole("dialog", { name: "New deck" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Import deck" }));

    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(screen.getByRole("dialog", { name: "Import cards" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "New deck" }));

    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(screen.getByRole("dialog", { name: "New deck" })).toBeInTheDocument();
  });

  /** Nobody imports a deck in order to look at a tile of it — the same rule creating one
   *  follows, through the same handler. */
  it("opens the new deck in the editor after an import", async () => {
    wrap(<DecksPage />);
    await screen.findByRole("list", { name: "Your decks" });
    await userEvent.click(screen.getByRole("button", { name: "Import deck" }));

    await userEvent.click(await screen.findByLabelText("Card list"));
    await userEvent.paste("1 Sol Ring");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    // The name is the destination's question and is asked on its own step.
    await userEvent.type(await screen.findByLabelText("Name"), "Sunday burn");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));

    // Commander rather than Casual, and untouched by the reader: nothing has been created on
    // this install, so the gallery's remembered format is what a first deck starts on — and it
    // reaches the import dialog exactly as it reaches the create one.
    await waitFor(() =>
      expect(deckCreate).toHaveBeenCalledWith({
        name: "Sunday burn",
        formatKey: "commander",
        gameKey: "any",
      }),
    );
    await waitFor(() => expect(useAppStore.getState().openDeckId).toBe(9));
  });

  /**
   * The one place a refused create can be read is the form it was made in — `writeFailure`
   * covers the three writes a *tile* makes, not this one, and reopening the form resets the
   * mutation. So the form has to outlive the press.
   *
   * The press used to put it at risk: `Create deck` disables itself, a browser blurs a disabled
   * control **with no `relatedTarget` at all**, and the anchored form's click-away handler read
   * that as the reader leaving — closing the form *as if the write had worked*. The modal has
   * no such handler, so the `focusOut` below now proves the opposite of what it once did:
   * **focus leaving a modal is not a dismissal.** It is dispatched directly because jsdom will
   * not produce it on its own (it does not blur a control that becomes disabled, and a
   * `userEvent.click` elsewhere then finds nothing to move the caret *from*).
   */
  it("keeps the create form open while the write is in flight, so a refusal has somewhere to land", async () => {
    let refuse!: (reason: string) => void;
    deckCreate.mockReturnValue(
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
    );

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "New deck" }));
    await userEvent.type(await screen.findByLabelText("Name"), "Sunday burn");
    await userEvent.click(screen.getByRole("button", { name: "Create deck" }));

    fireEvent.focusOut(screen.getByLabelText("Name"), { relatedTarget: null });

    expect(screen.getByLabelText("Name")).toBeInTheDocument();

    refuse("The database is busy with a sync — try again in a moment.");

    expect(await screen.findByRole("alert")).toHaveTextContent("The database is busy with a sync");
  });

  /** The same guard on the other panel: the answer must not arrive over a closed question. */
  it("keeps the delete question open while the delete is in flight", async () => {
    let finish!: () => void;
    deckDelete.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete Burn" }));
    const confirm = screen.getByRole("dialog", { name: /delete burn/i });
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete deck" }));

    fireEvent.focusOut(confirm, { relatedTarget: null });

    expect(screen.getByRole("dialog", { name: /delete burn/i })).toBeInTheDocument();

    // Nothing is said while the write is out — the question is still the answer on screen.
    expect(notices()).toEqual([]);

    finish();

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(notices()).toMatchObject([{ title: "Deleted deck “Burn”", tone: "success" }]);
  });

  it("duplicates a deck", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await screen.findByRole("button", { name: "Duplicate Burn" }));

    expect(deckDuplicate).toHaveBeenCalledWith(4);
    // Named for the deck pressed on, and the copy named in the second line — it lands wherever
    // the wall's sort puts it.
    await waitFor(() =>
      expect(notices()).toMatchObject([
        { title: "Duplicated “Burn”", body: "The copy is “Burn (copy)”", tone: "success" },
      ]),
    );
  });

  /** Filing a deck away is `archived`, never the delete — this is what a gallery's remove is. */
  it("archives a deck, and restores one", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await screen.findByRole("button", { name: "Archive Burn" }));
    expect(deckUpdate).toHaveBeenCalledWith(4, { archived: true });

    await userEvent.click(screen.getByRole("button", { name: /archived/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Restore Old Standard" }));

    expect(deckUpdate).toHaveBeenCalledWith(6, { archived: false });
    // One receipt per press, newest first: both tiles left the wall they were pressed on.
    await waitFor(() =>
      expect(notices().map((n) => n.title)).toEqual([
        "Restored “Old Standard”",
        "Archived “Burn”",
      ]),
    );
  });

  /**
   * **The gallery can rename a deck now, and until this it could not.** Renaming meant opening
   * the editor and typing into its settings dialog, which is a round trip for one word.
   *
   * **The field takes the name's own line, which is 2026-09-08's change.** It was
   * `metaRows.tsx`'s `RenameField` drawn *under* the whole tile — a bordered strip with `Save` and
   * `Cancel` spelled out in words, below the object it was about, reflowing every tile after it on
   * the wall. A tile's name is already in flow under its picture, so the field simply takes that
   * line: the crop, the colour band and both of the art's marks stay exactly where they are, and
   * the format caption goes on saying what the deck is. The two answers moved into the tray over
   * the art, which is the one place on a tile a reader has been taught to find its controls — and
   * which is where the folder card beside it puts the same pair.
   *
   * **The tick is `Save name` and the pencil is `Rename the Burn deck`**, so a query naming one of
   * them cannot match the other; the field keeps the bare `Rename Burn`.
   *
   * Three routes: F2 (the file manager's key, and the same one the folder tree answers), the
   * tile's context menu, and — since 2026-09-08 — the tray's own pencil, which is the *visible*
   * one.
   */
  it("renames a deck in place, from the tile the caret is on", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();

    await userEvent.keyboard("{F2}");

    const field = await screen.findByRole("textbox", { name: "Rename Burn" });
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Burn");
    // `keyboard`, never `type`: `type` focuses what it is handed and would repair the very
    // thing this asserts. The current name arrives selected, so typing replaces it.
    await userEvent.keyboard("Sunburn");
    expect(field).toHaveValue("Sunburn");

    await userEvent.click(screen.getByRole("button", { name: "Save name" }));

    expect(deckUpdate).toHaveBeenCalledWith(4, { name: "Sunburn" });
  });

  /**
   * A rename has no toast (the owner's rule exempts it), so a refused one is the banner's — and
   * the field stays open over it with the reader's text, to try again. A refused rename followed
   * by a toasted write that lands takes the sentence down: the newest write owns the banner.
   */
  it("keeps a refused rename's field open, with the banner saying why", async () => {
    deckUpdate.mockRejectedValueOnce("The database is busy.");
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();

    await userEvent.keyboard("{F2}");
    await userEvent.keyboard("Sunburn");
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't change your decks — The database is busy.",
    );
    expect(screen.getByRole("textbox", { name: "Rename Burn" })).toHaveValue("Sunburn");
    expect(notices()).toEqual([]);
  });

  /**
   * The pencil in the tile's tray — the way in that does not need a right-click or a key nobody
   * has been told about. It is the control the field replaces, so the caret comes back to the one
   * React renders in its place (`useFolderFieldReturn`) rather than to the detached node the page
   * would otherwise be holding — which is what the Escape assertion here is really about.
   */
  it("renames a deck from the tray's pencil, and hands the caret back to it", async () => {
    wrap(<DecksPage />);
    await tileFor("Burn");

    const pencil = screen.getByRole("button", { name: "Rename the Burn deck" });
    await userEvent.click(pencil);

    const field = await screen.findByRole("textbox", { name: "Rename Burn" });
    expect(field).toHaveFocus();

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("textbox", { name: "Rename Burn" })).not.toBeInTheDocument();
    // A *new* element with the same name — the one this render built where the field was.
    expect(screen.getByRole("button", { name: "Rename the Burn deck" })).toHaveFocus();
    expect(deckUpdate).not.toHaveBeenCalled();
  });

  /** Escape is the reader saying *put me back*, and the tile is where they were: the field takes
   *  the name's line *inside* the tile's own button, which therefore never unmounts, so the opener
   *  F2 was pressed on really is still there. */
  it("hands the caret back to the tile when a rename is cancelled", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();
    await userEvent.keyboard("{F2}");
    await screen.findByRole("textbox", { name: "Rename Burn" });

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("textbox", { name: "Rename Burn" })).not.toBeInTheDocument();
    expect(tile).toHaveFocus();
    expect(deckUpdate).not.toHaveBeenCalled();
  });

  /**
   * **A rename reopened after a cancelled one opens on the name, selected** (issue #1545). The
   * tile does not unmount when the field closes, so the draft outlived the cancel: the input
   * mounted with `Sunburn`, `select()` ran over it, and the re-render that wrote `Burn` back
   * collapsed the selection to the end — typing `Zoo` gave `BurnZoo`.
   */
  it("opens a rename reopened after a cancel on the name, selected", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();
    await userEvent.keyboard("{F2}");
    await screen.findByRole("textbox", { name: "Rename Burn" });
    await userEvent.keyboard("Sunburn");
    await userEvent.keyboard("{Escape}");
    expect(tile).toHaveFocus();

    await userEvent.keyboard("{F2}");

    const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Rename Burn" });
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Burn");
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 4]);
    await userEvent.keyboard("Zoo");
    expect(field).toHaveValue("Zoo");
  });

  /** F2 → Enter on the name as it stands closes the field and writes nothing: `update_deck`
   *  stamps `updated_at` whatever it is sent, so the write would reorder a "Last updated" wall. */
  it("writes nothing when a rename is submitted unchanged", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();
    await userEvent.keyboard("{F2}");
    await screen.findByRole("textbox", { name: "Rename Burn" });

    await userEvent.keyboard("  Burn {Enter}");

    expect(screen.queryByRole("textbox", { name: "Rename Burn" })).not.toBeInTheDocument();
    expect(tile).toHaveFocus();
    expect(deckUpdate).not.toHaveBeenCalled();
  });

  /**
   * **Looking away closes the field and leaves the caret where the reader put it** (issue #1545):
   * the blur is the tile's `onClosePanel`, not the Escape/✕ path's hand-back, which would pull the
   * caret off the filter box and onto the tile — where typing goes nowhere and Enter opens the deck.
   */
  it("leaves the caret where the reader clicked when a rename is looked away from", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();
    await userEvent.keyboard("{F2}");
    await screen.findByRole("textbox", { name: "Rename Burn" });

    // jsdom lets the click's own focus land after a `focus()` called inside the blur, so where the
    // caret ends up cannot tell the two paths apart here — whether the tile was *asked* can.
    const focusTile = vi.spyOn(tile, "focus");
    const filter = screen.getByLabelText("Filter decks by name");
    await userEvent.click(filter);

    expect(screen.queryByRole("textbox", { name: "Rename Burn" })).not.toBeInTheDocument();
    expect(filter).toHaveFocus();
    expect(focusTile).not.toHaveBeenCalled();
    expect(deckUpdate).not.toHaveBeenCalled();
  });

  /** The ✓ and the ✕ are in the tray over the art, outside the form — so a Tab on past the ✕ is a
   *  look away too, and the field may not be left standing with the caret on the next tile. */
  it("closes a rename when the caret is tabbed past its ✕", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();
    await userEvent.keyboard("{F2}");
    await screen.findByRole("textbox", { name: "Rename Burn" });

    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Save name" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Rename Burn" })).toBeInTheDocument();
    await userEvent.tab();

    expect(screen.queryByRole("textbox", { name: "Rename Burn" })).not.toBeInTheDocument();
    expect(document.activeElement).not.toBe(tile);
    expect(deckUpdate).not.toHaveBeenCalled();
  });

  /**
   * **`DeckSettingsDialog` gets a third host, and the gallery is it.**
   *
   * Everything a deck carries that is not a card in it — format, description, notes, cover,
   * folder, theory — was reachable only from inside the editor. `DeckSettingsForm` owns no
   * mutation and imports no hook that reaches the backend, which is exactly what lets a third
   * host draw it; nothing in that file or its suite changed to allow this.
   *
   * Reached the way the spec says it is reached: the tile's own right-click menu.
   */
  it("opens a deck's settings over the gallery, without opening the editor", async () => {
    wrap(<DecksPage />);

    await rightClick(await tileFor("Burn"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Deck settings…" }));

    const dialog = await screen.findByRole("dialog", { name: "Deck settings" });
    expect(await within(dialog).findByLabelText("Name")).toHaveValue("Burn");
    expect(deckGet).toHaveBeenCalledWith(4, "live", expect.anything());
    // The editor is what this saves the reader: the deck is not opened.
    expect(useAppStore.getState().openDeckId).toBeNull();
  });

  /**
   * The menu's other seven rows, and the one that must not write.
   *
   * The rows themselves are `deckMenu.test.tsx`'s; what is asserted here is the **wiring** — that
   * this screen's callbacks are what the menu was built with, which is the half a pure builder's
   * test cannot see.
   */
  it("offers the deck's menu on a right-click, and routes delete through the question", async () => {
    wrap(<DecksPage />);

    await rightClick(await tileFor("Burn"));

    expect(screen.getAllByRole("menuitem").map((row) => row.textContent)).toEqual([
      "Open deck",
      "Rename…",
      "Move to",
      "Add tag",
      "Remove tag",
      "Deck settings…",
      "Duplicate",
      "Delete…",
    ]);

    await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));

    // A menu opens by accident, so the destructive row asks rather than writes.
    expect(deckDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: /delete burn/i })).toBeInTheDocument();
  });

  /** The field the menu's "Rename…" opens is the tile's own — the same one F2 opens, and not a
   *  second control for one gesture. */
  it("opens the tile's rename field from the menu", async () => {
    wrap(<DecksPage />);

    await rightClick(await tileFor("Burn"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename…" }));

    expect(await screen.findByRole("textbox", { name: "Rename Burn" })).toHaveValue("Burn");
  });

  /**
   * **Add tag and Remove tag write the whole list through `deck_update`** (issue #914) — and
   * what Add offers is read off the wall's own `deck_list`, so the right-click reads nothing.
   */
  it("tags a deck from the menu with a tag another deck wears, and takes one off", async () => {
    deckList.mockResolvedValue([
      { ...BURN, tags: ["Meme"] },
      { ...DRAFT, tags: ["Budget", "Meme"] },
    ]);
    wrap(<DecksPage />);

    await rightClick(await tileFor("Burn"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Add tag" }));
    // `Meme` is on Burn already, so `Budget` is the one offer.
    await userEvent.click(await screen.findByRole("menuitem", { name: "Budget" }));
    expect(deckUpdate).toHaveBeenCalledWith(BURN.id, { tags: ["Meme", "Budget"] });

    await rightClick(await tileFor("Burn"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Remove tag" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Meme" }));
    // The last tag off is `[]`, which `deck_update` reads as "no tags" and not as "leave it".
    expect(deckUpdate).toHaveBeenLastCalledWith(BURN.id, { tags: [] });
    // The menu sends whole lists; the receipts name the one tag each press moved.
    await waitFor(() =>
      expect(notices().map((n) => n.title)).toEqual([
        "Removed tag “Meme” from “Burn”",
        "Added tag “Budget” to “Burn”",
      ]),
    );
  });

  /** A tag no deck wears yet is typed where tags are typed: Deck settings, opened with the caret
   *  already in its Tags field — and only from this row. */
  it("opens Deck settings on the Tags field from Add tag → New tag…", async () => {
    wrap(<DecksPage />);

    await rightClick(await tileFor("Burn"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Add tag" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "New tag…" }));

    const dialog = await screen.findByRole("dialog", { name: "Deck settings" });
    const field = await within(dialog).findByRole("combobox", { name: "Tags" });
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(useAppStore.getState().openDeckId).toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // The plain row leaves the caret on the panel, `Dialog`'s own rule.
    await rightClick(await tileFor("Burn"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Deck settings…" }));
    const again = await screen.findByRole("dialog", { name: "Deck settings" });
    await within(again).findByRole("combobox", { name: "Tags" });
    expect(document.activeElement).not.toBe(within(again).getByRole("combobox", { name: "Tags" }));
  });

  /**
   * **A layer the menu raised hands the caret back to the tile the menu was opened on.**
   *
   * The menu focuses that tile as it closes — and that is *not* enough, which is the whole reason
   * these three cases exist. Every layer on this screen moves the caret into itself on mount
   * (`DeleteConfirm`'s effect, `RenameField`'s, `Dialog`'s panel), so the menu's hand-back is
   * overwritten a moment later. `dismiss()` is then the only thing that can put it back, and it
   * puts it back on `openerRef` — so a menu that passed no opener leaves the caret on the panel
   * it is about to unmount, and this codebase's own rule says what happens next: an element that
   * unmounts with the caret on it drops focus to `<body>`, after which the next Tab restarts from
   * the top of the app.
   *
   * `document.activeElement`, never `toHaveFocus` on something the test pressed: `user.click`
   * focuses what it is handed, so an assertion aimed at the control that was clicked would repair
   * itself and prove nothing.
   */
  it.each([
    ["Cancel", async () => userEvent.click(screen.getByRole("button", { name: "Cancel" }))],
    ["Escape", async () => userEvent.keyboard("{Escape}")],
  ])(
    "hands the caret back to the tile when a menu-raised delete is dropped (%s)",
    async (_, go) => {
      wrap(<DecksPage />);
      const tile = await tileFor("Burn");

      await rightClick(tile);
      await userEvent.click(await screen.findByRole("menuitem", { name: "Delete…" }));
      await screen.findByRole("dialog", { name: /delete burn/i });
      await go();

      expect(document.activeElement).toBe(tile);
      expect(deckDelete).not.toHaveBeenCalled();
    },
  );

  it("hands the caret back to the tile when a menu-raised rename is dropped", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");

    await rightClick(tile);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename…" }));
    await screen.findByRole("textbox", { name: "Rename Burn" });
    await userEvent.keyboard("{Escape}");

    expect(document.activeElement).toBe(tile);
    expect(deckUpdate).not.toHaveBeenCalled();
  });

  it("hands the caret back to the tile when the menu's settings dialog is dismissed", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");

    await rightClick(tile);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Deck settings…" }));
    await screen.findByRole("dialog", { name: "Deck settings" });
    await userEvent.keyboard("{Escape}");

    expect(document.activeElement).toBe(tile);
  });

  /** Closed is nothing mounted — `Dialog`'s guarantee, and what makes hosting this on a
   *  wall of forty tiles free. */
  it("reads no deck at all until the settings dialog is opened", async () => {
    wrap(<DecksPage />);
    await tileFor("Burn");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deckGet).not.toHaveBeenCalled();
  });

  /**
   * A deck is minutes of work and `deck_delete` really deletes, so the destructive one asks
   * — once, in words, naming the deck it would take.
   */
  it("asks before deleting, in words that name the deck", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await screen.findByRole("button", { name: "Delete Burn" }));

    expect(deckDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole("dialog", { name: /delete burn/i });
    expect(confirm).toHaveTextContent("Burn");
    expect(confirm).toHaveTextContent(/60 cards/);

    await userEvent.click(within(confirm).getByRole("button", { name: "Delete deck" }));

    expect(deckDelete).toHaveBeenCalledWith(4);
  });

  /**
   * **The question names the destination, not only the loss.** A card is in a deck because its
   * collection row physically sits in that deck's group, so a delete refiles those copies into
   * `Recently removed` rather than destroying them — the half of the sentence a reader is
   * actually afraid of. It is unconditional: no checkbox, because where the copies land is a
   * fact about the write and not an option.
   *
   * The collection's own folder-delete confirmation is the precedent this follows ("Its cards
   * move back to your collection; folders inside it are deleted"), and the failure it guards
   * against is a sentence that says only "and everything in it".
   */
  it("says where a deleted deck's cards go, with nothing to switch off", async () => {
    wrap(<DecksPage />);

    await userEvent.click(await screen.findByRole("button", { name: "Delete Burn" }));

    const confirm = screen.getByRole("dialog", { name: /delete burn/i });
    expect(confirm).toHaveTextContent("Its 60 cards move to Recently removed.");
    expect(within(confirm).queryByRole("checkbox")).toBeNull();
    expect(deckDelete).not.toHaveBeenCalled();
  });

  /** The way out of the question, for the reader who did not mean to ask it. */
  it("closes the delete question on Escape, without deleting anything", async () => {
    wrap(<DecksPage />);
    const remove = await screen.findByRole("button", { name: "Delete Burn" });
    await userEvent.click(remove);

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(deckDelete).not.toHaveBeenCalled();
    expect(remove).toHaveFocus();
  });

  /**
   * The other half of the same rule, and the half a single shared handler gets wrong: a
   * reader who clicked somewhere else is *already* somewhere else, so the layer goes and the
   * caret stays where they put it. Yanking it back to the trash icon is what makes a Tab
   * forward out of Cancel bounce backwards.
   */
  it("closes the delete question on a click away, and leaves the caret where it went", async () => {
    wrap(<DecksPage />);
    const remove = await screen.findByRole("button", { name: "Delete Burn" });
    await userEvent.click(remove);
    await screen.findByRole("dialog");

    await userEvent.click(document.body);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(remove).not.toHaveFocus();
    expect(deckDelete).not.toHaveBeenCalled();
  });

  /** Cancel is a control *in* the layer, so it is the keyboard way out and hands back. */
  it("hands the caret back when the question is cancelled", async () => {
    wrap(<DecksPage />);
    const remove = await screen.findByRole("button", { name: "Delete Burn" });
    await userEvent.click(remove);

    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(remove).toHaveFocus();
    expect(deckDelete).not.toHaveBeenCalled();
  });

  /**
   * The dialog's pointer way out, and the one thing that separates it from every anchored
   * popup in this app: a press **on the scrim**, not a press anywhere outside.
   *
   * The form used to close on a blur, which is right for a popup and wrong for a modal — the
   * caret cannot leave a trapped layer, so nothing outside it can be pressed by accident.
   *
   * **It does not hand the caret back, and Escape does.** That is CLAUDE.md's rule for every
   * layer in this app: Escape is the reader saying "put me back", and a press outside is the
   * reader already being somewhere else. This dialog handed it back either way until the
   * import dialog was built beside it and the two were made to agree.
   */
  it("closes the create form on a press on the scrim, and leaves the caret alone", async () => {
    wrap(<DecksPage />);
    const newDeck = await screen.findByRole("button", { name: "New deck" });
    await userEvent.click(newDeck);
    await screen.findByLabelText("Name");

    // A press inside the panel is not a dismissal, whatever it lands on.
    const panel = screen.getByRole("dialog", { name: "New deck" });
    fireEvent.mouseDown(panel);
    expect(screen.getByLabelText("Name")).toBeInTheDocument();

    fireEvent.mouseDown(panel.parentElement as HTMLElement);

    await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
    expect(newDeck).not.toHaveFocus();
  });

  /**
   * Escape closes one layer per press: the popover goes, the gallery stays, and the caret
   * comes back to the control that opened it rather than dropping onto `<body>`.
   */
  it("closes the create form on Escape and hands the caret back", async () => {
    wrap(<DecksPage />);
    const newDeck = await screen.findByRole("button", { name: "New deck" });
    await userEvent.click(newDeck);
    await screen.findByLabelText("Name");

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    expect(newDeck).toHaveFocus();
    expect(await tileFor("Burn")).toBeInTheDocument();
  });

  /** A refused deck edit is said once, in the app's own words: by its toast, with the backend's
   *  sentence as its second line — and not again in the page's banner. */
  it("says so when a write is refused", async () => {
    deckDuplicate.mockRejectedValue("That deck is not there any more.");

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Duplicate Burn" }));

    await waitFor(() => expect(notices()).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notices()).toMatchObject([
      {
        title: "Couldn't duplicate “Burn”",
        body: "That deck is not there any more.",
        tone: "error",
      },
    ]);
  });

  /**
   * What kind of deck this is, on the tile — derived from fields `deck_list` already answers
   * rather than stored, so the badge and the editor's own controls can never disagree. A theory
   * list beside an empty actual one is a plan, not a deck; a virtual deck is one the reader owns
   * none of.
   *
   * **The ordinary deck is asserted to wear _no_ badge**, which is the half of issue #357 a
   * reworded string would not have covered: a word every deck in the gallery carries says
   * nothing about any of them. The pattern is the badge's whole **vocabulary** — the three words
   * it can hold now and the one it used to — rather than today's three, because the claim is
   * that this tile is unmarked and a badge reading `ACTUAL` would satisfy a narrower regex while
   * being the exact thing that was deleted.
   *
   * **The virtual arm is asserted to answer _before_ the theory ones** by the fixture rather
   * than by a second case: `ARENA` is a Virtual deck with sixty cards, so a `deckBadge` that
   * tested `theoryEnabled` first would read it as `regular` and draw nothing — and one that
   * asked for a plan first would call it `THEORY | ACTUAL`. Both wrong answers are a failure
   * here. A theory deck with an empty Actual list wears the same chip as any other: the chip is
   * a switch between the two lists, never a reading of which one holds cards.
   */
  it("badges a deck by what kind of deck it is", async () => {
    deckList.mockResolvedValue([
      BURN,
      { ...KENRITH, folderId: null },
      { ...KENRITH, id: 8, name: "Sketch", cardCount: 0, folderId: null },
      ARENA,
    ]);

    wrap(<DecksPage />);

    const burn = (await tileFor("Burn")).closest("li")!;
    expect(within(burn).queryByText(/THEORY|ACTUAL|LIVE|VIRTUAL/)).not.toBeInTheDocument();
    const kenrith = (await tileFor("Kenrith Two-Drops")).closest("li")!;
    expect(
      within(kenrith).getByRole("button", { name: /^Showing the actual list/ }),
    ).toHaveTextContent(/THEORY.*\|.*ACTUAL/);
    const sketch = (await tileFor("Sketch")).closest("li")!;
    expect(
      within(sketch).getByRole("button", { name: /^Showing the actual list/ }),
    ).toBeInTheDocument();
    expect(within(sketch).queryByText(/ONLY/)).not.toBeInTheDocument();
    const arena = (await tileFor("Arena Mono-Red")).closest("li")!;
    expect(within(arena).getByText("VIRTUAL")).toBeInTheDocument();
  });

  /**
   * The chip is a switch: the bold gold word is the list the tile reads and the other is grey, and
   * a press turns the tile to the other list at once. **It is the tile's own choice and writes
   * nothing to the deck** (issue #1769): no `deck_set_view_state`, so the list the editor opens on
   * is untouched — and a deck the editor left on its plan still shows Actual here. Bold and colour
   * are class assertions, since jsdom lays nothing out; the invisible bold copy behind each word is
   * what keeps the chip's width, and it is asserted present so a tidy-up cannot drop it.
   */
  it("turns a theory deck's tile between its two lists from the chip", async () => {
    const SPLIT: DeckRow = {
      ...KENRITH,
      id: 41,
      name: "Split",
      cardCount: 12,
      theoryCardCount: 99,
      // The editor was left on the plan; the tile does not follow it.
      lastVariant: "theory",
      folderId: null,
    };
    deckList.mockResolvedValue([SPLIT]);
    deckSetViewState.mockResolvedValue(undefined);
    wrap(<DecksPage />);

    const tile = (await tileFor("Split")).closest("li")!;
    const chip = within(tile).getByRole("button", { name: /^Showing the actual list/ });
    const bold = () => [...chip.querySelectorAll(".font-bold:not(.invisible)")].map((e) => e.textContent);
    expect(bold()).toEqual(["ACTUAL"]);
    const colour = (word: string) =>
      [...chip.querySelectorAll(":not(.invisible)")].find((e) => e.textContent === word)!;
    expect(colour("ACTUAL")).toHaveClass("text-accent");
    expect(colour("THEORY")).toHaveClass("text-dim");
    expect(chip.querySelectorAll(".invisible.font-bold")).toHaveLength(2);
    expect(chip).toHaveAttribute("data-no-drag");
    expect(within(tile).getByText("12")).toBeInTheDocument();

    fireEvent.click(chip);

    await waitFor(() => expect(within(tile).getByText("99")).toBeInTheDocument());
    expect(deckSetViewState).not.toHaveBeenCalled();
    const turned = within(tile).getByRole("button", { name: /^Showing the theory list/ });
    expect(
      [...turned.querySelectorAll(".font-bold:not(.invisible)")].map((e) => e.textContent),
    ).toEqual(["THEORY"]);
    expect(within(tile).getByText("in the theory list")).toHaveClass("sr-only");

    // And back: the press is a toggle.
    fireEvent.click(turned);
    await waitFor(() => expect(within(tile).getByText("12")).toBeInTheDocument());
    expect(deckSetViewState).not.toHaveBeenCalled();
  });
});

/**
 * **A count that does not fit the deck's format is drawn red** (issue #1524) — so a wall of
 * Commander decks says at a glance which are 100 cards and which are still being built.
 *
 * The rule is the engine's `deckSizeIssue`, so the sentence is the one the editor's panel
 * prints; what only this page can prove is that each tile is judged by *its own* format's spec.
 * Three fences: an exact-size format both short and long, a minimum-only format at its floor,
 * and a deck whose format the table does not carry (`limited` is not in `PICKER`), which no
 * spec can judge and so draws a plain count.
 */
describe("the card count's fit to the format", () => {
  const SHORT: DeckRow = {
    ...BURN,
    id: 21,
    name: "Short Commander",
    formatKey: "commander",
    formatName: "Commander",
    cardCount: 73,
  };
  const FULL: DeckRow = { ...SHORT, id: 22, name: "Full Commander", cardCount: 100 };
  const LONG: DeckRow = { ...SHORT, id: 23, name: "Long Commander", cardCount: 101 };
  const SMALL: DeckRow = { ...BURN, id: 24, name: "Small Modern", cardCount: 59 };

  const countOf = async (name: string) => {
    const tile = (await tileFor(name)).closest("li")!;
    return within(tile).getByText(/^\d+$/);
  };

  it("marks the counts that break the format's size, and only those", async () => {
    deckList.mockResolvedValue([SHORT, FULL, LONG, SMALL, BURN, DRAFT]);
    wrap(<DecksPage />);

    await waitFor(async () =>
      expect(await countOf("Short Commander")).toHaveClass("text-destructive"),
    );
    expect(await countOf("Long Commander")).toHaveClass("text-destructive");
    expect(await countOf("Small Modern")).toHaveClass("text-destructive");
    expect(await countOf("Full Commander")).not.toHaveClass("text-destructive");
    expect(await countOf("Burn")).not.toHaveClass("text-destructive");
    expect(await countOf("Sunday draft")).not.toHaveClass("text-destructive");

    // Never by colour alone: the editor's own sentence is in the tile's name.
    expect(await tileFor("Short Commander")).toHaveAccessibleName(
      /Commander decks are exactly 100 cards including the commander; you have 73\./,
    );
    expect(await tileFor("Small Modern")).toHaveAccessibleName(
      /Modern decks need at least 60 cards; you have 59\./,
    );
    expect(await tileFor("Full Commander")).not.toHaveAccessibleName(/you have/);
  });

  /**
   * A theory deck turned to its plan (its chip, `tileLists.ts`) reads its tile — the count, its
   * verdict and the colour bar — from the plan, and the screen reader hears which list the number
   * is. One turned to Actual reads that list, whatever its plan holds — even when it is empty.
   */
  it("reads a theory deck's count, verdict and colours from the list its chip shows", async () => {
    const PLAN: DeckRow = {
      ...KENRITH,
      id: 31,
      name: "Full Plan",
      cardCount: 0,
      theoryCardCount: 100,
      folderId: null,
    };
    const SHORT_PLAN: DeckRow = { ...PLAN, id: 32, name: "Short Plan", theoryCardCount: 73 };
    const BUILT: DeckRow = {
      ...PLAN,
      id: 33,
      name: "Built",
      cardCount: 100,
      theoryCardCount: 40,
    };
    useTileLists.setState({ theory: new Set([31, 32]) });
    deckList.mockResolvedValue([PLAN, SHORT_PLAN, BUILT]);
    deckPipCosts.mockResolvedValue([
      { deckId: 31, costs: [], theoryCosts: [{ cost: "{U}", copies: 4 }] },
      {
        deckId: 33,
        costs: [{ cost: "{G}", copies: 4 }],
        theoryCosts: [{ cost: "{B}", copies: 4 }],
      },
    ]);
    wrap(<DecksPage />);

    // By `data-deck-id` (on the tile's button) rather than by name: a tile with a bar is named
    // for its colours too — see `wallIds`' note in the sort block.
    const tileOf = async (id: number) =>
      waitFor(() => {
        const tile = document.querySelector<HTMLElement>(`[data-deck-id="${id}"]`);
        expect(tile).not.toBeNull();
        return tile!.closest("li")!;
      });

    const plan = await tileOf(31);
    await waitFor(() => expect(within(plan).getByText("Blue")).toBeInTheDocument());
    expect(
      within(plan).getByRole("button", { name: /^Showing the theory list/ }),
    ).toBeInTheDocument();
    expect(within(plan).getByText("100")).not.toHaveClass("text-destructive");
    expect(within(plan).getByText("in the theory list")).toHaveClass("sr-only");

    const short = await tileOf(32);
    expect(within(short).getByText("73")).toHaveClass("text-destructive");
    expect(within(short).getByRole("button", { name: /^Short Plan/ })).toHaveAccessibleName(
      /73 cards in the theory list .*you have 73\./,
    );

    // Turned to Actual: its count and its colours, not the plan's.
    const built = await tileOf(33);
    await waitFor(() => expect(within(built).getByText("Green")).toBeInTheDocument());
    expect(within(built).queryByText("Black")).not.toBeInTheDocument();
    expect(within(built).getByText("100")).toBeInTheDocument();
    expect(within(built).queryByText("in the theory list")).not.toBeInTheDocument();
  });

  it("says why on hover", async () => {
    deckList.mockResolvedValue([SHORT]);
    wrapWithTips(<DecksPage />);

    await waitFor(async () =>
      expect(await countOf("Short Commander")).toHaveClass("text-destructive"),
    );
    // `describes: false` — the sentence is already in the tile's name — so the panel is drawn
    // `aria-hidden` and has no `tooltip` role to find it by; it is found by its one id.
    fireEvent.pointerEnter(await countOf("Short Commander"));
    await waitFor(
      () =>
        expect(document.getElementById(TOOLTIP_PANEL_ID)).toHaveTextContent(
          "Commander decks are exactly 100 cards including the commander; you have 73.",
        ),
      { timeout: 2_000 },
    );
  });
});

describe("DecksPage folders", () => {
  /** Nested and indented, with each row counting everything under it — a row reading 0 over a
   *  sub-folder holding twelve decks is a lie the reader could only catch by clicking. */
  it("draws the folders as a tree, counting every deck under each one", async () => {
    withFolders();

    wrap(<DecksPage />);

    const tree = screen.getByRole("navigation", { name: "Folders" });
    expect(await within(tree).findByRole("button", { name: "All decks, 3 decks" })).toBeVisible();
    const commander = within(tree).getByRole("button", { name: "Commander, 2 decks" });
    // Commander holds one deck directly and one through Legends.
    const legends = within(tree).getByRole("button", { name: "Legends, 1 deck" });
    // **The indent moved out of the button and into a gutter beside it**, and the row's own
    // padding is a constant now. That is what lets the tree *draw* the nesting: a hairline
    // trunk under a hover fill or a focus ring is a hairline the reader cannot see, so the
    // guides live in a box the button never covers. There is still no twisty — the guides are
    // disclosure's picture without its mechanism, and every folder is still always on screen.
    //
    // 16px a level plus the 10px the tick runs into the glyph, written out rather than computed:
    // an assertion that re-derives the number under test agrees with a component that got it
    // wrong. Which hairline goes where is `FolderTree`'s own suite's; this is the page checking
    // that the tree it mounted is nested at all.
    const gutter = (row: HTMLElement) =>
      row.parentElement?.querySelector<HTMLElement>(`[${FOLDER_GUIDE_ATTR}="gutter"]`);
    expect(gutter(commander)).toHaveStyle({ width: "26px" });
    expect(gutter(legends)).toHaveStyle({ width: "42px" });
  });

  /** One drawer at a time. The top level holds the decks filed nowhere and the folders in it;
   *  a deck two levels down is in neither until the reader walks there. */
  it("shows the selected folder's own decks and its own sub-folders", async () => {
    withFolders();

    wrap(<DecksPage />);

    expect(await tileFor("Burn")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Commander folder, 2 decks" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Sunday draft/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Commander, 2 decks" }));

    expect(await tileFor("Sunday draft")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Legends folder, 1 deck" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Burn/ })).not.toBeInTheDocument();
    // The heading names the drawer and counts what is in it, folders first.
    expect(screen.getByRole("heading", { name: "Commander" })).toBeInTheDocument();
    expect(screen.getByText("1 folder · 1 deck")).toBeInTheDocument();
  });

  /**
   * **A pressed format chip reads only while the drawer draws it** (issue #1532). The chips are
   * built from the drawer the reader is standing in, and a folder of one format draws none, so a
   * format pressed at the top level and carried into it emptied the wall with nothing on screen
   * to un-press. The fence is on the read: walking back finds the chip still pressed.
   */
  it("drops a pressed format the drawer draws no chip for, and finds it pressed again on return", async () => {
    deckFolderList.mockResolvedValue([EDH, LEGENDS]);
    deckList.mockResolvedValue([BURN, { ...KENRITH, folderId: null }, { ...DRAFT, folderId: 1 }]);
    const user = userEvent.setup();

    wrap(<DecksPage />);
    await tileFor("Burn");

    await user.click(screen.getByRole("button", { name: "Modern format, 1 deck" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^Kenrith Two-Drops/ })).not.toBeInTheDocument(),
    );

    // Commander holds one Limited deck: one format, so no chip row — and no stale filter either.
    await user.click(screen.getByRole("button", { name: "Commander, 1 deck" }));
    expect(await tileFor("Sunday draft")).toBeInTheDocument();
    expect(screen.queryByText("No decks match this filter")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Format" })).not.toBeInTheDocument();

    // Back at the top the chip is drawn again, and still pressed.
    await user.click(screen.getByRole("button", { name: /^All decks/ }));
    expect(await screen.findByRole("button", { name: "Modern format, 1 deck" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("button", { name: /^Kenrith Two-Drops/ })).not.toBeInTheDocument();
  });

  /**
   * Scryfall's image policy reaches the folder cards too: an `art` crop has no printed frame, so
   * every illustrator whose work is in the strip is named — and a cover the card database has no
   * artist for is not drawn at all, exactly as on a deck tile.
   *
   * **The naming is now per crop rather than one comma-joined line**, which is the half of the
   * 2026-09-07 change that improved this card rather than merely tidying it: the old line read
   * `Art by A, B, C` under three pictures with no way to tell which painter belonged to which,
   * and each frame carries its own name now.
   */
  it("draws a folder's member art only where it can credit the illustrator", async () => {
    withFolders();

    wrapWithTips(<DecksPage />);

    const card = (await screen.findByRole("button", { name: "Commander folder, 2 decks" })).closest(
      "li",
    )!;
    // `Sunday draft` has no cover and contributes nothing; Kenrith, one level down, does.
    expect(card.querySelectorAll("img")).toHaveLength(1);
    const art = card.querySelector("img")!;
    expect(art).toHaveAttribute("src", cardImageUrl(KENRITH.coverCardId!, 0, "art"));
    // No line of text under the card, and the painter on the crop instead.
    expect(within(card).queryByText(/^Art by/)).not.toBeInTheDocument();
    expect(await hintOn(art.parentElement!)).toHaveTextContent("Art by Kieran Yanner");
  });

  /** A folder is made where it will live, at the indent it will have — and at **any** level,
   *  which is the whole reason the control is on every row rather than only in the header. */
  it("makes a folder inside another one", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "New folder in Commander" }));

    const field = await screen.findByLabelText("New folder name");
    expect(field).toHaveFocus();
    // The row says where it lands, for a reader who cannot see the indent.
    expect(screen.getByText("in Commander")).toBeInTheDocument();

    // `keyboard` rather than `type` for the reason the F2 case spells out: `type` focuses what
    // it is handed, which would repair the assertion above rather than build on it.
    await userEvent.keyboard("Legends");
    await userEvent.click(screen.getByRole("button", { name: "Create folder" }));

    expect(deckFolderCreate).toHaveBeenCalledWith(1, "Legends");
  });

  it("makes a folder at the top level", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "New folder at the top level" }),
    );

    // The same pair as every other field on this screen: assert where the caret is, then send
    // keystrokes to wherever it is rather than to an element handed to `type`.
    const field = await screen.findByLabelText("New folder name");
    expect(field).toHaveFocus();
    await userEvent.keyboard("Cubes");
    await userEvent.click(screen.getByRole("button", { name: "Create folder" }));

    expect(deckFolderCreate).toHaveBeenCalledWith(null, "Cubes");
  });

  /** The keyboard's half of the drag — a drop target nothing but a mouse can reach is half a
   *  feature. */
  it("files a deck into a folder from the tile's own control", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Move Burn to a folder" }));

    const picker = screen.getByRole("dialog", { name: "Move Burn to a folder" });
    await userEvent.click(within(picker).getByRole("button", { name: "Commander" }));

    expect(deckSetFolder).toHaveBeenCalledWith(4, 1);
    // The tile has left this wall for the drawer, so the receipt says where it went.
    await waitFor(() =>
      expect(notices()).toMatchObject([{ title: "Moved “Burn” to “Commander”", tone: "success" }]),
    );
  });

  /**
   * **The trap this screen exists to avoid.** `DeckPatch` writes every column with
   * `coalesce(?n, column)`, so a bound NULL reads as "leave it alone": a move to the top level
   * written as a patch is a write that silently does nothing. `deck_set_folder` is the one
   * command where `null` means the root, and this is the assertion that keeps it that way.
   */
  it("moves a deck to the top level with deckSetFolder and never with a patch", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Move Sunday draft to a folder" }),
    );

    const picker = screen.getByRole("dialog", { name: "Move Sunday draft to a folder" });
    // Where it already is is offered and inert: that write changes nothing and bumps
    // `updated_at`.
    expect(within(picker).getByRole("button", { name: /^Commander/ })).toBeDisabled();
    await userEvent.click(within(picker).getByRole("button", { name: "All decks" }));

    expect(deckSetFolder).toHaveBeenCalledWith(5, null);
    expect(deckUpdate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(notices()).toMatchObject([{ title: "Moved “Sunday draft” to “All decks”" }]),
    );
  });

  /**
   * Renamed **in place**, at the indent it already has — the field stands where the folder is.
   * The trigger is the wall's heading row's `Folder` menu, because a 208px tree row has no width
   * for a control of its own; `F2` below is the keyboard's own route, and a rename only a mouse
   * can reach would be half a feature.
   *
   * **It was a `Rename folder…` button of its own until 2026-09-08**, beside `Move folder…` and
   * `Delete folder…` — three buttons naming three writes the folder's own row menu already
   * offered. The field they opened is unchanged and this is the same one: what moved is where
   * the press is made, not what it does.
   *
   * The current name arrives **selected**, `metaRows.tsx`'s `RenameField` ruling for its reason:
   * the commonest rename replaces the word rather than edits inside it.
   */
  it("renames a folder in place, from the wall's own Folder menu", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));

    const field = await screen.findByLabelText("Rename Commander");
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Commander");
    // The row it replaced is gone while the field is up: this is in place, not beside.
    expect(screen.queryByRole("button", { name: "Commander, 2 decks" })).not.toBeInTheDocument();

    // `keyboard`, not `type`: `type` clicks the field first and a click collapses the
    // selection — and the selection is the claim. A reader who opens a rename and starts
    // typing replaces the name rather than appending to it; this is that reader.
    await userEvent.keyboard("EDH");
    expect(field).toHaveValue("EDH");

    // The field's own control, named for the write — and it is the only thing on screen called
    // that now: the menu row that opened it is `Rename…`, and the trigger above it is `Folder`.
    await userEvent.click(screen.getByRole("button", { name: "Rename folder" }));

    expect(deckFolderRename).toHaveBeenCalledWith(1, "EDH");
  });

  /**
   * F2 renames the row the caret is on — the file manager's key, and a rename that never needs
   * the pointer.
   *
   * **This is the route where the caret's landing place is the whole feature**, so it is
   * asserted positively: where the caret *is*, not where it is not. A keyboard reader who
   * presses F2 and finds the caret still on the row has a field they cannot type into.
   */
  it("renames the row the caret is on when F2 is pressed", async () => {
    withFolders();

    wrap(<DecksPage />);
    const row = await screen.findByRole("button", { name: "Legends, 1 deck" });
    row.focus();
    await userEvent.keyboard("{F2}");

    const field = await screen.findByLabelText("Rename Legends");
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Legends");
    // `keyboard`, never `type`: `type` focuses the element it is handed, so a test that reached
    // the field that way would silently repair the very thing it is checking and pass against
    // a field that never took the caret. This sends to wherever the caret already is.
    await userEvent.keyboard("Partners");
    expect(field).toHaveValue("Partners");
    // Not a selection: F2 renames the row, it does not open the drawer.
    expect(screen.getByRole("heading", { name: "All decks" })).toBeInTheDocument();
  });

  /**
   * The field replaced the row, so the row is what the caret comes back to — the opener rule's
   * *reason* rather than its letter. `openerRef.current?.focus()` cannot serve here: the row is
   * a different element by the time the field is gone, and focusing a detached node drops the
   * caret onto `<body>`.
   */
  it("hands the caret back to the row when a rename is cancelled", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));
    await screen.findByLabelText("Rename Commander");

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByLabelText("Rename Commander")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Commander, 2 decks" })).toHaveFocus();
    expect(deckFolderRename).not.toHaveBeenCalled();
  });

  /**
   * The opposite of what a reader will fear. `decks.folder_id` is `ON DELETE SET NULL`, so the
   * decks inside surface at the top level; `deck_folders.parent_id` cascades onto itself, so
   * the folders inside do go. The confirmation says both, reassuring half first.
   *
   * **The question is still anchored to the heading row**, which is the half the collapse into
   * a menu could have taken away: `folderMenuDeps.askDelete` opens the drawer on its way, so by
   * the time the panel renders the folder it is about *is* the open one and the `Folder` button
   * that raised it is on screen to hang it from.
   */
  it("says the decks in a folder are kept when the folder is deleted", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));

    const confirm = await screen.findByRole("dialog", { name: "Delete Commander" });
    expect(confirm).toHaveTextContent("Its 2 decks will move to the top level.");
    expect(confirm).toHaveTextContent("1 folder inside it will also be deleted.");

    await userEvent.click(within(confirm).getByRole("button", { name: "Delete folder" }));

    expect(deckFolderDelete).toHaveBeenCalledWith(1);
    // The receipt repeats the question's promise as what happened.
    await waitFor(() =>
      expect(notices()).toMatchObject([
        {
          title: "Deleted folder “Commander”",
          body: "2 decks moved to “All decks” · 1 subfolder deleted",
          tone: "success",
        },
      ]),
    );
  });

  /**
   * **Archived decks are decks the delete moves**, so the question counts them (issue #1546).
   * `node.count` is what the wall draws and skips them, so a folder holding only an archived deck
   * said "It's empty." and then the receipt said one had moved.
   */
  it("counts archived decks in the folder-delete question", async () => {
    deckFolderList.mockResolvedValue([EDH]);
    deckList.mockResolvedValue([BURN, { ...FILED, folderId: 1 }]);

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 0 decks" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));

    const confirm = await screen.findByRole("dialog", { name: "Delete Commander" });
    expect(confirm).toHaveTextContent("Its 1 deck will move to the top level.");
    expect(confirm).not.toHaveTextContent("It's empty.");
  });

  /**
   * A folder cannot go inside itself or inside anything it holds — the backend refuses it,
   * because `parent_id` cascades onto itself and a cycle is a graph SQLite would walk forever.
   * The offer is greyed rather than left to be refused: the refusal is a fence, not the
   * affordance.
   *
   * **The destinations are the menu's `Move to` submenu now, and the fence moved with them.**
   * The `Move folder…` button raised a `MoveToFolder` popup that drew one sentence under the
   * list — *"A folder cannot go inside itself, or inside anything it holds"* — where
   * `folderDestinations` marks each refused row with the reason that applies to *it*. That is
   * the reason to prefer the menu: the popup said which two rules existed and left the reader
   * to work out which row each one was about.
   *
   * **The names are matched as prefixes because a greyed row's accessible name carries its
   * reason.** `ActionRow` draws it as a sibling span inside the button, so `Legends` alone
   * matches nothing here — the row is called `Commander › LegendsCannot go inside what it
   * holds` under jsdom, which computes no `display` and therefore joins the parts with nothing.
   */
  it("will not offer a folder its own descendant as a destination, and says why", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Move to" }));

    const itself = await screen.findByRole("menuitem", { name: /^Commander(?! ›)/ });
    expect(itself).toHaveAttribute("aria-disabled", "true");
    expect(itself).toHaveTextContent("A folder can't go inside itself");

    const held = screen.getByRole("menuitem", { name: /^Commander › Legends/ });
    expect(held).toHaveAttribute("aria-disabled", "true");
    expect(held).toHaveTextContent("A folder can't go inside its own subfolder");

    // The top level is where this folder already is, so it is offered and inert too — the
    // no-op write that bumps `updated_at` and changes nothing.
    expect(screen.getByRole("menuitem", { name: /^All decks/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(deckFolderMove).not.toHaveBeenCalled();
  });

  /**
   * And when the fence is jumped anyway — another surface re-parented something between the
   * read and the press — the refusal is surfaced rather than swallowed.
   *
   * `Legends` is inside `Commander`, so `All decks` is a live destination for it and the write
   * really is attempted. The toast is the one report — `folders.move` is seated `toasted` in the
   * banner's list.
   */
  it("says so when a folder move is refused", async () => {
    withFolders();
    deckFolderMove.mockRejectedValue("A folder cannot be moved inside itself.");

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Legends, 1 deck" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Move to" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "All decks" }));

    await waitFor(() => expect(notices()).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notices()).toMatchObject([
      {
        title: "Couldn't move folder “Legends”",
        body: "A folder cannot be moved inside itself.",
        tone: "error",
      },
    ]);
  });

  /**
   * **One vocabulary about a folder, wherever the reader reaches it** — the whole point of the
   * collapse.
   *
   * The heading row used to carry three buttons naming three of these five, and the folder's own
   * row menu named all five; a reader standing *in* a folder could do less to it than a reader
   * right-clicking it in the tree. The rows here are `buildFolderMenu`'s, verbatim, so the two
   * lists cannot drift — and the three buttons are gone, which is asserted because a control
   * left behind would be the second spelling this exists to remove.
   */
  it("offers one Folder menu in the heading row, and not three buttons", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));

    for (const gone of ["Rename folder…", "Move folder…", "Delete folder…"]) {
      expect(screen.queryByRole("button", { name: gone })).not.toBeInTheDocument();
    }

    await openFolderMenu();

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "New deck here",
      "New subfolder…",
      "Rename…",
      "Move to",
      "Delete…",
    ]);
  });

  /**
   * The control is drawn only where it has a folder to be about.
   *
   * At the root there is no folder to rename, move or delete — `openNode` is `null` and the
   * heading says `All decks`, which is the tree's level rather than a row of `deck_folders`. A
   * `Folder` menu there would be five rows every one of which had nothing to act on.
   */
  it("draws no Folder control at the top level", async () => {
    withFolders();

    wrap(<DecksPage />);
    await screen.findByRole("heading", { name: "All decks" });

    expect(screen.queryByRole("button", { name: "Folder actions" })).not.toBeInTheDocument();
    // And the two controls that are about the level rather than about a folder are still there.
    expect(screen.getByRole("button", { name: "New folder" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New deck" })).toBeInTheDocument();
  });

  /**
   * A deck whose folder this screen's folder list does not carry is drawn at the top level —
   * the same rule the tree uses for a folder whose parent is missing. It is what keeps every
   * deck reachable on the launch where `deck_folder_list` is refused: there is nowhere else a
   * tile could be shown, and hiding it would be the one failure a filing cabinet must not have.
   */
  it("still shows every deck when the folder list is refused", async () => {
    deckFolderList.mockRejectedValue("The card database is busy finishing a sync.");
    deckList.mockResolvedValue([BURN, { ...DRAFT, folderId: 1 }]);

    wrap(<DecksPage />);

    expect(await tileFor("Burn")).toBeInTheDocument();
    expect(await tileFor("Sunday draft")).toBeInTheDocument();
    expect(
      screen.getByText(/Couldn't load your folders — The card database is busy/),
    ).toBeInTheDocument();
  });

  /**
   * **An empty drawer draws the wall, not a paragraph about the wall.**
   *
   * It used to be a centred sentence — *"Nothing is filed in Ideas yet. Drag a deck onto it, or
   * use the Move control on a tile."* — and two things were wrong with it. The
   * `ParentDeckFolderCard` that every *non-empty* folder puts first on its wall was withheld
   * from precisely the folder with nothing else on screen to press; and it named "the Move
   * control on a tile", which is a control on a different wall from the one the reader is
   * looking at, since there are no tiles here to have one. So the way out and the way to fill it
   * are both tiles now, on the wall they are about.
   *
   * `Ideas` is a folder at the top level holding nothing, so the level above it is the root and
   * the drawer's own name is what the placeholder is called.
   */
  it("draws a way out and a way to fill an empty folder, rather than a sentence", async () => {
    const empty: DeckFolder = { id: 3, parentId: null, name: "Ideas", sortOrder: 1 };
    deckFolderList.mockResolvedValue([EDH, LEGENDS, empty]);
    deckList.mockResolvedValue([BURN, { ...DRAFT, folderId: 1 }]);

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Ideas, 0 decks" }));
    await screen.findByRole("heading", { name: "Ideas" });

    const wall = await screen.findByRole("list", { name: "Your decks" });
    expect(
      within(wall).getByRole("button", { name: "Up one level to All decks" }),
    ).toBeInTheDocument();
    expect(within(wall).getByRole("button", { name: "New deck in Ideas" })).toBeInTheDocument();
    // The second way in is written on the tile, because a drop is the one gesture an empty
    // drawer cannot advertise any other way.
    expect(wall).toHaveTextContent("or drag one onto this folder");
    // And the sentence it replaced is gone.
    expect(screen.queryByText(/^Nothing is filed in/)).not.toBeInTheDocument();
  });

  /**
   * The placeholder's whole promise: the deck lands **here**.
   *
   * `CreateDeckDialog` seeds `folderId` at mount and never again, so a tile that merely opened
   * the dialog would make the deck at the top level and the reader would have to move it — the
   * failure [#332](https://github.com/Msgaihede/mtg-grimoire/issues/332) reported about the
   * heading row's own control. This is the same fix asserted from the wall.
   *
   * The Folder select is read `within(form)`: the dialog's own control is called `Folder`, and
   * so is the heading row's menu trigger standing behind the scrim.
   */
  it("makes the deck in this folder when the empty wall's placeholder is pressed", async () => {
    const empty: DeckFolder = { id: 3, parentId: null, name: "Ideas", sortOrder: 1 };
    deckFolderList.mockResolvedValue([EDH, LEGENDS, empty]);
    deckList.mockResolvedValue([BURN, { ...DRAFT, folderId: 1 }]);

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Ideas, 0 decks" }));
    await userEvent.click(await screen.findByRole("button", { name: "New deck in Ideas" }));

    const form = await screen.findByRole("dialog", { name: "New deck" });
    await waitFor(() =>
      expect(within(form).getByRole("button", { name: "Folder" })).toHaveTextContent("Ideas"),
    );

    await userEvent.type(within(form).getByLabelText("Name"), "Sunday Cube");
    await userEvent.click(within(form).getByRole("button", { name: "Create deck" }));

    await waitFor(() =>
      expect(deckCreate).toHaveBeenCalledWith({
        name: "Sunday Cube",
        formatKey: "commander",
        gameKey: "any",
        theoryEnabled: false,
        virtualOnly: false,
        folderId: 3,
      }),
    );
  });

  /**
   * **The placeholder is a folder's, not emptiness's**, and this is what says so.
   *
   * Standing at the top level with every deck filed away in drawers, the wall holds the folder
   * cards and nothing else — and that is not the state the tiles above exist for: nothing is
   * being withheld, and there is no level above the root for a way *out* to point at. The
   * heading row's own `New deck` is two lines up, where it is on every visit, so a second one
   * on the wall would be this gallery's single accent drawn twice.
   */
  it("draws no placeholder tile at the top level", async () => {
    deckFolderList.mockResolvedValue([EDH]);
    deckList.mockResolvedValue([{ ...DRAFT, folderId: 1 }]);

    wrap(<DecksPage />);
    await screen.findByRole("heading", { name: "All decks" });

    const wall = await screen.findByRole("list", { name: "Your decks" });
    // One tile, and it is the folder card. Counted as list items rather than named, because what
    // this case is about is the two tiles that are *not* here.
    expect(within(wall).getAllByRole("listitem")).toHaveLength(1);
    expect(within(wall).queryByRole("button", { name: /^New deck in/ })).toBeNull();
    expect(within(wall).queryByRole("button", { name: /^Up one level/ })).toBeNull();
  });

  /**
   * A folder emptied by the **filter** is the fourth empty state and keeps its own line — the
   * placeholder would be a second thing on screen agreeing that the drawer is bare, when what
   * happened is that the reader narrowed it.
   */
  it("does not offer the empty-folder tiles when a filter is what emptied the wall", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await userEvent.type(screen.getByLabelText("Filter decks by name"), "nothing");

    expect(await screen.findByText("No decks match this filter")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New deck in Commander" })).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------------------------------ *
 * Rearranging the cabinet by dragging a folder
 * ------------------------------------------------------------------------------------------ */

/** A second folder at the top level, so a *level* has two members and reordering one against the
 *  other is a gesture that exists at all. */
const MODERN: DeckFolder = { id: 3, parentId: null, name: "Modern", sortOrder: 1 };

/**
 * Three folders and no decks: `Commander` and `Modern` at the top level, `Legends` inside
 * `Commander`.
 *
 * The smallest cabinet that has all three landings in it — two siblings to place against each
 * other, and one of them holding a third to nest into and to refuse a cycle from. No decks on
 * purpose: every case below is about where a *folder* lands, and a wall of tiles would only add
 * card art to warm and more buttons for the name queries here to collide with.
 */
function withNestedFolders() {
  deckFolderList.mockResolvedValue([EDH, LEGENDS, MODERN]);
  deckList.mockResolvedValue([]);
}

/**
 * **jsdom has no layout engine, so every box it measures is four zeroes** — and a drop on a box
 * with no length is an `inside` by `folderEdge`'s own rule, so a suite that hoped for a real rect
 * would pass over any threshold at all. Which landing a drop means is arithmetic over a rect, so
 * the rect is what a test has to state, and dnd-kit hit-tests by coordinate, so the pointer has
 * to be somewhere real too.
 *
 * Two boxes and three landings: the folder being carried, the folder it is carried to, and where
 * along the second one the reader lets go. The boxes are **square**, so the same three landings
 * serve the sidebar's vertical tree and the wall's horizontal grid without saying which is which
 * — `folderEdge` reads only the axis it is handed. `EDGE_ZONE` is a quarter, so a tenth in from
 * either end is unambiguously beside and the middle is unambiguously inside.
 * `folderDrag.test.ts` uses the same arrangement for the same reason.
 */
const SOURCE_BOX = new DOMRect(0, 0, 100, 100);
const TARGET_BOX = new DOMRect(400, 400, 100, 100);
const LEADING = { x: 0.1, y: 0.1 };
const MIDDLE = { x: 0.5, y: 0.5 };
const TRAILING = { x: 0.9, y: 0.9 };

/** Where a drop target is, as far as the drag is concerned. */
function place(element: Element, rect: DOMRect) {
  element.getBoundingClientRect = () => rect;
}

/** Pick a folder up, having first given it somewhere to be picked up *from*: dnd-kit reads the
 *  press coordinate off the source's own box, and a source with no box presses the origin. */
async function hold(source: HTMLElement) {
  place(source, SOURCE_BOX);
  return startPointerDrag(source);
}

/**
 * A folder's row in the sidebar, as **the folder gesture** sees it.
 *
 * Both surfaces draw two nested boxes — the outer one is the deck's and the inner one is the
 * folder's, and the inner one is also where the folder is picked up. So this is the row's button's
 * own parent, and it is the single element every case below both starts a drag from and drops onto.
 *
 * **The nesting was pragmatic-dnd's rule and is now only geometry.** That library kept one
 * `draggable()`/drop target per element in a `WeakMap`, so a second registration silently replaced
 * the first and two payloads on one row needed two boxes. `@dnd-kit/dom` keys its registry by
 * entity id, so two `Droppable`s on one element both register and `accepts()` separates them —
 * one box would work today. The two survive because the boxes are genuinely different shapes, not
 * because the library still demands it. `CollectionFolderCard.tsx` carries the full reading.
 */
async function folderRow(name: string): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name: new RegExp(`^${name}, `) });
  return button.parentElement as HTMLElement;
}

/** The same folder's other drawing: its card on the wall. Told from the row above by the word
 *  the card's own label carries — "Commander folder, 0 decks" against "Commander, 0 decks". */
async function folderCard(name: string): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name: new RegExp(`^${name} folder, `) });
  return button.parentElement as HTMLElement;
}

/**
 * The wall's **up one level** tile, addressed the way a reader hears it — and its `<li>`, which is
 * the single element both of its drop targets are registered on. One box, where a folder card
 * needs two: this tile has one landing, so there is no geometry for `folderEdge` to divide.
 */
async function upTile(label: string): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name: `Up one level to ${label}` });
  return button.parentElement as HTMLElement;
}

/** Pick a folder up, carry it over another one, let go at one of the three landings. */
async function dropOn(source: HTMLElement, target: HTMLElement, at: { x: number; y: number }) {
  // A folder dropped on itself is a real gesture and the two arguments are then one element, so
  // the target keeps the box it was picked up from rather than being moved out from under the
  // pointer.
  if (target !== source) place(target, TARGET_BOX);
  const held = await hold(source);
  expect(held.started).toBe(true);
  await held.over(target, at);
  await held.drop();
}

/**
 * The line a target is drawing, as the edge it says a drop would land on — or `null` for none.
 *
 * An attribute because that is the only handle the mark has: which side it is on is a Tailwind
 * class, jsdom applies no stylesheet, and a class assertion would be a check on the source text
 * rather than on the drawing.
 */
const dropLine = (target: HTMLElement) =>
  target.querySelector(`[${FOLDER_DROP_LINE_ATTR}]`)?.getAttribute(FOLDER_DROP_LINE_ATTR) ?? null;

/**
 * `DROP_RING` and `DROP_OVER`, asked of the class list rather than of the class string: a
 * substring test would pass on any class that merely contains these.
 *
 * **These are the tree rows** — `folderRow`, i.e. `features/decks/FolderTree.tsx` — and not the
 * gallery's folder cards, which is why they still ask about a ring at all. A card's marks moved
 * onto its own dashed edge on 2026-09-03 (`DROP_EDGE`); a tree row has no border to recolour, so
 * it keeps the ring and only the ring's *values* changed under it.
 *
 * **The width rather than the whole token**, and that is load-bearing. The two marks deliberately
 * share the ring-*colour* group so they cannot fight over width (see `lib/dropMarks.ts`), so a row
 * that is both eligible **and** under the pointer carries `DROP_OVER`'s `ring-accent` in place of
 * `DROP_RING`'s `ring-accent/45` — an all-classes test would call such a row unringed at exactly
 * the moment it is most marked. The width is the half that says a ring is drawn at all, and it
 * belongs to `DROP_RING` alone.
 *
 * Spelled as literals rather than imported from `dropMarks.ts` on purpose: an assertion that reads
 * the constant it is checking passes for any value that constant takes, including a wrong one.
 */
const ringed = (element: HTMLElement) =>
  element.classList.contains("ring-1") && element.classList.contains("ring-inset");
const washed = (element: HTMLElement) => element.classList.contains("bg-accent/15");

describe("dragging a folder", () => {
  beforeEach(() => {
    withNestedFolders();
  });

  /**
   * The middle of a folder means *inside* it, and the write is the destination's **whole level**
   * rather than the folder that moved — `sort_order` from each id's position, `parent_id` from
   * the argument, one transaction, so a drag that re-parents *and* places is never seen half
   * done.
   */
  it("files a folder inside the row it is dropped in the middle of", async () => {
    wrap(<DecksPage />);

    await dropOn(await folderRow("Modern"), await folderRow("Commander"), MIDDLE);

    // Commander held Legends and now holds both, in that order: `inside` says which drawer and
    // nothing about where in it, so the folder that arrives goes last.
    await waitFor(() => expect(deckFolderReorder).toHaveBeenCalledWith(1, [2, 3]));
    // The other drag is untouched by this one — a folder is not a deck being filed.
    expect(deckSetFolder).not.toHaveBeenCalled();
    // A nest changes the drawer, so it is a move and says so.
    await waitFor(() =>
      expect(notices()).toMatchObject([{ title: "Moved folder “Modern” to “Commander”" }]),
    );
  });

  /**
   * The edge of a folder means *beside* it, and the destination is the target's own level rather
   * than the target. That difference is the whole of what the gesture reads off the pointer, and
   * a drop that ignored it would file into the folder either way.
   */
  it("places a folder beside the row it is dropped near the edge of", async () => {
    wrap(<DecksPage />);

    await dropOn(await folderRow("Modern"), await folderRow("Commander"), LEADING);

    await waitFor(() => expect(deckFolderReorder).toHaveBeenCalledWith(null, [3, 1]));
    // Beside a folder in its own level is a reorder, drawn where the reader let go: no receipt.
    expect(notices()).toEqual([]);
  });

  /**
   * **One folder means three things at three heights, and the mark has to say which.** A line at
   * the wrong end is a promise to file the folder in the wrong place; no line at all is the
   * honest answer where a drop would be refused, which is what `useFolderDropTarget` reports as a
   * `null` edge.
   */
  it("marks the landing the pointer is over, and nothing over a part it would refuse", async () => {
    wrap(<DecksPage />);
    const commander = await folderRow("Commander");

    place(commander, TARGET_BOX);
    const held = await hold(await folderRow("Modern"));
    // Armed the moment the folder leaves the ground: this row takes it somehow, and which way is
    // not a question a `dragstart` has a pointer position to answer.
    expect(ringed(commander)).toBe(true);

    await held.over(commander, LEADING);
    expect(dropLine(commander)).toBe("before");

    await held.over(commander, MIDDLE);
    // A nest wears the ring and the wash — the two marks the deck drag already draws for the same
    // two claims — and never a line, which is a position between folders rather than a folder
    // taking the drag.
    expect(dropLine(commander)).toBeNull();
    expect(washed(commander)).toBe(true);

    await held.over(commander, TRAILING);
    // "After Commander" is exactly where Modern already sits, so there is nothing to promise.
    expect(dropLine(commander)).toBeNull();
    expect(washed(commander)).toBe(false);

    await held.cancel();
    expect(ringed(commander)).toBe(false);
  });

  /**
   * **A folder may not go inside itself or inside anything it holds.** The backend refuses it in
   * words (`FOLDER_CYCLE`) and that refusal is a fence rather than the affordance:
   * `deck_folders.parent_id` is `ON DELETE CASCADE` on itself, so a cycle is a graph SQLite would
   * walk forever the day the folder is deleted.
   *
   * All three landings on this row are illegal and the row is dark for all three — the nest would
   * make the cycle, and either positional drop would file `Commander` under its own child, which
   * is the case the obvious spelling misses: neither the target nor the dragged folder is the
   * cycle, the *level* is.
   */
  it("refuses every landing on a folder it holds, and draws no mark at all", async () => {
    wrap(<DecksPage />);
    const legends = await folderRow("Legends");

    place(legends, TARGET_BOX);
    const held = await hold(await folderRow("Commander"));
    expect(ringed(legends)).toBe(false);

    await held.over(legends, MIDDLE);
    expect(dropLine(legends)).toBeNull();
    expect(washed(legends)).toBe(false);
    await held.drop();

    expect(deckFolderReorder).not.toHaveBeenCalled();
  });

  /** The pointer is *on* the folder being dragged for the first few pixels of every drag, so this
   *  is the refusal a reader reaches most often — and a red banner would be a worse answer to it
   *  than a gesture that quietly does nothing. */
  it("writes nothing for a folder dropped on itself", async () => {
    wrap(<DecksPage />);
    const modern = await folderRow("Modern");

    await dropOn(modern, modern, MIDDLE);

    expect(deckFolderReorder).not.toHaveBeenCalled();
  });

  /**
   * A drop that would change nothing writes nothing. `Modern` already sits directly after
   * `Commander` at the top level, so "after Commander" is the position it is in — and a write for
   * it would bump `updated_at` and re-read the tree to arrive at the list already on screen.
   */
  it("writes nothing when the drop would land the folder where it already is", async () => {
    wrap(<DecksPage />);

    await dropOn(await folderRow("Modern"), await folderRow("Commander"), TRAILING);

    expect(deckFolderReorder).not.toHaveBeenCalled();
  });

  /** `inside` says which drawer and nothing about where in it, so a folder already in that drawer
   *  has nowhere to arrive. This is the refusal the payload's own `parentId` travels for. */
  it("writes nothing for a nest into the drawer the folder is already in", async () => {
    wrap(<DecksPage />);

    await dropOn(await folderRow("Legends"), await folderRow("Commander"), MIDDLE);

    expect(deckFolderReorder).not.toHaveBeenCalled();
  });

  /**
   * **The way out of a drawer.** Every other row in the tree is a folder, so dragging a folder
   * *out* would always mean dragging it *into* something else; "All decks" is the one row that
   * means the top level, and without it a nested folder could only be lifted out through the
   * Move control.
   */
  it("files a folder back to the top level from the All decks row", async () => {
    wrap(<DecksPage />);

    await dropOn(await folderRow("Legends"), await folderRow("All decks"), MIDDLE);

    await waitFor(() => expect(deckFolderReorder).toHaveBeenCalledWith(null, [1, 3, 2]));
  });

  /**
   * …and only into itself. The root row is the level rather than a folder in one, so a line above
   * or below it would promise a place among folders it does not sit among — and the position it
   * looks like it offers, "first at the top level", is already the first folder's own leading
   * edge. It stays armed all the same, because the nest in its middle is a real landing.
   */
  it("takes no positional drop on the All decks row", async () => {
    wrap(<DecksPage />);
    const root = await folderRow("All decks");

    place(root, TARGET_BOX);
    const held = await hold(await folderRow("Legends"));
    expect(ringed(root)).toBe(true);

    await held.over(root, LEADING);
    expect(dropLine(root)).toBeNull();
    await held.drop();

    expect(deckFolderReorder).not.toHaveBeenCalled();
  });

  /** The wall's cards are the same folders drawn the other way, so the same drop means the same
   *  write there. */
  it("files a folder inside the card it is dropped in the middle of", async () => {
    wrap(<DecksPage />);

    await dropOn(await folderCard("Modern"), await folderCard("Commander"), MIDDLE);

    await waitFor(() => expect(deckFolderReorder).toHaveBeenCalledWith(1, [2, 3]));
  });

  /**
   * **The axis is the whole of what the two drawings differ by.** A wall lays folders out left to
   * right, so `before` is a card's leading *side* where it is a row's top edge — and the mark
   * proves the card was measured along the axis it is laid out on rather than the tree's.
   */
  /**
   * **A card whose name is being typed is still a drop target, and it still says so.**
   *
   * Both registrations sit on the boxes *around* the card and are untouched by the rename, so a
   * folder let go on one files perfectly well — but the marks live on the element wearing the
   * card's own edge, and while the field is open that element is the `<form>`'s frame rather than
   * the `<button>`. A card that went on accepting drops and stopped advertising them would make
   * the wall answer a drag differently depending on a state the *dragger* cannot see, which is
   * the failure `CollectionFolderCard` records and pays for with a ring on its `<li>`. This card
   * has a border to recolour, so the mark goes where it goes at rest.
   *
   * Asserted on the class list rather than on the class string: a substring test passes on
   * anything that merely contains these.
   */
  it("keeps the drag marks on a card whose rename field is open", async () => {
    wrap(<DecksPage />);
    await folderCard("Commander");
    await userEvent.click(screen.getByRole("button", { name: "Rename the Commander folder" }));
    const frame = (await screen.findByLabelText("Rename Commander")).closest("form")
      ?.firstElementChild as HTMLElement;

    // The box the folder drop is registered on is the `<div>` *around* the form, unmoved by the
    // rename — which is the half of this that must not change — and it is what has to be given a
    // rect, because jsdom measures four zeroes and dnd-kit hit-tests by coordinate.
    const box = frame.parentElement?.parentElement as HTMLElement;
    place(box, TARGET_BOX);

    // Armed the moment the folder leaves the ground: this card takes it somehow, and which way is
    // not a question a `dragstart` has a pointer position to answer.
    const held = await hold(await folderCard("Modern"));
    expect(frame.classList.contains("border-accent/45")).toBe(true);

    await held.over(box, MIDDLE);
    expect(frame.classList.contains("border-accent")).toBe(true);
    expect(frame.classList.contains("bg-accent/15")).toBe(true);

    await held.drop();
  });

  it("places a folder beside a card, reading the wall's own axis", async () => {
    wrap(<DecksPage />);
    const commander = await folderCard("Commander");

    place(commander, TARGET_BOX);
    const held = await hold(await folderCard("Modern"));
    await held.over(commander, LEADING);
    expect(dropLine(commander)).toBe("before");
    await held.drop();

    await waitFor(() => expect(deckFolderReorder).toHaveBeenCalledWith(null, [3, 1]));
  });

  /**
   * **The two drags are not one drag, and this is the half that would break silently.** They
   * carry different marks under different keys, so each reader answers `null` for the other's
   * payload — a deck let go on a folder is still filed, and no folder gesture can reach the deck
   * write or the other way round.
   */
  it("still files a deck dropped on a folder, and reorders nothing for one", async () => {
    deckList.mockResolvedValue([BURN]);
    wrap(<DecksPage />);
    const tile = (await tileFor("Burn")).closest("li") as HTMLElement;
    // **The two drags are on one library now, so the claim rests entirely on the two marks.**
    // Until 3b a deck was a native HTML5 drag and a folder was dnd-kit's, and they could not have
    // reached each other's handlers whatever their payloads said; from here on they share a
    // registry, an event and a coordinate space, and the only thing keeping them apart is that
    // `readDeckDrag` refuses a folder record and `readFolderDrag` refuses a deck's.
    //
    // The deck's drop target is the row's **outer** box and the folder's is the inner one. Only
    // the outer gets a rect, which in a suite with no layout engine is what puts the deck target
    // in the collision pass and leaves the folder target out of it.
    const drawer = (await folderRow("Commander")).parentElement as HTMLElement;
    place(drawer, TARGET_BOX);

    const held = await hold(tile);
    expect(held.started).toBe(true);
    await held.over(drawer);
    await held.drop();

    await waitFor(() => expect(deckSetFolder).toHaveBeenCalledWith(BURN.id, 1));
    expect(deckFolderReorder).not.toHaveBeenCalled();
    // A drop on the sidebar is a move like any other (the owner's rule names it): one receipt.
    await waitFor(() =>
      expect(notices()).toMatchObject([{ title: "Moved “Burn” to “Commander”" }]),
    );
  });

  /**
   * **The wall's way back up, and the second half of issue #283.** A folder card only ever takes a
   * folder *deeper*; the sidebar's `All decks` row has taken one since folders shipped, but it is a
   * 32px row on the far side of the window from the card being dragged.
   *
   * `inside` is what the tile means, so the arriving folder goes **last** in the level above —
   * `Commander` and `Modern` in the order the tree already draws them, then `Legends`.
   */
  it("moves a folder up a level when it is dropped on the wall's up tile", async () => {
    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Commander folder, / }));

    await dropOn(await folderCard("Legends"), await upTile("All decks"), MIDDLE);

    await waitFor(() => expect(deckFolderReorder).toHaveBeenCalledWith(null, [1, 3, 2]));
  });

  /**
   * **Every part of the tile is the same landing.** A folder card refuses its middle to a folder
   * already inside it and offers its edges instead; this tile has no edges to offer, because the
   * wall is not the level the dragged folder would be joining. A drop a tenth of the way in writes
   * exactly what a drop in the middle writes.
   */
  it("takes a folder anywhere on the up tile, not only in its middle", async () => {
    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Commander folder, / }));

    await dropOn(await folderCard("Legends"), await upTile("All decks"), TRAILING);

    await waitFor(() => expect(deckFolderReorder).toHaveBeenCalledWith(null, [1, 3, 2]));
  });
});

/**
 * The wall's **up one level** tile — where it is drawn, what it is called, and the deck drag it
 * exists for. Issue #283.
 *
 * The folder drag that lands on it is two cases up, with the rest of the folder gesture.
 */
describe("the wall's way up", () => {
  /**
   * **Two levels deep on purpose.** A tile that always went to the top level would pass a
   * one-level test and strand anyone who had drilled twice — which is why the destination is read
   * out of the tree's own level map rather than off the open folder's stored `parentId`.
   */
  it("names the level above, and draws nothing at the top level", async () => {
    withFolders();
    wrap(<DecksPage />);
    await screen.findByRole("button", { name: /^Commander folder, / });
    expect(screen.queryByRole("button", { name: /^Up one level/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /^Commander folder, / }));
    expect(await upTile("All decks")).toBeInTheDocument();

    await userEvent.click(await screen.findByRole("button", { name: /^Legends folder, / }));
    expect(await upTile("Commander")).toBeInTheDocument();
  });

  /** Pressed, it is the folder one level up — not the top of the tree. */
  it("walks up one level when the tile is pressed", async () => {
    withFolders();
    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Commander folder, / }));
    await userEvent.click(await screen.findByRole("button", { name: /^Legends folder, / }));
    expect(await screen.findByRole("heading", { name: "Legends" })).toBeInTheDocument();

    await userEvent.click(await screen.findByRole("button", { name: "Up one level to Commander" }));

    expect(await screen.findByRole("heading", { name: "Commander" })).toBeInTheDocument();
  });

  /** The page bar's trail is the third way up: root first, every drawer above, and none at the
   *  top level, which is a page of its own rather than a place inside one. */
  it("leads a folder's page bar with a trail back up, root first", async () => {
    withFolders();
    wrap(<DecksPage />);
    await screen.findByRole("heading", { name: "All decks" });
    expect(screen.queryByRole("navigation", { name: "Page trail" })).toBeNull();

    await userEvent.click(await screen.findByRole("button", { name: /^Commander folder, / }));
    await userEvent.click(await screen.findByRole("button", { name: /^Legends folder, / }));
    expect(await screen.findByRole("heading", { name: "Legends" })).toBeInTheDocument();
    const trail = screen.getByRole("navigation", { name: "Page trail" });
    expect(
      within(trail)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Decks", "Commander"]);

    await userEvent.click(within(trail).getByRole("button", { name: "Commander" }));
    expect(await screen.findByRole("heading", { name: "Commander" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Back to all decks" }));
    expect(await screen.findByRole("heading", { name: "All decks" })).toBeInTheDocument();
  });

  /** And the drop it exists for: a deck carried out of the folder it is in, onto a target the
   *  size of the tiles it is standing among. */
  it("files a deck up a level when it is dropped on the tile", async () => {
    withFolders();
    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Commander folder, / }));
    await userEvent.click(await screen.findByRole("button", { name: /^Legends folder, / }));

    const tile = (await tileFor("Kenrith Two-Drops")).closest("li") as HTMLElement;
    const up = await upTile("Commander");
    place(up, TARGET_BOX);
    const held = await hold(tile);
    expect(held.started).toBe(true);
    await held.over(up);
    await held.drop();

    await waitFor(() => expect(deckSetFolder).toHaveBeenCalledWith(KENRITH.id, 1));
    expect(deckFolderReorder).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------------------------------ *
 * The keyboard's door to both menus
 * ------------------------------------------------------------------------------------------ */

/** The row for a folder, addressed the way a reader hears it: the name, then what is in it. */
const rowFor = (label: string) => screen.findByRole("button", { name: label });

/** Shift+F10 — the press Windows spells "open the context menu" with on a keyboard that has no
 *  dedicated key for it. Sent to wherever the caret already is, never to an element handed in:
 *  `user.type` focuses what it is given and would repair the very thing these cases assert. */
async function menuKeyPress() {
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await screen.findByRole("menu");
}

describe("the menus' keyboard route", () => {
  /**
   * The tile's menu without a mouse.
   *
   * The pointer half was wired with the menu itself; this is the half the reader **chose** —
   * "open by keyboard, arrows and Escape" — and a menu only a mouse can open delivers the option
   * they turned down. The tile is a `<button>`, so it is the element the press lands on.
   *
   * F2 on the same element is what the composition has to survive, and it has its own case
   * above ("renames a deck in place, from the tile the caret is on"): a `menuKey` that
   * *replaced* the tile's `onKeyDown` rather than joining it would open a menu and take the
   * rename with it, which is a menu bought with the affordance beside it.
   */
  it("opens the tile's menu on Shift+F10, from the tile the caret is on", async () => {
    wrap(<DecksPage />);
    const tile = await tileFor("Burn");
    tile.focus();

    await menuKeyPress();

    expect(screen.getAllByRole("menuitem").map((row) => row.textContent)).toEqual([
      "Open deck",
      "Rename…",
      "Move to",
      "Add tag",
      "Remove tag",
      "Deck settings…",
      "Duplicate",
      "Delete…",
    ]);
  });

  it("opens the folder row's menu on Shift+F10, from the row the caret is on", async () => {
    withFolders();

    wrap(<DecksPage />);
    const row = await rowFor("Commander, 2 decks");
    row.focus();

    await menuKeyPress();

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "New deck here",
      "New subfolder…",
      "Rename…",
      "Move to",
      "Delete…",
    ]);
  });
});

/* ------------------------------------------------------------------------------------------ *
 * The folder row's menu
 * ------------------------------------------------------------------------------------------ */

/**
 * **A folder is drawn twice on this screen, and since 2026-09-08 either drawing can become the
 * field.** These cases are about *which one does* — the half no assertion about the write can see.
 *
 * The wall's card had no rename affordance at all until then: the verb was on its right-click menu
 * and on the heading row's `Folder` control, and both opened a field in the **sidebar**, which is
 * the mismatch this closes. What decides it is `Panel`'s `at`, and the two cases that would fail
 * without it are *two fields at once* (the naive wiring: both drawings answered one `folderId`) and
 * *the field in the wrong place* (a rename asked on a row jumping to the wall, or the reverse).
 *
 * The two boxes are named rather than counted: the tree is `nav[aria-label="Folders"]` and the wall
 * is `ul[aria-label="Your decks"]`, so "the field is on the card" is a containment assertion and
 * not a guess from the DOM order.
 */
describe("the folder card's own rename", () => {
  const tree = () => screen.getByRole("navigation", { name: "Folders" });
  const wall = () => screen.getByRole("list", { name: "Your decks" });

  /**
   * The visible way in, and the one that did not exist: a pencil in the card's own tray, beside
   * the `⋯` — the deck tile's arrangement, at the same insets, so one wall answers a rename one
   * way whichever kind of tile the pointer is over.
   *
   * The field keeps the card's pictures and its `Folder · 2 decks` line, which is why this is not
   * `NewFolderCard`'s tile with a different label: a reader renaming *Commander* is looking at the
   * drawer holding two decks, and a box that dropped the count would make them check they had the
   * right one.
   */
  it("renames a folder on the card, from the card's own pencil", async () => {
    withFolders();

    wrap(<DecksPage />);
    await folderCard("Commander");
    await userEvent.click(screen.getByRole("button", { name: "Rename the Commander folder" }));

    const field = await screen.findByLabelText("Rename Commander");
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Commander");
    // The card still says what is in the drawer, under the field rather than instead of it.
    // Asserted off the tile's `textContent` rather than with `getByText`, because the count is a
    // `font-mono tabular-nums` element of its own — the wall keeps its figures in one column — so
    // the sentence is three nodes and no text matcher spans them.
    expect(field.closest("li")?.textContent).toContain("Folder · 2 decks");

    // `keyboard`, never `type`: `type` focuses what it is handed and would repair the very thing
    // the assertion above makes. The name arrives selected, so typing replaces it.
    await userEvent.keyboard("EDH");
    await userEvent.click(screen.getByRole("button", { name: "Rename folder" }));

    expect(deckFolderRename).toHaveBeenCalledWith(1, "EDH");
  });

  /**
   * **One field, and it is on the thing the reader pressed.**
   *
   * Wired without `at`, both drawings of the folder read the same `renameFolder` panel and drew a
   * field each — two inputs answering to one `Rename Commander`, each committing the same write,
   * and `findByLabelText` throwing "found multiple" rather than either of them being wrong. So
   * this asserts the count *and* the box: exactly one field, inside the wall.
   */
  it("leaves the tree's rows resting while the card holds the field", async () => {
    withFolders();

    wrap(<DecksPage />);
    await folderCard("Commander");
    await userEvent.click(screen.getByRole("button", { name: "Rename the Commander folder" }));

    const fields = await screen.findAllByLabelText("Rename Commander");
    expect(fields).toHaveLength(1);
    expect(wall()).toContainElement(fields[0] ?? null);
    expect(within(tree()).queryByLabelText("Rename Commander")).not.toBeInTheDocument();
  });

  /** And the reverse, which is the half a card-only rule would have broken: a rename asked on a
   *  **row** stays on the row. The heading row's `Folder` control is the same case and asserts it
   *  from its own door — that one renames the folder the reader is standing *in*, which has a row
   *  and no card. */
  it("keeps the field in the tree when the rename was started on a row", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Commander, 2 decks"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));

    const fields = await screen.findAllByLabelText("Rename Commander");
    expect(fields).toHaveLength(1);
    expect(tree()).toContainElement(fields[0] ?? null);
  });

  /** The card's `⋯` and its right-click are the same door as the pencil, one menu row further in
   *  — and the row has to reach the *card's* field rather than the tree's, which is what a shared
   *  `folderMenuDeps` could not have said. */
  it("opens the card's field from the card's own menu", async () => {
    withFolders();

    wrap(<DecksPage />);
    await folderCard("Commander");
    await userEvent.click(screen.getByRole("button", { name: "Manage Commander" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename…" }));

    const field = await screen.findByLabelText("Rename Commander");
    expect(wall()).toContainElement(field);
  });

  /**
   * The caret, which is the one thing the page cannot do for this field.
   *
   * `dismiss` focuses the element it remembered as the opener, and here that element is exactly
   * what the field replaced — the card's pencil — so by then it is a detached node whose `focus()`
   * is a silent no-op and the reader lands on `<body>`, with the next Tab restarting at the top of
   * the app. `useFolderFieldReturn` refs the pencil React renders in the field's place and
   * restores only when nothing else has taken the caret, which is the state Escape leaves behind.
   */
  it("hands the caret back to the card's pencil when a rename is cancelled", async () => {
    withFolders();

    wrap(<DecksPage />);
    await folderCard("Commander");
    await userEvent.click(screen.getByRole("button", { name: "Rename the Commander folder" }));
    await screen.findByLabelText("Rename Commander");

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByLabelText("Rename Commander")).not.toBeInTheDocument();
    // A *new* element with the same name — the one this render built where the field was.
    expect(screen.getByRole("button", { name: "Rename the Commander folder" })).toHaveFocus();
    expect(deckFolderRename).not.toHaveBeenCalled();
  });
});

describe("the folder row's menu", () => {
  /**
   * The five things you do to a folder, on the folder — where three of them have never been.
   *
   * Three of the five were the heading row's own buttons, and they spoke only for the drawer the
   * reader was *standing in*; the tree's own controls are one "New folder in …" per row and F2.
   * So this is the first surface where a folder that is not open can be acted on at all, and
   * what the cases below assert is the **wiring** — that this screen's own writes and layers are
   * what `buildFolderMenu` was built with, which is the half a pure builder's test cannot see.
   *
   * **Since 2026-09-08 those three buttons are one `Folder` control opening this same menu**,
   * so the list below is now the whole vocabulary rather than a superset of a second one. The
   * heading row's own case ("offers one Folder menu in the heading row, and not three buttons")
   * asserts the same five rows from the other door, deliberately: two spellings of one list is
   * exactly what that change removed, and two assertions are what keep them from coming back.
   */
  it("offers the five things you do to a folder, on the row itself", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Commander, 2 decks"));

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "New deck here",
      "New subfolder…",
      "Rename…",
      "Move to",
      "Delete…",
    ]);
  });

  /**
   * The pointer's route to the field F2 already opens — the *same* field, in the same place,
   * and not a second rename control.
   *
   * The caret is the interesting half. This field **replaces the row**, so the element the menu
   * hands the caret back to is unmounted before the field is even focused, and the row that
   * comes back is a different element again: `openerRef.current?.focus()` cannot serve, and the
   * page's `refocusFolderRef` is what does. That path already existed for F2 and this is the
   * first thing to prove it still holds when the field was opened from a menu.
   */
  it("opens the row's rename field from the menu and hands the caret back to the row", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Commander, 2 decks"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));

    const field = await screen.findByLabelText("Rename Commander");
    expect(field).toHaveFocus();

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByLabelText("Rename Commander")).not.toBeInTheDocument();
    expect(await rowFor("Commander, 2 decks")).toHaveFocus();
    expect(deckFolderRename).not.toHaveBeenCalled();
  });

  it("makes a subfolder in the folder the menu was opened on", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Commander, 2 decks"));
    await userEvent.click(screen.getByRole("menuitem", { name: "New subfolder…" }));

    // The tree's own field, at the indent the new folder will have, saying whose it is.
    const field = await screen.findByLabelText("New folder name");
    expect(field).toHaveFocus();
    await userEvent.keyboard("Partners");
    await userEvent.click(screen.getByRole("button", { name: "Create folder" }));

    expect(deckFolderCreate).toHaveBeenCalledWith(1, "Partners");
  });

  /**
   * A move without the trip to the heading row — which is the whole reason this menu exists.
   *
   * `Move to` is a **lazy** submenu: the folder list is read when the row is expanded and never
   * when the menu opens, so a right-click costs one render and no query. Its fences are
   * `folderDestinations`', tested there; what is proved here is that the row's pick reaches
   * `deck_folder_move` with this row's folder.
   */
  it("moves the folder from the menu", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Legends, 1 deck"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Move to" }));

    await userEvent.click(await screen.findByRole("menuitem", { name: "All decks" }));

    expect(deckFolderMove).toHaveBeenCalledWith(2, null);
    await waitFor(() =>
      expect(notices()).toMatchObject([{ title: "Moved folder “Legends” to “All decks”" }]),
    );
  });

  /**
   * **And the caret comes back to the row**, which is the half the write above cannot see.
   *
   * A destination is chosen exactly as `Delete…` or `Rename…` is — a `role="menuitem"` on the
   * caret's walk — so it has to end where they end. The rows behind `Move to` are drawn by a
   * `lazy` body rather than by the panel, and a body is handed only `onDone`, which
   * `ContextMenu` documents as "close the whole menu and hand focus nowhere": a row that closed
   * itself that way left the caret on a panel that was unmounting, dropped it on `<body>`, and
   * the next Tab restarted from the top of the app — with the row still on screen and still
   * focusable. Drawing the destinations with the panel's own rows is what fixes it, because
   * `ctx.run` is where the hand-back lives.
   *
   * `document.activeElement`, never `toHaveFocus` on something the test pressed: `user.click`
   * focuses what it is handed, and what it is handed here is a row that is about to unmount.
   */
  it("hands the caret back to the row when the menu's Move to writes", async () => {
    withFolders();

    wrap(<DecksPage />);
    const row = await rowFor("Legends, 1 deck");
    await rightClick(row);
    await userEvent.click(screen.getByRole("menuitem", { name: "Move to" }));

    await userEvent.click(await screen.findByRole("menuitem", { name: "All decks" }));

    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(row);
  });

  /**
   * The destructive row asks rather than writes, because a menu opens by accident — and a
   * folder's delete is the one a reader guesses wrong, since the decks inside are kept and the
   * folders inside are not. The question is the gallery's own, so it is asked about the folder
   * the reader pointed at: the drawer is opened on the way, which is what puts the wall behind
   * the sentence on the thing it is about.
   */
  it("asks before deleting a folder from the menu", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Legends, 1 deck"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));

    expect(await screen.findByRole("dialog", { name: /delete legends/i })).toBeInTheDocument();
    expect(deckFolderDelete).not.toHaveBeenCalled();
  });

  /**
   * "New deck here" has to mean *here*.
   *
   * `CreateDeckDialog` seeded `folderId: null` whatever opened it, so a host that merely opened
   * the dialog would make the deck at the top level and the row would be a lie — the one gap
   * this wiring could not close on its own.
   */
  it("creates a deck in the folder the menu was opened on", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Commander, 2 decks"));
    await userEvent.click(screen.getByRole("menuitem", { name: "New deck here" }));

    await userEvent.type(await screen.findByLabelText("Name"), "Aristocrats");
    // The dialog opens on the folder rather than making the reader find it in the form.
    expect(screen.getByRole("button", { name: "Folder" })).toHaveTextContent("Commander");
    await userEvent.click(screen.getByRole("button", { name: "Create deck" }));

    await waitFor(() =>
      expect(deckCreate).toHaveBeenCalledWith({
        name: "Aristocrats",
        formatKey: "commander",
        gameKey: "any",
        theoryEnabled: false,
        virtualOnly: false,
        folderId: 1,
      }),
    );
  });

  /**
   * **A layer the folder menu raised hands the caret back to the row the menu was opened on.**
   *
   * The menu focuses that row as it closes and that is *not* enough — the same fact the tile's
   * three cases are here for. Every layer on this screen moves the caret into itself on mount
   * (`TreeNameField`'s effect, `DeleteFolderConfirm`'s, `Dialog`'s panel), so the menu's
   * hand-back is overwritten a moment later and `dismiss()` is the only thing that can put it
   * right. It puts it on `openerRef` — so a menu row that passed no opener leaves the caret on a
   * panel about to unmount, and this codebase's own rule says what follows: focus drops to
   * `<body>` and the next Tab restarts from the top of the app.
   *
   * A menu row has no element of its own to offer, which is why the row writes itself into
   * `menuOpenerRef` as the menu opens — the deck tile's arrangement, sharing the deck tile's ref.
   *
   * `document.activeElement`, never `toHaveFocus` on something the test pressed: nothing here
   * clicks the row, so the assertion is about where the caret *landed* rather than where a
   * `user.click` put it.
   */
  it("hands the caret back to the row when a menu-raised subfolder field is dropped", async () => {
    withFolders();

    wrap(<DecksPage />);
    const row = await rowFor("Commander, 2 decks");
    await rightClick(row);
    await userEvent.click(screen.getByRole("menuitem", { name: "New subfolder…" }));
    await screen.findByLabelText("New folder name");

    await userEvent.keyboard("{Escape}");

    expect(document.activeElement).toBe(row);
    expect(deckFolderCreate).not.toHaveBeenCalled();
  });

  /**
   * **The wall's folder card writes the same ref**, from its `⋯` (issue #1546). It never did, so
   * a layer its menu raised handed the caret to whatever opened the *previous* menu — or, on a
   * fresh page, to `<body>`.
   */
  it("hands the caret back to a folder card's ⋯ when a menu-raised field is dropped", async () => {
    withFolders();

    wrap(<DecksPage />);
    await folderCard("Commander");
    const more = screen.getByRole("button", { name: "Manage Commander" });
    await userEvent.click(more);
    await userEvent.click(await screen.findByRole("menuitem", { name: "New subfolder…" }));
    await screen.findByLabelText("New folder name");

    await userEvent.keyboard("{Escape}");

    expect(document.activeElement).toBe(more);
    expect(deckFolderCreate).not.toHaveBeenCalled();
  });

  it("hands the caret back to the row when a menu-raised folder delete is dropped", async () => {
    withFolders();

    wrap(<DecksPage />);
    const row = await rowFor("Legends, 1 deck");
    await rightClick(row);
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await screen.findByRole("dialog", { name: /delete legends/i });

    await userEvent.keyboard("{Escape}");

    expect(document.activeElement).toBe(row);
    expect(deckFolderDelete).not.toHaveBeenCalled();
  });

  /**
   * **The row's inline field is not part of the row's menu, and the boundary is the button.**
   *
   * A "New folder in …" field is drawn inside this row's `<li>`, as a sibling of the box the row
   * is in — so a handler on either of those would answer a right-click *inside a half-typed
   * field*, and its own `preventDefault()` plus `stopPropagation()` would keep the provider's
   * document-level carve-out from ever running: the reader would lose cut, copy, paste, undo and
   * the spellcheck suggestions and get a folder menu instead.
   *
   * `isTextField` in the primitive is the fence for the input itself. It is **not** a fence for
   * the field's own Save control, which is a `<button>` — so this is asserted on that control,
   * where the only thing keeping the menu away is which element it was attached to.
   */
  it("does not answer a right-click inside the field the row opened", async () => {
    withFolders();

    wrap(<DecksPage />);
    await rightClick(await rowFor("Commander, 2 decks"));
    await userEvent.click(screen.getByRole("menuitem", { name: "New subfolder…" }));
    await screen.findByLabelText("New folder name");

    // **Inside `act`, and that is the whole of what makes this able to fail.** A raw
    // `dispatchEvent` is not flushed synchronously, so a `queryByRole` straight after it finds
    // nothing whether or not a menu was opened — the negative would pass against the very
    // wiring it is here to forbid. `act` returns only once React has committed, so the query
    // below is asked of a tree that has already drawn whatever the press produced.
    act(() => {
      screen
        .getByRole("button", { name: "Create folder" })
        .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });

    expect(screen.queryByRole("menu")).toBeNull();
    // …and the field is still there to be typed into, rather than replaced by a menu about the
    // folder the reader is in the middle of making one inside.
    expect(screen.getByLabelText("New folder name")).toBeInTheDocument();
  });

  /**
   * …and at the root the heading's own "New deck" still makes one at the top level — which is
   * what keeps the assertion above about the *row the menu was opened on* rather than about the
   * dialog's default.
   *
   * It used to be the whole claim ("the heading's button always means the top level"). It is the
   * root **case** of a wider rule since 2026-09-01 — the button means the drawer the wall is
   * standing in — and at "All decks" that drawer is the top level. See the two below.
   */
  it("still creates at the top level from the heading's New deck at the root", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "New deck" }));
    await userEvent.type(await screen.findByLabelText("Name"), "Aristocrats");

    expect(screen.getByRole("button", { name: "Folder" })).toHaveTextContent("Top level");
  });

  /**
   * **The heading's "New deck" means the drawer it is drawn in the heading row of**
   * ([#332](https://github.com/Msgaihede/mtg-grimoire/issues/332)).
   *
   * The button sits under the folder's own name and over a wall showing that folder's decks, so
   * a press there is a reader filing a deck where they already are — and every one of those
   * decks had to be moved out of the top level afterwards.
   *
   * Both halves are the claim, because the dialog can only seed its draft once: the select opens
   * on the folder, **and** the write goes there. A wiring that reached one and not the other is
   * exactly what the folder menu's own case above was written for.
   */
  it("creates in the folder the wall is standing in, from the heading's New deck", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    expect(screen.getByRole("heading", { name: "Commander" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "New deck" }));
    await userEvent.type(await screen.findByLabelText("Name"), "Aristocrats");
    expect(screen.getByRole("button", { name: "Folder" })).toHaveTextContent("Commander");
    await userEvent.click(screen.getByRole("button", { name: "Create deck" }));

    await waitFor(() =>
      expect(deckCreate).toHaveBeenCalledWith({
        name: "Aristocrats",
        formatKey: "commander",
        gameKey: "any",
        theoryEnabled: false,
        virtualOnly: false,
        folderId: 1,
      }),
    );
  });

  /**
   * **The default is read off the *resolved* node, so a folder that has gone under the reader
   * means the top level rather than a number naming nothing.**
   *
   * `selectedFolderId` still holds the deleted id — this screen deliberately corrects a stale id
   * by *deriving* it away rather than writing it back, so there is no render where the heading
   * says a folder that is not there — and the wall is therefore already at the root. Reading the
   * raw id here would file the deck into a drawer no tree holds, under a wall saying "All decks".
   *
   * **Measured against that version rather than argued**: seeded with the stale id the Folder
   * control draws `—`, the select's answer for a value no option carries. So the failure is not
   * merely a wrong folder, it is a form with no readable answer in it — which is what makes this
   * worth a case of its own rather than a note on the one above.
   */
  it("falls back to the top level once the open folder has gone from the tree", async () => {
    withFolders();

    const { client } = wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Legends, 1 deck" }));
    expect(screen.getByRole("heading", { name: "Legends" })).toBeInTheDocument();

    // Another surface deleted it, exactly as the Escape case above stages it.
    deckFolderList.mockResolvedValue([EDH]);
    await act(async () => {
      await client.refetchQueries({ queryKey: ["decks", "folders"] });
    });
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "All decks" })).toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole("button", { name: "New deck" }));
    await userEvent.type(await screen.findByLabelText("Name"), "Aristocrats");

    expect(screen.getByRole("button", { name: "Folder" })).toHaveTextContent("Top level");
  });

  /**
   * **Escape walks the reader up one level, and the caret goes with them.**
   *
   * Two levels in one case, because the interesting claim is that it *repeats*: a rung that read
   * the selected id rather than the resolved node would work once and then be asking a tree for
   * a folder it no longer had open.
   *
   * `document.activeElement`, never `toHaveFocus` on something the test pressed — the file's own
   * rule two describes up. Nothing here is clicked between the press and the assertion, so the
   * caret's landing place is the app's answer rather than the test's.
   */
  it("goes up one folder level on Escape, with the caret on the row it left", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Legends, 1 deck" }));
    expect(screen.getByRole("heading", { name: "Legends" })).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "Commander" })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Legends, 1 deck" }));

    await userEvent.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "All decks" })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Commander, 2 decks" }));
  });

  /**
   * **…and at "All decks" the press is not the gallery's at all.**
   *
   * The rung is not registered at the root rather than registered and answering nothing, which is
   * the difference between a press that falls through to whatever the app puts below this screen
   * and one that is silently swallowed. Both look identical on screen, so `defaultPrevented` at a
   * `window` listener is the only thing that can tell them apart — and it is a *bubble* listener,
   * registered after the gallery mounted, so a rung of this screen's own would have run first.
   */
  it("leaves Escape alone at the top level", async () => {
    withFolders();

    wrap(<DecksPage />);
    await screen.findByRole("heading", { name: "All decks" });
    const heard: boolean[] = [];
    const listen = (e: KeyboardEvent) => {
      if (e.key === "Escape") heard.push(e.defaultPrevented);
    };
    window.addEventListener("keydown", listen);

    await userEvent.keyboard("{Escape}");

    window.removeEventListener("keydown", listen);
    expect(heard).toEqual([false]);
    expect(screen.getByRole("heading", { name: "All decks" })).toBeInTheDocument();
  });

  /**
   * A folder the reader is standing in that goes away under them is the case `openNode` exists
   * for, and it is the one a rung reading `selectedFolderId` would get wrong: the id still names
   * the deleted folder, so "up" would be asked of a node that is not in the tree. Deriving the
   * answer instead puts the wall at the root already — where Escape is nobody's, which is what
   * this asserts rather than a throw.
   */
  it("owns no press once the open folder has gone from the tree", async () => {
    withFolders();

    const { client } = wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Legends, 1 deck" }));
    expect(screen.getByRole("heading", { name: "Legends" })).toBeInTheDocument();

    // Another surface deleted it. The gallery re-reads and the row is simply not there, so
    // `selectedFolderId` is left naming nothing — which is the whole state under test.
    deckFolderList.mockResolvedValue([EDH]);
    await act(async () => {
      await client.refetchQueries({ queryKey: ["decks", "folders"] });
    });
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "All decks" })).toBeInTheDocument(),
    );

    const heard: boolean[] = [];
    const listen = (e: KeyboardEvent) => {
      if (e.key === "Escape") heard.push(e.defaultPrevented);
    };
    window.addEventListener("keydown", listen);
    await userEvent.keyboard("{Escape}");
    window.removeEventListener("keydown", listen);

    expect(heard).toEqual([false]);
  });
});

/**
 * The `View all` wall (issue #750): every deck the reader has on one wall, with the folders left
 * out — because the tree's `All decks` row counts every deck and shows one level of the cabinet,
 * and a reader who files everything had no way to see their decks side by side.
 */
describe("the View all wall", () => {
  const viewAll = () => screen.getByRole("button", { name: "View all decks" });

  it("draws every deck from every folder, and no folder at all, while it is pressed", async () => {
    withFolders();

    wrap(<DecksPage />);
    await tileFor("Burn");
    expect(viewAll()).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(viewAll());

    expect(viewAll()).toHaveAttribute("aria-pressed", "true");
    // Never `All decks`: that is the tree's root row, which names the top level.
    expect(screen.getByRole("heading", { name: "Every deck" })).toBeInTheDocument();
    expect(screen.getByText("3 decks")).toBeInTheDocument();
    const wall = screen.getByRole("list", { name: "Your decks" });
    // One at the top level, one a folder down, one two folders down.
    for (const name of ["Burn", "Sunday draft", "Kenrith Two-Drops"]) {
      expect(
        within(wall).getByRole("button", { name: new RegExp(`^${name}`) }),
      ).toBeInTheDocument();
    }
    expect(within(wall).queryByRole("button", { name: / folder, \d+ decks?$/ })).toBeNull();
    expect(within(wall).queryByRole("button", { name: /^Up one level/ })).toBeNull();
    // No tree row is the level on screen, because no level is — marking `All decks` would claim
    // the top level beside a wall that shows every deck there is.
    const tree = screen.getByRole("navigation", { name: "Folders" });
    expect(tree.querySelectorAll("[aria-current]")).toHaveLength(0);
  });

  it("goes back to the folder underneath when it is pressed again", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await userEvent.click(viewAll());

    expect(screen.getByRole("heading", { name: "Every deck" })).toBeInTheDocument();
    // The folder menu is about the folder the reader stands in, and the flat wall stands in none.
    expect(screen.queryByRole("button", { name: "Folder actions" })).not.toBeInTheDocument();

    await userEvent.click(viewAll());

    expect(screen.getByRole("heading", { name: "Commander" })).toBeInTheDocument();
    expect(await tileFor("Sunday draft")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Burn/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Folder actions" })).toBeInTheDocument();
  });

  /** Issue #1507: the rail's Decks entry, pressed while the gallery is in a folder. */
  it("walks back to the top level when the Decks entry is pressed again", async () => {
    withFolders();
    useAppStore.setState({ activeView: "decks" });

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    expect(screen.getByRole("heading", { name: "Commander" })).toBeInTheDocument();
    expect(await tileFor("Sunday draft")).toBeInTheDocument();

    act(() => useAppStore.getState().selectView("decks"));

    expect(await tileFor("Burn")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Commander" })).not.toBeInTheDocument();
    expect(useAppStore.getState().rootRequest).toBeNull();
  });

  /** Issue #1098: the header's quick search opens a deck folder — over the flat wall, too. */
  it("opens the folder the quick search asked for, leaving the flat wall", async () => {
    withFolders();
    useAppStore.setState({ deckWallFlat: true, pendingDeckFolder: EDH.id });

    wrap(<DecksPage />);

    expect(await screen.findByRole("heading", { name: "Commander" })).toBeInTheDocument();
    expect(await tileFor("Sunday draft")).toBeInTheDocument();
    expect(useAppStore.getState().deckWallFlat).toBe(false);
    await waitFor(() => expect(useAppStore.getState().pendingDeckFolder).toBeNull());

    act(() => useAppStore.getState().showDeckFolder(LEGENDS.id));
    expect(await screen.findByRole("heading", { name: "Legends" })).toBeInTheDocument();
    await waitFor(() => expect(useAppStore.getState().pendingDeckFolder).toBeNull());
  });

  it("leaves the flat wall for whichever row is picked in the tree", async () => {
    withFolders();

    wrap(<DecksPage />);
    await tileFor("Burn");
    await userEvent.click(viewAll());
    await userEvent.click(screen.getByRole("button", { name: "Legends, 1 deck" }));

    expect(screen.getByRole("heading", { name: "Legends" })).toBeInTheDocument();
    expect(viewAll()).toHaveAttribute("aria-pressed", "false");
    expect(useAppStore.getState().deckWallFlat).toBe(false);

    // The root row too — it is the top level, which is a level of the cabinet.
    await userEvent.click(viewAll());
    await userEvent.click(screen.getByRole("button", { name: "All decks, 3 decks" }));

    expect(screen.getByRole("heading", { name: "All decks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All decks, 3 decks" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  /** One press, one rung: Escape leaves the flat wall and does not also walk the folder under it
   *  up a level, and the caret lands on the toggle that turned the view on. */
  it("leaves the flat wall on Escape, and only the flat wall", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Legends, 1 deck" }));
    await userEvent.click(viewAll());

    await userEvent.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "Legends" })).toBeInTheDocument();
    expect(viewAll()).toHaveAttribute("aria-pressed", "false");
    expect(viewAll()).toHaveFocus();
  });

  /**
   * `App.tsx` swaps this page out for the editor, so the flat wall lives in the store — or a
   * reader who opened a deck from it would come back to a folder. On the flat wall the returning
   * deck's tile is on screen wherever it is filed, so the caret still has somewhere to land.
   */
  it("is still the flat wall when the gallery comes back from an editor", async () => {
    withFolders();
    useAppStore.setState({ deckWallFlat: true, returnToDeckId: KENRITH.id });

    wrap(<DecksPage />);

    await waitFor(async () => expect(await tileFor("Kenrith Two-Drops")).toHaveFocus());
    expect(screen.getByRole("heading", { name: "Every deck" })).toBeInTheDocument();
    expect(await tileFor("Burn")).toBeInTheDocument();
  });

  /**
   * **The case that needs the folder rung switched off on the flat wall, not merely outranked.**
   *
   * Two `"navigation"` rungs of one rank are ordered by registration, newest on top. Coming back
   * from an editor, the flat wall's rung registers at mount and the open folder — the returning
   * deck's own, Legends — resolves only once the folders have loaded, so a folder rung left
   * enabled under the flat wall would register *after* it and take the press: Escape would walk
   * the hidden folder up a level and leave the reader on the flat wall. Measured by removing the
   * `!flat` guard: this case goes red and the one above it does not.
   */
  it("leaves the flat wall on Escape after coming back from an editor, too", async () => {
    withFolders();
    useAppStore.setState({ deckWallFlat: true, returnToDeckId: KENRITH.id });

    wrap(<DecksPage />);
    await waitFor(async () => expect(await tileFor("Kenrith Two-Drops")).toHaveFocus());

    await userEvent.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "Legends" })).toBeInTheDocument();
    expect(viewAll()).toHaveFocus();
  });

  it("narrows, counts and files away the flat wall like any drawer", async () => {
    deckFolderList.mockResolvedValue([EDH, LEGENDS]);
    deckList.mockResolvedValue([
      BURN,
      { ...DRAFT, folderId: 1 },
      KENRITH,
      { ...FILED, folderId: 2 },
    ]);

    wrap(<DecksPage />);
    await tileFor("Burn");
    // At the top level the filed deck two folders down is nobody's to show.
    expect(screen.queryByRole("button", { name: /archived/i })).not.toBeInTheDocument();

    await userEvent.click(viewAll());
    const box = screen.getByLabelText("Filter decks by name");
    await userEvent.type(box, "ken");

    expect(screen.getByText("1 of 3 decks")).toBeInTheDocument();
    expect(await tileFor("Kenrith Two-Drops")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Burn/ })).not.toBeInTheDocument();

    await userEvent.clear(box);
    await userEvent.click(screen.getByRole("button", { name: /archived/i }));

    expect(await tileFor("Old Standard")).toBeInTheDocument();
  });

  it("makes a new deck at the top level, whatever folder is selected underneath", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await userEvent.click(viewAll());
    await userEvent.click(screen.getByRole("button", { name: "New deck" }));
    await userEvent.type(await screen.findByLabelText("Name"), "Aristocrats");

    expect(screen.getByRole("button", { name: "Folder" })).toHaveTextContent("Top level");
  });

  it("makes a new folder at the top level, and stands in it once it is made", async () => {
    withFolders();
    const ideas: DeckFolder = { id: 3, parentId: null, name: "Ideas", sortOrder: 1 };
    deckFolderCreate.mockResolvedValue(ideas);

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await userEvent.click(viewAll());
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    deckFolderList.mockResolvedValue([EDH, LEGENDS, ideas]);
    expect(await screen.findByLabelText("New folder name")).toHaveFocus();
    await userEvent.keyboard("Ideas");
    await userEvent.click(screen.getByRole("button", { name: "Create folder" }));

    expect(deckFolderCreate).toHaveBeenCalledWith(null, "Ideas");
    expect(await screen.findByRole("heading", { name: "Ideas" })).toBeInTheDocument();
    expect(viewAll()).toHaveAttribute("aria-pressed", "false");
  });

  /** With no folders the top level already is every deck, so a toggle there would change only
   *  the heading's wording. */
  it("draws no toggle where there are no folders to leave out", async () => {
    wrap(<DecksPage />);

    await tileFor("Burn");

    expect(screen.queryByRole("button", { name: "View all decks" })).not.toBeInTheDocument();
  });
});

/**
 * The wall's own zoom — the gesture, what it writes, and the things on screen that read it.
 *
 * The gallery is the eighth card section (`lib/cardZoom.ts`) and the first whose tiles are decks
 * rather than cards. **Persistence is deliberately not tested here**: `useCardZoomPersistence` is
 * mounted once by `AppShell` and has its own suite, and this screen's whole part in remembering a
 * size across restarts is writing the right key into the store.
 */
describe("DecksPage zoom", () => {
  /** Every section at its default with `deckGallery` moved — a copy, for the `beforeEach`'s
   *  reason. */
  const atZoom = (zoom: number) =>
    useAppStore.setState({ cardZoom: { ...DEFAULT_SECTION_ZOOMS, deckGallery: zoom } });

  const wall = () => screen.getByRole("list", { name: "Your decks" });

  /**
   * **The gesture writes the gallery's section and only that one.**
   *
   * Driven as a real `wheel` on a tile, which is where a reader's pointer is: the hook attaches a
   * native non-passive listener to the scroller, so a press that reaches the store from here also
   * proves the listener is on an ancestor of the tiles rather than on the tile itself.
   *
   * The other sections are swept out of `ZOOM_SECTIONS` rather than named, so a ninth section
   * added later is covered by this the day it exists. `deck` is the one that matters most and it
   * is in that sweep: it is the editor's cards, its key is one character from this one, and a
   * page that stepped it would resize a wall the reader cannot see.
   */
  it("steps only the deck gallery on a ctrl+wheel over the wall", async () => {
    const before = useAppStore.getState().zoomPulse;

    wrap(<DecksPage />);
    fireEvent.wheel(await tileFor("Burn"), { deltaY: -100, ctrlKey: true });

    const { cardZoom, zoomSection, zoomPulse } = useAppStore.getState();
    expect(cardZoom.deckGallery).toBe(1.1);
    for (const section of ZOOM_SECTIONS.filter((s) => s !== "deckGallery")) {
      expect(cardZoom[section]).toBe(DEFAULT_ZOOM);
    }
    // What the badge draws itself over. A gesture that stepped the right number while naming the
    // wrong section would put the figure in another wall's corner.
    expect(zoomSection).toBe("deckGallery");
    // One wheel, one pulse — read as a delta, because the counter is the session's and this file
    // is not the only thing that has run in it.
    expect(zoomPulse).toBe(before + 1);
  });

  /**
   * **A plain wheel is a scroll and nothing else** — the guard the hook returns on before it
   * measures anything. This wall scrolls for its whole life and zooms for a second of it.
   */
  it("leaves the zoom alone on a wheel with no ctrl held", async () => {
    const before = useAppStore.getState().zoomPulse;

    wrap(<DecksPage />);
    fireEvent.wheel(await tileFor("Burn"), { deltaY: -100 });

    expect(useAppStore.getState().cardZoom.deckGallery).toBe(DEFAULT_ZOOM);
    expect(useAppStore.getState().zoomPulse).toBe(before);
  });

  /**
   * **The folder tree is not part of the wall**, which is the decision the ref records: the
   * listener is on the scroller that holds the tiles, not on the view. A gesture over the rail is
   * therefore the browser's business, and the tree — navigation chrome at a fixed rail width —
   * has nothing to resize.
   *
   * This is the case that pins *where* the listener is. Every other assertion in this block would
   * pass just as well with it attached to the whole page.
   */
  it("ignores a ctrl+wheel over the folder tree", async () => {
    const before = useAppStore.getState().zoomPulse;

    wrap(<DecksPage />);
    await tileFor("Burn");
    fireEvent.wheel(screen.getByRole("navigation", { name: "Folders" }), {
      deltaY: -100,
      ctrlKey: true,
    });

    expect(useAppStore.getState().cardZoom.deckGallery).toBe(DEFAULT_ZOOM);
    expect(useAppStore.getState().zoomPulse).toBe(before);
  });

  /**
   * The wall's geometry is a function of the stored size: the track a tile is drawn in, and the
   * gutter between two of them. 200 × 1.5 is 300, and the gutter at a zoom above 1 is the same
   * multiplication — 16 × 1.5 is 24.
   */
  it("sizes the wall's tracks and gutter from the stored zoom", async () => {
    atZoom(1.5);

    wrap(<DecksPage />);
    await tileFor("Burn");

    expect(wall()).toHaveStyle({
      gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
      gap: "24px",
    });
  });

  /**
   * **The gutter has a floor and the track does not**, which is the one asymmetry on this wall: a
   * gutter is space *between* tiles, and halving it at 0.5× is precisely the zoom a reader chose
   * in order to fit more decks on screen. The tile itself is a picture and shrinks honestly.
   */
  it("shrinks the track below 1x and holds the gutter at its floor", async () => {
    atZoom(0.5);

    wrap(<DecksPage />);
    await tileFor("Burn");

    expect(wall()).toHaveStyle({
      gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))",
      gap: "16px",
    });
  });

  /**
   * The tiles carry the two variables everything drawn on them reads — the marks' scale, and the
   * controls' 85% of it (`CONTROL_SHRINK`). Asserted on the `<li>` rather than on the type inside
   * it because that is where the inheritance starts: a tile that set neither would draw a 14px
   * name under a doubled crop, and jsdom resolves no `calc` off a variable that is not there.
   */
  it("hands both scale variables to a deck tile", async () => {
    atZoom(1.5);

    wrap(<DecksPage />);
    const tile = (await tileFor("Burn")).closest("li");

    expect(tile).toHaveStyle({ "--mark-scale": "1.5", "--control-scale": "1.275" });
  });

  /**
   * And to a folder card, which needs it for a reason a deck tile does not have: its picture is a
   * strip of three crops at a **fixed height**, where a tile's cover is a full-width box on an
   * aspect and follows the grid track for free. A folder card that missed this would be the one
   * thing on the wall that ignored the gesture.
   */
  it("hands both scale variables to a folder card", async () => {
    withFolders();
    atZoom(1.5);

    wrap(<DecksPage />);
    const card = (await screen.findByRole("button", { name: "Commander folder, 2 decks" })).closest(
      "li",
    );

    expect(card).toHaveStyle({ "--mark-scale": "1.5", "--control-scale": "1.275" });
  });

  /**
   * Filed decks are the same wall behind a disclosure, so one size answers for both — a reader
   * who opens `Archived` after settling on a size must not find a second wall at 100%.
   */
  it("draws the archived wall at the same size", async () => {
    atZoom(1.5);

    wrap(<DecksPage />);
    await tileFor("Burn");
    await userEvent.click(screen.getByRole("button", { name: /^Archived/ }));

    expect(screen.getByRole("list", { name: "Archived decks" })).toHaveStyle({
      gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
      gap: "24px",
    });
  });
});

describe("creating folders while the tree is folded", () => {
  it("creates a root folder from the heading when the saved pane is collapsed", async () => {
    withFolders();
    deckFolderPane.mockResolvedValue({ width: 260, collapsed: true });
    const cubes: DeckFolder = { id: 3, parentId: null, name: "Cubes", sortOrder: 1 };
    deckFolderCreate.mockResolvedValue(cubes);

    wrap(<DecksPage />);
    await screen.findByRole("button", { name: "Expand folders" });
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));

    const field = await screen.findByLabelText("New folder name");
    expect(field).toHaveFocus();
    expect(screen.getAllByLabelText("New folder name")).toHaveLength(1);
    expect(
      within(screen.getByRole("navigation", { name: "Folders" })).queryByLabelText(
        "New folder name",
      ),
    ).toBeNull();
    deckFolderList.mockResolvedValue([EDH, LEGENDS, cubes]);
    await userEvent.keyboard("Cubes{Enter}");

    await waitFor(() => expect(deckFolderCreate).toHaveBeenCalledWith(null, "Cubes"));
    expect(await screen.findByRole("heading", { name: "Cubes" })).toBeInTheDocument();
    expect(screen.queryByLabelText("New folder name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand folders" })).toBeInTheDocument();
  });

  it("creates inside the open folder after the reader collapses the tree", async () => {
    withFolders();
    const ideas: DeckFolder = { id: 3, parentId: 1, name: "Ideas", sortOrder: 1 };
    deckFolderCreate.mockResolvedValue(ideas);

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await userEvent.click(screen.getByRole("button", { name: "Collapse folders" }));
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));

    expect(await screen.findByLabelText("New folder name")).toHaveFocus();
    deckFolderList.mockResolvedValue([EDH, LEGENDS, ideas]);
    await userEvent.keyboard("Ideas");
    await userEvent.click(screen.getByRole("button", { name: "Create folder" }));

    expect(deckFolderCreate).toHaveBeenCalledWith(1, "Ideas");
    expect(await screen.findByRole("heading", { name: "Ideas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand folders" })).toBeInTheDocument();
  });

  it("cancels the gallery field on Escape and returns focus without leaving the folder", async () => {
    withFolders();
    deckFolderPane.mockResolvedValue({ width: 260, collapsed: true });

    wrap(<DecksPage />);
    await screen.findByRole("button", { name: "Expand folders" });
    await userEvent.click(screen.getByRole("button", { name: "Commander folder, 2 decks" }));
    const opener = screen.getByRole("button", { name: "New folder" });
    await userEvent.click(opener);
    expect(await screen.findByLabelText("New folder name")).toHaveFocus();
    await userEvent.keyboard("Discarded{Escape}");

    expect(screen.queryByLabelText("New folder name")).not.toBeInTheDocument();
    expect(deckFolderCreate).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Commander" })).toBeInTheDocument();
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("keeps the heading's new folder field in the tree while the tree is expanded", async () => {
    withFolders();

    wrap(<DecksPage />);
    await tileFor("Burn");
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));

    const field = await screen.findByLabelText("New folder name");
    expect(field).toHaveFocus();
    expect(screen.getAllByLabelText("New folder name")).toHaveLength(1);
    expect(
      within(screen.getByRole("navigation", { name: "Folders" })).getByLabelText("New folder name"),
    ).toBe(field);
  });

  it("offers a focused gallery field when a narrow desk automatically rails the tree", async () => {
    // useDeskWidth reads the desk's clientWidth; jsdom otherwise reports an unmeasured zero.
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    try {
      withFolders();
      wrap(<DecksPage />);
      await screen.findByRole("button", { name: "Expand folders" });
      await userEvent.click(screen.getByRole("button", { name: "New folder" }));

      const field = await screen.findByLabelText("New folder name");
      expect(field).toHaveFocus();
      expect(
        within(screen.getByRole("navigation", { name: "Folders" })).queryByLabelText(
          "New folder name",
        ),
      ).toBeNull();
      await userEvent.keyboard("Narrow{Enter}");
      await waitFor(() => expect(deckFolderCreate).toHaveBeenCalledWith(null, "Narrow"));
      expect(setDeckFolderPane).not.toHaveBeenCalled();
    } finally {
      width.mockRestore();
    }
  });
});

/**
 * Issue #1544: the heading's `Folder ▾ → Rename…` renames "at the tree", and a folded or railed
 * tree draws no rows and no fields — so the wall draws the field instead, as it does for a new
 * folder, and Escape closes the field the reader can see rather than an invisible layer.
 */
describe("renaming the open folder while the tree is folded", () => {
  async function renameFromHeading() {
    await userEvent.click(await screen.findByRole("button", { name: "Commander folder, 2 decks" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));
  }

  it("draws the rename field in the wall when the saved pane is collapsed", async () => {
    withFolders();
    deckFolderPane.mockResolvedValue({ width: 260, collapsed: true });

    wrap(<DecksPage />);
    await screen.findByRole("button", { name: "Expand folders" });
    await renameFromHeading();

    const field = await screen.findByLabelText("Rename Commander");
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Commander");
    expect(screen.getAllByLabelText("Rename Commander")).toHaveLength(1);
    expect(
      within(screen.getByRole("navigation", { name: "Folders" })).queryByLabelText(
        "Rename Commander",
      ),
    ).toBeNull();

    await userEvent.keyboard("EDH{Enter}");
    await waitFor(() => expect(deckFolderRename).toHaveBeenCalledWith(1, "EDH"));
    await waitFor(() =>
      expect(screen.queryByLabelText("Rename Commander")).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Expand folders" })).toBeInTheDocument();
    expect(setDeckFolderPane).not.toHaveBeenCalled();
  });

  it("closes the field on the first Escape, hands the caret back, and walks up on the second", async () => {
    withFolders();
    deckFolderPane.mockResolvedValue({ width: 260, collapsed: true });

    wrap(<DecksPage />);
    await screen.findByRole("button", { name: "Expand folders" });
    await renameFromHeading();
    expect(await screen.findByLabelText("Rename Commander")).toHaveFocus();

    await userEvent.keyboard("Discarded{Escape}");
    expect(screen.queryByLabelText("Rename Commander")).not.toBeInTheDocument();
    expect(deckFolderRename).not.toHaveBeenCalled();
    // One press closed one thing: the reader is still standing in the folder.
    expect(screen.getByRole("heading", { name: "Commander" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Folder actions" })).toHaveFocus(),
    );

    await userEvent.keyboard("{Escape}");
    expect(await screen.findByRole("heading", { name: "All decks" })).toBeInTheDocument();
  });

  it("draws the field in the wall when a narrow desk rails the tree", async () => {
    // useDeskWidth reads the desk's clientWidth; jsdom otherwise reports an unmeasured zero.
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    try {
      withFolders();
      wrap(<DecksPage />);
      await screen.findByRole("button", { name: "Expand folders" });
      await renameFromHeading();

      const field = await screen.findByLabelText("Rename Commander");
      expect(field).toHaveFocus();
      expect(screen.getAllByLabelText("Rename Commander")).toHaveLength(1);
    } finally {
      width.mockRestore();
    }
  });

  it("keeps the rename in the tree while the tree is expanded", async () => {
    withFolders();

    wrap(<DecksPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Commander, 2 decks" }));
    await openFolderMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));

    const field = await screen.findByLabelText("Rename Commander");
    expect(screen.getAllByLabelText("Rename Commander")).toHaveLength(1);
    expect(
      within(screen.getByRole("navigation", { name: "Folders" })).getByLabelText(
        "Rename Commander",
      ),
    ).toBe(field);
  });
});

/**
 * **The page's half of the folder tree's width**: the stored answers reaching the sidebar, the
 * two gestures reaching the command, and the cap coming off a measurement of the desk row rather
 * than out of a constant.
 *
 * What is deliberately *not* here: the splitter's arithmetic (`components/ResizeHandle.test.tsx`),
 * what the tree draws at a width and what it drops in the rail (`FolderTree.test.tsx`), and the
 * hook's debounce, its optimism and its refusals (`useFolderPane.test.ts`). Each of those has a
 * file that can drive it directly, and repeating one here would be a second copy of an answer
 * rather than a check that the three are joined up.
 */
describe("the folder tree's width", () => {
  /**
   * The window's *layout* width, which is what `useDeskWidth` reads and what jsdom answers `0` to
   * until a test says otherwise.
   *
   * **`document.documentElement.clientWidth` and never `window.innerWidth`**, which is the hook's
   * own rule: `innerWidth` counts the classic scrollbar and the layout does not. An own property
   * over jsdom's prototype getter is the one way to give a box a width with no layout engine —
   * `useDeskWidth.test.ts`'s helper, spelled again because a suite that measures a page has to
   * arrange the same fiction.
   */
  function layoutWidth(px: number): void {
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: px,
      configurable: true,
    });
  }

  afterEach(() => {
    // Put the environment back to answering `0`, which is what every other case in this file
    // assumes — an unmeasured row is read as roomy, and a leaked width would cap a tree in a
    // case that has never heard of one.
    delete (document.documentElement as unknown as { clientWidth?: number }).clientWidth;
  });

  const tree = () => screen.getByRole("navigation", { name: "Folders" });
  const handle = () => screen.getByRole("separator", { name: "Resize folders" });
  const chevron = () => screen.getByRole("button", { name: /^(Expand|Collapse) folders$/ });

  /** One pointer event with a real `clientX` on it — jsdom ships no `PointerEvent`, so Testing
   *  Library's pointer helpers fall back to a plain `Event` and the coordinate never arrives. */
  function pointer(type: string, clientX: number) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(handle(), event);
  }

  /** A whole drag on the tree's right edge. Docked left, so rightward is wider. */
  function dragEdge(from: number, to: number) {
    pointer("pointerdown", from);
    pointer("pointermove", to);
    pointer("pointerup", to);
  }

  it("opens the tree at the width the reader last dragged it to", async () => {
    deckFolderPane.mockResolvedValue({ width: 300, collapsed: false });

    wrap(<DecksPage />);
    await tileFor("Burn");

    await waitFor(() => expect(tree()).toHaveStyle({ width: "300px" }));
    expect(handle()).toHaveAttribute("aria-valuenow", "300");
  });

  /**
   * **The cap is measured, not chosen**, and this is the whole of that wiring: `useDeskWidth`
   * reads the layout width, halves it, and the number comes out the far end as the splitter's
   * `aria-valuemax` — which is also where End lands. 500 is written as a literal because half of
   * 1000 is 500; an assertion deriving it from the same expression the page uses would pass for
   * whatever that expression became.
   */
  it("caps the drag at half the window and lets End go to exactly that", async () => {
    layoutWidth(1000);

    wrap(<DecksPage />);
    await tileFor("Burn");

    await waitFor(() => expect(handle()).toHaveAttribute("aria-valuemax", "500"));

    handle().focus();
    await userEvent.keyboard("{End}");

    await waitFor(() => expect(tree()).toHaveStyle({ width: "500px" }));
  });

  /**
   * The reader's own width, written once the drag has stopped moving.
   *
   * **The command carries both facts**, because the row holds both: a width write that dropped
   * the fold would be a drag putting a folded tree back open on the next launch.
   */
  it("remembers a dragged width, with the fold beside it", async () => {
    wrap(<DecksPage />);
    await tileFor("Burn");
    await waitFor(() => expect(deckFolderPane).toHaveBeenCalled());

    // 208 + (400 − 300) = 308.
    dragEdge(300, 400);

    await waitFor(() => expect(tree()).toHaveStyle({ width: "308px" }));
    await waitFor(() => expect(setDeckFolderPane).toHaveBeenCalledWith(308, false));
  });

  /** And a fold is remembered with the *width* beside it, which is the same row read the other
   *  way round: a reader who widens the tree and then rails it must come back to both. */
  it("remembers a fold, with the dragged width beside it", async () => {
    deckFolderPane.mockResolvedValue({ width: 260, collapsed: false });

    wrap(<DecksPage />);
    await tileFor("Burn");
    await waitFor(() => expect(tree()).toHaveStyle({ width: "260px" }));

    await userEvent.click(chevron());

    await waitFor(() => expect(setDeckFolderPane).toHaveBeenCalledWith(260, true));
  });

  /**
   * **The page opens on the rail when that is where the reader left it**, and the rail is the
   * folder rows being *gone* rather than hidden — so the gallery beside it is the only wall on
   * screen. The wall itself is untouched by any of this.
   */
  it("opens folded when that is how the reader left it", async () => {
    withFolders();
    deckFolderPane.mockResolvedValue({ width: 260, collapsed: true });

    wrap(<DecksPage />);
    await tileFor("Burn");

    await waitFor(() => expect(chevron()).toHaveAccessibleName("Expand folders"));
    expect(within(tree()).queryByRole("button", { name: /^Commander, / })).toBeNull();
    expect(tree().style.width).toBe("");
    // The wall is drawn exactly as it is with the tree open — the rail gives width back, it does
    // not narrow what the reader is looking at.
    expect(screen.getByRole("list", { name: "Your decks" })).toBeInTheDocument();
  });
});
