/**
 * **Counters set to a total in one go** (issue #1770): the sandbox's Counters dialog, as data. The
 * card menu's rows add or take one counter a press, and a card that needs twenty charge counters
 * was twenty presses; the dialog takes the total the reader types and sends each kind's change as
 * one `counters` action — phase adds a positive `delta` whole and takes a negative one off down to
 * none (`ModifyCounters`), and the log already says the total the card is left with.
 *
 * Pure, so the dialog's arithmetic is tested as data; the dialog (`CountersDialog.tsx`) only
 * draws it.
 */
import type { GameCard, PlaytestAction } from "@/lib/ipc";

/** The kinds the card menu adds and removes one at a time, in its order. */
export const MENU_COUNTER_KINDS: readonly string[] = ["+1/+1", "-1/-1", "loyalty", "charge"];

/** The most a dialog's field takes — three digits, what a number box at `sm` holds. */
export const MOST_COUNTERS = 999;

/** How many counters of `kind` the card carries. */
export function countOf(card: GameCard, kind: string): number {
  return card.counters.find((c) => c.kind === kind)?.count ?? 0;
}

/**
 * The kinds the dialog lists for a card: the menu's four, then every other kind the card carries
 * in the order the card has them (a time counter suspended, a lore counter on a Saga) — so a kind
 * the engine put on the card is set as easily as one of the four.
 */
export function counterKinds(card: GameCard): string[] {
  const own = card.counters.map((c) => c.kind).filter((k) => !MENU_COUNTER_KINDS.includes(k));
  return [...MENU_COUNTER_KINDS, ...own];
}

/**
 * The kind the dialog puts the caret on, so the reader's first keystroke is the number: the first
 * of `kinds` the card carries, else the one its type most often takes — loyalty on a planeswalker,
 * +1/+1 on a creature, and charge on anything else (an artifact's Fire Nation Turret, a Lux
 * Cannon).
 */
export function likelyKind(card: GameCard, kinds: readonly string[]): string {
  const carried = kinds.find((k) => countOf(card, k) > 0);
  if (carried !== undefined) return carried;
  if (/\bPlaneswalker\b/.test(card.typeLine)) return "loyalty";
  if (/\bCreature\b/.test(card.typeLine)) return "+1/+1";
  return "charge";
}

/**
 * A kind the reader typed, spelled as phase reads one (`parse_counter_type`): trimmed, its spaces
 * single, in lower case, with a trailing "counter" or "counters" dropped — `null` when nothing is
 * left.
 *
 * **Lower case is not cosmetic.** phase matches its named kinds by their exact spelling ("time",
 * "TIME") before it falls back to a custom counter in lower case, so "Time" would be a custom
 * counter named "time" rather than the rules' time counter: drawn the same, and found by nothing
 * that counts time counters (suspend, CR 702.62).
 */
export function typedKind(text: string): string | null {
  const kind = text
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/(^|\s)counters?$/, "")
    .trim();
  return kind === "" ? null : kind;
}

/**
 * The actions that take the card from the counters it carries to `totals`: one `counters` action
 * per kind whose total differs, its `delta` the difference, in `totals`' order. A kind the card
 * does not carry counts as none, so a total of 0 for it is no change.
 */
export function counterChanges(
  card: GameCard,
  totals: readonly (readonly [kind: string, total: number])[],
): PlaytestAction[] {
  return totals.flatMap(([kind, total]): PlaytestAction[] => {
    const delta = total - countOf(card, kind);
    return delta === 0 ? [] : [{ type: "counters", id: card.id, kind, delta }];
  });
}
