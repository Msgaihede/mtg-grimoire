import { describe, expect, it } from "vitest";
import { gameCard } from "./fixtures";
import {
  MENU_COUNTER_KINDS,
  counterChanges,
  counterKinds,
  likelyKind,
  typedKind,
} from "./counterTotals";

const turret = (count = 8) =>
  gameCard("Fire Nation Turret", {
    typeLine: "Artifact",
    counters: count === 0 ? [] : [{ kind: "charge", count }],
  });

describe("counterKinds", () => {
  it("lists the menu's four, then every other kind the card carries in its order", () => {
    expect(counterKinds(turret())).toEqual(["+1/+1", "-1/-1", "loyalty", "charge"]);
    const saga = gameCard("Urza's Saga", {
      counters: [
        { kind: "charge", count: 1 },
        { kind: "lore", count: 2 },
        { kind: "time", count: 4 },
      ],
    });
    expect(counterKinds(saga)).toEqual([...MENU_COUNTER_KINDS, "lore", "time"]);
  });
});

describe("likelyKind", () => {
  it("is the first kind the card carries", () => {
    const both = gameCard("Llanowar Elves", {
      counters: [
        { kind: "charge", count: 1 },
        { kind: "+1/+1", count: 2 },
      ],
    });
    expect(likelyKind(both, counterKinds(both))).toBe("+1/+1");
    const suspended = gameCard("Rift Bolt", { counters: [{ kind: "time", count: 3 }] });
    expect(likelyKind(suspended, counterKinds(suspended))).toBe("time");
  });

  it("is the one the card's type most often takes when it carries none", () => {
    const kinds = [...MENU_COUNTER_KINDS];
    expect(likelyKind(turret(0), kinds)).toBe("charge");
    const jace = gameCard("Jace", { typeLine: "Legendary Planeswalker — Jace" });
    expect(likelyKind(jace, kinds)).toBe("loyalty");
    const elves = gameCard("Llanowar Elves", { typeLine: "Creature — Elf Druid" });
    expect(likelyKind(elves, kinds)).toBe("+1/+1");
    // An artifact creature is a creature first.
    const golem = gameCard("Golem", { typeLine: "Artifact Creature — Golem" });
    expect(likelyKind(golem, kinds)).toBe("+1/+1");
  });
});

describe("typedKind", () => {
  it("spells a typed kind as phase reads one", () => {
    expect(typedKind("time")).toBe("time");
    // phase's own time counter is "time" or "TIME", never "Time" (a custom counter of that name).
    expect(typedKind("  Time ")).toBe("time");
    expect(typedKind("Oil counters")).toBe("oil");
    expect(typedKind("page counter")).toBe("page");
    expect(typedKind("+2/+2")).toBe("+2/+2");
    expect(typedKind("First   Strike")).toBe("first strike");
    // A word that ends in "counter" is a word, not a kind with "counter" after it.
    expect(typedKind("encounter")).toBe("encounter");
  });

  it("is null when nothing is left to name a kind", () => {
    expect(typedKind("")).toBeNull();
    expect(typedKind("   ")).toBeNull();
    expect(typedKind("counters")).toBeNull();
    expect(typedKind(" Counter ")).toBeNull();
  });
});

describe("counterChanges", () => {
  it("sends each changed kind's difference as one action, in the totals' order", () => {
    const card = turret(8);
    expect(
      counterChanges(card, [
        ["+1/+1", 0],
        ["charge", 20],
        ["time", 3],
      ]),
    ).toEqual([
      { type: "counters", id: card.id, kind: "charge", delta: 12 },
      { type: "counters", id: card.id, kind: "time", delta: 3 },
    ]);
  });

  it("takes counters off down to the total, and sends nothing for a total that stays", () => {
    const card = turret(8);
    expect(counterChanges(card, [["charge", 0]])).toEqual([
      { type: "counters", id: card.id, kind: "charge", delta: -8 },
    ]);
    expect(counterChanges(card, [["charge", 8]])).toEqual([]);
    expect(counterChanges(card, [["oil", 0]])).toEqual([]);
  });
});
