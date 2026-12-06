import { describe, expect, it } from "vitest";
import type { ScanBatchLine, ScannerDecision } from "@/lib/ipc";
import {
  addBatch,
  addDecision,
  BATCH_WONT_FIT,
  addPicked,
  commitPlan,
  headLanded,
  importItems,
  MAX_TRAY_ROWS,
  needYouCount,
  needYouLabel,
  NO_FINISHED_ROWS,
  needsDecision,
  needsFinishCount,
  nextDecisionKey,
  pickChoice,
  pickOrder,
  readyRows,
  removeRow,
  rowFromDecision,
  setFinish,
  setPrinting,
  setQuantity,
  totalCopies,
  trayLayoutOf,
  unresolvedCount,
} from "./tray";
import { VERDICTS } from "../fixtures";
import { trayFinishChoices } from "./trayFinish";

/**
 * The fixture's resolved card, **as a printing sold in both finishes** — Alpha's Lotus was
 * printed in one, which would settle every row's finish before a test about the reducer could set
 * it. The corpus's say over a finish has tests of its own (issue #982).
 */
const resolved: ScannerDecision = {
  ...VERDICTS.resolved.decision!,
  finishes: ["nonfoil", "foil"],
};
const ambiguous = VERDICTS.ambiguous.decision!;

/** The Bolt in frame named outright: its second printing, resolved, no choices. */
const namedBolt: ScannerDecision = {
  ...ambiguous,
  printing: ambiguous.choices[1].id,
  label: ambiguous.choices[1].label,
  outcome: "resolved",
  choices: [],
  replaces_previous: false,
  finishes: ["nonfoil", "foil"],
};

describe("tray", () => {
  describe("a decision that replaces the previous one", () => {
    it("replaces the newest row's printing and choices, keeping its key, quantity and finish", () => {
      const first = addDecision([], namedBolt, { finish: "nonfoil" }, 1, "a").rows;
      const reader = setQuantity(setFinish(first, "a", "foil"), "a", 3);
      const second = { ...ambiguous, replaces_previous: true };
      const { rows, bumped, replaced } = addDecision(reader, second, { finish: "nonfoil" }, 5, "b");
      expect(replaced).toBe(true);
      expect(bumped).toBe(false);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        key: "a",
        quantity: 3,
        finish: "foil",
        cardId: ambiguous.choices[0].id,
        setCode: "2x2",
        collectorNumber: "117",
        addedAt: 5,
      });
      expect(rows[0].choices.map((c) => c.cardId)).toEqual(ambiguous.choices.map((c) => c.id));
    });

    it("closes a waiting row's question when the second opinion pins one printing", () => {
      const waiting = addDecision([], ambiguous, { finish: "nonfoil" }, 1, "a").rows;
      const pinned: ScannerDecision = {
        ...namedBolt,
        printing: ambiguous.choices[2].id,
        label: ambiguous.choices[2].label,
        replaces_previous: true,
      };
      const { rows, replaced } = addDecision(waiting, pinned, { finish: "nonfoil" }, 2, "b");
      expect(replaced).toBe(true);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ key: "a", cardId: ambiguous.choices[2].id, choices: [] });
      expect(unresolvedCount(rows)).toBe(0);
    });

    it("adds normally when the newest row is a different card", () => {
      const lotus = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
      const { rows, bumped, replaced } = addDecision(
        lotus,
        { ...namedBolt, replaces_previous: true },
        { finish: "nonfoil" },
        2,
        "b",
      );
      expect(replaced).toBe(false);
      expect(bumped).toBe(false);
      expect(rows.map((r) => r.key)).toEqual(["b", "a"]);
      expect(rows[1]).toEqual(lotus[0]);
    });

    it("never replaces a different printing with no oracle id", () => {
      const nameless: ScannerDecision = { ...namedBolt, oracle_id: null };
      const first = addDecision([], nameless, { finish: "nonfoil" }, 1, "a").rows;
      const other: ScannerDecision = {
        ...nameless,
        printing: ambiguous.choices[0].id,
        replaces_previous: true,
      };
      const { rows, replaced } = addDecision(first, other, { finish: "nonfoil" }, 2, "b");
      expect(replaced).toBe(false);
      expect(rows).toHaveLength(2);
    });

    it("replaces a second opinion of the same printing without an oracle id", () => {
      const art: ScannerDecision = { ...namedBolt, oracle_id: null };
      const first = setQuantity(
        setFinish(addDecision([], art, { finish: "nonfoil" }, 1, "a").rows, "a", "foil"),
        "a",
        3,
      );
      const { rows, replaced, bumped } = addDecision(
        first,
        { ...art, replaces_previous: true },
        { finish: "nonfoil" },
        2,
        "b",
      );
      expect(replaced).toBe(true);
      expect(bumped).toBe(false);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ key: "a", quantity: 3, finish: "foil", oracleId: null });
    });

    it("counts a re-presented copy without an oracle id when it is not a second opinion", () => {
      const token: ScannerDecision = { ...namedBolt, oracle_id: null };
      const first = addDecision([], token, { finish: "nonfoil" }, 1, "a").rows;
      const { rows, replaced, bumped } = addDecision(first, token, { finish: "nonfoil" }, 2, "b");
      expect(replaced).toBe(false);
      expect(bumped).toBe(true);
      expect(rows[0]).toMatchObject({ key: "a", quantity: 2, oracleId: null });
    });

    it("adds a second printing of the same card when the session did not say it replaces", () => {
      const first = addDecision([], namedBolt, { finish: "nonfoil" }, 1, "a").rows;
      const { rows, replaced } = addDecision(first, ambiguous, { finish: "nonfoil" }, 2, "b");
      expect(replaced).toBe(false);
      expect(rows).toHaveLength(2);
    });
  });

  it("adds a resolved decision as a new newest row with the default finish", () => {
    const { rows, bumped } = addDecision([], resolved, { finish: "foil" }, 1, "a");
    expect(bumped).toBe(false);
    expect(rows[0]).toMatchObject({
      key: "a",
      cardId: resolved.printing,
      quantity: 1,
      finish: "foil",
      choices: [],
    });
  });

  it("bumps the newest row when the same printing is decided again", () => {
    const first = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
    const { rows, bumped } = addDecision(first, resolved, { finish: "nonfoil" }, 2, "b");
    expect(bumped).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(2);
  });

  it("keeps the bumped row's key and refreshes its stamp, so a flash can replay", () => {
    const first = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
    const { rows } = addDecision(first, resolved, { finish: "nonfoil" }, 7, "b");
    expect(rows[0]).toMatchObject({ key: "a", addedAt: 7 });
  });

  it("adds a new row rather than bumping one in a different finish", () => {
    const foil = setFinish(
      addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows,
      "a",
      "foil",
    );
    const { rows, bumped } = addDecision(foil, resolved, { finish: "nonfoil" }, 2, "b");
    expect(bumped).toBe(false);
    expect(rows.map((r) => [r.key, r.finish, r.quantity])).toEqual([
      ["b", "nonfoil", 1],
      ["a", "foil", 1],
    ]);
  });

  it("bumps only the newest row, never one further down", () => {
    const one = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
    const two = addDecision(one, ambiguous, { finish: "nonfoil" }, 2, "b").rows;
    const { rows, bumped } = addDecision(two, resolved, { finish: "nonfoil" }, 3, "c");
    expect(bumped).toBe(false);
    expect(rows.map((r) => r.key)).toEqual(["c", "b", "a"]);
    expect(rows[2].quantity).toBe(1);
  });

  it("never bumps a row that is still waiting for a pick", () => {
    const first = addDecision([], ambiguous, { finish: "nonfoil" }, 1, "a").rows;
    expect(addDecision(first, ambiguous, { finish: "nonfoil" }, 2, "b").rows).toHaveLength(2);
  });

  it("an ambiguous decision carries its choices and counts as unresolved until picked", () => {
    const rows = addDecision([], ambiguous, { finish: "nonfoil" }, 1, "a").rows;
    expect(rows[0].choices).toHaveLength(3);
    expect(unresolvedCount(rows)).toBe(1);
    const picked = pickChoice(rows, "a", ambiguous.choices[2].id);
    expect(picked[0].cardId).toBe(ambiguous.choices[2].id);
    expect(unresolvedCount(picked)).toBe(0);
  });

  it("wears the first candidate provisionally while it waits", () => {
    const row = rowFromDecision(ambiguous, { finish: "nonfoil" }, 1, "a");
    expect(row.cardId).toBe(ambiguous.choices[0].id);
    expect(row.choices.map((c) => c.cardId)).toEqual(ambiguous.choices.map((c) => c.id));
  });

  describe("the order a waiting row offers its printings (issue #1764)", () => {
    /** A choice of `set` and `number`, its id the two together so a test can read the order. */
    const choice = (set: string, number: string): ScannerDecision["choices"][number] => ({
      ...ambiguous.choices[0],
      id: `${set}-${number}`,
      label: { ...ambiguous.choices[0].label!, set, number },
    });
    const offered = (...choices: ScannerDecision["choices"]) =>
      rowFromDecision({ ...ambiguous, choices }, { finish: "nonfoil" }, 1, "a").choices.map(
        (c) => c.cardId,
      );

    it("puts the lower collector number of one set first, whichever the evidence ranked first", () => {
      // A card and its Surge Foil: the same picture, the crops' lead flipping between scans.
      const plain = choice("pip", "117");
      const surge = choice("pip", "617");
      expect(offered(plain, surge)).toEqual(["pip-117", "pip-617"]);
      expect(offered(surge, plain)).toEqual(["pip-117", "pip-617"]);
    });

    it("counts collector numbers as a reader does", () => {
      expect(offered(choice("sld", "1000"), choice("sld", "99a"), choice("sld", "99"))).toEqual([
        "sld-99",
        "sld-99a",
        "sld-1000",
      ]);
    });

    it("keeps each set where its best-ranked printing stood, its printings together", () => {
      expect(
        offered(
          choice("m10", "146"),
          choice("2x2", "300"),
          choice("m10", "133"),
          choice("2x2", "117"),
        ),
      ).toEqual(["m10-133", "m10-146", "2x2-117", "2x2-300"]);
    });

    it("still wears the evidence's best printing provisionally", () => {
      const surge = choice("pip", "617");
      const row = rowFromDecision(
        { ...ambiguous, choices: [surge, choice("pip", "117")] },
        { finish: "nonfoil" },
        1,
        "a",
      );
      expect(row.cardId).toBe("pip-617");
      expect(row.collectorNumber).toBe("617");
      expect(row.choices.map((c) => c.cardId)).toEqual(["pip-117", "pip-617"]);
    });

    it("leaves choices with no label in the session's order", () => {
      const unlabelled = (id: string) => ({ ...ambiguous.choices[0], id, label: null });
      expect(offered(unlabelled("b"), unlabelled("a"))).toEqual(["b", "a"]);
      // The pure order says the same of rows already in the tray.
      const rows = rowFromDecision(
        { ...ambiguous, choices: [unlabelled("b"), unlabelled("a")] },
        { finish: "nonfoil" },
        1,
        "a",
      ).choices;
      expect(pickOrder(rows).map((c) => c.cardId)).toEqual(["b", "a"]);
    });
  });

  it("settles an Unknown finish when the picked printing exists in only one", () => {
    // Live on 2026-10-01: Ruthless Invasion was PLST NPH-93 (non-foil only) or NPH 93, and the
    // row waited as Unknown. Naming the printing answers the finish too.
    const only = {
      ...ambiguous,
      choices: ambiguous.choices.map((c, i) => ({
        ...c,
        finishes: i === 2 ? ["nonfoil"] : ["nonfoil", "foil"],
      })),
    };
    const rows = addDecision([], only, { finish: "unknown" }, 1, "a").rows;
    expect(rows[0].finish).toBe("unknown");
    expect(pickChoice(rows, "a", only.choices[2].id)[0].finish).toBe("nonfoil");
    // A printing in several finishes leaves the question open.
    expect(pickChoice(rows, "a", only.choices[0].id)[0].finish).toBe("unknown");
    // A finish the reader chose stands on a printing made in it…
    const chosen = setFinish(rows, "a", "foil");
    expect(pickChoice(chosen, "a", only.choices[0].id)[0].finish).toBe("foil");
    // …and gives way on one that was never made in it (issue #982).
    expect(pickChoice(chosen, "a", only.choices[2].id)[0].finish).toBe("nonfoil");
  });

  describe("a printing's finishes (issue #982)", () => {
    const foilOnly: ScannerDecision = { ...resolved, finishes: ["foil"] };

    it("carries the printing's finishes on the row", () => {
      expect(rowFromDecision(resolved, { finish: "nonfoil" }, 1, "a").finishes).toEqual([
        "nonfoil",
        "foil",
      ]);
      // A waiting row wears its head candidate's, provisionally.
      expect(rowFromDecision(ambiguous, { finish: "nonfoil" }, 1, "a").finishes).toEqual(
        ambiguous.choices[0].finishes,
      );
    });

    it("never lands a foil-only printing as nonfoil, whatever the default", () => {
      expect(rowFromDecision(foilOnly, { finish: "nonfoil" }, 1, "a").finish).toBe("foil");
      expect(rowFromDecision(foilOnly, { finish: "unknown" }, 1, "a").finish).toBe("foil");
    });

    it("asks again for a finish a printing in several was never made in", () => {
      const twoFoils: ScannerDecision = { ...resolved, finishes: ["foil", "etched"] };
      expect(rowFromDecision(twoFoils, { finish: "nonfoil" }, 1, "a").finish).toBe("unknown");
    });

    it("bumps a foil-only row with the copy a nonfoil default would have filed as foil", () => {
      const first = addDecision([], foilOnly, { finish: "nonfoil" }, 1, "a").rows;
      const { rows, bumped } = addDecision(first, foilOnly, { finish: "nonfoil" }, 2, "b");
      expect(bumped).toBe(true);
      expect(rows).toEqual([expect.objectContaining({ key: "a", finish: "foil", quantity: 2 })]);
    });

    it("refuses a finish the row's printing was never made in", () => {
      const rows = addDecision([], foilOnly, { finish: "foil" }, 1, "a").rows;
      expect(setFinish(rows, "a", "nonfoil")).toEqual(rows);
      expect(setFinish(rows, "a", "etched")).toEqual(rows);
      // Unknown is not a finish, and stays the reader's to give.
      expect(setFinish(rows, "a", "unknown")[0].finish).toBe("unknown");
    });

    it("constrains nothing when the corpus said nothing", () => {
      const silent: ScannerDecision = { ...resolved, finishes: [] };
      const rows = addDecision([], silent, { finish: "nonfoil" }, 1, "a").rows;
      expect(rows[0].finish).toBe("nonfoil");
      expect(setFinish(rows, "a", "etched")[0].finish).toBe("etched");
      // A row written before rows carried their finishes, too.
      const legacy = rows.map((row) => ({ ...row, finishes: undefined }));
      expect(setFinish(legacy, "a", "etched")[0].finish).toBe("etched");
    });

    it("takes the finishes of a printing adopted from outside the row's candidates", () => {
      const rows = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
      const promo = {
        cardId: "promo",
        oracleId: resolved.oracle_id,
        name: "Promo",
        setCode: "p",
        collectorNumber: "1",
        finishes: ["foil"],
      };
      expect(setPrinting(rows, "a", promo)[0]).toMatchObject({
        finish: "foil",
        finishes: ["foil"],
      });
    });

    it("fits the reader's finish to a second opinion's printing", () => {
      const first = setFinish(
        addDecision([], namedBolt, { finish: "nonfoil" }, 1, "a").rows,
        "a",
        "nonfoil",
      );
      const foilPromo: ScannerDecision = {
        ...namedBolt,
        finishes: ["foil"],
        replaces_previous: true,
      };
      expect(addDecision(first, foilPromo, { finish: "nonfoil" }, 2, "b").rows[0]).toMatchObject({
        key: "a",
        finish: "foil",
      });
    });
  });

  it("leaves a row alone when a pick names no candidate it offers", () => {
    const rows = addDecision([], ambiguous, { finish: "nonfoil" }, 1, "a").rows;
    expect(pickChoice(rows, "a", "not-a-candidate")[0]).toEqual(rows[0]);
  });

  it("names a decision with no label as an unknown card", () => {
    const row = rowFromDecision({ ...resolved, label: null }, { finish: "nonfoil" }, 1, "a");
    expect(row).toMatchObject({ name: "Unknown card", setCode: "", collectorNumber: "" });
  });

  it("adopts a printing chosen from outside the row's candidates and closes the question", () => {
    const rows = addDecision([], ambiguous, { finish: "nonfoil" }, 1, "a").rows;
    const chosen = {
      cardId: "elsewhere",
      oracleId: "o-elsewhere",
      name: "Somewhere Else",
      setCode: "lea",
      collectorNumber: "1",
    };
    expect(setPrinting(rows, "a", chosen)[0]).toMatchObject({ ...chosen, choices: [] });
  });

  it("changes one row's finish and no other's", () => {
    const rows = addDecision(
      addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows,
      ambiguous,
      { finish: "nonfoil" },
      2,
      "b",
    ).rows;
    const next = setFinish(rows, "a", "foil");
    expect(next.find((r) => r.key === "a")?.finish).toBe("foil");
    expect(next.find((r) => r.key === "b")?.finish).toBe("nonfoil");
  });

  it("sets a quantity, and reads a non-number as one copy", () => {
    const rows = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
    expect(setQuantity(rows, "a", Number.NaN)[0].quantity).toBe(1);
    expect(setQuantity(rows, "a", 4)[0].quantity).toBe(4);
    expect(setQuantity(rows, "a", 2.7)[0].quantity).toBe(2);
  });

  it("removes the row at zero, as its × does (issue #1500)", () => {
    const rows = addDecision(
      addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows,
      ambiguous,
      { finish: "nonfoil" },
      2,
      "b",
    ).rows;
    expect(setQuantity(rows, "a", 0)).toEqual(removeRow(rows, "a"));
    expect(setQuantity(rows, "a", 0).map((r) => r.key)).toEqual(["b"]);
    expect(setQuantity(rows, "b", -1).map((r) => r.key)).toEqual(["a"]);
  });

  it("builds import items and refuses while a row is unresolved", () => {
    const rows = addDecision([], resolved, { finish: "foil" }, 1, "a").rows;
    expect(importItems(rows, "NM")).toEqual([
      { cardId: resolved.printing, quantity: 1, finish: "foil", condition: "NM" },
    ]);
    const mixed = addDecision(rows, ambiguous, { finish: "nonfoil" }, 2, "b").rows;
    expect(() => importItems(mixed, "NM")).toThrow();
  });

  /**
   * **Two copies the scanner could not read may be one foil and one not**, and a row of two can only
   * ever be set to one finish — so each Unknown copy lands on a row of its own.
   */
  it("never bumps a row of unknown finish", () => {
    const first = addDecision([], resolved, { finish: "unknown" }, 1, "a").rows;
    const { rows, bumped } = addDecision(first, resolved, { finish: "unknown" }, 2, "b");
    expect(bumped).toBe(false);
    expect(rows.map((r) => [r.key, r.finish, r.quantity])).toEqual([
      ["b", "unknown", 1],
      ["a", "unknown", 1],
    ]);
  });

  /** A second opinion fills an Unknown finish, and never overwrites one the row already had. */
  it("takes a second opinion's finish only when the row's was unknown", () => {
    const first = addDecision([], namedBolt, { finish: "unknown" }, 1, "a").rows;
    const second = { ...ambiguous, replaces_previous: true };
    expect(addDecision(first, second, { finish: "foil" }, 2, "b").rows[0]).toMatchObject({
      key: "a",
      finish: "foil",
    });
    const set = setFinish(first, "a", "nonfoil");
    expect(addDecision(set, second, { finish: "foil" }, 2, "b").rows[0].finish).toBe("nonfoil");
  });

  it("sets a row back to unknown, to hold it out of the next Add", () => {
    const rows = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
    expect(setFinish(rows, "a", "unknown")[0].finish).toBe("unknown");
  });

  /**
   * **Add files the known rows and leaves the rest, and says both** — `readyRows` and
   * `needsFinishCount` are the button's two figures, counted in copies so they sum to the tray's.
   */
  it("splits a commit into the known-finish rows and the ones that need a finish", () => {
    let rows = addDecision([], resolved, { finish: "foil" }, 1, "a").rows;
    rows = addDecision(rows, resolved, { finish: "foil" }, 2, "a2").rows; // a bump: ×2
    rows = addDecision(rows, namedBolt, { finish: "unknown" }, 3, "b").rows;
    rows = setQuantity(rows, "b", 3);

    expect(readyRows(rows).map((r) => r.key)).toEqual(["a"]);
    expect(needsFinishCount(rows)).toBe(3);
    expect(totalCopies(readyRows(rows)) + needsFinishCount(rows)).toBe(totalCopies(rows));

    const plan = commitPlan(rows, "NM");
    expect(plan.items).toEqual([
      { cardId: resolved.printing, quantity: 2, finish: "foil", condition: "NM" },
    ]);
    expect(plan.taken.map((r) => r.key)).toEqual(["a"]);
  });

  it("refuses a commit of nothing but unknown finishes, in words", () => {
    const rows = addDecision([], resolved, { finish: "unknown" }, 1, "a").rows;
    expect(() => commitPlan(rows, "NM")).toThrow(NO_FINISHED_ROWS);
  });

  /** The older rule stands: an unresolved printing stops everything, whatever its finish. */
  it("still refuses a commit while any row waits for a printing, unknown finish or not", () => {
    const known = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
    const waiting = addDecision(known, ambiguous, { finish: "unknown" }, 2, "b").rows;
    expect(() => commitPlan(waiting, "NM")).toThrow("still waiting for a printing");
  });

  /** A caller that skipped the split is refused rather than sending the collection a word it
   *  does not file. */
  it("refuses to build an import line for a row of unknown finish", () => {
    const rows = addDecision([], resolved, { finish: "unknown" }, 1, "a").rows;
    expect(() => importItems(rows, "NM")).toThrow("has no finish yet");
  });

  describe("a printing added by hand (issue #978)", () => {
    const picked = {
      cardId: "bolt-2x2",
      oracleId: "bolt",
      name: "Lightning Bolt",
      setCode: "2x2",
      collectorNumber: "117",
      finishes: ["nonfoil", "foil"],
    };

    it("lands as a settled newest row in the reader's finish", () => {
      const first = addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows;
      const { rows, bumped } = addPicked(first, picked, "foil", 2, "b");
      expect(bumped).toBe(false);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual({
        key: "b",
        ...picked,
        finish: "foil",
        quantity: 1,
        choices: [],
        addedAt: 2,
      });
      expect(unresolvedCount(rows)).toBe(0);
    });

    it("bumps the newest row of the same printing and finish, and nothing else", () => {
      const once = addPicked([], picked, "foil", 1, "a").rows;
      const twice = addPicked(once, picked, "foil", 2, "b");
      expect(twice.bumped).toBe(true);
      expect(twice.rows).toEqual([{ ...once[0], quantity: 2, addedAt: 2 }]);
      // Another finish is another row, as for a scan.
      expect(addPicked(twice.rows, picked, "nonfoil", 3, "c").rows).toHaveLength(2);
    });

    it("never bumps a row of unknown finish or one waiting for a pick", () => {
      const unknown = addPicked([], picked, "unknown", 1, "a").rows;
      expect(addPicked(unknown, picked, "unknown", 2, "b").rows).toHaveLength(2);
      const waiting = addDecision([], ambiguous, { finish: "nonfoil" }, 1, "w").rows;
      const sameAsProvisional = { ...picked, cardId: waiting[0].cardId };
      expect(addPicked(waiting, sameAsProvisional, "nonfoil", 2, "b").rows).toHaveLength(2);
    });

    /** Issue #1557: a hand-added row offered every finish, so a foil-only card filed as nonfoil. */
    describe("a printing made in one finish", () => {
      const promo = { ...picked, cardId: "bolt-jgp", setCode: "jgp", collectorNumber: "1" };
      const foilOnly = { ...promo, finishes: ["foil"] };

      it("offers only its finishes, as a scanned row of it does", () => {
        const row = addPicked([], foilOnly, "foil", 1, "a").rows[0];
        expect(row.finishes).toEqual(["foil"]);
        expect(trayFinishChoices(row.finishes)).toEqual(["foil", "unknown"]);
      });

      it("refuses a finish it was never made in, in the menu and from the caller", () => {
        const rows = addPicked([], foilOnly, "foil", 1, "a").rows;
        expect(setFinish(rows, "a", "nonfoil")[0].finish).toBe("foil");
        expect(addPicked([], foilOnly, "nonfoil", 1, "a").rows[0].finish).toBe("foil");
      });

      it("bumps by the finish it lands in, not the one it was handed", () => {
        const once = addPicked([], foilOnly, "foil", 1, "a").rows;
        expect(addPicked(once, foilOnly, "nonfoil", 2, "b").bumped).toBe(true);
      });

      it("constrains nothing when the card database did not say", () => {
        const row = addPicked([], { ...promo, finishes: [] }, "nonfoil", 1, "a").rows[0];
        expect(row.finish).toBe("nonfoil");
        expect(trayFinishChoices(row.finishes)).toEqual(["nonfoil", "foil", "etched", "unknown"]);
      });
    });
  });

  it("counts copies and removes rows", () => {
    const rows = addDecision(
      addDecision([], resolved, { finish: "nonfoil" }, 1, "a").rows,
      resolved,
      { finish: "nonfoil" },
      2,
      "b",
    ).rows;
    expect(totalCopies(rows)).toBe(2);
    expect(removeRow(rows, "a")).toHaveLength(0);
  });

  describe("the walk through the rows waiting on a decision", () => {
    const known = rowFromDecision(resolved, { finish: "nonfoil" }, 1, "known");
    const pick = rowFromDecision(ambiguous, { finish: "nonfoil" }, 2, "pick");
    const finish = rowFromDecision(resolved, { finish: "unknown" }, 3, "finish");

    it("counts a printing to pick and a finish to name as decisions, and nothing else", () => {
      expect(needsDecision(known)).toBe(false);
      expect(needsDecision(pick)).toBe(true);
      expect(needsDecision(finish)).toBe(true);
    });

    /**
     * The one count behind every *N need you*: rows, one stop of the walk each — a row of unknown
     * finish bumped to three copies is still one question — so the chip, the sheet's line and the
     * desktop's header agree by construction.
     */
    it("counts the rows still asking something, not their copies", () => {
      expect(needYouCount([])).toBe(0);
      expect(needYouCount([known])).toBe(0);
      expect(needYouCount([pick, known, finish])).toBe(2);
      expect(needYouCount([{ ...finish, quantity: 3 }, known])).toBe(1);
      expect(needYouLabel(needYouCount([pick, known, finish]))).toBe("2 need you");
    });

    it("walks the waiting rows in the tray's order, skipping the settled ones, and wraps", () => {
      const rows = [pick, known, finish];
      expect(nextDecisionKey(rows, null)).toBe("pick");
      expect(nextDecisionKey(rows, "pick")).toBe("finish");
      expect(nextDecisionKey(rows, "finish")).toBe("pick");
      // From a settled row — one the reader has just answered — the walk carries on past it.
      expect(nextDecisionKey(rows, "known")).toBe("finish");
    });

    it("follows a row by its key when a scan lands above it", () => {
      // A new card at the head shifts every index; the cursor still means the row it named.
      const scanned = { ...finish, key: "scanned" };
      expect(nextDecisionKey([scanned, pick, known, finish], "pick")).toBe("finish");
    });

    it("starts from the top when the cursor's row has gone", () => {
      expect(nextDecisionKey([known, finish, pick], "removed")).toBe("finish");
    });

    it("answers with the one row left, even when it is the cursor's own", () => {
      expect(nextDecisionKey([known, pick], "pick")).toBe("pick");
    });

    it("answers null when nothing is waiting, or the tray is empty", () => {
      expect(nextDecisionKey([known], null)).toBeNull();
      expect(nextDecisionKey([known], "known")).toBeNull();
      expect(nextDecisionKey([], null)).toBeNull();
    });
  });

  describe("a landing, for the tray's scroll to its top (issue #1320)", () => {
    const first = addDecision([], resolved, { finish: "nonfoil" }, 1, "first").rows;

    it("lands a new row, a second copy, a second opinion and a card added by hand", () => {
      const scanned = addDecision(first, namedBolt, { finish: "nonfoil" }, 2, "bolt").rows;
      expect(headLanded(first, scanned)).toBe(true);
      // The same printing again bumps the head — the same key, a fresh stamp.
      const bumped = addDecision(scanned, namedBolt, { finish: "nonfoil" }, 3, "spare").rows;
      expect(bumped[0].key).toBe("bolt");
      expect(headLanded(scanned, bumped)).toBe(true);
      const reread = addDecision(
        scanned,
        { ...ambiguous, replaces_previous: true },
        { finish: "nonfoil" },
        4,
        "spare",
      ).rows;
      expect(reread[0].key).toBe("bolt");
      expect(headLanded(scanned, reread)).toBe(true);
      const picked = addPicked(
        first,
        {
          cardId: "hand",
          oracleId: null,
          name: "Hand-picked",
          setCode: "lea",
          collectorNumber: "1",
          finishes: [],
        },
        "nonfoil",
        5,
        "hand",
      ).rows;
      expect(headLanded(first, picked)).toBe(true);
    });

    it("lands nothing for an edit, a removal of the head, an empty tray or the same rows", () => {
      const rows = addDecision(first, namedBolt, { finish: "nonfoil" }, 2, "bolt").rows;
      expect(headLanded(rows, setQuantity(rows, "bolt", 3))).toBe(false);
      expect(headLanded(rows, setFinish(rows, "bolt", "foil"))).toBe(false);
      // The row the head uncovers was already there, with its own stamp.
      expect(headLanded(rows, removeRow(rows, "bolt"))).toBe(false);
      expect(headLanded(rows, [])).toBe(false);
      expect(headLanded(rows, rows)).toBe(false);
    });
  });

  it("reads the stored layout word, taking anything but list as the grid", () => {
    expect(trayLayoutOf("list")).toBe("list");
    expect(trayLayoutOf("grid")).toBe("grid");
    // A word another build wrote, and the empty string a hand-edited row could hold, still draw a tray.
    expect(trayLayoutOf("stacks")).toBe("grid");
    expect(trayLayoutOf("")).toBe("grid");
  });
});

/** One line of a past scan, as `scan_history_get` answers it. */
function batchLine(over: Partial<ScanBatchLine>): ScanBatchLine {
  return {
    id: 1,
    cardId: "saga",
    oracleId: "o-saga",
    name: "Urza's Saga",
    setCode: "mh2",
    setName: "Modern Horizons 2",
    collectorNumber: "259",
    rarity: "rare",
    layout: "saga",
    finish: "foil",
    quantity: 2,
    finishes: ["nonfoil", "foil"],
    printingGone: false,
    ...over,
  };
}

describe("addBatch (issue #1374)", () => {
  const keys = () => {
    let n = 0;
    return () => `back-${++n}`;
  };

  it("lands every line as a settled row at the head, in the batch's order", () => {
    const existing = rowFromDecision(resolved, { finish: "nonfoil" }, 1, "old");
    const { rows, copies, left } = addBatch(
      [existing],
      [
        batchLine({ id: 1 }),
        batchLine({
          id: 2,
          cardId: "bolt",
          name: "Lightning Bolt",
          quantity: 1,
          finish: "nonfoil",
        }),
      ],
      99,
      keys(),
    );
    expect(rows.map((r) => r.key)).toEqual(["back-1", "back-2", "old"]);
    expect(rows[0]).toEqual({
      key: "back-1",
      cardId: "saga",
      oracleId: "o-saga",
      name: "Urza's Saga",
      setCode: "mh2",
      collectorNumber: "259",
      finish: "foil",
      finishes: ["nonfoil", "foil"],
      quantity: 2,
      choices: [],
      addedAt: 99,
    });
    expect(rows[2]).toBe(existing);
    expect(copies).toBe(3);
    expect(left).toBe(0);
    // Settled: an Add files them as they stand.
    expect(unresolvedCount(rows)).toBe(0);
  });

  it("never bumps the newest row, even for the same printing in the same finish", () => {
    const first = addBatch([], [batchLine({})], 1, keys()).rows;
    const again = addBatch(first, [batchLine({})], 2, keys()).rows;
    expect(again).toHaveLength(2);
    expect(totalCopies(again)).toBe(4);
  });

  it("fits a finish the printing no longer has, asking again rather than guessing", () => {
    const { rows } = addBatch(
      [],
      [
        batchLine({ finish: "foil", finishes: ["nonfoil", "etched"] }),
        batchLine({ id: 2, finish: "nonfoil", finishes: ["foil"] }),
        batchLine({ id: 3, finish: "etched", finishes: [] }),
      ],
      1,
      keys(),
    );
    expect(rows.map((r) => r.finish)).toEqual(["unknown", "foil", "etched"]);
  });

  it("leaves out a line whose printing has gone, and counts its copies", () => {
    const { rows, copies, left } = addBatch(
      [],
      [batchLine({}), batchLine({ id: 2, cardId: "gone", printingGone: true, quantity: 3 })],
      1,
      keys(),
    );
    expect(rows.map((r) => r.cardId)).toEqual(["saga"]);
    expect(copies).toBe(2);
    expect(left).toBe(3);
  });

  it("refuses a pile the tray's store would refuse, before building it", () => {
    const full = Array.from({ length: MAX_TRAY_ROWS }, (_, i) =>
      rowFromDecision(resolved, { finish: "nonfoil" }, 1, `k${i}`),
    );
    expect(() => addBatch(full, [batchLine({})], 1, keys())).toThrow(BATCH_WONT_FIT);
    expect(addBatch(full.slice(1), [batchLine({})], 1, keys()).rows).toHaveLength(MAX_TRAY_ROWS);
  });
});

describe("needYouLabel", () => {
  it("agrees with the count", () => {
    expect(needYouLabel(1)).toBe("1 needs you");
    expect(needYouLabel(2)).toBe("2 need you");
    expect(needYouLabel(3)).toBe("3 need you");
  });
});
