import { describe, expect, it } from "vitest";
import type { ScannerDecision, ScannerFinishPref, ScannerTrayFinish } from "../types";
import { VERDICTS } from "../fixtures";
import {
  FINISH_PREF_LABEL,
  fitFinish,
  isKnownFinish,
  trayFinish,
  trayFinishChoices,
} from "./trayFinish";

const resolved = VERDICTS.decided.decision!;
const ambiguous = VERDICTS.ambiguous.decision!;

/** A resolved decision with only the fact this module reads changed. */
function decided(finishes: string[]): ScannerDecision {
  return { ...resolved, finishes };
}

const TWO = ["nonfoil", "foil"];
const THREE = ["nonfoil", "foil", "etched"];

describe("trayFinish", () => {
  /**
   * **The whole rule as one table**, so a row that changes is a row a reader can see changed.
   * `[finishes, answer]`, all under Detect.
   */
  const detect: [string, string[], ScannerTrayFinish][] = [
    // Rung 1 — one finish is that finish.
    ["nonfoil-only", ["nonfoil"], "nonfoil"],
    ["foil-only", ["foil"], "foil"],
    ["etched-only", ["etched"], "etched"],
    // Rung 2 — anything else waits for the reader.
    ["two finishes", TWO, "unknown"],
    ["three finishes", THREE, "unknown"],
    ["foil and etched", ["foil", "etched"], "unknown"],
    ["the corpus silent", [], "unknown"],
    ["a finish this app does not know, alone", ["glossy"], "unknown"],
  ];

  it.each(detect)("under Detect: %s", (_, finishes, answer) => {
    expect(trayFinish("detect", decided(finishes))).toBe(answer);
  });

  /** A fixed finish is the reader saying the pile is one finish. */
  it.each(["nonfoil", "foil", "etched"] as const)(
    "a fixed %s is the answer wherever the printing exists in it",
    (pref) => {
      for (const finishes of [[pref], THREE, []]) {
        expect(trayFinish(pref, decided([...finishes]))).toBe(pref);
      }
    },
  );

  /**
   * **The corpus does overrule it** (issue #982): a preference the printing was never made in is
   * no answer for that card, which is decided as Detect would decide it.
   */
  it("decides a fixed finish the printing was never made in as Detect would", () => {
    expect(trayFinish("nonfoil", decided(["foil"]))).toBe("foil");
    expect(trayFinish("foil", decided(["nonfoil"]))).toBe("nonfoil");
    expect(trayFinish("etched", decided(TWO))).toBe("unknown");
  });

  /**
   * **An ambiguous decision's finishes are the provisional printing's**, which a pick can replace,
   * so the single-finish rung does not read them: the row waits for the pick. A fixed finish still
   * stands, since nothing about the provisional printing can rule it out.
   */
  it("leaves an ambiguous decision's finish to the reader", () => {
    const provisional = (finishes: string[]) => ({ ...ambiguous, finishes });
    expect(ambiguous.choices.length).toBeGreaterThan(0);
    expect(trayFinish("detect", provisional(["foil"]))).toBe("unknown");
    expect(trayFinish("detect", provisional(TWO))).toBe("unknown");
    expect(trayFinish("nonfoil", provisional(["foil"]))).toBe("nonfoil");
  });

  it("knows unknown from a finish, and names Detect first", () => {
    expect(isKnownFinish("unknown")).toBe(false);
    expect(["nonfoil", "foil", "etched"].every((f) => isKnownFinish(f as ScannerTrayFinish))).toBe(
      true,
    );
    expect(Object.keys(FINISH_PREF_LABEL)[0]).toBe("detect" satisfies ScannerFinishPref);
  });

  /** What a row's finish control offers, and what a finish becomes on a printing (issue #982). */
  it("offers only the finishes a printing exists in, in the app's order, then Unknown", () => {
    expect(trayFinishChoices(["foil"])).toEqual(["foil", "unknown"]);
    expect(trayFinishChoices(["etched", "nonfoil"])).toEqual(["nonfoil", "etched", "unknown"]);
    // The corpus silent — or a row written before rows carried finishes — offers everything.
    for (const silent of [[], undefined, ["glossy"]]) {
      expect(trayFinishChoices(silent)).toEqual(["nonfoil", "foil", "etched", "unknown"]);
    }
  });

  it("fits a finish to a printing: its sole finish, the same finish, or the question again", () => {
    expect(fitFinish("nonfoil", ["foil"])).toBe("foil");
    expect(fitFinish("unknown", ["etched"])).toBe("etched");
    expect(fitFinish("foil", TWO)).toBe("foil");
    expect(fitFinish("unknown", TWO)).toBe("unknown");
    expect(fitFinish("etched", TWO)).toBe("unknown");
    expect(fitFinish("etched", [])).toBe("etched");
  });
});
