/**
 * What finish a scanned card lands in — the one conclusion drawn from the scanner's fact about it.
 *
 * **Rust supplies the fact, TypeScript decides.** The session hands over the decided printing's
 * finishes from the corpus; what they settle, and what happens when they settle nothing, is this
 * module's and nobody else's. `tray.ts` never sees the finish choice's `detect` (the desktop
 * dock's Finish menu, the phone's options sheet): the page asks {@link trayFinish} as each card
 * lands and hands the reducer a finish, or `unknown`.
 */
import { FINISH_LABEL, FINISHES, type Finish } from "@/lib/finish";
import type { ScannerDecision, ScannerFinishPref, ScannerTrayFinish } from "../types";

/** The Finish choice's policy word — `scanner::DETECT_FINISH`, and not a finish. */
export const DETECT: ScannerFinishPref = "detect";

/** A tray row whose finish nothing settled, waiting for the reader. */
export const UNKNOWN_FINISH: ScannerTrayFinish = "unknown";

/** What the popover's menu calls each choice. `Detect` first, because it is the default. */
export const FINISH_PREF_LABEL: Record<ScannerFinishPref, string> = {
  detect: "Detect",
  ...FINISH_LABEL,
};

/** What a tray row's finish control calls each value. */
export const TRAY_FINISH_LABEL: Record<ScannerTrayFinish, string> = {
  ...FINISH_LABEL,
  unknown: "Unknown",
};

/** Is this row's finish one the collection can file? `unknown` is the one that is not. */
export function isKnownFinish(finish: ScannerTrayFinish): finish is Finish {
  return finish !== UNKNOWN_FINISH;
}

/**
 * The finishes a printing can be filed in — its corpus list, in the app's own order.
 *
 * **An empty list is the corpus saying nothing**, not a printing that exists in no finish, so it
 * offers every finish: a row written before rows carried their finishes, or a printing the labels
 * could not describe, keeps the whole choice rather than none (issue #982).
 */
export function offeredFinishes(finishes: readonly string[] | undefined): Finish[] {
  const known = FINISHES.filter((f) => finishes?.includes(f) === true);
  return known.length > 0 ? known : [...FINISHES];
}

/** What a tray row's finish control offers: the printing's finishes, then `Unknown`. */
export function trayFinishChoices(finishes: readonly string[] | undefined): ScannerTrayFinish[] {
  return [...offeredFinishes(finishes), UNKNOWN_FINISH];
}

/**
 * A finish made to fit a printing — **the rule that a foil-only card is never filed as nonfoil**.
 *
 * A printing that exists in one finish is that finish, whatever the row said. A known finish the
 * printing was never made in becomes `unknown`, the question asked again rather than a guess at
 * which of the others was meant. Anything else stands.
 */
export function fitFinish(
  finish: ScannerTrayFinish,
  finishes: readonly string[] | undefined,
): ScannerTrayFinish {
  const offered = offeredFinishes(finishes);
  if (offered.length === 1) return offered[0];
  if (!isKnownFinish(finish)) return finish;
  return offered.includes(finish) ? finish : UNKNOWN_FINISH;
}

/** One of the collection's finishes, or `null` for a word Scryfall has and this app does not. */
function asFinish(word: string): Finish | null {
  return (FINISHES as readonly string[]).includes(word) ? (word as Finish) : null;
}

/**
 * The finish a new tray row takes for this decision.
 *
 * **A fixed preference is the answer wherever the printing exists in it** — Nonfoil, Foil or Etched
 * as the Finish choice is a reader saying "this pile is all one finish". **The corpus overrules
 * it**: a preference the decided printing was never made in — Nonfoil on a foil-only promo — is no
 * answer for that card, so it is decided as `detect` would decide it (issue #982).
 *
 * **Under `detect`, the corpus answers or the reader does:**
 *
 * 1. **A printing that exists in exactly one finish is that finish** — a foil-only promo is foil,
 *    an etched-only printing etched.
 * 2. **Otherwise `unknown`** — a printing made in more than one finish, a corpus that said
 *    nothing, or a finish this app does not know. The camera does not tell a foil copy from a
 *    non-foil one, so the row waits for the reader.
 *
 * **An ambiguous decision skips rung 1.** Its `finishes` belong to the printing it wears
 * provisionally, which the reader has not yet agreed to, and a pick among its choices would leave
 * the row stamped with a finish drawn from a printing it is no longer. It lands `unknown`, and the
 * printing the reader picks settles it where that one is made in a single finish (`tray.ts`).
 */
export function trayFinish(pref: ScannerFinishPref, decision: ScannerDecision): ScannerTrayFinish {
  const provisional = decision.outcome === "ambiguous" && decision.choices.length > 0;
  const finishes = provisional ? [] : decision.finishes;

  if (pref !== "detect" && offeredFinishes(finishes).includes(pref)) return pref;

  if (finishes.length === 1) {
    return asFinish(finishes[0]) ?? UNKNOWN_FINISH;
  }
  return UNKNOWN_FINISH;
}
