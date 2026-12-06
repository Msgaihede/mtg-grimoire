/**
 * The card detail modal — the host that assembles the three columns, the header, the action row
 * and the step chevrons into one `Dialog`.
 *
 * **Mounted once, for the life of the app, and opened by a store field.** `selectedCardId` is the
 * flag; every surface that opens a card already writes it, and this is the only thing that draws
 * one. That is what replaces three mounts of the docked pane with one modal, and it is why
 * nothing here takes a card as a prop.
 *
 * ## The four rungs, and where each one is measured
 *
 * Spec §2.1 folds the *panel* at 640 / 900 / 1200, measured on `@container/card` — which
 * `Dialog`'s `container` prop puts on the panel. Everything inside this file queries that
 * container; the **panel's own size** cannot, and that is {@link PANEL_SIZE}'s whole paragraph.
 *
 * ## The printing picker means two different things, decided by one fact
 *
 * **With a deck row behind the modal it *swaps*** — `useDeck.swapPrinting`, the same write
 * `AllPrintingsDialog`'s tiles press, so picking `Beta` out of the dropdown and picking it off the
 * wall change the deck the same way. That reverses this file's own note, which said the picker
 * browses and that `AllPrintingsDialog` is where a swap lives: browsing left `paneDeckContext` on
 * the printing the deck still played while the panel drew another one, which is half of what a
 * reader reports as the modal going out of sync with itself.
 *
 * **With no deck row it browses** — `viewPrinting`, exactly as before. On the search, collection,
 * wishlist and tags walls there is no row to rewrite, and a picker that invented a deck write on a
 * surface with no deck would be worse than one that only looks.
 *
 * ## The three things this host owns *for* `CardModalArt`, and why each is here
 *
 * That column is presentational — no store, no query — so three facts it draws have to arrive as
 * props, and all three were lost for a wave when the docked pane was deleted:
 *
 * * **The foil seed.** `paneFinish` is what a collection tile and the deck editor's search panel
 *   write when the copy a reader pressed *is* a foil; without it a foil tile opened plain. Read
 *   here, handed over as `openedAs`.
 * * **The meld relations**, from `ipc.cardMeldParts` — a query, so it cannot live in that file.
 * * **Which counterpart's picture is up** ({@link Body}'s `melded`), which has to be *here*
 *   rather than in the column that draws the picture, because the panel's artist credit names the
 *   illustrator whose art is on screen and that credit is drawn down in the action row. See
 *   {@link artistOf}.
 *
 * **The seam runs the other way once**, and it is the same argument as the credit's: the column
 * owns the foil *view*, and the finish on screen is a fact the rail's `Open on …` row needs and
 * cannot see from where it is drawn. So `onPickFinish` is heard here on **every** press rather
 * than only where there is a deck row to write — {@link Body}'s `viewedFinish`. A host that heard
 * only the write half cost the collection and the wishlist their link's finish entirely, which is
 * what was reported on 2026-09-10.
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { CardMenuRefusal } from "@/features/card/CardMenuRefusal";
import { RECENT_CARDS_ROOT } from "@/features/home/keys";
import { Dropdown } from "@/components/Dropdown/Dropdown";
import { Dialog, type DialogFlanks } from "@/components/Dialog";
import { useContextMenu } from "@/components/menu/useContextMenu";
import { DEFAULT_VARIANT, useDeck } from "@/features/decks/useDeck";
import { deckDetailQuery } from "@/features/decks/deckQuery";
import { inDeckByOracle } from "@/features/decks/inDeck";
import { useDeckFolders } from "@/features/decks/useDeckFolders";
import { useDecks } from "@/features/decks/useDecks";
import { sameDeckSlot } from "@/features/decks/deckWalk";
import { departureFrom, useReturnToRemovedCard, type PaneDeparture } from "./cardReturn";
import { LabelSwatch } from "@/features/decks/LabelColorPicker";
import type { DropdownOption } from "@/components/Dropdown/types";
import { deckCustodyRefusal } from "@/features/collection/entryFences";
import { useCollectionFolderList } from "@/features/collection/useCollectionFolders";
import { useCopyFinish, useCopyPrinting } from "@/features/collection/useCopyWrites";
import { withTag } from "@/features/decks/deckTags";
import { EntryTagsEditor } from "@/features/entryTags/EntryTagsField";
import { parseEntryTags } from "@/features/entryTags/entryTags";
import type { EntryTagsRef } from "@/features/entryTags/useEntryTags";
import { sweep } from "@/features/transfer/export/scope";
import { MENU_CONDITION } from "@/lib/conditions";
import { listedFinish, parseFinishes, recordableFinishes, type Finish } from "@/lib/finish";
import { FOCUS } from "@/lib/focus";
import {
  ipc,
  ipcError,
  type CardDetail,
  type CollectionRow,
  type DeckFinish,
  type DeckVariant,
  type EntryChange,
  type LabelColor,
  type MeldRelation,
  type WishRow,
} from "@/lib/ipc";
import { PRESS } from "@/lib/motion";
import { notify } from "@/lib/notifications";
import { sortOptions } from "@/lib/options";
import { pricesAsOf } from "@/lib/prices";
import { useAppStore, type CardWalkStop } from "@/lib/store";
import { useMarketplace } from "@/lib/useMarketplace";
import { cn } from "@/lib/utils";
import { refreshCardSearches } from "@/lib/searchMarks";
import { ACTION, ACTION_PRIMARY } from "./actionButtons";
import { copyFinish, copyOption, finishRefusal } from "./copyEdit";
import { seededFinish } from "./finishChoice";
import { ownsArrowKeys } from "./arrowKeys";
import {
  buildCardMenu,
  useOptionalAddCardToDeck,
  type CardMenuDeps,
  type FinishPick,
} from "./cardMenu";
import { cardDetailKey } from "./cardDetailKey";
import { cardHoldingsKey, cardPrintingsKey } from "./cardKeys";
import { useHoldingsFreshness } from "./useHoldingsFreshness";
import { CardModalArt } from "./CardModalArt";
import { CardModalControls } from "./CardModalControls";
import { CardModalPrintings } from "./CardModalPrintings";
import { CardModalRail, type RailAction, type RailCounts } from "./CardModalRail";
import { CardModalTitle } from "./CardModalTitle";
import { useCardModalScope, type CardModalScope } from "./cardModalScope";
import { StepChevron } from "./StepChevron";
import { useCardMenuDeps } from "./useCardMenuDeps";

/**
 * The panel's size per rung — **viewport queries, at the one site in this feature where that is
 * the right question.**
 *
 * ## Why this cannot be a container query
 *
 * `Dialog`'s `container` prop puts `@container/card` on **this same element**. A container query
 * is a question a descendant asks about its container's size, so `@min-[640px]/card:w-…` written
 * here would be the panel asking about its own width in order to decide its own width — circular,
 * and it resolves to nothing. Every other fold in this file is inside the panel and is therefore
 * a legitimate container query; this one is not, and no amount of spelling fixes that.
 *
 * The alternative Task 10 offered — declare the container on a wrapper *outside* the panel — was
 * refused: `Dialog` owns the panel and its header, both fold on the same measurement, and a
 * container declared outside the panel would be measuring the scrim's whole grid area rather than
 * the panel. That is the window with extra steps.
 *
 * ## Why the window is the honest subject here
 *
 * `packages/ui/lib/viewports.ts` demands a reason at the site of any viewport branch, and spec §2.3
 * already licensed one for the scrim: the scrim is `fixed inset-0`, so it **is** the window, and
 * how big a panel to ask for out of that glass is a question about the glass. All three folds are
 * spelled out whole — Tailwind scans source text for whole class names and an interpolated one
 * emits no rule at all — and all three are `min-[…]`, which is not a style choice; see
 * {@link PANEL_SIZE}. 640 is the same fold `Dialog`'s own `p-0 sm:px-6 sm:py-[max(1.5rem,5vh)]`
 * uses, spelled the other way because that file has no arbitrary *variant* on padding to be
 * out-ordered by — an arbitrary **value** behind a named variant, which is what the scrim's
 * vertical inset is, is a different thing and orders fine.
 *
 * ## The two clamps are what keep the inside honest
 *
 * These are *requests*. `Dialog`'s panel carries `max-w-full` and `max-h-full`, so at a 900px
 * window the 1060px asked for here is clamped to whatever the scrim's column leaves — and the
 * container queries inside then measure that **real** width. So the columns fold on the panel
 * they are actually in rather than on the size it asked to be, which is exactly the property
 * spec §2.1 wanted and the reason mixing the two mechanisms is safe rather than merely tolerable.
 *
 * ## `cn` is `twMerge`, so this string was checked
 *
 * Six classes, three widths and three heights, every one at a **different** variant (`w-full`,
 * `min-[640px]:`, `min-[900px]:`, `min-[1200px]:`). Two widths at one variant would silently
 * collapse to the last; these do not. Note that `twMerge` was never the failure here — it kept
 * all four widths, and the CSS cascade then picked the wrong one. See {@link PANEL_SIZE}.
 */
/**
 * **Every rung is an arbitrary `min-[…]` variant, and mixing in a named one silently breaks all
 * of them.** Measured in the shipped window on 2026-09-03: with `sm:` spelling the 640 rung, the
 * panel drew **764px at a 2560px viewport** — the 900 and 1200 rungs never applied at any width.
 *
 * Tailwind v4 emits arbitrary `min-[…]` variants as one group, correctly sorted ascending, and
 * named breakpoints (`sm:`, `lg:`) as a **later** group. So at 2560px all three media queries
 * matched and the last one in source order won, which was `sm:`. The positions in the emitted
 * sheet: the `(width >= 900px)` block at 84141, `(width >= 1200px)` at 84306, and
 * `width: 47.75rem` at **84628** — after both.
 *
 * **No suite here can see it.** jsdom has no layout engine, so a test asserting these classes are
 * present passes either way; all four were, and one of them always won. The rule is therefore not
 * "prefer arbitrary variants" but **"never mix the two families on one property"** — a named
 * variant added to this string later re-breaks it exactly as invisibly.
 */
/**
 * **The heights are floors rather than sizes, and the artboard numbers are what they floor at.**
 *
 * They were fixed heights until 2026-09-03, which is a decision about the *panel* being made in a
 * file that cannot see the content: measured live at 2560×1392, the 1200 rung's `h-[50rem]` sat
 * the panel at y=296 with **~590px of window unused**, while the art column wanted 666px against
 * the 614px the panel left it — 52px of overflow, drawn as a scrollbar down the picture. A card
 * is the one thing in this app a reader opens *to look at*, so a tall monitor spending its height
 * on glass and then clipping the card is the arrangement backwards.
 *
 * So: `h-auto` from the 640 rung up, with the rung's own number as a `min-h`. On a tall window
 * the panel grows to whatever the columns need and the art column stops scrolling; on a short one
 * it is `Dialog`'s `max-h-full` that decides, exactly as before.
 *
 * **`min(…, 100%)` and never a bare `min-h`, and this is the trap rather than a flourish.** CSS
 * resolves `min-height` **after** `max-height`, so a bare `min-h-[50rem]` beats `max-h-full`: at a
 * 700px window the panel would draw 800px, centred, with its action row off the bottom of the
 * glass where neither pointer nor wheel reaches it — which is the exact failure `packages/ui/CLAUDE.md`
 * makes a rule of and `Dialog` documents at its own site. `100%` is the grid area the scrim's
 * `grid-rows-[minmax(0,1fr)]` bounds, so the floor can never ask for more window than there is.
 *
 * **The other half is `flex-auto` on the two boxes below**, and neither works without the other:
 * a `flex-1` child is `flex-basis: 0%`, so in an auto-height column it contributes *nothing* to
 * its parent's content height and the panel would sit at its floor at every window size — the fix
 * present, and the measurement unchanged. See {@link Body}'s two `flex-auto`s.
 */
/**
 * The panel's ceiling from the 640 rung up: **825px, or 80% of the window when that is less.**
 *
 * **Not on the phone rung, and that is the point of the variant.** Below 640 the panel is
 * full-bleed by design — `Dialog`'s own `p-0`, a 16px inset and rounded corners on a 358px panel
 * being chrome nobody chose — so a ceiling there would put the glass back and undo exactly that.
 * The cap belongs to the widths where the panel is a card floating over something.
 *
 * **The shell grew a ceiling of its own on 2026-09-08 and this one still binds, which is not an
 * accident of ordering.** `Dialog`'s scrim is `sm:py-[max(1.5rem,5vh)]`, so above the fold every
 * dialog in the app is clamped to 90vh — but it says that as an **inset** rather than as a
 * `max-h` on the panel, precisely so it cannot enter the cascade against this line. Had it been a
 * `sm:max-h-…`, Tailwind's named-variant group is emitted *after* the arbitrary `min-[…]` one
 * (the trap {@link PANEL_SIZE} opens with), so the shell would have replaced this ceiling at every
 * width ≥640 without a word. As an inset the two compose: `min(825px,80vh)` is tighter than 90vh
 * at every window, so it is still the one that decides and every figure below is unmoved.
 *
 * **It is also the ceiling the floors below are written against.** `min-height` beats
 * `max-height` in the cascade, so a floor above this cap would win and the ceiling would read as
 * a suggestion: the 640 rung's own floor was `52.5rem` — 840px — which is 15px over it. Every
 * floor therefore carries the same two terms, and none of them can outrank this.
 *
 * The `100%` those floors used to carry is gone rather than kept beside `80vh`: the scrim's
 * column is `100vh` less its vertical inset, so `80vh` is the tighter of the two for any window
 * taller than 240px and the term it replaces could never have been the binding one.
 *
 * **Exported for `PriceHistoryDialog`**, the one other panel drawn in this modal's shape: it takes
 * this ceiling rather than spelling its own, so the two popups cannot come to disagree about how
 * much glass to leave.
 */
export const PANEL_MAX_H = "min-[640px]:max-h-[min(825px,80vh)]";

const PANEL_SIZE =
  "w-full h-full " +
  "min-[640px]:w-[47.75rem] min-[640px]:h-auto min-[640px]:min-h-[min(52.5rem,80vh,825px)] " +
  "min-[900px]:w-[66.25rem] min-[900px]:min-h-[min(47.5rem,80vh,825px)] " +
  "min-[1200px]:w-[77.5rem] min-[1200px]:min-h-[min(50rem,80vh,825px)] " +
  PANEL_MAX_H;

/**
 * Whether the window has room for `Dialog`'s flank columns — spec §2.1's "chevrons as flanks at
 * `@[900px]/card` and above, the action row's left corner below that".
 *
 * **A viewport query and not a container one, and it is forced rather than chosen.** The flanks
 * are drawn in two columns the **scrim** reserves (`Dialog`'s `FLANK_COLUMNS`), and the scrim is
 * `fixed inset-0` — there is no container to ask, and `flanks` is a prop rather than a class, so
 * the decision has to be made in JavaScript before the panel exists. It is the same subject
 * {@link PANEL_SIZE} argues for one paragraph up: how much glass is either side of the panel.
 *
 * **Passing `flanks` unconditionally would be wrong below that width, not merely wasteful.** The
 * scrim's columns are 3.5rem each — 112px taken off the glass either side of a panel that is
 * already asking for most of it — and the chevrons would be *outside* the window, which is the
 * failure `DialogProps.flanks` documents at its own site.
 *
 * ## 1062, which is the 900 rung plus what the flanks themselves take
 *
 * **The question is not "is the window 900 wide" but "is a *flanked* panel still three columns"**,
 * and until 2026-10-03 this asked the first. The flanks are bought off the panel: 3.5rem of
 * `FLANK_COLUMNS` and 1.5rem of the scrim's `sm:px-6` either side is 160px, and the container
 * query inside reads the panel's **content** box, which is a further 2px in for `sm:border`. So a
 * flanked panel reaches `@min-[900px]/card` at a 1062px window and not before — and from 900 to
 * 1061 this drew flanks *and* the two-column rung, the one pairing spec §2.1's table does not
 * have: two columns keep the pair in the action row, three hang it off the panel.
 *
 * That band holds the desktop's own 1024×700 floor, and the two-column rung was drawn for a panel
 * 840px tall. Its second row is `auto` — the rail at its full height — beside a `minmax(0,1fr)`
 * row for everything else, so on a short panel the rail takes the grid whole. Measured in the
 * shipped window at 1024×700 (debug build, the real frame resized): an 864px panel, rows
 * `0px 418px`, the printings column **0px** tall and the rail's foot 26px over the action row.
 * The 2px is measured too, in Chromium over the light app's fake: at 1060×700 the panel was
 * exactly 900 border-box and still two columns. `docs/reference/frontend-design.md` has the
 * table, before and after.
 *
 * Unflanked, the same window gives the panel 976px and the three-column rung, with the pair in
 * the action row where a narrow panel has always kept it. **So a desktop window never draws the
 * two-column rung at all**: unflanked it needs a window under 950, flanked one under 1062, and
 * the floor is 1024 with flanks starting here.
 *
 * **The three terms are `Dialog`'s and this restates them**, which is the cost of a decision that
 * has to be made before the panel exists. `CardDetailModal.test.tsx` pins the threshold from both
 * sides and the three classes it is the sum of, so a change to any of them goes red there.
 *
 * `useSyncExternalStore` and a fresh `matchMedia` per read, for two reasons: `packages/ui/CLAUDE.md`
 * forbids `setState` inside an effect, and a module-level `MediaQueryList` would be built against
 * whatever `matchMedia` was at import time — which under jsdom is before any test has stated a
 * width.
 */
const FLANK_ROOM = "(min-width: 1062px)";

function subscribeFlankRoom(onChange: () => void): () => void {
  const query = window.matchMedia(FLANK_ROOM);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function hasFlankRoom(): boolean {
  return window.matchMedia(FLANK_ROOM).matches;
}

function useFlankRoom(): boolean {
  return useSyncExternalStore(subscribeFlankRoom, hasFlankRoom);
}

/**
 * Who drew the side on screen, falling back to the card's own credit.
 *
 * **Lifted verbatim from `CardDetailPane`** rather than rewritten, because that file was deleted
 * with the dock on 2026-09-03 and this is the one piece of it the credit depends on. `melded`
 * wins outright
 * rather than falling back to the open card: while a melded card's picture is up, the open card's
 * illustrator is not the one being credited, and a fallback that reached for it would print a
 * name that is wrong rather than missing.
 *
 * **The `melded` argument is wired, and that is a licence condition rather than a nicety.** The
 * two halves of a meld are not always the same artist — which is the whole reason `MeldRelation`
 * carries one at all — so while the melded card's picture is up, the open card's illustrator is
 * the *wrong* name under the right art, and Scryfall's usage rules require the artist to be
 * identifiable wherever the art is shown. It was passed a literal `null` for the wave the meld
 * control was missing; `null` — a relation whose printing has left `cards` — still draws no
 * credit, which is the honest answer for a frame that is also drawing no picture.
 *
 * **Exported for `PriceHistoryDialog` and `NewPrintingDialog`** (issues #515 and #514), which
 * each draw this modal's art column and therefore owe the same credit under it — one rule for
 * whose name goes under the picture, not three.
 */
export function artistOf(
  card: CardDetail,
  face: number,
  melded: MeldRelation | null,
): string | null {
  if (melded !== null) return melded.artist;
  return card.faces[face]?.artist ?? card.artist;
}

/** The condition a one-press add records — **`MENU_CONDITION` itself now, rather than a third
 *  spelling of what it holds.** It said `"NM"`, on the argument that something has to choose and
 *  an unmarked card is assumed Near Mint everywhere else in this app; schema v35 gave the column
 *  a grade that means "the reader did not say", so a menu chooses nothing and the assumption is
 *  gone with the need for it. The quick-add popup is still there for a copy whose grade the
 *  reader knows. Pointed at the constant because two literals holding one decision drift the
 *  first time either moves — which is `useDeck`'s rule at the app's other one-press add. */
const MODAL_CONDITION = MENU_CONDITION;

/** The two lists the modal draws a stepper of its own on, by the root each is cached under. */
type StepperList = "collection" | "wishlist";

/** The rows behind the modal's owned or wished stepper — every printing of the oracle card, which
 *  the panel narrows to the one it is open on. */
const stepperRowsKey = (list: StepperList, oracleId: string | null) =>
  [list, "card", oracleId] as const;

/**
 * One press of the owned or wished stepper (issue #1167): the number the reader asked for and the
 * printing it was asked of. **No row id**, because which row the press lands on is decided when
 * the write runs rather than when the button was pressed — see `stepperRows`.
 */
interface StepPress {
  cardId: string;
  oracleId: string;
  quantity: number;
}

/**
 * The rows of one printing as the cache holds them **now** — read inside the write rather than at
 * the press, which is the whole of issue #1167's second half.
 *
 * The presses are queued (`scope` on both mutations), and each one's `onSuccess` waits for these
 * rows to be re-read before the next one starts. So a press made while an add was still on its way
 * finds the row that add made and steps it, where an id taken at the press was `null` and the
 * press added again: `collectionAdd(1)` then `collectionAdd(12)` for a typed "12" was 13 copies.
 */
function stepperRows(
  queryClient: QueryClient,
  list: StepperList,
  { cardId, oracleId }: StepPress,
): { id: number }[] {
  const rows = queryClient.getQueryData<PrintingRow[]>(stepperRowsKey(list, oracleId));
  return rowsOfPrinting(rows, cardId);
}

/** What {@link rowsOfPrinting} reads off a collection or wishlist row. `artCardId` is the
 *  wishlist's alone, so a collection row matches on `cardId` and nothing else. */
interface PrintingRow {
  id: number;
  cardId: string | null;
  artCardId?: string | null;
}

/**
 * The rows the modal's stepper and stack tags address for the printing it is open on — **a row
 * of that printing, or an any-printing wish drawn as it** (issue #1560).
 *
 * An any-printing wish has no `cardId` of its own: the wall opens it as its `artCardId`, the
 * newest printing of its oracle card (`WishlistGrid`'s `toTile`). Matched on `cardId` alone, the
 * modal found no row behind that tile — the stepper read 0 beside a rail saying `Wished 3`, and
 * `+` added a second, pinned wish at the root next to the untouched one.
 *
 * **On `artCardId` rather than on the oracle**, because a wish of another printing of the same
 * card is a tile of its own: matching every `cardId === null` row of the oracle would put the
 * any-printing wish behind that printing's stepper too, and a pinned wish opened there would
 * meet the many-rows refusal for a wish it is not. A pinned wish and an any-printing one both
 * drawn as this printing are two rows, and the modal says so rather than choosing — the same
 * answer as one printing wished in two folders.
 */
function rowsOfPrinting<Row extends PrintingRow>(
  rows: readonly Row[] | undefined,
  cardId: string,
): Row[] {
  return (rows ?? []).filter(
    (row) => row.cardId === cardId || (row.cardId === null && row.artCardId === cardId),
  );
}

/**
 * Wait for {@link stepperRows}' read to land after a write — the in-flight refetch `settle` just
 * started if there is one (`cancelRefetch: false`), so this is never a second round trip.
 *
 * `refetchType: "all"` because the queue outlives the panel: a reader who presses `+` three times
 * and walks to the next card has left this read without an observer, and an inactive read is one
 * `invalidateQueries` would otherwise only mark — handing the press still queued behind it the rows
 * from before its predecessor's write.
 */
const stepperRowsLanded = (queryClient: QueryClient, list: StepperList, oracleId: string) =>
  queryClient.invalidateQueries(
    { queryKey: stepperRowsKey(list, oracleId), exact: true, refetchType: "all" },
    { cancelRefetch: false },
  );

/** The refusal a stepper press gets on a printing held in more than one row — said at the press,
 *  and again by the write in the rare case a row arrived between the two. */
const manyRowsRefusal = (rows: number, list: StepperList) =>
  `You have this printing in ${rows} rows. Open your ${list} to change one.`;

/** The stack-tag field the modal draws — see {@link stackTags}. */
interface StackTags {
  target: EntryTagsRef;
  tags: readonly string[];
  /** Set when the field is drawn but takes no edit, and says why. */
  disabledHint?: string;
}

/**
 * Which stack's tags the modal shows, and whether it may change them (issue #1398) — or `null`
 * on a surface, or for a printing, with no stack to tag.
 *
 * **The collection's tags follow `Edit`.** A collection card opens read-only, and its tags do
 * too: drawn, so a reader can see what the copy wears, but disabled until `Edit` names the one
 * row a write would land on. With several stacks of the printing on the wall's tile the field
 * shows every tag any of them wears, still disabled — the modal will not choose a row for the
 * reader, `Edit`'s own rule.
 *
 * **The wishlist has no `Edit`**, and its controls write where they stand — the stepper is a
 * write the moment it is pressed. So a printing wished once has a field that writes; one wished
 * in several folders has no one stack to write to, and says where to tag one instead.
 *
 * Every other surface is a card rather than a stack, and draws nothing.
 */
function stackTags(
  scope: CardModalScope,
  copyRow: CollectionRow | null,
  editableRows: readonly CollectionRow[],
  wishedRows: readonly WishRow[],
): StackTags | null {
  const union = (rows: readonly { tags: string }[]) =>
    rows.reduce<string[]>(
      (all, row) => parseEntryTags(row.tags).reduce((acc, tag) => withTag(acc, tag) ?? acc, all),
      [],
    );
  if (scope.surface === "collection") {
    if (scope.copy !== null) {
      return copyRow === null
        ? null
        : { target: { kind: "collection", id: copyRow.id }, tags: parseEntryTags(copyRow.tags) };
    }
    const [first] = editableRows;
    if (first === undefined) return null;
    return {
      target: { kind: "collection", id: first.id },
      tags: union(editableRows),
      disabledHint:
        editableRows.length === 1
          ? "Press Edit to change this stack's tags."
          : `Tags from ${editableRows.length} stacks. Press Edit and pick one to change its tags.`,
    };
  }
  if (scope.surface === "wishlist") {
    const [first] = wishedRows;
    if (first === undefined) return null;
    if (wishedRows.length === 1) {
      return { target: { kind: "wishlist", id: first.id }, tags: parseEntryTags(first.tags) };
    }
    return {
      target: { kind: "wishlist", id: first.id },
      tags: union(wishedRows),
      disabledHint: `On your wishlist ${wishedRows.length} times. Right-click one there to change its tags.`,
    };
  }
  return null;
}

/**
 * Remember each card the modal opens, for the home page's **Recently viewed** strip.
 *
 * **Here because this is the one place a card is opened**: every surface that opens one writes
 * `selectedCardId`, and this modal is the only thing that draws it — so one effect covers the
 * search, the collection, a deck, the printings wall and a step along the chevrons, with no
 * opener learning a new call.
 *
 * **Once per distinct card, and the ref is what makes it once.** `StrictMode` runs a mount effect
 * twice in development, and a second `record_recent_card` for the same id would be harmless to the
 * list (it moves to the front of where it already is) but is a write nobody made. The ref survives
 * that double run; it is cleared when the modal closes, so opening the same card again later is a
 * new open and moves it to the front again.
 *
 * **A failure is ignored, silently, and on purpose** — `ipc.recordRecentCard`'s own note: a sync
 * holding the write connection answers BUSY, and what that costs is one tile on the home page. The
 * call is made inside a promise so a throw of any kind lands in the one handler that drops it rather
 * than in the render. On success the strip's root is invalidated, which is the whole of what keeps
 * it fresh — see `features/home/keys.ts`.
 *
 * No state is set here: the effect only talks to the backend and the cache.
 */
function useRecentCardRecorder(cardId: string | null): void {
  const queryClient = useQueryClient();
  const recorded = useRef<string | null>(null);
  useEffect(() => {
    if (cardId === null) {
      recorded.current = null;
      return;
    }
    if (recorded.current === cardId) return;
    recorded.current = cardId;
    void Promise.resolve()
      .then(() => ipc.recordRecentCard(cardId))
      .then(
        () => queryClient.invalidateQueries({ queryKey: RECENT_CARDS_ROOT }),
        () => undefined,
      );
  }, [cardId, queryClient]);
}

/**
 * A counter that moves on every render whose `signal` differs from the last one — the shape
 * `DialogProps.caretPulse` asks for, out of any number of things that can each drop the caret.
 *
 * **A count of changes rather than arithmetic over the inputs** (issue #1559). The pulse used to be
 * `returnDepth * 2 + (room ? 1 : 0)`, and every input folded in by hand is another chance for
 * two changes landing in one render to sum to nothing — a removal that steps the reader on moves
 * the depth *and* the card, an undo moves them in opposite directions. Comparing a joined key
 * re-arms on any change at all, so nothing has to be weighed against anything else.
 *
 * Written during render, as `shown` is, so the pulse moves in the same commit as whatever
 * unmounted the control under the caret — an effect would leave the settle armed a render late.
 */
function useChangePulse(signal: string): number {
  const [seen, setSeen] = useState({ signal, pulse: 0 });
  if (seen.signal === signal) return seen.pulse;
  const next = { signal, pulse: seen.pulse + 1 };
  setSeen(next);
  return next.pulse;
}

export function CardDetailModal() {
  const cardId = useAppStore((s) => s.selectedCardId);
  const setSelectedCardId = useAppStore((s) => s.setSelectedCardId);
  useRecentCardRecorder(cardId);
  const openCardFromDeck = useAppStore((s) => s.openCardFromDeck);
  const openCardFromDeckSearch = useAppStore((s) => s.openCardFromDeckSearch);
  const viewWalk = useAppStore((s) => s.cardWalk);
  const deckSearchWalk = useAppStore((s) => s.deckSearchWalk);
  const fromDeckSearch = useAppStore((s) => s.paneFromDeckSearch);
  // **What stacks over this panel**, and the only thing the shell needs to know to take its
  // caret back: the four rail overlays and the printings modal are every layer that can stand
  // on top of the card modal. A boolean rather than the values, so a *change between two
  // overlays* — Legality to Card text, where the caret never reaches `<body>` — is not a re-take.
  const stackedOverlay = useAppStore((s) => s.cardOverlay);
  const stackedPrintings = useAppStore((s) => s.printingsRequest);
  const stacked = stackedOverlay !== null || stackedPrintings !== null;
  const scope = useCardModalScope();
  const { marketplace } = useMarketplace();
  /**
   * **Which list the open card is walked along** (issue #1672): the deck editor's docked search
   * column when the card was opened from it, and the active view's walk otherwise.
   *
   * The desk and the column are on screen together and publish two walks, so a card opened out of
   * the column used to find no stop on the desk's walk — every stop there is a deck row — and got
   * no chevrons and no arrow keys. `paneFromDeckSearch` is the store's own record of that press,
   * set by one opener and cleared by every other, so it is the exact question rather than a guess
   * from which walk happens to hold the printing. A deck slot always wins: a card opened out of a
   * deck row steps the desk, whatever the column holds.
   */
  const viaDeckSearch = fromDeckSearch && scope.deck === null;
  const walk = viaDeckSearch ? deckSearchWalk : viewWalk;

  /**
   * The card the panel is *drawing*, which outlives the flag by the length of the exit.
   *
   * `Dialog` keeps the panel mounted while it fades, and `open` is already false on the render
   * that starts the fade — so a body rendered straight off `selectedCardId` would blank the
   * modal for the whole of its own exit. Held in state and only ever moved to a **non-null** id,
   * which is the entire rule: a close leaves the last card on screen, and an open replaces it.
   *
   * Written during render rather than in an effect, which is React's own answer for state that
   * follows a prop and is what the docked pane's face reset did before this file inherited it —
   * an effect would paint one frame of the previous card under the new card's name.
   */
  const [shown, setShown] = useState(cardId);
  if (cardId !== null && cardId !== shown) setShown(cardId);

  const card = useQuery({
    // **The entry every other card surface is served out of** — see {@link cardDetailKey}. The
    // four overlays the rail opens mount an observer on this same key, so opening one is a
    // cache read rather than a round trip.
    queryKey: cardDetailKey(shown, marketplace.id),
    queryFn: shown === null ? skipToken : () => ipc.cardDetail(shown, marketplace.id),
  });

  /**
   * The card's own close, published upward by {@link Body} — the one that hands the caret back to
   * whatever opened the modal before it clears the card.
   *
   * Read through a ref rather than rebuilt here because what it does is not reconstructible from
   * outside: it holds the element the body stashed on mount. `close` below is the fallback for
   * the window between this component's render and the body's mount effect — a window no press
   * can land in, and a close that merely forgot the caret is the right thing to do in it rather
   * than a throw.
   */
  const closeRef = useRef<(() => void) | null>(null);
  const close = useCallback(() => setSelectedCardId(null), [setSelectedCardId]);
  const dismiss = useCallback(() => (closeRef.current ?? close)(), [close]);

  /**
   * Where the open card sits on the walk, or `-1` — `AllPrintingsDialog`'s arithmetic, and the
   * two kinds of stop are told apart the only way each list can be addressed.
   *
   * A deck row goes through `sameDeckSlot`, because a deck can hold one printing in two piles and
   * in two finishes and all five parts of the grain are what tell those rows apart. Everything
   * else goes through `cardId`, and the `stop.deck === null` half is not decoration: without it a
   * card opened from the deck editor's docked search panel — which has no slot — would find *the
   * deck's* row for the same printing and start arrow-stepping the desk from a surface that is
   * not the desk.
   *
   * ## The plain arm is two tries, and the second one is the whole of issue "detached modal"
   *
   * **A different printing of a card is the same entry in the list it was opened from.** Picking
   * one out of `AllPrintingsDialog` writes a `selectedCardId` the walk has never heard of — the
   * wall published the printing *it* drew — so a lookup by `cardId` alone answered `-1`, both
   * chevrons vanished, and the modal had quietly lost its place in the list behind the scrim.
   * Measured in the shipped window on 2026-09-03: `indexOfSelected: -1`, zero chevrons rendered.
   * `AllPrintingsDialog` is the working example of the other answer — it anchors on the card it
   * was *opened* on, which does not move while a reader browses printings — and the oracle id is
   * that same anchor expressed as a fact about the card rather than as a remembered argument.
   *
   * **Exact first, and that order is load-bearing rather than defensive.** A wall searched with
   * `collapse: false` lists several printings of one card as separate stops, so an oracle-only
   * match would land the reader on the first of those — a chevron pair that walks from a card
   * they are not on. The oracle arm is reached only when no stop *is* the open printing.
   *
   * `CardWalkStop.oracleId` is non-null by construction (a printing with no oracle id is not a
   * stop), so the fallback needs no lookup of its own; the open card's own id comes off the
   * detail this component already has in hand, and is `null` only for the length of that read.
   */
  const stops = walk.stops;
  const deckSlot = scope.deck;
  const shownOracle = card.data?.oracleId ?? null;
  const at = useMemo(() => {
    if (shown === null) return -1;
    if (deckSlot !== null) {
      return stops.findIndex((stop) => stop.deck !== null && sameDeckSlot(stop.deck, deckSlot));
    }
    const exact = stops.findIndex((stop) => stop.deck === null && stop.cardId === shown);
    if (exact !== -1 || shownOracle === null) return exact;
    return stops.findIndex((stop) => stop.deck === null && stop.oracleId === shownOracle);
  }, [stops, shown, deckSlot, shownOracle]);
  const previous = at > 0 ? stops[at - 1] : null;
  const next = at >= 0 && at + 1 < stops.length ? stops[at + 1] : null;

  /**
   * The other half of issue #474 — walk back onto a card whose removal has been undone.
   *
   * Mounted here because this is the one component in the app that reads `cardWalk`, and the walk
   * regaining a removed stop is the only evidence the page has that a removal was reversed. The
   * hook carries the whole argument, including why it watches for the row coming *back* rather
   * than listening to Ctrl+Z.
   */
  const returnDepth = useReturnToRemovedCard(stops);

  /**
   * A step: the list behind the scrim follows, in the store's own words for where a card was
   * opened from.
   *
   * `openCardFromDeck` for a deck stop — "this card, out of *this* row", so the desk's ring and
   * this modal's own scope stay one answer — and `setSelectedCardId` for everything else, which
   * *clears* `paneDeckContext`. That clearing is load-bearing: a reader who had a deck card open,
   * walked away to the Collection and stepped along it would otherwise be sat in a modal still
   * anchored to the deck row they left.
   */
  const step = useCallback(
    (stop: CardWalkStop) => {
      // A step along the search column re-opens through the column's own opener, which keeps
      // `paneFromDeckSearch` set — and with it this walk, for the next press. `setSelectedCardId`
      // would clear the flag and drop the reader onto the desk's walk, where the card is no stop.
      // No finish travels: a step clears it, as every walk's step does (see `returnToRemovedCard`).
      if (viaDeckSearch) openCardFromDeckSearch(stop.cardId);
      else if (stop.deck === null) setSelectedCardId(stop.cardId);
      else openCardFromDeck(stop.deck);
    },
    [viaDeckSearch, openCardFromDeckSearch, setSelectedCardId, openCardFromDeck],
  );

  /**
   * The pair, or `null` when the walk holds no stop for the open card.
   *
   * **The decision is about the pair and is made here, where the pair exists** — `StepChevron`
   * renders `disabled` at either end of a walk by design, and both chevrons are drawn whenever
   * either is, so teaching one to vanish would delete the greyed end-of-walk state from the
   * printings modal too. A card reached from a meld relation or a printing swap has no position
   * in any list, and a chevron that cannot say where it would go is worse than no chevron.
   */
  const pair =
    at === -1
      ? null
      : {
          left: (
            <StepChevron
              direction="previous"
              listLabel={walk.label}
              stop={previous}
              onStep={step}
            />
          ),
          right: <StepChevron direction="next" listLabel={walk.label} stop={next} onStep={step} />,
        };

  // Flanks where a flanked panel is still three columns, and the action row's corner below
  // that — {@link useFlankRoom}, which is where the width is worked out. `undefined`
  // rather than a pair of nulls, because that is what tells the shell to leave its scrim exactly
  // as every other dialog draws it.
  const room = useFlankRoom();
  // What `Dialog`'s settle is re-armed on — see `caretPulse` below, where each of the three is
  // argued. JSON rather than a hand-picked separator because `shown` is a free string.
  const caretPulse = useChangePulse(JSON.stringify([shown, returnDepth, room]));
  const flanks: DialogFlanks | undefined = room && pair !== null ? pair : undefined;
  const chevrons: ReactNode =
    !room && pair !== null ? (
      // **No `mr-auto` since 2026-09-03**, and its removal is what puts the pair back beside the
      // buttons. It used to push the chevrons into the action row's left corner, which was free;
      // that corner is the panel's two footnotes now, and an auto margin left in here would take
      // the row's whole slack — an auto margin is served *before* a flex `grow` — so the credit
      // and the price-age line would sit hard against the pair with the buttons still at the far
      // right. See the footer.
      <div className="flex shrink-0 items-center gap-2">
        {pair.left}
        {pair.right}
      </div>
    ) : null;

  /**
   * ArrowLeft and ArrowRight, on the **panel** — the chevrons' keyboard twin, and the same
   * handler `AllPrintingsDialog` has had since it grew a walk.
   *
   * **On the panel rather than on `window`, which is what makes "one card per press" structural
   * rather than a rule two files agree to follow.** Both surfaces read the same `cardWalk` and
   * both step it, so a `window` listener on each would move the reader two cards whenever the
   * printings modal is open over this one. They are siblings in `App` and `Dialog` mounts no
   * portal, so a press inside the printings panel reaches neither this panel's DOM node nor its
   * React parent — whoever holds the caret answers, and `aria-modal` plus `trapTab` is what says
   * that is the topmost dialog. Nothing here tests for the other modal being open, because
   * nothing here can be reached while it is.
   *
   * **ArrowUp and ArrowDown are not handled at all** — no branch, no `preventDefault`, nothing.
   * The main content area scrolls at `@min-[900px]/card` and native scrolling is what a reader
   * wants from those two keys; "up does nothing" would be a claim, and leaving them alone is the
   * absence of one.
   *
   * Three guards, each closing a real press. `defaultPrevented` yields to anything inside the
   * panel that has already answered. A modifier held means the press was aimed at the browser or
   * at a shortcut, never at a chevron. And {@link ownsArrowKeys} keeps the controls column's
   * dropdowns usable — the quantity stepper, the printing picker, the category and label pickers
   * are all in here, which is more arrow-owning controls than the printings dialog has.
   *
   * At either end of the walk the matching side is `null` and the press falls through **without**
   * a `preventDefault`, so the key does whatever it would have done — which is nothing, and is
   * still the honest answer rather than a swallowed press. `pair === null` (a card reached by a
   * meld relation or a printing swap, which is in no list) is that same case at both ends.
   */
  const onPanelKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (ownsArrowKeys(e.target)) return;
      const stop = e.key === "ArrowLeft" ? previous : e.key === "ArrowRight" ? next : null;
      if (stop === null) return;
      e.preventDefault();
      step(stop);
    },
    [previous, next, step],
  );

  return (
    <Dialog
      open={cardId !== null}
      // The one host that asks for this, and spec §2.2 is why nothing may render a `fixed`
      // overlay inside the panel: a layout-contained box is the containing block for its `fixed`
      // descendants, so a nested scrim drawn in here would cover the panel and nothing else. The
      // four overlays the rail opens are `App`-level siblings for exactly that reason.
      container
      size={PANEL_SIZE}
      title={<CardModalTitle card={card.data ?? null} pending={card.isPending} />}
      closeLabel="Close card details"
      flanks={flanks}
      onPanelKeyDown={onPanelKeyDown}
      // The arrows below live on the panel, so the panel has to be holding the caret for them to
      // exist — see `DialogProps.stackedOver`, where the failure this closes is written out.
      stackedOver={stacked}
      // **And the third way that caret is lost, which is this modal's own doing** (issue #474).
      // The press that removes a card is a press on `−` at 1, and `QuantityStepper` puts the
      // `disabled` attribute on that button the moment the count reaches its floor — so the
      // reader's last press takes the caret to `<body>` with it, and the arrows this fix exists
      // to keep alive are dead on arrival. **The depth of the return stack is the pulse**,
      // because it is already the count of moves the app has made that nobody asked for: it goes
      // up when a removal steps the reader on and down when an undo walks them back, and those
      // are exactly the two moments a control may have vanished under them. Both surfaces are
      // covered by one number even though they lose the caret at different moments — the deck at
      // the optimistic patch, the collection a refetch later — because the settle watches rather
      // than reads.
      //
      // **And a fourth, since 2026-10-03: the window crossing {@link useFlankRoom}'s width.** The
      // pair is two different elements either side of it — flanks off the panel, or a group in
      // the action row — so a chevron holding the caret is unmounted by the resize and drops it
      // exactly as the stepper does. Measured in the shipped window dragging 1024 → 1062:
      // `activeElement` on `<body>` and ArrowRight walking nothing. It was unreachable while the
      // crossing sat at 900, under the window's floor. `room` is folded into the same number
      // rather than given a prop of its own because it is the same signal — the host saying a
      // control may have just vanished.
      //
      // **And a fifth, which is every step (issue #1559): the card on screen changing.** A step
      // unmounts whatever held the caret — the whole grid is gated on `card !== null`, which it
      // is while the next `card_detail` loads, and `CardModalArt` is keyed on the card id — so a
      // reader who had clicked `View as foil`, `Flip card`, the stepper's `+` or a rail entry got
      // one ArrowRight and then nothing, and a press on a row of the Printings list (which turns
      // that row from a `<button>` into a `<span>`) got none. Measured in this suite as
      // `activeElement === BODY` with the Next chevron still enabled. `shown` is the card the
      // panel draws, so a chevron, an arrow, a printing picked from the list or from the printings
      // modal, and a removal's step on are all one signal.
      //
      // All three are folded by {@link useChangePulse}, which counts changes instead of adding
      // the inputs up, so no two of them landing in one render can cancel.
      caretPulse={caretPulse}
      // **Two different functions, and the difference is the caret.** Escape and the ✕ are the
      // reader saying "put me back", so they go through the body's own close and whatever opened
      // the card gets the caret. A press on the **scrim** is not: they have already moved the
      // pointer somewhere else, and pulling focus back to a tile they are no longer looking at is
      // the app arguing with them. That split is `packages/ui/CLAUDE.md`'s rule for every dismissible
      // layer, restated here because the doors live in `Dialog`'s chrome now.
      onDismiss={dismiss}
      onClose={close}
    >
      {/* **Escape needs no code here.** `Dialog` registers the `"inner"` rung on its own open
          flag, and a nested overlay mounting later lands above it on `useDismissOnEscape`'s
          capture stack — so the ladder overlay → card → view falls out of mount order. A rung
          added here would be a second `"inner"` peer for one surface.

          Not keyed on the card: a card-to-card step is not this modal leaving and another
          arriving, and the opener stashed on the way in has to survive a whole walk. Per-card
          state resets inside {@link Body} instead. */}
      {shown !== null && (
        <Body
          cardId={shown}
          card={card.data ?? null}
          pending={card.isPending}
          error={card.isError ? ipcError(card.error) : null}
          scope={scope}
          chevrons={chevrons}
          // Nothing to depart along on the search column: a card opened there draws no stepper
          // (its scope is `search`), so no press of this modal removes a row from that wall.
          removalDeparture={viaDeckSearch ? null : departureFrom(stops, at)}
          onClose={close}
          closeRef={closeRef}
        />
      )}
    </Dialog>
  );
}

/**
 * Everything that costs something — the queries, the writes, and the caret.
 *
 * Mounted only while the modal is open, because `Dialog` renders `children` only then. That is
 * what makes the opener stash below a *mount* effect rather than something watching a flag, and
 * what keeps every query here unasked while no card is open.
 */
function Body({
  cardId,
  card,
  pending,
  error,
  scope,
  chevrons,
  removalDeparture,
  onClose,
  closeRef,
}: {
  cardId: string;
  card: CardDetail | null;
  pending: boolean;
  error: string | null;
  scope: CardModalScope;
  /** The step pair, when the window has no room for `Dialog`'s flanks. */
  chevrons: ReactNode;
  /**
   * Where the modal would go if the row behind this card were removed, or `null` when the card is
   * on no walk — issue #474, and the collection's and the wishlist's half of it.
   *
   * **Handed down as data rather than looked up here**, because the walk is the parent's: it is
   * the one component in the app that selects `cardWalk`, and the store says at that field why it
   * should stay the one. The deck's removals do not come through this prop at all — they go
   * through `useDeck.setQuantity`, which has to plan a press earlier still (the optimistic patch
   * takes the row off the walk before the answer arrives) and reads the store directly.
   */
  removalDeparture: PaneDeparture | null;
  onClose: () => void;
  closeRef: React.RefObject<(() => void) | null>;
}) {
  const { marketplace } = useMarketplace();
  const queryClient = useQueryClient();
  const openAllPrintings = useAppStore((s) => s.openAllPrintings);
  /** The move off a removed card, with the stop it was made from remembered — see the store. */
  const leaveRemovedCard = useAppStore((s) => s.leaveRemovedCard);
  /**
   * **Whether the controls column has anything to draw**, which decides whether the main area is
   * one column or two.
   *
   * `CardModalControls` draws a quantity stepper on the three surfaces that keep a count and the
   * category and label pickers on a deck row; on the search and tags walls it is `scope.quantity
   * === null` and `deckControls === false`, so it draws **nothing**. That was not reachable
   * until 2026-09-04 — `View all printings` was unconditional and kept the column occupied — and
   * the moment that button moved to the list, a two-column split on those walls would have been
   * a 15rem hole beside a list squeezed out of the width it was taking.
   *
   * Read off the same `scope` the column itself reads, rather than from whether the rendered box
   * came out empty: a layout that measures its own children to decide its tracks is a layout
   * that changes shape one frame late.
   */
  const hasControls = scope.quantity !== null || scope.deckControls;
  const viewPrinting = useAppStore((s) => s.viewPrinting);
  /** `Edit` and `Done` on the collection surface, and the re-anchor after each copy write — see
   *  `PaneCopy` for why a collection card is read-only until the first of them is pressed. */
  const editCopy = useAppStore((s) => s.editCopy);
  const stopEditingCopy = useAppStore((s) => s.stopEditingCopy);
  /**
   * How the meld controls under the art re-point the modal at the melded card.
   *
   * **`setSelectedCardId` and deliberately not `viewPrinting`.** That verb means "another printing
   * of the card that is already open" and keeps the deck context alive, so the modal's deck
   * controls survive the click. Brisela is not another printing of Gisela — it is a different
   * card, and it is not the card the deck row holds — so the context has to go, which is exactly
   * what this setter does (see the store).
   */
  const openCard = useAppStore((s) => s.setSelectedCardId);
  /** The set name's press — Search, on that set alone (issue #503). See `pendingSearchSet`. */
  const showSetInSearch = useAppStore((s) => s.showSetInSearch);
  /**
   * The finish the surface that opened this card named, or `null` — `CardModalArt`'s foil seed.
   *
   * Read here because that column is presentational and reads no store; a collection tile that
   * *is* a foil and the deck editor's search panel are the two surfaces that write it, and
   * `setSelectedCardId` clears it, so a step along the walk correctly seeds nothing.
   */
  const paneFinish = useAppStore((s) => s.paneFinish);
  /**
   * {@link paneFinish} **as a fact about the printing now open** — the seed where this printing
   * was made in that finish, and `null` where it was not (issue #1561).
   *
   * `viewPrinting` keeps `paneFinish` across a step to another printing on purpose: it is a view
   * seed, and a foil tile browsed to another printing that also has a foil should still open on
   * the foil. But three readers below treat it as *this copy's* finish — the rail's link and the
   * art's menu ({@link railFinish}), and which rows `Edit` offers ({@link editableRows}) — and a
   * foil tile stepped to a nonfoil-only printing then added a foil copy of cardboard that does not
   * exist, opened `?Printing=Foil`, and hid `Edit` from the reader's own plain copy. Every reader
   * of the seed as a fact goes through this; only the copy being edited reads the raw field,
   * because `editCopy` writes *that copy's* finish there and a copy's move refuses a printing
   * without it (`finishRefusal`).
   */
  const openedFinish = listedFinish(paneFinish, card?.finishes ?? null);
  /**
   * The finish the reader asked to **look at**, or `null` while they have asked for nothing.
   *
   * `View as foil` (and every other finish button, issue #1679) is `CardModalArt`'s own state and
   * the picture changes there; this is the host hearing the same press, because the finish on
   * screen is a fact about the open card that two other things in this panel need and neither of
   * them is in that column. It arrives through `onPickFinish`, which is called on **every** press —
   * the write half is gated on a deck row and the view half never was — so nothing new is wired to
   * produce it.
   *
   * **`Finish` and never the `DeckFinish` a deck write takes, and the distinction is the whole
   * point.** A deck row's `null` means *the regular copy*, which is a statement; this field's
   * `null` means *the reader has not made one*, which is the absence of one. The press arrives as
   * `"nonfoil"` for the regular copy, which is what keeps the two apart, and it is what lets the
   * fold below be a `??` — see the third paragraph there for what a fold over a raw `DeckFinish`
   * would have done to a foil tile viewed as regular.
   *
   * **Reset with the face and the meld view**, in the same during-render block: `CardModalArt` is
   * keyed on the card and reseeds its own toggle from the new printing, so a host that carried this
   * across a step would answer for a press made about a different piece of cardboard.
   */
  const [viewedFinish, setViewedFinish] = useState<Finish | null>(null);
  /**
   * Which copy the rail's last row goes shopping for — the modal's three answers to "what finish is
   * this" folded into the one field `CardModalRail` takes.
   *
   * **The reader's own press outranks both stored answers, and that is the one rung of this fold
   * that is a precedence rather than a structural exclusion.** `viewedFinish` is what they are
   * *looking at*; the two below it are what the surface that opened the card said before they
   * touched anything. A link exists to land on the version in front of the reader, so a card
   * opened plain and viewed as foil shops for the foil listing. That is the 2026-09-10 report:
   * the press changed the picture and the row underneath went on opening `?Printing=Normal`.
   *
   * **The two below it cannot both be set, and that is structural rather than lucky, so the rest
   * of this `??` is a fold and not a precedence.** Every opener in the store writes both fields in
   * its own `set`:
   * `openCardFromDeck` clears `paneFinish` explicitly — *the row carries its own finish and the
   * pane reads it off the context* — while `openCardAsFinish` and `openCardFromDeckSearch` each
   * clear `paneDeckContext`, and `viewPrinting` touches neither. So no press this app can make
   * observes the order, and a test that tried to pin it would have to write the store into a state
   * no opener produces.
   *
   * **It is nonetheless written the way the evidence would resolve it if that ever changed.**
   * `paneFinish` is only ever set by a surface naming a finish about the very copy the reader
   * pressed — a collection tile that *is* the foil, the deck editor's search panel — where the
   * deck slot is a fact about a row that may be sitting behind the modal. That is also the
   * direction the store already argues for: `openCardFromDeck` clears this field rather than
   * losing to it.
   *
   * **A deck row's `null` is the *regular* copy and reaches the helper as "no finish named", which
   * is a floor rather than a wrong answer.** `DeckFinish` is `"foil" | "etched" | null` and its
   * `null` genuinely means nonfoil, so this could say `scope.deck.finish ?? "nonfoil"` and buy an
   * asserted `?Printing=Normal`. It deliberately does not: `openMarketplaceForCard` reads the
   * printing's own `finishes` when nothing is named, so a nonfoil-only printing still gets `Normal`
   * from there, and the only case that loses anything is a printing sold in several finishes whose
   * deck row plays the plain one — where TCGplayer's own default row stands. Upgrading it here
   * would put a second reading of `DeckFinish`'s `null` in a file that is not where that word is
   * defined.
   *
   * **A reader who presses the toggle *back* is answered by the top rung rather than by this
   * one**, which is the same distinction stated from the other end: the press converts to
   * `"nonfoil"` above, so it beats a foil tile's `paneFinish` instead of falling through to it.
   */
  const railFinish = viewedFinish ?? openedFinish ?? scope.deck?.finish ?? null;
  /**
   * The finish a press that adds a copy files — `Add to collection` and the owned stepper's first
   * `+`, which are the same press as the art menu's `Add to → Collection` and so file the same
   * finish: {@link railFinish}, the copy on screen, else the most ordinary finish the printing is
   * actually sold in. Never an assumed `nonfoil` — a foil+etched printing has none (issue #1561).
   */
  const collectFinish: Finish = railFinish ?? recordableFinishes(card?.finishes ?? null)[0];
  const { deps } = useCardMenuDeps();
  const addToDeck = useOptionalAddCardToDeck();

  /**
   * Which face the picture is of, reset when the card changes.
   *
   * **Reset during render rather than in an effect**, which was the docked pane's answer and for
   * its reason: a different card is a different card, and the back of the last one is not where
   * a reader wants to arrive. An effect would paint one frame of the previous card's back face.
   */
  const [shownFace, setShownFace] = useState(cardId);
  const [face, setFace] = useState(0);
  /**
   * The counterpart whose picture is standing in for this card's own, or `null` for the ordinary
   * state.
   *
   * **State rather than a second `selectedCardId`**, because the two acts under the art are
   * genuinely different: *Meld* shows the melded card here, on a panel that is still about the
   * card the reader opened, and *Open* makes it the open card. A reader comparing the two halves
   * against the whole wants the first; a reader who has decided they want Brisela's prices wants
   * the second, and collapsing them into one control would take the comparison away.
   *
   * Reset beside the face, and for the same reason it cannot be a key: {@link Body} is
   * deliberately *not* keyed on the card — the opener stashed on the way in has to survive a
   * whole walk — so per-card state is reset during render here instead.
   */
  const [melded, setMelded] = useState<MeldRelation | null>(null);
  /** What a write this file makes was refused with, or `null`. Superseded by the next press,
   *  which is every banner's rule on these pages — and by the next card, below: a refusal is
   *  about the card it was pressed on, and the walk does not remount this body. */
  const [refusal, setRefusal] = useState<string | null>(null);
  if (shownFace !== cardId) {
    setShownFace(cardId);
    setFace(0);
    setMelded(null);
    // The foil view goes with them: `CardModalArt` is keyed on the card and reseeds its own
    // toggle from the printing that arrived, so a finish carried across the step would be this
    // host answering for a press made about a different piece of cardboard.
    setViewedFinish(null);
    setRefusal(null);
  }

  const openerRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  /**
   * Whatever had the caret when the modal opened, stashed once.
   *
   * **This runs before `Dialog`'s own focus effect, and that ordering is the whole mechanism.**
   * React runs a child's effects before its parent's, and `Dialog` renders this body *inside* the
   * panel whose mount effect takes the caret — so at this point `document.activeElement` is still
   * the tile the reader pressed. A host-level effect would read the panel instead and stash
   * nothing.
   *
   * Never `<body>`: recording it would make the next Escape a hand-back to nowhere, and the
   * caret would restart the next Tab from the top of the app. **Never something inside the panel
   * either, and that guard is the whole reason this is not one line** — StrictMode runs a mount
   * effect twice in development (mount, unmount, mount), and `Dialog`'s own focus effect has run
   * in between, so the second pass would record the panel as its own opener. `close` would then
   * focus an element that is unmounting, the caret would land on `<body>`, and the next Tab would
   * restart from the top of the app. That was the docked pane's measured failure, verbatim.
   *
   * An effect rather than a render-time write, because a ref written during render is a value
   * React may throw away with the render that produced it — and the lint rule that says so is the
   * one this repo runs.
   */
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active === null || active === document.body) return;
    if (active.closest('[role="dialog"]') !== null) return;
    openerRef.current = active;
  }, []);

  const close = useCallback(() => {
    const opener = openerRef.current;
    onClose();
    // Called before React flushes the close, while the panel still holds the caret: an element
    // that unmounts with focus on it drops it to `<body>`, and the next Tab restarts from the top
    // of the app. Only an element still in the document — a tile the list behind the scrim has
    // since re-rendered away is not somewhere to put a reader.
    if (opener?.isConnected) opener.focus();
  }, [onClose]);

  /**
   * Publish {@link close} upward, so the shell's ✕ and its Escape rung do the hand-back too.
   *
   * The opener is a fact only this component holds, so a host that closed the modal by calling
   * its own clear would drop the caret on `<body>`. **jsdom cannot see that** — nothing about the
   * DOM changes — which is why the test for it asserts `toHaveFocus` on the element that opened
   * the card rather than on anything about the panel.
   *
   * An effect rather than an assignment during render, because a render may be thrown away — and
   * the teardown clears the slot **only if the entry is still ours**, which is
   * `useCardZoomGesture`'s rule for the same reason: React may mount a replacement before
   * unmounting the one it replaced, and an unconditional clear would then drop a live
   * registration. Nothing can press the ✕ before the effect has run: effects flush in the same
   * commit, ahead of any event the browser can dispatch.
   */
  useEffect(() => {
    closeRef.current = close;
    return () => {
      if (closeRef.current === close) closeRef.current = null;
    };
  }, [close, closeRef]);

  const oracleId = card?.oracleId ?? null;

  /**
   * Every printing of the open card — the picker's options and the `View all printings (N)`
   * count.
   *
   * The pane's own key and page size verbatim, so this shares that cache entry rather than
   * opening a second one: `MAX_PRINTINGS` is what `cardPrintings` answers with no `limit`, and
   * the printings **modal** names the backend's ceiling instead because it filters client-side.
   */
  const printings = useQuery({
    queryKey: cardPrintingsKey(oracleId, marketplace.id),
    queryFn: oracleId === null ? skipToken : () => ipc.cardPrintings(oracleId, marketplace.id),
  });

  /**
   * The cards this printing melds with — **asked only of a `meld` card**, which is 72 of the
   * 116 590 live rows.
   *
   * `enabled` on the layout rather than a `skipToken`, because the fence is a fact about the card
   * rather than about whether an argument exists: the command answers `[]` for every other layout
   * and never rejects, so the gate is a saved round trip rather than a correctness guard. The
   * other 116 518 cards a reader opens cost neither the call nor the parse.
   *
   * **No marketplace in the key**, unlike every other read in this file: a meld relationship is
   * not priced, so switching marketplace must not refetch a fixed fact.
   */
  const meld = useQuery({
    queryKey: ["card", "meld", cardId],
    queryFn: () => ipc.cardMeldParts(cardId),
    enabled: card?.layout === "meld",
  });
  const relations = useMemo(() => meld.data ?? [], [meld.data]);

  /**
   * What the reader holds — **read at the oracle grain, which is what "in your grimoire" means.**
   *
   * A reader who owns the Alpha Bolt and opens the 2X2 one owns *Lightning Bolt*, and Rust's
   * deck census resolves the same way (`PLAYED_KEY` is the oracle id with the printing as a
   * fallback). Counting only this printing would answer `0` beside a rail entry that says "In
   * your grimoire", which is a different and wrong claim.
   *
   * **One read where this file made three.** `collectionList`, `wishlistList` and
   * `deckIdsPlaying` each answered a *page of rows* so that the webview could sum a `quantity`
   * column and take the size of a set — three round trips and two list payloads to draw three
   * numbers. `card_holdings` composes the crate's own `copies_of_oracle`, `wished_copies` and
   * `decks_playing`, so a figure here cannot disagree with the wall it sits beside.
   *
   * **No `marketplace` in the key**, like the meld read above and unlike everything else here:
   * these are counts, and nothing about them moves when the setting does.
   */
  const holdings = useQuery({
    queryKey: cardHoldingsKey(oracleId),
    queryFn: oracleId === null ? skipToken : () => ipc.cardHoldings(oracleId),
  });
  useHoldingsFreshness();

  /**
   * The list a mounted deck editor is drawing, read **under the editor's own key** — so this is
   * the answer the desk behind the modal is already holding, never a second `deck_get` — or idle
   * when no editor is on screen (issue #1776).
   *
   * It fills `In this deck`: copies of this **card**, any printing and any pile, the same count
   * the docked search column's tiles mark (`inDeckByOracle`, issue #1672). From the store rather
   * than from {@link scope}, because a card opened out of that column has no deck row behind it
   * and is exactly the card a reader asks "is this already in my deck?" about.
   */
  const deckOnScreen = useAppStore((s) => s.deckOnScreen);
  const onScreen = useQuery(
    deckDetailQuery(
      deckOnScreen?.deckId ?? null,
      deckOnScreen?.variant ?? DEFAULT_VARIANT,
      marketplace.id,
    ),
  );
  const inDeckCounts = useMemo(
    () => (onScreen.data == null ? null : inDeckByOracle(onScreen.data.cards)),
    [onScreen.data],
  );
  const inDeck =
    deckOnScreen === null || inDeckCounts === null
      ? null
      : oracleId === null
        ? 0
        : (inDeckCounts.get(oracleId) ?? 0);

  /**
   * The collection rows behind this card — **kept for the stepper alone, and asked for only where
   * there is one.**
   *
   * The figures above no longer come from here, but the collection surface's stepper writes
   * through `collection_set_quantity`, which is addressed by a **row id** — so deleting this read
   * with the count it used to feed would leave that control drawing a number it could not move.
   * That is the silently-inert handler this file's own deck test exists to catch, arrived at from
   * the other side.
   *
   * `enabled` on the **surface** rather than a `skipToken`, which is `meld`'s split one screen up:
   * `skipToken` is for an argument that does not exist, and `oracleId` exists on every wall. What
   * is missing on the search, tags and deck surfaces is a *reason* — `scope.quantity` says no
   * stepper is drawn there, so the rows would be fetched for nothing.
   *
   * **Swept to the end, not one page** (issue #1169). The read is at the oracle grain and the
   * narrowing to this printing is {@link ownedRows}' below, so one capped page could stop short
   * of the printing's rows: a basic-land collector with more than 200 Island entries opened a
   * printing whose rows fell past the cap, the stepper read 0, and + added a new row instead of
   * stepping the one they had. `sweep` stops on a short page, which for every card but a stack of
   * basics is the first one.
   */
  const owned = useQuery({
    queryKey: stepperRowsKey("collection", oracleId),
    queryFn:
      oracleId === null
        ? skipToken
        : () => sweep((limit, offset) => ipc.collectionList({ oracleId, limit, offset })),
    enabled: scope.quantity === "owned",
  });
  /** The same, for the wishlist's own stepper — `wishlist_set_quantity` takes a row id too. */
  const wished = useQuery({
    queryKey: stepperRowsKey("wishlist", oracleId),
    queryFn:
      oracleId === null
        ? skipToken
        : () => sweep((limit, offset) => ipc.wishlistList({ oracleId, limit, offset })),
    enabled: scope.quantity === "wished",
  });

  /**
   * The deck behind the modal, or the idle hook — `useDeck(null)` disables its own query, so this
   * costs nothing on a card opened from a wall.
   *
   * It is what fills the category and label pickers and what the quantity stepper writes through:
   * spec §7's deck column, resolved once by `useCardModalScope` and consumed here.
   */
  const deck = useDeck(scope.deck?.deckId ?? null, scope.deck?.variant);
  /** The deck row this card was opened out of, addressed by all of the grain the scope carries. */
  const deckCard =
    scope.deck === null
      ? null
      : (deck.cards.find(
          (row) =>
            row.cardId === scope.deck?.cardId &&
            row.categoryId === scope.deck.categoryId &&
            row.finish === scope.deck.finish,
        ) ?? null);

  /**
   * The deck gallery, for `Add to deck`'s picker — and the folder each deck sits in, drawn as the
   * row's dim second fact rather than as a tree.
   *
   * Two cached list reads under the `["decks"]` root, shared with the gallery and the editor. The
   * card menu makes the same pair lazy because a right-click on a wall of forty tiles must not
   * fire them; there is one modal, and it asks only while a card is open.
   */
  const { decks } = useDecks();
  const { folders: deckFolders } = useDeckFolders();

  /** The rows behind this exact **printing**, which is what a stepper in a modal about one
   *  printing can honestly address. Empty on every surface that draws no stepper, because the
   *  read behind each is `enabled` on exactly that — see {@link owned}. */
  const ownedRows = useMemo(
    () => (owned.data ?? []).filter((row) => row.cardId === cardId),
    [owned.data, cardId],
  );
  /**
   * The collection's folders, for the one question the modal asks of them: **is this copy in a
   * deck's group** (issue #1537). Those copies are the deck's arithmetic, so the stepper and `Edit`
   * say the Collection page's sentence instead of writing — and the backend refuses the write
   * anyway (`ENTRY_IN_A_DECK`). Read only where either control is drawn; the card menu already
   * shares this cache line on every surface.
   */
  const { folders: collectionFolders } = useCollectionFolderList({
    enabled: scope.quantity === "owned" || scope.surface === "collection",
  });
  const wishedRows = useMemo(() => rowsOfPrinting(wished.data, cardId), [wished.data, cardId]);

  /**
   * The rows `Edit` can be pressed on — **this printing, at the finish the tile named**.
   *
   * A foil tile and a regular tile of one printing are two tiles on the wall, so a press on the
   * foil one is about the foil copies and must not offer to edit the regular ones. A card opened
   * from the table names no finish ({@link openedFinish} is `null`), and then every row of the
   * printing is a candidate — as is a tile's finish this printing was never made in, which is a
   * seed carried over from another printing rather than a statement about this one (issue
   * #1561). More than one is common rather than rare — the folder is part of the grain, so the
   * same printing in two drawers is two rows — which is why `Edit` becomes a picker then rather
   * than choosing for the reader.
   */
  const editableRows = useMemo(
    () => ownedRows.filter((row) => openedFinish === null || row.finish === openedFinish),
    [ownedRows, openedFinish],
  );
  /**
   * The row being edited, or `null` — looked up by id alone and not among {@link ownedRows}, so a
   * refetch still holding the printing the copy has just left does not make it vanish for a frame.
   */
  const copyRow = useMemo(() => {
    const id = scope.copy?.entryId;
    if (id === undefined) return null;
    return (owned.data ?? []).find((row) => row.id === id) ?? null;
  }, [owned.data, scope.copy]);
  /**
   * The copy as `CardModalArt` reads a row — which is what turns its `View as …` into `Set as …`.
   *
   * **Off `paneFinish` rather than off {@link copyRow}**, because `editCopy` writes the copy's
   * finish there on every press and every follow, so the control is right on the frame the write
   * lands rather than on the frame the list re-reads.
   */
  const entryTags = useMemo(
    () => stackTags(scope, copyRow, editableRows, wishedRows),
    [scope, copyRow, editableRows, wishedRows],
  );
  const entryTagsId = useId();

  const copyAsRow: { finish: DeckFinish } | null =
    scope.copy === null
      ? null
      : { finish: paneFinish === "foil" || paneFinish === "etched" ? paneFinish : null };

  /**
   * The block's four figures — three from Rust and the fourth from the deck already in hand.
   *
   * **Zero is a real answer and `undefined` is the only absence**, so the fallback is what the
   * panel draws for the length of one read rather than a claim about a card nobody holds. The
   * block has no pending state of its own by design: three dashes that turn into three zeros is
   * a flicker on the card a reader opens most often, which is the one they hold none of.
   *
   * `deck` stays outside the command, because `card_holdings` answers at the oracle grain and
   * this is a **row**: the copies in the one pile the card was opened out of, which
   * `RailCounts.deck` documents as the field nothing else can fill.
   */
  const counts: RailCounts = {
    owned: holdings.data?.owned ?? 0,
    wished: holdings.data?.wished ?? 0,
    decks: holdings.data?.decks ?? 0,
    deck: deckCard?.quantity ?? null,
    inDeck,
  };

  /**
   * The collection's absolute set — `collection_set_quantity`, with the four keys
   * `useCardMenuDeps` settles a collection write with and for its reasons: the list and its
   * summary, every wish for the card (`ownedQuantity` is summed from `collection_entries`), every
   * deck (a claim is clamped to what the entry still holds), and the search results, which draw
   * `ownedQuantity` on every row.
   *
   * **`HOLDINGS_KEY` (`cardKeys.ts`) is deliberately not among them.** It is not under any of these roots
   * and could not be under all three, so it is settled by {@link useHoldingsFreshness} instead —
   * which catches this write and every write made through a callback this file cannot chain. A
   * key added here would refresh the figures after a stepper press and leave them stale after the
   * action row's, which is the half-fix that looks like a fix.
   */
  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: ["collection"] });
    void queryClient.invalidateQueries({ queryKey: ["wishlist"] });
    void queryClient.invalidateQueries({ queryKey: ["decks"] });
    void refreshCardSearches(queryClient);
  };
  /**
   * The owned and wished steppers' writes — **queued, and drawn before they land** (issue #1167).
   *
   * Both commands take an *absolute* quantity, and the stepper computes it from the number it is
   * drawing. Drawn off the cached rows alone, that number stood still until a refetch landed, so
   * holding `+` on one copy sent `set_quantity(id, 2)` three times and stored 2 — the failure
   * `useCollectionEntryWrites` documents and fixes on the page's own stepper. Three parts, each
   * closing a different half of it:
   *
   * - **The stepper draws the last press** while any is in flight (`quantity` below reads the
   *   mutation's own `variables`), so the next press counts from it rather than from the cache.
   * - **`scope` queues the presses**, so `set(2)`, `set(3)`, `set(4)` reach the backend in the
   *   order they were made and the last word is the last press.
   * - **The row is resolved when the write runs** ({@link stepperRows}), and `onSuccess` holds the
   *   queue until the rows are re-read ({@link stepperRowsLanded}) — so a press queued behind an
   *   add steps the row that add made rather than adding a second time, and one queued behind a
   *   delete at zero adds afresh rather than stepping a row that is gone.
   *
   * A patch of the cached rows in `onMutate`, which is what the page does, covers the first part
   * and not the third: a printing with no row has nothing to patch, and the add is where the
   * surplus copies came from.
   */
  const setOwned = useMutation({
    mutationFn: async (press: StepPress & { finish: Finish }) => {
      const rows = stepperRows(queryClient, "collection", press);
      if (rows.length > 1) throw manyRowsRefusal(rows.length, "collection");
      const row = rows[0];
      if (row !== undefined) return ipc.collectionSetQuantity(row.id, press.quantity);
      // Nothing held and nothing asked for — a zero typed over a zero — is no write at all.
      if (press.quantity === 0) return null;
      return ipc.collectionAdd({
        cardId: press.cardId,
        finish: press.finish,
        condition: MODAL_CONDITION,
        quantity: press.quantity,
        // Never omitted: `folder_id` is the eleventh term of the collection's grain, so a
        // folder the caller failed to pass is a *second row* at the root rather than a copy
        // filed in the wrong drawer.
        folderId: null,
      });
    },
    scope: { id: "cardModal:owned" },
    onMutate: () => setRefusal(null),
    onSuccess: (_change, press) => {
      settle();
      return stepperRowsLanded(queryClient, "collection", press.oracleId);
    },
    onError: (e) => setRefusal(`Couldn't change what you own — ${ipcError(e)}`),
  });
  const setWished = useMutation({
    mutationFn: async (press: StepPress) => {
      const rows = stepperRows(queryClient, "wishlist", press);
      if (rows.length > 1) throw manyRowsRefusal(rows.length, "wishlist");
      const row = rows[0];
      if (row !== undefined) return ipc.wishlistSetQuantity(row.id, press.quantity);
      if (press.quantity === 0) return null;
      return ipc.wishlistAdd({ cardId: press.cardId, quantity: press.quantity, folderId: null });
    },
    scope: { id: "cardModal:wished" },
    onMutate: () => setRefusal(null),
    // Two keys rather than four: a wish is a copy the reader does not have, so it moves no
    // collection figure and no deck's arithmetic.
    onSuccess: (_change, press) => {
      void queryClient.invalidateQueries({ queryKey: ["wishlist"] });
      void refreshCardSearches(queryClient);
      return stepperRowsLanded(queryClient, "wishlist", press.oracleId);
    },
    onError: (e) => setRefusal(`Couldn't change your wishlist — ${ipcError(e)}`),
  });

  /**
   * The two writes `Edit` unlocks — a copy's **finish** and its **printing** (issue #564).
   *
   * **Both follow the copy, and only while the reader is still editing it.** Either write can fold
   * the row into one already holding the grain it lands on, so the answer's `id` is the row to go
   * on editing and the one sent is not. The check against the store is what keeps a write the
   * reader walked away from — Escape, a chevron, `Done` — from reopening the modal on its answer:
   * a `useMutation`-level `onSuccess` outlives the panel that pressed it, which is exactly the
   * property the invalidations in {@link settle} need and the follow must not have.
   */
  //
  // **The writes and their settle are `useCopyFinish` and `useCopyPrinting`** (out of this file on
  // 2026-10-03, so the light app's phone face edits a copy through the same two mutations): each
  // settles `OWNED_WRITE_KEYS` itself — {@link settle}'s four keys, the same set — before the
  // handlers below run, so the follow is all this file adds.
  const followCopy = (sent: number, cardId: string, finish: Finish | null, change: EntryChange) => {
    if (useAppStore.getState().paneCopy?.entryId !== sent) return;
    editCopy(cardId, finish, change.id);
  };
  const setCopyFinish = useCopyFinish({
    onMutate: () => setRefusal(null),
    onSuccess: (change, { id, cardId, finish }) => followCopy(id, cardId, finish, change),
    onError: (e) => setRefusal(`Couldn't change this copy's finish — ${ipcError(e)}`),
  });
  const moveCopy = useCopyPrinting({
    onMutate: () => setRefusal(null),
    onSuccess: (change, { id, cardId, finish }) => followCopy(id, cardId, finish, change),
    onError: (e) => setRefusal(`Couldn't change this copy's printing — ${ipcError(e)}`),
  });

  /**
   * What the stepper shows, per what `scope.quantity` says it edits.
   *
   * The deck arm is the row's own quantity; the other two are the copies of **this printing**,
   * which is the narrowest thing a control in a modal about one printing can claim to move. The
   * rail's figures beside it are the oracle-wide ones, and the two genuinely answer different
   * questions — a reader owning three Bolts of which one is this printing sees `3 owned` in the
   * rail and a stepper on `1`.
   *
   * **The last press, while any press on this printing is in flight** — the optimistic half of
   * {@link setOwned}'s argument. The mutation's `variables` are the latest press, and the latest
   * press is the last in its queue, so `isPending` stays true until every press before it has
   * landed and the rows have been re-read: the number hands over from the press to the cache with
   * no frame of the old figure between.
   */
  const stepping =
    scope.quantity === "owned" ? setOwned : scope.quantity === "wished" ? setWished : null;
  const pressed =
    stepping?.isPending === true && stepping.variables.cardId === cardId
      ? stepping.variables.quantity
      : null;
  const quantity =
    scope.quantity === "deck"
      ? (deckCard?.quantity ?? 0)
      : (pressed ??
        (scope.quantity === "owned" ? ownedRows : wishedRows).reduce(
          (sum, row) => sum + row.quantity,
          0,
        ));

  /**
   * The press, per surface — and **the refusal is a sentence rather than a silence** where the
   * printing sits in more than one row.
   *
   * A tile's stepper on the collection page fences the same case by not being drawn at all
   * (`CollectionPage`'s `stepperByTile`): the number is a **sum**, and a press that moved a sum
   * spread over three drawers would move copies the reader never pointed at. The modal cannot
   * take the control away — whether a stepper is drawn is `scope.quantity`'s answer and it is a
   * fact about the *surface* — so it says so instead and names where the answer is.
   */
  const changeQuantity = (next: number) => {
    if (scope.quantity === "deck") {
      if (scope.deck === null) return;
      deck.setQuantity.mutate({
        cardId: scope.deck.cardId,
        categoryId: scope.deck.categoryId,
        finish: scope.deck.finish,
        quantity: next,
        // The row it cuts from, as the editor's `setQuantityAt` hands it, so a step down on an
        // Actual list is `deck_to_collection` — the copies go to `Recently removed` and the
        // collection's reads are refreshed with them (issue #1494).
        held:
          deckCard === null ? undefined : { deckCardId: deckCard.id, quantity: deckCard.quantity },
      });
      return;
    }
    const rows = scope.quantity === "owned" ? ownedRows : wishedRows;
    if (rows.length > 1) {
      setRefusal(
        manyRowsRefusal(rows.length, scope.quantity === "owned" ? "collection" : "wishlist"),
      );
      return;
    }
    // A deck's copy is the deck's to count (issue #1537): the Collection page's sentence, said at
    // the press rather than after a write the backend would refuse.
    const held =
      scope.quantity === "owned" && ownedRows[0]
        ? deckCustodyRefusal(collectionFolders, ownedRows[0])
        : null;
    if (held !== null) {
      setRefusal(held);
      return;
    }
    // No oracle id is no rows read (`owned`'s `skipToken`), so nothing a press could address.
    // Never the case for a live card, whose `cards.oracle_id` is never null.
    if (oracleId === null) return;
    /**
     * **Zero deletes the entry on both of these lists too** — `collection_set_quantity` and
     * `wishlist_set_quantity` each `DELETE` the row rather than storing a zero — so the card the
     * modal is open on stops being a stop on the walk, exactly as a cut deck row does. Issue
     * #474 is that failure on the deck; this is the same failure on the reader's two lists, and
     * the same answer.
     *
     * **Planned here rather than in the mutation's `onSuccess`, for `useDeck`'s reason read
     * across a different clock.** There the walk loses the row at the press (the optimistic
     * patch) and the plan has to be made before it; here the walk loses it a refetch *after* the
     * answer, so a plan made in `onSuccess` would still be correct — but then the rule about when
     * a departure is decided would be two rules, one per surface, and the second is the one that
     * comes to be made at the wrong moment. One rule: at the press, off the walk the reader is
     * looking at.
     *
     * **Off the number drawn, not off a row id**, because the row is the write's to find
     * ({@link stepperRows}): a zero pressed over a drawn `0` is no removal, and a zero pressed over
     * a `1` whose add has not landed yet is one — the queued write finds the row and deletes it.
     */
    const departure = next === 0 && quantity > 0 ? removalDeparture : null;
    // A per-call `onSuccess`, which TanStack runs after the mutation's own — so the invalidations
    // in `settle` are already queued, and the rows already re-read, and nothing here has to know
    // about them. Omitted entirely when there is no departure, rather than passed as a callback
    // that does nothing.
    const moveOn =
      departure === null
        ? undefined
        : { onSuccess: () => leaveRemovedCard(departure.leaving, departure.to) };
    const press = { cardId, oracleId, quantity: next };
    if (scope.quantity === "owned") {
      setOwned.mutate({ ...press, finish: collectFinish }, moveOn);
    } else setWished.mutate(press, moveOn);
  };

  const categoryOptions: DropdownOption[] = useMemo(
    () => deck.categories.map((c) => ({ value: String(c.id), label: c.name })),
    [deck.categories],
  );

  /**
   * **Every label the reader has**, not the ones this deck's list happens to be wearing.
   *
   * `deck.labels` comes off `deck_get`, and `ipc.ts` states the limit outright at
   * `deckLabelList`: it *cannot* answer a label nothing is wearing. So a label the reader made
   * and has not used here yet was missing from the picker — which is precisely the label they
   * opened it to apply, and it read as "my labels are gone". `deck_label_all` is the only list
   * that can answer one, and it is the same `["decks", "labelsAll"]` entry `useDeckMeta` reads,
   * so the Labels dialog and this picker share a cache line and one `["decks"]` invalidation
   * settles both.
   *
   * **Gated on the pickers being drawn.** A card opened off a wall has no deck behind it and
   * nothing to do with a label, so it must not pay for the list — `scope.deckControls` is the
   * same fact `CardModalControls` draws the two pickers on, rather than a second opinion about
   * when a deck is in play.
   */
  const allLabels = useQuery({
    queryKey: ["decks", "labelsAll"],
    queryFn: () => ipc.deckLabelAll(),
    enabled: scope.deckControls,
  });

  /**
   * "No label", then the labels this list wears, then the rest — and **nothing here sorts.**
   *
   * Both commands answer **most-used-first**, which `features/decks/CLAUDE.md` names as the first
   * of this app's two exemptions from the alphabetical option-list rule: an order that *is* the
   * information. Merging them alphabetically would throw away a count the backend went and made.
   * In-use first because those are the labels this deck already speaks in; `seen` is what keeps a
   * label from appearing in both halves, since `deck_label_all` answers every label including the
   * worn ones.
   *
   * The empty string is first because a row wears at most one label and `null` is a real answer,
   * so "no label" has to be a row a reader can press rather than only a placeholder. The swatch is
   * `aria-hidden`, so the row's name is still the label's name — colour is what a reader tells two
   * labels apart by on every other surface in the app, and a picker without it would be the one
   * place a label is only a word.
   *
   * **`triggerIcon` is the same swatch at 16px, and the two sizes are the point.** The list is
   * showing every colour at once, so a row's job is to be told apart from the row above it and
   * 10px does that; the *closed* trigger is the only place a reader reads a label's colour with
   * nothing to compare it to, which is what the design draws it big for — 16px against the
   * control's 36, measured in a browser rather than taken off the artboard.
   * `rounded-[4px]` rather than the swatch's own `[2px]` for the same reason a bigger box needs a
   * bigger radius to read as the same shape. The row with no label carries neither, so an unset
   * picker draws the words alone rather than a hole where a colour would go.
   */
  const labelOptions: DropdownOption[] = useMemo(() => {
    const seen = new Set(deck.labels.map((l) => l.id));
    const rest = (allLabels.data ?? []).filter((l) => !seen.has(l.id));
    const row = (l: { id: number; name: string; color: LabelColor }) => ({
      value: String(l.id),
      label: l.name,
      icon: <LabelSwatch color={l.color} />,
      triggerIcon: <LabelSwatch color={l.color} className="size-4 rounded-[4px]" />,
    });
    return [{ value: "", label: "No label" }, ...deck.labels.map(row), ...rest.map(row)];
  }, [deck.labels, allLabels.data]);

  /**
   * The two picks, as functions rather than as inline arrows — because the `Create new…` rows
   * below end in exactly the same two writes and a second copy of either would be a second
   * opinion about the slot a press addresses.
   *
   * **`toName` is the destination's word, and it is passed rather than left to the hook**: the
   * mutation names the pile out of its own cached read, which covers a pick off this picker and
   * cannot cover a pile {@link makeCategory} has just created — the refetch behind the create is
   * racing the move. The name reaches the store's `paneDeckContext`, so getting it wrong is the
   * modal's `4× in <pile>` line naming a pile the card has left.
   */
  const pickCategory = (categoryId: number, toName?: string) => {
    if (scope.deck === null) return;
    setRefusal(null);
    deck.moveCard.mutate(
      {
        cardId: scope.deck.cardId,
        from: scope.deck.categoryId,
        to: categoryId,
        finish: scope.deck.finish,
        toName: toName ?? deck.categories.find((c) => c.id === categoryId)?.name,
      },
      // **A `mutate`-scoped callback, where every other write in this file reports through its
      // own `useMutation`.** This one is `useDeck`'s single definition, shared with the editor
      // and with the sidebar's drop target, so a refusal sentence written onto it would be this
      // modal's words appearing on surfaces that draw their own. TanStack drops a `mutate`
      // callback when its observer unmounts, which is exactly right here: the observer *is* the
      // panel the sentence would be drawn in.
      { onError: (e) => setRefusal(`Couldn't file this card — ${ipcError(e)}`) },
    );
  };
  /**
   * The **Printing** picker's press — a deck write where there is a row and a browse where there
   * is not. See this file's header for the whole argument.
   *
   * `deck.swapPrinting` and never a second mutation, and never `useSwapFromPane` either:
   * that hook exists so a surface holding only a `PaneDeckContext` can borrow this write without
   * a `Deck` in hand, and this component already mounts `useDeck` on the same deck and variant —
   * a second mount would be a second observer of one `deck_get` to reach a definition it is
   * already holding.
   *
   * **The same-printing arm is a fence rather than a courtesy.** `deck_swap_printing` refuses
   * `from === to` outright (`SAME_PRINTING`), and picking the row that is already selected is the
   * one press a dropdown makes easiest, so this would be a sentence apologising for a press that
   * asked for nothing.
   *
   * **The fold needs nothing here**: the surviving row is at the printing that was picked, and
   * the mutation's own re-anchor lands the modal on it — see `useDeck`'s `reanchorPane`.
   */
  const pickPrinting = (printingId: string) => {
    const slot = scope.deck;
    // **A copy being edited moves** — the collection's half of this file's header argument, and
    // only after `Edit`: until then a collection card browses like every other wall.
    if (slot === null && scope.copy !== null) {
      if (printingId === cardId || moveCopy.isPending) return;
      const finish = copyRow === null ? paneFinish : copyFinish(copyRow);
      const printing = printings.data?.items.find((p) => p.id === printingId);
      const refused =
        finish === null || printing === undefined ? null : finishRefusal(finish, printing);
      if (refused !== null) {
        setRefusal(refused);
        return;
      }
      moveCopy.mutate({ id: scope.copy.entryId, cardId: printingId, finish });
      return;
    }
    if (slot === null) {
      viewPrinting(printingId);
      return;
    }
    if (printingId === slot.cardId) return;
    setRefusal(null);
    deck.swapPrinting.mutate(
      {
        fromCardId: slot.cardId,
        toCardId: printingId,
        categoryId: slot.categoryId,
        // Carried across rather than cleared: the reader is choosing a printing, not an object,
        // so the foil copy of the old printing becomes the foil copy of the new one.
        finish: slot.finish,
      },
      { onError: (e) => setRefusal(`Couldn't use that printing — ${ipcError(e)}`) },
    );
  };
  const pickLabel = (labelId: number | null) => {
    if (scope.deck === null) return;
    deck.setLabel.mutate({
      cardId: scope.deck.cardId,
      categoryId: scope.deck.categoryId,
      finish: scope.deck.finish,
      labelId,
    });
  };

  /**
   * Making one, from inside the modal — the two writes behind `CardModalControls`' `Create new…`
   * rows, and the only writes in this file that bring something into existence rather than move
   * something that already exists.
   *
   * **Both take the whole `["decks"]` root, on success and on refusal alike** — `useDeckMeta`'s
   * rule for every label and category write, and it is what refreshes the picker that is about to
   * draw the new row. `["decks", "labelsAll"]` sits under it, which is the entire reason
   * {@link labelOptions}' read is keyed there rather than somewhere of this file's own.
   *
   * **A label needs a colour and the backend will not invent one**: `deck_labels.color` is NOT
   * NULL and `deck_label_create` refuses a name with no colour, which is `LabelColor`'s "picking
   * what a colour *is* belongs to the webview". The webview's answer is `labelColors.ts` and the
   * control is the Labels dialog's own picker, drawn in the form — never a hex written here.
   */
  const settleDecks = () => {
    void queryClient.invalidateQueries({ queryKey: ["decks"] });
  };
  // **In the list the card was opened from** (issue #561): each list has piles of its own, so a
  // pile made from a Theory row belongs to the plan and must not appear on the Actual tab.
  const createCategory = useMutation({
    mutationFn: ({
      deckId,
      variant,
      name,
    }: {
      deckId: number;
      variant: DeckVariant;
      name: string;
    }) => ipc.deckCategoryCreate(deckId, variant, name),
    onSuccess: settleDecks,
    onError: settleDecks,
  });
  const createLabel = useMutation({
    mutationFn: ({ deckId, name, color }: { deckId: number; name: string; color: LabelColor }) =>
      ipc.deckLabelCreate(deckId, name, color),
    onSuccess: settleDecks,
    onError: settleDecks,
  });

  /**
   * Make it, then use it — **`mutateAsync` and an explicit chain, never a `mutate`-scoped
   * `onSuccess`.**
   *
   * `features/decks/CLAUDE.md` states the rule at the editor's own create, with the failure
   * behind it: a callback passed to `mutate` belongs to its *observer*, and TanStack drops it
   * when that observer unmounts — so a create chained that way loses its attach to an Escape
   * landing during the round trip, leaving the label made and silently never worn. A chained
   * promise is held by the closure instead, so the second write lands whatever the panel does.
   *
   * The refusal is a sentence rather than a silence, like every other write in this file: a
   * duplicate name is the one refusal a reader can actually hit, and `CardModalControls` spends
   * a courtesy check to keep them off it — but the `UNIQUE INDEX` is the fence and two windows
   * racing one name is exactly what it is for.
   */
  const makeCategory = (name: string) => {
    const slot = scope.deck;
    if (slot === null) return;
    setRefusal(null);
    createCategory
      // The pile's own name travels into the move, because the deck read behind the create is
      // racing it — see {@link pickCategory}'s `toName`.
      .mutateAsync({ deckId: slot.deckId, variant: slot.variant, name })
      .then((category) => pickCategory(category.id, category.name))
      .catch((e: unknown) => setRefusal(`Couldn't make that category — ${ipcError(e)}`));
  };
  const makeLabel = (name: string, color: LabelColor) => {
    const slot = scope.deck;
    if (slot === null) return;
    setRefusal(null);
    createLabel
      .mutateAsync({ deckId: slot.deckId, name, color })
      .then((label) => pickLabel(label.id))
      .catch((e: unknown) => setRefusal(`Couldn't make that label — ${ipcError(e)}`));
  };

  const target = card === null ? null : cardTarget(card);

  /**
   * The card menu on the picture — issue #846, and the card pane's right-click carried into the
   * modal that replaced it.
   *
   * **`printingsDeck` is the modal's own deck slot**, so the menu's `View all printings` opens the
   * same wall the `onViewAll` button below does: with a deck row behind the modal a press in there
   * swaps that row's printing rather than browsing. The finish is {@link railFinish}, the one the
   * reader is looking at, so `Add to → Collection` records the copy on screen.
   *
   * The menu is drawn over this modal's scrim because `ContextMenu` reads its opener: one inside a
   * `role="dialog"` takes `LAYER.menuOverDialog`. Until that rung existed, wiring this would have
   * opened a menu behind the scrim, which is why the pane's right-click did not survive the move.
   */
  const { menu } = useContextMenu();

  /**
   * A finish picked — by a button under the art or by a finish row of the picture's right-click
   * menu (issue #1679), which are the same choice and so the same handler.
   *
   * **The press is a view change everywhere and a write only where there is a row.** On the
   * collection and the wishlist the press used to reach nothing here, and the rail's last row kept
   * shopping for the finish the card was *opened* with while the picture beside it said otherwise;
   * so the view half is recorded first and unconditionally, because it is true of a deck row too.
   * It is also what moves the picture when the press came from the menu: the art column reads
   * `viewedFinish` back as its `viewing`.
   */
  const pickFinish = (next: Finish) => {
    if (card === null) return;
    setViewedFinish(next);
    if (scope.deck === null && scope.copy !== null) {
      // `Set as …` on a copy being edited: the row's own finish, through the same
      // `collection_update` the table's editor writes — which folds onto a row already holding
      // that finish rather than refusing.
      const refused = finishRefusal(next, card);
      if (refused !== null) {
        setRefusal(refused);
        return;
      }
      setCopyFinish.mutate({ id: scope.copy.entryId, cardId, finish: next });
      return;
    }
    if (scope.deck === null) return;
    deck.setCardFinish.mutate({
      cardId: scope.deck.cardId,
      categoryId: scope.deck.categoryId,
      finish: scope.deck.finish,
      // `deck_cards.finish` spells the regular copy `null` — the one place that spelling
      // belongs, so the conversion is here at the write.
      to: next === "nonfoil" ? null : next,
    });
  };
  /**
   * The finish the picture is showing, for the menu's finish rows: the reader's last pick, else
   * the same seed the art column opened on — `seededFinish` over the very props it was handed.
   * The rows are withheld while a meld view is up, as the buttons are: the picture is another
   * card's then.
   */
  const finishPick: FinishPick | undefined =
    card === null || melded !== null
      ? undefined
      : {
          shown: viewedFinish ?? seededFinish(card.finishes, scope.deck ?? copyAsRow, openedFinish),
          writes: (scope.deck ?? copyAsRow) !== null,
          promoTypes: card.promoTypes,
          pick: pickFinish,
        };

  const menuDeps = useMemo<CardMenuDeps>(
    () => ({ ...deps, printingsDeck: scope.deck }),
    [deps, scope.deck],
  );
  const artMenu =
    target === null
      ? undefined
      : menu(() =>
          buildCardMenu({ ...target, finish: railFinish ?? undefined, finishPick }, menuDeps),
        );

  /**
   * The rail's surface-specific entries.
   *
   * **`Set as commander` is deliberately not among them.** Spec §7 lists it beside `Set deck
   * image`, and it is not a write this file can make honestly: the row exists only where the
   * format has a command zone and only where the *card* is eligible, and both tests live in
   * `deckCardMenu.tsx` against `format_specs` and `validation/`. A looser rule here would offer a
   * card the validation panel then refuses, which is the one thing a deck surface must never do.
   * Reported rather than invented.
   */
  const railActions: readonly RailAction[] = useMemo(() => {
    if (!scope.deckControls || scope.deck === null || card === null) return [];
    return [
      {
        label: "Set deck image",
        // **A toast both ways, because nothing on this panel changes when it lands** — the cover is
        // drawn on the gallery tile and the editor's header, neither of them here — and because
        // `useDeck`'s `update` has no refusal of its own, so a failure was silent.
        onSelect: () =>
          deck.update.mutate(
            { coverCardId: card.id },
            {
              onSuccess: () => notify.success(`Set “${card.name}” as the deck image`),
              onError: (e) => notify.error("Couldn't set the deck image", { body: ipcError(e) }),
            },
          ),
      },
    ];
  }, [scope.deckControls, scope.deck, card, deck.update]);

  /**
   * `Add to deck`'s decks — **a `Dropdown` inside the panel, and never the card menu's picker.**
   *
   * It was forced when it was written: the context menu is mounted at the app root, and until
   * issue #846 it was drawn at `LAYER.popup` whatever opened it — below this modal's scrim, so
   * `menuClick` here would have opened a picker that was invisible and unreachable, with **nothing
   * going red**, because jsdom has no opinion about a z-index. The menu now takes
   * `LAYER.menuOverDialog` when its opener is inside a dialog, which is what lets the picture's
   * right-click work. The `Dropdown` stays because it is a control of the panel's own action row
   * — rendered *inside* the panel, so it paints above the scrim on no rung's say-so, exactly as
   * the printing, category and label pickers one column over do.
   *
   * **What it costs against the menu's picker is the folder tree and the Theory/Live question.**
   * The tree becomes a dim second fact per row, and the variant is `DEFAULT_VARIANT` — which is
   * the collection cabinet's own answer for a one-press filing (`useCardMenuDeps`' `toDeck`), on
   * its argument: this press is filing rather than deck-building, and a reader who means the plan
   * has the deck editor.
   *
   * `sortOptions` and never a bare `localeCompare` — the app's option-list rule, so a picker
   * cannot read one way on one machine and another on a reader's.
   */
  const deckOptions: DropdownOption[] = useMemo(() => {
    const named = new Map(deckFolders.map((f) => [f.id, f.name]));
    return sortOptions(
      decks.filter((d) => !d.archived),
      (d) => d.name,
    ).map((d) => ({
      value: String(d.id),
      label: d.name,
      hint: d.folderId === null ? undefined : named.get(d.folderId),
    }));
  }, [decks, deckFolders]);

  /**
   * `Edit` — start editing one row, on the card and the finish that row already is.
   *
   * The reader's own `View as …` goes with the read-only view it was a part of: from here the
   * foil control says what the copy *is*, and a view left standing would put the rail's shop link
   * on a finish the copy does not have.
   */
  const startEdit = (row: CollectionRow) => {
    // A deck's copy cannot change its finish or its printing here (issue #1537) — the deck reads
    // it at both, so it is said rather than entered into an edit whose every press is refused.
    const held = deckCustodyRefusal(collectionFolders, row, "change this copy");
    if (held !== null) {
      setRefusal(held);
      return;
    }
    setRefusal(null);
    setViewedFinish(null);
    editCopy(cardId, copyFinish(row), row.id);
  };
  /** The picker `Edit` becomes when more than one row holds this printing — see
   *  {@link editableRows}. Sorted by drawer first, since that is what tells two rows apart. */
  const copyOptions: DropdownOption[] = useMemo(
    () =>
      sortOptions(editableRows, (row) => {
        const { label, hint } = copyOption(row);
        return `${hint} ${label}`;
      }).map((row) => {
        // A copy in a deck's group is listed — it is one of the reader's — and out of reach, with
        // the reason as its tooltip (issue #1537).
        const held = deckCustodyRefusal(collectionFolders, row, "change this copy");
        return {
          value: String(row.id),
          ...copyOption(row),
          ...(held === null ? {} : { disabled: true, title: held }),
        };
      }),
    [editableRows, collectionFolders],
  );
  /**
   * **The caret goes back to the edit slot whenever the slot's control is replaced under it.**
   * `Edit` becomes `Done` and `Done` becomes `Edit` (or the picker), and each swap unmounts the
   * element that had focus — so without this a keyboard reader's next Tab starts from `<body>`.
   * Only when focus really was lost: a reader who has since moved it somewhere keeps it there.
   */
  const editSlot = useRef<HTMLSpanElement>(null);
  const editing = scope.copy !== null;
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (wasEditing.current === editing) return;
    wasEditing.current = editing;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    editSlot.current?.querySelector<HTMLElement>("button")?.focus();
  }, [editing]);

  const artist = card === null ? null : artistOf(card, face, melded);

  /**
   * Whether this panel is quoting a price at all — and therefore whether the footer's second
   * footnote has anything to be about.
   *
   * **`CardModalArt`'s own gate, read here rather than reimplemented.** That column draws one
   * cell per finish and draws *no* cells for a printing whose `finishes` is empty — which is not
   * the same claim as "this card is free": nothing is known about how it is sold, so nothing is
   * priced. `parseFinishes` is the one reader of that column, so the two conditions cannot drift
   * into a footer dating prices that are not on screen.
   */
  const priced =
    card !== null &&
    // **Two sources of prices on this panel, and the sentence dates both.** The art column's own
    // cells are the first, one per finish of the *open* printing; the printings list below the
    // controls is the second, and it prices every other printing of the card. A card whose own
    // `finishes` column is null draws no cells of its own and still shows a column of figures in
    // that list — so gating this on the open card alone left those figures undated, which is
    // spec §5's one requirement about them.
    (parseFinishes(card.finishes).length > 0 || (printings.data?.items.length ?? 0) > 0);

  return (
    <>
      {/* The panel's own scroller lives on the grid below; this wrapper is the flex column
          `Dialog`'s panel expects a body to be.

          **`flex-auto` rather than `flex-1`, and it is half of {@link PANEL_SIZE}'s height rule.**
          `flex-1` is `flex: 1 1 0%`, and a zero basis contributes *nothing* to an auto-height
          column's content height — so with the panel sized from its content this box would report
          0, the panel would sit at its `min-h` floor at every window size, and the fix would be
          present and inert. `flex: 1 1 auto` reports what is in it and still shrinks to nothing
          under `max-h-full`, which is what `min-h-0` beside it is for. */}
      <div ref={panelRef} className="flex min-h-0 flex-auto flex-col">
        {/* This panel's own refusals only. The card menu's writes, and the two `Add to` buttons below
            that share them, answer with a toast (`useCardMenuDeps`), which is where a write made
            from a menu that has already closed can be told. */}
        <CardMenuRefusal error={refusal} className="mx-5 mt-3 shrink-0" />

        {/* **What `Edit` turned on, said where the reader is looking** — the controls it changed
            look almost exactly as they did (`View as foil` became `Set as foil`, a printing row
            that browsed now writes), so the mode has to be named rather than inferred. */}
        {scope.copy !== null && (
          <p
            className={cn(
              "mx-5 mt-3 shrink-0 rounded-md border border-accent/40 px-3 py-2",
              "text-xs text-dim",
            )}
          >
            <span className="text-accent">Editing</span>{" "}
            {copyRow === null
              ? "this copy"
              : `${copyOption(copyRow).label} in ${copyOption(copyRow).hint}`}
          </p>
        )}

        {error !== null && (
          <p role="alert" className="mx-5 mt-3 text-sm text-destructive">
            Couldn't read this card — {error}
          </p>
        )}
        {!pending && error === null && card === null && (
          <p className="mx-5 mt-3 text-sm text-dim">This printing is no longer in the card data.</p>
        )}

        {card !== null && (
          <div
            className={cn(
              // **Below `@min-[640px]/card` there are no columns at all**: one scroller, and
              // every block stacked in it, the rail's entries included. The *grid* is the
              // scroller there and the columns are not, which is the one arrangement that gives
              // a phone a single thumb-driven scroll rather than three nested ones.
              // `flex-auto` and not `flex-1`, for the reason spelled on the wrapper above: this
              // is the box whose content the panel's height is now driven *by*, and a zero
              // flex-basis would report none of it.
              "scrollbar-slim grid min-h-0 flex-auto grid-cols-1 gap-5 overflow-y-auto p-5",
              // At and above the fold the grid stops scrolling and each column starts.
              // `grid-rows-[minmax(0,1fr)_auto]` and not a bare `1fr`: an implicit row is
              // `auto`, which sizes to its own content, so the columns' `overflow-y-auto` would
              // have all the room it asked for and never scroll — the same circular clamp
              // `Dialog`'s scrim documents at its own site. The second, `auto` row is where the
              // rail sits at this rung.
              "@min-[640px]/card:grid-rows-[minmax(0,1fr)_auto] @min-[640px]/card:overflow-y-visible",
              "@min-[640px]/card:grid-cols-[18.75rem_1fr]",
              // **The rail's track is `minmax(11rem,max-content)` rather than a bare
              // `max-content`, which is a floor and not a width.** Sized to its content alone it
              // measured 156px in the shipped window — set by whichever rail entry happens to
              // have the longest word, so the column's width was decided by a label rather than
              // by anybody. The floor gives it room without pinning it: a surface whose actions
              // are wider than 11rem still gets the width it needs, and `1fr` in the middle pays
              // for the difference either way.
              "@min-[900px]/card:grid-rows-[minmax(0,1fr)] @min-[900px]/card:grid-cols-[20rem_1fr_minmax(11rem,max-content)]",
              "@min-[1200px]/card:grid-cols-[23.5rem_1fr_minmax(11rem,max-content)]",
            )}
          >
            <div
              className={cn(
                "min-w-0",
                // Spans both rows at the two-column rung, so the picture is not cut off at the
                // height of the controls beside it.
                // **This column never scrolls, and it is not clipped either.** A reader asked
                // for the card to shrink to fit rather than for a bar down the side of it, and
                // `overflow-hidden` is separately forbidden here: a card mid-quarter-turn is a
                // rectangle wider than the box holding it, so a clip at this edge chops its
                // corners off for the length of the turn. Nothing overflows once the picture
                // fits, which is what `CardModalArt` now arranges — this box only has to be a
                // flex column with a definite height for it to fit *into*.
                "@min-[640px]/card:row-span-2 @min-[640px]/card:flex @min-[640px]/card:min-h-0 @min-[640px]/card:flex-col",
                "@min-[900px]/card:row-span-1",
              )}
            >
              <CardModalArt
                // Keyed on the card, so a step throws the column's own state — the broken-image
                // note and the foil view — out with it rather than carrying it to the next card.
                key={scope.copy === null ? cardId : `${cardId}:copy`}
                card={card}
                face={face}
                onFlip={() => setFace((f) => (f === 0 ? 1 : 0))}
                marketplace={marketplace}
                // **The row and not a bare finish**: `DeckFinish` already admits `null`, so a
                // `DeckFinish | null` could not tell "no deck behind the modal" from "a deck row
                // playing a regular copy" — which is exactly what the button's `Set as …` /
                // `View as …` label turns on. A `PaneDeckContext` satisfies the shape
                // structurally, so it goes through unchanged.
                deckRow={scope.deck ?? copyAsRow}
                // The other half of that seed, and the half a deck row cannot supply: a
                // collection tile that *is* a foil, or the deck editor's search panel, writes
                // `paneFinish` when it opens the card. Without it a foil tile opened plain.
                // Through `openedFinish`, so a seed the open printing was never made in seeds
                // nothing rather than the toggle (issue #1561).
                openedAs={openedFinish}
                // **The press is a view change everywhere and a write only where there is a row** —
                // see {@link pickFinish}, which the right-click menu's finish rows call too.
                onPickFinish={pickFinish}
                // What a row of that menu picked, so the picture follows a press made there.
                viewing={viewedFinish}
                // **`melded` is this component's state and not the column's**, which is the whole
                // of why the meld controls are wired this way round: the artist credit at the
                // foot of the panel has to name the illustrator of the face on screen, and it is
                // drawn down there. See {@link artistOf}.
                meld={{ relations, melded, onMeld: setMelded, onOpen: openCard }}
                // A navigation, so the modal goes with it: `setActiveView` clears the open card
                // on its way to Search, which is what closes this panel (issue #503).
                onShowSet={showSetInSearch}
                onContextMenu={artMenu}
              />
            </div>

            <div
              className={cn(
                // **`relative` because this box scrolls**, which is `packages/ui/CLAUDE.md`'s
                // phantom-scrollbar rule: an `sr-only` span is `position: absolute`, and an
                // absolutely positioned descendant of a scroll container with no positioned
                // ancestor is laid out against the *viewport* — so it lands outside the box and
                // the box grows a scrollbar for a caption nobody can see. The column held
                // nothing absolute until the printings list arrived; it draws a rarity gem and a
                // language badge per row and each of those carries one. The two sub-columns
                // below take the same class for the same reason, because at the widest rung the
                // scrolling moves into them.
                "relative flex min-w-0 flex-col gap-5",
                "@min-[640px]/card:col-start-2 @min-[640px]/card:row-start-1",
                "scrollbar-slim @min-[640px]/card:min-h-0 @min-[640px]/card:overflow-y-auto",
                // **Two columns at the widest rung: the printings list on the left, everything
                // that writes to the card on the right.** Below it they are one stack, controls
                // first, which is the order a reader wants when the list is long enough to push
                // them off the screen.
                //
                // **The scrolling moves down a level here and that is the point of the row
                // track.** As one scroller this column would have scrolled the quantity stepper
                // and the pickers away the moment a reader went looking down a 400-row list —
                // the controls are about the card, not about the list, so they must not travel
                // with it. `grid-rows-[minmax(0,1fr)]` and `min-h-0` on both children is what
                // gives each one a definite height to scroll inside; an implicit `auto` row
                // sizes to its own content, so the children would have all the room they asked
                // for and never scroll, which is the same circular clamp the body grid above
                // documents.
                //
                // **`15rem` for the controls, a fixed width against the list's `1fr`.** The
                // controls are four boxes whose widths say nothing about the card; the list is a
                // table whose rows want every pixel that is going. At the 1200 rung this leaves
                // the list about the 352px the docked pane drew it at, which is the width the row
                // was designed for.
                "@min-[1200px]/card:overflow-y-visible",
                // Two tracks only where there is something to put in the first one — see
                // `hasControls`. Without controls this stays a flex column and the list takes it
                // whole, which is the same box it had before the split.
                hasControls &&
                  cn(
                    "@min-[1200px]/card:grid @min-[1200px]/card:grid-cols-[15rem_minmax(0,1fr)]",
                    "@min-[1200px]/card:grid-rows-[minmax(0,1fr)]",
                  ),
              )}
            >
              {/* **First in the source and first on the screen, at every rung.** The controls
                  lead the stack below 1200 and take the left-hand column above it, so the caret
                  never crosses back over the list to reach them and a screen reader hears the
                  quantity stepper before a table that can be 865 rows long. The columns were the
                  other way round for one commit; putting the list on the left made the source
                  and the reading order disagree at exactly one rung, for nothing. */}
              {hasControls && (
                <div
                  className={cn(
                    "relative min-w-0",
                    "@min-[1200px]/card:col-start-1 @min-[1200px]/card:row-start-1",
                    "@min-[1200px]/card:flex @min-[1200px]/card:min-h-0 @min-[1200px]/card:flex-col",
                    "scrollbar-slim @min-[1200px]/card:gap-5 @min-[1200px]/card:overflow-y-auto",
                  )}
                >
                  <CardModalControls
                    card={card}
                    scope={scope}
                    quantity={quantity}
                    onQuantityChange={changeQuantity}
                    categories={categoryOptions}
                    onPickCategory={pickCategory}
                    onCreateCategory={makeCategory}
                    labels={labelOptions}
                    labelId={deckCard?.labelId ?? null}
                    onPickLabel={pickLabel}
                    onCreateLabel={makeLabel}
                  />
                  {entryTags !== null && (
                    <div className="mt-4 @min-[1200px]/card:mt-0">
                      <EntryTagsEditor
                        target={entryTags.target}
                        tags={entryTags.tags}
                        id={entryTagsId}
                        disabled={entryTags.disabledHint !== undefined}
                        disabledHint={entryTags.disabledHint}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* **Outside the controls wrapper, because it is not a control.** It is the
                  sub-1200 copy of the rail's grimoire block, drawn at every rung and hidden by
                  its own class at the widest one — so it must not inherit the wrapper's
                  condition. It did for one commit, and the counts vanished on the search and
                  tags walls, which are exactly the surfaces with no controls to draw. */}
              <InlineCounts counts={counts} scope={scope} />

              <div
                className={cn(
                  // **A flex column at every rung**, because `CardModalPrintings` hands back two
                  // children now: the button that opens the printings wall, and the section it
                  // stands over. The gap is what separates them; the section's own `border-t`
                  // draws the rule under the button.
                  "relative flex min-w-0 flex-col gap-3",
                  // `col-start-2` where there are two tracks; `flex-1` where the parent stayed a
                  // flex column because there was nothing to put in the first one. Each is inert
                  // under the other's layout, so both are unconditional.
                  "@min-[1200px]/card:col-start-2 @min-[1200px]/card:row-start-1",
                  "@min-[1200px]/card:flex-1",
                  // **This column does not scroll; the list inside it does.** Its heading, its
                  // sort control and its count line stay put while the rows move, which they
                  // cannot do if the scroller is out here — so all this box does is hand the
                  // section a definite height to divide between its own head and body.
                  "@min-[1200px]/card:flex @min-[1200px]/card:min-h-0 @min-[1200px]/card:flex-col",
                )}
              >
                <CardModalPrintings
                  card={card}
                  scope={scope}
                  items={printings.data?.items ?? []}
                  total={printings.data?.total ?? 0}
                  // **`card.oracleId !== null` is load-bearing.** The printings query is
                  // `skipToken` for a card with no oracle id, and a skipped query reports
                  // `isPending` forever — so without this the list would say "Loading printings…"
                  // for the rest of the session on exactly the cards that have none.
                  loading={printings.isPending && card.oracleId !== null}
                  error={printings.isError ? ipcError(printings.error) : null}
                  marketplace={marketplace}
                  // One write at a time: every row sends the same `from` printing, and the write
                  // in flight is in the middle of moving it.
                  busy={deck.swapPrinting.isPending || moveCopy.isPending}
                  // **The same callback the combobox had, unchanged** — and its meaning is the
                  // load-bearing part: with a deck row behind the modal this *swaps the deck's
                  // printing* (`useDeck.swapPrinting`), with no deck row it browses
                  // (`viewPrinting`). Moving the control must not move that.
                  onPick={pickPrinting}
                  onViewAll={() => {
                    if (card.oracleId === null) return;
                    openAllPrintings({
                      cardId: card.id,
                      oracleId: card.oracleId,
                      name: card.name,
                      deck: scope.deck,
                      // The reader is asking about *this card*, not repointing a wish — see
                      // `PrintingsRequest.wish`, where the field is required so that every caller
                      // has to say which it means.
                      wish: null,
                      // …unless `Edit` is on, when a press on the wall moves this copy instead.
                      copy:
                        scope.copy === null
                          ? undefined
                          : {
                              id: scope.copy.entryId,
                              finish: copyRow === null ? paneFinish : copyFinish(copyRow),
                            },
                    });
                  }}
                />
              </div>
            </div>

            <div
              className={cn(
                "min-w-0",
                "@min-[640px]/card:col-start-2 @min-[640px]/card:row-start-2",
                "@min-[900px]/card:col-start-3 @min-[900px]/card:row-start-1",
                "scrollbar-slim @min-[900px]/card:min-h-0 @min-[900px]/card:overflow-y-auto",
                // **The rule between the options and the content, and it is drawn at exactly the
                // rung where there is something to divide.** At `@min-[900px]/card` and above the
                // rail is the grid's third column, standing beside the controls; below it the
                // rail is `row-start-2` — *under* those controls, in the same column — where a
                // left border would be a vertical line with nothing on either side of it.
                //
                // `pl-5` matches the grid's own `gap-5`, so the line sits midway in the 20px
                // gutter rather than hard against the first word of `Options`. It is the
                // mockup's `border-left` on this column, which the first implementation dropped.
                "@min-[900px]/card:border-l @min-[900px]/card:border-border @min-[900px]/card:pl-5",
              )}
            >
              <CardModalRail
                card={card}
                scope={scope}
                actions={railActions}
                counts={counts}
                marketplace={marketplace}
                // The finish the rail's last row shops for — see `railFinish` for why the reader's
                // own `View as …` press outranks the two stored answers while those two fold
                // rather than rank, and why a deck row's plain copy arrives as `null`.
                finish={railFinish}
              />
            </div>
          </div>
        )}

        {/* **Outside the scrollers**, which is spec §2's one instruction about this row: the way
            to add a card must not be somewhere a reader has to scroll to find. */}
        <div className="shrink-0 border-t border-border px-5 py-3">
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            {/* **The panel's two footnotes, stacked in the row's left corner rather than under
                it.** Both used to hang below something: the credit under this row, and
                `pricesAsOf` under `CardModalArt`'s price cells. Neither may cost the panel a rung
                of height — a footer that grows is height taken off the picture — so they are a
                flex *item* of the action row now, and the two lines sit one above the other in
                the space the buttons leave.

                **`flex-1` and never a content basis, which is the whole of why this shares the
                row rather than breaking it.** `flex: 1 1 0%` gives these a hypothetical size of
                zero, so they can never push the buttons onto a second line; the sentences wrap
                inside whatever is left instead. With `basis-auto` the credit's max-content is
                wider than the slack at every rung below ~1200 and the row would wrap on almost
                every card — which is the arrangement this replaced, drawn sideways.
                `min-w-0` because a flex item's floor is its min-content and a long illustrator's
                name would otherwise hold the row open.

                Below the phone fold the group beside this is `w-full`, so it takes a line of its
                own and these get one too — above the buttons rather than below them, which is
                the wrap the reader asked for and not a new rung. Measured in the shipped window
                at a 390px panel: the footnotes 55px over a 44px action line, the footer 132 tall
                and nothing crushed. */}
            <div className="min-w-0 flex-1 text-[0.7rem] leading-relaxed text-dim">
              {/* **Required wherever art is shown**, which is Scryfall's usage rule rather than a
                  courtesy — the artist and the source have to be identifiable in the same
                  interface that draws the picture. The artist is the one whose art is *on
                  screen*, which is why {@link artistOf} takes the face **and the meld view**: the
                  two sides of a double-faced card are not always the same illustrator, and
                  neither are the two halves of a meld, so a credit naming the open card while a
                  counterpart's picture is up would be the wrong illustrator under the right
                  art. */}
              {card !== null && (
                <p>
                  {artist !== null && <>Illustrated by {artist}. </>}
                  Card images © Wizards of the Coast · Data © Scryfall
                </p>
              )}
              {/* Spec §5: a price is never shown without saying how old it is — and, now that
                  there is more than one answer, whose it is. `pricesAsOf` says which of the two
                  clocks this marketplace runs on: the card-data sync for the blob-backed pair,
                  the last price-feed refresh for the two this app downloads.

                  **{@link priced} is `CardModalArt`'s own `finishes.length > 0`, moved with the
                  sentence rather than dropped.** A printing whose finishes are unknown draws no
                  price cells at all, so a line dating prices that are not on screen would be a
                  caption about nothing. */}
              {priced && <p>{pricesAsOf(marketplace)}</p>}
            </div>

            {/* The chevrons and the three presses, as one group, so the wrap below the phone fold
                is a whole action row moving rather than the buttons splitting around a sentence.
                **`w-full` here is what gives them that line**, and it is doing that job alone:
                the `order-first w-full` on the `Add to deck` dropdown below is inert and has been
                since this modal was written. `Dropdown` puts a caller's `className` on its
                *trigger* and keeps a wrapper `<div>` of its own as the flex item (`fill` is the
                prop that widens that wrapper), so the class sizes a button to 100% of a box that
                is already content-width. Measured in the shipped window at a 390px panel: the
                three controls sit on one 44px line at 85 / 98 / 132px, with `Add to deck` last
                rather than first and full-width nowhere. Reported rather than fixed — `fill` is a
                boolean and would widen the trigger at *every* rung, which is a change to the wide
                panel nobody asked for. */}
            <div className="flex w-full flex-wrap items-center justify-end gap-2 @min-[640px]/card:w-auto">
              {/* Where the window has no room for flanks the pair sits in this row rather than
                  off the panel's edges — {@link useFlankRoom} decides which, because the room
                  they need is the scrim's and the scrim is the window. That includes the
                  desktop's own 1024px floor, so this is a placement a desktop reader sees. */}
              {chevrons}
              {/* **`Edit`, on the collection's own surface and nowhere else** (issue #564). A
                  collection card opens read-only, the way it always has; this is the one press
                  that makes its foil control and its printing rows write to the copy. Drawn only
                  where there is a copy of this printing to edit, and as a picker where there is
                  more than one — the modal will not choose a row for the reader. */}
              {scope.surface === "collection" && (
                <span ref={editSlot} className="contents">
                  {scope.copy !== null ? (
                    <button
                      type="button"
                      aria-label="Done editing"
                      onClick={stopEditingCopy}
                      className={cn(ACTION_PRIMARY, PRESS, FOCUS)}
                    >
                      Done
                    </button>
                  ) : editableRows.length === 1 ? (
                    <button
                      type="button"
                      aria-label="Edit this copy"
                      onClick={() => editableRows[0] && startEdit(editableRows[0])}
                      className={cn(ACTION, PRESS, FOCUS)}
                    >
                      Edit
                    </button>
                  ) : editableRows.length > 1 ? (
                    <Dropdown
                      // An action rather than a setting, like `Add to deck` beside it: the
                      // placeholder is what it always reads.
                      value=""
                      onChange={(id) => {
                        const row = editableRows.find((r) => String(r.id) === id);
                        if (row !== undefined) startEdit(row);
                      }}
                      options={copyOptions}
                      placeholder="Edit"
                      label="Copy to edit"
                      className={ACTION}
                    />
                  ) : null}
                </span>
              )}
              <button
                type="button"
                // **The name is the long form at every rung and the visible words shorten**, so a
                // test, a screen reader and voice control all read one name whatever the panel is.
                // Two spans swapped by a container query would join into "WishlistAdd to wishlist"
                // wherever the query does not resolve — which is every test in this repo.
                aria-label="Add to wishlist"
                disabled={target === null}
                onClick={() => target !== null && deps.addToWishlist(target, null)}
                className={cn(ACTION, "disabled:opacity-40", PRESS, FOCUS)}
              >
                <span className="@min-[900px]/card:hidden">Wishlist</span>
                <span className="hidden @min-[900px]/card:inline">Add to wishlist</span>
              </button>
              <button
                type="button"
                aria-label="Add to collection"
                disabled={target === null}
                onClick={() =>
                  target !== null &&
                  deps.addToCollection(
                    target,
                    // The copy on screen, else the most ordinary finish this printing is sold in —
                    // the same finish the art menu's `Add to → Collection` files. See
                    // `collectFinish`.
                    collectFinish,
                    null,
                  )
                }
                className={cn(ACTION, "disabled:opacity-40", PRESS, FOCUS)}
              >
                <span className="@min-[900px]/card:hidden">Collection</span>
                <span className="hidden @min-[900px]/card:inline">Add to collection</span>
              </button>
              <Dropdown
                // The trigger *is* the button: `value=""` never matches an option, so the
                // placeholder is what it always reads — which is right for a control that performs
                // an action rather than holding a setting. Picking a deck writes and leaves the
                // trigger saying `Add to deck` again.
                value=""
                onChange={(deckId) => {
                  if (target === null || addToDeck === null) return;
                  addToDeck(
                    [target],
                    Number(deckId),
                    DEFAULT_VARIANT,
                    decks.find((d) => String(d.id) === deckId)?.name,
                  );
                }}
                options={deckOptions}
                placeholder="Add to deck"
                label="Add to deck"
                // A gallery can hold dozens of decks, which is exactly the list that needs a box.
                searchable
                searchLabel="Search decks"
                // `null` where nothing mounted `CardToDeckProvider` — the picker cannot write, so it
                // is out of reach rather than drawn and inert. That is `useOptionalAddCardToDeck`'s
                // documented shape one layer up.
                disabled={target === null || addToDeck === null}
                // Meant as full width and first below the phone fold, where a right-aligned row of
                // three would be three cramped targets — it is the press this row exists for.
                // **It has never done either, and the class is kept as the statement of intent
                // rather than as a working rule**: `Dropdown` lands a caller's `className` on its
                // trigger and stays a content-width wrapper `<div>` in the flex row, so `w-full`
                // is 100% of a box that is already the button's size and `order-first` orders an
                // only child. Driven at a 390px panel on 2026-09-03: last in the row, 132px wide.
                // The group above carries the wrap that keeps the rung usable; making this one
                // fill needs `fill`, which is a boolean and would widen it at every rung too.
                className={cn(
                  ACTION_PRIMARY,
                  "order-first w-full @min-[640px]/card:order-none @min-[640px]/card:w-auto",
                )}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * The grimoire figures, drawn **inline** — the other half of `CardModalRail`'s block.
 *
 * **All four artboards show these counts; the rail draws them only at `@min-[1200px]/card`.** So
 * `@min-[1200px]/card:hidden` here is not a duplicate but the complement: exactly one of the two
 * is visible at every width. Without it the counts vanish below 1200px with every test green,
 * because jsdom resolves no container query and both copies are in the DOM at once.
 *
 * A row rather than the rail's column, because this sits under the controls in a column that is
 * already wide — and it wraps, so the phone rung stacks it instead of squeezing four figures onto
 * one line.
 */
function InlineCounts({ counts, scope }: { counts: RailCounts; scope: CardModalScope }) {
  const deckLine =
    scope.deck === null || counts.deck === null
      ? null
      : // One text node, because a CSS `gap` is not a word separator to the accessible-name
        // computation — `4×` and `in Burn spells` in two elements read as "4×in Burn spells".
        `${counts.deck}× in ${scope.deck.categoryName}`;

  return (
    <div className="flex flex-col gap-1 border-t border-border pt-3 text-sm @min-[1200px]/card:hidden">
      {/* **The same accent the rail's copy takes, and the pairing is the point.** These two are
          one block at two rungs — exactly one is ever visible — so a colour applied to one of
          them is a heading that changes hue when the window is resized. `CardModalRail` carries
          the argument for the accent itself. */}
      <h3 className="text-xs uppercase tracking-wide text-accent">In your grimoire</h3>
      <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <Figure label="Owned" value={counts.owned} />
        <Figure label="Wished" value={counts.wished} />
        <Figure label="In decks" value={counts.decks} />
        {counts.inDeck !== null && <Figure label="In this deck" value={counts.inDeck} />}
      </dl>
      {deckLine !== null && <p className="text-xs text-dim">{deckLine}</p>}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-dim">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * The open card as every card menu describes one — `CardDetailPane`'s `paneTarget`, copied out
 * before that file was deleted rather than imported from it.
 */
function cardTarget(card: CardDetail) {
  return {
    cardId: card.id,
    name: card.name,
    setCode: card.setCode,
    collectorNumber: card.collectorNumber,
    oracleId: card.oracleId,
    finishes: card.finishes,
    typeLine: card.typeLine,
  };
}
