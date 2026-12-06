import { create } from "zustand";
import {
  DEFAULT_SECTION_ZOOMS,
  isZoomSection,
  snapZoom,
  stepZoom,
  type ZoomSection,
} from "./cardZoom";
import type { Finish } from "./finish";
import { applySelect, EMPTY_SELECTION, type Selection, type SelectModifiers } from "./multiSelect";
import type { SortSpec } from "./sort";
import {
  INITIAL_EXPORT_PREFS,
  INITIAL_IMPORT_DEFAULTS,
  type ExportPrefs,
  type ImportDefaults,
} from "@/features/transfer/prefs";
import type { TransferSurface } from "@/features/transfer/fields";
import type { SweepScope } from "@/features/wishlist/wholeWishlistQuery";
import type {
  DeckFinish,
  DeckVariant,
  PriceMoverWindow,
  ScannerTrayChoice,
  SearchHandoff,
  SearchSortKey,
} from "./ipc";
import type { MarketplaceId } from "./marketplace";

/**
 * The twelve top-level destinations, eleven of them in the desktop app's sidebar.
 *
 * **`home` is first, and first is the whole of what makes it home.** It is the page the app opens
 * on — {@link AppState.activeView} starts here and `useStartView` is what may move it — and the
 * rail draws it at the top in reading order, above the two ways into the corpus.
 *
 * **`shared` is the one the rail does not always draw.** It is somebody else's collection, opened
 * from a link, and a reader who never opens one never sees the row — `AppShell` filters `NAV` on
 * {@link AppState.openedShares}, so `nav.ts` stays the whole set and `nav.test.ts` goes on
 * asserting it literally.
 *
 * **Two of the eleven have no chord and the reasons are different**, which is the thing to carry
 * away rather than the count: `shared` because its row is conditional, `draft` (Draft & Packs,
 * 2026-10-29) because the run of digits is nine long and every digit was already in a reader's
 * fingers — a row inserted before Settings would have renumbered it. `lib/shortcuts.ts`'s
 * `switchView` argues both.
 *
 * **`life` (the Life tracker, 2026-11-20) is the light app's alone** — `lib/edition.ts`'s
 * `LIGHT_ONLY_VIEWS` keeps it out of the full edition, whose `views: null` would otherwise mean
 * every member here — and it has no chord, for `draft`'s reason.
 */
export type ViewId =
  | "home"
  | "search"
  | "collection"
  | "wishlist"
  | "decks"
  | "shared"
  | "scanner"
  | "trade"
  | "life"
  | "playtesting"
  | "draft"
  | "settings";

/**
 * A set of picked cards **and the surface it belongs to** — `lib/multiSelect.ts`'s
 * {@link Selection} with the one field that module deliberately has no opinion about.
 *
 * The scope is a plain string rather than a union, and that is the point rather than laziness: a
 * deck's is `deck:${id}` and a tag wall's is `tags:${tag}`, so the set of legal values is open by
 * construction. What a union would buy — an exhaustive switch — nothing here wants; what it would
 * cost is every new surface editing this file to say it exists.
 */
export interface CardSelection extends Selection {
  scope: string;
}

/**
 * The deck row the open card was opened *from* — which is the whole of what the card pane
 * needs to offer "Use this printing", and nothing more.
 *
 * A slot, addressed the way every deck write addresses one: the deck, the category, and the
 * printing that is in it. Not a `deck_cards.id`, for `useDeck`'s reason — a stale row id is
 * the difference between rewriting the slot the reader is looking at and rewriting one
 * somebody else already refilled.
 */
export interface PaneDeckContext {
  /** `decks.id` is an INTEGER primary key, so this is a number all the way to the command. */
  deckId: number;
  /**
   * The `deck_categories.id` the row is filed under — what the swap is addressed by.
   *
   * **Paired with {@link categoryName} on purpose, and the pair is not redundant.** Schema v8
   * made a category a row the user names, so the word is no longer derivable from the id by a
   * lookup table the way `ZONE_LABEL` was: it lives in the deck's own `categories` list, and
   * the pane is a *sibling* of the deck editor with nothing between them but this store. The
   * pane spells the name out twice — the fold announcement and the accessible name of every
   * "Use this printing" — so the alternative is the pane holding a copy of the deck's category
   * list to translate one id with. The writer already has both in hand (the editor draws the
   * column), so it hands both over.
   */
  categoryId: number;
  /** The category's name as the deck's own column heading reads it — see {@link categoryId}. */
  categoryName: string;
  /** The printing the deck holds in that slot — the swap's `from`, and normally the card the
   *  pane is showing. */
  cardId: string;
  /**
   * **Which of the deck's two lists the row is in — the fourth part of the slot.**
   *
   * Schema v8 made a deck two lists and put `variant` in `DECK_CARD_GRAIN`, so a context naming
   * only the deck, the category and the printing names three quarters of a row. It was that for
   * one task, and the cost was measurable rather than theoretical: `useSwapFromPane` defaults to
   * `live`, so a pane opened from a **Theory** row either had its swap refused (no row matched)
   * or — where the same printing sits in the same category of *both* lists — **rewrote the live
   * row while the reader was looking at the theory one**, silently and with the right-looking
   * answer.
   *
   * Written by whichever surface opened the card, because that surface is the one that knows
   * which list it is drawing; read at `AllPrintingsDialog`'s `useSwapFromPane` call, which is the
   * only place the swap is pressed (it was the docked pane's until 2026-09-03).
   */
  variant: DeckVariant;
  /**
   * **Which object the row plays — the fifth part of the slot** (schema v18).
   *
   * `variant`'s story one column over, and the same lesson: a context naming only the deck, the
   * category, the printing and the list names four fifths of a row, because a pile can hold the
   * regular copy and the foil as two rows. Without it the pane's swap would address whichever
   * one the grain's `coalesce` matched first — the regular copy — so a reader who opened the
   * foil row and picked a new printing would watch their plain copy change instead.
   *
   * It is also what the pane's own foil button writes against, and what makes it able to open
   * showing the copy the deck actually plays.
   */
  finish: DeckFinish;
}

/**
 * The collection row the open card is being **edited** as, or nothing — issue #564.
 *
 * **The collection's modal is read-only until the reader asks otherwise, and this field is the
 * asking.** A deck row reaches the modal already writable because the reader pressed a card in a
 * deck they are building; a collection tile is pressed to *look*, and a foil toggle or a printing
 * row that rewrote the copy on that press would change what the reader owns while they were only
 * reading about it. So the modal opens the way it always has — `View as foil`, printings that
 * browse — and `Edit` in its action row writes this field, which turns both into writes against
 * one row.
 *
 * **A row id, where {@link PaneDeckContext} is a grain, and the difference is the table's.** A
 * deck write is addressed by its slot because the editor rewrites slots under the pane; a
 * collection write is addressed by `collection_entries.id` — `collection_update` and
 * `collection_set_printing` both take one — and a write that folds answers the id that survived,
 * which {@link AppState.editCopy} is handed.
 */
export interface PaneCopy {
  entryId: number;
}

/**
 * The folding developer panels on the Scanner view. `match` is never folded.
 *
 * A closed union rather than {@link CardSelection}'s open string, and for the opposite reason:
 * the set of panels is a fact about one screen that nothing outside this feature adds to, so
 * an exhaustive record is exactly what is wanted — a new panel is a compile error at the
 * initial state below until somebody says what it starts as. One panel is left since the old
 * scanner and its panels went (2026-10-24).
 */
export type ScannerPanelId = "budget";

/** How the search results are laid out. */
export type SearchView = "table" | "grid";

/**
 * Is this one of the two layouts? The narrowing the `list_view` row needs on the way in.
 *
 * The backend refuses anything else at the *write* end, so a row can only be holding a third word
 * if a newer build wrote it or somebody edited the table — which is exactly the case this exists
 * for, and it is answered by keeping the default rather than by failing.
 */
export function isSearchView(value: string): value is SearchView {
  return value === "table" || value === "grid";
}

/**
 * The three lists that keep a layout of their own — and the keys the `list_view` `app_meta` row is
 * written under.
 *
 * **Deliberately not {@link ViewId}, which is longer, and not {@link ZoomSection}, which is
 * shorter.** Decks and Settings draw no wall of cards to lay out, and the printings modal is a
 * wall that draws no layout toggle — so this is its own list rather than either of theirs, the
 * same argument `ZOOM_SECTIONS` makes about not being derived from `ViewId`. `FilterBar`'s
 * `layoutFor` prop is this union by hand for the reason written there.
 */
export const LIST_SECTIONS = ["search", "collection", "wishlist"] as const;

/** One of the three lists a layout is remembered for — {@link LIST_SECTIONS}. */
export type ListSection = (typeof LIST_SECTIONS)[number];

/**
 * Is this a list this build lays out? The other half of the narrowing {@link isSearchView} starts
 * — the backend stores whatever section name it is handed, deliberately, because *which* lists
 * exist is this side's vocabulary.
 */
export function isListSection(value: string): value is ListSection {
  return (LIST_SECTIONS as readonly string[]).includes(value);
}

/**
 * Which store field each section's layout lives in.
 *
 * The three fields stay three fields rather than becoming one map, because every reader of them is
 * a component selecting exactly one — `useAppStore((s) => s.collectionView)` re-renders on that
 * string alone, where a map would re-render all three pages' subscribers on any press. This record
 * is the one place that needs them addressed by name, which is the seam between the store's shape
 * and the row's.
 */
export const LIST_VIEW_FIELD = {
  search: "searchView",
  collection: "collectionView",
  wishlist: "wishlistView",
} as const satisfies Record<ListSection, string>;

/**
 * What one surface's export dialog opens holding. **Declared in `@/features/transfer/prefs`**, with
 * the opening values both faces share, and re-exported here so no caller of this file changed.
 */
export type { ExportPrefs } from "@/features/transfer/prefs";

interface AppState {
  /** Where the reader is. Starts at `"home"`, which is the page this app opens on — see the
   *  initial state, and {@link AppState.hydrateStartView} for how a reader's own choice replaces
   *  it. Not to be confused with the *stored* start view, which is `useStartView`'s `app_meta`
   *  row: that is where the app **starts**, this is where the reader **is**. */
  activeView: ViewId;
  setActiveView: (view: ViewId) => void;
  /**
   * How many times a reader has asked for a view — **that a press happened**, as distinct from
   * where it landed.
   *
   * {@link AppState.zoomPulse}'s shape and its reason, for {@link AppState.hydrateStartView}'s
   * guard. A value-watcher on `activeView` would be wrong in both directions here: a launch read
   * answering `"home"` moves nothing and would look like no press at all, and a reader who pressed
   * Home during the read moved nothing either — two states a counter tells apart and a comparison
   * cannot.
   *
   * Bumped by {@link AppState.setActiveView} alone, which is the only writer of `activeView` in
   * this file. A `setState` from a test or a story therefore leaves it at zero, which is what
   * makes a seeded view still hydratable.
   */
  viewPulse: number;
  /**
   * Land the app on the reader's stored start view — **once, at launch**, from
   * `useStartViewHydration`.
   *
   * **A press already made wins**, which is what `viewPulse !== 0` buys — {@link
   * hydrateCardZoom}'s guard verbatim. The read is a round trip and on a launch that is also a
   * first sync it queues behind one, so a reader who has already reached for the rail would
   * otherwise be yanked off the page they asked for and onto last session's, a beat later, with
   * nothing on screen explaining it.
   *
   * **It goes through this action rather than through `setActiveView`, and that is the whole
   * reason it exists** — a seed is a value arriving, not a reader navigating, so it must not bump
   * the pulse (a seed that counted as a press would make the guard true against itself under
   * StrictMode's double mount) and it must not park or hand back an open deck. There is no deck to
   * park at launch, and `setActiveView`'s two Decks clauses reading a store nobody has touched
   * would be arithmetic over an empty room.
   *
   * The word is narrowed before it gets here: `useStartView` owns the vocabulary check, because
   * which pages exist is a fact about this app's router rather than about the row Rust stored.
   */
  hydrateStartView: (view: ViewId) => void;
  /**
   * The shared collections this reader has opened, **most recent first**, as their links.
   *
   * Three things it is, and each answers a question the shared view would otherwise have to ask
   * somewhere worse:
   *
   * * **It is what makes the rail row appear** (spec decision 6). Empty is a reader who has never
   *   opened a share, and they pay no rail slot for a feature they do not use.
   * * **Its head is the binder on screen.** One field rather than a list plus a "current" — two
   *   fields would be free to disagree about a link that had been forgotten, and the head of a
   *   most-recent-first list is a definition rather than a second piece of state.
   * * **In memory, like every other field here, and deliberately not one `app_meta` row.** A link
   *   is a capability over somebody else's data: writing the set of them down is a decision about
   *   what this app remembers of other people's collections, and spec §8 asks for no such thing.
   *   The snapshots behind them are session-lived too — TanStack's cache — so a persisted list
   *   would come back on the next launch as a row of links that all have to be refetched anyway.
   */
  openedShares: string[];
  /**
   * Remember a link and make it the binder on screen. Idempotent: opening one already in the
   * list moves it to the head rather than adding it twice.
   *
   * **It does not change {@link AppState.activeView}**, which is the caller's press to make: the
   * dialog is opened from the shared view itself as well as from outside it, and a store action
   * that navigated would make the first case a no-op that looks like one.
   */
  openShare: (url: string) => void;
  /**
   * Forget one — the reader is done with that binder.
   *
   * Forgetting the last one leaves the rail row drawn for as long as the reader is standing on
   * the view (`AppShell`'s filter), so nothing vanishes from under them; it is gone the next time
   * they go somewhere else.
   */
  closeShare: (url: string) => void;
  /**
   * Whether the keyboard map is showing.
   *
   * **Here because its two halves are in different components.** `F1` is bound in `AppShell`'s
   * one `keydown` effect — the shortcut is live wherever the caret is, so it cannot belong to
   * the thing it opens — while the panel it opens is drawn by `TitleBar`, which is the shell's
   * child rather than the effect's. A `useState` in either is unreachable from the other, and
   * lifting it to the one component they share is this store with a prop drilled through the
   * caption row: `AppShell` has no other reason to hold the flag, and would be passing it
   * straight back down.
   *
   * **In memory only, like every other field here**, and it opens `false` on every launch for a
   * sharper reason than most of them: a panel that answers "what can I press *here*" is asked
   * and then dismissed, so a window that came back with it up would be remembering an answer
   * rather than a preference.
   */
  keyMapOpen: boolean;
  setKeyMapOpen: (open: boolean) => void;
  /**
   * Which of the Scanner's developer panels are open. **In the store, not in the view**, so a
   * reader who folded the pipeline out of the way and jumped to Settings finds it still folded
   * on the way back — the same reason `openDeckId` is parked here. Session state: no `app_meta`
   * row and no persist middleware, exactly as `keyMapOpen` above.
   */
  scannerFolds: Record<ScannerPanelId, boolean>;
  setScannerFold: (id: ScannerPanelId, open: boolean) => void;
  /**
   * Whether the deck gallery is showing **every deck at once, with no folders** — its `View all`
   * toggle (issue #750) — rather than one drawer of the folder tree.
   *
   * **In the store, not in the view, and `scannerFolds`' reason is the whole of it.** `App.tsx`
   * swaps `DecksPage` out for the editor, so a `useState` there is gone the moment a reader opens
   * a deck — and the flat wall they opened it *from* would be a folder again on the way back. The
   * open drawer can stay the page's own because it is re-derived on return (the deck's own
   * folder); a flat wall has nothing to be re-derived from.
   *
   * Session state like everything here: no `app_meta` row and no persist middleware, so every
   * launch opens on the folders.
   */
  deckWallFlat: boolean;
  setDeckWallFlat: (flat: boolean) => void;
  searchView: SearchView;
  setSearchView: (view: SearchView) => void;
  /** How the collection is laid out. Separate from `searchView` on purpose — the search is
   *  for looking at cards, the collection is usually for counting them. */
  collectionView: SearchView;
  setCollectionView: (view: SearchView) => void;
  /** How the wishlist is laid out. Its own field beside the other two, not a third reader of
   *  either — the three lists are looked at for three different reasons, and a reader who put
   *  their collection in a table was not saying anything about their shopping list. */
  wishlistView: SearchView;
  setWishlistView: (view: SearchView) => void;
  /**
   * Bumped by each of the three setters above — **that a layout was chosen**, as distinct from what
   * it was chosen to be.
   *
   * {@link AppState.zoomPulse}'s shape and for a sharpened version of its reason. A value-watcher
   * would be wrong in both directions here: it would write back all three layouts that
   * {@link hydrateListViews} had just seeded, which is three round trips at launch to tell the
   * database what it said a moment earlier, and it would miss the press that lands a list on the
   * layout it was already showing. A press is the thing worth remembering, so the press is what is
   * counted.
   */
  listViewPulse: number;
  /** Which list the last press was on, so the write knows which section to store. `null` before
   *  the first one. */
  listViewSection: ListSection | null;
  /**
   * Seed the three layouts from the stored `list_view` row — **once, at launch**, from
   * `useListViewPersistence`.
   *
   * A section the row says nothing about, names a list this build does not draw, or holds a word
   * that is not a layout keeps the default it was built with: the row is the reader's memory, not
   * an authority, and every one of those is a state a hand-edit or another build can leave behind.
   *
   * **A press already made wins**, which is what `listViewPulse !== 0` buys — {@link
   * hydrateCardZoom}'s guard verbatim. The read is a round trip, so a reader who presses the
   * toggle inside it would otherwise watch last session's layout overwrite theirs a moment later.
   * Whole-store rather than per-section because that is what the pulse can answer, and inside a
   * sub-second window the reader has by definition reached only one list.
   */
  hydrateListViews: (stored: Readonly<Record<string, string>>) => void;
  /**
   * How large the card tiles are drawn, as a multiplier on whatever size a surface calls its
   * own — one of `ZOOM_STEPS` per section, all starting at `DEFAULT_ZOOM`.
   *
   * **One number per card section rather than one for the app**, which is the reverse of what this
   * comment used to argue, and the reversal was paid for on screen. The deck editor puts its
   * docked card search column *beside* the deck, so a reader zooming the column to read the art in
   * a search result was resizing the deck at the same time — and those are two different questions
   * ("how big are the cards I am browsing" against "how big is my deck laid out") that a single
   * number can only ever answer together. The old argument — that a zoom is a posture about
   * reading cards rather than a per-list setting — is still true *within* a section, which is why
   * the sections are the four walls of cards and not the five views: Stacks and Grid share `deck`,
   * because they are one pile drawn two ways.
   *
   * **Restored at launch since issue #175**, which reverses the second half of what this comment
   * used to say. The store is still UI state and still reaches nothing itself: the value lives in
   * one `app_meta` row, and `useCardZoomPersistence` — mounted once, in `AppShell` — is the only
   * thing that reads or writes it. `cardZoom` is built out of `DEFAULT_SECTION_ZOOMS` and seeded
   * a round trip later through {@link hydrateCardZoom}, so every wall is drawable from the first
   * frame whatever storage eventually says.
   */
  cardZoom: Record<ZoomSection, number>;
  /**
   * A counter that ticks on **every** zoom gesture, including the ones that change nothing.
   *
   * The zoom badge is a HUD: it appears on a gesture and fades a moment later, so something has
   * to tell it "that was a gesture" — and `cardZoom` cannot, because at either end of the ladder
   * a reader who keeps scrolling produces a stream of gestures that all leave it identical.
   * Keyed off the value, the badge would fade out under their fingers at exactly the moment they
   * are asking for more, which reads as the app having stopped listening rather than as the
   * ladder having ended. So: the pulse is the *event*, `cardZoom` is the *value*, and the timer
   * watches the pulse.
   *
   * A monotonic counter rather than a timestamp or a boolean, because both of those have a
   * degenerate repeat — `Date.now()` twice inside one frame is one value, and a flag that is
   * already `true` is not a change anything re-renders on.
   *
   * **Still a single counter, and not one per section**, even though the zooms split. It is the
   * badge's clock, and there is exactly one badge: a reader makes one gesture at a time, so a map
   * of pulses would be four timers of which three are always idle, and the badge would still have
   * to pick one to obey. {@link zoomSection} is what carries the *which* — the pulse says a
   * gesture happened, that says where.
   */
  zoomPulse: number;
  /**
   * Which section the last gesture landed in, or `null` before any gesture in this session.
   *
   * The badge draws itself over the top-right corner of the section that was zoomed rather than
   * at a fixed spot in the window, so it needs a name for that section: this is how it knows both
   * which box to measure (`zoomSectionElement`) and which of the four `cardZoom` numbers to print.
   * `null` is the honest starting value — nothing has been zoomed, so there is nothing to draw and
   * nowhere to draw it.
   */
  zoomSection: ZoomSection | null;
  /**
   * Step one section's tiles one stop bigger (`1`) or smaller (`-1`), and pulse either way.
   *
   * The section comes first because it is the subject: this is "zoom *the deck*, in", not "zoom
   * in, on the deck". It is required rather than defaulted — a surface that has not decided which
   * section it is must not silently share another surface's number, which is the defect this
   * whole shape exists to fix.
   *
   * An action rather than a `setCardZoom`, because the ladder is the point: a setter would let a
   * caller write 1.37, and the exactness `stepZoom` buys — ten values, `=== 1` meaning something
   * — survives only as long as this is the one door. It is also the only writer of `zoomPulse`
   * and `zoomSection`, which is what keeps "every gesture pulses, and the badge knows where"
   * true by construction instead of by every call site remembering to say so.
   */
  zoomCards: (section: ZoomSection, direction: 1 | -1) => void;
  /**
   * Seed the sections from what the database remembered, once, at launch.
   *
   * The **second** door onto `cardZoom`, and it holds the same guarantee the first one does:
   * every value goes through `snapZoom`, so the store still only ever holds one of the sixteen exact
   * stops and `zoom === 1` stays a question worth asking. What arrives is `Record<string, number>`
   * rather than a typed map, because it is a JSON object written by some build of this app — a
   * key that is not a section this build draws (`isZoomSection` says no) is dropped rather than
   * trusted, and a section the row says nothing about keeps the default it was built with.
   *
   * **It does not pulse, and that is the point of it being separate from {@link zoomCards}.** The
   * badge is a HUD about a gesture; a value arriving from storage is not one, and pulsing here
   * would greet every launch with a percentage floating in the corner of a wall nobody touched.
   *
   * **A gesture already made wins**, which is what `zoomPulse !== 0` buys. The read is a round
   * trip, so a reader who spins the wheel inside it would otherwise have their new size
   * overwritten by last session's a moment later — a wall visibly snapping back under their hand,
   * with nothing on screen explaining it. Whole-store rather than per-section because that is what
   * the pulse can answer, and the case is a sub-second window in which the reader has, by
   * definition, only reached one wall: dropping the whole seed there costs at most the other six
   * their memory for one session, and no reader can tell that from having zoomed them back.
   */
  hydrateCardZoom: (stored: Readonly<Record<string, number>>) => void;
  /** The printing the detail pane is showing, or `null` when it is closed. */
  selectedCardId: string | null;
  setSelectedCardId: (id: string | null) => void;
  /**
   * The cards a reader has picked with Ctrl and Shift, and **which surface they picked them on**.
   *
   * `null` is nothing picked anywhere. The keys are opaque strings whose meaning belongs to the
   * scope: the deck editor's are slots (`dnd.ts`'s `deckCardSlot`) and a wall's are printing ids.
   * `lib/multiSelect.ts` is the arithmetic; this is only where the answer is kept.
   *
   * ## Why one selection app-wide, scoped, rather than one per surface
   *
   * A per-surface map would let a reader leave four cards picked in the collection, walk to a
   * deck, pick three there, and come back to a wall still holding a set they had forgotten —
   * which is the state every stray multi-drag comes out of. One slice with a `scope` makes
   * leaving a surface *discard* the set structurally: any write naming a different scope replaces
   * the whole object, so no component has to remember to clear it on the way out. The scope
   * strings are the surface's own (`deck:12`, `search`, `collection`, `wishlist`, `tags`,
   * `deck-panel:12`), and a deck id is in there because two decks are two surfaces.
   *
   * ## Why the store rather than component state
   *
   * Three unrelated components read one selection: the drag registration in `cardControl.tsx`
   * (which is a ref callback, not a render), the editor's Delete handler, and the menu builders.
   * The nearest common ancestor of those three is `App`.
   */
  cardSelection: CardSelection | null;
  /**
   * Pick a card — the one write, and the only way the set changes.
   *
   * `order` is the surface's keys in the order the reader sees them, read for Shift ranges and
   * for nothing else. A write whose `scope` differs from what is held throws the old set away
   * before applying, which is what makes the scoping above structural.
   */
  pickCard: (scope: string, key: string, order: readonly string[], mods: SelectModifiers) => void;
  /**
   * Replace a scope's set outright — what pruning calls, and what a surface calls to clear.
   *
   * Separate from {@link pickCard} because it is not a *press*: no modifier decides anything, so
   * routing it through the algebra would mean inventing a chord for "the query answered and two
   * of these rows are gone".
   */
  setCardSelection: (selection: CardSelection | null) => void;
  /**
   * The deck row the open card came from, or `null` — which is every card opened from
   * anywhere else, and every card at all when no pane is open.
   *
   * It is here rather than in the pane because it is written by one view (the deck editor's
   * category columns) and read by another (the card pane docked beside them), and the two are
   * siblings under `App` with nothing between them but this store.
   */
  paneDeckContext: PaneDeckContext | null;
  /**
   * Open a card **as a deck row** — the one write that sets a context, and the only way to
   * set one.
   *
   * One action rather than a pair of setters, and that is the whole design: `setSelectedCardId`
   * clears the context (see there), so "every other way of opening a card leaves no context"
   * is structural rather than a rule six call sites have to remember. Two writers use this —
   * a click on a card in a category column, and a swap that succeeded, which re-anchors the
   * pane onto the printing the deck now holds in the same slot.
   */
  openCardFromDeck: (context: PaneDeckContext) => void;
  /**
   * Whether the open card was pressed in the deck editor's **docked search column**, rather
   * than anywhere else in the app.
   *
   * It exists for one reason and it is a layout one (issue #183): the editor draws the card
   * pane as an overlay now, and *which side* it is drawn on is decided by where the reader was
   * looking when they opened it. A card pressed in the search column draws over the **deck**,
   * attached to that column's left edge, so the search they are working through is not covered
   * by the answer to it; a card pressed anywhere else draws over the **search column**, so the
   * deck is not covered by a card the deck is about.
   *
   * **The complement is not {@link paneDeckContext}, and the difference is the whole reason
   * this is a field of its own.** That one means *this card is a row of the open deck*, which
   * is narrower: the validation panel's card names are deck cards opened through
   * {@link setSelectedCardId}, so a side read off the context would draw the pane over the very
   * piles the sentence beside it is complaining about. Here every opener that is not the search
   * column reads as the deck side, including ones nobody has written yet.
   */
  paneFromDeckSearch: boolean;
  /**
   * Open a card **from the deck editor's search column** — the one write that sets
   * {@link paneFromDeckSearch}, and the only way to set it.
   *
   * One action rather than a setter beside `setSelectedCardId`, which is
   * {@link openCardFromDeck}'s design read a second time: every other way of opening a card
   * clears this flag in the same `set`, so "the search column is the only surface that means
   * it" is structural rather than a rule six call sites have to remember. The two openers
   * exclude each other — this clears the deck context and that one clears this — so the pane can
   * never be told it came from both sides at once.
   *
   * **The finish is optional and travels with the press** (2026-08-26). The panel's Collection tab
   * draws one tile per printing *and* finish — a foil and a played nonfoil are two objects at two
   * prices sharing only a set and a number — so a press there is about one of them and the pane
   * has to be told which, exactly as {@link openCardAsFinish} tells it for the collection page's
   * own wall. **Widened rather than joined by a fifth opener**, so {@link paneFinish} keeps the
   * invariant every field here has: every opener writes it in its own `set`, and "the pane came
   * from this surface, as this finish" stays a fact about one write rather than an agreement
   * between call sites. Omitted, it means what it has always meant — no surface named a finish —
   * which is the `All cards` tab.
   *
   * **It can no longer be handed to `CardGrid`'s `onSelect` as a bare reference, and the compiler
   * says so.** That slot calls `(cardId, card)`, so a bare reference would land a whole card
   * object in `finish`; both tabs pass an arrow that names what they mean instead.
   */
  openCardFromDeckSearch: (cardId: string, finish?: Finish | null) => void;
  /**
   * The finish the pane was opened **as**, or `null` when no surface named one.
   *
   * The collection's wall draws one tile per printing *and finish* — a foil and a played nonfoil
   * are two objects at two prices that share only a set and a number — so a press there is about
   * one of them and the pane has to be told which. It seeds the foil view: there is no foil
   * photograph to fetch, and what the view turns on is `FoilOverlay`, this app's own sheen.
   *
   * **`Finish | null`, not `DeckFinish`.** A tile can name `nonfoil`, and `null` has to go on
   * meaning "no surface named a finish" — `DeckFinish` folds those two together, which is right
   * for a deck row (where null means the reader has not said) and wrong here.
   */
  paneFinish: Finish | null;
  /**
   * Open a card **as one of its finishes** — the collection wall's opener, and the only write
   * that sets {@link paneFinish}.
   *
   * One action rather than a setter beside `setSelectedCardId`, which is {@link openCardFromDeck}'s
   * design read a third time: every other opener clears this in the same `set`, so "the finish
   * came from a tile that names one" is structural rather than a rule six call sites remember.
   */
  openCardAsFinish: (cardId: string, finish: Finish | null) => void;
  /**
   * Show another printing of the card the pane is already on — navigation *inside* the pane,
   * from a click on a printings row.
   *
   * The third way a card id lands in the pane, and the narrowest: `setSelectedCardId` means
   * "opened from somewhere that is not a deck row" and clears the context;
   * `openCardFromDeck` means "opened as a deck row" and sets it. This means neither — the
   * reader is browsing printings of whatever is open, so the context (and with it the pane's
   * "Use this printing" offers) must survive the click. The finish the pane was opened as
   * survives it for the same reason — the foil view is the reader's, and a seed carried onto a
   * printing with no shiny finish draws nothing, because `CardModalArt`'s `switchableFinishes`
   * offers no finish buttons there and `soleFinish` marks no plain-only printing.
   */
  viewPrinting: (cardId: string) => void;
  /**
   * The collection row the modal is editing, or `null` — see {@link PaneCopy}, where the reason
   * this is a field at all is written out.
   *
   * **Cleared by every opener**, {@link paneDeckContext}'s rule read a second time and for a
   * sharper version of its reason: a stale deck context offers a write the reader can see is
   * about another row, while a stale copy would silently turn the *next* card's foil toggle into
   * a write against this one. `viewPrinting` clears it too, unlike the deck context — browsing to
   * another printing is looking at a printing the row does not hold.
   */
  paneCopy: PaneCopy | null;
  /**
   * Edit a collection row — the modal's `Edit` press, **and** the re-anchor after every write it
   * makes, which is {@link openCardFromDeck}'s design for the collection: one action both starts
   * the edit and follows the copy onto the printing it now names, the finish it now is and the id
   * that survived a fold, so the modal is never left on the printing the copy has left.
   *
   * `finish` is written to {@link paneFinish} beside the card, because in edit mode the finish the
   * modal draws is the copy's rather than the tile's — and it is how the foil control reads the
   * copy's finish without waiting for the list to re-read.
   *
   * **Not an opener**: it leaves `cardOverlay` and the return stack alone, for `viewPrinting`'s
   * reason — the reader has not gone anywhere, the thing they were editing has.
   */
  editCopy: (cardId: string, finish: Finish | null, entryId: number) => void;
  /** The modal's `Done` — back to reading, on the card and finish the edit left it on. */
  stopEditingCopy: () => void;
  /**
   * The deck the editor is open on, or `null` when Decks is showing its gallery.
   *
   * The one navigation fact decks need, and it is here for the same reason the whole store
   * is: the editor is the Decks view in its second state rather than a screen of its own,
   * and with no router there is nowhere else for "which one" to live. Everything *about*
   * that deck is TanStack Query's — this is an id and nothing more.
   */
  openDeckId: number | null;
  setOpenDeckId: (id: number | null) => void;
  /**
   * **The game board against the goldfish, open over the deck editor** — the deck and the
   * variant it deals from, or `null` when the editor is what is on screen. The deck editor's
   * "Goldfish this deck" is the way in; the board is the Playtesting page's own, with no opponent
   * decks (`features/playtesting/GoldfishPage.tsx`).
   *
   * The Decks view's third state, and here for `openDeckId`'s reason: there is no router, and
   * "the board is up" has to be a fact `App.tsx` can read. **Non-null means the board is on
   * screen**: `App.tsx` draws it in place of the editor while this names the open deck, and every
   * navigation that could leave it — a view change, opening or closing a deck — sets it back to
   * `null`, so a reader who comes back to a deck finds the editor and not a game they left. The
   * game itself is the engine's (`playtest_start` with no opponents deals a new one each time
   * the board mounts).
   */
  goldfish: { deckId: number; variant: DeckVariant } | null;
  setGoldfish: (goldfish: { deckId: number; variant: DeckVariant } | null) => void;
  /**
   * The deck an editor was on when the reader left the Decks view, kept so that coming back
   * lands them in it rather than on the gallery (issue #162).
   *
   * **Written and consumed by `setActiveView` alone**, which is why there is no setter beside it:
   * the whole rule is "leaving Decks parks the open deck, arriving at Decks unparks it", and both
   * halves are one `set` in one function. A second writer would be a second opinion about a fact
   * that has exactly one.
   *
   * **A second field rather than teaching `openDeckId` to survive a view change**, and the
   * invariant that buys is the reason: a non-null `openDeckId` means _the editor is on screen_,
   * with no `activeView` clause anywhere. `App.tsx` reads it that way twice — to pick the editor
   * over the gallery, and to stand the docked card pane down for the editor's own overlay — and
   * `useSidebarDrops` reads it a third time to decide whether the Decks entry accepts a dropped
   * card. Letting the id outlive the view would have put an `activeView === "decks"` clause on
   * all three and made every future reader remember to write the fourth.
   *
   * **Re-picking Decks while already in an editor still closes it**, because the rule is about a
   * _return_: parking wants the old view to be Decks and the new one not to be, unparking wants
   * the reverse, and pressing the entry you are already on is neither. That is not a leftover —
   * it is the way back to the gallery from the sidebar, so a reader who wants the wall rather
   * than their deck presses Decks twice and gets it.
   *
   * **In memory only, like every other field here.** `openDeckId` opens `null` on purpose —
   * "reopening the last deck would be a decision made for them by the previous session" — and
   * this changes nothing about that: a park lasts as long as the window does.
   */
  parkedDeckId: number | null;
  /**
   * **The draft deck open in Draft & Packs' own editor**, or `null` when that view is drawing its
   * page (the hub, a setup, a pick, the build) — `features/draft/navigation.ts`' `openDraftDeck`.
   *
   * A deck a draft made and the reader has not saved (`DeckRow.draft`) is apart from their decks
   * until they press Save: no deck list answers it, so its editor is not the Decks view's.
   * `App.tsx` draws `DeckEditor` with `host="draft"` in the Draft view while this names a deck,
   * and the page otherwise. Save hands the deck to the Decks view (`openSavedDeck`); Discard and
   * the editor's `Draft & Packs` crumb set this back to `null` (`returnToDraftPage`).
   *
   * **It outlives a view change, where `openDeckId` is parked instead, and the difference is
   * deliberate.** `openDeckId` is cleared on the way out because three readers take a non-null
   * id to mean *the Decks editor is on screen* (see {@link parkedDeckId}); none of them is about
   * a draft deck — the sidebar's Decks entry must not drop a card into one, and the Decks view's
   * scopes are not its — so nothing gains from a second park. This field is read only beside
   * `activeView === "draft"` (`App.tsx`, `activeScopes`), so a reader who leaves Draft & Packs
   * mid-build and comes back lands in the same deck's editor, as a parked deck does.
   *
   * **In memory only**, for `openDeckId`'s reason: a restart opens Draft & Packs on its page,
   * where *Draft in progress* lists the deck.
   */
  draftDeckId: number | null;
  /** Open (or, with `null`, close) the Draft view's editor on a draft deck. Writes no view: call
   *  `setActiveView("draft")` beside it, which `openDraftDeck` does. */
  setDraftDeckId: (id: number | null) => void;
  /**
   * **The deck list a mounted deck editor is drawing** — its deck and the variant on screen — or
   * `null` while no editor is mounted (issue #1776).
   *
   * Read by the card modal, which renders at `App` level and not inside the editor, to say how
   * many copies of the open card that list already holds (`In this deck`), whether the card was
   * opened out of a deck row or out of the docked search column. The variant is the editor's own
   * state (`DeckEditor`'s `useState`), so nothing else in the store could answer it.
   *
   * **Written by the editor alone**, in an effect keyed on the two values, and cleared by that
   * effect's cleanup — so it is `null` exactly when no editor is drawn: the gallery, the goldfish
   * board standing in for the editor, every other view. Either host's editor writes it (the Decks
   * view's and Draft & Packs'), which is why it is not derived from `openDeckId`. In memory only.
   */
  deckOnScreen: { deckId: number; variant: DeckVariant } | null;
  /** The editor's write of {@link deckOnScreen}, from its effect. */
  showDeckOnScreen: (deckId: number, variant: DeckVariant) => void;
  /** The same effect's cleanup: clears {@link deckOnScreen} only while it still names `deckId`,
   *  so an editor unmounting after another has mounted leaves the newcomer's deck standing. */
  clearDeckOnScreen: (deckId: number) => void;
  /**
   * The deck an editor has just closed, waiting for the gallery to hand the caret back to its
   * tile — written by `setOpenDeckId(null)`, read and cleared once by `DecksPage`.
   *
   * Focus is not usually state, let alone global state, and this is the one case where it has
   * nowhere else to live: the tile that opened the editor **unmounts** while the editor is up,
   * so nothing on either side of the swap can hold a reference across it. Leaving it out drops
   * the caret onto `<body>` every time a reader comes back from a deck, and the next Tab
   * restarts from the top of the app.
   */
  returnToDeckId: number | null;
  clearReturnToDeck: () => void;
  /**
   * **The folder a press somewhere else asked a page to open, waiting for that page to read it.**
   * Written by the home page's folder shortcuts, consumed by `CollectionPage` and `WishlistPage`,
   * and touched by nothing else.
   *
   * **It is not "the open folder, moved to the store", and the difference is the whole design.**
   * Which drawer a reader is standing in stays `useCollection`'s and `useWishlist`'s own
   * `useState` — deliberately, and both hooks say so at their own sites: a folder that outlived
   * the session would open the app somewhere nobody navigated to. This is a **one-shot
   * hand-off**, which is {@link returnToDeckId}'s shape one cabinet over — one surface names a
   * folder, the page that answers reads it once and spends it, and nothing is remembered.
   *
   * **{@link setActiveView} clears it, and that is what makes it one-shot rather than a
   * preference.** A field outside that block outlives every navigation the reader makes and fires
   * the next time they happen to open that page, which is exactly the folder-restored-at-launch
   * behaviour the two hooks refuse. Inside it, a hand-off lives for the length of one view change:
   * the one that carries it. The cost is an **order** on the two writes a press makes — the view
   * first, the folder second — and it is stated where the press is written rather than left to be
   * rediscovered.
   *
   * **A folder that is no longer there is dropped in silence**, at each page's own consume site
   * rather than here: another surface deleting a drawer between the press and the arrival is a
   * race rather than a mistake, and the page the reader lands on is the root, which is where a
   * deleted folder's cards have just gone.
   */
  pendingFolder: PendingFolder | null;
  /** Ask a page to open a folder on its way in. **Call {@link setActiveView} before this, never
   *  after** — see {@link pendingFolder} for what the other order costs. */
  setPendingFolder: (folder: PendingFolder) => void;
  /** Spend it — the page that answered it, on the commit it read it. There is no "consume"
   *  action that also reports the value: a hand-off is read through the field like every other
   *  piece of state here, and this is only the half that says it has been used. */
  clearPendingFolder: () => void;
  /**
   * **The set a press somewhere else asked the Search page to show**, waiting for that page to
   * read it — {@link pendingFolder}'s one-shot shape, aimed at the search instead of a cabinet.
   * Written by the card modal's set name (issue #503) and consumed by `SearchPage`, which answers
   * it by putting the search back to a clean slate and picking this one set.
   *
   * **A lower-case Scryfall set code**, the same string the Set picker's chips hold, so the page
   * drops it straight into the filter it already has rather than typing `e:` into the box.
   *
   * Cleared by {@link setActiveView} for `pendingFolder`'s reason, and the order problem that
   * field states is solved here by writing both halves in {@link showSetInSearch} rather than by
   * asking every caller to remember it.
   */
  pendingSearchSet: string | null;
  /**
   * **The order {@link pendingSearchSet} asked to be read in**, or `null` to keep the reader's
   * own — the other half of the same hand-off, written and spent with it.
   *
   * Only the Coming soon widget names one (issue #1214): a set that is still being previewed is
   * read newest preview first, so its press opens on `imageUpdated` descending. Every other
   * writer — the card modal's set name, the price history's set — leaves the sort where the reader
   * left it, which is `showOnlySet`'s rule.
   */
  pendingSearchSort: SortSpec<SearchSortKey> | null;
  /** Go to the Search view showing every card in one set — the view change and the hand-off in
   *  one action, so no caller can write them in the order that wipes the second. `sort`, when
   *  given, is the order that set opens in ({@link pendingSearchSort}). */
  showSetInSearch: (setCode: string, sort?: SortSpec<SearchSortKey>) => void;
  /** Spend it, sort and all — `SearchPage`, on the commit it applied it. */
  clearPendingSearchSet: () => void;
  /**
   * **The search a press somewhere else asked the Collection page to open on** — the wishlist
   * wall's owned chips (issue #988), and {@link pendingSearchSet}'s one-shot shape aimed at the
   * collection. A query in the box's own syntax (`!"Lightning Bolt" e:lea cn:161`), so the page
   * drops it into the filter it already has and the reader sees, and can edit, what narrowed it.
   *
   * Cleared by {@link setActiveView} for `pendingFolder`'s reason, and written after it by
   * {@link showInCollection}, so no caller can order the two writes the wrong way.
   */
  pendingCollectionQuery: string | null;
  /** Go to the Collection view filtered by `query` — the view change and the hand-off in one
   *  action, {@link showSetInSearch}'s shape. */
  showInCollection: (query: string) => void;
  /** Spend it — `CollectionPage`, on the commit it applied it. */
  clearPendingCollectionQuery: () => void;
  /**
   * **The needs-review filter a press somewhere else asked a list to open with** — the home page's
   * To review widget, and {@link pendingFolder}'s one-shot shape aimed at a filter rather than a
   * drawer. `CollectionPage` or `WishlistPage`, whichever `scope` names, turns its own
   * `needsReview` state on as it renders and spends this; the other page leaves it alone.
   *
   * **A scope and nothing more**, because the filter has one state worth being sent to: the
   * flagged rows. Cleared by {@link setActiveView} for `pendingFolder`'s reason, which makes the
   * same demand of the press: **the view first, this second**.
   */
  pendingReviewFilter: PendingReviewFilter | null;
  /** Ask a list to open on its flagged rows. **Call {@link setActiveView} before this, never
   *  after** — see {@link pendingFolder} for what the other order costs. */
  setPendingReviewFilter: (filter: PendingReviewFilter) => void;
  /** Spend it — the page its `scope` names, on the commit it read it. */
  clearPendingReviewFilter: () => void;
  /**
   * **The Settings panel a press somewhere else asked that page to bring into view** — To review's
   * `Deck cards` row, which sends the reader to `review`, the Needs review panel. The page opens
   * the rail group that panel is drawn under and scrolls the panel to the top of the pane.
   *
   * **A panel and not a group, since the final fix wave of 2026-09-26**: it named the `sync` group
   * until then, and the live pass found Settings opening on Sync scrolled to its top, with Needs
   * review — the group's second panel, under a tall Sync panel — below the fold at 1920×1080. A
   * panel says where the reader is going; its group is a fact `nav.ts` already holds.
   *
   * **A plain string and not `PanelId`**, so this module imports nothing from `features/settings`:
   * `SettingsPage` narrows it against its own panels and **drops** a word it has no panel for,
   * which a newer build's word or a renamed panel would otherwise turn into a refusal nobody can
   * see. Cleared by {@link setActiveView}; written after it.
   */
  pendingSettingsPanel: string | null;
  /** Ask Settings to show a panel. **Call {@link setActiveView} before this, never after.** */
  setPendingSettingsPanel: (panel: string) => void;
  /** Spend it — `SettingsPage`, on the commit it read it. */
  clearPendingSettingsPanel: () => void;
  /**
   * **The price sweep a press somewhere else asked the Wishlist to open, or `null`** — the home
   * page's Wishlist savings widget, which counted what its pinned wishes would save and has to open
   * a dialog planning the same wishes.
   *
   * `WishlistPage` answers it with a **scope override** on the dialog — `wholeWishlistQuery` over
   * this scope, no filters — and never by writing a filter or the folder the reader stands in:
   * those are the reader's, and closing the dialog leaves the page exactly as they left it. **A
   * scope rather than a flag since issue #598**, because the widget can now be set to count the
   * decks' managed wishlists and only some folders, and the dialog has to plan what it counted.
   * Cleared by {@link setActiveView}; written after it.
   */
  pendingOptimize: SweepScope | null;
  /** Ask the Wishlist to open the sweep over this scope. **Call {@link setActiveView} before
   *  this, never after.** */
  setPendingOptimize: (scope: SweepScope) => void;
  /** Spend it — `WishlistPage`, on the commit it opened the dialog. */
  clearPendingOptimize: () => void;
  /**
   * **The deck folder the header's quick search asked the Decks page to open** (issue #1098) —
   * {@link pendingFolder}'s one-shot shape aimed at the deck cabinet, whose open drawer is
   * `DecksPage`'s own `useState` for that field's reason. A `deck_folders.id`, never `null` (the
   * gallery opens at its top level already).
   *
   * Cleared by {@link setActiveView}, and written after it by {@link showDeckFolder}, which also
   * closes any deck that view change brought back from the park: a folder asked for is the
   * gallery, not the editor.
   */
  pendingDeckFolder: number | null;
  /** Go to the Decks gallery standing in one folder — the view change, the closed editor and the
   *  hand-off in one action, so no caller can write them in the order that wipes the last. */
  showDeckFolder: (id: number) => void;
  /** Spend it — `DecksPage`, on the commit it read it. */
  clearPendingDeckFolder: () => void;
  /**
   * **The search the header's quick search asked the Search page to show** (issue #1098) —
   * {@link pendingSearchSet}'s one-shot shape carrying the box's text instead of a set. The page
   * answers it with a clean slate holding this text alone, so the card asked for is on the wall
   * whatever the reader had narrowed it to before. Cleared by {@link setActiveView}; written after
   * it by {@link showTextInSearch}.
   */
  pendingSearchText: string | null;
  /** Go to the Search view filtered by `text` — {@link showSetInSearch}'s shape. */
  showTextInSearch: (text: string) => void;
  /** Spend it — `SearchPage`, on the commit it applied it. */
  clearPendingSearchText: () => void;
  /**
   * **A search an agent asked the window to show** (the MCP tool `show_search`, after the reader
   * said yes) — {@link pendingSearchText}'s one-shot shape carrying the whole {@link SearchHandoff}
   * (its id, text and filters) instead of a box's text. Cleared by {@link setActiveView}; written
   * after it by {@link showSearchHandoff}.
   */
  pendingSearchHandoff: SearchHandoff | null;
  /** Go to the Search view with an agent's search — {@link showTextInSearch}'s shape. */
  showSearchHandoff: (handoff: SearchHandoff) => void;
  /** Spend it — `SearchPage`, on the commit it applied it. */
  clearPendingSearchHandoff: () => void;
  /**
   * **A card the header's quick search asked a list to reveal** (issue #1098): the folder it is
   * filed in and a query naming its printing, which the page answers by standing in that folder
   * with every other filter cleared and the box holding the query. {@link pendingFolder} and
   * {@link pendingCollectionQuery} together, and one field rather than those two because this one
   * can name the root (`folderId: null`, the cards filed nowhere) — which `pendingFolder` cannot,
   * and which a reader standing in a drawer would otherwise never be walked out of.
   *
   * Cleared by {@link setActiveView}; written after it by {@link revealCard}.
   */
  pendingReveal: PendingReveal | null;
  /**
   * **The view whose root a re-press asked for** (issue #1507), waiting for that page to read it —
   * {@link pendingFolder}'s one-shot shape, aimed at "wherever this page nests, walk back out".
   *
   * Written by {@link selectView} alone, and only when the reader presses the rail entry (or the
   * chord) of the view they are already standing on. Each page with nested places answers it with
   * its own way home (`useViewRootRequest`): Decks and the Collection and Wishlist leave their
   * drawer for the top level, Draft & Packs goes back to its hub. A page with nothing nested reads
   * nothing and the request is spent by the next view change.
   *
   * **A request rather than a counter, so a page that mounts *because of* the press still hears
   * it**: re-pressing Decks from inside an editor, or Draft & Packs from a draft deck's editor,
   * swaps the editor for the page, and a page that only watched for a change after its mount would
   * open on whatever it remembered. Cleared by {@link setActiveView}; written after it.
   */
  rootRequest: ViewId | null;
  /** **A press on a view's rail entry or chord** — {@link setActiveView}, plus, when the reader is
   *  already there, {@link rootRequest} (and the draft deck's editor closed, which is the Draft
   *  view's nesting that lives in the store). Every other caller of `setActiveView` means "go
   *  there" and keeps calling that. */
  selectView: (view: ViewId) => void;
  /** Spend it — the page that answered it, on the commit it read it. */
  clearRootRequest: () => void;
  /** Go to the list `reveal.scope` names and reveal one card there — the view change and the
   *  hand-off in one action, {@link showSetInSearch}'s shape. */
  revealCard: (reveal: PendingReveal) => void;
  /** Spend it — the page its `scope` names, once it has opened the folder. */
  clearPendingReveal: () => void;
  /**
   * The card a reader asked to see every printing of, and the deck slot they asked from.
   *
   * **One field, written by one action that touches nothing else.** What this replaced —
   * `pendingCardSearch` plus `requestAllPrintings` — moved the reader to the Search view and
   * cleared the open card and the open deck in the same `set`, because its destination was a
   * *view*: asking a question about a card closed the deck it was being asked about, and a
   * reader on the Collection lost their place in a filtered list to get an answer. The modal is
   * drawn over whatever is already on screen, so there is nowhere to navigate to and nothing to
   * clear — and the three fields the old channel needed (an intent, a setter that navigated, a
   * consume-once reader) collapse to a value plus an open and a close.
   *
   * The name travels with the id because the modal captions itself with the card's name, and it
   * is handed the name by the menu that opened it rather than fetching a card to say one word.
   *
   * `deck` is the slot a press writes to: non-null only where the surface that opened the menu
   * is a row of an open deck, and it is the same {@link PaneDeckContext} the card pane's swap is
   * addressed by — every one of the five parts of `DECK_CARD_GRAIN`, for the reason that type's
   * own doc gives. Null is "there is no deck row to write to", and a press then opens the card
   * pane on that printing instead.
   *
   * **`wish` is the same mechanism one field wider**: the wishlist row a press *repoints*, where
   * `deck` names the deck row a press *rewrites*. A wish is addressed by its own `id` and nothing
   * else — `wishlist_set_printing` takes the row, not the grain, so there is no `from` printing to
   * carry and no five-part address to keep in step. The modal reads it **before** `deck` and
   * before the fall-through, because a reader who asked about a wish is asking to change that
   * wish; null is "no wish to repoint", the answer every one of the app's other surfaces gives.
   * Two of the three are never non-null together today — a wishlist row is not a deck row — but
   * the order is written down rather than left to that, because the day a surface can be both,
   * "which write did my press make" must not be answered by whichever branch came first.
   *
   * **{@link CardWalkStop} deliberately does *not* carry this field**, and that is what the
   * required `| null` buys. Stepping the walk re-opens the modal from a stop, so a stepped
   * request has `wish: null` written at the call site — the reader asked about wish A, and
   * arrowing to card B must not repoint A onto a card it was never for. Making the field optional
   * would lose exactly that: the guarantee is that every construction of this type has to say
   * `null` out loud, so a new one cannot inherit a target it never thought about.
   *
   * **`cardId` is the printing the reader asked *from*, and it does two things a deck slot used
   * to do alone.** It is the wall's "you are here" mark — the tile the question was asked about,
   * which on a deck row is the printing that row plays and on every other surface is the row the
   * menu was opened on; and it is how the modal finds its place on {@link cardWalk} where the
   * stops are not deck rows, because a list of search results has no `DECK_CARD_GRAIN` to be
   * addressed by. It is **not** derived from `deck` even where there is one: `PaneDeckContext`
   * carries the same id, and one of the two would have to be the definition — this is the one
   * every surface can answer, so it is the one the modal reads.
   */
  printingsRequest: PrintingsRequest | null;
  /** Open the printings modal. Writes one field — see {@link printingsRequest} for why. */
  openAllPrintings: (request: PrintingsRequest) => void;
  /** Close it. */
  closeAllPrintings: () => void;
  /**
   * Which overlay the card detail modal has open **over itself**, or `null` for none.
   *
   * **One field, so at most one is ever open** — the same shape {@link printingsRequest} uses one
   * line up, and it is load-bearing twice over. All five are opened from one options rail on one
   * modal, so a reader is asking exactly one of these questions at a time and a field apiece
   * would only be somewhere for two of them to disagree; and `LAYER.overlayStacked` is one rung
   * for the five *because* of it — a rung is only allowed to serve surfaces that cannot overlap
   * each other, which this field is what guarantees.
   *
   * **It carries nothing but which one**, unlike `printingsRequest`, which carries a question:
   * that one names the printing the reader asked *from* and the row a press would rewrite, and it
   * is opened from card menus all over the app rather than from this modal alone. These five are
   * read-only surfaces about {@link selectedCardId} and there is nothing else for them to say —
   * so the printings modal keeps its own field rather than becoming a sixth value here.
   *
   * **An overlay with filters of its own is still nothing but a name here**, which is worth
   * stating because `"combos"` is the first one that has any: its size and owned-only narrowing
   * are the dialog's own state, asked *inside* it by the reader who is already looking at it.
   * The line this field draws is about who asks — an opener that has to say something beyond
   * which surface to show needs a payload, and a surface whose questions are all asked after it
   * is on screen does not.
   *
   * **It goes with the card, and every writer that changes which card is open clears it.** An
   * overlay outliving the card under it is a legality grid for a card nobody has open, or — worse,
   * because it looks right — a grid that silently re-answers about whichever card the store
   * moved on to. That is structural here for {@link setSelectedCardId}'s reason one field over:
   * the clear lives in each `set` rather than in the surfaces, so it is true by construction
   * instead of by five call sites remembering.
   */
  cardOverlay: CardOverlay | null;
  /** Open one over the card modal. Writes one field — see {@link cardOverlay} for why. */
  openCardOverlay: (overlay: CardOverlay) => void;
  /** Close it. */
  closeCardOverlay: () => void;
  /**
   * The Price movers widget's popup: which owned printing, at which finish, opened on which range.
   *
   * **A question rather than a card, so it is not {@link selectedCardId}.** A mover is one
   * printing *at one finish* — a foil and a nonfoil copy of one printing are two rows, because
   * their prices move apart — and the range is the widget's own window, so the popup opens on the
   * span the reader was already looking at. It carries a payload for {@link cardOverlay}'s own
   * test: an opener that has to say something beyond which surface to show needs one.
   *
   * **In the store and mounted at `App` level** for {@link printingsRequest}'s reason, with a
   * sharper edge: the home grid is a CSS `zoom`, so a dialog mounted in a widget row would inherit
   * the dashboard's scale, and whether that zoom also traps a `fixed` scrim is recorded in
   * `home-page.md` as still open. The widget writes this field and the dialog reads it from out
   * there, where neither question arises.
   *
   * **{@link setActiveView} clears it, where it leaves the printings modal alone.** This is a
   * question about a row of a home-page widget, and a popup outliving the page would be a price
   * history for a row nobody can see any more.
   */
  priceHistory: PriceHistoryRequest | null;
  /** Open the price history popup. Writes one field, like {@link openAllPrintings}. */
  openPriceHistory: (request: PriceHistoryRequest) => void;
  /** Close it. */
  closePriceHistory: () => void;
  /**
   * **The list the reader is standing in**, in the order it is drawn — the open deck's cards,
   * the search results, the collection, the wishlist — or an empty walk when whatever is on
   * screen has no list of cards on it.
   *
   * The printings modal's left/right keys walk this. It is here for the same reason
   * {@link paneDeckContext} is, one size up: `AllPrintingsDialog` renders at `App` level, a
   * sibling of the shell and therefore *outside* every view, so no React context reaches it —
   * and unlike a slot, this cannot be handed over at the moment the menu row is pressed either,
   * because it changes underneath the open modal every time the reader types in the deck's
   * filter box or the search's.
   *
   * **The whole list rather than a cursor and a pair of neighbours.** Where the reader is in it
   * is derived by *finding* {@link printingsRequest}'s own stop — through `sameDeckSlot` for a
   * deck row and through `cardId` for everything else — so the two fields cannot disagree about
   * which card the modal is on, which a stored index and a stored request could and would the
   * first time a write reordered the list under them.
   *
   * **One writer at a time, and `ActiveView` is what guarantees it**: exactly one of the five
   * views is mounted, so the deck editor and the three card lists can never publish over each
   * other. The order is the drawing surface's own and is knowable nowhere else — the editor's
   * `groupBy` and `sortBy` are `useState` inside that component, and a page's rows are a query
   * narrowed by a filter bar.
   *
   * **The deck editor's docked search panel never publishes here.** The editor already owns this
   * walk while it is open, and a panel that overwrote it would step a modal opened from a *deck
   * row* through a list of search results. The panel publishes {@link deckSearchWalk} instead —
   * a second field, so the two lists on one screen are two walks rather than one fought over.
   *
   * Empty is "there is no walk", written on the publishing surface's unmount. A stale walk
   * through a deck that is no longer open would step a modal opened from the Collection into
   * somebody's Sideboard.
   */
  cardWalk: CardWalk;
  /** Publish the walk. One field, like {@link openAllPrintings} — nothing about the open card,
   *  the open deck or the view is this write's business. */
  setCardWalk: (walk: CardWalk) => void;
  /**
   * The deck editor's docked search column as a walk (issue #1672) — whichever of its two tabs is
   * drawn, in the wall's own order. Empty whenever no such column is mounted.
   *
   * **A field of its own beside {@link cardWalk}, not a second writer of it**, because the deck
   * editor and its search column are on screen together: the desk publishes the deck, the column
   * publishes its results, and `ActiveView`'s one-writer guarantee holds for each field alone.
   *
   * Read by the card modal only while {@link paneFromDeckSearch} says the open card came from the
   * column — so a deck row's modal still steps the desk — and by the printings modal as the
   * fallback for a plain printing the desk's walk (all deck rows) cannot hold. A step along it
   * opens through {@link openCardFromDeckSearch}, which is what keeps the flag, and so the next
   * step, on this walk.
   */
  deckSearchWalk: CardWalk;
  /** Publish the column's walk — {@link setCardWalk}'s twin, collapsing an empty one the same way. */
  setDeckSearchWalk: (walk: CardWalk) => void;
  /**
   * The stops the app has moved the reader **off**, because the row behind each was removed —
   * newest last. Issue #474.
   *
   * Stepping a deck row to zero deletes it, and a deleted row is not a stop on
   * {@link cardWalk} — so the open card lost its place, both chevrons unmounted and the arrow
   * keys went dead on a modal the reader had not asked to leave. The answer is to step onto the
   * next stop while there still is one (see `features/card/cardReturn.ts`), and this is the
   * other half of it: **a move nobody asked for has to be reversible**, and a reader who presses
   * Ctrl+Z means "put that card back", which has to include putting *them* back on it.
   *
   * **A stack rather than one slot, because removals chain.** Two cards cut in a row is two
   * presses of Ctrl+Z — `deck_audit` holds a row per write — and the deck's undo cursor is LIFO,
   * so the order rows come back in is exactly the order they went. Popping the top as each one
   * reappears walks the modal back through them in step.
   *
   * **Cleared by every opener that clears {@link paneDeckContext}**, which is the whole of what
   * keeps it from firing later at something nobody connects it to: the moment the reader steps a
   * chevron, closes the modal or opens another card, the app is no longer standing anywhere it
   * put them, and the memory is spent. That clearing is in each opener's own `set` rather than
   * in a rule this field states, for the reason written at `setSelectedCardId` — by construction
   * instead of by six call sites remembering.
   *
   * **A stop, not a `PaneDeckContext`**, because the two kinds of list are both here: a deck row
   * comes back as a deck row and a collection entry as a plain printing, and `CardWalkStop`
   * already carries that distinction in the one field the modal reads it from.
   */
  paneReturns: CardWalkStop[];
  /**
   * Move the open card onto `to` and remember `leaving` as somewhere to be put back.
   *
   * **One write rather than an opener followed by a push**, because every opener clears
   * {@link paneReturns} — a push made after one would be pushing onto the stack that call had
   * just emptied, and a push made before it would be erased. The two facts are one event.
   *
   * `to` is `null` where the walk holds nothing else to step to (the last card of a one-card
   * deck), and then this is exactly what `useDeck`'s unanchor has always done — the card stays
   * open, addressing no deck row — **plus** the memory, which is what lets Ctrl+Z hand the
   * stepper and the two pickers back rather than leaving a card that is in the deck again drawn
   * as though it were not.
   */
  leaveRemovedCard: (leaving: CardWalkStop, to: CardWalkStop | null) => void;
  /**
   * Put the reader back on the stop at the top of {@link paneReturns} and pop it.
   *
   * Pressed by nothing: `useReturnToRemovedCard` calls it when that stop is back on the walk,
   * which is the only evidence this app has that the removal was reversed. A pop with an empty
   * stack is a no-op rather than a throw — the watcher is an effect over a changing walk, and an
   * effect that ran once more than it meant to must not be a crash.
   *
   * **It clears {@link paneFinish}, so a foil the reader opened comes back plain — and that is
   * the same thing a chevron does rather than a hole in this one.** A stop carries no finish (it
   * is a printing and a deck row, and the collection's walk is deduped by printing, so one stop
   * stands for a foil row and a played nonfoil one alike), and every step along a walk goes
   * through `setSelectedCardId`, which clears it for the reason written at that setter. A return
   * *is* a step — the app making the one the reader would have made — so it clears the same
   * field. A deck row is untouched by this either way: it carries its own finish in the context.
   */
  returnToRemovedCard: () => void;
  /**
   * The format, field set and Arena filter each surface was last exported with.
   *
   * **Per surface rather than globally**: a deck export wants Moxfield's printing line and a
   * collection export wants a CSV with a condition column, and one remembered setting would
   * make each of them wrong half the time.
   *
   * `arenaOnly` and `includeInactive` ride along rather than being local dialog state, so they
   * are remembered the way the two beside them are — and both deliberately **survive a format
   * switch**, unlike `fields`, which is re-derived from each format's defaults. A field set
   * chosen for CSV means nothing to Arena; "leave out what Arena does not have" and "write my
   * switched-off piles" are the same answers whatever else the reader tries in between.
   */
  exportPrefs: Record<TransferSurface, ExportPrefs>;
  setExportPrefs: (surface: TransferSurface, prefs: ExportPrefs) => void;
  /**
   * What a bulk import line that says nothing becomes — the collection's condition and finish,
   * and the wishlist's finish alone (it draws the same field and ignores `condition`, which is
   * this app's collection-only vocabulary).
   *
   * **One shared pair rather than one per surface**, unlike {@link exportPrefs}: a reader who has
   * just told the collection's import "assume nothing about the grade, and foil" is answering a
   * question about *their box*, not about the collection screen — so a wishlist import opened
   * next re-reads the same answer rather than asking again. `NONE` matches Rust's
   * `DEFAULT_CONDITION`.
   */
  importDefaults: ImportDefaults;
  setImportDefaults: (defaults: ImportDefaults) => void;
}

/**
 * Which surface the card detail modal has open over itself — see {@link AppState.cardOverlay},
 * the only field of this type and where the single-field design is argued.
 *
 * A union of five names rather than five booleans, which is the same statement the field makes
 * about there being at most one: five flags can all be true at once and one of them would then
 * have to be declared the winner somewhere, by a reader rather than by the type. **It was three
 * until `"combos"` joined and four until `"notes"` did**, and that a new surface costs one word
 * here rather than a flag, a clear and a winner is the whole of the argument — the count in this
 * paragraph moves and nothing else does.
 *
 * **The printings modal is deliberately not a sixth name** — it carries a question
 * ({@link PrintingsRequest}) and is opened from card menus that have nothing to do with this
 * modal, so it keeps the field it already has.
 */
export type CardOverlay = "legality" | "oracleTags" | "cardText" | "combos" | "notes";

/**
 * A folder for a page to open on its way in — see {@link AppState.pendingFolder}, the only field
 * of this shape and where every part of it is argued.
 *
 * **The two scopes are spelled out here** rather than borrowed from any other union of "the pages
 * with a cabinet": a page that filed cards without taking a hand-off would have to join one list
 * and not the other, and a shared union would make that a choice nobody got to make.
 * `LIST_SECTIONS`' own argument about not being derived from {@link ViewId}, one field over.
 */
export interface PendingFolder {
  scope: "collection" | "wishlist";
  /**
   * `collection_folders.id` or `wishlist_folders.id` — an `INTEGER PRIMARY KEY`, so a number all
   * the way to the page.
   *
   * **Never `null`, where every other folder field in this app spells the root that way.** A page
   * opens at its root already, so a hand-off naming it would be a hand-off asking for nothing —
   * and `null` here would then have to mean either "go to the root" or "no hand-off", which is
   * the job `pendingFolder`'s own `| null` already does.
   */
  id: number;
}

/**
 * Which list a needs-review hand-off is for — see {@link AppState.pendingReviewFilter}, the only
 * field of this shape. The two scopes are spelled out here for {@link PendingFolder}'s reason: they
 * agree with it today because the app has two lists that flag rows, and that is a coincidence
 * rather than one fact.
 */
export interface PendingReviewFilter {
  scope: "collection" | "wishlist";
}

/**
 * A card for a list to reveal — see {@link AppState.pendingReveal}, the only field of this shape.
 * The scopes are spelled out for {@link PendingFolder}'s reason.
 */
export interface PendingReveal {
  scope: "collection" | "wishlist";
  /** The folder the card is filed in, or `null` for the root — the cards filed nowhere. */
  folderId: number | null;
  /** The box's own syntax (`!"Lightning Bolt" e:lea cn:161`), so the reader sees what narrowed it. */
  query: string;
}

/**
 * The question the printings modal is open on — see {@link AppState.printingsRequest}, which is
 * the only field of this shape and where every part of it is argued.
 *
 * Named and exported rather than written inline three times, because it is written down in three
 * places that must not drift: the store's field, the card menu's `openAllPrintings` dependency,
 * and the modal body's own prop.
 */
export interface PrintingsRequest {
  /** The printing the question was asked *from*. */
  cardId: string;
  /** The oracle card whose printings are listed. */
  oracleId: string;
  /** What the modal captions itself with. */
  name: string;
  /** The deck row a press writes to, or `null` where there is none. */
  deck: PaneDeckContext | null;
  /**
   * The wishlist row a press *repoints* onto the printing pressed, or `null` where there is none.
   *
   * The id alone, because `wishlist_set_printing` is addressed by the row: a wish's printing is
   * one column of one row, and there is no grain to name. **Required rather than optional**, and
   * `CardWalkStop` deliberately does not carry it — see {@link AppState.printingsRequest}.
   */
  wish: { id: number } | null;
  /**
   * The collection row a press *moves* onto the printing pressed, or absent — issue #564, and
   * only ever set by the card modal while its `Edit` is on.
   *
   * **Optional, where `wish` is required**, and `pick`'s reason: it is built at exactly one site,
   * and a `CardWalkStop` carries none, so a step inside the wall drops it — a copy the reader was
   * editing on card A must not be moved after arrowing to card B. `finish` is the copy's, for the
   * one refusal the wall makes before writing (a printing never made in that finish).
   */
  copy?: { id: number; finish: Finish | null };
  /**
   * The scanner tray's hand-back; when present a tile press hands the printing back and closes,
   * and neither the deck nor the wish branch runs.
   *
   * **Optional where `wish` is required, and the difference is who builds a request.** `wish` is
   * spelled at every construction site so that none of them can forget to clear it; this is
   * spelled at exactly one — the tray's *More printings…* — and a `CardWalkStop` carries none, so
   * a step inside the modal drops it for `wish`'s own reason: a printing picked for tray row A
   * must not be handed back after arrowing to card B.
   */
  pick?: (p: ScannerTrayChoice) => void;
  /**
   * The trade line a press *rewrites* onto the printing pressed, or absent — issue #902, and only
   * ever set by the trade builder's line art.
   *
   * **Optional, for `pick`'s reason**: one construction site, and a `CardWalkStop` carries none —
   * the modal draws no walk for a trade line at all, so nothing can step it onto a card the line
   * is not.
   */
  trade?: TradePrintingsTarget;
  /**
   * **Split, rather than swap** — issue #934, and only ever set by the deck card menu's
   * `Split to new printing`. Present, a press on a tile moves the number of copies the modal's
   * own field holds onto that printing and leaves the rest of the `deck` row where it is;
   * `held` is that row's quantity, which bounds the field at `held − 1` (a split leaves a row
   * behind — moving every copy is the swap).
   *
   * **Optional, for `pick`'s reason**: one construction site, and a `CardWalkStop` carries none,
   * so a step inside the wall drops it — a split asked of row A must not be made of row B after
   * arrowing to it. The press after a step is the plain swap the walk has always offered.
   */
  split?: { held: number };
}

/**
 * What the trade builder hands {@link PrintingsRequest.trade}: which wall to draw, what it is
 * priced at, and the write a press makes.
 *
 * **The write is the trade's, handed in rather than made here**, exactly as the scanner tray's
 * `pick` is: the line is addressed by a trade and a line id that only the trade's own cache knows
 * how to settle, and the modal is mounted at `App` level with no business knowing either.
 */
export interface TradePrintingsTarget {
  /**
   * `true` for a line the reader's own collection supplies (`source: "collection"`): the wall is
   * then the reader's own copies of the card — the ones outside every deck first, then the decks'
   * own in a red section under them, which is how the add field splits them. `false` is every
   * printing there is, the wall every other surface draws.
   */
  owned: boolean;
  /** The trade's marketplace — the one every figure on the line is quoted at. */
  marketplace: MarketplaceId;
  /** The finish the line is in, so an owned wall can ring the copy the line already is. */
  finish: Finish;
  /**
   * Make the line this printing — and, from an owned tile, this finish, because a copy the reader
   * holds is one printing *in* one finish. `null` keeps the backend's rule for a printing change:
   * the line's finish where the printing comes in it, the first one it lists where not. Rejects
   * with the backend's sentence.
   */
  choose: (cardId: string, finish: Finish | null) => Promise<void>;
}

/**
 * The question the price history popup is open on — see {@link AppState.priceHistory}, the only
 * field of this shape and where every part of it is argued.
 *
 * Named and exported for {@link PrintingsRequest}'s reason: it is written down in more than one
 * place that must not drift — the store's field, the widget row that opens it, and the dialog
 * that reads it.
 */
export interface PriceHistoryRequest {
  /** The owned printing whose price is charted. */
  cardId: string;
  /** Which of its finishes — a foil and a nonfoil copy of one printing are two price lines. */
  finish: Finish;
  /** The range the popup opens on: the widget's own window, so it starts on what was on screen. */
  window: PriceMoverWindow;
}

/**
 * One stop on {@link AppState.cardWalk}: **very nearly the shape
 * {@link AppState.openAllPrintings} takes**, so a step is one call and nothing between the
 * drawing surface and the modal has to reassemble a request.
 *
 * **"Very nearly" is one field, and the gap is the feature.** A stop carries no `wish`, so
 * stepping spells `wish: null` at the call site and the modal's repoint target *clears*: the
 * reader asked about wish A, and arrowing to card B must not rewrite A onto a printing it is not
 * for. A deck slot travels because a stop on a deck walk *is* a deck row and the next row is the
 * next row's; a wish is the one thing the reader named that the walk knows nothing about.
 *
 * `deck` carries the same meaning it does on {@link AppState.printingsRequest} — the row a press
 * inside the modal *writes to*, or `null` on a surface whose rows are not deck rows. It is what
 * tells the two kinds of stop apart, and the modal needs them told apart at both ends: a step
 * onto a deck stop re-anchors the card pane to that row (`openCardFromDeck`), and a step onto a
 * plain one opens the card the way every non-deck surface in this app does (`setSelectedCardId`,
 * which clears the context — see there).
 *
 * **Here rather than in `features/decks/deckWalk.ts`, where the deck's stops are built**, for
 * {@link PaneDeckContext}'s reason: it is an address this store carries between two surfaces that
 * cannot see each other, and `lib` sits underneath `features`. `deckWalk.ts` re-exports it, so
 * the callers who reach for it beside `deckWalkStops` still find it there.
 */
export interface CardWalkStop {
  /**
   * The printing this stop is: what the card pane opens on, what the wall rings, and — for a
   * plain stop — how the modal finds its place on the walk.
   *
   * On a deck stop it is the same id as `deck.cardId` and is written from that one field, so
   * the two cannot drift. It is spelled out here anyway because it is the only part of a stop
   * every surface can answer, and the modal reads it without asking which kind of stop it has.
   */
  cardId: string;
  /** Non-null, unlike `DeckCard.oracleId` and `CardSummary.oracleId` — a row with no oracle id
   *  is not a stop at all, since an orphan whose printing has left the corpus has no printings
   *  to walk to. */
  oracleId: string;
  /** The card's name. On a deck row that is `deck_cards.name`, denormalized at write time, so an
   *  orphaned row still has one. The modal captions itself with this rather than fetching a card
   *  to say one word. */
  name: string;
  /** The deck row this stop *is*, as every write to it is addressed — all five parts of the
   *  grain plus the category's name (see {@link PaneDeckContext}) — or `null` where the surface
   *  drawing the list is not a deck. */
  deck: PaneDeckContext | null;
}

/**
 * A list of cards a reader can be walked along, and what to call it.
 *
 * **`label` is a noun phrase and it is the surface's own**: it is read straight into the step
 * chevrons' names — `Next card in your collection, Lightning Bolt` — and a chevron that said
 * "in the deck" over the wishlist would be the one part of this feature that lies. Each
 * publishing surface says its own once; there is no default, because a default is exactly how
 * one of them would come to say somebody else's noun.
 */
export interface CardWalk {
  label: string;
  stops: CardWalkStop[];
}

/** The one empty walk — see {@link AppState.setCardWalk} for why there is only one of it. */
const NO_WALK: CardWalk = { label: "", stops: [] };

/** The one empty return stack — {@link NO_WALK}'s reason, one field along. */
const EMPTY_RETURNS: CardWalkStop[] = [];

/**
 * UI state that outlives a single component tree.
 *
 * Deliberately not a router: this is a single-window desktop app with no URLs, no
 * history and no deep links, so a store is the whole of what a router would provide.
 * Server-ish state (cards, sync status) does not belong here — that is TanStack Query's
 * job and `useSync`'s.
 */
export const useAppStore = create<AppState>((set) => ({
  // **Home, and this is where the app opens.** It is the one page built to be landed on: every
  // other view answers a question the reader has not asked yet, and `home.rs` seeds a page for a
  // reader who has never customised anything. A reader who wants to land somewhere else says so in
  // Settings, and `hydrateStartView` below is how that answer arrives — a round trip later, which
  // is why this constant has to be a page worth looking at rather than a placeholder.
  activeView: "home",
  // No press has been made. See the interface for why this is a counter and not a comparison
  // against the line above.
  viewPulse: 0,
  // Leaving the view closes the card: the detail pane belongs to the list that opened it,
  // and a card sitting beside the Decks placeholder is a pane with nothing to be next to.
  // The open deck goes with it, for the same reason read the other way round: an editor is
  // the Decks view, so a deck left open through a trip to Settings would be waiting behind
  // the sidebar with the gallery it was opened from nowhere in sight.
  // The picked set goes with them, and belt-and-braces is the honest description: the scope
  // string already means a set made on one wall can never be read by another, so this clears
  // nothing that could have been acted on. What it buys is that the reader who comes back to a
  // wall finds it as they left every *other* wall — unpicked — rather than holding four cards
  // from before a trip to Settings.
  //
  // **`openDeckId` is still cleared on the way out, and since 2026-08-27 it comes back on the way
  // in** — issue #162, and the two are not in tension: the id is closed because an editor cannot
  // be on screen while the Collection is, and it is *parked* because the reader who ducked over
  // to check whether they own a card did not mean to shut their deck. `parkedDeckId` holds it in
  // between; see its doc for why it is a field of its own rather than a longer-lived `openDeckId`.
  //
  // Two facts and three cases, and the third is the one that is easy to leave out: `decks →
  // decks` is neither a leave nor a return, so it parks nothing and hands nothing back, and the
  // clear that has always been here stands. That is the sidebar's own way out of an editor.
  setActiveView: (activeView) =>
    set((s) => {
      const wasDecks = s.activeView === "decks";
      const isDecks = activeView === "decks";
      return {
        activeView,
        // **Outside any comparison with the view it replaces**, which is `zoomCards`' argument one
        // floor down: a reader who presses the entry they are already standing on has still made a
        // press, and `hydrateStartView` must not overwrite the page they just asked for merely
        // because asking for it moved nothing.
        viewPulse: s.viewPulse + 1,
        selectedCardId: null,
        // A board left by a view change is a game put away: see {@link AppState.goldfish}.
        goldfish: null,
        // And whatever the card modal had open over itself. It is a question *about* the card on
        // the line above, so it cannot outlive it — a legality grid left standing over an empty
        // Settings page would be a popup with no card behind it and no modal to close back to.
        cardOverlay: null,
        // And the Price movers popup, for the same reason one page over: it is a question about a
        // row of a home-page widget, so it cannot outlive the page that row is drawn on.
        priceHistory: null,
        cardSelection: null,
        paneDeckContext: null,
        paneCopy: null,
        // Every navigation spends the return stack — see {@link AppState.paneReturns}.
        paneReturns: EMPTY_RETURNS,
        paneFromDeckSearch: false,
        paneFinish: null,
        // The deck comes back on a **return** and only on a return — Decks arrived at from
        // somewhere else. Re-pressing the entry from inside an editor is not one, so it lands on
        // the `null` this line has always been.
        //
        // `!wasDecks` is belt-and-braces against the line below and it is written down as such:
        // the park is spent on every arrival, so it is already `null` whenever Decks is on
        // screen, and `isDecks ? s.parkedDeckId : null` behaves identically today. What the
        // clause buys is that this line is correct on *its own* terms — the day something else
        // learns to park a deck, the sidebar's way out of an editor does not quietly become a
        // way back into it.
        openDeckId: isDecks && !wasDecks ? s.parkedDeckId : null,
        // And the park is spent the moment Decks is on screen, however the reader got there:
        // a return has just consumed it, and a re-press deliberately discards it along with the
        // deck. Leaving Decks writes one — `null` included, because a reader who was on the
        // gallery left nothing to come back to. Every other change is not about Decks at all and
        // carries the park past untouched, which is what makes a two-stop trip work.
        parkedDeckId: isDecks ? null : wasDecks ? s.openDeckId : s.parkedDeckId,
        // Not carried across the park, and it is the one field here that would be wrong to carry:
        // this is a note for the *gallery* about which tile deserves the caret, and a return that
        // re-opens the editor never draws one. See `returnToDeckId`.
        returnToDeckId: null,
        // **A folder hand-off nobody read is spent here too, and it is the one field in this block
        // whose clear has to be argued in both directions.** Left out, an unconsumed hand-off
        // would sit in the store until the reader next happened to open that page, and then open
        // a drawer they asked for one navigation — or one afternoon — ago. Left in, it wipes the
        // hand-off a press has just made, because the press *is* a view change: so the two writes
        // are ordered, `setActiveView` first and `setPendingFolder` second, and `FoldersWidget`'s
        // `openFolder` is the one place that ordering is spelled out. See `pendingFolder`.
        pendingFolder: null,
        // The search hand-off, for the folder's reason on the line above. `showSetInSearch` writes
        // it *after* calling this, which is the order that survives.
        pendingSearchSet: null,
        pendingSearchSort: null,
        // The wishlist's owned chips' hand-off, for the same reason (`showInCollection`).
        pendingCollectionQuery: null,
        // The home page's three other hand-offs, for the folder's reason three lines up: each is
        // written after the view change that carries it, so this clears only one nobody read.
        pendingReviewFilter: null,
        pendingSettingsPanel: null,
        pendingOptimize: null,
        // The quick search's three hand-offs (issue #1098), for the same reason: each `show…`
        // action writes its field after calling this.
        pendingDeckFolder: null,
        pendingSearchText: null,
        // An agent's search (`show_search`), for the same reason: `showSearchHandoff` writes it
        // after calling this.
        pendingSearchHandoff: null,
        pendingReveal: null,
        // The re-press's hand-off (issue #1507), for the same reason: `selectView` writes it after
        // calling this.
        rootRequest: null,
      };
    }),
  rootRequest: null,
  selectView: (view) => {
    const { activeView, setActiveView } = useAppStore.getState();
    setActiveView(view);
    if (view !== activeView) return;
    set((s) => ({
      rootRequest: view,
      // The Draft view's one nesting the store holds: its editor on a draft deck. The deck stays a
      // draft deck, listed under *Draft in progress* — `returnToDraftPage`'s effect.
      draftDeckId: view === "draft" ? null : s.draftDeckId,
    }));
  },
  clearRootRequest: () => set({ rootRequest: null }),
  // Nothing until a reader pastes a link, which is what keeps the rail row off the screen of
  // everybody who never does. Not cleared by `setActiveView` above: a binder a reader opened is
  // theirs to come back to for the rest of the session, and clearing it on the way out would make
  // the rail row a thing that appeared and vanished on one trip to Settings.
  openedShares: [],
  openShare: (url) =>
    set((s) => ({ openedShares: [url, ...s.openedShares.filter((u) => u !== url)] })),
  closeShare: (url) => set((s) => ({ openedShares: s.openedShares.filter((u) => u !== url) })),
  // Closed on launch, and deliberately not cleared by `setActiveView` above the way the card
  // pane and the open deck are: those two are *about* the view that is going away, while this
  // panel's whole subject is the view being arrived at. A reader who pressed `Ctrl+3` with the
  // map up is looking at the map to find out what `Ctrl+3` did, and shutting it would take the
  // answer away in the same frame it became true. See the interface for why the flag is in the
  // store at all rather than in either of the two components that use it.
  keyMapOpen: false,
  setKeyMapOpen: (keyMapOpen) => set({ keyMapOpen }),
  // Folded away on launch. The Scanner's job is the picture and the card it came to, and the
  // panel is a developer's answer to "why did it come to that" — so the column opens as a
  // heading and costs a reader who is only scanning nothing.
  scannerFolds: { budget: false },
  setScannerFold: (id, open) => set((s) => ({ scannerFolds: { ...s.scannerFolds, [id]: open } })),
  // The folders on launch: the cabinet is how the reader filed their decks, and the flat wall is
  // a press away rather than a place the app opens on.
  deckWallFlat: false,
  setDeckWallFlat: (deckWallFlat) => set({ deckWallFlat }),
  // Art by default: this is a card app, and the table is the view you switch to when you
  // are comparing prices rather than looking at cards.
  //
  // **All three open on art now, and the pulse below is what makes that a starting point rather
  // than an opinion**: the layout a reader last chose is read back at launch, so a default is
  // only ever what a list looks like before anybody has said.
  searchView: "grid",
  setSearchView: (searchView) =>
    set((s) => ({ searchView, listViewPulse: s.listViewPulse + 1, listViewSection: "search" })),
  // Art by default **since 2026-08-26**, where this was the one of the four that opened on the
  // table. The old argument was that a collection is read for what is in it — counts, conditions,
  // what it is worth — and that forty tiles answer none of that. What overturned it is that the
  // choice is now remembered: a reader who wants the table presses once, ever, and everyone else
  // opens the page on the thing the app is for. A default that survives one press is a much
  // weaker claim than one that is re-made on every launch.
  collectionView: "grid",
  setCollectionView: (collectionView) =>
    set((s) => ({
      collectionView,
      listViewPulse: s.listViewPulse + 1,
      listViewSection: "collection",
    })),
  // Art by default, with the search rather than with the collection: a wishlist is what the
  // reader is going shopping for, and the cards on it are ones they have not held — the
  // picture is how you recognise the thing you are about to buy. The table is a press away
  // for the trip where the question is what it all costs.
  wishlistView: "grid",
  setWishlistView: (wishlistView) =>
    set((s) => ({
      wishlistView,
      listViewPulse: s.listViewPulse + 1,
      listViewSection: "wishlist",
    })),
  listViewPulse: 0,
  listViewSection: null,
  // No pulse and no section: this is a value arriving, not a press happening. See the interface
  // above for the `listViewPulse !== 0` guard, which is the whole of "a reader who pressed the
  // toggle during the read keeps what they asked for".
  //
  // A partial rather than a full object, so a row naming one list leaves the other three on the
  // defaults they were built with — the absence of an entry is the whole of what "never switched"
  // looks like on the wire, and inventing a layout for it here would be a second opinion about a
  // choice this file already made above.
  hydrateListViews: (stored) =>
    set((s) => {
      if (s.listViewPulse !== 0) return {};
      const next: {
        searchView?: SearchView;
        collectionView?: SearchView;
        wishlistView?: SearchView;
      } = {};
      for (const [section, view] of Object.entries(stored)) {
        if (isListSection(section) && isSearchView(view)) next[LIST_VIEW_FIELD[section]] = view;
      }
      return next;
    }),
  // A copy, not the constant itself. `Readonly<>` is a compile-time fence and nothing more, so an
  // in-place `state.cardZoom.deck = …` would write *through* the initial state into the exported
  // `DEFAULT_SECTION_ZOOMS` — and several suites reset this store from it, so the damage would
  // surface as an unrelated test file going red long after the write. One spread buys that off.
  cardZoom: { ...DEFAULT_SECTION_ZOOMS },
  zoomPulse: 0,
  zoomSection: null,
  // Only the named section's number moves; the other three are copied across untouched, which is
  // the whole of "zooming the deck editor's search column leaves the deck alone".
  //
  // The pulse is outside the `if` that the clamp would tempt you to write, and that is the whole
  // reason it exists as a second field: `stepZoom` answers a gesture at 200% with 200%, so a badge
  // keyed off `cardZoom` would go quiet exactly while the reader is still scrolling. Zustand
  // notices this even when the zoom did not move, because the pulse did — and `zoomSection` is
  // written on every gesture for the same reason, so a clamped one still aims the badge.
  zoomCards: (section, direction) =>
    set((s) => ({
      cardZoom: { ...s.cardZoom, [section]: stepZoom(s.cardZoom[section], direction) },
      zoomPulse: s.zoomPulse + 1,
      zoomSection: section,
    })),
  // No pulse and no `zoomSection`: this is a value arriving, not a gesture happening. See the
  // interface above for the `zoomPulse !== 0` guard, which is the whole of "a reader who zoomed
  // during the read keeps what they asked for".
  hydrateCardZoom: (stored) =>
    set((s) => {
      if (s.zoomPulse !== 0) return {};
      const cardZoom = { ...s.cardZoom };
      for (const [section, zoom] of Object.entries(stored)) {
        if (isZoomSection(section)) cardZoom[section] = snapZoom(zoom);
      }
      return { cardZoom };
    }),
  // No pulse, for the reason on the line above read one field along: this is a value arriving,
  // not a reader navigating. Writing `activeView` bare rather than calling `setActiveView` is the
  // other half of that — see the interface for why a seed must not park a deck it cannot have.
  hydrateStartView: (view) => set((s) => (s.viewPulse !== 0 ? {} : { activeView: view })),
  selectedCardId: null,
  // **And forgets which deck row the last card came from.** Every surface in the app that
  // opens a card goes through here — search tiles, collection rows, wishlist rows, the docked
  // panel's tiles, the validation panel's card names, and the pane's own close — and every one
  // of them opens something that is *not* the deck row the context named. Clearing it here is
  // what makes that true by construction instead of by six call sites remembering to say so;
  // the one surface that does mean it says so through `openCardFromDeck`.
  //
  // **And which finish the last card was opened as**, for the identical reason one field along:
  // a search tile, a wishlist row and the pane's own close each open something no surface has
  // named a finish for, and `openCardAsFinish` is the one that does.
  //
  // **And whatever the modal had open over itself**, which covers both halves of this setter at
  // once: `null` is the modal closing, and any other id is a *different* card — and the three
  // overlays read `selectedCardId` themselves, so one left open across a card change would not
  // close, it would quietly re-answer about the new card. Every other opener below clears it in
  // its own `set` for the same reason.
  setSelectedCardId: (selectedCardId) =>
    set({
      selectedCardId,
      cardOverlay: null,
      paneDeckContext: null,
      paneCopy: null,
      // Every navigation spends the return stack — see {@link AppState.paneReturns}.
      paneReturns: EMPTY_RETURNS,
      paneFromDeckSearch: false,
      paneFinish: null,
    }),
  cardSelection: null,
  // A press in a scope the held set does not name starts a new set rather than adding to one the
  // reader made on another surface — see the field's doc for why that is the whole scoping rule.
  pickCard: (scope, key, order, mods) =>
    set((s) => {
      const held = s.cardSelection?.scope === scope ? s.cardSelection : EMPTY_SELECTION;
      return { cardSelection: { scope, ...applySelect(held, key, order, mods) } };
    }),
  setCardSelection: (cardSelection) => set({ cardSelection }),
  paneDeckContext: null,
  openCardFromDeck: (paneDeckContext) =>
    set({
      selectedCardId: paneDeckContext.cardId,
      paneDeckContext,
      paneCopy: null,
      // A different card is a different question — see `setSelectedCardId`.
      cardOverlay: null,
      // The two openers exclude each other in one `set` apiece, which is what makes "the pane
      // came from one side" a fact about one write rather than an agreement between two.
      paneFromDeckSearch: false,
      // The row carries its own finish and the pane reads it off the context, so a tile's answer
      // left standing here would be a second opinion about one card from a surface behind it.
      paneFinish: null,
      // **The one opener that clears the stack while _setting_ a context rather than clearing
      // one**, and it is the clear the whole design rests on: this is what a chevron and an arrow
      // key both call, so the moment the reader steps anywhere of their own accord the app has
      // stopped standing where it put them. See {@link AppState.paneReturns}.
      paneReturns: EMPTY_RETURNS,
    }),
  paneFromDeckSearch: false,
  openCardFromDeckSearch: (selectedCardId, paneFinish = null) =>
    set({
      selectedCardId,
      cardOverlay: null,
      paneDeckContext: null,
      paneCopy: null,
      // Every navigation spends the return stack — see {@link AppState.paneReturns}.
      paneReturns: EMPTY_RETURNS,
      paneFromDeckSearch: true,
      paneFinish,
    }),
  paneFinish: null,
  openCardAsFinish: (selectedCardId, paneFinish) =>
    set({
      selectedCardId,
      paneFinish,
      cardOverlay: null,
      paneDeckContext: null,
      paneCopy: null,
      // Every navigation spends the return stack — see {@link AppState.paneReturns}.
      paneReturns: EMPTY_RETURNS,
      paneFromDeckSearch: false,
    }),
  // Deliberately not touching `paneDeckContext` or `paneFinish` — see the interface doc.
  //
  // **Nor `cardOverlay`**, which is the one opener that leaves it alone and is worth saying out
  // loud beside the four that clear it: this verb means "another printing of the card that is
  // already open", and all four overlays are about the *card* rather than the printing — a
  // legality table, an oracle-tag list, an oracle text and a combo list are the same answer for
  // every printing of one card. The newest of them makes that structural rather than merely true:
  // `cardCombosKey` keys on the **oracle** id, so stepping between printings cannot even miss the
  // cache. Clearing here would shut a popup for a change it does not see.
  viewPrinting: (selectedCardId) => set({ selectedCardId, paneCopy: null }),
  paneCopy: null,
  editCopy: (selectedCardId, paneFinish, entryId) =>
    set({ selectedCardId, paneFinish, paneCopy: { entryId } }),
  stopEditingCopy: () => set({ paneCopy: null }),
  // Decks opens on the gallery: a deck is something the reader picks, and reopening the last
  // one would be a decision made for them by the previous session.
  openDeckId: null,
  // Closing an editor remembers which deck it was, so the gallery it returns to can put the
  // caret back on that tile. Opening one leaves the note alone: it is consumed on arrival.
  // Closing or opening an editor also drops the deck row the card pane was anchored to: the
  // affordance it carries writes to a deck the reader can see, and with the gallery on screen
  // there is no editor to answer for the write or to re-read after a refusal. The card itself
  // stays open — the pane belongs to the reader, not to the view behind it.
  goldfish: null,
  setGoldfish: (goldfish) => set({ goldfish }),
  deckOnScreen: null,
  // A write that changes nothing is skipped, so an editor re-rendering on the same list wakes no
  // subscriber.
  showDeckOnScreen: (deckId, variant) =>
    set((s) =>
      s.deckOnScreen?.deckId === deckId && s.deckOnScreen.variant === variant
        ? s
        : { deckOnScreen: { deckId, variant } },
    ),
  clearDeckOnScreen: (deckId) =>
    set((s) => (s.deckOnScreen?.deckId === deckId ? { deckOnScreen: null } : s)),
  setOpenDeckId: (openDeckId) =>
    set((s) => ({
      openDeckId,
      // Opening or closing a deck puts any game on the board away — {@link AppState.goldfish}.
      goldfish: null,
      // And the picked set, for `setActiveView`'s reason one floor down: opening or closing an
      // editor is a navigation, and a deck's set is addressed by slots that mean nothing outside
      // the deck they were picked in.
      cardSelection: null,
      paneDeckContext: null,
      paneCopy: null,
      // Every navigation spends the return stack — see {@link AppState.paneReturns}.
      paneReturns: EMPTY_RETURNS,
      // Beside the context and for a sharper version of its reason: the flag is about a column
      // that only exists inside an editor, so carrying it across an open or a close would aim
      // the pane at a surface that is not on screen.
      paneFromDeckSearch: false,
      returnToDeckId: openDeckId === null ? s.openDeckId : s.returnToDeckId,
    })),
  // Nothing parked until a reader walks away from an open editor, and `setActiveView` is the
  // only thing that ever writes it — a park is a fact about a *view change*, and this setter is
  // never one. There is deliberately no path by which this is non-null while Decks is on screen:
  // arriving spends it, which is what stops a stale id reopening a deck two trips later.
  parkedDeckId: null,
  // No draft deck open until Draft & Packs' Build (or its *Continue building*) opens one; not
  // touched by `setActiveView` — see {@link AppState.draftDeckId}.
  draftDeckId: null,
  setDraftDeckId: (draftDeckId) =>
    set({
      draftDeckId,
      // Opening or closing the Draft view's editor is a navigation, `setOpenDeckId`'s reasons:
      // a picked set is addressed by slots of the deck it was picked in, and the card pane's
      // deck context names a row of a deck that is no longer on screen.
      cardSelection: null,
      paneDeckContext: null,
      paneCopy: null,
      paneReturns: EMPTY_RETURNS,
      paneFromDeckSearch: false,
    }),
  returnToDeckId: null,
  clearReturnToDeck: () => set({ returnToDeckId: null }),
  // Nothing pending until a shortcut somewhere else names a folder, and never again after the
  // page that answered it has read it — every launch starts on a page nobody was sent to. Both
  // actions write one field and have no opinion about the view, which is `openAllPrintings`'
  // shape below and deliberately *not* `setActiveView`'s: a hand-off that navigated on its own
  // would make the order this field depends on unstateable.
  pendingFolder: null,
  setPendingFolder: (pendingFolder) => set({ pendingFolder }),
  clearPendingFolder: () => set({ pendingFolder: null }),
  pendingSearchSet: null,
  // Two `set`s rather than one, so the navigation half stays `setActiveView`'s own and cannot
  // drift from it — and the hand-off second, because the first clears it.
  pendingSearchSort: null,
  showSetInSearch: (setCode, sort) => {
    useAppStore.getState().setActiveView("search");
    set({ pendingSearchSet: setCode, pendingSearchSort: sort ?? null });
  },
  clearPendingSearchSet: () => set({ pendingSearchSet: null, pendingSearchSort: null }),
  pendingCollectionQuery: null,
  // `showSetInSearch`'s two `set`s, for its reason: the view first, because it clears the second.
  showInCollection: (query) => {
    useAppStore.getState().setActiveView("collection");
    set({ pendingCollectionQuery: query });
  },
  clearPendingCollectionQuery: () => set({ pendingCollectionQuery: null }),
  // Nothing pending until a home-page press names one, and never again after the page that
  // answered it has read it — `pendingFolder`'s arrangement three times over. Each setter writes
  // one field and has no opinion about the view, so the order its caller depends on stays
  // statable: `setActiveView` first, the hand-off second.
  pendingReviewFilter: null,
  setPendingReviewFilter: (pendingReviewFilter) => set({ pendingReviewFilter }),
  clearPendingReviewFilter: () => set({ pendingReviewFilter: null }),
  pendingSettingsPanel: null,
  setPendingSettingsPanel: (pendingSettingsPanel) => set({ pendingSettingsPanel }),
  clearPendingSettingsPanel: () => set({ pendingSettingsPanel: null }),
  pendingOptimize: null,
  setPendingOptimize: (scope) => set({ pendingOptimize: scope }),
  clearPendingOptimize: () => set({ pendingOptimize: null }),
  pendingDeckFolder: null,
  // `showSetInSearch`'s two `set`s, for its reason — plus the deck a return to Decks brings back
  // from the park, which a folder asked for must not open over the gallery.
  showDeckFolder: (id) => {
    useAppStore.getState().setActiveView("decks");
    set({ openDeckId: null, pendingDeckFolder: id });
  },
  clearPendingDeckFolder: () => set({ pendingDeckFolder: null }),
  pendingSearchText: null,
  showTextInSearch: (text) => {
    useAppStore.getState().setActiveView("search");
    set({ pendingSearchText: text });
  },
  clearPendingSearchText: () => set({ pendingSearchText: null }),
  pendingSearchHandoff: null,
  showSearchHandoff: (handoff) => {
    useAppStore.getState().setActiveView("search");
    set({ pendingSearchHandoff: handoff });
  },
  clearPendingSearchHandoff: () => set({ pendingSearchHandoff: null }),
  pendingReveal: null,
  revealCard: (reveal) => {
    useAppStore.getState().setActiveView(reveal.scope);
    set({ pendingReveal: reveal });
  },
  clearPendingReveal: () => set({ pendingReveal: null }),
  printingsRequest: null,
  // One field, and that is the whole point — see the interface. Its predecessor wrote six in
  // this `set` because it was a navigation; a modal drawn over the app is not one, so nothing
  // here has an opinion about the view, the open card or the open deck behind it.
  openAllPrintings: (printingsRequest) => set({ printingsRequest }),
  closeAllPrintings: () => set({ printingsRequest: null }),
  cardOverlay: null,
  // One field, exactly like the pair above and for the same reason — see the interface. Nothing
  // here has an opinion about the open card: this write says *which question*, and the card it is
  // a question about is `selectedCardId`, which every opener already owns.
  openCardOverlay: (cardOverlay) => set({ cardOverlay }),
  closeCardOverlay: () => set({ cardOverlay: null }),
  // Nothing open until a reader presses a mover, and closed again by `setActiveView` on the way off
  // the page — see the interface.
  priceHistory: null,
  // One field, like `openAllPrintings` above: a popup drawn over the page is not a navigation, so
  // nothing here has an opinion about the view, the open card or the open deck.
  openPriceHistory: (priceHistory) => set({ priceHistory }),
  closePriceHistory: () => set({ priceHistory: null }),
  // No walk until a surface with a list of cards on it publishes one, and back to this the
  // moment that surface unmounts.
  cardWalk: NO_WALK,
  // **An empty walk is always the same object**, which is what makes clearing one that is
  // already clear free: zustand compares a subscriber's selected slice with `Object.is`, so a
  // fresh `{ label, stops: [] }` on every teardown is a new identity and re-renders whoever is
  // reading the walk — including the closed modal, which selects this field to decide nothing at
  // all. Collapsed here rather than at the call site so that it holds for every caller rather
  // than for the one that remembered — and the label goes with the stops, because a walk with no
  // stops has no list to name.
  //
  // Deliberately not cleared in `setOpenDeckId` or `setActiveView` beside `paneDeckContext`:
  // those two are *navigations*, and this is a fact about what is drawn, which only the surface
  // drawing it knows. A second writer would be a second place for the two to disagree.
  setCardWalk: (walk) => set({ cardWalk: walk.stops.length === 0 ? NO_WALK : walk }),
  // The docked search column's walk — `cardWalk`'s rules, one field along.
  deckSearchWalk: NO_WALK,
  setDeckSearchWalk: (walk) => set({ deckSearchWalk: walk.stops.length === 0 ? NO_WALK : walk }),
  // **The one empty stack, for `NO_WALK`'s reason exactly**: this field is selected by the card
  // modal on every render, and a fresh `[]` per clear would be a new identity and a re-render of
  // the modal for every card anybody opens anywhere in the app.
  paneReturns: EMPTY_RETURNS,
  // **Spelled out rather than calling `openCardFromDeck`/`setSelectedCardId`**, because both of
  // those clear this stack — see the interface. The five fields written for each kind of stop are
  // those two openers', field for field, and the pair of them is what `step` in
  // `CardDetailModal` chooses between when the *reader* is the one moving.
  leaveRemovedCard: (leaving, to) =>
    set((s) => ({
      selectedCardId: to === null ? leaving.cardId : to.cardId,
      paneDeckContext: to?.deck ?? null,
      // The copy was on the card being left, which is the whole of why the reader is leaving it.
      paneCopy: null,
      cardOverlay: null,
      paneFromDeckSearch: false,
      paneFinish: null,
      paneReturns: [...s.paneReturns, leaving],
    })),
  returnToRemovedCard: () =>
    set((s) => {
      const back = s.paneReturns[s.paneReturns.length - 1];
      if (back === undefined) return {};
      const rest = s.paneReturns.slice(0, -1);
      return {
        selectedCardId: back.cardId,
        paneDeckContext: back.deck,
        paneCopy: null,
        cardOverlay: null,
        paneFromDeckSearch: false,
        paneFinish: null,
        paneReturns: rest.length === 0 ? EMPTY_RETURNS : rest,
      };
    }),
  // The opening values, and the argument for each, are `@/features/transfer/prefs`'s — the
  // phone face holds the same answers without this store and opens on the same ones.
  exportPrefs: INITIAL_EXPORT_PREFS,
  setExportPrefs: (surface, prefs) =>
    set((s) => ({ exportPrefs: { ...s.exportPrefs, [surface]: prefs } })),
  // `@/features/transfer/prefs` again: the sentinel condition, and why nothing converts it.
  importDefaults: INITIAL_IMPORT_DEFAULTS,
  setImportDefaults: (importDefaults) => set({ importDefaults }),
}));
