/**
 * A game on a deck, over phase.rs's rules engine (`crates/grimoire-play`, linked by the desktop
 * host alone): the reader's deck against **the goldfish** — an opponent that does nothing and
 * never loses — or against one other deck, or three in a four-player game (issue #994), each
 * played by phase.rs's AI (`phase-ai`). Goldfishing and playtesting are one game on one board;
 * the goldfish is a playtest whose opponent takes no actions, with the sandbox on.
 *
 * **A domain of `../ipc.ts`** like the others, and read through `@/lib/ipc` only. The shapes are
 * `grimoire-play`'s `playtest/view.rs`, held field for field by `ipc.test.ts`. A card, its lane,
 * its counters and a place are the table's shared types (`./table.ts`). A player is a
 * {@link PlaytestPlayer}: a duel's two are spelled as the table's seats, and a four-player game
 * adds `opponent2` and `opponent3`. **The engine supplies facts, the page writes the sentences**:
 * `PlaytestHappened` is which card went where and whose doing it was, and
 * `features/playtesting/play/log.ts` turns it into "The opponent cast Lightning Bolt".
 *
 * **What the reader may not see is not sent**: an opponent's hand and library are counts.
 *
 * **A web or phone host refuses all four** — they are on the desktop's `DESKTOP_ONLY` list, and
 * the light app draws no Playtesting — and so does every lobby game command below.
 *
 * **A lobby game** (issue #1419) is played on the host's app, in its one playtest slot: the host
 * deals it (`lobbyGameStart`) and acts on it with the ordinary `playtestAct`, and each guest is
 * sent only its own seat's step over the lobby the Draft & Packs pod meets in
 * (`apps/desktop/src-tauri/src/playtest/lobby.rs`) and sends its actions back (`lobbyAct`).
 */
import { core } from "@/lib/core";
import type { DeckVariant } from "./decks";
import type {
  GameCard,
  GameManaKind,
  GamePlace,
  GameSeat,
  ManaTable,
  MulliganView,
  TokenOffer,
} from "./table";
import { invoke, type Unlisten } from "./invoke";

/**
 * What the game waits on the reader for — the board's mode. `respond` is priority with something
 * to answer (the opponent's spell, combat after attacks or blocks, a step the reader asked to stop at);
 * `watching` appears only in a replay frame, while the game moves on by itself. `waiting` is a
 * lobby game's (issue #1419): another person at the table is deciding, and the board shows the
 * game — settled, not a replay — and offers nothing but the stops until they have.
 */
export type PlaytestStage =
  "mulligan" | "main" | "attack" | "block" | "respond" | "prompt" | "waiting" | "watching" | "over";

/** Where the turn is, coarse. */
export type PlaytestPhase = "beginning" | "main1" | "combat" | "main2" | "ending";

/** What picking a card does: kept on top (scry, surveil), discarded, found, kept, sacrificed, cast… */
export type PlaytestPickPurpose =
  | "scry"
  | "surveil"
  | "discard"
  | "search"
  | "dig"
  | "reveal"
  | "targets"
  | "choose"
  | "keep"
  | "sacrifice"
  | "cast"
  | "order"
  | "pay"
  | "pile"
  | "outside"
  | "crew"
  | "saddle"
  | "split";

/** A step the reader can ask the game to stop at. */
export type PlaytestStopStep =
  | "upkeep"
  | "draw"
  | "main1"
  | "beginCombat"
  | "attackers"
  | "blockers"
  | "damage"
  | "main2"
  | "end";

/**
 * A player at the table, from the reader's seat: the reader, or an opponent in turn order after
 * them. A duel has `you` and `opponent`; a four-player game `opponent2` and `opponent3` too.
 */
export type PlaytestPlayer = "you" | "opponent" | "opponent2" | "opponent3";

/** What the AI opponent plays like: phase's presets, random to strong. */
export type PlaytestDifficulty = "veryEasy" | "easy" | "medium" | "hard" | "veryHard";

/**
 * Who takes the first turn (issue #1751): the seed's coin flip, the reader on the play, or on the
 * draw — in a four-player game the seed then picks which opponent starts. Against the goldfish the
 * coin flip is the reader.
 */
export type PlaytestFirst = "random" | "play" | "draw";

/** The whole table after an action, from the reader's seat. */
export interface PlaytestView {
  stage: PlaytestStage;
  /** Both seats' turns counted, from 1; 0 during the opening hands. */
  turn: number;
  active: PlaytestPlayer;
  /** Who played first (the seed's coin flip). */
  started: PlaytestPlayer;
  phase: PlaytestPhase;
  /** The step within `phase` where a player gets priority; `null` in untap, end of combat, cleanup. */
  step: PlaytestStopStep | null;
  mulligan: MulliganView | null;
  you: PlaytestSeat;
  /**
   * Each opponent's side, in turn order after the reader: one in a duel, three in a four-player
   * game. `hand` and `libraryCards` are always empty: the counts are what the reader may know.
   */
  opponents: PlaytestSeat[];
  combat: PlaytestCombat | null;
  /** In the `attack` stage: the reader's creatures that can attack. */
  attack: PlaytestAttack | null;
  /** In the `block` stage: the reader's creatures that can block, and what each can block. */
  block: PlaytestBlock | null;
  /** In the `prompt` stage: the engine's question. */
  prompt: PlaytestPrompt | null;
  /** Waiting to resolve, the top first. */
  stack: PlaytestStackItem[];
  /**
   * In the `over` stage: who won, `null` for a draw — or for a reader who is out (`you.out`) of a
   * game the others play on, which the reader has lost.
   */
  winner: PlaytestPlayer | null;
  /** The tokens the reader's deck makes. */
  tokens: TokenOffer[];
  /** The steps the reader asked to stop at, as `setStops` set them. */
  stops: PlaytestStop[];
  /** The reader is ending the turn: until it changes, only a block or a question stops it. */
  endingTurn: boolean;
  /**
   * The sandbox is on (`setSandbox`): the reader's hand may change the game outside the rules —
   * move, tap, counters, tokens, draws, life totals — on their own cards and on every card the
   * table shows, and a card the rules cannot play is put down unpaid. On from the start against
   * the goldfish, off against the AI.
   */
  sandbox: boolean;
  /**
   * The reader holds priority over their own spells and abilities (`setHold`, issue #1751): one of
   * theirs on top of the stack stops them, when they could respond, as an opponent's does. Off at
   * the start of every game.
   */
  hold: boolean;
  /**
   * The opponent is the goldfish: one seat that keeps its hand, passes every priority, never
   * attacks or blocks, and — like the reader — cannot lose (its `deadOn` says when it would
   * have). The game is never `over`.
   */
  goldfish: boolean;
  /**
   * A Commander game's commander damage at which a player loses (CR 704.6c): 21. `null` in a game
   * without a commander, where commander damage is not counted.
   */
  commanderDamageLethal: number | null;
  /** The reader's last action can be taken back (`undo`), with all the opponent did after it.
   *  Never in a replay frame. */
  canUndo: boolean;
  /** An undone action can be taken again (`redo`). Never in a replay frame. */
  canRedo: boolean;
  /**
   * A game with other people at the table, over a lobby (issue #1419): the host's app plays it,
   * and each person is sent their own seat's view. No undo, no redo and no sandbox — a step
   * taken back would take back somebody else's turn too.
   */
  lobby: boolean;
  /**
   * In the `waiting` stage, the seat the game waits on — in this view's own naming, so a guest's
   * `opponent` is whoever sits next after them. `null` in every other stage.
   */
  deciding: PlaytestPlayer | null;
  /** Day or night (CR 731), once a daybound or nightbound card has made it one; `null` before. */
  dayNight: PlaytestDayNight | null;
  /** On the reader's own turn, the lands they may still play this turn (CR 305.2); `null` on
   *  another player's turn. */
  landsLeft: number | null;
  /**
   * The storm count (CR 702.40a): the copies the Storm trigger on the stack will make, or else the
   * spells cast this turn. Table-wide and public.
   */
  storm: number;
  /**
   * The turns to come, the current one first: a player twice in a row is an extra turn (CR 500.7).
   * Empty in a game of two seats left in it.
   */
  turnOrder: PlaytestPlayer[];
  /**
   * The cards exiled with a battlefield permanent (CR 607.2a) — an Oblivion Ring's, a Banisher
   * Priest's, an imprint or Hideaway card's — by their ids in the exile piles. A face-down card is
   * one the pile draws as its back.
   */
  exiledWith: PlaytestExiledWith[];
  /**
   * The rules' answers at the reader's priority (`main`, `respond`) that belong to no card, other
   * than passing: a special action such as paying to end a Licid's effect (CR 116.2c), offered
   * as a button beside Pass and taken with `special`. Empty at every other stage and in a replay
   * frame.
   */
  specials: PlaytestOption[];
}

/** A permanent and the cards exiled with it, in the order they were exiled. */
export interface PlaytestExiledWith {
  source: number;
  cards: number[];
}

/** A condition on a player: something that stops them doing what the rules otherwise let them. */
export interface PlaytestCondition {
  kind: PlaytestConditionKind;
  /** The permanent imposing it, when the engine names one the table shows. */
  source: number | null;
  /** For `castOnlyFrom`, the zones the player may still cast from; empty otherwise. */
  zones: GamePlace[];
}

/** What a player is kept from (phase's `PlayerConditionKind`). */
export type PlaytestConditionKind =
  | "cantWin"
  | "cantGainLife"
  | "cantLoseLife"
  | "cantPayLife"
  | "cantCast"
  | "cantActivate"
  | "castOnlyFrom";

/** A fact of how a spell or ability on the stack was cast. */
export type PlaytestPaid =
  | { type: "x"; value: number }
  | { type: "manaSpent"; amount: number }
  | { type: "colorsSpent"; distinct: number }
  | { type: "kicked"; count: number }
  | { type: "additionalCost" }
  /** Cast another way — phase's name for it (`Flashback`, `Evoke`, `Overload`…). */
  | { type: "variant"; variant: string }
  | { type: "convoked"; count: number };

/** It is day or night (CR 731). */
export type PlaytestDayNight = "day" | "night";

/** A step to stop at, on whose turn: the reader's, or any opponent's. */
export interface PlaytestStop {
  seat: GameSeat;
  step: PlaytestStopStep;
}

export interface PlaytestSeat {
  player: PlaytestPlayer;
  /** This player has lost and left the game, which the others play on without them. */
  out: boolean;
  life: number;
  poison: number;
  /**
   * The reader's hand. For an opponent, only the cards of their hand the reader may see —
   * revealed (Telepathy) or known since they last saw them (Thoughtseize) — as phase's own
   * projection says; `handCount` is all of them.
   */
  hand: GameCard[];
  handCount: number;
  battlefield: GameCard[];
  /** Oldest first: the last is the top. */
  graveyard: GameCard[];
  exile: GameCard[];
  command: GameCard[];
  /**
   * This seat's emblems (CR 114), oldest first: in the command zone for the rest of the game, and
   * never a card in it. Never the session's own — the goldfish's rules emblems, the sandbox's free
   * cast's.
   */
  emblems: PlaytestEmblem[];
  library: number;
  /**
   * The reader's library, top first, for the sandbox's look and search: sent only while the
   * sandbox is on (CR 401.2 hides a library's order from its owner too); empty for the opponent.
   */
  libraryCards: GameCard[];
  /**
   * The top card of this seat's library when the reader may see it (CR 401.5): revealed to every
   * player (Courser of Kruphix), or the reader's own they may look at any time (Future Sight).
   * Its `castable` and `canActivate` say what the rules let the reader do with it there — a
   * `play` or an `activate`, sandbox or not. `null` while it is hidden.
   */
  libraryTop: GameCard | null;
  /** `libraryTop` is revealed to every player, rather than looked at by the reader alone. */
  libraryTopRevealed: boolean;
  manaOpen: number;
  /** The same open mana by type, and what is floating in the pool. */
  mana: ManaTable;
  /**
   * The commander damage this player has been dealt (CR 903.10a): one entry a commander, so a
   * pair of partners is two. Only combat damage counts, and only once a commander has dealt some;
   * empty outside a Commander game.
   */
  commanderDamage: PlaytestCommanderDamage[];
  /**
   * The goldfish's, which cannot lose: the reader's own turn (counted from 1) on which this
   * player first would have lost — their life at 0 or less, or one commander's damage to them at
   * the view's `commanderDamageLethal` — "dead on your turn 5", and `null` again once neither
   * holds. Always `null` for a player who can lose.
   */
  deadOn: number | null;
  /** Energy, experience, rad and ticket counters (CR 122.1). */
  energy: number;
  experience: number;
  rad: number;
  tickets: number;
  /** Speed (CR 702.179), once this player has any. */
  speed: number | null;
  /** The monarch (CR 724), the initiative (CR 725), the city's blessing (CR 702.131). */
  monarch: boolean;
  initiative: boolean;
  cityBlessing: boolean;
  /** How many times the Ring has tempted this player (CR 701.54); 0 for never. */
  ring: number;
  /** The dungeon this player is in, and the room their venture marker is on (CR 309). */
  dungeon: PlaytestDungeon | null;
  /** The ids of the battlefield permanents attached to this player — a Curse (CR 303.4). */
  enchantedBy: number[];
  /** What this player is kept from: can't gain life, can't cast spells and the like. */
  conditions: PlaytestCondition[];
  /**
   * This player's companion while it is still outside the game (CR 702.139a): revealed, so
   * public to every seat. `null` for a player who revealed none, and once it is in the game.
   */
  companion: PlaytestCompanion | null;
}

/** A revealed companion outside the game (CR 702.139a). */
export interface PlaytestCompanion {
  name: string;
  /** The deck's printing of it, for its picture. */
  cardId: string | null;
  /**
   * The rules offer the reader its special action now — {3} to put it into their hand, in their
   * main phase with the stack empty (CR 702.139c): a `companionToHand`. Only on the reader's seat.
   */
  toHand: boolean;
}

/** A player's place in a dungeon: its name, the room the marker is on and that room's words. */
export interface PlaytestDungeon {
  name: string;
  room: string;
  roomText: string;
}

/**
 * An emblem (CR 114): neither a card nor a permanent, it cannot be removed, and its abilities work
 * from the command zone for the rest of the game. The engine applies them; the board shows them.
 */
export interface PlaytestEmblem {
  id: number;
  /** The card that made it, as it was when it did; `null` for one with no card behind it. */
  source: string | null;
  /** The emblem the deck keeps for its source among its Tokens & Emblems; `null` when it keeps
   *  none, and the board draws its words. */
  cardId: string | null;
  /** Its abilities' words, as the engine gives them, one a row. */
  text: string[];
}

/**
 * One commander's combat damage to one player over the game. At the view's
 * `commanderDamageLethal` the player loses (CR 704.6c), unless something says they can't.
 */
export interface PlaytestCommanderDamage {
  /** The commander's id: the card the table shows wherever it is now. */
  id: number;
  name: string;
  cardId: string | null;
  /** The side of that printing it shows, as {@link GameCard.face}. */
  face: number;
  /** Whose commander it is. */
  player: PlaytestPlayer;
  damage: number;
}

export interface PlaytestCombat {
  /** Every attacker, whichever seat attacks, and what it attacks. */
  attacks: PlaytestAttackPair[];
  blocks: PlaytestBlockPair[];
}

/**
 * An attacker and what it attacks: a planeswalker's or battle's id, or `null` for a player —
 * `player`, the one attacked. From the reader, a `null` player is the first opponent it can attack.
 */
export interface PlaytestAttackPair {
  attacker: number;
  target: number | null;
  player: PlaytestPlayer | null;
}

export interface PlaytestBlockPair {
  blocker: number;
  attacker: number;
}

export interface PlaytestAttack {
  /** The reader's creatures that can attack, and what each can attack. */
  attackers: PlaytestAttacker[];
  /** The planeswalkers and battles any of them can attack, to name them. */
  targets: PlaytestCardRef[];
}

export interface PlaytestAttacker {
  id: number;
  /** The players it can attack. */
  players: PlaytestPlayer[];
  /** The planeswalkers and battles it can attack. */
  targets: number[];
}

export interface PlaytestBlock {
  blockers: PlaytestBlocker[];
}

export interface PlaytestBlocker {
  id: number;
  /** The attackers this creature can block. */
  attackers: number[];
}

/**
 * The engine's question, as the answers it accepts. `kind` is phase's name for it
 * (`TargetSelection`, `ModeChoice`…, or the board's own `CastChoice` / `AbilityChoice`); each
 * option is named by its facts. `auto` answers any of them.
 */
export interface PlaytestPrompt {
  kind: string;
  /** The card the question is about, when there is one. */
  source: string | null;
  /** The words of the ability the question is about — a trigger whose targets are chosen. */
  sourceText: string | null;
  /** What set off the trigger the question is about, when it is one. */
  cause: PlaytestCause | null;
  options: PlaytestOption[];
  /** It came out of the reader's own cast or activation, which `cancel` takes back. */
  cancellable: boolean;
  /** The answer is a set of cards (scry, surveil, a discard, a search): `pickCards` answers. */
  pick: PlaytestPick | null;
  /**
   * The keyword the question is about, when the engine names one: the alternative cost a cast may
   * be paid with (`Overload`, `Evoke`, `Bestow`…), whose answers are labelled `Normal` and
   * `Alternative`.
   */
  keyword: string | null;
  /**
   * How the reader's attacker divides its combat damage among the creatures blocking it
   * (`AssignCombatDamage`, CR 510.1c; issue #1448), which `options` cannot list: `assignDamage`
   * answers.
   */
  damage: PlaytestDamage | null;
  /**
   * Cards the question shows the reader without asking for them: the card they looked at ("look
   * at the top card of your library; you may reveal it"), a cascade's or discover's hit.
   */
  shown: PlaytestCardRef[];
  /**
   * An amount to divide among targets as the reader chooses (`DistributeAmong`, CR 601.2d),
   * which `options` cannot list: `distribute` answers.
   */
  distribute: PlaytestDistribute | null;
  /** The question is to name something, and any legal word may be answered (`name`), not only
   *  the options listed. */
  nameEntry: boolean;
  /**
   * How many counters of each kind to remove from a card (or from among several), or to move
   * from one onto which permanents (`RemoveCountersChoice`, `MoveCountersDistribution` — Rhys the Evermore,
   * Tetravus), which `options` cannot list: `moveCounters` answers.
   */
  counters: PlaytestCounters | null;
  /**
   * The reader's triggers to put in order when the engine lists only some orders (five or more):
   * the abilities in the engine's order. `orderTriggers` answers with a permutation of their
   * indices.
   */
  triggers: PlaytestCardRef[] | null;
  /**
   * Coin flips to keep or die rolls to ignore (Krark's Thumb, CR 705.1; CR 706.6), with the
   * results: `keepResults` answers.
   */
  results: PlaytestResults | null;
}

/** Counters of each kind to remove from a card or from among several, or to move from one onto
 *  other permanents (CR 107.1c). */
export interface PlaytestCounters {
  /** Each kind that may be taken, card by card. */
  kinds: PlaytestCounterKind[];
  /** Where the counters may go, for a move; empty for a removal. */
  destinations: PlaytestCardRef[];
  /** The most that may be taken in all ("remove up to three"); `null` for any number. */
  maxTotal: number | null;
  /** The fewest that may be taken in all (CR 608.2d): zero but for a printed count ("remove two
   *  counters"). */
  minTotal: number;
  /** The `options` index that declines the removal, when the reader may — not the same as taking
   *  none, which pays an optional cost with zero (CR 118.12): `choose` takes it. */
  decline: number | null;
}

/** One kind of counter on one card, by the kind's name, and how many of it may be taken. */
export interface PlaytestCounterKind {
  from: PlaytestCardRef;
  kind: string;
  count: number;
}

/** So many counters of one `kind` taken off the card `from`: removed (`to` null), or moved onto
 *  the permanent `to`. */
export interface PlaytestCounterShare {
  from: number;
  kind: string;
  to: number | null;
  count: number;
}

/** Coin flips or die rolls made for one instruction: `count` coins are kept, or `count` dice
 *  ignored. */
export interface PlaytestResults {
  /** Die rolls, whose indices name the rolls ignored; `false` for coins, whose indices name the
   *  flips kept. */
  dice: boolean;
  /** A die's natural roll, or a coin's 1 for heads (won) and 0 for tails (lost). */
  results: number[];
  /** The indices that may be named — for dice, the rolls tied for the lowest. */
  eligible: number[];
  /** How many indices the answer names, exactly. */
  count: number;
}

/** An amount to divide among targets (CR 601.2d). */
export interface PlaytestDistribute {
  /** All of it is divided. */
  total: number;
  /** What is divided, in the engine's word: `Damage`, `Counters`… */
  unit: string;
  targets: PlaytestDistributeTarget[];
}

/** A target an amount is divided among, and the least it may be given (1 as a spell is cast,
 *  0 — not chosen — as it resolves). */
export interface PlaytestDistributeTarget {
  card: PlaytestCardRef | null;
  player: PlaytestPlayer | null;
  min: number;
}

/** So much of a divided amount to one target (`distribute`): a card by `id`, or a `player`. */
export interface PlaytestShare {
  id: number | null;
  player: PlaytestPlayer | null;
  amount: number;
}

/**
 * An attacking creature's combat damage, to divide as its controller chooses among its blockers
 * (CR 510.1c) — and, with trample, past them to what it attacks once each has lethal (CR 702.19b).
 */
export interface PlaytestDamage {
  attacker: PlaytestCardRef;
  /** The damage to divide: all of it is assigned. */
  total: number;
  /** The blockers, in the engine's order. */
  blockers: PlaytestDamageBlocker[];
  /** What is left once every blocker has lethal may go on to what it attacks (`excess`). */
  trample: boolean;
  /** The player it attacks, or whose planeswalker or battle it attacks. */
  defender: PlaytestPlayer;
  /** The planeswalker or battle it attacks, when not a player. */
  target: PlaytestCardRef | null;
}

/** A creature blocking the attacker, and the damage lethal to it (1 against deathtouch). */
export interface PlaytestDamageBlocker {
  card: PlaytestCardRef;
  lethal: number;
}

/** So much of the attacker's damage to one blocker (`assignDamage`). */
export interface PlaytestDamageShare {
  blocker: number;
  amount: number;
}

export interface PlaytestPick {
  purpose: PlaytestPickPurpose;
  /** The cards looked at, in order (a scry's top first). */
  cards: PlaytestCardRef[];
  /** The ids among them that may be picked. */
  eligible: number[];
  min: number;
  max: number;
  /** Order counts: for scry and surveil the picked cards stay on top, first picked on top. */
  ordered: boolean;
  /**
   * The most the picked cards' power may add up to, each a creature's `GameCard.power` ("total
   * power 4 or less", issue #1079); `null` for a pick bounded by its count alone.
   */
  powerCap: number | null;
  /**
   * The least the picked creatures' power must add up to — crewing a Vehicle, saddling a Mount
   * ("total power N or more"); `null` for a pick bounded by its count alone.
   */
  powerMin: number | null;
  /**
   * What each eligible card counts toward `powerMin`, aligned with `eligible` — the engine's own
   * reckoning. Empty for a pick that counts each card's `GameCard.power`.
   */
  contributions: number[];
  /**
   * Where the cards lie, when they all lie in one place — the graveyard a cast is offered from
   * (issue #1329). `null` for cards from several places.
   */
  zone: GamePlace | null;
  /**
   * An `order` pick split between a library's top and bottom (Telling Time): the first `split`
   * picked go on top, in the order picked, and the rest on the bottom. `null` for any other pick.
   */
  split: number | null;
}

export interface PlaytestOption {
  /** What `choose` sends back. */
  index: number;
  /** phase's name for the answer: `ChooseTarget`, `SelectCards`, `CastSpell`… */
  kind: string;
  cards: PlaytestCardRef[];
  players: PlaytestPlayer[];
  number: number | null;
  yes: boolean | null;
  /** A named choice's own word, as the card prints it — or the card a special action is about,
   *  as the engine names it. */
  label: string | null;
  /** What the answer costs, in mana symbols (`{1}{W}`), when it names a cost of its own — a
   *  special action's. */
  cost: string | null;
}

export interface PlaytestCardRef {
  id: number;
  name: string;
  cardId: string | null;
  /** The side of that printing it shows, as {@link GameCard.face}. */
  face: number;
  /** The ref stands for one of the card's abilities — a trigger to order, a replacement effect
   *  to choose: the ability's words, as the engine gives them. */
  text: string | null;
  /** For a trigger: what set it off. One ability's two triggers differ by this alone. */
  cause: PlaytestCause | null;
}

/** What set a trigger off: the card the event is about and its player. A card the reader may
 *  not see (an opponent's hand or library) has neither id nor name. */
export interface PlaytestCause {
  /** phase's name for the event: `ZoneChanged`, `SpellCast`, `DamageDealt`… */
  event: string;
  id: number | null;
  name: string | null;
  player: PlaytestPlayer | null;
}

export interface PlaytestStackItem {
  id: number;
  name: string;
  cardId: string | null;
  /** The side of that printing it shows, as {@link GameCard.face}. */
  face: number;
  seat: PlaytestPlayer;
  ability: boolean;
  /** An ability's words, as the engine gives them. */
  text: string | null;
  /** A trigger's cause: what set it off. */
  cause: PlaytestCause | null;
  /**
   * The cards it targets that the table shows — a permanent, a card in a graveyard, in exile or in
   * the command zone, another spell on the stack — in the order chosen: the board's targeting
   * arrows. A target in a hand or a library is never sent.
   */
  targets: number[];
  /** The players it targets. */
  targetPlayers: PlaytestPlayer[];
  /** The modes chosen for it (CR 700.2), in the engine's words. */
  modes: string[];
  /** How it was cast: X, kicker, an additional cost, the mana spent. */
  paid: PlaytestPaid[];
  /**
   * Every event that set a trigger off, when one trigger stands for several at once ("one or more
   * creatures die") — `cause` is the first. Empty otherwise.
   */
  causes: PlaytestCause[];
  /** A copy of a spell (CR 707.10) rather than a card being cast. */
  copy: boolean;
  /** The names of the cards revealed for it while it waits (CR 701.20a). */
  revealed: string[];
}

/** Everything the board can ask of a game. `id` is a {@link GameCard.id} from the current view. */
export type PlaytestAction =
  | { type: "mulligan" }
  | { type: "keep"; bottom: number[] }
  | { type: "play"; id: number }
  | { type: "activate"; id: number }
  /** Foretell a hand card (CR 702.143a): pay {2}, exile it face down, cast it on a later turn
   *  (a `play` of it in exile). Offered when its {@link GameCard.canForetell} says so. */
  | { type: "foretell"; id: number }
  /** Put the reader's revealed companion into their hand (CR 702.139c): {3}, in their main phase
   *  with the stack empty, once a game. Offered when their seat's `companion.toHand` says so. */
  | { type: "companionToHand" }
  /** Tap one of the reader's permanents for mana by the rules (CR 605.3a), sandbox or not: its
   *  mana floats in the pool, which the next cast spends first, until the step ends (CR 500.4).
   *  Taken at priority and inside a payment window (`ManaPayment`, `ManaAbilityManaPayment`,
   *  `UnlessPayment`, issue #1743), which stays open after the tap. Several kinds of mana are a
   *  `ManaChoice` prompt. Offered when its {@link GameCard.canTapForMana} says so. */
  | { type: "tapForMana"; id: number }
  | { type: "pass" }
  | { type: "endTurn" }
  | { type: "setStops"; stops: PlaytestStop[] }
  /** Turn the sandbox on or off. A setting, as `setStops`: taken at any stage, never undone. */
  | { type: "setSandbox"; on: boolean }
  /** Hold priority over the reader's own spells and abilities, or stop (issue #1751). A setting,
   *  as `setStops`: taken at any stage, never undone. */
  | { type: "setHold"; on: boolean }
  | { type: "attack"; attacks: PlaytestAttackPair[] }
  | { type: "block"; blocks: PlaytestBlockPair[] }
  | { type: "choose"; index: number }
  | { type: "pickCards"; ids: number[] }
  /** Answer the prompt's `damage`: so much to each blocker, and `excess` past them (trample's,
   *  once each has lethal). The amounts add up to its whole `total`. */
  | { type: "assignDamage"; blockers: PlaytestDamageShare[]; excess: number }
  /** Answer the prompt's `distribute`: so much to each target, adding up to its `total`. */
  | { type: "distribute"; shares: PlaytestShare[] }
  /** Answer the prompt's `counters`: so many of each kind removed, or moved onto each
   *  destination, none at all included when the least is none. */
  | { type: "moveCounters"; shares: PlaytestCounterShare[] }
  /** Answer the prompt's `triggers`: their indices in the order they go on the stack, the first
   *  put on first (so it resolves last). */
  | { type: "orderTriggers"; order: number[] }
  /** Answer the prompt's `results`: the indices of the flips kept, or of the rolls ignored. */
  | { type: "keepResults"; indices: number[] }
  /** Answer a naming prompt (`nameEntry`) with a word of the reader's own. */
  | { type: "name"; text: string }
  | { type: "auto" }
  | { type: "cancel" }
  /** Take the view's `specials[index]`: an action of the rules' that belongs to no card. */
  | { type: "special"; index: number }
  /** Concede (CR 104.3a): the reader leaves the game and loses — at any stage of an unfinished
   *  game, a guest's too. Against the goldfish it ends the game as a loss. */
  | { type: "concede" }
  /*
   * The sandbox, refused while it is off, taken wherever the reader plays or declares (`main`,
   * `respond`, `attack`, `block`; issue #1522), never in a question: any card the reader
   * owns or controls, and any card on the table (an opponent's battlefield, graveyard, exile or
   * command zone) — never an opponent's hand or library.
   */
  | { type: "move"; id: number; to: GamePlace }
  | { type: "tap"; ids: number[]; tapped: boolean }
  | { type: "untapAll" }
  | { type: "counters"; id: number; kind: string; delta: number }
  /**
   * A counter of `kind` put on (`delta` above zero) or taken off (below zero) each creature on
   * the battlefield in one press (issue #1773): the reader's own, or with `everyone` every
   * player's. A creature with none of that kind to take is passed over, and a phased-out one too;
   * no creature to change is a refusal.
   */
  | { type: "countersEach"; kind: string; delta: number; everyone: boolean }
  | { type: "tokenCopy"; id: number }
  | { type: "createToken"; preset: string; count: number }
  | { type: "draw"; count: number }
  | { type: "mill"; count: number }
  | { type: "shuffle" }
  | { type: "setLife"; seat: PlaytestPlayer; life: number }
  /**
   * Give a player counters of `kind` by hand (`delta` above zero) or take them away (below zero;
   * issue #1775) — poison, energy, experience, rad or tickets, on any seat, as a life total is:
   * the counters a card the engine does not play would have given, or a count set up to try a
   * line. Taking more than they have takes what there is; taking from none, or touching speed
   * (not a counter), is a refusal. Told as the rules' own `playerCounters`.
   */
  | { type: "playerCounters"; seat: PlaytestPlayer; kind: PlaytestPlayerCounter; delta: number }
  /**
   * Add mana of `kind` to the reader's pool by hand (`delta` above zero) or take it away (below
   * zero; issue #1723): mana a card the engine does not play would have made, or a pool set up
   * to try a line. It floats until a cast spends it or the step ends. Taking more than is
   * floating takes what there is; taking from none is a refusal.
   */
  | { type: "mana"; kind: GameManaKind; delta: number }
  /**
   * Put a card under `seat`'s control by hand (issue #1713): a permanent changes controller where
   * it lies, and a card in a graveyard, in exile or in the command zone is put onto the
   * battlefield under that control. Summoning sick for its new controller (CR 302.6); refused for
   * a permanent in combat and for a card that is not a permanent.
   */
  | { type: "control"; id: number; seat: PlaytestPlayer }
  /** Back to the reader's last decision, exactly. Happens nothing and plays nothing back. */
  | { type: "undo" }
  /** The game as it was before the last undo. Happens nothing. */
  | { type: "redo" };

/** What happened, one fact a row; `seat` is whose card or doing it was. */
export type PlaytestHappened =
  | { type: "mulliganed"; mulligans: number }
  | { type: "kept"; size: number; bottomed: number }
  | { type: "turnBegan"; turn: number; seat: PlaytestPlayer }
  | { type: "played"; seat: PlaytestPlayer; name: string }
  /** `name` is `null` for an opponent's spell cast face down (a morph), which only they know. */
  | { type: "cast"; seat: PlaytestPlayer; name: string | null }
  | { type: "activated"; seat: PlaytestPlayer; name: string }
  /** A card exiled face down from its owner's hand; `name` is `null` for an opponent's. */
  | { type: "foretold"; seat: PlaytestPlayer; name: string | null }
  /** `name` is `null` for an opponent's card face down where it went (a hideaway card, a manifest). */
  | { type: "moved"; seat: PlaytestPlayer; name: string | null; from: GamePlace; to: GamePlace }
  | { type: "companionRevealed"; seat: PlaytestPlayer; name: string }
  | { type: "companionToHand"; seat: PlaytestPlayer; name: string }
  | { type: "drew"; seat: PlaytestPlayer; name: string | null }
  | { type: "attacked"; seat: PlaytestPlayer; names: string[] }
  | { type: "blocked"; seat: PlaytestPlayer; blocker: string; attacker: string }
  | {
      type: "dealt";
      source: string;
      target: string;
      /** The permanent hit and whose it is, so the board finds the very card. */
      targetId: number;
      seat: PlaytestPlayer;
      amount: number;
    }
  | { type: "life"; seat: PlaytestPlayer; amount: number; total: number }
  /**
   * A commander dealt combat damage to a player: `seat` is the player dealt it, `total` all that
   * commander has dealt them this game.
   */
  | {
      type: "commanderDamage";
      source: string;
      sourceId: number;
      seat: PlaytestPlayer;
      amount: number;
      total: number;
    }
  | { type: "tokensCreated"; seat: PlaytestPlayer; name: string; count: number }
  /** A player got an emblem; `source` is the card that made it. */
  | { type: "emblem"; seat: PlaytestPlayer; source: string | null }
  /** The reader put a card somewhere by hand; `seat` is whose card it is. */
  | { type: "put"; seat: PlaytestPlayer; name: string; from: GamePlace; to: GamePlace }
  /**
   * A card put under a player's control; `seat` is whose card it is, `from` where it was (the
   * battlefield for a change of control alone), `controller` who has it now. `byHand` is the
   * reader's sandbox edit; otherwise the rules changed it.
   */
  | {
      type: "controlled";
      seat: PlaytestPlayer;
      name: string;
      from: GamePlace;
      controller: PlaytestPlayer;
      byHand: boolean;
    }
  | { type: "tapped"; seat: PlaytestPlayer; name: string; count: number; tapped: boolean }
  | { type: "untappedAll" }
  | { type: "counters"; seat: PlaytestPlayer; name: string; kind: string; count: number }
  /** The sandbox's `countersEach`: `delta` counters of `kind` put on (above zero) or taken off
   *  (below) each of `creatures` creatures — the reader's own, or (`everyone`) every player's. */
  | { type: "countersEach"; kind: string; delta: number; creatures: number; everyone: boolean }
  | { type: "shuffled" }
  | { type: "lifeSet"; seat: PlaytestPlayer; life: number; was: number }
  /** Mana the reader added to their pool by hand (`delta` above zero) or took from it, and how
   *  much of that kind is `floating` after it. */
  | { type: "manaChanged"; kind: GameManaKind; delta: number; floating: number }
  /** Cards revealed to every player (CR 701.20), by name, in the order revealed. */
  | { type: "revealed"; seat: PlaytestPlayer; names: string[] }
  /** A spell countered; `name` is `null` for an opponent's face-down spell, `by` the card whose
   *  spell or ability countered it. */
  | { type: "countered"; seat: PlaytestPlayer; name: string | null; by: string | null }
  /** A coin flipped (CR 705): whether `seat` won the flip. */
  | { type: "flipped"; seat: PlaytestPlayer; won: boolean }
  /** A die rolled (CR 706); `result` is `null` for the planar die. */
  | { type: "rolled"; seat: PlaytestPlayer; sides: number; result: number | null }
  /** A player named a card or a word for an effect. */
  | { type: "named"; seat: PlaytestPlayer; name: string }
  /** A player became the monarch, took the initiative, got the city's blessing or was tempted
   *  by the Ring. */
  | { type: "became"; seat: PlaytestPlayer; what: PlaytestDesignation }
  /** It became day or night (CR 731). */
  | { type: "dayNight"; now: PlaytestDayNight }
  /** Counters the rules put on a permanent (`delta` above zero) or took off it; `name` is `null`
   *  for an opponent's face-down permanent. */
  | {
      type: "countersChanged";
      seat: PlaytestPlayer;
      name: string | null;
      kind: string;
      delta: number;
    }
  /** Permanents an effect tapped or untapped (never for mana, an attack or a cost); a name is
   *  `null` for an opponent's face-down permanent. */
  | { type: "becameTapped"; seat: PlaytestPlayer; names: (string | null)[]; tapped: boolean }
  /** A triggered ability triggered; `name` is its source's, `null` for an opponent's face-down one. */
  | { type: "triggered"; seat: PlaytestPlayer; name: string | null }
  /** A double-faced card transformed; `name` is the face it shows now. */
  | { type: "transformed"; seat: PlaytestPlayer; name: string }
  /** A face-down permanent turned face up, and so named. */
  | { type: "turnedFaceUp"; seat: PlaytestPlayer; name: string }
  /** A permanent turned face down; `name` is `null` for an opponent's. */
  | { type: "turnedFaceDown"; seat: PlaytestPlayer; name: string | null }
  /** An Aura or an Equipment attached (`attached`) or unattached; `to` is `null` for a player,
   *  `toSeat` the permanent's controller or that player. */
  | {
      type: "attached";
      seat: PlaytestPlayer;
      name: string;
      to: string | null;
      toSeat: PlaytestPlayer;
      attached: boolean;
    }
  /** A card destroyed, sacrificed, cycled or discarded, told in place of its `moved`. */
  | {
      type: "removed";
      seat: PlaytestPlayer;
      name: string | null;
      how: PlaytestRemoval;
      to: GamePlace;
    }
  /** A player's counters or speed changed: `delta` the change, `total` what they have now. */
  | {
      type: "playerCounters";
      seat: PlaytestPlayer;
      kind: PlaytestPlayerCounter;
      delta: number;
      total: number;
    }
  /** A player ventured into a dungeon's room. */
  | { type: "roomEntered"; seat: PlaytestPlayer; dungeon: string; room: string }
  | { type: "dungeonCompleted"; seat: PlaytestPlayer; dungeon: string }
  | { type: "voted"; seat: PlaytestPlayer; choice: string }
  /** A vote's count, each choice with its votes. */
  | { type: "voteResolved"; tallies: PlaytestTally[] }
  /** A clash: `seat` clashed with `with`; the mana values are `null` for an empty library, and
   *  `result` is `seat`'s. */
  | {
      type: "clashed";
      seat: PlaytestPlayer;
      with: PlaytestPlayer;
      manaValue: number | null;
      theirManaValue: number | null;
      result: PlaytestClash;
    }
  /** A player will take an extra turn. */
  | { type: "extraTurn"; seat: PlaytestPlayer }
  | { type: "chose"; what: string }
  | { type: "eliminated"; seat: PlaytestPlayer }
  | { type: "gameOver"; winner: PlaytestPlayer | null };

/** Why the rules moved a card (`removed`). */
export type PlaytestRemoval = "destroyed" | "sacrificed" | "cycled" | "discarded";

/** A count a player has (`playerCounters`). */
export type PlaytestPlayerCounter = "poison" | "energy" | "experience" | "rad" | "ticket" | "speed";

/** How a clash came out for the player who clashed (`clashed`). */
export type PlaytestClash = "won" | "lost" | "tied";

/** One choice of a vote and how many voted for it (`voteResolved`). */
export interface PlaytestTally {
  choice: string;
  votes: number;
}

/** A designation a player takes (`became`). */
export type PlaytestDesignation = "monarch" | "initiative" | "cityBlessing" | "ringTempted";

export interface PlaytestStep {
  view: PlaytestView;
  /** Everything, in order — the frames' facts included. */
  happened: PlaytestHappened[];
  /**
   * The table after each thing worth showing on the way (an opponent's land, cast, attack or
   * block, a spell resolving, combat damage), oldest first, for the page to replay before it
   * settles on `view`. Every frame's stage is `watching`.
   */
  frames: PlaytestFrame[];
}

export interface PlaytestFrame {
  view: PlaytestView;
  happened: PlaytestHappened[];
}

/** An opponent's deck for `playtestStart`: a deck and its `live` or `theory` variant. */
export interface PlaytestOpponent {
  deckId: number;
  variant: string;
}

/**
 * What the rules engine plays of a deck (issue #1078): `grimoire-play`'s `support.rs`. Its
 * different cards (two printings of one are one), and those phase.rs's parser reads only in part.
 */
export interface DeckSupport {
  cards: number;
  unsupported: UnsupportedCard[];
}

/**
 * One card of a deck the engine plays only in part: dealt and played as a body with a cost and a
 * type, with what `gaps` names doing nothing. A gap is phase's own coverage label —
 * `Effect:…`, `Keyword:…`, `Trigger:…` — and the page words it (`features/playtesting/support.ts`).
 */
export interface UnsupportedCard {
  /** The first printing's Scryfall id, for its picture. */
  cardId: string;
  name: string;
  /** Copies in the deck, every printing together. */
  quantity: number;
  commander: boolean;
  gaps: string[];
}

/**
 * One opponent seat of a lobby game, in turn order after the host: a guest of the lobby (`peer`,
 * the others `null`), who plays the deck they sent with `lobbyDeck`, or one of the host's own
 * decks played by the AI (`deckId` and `variant`, `peer` `null`).
 */
export interface LobbyGameSeat {
  peer: string | null;
  deckId: number | null;
  variant: DeckVariant | null;
}

/** What a guest of a lobby game is sent (`lobby:game`): its own seat's step, and the table. */
export interface GuestGame {
  /** From the guest's own seat: it is `you`, the others are its opponents in turn order after
   *  it. `frames` is always empty — a replay is the host's board's alone. */
  step: PlaytestStep;
  /** The opponents' names in the order of the step's `view.opponents`: a person's lobby name,
   *  or an AI seat's deck name. */
  names: string[];
  /** The guest's own deck's name. */
  deck: string;
  /** The first step of a deal (a fresh log); `false` for every later step, and a resend. */
  dealt: boolean;
}

/** A step of the host's game that a guest's action moved (or the AI, in a guest's seat handed
 *  to it), pushed to the host's board as `playtest:step`. `game` is the name the host dealt it
 *  under. */
export interface HostStep {
  game: number;
  step: PlaytestStep;
}

/** The playtest commands — spread into `ipc` by `../ipc.ts`. */
export const playtestCommands = {
  /**
   * A new game: the reader's deck as it stands in `variant` against each of `opponents` (one for a
   * duel, three for a four-player game), each played by the AI at `difficulty` — or, with **no
   * opponents, against the goldfish** (`difficulty` unused; the reader plays first). Answers at
   * the reader's opening hand (or the first thing the reader decides). `seed` is the shuffle and
   * the coin flip; `first`, who takes the first turn (issue #1751) — the coin flip when left out. `game` is the page's name for this game, fresh per deal, which every later call
   * for it carries: the host acts on and ends only the game named, so a board that has gone never
   * touches the one that replaced it (issue #1141).
   */
  playtestStart: (
    game: number,
    deckId: number,
    variant: string,
    opponents: PlaytestOpponent[],
    difficulty: PlaytestDifficulty,
    seed: number,
    first: PlaytestFirst = "random",
  ) =>
    invoke<PlaytestStep>("playtest_start", {
      game,
      deckId,
      variant,
      opponents,
      difficulty,
      seed,
      first,
    }),
  /**
   * One action on `game`, and everything the opponent does after it until the reader next decides.
   * Rejects with one sentence and leaves the game as it was — and refuses a game since replaced.
   */
  playtestAct: (game: number, action: PlaytestAction) =>
    invoke<PlaytestStep>("playtest_act", { game, action }),
  /** Put `game` away, even mid-action; a newer game is left be. Never rejects in a way worth
   *  showing. */
  playtestEnd: (game: number) => invoke<void>("playtest_end", { game }),
  /**
   * What the rules engine plays of `deckId` as it stands in `variant` (issue #1078). Each card is
   * parsed once per window, so asking about every deck costs each shared card once.
   */
  playtestSupport: (deckId: number, variant: string) =>
    invoke<DeckSupport>("playtest_support", { deckId, variant }),

  /**
   * A guest's deck for the lobby game, sent to the host — again on every new pick. Answers the
   * deck's name, which the host's room shows beside the guest (`LobbyPeer.deck`).
   */
  lobbyDeck: (deckId: number, variant: DeckVariant) =>
    invoke<string>("lobby_deck", { deckId, variant }),
  /**
   * The host deals a lobby game: its own deck against `seats`, the opponents in turn order after
   * it — one for a duel, three for a four-player game, at least one of them a guest who has sent a
   * deck. Answers the host's step, as `playtestStart` does; the host then acts with `playtestAct`
   * on `game` and puts it away with `playtestEnd`. `difficulty` is the AI seats'.
   */
  lobbyGameStart: (
    game: number,
    deckId: number,
    variant: DeckVariant,
    seats: LobbyGameSeat[],
    difficulty: PlaytestDifficulty,
    seed: number,
  ) => invoke<PlaytestStep>("lobby_game_start", { game, deckId, variant, seats, difficulty, seed }),
  /** A guest's action, sent to the host. The answer arrives as `lobby:game`; a refusal as
   *  `lobby:refused`, in the engine's sentence. */
  lobbyAct: (action: PlaytestAction) => invoke<void>("lobby_act", { action }),
  /** A guest's step of the lobby game. */
  onLobbyGame: (cb: (game: GuestGame) => void): Unlisten =>
    core.listen<GuestGame>("lobby:game", cb),
  /** The host refused a guest's action: one sentence. */
  onLobbyRefused: (cb: (reason: string) => void): Unlisten =>
    core.listen<string>("lobby:refused", cb),
  /** The host's own game moved on a guest's action (or the AI's, in a guest's seat). */
  onPlaytestStep: (cb: (step: HostStep) => void): Unlisten =>
    core.listen<HostStep>("playtest:step", cb),
};
