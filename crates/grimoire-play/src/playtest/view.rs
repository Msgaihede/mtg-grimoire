//! What the board is told: the game as the reader sees it from their seat, and what an action
//! (theirs, an opponent's, the engine's) did — against the goldfish or against the AI alike.
//!
//! **Facts, not sentences**: the page writes the log (`features/playtesting/play/log.ts`).
//! Mirrored by hand in `packages/ui/lib/ipc/playtest.ts`, held field for field by `ipc.test.ts`.
//! The card, its lane, its counters, the places a card can be put and the stops' two sides are the
//! table's shared types (`crate::view`). A player is a `PlaytestPlayer` rather than a `Seat`: a
//! game may have up to three opponents (issue #994), and a fact says which.
//!
//! **What the reader may not see is not sent.** An opponent's hand and library are counts, never
//! cards; a card an opponent draws is "drew a card" with no name.
//!
//! **Every view is from one seat** (issue #1419): in a lobby's game each person at the table is
//! sent the view from their own, so a guest is `you` in theirs and the host an opponent. The
//! players are named from that seat, the others in turn order after it.

use serde::{Deserialize, Serialize};

use crate::view::{GameCard, ManaKind, ManaTable, MulliganView, Place, Seat, TokenOffer};

/// A player at the table, from the reader's seat: the reader, or one of up to three opponents in
/// turn order after them. On the wire `"you"`, `"opponent"`, `"opponent2"` and `"opponent3"`, so a
/// duel's players are spelled as the goldfish's `Seat`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestPlayer {
    You,
    Opponent,
    Opponent2,
    Opponent3,
}

impl PlaytestPlayer {
    /// Every player, the reader first: index `n` is `n` seats after the reader's, in turn order —
    /// the engine's `PlayerId(n)` for the host, whose seat is `PlayerId(0)`.
    pub const ALL: [PlaytestPlayer; 4] = [
        PlaytestPlayer::You,
        PlaytestPlayer::Opponent,
        PlaytestPlayer::Opponent2,
        PlaytestPlayer::Opponent3,
    ];

    /// How many seats after the reader's this player sits, in turn order.
    pub fn index(self) -> u8 {
        self as u8
    }

    /// The stops' side: the reader's own turn, or an opponent's.
    pub fn side(self) -> Seat {
        if self == PlaytestPlayer::You {
            Seat::You
        } else {
            Seat::Opponent
        }
    }
}

/// The whole table after an action, from the reader's seat.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestView {
    /// What the game is waiting on the reader for — the board's mode.
    pub stage: PlaytestStage,
    /// The game's turn number, both seats' turns counted, from 1. 0 during the opening hands.
    pub turn: u32,
    /// Whose turn it is.
    pub active: PlaytestPlayer,
    /// Who played first (the seed's coin flip).
    pub started: PlaytestPlayer,
    pub phase: PlaytestPhase,
    /// The step within `phase`, for the steps a player gets priority in (`None` in the untap step,
    /// at the end of combat and in cleanup) — the stops' names for them.
    pub step: Option<PlaytestStopStep>,
    /// Present while the reader's opening hand is being decided.
    pub mulligan: Option<MulliganView>,
    pub you: PlaytestSeat,
    /// Each opponent's side, in turn order after the reader: one in a duel, three in a
    /// four-player game. `hand` and `library_cards` are always empty: their counts are what the
    /// reader may know.
    pub opponents: Vec<PlaytestSeat>,
    /// The creatures in combat right now, both seats', while a combat is on.
    pub combat: Option<PlaytestCombat>,
    /// Present in `Stage::Attack`: which of the reader's creatures may attack.
    pub attack: Option<PlaytestAttack>,
    /// Present in `Stage::Block`: which of the reader's creatures may block, and what each may
    /// block.
    pub block: Option<PlaytestBlock>,
    /// Present in `Stage::Prompt`: the question the engine is asking the reader.
    pub prompt: Option<PlaytestPrompt>,
    /// Spells and abilities waiting to resolve, the top **first**.
    pub stack: Vec<PlaytestStackItem>,
    /// Present in `Stage::Over`: who won, or `None` for a draw — and `None` too when the reader is
    /// out of a game the others play on (`you.out`), which the reader has lost.
    pub winner: Option<PlaytestPlayer>,
    /// The tokens the reader's deck makes, for the game menu's "Create a token".
    pub tokens: Vec<TokenOffer>,
    /// The steps the reader asked to be stopped at (the game menu's stops), as `setStops` set
    /// them.
    pub stops: Vec<PlaytestStop>,
    /// The reader is ending the turn (`endTurn`): until it changes, the game stops only to block
    /// or to answer a question.
    pub ending_turn: bool,
    /// The sandbox is on (`setSandbox`): the reader's hand may change the game outside the rules
    /// — move, tap, counters, tokens, draws, life totals — on their own cards and on every card
    /// the table shows, and a card the rules cannot play is put down unpaid. On from the start
    /// against the goldfish, off against the AI.
    pub sandbox: bool,
    /// The reader holds priority over their own spells and abilities (`setHold`, issue #1751):
    /// one of theirs on top of the stack stops them, when they could respond, as an opponent's
    /// does. Off at the start of every game.
    pub hold: bool,
    /// The opponent is the goldfish: one seat that keeps its hand, passes every priority and
    /// never attacks or blocks, and that — like the reader — cannot lose (its `dead_on` says when
    /// it would have). The game is never `Over`.
    pub goldfish: bool,
    /// A Commander game's commander damage at which a player loses (CR 704.6c): 21. `None` in a
    /// game without a commander, where commander damage is not counted.
    pub commander_damage_lethal: Option<u32>,
    /// The reader's last action can be taken back (`PlaytestAction::Undo`), with all the opponent
    /// did after it. Never in a replay frame.
    pub can_undo: bool,
    /// An undone action can be taken again (`PlaytestAction::Redo`). Never in a replay frame.
    pub can_redo: bool,
    /// A game with other people at the table, over a lobby (issue #1419): nothing is taken back
    /// (`can_undo` and `can_redo` stay false) and the sandbox stays off.
    pub lobby: bool,
    /// In `Stage::Waiting`, the person the game waits on; `None` at every other stage.
    pub deciding: Option<PlaytestPlayer>,
    /// Day or night (CR 731), once a daybound or nightbound card has made it one; `None` before.
    pub day_night: Option<PlaytestDayNight>,
    /// On the reader's own turn, the lands they may still play this turn (CR 305.2) — 1 for
    /// the turn's land drop not yet made, more with an Azusa. `None` on another player's turn.
    pub lands_left: Option<u32>,
    /// The storm count (CR 702.40a), phase's `storm_count`: the copies the Storm trigger on the
    /// stack will make, or else the spells cast this turn — what a Storm spell cast now would
    /// copy. Table-wide and public.
    pub storm: u32,
    /// The turns to come, the current one first (phase's `turn_order`): a player twice in a row
    /// is an extra turn (CR 500.7), one missing a skipped turn. Empty in a game of two seats
    /// left in it, where whose turn is next is plain.
    pub turn_order: Vec<PlaytestPlayer>,
    /// The cards exiled with a permanent on the battlefield (CR 607.2a, phase's
    /// `linked_exile_ids`) — an Oblivion Ring's, a Banisher Priest's, an imprint or Hideaway
    /// card's — read off phase's projection for the reader's seat, so a face-down card is one
    /// the exile pile draws as its back.
    pub exiled_with: Vec<PlaytestExiledWith>,
    /// The rules' answers at the reader's priority (`main`, `respond`) that belong to no card —
    /// phase's own `source_object` is `None` — other than passing: a special action such as
    /// paying to end a Licid's effect (CR 116.2c, `EndContinuousEffect`), offered beside Pass and
    /// answered with `special`. Empty at every other stage and in a replay frame.
    pub specials: Vec<PlaytestOption>,
}

/// A permanent and the cards exiled with it (CR 607.2a): its ids in the exile piles, in the
/// order they were exiled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestExiledWith {
    pub source: u64,
    pub cards: Vec<u64>,
}

/// A condition on a player (phase's `player_status`): something that stops them doing what the
/// rules otherwise let them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCondition {
    pub kind: PlaytestConditionKind,
    /// The permanent imposing it, when the engine names one.
    pub source: Option<u64>,
    /// For `castOnlyFrom`, the zones the player may still cast from; empty otherwise.
    pub zones: Vec<Place>,
}

/// What a player is kept from (phase's `PlayerConditionKind`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestConditionKind {
    /// Can't win the game (CR 104.2b).
    CantWin,
    /// Can't gain life (CR 119.7).
    CantGainLife,
    /// Can't lose life (CR 119.8).
    CantLoseLife,
    /// Can't pay life (CR 118.3).
    CantPayLife,
    /// Can't cast spells (CR 101.2, Epic's CR 702.50b) — perhaps only some, as `source` says.
    CantCast,
    /// Can't activate abilities (CR 602.5) — perhaps mana abilities aside.
    CantActivate,
    /// May cast spells only from `zones` (CR 601.2a).
    CastOnlyFrom,
}

/// A fact of how a spell or ability on the stack was cast (phase's `StackPaidFactView`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PlaytestPaid {
    /// X was chosen as `value` (CR 107.3).
    X { value: u32 },
    /// The amount of mana spent to cast it.
    ManaSpent { amount: u32 },
    /// The colours of mana spent to cast it (Converge, Sunburst).
    ColorsSpent { distinct: u32 },
    /// Kicked, `count` times (CR 702.33).
    Kicked { count: u32 },
    /// An additional cost was paid (CR 601.2b).
    AdditionalCost,
    /// Cast another way — `variant` is phase's name for it (`Flashback`, `Evoke`, `Overload`…).
    Variant { variant: String },
    /// Convoked with `count` creatures (CR 702.51).
    Convoked { count: u32 },
}

/// It is day or night (CR 731).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestDayNight {
    Day,
    Night,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestStage {
    /// The reader's opening hand: keep it, or mulligan.
    Mulligan,
    /// The reader's main phase with nothing on the stack: play, cast, activate, or pass on.
    Main,
    /// The reader's declare-attackers step.
    Attack,
    /// The reader is the defending player: declare blockers.
    Block,
    /// The reader has priority with something to answer: the opponent's spell or ability on the
    /// stack, combat after attackers or after blockers, or a step the reader asked to stop at —
    /// and an instant or an ability they could use. Pass, or play something.
    Respond,
    /// The engine asks the reader something: a target, a mode, a "may", a card to discard.
    Prompt,
    /// In a lobby's game: another person at the table is deciding (`deciding` says who). The board
    /// shows the game and offers nothing; the stops may still be set.
    Waiting,
    /// Only in a replay frame (`PlaytestFrame`): the game is moving on by itself — the
    /// opponent's turn, a spell resolving, combat damage — and the board watches.
    Watching,
    /// The game is over (`winner` says how).
    Over,
}

/// The turn's phase, coarse: the board shows where the turn is, not every step of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestPhase {
    /// Untap, upkeep and draw.
    Beginning,
    /// The precombat main phase.
    Main1,
    Combat,
    /// The postcombat main phase.
    Main2,
    /// The end step and cleanup.
    Ending,
}

/// One seat's side of the table.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestSeat {
    /// Whose side it is.
    pub player: PlaytestPlayer,
    /// This player has lost and left the game (CR 800.4a), which the others play on without them.
    pub out: bool,
    pub life: i32,
    pub poison: u32,
    /// The reader's hand. For an opponent, the cards of their hand the reader may see — revealed
    /// (Telepathy, "reveal your hand"), or known since the reader last saw them (Thoughtseize,
    /// Peek), as phase's own projection for the reader's seat says — and `hand_count` all of them.
    pub hand: Vec<GameCard>,
    pub hand_count: u32,
    pub battlefield: Vec<GameCard>,
    /// Oldest first: the last is the top of the graveyard.
    pub graveyard: Vec<GameCard>,
    pub exile: Vec<GameCard>,
    /// This seat's commanders while they are in the command zone.
    pub command: Vec<GameCard>,
    /// This seat's emblems (CR 114), oldest first: in the command zone for the rest of the game,
    /// and never a card in it. Never the session's own — the goldfish's rules emblems, the
    /// sandbox's free cast's.
    pub emblems: Vec<PlaytestEmblem>,
    pub library: u32,
    /// The reader's library, **top first**, for the sandbox's look and search — sent only while
    /// the sandbox is on (CR 401.2 hides a library's order from its owner too, issue #1749);
    /// empty for the opponent.
    pub library_cards: Vec<GameCard>,
    /// The top card of this seat's library when the reader may see it (CR 401.5, issue #1722):
    /// revealed to everyone (Courser of Kruphix, "play with the top card of your library revealed"), or the
    /// reader's own that they may look at any time (Future Sight, Bolas's Citadel). `castable`
    /// and `can_activate` say what the rules let the reader do with it there. `None` while it is
    /// hidden, as phase's own projection for the reader's seat has it.
    pub library_top: Option<GameCard>,
    /// `library_top` is revealed to every player, rather than looked at by the reader alone.
    pub library_top_revealed: bool,
    /// What this seat's untapped permanents could make right now (phase's `max_mana_yield`).
    pub mana_open: u32,
    /// The same open mana by type, and what is floating in the pool (`crate::view::ManaTable`).
    pub mana: ManaTable,
    /// The commander damage this player has been dealt (CR 903.10a): one entry a commander, so a
    /// pair of partners is two, in the order the engine first counted them. Only combat damage
    /// counts, and only once a commander has dealt some; empty outside a Commander game.
    pub commander_damage: Vec<PlaytestCommanderDamage>,
    /// The goldfish's, which cannot lose: the reader's own turn, from 1, on which this player
    /// first would have lost — their life at 0 or less, or one commander's damage to them at the
    /// view's `commander_damage_lethal` — the board's "dead on your turn 5", and `None` again once
    /// neither holds. Always `None` for a player who can lose.
    pub dead_on: Option<u32>,
    /// Energy counters (CR 122.1, 107.14).
    pub energy: u32,
    /// Experience counters (CR 122.1).
    pub experience: u32,
    /// Rad counters (CR 122.1).
    pub rad: u32,
    /// Ticket counters (CR 122.1).
    pub tickets: u32,
    /// Speed (CR 702.179), once this player has any; `None` before.
    pub speed: Option<u8>,
    /// This player is the monarch (CR 724).
    pub monarch: bool,
    /// This player has the initiative (CR 725).
    pub initiative: bool,
    /// This player has the city's blessing (CR 702.131).
    pub city_blessing: bool,
    /// How many times the Ring has tempted this player (CR 701.54); 0 for never.
    pub ring: u8,
    /// The dungeon this player is in, and the room their venture marker is on (CR 309).
    pub dungeon: Option<PlaytestDungeon>,
    /// The ids of the permanents on the battlefield attached to this player — a Curse, an Aura
    /// that enchants a player (CR 303.4).
    pub enchanted_by: Vec<u64>,
    /// What this player is kept from (phase's `player_status`): can't gain life, can't cast
    /// spells and the like.
    pub conditions: Vec<PlaytestCondition>,
    /// This player's companion while it is still outside the game (CR 702.139a): revealed, so
    /// public to every seat, from the reveal until it is put into a hand or an effect brings it
    /// in. `None` for a player who revealed none, and once it is in the game.
    pub companion: Option<PlaytestCompanion>,
}

/// A revealed companion outside the game (CR 702.139a).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCompanion {
    pub name: String,
    /// The deck's printing of it, for its picture.
    pub card_id: Option<String>,
    /// The rules offer the reader its special action now — {3} to put it into their hand, in
    /// their main phase with the stack empty (CR 702.139c): a `CompanionToHand`. Only ever on the
    /// reader's own seat.
    pub to_hand: bool,
}

/// A player's place in a dungeon (CR 309): its name and the room the venture marker is on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestDungeon {
    pub name: String,
    pub room: String,
    /// The room's words, as the dungeon prints them.
    pub room_text: String,
}

/// An emblem (CR 114): neither a card nor a permanent, it cannot be removed, and its abilities
/// work from the command zone for the rest of the game (CR 114.4). The engine applies them; the
/// board only shows them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestEmblem {
    pub id: u64,
    /// The card that made it — `Sorin, Lord of Innistrad` — as it was when it did. `None` for an
    /// emblem the engine made with no card behind it.
    pub source: Option<String>,
    /// The printing to draw it by: the emblem the deck keeps for its source among its Tokens &
    /// Emblems. `None` when it keeps none, and the board draws its words.
    pub card_id: Option<String>,
    /// Its abilities' words, as the engine gives them, one a row.
    pub text: Vec<String>,
}

/// One commander's combat damage to one player over the game (CR 903.10a). At the view's
/// `commander_damage_lethal` the player loses (CR 704.6c), unless something says they can't.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCommanderDamage {
    /// The commander's id: the card the table shows wherever it is now.
    pub id: u64,
    pub name: String,
    pub card_id: Option<String>,
    /// The side of that printing it shows, as `GameCard::face`.
    #[serde(default)]
    pub face: u8,
    /// Whose commander it is.
    pub player: PlaytestPlayer,
    pub damage: u32,
}

/// The creatures in combat: each attacker and what it attacks, and each block.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCombat {
    /// Every attacker, whichever seat attacks.
    pub attacks: Vec<PlaytestAttackPair>,
    pub blocks: Vec<PlaytestBlockPair>,
}

/// One attacker and what it attacks: `target` is a planeswalker's or a battle's id, or `None` for
/// a player — `player`, the one it attacks. In the view `player` is always given for an attack on
/// a player; from the reader, `None` is the first opponent the creature can attack.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestAttackPair {
    pub attacker: u64,
    pub target: Option<u64>,
    #[serde(default)]
    pub player: Option<PlaytestPlayer>,
}

/// One blocker on one attacker.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestBlockPair {
    pub blocker: u64,
    pub attacker: u64,
}

/// The reader's declare-attackers step.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestAttack {
    /// The reader's creatures that can attack, and what each can attack.
    pub attackers: Vec<PlaytestAttacker>,
    /// The planeswalkers and battles any of them can attack, to name them.
    pub targets: Vec<PlaytestCardRef>,
}

/// One creature that can attack.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestAttacker {
    pub id: u64,
    /// The players it can attack.
    pub players: Vec<PlaytestPlayer>,
    /// The planeswalkers and battles it can attack.
    pub targets: Vec<u64>,
}

/// The reader's declare-blockers step.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestBlock {
    pub blockers: Vec<PlaytestBlocker>,
}

/// One of the reader's creatures that can block, and the attackers it can block.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestBlocker {
    pub id: u64,
    pub attackers: Vec<u64>,
}

/// A question the engine asks the reader, as the choices it would accept.
///
/// **Generic on purpose.** phase's engine has well over a hundred kinds of question, and each
/// one's answers are its legal actions — so a prompt is the kind (phase's `WaitingFor` variant
/// name, which the page puts in words) and its options, each an answer named by the facts in
/// it: the cards and players it points at, a number, a yes or no. When there are none the page
/// can draw, `auto` still answers it: the engine's own AI chooses for the reader.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestPrompt {
    /// phase's name for the question: `TargetSelection`, `ModeChoice`, `DiscardChoice`… — or
    /// `CastChoice` / `AbilityChoice` for the board's own "which way to cast or activate this".
    pub kind: String,
    /// The card the question is about — the spell being cast, the ability's source — when
    /// there is one.
    pub source: Option<String>,
    /// The words of the ability the question is about, when the question names one: a trigger
    /// whose targets are being chosen. Two of one card's triggers are told apart by these.
    pub source_text: Option<String>,
    /// What set off the trigger the question is about, when it is one.
    pub cause: Option<PlaytestCause>,
    pub options: Vec<PlaytestOption>,
    /// The question came out of the reader's own cast or activation, which `cancel` takes back.
    pub cancellable: bool,
    /// Present when the answer is a set of cards — scry, surveil, a discard, a search — which
    /// `options` cannot list (the engine offers only a few of the sets). `pickCards` answers it.
    pub pick: Option<PlaytestPick>,
    /// The keyword the question is about, when the engine names one: the alternative cost a cast
    /// may be paid with (`Overload`, `Evoke`, `Bestow`…), whose answers are `Normal` and
    /// `Alternative`.
    pub keyword: Option<String>,
    /// Present when the question is how the reader's attacker divides its combat damage among the
    /// creatures blocking it (`AssignCombatDamage`, CR 510.1c; issue #1448), which `options`
    /// cannot list (the engine offers only its own split). `assignDamage` answers it.
    pub damage: Option<PlaytestDamage>,
    /// Cards the question shows the reader without asking for them: the card they looked at
    /// ("look at the top card of your library; you may reveal it"), a cascade's or a discover's
    /// hit, a pile to choose (Fact or Fiction).
    pub shown: Vec<PlaytestCardRef>,
    /// Present when the question is how to divide an amount — damage, counters — among targets
    /// (`DistributeAmong`, CR 601.2d), which `options` cannot list (the engine offers an even
    /// split and one more). `distribute` answers it.
    pub distribute: Option<PlaytestDistribute>,
    /// The question is to name something — a card, a creature type — and any legal word may be
    /// answered, not only the options listed (`name`).
    pub name_entry: bool,
    /// Present when the question is how many counters of each kind to remove from a card (or from
    /// among several), or to move from one onto which permanents (`RemoveCountersChoice`, `MoveCountersDistribution` —
    /// Rhys the Evermore, Tetravus; CR 107.1c, 122.5), which `options` cannot list (the engine
    /// offers only the extremes). `moveCounters` answers it.
    pub counters: Option<PlaytestCounters>,
    /// Present when the question is the order to put the reader's triggers on the stack
    /// (`OrderTriggers`, CR 603.3b) and the engine lists only some orders — every order up to
    /// four triggers, only as they are and reversed past that. The abilities, in the engine's
    /// order; `orderTriggers` answers it with a permutation of their indices.
    pub triggers: Option<Vec<PlaytestCardRef>>,
    /// Present when the question is which of several coin flips to keep, or which die rolls to
    /// ignore (`CoinFlipKeepChoice`, `DieKeepChoice` — Krark's Thumb, CR 705.1; CR 706.6), which
    /// `options` lists only for some counts. `keepResults` answers it.
    pub results: Option<PlaytestResults>,
}

/// Counters of each kind to remove from a card or from among several, or to move from one onto
/// other permanents, as the reader chooses (CR 107.1c).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCounters {
    /// Each kind of counter that may be taken, card by card.
    pub kinds: Vec<PlaytestCounterKind>,
    /// Where the counters may go, for a move; empty for a removal.
    pub destinations: Vec<PlaytestCardRef>,
    /// The most counters that may be taken in all, across every kind ("remove up to three");
    /// `None` for any number.
    pub max_total: Option<u32>,
    /// The fewest that may be taken in all (CR 608.2d): zero for "any number" and "up to", the
    /// whole count for a printed one ("remove two counters").
    pub min_total: u32,
    /// The `options` index that declines the removal, when the reader may ("you may remove any
    /// number of counters from among …"). Not the same as taking none, which pays an optional
    /// cost with zero (CR 118.12). `choose` takes it.
    pub decline: Option<u32>,
}

/// One kind of counter on one card, and how many of it may be taken.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCounterKind {
    /// The card the counters are on.
    pub from: PlaytestCardRef,
    /// The kind's name as `CardCounter` gives it.
    pub kind: String,
    pub count: u32,
}

/// So many counters of one kind (`kind`, a `PlaytestCounters.kinds` name) taken off the card
/// `from`: removed, or moved onto the permanent `to`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCounterShare {
    pub from: u64,
    pub kind: String,
    pub to: Option<u64>,
    pub count: u32,
}

/// Coin flips or die rolls made for one instruction, of which the reader keeps some: `count` of
/// the coins are kept, or `count` of the dice are ignored (the rest stand).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestResults {
    /// Die rolls, whose `indices` name the rolls ignored; `false` for coin flips, whose `indices`
    /// name the flips kept.
    pub dice: bool,
    /// Each result, in order: a die's natural roll (CR 706.2), or a coin's 1 for heads (or won)
    /// and 0 for tails (or lost, CR 705.2).
    pub results: Vec<u32>,
    /// The indices that may be named — for dice, the rolls tied for the lowest (CR 706.6).
    pub eligible: Vec<u32>,
    /// How many indices the answer names, exactly.
    pub count: u32,
}

/// An amount to divide among targets as the reader chooses (CR 601.2d).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestDistribute {
    /// The amount to divide: all of it is divided.
    pub total: u32,
    /// What is divided, as the engine names it: `Damage`, `Counters`, `Life`…
    pub unit: String,
    pub targets: Vec<PlaytestDistributeTarget>,
}

/// One target an amount is divided among, and the least it may be given — 1 for a division made
/// as the spell is cast (CR 601.2d), 0 for one made as it resolves.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestDistributeTarget {
    pub card: Option<PlaytestCardRef>,
    pub player: Option<PlaytestPlayer>,
    pub min: u32,
}

/// So much of a divided amount to one target (`Distribute`): a card by `id`, or a `player`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestShare {
    pub id: Option<u64>,
    pub player: Option<PlaytestPlayer>,
    pub amount: u32,
}

/// An attacking creature's combat damage, to divide as its controller chooses among the creatures
/// blocking it (CR 510.1c) — and, with trample, past them to what it attacks, once each has been
/// assigned lethal damage (CR 702.19b).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestDamage {
    pub attacker: PlaytestCardRef,
    /// The damage to divide: all of it is assigned.
    pub total: u32,
    /// The blockers, in the engine's order.
    pub blockers: Vec<PlaytestDamageBlocker>,
    /// The attacker has trample: what is left once every blocker has lethal may go on to the
    /// player, planeswalker or battle it attacks (`excess`).
    pub trample: bool,
    /// The player the attacker attacks, or whose planeswalker or battle it attacks.
    pub defender: PlaytestPlayer,
    /// The planeswalker or battle it attacks, when it does not attack a player.
    pub target: Option<PlaytestCardRef>,
}

/// One creature blocking the attacker, and the damage that is lethal to it (1 against deathtouch,
/// CR 702.2c; less the damage already marked on it).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestDamageBlocker {
    pub card: PlaytestCardRef,
    pub lethal: u32,
}

/// So much of the attacker's damage to one blocker (`AssignDamage`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestDamageShare {
    pub blocker: u64,
    pub amount: u32,
}

/// A question whose answer is some of a set of cards.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestPick {
    pub purpose: PlaytestPickPurpose,
    /// The cards being looked at, in order (a scry's top first).
    pub cards: Vec<PlaytestCardRef>,
    /// The ids among them that may be picked.
    pub eligible: Vec<u64>,
    pub min: u32,
    pub max: u32,
    /// The order of the picked cards counts: a scry's or a surveil's picked cards are the ones
    /// kept on top, first picked on top.
    pub ordered: bool,
    /// The most the picked cards' power may add up to — each a creature's current power, its
    /// `GameCard.power` (Slaughter the Strong's "total power 4 or less", issue #1079). `None` for
    /// a pick bounded by its count alone.
    pub power_cap: Option<i32>,
    /// The least the picked cards' power must add up to — crewing a Vehicle or saddling a Mount
    /// (CR 702.122a, 702.171a): "tap any number of untapped creatures with total power N or
    /// more". `None` for a pick bounded by its count alone.
    pub power_min: Option<i32>,
    /// What each eligible card counts toward `power_min`, aligned with `eligible`: the engine's
    /// own reckoning ("as though its power were 2 greater", "using its toughness"). Empty for a
    /// pick that counts each card's `GameCard.power`.
    pub contributions: Vec<i32>,
    /// Where the cards lie, when they all lie in one place — the graveyard a cast is offered
    /// from (issue #1329). `None` for cards from several places, or from the stack.
    pub zone: Option<Place>,
    /// An `Order` pick that splits the cards between the top and the bottom of a library: the
    /// first `split` picked go on top, in the order picked, and the rest on the bottom, in the
    /// order picked. `None` for any other pick.
    pub split: Option<u32>,
}

/// What picking a card does, so the page can say it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestPickPurpose {
    /// The picked cards stay on top, in order; the rest go to the bottom.
    Scry,
    /// The picked cards stay on top, in order; the rest go to the graveyard.
    Surveil,
    /// The picked cards are discarded.
    Discard,
    /// The picked cards are the ones found.
    Search,
    /// The picked cards are kept; the rest go where the card says.
    Dig,
    /// The picked cards are revealed.
    Reveal,
    /// The picked cards are the targets.
    Targets,
    /// The picked cards are the ones chosen.
    Choose,
    /// The picked permanents are kept; the rest are sacrificed.
    Keep,
    /// The picked permanents are sacrificed — "each player sacrifices six creatures" (issue
    /// #1416).
    Sacrifice,
    /// The picked card is cast — "you may cast a spell from among them" (issue #1329).
    Cast,
    /// Every card is picked, and the order picked is the order they are put — on the bottom of
    /// a library "in any order", or split between its top and bottom (`split`).
    Order,
    /// The picked cards pay a cost: sacrificed, discarded, exiled, tapped or returned.
    Pay,
    /// The picked cards are one pile, the rest the other (CR 700.3 — Fact or Fiction).
    Pile,
    /// The picked cards are brought in from outside the game (CR 400.11): a wish's sideboard
    /// card, the revealed companion, or Karn's face-up exiled card (issue #1744). A card that is
    /// not in the game has no object: its id is one the pick alone gives it (`OUTSIDE_IDS`).
    Outside,
    /// The picked creatures are tapped to crew the Vehicle (CR 702.122a).
    Crew,
    /// The picked creatures are tapped to saddle the Mount (CR 702.171a).
    Saddle,
    /// A search's finds split between two places (CR 701.23a, Cultivate — issue #1751): the
    /// picked cards go onto the battlefield, as the card says (tapped, for Cultivate), and the
    /// rest into the hand.
    Split,
}

/// A step the reader asked the game to stop at, on whose turn: the reader's own, or an
/// opponent's (`Seat::Opponent` stops on every opponent's turn).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestStop {
    pub seat: Seat,
    pub step: PlaytestStopStep,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestStopStep {
    Upkeep,
    Draw,
    Main1,
    BeginCombat,
    Attackers,
    Blockers,
    Damage,
    Main2,
    End,
}

/// One answer to a prompt, by the facts in it. Every field but `index` and `kind` may be empty.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestOption {
    /// What `choose` sends back.
    pub index: u32,
    /// phase's name for the answer: `ChooseTarget`, `SelectCards`, `DecideOptionalEffect`,
    /// `CastSpell`, `ActivateAbility`…
    pub kind: String,
    /// The cards the answer names, in order.
    pub cards: Vec<PlaytestCardRef>,
    /// The players the answer names.
    pub players: Vec<PlaytestPlayer>,
    /// A number the answer carries: X, a mode's index, an ability's index.
    pub number: Option<i64>,
    /// A yes or a no: accept the "may", pay the cost, put it on top.
    pub yes: Option<bool>,
    /// A named choice's own word, as the card prints it (a color, a creature type, a mode), or
    /// the card a special action is about, as the engine names it (`source_name`).
    pub label: Option<String>,
    /// What the answer costs, in mana symbols (`{1}{W}`), when the answer names a cost of its
    /// own — a special action's (CR 116.2c).
    pub cost: Option<String>,
}

/// A card an option names: its id (which the board lights up) and its name.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCardRef {
    pub id: u64,
    pub name: String,
    pub card_id: Option<String>,
    /// The side of that printing it shows, as `GameCard::face`.
    #[serde(default)]
    pub face: u8,
    /// Present when the ref stands for one of the card's abilities rather than the card: a
    /// trigger to put in order, a replacement effect to choose — the ability's words, as the
    /// engine gives them.
    pub text: Option<String>,
    /// For a trigger: what set it off. Two triggers of one ability are told apart by it — one
    /// Soul Warden's two triggers, for two creatures entering.
    pub cause: Option<PlaytestCause>,
}

/// What set a trigger off, as the event that did names it: the card it is about and the player.
/// A card the reader may not see (in an opponent's hand or library) has neither id nor name.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestCause {
    /// phase's name for the event: `ZoneChanged`, `SpellCast`, `DamageDealt`, `CardDrawn`…
    pub event: String,
    pub id: Option<u64>,
    pub name: Option<String>,
    pub player: Option<PlaytestPlayer>,
}

/// One spell or ability on the stack.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestStackItem {
    pub id: u64,
    /// The spell, or the ability's source.
    pub name: String,
    pub card_id: Option<String>,
    /// The side of that printing it shows, as `GameCard::face`.
    #[serde(default)]
    pub face: u8,
    pub seat: PlaytestPlayer,
    /// An ability rather than a spell.
    pub ability: bool,
    /// An ability's words, as the engine gives them — two abilities of one card's name on the
    /// stack are told apart by these.
    pub text: Option<String>,
    /// A trigger's cause: what set it off.
    pub cause: Option<PlaytestCause>,
    /// The cards it targets that the table shows — a permanent, a card in a graveyard, in exile
    /// or in the command zone, another spell on the stack — in the order it chose them, for the
    /// board's targeting arrows (issue #1071). A target the reader may not see (in a hand or a
    /// library) is left out.
    pub targets: Vec<u64>,
    /// The players it targets.
    pub target_players: Vec<PlaytestPlayer>,
    /// The modes chosen for it (CR 700.2), in the engine's words, in the order they resolve.
    pub modes: Vec<String>,
    /// How it was cast: X, kicker, an additional cost, the mana spent (phase's paid facts).
    pub paid: Vec<PlaytestPaid>,
    /// Every event that set a trigger off, when one trigger stands for several at once ("one or
    /// more creatures die") — `cause` is the first. Empty for a spell.
    pub causes: Vec<PlaytestCause>,
    /// A copy of a spell (CR 707.10) — Storm's, a Twincast's — rather than a card being cast.
    pub copy: bool,
    /// The names of the cards revealed for it while it waits (phase's `stack_revealed_cards`,
    /// CR 701.20a) — a card revealed from a hand to pay for it, a card it revealed.
    pub revealed: Vec<String>,
}

/// Who takes the first turn (CR 103.1, issue #1751), as the setup page picked it: the seed's coin
/// flip, the reader on the play, or the reader on the draw — in a four-player game, then, the
/// seed picks which opponent starts. Against the goldfish the coin flip is the reader.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestFirst {
    #[default]
    Random,
    Play,
    Draw,
}

/// What the AI opponent plays like: phase's difficulty presets, from random to competitive.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Difficulty {
    VeryEasy,
    Easy,
    #[default]
    Medium,
    Hard,
    VeryHard,
}

/// Everything the board can ask of a game.
///
/// The rules — passing, attacking, blocking, answering the engine — and the sandbox: a hand on
/// the table that moves, taps and counts whatever it likes, refused while the sandbox is off
/// (`SetSandbox`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PlaytestAction {
    Mulligan,
    Keep {
        bottom: Vec<u64>,
    },
    /// A card from the hand or the command zone, by the rules: a land drop, or a cast paid from
    /// untapped mana. One way to do it is done; several are a `CastChoice` prompt; none is a
    /// refusal that says why (the sandbox's `move` still puts it down).
    Play {
        id: u64,
    },
    /// A permanent's activated ability, by the rules. One is activated; several are an
    /// `AbilityChoice` prompt.
    Activate {
        id: u64,
    },
    /// Foretell a hand card by the rules (CR 702.143a): the special action that pays {2} and
    /// exiles it face down, to be cast on a later turn for its foretell cost (a `Play` of it in
    /// exile). Only on the reader's turn; refused, saying why, when the rules do not offer it.
    Foretell {
        id: u64,
    },
    /// Put the reader's revealed companion into their hand by the rules (CR 702.139c): the
    /// special action, {3}, in their main phase with the stack empty, once a game. Refused,
    /// saying why, when the rules do not offer it (`PlaytestCompanion::to_hand`).
    CompanionToHand,
    /// Tap one of the reader's permanents for mana by the rules (CR 605.3a), sandbox or not: the
    /// reader picks which sources pay rather than the engine. The mana floats in their pool, and
    /// the next cast spends it first, until the step or phase ends (CR 500.4). One way is taken;
    /// several (a dual land's two colors) are a `ManaChoice` prompt; none is a refusal. The
    /// reader keeps priority: nothing plays on after it.
    TapForMana {
        id: u64,
    },
    /// Pass priority on to the next place the reader decides something: from the first main
    /// phase to combat, from the second to the opponent's turn.
    Pass,
    /// Pass until this turn is over: the rest of the reader's own turn without attacking, or the
    /// rest of the opponent's without stopping to respond. Blocks and questions still stop it.
    EndTurn,
    /// The steps to stop at from now on, replacing the last set. Taken at any stage.
    SetStops {
        stops: Vec<PlaytestStop>,
    },
    /// Turn the sandbox on or off. A setting, as `SetStops`: taken at any stage, never undone,
    /// and nothing plays on after it.
    SetSandbox {
        on: bool,
    },
    /// Hold priority over the reader's own spells and abilities, or stop holding it (issue
    /// #1751). A setting, as `SetStops`: taken at any stage, never undone, and nothing plays on
    /// after it.
    SetHold {
        on: bool,
    },
    /// Declare these attacks. Empty is no attack.
    Attack {
        attacks: Vec<PlaytestAttackPair>,
    },
    /// Declare these blocks. Empty is no blocks.
    Block {
        blocks: Vec<PlaytestBlockPair>,
    },
    /// Answer the prompt with its option `index`.
    Choose {
        index: u32,
    },
    /// Answer the prompt's `pick` with these cards, in order.
    PickCards {
        ids: Vec<u64>,
    },
    /// Answer the prompt's `damage`: so much to each blocker (a blocker left out is assigned
    /// none), and `excess` past them to what the attacker attacks — trample's, and only once every
    /// blocker has lethal. The amounts add up to the attacker's whole `total`.
    AssignDamage {
        blockers: Vec<PlaytestDamageShare>,
        excess: u32,
    },
    /// Answer the prompt's `distribute`: so much to each target. The amounts add up to its
    /// whole `total`.
    Distribute {
        shares: Vec<PlaytestShare>,
    },
    /// Answer the prompt's `counters`: so many of each kind removed, or moved onto each
    /// destination. None at all is an answer.
    MoveCounters {
        shares: Vec<PlaytestCounterShare>,
    },
    /// Answer the prompt's `triggers`: the triggers in the order they go on the stack, each by
    /// its index there — the first put on the stack first, so it resolves last (CR 405.3).
    OrderTriggers {
        order: Vec<u32>,
    },
    /// Answer the prompt's `results`: the indices of the coin flips kept, or of the die rolls
    /// ignored.
    KeepResults {
        indices: Vec<u32>,
    },
    /// Answer a naming prompt (`name_entry`) with a word of the reader's own: a card's name, a
    /// creature type. Refused when the rules would not take it.
    Name {
        text: String,
    },
    /// Let the engine's AI answer the prompt for the reader.
    Auto,
    /// Take back the cast or activation the prompt came out of.
    Cancel,
    /// Take the view's `specials[index]`: an action of the rules' that belongs to no card, at the
    /// reader's priority (paying to end a Licid's effect).
    Special {
        index: u32,
    },
    /// Concede the game (CR 104.3a): the reader leaves it and loses. Taken at any stage of an
    /// unfinished game, a guest's decision included, as phase takes it — though the rules never
    /// list it among the legal answers. Against the goldfish it ends the game as a loss; in a
    /// game of more than two the others play on without the reader (CR 800.4a).
    Concede,
    // The sandbox, refused while it is off, taken wherever the reader plays or declares (`main`,
    // `respond`, `attack`, `block`; issue #1522), never in a question: on any card the
    // reader owns or controls, and on any card the table shows (an opponent's battlefield,
    // graveyard, exile or command zone) — never on an opponent's hand or library.
    // `PlayerCounters`, `Mana` and `Control`, the twelfth to fourteenth, are below `SetLife`.
    Move {
        id: u64,
        to: Place,
    },
    Tap {
        ids: Vec<u64>,
        tapped: bool,
    },
    UntapAll,
    Counters {
        id: u64,
        kind: String,
        delta: i32,
    },
    /// A counter of `kind` put on (`delta` above zero) or taken off (below zero) each creature on
    /// the battlefield in one press (issue #1773): the reader's own, or with `everyone` every
    /// player's. A creature with none of that kind to take is passed over, and a phased-out one
    /// (CR 702.26b) too; no creature to change is a refusal.
    CountersEach {
        kind: String,
        delta: i32,
        everyone: bool,
    },
    TokenCopy {
        id: u64,
    },
    CreateToken {
        preset: String,
        count: u32,
    },
    Draw {
        count: u32,
    },
    Mill {
        count: u32,
    },
    Shuffle,
    SetLife {
        seat: PlaytestPlayer,
        life: i32,
    },
    /// Give a player counters of `kind` by hand (`delta` above zero), or take them away (below
    /// zero) — poison, energy, experience, rad or tickets (CR 122.1, issue #1775): the counters
    /// a card the engine does not play would have given, or a count set up to try a line. Any
    /// seat's, as a life total is. Taking more than they have takes what there is; taking from
    /// none, or touching speed (CR 702.179, not a counter), is a refusal. Told as the rules'
    /// own `PlayerCounters`.
    PlayerCounters {
        seat: PlaytestPlayer,
        kind: PlaytestPlayerCounter,
        delta: i32,
    },
    /// Add mana of `kind` to the reader's pool by hand (`delta` above zero), or take it away
    /// (below zero) — mana a card the engine does not play would have made (issue #1723), or a
    /// pool set up to try a line. It floats like any mana until a cast spends it or the rules
    /// empty the pool (CR 500.4). Taking more than is floating takes what there is; taking from
    /// an empty pool is a refusal.
    Mana {
        kind: ManaKind,
        delta: i32,
    },
    /// Put a card under `seat`'s control by hand (issue #1713): a permanent changes controller
    /// where it lies, and a card in a graveyard, in exile or in the command zone is put onto the
    /// battlefield under that control — "under your control", as a reanimation spell says. Either
    /// way it is summoning sick for its new controller (CR 302.6).
    Control {
        id: u64,
        seat: PlaytestPlayer,
    },
    /// Take the reader's last action back, and all the opponent did after it: the game as it was
    /// at their last decision, exactly. Happens nothing.
    Undo,
    /// Take the last undone action again: the game as it was before the undo. Happens nothing.
    Redo,
}

/// What happened, one fact a row, for the log — the reader's doing, the opponent's, and the
/// rules'. `seat` is whose card or whose doing it was.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PlaytestHappened {
    Mulliganed {
        mulligans: u8,
    },
    Kept {
        size: u32,
        bottomed: u32,
    },
    TurnBegan {
        turn: u32,
        seat: PlaytestPlayer,
    },
    /// A land played by the turn's land drop.
    Played {
        seat: PlaytestPlayer,
        name: String,
    },
    /// A spell cast. `name` is `None` for an opponent's spell cast face down (a morph, CR 708.4),
    /// which only they may look at.
    Cast {
        seat: PlaytestPlayer,
        name: Option<String>,
    },
    Activated {
        seat: PlaytestPlayer,
        name: String,
    },
    /// A card foretold: exiled face down from its owner's hand (CR 702.143a). `name` is the card
    /// for the reader's own, `None` for an opponent's, which only they may look at.
    Foretold {
        seat: PlaytestPlayer,
        name: Option<String>,
    },
    /// A card the rules moved: a resolving spell, a dying creature, a discard, a mill. `name` is
    /// `None` for an opponent's card that is face down where it went (a hideaway card, a
    /// manifest).
    Moved {
        seat: PlaytestPlayer,
        name: Option<String>,
        from: Place,
        to: Place,
    },
    /// A companion revealed from outside the game at the start (CR 702.139a). Public.
    CompanionRevealed {
        seat: PlaytestPlayer,
        name: String,
    },
    /// A companion put into its owner's hand by the special action (CR 702.139c). Public.
    CompanionToHand {
        seat: PlaytestPlayer,
        name: String,
    },
    /// Cards drawn. `name` is the card for the reader's draw, `None` for an opponent's.
    Drew {
        seat: PlaytestPlayer,
        name: Option<String>,
    },
    Attacked {
        seat: PlaytestPlayer,
        names: Vec<String>,
    },
    Blocked {
        seat: PlaytestPlayer,
        blocker: String,
        attacker: String,
    },
    /// Damage dealt to a permanent (damage to a player is its `Life`). `target_id` and `seat` are
    /// the permanent's id and its controller's, so the board finds the very card that was hit.
    Dealt {
        source: String,
        target: String,
        target_id: u64,
        seat: PlaytestPlayer,
        amount: u32,
    },
    /// A life total changed by the rules: damage, a drain, a gain. `total` is the life after it.
    Life {
        seat: PlaytestPlayer,
        amount: i32,
        total: i32,
    },
    /// A commander dealt combat damage to a player (CR 903.10a): `seat` is the player dealt it,
    /// `total` all that commander has dealt them this game. At the view's
    /// `commander_damage_lethal` they lose, unless something says they can't.
    CommanderDamage {
        source: String,
        source_id: u64,
        seat: PlaytestPlayer,
        amount: u32,
        total: u32,
    },
    TokensCreated {
        seat: PlaytestPlayer,
        name: String,
        count: u32,
    },
    /// A player got an emblem (CR 114.1); `source` is the card that made it, as `PlaytestEmblem`'s.
    Emblem {
        seat: PlaytestPlayer,
        source: Option<String>,
    },
    /// The reader put a card somewhere by hand; `seat` is whose card it is.
    Put {
        seat: PlaytestPlayer,
        name: String,
        from: Place,
        to: Place,
    },
    /// A card put under a player's control: `seat` is whose card it is, `from` where it was —
    /// the battlefield, for a change of control alone — and `controller` who controls it on the
    /// battlefield now. `by_hand` is the reader's sandbox edit (`control`); otherwise the rules
    /// changed it (CR 108.4), always where it lies.
    Controlled {
        seat: PlaytestPlayer,
        name: String,
        from: Place,
        controller: PlaytestPlayer,
        by_hand: bool,
    },
    Tapped {
        seat: PlaytestPlayer,
        name: String,
        count: u32,
        tapped: bool,
    },
    UntappedAll,
    Counters {
        seat: PlaytestPlayer,
        name: String,
        kind: String,
        count: u32,
    },
    /// The sandbox's `CountersEach`: `delta` counters of `kind` put on (above zero) or taken off
    /// (below) each of `creatures` creatures — the reader's own, or (`everyone`) every player's.
    CountersEach {
        kind: String,
        delta: i32,
        creatures: u32,
        everyone: bool,
    },
    Shuffled,
    /// A life total the reader set by hand.
    LifeSet {
        seat: PlaytestPlayer,
        life: i32,
        was: i32,
    },
    /// Mana the reader added to their pool by hand (`delta` above zero) or took from it (below),
    /// and `floating`, how much of that kind is in the pool after it.
    ManaChanged {
        kind: ManaKind,
        delta: i32,
        floating: u32,
    },
    /// Cards revealed to every player (CR 701.20): a reveal from a hand or a library, a cascade's
    /// cards, a revealed tutor's find. `names` are the cards', in the order revealed; `seat` is
    /// whose they are.
    Revealed {
        seat: PlaytestPlayer,
        names: Vec<String>,
    },
    /// A spell countered (CR 701.6): `seat` is its controller's, `name` the spell's (`None` for
    /// an opponent's face-down spell), `by` the card whose spell or ability countered it.
    Countered {
        seat: PlaytestPlayer,
        name: Option<String>,
        by: Option<String>,
    },
    /// A coin flipped (CR 705): whether `seat` won the flip.
    Flipped {
        seat: PlaytestPlayer,
        won: bool,
    },
    /// A die rolled (CR 706): its sides and the face it came up on (`None` for the planar die).
    Rolled {
        seat: PlaytestPlayer,
        sides: u32,
        result: Option<u32>,
    },
    /// A player named a card or a word for an effect (Pithing Needle, Cavern of Souls).
    Named {
        seat: PlaytestPlayer,
        name: String,
    },
    /// A player became the monarch, took the initiative, got the city's blessing or was tempted
    /// by the Ring.
    Became {
        seat: PlaytestPlayer,
        what: PlaytestDesignation,
    },
    /// It became day or night (CR 731).
    DayNight {
        now: PlaytestDayNight,
    },
    /// Counters the rules put on a permanent (`delta` above zero) or took off it (below), of
    /// `kind` (`+1/+1`, `loyalty`). `name` is `None` for an opponent's face-down permanent.
    CountersChanged {
        seat: PlaytestPlayer,
        name: Option<String>,
        kind: String,
        delta: i32,
    },
    /// Permanents an effect tapped or untapped (CR 701.26) — never a tap for mana, an attack or
    /// a cost, which their own facts tell. `seat` is their controller's; a name is `None` for an
    /// opponent's face-down permanent.
    BecameTapped {
        seat: PlaytestPlayer,
        names: Vec<Option<String>>,
        tapped: bool,
    },
    /// A triggered ability triggered (CR 603.2); `name` is its source's, `None` for an
    /// opponent's face-down one, and `seat` the ability's controller.
    Triggered {
        seat: PlaytestPlayer,
        name: Option<String>,
    },
    /// A double-faced card transformed (CR 701.27); `name` is the face it shows now.
    Transformed {
        seat: PlaytestPlayer,
        name: String,
    },
    /// A face-down permanent turned face up (CR 708.8), and so public: `name` is what it is.
    TurnedFaceUp {
        seat: PlaytestPlayer,
        name: String,
    },
    /// A permanent turned face down (CR 708.2); `name` is the card for the reader's own, `None`
    /// for an opponent's.
    TurnedFaceDown {
        seat: PlaytestPlayer,
        name: Option<String>,
    },
    /// An Aura, an Equipment or a Fortification attached to something (`attached`) or no longer
    /// attached to it (CR 701.3). `to` is the permanent's name, `None` for a player (a Curse);
    /// `to_seat` is that permanent's controller, or that player.
    Attached {
        seat: PlaytestPlayer,
        name: String,
        to: Option<String>,
        to_seat: PlaytestPlayer,
        attached: bool,
    },
    /// A card the rules moved for a reason its move alone does not say — destroyed, sacrificed,
    /// cycled, discarded — told in place of its `Moved`. `to` is where it went.
    Removed {
        seat: PlaytestPlayer,
        name: Option<String>,
        how: PlaytestRemoval,
        to: Place,
    },
    /// A player's counters or speed changed (CR 122.1, CR 702.179): `delta` the change, `total`
    /// what they have after it.
    PlayerCounters {
        seat: PlaytestPlayer,
        kind: PlaytestPlayerCounter,
        delta: i32,
        total: u32,
    },
    /// A player ventured into a dungeon's room (CR 309.4): the dungeon's name and the room's.
    RoomEntered {
        seat: PlaytestPlayer,
        dungeon: String,
        room: String,
    },
    /// A player completed a dungeon (CR 309.7).
    DungeonCompleted {
        seat: PlaytestPlayer,
        dungeon: String,
    },
    /// A player voted (CR 701.38) for `choice`.
    Voted {
        seat: PlaytestPlayer,
        choice: String,
    },
    /// A vote's count, each choice with its votes, in the engine's order.
    VoteResolved {
        tallies: Vec<PlaytestTally>,
    },
    /// A clash (CR 701.30): `seat` clashed with `with`, each revealing a card of the mana value
    /// given (`None` for an empty library), and `result` is `seat`'s.
    Clashed {
        seat: PlaytestPlayer,
        with: PlaytestPlayer,
        mana_value: Option<u32>,
        their_mana_value: Option<u32>,
        result: PlaytestClash,
    },
    /// A player will take an extra turn (CR 500.7).
    ExtraTurn {
        seat: PlaytestPlayer,
    },
    /// The engine's AI answered a question for the reader (`auto`, or one the board does not ask),
    /// or the question had only one answer and the session took it (`sole_answer`).
    Chose {
        what: String,
    },
    /// A player lost and left the game, which the others play on without them (CR 800.4a). The
    /// reader's own is the end of their game; in a duel the loser's is told by `GameOver` alone.
    Eliminated {
        seat: PlaytestPlayer,
    },
    GameOver {
        winner: Option<PlaytestPlayer>,
    },
}

/// Why the rules moved a card (`Removed`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestRemoval {
    Destroyed,
    Sacrificed,
    Cycled,
    Discarded,
}

/// A count a player has (`PlayerCounters`): phase's player counters, energy, and speed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestPlayerCounter {
    Poison,
    Energy,
    Experience,
    Rad,
    Ticket,
    Speed,
}

/// How a clash came out for the player who clashed (`Clashed`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestClash {
    Won,
    Lost,
    Tied,
}

/// One choice of a vote and how many voted for it (`VoteResolved`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestTally {
    pub choice: String,
    pub votes: u32,
}

/// A designation a player takes (`Became`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaytestDesignation {
    Monarch,
    Initiative,
    CityBlessing,
    RingTempted,
}

/// An action's answer: the table after it, and everything that happened on the way.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestStep {
    pub view: PlaytestView,
    /// Everything, in order — the frames' facts included.
    pub happened: Vec<PlaytestHappened>,
    /// The table after each thing the board can show happening on the way — an opponent's land,
    /// cast, attack or block, a spell resolving, combat damage — oldest first, for the page to
    /// replay. Empty when nothing happened but the reader's own action. The last is not `view`:
    /// the page settles on `view` after them.
    pub frames: Vec<PlaytestFrame>,
}

/// One frame of a replay: the table at that moment, and the facts that led to it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaytestFrame {
    pub view: PlaytestView,
    pub happened: Vec<PlaytestHappened>,
}
