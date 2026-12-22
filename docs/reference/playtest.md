# Playtesting: the one game, against phase.rs's AI or the goldfish

A **playtest** is a game of the reader's deck against another of their decks, or against three in
a four-player game, each opponent's seat played by **phase.rs's AI** (`phase-ai`) — or against
**the goldfish**, an opponent that takes no actions. **Goldfishing is this game** (the owner's
decision of 2026-10-17): one session, one wire, one board, and the goldfish is a seat across the
table from the reader, drawn as a single AI opponent is. The opponents' half of the board is the
reader's, turned around.

Built 2026-10-13; four players added 2026-10-14 (issue #994); the goldfish and the sandbox setting
folded in 2026-10-17. The owner's choices that shape it:

| Question                 | Choice                                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who plays the opponent   | phase-ai, at a difficulty the reader picks; or the goldfish, which takes no actions (2026-10-17)                                                                             |
| How strict the rules are | The rules decide, with a prompt for targets, modes and the rest                                                                                                              |
| The sandbox              | A setting (2026-10-17): off by default against the AI, on against the goldfish. On, it edits every card the table shows, whenever the reader plays or declares (issue #1522) |
| Where a game starts      | The Playtesting page: your deck, who it plays (any of your own decks, or the goldfish), a difficulty; or the deck editor's goldfish button                                   |
| How many opponents       | The goldfish, one, or three for a four-player game (issue #994): one player against three AI seats                                                                           |
| Playing with people      | A supporter's lobby, joined by code (issue #1419): guests bring their own decks and take opponents' seats; the host's app runs the game                                      |
| Priority                 | Arena-style auto-pass: the reader decides only in their main phases, in combat, and when the engine asks                                                                     |

The engine, the nightly pin, the 16 MiB stack, the hybrid model of rules and sandbox, the goldfish
as an opponent (its emblems, its library, `deadOn`), the table's shared pieces and the licences are
[goldfish.md](goldfish.md)'s. The binding rules are in [`crates/grimoire-play/CLAUDE.md`](../../crates/grimoire-play/CLAUDE.md).

## Contents

- [The AI](#the-ai)
- [The session: playing on until the reader decides](#the-session-playing-on-until-the-reader-decides)
- [Four players](#four-players)
- [Prompts](#prompts)
- [Casting, cancelling and the sandbox](#casting-cancelling-and-the-sandbox)
- [Undo and redo](#undo-and-redo)
- [What the reader may see](#what-the-reader-may-see)
- [The commands and the wire](#the-commands-and-the-wire)
- [The setup page](#the-setup-page)
- [The board](#the-board)
- [Lobbies: playing with people (issue #1419)](#lobbies-playing-with-people-issue-1419)
- [What is not there yet](#what-is-not-there-yet)

## The AI

`phase-ai` comes from the same repository and the same `rev` as `phase-engine`. The two move
together, because the AI reads the engine's `GameState`. Its licence is the engine's, MIT OR
Apache-2.0. It adds `mimalloc` on native targets, but only as a dependency: the library never sets
the global allocator. Only phase's own binaries do.

The session drives it the way phase's own server does: `auto_play::run_ai_actions` takes every
decision the AI seat can take now, in one batch, on a per-game `AiSession`. That session is phase's
analysis of every deck, and it is built the first time the AI decides. The config is
`create_config_for_players(difficulty, Native, players)`, one per AI seat, every seat at the one
difficulty: with four players phase caps each preset's search (depth 2, two thirds of the nodes,
its "paranoid" cap), so a four-player AI thinks less a decision than a duel's. The wire offers
phase's five presets, from `veryEasy` to `veryHard`. Its sixth preset, cEDH, is a competitive
four-player Commander preset with bracket validation of the decks, and is left out.

**The dice are seeded.** The AI's `ChaCha8Rng` is seeded from the game's seed, XORed with a
constant so that it is not the shuffle's own stream. The same seed and decks play the same game,
and the session's tests rely on that. The seed modulo the player count is the coin flip: 0, the
reader plays first (in a duel, an even seed).

**Who plays first is the reader's to pick** (issue #1751, phase's own client's
`ChooseStartingPlayer` / `ChoosePlayDraw`): `playtest_start`'s `first`, a `PlaytestFirst` —
`random` (the coin flip above, and the default when it is left out), `play` (the reader) or `draw`
(an opponent: in a duel the one, at a table of four the seed modulo three after the reader). The
session hands it to phase's `start_game_with_starting_player` (`Playtest::new_first`; `new` is the
coin flip). Against the goldfish the coin flip is the reader, as it always was, and `draw` lets the
goldfish take the first turn; its `deadOn` still counts the reader's own turns. A lobby's game is
always the coin flip.

**Measured** (debug build, this container, 2026-10-13): a Medium AI's keep and first turn took
1.8 s. The crate's fourteen playtest tests, six AI turns among them at VeryEasy, ran in about 4 s
together. Medium and above search with phase's 1.5 s budget a decision, so a long AI turn takes
seconds. The board says "Opponent is thinking…" meanwhile.

## The session: playing on until the reader decides

`crates/grimoire-play/src/playtest/session.rs`. After every action, and once at the deal,
`advance` plays on by itself:

1. If the game is over, it stops.
2. If the AI can act, it runs the AI's batch and loops. If the goldfish is to decide, it answers
   with `fish_answer` (pass, no attackers, no blockers, keep, else the first legal action) and
   loops; the goldfish's steps are never replay frames of their own.
3. Otherwise the reader is the one to act, and it is decided by what the engine waits on:
   - **The opening hand.** It stops.
   - **Priority.** It stops where `stops_here` says (below). Anywhere else it passes for the
     reader.
   - **Declare attackers.** It stops, unless the reader has no creature that can attack, or the
     turn is being ended (`endTurn`).
   - **Declare blockers.** It stops, unless the reader has no creature that can block.
   - **Anything else** is a question for the reader. It stops, as a prompt.

That gives the stages a step can end on: `mulligan`, `main`, `attack`, `block`, `respond`,
`prompt` and `over`. The eighth, `watching`, is a replay frame's only. A step limit of 2000 passes
for one action stops a loop in the engine or the AI from hanging the board. A game never reaches
it.

### Where the reader gets priority: smart stops and toggles

The owner's choice of 2026-10-13, Arena's arrangement. With priority, the reader is stopped:

| Where                                                      | Stage     | When                                 |
| ---------------------------------------------------------- | --------- | ------------------------------------ |
| Their own main phase, the stack empty                      | `main`    | Always                               |
| A step they asked to stop at (`setStops`), the stack empty | `respond` | Once per step                        |
| The opponent's spell or ability on top of the stack        | `respond` | If they have something they could do |
| Combat, once attackers are declared, the stack empty       | `respond` | If they have something they could do |
| Combat, once blockers are declared, the stack empty        | `respond` | If they have something they could do |
| Their own spell or ability on top, holding priority        | `respond` | If they have something they could do |

"Something they could do" is phase's `has_meaningful_priority_action`: a spell or ability other
than a mana ability. Without one there is nothing to decide, and the stop would only cost a click.
**The reader's own spell on top does not stop them unless they hold priority**: it resolves, as on
Arena. **Holding priority** (issue #1751, phase's client's full-control toggle,
`SetPriorityPassingMode`) is a setting, `setHold { on }`, read back as `view.hold`: on, their own
spell or ability on top stops them as an opponent's does, so they can answer it themselves (a
second spell on top of the first); `pass` then lets the top resolve. Like `setStops` it is taken at
any stage, plays nothing on, is not remembered by undo, and is each person's own in a lobby's game
(kept in their `Chair`). The game menu's "Hold priority on your spells" row sets it; it is off at
the start of every game.

**The stops** are `PlaytestStop { seat, step }`, a step of either seat's turn: upkeep, draw, first
main, beginning of combat, after attackers, after blockers, damage, second main or end. They are
set as a whole by `setStops`, at any stage, and come back in `view.stops`. "Once per step" is
`stopped_at`: passing at a stop does not stop there again when priority comes back in the same
step.

**`pass` and `endTurn`.** `pass` passes priority once. In the first main phase it goes on to combat,
so it stops at declare attackers if there is a creature to attack with, and at the second main
phase otherwise. In the second main phase it ends the turn and plays the opponent's, the AI's or
the goldfish's. `endTurn`, from `main` or `respond`, passes until the turn changes: on the reader's
turn with no attack and both main phases passed, and on the opponent's turn with no response or
step stop. A block or a question still stops it. `view.endingTurn` says it is running.

**Commander.** A commander on any side makes the game a Commander game: 40 life, the command
zone, tax and 21 commander damage. Without one, the format is phase's `freeform` at 20 life.

**Commander damage** (issue #1336) is phase's to count and phase's to rule on. Its combat damage
step adds each commander's combat damage to a player to `GameState.commander_damage`, one entry a
commander and player (CR 903.10a), so a pair of partners is two counts, never one; its
state-based actions put a player out at 21 from any one of them (CR 704.6c), unless something says
they can't lose (CR 104.3b). The session only reads it:

- `PlaytestSeat.commanderDamage` is what each player has been dealt, one `PlaytestCommanderDamage`
  a commander (its id, name, printing, owner and count), and `PlaytestView.commanderDamageLethal`
  is phase's threshold, 21, or `null` outside a Commander game.
- `commanderDamage` is the fact (`tell`, from phase's `CombatDamageDealtToPlayer`, the commanders
  among its sources being those phase counts): the commander, the player dealt it, the amount and
  the count it reached. The log says "Kenrith has dealt Opponent 2 21 commander damage".
- A player put out by it is told as any loss is: `eliminated` at a table of four, `gameOver` in a
  duel. Their life may still be well above 0.
- The goldfish cannot lose, so 21 from one commander is a death `deadOn` counts, as its life at 0
  is (`mark_dead`).
- Undo restores it with the rest of `GameState`.

**The first turn's start is told by the session.** phase begins turn 1 inside `start_game`, before
the hands are kept, and that event is never returned. The keep inserts `turnBegan` for turn 1, so
the log opens on the right turn. While the hands are being decided, the view's `turn` is 0, even
though phase already counts 1.

## Four players

Issue #994: one player against three AI opponents, the way a Commander pod sits. The session is the
duel's, widened rather than forked: `Playtest::new` takes a list of `OpponentDeck`s, none to
three (`MAX_OPPONENTS`). A duel is the list of one, and the empty list is the goldfish, one seat
with no deck of the reader's in it.

- **The seats.** The reader is `PlayerId(0)`, and the opponents `PlayerId(1)` on, in turn order.
  phase seats the first opponent as `DeckList.opponent` and the others as `ai_decks`. On the wire
  a player is a `PlaytestPlayer`: `you`, `opponent`, `opponent2`, `opponent3`. A duel's two are
  spelled as the table's `Seat` (`GameSeat`), so a duel's facts read as they always did. `view.opponents`
  holds each opponent's `PlaytestSeat`, which says whose it is (`player`) and whether they are out
  (`out`).
- **The AI seats** are every opponent, one `run_ai_actions` batch for all of them: phase plays each
  seat whose decision it is, including an attack of one AI on another and its blocks.
- **Stops are per side, not per opponent.** `PlaytestStop.seat` stays `Seat`: an `opponent` stop
  stops on each opponent's turn. The smart stops are unchanged: any opponent's spell on top, and
  any combat after attacks and after blocks, when the reader could answer it.
- **Attacks name a player.** `PlaytestAttacker.players` lists the players a creature can attack,
  and a `PlaytestAttackPair` carries `player`, the one attacked when `target` is `null`. From the
  reader, a `null` player is the first opponent the creature can attack.
- **A player who loses leaves** (CR 800.4a), and the others play on. phase marks them
  `is_eliminated`, and the session tells it as `eliminated` (`tell_out`), read off the players
  rather than an event so that a life total set by hand counts too. The last opponent out ends the game,
  `gameOver` with the reader the winner. **The reader out is the end of their game**: phase would
  play the three AIs on among themselves, but the session stops there (`reader_out`): the stage
  is `over`, `you.out` is set and `winner` is `null`, which the board reads as a loss. A duel's
  loser is told by `gameOver` alone, as before.
- **Replay frames** are bounded at 80 an opponent, since one `endTurn` plays all three of their
  turns.

## Prompts

phase has well over a hundred kinds of question (`WaitingFor`). Each one's answers are its legal
actions, so **a prompt is the question's name and its legal answers**. The answers are read
generically, never matched variant by variant.

- `kind` is phase's `WaitingFor` variant name, such as `TargetSelection`, `ModeChoice` or
  `DiscardChoice`. The page puts the common ones in words and splits any other at its capitals.
- Each option is one `GameAction`, described by the facts in its JSON data (`option_of`):
  - the cards and players it names, read from a handful of field names: `object_id`, `targets`,
    `target`, `cards`, `keep` and the like, where a target is `{"Object": id}` or `{"Player": id}`.
    A retarget's `new_targets` (`RetargetSpell`, Deflecting Swat's "choose new targets") is one
    entry per target of the spell, `null` for each left as it is, so each answer names its new
    target — a card the board lights up and takes a click on (`pickableCards`), or a player — and
    the answer that names none is "Keep the targets" (issue #1520);
  - a number (`value`, `index`, `ability_index`, the first of `indices`, `amount`,
    `room_index`…), which is 0-based;
  - a yes or no (`accept`, `pay`, `top`, `exert`, `untap`, an adventurer's `creature`, a modal
    face's `back_face`); a `DecideOptionalCost` row (kicker, gift, bargain) is `yes` for paying it;
  - a named choice's word (`choice`), and the words an index counts into, read from the
    question's own data by phase's field names (phase 0.132.0 parity, 2026-11-25): a cast's
    `options` (`Omen`, `Warp`, a face), a modal spell's `mode_descriptions` (each chosen mode's
    words, joined), a branch's `branch_descriptions`, a Pathway's face name, a door and what is
    done to it, a dungeon, a pile (`A`, with that pile's cards);
  - a player named by number (`opponent`, `player`, `recipient`, `protector`);
  - an `ActivateAbility` row's card carries that ability's own words in `text` (phase's
    `activated_ability_definitions`), so a planeswalker's three rows are its three abilities;
  - the abilities it names, when the question lists them (`Playtest::abilities`): a question
    whose data holds a list of `{ source_id, source_name, description }` — the triggers of
    `OrderTriggers`, the effects of `ReplacementChoice` — is answered by counting into it, an
    `order` (a permutation of the list) or an `index` (one of it). Each is sent as its source
    card with the ability's words in `text`, never as bare numbers (issue #1027).

  An answer of a kind the board has never seen still shows what it points at.

- **An order of triggers reads first-to-resolve first.** phase's `order` lists the triggers as
  they are placed on the stack, so the first placed resolves last; the page reverses it, says
  "Clavileño resolves first, then Carmen", and numbers each picture. Two different triggers of
  cards of one name are told apart by their words. An answer standing for abilities carries
  their words in its tooltip.

- **No two triggers read alike unless they are alike** (issue #1076). Each trigger also carries
  its **cause** (`PlaytestCause`): what set it off, read from the trigger's first event —
  `pending_trigger_order`'s `trigger_events`, a stack entry's `stack_trigger_event_batches` or
  `trigger_event` — by the field names its events name their subject with (`object_id`,
  `target`, `attacker`, `attacker_ids`…), never matched event by event. The cause is the
  event's kind, its card's id and name (left out when the reader may not see the card) and its
  player (the card's controller, or the event's player when it names no card). The page:
  - names a trigger whose row holds another of one card name and one text by its cause:
    "Soul Warden for Llanowar Elves resolves first, then Soul Warden for Grizzly Bears";
  - offers an order of triggers that reads the same as one before it once (`distinctOptions`):
    two Soul Wardens seeing one creature enter, or two Delvers' upkeep triggers, can go either
    way round, and the engine lists both orders. Every other question keeps every answer,
    since its facts are a reading of the engine's answer, not all of it;
  - says a question about one trigger by its cause too — `PlaytestPrompt.sourceText` and
    `cause`, read from the question's own `source_id`, `description` and `trigger_events`: the
    header reads "Choose a target · Impact Tremors for Grizzly Bears", the trigger's words in
    its tooltip. phase orders one ability's triggers itself when the order cannot matter, and
    then asks each one's targets in turn; before this, the questions were word for word alike
    and their source was the top of the stack, which is not always the trigger being asked about;
  - gives each ability on the stack its words and cause (`PlaytestStackItem.text`, `cause`), in
    its card's tooltip and its spoken label.

- **Picks and a division where the generic options fall short** (phase 0.132.0 parity,
  2026-11-25). phase's legal list is its AI's bounded one — 12 cards to a pool, 64 answers, one
  canonical order — so these are asked as a `pick` or a `distribute`, as phase's own client asks
  them:
  - **an order** (`order`, `ordered`): "the rest on the bottom in any order" (`DigBottomOrder`,
    `RevealUntilBottomOrder`, `RippleBottomOrder`), a dig kept back on the library (Index,
    Sensei's Divining Top), and a split between the top and the bottom (`DigRestSplitChoice`,
    Telling Time) whose first `split` picked go on top;
  - **a cost paid with cards** (`pay`, `PayCost`): sacrificed, discarded, exiled, returned or
    revealed — escape's "exile five other cards" among them;
  - **a pile** (`pile`, `SeparatePilesPartition`): the picked cards are pile A, and choosing a
    pile (`ChoosePile`) names each pile's cards;
  - **proliferate and time travel** (any of the permanents), **an untap-step subset** (Winter
    Orb), and **a reveal** of so many or any number (Metalworker), its count honoured;
  - **a division** (`distribute`, `DistributeAmong`, CR 601.2d): an amount — damage, counters —
    divided among targets, at least one each as it is cast, any as it resolves, answered by
    `distribute` and never a `sole_answer` while two targets share it;
  - **a name** (`nameEntry`): a `NamedChoice` that takes a free word is answered with any name
    (`name`), checked by phase's `accepts_free_entry_answer`, beside its listed sample.
  - **a crew or a saddle** (`crew`, `saddle`; `CrewVehicle`, `SaddleMount`, issue #1745): any
    of the untapped creatures, so long as their power reaches `powerMin` — each counted by the
    engine's own `contributions` ("as though its power were 2 greater"), never `GameCard.power`;
    one creature that may is tapped unasked;
  - **a banded blocker's damage** (`AssignBlockerDamage`, CR 510.1d, 702.22k): a `distribute`
    of all of it among the attackers it blocks, none the least, answered `AssignBlockerDamage` —
    the engine lists only all of it to the first, which `sole_answer` used to take silently;
  - **counters taken off a card, or from among several** (`counters`, `RemoveCountersChoice` and
    `MoveCountersDistribution` — Rhys the Evermore, Tetravus, Galloping Lizrog; CR 107.1c, 122.5):
    a stepper per card and kind (and per destination, for a move) within what the card has and
    `maxTotal`, answered by `moveCounters`, whose shares each name the card (`from`). `minTotal`
    is none but for a printed count ("remove a counter", phase 0.148.0), which is a `sole_answer`
    only when it leaves no choice. Where the reader may decline, `decline` is the index of the
    engine's own answer: taking none pays an optional cost with zero (CR 118.12), declining does
    not pay it;
  - **the top of one library arranged** (`LibraryTopArrangement`, phase 0.148.0 — Ransack): a
    `scry` pick of that library, the picked cards on top and the rest on the bottom. phase lists
    one arrangement, its own, so of several libraries at once it is that answer or `auto` — but
    asked, never a `sole_answer`;
  - **five triggers or more in order** (`triggers`, `OrderTriggers`): phase lists every order up
    to four, and only as they are and reversed past that, so the board lists the abilities in
    the order they resolve, with up and down, and `orderTriggers` sends the permutation (the
    first index put on the stack first);
  - **coin flips kept and die rolls ignored** (`results`, `CoinFlipKeepChoice` — Krark's Thumb —
    and `DieKeepChoice`, CR 705.1, 706.6): the results drawn, exactly `count` of the `eligible`
    picked, answered by `keepResults`; phase lists nothing when more than one coin is kept.
- **`auto`** answers any prompt with `phase_ai::choose_action` for the reader, at Medium.
  `Happened::Chose` says so. It is also the answer to a prompt with no options the board can draw.
- **A question with one answer is never asked** (issue #999, `sole_answer`). phase already fills
  in a cast whose targets have one combination, and a discard of every card in hand. What it still
  asks with one answer, `advance` takes and tells as `Chose`: a target slot with one card left
  once the reader answered the first, a payment with nothing to choose, a sole mana source. phase's
  own way back out of a cast (`CancelCast`, `BackToManaPayment`) is not counted, since the board's
  `cancel` is there for that. A pick has one answer only when every eligible card must be picked
  and their order cannot matter. Should the engine refuse that answer, the question is asked
  after all.
- A card named alone by an option lights up on the table, and clicking it answers.
- **An alternative cost is asked as which cost** (issue #1072). A spell with Overload, Evoke,
  Bestow, Dash and the like whose printed and alternative costs are both payable is phase's
  `AlternativeCastChoice`, answered `ChooseAlternativeCast` with `Normal` or `Alternative` — a
  tagged choice, which `option_of` reads as the option's `label` (`tag_of`). The question's own
  `keyword` field rides on the prompt as `keyword`, so the board says "Overload" and "Mana cost"
  rather than two rows of the same words. With only one cost payable, phase takes it unasked.

**A pick: the answer that is a set of cards.** For a scry of three, `legal_actions` offers four
answers (none, all, each card alone), and there are sixteen. So for the questions whose answer is
a set of cards, the prompt carries a `pick` beside its options (`Playtest::pick`): the cards, which
of them may be picked, a minimum and a maximum, and whether order counts. `pickCards` answers it.
The answer is `SelectCards`, `SelectTargets` for `ChooseObjectsSelection`, or the kept set
(`ChooseKeptCreatures`, `ChooseKeptPermanents`) for a keep. The meaning of the picked cards is
phase's:

| Question                                         | `purpose`   | The picked cards                                                           | Count                                               |
| ------------------------------------------------ | ----------- | -------------------------------------------------------------------------- | --------------------------------------------------- |
| `ScryChoice`                                     | `scry`      | Stay on top, first picked on top; the rest go to the bottom                | 0 to all, ordered                                   |
| `SurveilChoice`                                  | `surveil`   | Stay on top, in order; the rest go to the graveyard                        | 0 to all, ordered                                   |
| `DiscardChoice`, `DiscardToHandSize`             | `discard`   | Are discarded                                                              | `count`, or up to it                                |
| `SearchChoice`                                   | `search`    | Are found                                                                  | `count`, or up to it when a partial find is allowed |
| `SearchPartitionChoice`, battlefield and hand    | `split`     | Go onto the battlefield (tapped, as the card says); the rest into the hand | exactly `primary_count`                             |
| `DigChoice`                                      | `dig`       | Are kept, from `selectable_cards`                                          | `keep_count`, or up to it                           |
| `ChooseFromZoneChoice`, `ChooseObjectsSelection` | `choose`    | Are chosen                                                                 | as the question says                                |
| `RevealChoice`                                   | `reveal`    | Is revealed                                                                | one, or none when optional                          |
| `MultiTargetSelection`                           | `targets`   | Are the targets                                                            | `min_targets` to `max_targets`                      |
| `KeepWithinTotalPowerChoice`                     | `keep`      | Are kept; the rest are sacrificed                                          | any, their total power at most `powerCap`           |
| `KeepExactPermanentsChoice`                      | `keep`      | Are kept; the rest are sacrificed                                          | `required_count`                                    |
| `EffectZoneChoice` of `Sacrifice`                | `sacrifice` | Are sacrificed                                                             | `min_count` to `count`, or `count`                  |
| `EffectZoneChoice` of `CastFromZone`             | `cast`      | Is cast                                                                    | `min_count` to `count`, or `count`                  |
| `EffectZoneChoice` of `Discard`                  | `discard`   | Are discarded                                                              | `min_count` to `count`, or `count`                  |
| `EffectZoneChoice` of any other kind             | `choose`    | Are what the effect acts on; into a library, in the order picked           | `min_count` to `count`, or `count`                  |
| `CastOffer`'s `FreeCastWindow`                   | `cast`      | Is cast; none closes the window                                            | one, or none                                        |

Every `EffectZoneChoice` asked of the reader is a pick, whatever its effect (issue #1416): its
fields give the count, and its kind only what the picked cards are for. Before, only a cast was;
"each player sacrifices six creatures" (Necrotic Hex) fell to `legal_actions`, which offers a few
sampled sets of six, with no way to say which six.

A keep within a total power (Slaughter the Strong, Destined Confrontation — issue #1079) is bounded
by power as well as count: `powerCap` is the cap, each creature counts its current power
(`GameCard.power`), and the board will not pick a creature that would pass it. phase's own
`legal_actions` for it are two canned sets (keep none, and its greedy keep), which before the pick
showed as two identical "Choose kept creatures" chips; they stay under "Other answers", each naming
the creatures it keeps (`option_of` reads `kept`).

**An optional cast is asked whether before which** (issue #1329). "You may cast a spell from
among them" — a cast picked as the ability resolves (`EffectZoneChoice` of `CastFromZone`), or a
free-cast window over a graveyard, a hand or the cards exiled this way (Invoke Calamity's
`FreeCastWindow`, answered `FreeCastWindowChoice` with one card or none) — is a pick of purpose
`cast`. Each pick says where its cards lie when they all lie in one place (`zone`), so a cast
with none to be picked (`min` 0) opens on the board as its question alone: "Cast a spell from your
graveyard?", with "Choose a card", which shows the cards, and "Don't cast", which picks none
and so declines (`pick.ts`' `pickOffer`). A cast that must be made shows its cards at once.
The engine's own answers to a free-cast window name the card each casts (`option_of` reads
`selection`), under "Other answers".

**Combat damage: the attacker divides it** (issue #1448). An attacker blocked by two creatures or
more — or a trampler blocked by one, with damage to spare — is phase's `AssignCombatDamage`, asked of
the attacker's controller (CR 510.1c; the defender's, against banding, CR 702.22j). phase's
`legal_actions` lists one answer for it, its own greedy split (lethal to each blocker in the order
they blocked, the rest on the last), so `sole_answer` took it and the reader never chose which
blocker died. The prompt now carries `damage` (`Playtest::damage`): the attacker, the total, each
blocker with the damage lethal to it, whether it tramples, and who or what it attacks; and
`sole_answer` leaves the question to the reader whenever two block or it tramples.
`assignDamage` answers it — so much per blocker and `excess` past them — and the session checks the
blockers, the whole total and trample's lethal-first rule (CR 702.19b) before the engine does;
trample over a planeswalker gives it its loyalty and its controller the rest (CR 702.19c). The
engine's own split, and "as though it weren't blocked" where a card allows it, stay as options.

The session checks the count, the power cap, that each card is eligible and that none is picked
twice. The engine
checks the rest (a search's "different names", say), and its refusal is the sentence shown. This
is the one place the session reads question kinds by name, because their fields say how many
cards are wanted and the generic options cannot. Any other question is still its options, and
`auto` still answers every one.

**The board's own questions.** phase lists a cast once per way to make it, for example one
`CastSpell` per target set. So a `play` with several ways becomes a `CastChoice` prompt, and an
`activate` with several abilities becomes an `AbilityChoice` prompt. These are held by the session
(`BoardChoice`): nothing has happened yet, and `cancel` simply drops them. Some spells instead come
as one cast followed by phase's own `TargetSelection`. To the reader, the two read the same.

## Casting, cancelling and the sandbox

**`play`** takes the one legal `PlayLand` or `CastSpell` for that card, or asks which of several
(`CastChoice`, below). Payment is phase's `Auto`: the pool first (mana the reader tapped by hand,
below), then untapped mana. When the rules allow none (no
land drop left, too little mana, nothing to target), what happens is the sandbox's:

- **Sandbox off: it is refused with a sentence** that ends "Turn the sandbox on to put it down by
  hand." Putting a card down unpaid against an opponent would be cheating it, so it is never done
  unasked.
- **Sandbox on, in the main phase or a response: it is played unpaid** (`unpaid`): cast without paying
  its mana cost (CR 118.9, under a `CastFromHandFree` emblem held only while the cast is made —
  [goldfish.md](goldfish.md)), so its cast and enter triggers happen (issue #1075), told as `cast`.
  Only when even that is not legal is it put where it would have gone — a permanent onto the
  battlefield, an instant or sorcery into the graveyard — told as `put` and logged "Cast Ponder ·
  not paid for". A commander from the command zone still raises its
  tax (CR 903.8). Only when the rules offer no way: a card with one way is played, and one with
  several is asked about, sandbox or not.

A card elsewhere than the hand or the command zone is cast when the rules offer a cast of it there
(a foretold card in exile, flashback in the graveyard); else it is activated rather than played,
and in the sandbox one with nothing to activate is put onto the battlefield (a double-click on a
graveyard's creature).

**An opponent's card the rules let the reader cast is the reader's to cast** (issue #1713, CR
601.2a): Hostage Taker's hostage in its owner's exile, Dire Fleet Daredevil's instant, a spell
"from any graveyard". Every seat's graveyard and exile carry the reader's offers, so the card is
`castable` where it lies (until then only the reader's own seat had them, and the opponent's zone
dialog's Cast was never lit), and `play` takes it whoever owns it — by the rules alone: the
sandbox's ways (unpaid, put, activate) stay on the reader's own cards. phase decides what is
offered; a permission it does not grant yet (Gonti's "look at and cast") is not.

**`tapForMana`** taps one of the reader's permanents for mana by the rules (CR 605.3a), **sandbox
or not** (issue #1326, 2026-10-21): the reader picks which lands pay for the next spell rather than
`Auto`. It is phase's own list for a board (`activatable_mana_actions_for_player`, which its
land-tap reducer checks a tap against): a land's `TapLandForMana`, one per kind of mana it makes,
and any other permanent's mana `ActivateAbility` (Sol Ring, a ready Llanowar Elves). One way is
taken; several (Savannah's {G} or {W}) are the board's own `ManaChoice` prompt, each answer's
`label` the mana it makes (`Green`); none is a refusal. A source of any color (Commander's Sphere,
a Treasure) is one way whose ability asks the engine's own `ChooseManaColor`, and each answer's
`label` is its mana too — `Black`, or a `Combination`'s types with a space between (`White Blue`),
never the choice's shape (`SingleColor`, issue #1363). **The mana floats in the pool** — the mana
table's Pool row — and the next cast spends it before tapping anything else. Unspent, it empties as
the step or phase ends (CR 500.4), as the rules have it; there is no mana burn. The reader keeps
priority: nothing plays on after a tap, so a step they stopped at is not passed over. It is told as
the reader's `tapped`, and undone like any action. `canTapForMana` is on each of the reader's
battlefield cards the rules would tap now, read once per view like `castable`. It is not a sandbox
action: it is a rules action, so the sandbox's gate does not touch it.

**Inside a payment window too** (issue #1743, from the phase.rs parity audit). phase's own board
lights the sources up and lets the player tap them while a cost is paid (`ManaPaymentUI.tsx`), and
so does this one: `mana_ways` answers in `ManaPayment`, `ManaAbilityManaPayment` and
`UnlessPayment` (`paying`) as well as at priority, `run` takes `tapForMana` there before the
prompt's refusal, and `canTapForMana` is drawn through the prompt (not while the board asks its own
`ManaChoice`). The cast being paid keeps its `Pending`, so `cancel` takes the whole cast back, the
taps with it; the window stays open after a tap, and the reader taps on, pays (the window's
`PassPriority`, said "Pay") or cancels. A window the reader could tap a source in is never a
`sole_answer`. `UnlessPaymentChooseCost` is left out: phase's reducer has no tap arm there, and
phase's board leaves it out too.

**A source that sacrifices itself is asked about.** The reader's casts and activations are stamped
`AutoExceptSacrificialMana` (`ask_before_sacrificing`, in `apply`), as phase's client stamps them
(`castPaymentMode.ts`): paid automatically, except that a Treasure or a Lotus Petal is the engine's
question, `ManaSourceSelection`, never spent without asking. phase's flat `legal_actions` leaves
every mana ability out, so its sources are read off the question's own `options` (`answers`), one
`ActivateManaSource` each — named by its source card, so a click on it on the table picks it — beside
`BackToManaPayment` ("Pay another way"), which opens the payment window and is an answer, never a
take-back. An activation phase offers only as `Manual` keeps its mode.

**`concede`** is phase's `Concede` (CR 104.3a, issue #1746), offered as the game menu's Concede
and asked about first (`EndGameDialog`). The rules never list it among the legal answers, and it
is taken at any stage of an unfinished game — the opening hand, a question, a lobby's `waiting`
— for the acting person's seat (a guest's `act_by` concedes the guest). Whatever the reader had
half made goes with them. Against the goldfish it ends the game as a loss (its emblems do not stop
a concession), in a duel the other side wins, and in a four-player game the others play on without
the reader (CR 800.4a). Once the game is over it is refused, like every other action.

**`specials`** are the rules' answers at the reader's priority (`main`, `respond`) that belong to
no card — phase's own `source_object` is `None` — passing aside: paying to end a Licid's effect
(CR 116.2c, `EndContinuousEffect`), which phase's client offers as buttons beside Pass
(`end_continuous_effect_offers`), and any other the engine lists. Each is a `PlaytestOption` read
as a prompt's are, with the effect's card in `label` (`source_name`) and what it costs in `cost`
(`{W}`, by phase's own shard symbols); `special { index }` takes one. A special action uses no
stack (CR 116.1), so the reader keeps priority at the decision they took it at (`play_on`'s
`held`). The foot draws one button for each beside the stage buttons (`combat.ts`'
`specialButtons`). None in a replay frame.

**`foretell`** takes phase's `Foretell` special action for a hand card (CR 702.143a): {2} paid
from untapped mana, the card exiled face down and foretold. It is refused, saying why, off the
reader's turn or with {2} out of reach. **What the rules offer is on the card**: `canForetell` on a
hand card the engine would foretell now, `canActivate` on a hand, graveyard or exile card it
would activate an ability of (cycling, unearth), `castable` on a graveyard or exile card it would
cast now,
`foretold` on a foretold card in exile — each read off the legal actions once per view, and never
set in a replay frame. An opponent's face-down exiled cards are not in their seat's `exile` at all.

**An opponent's face-down card is nameless everywhere it is described** (issue #1142): a morph or
a manifest on their battlefield, a face-down spell on the stack, a hideaway or foretold card in
exile. One check, `session.rs`' `concealed` (face down, and neither owned nor controlled by the
reader, CR 708.5), keeps its name and its printing out of the table's `GameCard` (only phase's
face-down characteristics, `cardId` `null`), the stack, a prompt's card and a trigger's cause,
and the log's `cast` and `moved` (`name` `null`: "The opponent cast a face-down spell", "The
opponent's face-down card was exiled"). The reader's own face-down cards are theirs to look at.

**`activate`** takes every legal action of a permanent's: an ability, equip, crew, station,
saddle, transform, turn face up. These are found by the source field in the action's data
(`names_source`). Mana abilities are not on the list, since a cast pays its own mana. A hand
card's own abilities are taken the same way (issue #1431): cycling (CR 702.29a), typecycling,
channel — phase offers each as an `ActivateAbility` of the card in hand. `canActivate` is on each
hand card the engine would activate now, read once per view like `canForetell`, and the hand
card's menu offers Activate ability only then; Play never falls back to it, so a double-click
never discards a card to its cycling. **A graveyard card's abilities are taken the same way**
(issue #1714): unearth (CR 702.84a), embalm, eternalize, scavenge, encore — phase synthesizes
each as an `ActivateAbility` whose `activation_zone` is the graveyard (`database/unearth.rs` and
its neighbours), so it is on the legal actions only while the card is there and its cost can be
paid at sorcery speed. `canActivate` is on each graveyard or exile card the engine would activate
now, and the graveyard's look-through dialog carries an Activate beside its Cast, sandbox or not.
Unearth itself is all phase's: the card returns with haste, is exiled at the beginning of the next
end step, and is exiled instead if it would leave the battlefield.

**A cast can be taken back until it is on the stack.** `play`, `activate` and an answer to a board
question each keep a checkpoint (`Pending`) while the engine asks the reader how to make the cast.
`cancel` restores it. The first time priority is passed with the spell on the stack, the
checkpoint is dropped: the spell is cast, and the AI may already be answering it.

**The sandbox is a setting** (`setSandbox { on }`, `view.sandbox`), the owner's decision of
2026-10-17: **off by default against the AI, on against the goldfish**, and the reader's to turn on
or off at any stage. Like `setStops` it changes nothing on the table, plays nothing on, and is not
remembered by undo. Its actions are a hand on the table: move a card anywhere, tap, untap all,
counters, counters on each creature, token copies, preset tokens, draw, mill, shuffle, life totals, a player's counters and the pool's mana — phase's debug actions,
which the engine permits for the reader's seat (`debug_permitted`) and never for the AI's.

- **Off,** every one of them is refused: "That changes the game by hand. Turn the sandbox on in the
  game menu to do it." `run` checks it first (`is_sandbox`), so no action slips past.
- **On,** they are taken **wherever the game waits on the reader to play or to declare** (issue
  #1522, 2026-11-10; until then the main phase only): their main phase, `respond` — the opponent's
  spell, combat after attacks or after blocks, or any step they stopped at, so a reader who wants to change the
  table in the opponent's upkeep sets a stop there — and the `attack` and `block` steps (`edit`).
  phase's `apply` takes a debug action whatever it waits for, and re-reads the declare steps'
  attackers and blockers after one (`refresh_combat_declaration_waiting_for`), so a creature
  tapped by hand mid-declaration is no longer offered. Tap the last one that could attack and phase
  makes the empty declaration itself (CR 508.1a: it is then the only one), and the game plays on
  to the second main phase as after declaring no attack. **The reader stays where they were**: in
  the main phase the game plays on as after any play (an edit's trigger resolves, and the reader
  is home again); anywhere else `play_on`'s `held` stops at the first priority or declaration it
  comes back to, so neither a response's window nor a stop is passed over because the table
  changed (`stopped_at` would otherwise let it go by). **Not in a question** (`prompt`, a cast
  half made among them): phase does not re-read a question's answers after an edit, so it is
  refused, "Answer the question first, or cancel it."; nor at the opening hand ("Keep or
  mulligan the opening hand first."). They are taken on the
  reader's own cards anywhere and on **any card the table shows**: an opponent's battlefield,
  graveyard, exile and command zone (`editable`). **Never an opponent's hand or library**, which
  the reader may not see: "That card is in a zone you cannot see." Every emblem is out of reach
  too: no move, tap or counter takes one (CR 114.5 — it is not a card).

**A card is put under any player's control by hand** (`control { id, seat }`, issue #1713,
2026-11-20): an opponent's permanent taken ("Gain control"), the reader's given away ("Give
control to the opponent"), and a permanent card in a graveyard, in exile or in the command zone
put onto the battlefield under that player's control — a reanimation or a theft acted out when the
card that does it is one phase does not play. A permanent changes controller where it lies
(phase's `SetController`, which writes Layer 2's base, so a later layers pass keeps it); a card
elsewhere is put onto the battlefield first, as `move` puts it, with its intrinsic counters. It
stays its owner's card: it leaves to its owner's zones. **It is summoning sick for its new
controller** (CR 302.6): phase's own control change re-applies sickness in its layers, which do
not see a debug change, so `control` sets it. **A permanent in combat is refused** — CR 506.4
would take it out of combat, which no debug action does — and so is a card that is not a
permanent card ("… is not a permanent card"), or a player out of the game. Told as `controlled`:
whose card, where it was, who controls it now ("Gained control of the opponent's Hill Giant",
"Put the opponent's Hill Giant onto the battlefield under your control").

**Mana is put in the reader's pool by hand, or taken out of it** (`mana { kind, delta }`, issue
#1723, 2026-11-25): the mana a card phase does not play would have made — or one the reader would
rather not wait on — and a pool set up to try a line. Added through phase's own `AddMana` debug
action, which stamps each unit as produced mana is, so a cast spends it like any other; taken by the
pool's own `spend`, since phase has no debug action that takes mana away. Only the reader's pool:
an opponent's mana is theirs to make. It floats until a cast spends it or the step ends (CR 500.4),
as tapped mana does. Taking more than is floating takes what there is; taking from none is refused
("There is no green mana in your pool to take away."). Told as `manaChanged { kind, delta,
floating }` ("Added two green mana to your pool"). The board draws it in the mana table: with the
sandbox on, its Pool row is always there, each type a vertical stepper (`+` above, `−` below, a
typed amount sent as the difference), greyed while the sandbox's moves do not work. A rules tap
(`tapForMana`) never goes through it: a land tapped by the rules sets off what watches mana being
made (Caged Sun, which phase plays, issue #1723), and the sandbox's mana sets off nothing.

**A player's counters are given or taken by hand** (`playerCounters { seat, kind, delta }`, issue
#1775, 2026-12-06): poison, experience, energy, rad and tickets (CR 122.1), on any seat, as a life
total is — the counters a card phase does not play would have given (Daxos the Returned and
Kalemne, Disciple of Iroas have gaps at the current rev; Mizzix, Ezuri and Meren are played in
full, and their experience counters reach the seat's `experience` and the log by the rules), or a
count set up to try a line. phase's own `ModifyPlayerCounters` (`ModifyEnergy` for energy, which
it keeps apart), which sets the count without the counter-placement event: nothing that watches
counters being put is set off, as a card's `counters` sets off nothing. Taking more than the
player has takes what there is; taking from none is refused ("There are no experience counters to
take away."), and so is speed, which is no counter (CR 702.179), and a player out of the game.
Told as the rules' own `playerCounters { seat, kind, delta, total }` ("You got one experience
counter, up to 3"). The board offers it on each plate's right-click menu (`playerMenu`) while the
sandbox's moves work: an Add and a Remove row per counter, Remove greyed at none.

**A permanent put onto the battlefield by hand enters with its intrinsic counters** (issue #1333):
a planeswalker its loyalty and a battle its defense (CR 306.5b, 310.4b), phase's own
`intrinsic_etb_counters` added after the move (`enter_with_counters`). phase's debug move is inert
and left them off, so a planeswalker put down had 0 loyalty and could never pay for a loyalty
ability — its emblem's among them. Counters only: a put still fires no enter trigger.

**A counter on each creature is one press** (`countersEach { kind, delta, everyone }`, issue #1773):
the game menu's "Counters on your creatures" and "Counters on every creature" put one of a kind on
— or take one off — each creature on the battlefield, the reader's own or every player's. Its
kinds are the two P/T counters, shield and stun (CR 122.1c, 122.1d) and phase's keyword counters
(`KEYWORD_COUNTERS`, CR 122.1b), each by the name `parse_counter_type` reads; a removal row is
offered for every kind those creatures carry. A creature is the engine's (its types after layers,
so an animated land is one), a phased-out one is passed over (CR 702.26b), and so is one with
none of the kind to take; nothing left to change is a refusal. One edit is one fact,
`countersEach { kind, delta, creatures, everyone }` — "Put a +1/+1 counter on each of your 4
creatures" — and one undo.

The AI may well notice: it reads the state as it is. Tokens wear each deck's own printings, every
seat's ([goldfish.md](goldfish.md#the-table), _A token wears the deck's printing_). The hybrid model
it comes from is [goldfish.md](goldfish.md#the-hybrid-model-what-is-a-rule-and-what-is-a-hand)'s.

**A refused action changes nothing**: `act` takes the whole `Moment` before every action and
restores it on any `Err` — the engine's checkpoint and the session's own place in the game: the
board's own question, a cast half made, the turn being ended, the stop last stopped at (issue
#1143; the checkpoint alone left a refused answer's question gone and an `endTurn` that failed
still ending the turn). The page keeps the last view on a refusal, which is the game as it stands.

## Undo and redo

**`Ctrl+Z` goes back to the reader's last decision, with everything the opponent did after it;
`Ctrl+Y` or `Ctrl+Shift+Z` comes forward again** (issue #1022, 2026-10-14), against the AI and the
goldfish alike. The chords are the shortcut catalogue's
([keyboard-shortcuts.md](keyboard-shortcuts.md#undo-and-redo-on-the-game-boards)), under the
`playtesting` scope from the setup page and the `goldfish` scope over the deck editor (`returnTo`).
**Undo** and **Redo** also head the game menu (`gameMenu`), greyed when there is nowhere to go and
while the engine is busy, for a reader who does not know the chords.

**The history is the engine's, and it is whole games, not inverses**
(`crates/grimoire-play/src/history.rs`). Before every action it takes, the session keeps the game
as it was. `GameState` is persistent (`im`), so a clone is a handful of reference counts. Going back
is restoring one, which is exact for every action the board has, the rules' and the sandbox's
alike; an inverse per action would be a second rules engine. A new action ends the redo trail. A
hundred actions back is the limit (`UNDO_LIMIT`).

**On the wire they are actions**, `{ type: "undo" }` and `{ type: "redo" }` on `playtest_act`: no
new command, the engine's stack and the slot as for any action. They answer with the board as it
was and no facts, and the view's `canUndo` and `canRedo` say whether either has anywhere to go. A
refused action was never taken, so it is not remembered; nothing to undo is a refusal like any
other.

**What a moment holds**: the checkpoint (the `GameState`, the printings, the mulligan count, **the
AI's dice**, the players told out, and the goldfish's `dead_on`), and the session's place around it
— a cast half made (`Pending`), the board's own question, the end told, the turn being ended, the
stop last stopped at. The dice are why redo restores rather than replays: the AI's turn after a redo
is the one the reader saw, not a new roll. An undo after a different choice is a new roll, and the
AI may well play otherwise. `dead_on` is why an undo past the goldfish's killing blow brings it back
to life on its plate.

**The log is the page's**, so the page keeps its side of the history the same way:
`features/playtesting/undo.ts`' `LogBook` holds the whole log as it stood before each action, by
the engine's own rules and limit so the two walk in step. Whole logs rather than a count of the
lines an action added, because a replay logs its beats one by one, or merged when it is skipped or
motion is reduced, and a count would have to agree with every way of logging them.

**One action is one step back, and an action is the reader's.** The AI's turn is never a moment of
its own: it happened inside the reader's action that passed to it, so undo lands where the reader
last decided, never in the middle of the opponent's turn. Undo and redo answer with no facts and no
frames, so nothing plays back. **The stops, the sandbox and holding priority are settings**
(`setStops`, `setSandbox`, `setHold`): not remembered, and left as they are by undo. A finished game can be undone too, which is how a reader takes back the play
that lost it.

## What the reader may see

Each opponent's hand and library are **counts** (`handCount`, `library`), the goldfish's too.
Their `libraryCards` are always empty on the wire, and the sandbox never reaches them. **The
reader's own `libraryCards` (top first) are sent only while the sandbox is on**, for its library
dialog's look and search (issue #1749): CR 401.2 hides a library's order from its owner too, and
phase's projection hides every library card but a top the player may look at or that is revealed
(`libraryTop`). The opening hand's _In the library_ figure is a count of its own,
`MulliganView.libraryLands`.

**What phase's own projection shows the reader, the board shows** (phase 0.132.0 parity,
2026-11-25; `Sight::of`). Every view asks phase's `filter_state_for_viewer` for the reader's
seat — the projection phase's own client draws from — and sends a hidden card only when it says
the reader may see it (`display_visible_to_viewer`). Positions are read off the game, never off
the projection, which reorders a library's hidden cards. From it:

- **A library's top** (`libraryTop`, `libraryTopRevealed`, issue #1722), drawn face up on the
  pile and pointed at for the preview, sandbox or not: the reader's own they may look at any
  time (Future Sight, Vizier of the Menagerie, Bolas's Citadel), or anyone's played with the top
  card revealed (Courser of Kruphix). Its `castable` and `canActivate` are the rules' offers there
  — a land, a cast, a plot — taken by `play` and `activate` with the sandbox off.
- **An opponent's hand**: `hand` holds the cards the reader may see — revealed (Telepathy, "reveal
  your hand") or known since they last saw them (Thoughtseize, Peek) — and `handCount` all of them.
- **Exile**: every card a seat owns there; a face-down one the reader may not look at (another
  player's foretold or hideaway card, the reader's own Necropotence exile) is a nameless
  `faceDown` card, drawn as a back, and one they may look at or play (Gonti) has its name and may
  be `castable`.
- **The reader's own face-down permanent** is the card underneath to them (CR 708.5): its name and
  printing, `faceDown` set (the session reads phase's `back_face`, as its projection writes it for
  the controller).
- **A question's `shown`**: the cards the reader is privately looking at as it is asked (phase's
  `private_look_ids`) and a cast offer's `hit_card` (a cascade's or a discover's).

### The engine's presentation facts (issue #1747)

The same projection feeds phase's `derive_filtered_views(state, projected, Some(reader))` — the
derived views phase's own client draws its HUD from — **once a view** (`view_as`), replay frames
included. The board words them (`packages/ui/features/playtesting/play/details.ts`); it decides
none of them:

- **A stack item's details** (`stack_entry_details`, `stack_revealed_cards`): `modes` (the modes
  chosen, the engine's words), `paid` (X, kicker, an additional cost, a way to cast, convoke, the
  mana spent), `causes` (every event of a batched trigger, when it stands for more than one —
  `cause` stays the first), `copy` (a copy of a spell, CR 707.10, the object's own `is_copy`) and
  `revealed` (the names revealed for it). The stack card carries a "Copy" or "X=3" chip; the rest
  is under the pointed card's preview and in its spoken label. phase's trigger-context labels are
  English sentences, so `causes` is read with the session's own `cause` instead, by the reader's
  `Eyes`.
- **Exiled with** (`linked_exile_ids`): `exiledWith`, each battlefield permanent and the cards in
  the exile piles linked to it (CR 607.2a) — Banishing Light, Banisher Priest, an imprint or
  Hideaway card. Read off the projection, so a face-down card stays one the pile draws as its back
  ("a face-down card" under the preview). The preview says "Exiled with it: …" on the source and
  "Exiled with …" on the exiled card. phase links a card exiled "until … leaves the battlefield"
  and an imprint; the old Oblivion Ring wording (two triggers) carries no link at this rev.
- **The storm count** (`storm_count`): `storm`, after the turn's facts on the middle line once it is
  more than 0.
- **The turn order** (`turn_order`): `turnOrder`, the current turn first, a player twice in a row an
  extra turn. phase leaves it empty with two seats or fewer in the game, so the middle line's
  "Next" chips are a table of three or four's.
- **Player conditions** (`player_status`): each seat's `conditions` — can't win, can't gain or lose
  life, can't pay life, can't cast, can't activate, may cast only from some zones — red marks on
  the plate, beside its standing. A `source` is sent only when the table shows that card.

**What it costs** (measured 2026-11-26 on a four-player game's turns, release build,
`derived_views_cost_beside_the_projection`, an ignored test in `playtest/tests.rs`, 250 views
over six rounds' states): the projection `filter_state_for_viewer` costs **0.86 ms** a view, and
`derive_filtered_views` over it **0.16 ms** more — about a fifth on top of what every view already
paid. One call answers all five facts from the projection already made; deriving each by hand
would walk the same state five times, and phase's own pieces (`storm_count`,
`turn_order_views`, `player_status_views`) are private to it in any case.

An opponent's draw is `drew` with no name, and a card going back from their hand to their library
is not told at all. The AI itself reads the whole `GameState`. Whether it plays as if it knows the
reader's hand is phase's business, not this board's.

## The commands and the wire

| Command                                                               | Does                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playtest_start(game, deck_id, variant, opponents, difficulty, seed)` | Reads every deck (`play::deck_cards`), deals, and answers with a `PlaytestStep` at the reader's opening hand. `game` is the page's fresh name for the deal; `opponents` is up to three `PlaytestOpponent { deckId, variant }`; **none is the goldfish** (`difficulty` unused). A fresh game replaces any other, from the moment the call arrives. |
| `playtest_act(game, action)`                                          | One `PlaytestAction` on `game`, and everything the opponents do after it until the reader next decides. A refusal is one sentence and leaves the game exactly as it was; a game since replaced is refused.                                                                                                                                        |
| `playtest_end(game)`                                                  | Drops `game` — at once, even mid-action — and leaves a newer one be.                                                                                                                                                                                                                                                                              |
| `playtest_support(deck_id, variant)`                                  | What the engine plays of a deck, before a game: a `DeckSupport` (its different cards, and the `UnsupportedCard`s phase reads only in part). See [the setup page](#the-setup-page).                                                                                                                                                                |

**One game at a time, in one slot** (`PlaytestSlot`: `Empty | Dealing | Busy | Game`), the
goldfish's game and the AI's alike. An action takes the game out of the slot onto the engine's
thread and puts it back after, so a call while one runs is told "The opponent is still thinking."
rather than waiting. If the engine panics, the game is lost and the slot empties.

**Every game has the page's name, and every call names its game** (issue #1141, 2026-10-20). A
start claims the slot for its game as it arrives (`Dealing`), so the game it replaces is gone at
once; an action puts its game back only if the slot is still `Busy` with that name, and an end
empties the slot only if it holds that name — even `Busy`. So a board that leaves while the AI is
mid-turn ends its game then, and the turn's answer drops it; a new board's deal is never
overwritten by the old board's late answer; and a late action or end from a board that has gone, or
from another window's, never touches a newer game. On the page the name is drawn like the seed,
fresh per deal (`play/heldGame.ts`), and an action still queued when its deal is put away is not
sent. All four commands are on
`command_table::DESKTOP_ONLY`. The goldfish board's own three (`goldfish_start`, `goldfish_act`,
`goldfish_end`) and its slot were removed on 2026-10-17, when its game became this one; the
desktop's `facts` and `token_facts` live in `playtest/mod.rs` now.

**The view is sent, never the state.** The whole `GameState` is hundreds of kilobytes. The view is
what a board draws: each zone's cards, the lives, the mana open, the library, and the tokens the
deck makes. The page sends actions one at a time, in order (`HeldGame`'s serial queue), so
each is read against the view it was made from.

**The wire** is `playtest/view.rs` ↔ `packages/ui/lib/ipc/playtest.ts`, built on the table's
shared types in `view.rs` ↔ `packages/ui/lib/ipc/table.ts`: `GameCard`, `Lane` (`GameLane`),
`CardCounter`, `TokenOffer`, `Place` (`GamePlace`), `Seat` (`GameSeat`, a stop's side),
`MulliganView` and `ManaTable`, which the pieces in `features/playtesting/table/` draw. A player is
`PlaytestPlayer`. The goldfish adds no type of its own, only fields (2026-10-17):
`PlaytestView.sandbox`, `PlaytestView.goldfish`, `PlaytestSeat.deadOn`, and the action `setSandbox
{ on }`; and the sandbox's facts `put`, `tapped` and `counters` gained `seat`, since a card the
reader moves by hand may be an opponent's. Tapping for mana (issue #1326) added `GameCard.canTapForMana`
and the action `tapForMana { id }`, and reuses the fact `tapped`. `ipc.test.ts` holds every struct field for field, every
`PlaytestAction` and `PlaytestHappened` variant and field, and the string unions (`PlaytestStage`,
`PlaytestPhase`, `Difficulty` and the rest).

**Facts come from phase's events** (`tell`). Each applied action returns `GameEvent`s, and so does
each of the AI's actions. They become the log's facts:

| Event                                                             | Fact                                                                                                                                          |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `TurnStarted`                                                     | `turnBegan`                                                                                                                                   |
| `LandPlayed`                                                      | `played`                                                                                                                                      |
| `SpellCast`                                                       | `cast`                                                                                                                                        |
| `AbilityActivated` (not mana)                                     | `activated`                                                                                                                                   |
| `Foretold`                                                        | `foretold`, naming the reader's own card only; its move from the hand to exile is not told again                                              |
| `ZoneChanged`                                                     | `moved`, or `drew` (library to hand). A move to or from the stack is the cast, and is not told again                                          |
| `AttackersDeclared` / `BlockersDeclared`                          | `attacked` / `blocked`                                                                                                                        |
| `DamageDealt` to a permanent                                      | `dealt`, naming the permanent by id and seat (damage to a player is its `LifeChanged`)                                                        |
| `LifeChanged`                                                     | `life`: the change and the total after it                                                                                                     |
| `TokenCreated`                                                    | `tokensCreated`, with consecutive tokens of one name counted together                                                                         |
| `EffectResolved` of a `CreateEmblem`                              | `emblem`: whose it is and the card that made it, read off the new emblem itself (issue #1333)                                                 |
| `CounterAdded` / `CounterRemoved`                                 | `countersChanged`: the permanent, the counter's kind and the change (issue #1748)                                                             |
| `PermanentTapped` / `PermanentUntapped`                           | `becameTapped`: only a tap an effect made (phase's `caused_by`), never for mana, an attack or a cost; consecutive ones of one player's merged |
| `AbilityTriggered`                                                | `triggered`, naming the source                                                                                                                |
| `ControllerChanged`                                               | `controlled` with `byHand: false` (the sandbox's own is `byHand: true`)                                                                       |
| `Transformed` / `TurnedFaceUp` / `TurnedFaceDown`                 | `transformed` / `turnedFaceUp` (always named: face up is public) / `turnedFaceDown`                                                           |
| `Attached` / `Unattached`                                         | `attached`, with `attached` false for an unattach; `to` is `null` for a player                                                                |
| `CreatureDestroyed`, `PermanentSacrificed`, `Cycled`, `Discarded` | `removed` with its `how`, told in place of the card's `moved`                                                                                 |
| `EnergyChanged`, `PlayerCounterChanged`, `SpeedChanged`           | `playerCounters`: the kind, the change and the total after it                                                                                 |
| `RoomEntered` / `DungeonCompleted`                                | `roomEntered` / `dungeonCompleted`                                                                                                            |
| `VoteCast` / `VoteResolved` / `Clash`                             | `voted` / `voteResolved` (each choice's votes) / `clashed`                                                                                    |
| `ExtraTurnCreated`                                                | `extraTurn`                                                                                                                                   |

**Every seat's events go through phase's own filter first** (`shown_to`, over
`filter_events_for_viewer`, issue #1748), the event stream's counterpart of the state's
`filter_state_for_viewer`. An event phase would not send a seat is told to it only as a card that
moved, never named (a hidden draw, a hidden find, a manifest), and any other kind not at all, so an
event `tell` learns later can never say what that seat may not see. The filter keeps
the order and drops only zone changes, mills, hidden-search views and draws, so `shown_to` finds
those again by their data and any other event by its kind (`is_sent_as`). Since phase 0.148.0 a
draw the seat may not see is sent as a count with no card (`CardsDrawn`), which counts as not
shown.

A sandbox action's events are not told. The action's own fact says what the reader did.

**Replay frames.** A step's `frames` are the table after each thing worth showing on the way: each
of the AI's decisions that the log tells, and each of the reader's auto-passes that led somewhere
(a spell resolving, combat damage). Each frame is a view with the stage `watching` and no prompt,
attack or block offered, so whose question it was stays hidden. The opponent's hand stays a count.
An AI decision's frame is drawn from the state phase hands back with it (`AiActionResult.state`):
it is swapped into the session for the view and straight back out, two pointers for persistent
state. A step answers with at most 80 frames, and the final `view` comes after them.

**Attacks name what they attack.** `attack` takes `{ attacker, target }` pairs: `target` is a
planeswalker's or a battle's id, or `null` for the opponent. In the attack stage, each attacker's
`targets` come from phase's per-attacker map (`valid_attack_targets_by_attacker`), falling back to
the step's aggregate list. The combat view's `attacks` give every attacker's target, both seats',
so the board can draw arrows.

**A stack item names its targets** (issue #1071). Each `PlaytestStackItem` carries `targets`, the
ids of the cards it targets that the table shows (a permanent, a card in a graveyard, in exile or in
the command zone, another spell on the stack), and `targetPlayers`. They are read from the entry's
`ResolvedAbility` and its `sub_ability` / `else_ability` chain, and from an equip's creature
(`stack_targets`); a target in a hand or a library is left out, as the reader may not see it.

**A printing follows its card.** phase keeps an object's id across zones and bumps its
`incarnation`. The session still re-homes a printing whose object is gone, by seat and card
(`follow_printings`), so a deck's second art stays on its card wherever the card goes. An object is
named by the face it shows, so every face of a card of several faces is read as the card
(`card_names`, issue #1144): a Pathway or a Bala Ged Recovery played as its back face keeps its
printing, and a commander on its back face is still the commander — its tax, its tile, its way back
to the command zone. A face named as another card of that seat's deck is not read so: the name is the other
card's (Demonic Tutor beside Emeritus of Woe, issue #1798).

**A card is drawn by the side it shows** (`face`, issue #1804). Beside every `cardId` the table
draws from — `GameCard`, `PlaytestCardRef`, `PlaytestStackItem`, `PlaytestCommanderDamage` — is the
side of that printing, as `cardImageUrl` takes it: 1 for the back of a transforming or a modal
double-faced card, 0 for everything else, a split card, an adventure and a token's printing
included (`cards::back_name`, `picture_of`). It was not sent at first, and the board asked for the
front of every card, so a transformed Liliana had her planeswalker's name and loyalty under the
healer's picture. The side is read off the shown face's name, as the printing is: phase's
`transformed` is not set on a modal card played by its back.

**Emblems are on the wire, the game's and only the game's** (issue #1333, 2026-10-21). Each
`PlaytestSeat` carries `emblems`, every emblem in the command zone that seat controls (CR 114.2),
oldest first: a `PlaytestEmblem` with its `source` (the card that made it, from phase's
`emblem_source`, so a planeswalker that died paying for it is still named), its abilities' words
(`text`, phase's descriptions of its statics, triggers and abilities) and a `cardId` — the emblem
the deck keeps for that source among its Tokens & Emblems (`DeckTokens::emblem_of`: `<source>
Emblem` by name, else the one emblem naming the source among the cards making it). The session's
own emblems are never listed: the goldfish's two `rules` and the sandbox's `free` cast's are the
board's machinery, not the game. Before this an emblem was in no list at all — `command` keeps
commanders only — so a planeswalker's emblem worked but could not be seen. **phase applies
them**: an emblem's statics and triggers work from the command zone (`create_emblem::grant_emblem`,
CR 114.4), and the session only reads them. An emblem is in the `GameState`, so a `Moment` keeps
it, and undo and redo take it back and bring it again like anything else. A card's effect from an emblem (its
`effects`, issue #1327) names the emblem as Scryfall does, `<source> Emblem`, never the object's
bare "Emblem".

## The setup page

`packages/ui/features/playtesting/PlaytestSetup.tsx`, under the Playtesting rail entry: a game
lobby (redesigned 2026-10-21 from the "Playtest Lobby Redesign" canvas, option A). Its top row is
the page bar (`components/PageBar.tsx`), across both halves as on the Decks page: the trail
`Playtesting ›` and the drawers above the open one, the level on screen as the title ("All decks",
"Every deck" or the folder), its counts, and "Picking for" and "View all" at the right end — the
wall's own heading row, drawn as the bar rather than as a row of its own under it. Two halves:

- **The wall, on the left** — the reader's decks drawn and walked exactly as the Decks page draws
  them, with every managing hand taken off. The tiles are `DeckPickTile`, `DeckFolderPickCard` and
  `ParentDeckFolderPickCard`: the gallery's `DeckTile`, `FolderCard` and `ParentDeckFolderCard`
  faces (`DeckTile.tsx`, `FolderCard.tsx`) with no menu, drag, rename, tray or Create. The grid
  tracks and each deck's colour band and bracket pill are `features/decks/deckWall.ts`'
  (`wallStyle`, `useDeckWallMarks`), shared with the gallery; the order is the gallery's
  remembered sort, the zoom its `cardZoom.deckGallery`. Folders are walked by their cards, the
  "Up one level" tile and the page bar's trail (`Page trail`), whose `Playtesting` crumb goes back
  to the top level. **Typing a name or pressing a
  format searches every deck**, folders left out (the gallery narrows the drawer on screen
  instead): the reader is looking for one deck to play. Archived decks are left off.
- **The table, on the right** — **Gamemode** (three tiles: "Goldfish", "Duel", the default, and
  "Four-player", each drawn as its table), **Seats** (one row per player: "You", then "Opponent"
  or "Opponent 1" to "Opponent 3"), **AI skill** (five segments, "Very easy" to "Very hard",
  starting on Medium), **Plays first** ("Coin flip", the default, "You" or "Opponent" — issue
  #1751, `PlaytestPicks.first`, sent only when it is not the coin flip) and **Start game**.

**One seat is always the one being picked for** — `aria-pressed`, ringed in accent, and named over
the wall ("Picking for Opponent 2"). A deck pressed on the wall sits there, and the next empty seat
round the table is up; pressing a seat makes it the one picked for, so a seated deck is swapped by
pressing its seat and then a deck. A seat's ✕ empties it. A seated deck's tile wears a ring and a
plate per seat it is in ("You", "Opp 2"). A deck with a plan seats with the editor's Theory | Actual
switch, Theory first. Start is `aria-disabled` until every seat the gamemode plays has a deck, and
the line under it says which seat is missing one. Any deck may sit in any seat, twice over; a duel
of one deck is labelled "A mirror match." The last picks — gamemode, all four seats, skill — are
kept for the window's life in `viewMemory("playtesting.setup")`, never in storage; the wall's
folder and filter are the page's own state.

**"Goldfish"** takes every opponent's seat and the skill away: the goldfish is no deck and plays at
no skill, so Start waits for the reader's deck alone, and the board opens against it with the
sandbox on, exactly as the deck editor's "Goldfish this deck" does. The seats a gamemode does not
play keep their picks.

### What the engine plays of a deck (issue #1078)

phase's parser reads most cards whole. A card it reads only in part is still dealt and played, as
a body with a cost and a type, but the parts it could not read do nothing. So the setup page marks
each deck — as marks, with the sentence as the mark's name and hint rather than printed:

- **On the wall**, a tile whose deck has cards played only in part (in the list it is first dealt
  from) wears a red (`--destructive`) `TriangleAlert` and the count in its art's top-right corner.
  It was gold — a caution — until 2026-10-22, when the owner asked for red: a card played in part
  is behaviour that does not work, and gold on this gold-accented app did not say so loudly
  enough. A deck played whole wears nothing there.
- **On each seat**, the seated deck's verdict in the list picked there: a green `CircleCheck`, or
  the red `TriangleAlert` and count as a button whose name is the sentence ("The rules engine plays
  23 of 24 cards in full; 1 card is played only in part.") and which opens, under the seat, the
  cards with their copies and what phase leaves out of each — each beside a `thumb` of its first
  printing (issue #1325), so a card is known by sight as well as by name. A check that failed is a
  dim `CircleHelp`.

**The verdict is phase's own.** `grimoire-play`'s `support.rs` parses each face exactly as a game
does (`cards::parsed_faces`, `build_oracle_face`) and asks `engine::game::coverage::card_face_gaps`,
the check behind phase's coverage report and its deck builder's "N of M supported". A gap is
phase's label (`Effect:…`, `Trigger:…`, `Keyword:…`, `Static:…`, `SilentDrop:2_of_3`), and
`features/playtesting/support.ts`' `gapWords` puts it in words. Two printings of one card are one
card, their copies summed.

**Each card is parsed once per window.** The host holds a `SupportCache` (`PlaytestSupport`) keyed
by oracle id, behind one lock, so a burst of questions parses each shared card once. The page asks
about the seats' decks at once and about the rest **one at a time** (`usePlaytestSupport`), so a
first visit's sweep of every deck never queues ahead of the deck the reader just picked. The
answers are under the `["decks"]` query root, so a deck edit marks them stale; a refetch is a
database read and cache lookups.

**In a game, each card carries its own gaps** (issue #1093). `Playtest::new` asks
`card_face_gaps` of every face in the game's card database once, and keeps the faces with a gap by
name; every `GameCard` the session builds carries its face's (`gaps`, empty for a face played in
full and for a token). The board's `CardFace` draws a card with any in a **red border inside the
card** — the setup's colour for the same verdict, clear of the outline marks for attack, block and
pick, which sit outside it — wherever it is drawn: the hand, the battlefield, a pile, the preview. The card's
label says "played only in part", and the preview names each gap with `gapWords`. A transformed
card is its shown face's name, so its marks follow the face; it is fixed for the game, so not in a
`Moment`.

**Each card carries the effects on it, with their sources** (issue #1327). `table.rs`'
`effects_on` reads phase's own attribution (`GameState::attribution`) — every
`ContinuousModification` the last layers pass applied to the object, by the static or the
resolved effect it came from — into `GameCard.effects`: one `CardEffect` per source and kind
(CR 613's layer, layer 7 split into set, modify and switch), in layer order, with what the engine
names of it: the types, colors and keywords gained or lost, whether it strips every ability, the
text of each ability it grants (phase's, `~` for the card itself), and the P/T it adds or sets
(`null` for an axis worked out in play). A permanent's own statics on itself are its printed self
(CR 113.3c) and are left out, as phase's own board leaves them; a resolved spell's or ability's
effect is kept even from the card itself. Facts only: `table/effects.ts` writes them —
`+3/+3 · Giant Growth`, `+Demon · Clavileño`, `+Dies trigger · Clavileño` on chips under the
counters at the card's top left (three at most, the rest counted in one more), and each in full,
a granted ability's text quoted with the card's name for `~`, in the card's label and under the
preview. A card under an effect is never piled with its untouched twin. The attribution is
rebuilt with every layers pass and lives in the `GameState`, so undo and replay frames carry it.

## The board

`packages/ui/features/playtesting/play/`. **One board for every game on a deck**: whatever it draws
for an AI game it draws for a goldfish game, and a change to it is a change to both. `PlaytestPage`
covers the window below the caption at `LAYER.stage`, a rung between `header` and `popup`, so the
board's own menus and dialogs open over it. `PlaytestBoard` is presentational: a view in, actions
out, no `ipc`, which is what its stories stand on. `usePlaytestGame` wires it to the engine,
through the `HeldGame` that holds the serial queue (`play/heldGame.ts`). The pieces it is drawn with are the table's ([goldfish.md](goldfish.md#the-table)).

**Opened from two places** (`returnTo`). The Playtesting page's setup opens it with `"setup"`, and
the deck editor's "Goldfish this deck" through `features/playtesting/GoldfishPage.tsx`, a thin
wrapper that picks `opponents: []`, names the plate "Goldfish" and passes `"deck"`. `returnTo`
names the back button ("‹ Setup" or "‹ <deck name>"), the game menu's and the result banner's way
back ("Back to setup", "Back to the deck"), and the undo chords' scope (`playtesting` or
`goldfish`). Escape is the way back, and skips a replay instead while one runs. The goldfish page
is the Decks view's third state: the store's `goldfish` names the open deck and variant, `App.tsx`
draws the board in the editor's place, and every navigation clears it, so coming back to a deck
finds the editor.

**The Playtesting page's game outlives the page** (issue #1322, 2026-10-21). A view change
unmounts the page and its board, so the game's life is not the board's: it is a `HeldGame`
(`play/heldGame.ts`) — the queue, the host's name for the game, the generations, the view and the
log book — which `usePlaytestGame` only shows. The page keeps it in `viewMemory("playtest")`
(`keptGame.ts`, window-lifetime, never storage) and opens on it again: the same board and log, and
an AI turn that was still being played when the reader left lands in the kept game meanwhile, taken
whole (every beat logged in order, nothing popped). A board that leaves mid-replay shows the replay
to its end first. **Only the reader ends it**: the way back (the button, Escape, the game menu's)
and New game ask first while the game is underway (`EndGameDialog` — "End this game?", Keep
playing / End game); a game the engine has ended (`over`), or one still being dealt, is left at
once. The goldfish keeps its own rule, a game held for the board's life: `usePlaytestGame` with no
held game deals one on mount and ends it on unmount. **The host holds one game**, so "Goldfish this
deck" asks before dealing over a kept game that is underway ("End your Playtesting game?"; Keep it
goes back to the deck with nothing dealt), and puts away a kept game that is over without asking —
unless it is a lobby host's game, which it always asks about ("Close your lobby game?") and whose
lobby it closes, with a toast, as the board's own Back does (issue #1592). A restart opens the setup
page; the host's old game is dropped by the next deal.

**The setup is `inert` under the board, and the board takes the focus** (issue #1592). The setup
stays mounted under it so the way back finds it as it was left, but the Start game just pressed
must not keep the caret: Enter would press it again and deal a new game over the one on the board,
and Tab would walk into the covered controls. So `PlaytestSetup` takes `covered` (its `section` is
`inert`), and `PlaytestPage`'s frame is a `tabIndex={-1}` landing pad focused on mount (no outline,
`lib/focus.ts`' rule).

**The goldfish is drawn in the duel layout** (the owner's choice of 2026-10-17), exactly as a single
AI opponent is: its band with its face-down hand count, its plate, its zone columns and its empty
table. Nothing of it is its own but the plate's title, which reads "Dead on your turn N" with the
plate highlighted while `deadOn` is set, and the busy text, "Playing on…", since the goldfish
thinks about nothing and the engine is only playing its turn.

**Four players.** A duel's board is drawn exactly as before. At a four-player table the
opponent's table, band and zone columns give way to three `OpponentArea`s side by side in the same
box (96 px in from either side, from the band to the middle line), about 357 × 289 each in a
1280 × 800 window. Each has a compact plate row (glow, poison, its own aim target), a two-wide
grid of 40 × 56 tiles (hand face down with its count, library, graveyard, exile, command) and its
flipped, read-only battlefield, `data-table` and `data-plate` named by its `PlaytestPlayer`. An
opponent who is out stays drawn, dimmed under an "Out" chip. The words name each one "Opponent 1",
"Opponent 2", "Opponent 3" in turn order (`play/players.ts`), never by deck, since one deck can sit
twice; a duel keeps "the opponent". An attacker with more than one player to attack waits to be
aimed at a plate, and an AI's attack on another AI is drawn in red too. The banner reads "You
lost" when the reader is out, or when any opponent wins.

**The opponent's half is the reader's, turned around.** The cosmetic overhaul of 2026-10-13
gave the tables most of the height: the chrome is thinner and the zone columns narrower. Measured
in Storybook's Chromium, from the board's box:

|                   | 1280 × 800 window (766 px board) | 1440 × 900 window (866 px board) |
| ----------------- | -------------------------------- | -------------------------------- |
| The opponent band | 48 px                            | 48 px                            |
| The middle line   | 28 px                            | 28 px                            |
| The reader's foot | 112 px                           | 112 px                           |
| Each table        | 289 px                           | 339 px                           |
| A card on a table | 70 × 98                          | 88 × 123                         |

Before the overhaul, a table at 1280 was 275 px and its cards about 61 px wide.

- **The opponent's band** holds their face-down hand ("Hand · N"), their life plate, and the
  chrome. The duel's compact plate sits right of the hand in a box that ends 116 px from the right
  edge, so it never runs under the help and log buttons: a plate wider than that (a long deck name,
  the sandbox's stepper) shortens its title, and the full title is its tooltip.
- **The tables** are inset from either side by a zone column and 12 px either side of it — 96 px
  at the narrowest. On the opponent's table the creature lane is nearest the middle line and the
  back row is at the top.
- **The zone columns** sit 12 px in, their cards as big as a card on the tables is drawn before a
  full row shrinks it — the lane's height bound, `tableCardWidth` — and never under 72 × 101 (the
  artboard's are 180 × 252; 60 × 84 until issue #992 grew them a fifth), each zone's count on its
  card. A short window keeps 72 × 101; a 1400 px board draws them 173 × 242. On the
  opponent's side, library over graveyard is on the left and exile over command on the right. On
  the reader's side, command over exile is on the left and graveyard over library on the right.
- **The stack** is real cards (52 × 73, up to three, then "+N") in the right gutter between the
  zone columns, top first, with whose each is; an ability says its words and its cause in its
  tooltip. It covers no table. Its label reads "Stack", and "Respond?" in gold only at a stop
  with the reader's own spell on top, which no stop leaves today.
- **The respond question** (issue #1334): with an opponent's spell or ability on top of the stack
  and the reader holding priority (`respond`), a panel up to 600 px wide stands at the top centre,
  over the opponent's table, just under their band. It draws the item at 120 × 168 (pointable, for
  the preview), "The opponent cast" or "The opponent's ability" ("Opponent 2's" at a four-player
  table), "Respond to <name>?" at 22 px, an ability's words and cause, and what it targets
  ("Targeting Tarmogoyf and you"). Its one button, "Let it resolve", is `pass`; it is not modal,
  and the stage buttons stay as they are. A step's stop with the stack empty asks nothing there.
- **The prompt** docks at the bottom over the hand, at most 640 × 104, and the reader's plate moves
  to the edge while it is up. A question about an ability ("Do you want to…?") shows the ability's
  words beside its answers, two lines at most and whole in the tooltip (issue #1328). **The picker** sits centred over the middle, up to 820 px wide.

**The middle line** is a turn tracker: Beginning · Main 1 · Combat · Main 2 · End, the current
phase lit in the active seat's colour, and a caption that names the step, such as "Turn 6 ·
Opponent's turn · Upkeep — you may respond". Beside it are the Stops button and **the Sandbox
pill** (`aria-pressed`, lit while on): both are settings of the game rather than moves in it, and
whether a click may change the game outside the rules is the first thing to know about it, so it is
always in sight. The top band has no room for it, since the opponent's plate grows with its hand.
The game menu has the same switch as a "Sandbox" radio row.

**The plates.** The active seat's plate has a gold glow, and poison shows as a chip when it is
above 0. Beside it, one chip a commander that has dealt the player combat damage (`PlateFrame`'s
`CommanderDamageMark`, issue #1336): the commander's art in a circle (a crown for a face-down one)
and the count, its name and "of 21" in the tooltip. At `commanderDamageLethal` the chip turns red
(`data-lethal`).

**Combat is drawn.** Arrows run from each attacker to what it attacks (the plate for a player, the
card for a planeswalker or battle) and from each blocker to its attacker. The reader's attacks are
gold, the opponent's red, and blocks a dashed blue. They are measured from the DOM
(`[data-table] [data-point]`, `[data-plate]`) on every view, 220 ms later, and on a resize. An
attacker is ringed, slid 14 px toward the middle, lifted and shadowed.

**Targets are drawn.** A dotted, thinner arrow runs from each spell or ability on the stack
(`[data-stack]`) to what it targets: a card on a table, another spell on the stack, or a player's
plate, in the controller's colour (gold for the reader's, red for an opponent's). The same
`BoardArrows` overlay draws them with combat's, so they show against the goldfish, against the AI
and in a replay frame alike. A target the board does not draw (a card under a pile's top, a stack
item past the first three) has no arrow.

**Damage and life pop.** A `dealt` pops "−N" over the permanent it names (`targetId` on `seat`'s
battlefield), and a `life` pops "−N" in red or "+N" in green by that seat's plate. The pops use the
Web Animations API and are off under reduced motion. A creature the damage killed is already gone
from the view, and pops nothing.

**The AI's turn is replayed.** A step's `frames` play one by one, 450 ms apart, before the board
settles on the step's view. The pops fire as each frame lands, and the board is read-only meanwhile.
Skip (the chip, Space or Escape — Escape skips rather than leaving while a replay runs) jumps to the
end. Under reduced motion the end is shown at once. The log takes every fact once: each frame's
facts are found as a run of `step.happened`, and the end takes the rest.

**The stage button**, bottom right. Space presses its primary action.

| Stage                     | Primary                                                                                                                            | Also                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `main`, first main phase  | To combat (`pass`)                                                                                                                 | End turn (`endTurn`)  |
| `main`, second main phase | End turn (`pass`)                                                                                                                  |                       |
| `respond`                 | Pass (`pass`; also the respond question's "Let it resolve")                                                                        | Pass turn (`endTurn`) |
| `attack`                  | Attack with N, or No attack                                                                                                        |                       |
| `block`                   | Confirm blocks, or No blocks                                                                                                       |                       |
| busy                      | A spinner and "Opponent is thinking…" ("Playing on…" against the goldfish; "Passing turn…" while `endTurn` runs)                   |                       |
| busy at the opening hand  | Keep and Mulligan `aria-disabled`, and the instruction line a spinner and what is being done (issue #1593)                         |                       |
| `over`                    | A centred banner ("You won", "You lost", "Draw"; "On turn N") with New game and the way back ("Back to setup", "Back to the deck") |                       |

**Interactions.**

- **The sandbox decides most of what is offered.** The board works it out once (`edits`: the
  sandbox on, a stage the engine takes its moves at — `play/sandbox.ts`' `sandboxEditsAt`: `main`,
  `respond`, `attack`, `block` — and nothing with the engine) and hands it to every piece. In the
  declare steps a click on a creature that may attack or block still picks it; T taps it.
  - **Off:** no hand edits are drawn. A card's menu keeps only the rules' rows (Play, Foretell, Cast,
    Activate ability, Tap for mana), and a castable card in the graveyard or exile dialog its Cast; a click taps only for mana; T, G, E and H do nothing; the only drag is a play onto the
    table; the library pile is disabled; a graveyard or exile opens read-only; and every life plate
    is read-only text (`LifePlate`'s `readOnly`). What is left is the rules'.
  - **On:** the reader's cards have the whole hand — moves, taps, counters, token copies, draws,
    the keys and every drag ([goldfish.md](goldfish.md#the-table)). **The opponents' battlefield
    cards get a card menu** too (tap, counters, token copy, Gain control, move), their graveyard
    and exile the same places to move a card to as the reader's own (issue #1521) — the engine
    puts it in its owner's zones — and their plates steppers. An opponent's graveyard or exile
    names whose battlefield: "Their battlefield", and on a permanent card "Your battlefield", under
    the reader's control (issue #1713). Every permanent's menu says who it can be handed to
    (`players.ts`' `controlSeats`: every player still in the game but the table's own) — "Gain
    control", "Give control to the opponent", a submenu of them at a four-player table. An
    opponent's card is never dragged, and their hand and library stay counts.
  - **Counters by the number** (issue #1770): a permanent's Counters submenu adds or removes one
    +1/+1, -1/-1, loyalty or charge counter a row, and ends in **Set counters…** — the Counters
    dialog (`table/CountersDialog.tsx`, its arithmetic `table/counterTotals.ts`). A row a kind —
    those four, then any other the card carries — each a stepper whose number is the **total** the
    card is left with, typed or stepped, and a last row whose kind is typed too (time, oil, …),
    spelled as phase parses one (`typedKind`: lower case, "counters" dropped — "Time" would be a
    custom counter, not phase's time counter). Apply, or Enter in any field, sends one `counters`
    action per kind whose total changed, its `delta` the difference: phase adds a positive delta
    whole and takes a negative one off down to none, and each kind is one undo. The caret starts
    in the kind the card carries, else the one its type takes (`likelyKind`: loyalty, +1/+1,
    charge). Like a library's dialog it stays up across a busy engine (`editsAfterBusy`), and it
    goes down for good when its card leaves the table.
- **Your cards:** a double-click or a drop on the table plays a card from the hand or the command
  zone, and "Activate ability" heads a battlefield card's menu. **A click on a permanent the rules
  let tap for mana (`canTapForMana`) taps it for mana**, sandbox or not, and "Tap for mana" is on
  its menu; with the sandbox on, the menu's plain Tap still only turns the card. A pile is split by
  `canTapForMana` (`pileKey`), so a click never lands on a summoning-sick twin. In `respond`, the hand, the
  abilities and the sandbox are all as in the main phase.
- **The opponent's cards** can be pointed at for the preview, and their graveyard and exile open
  (a click or a right-click) as the reader's own do: read-only with the sandbox's moves not
  working, with every card's places and a castable card's Cast with them (issue #1521). They are never dragged, and their table takes no zone drops (`refuse`) — only the
  rules' aims below.
- **Drag beside every click** (issue #1335, `play/aim.ts`). A card carried onto a card or a plate
  makes the same picks and sends the same actions as the clicks; nothing new reaches the engine.
  The reader's cards the rules let them pick up (`canCarry`) are draggable with the sandbox off
  too: the attackers and blockers in their steps, and with priority every permanent but a land.
  A card that would take the drop is ringed solid gold while a card is over it.
  - **Attack:** an attacker let go on an opponent's plate, their felt or any card on their table
    attacks that player; on a planeswalker or battle it may attack, attacks it. Carried back onto
    the reader's table, it is taken off.
  - **Block:** a blocker let go on an attacker it may block blocks it; carried back, it is taken
    off.
  - **Play, equip, target:** with priority (`main`, `respond`), a card from the hand or the command
    zone let go on a card on any table or on a plate is played, and a permanent activated, with
    that card or player kept as its target (`useAimFollowThrough`). The target question that
    follows is answered with it when it offers it; a question before it (which ability, how to
    cast) is the reader's, and a target it does not offer leaves the prompt open for them. A
    refusal, or a play that asked no target, forgets the aim. A land from the hand let go on a card
    falls through to the table and is played, as before.
- **Attack:** a click toggles a creature that can only attack the opponent. A creature with
  planeswalkers or battles to choose from attacks the player by default (else its first target)
  and waits to be aimed. While it waits, its targets light up (the opponent's plate too, when it
  can attack the player), and a click on one aims it. Clicking it again while it waits removes it,
  and clicking it later aims it again.
- **Block:** click your blocker (a gold ring), then an attacker it can block. Both get the same
  number. Click an assigned blocker again to remove it.
- **Stops:** the Stops button opens a row of step toggles for each seat's turn, Arena-style. Each
  toggle sends the whole set (`setStops`). The reader's own main phases are drawn as fixed on.
- **Prompt:** the docked panel is not modal, so the table stays inspectable. Hovering an answer
  previews its card. "Let the engine choose" is always offered, and "Cancel" is offered when the
  question came out of the reader's own cast. A card that an option names alone lights up on the
  table — unless it stands for one of its abilities (a replacement effect), which only the panel
  answers. Each answer shows the pictures of the cards it names; a question whose title does not
  say what an answer decides (an order of triggers, a replacement) has a line under it.
- **Picker:** a `pick` opens the cards at 92 × 129, with a counter ("2 of up to 3"). Confirm stays
  `aria-disabled` until the count is within the pick's bounds. An ordered pick numbers its cards;
  scry sorts into "Keep on top" and "Bottom", surveil into "Top" and "Graveyard". Cards that may
  not be picked are dimmed. "Look at the table" folds the panel, "Other answers" shows the generic
  options, and "Let the engine choose" and Cancel stay.
- **Damage:** a `damage` prompt opens the blockers at 92 × 129 beside the attacker, each with its
  share under it (− and +) and "Lethal" once it has it; a click on a blocker gives it lethal, a
  second everything left. With trample a last column carries what is left past the blockers, open
  only once each has lethal. Confirm ("Assign damage") stays `aria-disabled` until every point is
  assigned (`damage.ts`); "Other answers" holds the engine's own split.
- **Picks reset** with every new view.

**The table's shared pieces, widened rather than copied.** The pieces in
`features/playtesting/table/` were the goldfish board's, and gained optional props for the playtest
board (2026-10-13) rather than being copied; since 2026-10-17 this board is the only one they draw.
For a seat that is not the reader's, and for the sandbox:

- `Battlefield`: `flipped`, `readOnly`, `marks` (attack, block or chosen, with a badge), `pick`,
  `onActivate`, `dense` (tighter padding), and `carry` and `aim` (the rules' drags, issue #1335).
- `PlateFrame`: `aim`, the player as a drop target. `tableDrag.ts`' `useAimTarget` registers one.
  `buildMenu`, the player's right-click menu (`menus.ts`' `playerMenu`, issue #1775).
- `LifePlate`: `compact`, a one-row plate 38 px tall; `readOnly`, the number as plain text with the
  sandbox off.
  A plate sends `setLife` 400 ms after the last press; the board has every plate send a change
  still in that wait before any other action (`table/lifeCommits.ts`, issue #1593), so `+` then
  Space reaches the engine in that order, and a plate whose change the engine refused shows the
  game's life again once the engine is idle.
- `layoutTable` and `pilesOf`: an `apart` key, so an attacking creature does not join a pile with
  its untouched twin.
- The zone components: a `size`, whose `compact` puts each zone's count on its card.
- `useTableDropTarget`: `refuse`, and `sandbox` (off, a zone takes only a play).
- `LibraryDialog`: `opponent`, for a read-only look.
- `cardMenu`: `onActivate`, and `sandbox` (off, only the rules' rows).
- `HelpPanel`: its content.

The views these pieces take are narrowed to `Pick<…>`s of the fields they read, so any seat's
`PlaytestSeat` fits.

### Sounds (2026-10-24)

`packages/ui/features/playtesting/sound/`. **Every sound is synthesized by Web Audio**
(`synth.ts`), with no sample files: 36 sounds for the facts the engine reports and for the
reader's pass, undo and redo. The owner chose them by ear on a preview page, and asked for the magical ones to
be darker and flatter: keep, cast, mana, activate, exile, tokens, life and the turn are low, muted
notes, never a bell. The busiest (draw, play, cast, tap, a counter, damage) have three takes and
several others two. A play never repeats the take it played last, and each play nudges pitch and
level by up to 3%, against fatigue.

**Heard per beat, as the pops are** (`cues.ts`, `useTableSounds.ts` in `PlaytestPage`): each new
`lastHappened` list is mapped one sound per fact, 0.12 s apart, at most three of one sound and five
in all (the least telling dropped). A skip or a returning board sets the empty list, so it is
silent. The reader's undo, redo, pass and choice sound at the press. A `tapped` fact from the
reader's `tapForMana`, and a `counters` fact from a `counters` action with a negative delta, are
told apart by the action that led to the beat. The audio context is made on the first sound and
woken from a press, since a webview starts a context made outside a gesture suspended.

**The speaker button** (top right, beside help and the log) mutes every board. It is remembered per
device in `localStorage` (`grimoire.playtest.muted`) and never synced. The opponent's plate box
ends 160 px from the edge to leave it room.

**The volume slider** (issue #1390) hangs under the speaker while the pointer rests on it or focus
is in it, so it takes none of the band's width. Its level, 0–100 in steps of 5, is remembered the
same way (`grimoire.playtest.volume`, absent at full) and apart from mute, so unmuting returns to
it; moving the slider while muted unmutes. The synth plays it as one gain after the compressor, at
the level's square (loudness as heard), eased over 15 ms so a drag never clicks. The speaker shows
a low-volume glyph under 50 and is crossed out at 0.

**Under the app's volume** (issue #1703): Settings › Sound › Volume is one level over every sound the
page makes (`packages/ui/lib/volume.ts`, `grimoire.volume`, per device and adopted by every window).
`useTableSounds` gives the synth the two levels' gains multiplied, so either slider moves a sound
that is already ringing; the board's slider is how loud the board is against the app's other
sounds. `clampVolume` and `volumeGain` live in that module now, for both.

## Lobbies: playing with people (issue #1419)

Built 2026-10-29: a host creates a lobby on the Playtesting page and reads out its code; others
join with the code, each picks a deck of their own, and the host starts a game they all play. It is
**the draft's pod lobby, reused whole** (`apps/desktop/src-tauri/src/draft/lobby.rs`, the relay's
`Lobby` object, [draft-and-packs.md](draft-and-packs.md#pods-and-lobby-codes)): the same code
alphabet, socket, roster, rejoin and close codes. What a lobby seats is its `LobbyKind` — `draft`
or `game` — told to the guests in the room. **Creating one is a supporter's, joining is anybody's**,
by the same check `lobby_create` makes for a pod (`entitled`, then the relay's token).

**The host's app runs the one game**, in the playtest slot, exactly as it runs a game against the
AI. phase.rs's engine is multiplayer by construction — every action names its player
(`apply(state, player, action)`) and `authorized_submitters` says who may act — so the session
needed no second game, only **a chair** (`Playtest::you`, `sit`): the seat the session decides for
and reads the table as. It is the reader's at rest; a guest's while their action is made, and while
`advance` plays on to their decision with their own stops. Everything that was "the reader's" —
the stage, the prompt, the stops, a cast half made, the board's question, the mulligans, the
deck's tokens — is the chair's, and each other person's waits in their `Chair` until they sit.

- **Seats.** An opponent may be a person (`OpponentDeck::person`). The host is `PlayerId(0)`, the
  opponents in turn order after it, as in any game; an AI seat is still phase-ai's and an empty
  list still the goldfish (a lobby's game never is).
- **Eyes.** Each view is from one seat (`Eyes`): the person it is for is `you`, the others are
  `opponent`, `opponent2`, `opponent3` in turn order after them, and what that seat may not see
  is left out (`Eyes::concealed`, the hand and library counts). The host's eyes are the engine's
  own numbering, so a game of one person reads exactly as before.
- **Facts per person.** An action's facts are a `Log`: one line per person, each told by `tell`
  from that person's seat, so a draw is named to the one who drew it alone. A fact of one person's
  own doing (a mulligan, a choice) goes to their line alone; the table's (`turnBegan` at the deal,
  `eliminated`, `gameOver`) to every line in its own words.
- **`waiting`**, a stage of its own: another person decides (`deciding` names them, from the
  viewer's seat). The board offers nothing but the stops. `act_by(seat, …)` refuses a person who
  is waiting, with the game unchanged for everyone (the `Moment` keeps every chair).
- **No undo, no sandbox.** `lobby` on the view; undo and redo are refused and the sandbox stays
  off, since a turn taken back would take back other people's.
- **Replay frames are the host's alone**, from the host's seat whoever is in the chair. A guest's
  step is the settled view and its own facts (`guest_steps`), never frames.
- **A guest who goes.** A guest who leaves stays on the relay's roster, offline, and may rejoin;
  the game waits on them. The host can kick them (`lobby_kick`), which hands their seat to the AI
  at the game's difficulty (`hand_to_ai`) and plays on.

**The wire.** A guest sends its deck as printings and counts (`lobby_deck`, body `deck`); the host
reads them in its own card data (`play::cards_by_ids`), as a pod's boosters are read, and refuses
to deal a printing it does not know. `lobby_game_start(game, deckId, variant, seats, difficulty,
seed)` deals — `seats` one or three `LobbyGameSeat`s, each a guest or an AI deck of the host's —
locks the lobby and sends each guest its first step; the host then plays with `playtest_act` as
ever, and every guest is sent its step after each change. A guest's action is `lobby_act` (body
`act`), applied by the host on the engine's stack behind any action of its own board's; its answer
goes to the host's board as `playtest:step` (`HostStep`) and to each guest as `lobby:game`
(`GuestGame`: the step, the others' names from its seat, its deck's name, `dealt` for a deal's first
step). A refusal goes back to that guest alone, as `lobby:refused`. A guest's step crosses packed
(body `game`, gzip in base64), under the relay's 64 KiB frame. It never carries the guest's
library's cards: those are sent only while the sandbox is on, and the sandbox stays off in a
lobby's game.

**The page.** The setup's aside has a _Play with friends_ block (`features/playtesting/lobby/`):
**Create lobby** for a supporter (`useMayHostPod`, the draft's own reading of the membership) and
**Join with a code** for anyone. While a `game` lobby is held the aside is its panel. The host sees
the code, Duel or Four-player, their own seat and any AI seats picked from the wall, the guests in
join order with the deck each sent (`table.ts`' `lobbySeats`, `lobbyReadiness`), the AI's skill
and Start. A guest picks one deck from the wall, which is sent at once (`useSendDeck`), and
waits. The host's game is an ordinary held game dealt by `lobbyGameStart`, which also shows each
`playtest:step` of its own `game`. A guest's is `holdGuestGame` (`play/guestGame.ts`), fed by
`lobby:game` and `lobby:refused`, acting through `lobbyAct`. Both draw the one board, which reads
`waiting` as "Waiting for {name}…" and, on the host's, offers "Let the AI play {name}" for a guest
who is offline or gone (`lobbyKick`). Back puts the game away and leaves the lobby: the host's
closes it for everyone.

**The host's board comes up once the deal answers** (issue #1592). Until then the lobby panel says
"Dealing the game…" and Start waits. A refused deal — a seat with no deck yet, a printing the host's
card data lacks — never reached the table (`lobby_game_start` refuses before the lobby leaves
`open`), so it is said under Start in the lobby panel, the never-dealt game is put away, and the
lobby stays open to fix and start again. `keptGame.ts`' `atLobbyTable` is the one test of whether
putting a host's game away closes its lobby: dealt or being dealt, never refused.

## What is not there yet

- **Choosing who plays first in a lobby's game.** It is the seed's coin flip; the setup page's
  pick is a solo game's.
- **Choosing the payment inside a cast.** The reader taps sources for mana first (`tapForMana`),
  and whatever the pool does not cover is paid by phase's `Auto`; the cast itself never stops for
  a payment (`CastPaymentMode::Manual`).
- **A search that splits its finds between other zones than the battlefield and the hand** is
  still its generic options or `auto`; Cultivate's split is the `split` pick.
- **Mana payment inside a payment window.** phase's client taps sources during `ManaPayment`,
  `UnlessPayment` and the like; here those are paid by phase's `Auto`, and a cast never stamps
  `AutoExceptSacrificialMana`, so a Treasure may be spent without asking.
- **Ordering five or more triggers freely.** phase lists every order up to four, and only two
  orders past that.
- **The light app.** Playtesting is not a destination there.
- **A difficulty per opponent.** Every AI seat plays at the one difficulty.
- **Two opponents, five or six.** phase seats up to six; the setup page offers the goldfish, a duel
  or four players. `Playtest::new` takes none to three.
- **Watching the AIs play on** after the reader is out — or, in a lobby's game, after every
  person is.
- **A lobby's game after the host leaves.** The host's app is the table; when it leaves, the game
  is over for everyone. A guest's own app cannot take it over.
- **Two or three people with no AI.** A lobby's game is a duel or a four-player game, so two
  guests sit beside one AI deck of the host's.
