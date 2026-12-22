/**
 * The deck as text: one line per card, in columns, the way a decklist is written down.
 *
 * The densest of the four views and the one to reach for when the question is "what is in
 * this deck" rather than "what does this card do". No art at all — a line is a quantity, a
 * name, its marks and its cost, which is exactly what a player reads off a printed list.
 */
import { memo } from "react";
import { Crown } from "lucide-react";
import { ManaText } from "@/components/ManaText";
import { useTooltip } from "@/components/tooltip/useTooltip";
import { DROP_MARK_ROOM, DROP_OVER, DROP_RING } from "@/lib/dropMarks";
import { FOCUS } from "@/lib/focus";
import { gameChangerHint } from "@/lib/gameChangers";
import type { DeckCard } from "@/lib/ipc";
import type { Marketplace } from "@/lib/marketplace";
import { cn } from "@/lib/utils";
import { DeckFinishMark, LabelDot, NoteMark, rowMarkColor, TheoryMatchBadge } from "../CardMarks";
import {
  deckCardBodyProps,
  deckCardName,
  deckCardMenuProps,
  deckCardMarked,
  deckCardNoted,
  deckCardPress,
  deckCardProps,
  deckCardSelectedProps,
  DeckCardControls,
  deckGroupMenuProps,
  deckGroupProps,
  deckGroupRename,
  LandedMark,
  REVEALED_ON_CARD,
  SELECTED_ROW,
  useCategoryDrop,
  useDeckCardDrag,
  type DeckCardActions,
} from "../cardControl";
import { DropIndicator } from "../DropIndicator";
import type { CardGroup } from "../grouping";
import { theoryMatchMark, type TheoryMark, type TheoryPlan } from "../theoryMatch";
import { ruleBreak, violationsFor } from "../violations";
import type { ValidationIssue } from "../validation/types";
import { packColumns, RAIL_ATTR, splitRail } from "./columns";
import { GroupHeader } from "./GroupHeader";
import { pickedIn, usePickedMarking, usePickedSet } from "./pickedMarks";
import { sameDrawnProps } from "./sameDrawn";
import { hasTokenPile, TokenTextPile, type TokenPile } from "./TokenPile";
import { TOKEN_ITEM, tokenRailSlot, withTokenPile } from "./tokenRail";

/** Row pitch and header height, for the packer. Read off the classes below. */
const ROW_HEIGHT = 22;
const HEADER_HEIGHT = 26;
const GROUP_GAP = 16;

/**
 * 300px, off the design canvas — a card name plus its cost with nothing truncated.
 *
 * Fixed, unlike `StackView`'s: nothing here is drawn at a size the reader picked, because a line
 * of text is not a card and Ctrl+wheel never reaches this view.
 *
 * **One constant, read four times**: the packed column's width, both halves of its `flex`
 * shorthand, the flowing area's `minWidth` — which is the number that decides whether the
 * rail fits beside the columns — and the rail's own width. A second spelling of "300px" would let
 * the rail wrap at a width the columns had stopped agreeing with, and the layout would be wrong
 * only in the narrow window nobody develops in. It stays an **inline style** rather than a
 * Tailwind class for the usual reason: the scanner reads source text, so a class built from a
 * constant emits no rule.
 *
 * ## It overhangs a phone-width desk by 14px, and that is accepted rather than fixed
 *
 * Decided 2026-08-29, with the deck search rail's overlay. At a 350px desk the deck side is 350
 * less the search panel's 36px rail and the desk's 16px gap — 298 — and less this view's own
 * {@link DROP_MARK_ROOM} (`p-1.5`, 6px a side) it is a **286px** box holding a 300px column. The
 * 14px is contained by the root's `overflow-x-auto` below, which is exactly the case that class
 * is kept for: one column wider than the desk is a scrollbar the reader asked for, and clipping
 * the line is worse.
 *
 * **Narrowing the column is the fix that breaks the view.** 300 is a card name plus its cost with
 * nothing truncated; this is the densest of the four views and the whole of what it is for is the
 * unclipped line, so trading 14px of scroll for a truncated name on every row of a phone's
 * decklist is paying in the one currency this view has.
 *
 * **Making it a prop is the fix that puts the decision at the wrong site.** It is one constant
 * read four times — the column, both halves of that column's `flex`, the flowing area's
 * `minWidth` (which is what decides whether the rail fits beside the columns) and the rail's own
 * width — so a prop either threads through all of them or lets them drift, and it hands a caller
 * that knows only how wide a box is the question of how wide a readable decklist line is. The
 * overhang is a fact about a 350px desk; the 300 is a fact about a card name.
 */
const COLUMN_WIDTH = "18.75rem";

/** How tall a group is here, so `packColumns` can fill a column without measuring. */
export function groupHeight(group: CardGroup): number {
  return HEADER_HEIGHT + Math.max(1, group.cards.length) * ROW_HEIGHT + GROUP_GAP;
}

/** The deck as a decklist. Memoised for `StackView`'s reason (issue #557): a render of the editor
 *  that changed nothing this view is handed does not redraw the list. */
export const TextView = memo(function TextView({
  groups,
  marketplace,
  tracksCollection,
  violations,
  theoryPlan,
  noted,
  onSelect,
  actions,
  picked,
  selectedSlot,
  landed,
  tokenPile,
  columnHeight = 640,
  className,
}: {
  groups: readonly CardGroup[];
  /** Which marketplace the group headings' totals are quoted from. The lines themselves show
   *  no price — a decklist line is a quantity, a name and its marks. */
  marketplace: Marketplace;
  /**
   * Does this deck read the collection at all? `deckKind.ts`'s `tracksCollection(deck)`, `false`
   * for a **virtual** deck (issue #401).
   *
   * Handed down whole like `theoryPlan` and `violations` below it: one fact about the deck that
   * every line is drawn against. **This view draws no shortage figure of its own** — a decklist
   * line is a quantity, a name and its marks — so the whole of what it decides here is the
   * *you own 3 of 4* clause `deckCardName` says, which on a surface with no room for the figure
   * is the only place a shortage is stated at all. `card.variant` cannot answer it: a virtual
   * deck's rows are ordinary `live` rows on purpose, because `DeckRow.cardCount` and the
   * gallery's colour bar both count `variant = 'live'`.
   *
   * **Required, like `marketplace` above it and like every other view's** — the four views are
   * one deck drawn four ways, and this one being the quietest about the shortage is the reason to
   * be strictest about the flag rather than the reason to default it.
   */
  tracksCollection: boolean;
  violations?: Map<string, ValidationIssue[]>;
  /** The deck's plan — `theoryMatch.ts`'s two lookups and the deck's own two mark switches,
   *  handed down whole like `violations` beside it. `undefined` for a deck with no plan. */
  theoryPlan?: TheoryPlan;
  /**
   * Every oracle id a deck note names — `deckNotes.ts`' `notedOracleIds` over the notes the
   * editor already holds, handed down whole like `violations` beside it.
   *
   * `undefined` draws no note glyph anywhere, which is a surface that has not heard of notes and
   * is also the state before the read lands. The per-line question is `cardControl.ts`'s
   * `deckCardNoted`, so the guard keeping an **orphan** printing unmarked — it carries no oracle
   * id, and a note attaches by nothing else — is written once for all four views.
   *
   * **The line draws {@link NoteMark} beside {@link LabelDot} and `deckCardName` says it in
   * words**, which is one fact reaching a reader twice on purpose: this line is a button with an
   * explicit `aria-label`, and an `aria-label` replaces an element's content for naming — so the
   * glyph's own name is announced to nobody and the clause is the only route it has.
   */
  noted?: ReadonlySet<string>;
  onSelect?: (card: DeckCard) => void;
  /** What may be done to a card here — see {@link DeckCardActions}. */
  actions?: DeckCardActions;
  /** The picked slots — each pile is handed its own share, so a pick redraws the piles it touched
   *  and no other (`views/pickedMarks.ts`). Absent marks by `actions.isPicked`, as before. */
  picked?: readonly string[];
  /** The slot the pane is open on ({@link deckCardSlot}). A line has no room for a ring around a
   *  card face, so it says it as `SELECTED_ROW` — the surface it hovers to, with a hairline of
   *  gold on it. By the slot rather than the printing; `CardStack` has why. */
  selectedSlot?: string | null;
  /** `deck_cards.id` → the nonce of the add that put it there. See `cardControl`'s
   *  `LandedMark`. */
  landed?: ReadonlyMap<number, number>;
  /**
   * How tall a packed column is allowed to get before the pack opens the next one — **a
   * readable target, not a measurement of the box this view is drawn in** (changed 2026-08-14).
   *
   * `DeckEditor` used to pass the desk row's observed height, back when that row had one: the
   * view was letterboxed in a scroller and packing to its height was what filled it. The row is
   * as tall as this view now, so that number would be an input this view's own output decides —
   * a taller list packs taller columns, which makes the desk taller, which raises the target,
   * which repacks. The editor passes nothing and the default stands.
   *
   * 640 is about thirty lines at this view's 22px pitch, which is what makes a column worth
   * reading; past it the pack opens another and the wrapping box takes it down a line. It stays
   * a prop because a story is allowed to ask for narrow columns to show what packing does.
   */
  columnHeight?: number;
  /** The deck's tokens and emblems, drawn as a group of the rail at the slot the reader put them
   *  in — last until they move them (issue #507, spec §3.4) — the Stacks view's place for them,
   *  so the two column views agree. Absent, or with no tokens, the view is exactly what it was.
   *  See `TokenPile.tsx`. */
  tokenPile?: TokenPile;
  className?: string;
}) {
  const pickedSet = usePickedSet(picked);
  // The Sideboard, the Maybeboard and every pile the reader has switched off are lifted out before
  // anything is packed, so `packColumns` is handed a shorter list and none of its own rules change.
  // Each is a category like any other to a greedy in-order pack, which drops it wherever it lands —
  // usually the far end of a long run, i.e. the piles a reader looks for by position, in the one
  // place they can never be. {@link splitRail} has which piles, why the kind is tested before the
  // switch, and why the rail is not sorted here.
  //
  // **The command zone is packed at the head of the flow, and this view needs no box of its own
  // for it.** `StackView` builds one, because its flow is a masonry: two short piles at the head
  // of a grid are dealt into columns 1 and 2 side by side, so the companion lands *beside* the
  // commander unless the two are made a single grid item. Here the layout is a greedy in-order
  // pack, and a greedy in-order pack **is** a stack — it fills a column top-down in the reader's
  // order, never re-ordering and never splitting a group — so putting the command run at the head
  // of the packed list is the whole of the arrangement: the commander opens the first column and
  // the companion is the next thing under it. The pack's own law does the rest, and nothing here
  // has to know that those two piles are special.
  const { command, flow, rail } = splitRail(groups);
  const columns = packColumns([...command, ...flow], groupHeight, columnHeight);
  // The rail as drawn: its groups with the tokens inserted at the reader's slot among them —
  // `tokenRail.tsx`' `tokenRailSlot`, which reads a slot the rail has lost as last.
  const drawsTokens = hasTokenPile(tokenPile);
  const railItems = drawsTokens
    ? withTokenPile(rail, tokenRailSlot(tokenPile.railIndex, rail.length), TOKEN_ITEM)
    : rail;

  return (
    // Grows **down**, and scrolls sideways only when a single 300px column will not fit the desk
    // at all. Columns used to run off the right edge — `packColumns` opens the next one to the
    // right, so a fifteen-category deck was wider than the window and the reader got an X
    // scrollbar across the whole desk, which is the thing the editor's 1024px floor exists to
    // prevent, arriving by a route that floor never measured.
    //
    // **The Y scrollbar this box used to draw is gone too** (changed 2026-08-14). It was
    // `overflow-auto` in a desk of a fixed height, so a list with more columns than one line
    // holds was letterboxed inside the deck builder with the editor's own scrollbar beside it.
    // This box is given no height now: the columns wrap, it grows to hold every line of them,
    // and `DeckEditor`'s page scroller is the only thing that scrolls. `overflow-x-auto` keeps
    // the one case that genuinely needs a scrollbar contained here rather than letting it reach
    // the page — and it can never produce a Y one, because a box with no height of its own is
    // never taller than its own content.
    //
    // `content-start` stays for the host that *does* hand this view height to spare — the
    // Storybook decorator, not the editor. The moment the rail wraps there are two flex lines in
    // a box taller than both, and `align-content`'s initial `normal` is a **stretch** that shares
    // the leftover height out between them, hanging the rail in the middle of the desk under a
    // short list. `items-start` aligns an item inside its line and can say nothing about this.
    //
    // {@link DROP_MARK_ROOM} for `StackView`'s reason — this box clips at its padding box, so with
    // none the first column's group rings and the rail's were sliced down the edge for the length
    // of every drag. It is the one of the three that had it on both axes at once: a wrapping box
    // with no height of its own puts the first line's groups against the top content edge too.
    <div
      className={cn(
        "flex min-w-0 flex-1 flex-wrap content-start items-start gap-6 overflow-x-auto",
        DROP_MARK_ROOM,
        className,
      )}
    >
      {/* The flowing columns, one column wide at minimum — and that `minWidth` is what decides,
          in CSS and without measuring anything, whether the rail fits beside them. Too narrow
          for a column *and* the rail, and the outer box's own `flex-wrap` drops the rail onto
          the next line instead of restoring the sideways scroll. `flex-1 min-w-0` cannot say
          that; a `ResizeObserver` could, and is refused — a view has no business observing its
          own box. `items-start` keeps a column its own height rather than its line's.

          **There is no `maxWidth` on it, and the rail is at the right edge because this box takes
          everything else** (changed 2026-08-18, and `StackView`'s change arriving here as the cap
          itself did the day before). `flowMaxWidth` capped this at whole columns so that the
          leftover — up to very nearly a whole column — was freed to sit *after* the rail, which
          brought the rail to rest one `gap-6` from the deck's last column wherever that column
          happened to end. The reader's call reverses it in both views at once: the piles played
          beside the deck are looked for **on the right**, so the leftover is dead desk inside this
          box instead, between the last column and the rail. The columns themselves are untouched —
          they are a fixed width with a fixed gutter and the pack knows nothing about either of
          these boxes.

          It carries no `content-start`: the outer `items-start` never stretches this box, so it
          is exactly as tall as the lines inside it and an `align-content` here would have no
          free space to work in. The root above is where that rule bites. */}
      <div style={{ minWidth: COLUMN_WIDTH }} className="flex flex-1 flex-wrap items-start gap-6">
        {columns.map((column, index) => (
          <div
            key={index}
            style={{ width: COLUMN_WIDTH, flex: `0 0 ${COLUMN_WIDTH}` }}
            className="flex flex-col gap-4"
          >
            {column.map((group) => (
              <TextGroup
                key={group.key}
                group={group}
                marketplace={marketplace}
                violations={violations}
                theoryPlan={theoryPlan}
                noted={noted}
                tracksCollection={tracksCollection}
                onSelect={onSelect}
                actions={actions}
                picked={picked === undefined ? undefined : pickedIn(group.cards, pickedSet)}
                selectedSlot={selectedSlot}
                landed={landed}
              />
            ))}
          </div>
        ))}
      </div>

      {/* The Sideboard and the Maybeboard, and under them every pile the reader has switched off —
          both runs in the reader's own `sortOrder`, and nothing here re-arranges either. Drawn for
          an **empty** pile too, which is the case worth stating: an empty pile is where the next
          card of that kind goes, and a rail that appeared with the first card would shove the whole
          layout sideways under the reader's hand mid-drag.

          A group in here is the same `TextGroup` as one in the flow, so its heading, its aria and
          its drop target need no second definition — the rail is where it is drawn, not what it
          is. **That is the whole answer to the Maybeboard being seeded switched off**: this rail
          has always held a dimmed pile, and it takes no code here, because the dimming belongs to
          the group and travels with it. **It is also the whole answer to the switched-off half**
          (added 2026-08-17): those piles arrive dimmed by the same route, and switching one back on
          returns it to the pack at its own `sortOrder`, because `splitRail` is derived per render
          and nothing here remembers where a pile was drawn last. */}
      {(rail.length > 0 || drawsTokens) && (
        <div
          {...{ [RAIL_ATTR]: "" }}
          style={{ width: COLUMN_WIDTH, flex: `0 0 ${COLUMN_WIDTH}` }}
          // **`ml-auto` is back as of 2026-08-18, and it acts only on the wrapped line.** Beside
          // the columns it resolves to zero — the flowing box is `flex-1` with no cap, so
          // `flex-grow` has already taken every free pixel and this box is at the right edge
          // because nothing is left of the line to its right. Where free space survives is the
          // line the rail wraps onto: too narrow for a column beside it, the rail goes *under* the
          // deck, and this holds it at the right edge there rather than at the left under the
          // first column, which is where 2026-08-17 left it. `StackView` carries the whole
          // argument at its own rail.
          className="ml-auto flex flex-col gap-4"
        >
          {/* The tokens among the rail's groups, at the slot `StackView` draws them at in its own
              rail — last until the reader moves them there (spec §3.4). The index is spent as
              order and nothing more: no grip, since the gesture is the stacked rail's. See
              `TokenPile.tsx` and `tokenRail.tsx`. */}
          {railItems.map((item) =>
            item === TOKEN_ITEM ? (
              // Always true here — the item is inserted only then — and asked so the type narrows.
              drawsTokens && <TokenTextPile key="token-pile" pile={tokenPile} />
            ) : (
              <TextGroup
                key={item.key}
                group={item}
                marketplace={marketplace}
                violations={violations}
                theoryPlan={theoryPlan}
                noted={noted}
                tracksCollection={tracksCollection}
                onSelect={onSelect}
                actions={actions}
                picked={picked === undefined ? undefined : pickedIn(item.cards, pickedSet)}
                selectedSlot={selectedSlot}
                landed={landed}
              />
            ),
          )}
        </div>
      )}
    </div>
  );
});

/** One pile as a heading and its lines, and a place a dragged card can be let go —
 *  `StackView`'s `StackGroup`, for its reason, and memoised on `sameDrawnProps` for its reason
 *  too: a pile the deck's filter took nothing from is not drawn again (issue #557). */
const TextGroup = memo(function TextGroup({
  group,
  marketplace,
  violations,
  theoryPlan,
  noted,
  tracksCollection,
  onSelect,
  actions,
  picked,
  selectedSlot,
  landed,
}: {
  group: CardGroup;
  marketplace: Marketplace;
  violations?: Map<string, ValidationIssue[]>;
  /** The deck's plan — `theoryMatch.ts`'s two lookups and the deck's own two mark switches,
   *  handed down whole like `violations` beside it. `undefined` for a deck with no plan. */
  theoryPlan?: TheoryPlan;
  /** Handed through to the lines — see {@link TextView}'s own props. */
  noted?: ReadonlySet<string>;
  /** Handed through to the lines — see {@link TextView}'s own props. **Required here where the
   *  view's is optional**: this group is module-private, so a hop that forgets to forward it is a
   *  red build rather than a line that goes on announcing a shortage nobody has. */
  tracksCollection: boolean;
  onSelect?: (card: DeckCard) => void;
  actions?: DeckCardActions;
  /** This pile's picked slots — see `views/pickedMarks.ts`. */
  picked?: readonly string[];
  /** Handed through to the lines — see {@link TextView}'s own props. */
  selectedSlot?: string | null;
  landed?: ReadonlyMap<number, number>;
}) {
  const { attach, over, eligible } = useCategoryDrop(group.categoryId, actions?.drop);
  const marking = usePickedMarking(actions, picked);

  return (
    <section
      ref={attach}
      aria-labelledby={`text-group-${group.key}`}
      // **The pile's own menu, on this element rather than on `GroupHeader`** - see
      // `deckGroupMenuProps`, which carries the whole reason: that header is drawn inside
      // `CategoriesDialog`'s scrimmed dialog too, and a menu opened there would paint under the
      // scrim. A card inside stops the event, so the innermost surface still wins.
      {...deckGroupMenuProps(group.categoryId, actions)}
      {...deckGroupProps(group.categoryId)}
      // `AppShell`'s pair, as in the other three views: one vocabulary for a drop target.
      // `FOCUS` because this is where the caret comes back to when the pile's menu closes; the
      // tab index is already here from `deckGroupProps`.
      className={cn("relative rounded-md", FOCUS, eligible && DROP_RING, over && DROP_OVER)}
    >
      {over && <DropIndicator />}
      <GroupHeader
        group={group}
        marketplace={marketplace}
        id={`text-group-${group.key}`}
        className="border-b border-border px-1 pb-1"
      />
      {deckGroupRename(group.categoryId, actions)}
      {group.cards.length === 0 ? (
        <p className="px-1 pt-1 text-xs text-dim">Nothing here yet.</p>
      ) : (
        <ul aria-label={group.name}>
          {group.cards.map((card) => (
            <TextRow
              key={card.id}
              card={card}
              ruleBreakText={ruleBreak(violationsFor(violations, card))}
              theoryMark={theoryMatchMark(theoryPlan, card)}
              noted={deckCardNoted(card, noted)}
              tracksCollection={tracksCollection}
              onSelect={onSelect}
              actions={actions}
              selected={deckCardMarked(card, selectedSlot, marking)}
              landedKey={landed?.get(card.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}, sameDrawnProps);

/**
 * One card as one line.
 *
 * The `RULE BREAK` chip has no room here and would not fit on a 22px row, so the mark is the
 * **stripe** down the left of the name instead — destructive for a break, gold for a game
 * changer, transparent otherwise. The whole sentence is still there: it is bound as the row's
 * tooltip and it is read aloud in the button's name (`describes: false`, since the two would
 * otherwise say it twice), which is what makes the colour a shortcut rather than the only way
 * to know.
 *
 * ## A game changer is a **crowned count**, and the gold `GC` badge that used to say it is gone
 *
 * The row opens with a 10px gutter carrying a gold crown, and the quantity beside it is tinted
 * the same gold. It replaces `GameChangerBadge`, which sat at the far end of the line among the
 * finish glyph and the plan's tick — three small marks in the tail of a 22px row, where the one
 * that says *this card is one of the powerful ones* was the least findable of them. The crown
 * is at the **head** of the line instead, on the number, which is the column a reader is already
 * running their eye down.
 *
 * **The gutter is reserved on every row, game changer or not** — 10px, `shrink-0`, and empty
 * where there is no crown. That is what keeps the quantity numbers in one column down a list of
 * eighty; a conditional element would make every row a different width and the digits would
 * step in and out. It is {@link rowMarkColor}'s own reasoning one mark over, which returns
 * `transparent` rather than nothing so that every row keeps the same 2px of indent.
 *
 * **The crown carries the gold itself**, `text-accent`, where the card-face views take the
 * colour from the filled chip or banner the crown is printed on. There is no fill here to print
 * on, so the mark is the colour — the same gold the stripe beside it is already drawn in, and
 * the same gold the badge was. One colour for one fact.
 *
 * **Nothing here zooms.** This view draws no card, so no `--mark-scale` reaches it and every
 * size in the row is a plain fixed number, as the rest of this file already is.
 */
function TextRow({
  card,
  ruleBreakText,
  theoryMark,
  noted,
  tracksCollection,
  onSelect,
  actions,
  selected,
  landedKey,
}: {
  card: DeckCard;
  ruleBreakText: string | null;
  /** Whether the deck reads the collection at all — see {@link TextView}'s own props. Required
   *  here for {@link TextGroup}'s reason. */
  tracksCollection: boolean;
  onSelect?: (card: DeckCard) => void;
  actions?: DeckCardActions;
  /** What the deck's plan says about this row — `theoryMatchMark`, resolved by the group so a
   *  line is handed an answer rather than a plan to look itself up in. `null` is a card the plan
   *  does not ask for; otherwise the tier it is in and the difference at that tier's own grain,
   *  where `0` is the card the plan asks for exactly. */
  theoryMark: TheoryMark | null;
  /** Whether a deck note names this card — `deckCardNoted`'s answer, resolved by the group for
   *  {@link theoryMark}'s reason, and required here for {@link TextGroup}'s. */
  noted: boolean;
  /** This is the card the pane is open on. */
  selected: boolean;
  /** The nonce this line's last add was given, or `undefined`. The mark's `key`, so a second
   *  add replays the fade. */
  landedKey: number | undefined;
}) {
  const tip = useTooltip();
  const dragRef = useDeckCardDrag(card, actions?.drop !== undefined, actions?.groupDrag);
  // The crown explains itself, except on a line that breaks a rule: that whole line is one hint
  // already, and `pointerenter` does not bubble, so a pointer leaving a bound crown for the rest
  // of the line would open nothing. There the line's hint says both.
  const crownHint = card.gameChanger === true ? gameChangerHint(card.name) : undefined;
  const lineHint =
    ruleBreakText !== null && crownHint !== undefined
      ? `${ruleBreakText} ${crownHint}`
      : (ruleBreakText ?? undefined);

  return (
    // The controls are drawn *over* the end of the line rather than in it, so this view stays
    // what it is for: a decklist you read down, at 22px a line, with no room spent on chrome
    // that is only wanted on the one card being edited.
    //
    // The body mark is on the line rather than on the button inside it, so the control bar
    // drawn over the line's tail counts as part of the card — see `cardControl`'s
    // `CARD_BODY_ATTR`.
    //
    // The menu handlers go on the whole line, the controls drawn over its tail included — a
    // right-click anywhere on it is a question about this card, and the keydown reaches here from
    // the caret wherever it sits inside the row. Same element as the body mark, and for the same
    // reason: what the reader is pointing at is the line.
    // `FOCUS` because this is where the caret lands when the line's menu closes —
    // `deckCardMenuProps` is what makes the element focusable, and a hand-back the reader cannot
    // see is half a hand-back. It traces the same box the button inside it fills, so the two
    // rings are the same ring drawn from either side.
    <li
      ref={dragRef}
      {...deckCardBodyProps()}
      {...deckCardMenuProps(card, actions)}
      {...deckCardSelectedProps(selected)}
      className={cn("group relative rounded", FOCUS)}
    >
      <button
        type="button"
        // The stripe is the only mark this row has room for, so the name is where the words
        // are — `deckCardName` is the one definition, shared with the stack and the grid.
        aria-label={deckCardName(card, ruleBreakText, theoryMark, tracksCollection, noted)}
        // `describes: false` — `deckCardName` already folds the rule-break sentence into the
        // accessible name above, so a default binding would describe it twice.
        {...tip(lineHint, { describes: false })}
        {...deckCardProps(card)}
        {...deckCardPress(card, onSelect, actions)}
        className={cn(
          "flex h-[22px] w-full cursor-pointer items-center gap-1.5 rounded px-1 text-xs",
          "transition-colors duration-150 hover:bg-surface motion-reduce:transition-none",
          ruleBreakText !== null && "bg-destructive/5",
          FOCUS,
          // Last, so the picked row's surface wins over the rule break's pink wash — a line can
          // be both, and the question the reader is asking when they clicked it is "which one
          // am I reading", not "is this one legal".
          selected && SELECTED_ROW,
        )}
      >
        {/* The crown's gutter, reserved on every row — see this component's own note. Empty
            here is the ordinary case and is what holds the numbers beside it in one column.
            `aria-hidden` over the whole gutter rather than over the glyph: the row is a button
            with an explicit `aria-label`, which *replaces* its contents for naming, so
            everything inside it is decoration by construction and the words are
            `deckCardName`'s — which already says "game changer". An `sr-only` twin here would
            be announced to nobody, which is worse than none because it looks accessible. */}
        <span
          aria-hidden="true"
          {...tip(ruleBreakText === null ? crownHint : undefined, { describes: false })}
          className="flex w-2.5 shrink-0 text-accent"
        >
          {card.gameChanger === true && (
            <Crown className="block size-2.5" strokeWidth={2.75} aria-hidden="true" />
          )}
        </span>
        <span
          className={cn(
            "w-4 shrink-0 text-right font-mono text-[0.6875rem] tabular-nums",
            // The count wears the fact rather than merely standing next to it: gold digits
            // under a gold crown are one mark two elements wide, which is what makes the pair
            // findable at the head of an eighty-line list.
            card.gameChanger === true ? "text-accent" : "text-dim",
          )}
        >
          {card.quantity}
        </span>
        <span
          style={{ borderColor: rowMarkColor(ruleBreakText, card.gameChanger) }}
          className="min-w-0 flex-1 truncate border-l-2 pl-1.5 text-left"
        >
          {card.name}
        </span>
        {/* Decoration, like the crown at the head of the line: this row is a button with an
            explicit `aria-label`, so the words are `deckCardName`'s. */}
        <DeckFinishMark card={card} />
        {/* Decoration, like the two marks either side of it — this line is a button with an
            explicit `aria-label`, so the word is `deckCardName`'s. `TableView` is the one view
            that says it in text, because a cell is not swallowed by a label. */}
        {theoryMark !== null && <TheoryMatchBadge mark={theoryMark} />}
        {card.labelName !== null && <LabelDot name={card.labelName} color={card.labelColor} />}
        {/* Beside the dot, and separating from it by **shape** rather than by colour — a stroked
            glyph against an 8px filled square. The label colours are spoken for by labels and
            gold is spoken for by selection, so there was no colour left for a fifth
            mark to take. Decoration like every other mark on this line: the words are
            `deckCardName`'s, since an `aria-label` replaces an element's content for naming. */}
        {noted && <NoteMark />}
        <ManaText source={card.manaCost} className="shrink-0 text-[0.625rem]" />
      </button>

      <DeckCardControls
        card={card}
        actions={actions}
        // `bg-surface` because this bar covers the tail of the line it belongs to — the cost
        // and the marks — rather than pushing them aside. A translucent one would print two
        // things on top of each other.
        className={cn(
          "absolute inset-y-0 right-1 flex-nowrap rounded bg-surface pl-1",
          REVEALED_ON_CARD,
        )}
      />

      {/* Over the whole line, which here is the whole card: there is no art to light up, so the
          mark is a lit row with a hairline round it. `rounded` matches the button's own corner
          — the mark is laid over the line rather than around it, so the two edges have to be
          the same shape. */}
      {landedKey !== undefined && <LandedMark key={landedKey} className="rounded" />}
    </li>
  );
}
