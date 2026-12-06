/**
 * The card modal's right-hand options rail — spec §7's list, and the grimoire figures under it.
 *
 * **It is a list rather than a fixed set of slots, and that is the whole design.** Eight entries
 * are every surface's (`Legality`, `Oracle tags`, `Card text`, `Combos`, `Notes`,
 * `Open on Scryfall`, `Open on EDHREC`, `Open on <marketplace>`) and whatever else a surface
 * contributes arrives as {@link RailAction}s — so the deck editor's nine and the search wall's
 * eight are one component drawing a longer or a shorter list, rather than a component with eight
 * named slots plus a hole for the extras. A rail built the other way makes "how many options does
 * this surface have" a fact about *this file*, which is the one place it cannot be known.
 *
 * **The list is in two blocks and the boundary is whether the press stays in the app.** The first
 * five rows open a surface of this app and are named for it — nouns, `Legality`, `Oracle tags`,
 * `Card text`, `Combos`, `Notes`; the last three leave, and are verbs saying where to. `Combos`
 * joined the first block on 2026-09-08 for issue #359 and `Notes` on 2026-09-10 for issue #447,
 * and each went at the *end* of it for the reason the ladder below is fixed: nothing a reader has
 * already learnt the position of moves.
 *
 * **The three `Open on` rows are a ladder, not a list, and are deliberately not alphabetical**
 * — the context menu's `Open on` submenu's own argument. Scryfall is where the card's data came
 * from and EDHREC is the same entry on every card, so both hold still; the marketplace row
 * changes name with a Settings choice, and it goes last so the two rows a reader has learnt the
 * position of never move when they change marketplace. It is **the selected marketplace and
 * only that one**: a rail offering all five would be a marketplace picker, which Settings
 * already is. The two joined Scryfall on 2026-09-08 for issue #402.
 *
 * **It is a column at every rung and a column in two different places.** At `@min-[900px]/card`
 * and above it is the panel's third grid column; below `@min-[640px]/card` there are no columns
 * at all and its entries join the single scroller under this same **Options** heading. That
 * placement is the host's (`CardDetailModal`); all this file draws is a `flex flex-col` that
 * works in either, which is why nothing here positions itself.
 *
 * **The one thing it says about its own height is a floor at the widest rung**, and it is not an
 * exception to that: `min-h-full` claims the column the host has already given it rather than
 * asking for a place, and it exists only so the grimoire block's `mt-auto` has free space to
 * absorb. Both are at `@min-[1200px]/card` and neither means anything without the other.
 */
import { ExternalLink } from "lucide-react";
import { useId } from "react";
import { edhrecCardUrl, openExternal, scryfallCardUrl } from "@/lib/externalLinks";
import type { Finish } from "@/lib/finish";
import { FOCUS } from "@/lib/focus";
import type { CardDetail, DeckVariant } from "@/lib/ipc";
import type { Marketplace } from "@/lib/marketplace";
import { PRESS_SOFT } from "@/lib/motion";
import { useAppStore, type CardOverlay } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { CardModalScope } from "./cardModalScope";
import { openMarketplaceForCard } from "./openMarketplace";
import { refusedOpen } from "./refusedOpen";

/** One surface-specific rail entry — a word and what pressing it does, and nothing else. */
export interface RailAction {
  label: string;
  onSelect: () => void;
}

/**
 * What the **In your grimoire** block states.
 *
 * **`deck` is not in the plan's shape and had to be added, because nothing else can answer it.**
 * The block's deck line reads `4× in Burn spells · Actual`, and of its three parts
 * {@link CardModalScope.deck} carries two — `categoryName` and `variant` — while the *quantity*
 * is on no field this component can reach: `PaneDeckContext` is a slot (deck, category, printing,
 * list, finish) and deliberately holds no count, since a count changes under an open modal every
 * time the stepper is pressed. The host has the deck in hand and passes the number down beside the
 * other three, which keeps the four figures one prop rather than three plus an exception.
 *
 * `null` outside a deck, and the line is drawn only when {@link CardModalScope.deck} is non-null
 * *and* this is a number — the two agree by construction at the one host that fills them.
 */
export interface RailCounts {
  owned: number;
  wished: number;
  decks: number;
  /** Copies in the deck row the card was opened out of, or `null` outside a deck. */
  deck: number | null;
  /**
   * Copies of this **card** — any printing, any pile — in the list the deck editor behind the
   * modal is drawing, or `null` when no editor is on screen (issue #1776). Not {@link deck}: that
   * is one row, and this is the answer to "is it already in my deck?", which a card opened out of
   * the docked search column asks with no row behind it. `0` is drawn — it is the answer.
   */
  inDeck: number | null;
}

/**
 * The app's two words for a deck's two lists, as the deck editor's own tabs and the card menu's
 * deck submenu already spell them.
 *
 * **`Actual`, not `Live`**, and **neither is `mainboard`** — the mockup's word, which this app has
 * no concept of: a deck here is `live`/`theory` with user-named categories, so a line reading
 * "mainboard" would be naming something the reader cannot see anywhere else in the app. Written
 * out rather than derived, so the two spellings are greppable.
 */
const VARIANT_LABEL: Record<DeckVariant, string> = { live: "Actual", theory: "Theory" };

/**
 * A rail entry's box — 44px tall and the full width of the rail, left-aligned.
 *
 * 44px is the touch floor the phone rung is drawn at, and it is the height at *every* rung rather
 * than a rung-specific one: the rail is the same list of the same options wherever it lands, and a
 * control that changed height with the panel would be a second thing for a reader to re-find.
 *
 * {@link PRESS_SOFT} rather than {@link import("@/lib/motion").PRESS}, for its own documented
 * reason — these are as wide as the column they sit in, and a full-width row dipping 3% reads as
 * the panel moving rather than as a button going down.
 *
 * Exported for `NewPrintingDialog` (issue #514), which was asked to look like this modal: its
 * deck rows are rail entries in everything but the list they are in, and a copied class string is
 * the drift this repo has already paid for twice.
 */
export const RAIL_ENTRY = cn(
  // `px-5` rather than the `px-3` this shipped with: the mockup draws these at 22px and the
  // tighter inset read as cramped against a 44px-tall control. It also lifts the column's own
  // `max-content` contribution, which is why the rail's track carries a floor rather than a
  // fixed width — see the grid in `CardDetailModal`.
  "flex h-11 w-full items-center gap-2 rounded-md border border-border px-5 text-left text-sm",
  "text-text hover:border-accent/40 hover:text-accent",
  PRESS_SOFT,
);

/** What the list draws, once the seven common entries and the surface's own are one array. */
interface RailEntry extends RailAction {
  /** Drawn after the label and `aria-hidden`, so it is never part of the accessible name. */
  external?: boolean;
}

export function CardModalRail({
  card,
  scope,
  actions,
  counts,
  marketplace,
  finish,
}: {
  card: CardDetail;
  scope: CardModalScope;
  /** Surface-specific entries, appended after the seven common ones. */
  actions: readonly RailAction[];
  /** owned / wished / decks, and the deck line when there is one. */
  counts: RailCounts;
  /**
   * The marketplace Settings quotes prices from — the one the last `Open on` row is named after.
   *
   * A prop rather than `useMarketplace()` called here, for `cardMenu`'s reason: the host already
   * holds it (every priced read in the modal carries it in its key), and a rail that read a
   * query of its own would need a provider under every test and story that draws it alone.
   */
  marketplace: Marketplace;
  /**
   * The finish the surface that opened this card named, or `null`.
   *
   * **The same argument the `marketplace` prop above carries, one field over.** The host already
   * holds it — it reads `paneFinish` to seed `CardModalArt`'s foil view and has the deck slot in
   * hand for the swap offers — and a rail that read a store or a query of its own to answer this
   * would need a provider under every test and story that draws it alone.
   *
   * It is what sends the last row to the *foil* listing for a foil copy rather than to the card's
   * default one, and `null` is a complete answer rather than a gap: with nothing named,
   * `openMarketplaceForCard` asks the printing whether it is sold in only one finish, and asserts
   * no printing at all when it is sold in several.
   */
  finish: Finish | null;
}) {
  const optionsId = useId();
  const grimoireId = useId();
  const openOverlay = useAppStore((s) => s.openCardOverlay);

  // The five overlays are one store field with one writer, so naming which is the whole of what
  // an entry does — see `AppState.cardOverlay`, where the single-field shape is argued. Nothing
  // here holds open-state of its own, which is what makes at most one of them open true by
  // construction rather than by four call sites agreeing. It is also what a test here has to
  // assert the *argument* of: every one of these rows calls this same writer, so a check that
  // only counts the calls passes against a row wired to the wrong overlay.
  const overlay = (which: CardOverlay) => () => openOverlay(which);

  const entries: RailEntry[] = [
    { label: "Legality", onSelect: overlay("legality") },
    { label: "Oracle tags", onSelect: overlay("oracleTags") },
    { label: "Card text", onSelect: overlay("cardText") },
    // **`Combos`, not `View combos`** — issue #359. Every row in this block is a noun naming the
    // surface it opens and every row below it is a verb saying where the press goes; a verb here
    // would say this one leaves the app, which is the one thing the two blocks are separated to
    // tell a reader. The combos it opens are Commander Spellbook's, which is a fact about an
    // *interaction* rather than about this card's text — so it is the one option in this block
    // that no amount of reading the card beside it could answer.
    { label: "Combos", onSelect: overlay("combos") },
    // **`Notes`, not `View notes` or `Add a note`** — issue #447, and the row above states the
    // rule it is obeying. A verb here would say the press leaves the app, which is the one thing
    // the two blocks are separated to tell a reader; and `Add a note` would be a verb that is
    // also a lie, since nothing on this surface writes one — a note is written in the deck that
    // holds the card, and this row only reads.
    //
    // What it opens is every note naming this card in **every** deck, which is the one question
    // a deck's own notes band cannot answer: the reader may have opened this card from the
    // collection, from search, or from a different deck entirely.
    { label: "Notes", onSelect: overlay("notes") },
    {
      label: "Open on Scryfall",
      external: true,
      // `openExternal` is the app's single call that leaves it, and it is made **on the press**:
      // a rail that merely offers Scryfall must not have visited it. Never a raw `window.open` —
      // in a Tauri webview that navigates the app's own window. The URL is built by
      // `scryfallCardUrl`, which lowercases the set code and escapes a collector number like
      // `1556★`; assembling it here would be a second spelling of a documented permalink.
      onSelect: () =>
        refusedOpen(openExternal(scryfallCardUrl(card.setCode, card.collectorNumber)), "Scryfall"),
    },
    {
      label: "Open on EDHREC",
      external: true,
      // By name, to EDHREC's own router — the shape Scryfall publishes as a card's EDHREC link.
      // `edhrecCardUrl` says why the name goes whole; nothing here slugs it.
      onSelect: () => refusedOpen(openExternal(edhrecCardUrl(card.name)), "EDHREC"),
    },
    {
      // `Open on TCGplayer`, `Open on Card Kingdom`… — the label follows the setting, which is
      // why this row is last (see the file comment).
      //
      // **The exact product page where the app can name one, and the name search everywhere
      // else** (2026-09-09). What stood here read *a search for the name rather than a product
      // page, for `externalLinks`' reason: no priced site publishes one this app can derive* —
      // and that is still true of four of the five and stopped being true of TCGplayer, whose
      // product id Scryfall carries on every printing it sells.
      //
      // **Which page, and whether a printing can honestly be asserted on it, is
      // `openMarketplaceForCard`'s decision and not this row's.** The context menu draws the same
      // row for the same card (`cardMenu`'s `Open on →`), so a rail that branched on the
      // marketplace here would be a second copy of that table — and two copies is how the menu
      // comes to open a foil listing where the rail opens a plain one for the card sitting under
      // both of them. All this row supplies is the four facts only a surface knows: which printing,
      // its name, the finish the surface named, and the finishes the printing is sold in.
      //
      // Caught and said, exactly like the two rows above and the menu's `Open on` row: every way
      // the exact page cannot be had already falls back to the search *inside* that helper, so a
      // rejection arriving here means the open itself was refused — which used to be swallowed.
      label: `Open on ${marketplace.label}`,
      external: true,
      onSelect: () =>
        refusedOpen(
          openMarketplaceForCard({
            marketplace,
            cardId: card.id,
            cardName: card.name,
            finish,
            finishes: card.finishes,
          }),
          marketplace.label,
        ),
    },
    ...actions,
  ];

  const deckLine =
    scope.deck === null || counts.deck === null
      ? null
      : // One text node rather than a number and a label in two elements: a CSS `gap` is not a
        // word separator to the accessible-name computation, so a split line reads as
        // "4×in Burn spells" both to a `getByText` and to a screen reader.
        `${counts.deck}× in ${scope.deck.categoryName} · ${VARIANT_LABEL[scope.deck.variant]}`;

  return (
    // **`min-h-full` is what makes the grimoire block's `mt-auto` below mean anything, and it is
    // half a fix on its own.** An auto margin absorbs a flex line's *free* space, and a column
    // sized to its own content has none — so the block would sit directly under the options list
    // at every width, the class present and inert, and jsdom would report both classes correctly
    // either way. The column that holds this rail is a grid item and therefore already stretches
    // to the row (`CardDetailModal`'s third track); what was content-height is this box inside
    // it, which is why the floor goes here rather than on the host.
    //
    // **A floor rather than a height**: that host box is `overflow-y-auto` at `@min-[900px]/card`
    // and up, so a rail whose entries outgrow the picture beside it still grows and scrolls —
    // `h-full` would pin it to the row and put the last entries under the fold on a surface with
    // enough actions.
    //
    // Only at the rung that draws the block. Below `@min-[1200px]/card` the grimoire section is
    // `hidden` and the rail is the options list alone, where a stretched column would buy nothing
    // and — at the 640 rung, where this sits in the grid's `auto` row under the controls — a
    // percentage floor against an auto-height row resolves to nothing anyway.
    <div className="flex flex-col gap-5 @min-[1200px]/card:min-h-full">
      <section aria-labelledby={optionsId} className="flex flex-col gap-2">
        <h3 id={optionsId} className="text-xs uppercase tracking-wide text-dim">
          Options
        </h3>
        {/* A list, so a reader moving item to item is told how many there are — which is the
            part that differs per surface and the one thing a heading cannot say. */}
        <ul className="flex flex-col gap-1.5">
          {entries.map((entry) => (
            <li key={entry.label}>
              <button type="button" onClick={entry.onSelect} className={cn(RAIL_ENTRY, FOCUS)}>
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.external === true && (
                  <ExternalLink className="size-4 shrink-0 text-dim" aria-hidden="true" />
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* **Hidden below `@min-[1200px]/card`**, which is artboard `2c` (906–1501px) dropping the
          block and `1a` (1502+) keeping it. The middle rung is where the panel is three columns
          and the rail has the least room, and these figures are the part of it a reader can get
          from the wall they came from — the tile's own owned badge — so they are what goes.

          The fold is measured on the panel's `@container/card`, declared by `Dialog`'s `container`
          prop; this only queries it. `@min-[…]` rather than the bare `@[…]`: both compile to the
          identical rule on this build, and one spelling per repo is what makes a grep for a rung
          find every site. Written out whole, because Tailwind scans source text for whole class
          names and an interpolated one emits no rule at all.

          **jsdom applies no container query and every box is 0**, so nothing in the suite can see
          this fold happen — the test pins the class, and the widths are settled in the window.

          **`mt-auto` is what puts it at the foot of the rail rather than under the options
          list**, which is the mockup's `margin-top: auto` and the reason the root above carries a
          floor: an auto margin takes the free space of a flex line, and there is none in a column
          that is as tall as its own content. The two classes are one change and neither works
          alone. At the same rung as the block itself, so nothing is asked of a column that is not
          drawing it. */}
      <section
        aria-labelledby={grimoireId}
        className="hidden flex-col gap-2 border-t border-border pt-4 @min-[1200px]/card:mt-auto @min-[1200px]/card:flex"
      >
        {/* **`text-accent` rather than the `text-dim` every other heading in this column takes,
            and it is the one exception on purpose.** `Options` labels a list of things to press;
            this labels the only block in the modal that is about the reader's own collection
            rather than about the card, and the accent is what this app already uses to say "this
            is yours" (`OwnedBadge`, the deck line's own `4×`). Nothing else in the rail may take
            it — a second accented heading here would make it a decoration rather than a mark. */}
        <h3 id={grimoireId} className="text-xs uppercase tracking-wide text-accent">
          In your grimoire
        </h3>
        <dl className="flex flex-col gap-1 text-sm">
          <GrimoireFigure label="Owned" value={counts.owned} />
          <GrimoireFigure label="Wished" value={counts.wished} />
          <GrimoireFigure label="In decks" value={counts.decks} />
          {counts.inDeck !== null && <GrimoireFigure label="In this deck" value={counts.inDeck} />}
        </dl>
        {deckLine !== null && <p className="text-xs text-dim">{deckLine}</p>}
      </section>
    </div>
  );
}

/** One figure — the word on the left, the number pushed to the right by `justify-between`. */
function GrimoireFigure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-dim">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
