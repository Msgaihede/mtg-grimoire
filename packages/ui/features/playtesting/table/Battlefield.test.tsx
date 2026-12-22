import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GameCard, PlaytestEmblem } from "@/lib/ipc";
import { ContextMenuProvider } from "@/components/menu/ContextMenuProvider";
import { LAYER } from "@/lib/layers";
import { Battlefield, tableCardWidth, type TablePick } from "./Battlefield";

let next = 1;
function card(name: string, over: Partial<GameCard> = {}): GameCard {
  return {
    id: next++,
    cardId: `p-${name}`,
    face: 0,
    name,
    typeLine: "",
    lane: "land",
    manaValue: 0,
    isLand: true,
    isToken: false,
    isCommander: false,
    tapped: false,
    counters: [],
    effects: [],
    power: null,
    toughness: null,
    basePower: null,
    baseToughness: null,
    tax: 0,
    attachedTo: null,
    foretold: false,
    faceDown: false,
    damage: 0,
    sick: false,
    phasedOut: false,
    classLevel: null,
    chosen: [],
    marks: [],
    canForetell: false,
    canActivate: false,
    castable: false,
    canTapForMana: false,
    gaps: [],
    ...over,
  };
}

function creature(name: string, over: Partial<GameCard> = {}): GameCard {
  return card(name, {
    lane: "creature",
    isLand: false,
    power: 2,
    toughness: 2,
    basePower: 2,
    baseToughness: 2,
    ...over,
  });
}

function setup(
  cards: GameCard[],
  {
    sandbox = true,
    readOnly = false,
    onActivate,
    emblems,
    flipped = false,
    pick,
    carry,
  }: {
    sandbox?: boolean;
    readOnly?: boolean;
    onActivate?: (id: number) => void;
    emblems?: PlaytestEmblem[];
    flipped?: boolean;
    pick?: TablePick;
    carry?: (card: GameCard) => boolean;
  } = {},
) {
  const onAct = vi.fn();
  const onPoint = vi.fn();
  const onPointEmblem = vi.fn();
  const onUnpoint = vi.fn();
  render(
    <ContextMenuProvider>
      <Battlefield
        cards={cards}
        sandbox={sandbox}
        readOnly={readOnly}
        onActivate={onActivate}
        onAct={onAct}
        onDrop={vi.fn()}
        onPoint={onPoint}
        onUnpoint={onUnpoint}
        emblems={emblems}
        onPointEmblem={onPointEmblem}
        flipped={flipped}
        pick={pick}
        carry={carry}
      />
    </ContextMenuProvider>,
  );
  return { onAct, onPoint, onPointEmblem, onUnpoint };
}

function emblem(over: Partial<PlaytestEmblem> = {}): PlaytestEmblem {
  return {
    id: next++,
    source: "Sorin, Lord of Innistrad",
    cardId: null,
    text: ["Creatures you control get +1/+0."],
    ...over,
  };
}

const menuRows = () => screen.queryAllByRole("menuitem").map((r) => r.textContent);

describe("Battlefield", () => {
  it("piles two Forests that look the same into one card marked ×2", () => {
    setup([card("Forest"), card("Forest")]);
    expect(screen.getByRole("button", { name: "2 Forests" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText("×2")).toBeInTheDocument();
  });

  it("draws a pile as its cards stacked, five at most, with the count on the chip", () => {
    setup(Array.from({ length: 8 }, () => card("Forest")));
    const pile = document.querySelector("[data-land]");
    // The top card is the button; the four under it are drawn and hidden from a screen reader.
    expect(pile?.querySelectorAll(':scope > div[aria-hidden="true"]')).toHaveLength(4);
    expect(screen.getByText("×8")).toBeInTheDocument();
  });

  it("draws every card of a pile shorter than five", () => {
    setup([card("Island"), card("Island"), card("Island")]);
    const pile = document.querySelector("[data-land]");
    expect(pile?.querySelectorAll(':scope > div[aria-hidden="true"]')).toHaveLength(2);
  });

  it("keeps a tapped Forest apart from an untapped one, and says which is tapped", () => {
    setup([card("Forest"), card("Forest", { tapped: true })]);
    expect(screen.getByRole("button", { name: "Forest" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forest, tapped" })).toBeInTheDocument();
    expect(screen.queryByText(/^×/)).not.toBeInTheDocument();
  });

  it("does not pluralise a name that already ends in s", () => {
    setup([card("Plains", { tapped: true }), card("Plains", { tapped: true })]);
    expect(screen.getByRole("button", { name: "2 Plains, tapped" })).toBeInTheDocument();
  });

  it("taps the top card of a pile on a click", () => {
    const a = card("Forest");
    const b = card("Forest");
    const { onAct } = setup([a, b]);
    fireEvent.click(screen.getByRole("button", { name: "2 Forests" }));
    expect(onAct).toHaveBeenCalledWith({ type: "tap", ids: [a.id], tapped: true });
  });

  it("taps the whole pile on a Shift-click, and untaps a tapped one", () => {
    const a = card("Plains", { tapped: true });
    const b = card("Plains", { tapped: true });
    const { onAct } = setup([a, b]);
    fireEvent.click(screen.getByRole("button", { name: "2 Plains, tapped" }), { shiftKey: true });
    expect(onAct).toHaveBeenCalledWith({ type: "tap", ids: [a.id, b.id], tapped: false });
  });

  it("badges a +1/+1 counter the way the card reads, and any other kind by name", () => {
    setup([
      creature("Tataru Taru", { counters: [{ kind: "+1/+1", count: 2 }] }),
      card("Karn", { lane: "other", isLand: false, counters: [{ kind: "loyalty", count: 3 }] }),
    ]);
    expect(screen.getByText("+2/+2")).toBeInTheDocument();
    expect(screen.getByText("3 loyalty")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tataru Taru, +2/+2" })).toBeInTheDocument();
  });

  it("chips each effect on a card with its source, and names them in full (issue #1327)", () => {
    setup([
      creature("Vampire Cleric", {
        effects: [
          {
            kind: "type",
            source: "Clavileño",
            gained: ["Demon"],
            lost: [],
            losesAbilities: false,
            abilities: [],
            power: null,
            toughness: null,
          },
          {
            kind: "ability",
            source: "Clavileño",
            gained: [],
            lost: [],
            losesAbilities: false,
            abilities: ["When ~ dies, draw a card."],
            power: null,
            toughness: null,
          },
        ],
      }),
    ]);
    expect(screen.getByText("+Demon · Clavileño")).toBeInTheDocument();
    expect(screen.getByText("+Dies trigger · Clavileño")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name:
          "Vampire Cleric, +Demon from Clavileño; " +
          "+Dies trigger from Clavileño: “When Vampire Cleric dies, draw a card.”",
      }),
    ).toBeInTheDocument();
  });

  it("counts the effects past the third in one more chip", () => {
    const pump = (source: string) => ({
      kind: "modifyPt" as const,
      source,
      gained: [],
      lost: [],
      losesAbilities: false,
      abilities: [],
      power: 1,
      toughness: 1,
    });
    setup([creature("Bear", { effects: ["A", "B", "C", "D"].map(pump) })]);
    expect(document.querySelectorAll("[data-effect]")).toHaveLength(2);
    expect(screen.getByText("+2 more")).toBeInTheDocument();
  });

  it("draws a changed creature's P/T in a chip, each stat coloured by which way it moved", () => {
    setup([
      creature("Tataru Taru", { power: 4, toughness: 1, counters: [] }),
      creature("Grizzly Bears"),
    ]);
    const chips = screen.getAllByTestId("stats-chip");
    expect(chips).toHaveLength(1);
    const [power, slash, toughness] = Array.from(chips[0].children);
    expect([power.textContent, slash.textContent, toughness.textContent]).toEqual(["4", "/", "1"]);
    expect(power).toHaveClass("text-ok");
    expect(toughness).toHaveClass("text-destructive");
    expect(screen.getByRole("button", { name: "Tataru Taru, 4/1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grizzly Bears" })).toBeInTheDocument();
  });

  it("colours a stat that stayed as printed white beside one that moved", () => {
    setup([creature("Tataru Taru", { power: 2, toughness: 4 })]);
    const [power, , toughness] = Array.from(screen.getByTestId("stats-chip").children);
    expect(power).toHaveClass("text-white");
    expect(toughness).toHaveClass("text-ok");
  });

  it("says a token is one", () => {
    setup([
      card("Treasure", { lane: "other", isLand: false, isToken: true, cardId: null }),
      card("Treasure", { lane: "other", isLand: false, isToken: true, cardId: null }),
    ]);
    expect(screen.getByRole("button", { name: "2 Treasures, token" })).toBeInTheDocument();
  });

  it("borders a card the rules engine plays only in part, and says so (issue #1093)", () => {
    setup([
      creature("Moonlit Bard", { gaps: ["Trigger:Whenever the moon is full"] }),
      creature("Grizzly Bears"),
    ]);
    const partly = screen.getByRole("button", { name: "Moonlit Bard, played only in part" });
    expect(partly.querySelector("[data-partly]")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: "Grizzly Bears" }).querySelector("[data-partly]"),
    ).toBeNull();
  });

  it("lays creatures in front and lands and the rest behind", () => {
    setup([
      creature("Old Gnawbone"),
      card("Forest"),
      card("Sol Ring", { lane: "other", isLand: false }),
    ]);
    const front = screen.getByRole("region", { name: "Creatures" });
    const back = screen.getByRole("region", { name: "Lands and other permanents" });
    expect(within(front).getByRole("button", { name: "Old Gnawbone" })).toBeInTheDocument();
    expect(within(back).getByRole("button", { name: "Forest" })).toBeInTheDocument();
    expect(within(back).getByRole("button", { name: "Sol Ring" })).toBeInTheDocument();
  });

  it("points at a pile with its count, and lets go when the pointer leaves", () => {
    const a = card("Forest");
    const b = card("Forest");
    const { onPoint, onUnpoint } = setup([a, b]);
    const pile = screen.getByRole("button", { name: "2 Forests" });
    fireEvent.mouseEnter(pile);
    expect(onPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        ids: [a.id, b.id],
        place: "battlefield",
        line: "2 Forests on the battlefield",
      }),
    );
    fireEvent.mouseLeave(pile);
    expect(onUnpoint).toHaveBeenCalled();
  });

  it("tucks an Equipment under the creature it is attached to (issue #1073)", () => {
    const bear = creature("Grizzly Bears");
    const sword = card("Bonesplitter", { lane: "other", isLand: false, attachedTo: bear.id });
    const { onPoint } = setup([bear, sword]);
    const front = screen.getByRole("region", { name: "Creatures" });
    expect(
      within(front).getByRole("button", { name: "Grizzly Bears, with Bonesplitter" }),
    ).toBeInTheDocument();
    const under = within(front).getByRole("button", {
      name: "Bonesplitter, attached to Grizzly Bears",
    });
    const back = screen.getByRole("region", { name: "Lands and other permanents" });
    expect(within(back).queryByRole("button")).not.toBeInTheDocument();
    fireEvent.mouseEnter(under);
    expect(onPoint).toHaveBeenCalledWith(
      expect.objectContaining({ ids: [sword.id], line: "Bonesplitter, attached to Grizzly Bears" }),
    );
  });

  it("lifts an attachment over the card it is tucked under while it is pointed at (issue #1331)", () => {
    const bear = creature("Grizzly Bears");
    const sword = card("Bonesplitter", { lane: "other", isLand: false, attachedTo: bear.id });
    const aura = card("Rancor", { lane: "other", isLand: false, attachedTo: bear.id });
    setup([bear, sword, aura]);
    const edge = (name: string) =>
      screen.getByRole("button", { name: `${name}, attached to Grizzly Bears` });

    const lifted = (name: string) =>
      document.querySelector(`[data-lifted="${edge(name).getAttribute("data-point")}"]`);

    expect(lifted("Bonesplitter")).toBeNull();
    fireEvent.mouseEnter(edge("Bonesplitter"));
    expect(lifted("Bonesplitter")).toHaveClass(LAYER.raised);
    expect(lifted("Rancor")).toBeNull();

    fireEvent.mouseLeave(edge("Bonesplitter"));
    fireEvent.mouseEnter(edge("Rancor"));
    expect(lifted("Bonesplitter")).toBeNull();
    expect(lifted("Rancor")).toHaveClass(LAYER.raised);

    fireEvent.mouseLeave(edge("Rancor"));
    expect(lifted("Rancor")).toBeNull();
  });

  it("lifts only a picture, so the creature under a pointed-at attachment stays pickable (issue #1364)", () => {
    const vampire = creature("Vampire Interloper");
    const role = card("Wicked Role", {
      lane: "other",
      isLand: false,
      isToken: true,
      attachedTo: vampire.id,
    });
    const onPick = vi.fn();
    setup([vampire, role], {
      sandbox: false,
      pick: { ids: new Set([vampire.id]), onPick },
      carry: (c) => c.id === vampire.id,
    });
    const edge = screen.getByRole("button", { name: /^Wicked Role, attached to/ });

    // The pointer came down through the Role's edge: its card comes up whole, but as a picture
    // the pointer passes through — the edge's own button stays tucked under the creature.
    fireEvent.mouseEnter(edge);
    const lifted = document.querySelector(`[data-lifted="${role.id}"]`);
    expect(lifted).toHaveClass(LAYER.raised, "pointer-events-none");
    expect(lifted).toHaveAttribute("aria-hidden", "true");
    expect(edge).not.toHaveClass(LAYER.raised);

    fireEvent.click(screen.getByRole("button", { name: /^Vampire Interloper/ }));
    expect(onPick).toHaveBeenCalledWith(vampire.id);
  });

  it("activates an Equipment's ability from its edge under the creature", async () => {
    const bear = creature("Grizzly Bears");
    const sword = card("Bonesplitter", {
      lane: "other",
      isLand: false,
      attachedTo: bear.id,
      canActivate: true,
    });
    const onActivate = vi.fn();
    setup([bear, sword], { sandbox: false, onActivate });
    fireEvent.contextMenu(
      screen.getByRole("button", { name: "Bonesplitter, attached to Grizzly Bears" }),
    );
    await screen.findByRole("menu");
    fireEvent.click(screen.getByRole("menuitem", { name: "Activate ability" }));
    expect(onActivate).toHaveBeenCalledWith(sword.id);
  });

  it("stands an emblem at the back row's right end, past the artifacts (issue #1333)", () => {
    const sorin = emblem();
    setup([card("Forest"), card("Bonesplitter", { lane: "other", isLand: false })], {
      emblems: [sorin],
    });
    const back = screen.getByRole("region", { name: "Lands and other permanents" });
    const rows = [...back.children].map((r) => r.getAttribute("aria-label"));
    expect(rows).toEqual(["Lands", "Artifacts, enchantments and other permanents", "Emblems"]);
    const tile = within(back).getByRole("img", {
      name: "Emblem from Sorin, Lord of Innistrad — Creatures you control get +1/+0.",
    });
    // Its words on the tile itself, since the deck keeps no printing of it.
    expect(tile).toHaveTextContent("Creatures you control get +1/+0.");
    // Not a card: nothing to press, carry or tap.
    expect(within(back).getAllByRole("button")).toHaveLength(2);
  });

  it("draws an emblem the deck keeps a printing of by it, and previews it as loose", () => {
    const sorin = emblem({ cardId: "p-sorin-emblem" });
    const { onPointEmblem, onPoint } = setup([], { emblems: [sorin] });
    // A table with only an emblem on it is not an empty one.
    expect(screen.queryByText("Drag a card here to play it")).not.toBeInTheDocument();
    const tile = screen.getByRole("img", { name: /^Emblem from Sorin/ });
    expect(tile.querySelector("img")).not.toBeNull();
    fireEvent.mouseEnter(tile);
    expect(onPointEmblem).toHaveBeenCalledWith(
      expect.objectContaining({
        ids: [sorin.id],
        line: "Emblem from Sorin, Lord of Innistrad — Creatures you control get +1/+0.",
        card: expect.objectContaining({ id: sorin.id, cardId: "p-sorin-emblem" }),
      }),
    );
    expect(onPoint).not.toHaveBeenCalled();
  });

  it("puts the far side's emblems at its back row's other end", () => {
    setup([card("Forest"), card("Sol Ring", { lane: "other", isLand: false })], {
      emblems: [emblem()],
      flipped: true,
      readOnly: true,
    });
    const back = screen.getByRole("region", { name: "Lands and other permanents" });
    const rows = [...back.children].map((r) => r.getAttribute("aria-label"));
    expect(rows).toEqual(["Emblems", "Artifacts, enchantments and other permanents", "Lands"]);
  });

  it("offers an empty table as somewhere to play a card", () => {
    setup([]);
    expect(screen.getByRole("region", { name: "Battlefield" })).toHaveTextContent(
      "Drag a card here to play it",
    );
  });
});

describe("Battlefield with the sandbox off", () => {
  it("taps nothing on a click, and its menu is the rules' one row", async () => {
    const ring = card("Sol Ring", { lane: "other", isLand: false, canActivate: true });
    const onActivate = vi.fn();
    const { onAct } = setup([ring], { sandbox: false, onActivate });
    const button = screen.getByRole("button", { name: "Sol Ring" });
    fireEvent.click(button);
    fireEvent.click(button, { shiftKey: true });
    expect(onAct).not.toHaveBeenCalled();
    // With nothing else to do, a click on a card the rules let the reader activate activates it.
    expect(onActivate).toHaveBeenCalledTimes(2);
    onActivate.mockClear();

    fireEvent.contextMenu(button);
    await screen.findByRole("menu");
    expect(menuRows()).toEqual(["Activate ability"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Activate ability" }));
    expect(onActivate).toHaveBeenCalledWith(ring.id);
  });

  it("taps a land for mana on a click, sandbox or not (issue #1326)", () => {
    const forest = card("Forest", { canTapForMana: true });
    const { onAct } = setup([forest], { sandbox: false });
    fireEvent.click(screen.getByRole("button", { name: "Forest" }));
    expect(onAct).toHaveBeenCalledWith({ type: "tapForMana", id: forest.id });
  });

  it("opens no menu on a card with no ability to offer", () => {
    setup([card("Forest")], { sandbox: false, readOnly: true });
    fireEvent.contextMenu(screen.getByRole("button", { name: "Forest" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});

describe("Battlefield with the sandbox on and a land that taps for mana", () => {
  it("taps it for mana rather than only turning it, and keeps the menu's plain Tap", async () => {
    const forest = card("Forest", { canTapForMana: true });
    const { onAct } = setup([forest]);
    const button = screen.getByRole("button", { name: "Forest" });
    fireEvent.click(button);
    expect(onAct).toHaveBeenLastCalledWith({ type: "tapForMana", id: forest.id });

    fireEvent.contextMenu(button);
    await screen.findByRole("menu");
    fireEvent.click(screen.getByRole("menuitem", { name: "Tap" }));
    expect(onAct).toHaveBeenLastCalledWith({ type: "tap", ids: [forest.id], tapped: true });
  });

  it("does not pile a land that can tap for mana with one that cannot", () => {
    setup([card("Forest", { canTapForMana: true }), card("Forest")]);
    expect(screen.getAllByRole("button", { name: "Forest" })).toHaveLength(2);
  });
});

describe("Battlefield's far side with the sandbox on", () => {
  it("is tapped through its menu, never by a click, and offers no ability of its own", async () => {
    const goblin = creature("Goblin Guide");
    const { onAct } = setup([goblin], { readOnly: true, onActivate: vi.fn() });
    const button = screen.getByRole("button", { name: "Goblin Guide" });
    fireEvent.click(button);
    expect(onAct).not.toHaveBeenCalled();

    fireEvent.contextMenu(button);
    await screen.findByRole("menu");
    expect(menuRows()).not.toContain("Activate ability");
    fireEvent.click(screen.getByRole("menuitem", { name: "Tap" }));
    expect(onAct).toHaveBeenCalledWith({ type: "tap", ids: [goblin.id], tapped: true });
  });
});

describe("tableCardWidth", () => {
  it("is the width a lone card is drawn at on a table that tall", () => {
    // jsdom lays nothing out: the section reads a 2000 × 606 box, a tall window's table.
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(2000);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(606);
    try {
      render(
        <ContextMenuProvider>
          <Battlefield
            cards={[card("Forest")]}
            sandbox
            dense
            onAct={vi.fn()}
            onDrop={vi.fn()}
            onPoint={vi.fn()}
            onUnpoint={vi.fn()}
          />
        </ContextMenuProvider>,
      );
      expect(screen.getByRole("button", { name: "Forest" }).style.width).toBe(
        `${tableCardWidth(606, true)}px`,
      );
    } finally {
      width.mockRestore();
      height.mockRestore();
    }
  });
});

describe("Battlefield's rules marks (phase parity)", () => {
  it("chips the damage, sickness, level, marks and choice on a permanent, and names them", () => {
    setup([
      creature("Elvish Warden", {
        damage: 2,
        sick: true,
        classLevel: 2,
        marks: ["goaded"],
        chosen: ["Elf"],
      }),
    ]);
    expect(screen.getByText("2 dmg")).toHaveClass("text-destructive");
    expect(screen.getByText("Sick")).toHaveClass("text-dim");
    expect(screen.getByText("Level 2")).toBeInTheDocument();
    expect(screen.getByText("Goaded")).toBeInTheDocument();
    expect(screen.getByText("Chosen: Elf")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Elvish Warden, 2 damage marked, summoning sick, level 2, goaded, chosen: Elf",
      }),
    ).toBeInTheDocument();
  });

  it("draws nothing more for a permanent as it comes", () => {
    setup([creature("Grizzly Bears")]);
    expect(document.querySelector("[data-state]")).toBeNull();
    expect(document.querySelector("[data-phased-out]")).toBeNull();
  });

  it("draws an opponent's face-down permanent as a card back, named for what it is", () => {
    const { onPoint } = setup(
      [creature("", { cardId: null, faceDown: true, power: 2, toughness: 2 })],
      { readOnly: true, flipped: true },
    );
    const back = screen.getByRole("button", { name: "Face-down card" });
    expect(back.querySelector("[data-face-down]")).not.toBeNull();
    expect(document.querySelector('[data-state="faceDown"]')).toBeNull();
    fireEvent.mouseEnter(back);
    expect(onPoint).toHaveBeenCalledWith(expect.objectContaining({ line: "Face-down card" }));
  });

  it("shows the reader's own face-down permanent and marks it face down", () => {
    setup([creature("Den Protector", { faceDown: true })]);
    const own = screen.getByRole("button", { name: "Den Protector, face down" });
    expect(own.querySelector("[data-face-down]")).toBeNull();
    expect(screen.getByText("Face down")).toBeInTheDocument();
  });

  it("fades a phased-out permanent, says so, and keeps it out of its twin's pile", () => {
    setup([card("Forest", { phasedOut: true }), card("Forest")]);
    const out = screen.getByRole("button", { name: "Forest, phased out" });
    expect(out.closest("[data-phased-out]")).toHaveClass("opacity-40");
    expect(screen.getByRole("button", { name: "Forest" })).toBeInTheDocument();
  });

  it("never piles a creature with damage on it with its undamaged twin", () => {
    setup([creature("Grizzly Bears", { damage: 1 }), creature("Grizzly Bears")]);
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
});

describe("Battlefield's activatable permanents", () => {
  it("activates an opponent's permanent the rules let the reader activate, by a click and its menu", async () => {
    const shrine = card("Volrath's Dungeon", { lane: "other", isLand: false, canActivate: true });
    const onActivate = vi.fn();
    const { onAct } = setup([shrine], { readOnly: true, sandbox: false, onActivate });
    const button = screen.getByRole("button", { name: "Volrath's Dungeon" });
    expect(button).toHaveAttribute("data-activatable");
    fireEvent.click(button);
    expect(onActivate).toHaveBeenCalledWith(shrine.id);
    expect(onAct).not.toHaveBeenCalled();

    fireEvent.contextMenu(button);
    await screen.findByRole("menu");
    expect(menuRows()).toEqual(["Activate ability"]);
  });

  it("activates the reader's own on a click that has nothing else to do", () => {
    const blade = card("Grim Blade", { lane: "other", isLand: false, canActivate: true });
    const onActivate = vi.fn();
    setup([blade], { sandbox: false, onActivate });
    fireEvent.click(screen.getByRole("button", { name: "Grim Blade" }));
    expect(onActivate).toHaveBeenCalledWith(blade.id);
  });

  it("keeps the sandbox's tap on a click, and the ability in the menu", () => {
    const blade = card("Grim Blade", { lane: "other", isLand: false, canActivate: true });
    const onActivate = vi.fn();
    const { onAct } = setup([blade], { onActivate });
    fireEvent.click(screen.getByRole("button", { name: "Grim Blade" }));
    expect(onAct).toHaveBeenCalledWith({ type: "tap", ids: [blade.id], tapped: true });
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("does not pile a permanent that can be activated with one that cannot", () => {
    setup([card("Mishra's Factory", { canActivate: true }), card("Mishra's Factory")]);
    expect(screen.getAllByRole("button", { name: "Mishra's Factory" })).toHaveLength(2);
  });
});
