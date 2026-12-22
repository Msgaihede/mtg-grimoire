import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useContextMenu } from "@/components/menu/useContextMenu";
import { useTooltip, type TooltipBinder } from "@/components/tooltip/useTooltip";
import { FinishMark } from "@/components/FinishMark";
import { GameChangerMark } from "@/components/GameChangerMark";
import { ManaText } from "@/components/ManaText";
import { OwnedBadge } from "@/components/OwnedBadge";
import { PageRule, PageTitle } from "@/components/PageBar";
import { RarityGem } from "@/components/RarityGem";
import { VirtualTable, type TableColumn } from "@/components/table/VirtualTable";
import { buildCardMenu, type CardMenuTarget } from "@/features/card/cardMenu";
import { listWalkStops, usePublishCardWalk } from "@/features/card/cardWalk";
import { rowHasBackFace } from "@/features/card/printings";
import { useCardMenuDeps } from "@/features/card/useCardMenuDeps";
import { AddToCollectionButton, REVEAL_ON_HOVER } from "@/features/collection/AddToCollection";
import type { DragPayload } from "@/features/decks/dnd";
import { TagChips } from "@/features/tags/TagChips";
import { TagSearchPanel } from "@/features/tags/TagSearchPanel";
import { useTagSelection } from "@/features/tags/useTagSelection";
import { parseFinishes, soleFinish } from "@/lib/finish";
import { finishTreatments } from "@/lib/treatment";
import { unreleasedLabel, unreleasedStamp } from "@/lib/unreleased";
import { WALL_CARD_VARIANT } from "@/lib/images";
import { ipc, ipcError, type CardSummary } from "@/lib/ipc";
import type { Marketplace } from "@/lib/marketplace";
import { statusLine } from "@/lib/motion";
import { pricesAsOf } from "@/lib/prices";
import { priceRange } from "@/lib/priceRange";
import { LAYER } from "@/lib/layers";
import { useAppStore } from "@/lib/store";
import { useDeskWidth } from "@/lib/useDeskWidth";
import { useDockHeight } from "@/lib/useDockHeight";
import { useFilterQuickBar } from "@/lib/useFilterQuickBar";
import { cn } from "@/lib/utils";
import { CardGrid } from "./CardGrid";
import { FilterBar } from "./FilterBar";
import { FilterQuickBar } from "./FilterQuickBar";
import { countOf } from "./resultCount";
import { chipsOf, useHandoffReport } from "./searchHandoff";
import { useCardSearch, type CardSearch } from "./useCardSearch";

/**
 * The six columns of the search table. The last is 2.5rem of quick-add: a 24px button and
 * the room to reach it.
 *
 * Name and type are `2fr`/`1fr` rather than `1fr` and a 16rem cap. A capped track is
 * *inflexible*: grid grows it to its cap out of the free space **before** any `fr` track is
 * fed, so on a narrow window with the card pane open the type column took its 16rem and the
 * name column was left with nothing — a row of mana symbols overflowing a zero-width track
 * across the set beside it. Two flexible tracks share the squeeze instead: at 1280px with
 * the pane open every column keeps a readable share, and closed they measure 381/190 where
 * the cap gave 315/256 — the name, which is what identifies a row, now truncates last.
 *
 * The keys are the backend's, verbatim: `SEARCH_SORTS` in `crates/grimoire-core/src/search.rs`. A key
 * that does not match one there is dropped silently at the far end, which is a header that
 * does nothing.
 *
 * A function of the marketplace rather than a module constant, because the Price column is:
 * the sentence in its header names the marketplace and the figures in its cells are read out
 * of that marketplace's currency. Rebuilt only when the marketplace changes — see the
 * `useMemo` in {@link Results}, which is what keeps this off the per-render path.
 */
function columnsFor(marketplace: Marketplace, tip: TooltipBinder): TableColumn<CardSummary>[] {
  const asOf = pricesAsOf(marketplace);
  const currency = marketplace.currency;
  return [
    {
      key: "name",
      width: "minmax(0,2fr)",
      header: "Name",
      sortable: true,
      cellClassName: "flex items-baseline gap-2",
      cell: (card) => (
        <>
          <span className="truncate">{card.name}</span>
          {/* The printed symbols, from the bundled font — the same rule as the detail pane:
            a cost is read as symbols, and `{1}{W}{U}` is a wire format. */}
          <ManaText source={card.manaCost} className="shrink-0 text-xs" />
          {/* The three marks the tile carries over its art, in the cell that identifies the row —
            because they are facts about the *card*, and the table's other five columns are
            about the printing. One truth, stated the same way in both layouts. */}
          <OwnedBadge owned={card.ownedQuantity} wishlisted={card.wishlisted} />
          {/* The table shows no art, so the glyph carries the whole of what the wall's sheen
            says: this printing exists in one finish and it is not the assumed one. */}
          {(tileFinish(card) || tileTreatment(card).length > 0) && (
            <FinishMark finish={tileFinish(card) ?? "nonfoil"} treatments={tileTreatment(card)} />
          )}
          {/* And the crown, beside it, for the most card-level fact of the lot: the Commander
            bracket counts this one. Over the art it shares the finish chip; here it is a
            sibling of the finish glyph, because a 12px mark in the identifying cell is what
            both layouts have room for and a boxed "GC" badge would out-shout the name it
            annotates. Unlike the finish it needs no `soleFinish`-style derivation — the
            backend has already flattened the column's NULL into `false`. */}
          {card.gameChanger && <GameChangerMark name={card.name} />}
          {/* The words the wall's chip stands for — the table has no art to mark. */}
          {tileUnreleased(card) && (
            <span
              className="shrink-0 rounded-sm border border-accent/60 px-1 text-[10px] font-semibold uppercase leading-4 tracking-wide text-accent"
              {...tip(unreleasedLabel(card.releasedAt ?? ""))}
            >
              Unreleased
            </span>
          )}
          {/* What a collapsed row stands for. Drawn only past one, because "×1 printings" on
            the 17 588 cards that have a single printing — and on *every* row once All
            printings is on — would be a column of noise saying nothing. */}
          {card.printings > 1 && (
            <span className="shrink-0 text-xs text-dim">×{card.printings} printings</span>
          )}
        </>
      ),
    },
    {
      key: "set",
      width: "8rem",
      header: "Set",
      sortable: true,
      cellClassName: "font-mono text-dim",
      // `setName` is nullable and the code is not, so the code is what is shown; the full name
      // rides along as the tooltip when there is one. Mono because a collector number is data
      // — the same rule as the grid caption and `CardChin`'s printing line.
      //
      // **No `whenClipped` here — the tooltip says the set's *name* and the span shows its
      // *code*, so gating the panel on whether the code happens to be clipped would gate it on
      // something unrelated to the words it carries.** At the search table's 8rem column,
      // `MH3 · 234` never clips, so `whenClipped` never opened at all: the rule is stated at
      // `CardChin`'s `printingTitle`, which inherited it from the docked pane's printings row
      // that this one matches. `block truncate` stays for the visual clip alone — an inline span
      // ignores the grid cell's width and `truncate` needs a real layout box to act on.
      cell: (card) => (
        <span className="block truncate" {...tip(card.setName)}>
          {card.setCode.toUpperCase()} · {card.collectorNumber}
        </span>
      ),
    },
    {
      key: "type",
      width: "minmax(0,1fr)",
      header: "Type",
      sortable: true,
      cellClassName: "truncate text-dim",
      cell: (card) => card.typeLine ?? "—",
    },
    {
      key: "rarity",
      width: "6rem",
      header: "Rarity",
      sortable: true,
      // Gem dot plus tinted word, exactly as the grid tiles caption a rarity — the two views
      // show the same fact and there is no reason for it to look like two facts.
      cell: (card) => <RarityGem rarity={card.rarity} withLabel className="max-w-full" />,
    },
    {
      key: "price",
      width: "6rem",
      header: "Price",
      sortable: true,
      firstDir: "desc",
      // Spec §5: a price is never shown without saying how old it is. The detail pane has room
      // to say it in the open; a 36px header row does not, so the same sentence rides as the
      // column's tooltip and inside its accessible name. The label *begins* with the visible
      // word, which is what keeps an overriding `aria-label` legitimate here (WCAG 2.5.3,
      // label in name) — "Price" still selects this column for anyone driving it by voice.
      headerTitle: asOf,
      headerLabel: `Price. ${asOf}`,
      headerClassName: "text-right",
      cellClassName: "text-right font-mono tabular-nums",
      // The spread across the printings the row stands for. Uncollapsed both ends are the
      // row's own price, so this renders exactly what `formatPrice(card.price, …)` would.
      //
      // The span covers the printings that have a price **at the marketplace the query named**,
      // so the same collapsed row's range is legitimately narrower at one marketplace than at
      // another — or absent at one and present at another, which is an em dash rather than a
      // borrowed number.
      cell: (card) => priceRange(card.priceLow, card.priceHigh, currency),
    },
    {
      key: "actions",
      width: "2.5rem",
      // Nothing to show, and a header a screen reader still needs: an unnamed column is
      // announced as "column 6" for every row.
      header: "Actions",
      srOnlyHeader: true,
      // The row opens the card on any click and on Enter or Space, and every one of those
      // lands here too: without stopping them, recording a copy would also open the card, and
      // typing `12` into the quantity box would scroll the list a screenful.
      interactive: true,
      cell: (card) => (
        <AddToCollectionButton
          className={REVEAL_ON_HOVER}
          target={{
            cardId: card.id,
            name: card.name,
            setCode: card.setCode,
            collectorNumber: card.collectorNumber,
            // Both ride on `CardSummary`, which is what lets a row be honest: the popup
            // offers the finishes this printing exists in — the backend checks the enum and
            // not the card, so a foil-only printing would otherwise take a nonfoil entry —
            // and a wish made here can be for the card rather than for this printing.
            oracleId: card.oracleId,
            finishes: parseFinishes(card.finishes),
          }}
        />
      ),
    },
  ];
}

/**
 * What a tile carries when it is dragged: the printing it draws, and nothing about this view.
 *
 * At module scope because it must hold still — the wall re-registers a tile's drag when this
 * changes identity, and a fresh arrow per render would do that on every scrolled row (see
 * `CardGrid`'s `dragPayload`).
 *
 * The tiles only. The table beside them is the view for *comparing* — five columns of facts
 * and a price — and a row there is read rather than picked up; the drag sources spec §1 names
 * are the wall's tiles, the two lists that are inventories, and the pane's printings.
 */
const tileDrag = (card: CardSummary): DragPayload => ({
  kind: "card",
  cardId: card.id,
  name: card.name,
  // What files the card when it is let go somewhere with no column to point at — the sidebar's
  // Decks entry. `autoCategoryFor`'s only input, carried rather than looked up (`dnd.ts`).
  typeLine: card.typeLine,
});

/**
 * The finish a result row's printing *is*, for the sheen over its art.
 *
 * Only the printings that leave no choice — foil-only and etched-only. Module scope for
 * `tileDrag`'s reason: the wall re-registers a tile when a callback's identity changes.
 */
const tileFinish = (card: CardSummary) => soleFinish(card.finishes);

/**
 * What a result row's printing is *called* — Surge Foil, Halo Foil, Serialized — for the chip
 * over its art and the glyph in the table's Name cell.
 *
 * Read against {@link tileFinish} rather than against the printing, and that pairing is the
 * whole rule: a foil word describes the *shiny* copy, so a printing sold in both finishes gets
 * none of it here (1 434 of them are). A trait — serialized, thick stock, a poster — survives
 * that fence, because the cardboard is that in either finish; those are what let a row with no
 * sole finish carry a mark at all.
 *
 * Module scope for {@link tileFinish}'s reason.
 */
const tileTreatment = (card: CardSummary) => finishTreatments(card.promoTypes, tileFinish(card));

/**
 * Whether a tile's card is one the Commander bracket counts — the crown, in the same top-right
 * chip as the finish mark.
 *
 * A field read and nothing more, where {@link tileFinish} beside it is a derivation: the backend
 * flattens `cards.game_changer`'s NULL into `false`, so there is no third state to fence and no
 * "which finish leaves no choice" question to answer. Module scope for `tileDrag`'s reason all
 * the same — the wall re-registers a tile's drag when a callback's identity changes, and this one
 * travels the same path.
 *
 * The deck editor's docked panel keeps a copy of its own,
 * and says at its site why: that wall passes no `finish`, so its chip holds the crown alone
 * and the pair of callbacks there is genuinely a different pair.
 */
const tileGameChanger = (card: CardSummary) => card.gameChanger;

/**
 * The mark on a result whose printing is **not out yet** — a red icon in the tile's chin whose
 * tooltip says its release date and image day (issues #940, #965, #1458). The search's default row
 * keeps these printings, which are legal nowhere until their release day, so the wall has to say
 * which ones they are.
 *
 * Module scope for {@link tileGameChanger}'s reason, and shared with
 * the deck builder's search panel: a spoiler stamped on one wall and bare on another would be
 * the mark meaning something about the wall rather than the card.
 */
export const tileUnreleased = (card: CardSummary) =>
  unreleasedStamp(card.setCode, card.releasedAt, undefined, card.imageUpdatedAt);

/**
 * The card a right-click on a result is about — the same object for a tile and for a table row,
 * because the two layouts draw one list of printings.
 *
 * **No `finish`.** A search row is a *printing*, not a copy: the reader has not said which
 * finish they hold, so "Add to → Collection" offers the ones this printing exists in rather
 * than choosing one for them. That is exactly the field the collection's and the wishlist's
 * adapters do fill, and the difference between the three surfaces is this one line.
 *
 * `typeLine` travels because `CardSummary` carries it and a menu add is filed by what the card
 * does — the same fact, from the same row, that {@link tileDrag} hands a drop.
 *
 * **The `finish` omission is the whole content of this function**, so a second copy of it is a
 * second place for a surface to start choosing a finish nobody named.
 */
function cardTarget(card: CardSummary): CardMenuTarget {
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

/**
 * The width the result list must keep beside the tag sidebar, in px — the collection's
 * `CARD_FLOOR`/`TABLE_FLOOR` pair, for its reasons: one tile and its chrome in grid view, and the
 * table's fixed columns plus a name column worth having in table view. Below it the sidebar is
 * drawn over the results rather than beside them (`useDeskWidth`).
 */
const CARD_FLOOR = 192;
const TABLE_FLOOR = 680;

/**
 * Card search: a filter bar, every match in one scroll — and, since issue #937, **tag search in a
 * collapsible sidebar on the right**, where the separate Tagger page used to be.
 *
 * The result list is virtualised because an unfiltered search matches the whole database
 * — ~117 k rows — and the page opens on exactly that.
 *
 * ## The tag sidebar
 *
 * The deck editor's docked card search, reused: `CardSearchPanel` chrome around the Tagger page's
 * rail (`TagSearchPanel`). Picked tags are **this page's filter**, held here by
 * `useTagSelection` and ANDed into `useCardSearch` as `tagTerms`, so they keep narrowing the wall
 * while the sidebar is a rail — and the chips row above the filter bar, drawn whenever a tag is
 * picked, is where they are seen and taken off. The sidebar's body is what reads the taxonomies,
 * and it mounts only once the reader opens it; whether it is open and how wide it was dragged are
 * both remembered across restarts.
 *
 * The arrangement is the collection's docked column: a row (`deskRef`) holding the page's column
 * and a `sticky self-start` dock, pinned at `quick.dockTop` while the wall scrolls `main` past it,
 * its height written by `useDockHeight`. Too narrow for the list beside it, the sidebar is drawn
 * over the results instead — the same rule, which is also what keeps it usable in the light app's
 * desktop face at 1024px.
 */
export function SearchPage() {
  /**
   * **The set another surface asked this page to show** — `store.ts`'s `pendingSearchSet`, whose
   * one writer is the card modal's set name (issue #503).
   *
   * Two ways in, because the press lands on this page in two states. **Mounting**, which is the
   * usual case — the reader was on another view — it is a seed: `initialSet` below, so the first
   * request is already the set's. **Already mounted**, from a card opened off this page's own
   * wall, it is a render-phase adjustment rather than an effect, for `CollectionPage`'s
   * `pendingFolder` reasons: the wall changes in one pass, and a `setState` inside an effect body
   * is a lint failure here.
   *
   * `appliedSet` is the guard that makes the adjustment terminate — the hand-off stays in the
   * store until the effect below spends it, so a render in between must not apply it twice — and
   * it is seeded with the hand-off the page mounted on, which the seed has already applied. It
   * goes back to `null` once the store has, so pressing the same set's name again still lands.
   */
  const pendingSet = useAppStore((s) => s.pendingSearchSet);
  // The order that set asked to open in — only the Coming soon widget names one (issue #1214).
  // Spent with the set by the same `clearPendingSearchSet`.
  const pendingSort = useAppStore((s) => s.pendingSearchSort);
  const clearPendingSet = useAppStore((s) => s.clearPendingSearchSet);
  // The header's quick search hand-off (issue #1098) — `pendingSearchText`, answered exactly as
  // the set is above: a seed on a mount, a render-phase adjustment on a page already mounted, and
  // `appliedText` as the guard until the effect spends it. The picked tags are put down too: a
  // card asked for by name must not be hidden by a tag chip left standing from the last search.
  const pendingText = useAppStore((s) => s.pendingSearchText);
  const clearPendingText = useAppStore((s) => s.clearPendingSearchText);
  // An agent's search (the MCP tool `show_search`) — `pendingSearchHandoff`, answered as the text
  // is: a seed on a mount, a render-phase adjustment on a page already mounted, spent by an effect.
  // Its tags are the picked chips, in place of whatever chips were standing.
  const pendingHandoff = useAppStore((s) => s.pendingSearchHandoff);
  const clearPendingHandoff = useAppStore((s) => s.clearPendingSearchHandoff);
  // Seeded without the picked chips when the page mounts on a hand-off, as `initialSet` and
  // `initialText` seed the rest: the first request is built from the first render's terms, so
  // putting the chips down in render (below) would still have sent the set with them. An agent's
  // search seeds its own chips instead, for the same reason.
  const tags = useTagSelection({
    withoutChips: pendingSet !== null || pendingText !== null,
    initialChips: pendingHandoff ? chipsOf(pendingHandoff) : null,
  });
  const search = useCardSearch({
    initialSet: pendingSet,
    initialSort: pendingSort,
    initialText: pendingText,
    initialHandoff: pendingHandoff,
    rememberAs: "search",
    tagTerms: tags.tagTerms,
  });
  const { query, searchKey } = search;
  const view = useAppStore((s) => s.searchView);
  const [appliedSet, setAppliedSet] = useState(pendingSet);
  if (pendingSet !== null && pendingSet !== appliedSet) {
    setAppliedSet(pendingSet);
    search.showOnlySet(pendingSet, pendingSort);
  } else if (pendingSet === null && appliedSet !== null) {
    setAppliedSet(null);
  }
  // The picked tags are put down with the set (issue #1562), for the text hand-off's reason
  // below: "the cards in this set" is the whole question, and a tag chip left standing from the
  // last search would narrow the wall — or empty it — while the Set chip claimed the set.
  // A page already mounted puts them down here; a mount was seeded without them above. Outside
  // the `appliedSet` guard and terminating on its own: the hand-off is spent at the first
  // commit, and a cleared selection has no chips.
  if (pendingSet !== null && tags.selection.chips.length > 0) tags.clearTags();
  useEffect(() => {
    if (pendingSet !== null) clearPendingSet();
  }, [pendingSet, clearPendingSet]);
  const [appliedText, setAppliedText] = useState<string | null>(null);
  if (pendingText !== null && pendingText !== appliedText) {
    setAppliedText(pendingText);
    if (tags.selection.chips.length > 0) tags.clearTags();
    // A mount has seeded these already, so there it rewrites what is there with the same values.
    search.showOnlyText(pendingText);
  } else if (pendingText === null && appliedText !== null) {
    setAppliedText(null);
  }
  useEffect(() => {
    if (pendingText !== null) clearPendingText();
  }, [pendingText, clearPendingText]);
  // The agent's search, guarded by its `id` rather than by its contents: every hand-off has an id
  // of its own, so the same search asked twice still lands, and one asked while another waits
  // replaces it. Seeded with the hand-off the page mounted on, which the seeds above have applied,
  // and **never put back to `null`** once the store is spent, unlike `appliedText`: it names the
  // search this wall now shows, which is what the report to the waiting tool is about.
  const [appliedHandoffId, setAppliedHandoffId] = useState(pendingHandoff?.id ?? null);
  if (pendingHandoff !== null && pendingHandoff.id !== appliedHandoffId) {
    setAppliedHandoffId(pendingHandoff.id);
    tags.replaceChips(chipsOf(pendingHandoff));
    search.showHandoff(pendingHandoff);
  }
  useEffect(() => {
    if (pendingHandoff !== null) clearPendingHandoff();
  }, [pendingHandoff, clearPendingHandoff]);
  // And what that search shows, told to the tool waiting on it — once, when the wall has answered.
  useHandoffReport(search, appliedHandoffId);

  // **The filter quick bar** (spec 2026-09-29): a one-row copy of the page's filters that docks at
  // the top of `main` once the whole `FilterBar` block — row, open tray, stated filters — has
  // scrolled above it, so a reader deep in the wall can narrow it without scrolling back up.
  //
  // The block is held in *state* through a callback ref rather than in a `useRef`, because the
  // hook builds its `IntersectionObserver` from the element it is handed: a ref object changes
  // without a render, so an observer built on the first commit (when `.current` was still null)
  // would never be rebuilt onto the real node. State makes the element's arrival a render.
  //
  // `view === "grid"` is the fence and not a detail: in table view the section is `h-full` and
  // `VirtualTable` is its own scroller, so the filter row never leaves `main` and there is nothing
  // to stand in for. The hook answers hidden there without building an observer at all.
  const [filterRow, setFilterRow] = useState<HTMLDivElement | null>(null);
  const quick = useFilterQuickBar(filterRow, view === "grid");

  // **The tag sidebar's row and dock** — `CollectionPage`'s pair, for its reasons: the desk is the
  // only width the sidebar can honestly be judged against, and the dock's height is the visible
  // part of `main` below the row's top, inset by the quick bar while it is down.
  const deskRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const { maxPanelWidth, roomy, overWidth } = useDeskWidth(
    deskRef,
    view === "table" ? TABLE_FLOOR : CARD_FLOOR,
  );
  useDockHeight(dockRef, deskRef, quick.dockTop);
  const picking = tags.selection.chips.length > 0;

  // Warm the images for the page that just landed, so its first paint is not a wall of
  // empty frames. The grid's own overscan mounts two rows of off-screen `<img>`s, which
  // covers the *next scroll*; this covers the *next page*. Grid only — the table shows no
  // art to warm.
  //
  // Keyed on an identity of the newest page rather than on `query.data`: an infinite
  // query hands back a new `data` object on every background refetch, and re-firing there
  // would re-walk 50 already-cached images for nothing. The page count alone is not
  // enough either — `keepPreviousData` means a new search with the same number of pages
  // never moves it, so the search the reader actually typed would be the one page that
  // never got warmed.
  const pages = query.data?.pages;
  const pageCount = pages?.length ?? 0;
  const latestPage = pages?.[pageCount - 1]?.items;
  const isPlaceholder = query.isPlaceholderData;
  const latestKey = `${searchKey}|${pageCount}|${latestPage?.[0]?.id ?? ""}`;
  useEffect(() => {
    // Placeholder rows belong to the search *before* this one; they are already warm, and
    // the real page is one render away.
    if (view !== "grid" || isPlaceholder) return;
    if (!latestPage || latestPage.length === 0) return;
    // Fire-and-forget by design: the command resolves as soon as the work is queued, and
    // a tile whose prefetch failed simply fetches when it renders.
    void ipc
      .prefetchImages(
        latestPage.map((c) => c.id),
        // The wall's own variant, never a literal: warming a size the tiles do not ask for
        // reports success and leaves every tile to fetch cold — see `WALL_CARD_VARIANT`.
        WALL_CARD_VARIANT,
      )
      .catch(() => {});
    // `latestPage` and `view` are both deliberately out of the dependency list.
    // `latestPage` is a fresh array on every render, and `latestKey` is the part that
    // means "a different page is now the newest one". `view` is read but not depended on:
    // it is a guard, not a trigger. Depending on it would make every table→grid toggle
    // re-send the newest page — 50 keys the grid warmed when they landed and the tiles
    // will hit from disk anyway — which is the same wasted round trip `latestKey` exists
    // to avoid. The cost is that a page which arrives *while the table is showing* is
    // never warmed, not even on the switch back: those tiles fetch as they mount, which
    // is exactly how the grid behaved before this effect existed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestKey, isPlaceholder]);

  return (
    <section
      className={cn(
        "flex flex-col gap-4",
        // **`h-full` is the table's, not the page's.** `VirtualTable` is `min-h-0 flex-1
        // overflow-auto`, so it has a height only while every box above it has one — this
        // section pinned to `main`'s height is the top of that chain, and without it the table
        // collapses to nothing.
        //
        // The wall wants the opposite: under `CardGrid`'s `grow` it is as tall as its rows, the
        // section grows with it and `main` is what scrolls — so in grid view the filter row
        // scrolls away with the top of the page. Nothing pins it; `FilterBar` is not sticky and
        // has not been for a long time (this paragraph said it was `sticky top-0` until
        // 2026-09-29). What stands in for it once it has gone is `FilterQuickBar`, the first
        // child below (spec 2026-09-29). The one thing a clamp would still break is that bar:
        // its wrapper is `sticky`, and a section one screen tall is a containing block one
        // screen tall, so the bar would travel off the top with the section's end.
        view === "table" && "h-full",
      )}
    >
      {/* **First child, before the heading**: the wrapper is `sticky top-0 h-0`, so it has to
          sit at the section's top edge for its sticky range to be the whole section, and it is
          the first thing a caret meets when it is down. `-mb-4` is the section's `gap-4`
          cancelled: the wrapper is zero-height and mounts only while the bar is shown or the
          caret holds it, so without the margin the gap it brings would shove the whole page
          16px down at the moment the bar appears — the layout jump the `h-0` box exists to
          avoid. */}
      {/* The picked tags lead the bar while there are any — the Tagger page's arrangement, and
          its `widest` fold for the room they take. No floor control: it is set once, on the page
          row. */}
      <FilterQuickBar
        search={search}
        shown={quick.shown}
        className="-mb-4"
        manaValuesFrom={picking ? "widest" : "wide"}
        lead={
          picking ? (
            <TagChips
              selection={tags.selection}
              onRemove={tags.removeTag}
              onToggleMode={tags.toggleTagMode}
              singleLine
              emptyMessage={null}
            />
          ) : undefined
        }
      />

      {/* Not shown: the page bar beside the filter row draws the view's name, and this heading
          names the view for assistive tech in the words it always had — so the bar's title is a
          `div` (`AppShell`'s "a plain line where the page already has one"). */}
      <h2 className="sr-only">Card search</h2>

      <div ref={deskRef} className={cn("flex gap-4", view === "table" && "min-h-0 flex-1")}>
        {/* `min-w-0`, or a long card name in the table pushes the column past its share and
            takes the sidebar's width; `min-h-0 flex-1` is the table's height chain, one level
            in, and exactly what a growing wall must not be given. */}
        <div className={cn("flex min-w-0 flex-1 flex-col gap-4", view === "table" && "min-h-0")}>
          {/* The picked tags, over the filter row they refine — drawn only while there are any,
              so a page nobody has used tag search on carries no row for it. Wiring
              `onFloorChange` is what draws the art weight control at all. */}
          {picking && (
            <TagChips
              selection={tags.selection}
              onRemove={tags.removeTag}
              onToggleMode={tags.toggleTagMode}
              onFloorChange={tags.setFloor}
            />
          )}

          {/* `rootRef` hands the hook above the whole block — row, tray, stated filters — whose
              bottom edge is the quick bar's trigger. */}
          {/* **The page bar, drawn by the filter row** ("Page & Section Headings", option A,
              2026-10-21): the title as the row's first item (`lead`) and the rule under the
              filter block, so naming the page costs no height — this view had no top row to give
              the title, and a row of its own cost the wall 45px (the owner's note). The count
              stays the result line's, where it always was. */}
          {/* `-mt-2`: the page bar's 12px above the row rather than `main`'s 20 (`PageBar`). */}
          <div className="-mt-2 flex flex-col gap-3">
            <FilterBar
              search={search}
              rootRef={setFilterRow}
              lead={<PageTitle title="Search" titleAs="div" />}
            />
            <PageRule />
          </div>

          <Results search={search} />
        </div>

        {/* The dock: `sticky` so the sidebar stays put while the wall scrolls `main`,
            `self-start` so the row's stretch does not draw it as tall as the wall, and
            `LAYER.popup` only while it is drawn over the results — a `sticky` box is a stacking
            context, so the number has to be here, and the table's sticky header would otherwise
            paint through it. Its `top` is the quick bar's inset, the number `useDockHeight` is
            handed, so the two cannot disagree. */}
        <div
          ref={dockRef}
          className={cn("sticky flex shrink-0 self-start", overWidth !== undefined && LAYER.popup)}
          style={{ top: quick.dockTop }}
        >
          <TagSearchPanel
            tags={tags}
            roomy={roomy}
            overWidth={overWidth}
            maxWidth={maxPanelWidth}
          />
        </div>
      </div>
    </section>
  );
}

/**
 * The one line that says what the result area is currently showing.
 *
 * Exported for the deck editor's docked panel, which shows the same six states over the same
 * hook in a 384px column. Two copies of these sentences would be two answers to "why is this
 * list empty" — and the one that matters most (an empty database still syncing, which is not
 * a search that missed) is the one a second copy would be likeliest to get wrong.
 */
/**
 * The sentence a failed search owes the reader, or `null` — `ipcError`'s over the search's own
 * refusal, or the hold a refused tag lookup puts it under (issue #1165).
 *
 * The second arm is not a refusal of this query at all: the query was never run, and query-core
 * reports a disabled query as *pending*, so left alone `summaryOf` would say "Searching…" under a
 * search that is never going to go out. The reason itself is `TagQueryRow`'s to say, beside its
 * Try again; this line says only what it did to the wall.
 */
export function failureOf(search: CardSearch): string | null {
  if (search.query.isError) return ipcError(search.query.error);
  return search.tagLookupFailure === null
    ? null
    : "Search on hold. Couldn't look up the tags in the search box.";
}

export function summaryOf(search: CardSearch, failure: string | null): string {
  const { query, rows, total, totalIsCapped, unfiltered } = search;

  if (rows.length === 0) {
    // With no rows there is nothing to caption, so this line carries the whole story.
    if (failure) return failure;
    if (query.isPending) return "Searching…";
    // An unfiltered search asks for everything, so an empty answer to it is a statement
    // about the database, not about the query. Saying "no cards match" here would blame
    // the user for a sync that has not finished.
    return unfiltered
      ? "No card data yet. Waiting for the first update."
      : "No cards match these filters.";
  }

  const count = countOf(total, totalIsCapped);
  if (query.isFetchingNextPage) return `${count} · loading more…`;
  if (query.isFetching) return `${count} · searching…`;
  return count;
}

/**
 * The wall's owned/wishlisted badge — read off the row alone, so held still at module scope: an
 * arrow in the JSX was a changed prop on the memoised wall and every memoised tile on each render
 * of {@link Results} (a page landing, a card opened, the caret walking), so every mounted tile
 * was redrawn for nothing (2026-11).
 */
const tileOwnedBadge = (card: CardSummary) => (
  <OwnedBadge owned={card.ownedQuantity} wishlisted={card.wishlisted} />
);

/** The tile's one control, built from the row alone — module scope for {@link tileOwnedBadge}'s reason. */
const tileAddAction = (card: CardSummary) => (
  <AddToCollectionButton
    align="start"
    className={cn(REVEAL_ON_HOVER, "static")}
    // Over the art, so backed — the table row above is on a panel and is not.
    tone="art"
    target={{
      cardId: card.id,
      name: card.name,
      setCode: card.setCode,
      collectorNumber: card.collectorNumber,
      oracleId: card.oracleId,
      finishes: parseFinishes(card.finishes),
    }}
  />
);

function Results({ search }: { search: CardSearch }) {
  const { query, rows, total, totalIsCapped, searchKey, marketplace } = search;
  const tip = useTooltip();
  // Only the Price column and the tooltip binder depend on it, and a `TableColumn[]` rebuilt
  // every render would re-key every header — so it is rebuilt when the marketplace changes and
  // not otherwise. `tip`'s own identity never changes (`useTooltip` memoises it on the context
  // alone), so it costs the memo nothing to depend on it too.
  const columns = useMemo(() => columnsFor(marketplace, tip), [marketplace, tip]);
  // The currency both layouts quote in, named once. It is the marketplace's and never a bare
  // `Intl.NumberFormat`: the table's Price column reads it out of `columnsFor` above and the
  // wall's chin reads it here, so the two cannot end up drawing one search in two currencies.
  const currency = marketplace.currency;
  // Read here rather than taken as a prop: the layout is the result area's own business,
  // and the page above it only needs to know which pager is live.
  const view = useAppStore((s) => s.searchView);
  // Opening a card is a store write and nothing else — `App` owns the pane, so the list
  // never has to know whether one is open, only which card is in it.
  const selectCard = useAppStore((s) => s.setSelectedCardId);
  const selectedCardId = useAppStore((s) => s.selectedCardId);

  /**
   * These results as a **walk**, so the printings modal's chevrons and arrow keys step along them.
   *
   * Published from here rather than derived in the modal for `cardWalk.ts`'s reason: the order is
   * the query's, narrowed by a filter bar and sorted by whichever header was last clicked, and
   * `AllPrintingsDialog` is mounted at `App` level with no way to ask. **From `rows` rather than
   * from either layout**, which is what keeps the two agreeing — the wall and the table draw the
   * same list in the same order, and a walk built inside one of them would be a walk the other
   * did not have.
   *
   * Memoised because the hook requires it: an array rebuilt on every render republishes an
   * identical walk under a new identity, and a search page re-renders on every keystroke.
   */
  const walk = useMemo(
    () =>
      listWalkStops(rows, (card) => ({
        cardId: card.id,
        oracleId: card.oracleId,
        name: card.name,
      })),
    [rows],
  );
  usePublishCardWalk("these results", walk);

  /**
   * The right-click menu, built here rather than in either layout: one object for the page, as
   * `CardMenuDeps` asks — the two views are the same list, and a menu whose writes differed
   * between them would be two answers to one question.
   */
  const { menu, menuKey } = useContextMenu();
  const { deps: menuDeps } = useCardMenuDeps();
  /** One row's or one tile's handler. The item list is a **thunk** inside `menu`, so a wall of
   *  forty pays for nothing until a reader actually right-clicks one of them. */
  const cardMenu = useCallback(
    (card: CardSummary, picked: readonly CardSummary[] = [], flip = false) =>
      menu(() =>
        buildCardMenu(
          { ...cardTarget(card), flip },
          { ...menuDeps, picked: picked.map(cardTarget) },
        ),
      ),
    [menu, menuDeps],
  );
  /** The same menu on Shift+F10 and the ContextMenu key. Wired everywhere `cardMenu` is, because
   *  a menu only a mouse can open is a menu half this app's readers do not have. */
  const cardMenuKey = useCallback(
    (card: CardSummary, picked: readonly CardSummary[] = [], flip = false) =>
      menuKey(() =>
        buildCardMenu(
          { ...cardTarget(card), flip },
          { ...menuDeps, picked: picked.map(cardTarget) },
        ),
      ),
    [menuKey, menuDeps],
  );

  // query-core keeps `data` when a fetch fails, so `isError` arrives with every page that
  // did load still in hand. Reading it as "show the error instead" would throw away 400
  // rows because page 9 hit the ingest's database lock, or because a window-focus refetch
  // failed on results the reader was part way through.
  const failure = failureOf(search);
  const empty = rows.length === 0;

  // **The wall's slots, held still** (2026-11) — `CardSearchBody`'s arrangement. `CardGrid` and
  // every tile on it are memoised, and this component renders on every page that lands, every
  // `isFetchingNextPage` flip and every card opened; an arrow here was a changed prop on every
  // tile each time. Each is held on exactly what it reads (the two that read only the row are
  // module functions above).
  const tilePrintings = useCallback(
    (card: CardSummary) =>
      card.printings > 1 ? (
        <span
          {...tip(`${card.printings} printings match these filters`)}
          className={cn(
            "block whitespace-nowrap tabular-nums text-text",
            "text-[calc(10px*var(--mark-scale,1))] leading-none",
          )}
        >
          {card.printings} printings
        </span>
      ) : null,
    [tip],
  );
  const money = useCallback(
    (card: CardSummary) => priceRange(card.priceLow, card.priceHigh, currency),
    [currency],
  );
  // On the four fields rather than `query`, which is a new object per render. A failed page or one
  // landing is a new callback, which is what re-runs the wall's paging effects at the moments the
  // answer moves — see `CardGrid`'s `onNeedNextPage`.
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError } = query;
  const { fetchMore } = search;
  const onNeedNextPage = useCallback(
    (want?: number) => {
      const more = hasNextPage && !isFetchNextPageError;
      if (more && !isFetchingNextPage) fetchMore(want);
      return more;
    },
    [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchMore],
  );

  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        // The section's `h-full` reasoning, one level in: `min-h-0 flex-1` is what hands the
        // table a definite height to scroll inside, and is exactly what a growing wall must not
        // be given — a flex item told to fill a bounded column cannot also be as tall as its
        // own content.
        view === "table" && "min-h-0 flex-1",
      )}
    >
      {/* One live region, mounted for the life of the view: a region that appears together
          with its text announces nothing, because there was no change for a screen reader
          to notice. The rows stay outside it — a live region wrapped around a virtualised
          list would read out every row that scrolls into the DOM. */}
      <p
        role="status"
        className={cn(
          empty ? "py-16 text-center text-sm" : "text-xs",
          empty && failure ? "text-destructive" : "text-dim",
        )}
      >
        {summaryOf(search, failure)}
      </p>

      {/* The banner grows into place rather than shoving the results list down by its whole
          height the instant a page fails. The animated element is the wrapper and carries only
          `overflow-hidden`: `statusLine` takes `height` to 0, and under `box-sizing:
          border-box` a box with its own padding and border can never be shorter than the two
          of them, so an animated element wearing either would bottom out short and jump the
          rest. `role="alert"` stays on the element that holds the sentence. */}
      <AnimatePresence initial={false}>
        {!empty && failure && (
          <motion.div {...statusLine} className="overflow-hidden">
            <div
              role="alert"
              className="flex items-center gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <span className="min-w-0">
                {query.isFetchNextPageError
                  ? "Couldn't load more cards"
                  : "Couldn't refresh these results"}{" "}
                — {failure}
              </span>
              {query.isFetchNextPageError && (
                <button
                  type="button"
                  onClick={() => void query.fetchNextPage()}
                  className="ml-auto shrink-0 rounded-md border border-destructive/40 px-2 py-1 transition-colors hover:bg-destructive/20 motion-reduce:transition-none"
                >
                  Try again
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* A write the menu started answers with a toast — its receipt or its refusal — raised by
          `useCardMenuDeps` once the closed menu's write lands; there is no line for it here. */}

      {!empty &&
        (view === "grid" ? (
          <CardGrid
            rows={rows}
            listKey={searchKey}
            // **This wall grows and `main` scrolls it — the page is one long page.** The first of
            // the four page-width walls to say so, on 2026-09-03; the collection's and the
            // wishlist's followed on 2026-09-08 (and the retired Tags page's on 2026-09-29), so
            // every page-width wall grows in grid view now. The two bounded
            // surfaces that must keep a scroller of their own are untouched — see `CardGrid`'s
            // `grow`, which carries why the deck editor's 206px docked panel and
            // `AllPrintingsDialog` are not this.
            grow
            // Which zoom is this wall's. The search is its own section, so a reader who sizes
            // the results up here has not touched the collection or the deck editor's column —
            // see `CardGrid`'s `zoomSection` for why it is required rather than defaulted.
            zoomSection="search"
            // Ctrl and Shift build a set of tiles here, and a drag from any member carries all
            // of them into a deck (issue #214). Its own scope, so a set made on this wall is
            // invisible to the collection and the wishlist — and is discarded the moment the
            // reader picks a card on either.
            selectionScope="search"
            selectedId={selectedCardId}
            onSelect={selectCard}
            // The arrow keys walk the wall, and the selection walks with them — which on this
            // page means the card pane really does move to the card the caret lands on, because
            // the `selectedId` above and the `onSelect` beside it are the same store field the
            // pane reads. `CardGrid`'s own `arrowNav` carries which walls pass this, and why the
            // printings modal does not.
            arrowNav
            // Spec §1's first drag source: a tile is a printing the reader can carry to a
            // deck's category column or to the sidebar. The click paths beside it — the quick-add below,
            // the pane the art opens — are unchanged; this is speed, not capability.
            dragPayload={tileDrag}
            // Spec §7: "'owned' badges appear in search once a wish is fulfilled." Drawn
            // unconditionally because the badge is its own guard — on a browse of the whole
            // database almost every tile has nothing to say, and says nothing.
            badge={tileOwnedBadge}
            // How many printings this tile stands for, opposite the owned badge. Past one
            // only: on a wall where every tile said "1" the mark would be chrome.
            //
            // **It says the word, in the wall's own chip** (2026-08-15). Two shapes came before
            // it and each dropped something: `×132` was an abbreviation whose meaning lived in a
            // tooltip, and `CountTag` — the deck editor's slanted banner — was a bare `132` whose
            // meaning lived in one *shape*, shared with "copies in this pile" and told apart only
            // by which surface you were looking at. A count on a search tile is the one statement
            // in this app that has room to name itself, so it does: `12 printings` reads without
            // a hover, without a legend, and without knowing what the other surface draws.
            //
            // Always plural, and that is the `> 1` guard's doing rather than an oversight.
            //
            // The word is the whole statement now, so it is plain visible text — no `aria-hidden`
            // and no `sr-only` twin, which is the difference between a mark you can read and a
            // mark you can only be told about. The `title` survives for the one thing the corner
            // has no room to say: the number counts the printings that got past the *filters*, so
            // a search narrowed to one set reports the printings in that set and not the card's
            // whole print run.
            //
            // 10px rather than the caption's 12: "428 printings" at 12px is over half a 170px
            // tile, and this box sits on the card's own name. It is as high as `CardGrid`'s
            // corner goes (4px in, clear of the art's rounded corner) — at the default zoom that
            // is 4–18px against a printed nameplate at roughly 8–22px, so the box clears the
            // card's top border and overlaps the name.
            //
            // **All three of those figures are figures at 100% zoom, and the mark holds its place
            // at every other stop now.** It did not: the type was a fixed 10px and the corner a
            // fixed 4px inset, so by ~2× the box had climbed out of the nameplate into the border
            // strip above it and the words in it were a fifth the height of the name they sat on.
            // It reads `--mark-scale` — the tile's own factor, `lib/cardZoom.ts` — so 10px on a
            // doubled card is 20px on a doubled nameplate, which is the same reading.
            topLeft={tilePrintings}
            // The 12 366 foil-only and 892 etched-only printings, which Scryfall's art has
            // no way to show — see `soleFinish`.
            finish={tileFinish}
            treatment={tileTreatment}
            // The crown, in the same chip as that mark. Held still at module scope like every
            // other callback this wall is handed.
            gameChanger={tileGameChanger}
            // A spoiler's release date, as a red chip in its art's bottom-left corner.
            unreleased={tileUnreleased}
            // What the chin says one copy costs — **the spread**, because a collapsed row stands
            // for every printing that got past the filters and one figure would be a claim about
            // one of them. `priceRange` is the helper the table's Price column is built from, so
            // the two drawings of one search cannot quote different money; equal ends collapse to
            // a single price, which is what keeps `$2.15–$2.15` off the 17 588 cards in the corpus
            // that have exactly one printing.
            //
            // Spec §5 — a price is never shown without saying how old it is — is answered once
            // under this wall rather than on forty tooltips, which is why this slot is a bare
            // figure.
            money={money}
            // The whole tile is the target: the art, its two corner marks and the caption.
            // A two-sided card turns over from its tile — the flip button under the column and
            // the menu's "Flip card" (issue #844). The table layout passes neither, so it offers
            // neither.
            flips={rowHasBackFace}
            cardMenu={cardMenu}
            cardMenuKey={cardMenuKey}
            // The tile's one control, built from the row it is about: the popup offers the
            // finishes this printing exists in — a foil-only card must not take a nonfoil
            // entry — and a wish made here can be for the card rather than for this piece of
            // cardboard. `static` hands the anchoring to the tile's caption, so a 256px
            // popup on a 170px tile opens from the tile's left edge instead of off the
            // scroller's.
            action={tileAddAction}
            // `want` is a Ctrl+A walk's — the rows it is still owed, fetched in pages as large as
            // the backend answers (`useCardSearch`'s `fetchMore`) — and the answer is whether
            // rows are still to come, which keeps the app's busy mark up while the walk fetches.
            onNeedNextPage={onNeedNextPage}
          />
        ) : (
          <VirtualTable
            rows={rows}
            columns={columns}
            label="Search results"
            // The printing, so a quick-add left open over a list that refetches under an
            // Owned/Missing filter closes rather than adding to the card that moved up (#1111).
            rowKey={(card) => card.id}
            // `null` is ARIA's "the total is unknown", which is exactly what a capped count
            // is: 5 000 would be a smaller lie than 20, but still a lie.
            total={totalIsCapped ? null : total}
            // Changing the sort changes the query key and therefore this, so a re-sorted
            // list starts at the top through the scroll-reset that was already there.
            listKey={searchKey}
            sort={search.sort}
            onSort={search.toggleSort}
            // A row opens the card, from the mouse and from the keyboard both — the table is
            // the view for comparing prices, and being unable to open the one you picked
            // would make it a dead end for anyone not using a mouse.
            onActivate={(card) => selectCard(card.id)}
            isSelected={(card) => card.id === selectedCardId}
            // The same menu the wall's tiles offer, on the row that stands for the same
            // printing. A right-click is not an activation: `onActivate` above is a left click
            // and the two keys, and neither of them fires for this one.
            //
            // The row's own `onKeyDown` runs first and is not replaced: it answers Enter and
            // Space (opening the card), and `menuKey` answers Shift+F10 and the ContextMenu key.
            // Two handlers for one event, because the row already had one — dropping `props`'
            // would take the keyboard's route to the *card* away in the act of adding one to
            // its menu.
            renderRow={(props, card) => (
              <div
                {...props}
                onContextMenu={cardMenu(card)}
                onKeyDown={(e) => {
                  props.onKeyDown?.(e);
                  cardMenuKey(card)(e);
                }}
              />
            )}
            onNeedNextPage={() => {
              // `isFetchNextPageError` is a stop, not a detail: a failed page leaves
              // `hasNextPage` true with the reader still at the bottom, so without it this
              // fires on every render — a tight retry loop against a database that is
              // already saying no. The banner's Try again button is the way back.
              if (query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError) {
                void query.fetchNextPage();
              }
            }}
          />
        ))}

      {/* **Spec §5: a price is never shown without saying how old it is** — and, with five
          marketplaces in the picker, whose it is. `pricesAsOf` answers both, and names which of
          the two clocks this marketplace runs on: the card-data sync for the blob-backed pair,
          the last price-feed refresh for the two this app downloads itself.

          **Said once, under the wall, rather than on every tile.** The wall's chins each carry a
          bare figure, and forty tooltips saying the same sentence would be the same statement
          made forty times — the argument the deck's `PriceStrip` and the card pane both already
          make, and the reason the chin's money slot is a plain string.

          **Grid only.** The table states it in the Price column's own header (`columnsFor`
          above), so drawing it here as well would say it twice in one view. Drawn rather than
          hung on a `title`, which is what the card pane and `TheoryDiffDialog` decided for the
          same reason: a hover is not a reader. */}
      {!empty && view === "grid" && (
        <p className="shrink-0 text-[0.7rem] text-dim">{pricesAsOf(marketplace)}</p>
      )}
    </div>
  );
}
