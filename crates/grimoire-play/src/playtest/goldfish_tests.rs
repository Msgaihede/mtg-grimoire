//! The game against the goldfish, end to end on a small Commander deck, every test on the
//! engine's stack: what used to be the goldfish board's own session, now the one game with the
//! goldfish across the table and the sandbox on (the owner's decision of 2026-10-17).

use engine::game::create_object;
use engine::game::effects::change_targets;
use engine::types::ability::{Effect, QuantityExpr, ResolvedAbility, TargetFilter, TargetRef};
use engine::types::game_state::{RetargetScope, StackEntry, StackEntryKind};
use engine::types::identifiers::{CardId, ObjectId};
use engine::types::zones::Zone;
use engine::types::PlayerId;

use crate::cards::{CardFacts, FaceFacts};
use crate::on_engine_stack;
use crate::view::{CardEffect, EffectKind, GameCard, Lane, ManaByType, ManaKind, Place, Seat};

use super::session::Playtest;
use super::view::{
    Difficulty, PlaytestAction as A, PlaytestAttackPair, PlaytestHappened as H, PlaytestPhase,
    PlaytestPickPurpose, PlaytestPlayer, PlaytestPlayerCounter, PlaytestRemoval,
    PlaytestStage as Stage, PlaytestStep, PlaytestStop, PlaytestStopStep, PlaytestView,
};

const YOU: PlaytestPlayer = PlaytestPlayer::You;
const FISH: PlaytestPlayer = PlaytestPlayer::Opponent;

fn card(
    name: &str,
    cost: Option<&str>,
    type_line: &str,
    text: &str,
    pt: Option<(&str, &str)>,
    quantity: u32,
) -> CardFacts {
    CardFacts {
        card_id: format!("print-{}", name.to_lowercase().replace([' ', ','], "-")),
        name: name.into(),
        quantity,
        mana_cost: cost.map(Into::into),
        type_line: Some(type_line.into()),
        oracle_text: Some(text.into()),
        power: pt.map(|p| p.0.into()),
        toughness: pt.map(|p| p.1.into()),
        cmc: Some(cost.map_or(0.0, |c| c.matches('{').count() as f64)),
        layout: Some("normal".into()),
        colors: if cost.is_some() {
            vec!["G".into()]
        } else {
            vec![]
        },
        color_identity: vec!["G".into()],
        ..CardFacts::default()
    }
}

fn deck() -> Vec<CardFacts> {
    let mut fynn = card(
        "Fynn, the Fangbearer",
        Some("{1}{G}"),
        "Legendary Creature — Human Warrior",
        "Deathtouch\nWhenever a creature you control with deathtouch deals combat damage to a player, that player gets two poison counters.",
        Some(("1", "3")),
        1,
    );
    fynn.commander = true;
    fynn.keywords = vec!["Deathtouch".into()];
    vec![
        fynn,
        card(
            "Forest",
            None,
            "Basic Land — Forest",
            "({T}: Add {G}.)",
            None,
            60,
        ),
        card(
            "Llanowar Elves",
            Some("{G}"),
            "Creature — Elf Druid",
            "{T}: Add {G}.",
            Some(("1", "1")),
            13,
        ),
        card(
            "Grizzly Bears",
            Some("{1}{G}"),
            "Creature — Bear",
            "",
            Some(("2", "2")),
            13,
        ),
        card(
            "Giant Growth",
            Some("{G}"),
            "Instant",
            "Target creature gets +3/+3 until end of turn.",
            None,
            12,
        ),
    ]
}

/// A game of `cards` against the goldfish, at the opening hand.
fn fish(cards: &[CardFacts], seed: u64) -> (Playtest, PlaytestStep) {
    Playtest::new(cards, &[], &[], seed, Difficulty::default()).expect("a game starts")
}

/// A game past its opening hand, kept at seven, at the reader's first main phase.
fn kept() -> Playtest {
    let (mut game, _) = fish(&deck(), 7);
    game.act(A::Keep { bottom: vec![] }).expect("keep seven");
    game
}

fn find<'a>(cards: &'a [GameCard], name: &str) -> Option<&'a GameCard> {
    cards.iter().find(|c| c.name == name)
}

/// Draw until the hand holds `name`, so a test does not depend on the shuffle.
fn in_hand(game: &mut Playtest, name: &str) -> u64 {
    for _ in 0..80 {
        if let Some(c) = find(&game.view().you.hand, name) {
            return c.id;
        }
        game.act(A::Draw { count: 1 }).expect("draw");
    }
    panic!("never drew {name}");
}

/// Put a card from the hand onto the battlefield by hand, and its id there.
fn put_down(game: &mut Playtest, name: &str) -> u64 {
    let id = in_hand(game, name);
    let step = game
        .act(A::Move {
            id,
            to: Place::Battlefield,
        })
        .expect("put down");
    step.view
        .you
        .battlefield
        .iter()
        .rev()
        .find(|c| c.name == name)
        .expect("on the battlefield")
        .id
}

fn engine<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    on_engine_stack(work).expect("the engine ran")
}

#[test]
fn a_new_game_waits_on_the_opening_hand_with_the_commander_in_the_command_zone() {
    let view: PlaytestView = engine(|| fish(&deck(), 7).1.view);
    assert_eq!(view.stage, Stage::Mulligan);
    assert!(
        view.goldfish && view.sandbox,
        "the goldfish, with the sandbox on"
    );
    assert_eq!(view.turn, 0);
    assert_eq!(view.started, YOU, "the reader is always on the play");
    assert_eq!(view.you.hand.len(), 7);
    assert_eq!(
        view.you.library,
        98 - 7,
        "98 in the library, the commander beside it"
    );
    assert_eq!(view.you.life, 40);
    let mulligan = view.mulligan.expect("the mulligan is offered");
    assert_eq!((mulligan.mulligans, mulligan.bottom), (0, 0));
    assert!(mulligan.free_first, "Commander's first mulligan is free");
    assert_eq!(view.you.command.len(), 1);
    assert_eq!(view.you.command[0].name, "Fynn, the Fangbearer");
    assert!(view.you.command[0].is_commander);
    assert_eq!(
        view.you.command[0].card_id.as_deref(),
        Some("print-fynn--the-fangbearer")
    );
    assert!(
        view.you.hand.iter().all(|c| c.card_id.is_some()),
        "every card has a printing"
    );
    let lands = view.you.library_cards.iter().filter(|c| c.is_land).count()
        + view.you.hand.iter().filter(|c| c.is_land).count();
    assert_eq!(lands, 60);

    // The goldfish: one seat, 40 life, seven cards kept from a library of lands, and nothing
    // to show — its rules emblems are never in its command zone, nor among its emblems.
    assert_eq!(view.opponents.len(), 1);
    let goldfish = &view.opponents[0];
    assert_eq!(goldfish.player, FISH);
    assert_eq!(goldfish.life, 40);
    assert_eq!(goldfish.hand_count, 7);
    assert_eq!(goldfish.library, 193);
    assert!(goldfish.hand.is_empty() && goldfish.library_cards.is_empty());
    assert!(goldfish.command.is_empty() && goldfish.battlefield.is_empty());
    assert!(goldfish.emblems.is_empty() && view.you.emblems.is_empty());
    assert_eq!(goldfish.dead_on, None);
}

#[test]
fn the_london_mulligan_bottoms_one_fewer_card_when_the_first_is_free() {
    let (first, second, kept) = engine(|| {
        let (mut game, _) = fish(&deck(), 7);
        let first = game.act(A::Mulligan).unwrap();
        let second = game.act(A::Mulligan).unwrap();
        let bottom = vec![second.view.you.hand[0].id];
        let refused = game.act(A::Keep { bottom: vec![] });
        assert!(
            refused.is_err(),
            "keeping without picking the bottom card is refused"
        );
        let kept = game.act(A::Keep { bottom }).unwrap();
        (first, second, kept)
    });
    let m1 = first.view.mulligan.unwrap();
    assert_eq!((m1.mulligans, m1.bottom), (1, 0));
    assert_eq!(first.view.you.hand.len(), 7);
    let m2 = second.view.mulligan.unwrap();
    assert_eq!((m2.mulligans, m2.bottom), (2, 1));
    assert_eq!(kept.view.stage, Stage::Main);
    assert_eq!(kept.view.turn, 1);
    assert_eq!(
        kept.view.you.hand.len(),
        6,
        "the player on the play does not draw on turn 1"
    );
    assert!(kept.happened.contains(&H::Kept {
        size: 6,
        bottomed: 1
    }));
    assert!(kept.happened.contains(&H::TurnBegan { turn: 1, seat: YOU }));
}

#[test]
fn a_land_is_played_by_the_land_drop_and_a_second_is_put_by_hand() {
    let (first, second) = engine(|| {
        let mut game = kept();
        let a = in_hand(&mut game, "Forest");
        let first = game.act(A::Play { id: a }).unwrap();
        let b = in_hand(&mut game, "Forest");
        let second = game.act(A::Play { id: b }).unwrap();
        (first, second)
    });
    assert!(first.happened.contains(&H::Played {
        seat: YOU,
        name: "Forest".into()
    }));
    assert_eq!(first.view.you.mana_open, 1);
    let forest = find(&first.view.you.battlefield, "Forest").unwrap();
    assert_eq!(forest.lane, Lane::Land);
    assert_eq!(
        forest.card_id.as_deref(),
        Some("print-forest"),
        "the printing follows the card"
    );
    assert!(second.happened.contains(&H::Put {
        seat: YOU,
        name: "Forest".into(),
        from: Place::Hand,
        to: Place::Battlefield,
    }));
    assert_eq!(second.view.you.mana_open, 2);
}

#[test]
fn a_spell_is_cast_from_untapped_mana_and_cast_unpaid_without_it() {
    let (cast, unpaid) = engine(|| {
        let mut game = kept();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        let elf = in_hand(&mut game, "Llanowar Elves");
        let cast = game.act(A::Play { id: elf }).unwrap();
        let bear = in_hand(&mut game, "Grizzly Bears");
        let unpaid = game.act(A::Play { id: bear }).unwrap();
        (cast, unpaid)
    });
    assert!(
        cast.happened.contains(&H::Cast {
            seat: YOU,
            name: Some("Llanowar Elves".into()),
        }),
        "{:?}",
        cast.happened
    );
    let elf = find(&cast.view.you.battlefield, "Llanowar Elves").unwrap();
    assert_eq!(elf.lane, Lane::Creature);
    assert_eq!((elf.power, elf.toughness), (Some(1), Some(1)));
    assert!(
        find(&cast.view.you.battlefield, "Forest").unwrap().tapped,
        "the cast tapped the Forest"
    );
    assert_eq!(
        cast.view.you.mana_open, 0,
        "a summoning-sick elf makes no mana"
    );
    assert!(
        unpaid.happened.contains(&H::Cast {
            seat: YOU,
            name: Some("Grizzly Bears".into()),
        }),
        "cast without paying (CR 118.9): {:?}",
        unpaid.happened
    );
    assert!(find(&unpaid.view.you.battlefield, "Grizzly Bears").is_some());
}

/// "Next turn" is the playtest's `endTurn` now: the goldfish's turn passes doing nothing — it
/// draws and keeps the card, with no maximum hand size — and the reader's untaps and draws.
#[test]
fn ending_the_turn_plays_the_goldfishs_turn_and_untaps_and_draws() {
    let next = engine(|| {
        let mut game = kept();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        let id = game.view().you.battlefield[0].id;
        game.act(A::Tap {
            ids: vec![id],
            tapped: true,
        })
        .unwrap();
        let hand = game.view().you.hand.len();
        let next = game.act(A::EndTurn).unwrap();
        assert_eq!(next.view.you.hand.len(), hand + 1, "drew for the turn");
        next
    });
    assert_eq!(next.view.stage, Stage::Main);
    assert_eq!(
        next.view.turn, 3,
        "the game's turns: the goldfish's was the second"
    );
    assert_eq!(next.view.active, YOU);
    assert!(
        next.view.you.battlefield.iter().all(|c| !c.tapped),
        "untapped"
    );
    let goldfish = &next.view.opponents[0];
    assert_eq!(goldfish.hand_count, 8, "it drew its eighth and kept it");
    assert!(goldfish.graveyard.is_empty(), "and discarded nothing");
    assert_eq!(goldfish.life, 40);
    let theirs = next
        .happened
        .iter()
        .position(|h| {
            *h == H::TurnBegan {
                turn: 2,
                seat: FISH,
            }
        })
        .expect("the goldfish's turn is told");
    let yours = next
        .happened
        .iter()
        .position(|h| *h == H::TurnBegan { turn: 3, seat: YOU })
        .expect("the reader's turn is told");
    assert!(theirs < yours, "{:?}", next.happened);
    assert!(next.happened.contains(&H::Drew {
        seat: FISH,
        name: None
    }));
    assert!(next.happened.iter().any(|h| matches!(
        h,
        H::Drew {
            seat: YOU,
            name: Some(_)
        }
    )));
}

/// The goldfish never blocks: a creature attacks it, and its life drops by the rules.
#[test]
fn a_creature_attacks_the_goldfish_and_its_life_drops() {
    let (asked, hit) = engine(|| {
        let mut game = kept();
        let bear = put_down(&mut game, "Grizzly Bears");
        game.act(A::EndTurn).unwrap();
        // The bear has been under the reader's control since their last turn began.
        let bear = find(&game.view().you.battlefield, "Grizzly Bears").map_or(bear, |c| c.id);
        let asked = game.act(A::Pass).unwrap();
        let hit = game
            .act(A::Attack {
                attacks: vec![PlaytestAttackPair {
                    attacker: bear,
                    target: None,
                    player: None,
                }],
            })
            .unwrap();
        (asked, hit)
    });
    assert_eq!(asked.view.stage, Stage::Attack);
    assert_eq!(hit.view.stage, Stage::Main, "on to the second main phase");
    assert_eq!(hit.view.opponents[0].life, 38);
    assert!(hit.happened.contains(&H::Life {
        seat: FISH,
        amount: -2,
        total: 38
    }));
    assert!(!hit.happened.iter().any(|h| matches!(h, H::Blocked { .. })));
}

/// The cleanup step's discard is the reader's to choose, as the playtest asks it: a pick.
#[test]
fn a_turn_passed_over_the_hand_size_asks_the_reader_which_cards_to_discard() {
    let (asked, refused, short, done, chosen) = engine(|| {
        let mut game = kept();
        let short_of_ten = 10 - game.view().you.hand.len() as u32;
        game.act(A::Draw {
            count: short_of_ten,
        })
        .unwrap();
        let asked = game.act(A::EndTurn).unwrap();
        let refused = game.act(A::Draw { count: 1 }).unwrap_err();
        // The oldest three, never the newest: what the engine's own first answer would not be.
        let chosen: Vec<(u64, String)> = asked.view.you.hand[..3]
            .iter()
            .map(|c| (c.id, c.name.clone()))
            .collect();
        let short = game
            .act(A::PickCards {
                ids: vec![chosen[0].0],
            })
            .unwrap_err();
        assert_eq!(game.view(), asked.view, "a refusal changed nothing");
        let done = game
            .act(A::PickCards {
                ids: chosen.iter().map(|c| c.0).collect(),
            })
            .unwrap();
        (asked, refused, short, done, chosen)
    });
    assert_eq!(asked.view.stage, Stage::Prompt);
    let pick = asked.view.prompt.as_ref().unwrap().pick.as_ref().unwrap();
    assert_eq!(pick.purpose, PlaytestPickPurpose::Discard);
    assert_eq!((pick.min, pick.max), (3, 3));
    assert_eq!(asked.view.turn, 1, "the turn has not passed yet");
    assert_eq!(
        asked.view.you.hand.len(),
        10,
        "nothing was discarded for them"
    );
    assert!(asked.view.you.graveyard.is_empty());
    assert!(!asked.happened.iter().any(|h| matches!(h, H::Chose { .. })));
    assert!(refused.contains("Answer the question first"), "{refused}");
    assert_eq!(short, "Pick 3 cards.");

    assert_eq!(done.view.stage, Stage::Main);
    assert_eq!(done.view.turn, 3);
    assert_eq!(
        done.view.you.hand.len(),
        8,
        "seven kept, and the turn's draw"
    );
    let mut buried: Vec<&str> = done
        .view
        .you
        .graveyard
        .iter()
        .map(|c| c.name.as_str())
        .collect();
    let mut names: Vec<&str> = chosen.iter().map(|c| c.1.as_str()).collect();
    buried.sort_unstable();
    names.sort_unstable();
    assert_eq!(buried, names, "the cards the reader chose, and no others");
    let discarded = done
        .happened
        .iter()
        .filter(|h| {
            matches!(
                h,
                H::Removed {
                    seat: YOU,
                    how: PlaytestRemoval::Discarded,
                    to: Place::Graveyard,
                    ..
                }
            )
        })
        .count();
    assert_eq!(discarded, 3);
    assert!(done.happened.contains(&H::TurnBegan { turn: 3, seat: YOU }));
}

/// "Choose creatures with total power 4 or less, sacrifice the rest" is the reader's to choose,
/// as a pick of their creatures under the cap (issue #1079): a set over the cap is refused, and
/// the creatures left out are sacrificed. The engine's own canned answers name what they keep.
#[test]
fn a_keep_within_total_power_asks_which_creatures_to_keep() {
    let (asked, over, done, kept_ids) = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Destined Confrontation",
            Some("{G}"),
            "Sorcery",
            "Each player chooses any number of creatures they control with total power 4 or less, then sacrifices all other creatures they control.",
            None,
            10,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        let bears: Vec<u64> = (0..3)
            .map(|_| put_down(&mut game, "Grizzly Bears"))
            .collect();
        let elf = put_down(&mut game, "Llanowar Elves");
        let spell = in_hand(&mut game, "Destined Confrontation");
        let asked = game.act(A::Play { id: spell }).unwrap();
        let over = game.act(A::PickCards { ids: bears.clone() }).unwrap_err();
        assert_eq!(game.view(), asked.view, "a refusal changed nothing");
        let kept_ids = vec![bears[0], elf];
        let done = game
            .act(A::PickCards {
                ids: kept_ids.clone(),
            })
            .unwrap();
        (asked, over, done, kept_ids)
    });
    assert_eq!(asked.view.stage, Stage::Prompt, "{:?}", asked.happened);
    let prompt = asked.view.prompt.as_ref().unwrap();
    assert_eq!(prompt.kind, "KeepWithinTotalPowerChoice");
    let pick = prompt.pick.as_ref().expect("asked as a pick");
    assert_eq!(pick.purpose, PlaytestPickPurpose::Keep);
    assert_eq!(pick.power_cap, Some(4));
    assert_eq!((pick.min, pick.max), (0, 4));
    assert_eq!(pick.eligible.len(), 4, "every creature the reader controls");
    assert!(
        prompt
            .options
            .iter()
            .filter(|o| o.kind == "ChooseKeptCreatures")
            .any(|o| !o.cards.is_empty()),
        "the engine's answers name the creatures they keep: {:?}",
        prompt.options
    );
    assert_eq!(
        over,
        "The kept creatures' total power is 6; it may be at most 4."
    );

    assert_eq!(done.view.stage, Stage::Main, "{:?}", done.happened);
    let mut left: Vec<u64> = done
        .view
        .you
        .battlefield
        .iter()
        .filter(|c| c.power.is_some())
        .map(|c| c.id)
        .collect();
    left.sort_unstable();
    let mut kept_ids = kept_ids;
    kept_ids.sort_unstable();
    assert_eq!(
        left, kept_ids,
        "the creatures the reader kept, and no others"
    );
    let buried = done
        .view
        .you
        .graveyard
        .iter()
        .filter(|c| c.name == "Grizzly Bears")
        .count();
    assert_eq!(buried, 2, "the bears left out were sacrificed");
}

/// "Each player sacrifices six creatures" is the reader's to choose (issue #1416): the engine's
/// `EffectZoneChoice` is a pick of exactly six of the reader's seven creatures, not its handful of
/// sampled sets. Five is refused, and the six picked are the six sacrificed.
#[test]
fn sacrificing_several_creatures_asks_which_ones() {
    let (asked, short, done, spared) = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Necrotic Hex",
            Some("{G}"),
            "Sorcery",
            "Each player sacrifices six creatures. You create six tapped 2/2 black Zombie creature tokens.",
            None,
            10,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        let mut creatures: Vec<u64> = (0..4)
            .map(|_| put_down(&mut game, "Grizzly Bears"))
            .collect();
        creatures.extend((0..3).map(|_| put_down(&mut game, "Llanowar Elves")));
        let spell = in_hand(&mut game, "Necrotic Hex");
        let asked = game.act(A::Play { id: spell }).unwrap();
        let short = game
            .act(A::PickCards {
                ids: creatures[..5].to_vec(),
            })
            .unwrap_err();
        assert_eq!(game.view(), asked.view, "a refusal changed nothing");
        let spared = creatures[6];
        let done = game
            .act(A::PickCards {
                ids: creatures[..6].to_vec(),
            })
            .unwrap();
        (asked, short, done, spared)
    });
    assert_eq!(asked.view.stage, Stage::Prompt, "{:?}", asked.happened);
    let prompt = asked.view.prompt.as_ref().unwrap();
    assert_eq!(prompt.kind, "EffectZoneChoice");
    let pick = prompt.pick.as_ref().expect("asked as a pick");
    assert_eq!(pick.purpose, PlaytestPickPurpose::Sacrifice);
    assert_eq!((pick.min, pick.max), (6, 6));
    assert_eq!(pick.eligible.len(), 7, "every creature the reader controls");
    assert!(!pick.ordered);
    assert_eq!(pick.zone, Some(Place::Battlefield));
    assert_eq!(short, "Pick 6 cards.");

    assert_eq!(done.view.stage, Stage::Main, "{:?}", done.happened);
    let left: Vec<&GameCard> = done
        .view
        .you
        .battlefield
        .iter()
        .filter(|c| c.power.is_some() && !c.is_token)
        .collect();
    assert_eq!(left.len(), 1, "one creature spared: {left:?}");
    assert_eq!(left[0].id, spared, "the one the reader left out");
    let zombies = done
        .view
        .you
        .battlefield
        .iter()
        .filter(|c| c.is_token && c.tapped)
        .count();
    assert_eq!(zombies, 6, "the spell went on to make its Zombies");
}

/// Neither seat loses: the goldfish at 0 life is "dead on your turn 1", and the game goes on.
#[test]
fn a_life_total_at_zero_does_not_end_the_game() {
    let (dead, later, alive) = engine(|| {
        let mut game = kept();
        let dead = game
            .act(A::SetLife {
                seat: FISH,
                life: 0,
            })
            .unwrap();
        assert!(dead.happened.contains(&H::LifeSet {
            seat: FISH,
            life: 0,
            was: 40
        }));
        game.act(A::SetLife {
            seat: YOU,
            life: -3,
        })
        .unwrap();
        let later = game.act(A::EndTurn).unwrap().view;
        let alive = game
            .act(A::SetLife {
                seat: FISH,
                life: 5,
            })
            .unwrap()
            .view;
        (dead.view, later, alive)
    });
    assert_eq!(dead.stage, Stage::Main);
    assert_eq!(dead.opponents[0].dead_on, Some(1));
    assert_eq!(later.stage, Stage::Main, "never over");
    assert_eq!(later.opponents[0].life, 0);
    assert_eq!(later.you.life, -3);
    assert_eq!(later.turn, 3);
    assert_eq!(
        later.opponents[0].dead_on,
        Some(1),
        "the turn it died on, not the turn it is"
    );
    assert!(!later.you.out && !later.opponents[0].out);
    assert_eq!(alive.opponents[0].dead_on, None, "back above 0");
}

#[test]
fn the_commander_cast_unpaid_still_raises_its_tax() {
    let (on_field, back) = engine(|| {
        let mut game = kept();
        let fynn = game.view().you.command[0].id;
        let on_field = game.act(A::Play { id: fynn }).unwrap();
        let id = find(&on_field.view.you.battlefield, "Fynn, the Fangbearer")
            .unwrap()
            .id;
        let back = game
            .act(A::Move {
                id,
                to: Place::Command,
            })
            .unwrap();
        (on_field, back)
    });
    let fynn = find(&on_field.view.you.battlefield, "Fynn, the Fangbearer").unwrap();
    assert_eq!(fynn.card_id.as_deref(), Some("print-fynn--the-fangbearer"));
    assert_eq!(back.view.you.command.len(), 1);
    assert_eq!(back.view.you.command[0].tax, 2);
}

#[test]
fn counters_change_power_and_toughness() {
    let creature = engine(|| {
        let mut game = kept();
        let id = put_down(&mut game, "Grizzly Bears");
        game.act(A::Counters {
            id,
            kind: "+1/+1".into(),
            delta: 2,
        })
        .unwrap();
        find(&game.view().you.battlefield, "Grizzly Bears")
            .unwrap()
            .clone()
    });
    assert_eq!((creature.power, creature.toughness), (Some(4), Some(4)));
    // The printed P/T stays beside it, for the board's changed-stats chip (issue #1332).
    assert_eq!(
        (creature.base_power, creature.base_toughness),
        (Some(2), Some(2))
    );
    assert_eq!(creature.counters.len(), 1);
    assert_eq!(creature.counters[0].count, 2);
    assert_eq!(creature.counters[0].kind, "+1/+1");
}

/// Issue #1773: one press puts a counter on each of the reader's creatures — never on a land,
/// never on an opponent's — or, with `everyone`, on every player's; one fact says so. Taking off
/// passes over a creature with none, and nothing to change is a refusal that changes nothing.
#[test]
fn a_counter_goes_on_each_creature_in_one_press() {
    let (empty, yours, everyone, off, refused, after) = engine(|| {
        let mut game = kept();
        let plus = |delta, everyone| A::CountersEach {
            kind: "+1/+1".into(),
            delta,
            everyone,
        };
        let empty = game.act(plus(1, false)).map(|_| ());
        put_down(&mut game, "Forest");
        put_down(&mut game, "Llanowar Elves");
        let bears = put_down(&mut game, "Grizzly Bears");
        game.act(A::Control {
            id: bears,
            seat: FISH,
        })
        .expect("give the bears away");
        let yours = game.act(plus(1, false)).unwrap();
        let everyone = game.act(plus(1, true)).unwrap();
        let off = game.act(plus(-2, true)).unwrap();
        let refused = game
            .act(A::CountersEach {
                kind: "-1/-1".into(),
                delta: -1,
                everyone: true,
            })
            .map(|_| ());
        (empty, yours, everyone, off, refused, game.view())
    });
    let plus_on = |cards: &[GameCard], name: &str| {
        find(cards, name)
            .unwrap()
            .counters
            .iter()
            .find(|c| c.kind == "+1/+1")
            .map_or(0, |c| c.count)
    };
    assert_eq!(empty.unwrap_err(), "You control no creatures.");

    assert_eq!(plus_on(&yours.view.you.battlefield, "Llanowar Elves"), 1);
    assert_eq!(
        plus_on(&yours.view.opponents[0].battlefield, "Grizzly Bears"),
        0
    );
    assert!(find(&yours.view.you.battlefield, "Forest")
        .unwrap()
        .counters
        .is_empty());
    assert!(yours.happened.contains(&H::CountersEach {
        kind: "+1/+1".into(),
        delta: 1,
        creatures: 1,
        everyone: false,
    }));

    assert_eq!(plus_on(&everyone.view.you.battlefield, "Llanowar Elves"), 2);
    assert_eq!(
        plus_on(&everyone.view.opponents[0].battlefield, "Grizzly Bears"),
        1
    );
    assert!(everyone.happened.contains(&H::CountersEach {
        kind: "+1/+1".into(),
        delta: 1,
        creatures: 2,
        everyone: true,
    }));

    assert_eq!(plus_on(&off.view.you.battlefield, "Llanowar Elves"), 0);
    assert_eq!(
        plus_on(&off.view.opponents[0].battlefield, "Grizzly Bears"),
        0
    );

    assert_eq!(refused.unwrap_err(), "No creature has a -1/-1 counter.");
    assert_eq!(after.you.battlefield, off.view.you.battlefield);
}

/// Issue #1332: a `*/*` creature's base is what its own ability makes it, not phase's printed 0,
/// so the board does not mark one at its own count as pumped.
#[test]
fn a_star_creatures_base_is_its_own_count() {
    let elder = engine(|| {
        let mut cards = deck();
        let bears = cards
            .iter_mut()
            .find(|c| c.name == "Grizzly Bears")
            .unwrap();
        *bears = card(
            "Dungrove Elder",
            Some("{2}{G}"),
            "Creature — Treefolk",
            "Hexproof\nDungrove Elder's power and toughness are each equal to the number of Forests you control.",
            Some(("*", "*")),
            13,
        );
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        put_down(&mut game, "Forest");
        put_down(&mut game, "Forest");
        put_down(&mut game, "Dungrove Elder");
        find(&game.view().you.battlefield, "Dungrove Elder")
            .unwrap()
            .clone()
    });
    assert_eq!((elder.power, elder.toughness), (Some(2), Some(2)));
    assert_eq!((elder.base_power, elder.base_toughness), (Some(2), Some(2)));
}

/// Issue #991: a token the deck keeps is offered and drawn in the printing the reader set for it,
/// not phase's.
#[test]
fn a_card_the_engine_plays_only_in_part_carries_its_gaps_in_hand_and_on_the_battlefield() {
    let mut cards = deck();
    // Rules text no parser has a word for, as `support.rs`' tests use.
    cards.push(card(
        "Moonlit Bard",
        Some("{1}{G}"),
        "Creature — Elf Bard",
        "Whenever the moon is full, sing a song of the old forest to every listener.",
        Some(("2", "2")),
        8,
    ));
    let (hand, battlefield, bears) = engine(move || {
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let id = in_hand(&mut game, "Moonlit Bard");
        let hand = game
            .view()
            .you
            .hand
            .into_iter()
            .find(|c| c.id == id)
            .unwrap();
        put_down(&mut game, "Moonlit Bard");
        put_down(&mut game, "Grizzly Bears");
        let view = game.view();
        let on = |name: &str| find(&view.you.battlefield, name).unwrap().clone();
        (hand, on("Moonlit Bard"), on("Grizzly Bears"))
    });
    assert!(!hand.gaps.is_empty(), "in hand: {hand:?}");
    assert_eq!(battlefield.gaps, hand.gaps, "the same face, the same gaps");
    assert!(bears.gaps.is_empty(), "a card played in full has none");
}

#[test]
fn a_token_is_offered_and_drawn_in_the_printing_the_deck_sets() {
    let (preset, oracle, source) = crate::tokens::a_treasure();
    let token = crate::tokens::a_treasure_facts(&oracle, &source);
    let mut cards = deck();
    cards.push(card(&source, Some("{1}{G}"), "Enchantment", "", None, 1));
    let view = engine(move || {
        let (mut game, _) = Playtest::new(&cards, &[token], &[], 7, Difficulty::default()).unwrap();
        game.act(A::Keep { bottom: vec![] }).unwrap();
        game.act(A::CreateToken { preset, count: 1 }).unwrap().view
    });
    let offer = view.tokens.iter().find(|t| t.name == "Treasure").unwrap();
    assert_eq!(offer.card_id.as_deref(), Some("deck-treasure"));
    let made = view.you.battlefield.iter().find(|c| c.is_token).unwrap();
    assert_eq!(made.card_id.as_deref(), Some("deck-treasure"));
}

#[test]
fn a_card_goes_to_the_bottom_of_the_library_and_a_token_leaving_play_is_gone() {
    let (library, tokens) = engine(|| {
        let mut game = kept();
        let bear = in_hand(&mut game, "Grizzly Bears");
        let before = game.view().you.library;
        let step = game
            .act(A::Move {
                id: bear,
                to: Place::LibraryBottom,
            })
            .unwrap();
        assert_eq!(step.view.you.library, before + 1);
        assert_eq!(
            step.view.you.library_cards.len() as u32,
            step.view.you.library
        );
        assert_eq!(
            step.view.you.library_cards.last().unwrap().name,
            "Grizzly Bears",
            "the bottom is last"
        );
        let top = step.view.you.library_cards[0].name.clone();
        let drawn = game.act(A::Draw { count: 1 }).unwrap();
        assert_eq!(
            drawn.view.you.hand.last().unwrap().name,
            top,
            "a draw takes the first card"
        );
        let id = put_down(&mut game, "Llanowar Elves");
        let step = game.act(A::TokenCopy { id }).unwrap();
        let copies: Vec<_> = step
            .view
            .you
            .battlefield
            .iter()
            .filter(|c| c.is_token)
            .cloned()
            .collect();
        assert_eq!(copies.len(), 1);
        let gone = game
            .act(A::Move {
                id: copies[0].id,
                to: Place::Graveyard,
            })
            .unwrap();
        (step.view.you.library, gone.view)
    });
    assert!(library > 0);
    assert!(tokens.you.battlefield.iter().all(|c| !c.is_token));
    assert!(tokens.you.graveyard.iter().all(|c| !c.is_token));
}

#[test]
fn an_action_before_the_keep_is_refused_and_changes_nothing() {
    let (refused, hand) = engine(|| {
        let (mut game, _) = fish(&deck(), 7);
        let hand = game.view().you.hand.len();
        (
            game.act(A::EndTurn).unwrap_err(),
            game.view().you.hand.len() == hand,
        )
    });
    assert_eq!(refused, "Keep or mulligan the opening hand first.");
    assert!(hand);
}

#[test]
fn the_same_seed_deals_the_same_hand() {
    let (a, b) = engine(|| (fish(&deck(), 42).1.view, fish(&deck(), 42).1.view));
    let names = |v: &PlaytestView| {
        v.you
            .hand
            .iter()
            .map(|c| c.name.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(names(&a), names(&b));
}

/// Issue #1520: "choose new targets for target spell" (Deflecting Swat) asks with each answer
/// naming its new target — the card, which the board lights up and takes a click on, or the
/// player — never a row of bare "Retarget spell"s. The goldfish takes no actions, so its spell is
/// put on the stack by hand, and the retarget is phase's own `ChangeTargets` resolving.
#[test]
fn a_new_target_for_a_spell_is_asked_by_name() {
    let (asked, bears, chosen) = engine(|| {
        let mut game = kept();
        let first = put_down(&mut game, "Grizzly Bears");
        let second = put_down(&mut game, "Grizzly Bears");
        let state = game.state_for_test();
        let bolt = create_object(
            state,
            CardId(900),
            PlayerId(1),
            "Lightning Bolt".into(),
            Zone::Stack,
        );
        let damage = ResolvedAbility::new(
            Effect::DealDamage {
                amount: QuantityExpr::Fixed { value: 3 },
                target: TargetFilter::Any,
                damage_source: None,
                excess: None,
            },
            vec![TargetRef::Object(ObjectId(first))],
            bolt,
            PlayerId(1),
        );
        state.stack.push_back(StackEntry {
            id: bolt,
            source_id: bolt,
            controller: PlayerId(1),
            kind: StackEntryKind::Spell {
                card_id: CardId(900),
                ability: Some(Box::new(damage)),
                casting_variant: Default::default(),
                actual_mana_spent: 1,
            },
        });
        let swat = create_object(
            state,
            CardId(901),
            PlayerId(0),
            "Deflecting Swat".into(),
            Zone::Graveyard,
        );
        let retarget = ResolvedAbility::new(
            Effect::ChangeTargets {
                target: TargetFilter::Any,
                scope: RetargetScope::All,
                forced_to: None,
            },
            vec![TargetRef::Object(bolt)],
            swat,
            PlayerId(0),
        );
        change_targets::resolve(state, &retarget, &mut Vec::new()).expect("phase asks");
        let asked = game.view();
        let to_second = asked
            .prompt
            .as_ref()
            .expect("a prompt")
            .options
            .iter()
            .find(|o| o.cards.iter().map(|c| c.id).eq([second]))
            .expect("the other bear is an answer")
            .index;
        let chosen = game.act(A::Choose { index: to_second }).unwrap();
        (asked, (first, second), chosen)
    });
    let (first, second) = bears;
    assert_eq!(asked.stage, Stage::Prompt);
    let prompt = asked.prompt.unwrap();
    assert_eq!(prompt.kind, "RetargetChoice");
    let options = &prompt.options;
    assert!(options.iter().all(|o| o.kind == "RetargetSpell"));
    // The bear the spell already aims at is the answer that changes nothing, which names nothing.
    assert!(options
        .iter()
        .any(|o| o.cards.is_empty() && o.players.is_empty()));
    assert!(!options
        .iter()
        .any(|o| o.cards.iter().any(|c| c.id == first)));
    let bear = options
        .iter()
        .flat_map(|o| &o.cards)
        .find(|c| c.id == second)
        .expect("the other bear by its card");
    assert_eq!(bear.name, "Grizzly Bears");
    for seat in [YOU, FISH] {
        assert!(
            options.iter().any(|o| o.players == vec![seat]),
            "{seat:?} is a new target"
        );
    }
    // The spell now aims at the bear chosen, whether or not it has resolved since.
    let still = chosen
        .view
        .stack
        .iter()
        .find(|s| s.name == "Lightning Bolt");
    match still {
        Some(spell) => assert_eq!(spell.targets, vec![second]),
        None => assert!(chosen
            .happened
            .iter()
            .any(|h| matches!(h, H::Dealt { target_id, .. } if *target_id == second))),
    }
}

#[test]
fn a_spell_with_one_target_is_cast_at_it() {
    let step = engine(|| {
        let mut game = kept();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        put_down(&mut game, "Grizzly Bears");
        let growth = in_hand(&mut game, "Giant Growth");
        game.act(A::Play { id: growth }).unwrap()
    });
    assert!(step.happened.contains(&H::Cast {
        seat: YOU,
        name: Some("Giant Growth".into()),
    }));
    let bear = find(&step.view.you.battlefield, "Grizzly Bears").unwrap();
    assert_eq!((bear.power, bear.toughness), (Some(5), Some(5)));
    assert_eq!((bear.base_power, bear.base_toughness), (Some(2), Some(2)));
    assert!(find(&step.view.you.graveyard, "Giant Growth").is_some());
}

/// A spell with a choice of targets asks, as against the AI — the goldfish board used to put it
/// down unpaid instead — and `cancel` puts the game back as it was.
#[test]
fn a_spell_that_asks_for_a_choice_asks_and_cancel_puts_the_game_back() {
    let (asked, cancelled) = engine(|| {
        let mut game = kept();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        for _ in 0..2 {
            put_down(&mut game, "Grizzly Bears");
        }
        let growth = in_hand(&mut game, "Giant Growth");
        let asked = game.act(A::Play { id: growth }).unwrap();
        (asked, game.act(A::Cancel).unwrap())
    });
    assert_eq!(asked.view.stage, Stage::Prompt, "{:?}", asked.happened);
    let prompt = asked.view.prompt.as_ref().unwrap();
    assert!(prompt.cancellable);
    assert_eq!(prompt.source.as_deref(), Some("Giant Growth"));
    assert_eq!(cancelled.view.stage, Stage::Main);
    assert!(find(&cancelled.view.you.hand, "Giant Growth").is_some());
    assert!(
        !find(&cancelled.view.you.battlefield, "Forest")
            .unwrap()
            .tapped,
        "the attempt paid nothing"
    );
}

/// A spell with overload asks which cost to pay when both are payable, the question naming the
/// keyword, and its overload cost changes "target" to "each" (issue #1072).
#[test]
fn a_spell_with_overload_asks_which_cost_and_its_overload_hits_each() {
    let (asked, cast) = engine(|| {
        let mut cards = deck();
        let mut swell = card(
            "Wild Swell",
            Some("{G}"),
            "Instant",
            "Target creature you control gets +2/+2 until end of turn.\nOverload {2}{G}{G} (You may \
             cast this spell for its overload cost. If you do, change its text by replacing all \
             instances of \"target\" with \"each.\")",
            None,
            1,
        );
        swell.keywords = vec!["Overload".into()];
        cards.push(swell);
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        for _ in 0..4 {
            put_down(&mut game, "Forest");
        }
        for _ in 0..2 {
            put_down(&mut game, "Grizzly Bears");
        }
        let swell = in_hand(&mut game, "Wild Swell");
        let asked = game.act(A::Play { id: swell }).unwrap();
        let prompt = asked.view.prompt.clone().expect("a question");
        let overload = prompt
            .options
            .iter()
            .find(|o| o.label.as_deref() == Some("Alternative"))
            .expect("an alternative-cost answer")
            .index;
        (asked, game.act(A::Choose { index: overload }).unwrap())
    });
    assert_eq!(asked.view.stage, Stage::Prompt, "{:?}", asked.happened);
    let prompt = asked.view.prompt.as_ref().unwrap();
    assert_eq!(prompt.kind, "AlternativeCastChoice");
    assert_eq!(prompt.keyword.as_deref(), Some("Overload"));
    assert_eq!(prompt.source.as_deref(), Some("Wild Swell"));
    let mut labels: Vec<_> = prompt.options.iter().map(|o| o.label.as_deref()).collect();
    labels.sort();
    assert_eq!(labels, [Some("Alternative"), Some("Normal")]);
    let bears: Vec<_> = cast
        .view
        .you
        .battlefield
        .iter()
        .filter(|c| c.name == "Grizzly Bears")
        .map(|c| (c.power, c.toughness))
        .collect();
    assert_eq!(bears, [(Some(4), Some(4)); 2], "{:?}", cast.happened);
    assert!(find(&cast.view.you.graveyard, "Wild Swell").is_some());
}

#[test]
fn a_modal_double_faced_card_is_played_by_its_front_face() {
    let view = engine(|| {
        let mut cards = deck();
        cards.push(CardFacts {
            card_id: "print-bala-ged".into(),
            name: "Bala Ged Recovery // Bala Ged Sanctuary".into(),
            quantity: 1,
            type_line: Some("Sorcery // Land".into()),
            layout: Some("modal_dfc".into()),
            cmc: Some(3.0),
            faces: vec![
                FaceFacts {
                    name: "Bala Ged Recovery".into(),
                    mana_cost: Some("{2}{G}".into()),
                    type_line: Some("Sorcery".into()),
                    oracle_text: Some("Return target card from your graveyard to your hand.".into()),
                    ..FaceFacts::default()
                },
                FaceFacts {
                    name: "Bala Ged Sanctuary".into(),
                    mana_cost: Some(String::new()),
                    type_line: Some("Land".into()),
                    oracle_text: Some("As Bala Ged Sanctuary enters, you may pay 3 life. If you don't, it enters tapped.\n{T}: Add {G}.".into()),
                    ..FaceFacts::default()
                },
            ],
            ..CardFacts::default()
        });
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let id = in_hand(&mut game, "Bala Ged Recovery");
        let card = find(&game.view().you.hand, "Bala Ged Recovery")
            .unwrap()
            .clone();
        assert_eq!(card.card_id.as_deref(), Some("print-bala-ged"));
        game.act(A::Move {
            id,
            to: Place::Graveyard,
        })
        .unwrap()
        .view
    });
    assert!(find(&view.you.graveyard, "Bala Ged Recovery").is_some());
}

#[test]
fn the_mana_table_counts_each_type_the_open_sources_could_make() {
    let land =
        |name: &str, type_line: &str, text: &str| card(name, None, type_line, text, None, 20);
    let deck = vec![
        land("Forest", "Basic Land — Forest", "({T}: Add {G}.)"),
        land("Island", "Basic Land — Island", "({T}: Add {U}.)"),
        land("Savannah", "Land", "{T}: Add {G} or {W}."),
        card(
            "Sol Ring",
            Some("{1}"),
            "Artifact",
            "{T}: Add {C}{C}.",
            None,
            20,
        ),
    ];
    let (open, tapped) = engine(move || {
        let (mut game, _) = fish(&deck, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        for name in ["Forest", "Island", "Savannah", "Sol Ring"] {
            put_down(&mut game, name);
        }
        let open = game.view();
        let ring = find(&open.you.battlefield, "Sol Ring").unwrap().id;
        let tapped = game
            .act(A::Tap {
                ids: vec![ring],
                tapped: true,
            })
            .unwrap()
            .view;
        (open, tapped)
    });
    let by_type = |v: &PlaytestView| {
        let m = v.you.mana.open;
        [m.white, m.blue, m.black, m.red, m.green, m.colorless]
    };
    assert_eq!(open.you.mana_open, 5);
    assert_eq!(
        by_type(&open),
        [1, 1, 0, 0, 2, 2],
        "Savannah counts as white and as green; Sol Ring makes two colorless"
    );
    assert_eq!(
        open.you.mana.floating,
        ManaByType::default(),
        "nothing is floating"
    );
    assert_eq!(
        by_type(&tapped),
        [1, 1, 0, 0, 2, 0],
        "a tapped Sol Ring makes none"
    );
}

/// Issue #1326: the reader taps a land for mana by the rules, sandbox or not — the land they pick,
/// not the engine. Its mana floats in the pool (the mana table's pool row) and the next cast
/// spends it before tapping anything else; mana left unspent empties as the phase ends (CR
/// 500.4), and an undo puts the land back untapped.
#[test]
fn a_land_tapped_for_mana_by_hand_floats_until_a_cast_spends_it() {
    let (open, tapped, cast, floated, passed, undone, first, second) = engine(|| {
        let mut game = kept();
        let first = put_down(&mut game, "Forest");
        let second = put_down(&mut game, "Forest");
        let elf = in_hand(&mut game, "Llanowar Elves");
        let open = game.act(A::SetSandbox { on: false }).unwrap().view;
        let tapped = game.act(A::TapForMana { id: first }).unwrap();
        let cast = game.act(A::Play { id: elf }).unwrap().view;
        let floated = game.act(A::TapForMana { id: second }).unwrap().view;
        let undone = game.act(A::Undo).unwrap().view;
        game.act(A::TapForMana { id: second }).unwrap();
        let passed = game.act(A::Pass).unwrap().view;
        (open, tapped, cast, floated, passed, undone, first, second)
    });
    let card = |v: &PlaytestView, id: u64| {
        v.you
            .battlefield
            .iter()
            .find(|c| c.id == id)
            .cloned()
            .expect("on the battlefield")
    };
    assert!(!open.sandbox);
    assert!(card(&open, first).can_tap_for_mana && card(&open, second).can_tap_for_mana);
    assert!(
        !open.opponents[0]
            .battlefield
            .iter()
            .any(|c| c.can_tap_for_mana),
        "only the reader's own sources are offered"
    );

    assert!(
        tapped.happened.contains(&H::Tapped {
            seat: YOU,
            name: "Forest".into(),
            count: 1,
            tapped: true,
        }),
        "{:?}",
        tapped.happened
    );
    let view = &tapped.view;
    assert_eq!(view.stage, Stage::Main, "the reader keeps priority");
    assert!(card(view, first).tapped && !card(view, first).can_tap_for_mana);
    assert!(!card(view, second).tapped);
    assert_eq!(
        view.you.mana.floating.green, 1,
        "the mana floats in the pool"
    );
    assert_eq!(view.you.mana.open.green, 1, "one Forest is still open");

    assert!(find(&cast.you.battlefield, "Llanowar Elves").is_some());
    assert_eq!(
        cast.you.mana.floating,
        ManaByType::default(),
        "the cast spent the pool"
    );
    assert!(
        !card(&cast, second).tapped,
        "the cast paid from the pool, not the other Forest"
    );

    assert_eq!(floated.you.mana.floating.green, 1);
    assert!(!card(&undone, second).tapped, "undo untaps it");
    assert_eq!(undone.you.mana.floating, ManaByType::default());

    assert_eq!(
        passed.you.mana.floating,
        ManaByType::default(),
        "unspent mana empties as the phase ends (CR 500.4)"
    );
}

/// A source that makes one of several kinds of mana asks which; a mana rock taps for its whole
/// output; a card with no mana ability is refused, and a refusal changes nothing.
#[test]
fn a_source_of_several_kinds_of_mana_asks_which_and_a_rock_makes_its_whole_output() {
    let deck = vec![
        card("Savannah", None, "Land", "{T}: Add {G} or {W}.", None, 20),
        card(
            "Sol Ring",
            Some("{1}"),
            "Artifact",
            "{T}: Add {C}{C}.",
            None,
            20,
        ),
        card(
            "Grizzly Bears",
            Some("{1}{G}"),
            "Creature — Bear",
            "",
            Some(("2", "2")),
            20,
        ),
    ];
    let (asked, white, ring, refused) = engine(move || {
        let (mut game, _) = fish(&deck, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        let savannah = put_down(&mut game, "Savannah");
        let sol = put_down(&mut game, "Sol Ring");
        let bear = put_down(&mut game, "Grizzly Bears");
        game.act(A::SetSandbox { on: false }).unwrap();
        let asked = game.act(A::TapForMana { id: savannah }).unwrap().view;
        let index = asked
            .prompt
            .as_ref()
            .and_then(|p| {
                p.options
                    .iter()
                    .find(|o| o.label.as_deref() == Some("White"))
            })
            .map(|o| o.index)
            .expect("a White answer");
        let white = game.act(A::Choose { index }).unwrap().view;
        let ring = game.act(A::TapForMana { id: sol }).unwrap().view;
        let refused = game.act(A::TapForMana { id: bear }).unwrap_err();
        (asked, white, ring, refused)
    });
    assert_eq!(asked.stage, Stage::Prompt);
    let prompt = asked.prompt.as_ref().unwrap();
    assert_eq!(prompt.kind, "ManaChoice");
    assert_eq!(prompt.source.as_deref(), Some("Savannah"));
    let mut labels: Vec<_> = prompt
        .options
        .iter()
        .filter_map(|o| o.label.clone())
        .collect();
    labels.sort();
    assert_eq!(labels, ["Green", "White"]);
    assert!(
        !find(&asked.you.battlefield, "Savannah").unwrap().tapped,
        "asking taps nothing yet"
    );

    assert_eq!(white.stage, Stage::Main);
    assert_eq!(white.you.mana.floating.white, 1);
    assert!(find(&white.you.battlefield, "Savannah").unwrap().tapped);
    assert_eq!(ring.you.mana.floating.colorless, 2);
    assert!(refused.contains("can't make mana"), "{refused}");
}

/// A source of any color asks the engine's own "which color", and each answer is told by its
/// color, never by the shape of the choice: two `SingleColor`s side by side said nothing (issue
/// #1363).
#[test]
fn a_mana_color_answer_is_told_by_its_color() {
    let deck = vec![card(
        "Manalith",
        Some("{3}"),
        "Artifact",
        "{T}: Add one mana of any color.",
        None,
        40,
    )];
    let (asked, black) = engine(move || {
        let (mut game, _) = fish(&deck, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        let manalith = put_down(&mut game, "Manalith");
        game.act(A::SetSandbox { on: false }).unwrap();
        let asked = game.act(A::TapForMana { id: manalith }).unwrap().view;
        let index = asked
            .prompt
            .as_ref()
            .and_then(|p| {
                p.options
                    .iter()
                    .find(|o| o.label.as_deref() == Some("Black"))
            })
            .map(|o| o.index)
            .expect("a Black answer");
        let black = game.act(A::Choose { index }).unwrap().view;
        (asked, black)
    });
    assert_eq!(asked.stage, Stage::Prompt);
    let prompt = asked.prompt.as_ref().unwrap();
    assert_eq!(prompt.kind, "ChooseManaColor");
    let mut labels: Vec<_> = prompt
        .options
        .iter()
        .filter_map(|o| o.label.clone())
        .collect();
    labels.sort();
    assert_eq!(labels, ["Black", "Blue", "Green", "Red", "White"]);
    assert_eq!(black.you.mana.floating.black, 1);
}

/// Issue #1723: Caged Sun's "add an additional one mana of that color", in Scryfall's Oracle
/// words, is phase's to play — its color chosen as it enters, and a Forest tapped by hand for
/// green makes two. A land's tap for any other color makes one.
#[test]
fn caged_sun_adds_one_more_of_its_color_to_a_lands_mana() {
    let deck = vec![
        card(
            "Forest",
            None,
            "Basic Land — Forest",
            "({T}: Add {G}.)",
            None,
            20,
        ),
        card(
            "Mountain",
            None,
            "Basic Land — Mountain",
            "({T}: Add {R}.)",
            None,
            20,
        ),
        card(
            "Caged Sun",
            Some("{6}"),
            "Artifact",
            "As this artifact enters, choose a color.\nCreatures you control of the chosen color \
             get +1/+1.\nWhenever a land's ability causes you to add one or more mana of the \
             chosen color, add an additional one mana of that color.",
            None,
            20,
        ),
    ];
    let (asked, chosen, green, red) = engine(move || {
        let (mut game, _) = fish(&deck, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        let forest = put_down(&mut game, "Forest");
        let mountain = put_down(&mut game, "Mountain");
        let sun = in_hand(&mut game, "Caged Sun");
        let asked = game.act(A::Play { id: sun }).unwrap().view;
        let index = asked
            .prompt
            .as_ref()
            .and_then(|p| {
                p.options
                    .iter()
                    .find(|o| o.label.as_deref() == Some("Green"))
            })
            .map(|o| o.index)
            .unwrap_or_else(|| panic!("a Green answer: {:?}", asked.prompt));
        let chosen = game.act(A::Choose { index }).unwrap().view;
        let green = game.act(A::TapForMana { id: forest }).unwrap().view;
        let red = game.act(A::TapForMana { id: mountain }).unwrap().view;
        (asked, chosen, green, red)
    });
    assert_eq!(asked.stage, Stage::Prompt);
    let sun = find(&chosen.you.battlefield, "Caged Sun").expect("on the battlefield");
    assert!(sun.gaps.is_empty(), "phase plays all of it: {:?}", sun.gaps);
    assert_eq!(chosen.stage, Stage::Main);
    assert_eq!(
        green.you.mana.floating.green, 2,
        "the Forest's {{G}} and Caged Sun's one more"
    );
    assert_eq!(red.you.mana.floating.red, 1, "red is not the chosen color");
    assert_eq!(red.you.mana.floating.green, 2);
}

/// Issue #1723: the sandbox adds mana to the reader's pool by hand and takes it away — at the
/// main phase, and refused with the sandbox off or with none of that kind to take. A cast spends
/// the added mana like any other, and an undo takes the edit back.
#[test]
fn the_sandbox_adds_mana_to_the_pool_and_takes_it_away() {
    let (added, taken, emptied, refused, off, undone, cast) = engine(|| {
        let mut game = kept();
        let added = game
            .act(A::Mana {
                kind: ManaKind::Green,
                delta: 3,
            })
            .unwrap();
        let taken = game
            .act(A::Mana {
                kind: ManaKind::Green,
                delta: -1,
            })
            .unwrap();
        let emptied = game
            .act(A::Mana {
                kind: ManaKind::Green,
                delta: -5,
            })
            .unwrap();
        let refused = game
            .act(A::Mana {
                kind: ManaKind::Green,
                delta: -1,
            })
            .unwrap_err();
        let undone = game.act(A::Undo).unwrap().view;
        game.act(A::SetSandbox { on: false }).unwrap();
        let off = game
            .act(A::Mana {
                kind: ManaKind::Blue,
                delta: 1,
            })
            .unwrap_err();
        game.act(A::SetSandbox { on: true }).unwrap();
        let bear = in_hand(&mut game, "Grizzly Bears");
        game.act(A::SetSandbox { on: false }).unwrap();
        let cast = game.act(A::Play { id: bear }).unwrap();
        (added, taken, emptied, refused, off, undone, cast)
    });
    assert_eq!(
        added.view.stage,
        Stage::Main,
        "the reader stays where they were"
    );
    assert_eq!(added.view.you.mana.floating.green, 3);
    assert_eq!(
        added.happened,
        vec![H::ManaChanged {
            kind: ManaKind::Green,
            delta: 3,
            floating: 3,
        }]
    );
    assert_eq!(taken.view.you.mana.floating.green, 2);
    assert!(taken.happened.contains(&H::ManaChanged {
        kind: ManaKind::Green,
        delta: -1,
        floating: 2,
    }));
    assert_eq!(
        emptied.view.you.mana.floating,
        ManaByType::default(),
        "taking more than is floating takes what there is"
    );
    assert!(emptied.happened.contains(&H::ManaChanged {
        kind: ManaKind::Green,
        delta: -2,
        floating: 0,
    }));
    assert!(refused.contains("no green mana"), "{refused}");
    assert_eq!(undone.you.mana.floating.green, 2, "undo puts the two back");
    assert!(off.contains("sandbox"), "{off}");
    assert!(
        cast.happened.contains(&H::Cast {
            seat: YOU,
            name: Some("Grizzly Bears".into()),
        }),
        "the pool's {{G}}{{G}} paid for the Bears, no land on the table: {:?}",
        cast.happened
    );
    assert_eq!(cast.view.you.mana.floating, ManaByType::default());
}

#[test]
fn a_life_total_the_rules_change_is_told_for_either_seat() {
    let step = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Fish Feast",
            Some("{G}"),
            "Sorcery",
            "Each opponent loses 2 life and you gain 2 life.",
            None,
            1,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        let feast = in_hand(&mut game, "Fish Feast");
        game.act(A::Play { id: feast }).unwrap()
    });
    assert!(
        step.happened.contains(&H::Cast {
            seat: YOU,
            name: Some("Fish Feast".into()),
        }),
        "{:?}",
        step.happened
    );
    assert!(step.happened.contains(&H::Life {
        seat: FISH,
        amount: -2,
        total: 38
    }));
    assert!(step.happened.contains(&H::Life {
        seat: YOU,
        amount: 2,
        total: 42
    }));
    assert_eq!(step.view.opponents[0].life, 38);
}

/// Issue #1775: an experience counter the rules give reaches the reader's seat and the log —
/// Mizzix's trigger, for an instant of mana value 1 with none yet (CR 122.1).
#[test]
fn an_experience_counter_the_rules_give_is_counted_on_the_seat_and_told() {
    let (mizzix, step) = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Mizzix of the Izmagnus",
            Some("{2}{U}{R}"),
            "Legendary Creature — Goblin Wizard",
            "Whenever you cast an instant or sorcery spell with mana value greater than the number of experience counters you have, you get an experience counter.\nInstant and sorcery spells you cast cost {1} less to cast for each experience counter you have.",
            Some(("2", "2")),
            1,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        put_down(&mut game, "Mizzix of the Izmagnus");
        let mizzix = find(&game.view().you.battlefield, "Mizzix of the Izmagnus")
            .unwrap()
            .clone();
        let growth = in_hand(&mut game, "Giant Growth");
        (mizzix, game.act(A::Play { id: growth }).unwrap())
    });
    assert!(
        mizzix.gaps.is_empty(),
        "the engine plays Mizzix: {:?}",
        mizzix.gaps
    );
    assert!(
        step.happened.contains(&H::Cast {
            seat: YOU,
            name: Some("Giant Growth".into()),
        }),
        "{:?}",
        step.happened
    );
    assert_eq!(step.view.you.experience, 1, "{:?}", step.happened);
    assert!(
        step.happened.contains(&H::PlayerCounters {
            seat: YOU,
            kind: PlaytestPlayerCounter::Experience,
            delta: 1,
            total: 1,
        }),
        "{:?}",
        step.happened
    );
}

/// Issue #1775: the sandbox gives a player counters, and takes them away — experience, energy,
/// poison, rad and tickets, on the reader and on the goldfish alike — told as the rules' own
/// fact. Taking from none, or touching speed, is a refusal, and so is any of it with the sandbox
/// off; undo puts the count back.
#[test]
fn the_sandbox_gives_a_player_counters_and_takes_them_away() {
    fn counters(seat: PlaytestPlayer, kind: PlaytestPlayerCounter, delta: i32) -> A {
        A::PlayerCounters { seat, kind, delta }
    }
    let (given, taken, emptied, energy, poison, rad_ticket, refused, speed, undone, off) =
        engine(|| {
            let mut game = kept();
            let given = game
                .act(counters(YOU, PlaytestPlayerCounter::Experience, 3))
                .unwrap();
            let taken = game
                .act(counters(YOU, PlaytestPlayerCounter::Experience, -1))
                .unwrap();
            let emptied = game
                .act(counters(YOU, PlaytestPlayerCounter::Experience, -5))
                .unwrap();
            let refused = game
                .act(counters(YOU, PlaytestPlayerCounter::Experience, -1))
                .unwrap_err();
            let energy = game
                .act(counters(YOU, PlaytestPlayerCounter::Energy, 2))
                .unwrap();
            let poison = game
                .act(counters(FISH, PlaytestPlayerCounter::Poison, 4))
                .unwrap();
            game.act(counters(YOU, PlaytestPlayerCounter::Rad, 2))
                .unwrap();
            let rad_ticket = game
                .act(counters(FISH, PlaytestPlayerCounter::Ticket, 1))
                .unwrap()
                .view;
            let speed = game
                .act(counters(YOU, PlaytestPlayerCounter::Speed, 1))
                .unwrap_err();
            let undone = game.act(A::Undo).unwrap().view;
            game.act(A::SetSandbox { on: false }).unwrap();
            let off = game
                .act(counters(YOU, PlaytestPlayerCounter::Experience, 1))
                .unwrap_err();
            (
                given, taken, emptied, energy, poison, rad_ticket, refused, speed, undone, off,
            )
        });
    assert_eq!(
        given.view.stage,
        Stage::Main,
        "the reader stays where they were"
    );
    assert_eq!(given.view.you.experience, 3);
    assert_eq!(
        given.happened,
        vec![H::PlayerCounters {
            seat: YOU,
            kind: PlaytestPlayerCounter::Experience,
            delta: 3,
            total: 3,
        }]
    );
    assert_eq!(taken.view.you.experience, 2);
    assert!(taken.happened.contains(&H::PlayerCounters {
        seat: YOU,
        kind: PlaytestPlayerCounter::Experience,
        delta: -1,
        total: 2,
    }));
    assert_eq!(
        emptied.view.you.experience, 0,
        "taking more than there are takes what there is"
    );
    assert!(emptied.happened.contains(&H::PlayerCounters {
        seat: YOU,
        kind: PlaytestPlayerCounter::Experience,
        delta: -2,
        total: 0,
    }));
    assert!(refused.contains("no experience counters"), "{refused}");
    assert_eq!(energy.view.you.energy, 2);
    assert_eq!(
        poison.view.opponents[0].poison, 4,
        "the goldfish's own count"
    );
    assert_eq!(poison.view.you.poison, 0);
    assert!(poison.happened.contains(&H::PlayerCounters {
        seat: FISH,
        kind: PlaytestPlayerCounter::Poison,
        delta: 4,
        total: 4,
    }));
    assert_eq!(rad_ticket.you.rad, 2);
    assert_eq!(rad_ticket.opponents[0].tickets, 1);
    assert!(speed.contains("Speed"), "{speed}");
    assert_eq!(undone.opponents[0].tickets, 0, "undo takes the ticket back");
    assert_eq!(undone.you.rad, 2, "and only the ticket");
    assert!(off.contains("sandbox"), "{off}");
}

/// The sandbox is a setting in a goldfish game too: off, the goldfish game is played by the rules
/// alone, and a play they refuse is refused.
#[test]
fn the_sandbox_turned_off_makes_the_goldfish_game_strict() {
    let (off, refused, drawn) = engine(|| {
        let mut game = kept();
        let off = game.act(A::SetSandbox { on: false }).unwrap().view;
        let bear = find(&off.you.hand, "Grizzly Bears").map(|c| c.id);
        let refused = (
            game.act(A::Draw { count: 1 }).unwrap_err(),
            bear.map(|id| game.act(A::Play { id }).unwrap_err()),
        );
        game.act(A::SetSandbox { on: true }).unwrap();
        (off, refused, game.act(A::Draw { count: 1 }).unwrap().view)
    });
    assert!(!off.sandbox && off.goldfish);
    assert!(refused.0.contains("sandbox"), "{}", refused.0);
    if let Some(play) = refused.1 {
        assert!(play.contains("Turn the sandbox on"), "{play}");
    }
    assert_eq!(drawn.you.hand.len(), off.you.hand.len() + 1);
}

/// Issue #1022: undo puts the board back exactly as it was before the action, redo takes it
/// again, and a new action ends the redo trail.
#[test]
fn undo_and_redo_walk_the_board_back_and_forward() {
    engine(|| {
        let (mut game, step) = fish(&deck(), 7);
        let dealt = step.view;
        assert!(
            !dealt.can_undo && !dealt.can_redo,
            "a new game has no history"
        );
        assert_eq!(
            game.act(A::Undo).unwrap_err(),
            "There is nothing to undo.",
            "nothing to undo is a refusal"
        );

        let kept = game.act(A::Keep { bottom: vec![] }).unwrap().view;
        assert!(kept.can_undo && !kept.can_redo);
        let forest = in_hand(&mut game, "Forest");
        let before = game.view();
        let played = game.act(A::Play { id: forest }).unwrap().view;
        assert_eq!(played.you.mana_open, 1);

        let undone = game.act(A::Undo).unwrap();
        assert!(undone.happened.is_empty(), "undo happens nothing");
        let back = undone.view;
        assert_eq!(
            back.you.hand, before.you.hand,
            "the land is back in the hand"
        );
        assert!(back.you.battlefield.is_empty());
        assert!(back.can_redo);

        let redone = game.act(A::Redo).unwrap().view;
        assert_eq!(redone.you.battlefield, played.you.battlefield);
        assert_eq!(redone.you.mana_open, 1);
        assert!(!redone.can_redo);

        // Back to the opening hand, every action at a time: the mulligan is offered again.
        while game.view().can_undo {
            game.act(A::Undo).unwrap();
        }
        let start = game.view();
        assert_eq!(start.stage, Stage::Mulligan);
        assert_eq!(start.you.hand, dealt.you.hand);

        game.act(A::Mulligan).unwrap();
        let view = game.view();
        assert!(!view.can_redo, "a new action ends the redo trail");
        assert_eq!(game.act(A::Redo).unwrap_err(), "There is nothing to redo.");
        assert_eq!(view.mulligan.unwrap().mulligans, 1);
        game.act(A::Undo).unwrap();
        assert_eq!(
            game.view().mulligan.unwrap().mulligans,
            0,
            "the count goes back too"
        );
    });
}

/// The goldfish's `dead_on` is part of the game an undo goes back to.
#[test]
fn undo_takes_back_the_goldfishs_death_too() {
    let (dead, undone) = engine(|| {
        let mut game = kept();
        let dead = game
            .act(A::SetLife {
                seat: FISH,
                life: 0,
            })
            .unwrap()
            .view;
        (dead, game.act(A::Undo).unwrap().view)
    });
    assert_eq!(dead.opponents[0].dead_on, Some(1));
    assert_eq!(undone.opponents[0].dead_on, None);
    assert_eq!(undone.opponents[0].life, 40);
}

/// A refused action is not one to undo: the board was never changed.
#[test]
fn a_refused_action_is_not_remembered() {
    engine(|| {
        let mut game = kept();
        game.act(A::Undo).unwrap();
        assert!(!game.view().can_undo);
        assert!(game.act(A::Play { id: u64::MAX }).is_err());
        assert!(!game.view().can_undo);
        assert!(
            game.view().can_redo,
            "a refusal leaves the redo trail as it was"
        );
    });
}

/// Issue #1143: a refused answer to the board's own question leaves the question open, as the
/// whole moment is put back and not the engine's state alone — the next answer is taken and
/// Cancel still has something to take back.
#[test]
fn a_refused_answer_to_the_boards_question_keeps_it_open() {
    let (refused, asked, after, cancelled) = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Twin Relic",
            Some("{1}"),
            "Artifact",
            "{1}: You gain 1 life.\n{2}: You gain 2 life.",
            None,
            1,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        for _ in 0..3 {
            put_down(&mut game, "Forest");
        }
        let relic = put_down(&mut game, "Twin Relic");
        let asked = game.act(A::Activate { id: relic }).unwrap();
        let refused = game.act(A::Choose { index: 99 }).unwrap_err();
        let after = game.view();
        (refused, asked, after, game.act(A::Cancel).unwrap())
    });
    assert_eq!(refused, "That answer is no longer on offer.");
    let prompt = asked.view.prompt.as_ref().expect("a question");
    assert_eq!(prompt.kind, "AbilityChoice", "{:?}", asked.happened);
    assert_eq!(after.stage, Stage::Prompt);
    assert_eq!(
        after.prompt.as_ref(),
        Some(prompt),
        "the same question, still open"
    );
    assert_eq!(cancelled.view.stage, Stage::Main);
    assert!(cancelled.view.prompt.is_none());
}

/// Issue #1075: a card the reader cannot pay for is cast without paying (CR 118.9), not put down,
/// so a trigger that asks whether it was cast — Wakening Sun's Avatar's "if you cast it from your
/// hand" — happens. The free cast's emblem is gone after it: the next spell is paid for.
#[test]
fn a_card_played_unpaid_is_cast_and_its_cast_from_hand_trigger_happens() {
    let (free, paid) = engine(|| {
        let mut cards =
            vec![
            card("Plains", None, "Basic Land — Plains", "({T}: Add {W}.)", None, 40),
            card("Grizzly Bears", Some("{1}{G}"), "Creature — Bear", "", Some(("2", "2")), 20),
            card(
                "Savannah Lions",
                Some("{W}"),
                "Creature — Cat",
                "",
                Some(("2", "1")),
                20,
            ),
            card(
                "Wakening Sun's Avatar",
                Some("{5}{W}{W}{W}"),
                "Creature — Dinosaur Avatar",
                "When Wakening Sun's Avatar enters, if you cast it from your hand, destroy all \
                 non-Dinosaur creatures.",
                Some(("7", "7")),
                20,
            ),
        ];
        for c in &mut cards[2..] {
            c.colors = vec!["W".into()];
        }
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        put_down(&mut game, "Grizzly Bears");
        let emblems = game.emblems_for_test();
        let avatar = in_hand(&mut game, "Wakening Sun's Avatar");
        let free = game.act(A::Play { id: avatar }).unwrap();
        assert_eq!(
            game.emblems_for_test(),
            emblems,
            "the free cast's emblem is gone"
        );
        put_down(&mut game, "Plains");
        let lions = in_hand(&mut game, "Savannah Lions");
        (free, game.act(A::Play { id: lions }).unwrap())
    });
    assert!(
        free.happened.contains(&H::Cast {
            seat: YOU,
            name: Some("Wakening Sun's Avatar".into()),
        }),
        "{:?}",
        free.happened
    );
    assert!(find(&free.view.you.battlefield, "Wakening Sun's Avatar").is_some());
    assert!(
        find(&free.view.you.battlefield, "Grizzly Bears").is_none(),
        "the Avatar's trigger destroyed the Bears: {:?}",
        free.happened
    );
    assert!(find(&free.view.you.graveyard, "Grizzly Bears").is_some());
    assert!(paid.happened.contains(&H::Cast {
        seat: YOU,
        name: Some("Savannah Lions".into()),
    }));
    assert!(
        find(&paid.view.you.battlefield, "Plains").unwrap().tapped,
        "the next spell was paid for"
    );
}

/// A free cast that asks a question keeps its emblem while it asks, and Cancel takes the emblem
/// back with the cast: nothing is left that would let the next card be cast free.
#[test]
fn a_free_cast_that_asks_is_cancelled_with_its_emblem() {
    let (emblems, asking, cancelled, step) = engine(|| {
        let mut game = kept();
        for _ in 0..2 {
            put_down(&mut game, "Grizzly Bears");
        }
        let emblems = game.emblems_for_test();
        let growth = in_hand(&mut game, "Giant Growth");
        let step = game.act(A::Play { id: growth }).unwrap();
        let asking = game.emblems_for_test();
        let cancelled = game.act(A::Cancel).unwrap();
        (emblems, asking, game.emblems_for_test(), (step, cancelled))
    });
    let (asked, back) = step;
    assert_eq!(asked.view.stage, Stage::Prompt, "{:?}", asked.happened);
    assert_eq!(
        asking,
        emblems + 1,
        "the emblem is there while the cast asks"
    );
    assert_eq!(cancelled, emblems, "and gone with the cast");
    assert!(
        asked.view.you.emblems.is_empty(),
        "the board's own emblem, never the game's to show"
    );
    assert_eq!(back.view.stage, Stage::Main);
    assert!(find(&back.view.you.hand, "Giant Growth").is_some());
}

/// Two partners, each an 11/11 for {G}: two commanders, so two counts of commander damage.
fn partners() -> Vec<CardFacts> {
    let partner = |name: &str| {
        let mut c = card(
            name,
            Some("{G}"),
            "Legendary Creature — Giant",
            "Partner",
            Some(("11", "11")),
            1,
        );
        c.commander = true;
        c.keywords = vec!["Partner".into()];
        c
    };
    let mut cards = deck();
    cards.retain(|c| !c.commander);
    cards.extend([partner("Ulda, the Mountain"), partner("Brann, the Hill")]);
    cards
}

/// The reader's commanders out of the command zone by hand, a turn cycle on, and the attack step
/// of the reader's next turn: the ids of the two, Ulda first.
fn partners_ready(game: &mut Playtest) -> (u64, u64) {
    let id = |game: &Playtest, name: &str| {
        find(&game.view().you.command, name)
            .unwrap_or_else(|| panic!("{name} in the command zone"))
            .id
    };
    let (ulda, brann) = (id(game, "Ulda, the Mountain"), id(game, "Brann, the Hill"));
    for id in [ulda, brann] {
        game.act(A::Move {
            id,
            to: Place::Battlefield,
        })
        .expect("out of the command zone");
    }
    let on = |game: &Playtest, name: &str| {
        find(&game.view().you.battlefield, name)
            .unwrap_or_else(|| panic!("{name} on the battlefield"))
            .id
    };
    (on(game, "Ulda, the Mountain"), on(game, "Brann, the Hill"))
}

/// Attack the goldfish with `ids` on the reader's next turn, a discard to hand size on the way
/// answered by the engine.
fn attack_fish(game: &mut Playtest, ids: &[u64]) -> PlaytestStep {
    let mut step = game.act(A::EndTurn).expect("a turn cycle");
    while step.view.stage == Stage::Prompt {
        step = game.act(A::Auto).expect("the engine's answer");
    }
    assert_eq!(step.view.stage, Stage::Main);
    let asked = game.act(A::Pass).expect("to combat");
    assert_eq!(asked.view.stage, Stage::Attack);
    game.act(A::Attack {
        attacks: ids
            .iter()
            .map(|&attacker| PlaytestAttackPair {
                attacker,
                target: None,
                player: None,
            })
            .collect(),
    })
    .expect("attack")
}

/// Issue #1336: commander damage is counted per commander (CR 903.10a), so two partners hitting
/// for 11 each are two counts of 11 and no loss, and the 21st from one of them is the goldfish's
/// death (CR 704.6c) with its life still above 0. Undo takes the count back with the game.
#[test]
fn commander_damage_is_counted_per_commander_and_21_from_one_kills_the_goldfish() {
    let (both, again, undone) = engine(|| {
        let (mut game, _) = fish(&partners(), 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        let (ulda, brann) = partners_ready(&mut game);
        let both = attack_fish(&mut game, &[ulda, brann]);
        let again = attack_fish(&mut game, &[ulda]);
        let undone = game.act(A::Undo).expect("undo the attack");
        (both, again, undone)
    });
    let view = &both.view;
    assert_eq!(view.commander_damage_lethal, Some(21));
    let fish = &view.opponents[0];
    assert_eq!(fish.life, 18);
    let dealt: Vec<(&str, PlaytestPlayer, u32)> = fish
        .commander_damage
        .iter()
        .map(|c| (c.name.as_str(), c.player, c.damage))
        .collect();
    assert_eq!(dealt.len(), 2, "one count a commander: {dealt:?}");
    assert!(dealt.contains(&("Ulda, the Mountain", YOU, 11)));
    assert!(dealt.contains(&("Brann, the Hill", YOU, 11)));
    assert!(fish.commander_damage.iter().all(|c| c.card_id.is_some()));
    assert!(view.you.commander_damage.is_empty());
    assert_eq!(fish.dead_on, None, "22 in all, but no 21 from one");
    for source in ["Ulda, the Mountain", "Brann, the Hill"] {
        assert!(
            both.happened.iter().any(|h| matches!(
                h,
                H::CommanderDamage { source: s, seat: FISH, amount: 11, total: 11, .. }
                    if s == source
            )),
            "{source}: {:?}",
            both.happened
        );
    }

    let fish = &again.view.opponents[0];
    assert_eq!(fish.life, 7, "still alive by its life");
    let ulda = fish
        .commander_damage
        .iter()
        .find(|c| c.name == "Ulda, the Mountain")
        .unwrap();
    assert_eq!(ulda.damage, 22);
    assert_eq!(fish.dead_on, Some(3), "dead on the reader's third turn");
    assert!(!fish.out, "the goldfish never loses");
    assert_eq!(again.view.stage, Stage::Main);
    assert!(again.happened.iter().any(|h| matches!(
        h,
        H::CommanderDamage {
            seat: FISH,
            amount: 11,
            total: 22,
            ..
        }
    )));

    let fish = &undone.view.opponents[0];
    assert_eq!(fish.dead_on, None);
    assert!(fish.commander_damage.iter().all(|c| c.damage == 11));
}

/// A game without a commander counts no commander damage at all.
#[test]
fn a_game_without_a_commander_has_no_commander_damage_lethal() {
    let view = engine(|| {
        let mut cards = deck();
        cards.retain(|c| !c.commander);
        fish(&cards, 7).1.view
    });
    assert_eq!(view.commander_damage_lethal, None);
    assert!(view.opponents[0].commander_damage.is_empty());
}

/// A foretell deck (issue #1077): Islands and Behold the Multiverse, the card the issue names.
/// Not Ranar the Ever-Watchful, the issue's other card: phase does not yet parse its free foretell
/// or its exile trigger (`support.rs` reports both as gaps).
fn foretell_deck() -> Vec<CardFacts> {
    let mut commander = card(
        "Vendilion Clique",
        Some("{1}{U}{U}"),
        "Legendary Creature — Faerie Wizard",
        "Flash\nFlying",
        Some(("3", "1")),
        1,
    );
    commander.commander = true;
    commander.keywords = vec!["Flash".into(), "Flying".into()];
    let mut behold = card(
        "Behold the Multiverse",
        Some("{3}{U}"),
        "Instant",
        "Scry 2, then draw two cards.\nForetell {1}{U} (During your turn, you may pay {2} and exile this card from your hand face down. Cast it on a later turn for its foretell cost.)",
        None,
        39,
    );
    behold.keywords = vec!["Foretell".into()];
    vec![
        commander,
        card(
            "Island",
            None,
            "Basic Land — Island",
            "({T}: Add {U}.)",
            None,
            60,
        ),
        behold,
    ]
}

/// The foretell deck's game past its opening hand, at the reader's first main phase.
fn foretelling() -> Playtest {
    let (mut game, _) = fish(&foretell_deck(), 7);
    game.act(A::Keep { bottom: vec![] }).expect("keep seven");
    game
}

/// Answer whatever the rules ask (a scry, a payment) with the engine's own answers, until the
/// reader is back in a main phase.
fn settle(game: &mut Playtest) -> PlaytestView {
    for _ in 0..10 {
        let view = game.view();
        if view.stage != Stage::Prompt {
            return view;
        }
        game.act(A::Auto).expect("the engine answers");
    }
    panic!("the rules kept asking");
}

#[test]
fn a_foretold_card_is_exiled_for_two_and_cast_from_exile_on_a_later_turn() {
    let (offered, foretold, next_turn, cast) = engine(|| {
        let mut game = foretelling();
        put_down(&mut game, "Island");
        put_down(&mut game, "Island");
        let behold = in_hand(&mut game, "Behold the Multiverse");
        let offered = find(&game.view().you.hand, "Behold the Multiverse")
            .is_some_and(|c| c.id == behold && c.can_foretell);
        let foretold = game.act(A::Foretell { id: behold }).expect("foretold");
        let foretold = (foretold.happened, settle(&mut game));
        let next_turn = game.act(A::EndTurn).expect("the next turn").view;
        let in_exile = find(&next_turn.you.exile, "Behold the Multiverse")
            .expect("still in exile")
            .id;
        let cast = game.act(A::Play { id: in_exile }).expect("cast from exile");
        settle(&mut game);
        (offered, foretold, next_turn, (cast.happened, game.view()))
    });
    assert!(offered, "the hand card says it can be foretold");

    let (happened, view) = foretold;
    assert!(happened.contains(&H::Foretold {
        seat: YOU,
        name: Some("Behold the Multiverse".into()),
    }));
    assert!(
        !happened.iter().any(|h| matches!(
            h,
            H::Moved {
                to: Place::Exile,
                ..
            }
        )),
        "the foretelling is the move's line"
    );
    let exiled = find(&view.you.exile, "Behold the Multiverse").expect("foretold in exile");
    assert!(exiled.foretold);
    assert!(
        !exiled.castable,
        "a foretold card is cast on a later turn only"
    );
    assert!(
        view.you
            .battlefield
            .iter()
            .filter(|c| c.name == "Island")
            .all(|c| c.tapped),
        "the {{2}} was paid"
    );

    let exiled = find(&next_turn.you.exile, "Behold the Multiverse").unwrap();
    assert!(
        exiled.castable,
        "on the next turn its foretell cost is open"
    );

    let (happened, view) = cast;
    assert!(happened.contains(&H::Cast {
        seat: YOU,
        name: Some("Behold the Multiverse".into()),
    }));
    assert!(find(&view.you.exile, "Behold the Multiverse").is_none());
    assert!(find(&view.you.graveyard, "Behold the Multiverse").is_some());
}

#[test]
fn foretelling_is_refused_saying_why_when_it_cannot_be_paid() {
    let refused = engine(|| {
        let mut game = foretelling();
        let behold = in_hand(&mut game, "Behold the Multiverse");
        assert!(
            !find(&game.view().you.hand, "Behold the Multiverse")
                .unwrap()
                .can_foretell,
            "not offered without {{2}}"
        );
        let refused = game.act(A::Foretell { id: behold }).unwrap_err();
        assert!(find(&game.view().you.hand, "Behold the Multiverse").is_some());
        refused
    });
    assert!(refused.contains("can't be foretold"), "{refused}");
}

/// A cycling deck (issue #1431): Islands and Hieroglyphic Illumination, which costs four to cast
/// and {U} to cycle — so with one Island down, cycling is the only thing the card can do.
fn cycling_deck() -> Vec<CardFacts> {
    let mut deck = foretell_deck();
    let mut illumination = card(
        "Hieroglyphic Illumination",
        Some("{3}{U}"),
        "Instant",
        "Draw two cards.\nCycling {U} ({U}, Discard this card: Draw a card.)",
        None,
        39,
    );
    illumination.keywords = vec!["Cycling".into()];
    deck[2] = illumination;
    deck
}

/// The cycling deck's game past its opening hand, at the reader's first main phase.
fn cycling() -> Playtest {
    let (mut game, _) = fish(&cycling_deck(), 7);
    game.act(A::Keep { bottom: vec![] }).expect("keep seven");
    game
}

#[test]
fn a_hand_card_with_cycling_is_offered_and_cycled_from_the_hand() {
    let (offered, hand_before, step, view) = engine(|| {
        let mut game = cycling();
        put_down(&mut game, "Island");
        let illumination = in_hand(&mut game, "Hieroglyphic Illumination");
        let before = game.view();
        let offered = find(&before.you.hand, "Hieroglyphic Illumination")
            .is_some_and(|c| c.id == illumination && c.can_activate);
        let step = game
            .act(A::Activate { id: illumination })
            .expect("cycled from the hand");
        (offered, before.you.hand.len(), step, settle(&mut game))
    });
    assert!(
        offered,
        "the hand card says one of its abilities can be activated"
    );
    assert!(
        step.happened
            .iter()
            .any(|h| matches!(h, H::Activated { seat: YOU, .. })),
        "{:?}",
        step.happened
    );
    assert!(
        find(&view.you.graveyard, "Hieroglyphic Illumination").is_some(),
        "the cycled card is discarded"
    );
    assert_eq!(view.you.hand.len(), hand_before, "one discarded, one drawn");
    assert!(
        view.you
            .battlefield
            .iter()
            .filter(|c| c.name == "Island")
            .all(|c| c.tapped),
        "the {{U}} was paid"
    );
}

#[test]
fn a_hand_card_with_cycling_is_not_offered_when_it_cannot_be_paid() {
    let (offered, refused) = engine(|| {
        let mut game = cycling();
        let illumination = in_hand(&mut game, "Hieroglyphic Illumination");
        let offered = find(&game.view().you.hand, "Hieroglyphic Illumination")
            .unwrap()
            .can_activate;
        let refused = game.act(A::Activate { id: illumination }).unwrap_err();
        assert!(find(&game.view().you.hand, "Hieroglyphic Illumination").is_some());
        (offered, refused)
    });
    assert!(!offered, "not offered without {{U}}");
    assert!(refused.contains("no ability"), "{refused}");
}

/// An unearth deck (issue #1714): Swamps and Dregscape Zombie, whose Unearth {B} is phase's own
/// (`database/unearth.rs`, CR 702.84a) — an activated ability that works only from the graveyard.
fn unearth_deck() -> Vec<CardFacts> {
    let mut commander = card(
        "Ayara, First of Locthwain",
        Some("{B}{B}{B}"),
        "Legendary Creature — Elf Noble",
        "Whenever Ayara, First of Locthwain or another black creature you control enters, each opponent loses 1 life and you gain 1 life.\n{T}, Sacrifice another black creature: Draw a card.",
        Some(("2", "3")),
        1,
    );
    commander.commander = true;
    let mut zombie = card(
        "Dregscape Zombie",
        Some("{1}{B}"),
        "Creature — Zombie",
        "Unearth {B} ({B}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)",
        Some(("2", "1")),
        39,
    );
    zombie.keywords = vec!["Unearth".into()];
    let mut deck = vec![
        commander,
        card(
            "Swamp",
            None,
            "Basic Land — Swamp",
            "({T}: Add {B}.)",
            None,
            60,
        ),
        zombie,
    ];
    for c in &mut deck {
        c.colors = if c.mana_cost.is_some() {
            vec!["B".into()]
        } else {
            vec![]
        };
        c.color_identity = vec!["B".into()];
    }
    deck
}

/// The unearth deck's game at the reader's first main phase, with a Dregscape Zombie put into
/// the graveyard by hand — and its id there.
fn unearthing() -> (Playtest, u64) {
    let (mut game, _) = fish(&unearth_deck(), 7);
    game.act(A::Keep { bottom: vec![] }).expect("keep seven");
    let zombie = in_hand(&mut game, "Dregscape Zombie");
    let step = game
        .act(A::Move {
            id: zombie,
            to: Place::Graveyard,
        })
        .expect("into the graveyard");
    let id = find(&step.view.you.graveyard, "Dregscape Zombie")
        .expect("in the graveyard")
        .id;
    (game, id)
}

#[test]
fn a_graveyard_card_with_unearth_is_offered_returned_with_haste_and_exiled_at_the_end_step() {
    let (offered, step, returned, attacked, next_turn) = engine(|| {
        let (mut game, _) = unearthing();
        put_down(&mut game, "Swamp");
        let before = game.view();
        let zombie = find(&before.you.graveyard, "Dregscape Zombie").unwrap();
        let offered = (zombie.can_activate, zombie.gaps.clone());
        let step = game
            .act(A::Activate { id: zombie.id })
            .expect("unearthed from the graveyard");
        let returned = settle(&mut game);
        let on_field = find(&returned.you.battlefield, "Dregscape Zombie")
            .expect("on the battlefield")
            .id;
        // Haste: it attacks the turn it came back.
        let asked = game.act(A::Pass).expect("to combat");
        assert_eq!(asked.view.stage, Stage::Attack);
        let attacked = game
            .act(A::Attack {
                attacks: vec![PlaytestAttackPair {
                    attacker: on_field,
                    target: None,
                    player: None,
                }],
            })
            .expect("attack");
        let mut next_turn = game.act(A::EndTurn).expect("a turn cycle");
        while next_turn.view.stage == Stage::Prompt {
            next_turn = game.act(A::Auto).expect("the engine's answer");
        }
        (offered, step, returned, attacked, next_turn)
    });
    let (can_activate, gaps) = offered;
    assert!(
        can_activate,
        "the graveyard card says one of its abilities can be activated"
    );
    assert!(gaps.is_empty(), "phase plays all of it: {gaps:?}");
    assert!(
        step.happened.iter().any(|h| matches!(
            h,
            H::Activated { seat: YOU, name } if name == "Dregscape Zombie"
        )),
        "{:?}",
        step.happened
    );

    assert!(find(&returned.you.graveyard, "Dregscape Zombie").is_none());
    let zombie = find(&returned.you.battlefield, "Dregscape Zombie").unwrap();
    assert!(
        zombie
            .effects
            .iter()
            .any(|e| e.gained.iter().any(|k| k == "Haste")),
        "it gains haste: {:?}",
        zombie.effects
    );
    assert!(
        returned
            .you
            .battlefield
            .iter()
            .filter(|c| c.name == "Swamp")
            .all(|c| c.tapped),
        "the {{B}} was paid"
    );

    assert_eq!(
        attacked.view.opponents[0].life, 38,
        "a hasty 2/1 hit the goldfish"
    );

    let view = &next_turn.view;
    assert_eq!(view.stage, Stage::Main);
    assert!(
        find(&view.you.exile, "Dregscape Zombie").is_some(),
        "exiled at the beginning of the end step"
    );
    assert!(find(&view.you.battlefield, "Dregscape Zombie").is_none());
    assert!(find(&view.you.graveyard, "Dregscape Zombie").is_none());
}

#[test]
fn a_graveyard_card_with_unearth_is_not_offered_when_it_cannot_be_paid() {
    let (offered, refused, still) = engine(|| {
        let (mut game, zombie) = unearthing();
        let offered = find(&game.view().you.graveyard, "Dregscape Zombie")
            .unwrap()
            .can_activate;
        let refused = game.act(A::Activate { id: zombie }).unwrap_err();
        let still = find(&game.view().you.graveyard, "Dregscape Zombie").is_some();
        (offered, refused, still)
    });
    assert!(!offered, "not offered without {{B}}");
    assert!(refused.contains("no ability"), "{refused}");
    assert!(still, "a refusal changes nothing");
}

/// A modal double-faced card of two faces, each `(name, cost, type line, text)`.
fn modal(
    card_id: &str,
    front: (&str, &str, &str, &str),
    back: (&str, &str, &str, &str),
) -> CardFacts {
    let face = |(name, cost, type_line, text): (&str, &str, &str, &str)| FaceFacts {
        name: name.into(),
        mana_cost: Some(cost.into()),
        type_line: Some(type_line.into()),
        oracle_text: Some(text.into()),
        ..FaceFacts::default()
    };
    CardFacts {
        card_id: card_id.into(),
        // The engine joins a card's faces by their oracle id.
        oracle_id: Some(format!("oracle-{card_id}")),
        name: format!("{} // {}", front.0, back.0),
        quantity: 1,
        type_line: Some(format!("{} // {}", front.2, back.2)),
        layout: Some("modal_dfc".into()),
        faces: vec![face(front), face(back)],
        color_identity: vec!["G".into()],
        ..CardFacts::default()
    }
}

/// Answer whatever the board asks with its first option, until it asks nothing.
fn answer_first(game: &mut Playtest, mut step: PlaytestStep) -> PlaytestStep {
    for _ in 0..8 {
        if step.view.stage != Stage::Prompt {
            return step;
        }
        step = game.act(A::Choose { index: 0 }).expect("answer");
    }
    panic!("the board kept asking: {:?}", step.view.prompt);
}

/// A modal double-faced card played on its back face keeps its printing, there and after it
/// leaves the battlefield on its front face again as a new object (issue #1144).
#[test]
fn a_modal_double_faced_card_played_by_its_back_face_keeps_its_printing() {
    let (played, gone) = engine(|| {
        let mut cards = deck();
        cards.push(modal(
            "print-bala-ged",
            (
                "Bala Ged Recovery",
                "{2}{G}",
                "Sorcery",
                "Return target card from your graveyard to your hand.",
            ),
            ("Bala Ged Sanctuary", "", "Land", "{T}: Add {G}."),
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let id = in_hand(&mut game, "Bala Ged Recovery");
        let step = game.act(A::Play { id }).unwrap();
        let played = answer_first(&mut game, step);
        let id = find(&played.view.you.battlefield, "Bala Ged Sanctuary")
            .expect("played as its land")
            .id;
        let gone = game
            .act(A::Move {
                id,
                to: Place::Graveyard,
            })
            .unwrap();
        (played, gone)
    });
    let land = find(&played.view.you.battlefield, "Bala Ged Sanctuary").unwrap();
    assert_eq!(land.card_id.as_deref(), Some("print-bala-ged"));
    assert_eq!(land.face, 1, "drawn by its back");
    assert_eq!(land.lane, Lane::Land);
    let card = find(&gone.view.you.graveyard, "Bala Ged Recovery").expect("its front face");
    assert_eq!(card.card_id.as_deref(), Some("print-bala-ged"));
    assert_eq!(card.face, 0, "its front again");
}

/// A permanent that transforms is drawn by its back (issue #1804): the printing stays, the side
/// of it turns, and a source on the stack or in a prompt is drawn the same way.
#[test]
fn a_transformed_permanent_is_drawn_by_its_back_face() {
    let (front, flipped, loyalty, gone) = engine(|| {
        let mut cards = deck();
        let mut liliana = modal(
            "print-liliana",
            (
                "Liliana, Heretical Healer",
                "{1}{B}{B}",
                "Legendary Creature — Human Cleric",
                "Lifelink\nWhenever another nontoken creature you control dies, exile Liliana, then return her to the battlefield transformed under her owner's control. If you do, create a 2/2 black Zombie creature token.",
            ),
            (
                "Liliana, Defiant Necromancer",
                "",
                "Legendary Planeswalker — Liliana",
                "+2: Each player discards a card.",
            ),
        );
        liliana.layout = Some("transform".into());
        liliana.faces[0].power = Some("2".into());
        liliana.faces[0].toughness = Some("3".into());
        liliana.faces[1].loyalty = Some("3".into());
        cards.push(liliana);
        cards.push(card(
            "Willing Martyr",
            Some("{G}"),
            "Creature — Human",
            "Sacrifice this creature: You gain 1 life.",
            Some(("1", "1")),
            2,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        put_down(&mut game, "Liliana, Heretical Healer");
        let martyr = put_down(&mut game, "Willing Martyr");
        let front = game.view();
        // A real death, paid as a cost: a move by hand is a put, and sets off nothing.
        let died = game.act(A::Activate { id: martyr }).unwrap();
        let died = answer_first(&mut game, died);
        let (flipped, _) = resolve(&mut game, died);
        let id = find(
            &flipped.view.you.battlefield,
            "Liliana, Defiant Necromancer",
        )
        .expect("she transformed")
        .id;
        // Held, with something to respond with, or it resolves at once against the goldfish.
        put_down(&mut game, "Willing Martyr");
        game.act(A::SetHold { on: true }).unwrap();
        let loyalty = game.act(A::Activate { id }).unwrap();
        let gone = game
            .act(A::Undo)
            .and_then(|_| {
                game.act(A::Move {
                    id,
                    to: Place::Graveyard,
                })
            })
            .unwrap();
        (front, flipped, loyalty, gone)
    });
    let healer = find(&front.you.battlefield, "Liliana, Heretical Healer").unwrap();
    assert_eq!(
        (healer.card_id.as_deref(), healer.face),
        (Some("print-liliana"), 0)
    );
    let necromancer = find(
        &flipped.view.you.battlefield,
        "Liliana, Defiant Necromancer",
    )
    .unwrap();
    assert_eq!(
        (necromancer.card_id.as_deref(), necromancer.face),
        (Some("print-liliana"), 1)
    );
    let ability = loyalty.view.stack.first().expect("her ability");
    assert_eq!(
        (ability.card_id.as_deref(), ability.face),
        (Some("print-liliana"), 1)
    );
    let card = find(&gone.view.you.graveyard, "Liliana, Heretical Healer").expect("her front");
    assert_eq!(
        (card.card_id.as_deref(), card.face),
        (Some("print-liliana"), 0)
    );
}

/// A commander on its back face is still the commander: it shows so, keeps its printing and goes
/// back to the command zone, its tax raised (issue #1144).
#[test]
fn a_commander_cast_by_its_back_face_is_still_the_commander() {
    let (cast, back) = engine(|| {
        let mut cards = deck();
        cards.retain(|c| !c.commander);
        let mut halvar = modal(
            "print-halvar",
            (
                "Halvar, God of Battle",
                "{2}{G}{G}",
                "Legendary Creature — God",
                "",
            ),
            ("Sword of the Realms", "{1}{G}", "Legendary Artifact", ""),
        );
        halvar.faces[0].power = Some("4".into());
        halvar.faces[0].toughness = Some("4".into());
        halvar.commander = true;
        cards.push(halvar);
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let id = game.view().you.command[0].id;
        let step = game.act(A::Play { id }).unwrap();
        let prompt = step.view.prompt.clone().expect("which face");
        let index = prompt.options.last().expect("two faces").index;
        let cast = game.act(A::Choose { index }).unwrap();
        let cast = answer_first(&mut game, cast);
        let id = find(&cast.view.you.battlefield, "Sword of the Realms")
            .expect("cast as its back face")
            .id;
        let back = game
            .act(A::Move {
                id,
                to: Place::Command,
            })
            .expect("a commander goes to the command zone");
        (cast, back)
    });
    let sword = find(&cast.view.you.battlefield, "Sword of the Realms").unwrap();
    assert!(sword.is_commander);
    assert_eq!(sword.card_id.as_deref(), Some("print-halvar"));
    assert_eq!(sword.face, 1);
    assert_eq!(back.view.you.command.len(), 1);
    assert!(back.view.you.command[0].is_commander);
    assert_eq!(back.view.you.command[0].tax, 2);
    assert_eq!(back.view.you.command[0].face, 0);
}

fn sorin() -> CardFacts {
    let mut sorin = card(
        "Sorin, Lord of Innistrad",
        Some("{2}{W}{B}"),
        "Legendary Planeswalker — Sorin",
        "+1: Create a 1/1 black Vampire creature token with lifelink.\n−3: You get an emblem with \"Creatures you control get +1/+0.\"\n−7: Destroy up to three target creatures and/or other planeswalkers. Return each card put into a graveyard this way to the battlefield under your control.",
        None,
        1,
    );
    sorin.loyalty = Some("3".into());
    sorin
}

/// Pass until the stack is empty: the reader's own ability resolves, the goldfish answering
/// nothing. How many passes it took, for undo.
fn resolve(game: &mut Playtest, mut step: PlaytestStep) -> (PlaytestStep, usize) {
    let mut passes = 0;
    while !step.view.stack.is_empty() {
        assert!(
            passes < 8,
            "the stack never resolved: {:?}",
            step.view.stack
        );
        step = game.act(A::Pass).expect("pass");
        passes += 1;
    }
    (step, passes)
}

/// Issue #1333: a planeswalker's emblem is on the reader's seat — drawn by the deck's own emblem
/// printing, with its words — its effect is applied, and it stays for the rest of the game:
/// through the opponent's turn, though the planeswalker that made it died paying for it, and
/// through undo and redo. A planeswalker put down by hand enters with its loyalty, so its
/// ability can be paid for at all.
#[test]
fn a_planeswalkers_emblem_is_shown_applied_and_kept_for_the_rest_of_the_game() {
    let (put, made, next_turn, undone, redone) = engine(|| {
        let mut cards = deck();
        cards.push(sorin());
        let tokens = [crate::tokens::TokenFacts {
            oracle_id: "oracle-sorin-emblem".into(),
            name: "Sorin, Lord of Innistrad Emblem".into(),
            card_id: "deck-sorin-emblem".into(),
            sources: vec!["Sorin, Lord of Innistrad".into()],
        }];
        let (mut game, _) =
            Playtest::new(&cards, &tokens, &[], 7, Difficulty::default()).expect("a game starts");
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        put_down(&mut game, "Grizzly Bears");
        let walker = put_down(&mut game, "Sorin, Lord of Innistrad");
        let put = game.view();
        let asked = game.act(A::Activate { id: walker }).expect("activate");
        let prompt = asked.view.prompt.expect("which ability");
        // The −3 is Sorin's second ability; the +1 is the first.
        let minus = prompt
            .options
            .iter()
            .find(|o| o.number == Some(1))
            .unwrap_or_else(|| panic!("the −3 is offered: {prompt:?}"))
            .index;
        let chosen = game.act(A::Choose { index: minus }).expect("the −3");
        let mut happened = chosen.happened.clone();
        let (made, passes) = resolve(&mut game, chosen);
        happened.extend(made.happened.clone());
        // Drawing for Sorin filled the hand, so the cleanup asks for a discard: the engine's
        // AI answers it.
        let mut next_turn = game
            .act(A::EndTurn)
            .expect("to the goldfish's turn and back");
        // The −3 chosen, the passes it took to resolve, and the turn ended.
        let mut actions = passes + 2;
        while next_turn.view.stage == Stage::Prompt {
            next_turn = game.act(A::Auto).expect("discard to hand size");
            actions += 1;
        }
        for _ in 0..actions {
            game.act(A::Undo).expect("undo");
        }
        let undone = game.view();
        let mut redone = None;
        for _ in 0..actions {
            redone = Some(game.act(A::Redo).expect("redo").view);
        }
        (
            put,
            (made.view, happened),
            next_turn,
            undone,
            redone.unwrap(),
        )
    });

    let walker = find(&put.you.battlefield, "Sorin, Lord of Innistrad").expect("put down");
    assert_eq!(
        walker
            .counters
            .iter()
            .find(|c| c.kind == "loyalty")
            .map(|c| c.count),
        Some(3),
        "a planeswalker put down by hand enters with its loyalty: {:?}",
        walker.counters
    );
    assert!(put.you.emblems.is_empty());

    let (view, happened) = made;
    assert_eq!(view.you.emblems.len(), 1, "{:?}", view.you.emblems);
    let emblem = &view.you.emblems[0];
    assert_eq!(emblem.source.as_deref(), Some("Sorin, Lord of Innistrad"));
    assert_eq!(emblem.card_id.as_deref(), Some("deck-sorin-emblem"));
    assert!(
        emblem.text.iter().any(|t| t.contains("+1/+0")),
        "its words: {emblem:?}"
    );
    assert!(
        find(&view.you.battlefield, "Sorin, Lord of Innistrad").is_none(),
        "Sorin paid its last loyalty for it"
    );
    assert!(
        happened.iter().any(|h| matches!(
            h,
            H::Emblem { seat: YOU, source: Some(s) } if s == "Sorin, Lord of Innistrad"
        )),
        "{happened:?}"
    );
    let bears = find(&view.you.battlefield, "Grizzly Bears").expect("the bear");
    assert_eq!(
        (bears.power, bears.toughness),
        (Some(3), Some(2)),
        "the emblem's +1/+0"
    );
    assert!(
        bears
            .effects
            .iter()
            .any(|e| e.source == "Sorin, Lord of Innistrad Emblem" && e.power == Some(1)),
        "the bear's effect names the emblem: {:?}",
        bears.effects
    );
    assert!(
        view.opponents[0].emblems.is_empty(),
        "the goldfish's rules emblems are not the game's"
    );

    let later = &next_turn.view;
    assert_eq!(later.active, YOU, "the reader's next turn");
    assert!(later.turn > view.turn);
    assert_eq!(
        later.you.emblems, view.you.emblems,
        "for the rest of the game"
    );
    let bears = find(&later.you.battlefield, "Grizzly Bears").expect("the bear");
    assert_eq!(bears.power, Some(3), "and still applied");

    assert!(undone.you.emblems.is_empty(), "undo takes the emblem back");
    let bears = find(&undone.you.battlefield, "Grizzly Bears").expect("the bear");
    assert_eq!(bears.power, Some(2));
    assert_eq!(
        redone.you.emblems, later.you.emblems,
        "and redo brings it again"
    );
}

/// Issue #1333: a global effect — an anthem's static — is applied to every creature it reaches,
/// the ones that come after it too, and lasts from turn to turn.
#[test]
fn an_anthem_put_down_by_hand_reaches_every_creature_from_turn_to_turn() {
    let (now, later) = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Glorious Anthem",
            Some("{1}{W}{W}"),
            "Enchantment",
            "Creatures you control get +1/+1.",
            None,
            1,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        put_down(&mut game, "Grizzly Bears");
        put_down(&mut game, "Glorious Anthem");
        put_down(&mut game, "Llanowar Elves");
        let now = game.view();
        (now, game.act(A::EndTurn).expect("a turn later").view)
    });
    for view in [&now, &later] {
        let bears = find(&view.you.battlefield, "Grizzly Bears").expect("the bear");
        assert_eq!((bears.power, bears.toughness), (Some(3), Some(3)));
        let elves = find(&view.you.battlefield, "Llanowar Elves").expect("the elf");
        assert_eq!((elves.power, elves.toughness), (Some(2), Some(2)));
        assert!(
            view.you.emblems.is_empty(),
            "an anthem is a permanent, not an emblem"
        );
    }
}

/// Issue #1327: each continuous effect on a card comes with it, by kind and source — a resolved
/// spell's (Giant Growth's +3/+3) and a permanent's static (an anthem's +1/+1 and trample) alike —
/// and a permanent's static on itself is its printed self, never an effect on it.
#[test]
fn a_card_carries_each_effect_on_it_with_its_source() {
    let mut cards = deck();
    cards.push(card(
        "Banner Marshal",
        Some("{1}{G}"),
        "Creature — Human Soldier",
        "Creatures you control get +1/+1 and have trample.",
        Some(("2", "2")),
        8,
    ));
    let (grown, marshal, bears) = engine(move || {
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        put_down(&mut game, "Grizzly Bears");
        let growth = in_hand(&mut game, "Giant Growth");
        let grown = game.act(A::Play { id: growth }).unwrap().view;
        let grown = find(&grown.you.battlefield, "Grizzly Bears")
            .unwrap()
            .clone();
        put_down(&mut game, "Banner Marshal");
        let view = game.view();
        let on = |name: &str| find(&view.you.battlefield, name).unwrap().clone();
        (grown, on("Banner Marshal"), on("Grizzly Bears"))
    });
    assert_eq!(
        grown.effects,
        vec![CardEffect {
            kind: EffectKind::ModifyPt,
            source: "Giant Growth".into(),
            gained: vec![],
            lost: vec![],
            loses_abilities: false,
            abilities: vec![],
            power: Some(3),
            toughness: Some(3),
        }],
    );
    let from = |card: &GameCard, kind: EffectKind, source: &str| {
        card.effects
            .iter()
            .find(|e| e.kind == kind && e.source == source)
            .cloned()
            .unwrap_or_else(|| panic!("no {kind:?} from {source} on {card:?}"))
    };
    let anthem = from(&bears, EffectKind::ModifyPt, "Banner Marshal");
    assert_eq!((anthem.power, anthem.toughness), (Some(1), Some(1)));
    let trample = from(&bears, EffectKind::Ability, "Banner Marshal");
    assert_eq!(trample.gained, vec!["Trample".to_string()]);
    assert!(
        bears.effects.iter().any(|e| e.source == "Giant Growth"),
        "the growth lasts the turn: {bears:?}",
    );
    assert_eq!(
        marshal.effects,
        vec![],
        "its own static is its printed self"
    );
    assert_eq!((marshal.power, marshal.toughness), (Some(3), Some(3)));
}

/// Issue #1327's card: an effect that makes a creature a Demon and grants it a dies trigger is
/// two effects from one source — the type it gained, and the trigger's own text.
#[test]
fn a_type_and_a_granted_trigger_are_told_with_their_source() {
    let mut cards = deck();
    cards.push(card(
        "Demonic Pact Rite",
        Some("{G}"),
        "Instant",
        "Until end of turn, target creature becomes a Demon in addition to its other types and gains \"When this creature dies, draw a card.\"",
        None,
        8,
    ));
    let bear = engine(move || {
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        put_down(&mut game, "Grizzly Bears");
        let rite = in_hand(&mut game, "Demonic Pact Rite");
        let view = game.act(A::Play { id: rite }).unwrap().view;
        find(&view.you.battlefield, "Grizzly Bears")
            .unwrap()
            .clone()
    });
    let kinds: Vec<_> = bear
        .effects
        .iter()
        .map(|e| (e.kind, e.source.as_str()))
        .collect();
    assert_eq!(
        kinds,
        vec![
            (EffectKind::Type, "Demonic Pact Rite"),
            (EffectKind::Ability, "Demonic Pact Rite"),
        ],
        "{bear:?}",
    );
    assert_eq!(bear.effects[0].gained, vec!["Demon".to_string()]);
    assert!(bear.type_line.contains("Demon"), "{}", bear.type_line);
    assert_eq!(bear.effects[1].abilities.len(), 1, "{bear:?}");
    assert!(
        bear.effects[1].abilities[0].to_lowercase().contains("dies"),
        "{:?}",
        bear.effects[1].abilities,
    );
}

/// Issue #1328: a "you may" in an ability the reader activated asks with the ability's words, so
/// the board can say what is being agreed to — not the card's name alone.
#[test]
fn a_may_in_an_activated_ability_asks_with_its_words() {
    let step = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Wishing Stone",
            Some("{1}"),
            "Artifact",
            "{1}, {T}: You may draw a card.",
            None,
            1,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        for _ in 0..2 {
            put_down(&mut game, "Forest");
        }
        let stone = put_down(&mut game, "Wishing Stone");
        let mut step = game.act(A::Activate { id: stone }).expect("activate");
        for _ in 0..4 {
            if step.view.prompt.is_some() {
                break;
            }
            step = game.act(A::Pass).expect("pass");
        }
        step
    });
    let prompt = step.view.prompt.as_ref().expect("the may is asked");
    assert_eq!(prompt.kind, "OptionalEffectChoice", "{:?}", step.happened);
    assert_eq!(prompt.source.as_deref(), Some("Wishing Stone"));
    assert!(
        prompt
            .source_text
            .as_deref()
            .is_some_and(|t| t.to_lowercase().contains("draw a card")),
        "the question names its ability's words: {prompt:?}"
    );
}

/// A game whose library holds Invoke Calamity, cheap for the test, and one instant to cast with
/// it — moved to the graveyard by hand, so the free-cast window offers the graveyard alone.
fn calamity() -> (Playtest, u64, u64) {
    let mut cards: Vec<CardFacts> = deck()
        .into_iter()
        .filter(|c| c.name != "Giant Growth")
        .collect();
    cards.push(card(
        "Invoke Calamity",
        Some("{G}"),
        "Instant",
        "You may cast up to two instant and/or sorcery spells with total mana value 6 or less from your graveyard and/or hand without paying their mana costs. If those spells would be put into your graveyard, exile them instead. Exile Invoke Calamity.",
        None,
        1,
    ));
    cards.push(card(
        "Quick Study",
        Some("{G}"),
        "Instant",
        "Draw a card.",
        None,
        1,
    ));
    let (mut game, _) = fish(&cards, 7);
    game.act(A::Keep { bottom: vec![] }).unwrap();
    let forest = in_hand(&mut game, "Forest");
    game.act(A::Play { id: forest }).unwrap();
    let study = in_hand(&mut game, "Quick Study");
    game.act(A::Move {
        id: study,
        to: Place::Graveyard,
    })
    .expect("into the graveyard");
    let invoke = in_hand(&mut game, "Invoke Calamity");
    (game, invoke, study)
}

/// "You may cast … from your graveyard" is a pick of the cards it may cast (issue #1329): one
/// card or none, where the cards lie, so the board can ask whether to cast before it shows them.
/// Picking none declines, and nothing is cast.
#[test]
fn an_optional_cast_from_the_graveyard_is_a_pick_that_may_be_declined() {
    let (asked, declined, study) = engine(|| {
        let (mut game, invoke, study) = calamity();
        let asked = game.act(A::Play { id: invoke }).unwrap();
        let declined = game.act(A::PickCards { ids: vec![] }).unwrap();
        (asked, declined, study)
    });
    assert_eq!(asked.view.stage, Stage::Prompt, "{:?}", asked.happened);
    let prompt = asked.view.prompt.as_ref().unwrap();
    assert_eq!(prompt.kind, "CastOffer");
    let pick = prompt.pick.as_ref().expect("asked as a pick");
    assert_eq!(pick.purpose, PlaytestPickPurpose::Cast);
    assert_eq!((pick.min, pick.max), (0, 1), "one card, or none");
    assert_eq!(pick.eligible, vec![study]);
    assert_eq!(pick.zone, Some(Place::Graveyard));
    assert!(
        prompt
            .options
            .iter()
            .any(|o| o.cards.iter().any(|c| c.id == study)),
        "the engine's own answers name the card they cast"
    );

    assert_eq!(declined.view.stage, Stage::Main, "{:?}", declined.happened);
    assert!(find(&declined.view.you.graveyard, "Quick Study").is_some());
    assert!(find(&declined.view.you.exile, "Invoke Calamity").is_some());
    assert!(!declined.happened.contains(&H::Cast {
        seat: YOU,
        name: Some("Quick Study".into()),
    }));
}

/// Picking the card casts it from the graveyard, free, and exiles it as it resolves.
#[test]
fn an_optional_cast_from_the_graveyard_casts_the_card_picked() {
    let cast = engine(|| {
        let (mut game, invoke, study) = calamity();
        game.act(A::Play { id: invoke }).unwrap();
        let mut step = game.act(A::PickCards { ids: vec![study] }).unwrap();
        let mut happened = step.happened.clone();
        // The window may be offered again with nothing left in it to cast; close it.
        while step.view.stage == Stage::Prompt {
            step = game.act(A::PickCards { ids: vec![] }).unwrap();
            happened.extend(step.happened.clone());
        }
        (step, happened)
    });
    let (step, happened) = cast;
    assert_eq!(step.view.stage, Stage::Main, "{happened:?}");
    assert!(happened.contains(&H::Cast {
        seat: YOU,
        name: Some("Quick Study".into()),
    }));
    assert!(find(&step.view.you.graveyard, "Quick Study").is_none());
    assert!(find(&step.view.you.exile, "Quick Study").is_some());
}

/// Issue #1522: the sandbox is not the main phase's alone. At a step the reader stopped at — the
/// goldfish's upkeep — a draw and a life total are taken, and the reader stays at that stop for
/// each: an edit never passes the priority it was made at. Passing then moves on.
#[test]
fn the_sandbox_edits_at_a_stop_in_the_goldfishs_turn_and_the_reader_stays_there() {
    let (stopped, drawn, set, passed) = engine(|| {
        let mut game = kept();
        game.act(A::SetStops {
            stops: vec![PlaytestStop {
                seat: Seat::Opponent,
                step: PlaytestStopStep::Upkeep,
            }],
        })
        .unwrap();
        let mut step = game.act(A::Pass).unwrap();
        while step.view.active == YOU {
            step = game.act(A::Pass).unwrap();
        }
        let drawn = game.act(A::Draw { count: 1 }).unwrap();
        let set = game
            .act(A::SetLife {
                seat: FISH,
                life: 7,
            })
            .unwrap();
        (step, drawn, set, game.act(A::Pass).unwrap())
    });
    assert_eq!(stopped.view.stage, Stage::Respond);
    assert_eq!(stopped.view.phase, PlaytestPhase::Beginning);
    for edited in [&drawn, &set] {
        assert_eq!(edited.view.stage, Stage::Respond, "{:?}", edited.happened);
        assert_eq!(edited.view.active, FISH);
        assert_eq!(edited.view.phase, PlaytestPhase::Beginning);
    }
    assert_eq!(drawn.view.you.hand.len(), stopped.view.you.hand.len() + 1);
    assert_eq!(set.view.opponents[0].life, 7);
    assert!(
        !(passed.view.stage == Stage::Respond && passed.view.phase == PlaytestPhase::Beginning),
        "passing leaves the stop"
    );
}

/// Issue #1522: in the declare-attackers step a creature is tapped, untapped and pumped by hand.
/// phase re-reads who may attack after each edit, so the tapped bear is no longer offered, the
/// untapped one is again, and its counter is in the damage it deals.
#[test]
fn the_sandbox_edits_in_the_declare_attackers_step_and_the_attackers_follow() {
    let (tapped, untapped, pumped, hit) = engine(|| {
        let mut game = kept();
        for _ in 0..2 {
            put_down(&mut game, "Grizzly Bears");
        }
        // The draws that found the bears are past the hand size: the cleanup asks what to discard.
        let mut step = game.act(A::EndTurn).unwrap();
        while step.view.stage == Stage::Prompt {
            step = game.act(A::Auto).unwrap();
        }
        let bear = find(&game.view().you.battlefield, "Grizzly Bears")
            .unwrap()
            .id;
        assert_eq!(game.act(A::Pass).unwrap().view.stage, Stage::Attack);
        let tap = |tapped| A::Tap {
            ids: vec![bear],
            tapped,
        };
        let tapped = game.act(tap(true)).unwrap();
        let untapped = game.act(tap(false)).unwrap();
        let pumped = game
            .act(A::Counters {
                id: bear,
                kind: "+1/+1".into(),
                delta: 1,
            })
            .unwrap();
        let hit = game
            .act(A::Attack {
                attacks: vec![PlaytestAttackPair {
                    attacker: bear,
                    target: None,
                    player: None,
                }],
            })
            .unwrap();
        (tapped, untapped, pumped, hit)
    });
    let attackers =
        |step: &PlaytestStep| step.view.attack.as_ref().map_or(0, |a| a.attackers.len());
    assert_eq!(tapped.view.stage, Stage::Attack, "{:?}", tapped.happened);
    assert_eq!(attackers(&tapped), 1, "a tapped creature can't attack");
    assert_eq!(untapped.view.stage, Stage::Attack);
    assert_eq!(attackers(&untapped), 2);
    assert_eq!(pumped.view.stage, Stage::Attack);
    assert_eq!(hit.view.opponents[0].life, 37, "the counter's damage too");
}

/// Issue #1522: tapping the last creature that could attack ends the declaration — the empty one
/// is then the only one, and phase makes it (CR 508.1a) — and the game plays on to the reader's
/// second main phase, as after declaring no attack.
#[test]
fn tapping_the_last_attacker_by_hand_declares_no_attack() {
    let after = engine(|| {
        let mut game = kept();
        put_down(&mut game, "Grizzly Bears");
        game.act(A::EndTurn).unwrap();
        let bear = find(&game.view().you.battlefield, "Grizzly Bears")
            .unwrap()
            .id;
        assert_eq!(game.act(A::Pass).unwrap().view.stage, Stage::Attack);
        game.act(A::Tap {
            ids: vec![bear],
            tapped: true,
        })
        .unwrap()
    });
    assert_eq!(after.view.stage, Stage::Main, "{:?}", after.happened);
    assert_eq!(after.view.phase, PlaytestPhase::Main2);
    assert_eq!(after.view.opponents[0].life, 40);
}

/// Issue #1522: a question is answered first. phase does not re-read a question's answers after
/// a hand on the table, so an edit in the middle of one is refused and changes nothing.
#[test]
fn a_sandbox_edit_waits_for_the_question_to_be_answered() {
    let (asked, refused, after) = engine(|| {
        let mut game = kept();
        let forest = in_hand(&mut game, "Forest");
        game.act(A::Play { id: forest }).unwrap();
        for _ in 0..2 {
            put_down(&mut game, "Grizzly Bears");
        }
        let growth = in_hand(&mut game, "Giant Growth");
        let asked = game.act(A::Play { id: growth }).unwrap();
        let refused = game.act(A::Draw { count: 1 }).unwrap_err();
        (asked, refused, game.view())
    });
    assert_eq!(asked.view.stage, Stage::Prompt);
    assert!(refused.contains("Answer the question first"), "{refused}");
    assert_eq!(after, asked.view);
}

#[test]
fn the_top_of_the_library_is_shown_while_a_static_lets_the_reader_look_at_it_or_reveals_it() {
    // Issue #1722: "you may look at the top card of your library any time" (Vizier of the
    // Menagerie's wording) and "play with the top card of your library revealed" (Future
    // Sight's), each read by phase's parser as its static.
    let mut cards = deck();
    cards.push(card(
        "Lookout Sage",
        Some("{1}{G}"),
        "Creature — Elf Druid",
        "You may look at the top card of your library any time.",
        Some(("1", "1")),
        6,
    ));
    cards.push(card(
        "Open Almanac",
        Some("{2}{G}"),
        "Enchantment",
        "Play with the top card of your library revealed.",
        None,
        6,
    ));
    let (before, looked, gone, revealed) = engine(move || {
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).unwrap();
        in_hand(&mut game, "Lookout Sage");
        in_hand(&mut game, "Open Almanac");
        let before = game.view();
        let sage = put_down(&mut game, "Lookout Sage");
        let looked = game.view();
        game.act(A::Move {
            id: sage,
            to: Place::Graveyard,
        })
        .expect("the sage leaves");
        let gone = game.view();
        put_down(&mut game, "Open Almanac");
        (before, looked, gone, game.view())
    });
    assert_eq!(before.you.library_top, None, "no static, a face-down pile");
    let top = looked
        .you
        .library_top
        .as_ref()
        .expect("the sage shows the top");
    assert_eq!(
        top.id, looked.you.library_cards[0].id,
        "the top, the library's first"
    );
    assert_eq!(
        looked.opponents[0].library_top, None,
        "the reader's own library only"
    );
    assert_eq!(
        gone.you.library_top, None,
        "the sage gone, the pile face down again"
    );
    let top = revealed
        .you
        .library_top
        .as_ref()
        .expect("revealed, the top shows");
    assert_eq!(top.id, revealed.you.library_cards[0].id);
    assert_eq!(
        revealed.opponents[0].library_top, None,
        "the goldfish's own is not revealed"
    );
}

/// Issue #1747: the engine's presentation facts reach the view — the cards exiled with a
/// permanent (an Oblivion Ring's, in Banishing Light's words), the storm count (one spell cast this turn), and a player's
/// conditions ("Players can't gain life." on both seats).
#[test]
fn an_exiled_card_is_linked_to_its_ring_and_storm_and_conditions_are_shown() {
    let (ring, locked) = engine(|| {
        let mut cards = deck();
        cards.push(card(
            "Oblivion Ring",
            Some("{2}{W}"),
            "Enchantment",
            "When Oblivion Ring enters, exile another target nonland permanent until Oblivion Ring leaves the battlefield.",
            None,
            10,
        ));
        cards.push(card(
            "Lifeless Lock",
            Some("{2}{B}"),
            "Enchantment",
            "Players can't gain life.",
            None,
            10,
        ));
        let (mut game, _) = fish(&cards, 7);
        game.act(A::Keep { bottom: vec![] }).expect("keep seven");
        put_down(&mut game, "Grizzly Bears");
        let ring = in_hand(&mut game, "Oblivion Ring");
        let mut step = game.act(A::Play { id: ring }).expect("cast unpaid");
        for _ in 0..10 {
            if step.view.stack.is_empty() && step.view.stage == Stage::Main {
                break;
            }
            step = game
                .act(match step.view.stage {
                    Stage::Prompt => A::Auto,
                    _ => A::Pass,
                })
                .expect("resolve");
        }
        put_down(&mut game, "Lifeless Lock");
        (step.view, game.view())
    });
    let oring = find(&ring.you.battlefield, "Oblivion Ring").expect("the ring is down");
    let bear = find(&ring.you.exile, "Grizzly Bears").expect("the bear is exiled");
    assert!(find(&ring.you.battlefield, "Grizzly Bears").is_none());
    assert_eq!(
        ring.exiled_with,
        vec![super::view::PlaytestExiledWith {
            source: oring.id,
            cards: vec![bear.id],
        }]
    );
    assert_eq!(ring.storm, 1, "one spell cast this turn");
    assert!(ring.you.conditions.is_empty());
    assert!(
        ring.turn_order.is_empty(),
        "a game of two has no turn order"
    );
    for seat in [&locked.you, &locked.opponents[0]] {
        assert!(
            seat.conditions
                .iter()
                .any(|c| c.kind == super::view::PlaytestConditionKind::CantGainLife),
            "{:?}: {:?}",
            seat.player,
            seat.conditions
        );
    }
}

/// A deck with a source that sacrifices itself for mana (a fixed-color Lotus Petal) beside a
/// Forest, and a {2} creature the two pay for together.
fn petal_deck() -> Vec<CardFacts> {
    vec![
        card(
            "Forest",
            None,
            "Basic Land — Forest",
            "({T}: Add {G}.)",
            None,
            20,
        ),
        card(
            "Lotus Petal",
            Some("{0}"),
            "Artifact",
            "{T}, Sacrifice Lotus Petal: Add {G}.",
            None,
            20,
        ),
        card(
            "Iron Bear",
            Some("{2}"),
            "Artifact Creature — Bear",
            "",
            Some(("2", "2")),
            20,
        ),
    ]
}

/// The Forest and the Petal on the battlefield, the Bear in hand, the sandbox off: the Petal's
/// id and the Bear's.
fn petal_game() -> (Playtest, u64, u64) {
    let (mut game, _) = fish(&petal_deck(), 7);
    game.act(A::Keep { bottom: vec![] }).expect("keep seven");
    put_down(&mut game, "Forest");
    let petal = put_down(&mut game, "Lotus Petal");
    let bear = in_hand(&mut game, "Iron Bear");
    game.act(A::SetSandbox { on: false }).unwrap();
    (game, petal, bear)
}

fn option_of<'a>(view: &'a PlaytestView, kind: &str) -> &'a crate::playtest::view::PlaytestOption {
    view.prompt
        .as_ref()
        .and_then(|p| p.options.iter().find(|o| o.kind == kind))
        .unwrap_or_else(|| panic!("a {kind} answer in {:?}", view.prompt))
}

/// Issue #1743: the reader's casts are paid as phase's own board pays them
/// (`AutoExceptSacrificialMana`) — automatically, but a source that sacrifices itself is the
/// engine's question, never spent without asking. Its answer names the source, and a tap by hand
/// is refused there (it is not a payment window).
#[test]
fn a_sacrificial_source_is_spent_only_when_the_reader_says_so() {
    let (asked, refused, spent) = engine(|| {
        let (mut game, petal, bear) = petal_game();
        let asked = game.act(A::Play { id: bear }).unwrap().view;
        let refused = game.act(A::TapForMana { id: petal }).unwrap_err();
        let index = option_of(&asked, "ActivateManaSource").index;
        let spent = game.act(A::Choose { index }).unwrap().view;
        (asked, refused, spent)
    });
    assert_eq!(asked.stage, Stage::Prompt);
    let prompt = asked.prompt.as_ref().unwrap();
    assert_eq!(prompt.kind, "ManaSourceSelection");
    assert!(prompt.cancellable, "the cast can still be taken back");
    let source = option_of(&asked, "ActivateManaSource");
    assert_eq!(source.label.as_deref(), Some("Green"));
    assert_eq!(
        source
            .cards
            .iter()
            .map(|c| c.name.as_str())
            .collect::<Vec<_>>(),
        ["Lotus Petal"]
    );
    option_of(&asked, "BackToManaPayment");
    assert!(
        find(&asked.you.battlefield, "Lotus Petal").is_some(),
        "asking spends nothing"
    );
    assert_eq!(refused, "Lotus Petal can't make mana right now.");

    assert_ne!(spent.stage, Stage::Prompt);
    assert!(
        find(&spent.you.battlefield, "Lotus Petal").is_none(),
        "sacrificed"
    );
    assert!(
        find(&spent.you.hand, "Iron Bear").is_none(),
        "the Bear was cast"
    );
}

/// Issue #1743: declining the sacrificial source opens the payment window, where the reader taps
/// sources by hand, as phase's own board lets them. The window stays open after a tap — the mana
/// waits in the pool for the reader to pay — and a cancel takes the whole cast back, the tap with
/// it.
#[test]
fn a_source_is_tapped_by_hand_inside_a_payment_window_and_the_window_stays_open() {
    let (window, tapped, paid, cancelled) = engine(|| {
        let (mut game, petal, bear) = petal_game();
        let asked = game.act(A::Play { id: bear }).unwrap().view;
        let index = option_of(&asked, "BackToManaPayment").index;
        let window = game.act(A::Choose { index }).unwrap().view;
        let tapped = game.act(A::TapForMana { id: petal }).unwrap().view;
        let cancelled = game.act(A::Cancel).unwrap().view;
        // Again, and paid this time.
        let asked = game.act(A::Play { id: bear }).unwrap().view;
        let index = option_of(&asked, "BackToManaPayment").index;
        game.act(A::Choose { index }).unwrap();
        let after = game.act(A::TapForMana { id: petal }).unwrap().view;
        let index = option_of(&after, "PassPriority").index;
        let paid = game.act(A::Choose { index }).unwrap().view;
        (window, tapped, paid, cancelled)
    });
    assert_eq!(window.stage, Stage::Prompt);
    assert_eq!(window.prompt.as_ref().unwrap().kind, "ManaPayment");
    assert!(
        find(&window.you.battlefield, "Lotus Petal")
            .unwrap()
            .can_tap_for_mana,
        "the window lights the source up"
    );

    assert_eq!(tapped.stage, Stage::Prompt, "the window stays open");
    assert_eq!(tapped.prompt.as_ref().unwrap().kind, "ManaPayment");
    assert!(find(&tapped.you.battlefield, "Lotus Petal").is_none());

    assert_eq!(cancelled.stage, Stage::Main);
    assert!(
        find(&cancelled.you.hand, "Iron Bear").is_some(),
        "the cast is taken back"
    );
    let petal = find(&cancelled.you.battlefield, "Lotus Petal").expect("the Petal is back");
    assert!(petal.can_tap_for_mana);
    assert!(!find(&cancelled.you.battlefield, "Forest").unwrap().tapped);

    assert_ne!(paid.stage, Stage::Prompt);
    assert!(
        find(&paid.you.hand, "Iron Bear").is_none(),
        "the Bear was cast"
    );
    assert!(find(&paid.you.battlefield, "Lotus Petal").is_none());
}
