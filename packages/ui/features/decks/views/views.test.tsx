import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactElement,
} from "react";
import { TooltipProvider, TOOLTIP_OPEN_MS, TOOLTIP_PANEL_ID } from "@/components/tooltip/TooltipProvider";
import {
  chinHeight,
  CONTROL_SHRINK,
  DEFAULT_SECTION_ZOOMS,
  DEFAULT_ZOOM,
  MIN_ZOOM,
  scaled,
  ZOOM_SECTIONS,
  ZOOM_STEPS,
} from "@/lib/cardZoom";
import { consumeCaretNote } from "@/lib/caretWalk";
import { DROP_MARK_ROOM } from "@/lib/dropMarks";
import type { DeckCard, DeckCategory } from "@/lib/ipc";
import { LAYER } from "@/lib/layers";
import { MARKETPLACES, type Marketplace } from "@/lib/marketplace";
import { pricesAsOf } from "@/lib/prices";
import { useAppStore } from "@/lib/store";
import { tileKeyOf } from "@/lib/tileKey";
import { MARKETPLACE_FEEDS_KEY, MARKETPLACE_KEY } from "@/lib/useMarketplace";
import { dndManager } from "@/lib/dndManager";
import { boxed, pointerDrag, startPointerDrag } from "@/test-drag";
import {
  THEORY_MATCH_ATTR,
  THEORY_MATCH_LABEL,
  THEORY_MATCH_NAME_LABEL,
} from "../CardMarks";
import type { TheoryPlan } from "../theoryMatch";
import { card } from "../validation/fixtures";
import { resetShownFaces } from "@/features/card/shownFace";
import type { ValidationIssue } from "../validation/types";
import { deckCardScale, stackCardWidth, stackLiftRoom } from "../CardStack";
import {
  CARD_BODY_ATTR,
  DECK_GROUP_ATTR,
  LANDED_ATTR,
  SELECTED_ATTR,
  type DeckCardActions,
} from "../cardControl";
import { deckCardSlot, DECK_CARD_ATTR } from "../dnd";
import { buildGroups, type CardGroup } from "../grouping";
import { RAIL_ATTR } from "./columns";
import { GridView } from "./GridView";
import { MARKER_WORDS } from "./GroupHeader";
import {
  COMMAND_ATTR,
  flowRowSpan,
  GRIP_ATTR,
  HIDDEN_STACK_ATTR,
  StackView,
  STACK_ATTR,
  stackColumnWidth,
} from "./StackView";
import { TableView } from "./TableView";
import { TextView } from "./TextView";
import { TOKENS_HEADING } from "../DeckTokensPanel";
import { tokenEntryName, type DeckTokenView } from "../deckTokens";
import { TOKEN_PILE_ATTR, type TokenPile } from "./TokenPile";

/**
 * A card carried from wherever it sits into a pile, as a real pointer gesture.
 *
 * **Both ends need a box.** jsdom has no layout engine, so every `getBoundingClientRect` is four
 * zeroes, and dnd-kit hit-tests by coordinate — a source with no box is pressed at the origin and
 * a target with no box can never be collided with, both silently. The pile is boxed well clear of
 * the card so the pointer really travels between two distinct places.
 *
 * The pile's `<section>` is the target: it carries the card drop (`useCategoryDrop`), while the
 * reorder wrapper nested inside it carries the category drop. Both are dnd-kit `Droppable`s on
 * overlapping boxes now, and what keeps them apart is `accepts()` — `readCards` refuses a category
 * payload and `readCategoryDrag` refuses a card's — asked by `computeCollisions` before either is
 * measured.
 */
async function cardOnto(source: HTMLElement, pile: HTMLElement): Promise<void> {
  boxed(source, 0);
  boxed(pile, 200, 80);
  await pointerDrag(source, pile);
}

/**
 * jsdom lays nothing out, so `@tanstack/react-virtual` computes an empty window and the table
 * renders no rows at all. One number is the whole of what it is missing; the same stub
 * `VirtualTable.test.tsx` and the story runner use, for the same reason.
 *
 * The viewport it fakes is a number and not this app's window, so every assertion below names
 * a row rather than counting them.
 */
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 900 });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 1200 });
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
});

/**
 * Size the cards on the **deck desk**, and leave every other section where it was.
 *
 * `cardZoom` is a number per card section rather than one for the app, so a bare
 * `setState({ cardZoom: 2 })` no longer type-checks and — worse if it did — would be a claim
 * about four surfaces when the two views here are one of them. Written whole from
 * {@link DEFAULT_SECTION_ZOOMS} rather than spread off the live state, so a case that runs after
 * one which zoomed the search column starts from the same place either way.
 */
function setDeckZoom(zoom: number) {
  useAppStore.setState({ cardZoom: { ...DEFAULT_SECTION_ZOOMS, deck: zoom } });
}

/**
 * Size the cards on the **Grid** view, and leave every other section — Stacks' `deck` included —
 * where it was. The two were one key until issue #567; see `ZOOM_SECTIONS`.
 */
function setGridZoom(zoom: number) {
  useAppStore.setState({ cardZoom: { ...DEFAULT_SECTION_ZOOMS, deckGrid: zoom } });
}

/**
 * Every section back to 100%, and the pulse with them.
 *
 * The store outlives a test — it is a module singleton — so a case that leaves the desk at 2×
 * silently re-packs every suite that runs after it. `zoomPulse`/`zoomSection` are reset here
 * because the gesture case below writes them and the badge's own suite reads them.
 *
 * Spread into a **copy**, the way {@link setDeckZoom} above and `store.ts`'s own initialiser
 * spread it: `Readonly<>` is a compile-time fence and nothing more, so state holding the exported
 * object itself would let one in-place write corrupt the module constant every other suite in this
 * process resets from — and the failure would surface as an unrelated file going red much later.
 * Nothing writes in place today, because `zoomCards` is the single writer and it spreads; the
 * spelling is kept identical everywhere so that stays the obvious thing to do.
 */
function resetZoom() {
  useAppStore.setState({
    cardZoom: { ...DEFAULT_SECTION_ZOOMS },
    zoomPulse: 0,
    zoomSection: null,
  });
}

function category(over: Partial<DeckCategory> = {}): DeckCategory {
  return {
    id: 1,
    deckId: 1,
    name: "Ramp",
    kind: "main",
    isActive: true,
    sortOrder: 1,
    cardCount: 0,
    totalPrice: null,
    variant: "live",
    // A pile the reader made, unless a fixture says otherwise — and the default matters here in
    // a way it does not in most files: `buildGroups` drops an **empty** `origin: "auto"` pile,
    // so a fixture that drifted to `"auto"` would silently take a group out of every column
    // count below. `DRAW` is the one to watch; see its own note.
    origin: "user",
    ...over,
  };
}

const RAMP = category();
/**
 * The command zone, and since 2026-08-20 it is the pile every grouping mode puts **first**.
 *
 * `sortOrder: 0` is therefore no longer what puts it at the head of a `category` grouping —
 * `buildGroups` lifts the active command zones out and pins them there — and it is kept at 0
 * anyway, because a fixture whose seeded order already agrees with the rule is one where a
 * broken pin still reads correctly and nothing here would notice. The case that can tell the
 * two apart says so by handing the piles over in the *wrong* order; see the command-zone block.
 *
 * The **id** is load-bearing the way `SIDE`'s is: it is `fixtures.ts`'s own for a `commander`
 * card, so `card({ categoryKind: "commander" })` lands in this category rather than arriving as
 * a stray group.
 */
const COMMANDER = category({ id: 3, name: "Commander", kind: "commander", sortOrder: 0 });
/**
 * The other command zone, and the fixture this file had none of until the two were pinned
 * together.
 *
 * Its `id` is `fixtures.ts`'s own for a `companion` card, for {@link COMMANDER}'s reason, and its
 * `sortOrder` deliberately puts it **after** a pile of the reader's own: commander-then-companion
 * is `COMMAND_ZONE_KINDS`' order and not a `sortOrder` that happens to agree, so a fixture where
 * the seed already reads correctly could not tell a pin from an accident.
 *
 * **An empty one of these never draws** (`drawsWhenEmpty` answers `false` for `companion` in
 * every format), so every fixture below hands it a card. A companion pile with nothing in it is
 * not a weaker version of this case; it is no case at all.
 */
const COMPANION = category({ id: 4, name: "Companion", kind: "companion", sortOrder: 3 });
/** A seeded zone, used as the deck that is one empty pile and nothing else. A fixed zone is the
 *  pile that reaches a view empty under *every* answer `drawsWhenEmpty` has given — the Sideboard
 *  draws empty whatever the format wants and whoever made it — so it is the fixture that keeps
 *  saying what this case is about however that rule is tuned. (It once had a second reason: while
 *  a filter narrowed a deck only the fixed zones survived it. That knob is gone — what a filter
 *  empties now is auto piles, because an empty auto pile is never drawn — and this fixture is
 *  unaffected either way, which is the property it was chosen for.) */
const SIDEBOARD = category({ id: 2, name: "Sideboard", kind: "side", sortOrder: 2 });
/**
 * The other pile the rail exists for, and it is seeded **switched off** — `fixtures.ts` mirrors
 * `schema::PREDEFINED_CATEGORIES`, where the Maybeboard is the one predefined category born
 * inactive. So a rail holding it routinely holds a dimmed pile, and the views need no code for
 * that: a group in the rail is the same `StackGroup`/`TextGroup` as one in the flow.
 */
const MAYBE = category({
  id: 5,
  name: "Maybeboard",
  kind: "maybe",
  isActive: false,
  sortOrder: 4,
});
/**
 * The pile the rail was built for first.
 *
 * Added beside the three above rather than folded into one of them: every count and every
 * order asserted in this file is a claim about that fixture, and a fourth category in `GROUPS`
 * would have rewritten all of them.
 *
 * `sortOrder` 2 puts it **between** Ramp and the Maybeboard, which is exactly where a greedy
 * in-order pack used to leave it — the middle of a sideways run — and is what lets a test show
 * the rail drawing it past a pile that comes after it. It is also what makes the rail's own order
 * a claim worth asserting: Sideboard above Maybeboard is these two `sortOrder`s and nothing in
 * `splitRail`. The **id** is the only one here that is load-bearing: it is `fixtures.ts`'s own for
 * a `side` card, so `card({ categoryKind: "side" })` lands in this category rather than arriving
 * as a stray group.
 */
const SIDE = category({ id: 2, name: "Sideboard", kind: "side", sortOrder: 2 });
/**
 * An empty pile of the reader's own, and the packing cases' third group.
 *
 * That part used to be the Maybeboard's, which is exactly what this change took away: the
 * Maybeboard is railed now, so a fixture that packed it was asserting the pack against a group
 * the packer no longer sees. A `main` category is the honest stand-in — 66px of heading with
 * nothing under it, flowing, and drawn empty because every pile of the reader's own is a *place*
 * (`drawsWhenEmpty`).
 *
 * **It is `origin: "user"` by the factory's default, and that is the whole of why it still
 * draws.** "Draw" is one of `AUTO_CATEGORY_NAMES` — it is exactly what the app calls a pile it
 * makes while filing a card, and an empty one of those is no longer drawn at all. It is also
 * exactly what a person calls a pile of their own, which is why the rule reads provenance and
 * never the name: this fixture is a reader's pile that happens to be called Draw, it keeps its
 * heading, and if this ever becomes an auto pile every column count in this file moves.
 */
const DRAW = category({ id: 6, name: "Draw", kind: "main", sortOrder: 3 });

const CARDS: DeckCard[] = [
  card({ name: "Sol Ring", quantity: 2, unitPrice: 1.99, gameChanger: true }),
  card({
    name: "Arcane Signet",
    unitPrice: 0.99,
    labelId: 1,
    labelName: "Ramp piece",
    labelColor: "moss",
  }),
  { ...card({ name: "Serah Farron", categoryKind: "commander" }), unitPrice: 4.93 },
  {
    ...card({ name: "Avacyn", categoryKind: "maybe" }),
    quantity: 4,
    unitPrice: null,
  },
];

const BANNED: ValidationIssue = {
  severity: "error",
  code: "banned",
  message: "Sol Ring is banned here.",
  cardIds: ["c-Sol Ring"],
};

/** Keyed by the Sol Ring row's slot, which is how `violationsBySlot` files a mark (issue #554). */
const VIOLATIONS = new Map<string, ValidationIssue[]>([
  [deckCardSlot(CARDS[0].categoryId, CARDS[0].cardId, CARDS[0].finish), [BANNED]],
]);

const GROUPS: CardGroup[] = buildGroups(
  CARDS,
  [COMMANDER, RAMP, MAYBE],
  "category",
  "alphabetical",
);

/**
 * The default marketplace, and every dollar figure below is a claim about it.
 *
 * Named rather than repeated so the currency-switching cases stand out as the ones that mean
 * something by naming a different one — the rest of this file is about geometry, drops and
 * markers, and would only be noisier for restating a currency it is not testing.
 */
const TCG = MARKETPLACES.tcgplayer;

/** The four views, driven identically — every claim below is a claim about all of them. */
const VIEWS = [
  { name: "StackView", render: (props: ViewProps) => <StackView tracksCollection {...props} /> },
  { name: "TableView", render: (props: ViewProps) => <TableView tracksCollection {...props} /> },
  { name: "TextView", render: (props: ViewProps) => <TextView tracksCollection {...props} /> },
  { name: "GridView", render: (props: ViewProps) => <GridView tracksCollection {...props} /> },
] as const;

interface ViewProps {
  groups: readonly CardGroup[];
  marketplace: Marketplace;
  violations?: Map<string, ValidationIssue[]>;
  /** The deck's plan, for the tier sweep below. Optional here as it is on all four views: a
   *  deck that keeps none is what every other case in this file is about. */
  theoryPlan?: TheoryPlan;
  onSelect?: (card: DeckCard) => void;
  actions?: DeckCardActions;
  /** The two marks a card can carry beside its own facts — see the sweep that asserts them. */
  selectedSlot?: string | null;
  landed?: ReadonlyMap<number, number>;
  /** The deck's tokens as a pile — see the token-pile sweep at the foot of this file. */
  tokenPile?: TokenPile;
}

/**
 * One printing filed in **two** piles — the shape the whole `(deck, card, category, variant)`
 * grain exists for, and the fixture the selection rule turns on.
 *
 * Kept out of {@link GROUPS} rather than folded into it, for `SIDE`'s reason: every count and
 * every order asserted in this file is a claim about that fixture, and a second Sol Ring in it
 * would have rewritten all of them.
 */
const TWO_PILES: CardGroup[] = buildGroups(
  [card({ name: "Sol Ring" }), card({ name: "Sol Ring", categoryKind: "side" })],
  [RAMP, SIDE],
  "category",
  "alphabetical",
);

/* ------------------------------------------------------- the plan's two tiers ------- */

/**
 * The printing the plan named, and **another printing of that same card** — the only fixture
 * shape that can tell the theory mark's two tiers apart.
 *
 * A name-only match needs one thing and exactly one: the same `name` under a different `cardId`.
 * `fixtures.ts` derives the id from the name, so the second row overrides it by hand — two rows
 * differing only by `finish` would be a different question, since the finish is part of the
 * **exact** grain rather than something a name match reaches over.
 *
 * Kept out of {@link GROUPS} for {@link TWO_PILES}' reason: every count in this file is a claim
 * about that fixture, and a second Sol Ring in it would have rewritten all of them.
 */
const PLANNED_PRINTING: DeckCard = card({ name: "Sol Ring" });
const OTHER_PRINTING: DeckCard = { ...card({ name: "Sol Ring" }), cardId: "c-Sol Ring-alt" };

/**
 * **A planned card in an _active_ command zone, which is the row this fixture existed without and
 * the reason a real bug reached the shipped window.**
 *
 * `StackView` draws three runs — the command zone, the flow and the rail — and threads each one's
 * props separately. `theoryPlan` reached the flow and the rail and **not** the command zone, so
 * the commander and the companion were the only cards in a Commander deck that never said whether
 * they matched the plan: the two cards the deck is *built around*. Every prop on that box is
 * optional, so nothing in the type system had anything to say, and the tier sweep below could not
 * see it because its deck had no command zone at all.
 *
 * Measured in the shipped window before the fix (`tauri dev`, debug build, a copy of the real
 * database, deck "Bruna"): 73 live cards, **69** marks — 36 `exact`, 33 `name`. Of the four
 * unmarked cards three were genuinely unplanned and the fourth was the commander, whose live and
 * theory rows are the same `card_id` at the same finish, one copy each, in an active `commander`
 * pile. Named after that card so the fixture and the report say the same thing.
 *
 * **The other two boxes are covered by construction rather than by a case each**: the rail's piles
 * and the flow's go through the same `StackGroup`, and the flow is what every other tier
 * assertion here already renders.
 */
const PLANNED_COMMANDER: DeckCard = card({
  name: "Bruna, the Fading Light",
  categoryKind: "commander",
  typeLine: "Legendary Creature — Angel",
});

const TIER_GROUPS: CardGroup[] = buildGroups(
  [PLANNED_COMMANDER, PLANNED_PRINTING, OTHER_PRINTING],
  [COMMANDER, RAMP],
  "category",
  "alphabetical",
);

/**
 * **A row the plan says nothing about at all** — the third tier's own fixture (2026-09-08).
 *
 * {@link TIER_GROUPS} has no such row by construction: all three of its cards are in one map or
 * the other, which is what makes it the right deck for telling `exact` from `name` and the wrong
 * one for telling either from `unplanned`. Naming a card neither {@link TIER_PLAN} map holds is
 * the whole of what this adds, and it is a card in neither {@link CARDS} nor {@link TIER_GROUPS}
 * so that no other count in this file is a claim about it.
 */
const UNPLANNED_ROW: DeckCard = card({ name: "Mind Stone" });

/** {@link TIER_GROUPS} with {@link UNPLANNED_ROW} in it — three planned rows and one that is
 *  not, which is the only shape that can tell all three tiers apart on one wall. */
const UNPLANNED_GROUPS: CardGroup[] = buildGroups(
  [PLANNED_COMMANDER, PLANNED_PRINTING, OTHER_PRINTING, UNPLANNED_ROW],
  [COMMANDER, RAMP],
  "category",
  "alphabetical",
);

/**
 * A plan that puts one of those rows in each tier, **spelled rather than computed**.
 *
 * `theoryMatchPlan`'s arithmetic has a suite of its own; what the cases below are about is
 * whether a view draws the tier it was *handed*, so running the fixture through that function
 * first would put the thing under test on the far side of the thing it is tested against.
 *
 * **Both deltas are `0` on purpose.** Each row therefore draws a tick, and the tier is the only
 * difference between the two marks on screen — which is exactly the failure these exist for. A
 * draw site with its tier hardcoded is invisible to a human reading the rendering and to every
 * other assertion in this file, because TypeScript makes `tier` *present* and can say nothing
 * at all about it being *right*.
 *
 * The name key is folded, because `theoryNameKey` is what the lookup goes through; the exact key
 * is `deck_theory.rs`' wire format, spelled out for `CardStack.test.tsx`'s reason — a fixture
 * built with the same function the code looks it up with agrees by construction.
 */
const TIER_PLAN: TheoryPlan = {
  exact: new Map([
    [`${PLANNED_PRINTING.cardId}|`, 0],
    [`${PLANNED_COMMANDER.cardId}|`, 0],
  ]),
  // The commander is in both grains, as a plan built by `theoryMatchPlan` would have it — so the
  // assertion that it reads `exact` is a discrimination between the two tiers rather than between
  // a mark and none, which is the stronger of the two claims and the one that catches a command
  // zone quietly resolving one tier down.
  byName: new Map([
    ["sol ring", 0],
    ["bruna, the fading light", 0],
  ]),
  // **`unplanned` off, and that is the fixture doing its job rather than a default carried in.**
  // These cases are about telling the two *planned* tiers apart, and the third mark would put one
  // on every other row of whatever deck they are rendered against — turning an assertion about
  // which tier a row is in into an assertion about how many rows a fixture happens to hold. The
  // case below it is where the third tier is switched on, against a deck built to have a row
  // outside the plan (2026-09-08).
  marks: { exact: true, name: true, unplanned: false },
};

/** Where {@link DECK_CARD_ATTR} says a row is — the handle the tier cases scope by. */
const slotOf = (row: DeckCard) => deckCardSlot(row.categoryId, row.cardId, row.finish);

/**
 * Every theory mark on screen, as the slot it belongs to → the tier its attribute reads.
 *
 * Through `closest` rather than by position, because *which row is this mark about* is the half a
 * count cannot answer — and returned as a whole object to be asserted in one `toEqual`, so a view
 * that drew no mark at all fails rather than passing an empty loop.
 */
function tiersBySlot(): Record<string, string | null> {
  const found: Record<string, string | null> = {};
  for (const mark of document.querySelectorAll(`[${THEORY_MATCH_ATTR}]`)) {
    const row = mark.closest(`[${DECK_CARD_ATTR}]`);
    found[row?.getAttribute(DECK_CARD_ATTR) ?? "(not inside a card)"] =
      mark.getAttribute(THEORY_MATCH_ATTR);
  }
  return found;
}

/**
 * A deck with **both** command zones in it, and every mana value and type in it chosen so that
 * a bucketed commander would be visible.
 *
 * Serah Farron is a four-drop and Lurrus a three-drop, and **nothing else in the deck is
 * either** — so under `Group by mana value` the honest answer is a desk holding exactly one
 * bucket, `Mana value 1`, and a view that bucketed one of the two would grow a heading that
 * cannot otherwise exist. Both are Legendary Creatures against one ordinary Creature and one
 * Instant, so under `Group by type` the `Creature` pile is a real pile that the two must
 * nonetheless not be in — the case a "no such heading" assertion could not make.
 *
 * The main-deck rows carry `fixtures.ts`' own `main` id, which is {@link RAMP}'s, so they file
 * into the reader's own pile rather than arriving as a stray group.
 */
const COMMAND_DECK: DeckCard[] = [
  card({
    name: "Serah Farron",
    categoryKind: "commander",
    typeLine: "Legendary Creature — Human Noble",
    cmc: 4,
  }),
  card({
    name: "Lurrus of the Dream-Den",
    categoryKind: "companion",
    typeLine: "Legendary Creature — Cat Nightmare",
    cmc: 3,
  }),
  card({ name: "Llanowar Elves", typeLine: "Creature — Elf Druid" }),
  card({ name: "Sol Ring" }),
];

describe.each(VIEWS)("$name", ({ render: renderView }) => {
  // `TooltipProvider` wraps every render here rather than only the cases that hover something:
  // `useTooltip` answers a no-op with none above it (the same trade `useContextMenu` makes), so a
  // bare render would pass the group-price and rule-marker assertions below by never being asked.
  const setup = (over: Partial<ViewProps> = {}) => {
    const onSelect = vi.fn();
    render(
      <TooltipProvider>
        {renderView({
          groups: GROUPS,
          marketplace: TCG,
          violations: VIOLATIONS,
          onSelect,
          ...over,
        })}
      </TooltipProvider>,
    );
    return onSelect;
  };

  /** The brief's own requirement, and the one thing every view owes the reader: a heading
   *  that says what the pile is, how big it is and what it costs. */
  it("heads every group with its name, its copies and its summed cost", () => {
    setup();

    for (const name of ["Commander", "Ramp", "Maybeboard"]) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    // Ramp: 2 Sol Rings at $1.99 and one Signet at $0.99 — copies, not rows.
    expect(screen.getByText("3 cards")).toBeInTheDocument();
    expect(screen.getByText("$4.97")).toBeInTheDocument();
    // The Commander pile: one card, one price, and the singular said properly.
    expect(screen.getByText("1 card")).toBeInTheDocument();
    // The Maybeboard holds four copies of one unpriced card, so it quotes no number at all.
    expect(screen.getByText("4 cards")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  /**
   * **Which tier the mark is in, on every view that draws one** — and the value is what is
   * asserted, never the presence.
   *
   * The type makes `tier` a required prop, so a draw site cannot *omit* it; nothing in the type
   * system says the site passes the **row's** tier rather than a literal. A hardcoded
   * `tier="exact"` in one of these four files compiles, renders, and ships green through every
   * other case in this suite — and *which colour appears* is the whole of what the two tiers are
   * for. So this is written as a sweep: four views, one claim, and the claim is about the value.
   *
   * {@link TIER_PLAN} makes both rows draw a tick, so the tier is the only thing that differs
   * between the two marks. **Never a colour assertion** — the tiers differ by a custom property
   * and jsdom resolves no stylesheet, so reading one would pass against the wrong tier just as
   * happily. `THEORY_MATCH_ATTR` carries the tier as its value precisely to be this handle.
   *
   * `violations: undefined` because {@link VIOLATIONS} bans Sol Ring and two of these rows are
   * one: rule breaks drawn over the very corner this is about, for no gain.
   *
   * **{@link PLANNED_COMMANDER} is the third row and it is not decoration.** `StackView` draws
   * its command zone through a call site of its own, so a fact threaded to the flow and the rail
   * can miss it with nothing going red — which is exactly what happened, and what a deck with no
   * command zone in it could never have caught.
   */
  it("says which tier each row is in, on the mark's own attribute", () => {
    setup({ groups: TIER_GROUPS, theoryPlan: TIER_PLAN, violations: undefined });

    expect(tiersBySlot()).toEqual({
      [slotOf(PLANNED_COMMANDER)]: "exact",
      [slotOf(PLANNED_PRINTING)]: "exact",
      [slotOf(OTHER_PRINTING)]: "name",
    });
  });

  /**
   * **The third tier, on every view that draws one** (2026-09-08) — a row the plan says nothing
   * about wears `unplanned`, and no row the plan *does* name does.
   *
   * The wiring a domain suite cannot see. `theoryMatchMark` can answer `{ tier: "unplanned" }`
   * perfectly and a view still never draw it: the mark used to be rendered only where the
   * function returned non-`null` for a *planned* row, so a view that kept an early return on
   * "this row is in neither map" would pass every case in `theoryMatch.test.ts` and put nothing
   * on screen. Four views, one claim.
   *
   * Both halves in one `toEqual`, which is the point of {@link tiersBySlot} answering an object:
   * a view that marked every row `unplanned` — the mirror failure, and the likelier one, since
   * the third tier is the fallthrough — fails on the three rows that must not be.
   *
   * `violations: undefined` for the sweep above's reason: {@link VIOLATIONS} bans Sol Ring and
   * two of these rows are one.
   */
  it("draws the third tier on the row the plan says nothing about", () => {
    setup({
      groups: UNPLANNED_GROUPS,
      theoryPlan: { ...TIER_PLAN, marks: { exact: true, name: true, unplanned: true } },
      violations: undefined,
    });

    expect(tiersBySlot()).toEqual({
      [slotOf(PLANNED_COMMANDER)]: "exact",
      [slotOf(PLANNED_PRINTING)]: "exact",
      [slotOf(OTHER_PRINTING)]: "name",
      [slotOf(UNPLANNED_ROW)]: "unplanned",
    });
  });

  /** And a deck that keeps no plan draws no mark at all, which is the `undefined` half of
   *  `theoryMatchPlan`'s own distinction: no plan is not a plan that matches nothing. */
  it("draws no tier mark at all when the deck keeps no plan", () => {
    setup({ groups: TIER_GROUPS, violations: undefined });

    expect(tiersBySlot()).toEqual({});
  });

  /** A price is never shown without saying when it was true, and whose it is. */
  it("says when its prices were true", async () => {
    setup();
    fireEvent.pointerEnter(screen.getByText("$4.97"));
    const tooltip = await screen.findByRole(
      "tooltip",
      {},
      { timeout: TOOLTIP_OPEN_MS + 1000 },
    );
    expect(tooltip).toHaveTextContent(pricesAsOf(MARKETPLACES.tcgplayer));
  });

  /**
   * **Every view, one claim: the money on screen is the selected marketplace's.**
   *
   * Written as a sweep across all four because the marketplace reaches each of them by a
   * different route — a band's heading, a stacked heading, a tight one, a table column — and a
   * view that quietly formatted in dollars would pass every other assertion in this file.
   *
   * The rows here are what a **Cardmarket** read answers: two Sol Rings at €1 and one Signet at
   * €0.50. That is the shape the whole feature turns on — a switch changes the rows, not which
   * field a cell reads — so the fixture is a different set of numbers rather than a second
   * column, and `$4.97` (what the TCGplayer rows would have summed to) is asserted absent
   * because a view that ignored its `marketplace` prop would print exactly that.
   */
  it("quotes the selected marketplace, and the previous one disappears", async () => {
    const priced: DeckCard[] = [
      card({ name: "Sol Ring", quantity: 2, unitPrice: 1 }),
      card({ name: "Arcane Signet", unitPrice: 0.5 }),
    ];
    render(
      <TooltipProvider>
        {renderView({
          groups: buildGroups(priced, [RAMP], "category", "alphabetical"),
          marketplace: MARKETPLACES.cardmarket,
        })}
      </TooltipProvider>,
    );

    expect(screen.getByText("€2.50")).toBeInTheDocument();
    expect(screen.queryByText("$4.97")).not.toBeInTheDocument();
    fireEvent.pointerEnter(screen.getByText("€2.50"));
    const tooltip = await screen.findByRole(
      "tooltip",
      {},
      { timeout: TOOLTIP_OPEN_MS + 1000 },
    );
    expect(tooltip).toHaveTextContent(pricesAsOf(MARKETPLACES.cardmarket));
  });

  it("marks the piles the rules read and the piles that count toward nothing", async () => {
    setup();

    // The Commander pile has a rules role; a category the reader made does not. Both marks are
    // icons, so each is found by its `sr-only` words and hovered on the chip that holds them.
    expect(screen.getAllByText(MARKER_WORDS.rule)).toHaveLength(1);
    expect(screen.getAllByText(MARKER_WORDS.inactive)).toHaveLength(1);
    fireEvent.pointerEnter(screen.getByText(MARKER_WORDS.inactive).parentElement!);
    const tooltip = await screen.findByRole(
      "tooltip",
      {},
      { timeout: TOOLTIP_OPEN_MS + 1000 },
    );
    expect(tooltip.textContent).toContain("count toward");
  });

  /**
   * **A card is something the keyboard can reach**, in every view — the claim that stands
   * behind `deckCardName`, the focus recipe and `onSelect` alike, and the one this file had no
   * assertion of anywhere.
   *
   * Reached with `user.tab()` and never with `.focus()`: placing the caret by hand would make
   * this pass on a view that had stopped drawing a control at all, which is exactly the shape
   * `CategoriesDialog.test.tsx` records as self-repairing. Tab from `<body>` walks the document
   * in order, so what it lands on is the view's own first stop.
   */
  it("puts a deck card in the tab order", async () => {
    setup();
    const user = userEvent.setup();

    // Enough presses to clear whatever a view puts in front of its first card — a table's
    // header row has none, and the wall's first stop *is* a card.
    let landed: HTMLElement | null = null;
    for (let i = 0; i < 12 && landed === null; i += 1) {
      await user.tab();
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && active.closest(`[${DECK_CARD_ATTR}]`)) {
        landed = active;
      }
    }
    expect(landed).not.toBeNull();
  });

  /**
   * And a **group** is not one, in any of them.
   *
   * `deckGroupProps` gives every category `tabIndex={-1}` so the editor can hand the caret to a
   * pile after a card leaves it — a place focus can be *put*, never a stop Tab travels through.
   * A deck with fifteen piles would otherwise be fifteen extra presses on the way to the cards.
   * Asserted by walking, not by reading the attribute (which `$name editing` already does):
   * this is the consequence, and it is what a reader would notice.
   */
  it("does not make a category group a stop on the way", async () => {
    setup();
    const user = userEvent.setup();

    for (let i = 0; i < 12; i += 1) {
      await user.tab();
      const active = document.activeElement as HTMLElement | null;
      expect(active?.hasAttribute(DECK_GROUP_ATTR)).not.toBe(true);
    }
  });
});

/**
 * **The editing controls, across all four views.**
 *
 * A deck card can be stepped, picked up and dropped on, and every view owes the reader all
 * three — so this is a sweep rather than four tests. They come from one module
 * (`cardControl.tsx`) precisely so that this can be one `describe.each`: four copies would be
 * four chances for one surface to quietly stop offering something, and the failure would be a
 * reader who switched view and lost the ability to remove a card.
 *
 * It was all *four* until 2026-08-14, when the card's own `Move…` select was removed and a pile
 * became something a card is dragged into. The drag half of that is swept below and in
 * `dnd.test.ts`; what no test can assert is the affordance that went, so it is written down on
 * `DeckCardControls` instead.
 *
 * What differs between them is *placement* — the table spends them as columns, the other three
 * draw them over the card — and placement is the one thing a table and a wall of card faces
 * genuinely disagree about.
 */
describe.each(VIEWS)("$name editing", ({ render: renderView }) => {
  const actions = () => ({ setQuantity: vi.fn(), drop: vi.fn() });

  const draw = (over: Partial<DeckCardActions> = {}) => {
    const spies = { ...actions(), ...over };
    render(renderView({ groups: GROUPS, marketplace: TCG, actions: spies, onSelect: vi.fn() }));
    return spies;
  };

  /** Absolute, and zero removes — never a `−1` through the add path, which refuses the very
   *  orphans a reader most needs to be able to clear (`useDeck.ts` has the reason). */
  it("steps a card's copies, and sends the zero that removes it", async () => {
    const user = userEvent.setup();
    const spies = draw();

    await user.click(
      screen.getByRole("button", { name: "Increase Copies of Sol Ring in Main deck" }),
    );
    expect(spies.setQuantity).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Sol Ring" }),
      3,
    );

    await user.click(
      screen.getByRole("button", { name: "Decrease Copies of Arcane Signet in Main deck" }),
    );
    expect(spies.setQuantity).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "Arcane Signet" }),
      0,
    );
  });

  /**
   * **The move control is gone from every view, and that is asserted rather than assumed.**
   *
   * Removing it was a four-view change made in one module, so the failure it guards against is
   * the mirror of the sweep above: one surface keeping a control the other three lost, which is
   * exactly what a `<select>` left behind in a view-specific cell would be. Named by its
   * accessible name, because that is what the removal actually took away.
   */
  it("offers no move control on a card", () => {
    draw();
    expect(screen.queryByLabelText(/^Move Sol Ring/)).toBeNull();
    expect(screen.queryByRole("option", { name: "Move…" })).toBeNull();
  });

  /**
   * The control belongs to the *slot*, not to the card: the same printing sits in two piles
   * often enough that a name without the pile is two controls nothing can tell apart.
   *
   * The pile is the **card's own** `categoryName` rather than the heading above it, and the two
   * are the same fact in real data — the fixture here deliberately calls a category "Ramp"
   * while its cards denormalise "Main deck", which is what makes this assert the card's answer
   * rather than the heading's.
   */
  it("names every control by the slot it edits", () => {
    draw();
    expect(screen.getByLabelText("Copies of Serah Farron in Commander")).toBeInTheDocument();
  });

  /** A press on a control is a press, never a drag — `cardDraggable` asks `closest()`, so one
   *  mark on the wrapper covers the buttons inside it. Without it, `−` plus five pixels of
   *  travel takes every copy out of the deck with nothing to undo it. */
  it("keeps a press on a control from starting a drag", () => {
    draw();
    const stepper = screen.getByRole("button", {
      name: "Increase Copies of Sol Ring in Main deck",
    });
    expect(stepper.closest("[data-no-drag]")).not.toBeNull();
  });

  /** The caret's way home after a printing swap. The pane is not in this tree and owns none of
   *  these elements, so the slot is a question the DOM can answer after the fact. */
  it("stamps every card with the slot it draws", () => {
    render(renderView({ groups: GROUPS, marketplace: TCG }));
    const slots = [...document.querySelectorAll(`[${DECK_CARD_ATTR}]`)].map((n) =>
      n.getAttribute(DECK_CARD_ATTR),
    );
    expect(slots).toContain(deckCardSlot(RAMP.id, "c-Sol Ring", null));
    // Stamped whether or not the card can be edited: opening a card from a deck is what puts
    // the swap on offer, and that is true of a view drawn read-only.
    expect(slots.length).toBe(4);
  });

  /**
   * **Two rows of one printing in one pile get two slots**, which they did not until a live pass
   * found it (2026-08-17).
   *
   * A slot has to name one row. Since schema v18 a pile can hold the regular copy and the foil,
   * and `deckCardSlot` was still `categoryId:cardId` — so both rows carried the *identical*
   * `data-deck-card`, which marks both when the pane opens on either and sends the pane's
   * post-swap focus hand-back to whichever comes first.
   *
   * **No fixture in this repo could have caught it**, which is why it is pinned here rather than
   * left to the sweep above: every other two-row case puts the rows in two different piles,
   * where the category id already separates them.
   */
  it("gives the foil row and the regular row of one printing two different slots", () => {
    render(
      renderView({
        groups: [
          {
            ...GROUPS[0],
            cards: [
              card({ name: "Sol Ring", finish: "foil", finishes: '["nonfoil","foil"]' }),
              card({ name: "Sol Ring", finishes: '["nonfoil","foil"]' }),
            ],
          },
        ],
        marketplace: TCG,
      }),
    );

    const slots = [...document.querySelectorAll(`[${DECK_CARD_ATTR}]`)].map((n) =>
      n.getAttribute(DECK_CARD_ATTR),
    );
    expect(slots).toHaveLength(2);
    expect(new Set(slots).size).toBe(2);
  });

  /**
   * **Which card the pane is open on, said the same way by all four.**
   *
   * The mark itself differs and has to: a ring around a card face, a lifted surface on a 22px
   * line, `VirtualTable`'s own quiet row colour. What must not differ is the answer to "which
   * one", which is why this sweeps an attribute rather than a class — a class is a recipe, and
   * a test that asserted `ring-accent` would go red the day the ring became an outline.
   *
   * **By the slot rather than by the printing**, which is the same address every deck write is
   * made to — and the same one `DECK_CARD_ATTR` already stamps, so the mark and the caret's way
   * home cannot spell "which card" two ways.
   */
  it("marks the card the pane is open on", () => {
    render(
      renderView({
        groups: GROUPS,
        marketplace: TCG,
        selectedSlot: deckCardSlot(RAMP.id, "c-Sol Ring", null),
      }),
    );

    const marked = [...document.querySelectorAll(`[${SELECTED_ATTR}]`)];
    expect(marked).toHaveLength(1);
    expect(marked[0].querySelector(`[${DECK_CARD_ATTR}]`) ?? marked[0]).toHaveAttribute(
      DECK_CARD_ATTR,
      deckCardSlot(RAMP.id, "c-Sol Ring", null),
    );
  });

  /**
   * **One card at a time, and a printing in two piles is two cards.**
   *
   * The reported defect, and it was the same defect in all four views: the mark was keyed on
   * `cardId` alone, so clicking a card the deck holds in both the Main deck and the Sideboard
   * marked *both* copies — and in `StackView`, where the mark is also what the pile rests open
   * on, stood a card clear of two stacks from one click. A `deck_cards` row is
   * `(deck, card, category, variant)`; the click names one row, so the mark does too.
   *
   * The count is the claim: `TWO_PILES` holds exactly one printing, twice, so a rule that keyed
   * on the printing answers 2 here and can answer nothing else.
   */
  it("marks one pile's copy when the same printing is filed in two", () => {
    render(
      renderView({
        groups: TWO_PILES,
        marketplace: TCG,
        selectedSlot: deckCardSlot(SIDE.id, "c-Sol Ring", null),
      }),
    );

    const marked = [...document.querySelectorAll(`[${SELECTED_ATTR}]`)];
    expect(marked).toHaveLength(1);
    expect(marked[0].querySelector(`[${DECK_CARD_ATTR}]`) ?? marked[0]).toHaveAttribute(
      DECK_CARD_ATTR,
      deckCardSlot(SIDE.id, "c-Sol Ring", null),
    );
  });

  /**
   * The other half of the same rule: a printing this deck *does* hold, picked in a pile it is
   * not in, marks nothing. A `cardId` key could not tell this case from the one above — both are
   * "the deck holds Sol Ring" — which is why the slot is what travels.
   */
  it("marks nothing when the picked slot names a pile the card is not in", () => {
    render(
      renderView({
        groups: GROUPS,
        marketplace: TCG,
        selectedSlot: deckCardSlot(SIDE.id, "c-Sol Ring", null),
      }),
    );

    expect(document.querySelectorAll(`[${SELECTED_ATTR}]`)).toHaveLength(0);
  });

  it("marks nothing when the pane is open on a card this deck does not hold", () => {
    render(
      renderView({
        groups: GROUPS,
        marketplace: TCG,
        selectedSlot: deckCardSlot(RAMP.id, "c-Black Lotus", null),
      }),
    );

    expect(document.querySelectorAll(`[${SELECTED_ATTR}]`)).toHaveLength(0);
  });

  /**
   * **Where the card landed, for the five seconds after it did.**
   *
   * Keyed by `deck_cards.id` rather than by the printing, which is the difference that matters:
   * `deck_add_card` folds, so what the reader wants pointed at is the *row* the write landed in
   * — one pile, not every pile holding that card.
   */
  it("marks a card that has just landed", () => {
    render(
      renderView({
        groups: GROUPS,
        marketplace: TCG,
        landed: new Map([[CARDS[0].id, 1]]),
      }),
    );

    const marks = [...document.querySelectorAll(`[${LANDED_ATTR}]`)];
    expect(marks).toHaveLength(1);
    expect(marks[0].closest(`[${CARD_BODY_ATTR}], [role="row"]`)).not.toBeNull();
  });

  it("marks nothing when nothing has landed", () => {
    draw();
    expect(document.querySelectorAll(`[${LANDED_ATTR}]`)).toHaveLength(0);
  });

  /** Where the caret goes when a card leaves a pile under it. Only a *category* group is a
   *  place — a derived heading is a heading and no more. */
  it("makes every category group a place the caret can be put", () => {
    draw();
    for (const id of [RAMP.id, COMMANDER.id, MAYBE.id]) {
      const group = document.querySelector(`[${DECK_GROUP_ATTR}="${id}"]`);
      expect(group).not.toBeNull();
      expect(group).toHaveAttribute("tabindex", "-1");
    }
  });

  /**
   * **The pile you let go over is the one that takes the card.** A single target over the whole
   * view would land every drop in whatever the deck's default category happened to be, which is
   * a silent difference between the drag and the button beside it.
   */
  it("takes a dropped card into the group it was dropped on", async () => {
    const spies = draw();
    const target = document.querySelector<HTMLElement>(`[${DECK_GROUP_ATTR}="${MAYBE.id}"]`)!;
    // The drag handle is the whole card: an `<li>` in the three card views, and the row itself
    // in the table. Both carry the slot, so the slot is how one is found either way.
    const marked = document.querySelector<HTMLElement>(
      `[${DECK_CARD_ATTR}="${deckCardSlot(RAMP.id, "c-Sol Ring", null)}"]`,
    )!;

    await cardOnto(marked.closest("li") ?? marked, target);

    // A list of one, because a drop carries every card it was picked up with (issue #214) and an
    // ordinary drag carries one. The array is the shape, not the count.
    expect(spies.drop).toHaveBeenCalledWith([
      {
        write: "move",
        finish: null,
        cardId: "c-Sol Ring",
        from: RAMP.id,
        to: MAYBE.id,
      },
    ]);
  });

  /**
   * Nothing can be dropped into "Mana value 3": a derived group is a heading and not a place,
   * which is `grouping.ts`'s own rule rather than a special case in a view.
   *
   * The groups that *are* places under a derived grouping are the ones `buildGroups` appends as
   * themselves rather than bucketing, and **there are two classes of those now** — which is what
   * this case had to be corrected for on 2026-08-20 and why the correction is not a papering
   * over. It is the switched-off pile, which is here in `CARDS` as the Maybeboard; and it is the
   * **active command zone**, which is here as the Commander pile holding Serah Farron. A
   * commander is not a card in the curve, so its pile is drawn whole in every grouping mode
   * instead of its card being counted into `Mana value 1` — and a pile drawn whole is a pile a
   * card can be dropped into. The point the case defends is untouched: `Mana value 1` is drawn,
   * holds two cards, and is **not** in this list.
   *
   * Both surviving targets are named rather than counted, and in drawn order: "none at all"
   * would have passed against a view that dropped either pile on the floor, and a bare length
   * would not say which two.
   */
  it("makes no drop target of a derived group", () => {
    render(
      renderView({
        groups: buildGroups(CARDS, [COMMANDER, RAMP, MAYBE], "manaValue", "alphabetical"),
        marketplace: TCG,
        actions: actions(),
      }),
    );

    expect(screen.getByText("Mana value 1")).toBeInTheDocument();
    expect(
      [...document.querySelectorAll(`[${DECK_GROUP_ATTR}]`)].map((n) =>
        n.getAttribute(DECK_GROUP_ATTR),
      ),
    ).toEqual([String(COMMANDER.id), String(MAYBE.id)]);
  });

  /** A view handed nothing draws exactly what it always drew — which is what lets a story or a
   *  test mount one without a deck behind it. */
  it("draws no controls at all when it is given none", () => {
    render(renderView({ groups: GROUPS, marketplace: TCG }));
    expect(screen.queryByLabelText(/^Copies of/)).toBeNull();
    expect(screen.queryByLabelText(/^Move /)).toBeNull();
  });
});

/**
 * **The right-click, across all four views.**
 *
 * A sweep for the reason the editing one is: the menu is built **once**, by `DeckEditor`, and
 * handed down as one more field of `DeckCardActions` — so what each view owes is that it hangs
 * the handlers on the card rather than on the pile, and that it hangs *both* of them. Four
 * copies of that would be four chances for one surface to quietly lose the affordance, and the
 * reader would find it by switching view.
 *
 * The menu itself is `deckCardMenu.test.tsx`'s and `DeckEditor.test.tsx`'s. What is asserted
 * here is the wiring, so the fake records **which card** each press was about: a view that
 * attached the handler to the group would answer about the wrong card or about none.
 */
describe.each(VIEWS)("$name right-click", ({ render: renderView }) => {
  /** The card every case below asks about, found by the slot every view stamps on its own
   *  focusable element — a button in three of them, the row itself in the table. */
  const anchor = () =>
    document.querySelector<HTMLElement>(
      `[${DECK_CARD_ATTR}="${deckCardSlot(RAMP.id, "c-Sol Ring", null)}"]`,
    )!;

  const draw = () => {
    const asked: string[] = [];
    const menu = (card: DeckCard) => ({
      onContextMenu: (e: ReactMouseEvent) => {
        e.preventDefault();
        asked.push(`pointer:${card.name}`);
      },
      onKeyDown: (e: ReactKeyboardEvent) => {
        if (e.key === "F10" && e.shiftKey) asked.push(`keyboard:${card.name}`);
      },
    });
    const onSelect = vi.fn();
    render(
      renderView({
        groups: GROUPS,
        marketplace: TCG,
        onSelect,
        actions: { setQuantity: vi.fn(), drop: vi.fn(), menu },
      }),
    );
    return { asked, onSelect };
  };

  it("asks the card that was right-clicked, not the pile it is in", () => {
    const { asked } = draw();
    fireEvent.contextMenu(anchor());
    expect(asked).toEqual(["pointer:Sol Ring"]);
  });

  /**
   * **Shift+F10, because this menu is the keyboard's only route to moving a card.**
   *
   * The per-card `Move…` select was removed on 2026-08-14 and `cardControl.tsx` records what
   * that cost: a caret cannot drag, so there has been no keyboard path to a move at all. The
   * menu is the replacement, and a menu a keyboard cannot open would not be one.
   */
  it("answers the keyboard's own way of asking for a menu", () => {
    const { asked } = draw();
    fireEvent.keyDown(anchor(), { key: "F10", shiftKey: true });
    expect(asked).toEqual(["keyboard:Sol Ring"]);
  });

  /** Every other key still belongs to whatever was listening for it — the table's row
   *  activation above all, which is `VirtualTable`'s and must survive a second handler being
   *  hung on the same element. */
  it("opens the card on Enter with a menu wired beside it", async () => {
    const { onSelect } = draw();
    anchor().focus();
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: "Sol Ring" }));
  });

  /** A view given no menu is exactly the view it was — which is what lets a story or a test
   *  mount one with no editor behind it. */
  it("attaches nothing at all when it is given no menu", () => {
    render(renderView({ groups: GROUPS, marketplace: TCG, actions: { setQuantity: vi.fn() } }));
    // No throw, and the native menu is left alone: nothing calls `preventDefault` on it.
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    anchor().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

/**
 * The three views that draw a card as a control of its own.
 *
 * The table is not one of them and could not be: its rows *are* the controls (`VirtualTable`
 * owns the click, Enter and Space on a row), and its groups are bands rather than lists. It
 * is checked on its own terms further down.
 */
describe.each(VIEWS.filter((v) => v.name !== "TableView"))("$name", ({ render: renderView }) => {
  const setup = () => {
    const onSelect = vi.fn();
    render(renderView({ groups: GROUPS, marketplace: TCG, violations: VIOLATIONS, onSelect }));
    return onSelect;
  };

  it("opens the card that was pressed", async () => {
    const user = userEvent.setup();
    const onSelect = setup();

    await user.click(screen.getByRole("button", { name: /^Arcane Signet/ }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].name).toBe("Arcane Signet");
  });

  /**
   * The mark is a colour in two of these three — a 2px stripe on a 22px text row has no room
   * for the words — so the sentence has to reach a reader who cannot see it. It rides in the
   * control's own name, beside the game-changer note it must never be confused with.
   */
  it("says which card breaks a rule, in words", () => {
    setup();

    const sol = screen.getByRole("button", { name: /^Sol Ring/ });
    expect(sol.getAttribute("aria-label")).toContain("rule break: Sol Ring is banned here.");
    expect(sol.getAttribute("aria-label")).toContain("Game Changer");
  });

  /**
   * **Which object a row plays, said in words.**
   *
   * The mark is a chip over art on two of these three and a glyph beside the name on the text
   * columns, and on all three it is decoration once the control is named — so the sentence
   * rides in the name, exactly as the rule break above it does. Nothing at all for the regular
   * copy: nonfoil is the finish a card is assumed to be.
   *
   * **Both halves of `playedFinish` in one case.** Sol Ring is a row that *says* foil on a
   * printing sold in both; Arcane Signet is a row that says nothing on the same kind of
   * printing and is deliberately unmarked (a sheen on 61 % of a wall would be decoration);
   * Avacyn says nothing on a **foil-only** printing and is marked anyway, because `soleFinish`
   * is a fact about the object rather than about the deck.
   */
  it("says which object a card is, in words — the row's answer, then the printing's", () => {
    render(
      renderView({
        groups: [
          {
            ...GROUPS[0],
            cards: [
              card({ name: "Sol Ring", finish: "foil", finishes: '["nonfoil","foil"]' }),
              card({ name: "Arcane Signet", finishes: '["nonfoil","foil"]' }),
              card({ name: "Avacyn", finishes: '["foil"]' }),
            ],
          },
        ],
        marketplace: TCG,
      }),
    );

    const nameOf = (label: RegExp) =>
      screen.getByRole("button", { name: label }).getAttribute("aria-label");
    expect(nameOf(/^Sol Ring/)).toContain("foil");
    expect(nameOf(/^Arcane Signet/)).not.toContain("foil");
    expect(nameOf(/^Avacyn/)).toContain("foil");
  });

  it("names every group's list for anything that reads structure", () => {
    setup();
    expect(screen.getByRole("list", { name: "Ramp" })).toBeInTheDocument();
  });

  /**
   * **A keyboard reader has to be able to see where they are** — WCAG 2.4.7, and the failure
   * mode is invisible to anyone testing with a mouse.
   *
   * The trap is the offset's sign. A card in the stack and a tile in the grid are both a
   * button *filling* a box that clips its own corners, so an outline standing 2px off the
   * button is painted entirely in the clipped region and never drawn — `VirtualTable` already
   * documents this for its rows. The text row is not that shape and keeps the positive
   * offset the rest of the app uses, so this asserts an outline is asked for rather than
   * which side of the edge it lands on.
   */
  it("gives every card control a focus outline", () => {
    setup();
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("focus-visible:outline-2");
      expect(button.className).toContain("focus-visible:outline-accent");
    }
  });
});

/**
 * The two surfaces whose control fills a clipped box. Written as a sweep because the offset
 * is one character and reverting it silently removes the focus indicator altogether.
 */
describe.each([
  ["CardStack", (props: ViewProps) => <StackView tracksCollection {...props} />],
  ["GridView", (props: ViewProps) => <GridView tracksCollection {...props} />],
] as const)("%s", (_name, renderView) => {
  it("keeps its focus outline inside the box that clips it", () => {
    render(renderView({ groups: GROUPS, marketplace: TCG }));
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("focus-visible:-outline-offset-2");
      expect(button.className).not.toContain("focus-visible:outline-offset-2");
    }
  });
});

describe("the views that are not the table", () => {
  const empty = buildGroups([], [SIDEBOARD], "category", "alphabetical");

  /**
   * A `VirtualTable` is one flat list of rows with a band per group, so an empty group is a band
   * and nothing else — there is no column for it to be a place *in*. The other three draw a
   * sentence, because an empty Sideboard is where the next sideboard card goes.
   *
   * (This said "one scroller and one band per group". The band half is what the argument rests on
   * and is untouched; the scroller half stopped being true of the deck's table when it took
   * `VirtualTable`'s `grow`, and it was never the reason anyway.)
   *
   * **The empty group is the Sideboard rather than `Ramp`**, and it is a fixed zone on purpose:
   * a seeded pile is the fixture that keeps reaching a view empty however `drawsWhenEmpty` is
   * tuned, and that rule has since been tuned twice. It no longer has a narrowed case at all; it
   * now hides an empty pile the *app* made, which is the case a `Ramp` fixture would have walked
   * straight into. The sentence is what this asserts either way.
   */
  it.each([
    ["StackView", <StackView tracksCollection key="s" groups={empty} marketplace={TCG} />],
    ["TextView", <TextView tracksCollection key="t" groups={empty} marketplace={TCG} />],
    ["GridView", <GridView tracksCollection key="g" groups={empty} marketplace={TCG} />],
  ])("%s says where the next card goes", (_name, element) => {
    render(element);
    expect(screen.getByText("Nothing here yet.")).toBeInTheDocument();
    expect(screen.getByText("0 cards")).toBeInTheDocument();
  });

  /**
   * **These three are the app's only scrollers whose drop targets sit flush against their own
   * content edge, and that cost the leftmost pile its ring.** A `DROP_RING` is a box shadow and
   * `FOCUS` is an outline, so neither is inside the box that laid the pile out — but `overflow`
   * clips at the scroller's *padding box*, so with no padding the mark was painted in the clipped
   * region and the reader saw a ring with a side missing for the whole length of a drag.
   *
   * **Written as a class sweep because jsdom cannot see the defect it guards.** There is no
   * layout engine here, so nothing is clipped, every rect is zero and a rendering assertion would
   * pass against a view that had lost the padding again — the same reason `focus outline inside
   * the box that clips it` above is a sweep. The pair is asserted together on purpose: the
   * padding is only load-bearing *because* of the `overflow`, and a view that dropped the
   * `overflow-x-auto` would be a different change entirely (the overhang would reach the page and
   * put an X scrollbar across the whole app, which the 1024px floor forbids).
   *
   * **The `TableView` is deliberately not one of these, and the reason written here was stale
   * twice over.** It read that its rows are absolutely positioned inside a virtualiser, so it
   * draws `ring-inset` and wants no room at all. `ring-inset` stopped telling it apart on
   * 2026-09-03, when `DROP_RING` became inset app-wide and these three began drawing the mark
   * inside their border boxes too; and the deck's table stopped being a virtualised scrollport
   * when it took `VirtualTable`'s `grow` — every row is in normal flow, `relative` with no
   * transform, and the box around them carries no `overflow` at all. What is left is the honest
   * reason and it is the one the paragraph above already gives: this room is `FOCUS`'s 4px, not
   * the ring's 2, and a table row's focus outline is `FOCUS_INSET`. Nothing there is drawn
   * outside a box, and there is no clip for it to be drawn outside of.
   */
  it.each([
    ["StackView", <StackView tracksCollection key="s" groups={GROUPS} marketplace={TCG} />],
    ["TextView", <TextView tracksCollection key="t" groups={GROUPS} marketplace={TCG} />],
    ["GridView", <GridView tracksCollection key="g" groups={GROUPS} marketplace={TCG} />],
  ])("%s leaves its drop marks room inside the box that clips them", (_name, element) => {
    const { container } = render(element);
    const root = container.firstElementChild;

    expect(root?.className).toContain("overflow-x-auto");
    expect(root?.className).toContain(DROP_MARK_ROOM);
  });
});

describe("StackView flow", () => {
  const stacks = () => [...document.querySelectorAll(`[${STACK_ATTR}]`)];
  /** Neither the rail nor the command zone is one of the boxes above — `STACK_ATTR` marks one
   *  pile drawn as an item of the masonry, and both of those are lifted out of the flow before
   *  it is drawn — so each is found by its own attribute. The command zone *is* a grid item, but
   *  it is one item holding two piles rather than a pile, which is exactly the difference a sweep
   *  counting the deck's own columns must keep. */
  const rail = () => document.querySelector<HTMLElement>(`[${RAIL_ATTR}]`);
  const commandBox = () => document.querySelector<HTMLElement>(`[${COMMAND_ATTR}]`);
  /** By the id each section is `aria-labelledby`, which is the heading's own handle rather
   *  than a guess at the header's shape. */
  const headingsIn = (box: Element) =>
    [...box.querySelectorAll('[id^="group-"]')].map((n) => n.textContent);

  /** The desk's zoom is remembered for the session and this store outlives a test, so a case
   *  that leaves it at 2× would silently re-pack every suite that runs after it. */
  afterEach(resetZoom);

  /**
   * **One box per flowing pile, in the reader's own order — no pile shares a box with another.**
   *
   * This is the whole of what replaced `packColumns` here on 2026-08-14, and it is asserted as a
   * count *and* as a list of one heading each, because the two failures it guards against are
   * opposite shapes: a layout that went back to packing answers three piles in two boxes, and one
   * that lost the split answers them in the wrong order.
   *
   * **The empty `Draw` pile is in the fixture deliberately.** Under the pack it was the group that
   * did not fit and therefore opened the second column — the whole of what made that test a test.
   * It has no such job now, and that is the point: an empty pile is one box like any other, and a
   * layout that treated it as free would leave a hole in the line. See {@link DRAW}.
   *
   * **The Commander pile is in the fixture and is deliberately not one of these boxes** (changed
   * 2026-08-20). It is drawn in the command zone's own item at the head of the grid, so the deck's
   * own columns are Ramp and Draw — and where it went is asserted here rather than the count
   * merely being lowered to fit, because a commander that had quietly gone back to being an
   * ordinary masonry cell would draw the same three headings on the same desk in the same order.
   * Only the box it is in tells the two apart, and nothing else in this block reads that box.
   *
   * The boxes are read out of the DOM rather than inferred from the cards being present: the first
   * draft of the test this replaces asserted only that both piles were drawn and twelve cards were
   * in Ramp, which is true of a layout that dropped everything into a single box and did no work
   * at all.
   */
  it("draws each flowing pile in its own box, in the reader's own order", () => {
    const three = (kind: "main" | "commander") =>
      Array.from({ length: 3 }, (_, i) =>
        card({ name: `${kind} ${i}`, categoryKind: kind, ownedQuantity: 1 }),
      );
    render(
      <StackView
        tracksCollection
        groups={buildGroups(
          [...three("commander"), ...three("main")],
          [COMMANDER, RAMP, DRAW],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    expect(stacks()).toHaveLength(2);
    expect(stacks().map((s) => headingsIn(s))).toEqual([["Ramp"], ["Draw"]]);
    expect(headingsIn(commandBox()!)).toEqual(["Commander"]);
    // And never split: all three of Ramp's cards are in the one Ramp stack.
    expect(
      within(screen.getByRole("list", { name: "Ramp" })).getAllByRole("listitem"),
    ).toHaveLength(3);
  });

  /**
   * **The column is the card plus its chrome, and never a second number scaled beside it.**
   *
   * The 14rem this replaced was the *given* and the card was derived from it; the arrow points
   * the other way now, because only one of the two can be scaled. Scaling both would agree at 1×
   * and drift at every other stop — a column rounded up while the card inside it rounded down is
   * padding that grows with the zoom, and a card stretched wider than the height its own aspect
   * ratio was computed from.
   *
   * The 14 is the section's `p-1.5` either side and the section's own hairline, neither of which
   * zooms: chrome around a card is not part of one.
   *
   * **That hairline no longer paints a line, and it is still in this sum.** The pile's border is
   * `border-transparent` now — the box reserves its 2px exactly as it always did, and draws
   * nothing with them. Reading the 2 as the border coming *off* and deleting it here would make
   * every stack 2px wider than the height its own aspect ratio was computed from.
   */
  it("sizes a pile's box from the card it holds, at every stop on the ladder", () => {
    for (const zoom of ZOOM_STEPS) {
      expect(stackColumnWidth(zoom)).toBe(stackCardWidth(zoom) + 14);
    }
    // The design canvas's own number, which this has to keep answering where nobody has zoomed.
    expect(stackColumnWidth(DEFAULT_ZOOM)).toBe(224);
  });

  /**
   * …and it reaches the element as an **inline width**, beside the row span the masonry places it
   * by.
   *
   * A computed Tailwind class emits no CSS rule at all — the scanner reads source text — so a
   * pile sized by an interpolated class would lay itself out at whatever its contents came to
   * and the whole view would drift wider as the reader zoomed.
   *
   * **The `flex` basis this used to assert beside the width is gone with the flex box it belonged
   * to** (2026-08-15). The flow is a grid of `auto-fill` tracks over one-pixel rows now, so a pile
   * is placed by `grid-row: span <its own height>` and a `flex` shorthand on it would be inert
   * decoration. The span is asserted in its place, and what it is asserted against says the other
   * half out loud: **jsdom lays nothing out**, so every pile measures 0 here and the number below
   * is `flowRowSpan(0)` — the gutter alone. What a pile really spans is the live pass's to see;
   * what this can see is that the view writes a span at all, which is the half a regression would
   * take away.
   */
  it("writes the zoomed width onto the pile, and a row span beside it", () => {
    setDeckZoom(2);
    render(
      <StackView
        tracksCollection
        groups={buildGroups([card({ name: "Sol Ring" })], [RAMP], "category", "alphabetical")}
        marketplace={TCG}
      />,
    );

    const stack = stacks()[0] as HTMLElement;
    expect(stack.style.width).toBe(`${stackColumnWidth(2)}px`);
    expect(stack.style.width).toBe("434px");
    expect(stack.style.gridRow).toBe(`span ${flowRowSpan(0)}`);
    // The basis is asserted *absent*, because reinstating one is the shape the old layout would
    // come back in and nothing else here would notice.
    expect(stack.style.flex).toBe("");
  });

  /**
   * **The span is a height plus one gutter, rounded up, and never zero.**
   *
   * Three cases and each is a live failure the arithmetic has to keep out. Rounding *down* a
   * fractional height — every measured height is fractional — would let the pile below start a
   * pixel inside this one, which reads as two piles touching. `span 0` is invalid CSS and is
   * dropped entirely, so the pile would fall back to a single one-pixel row and every pile after
   * it would be laid over it; that is the answer for an unmeasured box, which is what jsdom hands
   * this view for every pile in the suite.
   */
  it("spans a pile's own height plus one gutter, and never nothing", () => {
    expect(flowRowSpan(300)).toBe(320);
    expect(flowRowSpan(300.2)).toBe(321);
    expect(flowRowSpan(0)).toBe(20);
    expect(flowRowSpan(-40)).toBe(1);
  });

  /**
   * **The foot of this view holds one card's worth of lift, and that is what keeps the second
   * scrollbar off the deck builder.**
   *
   * The root is `overflow-x-auto`, which computes `overflow-y` to `auto` as well, and an open
   * card pushes the cards after it {@link stackLiftRoom} px outside its pile's fixed-height list
   * on purpose. Under the tallest column that had nothing to land in, so it became this box's own
   * scrollable overflow: measured live on 2026-08-20 at 1400×1300, `clientHeight` 1081 against
   * `scrollHeight` 1144 and a 15px bar beside the editor's page scroller. The reserve is what the
   * tail lands in instead — 1179 against 1179, no bar.
   *
   * **Written as an inline-style assertion because jsdom cannot see the defect.** There is no
   * layout engine here, so nothing overflows and no scrollbar is ever drawn; what can be checked
   * is that the view still asks for the room, in the units it asks for it in. Reserved whether a
   * card is open or not, which is why no case here opens one: a box that grew on hover would walk
   * the page under the pointer, and that is the same reason `stackHeight` reads the count alone.
   */
  it("keeps one card's lift free at its foot, and scales it with the zoom", () => {
    const { container, rerender } = render(
      <StackView tracksCollection groups={GROUPS} marketplace={TCG} />,
    );
    const root = () => container.firstElementChild as HTMLElement;

    // `GROUPS` holds a pile of two, so a card in it has somewhere to push.
    expect(root().style.paddingBottom).toBe(`${8 + stackLiftRoom()}px`);
    expect(root().style.paddingBottom).toBe("293px");
    // The gutter is an inline style now, so the class it used to be must not also be here —
    // Tailwind's `padding` shorthand and this longhand would be one rule apart from disagreeing.
    expect(root().className).not.toContain("pb-2");

    setDeckZoom(2);
    rerender(<StackView tracksCollection groups={GROUPS} marketplace={TCG} />);
    expect(root().style.paddingBottom).toBe(`${8 + stackLiftRoom(2)}px`);
    expect(stackLiftRoom(2)).toBeGreaterThan(stackLiftRoom());
  });

  /**
   * **A pile of one has nowhere to push, so nothing is reserved for it.**
   *
   * Opening the only card in a pile takes the `STACK_LIFTED_MARGIN` the list's height already
   * carries and moves nothing after it. Without this test the freshly created deck — four piles,
   * every one of them empty — would draw 285px of blank felt under itself for a reflow that
   * cannot happen, which is the one case the reserve would be visible in and wrong.
   */
  it("reserves nothing for a deck no card can leave a pile in", () => {
    const singles = buildGroups(
      [card({ name: "Sol Ring" }), card({ name: "Serah Farron", categoryKind: "commander" })],
      [COMMANDER, RAMP],
      "category",
      "alphabetical",
    );
    expect(singles.map((group) => group.cards.length)).toEqual([1, 1]);

    const { container } = render(<StackView tracksCollection groups={singles} marketplace={TCG} />);
    expect((container.firstElementChild as HTMLElement).style.paddingBottom).toBe("8px");
  });

  /**
   * **The box the piles flow in is the masonry, and every clause of it is load-bearing.**
   *
   * `grid` with `repeat(auto-fill, <one pile>)` is CSS counting how many piles fit on a line —
   * the number this view refuses to work out for itself, and the reason no `ResizeObserver` here
   * watches the desk. `grid-auto-rows: 1px` is what makes a span a height: without it a row is
   * content-sized and the layout collapses back to lines as tall as their tallest pile, which is
   * the whole defect.
   *
   * **The absent row gap is the assertion that looks like tidiness and is not.** A grid gap is
   * drawn at every row boundary an item crosses, so a `gap-y-5` here — the class this box carried
   * until 2026-08-15, and the obvious thing to put back when the vertical spacing is being
   * adjusted — would draw one 20px gutter per *pixel* of every pile's height. Nothing would go
   * red, and the deck would be some hundreds of times taller than the window.
   *
   * **`gap-x-2` is pinned as a number, not as "whatever the rail is spaced by"** (halved from
   * `gap-x-4` on 2026-08-22). The two were 16 together until then, and a reader tidying them back
   * into one class would be undoing a change the reader asked for rather than fixing a drift.
   *
   * jsdom lays nothing out, so this is the declaration and never the layout; what the rule
   * actually does to a deck is the live pass's.
   */
  it("lays the flow out as a grid of one-pixel rows, with no row gap", () => {
    render(
      <StackView
        tracksCollection
        groups={buildGroups([card({ name: "Sol Ring" })], [RAMP], "category", "alphabetical")}
        marketplace={TCG}
      />,
    );

    const box = (stacks()[0] as HTMLElement).parentElement!;
    const classes = box.className.split(" ");
    expect(classes).toContain("grid");
    expect(classes).toContain("gap-x-2");
    expect(classes).not.toContain("flex-wrap");
    expect(box.className).not.toContain("gap-y");
    expect(box.style.gridTemplateColumns).toBe(
      `repeat(auto-fill, ${stackColumnWidth(DEFAULT_ZOOM)}px)`,
    );
    expect(box.style.gridAutoRows).toBe("1px");
    // **And no `max-width`, rail or no rail** (changed 2026-08-18). A cap lived here for a day so
    // that the desk's leftover was freed to sit *after* the rail; the rail is pinned to the right
    // edge now, so the leftover belongs inside this box and a cap would only push the rail back
    // in towards the deck. The `$name rail` block asserts the same absence with a rail drawn.
    expect(box.style.maxWidth).toBe("");
  });

  /**
   * **How many piles are drawn is a fact about the deck, not about the zoom.**
   *
   * This is the assertion the whole change is for. Under the pack, the number of boxes moved with
   * two things a reader had not asked about — the zoom, because a taller stack meant fewer groups
   * to a column, and the *desk's height*, because that was the pack's ceiling. So the same deck
   * drew three boxes in a tall window and six in a short one, and at 100 % zoom on a 1080p screen
   * it filled three tall columns and left half the desk blank beside them. There is nothing left
   * for either to move: the count is `flow.length`, and CSS decides how many fit on a line.
   *
   * Written across the two ends of the ladder because 1× is where a regression would still agree.
   */
  it("draws the same number of piles however big the cards are", () => {
    const three = (kind: "main" | "commander") =>
      Array.from({ length: 3 }, (_, i) =>
        card({ name: `${kind} ${i}`, categoryKind: kind, ownedQuantity: 1 }),
      );
    const groups = buildGroups(
      [...three("commander"), ...three("main")],
      [COMMANDER, RAMP, DRAW],
      "category",
      "alphabetical",
    );
    // The deck's own columns. The Commander pile is in the command zone's item rather than in
    // this list — see the case above, which is where that is the claim being made.
    const order = [["Ramp"], ["Draw"]];

    render(<StackView tracksCollection groups={groups} marketplace={TCG} />);
    expect(stacks().map((s) => headingsIn(s))).toEqual(order);
    cleanup();

    setDeckZoom(2);
    render(<StackView tracksCollection groups={groups} marketplace={TCG} />);
    expect(stacks().map((s) => headingsIn(s))).toEqual(order);
    // …and the boxes grew instead, which is the half that says the zoom still reaches the view.
    expect((stacks()[0] as HTMLElement).style.width).toBe(`${stackColumnWidth(2)}px`);
  });

  /**
   * **Neither the Sideboard nor the Maybeboard is part of the flow**, and that is the whole of
   * the change. Both are split off before the flow is drawn and put in the rail beside it — so a
   * reader running a fifteen-category deck down the page never loses the pile they are cutting to,
   * nor the one they are cutting *from*.
   *
   * The fixture puts the Sideboard *between* two flowing piles in the reader's own `sortOrder`
   * (Ramp 1, Sideboard 2, Draw 3, Maybeboard 4), so a split that merely drew the railed kinds last
   * would answer the same set of headings and fail this: what is asserted is that lifting two
   * groups out **closes the gap up** rather than leaving a hole where they were.
   *
   * **The rail's order is the reader's own `sortOrder` and nothing `splitRail` did.** Sideboard
   * (2) above Maybeboard (4) is where the seed put them, which is why this asserts a list rather
   * than a set: a split that sorted by kind would answer the same two headings here and would
   * quietly overrule a reader who had dragged their Maybeboard above their Sideboard.
   *
   * The rail is asserted as the other half rather than instead: "the Sideboard is not in the flow"
   * is equally true of a view that dropped the pile on the floor.
   */
  it("pulls both piles played beside the deck out of the flow and into the rail", () => {
    const three = (kind: "main" | "commander" | "side") =>
      Array.from({ length: 3 }, (_, i) =>
        card({ name: `${kind} ${i}`, categoryKind: kind, ownedQuantity: 1 }),
      );
    render(
      <StackView
        tracksCollection
        groups={buildGroups(
          [...three("commander"), ...three("main"), ...three("side")],
          [COMMANDER, RAMP, SIDE, DRAW, MAYBE],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    // The flowing groups, still in the reader's own order and with the rail's two lifted out —
    // and the Commander pile lifted out at the other end, into the command zone's own item.
    expect(stacks().map((s) => headingsIn(s))).toEqual([["Ramp"], ["Draw"]]);
    expect(headingsIn(commandBox()!)).toEqual(["Commander"]);
    expect(headingsIn(rail()!)).toEqual(["Sideboard", "Maybeboard"]);
  });

  /**
   * **The rail is a plain flex child, and there is deliberately nothing sticky about it.**
   *
   * It was `sticky right-0` over an opaque `bg-bg` at `LAYER.raised` with a leftward seam shadow,
   * and every one of those four existed for one reason: to hold the rail in view *while the deck's
   * columns scrolled sideways underneath it*. The piles wrap downward now, so nothing passes
   * under the rail — an opaque backdrop would occlude nothing and the seam shadow would draw a
   * permanent divider across a layout in which nothing moves.
   *
   * **`ml-auto` is asserted _present_, and that reverses this test twice over** (2026-08-18). It
   * was asserted present until 2026-08-17, absent for a day, and is back: the reader's call is that
   * the piles played beside the deck are looked for on the right, at every width. Where it acts is
   * the **wrapped** line — beside the flow, `flex-1` with no cap leaves an auto margin nothing to
   * eat, and the rail is at the right edge because no line remains to its right. The day it was
   * absent bought a rail one gutter from the deck's last pile and cost the right edge; what it
   * costs now is the leftover, which sits between the deck and the rail and moves with the zoom.
   *
   * The negatives are asserted rather than assumed because the alternative shipped: reinstating a
   * sticky rail is a two-word edit that no other test in this file would notice.
   */
  it("draws the rail as a plain flex child pinned right, with nothing sticky about it", () => {
    render(
      <StackView
        tracksCollection
        groups={buildGroups(
          [card({ name: "Blood Moon", categoryKind: "side" })],
          [RAMP, SIDE],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    // Whole class names, never a substring: `bg-bg` is a prefix of nothing here, but `border`
    // inside `border-transparent` is exactly the trap this file's group-chrome block names.
    const classes = rail()!.className.split(" ");
    expect(classes).toContain("ml-auto");
    // A column of groups — the one box in this view that still stacks piles vertically, which is
    // why the rail changes where a pile sits and nothing about what is in it.
    expect(classes).toContain("flex-col");
    expect(classes).toContain("gap-5");
    expect(classes).not.toContain("sticky");
    expect(classes).not.toContain("bg-bg");
    expect(classes).not.toContain(LAYER.raised);
    expect(rail()!.className).not.toContain("shadow");
    // And it is not one of the flow's boxes, which is the other half of the same claim: a sweep
    // that counts the piles on the desk is counting the ones the reader is building with.
    expect(rail()).not.toHaveAttribute(STACK_ATTR);
  });

  /**
   * **A derived heading never reaches the rail, because a derived group carries `kind: null`.**
   * That is the rule, and a split reading anything other than the group's own kind — a name, a
   * position, "the last group" — would park "Mana value 1" at the right edge of the desk, a
   * bucket the reader never asked to keep in view.
   *
   * **What is not the rule, and reads like it here:** the *grouping mode* does not disable the
   * rail. The Sideboard's heading is absent from this fixture because the pile is **active** and
   * `grouping.ts` buckets an active pile's cards into the derived groups (`buildGroups` line
   * 210, `if (!card.categoryActive) continue;`) — so there is no `side` group left, rather than a
   * `side` group being passed over. The switched-off cases below are the pair that says so.
   *
   * **The Maybeboard had to leave this fixture, and where it went is the point.** It was in the
   * category list here and it is not any more: it is seeded switched off, so `buildGroups` appends
   * it as itself under a derived grouping — a real `maybe` group, which `splitRail` now rails. The
   * pile did not stop arriving; it stopped being an example of "nothing here is railed". That case
   * moved to the switched-off pair below, where it belongs.
   *
   * The cards are asserted **present** as well: "no Sideboard heading" is also true of a view
   * that dropped the pile on the floor.
   */
  it.each(["manaValue", "type"] as const)(
    "draws no rail at all when the grouping is %s",
    (groupBy) => {
      render(
        <StackView
          tracksCollection
          groups={buildGroups(
            [
              card({ name: "Sol Ring" }),
              card({ name: "Blood Moon", categoryKind: "side" }),
              card({ name: "Pyroblast", categoryKind: "side" }),
            ],
            [RAMP, SIDE],
            groupBy,
            "alphabetical",
          )}
          marketplace={TCG}
        />,
      );

      expect(screen.getByRole("button", { name: /^Blood Moon/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Pyroblast/ })).toBeInTheDocument();
      expect(screen.queryByText("Sideboard")).not.toBeInTheDocument();
      expect(rail()).toBeNull();
    },
  );

  /**
   * **A switched-off railed pile still reaches the rail under a derived grouping**, and this is
   * the pair to the case above: together they say the split reads the group's own `kind` and never
   * the mode the toolbar is in.
   *
   * `buildGroups` buckets the **active** cards and appends every switched-off pile as itself,
   * unchanged and last (its own line 204–207) — so under `manaValue` a sideboard the reader has
   * turned off arrives as a real `side` group, and the split sends it right. That is the wanted
   * answer and not a quirk being tolerated: it is still that pile, still `aria-labelledby` its
   * own name, still a drop target with a `categoryId` — the switch says it counts toward
   * nothing, never that it has stopped being the sideboard.
   *
   * **Both kinds, because for the Maybeboard this is the ordinary case rather than the corner
   * one.** A sideboard is switched off by a reader who chose to; the Maybeboard is seeded off, so
   * under a derived grouping it arrives by this route almost every time.
   *
   * **Both reach the rail by the _kind_ test and not by the switch**, which is why this pair is
   * still worth its own case now that a switched-off pile is railed anyway (2026-08-17). The two
   * tests would agree about these two groups whichever ran first, so the assertion cannot tell
   * them apart — what it can still tell is that the split has not learned about `groupBy`. The
   * ordering of the two tests is asserted where it can fail: the case below, where the reader's own
   * switched-off pile lands under a Maybeboard that is switched off too.
   *
   * Without this, `StackView` could grow a `groupBy` check and every assertion in this file would
   * stay green while a reader who switched their sideboard off and grouped by curve lost the rail.
   */
  it.each([
    { kind: "side", name: "Sideboard", id: 2, sortOrder: 2, cardName: "Blood Moon" },
    { kind: "maybe", name: "Maybeboard", id: 5, sortOrder: 4, cardName: "Avacyn" },
  ] as const)(
    "still draws the rail for a switched-off $name when the grouping is derived",
    ({ kind, name, id, sortOrder, cardName }) => {
      const off = category({ id, name, kind, isActive: false, sortOrder });
      render(
        <StackView
          tracksCollection
          groups={buildGroups(
            [
              card({ name: "Sol Ring" }),
              card({ name: cardName, categoryKind: kind, categoryActive: false }),
            ],
            [RAMP, off],
            "manaValue",
            "alphabetical",
          )}
          marketplace={TCG}
        />,
      );

      expect(headingsIn(rail()!)).toEqual([name]);
      // And the derived bucket the *active* card went into is in the flow, not a second rail: the
      // pile the reader switched off is the only thing on the right.
      expect(stacks()).toHaveLength(1);
      expect(headingsIn(stacks()[0])).toEqual(["Mana value 1"]);
    },
  );
});

/**
 * **The two piles played from a zone of their own, in a box of their own** (added 2026-08-20).
 *
 * A commander is not a card in the curve; it is the card the curve was built *around*, on the
 * table before the first draw, and a companion is that same claim made from outside the deck. So
 * `buildGroups` stops bucketing either one under `Group by mana value` and `Group by type` and
 * pins both to the head of all three groupings, `splitRail` answers them as a run of their own,
 * and this view draws that run as **one item of the masonry holding two piles** rather than as two
 * items.
 *
 * **The one-item half is the part with a layout failure behind it that nothing else here can
 * see.** Left as two ordinary grid items, a commander and a companion are two very short piles
 * at the head of a masonry, which deals them into columns 1 and 2 *side by side* — the companion
 * beside the commander instead of under it, and the whole curve pushed a column to the right for
 * as long as the deck has both. jsdom lays nothing out, so what is asserted is the structure CSS
 * would apply that rule to: one box carrying {@link COMMAND_ATTR}, and **no `STACK_ATTR` inside
 * it**, which is the assertion that catches the two drifting back into cells of their own.
 *
 * The block is `StackView`'s because the box is: `TextView` needs none — a greedy in-order pack
 * already *is* a stack — and the two column views' shared claim is swept in `$name rail` below.
 */
describe("StackView command zone", () => {
  const stacks = () => [...document.querySelectorAll(`[${STACK_ATTR}]`)];
  const commandBox = () => document.querySelector<HTMLElement>(`[${COMMAND_ATTR}]`);
  const rail = () => document.querySelector<HTMLElement>(`[${RAIL_ATTR}]`);
  const headingsIn = (box: Element) =>
    [...box.querySelectorAll('[id^="group-"]')].map((n) => n.textContent);
  /** The card's own control, addressed the way the view stamps it — `deckCardSlot`, which is the
   *  same spelling the drop and the arrows read back off a press. */
  const control = (categoryId: number, name: string) =>
    document.querySelector<HTMLElement>(
      `[${DECK_CARD_ATTR}="${deckCardSlot(categoryId, `c-${name}`, null)}"]`,
    );

  const draw = (
    groupBy: "category" | "manaValue" | "type",
    categories: DeckCategory[] = [COMMANDER, RAMP, COMPANION],
    over: Partial<ViewProps> = {},
  ) =>
    render(
      <StackView
        tracksCollection
        groups={buildGroups(COMMAND_DECK, categories, groupBy, "alphabetical")}
        marketplace={TCG}
        {...over}
      />,
    );

  /**
   * **One home, in all three groupings — which is what the reader asked for and is not what any
   * of the three did before.** Under `category` the two were piles in `sortOrder` like any other;
   * under the two derived groupings they were not piles at all, their cards counted into whatever
   * bucket their mana value or their type answered to.
   *
   * Swept over the modes rather than written three times because the rule is deliberately one
   * rule: `splitCommandZones` is called on both of `buildGroups`' returns for exactly this reason,
   * and a mode that stopped agreeing would be the mode nobody adjusted.
   *
   * The cards are asserted **inside the box**, not merely on screen: "the Commander heading is
   * drawn" is equally true of a view drawing an empty heading over a card it left in a bucket.
   */
  it.each(["category", "manaValue", "type"] as const)(
    "gives the commander and the companion one home under %s",
    (groupBy) => {
      draw(groupBy);

      expect(headingsIn(commandBox()!)).toEqual(["Commander", "Companion"]);
      expect(
        within(commandBox()!).getByRole("button", { name: /^Serah Farron/ }),
      ).toBeInTheDocument();
      expect(
        within(commandBox()!).getByRole("button", { name: /^Lurrus of the Dream-Den/ }),
      ).toBeInTheDocument();
    },
  );

  /**
   * **A commander is not a four-drop, and the curve is the number this exists for.** A reader
   * counting their four-drops to decide whether they have too many was being handed a number with
   * the one card in the deck that is never drawn folded into it.
   *
   * `Mana value 4` and `Mana value 3` are asserted **absent entirely** rather than asserted not to
   * hold the two cards: {@link COMMAND_DECK} is built so that Serah and Lurrus are the only cards
   * at those values, so a bucketed command zone cannot hide inside a heading that was going to be
   * drawn anyway. The desk's own columns are then exactly `Mana value 1`.
   */
  it("keeps the command zones out of the curve, and out of a bucket of their own", () => {
    draw("manaValue");

    expect(stacks().map((s) => headingsIn(s))).toEqual([["Mana value 1"]]);
    expect(screen.queryByText("Mana value 4")).toBeNull();
    expect(screen.queryByText("Mana value 3")).toBeNull();
    expect(control(COMMANDER.id, "Serah Farron")!.closest(`[${COMMAND_ATTR}]`)).not.toBeNull();
    expect(control(COMMANDER.id, "Serah Farron")!.closest(`[${STACK_ATTR}]`)).toBeNull();
    expect(control(COMPANION.id, "Lurrus of the Dream-Den")!.closest(`[${STACK_ATTR}]`)).toBeNull();
  });

  /**
   * …and the same under `Group by type`, where the trap is the other way round: `Creature` is a
   * heading this deck really has, so "no such pile" says nothing here. What is asserted is that
   * the pile is drawn, holds the deck's own creature, and does **not** hold either legend played
   * from a zone of its own — the shape a bucketed commander would take.
   */
  it("keeps the command zones out of the Creature pile they would otherwise head", () => {
    draw("type");

    expect(stacks().map((s) => headingsIn(s))).toEqual([["Creature"], ["Instant"]]);
    const creatures = within(screen.getByRole("list", { name: "Creature" }));
    expect(creatures.getByRole("button", { name: /^Llanowar Elves/ })).toBeInTheDocument();
    expect(creatures.queryByRole("button", { name: /^Serah Farron/ })).toBeNull();
    expect(creatures.queryByRole("button", { name: /^Lurrus of the Dream-Den/ })).toBeNull();
  });

  /**
   * **Commander above companion, and the reader's own `sortOrder` does not get a vote.**
   *
   * Where a pile sits is otherwise the reader's arrangement, and this is the one place that is
   * overruled — the order is the game's, stated once by `COMMAND_ZONE_KINDS`' own order. So the
   * case is driven twice: once with the seed's order, where a pin and an accident agree, and once
   * with the two categories handed over **companion first** and the Commander pile's `sortOrder`
   * pushed past every other pile in the deck. Only the second can fail, and it is the whole test:
   * the first is there so that a regression which merely stopped sorting is told apart from one
   * that sorted the wrong way.
   *
   * `category` rather than a derived grouping, because `category` is the mode where `sortOrder` is
   * otherwise the entire answer.
   */
  it("draws the commander above the companion, whatever order the reader put the piles in", () => {
    draw("category");
    expect(headingsIn(commandBox()!)).toEqual(["Commander", "Companion"]);
    cleanup();

    draw("category", [{ ...COMPANION, sortOrder: 0 }, RAMP, { ...COMMANDER, sortOrder: 9 }]);
    expect(headingsIn(commandBox()!)).toEqual(["Commander", "Companion"]);
    // …and lifting them out closed the gap up rather than leaving one: Ramp is still the deck's
    // only flowing column, and it did not inherit a place at the head of the desk.
    expect(stacks().map((s) => headingsIn(s))).toEqual([["Ramp"]]);
  });

  /**
   * **One grid item, holding two piles** — the assertion the layout failure in this block's own
   * header turns on, and the one that goes red if the two zones drift back into masonry cells of
   * their own.
   *
   * Four things say it and each is a different way the drift arrives. The box is the grid's
   * **first** item, so the zones head the desk rather than merely being adjacent. It carries the
   * geometry a grid item carries — one column wide, and a row span, `flowRowSpan(0)` because jsdom
   * measures every box as nothing. The piles inside carry **no** `STACK_ATTR`, which is the mark
   * of a pile that *is* an item. And they carry no inline geometry of their own: a width or a
   * `gridRow` on a pile inside a `flex-col` is either inert decoration or, for the width, a height
   * — the rail's own trap, arriving here.
   */
  it("makes the two zones one item of the masonry rather than two cells in it", () => {
    draw("category");
    const box = commandBox()!;
    const grid = box.parentElement!;

    expect(grid.className.split(" ")).toContain("grid");
    expect(grid.firstElementChild).toBe(box);
    expect(box.style.width).toBe(`${stackColumnWidth(DEFAULT_ZOOM)}px`);
    expect(box.style.gridRow).toBe(`span ${flowRowSpan(0)}`);

    expect(box.querySelectorAll(`[${STACK_ATTR}]`)).toHaveLength(0);
    const piles = [...box.querySelectorAll("section")];
    expect(piles).toHaveLength(2);
    expect(piles.map((p) => p.style.width)).toEqual(["", ""]);
    expect(piles.map((p) => p.style.gridRow)).toEqual(["", ""]);
  });

  /**
   * **A card can still be dropped into the commander pile**, which is the one affordance this box
   * could not afford to cost. The piles inside are drawn exactly as the rail's are — no
   * `flowWidth` — and that one absence turns four things off at once; a fifth would have been the
   * drop, and it is not, because `useCategoryDrop` reads a `categoryId` and has never read
   * `flowWidth`.
   *
   * Driven as the real gesture rather than by finding `DECK_GROUP_ATTR`, for the rail cases'
   * reason: the attribute is the half that survives forgetting to call the hook, and only the drop
   * tells the two apart. The attribute is asserted too, and asserted **inside the box**, because a
   * drop that landed on a target drawn somewhere else would be a different bug with the same
   * spy call.
   */
  it("still takes a card dropped into the commander pile", async () => {
    const drop = vi.fn();
    draw("category", [COMMANDER, RAMP, COMPANION], { actions: { setQuantity: vi.fn(), drop } });

    const target = commandBox()!.querySelector<HTMLElement>(
      `[${DECK_GROUP_ATTR}="${COMMANDER.id}"]`,
    );
    expect(target).not.toBeNull();
    const marked = control(RAMP.id, "Sol Ring")!;

    await cardOnto(marked.closest("li") ?? marked, target!);

    expect(drop).toHaveBeenCalledWith([
      {
        write: "move",
        finish: null,
        cardId: "c-Sol Ring",
        from: RAMP.id,
        to: COMMANDER.id,
      },
    ]);
  });

  /**
   * **A switched-off command zone is not a command zone**, and it rails like anything else the
   * reader has turned off.
   *
   * The pin is an argument about a pile the rest of the deck is read *against*; a pile that counts
   * toward nothing — not size, not copy limits, not legality, and no claim from the allocator — is
   * not that. So the head of the desk is exactly the wrong place for it, and both halves are
   * asserted: no box at all, and the pile in the rail with its heading intact. It is still that
   * pile, still a drop target, still one switch away from coming back.
   */
  it("rails a commander pile the reader switched off rather than pinning it to the head", () => {
    render(
      <StackView
        tracksCollection
        groups={buildGroups(
          [
            card({ name: "Serah Farron", categoryKind: "commander", categoryActive: false }),
            card({ name: "Sol Ring" }),
          ],
          [{ ...COMMANDER, isActive: false }, RAMP],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    expect(commandBox()).toBeNull();
    expect(headingsIn(rail()!)).toEqual(["Commander"]);
    expect(stacks().map((s) => headingsIn(s))).toEqual([["Ramp"]]);
  });
});

/**
 * **The pile's own chrome, now that the line around it is gone.**
 *
 * A column of stacked card faces is already a shape — every card draws its own edge — and a
 * hairline box around every pile laid a second grid over the first, fifteen rectangles a reader
 * has to look past to see the cards. It is `border-transparent` now rather than absent, and the
 * difference matters twice: the box still reserves its 2px, so `stackColumnWidth`'s sum above is
 * untouched, and the drop ring still has an edge to replace.
 *
 * What is worth pinning is that taking the line off did not take the **signal** off with it. A
 * switched-off pile used to say so with a dashed outline; it says so with a wash and with dimmed
 * cards instead, and those are two assertions rather than one because they are drawn by two
 * different elements.
 *
 * The pile is found by `role="region"` and its accessible name — the `<section>` is
 * `aria-labelledby` its own heading — which is how `DeckEditor.test.tsx` and the stories address
 * a group, and the only handle that does not guess at the markup's shape.
 */
describe("StackView group chrome", () => {
  /** Whole class names, never a substring: `border-transparent` contains `border`, and a
   *  `toContain` on the string would answer yes to a box that had lost its width class. */
  const classesOf = (el: Element) => el.className.split(" ");
  const pile = (name: string) => screen.getByRole("region", { name });
  const draw = () => render(<StackView tracksCollection groups={GROUPS} marketplace={TCG} />);

  /**
   * The resting pile, which is the one a reader sees fifteen of.
   *
   * `border` itself is asserted **present**, which looks like ceremony and is not: the hairline is
   * still 2px of the column's box and {@link stackColumnWidth} adds it. Drop the width class along
   * with the colour and the section's content box grows by two — the cards stretch to fill it, two
   * pixels wider than the height their own aspect ratio was computed from, at every zoom, with
   * nothing red.
   */
  it("draws no line and no wash around a resting pile", () => {
    draw();

    const ramp = classesOf(pile("Ramp"));
    expect(ramp).toContain("border");
    expect(ramp).toContain("border-transparent");
    expect(ramp).not.toContain("border-border");
    expect(ramp).not.toContain("bg-surface/60");
  });

  /**
   * The dashed outline was one of four things saying "this counts toward nothing" — the others
   * being the switched-off mark, the dimmed heading and the wash — and it is the one that went with
   * the border. The wash carries what is left, which is why it is heavier than the `bg-surface/40`
   * it succeeds: a wash competing with a dashed line can afford to be faint, a wash standing in
   * for one cannot.
   */
  it("still says a switched-off pile is switched off, without the dashes", () => {
    draw();

    const maybe = classesOf(pile("Maybeboard"));
    expect(maybe).toContain("border-transparent");
    expect(maybe).not.toContain("border-dashed");
    expect(maybe).toContain("bg-surface/60");
  });

  /**
   * **A card image is opaque**, so the section's wash paints entirely *behind* the stack and a
   * reader looking down a column of card faces sees none of it. Dimming the list is what reaches
   * them — and it is the one signal that survives the heading leaving the top of the desk, since
   * the chip and the dimmed name go up there with it.
   *
   * Asserted as a pair — dimmed here, not dimmed there — because `opacity-60` on every stack
   * would be no signal at all, only a quieter view.
   */
  it("dims the cards of a switched-off pile, and no others", () => {
    draw();

    expect(classesOf(screen.getByRole("list", { name: "Maybeboard" }))).toContain("opacity-60");
    expect(classesOf(screen.getByRole("list", { name: "Ramp" }))).not.toContain("opacity-60");
  });
});

/**
 * **The grid says a switched-off pile is switched off the same two ways the stacks do** — added
 * 2026-09-08 with the ordering change above, and the ordering is what made the absence cost
 * something.
 *
 * This view drew `GroupHeader`'s dimmed name and switched-off mark and nothing else, which was
 * survivable while a switched-off pile sat wherever the reader's `sortOrder` put it among the
 * deck's own columns — a heading is right there above the tiles it names. `GridView` calls
 * `splitRail` now and puts every railed pile **last**, so a nineteen-card Maybeboard is the whole
 * bottom of the wall; undimmed, the deck reads as carrying on past its own end, and the one thing
 * saying otherwise has scrolled off the top.
 *
 * It is the *same two classes* the block above pins rather than a second vocabulary, because
 * "these cards are not in the deck" is one statement and a reader who has learnt it on the stacks
 * must not have to learn it again on the wall. The two are asserted separately for the stacks'
 * own reason: they are drawn by two different elements, and a card image is opaque, so the
 * section's wash paints behind the tiles and only the list's `opacity` reaches the cards.
 */
describe("GridView group chrome", () => {
  /** Whole class names, never a substring — the block above has why. */
  const classesOf = (el: Element) => el.className.split(" ");
  const draw = () => render(<GridView tracksCollection groups={GROUPS} marketplace={TCG} />);

  it("washes a switched-off pile and leaves a resting one alone", () => {
    draw();

    expect(classesOf(screen.getByRole("region", { name: "Maybeboard" }))).toContain(
      "bg-surface/60",
    );
    expect(classesOf(screen.getByRole("region", { name: "Ramp" }))).not.toContain("bg-surface/60");
  });

  /** Asserted as a pair — dimmed here, not dimmed there — because `opacity-60` on every wall
   *  would be no signal at all, only a quieter view. */
  it("dims the tiles of a switched-off pile, and no others", () => {
    draw();

    expect(classesOf(screen.getByRole("list", { name: "Maybeboard" }))).toContain("opacity-60");
    expect(classesOf(screen.getByRole("list", { name: "Ramp" }))).not.toContain("opacity-60");
  });
});

/**
 * The two views that lay a deck out in fixed-width boxes, and the one number they disagree about.
 *
 * Everything in the block below is true of both — which half of the scroller a group is drawn in,
 * and how wide its box is — so it is a sweep rather than two copies. **What is no longer true of
 * both is the packing**: `TextView` still fills a column to a measured height and opens the next
 * one, while `StackView` draws one box per pile and lets them wrap. Nothing here asks about that,
 * which is why the sweep survived the change whole.
 *
 * The width is the fixture's own field precisely because it is the difference: `StackView`'s box
 * is the card plus its chrome and therefore moves with the reader's zoom, `TextView`'s is a fixed
 * 300px line of text and does not. A view that took the other one's number would pass a sweep that
 * only asked "is there a width".
 */
const COLUMN_VIEWS = [
  {
    name: "StackView",
    render: (props: ViewProps) => <StackView tracksCollection {...props} />,
    /** The id `StackGroup` gives its heading, which is what the section is `aria-labelledby` —
     *  the same handle `StackView flow` reads its layout off. */
    heading: "group-",
    width: `${stackColumnWidth(DEFAULT_ZOOM)}px`,
    zoomedWidth: `${stackColumnWidth(2)}px`,
    /**
     * How many boxes carrying {@link COMMAND_ATTR} this view draws for a deck with a command
     * zone in it — **one here and none in `TextView`**, and the difference is the whole of what
     * the two layouts disagree about. A masonry deals two short piles at the head of a grid into
     * two columns side by side, so the pair needs one item of its own; a greedy in-order pack
     * already *is* a stack, so the command run at the head of the packed list opens the first
     * column and the companion is the next thing under it. A `TextView` that grew a box would be
     * a third layout nobody asked for.
     */
    commandBoxes: 1,
  },
  {
    name: "TextView",
    render: (props: ViewProps) => <TextView tracksCollection {...props} />,
    /** This view's packed columns carry no attribute of their own — a column here is a box and
     *  nothing else — so its groups are found by the id in `TextGroup`'s `aria-labelledby`. */
    heading: "text-group-",
    /** `COLUMN_WIDTH`, written out because `TextView` does not export it. The two values being
     *  the same string *is* the claim: a decklist line is 300px whatever size the reader is
     *  drawing card faces at. */
    width: "18.75rem",
    zoomedWidth: "18.75rem",
    commandBoxes: 0,
  },
] as const;

/**
 * **The piles played beside the deck are pinned to the right, and the columns beside them come
 * down rather than running off the edge.**
 *
 * Both views packed every group into a row of fixed-width columns that grew sideways, so a
 * fifteen-category deck was an X scrollbar across the whole desk — the one thing `DeckEditor`'s
 * 1024px floor exists to prevent, arriving by a route that floor never measured. And the
 * Sideboard and the Maybeboard, being categories like any other to a greedy in-order pack, landed
 * wherever the pack dropped them: usually the far end of that run, i.e. off screen.
 *
 * **Two piles in one rail, not two rails.** They share a single box and stack down it in the
 * reader's own `sortOrder`, so the desk still spends exactly one column's width on everything
 * played beside the deck — which is the trade `frontend-design.md` measured, and doubling it
 * would have taken the last flowing column at the app's own 1280px window.
 *
 * Every claim below is about which of the scroller's two boxes a group is in, and how wide that
 * box is. **jsdom lays nothing out**, so none of it can watch a column actually wrap — what a
 * test can see is the inputs CSS applies the rule to, which is what these read.
 */
describe.each(COLUMN_VIEWS)(
  // `$name rail`, not `$name's`: vitest quotes an interpolated string, so the possessive would
  // print as `'StackView''s`. Same shape as `$name editing` above.
  "$name rail",
  ({ render: renderView, heading, width, zoomedWidth, commandBoxes }) => {
    /** The desk's zoom is remembered for the session and this store outlives a test — the
     *  reason `StackView flow` resets it, and the same reason here. */
    afterEach(resetZoom);

    /** `GROUPS`' deck with a Sideboard in the middle of the reader's own order, and the
     *  Maybeboard after it — the two piles the rail takes, arriving from opposite ends of the
     *  run the rail replaces. */
    const withRail = buildGroups(
      [...CARDS, card({ name: "Rest in Peace", categoryKind: "side" })],
      [COMMANDER, RAMP, SIDE, MAYBE],
      "category",
      "alphabetical",
    );

    const rail = () => document.querySelector<HTMLElement>(`[${RAIL_ATTR}]`);
    /**
     * The box the deck's own piles flow in — read as the rail's own **previous** sibling rather
     * than by position in the tree, because the order of the two is load-bearing. Document order
     * is the whole of what puts the rail after the deck now that no margin does: a rail drawn
     * first would sit at the left with the entire deck flowing after it, and every other
     * assertion here would still pass.
     */
    const flow = () => rail()!.previousElementSibling as HTMLElement;
    const headingsIn = (root: Element) =>
      [...root.querySelectorAll(`[id^="${heading}"]`)].map((n) => n.textContent);

    const draw = (groups: readonly CardGroup[] = withRail, over: Partial<ViewProps> = {}) =>
      render(renderView({ groups, marketplace: TCG, ...over }));

    /**
     * **A `side` group and a `maybe` group are never in the flowing half.** Read as two lists —
     * what is in the flow, and what is in the rail — because either half alone is satisfied by a
     * broken layout: "the Sideboard is in the rail" passes against a view that draws the pile
     * twice, and "the Sideboard is on screen" passed against the packed layout this replaces,
     * which is how the bug survived.
     *
     * Both lists are asserted **in order**. For the flow that is `packColumns`' whole contract:
     * lifting two groups out must close the gaps up rather than reshuffle what is left. For the
     * rail it is the claim that nothing sorted it — Sideboard (`sortOrder` 2) above Maybeboard
     * (4) is the reader's own arrangement arriving intact, and a `splitRail` that ordered by kind
     * would answer this same pair while silently overruling a reader who had swapped them.
     */
    it("lifts the side and maybe groups out of the pack and into the rail", () => {
      draw();

      expect(headingsIn(flow())).toEqual(["Commander", "Ramp"]);
      expect(headingsIn(rail()!)).toEqual(["Sideboard", "Maybeboard"]);
    });

    /**
     * **And at the other end of the same list: the command zones head the flowing half, in both
     * views** (added 2026-08-20). That all three groupings agree is `StackView command zone`'s
     * sweep; what is swept here is the pair of layouts.
     *
     * The deck is grouped by **mana value** here on purpose. Under `category` the commander
     * already heads the list by its own `sortOrder`, so a view that had done nothing at all would
     * answer this; under a derived grouping the two zones are not buckets and could only be at the
     * head by being pinned there, and `Mana value 1` is the run they have to be in front of. The
     * Maybeboard is in the fixture because {@link flow} is read as the rail's previous sibling —
     * a deck with no rail has no handle to read the flowing half by.
     *
     * **The box count is the one thing the two views disagree about**, and it is asserted from the
     * fixture rather than by naming a view — see {@link COLUMN_VIEWS}' own `commandBoxes`. What
     * they agree about is the order, which is what a reader sees, and it is the same list either
     * way: a masonry item holding two piles and a packed column opening with two piles read
     * identically in the DOM.
     */
    it("heads the flowing half with the command zones, commander first", () => {
      draw(
        buildGroups(
          COMMAND_DECK,
          [COMMANDER, RAMP, COMPANION, MAYBE],
          "manaValue",
          "alphabetical",
        ),
      );

      expect(headingsIn(flow())).toEqual(["Commander", "Companion", "Mana value 1"]);
      expect(headingsIn(rail()!)).toEqual(["Maybeboard"]);
      expect(document.querySelectorAll(`[${COMMAND_ATTR}]`)).toHaveLength(commandBoxes);
    });

    /**
     * The rail is drawn for an **empty** Sideboard too: an empty pile is where the next
     * sideboard card goes, and a rail that appeared with the first one would shove the entire
     * layout sideways under the hand that dropped it — mid-drag, which is the one moment the
     * reader cannot afford it.
     *
     * `within` rather than `screen`: every empty group in the deck says the same sentence, so a
     * bare `getByText` would find Ramp's and pass with no rail drawn at all.
     */
    it("draws the rail for an empty sideboard, and says where the next card goes", () => {
      draw(buildGroups([], [RAMP, SIDE], "category", "alphabetical"));

      expect(headingsIn(rail()!)).toEqual(["Sideboard"]);
      expect(within(rail()!).getByText("Nothing here yet.")).toBeInTheDocument();
    });

    /**
     * **The Maybeboard reaches the rail on its own, with no Sideboard beside it.**
     *
     * Worth its own case because the rail was the Sideboard's for its whole life, and the two
     * shapes a regression would take both pass everything above: a `splitRail` that still keyed on
     * `side` and merely *drew* the maybe groups after it would answer the pair fixture correctly
     * and answer nothing at all here, and so would one that railed `maybe` only in the presence of
     * a `side` group.
     *
     * The pile is a real one rather than an empty heading — the switch is off, so the group is
     * `isActive: false`, which is the state a reader will actually see. That it is dimmed is the
     * group's business and not the rail's; what is asserted here is that the rail exists, holds
     * it, and is the only place it is drawn.
     */
    it("draws the rail for a Maybeboard with no sideboard in the deck", () => {
      draw(
        buildGroups(
          [card({ name: "Sol Ring" }), card({ name: "Avacyn", categoryKind: "maybe" })],
          [RAMP, MAYBE],
          "category",
          "alphabetical",
        ),
      );

      expect(headingsIn(rail()!)).toEqual(["Maybeboard"]);
      expect(headingsIn(flow())).toEqual(["Ramp"]);
    });

    /**
     * **A pile the reader switched off is drawn in the rail, under the Sideboard and the
     * Maybeboard** — the change of 2026-08-17, in both views.
     *
     * `is_active = 0` is the whole of what `maybe` ever meant: the pile counts toward nothing —
     * not size, not copies, not legality — so it is not part of the deck being laid out, and a
     * column of the desk spent on it was a column spent on cards the reader had already said were
     * out. The unit half of this is `columns.test.ts`; what only a render can say is that the pile
     * arrives in the rail's own box, with its heading and its cards, rather than being dropped
     * somewhere between the two.
     *
     * **The order is the assertion that can fail.** `Draw` is `sortOrder` 3, ahead of the
     * Maybeboard's 4, and it comes out **last** — so `splitRail` really does test the kind before
     * the switch, and the rail's head stays the two beside-the-deck piles whatever their own
     * switches say. That matters in the ordinary case rather than a corner: the Maybeboard is
     * seeded off, so a switch-first split would sink the rail's fixed head under whatever the
     * reader turned off most recently. Swap those two tests and this is the only thing in the suite
     * that goes red — every other assertion here answers the same set of headings either way.
     *
     * The card is asserted present as well: "Draw is not in the flow" is equally true of a view
     * that dropped the pile on the floor, and seeing what is in a pile is the whole affordance for
     * deciding to switch it back on.
     */
    it("rails a pile the reader switched off, under the two played beside the deck", () => {
      const off = { ...DRAW, isActive: false };
      draw(
        buildGroups(
          [
            card({ name: "Sol Ring" }),
            card({
              name: "Rhystic Study",
              categoryId: off.id,
              categoryName: off.name,
              categoryActive: false,
            }),
            card({ name: "Rest in Peace", categoryKind: "side" }),
          ],
          [RAMP, SIDE, off, MAYBE],
          "category",
          "alphabetical",
        ),
      );

      expect(headingsIn(flow())).toEqual(["Ramp"]);
      expect(headingsIn(rail()!)).toEqual(["Sideboard", "Maybeboard", "Draw"]);
      expect(within(rail()!).getByText(/Rhystic Study/)).toBeInTheDocument();
    });

    /**
     * **Switching it back on returns it to the flow, in its own place in it.**
     *
     * The second half of what the change is for, and the half with nothing behind it: the split is
     * derived per render, so there is no state to restore and no journey to reverse. Asserted
     * anyway, because "it comes back" is the promise — and a later edit that cached the rail's
     * contents, to save re-splitting on every render, would break exactly this and nothing else.
     *
     * **`Draw` returns _between_ Ramp and Removal rather than at either end**, which is the part a
     * cache or a `useState` would get wrong even while it got the membership right. `sortOrder` is
     * the reader's own arrangement, and the flow is in it.
     */
    it("returns a switched-off pile to the flow when it is switched back on", () => {
      const REMOVAL = category({ id: 7, name: "Removal", kind: "main", sortOrder: 5 });
      const desk = (isActive: boolean) =>
        buildGroups(
          [card({ name: "Sol Ring" }), card({ name: "Rest in Peace", categoryKind: "side" })],
          [RAMP, SIDE, { ...DRAW, isActive }, MAYBE, REMOVAL],
          "category",
          "alphabetical",
        );

      draw(desk(false));
      expect(headingsIn(flow())).toEqual(["Ramp", "Removal"]);
      expect(headingsIn(rail()!)).toEqual(["Sideboard", "Maybeboard", "Draw"]);
      cleanup();

      draw(desk(true));
      expect(headingsIn(flow())).toEqual(["Ramp", "Draw", "Removal"]);
      expect(headingsIn(rail()!)).toEqual(["Sideboard", "Maybeboard"]);
    });

    /**
     * **The rail is exactly one column wide, inline, in both halves of the `flex` shorthand.**
     *
     * Asserted first against the first box beside it — one number read twice out of the DOM, which
     * no later edit can let drift apart. That box is `TextView`'s packed column and `StackView`'s
     * first pile, which is exactly the point: whatever the flowing half is made of, the rail is
     * one of them wide. Then against the view's own value, without which two empty strings would
     * agree and pass.
     *
     * Drawn at 2× because that is where the two views part company: `StackView`'s rail has to
     * follow the zoom the cards inside it took, and `TextView`'s has to ignore it. The failure
     * either way is silent — a width built by interpolating a Tailwind class emits no CSS rule
     * at all, so the rail keeps its markup and lays itself out at whatever its contents come to.
     *
     * **Only the width is read across the two boxes**, and the *rail's* basis is then read against
     * the view's own number rather than against the flowing box's. It used to be read against both
     * — one number out of the DOM twice — which stopped being possible on 2026-08-15, when
     * `StackView`'s flow became a grid: its piles are placed by a row span and carry no `flex`
     * basis at all, while `TextView`'s packed columns still carry one. The rail is a flex child of
     * the root in both views and keeps its own basis, which is what the last line still pins.
     */
    it("makes the rail one column wide, in both halves of the shorthand", () => {
      setDeckZoom(2);
      draw();

      const column = flow().firstElementChild as HTMLElement;
      expect(rail()!.style.width).toBe(column.style.width);
      expect(rail()!.style.width).toBe(zoomedWidth);
      expect(rail()!.style.flex).toBe(`0 0 ${zoomedWidth}`);
    });

    /**
     * **The flowing area's `minWidth` is the whole of how the rail gets out of the way**, and it
     * is the only part of the wrap a test can see.
     *
     * Too narrow to hold a column and the rail side by side, the outer box's own `flex-wrap`
     * drops the rail onto the next line — but only because the flow refuses to shrink past one
     * column. Without it the flow squeezes, the rail stays on the line, and the desk scrolls
     * sideways again: the exact bug this change removes, reappearing with every element still
     * where the markup says it is.
     */
    it("gives the flowing area a column's minWidth, so the rail wraps instead of scrolling", () => {
      draw();
      expect(flow().style.minWidth).toBe(width);
    });

    /**
     * **And nothing at the other end: the rail is held at the right edge by a margin, and the
     * flowing box is capped by nothing** (changed 2026-08-18, both views).
     *
     * A `maxWidth` off `flowMaxWidth` lived on that box for a day. It capped the flow at whole
     * columns so that the desk's leftover — up to very nearly one column, and a different number
     * at every zoom stop — was freed for the line's own `justify-content` to leave *after* the
     * rail, which brought the rail to rest one gutter from the deck's last column and took it off
     * the right edge. The reader's call is the right edge, so the cap is gone and the leftover is
     * dead desk inside the flowing box, between the deck and the rail.
     *
     * **Both halves are asserted, because either one alone passes against the wrong layout.** A
     * capped box with a margin puts the rail right *and* the leftover after the deck; an uncapped
     * box with no margin puts the rail right in every case but the wrapped line. Which of the two
     * is on screen is jsdom-invisible either way — it lays nothing out — so this reads the
     * declarations and the pixels are the live pass's.
     */
    it("pins the rail right with a margin and leaves the flowing area uncapped", () => {
      draw();

      expect(flow().style.maxWidth).toBe("");
      expect(rail()!.className.split(" ")).toContain("ml-auto");
    });

    /**
     * No `side` and no `maybe` group, no rail. A rail drawn unconditionally would hold a column's
     * width of empty space at the right edge of every deck that has neither, which reads as a
     * layout that has simply been given too much room rather than as a bug.
     *
     * **The fixture is this test's own, and it had to become one.** It used to be `GROUPS` —
     * Commander, Ramp and the Maybeboard — which was a deck with no rail in it right up until the
     * Maybeboard joined the rail, at which point the file's one assertion that the split can
     * answer *nothing* would have started asserting the opposite. It is a deck of a command zone
     * and a pile of the reader's own now, which is what "neither" means and what it will go on
     * meaning.
     *
     * **It is also what protects every column count in this file.** The `StackView columns` block
     * packs decks of ordinary categories, and each of those counts would quietly move the day the
     * split fired on something wider than it should — `isPredefined`, say, or a name a reader typed
     * — failing as arithmetic inside `packColumns`, a long way from the change that caused it. This
     * says the real thing once, so that failure has somewhere to point.
     *
     * **Every category here is switched on, and that is now part of the fixture rather than an
     * accident of it** (2026-08-17). The switch is the split's second test, so a deck with a pile
     * turned off has a rail; "nothing played beside it" means every pile counts and none of the
     * three kinds present is `side` or `maybe`.
     *
     * **The two command zones are the fixture's other half, and what they say changed on
     * 2026-08-20 without changing this assertion.** `splitRail` used to leave them in the flow, on
     * the argument that a commander and a companion are one card each and railing either would
     * spend a whole column's width on a pile read at a glance; it now answers them as a run of
     * their own, pinned to the head of the desk. Neither answer is the rail, which is why the
     * case survived the change whole — and it is still worth their being here, because the *third*
     * answer is the one this would catch: a split that pinned by kind and forgot the switch would
     * put a switched-off command zone at the head of the desk, which `StackView command zone`
     * asserts from the other side.
     */
    it("draws no rail when nothing in the deck is played beside it", () => {
      draw(
        buildGroups(
          [
            card({ name: "Sol Ring" }),
            card({ name: "Serah Farron", categoryKind: "commander" }),
            card({ name: "Lurrus", categoryKind: "companion" }),
          ],
          [COMMANDER, RAMP, COMPANION],
          "category",
          "alphabetical",
        ),
      );
      expect(rail()).toBeNull();
    });

    /**
     * **A group in the rail is the same group, so a card can still be dropped into it.** The
     * rail is a second place these views draw a pile, and a second, lighter definition of one
     * would take the drop target with it: the card would follow the pointer, the pile would
     * light up nothing, and letting go would do nothing at all.
     *
     * **Both piles in the rail, and the Maybeboard is the one that would break quietly.** It is
     * seeded switched off, so it is also the group whose drop target a view would be most tempted
     * to skip — and a Maybeboard that cannot be dragged into is a pile a reader can put nothing in
     * except through the "Move…" select, which is exactly the affordance the rail was meant to
     * restore. That it is inactive changes nothing here: `useCategoryDrop` reads a `categoryId`
     * and the switch is about counting, not about placing.
     *
     * Driven as the real gesture rather than by finding `DECK_GROUP_ATTR`, because the attribute
     * is the half that survives forgetting to call the hook — `deckGroupProps` writes it,
     * `useCategoryDrop` is what makes it a place, and only the drop tells the two apart.
     */
    it.each([
      { name: "sideboard", id: SIDE.id },
      { name: "Maybeboard", id: MAYBE.id },
    ])("takes a dropped card into the $name in the rail", async ({ id }) => {
      const drop = vi.fn();
      draw(withRail, { actions: { setQuantity: vi.fn(), drop } });

      const target = rail()!.querySelector<HTMLElement>(`[${DECK_GROUP_ATTR}="${id}"]`);
      expect(target).not.toBeNull();
      const marked = document.querySelector<HTMLElement>(
        `[${DECK_CARD_ATTR}="${deckCardSlot(RAMP.id, "c-Sol Ring", null)}"]`,
      )!;

      await cardOnto(marked.closest("li") ?? marked, target!);

      expect(drop).toHaveBeenCalledWith([
        {
          write: "move",
          finish: null,
          cardId: "c-Sol Ring",
          from: RAMP.id,
          to: id,
        },
      ]);
    });
  },
);

/**
 * **The wall's own geometry under the reader's zoom.**
 *
 * The tile used to be a fixed-width Tailwind literal, which is the one shape a zoom cannot take:
 * the scanner reads source text for whole class names, so a width assembled at runtime emits no
 * CSS rule at all — the tile keeps its markup, loses its width and collapses onto its contents,
 * and nothing in a suite that counts elements notices. Everything that moves is an inline style
 * now, and that is what these read.
 *
 * The card scales in both directions; the chrome around it grows and never shrinks. Type has a
 * floor — 9px is already the smallest thing this app writes — and so does the gutter, which is
 * what stops a wall of cards reading as a single sheet at half size.
 */
describe("GridView tiles", () => {
  afterEach(resetZoom);

  const wall = () => screen.getByRole("list", { name: "Ramp" });
  const tile = () => within(wall()).getAllByRole("listitem")[0];
  /**
   * The tile's chin, found by what only it says — the printing, which is a fact about the object
   * rather than a mark over the art. `CardStack.test.tsx` addresses the stack's foot the same way.
   *
   * **It used to be `button.lastElementChild`, and that spelling had to go with the structure**:
   * the chin is a sibling of the button now, not its last child, so a helper reaching through the
   * button would find the card's face and report its classes as the foot's.
   */
  const foot = () => within(tile()).getByText("LEA · 161").parentElement as HTMLElement;
  /**
   * The controls' wrapper, found by `data-no-drag` — the mark it carries so that a press on a
   * stepper is a press and not the start of a card drag, and the one handle on it that is about
   * what it *is* rather than where it happens to sit.
   *
   * **It used to be `tile().lastElementChild`, and that spelling could not survive the wrapper
   * going away.** The controls hung inside a positioned `<span>` of this view's own while the bar
   * sat on the chin's top edge; there is no such box now — `DeckCardControls` is the tile's last
   * child directly, and it renders `null` when the host offers no `setQuantity`, so the old
   * spelling would quietly return the chin and report its classes as the controls'.
   */
  const controls = () => tile().querySelector("[data-no-drag]") as HTMLElement;

  /** A wall of one card. `actions` only where a case is about a control — `DeckCardControls`
   *  renders nothing at all without a `setQuantity`, so a case that does not need the column
   *  should not have one in its tree. */
  const draw = (zoom: number, actions?: DeckCardActions) => {
    setGridZoom(zoom);
    render(
      <GridView
        tracksCollection
        groups={buildGroups([card({ name: "Sol Ring" })], [RAMP], "category", "alphabetical")}
        marketplace={TCG}
        actions={actions}
      />,
    );
  };

  it("draws a 150px tile at 1× and a scaled one at every other stop", () => {
    for (const zoom of ZOOM_STEPS) {
      draw(zoom);
      expect(tile().style.width).toBe(`${scaled(150, zoom)}px`);
      // The size is inline, never a class — see this block's own note. Read as whole class
      // names rather than as a substring, which `overflow-hidden` would otherwise answer.
      expect(
        tile()
          .className.split(" ")
          .filter((c) => c.startsWith("w-")),
      ).toEqual([]);
      cleanup();
    }

    draw(DEFAULT_ZOOM);
    expect(tile().style.width).toBe("150px");
  });

  /**
   * The tile publishes the reader's zoom as the two custom properties every mark drawn on it sizes
   * itself against — the copy count, the label dot, the rule break, the gem in the foot and the
   * stepper laid over it. It is a variable rather than a prop because three of those five are also
   * drawn in this view's table and text siblings, where nothing zooms and the `, 1` fallback is the
   * answer. See `MARK_SCALE_VAR` in `lib/cardZoom.ts`.
   *
   * **jsdom resolves no `calc()`**, so this pins the publishing and not the result: a mark whose
   * class was mistyped reads identically here, and a mistyped Tailwind arbitrary value emits no
   * rule at all. The sizes are a live pass's to answer.
   */
  it("publishes the deck's card scale to the marks on the tile", () => {
    draw(2);
    expect(tile().style.getPropertyValue("--mark-scale")).toBe(String(300 / 210));
    expect(tile().style.getPropertyValue("--control-scale")).toBe(
      String((300 / 210) * CONTROL_SHRINK),
    );
    cleanup();

    draw(0.5);
    expect(tile().style.getPropertyValue("--mark-scale")).toBe(String(75 / 210));
  });

  /**
   * **The scale is the tile's width against the stacked card's, never the wall's zoom** (issue
   * #567). Every mark on the face is written for a 210px card at 1×, and a stacked card's width is
   * that card times the zoom — so the stack publishes the zoom and is right. The tile is 150px at
   * 1× and published the zoom too, which drew a 210px card's quantity tag, plan tick, chin and
   * stepper column on a card 1.4× smaller: the reader's report was badges and quantity buttons
   * "way too big" beside the same deck in Stacks.
   *
   * Swept across the whole ladder, and asserted the way the reader compared them: **a tile and a
   * stacked card of the same width publish the same scale**. At 1× that is 0.71, which is the
   * number the old code had as `1`.
   */
  it("scales its marks to its width, as a stacked card that wide would", () => {
    for (const zoom of ZOOM_STEPS) {
      draw(zoom);
      const width = scaled(150, zoom);
      expect(tile().style.getPropertyValue("--mark-scale")).toBe(String(deckCardScale(width)));
      expect(deckCardScale(stackCardWidth(zoom))).toBeCloseTo(zoom, 2);
      cleanup();
    }

    draw(DEFAULT_ZOOM);
    expect(Number(tile().style.getPropertyValue("--mark-scale"))).toBeCloseTo(0.714, 3);
  });

  /**
   * The foot moves with the card in **both** directions and the gutter still holds at its own size
   * going down — and the controls take **no number from either**, which is the half of this case
   * that reverses.
   *
   * It used to read that the controls sit *on* the foot at either end, and the argument was that
   * the bar's offset had been a fixed utility for as long as the foot was a fixed height, so the
   * two would have parted company at exactly the zoom nobody looks at. That is a claim about a bar
   * this view no longer draws: the controls were a full-width row inside a wrapper at
   * `bottom: chinHeight(zoom)`, and they are the stacked card's column now — `DeckCardControls
   * layout="card-column"` at `absolute top-9 right-1.5`, character for character what `CardStack`
   * passes. **Measured from the card's top, so there is nothing left to keep in step with.**
   * `top-9` clears the 27px title bar the crowned quantity tag and the plan's tick stand in — two
   * marks since 2026-09-08, the game changer having folded into the first of them rather than
   * standing in that strip as a third — and the column runs down the card's right margin from
   * there; a fixed utility is the right answer
   * for it rather than a drift waiting for a zoom step. So what is asserted is the class and the
   * **absence** of a computed offset, at both ends of the ladder — the computed one going away is
   * the change, and an offset creeping back would be a second answer to a question the shared
   * face already settles.
   *
   * **The numbers are `CHIN_HEIGHT`'s since this view's foot became `components/CardChin`** — 28
   * at 1×, so 56 and 14 at the two ends — where they were a 20px strip this file held on its own.
   * The **type** is no longer a number here at all: the chin sizes it off `--mark-scale`, in a
   * class rather than an inline style, so the assertion that used to read a `fontSize` reads its
   * *absence* plus the expression that replaced it. jsdom resolves no `calc()`, so that pins the
   * derivation and not the pixels — which is the same carve-out the `--mark-scale` case above
   * states, and the reason Task 14's live pass exists.
   */
  it("moves the foot with the tiles both ways, and floors only the gutter", () => {
    // `setQuantity` is what makes `DeckCardControls` render at all, so the column is only in the
    // tree because this case asked for it — see `draw`.
    draw(2, { setQuantity: vi.fn() });
    expect(wall().style.gap).toBe("20px");
    // The chin at the *card's* scale — a 300px tile's foot is a 300px stacked card's, 28 × 300/210
    // — and not at the wall's 2×, which drew a 420px card's 56px foot under it (issue #567).
    expect(foot().style.height).toBe(`${chinHeight(300 / 210)}px`);
    expect(foot().style.height).toBe("40px");
    expect(foot().style.fontSize).toBe("");
    // `classList.contains`, never `className.toContain` — see this describe's seam case for the
    // substring trap that spelling walks into, and there is no reason to keep two spellings of
    // one idea in one file.
    expect(foot().classList.contains("text-[calc(0.625rem*var(--mark-scale,1))]")).toBe(true);
    // The stack's column, and nothing computed. `flex-col` is `layout="card-column"`'s own
    // arrangement — the prop is invisible to the DOM, and this is the class that tells a column
    // standing in a card's margin from the wrapping row a table cell gets.
    expect(controls().classList.contains("flex-col")).toBe(true);
    for (const placement of ["absolute", "top-9", "right-1.5"]) {
      expect(controls().classList.contains(placement)).toBe(true);
    }
    expect(controls().style.bottom).toBe("");
    cleanup();

    // Half size: the card halves and **the foot halves with it**, because everything standing in
    // that foot — the gem, the price, the stepper over it — is drawn to `--mark-scale` now. It
    // used to hold at 20px and 9px, on the argument that a 4px caption is not type; that argument
    // was about chrome the zoom could not reach.
    //
    // The gutter is the one thing here that still floors, and the difference is what it measures:
    // it is the space *between* two cards rather than anything drawn *on* one, so there is nothing
    // for it to stay in step with, and 5px of gap is a wall that reads as a single sheet.
    draw(0.5, { setQuantity: vi.fn() });
    expect(tile().style.width).toBe("75px");
    expect(wall().style.gap).toBe("10px");
    expect(foot().style.height).toBe(`${chinHeight(75 / 210)}px`);
    expect(foot().style.height).toBe("10px");
    // The type is asserted at **both** ends rather than at the top one only. The class is the
    // same string at every stop — it is `--mark-scale` that moves, and jsdom resolves no
    // `calc()` — so this end adds no information about the *size*. What it adds is the thing
    // this case is named for: the foot's type is carried the same way going down as going up,
    // and the 20px/9px floor that used to hold here is gone from both halves rather than from
    // the half somebody looked at.
    expect(foot().style.fontSize).toBe("");
    expect(foot().classList.contains("text-[calc(0.625rem*var(--mark-scale,1))]")).toBe(true);
    // The same placement at the other end, which is the whole point of asserting it twice: the
    // card has halved and the chin under it has halved, and the controls have not moved — a
    // reinstated `bottom: chinHeight(zoom)` would read `14px` here and `56px` above.
    expect(controls().classList.contains("flex-col")).toBe(true);
    for (const placement of ["absolute", "top-9", "right-1.5"]) {
      expect(controls().classList.contains(placement)).toBe(true);
    }
    expect(controls().style.bottom).toBe("");
  });

  /**
   * **The tile and the stacked card draw one face, and this is where that is asserted from the
   * grid's side** — `DeckCardFace`, the same component `CardStack` puts inside its own button.
   *
   * It read "the face is `components/CardArt`, the same object the search wall draws" and checked
   * that component's two fingerprints: an `alt` carrying the card's name, and a `data-card-marks`
   * chip. Both are gone, and the change is not a regression against the wall — it is the same
   * argument aimed at the surface a reader actually switches between. `Stacks | Grid` are one
   * toolbar press apart and were two drawings of one deck; the docked search column is a different
   * question on the same screen. So the fingerprints to look for are the **stack's**, and
   * `CardStack.test.tsx` spells all three of them the same way this does.
   *
   * * **The printed frame**, drawn under the picture whether or not one arrives — the name, the
   *   cost as `mana-font` pills and the type line, in the app's own hand. `CardArt` had a smaller
   *   fallback of its own and no frame at all while an `<img>` was on its way.
   * * **The picture is decoration**: `alt=""`, because the button around it already names the
   *   card, and an `alt` repeating that name has a screen reader read every tile twice.
   * * **`QuantityTag`**, which is the label and the copy count folded into one mark on the marks
   *   strip — where this tile drew a `bg-accent` chip with a separate `LabelDot` beside it.
   *
   * **And there is no marks chip on a deck tile at all**, which is the assertion the old overlap
   * case turns into. `FoilOverlay` owns a card's top-right corner everywhere in this app, and this
   * view used to draw its copy count in a full-width strip that ran into it — invisible to jsdom,
   * and invisible to every fixture with no foil card in a deck. That collision is **structurally
   * impossible** now rather than merely avoided: the count is `QuantityTag` at the head of the
   * marks strip, the strip is the only thing in that band, and the face draws
   * `FoilOverlay mark={false}` so the chip is never built. The fixture is still a **foil** card,
   * and it has to be — on a plain card `FoilOverlay` draws nothing whatever `mark` says, so the
   * absence would pass for the wrong reason. What the finish gets instead is a `FinishMark` in the
   * chin, which is checked here so that `mark={false}` reads as the relocation it is rather than
   * as a deleted fact.
   */
  it("draws the stacked card's own face, and no marks chip with it", () => {
    render(
      <GridView
        tracksCollection
        groups={buildGroups(
          [{ ...card({ name: "Sol Ring", quantity: 3 }), finishes: '["foil"]' }],
          [RAMP],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    // The frame under the art: the name, the cost as pills, the type line. The card is known
    // before its bytes are, which is what this frame exists to say.
    expect(within(tile()).getByText("Sol Ring")).toBeInTheDocument();
    expect(tile().querySelectorAll("i.ms-cost")).toHaveLength(1);
    expect(within(tile()).getByText("Instant")).toBeInTheDocument();

    // The picture itself, by tag — `CardStack.test.tsx`'s own spelling, and the only one that
    // still works now that the frame is decoration and has no `alt` to be found by.
    const art = tile().querySelector("img")!;
    expect(art).toHaveAttribute("alt", "");
    // The plain scroller's gate — this view mounts every card in the deck at once, unlike the
    // virtualised wall the same picture is drawn on.
    expect(art).toHaveAttribute("loading", "lazy");

    // The count is `QuantityTag`'s, on the marks strip, and `aria-hidden` like every other mark
    // over the art: `deckCardName` is the only text inside this button anybody hears.
    const count = within(tile()).getByText("3");
    expect(count).toHaveAttribute("aria-hidden", "true");

    // No chip, on a card that really is foil — so the finish is said in the chin instead.
    expect(tile().querySelector("[data-card-marks]")).toBeNull();
    expect(within(tile()).getByRole("img", { name: "Foil" })).toBeInTheDocument();
  });

  /**
   * **The two card-face views draw one mark for the game changer, and the fact rides the quantity
   * tag** — which is the opposite claim to the one this case used to make, and a stronger one.
   *
   * It read *"gives the tile the crown where the stacked card spells it out"* and asserted a
   * **fork**: `GameChangerMark`'s bare crown on the 150px tile, the stamped `Game Changer` ribbon
   * on the 210px stacked card, on the rule *"one fact, three drawings, a difference of room and
   * never of meaning"*. The measurement behind it stands and is worth keeping, because it is what
   * put the fork there for one morning: every mark in the strip is sized off `--mark-scale`, so
   * none of them narrows when the card does, and in the shipped window 2026-09-08 (debug build,
   * 1920×1080, a real Commander deck at `cardZoom` 1.1) a game changer the plan also asks for put
   * a 28px tag, a **130px** ribbon and a 28px tick into a 163px strip on a 165px tile — **11px of
   * overflow** past an `overflow-hidden` face, clipping the plan's tick by nearly half at every
   * stop of the ladder.
   *
   * **What retired the fork is that the crown folded into {@link QuantityTag}**: 11px of crown and
   * a 3px gap printed *before* the number, inside a mark both views already drew, which comes to
   * about 42px — narrower than either arm was. So there is no width left for a prop to decide
   * between, `DeckCardFace`'s required `gameChanger: "banner" | "crown"` is gone with
   * `GameChangerBanner` and `GameChangerBadge`, and the honest successor to the old case is its
   * inverse: **the tile and the stacked card draw the same object, byte for byte.**
   *
   * ## Which query reaches a crown that is `aria-hidden` inside an `aria-hidden` tag
   *
   * Neither `getByRole` nor `getByTitle` can: the whole `CountTag` is `aria-hidden` (so its
   * subtree is out of the accessibility tree), the crown inside it is `aria-hidden` again and has
   * no `role="img"` of its own, and the tag's sentence is a `useTooltip()` binding rather than a
   * `title` attribute — the tooltip sweep took that handle off every mark in this strip. What is
   * left is the glyph's own class, `.lucide-crown`, which is how `GameChangerMark.test.tsx` and
   * `CardArt.test.tsx` already address a crown, and the **tag** itself, found by the number
   * printed on it: `getByText` matches an element's own text nodes, so the count tag is the one
   * element in a card face whose own text is the count.
   *
   * ## Four claims, and none of them passes on its own
   *
   * The crown is **inside** the tag rather than beside it (a sibling in the strip is the
   * arrangement that overflowed); it is **before** the number, which takes `firstChild` and not
   * `firstElementChild` to say, since the count is a text node and an element query steps over
   * it; there is **one** of them on the card (a second gold object
   * in the strip is the thing that was removed); and the two views' tags are **identical markup**,
   * which is the claim a re-introduced fork fails and a bare "both draw a crown" would not. The
   * words stay `deckCardName`'s on both, because everything in this strip is decoration once the
   * button is named.
   *
   * jsdom lays nothing out, so the 11px is still a live claim; this is the structural half of it.
   */
  it("draws one crowned count on both card faces, and spells the fact out on neither", () => {
    const groups = buildGroups(
      [card({ name: "Sol Ring", quantity: 3, gameChanger: true })],
      [RAMP],
      "category",
      "alphabetical",
    );

    const tags: string[] = [];
    for (const element of [
      <GridView key="grid" tracksCollection groups={groups} marketplace={TCG} />,
      <StackView key="stack" tracksCollection groups={groups} marketplace={TCG} />,
    ]) {
      render(element);
      // One card, so one `<li>` in either view — the tile in the grid, the stacked card in the
      // stack. Both put `DeckCardFace` inside their own button.
      const face = screen.getByRole("listitem");

      const tag = within(face).getByText("3");
      // Still `aria-hidden`, crown and all: the tag says three facts to a pointer and none at all
      // to the accessibility tree, which is why the clause below has to be on the button.
      expect(tag).toHaveAttribute("aria-hidden", "true");
      // Inside the tag and **before** the number — and the second line is what makes the second
      // half of that a claim: `firstElementChild` skips text nodes, so it would be satisfied by a
      // crown drawn *after* the count. `firstChild` is the number when it is, so asserting the two
      // are the same node is what pins the order.
      expect(tag.firstElementChild).toHaveClass("lucide-crown");
      expect(tag.firstChild).toBe(tag.firstElementChild);
      // And the only crown on the card — the strip is two marks again, not three.
      expect(face.querySelectorAll(".lucide-crown")).toHaveLength(1);

      // Neither view stamps the ribbon any more…
      expect(within(face).queryByText(/game changer/i)).not.toBeInTheDocument();
      // …and neither reaches for `components/GameChangerMark`, whose crown **names itself** as a
      // `role="img"`. That mark is the search side's now: printed on a tag that already carries a
      // colour meaning the card's *label*, a second gold glyph naming itself would be the one mark
      // in the strip ignoring what it stands on.
      expect(within(face).queryByRole("img", { name: /game changer/i })).not.toBeInTheDocument();
      // The words are the button's on both — the drawing changed, the sentence did not.
      expect(within(face).getByRole("button", { name: /game changer/i })).toBeInTheDocument();

      tags.push(tag.outerHTML);
      cleanup();
    }

    // **One component, one mark.** The two card-face views hand `DeckCardFace` nothing that could
    // make this differ, and that is exactly the property the retired prop broke: a fork reachable
    // from either caller would show up here as two strings, whatever each of them drew.
    expect(tags[0]).toBe(tags[1]);
  });

  /**
   * The grid's foot said a rarity and a price and left out which printing the card is — the one
   * fact a reader comparing two copies of the same card needs. It is the same chin the stacks
   * draw now, so a deck read in one view and then the other says the same things.
   */
  it("names the printing in the tile's chin", () => {
    render(
      <GridView
        tracksCollection
        groups={buildGroups(
          [card({ name: "Sol Ring", setCode: "c21", collectorNumber: "179" })],
          [RAMP],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    expect(screen.getByText(/C21 · 179/)).toBeInTheDocument();
  });

  /**
   * **The card's own border is the chin's bottom edge, and the chin draws none of its own** —
   * `seam="card"`, where this view passed `"art"`.
   *
   * The old case asserted the opposite and was right about the tile it was written for: the face
   * was `components/CardArt`, whose edge stops where the chin begins rather than enclosing it, so
   * the chin had to supply all three of its own for the two to read as one outline. The premise is
   * gone rather than overruled — the tile is `rounded-lg border` around a `DeckCardFace` inset at
   * `FACE_RADIUS`, which is the stacked card exactly, so this is a bordered card now and
   * `CardChin`'s `seam` doc says what that costs: **no `border-b`**, because the card's border
   * already is the bottom edge and a second one sits 1px *above* it — a card with a 2px foot under
   * a 1px everything-else. What replaces it is the other half of the same join: `-mx-px`, which
   * rides the bar's side edges onto the card's own so the two are one line rather than two, and
   * `rounded-b-[7px]` — **which is the bar's own corner and no longer the face's**: `FACE_RADIUS`
   * went to 9px on 2026-09-10 and this one was measured against it and left at 7, because the
   * chin's box is the *border* box across and the padding box down and is therefore neither of
   * the card's two curves. What the assertion pins is the number, and the reason it is not
   * `rounded-b-lg` is unchanged.
   *
   * **The `"art"` spellings are asserted absent rather than left unsaid**, because a `seam` flipped
   * back would put `rounded-b-lg border-b` here and every positive assertion above it would still
   * pass — `-mx-px` and `rounded-b-[7px]` would simply be missing, and only one of the two answers
   * can be checked by looking for what is there.
   *
   * **`classList.contains`, never `className.toContain`.** `"border-border"` contains the
   * substring `border-b`, so the obvious spelling passes on *both* seams and asserts nothing at
   * all — which is exactly the trap this case now walks the other way through, and a shape this
   * repo has been bitten by before.
   *
   * This pins a class string rather than a painted pixel, because jsdom has no Tailwind, so it
   * retires nothing the live pass does about the seam itself. What it retires is the **silence**:
   * `seam` had no test on this surface at all, and flipping it left the whole file green.
   */
  it("gives the chin the card's own bottom edge rather than one of its own", () => {
    draw(DEFAULT_ZOOM);
    expect(foot().classList.contains("border-b")).toBe(false);
    expect(foot().classList.contains("rounded-b-lg")).toBe(false);
    expect(foot().classList.contains("-mx-px")).toBe(true);
    expect(foot().classList.contains("rounded-b-[7px]")).toBe(true);
    // The sides are still the chin's own — `seam` decides which edges it draws, never whether it
    // is edged at all.
    expect(foot().classList.contains("border-x")).toBe(true);
  });

  /**
   * **The chin is a sibling of the tile's button, never a child of it**, which is the rule
   * `components/CardChin` states and the one `CardStack` has always followed. Everything in the
   * foot is a *fact* — the printing, the finish, what one copy costs — and a button's
   * `aria-label` replaces its content outright, so inside it none of them had a reader at all.
   * This view moved three more facts into that foot when it took the shared chin, which is what
   * made the old placement a regression rather than something merely inherited.
   *
   * Asserted through **containment** rather than through a class, because containment is the
   * behaviour: the words are in the tile and outside the control. It is also what would silently
   * regress if somebody tidied the chin back inside the button — nothing about the pixels would
   * move.
   */
  it("keeps the printing and the price outside the tile's button", () => {
    render(
      <GridView
        tracksCollection
        groups={buildGroups(
          [card({ name: "Sol Ring", setCode: "c21", collectorNumber: "179", unitPrice: 1.99 })],
          [RAMP],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    const button = tile().querySelector("button")!;
    const printing = within(tile()).getByText(/C21 · 179/);
    const price = within(tile()).getByText("$1.99");

    expect(button.contains(printing)).toBe(false);
    expect(button.contains(price)).toBe(false);
    // Still inside the tile, which is the card's whole body — so a press on the foot is a press
    // on this card rather than on the desk behind it, and the right-click menu still answers.
    expect(tile().contains(printing)).toBe(true);
    expect(tile().contains(price)).toBe(true);
    // And the button's own name never carried either of them, which is the whole reason they
    // cannot live inside it.
    expect(button.getAttribute("aria-label")).not.toContain("C21");
    expect(button.getAttribute("aria-label")).not.toContain("1.99");
  });

  /**
   * **A rule break is the tile's own border and the chin's `tone` together, and the two have to
   * move together** — one outline, in one colour, all the way down the card.
   *
   * The old case asserted the reverse — a `ring-2 ring-destructive` on the face and a deliberately
   * neutral chin — and every clause of its argument was about a tile whose edge belonged to the
   * picture: `CardArt` grew a border on 2026-08-26 so the frame and the chin read as one outlined
   * object, that border is neutral whatever the card is doing, so the break had to be a ring
   * painted outside it and a reddened chin would have run the outline grey down the art and red
   * across the foot. There is no `CardArt` here now. The `<li>` is `rounded-lg border` around a
   * `DeckCardFace`, exactly as a stacked card is, so **the wrapper is the card's edge** and it is
   * the border that reddens — which makes the chin's `tone` mandatory rather than wrong, for
   * precisely the reason `CardChin` states: the bar is `relative` and later in the document, so
   * its border paints *over* the card's for every pixel of its height, and a `border-border` chin
   * would put 28px of the wrong colour back through both sides of the outline.
   *
   * **The pair is asserted together on purpose, and now in both directions.** A red card with a
   * grey foot is the defect `tone` exists to prevent, and a grey card with a red foot is the same
   * defect upside down; either one passes an assertion about a single element. The face's ring is
   * asserted **absent** with them, because the ring going away is only right while the border says
   * it — a change that dropped the border and kept nothing would leave the tile with no rule-break
   * edge at all.
   *
   * **`classList.contains`, never `className.toContain`.** Every negative here is about a class
   * in the `border-*` family, where the substring spelling reads one class out of another —
   * `"border-border"` answers a `toContain("border-b")` — so a whole-name test is the only one
   * that means anything. The seam case above walks through it.
   */
  it("outlines a broken card in one colour, from its border through its chin", () => {
    render(
      <GridView
        tracksCollection
        groups={buildGroups([card({ name: "Sol Ring" })], [RAMP], "category", "alphabetical")}
        marketplace={TCG}
        violations={VIOLATIONS}
      />,
    );

    // The card is really breaking a rule on this render — otherwise every assertion below is a
    // claim about a clean card and the whole case is vacuous.
    expect(tile().querySelector("button")!.getAttribute("aria-label")).toContain(
      "rule break: Sol Ring is banned here.",
    );

    // The card's edge, which is the tile's own since the two card-face views became one card.
    expect(tile().classList.contains("border-destructive")).toBe(true);
    expect(tile().classList.contains("border-border")).toBe(false);

    // And the chin carries the same colour, so the outline does not change halfway down.
    expect(foot().classList.contains("border-destructive")).toBe(true);
    expect(foot().classList.contains("border-border")).toBe(false);

    // The face — the button's only element child, and `DeckCardFace`'s root — draws no ring of
    // its own. Read as whole class names: a `ring-*` left on it would be a second edge inside
    // the first, which is what the border replaced.
    //
    // **The face is identified before it is asserted about**, because an absence read off the
    // wrong element passes for free: a wrapper slipped between the button and the face would
    // carry no classes at all and this would go green over a ring that was still there.
    // `DeckCardFace`'s `FACE_RADIUS` is the face's own clipped corner and nothing else here has
    // it — the card's `rounded-lg` less the 1px border the face sits inside, which is **9px**
    // here and was `rounded-[7px]` until 2026-09-10 (that constant's own doc has why, and what
    // the two missing pixels were doing to the card's edge).
    const face = tile().querySelector("button")!.firstElementChild as HTMLElement;
    expect(face.classList.contains("rounded-[9px]")).toBe(true);
    expect(face.className.split(" ").filter((c) => c.startsWith("ring-"))).toEqual([]);
  });
});

/**
 * **Stacks and Grid are two zoom sections, and neither is the search column's.**
 *
 * `useAppStore.cardZoom` holds a number per card section rather than one for the app. The two
 * views here shared the `deck` key until issue #567, on the argument that they are one deck drawn
 * two ways; the reader asked for them apart — a wall of every card and a desk of piles are sized
 * for different jobs — so Stacks kept `deck` and Grid reads `deckGrid`. The block above pins what
 * each view does *with* a zoom; this one pins **which number it reads** — the half that has no
 * geometry in it and that every assertion in this file would go on passing without.
 *
 * The failures it exists for, in every direction: a view re-merged onto the other's key would
 * make a gesture over one resize the other, and a view left reading `deckSearch` (or a single
 * shared number) would put the deck back to being resized by the card wall docked beside it.
 */
describe("the deck's two views and their two zoom sections", () => {
  afterEach(resetZoom);

  /** One card in one pile, which is all either view needs to state a width. */
  const ONE_CARD = buildGroups([card({ name: "Sol Ring" })], [RAMP], "category", "alphabetical");

  /** The width `StackView` gives one pile's box — the card plus its chrome, so it moves with
   *  the zoom the view read. */
  const columnWidth = () => (document.querySelector(`[${STACK_ATTR}]`) as HTMLElement).style.width;
  /** The width `GridView` gives a tile, which is that view's whole geometry. */
  const tileWidth = () =>
    (within(screen.getByRole("list", { name: "Ramp" })).getAllByRole("listitem")[0] as HTMLElement)
      .style.width;

  /**
   * **Each view draws at its own section and ignores the other's.**
   *
   * Asserted against the *zoomed* answers and with the two sections set to different stops, so a
   * view that went back to reading the other's key — or a single shared one — draws the wrong
   * width here rather than agreeing at 1×, which is where a test that only compared them would
   * sit.
   */
  it("draws Stacks at the deck section and Grid at its own", () => {
    useAppStore.setState({ cardZoom: { ...DEFAULT_SECTION_ZOOMS, deck: 2, deckGrid: MIN_ZOOM } });

    render(<StackView tracksCollection groups={ONE_CARD} marketplace={TCG} />);
    expect(columnWidth()).toBe(`${stackColumnWidth(2)}px`);
    expect(columnWidth()).toBe("434px");
    cleanup();

    render(<GridView tracksCollection groups={ONE_CARD} marketplace={TCG} />);
    expect(tileWidth()).toBe(`${scaled(150, MIN_ZOOM)}px`);
    expect(tileWidth()).toBe("75px");
  });

  /**
   * **…and neither of them moves when another section is zoomed**, which is the whole of the
   * complaint behind splitting `cardZoom` at all: the deck editor puts its docked card search
   * column beside the desk, both are walls of cards, and one gesture used to size both.
   *
   * `search` is set as well as `deckSearch` — the two sections the reader is most likely to have
   * left somewhere else — so this fails for a view that went back to reading any single shared
   * number rather than only for one that read the search column's by name.
   */
  it("leaves the deck at its own size when another section is zoomed", () => {
    useAppStore.setState({
      cardZoom: { ...DEFAULT_SECTION_ZOOMS, deckSearch: 2, search: MIN_ZOOM },
    });

    render(<StackView tracksCollection groups={ONE_CARD} marketplace={TCG} />);
    expect(columnWidth()).toBe(`${stackColumnWidth(DEFAULT_ZOOM)}px`);
    expect(columnWidth()).toBe("224px");
    cleanup();

    render(<GridView tracksCollection groups={ONE_CARD} marketplace={TCG} />);
    expect(tileWidth()).toBe("150px");
  });

  /**
   * **The gesture writes the section the pointer is over, and only that one.**
   *
   * Driven as a real `wheel` at the view's own root, which is the element the hook is handed:
   * `useCardZoomGesture` attaches a **native** non-passive listener, so this proves the listener
   * is on the scroller as well as which key it steps — a view that passed the right section to a
   * ref pointing at the wrong element would answer every geometry assertion above.
   *
   * Every other section is swept out of `ZOOM_SECTIONS` rather than named, so a section added
   * later is covered by this the day it exists — and the *other* deck view's section is among
   * them, which is the half issue #567 asked for. `zoomSection` is asserted beside them because
   * it is what tells the badge which corner to draw itself in — the value the reader sees is
   * `cardZoom[zoomSection]`, so a gesture that stepped one section while naming another would
   * print a number nothing on screen is drawn at.
   */
  it.each([
    [
      "StackView",
      "deck",
      <StackView tracksCollection key="s" groups={ONE_CARD} marketplace={TCG} />,
    ],
    [
      "GridView",
      "deckGrid",
      <GridView tracksCollection key="g" groups={ONE_CARD} marketplace={TCG} />,
    ],
  ] as const)("steps only its own section on a ctrl+wheel over %s", (_name, own, element) => {
    const before = useAppStore.getState().zoomPulse;
    const { container } = render(element);

    fireEvent.wheel(container.firstElementChild as HTMLElement, { deltaY: -100, ctrlKey: true });

    const { cardZoom, zoomSection, zoomPulse } = useAppStore.getState();
    expect(cardZoom[own]).toBe(1.1);
    for (const section of ZOOM_SECTIONS.filter((s) => s !== own)) {
      expect(cardZoom[section]).toBe(DEFAULT_ZOOM);
    }
    expect(zoomSection).toBe(own);
    // One wheel, one pulse — read as a delta rather than as `1`, because the counter is a
    // session's and this file is not the only thing that has run in it.
    expect(zoomPulse).toBe(before + 1);
  });
});

/**
 * Issue #1801: the crown on the two row views says which category its card is in. It is
 * `aria-hidden` there, so the handle is `.lucide-crown` and the panel is found by its id.
 */
describe("the row views' crown, hovered", () => {
  const TUTOR = "Game Changer: Tutors. Counts toward the Commander bracket.";
  const rows = [card({ name: "Demonic Tutor", gameChanger: true })];
  const broken: ValidationIssue = { ...BANNED, cardIds: ["c-Demonic Tutor"] };

  const hovered = async (element: Element) => {
    fireEvent.pointerEnter(element);
    await waitFor(() => expect(document.getElementById(TOOLTIP_PANEL_ID)).not.toBeNull(), {
      timeout: TOOLTIP_OPEN_MS + 1000,
    });
    return document.getElementById(TOOLTIP_PANEL_ID)?.textContent;
  };

  const draw = (View: typeof TextView | typeof TableView, violations: ViewProps["violations"]) =>
    render(
      <TooltipProvider>
        <View
          tracksCollection
          groups={buildGroups(rows, [RAMP], "category", "alphabetical")}
          marketplace={TCG}
          violations={violations}
        />
      </TooltipProvider>,
    ).container;

  it.each([
    ["TextView", TextView],
    ["TableView", TableView],
  ] as const)("names the category in %s", async (_, View) => {
    const crown = draw(View, undefined).querySelector(".lucide-crown")!;
    expect(await hovered(crown.parentElement!)).toBe(TUTOR);
  });

  /** One hint for the whole line, or a pointer leaving the crown for the name would open none. */
  it("joins the rule break's sentence on a text line that has both", async () => {
    const violations = new Map([
      [deckCardSlot(rows[0].categoryId, rows[0].cardId, rows[0].finish), [broken]],
    ]);
    const crown = draw(TextView, violations).querySelector(".lucide-crown")!;
    expect(await hovered(crown.closest("button")!)).toBe(`${broken.message} ${TUTOR}`);
  });
});

/**
 * **The fourth drawing of the crowned count, and the only one that has to reserve room for it.**
 *
 * The two card-face views print the crown inside `QuantityTag` and the table prints it in a cell;
 * a 22px decklist line has neither a tag nor a column, so this view opens the row with a 10px
 * gutter of its own and tints the quantity beside it. Two things follow, and both are what this
 * case is here for: the gutter is drawn on **every** row rather than on the crowned ones, which
 * is what holds the numbers in one column down a list of eighty — a conditional element would
 * step them in and out — and the crown carries the gold *itself* (`text-accent`), because there
 * is no filled tag here for it to take a foreground from.
 *
 * It replaces the gold `GC` badge, which stood in the line's **tail** among the finish glyph and
 * the plan's tick: three small marks at the end of a row, of which the one saying *this is one of
 * the powerful cards* was the least findable. The head of the line is the column a reader is
 * already running their eye down.
 *
 * jsdom applies no stylesheet, so what a class assertion pins here is the *intent* — the sizes
 * and the gold itself are a live pass's. `classList.contains` rather than `className.toContain`,
 * this file's own rule: `text-dim` is a substring of nothing today and would be of any longer
 * class added later.
 */
describe("TextView lines", () => {
  /** The line's own button, and the two spans it opens with: the crown's gutter, then the
   *  quantity. Read by position, because the claim is that the crown comes **first**. */
  const line = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

  it("opens every line with the crown's gutter, and gilds the count on a game changer", () => {
    render(<TextView tracksCollection groups={GROUPS} marketplace={TCG} violations={VIOLATIONS} />);

    const crowned = line("Sol Ring");
    const gutter = crowned.firstElementChild as HTMLElement;
    expect(gutter).toHaveAttribute("aria-hidden", "true");
    expect(gutter.firstElementChild).toHaveClass("lucide-crown");
    // The count wears the fact too, so the pair reads as one mark two elements wide.
    expect((gutter.nextElementSibling as HTMLElement).classList.contains("text-accent")).toBe(
      true,
    );

    // An ordinary line: the same gutter, in the same place, holding nothing — and a count in the
    // dim face rather than in gold.
    const plain = line("Arcane Signet");
    const empty = plain.firstElementChild as HTMLElement;
    expect(empty).toHaveAttribute("aria-hidden", "true");
    expect(empty.children).toHaveLength(0);
    const count = empty.nextElementSibling as HTMLElement;
    expect(count.classList.contains("text-accent")).toBe(false);
    expect(count.classList.contains("text-dim")).toBe(true);

    // The words are the button's on this view, as they are on the two card faces: a line with an
    // explicit `aria-label` announces nothing that is inside it.
    expect(crowned.getAttribute("aria-label")).toContain("Game Changer");
    expect(plain.getAttribute("aria-label")).not.toContain("Game Changer");
  });
});

describe("TableView", () => {
  /**
   * **The last view to read the deck in the order the deck is laid out** (2026-09-08).
   *
   * This one mapped `groups` straight through, so on a real Commander deck its bands read
   * `Commander → Sideboard → Maybeboard → the deck` — the piles played *beside* the deck, and the
   * ones switched off entirely, above it, because they are seeded early in
   * `PREDEFINED_CATEGORIES` and the list arrives in `sortOrder`. Every other view has taken them
   * out through `splitRail` for a while; the table was the last one left, so a reader's Sideboard
   * was in a different place depending on which of four drawings of one deck they were looking at.
   *
   * **A table has one axis, so what the split decides here is only *when* a band is reached** —
   * there is no rail column and there is not meant to be one. The assertion is therefore the band
   * order and nothing else: the command zone, the deck's own piles in the reader's `sortOrder`,
   * then `side`, `maybe` and the switched-off tail.
   *
   * Read as the **whole list in order** rather than as "the Sideboard is last", because the
   * weaker claim passes against a view that has dropped a band or re-sorted the deck's own piles
   * — which is the mistake the rail's own sweep in this file already documents.
   *
   * **{@link DRAW} is in the fixture for one reason and it is the whole of what makes this case
   * real.** Its `sortOrder` is 3, which is *after* the Sideboard's 2 — so straight through the
   * bands read `Commander · Ramp · Sideboard · Draw · Maybeboard` and split they read
   * `Commander · Ramp · Draw · Sideboard · Maybeboard`. Without a pile of the reader's own sorted
   * past a railed one, the seeded order already agrees with the split and the assertion passes
   * against both implementations: checked by reverting the view to `groups.flatMap` with a
   * `[COMMANDER, RAMP, SIDE, MAYBE]` fixture, where it stayed green.
   */
  it("reads the deck first and the piles played beside it last", () => {
    const groups = buildGroups(
      [...CARDS, card({ name: "Rest in Peace", categoryKind: "side" })],
      [COMMANDER, RAMP, SIDE, DRAW, MAYBE],
      "category",
      "alphabetical",
    );
    render(<TableView tracksCollection groups={groups} marketplace={TCG} />);

    // A band is the row whose single cell spans every column — `aria-colspan` is what says so,
    // and it is the one thing about a band that is structural rather than a class. The name is
    // the first `<span>` in it, which is `GroupHeader`'s own; this view passes no `handle`, so
    // nothing precedes it.
    const bands = [...document.querySelectorAll("[aria-colspan]")].map((cell) =>
      cell.querySelector("span")?.textContent?.trim(),
    );

    expect(bands).toEqual(["Commander", "Ramp", "Draw", "Sideboard", "Maybeboard"]);
  });

  /**
   * **The badge and its `sr-only` twin are two elements that must agree, and nothing but this
   * makes them.**
   *
   * This view is the one that says the mark in words as well as drawing it — a row is not an
   * `aria-label`-ed button, so a cell's text is really read. That means the tier is spelled at
   * *two* sites in one file (`TheoryMatchBadge`'s `tier` prop and `theoryMatchLabel`'s first
   * argument), and the two disagreeing is a state the type system cannot see: both take a
   * `TheoryTier`, and either one hardcoded still compiles.
   *
   * So each row is scoped by its own slot and both halves are read out of it. The two sentences
   * are imported rather than typed out — they are Task 8's wording and free to change — and what
   * is asserted is that the **longer** one lands on the name row and the base one on the exact
   * row. `getByText` is a full-string match, so `THEORY_MATCH_LABEL` cannot be satisfied by
   * `THEORY_MATCH_NAME_LABEL`, which is what makes the pair a real discrimination.
   */
  it("says the tier in words beside the badge, and the two halves agree", () => {
    render(
      <TooltipProvider>
        <TableView tracksCollection groups={TIER_GROUPS} marketplace={TCG} theoryPlan={TIER_PLAN} />
      </TooltipProvider>,
    );

    for (const [row, tier, words] of [
      [PLANNED_PRINTING, "exact", THEORY_MATCH_LABEL],
      [OTHER_PRINTING, "name", THEORY_MATCH_NAME_LABEL],
    ] as const) {
      const line = document.querySelector<HTMLElement>(
        `[${DECK_CARD_ATTR}="${slotOf(row)}"]`,
      );
      expect(line).not.toBeNull();
      // The badge…
      expect(line?.querySelector(`[${THEORY_MATCH_ATTR}]`)).toHaveAttribute(
        THEORY_MATCH_ATTR,
        tier,
      );
      // …and the twin beside it, in the same row, saying the same tier in words.
      expect(within(line as HTMLElement).getByText(words)).toHaveClass("sr-only");
    }
  });

  const setup = () => {
    render(
      <TableView
        tracksCollection
        groups={GROUPS}
        marketplace={TCG}
        violations={VIOLATIONS}
        onSelect={vi.fn()}
      />,
    );
  };

  it("draws the nine columns of the deck table", () => {
    setup();
    for (const header of [
      "Qty",
      "Card name",
      "Mana cost",
      "Type",
      "Owned",
      "Labels",
      "Rarity",
      "Printing",
    ]) {
      expect(
        screen.getByRole("columnheader", { name: new RegExp(`^${header}`) }),
      ).toBeInTheDocument();
    }
    // The Price header carries the as-of sentence in its own name, as every money column in
    // this app does.
    expect(
      screen.getByRole("columnheader", { name: `Price. ${pricesAsOf(MARKETPLACES.tcgplayer)}` }),
    ).toBeInTheDocument();
  });

  /**
   * **The card name gets a floor and the largest share, and the fixed columns pay for it.**
   *
   * Measured in the shipped window before this: seven fixed columns took 696px of an 843px
   * grid, so the two flexible ones split 147px and the card name got **84px** — about ten
   * characters — while the usually-empty Labels column held 112. A deck list whose card names are
   * unreadable is not a deck list.
   *
   * The template is an inline style, so this is one of the few layout facts jsdom really can
   * see. `minmax(0,1fr)` on Type is the half that matters most: it lets the name reach its
   * floor by taking from the column beside it rather than by pushing the grid into a horizontal
   * scroll.
   */
  it("gives the card name a floor and the largest share of the free space", () => {
    setup();

    const row = screen.getByText("Arcane Signet").closest("[role=row]") as HTMLElement;
    const tracks = row.style.gridTemplateColumns.split(" ");
    expect(tracks[1]).toBe("minmax(12rem,3fr)");
    expect(tracks[3]).toBe("minmax(0,1fr)");
    // Every other column is a fixed rem width, and together they are the budget the name is
    // measured against: 3 + 5 + 5 + 4 + 5 + 5 + 5 = 32rem read-only. An editable table spends
    // **3.5rem** more on the Qty column, which is what the stepper takes — it was 8rem more
    // while the `Move…` select stood beside it, and the surplus was 72px of gutter on every row.
    const fixed = (el: HTMLElement) =>
      el.style.gridTemplateColumns
        .split(" ")
        .filter((t) => t.endsWith("rem"))
        .reduce((n, t) => n + Number.parseFloat(t), 0);
    expect(fixed(row)).toBe(32);

    cleanup();
    render(
      <TableView
        tracksCollection
        groups={GROUPS}
        marketplace={TCG}
        actions={{ setQuantity: vi.fn(), drop: vi.fn() }}
      />,
    );
    expect(fixed(screen.getByText("Arcane Signet").closest("[role=row]") as HTMLElement)).toBe(
      35.5,
    );
  });

  /**
   * The deck's order is the toolbar's — one Group by and one Sort — so a header that
   * re-sorted would give one list two orders with no way to see which was in force.
   *
   * **Asserted as "no button in the header row", not as "no button named /sort/".** A sortable
   * header's accessible name is the column's own label (`SortableHeader.tsx`) — the
   * `sort priority N` suffix appears only in a multi-key sort, which `sort={[]}` makes
   * unreachable here — so the old regex matched nothing whatever this table did. Give all nine
   * columns a `sortKey` and it still answered zero.
   */
  it("has no sortable header, because the toolbar owns the order", () => {
    setup();
    // The header is `aria-rowindex={1}`, which is `VirtualTable`'s own contract for it.
    const header = screen
      .getAllByRole("row")
      .find((r) => r.getAttribute("aria-rowindex") === "1") as HTMLElement;
    expect(header).toBeDefined();
    expect(within(header).getAllByRole("columnheader").length).toBeGreaterThan(1);
    expect(within(header).queryAllByRole("button")).toHaveLength(0);
  });

  /** A row is the control here, not a button inside it — which is `VirtualTable`'s
   *  arrangement and the reason the table is checked apart from the other three. */
  it("opens the card whose row was pressed, and says what is wrong with it", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <TooltipProvider>
        <TableView
          tracksCollection
          groups={GROUPS}
          marketplace={TCG}
          violations={VIOLATIONS}
          onSelect={onSelect}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByText("Arcane Signet"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].name).toBe("Arcane Signet");

    expect(screen.getByText("Rule break: Sol Ring is banned here.")).toBeInTheDocument();
    // `describes: false` — the sr-only text just asserted above already puts the sentence in
    // the accessible tree, so this span's tooltip carries no `role="tooltip"`; found by
    // `TOOLTIP_PANEL_ID` instead, the one stable id the provider ever draws.
    fireEvent.pointerEnter(screen.getByText("Sol Ring").closest(".border-l-2") as HTMLElement);
    await waitFor(() => expect(document.getElementById(TOOLTIP_PANEL_ID)).not.toBeNull(), {
      timeout: TOOLTIP_OPEN_MS + 1000,
    });
    expect(document.getElementById(TOOLTIP_PANEL_ID)).toHaveTextContent(
      "Sol Ring is banned here.",
    );
    // **The game changer left this case with the badge it was about** (2026-09-08). A line here
    // read `expect(screen.getByText("GC")).toBeInTheDocument()`, with a note that
    // `GameChangerBadge` carried no `title` and so had to be found by its own visible letters.
    // That badge is deleted: the fact is a crown in the **quantity** cell now, with the `sr-only`
    // words beside it, and it is pinned there by the case two below rather than restated here —
    // this one is about which row a press opens and about the rule break's own sentence.
  });

  /**
   * A `role="row"` that owns no `role="cell"` is malformed to assistive tech — a row that
   * owns nothing — so the band's heading sits in one real cell spanning every column. That is
   * the design canvas's `colspan="9"`, said in ARIA because these rows are divs.
   */
  it("gives the band one real cell spanning every column", () => {
    setup();

    const band = screen.getByText("Ramp").closest("[role=row]");
    const cells = band!.querySelectorAll("[role=cell]");
    expect(cells).toHaveLength(1);
    expect(cells[0]).toHaveAttribute("aria-colspan", "9");

    // And a card row still owns one cell per column, so the two kinds of row agree about how
    // wide the table is.
    const cardRow = screen.getByText("Arcane Signet").closest("[role=row]");
    expect(cardRow!.querySelectorAll("[role=cell]")).toHaveLength(9);
  });

  /**
   * Two `sr-only` sentences the marks beside them do not carry: in a cell they are really read,
   * which is why this view states them and the three `aria-label`-ed views do not.
   *
   * **The game changer's half moved cells on 2026-09-08 and this case is where that is pinned.**
   * It used to be the name column's — a gold `GC` badge with the words beside it — and it is the
   * **quantity** column's now: an 11px crown before the count, with the count tinted gold to
   * match, and the same two words in the same cell. So the assertion is no longer "the words are
   * somewhere in the table" but *which cell they are in*, on both sides: the quantity cell says
   * the fact twice over (once as a glyph, once in words) and the name cell says it not at all.
   * `getByText` alone could not tell the two arrangements apart, which is the whole reason this
   * reads the cells by position.
   *
   * The **rule break** did not move and is still the name cell's, beside the stripe — asserted
   * here together with the other so a change that swept both into one cell goes red rather than
   * half red.
   *
   * The crown is found by `.lucide-crown`, for the reason the two card-face views' own case
   * gives: it is `aria-hidden` and carries no `title`, so its class is the handle the DOM offers.
   */
  it("says a game changer and a rule break in words a cell really reads", () => {
    setup();

    // Sol Ring is the fixture's one game changer and its one rule break, so both cells of one
    // row are in question — `cells[0]` is `Qty` and `cells[1]` is `Card name`, which is the
    // order the column list is written in and the order the nine-cell case above counts.
    const row = screen.getByText("Sol Ring").closest("[role=row]") as HTMLElement;
    const cells = row.querySelectorAll("[role=cell]");
    const quantity = cells[0] as HTMLElement;
    const name = cells[1] as HTMLElement;

    // The quantity cell: the crown, and the words beside it.
    expect(quantity.querySelector(".lucide-crown")).not.toBeNull();
    expect(within(quantity).getByText("Game Changer")).toHaveClass("sr-only");
    // The name cell keeps the rule break's sentence and says nothing about the game changer —
    // the stripe there is `rowMarkColor`'s and is the one mark that did not move.
    expect(within(name).getByText("Rule break: Sol Ring is banned here.")).toHaveClass("sr-only");
    expect(name.querySelector(".lucide-crown")).toBeNull();
    expect(within(name).queryByText("Game Changer")).not.toBeInTheDocument();

    // Said once in the whole table, not once per cell that could have said it.
    expect(screen.getAllByText("Game Changer")).toHaveLength(1);
  });

  /**
   * **The crown is on both arms of the quantity cell, and the `sr-only` twin with it.**
   *
   * The cell forks on `editable` — a `DeckCardControls` stepper where the host offers
   * `setQuantity`, a bare `w-[1ch]` count where it does not — and the game changer is a fact
   * about the *card* rather than about whether the reader may edit the list, so it has to survive
   * the fork. Two arms is two places to forget it, and the read-only arm is the one a reader is
   * least likely to be looking at when it goes: `setup()` above draws it, so this case draws the
   * other and asserts the pair.
   *
   * The 11px gutter is reserved on **every** row, crowned or not, so the quantities stay in one
   * column down a list of eighty — `rowMarkColor`'s own `transparent` reasoning one mark over.
   * That is asserted as an ordinary row having the gutter's span and no crown in it, rather than
   * as a width jsdom could not measure anyway.
   */
  it("crowns the quantity on the editable arm too, and reserves the gutter on every row", () => {
    render(
      <TableView
        tracksCollection
        groups={GROUPS}
        marketplace={TCG}
        violations={VIOLATIONS}
        actions={{ setQuantity: vi.fn(), drop: vi.fn() }}
      />,
    );

    const quantityCell = (name: string) =>
      (screen.getByText(name).closest("[role=row]") as HTMLElement).querySelector(
        "[role=cell]",
      ) as HTMLElement;
    /** The reserved gutter: the cell's one wrapper, and that wrapper's first child. Read by
     *  position rather than by class, because the class is a width jsdom cannot measure and the
     *  claim is that the crown comes **first** in the cell. */
    const gutter = (cell: HTMLElement) =>
      cell.firstElementChild?.firstElementChild as HTMLElement;

    // The editable arm: a stepper *and* a crown, with the words beside them.
    const crowned = quantityCell("Sol Ring");
    expect(crowned.querySelector("[data-no-drag]")).not.toBeNull();
    expect(gutter(crowned).firstElementChild).toHaveClass("lucide-crown");
    expect(within(crowned).getByText("Game Changer")).toHaveClass("sr-only");

    // An ordinary row: the same cell, the same gutter in the same place, and nothing in it.
    // Reserved rather than conditional, which is what holds the numbers beside it in one column.
    const plain = quantityCell("Arcane Signet");
    expect(gutter(plain)).toHaveAttribute("aria-hidden", "true");
    expect(gutter(plain).children).toHaveLength(0);
    expect(within(plain).queryByText("Game Changer")).not.toBeInTheDocument();
  });

  /**
   * The band is a heading, and pressing one opens nothing.
   *
   * It carries `tabindex="-1"` all the same, and the two are not in tension: a negative index
   * is a place focus can be *put* and never a stop Tab travels through. The editor puts it
   * there when a card leaves this pile under the caret — a stepper reaching zero, or a move
   * landing elsewhere — which is the same hand-off the other three views make to a group's
   * `<section>`. What would make this a row you can open is `tabindex="0"` and an `onClick`,
   * and it has neither.
   */
  it("bands the rows with a heading that is not itself a row you can open", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<TableView tracksCollection groups={GROUPS} marketplace={TCG} onSelect={onSelect} />);

    const band = screen.getByText("Ramp").closest("[role=row]");
    expect(band).not.toBeNull();
    expect(band).toHaveAttribute("tabindex", "-1");

    await user.click(band!);
    expect(onSelect).not.toHaveBeenCalled();
  });

  /** The allocator claims nothing for an inactive category, so a badge there would read as
   *  "you own none of these" when the truth is "this deck reserved none". */
  it("draws no owned badge for a card in a switched-off pile", () => {
    render(
      <TableView
        tracksCollection
        groups={buildGroups(
          [{ ...card({ name: "Avacyn", categoryKind: "maybe" }), ownedQuantity: 4 }],
          [MAYBE],
          "category",
          "alphabetical",
        )}
        marketplace={TCG}
      />,
    );

    expect(screen.queryByText("4 in your collection")).not.toBeInTheDocument();
  });

  /**
   * **A Virtual deck (issue #401): the Owned column is _dropped_, never left blank.**
   *
   * `OwnedBadge` already answers `null` for a row that owns nothing and wishes for nothing, so
   * the do-nothing implementation of this feature — hand the badge a zero and let it hide itself
   * — leaves a headed column that is empty on every row of every virtual deck. That is a question
   * the table keeps asking and never answers, and it is what these cases discriminate against:
   * every one of them would pass over a blank column if it only asked about the cells.
   *
   * **The fixture owns its cards, and that is what makes these three real.** `card()` defaults
   * to `ownedQuantity: 0`, so `GROUPS` would draw a blank Owned column even on a regular deck —
   * every assertion below would then hold against the broken implementation *and* against the
   * fixed one. These rows claim every copy, so under the old code the column is not merely
   * present, it is populated.
   */
  describe("a deck that does not track a collection", () => {
    const OWNED_GROUPS = buildGroups(
      CARDS.map((row) => ({ ...row, ownedQuantity: row.quantity })),
      [COMMANDER, RAMP, MAYBE],
      "category",
      "alphabetical",
    );
    const table = (tracksCollection: boolean) =>
      render(
        <TableView
          tracksCollection={tracksCollection}
          groups={OWNED_GROUPS}
          marketplace={TCG}
        />,
      );

    /**
     * **The header list, in order, in one assertion** — because "Owned is absent" and "the other
     * eight are where they were" are the two halves of *dropping* a column, and a check that only
     * made the first would pass an implementation that had reordered the rest.
     *
     * `toEqual` on the whole array is what makes this an order assertion: the regular table draws
     * `… Price · Owned · Labels …`, so the sequence below is one the old code cannot produce, in
     * membership *or* in position. The regular deck's own list is asserted beside it rather than
     * left to `draws the nine columns` further up, so the pair reads as one difference.
     */
    it("draws eight columns, in the order the ninth was taken out of", () => {
      const names = () =>
        screen.getAllByRole("columnheader").map((header) => header.textContent?.trim());

      table(false);
      expect(names()).toEqual([
        "Qty",
        "Card name",
        "Mana cost",
        "Type",
        "Price",
        "Labels",
        "Rarity",
        "Printing",
      ]);

      cleanup();
      table(true);
      expect(names()).toEqual([
        "Qty",
        "Card name",
        "Mana cost",
        "Type",
        "Price",
        "Owned",
        "Labels",
        "Rarity",
        "Printing",
      ]);
    });

    /**
     * **No cell either, and this is the half a header-only check cannot make.** A column dropped
     * from the list takes its cells with it by construction; a column left in and emptied does
     * not. `OwnedBadge` draws `N in your collection` as its accessible text, and `GROUPS`' first
     * row owns copies — so this string is in the tree for a regular deck and must not be here.
     */
    it("draws no owned badge on any row", () => {
      table(false);

      expect(screen.queryByText(/in your collection/)).not.toBeInTheDocument();

      cleanup();
      table(true);
      expect(screen.getAllByText(/in your collection/).length).toBeGreaterThan(0);
    });

    /**
     * **The 4rem the column held goes back to the two flexible tracks**, which is the point of
     * this being a column and not a cell: the grid template is built from the list, so the card
     * name — the column this table exists for — is measured against a smaller fixed budget. The
     * read-only regular table spends **32rem** on fixed columns (`3 + 5 + 5 + 4 + 5 + 5 + 5`);
     * without Owned it is **28**. The template is an inline style, so this is one of the few
     * layout facts jsdom really can see.
     */
    it("spends the Owned column's width on the rest of the row", () => {
      const fixed = () =>
        (screen.getByText("Arcane Signet").closest("[role=row]") as HTMLElement).style
          .gridTemplateColumns.split(" ")
          .filter((track) => track.endsWith("rem"))
          .reduce((total, track) => total + Number.parseFloat(track), 0);

      table(false);
      expect(fixed()).toBe(28);

      cleanup();
      table(true);
      expect(fixed()).toBe(32);
    });
  });
});

/**
 * **Reordering the deck's own piles by dragging one past another** — `StackView`'s alone, because
 * it is the view whose flow *is* the reader's order laid out on the desk.
 *
 * The write behind it is `deck_category_reorder`, which takes every id and writes `sort_order`
 * from position — so what this view says is which pile moved and whose place it took, and the
 * editor resolves both against the deck's whole list. Every assertion here is therefore about a
 * **pair of ids**, never about an index.
 */
describe("StackView reordering", () => {
  /**
   * `GROUPS`' deck with the rail's two piles and an empty one of the reader's own.
   *
   * The flow comes out `Ramp(1) · Draw(6)`, the command zone holds `Commander(3)` and the rail
   * `Sideboard(2) · Maybeboard(5)`, which is the fixture this whole block turns on: the ids that
   * flow are **not contiguous** in the deck's own list, so a view quietly doing index arithmetic
   * of its own would answer every case below wrongly. The gap between them is wider than it was —
   * three of the deck's five piles are drawn somewhere a grip cannot reach.
   *
   * **The Commander pile was in that flow until 2026-08-20 and is not any more**, which is why
   * every position below reads `of 2` rather than `of 3`. It is pinned to the head of the desk in
   * every grouping mode, so a grip on it would offer a move with nowhere to move to; `flowIds` is
   * the flow's own and the grip's `n of N` counts what can actually be reordered. That it carries
   * no grip is asserted rather than assumed, in the census below.
   */
  const piles = buildGroups(
    [...CARDS, card({ name: "Rest in Peace", categoryKind: "side" })],
    [COMMANDER, RAMP, SIDE, DRAW, MAYBE],
    "category",
    "alphabetical",
  );

  const draw = (over: Partial<DeckCardActions> = {}) => {
    const moveCategory = vi.fn();
    render(
      <StackView
        tracksCollection
        groups={piles}
        marketplace={TCG}
        actions={{ moveCategory, ...over }}
      />,
    );
    return moveCategory;
  };

  /**
   * One pile's grip, found by the pile it moves rather than by the whole of its name.
   *
   * **The position is deliberately not matched here, and it is asserted exactly once** — in the
   * census below, which is the case whose subject it is. It used to be an argument every call
   * site spelled out, so the day the flow stopped holding three piles was the day every case in
   * this block went red over a number none of them was making a claim about. A grip is addressed
   * by *which pile it moves*; how many piles there are is one fact and has one test.
   */
  const grip = (name: string) => screen.getByRole("button", { name: new RegExp(`^Move ${name},`) });
  /**
   * The pile's `<section>` — what a pointer aims at, and what everything inside it is boxed to.
   *
   * The reorder target is still a wrapper *inside* that section rather than the section itself
   * (see {@link StackView}), so a pointer at the section's centre is inside both. Only one of the
   * two accepts a category, and `computeCollisions` skips the other before it measures it.
   */
  const sectionOf = (group: CardGroup) =>
    document.querySelector<HTMLElement>(`[${DECK_GROUP_ATTR}="${group.categoryId}"]`)!;
  /**
   * Give a pile somewhere to be — the section and every wrapper drawn inside it.
   *
   * **jsdom lays nothing out and dnd-kit hit-tests by coordinate**, so a pile with no box is a
   * pile no drag can arrive at and no press can start from, silently. The wrappers take the same
   * rect as the section because in a real window they very nearly do: the reorder target wraps
   * everything the section holds, and the drag source wraps the heading it is grabbed by.
   */
  const boxPile = (group: CardGroup, top: number) => {
    const section = sectionOf(group);
    boxed(section, top, 50);
    for (const div of section.querySelectorAll("div")) boxed(div, top, 50);
    return section;
  };
  /** Every pile that can be dragged or dropped on, stacked 80px apart so none of them overlap. */
  const boxPiles = (...groups: CardGroup[]) =>
    groups.forEach((group, index) => boxPile(group, index * 80));
  /** A pile by its heading, so an index into `piles` never has to be written down. The arrow-key
   *  block's helper, borrowed for the reason it is worth borrowing here now: the deck's own list
   *  and what a reorder can reach stopped being the same run when the command zone was pinned. */
  const pile = (name: string) => piles.find((group) => group.name === name)!;

  /**
   * **Every pile but the pinned one, each counted within its own run**, and this is the one case
   * in the block that names a position.
   *
   * **The Commander is pinned to the head of the desk** in all three groupings (added
   * 2026-08-20), so a grip on it would offer a move with nowhere to move to — and it is the one
   * that would break quietly, because it is drawn in the flowing half of the view rather than
   * beside it and looks exactly like a pile that should have one.
   *
   * **The Sideboard and the Maybeboard carry grips since issue #508**, and they count among each
   * other rather than among the flow: the rail's place on the desk is fixed by kind, but the order
   * *inside* it is the reader's own `sortOrder`. So the flow reads `of 2` and the rail reads `of 2`,
   * never `of 4` — and the whole list is read out rather than counted: `toHaveLength(4)` alone is
   * satisfied by four grips on the wrong piles.
   */
  it("gives every flowing and railed pile a grip counted in its own run, and the pinned one none", () => {
    draw();

    expect(
      screen.getAllByRole("button", { name: /^Move / }).map((b) => b.getAttribute("aria-label")),
    ).toEqual([
      "Move Ramp, 1 of 2",
      "Move Draw, 2 of 2",
      "Move Sideboard, 1 of 2",
      "Move Maybeboard, 2 of 2",
    ]);
    expect(screen.queryByRole("button", { name: /^Move Commander/ })).not.toBeInTheDocument();
  });

  /** The rail's own reorder, by keyboard: one step down the rail from the Sideboard is the
   *  Maybeboard — id 5, with two flowing piles between them in the deck's list — and the step
   *  back is the Sideboard. Stepping past either end of the rail sends nothing, exactly as the
   *  flow's ends do; in particular Left on the Sideboard does not reach across into the flow. */
  it("steps a railed pile along the rail with the arrow keys, and never into the flow", async () => {
    const moveCategory = draw();
    const user = userEvent.setup();

    grip("Sideboard").focus();
    await user.keyboard("{ArrowLeft}");
    expect(moveCategory).not.toHaveBeenCalled();
    await user.keyboard("{ArrowRight}");
    expect(moveCategory).toHaveBeenCalledWith(SIDE.id, MAYBE.id);

    moveCategory.mockClear();
    grip("Maybeboard").focus();
    await user.keyboard("{ArrowRight}");
    expect(moveCategory).not.toHaveBeenCalled();
    await user.keyboard("{ArrowLeft}");
    expect(moveCategory).toHaveBeenCalledWith(MAYBE.id, SIDE.id);
  });

  /** The rail's own reorder, by drag — and the refusal the other way, which is the one that would
   *  read as a bug: a railed pile let go on a flowing one would write a new order and be drawn
   *  exactly where it was, because the rail is placed by kind. */
  it("moves a railed pile onto another railed pile, and refuses the flow", async () => {
    const moveCategory = draw();
    const side = pile("Sideboard");
    const maybe = pile("Maybeboard");
    boxPiles(pile("Ramp"), side, maybe);

    const press = { pressOn: grip("Maybeboard") };
    const onFlow = await startPointerDrag(sectionOf(maybe), press);
    try {
      expect(onFlow.started).toBe(true);
      await onFlow.over(sectionOf(pile("Ramp")));
      await onFlow.drop();
    } finally {
      await onFlow.cancel();
    }
    expect(moveCategory).not.toHaveBeenCalled();

    const onRail = await startPointerDrag(sectionOf(maybe), press);
    try {
      await onRail.over(sectionOf(side));
      await onRail.drop();
    } finally {
      await onRail.cancel();
    }
    expect(moveCategory).toHaveBeenCalledWith(MAYBE.id, SIDE.id);
  });

  /**
   * **The rail is two runs, and a grip reorders within one.** A switched-off pile of the reader's
   * own is railed *under* the Sideboard and the Maybeboard whatever its `sortOrder` (the kind is
   * tested before the switch in `splitRail`), so moving it above the Sideboard would change the
   * number and not the picture. Its grip therefore counts only the switched-off run, and the
   * Sideboard's count is unchanged by its arrival.
   */
  it("keeps the rail's switched-off piles a run of their own", async () => {
    const cut = category({ id: 7, name: "Cut", kind: "main", isActive: false, sortOrder: 1 });
    const moveCategory = vi.fn();
    render(
      <StackView
        tracksCollection
        groups={buildGroups(CARDS, [COMMANDER, RAMP, SIDE, DRAW, MAYBE, cut], "category", "alphabetical")}
        marketplace={TCG}
        actions={{ moveCategory }}
      />,
    );
    const user = userEvent.setup();

    expect(grip("Sideboard")).toHaveAccessibleName("Move Sideboard, 1 of 2");
    expect(grip("Cut")).toHaveAccessibleName("Move Cut, 1 of 1");

    grip("Cut").focus();
    await user.keyboard("{ArrowLeft}");
    grip("Maybeboard").focus();
    await user.keyboard("{ArrowRight}");
    expect(moveCategory).not.toHaveBeenCalled();
  });

  /** Absent is the off switch the editor uses under `Group by mana value` — and the state every
   *  story and every other host of this view is in. No grip, and no drop target either. */
  it("draws no grip at all when the host offers no reorder", () => {
    render(<StackView tracksCollection groups={piles} marketplace={TCG} />);
    expect(screen.queryByRole("button", { name: /^Move / })).not.toBeInTheDocument();
  });

  /**
   * The keyboard's whole path, and the case the id-pair signature exists for: one step to the
   * right of Ramp is **Draw**, whose id is 6 — three past Ramp's own in the deck's list, with the
   * Sideboard and the pinned Commander in between. An index would have said 2.
   *
   * The backward press is made from **Draw** rather than from Ramp: with the Commander pinned
   * out of the flow, Ramp is the first pile that can be moved and has nothing to its left, so a
   * press there would be asserting the clamp below instead of the step.
   */
  it("steps a pile one place along with the arrow keys, naming its neighbour", async () => {
    const moveCategory = draw();
    const user = userEvent.setup();

    grip("Ramp").focus();
    await user.keyboard("{ArrowRight}");
    expect(moveCategory).toHaveBeenCalledWith(RAMP.id, DRAW.id);

    moveCategory.mockClear();
    grip("Draw").focus();
    await user.keyboard("{ArrowLeft}");
    expect(moveCategory).toHaveBeenCalledWith(DRAW.id, RAMP.id);
  });

  /**
   * **Up and down were the same two moves and are not any more** (2026-08-21, #178). The desk
   * answers two keys everywhere on it now, cards and grips alike, so a reader learns one pair
   * rather than finding that a heading takes four presses and a card takes two. Nothing is lost:
   * Up did what Left does and Down did what Right does, so both moves are still one press away.
   *
   * Worth its own case rather than a line in the one above, because the failure is silent — a
   * grip that still answered would reorder a pile under a reader who pressed Down meaning to
   * scroll the desk.
   */
  /**
   * **Space on the grip is not a drag**, which is the collision this migration could have made
   * and did not. `KeyboardSensor` binds its `keydown` listener to `source.handle ?? source.element`
   * — from 3b onward, this exact button — so a source carrying that sensor would answer Space with
   * a library drag while the arrows beside it write a real move. `useCategoryDragSource` declares
   * its own `sensors`, and a source's list **replaces** the manager's rather than extending it, so
   * the only sensor on this grip is the pointer's.
   *
   * Pressed on a genuinely focused button with `user.keyboard`, because a synthetic
   * `dispatchEvent` collapses the capture ladder into registration order and would report a pass
   * it had not earned.
   */
  it("keeps Space off the grip, so the arrow keys are still the only reorder", async () => {
    const moveCategory = draw();
    const user = userEvent.setup();

    grip("Ramp").focus();
    await user.keyboard(" ");
    expect(dndManager.dragOperation.status.idle).toBe(true);
    expect(moveCategory).not.toHaveBeenCalled();

    await user.keyboard("{ArrowRight}");
    expect(moveCategory).toHaveBeenCalledTimes(1);
    expect(moveCategory).toHaveBeenCalledWith(RAMP.id, DRAW.id);
    expect(dndManager.dragOperation.status.idle).toBe(true);
  });

  it("leaves up and down alone on a grip", async () => {
    const moveCategory = draw();
    const user = userEvent.setup();

    grip("Ramp").focus();
    await user.keyboard("{ArrowDown}");
    grip("Draw").focus();
    await user.keyboard("{ArrowUp}");

    expect(moveCategory).not.toHaveBeenCalled();
  });

  /** Stepping past either end sends nothing rather than a reorder that would land where it
   *  started: `movedTo` clamps, so the write would be legal, and a round trip and a re-read of
   *  the whole deck to change nothing is still a round trip. **Ramp is the flow's first pile
   *  now** — the Commander is pinned in front of it and is not in the flow at all — so a left
   *  press there is the head of the walk rather than a step into the command zone. */
  it("sends nothing when there is no neighbour that way", async () => {
    const moveCategory = draw();
    const user = userEvent.setup();

    grip("Ramp").focus();
    await user.keyboard("{ArrowLeft}");
    grip("Draw").focus();
    await user.keyboard("{ArrowRight}");

    expect(moveCategory).not.toHaveBeenCalled();
  });

  /**
   * The drag, over the library's real code path — `test-drag.ts` has why that is possible in
   * jsdom. A drop **lands the dragged pile where the target pile is**, which is the same move the
   * arrow keys make.
   *
   * **And only from the grip**, asserted first: the heading holds the pile's name, its markers
   * and its two numbers, and a press anywhere on it plus five pixels of travel must not carry the
   * column away.
   */
  it("moves a pile onto the pile it was dropped on, and only from the grip", async () => {
    const moveCategory = draw();
    boxPiles(pile("Ramp"), pile("Draw"));

    // **Only from the grip**, and since 3b that is the library's own `handle`: `PointerSensor`
    // binds its listener to the grip, so a press on the heading's name or its numbers never
    // reaches the sensor at all rather than being refused after the fact.
    const refused = await startPointerDrag(sectionOf(pile("Draw")));
    expect(refused.started).toBe(false);
    await refused.cancel();

    const held = await startPointerDrag(sectionOf(pile("Draw")), { pressOn: grip("Draw") });
    try {
      expect(held.started).toBe(true);
      // Ramp, the flow's first pile. It was the Commander until 2026-08-20, which is no longer a
      // place a pile can be moved to — see the case below, where that refusal is the assertion.
      await held.over(sectionOf(pile("Ramp")));
      await held.drop();
    } finally {
      await held.cancel();
    }

    expect(moveCategory).toHaveBeenCalledWith(DRAW.id, RAMP.id);
  });

  /**
   * A pile dropped on itself is not a move. The other two refusals are worth pinning beside it
   * because each has a different cause and all three come out as silence.
   *
   * **The rail refuses a flowing pile** — it has had a target of its own since issue #508, for its
   * own piles, and a flowing pile dropped there would write an order the next render could not
   * show. **The command zone registers no target at all** (added 2026-08-20), and it is the one
   * that would break quietly: it is drawn in the flowing half of the view, at the head of the
   * masonry, so it looks exactly like the pile a reader would expect to be able to drop onto —
   * and it is pinned there, so landing a pile in front of it would be a move the next render
   * silently undoes. Its piles are handed no `flowWidth`, which is the same one absence that
   * takes their grips away.
   */
  it("refuses a drop on itself, on the rail and on the command zone", async () => {
    const moveCategory = draw();
    const side = piles.find((g) => g.categoryId === SIDE.id)!;
    boxPiles(pile("Ramp"), pile("Commander"), side);

    const press = { pressOn: grip("Ramp") };
    const from = sectionOf(pile("Ramp"));
    const held = await startPointerDrag(from, press);
    try {
      expect(held.started).toBe(true);
      await held.over(sectionOf(pile("Ramp")));
      await held.drop();
    } finally {
      await held.cancel();
    }

    const onRail = await startPointerDrag(from, press);
    try {
      await onRail.over(sectionOf(side));
      await onRail.drop();
    } finally {
      await onRail.cancel();
    }

    const onCommand = await startPointerDrag(from, press);
    try {
      await onCommand.over(sectionOf(pile("Commander")));
      await onCommand.drop();
    } finally {
      await onCommand.cancel();
    }

    expect(moveCategory).not.toHaveBeenCalled();
  });

  /**
   * **The card drop the reorder target sits inside still works**, and this is the regression two
   * overlapping droppables could cause and nothing else would catch.
   *
   * The wrapper is an ancestor of every card in the column and takes the same rectangle as the
   * section around it, so a pointer aimed at the pile is inside both. Under pragmatic-dnd the
   * wrapper refused the card in `canDrop` and the library then walked to `element.parentElement`;
   * under dnd-kit there is no walk — `computeCollisions` **skips** a droppable whose `accepts()`
   * is false before it measures it, so the section is the only candidate left. Disjoint `accept`s
   * are the whole mechanism, and this is the case that says so.
   */
  it("still lets a card be dropped into a pile through the reorder target", async () => {
    const drop = vi.fn();
    draw({ drop });

    const marked = document.querySelector<HTMLElement>(
      `[${DECK_CARD_ATTR}="${deckCardSlot(RAMP.id, "c-Sol Ring", null)}"]`,
    )!;
    // The pile's whole `<section>`, and every wrapper inside it given the same rect — which is
    // what puts the reorder target in the collision pass beside the card target rather than
    // leaving it out of it, so the refusal above is exercised rather than assumed.
    const intoDraw = boxPile(pile("Draw"), 200);

    boxed(marked.closest("li") ?? marked, 0);
    await pointerDrag(marked.closest("li") ?? marked, intoDraw);

    // The whole write, spelled as the sibling case above spells it: this is a claim that the
    // card drop is **untouched** by the reorder target sitting inside its section, so a field
    // quietly lost on the way through would be exactly the regression to catch.
    expect(drop).toHaveBeenCalledWith([
      {
        write: "move",
        finish: null,
        cardId: "c-Sol Ring",
        from: RAMP.id,
        to: DRAW.id,
      },
    ]);
  });
});

/**
 * **The arrows walk the deck**: left and right, one card at a time, through every pile of it —
 * and up and down are left to the page. `nextStackPosition` is the movement itself and
 * `stackNav.test.ts` drives every corner of it against nothing but pile sizes; this block is
 * about the half that needs a document — which press reaches the handler, which card it decides
 * it is on, where the caret ends up, and what the pane is told.
 *
 * **Every press here is `user.keyboard`, never `user.type`.** `user.type` focuses whatever
 * element it is handed, so a focus assertion after one passes for the wrong reason and an
 * implementation that moved no caret at all still goes green — the trap this repo has already
 * paid for once. The caret is *placed* with `focus()` (in `act`, because a stacked card's own
 * `onFocus` opens it, which is a state update), and what is asserted is always where it went
 * next, which no placement can fake.
 *
 * **jsdom lays nothing out, so nothing here is a claim about geometry.** Which line a pile
 * wrapped onto, whether the card the caret landed on is on screen, what `scrollIntoView` did —
 * none of that exists in this environment, and all of it is the live pass's. What is real here
 * is the walk order, `onSelect`'s argument and which element holds the caret.
 */
describe("StackView arrow keys", () => {
  /**
   * The caret note is module state and is deliberately *not* cleared on read — see
   * `caretWalk.ts`, where StrictMode's double-invoked mount effect is why. So a test that leaves
   * one behind hands it to the next, and the case asserting a note is **absent** is the one that
   * would read as a failure. Discarded here with a card id nothing uses, which is the only way
   * to clear it from outside.
   */
  beforeEach(() => {
    consumeCaretNote("no-test-walks-to-this-id");
  });

  /**
   * The reordering block's deck, and the shape is the whole of what this block turns on: the desk
   * comes out `Commander(1 card) · Ramp(2) · Draw(0)` with `Sideboard(1) · Maybeboard(1)` in the
   * rail, so the walk is five piles holding `[1, 2, 0, 1, 1]` cards.
   *
   * Four of those are here on purpose. **Ramp holds two cards**, which is the only way a press
   * that stays *inside* a pile can be told from one that crosses out of it — every other pile
   * here holds one card or none, so every press from them is a crossing.
   * **Draw is empty and still drawn** — a pile the reader made is a *place*, so it keeps its
   * heading — which makes it the pile a press has to step over rather than land on.
   * And **the rail is on the end of the walk**, which is what says the piles played beside the
   * deck are reachable at all: where a pile is drawn is a layout, and the caret does not read
   * layouts.
   *
   * **The Commander is on the other end of it, and for that same reason** (2026-08-20). It is no
   * longer part of the flow at all — it is pinned to the head of the desk in a box of its own,
   * with no grip and no reorder target — and the walk still opens on its one card, because
   * `StackView` derives the order as `command`, then `flow`, then `rail`. A view that dropped the
   * command zone out of the walk when it took it out of the flow would make the commander
   * mouse-only, and `clamps at both ends of the walk` is where that shows.
   */
  const piles = buildGroups(
    [...CARDS, card({ name: "Rest in Peace", categoryKind: "side" })],
    [COMMANDER, RAMP, SIDE, DRAW, MAYBE],
    "category",
    "alphabetical",
  );

  /** A pile by its heading, so an index into `piles` never has to be written down. */
  const pile = (name: string) => piles.find((group) => group.name === name)!;

  /**
   * One card's own control, addressed the way the view stamps it — `DECK_CARD_ATTR` carrying
   * `deckCardSlot`, which is the same spelling the handler reads back off the press. The fixture
   * `cardId` is `c-<name>` (`validation/fixtures.ts`) and every row here is the regular copy.
   */
  const control = (categoryId: number, name: string) =>
    document.querySelector<HTMLElement>(
      `[${DECK_CARD_ATTR}="${deckCardSlot(categoryId, `c-${name}`, null)}"]`,
    );

  const draw = (over: Partial<ViewProps> = {}) => {
    const onSelect = vi.fn();
    render(
      <StackView
        tracksCollection
        groups={piles}
        marketplace={TCG}
        onSelect={onSelect}
        {...over}
      />,
    );
    return onSelect;
  };

  /**
   * **The whole deck under one key** (2026-08-21, #178) — the reader's own ask, and four
   * decisions in one press each.
   *
   * The walk is `Serah Farron · Arcane Signet · Sol Ring · Rest in Peace · Avacyn`, and each step
   * of it says something the others do not. Out of the **command zone** into the flow: the
   * commander is pinned to the head of the desk in a box of its own, and a walk that started at
   * the first flowing pile would make it mouse-only. Along the **inside** of Ramp, which is the
   * only press here that does not change pile. Over **Draw**, which is a pile the reader made,
   * still drawn and holding nothing — `CardStack` renders no card in it, so landing there would
   * put the caret nowhere. And into the **rail**: the Sideboard and the Maybeboard are drawn
   * beside the deck rather than in it, and where a pile is drawn is a layout the caret does not
   * read.
   *
   * The order inside Ramp is the one the pile already holds, which under `alphabetical` puts
   * Arcane Signet before Sol Ring; asserted here so the cases below can name a position. The
   * "Nothing here yet." assertion is what keeps the skip honest: drop the empty pile from the
   * fixture and it stops being tested while every other line still passes.
   */
  it("steps one card at a time through the whole deck, pile boundaries and all", async () => {
    const onSelect = draw();
    const user = userEvent.setup();
    expect(pile("Ramp").cards.map((c) => c.name)).toEqual(["Arcane Signet", "Sol Ring"]);
    expect(screen.getByText("Nothing here yet.")).toBeInTheDocument();

    act(() => control(COMMANDER.id, "Serah Farron")!.focus());

    await user.keyboard("{ArrowRight}");
    expect(control(RAMP.id, "Arcane Signet")).toHaveFocus();
    // The pane follows the caret: in this view the picked card is also the pile's resting state,
    // so a selection lagging behind would leave the gold ring on a card the reader has left.
    expect(onSelect).toHaveBeenLastCalledWith(pile("Ramp").cards[0]);

    await user.keyboard("{ArrowRight}");
    expect(control(RAMP.id, "Sol Ring")).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith(pile("Ramp").cards[1]);

    await user.keyboard("{ArrowRight}");
    expect(control(SIDE.id, "Rest in Peace")).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith(pile("Sideboard").cards[0]);

    await user.keyboard("{ArrowRight}");
    expect(control(MAYBE.id, "Avacyn")).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith(pile("Maybeboard").cards[0]);
  });

  /**
   * **And back the way it came, which is not the same claim.** A pile is entered at its **near**
   * edge — left off the head of one lands on the *last* card of the pile before it — so a reader
   * who presses one key and then the other is on the card they started on. Entering from the top
   * both ways would send them a pile further back every time they changed their mind, and that is
   * exactly what the middle step here would catch: left out of Rest in Peace reaches **Sol Ring**,
   * Ramp's second card, not Arcane Signet.
   */
  it("walks back the way it came, entering each pile at its last card", async () => {
    const onSelect = draw();
    const user = userEvent.setup();

    act(() => control(MAYBE.id, "Avacyn")!.focus());

    await user.keyboard("{ArrowLeft}");
    expect(control(SIDE.id, "Rest in Peace")).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(control(RAMP.id, "Sol Ring")).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith(pile("Ramp").cards[1]);

    await user.keyboard("{ArrowLeft}");
    expect(control(RAMP.id, "Arcane Signet")).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(control(COMMANDER.id, "Serah Farron")).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith(pile("Commander").cards[0]);
  });

  /**
   * **Up and down are left to the page, and the absence is the feature** (2026-08-21, #178).
   * This view is given no height of its own — the piles wrap and `DeckEditor`'s page scroller is
   * the one thing that scrolls — so what those two keys reach on a focused card is the page's own
   * scrolling, which is what a reader pressing them on a wall of card art wants.
   *
   * What is assertable here is the half jsdom has: the caret does not move and the pane is not
   * told anything. That the page then scrolls is the browser's, and the live pass's.
   */
  it("leaves up and down to the page", async () => {
    const onSelect = draw();
    const user = userEvent.setup();
    const first = control(RAMP.id, "Arcane Signet")!;

    act(() => first.focus());
    await user.keyboard("{ArrowDown}");
    expect(first).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    expect(first).toHaveFocus();

    expect(onSelect).not.toHaveBeenCalled();
  });

  /** No wrapping at either end. A walk that came round again would take a reader pressing
   *  steadily in one direction back to the card they started on, with nothing on screen saying
   *  they had been all the way round. */
  it("clamps at both ends of the walk rather than wrapping", async () => {
    const onSelect = draw();
    const user = userEvent.setup();
    const first = control(COMMANDER.id, "Serah Farron")!;
    const last = control(MAYBE.id, "Avacyn")!;

    act(() => first.focus());
    await user.keyboard("{ArrowLeft}");
    expect(first).toHaveFocus();

    act(() => last.focus());
    await user.keyboard("{ArrowRight}");
    expect(last).toHaveFocus();

    expect(onSelect).not.toHaveBeenCalled();
  });

  /** A press from somewhere on the desk that is not a card has nowhere to move *from*. The
   *  pile's own section is the case that exists in the app: `deckGroupProps` gives it a
   *  `tabIndex` of −1 so the caret can be put there when a card leaves the pile under it. */
  /**
   * **A press on a card keeps the caret too, and this is the half a keyboard-only test cannot
   * reach.**
   *
   * The suite drives the walk from a card focused by hand (`act(() => top.focus())`), which is a
   * caret that was never anywhere else. A reader's is: they *click* a card, `onSelect` is
   * `openCardFromDeck`, and the card pane's body mounts and focuses itself — so the first arrow
   * they press moves nothing at all. Reported and measured in the shipped window 2026-08-19.
   *
   * The pane is not mounted here, so the assertion is the **note** rather than the caret: no
   * amount of jsdom can show a pane stealing something no pane is drawing. `consumeCaretNote` is
   * idempotent, so reading it here is a question rather than a write.
   */
  it("keeps the caret for a card that was pressed, not only for one arrowed to", async () => {
    draw();
    const user = userEvent.setup();
    const top = control(RAMP.id, "Arcane Signet")!;

    await user.click(top);

    expect(consumeCaretNote("c-Arcane Signet")).toBe(true);
  });

  /**
   * **The caret can sit on a card's `<li>` rather than on its button, and the arrows have to work
   * from there.**
   *
   * Two routes a reader really takes put it there: `ContextMenu` hands the caret back to the
   * element its handler is attached to, which for a deck card is the `<li>`; and a click on the
   * card's **data line** — a sibling of the button, not a child — lands on that `<li>` as the
   * nearest focusable ancestor. `DECK_CARD_ATTR` is stamped on the *button*, so a `closest` from
   * there finds nothing and every arrow was silently dead. The reader described it as the window
   * eating the focus.
   */
  it("walks from a caret handed back to the card's body rather than its button", async () => {
    // **`menu` is what makes the card's `<li>` focusable at all**, and that is not a fixture
    // detail: `deckCardMenuProps` gives it `tabIndex={-1}` only where a card has a menu to open,
    // because taking the caret is what a menu opener does. Without it `focus()` on that element
    // is a no-op — this repo's own rule, and the reason this test read as a broken handler for
    // one run before the fixture was corrected.
    const onSelect = draw({ actions: { setQuantity: vi.fn(), menu: () => ({ onContextMenu: vi.fn(), onKeyDown: vi.fn() }) } });
    const user = userEvent.setup();
    const body = control(RAMP.id, "Arcane Signet")!.closest<HTMLElement>(`[${CARD_BODY_ATTR}]`)!;

    act(() => body.focus());
    await user.keyboard("{ArrowRight}");

    expect(control(RAMP.id, "Sol Ring")).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith(pile("Ramp").cards[1]);
  });

  /**
   * And the widening stops at the card's own box. The stepper's `+` and `−` sit inside that same
   * `<li>`, so reading "anything inside a card" instead of "the card's body itself" is how the
   * arrows would come to walk the deck out from under a reader adjusting a quantity — and the
   * field guard cannot catch it, because those two are `<button>`s.
   */
  it("leaves the arrows to a control drawn inside the card", async () => {
    // The stepper is what puts a second button inside the card's box, so the guard has something
    // to be about; `menu` is what makes the box focusable, as one test up.
    const onSelect = draw({ actions: { setQuantity: vi.fn(), menu: () => ({ onContextMenu: vi.fn(), onKeyDown: vi.fn() }) } });
    const user = userEvent.setup();
    const body = control(RAMP.id, "Arcane Signet")!.closest<HTMLElement>(`[${CARD_BODY_ATTR}]`)!;
    const inside = body.querySelector<HTMLElement>(`button:not([${DECK_CARD_ATTR}])`)!;

    act(() => inside.focus());
    await user.keyboard("{ArrowRight}");

    expect(inside).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("leaves a press that did not come from a card alone", async () => {
    const onSelect = draw();
    const user = userEvent.setup();
    const section = document.querySelector<HTMLElement>(`[${DECK_GROUP_ATTR}]`)!;

    act(() => section.focus());
    await user.keyboard("{ArrowRight}");

    expect(section).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  /**
   * A modified arrow is somebody else's gesture — the browser's own caret browsing, the window
   * manager's, a shortcut this app has not written yet — and answering one takes a key away with
   * nothing on screen saying why.
   */
  it("does not answer a modified arrow", async () => {
    const onSelect = draw();
    const user = userEvent.setup();
    const top = control(RAMP.id, "Arcane Signet")!;

    // All three are the arrows this view *does* answer unmodified, which is what keeps the case
    // from passing for the wrong reason: hold the modifier over a key nothing is bound to and
    // the assertion is satisfied by the binding that was never there.
    act(() => top.focus());
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await user.keyboard("{Control>}{ArrowRight}{/Control}");
    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");

    expect(top).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  /**
   * **An arrow inside a field belongs to the field**, and the card's own quantity stepper is the
   * one that is really there: an `<input type="number">` drawn *on* a card, where ArrowUp and
   * ArrowDown step the number. A pile heading in rename mode is the other, drawn through
   * `renameCategory`.
   *
   * **Left and right are what this guard is about now** (2026-08-21, #178) — a text caret moving
   * through what the reader typed, and the only two presses the view answers, so the only two it
   * could steal. Up and down are still pressed here and are still the stepper's, which is the
   * browser's doing rather than this guard's now that the view has no branch for them; holding on
   * to them is what keeps the case honest if the walk ever grows an axis back.
   *
   * Two guards deliver this and the test does not care which: the stepper is a **sibling** of the
   * button carrying `DECK_CARD_ATTR` rather than inside it, so the caret is not "on a card" by
   * that test either. Which is exactly why the field test is worth keeping — move the attribute
   * out to the card's body one day and this is the only thing still saying the stepper's arrows
   * are the stepper's.
   */
  it("leaves the arrows to a field drawn on a card", async () => {
    const onSelect = draw({ actions: { setQuantity: vi.fn() } });
    const user = userEvent.setup();
    const field = screen.getByLabelText("Copies of Sol Ring in Main deck");

    act(() => field.focus());
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{ArrowRight}");
    await user.keyboard("{ArrowLeft}");

    expect(field).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  /**
   * **The regression this change can most easily cause**: `CategoryGrip` binds the same two keys
   * to *reordering the pile* and marks each press with `preventDefault()`, and the view's own
   * handler returns early on `defaultPrevented`. So one key means two things, told apart by where
   * the caret is — and if the yield were dropped, this is where it would show.
   */
  it("still lets the grip's own arrows reorder the piles", async () => {
    const moveCategory = vi.fn();
    const onSelect = draw({ actions: { moveCategory } });
    const user = userEvent.setup();
    // Addressed by the pile it moves, never by the whole of its name: how many piles the flow
    // holds is the reordering block's claim and is stated there once.
    const grip = screen.getByRole("button", { name: /^Move Ramp,/ });

    act(() => grip.focus());
    await user.keyboard("{ArrowRight}");

    expect(moveCategory).toHaveBeenCalledWith(RAMP.id, DRAW.id);
    expect(grip).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  /**
   * …and the half of that yield which is easy to lose: a grip at the end of the flow moves
   * **nothing**, and still owns the press. `CategoryGrip` calls `preventDefault()` before it
   * works out whether there is a neighbour, which is what keeps a grip at either end from
   * quietly starting to move the *selection* instead.
   */
  it("keeps a grip's dead-end arrow away from the selection", async () => {
    const moveCategory = vi.fn();
    const onSelect = draw({ actions: { moveCategory } });
    const user = userEvent.setup();
    const grip = screen.getByRole("button", { name: /^Move Draw,/ });

    act(() => grip.focus());
    await user.keyboard("{ArrowRight}");

    expect(moveCategory).not.toHaveBeenCalled();
    expect(grip).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  /** A view mounted read-only still walks: moving the caret is the reader's, and `onSelect` is
   *  what a host does with the card once it has moved. A story and a test both mount this view
   *  without one. */
  it("moves the caret in a view that was given no onSelect", async () => {
    render(<StackView tracksCollection groups={piles} marketplace={TCG} />);
    const user = userEvent.setup();

    act(() => control(RAMP.id, "Arcane Signet")!.focus());
    await user.keyboard("{ArrowRight}");

    expect(control(RAMP.id, "Sol Ring")).toHaveFocus();
  });
});

/**
 * **The deck editor's Grid view draws the deck's own `DeckCardFace`**, as `CardStack` does, so the
 * picture it asks for is the face's — the local cache. `GridView` is a second caller of that face at a different width, and nothing in the type system
 * says a tile has to hold one, so this is the case that would go red for a tile that went back to
 * drawing a picture of its own. Addressed the way `CardStack.test.tsx` addresses the same picture
 * (`container.querySelector("img")`), since the face's `<img>` is decoration and has no `alt` to
 * be found by.
 */
describe("the deck grid's art", () => {
  const draw = () =>
    render(
      <GridView
        tracksCollection
        groups={buildGroups([card({ name: "Sol Ring" })], [RAMP], "category", "alphabetical")}
        marketplace={TCG}
      />,
    );

  it("draws the cached protocol picture", () => {
    const { container } = draw();

    const src = container.querySelector("img")?.getAttribute("src");
    expect(src).toContain("mtgimg");
  });
});

/**
 * One token entry as the four views are handed it — a Treasure, three regular copies of one
 * printing, made by the deck's Sol Ring, with the chin facts and the price `deckTokens.ts` passes
 * through from the row. The `entryKey` follows the printing and the finish unless a case names
 * one, as `deckTokens.ts` derives it — so two tokens built here need two printings.
 */
function tokenView(over: Partial<DeckTokenView> = {}): DeckTokenView {
  const base: DeckTokenView = {
    promoTypes: null,
    oracleId: "o-treasure",
    name: "Treasure",
    typeLine: "Token Artifact — Treasure",
    layout: "token",
    printingId: "p-treasure",
    finish: "nonfoil",
    implicit: false,
    entryKey: "",
    quantity: 3,
    sources: [{ cardId: "c-Sol Ring", name: "Sol Ring" }],
    derived: true,
    state: "auto",
    subtitle: "Colorless · {T}, Sacrifice this token: Add one mana of any color.",
    setCode: "tclb",
    collectorNumber: "5",
    setName: "Commander Legends",
    rarity: "common",
    finishes: '["nonfoil"]',
    unitPrice: 0.25,
    ...over,
  };
  return { ...base, entryKey: over.entryKey ?? tileKeyOf(base.printingId, base.finish) };
}

/** A pile of `tokens` at the rail's last slot, which is where every deck's pile starts — the
 *  column's `DEFAULT -1`. `over` names a slot, or a `moveTo`, where a case is about one. */
function tokenPileOf(tokens: readonly DeckTokenView[], over: Partial<TokenPile> = {}): TokenPile {
  return { tokens, setQuantity: vi.fn(), pickArt: vi.fn(), openCard: vi.fn(), railIndex: -1, ...over };
}

/**
 * The providers a view drawing the token pile needs, and the one it needs that nothing else in
 * this file does: **a query client**. The pile reads the marketplace itself (`useMarketplace`,
 * for its heading's total and every chin's price) rather than having every view thread it, so the
 * four views mount it under a `QueryClientProvider` in the app and must here too.
 *
 * Seeded rather than answered: both marketplace keys are written before the first render and kept
 * fresh for ever, so the pile never reaches for a backend this file has no mock of — `keys.test`'s
 * arrangement. The setting is the one {@link TCG} quotes, so a figure here is in the same money as
 * every pile's heading beside it.
 */
function withTokenProviders(ui: ReactElement): ReactElement {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
  });
  client.setQueryData(MARKETPLACE_KEY, TCG.id);
  client.setQueryData(MARKETPLACE_FEEDS_KEY, []);
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>
  );
}

/**
 * The deck's tokens and emblems as a pile in every view (issue #507) — drawn only when a deck has
 * opted in and has tokens, drawn **last** at the stored index every deck starts at, and never a
 * deck row: its copies and its price are its own heading's, and no pile's count, no pile's total
 * and no card affordance of a deck card can reach it. Where a stored index other than last puts
 * it is the rail block below.
 */
describe.each(VIEWS)("$name token pile", ({ name, render: renderView }) => {
  const TOKEN = tokenView;
  const TOKENS: DeckTokenView[] = [
    TOKEN({}),
    TOKEN({
      oracleId: "o-wurm-d",
      name: "Wurm",
      printingId: "p-wurm-d",
      subtitle: "Colorless 3/3 · Deathtouch",
    }),
    TOKEN({
      oracleId: "o-wurm-l",
      name: "Wurm",
      printingId: "p-wurm-l",
      subtitle: "Colorless 3/3 · Lifelink",
    }),
  ];

  const setup = (tokens: readonly DeckTokenView[] | undefined, groups = GROUPS) => {
    const pile: TokenPile | undefined = tokens === undefined ? undefined : tokenPileOf(tokens);
    const view = render(
      withTokenProviders(
        renderView({ groups, marketplace: TCG, violations: VIOLATIONS, tokenPile: pile }),
      ),
    );
    const root = view.container.querySelector<HTMLElement>(`[${TOKEN_PILE_ATTR}]`);
    return { pile, view, root };
  };

  it("draws no pile when it is given none, or one with no tokens", () => {
    expect(setup(undefined).root).toBeNull();
    cleanup();
    expect(setup([]).root).toBeNull();
  });

  it("draws the pile last, under the heading and the pill of its copies", () => {
    const { root } = setup(TOKENS);
    expect(root).not.toBeNull();
    expect(root).toBe(screen.getByRole("group", { name: TOKENS_HEADING }));
    // Copies, not distinct tokens — three of each of the three (spec §3.1).
    expect(within(root!).getByText("9 tokens and emblems")).toBeInTheDocument();
    // Last among its siblings — and on the two column views, last in the rail.
    expect(root!.parentElement!.lastElementChild).toBe(root);
    if (name === "StackView" || name === "TextView") {
      expect(root!.parentElement).toHaveAttribute(RAIL_ATTR);
    }
    // After every pile of the deck, in document order.
    for (const section of document.querySelectorAll(`[${DECK_GROUP_ATTR}]`)) {
      expect(section.compareDocumentPosition(root!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("steps an entry's copies and opens the printing picker on the one pressed", () => {
    const { pile } = setup(TOKENS);
    const wurm = TOKENS[2];
    fireEvent.click(
      screen.getByRole("button", { name: `Increase ${tokenEntryName("Quantity of", wurm)}` }),
    );
    // The entry's address — its token, its printing and its finish — and never the oracle id
    // alone, which a token with two printings would share between them.
    expect(pile!.setQuantity).toHaveBeenCalledWith(
      { oracleId: "o-wurm-l", cardId: "p-wurm-l", finish: "nonfoil", implicit: false },
      4,
    );
    fireEvent.click(screen.getByRole("button", { name: tokenEntryName("Change the art for", wurm) }));
    expect(pile!.pickArt).toHaveBeenCalledWith(wurm);
  });

  it("opens the card details when the token itself is pressed (issue #619)", () => {
    const { pile } = setup(TOKENS);
    const wurm = TOKENS[1];
    fireEvent.click(screen.getByRole("button", { name: tokenEntryName("Show details for", wurm) }));
    expect(pile!.openCard).toHaveBeenCalledWith(wurm);
    expect(pile!.pickArt).not.toHaveBeenCalled();
  });

  it("gives the two Wurms two different names", () => {
    setup(TOKENS);
    const names = screen
      .getAllByRole("button", { name: /^Change the art for Wurm/ })
      .map((button) => button.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(2);
  });

  it("counts none of its tokens in any pile, and is no deck card", () => {
    const { root } = setup(TOKENS);
    // The fixture's own heading figures, exactly as the heading sweep above reads them.
    expect(screen.getByText("3 cards")).toBeInTheDocument();
    expect(screen.getByText("$4.97")).toBeInTheDocument();
    expect(within(root!).queryByText(/\bcards?\b/)).toBeNull();
    for (const attr of [DECK_CARD_ATTR, CARD_BODY_ATTR, DECK_GROUP_ATTR, SELECTED_ATTR]) {
      expect(root!.querySelector(`[${attr}]`)).toBeNull();
    }
  });
});

describe("StackView token pile", () => {
  it("draws the rail for the pile alone, on a deck with nothing railed", () => {
    const groups = buildGroups([card({ name: "Sol Ring" })], [RAMP], "category", "alphabetical");
    const { container } = render(
      withTokenProviders(
        <StackView
          tracksCollection
          groups={groups}
          marketplace={TCG}
          tokenPile={tokenPileOf([
            tokenView({
              typeLine: null,
              quantity: 1,
              sources: [],
              derived: false,
              state: "manual",
              subtitle: null,
            }),
          ])}
        />,
      ),
    );
    const rail = container.querySelector(`[${RAIL_ATTR}]`);
    expect(rail).not.toBeNull();
    expect(rail!.children).toHaveLength(1);
    expect(rail!.firstElementChild).toHaveAttribute(TOKEN_PILE_ATTR);
  });
});

/**
 * **The pile's place in the rail is the reader's** (spec §3.4) — `decks.token_rail_index`, the
 * number of rail piles drawn above it, spent as a *slot* by Stacks and Text and as *order* by Grid,
 * and not spent at all by Table, whose token section is a list after the table rather than a band
 * among its rows.
 *
 * The deck is the Sideboard and the Maybeboard railed, so a stored `1` has a pile on either side
 * of it and every placement below is a claim about which one it is between.
 */
describe("the token pile's place in the rail", () => {
  const RAILED = buildGroups(
    [...CARDS, card({ name: "Rest in Peace", categoryKind: "side" })],
    [COMMANDER, RAMP, SIDE, MAYBE],
    "category",
    "alphabetical",
  );
  const TOKENS = [tokenView()];

  /**
   * What each of `parent`'s children is called, read the way a screen reader reads it — through the
   * `aria-labelledby` every pile and the token pile carry. A pile's heading holds its name alone,
   * so this is the order of the names and nothing else on the line.
   */
  const names = (parent: Element) =>
    [...parent.children].map((child) => {
      const id = child.getAttribute("aria-labelledby");
      return id === null ? null : (document.getElementById(id)?.textContent ?? null);
    });
  const pileRoot = () => document.querySelector<HTMLElement>(`[${TOKEN_PILE_ATTR}]`)!;
  const railOf = () => document.querySelector<HTMLElement>(`[${RAIL_ATTR}]`)!;

  const renderStacks = (over: Partial<TokenPile> = {}, extra: Partial<ViewProps> = {}) => {
    const pile = tokenPileOf(TOKENS, over);
    render(
      withTokenProviders(
        <StackView
          tracksCollection
          groups={RAILED}
          marketplace={TCG}
          tokenPile={pile}
          {...extra}
        />,
      ),
    );
    return pile;
  };

  it("draws the pile between the Sideboard and the Maybeboard at slot 1, in Stacks", () => {
    renderStacks({ railIndex: 1 });
    expect(names(railOf())).toEqual(["Sideboard", TOKENS_HEADING, "Maybeboard"]);
  });

  /** Review focus 2: an index the rail no longer has — piles switched back on since the pile was
   *  put there — draws the pile last, rather than nowhere or at a slot that is not there. */
  it("draws the pile last for a stored index the rail does not have", () => {
    renderStacks({ railIndex: 7 });
    expect(railOf().lastElementChild).toBe(pileRoot());
    expect(names(railOf())).toEqual(["Sideboard", "Maybeboard", TOKENS_HEADING]);
  });

  it("draws the pile first at slot 0", () => {
    renderStacks({ railIndex: 0 });
    expect(names(railOf())).toEqual([TOKENS_HEADING, "Sideboard", "Maybeboard"]);
  });

  it("names the grip for the pile's place among the rail's piles", () => {
    renderStacks({ railIndex: 1, moveTo: vi.fn() });
    const grip = screen.getByRole("button", { name: `Move ${TOKENS_HEADING}, 2 of 3` });
    expect(grip).toHaveAttribute(GRIP_ATTR);
    expect(within(pileRoot()).getByRole("button", { name: /^Move / })).toBe(grip);
  });

  /**
   * **The grip's arrows are the pile's, and the view's own arrows never see them** — the
   * `defaultPrevented` handshake `CategoryGrip` makes with `onArrowKey`. ArrowRight from slot 1 of
   * a two-pile rail is the last slot, which is stored as `-1` so a pile switched on later lands
   * above the tokens rather than under them; ArrowLeft is slot 0.
   */
  it("steps the pile along the rail with the arrow keys, storing the last slot as -1", async () => {
    const moveTo = vi.fn();
    const onSelect = vi.fn();
    renderStacks({ railIndex: 1, moveTo }, { onSelect });
    const user = userEvent.setup();
    const grip = screen.getByRole("button", { name: `Move ${TOKENS_HEADING}, 2 of 3` });

    act(() => grip.focus());
    await user.keyboard("{ArrowRight}");
    expect(moveTo).toHaveBeenLastCalledWith(-1);
    await user.keyboard("{ArrowLeft}");
    expect(moveTo).toHaveBeenLastCalledWith(0);
    expect(moveTo).toHaveBeenCalledTimes(2);

    expect(grip).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  /**
   * The handshake itself, read off the event: `fireEvent` answers `false` for a press something
   * called `preventDefault()` on. Both arrows claim the press — **the dead end included**, which
   * is the half a tidy would drop: slot 0 has nowhere to go left, sends nothing, and must still
   * keep the press from reaching the view's caret walk.
   */
  it("claims both arrows on the grip, the dead end included", () => {
    const moveTo = vi.fn();
    renderStacks({ railIndex: 0, moveTo });
    const grip = screen.getByRole("button", { name: `Move ${TOKENS_HEADING}, 1 of 3` });

    expect(fireEvent.keyDown(grip, { key: "ArrowLeft" })).toBe(false);
    expect(moveTo).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(grip, { key: "ArrowRight" })).toBe(false);
    expect(moveTo).toHaveBeenCalledWith(1);
    // Up and down are the page's, as they are on a category's grip.
    expect(fireEvent.keyDown(grip, { key: "ArrowDown" })).toBe(true);
  });

  it("draws no grip when the host offers no move", () => {
    renderStacks({ railIndex: 1 });
    expect(screen.queryByRole("button", { name: /^Move Tokens/ })).not.toBeInTheDocument();
  });

  /* ---------------------------------------------------------------- the drag ---------- */

  const sectionOf = (group: CardGroup) =>
    document.querySelector<HTMLElement>(`[${DECK_GROUP_ATTR}="${group.categoryId}"]`)!;
  const pile = (groupName: string) => RAILED.find((group) => group.name === groupName)!;
  /** Give a box somewhere to be, and every wrapper inside it the same rect — the drop targets and
   *  the drag sources are nested `div`s that very nearly fill the box in a real window. */
  const boxAll = (element: HTMLElement, top: number) => {
    boxed(element, top, 50);
    for (const div of element.querySelectorAll("div")) boxed(div, top, 50);
    return element;
  };
  /** Ramp in the flow, then the rail as it is drawn at slot 0 — tokens, Sideboard, Maybeboard —
   *  each 80px below the last so no two overlap. */
  const boxRail = () => {
    boxAll(sectionOf(pile("Ramp")), 0);
    boxAll(pileRoot(), 80);
    boxAll(sectionOf(pile("Sideboard")), 160);
    boxAll(sectionOf(pile("Maybeboard")), 240);
  };
  const tokenGrip = () => screen.getByRole("button", { name: /^Move Tokens & Emblems,/ });

  /**
   * A drop lands the pile **where the target pile is** — `CategoriesDialog`'s rule, which the grip
   * keeps too. From slot 0, the Sideboard is at index 1 of what is drawn, so the pile takes slot 1
   * and goes under it; the Maybeboard is the last pile, so the pile takes the last slot, stored as
   * `-1`.
   */
  it("moves the pile onto a railed pile's place when dropped on it", async () => {
    const moveTo = vi.fn();
    renderStacks({ railIndex: 0, moveTo });
    boxRail();
    const press = { pressOn: tokenGrip() };

    const onSide = await startPointerDrag(pileRoot(), press);
    try {
      expect(onSide.started).toBe(true);
      await onSide.over(sectionOf(pile("Sideboard")));
      await onSide.drop();
    } finally {
      await onSide.cancel();
    }
    expect(moveTo).toHaveBeenLastCalledWith(1);

    const onMaybe = await startPointerDrag(pileRoot(), press);
    try {
      await onMaybe.over(sectionOf(pile("Maybeboard")));
      await onMaybe.drop();
    } finally {
      await onMaybe.cancel();
    }
    expect(moveTo).toHaveBeenLastCalledWith(-1);
    expect(moveTo).toHaveBeenCalledTimes(2);
  });

  /** `useCategoryDragSource`'s collision, avoided the same way: the source declares its own
   *  pointer-only `sensors`, so Space on the grip is not a library drag while the arrows beside it
   *  write a real move. Pressed on a focused button with `user.keyboard`, for that case's reason. */
  it("keeps Space off the grip, so the arrow keys are the only keyboard move", async () => {
    const moveTo = vi.fn();
    renderStacks({ railIndex: 1, moveTo });
    const user = userEvent.setup();

    act(() => tokenGrip().focus());
    await user.keyboard(" ");
    expect(dndManager.dragOperation.status.idle).toBe(true);
    expect(moveTo).not.toHaveBeenCalled();

    await user.keyboard("{ArrowLeft}");
    expect(moveTo).toHaveBeenCalledWith(0);
    expect(dndManager.dragOperation.status.idle).toBe(true);
  });

  /** The flow is not the rail: the pile let go on a flowing pile goes nowhere, and a press on the
   *  pile's name rather than its grip is not a drag at all. */
  it("refuses the flow, and drags only from the grip", async () => {
    const moveTo = vi.fn();
    renderStacks({ railIndex: 0, moveTo });
    boxRail();

    const refused = await startPointerDrag(pileRoot());
    expect(refused.started).toBe(false);
    await refused.cancel();

    const onFlow = await startPointerDrag(pileRoot(), { pressOn: tokenGrip() });
    try {
      expect(onFlow.started).toBe(true);
      await onFlow.over(sectionOf(pile("Ramp")));
      await onFlow.drop();
    } finally {
      await onFlow.cancel();
    }
    expect(moveTo).not.toHaveBeenCalled();
  });

  /**
   * **The two drops on one wrapper, both still working.** A railed pile's reorder wrapper carries
   * the category drop it always had and the token drop beside it, composed in one ref callback — so
   * a railed pile must still take a railed pile. And a pile let go on the token pile goes nowhere:
   * the token pile is in neither category run, and registers no category target at all.
   */
  it("still reorders the rail's own piles, and refuses a pile dropped on the tokens", async () => {
    const moveCategory = vi.fn();
    const moveTo = vi.fn();
    renderStacks({ railIndex: 0, moveTo }, { actions: { moveCategory } });
    boxRail();
    const press = { pressOn: screen.getByRole("button", { name: /^Move Maybeboard,/ }) };

    const onTokens = await startPointerDrag(sectionOf(pile("Maybeboard")), press);
    try {
      expect(onTokens.started).toBe(true);
      await onTokens.over(pileRoot());
      await onTokens.drop();
    } finally {
      await onTokens.cancel();
    }
    expect(moveCategory).not.toHaveBeenCalled();

    const onSide = await startPointerDrag(sectionOf(pile("Maybeboard")), press);
    try {
      await onSide.over(sectionOf(pile("Sideboard")));
      await onSide.drop();
    } finally {
      await onSide.cancel();
    }
    expect(moveCategory).toHaveBeenCalledWith(MAYBE.id, SIDE.id);
    expect(moveTo).not.toHaveBeenCalled();
  });

  /* ------------------------------------------------------------ the other views ------- */

  /** Grid spends the index as order: the pile's group sits among the rail's groups, which are
   *  drawn last on the wall, full width like every other. */
  it("draws the pile's group between the Sideboard's and the Maybeboard's in Grid", () => {
    render(
      withTokenProviders(
        <GridView
          tracksCollection
          groups={RAILED}
          marketplace={TCG}
          tokenPile={tokenPileOf(TOKENS, { railIndex: 1 })}
        />,
      ),
    );
    expect(names(pileRoot().parentElement!)).toEqual([
      "Commander",
      "Ramp",
      "Sideboard",
      TOKENS_HEADING,
      "Maybeboard",
    ]);
  });

  it("draws the pile between the Sideboard and the Maybeboard inside Text's rail", () => {
    render(
      withTokenProviders(
        <TextView
          tracksCollection
          groups={RAILED}
          marketplace={TCG}
          tokenPile={tokenPileOf(TOKENS, { railIndex: 1 })}
        />,
      ),
    );
    expect(names(railOf())).toEqual(["Sideboard", TOKENS_HEADING, "Maybeboard"]);
  });

  /** Table does not spend it: the token section is a list after the table, not a band among its
   *  rows, so there is no place among the rail's bands for it to take (spec §3.4). */
  it("keeps Table's token section after the table whatever the stored index", () => {
    render(
      withTokenProviders(
        <TableView
          tracksCollection
          groups={RAILED}
          marketplace={TCG}
          tokenPile={tokenPileOf(TOKENS, { railIndex: 0 })}
        />,
      ),
    );
    const root = pileRoot();
    expect(root.parentElement!.lastElementChild).toBe(root);
    for (const band of document.querySelectorAll(`[${DECK_GROUP_ATTR}]`)) {
      expect(band.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

/**
 * **A hidden stack draws its heading and none of its cards** (issue #618) — the Stacks view's own
 * affordance, so these drive `StackView` alone. `RAMP` is the one pile in `GROUPS` holding two
 * cards, which is what makes the lift-room case below able to tell hidden from drawn.
 */
describe("StackView hidden stacks", () => {
  const pile = (container: HTMLElement, categoryId: number) =>
    container.querySelector<HTMLElement>(`[${DECK_GROUP_ATTR}="${categoryId}"]`)!;

  it("keeps a hidden stack's heading and figures and draws none of its cards", () => {
    const { container } = render(
      <StackView
        tracksCollection
        groups={GROUPS}
        marketplace={TCG}
        hiddenStacks={new Set([RAMP.id])}
        onShowStack={vi.fn()}
      />,
    );
    const ramp = pile(container, RAMP.id);
    expect(ramp).toHaveAttribute(HIDDEN_STACK_ATTR);
    expect(within(ramp).getByText("Ramp")).toBeInTheDocument();
    expect(within(ramp).getByText("3 cards")).toBeInTheDocument();
    expect(ramp.querySelectorAll(`[${DECK_CARD_ATTR}]`)).toHaveLength(0);
    // Not "Nothing here yet." either: the pile is not empty, it is hidden.
    expect(within(ramp).queryByText("Nothing here yet.")).toBeNull();

    // Every other stack is untouched.
    const commander = pile(container, COMMANDER.id);
    expect(commander).not.toHaveAttribute(HIDDEN_STACK_ATTR);
    expect(commander.querySelectorAll(`[${DECK_CARD_ATTR}]`).length).toBeGreaterThan(0);
  });

  it("draws the eye on the heading's far end, and its press shows the stack", () => {
    const onShowStack = vi.fn();
    const { container } = render(
      <StackView
        tracksCollection
        groups={GROUPS}
        marketplace={TCG}
        hiddenStacks={new Set([RAMP.id])}
        onShowStack={onShowStack}
      />,
    );
    const eye = within(pile(container, RAMP.id)).getByRole("button", { name: "Show Ramp" });
    // After the price, in the figures block — the right side of the heading.
    const price = within(pile(container, RAMP.id)).getByText("$4.97");
    expect(eye.parentElement).toBe(price.parentElement);
    fireEvent.click(eye);
    expect(onShowStack).toHaveBeenCalledWith(RAMP.id);
    // Only on the hidden stack.
    expect(screen.getAllByRole("button", { name: /^Show / })).toHaveLength(1);
  });

  it("draws no eye where the host gives no way to show a stack", () => {
    render(
      <StackView
        tracksCollection
        groups={GROUPS}
        marketplace={TCG}
        hiddenStacks={new Set([RAMP.id])}
      />,
    );
    expect(screen.queryByRole("button", { name: "Show Ramp" })).toBeNull();
  });

  /** A hidden stack has no card to open, so it reserves no room for one to push into. */
  it("reserves no lift room for a stack whose cards are hidden", () => {
    const { container } = render(
      <StackView
        tracksCollection
        groups={GROUPS}
        marketplace={TCG}
        hiddenStacks={new Set([RAMP.id])}
      />,
    );
    expect((container.firstElementChild as HTMLElement).style.paddingBottom).toBe("8px");
  });
});


/**
 * Issue #844 — the deck's two picture views turn a two-sided card over from the card itself: a
 * flip button under the stepper, in the same column, and the face drawn on whichever side the
 * reader left it. A one-sided card gets no button.
 */
describe("flipping a deck card", () => {
  beforeEach(() => resetShownFaces());

  const drawGrid = (cards: DeckCard[], actions?: DeckCardActions) =>
    render(
      <GridView
        tracksCollection
        groups={buildGroups(cards, [RAMP], "category", "alphabetical")}
        marketplace={TCG}
        actions={actions}
      />,
    );
  const delver = () => card({ name: "Delver of Secrets", cardId: "delver", layout: "transform" });
  const faceSrc = () =>
    within(screen.getByRole("list", { name: "Ramp" }))
      .getAllByRole("listitem")[0]
      .querySelector("img")
      ?.getAttribute("src") ?? "";

  it("stands the flip button under the stepper on a two-sided card", () => {
    drawGrid([delver()], { setQuantity: vi.fn(), drop: vi.fn() });
    const flip = screen.getByRole("button", { name: "Flip Delver of Secrets" });
    const less = screen.getByRole("button", { name: /^Decrease Copies of Delver of Secrets/ });
    // One column, the stepper first: `DeckCardControls`' own wrapper holds both.
    const column = flip.parentElement!;
    expect(column).toHaveAttribute("data-no-drag");
    expect(column.contains(less)).toBe(true);
    expect(less.compareDocumentPosition(flip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("offers no flip on a one-sided card", () => {
    drawGrid([card({ name: "Sol Ring" })], { setQuantity: vi.fn(), drop: vi.fn() });
    expect(screen.queryByRole("button", { name: /^Flip / })).toBeNull();
  });

  it("offers the flip even where the deck cannot be stepped — looking is not a write", () => {
    drawGrid([delver()]);
    expect(screen.getByRole("button", { name: "Flip Delver of Secrets" })).toBeInTheDocument();
  });

  it("turns the face to its back and back again", () => {
    drawGrid([delver()]);
    expect(faceSrc()).toMatch(/\/delver\/0$/);
    fireEvent.click(screen.getByRole("button", { name: "Flip Delver of Secrets" }));
    expect(faceSrc()).toMatch(/\/delver\/1$/);
    fireEvent.click(screen.getByRole("button", { name: "Flip Delver of Secrets" }));
    expect(faceSrc()).toMatch(/\/delver\/0$/);
  });
});
