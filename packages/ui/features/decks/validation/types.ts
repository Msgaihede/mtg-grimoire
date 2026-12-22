/**
 * What the validation engine is and what it answers.
 *
 * Spec §3's boundary lives here: Rust supplies **facts** (Task 5's deck read — legalities,
 * colour identity, oracle text, P/T, `everUncommon`, `gameChanger`), TypeScript draws every
 * **conclusion**. Nothing in this folder invokes, awaits, or renders; it takes a deck's
 * cards and a `FormatSpec` and returns sentences. That is what makes the plan's heaviest
 * rules the plan's fastest tests.
 */
import type { DeckCard } from "@/lib/ipc";

/**
 * One finding.
 *
 * `error` breaks the format's rules; `warning` is a fact worth a look (an orphaned row, a
 * legality this app cannot read). **Nothing here ever blocks a save** — a deck is the
 * user's, and an illegal one is a deck they are still working on.
 */
export interface ValidationIssue {
  severity: "error" | "warning";
  /**
   * Stable machine handle, so the panel can group by it and a test can name one without
   * matching prose.
   *
   * The whole vocabulary, in the order the modules that emit them run:
   *
   * * `engine.ts` — `"deck-size"` | `"sideboard-size"` | `"copy-limit"` | `"singleton"` |
   *   `"restricted"` | `"banned"` | `"not-legal"` | `"unknown-legality"` |
   *   `"unknown-copy-limit"` | `"orphan"` | `"mana-value"`
   * * `commanders.ts` — `"commander-zone"` (a commander in a format that has none) |
   *   `"commander-missing"` | `"commander-count"` | `"commander-eligibility"` |
   *   `"commander-partner"` | `"commander-banned"` | `"color-identity"`
   * * `companions.ts` — `"companion-zone"` (a companion in a format that has none) |
   *   `"companion-count"` | `"companion-eligibility"` | `"companion-unknown"` |
   *   `"companion-condition"` | `"color-identity"`
   *
   * `bracket.ts` emits none of these: a bracket is an estimate rather than a finding, and it
   * is returned as a `BracketEstimate` instead.
   *
   * One `(code, message)` pair is one issue: the engine collapses rows that produce the
   * same sentence into a single finding whose `cardIds` names all of them.
   */
  code: string;
  /** The whole story in one sentence, card names and numbers included. */
  message: string;
  /**
   * The rows the sentence is about, for the panel's click-to-highlight — `deck_cards.card_id`
   * values, not row ids, because that is what addresses a card in the editor.
   *
   * Absent on the issues that are about the deck rather than about a card (its size, its
   * sideboard's size): highlighting sixty rows says nothing the sentence did not.
   */
  cardIds?: string[];
  /**
   * The **rows** a card mark files this finding under — `deck_cards.id` values — and set only by
   * `validateForMarks`, never by `validateDeck`.
   *
   * `cardIds` names a printing, and one printing is often several rows: the same Sol Ring in an
   * active pile and a parked one. The two passes behind the marks judge different rows — the
   * deck's findings are about the active rows, the parked pass's about the parked ones — so a
   * mark filed by printing put the active piles' singleton break on the parked Sol Ring too, and
   * printed a ban twice on a card in both (issue #554). Only the pass knows which rows it judged,
   * so the pass says; `violations.ts` files by these and never by `cardIds`.
   */
  rowIds?: number[];
}

/**
 * The facts the engine reads — {@link DeckCard} under the name this module means by it.
 *
 * Every card fact on it is nullable, because the read is a LEFT JOIN: a row whose printing
 * left the card database is still in the deck, and the engine says so rather than dropping
 * it. Two fields are **not** JSON and must never be handed to `JSON.parse`: `colors` and
 * `colorIdentity` are concatenated letters (`"WU"`). `legalities` and `faces` are.
 */
export type CardFacts = DeckCard;

/**
 * The **card-level** half of {@link CardFacts} — everything true of a printing, and nothing
 * true only of a row in a deck.
 *
 * It exists so the importer can ask "could this be a commander?" about a card that is not in
 * a deck yet, and therefore has no `id`, no `categoryKind` and no honest `quantity` to invent.
 * `CardFacts` is deliberately **not** narrowed to this: the engine really does read
 * `categoryKind` (eight times), `categoryActive` and `quantity`, so a card in a deck is more
 * than a card.
 *
 * Every existing caller passes a whole {@link DeckCard}, which satisfies a `Pick` of itself —
 * so widening a parameter to this type changes no call site and no behaviour.
 */
export type CardIdentity = Pick<
  CardFacts,
  | "cardId" | "name" | "oracleId" | "manaCost" | "cmc" | "typeLine" | "oracleText"
  | "colors" | "colorIdentity" | "legalities" | "power" | "toughness" | "layout"
  | "rarity" | "faces" | "gameChanger" | "everUncommon"
>;

/**
 * The six fields `estimateBracket` reads, and **only** those six.
 *
 * `categoryActive` is the filter, `name` is what the deck is counted by, `gameChanger` and
 * `gameChangerCategory` are the synced columns, and `oracleText` plus `faces` are the two greps'
 * whole input. There is no seventh: the estimator never looks at a legality, a colour identity, a
 * quantity or a category kind, which is why the bracket can be read from a card list that has none of them.
 *
 * **This is the narrowing {@link CardFacts} itself was refused**, and the paragraph on
 * {@link CardIdentity} above says why it was refused: the engine really does read
 * `categoryKind`, `categoryActive` and `quantity`, so narrowing the type every rule shares
 * would be claiming a card in a deck is no more than a card. Nothing about that has changed.
 * What changed is that a **second surface** now asks the bracket question — the deck gallery,
 * where every tile wants a floor and `deck_get`'s forty-field row is the heaviest read in the
 * feature. `deck_bracket_reads` ships these six per card for every deck at once (397 distinct
 * cards and 59 KB of oracle text across the dev database's four decks), and a parameter typed
 * `CardFacts` would have made that read illegal at the type level while being perfectly
 * sufficient at the value level. So the narrowing earned its way in here rather than there: it
 * is the shape of one function's appetite, not a claim about what a deck card is.
 *
 * `DeckCard` satisfies a `Pick` of itself, so the editor's existing call site passes a whole
 * row and compiles unchanged — the same property that made {@link CardIdentity} free.
 */
export type BracketCardFacts = Pick<
  CardFacts,
  "categoryActive" | "name" | "gameChanger" | "gameChangerCategory" | "oracleText" | "faces"
>;
