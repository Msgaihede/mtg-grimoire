/**
 * The game table's shared pieces: a card, its lane, counters and effects, a place a card can be put, a
 * seat, the opening hand's mulligan, a token on offer and a seat's mana — what every board on
 * phase.rs's rules engine (`crates/grimoire-play`, linked by the desktop host alone) draws a
 * table from. The game itself, its actions and its facts, is `./playtest.ts`.
 *
 * **A domain of `../ipc.ts`** like the others, and read through `@/lib/ipc` only. The shapes are
 * `grimoire-play`'s `view.rs`, held field for field by `ipc.test.ts`. It has no commands of its
 * own: a game is played through `playtestStart`, `playtestAct` and `playtestEnd`, the goldfish
 * included.
 */

/** Where a permanent sits: creatures toward the opponent; lands left and the rest right behind. */
export type GameLane = "creature" | "land" | "other";

/** Where a card can be put. The library is two places, its top and its bottom. */
export type GamePlace =
  "hand" | "battlefield" | "graveyard" | "exile" | "command" | "libraryTop" | "libraryBottom";

/** A side of the table: the reader's, or the opponents' (a stop's side). */
export type GameSeat = "you" | "opponent";

/**
 * Which of a card's characteristics an effect changes: CR 613.1's layers, layer 7's P/T effects
 * told apart — set (7a–b), raised or lowered (7c), switched (7d).
 */
export type GameEffectKind =
  "copy" | "control" | "text" | "type" | "color" | "ability" | "setPt" | "modifyPt" | "switchPt";

/**
 * One type of mana, a column of the mana table: WUBRG and then colorless, {@link ManaByType}'s
 * fields by name. What the sandbox adds to or takes from the reader's pool (`mana`, issue #1723).
 */
export type GameManaKind = "white" | "blue" | "black" | "red" | "green" | "colorless";

/** A seat's mana by type (issue #1002). Every seat's, the reader's and each opponent's. */
export interface ManaTable {
  /**
   * The most of each type the untapped permanents could make now. Every source that can make a
   * type counts toward it, so a dual land is in two rows and the rows sum to more than `manaOpen`.
   */
  open: ManaByType;
  /** The mana already in the pool, made and not yet spent. */
  floating: ManaByType;
}

/** One count per type of mana: WUBRG, then colorless. */
export interface ManaByType {
  white: number;
  blue: number;
  black: number;
  red: number;
  green: number;
  colorless: number;
}

export interface MulliganView {
  mulligans: number;
  /** How many cards keeping this hand puts on the bottom. */
  bottom: number;
  freeFirst: boolean;
  /**
   * The lands in the reader's library: a count, never the cards, whose order the reader may not
   * know (CR 401.2) — `libraryCards` is sent only while the sandbox is on.
   */
  libraryLands: number;
}

export interface GameCard {
  /**
   * The engine's object id. **A new one whenever the card changes zone** (CR 400.7), so hold it
   * only as long as the view it came from.
   */
  id: number;
  /** The printing to draw it by; `null` for a token the engine has no picture for. */
  cardId: string | null;
  /**
   * Which side of that printing it shows (CR 712), as `cardImageUrl` takes it: 0 the front, 1 the
   * back — a permanent that transformed, a modal double-faced card cast or played by its back.
   */
  face: number;
  name: string;
  typeLine: string;
  lane: GameLane;
  manaValue: number;
  isLand: boolean;
  isToken: boolean;
  isCommander: boolean;
  tapped: boolean;
  counters: CardCounter[];
  /**
   * The continuous effects changing it now, one per source and kind — the board's chips beside
   * the counters (issue #1327). A permanent's own statics on itself are not among them.
   */
  effects: CardEffect[];
  power: number | null;
  toughness: number | null;
  /**
   * The printed P/T, before counters and effects — what `power` and `toughness` are measured
   * against to mark a change. `null` for a non-creature, and for a creature with none printed.
   */
  basePower: number | null;
  baseToughness: number | null;
  /** Commander tax in generic mana; 0 for anything else. */
  tax: number;
  /**
   * The permanent this Aura, Equipment or Fortification is attached to, by its `id` — whoever
   * controls it. `null` for anything unattached, off the battlefield, or attached to a player.
   */
  attachedTo: number | null;
  /** In exile and foretold (CR 702.143): cast later, for its foretell cost, by a `play`. */
  foretold: boolean;
  /**
   * Face down (CR 708): a morph, manifest or cloak, a face-down spell, a foretold or hideaway card
   * in exile. One the reader may look at (their own, CR 708.5) carries its real `name` and
   * printing; one they may not has an empty `name` and no `cardId`, and is drawn as a card back.
   */
  faceDown: boolean;
  /** The damage marked on it this turn (CR 120.6); 0 off the battlefield. */
  damage: number;
  /** Summoning sick (CR 302.6): a creature that can neither attack nor pay `{T}` yet. */
  sick: boolean;
  /** Phased out (CR 702.26): treated as though it does not exist until it phases in. */
  phasedOut: boolean;
  /** A Class's level (CR 716); `null` for anything but a Class. */
  classLevel: number | null;
  /** What was chosen for it as it entered or resolved, in the engine's word: a color, a creature
   *  type, a card name (Cavern of Souls, Pithing Needle). */
  chosen: string[];
  /** The rules' marks on it that are neither counters nor effects. */
  marks: GameCardMark[];
  /** The rules let the reader foretell this hand card now (their turn, {2} to pay). */
  canForetell: boolean;
  /** The rules let the reader activate one of this card's abilities now (CR 602.1): a
   *  permanent's (theirs, or an opponent's "any player may activate"), cycling, channel or
   *  ninjutsu from the hand (issue #1431), unearth from the graveyard (issue #1714), plot from the
   *  library's top — an `activate` of it. */
  canActivate: boolean;
  /** The rules let the reader cast or play this card from where it is now — the hand, the command
   *  zone, a graveyard, exile, or a library's top (Future Sight, Mystic Forge) — a `play`. */
  castable: boolean;
  /** The rules let the reader tap this battlefield permanent for mana now (CR 605.3a): one of
   *  theirs with a mana ability, a land's `{T}` above all — a `tapForMana`, sandbox or not. */
  canTapForMana: boolean;
  /**
   * What the rules engine does not play of the face shown: phase's coverage labels, as
   * `DeckSupport`'s cards carry them (`gapWords` puts them in words). Empty for a face played in
   * full and for a token. The board marks a card with any (issue #1093).
   */
  gaps: string[];
}

/** A mark the rules put on a permanent that is neither a counter nor an effect. */
export type GameCardMark =
  "goaded" | "monstrous" | "renowned" | "saddled" | "suspected" | "ringBearer";

export interface CardCounter {
  /** As a reader names it: `+1/+1`, `loyalty`, `charge`. */
  kind: string;
  count: number;
}

/**
 * One source's continuous effect on a card (issue #1327): what it changes and which card it is
 * from. Facts only — `effects.ts` (the playtesting table's) puts them in words.
 */
export interface CardEffect {
  kind: GameEffectKind;
  /** The card it is from, by name — the spell's or ability's source as the engine noted it. */
  source: string;
  /** What it gives, as the engine names it: types and subtypes, colors, keywords. */
  gained: string[];
  /** What it takes away, named the same way. */
  lost: string[];
  /** It takes away all the card's abilities (Humility, Turn to Frog). */
  losesAbilities: boolean;
  /** The text of each non-keyword ability it grants, `~` standing for the card itself. */
  abilities: string[];
  /**
   * `modifyPt`: what it adds (+3/+3 is 3 and 3); `setPt`: what it sets. `null` for an axis it
   * leaves alone or works out as the game goes (+X/+X).
   */
  power: number | null;
  toughness: number | null;
}

export interface TokenOffer {
  /** phase's preset id, which `createToken` takes back. */
  preset: string;
  name: string;
  /** The deck's card that makes it, or empty for a token the reader added to the deck by hand. */
  source: string;
  /** The printing the reader set for the token in the deck, or else phase's preset's. */
  cardId: string | null;
}
