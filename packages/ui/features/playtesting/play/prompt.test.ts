import { describe, expect, it } from "vitest";
import type { PlaytestCause, PlaytestOption, PlaytestPrompt } from "@/lib/ipc";
import { gameCard } from "../table/fixtures";
import {
  cardOfRef,
  distinctOptions,
  optionCards,
  optionDetail,
  optionLabel,
  pickableCards,
  promptHelp,
  promptSource,
  promptTitle,
  words,
} from "./prompt";

function option(over: Partial<PlaytestOption>): PlaytestOption {
  return {
    index: 0,
    kind: "ChooseTarget",
    cards: [],
    players: [],
    number: null,
    yes: null,
    label: null,
    cost: null,
    ...over,
  };
}

describe("promptTitle", () => {
  it("says the common questions in plain words", () => {
    expect(promptTitle("TargetSelection")).toBe("Choose a target");
    expect(promptTitle("TriggerTargetSelection")).toBe("Choose a target");
    expect(promptTitle("CastChoice")).toBe("How do you cast it?");
    expect(promptTitle("ChooseXValue")).toBe("Choose X");
  });

  it("splits any other kind into words", () => {
    expect(promptTitle("ChooseRingBearer")).toBe("Choose ring bearer");
    expect(words("XValueChoice")).toBe("X value choice");
  });
});

describe("optionLabel", () => {
  it("says the mana a source makes, and which ability when it says none (issue #1326)", () => {
    const prompt = { kind: "ManaChoice" };
    expect(promptTitle("ManaChoice")).toBe("Which mana?");
    expect(optionLabel(option({ kind: "TapLandForMana", label: "Green" }), prompt)).toEqual({
      text: "Add green mana",
      hint: null,
    });
    expect(optionLabel(option({ kind: "ActivateAbility", number: 1 }), prompt).text).toBe(
      "Ability 2",
    );
  });

  it("asks before a sacrificial source pays, and says a payment window's pay (issue #1743)", () => {
    expect(promptTitle("ManaSourceSelection")).toBe("Sacrifice it for mana?");
    expect(promptTitle("ManaPayment")).toBe("Pay the mana");
    expect(promptHelp("ManaPayment")).toBe("Tap sources on the table, or pay");
    const asked = { kind: "ManaSourceSelection" };
    const petal = { id: 9, name: "Lotus Petal", cardId: null, face: 0, text: null, cause: null };
    expect(
      optionLabel(option({ kind: "ActivateManaSource", label: "Green", cards: [petal] }), asked),
    ).toEqual({ text: "Add green mana", hint: "Lotus Petal" });
    expect(optionLabel(option({ kind: "BackToManaPayment" }), asked).text).toBe("Pay another way");
    expect(optionLabel(option({ kind: "PassPriority" }), { kind: "ManaPayment" }).text).toBe("Pay");
    expect(
      pickableCards({
        kind: "ManaSourceSelection",
        options: [option({ kind: "ActivateManaSource", label: "Green", cards: [petal] })],
      } as PlaytestPrompt).get(9),
    ).toBe(0);
  });

  it("says the color a mana-color answer makes, never the shape of the choice (issue #1363)", () => {
    const prompt = { kind: "ChooseManaColor" };
    const color = (label: string) => option({ kind: "ChooseManaColor", label });
    expect(optionLabel(color("Black"), prompt)).toEqual({ text: "Add black mana", hint: null });
    expect(optionLabel(color("White"), prompt).text).toBe("Add white mana");
    expect(optionLabel(color("White Blue"), prompt).text).toBe("Add white and blue mana");
    expect(optionLabel(color("Red White Red"), prompt).text).toBe("Add 2 red and white mana");
  });

  const target = { kind: "TargetSelection" };

  it("names a target by its card or its player", () => {
    const card = { id: 1, name: "Ragavan", cardId: null, face: 0, text: null, cause: null };
    expect(optionLabel(option({ cards: [card] }), target).text).toBe("Ragavan");
    expect(optionLabel(option({ players: ["opponent"] }), target).text).toBe("Opponent");
    expect(optionLabel(option({ players: ["you"] }), target).text).toBe("You");
    // At a four-player table, which opponent.
    expect(optionLabel(option({ players: ["opponent2"] }), target, 3).text).toBe("Opponent 2");
  });

  it("calls a target answer with nothing in it the end of choosing", () => {
    expect(optionLabel(option({}), target).text).toBe("No more targets");
  });

  it("names a spell's new target, and keeping its targets (issue #1520)", () => {
    const retarget = { kind: "RetargetChoice" };
    const answer = (over: Partial<PlaytestOption>) => option({ kind: "RetargetSpell", ...over });
    const card = { id: 7, name: "Grizzly Bears", cardId: null, face: 0, text: null, cause: null };
    expect(promptTitle("RetargetChoice")).toBe("Choose a new target");
    expect(optionLabel(answer({ cards: [card] }), retarget).text).toBe("Grizzly Bears");
    expect(optionLabel(answer({ players: ["opponent3"] }), retarget, 3).text).toBe("Opponent 3");
    expect(optionLabel(answer({}), retarget).text).toBe("Keep the targets");
    // The board takes a click on a card a new target names.
    const prompt = {
      kind: "RetargetChoice",
      source: "Beast Within",
      sourceText: null,
      cause: null,
      options: [answer({ index: 0 }), answer({ index: 1, cards: [card] })],
      cancellable: false,
      pick: null,
      keyword: null,
      damage: null,
      shown: [],
      distribute: null,
      nameEntry: false,
      counters: null,
      triggers: null,
      results: null,
    };
    expect(pickableCards(prompt)).toEqual(new Map([[7, 1]]));
  });

  it("says yes and no, X and modes", () => {
    const may = { kind: "OptionalEffectChoice" };
    expect(optionLabel(option({ kind: "DecideOptionalEffect", yes: true }), may).text).toBe("Yes");
    expect(optionLabel(option({ kind: "DecideOptionalEffect", yes: false }), may).text).toBe("No");
    expect(optionLabel(option({ kind: "ChooseX", number: 3 }), { kind: "ChooseXValue" }).text).toBe(
      "X = 3",
    );
    expect(
      optionLabel(option({ kind: "ChooseMode", number: 0 }), { kind: "ModeChoice" }).text,
    ).toBe("Mode 1");
  });

  it("prefers a named choice's own word", () => {
    expect(
      optionLabel(option({ kind: "ChooseColor", label: "Red", number: 2 }), { kind: "NamedChoice" })
        .text,
    ).toBe("Red");
  });

  it("says how a cast differs beside its words", () => {
    const label = optionLabel(
      option({
        kind: "CastAdventure",
        label: "Stomp",
        cost: null,
        cards: [{ id: 1, name: "B", cardId: null, face: 0, text: null, cause: null }],
      }),
      { kind: "CastChoice" },
    );
    expect(label).toEqual({ text: "Stomp", hint: "Cast adventure" });
  });
});

describe("answers told apart by their kind", () => {
  const card = (name: string, text: string | null = null) => ({
    id: name.length,
    name,
    cardId: null,
    face: 0,
    text,
    cause: null,
  });
  const text = (over: Partial<PlaytestOption>, kind = "Answer", keyword: string | null = null) =>
    optionLabel(option(over), { kind, keyword }).text;

  it("says a yes or a no by what it does", () => {
    expect(text({ kind: "ChooseExert", yes: true }, "ExertChoice")).toBe("Exert");
    expect(text({ kind: "ChooseExert", yes: false }, "ExertChoice")).toBe("Don’t exert");
    expect(text({ kind: "ChooseUntap", yes: true })).toBe("Untap");
    expect(text({ kind: "ChooseUntap", yes: false })).toBe("Leave tapped");
    expect(text({ kind: "ChooseAdventureFace", yes: true })).toBe("Cast the creature");
    expect(text({ kind: "ChooseAdventureFace", yes: false })).toBe("Cast the adventure");
    expect(text({ kind: "ChoosePlayDraw", yes: false })).toBe("Draw first");
    expect(text({ kind: "ChooseTopOrBottom", yes: true })).toBe("On top");
    expect(text({ kind: "PayUnlessCost", yes: false })).toBe("Don’t pay");
    // A plain may stays a yes or a no.
    expect(text({ kind: "DecideOptionalEffect", yes: true })).toBe("Yes");
  });

  it("reveals a companion by its name, or none", () => {
    const reveal = { kind: "DeclareCompanion" };
    expect(text({ ...reveal, label: "Lurrus of the Dream-Den" }, "CompanionReveal")).toBe(
      "Reveal Lurrus of the Dream-Den",
    );
    expect(text({ ...reveal, label: "Decline" }, "CompanionReveal")).toBe(
      "Don’t reveal a companion",
    );
  });

  it("pays an optional cost by its keyword, or declines it", () => {
    const cost = { kind: "DecideOptionalCost" };
    expect(text({ ...cost, yes: true }, "OptionalCostChoice", "Kicker")).toBe("Pay kicker");
    expect(text({ ...cost, yes: true }, "OptionalCostChoice")).toBe("Pay");
    expect(text({ ...cost, yes: false }, "OptionalCostChoice", "Kicker")).toBe("Don’t pay");
    // A choice between costs keeps the cost's own words.
    expect(text({ ...cost, number: 1, label: "Discard a card" }, "OptionalCostChoice")).toBe(
      "Discard a card",
    );
  });

  it("names a modal face, a cast's variant and modes by their words, never their number", () => {
    expect(text({ kind: "ChooseModalFace", yes: true, label: "Clearwater Pathway" })).toBe(
      "Clearwater Pathway",
    );
    expect(text({ kind: "ChooseModalFace", yes: false, label: "Murkwater Pathway" })).toBe(
      "Murkwater Pathway",
    );
    expect(
      text({ kind: "ChooseCastingVariant", number: 1, label: "Warp" }, "CastingVariantChoice"),
    ).toBe("Warp");
    expect(
      text(
        { kind: "SelectModes", number: 0, label: "Counter target spell + Draw a card" },
        "ModeChoice",
      ),
    ).toBe("Counter target spell + Draw a card");
    expect(text({ kind: "SelectModes", number: 1 }, "ModeChoice")).toBe("Mode 2");
  });

  it("says a pile with its count, its cards beside", () => {
    const pile = option({
      kind: "ChoosePile",
      label: "A",
      cost: null,
      cards: [card("Opt"), card("Island")],
    });
    expect(optionLabel(pile, { kind: "SeparatePilesChoice" })).toEqual({
      text: "Pile A (2 cards)",
      hint: "Opt, Island",
    });
    expect(text({ kind: "ChoosePile", label: "B", cards: [card("Forest")] })).toBe(
      "Pile B (1 card)",
    );
    expect(promptTitle("SeparatePilesChoice")).toBe("Choose a pile");
  });

  it("says a Room's door and what is done to it, and a dungeon by its printed name", () => {
    expect(text({ kind: "UnlockRoomDoor", label: "Left" })).toBe("Unlock the left door");
    expect(text({ kind: "ChooseRoomDoor", label: "Right Lock" })).toBe("Lock the right door");
    expect(text({ kind: "ChooseRoomDoor", label: "Unlock Left" })).toBe("Unlock the left door");
    expect(text({ kind: "ChooseDungeon", label: "TombOfAnnihilation" })).toBe(
      "Tomb of Annihilation",
    );
    expect(text({ kind: "ChooseDungeon", label: "NewDungeon" })).toBe("New Dungeon");
  });

  it("names a player an answer chooses", () => {
    expect(text({ kind: "ChooseClashOpponent", players: ["opponent"] })).toBe("Opponent");
    expect(
      optionLabel(option({ kind: "ChooseGiftRecipient", players: ["opponent3"] }), { kind: "X" }, 3)
        .text,
    ).toBe("Opponent 3");
  });

  it("says a permanent's ability by its own words, its card beside", () => {
    const relic = card("Relic of Progenitus", "Exile target player's graveyard.");
    const ability = option({ kind: "ActivateAbility", number: 0, cards: [relic] });
    expect(optionLabel(ability, { kind: "Priority" })).toEqual({
      text: "Exile target player's graveyard.",
      hint: "Relic of Progenitus",
    });
    expect(optionLabel(ability, { kind: "AbilityChoice" })).toEqual({
      text: "Exile target player's graveyard.",
      hint: "Activate ability",
    });
  });
});

describe("an order of triggers", () => {
  const order = { kind: "OrderTriggers" };
  const ability = (id: number, name: string, text: string) => ({
    id,
    name,
    cardId: null,
    face: 0,
    text,
    cause: null,
  });
  const carmen = ability(1, "Carmen", "Whenever Carmen attacks, gain 1 life.");
  const clavileno = ability(2, "Clavileño", "Whenever Clavileño attacks, make a Vampire.");

  it("is said first-to-resolve first: the first placed resolves last", () => {
    const answer = option({ kind: "OrderTriggers", cards: [carmen, clavileno] });
    expect(optionCards(answer, order).map((c) => c.name)).toEqual(["Clavileño", "Carmen"]);
    expect(optionLabel(answer, order)).toEqual({
      text: "Clavileño resolves first",
      hint: "then Carmen",
    });
    expect(optionDetail(answer, order)).toBe(
      "1. Clavileño: Whenever Clavileño attacks, make a Vampire.\n" +
        "2. Carmen: Whenever Carmen attacks, gain 1 life.",
    );
  });

  it("names one card's two different triggers by their words", () => {
    const a = ability(1, "Vito", "Gain 1 life.");
    const b = ability(1, "Vito", "Draw a card.");
    expect(optionLabel(option({ kind: "OrderTriggers", cards: [a, b] }), order)).toEqual({
      text: "Draw a card. resolves first",
      hint: "then Gain 1 life.",
    });
  });

  it("chains three or more", () => {
    const third = ability(3, "Bloodghast", "Return it.");
    expect(
      optionLabel(option({ kind: "OrderTriggers", cards: [carmen, clavileno, third] }), order).hint,
    ).toBe("then Clavileño, then Carmen");
  });
});

/** Issue #1076: two triggers that read alike are told apart, or offered once. */
describe("triggers of one ability", () => {
  const order = { kind: "OrderTriggers" };
  const entered = (id: number, name: string): PlaytestCause => ({
    event: "ZoneChanged",
    id,
    name,
    player: "you",
  });
  const soulWarden = "Whenever another creature enters, you gain 1 life.";
  const warden = (id: number, cause: PlaytestCause | null) => ({
    id,
    name: "Soul Warden",
    cardId: null,
    face: 0,
    text: soulWarden,
    cause,
  });

  it("are named by what set each off", () => {
    const bears = warden(1, entered(7, "Grizzly Bears"));
    const elf = warden(1, entered(8, "Llanowar Elves"));
    const answer = option({ kind: "OrderTriggers", cards: [bears, elf] });
    expect(optionLabel(answer, order)).toEqual({
      text: "Soul Warden for Llanowar Elves resolves first",
      hint: "then Soul Warden for Grizzly Bears",
    });
    expect(optionDetail(answer, order)).toBe(
      `1. Soul Warden: ${soulWarden} (for Llanowar Elves)\n` +
        `2. Soul Warden: ${soulWarden} (for Grizzly Bears)`,
    );
  });

  it("name a player when the event names no card the reader can see", () => {
    const hidden: PlaytestCause = { event: "CardDrawn", id: null, name: null, player: "opponent2" };
    const mine = warden(1, entered(7, "Grizzly Bears"));
    const label = optionLabel(
      option({ kind: "OrderTriggers", cards: [warden(1, hidden), mine] }),
      order,
      3,
    );
    expect(label.text).toBe("Soul Warden for Grizzly Bears resolves first");
    expect(label.hint).toBe("then Soul Warden for Opponent 2");
  });

  it("alike in name, words and cause are one order, offered once", () => {
    // Two Soul Wardens seeing one creature enter: either order is the same action.
    const a = warden(1, entered(7, "Grizzly Bears"));
    const b = warden(2, entered(7, "Grizzly Bears"));
    const options = [
      option({ index: 0, kind: "OrderTriggers", cards: [a, b] }),
      option({ index: 1, kind: "OrderTriggers", cards: [b, a] }),
    ];
    const kept = distinctOptions({ kind: "OrderTriggers", options });
    expect(kept.map((o) => o.index)).toEqual([0]);
    expect(optionLabel(kept[0], order)).toEqual({
      text: "Soul Warden resolves first",
      hint: "then Soul Warden",
    });
  });

  it("that differ keep every order, and other questions keep every answer", () => {
    const a = warden(1, entered(7, "Grizzly Bears"));
    const b = warden(2, entered(8, "Llanowar Elves"));
    const orders = [
      option({ index: 0, kind: "OrderTriggers", cards: [a, b] }),
      option({ index: 1, kind: "OrderTriggers", cards: [b, a] }),
    ];
    expect(distinctOptions({ kind: "OrderTriggers", options: orders })).toHaveLength(2);
    const alike = [option({ index: 0 }), option({ index: 1 })];
    expect(distinctOptions({ kind: "TargetSelection", options: alike })).toHaveLength(2);
  });

  it("asking for targets one after the other say whose target", () => {
    const prompt = {
      source: "Soul Warden",
      sourceText: soulWarden,
      cause: entered(7, "Grizzly Bears"),
    };
    expect(promptSource(prompt)).toEqual({
      text: "Soul Warden for Grizzly Bears",
      detail: `Soul Warden: ${soulWarden} (for Grizzly Bears)`,
    });
    expect(promptSource({ source: "Opt", sourceText: null, cause: null })).toEqual({
      text: "Opt",
      detail: null,
    });
    expect(promptSource({ source: null, sourceText: null, cause: null })).toBeNull();
  });
});

describe("a replacement effect", () => {
  it("is named by its card, with its words beside", () => {
    const effect = {
      id: 4,
      name: "Doubling Season",
      cardId: null,
      face: 0,
      text: "Twice that many.",
      cause: null,
    };
    expect(
      optionLabel(option({ kind: "ChooseReplacement", cards: [effect] }), {
        kind: "ReplacementChoice",
      }),
    ).toEqual({ text: "Doubling Season", hint: "Twice that many." });
  });
});

describe("pickableCards", () => {
  it("makes each one-card answer its card, the first answer keeping a card twice named", () => {
    const a = { id: 1, name: "A", cardId: null, face: 0, text: null, cause: null };
    const b = { id: 2, name: "B", cardId: null, face: 0, text: null, cause: null };
    const picks = pickableCards({
      kind: "TargetSelection",
      source: null,
      sourceText: null,
      cause: null,
      cancellable: false,
      pick: null,
      keyword: null,
      damage: null,
      shown: [],
      distribute: null,
      nameEntry: false,
      counters: null,
      triggers: null,
      results: null,
      options: [
        option({ index: 0, cards: [a] }),
        option({ index: 1, cards: [a, b] }),
        option({ index: 2, cards: [b] }),
        option({ index: 3, cards: [a] }),
      ],
    });
    expect([...picks]).toEqual([
      [1, 0],
      [2, 2],
    ]);
  });

  it("leaves a card standing for one of its abilities to the panel", () => {
    const effect = {
      id: 1,
      name: "A",
      cardId: null,
      face: 0,
      text: "Twice that many.",
      cause: null,
    };
    const picks = pickableCards({
      kind: "ReplacementChoice",
      source: null,
      sourceText: null,
      cause: null,
      cancellable: false,
      pick: null,
      keyword: null,
      damage: null,
      shown: [],
      distribute: null,
      nameEntry: false,
      counters: null,
      triggers: null,
      results: null,
      options: [option({ index: 0, kind: "ChooseReplacement", cards: [effect] })],
    });
    expect(picks.size).toBe(0);
  });
});

describe("cardOfRef", () => {
  it("draws a card that is not on the table by the side its ref shows (issue #1804)", () => {
    const ref = { id: 9001, name: "Sword of the Realms", cardId: "print-halvar", face: 1 };
    expect(cardOfRef(ref, [])).toMatchObject({ cardId: "print-halvar", face: 1 });
    const front = gameCard("Halvar, God of Battle", { id: ref.id, cardId: "print-halvar" });
    expect(cardOfRef(ref, [front])).toBe(front);
  });
});

describe("an alternative cost", () => {
  const cast = (label: string) => option({ kind: "ChooseAlternativeCast", label });

  it("is asked as which cost, its answers the keyword's cost and the printed one", () => {
    expect(promptTitle("AlternativeCastChoice")).toBe("Which cost do you pay?");
    const question = { kind: "AlternativeCastChoice", keyword: "Overload" };
    expect(optionLabel(cast("Alternative"), question)).toEqual({ text: "Overload", hint: null });
    expect(optionLabel(cast("Normal"), question)).toEqual({ text: "Mana cost", hint: null });
  });

  it("says alternative cost when the engine names no keyword", () => {
    const question = { kind: "AlternativeCastChoice", keyword: null };
    expect(optionLabel(cast("Alternative"), question).text).toBe("Alternative cost");
  });
});
