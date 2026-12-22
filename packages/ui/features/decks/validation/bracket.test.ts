import { beforeEach, describe, expect, it } from "vitest";
import type { DeckCombo } from "@/lib/ipc";
import { card, gameChanger, islands, resetRowIds } from "./fixtures";
import {
  bracketWarning,
  comboBrackets,
  comboFloor,
  describeReason,
  estimateBracket,
} from "./bracket";
import type { BracketCardFacts, CardFacts } from "./types";

/**
 * The bracket estimate is an **advisory**, and these tests are written to say so: they assert
 * the *shape* of the reading — which rule fired, which cards are behind it, that the floor
 * moves in the right direction — as well as the digit, because the digit is a **floor** with a rule behind every rung and is therefore worth pinning.
 *
 * Every card fixture is a real printing, probed read-only out of the local card database on
 * 2026-08-05, and the `gameChanger: true` rows come from `fixtures.ts`'s `GAME_CHANGERS`.
 *
 * **The `bracketTag` on every combo below is the test's input and not a claim about
 * Spellbook's classification of that particular combo.** The card pairs are real so a failure
 * message reads like Magic; the letter beside them is whichever rung the test is about. What
 * this app promises is what it reads off a letter, never that a given combo carries a given
 * letter — that is Commander Spellbook's editors' call and arrives in the bulk file.
 */

beforeEach(() => {
  resetRowIds();
  nextCombo = 1;
});

let nextCombo = 1;

/**
 * One row of `combos_for_cards`, as Task B's read answers it.
 *
 * Local rather than in `fixtures.ts` because a combo is not a card fact: nothing else in
 * `validation/` takes one, and the shared fixture file is the mirror of `DeckCard` and the
 * `format_specs` seed. A second builder there would be a second thing to keep in step with an
 * IPC shape that only this module reads.
 */
function combo(overrides: Partial<DeckCombo> = {}): DeckCombo {
  return {
    id: `v-${nextCombo++}`,
    bracketTag: "C",
    cards: ["Basalt Monolith", "Rings of Brighthearth"],
    templateCount: 0,
    produces: "Infinite colorless mana",
    popularity: 4200,
    ...overrides,
  };
}

/** Mass land denial, as printed. `Destroy all lands.` is the phrase; the other three are why
 *  the check reads a sentence rather than that phrase. */
const ARMAGEDDON = card({
  name: "Armageddon",
  manaCost: "{3}{W}",
  cmc: 4,
  typeLine: "Sorcery",
  oracleText: "Destroy all lands.",
  colors: "W",
  colorIdentity: "W",
});

const JOKULHAUPS = card({
  name: "Jokulhaups",
  manaCost: "{4}{R}{R}",
  cmc: 6,
  typeLine: "Sorcery",
  oracleText: "Destroy all artifacts, creatures, and lands. They can't be regenerated.",
  colors: "R",
  colorIdentity: "R",
});

const RUINATION = card({
  name: "Ruination",
  manaCost: "{3}{R}",
  cmc: 4,
  typeLine: "Sorcery",
  oracleText: "Destroy all nonbasic lands.",
  colors: "R",
  colorIdentity: "R",
});

const WILDFIRE = card({
  name: "Wildfire",
  manaCost: "{4}{R}{R}",
  cmc: 6,
  typeLine: "Sorcery",
  oracleText:
    "Each player sacrifices four lands of their choice. Wildfire deals 4 damage to each creature.",
  colors: "R",
  colorIdentity: "R",
});

const TIME_WARP = card({
  name: "Time Warp",
  manaCost: "{3}{U}{U}",
  cmc: 5,
  typeLine: "Sorcery",
  oracleText: "Target player takes an extra turn after this one.",
  colors: "U",
  colorIdentity: "U",
});

const NEXUS_OF_FATE = card({
  name: "Nexus of Fate",
  manaCost: "{5}{U}{U}",
  cmc: 7,
  typeLine: "Instant",
  oracleText:
    "Take an extra turn after this one.\nIf Nexus of Fate would be put into a graveyard from " +
    "anywhere, reveal Nexus of Fate and shuffle it into its owner's library instead.",
  colors: "U",
  colorIdentity: "U",
});

/** The third one. */
const TEMPORAL_MANIPULATION = card({
  name: "Temporal Manipulation",
  manaCost: "{3}{U}{U}",
  cmc: 5,
  typeLine: "Sorcery",
  oracleText: "Take an extra turn after this one.",
  colors: "U",
  colorIdentity: "U",
});

/** Ramp, not a tutor — and since October 2025 neither one is a signal at all. */
const RAMPANT_GROWTH = card({
  name: "Rampant Growth",
  manaCost: "{1}{G}",
  cmc: 2,
  typeLine: "Sorcery",
  oracleText:
    "Search your library for a basic land card, put that card onto the battlefield tapped, " +
    "then shuffle.",
  colors: "G",
  colorIdentity: "G",
});

/**
 * A tutor for **any** card, and deliberately not flagged as a Game Changer, so a test using it
 * is about the tutor grep that used to exist and nothing else.
 */
const DEMONIC_TUTOR = card({
  name: "Demonic Tutor",
  manaCost: "{1}{B}",
  cmc: 2,
  typeLine: "Sorcery",
  oracleText: "Search your library for a card, put that card into your hand, then shuffle.",
  colors: "B",
  colorIdentity: "B",
  gameChanger: false,
});

/** A vanilla creature, so a deck can be built that flags nothing at all. */
const GRIZZLY_BEARS = card({
  name: "Grizzly Bears",
  manaCost: "{1}{G}",
  cmc: 2,
  typeLine: "Creature — Bear",
  oracleText: "",
  colors: "G",
  colorIdentity: "G",
});

/** The whole reading of a deck that flags nothing, so the base-floor tests assert the shape and
 *  not just the digit — a new field that silently defaults wrong is exactly what a `toEqual`
 *  against this catches. **`floor: 2` since 2026-09-01, and `reasons: []` beside it is the
 *  half that says why**: no rule fired, so the number is the base rather than a reading, and
 *  those two fields have to move together or the estimate is claiming a reason it has not got. */
const NOTHING_FOUND = {
  floor: 2,
  gameChangers: 0,
  gameChangerNames: [],
  fastManaNames: [],
  massLandDenial: [],
  extraTurns: [],
  combos: [],
  possibleCombos: [],
  reasons: [],
};

describe("the floor", () => {
  it("reads a deck that flags nothing as 2", () => {
    expect(estimateBracket([GRIZZLY_BEARS, RAMPANT_GROWTH, islands(60)])).toEqual(NOTHING_FOUND);
  });

  it("reads an empty deck rather than throwing on one", () => {
    expect(estimateBracket([])).toEqual(NOTHING_FOUND);
  });

  /**
   * **1 is a number this estimator cannot produce, and that is the rule rather than a property
   * of these fixtures**: brackets 1 and 2 have the same card limits, and what separates them is
   * whether the deck puts a theme before power, which no card list shows.
   */
  it("never answers 1, whatever it is handed", () => {
    const decks: CardFacts[][] = [
      [],
      [GRIZZLY_BEARS, RAMPANT_GROWTH, islands(60)],
      [DEMONIC_TUTOR, islands(60)],
      [TIME_WARP, islands(60)],
      [ARMAGEDDON, JOKULHAUPS, RUINATION, WILDFIRE],
      [gameChanger("Rhystic Study"), islands(60)],
    ];
    const combos: DeckCombo[][] = [[], [combo({ bracketTag: "E" })], [combo({ bracketTag: "R" })]];

    for (const deck of decks) {
      for (const list of combos) {
        const { floor } = estimateBracket(deck, list);
        expect(floor).toBeGreaterThanOrEqual(2);
        expect(floor).toBeLessThanOrEqual(5);
      }
    }
  });

  /** The document's own numbered cell: bracket 3 allows "up to 3", so one to three of them
   *  bars a deck from 2 and no further. */
  it("reads one to three Game Changers as 3", () => {
    const one = estimateBracket([gameChanger("Rhystic Study"), islands(60)]);
    const three = estimateBracket([
      gameChanger("Rhystic Study"),
      gameChanger("Cyclonic Rift"),
      gameChanger("The One Ring"),
      islands(60),
    ]);

    expect(one.floor).toBe(3);
    expect(three.gameChangers).toBe(3);
    expect(three.floor).toBe(3);
  });

  /** Bracket 4 allows "up to six", so four to six bar a deck from 3 and a seventh from 4. */
  it("reads four to six Game Changers as 4, and a seventh as 5", () => {
    const slow = (n: number) =>
      Array.from({ length: n }, (_, i) => card({ name: `Game Changer ${i}`, gameChanger: true }));

    expect(estimateBracket(slow(3)).floor).toBe(3);
    expect(estimateBracket(slow(4)).floor).toBe(4);
    expect(estimateBracket(slow(6)).floor).toBe(4);
    expect(estimateBracket(slow(7)).floor).toBe(5);
    expect(estimateBracket(slow(7)).reasons.map((r) => r.code)).toEqual(["game-changers"]);
  });

  /** Bracket 3 allows no fast mana at all and bracket 4 allows three of it, so one mox is a 4 on
   *  its own and a fourth is a 5, long before the count of Game Changers says either. */
  it("reads one to three fast-mana Game Changers as 4, and a fourth as 5", () => {
    const moxen = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        card({ name: `Mox ${i}`, gameChanger: true, gameChangerCategory: "fastmana" }),
      );

    expect(estimateBracket(moxen(1)).floor).toBe(4);
    expect(estimateBracket(moxen(1)).reasons.map((r) => r.code)).toEqual(["fast-mana"]);
    expect(estimateBracket(moxen(3)).floor).toBe(4);
    expect(estimateBracket(moxen(4)).floor).toBe(5);
    expect(estimateBracket(moxen(4)).reasons.map((r) => r.code)).toEqual(["fast-mana"]);
  });

  /** Mass land denial is barred from every bracket below 5 since December 2026: bracket 4 no longer
   *  allows it, so one Armageddon leaves a deck nowhere else to be. */
  it("reads mass land denial as 5", () => {
    const estimate = estimateBracket([ARMAGEDDON, GRIZZLY_BEARS, islands(60)]);

    expect(estimate.gameChangers).toBe(0);
    expect(estimate.floor).toBe(5);
  });

  /** "No more than one extra-turn card per deck" is the announcement's own rule of thumb, for
   *  bracket 1 as for bracket 3 — so one card is listed and raises nothing. */
  it("reads a single extra-turn card as 2, with no reason", () => {
    const estimate = estimateBracket([TIME_WARP, GRIZZLY_BEARS, islands(60)]);

    expect(estimate.extraTurns).toEqual(["Time Warp"]);
    expect(estimate.floor).toBe(2);
    expect(estimate.reasons).toEqual([]);
  });

  it("reads two extra-turn cards as 4", () => {
    const estimate = estimateBracket([TIME_WARP, NEXUS_OF_FATE, islands(60)]);

    expect(estimate.extraTurns).toEqual(["Time Warp", "Nexus of Fate"]);
    expect(estimate.floor).toBe(4);
    expect(estimate.reasons.map((r) => r.code)).toEqual(["extra-turns"]);
  });

  it("takes the highest rung when several fire", () => {
    // 1 Game Changer says 3, one Armageddon says 5.
    const estimate = estimateBracket([gameChanger("Rhystic Study"), ARMAGEDDON, islands(60)]);

    expect(estimate.floor).toBe(5);
  });

  it("takes the highest rung whichever order the rules are in", () => {
    // Two extra turns say 4, two Game Changers say 3.
    const estimate = estimateBracket([
      TIME_WARP,
      NEXUS_OF_FATE,
      gameChanger("Rhystic Study"),
      gameChanger("Cyclonic Rift"),
      islands(60),
    ]);

    expect(estimate.floor).toBe(4);
  });
});

describe("tutors, which are no longer a signal", () => {
  /**
   * The [21 October 2025 update](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-october-21-2025)
   * removed the tutor limits from every bracket — the column reads "unrestricted" in all five
   * rows. `isTutor` used to lift this deck to 2 and is gone.
   */
  it("leaves a deck that can find any card it likes on the floor", () => {
    expect(estimateBracket([DEMONIC_TUTOR, islands(60)])).toEqual(NOTHING_FOUND);
  });

  it("reads a pile of nothing but tutors and ramp as 2", () => {
    const vampiricTutor = card({
      name: "Vampiric Tutor",
      manaCost: "{B}",
      cmc: 1,
      typeLine: "Instant",
      oracleText:
        "Search your library for a card, then shuffle and put that card on top. You lose 2 life.",
      colors: "B",
      colorIdentity: "B",
      gameChanger: false,
    });

    expect(estimateBracket([DEMONIC_TUTOR, vampiricTutor, RAMPANT_GROWTH]).floor).toBe(2);
  });

  /** …and a tutor cannot lift a floor that combos and text already set, either: the estimate
   *  of a deck with one is the estimate of the same deck without it. */
  it("changes nothing about a deck that already reads higher", () => {
    const without = estimateBracket([gameChanger("Rhystic Study"), islands(60)]);
    const with_ = estimateBracket([gameChanger("Rhystic Study"), DEMONIC_TUTOR, islands(60)]);

    expect(with_.floor).toBe(without.floor);
    expect(with_.reasons).toEqual(without.reasons);
  });
});

describe("Game Changers", () => {
  /** `game_changer` is a column, not a list this app keeps — the panel updates the list and a
   *  sync brings it in. The names are what the panel discloses behind the number. */
  it("counts the flagged cards and names them", () => {
    const estimate = estimateBracket([
      gameChanger("Rhystic Study"),
      gameChanger("Cyclonic Rift"),
      gameChanger("The One Ring"),
      gameChanger("Ancient Tomb"),
      GRIZZLY_BEARS,
      islands(60),
    ]);

    expect(estimate.gameChangers).toBe(4);
    expect(estimate.gameChangerNames).toEqual([
      "Rhystic Study",
      "Cyclonic Rift",
      "The One Ring",
      "Ancient Tomb",
    ]);
    // The fast mana among them, which has a limit of its own.
    expect(estimate.fastManaNames).toEqual(["Ancient Tomb"]);
  });

  /** A row synced before the category existed is still a Game Changer. It is not counted as fast
   *  mana: the reading is low until the next sync rather than wrong. */
  it("counts a Game Changer whose category is unknown, and not as fast mana", () => {
    const tomb = { ...gameChanger("Ancient Tomb"), gameChangerCategory: null };
    const estimate = estimateBracket([tomb, islands(60)]);

    expect(estimate.gameChangers).toBe(1);
    expect(estimate.fastManaNames).toEqual([]);
    expect(estimate.floor).toBe(3);
  });

  /** The list is `game_changer`'s to keep. A category on a card that is off it — one the panel has
   *  removed, in a corpus half a sync behind — is not a Game Changer by the back door. */
  it("reads the category only on a card that is on the list", () => {
    const off = card({ name: "Off The List", gameChanger: false, gameChangerCategory: "fastmana" });

    expect(estimateBracket([off, islands(60)])).toEqual(NOTHING_FOUND);
  });

  /** The flag is `boolean | null`: an orphaned row knows nothing about itself and must not be
   *  counted either way. */
  it("does not count a row whose flag is unknown", () => {
    const orphan = card({ name: "Gone Card", gameChanger: null });

    expect(estimateBracket([orphan]).gameChangers).toBe(0);
  });

  /** The same card in two categories is one card. */
  it("names a card once however many rows hold it", () => {
    const deck = [gameChanger("Rhystic Study"), gameChanger("Rhystic Study", "side")];

    expect(estimateBracket(deck).gameChangerNames).toEqual(["Rhystic Study"]);
  });

  /** A pile the user switched off is not the deck — the engine drops it before every rule and
   *  so does this. The Maybeboard is the commonest of those and is inactive because
   *  `schema::PREDEFINED_CATEGORIES` seeds it so, not because this file knows the word. */
  it("ignores an inactive category", () => {
    const deck = [gameChanger("Rhystic Study", "maybe"), islands(60)];

    expect(estimateBracket(deck).gameChangers).toBe(0);
    expect(estimateBracket(deck).floor).toBe(2);
  });
});

describe("mass land denial", () => {
  it("finds the four shapes it is printed in", () => {
    const found = estimateBracket([ARMAGEDDON, JOKULHAUPS, RUINATION, WILDFIRE]);

    expect(found.massLandDenial).toEqual(["Armageddon", "Jokulhaups", "Ruination", "Wildfire"]);
  });

  /**
   * `Islands` contains `lands`, and a substring test made sixteen cards named after a land
   * type into mass land denial — one hit of which pins the whole estimate at bracket 4.
   */
  it("does not read a land type as the word lands", () => {
    const walkTheAeons = card({
      name: "Walk the Aeons",
      manaCost: "{3}{U}{U}",
      cmc: 5,
      typeLine: "Sorcery",
      oracleText:
        "Take an extra turn after this one.\nBuyback—Sacrifice three Islands. (You may " +
        "sacrifice three Islands in addition to any other costs as you cast this spell. If " +
        "you do, put this card into your hand as it resolves.)",
      colors: "U",
      colorIdentity: "U",
    });

    const estimate = estimateBracket([walkTheAeons]);
    expect(estimate.massLandDenial).toEqual([]);
    // It is still an extra-turn card, which is the only thing it should have been read as.
    expect(estimate.extraTurns).toEqual(["Walk the Aeons"]);
    expect(estimate.floor).toBe(2);
  });

  /**
   * **`Homelands` contains `lands`**, and the sentence it is in says `destroy all` — so without
   * the word boundary this artifact, which does nothing to a land, is mass land denial and pins
   * the whole estimate at 4.
   *
   * Re-measured against the live corpus on 2026-08-27, as the shipped `isMassLandDenial` reads
   * it: **four** cards are kept out by the boundary and nothing else — this one, and Boil,
   * Boiling Seas and Tsunami, whose `Destroy all Islands.` is a colour hoser the app has decided
   * not to read as denial. Apocalypse Chime is the one of the four that is not arguable, which
   * is why the test is written on it.
   */
  it("does not read a set name that ends in lands as the word", () => {
    const apocalypseChime = card({
      name: "Apocalypse Chime",
      manaCost: "{2}",
      cmc: 2,
      typeLine: "Artifact",
      oracleText:
        "{2}, {T}, Sacrifice this artifact: Destroy all nontoken permanents with a name " +
        "originally printed in the Homelands expansion. They can't be regenerated.",
      colors: null,
      colorIdentity: "",
    });

    const estimate = estimateBracket([apocalypseChime, islands(60)]);
    expect(estimate.massLandDenial).toEqual([]);
    expect(estimate.floor).toBe(2);
  });

  /**
   * **The two clauses have to be in the _same_ sentence**, which is why the whole text is never
   * tested at once. Bontu's Last Reckoning says `destroy all` about creatures and `lands` about
   * untapping, in two sentences that have nothing to do with each other; read as one string it
   * is mass land denial and reads as bracket 4.
   *
   * Measured against the live corpus on 2026-08-27: **nine** cards are kept out by the split
   * and let in by a whole-text reading — this one, Bolas's Citadel, Cold Snap, Mana Vortex,
   * Mistbind Clique, Rite of Ruin, Solar Tide, Urza's Sylex and Wrath of Leknif — and **none**
   * goes the other way, so the split costs no true positive.
   */
  it("does not join a destroy-all in one sentence to lands in another", () => {
    const bontusLastReckoning = card({
      name: "Bontu's Last Reckoning",
      manaCost: "{1}{B}{B}",
      cmc: 3,
      typeLine: "Sorcery",
      oracleText:
        "Destroy all creatures. Lands you control don't untap during your next untap step.",
      colors: "B",
      colorIdentity: "B",
    });

    const estimate = estimateBracket([bontusLastReckoning, islands(60)]);
    expect(estimate.massLandDenial).toEqual([]);
    expect(estimate.floor).toBe(2);
  });

  /** Sacrificing your own lands is a cost you pay, not denial aimed at the table — so the
   *  sacrifice branch asks who the sentence is addressed to. */
  it("leaves a card that pays with its own lands alone", () => {
    const lotusField = card({
      name: "Lotus Field",
      manaCost: null,
      cmc: 0,
      typeLine: "Land",
      oracleText:
        "Hexproof\nThis land enters tapped.\nWhen this land enters, sacrifice two lands.\n" +
        "{T}: Add three mana of any one color.",
      colors: null,
      colorIdentity: "",
    });

    expect(estimateBracket([lotusField]).massLandDenial).toEqual([]);
  });

  /** A sweeper that names lands only among the things it *spares* is a board wipe. */
  it("leaves a sweeper that spares lands alone", () => {
    const scourglass = card({
      name: "Scourglass",
      manaCost: "{3}{W}{W}",
      cmc: 5,
      typeLine: "Artifact",
      oracleText:
        "{T}, Sacrifice this artifact: Destroy all permanents except for artifacts and lands. " +
        "Activate only during your turn, before attackers are declared.",
      colors: "W",
      colorIdentity: "W",
    });

    expect(estimateBracket([scourglass]).massLandDenial).toEqual([]);
  });

  /** …and denial *with a remainder* still counts, because there the lands come first. */
  it("still reads a sacrifice that leaves a few lands behind", () => {
    const keldonFirebombers = card({
      name: "Keldon Firebombers",
      manaCost: "{3}{R}",
      cmc: 4,
      typeLine: "Creature — Human Rebel",
      oracleText:
        "When this creature enters, each player sacrifices all lands they control except for " +
        "three.",
      colors: "R",
      colorIdentity: "R",
    });

    expect(estimateBracket([keldonFirebombers]).massLandDenial).toEqual(["Keldon Firebombers"]);
  });

  /** "Sacrifice a land" is a cost one card pays, not denial aimed at the table. */
  it("leaves a card that sacrifices one of your own lands alone", () => {
    const zuranOrb = card({
      name: "Zuran Orb",
      manaCost: "{0}",
      cmc: 0,
      typeLine: "Artifact",
      oracleText: "Sacrifice a land: You gain 2 life.",
      colors: null,
      colorIdentity: "",
    });

    expect(estimateBracket([zuranOrb]).massLandDenial).toEqual([]);
  });

  /** A board wipe that spares lands is a board wipe. */
  it("leaves a creature sweeper alone", () => {
    const wrath = card({
      name: "Wrath of God",
      manaCost: "{2}{W}{W}",
      cmc: 4,
      typeLine: "Sorcery",
      oracleText: "Destroy all creatures. They can't be regenerated.",
      colors: "W",
      colorIdentity: "W",
    });

    expect(estimateBracket([wrath]).massLandDenial).toEqual([]);
  });
});

describe("extra turns", () => {
  it("finds them and lists them", () => {
    const estimate = estimateBracket([TIME_WARP, NEXUS_OF_FATE, islands(60)]);

    expect(estimate.extraTurns).toEqual(["Time Warp", "Nexus of Fate"]);
  });

  /**
   * Shutting extra turns off is not taking one. Three cards in the corpus say "that player
   * skips that turn instead" and none of them grants a turn to anybody — a deck built to stop
   * extra turns is the opposite of the deck this signal is looking for.
   */
  it("does not read a card that stops extra turns as one that takes them", () => {
    const stranglehold = card({
      name: "Stranglehold",
      manaCost: "{2}{R}{R}",
      cmc: 4,
      typeLine: "Enchantment",
      oracleText:
        "Your opponents can't search libraries.\nIf an opponent would begin an extra turn, " +
        "that player skips that turn instead.",
      colors: "R",
      colorIdentity: "R",
    });

    const estimate = estimateBracket([stranglehold, islands(60)]);
    expect(estimate.extraTurns).toEqual([]);
    expect(estimate.floor).toBe(2);
  });

  /**
   * …and a card that does **both** still counts, which is why the denial is tested one
   * sentence at a time. Ugin's Nexus stops the table's extra turns in its first sentence and
   * hands its controller one in its second; it is a Commander-legal extra-turn engine, and it
   * is the only card in the corpus the whole-text and per-sentence readings disagree about.
   */
  it("still reads a card that denies extra turns and then takes one", () => {
    const uginsNexus = card({
      name: "Ugin's Nexus",
      manaCost: "{5}",
      cmc: 5,
      typeLine: "Legendary Artifact",
      oracleText:
        "If a player would begin an extra turn, that player skips that turn instead.\n" +
        "If Ugin's Nexus would be put into a graveyard from the battlefield, instead exile it " +
        "and take an extra turn after this one.",
      colors: null,
      colorIdentity: "",
    });

    expect(estimateBracket([uginsNexus, islands(60)]).extraTurns).toEqual(["Ugin's Nexus"]);
  });
});

describe("combos", () => {
  /** Two cards is what the rules bar below bracket 4, "at any point in the game": the letter only
   *  says whether the combo does something. */
  it.each(["R", "S", "P", "O", "C"] as const)("reads a two-card combo tagged %s as 4", (tag) => {
    expect(estimateBracket([islands(60)], [combo({ bracketTag: tag })]).floor).toBe(4);
  });

  /** …and nothing bars a third card's worth of setup, except where Spellbook says the result is
   *  one bracket 3 does not allow however it is reached: infinite turns, or a lock on the table. */
  it("reads a three-card combo as 4 only where it is tagged R", () => {
    const three = (bracketTag: DeckCombo["bracketTag"]) =>
      estimateBracket([islands(60)], [combo({ bracketTag, cards: ["A", "B", "C"] })]).floor;

    expect(three("R")).toBe(4);
    for (const tag of ["S", "P", "O", "C"] as const) expect(three(tag)).toBe(2);
  });

  it("reads a combo that produces mass land denial as 5", () => {
    const lock = combo({
      bracketTag: "R",
      cards: ["Karn, the Great Creator", "Mycosynth Lattice"],
      produces: "Lock\nMass Land Denial",
    });

    expect(estimateBracket([islands(60)], [lock]).floor).toBe(5);
  });

  /** `E` is a loop that wins nothing by itself, so it bars a deck from nowhere. It is still shown,
   *  because the reader should see what their deck does. */
  it("raises nothing for a combo tagged E, and still reports it", () => {
    const loop = combo({ bracketTag: "E", cards: ["Squirrel Nest", "Earthcraft"] });
    const estimate = estimateBracket([islands(60)], [loop]);

    expect(estimate.floor).toBe(2);
    expect(estimate.reasons).toEqual([]);
    expect(estimate.combos).toEqual([loop]);
  });

  /** `B` is a **legality** finding, not a power one: `engine.ts` already reports the banned
   *  card from the banned list, and a bracket estimate must not re-report it as power level. */
  it("raises nothing for a combo tagged B, and still reports it", () => {
    const banned = combo({ bracketTag: "B", cards: ["Flash", "Protean Hulk"] });
    const estimate = estimateBracket([islands(60)], [banned]);

    expect(estimate.floor).toBe(2);
    expect(estimate.reasons).toEqual([]);
    expect(estimate.combos).toEqual([banned]);
  });

  /** A letter Spellbook adds later must raise nothing rather than reading as `undefined` and
   *  poisoning the arithmetic. */
  it("raises nothing for a tag it has never seen", () => {
    const future = combo({ bracketTag: "Z" as DeckCombo["bracketTag"] });

    expect(estimateBracket([islands(60)], [future]).floor).toBe(2);
  });

  /**
   * A combo that also needs "a creature with flying" is one this app cannot finish checking,
   * so it is shown and not counted. Counting it would raise a floor on a combo the deck may
   * not have; dropping it would hide a real interaction from the one person who can tell.
   */
  it("keeps a combo that needs a template out of the arithmetic and still shows it", () => {
    const templated = combo({
      bracketTag: "R",
      templateCount: 1,
      cards: ["Kiki-Jiki, Mirror Breaker"],
      produces: "Infinite creature tokens",
    });
    const estimate = estimateBracket([islands(60)], [templated]);

    expect(estimate.floor).toBe(2);
    expect(estimate.reasons).toEqual([]);
    expect(estimate.combos).toEqual([]);
    expect(estimate.possibleCombos).toEqual([templated]);
  });

  it("splits a mixed list down the middle", () => {
    const definite = combo({ bracketTag: "P", templateCount: 0 });
    const possible = combo({ bracketTag: "R", templateCount: 2 });
    const estimate = estimateBracket([islands(60)], [definite, possible]);

    expect(estimate.combos).toEqual([definite]);
    expect(estimate.possibleCombos).toEqual([possible]);
    expect(estimate.floor).toBe(4);
    expect(estimate.reasons.map((r) => r.combo)).toEqual([definite]);
  });

  /**
   * **No combos is a supported state, not an empty answer.** A database that has never fetched
   * Commander Spellbook's bulk file hands over nothing, and the estimate reads without
   * them rather than refusing.
   */
  it("reads a deck with the argument left off entirely", () => {
    const withArgument = estimateBracket([ARMAGEDDON, islands(60)], []);
    const without = estimateBracket([ARMAGEDDON, islands(60)]);

    expect(without).toEqual(withArgument);
    expect(without.floor).toBe(5);
    expect(without.combos).toEqual([]);
  });

  it("takes the highest of several combos", () => {
    const estimate = estimateBracket(
      [islands(60)],
      [
        combo({ bracketTag: "C" }),
        combo({ bracketTag: "R", produces: "Mass Land Denial" }),
        combo({ bracketTag: "O" }),
      ],
    );

    expect(estimate.floor).toBe(5);
  });

  it("lets a combo outrank the cards, and the cards outrank a combo", () => {
    const comboWins = estimateBracket(
      [gameChanger("Rhystic Study"), islands(60)],
      [combo({ bracketTag: "R" })],
    );
    const cardsWin = estimateBracket([ARMAGEDDON, islands(60)], [combo({ bracketTag: "C" })]);

    expect(comboWins.floor).toBe(4);
    expect(cardsWin.floor).toBe(5);
    expect(cardsWin.reasons.map((r) => r.code)).toEqual(["mass-land-denial"]);
  });
});

/**
 * The **card side's** reading of the rule the block above reads as a deck advisory.
 *
 * Two questions, never one statement: `estimateBracket` asks *how strong is this pile* and
 * answers a lower bound it may raise, and this asks *where does this one combo belong* and
 * answers the set a reader is shown. So a floor of N comes back as N through 5, and the two
 * kinds of `null` {@link comboFloor} answers — which the estimate treats alike, because neither
 * raises anything — have to be told apart here.
 */
describe("comboBrackets", () => {
  it.each([
    ["R", 2, "Win the game", [4, 5]],
    ["R", 4, "Infinite turns", [4, 5]],
    ["S", 2, "Infinite mana", [4, 5]],
    ["P", 2, "Infinite mana", [4, 5]],
    ["O", 2, "Infinite mana", [4, 5]],
    ["C", 2, "Infinite mana", [4, 5]],
    ["C", 1, "Infinite mana", [4, 5]],
    ["S", 3, "Infinite mana", [1, 2, 3, 4, 5]],
    ["P", 3, "Infinite mana", [1, 2, 3, 4, 5]],
    ["E", 2, "Infinite death triggers", [1, 2, 3, 4, 5]],
    ["R", 2, "Lock\nMass Land Denial", [5]],
    ["R", 3, "Mass Land Denial", [5]],
    ["B", 2, "Win the game", []],
    ["B", 2, "Mass Land Denial", []],
  ] as const)("answers %s with %i pieces, producing %j, with %j", (tag, pieces, does, brackets) => {
    expect(comboBrackets(tag, pieces, does)).toEqual(brackets);
  });

  /** The feature is a whole line of the feed's list, so a feature that merely mentions it is not
   *  it. */
  it("reads mass land denial as a line, not as a substring", () => {
    expect(comboFloor("E", 3, "Near-mass land denial\nMass Land Denial for you")).toBeNull();
  });

  /**
   * **`B` and `E` both have no floor and mean opposite things**: *Banned* is legal in no bracket,
   * and a loop that wins nothing is legal in all of them. The mutation this catches drops the `B`
   * arm, and the coalesce below it then hands a banned combo every bracket there is.
   */
  it("tells the two combos with no floor apart", () => {
    expect(comboFloor("B", 2, "Win the game")).toBeNull();
    expect(comboFloor("E", 2, "Win the game")).toBeNull();
    expect(comboBrackets("B", 2, "")).toEqual([]);
    expect(comboBrackets("E", 2, "")).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("reasons", () => {
  it("is empty on a deck that flags nothing", () => {
    expect(estimateBracket([GRIZZLY_BEARS, islands(60)]).reasons).toEqual([]);
  });

  it("names the rule, the bracket it forces and the cards it read", () => {
    const estimate = estimateBracket([
      gameChanger("Rhystic Study"),
      gameChanger("Cyclonic Rift"),
      islands(60),
    ]);

    expect(estimate.reasons).toEqual([
      {
        code: "game-changers",
        floor: 3,
        cards: ["Rhystic Study", "Cyclonic Rift"],
      },
    ]);
  });

  it("names the denial behind a mass-land-denial reason", () => {
    const estimate = estimateBracket([ARMAGEDDON, WILDFIRE, islands(60)]);

    expect(estimate.reasons).toEqual([
      { code: "mass-land-denial", floor: 5, cards: ["Armageddon", "Wildfire"] },
    ]);
  });

  it("carries the combo itself on a combo reason", () => {
    const ruthless = combo({
      bracketTag: "R",
      cards: ["Thassa's Oracle", "Demonic Consultation"],
      produces: "Win the game",
    });
    const estimate = estimateBracket([islands(60)], [ruthless]);

    expect(estimate.reasons).toEqual([
      {
        code: "combo",
        floor: 4,
        cards: ["Thassa's Oracle", "Demonic Consultation"],
        combo: ruthless,
      },
    ]);
  });

  /** **Only the rules that reached the floor.** A rule that fired lower is a signal the panel
   *  still lists by name and is not a reason for the number. */
  it("drops a rule that fired below the floor", () => {
    // Two Game Changers say 3; one Armageddon says 5 and is the only reason for the 5.
    const estimate = estimateBracket([
      gameChanger("Rhystic Study"),
      gameChanger("Cyclonic Rift"),
      ARMAGEDDON,
      islands(60),
    ]);

    expect(estimate.floor).toBe(5);
    expect(estimate.reasons.map((r) => r.code)).toEqual(["mass-land-denial"]);
    // …and the dropped signal is still visible where the panel reads it.
    expect(estimate.gameChangerNames).toEqual(["Rhystic Study", "Cyclonic Rift"]);
  });

  /** Everything that reached the floor, in the order the module reads its signals: the ones
   *  it always has first, the combos it may not have at all last. */
  it("lists every rule that reached the floor", () => {
    const estimate = estimateBracket(
      [
        gameChanger("Rhystic Study"),
        gameChanger("Cyclonic Rift"),
        gameChanger("The One Ring"),
        gameChanger("Ancient Tomb"),
        TIME_WARP,
        NEXUS_OF_FATE,
        islands(60),
      ],
      [combo({ bracketTag: "R" })],
    );

    expect(estimate.reasons.map((r) => r.code)).toEqual([
      "game-changers",
      "fast-mana",
      "extra-turns",
      "combo",
    ]);
    expect(estimate.reasons.every((r) => r.floor === 4)).toBe(true);
  });

  /** The names on a reason are a copy: a caller sorting or splicing one must not reach back
   *  into the estimate's own disclosure lists. */
  it("hands out its own array of names", () => {
    const estimate = estimateBracket([ARMAGEDDON, islands(60)]);

    estimate.reasons[0].cards.push("Ravages of War");

    expect(estimate.massLandDenial).toEqual(["Armageddon"]);
  });
});

describe("describeReason", () => {
  it("counts and names the Game Changers", () => {
    const estimate = estimateBracket([gameChanger("Rhystic Study"), islands(60)]);

    expect(describeReason(estimate.reasons[0])).toBe("1 Game Changer: Rhystic Study");
  });

  it("counts and names the fast mana", () => {
    const estimate = estimateBracket([gameChanger("Ancient Tomb"), gameChanger("Mox Diamond")]);

    expect(describeReason(estimate.reasons[0])).toBe(
      "2 fast-mana Game Changers: Ancient Tomb, Mox Diamond",
    );
  });

  it("pluralises and lists", () => {
    const estimate = estimateBracket([ARMAGEDDON, WILDFIRE, islands(60)]);

    expect(describeReason(estimate.reasons[0])).toBe("mass land denial: Armageddon, Wildfire");
  });

  it("counts the extra-turn cards", () => {
    const estimate = estimateBracket([TIME_WARP, NEXUS_OF_FATE, TEMPORAL_MANIPULATION]);

    expect(describeReason(estimate.reasons[0])).toBe(
      "3 extra-turn cards: Time Warp, Nexus of Fate, Temporal Manipulation",
    );
  });

  /** A combo names **all** its cards rather than the first three: a combo is the set. */
  it("joins a combo's cards with plus signs", () => {
    const estimate = estimateBracket(
      [islands(60)],
      [
        combo({
          bracketTag: "R",
          cards: ["Thassa's Oracle", "Demonic Consultation", "Lotus Petal", "Brainstorm"],
        }),
      ],
    );

    expect(describeReason(estimate.reasons[0])).toBe(
      "the combo Thassa's Oracle + Demonic Consultation + Lotus Petal + Brainstorm",
    );
  });

  /** A sentence nobody finishes reading says nothing, so past three it counts instead. */
  it("stops listing card names after three", () => {
    const estimate = estimateBracket([
      gameChanger("Rhystic Study"),
      gameChanger("Cyclonic Rift"),
      gameChanger("The One Ring"),
      gameChanger("Ancient Tomb"),
      gameChanger("Demonic Tutor"),
    ]);

    expect(describeReason(estimate.reasons[0])).toBe(
      "5 Game Changers: Rhystic Study, Cyclonic Rift, The One Ring and 2 more",
    );
  });
});

describe("bracketWarning", () => {
  const armageddonDeck = () => estimateBracket([ARMAGEDDON, GRIZZLY_BEARS, islands(60)]);

  /** `0` is `AUTO_BRACKET`: a deck that has not been told what it is cannot be told it is
   *  wrong. */
  it("says nothing on Auto", () => {
    expect(bracketWarning(0, armageddonDeck())).toBeNull();
  });

  it("says nothing when the set bracket is exactly the floor", () => {
    expect(bracketWarning(5, armageddonDeck())).toBeNull();
  });

  /** A deck set above its floor is an ordinary thing — a bracket is a ceiling the table agreed
   *  on, and playing under it is not a mistake. */
  it("says nothing when the set bracket is above the floor", () => {
    expect(bracketWarning(4, estimateBracket([gameChanger("Rhystic Study")]))).toBeNull();
  });

  /**
   * **The empty-`reasons` guard, which is the whole of what keeps bracket 1 settable.** This deck's
   * floor is `2` and the reader has set `1`, so the first two guards let it through; what stops the
   * sentence is that no rule fired, and there is therefore nothing to tell them. One extra-turn
   * card is inside bracket 1's limits as it is inside bracket 2's.
   */
  it("says nothing to a deck set to bracket 1 that breaks none of its limits", () => {
    expect(bracketWarning(1, estimateBracket([GRIZZLY_BEARS, islands(60)]))).toBeNull();
    expect(bracketWarning(1, estimateBracket([TIME_WARP, islands(60)]))).toBeNull();
  });

  it("names both numbers and the reason when the set bracket is below the floor", () => {
    const message = bracketWarning(2, armageddonDeck());

    expect(message).toBe(
      "Set to bracket 2, but the cards suggest bracket 5+ " +
        "(mass land denial: Armageddon). Mention it to your playgroup.",
    );
  });

  it("fires on every rung below the floor", () => {
    const estimate = estimateBracket([gameChanger("Rhystic Study"), islands(60)]);

    expect(bracketWarning(1, estimate)).toContain("bracket 3+");
    expect(bracketWarning(2, estimate)).toContain("bracket 3+");
    expect(bracketWarning(3, estimate)).toBeNull();
  });

  it("names a combo when a combo is what set the floor", () => {
    const estimate = estimateBracket(
      [islands(60)],
      [combo({ bracketTag: "R", cards: ["Thassa's Oracle", "Demonic Consultation"] })],
    );

    expect(bracketWarning(2, estimate)).toContain(
      "the combo Thassa's Oracle + Demonic Consultation",
    );
  });

  /**
   * **Advisory in the words, not only in the code.** The floor is two oracle-text greps and a
   * third party's classification, and the reader is the one who knows whether their playgroup
   * cares — so the sentence must never read like a rule the deck has failed.
   */
  it("keeps the voice advisory", () => {
    const message = bracketWarning(2, armageddonDeck()) ?? "";

    expect(message).not.toMatch(/illegal|invalid|error|must not|not allowed|violat/i);
    expect(message).toContain("Mention it to your playgroup");
  });
});

/**
 * The deck **gallery** asks this same question about every tile on the wall, and it cannot hand
 * over a `DeckCard`: `deck_bracket_reads` sends six fields per card so that one read can answer
 * for every deck at once, where `deck_get` sends forty and answers for one. `BracketCardFacts` is
 * that shape, and these tests are the fence on the claim `types.ts` makes about it — **that the
 * six are the whole of what the estimator reads**. A sixth field creeping into a rule shows up
 * here as a bare row and a whole row disagreeing about one deck.
 */
describe("estimating from the gallery's six-field row", () => {
  /** Exactly the {@link BracketCardFacts} projection of a whole row, which is what Rust sends. */
  function narrow(cards: readonly CardFacts[]): BracketCardFacts[] {
    return cards.map((c) => ({
      categoryActive: c.categoryActive,
      name: c.name,
      gameChanger: c.gameChanger,
      gameChangerCategory: c.gameChangerCategory,
      oracleText: c.oracleText,
      faces: c.faces,
    }));
  }

  /**
   * Every text-and-column signal at once — fast mana, mass land denial and an extra turn — so the two readings have to agree about every list on the estimate and not merely
   * about the digit at the top of it.
   */
  const DECK = [ARMAGEDDON, gameChanger("Ancient Tomb"), TIME_WARP, GRIZZLY_BEARS, islands(60)];

  it("reads the same estimate as the equivalent whole DeckCard", () => {
    expect(estimateBracket(narrow(DECK))).toEqual(estimateBracket(DECK));
    expect(estimateBracket(narrow(DECK)).floor).toBe(5);
    expect(estimateBracket(narrow(DECK)).fastManaNames).toEqual(["Ancient Tomb"]);
  });

  it("takes the combos the same way", () => {
    const combos = [combo({ bracketTag: "R", cards: ["Thassa's Oracle", "Demonic Consultation"] })];

    expect(estimateBracket(narrow([GRIZZLY_BEARS, islands(60)]), combos)).toEqual(
      estimateBracket([GRIZZLY_BEARS, islands(60)], combos),
    );
  });

  /** `categoryActive` is one of the six because the estimator's filter is the first thing it
   *  does, and a row that omitted it would be a different type rather than a smaller one. */
  it("still drops a switched-off pile", () => {
    const switchedOff = narrow([{ ...ARMAGEDDON, categoryActive: false }, GRIZZLY_BEARS]);

    expect(estimateBracket(switchedOff).massLandDenial).toEqual([]);
    expect(estimateBracket(switchedOff).floor).toBe(2);
  });

  /** `faces` is the only one of the six that is JSON: a double-faced card's back
   *  is where half of these greps' evidence lives, and a row without it would silently read a
   *  transform as a vanilla front face. */
  it("still reads the back face out of faces", () => {
    const transform: BracketCardFacts = {
      categoryActive: true,
      name: "Front // Back",
      gameChanger: false,
      gameChangerCategory: null,
      oracleText: "Draw a card.",
      faces: JSON.stringify([
        { oracle_text: "Draw a card." },
        { oracle_text: "Take an extra turn after this one." },
      ]),
    };

    expect(estimateBracket([transform]).extraTurns).toEqual(["Front // Back"]);
  });

  /** A bare object literal satisfies the parameter — the whole point of the narrowing, and what
   *  keeps the gallery from having to invent an `id`, a `quantity` and thirty-four other fields
   *  it was never sent. */
  it("accepts an object that has the six fields and nothing else", () => {
    const row: BracketCardFacts = {
      categoryActive: true,
      name: "Sol Ring",
      gameChanger: null,
      gameChangerCategory: null,
      oracleText: null,
      faces: null,
    };

    expect(estimateBracket([row]).floor).toBe(2);
    expect(estimateBracket([row]).reasons).toEqual([]);
  });
});
