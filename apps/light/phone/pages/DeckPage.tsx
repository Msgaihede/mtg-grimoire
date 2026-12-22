import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  Ellipsis,
  LayoutGrid,
  List,
  Plus,
  TriangleAlert,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { ManaText } from "@grimoire/ui/components/ManaText";
import {
  deckCardName,
  deckCardShort,
  deckCardNoted,
} from "@grimoire/ui/features/decks/cardControl";
import { deckStats } from "@grimoire/ui/features/decks/DeckStats";
import { tracksCollection } from "@grimoire/ui/features/decks/deckKind";
import { notedOracleIds } from "@grimoire/ui/features/decks/deckNotes";
import { buildGroups, type CardGroup } from "@grimoire/ui/features/decks/grouping";
import { LabelDot } from "@grimoire/ui/features/decks/CardMarks";
import { asSortBy } from "@grimoire/ui/features/decks/sorting";
import { DeckSettingsDialog } from "@grimoire/ui/features/decks/DeckSettingsDialog";
import { exportSubject } from "@grimoire/ui/features/decks/deckExport";
import { filterTally } from "@grimoire/ui/features/decks/filterTally";
import { needleMatches, useDeckCardQuery } from "@grimoire/ui/features/decks/useDeckCardQuery";
import { useDeckCore, type DeckCore } from "@grimoire/ui/features/decks/useDeckCore";
import { useDeckNotes } from "@grimoire/ui/features/decks/useDeckNotes";
import { useDecks } from "@grimoire/ui/features/decks/useDecks";
import { useFormatSpecs } from "@grimoire/ui/features/decks/useFormatSpecs";
import { searchColorDefault } from "@grimoire/ui/features/decks/searchColorDefault";
import { validateForMarks } from "@grimoire/ui/features/decks/validation/engine";
import { ruleBreak, violationsBySlot, violationsFor } from "@grimoire/ui/features/decks/violations";
import type { ColorKey } from "@grimoire/ui/features/search/useCardSearch";
import { splitRail } from "@grimoire/ui/features/decks/views/columns";
import { count } from "@grimoire/ui/lib/counts";
import { FOCUS, FOCUS_INSET } from "@grimoire/ui/lib/focus";
import type { DeckCard, DeckCategory, DeckLabel, DeckRow, DeckVariant } from "@grimoire/ui/lib/ipc";
import type { Marketplace } from "@grimoire/ui/lib/marketplace";
import { formatPrice } from "@grimoire/ui/lib/prices";
import { PRESS_SOFT } from "@grimoire/ui/lib/motion";
import { useMarketplace } from "@grimoire/ui/lib/useMarketplace";
import { cn } from "@grimoire/ui/lib/utils";
import { AddCards } from "../deck/AddCards";
import { actionsLabelOf, CardActions, slotOf, type Acting } from "../deck/CardActions";
import { DeckTile, DeckWall } from "../deck/DeckWall";
import { useDeckView, type DeckView } from "../deck/deckView";
import { shownList } from "../deck/list";
import { Pile } from "../deck/Pile";
import { ReceiptBar, useReceipt } from "../deck/receipt";
import { useSwipeBack } from "../PageStack";
import { upLinkTo } from "../router";
import { phoneDeckDestination } from "../transfer/destinations";
import { ExportSheet } from "../transfer/ExportSheet";
import { ImportSheet } from "../transfer/ImportSheet";
import { TransferPair } from "../transfer/TransferPair";
import { DeckRail } from "./DeckRail";
import { DimNote, ReadError } from "./parts";

/**
 * One deck, read-only, as **one column** — the owner's call for 360px (2026-10-03): the commander
 * first, then each of the deck's piles one above another in the deck's own order, then the piles
 * played beside the deck, then the side rail (the check, the bracket, tokens, the curve, notes and
 * to-do lists). Nothing is laid side by side below 1024px.
 *
 * **Each pile is a wall of cards or a list of rows, the reader's pick** (issue #1779): the header's
 * Grid / List switch, a preference for every deck kept on the device (`deck/deckView.ts`). The
 * wall is the default — `deck/DeckWall.tsx`, the phone's own tiles under the same headings, a
 * pinch stepping their columns as on every wall of this face — and the list is the page as it was
 * drawn before it, one compact row a card. The piles, their order and the rail are the same in
 * both; only what is drawn under each heading changes.
 *
 * **Read through the desktop editor's own query** (`deckDetailQuery`, `["decks", "detail", id,
 * variant, marketplace]`), so a resize across the floor paints the deck from the cache in either
 * direction, and every deck write either face makes refreshes it. Phase 1 keyed its own query
 * and read only the live list; both are gone.
 *
 * **The piles are the desktop's**: `buildGroups` under `category`, so a switched-off pile, an
 * empty one the reader made and a command zone the format has draw exactly as the editor draws
 * them, and `splitRail` cuts the head, the body and the beside-the-deck tail the column views cut.
 * The grouping is always `category` here whatever the deck remembers — a phone page of piles is
 * what the owner asked for, and the regroupings are the editor's controls, not facts about the
 * deck. The order *inside* a pile is the deck's remembered sort, which is a fact the reader chose.
 *
 * **Filtered as the editor's desk is** (issue #1780): one box above the piles, read by the
 * editor's own `useDeckCardQuery`, so a word finds a card by its name or type line and the search
 * syntax (`t:elf`, `cmc>=3`, `otag:ramp`) works here as it does there ({@link DeckFilterBar}).
 */
export function DeckPage({
  deckId,
  picked,
  onPick,
  onOpenCard,
}: {
  deckId: number;
  /** The list the reader switched this deck to — the face's state, see `deck/list.ts`. */
  picked: DeckVariant | null;
  onPick: (list: DeckVariant) => void;
  onOpenCard: (cardId: string) => void;
}) {
  const { marketplace } = useMarketplace();
  const decks = useDecks();
  const listed = decks.decks.find((d) => d.id === deckId);

  /**
   * The list on screen — `shownList`, the one rule this page and the card sheet over it read: the
   * reader's press, else the list the deck remembers, Actual for a deck that keeps no plan. Before
   * the deck has answered it is asked of the gallery's row, which the shared cache usually holds;
   * waiting for it costs nothing on the way in from the gallery and saves reading a list only to
   * throw it away, and a refused list read falls through to Actual.
   */
  const listSettled = !decks.query.isPending;
  const asked: DeckVariant | null =
    shownList(listed ?? null, picked) ?? (listSettled ? "live" : null);

  /**
   * The deck, read **and written** through `useDeckCore` — the desktop editor's own `useDeck`
   * without the app store — under the editor's own key, so a resize across the floor paints the
   * deck from the cache in either direction, and every write either face makes refreshes it.
   */
  const deck = useDeckCore(asked === null ? null : deckId, asked ?? "live");
  const detail = deck.query;
  const row = detail.data?.deck ?? listed ?? null;
  // The guarantee rather than the mechanism, the editor's clamp: a deck that stops keeping a plan
  // must not leave the page reading a list no control here can get back to.
  const variant: DeckVariant = shownList(row, asked) ?? "live";
  const name = row?.name;
  /** What the filter box holds. Here rather than in {@link DeckColumn}, which is a fresh one for
   *  each list: a reader looking a card up in Theory and then in Actual types it once. Kept
   *  nowhere past the page — a deck that opened already narrowed would look like it lost cards. */
  const [filter, setFilter] = useState("");
  const back = {
    view: "decks",
    deckId: null,
    cardId: null,
    folderId: row?.folderId ?? null,
  } as const;
  // A swipe right goes where the `‹` below goes.
  useSwipeBack(back);

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-2 py-1">
        {/* A link, like the tabs: it changes the URL. It lands in the folder the deck is filed
            in, which is where a reader who walked here came from — by a Back when they did, so
            the system's Back does not reopen the deck (`router.ts`'s `up`). */}
        <a
          {...upLinkTo(back)}
          aria-label="Back to decks"
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-md text-dim",
            FOCUS,
          )}
        >
          <ChevronLeft aria-hidden className="size-5" />
        </a>
        {/* Only once there is a name: an empty heading is a stop with nothing to hear at it. */}
        {name ? (
          <h2 className="min-w-0 flex-1 truncate text-base">{name}</h2>
        ) : (
          <span className="flex-1" />
        )}
        {row?.theoryEnabled === true && <VariantSwitch variant={variant} onPick={onPick} />}
        {/* With the name: a switch over a deck that is not there yet, or is gone, has nothing to
            switch. */}
        {row !== null && <ViewSwitch />}
      </div>

      {detail.isLoadingError ? (
        // The read failed, which says nothing about the deck. "Gone" is the sentence below, for a
        // read that succeeded and answered no deck.
        <ReadError>Couldn't load that deck.</ReadError>
      ) : detail.data === null ? (
        <DimNote>That deck is gone.</DimNote>
      ) : detail.data === undefined ? null : (
        <DeckColumn
          key={variant}
          deckId={deckId}
          deck={deck}
          row={detail.data.deck}
          cards={detail.data.cards}
          categories={detail.data.categories}
          labels={detail.data.labels}
          variant={variant}
          marketplace={marketplace}
          filter={filter}
          onFilter={setFilter}
          onOpenCard={onOpenCard}
        />
      )}
    </>
  );
}

/**
 * Theory and Actual — the editor's two-way switch, in its order and with its words: the plan is
 * the list a deck is built in, so it comes first, and `Actual` is the name for the stored `live`.
 * Buttons rather than links, because the list is not a place (see {@link DeckPage}'s state).
 */
function VariantSwitch({
  variant,
  onPick,
}: {
  variant: DeckVariant;
  onPick: (next: DeckVariant) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Deck list"
      className="flex shrink-0 overflow-hidden rounded-md border border-border"
    >
      {(
        [
          { id: "theory", label: "Theory" },
          { id: "live", label: "Actual" },
        ] as const
      ).map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={variant === id}
          onClick={() => onPick(id)}
          className={cn(
            "h-9 px-3 text-xs",
            variant === id ? "bg-accent font-medium text-accent-fg" : "text-dim",
            FOCUS_INSET,
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The two ways a pile is drawn, in the switch's order: the default first. */
const VIEWS: readonly { id: DeckView; label: string; Icon: LucideIcon }[] = [
  { id: "wall", label: "Grid", Icon: LayoutGrid },
  { id: "list", label: "List", Icon: List },
];

/**
 * Grid and List — how the piles are drawn, {@link VariantSwitch}'s shape beside it: a group of
 * two pressed-or-not buttons, because a view is not a place either.
 *
 * **Glyphs, named in words** (`aria-label`): at 360px the header already holds the way back, the
 * deck's name and, on a deck that keeps a plan, Theory / Actual, and two more words would take the
 * name down to a few letters. A grid of squares and a stack of lines are the two glyphs a phone
 * reader already knows for this switch. **`Grid` is the desktop's word** for the deck drawn as
 * tiles (`DeckDesk`'s views), so the two faces name the one view alike.
 */
function ViewSwitch() {
  const view = useDeckView((s) => s.view);
  const setView = useDeckView((s) => s.setView);
  return (
    <div
      role="group"
      aria-label="Deck view"
      className="flex shrink-0 overflow-hidden rounded-md border border-border"
    >
      {VIEWS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          aria-pressed={view === id}
          onClick={() => setView(id)}
          className={cn(
            "flex size-9 items-center justify-center",
            view === id ? "bg-accent text-accent-fg" : "text-dim",
            FOCUS_INSET,
          )}
        >
          <Icon aria-hidden className="size-4" />
        </button>
      ))}
    </div>
  );
}

/**
 * One list of the deck: its figures, its piles in order, then the side rail — and, at the foot of
 * the page, what the reader can do to it: `Add cards`, import and export, `Deck settings`, and the
 * receipt of the last write with its `Undo`.
 *
 * **The writes live here, in one receipt**, because every surface this page opens — a row's action
 * sheet, the add search, the rail's notes and bracket — writes the same deck, and the reader is
 * owed one line saying what the last of them did. The line at the foot of the page goes quiet while
 * a sheet is up and the sheet draws it instead, so it is said once, where the reader is looking.
 */
function DeckColumn({
  deckId,
  deck,
  row,
  cards,
  categories,
  labels,
  variant,
  marketplace,
  filter,
  onFilter,
  onOpenCard,
}: {
  deckId: number;
  deck: DeckCore;
  row: DeckRow;
  cards: readonly DeckCard[];
  categories: readonly DeckCategory[];
  labels: readonly DeckLabel[];
  variant: DeckVariant;
  marketplace: Marketplace;
  /** The filter box's text — the page's state, so it survives a switch of list. */
  filter: string;
  onFilter: (next: string) => void;
  onOpenCard: (cardId: string) => void;
}) {
  const { formatSpecFor } = useFormatSpecs();
  const spec = formatSpecFor(row.formatKey);
  const tracks = tracksCollection(row);
  const notes = useDeckNotes(deckId);
  const noted = useMemo(() => notedOracleIds(notes.notes), [notes.notes]);
  const receipt = useReceipt(deckId);
  const view = useDeckView((s) => s.view);
  /** The page's one scroller — the wall's pinch is heard on it, and its place kept in it. */
  const scroller = useRef<HTMLDivElement>(null);
  // A switch of view starts at the top of the deck. The other view is a different height — a wall
  // of tiles is several times a list of rows — so the offset the reader left would land them
  // somewhere unrelated, or past the piles in the rail. A keystroke in the filter does the same,
  // for the same reason: the piles shrink to the cards it found, and those are at the top. Before
  // paint, so no frame shows that.
  // `scrollTop` rather than `scrollTo`, which jsdom has no element of.
  useLayoutEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [view, filter]);
  /** The row a sheet is open on, followed to wherever a write moves it. */
  const [acting, setActing] = useState<Acting | null>(null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  /**
   * The list on screen as an import destination — the desktop editor's own, bound to the store-free
   * step. **Memoised on identity alone**, `deckDestination`'s rule: what comes back is a component
   * identity, and a fresh one would remount the preview under the reader and take a commander
   * choice with it. An import lands in the list the page is showing, and a `replace` clears at most
   * that one.
   */
  const importInto = useMemo(() => phoneDeckDestination({ deckId, variant }), [deckId, variant]);
  /**
   * The whole list as an export — the editor's `exportSubject`, so the sheet is titled, filled and
   * named as the desktop's `Export deck` is: every row of the list on screen, switched-off piles
   * included (what a format does with a maybeboard is the format's decision, and the sheet says
   * so). Built only while the sheet is up.
   */
  const exported = useMemo(
    () => exportSubject(exporting ? { kind: "deck" } : null, categories, cards, row.name),
    [exporting, categories, cards, row.name],
  );

  const { needle, matching } = useDeckCardQuery(deckId, filter);
  /** The rows the filter leaves, or the deck's own array while nothing narrows — the editor's
   *  test (`DeckDesk`'s `shown`), less the chips this page does not draw. Only the piles read it:
   *  the figures, the rule marks, the rail, the sheets and an export are the whole deck's. */
  const shown = useMemo(
    () =>
      needle === "" && matching === null
        ? cards
        : cards.filter(
            (card) =>
              needleMatches(card, needle) && (matching === null || matching.has(card.cardId)),
          ),
    [cards, needle, matching],
  );
  const filtering = shown !== cards;

  // `buildGroups`' third and last facts, read the way the editor reads them: an empty command
  // zone draws only where the format has one, and `requiresCommander` is `false` while the specs
  // are loading and for a format that has left the seed.
  //
  // Filtered, a pile with no match is left out, where the editor keeps the reader's own empty
  // piles as drop targets: nothing is dropped on a pile here, and a screenful of `No cards` would
  // stand between the reader and the one card they typed.
  const groups = useMemo(() => {
    const all = buildGroups(
      shown,
      categories,
      "category",
      asSortBy(row.lastSortBy),
      row.separateXGroup,
      { requiresCommander: spec?.requiresCommander ?? false },
    );
    return filtering ? all.filter((group) => group.cards.length > 0) : all;
  }, [shown, filtering, categories, row.lastSortBy, row.separateXGroup, spec]);
  const { command, flow, rail } = useMemo(() => splitRail(groups), [groups]);

  // The marks a card wears — `validateForMarks`, the editor's pass for every card *drawn*, parked
  // ones included (issue #134), filed by row slot (issue #554).
  const marks = useMemo(
    () => (spec === null ? undefined : violationsBySlot(validateForMarks([...cards], spec), cards)),
    [cards, spec],
  );

  /**
   * The search's opening format — the editor's `searchFormatDefault`, character for character: the
   * deck's format only where the database can answer it, because a key with no legalities behind
   * it comes back as no rows, which reads exactly like a search that matched nothing.
   */
  const searchFormat = useMemo(
    () =>
      spec?.hasLegalityData === true ? { value: row.formatKey, label: spec.displayName } : null,
    [row.formatKey, spec],
  );
  /**
   * The search's opening colours — the editor's `searchColorsDefault`: the command zone's colour
   * identity, or `null` (issue #1725). Held on its letters, so a stepper press is not a new seed.
   */
  const seedColorKey = searchColorDefault(cards, spec)?.join("") ?? null;
  const searchColors = useMemo(
    () => (seedColorKey === null ? null : ([...seedColorKey] as ColorKey[])),
    [seedColorKey],
  );

  const stack = (group: CardGroup) => (
    <Stack
      key={group.key}
      group={group}
      marketplace={marketplace}
      render={(card) => {
        const broken = ruleBreak(violationsFor(marks, card));
        return (
          <CardRow
            key={card.id}
            card={card}
            ruleBreak={broken}
            name={deckCardName(card, broken, null, tracks, deckCardNoted(card, noted))}
            short={deckCardShort(card, tracks)}
            currency={marketplace.currency}
            onOpen={onOpenCard}
            onAct={() => setActing({ slot: slotOf(card), seen: card })}
          />
        );
      }}
    />
  );

  // The same facts as a row's, drawn on a tile — and named by the same sentence, so the two views
  // say one thing about each card.
  const tile = (card: DeckCard) => {
    const broken = ruleBreak(violationsFor(marks, card));
    const isNoted = deckCardNoted(card, noted);
    return (
      <DeckTile
        card={card}
        currency={marketplace.currency}
        name={deckCardName(card, broken, null, tracks, isNoted)}
        actionsLabel={actionsLabelOf(card)}
        ruleBreak={broken}
        short={deckCardShort(card, tracks)}
        noted={isNoted}
        onOpen={onOpenCard}
        onAct={() => setActing({ slot: slotOf(card), seen: card })}
      />
    );
  };

  const sheetUp = acting !== null || adding;

  return (
    <>
      {/* Above the scroller, so the box stays under the thumb while the deck scrolls. Nothing for a
          list with no cards: there is nothing in it to find. */}
      {cards.length > 0 && (
        <DeckFilterBar value={filter} onChange={onFilter} shown={filtering ? shown : null} />
      )}
      <div
        ref={scroller}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8"
      >
        <Figures
          cards={cards}
          formatName={spec?.displayName ?? row.formatName ?? row.formatKey}
          marketplace={marketplace}
          tracks={tracks}
          separateX={row.separateXGroup}
        />

        {cards.length === 0 ? (
          <DimNote>
            {variant === "theory"
              ? "No cards in the theory list yet."
              : "No cards in this deck yet."}
          </DimNote>
        ) : shown.length === 0 ? (
          <DimNote>No cards match.</DimNote>
        ) : view === "wall" ? (
          <DeckWall
            scroller={scroller}
            piles={[...command, ...flow, ...rail]}
            marketplace={marketplace}
            renderTile={tile}
          />
        ) : (
          <>
            {command.map(stack)}
            {flow.map(stack)}
            {rail.map(stack)}
          </>
        )}

        <DeckRail
          deckId={deckId}
          deck={deck}
          row={row}
          cards={cards}
          variant={variant}
          spec={spec}
          notes={notes}
          receipt={receipt}
          onOpenCard={onOpenCard}
        />
      </div>

      <ReceiptBar receipt={receipt} muted={sheetUp} className="shrink-0" />
      <ActionBar
        onAdd={() => setAdding(true)}
        onImport={() => setImporting(true)}
        onExport={() => setExporting(true)}
        onSettings={() => setSettings(true)}
      />

      <CardActions
        acting={acting}
        deck={deck}
        cards={cards}
        categories={categories}
        labels={labels}
        spec={spec}
        variant={variant}
        theoryEnabled={row.theoryEnabled}
        receipt={receipt}
        onMoved={setActing}
        onClose={() => setActing(null)}
      />
      <AddCards
        open={adding}
        deck={deck}
        cards={cards}
        listWord={row.theoryEnabled ? (variant === "theory" ? "Theory" : "Actual") : null}
        defaultFormat={searchFormat}
        defaultColors={searchColors}
        receipt={receipt}
        onClose={() => setAdding(false)}
      />
      {/* The desktop's own Deck settings, whole — the form, its commands and its refusals — over
          the store-free deck read, so the phone asks every question the desktop does and no
          second form can come to disagree with it. */}
      <DeckSettingsDialog
        deckId={deckId}
        open={settings}
        onDismiss={() => setSettings(false)}
        onClose={() => setSettings(false)}
      />
      {/* A decklist into the list on screen: the paste or a file, then the desktop's own preview —
          the piles, the commander, Merge or Replace — and its commit. What landed is the sheet's
          toast (`report={notify}`); the page's receipt line is tracked with nothing of its own to
          say, so it is the deck's undo — the history step's sentence and `Undo` — once the
          deck's history answers with a newer step, as for any other write. */}
      <ImportSheet
        open={importing}
        destination={importInto}
        onClose={() => setImporting(false)}
        onDone={() => {
          setImporting(false);
          receipt.track(Promise.resolve(null), () => null);
        }}
      />
      <ExportSheet
        open={exporting}
        subject={exported.subject}
        surface="deck"
        cards={exported.cards}
        suggestedFileName={exported.fileName}
        onClose={() => setExporting(false)}
      />
    </>
  );
}

/**
 * The deck's filter (issue #1780) — the editor's `Filter this deck` box in the cabinets' shape
 * (`CabinetFilters`), and what it left, in the figures' own grammar: `Shown 19+6` is 19 copies the
 * size rule counts and 6 beside them (`filterTally`, the editor's readout).
 *
 * **The status is mounted always and empty while nothing narrows**, so a screen reader hears the
 * count change as the reader types — a region that mounted with its first answer would swallow it.
 */
function DeckFilterBar({
  value,
  onChange,
  shown,
}: {
  value: string;
  onChange: (next: string) => void;
  /** The rows the filter left, or `null` while nothing narrows. */
  shown: readonly DeckCard[] | null;
}) {
  const tally = useMemo(() => (shown === null ? null : filterTally(shown)), [shown]);
  return (
    <div className="flex shrink-0 items-center border-b border-border bg-surface px-3 py-2">
      <input
        type="search"
        aria-label="Filter this deck"
        placeholder="Filter this deck…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // 16px: below it, iOS and some Android browsers zoom the page on focus.
        className="h-11 min-w-0 flex-1 rounded-md border border-border bg-bg px-3 text-base text-text select-text"
      />
      <span
        role="status"
        aria-label="Cards shown"
        className={cn(
          "flex shrink-0 items-baseline gap-1.5 whitespace-nowrap",
          tally !== null && "ml-3",
        )}
      >
        {tally !== null && (
          <>
            <span className="text-[0.6875rem] text-dim">Shown</span>{" "}
            <span className="font-mono text-[0.8125rem] tabular-nums">
              {count(tally.sized)}
              {tally.restCopies > 0 && <span className="text-dim">+{count(tally.restCopies)}</span>}
            </span>
          </>
        )}
      </span>
    </div>
  );
}

/**
 * The page's foot: what a reader does to a whole deck, where a thumb reaches — `Add cards`, the
 * import and export pair, and `Deck settings` — **a bar rather than a floating button**, because a
 * button floating over the column's right edge would sit on every row's own `⋯`, which is the
 * control the rows put there for the same thumb. The pair draws its glyphs alone: at 360px the
 * words would leave `Add cards` too little room, and each button's name says what it moves.
 */
function ActionBar({
  onAdd,
  onImport,
  onExport,
  onSettings,
}: {
  onAdd: () => void;
  onImport: () => void;
  onExport: () => void;
  onSettings: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border bg-surface px-3 py-2">
      <button
        type="button"
        onClick={onAdd}
        aria-haspopup="dialog"
        className={cn(
          "flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-md bg-accent px-4",
          "text-sm font-medium text-accent-fg",
          PRESS_SOFT,
          FOCUS,
        )}
      >
        <Plus aria-hidden className="size-4 shrink-0" />
        Add cards
      </button>
      <TransferPair
        importLabel="Import cards into this deck"
        exportLabel="Export this deck"
        onImport={onImport}
        onExport={onExport}
        words={false}
      />
      <button
        type="button"
        onClick={onSettings}
        aria-haspopup="dialog"
        aria-label="Deck settings"
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-md border border-border text-dim",
          PRESS_SOFT,
          FOCUS,
        )}
      >
        <Wrench aria-hidden className="size-5" />
      </button>
    </div>
  );
}

/**
 * What the list adds up to — the editor's ledger, from the same `deckStats`: the format, the cards
 * the size rule counts (with what it does not, dim), the lands, the price and, on a deck that reads
 * the binder, what is owned and what is short. A description list that wraps; at 360px it is two
 * lines.
 */
function Figures({
  cards,
  formatName,
  marketplace,
  tracks,
  separateX,
}: {
  cards: readonly DeckCard[];
  formatName: string;
  marketplace: Marketplace;
  tracks: boolean;
  separateX: boolean;
}) {
  const stats = useMemo(() => deckStats(cards, separateX), [cards, separateX]);
  const spare = stats.copies - stats.sized;
  const term = "flex items-baseline gap-1.5";
  const label = "text-[0.6875rem] text-dim";
  const value = "font-mono text-[0.8125rem] tabular-nums";
  return (
    <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border px-4 py-2">
      <div className={term}>
        <dt className={label}>Format</dt>
        <dd className="text-xs">{formatName}</dd>
      </div>
      <div className={term}>
        <dt className={label}>Cards</dt>
        <dd className={value}>
          {count(stats.sized)}
          {spare > 0 && <span className="text-dim">+{count(spare)}</span>}
        </dd>
      </div>
      <div className={term}>
        <dt className={label}>Lands</dt>
        <dd className={value}>
          {count(stats.lands)}
          {stats.mdfcLands > 0 && <span className="text-dim">+{count(stats.mdfcLands)} MDFC</span>}
        </dd>
      </div>
      <div className={term}>
        <dt className={label}>Price</dt>
        <dd className={value}>{formatPrice(stats.price, marketplace.currency)}</dd>
      </div>
      {tracks && (
        <div className={term}>
          <dt className={label}>Owned</dt>
          <dd className={value}>
            {count(stats.owned)}
            {stats.missing > 0 && (
              <>
                {" "}
                <span className="text-[0.6875rem] text-destructive">
                  {count(stats.missing)} missing
                </span>
              </>
            )}
          </dd>
        </div>
      )}
    </dl>
  );
}

/** One pile in the list view: the shared heading ({@link Pile}) over its cards as rows. */
function Stack({
  group,
  marketplace,
  render,
}: {
  group: CardGroup;
  marketplace: Marketplace;
  render: (card: DeckCard) => ReactNode;
}) {
  return (
    <Pile group={group} marketplace={marketplace}>
      {(id) => (
        <ul aria-labelledby={id} className={cn(!group.isActive && "opacity-70")}>
          {group.cards.map(render)}
        </ul>
      )}
    </Pile>
  );
}

/**
 * One row of a pile, at a density that puts about a dozen on a screen: the copies, the label's
 * colour, the name, the cost and the unit price — and at its end, `⋯`, the row's actions.
 *
 * **Two presses, side by side and never nested.** The row opens the card sheet, as it always has —
 * a button, not a link, because a card opens a sheet over the page it is on (`apps/light/CLAUDE.md`).
 * Named by `deckCardName`, the editor's own sentence — copies, finish, label, Game Changer, a note,
 * a shortfall and a rule break — so every mark drawn here is also said.
 *
 * **`⋯` opens the row's action sheet, and it is a visible 44px button rather than a long-press.** A
 * long-press is a gesture nothing on screen announces, that a scroll's slow start can trigger and a
 * screen reader or a keyboard cannot make at all; a button at the row's far end is under the thumb
 * of a hand holding the phone, is found by looking, and is a tab stop like any other. Its name says
 * which row it is about — the card, its finish and its pile — because one card can be two rows.
 */
function CardRow({
  card,
  name,
  ruleBreak,
  short,
  currency,
  onOpen,
  onAct,
}: {
  card: DeckCard;
  name: string;
  ruleBreak: string | null;
  short: boolean;
  currency: Marketplace["currency"];
  onOpen: (cardId: string) => void;
  onAct: () => void;
}) {
  return (
    <li className="flex items-stretch">
      <button
        type="button"
        aria-label={name}
        onClick={() => onOpen(card.cardId)}
        className={cn(
          "flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-4 text-left",
          FOCUS_INSET,
        )}
      >
        {/* The copies, and a dot beside them where the reader owns fewer than the deck plays —
            a mark rather than a red number, because on a deck built from nothing every row is
            short and a column of red would say less than the ledger's one `missing`. */}
        <span aria-hidden className="flex w-7 shrink-0 items-center gap-1">
          <span className="font-mono text-xs tabular-nums text-dim">{card.quantity}</span>
          {short && <span className="size-1.5 shrink-0 rounded-full bg-destructive" />}
        </span>
        <span aria-hidden className="flex min-w-0 flex-1 items-center gap-1.5">
          {card.labelName !== null && (
            <LabelDot name={card.labelName} color={card.labelColor} className="size-2" />
          )}
          <span className={cn("truncate text-sm", ruleBreak !== null && "text-destructive")}>
            {card.name}
          </span>
          {ruleBreak !== null && <TriangleAlert className="size-3.5 shrink-0 text-destructive" />}
        </span>
        <ManaText source={card.manaCost} className="shrink-0 text-xs" />
        <span
          aria-hidden
          className="w-14 shrink-0 text-right font-mono text-[0.6875rem] tabular-nums text-dim"
        >
          {formatPrice(card.unitPrice, currency)}
        </span>
      </button>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={actionsLabelOf(card)}
        onClick={onAct}
        className={cn(
          "flex w-11 shrink-0 items-center justify-center text-dim active:bg-surface",
          FOCUS_INSET,
        )}
      >
        <Ellipsis aria-hidden className="size-4" />
      </button>
    </li>
  );
}
