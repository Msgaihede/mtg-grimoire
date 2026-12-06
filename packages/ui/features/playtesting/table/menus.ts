/**
 * The board's right-click menus — a card (or a pile), the library, the game — as the artboard
 * `Goldfish · the table, turn 9` draws them (2026-10-12), and a player's plate (issue #1775).
 *
 * **Pure builders over the view**, the `features/decks/*Menu.tsx` arrangement: each returns
 * `MenuItem[]` and asks for everything through the callbacks, so the menus are tested as data and
 * the board decides when to build one (`menuClick`, `menu`). Built at the press rather than held,
 * because a {@link GameCard.id} is good only for the view it came from (CR 400.7).
 *
 * **The sandbox decides most of what is in them** (`PlaytestView.sandbox`, the owner's decision
 * of 2026-10-17). Its moves — a card put anywhere by hand, a tap, counters, a token, a draw, a
 * mill, a shuffle — are the reader's hand changing the game outside the rules, and the engine
 * takes them only while the sandbox is on and the reader is playing or declaring
 * (`play/sandbox.ts`). So each builder takes `sandbox` as the board works it out (on, that stage,
 * nothing with the engine) and, off, offers only what the rules do: a hand card's Play (and its
 * Foretell and Activate ability — cycling), a commander's Cast (and its Activate ability —
 * commander ninjutsu), a foretold or flashback card's Cast, a graveyard card's Activate ability
 * (unearth, embalm, scavenge), a permanent's Activate ability and its Tap for mana, and the
 * library's top card's Cast or Activate ability (Future Sight, plot). A row the engine would only
 * refuse is not offered.
 */
import type { MenuAction, MenuItem } from "@/components/menu/types";
import type {
  GameCard,
  GamePlace,
  PlaytestAction,
  PlaytestPlayer,
  PlaytestPlayerCounter,
  PlaytestSeat,
  PlaytestView,
} from "@/lib/ipc";
import { countOf } from "./counterTotals";
import { FELTS } from "./playmats";
import type { ControlSeat, Playmat, ZoneLook } from "./types";

type Act = (a: PlaytestAction) => void;

/**
 * The rules' play of a card where it lies, as a double-click sends it: its cast (or a land's
 * play, CR 305.1) when the rules offer one ({@link GameCard.castable}), else an ability of it that
 * works from there ({@link GameCard.canActivate}: plot from the library's top, CR 702.170;
 * commander ninjutsu, CR 702.49d). `null` when the rules offer neither.
 */
export function rulesPlay(card: GameCard): PlaytestAction | null {
  if (card.castable) return { type: "play", id: card.id };
  if (card.canActivate) return { type: "activate", id: card.id };
  return null;
}

function action(id: string, label: string, onSelect: () => void, disabled = false): MenuAction {
  return disabled
    ? { kind: "action", id, label, disabled, onSelect }
    : { kind: "action", id, label, onSelect };
}

/**
 * A submenu, or — when nothing in it can be done — one greyed row of its name. A submenu row has
 * no `disabled` of its own, and a reader should not have to open one to find every row in it
 * grey.
 */
function submenu(id: string, label: string, items: MenuItem[], disabled = false): MenuItem {
  return disabled ? action(id, label, () => {}, true) : { kind: "submenu", id, label, items };
}

/**
 * The menu for a card, or for a pile of identical cards on the battlefield (`ids`, the pile's
 * engine ids, `ids[0]` its top). Everything but "Tap all" acts on the top card alone: moving a
 * pile of seven Forests to the graveyard by one row would be a misclick nobody could take back.
 *
 * **"Activate ability" heads a permanent's menu only when the rules offer one**
 * ({@link GameCard.canActivate}, CR 602.1): one of the reader's own, or an opponent's whose
 * ability "any player may activate" (CR 602.2) — whichever table it lies on. It is sent through
 * `onActivate`, the board's own for the reader's permanents, or as an `activate` through `onAct`
 * for a card handed none (an opponent's). A permanent with no ability to activate now has no row
 * to earn the engine's refusal.
 *
 * **`sandbox` off leaves only the rules' rows**: Play on a hand card (and Foretell and Activate
 * ability, {@link GameCard.canActivate}, when the rules offer them), Cast on a commander (and its
 * Activate ability — commander ninjutsu), and Activate ability and Tap for mana
 * ({@link GameCard.canTapForMana}) on a permanent when the rules offer them — and on a
 * graveyard or exile card only its Cast ({@link GameCard.castable}) and Activate ability
 * ({@link GameCard.canActivate}: unearth, issue #1714) when the rules offer them, and on an
 * opponent's permanent nothing but an ability any player may activate (else an empty menu, which
 * the caller does not open). On, every hand move follows, on whichever seat's card it is: the
 * engine puts an opponent's card in its owner's zones.
 *
 * **A permanent's Counters submenu adds or removes one counter a row** — +1/+1, -1/-1, loyalty and
 * charge — **and ends in "Set counters…"** when the board hands it `onCounters` (issue #1770): a
 * dialog where any kind's total, a kind the menu does not name included, is typed in one go.
 *
 * **`control` is who a permanent can be handed to** (the sandbox's `control`, issue #1713): every
 * player still in the game but the one whose table it lies on. The reader among them is "Gain
 * control" — an opponent's permanent taken, or the reader's own taken back; each other player is
 * "Give control to the opponent", a submenu of them at a four-player table. A permanent changes
 * controller where it lies and is summoning sick for its new one; the engine refuses one in
 * combat.
 */
export function cardMenu({
  card,
  ids,
  place,
  sandbox,
  onAct,
  onActivate,
  onCounters,
  control = [],
}: {
  card: GameCard;
  ids: number[];
  place: GamePlace;
  /** The sandbox's moves work now: it is on, the reader is playing or declaring, nothing is out. */
  sandbox: boolean;
  onAct: Act;
  onActivate?: (id: number) => void;
  /**
   * Opens the board's Counters dialog on a card by its id (issue #1770): "Set counters…", last in
   * a permanent's Counters submenu, where any kind's total is typed at once rather than stepped by
   * one. None: no row.
   */
  onCounters?: (id: number) => void;
  /** The players a battlefield card can be put under the control of. None: no control rows. */
  control?: readonly ControlSeat[];
}): MenuItem[] {
  const id = ids[0] ?? card.id;
  const move = (to: GamePlace) => () => onAct({ type: "move", id, to });
  const commandRow = card.isCommander ? [action("command", "Command zone", move("command"))] : [];

  switch (place) {
    case "battlefield": {
      const pile = ids.length > 1;
      const tapWord = card.tapped ? "Untap" : "Tap";
      const counter = (kind: string, delta: number) => () =>
        onAct({ type: "counters", id, kind, delta });
      // Any kind's total typed at once, in the board's dialog (issue #1770).
      const setCounters: MenuItem[] =
        onCounters === undefined
          ? []
          : [
              { kind: "separator", id: "sepSet" },
              action("setCounters", "Set counters…", () => onCounters(id)),
            ];
      const items: MenuItem[] = [];
      if (card.canActivate) {
        items.push(
          action("activate", "Activate ability", () =>
            onActivate !== undefined ? onActivate(id) : onAct({ type: "activate", id }),
          ),
        );
      }
      // The rules' tap, which makes the mana; the sandbox's Tap below only turns the card.
      if (card.canTapForMana && !card.tapped) {
        items.push(action("mana", "Tap for mana", () => onAct({ type: "tapForMana", id })));
      }
      if (sandbox && items.length > 0) items.push({ kind: "separator", id: "sepActivate" });
      if (!sandbox) return items;
      items.push(
        action("tap", `${tapWord}${pile ? " one" : ""}`, () =>
          onAct({ type: "tap", ids: [id], tapped: !card.tapped }),
        ),
      );
      if (pile) {
        items.push(
          action("tapAll", `${tapWord} all ${ids.length}`, () =>
            onAct({ type: "tap", ids, tapped: !card.tapped }),
          ),
        );
      }
      items.push(
        submenu("counters", "Counters", [
          action("addPlus", "Add a +1/+1 counter", counter("+1/+1", 1)),
          action(
            "removePlus",
            "Remove a +1/+1 counter",
            counter("+1/+1", -1),
            countOf(card, "+1/+1") === 0,
          ),
          action("addMinus", "Add a -1/-1 counter", counter("-1/-1", 1)),
          ...(countOf(card, "-1/-1") > 0
            ? [action("removeMinus", "Remove a -1/-1 counter", counter("-1/-1", -1))]
            : []),
          { kind: "separator", id: "sep" },
          action("addLoyalty", "Add a loyalty counter", counter("loyalty", 1)),
          action(
            "removeLoyalty",
            "Remove a loyalty counter",
            counter("loyalty", -1),
            countOf(card, "loyalty") === 0,
          ),
          action("addCharge", "Add a charge counter", counter("charge", 1)),
          ...(countOf(card, "charge") > 0
            ? [action("removeCharge", "Remove a charge counter", counter("charge", -1))]
            : []),
          ...setCounters,
        ]),
        action("copy", "Create a token copy", () => onAct({ type: "tokenCopy", id })),
        ...controlRows(control, pile, (player) => onAct({ type: "control", id, seat: player })),
        { kind: "separator", id: "sep" },
        submenu("move", pile ? "Move one to" : "Move to", [
          action("hand", "Hand", move("hand")),
          action("graveyard", "Graveyard", move("graveyard")),
          action("exile", "Exile", move("exile")),
          action("top", "Top of library", move("libraryTop")),
          action("bottom", "Bottom of library", move("libraryBottom")),
          ...commandRow,
        ]),
      );
      return items;
    }
    case "hand": {
      // Foretell and Activate ability (cycling, issue #1431) are the rules' own rows, offered
      // only when the engine would take them.
      const rules = [action("play", "Play", () => onAct({ type: "play", id }))];
      if (card.canForetell) {
        rules.push(action("foretell", "Foretell", () => onAct({ type: "foretell", id })));
      }
      if (card.canActivate) {
        rules.push(action("activate", "Activate ability", () => onAct({ type: "activate", id })));
      }
      if (!sandbox) return rules;
      return [
        ...rules,
        { kind: "separator", id: "sep" },
        submenu("move", "Move to", [
          // "Unpaid" because that is the difference from Play: no land drop spent, no mana paid,
          // nothing cast — a card put down by hand (`session.rs`' `Move`).
          action("battlefield", "Battlefield, unpaid", move("battlefield")),
          action("graveyard", "Discard", move("graveyard")),
          action("exile", "Exile", move("exile")),
          action("top", "Top of library", move("libraryTop")),
          action("bottom", "Bottom of library", move("libraryBottom")),
          ...commandRow,
        ]),
      ];
    }
    case "command": {
      // Cast is always the commander's (the sandbox's unpaid cast when the rules offer none), and
      // an ability that works from the command zone (commander ninjutsu, CR 702.49d) follows it.
      const rules = [action("cast", "Cast", () => onAct({ type: "play", id }))];
      if (card.canActivate) {
        rules.push(action("activate", "Activate ability", () => onAct({ type: "activate", id })));
      }
      if (!sandbox) return rules;
      return [
        ...rules,
        { kind: "separator", id: "sep" },
        submenu("move", "Move to", [
          action("hand", "Hand", move("hand")),
          action("battlefield", "Battlefield, unpaid", move("battlefield")),
          action("graveyard", "Graveyard", move("graveyard")),
          action("exile", "Exile", move("exile")),
        ]),
      ];
    }
    default: {
      // A card the rules let the reader cast from here (foretold in exile, flashback in the
      // graveyard) heads the menu with its Cast, and one with an ability that works from here
      // (unearth, embalm, scavenge — issue #1714) with its Activate ability, sandbox or not.
      const rules: MenuItem[] = [];
      if (card.castable) rules.push(action("cast", "Cast", () => onAct({ type: "play", id })));
      if (card.canActivate) {
        rules.push(action("activate", "Activate ability", () => onAct({ type: "activate", id })));
      }
      if (!sandbox) return rules;
      // The graveyard and exile (and a library card, should one ever be pointed at): every other
      // place, the one it is in left out.
      const rows: MenuItem[] = [
        action("hand", "Hand", move("hand")),
        action("battlefield", "Battlefield", move("battlefield")),
      ];
      if (place !== "graveyard") rows.push(action("graveyard", "Graveyard", move("graveyard")));
      if (place !== "exile") rows.push(action("exile", "Exile", move("exile")));
      rows.push(
        action("top", "Top of library", move("libraryTop")),
        action("bottom", "Bottom of library", move("libraryBottom")),
        ...commandRow,
      );
      const head: MenuItem[] =
        rules.length > 0 ? [...rules, { kind: "separator", id: "sepCast" }] : [];
      return [...head, submenu("move", "Move to", rows)];
    }
  }
}

/**
 * A battlefield card's control rows: "Gain control" when the reader is among `control`, and the
 * rest given — one row ("Give control to the opponent"), or a submenu of the players when there
 * are several. A pile's rows act on its top card, and say so as its moves do.
 */
function controlRows(
  control: readonly ControlSeat[],
  pile: boolean,
  give: (player: ControlSeat["player"]) => void,
): MenuItem[] {
  const rows: MenuItem[] = [];
  const of = pile ? " of one" : "";
  if (control.some((c) => c.player === "you")) {
    rows.push(action("gainControl", `Gain control${of}`, () => give("you")));
  }
  const others = control.filter((c) => c.player !== "you");
  const [only] = others;
  if (others.length === 1 && only !== undefined) {
    rows.push(action("giveControl", `Give control${of} to ${only.name}`, () => give(only.player)));
  } else if (others.length > 1) {
    rows.push(
      submenu(
        "giveControl",
        `Give control${of} to`,
        others.map((c) =>
          action(`giveControl-${c.player}`, capitalised(c.name), () => give(c.player)),
        ),
      ),
    );
  }
  return rows;
}

/** "the opponent" → "The opponent": a name that starts a menu row. */
function capitalised(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * The library's menu, on a right-click of the pile (a left click draws). **Every row but the top
 * card's is a sandbox move**, a draw or a look as much as a mill, so they are offered only while
 * those work (`sandbox`, `LibraryZone`'s).
 *
 * **The top card the reader may see heads it with the rules' rows** (`libraryTop`): its Cast — a
 * land's Play — when the rules let the reader play it from there (Future Sight, Mystic Forge), and
 * its Activate ability when one works from there (plot, CR 702.170), sandbox or not. With the
 * sandbox off and neither offered the menu is empty, and the pile opens none.
 */
export function libraryMenu({
  view,
  sandbox,
  onAct,
  onLook,
}: {
  view: Pick<PlaytestSeat, "library" | "libraryTop">;
  /** The sandbox's moves work now: it is on, the reader is playing or declaring, nothing is out. */
  sandbox: boolean;
  onAct: Act;
  onLook: (l: ZoneLook) => void;
}): MenuItem[] {
  const top = view.libraryTop;
  const rules: MenuItem[] = [];
  if (top?.castable) {
    const word = top.isLand ? "Play" : "Cast";
    rules.push(action("castTop", `${word} ${top.name}`, () => onAct({ type: "play", id: top.id })));
  }
  if (top?.canActivate) {
    rules.push(
      action("activateTop", `Activate ${top.name}'s ability`, () =>
        onAct({ type: "activate", id: top.id }),
      ),
    );
  }
  if (!sandbox) return rules;
  const head: MenuItem[] = rules.length > 0 ? [...rules, { kind: "separator", id: "sepTop" }] : [];
  return [...head, ...sandboxLibraryRows(view, onAct, onLook)];
}

/** The library's sandbox rows: draws, looks, mills, a search and a shuffle. */
function sandboxLibraryRows(
  view: Pick<PlaytestSeat, "library">,
  onAct: Act,
  onLook: (l: ZoneLook) => void,
): MenuItem[] {
  const empty = view.library === 0;
  const look = (mode: ZoneLook["mode"], count: number) => () =>
    onLook({ zone: "library", mode, count });
  return [
    action("draw", "Draw a card", () => onAct({ type: "draw", count: 1 }), empty),
    submenu(
      "drawMany",
      "Draw",
      [2, 3, 7].map((n) =>
        action(`draw${n}`, `Draw ${n}`, () => onAct({ type: "draw", count: n })),
      ),
      empty,
    ),
    submenu(
      "scry",
      "Scry…",
      [1, 2, 3].map((n) => action(`scry${n}`, `Scry ${n}`, look("scry", n))),
      empty,
    ),
    submenu(
      "surveil",
      "Surveil…",
      [1, 2].map((n) => action(`surveil${n}`, `Surveil ${n}`, look("surveil", n))),
      empty,
    ),
    // No ellipsis: milling opens nothing, the cards go straight to the graveyard.
    submenu(
      "mill",
      "Mill",
      [1, 2, 3].map((n) =>
        action(`mill${n}`, `Mill ${n}`, () => onAct({ type: "mill", count: n })),
      ),
      empty,
    ),
    submenu(
      "look",
      "Look at the top cards…",
      [3, 5, 7].map((n) => action(`look${n}`, `The top ${n}`, look("look", n))),
      empty,
    ),
    { kind: "separator", id: "sep" },
    // Not greyed over an empty library: searching one and finding nothing is still a search a
    // card can ask for, and the dialog says the library is empty.
    action("search", "Search the library…", () =>
      onLook({ zone: "library", mode: "search", count: "all" }),
    ),
    action("shuffle", "Shuffle", () => onAct({ type: "shuffle" })),
  ];
}

/** What the game menu reads of a game: the reader's graveyard and exile, the deck's tokens,
 *  whether there is anything to undo or redo, whether the sandbox is on, and the creatures on the
 *  table, for the counters on each. */
export type GameMenuView = Pick<PlaytestSeat, "graveyard" | "exile"> &
  Pick<PlaytestView, "tokens" | "canUndo" | "canRedo" | "sandbox" | "hold"> & {
    /** The creatures on the battlefield (`creaturesOf`): the reader's own, and every other
     *  player's. */
    creatures: { yours: readonly GameCard[]; theirs: readonly GameCard[] };
  };

/**
 * The creatures on a battlefield as the engine counts them (CR 613: its `power`, after layers —
 * an animated land is one), less a phased-out one (CR 702.26b), which `countersEach` passes over.
 */
export function creaturesOf(battlefield: readonly GameCard[]): GameCard[] {
  return battlefield.filter((c) => c.power !== null && !c.phasedOut);
}

/**
 * The kinds of counter the game menu puts on each creature (issue #1773), by the names the engine
 * reads (`parse_counter_type`): the two that change P/T, the two the rules give a creature its own
 * effect for (CR 122.1c shield, CR 122.1d stun), and the keyword counters (CR 122.1b) — phase's
 * own list, `KEYWORD_COUNTERS`.
 */
export const EACH_COUNTERS = ["+1/+1", "-1/-1", "shield", "stun"] as const;
export const KEYWORD_COUNTERS = [
  "flying",
  "first strike",
  "double strike",
  "deathtouch",
  "lifelink",
  "vigilance",
  "trample",
  "menace",
  "reach",
  "haste",
  "hexproof",
  "indestructible",
  "exalted",
  "shadow",
  "decayed",
] as const;

/** "a +1/+1 counter", "an indestructible counter". */
function aCounter(kind: string): string {
  return `${/^[aeiou]/i.test(kind) ? "an" : "a"} ${kind} counter`;
}

/**
 * One of the game menu's counters submenus (issue #1773): a counter of each kind added to every
 * creature in `creatures`, in one press, and one taken off each that has one — offered for every
 * kind one of them carries, the P/T counters always (greyed while none has one). Greyed whole
 * while the sandbox's moves do not work, or there is no creature to put one on.
 */
function countersEachMenu(
  id: string,
  label: string,
  creatures: readonly GameCard[],
  everyone: boolean,
  edits: boolean,
  onAct: Act,
): MenuItem {
  const each = (kind: string, delta: number) => () =>
    onAct({ type: "countersEach", kind, delta, everyone });
  const carried = new Set(creatures.flatMap((c) => c.counters.map((k) => k.kind)));
  const removable = [
    ...EACH_COUNTERS.slice(0, 2),
    ...[...carried].filter((k) => k !== "+1/+1" && k !== "-1/-1").sort(),
  ];
  return submenu(
    id,
    label,
    [
      ...EACH_COUNTERS.map((kind) =>
        action(`add-${kind}`, `Add ${aCounter(kind)} to each`, each(kind, 1)),
      ),
      submenu(
        "keyword",
        "Add a keyword counter to each",
        KEYWORD_COUNTERS.map((kind) => action(`add-${kind}`, capitalised(kind), each(kind, 1))),
      ),
      { kind: "separator", id: "sepRemove" },
      ...removable.map((kind) =>
        action(
          `remove-${kind}`,
          `Remove ${aCounter(kind)} from each`,
          each(kind, -1),
          !carried.has(kind),
        ),
      ),
    ],
    !edits || creatures.length === 0,
  );
}

/**
 * The game menu, under the board's top-left button. `view` is `null` while a game is being
 * dealt; then only the rows that are not moves in the game work.
 *
 * **Two flags say what works now, and the board works both out**: `playing` — a game on the
 * table, not its opening hand and not over — opens the graveyard and exile to look through, which
 * is public and needs no sandbox; `sandbox` — the sandbox is on, the reader is playing or
 * declaring and nothing is with the engine — is every row that changes the game by hand: untapping
 * everything, a counter on each creature (issue #1773), a token, and looking through the library,
 * which the rules never let a reader do.
 *
 * **The sandbox's own row is a setting, not a move**: a check mark that turns it on or off
 * (`setSandbox`) at any stage, the opening hand included, whatever the two flags say. Only a game
 * still being dealt has no sandbox to set. **Holding priority is a setting too** (`setHold`, issue
 * #1751): checked, the reader's own spell or ability on top of the stack stops them when they could
 * respond, so they can answer it themselves. A lobby game's menu has it as well — each person's
 * own.
 *
 * **Undo and redo head it** (issue #1022), greyed when the view has nothing to go back or forward
 * to — the menu's way to the same two actions `Ctrl+Z` and `Ctrl+Y` send, for a reader who does
 * not know the chords. Not greyed by the opening hand: a mulligan is an action to take back.
 *
 * **A lobby game's menu has none of undo, redo, the sandbox or New game** (`lobby`, issue #1419):
 * the host refuses the first three in a game with people, and the table sat down to this game.
 */
export function gameMenu({
  view,
  playing,
  sandbox,
  lobby = false,
  backLabel,
  playmat,
  commanderName,
  onAct,
  onPlaymat,
  onNewGame,
  onBack,
  onLook,
  onConcede = null,
}: {
  view: GameMenuView | null;
  /** A game is on the table: not being dealt, not its opening hand, not over. */
  playing: boolean;
  /** The sandbox's moves work now: on, the reader playing or declaring, nothing with the engine. */
  sandbox: boolean;
  /** A game with people at the table, over a lobby: no undo, no sandbox, no New game. */
  lobby?: boolean;
  /** The way back's row: "Back to setup", "Back to the deck". */
  backLabel: string;
  playmat: Playmat;
  commanderName: string | null;
  onAct: Act;
  onPlaymat: (p: Playmat) => void;
  onNewGame: () => void;
  onBack: () => void;
  onLook: (l: ZoneLook) => void;
  /**
   * Concede the game (CR 104.3a, issue #1746), as phase's own game menu offers it: `null` while
   * there is no unfinished game to concede, or the engine is busy. The board asks before it does.
   */
  onConcede?: (() => void) | null;
}): MenuItem[] {
  const tokens = view?.tokens ?? [];
  const edits = playing && sandbox;

  const mats: MenuItem[] = FELTS.map((felt): MenuItem => ({
    kind: "radio",
    id: felt.id,
    label: felt.label,
    checked: playmat === felt.id,
    onSelect: () => onPlaymat(felt.id),
  }));
  if (commanderName !== null) {
    mats.push({
      kind: "radio",
      id: "commander",
      label: `${commanderName}'s art`,
      checked: playmat === "commander",
      onSelect: () => onPlaymat("commander"),
    });
  }

  // A check mark on the row while the sandbox is on: a radio of one, which the menu draws as the
  // mark a setting carries. Greyed, as an action, only while there is no game to set it on.
  const sandboxRow: MenuItem =
    view === null
      ? action("sandbox", "Sandbox", () => {}, true)
      : {
          kind: "radio",
          id: "sandbox",
          label: "Sandbox",
          checked: view.sandbox,
          onSelect: () => onAct({ type: "setSandbox", on: !view.sandbox }),
        };

  const holdRow: MenuItem =
    view === null
      ? action("hold", "Hold priority on your spells", () => {}, true)
      : {
          kind: "radio",
          id: "hold",
          label: "Hold priority on your spells",
          checked: view.hold,
          onSelect: () => onAct({ type: "setHold", on: !view.hold }),
        };

  const undoRows: MenuItem[] = lobby
    ? []
    : [
        action("undo", "Undo", () => onAct({ type: "undo" }), !(view?.canUndo ?? false)),
        action("redo", "Redo", () => onAct({ type: "redo" }), !(view?.canRedo ?? false)),
        { kind: "separator", id: "sepUndo" },
        sandboxRow,
      ];
  const newGameRows: MenuItem[] = lobby
    ? []
    : [action("new", "New game", onNewGame), { kind: "separator", id: "sep2" }];

  return [
    ...undoRows,
    holdRow,
    action("untap", "Untap everything", () => onAct({ type: "untapAll" }), !edits),
    countersEachMenu(
      "countersYours",
      "Counters on your creatures",
      view?.creatures.yours ?? [],
      false,
      edits,
      onAct,
    ),
    countersEachMenu(
      "countersEveryone",
      "Counters on every creature",
      [...(view?.creatures.yours ?? []), ...(view?.creatures.theirs ?? [])],
      true,
      edits,
      onAct,
    ),
    submenu(
      "token",
      "Create a token",
      tokens.length === 0
        ? [action("none", "This deck makes no tokens", () => {}, true)]
        : tokens.map((t) =>
            action(`token-${t.preset}`, t.source ? `${t.name} · from ${t.source}` : t.name, () =>
              onAct({ type: "createToken", preset: t.preset, count: 1 }),
            ),
          ),
      !edits,
    ),
    submenu(
      "lookThrough",
      "Look through",
      [
        action(
          "library",
          "Your library…",
          () => onLook({ zone: "library", mode: "search", count: "all" }),
          !edits,
        ),
        action(
          "graveyard",
          "Your graveyard…",
          () => onLook({ zone: "graveyard", mode: "browse", count: "all" }),
          (view?.graveyard.length ?? 0) === 0,
        ),
        action(
          "exile",
          "Exile…",
          () => onLook({ zone: "exile", mode: "browse", count: "all" }),
          (view?.exile.length ?? 0) === 0,
        ),
      ],
      !playing,
    ),
    submenu("playmat", "Playmat", mats),
    { kind: "separator", id: "sep" },
    ...newGameRows,
    action("concede", "Concede", () => onConcede?.(), onConcede === null),
    action("back", backLabel, onBack),
  ];
}

/** The counts a player's plate menu reads: how many of each counter the player has. */
export type PlayerCounts = Pick<
  PlaytestSeat,
  "poison" | "energy" | "experience" | "rad" | "tickets"
>;

/** Each counter a player's plate menu gives and takes, in its order: the count it reads, and the
 *  words of its two rows. Speed is not among them — it is no counter (CR 702.179). */
const PLAYER_COUNTERS: readonly {
  kind: Exclude<PlaytestPlayerCounter, "speed">;
  count: keyof PlayerCounts;
  add: string;
  remove: string;
}[] = [
  {
    kind: "poison",
    count: "poison",
    add: "Add a poison counter",
    remove: "Remove a poison counter",
  },
  {
    kind: "experience",
    count: "experience",
    add: "Add an experience counter",
    remove: "Remove an experience counter",
  },
  { kind: "energy", count: "energy", add: "Add an energy", remove: "Remove an energy" },
  { kind: "rad", count: "rad", add: "Add a rad counter", remove: "Remove a rad counter" },
  { kind: "ticket", count: "tickets", add: "Add a ticket", remove: "Remove a ticket" },
];

/**
 * The menu on a player's plate (issue #1775): their counters given or taken by hand — poison,
 * experience, energy, rad and tickets (CR 122.1) — the counters a card the engine does not play
 * would have given, or a count set up to try a line. Any player's, the reader's and each
 * opponent's, as their life stepper is (`playerCounters`, which the engine takes only with the
 * sandbox on, the reader playing or declaring).
 *
 * **Sandbox moves alone**: `sandbox` off is an empty menu, which the plate does not open — the
 * rules give counters, the reader does not. A Remove row is greyed while the player has none of
 * that counter, as a card's is.
 */
export function playerMenu({
  seat,
  counts,
  sandbox,
  onAct,
}: {
  seat: PlaytestPlayer;
  counts: PlayerCounts;
  /** The sandbox's moves work now: it is on, the reader is playing or declaring, nothing is out. */
  sandbox: boolean;
  onAct: Act;
}): MenuItem[] {
  if (!sandbox) return [];
  const change = (kind: PlaytestPlayerCounter, delta: number) => () =>
    onAct({ type: "playerCounters", seat, kind, delta });
  return PLAYER_COUNTERS.flatMap((c, i): MenuItem[] => [
    ...(i === 0 ? [] : [{ kind: "separator" as const, id: `sep-${c.kind}` }]),
    action(`add-${c.kind}`, c.add, change(c.kind, 1)),
    action(`remove-${c.kind}`, c.remove, change(c.kind, -1), counts[c.count] === 0),
  ]);
}
