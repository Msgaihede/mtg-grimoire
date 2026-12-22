/**
 * The marks a card in a deck can carry, in one place because several surfaces draw them.
 *
 * The stack, the table, the text columns, the grid and the categories panel all say the same
 * three things about a card, and the spec is explicit that **a rule break and a game changer
 * must never be confusable** — one is a problem, the other is a fact about a powerful card.
 * That is only true if they are drawn the same way everywhere, which is what this file buys.
 *
 * Four things separate them and every surface keeps all four: the words (`RULE BREAK` spelled
 * out against a glyph that spells nothing), the colour (destructive against the count tag's own
 * foreground, which `labelFgCss` computes for legibility on the label's fill and so is never a
 * red), the place (over the card's art against its title bar) and the card's own edge, which
 * only a rule break changes. The place is the caller's, so it rides in `className`; the other
 * three are here.
 *
 * **Two of those clauses read differently until 2026-09-08, and both moved rather than
 * weakened**, when the game changer stopped being a mark of its own and became the crown on
 * {@link QuantityTag}: the words were *two letters* (`GC`) and the colour was *a fixed gold*.
 * One gold for one fact was that mark's rule and is `components/GameChangerMark`'s still,
 * wherever the crown is a mark in its own right on somebody else's artwork. What a crown printed
 * *on* a fill the reader picked cannot be is a fixed colour — so here the separation is carried
 * by the fill being a label's, which is a thing no rule break ever wears.
 *
 * **That "the place is the caller's" used to be justified by the two card-face views putting the
 * marks in different corners, and since 2026-09-08 they do not.** The stacked card and the Grid
 * tile draw one `DeckCardFace`, so every mark on both is in the same corner of the same strip and
 * `className` is carrying nothing about *place* on either of them. It stays a caller's argument
 * because the surfaces that are **not** a card face still decide it — a table cell and a 22px text
 * line have no corners at all. **What the two card faces no longer differ about is the game
 * changer**, which was the one thing left: the stack had the room to stamp a ribbon and the
 * 165px tile did not, so one fact took two drawings and `DeckCardFace` a prop to pick between
 * them. Folded into {@link QuantityTag} the same day, it costs 14px of a mark both views already
 * draw — so the two are the same marks in the same places, and no width argument is left in this
 * file.
 *
 * **{@link TheoryMatchMark} joined them on 2026-08-20 and made that rule load-bearing rather
 * than merely observed**, because it is a *tick* — the one glyph a reader could take for "this
 * card is fine". It is why `RULE BREAK` is now in the bottom-left corner of a stacked card
 * instead of the top-right one it had held: the four separations are cheap to keep while the
 * marks are apart and impossible to trust while they are adjacent. See that component.
 *
 * **The theory mark's third tier arrived on 2026-09-08 wearing a red by default, and that is the
 * hardest case the four separations have had to carry.** `unplanned` — a live row the plan does
 * not ask for at all — is filled from `--color-theory-unplanned`, whose default `#e2484f` is a
 * red, and {@link RuleBreakMark} is red too. What still tells them apart is every separation but
 * the colour, and each of them holds here as strongly as it ever did: the **place** (a filled
 * banner in the card's top-right corner against a hairline box in the bottom-left), the **shape**
 * (a fill with a glyph on it against an outline with two words in it), the **words** (*Not in the
 * theory list* — a fact about the reader's own plan — against a rules finding naming a format),
 * and the card's own **edge**, which only a rule break changes. The default is also deliberately
 * *not* the destructive paint: `--destructive` renders `#ff6467` and this is a deeper, less
 * chromatic red chosen so the two are not one colour even before the other three separations are
 * counted. And as with the other two tiers the colour is the reader's to defeat in
 * Settings → Appearance — which is exactly why the separations that are structural are the ones
 * the rule rests on.
 *
 * ## A fifth fact landed on 2026-09-10, and it is where the four separations stopped being enough
 *
 * A deck note (issue #447) is a thing the reader wrote about a card, and a card the reader has
 * written about wants a mark. **There was no corner left to put one in**, which is the finding
 * rather than the complaint: top-left is {@link QuantityTag}'s, top-right is
 * {@link TheoryMatchMark}'s, bottom-left is {@link RuleBreakMark}'s since 2026-08-20, and the marks
 * strip is `overflow-hidden` and was measured overflowing a 165px tile by **11px** with only the
 * marks it already draws. So the four separations could not have been satisfied by a new mark at
 * all — **place** was the one a reader takes in first and there was no place to take.
 *
 * So the note is folded **into** {@link QuantityTag}, beside the crown, which is `crowned`'s own
 * precedent read one fact later: a fifth fact costs 14px of a mark both card-face views already
 * draw rather than a corner nobody has. A card that is both a game changer and noted draws **both
 * glyphs and the number** — see {@link CountTag.noted} for why neither may stand for the other.
 *
 * **On the two row views the separation is _shape_ rather than place**, and that is the one thing
 * about this mark a new reader gets wrong: `TableView` and `TextView` have no corners at all, so
 * {@link NoteMark} sits inline beside {@link LabelDot} — a stroked glyph against an 8px filled
 * square. The mark takes **no colour of its own** on either surface: the label colours are what a
 * label means and gold is what a picked card wears, so a sixth vocabulary word would have been
 * spent saying something the shape already says.
 *
 * ## Every one of these is `aria-hidden`, and that is deliberate
 *
 * It is `FoilOverlay`'s rule, for `FoilOverlay`'s reason. Three of these five surfaces draw a
 * card as a **button with an explicit `aria-label`**, and an `aria-label` *replaces* the
 * element's content for naming purposes — so an `sr-only` span inside one of these marks is
 * announced to nobody at all, which is worse than no text, because it looks accessible. The
 * mark is the decoration; the **statement** is `deckCardName` in `cardControl.ts` on those
 * three, and text the surface owns on the two that are not buttons (`TableView` writes its
 * own `sr-only` beside the badge, in a cell, where it is really read).
 *
 * Adding a mark here means asking which of those two says it in words.
 */
import { Check, StickyNote, X } from "lucide-react";
import type { SVGProps } from "react";
import { COUNT_TAG_BOX_MIRRORED, COUNT_TAG_SLANT_MIRRORED, CountTag } from "@/components/CountTag";
import { FinishMark } from "@/components/FinishMark";
import { useTooltip } from "@/components/tooltip/useTooltip";
import { playedFinish } from "@/lib/finish";
import { gameChangerLabel } from "@/lib/gameChangers";
import { finishTreatments } from "@/lib/treatment";
import type { DeckCard } from "@/lib/ipc";
import { LAYER } from "@/lib/layers";
import { cn } from "@/lib/utils";
import { labelColorCss, labelFgCss } from "./labelColors";
import { THEORY_TIER_NAMES, type TheoryMark, type TheoryTier } from "./theoryMatch";

/**
 * The one label a card wears, as an 8px chip in its own colour with the name one hover away.
 *
 * A dot rather than a word: a label is a mark the reader put there and already knows, and a
 * 224px column has no room for a second word beside a card's name.
 *
 * **8px is its size on a card at 100% zoom, and since 2026-09-08 no caller draws it on a card.**
 * The Grid view laid this on a zoomable card face, which is why the size reads that card's
 * `--mark-scale` (`lib/cardZoom.ts`) rather than being a flat 8; that view draws the shared
 * `DeckCardFace` now, where the label and the copy count are folded into one {@link QuantityTag}
 * exactly as they are on the stack. So the two call sites left — `TableView`'s Labels column and
 * `TextView`'s line — both take the `, 1` fallback, and **the scaled expression is kept rather than
 * flattened**: it costs nothing where the variable is unset, and a dot on a card face is what this
 * mark is *for* wherever one comes back. The 1px ring around it does **not** scale — it is a
 * hairline separating the dot from whatever it sits on, which is a job one pixel does at every
 * size.
 */
export function LabelDot({
  name,
  color,
  className,
}: {
  name: string;
  /** The stored palette token, never a CSS colour — see `labelColors.ts`. */
  color: string | null;
  className?: string;
}) {
  const tip = useTooltip();
  return (
    <span
      aria-hidden="true"
      // Redundant with the button's own name: the label's word is already one of
      // `deckCardName`'s clauses (`card.labelName`), so the hint here is for the pointer only —
      // `describes: false` leaves `aria-describedby` unset, which an `aria-hidden` span could
      // not usefully carry anyway.
      {...tip(name, { describes: false })}
      style={{ backgroundColor: labelColorCss(color) }}
      className={cn(
        "size-[calc(0.5rem*var(--mark-scale,1))] shrink-0 rounded-[2px]",
        "shadow-[0_0_0_1px_var(--color-bg)]",
        className,
      )}
    />
  );
}

/**
 * What the note glyph means, in words, said once so that the tag's tooltip, the row views' inline
 * mark and `deckCardName`'s clause cannot drift apart (2026-09-10, issue #447).
 *
 * **"Has a note" and not "Noted", "Note" or "1 note".** It is the shortest true sentence, and each
 * of the three it beat is wrong in its own way: *Noted* is an adjective a reader has to be taught,
 * *Note* is the noun for the thing rather than a statement about the card, and a **count** would be
 * a number this mark deliberately does not carry — a card may be named by five notes and the mark
 * says the same thing for all five, because what it is for is telling a reader there is something
 * to read rather than how much of it there is. It stays singular for that reason: `a note` is what
 * makes the sentence true at one, and it is not falsified at five.
 *
 * **Capital `H`, like {@link gameChangerLabel}'s capital `G`**, because both are clauses joined
 * by ` · ` into a phrase whose earlier clauses are the card's own label and its count — a
 * mid-phrase lowercase would read as a continuation of the clause before it rather than as a fact
 * of its own.
 */
export const NOTE_MARK_LABEL = "Has a note";

/**
 * A card a deck note names, for the two views that draw **no art** — the table's rows and the text
 * columns (2026-09-10, issue #447).
 *
 * The card-face views fold this fact into {@link QuantityTag}, beside the crown. These two have no
 * corners and no tag to print it on, so the glyph stands inline — which is exactly where
 * {@link LabelDot} already stands, and **shape is the whole of what separates the two**: a stroked
 * outline against an 8px filled square. That is the file header's four separations with *place*
 * unavailable and *colour* deliberately declined, which leaves shape and words carrying it, and
 * both are stated rather than assumed here.
 *
 * ## It takes no colour of its own
 *
 * `currentColor` and no colour utility, so it is the row's own text colour. There was none to give
 * it: the label colours are what a **label** means (the dot beside it may be wearing any of
 * them), gold is what a picked card wears, and destructive is a rule break. A mark that borrowed
 * one of those would be saying a second thing by accident, and this mark has only one thing to say.
 *
 * ## It names itself, where the marks on a card face do not
 *
 * {@link DeckFinishMark}'s arrangement and its argument verbatim: a `role="img"` with the fact as
 * its accessible name. `TableView` draws rows, and a name inside a **cell** is really read;
 * `TextView`'s row is a button with an explicit `aria-label`, which *replaces* its content for
 * naming, so there it is decoration and the word is `deckCardName`'s. Neither surface has to
 * remember which — a named glyph is free to be either, where an `sr-only` span inside a labelled
 * button would be text announced to nobody.
 *
 * **The name is one text node**, which is not a detail: a CSS `gap` is not a word separator to name
 * computation, so a label and a count in two spans compute to `Missing2`. There is one string here
 * and it is {@link NOTE_MARK_LABEL}.
 *
 * No `--mark-scale`: neither surface is a card face, so neither zooms. 12px, which is
 * {@link DeckFinishMark}'s glyph and {@link TheoryMatchBadge}'s on the same line.
 */
export function NoteMark({ className }: { className?: string }) {
  const tip = useTooltip();
  return (
    <StickyNote
      // The word, not the shape — `FinishMark`'s rule: a screen reader saying "sticky note" beside
      // a card's name would be describing the icon rather than the card.
      role="img"
      aria-label={NOTE_MARK_LABEL}
      // See the identical cast in `FinishMark` and `GameChangerMark`: `TooltipBinding`'s handlers
      // are typed against `HTMLElement`, and this anchor is the lucide `<svg>` glyph itself.
      // `describes: false` — the name above already *is* the sentence, so an `aria-describedby`
      // would be the same words twice.
      {...(tip(NOTE_MARK_LABEL, { describes: false }) as SVGProps<SVGSVGElement>)}
      className={cn("block size-3 shrink-0", className)}
      strokeWidth={2}
    />
  );
}

/**
 * The copy count as a **filled tag in the card's own label colour**, crowned where the card is one
 * the format calls a game changer — the deck's card-face mark, and the one place three facts about
 * a card are drawn as a single object.
 *
 * ## Why the label and the count were merged
 *
 * The stack draws whole card faces, and the only part of a collapsed one the reader sees is a
 * 34px strip. Two separate marks in it — an 8px dot and a grey count chip — spend that strip
 * twice to say two things a reader takes in as one ("three of these, and they are my ramp").
 * So the count is *printed on* the tag: one object, one glance, and the strip keeps room for
 * the printed name underneath it.
 *
 * ## Why the game changer joined them (2026-09-08)
 *
 * The same argument made a second time, against a third mark and a strip that had run out of room.
 * The fact was a *second object* in that strip — a stamped gold ribbon on the stacked card,
 * `components/GameChangerMark`'s crown on the Grid tile, which is why one fact needed two drawings
 * and a `gameChanger` prop to pick between them. All three marks are sized off `--mark-scale`, so
 * none of them narrows when the card does: the ribbon overflowed a 165px tile by 11px into an
 * `overflow-hidden` face and clipped the plan's tick at every stop of the zoom ladder, which is
 * the measurement in `GameChangerMark`'s header. Folded in, the fact costs **14px of this tag** —
 * an 11px crown and a 3px gap — instead of an object of its own, and the two card-face views are
 * back on one drawing.
 *
 * {@link CountTag.crowned} carries the rest, including what survives of *one fact, three drawings,
 * a difference of room and never of meaning*: the fact and the meaning survive, the room argument
 * is spent, and a deck draws one glyph on all four of its views.
 *
 * **An unlabelled card is grey** — {@link CountTag}'s own `NEUTRAL_COUNT_PAINT`, never the gold a
 * missing token falls to. A filled mark has to be some colour, and if the unlabelled one were
 * gold then gold would stop being something a label says. This is the one caller that draws the
 * distinction, which is why it passes `paint` for a label and nothing at all without one. **The
 * crown is drawn in whatever that decides** and never in gold, which is the same sentence read
 * from the other end: gold on a Gold-labelled tag would be a glyph nobody can see, and gold on an
 * azure one would be the only mark in the strip ignoring the label it stands on.
 *
 * **The box is {@link CountTag}'s and no longer this file's** — the slant, the height, the mono
 * face, the crown, the `aria-hidden` and the number-with-no-`×`. It sits on the `components/`
 * shelf because that geometry is a primitive rather than this feature's shape, which is that
 * component's own argument and outlived the second caller it was first moved for. What stays here
 * is what makes this one a *label*: the colour it is filled with, the sentence naming all three
 * facts, and the z-index below.
 *
 * ## Why the note joined them (2026-09-10)
 *
 * The same argument a third time, and the first one that was never about room running out. A deck
 * note (issue #447) is a fifth per-card fact, and there was **no corner left to draw it in** — the
 * file header has the census and the 11px overflow measurement. So it is folded in here beside the
 * crown, at the same 14px, and a card that is both a game changer and noted draws **both glyphs and
 * the number**: two facts, two glyphs, one object. {@link CountTag.noted} carries the geometry and
 * {@link NOTE_MARK_LABEL} the words; the row views draw {@link NoteMark} instead, because they have
 * no tag to print it on.
 *
 * {@link LabelDot} is untouched and is still what the table, the text columns and the categories
 * panel draw — a row has a column for the count and does not need the two folded together.
 */
export function QuantityTag({
  quantity,
  name,
  color,
  gameChanger,
  cardName,
  noted = false,
  className,
}: {
  quantity: number;
  /** The label's name, or `null` for an unlabelled card. `deck_cards` answers `labelId`,
   *  `labelName` and `labelColor` as a set — all three `null` together — so this decides
   *  both. */
  name: string | null;
  /** The stored palette token, never a CSS colour — see `labelColors.ts`. */
  color: string | null;
  /**
   * Whether this card is one the format calls a game changer — the crown on the tag, and the
   * clause on the sentence.
   *
   * **Required, and deliberately not defaulted**, which is the argument
   * {@link TheoryMatchMark.mark} makes about its tier, one component down: a mark is a thing a
   * reader believes at a glance, so a caller that has not thought about the fact must not be able
   * to draw a tag quietly saying the card is ordinary.
   * `false` is a claim; an omission is not one, and this is the only mark on a deck's card face
   * that says the fact at all now.
   */
  gameChanger: boolean;
  /** The **card's** name, where {@link name} is its label's — read only on a crowned tag, to say
   *  which Game Changer category the card is in (issue #1801). Without it the clause is the bare
   *  fact. */
  cardName?: string;
  /**
   * Whether a **deck note** names this card — the second glyph in the tag, and a second clause on
   * the sentence (2026-09-10, issue #447).
   *
   * **Optional and defaulting to `false`, where {@link gameChanger} above is required — and the
   * asymmetry is deliberate rather than an inconsistency.** `gameChanger` is required because it is
   * the *only* thing on a deck's card face that says the fact at all, so a caller that had not
   * thought about it would be drawing a tag quietly claiming the card is ordinary. A note is not
   * like that: the deck's Notes band lists every note whether or not any card wears a mark, so an
   * unmarked card is a card whose note the reader finds one press away rather than a fact nothing
   * on screen carries. A surface that has not heard of notes therefore draws the tag it always
   * drew, which is also what keeps this from being a flag day across four views.
   *
   * **The set it is read from is TypeScript's**, `deckNotes.ts`'s `notedOracleIds` over the notes
   * the page already holds — there is no *"which cards in this deck have notes"* command and there
   * must not be one, because the band holds every note and every note holds its oracle ids.
   */
  noted?: boolean;
  className?: string;
}) {
  // All four facts, because each of them makes a riddle of the others alone: the count without
  // the name makes the colour one, the name without the count makes the number one, and the two
  // glyphs say nothing in words at all — this tag is `aria-hidden`, so `title` is the whole of what
  // a pointer gets and `deckCardName` the whole of what a keyboard reader gets.
  //
  // **Clauses appended in the order the glyphs are drawn**, so a pointer resting anywhere on the
  // mark reads the mark left to right. Appending rather than folding in is what keeps an ordinary
  // card's sentence byte-for-byte the string it has always been — which is the property the
  // suite's anchored assertions are written against. `gameChangerLabel` and
  // {@link NOTE_MARK_LABEL} rather than the words: each is one fact, and this file owns one of the
  // two spellings and neither of the others.
  const counted = `${quantity} in this category`;
  const clauses = [name === null ? counted : `${name} · ${counted}`];
  if (gameChanger) clauses.push(gameChangerLabel(cardName));
  if (noted) clauses.push(NOTE_MARK_LABEL);
  return (
    <CountTag
      count={quantity}
      // Still a `title` **prop** — `CountTag` (`components/CountTag.tsx`) owns turning it into
      // a `useTooltip()` binding internally.
      title={clauses.join(" · ")}
      // Nothing for an unlabelled card, which is how it lands on the neutral grey — see above.
      paint={name === null ? undefined : { css: labelColorCss(color), fg: labelFgCss(color) }}
      crowned={gameChanger}
      noted={noted}
      className={cn(
        // **The rung is kept and covers nothing since 2026-09-08.** It was here to paint over the
        // Game Changer ribbon tucked 10px under this tag's slanted tail; the crown is drawn inside
        // the tag now, so no sibling in the marks strip overlaps this one. What is worth keeping
        // with it is the finding, which is general and took a live pass to get: the obvious
        // trick — leave the other mark static and make this one positioned — does **not** work
        // on flex items, because they paint in order-modified document order and the later sibling
        // wins whatever `position` the earlier one has. So a mark laid over this tail needs a
        // rung rather than a `relative`, and this is the lowest one on the scale. `layers.ts` has
        // the measurement.
        "relative",
        LAYER.overlappingMark,
        className,
      )}
    />
  );
}

/**
 * What the check means, in words, said once so that the chip's tooltip, the table's `sr-only`
 * twin and `deckCardName`'s clause cannot drift apart.
 *
 * **Since issue #502 (2026-09-24) the three tiers are named in the reader's own words** —
 * `Exact Match`, `Art Mismatch`, `No Match` — and they are the headings of the `Matches theory`
 * grouping too, so a card filed under `Art Mismatch` wears a mark that says `Art Mismatch`. The
 * strings live in `theoryMatch.ts`'s {@link THEORY_TIER_NAMES}, because `grouping.ts` needs them
 * and must not import a component file to get them; these three constants are that table read
 * out, kept so that every existing caller and test names a tier rather than a record key.
 *
 * It replaced "In the theory list", "… · a different printing" and "Not in the theory list".
 * Those were one sentence, extended and negated; these are three names, so none is built from
 * another — `Art Mismatch` is not `Exact Match` plus a clause.
 */
export const THEORY_MATCH_LABEL = THEORY_TIER_NAMES.exact;

/**
 * The loose tier said in words — the same *card* in a printing the plan did not name. A name of
 * its own rather than green's plus a clause, so the colour is never the only thing carrying the
 * distinction for a reader who cannot see it. `theoryMatch.ts` has what the tiers mean.
 */
export const THEORY_MATCH_NAME_LABEL = THEORY_TIER_NAMES.name;

/**
 * The loose tier said in words **on a deck that asks for any printing** — `Matching printing`
 * switched off, so every name-tier mark is {@link TheoryMark.anyPrinting} (managed tokens spec
 * §3.10, 2026-09-27).
 *
 * The reader has asked not to be told printings apart, so {@link THEORY_MATCH_NAME_LABEL} would be
 * telling them the one thing they switched off — over the very printing the plan names, which
 * falls through to this tier with the switch off. `Match` is the statement that is left: the card
 * is the planned one. It is **not** one of `THEORY_TIER_NAMES`, because it is not a tier — the
 * `Matches theory` headings bucket by the plan and keep their three words whatever the switches
 * say — so it lives here, beside the three constants that *are* those names read out.
 */
export const THEORY_MATCH_ANY_LABEL = "Match";

/**
 * The third tier said in words — a live row the plan does not ask for at all (2026-09-08).
 *
 * It carries **no count clause ever**, unlike the other two: there is no order to be short of or
 * over on, so the name is the whole of what this tier has to say. {@link theoryMatchLabel}
 * is where that is enforced, in one arm that never reads the delta.
 */
export const THEORY_UNPLANNED_LABEL = THEORY_TIER_NAMES.unplanned;

/**
 * What a mark means, in words — the tier and then the count difference, said once so that the
 * chip's tooltip, the table's `sr-only` twin and `deckCardName`'s clause cannot drift apart.
 *
 * **The tier is the first thing it says and it is not defaulted**, for the components' own reason
 * one screen down: a caller that has not thought about which tier this row is in must not be able
 * to word a green sentence over a substitute printing.
 *
 * The count is the second. The mark itself is two characters (`+2`, `−8`) and a sign is not a
 * word: "to add" and "to remove" are what the glyph means, and they are the only part of it a
 * reader who cannot see the mark gets. Said here rather than at the three call sites for
 * {@link THEORY_MATCH_LABEL}'s reason.
 *
 * **The words name the action because the number does** (issue #400, 2026-09-08). The number is
 * `planned − live` — `+2` is two copies to add — and until then it was `live − planned`, worded as
 * "2 fewer than planned". Either pair is self-consistent; what is not is mixing them, since a
 * `+2` heard as "2 fewer than planned" is the sign and the sentence pointing opposite ways, and
 * the sentence is the only half a screen reader gets. `theoryMatch.ts` carries why the sign
 * flipped; this is where the words followed it.
 *
 * `0` is the base sentence unchanged, which is the tick's own case: adding "0 to add" to a card
 * that matches would be the mark explaining itself where there is nothing to explain. `-delta`
 * on the negative arm because the sign is already spelled in the word.
 *
 * **The number is at the tier's own grain and this function does not have to know that** — an
 * `exact` row's `+6` is about that printing and a `name` row's `0` is about the card, which is
 * `theoryMatchMark`'s rule and the reason the two arrive here already paired.
 *
 * **The `unplanned` tier returns before the delta is read at all** (2026-09-08). Nothing is
 * planned, so there is no order to be short of: `theoryMatchMark` always hands that tier a `0`,
 * and the early return is what makes the sentence true of a caller that passes something else —
 * a story, a Storybook control, a future arm that computes a number for a different reason.
 * "No Match · 3 to add" would be a sentence about an order the plan does not carry.
 *
 * **It takes the whole mark since 2026-09-27**, when the name tier's word came to depend on the
 * deck's exact switch as well as on the tier: {@link TheoryMark.anyPrinting} words it
 * {@link THEORY_MATCH_ANY_LABEL} rather than {@link THEORY_MATCH_NAME_LABEL} (managed tokens spec
 * §3.10). Three positional arguments would have been a boolean nobody could read at a call site,
 * and the three callers that say this sentence in words — the card's name, the table's `sr-only`
 * twin, the token pile's press — already hold the mark `theoryMatchMark` answered, so they hand it
 * over whole and cannot forget the third half. The count clause is the tier's, after either word.
 */
export function theoryMatchLabel({ tier, delta, anyPrinting }: TheoryMark): string {
  if (tier === "unplanned") return THEORY_UNPLANNED_LABEL;
  const base =
    tier === "exact"
      ? THEORY_MATCH_LABEL
      : anyPrinting
        ? THEORY_MATCH_ANY_LABEL
        : THEORY_MATCH_NAME_LABEL;
  if (delta === 0) return base;
  return delta > 0 ? `${base} · ${delta} to add` : `${base} · ${-delta} to remove`;
}

/**
 * The difference as the two or three characters the mark draws — `+2`, `−8` — where the sign is
 * the **action**: `+2` is two copies to add, `−8` is eight to remove (`theoryMatch.ts` has why).
 *
 * **U+2212 MINUS SIGN, never ASCII `-` and never `–`** — and this reverses what stood here until
 * 2026-09-22, on a measurement rather than an argument. The claim was that the typographic minus
 * is outside the mono face's fixed-advance run, so a `−8` and a `+2` in one deck would be
 * different widths in a box whose whole job is to match the tag opposite it. **It is not true of
 * this app's face.** Measured in the shipped window (`tauri dev`, debug, 2026-09-22) against a
 * live `font-mono tabular-nums` element at 13px: `+`, `-`, `−`, `0` and `8` every one of them
 * **7.813px**, and `document.fonts.check` covers U+2212 in `Geist Mono Variable`. A monospace
 * face's whole promise is that advance, and the minus is inside it.
 *
 * What the ASCII hyphen cost was the other kind of alignment: it is a short mark sitting low,
 * beside a `+` whose bar is centred on the digits' x-height — so the mark's two states were two
 * different heights on the same card. `−` is the `+` without its stem, which is what puts the
 * ledger's own `−{missing}` and this mark in one vocabulary.
 */
export function theoryDeltaText(delta: number): string {
  return delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
}

/**
 * How the tick says which one it is, for anything that has to find it **after the fact** — and
 * since 2026-09-07 **which tier it is**, as the attribute's own value.
 *
 * The same problem `STACK_OPEN_ATTR` and `LANDED_ATTR` solve one file over: the mark used to be
 * addressable by its `title`, and the tooltip sweep moved that text off the DOM attribute a
 * `getByTitle` could read. It is `aria-hidden` and carries no visible text of its own (unlike
 * {@link RuleBreakMark}'s `RULE BREAK`, which is the only mark on a card face still spelling
 * anything out), so a test or a live probe needs its own handle rather than `getByText`. That
 * shrank rather than moved on 2026-09-08, when the game changer's ribbon and its two gold letters
 * folded into a crown: a glyph is exactly the kind of mark this attribute exists for, so the
 * question is now asked of nearly every mark in the strip. On both {@link TheoryMatchMark} and
 * {@link TheoryMatchBadge} — one fact, two drawings, one attribute.
 *
 * **The value is the `TheoryTier`** — `"exact"`, `"name"` or, since 2026-09-08, `"unplanned"` —
 * rather than the empty string it carried while there was one tier. That is the whole of how a
 * test or a CDP probe tells the marks apart **without reading a colour**, which is the one thing
 * none of them can do honestly: the fill is a custom property now, jsdom resolves no stylesheet,
 * and a reader who has set their own green in Settings → Appearance has moved the very value an
 * assertion would be pinning. `[data-theory-match]` still selects every mark, so a sweep that
 * counts them is unchanged; `[data-theory-match="unplanned"]` is the newest question.
 */
export const THEORY_MATCH_ATTR = "data-theory-match";

/**
 * Which two custom properties each tier paints from — the fill, and what is legible printed on it.
 *
 * **The property names are spelled out in full, one row per tier, and a
 * `--color-theory-${tier}` template is forbidden here.** The reason is a grep: these six names
 * are read from this file and nowhere else in the app, so a name assembled at runtime is a name
 * that cannot be found from either end. It is a table rather than a chain of ternaries because
 * three tiers × two properties × two components is twelve branches written out, and twelve
 * branches are twelve places for one of the six names to be wrong.
 *
 * It is also why the components below set an inline `style` rather than a Tailwind class: a
 * mistyped `bg-[…]` emits no rule at all, silently, and neither the suite nor Storybook can go
 * red for a mark drawn in nothing. (Written `[…]` rather than spelled out for a second reason:
 * Tailwind scans comments too, so a whole class name in prose is a rule in the built sheet that
 * nothing on screen wears.)
 *
 * {@link TheoryMatchBadge} takes only `fill`, and its own doc says why: it draws the glyph *in*
 * the colour rather than printing one *on* it, so there is nothing for a foreground to be
 * legible against.
 */
const THEORY_PAINT: Readonly<Record<TheoryTier, { fill: string; fg: string }>> = {
  exact: { fill: "var(--color-theory-exact)", fg: "var(--color-theory-exact-fg)" },
  name: { fill: "var(--color-theory-name)", fg: "var(--color-theory-name-fg)" },
  unplanned: { fill: "var(--color-theory-unplanned)", fg: "var(--color-theory-unplanned-fg)" },
};

/**
 * A card the plan also asks for, as a tick in the shape of that surface's own quantity badge.
 *
 * Drawn only on the **Live** list of a deck that keeps a plan — `theoryMatch.ts` has the whole of
 * when, and the grain it matches on. The statement is "the card in front of you is the one you
 * planned for", which on a live list is the difference between the real thing and the proxy
 * standing in until it arrives.
 *
 * ## It is the surface's own quantity badge, and since 2026-09-08 there is one of those
 *
 * The quantity is the mark a reader's eye already goes to on a deck card, so a second fact drawn
 * in a *different* shape beside it reads as a second kind of object. This is therefore
 * {@link CountTag}'s 22px slanted banner rather than a shape of its own — the tag at one end of
 * the strip and this at the other are one object drawn twice, which is what
 * {@link COUNT_TAG_BOX_MIRRORED} and {@link COUNT_TAG_SLANT_MIRRORED} are exported for and the
 * only thing they are exported for.
 *
 * **It echoed two shapes until 2026-09-08, and the retired one is on the record rather than gone
 * from it.** The two card-face views did not draw the *same* quantity badge: the stack drew that
 * banner and the Grid tile drew a flat 9px chip of its own, so this took a `variant` —
 * `"banner"` or `"chip"` — and echoed whichever it was standing next to. The chip was not a
 * smaller taste, it was the shape that had to **clear `FoilOverlay`'s corner chip**: top-right
 * belongs to that chip on every surface that draws a card as a face, the tile drew one, so the
 * tick **stacked under it**, offset by the chip's own measured box on the cards that had one. The
 * stack's corner was free — it drew `FoilOverlay mark={false}` and said the finish in its foot —
 * so one fact wore two shapes in two corners of one deck, and `variant` was the price of the
 * tile's honesty about a corner it did not own.
 *
 * **The premise went with the tile.** Both card-face views draw one `DeckCardFace` now, which
 * draws `mark={false}` as the stack always did and says the finish in the card's chin — so the
 * corner is the tick's on both, there is nothing left to stack under, and the quantity beside it
 * is the same {@link QuantityTag} banner on both. No second geometry is left to echo, and a prop
 * offering one was drawing one fact a second way for no caller at all.
 *
 * **This is still one fact drawn twice app-wide, and the other drawing is
 * {@link TheoryMatchBadge}** — the table's and the text columns', which have no art to lay a
 * filled mark on. What ended here is a second drawing for two surfaces that turned out to have the
 * *same* room.
 *
 * **The game changer used to be the other instance of that argument and is no longer an instance
 * of anything** (2026-09-08): its ribbon and its two gold letters folded into one crown —
 * {@link QuantityTag}'s, through {@link CountTag.crowned} on the card faces and the row views' own
 * quantity column — so a deck draws that fact with one glyph everywhere and *room* has stopped
 * deciding anything about it. This pair is the one place in the deck where a fact is still
 * genuinely drawn twice, and the reason is the one above rather than a width: a row of type has no
 * art to lay a filled mark on.
 *
 * **The measurement that bought the chip is still true and no longer decides anything.** The
 * banner is 22px on a 210px stacked card and the same 22px on a 150px tile — 7.5 % of the card
 * against 15 % of it — so a wall of tiles read as a wall of blue flags with cards behind them
 * (photographed 2026-08-20). What that pass had in front of it was a banner laid on a bare art
 * tile whose own quantity was the 9px chip. The tile draws the whole 27px marks strip now, with
 * the quantity tag at 22px in the opposite corner, so the weight the chip refused has already
 * been accepted at the other end of the same strip — and refusing it *here* would leave the two
 * bookends mismatched again, which is exactly what issue #212 reported. **Nothing has been
 * re-photographed**: read that as the argument's premise having moved, not as a new measurement.
 *
 * **Echoing the banner means reflecting it** (issue #182). Both are 22px tall and both are cut by
 * the same 10px slant, but the tag is widest along its **top** edge and so is this — a 180°
 * rotation of the polygon puts the bite in the right corner and the taper the wrong way up, which
 * is what shipped and what was reported.
 *
 * **The width parted company with the tag's for one release and no longer does** (issue #212).
 * #182 took this box's paddings down to `6/1`, which fixed the mana cost it was covering and left
 * it visibly the smaller of the two bookends — the reader's report was both halves of that at
 * once. It is `8/3` now over a `min-w` of one digit's worth of the count tag, so a tick and a
 * one-digit quantity draw the same width by construction; {@link COUNT_TAG_BOX_MIRRORED} carries
 * the arithmetic and why a floor rather than a third pair of paddings is what settles it.
 *
 * ## A card the plan does not ask for at all says so with an X, and never with a number
 *
 * The third tier, since 2026-09-08. `unplanned` is the row the other two leave over — the
 * stand-in, the spare, the experiment — and the whole of what it has to say is that the plan does
 * not name it. **The glyph is decided by the tier before the delta is read**, so an X is what
 * this draws whatever number arrives: `planned − live` is undefined where nothing is planned, and
 * a `-1` on a card the plan never asked for would be arithmetic about an order that does not
 * exist. `theoryMatchMark` answers `0` for the tier and this component does not rely on it.
 *
 * An X against a tick is the shape half of the tier distinction, and it is the half that survives
 * a reader recolouring one mark into the other's hue — which is the same argument the file header
 * makes about this tier's red and {@link RuleBreakMark}'s.
 *
 * ## A card the plan asks for a *different number* of says the difference instead of the tick
 *
 * `+2` where the live list is two copies short of the plan, `−8` where it holds eight too many —
 * the sign is what to *do*, add or remove — in the same box and the tier's own colour
 * ([issue #212](https://github.com/Msgaihede/mtg-grimoire/issues/212) put the number here, and
 * [issue #400](https://github.com/Msgaihede/mtg-grimoire/issues/400) turned its sign round on
 * 2026-09-08; it read `+2` for two *over* the plan until then). The tick is what the **matching**
 * card wears, so the two are never drawn together: see the comment on the content below, and
 * `theoryMatch.ts` for what is subtracted from what and for the one rule about singleton decks
 * that keeps this mark off every card of a Commander list.
 *
 * ## The four separations, and the one this mark has to work hardest for
 *
 * A tick is a **verdict-shaped glyph**, and this file's founding rule is that a mark saying a
 * card is fine must never be confusable with {@link RuleBreakMark}, which says a card is a
 * problem. The four separations hold and were the condition of drawing a tick at all: the
 * **place** (this in the top-right corner, the rule break moved to the bottom-left on
 * 2026-08-20 precisely so the two are never adjacent), the **colour** (green or azure against
 * destructive), the **shape** (a filled mark against a hairline box), and the card's own
 * **edge**, which only a rule break changes. A card can be both, and on that card the two marks
 * are in opposite corners saying two unrelated things — which is the arrangement, not an
 * accident of it.
 *
 * **The colour is the one of the four a reader can defeat**, and since 2026-09-07 they can:
 * `--color-theory-exact`, `--color-theory-name` and `--color-theory-unplanned` are theirs to set
 * in Settings → Appearance, so nothing stops somebody choosing a red for one of them. That is
 * theirs to do and not this app's to prevent — the other three separations are structural and
 * hold whatever colour is picked, which is exactly why there are four of them rather than one.
 * **The third tier ships red by default**, which makes the point rather than breaking it: the
 * file header sets out how the place, the shape and the words keep it apart from a rule break
 * with the colour giving nothing away at all.
 *
 * ## The fill was one azure and is now two colours, and green is no longer disqualified
 *
 * The candidates were photographed 2026-08-20 against the built stylesheet, over real card art,
 * beside the gold banner (`docs/reference/frontend-design.md` has the pass). Two of the three
 * refusals stand unchanged. **Gold** — the obvious first choice, since `bg-accent` is what a chip
 * on a card usually is — put two gold marks in one 27px strip meaning two unrelated things, and
 * read as an extension of the gold Game Changer ribbon that stood in that strip on the day. **That
 * ribbon is gone and the refusal is not**: the crown that replaced it takes {@link QuantityTag}'s
 * own foreground, so the second gold in the strip is now a **Gold label's** tag rather than the
 * game changer's — the same two marks meaning two unrelated things, reached by a different route.
 * **The neutral count paint** was invisible as a distinction: a grey chip at one end of the strip
 * and a grey chip at the other read as two of the same thing.
 *
 * **The third is reversed.** That pass ruled `--color-ok` out in these words: *it is this app's
 * "nothing is wrong here" colour, which is the one reading a tick must not have.* That was a
 * finding about a mark meaning **this card is in the plan** — a fact, not a verdict — and it stood
 * for as long as the mark said only that.
 *
 * The mark says two things since 2026-09-07. Green is the *exact* tier: this is the printing you
 * planned, which **is** a "nothing is wrong here" verdict and is the one reading it should have.
 * Azure keeps the looser one — the same card in a printing the plan did not name — where the old
 * argument still applies, because that is a fact rather than a verdict.
 *
 * Azure **was** one of the six label quick picks, and that is the one cost. The pick is the pale
 * mana blue since 2026-09-28, but a label chosen before then still stores `#0e68ab`, and a card
 * wearing one draws an azure {@link QuantityTag} at the other end of this strip — but that mark is a *number* at
 * the opposite end, so the pair are still told apart by content and position, which is the same
 * argument that lets two gold things (a Gold label and the banner) already coexist. **The green is
 * not one of the six**, so the exact tier pays nothing at all here; `#56bd78` is `--color-ok`
 * converted to sRGB and belongs to no label a reader can put on a card.
 *
 * **The third tier's red is its own** (2026-09-08). `#e2484f` is Tailwind's red-400 — the hue
 * `--destructive` is written in — with its chroma pulled into sRGB and taken a step deeper, so it
 * is deliberately *not* the destructive's rendered `#ff6467`: a mark meaning "the plan does not
 * ask for this" must not wear the app's "there is a problem here" paint, and a stand-in card is
 * not a fault. It is not `#d3202a` either, which was the Ember label colour until 2026-09-28 and is
 * still stored on every Ember label picked before — a thing a reader may already have put on a card
 * in this same strip.
 *
 * No colour is a literal here any more. All three are `--color-theory-*` custom properties, so
 * the reader's own choice in Settings → Appearance moves every surface at once; `packages/ui/index.css`
 * holds the defaults — including the `-fg` each fill prints its glyph on — and
 * `@/lib/useMarkColors` writes over them.
 *
 * ## `aria-hidden`, like every mark here
 *
 * The surfaces that draw this draw a card as a **button with an explicit `aria-label`**, and a
 * label replaces the element's content for naming — so the words are `deckCardName`'s, where
 * {@link THEORY_MATCH_LABEL} is joined to the rest of the sentence. `TableView` is the exception
 * this file always makes: a cell's text is really read, so there the badge below gets an
 * `sr-only` twin.
 */
export function TheoryMatchMark({
  mark,
  className,
}: {
  /**
   * What the plan says about this row — `theoryMatch.ts`'s `TheoryMark`, **taken whole** since
   * 2026-09-27, when a third field joined the two this component used to take one prop at a time.
   * `anyPrinting` changes nothing but the tooltip's word, which is exactly the kind of field a
   * surface passing props one by one forgets without anything going red; handed the mark, a
   * caller cannot draw one field and drop another. Its three fields, and what each decides here:
   *
   * - **`tier`** — which of the three statements this is, and the whole of what decides the colour
   *   **and the glyph**. It was a required prop that was deliberately not defaulted, and that
   *   argument now holds for the whole mark: a default would let a caller that has not thought
   *   about the tier draw the green *this is the printing you planned* over a substitute printing,
   *   silently, on a mark whose whole job is to be believed at a glance — and, since 2026-09-08,
   *   would be a way of drawing a tick over a card the plan never asked for, `unplanned` being the
   *   one tier that draws an X.
   * - **`delta`** — how many copies the reader has to **add** (positive) or **remove** (negative),
   *   `0` for the row that matches. It is at the tier's own grain, `theoryMatch.ts`'s rule: an
   *   `exact` row's number is about that printing and a `name` row's is about the card, so the two
   *   arrive paired and nothing is recomputed here. **Ignored entirely on the `unplanned` tier**,
   *   where there is no order to be short of — see the X section above; `theoryMatchMark` answers
   *   `0` there, and this component does not depend on it having done so.
   * - **`anyPrinting`** — a name-tier row on a deck with `Matching printing` off, whose tooltip
   *   says `Match` rather than `Art Mismatch` (managed tokens spec §3.10). **Words only**: the fill,
   *   the glyph and the attribute are the tier's, untouched.
   *
   * A deck with no plan, or a card the plan does not ask for with that tier switched off, is a
   * `null` mark — drawn as no mark, which is the caller's branch and never this component's.
   */
  mark: TheoryMark;
  className?: string;
}) {
  const { tier, delta } = mark;
  const paint = THEORY_PAINT[tier];
  // **The glyph is the tier's, decided before the delta is read** — an unplanned row draws the X
  // whatever number it was handed, because nothing is planned for there to be a difference from.
  const glyph = tier === "unplanned" || delta === 0;
  const tip = useTooltip();
  return (
    <span
      aria-hidden="true"
      // The tier as the value, which is how a test and a live probe tell the three marks apart
      // without reading a colour — see {@link THEORY_MATCH_ATTR}.
      {...{ [THEORY_MATCH_ATTR]: tier }}
      // Redundant with `deckCardName`'s own clause (`theoryMatchLabel(mark)`) — the words are
      // already the whole of what a keyboard reader gets from the button this sits inside, so
      // `describes: false` leaves `aria-describedby` unset.
      {...tip(theoryMatchLabel(mark), { describes: false })}
      style={{
        // Mirrored — **reflected** across the vertical axis, not rotated 180°, which is the whole
        // of issue #182 — because this sits in the card's **right**-hand corner; see the constant.
        // Unconditional since the chip went: the slant is what makes this the quantity tag's
        // reflection rather than a box that happens to be the same height.
        clipPath: COUNT_TAG_SLANT_MIRRORED,
        // One row of {@link THEORY_PAINT}, which is where the six property names are spelled out
        // and where the rule against a `--color-theory-${tier}` template lives — and why this is
        // an inline style rather than a Tailwind arbitrary value: a mistyped `bg-[…]` emits no
        // rule at all, silently, and neither suite nor Storybook can go red for a mark drawn in
        // nothing.
        backgroundColor: paint.fill,
        // The fill is the reader's to change, so what is legible on it cannot be a fixed token:
        // `useMarkColors` recomputes each `-fg` from the fill's own luminance.
        color: paint.fg,
      }}
      className={cn(
        // **The mirrored box, and the pairing is not optional** (issues #158, #182 and #212). The
        // slant above and the paddings that centre content inside it are one shape: worn with
        // `COUNT_TAG_BOX`'s paddings, this tick sat 5.5px left of its own banner's visible centre
        // and was reported as left-aligned. The pair is `8/3` now — the same `pl − pr = 5px`
        // centring, over a `min-w` that holds this to the quantity tag's own width — and the
        // constant carries the arithmetic all three issues are instances of.
        COUNT_TAG_BOX_MIRRORED,
        // No fill and no foreground here: both are the `style` above, per the tier. Nothing else
        // about the box changes with the tier.
        className,
      )}
    >
      {/* **The number replaces the tick rather than joining it** (issue #212). A tick beside a
          `−8` would be a mark saying "this is the card you planned" next to one saying "and you
          have eight too many" — two clauses of one sentence in a 25px box, at the end of a strip
          whose other mark is already a number. The tick is what the *matching* card wears, and
          the difference is what a card that does not match wears instead.

          It needs no size of its own: the box's `font-mono tabular-nums` face is
          {@link COUNT_TAG_FACE}'s, so the digits are drawn at exactly the size and advance the
          quantity tag opposite draws its own in — which is the whole reason `min-w` upstream can
          be stated in `ch`. */}
      {glyph ? (
        // 12px is the size {@link FinishMark} is drawn at, because the two are marks on one card
        // face and a tick larger than the foil sparkle would read as the more important of the
        // two. It was 12px on the stack against 9px on the Grid tile while the chip existed; both
        // views draw one card face now, so one size is the whole answer. `strokeWidth` above
        // lucide's 2 default: a tick is three strokes and no fill, so on art it needs the weight
        // the crown gets from its body.
        //
        // **The X is the tick at exactly that size and weight**, deliberately — the two are one
        // mark in two states, so a heavier or a larger X would read as a louder statement rather
        // than as a different one. Two strokes against the tick's three, at the same weight, on
        // the same box. The class is written out twice rather than interpolated, because Tailwind
        // scans source text and a class built from a variable emits no rule at all.
        tier === "unplanned" ? (
          <X
            className="block size-[calc(0.75rem*var(--mark-scale,1))] shrink-0"
            strokeWidth={3}
            aria-hidden="true"
          />
        ) : (
          <Check
            className="block size-[calc(0.75rem*var(--mark-scale,1))] shrink-0"
            strokeWidth={3}
            aria-hidden="true"
          />
        )
      ) : (
        theoryDeltaText(delta)
      )}
    </span>
  );
}

/**
 * The same fact for the two views that draw **no art** — the table's rows and the text columns.
 *
 * A row of type has no corner to lay a banner in, so this is the glyph alone, in the same colour
 * {@link TheoryMatchMark} is *filled* with — `--color-theory-exact` for the exact tier,
 * `--color-theory-name` for the loose one and `--color-theory-unplanned` for a card the plan does
 * not ask for, set as text here rather than as a background. One colour per tier on every
 * surface; only the size and the box change.
 *
 * **It takes no `-fg`, and that is the difference between the two components rather than an
 * omission.** The banner prints its tick *on* the fill and so needs to know what is legible
 * against it; this draws the glyph in the colour itself, on the view's own background, so there
 * is nothing printed on anything.
 *
 * ## It is deliberately **not** an outlined box, and that is a finding
 *
 * The first draft was one, on the obvious reasoning that the marks inline beside a card's name
 * should be one family — the family at the time being the game changer's `GC`, two gold letters in
 * a hairline box. Drawn, it was a **checkbox**: a hairline box with a tick inside it is the one
 * control every reader already knows, and a row of them down a decklist reads as something to
 * click. `GC` got away with the box because it contained *letters*, which is why the finding was
 * about this glyph rather than about that one. So the box goes and the tick stands on its own,
 * which is what {@link DeckFinishMark} beside it already does. **That badge is gone since
 * 2026-09-08** — these two views draw the game changer as a crown in their own quantity column —
 * so nothing inline beside a card's name wears a box at all now, and the finding is what keeps it
 * that way rather than a thing one mark opted out of.
 *
 * No `--mark-scale` anywhere in it: neither surface is a card face, so neither zooms.
 *
 * ## The difference is drawn here too, and it is the one place that took an argument
 *
 * Issue #212 is written about the card face, where the mark is a badge beside a quantity badge.
 * These two views draw a **quantity column** instead, so the shortfall is arguably already
 * answerable by reading a number the reader would have to hold the plan in their head to compare
 * against — which is exactly the work the mark exists to save. So `+2` and `−8` are drawn here as
 * well, in the tier's own colour, and the rule stays one rule across all four views: a tick is the
 * card that matches, a signed number is the card that does not.
 *
 * It keeps no box of its own for it, for this component's founding reason — a hairline box with
 * content inside reads as a control — so the number is bare type in the same colour as the glyph,
 * in the mono `tabular-nums` face every count in these two views is set in.
 *
 * ## The third tier draws an X and never a number, here as on the card face
 *
 * Same rule, same reason (2026-09-08): the glyph is the tier's and is chosen before the delta is
 * read, so `unplanned` is an X whatever it is handed. It takes the tick's size and weight
 * exactly, which is what makes the pair read as two states of one mark rather than as two marks —
 * and it is the shape half of a distinction whose colour half the reader is free to defeat.
 */
export function TheoryMatchBadge({
  mark,
  className,
}: {
  /** See {@link TheoryMatchMark.mark} — taken whole for that component's reason: the tier decides
   *  this glyph's colour and which glyph it is, the delta is `0` for the tick and ignored on the
   *  `unplanned` tier, and `anyPrinting` is the tooltip's word and nothing else. */
  mark: TheoryMark;
  className?: string;
}) {
  const { tier, delta } = mark;
  const tip = useTooltip();
  // The tier's, before the delta is read — `TheoryMatchMark`'s rule, one surface over.
  const glyph = tier === "unplanned" || delta === 0;
  return (
    <span
      aria-hidden="true"
      // The tier as the value — see {@link THEORY_MATCH_ATTR}.
      {...{ [THEORY_MATCH_ATTR]: tier }}
      // Redundant with `deckCardName`'s own clause, exactly as `TheoryMatchMark`'s is.
      {...tip(theoryMatchLabel(mark), { describes: false })}
      // The text colour only — there is no fill to print on, which is why this takes `fill` out
      // of {@link THEORY_PAINT} and never the `-fg` beside it.
      style={{ color: THEORY_PAINT[tier].fill }}
      // 12px, matching `DeckFinishMark`'s glyph on the same line rather than `GC`'s 9px type —
      // a stroked tick needs the height that two letters in a box do not. The number takes the
      // 9px `GC` is set at instead, because two characters of type beside a card's name is what
      // that badge already is and a 12px one would out-shout the name it sits next to. Keyed on
      // the *glyph* rather than on the delta, so an unplanned row handed a stray number is not
      // dressed in the mono face it is not going to draw.
      className={cn(
        "flex shrink-0 items-center",
        !glyph && "font-mono text-[0.5625rem] leading-3 tabular-nums",
        className,
      )}
    >
      {glyph ? (
        tier === "unplanned" ? (
          <X className="block size-3" strokeWidth={3} aria-hidden="true" />
        ) : (
          <Check className="block size-3" strokeWidth={3} aria-hidden="true" />
        )
      ) : (
        theoryDeltaText(delta)
      )}
    </span>
  );
}

/**
 * A rule this card breaks, spelled out in the destructive colour with the whole sentence one
 * hover away.
 *
 * Errors only — `ruleBreak` in `violations.ts` is what decides, and a warning (an orphaned
 * row, a legality blob this app cannot read) is a fact worth a look rather than a rule the
 * reader broke. It is drawn over the art rather than beside the name so that it cannot be
 * mistaken for part of the card's own printed line.
 *
 * **9px and its padding are what it measures at 100% zoom.** Both surfaces that draw it — the
 * stack's card and the Grid view's tile — are card faces the reader can zoom, so both read that
 * card's `--mark-scale` (`lib/cardZoom.ts`). The border, the radius and the vertical padding stay
 * where they are: all three are one pixel or three, and a hairline is a hairline at every size.
 * All of that is {@link WordMark}'s, which is the box this and `NOT MADE BY DECK` share.
 */
export function RuleBreakMark({ text, className }: { text: string; className?: string }) {
  // The hint is redundant with `deckCardName`'s own `rule break: ${text}` clause — the button
  // beside this mark already says the finding in full to a keyboard reader.
  return <WordMark word="RULE BREAK" hint={text} className={className} />;
}

/**
 * A word spelled out over a card's art in the destructive colour, boxed, with its sentence one
 * hover away — **the one recipe {@link RuleBreakMark} and `NotMadeByDeckMark` both draw**, so the
 * two cannot come to disagree about what that corner's mark looks like.
 *
 * `NOT MADE BY DECK` (managed tokens spec §3.5, 2026-09-27) is a token nothing in the deck makes,
 * and the reader asked for it to be marked the way a rule-break card is: *that* mark's place and
 * *that* mark's style. It landed as a copy of the classes below while this file belonged to
 * another change, which its own header called a debt; this is the fold that pays it. One
 * component rather than an exported class string, because the box is not all the two share —
 * `aria-hidden`, the tooltip binding and `describes: false` are the same decision made twice.
 *
 * Everything but the box's geometry is the caller's: the word, the sentence, and the place (a
 * `className`, like every mark here). The two still differ in words, which is the separation
 * this file's header asks every pair of marks to keep — and a token never breaks a rule, so the
 * two are never drawn on one card.
 *
 * ## Two surfaces, one box
 *
 * **`art`** is the corner mark over a card's picture — the rule break's, and the hand-added
 * token's on the pile's card and the band's tile. **`line`** is the same words as a tag after a
 * name on a 22px line — the token pile's Text and Table drawings, which have no corner and no
 * card edge (spec §3.5). The box's shared half — the hairline in the destructive colour, the 3px
 * radius, the data face and the destructive words — is written once for both, so a change to the
 * rule-break box reaches the tag too. What only `art` has is what only art needs: the felt at 85%
 * that keeps the word legible over a picture, and `--mark-scale`, because a card face zooms and a
 * line of type does not.
 */
export function WordMark({
  word,
  hint,
  surface = "art",
  className,
}: {
  /** What the box spells, in capitals — a mark's whole visible statement. */
  word: string;
  /** The full sentence, for a pointer. `aria-hidden` below, so a keyboard reader gets it from the
   *  name of the button the mark sits in, which every caller words itself. */
  hint: string;
  /** Over a card's art (the default, and every corner mark's) or after a name on a line — see
   *  "Two surfaces, one box" above. */
  surface?: "art" | "line";
  className?: string;
}) {
  const tip = useTooltip();
  return (
    <span
      aria-hidden="true"
      // `describes: false`: the words are already the button's, so an `aria-describedby` would say
      // them twice — and this span is `aria-hidden`, so it could not usefully carry one anyway.
      {...tip(hint, { describes: false })}
      className={cn(
        // The shared half, which is the recipe.
        "rounded-[3px] border border-destructive/50 font-mono text-destructive",
        surface === "art"
          ? cn(
              "bg-bg/85 py-px",
              "px-[calc(0.25rem*var(--mark-scale,1))]",
              "text-[calc(0.5625rem*var(--mark-scale,1))]",
            )
          : // The line's 9px on a 12px line-height, so the tag sits in the name's own line box.
            "px-1 text-[0.5625rem] leading-3",
        className,
      )}
    >
      {word}
    </span>
  );
}

/**
 * The 2px stripe down the left of a text or table row that says, at a glance down a column of
 * eighty, which rows are worth stopping at.
 *
 * Destructive beats gold: a card that is both a game changer and a rule break is a problem
 * first. `transparent` rather than nothing, so every row keeps the same 2px of indent and the
 * names stay in one column.
 */
/**
 * Which object a deck row plays, for the two views that draw **no art** — the table's rows and
 * the text columns.
 *
 * The two views with a card face say this in `FoilOverlay`'s chip, in the art's top-right
 * corner. A row of text has no corner, so it borrows the printings list's answer: the glyph
 * beside the name.
 *
 * **It carries a name on one of its two surfaces and not the other, and that is this file's
 * general rule rather than an exception to it.** `FinishMark` is a `role="img"` with the finish
 * as its accessible name; `TableView` draws rows, where a name inside a cell is really read, so
 * there it says itself. `TextView`'s row is a **button with an explicit `aria-label`** — which
 * replaces its content for naming — so there it is decoration and the word is `deckCardName`'s,
 * exactly as the `GC` badge beside it is. Neither surface has to remember which: the label
 * carries the finish on every view, so this is free to be either.
 *
 * Nothing at all for the regular copy, which is the rule `soleFinish` and `FINISH_LABEL` are
 * both written by: nonfoil is the finish a card is assumed to be — **unless the cardboard has a
 * name of its own**, which is what a trait like Serialized or Poster is (`@/lib/treatment`).
 *
 * The treatment is read against `playedFinish`'s answer and not against the printing, so the
 * deck's own statement still leads: a row that says it sleeves the plain copy of a Surge Foil
 * printing is not called a Surge Foil.
 */
export function DeckFinishMark({
  card,
}: {
  card: Pick<DeckCard, "finish" | "finishes" | "promoTypes">;
}) {
  const finish = playedFinish(card.finish, card.finishes);
  const treatments = finishTreatments(card.promoTypes, finish);
  if (finish === null && treatments.length === 0) return null;
  return <FinishMark finish={finish ?? "nonfoil"} treatments={treatments} />;
}

export function rowMarkColor(ruleBreakText: string | null, gameChanger: boolean | null): string {
  if (ruleBreakText !== null) return "var(--color-destructive)";
  return gameChanger === true ? "var(--color-accent)" : "transparent";
}
