//! Decks: the gallery, the deck itself, and what sits in each of its categories.
//!
//! Shaped like [`crate::collection`]: pure functions over a `Connection`, testable without a
//! Tauri app, wrapped in `async` commands that run on the blocking pool. Writes take
//! `AppState.db` through [`crate::db::lock_for`] and answer [`crate::db::BUSY`]
//! rather than waiting; the one read goes through `db_read` like every other read.
//!
//! Four rules run through the whole module and are worth stating once:
//!
//! * **A card is addressed by its category, never by a fixed word.** Schema v8 replaced
//!   `deck_cards.zone` with `category_id` — a row in [`crate::deck_meta`]'s `deck_categories`
//!   that the user names, orders, deactivates and deletes. What used to be a five-word enum
//!   is now data, and the only thing the rules still read off it is its `kind`.
//! * **An inactive category counts toward nothing** — not [`DeckRow::card_count`], not the
//!   validation engine's size or copy limits, and [`attribute_owned`] hands it no copy the deck
//!   holds. That is the whole of what the `maybe` zone used to mean, generalised: the
//!   Maybeboard is simply the one category seeded `is_active = 0`, and a category of the
//!   user's own that they switch off behaves identically. Nothing in this file asks whether a
//!   category *is* the Maybeboard.
//! * **A card write denormalizes the printing *and the name*.** `deck_cards.card_id` is a
//!   soft reference — `cards` is dropped and rebuilt on every sync — so the row records
//!   what it was made from at the only moment that is knowable. The name is here for the
//!   wishlist's reason: a deck list that cannot say what an orphaned row *is* is not a list.
//! * **Zero is a removal.** `deck_cards.quantity` carries `CHECK (quantity > 0)`, unlike the
//!   collection's, because a category slot at zero holds nothing worth keeping — no condition,
//!   no purchase price, no acquisition story, just an intention the user withdrew.
//!
//! Every card command takes a `variant` ([`crate::schema::DECK_VARIANTS`]) as well, because
//! v8 widened the grain: `live` is what is sleeved up, `theory` is what the deck is being
//! built toward, and an edit tried out in one must never fold into the other's row.
//!
//! And every write here leaves a line in [`crate::deck_audit`], **inside its own transaction**
//! — so a change that rolls back takes its history with it. The two exceptions say why on
//! their own docs: [`delete_deck`] (the row would CASCADE away with the deck it describes) and
//! [`missing_to_wishlist`] (it changes the wishlist, not the deck).

use crate::collection::{valid_quantity, EntryChange, ItemError, ZERO_ADD};
use crate::deck_meta::{DeckCategoryRow, DeckLabelRow};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{BTreeMap, HashMap, HashSet};

/// The variant this module means when it says "the deck": what is actually sleeved up.
///
/// [`DeckRow::card_count`], [`get_deck`] and [`missing_to_wishlist`] all read it. A theory list
/// is a plan — it is counted on no tile and it puts nothing on a shopping list, because a plan is
/// not a deck the user has.
///
/// **[`attribute_owned`] left that list on 2026-09-09** and is worth naming as a departure rather
/// than a deletion ([#435](https://github.com/Msgaihede/mtg-grimoire/issues/435)). It read this
/// constant to zero every theory row; the question it was answering — *which copies may this row
/// count* — is now answered one level up, by [`get_deck`] choosing between
/// [`owned_by_printing`] and [`available_by_printing`]. A plan is still handed none of the
/// **cardboard** the deck holds, in the sense that nothing is filed into it and nothing can be
/// moved out of it; what it may now do is count what the reader could put behind it.
/// `DECK_VARIANTS[0]` by index rather than by spelling, so the two cannot drift.
const LIVE: &str = crate::schema::DECK_VARIANTS[0];

/// The other one: the list the deck is being built toward.
///
/// This module reads it in exactly one place — [`update_deck`]'s undo step, which has to record
/// **both** lists because switching the theory list on moves one into the other. `DeckPatch`'s
/// other fields never mention a variant, which is why this constant arrived so much later than
/// [`LIVE`]. `DECK_VARIANTS[1]` by index, for [`LIVE`]'s reason.
pub const THEORY: &str = crate::schema::DECK_VARIANTS[1];

/// What a deck is in when nobody says otherwise — `decks.format_key`'s own DDL default, so
/// an omitted `formatKey` means here exactly what it means in SQL.
pub const DEFAULT_FORMAT: &str = "casual";

/// What platform a deck is for when nobody says otherwise — `decks.game_key`'s own DDL default
/// (schema v18), so an omitted `gameKey` means here exactly what it means in SQL.
///
/// `DECK_GAMES[0]` **by index and not by spelling**, [`LIVE`]'s discipline: [`valid_game`]'s
/// refusal quotes that array, so a literal `"any"` here that drifted from it would leave the
/// column's own default unreachable through the command while everything still compiled.
///
/// **What the word *does* is TypeScript's**, exactly as [`AUTO_CATEGORY`]'s is. Rust stores
/// which platform the reader named and answers which platforms each format is playable on
/// (`format_specs.games`); narrowing one list by the other is a conclusion and lives in
/// `packages/ui/features/decks/useFormatSpecs.ts`.
pub const DEFAULT_GAME: &str = crate::schema::DECK_GAMES[0];

/// The `app_meta` key holding the format the last created deck was made in — what the New deck
/// dialog opens on, so a reader who builds Pioneer decks stops re-picking Pioneer.
///
/// `app_meta` is the *application's* key/value table (schema v6), deliberately not `sync_meta`
/// — a row in that one the sync did not write makes every later timing claim a fiction. **No
/// migration**: this is a key in a table that has existed since v6, and a preference that
/// needed a schema step would be a preference that could fail a launch. Nothing here is
/// dropped by `schema::swap_staging` either, so the row survives every refresh of the corpus.
///
/// The third key of its kind, after [`crate::marketplace::K_MARKETPLACE`] and
/// [`crate::card::K_PRINTING_GROUP_BY`] — and the one that is *not* written by a setter. It is
/// a side effect of [`create_deck`], because the preference being remembered is "what the
/// reader last did", not "what the reader chose in a settings panel".
///
/// **This module had a fourth, `deck_search_open`, and it left on 2026-09-07.** Whether the
/// editor's card search column is open is no longer a fact about decks: the collection and the
/// wishlist grew the same column, and one boolean row became [`crate::searchopen`]'s keyed map.
/// The old row is still on disk and still answers for the deck section, through that module's
/// read-side bridge rather than through anything here.
pub const K_LAST_DECK_FORMAT: &str = "last_deck_format";

/// What [`add_card`] says when it is handed neither a category id nor a name to find or make
/// one by. The two are alternatives, not a pair — an explicit id is a drop onto a named
/// column, a name is the add path's "file it where this card belongs" (TypeScript's
/// `autoCategoryFor` computes the word) — but a card has to land *somewhere*, and
/// `deck_cards.category_id` is `NOT NULL`.
pub const NO_CATEGORY: &str = "A card needs a category to go in.";

/// What [`add_card_to_other_list`] says about a deck with no plan (issue #592). A regular deck
/// and a virtual one keep one list each, so "the other list" names nothing — and the card menu
/// only offers the press on a deck that keeps both, which makes this a stale editor's sentence.
pub const NO_OTHER_LIST: &str = "This deck keeps one list, so there is no other list to add to.";

/// What [`add_card_to_other_list`] says when the pile it names as the card's current one is
/// already in the list the card is going to. The press copies a card **across** the lists, and a
/// pile of the target list would have [`crate::deck_meta::counterpart_in`] find that pile itself
/// — an ordinary add, dressed as the other one.
pub const SAME_LIST: &str = "That category is already in the list the card is going to.";

/// What an adjustment says when the deck it names is not there.
pub const GONE: &str = "That deck is not there any more.";

/// What [`update_deck`] says to a patch that would switch an unsaved draft deck
/// ([`DeckRow::draft`]) to theory-and-actual or to regular: it stays virtual — no cardboard, no
/// group — until **Save deck** makes it a deck like any other.
pub const DRAFT_STAYS_VIRTUAL: &str = "A draft deck stays virtual until it is saved.";

/// A virtual deck tracks no cardboard, so no collection or wishlist write may name one.
///
/// **[`crate::collection_alloc::THEORY_HOLDS_NOTHING`]'s sibling, one boundary out**, and the two
/// are worth reading together because they refuse for the same shape of reason and about
/// different things. A theory *list* is a plan, so the copies it names do not exist yet; a
/// virtual *deck* is a list of cards the reader is not tracking cardboard for at all, so there is
/// nothing anywhere in the collection for a comparison to be against. Both refusals exist
/// because the alternative is a press that reports success and moves nothing, which reads to the
/// reader as a card that vanished.
///
/// **In words rather than by a `CHECK` or by answering zero.** Answering zero was the tempting
/// one: `owned_by_printing` already answers 0 for a deck with no group, so a "0 owned, all
/// missing" readout is what a virtual deck would *silently* produce — and that is precisely the
/// wrong answer, because it says the reader is short of a hundred cards they never meant to buy.
/// The refusal is what turns that into a sentence.
///
/// **Named on the crate rather than per call site**, because five modules say it —
/// `deck_missing`, `deck_pull`, `deck_quick_add`, `collection_alloc` and `deck_theory`, plus
/// [`missing_to_wishlist`] here — and a sentence spelled six times is a sentence that will be
/// spelled six ways.
pub(crate) const VIRTUAL_HOLDS_NOTHING: &str =
    "A virtual deck keeps no cardboard, so it has nothing to compare with your collection.";

/// `decks.default_category_id` when the deck files an unnamed add by **what the card does**
/// rather than into a pile the reader chose — schema v16's default, and the value every deck is
/// born with.
///
/// `0`, and it can never collide with a real pile because `deck_categories.id` is an
/// `INTEGER PRIMARY KEY`: SQLite's rowids start at 1. The frontend spells the same number
/// `AUTO_CATEGORY` (`packages/ui/features/decks/autoCategory.ts`), and the two are one vocabulary on
/// purpose — a sentinel that meant "unset" on one side of the IPC and "auto" on the other is
/// exactly how the editor once filed every quick add into a fresh deck's Commander pile.
///
/// **What Auto *does* is TypeScript's and stays there.** Rust holds the number; the rule that
/// turns a card into a pile name reads Oracle tags and is a conclusion.
pub const AUTO_CATEGORY: i64 = 0;

/// `decks.bracket` when the deck has **not** been told which Commander bracket it is and the
/// app's estimate stands — schema v26's default, and the value every deck is born with.
///
/// `0`, and the rest of the column is `1`–`5`, the five brackets the Commander Format Panel
/// publishes. A sentinel in a `NOT NULL` column rather than a nullable one, which is
/// [`AUTO_CATEGORY`]'s arrangement and [`AUTO_CATEGORY`]'s argument: [`DeckPatch`]'s convention
/// is that an absent field means "leave it", written as `coalesce(?n, column)` — so a NULL
/// column could not express "put it back to Auto" without a command of its own, which is the
/// price `decks.folder_id` pays through [`set_folder`]. The frontend spells the same number
/// `AUTO_BRACKET`, beside `AUTO_CATEGORY`, and the two are one vocabulary on purpose.
///
/// **What Auto *does* is TypeScript's and stays there**, [`AUTO_CATEGORY`]'s rule exactly. Rust
/// holds the number and the four facts the estimate reads (Game Changers, mass land denial,
/// extra turns, the combo tables); the rule that turns them into a bracket floor is a
/// conclusion and lives in `packages/ui/features/decks/validation/bracket.ts`.
///
/// **`0` is not "bracket 0".** This sentinel says the reader has not answered; the estimate is
/// another number and never this one.
pub const AUTO_BRACKET: i64 = 0;

/// The highest bracket the Commander Format Panel publishes, and the top of what
/// [`valid_bracket`] accepts.
const MAX_BRACKET: i64 = 5;

/// What [`update_deck`] says when it is handed a number that is not a bracket.
///
/// A sentence rather than a `CHECK constraint failed`, which is the discipline every refusal in
/// this file follows: the column carries no CHECK — **not because `ALTER TABLE … ADD COLUMN`
/// cannot add one**, which is false and which v19's `deck_cards.finish` disproves — but because
/// a command parameter reaches it, and a refusal in Rust can name the legal answers where a
/// constraint failure names only the constraint. [`valid_game`]'s arrangement one column along.
///
/// The whole vocabulary is in the sentence rather than the offending number, because the reader
/// arrives here through a picker that offers six choices: what they need is the list, not their
/// own input read back.
pub const BAD_BRACKET: &str =
    "A deck's bracket is 1 to 5, or 0 for Auto — where the app estimates it from the cards.";

/// A bracket [`decks.bracket`](DeckRow::bracket) may hold: [`AUTO_BRACKET`] or `1`–`5`.
///
/// **Rust's fence in place of a CHECK the DDL deliberately does not carry** — see
/// [`BAD_BRACKET`] for why that is a choice rather than a limitation. [`valid_game`]'s shape,
/// with one difference: a blank is not a case here, because this arrives as a number and
/// `DeckPatch`'s absent-means-leave-it is what an unsaid bracket already looks like.
fn valid_bracket(bracket: i64) -> Result<i64, String> {
    (AUTO_BRACKET..=MAX_BRACKET)
        .contains(&bracket)
        .then_some(bracket)
        .ok_or_else(|| BAD_BRACKET.to_owned())
}

/// How a deck may treat its tokens — `decks.token_mode`, user schema v52 — in the order the
/// Tokens & Emblems control draws them: **Managed** (the app keeps the pile, and every stepper
/// writes entries), **Collection** (the pile is held in custody from the collection's Tokens
/// folder — the token-stacks spec's PR 3) and **Hidden** (no pile in any of the four views).
///
/// **All three are accepted although PR 2 draws two buttons.** The column's `CHECK` carries all
/// three from v52 so that PR 3 adds a behaviour and no rung; a fence here narrower than the
/// column would be a second place that PR has to remember, and a `collection` arriving over sync
/// from a newer device is a word this build has to read, not refuse.
pub const TOKEN_MODES: [&str; 3] = ["managed", "collection", "hidden"];

/// What [`update_deck`] says when a patch names a mode outside [`TOKEN_MODES`].
///
/// A sentence rather than the `CHECK constraint failed` the column would otherwise answer with,
/// [`BAD_BRACKET`]'s discipline: the constraint names itself, and this names the three answers.
pub const BAD_TOKEN_MODE: &str = "A deck's tokens are Managed, Collection or Hidden.";

/// A mode [`decks.token_mode`](DeckRow::token_mode) may hold, refused in words otherwise.
///
/// **Checked in Rust although the column has a `CHECK` of its own**, which is the one place this
/// differs from [`valid_bracket`]: the constraint is there because the column syncs and a peer's
/// op must meet the same fence, and this is there because a caller deserves a sentence. Checked
/// *before* the transaction opens, like every fence in [`update_deck`], so a refusal takes no
/// write lock.
fn valid_token_mode(mode: &str) -> Result<&'static str, String> {
    TOKEN_MODES
        .iter()
        .copied()
        .find(|m| *m == mode)
        .ok_or_else(|| BAD_TOKEN_MODE.to_owned())
}

/// `decks.cover_kind` when the deck shows a card's art crop — the DDL's own default, and what
/// [`update_deck`] puts back the moment a `coverCardId` arrives.
const COVER_CARD_ART: &str = "card_art";

/// `decks.cover_kind`'s **retired** word, and the reason it is still spelled here.
///
/// It meant "the deck shows the file the reader picked, at `<data dir>/covers/<id>.webp`".
/// Custom covers went on 2026-08-31 — a cover is [`DeckRow::cover_card_id`]'s art crop and
/// nothing else — so **nothing in this crate writes it any more**. Three things keep it a
/// constant rather than a deleted line:
///
/// * The column's `CHECK (cover_kind IN ('card_art','custom'))` still allows it, because the
///   column is retired in two phases and the DDL is phase two.
/// * `cover_kind` is a **synced** field (`sync_engine::capture`'s `decks` `Spec`), so a device
///   that has not taken this rung yet can still push a `custom` row onto this one. The read
///   side has to mean something when that lands, which is what [`cover_value`] is for.
/// * [`update_deck`] writes [`COVER_CARD_ART`] over it the moment a card is picked, which is
///   what repairs such a row locally.
const COVER_CUSTOM: &str = "custom";

/// What [`swap_printing`] says when it is asked to change a printing to itself. The pane
/// hides the action on the row the deck already uses, so reaching this is a double-click or
/// a list that went stale — either way there is nothing to write.
pub const SAME_PRINTING: &str = "That is already this printing.";

/// What [`swap_printing`] says when the printing it was pointed at is not in `cards`.
///
/// Deliberately **not** [`printing_of`]'s sentence: the printing was clicked out of a live
/// printings list a moment ago, so "no card with that id" is not news to the user — the news
/// is that `cards` was dropped and rebuilt underneath the open pane, which is the one thing
/// that can make a printing they are looking at stop existing (see CLAUDE.md's swap rule).
const PRINTING_GONE: &str = "That printing is not in the card database any more — a sync \
     replaced it while the card was open. Reopen the card for the printings it has now.";

/// What [`set_card_finish`] says when it is asked to change a finish to itself. The menu greys
/// the finish the row already is, so reaching this is a double-press or a menu that went stale
/// — either way there is nothing to write. [`SAME_PRINTING`]'s shape, for its reason.
pub const SAME_FINISH: &str = "That is already this finish.";

/// What [`set_card_finish`] says when the printing is not sold in the finish it was pointed at.
///
/// Read off `cards.finishes`, so it is also what a printing that has **left** the corpus
/// answers: the list of finishes went with the card, and "this printing is not sold in foil" is
/// the honest thing to say about a printing the database no longer has. Deliberately not
/// [`PRINTING_GONE`], which is about a printing the reader can see on screen and is a different
/// piece of news.
pub const FINISH_NOT_SOLD: &str = "That printing is not sold in that finish.";

/// The one place `'nonfoil'` becomes `None`.
///
/// **`None` is the regular copy and `'nonfoil'` is never stored.** Two spellings of one thing
/// would be two rows on [`crate::schema::DECK_CARD_GRAIN`] that draw identically on screen and
/// sum apart — the worst shape a bug in this table can have. `deck_cards.finish`'s CHECK is the
/// fence; this is the enforcement, and it is one function rather than a rule each command
/// remembers.
///
/// **An unrecognised word is refused rather than dropped.** A caller sending one has a bug, and
/// quietly filing its card as the regular copy would hide it. That is the opposite of the rule
/// TypeScript's `finishLabel` follows when *displaying* a stored value — where printing what the
/// reader's own data says is the honest answer — and the difference is that this is an input
/// fence rather than a render.
pub fn normalise_finish(raw: Option<&str>) -> Result<Option<String>, String> {
    match raw {
        None | Some("nonfoil") => Ok(None),
        Some(f) if crate::schema::FINISHES.contains(&f) => Ok(Some(f.to_owned())),
        Some(other) => Err(format!("`{other}` is not a finish this app knows.")),
    }
}

/// `schema::FINISHES[0]` — the word [`normalise_finish`] maps *away* on a deck row and the one
/// `collection_entries.finish` stores for the regular copy. Indexed rather than spelled.
const NONFOIL: &str = crate::schema::FINISHES[0];

/// The finish a printing leaves no choice about, or `None` — `packages/ui/lib/finish.ts`'s `soleFinish`,
/// line for line, over the JSON text `cards.finishes` holds.
///
/// **It has to answer exactly what that function answers**, because the two are the two halves
/// of one key: [`crate::deck_theory::theory_slots`] spells the plan's side here and
/// `theoryMatch.ts` spells the live row's side there, and a printing the two disagreed about would
/// miss every lookup. So an unknown word is dropped *before* counting (`parseFinishes`' rule), a
/// printing sold in two finishes answers `None` even when neither is `nonfoil`, and `nonfoil`
/// itself answers `None` — the regular copy is what an unsaid row already is. `deck_tokens`'
/// `default_finish` is a different question and is not this: it picks a finish to *file*, so it
/// answers `foil` for a printing sold in foil and etched, where this says the printing has not
/// decided.
///
/// **Here rather than in `deck_theory`, where issue #563 wrote it**, because it stopped being one
/// module's: owned/missing asks it too ([`entry_finish`]), and a rule written down twice is a
/// rule one copy will not have.
pub(crate) fn sole_finish(finishes: Option<&str>) -> Option<&'static str> {
    let listed: Vec<serde_json::Value> = serde_json::from_str(finishes?).ok()?;
    let known: Vec<&'static str> = listed
        .iter()
        .filter_map(serde_json::Value::as_str)
        .filter_map(|word| crate::schema::FINISHES.into_iter().find(|f| *f == word))
        .collect();
    match known.as_slice() {
        [only] if *only != NONFOIL => Some(only),
        _ => None,
    }
}

/// The finish a deck row **plays** — its own where it names one, and the printing's
/// [`sole_finish`] where it does not. `packages/ui/lib/finish.ts`'s `playedFinish`, in this table's
/// spelling (`None` is the regular copy).
///
/// **Why every comparison reads this rather than the raw column**
/// ([issue #563](https://github.com/Msgaihede/mtg-grimoire/issues/563)). `deck_cards.finish` is
/// NULL where a write named no finish, and most writes name none: the search's Add, the quick
/// add, every drag and a decklist line without a `*F*`. An add out of the binder names the copy's
/// own. For a printing sold in both finishes that NULL is the regular copy and the two spellings
/// are rightly two objects — but for one sold **only** in foil it can be nothing but the foil, and
/// the deck's own views already draw it with the foil mark. Read raw, one Surge Foil Palantír was
/// two cards to the theory comparison and a card nobody sells to owned/missing. [`normalise_finish`]
/// names this shape — two spellings that draw identically and sum apart — as the worst a bug in
/// that table can have; this is the one it could not see, because telling them apart needs the
/// printing.
///
/// Read rather than written: the rows keep what their writers stored, so a database already
/// holding both spellings, and a sync peer on an older build writing either, compare correctly
/// with no rung.
pub(crate) fn played_finish(stored: Option<String>, finishes: Option<&str>) -> Option<String> {
    stored.or_else(|| sole_finish(finishes).map(str::to_owned))
}

/// The finish a row plays, in `collection_entries`' spelling — for a row of **either** table.
///
/// **A collection row's `nonfoil` is read exactly as a deck row's NULL is**, and that symmetry is
/// the whole of this function. Each is its table's spelling of the regular copy, and a printing
/// sold only in foil has no regular copy: an unsaid deck row of one is the foil
/// ([`played_finish`]), and so is a binder row that says `nonfoil`, because nothing else exists
/// for it to be. The quick add, *Add missing to collection*, a collection import that named no
/// finish and the scanner's default finish all wrote that word for such a card, and every one of
/// those rows answered an unsaid deck row while both sides translated to `nonfoil` — so reading
/// only the deck side through the printing would have stopped them counting, and
/// [`release_unclaimed_copies`] would have filed them into `Recently removed` as unclaimed.
///
/// **Every owned/missing comparison keys both sides on this** (2026-09-27, the follow-up to issue
/// #563): the two pools, [`attribute_owned`], [`live_shortfall`]'s fold, both releases, the pull's
/// candidates, the spare count, the home page's completion and the three presses that create or
/// move a copy for a deck row. A printing sold in two finishes is untouched — [`sole_finish`]
/// answers only where there is no choice — and so is an orphan, whose finishes went with the card.
///
/// `stored` is whatever the table holds: `None` or a word on a deck row, a word on a collection
/// row. An unknown word is passed through rather than refused; [`normalise_finish`] is the input
/// fence and this is a read.
pub(crate) fn entry_finish(stored: Option<&str>, finishes: Option<&str>) -> String {
    let said = stored.filter(|word| *word != NONFOIL).map(str::to_owned);
    played_finish(said, finishes).unwrap_or_else(|| NONFOIL.to_owned())
}

/// Every word `collection_entries.finish` may hold for a copy whose [`entry_finish`] is `played` —
/// the other direction, for the statements that select rows by finish.
///
/// Two words where the printing's [`sole_finish`] is `played` — the finish itself, and the
/// `nonfoil` a writer may have stored for it — and the one word twice everywhere else, so a
/// caller can always bind `finish IN (?, ?)` and never builds a statement per shape.
pub(crate) fn entry_spellings<'a>(played: &'a str, finishes: Option<&str>) -> [&'a str; 2] {
    if sole_finish(finishes) == Some(played) {
        [played, NONFOIL]
    } else {
        [played, played]
    }
}

/// [`entry_finish`] for a finish a caller **handed in** — refused by [`normalise_finish`] if it is
/// not a word this app knows, then read against the printing it names.
///
/// What a press that records or matches copies for a deck row runs on the finish it was sent:
/// the quick add, its wish read, and *Add missing to collection*'s picks. Every one of them is sent
/// the deck card's own finish, NULL wherever the add named none, and on a printing sold only in
/// foil that NULL is the foil — so the copies are recorded as `foil` and the wishes matched as
/// `foil`, where each press translated it to a `nonfoil` nobody sells (2026-09-27). One spelling for
/// the three, so a fourth press cannot validate and forget to read the printing.
pub(crate) fn entry_finish_for(
    conn: &Connection,
    card_id: &str,
    finish: Option<&str>,
) -> Result<String, String> {
    let said = normalise_finish(finish)?;
    let finishes = printing_finishes(conn, card_id)?;
    Ok(entry_finish(said.as_deref(), finishes.as_deref()))
}

/// `cards.finishes` for one printing — `None` for an orphan, whose list went with the card, and
/// for a row that never had one. What [`entry_finish`] needs where a caller holds only a
/// `card_id`.
pub(crate) fn printing_finishes(
    conn: &Connection,
    card_id: &str,
) -> Result<Option<String>, String> {
    // Cached: a batch's removals (`crate::deck_apply`) ask it once per card.
    conn.prepare_cached("SELECT finishes FROM cards WHERE id = ?1")
        .and_then(|mut stmt| {
            stmt.query_row(params![card_id], |r| r.get::<_, Option<String>>(0))
                .optional()
        })
        .map(Option::flatten)
        .map_err(|e| e.to_string())
}

/// One new deck, as the "New deck" dialog sends it — **a whole configured deck, in one INSERT**.
///
/// Every deck-level field the settings dialog can edit is here, because the alternative is
/// create-then-patch-then-file: three transactions, a deck that exists in a state the user did
/// not ask for between each pair of them, and a half-configured row to unwind by hand when the
/// second one fails. That is the trap [`crate::import::commit_import`] exists to avoid on
/// the card side, and it is why this struct is wide rather than the three fields it was.
///
/// Two things it deliberately cannot say:
///
/// * **`cover_kind`.** It keeps its DDL default, [`COVER_CARD_ART`], whatever
///   [`Self::cover_card_id`] holds — and since custom covers went on 2026-08-31 that is the
///   only word anything writes, so there is nothing for this struct to say. It is still absent
///   rather than present-and-fixed, because a create that named the column would be a create
///   that could be asked for the other word.
/// * **Anything about cards.** A deck is born empty and with its four predefined categories;
///   [`add_card`] and [`crate::import::commit_import`] are what fill it.
///
/// A create leaves **one** history row however many of these fields it carries — see
/// [`create_deck`].
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DeckInput {
    pub name: String,
    pub format_key: String,
    /// Which platform the deck is for, or [`DEFAULT_GAME`] for none in particular.
    ///
    /// Absent is blank is `any`, resolved by [`valid_game`] — so a caller written before this
    /// field existed makes exactly the deck it used to. A `String` rather than an `Option`
    /// for [`Self::format_key`]'s reason: the column is `NOT NULL` with a default, and the
    /// empty string is already the way this struct says "you decide".
    ///
    /// **The deck's format is not checked against it, here or anywhere.** A Modern deck may
    /// say Arena. The pair is the reader's, the game narrows a *picker* rather than a deck,
    /// and a create that refused the combination would be refusing a deck over a filter.
    pub game_key: String,
    /// The one-line blurb the gallery tile shows.
    ///
    /// **The deck's only prose at create time, since user schema v43.** `notes` sat beside it
    /// here until then and was the other half of a pair this doc comment spent three fields
    /// contrasting — a caption and a notebook. The notebook is `deck_notes` now: many rows,
    /// each able to name any number of cards, none of them reachable from a create. A deck is
    /// born with no notes for the reason it is born with no cards.
    pub description: Option<String>,
    /// The card whose art crop the tile draws.
    ///
    /// A **soft** reference, like every card id in a user table, so nothing is checked here:
    /// `cards` is dropped and rebuilt on every sync, and a cover pointing at a printing that
    /// went away is a tile that falls back to a placeholder, not a deck that failed to be made.
    pub cover_card_id: Option<String>,
    /// Which folder to file the deck in, or `None` for the **root of the tree**.
    ///
    /// **This is the one field whose `None` does not mean what [`DeckPatch::folder_id`]'s
    /// means, and a reader who knows that rule will assume it applies here.** It does not. A
    /// patch writes `coalesce(?n, folder_id)`, which reads a bound NULL as "leave it" — which
    /// is why no patch can un-file a deck and why [`set_folder`] exists. This is an INSERT:
    /// there is no previous value for a null to leave alone, so an omitted folder is a deck at
    /// the top level, which is exactly what a reader who picked no folder meant.
    ///
    /// Fenced by the **real foreign key** rather than in words, unlike [`set_folder`]'s check:
    /// `decks.folder_id REFERENCES deck_folders(id)` is enforced (both are user tables, so the
    /// constraint is one the sync can never trip over), and a folder id that the dialog did not
    /// take out of the live folder list is a caller's bug rather than something a user typed.
    pub folder_id: Option<i64>,
    /// Whether the deck keeps a theory list beside its live one, from the moment it exists.
    ///
    /// **Sets the column and moves nothing**, which is the half that differs from
    /// [`DeckPatch::theory_enabled`]: that one runs
    /// [`crate::deck_theory::move_live_into_theory`] as it flips off → on, making the deck the
    /// reader already has into the plan and leaving the live list empty. A deck one statement
    /// old has no live list to move, so the two routes differ in what they *do* and agree
    /// exactly on what a new deck ends up with. `deck_theory`'s half is untouched and still runs
    /// on the patch route.
    ///
    /// Absent is `false` — resolved in Rust rather than by a `coalesce`; see [`create_deck`].
    pub theory_enabled: Option<bool>,
    /// Whether this is a **Virtual** deck — one the reader tracks without owning cardboard for
    /// it: an MTGO or Arena list, a proxy pile, a deck read about somewhere. Schema v40.
    ///
    /// **The kind is two booleans and never an enum**, and this field is the second of them:
    /// `theory_enabled`/`virtual_only` reads `0/0` regular, `1/0` theory-and-actual, `0/1`
    /// virtual. `1/1` has no meaning, which is why [`update_deck`] clears one when a patch sets
    /// the other — but a *create* has nothing to clear, so this field and
    /// [`Self::theory_enabled`] are independent here in exactly the way they are not there.
    /// A caller that sends both `true` gets the deck it asked for and no refusal; the pair is
    /// made honest on the first edit, and the dialogs on the other side of the wire send one.
    ///
    /// **A virtual deck is born with no group**, which is the one thing this field changes about
    /// [`create_deck`] beyond the column: `create_deck_group` is not called, because a
    /// `collection_folders` row standing for a deck that owns no cardboard is a drawer nothing
    /// can ever file into. See that function for what the absence buys every owned readout.
    ///
    /// Absent is `false` — resolved in Rust rather than by a `coalesce`, [`Self::theory_enabled`]'s
    /// arrangement and for its reason.
    pub virtual_only: Option<bool>,
}

/// An edit to one deck. Every field is optional: absent means "leave it".
///
/// **Absent is the only way to say "leave it", so `null` cannot say "clear it".** Every column
/// below is written with `coalesce(?n, column)`, which reads a bound NULL as "unchanged" — so
/// there is no patch that files a deck back at the root of the folder tree, and none that
/// clears a cover or a description either. That is the shape this struct has had since v5 and
/// [`DeckPatch::folder_id`] joins it rather than inventing a second convention; un-filing a
/// deck wants a double-`Option` (absent versus null) across the whole struct, which is a
/// change to make once and deliberately, not as a side effect of adding a column.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DeckPatch {
    pub name: Option<String>,
    pub format_key: Option<String>,
    /// Which platform the deck is for — one of [`crate::schema::DECK_GAMES`], `any` included.
    ///
    /// **`any` is a value like every other and is why this column is not nullable**, which is
    /// [`Self::default_category_id`]'s argument exactly: absent still means "leave it", and a
    /// NULL would have been a second spelling of a word the reader can pick, unreachable
    /// through the `coalesce(?n, column)` every field here is written with.
    ///
    /// **Independent of [`Self::format_key`], in both directions.** Setting the game does not
    /// change the format and setting the format does not change the game; all the game does is
    /// narrow which formats a picker offers, which is a display decision and TypeScript's.
    pub game_key: Option<String>,
    pub description: Option<String>,
    pub cover_card_id: Option<String>,
    pub archived: Option<bool>,
    /// Which folder the deck is filed in. `decks.folder_id` is `ON DELETE SET NULL`, so a
    /// folder the user deletes surfaces its decks at the root rather than taking them with it.
    ///
    /// **Un-filing is [`set_folder`]'s job, not this field's**, and no patch field could do it:
    /// by the rule above, a `null` here means "leave it". A reader looking for the way to put a
    /// deck back at the root of the tree wants that command.
    pub folder_id: Option<i64>,
    /// Whether this deck keeps a theory list beside its live one.
    ///
    /// **Switching it on MOVES the live list into theory when there is nothing in it**, in this
    /// same transaction: the deck the reader has built is the plan, and what is sleeved up
    /// starts empty and fills as they acquire cards. Switching it off **keeps every row**: it
    /// hides a switch, it does not delete a list. Both halves live in [`crate::deck_theory`].
    pub theory_enabled: Option<bool>,
    /// Whether this deck files its variable-cost cards under a heading of their own.
    ///
    /// **Storage only, on this side.** Rust records the switch; what an X group *is* — which
    /// cards fall into it, what it is called, where it sorts against the type piles — is
    /// grouping logic and lives in TypeScript with the rest of it, for the boundary the crate
    /// root states. A card carrying an `{X}` is a fact (`cards.mana_cost`, and
    /// [`crate::filters::VARIABLE_COST_LIKE`] is how every SQL reader asks for it); which pile
    /// it belongs in is a conclusion.
    ///
    /// Per deck rather than per user, like [`Self::theory_enabled`]: it is a statement about how
    /// *this* list is read, so two decks may disagree and a duplicate must not.
    pub separate_x_group: Option<bool>,
    /// Whether the editor's **Tokens & emblems** area is expanded — schema v37.
    ///
    /// **Storage only, on this side**, [`Self::separate_x_group`]'s rule: which tokens a deck
    /// needs is [`crate::deck_tokens`]' answer and what to draw of them is TypeScript's; this is
    /// one bit about whether the reader has the area open.
    ///
    /// **It rides this patch rather than [`DeckViewState`], even though the column sits beside
    /// `last_variant`, `last_group_by` and `last_sort_by`.** The two commands differ in what a
    /// write *costs*: [`update_deck`] moves `updated_at`, and [`set_view_state`] deliberately
    /// does neither that nor a history row. A disclosure a reader opens once and leaves open is a
    /// handful of writes over a deck's life, where the tab, the grouping and the sort move on
    /// every press — which is exactly why those three are on the cheap command and this is not.
    ///
    /// **No arm in [`record_deck_edit`]**, which is the one place this is *not* like
    /// `separate_x_group`. `auditText.ts` words a history row from its field name, and its
    /// `default` arm answers an unrecognised field with *Changed the deck* — true of every deck
    /// edit and therefore never wrong and never useful. A drawer line saying that, because
    /// somebody opened a disclosure, is noise in a record read months later.
    pub tokens_open: Option<bool>,
    /// Whether the editor's **Deck stats** band is expanded — schema v42.
    ///
    /// [`Self::tokens_open`]'s twin and every one of its rules: storage only on this side, on
    /// this patch rather than on [`DeckViewState`] because a disclosure a reader opens once is
    /// worth an `updated_at` where a tab, a grouping and a sort are not, and **no arm in
    /// [`record_deck_edit`]** — `auditText.ts`'s `default` arm would word it *Changed the deck*,
    /// which is true of every edit and therefore never wrong and never useful.
    ///
    /// ⚠️ **The column's `DEFAULT` is `1` where `tokens_open`'s is `0`, and that difference is
    /// the rung's rather than this field's.** A patch says nothing about defaults: absent still
    /// means "leave it". What it changes is what an *unpatched* deck reads — open — because the
    /// stats band has been on screen for every existing deck since before it had a control, and
    /// a rung may not take a band away from a reader who did not ask.
    pub stats_open: Option<bool>,
    /// Whether the editor's **Notes** band is expanded — user schema v43.
    ///
    /// The third of these and every rule the two above it carry: storage only on this side, on
    /// this patch rather than on [`DeckViewState`] because a disclosure a reader opens once is
    /// worth an `updated_at` where a tab, a grouping and a sort are not, and **no arm in
    /// [`record_deck_edit`]** — `auditText.ts`'s `default` arm would word it *Changed the
    /// deck*, which is true of every edit and therefore never wrong and never useful.
    ///
    /// ⚠️ **The column's `DEFAULT` is `0`, which is [`Self::tokens_open`]'s answer and not
    /// [`Self::stats_open`]'s** — and the two rungs asked the same question honestly and
    /// answered it opposite ways. What decides it is whether the upgrade changes what is on
    /// screen: v42 defaulted the stats band open because it was *already* drawn for every deck
    /// on every disk, where the Notes band is new and no deck has ever shown one. A collapsed
    /// default takes nothing from anybody. A patch says nothing about defaults either way:
    /// absent still means "leave it".
    pub notes_open: Option<bool>,
    /// Whether the Deck stats band's **Mana curve** splits each bar into creatures and
    /// noncreatures — user schema v56, the `Creatures` toggle in that card's header.
    ///
    /// [`Self::stats_open`]'s rules one control further in: storage only on this side (what a
    /// creature *is* and how a split bar draws are TypeScript's), on this patch rather than on
    /// [`DeckViewState`] because a toggle a reader sets once and leaves is worth an `updated_at`,
    /// and **no arm in [`record_deck_edit`]** — how a chart is drawn is not an edit anybody reads
    /// a history drawer for. The column is `DEFAULT 0`, [`Self::notes_open`]'s answer: the split
    /// is new, so off is exactly today's chart and the upgrade changes nothing on screen.
    pub curve_creatures: Option<bool>,
    /// Whether the editor's **To-do** band is expanded — user schema v58, the deck to-dos spec.
    ///
    /// [`Self::notes_open`]'s twin one band down and every rule it carries: a reading preference,
    /// storage only on this side, on this patch rather than on [`DeckViewState`] because a
    /// disclosure a reader opens once is worth an `updated_at`, and **no arm in
    /// [`record_deck_edit`]**. `DEFAULT 0` for the same reason: the band is new, so shut takes
    /// nothing from anybody.
    ///
    /// **The lists themselves are not on this patch, and never were**: v58's `decks.todos` was
    /// written only by `crate::deck_todos`, whose compare-and-set a `coalesce` here could not
    /// honour, and since user schema v59 the lists are rows of `deck_todo_lists` with commands of
    /// their own ([`crate::deck_todos::update_list`]). This column is the band's disclosure and
    /// nothing else.
    pub todos_open: Option<bool>,
    /// How this deck treats its tokens — one of [`TOKEN_MODES`], user schema v52, replacing
    /// v47's `token_stack` switch. `hidden` takes the Tokens & Emblems pile out of all four
    /// views; `managed` draws it, and so will `collection` once PR 3 gives it custody.
    ///
    /// **Refused by name outside the three words** ([`BAD_TOKEN_MODE`]),
    /// [`Self::managed_wishlist`]'s rule: a patch naming one is this build's own mistake.
    ///
    /// **Where it parts company with the switch it replaced**: `token_stack` was a view setting
    /// with no history row and no undo op. A mode decides whether the deck's tokens are part of
    /// it at all — and from PR 3 whether the reader's cardboard moves — so it has an arm in
    /// [`record_deck_edit`] (`tokenMode`) and a place on `deck_undo::DECK_FIELDS`, like
    /// [`Self::token_rail_index`]. [`duplicate_deck`] carries it, as it carried the switch.
    /// **Storage only, on this side**: what a mode draws is TypeScript's.
    pub token_mode: Option<String>,
    /// Where the **Tokens & Emblems** pile sits in the rail — user schema v51, as the number of
    /// rail piles drawn above it, and `-1` (or any value the rail no longer reaches) for *last*.
    ///
    /// **`Some(-1)` is how a pile goes back to last**, [`Self::bracket`]'s sentinel arrangement:
    /// the `coalesce(?n, column)` every field here is written with reads a bound NULL as
    /// unchanged, so a nullable column could never be written back to "last" once moved.
    ///
    /// **Where it parted company with v47's `token_stack`**: that was a view setting, and this is
    /// an arrangement the reader dragged — a category's `sort_order`'s kind of answer. So it has
    /// an arm in [`record_deck_edit`] (`tokenRail`) and a place on `deck_undo::DECK_FIELDS`, and
    /// [`duplicate_deck`] carries it. **Storage only, on this side**: what the index *means*
    /// against a rail whose piles come and go is `tokenRail.tsx`'.
    pub token_rail_index: Option<i64>,
    /// Which Compare view this deck's **managed wishlist** follows — one of
    /// [`crate::managed_wishlist::MODES`], `off` for none. See [`DeckRow::managed_wishlist`].
    ///
    /// **Refused by name outside the four words** ([`crate::managed_wishlist::BAD_MODE`]), where
    /// a read is lenient: a stored word this build does not know came from a newer peer and reads
    /// as `off`, but a *patch* naming one is this build's own mistake.
    pub managed_wishlist: Option<String>,
    /// Whether this deck's managed wishlist also files the token printings the plan is short of,
    /// in a **Tokens** subfolder — user schema v57, issue #617. See
    /// [`DeckRow::managed_wishlist_tokens`].
    ///
    /// [`Self::managed_wishlist`]'s rules, less the words: an arm in [`record_deck_edit`]
    /// (`managedWishlistTokens`), a place on `deck_undo::DECK_FIELDS`, carried by
    /// [`duplicate_deck`]. Written whatever the mode says, because the settings form offers it
    /// only beside a mode that is not `off` and a patch that set it under `off` is still the
    /// reader's answer for when a mode comes back.
    pub managed_wishlist_tokens: Option<bool>,
    /// Which of this deck's categories an add that names none lands in — the editor's "Add to"
    /// answer, asked in the deck's settings.
    ///
    /// **`0` is `Auto` and is a value like any other**, which is why this is an `Option<i64>`
    /// over a `NOT NULL` column rather than a nullable one: absent still means "leave it", and
    /// `Some(0)` means "let each card's own text decide". A nullable column would have needed a
    /// command of its own to say that — `Self::folder_id`'s problem exactly, and [`set_folder`]
    /// is the price it pays.
    ///
    /// **Storage only, on this side**, [`Self::separate_x_group`]'s rule. *Which* pile Auto
    /// picks is `packages/ui/features/decks/autoCategory.ts` — a card's Oracle tags read as a
    /// conclusion — and Rust neither knows nor may learn it. What Rust does own is the fence:
    /// a non-zero id here must name a category **of this deck** ([`category_of_deck`]), because
    /// nothing in the DDL says so — and, since user schema v53, **of its live list**: the setting
    /// is one per deck and names an Actual pile, which the Theory tab resolves by name among the
    /// plan's piles (TypeScript's conclusion again). A theory pile id is refused.
    pub default_category_id: Option<i64>,
    /// Which Commander bracket the reader says this deck is — schema v26.
    ///
    /// **Absent means "leave it" and `Some(0)` means "back to Auto"**, which is
    /// [`Self::default_category_id`]'s arrangement and the reason [`AUTO_BRACKET`] is a
    /// sentinel rather than a NULL: the `coalesce(?n, column)` every field here is written with
    /// reads a bound NULL as unchanged, so a nullable column could not spell the way back.
    ///
    /// Refused outside `0..=5` by name ([`BAD_BRACKET`]) rather than by a CHECK, because this
    /// is the one v26 column a command parameter reaches.
    ///
    /// **Storage only, on this side**, [`Self::separate_x_group`]'s rule. What a bracket
    /// *means* — which cards raise the estimate, whether the reader's answer sits below the
    /// floor the deck's contents imply — is domain logic and TypeScript's. Rust records the
    /// number and concludes nothing from it.
    pub bracket: Option<i64>,
    /// Whether this deck draws the **green** theory mark — schema v38, and see
    /// [`DeckRow::theory_mark_exact`] for what the two tiers are.
    ///
    /// **No fence and no `valid_*` call**, unlike [`Self::bracket`] beside it: a bool has two
    /// values and both are answers, so there is nothing a caller could send that this would
    /// have to refuse. It is [`Self::separate_x_group`]'s shape exactly, one column along.
    pub theory_mark_exact: Option<bool>,
    /// Whether this deck draws the **blue** theory mark — schema v38, and
    /// [`Self::theory_mark_exact`]'s rules throughout.
    ///
    /// **Two fields rather than one three-valued one**, which is the schema's own argument
    /// carried onto the wire: `none | exact | both` cannot spell blue without green, and blue
    /// without green is a reader who cares that a card is *present* and not which printing.
    pub theory_mark_name: Option<bool>,
    /// Whether this deck draws the **red** theory mark — schema v39, and
    /// [`Self::theory_mark_exact`]'s rules throughout.
    ///
    /// **A third field for the same reason there are two above it**, one tier further out: the
    /// three switches are independent, and a reader who wants only this one — show me what the
    /// plan does *not* ask for — is asking a question no ladder-shaped encoding can spell.
    pub theory_mark_unplanned: Option<bool>,
    /// Whether this deck is **Virtual** — tracked without cardboard behind it. Schema v40.
    ///
    /// **This is the one field on this struct whose write is not confined to its own column**,
    /// and both directions are in [`update_deck`]:
    ///
    /// * **Setting it clears [`Self::theory_enabled`], and setting that clears this** — in the
    ///   *values bound*, not in a second UPDATE, so the row can never be observed at `1/1` even
    ///   from inside the transaction. The three kinds are derived from the pair and `1/1` names
    ///   none of them; a database that could hold it would be a deck whose kind every reader on
    ///   both sides of the wire had to guess at.
    /// * **Becoming virtual releases the deck's copies and drops its group.** A deck that owns
    ///   no cardboard cannot go on holding a drawer full of it, so every copy the group has is
    ///   filed into `Recently removed` and the `collection_folders` row goes — after which
    ///   [`owned_by_printing`] answers 0 for the deck with no new branch anywhere, because the
    ///   join it makes finds no group. What it filed is recorded first (`deck_parked_copies`,
    ///   issue #1768), and ceasing to be virtual makes the group again and takes those copies
    ///   back.
    ///
    /// **No fence and no `valid_*` call**, [`Self::theory_mark_exact`]'s note: a bool has two
    /// values and both are answers. What is refused is not a *value* here but a *write
    /// elsewhere* — [`VIRTUAL_HOLDS_NOTHING`] is what every collection and wishlist command says
    /// when it is pointed at one of these decks.
    pub virtual_only: Option<bool>,
    /// The deck's whole **deck tag** list, in the reader's order — user schema v62, issue #834.
    /// See [`DeckRow::tags`] for what a deck tag is and is not.
    ///
    /// **The list replaces, it never merges — which is what lets this field clear its column
    /// where a cover or a description cannot be.** Absent still means "leave it"; `Some(vec![])`
    /// is a *value*, "no tags", bound as the text `[]`, and `coalesce(?n, tags)` writes it like any
    /// other. The NULL that `coalesce` reads as unchanged is the absent field and nothing else, so
    /// there is no second convention here and no command of its own to pay for, [`set_folder`]'s
    /// price.
    ///
    /// **Tidied, never refused**: [`clean_tags`] runs before the write, and what is bound,
    /// compared and recorded is its answer rather than what was typed — [`valid_name`]'s
    /// arrangement without the refusal. [`Self::managed_wishlist_tokens`]' rules otherwise: an arm
    /// in [`record_deck_edit`] (`tags`, both lists), a place on `deck_undo::DECK_FIELDS`, carried
    /// by [`duplicate_deck`].
    pub tags: Option<Vec<String>>,
}

/// Where the reader was last looking at one deck — the editor's own tab, grouping and sort.
///
/// Every field optional and absent means "leave it", [`DeckPatch`]'s convention and written the
/// same way (`coalesce(?n, column)`), so the editor can send the one control the reader touched.
///
/// Separate from [`DeckPatch`] rather than three more fields on it, because they are answers to
/// different questions and [`set_view_state`] is not an edit: it moves no `updated_at`, records
/// no history and reallocates nothing. Folding them in would put "which tab is open" one
/// forgotten `if` away from filling the history drawer and reordering the gallery.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckViewState {
    /// One of [`crate::schema::DECK_VARIANTS`], refused by name otherwise.
    pub variant: Option<String>,
    /// The editor's grouping mode, **stored verbatim** — see [`DeckRow::last_group_by`].
    pub group_by: Option<String>,
    /// The editor's sort, **stored verbatim** — see [`DeckRow::last_sort_by`].
    pub sort_by: Option<String>,
}

/// One deck as the gallery shows it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckRow {
    pub id: i64,
    pub name: String,
    pub format_key: String,
    /// From `format_specs`, so the gallery never re-derives a display name.
    pub format_name: Option<String>,
    /// Which platform the deck is for — one of [`crate::schema::DECK_GAMES`], and `any` on
    /// every deck that predates schema v18 or has never been asked.
    ///
    /// **No `game_name` beside it, unlike [`Self::format_name`]**, and the asymmetry is the
    /// honest one: a format's display name is a *seeded cell* the gallery would otherwise have
    /// to re-derive, while a game's is four words in a picker's own list. There is no table to
    /// read one from and nothing for two sources to disagree about.
    pub game_key: String,
    pub description: Option<String>,
    pub cover_card_id: Option<String>,
    /// `card_art`, on every row this app writes — see [`COVER_CUSTOM`] for the word that is
    /// retired and why it is still spellable.
    ///
    /// It decided which of two pictures a tile drew while there were two. There is one:
    /// [`Self::cover_card_id`]'s art crop. **The field stays on the wire** because the column
    /// is retired in two phases and this is phase one, and because a `custom` row can still
    /// arrive over sync from a device that has not taken this rung — a tile that reads this at
    /// all must treat it as "draw the card art" either way.
    pub cover_kind: String,
    /// Scryfall image policy: an `art` crop lacks the printed frame, so wherever the
    /// gallery shows one it must credit the artist — read here so the tile can.
    pub cover_artist: Option<String>,
    pub archived: bool,
    /// `live` copies in **active** categories of kind `main`, `commander` or `maybe` — what "a
    /// 60-card deck" means in a caption, and **the same cards the validation engine sizes a
    /// deck by** (`SIZE_KINDS` in `engine.ts`). One definition, because a tile that says 101
    /// beside a panel that says "exactly 100 incl cmdr; you have 100" is two answers to one
    /// question. The kind list here and that constant are the same three words, and a change to
    /// one is a change to both.
    ///
    /// **The switch decides whether a pile counts at all; the kind decides only whether it is
    /// played *beside* the deck or *in* it — and only `side` and `companion` are beside it.**
    /// So the sideboard is out (CR 100.4a) and the companion is out (EDH calls one "effectively
    /// a 101st card", which is exactly the card this must not add), and everything else that is
    /// switched on is in.
    ///
    /// That is why `maybe` is on the list, which reads odd until the alternative is written
    /// out: leaving it off made an *active* Maybeboard part of the format's card pool and part
    /// of the binder's reservations but not part of the deck's size — so a second Sol Ring in
    /// one was a singleton error reported under a size figure that still read 100. Kind `maybe`
    /// now exists for exactly one reason, to name the predefined Maybeboard and seed it
    /// inactive, and that is honest: being switched off is the whole of what the Maybeboard is.
    pub card_count: i64,
    pub updated_at: i64,
    /// Which folder the deck is filed in, or `None` for the root of the tree.
    pub folder_id: Option<i64>,
    /// Whether this deck keeps a theory list beside its live one.
    ///
    /// Read here as well as written through [`DeckPatch`] because a switch the app can set and
    /// never see is a switch nothing can draw: the editor's Live/Theory control is this
    /// boolean, and without it on the row every reader would have to guess from whether one of
    /// the two lists happens to be empty — which, now that switching it on **moves** the live
    /// list across, is a guess that would answer backwards on every deck that has just been
    /// switched on.
    pub theory_enabled: bool,
    /// Whether this deck draws the **green** theory mark — the live row that is the printing
    /// the plan named. Schema v38, `NOT NULL DEFAULT 1`, and per deck rather than per user for
    /// [`Self::theory_enabled`]'s argument: whether a substitute printing is worth a mark is a
    /// statement about how *this* deck is being built.
    ///
    /// **Off does not mean unmarked.** An exact row on a deck with this off is re-resolved as a
    /// loose one and draws blue, with blue's own number — `theoryMatch.ts`'s `theoryMatchMark`
    /// carries the rule, because which mark a row earns is a conclusion and conclusions are
    /// TypeScript's. That is the reader's request read honestly: turning the strict mark off is
    /// asking for less precision, not for less information.
    ///
    /// Read here as well as written through [`DeckPatch`], for [`Self::theory_enabled`]'s
    /// reason: a switch the app can set and never see is a switch nothing can draw.
    pub theory_mark_exact: bool,
    /// Whether this deck draws the **blue** theory mark — the same card in a printing the plan
    /// did not name. See [`Self::theory_mark_exact`], whose every rule this shares.
    ///
    /// **Both off is a real answer and not a spelling of [`Self::theory_enabled`] being off.**
    /// A deck with a plan and no marks at all is a reader who wants the two lists side by side
    /// and no colour on either; a deck with no plan has no second list to compare against.
    pub theory_mark_name: bool,
    /// Whether this deck draws the **red** mark on a Live card the plan does not ask for at all
    /// — a stand-in, a spare or an experiment. The third of three independent switches; see
    /// [`Self::theory_mark_exact`] for the rules all three share.
    pub theory_mark_unplanned: bool,
    /// Whether this deck is **Virtual** — one the reader tracks without owning cardboard for it
    /// (MTGO, Arena, proxies). Schema v40, `NOT NULL DEFAULT 0`.
    ///
    /// **Read here because the whole of what this flag does is on the other side of the wire.**
    /// Rust refuses the collection and wishlist writes that name such a deck
    /// ([`VIRTUAL_HOLDS_NOTHING`]) and keeps the deck's group from existing; what a *reader*
    /// sees — no owned column, no missing count, no Pull, no shopping list, one list instead of
    /// two — is TypeScript drawing conclusions from this one boolean, which is the crate's own
    /// facts/conclusions boundary. A flag the app can set and never see is a flag nothing can
    /// draw, [`Self::theory_enabled`]'s reason for being on this row at all.
    ///
    /// **Together with [`Self::theory_enabled`] it *is* the deck's kind, and the pair is
    /// exhaustive.** `false/false` regular, `true/false` theory-and-actual, `false/true` virtual.
    /// The fourth pair is unreachable — [`update_deck`] clears one flag as it sets the other —
    /// so a reader of this row may treat the three as a closed set without a fallback for a
    /// combination the database cannot hold. A row that arrives at `1/1` over sync from a
    /// hand-edited peer is the one exception, and reading `virtual_only` first is the answer
    /// that loses the least: a deck with no cardboard behind it has no plan to compare against.
    pub virtual_only: bool,
    /// Whether this deck files its variable-cost cards under a heading of their own — schema
    /// v13.
    ///
    /// Read here as well as written through [`DeckPatch`], for [`Self::theory_enabled`]'s
    /// reason: a switch the app can set and never see is a switch nothing can draw. The
    /// grouping it controls happens in TypeScript — this is the stored answer, not the rule.
    ///
    /// **Not a fourth `last_*` field, though it arrived beside them.** Those three are how the
    /// reader was *looking* at the deck a moment ago and are rewritten by looking; this one is
    /// an answer about the deck that a copy of it inherits. `duplicate_deck` carries this and
    /// resets nothing, which is the difference stated as code.
    pub separate_x_group: bool,
    /// Whether the editor's **Tokens & emblems** area is expanded — schema v37.
    ///
    /// Read here as well as written through [`DeckPatch`], for [`Self::theory_enabled`]'s reason:
    /// a switch the app can set and never see is a switch nothing can draw. Every existing deck is
    /// collapsed, which is the column's `DEFAULT 0` and also the right first impression — the
    /// wall is a reference most decks reach for occasionally.
    ///
    /// **Per deck, and closer to [`Self::separate_x_group`] than to the three `last_*` fields it
    /// sits beside in the table.** It is an answer about how *this* list is read rather than about
    /// where the reader's cursor was, so it rides [`DeckPatch`] and not [`DeckViewState`] — see
    /// [`DeckPatch::tokens_open`], where the trade is written out.
    ///
    /// **[`duplicate_deck`] deliberately does not carry it**, which is where it parts company with
    /// `separate_x_group`: a copy starts collapsed, the way it starts on the Live tab.
    pub tokens_open: bool,
    /// Whether the editor's **Deck stats** band is expanded — schema v42.
    ///
    /// [`Self::tokens_open`]'s twin one column along and every one of its rules: read here as
    /// well as written through [`DeckPatch`], because a switch the app can set and never see is
    /// a switch nothing can draw; per deck, because it is an answer about how *this* list is
    /// read rather than about where the reader's cursor was.
    ///
    /// ⚠️ **Every existing deck is *expanded*, which is the column's `DEFAULT 1` and the
    /// opposite of the line above.** The tokens band was new when it landed, so collapsed cost
    /// nobody anything; this band has been drawn for every deck on every disk since before
    /// there was a control for it, and defaulting it shut would have been the rung closing it
    /// under readers who never asked.
    ///
    /// **[`duplicate_deck`] deliberately does not carry it**, `tokens_open`'s note — so a copy
    /// takes the column default, which here is *open*. That is the right answer rather than an
    /// accident of the DDL: a copy shows its stats, exactly as the original does.
    pub stats_open: bool,
    /// Whether the editor's **Notes** band is expanded — user schema v43.
    ///
    /// The third disclosure on this row and every rule its two neighbours carry: read here as
    /// well as written through [`DeckPatch`], because a switch the app can set and never see is
    /// a switch nothing can draw; per deck, because it is an answer about how *this* list is
    /// read rather than about where the reader's cursor was.
    ///
    /// ⚠️ **Every existing deck is *collapsed*, which is the column's `DEFAULT 0` and
    /// [`Self::tokens_open`]'s answer rather than [`Self::stats_open`]'s.** The band is new —
    /// no deck on any disk has ever shown one — so shut costs nobody anything, where v42 could
    /// not default the stats band the same way without closing a band readers were already
    /// reading. See [`DeckPatch::notes_open`], where the trade is written out.
    ///
    /// **[`duplicate_deck`] deliberately does not carry it**, both neighbours' note — so a copy
    /// takes the column default, which here is *shut*.
    pub notes_open: bool,
    /// Whether the Mana curve splits its bars into creatures and noncreatures — user schema
    /// v56, `DEFAULT 0`, so every existing deck draws the one-colour curve it always has.
    ///
    /// Read here as well as written through [`DeckPatch`], for [`Self::stats_open`]'s reason: a
    /// switch the app can set and never see is a switch nothing can draw. **[`duplicate_deck`]
    /// deliberately does not carry it**, the three disclosures' note — so a copy takes the
    /// column default, which here is *unsplit*. See [`DeckPatch::curve_creatures`].
    pub curve_creatures: bool,
    /// Whether the editor's **To-do** band is expanded — user schema v58, `DEFAULT 0`, so every
    /// existing deck draws it shut.
    ///
    /// [`Self::notes_open`]'s twin: read here as well as written through [`DeckPatch`], because a
    /// switch the app can set and never see is a switch nothing can draw. **[`duplicate_deck`]
    /// deliberately does not carry it**, the disclosures' note — a copy starts collapsed.
    ///
    /// **The lists themselves are deliberately not on this row.** Every deck list the app draws
    /// fetches `DeckRow`s, and checklist bodies riding each of them would be text nobody on those
    /// pages reads; since user schema v59 they are `deck_todo_lists` rows, which travel only
    /// through [`crate::deck_todos`]' two reads.
    pub todos_open: bool,
    /// How this deck treats its tokens — `managed`, `collection` or `hidden` (user schema v52,
    /// `DEFAULT 'managed'`, replacing v47's `token_stack`). **Every deck on every disk reads
    /// `managed` after the upgrade, the ones whose switch was off included** — the reader's
    /// answer, so every deck that makes tokens draws its pile.
    ///
    /// Read here as well as written through [`DeckPatch`], for [`Self::theory_enabled`]'s
    /// reason. Read as the stored word with no fallback, unlike [`Self::managed_wishlist`]
    /// beside it: that column has no `CHECK` and a newer peer's word can land in it, while this
    /// one refuses a fourth word at the write, so there is nothing here to be lenient about. See
    /// [`DeckPatch::token_mode`] for why it has a history row and an undo op.
    pub token_mode: String,
    /// Where the Tokens & Emblems pile sits in the rail — user schema v51, `DEFAULT -1` for
    /// *last*, so every existing deck draws it where it always has.
    ///
    /// **A fact, not a slot**: the rail's piles come and go with the reader's switches, so an
    /// index the rail no longer reaches also draws last, and that conclusion is `tokenRail.tsx`'.
    /// See [`DeckPatch::token_rail_index`] for why it has a history row where v47's
    /// `token_stack` had none.
    pub token_rail_index: i64,
    /// Which of the Compare dialog's card views this deck's **managed wishlist** follows —
    /// `all`, `missing` or `other` (Different printing) — or `off` for no folder at all
    /// (`decks.managed_wishlist_mode`, schema v49, `DEFAULT 'off'`; issue #512). Whether it also
    /// fills a **Tokens** subfolder is [`Self::managed_wishlist_tokens`], since user schema v57;
    /// from v55 to v56 it was a fifth word here, `tokens`.
    /// The folder is rewritten by [`crate::managed_wishlist`] after every write that changes the
    /// deck.
    ///
    /// **Only a theory deck acts on it.** A regular deck has no plan to be short of and a
    /// virtual one owns no cardboard, so the column is stored for both and ignored — switching a
    /// deck to either kind takes its folder away, and switching it back brings it back, because
    /// the folder is derived rather than remembered. Always one of the four words: a stored value
    /// this build does not know reads as `off` ([`crate::managed_wishlist::read_mode`]).
    pub managed_wishlist: String,
    /// Whether the managed wishlist also files the plan's missing tokens in a **Tokens**
    /// subfolder — `decks.managed_wishlist_tokens`, user schema v57, `DEFAULT 0` (issue #617).
    ///
    /// **A switch beside the mode rather than a word in it**: until v57 tokens were a fact about
    /// the view (All counted them, Missing and Different printing did not, and a fifth word
    /// `tokens` meant them alone), so a deck could not want its missing cards and its tokens at
    /// once. **Stored whatever the mode says and acted on only when it is not `off`** — so a mode
    /// switched off and on again keeps the reader's answer.
    pub managed_wishlist_tokens: bool,
    /// Which of this deck's categories an add that names none lands in — schema v16, and `0`
    /// for **Auto**, where the card's own text decides.
    ///
    /// Read here as well as written through [`DeckPatch`], for [`Self::theory_enabled`]'s
    /// reason: a setting the app can write and never see is a setting nothing can draw. This is
    /// the one that setting *is* — the editor's docked search panel and its quick-add field both
    /// file by it, and the deck settings dialog is where it is chosen.
    ///
    /// **Not a fourth `last_*` field**, [`Self::separate_x_group`]'s distinction: it is not how
    /// the reader was looking at the deck a moment ago, it is an answer about the deck that a
    /// copy of it inherits — remapped onto the copy's own categories by [`duplicate_deck`],
    /// because the copy's piles are new rows with new ids.
    pub default_category_id: i64,
    /// Which of the two lists the reader last had open, one of
    /// [`crate::schema::DECK_VARIANTS`] — schema v12.
    ///
    /// **Stored per deck rather than per session**, because that is the shape of the question:
    /// a reader with a built deck and a deck they are designing wants Live on one and Theory on
    /// the other, and one app-wide setting would make every visit to the second deck a
    /// correction. [`crate::deck_theory::move_live_into_theory`] writes it too — after the move
    /// the live tab is empty and the reader's deck is one tab across.
    ///
    /// The column carries **no CHECK** (`ALTER TABLE ADD COLUMN` cannot add one), so
    /// [`set_view_state`] is the fence and refuses anything else by name.
    pub last_variant: String,
    /// How the editor was grouping the deck when the reader last left it — schema v12.
    ///
    /// **A TypeScript vocabulary Rust deliberately does not know** (`category | manaValue |
    /// type`, `DeckEditor`'s own). Grouping a deck is domain logic and domain logic is
    /// TypeScript's, so this is stored verbatim as a fact about what the reader chose and
    /// narrowed on read, with a fallback, by the side that owns the words. A mode renamed there
    /// costs one reader one remembered choice; the alternative costs a migration. Rust refuses
    /// only a blank, which is not an answer.
    pub last_group_by: String,
    /// How the editor was sorting the deck when the reader last left it — schema v12, and
    /// [`Self::last_group_by`]'s rule exactly (`alphabetical | manaCost | price | type`).
    pub last_sort_by: String,
    /// Which Commander bracket the reader says this deck is — schema v26, and
    /// [`AUTO_BRACKET`] (`0`) for **Auto**, where the app's estimate stands. `1`–`5` is their
    /// own answer.
    ///
    /// Read here as well as written through [`DeckPatch`], for [`Self::theory_enabled`]'s
    /// reason: a setting the app can write and never see is a setting nothing can draw. The
    /// deck header's bracket readout is the surface — it prints `Bracket 3` for a set answer
    /// and `Bracket ~3` for an estimate, and telling those two apart is exactly this number
    /// being on the row.
    ///
    /// **Not a fourth `last_*` field**, [`Self::separate_x_group`]'s distinction: it is not how
    /// the reader was looking at the deck a moment ago, it is an answer *about the deck* — so
    /// [`duplicate_deck`] carries it across, where it resets the three `last_*` columns.
    ///
    /// **Rust neither computes it nor checks it against the cards.** The estimate, the floor
    /// the deck's contents imply and the warning when a set bracket sits below that floor are
    /// all conclusions and all TypeScript's; this is the stored fact and the four signals the
    /// rule reads are supplied separately.
    pub bracket: i64,
    /// The reader's own **deck tags**, in the order they added them — `decks.tags`, user schema
    /// v62 (issue #834), `DEFAULT '[]'`, so every deck that predates the rung wears none.
    ///
    /// **Free text and nothing else**: `No Gamechangers`, `Meme`, `Budget`. Not a Scryfall Tagger
    /// tag, which describes a *card*, and not a deck **label** (`deck_labels`, the mark on one
    /// card in one deck) — `docs/agent/DOMAIN_VOCABULARY.md` keeps the four words apart. Its
    /// sibling is `collection_entries.tags`, and it is stored the same way: a JSON array of
    /// strings in one column, so it inherits the deck's cascade, its change mask and its capture
    /// trigger, v58's argument for a column over a table. **There is no table of tags**; what a
    /// tag field suggests is read off the decks that wear one, which is TypeScript's conclusion.
    ///
    /// **Parsed here, and read leniently** ([`read_tags`]): a `Vec` on the wire, where the
    /// collection's column travels as its stored text. The column's `CHECK` holds it to valid
    /// JSON and to nothing narrower, and it syncs — so a newer peer's shape can land in it, and
    /// anything that is not a list of strings reads as absent rather than failing a `deck_list`
    /// for every deck on the page. [`Self::managed_wishlist`]'s leniency, for its reason.
    ///
    /// **[`duplicate_deck`] carries it**, [`Self::bracket`]'s distinction: a tag is an answer
    /// about the deck, and a copy of a `Meme` deck is a `Meme` deck.
    pub tags: Vec<String>,
    /// `decks.sync_uid` — the deck's identity across every device in the group, and what a deck
    /// share is keyed on (`deck:<sync_uid>`, issue #1032).
    ///
    /// **`None` is a deck that cannot be shared yet rather than an error**, the rule
    /// `CollectionFolder::sync_uid` set: the column is nullable, and a share keyed on the row's
    /// own id would name a deck no other device can find — so *Update* would stop working the
    /// moment the reader pressed it anywhere else.
    pub sync_uid: Option<String>,
    /// Whether this is an **unsaved draft deck** — `decks.draft`, user schema v69, `DEFAULT 0`:
    /// the deck Draft & Packs' **Build deck** makes from a drafted pool, until the reader presses
    /// **Save deck** ([`crate::draft_deck`]).
    ///
    /// **A draft deck is the reader's and nobody else's until it is saved** (the owner's rule):
    /// [`list_decks`] and every reader that sums or searches across decks leave it out, the
    /// integrations projection and a share never see it, and the capture triggers record no sync
    /// op for it or for any row under it — so a draft that is discarded never left the device, and
    /// one that is saved is announced to the group whole, as if it had just been made. Only
    /// [`read_deck`] — the editor opening the one deck it was handed — answers it, with this
    /// `true`, which is what the editor draws its draft bar from.
    ///
    /// **Device-local and never copied**: not a synced field, not one [`duplicate_deck`] carries
    /// (a copy of a draft is an ordinary deck), and not on the deck's history. Read last, for the
    /// positional rule written on [`deck_row`]'s reads.
    pub draft: bool,
    /// [`Self::card_count`] asked of the **theory** list — `theory` copies in active categories
    /// of kind `main`, `commander` or `maybe`, the same three exclusions word for word, so the
    /// plan is sized exactly the way the deck is (issue #1673).
    ///
    /// **A fact for every deck, and which number a tile prints is TypeScript's.** A theory
    /// deck's tile shows whichever list the reader turned it to with its `THEORY | ACTUAL` chip
    /// (the deck's `last_variant`). `deckCover.ts`' `tileList` is the one rule that picks which of
    /// the two counts a gallery tile draws; this column only makes the second one readable
    /// without a `deck_get` per tile. `0` on a deck that keeps no plan, which is what it holds.
    ///
    /// Read last, for the positional rule written on [`deck_row`]'s reads.
    pub theory_card_count: i64,
}

/// One deck's tags as a reader would have typed them carefully — [`update_deck`]'s whole say
/// over [`DeckPatch::tags`] (user schema v62, issue #834).
///
/// Each tag has its ends trimmed and its inner runs of whitespace closed to one space, so a
/// pasted `"No   Gamechangers "` is the tag the reader meant; a tag with nothing left is dropped;
/// and a tag that repeats an earlier one **whatever its capitals** is dropped too, so the first
/// spelling wins and the order is otherwise the reader's. The fold is `to_lowercase` and no more
/// — a tag is a short label a person types, not a key anything joins on.
///
/// **Nothing is refused and nothing is capped**, which is where this parts from [`valid_name`]
/// beside it: a deck with no name is a nameless tile, and a deck with no tags is every deck there
/// was before this column. **Within one list only**: `["meme"]` over a stored `["Meme"]` is the
/// reader re-spelling their tag, and [`record_deck_edit`] records it as the change it is.
///
/// `pub` because it is the one definition of a tidy tag and a caller that wants to know what a
/// list will be stored as should ask rather than re-derive it.
pub fn clean_tags(tags: &[String]) -> Vec<String> {
    let mut kept: Vec<String> = Vec::new();
    for tag in tags {
        let tag = tag.split_whitespace().collect::<Vec<_>>().join(" ");
        let folded = tag.to_lowercase();
        if tag.is_empty() || kept.iter().any(|k| k.to_lowercase() == folded) {
            continue;
        }
        kept.push(tag);
    }
    kept
}

/// `decks.tags` as [`DeckRow::tags`] carries it: the stored JSON array's string items, in order.
///
/// **Lenient, [`crate::managed_wishlist::read_mode`]'s standing.** Every list [`update_deck`]
/// writes went through [`clean_tags`] and is a list of strings, but the column syncs and its
/// `CHECK` asks only for valid JSON — so text that is not an array reads as no tags, and an item
/// that is not a string is skipped, where a strict parse would fail the whole `deck_list` over
/// one row a newer peer wrote. Not re-tidied on the way out: what is stored is what is shown, and
/// a reader's next edit is what tidies it.
pub fn read_tags(stored: &str) -> Vec<String> {
    match serde_json::from_str::<serde_json::Value>(stored) {
        Ok(serde_json::Value::Array(items)) => items
            .into_iter()
            .filter_map(|item| match item {
                serde_json::Value::String(tag) => Some(tag),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

/// A name a gallery can show. A deck with no name is a nameless tile, and `decks.name` has
/// no CHECK to catch one — this is the whole of that constraint.
fn valid_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    (!name.is_empty())
        .then_some(name)
        .ok_or_else(|| "A deck needs a name.".to_owned())
}

/// A format key `format_specs` actually holds.
///
/// Validated **here rather than by a foreign key**, on purpose: `format_specs` is seeded
/// with `INSERT OR REPLACE` and every future migration that corrects a cell re-runs that
/// seed, which a REFERENCES clause on a live `decks` row would turn into a migration that
/// can fail in the field. Blank is the DDL's own `DEFAULT 'casual'` — an omitted format is
/// not a wrong one.
fn valid_format<'a>(conn: &Connection, key: &'a str) -> Result<&'a str, String> {
    let key = key.trim();
    if key.is_empty() {
        return Ok(DEFAULT_FORMAT);
    }
    conn.query_row(
        "SELECT 1 FROM format_specs WHERE key = ?1",
        params![key],
        |_| Ok(()),
    )
    .optional()
    .map_err(|e| e.to_string())?
    .map(|()| key)
    .ok_or_else(|| {
        format!("`{key}` is not a format this app knows. Pick one from the format list.")
    })
}

/// A platform `decks.game_key` may hold — one of [`crate::schema::DECK_GAMES`].
///
/// **Rust's fence in place of a CHECK the DDL cannot carry**, `decks.last_variant`'s situation
/// at v12: the column arrives by `ALTER TABLE … ADD COLUMN`, and SQLite cannot add a constraint
/// that way. It is owed here and not on `format_specs.games` because this is the one of the two
/// v18 columns a command parameter reaches.
///
/// Blank is [`DEFAULT_GAME`] — the DDL's own default, so an omitted game is not a wrong one,
/// which is [`valid_format`]'s rule applied to the column beside it. Unlike that one this needs
/// no query: the vocabulary is a constant rather than a seeded table.
fn valid_game(game: &str) -> Result<&str, String> {
    let game = game.trim();
    if game.is_empty() {
        return Ok(DEFAULT_GAME);
    }
    crate::schema::DECK_GAMES
        .contains(&game)
        .then_some(game)
        .ok_or_else(|| {
            format!(
                "`{game}` is not a game this app knows. Use one of: {}.",
                crate::schema::DECK_GAMES.join(", ")
            )
        })
}

/// `set_code`, `collector_number`, `lang`, `name` — what a zone write copies onto its row.
pub(crate) type Printing = (String, String, String, String);

/// The printing and the name, as the deck row will remember them.
///
/// The name is what `collection::printing_of` does not read and the wishlist does: a
/// collection row is a thing the user can hold, but a deck list is *read*, and a line that
/// can only say `e7f8…` once the id stops resolving is not a deck list.
///
/// `pub(crate)`, not private, for [`touch_deck`]'s reason: [`crate::import::commit_import`]
/// denormalizes exactly these four columns onto exactly the same table, and a second copy of
/// this query would be a second place for an imported row and an added row to disagree about
/// what a deck card remembers.
pub(crate) fn printing_of(conn: &Connection, card_id: &str) -> Result<Printing, String> {
    printing_row(conn, card_id)?.ok_or_else(|| no_such_card(card_id))
}

/// What [`printing_of`] says of an id `cards` does not hold.
fn no_such_card(card_id: &str) -> String {
    format!("no card with the id `{card_id}` is in the card database")
}

/// The same read, with "not there" left to the caller — one SQL statement, two sentences.
/// [`add_card`] is told an id it was handed does not resolve; [`swap_printing`] knows more
/// than that (see [`PRINTING_GONE`]) and says it.
///
/// Cached: a batch (`crate::deck_apply`) asks it once per card.
fn printing_row(conn: &Connection, card_id: &str) -> Result<Option<Printing>, String> {
    conn.prepare_cached("SELECT set_code, collector_number, lang, name FROM cards WHERE id = ?1")
        .and_then(|mut stmt| {
            stmt.query_row(params![card_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })
            .optional()
        })
        .map_err(|e| e.to_string())
}

/// Which oracle card a printing is of — `None` when the id is not in `cards`, **and equally
/// when the row it finds has no `oracle_id`**.
///
/// One answer for both, because they are the same answer to the only question asked here:
/// *can these two printings be compared?* `cards.oracle_id` is NULLABLE (no live row is null,
/// all 116 k of them, but the column is), and a null is as uncomparable as a missing row —
/// folding it into the SQL rather than into a `match` is what keeps a caller from reading
/// `Some(null)` as an oracle two printings could share.
///
/// **`pub(crate)` for `collection::set_entry_printing`**, which asks [`swap_printing`]'s question
/// of a collection row and must get the same answer to it — a second spelling of "can these two
/// be compared" is the one that forgets the NULL.
pub(crate) fn oracle_of(conn: &Connection, card_id: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT oracle_id FROM cards WHERE id = ?1 AND oracle_id IS NOT NULL",
        params![card_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// What [`swap_printing`] says when the two ids are printings of *different cards*.
///
/// Names both, because which two were paired is the whole question — and it names the one in
/// the deck as **the deck lists it** and the target as **`cards` has it now**, which is what
/// the reader is looking at on each side of the press.
fn not_the_same_card(from: &str, to: &str) -> String {
    format!(
        "`{to}` is not another printing of `{from}`. Swapping a printing changes which \
         printing of a card this deck plays, never which card it plays."
    )
}

/// Move the deck's `updated_at` — and, in the same statement, learn whether the deck is
/// there at all.
///
/// Every zone write opens with this, which buys two things for one UPDATE. The gallery
/// sorts by this column, so a write that left it alone would be an edit that does not
/// surface; and a stale deck id — a gallery that has not refreshed since another view
/// deleted the deck — is answered with [`GONE`] rather than with a foreign-key error, one
/// statement before there is an orphan row to worry about.
///
/// `pub(crate)`, not private: [`crate::deck_meta`]'s category, label and folder writes open
/// with it too — a category rename is exactly as much an edit the gallery should surface as
/// a card add is, and duplicating the UPDATE there would be a second place to keep this in
/// step with [`GONE`].
pub(crate) fn touch_deck(conn: &Connection, deck_id: i64) -> Result<(), String> {
    let changed = conn
        .execute(
            "UPDATE decks SET updated_at = unixepoch() WHERE id = ?1",
            params![deck_id],
        )
        .map_err(|e| e.to_string())?;
    (changed > 0).then_some(()).ok_or_else(|| GONE.to_owned())
}

/// What a card write says when the row it was asked to adjust is not in that category.
///
/// Takes the category's **name**, not its id: a number a user never chose says nothing, and
/// every caller has the name already — [`category_of_deck`] hands it back as the by-product
/// of the fence they all run first.
fn card_gone(category: &str) -> String {
    format!("That card is not in this deck's {category} category any more.")
}

/// Check that a category id names a category **of this deck and of this list**, and answer its
/// name.
///
/// The fence every card command opens with, and it is not decoration: nothing in the DDL
/// stops `deck_cards.category_id` pointing at a category of a *different* deck — the FK only
/// requires the row to exist — so this is where "a card of deck A cannot be filed under a
/// category of deck B" actually lives. [`crate::deck_meta::delete_category`]'s move target and
/// `set_card_label`'s label id draw the same two-sentence distinction, and for the same reason:
/// "gone" and "not yours" are different things to tell a stale editor.
///
/// **And a third sentence since user schema v53** (issue #561): a pile belongs to one list, so a
/// card written into `variant` may only be filed under a pile of that list
/// ([`crate::deck_meta::CATEGORY_WRONG_LIST`]). The two tables share the word and no key joins
/// them, which is the same absence the deck half of this fence exists for — a theory card filed
/// under a live pile would be counted on a tab that does not draw it and draw a column on the
/// other.
///
/// Returning the name rather than `()` is what lets [`card_gone`] name the category the reader
/// is looking at without a second query.
pub(crate) fn category_of_deck(
    conn: &Connection,
    deck_id: i64,
    variant: &str,
    category_id: i64,
) -> Result<String, String> {
    // Cached: a batch (`crate::deck_apply`) runs this fence once per card.
    let (owner, list, name) = conn
        .prepare_cached("SELECT deck_id, variant, name FROM deck_categories WHERE id = ?1")
        .and_then(|mut stmt| {
            stmt.query_row(params![category_id], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .optional()
        })
        .map_err(|e| e.to_string())?
        .ok_or_else(|| crate::deck_meta::CATEGORY_GONE.to_owned())?;
    if owner != deck_id {
        return Err(crate::deck_meta::CATEGORY_WRONG_DECK.to_owned());
    }
    if list != variant {
        return Err(crate::deck_meta::CATEGORY_WRONG_LIST.to_owned());
    }
    Ok(name)
}

/// [`category_of_deck`] answering an [`ItemError`]: its three sentences are refusals, anything
/// else the database's — for the writes a batch (`crate::deck_apply`) runs one op at a time.
pub(crate) fn category_of_deck_in(
    conn: &Connection,
    deck_id: i64,
    variant: &str,
    category_id: i64,
) -> Result<String, ItemError> {
    category_of_deck(conn, deck_id, variant, category_id).map_err(|e| {
        ItemError::sorted(
            e,
            &[
                crate::deck_meta::CATEGORY_GONE,
                crate::deck_meta::CATEGORY_WRONG_DECK,
                crate::deck_meta::CATEGORY_WRONG_LIST,
            ],
        )
    })
}

/// What a category is called, or `None` for [`AUTO_CATEGORY`] and for a pile that is not there.
///
/// [`category_of_deck`]'s quiet counterpart, and deliberately **not** a fence: this answers a
/// question about the past — what the deck's default pile *was* before an edit replaced it — so
/// the two ways of having no name are one answer here. `0` is Auto and never named a pile; an id
/// with no row behind it is a pile deleted since, which the history should record as "no pile"
/// rather than refuse an unrelated write over.
fn category_name(conn: &Connection, category_id: i64) -> Result<Option<String>, String> {
    if category_id == AUTO_CATEGORY {
        return Ok(None);
    }
    conn.query_row(
        "SELECT name FROM deck_categories WHERE id = ?1",
        params![category_id],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// Every column of a [`DeckRow`], from the one query shape the list and the single read
/// share. Both LEFT JOINs are load-bearing: a vanished cover printing or a format key the
/// specs no longer carry must never hide a deck from its owner.
///
/// The subquery is [`DeckRow::card_count`]'s definition, and it is the engine's `SIZE_KINDS`
/// (`main`, `commander`, `maybe`) verbatim — see that field's doc for why `maybe` is on the
/// list. Its `JOIN deck_categories` is an *inner* join, unlike the two above it, because
/// `deck_cards.category_id` is `NOT NULL` with an enforced foreign key: a card with no category
/// is a row the schema cannot hold.
///
/// `'live'` is spelled out rather than interpolated from [`LIVE`] because there is nothing to
/// interpolate with at that point;
/// `the_gallery_count_reads_only_live_rows_in_active_categories` is what keeps the literal
/// honest, and `an_active_maybeboard_is_part_of_the_deck_and_an_inactive_one_is_not` is what
/// keeps the kind list in step with `SIZE_KINDS`.
const DECK_SELECT: &str = "SELECT d.id, d.name, d.format_key, fs.display_name, d.description,
            d.cover_card_id, d.cover_kind, c.artist, d.archived,
            coalesce((SELECT sum(dc.quantity) FROM deck_cards dc
                        JOIN deck_categories cat ON cat.id = dc.category_id
                       WHERE dc.deck_id = d.id
                         AND dc.variant = 'live'
                         AND cat.is_active = 1
                         AND cat.kind IN ('main','commander','maybe')), 0),
            d.updated_at, d.folder_id, d.theory_enabled,
            d.last_variant, d.last_group_by, d.last_sort_by, d.separate_x_group,
            d.default_category_id, d.game_key, d.bracket, d.tokens_open,
            d.theory_mark_exact, d.theory_mark_name, d.theory_mark_unplanned,
            d.virtual_only, d.stats_open, d.notes_open, d.token_mode, d.managed_wishlist_mode,
            d.token_rail_index, d.curve_creatures, d.managed_wishlist_tokens, d.todos_open,
            d.tags, d.sync_uid, d.draft,
            coalesce((SELECT sum(dc.quantity) FROM deck_cards dc
                        JOIN deck_categories cat ON cat.id = dc.category_id
                       WHERE dc.deck_id = d.id
                         AND dc.variant = 'theory'
                         AND cat.is_active = 1
                         AND cat.kind IN ('main','commander','maybe')), 0)
       FROM decks d
       LEFT JOIN format_specs fs ON fs.key = d.format_key
       LEFT JOIN cards c ON c.id = d.cover_card_id";

fn deck_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<DeckRow> {
    Ok(DeckRow {
        id: r.get(0)?,
        name: r.get(1)?,
        format_key: r.get(2)?,
        format_name: r.get(3)?,
        description: r.get(4)?,
        cover_card_id: r.get(5)?,
        cover_kind: r.get(6)?,
        cover_artist: r.get(7)?,
        archived: r.get(8)?,
        card_count: r.get(9)?,
        updated_at: r.get(10)?,
        folder_id: r.get(11)?,
        theory_enabled: r.get(12)?,
        last_variant: r.get(13)?,
        last_group_by: r.get(14)?,
        last_sort_by: r.get(15)?,
        // Positional, like every read above it — a column added anywhere but the **end** of
        // `DECK_SELECT`'s list shifts every index after it, silently, into a field of the same
        // SQLite type. New columns go last here for exactly that reason, and this one is the
        // proof: it read 15 on the branch that wrote it, where v12's three did not exist yet,
        // and reading 15 after the merge would have handed a `TEXT` variant to a `bool`.
        //
        // **Every index from here up has moved down by one twice**, which is the same rule read
        // backwards and the reason a removal is as dangerous as an addition. Schema v25 dropped
        // `is_built` from position 8: leaving these numbers alone would have handed `archived`'s
        // `INTEGER` to `card_count` and walked the whole tail off the end. **User schema v43
        // dropped `notes` from position 12** and did it again — and that one is the more
        // dangerous of the two, because `notes` was `TEXT` sitting immediately below three
        // `TEXT` columns (`last_variant`, `last_group_by`, `last_sort_by`), so an index left
        // alone would have handed the deck's remembered tab its grouping and answered a
        // perfectly plausible string at every one of them.
        separate_x_group: r.get(16)?,
        // 17, at the end of the list, for the reason written on the line above it. This one is
        // the second proof of that rule: the branch that wrote it was cut from a head where
        // `separate_x_group` was the last column, and inserting it anywhere but here would have
        // handed an `INTEGER` category id to a `bool` with nothing going red.
        default_category_id: r.get(17)?,
        // 18, at the end of the list, for the reason written two comments up. Third proof of
        // that rule and the cheapest one to have got wrong: `game_key` is TEXT and so is
        // `last_variant` at 13, so a column inserted beside the format — where it *reads* like
        // it belongs — would have handed a deck's variant to its game and back, with both
        // fields still holding a plausible-looking string.
        game_key: r.get(18)?,
        // 19, at the end of the list, for the reason written three comments up — and the
        // fourth proof of that rule, this one from the other side of the trap. `bracket` is an
        // INTEGER and so are `archived` at 8, `card_count` at 9, `updated_at` at 10,
        // `folder_id` at 11, `theory_enabled` at 12, `separate_x_group` at 16 and
        // `default_category_id` at 17: a column inserted beside the deck's other *settings*,
        // where it reads like it belongs, would have handed a bracket to a bool and a pile id
        // to a bracket, with every field still holding a number SQLite is perfectly happy to
        // give back.
        bracket: r.get(19)?,
        // 20, at the end of the named list, for the reason written five comments up — and the
        // fifth proof of that rule. `tokens_open` is a bool over an INTEGER column, which is
        // what `archived` at 8, `theory_enabled` at 12 and `separate_x_group` at 16 are: put
        // beside any of them, where a disclosure's stored state reads like it belongs, it would
        // have swapped a deck's archived flag for whether an area was open and neither field
        // would have looked wrong.
        tokens_open: r.get(20)?,
        // 21 and 22, at the end of the list, for the reason written six comments up — and the
        // sixth and seventh proofs of that rule, this pair the most dangerous yet. Both are
        // `bool` over an `INTEGER` column, and so are `archived` at 8, `theory_enabled` at 12,
        // `separate_x_group` at 16 and `tokens_open` on the line above: a column inserted beside
        // `theory_enabled`, **where it reads like it belongs and where these two fields are
        // declared on the struct**, would have handed the theory switch to the theory mark and
        // the mark to the X group, with every field still holding a `0` or a `1` that `bool`
        // accepts without complaint. The declaration order and the read order are two different
        // things, and only this one is load-bearing.
        theory_mark_exact: r.get(21)?,
        theory_mark_name: r.get(22)?,
        // 23, at the end of the list, for the reason written seven comments up — and the
        // eighth proof of it. Schema v39's third tier is a `bool` over an `INTEGER` column like
        // the pair above it, and the trap here is one grain sharper than theirs: the two
        // columns it most reads like it belongs beside are the two it was appended after, and
        // an index that landed on either of them would have swapped one theory mark for another
        // — three fields all holding a `0` or a `1`, all drawn on the same list, and no way to
        // tell from the row which switch the reader had actually moved.
        theory_mark_unplanned: r.get(23)?,
        // 24, at the end of the list, for the reason written eight comments up — and the ninth
        // proof of it, this one sharper than v39's was. Schema v40's kind is a `bool` over an
        // `INTEGER` column like the four before it, and the column it most reads like a
        // neighbour of is `theory_enabled` at 12 — which is the **other half of the same pair**.
        // An index that landed there would not merely swap two switches, it would hand a deck's
        // kind to its own opposite: a virtual deck read as a theory deck and back, both fields
        // still holding a `0` or a `1`, and the three kinds this pair spells all still looking
        // like answers.
        virtual_only: r.get(24)?,
        // 25, at the end of the list, for the reason written nine comments up — and the tenth
        // proof of it. Schema v42's disclosure is a `bool` over an `INTEGER` column like the
        // five before it, and the one it most reads like a neighbour of is `tokens_open` at 20
        // — the *other* disclosure on this row, the two of them a pair of bands in one editor.
        // An index that landed there would swap which area the reader had open for which other
        // area they had open, both fields still holding a `0` or a `1`, and the two switches
        // still looking like answers. **The declaration order is no help here either**: this
        // field is declared beside `tokens_open` on the struct and read five columns away
        // from it, which is the theory-mark pair's own note read one column further.
        stats_open: r.get(25)?,
        // 26, at the end of the list, for the reason written ten comments up — and the eleventh
        // proof of it, with the previous two read together. User schema v43's disclosure is the
        // **third** `bool` over an `INTEGER` column that says whether a band in this one editor
        // is open, and the other two are at 20 and 25: an index that landed on either would
        // swap which band the reader had open for which other band they had open, all three
        // fields holding a `0` or a `1` and all three still looking like answers. The
        // declaration order is no help for the same reason it is none one line up — the three
        // are declared in a run on the struct and read 20, 25, 26.
        //
        // ⚠️ **And this is the read v43 could most easily have got wrong in the other
        // direction.** The same rung *dropped* a column out of the middle of this list, so
        // appending here without pulling the fourteen reads above it down by one would have
        // left `notes_open` reading `stats_open`'s column and every field between
        // `theory_enabled` and `stats_open` reading its neighbour's — a whole-row shear that
        // types out perfectly, because the shifted pairs are TEXT-onto-TEXT and INTEGER-onto-
        // INTEGER all the way up.
        notes_open: r.get(26)?,
        // 27 — `token_stack`'s slot, which user schema v52 handed to `token_mode` rather than
        // appending it, so that not one index on this row had to move. **The type changed under
        // the position**: v47's switch was a `bool` over an `INTEGER`, and this is a `TEXT`
        // word — so the trap is now the TEXT neighbour one along, `managed_wishlist_mode` at 28,
        // where a crossed read would swap a deck's token mode for its wishlist mode and both
        // would still read as words. The two vocabularies do not overlap, which is what the
        // camelCase test's fixture leans on to tell them apart.
        token_mode: r.get(27)?,
        // 28, at the end of the named list, same rule — the managed-wishlist mode (schema v49
        // re-added it as TEXT at the same position v48's switch held), read leniently.
        managed_wishlist: crate::managed_wishlist::read_mode(r.get::<_, String>(28)?),
        // 29, at the end of the named list, same rule — user schema v51's rail index. An
        // `INTEGER` like `bracket` at 19 and `default_category_id` at 17, so a crossed read would
        // hand the pile's slot to a bracket and type out perfectly; only the position tells them
        // apart.
        token_rail_index: r.get(29)?,
        // 30, at the end of the named list, same rule — user schema v56's Mana curve split. A
        // `bool` over an `INTEGER` like the three disclosures at 20, 25 and 26, and the trap is
        // theirs read once more: a crossed index would hand the split to a band's open state and
        // both fields would still hold a `0` or a `1`.
        curve_creatures: r.get(30)?,
        // 31, at the end of the named list, same rule — user schema v57's managed-wishlist tokens
        // switch. Another `bool` over an `INTEGER`, and the column it most reads like a neighbour
        // of is `managed_wishlist_mode` at 28 — a TEXT, so a crossed read there fails loudly; the
        // silent trap is `curve_creatures` one to the left, where a crossed index would file a
        // deck's tokens because the reader split a chart.
        managed_wishlist_tokens: r.get(31)?,
        // 32, at the end of the named list, same rule — user schema v58's To-do band disclosure.
        // A `bool` over an `INTEGER` like the two before it, and the silent trap is its twin
        // `notes_open` at 26: the fourth disclosure of one editor, and a crossed index would open
        // the Notes band where the reader pressed To-do, both fields still holding a `0` or a
        // `1`. The checklist beside it in the table is deliberately not read at all.
        todos_open: r.get(32)?,
        // 33, at the end of the named list, same rule — user schema v62's deck tags. A `TEXT`
        // like the words at 13 to 15, 18, 27 and 28, and a crossed index here is the quiet kind:
        // `read_tags` answers *no tags* for any text that is not a JSON array, so a variant or a
        // mode read by mistake would draw an untagged deck rather than fail.
        // `deck_tags_round_trip_tidy_audit_and_undo` reads a tagged deck back through this.
        //
        // **Through `get_ref`, never `get::<_, String>`**, which is `read_tags`' leniency carried
        // down to the storage class: the column syncs, and a value that is not text at all must
        // read as no tags rather than fail the row — and with it every deck on the page.
        tags: read_tags(r.get_ref(33)?.as_str().unwrap_or_default()),
        // 34, at the end of the list, same rule — and a `TEXT` like `tags` at 33 beside it, so a
        // crossed pair would hand a JSON array to a share key and back with nothing going red.
        sync_uid: r.get(34)?,
        // 35, at the end of the list, same rule — user schema v69's draft flag, a `bool` over an
        // `INTEGER` like `archived` at 8: a crossed read would hide an archived deck from the
        // gallery as a draft, or answer a draft as merely archived, both still a `0` or a `1`.
        draft: r.get(35)?,
        // 36, at the end of the list, same rule — and an `INTEGER` like `card_count` at 9, the
        // number it mirrors, so a crossed read would put the plan's size in the Actual caption
        // with nothing going red (issue #1673).
        theory_card_count: r.get(36)?,
    })
}

/// One deck, or nothing. Every write that returns a `DeckRow` ends here, so the row the
/// caller gets back is the row the gallery would have read.
pub(crate) fn read_deck(conn: &Connection, id: i64) -> Result<Option<DeckRow>, String> {
    conn.query_row(
        &format!("{DECK_SELECT} WHERE d.id = ?1"),
        params![id],
        deck_row,
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// What a `collection_folders` row standing for a deck carries in its `kind` column —
/// [`crate::schema::COLLECTION_FOLDER_KINDS`]`[1]`, by index rather than by spelling so the
/// word here and the word the CHECK allows cannot drift.
const DECK_GROUP_KIND: &str = crate::schema::COLLECTION_FOLDER_KINDS[1];

/// And the holding area's kind, `[2]` — the single folder copies go to when they leave the
/// collection without leaving the database.
const REMOVED_GROUP_KIND: &str = crate::schema::COLLECTION_FOLDER_KINDS[2];

/// Is this deck one the reader tracks without owning? See `decks.virtual_only`.
///
/// **The fact, and never the conclusion** — this crate's own boundary, and the reason this is a
/// `bool` rather than a `Result<(), String>` that refuses. Every caller is a *different* refusal:
/// `deck_missing`, `deck_pull`, `deck_quick_add`, `collection_alloc`, `deck_theory` and
/// [`missing_to_wishlist`] all answer [`VIRTUAL_HOLDS_NOTHING`] where they are pointed at one,
/// and a helper that raised on their behalf would be a helper that could not be asked the
/// question for any other purpose. [`deck_group`] is the neighbour that makes the same choice
/// for the same reason, at length.
///
/// **A missing deck answers `false`, and that is deliberate.** Nothing here is a fence against a
/// stale id: every caller of this either writes the deck (and gets [`GONE`] from its own
/// statement) or reads it (and gets an empty answer), so raising here would put a second,
/// differently-worded refusal in front of a state each of them already handles — and it would be
/// the *first* thing a caller said about a deck that is not there, which is the wrong sentence.
///
/// **`query_row` over `deck_group`'s `optional()` shape** for that reason: `unwrap_or(false)`
/// where the row is gone, rather than an `Option` every one of six call sites would then have to
/// collapse the same way.
pub(crate) fn is_virtual(conn: &Connection, deck_id: i64) -> Result<bool, String> {
    conn.query_row(
        "SELECT virtual_only FROM decks WHERE id = ?1",
        params![deck_id],
        |r| r.get(0),
    )
    .optional()
    .map(|found| found.unwrap_or(false))
    .map_err(|e| e.to_string())
}

/// The collection group that stands for this deck, or `None`.
///
/// **`Option` rather than a refusal, even though every deck has one.** Schema v25 gave one to
/// every deck that existed and [`create_deck`] and [`duplicate_deck`] give one to every deck
/// made since, so the `None` arm is unreachable through the app — but the caller that needs to
/// ask here is [`delete_deck`], whose whole contract is that deleting something that is not
/// there is a success. A helper that raised there would turn a hand-edited database into a deck
/// the reader can never remove. Answering the fact and letting each caller conclude is the
/// crate's boundary read one module in: [`crate::collection_alloc::collection_to_deck`] takes
/// the same `None` and **refuses** it, in words, because a reader who ticked "put these copies
/// in this deck" must not have them filed at the root instead.
///
/// **`pub(crate)`, and the two copies of it are why.** `collection_alloc` had a private twin of
/// this query — same table, same column, one lookup written twice — carried from the PR that
/// added it. A helper duplicated across modules is a fix that has to be made twice or is made
/// once, so this is the one definition and that one is gone.
///
/// The `kind` fence is redundant against `CHECK ((kind = 'deck') = (deck_id IS NOT NULL))` and
/// is kept from the twin anyway: it costs nothing, and it says at the call site which of the
/// three folder kinds this row can be.
pub(crate) fn deck_group(conn: &Connection, deck_id: i64) -> Result<Option<i64>, String> {
    // Cached: a batch's removals (`crate::deck_apply`) ask it once per card.
    conn.prepare_cached("SELECT id FROM collection_folders WHERE deck_id = ?1 AND kind = ?2")
        .and_then(|mut stmt| {
            stmt.query_row(params![deck_id, DECK_GROUP_KIND], |r| r.get(0))
                .optional()
        })
        .map_err(|e| e.to_string())
}

/// The one holding area `Recently removed`, or `None`.
///
/// **`Option` rather than a refusal, for [`deck_group`]'s reason and not quite its shape.**
/// Schema v25 creates exactly one and a partial unique index makes a second impossible, so
/// `None` is a database somebody has edited by hand. The two callers want opposite answers to
/// that: [`delete_deck`] falls back to the root, because a deck the reader can never delete is
/// worse than cards at the root, and [`release_group_copies`] refuses, because it is the bulk
/// form of [`crate::collection_alloc::deck_to_collection`] and that command refuses. Answering
/// the fact and letting each caller conclude is the crate's boundary read one module in.
fn removed_group(conn: &Connection) -> Result<Option<i64>, String> {
    conn.query_row(
        "SELECT id FROM collection_folders WHERE kind = ?1",
        params![REMOVED_GROUP_KIND],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// What [`release_group_copies`] did.
///
/// Two facts and not one, because its two callers want different halves — and only one of them
/// wants either. [`release_live_copies`], which every bulk press goes through, is emptying a
/// scope rather than reporting on one and discards the whole struct: what those presses tell the
/// reader is the count of `deck_cards` they took, never the copies that moved, and the two
/// differ wherever the group holds fewer than the list claims.
/// [`crate::collection_alloc::deck_to_collection`] is the caller that reads it, and answers a
/// [`crate::collection_alloc::MoveOutcome`] whose `entry_id` is where the copies **landed**, so
/// the reader can be sent to look at them.
///
/// `landed` is `None` when nothing moved, and is the *last* row filed when several did — one
/// press can empty two group rows into the holding area, and the holding area is one folder, so
/// pointing at the last of them points at the pile.
pub(crate) struct Released {
    /// Copies that actually changed folder. `0` is a success — see [`release_group_copies`].
    pub moved: i64,
    /// The `collection_entries` row the last of them landed in, after any merge.
    pub landed: Option<i64>,
}

/// Give back the copies this deck's group holds for one card — up to `quantity` of them — by
/// filing them into `Recently removed`.
///
/// **This is the crate's one copy of that walk, and there were two.**
/// [`crate::collection_alloc::deck_to_collection`] spelled the same backing query and the same
/// greedy loop inline for the single-card cut, and this one was written for the presses that
/// take a whole pile out at once — where the `deck_cards` rows are going by a route of their own
/// and only the copies are left to place. Two implementations of one rule disagree the first
/// time either changes, and this rule decides where a reader's cards are: the cut now calls this
/// and adds the deck-card write and the history row, which is the whole of what it ever had
/// extra. **The bulk presses reach it through [`release_live_copies`]**, which is the same
/// argument one level up — the *loop* over the rows had grown three copies of its own.
/// Called inside the caller's transaction, like [`crate::deck_audit::record`] and for its
/// reason: a rolled-back clear must not have moved a card.
///
/// **The live list only, and the caller is what enforces it.** A theory row is a plan and a plan
/// holds no cards ([`crate::collection_alloc::THEORY_HOLDS_NOTHING`]), so nothing in any folder
/// backs one; this function is never handed one and does not test for it. There are two callers
/// to enforce it and each already knows which list it is holding:
/// [`crate::collection_alloc::deck_to_collection`] refuses a theory row outright, and
/// [`release_live_copies`] — the bulk form, and now the only route the presses that empty a
/// whole pile or a whole list take — returns before it reads anything.
///
/// # It matches the printing and the finish exactly, and the fallback that is gone
///
/// This query had three arms until 2026-09-07: the exact `(card_id, finish)`, then any row in
/// the group with the same `card_id`, then any row sharing an `oracle_id`. The two fallbacks
/// existed to cure a stranding — `deck_swap_printing` and `set_card_finish` rewrite a row's
/// identity and touch no collection table, so an exact match found nothing and the copies stayed
/// filed under a deck that no longer listed them.
///
/// [`release_unclaimed_copies`] cures that at the source now: both commands sweep the group as
/// they finish, so a copy the list does not name is never in it to be stranded. And under the
/// exact grain the fallbacks are a **bug** rather than a safety net — a deck may legitimately
/// list LEA Bolt *and* M10 Bolt with the group holding both, and cutting the LEA line while its
/// own rows come up short would give back M10 copies the M10 line still claims. The second arm
/// is the same bug one axis over, in the finish.
///
/// **The `LEFT JOIN cards` went with them, and an orphan is still releasable** — more so than
/// before. It was there so that a row whose printing has left the corpus could still be found by
/// the exact match while the oracle arm degraded to NULL; with no arm needing an oracle id there
/// is nothing to join to at all, and the deck row and the collection row name the same
/// `card_id`. [`owned_by_printing`]'s reasoning, one function over.
///
/// **Rows are taken oldest first and there may be several**, [`crate::collection_alloc`]'s rule
/// verbatim: one printing can sit in two categories of one deck while the group holds a single
/// row for the grain, so the number here is the *pile's* claim on that row rather than the whole
/// of it. Clamped at what is actually there rather than refused, because the group and the list
/// can disagree — an import writes a list without moving copies — and refusing over a
/// disagreement this write did not cause would leave a pile the reader cannot clear.
///
/// **A deck card with no backing copies just goes away**, which is the answer
/// [issue #209](https://github.com/Msgaihede/mtg-grimoire/issues/209) could not find: a card
/// added from search is an intention to buy, the reader never owned it, and nothing lands on
/// their desk. A `moved` of `0` is that, and is not a failure.
pub(crate) fn release_group_copies(
    tx: &Connection,
    deck_id: i64,
    card_id: &str,
    finish: Option<&str>,
    quantity: i64,
) -> Result<Released, String> {
    let nothing = Released {
        moved: 0,
        landed: None,
    };
    if quantity <= 0 {
        return Ok(nothing);
    }
    // **A deck with no group holds nothing rather than refusing** — `deck_to_collection`'s own
    // asymmetry: only the other direction *needs* somewhere to put copies, and a reader must
    // always be able to empty a pile or cut a card.
    let Some(group) = deck_group(tx, deck_id)? else {
        return Ok(nothing);
    };
    // The finish the deck row plays, in the collection's spelling, and every word a copy of it may
    // carry — [`entry_finish`] and [`entry_spellings`]. A row that said nothing about a printing
    // sold only in foil is backed by its foil copies (and by a `nonfoil` row a writer mislabelled
    // it with); it was matched against `nonfoil` alone until 2026-09-27, found nothing, and a cut
    // left the foil copy filed under a deck that no longer listed the card.
    let finishes = printing_finishes(tx, card_id)?;
    let played = entry_finish(finish, finishes.as_deref());
    let [said, legacy] = entry_spellings(&played, finishes.as_deref());
    let backing: Vec<(i64, i64)> = tx
        .prepare(
            "SELECT id, quantity FROM collection_entries
              WHERE folder_id = ?1 AND card_id = ?2 AND finish IN (?3, ?4)
              ORDER BY id",
        )
        .and_then(|mut s| {
            s.query_map(params![group, card_id, said, legacy], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?
            .collect()
        })
        .map_err(|e| e.to_string())?;
    if backing.is_empty() {
        return Ok(nothing);
    }
    // Resolved only when there is something to file, so a hand-edited database missing the
    // folder still lets a pile of cards nobody owned be cleared.
    let removed =
        removed_group(tx)?.ok_or_else(|| crate::collection_alloc::NO_REMOVED_FOLDER.to_owned())?;
    let mut moved = 0i64;
    let mut landed = None;
    for (id, held) in backing {
        if moved == quantity {
            break;
        }
        let take = held.min(quantity - moved);
        landed = Some(crate::collection_folders::take_copies(
            tx,
            id,
            take,
            Some(removed),
        )?);
        moved += take;
    }
    Ok(Released { moved, landed })
}

/// Give back every copy this deck's group holds behind a whole set of `live` rows — one pile of
/// it, or the whole list.
///
/// **This is the bulk half of [`release_group_copies`], and it was written three times before it
/// was written once.** [`clear_category`] empties one pile, [`clear_variant`] empties a list,
/// [`crate::deck_meta::delete_category`]'s cascade arm takes a pile away with its category, and
/// each of them spelled out the same six lines: read `card_id`, `finish` and `quantity` from the
/// rows about to go, then call [`release_group_copies`] once per row. The fourth site is
/// [`crate::import::commit_import`]'s `replace` branch, and it is the one that *forgot* —
/// [issue #336](https://github.com/Msgaihede/mtg-grimoire/issues/336): the identical DELETE with
/// no release beside it, so importing over a live list left every copy the reader owns filed
/// under a deck with no row for it. A rule written down four times is a rule three of the copies
/// will not have, so the loop lives here now and the fourth site calls it like the other three.
///
/// **The `live` fence moved in here with it.** Every call site used to ask `variant == LIVE`
/// itself, which is a question each of them could get right and a fifth could forget; asking it
/// once, at the one place that would do the moving, is what makes forgetting it impossible. A
/// plan holds no cards ([`crate::collection_alloc::THEORY_HOLDS_NOTHING`]), so nothing in any
/// folder backs a `theory` row — which is why `theory` is **a loop that never runs** rather than
/// a refusal. The refusal is right one card at a time, where a caller asked for a move and must
/// be told it cannot have one; here nothing was asked for, and there is simply nothing to give
/// back.
///
/// **`category_id` of `None` is the whole variant and `Some(id)` is one pile**, and that single
/// argument is the entire difference between the pile clear and the list clear. It is why one
/// helper covers both: the scope is the caller's business and the release is not.
///
/// **Read before the caller's DELETE and inside the caller's transaction**, which is
/// [`crate::deck_audit::record`]'s contract and holds for its reason twice over. Before, because
/// the `deck_cards` rows *are* the statement of which printings and how many — a release run
/// against an already-emptied pile reads nothing and moves nothing, and fails silently while
/// doing it. Inside, because a clear that fails half way must have moved no card: the list and
/// the custody go together or neither goes.
///
/// **`ORDER BY id`, oldest row first**, so a printing filed in two categories of one list gives
/// its copies back in a defined order — [`release_group_copies`] clamps each row's claim at what
/// the group actually holds, so which row is served first decides which one comes up short when
/// the group holds fewer copies than the list claims.
///
/// **`delete_category`'s call carries a `deck_id` its own query did not**, and that is a
/// redundancy rather than a narrowing: it reads the category out of `deck_categories` two dozen
/// lines above precisely to learn which deck it belongs to, so the extra predicate can only ever
/// be true for the rows the `category_id` alone already selected.
///
/// # A release writes `collection_entries` and its callers still take plain `with_write`
///
/// Every command wrapper in this crate carries a line saying which write lock it took and why,
/// and the ones that reach this function used to say "a deck write moves nothing the reader
/// owns" — a sentence that reads false the moment you know this function exists. The *lock* they
/// chose is still right; only the sentence was wrong, and this is the argument, written once
/// here rather than five times over there.
///
/// [`crate::collection_source::with_write_owned`] is [`crate::sync::with_write`] plus
/// [`crate::index::lifecycle::invalidate_owned`], and the **only** thing that rebuild answers is
/// the facet index's `owned` dimension. That dimension is
/// [`crate::collection_source::owned_rowids`] — the `cards` rowid of every distinct `card_id` in
/// `collection_entries`, driven from the collection with a `CROSS JOIN` (see its doc) — which
/// names no folder anywhere and cannot: it is the set of *cards* the reader owns a copy of,
/// somewhere. A release re-files rows **between folders**, and where the destination already
/// holds the grain it folds two rows into one; but a fold always leaves a row naming that
/// `card_id` in the destination, so the set that query answers is the set it answered before.
/// Nothing enters or leaves ownership, and an `owned` rebuild would read the whole collection to
/// arrive at the answer it already had.
///
/// `collection_folders::collection_folder_delete` reaches this same conclusion from a
/// different write, in the same words, and is the precedent rather than a coincidence: a command
/// that moves rows between folders and folds some of them away, taking plain `with_write`, is a
/// pattern this crate already has. [`crate::collection_alloc::collection_to_deck`] and
/// [`crate::collection_alloc::deck_to_collection`] remain the pair the wrappers point at as
/// taking `with_write_owned` — their own doc says why — and nothing here changes that.
pub(crate) fn release_live_copies(
    tx: &Connection,
    deck_id: i64,
    variant: &str,
    category_id: Option<i64>,
) -> Result<(), String> {
    if variant != LIVE {
        return Ok(());
    }
    let held: Vec<(String, Option<String>, i64)> = tx
        .prepare(
            "SELECT card_id, finish, quantity FROM deck_cards
              WHERE deck_id = ?1 AND variant = ?2
                AND (?3 IS NULL OR category_id = ?3)
              ORDER BY id",
        )
        .and_then(|mut s| {
            s.query_map(params![deck_id, variant, category_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect()
        })
        .map_err(|e| e.to_string())?;
    for (card_id, finish, quantity) in held {
        release_group_copies(tx, deck_id, &card_id, finish.as_deref(), quantity)?;
    }
    Ok(())
}

/// Give back every copy this deck's group holds that its live list does not claim at
/// `(card_id, finish)` — the finish each side plays, [`entry_finish`], so an unsaid row of a
/// printing sold only in foil claims the foil copies behind it.
///
/// **This is the function that makes the exact grain a rule rather than a report.**
/// [`owned_by_printing`] narrowed the count to the printing the list names; on its own that
/// leaves a hole, because two commands rewrite a live row's *identity* and touch no collection
/// table — [`swap_printing`] and [`set_card_finish`]. After *Use this printing* the group still
/// holds the old printing's row, which the new count attributes to nothing and which
/// [`crate::deck_pull::CANDIDATE_SQL`] cannot offer back: it excludes every `kind = 'deck'`
/// folder, this deck's own included. The reader would be looking at a line reading *4 missing*
/// with its four copies filed under that very deck and no press anywhere that reaches them.
///
/// So the copies leave, for `Recently removed` — which `CANDIDATE_SQL` ranks **second**, after
/// the root and before the reader's own folders. The state is not merely correct, it is one the
/// next press of `Import missing cards from collection…` can act on.
///
/// **"Claimed" is every live `deck_cards` row, switched-off piles included**, and reading that
/// the other way would be destructive. [`attribute_owned`] hands an inactive pile no copies, so
/// it is tempting to treat its rows as claiming nothing — but then flipping a category off would
/// evict that pile's cards from the deck, turning a display switch into a press that moves
/// cardboard. Custody follows what the list **names**; the switch decides only what is counted.
/// [`release_live_copies`] already works this way — it filters by `category_id` and never by
/// `category_active`.
///
/// **A sweep rather than a targeted release, because a swap can fold.** `swap_printing` onto a
/// printing the deck already lists merges two rows into one ([`SwapResult::folded`]), so the
/// quantity a targeted [`release_group_copies`] would need is a function of the fold. Reading the
/// finished list against the group answers the plain case and the folded one with one query.
///
/// **The plan's rows claim too, and a copy both lists name is one copy**
/// ([issue #1112](https://github.com/Msgaihede/mtg-grimoire/issues/1112)). Switching the plan on
/// moves the live list into it and leaves every copy in the group
/// (`enabling_theory_leaves_the_copies_in_the_decks_group`), so a sweep that read the live list
/// alone found the whole box unclaimed: one Sol Ring added to the empty Actual list and swapped
/// to another printing filed the other fifty-nine cards into `Recently removed`, and no undo
/// brings them back. Each key's claim is therefore the **larger** of the two lists' — not their
/// sum, because the Actual list is the part of the plan that is sleeved and a Bolt in both is
/// one Bolt in the box. **Read whether the switch is on or off**, the switched-off pile's
/// argument above one level up: switching the plan off hides a tab and keeps its rows
/// (`disabling_theory_keeps_the_rows`), and a display switch that turned the next swap into an
/// eviction would be the same destructive reading.
///
/// **The `live` fence is here rather than in the callers**, [`release_live_copies`]' rule: a plan
/// holds no cards ([`crate::collection_alloc::THEORY_HOLDS_NOTHING`]), so `theory` is a loop that
/// never runs, and a rule written down twice is a rule one copy will not have. A plan's rows are
/// claims on what the group *keeps*; a press on the plan still rewrites nothing the box holds.
///
/// A deck with no group holds nothing rather than refusing, and `Recently removed` is resolved
/// only once there is something to file — both [`release_group_copies`]' asymmetries, so the two
/// behave alike on a hand-edited database.
///
/// Called inside the caller's transaction, [`crate::deck_audit::record`]'s contract: a rolled-back
/// swap must not have moved a card.
pub(crate) fn release_unclaimed_copies(
    tx: &Connection,
    deck_id: i64,
    variant: &str,
) -> Result<(), String> {
    if variant != LIVE {
        return Ok(());
    }
    sweep_group(tx, deck_id, &[LIVE, THEORY])
}

/// Give back the copies of one printing and finish that the **live** list stopped claiming
/// because a write just took `displaced` copies of it off the list — a stepper step down, a swap,
/// a split or a finish change.
///
/// **Why the sweep is not enough** ([issue #1494](https://github.com/Msgaihede/mtg-grimoire/issues/1494)).
/// [`release_unclaimed_copies`] keeps every copy the plan still names, issue #1112's rule, and
/// that rule is right for the deck as a whole: switching the plan on empties the Actual list and
/// leaves the box where it was, so a sweep that ignored the plan would evict the box on the next
/// swap. But a swap on a deck that keeps a plan then leaves the **old printing's copy in the
/// group** whenever the plan still lists that printing — and it nearly always does, because the
/// plan is the list the Actual one was built from. The reader swapped a Face Yourself to a foil
/// printing, pulled the new copy in, and found two copies filed under a deck that lists one: the
/// old copy was held back by the plan, claimed by no row they could see. A cut
/// ([`crate::collection_alloc::deck_to_collection`]) never asked the plan — it gives back what it
/// took off the live list — so the two kinds of removal disagreed about where the cardboard goes.
///
/// So the copies that leave are **the ones this write displaced and nothing more**: at most
/// `displaced`, and never one the live list still claims at this `(card_id, finish)` grain after
/// the write — another pile listing the same printing keeps its copies, and a finish change on a
/// printing sold only in foil (an unsaid row and a `foil` row play the same copy,
/// [`entry_finish`]) displaces nothing. Every other copy in the group is still the sweep's to
/// judge, with the plan's claims, so issue #1112's eviction cannot come back through here.
///
/// **The cut is a caller too** ([issue #1536](https://github.com/Msgaihede/mtg-grimoire/issues/1536)).
/// [`crate::collection_alloc::deck_to_collection`] — the press the editor sends every live step
/// down through — released up to the cut quantity through [`release_group_copies`], which clamps
/// only at what the group holds. On a line the folder backs only in part (4 listed, 2 held) a
/// step down filed an owned copy although the copy that was cut was one the reader never had,
/// and cutting a Main row whose one copy the Sideboard still names took that copy out. It calls
/// this now, after its `deck_cards` write, so the two kinds of removal agree whatever the
/// folder holds.
///
/// The answer is [`release_group_copies`]' [`Released`] — what moved and where it landed, the
/// two facts that cut reports — and nothing when the clamp left nothing to take.
///
/// The `live` fence is here for [`release_unclaimed_copies`]' reason: a plan holds no cards.
/// Called inside the caller's transaction, **after** the `deck_cards` write, so the claim it reads
/// is the finished list's.
pub(crate) fn release_displaced_copies(
    tx: &Connection,
    deck_id: i64,
    variant: &str,
    card_id: &str,
    finish: Option<&str>,
    displaced: i64,
) -> Result<Released, String> {
    let nothing = Released {
        moved: 0,
        landed: None,
    };
    if variant != LIVE || displaced <= 0 {
        return Ok(nothing);
    }
    let Some(group) = deck_group(tx, deck_id)? else {
        return Ok(nothing);
    };
    let finishes = printing_finishes(tx, card_id)?;
    let played = entry_finish(finish, finishes.as_deref());
    // What the finished live list still claims of this grain — every row of the printing whose
    // played finish is this one, switched-off piles included (the sweep's rule: custody follows
    // what the list names).
    // Both cached, for `printing_finishes`' reason.
    let rows: Vec<(Option<String>, i64)> = tx
        .prepare_cached(
            "SELECT finish, quantity FROM deck_cards
              WHERE deck_id = ?1 AND variant = ?2 AND card_id = ?3",
        )
        .and_then(|mut s| {
            s.query_map(params![deck_id, LIVE, card_id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?
            .collect()
        })
        .map_err(|e| e.to_string())?;
    let still_claimed: i64 = rows
        .into_iter()
        .filter(|(stored, _)| entry_finish(stored.as_deref(), finishes.as_deref()) == played)
        .map(|(_, quantity)| quantity)
        .sum();
    let [said, legacy] = entry_spellings(&played, finishes.as_deref());
    let held: i64 = tx
        .prepare_cached(
            "SELECT coalesce(sum(quantity), 0) FROM collection_entries
              WHERE folder_id = ?1 AND card_id = ?2 AND finish IN (?3, ?4)",
        )
        .and_then(|mut s| s.query_row(params![group, card_id, said, legacy], |r| r.get(0)))
        .map_err(|e| e.to_string())?;
    let take = displaced.min(held - still_claimed);
    if take <= 0 {
        return Ok(nothing);
    }
    release_group_copies(tx, deck_id, card_id, finish, take)
}

/// What the **live** list claims, per `(card_id, played finish)` — [`entry_finish`]'s grain, the
/// one custody is kept at. Read before a write whose effect on the list is not known up front
/// (an undo or a redo, which restores whatever cells its step names), so
/// [`release_dropped_claims`] can tell afterwards what the write took off the list.
pub(crate) fn live_claims(
    tx: &Connection,
    deck_id: i64,
) -> Result<HashMap<(String, String), i64>, String> {
    let rows: Vec<(String, Option<String>, Option<String>, i64)> = tx
        .prepare(
            "SELECT dc.card_id, dc.finish, c.finishes, dc.quantity
               FROM deck_cards dc
               LEFT JOIN cards c ON c.id = dc.card_id
              WHERE dc.deck_id = ?1 AND dc.variant = ?2",
        )
        .and_then(|mut s| {
            s.query_map(params![deck_id, LIVE], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect()
        })
        .map_err(|e| e.to_string())?;
    let mut claims: HashMap<(String, String), i64> = HashMap::new();
    for (card_id, finish, finishes, quantity) in rows {
        let key = (
            card_id,
            entry_finish(finish.as_deref(), finishes.as_deref()),
        );
        *claims.entry(key).or_insert(0) += quantity;
    }
    Ok(claims)
}

/// Give back the copies of every grain whose live claim fell below `before` — a read of
/// [`live_claims`] taken ahead of the write. [`release_displaced_copies`] once per grain the write
/// shrank, so an undo that takes a card off the list sends its copies to `Recently removed` the
/// way the cut it mirrors would (issue #1494), and a grain it grew or left alone moves nothing.
pub(crate) fn release_dropped_claims(
    tx: &Connection,
    deck_id: i64,
    before: &HashMap<(String, String), i64>,
) -> Result<(), String> {
    let after = live_claims(tx, deck_id)?;
    for ((card_id, finish), was) in before {
        let now = after
            .get(&(card_id.clone(), finish.clone()))
            .copied()
            .unwrap_or(0);
        if now < *was {
            release_displaced_copies(tx, deck_id, LIVE, card_id, Some(finish), was - now)?;
        }
    }
    Ok(())
}

/// [`release_unclaimed_copies`]' sweep, with the lists whose rows claim named by the caller.
///
/// **Two callers and two answers.** A swap, a split or a finish change keeps what either list
/// names (`[LIVE, THEORY]`). Becoming Virtual empties the group outright and then drops it, so
/// there the plan must claim nothing (`[LIVE]`): [`release_live_copies`] gives back only what the
/// live list claims, and a copy the plan kept back would be left in a group about to be deleted —
/// scattered to the root by `ON DELETE SET NULL`. A plan can outlive its switch, so the switch
/// being forced off on the way in is no guarantee its rows are gone.
fn sweep_group(tx: &Connection, deck_id: i64, claimants: &[&str]) -> Result<(), String> {
    let Some(group) = deck_group(tx, deck_id)? else {
        return Ok(());
    };

    // What the list names, at the grain custody is now kept at — **both sides keyed on the finish
    // each row plays**, [`entry_finish`]. The deck row's NULL used to be resolved to `nonfoil` in
    // SQL, which made the foil copy an unsaid row of a foil-only printing stands for read as
    // unclaimed: the next swap or finish change anywhere in the deck filed it into `Recently
    // removed`. The printing's finishes ride a `LEFT JOIN`, so an orphan keeps its own spelling.
    //
    // Summed within a list and maxed across them — issue #1112's rule, on the doc above: the
    // Actual list is the sleeved part of the plan, so a printing in both is claimed once, at the
    // larger count.
    let mut claimed: HashMap<(String, String), i64> = HashMap::new();
    for list in claimants {
        let mut wants: HashMap<(String, String), i64> = HashMap::new();
        let listed: Vec<(String, Option<String>, Option<String>, i64)> = tx
            .prepare(
                "SELECT dc.card_id, dc.finish, c.finishes, sum(dc.quantity)
                   FROM deck_cards dc
                   LEFT JOIN cards c ON c.id = dc.card_id
                  WHERE dc.deck_id = ?1 AND dc.variant = ?2
                  GROUP BY dc.card_id, dc.finish",
            )
            .and_then(|mut s| {
                s.query_map(params![deck_id, list], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })?
                .collect()
            })
            .map_err(|e| e.to_string())?;
        for (card_id, finish, finishes, quantity) in listed {
            let key = (
                card_id,
                entry_finish(finish.as_deref(), finishes.as_deref()),
            );
            *wants.entry(key).or_insert(0) += quantity;
        }
        for (key, want) in wants {
            let claim = claimed.entry(key).or_insert(0);
            *claim = (*claim).max(want);
        }
    }

    // The group's rows folded onto the same key, in the statement's order — a `nonfoil` row and a
    // `foil` row of one foil-only printing are one key here, so their surplus is one number. The
    // printing's finishes are kept beside each key for [`entry_spellings`], which is how the walk
    // below finds both kinds of row again.
    let mut held: Vec<((String, String), i64, Option<String>)> = Vec::new();
    let mut at: HashMap<(String, String), usize> = HashMap::new();
    let rows: Vec<(String, String, Option<String>, i64)> = tx
        .prepare(
            "SELECT e.card_id, e.finish, c.finishes, sum(e.quantity)
               FROM collection_entries e
               LEFT JOIN cards c ON c.id = e.card_id
              WHERE e.folder_id = ?1
              GROUP BY e.card_id, e.finish",
        )
        .and_then(|mut s| {
            s.query_map(params![group], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect()
        })
        .map_err(|e| e.to_string())?;
    for (card_id, finish, finishes, quantity) in rows {
        let key = (card_id, entry_finish(Some(&finish), finishes.as_deref()));
        match at.get(&key).copied() {
            Some(i) => held[i].1 += quantity,
            None => {
                at.insert(key.clone(), held.len());
                held.push((key, quantity, finishes));
            }
        }
    }

    for ((card_id, finish), have, finishes) in held {
        let want = claimed
            .get(&(card_id.clone(), finish.clone()))
            .copied()
            .unwrap_or(0);
        let mut surplus = have - want;
        if surplus <= 0 {
            continue;
        }
        // Resolved only when there is something to file — a hand-edited database missing the
        // folder still opens, and a deck with nothing surplus never asks for it.
        let removed = removed_group(tx)?
            .ok_or_else(|| crate::collection_alloc::NO_REMOVED_FOLDER.to_owned())?;
        // Oldest row first — `take_copies`' rule and `release_group_copies`'. `id` is the
        // primary key, so the walk is total. Every spelling of the key, so a surplus split across
        // a `foil` row and a mislabelled `nonfoil` one is walked as one.
        let [said, legacy] = entry_spellings(&finish, finishes.as_deref());
        let rows: Vec<(i64, i64)> = tx
            .prepare(
                "SELECT id, quantity FROM collection_entries
                  WHERE folder_id = ?1 AND card_id = ?2 AND finish IN (?3, ?4)
                  ORDER BY id",
            )
            .and_then(|mut s| {
                s.query_map(params![group, card_id, said, legacy], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })?
                .collect()
            })
            .map_err(|e| e.to_string())?;
        for (id, row_held) in rows {
            if surplus <= 0 {
                break;
            }
            let take = row_held.min(surplus);
            // **The move is `take_copies`' and is not written a second time** —
            // `collection_alloc`'s first rule. It splits the row where the take is partial and
            // folds the travelling half into whatever `Recently removed` already holds at that
            // grain, which `idx_collection_grain` (UNIQUE, `folder_id` included) requires.
            crate::collection_folders::take_copies(tx, id, take, Some(removed))?;
            surplus -= take;
        }
    }
    Ok(())
}

/// Give a deck the group that holds its copies, named after it.
///
/// **Called from inside the caller's transaction**, [`crate::deck_meta::ensure_predefined_categories`]'
/// contract and for its reason: a deck that exists without the row saying where its cards sit is
/// a state nothing downstream expects, so the two commit together or neither does.
///
/// `sort_order` is 0, exactly as schema v25's backfill writes it: a deck's group is not
/// something the reader ordered, and `collection_folders::list_folders` sorts by name within a
/// parent anyway.
///
/// The partial unique index `idx_collection_folder_deck` is what makes a second group for one
/// deck impossible, so this insert is also the assertion that there is at most one.
fn create_deck_group(tx: &Connection, deck_id: i64, name: &str) -> Result<(), String> {
    tx.execute(
        "INSERT INTO collection_folders
             (parent_id, name, kind, deck_id, sort_order, created_at, updated_at)
         VALUES (NULL, ?2, ?3, ?1, 0, unixepoch(), unixepoch())",
        params![deck_id, name, DECK_GROUP_KIND],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Make the deck's group agree with its kind, inside the caller's transaction — the row
/// [`update_deck`]'s kind change makes or deletes, for a write that has put `decks.virtual_only`
/// back without it: [`crate::deck_undo`]'s `Op::Deck`, on an undo or a redo of that press
/// (issue #1113).
///
/// * **Regular with no group** gets one, named after the deck, and **the copies the press into
///   Virtual parked come back into it** ([`reclaim_parked_copies`], issue #1768) — the same as the
///   press out of Virtual does, so Ctrl+Z on an accidental switch to Virtual puts the deck's
///   cardboard back where it was and not only its flag.
/// * **Virtual with a group** loses it, its copies parked first ([`park_deck_group`]) — the press
///   into Virtual's own act. Until issue #1768 a group holding copies was refused here, because
///   nothing recorded where the copies had come from and dropping
///   the row would have scattered them; now the ledger records them, so a redo of the switch to
///   Virtual is the switch, whatever was filed into the deck since.
/// * Anything else already agrees and is left alone, so a step applied twice is still one group.
pub(crate) fn settle_deck_group(tx: &Connection, deck_id: i64) -> Result<(), String> {
    let (name, virtual_only): (String, bool) = tx
        .query_row(
            "SELECT name, virtual_only FROM decks WHERE id = ?1",
            params![deck_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    match (virtual_only, deck_group(tx, deck_id)?) {
        (false, None) => {
            create_deck_group(tx, deck_id, &name)?;
            reclaim_parked_copies(tx, deck_id).map(|_| ())
        }
        (true, Some(_)) => park_deck_group(tx, deck_id),
        _ => Ok(()),
    }
}

/// **Becoming Virtual, for the deck's cardboard: record what the group holds, file it into
/// `Recently removed`, and take the group away** — inside the caller's transaction (issue #1768).
///
/// The filing is [`update_deck`]'s since schema v40, moved here so the press and
/// [`settle_deck_group`] (an undo or a redo of that press) are one act: [`sweep_group`] over the
/// live list, then [`release_live_copies`], which between them empty the group (see the press's
/// own comment for why in that order), then the `DELETE`.
///
/// **What is new is the ledger, written first** — one `deck_parked_copies` row per collection
/// row the group held, at [`crate::schema::COLLECTION_GRAIN`]'s terms minus the folder, with its
/// quantity. `Recently removed` is one shared folder, and a copy filed there folds into whatever
/// already sits at its grain, so once the copies have moved nothing anywhere says which of them
/// were this deck's. The ledger says it, and [`reclaim_parked_copies`] reads it when the deck
/// stops being Virtual: switching a Theory + Actual deck to Virtual by accident and back no longer
/// means assigning every card to it again (issue #1768).
///
/// **Appended, never replaced.** A deck can only be parked again once it has left Virtual, and
/// leaving reclaims and clears — except where it left on another device and the flag arrived by
/// sync, which runs none of this. A replacing write there would forget copies still waiting in
/// `Recently removed`; an appending one remembers both parks, and the reclaim takes each row in
/// turn, clamped at what is actually there.
///
/// A deck with no group has nothing to park and nothing to drop.
pub(crate) fn park_deck_group(tx: &Connection, deck_id: i64) -> Result<(), String> {
    let Some(group) = deck_group(tx, deck_id)? else {
        return Ok(());
    };
    tx.execute(
        "INSERT INTO deck_parked_copies
             (deck_id, card_id, finish, condition, lang, altered, signed, proxy, misprint,
              serial_number, grading, quantity)
         SELECT ?1, card_id, finish, condition, lang, altered, signed, proxy, misprint,
                serial_number, grading, quantity
           FROM collection_entries
          WHERE folder_id = ?2 AND quantity > 0
          ORDER BY id",
        params![deck_id, group],
    )
    .map_err(|e| e.to_string())?;
    sweep_group(tx, deck_id, &[LIVE])?;
    release_live_copies(tx, deck_id, LIVE, None)?;
    tx.execute(
        "DELETE FROM collection_folders WHERE deck_id = ?1 AND kind = ?2",
        params![deck_id, DECK_GROUP_KIND],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// **Ceasing to be Virtual, for the deck's cardboard: take back what [`park_deck_group`] filed
/// into `Recently removed`** — every copy still waiting there, into the deck's group, which the
/// caller has just made. Answers how many copies came back. Inside the caller's transaction.
///
/// **Only from `Recently removed`, and only up to what the ledger says**, so a reclaim can never
/// take a copy that was not this deck's. Each ledger row is matched at the whole grain — the
/// printing, finish, condition, language, the four flags, serial number and grading — and takes
/// the smaller of what it parked and what that grain's row in `Recently removed` still holds: a
/// copy the reader has since filed into a binder or another deck stays where they put it, which
/// is their decision about it and not something an old switch may undo.
///
/// **The ledger is cleared whatever came back**: a row whose copies have gone elsewhere is a
/// record of nothing any more, and one left standing would let a later switch take copies that
/// arrived in `Recently removed` from somewhere else entirely.
///
/// A deck with no group cannot hold anything, and a database with no `Recently removed` (one
/// edited by hand) has nowhere to take from; both answer 0 and leave the ledger alone.
pub(crate) fn reclaim_parked_copies(tx: &Connection, deck_id: i64) -> Result<i64, String> {
    let Some(group) = deck_group(tx, deck_id)? else {
        return Ok(0);
    };
    let Some(removed) = removed_group(tx)? else {
        return Ok(0);
    };
    type Parked = (
        String,
        String,
        String,
        String,
        bool,
        bool,
        bool,
        bool,
        Option<String>,
        Option<String>,
        i64,
    );
    let parked: Vec<Parked> = tx
        .prepare(
            "SELECT card_id, finish, condition, lang, altered, signed, proxy, misprint,
                    serial_number, grading, quantity
               FROM deck_parked_copies WHERE deck_id = ?1 ORDER BY id",
        )
        .and_then(|mut s| {
            s.query_map(params![deck_id], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get(9)?,
                    r.get(10)?,
                ))
            })?
            .collect()
        })
        .map_err(|e| e.to_string())?;
    let mut returned = 0i64;
    for (
        card_id,
        finish,
        condition,
        lang,
        altered,
        signed,
        proxy,
        misprint,
        serial,
        grading,
        want,
    ) in parked
    {
        // At most one row: `idx_collection_grain` is unique on these terms plus the folder.
        let waiting: Option<(i64, i64)> = tx
            .query_row(
                "SELECT id, quantity FROM collection_entries
                  WHERE folder_id = ?1 AND card_id = ?2 AND finish = ?3 AND condition = ?4
                    AND lang = ?5 AND altered = ?6 AND signed = ?7 AND proxy = ?8
                    AND misprint = ?9 AND coalesce(serial_number, '') = coalesce(?10, '')
                    AND coalesce(grading, '') = coalesce(?11, '')",
                params![
                    removed, card_id, finish, condition, lang, altered, signed, proxy, misprint,
                    serial, grading
                ],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let Some((entry, held)) = waiting else {
            continue;
        };
        let take = held.min(want);
        if take <= 0 {
            continue;
        }
        crate::collection_folders::take_copies(tx, entry, take, Some(group))?;
        returned += take;
    }
    forget_parked_copies(tx, deck_id)?;
    Ok(returned)
}

/// Drop a deck's parking ledger. [`reclaim_parked_copies`] ends with it; [`delete_deck`] and
/// [`create_deck_with`] call it too, because `deck_parked_copies.deck_id`'s `ON DELETE CASCADE`
/// only holds on a connection with `PRAGMA foreign_keys` on, and a deck id is a rowid a later
/// deck can be given again.
pub(crate) fn forget_parked_copies(tx: &Connection, deck_id: i64) -> Result<(), String> {
    tx.execute(
        "DELETE FROM deck_parked_copies WHERE deck_id = ?1",
        params![deck_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Make a deck — **the whole of it, in one statement** — and give it its four predefined
/// categories in the same transaction.
///
/// The categories are here because a deck that exists but cannot be filed into anything is a
/// state nothing downstream expects, and the v8 migration only ever seeded these for decks that
/// existed *at* the migration; a deck made afterwards needs the same four rows made for it here.
/// `deck_meta::ensure_predefined_categories` says on its own doc why it takes no transaction of
/// its own — this is the call that supplies one.
///
/// Every column [`DeckInput`] carries is written by the one INSERT, so the deck the user
/// described either exists as they described it or does not exist at all. Two rules hold that
/// statement together and neither is visible from the SQL alone:
///
/// * **No `coalesce` on `folder_id`.** [`update_deck`] wraps every column in one so that an
///   absent patch field means "leave it"; there is nothing here to leave, so a `None` is filed
///   at the root of the tree and means it. [`DeckInput::folder_id`] carries the full contrast.
/// * **`theory_enabled`'s absence is resolved in Rust, not in SQL**, and `virtual_only`'s with
///   it. Both columns are
///   `NOT NULL DEFAULT 0`, so a bound NULL would fail the write outright — and spelling a
///   `coalesce(?n, 0)` to avoid that would put the patch's convention into a statement that
///   deliberately does not use it. `unwrap_or(false)` says the same thing without the echo.
/// * **A Virtual deck gets no group** (schema v40), which is the one thing about this function
///   that is not one statement: [`create_deck_group`] is skipped, because a deck that owns no
///   cardboard has nothing for a `collection_folders` row to hold and every owned readout is
///   0 by the join finding nothing. The `if` is beside that call, with the argument.
/// * **The format is remembered in [`K_LAST_DECK_FORMAT`], here and not at the call sites.**
///   Three things about that line are invisible from it. It writes the **validated** key, so a
///   blank `formatKey` is remembered as [`DEFAULT_FORMAT`] — what the deck actually is, not what
///   the caller failed to say. Its error is **deliberately dropped**: a remembered preference
///   must never cost the reader their deck, which is the exact contrast with the
///   [`crate::deck_audit::record`] two lines below it, `?`-propagated because a deck's history
///   is part of the deck. And it sits **inside the transaction**, so a create that is refused or
///   rolled back remembers nothing. Here rather than at the two call sites because both — the
///   gallery's create dialog, and `useDeckImport`'s import-into-a-new-deck, which is a
///   `deck_create` followed by `deck_import_commit` — come through this function.
///
/// `cover_kind` is absent from the column list on purpose and takes its DDL default,
/// [`COVER_CARD_ART`]; [`DeckInput`] says why the other word cannot be reached from here.
///
/// An ordinary deck — [`create_deck_with`] with `draft` off, which is every caller but
/// [`crate::draft_deck::create`].
pub fn create_deck(conn: &Connection, input: &DeckInput) -> Result<DeckRow, String> {
    create_deck_with(conn, input, false)
}

/// [`create_deck`], with `draft` deciding whether the deck is born an **unsaved draft deck**
/// ([`DeckRow::draft`], user schema v69) — Draft & Packs' **Build deck** is the one caller that
/// passes `true`.
///
/// **The flag is written by the INSERT itself, never by an UPDATE after it.** The capture
/// triggers decide from `NEW` whether a row is a draft's, so a deck inserted ordinary and then
/// flagged would already have announced itself — and every row seeded below it (the predefined
/// piles, the history row) would have been recorded before the flag arrived. Written at birth,
/// the deck and everything made under it in this transaction are a draft's from the first byte.
///
/// **A draft deck does not remember its format** in [`K_LAST_DECK_FORMAT`]: the New deck dialog
/// opens on the format the reader last *chose*, and a drafted pool being built in Limited is not
/// the reader choosing Limited.
pub fn create_deck_with(
    conn: &Connection,
    input: &DeckInput,
    draft: bool,
) -> Result<DeckRow, String> {
    let name = valid_name(&input.name)?;
    let format_key = valid_format(conn, &input.format_key)?;
    let game_key = valid_game(&input.game_key)?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let virtual_only = input.virtual_only.unwrap_or(false);
    let id: i64 = tx
        .query_row(
            // `notes` was here until user schema v43 took the column away. Nothing replaces it:
            // a deck is born with no notes for the reason it is born with no cards, and
            // `deck_notes` is where they go.
            "INSERT INTO decks (name, format_key, game_key, description, cover_card_id,
                                folder_id, theory_enabled, virtual_only, draft,
                                created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, unixepoch(), unixepoch())
             RETURNING id",
            params![
                name,
                format_key,
                game_key,
                input.description,
                input.cover_card_id,
                input.folder_id,
                input.theory_enabled.unwrap_or(false),
                // Schema v40, and `theory_enabled`'s treatment one column along: the column is
                // `NOT NULL DEFAULT 0`, a bound NULL would fail the write outright, and
                // `unwrap_or(false)` says "absent is an ordinary deck" without borrowing the
                // patch's `coalesce` convention into a statement that deliberately does not use
                // it. **Not cross-checked against `theory_enabled` here**, unlike
                // [`update_deck`]: there is nothing to clear on a row that does not exist yet,
                // and a create that silently rewrote one of the two fields it was handed would
                // be answering a question the caller did not ask. See [`DeckInput::virtual_only`].
                virtual_only,
                draft,
            ],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    crate::deck_meta::ensure_predefined_categories(&tx, id, LIVE)?;
    // **And the plan's own four, when the deck is born with one** (user schema v53, issue #561).
    // A pile belongs to one list, so a theory list has its own Commander, Sideboard, Companion
    // and Maybeboard — made here for the reason the live ones are, or the Theory tab would open
    // on a deck whose rules zones do not exist yet. A deck born without a plan gets them when
    // [`update_deck`] switches it on.
    if input.theory_enabled.unwrap_or(false) {
        crate::deck_meta::ensure_predefined_categories(&tx, id, THEORY)?;
    }
    // **And the group its copies sit in — unless there are no copies to sit in it.** For the
    // categories' reason exactly one table over:
    // schema v25 gave one to every deck that already existed, and a deck made afterwards needs
    // the same row made for it here or it is the one deck in the database that can hold nothing.
    //
    // **A virtual deck is that deck on purpose** (schema v40). It owns no cardboard, so a group
    // for it would be a drawer every collection command already refuses to file into — and its
    // *absence* is what makes every owned readout answer 0 with no new branch anywhere, because
    // [`owned_by_printing`] joins `collection_folders` on `deck_id` and finds nothing. The
    // alternative — an empty group nothing may write to — is a row that has to be remembered by
    // every reader instead of by this one `if`.
    if !virtual_only {
        create_deck_group(&tx, id, name)?;
    }
    // A new deck has parked nothing, whatever an older deck that held this id left behind.
    forget_parked_copies(&tx, id)?;
    // The first line of the deck's history, and the one place a `deck` row carries a `from` of
    // null: there was no previous name, because there was no deck. Recorded here rather than
    // left out so that a drawer scrolled to the bottom ends at the deck's own beginning
    // instead of at whatever edit happens to be oldest.
    //
    // **One row, however many fields the deck was born with.** [`update_deck`] writes one per
    // field that moved because each of those is a change to something that already had a value;
    // a create has no `from` side to compare against, and seven lines under one press would read
    // as a deck somebody spent an evening editing. `deck_audit`'s
    // `every_deck_write_leaves_exactly_one_audit_row` counts exactly this one.
    crate::deck_audit::record(
        &tx,
        id,
        crate::deck_audit::DECK_LEVEL,
        crate::deck_audit::DECK,
        None,
        &json!({ "field": "name", "from": null, "to": name }),
        0,
    )?;
    // What the New deck dialog will open on next time. The **validated** key, so a blank
    // `formatKey` is remembered as `DEFAULT_FORMAT` rather than as an empty string; inside the
    // transaction, so a create that rolls back remembers nothing; and the error deliberately
    // dropped, unlike the `?` two lines above — losing a preference is not worth losing a deck
    // over. See this function's doc.
    // A draft deck is not the reader choosing a format — see [`create_deck_with`].
    if !draft {
        let _ = crate::app_meta::set_app_meta(&tx, K_LAST_DECK_FORMAT, format_key);
    }
    tx.commit().map_err(|e| e.to_string())?;
    read_deck(conn, id)?.ok_or_else(|| GONE.to_owned())
}

/// The format the last deck was created in, exactly as [`create_deck`] recorded it — or `None`
/// when no deck has ever been made here.
///
/// **Not validated against `format_specs`, and deliberately not defaulted.** Rust supplies the
/// fact ("this is the key the last created deck carried"); TypeScript draws the conclusions —
/// whether the picker still offers that format, and what to open on instead. That is the
/// crate's own boundary, and it is why this answers an `Option` rather than falling back the way
/// [`crate::marketplace::stored`] does: the fallback the dialog wants is Commander, which is a
/// display decision, while the fallback SQL would supply is [`DEFAULT_FORMAT`], which is the
/// column's default and not anybody's preference. Neither belongs in this answer.
pub fn last_deck_format(conn: &Connection) -> Option<String> {
    crate::app_meta::get_app_meta(conn, K_LAST_DECK_FORMAT)
}

/// One `decks` row as it was before an edit — every column [`DeckPatch`] can reach, read
/// inside the transaction so the `from` side of a history row is the value the UPDATE is
/// actually about to replace.
struct DeckBefore {
    name: String,
    format_key: String,
    game_key: String,
    description: Option<String>,
    cover_card_id: Option<String>,
    cover_kind: String,
    archived: bool,
    folder_id: Option<i64>,
    theory_enabled: bool,
    separate_x_group: bool,
    default_category_id: i64,
    bracket: i64,
    theory_mark_exact: bool,
    theory_mark_name: bool,
    theory_mark_unplanned: bool,
    /// Schema v40's deck kind. **On this struct for two jobs where every other field has one**:
    /// the history row, like all of them, *and* the transition — becoming virtual releases the
    /// deck's copies and drops its group, ceasing to be virtual makes the group again, and
    /// neither can be told from the patch alone. [`update_deck`] compares against this.
    virtual_only: bool,
    /// Schema v49's managed-wishlist mode, for the history row.
    managed_wishlist: String,
    /// User schema v51's rail index, for the history row.
    token_rail_index: i64,
    /// User schema v52's token mode, for the history row.
    token_mode: String,
    /// User schema v57's managed-wishlist tokens switch, for the history row.
    managed_wishlist_tokens: bool,
    /// User schema v62's deck tags, for the history row — through [`read_tags`], so the `from`
    /// side is the list the reader was looking at.
    tags: Vec<String>,
}

/// What a `deck`/`cover` history row records as the cover: the card's id, and the word
/// [`COVER_CUSTOM`] on the one kind of row that can still carry it.
///
/// **The interesting case is now the only one this branch exists for.** Custom covers went on
/// 2026-08-31, so nothing here writes `custom` — but `cover_kind` is a synced field, a device
/// still on the old rung can push a `custom` row onto this one, and the *first* edit made to
/// such a deck is a history line whose `from` side describes what the reader was looking at. A
/// card id there would name the cover the tile had already fallen back to rather than the one
/// that was stored, which is a history that disagrees with the screen.
///
/// The file's path was never written and could not be now: it was a path on one machine, it
/// said nothing a reader wants, and it was not what the change was about.
fn cover_value(kind: &str, cover_card_id: Option<&str>) -> serde_json::Value {
    if kind == COVER_CUSTOM {
        json!(COVER_CUSTOM)
    } else {
        json!(cover_card_id)
    }
}

/// What a patch's two kind flags mean once they have been read as **one** answer — the pair
/// [`update_deck`] binds, in `(theory_enabled, virtual_only)` order.
///
/// # The three kinds are derived from two booleans, and the fourth pair has no meaning
///
/// `0/0` is a regular deck, `1/0` a deck with a plan beside its actual list, `0/1` a Virtual
/// deck the reader tracks without owning cardboard for it (schema v40). `1/1` names none of the
/// three, and there is no fourth kind for it to become: a plan is a list of cards to *acquire*,
/// and a deck that owns nothing has nothing to acquire them into.
///
/// **Enforced here rather than by a `CHECK`, and the schema could not have carried one.**
/// SQLite's `ALTER TABLE … ADD COLUMN` takes no table-level constraint, so the DDL fence would
/// have meant v35's kind of table rebuild for a rule one command can hold — and a constraint
/// failure names the table rather than the mistake, which is `valid_game`'s and
/// `valid_bracket`'s standing argument for every fence in this module.
///
/// # Setting one clears the other, and the clear is a real write
///
/// A patch naming one flag is asking for a *kind*, not for a column, so the other half is
/// written too — which is why this answers two `Option`s rather than passing one through. A
/// deck moving from theory to virtual has both columns move, and both are the reader's edit:
/// [`record_deck_edit`] reads this answer for the same reason the UPDATE binds it, so the
/// drawer records the pair the row actually took rather than the half the caller mentioned.
///
/// # Which half wins a tie, and why it is the harmless one
///
/// A patch that sets **both** to `true` is a caller's bug — every dialog on the other side of
/// the wire sends one kind — but it has to resolve to something, and the answer is
/// theory-and-actual. Becoming virtual is the destructive direction: it files the deck's whole
/// drawer of cardboard into `Recently removed` and takes its group away. Turning a plan on
/// moves rows between two of the deck's own lists and touches nothing the reader owns. An
/// ambiguous press must not be the one that empties a drawer, and the way back from the wrong
/// guess is one press either way.
fn deck_kind(patch: &DeckPatch) -> (Option<bool>, Option<bool>) {
    // `Some(true)` and never `unwrap_or(false)`: absent means "leave it" throughout this struct,
    // so a patch that says nothing about either flag must leave both alone — and a patch that
    // turns one *off* is not asking for a kind at all and clears nothing. Only switching a flag
    // **on** names a kind, because only one of the two can be on.
    if patch.theory_enabled == Some(true) {
        (Some(true), Some(false))
    } else if patch.virtual_only == Some(true) {
        (Some(false), Some(true))
    } else {
        (patch.theory_enabled, patch.virtual_only)
    }
}

/// Apply an edit. Absent fields are left alone (`coalesce(?n, column)`), which is what
/// makes this usable from a form that only sends what it changed — `collection::update_entry`
/// verbatim. Rename, re-format, cover, build, archive and filing all arrive here.
///
/// **One history row per field that actually changed**, which is a narrower rule than "one per
/// call" and a wider one than "one per press". A patch that asks for the value a field already
/// has changed nothing and records nothing — otherwise every Save on an untouched form would
/// fill the drawer with edits nobody made. A patch that changes two fields is two facts, and
/// the `deck` payload names one field: the alternative would be choosing which half of the
/// user's edit is remembered. The editor sends one field at a time, which is why
/// `every_deck_write_leaves_exactly_one_audit_row` counts one here.
pub fn update_deck(conn: &Connection, id: i64, patch: &DeckPatch) -> Result<DeckRow, String> {
    let name = match patch.name.as_deref() {
        Some(n) => Some(valid_name(n)?.to_owned()),
        None => None,
    };
    let format_key = match patch.format_key.as_deref() {
        Some(k) => Some(valid_format(conn, k)?.to_owned()),
        None => None,
    };
    let game_key = match patch.game_key.as_deref() {
        Some(g) => Some(valid_game(g)?.to_owned()),
        None => None,
    };
    // Validated **before the transaction opens**, with the three above it: a refusal here is
    // about the value the caller sent and has nothing to say about the deck, so there is
    // nothing to roll back and no reason to have taken a write lock to find out.
    let bracket = patch.bracket.map(valid_bracket).transpose()?;
    let managed_wishlist = patch
        .managed_wishlist
        .as_deref()
        .map(crate::managed_wishlist::valid_mode)
        .transpose()?;
    let token_mode = patch
        .token_mode
        .as_deref()
        .map(valid_token_mode)
        .transpose()?;
    // Tidied here with the validations, though it refuses nothing: [`clean_tags`]' answer is what
    // is bound, compared and recorded below, `name`'s arrangement. Serialised once, for the bind —
    // `Some("[]")` for an emptied list, which is text and therefore a write, where the `None` of
    // an absent field is the NULL `coalesce` reads as leave-it.
    let tags = patch.tags.as_deref().map(clean_tags);
    let tags_json = tags
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|e| e.to_string())?;
    // **One transaction, because a rename is two writes.** `decks.name` and the name on the
    // `collection_folders` row standing for the deck are one fact stored twice — nothing in the
    // schema keeps them in step — so a rename that committed one and lost the other would leave
    // the folder tree calling a deck something the gallery does not. The theory move below wants
    // the same guarantee for the same reason.
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // Read before write, so the history's `from` side is what this UPDATE is about to replace.
    // Inside the transaction, because a value read outside one could have moved by the time
    // the UPDATE ran and the row would then record a change that never happened.
    let before: DeckBefore = tx
        .query_row(
            "SELECT name, format_key, description, cover_card_id, cover_kind,
                    archived, folder_id, theory_enabled, separate_x_group,
                    default_category_id, game_key, bracket,
                    theory_mark_exact, theory_mark_name, theory_mark_unplanned,
                    virtual_only, managed_wishlist_mode, token_rail_index, token_mode,
                    managed_wishlist_tokens, tags
               FROM decks WHERE id = ?1",
            params![id],
            |r| {
                Ok(DeckBefore {
                    name: r.get(0)?,
                    format_key: r.get(1)?,
                    description: r.get(2)?,
                    cover_card_id: r.get(3)?,
                    cover_kind: r.get(4)?,
                    archived: r.get(5)?,
                    folder_id: r.get(6)?,
                    theory_enabled: r.get(7)?,
                    separate_x_group: r.get(8)?,
                    default_category_id: r.get(9)?,
                    // Last in the list, `DECK_SELECT`'s rule for its own reason: these reads
                    // are positional too, and `game_key` is TEXT like four of the columns
                    // above it.
                    //
                    // **Every index above has moved down by one twice**: schema v25 dropped
                    // `is_built` out of the middle of the list, and user schema v43 dropped
                    // `notes` from position 7. The second is the quieter of the two — `notes`
                    // was `Option<String>` and so are `description` at 2 and `cover_card_id`
                    // at 3, so an index left alone would have recorded a history row comparing
                    // the deck's blurb against its cover and reported a change that never
                    // happened.
                    game_key: r.get(10)?,
                    // 11, at the end, same rule. `bracket` is an INTEGER and so are `archived`
                    // at 5, `folder_id` at 6, `theory_enabled` at 7, `separate_x_group` at 8
                    // and `default_category_id` at 9 — five columns any one of which would take
                    // a bracket without complaint.
                    bracket: r.get(11)?,
                    // 12, 13 and 14, at the end, same rule — and the trio with the least
                    // standing
                    // between it and a silent swap, `deck_row`'s note one screen up: all three
                    // are
                    // `bool` over `INTEGER`, and so are `archived` at 5, `theory_enabled` at 7
                    // and `separate_x_group` at 8. A crossed pair here would not fail, it would
                    // record a history row saying the reader turned a *different* mark on —
                    // which, now that there are three of them drawn side by side on one list,
                    // is a lie the reader is in the best possible position to be confused by.
                    theory_mark_exact: r.get(12)?,
                    theory_mark_name: r.get(13)?,
                    theory_mark_unplanned: r.get(14)?,
                    // 15, at the end, same rule — and the one read on this list where a
                    // crossed index costs more than a wrong history row. This value decides
                    // whether the transition below **files a drawer of the reader's cardboard
                    // into `Recently removed` and deletes the deck's group**, so an index that
                    // landed on `theory_enabled` at 7 would make a deck's copies move because
                    // the reader switched their plan on. Seven `bool`-over-`INTEGER` columns
                    // are in this SELECT — `archived`, `theory_enabled`, `separate_x_group`,
                    // the three marks and this one — and only the position tells them apart.
                    virtual_only: r.get(15)?,
                    // 16, at the end, same rule.
                    managed_wishlist: crate::managed_wishlist::read_mode(r.get::<_, String>(16)?),
                    // 17, at the end, same rule — an INTEGER like `bracket` at 11 and
                    // `default_category_id` at 9, so a crossed index records a move that never
                    // happened.
                    token_rail_index: r.get(17)?,
                    // 18, at the end, same rule — TEXT like `managed_wishlist` at 16, so a
                    // crossed index records one mode moving where the other did.
                    token_mode: r.get(18)?,
                    // 19, at the end, same rule — a `bool` over an `INTEGER` like the eight
                    // above it, so a crossed index records the wrong switch moving.
                    managed_wishlist_tokens: r.get(19)?,
                    // 20, at the end, same rule — user schema v62's deck tags, read as
                    // `deck_row` reads them. TEXT like eight of the columns above it, and
                    // `read_tags` answers an empty list for any of them: a crossed index would
                    // record every first tag as added to a deck that had none.
                    tags: read_tags(r.get_ref(20)?.as_str().unwrap_or_default()),
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| GONE.to_owned())?;
    // The undo step's "before", read whole rather than rebuilt from [`DeckBefore`] — that
    // struct carries only the columns the *history* compares and this needs every column a
    // step may write (`deck_undo::DECK_FIELDS`).
    // `last_variant` is the one that makes the difference rather than a completeness argument:
    // the theory arm below moves it to `theory`, and it is not on `DeckBefore` at all.
    let row_before = crate::deck_undo::read_deck_row(&tx, id)?;
    // **The fence the DDL cannot hold.** `default_category_id` carries no foreign key — `0`
    // means Auto and a `REFERENCES` clause cannot be added to a column whose default is not
    // NULL — so this is where "a deck's default pile is a pile of *that* deck" actually lives,
    // exactly as [`category_of_deck`] is where the same rule lives for every card write. The
    // name it hands back is what the history row below quotes, so the check costs no second
    // query. `Some(0)` is Auto and names no category, so it is not asked about.
    //
    // **And of the live list** (user schema v53): the setting is one per deck and Deck settings
    // offers the Actual list's piles, so a theory pile is refused here in the fence's own words.
    // On the Theory tab the editor resolves the default by the live pile's *name* among the
    // plan's piles — a conclusion drawn in TypeScript, from a fact that has to be a live pile for
    // the name to mean the same thing on every device.
    let default_category_name = match patch.default_category_id.filter(|c| *c != AUTO_CATEGORY) {
        Some(category_id) => Some(category_of_deck(&tx, id, LIVE, category_id)?),
        None => None,
    };
    // **The kind is a pair, and it is resolved into one before a single value is bound.** See
    // [`deck_kind`] for the whole of the rule and for which half wins a tie; what matters here
    // is the *place*. Adjusting the bound values is the only arrangement in which the row can
    // never be observed at `1/1` — not by a trigger, not by a read inside this transaction, and
    // not by a launch that dies between two statements. A second `UPDATE` after this one would
    // leave that pair standing for as long as it took to run, and `sync_engine::capture`'s
    // triggers fire per statement: the impossible kind would go out on the wire.
    let (theory_enabled, virtual_only) = deck_kind(patch);
    // **A draft deck's kind is fixed until it is saved** ([`DRAFT_STAYS_VIRTUAL`]): it was made
    // virtual so that it holds no cardboard and has no group, and either switch would undo that —
    // a theory deck or a regular one gets a `collection_folders` row, which is a deck the
    // collection would show while the deck itself is hidden. Refused only for a patch that would
    // *move* a flag; one that restates the deck's own kind changes nothing and is no error.
    let is_draft: bool = tx
        .query_row("SELECT draft FROM decks WHERE id = ?1", params![id], |r| {
            r.get(0)
        })
        .map_err(|e| e.to_string())?;
    if is_draft
        && (theory_enabled.is_some_and(|t| t != before.theory_enabled)
            || virtual_only.is_some_and(|v| v != before.virtual_only))
    {
        return Err(DRAFT_STAYS_VIRTUAL.to_owned());
    }
    let changed = tx
        .execute(
            "UPDATE decks SET
                name = coalesce(?2, name),
                format_key = coalesce(?3, format_key),
                description = coalesce(?4, description),
                cover_card_id = coalesce(?5, cover_card_id),
                -- **The one writer of this column left, and it is a repair as well as a
                -- write.** Nothing writes 'custom' any more, so on a database that has taken
                -- the rung this is `card_art` over `card_art` — but `cover_kind` syncs, and a
                -- device still on the old rung can push a 'custom' row here; picking a card is
                -- what puts that row back on the only word this app means. Bound rather than
                -- spelled, so the word this writes and the word `cover_value` reads are one
                -- constant.
                cover_kind = CASE WHEN ?5 IS NULL THEN cover_kind ELSE ?9 END,
                archived = coalesce(?6, archived),
                folder_id = coalesce(?7, folder_id),
                -- `notes = coalesce(?8, notes)` stood here until user schema v43, and **its
                -- absence is the whole of why the new commands own their own delete**: no patch
                -- on this list can write a NULL, because `coalesce` reads a bound NULL as
                -- leave-it, so the one column a reader could fill was the one column no
                -- command could empty. `deck_notes` is many rows with a real delete, and there
                -- was no precedent here to copy.
                theory_enabled = coalesce(?8, theory_enabled),
                -- `?10` and not `?9`: that hole is `COVER_CARD_ART` above, which is bound
                -- rather than spelled. A new column takes the next number at the **end** of the
                -- list, never the next one that reads free — and a *dropped* column renumbers
                -- every hole after it, which is what v25 taking `is_built` out did to these and
                -- what v43 taking `notes` out has done again.
                separate_x_group = coalesce(?10, separate_x_group),
                default_category_id = coalesce(?11, default_category_id),
                game_key = coalesce(?12, game_key),
                -- `?13`, the next number at the **end** of the list, which is the rule the
                -- comment nine lines up states. The **validated** binding rather than
                -- `patch.bracket`: `valid_bracket` ran above, and binding the raw field would
                -- make the fence decorative on exactly the path it exists for.
                bracket = coalesce(?13, bracket),
                -- `?14`, the next number at the **end** of the list, which is the rule the
                -- comment fourteen lines up states and the reason this is not `?10`'s neighbour
                -- however much it reads like one.
                tokens_open = coalesce(?14, tokens_open),
                -- `?15` and `?16`, the next two at the **end** for the same reason. **No
                -- validated binding beside them**, unlike `bracket` above: a bool has two values
                -- and both are answers, so there is no fence for a raw field to make decorative.
                theory_mark_exact = coalesce(?15, theory_mark_exact),
                theory_mark_name = coalesce(?16, theory_mark_name),
                -- `?17`, the next number at the **end**, same rule one rung later — and the
                -- hole where getting it wrong is cheapest to do and hardest to see: `?15` and
                -- `?16` are the two columns it reads most like a neighbour of, and all three
                -- take the same `Option<bool>`, so a crossed number is an UPDATE that succeeds
                -- and moves the wrong switch.
                theory_mark_unplanned = coalesce(?17, theory_mark_unplanned),
                -- `?18`, the next number at the **end**, same rule one rung later — and the
                -- one hole on this list that is not written from the patch field of the same
                -- name. Both this and `?8` are bound from [`deck_kind`]'s answer rather than
                -- from `patch`, which is what makes `theory_enabled = 1, virtual_only = 1` a
                -- state no statement here can produce. Binding the raw fields would make that
                -- fence decorative on exactly the path it exists for — `bracket`'s note eight
                -- lines up, read for a rule about a *pair* rather than about a range.
                virtual_only = coalesce(?18, virtual_only),
                -- `?19`, the next number at the **end**, same rule one rung later — and
                -- `?14`'s trap read one disclosure further: `tokens_open` is the hole this
                -- most reads like a neighbour of, both are `Option<bool>`, and a crossed
                -- number is an UPDATE that succeeds and opens the wrong band.
                stats_open = coalesce(?19, stats_open),
                -- `?20`, the next number at the **end**, same rule one rung later — and the
                -- trap above read once more, now with three holes rather than two: `?14`,
                -- `?19` and this one are the three disclosures of one editor, all
                -- `Option<bool>`, and a crossed number among them is an UPDATE that succeeds
                -- and opens a band the reader did not press.
                notes_open = coalesce(?20, notes_open),
                -- `?21`, which was v47's `token_stack` and is user schema v52's `token_mode` in
                -- its place, so that no hole after it renumbers. The **validated** binding,
                -- `bracket`'s note: `valid_token_mode` ran above, and binding the raw field
                -- would leave the column's `CHECK` to answer a caller with its own name.
                token_mode = coalesce(?21, token_mode),
                -- `?22`, the next number at the **end**, same rule one rung later.
                managed_wishlist_mode = coalesce(?22, managed_wishlist_mode),
                -- `?23`, the next number at the **end**, same rule one rung later. User schema
                -- v51's rail index is an `Option<i64>` like `?11` and `?13`, so a crossed number
                -- is an UPDATE that succeeds and moves a pile, a default category or a bracket.
                token_rail_index = coalesce(?23, token_rail_index),
                -- `?24`, the next number at the **end**, same rule one rung later. User schema
                -- v56's curve split is an `Option<bool>` like the three disclosures at `?14`,
                -- `?19` and `?20`, so a crossed number is an UPDATE that succeeds and opens a
                -- band where the reader pressed a chart toggle.
                curve_creatures = coalesce(?24, curve_creatures),
                -- `?25`, the next number at the **end**, same rule one rung later. User schema
                -- v57's managed-wishlist tokens switch is an `Option<bool>` like `?24` beside it,
                -- so a crossed number is an UPDATE that succeeds and splits a chart where the
                -- reader asked for tokens.
                managed_wishlist_tokens = coalesce(?25, managed_wishlist_tokens),
                -- `?26`, the next number at the **end**, same rule one rung later. User schema
                -- v58's To-do band disclosure is the fourth `Option<bool>` that opens a band,
                -- beside `?14`, `?19` and `?20`, so a crossed number is an UPDATE that succeeds
                -- and opens a band the reader did not press. The lists have no hole here: they
                -- are `deck_todo_lists` rows since v59, and `deck_todos` is their only writer.
                todos_open = coalesce(?26, todos_open),
                -- `?27`, the next number at the **end**, same rule one rung later. User schema
                -- v62's deck tags, and the **tidied** binding, `bracket`'s note: `clean_tags` ran
                -- above and this is its answer as JSON text. The one hole here whose value can
                -- *empty* its column — `[]` is text, so `coalesce` writes it — where a NULL in
                -- any of the others, this one included, is still leave-it.
                tags = coalesce(?27, tags),
                updated_at = unixepoch()
              WHERE id = ?1",
            params![
                id,
                name,
                format_key,
                patch.description,
                patch.cover_card_id,
                patch.archived,
                patch.folder_id,
                // **The resolved half of the pair, not `patch.theory_enabled`** — see `?18`
                // below and [`deck_kind`].
                theory_enabled,
                COVER_CARD_ART,
                patch.separate_x_group,
                patch.default_category_id,
                game_key,
                bracket,
                patch.tokens_open,
                patch.theory_mark_exact,
                patch.theory_mark_name,
                patch.theory_mark_unplanned,
                virtual_only,
                patch.stats_open,
                patch.notes_open,
                token_mode,
                managed_wishlist,
                patch.token_rail_index,
                patch.curve_creatures,
                patch.managed_wishlist_tokens,
                patch.todos_open,
                tags_json,
            ],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err(GONE.to_owned());
    }
    // **The deck's group wears the deck's name, and this is the only thing keeping it there.**
    // `collection_folders.name` is a snapshot taken when the group was made — by
    // [`create_deck_group`] or by schema v25's backfill — and no trigger, no view and no foreign
    // key updates it, so a rename that stopped here would leave the collection's folder tree
    // labelled with a name the gallery stopped using months ago. The **trimmed** name, because
    // that is the name the deck itself got: `valid_name` ran above and the two must agree.
    //
    // Only when the name actually moved, [`record_deck_edit`]'s rule and for its reason: a
    // patch that re-sends the value a field already holds changed nothing, and a folder write
    // on every Save of an untouched form is a write nobody asked for.
    if let Some(to) = name.as_deref().filter(|n| *n != before.name) {
        tx.execute(
            "UPDATE collection_folders SET name = ?2, updated_at = unixepoch()
              WHERE deck_id = ?1",
            params![id, to],
        )
        .map_err(|e| e.to_string())?;
    }
    // **Switching the theory list on MOVES the live list into it, in this transaction.** The
    // deck the reader has built is the plan — they typed it out of a list, not out of a box —
    // and the live list is what they have since sleeved up, which on the day the switch is
    // pressed is nothing. The flag and the move are one fact: a flag that committed while the
    // move rolled back is the empty theory list beside a full live one that this exists to
    // prevent, and the move is what makes the reallocation below owing, so all of it commits
    // together or not at all.
    //
    // Only on the *transition*, and only when there is nothing there. A plan the user has
    // started is not something a re-press of the switch may pour the live deck over
    // (`enabling_theory_again_leaves_a_started_plan_alone`), and that emptiness is load-bearing
    // for a second reason [`crate::deck_theory::move_live_into_theory`] states: `variant` is in
    // `DECK_CARD_GRAIN`, so re-labelling a live row over a theory row of the same category and
    // printing is a UNIQUE failure rather than a wrong answer.
    //
    // **The undo step's "before" for the cards has to be read between the test and the move**,
    // which is the whole reason the condition is split in two here rather than left as one
    // `&&` chain. The move is a bare `UPDATE … SET variant`, so once it has run there is
    // nothing left anywhere saying which rows were live — that is the same hole in the audit
    // log's `{field:"theory",from:false,to:true}` that made this feature need a journal at all.
    // Reading both variants unconditionally would be two queries on every rename.
    //
    // **`theory_enabled` and not `patch.theory_enabled`**, which is the same condition and says
    // one more thing. [`deck_kind`] only ever answers `Some(true)` here where the patch did, so
    // no press that moved the live list before moves it now and none that did not starts to —
    // but a deck *becoming virtual* has its resolved half forced to `Some(false)`, and reading
    // the raw field would leave a `patch { theoryEnabled: false, virtualOnly: true }` one
    // careless edit away from pouring the live list into a plan of a deck that is about to have
    // no cardboard at all. One value, read the same way the UPDATE bound it.
    let switching_on = theory_enabled == Some(true) && !before.theory_enabled;
    let will_move = switching_on && crate::deck_theory::theory_is_empty(&tx, id)?;
    // **The piles before the switch, for the step's pile diff** (user schema v53, issue #561).
    // The plan keeps piles of its own now, so switching it on can *make* piles — the move clones
    // every live pile into the plan, and either arm makes the plan's four predefined zones where
    // it has none — and an undo that put the flag and the cards back while leaving those piles
    // standing would leave theory piles nobody made on a deck with no plan. Read on the
    // transition only, the same condition that makes anything here.
    let piles_before = match switching_on {
        true => Some(crate::deck_undo::category_ids(&tx, id)?),
        false => None,
    };
    let cards_before = match will_move {
        true => Some((
            crate::deck_undo::read_variant(&tx, id, LIVE)?,
            crate::deck_undo::read_variant(&tx, id, THEORY)?,
        )),
        false => None,
    };
    // How many rows moved is no longer worth binding: it used to decide whether the deck owed a
    // reallocation, and since schema v25 nothing here does.
    //
    // **The reader's token printings move with the cards** (the token-stacks spec §4.2): the
    // deck they built is the plan, and the Treasure art they chose for it is part of what they
    // built. See [`move_live_tokens_into_theory`] for the move and for why the plan's old entries
    // go first. **Then both lists owe a token reconcile, in this transaction** (rule 7): this is
    // one of the three steps built without `deck_undo::record_cells` / `record_variant` — the
    // choke points that reconcile for every other card write — so it is done by hand here. The
    // entries were moved *before* it, which is what makes the reconcile keep them: the theory
    // list now makes what the live one did, and the live list, emptied, has nothing left to lose.
    //
    // **What the step carries is the net change, read before the move and after the reconcile**
    // — never the three writes one by one. A reconcile can take away a row the move has only just
    // made, and an undo carrying "put back what the reconcile removed" would restore a theory row
    // that never existed before the press, while a redo checking that row against the
    // pre-press deck would refuse for ever (`deck_undo`'s `holds` reads a side's `restore`).
    //
    // **And the before-image is read only after both lists have been reconciled once**, which is
    // the same trap one step earlier. The plan can hold entries its (empty) card list makes no
    // token for — v52's launch conversion copied every old pick into both lists — and rule 7
    // owes their removal whatever this press does. Read into the before-image, the undo would put
    // such an entry back, `sync::with_write`'s backstop would delete it again the moment the undo
    // committed, and the redo's `holds` would find it missing and refuse: an undo that could never
    // be redone. Reconciled first, the undo restores exactly what the backstop keeps. The
    // deletions ride no step, like every backstop deletion (`deck_tokens::reconcile_dirty`).
    let tokens_before = match will_move {
        true => {
            crate::deck_tokens::reconcile_in(&tx, id, &[LIVE, THEORY])?;
            Some(token_entries_of(&tx, id)?)
        }
        false => None,
    };
    if will_move {
        crate::deck_theory::move_live_into_theory(&tx, id)?;
        move_live_tokens_into_theory(&tx, id)?;
        crate::deck_tokens::reconcile_in(&tx, id, &[LIVE, THEORY])?;
    }
    // **The plan's own rules zones, whichever arm ran.** The move has cloned every live pile,
    // predefined ones included, so on that arm this finds all four and writes nothing — unless the
    // live list lacked one. On the arm that does not move (a plan already started) the plan's
    // piles are whatever it was left with, and a plan with no Sideboard of its own is a Theory tab
    // with nowhere to put a sideboard card.
    if switching_on {
        crate::deck_meta::ensure_predefined_categories(&tx, id, THEORY)?;
    }
    let tokens_moved = match tokens_before {
        Some(tokens_was) => Some((tokens_was, token_entries_of(&tx, id)?)),
        None => None,
    };
    // **Becoming Virtual puts the deck's cardboard back on the reader's desk, in this
    // transaction** (schema v40). A virtual deck tracks a list the reader does not own copies
    // of, so the drawer standing for it cannot go on holding any: the copies are filed into
    // `Recently removed` — the one place cards wait when they have left the collection's shelves
    // without leaving the database, and where `deck_clear`, `deck_category_clear`, the category
    // cascade, the import's `replace` arm and [`delete_deck`] all put them — and then the group
    // itself goes.
    //
    // **Two release calls and neither loop is written here.** [`sweep_group`] first — over the
    // live list alone, so a plan the deck kept claims nothing in a group about to go (issue
    // #1112) — then [`release_live_copies`], and the order is what empties the drawer rather than
    // a preference: the first releases what the group holds *over* what the live list claims, the
    // second releases the claim itself, and running them the other way round would compute the
    // surplus against a group the second call had already emptied and leave a group holding more
    // copies than its list names exactly where it was. Between them they are total, which is
    // what the `DELETE` below needs: `collection_entries.folder_id` is `ON DELETE SET NULL`, so
    // a row left behind would be scattered to the root of the collection — the wrong
    // destination, a rewrite of the eleventh term of [`crate::schema::COLLECTION_GRAIN`], and a
    // `UNIQUE constraint failed` the moment the root already holds that grain.
    // [`delete_deck`] reaches the same place from the other side and refiles by hand because it
    // is taking a whole sub-tree; a deck's group has no children (no command may nest one) and
    // this deck is not going anywhere, so the two shared helpers are the whole of it.
    //
    // **And then the group row, rather than an empty group left standing.** Its *absence* is
    // what makes every owned readout answer 0 with no new branch anywhere — [`owned_by_printing`]
    // joins `collection_folders` on `deck_id` and finds nothing — where an empty group would be
    // a row every reader has to remember is special. [`create_deck`] makes the same choice for a
    // deck born virtual.
    //
    // **Ceasing to be Virtual makes the group again**, which is the only way back: a deck
    // that has been given a group can hold copies, and [`crate::collection_alloc::
    // collection_to_deck`] refuses in words when there is none. The **name** is the one the deck
    // is called *after* this patch, because the rename above has already run and a group made
    // with the old one would be a drawer labelled with a name the gallery stopped using in this
    // very transaction.
    //
    // The two arms are exclusive by construction — `virtual_only` is one `Option<bool>` — and
    // neither can share a press with the theory move above it: [`deck_kind`] forces the resolved
    // theory half to `Some(false)` on the way in to virtual, and `before.virtual_only` is true
    // on the way out, so `will_move`'s `!before.theory_enabled` is the only other thing that
    // could have been true and a virtual deck's theory switch is already off.
    //
    // **And both arms are lossless since issue #1768.** The way in records what the group held
    // before filing it ([`park_deck_group`]), and the way out takes back every copy of it still
    // waiting in `Recently removed` ([`reclaim_parked_copies`]) — so a Theory + Actual deck
    // switched to Virtual by accident and back has its lists *and* its cardboard where they were,
    // rather than a group to fill again by hand, card by card.
    if virtual_only == Some(true) && !before.virtual_only {
        park_deck_group(&tx, id)?;
    } else if virtual_only == Some(false) && before.virtual_only && deck_group(&tx, id)?.is_none() {
        // **Only when there is none** (issue #1113). A virtual deck should have no group, but
        // one that was made Regular and then put back by a Ctrl+Z written before the journal
        // settled the group could still carry it, and an unconditional INSERT there failed
        // `idx_collection_folder_deck` on every later press — a deck wedged virtual for good.
        create_deck_group(&tx, id, name.as_deref().unwrap_or(&before.name))?;
        reclaim_parked_copies(&tx, id)?;
    }
    let audit_id = record_deck_edit(
        &tx,
        id,
        patch,
        &DeckResolved {
            name: &name,
            format_key: &format_key,
            game_key: &game_key,
            default_category_name: default_category_name.as_deref(),
            theory_enabled,
            virtual_only,
            tags: tags.as_deref(),
        },
        &before,
    )?;
    // No history row means nothing changed, and a step for a change that did not happen is a
    // Ctrl+Z that appears to do nothing — `a_patch_that_changes_nothing_records_nothing`'s rule,
    // carried into the journal.
    if let Some(audit_id) = audit_id {
        let mut undo = vec![crate::deck_undo::Op::Deck { fields: row_before }];
        let mut redo = vec![crate::deck_undo::Op::Deck {
            fields: crate::deck_undo::read_deck_row(&tx, id)?,
        }];
        if let Some((live, theory)) = cards_before {
            undo.push(crate::deck_undo::Op::Variant {
                variant: LIVE.to_owned(),
                rows: live,
            });
            undo.push(crate::deck_undo::Op::Variant {
                variant: THEORY.to_owned(),
                rows: theory,
            });
            redo.push(crate::deck_undo::Op::Variant {
                variant: LIVE.to_owned(),
                rows: crate::deck_undo::read_variant(&tx, id, LIVE)?,
            });
            redo.push(crate::deck_undo::Op::Variant {
                variant: THEORY.to_owned(),
                rows: crate::deck_undo::read_variant(&tx, id, THEORY)?,
            });
        }
        // Beside the cards' `Op::Variant` pair, in both directions: an undo puts the live list
        // back and then the entries it wore, and a redo moves both again — rows restored, never
        // the move or the reconcile run backwards, which is `deck_undo`'s own rule.
        if let Some((tokens_was, tokens_now)) = tokens_moved {
            if let Some((undo_tokens, redo_tokens)) = token_step(&tokens_was, &tokens_now) {
                undo.push(undo_tokens);
                redo.push(redo_tokens);
            }
        }
        // The piles the switch made, last on the undo side and first on the redo side —
        // `push_made_categories` owns that order: an undo deletes them only once the `Op::Variant`
        // pair above has emptied them (a pile delete CASCADEs), and a redo restores them before
        // the theory rows that are filed under them come back.
        if piles_before.is_some() {
            crate::deck_undo::push_made_categories(&tx, id, piles_before, &mut undo, &mut redo)?;
        }
        crate::deck_undo::record_step(&tx, audit_id, id, &crate::deck_undo::Step::new(undo, redo))?;
    }
    // **Nothing is reallocated here, and there is no longer anything to reallocate.** Until
    // schema v25 the theory move above owed one: claims were held for `live` only, so emptying
    // the live list stranded every claim this deck held. A group is custody rather than a claim
    // and is not scoped to a variant at all — the copies stay exactly where they physically are
    // while the plan moves — so a deck whose live list has just been emptied still holds its
    // cards, which is the truth about a deck somebody is re-planning.
    tx.commit().map_err(|e| e.to_string())?;
    read_deck(conn, id)?.ok_or_else(|| GONE.to_owned())
}

/// Move the live list's token entries into the plan, as the theory switch moves its cards (user
/// schema v52, the token-stacks spec §4.2).
///
/// **The plan's own entries go first, because `deck_theory::theory_is_empty` asks about
/// `deck_cards` alone** and a plan with no cards can still hold entries. Every deck that has never
/// had a plan carries some: v52's launch conversion (`deck_tokens::convert_legacy_picks`) made one
/// entry *per list* out of every picked art, so the theory list holds a copy of each live pick.
/// Moving a live entry onto a theory one at the same printing and finish would be refused by
/// `idx_deck_token_printings_grain`. **Replacing them
/// rather than folding into them is the switch's own meaning**: the deck the reader built *is* the
/// plan, so its Treasure arts are the plan's, and a stale theory art kept beside them would draw a
/// mix nobody chose.
///
/// **What one Ctrl+Z puts back is narrower than "everything this deletes"**, and the difference
/// is deliberate. By the time this runs the caller has reconciled both lists, so a plan entry of
/// a token the plan's cards do not make is already gone and is in no step — rule 7 owed that
/// deletion whatever the switch did, and restoring it would only hand the backstop a row to delete
/// and the redo a reason to refuse. What *this* deletes is a plan entry that survived that
/// reconcile, and those are in the caller's before-image, so an undo does restore them. (With the
/// plan's card list empty, as `will_move` requires, that set is only the `manual` tokens' entries,
/// which the reconcile never touches.)
///
/// Ordinary captured writes, both of them: a switch is a press, and the far device takes the
/// tombstones and the moves as the ops they are, the tombstones stamped first.
fn move_live_tokens_into_theory(tx: &Connection, deck_id: i64) -> Result<(), String> {
    tx.execute(
        "DELETE FROM deck_token_printings WHERE deck_id = ?1 AND variant = ?2",
        params![deck_id, THEORY],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE deck_token_printings SET variant = ?2, updated_at = unixepoch()
          WHERE deck_id = ?1 AND variant = ?3",
        params![deck_id, THEORY, LIVE],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Every token entry of one deck, both lists, in a stable order — the before and after the theory
/// switch's step is built from.
fn token_entries_of(
    tx: &Connection,
    deck_id: i64,
) -> Result<Vec<crate::deck_undo::TokenEntryRow>, String> {
    let mut stmt = tx
        .prepare(
            "SELECT variant, oracle_id, card_id, finish, quantity FROM deck_token_printings
              WHERE deck_id = ?1 ORDER BY variant, card_id, finish",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![deck_id], |r| {
            Ok(crate::deck_undo::TokenEntryRow {
                variant: r.get(0)?,
                oracle_id: r.get(1)?,
                card_id: r.get(2)?,
                finish: r.get(3)?,
                quantity: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

/// The theory switch's token ops, `(undo, redo)`, from the deck's entries before the move and
/// after the reconcile — or `None` when the press changed none.
///
/// **A net difference in both directions, never the whole lists.** `Op::Tokens` deletes by grain
/// and then upserts, so a row present on both sides would be deleted and inserted again: a new
/// row with a new sync uid, and a tombstone and a put on the wire, for an entry the press never
/// touched. So each side deletes only the grains the other side lacks, and restores only the rows
/// the other side does not already hold exactly. A grain that survives with a different quantity
/// needs no delete, because the upsert rewrites its count in place.
fn token_step(
    before: &[crate::deck_undo::TokenEntryRow],
    after: &[crate::deck_undo::TokenEntryRow],
) -> Option<(crate::deck_undo::Op, crate::deck_undo::Op)> {
    use crate::deck_undo::{Op, TokenEntryRow};
    let same_grain = |a: &TokenEntryRow, b: &TokenEntryRow| {
        a.variant == b.variant && a.card_id == b.card_id && a.finish == b.finish
    };
    let leaving = |from: &[TokenEntryRow], to: &[TokenEntryRow]| -> Vec<TokenEntryRow> {
        from.iter()
            .filter(|row| !to.iter().any(|kept| same_grain(row, kept)))
            .cloned()
            .collect()
    };
    let arriving = |from: &[TokenEntryRow], to: &[TokenEntryRow]| -> Vec<TokenEntryRow> {
        to.iter()
            .filter(|row| !from.contains(row))
            .cloned()
            .collect()
    };
    let undo_delete = leaving(after, before);
    let undo_restore = arriving(after, before);
    if undo_delete.is_empty() && undo_restore.is_empty() {
        return None;
    }
    Some((
        Op::Tokens {
            restore: undo_restore,
            delete: undo_delete,
            states: Vec::new(),
        },
        Op::Tokens {
            restore: arriving(before, after),
            delete: leaving(before, after),
            states: Vec::new(),
        },
    ))
}

/// The three values [`update_deck`] validated out of a [`DeckPatch`], the one it looked up and
/// the pair it resolved — everything the history needs that the patch does not already carry
/// verbatim.
///
/// **A struct rather than four more parameters, and clippy is only half the reason.** The
/// signature reached eight arguments when `game_key` joined it and `too_many_arguments` (7)
/// failed the build — but the grouping is the honest shape anyway: these four share one
/// property that none of `tx`, `id`, `patch` or `before` has, which is that they are the
/// *patch's own fields after Rust has had its say*. A blank `formatKey` is [`DEFAULT_FORMAT`]
/// here and a blank `gameKey` is [`DEFAULT_GAME`], so what the history compares is what was
/// written rather than what was typed.
struct DeckResolved<'a> {
    /// Through [`valid_name`] — trimmed.
    name: &'a Option<String>,
    /// Through [`valid_format`] — a key `format_specs` carries, or [`DEFAULT_FORMAT`].
    format_key: &'a Option<String>,
    /// Through [`valid_game`] — one of [`crate::schema::DECK_GAMES`], or [`DEFAULT_GAME`].
    game_key: &'a Option<String>,
    /// The name [`update_deck`]'s fence already resolved for `patch.default_category_id`, or
    /// `None` where the patch names no pile *or* names [`AUTO_CATEGORY`]. The one field here
    /// that is a *lookup* rather than a validation, which is why it is a name and not a key.
    default_category_name: Option<&'a str>,
    /// The plan half of the deck's kind, through [`deck_kind`] — schema v40.
    ///
    /// **The first two fields on this struct that are not `Option<&T>` and the first that can be
    /// `Some` where the patch said nothing**, which is what makes them belong here rather than
    /// being read off `patch` the way `archived` and `xGroup` are. `deck_kind` writes both
    /// columns whenever a patch turns either on, so a deck moving from theory to virtual took
    /// two changes the reader made in one press and only one of them is spelled in the patch.
    /// A history built from the raw fields would record half of it and leave the drawer saying
    /// a deck became virtual while its plan silently went out.
    theory_enabled: Option<bool>,
    /// The cardboard half of the deck's kind, through [`deck_kind`] — see
    /// [`Self::theory_enabled`], whose every word this shares.
    virtual_only: Option<bool>,
    /// Through [`clean_tags`] — user schema v62's deck tags as they were written. `name`'s kind
    /// of field rather than the pair's: what was typed and what was stored can differ, by a
    /// stray space or a repeated tag, and the history compares the second.
    tags: Option<&'a [String]>,
}

/// Write [`update_deck`]'s history: one row per field whose value actually moved.
///
/// `name` and `format_key` arrive already validated and canonicalised (a blank format key is
/// [`DEFAULT_FORMAT`] by then), so what is compared here is what was written and not what was
/// typed — a patch that sends `"  Burn  "` for a deck already called `Burn` records nothing,
/// which is the honest answer.
///
/// **Filing a deck is a `folder` row, not a `deck` one**, and that is the one asymmetry worth
/// naming: `deck_folders` is the only thing a deck can point at that has a *name of its own*,
/// and a bare folder id in a `deck` row's `to` would be a number no reader could resolve once
/// the folder was renamed. The path is resolved here, at the moment it is true.
fn record_deck_edit(
    tx: &Connection,
    id: i64,
    patch: &DeckPatch,
    resolved: &DeckResolved<'_>,
    before: &DeckBefore,
) -> Result<Option<i64>, String> {
    let DeckResolved {
        name,
        format_key,
        game_key,
        default_category_name,
        theory_enabled,
        virtual_only,
        tags,
    } = *resolved;
    // The **last** row this writes, which is what the undo journal keys its one step on. A
    // patch that changes two fields is two history rows and one Ctrl+Z: one press is one
    // reversal, and a cursor that could land between the two would put half a form back.
    let mut last = None;
    let mut field = |field: &str, from: serde_json::Value, to: serde_json::Value| {
        last = Some(crate::deck_audit::record(
            tx,
            id,
            crate::deck_audit::DECK_LEVEL,
            crate::deck_audit::DECK,
            None,
            &json!({ "field": field, "from": from, "to": to }),
            0,
        )?);
        Ok::<(), String>(())
    };
    if let Some(to) = name.as_deref().filter(|n| *n != before.name) {
        field("name", json!(before.name), json!(to))?;
    }
    if let Some(to) = format_key.as_deref().filter(|k| *k != before.format_key) {
        field("format", json!(before.format_key), json!(to))?;
    }
    // `game`, and the **key** rather than a display word: `auditText.ts` is the only thing that
    // words a history row, and it is the only place that knows Paper from `paper`. The two
    // spellings of this field name are the one thing that can drift silently — the `default`
    // arm answers an unrecognised field with "Changed the deck", which is true of every deck
    // edit and therefore never fails — which is the trap `xGroup` documents one arm down.
    if let Some(to) = game_key.as_deref().filter(|g| *g != before.game_key) {
        field("game", json!(before.game_key), json!(to))?;
    }
    if let Some(to) = patch
        .description
        .as_deref()
        .filter(|d| Some(*d) != before.description.as_deref())
    {
        field("description", json!(before.description), json!(to))?;
    }
    // A cover change is "which picture is showing", so a card id that is already stored still
    // changes the cover when the deck's row had arrived from an un-upgraded device saying
    // `custom` — and the `from` side says so rather than naming the card underneath it. See
    // [`cover_value`].
    let cover_was = cover_value(&before.cover_kind, before.cover_card_id.as_deref());
    if let Some(to) = patch
        .cover_card_id
        .as_deref()
        .filter(|c| json!(*c) != cover_was)
    {
        field("cover", cover_was, json!(to))?;
    }
    if let Some(to) = patch.archived.filter(|a| *a != before.archived) {
        field("archived", json!(before.archived), json!(to))?;
    }
    // **`notes` had an arm here until user schema v43, and no arm replaces it.** The column is
    // gone; what a note is now is a `deck_notes` row, and `deck_notes.rs` writes its own
    // history under `field: "note"` with an `action` beside it — a create, an edit, a delete
    // and the two attachment verbs are five events where this was one. **`auditText.ts`'s
    // `case "notes"` stays where it is regardless**: history rows are durable, every row a
    // reader wrote before v43 still says `notes`, and deleting that arm would demote years of
    // history to the default *Changed the deck*. This is the removal of a **writer**, not of a
    // vocabulary.
    // One row, whether or not the theory list was seeded above: the seeding is part of
    // switching the list on, not a second edit, and N `add` rows for one press would read as a
    // deck somebody typed out.
    //
    // **`resolved` and not `patch`**, since schema v40 — see [`DeckResolved::theory_enabled`].
    // A patch that turns the deck virtual turns this off too, and that is a change the reader
    // made and can undo, so it earns its row like any other.
    if let Some(to) = theory_enabled.filter(|t| *t != before.theory_enabled) {
        field("theory", json!(before.theory_enabled), json!(to))?;
    }
    // `virtualOnly`, camelCase — `xGroup`'s rule and the sixth multi-word key here. The pair
    // above and below this line are one press and two rows whenever both columns moved, which is
    // this function's own "a patch that changes two fields is two facts" applied to a change the
    // patch only half spells: **two rows rather than one "changed the deck's kind"**, because
    // the drawer is read months later and "turned the plan off" and "made this a virtual deck"
    // are two things the reader would want to find separately — and because a single row would
    // have to invent a vocabulary for a value that is not stored anywhere.
    //
    // Booleans on both sides and `json!` straight off `before`, `xGroup`'s shape: no sentinel,
    // no name to resolve. The copies this write releases and the group it takes away are
    // deliberately **not** recorded here — those land on the *collection*, and
    // `collection_alloc`'s own rule is that a move records the deck command it stands in for
    // rather than inventing a kind. A reader looking for where their cards went finds them in
    // `Recently removed`, which is what that folder is.
    if let Some(to) = virtual_only.filter(|v| *v != before.virtual_only) {
        field("virtualOnly", json!(before.virtual_only), json!(to))?;
    }
    // `xGroup`, camelCase like every other key in a `deck` payload — `packages/ui/features/decks/
    // auditText.ts` is the only thing that words these, and it matches on the field name.
    if let Some(to) = patch
        .separate_x_group
        .filter(|x| *x != before.separate_x_group)
    {
        field("xGroup", json!(before.separate_x_group), json!(to))?;
    }
    // **Names, never ids** — `record_filed`'s rule one bullet down, for its reason: a bare
    // category id in a `to` is a number no reader can resolve once the pile has been renamed or
    // deleted, and this drawer is read months later. `null` is Auto on both sides, which is what
    // `auditText.ts` words as "by what the card does".
    //
    // The `from` side is looked up here rather than carried on [`DeckBefore`], because it is
    // wanted only on the writes that move this field and a join on every deck edit to answer a
    // question nobody asked is a query per rename.
    if let Some(to) = patch
        .default_category_id
        .filter(|c| *c != before.default_category_id)
    {
        let was = category_name(tx, before.default_category_id)?;
        field(
            "defaultCategory",
            json!(was),
            json!(if to == AUTO_CATEGORY {
                None
            } else {
                default_category_name
            }),
        )?;
    }
    // `bracket`, and the **number** rather than a word — `format`'s rule two dozen lines up, for
    // its reason: `auditText.ts` is the only thing that words a history row, and it is the only
    // place that puts a number into words. `0` on either side is Auto, which that file words
    // as the app's own estimate standing.
    //
    // Read off `patch` rather than off a [`DeckResolved`] field, unlike `name`, `format` and
    // `game`: [`valid_bracket`] refuses or returns the number it was given, so there is no
    // "what was written" that differs from "what was typed" for this one — `archived` and
    // `xGroup` are compared the same way for the same reason.
    if let Some(to) = patch.bracket.filter(|b| *b != before.bracket) {
        field("bracket", json!(before.bracket), json!(to))?;
    }
    // `theoryMarkExact`, `theoryMarkName` and `theoryMarkUnplanned`, camelCase — `xGroup`'s
    // rule, and these are the
    // third, fourth and fifth multi-word keys in this function. The `default` arm of `auditText.ts`'s
    // `deckLine` answers an unrecognised field with "Changed the deck", which is true of every
    // deck edit and therefore never fails, so a spelling that drifts from that file's reads as a
    // bland history line rather than as a failure. The word is spelled once on each side and
    // pinned by `auditText.test.ts`.
    //
    // **Three arms rather than one**, which is the schema's own three-columns-not-one argument
    // read
    // at the history: a reader who turned the strict mark off and the loose one on in the same
    // Save made two decisions, and one row saying "changed the theory marks" could not be worded
    // into either of them. Three rows also make the drawer read the way every other set of
    // independent switches here does.
    //
    // Booleans on both sides and `json!` straight off `before`, `xGroup`'s shape exactly:
    // there is no sentinel and no name to resolve, so nothing here needs `bracket`'s raw-payload
    // care or `defaultCategory`'s lookup.
    if let Some(to) = patch
        .theory_mark_exact
        .filter(|m| *m != before.theory_mark_exact)
    {
        field(
            "theoryMarkExact",
            json!(before.theory_mark_exact),
            json!(to),
        )?;
    }
    if let Some(to) = patch
        .theory_mark_name
        .filter(|m| *m != before.theory_mark_name)
    {
        field("theoryMarkName", json!(before.theory_mark_name), json!(to))?;
    }
    if let Some(to) = patch
        .theory_mark_unplanned
        .filter(|m| *m != before.theory_mark_unplanned)
    {
        field(
            "theoryMarkUnplanned",
            json!(before.theory_mark_unplanned),
            json!(to),
        )?;
    }
    if let Some(to) = patch
        .managed_wishlist
        .as_deref()
        .filter(|m| *m != before.managed_wishlist)
    {
        field("managedWishlist", json!(before.managed_wishlist), json!(to))?;
    }
    // `managedWishlistTokens`, camelCase, booleans on both sides — the theory marks' shape.
    // User schema v57's switch (issue #617) decides whether a folder the reader reads fills with
    // tokens, which is `managedWishlist`'s reason for a row.
    if let Some(to) = patch
        .managed_wishlist_tokens
        .filter(|t| *t != before.managed_wishlist_tokens)
    {
        field(
            "managedWishlistTokens",
            json!(before.managed_wishlist_tokens),
            json!(to),
        )?;
    }
    // `tokenRail`, camelCase — `xGroup`'s rule — and the **numbers** on both sides, `-1` for
    // last: which pile that slot fell beside is a fact about the rail at the moment of the drag,
    // and `auditText.ts` words the move without it. An arrangement the reader dragged earns its
    // row where v47's `token_stack`, a view setting, had none.
    if let Some(to) = patch
        .token_rail_index
        .filter(|i| *i != before.token_rail_index)
    {
        field("tokenRail", json!(before.token_rail_index), json!(to))?;
    }
    // `tokenMode`, camelCase — `xGroup`'s rule — and the **words** on both sides, `format`'s
    // reason: `auditText.ts` is the only thing that words a history row, and it is the only
    // place that knows `hidden` from "Hide tokens". User schema v52's mode earns the row v47's
    // switch never had: it decides whether a deck's tokens are part of it at all. Read off
    // `patch` rather than the validated binding, `bracket`'s reason — `valid_token_mode` hands
    // back the word it was given, so what was typed is what was written.
    if let Some(to) = patch
        .token_mode
        .as_deref()
        .filter(|m| *m != before.token_mode)
    {
        field("tokenMode", json!(before.token_mode), json!(to))?;
    }
    // `tags` — one word, so `xGroup`'s camelCase rule has nothing to do — and **both lists
    // whole**, as JSON arrays of strings: user schema v62's deck tags (issue #834). A list rather
    // than "added Meme", because the patch replaces the list and the row says what the press did;
    // which tags came and went is a difference `auditText.ts` can draw from the two sides, and a
    // reorder, which adds and removes nothing, is still a change this records.
    //
    // **`resolved` and not `patch`**, `name`'s reason: the tidied list is what was written. And
    // compared exactly, so `["meme"]` over `["Meme"]` is the reader re-spelling a tag and earns its
    // row, while `[" Meme "]` over `["Meme"]` tidied to the list already stored and earns none.
    if let Some(to) = tags.filter(|t| *t != before.tags.as_slice()) {
        field("tags", json!(before.tags), json!(to))?;
    }
    if let Some(to) = patch.folder_id.filter(|f| Some(*f) != before.folder_id) {
        last = Some(record_filed(tx, id, Some(to))?);
    }
    Ok(last)
}

/// File a deck under a folder, or — with `None` — back at the **root of the tree**.
///
/// A command of its own rather than a [`DeckPatch`] field, and the reason is the convention
/// every column in that struct is written under: `coalesce(?n, column)` reads a bound NULL as
/// "leave it", so within a patch `null` cannot mean "clear it". A double-`Option` (absent versus
/// null) would express it, but only across the *whole* struct, and inventing a second convention
/// inside one that already has one is how a reader comes to distrust both. Here `None` genuinely
/// means root, because there is nothing else it could mean.
///
/// `DeckPatch::folder_id` stays exactly as it is for the set-a-folder case; this is the one that
/// can also take it back out.
///
/// Records one `folder` row **when the deck actually moves**, [`update_deck`]'s rule: a dialog
/// that saves an untouched form must not fill the drawer with moves nobody made. The
/// `updated_at` touch is unconditional, also [`update_deck`]'s.
pub fn set_folder(
    conn: &Connection,
    deck_id: i64,
    folder_id: Option<i64>,
) -> Result<DeckRow, String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // Validated in words rather than left to the foreign key. `decks.folder_id` does declare
    // `REFERENCES deck_folders(id)`, but `PRAGMA foreign_keys` is a per-connection setting and a
    // constraint failure names the table and not the mistake — the same reason
    // `valid_format` checks `format_specs` by hand.
    if let Some(folder) = folder_id {
        let exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM deck_folders WHERE id = ?1)",
                params![folder],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if !exists {
            return Err(crate::deck_meta::FOLDER_GONE.to_owned());
        }
    }
    let before: Option<i64> = tx
        .query_row(
            "SELECT folder_id FROM decks WHERE id = ?1",
            params![deck_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| GONE.to_owned())?;
    touch_deck(&tx, deck_id)?;
    tx.execute(
        "UPDATE decks SET folder_id = ?2, updated_at = unixepoch() WHERE id = ?1",
        params![deck_id, folder_id],
    )
    .map_err(|e| e.to_string())?;
    if folder_id != before {
        let audit_id = record_filed(&tx, deck_id, folder_id)?;
        // `folder_id` alone, not the whole row: this command writes one column and **`None` is
        // a real value here** rather than "leave it" — which is the whole reason this is a
        // command and not a `DeckPatch` field, and it is what lets an undo put a deck back at
        // the root of the tree.
        crate::deck_undo::record_step(
            &tx,
            audit_id,
            deck_id,
            &crate::deck_undo::Step::new(
                vec![crate::deck_undo::Op::Deck {
                    fields: json_field("folder_id", before),
                }],
                vec![crate::deck_undo::Op::Deck {
                    fields: json_field("folder_id", folder_id),
                }],
            ),
        )?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    read_deck(conn, deck_id)?.ok_or_else(|| GONE.to_owned())
}

/// One `decks` column and its value, as an [`crate::deck_undo::Op::Deck`] carries them.
fn json_field(
    field: &str,
    value: impl Into<serde_json::Value>,
) -> serde_json::Map<String, serde_json::Value> {
    let mut map = serde_json::Map::new();
    map.insert(field.to_owned(), value.into());
    map
}

/// The one `folder` history row, written by every writer that can file a deck: the two here,
/// and [`crate::deck_meta::delete_folder`], which un-files every deck in the folder it
/// destroys.
///
/// `None` is the root of the tree and records `"folder": null` — the absence of a path, not the
/// empty string, because a reader has to be able to tell "filed nowhere" from "filed under a
/// folder whose name is blank" and only one of those is a state the app can produce.
pub(crate) fn record_filed(
    tx: &Connection,
    deck_id: i64,
    folder_id: Option<i64>,
) -> Result<i64, String> {
    let folder = match folder_id {
        Some(id) => json!(folder_path(tx, id)?),
        None => json!(null),
    };
    crate::deck_audit::record(
        tx,
        deck_id,
        crate::deck_audit::DECK_LEVEL,
        crate::deck_audit::FOLDER,
        None,
        &json!({ "action": "move", "folder": folder }),
        0,
    )
}

/// A folder's full path, root first, joined with ` › ` — `"Commander › Legends"`.
///
/// Resolved at write time and stored in the history row, which is deliberate and is the
/// opposite of what every other reference in this schema does: a `folder_id` would be the
/// normalised thing to keep, and it would be **wrong here**, because a history says what was
/// true then. A folder renamed or deleted afterwards must not rewrite the line that recorded
/// the move.
///
/// Walks `parent_id` upward with a hop budget rather than an unbounded loop: `move_folder`
/// refuses a cycle, so the tree cannot hold one — but this walk runs over data, and a walk
/// over data that trusts an invariant is a walk that hangs the day the invariant is wrong. A
/// path that exceeds the budget is answered as far as it was read.
fn folder_path(conn: &Connection, folder_id: i64) -> Result<String, String> {
    /// Deep enough that no filing anyone does by hand reaches it.
    const MAX_DEPTH: usize = 64;

    let mut names: Vec<String> = Vec::new();
    let mut cursor = Some(folder_id);
    while let Some(id) = cursor {
        if names.len() >= MAX_DEPTH {
            break;
        }
        let row: Option<(String, Option<i64>)> = conn
            .query_row(
                "SELECT name, parent_id FROM deck_folders WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let Some((name, parent)) = row else { break };
        names.push(name);
        cursor = parent;
    }
    names.reverse();
    Ok(names.join(" › "))
}

/// What [`set_view_state`] says when it is handed a blank where a mode should be.
///
/// The whole of what Rust checks about [`DeckViewState::group_by`] and
/// [`DeckViewState::sort_by`]: the words themselves are TypeScript's vocabulary and this crate
/// deliberately does not know them (see [`DeckRow::last_group_by`]), but an empty string is not
/// one of them in any vocabulary — it is a bug in the caller, and storing it would hand the
/// editor back a remembered choice of nothing.
const NO_MODE: &str = "A remembered view mode cannot be blank.";

/// Remember where the reader was looking at this deck: which list, and how the editor was
/// grouping and sorting it.
///
/// Absent fields are left alone (`coalesce(?n, column)`), [`update_deck`]'s convention — the
/// editor sends the one control that moved, not the three it has.
///
/// **It is not an edit, and the three things it does not do are the point.**
///
/// * **It does not touch `updated_at`.** Reading a deck is not editing it. The gallery sorts on
///   that column, so touching it would move a deck to the top of "most recently touched" because
///   somebody opened its Theory tab — a lie about what happened, told to the one view whose job
///   is to say what the reader was last working on.
/// * **It records no `deck_audit` row.** The history holds changes to the deck; which tab was
///   open is not one, and a drawer that said "switched to Theory" between two real edits would
///   be worse than one that said nothing. It is the seventh deliberate exception to
///   [`crate::deck_audit`]'s one-row rule, listed there with the other six.
/// * **It moves no collection row.** Nothing here changes what the deck lists, so nothing
///   changes what it holds — and since schema v25 there is no list of writes to join: what a
///   deck owns is a sum over the rows filed in its group ([`owned_by_printing`]), so nothing is
///   derived and no write can forget to rebuild it. This bullet named "the allocator" and
///   pointed at a list in `apps/desktop/src-tauri/CLAUDE.md` that the same rung deleted. What is left to
///   say is the narrower fact: reading a deck may not file a card into or out of its group,
///   and this does not.
///
/// A deck id that resolves to nothing is [`GONE`], like every other deck write: a stale editor
/// deserves the sentence rather than a write that silently lands nowhere.
pub fn set_view_state(conn: &Connection, id: i64, state: &DeckViewState) -> Result<(), String> {
    // The variant fence every deck write opens with, over `DECK_VARIANTS` — and here it is the
    // *only* fence there is, because `ALTER TABLE ADD COLUMN` cannot carry a CHECK (schema v12
    // says so at the column). `deck_meta::valid_variant` rather than a second spelling of it:
    // one definition of "is that a variant" is what keeps every refusal in the crate identical.
    let variant = match state.variant.as_deref() {
        Some(v) => Some(crate::deck_meta::valid_variant(v)?),
        None => None,
    };
    // A named `fn` rather than a closure: a closure over `Option<&str>` in and out ties the
    // borrow it is handed to the one it returns and will not compile.
    fn mode(m: Option<&str>) -> Result<Option<&str>, String> {
        match m {
            Some(m) if m.trim().is_empty() => Err(NO_MODE.to_owned()),
            other => Ok(other),
        }
    }
    let group_by = mode(state.group_by.as_deref())?;
    let sort_by = mode(state.sort_by.as_deref())?;
    let changed = conn
        .execute(
            "UPDATE decks SET
                last_variant = coalesce(?2, last_variant),
                last_group_by = coalesce(?3, last_group_by),
                last_sort_by = coalesce(?4, last_sort_by)
              WHERE id = ?1",
            params![id, variant, group_by, sort_by],
        )
        .map_err(|e| e.to_string())?;
    (changed > 0).then_some(()).ok_or_else(|| GONE.to_owned())
}

/// Delete the deck outright.
///
/// **This one really deletes**, unlike anything in [`crate::reconcile`]: a deck is the
/// user's to destroy, and `deck_cards`, `deck_categories`, `deck_audit`, `deck_undo` and the
/// deck's own `collection_folders` row all cascade from it by a choice made per delete-site.
/// Archiving is the soft path ([`DeckPatch::archived`]), and it is what a gallery's "remove"
/// should reach for.
///
/// Like [`crate::collection::remove_entry`], an id that resolves to nothing is a success:
/// the caller wanted that deck gone, and it is gone.
///
/// # The cards in it are not the deck's to destroy
///
/// A `deck_cards` row is an intention and dies with the deck that held it. A row in the deck's
/// **group** is a card the reader physically owns, so it goes to `Recently removed` — the one
/// place copies wait when they have left the collection's shelves without leaving the database.
/// The group itself goes: `collection_folders.deck_id` is `ON DELETE CASCADE`, because a folder
/// that *stands for* a deck has no meaning once the deck is gone.
///
/// **By hand, one at a time, and before the `DELETE`** — [`crate::collection_folders::delete_folder`]'s
/// rule, borrowed rather than re-argued. `collection_entries.folder_id` is `ON DELETE SET NULL`
/// and would scatter the cards to the root, which is both the wrong destination and a rewrite of
/// the eleventh term of [`crate::schema::COLLECTION_GRAIN`] with nothing saying what it will land
/// on. One at a time is what makes the collision that is actually **reachable** merge instead of
/// raising `UNIQUE constraint failed: index 'idx_collection_grain'`, and which collision that is
/// is worth naming, because the obvious answer is the wrong one: it is *not* two of this deck's
/// own rows landing on one grain. Two rows filed in one folder already differ in one of the
/// grain's other ten terms, and no command nests a sub-folder under a deck's group, so the deck
/// never hands over two rows that could collide with each other. What it hands over is a
/// printing **already waiting in `Recently removed`** — cut from this very deck last week — and
/// that is the row the arriving one folds into. `ORDER BY e.id` still makes which row survives a
/// fact about the table rather than about the planner.
///
/// **[`crate::collection_folders::refile_entry`] rather than `set_entry_folder`**, because the
/// command refuses to file anything into a `removed` folder by hand and is right to — that is a
/// sentence the app is responsible for, not one a reader may assert by dragging. This is the app
/// saying it.
///
/// One transaction throughout: mid-delete the cards are all in the holding area and the deck is
/// gone, or none of it happened. Nothing is outside it: this took a covers directory and
/// removed the deck's `<id>.webp` after the commit until custom covers went on 2026-08-31, and
/// with that gone a deck is rows and only rows.
///
/// **Records nothing**, and cannot: `deck_audit.deck_id` is `NOT NULL` and CASCADEs from
/// `decks`, so a row written to say "this deck was deleted" would be removed by the very
/// statement that made it true. It is the one deck write with no history, because it is the
/// one deck write with nothing left to file a history under —
/// `deleting_a_deck_takes_its_history_with_it` pins that this is a property of the schema and
/// not an omission.
///
/// # A draft deck is deleted without a word to the group
///
/// An unsaved draft deck ([`DeckRow::draft`]) never left this device, so its deletion must not
/// leave it either: the whole delete runs inside [`crate::sync_engine::capture::suppressed`].
/// The decks trigger could read the flag off `OLD` by itself, **but the children cannot** —
/// `ON DELETE CASCADE` removes `deck_cards`, `deck_categories` and the rest *after* the parent
/// row is gone, so their AFTER DELETE triggers find no deck to ask and would record a delete of
/// every row a peer never had. A draft is virtual and has no group, so nothing is refiled under
/// the switch and nothing the reader owns goes unrecorded.
pub fn delete_deck(conn: &Connection, id: i64) -> Result<(), String> {
    let draft: bool = conn
        .query_row("SELECT draft FROM decks WHERE id = ?1", params![id], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(false);
    if draft {
        crate::sync_engine::capture::suppressed(conn, || delete_deck_rows(conn, id))
    } else {
        delete_deck_rows(conn, id)
    }
}

/// [`delete_deck`]'s body, which a draft deck runs with capture switched off.
fn delete_deck_rows(conn: &Connection, id: i64) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    if let Some(group) = deck_group(&tx, id)? {
        // **The destination is looked up rather than assumed.** Schema v25 creates exactly one
        // `removed` folder and the partial unique index makes a second impossible, so `None`
        // here is a database somebody has edited by hand — and the honest answer to that is the
        // root, which is where `collection_entries.folder_id`'s SET NULL would have put these
        // rows anyway. A refusal would be a deck the reader can never delete.
        let removed = removed_group(&tx)?;
        // **The whole sub-tree, in the database rather than in a Rust walk** — the recursive
        // half of [`crate::collection_folders::delete_folder`]'s query, for its reason: the
        // cascade this stands in front of is itself recursive (`collection_folders.parent_id`
        // is `ON DELETE CASCADE` onto its own table), and the two must agree about which
        // folders are doomed.
        //
        // **No command can nest a folder under a deck's group today** — `create_folder` and
        // `move_folder` both refuse a parent the app owns — so this rung finds exactly the one
        // folder on every real database. It is here because the *DDL* allows what those two
        // refuse, and the day a command permits it the alternative is not a wrong number but
        // a sub-tree's worth of cards scattered to the root by `SET NULL`.
        //
        // `UNION` and never `UNION ALL`, and `ORDER BY e.id` so the row a merge folds into is
        // decided by the table and not by the planner — both `delete_folder`'s, verbatim.
        let filed: Vec<i64> = {
            let mut stmt = tx
                .prepare(
                    "WITH RECURSIVE doomed(id) AS (
                         SELECT ?1
                         UNION
                         SELECT f.id FROM collection_folders f JOIN doomed d ON f.parent_id = d.id
                     )
                     SELECT e.id FROM collection_entries e
                      WHERE e.folder_id IN (SELECT id FROM doomed)
                      ORDER BY e.id",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![group], |r| r.get(0))
                .map_err(|e| e.to_string())?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
                .map_err(|e| e.to_string())?
        };
        // A merge only ever deletes the row it was *given*, so no id in this list can go before
        // its turn and `refile_entry`'s `GONE` is unreachable from here. It is propagated rather
        // than skipped anyway: if it ever did fire, something is deleting entries underneath this
        // transaction, and rolling the whole press back is the only honest answer to that.
        for entry in filed {
            crate::collection_folders::refile_entry(&tx, entry, removed)?;
        }
    }
    // The ledger goes with the deck: its copies are in `Recently removed` already, which is
    // where a deleted deck's copies go anyway.
    forget_parked_copies(&tx, id)?;
    tx.execute("DELETE FROM decks WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

/// One `deck_cards` row on its way from a deck to its copy — every column that describes the
/// card, with `category_id` still holding the source's id, for [`duplicate_deck`] to remap.
/// `label_id` comes across verbatim: a label is one app-wide row (user schema v21).
struct CopiedCard {
    category_id: i64,
    label_id: Option<i64>,
    variant: String,
    card_id: String,
    set_code: String,
    collector_number: String,
    lang: String,
    name: String,
    quantity: i64,
    needs_review: Option<String>,
    finish: Option<String>,
}

/// Copy the deck, its categories, its labels and its cards — never the cards it **holds**, and
/// never `archived`.
///
/// A copy is a **draft**: it lists the same cards and physically holds none of them, and it is
/// not something the user filed away. So the copy gets a group of its own and that group is
/// **empty** — moving the copies would take them out of the deck that is sleeved up, and
/// duplicating a row of them would invent cards the reader does not own. `is_built` used to be
/// how a copy said it was a draft, and an empty group says it better: it is the same sentence,
/// stated as a fact about where the cards are rather than as a flag beside them.
///
/// Everything that describes the deck rather than its state — format, description, cover,
/// which folder it is filed in, whether it keeps a theory list, whether it groups its X cards,
/// which bracket it is, how it treats its tokens and where their pile sits — comes across, so
/// the copy looks like what was copied. **The token entries themselves do not**, any more than
/// the `deck_tokens` rows before them did: a copy's cards are copied and its tokens are derived
/// from them afresh, so it starts on each token's implicit entry.
///
/// **`notes` was on that list until user schema v43 and its replacement is not**, which is a
/// change of substance rather than of spelling. A single paragraph was a property of the deck
/// and copied like `description`; `deck_notes` is a table of rows the reader wrote deliberately,
/// each able to name cards, and copying it would need the same kind of id map the categories
/// below need — for rows nobody asked to have twice. A copy is a draft, and a draft
/// starts with an empty notebook.
/// `separate_x_group` is on that side of the line for the plainest reason available: it decides
/// how the list is *read*, and a copy that reads differently from its original is a surprise
/// nobody asked for.
///
/// **`bracket` is on that side too** (schema v26), and it is worth saying which side rather than
/// leaving it to whichever list the column happened to land in: it is an answer *about the deck*,
/// the way `separate_x_group` is, and not a note about how the reader was looking at it a moment
/// ago the way the three `last_*` columns are. A copy of a deck the reader has declared a
/// bracket 2 is a bracket 2 deck; making the duplicate revert to Auto would tell them their
/// estimate had changed when only the row had.
///
/// **Both variants are copied.** A theory list is the deck's plan for itself, and a copy made
/// to try something out is exactly the copy that wants the plan too. `theory_enabled` travels
/// with them for the same reason: copying the rows and leaving the flag off would give the
/// copy a list it cannot open.
///
/// **A copy of a Virtual deck is a Virtual deck** (schema v40), which is the pair `theory_enabled`
/// is half of read whole: the two columns together *are* the deck's kind, and a copy that came
/// back a different kind from its original would be the one thing about a duplicate nobody could
/// mistake for a feature. Its group is skipped with it — see the `if` beside
/// [`create_deck_group`] below.
///
/// **The cover is `cover_card_id` and copies like any other column**, which is the whole of
/// what used to be this function's hardest argument. While a cover could be a *file* there was
/// a trap here: `cover_kind` and `cover_image_path` came across in the `INSERT … SELECT` like
/// everything else, which left the copy claiming `custom` with no `<newId>.webp` behind it and
/// a path naming the *original's* file — so the bytes had to be copied too, best-effort,
/// falling back to `card_art` when they could not be. Custom covers went on 2026-08-31 and the
/// whole apparatus went with them. **`cover_image_path` is no longer named in the statement
/// below** — it is retired, phase one is to stop writing it, and a copy is a write.
///
/// **`default_category_id` is the one column that comes across *remapped* rather than copied**,
/// and it is why the `INSERT … SELECT` below does not name it: it holds a `deck_categories.id`,
/// and the copy's categories do not exist yet at that statement. The copy is born on
/// [`AUTO_CATEGORY`] and pointed at its own pile once the map is built.
///
/// **Categories are new rows with new ids**, and the cards are remapped onto them. This is the
/// part a "copy the cards" implementation gets wrong invisibly: `deck_cards` stores a
/// `category_id`, so copying a card row verbatim would file the copy's card under the
/// *original's* category — and then deleting the original would take the copy's cards with it
/// through `ON DELETE CASCADE`. The id map, built as the rows are written, is what keeps the
/// copy a copy. **`label_id` is copied verbatim**: since user schema v21 a label is one app-wide
/// row, not a deck's, so the copy wears the very labels its original does.
///
/// The copy is **not** handed [`crate::deck_meta::ensure_predefined_categories`]: it inherits
/// the source's four per list, because every deck has them — the v8 migration backfilled every
/// deck that predates it and [`create_deck`] seeds every one made since, and a theory list gets
/// its own from [`create_deck`] or [`update_deck`]'s switch (user schema v53). Topping up afterwards
/// would be a second write with a failure mode of its own (a user category named "Sideboard"
/// collides with the seeded one on `DECK_CATEGORY_GRAIN`) in exchange for an invariant that
/// already holds.
pub fn duplicate_deck(conn: &Connection, id: i64) -> Result<DeckRow, String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let copy: Option<(i64, String, bool)> = tx
        .query_row(
            // **Schema v38's two marks, v39's third and v40's kind are copied, not defaulted**,
            // which is the same rule
            // `separate_x_group` and `bracket` are already on this list for and which
            // `DeckRow::separate_x_group` states in words: these are answers *about the deck*
            // that a copy inherits, where the three `last_*` columns are how the reader was
            // looking at it a moment ago and are deliberately absent. Leaving them off would
            // not have been a no-op — all three mark columns are `DEFAULT 1`, so a copy of a
            // deck with a
            // mark switched off would have come back with it switched on.
            //
            // **`virtual_only` is on this list twice over**, and it is the strongest case here:
            // it is not a way of *reading* a deck but what the deck **is**, and a copy that came
            // back an ordinary deck would be one the app immediately started offering to buy
            // cards for. Its `DEFAULT 0` runs the failure the other way from the marks' — the
            // copy would be *more* connected to the collection than its original, not less.
            // `theory_enabled` is beside it and travels for the same reason it always has, which
            // keeps the pair the two of them spell intact across the copy: the source's kind is
            // the copy's kind, whichever of the three it is.
            //
            // **`token_mode` (user schema v52, v47's `token_stack` before it) is copied too**,
            // where the three disclosures beside it in the table are not: how a deck treats its
            // tokens is an answer about the deck, `separate_x_group`'s kind, not a band the reader
            // happened to have open — and its `DEFAULT 'managed'` would bring a hidden pile back
            // on the copy. **`token_rail_index` (user schema v51) comes with it**: where the pile
            // sits is an arrangement of the deck, like its categories' order, and a copy whose
            // pile jumped back to last would not be a copy. **`managed_wishlist_tokens` (user
            // schema v57) travels with `managed_wishlist_mode`**, which was already here: the
            // two together are one answer about what the deck's folder holds.
            //
            // **User schema v58's `todos_open` is absent on purpose, and no `deck_todo_lists` row
            // is copied either** (v59 turned v58's `todos` column into those rows). A copy that
            // carried its original's lists would draw every open to-do in the home widget twice,
            // and ticking one would leave its twin open; the disclosure is a band the reader
            // happened to have open, left behind for the other three disclosures' reason. The
            // copy starts with no list and the band shut.
            //
            // **User schema v62's `tags` is copied** (issue #834), `bracket`'s kind and the
            // opposite of the line above: a deck tag is an answer about the deck — a copy of a
            // `Meme` deck is a `Meme` deck — where a to-do is a job, and a job copied is a job
            // owed twice. The stored text travels as it is, never through `read_tags` and back,
            // so a list a newer peer wrote in a shape this build cannot read is still the copy's.
            //
            // **User schema v69's `draft` is absent on purpose**, so the copy takes the column's
            // `DEFAULT 0`: a copy is a deck the reader asked for, listed and synced like any
            // other — even a copy of an unsaved draft deck.
            "INSERT INTO decks (name, format_key, description, cover_kind, cover_card_id,
                                folder_id, theory_enabled,
                                separate_x_group, bracket, theory_mark_exact, theory_mark_name,
                                theory_mark_unplanned, virtual_only, token_mode, token_rail_index,
                                managed_wishlist_mode, managed_wishlist_tokens, tags, archived,
                                created_at, updated_at)
             SELECT name || ' (copy)', format_key, description, cover_kind, cover_card_id,
                    folder_id, theory_enabled, separate_x_group,
                    bracket, theory_mark_exact, theory_mark_name, theory_mark_unplanned,
                    virtual_only, token_mode, token_rail_index, managed_wishlist_mode,
                    managed_wishlist_tokens, tags, 0, unixepoch(), unixepoch()
               FROM decks WHERE id = ?1
             RETURNING id, name, virtual_only",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((copy, copy_name, copy_is_virtual)) = copy else {
        return Err(GONE.to_owned());
    };
    // **Its own group, and empty** — see this function's doc. Named after the copy, which is the
    // original's name plus ` (copy)`, so the folder tree and the gallery agree about what this
    // deck is called from its first moment.
    //
    // **Unless the copy is virtual, in which case there is no group to be empty** (schema v40),
    // which is [`create_deck`]'s `if` and its argument: a copy of a virtual deck is a virtual
    // deck, a virtual deck owns no cardboard, and the *absence* of the row is what makes every
    // owned readout answer 0 with no new branch anywhere. `virtual_only` comes back out of the
    // `RETURNING` rather than being read a second time, because the copy's kind is the source's
    // and the statement above has just written it.
    if !copy_is_virtual {
        create_deck_group(&tx, copy, &copy_name)?;
    }
    // A copy parked nothing — the original's parked copies are the original's to reclaim.
    forget_parked_copies(&tx, copy)?;

    // Read then write, one row at a time with `RETURNING id`, rather than one
    // `INSERT … SELECT`: the map from old id to new is the whole point, and a set insert
    // answers no ordered list of ids to build one from.
    //
    // **Both lists' piles, each keeping its `variant`** (user schema v53, issue #561): a pile
    // belongs to one list, so the copy's theory cards are remapped onto the copy's theory piles
    // through the same map, and a theory pile that shares a name with a live one stays two piles.
    let categories: Vec<(i64, String, String, String, bool, i64, String)> = tx
        .prepare(
            "SELECT id, variant, name, kind, is_active, sort_order, origin FROM deck_categories
              WHERE deck_id = ?1 ORDER BY id",
        )
        .map_err(|e| e.to_string())?
        .query_map(params![id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    let mut category_map: HashMap<i64, i64> = HashMap::new();
    for (old, variant, name, kind, is_active, sort_order, origin) in categories {
        // **`origin` is copied rather than re-decided**, and it is the fourth write site of a
        // column with only four ([`crate::deck_meta::DeckCategoryRow::origin`]). Duplicating a
        // deck copies its piles; it does not *make* them, so a pile the app invented stays
        // `'auto'` and one the reader made stays `'user'`. Defaulting the copy to `'user'`
        // would quietly give the duplicate a different shape from its original — every auto
        // pile in it drawing empty — and letting this INSERT fall through to the column's
        // DEFAULT is exactly how that would happen.
        let new: i64 = tx
            .query_row(
                "INSERT INTO deck_categories
                    (deck_id, variant, name, kind, is_active, sort_order, origin,
                     created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, unixepoch(), unixepoch())
                 RETURNING id",
                params![copy, variant, name, kind, is_active, sort_order, origin],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        category_map.insert(old, new);
    }

    // **The default pile is remapped, not copied** — and it is the one `decks` column the
    // `INSERT … SELECT` above deliberately leaves at its own DEFAULT for that reason. It holds a
    // `deck_categories.id`, and the copy's piles are the new rows just written, so carrying the
    // number across verbatim would point the duplicate at a pile of the *original* — the exact
    // failure the id map exists to prevent for `deck_cards`, and a quieter one here, because
    // nothing would break: adds would simply file into a column the reader is not looking at.
    //
    // `AUTO_CATEGORY` is the answer for a source that was already on Auto (it is in no map, and
    // it is what the copy was born with) and for a source pointing at a pile that has gone,
    // which the clean-up in [`crate::deck_meta::delete_category`] means cannot happen and which
    // is the honest answer if it ever does.
    let source_default: i64 = tx
        .query_row(
            "SELECT default_category_id FROM decks WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if let Some(mapped) = category_map.get(&source_default) {
        tx.execute(
            "UPDATE decks SET default_category_id = ?2 WHERE id = ?1",
            params![copy, mapped],
        )
        .map_err(|e| e.to_string())?;
    }

    // **The labels are not copied, and since schema v21 there is nothing to copy.** A duplicate
    // used to get its own `deck_labels` rows and a map from the original's ids to them, because a
    // label belonged to a deck and the copy needed its own. A label is one app-wide row now, so the
    // copied cards keep the very `label_id` they had: the duplicate wears the same labels as its
    // original, which is what a reader duplicating a deck means by "the same deck".

    // `needs_review` travels with the row: the sentence says this printing left the card
    // database, which is just as true of the copy.
    let cards: Vec<CopiedCard> = tx
        .prepare(
            "SELECT category_id, label_id, variant, card_id, set_code, collector_number, lang,
                    name, quantity, needs_review, finish
               FROM deck_cards WHERE deck_id = ?1 ORDER BY id",
        )
        .map_err(|e| e.to_string())?
        .query_map(params![id], |r| {
            Ok(CopiedCard {
                category_id: r.get(0)?,
                label_id: r.get(1)?,
                variant: r.get(2)?,
                card_id: r.get(3)?,
                set_code: r.get(4)?,
                collector_number: r.get(5)?,
                lang: r.get(6)?,
                name: r.get(7)?,
                quantity: r.get(8)?,
                needs_review: r.get(9)?,
                // **Copied, like the pile's `origin` two functions up and for its reason**: a
                // duplicate has the same shape as its original, so a deck of foils duplicated
                // is a deck of foils. Left out, the copy would be a deck of regular cards with
                // a different total, silently.
                finish: r.get(10)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    for card in cards {
        tx.execute(
            "INSERT INTO deck_cards
                (deck_id, category_id, variant, card_id, set_code, collector_number, lang,
                 name, label_id, quantity, needs_review, finish, created_at, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12, unixepoch(), unixepoch())",
            params![
                copy,
                category_map.get(&card.category_id),
                card.variant,
                card.card_id,
                card.set_code,
                card.collector_number,
                card.lang,
                card.name,
                // Verbatim: the label is the app's, so the copy wears the very same row.
                card.label_id,
                card.quantity,
                card.needs_review,
                card.finish,
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    // **The copy's history, not the original's, and one line rather than one per card.** The
    // copy is a new deck and its history begins the way [`create_deck`]'s does; the cards it
    // arrived with are not edits anyone made to it, and N `add` rows for one press would read
    // as a deck someone typed out. The original is untouched and records nothing at all — it
    // was not changed.
    crate::deck_audit::record(
        &tx,
        copy,
        crate::deck_audit::DECK_LEVEL,
        crate::deck_audit::DECK,
        None,
        &json!({ "field": "name", "from": null, "to": copy_name }),
        0,
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    read_deck(conn, copy)?.ok_or_else(|| GONE.to_owned())
}

/// The gallery, archived decks last and most recently touched first.
///
/// **No unsaved draft deck** ([`DeckRow::draft`]): it is the Draft & Packs page's until the
/// reader saves it, and this list is every other deck surface's — the gallery, the pickers, the
/// home widgets, the mirror, the read graph's `decks`. The filter is here rather than in
/// [`DECK_SELECT`] because [`read_deck`] shares that query and must answer a draft: the editor
/// opens one by id.
pub fn list_decks(conn: &Connection) -> Result<Vec<DeckRow>, String> {
    let sql = format!(
        "{DECK_SELECT} WHERE d.draft = 0 ORDER BY d.archived ASC, d.updated_at DESC, d.id DESC"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], deck_row).map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// Every unsaved draft deck ([`DeckRow::draft`]), oldest first — [`list_decks`]' other half, and
/// the Draft & Packs page's own list (`draft_deck_list`, through [`crate::draft_deck::list`]).
pub fn list_draft_decks(conn: &Connection) -> Result<Vec<DeckRow>, String> {
    let sql = format!("{DECK_SELECT} WHERE d.draft = 1 ORDER BY d.id ASC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], deck_row).map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// Every printed mana cost one deck plays, folded by cost string.
///
/// Serialised `camelCase` to the shape `packages/ui/lib/ipc.ts` mirrors by hand, as every DTO here is.
///
/// **A deck with nothing to say is absent rather than empty.** A pile of basics, a deck whose
/// every row has been orphaned by a sync, a deck with no cards at all — all three answer no
/// entry, and the reading side treats a deck it cannot find as a deck with no pips. Shipping an
/// empty `costs` array for each of them would be one object per deck saying nothing.
///
/// **Two lists, and either may be the empty one** (issue #1673): a deck is present when its
/// Actual list *or* its theory list has a cost to fold, so a deck turned to its theory list arrives with
/// `costs: []` and its plan in [`Self::theory_costs`]. Which of the two a tile colours its bar
/// from is TypeScript's (`deckCover.ts`' `tileList`), the same rule that picks its card count.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeckPipCosts {
    pub deck_id: i64,
    /// The Actual (`live`) list's costs — the pile [`DeckRow::card_count`] counts.
    pub costs: Vec<PipCost>,
    /// The theory list's costs — the pile [`DeckRow::theory_card_count`] counts, by the same
    /// three exclusions. Empty on a deck that keeps no plan.
    pub theory_costs: Vec<PipCost>,
}

/// One printed mana cost, and how many copies of it the deck plays.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PipCost {
    /// `cards.mana_cost` **verbatim** — `"{1}{R}"`, and `"{3}{U} // {3}{R}"` for a split card,
    /// which is one string carrying two costs. Rust supplies the string and nothing else;
    /// which of its symbols are pips, and how a hybrid half is counted, is `packages/ui/lib/mana.ts`'s
    /// — this crate's facts/conclusions boundary applied to a colour bar.
    pub cost: String,
    /// The copies summed over every row that shares the cost, so one deck listing four
    /// printings of Lightning Bolt is one entry reading four.
    pub copies: i64,
}

/// The colour bar's facts, for **every** deck in one statement.
///
/// **The `WHERE` clause is [`DeckRow::card_count`]'s, copied from `DECK_SELECT`'s correlated
/// subquery rather than re-derived**, and that is the whole of the definition: the bar is drawn
/// under a tile whose caption already says how many cards the deck has, so a bar counting a
/// different pile than that number counts is a tile disagreeing with itself. The variant is
/// selected rather than filtered — `'live'` and `'theory'` are the two lists, and each folds into
/// its own half of [`DeckPipCosts`] — so the plan's bar counts the pile
/// [`DeckRow::theory_card_count`] counts, by the same three exclusions (issue #1673).
/// `the_colour_bar_reads_the_same_pile_the_gallery_count_does` and
/// `the_theory_bar_reads_the_same_pile_the_theory_count_does` are what keep the literals honest.
///
/// **The `cards` join is inner, and it is the only inner join in this file's reads apart from
/// `deck_categories`.** Everywhere else a `LEFT JOIN cards` is discipline — an orphaned row is a
/// card the reader still owns and must still see. Here it would buy a NULL cost, which the next
/// two predicates drop anyway: `deck_cards` denormalizes the printing and the name, never the
/// mana cost, so a row whose printing has left `cards` has no *printed* cost to contribute and
/// nothing this read could invent for it.
///
/// **A NULL or empty cost is dropped rather than shipped.** Every land is one, and a Commander
/// deck is a third lands: shipping them would be ~35 rows per deck carrying no pip, for a bar
/// that would draw exactly the same.
const PIP_COSTS_SQL: &str = "
SELECT dc.deck_id, dc.variant = 'theory', c.mana_cost, sum(dc.quantity)
  FROM deck_cards dc
  JOIN decks d ON d.id = dc.deck_id AND d.draft = 0
  JOIN deck_categories cat ON cat.id = dc.category_id
  JOIN cards c ON c.id = dc.card_id
 WHERE dc.variant IN ('live','theory')
   AND cat.is_active = 1
   AND cat.kind IN ('main','commander','maybe')
   AND c.mana_cost IS NOT NULL
   AND c.mana_cost <> ''
 GROUP BY dc.deck_id, dc.variant, c.mana_cost
 ORDER BY dc.deck_id, dc.variant, c.mana_cost";

/// What every deck is made of, in mana costs — one round trip for the whole gallery.
///
/// **No parameters, deliberately.** The gallery draws every deck it has at once and a bar under
/// each, so a per-deck read would be one query per tile on a wall that is already one query; and
/// there is nothing to narrow by, because an archived deck is drawn too (behind the disclosure)
/// and its bar is the same fact as any other's. Measured on the dev database — 4 decks, 611
/// `deck_cards` rows — this answers **90 rows** for the whole page.
///
/// The `ORDER BY` is the grouping's, not a contract about presentation: rows arrive deck by deck
/// so the fold below is a single pass, and by cost within a deck so two runs over one database
/// cannot answer in two different orders. What order the *segments* are drawn in is
/// `MANA_KEYS`', on the other side of the wire.
///
/// **An unsaved draft deck has no entry** (the `JOIN decks … d.draft = 0`): the gallery this
/// feeds is [`list_decks`]', which leaves drafts out, and a bar for a tile that is not drawn is
/// a row nobody reads.
pub fn pip_costs(conn: &Connection) -> Result<Vec<DeckPipCosts>, String> {
    let mut stmt = conn.prepare(PIP_COSTS_SQL).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, bool>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    // A fold rather than a `HashMap`, because the statement already delivers the rows grouped:
    // a deck's entries are contiguous, so the only state needed is whether this row belongs to
    // the deck at the end of the list. Within a deck the variant decides which half a cost is
    // filed under, and nothing else.
    let mut out: Vec<DeckPipCosts> = Vec::new();
    for row in rows {
        let (deck_id, theory, cost, copies) = row.map_err(|e| e.to_string())?;
        let last = match out.last_mut() {
            Some(last) if last.deck_id == deck_id => last,
            _ => {
                out.push(DeckPipCosts {
                    deck_id,
                    costs: Vec::new(),
                    theory_costs: Vec::new(),
                });
                out.last_mut().expect("the entry just pushed")
            }
        };
        let list = if theory {
            &mut last.theory_costs
        } else {
            &mut last.costs
        };
        list.push(PipCost { cost, copies });
    }
    Ok(out)
}

/// The colour identity of one deck's command zone, per list — the home page's *Deck colors*
/// widget's fact, for filing a Commander deck under its colour combination.
///
/// **Three answers per list, not two.** `Some("WU")` is a command zone of white and blue;
/// `Some("")` is a **colourless** commander (Kozilek, a Karn) — a deck that *has* a command zone
/// and is filed under colourless; `None` is a list with no card in its command zone at all. The
/// last is the one TypeScript falls back from, to the deck's printed pips ([`pip_costs`]), so
/// folding it into `Some("")` would file every commanderless deck as colourless.
///
/// **Absent rather than empty**, [`DeckPipCosts`]' rule: a deck with no commander in either list
/// answers no entry, and the reading side treats a deck it cannot find as a deck with no command
/// zone.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeckCommanderIdentity {
    pub deck_id: i64,
    /// The Actual (`live`) list's command zone — the union of every card there, partners and a
    /// background alike, as WUBRG letters in that order.
    pub identity: Option<String>,
    /// The theory list's command zone, by the same rule — so a plan that swaps the commander
    /// files under the colours it would become.
    pub theory_identity: Option<String>,
}

/// The command zone's identity letters, one row per list of every deck that has one.
///
/// **The pile is the active `commander` category, and no format is asked.** Which formats have a
/// command zone is `format_specs.commanderRule`, TypeScript's question (the same reason
/// [`bracket_reads`] takes ids rather than a `WHERE format_key`): a deck that filed a card under
/// its Commander pile has said what its commander is, and whether that deck is drawn as a
/// Commander deck is the page's to decide. A pile switched off counts toward nothing, as
/// everywhere else.
///
/// **`cards.color_identity` rather than anything derived here** — Scryfall's precomputed letters
/// already fold in DFC backs, colour indicators and rules-text symbols
/// ([`DeckCardRow::color_identity`]). The join is inner, [`PIP_COSTS_SQL`]'s: a commander whose
/// printing has left `cards` has no identity this read could know, so it contributes nothing —
/// and if it was the only one, the list has no row and answers `None`. A NULL or `''` identity is coalesced to `''`, so a
/// colourless commander still makes a row, and `group_concat` hands the union's raw letters to
/// [`wubrg`].
const COMMANDER_IDENTITIES_SQL: &str = "
SELECT dc.deck_id, dc.variant = 'theory', group_concat(coalesce(c.color_identity, ''), '')
  FROM deck_cards dc
  JOIN decks d ON d.id = dc.deck_id AND d.draft = 0
  JOIN deck_categories cat ON cat.id = dc.category_id
  JOIN cards c ON c.id = dc.card_id
 WHERE dc.variant IN ('live','theory')
   AND cat.is_active = 1
   AND cat.kind = 'commander'
 GROUP BY dc.deck_id, dc.variant
 ORDER BY dc.deck_id, dc.variant";

/// The colour letters in `letters`, once each, in canonical **WUBRG** order — anything else
/// (a stray `C`, a separator) is dropped. A union of `"R"` and `"W"` is `"WR"` whichever
/// commander was filed first, so two decks of one pairing always file under one key.
fn wubrg(letters: &str) -> String {
    "WUBRG".chars().filter(|l| letters.contains(*l)).collect()
}

/// Every deck's command-zone identity, per list — one round trip for the whole home page.
///
/// **No parameters, [`pip_costs`]' reasoning**: the widget files every deck at once, so a
/// per-deck read would be one query per deck for a handful of letters. Ordered by deck id, and
/// an unsaved draft deck has no entry (the `JOIN decks … d.draft = 0`), as in every gallery read.
pub fn commander_identities(conn: &Connection) -> Result<Vec<DeckCommanderIdentity>, String> {
    let mut stmt = conn
        .prepare(COMMANDER_IDENTITIES_SQL)
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, bool>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    // [`pip_costs`]' fold: at most two rows per deck, contiguous, `live` before `theory`.
    let mut out: Vec<DeckCommanderIdentity> = Vec::new();
    for row in rows {
        let (deck_id, theory, letters) = row.map_err(|e| e.to_string())?;
        let last = match out.last_mut() {
            Some(last) if last.deck_id == deck_id => last,
            _ => {
                out.push(DeckCommanderIdentity {
                    deck_id,
                    identity: None,
                    theory_identity: None,
                });
                out.last_mut().expect("the entry just pushed")
            }
        };
        let identity = Some(wubrg(&letters));
        if theory {
            last.theory_identity = identity;
        } else {
            last.identity = identity;
        }
    }
    Ok(out)
}

/// One card of a deck as the bracket estimator reads it — **six fields, and there is no seventh.**
///
/// `packages/ui/features/decks/validation/bracket.ts` is the whole of the audience: `estimateBracket`
/// filters on [`Self::category_active`], dedupes on [`Self::name`], counts
/// [`Self::game_changer`] and the fast mana in [`Self::game_changer_category`], and its `textOf` reads [`Self::oracle_text`] and [`Self::faces`]. That
/// is every field it touches, so this row is its input exactly and not a narrowed [`DeckCardRow`]
/// — which carries thirty-odd columns and a price expression per card, none of which a bracket
/// estimate has any use for.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BracketCardRow {
    /// **`deck_cards.name`, not `cards.name`** — the denormalized column
    /// [`deck_card_select`] reads at the same position. The estimator dedupes on this string
    /// and so does the editor's panel, so a gallery reading the live `cards` row would fold a
    /// renamed or re-worded printing differently from the editor looking at the same deck. It is
    /// also the only name an orphaned row has at all.
    pub name: String,
    /// `cards.game_changer`, with a NULL read as **false**: the column is a list membership, so
    /// "not on the list" and "no row to ask" are one answer here —
    /// [`crate::import::ImportMatch::game_changer`]'s rule, and the estimator's own comment says
    /// a card it knows nothing about must not be counted in either direction.
    pub game_changer: bool,
    /// `cards.game_changer_category` ([`DeckCardRow::game_changer_category`]).
    pub game_changer_category: Option<String>,
    pub oracle_text: Option<String>,
    /// `cards.faces`, a JSON array, **carried as its raw string**: the estimator's `textOf`
    /// parses it and treats a blob it cannot read as no faces at all, which is a rule about a
    /// bracket estimate never being the thing that breaks a deck screen and therefore a rule
    /// that has to live where the estimate does.
    pub faces: Option<String>,
    /// **Always `true` on every row this read emits**, and carried anyway.
    ///
    /// The pile below is already `cat.is_active = 1`, so there is nothing else it could be. It
    /// is on the row because `estimateBracket` opens with `cards.filter(c => c.categoryActive)`
    /// and takes `CardFacts`, the same shape the editor hands it out of a deck it has fully
    /// loaded — where the flag really does vary. A row that omitted it would be a second type
    /// for one function, and the day the filter changed the two callers would part company
    /// silently.
    pub category_active: bool,
}

/// Add copies to a category, folding on the grain — the drag-in and the click-to-add write.
///
/// **Either `category_id` or `category_name`**, and at least one ([`NO_CATEGORY`]). An
/// explicit id is a drop onto a column the user pointed at; a name is the add path's "file it
/// where this card belongs", found-or-created through
/// [`crate::deck_meta::category_for_name`] — the word itself is computed in TypeScript
/// (`autoCategoryFor`), because which pile a Sol Ring belongs in is domain logic and this
/// module is plumbing. When both arrive the id wins: it is the more specific instruction, and
/// it is the one a drag carries.
///
/// **`finish` is part of the address, not a column to overwrite.** It joins the grain at schema
/// v18, so an add of the foil copy folds into the pile's foil row and leaves its regular row
/// alone. `None` is the regular copy; [`normalise_finish`] is the fence.
///
/// # A token is never a deck card, and this is where that is made true
///
/// **A printing that is a token or an emblem ([`crate::deck_tokens::is_token_printing`]) — a
/// `token`, `double_faced_token` or `emblem` layout, or a `flip` or `reversible_card` printing
/// whose type line says `Token` or `Emblem` on a face — is filed as a token *entry* instead**,
/// whichever
/// pile it was dropped on (the token-stacks spec §4.6): [`crate::deck_tokens::add_printing_in`]
/// adds one of it to the named list, or steps an entry already holding it up by the quantity,
/// and a token nothing in the deck makes becomes a hand-added one. The finish is the add's own
/// where it names one and the printing's default where it does not. No `deck_cards` row is
/// written, so the deck's size, its validation, its stats and every pile total stay what they
/// were.
///
/// **The routing is here rather than in TypeScript because this is where the card's row is at
/// hand.** Measured 2026-09-26: no drag payload and no add call carries a card's `layout`, so a
/// router in the page would have to thread it through six call sites and would miss the next —
/// while every add path (the Add button, a drop on any pile, quick add, the card menu's `Add
/// to`, a drop on the sidebar's deck entry) ends in this one function.
///
/// ⚠️ **A rerouted add answers [`EntryChange`] with `id: 0`**, and that is a contract rather
/// than a placeholder: no deck card was made, so there is no row for the page to mark as landed
/// or scroll to, and `0` is an id SQLite never assigns. `quantity` is the entry's count after
/// the add and `removed` is `false`. A caller that needs to tell the two answers apart asks
/// `id == 0`.
// Eight, and every one of them is a column of `DECK_CARD_GRAIN` or a value written at it. The
// obvious cure — a struct — would be a shape nothing else in this module has, for a function
// whose whole job is to name one row of one table.
#[allow(clippy::too_many_arguments)]
pub fn add_card(
    conn: &Connection,
    deck_id: i64,
    card_id: &str,
    category_id: Option<i64>,
    category_name: Option<&str>,
    variant: &str,
    finish: Option<&str>,
    quantity: i64,
) -> Result<EntryChange, String> {
    // The id wins when both arrive. Neither arriving is `None`, refused inside and behind the
    // argument fences — where `NO_CATEGORY` has always sat in the refusal order.
    let pile = match (category_id, category_name) {
        (Some(id), _) => Some(AddPile::Id(id)),
        (None, Some(name)) => Some(AddPile::Name(name)),
        (None, None) => None,
    };
    add_card_in(conn, deck_id, card_id, pile, variant, finish, quantity)
}

/// Add copies of one printing to the deck's **other** list — the card menu's `Add to actual` on
/// a theory row and `Add to theory` on an actual one (issue #592).
///
/// `variant` is the list the card goes **into**; `from_category_id` is the pile it sits in now,
/// in the other list. The copies land in the pile of `variant` that stands for that one —
/// [`crate::deck_meta::counterpart_in`], the theory switch's own rule: a predefined zone by kind
/// (a renamed Sideboard still finds the other list's Sideboard), any other pile by name, and a
/// pile the other list lacks made there as a copy of it. The printing and the finish are the
/// caller's exactly, so the add folds on the grain into a row already there like any other.
///
/// Everything after the pile is [`add_card`]'s: the same fold, one `add` history row in the
/// target list, and one undo step whose pile diff takes a pile this made away again. Refused with
/// [`NO_OTHER_LIST`] on a deck without a plan, [`crate::deck_meta::CATEGORY_GONE`] for a pile that
/// is not this deck's, and [`SAME_LIST`] for a pile already in `variant`.
pub fn add_card_to_other_list(
    conn: &Connection,
    deck_id: i64,
    card_id: &str,
    from_category_id: i64,
    variant: &str,
    finish: Option<&str>,
    quantity: i64,
) -> Result<EntryChange, String> {
    add_card_in(
        conn,
        deck_id,
        card_id,
        Some(AddPile::CounterpartOf(from_category_id)),
        variant,
        finish,
        quantity,
    )
}

/// Which pile an add files into, named one of three ways. Not `Pile`, which
/// [`crate::collection_alloc`] already spells.
pub(crate) enum AddPile<'a> {
    /// A pile of the list being written, by id — a drop onto a column.
    Id(i64),
    /// Found or made among the list's piles by name — [`crate::deck_meta::category_for_name`].
    Name(&'a str),
    /// The pile of the list being written that stands for this pile of the other one — found or
    /// made by [`counterpart_pile`].
    CounterpartOf(i64),
}

/// [`add_card`] and [`add_card_to_other_list`], once: the pile is an [`AddPile`], and `None` is
/// [`NO_CATEGORY`].
fn add_card_in(
    conn: &Connection,
    deck_id: i64,
    card_id: &str,
    pile: Option<AddPile<'_>>,
    variant: &str,
    finish: Option<&str>,
    quantity: i64,
) -> Result<EntryChange, String> {
    let fenced = add_fences(conn, card_id, pile, variant, finish, quantity)?;
    let AddFenced {
        variant,
        finish,
        pile,
        printing,
        is_token,
    } = fenced;

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // **The token reroute** — see this function's doc. Before `touch_deck` and the category
    // resolution, because neither belongs to a token: `add_printing_in` touches the deck itself,
    // and a category the name arm would create for a token is a pile nothing will ever fill.
    // Its audit row (kind `deck`, `field: "token"`) and its undo step are both inside that call,
    // in this transaction, so the reroute is as much one press as the card write below.
    // Unreachable from `add_card_to_other_list`, whose card is a deck row, and a token never is.
    if is_token {
        let landed = crate::deck_tokens::add_printing_in(
            &tx,
            deck_id,
            variant,
            card_id,
            finish.as_deref(),
            quantity,
        )?;
        tx.commit().map_err(|e| e.to_string())?;
        return Ok(EntryChange {
            id: 0,
            quantity: landed,
            removed: false,
        });
    }
    touch_deck(&tx, deck_id)?;
    // Read before the resolution below, because that resolution is what can *create* a pile:
    // the diff against this is how an undo knows to take an invented `Ramp` column away again
    // along with the card that made it.
    let categories_before = crate::deck_undo::category_ids(&tx, deck_id)?;
    let mut log = crate::deck_undo::CellLog::default();
    let added = add_row_in(
        &tx,
        deck_id,
        card_id,
        pile,
        variant,
        finish.as_deref(),
        quantity,
        printing,
        &mut log,
    )?;
    let (cells, before) = log.into_parts();
    crate::deck_undo::record_cells(
        &tx,
        added.audit_id,
        deck_id,
        cells,
        before,
        Some(categories_before),
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(added.change)
}

/// What [`add_card_in`] checks before it opens a transaction, in the order a caller hears the
/// refusals — and what the checks found. Shared with `crate::deck_apply`, whose `Add` op is this
/// command one card at a time inside one transaction.
pub(crate) struct AddFenced<'a> {
    pub variant: &'a str,
    pub finish: Option<String>,
    pub pile: AddPile<'a>,
    pub printing: Printing,
    /// The printing is a token or an emblem, filed as a token entry and never as a deck card —
    /// see [`add_card`]'s doc.
    pub is_token: bool,
}

/// [`AddFenced`]'s checks: the variant, the finish, the quantity, the pile's presence, then the
/// printing — reads only, so they run before any transaction is opened. Each refusal is an
/// [`ItemError::Refused`], a read that failed an [`ItemError::Failed`].
pub(crate) fn add_fences<'a>(
    conn: &Connection,
    card_id: &str,
    pile: Option<AddPile<'a>>,
    variant: &'a str,
    finish: Option<&str>,
    quantity: i64,
) -> Result<AddFenced<'a>, ItemError> {
    let variant = crate::deck_meta::valid_variant(variant).map_err(ItemError::Refused)?;
    let finish = normalise_finish(finish).map_err(ItemError::Refused)?;
    // Not `valid_quantity`: *adding* zero copies is a no-op dressed as a write, and would
    // conjure a row out of nothing. The same refusal `collection::add_entry` gives, from the
    // one constant that owns the sentence.
    if quantity <= 0 {
        return Err(ItemError::Refused(ZERO_ADD.to_owned()));
    }
    let Some(pile) = pile else {
        return Err(ItemError::Refused(NO_CATEGORY.to_owned()));
    };
    // `printing_of`, with its two answers kept apart.
    let printing = printing_row(conn, card_id)
        .map_err(ItemError::Failed)?
        .ok_or_else(|| ItemError::Refused(no_such_card(card_id)))?;
    // Asked beside the lookup above rather than folded into it: `printing_of` is shared with
    // `collection_to_deck` and the import, and neither needs the answer — and the question is
    // `deck_tokens`' to own, since it reads the type line as well as the layout. It refuses
    // nothing: whatever it answers is the database's.
    let is_token =
        crate::deck_tokens::printing_is_token(conn, card_id).map_err(ItemError::Failed)?;
    Ok(AddFenced {
        variant,
        finish,
        pile,
        printing,
        is_token,
    })
}

/// What one card add wrote: the answer [`add_card`] gives, the pile the copies landed in, and the
/// history row an undo step keys on.
pub(crate) struct Added {
    pub change: EntryChange,
    pub category_id: i64,
    pub audit_id: i64,
}

/// The deck-card half of [`add_card_in`], **inside the caller's transaction and behind its
/// `touch_deck`**: resolve the pile, note the cell in `log` before the write, fold the copies in,
/// write the `add` history row. Files no step — the caller does, one per press: [`add_card_in`]
/// for itself, `crate::deck_apply` for a whole batch.
// [`add_card`]'s reason, one function down.
#[allow(clippy::too_many_arguments)]
pub(crate) fn add_row_in(
    tx: &Connection,
    deck_id: i64,
    card_id: &str,
    pile: AddPile<'_>,
    variant: &str,
    finish: Option<&str>,
    quantity: i64,
    printing: Printing,
    log: &mut crate::deck_undo::CellLog,
) -> Result<Added, ItemError> {
    let (set_code, collector_number, lang, name) = printing;
    // Inside the transaction because the name and counterpart arms *write*: a category nobody
    // has made yet is made here, and it must not survive a card insert that fails after it.
    //
    // Every arm answers the category's **name** as well as its id, because the history row
    // below names the pile the card went into and a number nobody chose says nothing. The id
    // arms get it free from the fence they run anyway; the name arm trims the caller's string
    // the way `category_for_name` did before storing it, so the arms record the same word for
    // the same category.
    //
    // **Every arm is the list being written** (user schema v53): an id of the other list's
    // pile is refused, a name is found or made among this list's piles only, and a counterpart
    // is this list's pile standing for the other's.
    let (category_id, category) = match pile {
        AddPile::Id(id) => (id, category_of_deck_in(tx, deck_id, variant, id)?),
        AddPile::Name(name) => (
            crate::deck_meta::category_for_name_in(tx, deck_id, variant, name)?,
            name.trim().to_owned(),
        ),
        AddPile::CounterpartOf(source) => {
            let id = counterpart_pile(tx, deck_id, variant, source)?;
            (id, category_of_deck_in(tx, deck_id, variant, id)?)
        }
    };
    // The cell this add is about, read before the INSERT. **The fold is why this is a read
    // rather than "the row was not there"**: an add onto a category that already holds the
    // printing takes it from 2 to 3, so undoing means putting 2 back rather than deleting.
    log.note(
        tx,
        deck_id,
        crate::deck_undo::Cell::card(variant, category_id, card_id),
    )
    .map_err(ItemError::Failed)?;
    // The conflict target is `DECK_CARD_GRAIN` verbatim — the same text the unique index
    // was created from. Anything else is a runtime "ON CONFLICT clause does not match any
    // PRIMARY KEY or UNIQUE constraint" at the first quick-add, which is why it is a
    // constant. The quantities add; `label_id` and `needs_review` are left alone, because the
    // row that is already there is the one the user labelled.
    let sql = format!(
        "INSERT INTO deck_cards
            (deck_id, category_id, variant, card_id, set_code, collector_number, lang, name,
             finish, quantity, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10, unixepoch(), unixepoch())
         ON CONFLICT({grain}) DO UPDATE SET
            quantity = deck_cards.quantity + excluded.quantity,
            updated_at = unixepoch()
         RETURNING id, quantity",
        grain = crate::schema::DECK_CARD_GRAIN
    );
    // Cached: a batch (`crate::deck_apply`) runs this once per card.
    let (id, landed): (i64, i64) = tx
        .prepare_cached(&sql)
        .and_then(|mut stmt| {
            stmt.query_row(
                params![
                    deck_id,
                    category_id,
                    variant,
                    card_id,
                    set_code,
                    collector_number,
                    lang,
                    name,
                    finish,
                    quantity
                ],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
        })
        .map_err(ItemError::failed)?;
    // The copies **added**, never the total the row landed on: the history is a list of
    // changes, and `delta` is what the day header adds up. A fold that took a row from 2 to 3
    // is one copy of history, not three. (`record` refuses only a variant and a kind, both
    // settled by now: what it answers here is the database's.)
    let audit_id = crate::deck_audit::record(
        tx,
        deck_id,
        variant,
        crate::deck_audit::ADD,
        Some((card_id, &name)),
        &json!({ "category": category, "quantity": quantity }),
        quantity,
    )
    .map_err(ItemError::Failed)?;
    Ok(Added {
        change: EntryChange {
            id,
            quantity: landed,
            removed: false,
        },
        category_id,
        audit_id,
    })
}

/// The pile of list `variant` an [`add_card_to_other_list`] files into — the pile standing for
/// `source`, found or made by [`crate::deck_meta::counterpart_in`] — behind the two fences that
/// function does not run, because its other callers are never pointed at a deck without a plan
/// or at a pile of the list they write.
///
/// **In the caller's transaction and behind its `touch_deck`**, the crate's placement rule for a
/// write: a stale editor's dead deck id hears [`GONE`] before it hears that the deck keeps one
/// list. The pile it makes is undone by the caller's step, through `categories_before`.
fn counterpart_pile(
    conn: &Connection,
    deck_id: i64,
    variant: &str,
    source: i64,
) -> Result<i64, ItemError> {
    let keeps_a_plan: bool = conn
        .query_row(
            "SELECT theory_enabled FROM decks WHERE id = ?1",
            params![deck_id],
            |r| r.get(0),
        )
        .map_err(ItemError::failed)?;
    if !keeps_a_plan {
        return Err(ItemError::Refused(NO_OTHER_LIST.to_owned()));
    }
    // `counterpart_in`'s own lookup, so a pile of another deck is `CATEGORY_GONE` here as there.
    let list: String = conn
        .query_row(
            "SELECT variant FROM deck_categories WHERE id = ?1 AND deck_id = ?2",
            params![source, deck_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(ItemError::failed)?
        .ok_or_else(|| ItemError::Refused(crate::deck_meta::CATEGORY_GONE.to_owned()))?;
    if list == variant {
        return Err(ItemError::Refused(SAME_LIST.to_owned()));
    }
    // Its refusals are a variant (settled by `add_fences`) and `CATEGORY_GONE` (the lookup above
    // just found the pile, in this transaction), so it can only fail here — sorted all the same.
    crate::deck_meta::counterpart_in(conn, deck_id, variant, source)
        .map_err(|e| ItemError::sorted(e, &[crate::deck_meta::CATEGORY_GONE]))
}

/// Set an absolute quantity — the stepper write. **Zero removes the row.**
///
/// The wishlist's asymmetry, for the wishlist's reason: `deck_cards.quantity` carries
/// `CHECK (quantity > 0)`, and a category slot at zero holds nothing worth keeping. The
/// collection keeps its zeros because it has a condition, a price and an acquisition story
/// to keep; a deck slot has an intention and nothing else, and an intention the user
/// stepped down to none of is a withdrawn intention.
///
/// A negative number is refused through the one [`valid_quantity`], and the refusal matters
/// more here rather than less: in a module where zero legitimately deletes, treating `-1` as
/// close enough to zero would let arithmetic that went wrong upstream destroy a row.
///
/// **A step down on the live list gives the copies back** ([issue
/// #1494](https://github.com/Msgaihede/mtg-grimoire/issues/1494)). The editor routes a live cut
/// through [`crate::collection_alloc::deck_to_collection`] when it knows the row's id, but any
/// caller that does not — the card modal's stepper was one — reached this write, which took the
/// card off the list and left its copies filed under a deck that no longer named them. The rule
/// is that a card leaving the deck sends its cardboard to `Recently removed` whichever press took
/// it out, so the release is here too: [`release_displaced_copies`], never more than the step
/// took and never a copy another row still claims. A theory row and a virtual deck move nothing.
/// The undo step still restores `deck_cards` alone — [`swap_printing`]'s bargain.
pub fn set_card_quantity(
    conn: &Connection,
    deck_id: i64,
    card_id: &str,
    category_id: i64,
    variant: &str,
    finish: Option<&str>,
    quantity: i64,
) -> Result<EntryChange, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    let finish = normalise_finish(finish)?;
    valid_quantity(quantity, "deck quantity")?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    touch_deck(&tx, deck_id)?;
    let category = category_of_deck(&tx, deck_id, variant, category_id)?;

    if quantity == 0 {
        let mut log = crate::deck_undo::CellLog::default();
        let removed = remove_row_in(
            &tx,
            deck_id,
            card_id,
            category_id,
            &category,
            variant,
            finish.as_deref(),
            Some(&mut log),
        )?;
        // Nothing else in this arm records a step: a stepper that lands on a slot already empty
        // removed nothing, so it records nothing — this is the one place the "every write records
        // a row" rule gives way, and it gives way to the truth. A `remove` of zero copies would be
        // a history of a change that never happened.
        if let Some(removed) = &removed {
            let (cells, before) = log.into_parts();
            crate::deck_undo::record_cells(&tx, removed.audit_id, deck_id, cells, before, None)?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        // A slot the caller wanted empty and that is empty: like `remove_entry`, a delete
        // that finds nothing already has what it wanted. There is no row left to name, so
        // the id is 0 — the only thing this path reports is that the slot is gone.
        return Ok(EntryChange {
            id: removed.map_or(0, |r| r.id),
            quantity: 0,
            removed: true,
        });
    }

    // The row as it is now, read before the write — [`current_row`], which says why.
    let current = current_row(
        &tx,
        deck_id,
        card_id,
        category_id,
        variant,
        finish.as_deref(),
    )?;

    // Read whole rather than rebuilt from `current`: the step has to put the **label** and any
    // `needs_review` sentence back too. `current` answers what the history line needs and is
    // deliberately not widened to answer both questions.
    let cells = vec![crate::deck_undo::Cell::card(variant, category_id, card_id)];
    let before = crate::deck_undo::read_cells(&tx, deck_id, &cells)?;

    // The [`crate::collection::GONE`] asymmetry: an *adjustment* to a row that is not there
    // could not do what it was asked. Putting a card into a category is [`add_card`].
    let (id, was, name) = current.ok_or_else(|| card_gone(&category))?;
    tx.execute(
        "UPDATE deck_cards SET quantity = ?6, updated_at = unixepoch()
          WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?3 AND variant = ?4
            AND coalesce(finish, '') = coalesce(?5, '')",
        params![deck_id, card_id, category_id, variant, finish, quantity],
    )
    .map_err(|e| e.to_string())?;
    // A step down gives back the copies it stepped off, a step up moves nothing.
    release_displaced_copies(
        &tx,
        deck_id,
        variant,
        card_id,
        finish.as_deref(),
        was - quantity,
    )?;
    let audit_id = crate::deck_audit::record(
        &tx,
        deck_id,
        variant,
        crate::deck_audit::QUANTITY,
        Some((card_id, &name)),
        &json!({ "category": category, "from": was, "to": quantity }),
        quantity - was,
    )?;
    crate::deck_undo::record_cells(&tx, audit_id, deck_id, cells, before, None)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(EntryChange {
        id,
        quantity,
        removed: false,
    })
}

/// One row of a pile at the grain, as `(id, quantity, name)` — read before a write changes it.
///
/// The history needs all three columns — the count it is moving *from*, and the name the line
/// will be read by once the row is gone — and reading them before the write is also what lets
/// [`set_card_quantity`]'s `quantity` branch report both numbers, which `RETURNING` cannot:
/// SQLite's `RETURNING` on an UPDATE answers the **new** row, so the old value is unrecoverable a
/// statement later.
///
/// **`coalesce(finish, '') = coalesce(?5, '')` rather than `finish IS ?5`**, so that this WHERE is
/// the same test `DECK_CARD_GRAIN`'s index is built on and the two can never mean different
/// things. Since v18 a pile can hold the regular copy and the foil as two rows, and a stepper
/// aimed at one must not find the other.
fn current_row(
    tx: &Connection,
    deck_id: i64,
    card_id: &str,
    category_id: i64,
    variant: &str,
    finish: Option<&str>,
) -> Result<Option<(i64, i64, String)>, String> {
    tx.prepare_cached(
        "SELECT id, quantity, name FROM deck_cards
          WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?3 AND variant = ?4
            AND coalesce(finish, '') = coalesce(?5, '')",
    )
    .and_then(|mut stmt| {
        stmt.query_row(
            params![deck_id, card_id, category_id, variant, finish],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
    })
    .map_err(|e| e.to_string())
}

/// What [`remove_row_in`] took out: the row's id, the `remove` history row, and the copies the
/// release filed into `Recently removed`.
pub(crate) struct RemovedRow {
    pub id: i64,
    pub audit_id: i64,
    pub released: Released,
}

/// Take one row out of a pile — [`set_card_quantity`]'s zero, **inside the caller's transaction
/// and behind its `touch_deck` and [`category_of_deck`] fence** (`category` is the name that fence
/// answered). `None` when there was no row: nothing written, no history.
///
/// The copies the row was holding leave the deck with it (issue #1494), through
/// [`release_displaced_copies`] — a theory row and a virtual deck move nothing — and the history
/// is one `remove` row. **The step is the caller's**: `log` is noted with the cell before the
/// delete when the caller will file one ([`set_card_quantity`] always; `crate::deck_apply` except
/// for a live cut, whose argument is [`crate::collection_alloc::deck_to_collection`]'s), and is
/// `None` when it will not.
// [`add_card`]'s reason: every argument names the row.
#[allow(clippy::too_many_arguments)]
pub(crate) fn remove_row_in(
    tx: &Connection,
    deck_id: i64,
    card_id: &str,
    category_id: i64,
    category: &str,
    variant: &str,
    finish: Option<&str>,
    log: Option<&mut crate::deck_undo::CellLog>,
) -> Result<Option<RemovedRow>, ItemError> {
    let Some((id, was, name)) = current_row(tx, deck_id, card_id, category_id, variant, finish)
        .map_err(ItemError::Failed)?
    else {
        return Ok(None);
    };
    if let Some(log) = log {
        // Read whole: the step has to put the **label** and any `needs_review` sentence back
        // too, and a delete takes all of it.
        log.note(
            tx,
            deck_id,
            crate::deck_undo::Cell::card(variant, category_id, card_id),
        )
        .map_err(ItemError::Failed)?;
    }
    tx.prepare_cached(
        "DELETE FROM deck_cards
          WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?3 AND variant = ?4
            AND coalesce(finish, '') = coalesce(?5, '')",
    )
    .and_then(|mut stmt| stmt.execute(params![deck_id, card_id, category_id, variant, finish]))
    .map_err(ItemError::failed)?;
    // The copies the row was holding leave the deck with it (issue #1494) — see
    // [`set_card_quantity`]'s doc on why the stepper's own write gives them back. Its refusals
    // are the three a hand-edited folder table can give (no `Recently removed`, a backing row
    // gone or short under it); anything else is the database's.
    let released =
        release_displaced_copies(tx, deck_id, variant, card_id, finish, was).map_err(|e| {
            ItemError::sorted(
                e,
                &[
                    crate::collection_alloc::NO_REMOVED_FOLDER,
                    crate::collection::GONE,
                    crate::collection_alloc::NOT_THAT_MANY,
                ],
            )
        })?;
    // `reason` is null and stays null from here: the reconciler is the only writer that could
    // ever have one to give, and it does not delete — it flags. The key is in the shape so a
    // later caller that *does* remove a card for a stated reason has somewhere to put it, rather
    // than a second payload shape for one kind.
    let audit_id = crate::deck_audit::record(
        tx,
        deck_id,
        variant,
        crate::deck_audit::REMOVE,
        Some((card_id, &name)),
        &json!({ "category": category, "quantity": was, "reason": null }),
        -was,
    )
    .map_err(ItemError::Failed)?;
    Ok(Some(RemovedRow {
        id,
        audit_id,
        released,
    }))
}

/// Empty one category of one variant — the pile's right-click `Clear stack`.
///
/// ## Why this is a command and not a loop over [`set_card_quantity`]
///
/// The frontend already holds every row of the pile, so stepping each to zero would work — and
/// would be a transaction, a move across the deck boundary and a `["decks"]` invalidation **per
/// card**, which on a forty-card pile is forty of each. That is the same arithmetic that made
/// [`crate::import::commit_import`] a command rather than a loop over `add_card`, and the
/// answer is the same: one transaction, one history row.
///
/// ## Scope: this variant, which is the pile's own
///
/// A clear is not a delete: the pile survives, and what a reader is pointing at when they clear
/// a stack is the list on screen. So the `WHERE` carries `variant` like every other card command.
/// Since user schema v53 a pile belongs to one list and [`category_of_deck`] refuses a `variant`
/// that is not the pile's, so the scope is the pile's own list and there is no other list's half
/// of it to leave standing — the distinction this section used to draw against
/// [`crate::deck_meta::delete_category`], while a pile was shared by both lists, no longer arises.
///
/// ## An empty pile writes nothing
///
/// Not merely an optimisation — [`set_card_quantity`]'s zero arm makes the same choice for the
/// same reason, and states it: a `remove` row of zero copies is a history of a change that never
/// happened. So no `touch_deck`, no audit row and nothing moved in the collection, and the
/// deck's `updated_at` does not move because somebody opened a menu on an empty column. The UI
/// greys the row in that state; this is the fence behind it, since a pile can empty under an
/// open menu.
///
/// ## The copies come back
///
/// A `deck_cards` row is an intention; a row in the deck's **group** is a card the reader
/// physically owns, and clearing a pile does not stop them owning it. So every copy the group
/// holds for a `live` row of this pile is filed into `Recently removed` first, through
/// [`release_live_copies`] — the same act [`crate::collection_alloc::deck_to_collection`]
/// performs one card at a time, in bulk. Left undone, the copies would stay filed under a deck
/// that has never heard of them: invisible, and unavailable to every other deck for ever.
///
/// **The `theory` variant moves nothing**, and not as an optimisation: a plan holds no cards, so
/// there is nothing in any folder behind a theory row —
/// [`crate::collection_alloc::THEORY_HOLDS_NOTHING`], which is a refusal there and simply an
/// empty loop here.
///
/// **Undo puts the list back and not the custody.** [`crate::deck_undo`] restores `deck_cards`
/// cells; the copies have gone to `Recently removed` and stay there, so an undone clear reads
/// with its owned counts at zero until the reader files them again. That is exactly where a cut
/// card leaves them — [`crate::collection_alloc::deck_to_collection`] records no step at all —
/// and teaching the journal about collection rows is a change to what a step *is*.
///
/// Answers the copies removed — **copies, not rows**, which is what the confirmation counted and
/// what `delta` means in the history. It counts `deck_cards`, never the copies that moved: the
/// two can differ where the group holds fewer copies than the list claims, and what the reader
/// is told they cleared is what left the deck.
pub fn clear_category(
    conn: &Connection,
    deck_id: i64,
    category_id: i64,
    variant: &str,
) -> Result<i64, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // The fence before the count, as every card command opens: a category of *another* deck
    // must not be counted, let alone emptied, and nothing in the DDL says so.
    let category = category_of_deck(&tx, deck_id, variant, category_id)?;
    // Summed **before** the delete, and in copies rather than rows — two printings at 2 and 3
    // is 5 cards, which is the number the confirmation quoted and the number the day header
    // adds up. `delete_category` counts the same way one module over.
    let cleared: i64 = tx
        .query_row(
            "SELECT coalesce(sum(quantity), 0) FROM deck_cards
              WHERE deck_id = ?1 AND category_id = ?2 AND variant = ?3",
            params![deck_id, category_id, variant],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if cleared == 0 {
        return Ok(0);
    }
    // One wide cell — the whole pile of the one variant, which is exactly what the DELETE
    // below takes and exactly what an undo has to put back. `cleared` is copies and cannot
    // rebuild the rows; this is the only record of what was in the pile.
    let cells = vec![crate::deck_undo::Cell::pile(variant, category_id)];
    let before = crate::deck_undo::read_cells(&tx, deck_id, &cells)?;
    // **This pile and no other**, which is the whole of what this site adds: `Some(category_id)`
    // is the scope the DELETE below takes, and `release_live_copies` owns everything else about
    // the release — the `live` fence included, so `theory` is a loop that never runs here.
    release_live_copies(&tx, deck_id, variant, Some(category_id))?;
    tx.execute(
        "DELETE FROM deck_cards WHERE deck_id = ?1 AND category_id = ?2 AND variant = ?3",
        params![deck_id, category_id, variant],
    )
    .map_err(|e| e.to_string())?;
    touch_deck(&tx, deck_id)?;
    // `REMOVE` with **no card**, which is `commit_import`'s replace row exactly: the event is
    // about a pile rather than about a printing, and there is no one name to file it under.
    // `action` is what tells the two apart in `auditText.ts` — that renderer reads a bare
    // `remove` as "Removed n × a card", which is a sentence about a card this row does not have.
    let audit_id = crate::deck_audit::record(
        &tx,
        deck_id,
        variant,
        crate::deck_audit::REMOVE,
        None,
        &json!({ "action": "clear", "category": category, "cards": cleared }),
        -cleared,
    )?;
    crate::deck_undo::record_cells(&tx, audit_id, deck_id, cells, before, None)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(cleared)
}

/// Empty a whole list — Deck settings' `Clear live list…`/`Clear theory list…`, which is
/// [`clear_category`] one scope
/// out (issue #281).
///
/// ## Why this is a command and not a loop over [`clear_category`]
///
/// The editor already knows every pile on screen, so clearing them one at a time would work —
/// and would be a transaction, a walk across the deck boundary, a `["decks"]` invalidation and
/// a **history row** per pile, which on a nine-column Commander deck is nine of each and nine
/// lines under one day header for one press. That is [`clear_category`]'s own arithmetic at the
/// next scope up, and the answer is the one [`crate::import::commit_import`] reached: one
/// transaction, one invalidation, one line of history for one press.
///
/// ## Scope: this variant, and deliberately not both
///
/// [`clear_category`]'s rule, unchanged by dropping the category from the `WHERE`. What a
/// reader is pointing at when they empty a deck is the list in front of them, so the live list
/// and the theory list go one press at a time and the confirmation says which one went. **The
/// piles themselves survive**: a clear is not [`crate::deck_meta::delete_category`], and a
/// reader emptying a deck to build it again keeps the columns they built it in.
///
/// ## The two things a later reader will get wrong
///
/// **The answer is copies, never rows.** Two printings at 2 and 3 is `5` — the number the
/// confirmation quoted and the number `delta` means in the history. How many `deck_cards` rows
/// the DELETE took is not a number anybody is shown, and the two differ the moment a deck holds
/// a printing twice.
///
/// **The live release is what keeps a cleared deck's cards findable.** A `deck_cards` row is an
/// intention; a row in the deck's **group** is a card the reader physically owns, and emptying
/// the list does not stop them owning it. So every copy the group holds behind a `live` row is
/// filed into `Recently removed` first, through [`release_live_copies`] — the same act
/// [`crate::collection_alloc::deck_to_collection`] performs one card at a time. Left undone,
/// clearing a deck would leave *every* copy of it filed under a deck that has never heard of
/// them: invisible on the Collection page, unavailable to every other deck, and with nothing
/// anywhere to say where they went. **`theory` releases nothing**, and not as an optimisation —
/// a plan holds no cards ([`crate::collection_alloc::THEORY_HOLDS_NOTHING`]), so the loop simply
/// never runs.
///
/// ## An empty list writes nothing
///
/// [`clear_category`]'s early return, for its reason: a `remove` row of zero copies is a history
/// of a change that never happened, so no `touch_deck`, no audit row and no undo step.
/// `commit_import`'s replace mode makes the same call in the same words — a replace that found
/// nothing to clear writes no `remove` row at all.
///
/// **Undo puts the list back and not the custody** — [`clear_category`]'s note at this scope:
/// the copies have gone to `Recently removed` and stay there, so an undone clear reads with its
/// owned counts at zero until the reader files them again.
pub fn clear_variant(conn: &Connection, deck_id: i64, variant: &str) -> Result<i64, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // **No `category_of_deck` fence**, which is not an omission: this command takes no category
    // to check, and `deck_id` is the whole scope. Every row it can reach belongs to the deck the
    // caller named by construction.
    //
    // Summed **before** the delete, and in copies rather than rows — [`clear_category`]'s count,
    // one scope out.
    let cleared: i64 = tx
        .query_row(
            "SELECT coalesce(sum(quantity), 0) FROM deck_cards
              WHERE deck_id = ?1 AND variant = ?2",
            params![deck_id, variant],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if cleared == 0 {
        return Ok(0);
    }
    // One wide cell per pile that actually holds something — [`clear_category`]'s single cell,
    // as many times as there are columns with cards in them. `cleared` is copies and cannot
    // rebuild a row; these are the only record of what the list contained.
    //
    // **Not `read_variant`**, which is the other shape in that module and would answer the same
    // rows here: it pairs with `record_variant`'s `Op::Variant`, and a step whose "before" was
    // read over one scope and whose "after" is read over another is a pair that does not
    // reverse. `record_cells` reads its own "after" through `read_cells` over these very cells,
    // so these cells are what the "before" has to come from.
    let piles: Vec<i64> = tx
        .prepare(
            "SELECT DISTINCT category_id FROM deck_cards
              WHERE deck_id = ?1 AND variant = ?2
              ORDER BY category_id",
        )
        .and_then(|mut s| {
            s.query_map(params![deck_id, variant], |r| r.get(0))?
                .collect()
        })
        .map_err(|e| e.to_string())?;
    let cells: Vec<crate::deck_undo::Cell> = piles
        .into_iter()
        .map(|category_id| crate::deck_undo::Cell::pile(variant, category_id))
        .collect();
    let before = crate::deck_undo::read_cells(&tx, deck_id, &cells)?;
    // **The whole list**, which `None` says — [`clear_category`]'s call with the one argument
    // that differs between the two scopes, exactly as the DELETE below is its DELETE with
    // `category_id` dropped from the `WHERE`.
    release_live_copies(&tx, deck_id, variant, None)?;
    tx.execute(
        "DELETE FROM deck_cards WHERE deck_id = ?1 AND variant = ?2",
        params![deck_id, variant],
    )
    .map_err(|e| e.to_string())?;
    touch_deck(&tx, deck_id)?;
    // `REMOVE` with **no card**, [`clear_category`]'s row with one field moved: `scope` is what
    // tells `auditText.ts` this line is about a whole list rather than one pile, and there is no
    // `category` because there was no category — a clear of the deck names none, and a renderer
    // that read a missing name as a pile called `undefined` is exactly what the field prevents.
    let audit_id = crate::deck_audit::record(
        &tx,
        deck_id,
        variant,
        crate::deck_audit::REMOVE,
        None,
        &json!({ "action": "clear", "scope": "deck", "cards": cleared }),
        -cleared,
    )?;
    crate::deck_undo::record_cells(&tx, audit_id, deck_id, cells, before, None)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(cleared)
}

/// Move every copy from one category to another, in one transaction, folding into the row the
/// target category already holds. **Within one variant**: a move is a re-filing, never a
/// promotion of a theory row into the live deck.
///
/// The identity travels **from the moved row**, never from a fresh `cards` lookup: a deck
/// whose printing left the card database is exactly the deck whose scratchpad someone is
/// tidying, and a move that needed the id to resolve would refuse the one row that most
/// needs moving.
///
/// `label_id` travels with it too, where the printing does — a label is the user's word about
/// *this card in this deck*, and re-filing it is not a reason to lose it. **A fold keeps one as
/// well** (issue #643): the row the target already holds keeps its own label, and takes the
/// moved row's only where it has none — so a label falls off when the reader removes it or the
/// card, never because the card changed piles.
///
/// **Either `to_category_id` or `to_category_name`**, and at least one ([`NO_CATEGORY`]) —
/// [`add_card`]'s two-arm target, copied deliberately rather than approximated, because the two
/// commands are answering the same question about the same table. An explicit id is a drop onto
/// a column the reader pointed at; a name is the quick zones' `Auto`, found-or-created through
/// [`crate::deck_meta::category_for_name`], with the word itself computed in TypeScript
/// (`autoCategoryFor`) because which pile a Sol Ring belongs in is domain logic and this module
/// is plumbing. When both arrive the id wins, for `add_card`'s reason: it is the more specific
/// instruction.
///
/// **The name arm is why this resolves inside the transaction and why `from == to` is checked
/// after it and not before.** A refile whose target does not exist yet *writes* — the category
/// is made here — and a card whose rule names the pile it is already in has to be answered
/// `Ok`, not moved; neither is knowable until the name has been resolved.
///
/// Answers the id of the category the copies are now in, which for the name arm is the only way
/// a caller learns what was found or made. The caret follows a moved card to its new pile, so
/// that id is not a convenience.
// [`add_card`]'s reason, one command over.
#[allow(clippy::too_many_arguments)]
pub fn move_card(
    conn: &Connection,
    deck_id: i64,
    card_id: &str,
    from_category_id: i64,
    to_category_id: Option<i64>,
    to_category_name: Option<&str>,
    variant: &str,
    finish: Option<&str>,
) -> Result<i64, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    // Addresses the row; **never written**. Moving the foil copy to another pile leaves it the
    // foil copy — the reader moved a card, they did not change what it is.
    let finish = normalise_finish(finish)?;
    if to_category_id.is_none() && to_category_name.is_none() {
        return Err(NO_CATEGORY.to_owned());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    touch_deck(&tx, deck_id)?;
    // Read before the resolution below, because that resolution is what can **create** a pile
    // — `add_card`'s rule, and this command grew the same second arm. Undoing a move that
    // invented a `Ramp` column has to take the column away with the card that made it.
    let categories_before = crate::deck_undo::category_ids(&tx, deck_id)?;
    let mut log = crate::deck_undo::CellLog::default();
    let moved = move_in(
        &tx,
        deck_id,
        card_id,
        from_category_id,
        to_category_id,
        to_category_name,
        variant,
        finish.as_deref(),
        &mut log,
    )?;
    // A card filed where it already is wrote nothing, and returns **without committing** — see
    // [`move_in`] — so the `touch_deck` above is rolled back with the transaction.
    let Some(audit_id) = moved.audit_id else {
        return Ok(moved.to);
    };
    let (cells, before) = log.into_parts();
    crate::deck_undo::record_cells(
        &tx,
        audit_id,
        deck_id,
        cells,
        before,
        Some(categories_before),
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(moved.to)
}

/// What [`move_in`] did: the pile the copies are in now, and the `move` history row — `None`
/// when the card was already there and nothing was written.
pub(crate) struct Moved {
    pub to: i64,
    pub audit_id: Option<i64>,
}

/// [`move_card`]'s write, **inside the caller's transaction and behind its `touch_deck`**: both
/// fences, the target's resolution (which can make a pile), the cells noted in `log` before the
/// write, the fold, the `move` history row. Files no step — [`move_card`] files one for itself,
/// `crate::deck_apply` one for a whole batch.
// [`add_card`]'s reason, one command over.
#[allow(clippy::too_many_arguments)]
pub(crate) fn move_in(
    tx: &Connection,
    deck_id: i64,
    card_id: &str,
    from_category_id: i64,
    to_category_id: Option<i64>,
    to_category_name: Option<&str>,
    variant: &str,
    finish: Option<&str>,
    log: &mut crate::deck_undo::CellLog,
) -> Result<Moved, ItemError> {
    // **Both ends are this list's piles** (user schema v53): a move is within one list, and a
    // target of the other list is refused rather than carrying a card across the tabs.
    let from = category_of_deck_in(tx, deck_id, variant, from_category_id)?;
    let (to_category_id, to) = match to_category_id {
        Some(id) => (id, category_of_deck_in(tx, deck_id, variant, id)?),
        // Unreachable past the guard above, and written as a second refusal rather than an
        // `expect` for `add_card`'s reason: an edit that ever drops that guard answers the
        // sentence instead of panicking in a reader's face.
        None => {
            let Some(name) = to_category_name else {
                return Err(ItemError::Refused(NO_CATEGORY.to_owned()));
            };
            (
                crate::deck_meta::category_for_name_in(tx, deck_id, variant, name)?,
                name.trim().to_owned(),
            )
        }
    };
    // **After the resolution, because the name arm cannot answer before it.** A card the rule
    // files where it already is is not an error and is not a move: the caller is told which
    // pile that was, and nothing is written — [`move_card`] returns **without committing**, so
    // its `touch_deck` is rolled back with the transaction. Bumping `updated_at` to leave the
    // list exactly as it was is the thing the id arm's caller-side guard exists to prevent, and
    // a second entrance must not reintroduce it.
    //
    // Nothing can have been created on this path: `category_for_name` answers a **new** id when
    // it makes a pile, and a new id is never a pile the card is already in.
    if from_category_id == to_category_id {
        return Ok(Moved {
            to: to_category_id,
            audit_id: None,
        });
    }
    // The moved row's own denormalized name, read before the move folds it into whatever the
    // target already held — and it is the row's name rather than a fresh `cards` lookup for
    // the reason the identity below travels from the row: an orphan is exactly the card most
    // likely to be getting tidied, and it has no `cards` row left to be named by.
    //
    // This read is also the "is there a row to move" fence, which used to be the `INSERT`'s own
    // affected-row count. Same `WHERE`, same answer, one statement earlier — and earlier is
    // where it belongs, because the alternative is running an INSERT … SELECT that is known to
    // select nothing before discovering it.
    let (_, _, moved_name) = current_row(tx, deck_id, card_id, from_category_id, variant, finish)
        .map_err(ItemError::Failed)?
        .ok_or_else(|| ItemError::Refused(card_gone(&from)))?;
    // **Both** cells, because a move is two changes to one variant and the target's fold is
    // the half that is not obvious: moving onto a category that already holds the printing
    // takes that row from 2 to 3, so undoing means putting the 2 back rather than deleting a
    // row the reader put there separately.
    log.note(
        tx,
        deck_id,
        crate::deck_undo::Cell::card(variant, from_category_id, card_id),
    )
    .map_err(ItemError::Failed)?;
    log.note(
        tx,
        deck_id,
        crate::deck_undo::Cell::card(variant, to_category_id, card_id),
    )
    .map_err(ItemError::Failed)?;
    // `INSERT … SELECT … ON CONFLICT` over the same table: the `WHERE` is what makes it
    // unambiguous to parse, and it is here anyway. `needs_review` comes across with a row
    // that lands in an empty category and is left alone where the target row already exists —
    // the fold's rule in `reconcile::fold_deck_card_into_existing`, for its reason.
    //
    // **`label_id` coalesces where `quantity` sums**, the import's `ON CONFLICT` exactly: the
    // target's own label stands, and a target with none takes the moved row's. Left out of the
    // `DO UPDATE`, re-filing a labelled card onto an unlabelled row of the same printing took the
    // label off it (issue #643).
    //
    // **`finish` is selected across**, so the row lands in the new pile as whatever object it
    // was — and the fold above it is on the five-column grain, so a foil copy moved onto a pile
    // holding the regular one is two rows there rather than one wrong one.
    let sql = format!(
        "INSERT INTO deck_cards
            (deck_id, category_id, variant, card_id, set_code, collector_number, lang, name,
             label_id, finish, quantity, needs_review, created_at, updated_at)
         SELECT deck_id, ?3, variant, card_id, set_code, collector_number, lang, name,
                label_id, finish, quantity, needs_review, unixepoch(), unixepoch()
           FROM deck_cards
          WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?4 AND variant = ?5
            AND coalesce(finish, '') = coalesce(?6, '')
         ON CONFLICT({grain}) DO UPDATE SET
            quantity = deck_cards.quantity + excluded.quantity,
            label_id = coalesce(deck_cards.label_id, excluded.label_id),
            updated_at = unixepoch()",
        grain = crate::schema::DECK_CARD_GRAIN
    );
    // Both cached: a batch (`crate::deck_apply`) runs them once per card.
    tx.prepare_cached(&sql)
        .and_then(|mut stmt| {
            stmt.execute(params![
                deck_id,
                card_id,
                to_category_id,
                from_category_id,
                variant,
                finish
            ])
        })
        .map_err(ItemError::failed)?;
    tx.prepare_cached(
        "DELETE FROM deck_cards
          WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?3 AND variant = ?4
            AND coalesce(finish, '') = coalesce(?5, '')",
    )
    .and_then(|mut stmt| stmt.execute(params![deck_id, card_id, from_category_id, variant, finish]))
    .map_err(ItemError::failed)?;
    // `delta` 0: a move changes no count. The copies are in the deck before and after, and a
    // day roll-up that charged them twice would report a tidy-up as a shopping trip.
    let audit_id = crate::deck_audit::record(
        tx,
        deck_id,
        variant,
        crate::deck_audit::MOVE,
        Some((card_id, &moved_name)),
        &json!({ "from": from, "to": to }),
        0,
    )
    .map_err(ItemError::Failed)?;
    Ok(Moved {
        to: to_category_id,
        audit_id: Some(audit_id),
    })
}

/// What a swap answers: where the copies ended up, and whether they had company.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SwapResult {
    /// The target category already held that printing, so the two rows became one. The UI
    /// says so, because a deck list that silently loses a line reads like a bug.
    pub folded: bool,
    /// The quantity of the row the copies now live in — the **sum**, when `folded`.
    pub quantity: i64,
    /// The finish of the row the copies now live in, `None` for the regular copy. The finish
    /// asked for, except where a printing swap or split lands on a printing not sold in it
    /// ([`landing_finish`], issue #1766) — so a surface open on the row can follow it there.
    pub finish: Option<String>,
}

/// The finish a deck row keeps when its copies move onto **another printing** — the one it had,
/// unless the new printing is known not to be sold in it, and then the regular copy (`None`).
///
/// [`swap_printing`] and [`split_printing`] carry the row's finish across because the reader is
/// choosing which printing a card plays, not which object — the foil copy of one printing becomes
/// the foil copy of the next. But a printing sold in no foil has no foil copy to become: carried
/// blindly, a Surge Foil swapped onto a nonfoil-only full-art printing stayed `foil`, and every
/// surface drew a foil sheen on cardboard that does not exist (issue #1766). Refusing the swap
/// would be wrong too — the reader picked the printing — so the finish yields instead.
///
/// **`None` rather than a guess at another shiny finish**, because NULL already reads through
/// [`played_finish`]: on a printing sold only in etched (or only in foil) it plays that sole
/// finish, and everywhere else it is the plain copy. A printing whose list is unknown — an orphan,
/// or a row with no `finishes` — keeps the finish it had, since nothing says it is wrong.
pub(crate) fn landing_finish(
    conn: &Connection,
    to_card_id: &str,
    finish: Option<String>,
) -> Result<Option<String>, String> {
    let Some(word) = finish else {
        return Ok(None);
    };
    let listed: Vec<String> = printing_finishes(conn, to_card_id)?
        .as_deref()
        .and_then(|json| serde_json::from_str::<Vec<serde_json::Value>>(json).ok())
        .unwrap_or_default()
        .iter()
        .filter_map(serde_json::Value::as_str)
        .filter(|w| crate::schema::FINISHES.contains(w))
        .map(str::to_owned)
        .collect();
    Ok(if listed.is_empty() || listed.contains(&word) {
        Some(word)
    } else {
        None
    })
}

/// Swap a deck card to another printing of the same card: same category, same variant, same
/// copies, folding into whatever that category already holds of the printing swapped to.
///
/// The card pane's "Use this printing", and the one card write whose identity comes from a
/// **fresh `cards` lookup** rather than from the row being changed ([`move_card`]'s comment
/// is the other half of that thought). The reason is the direction of travel: a move keeps a
/// printing the user already chose, while a swap is the user choosing a new one — off a list
/// that was read out of `cards` a second ago. So an id that does not resolve is not an
/// orphan to be preserved, it is a sync that raced the click ([`PRINTING_GONE`]).
///
/// "Of the same card" is **enforced** rather than assumed: the two ids' `oracle_id`s are
/// compared and a mismatch is refused ([`not_the_same_card`]), because every statement below
/// would carry the quantity onto whatever it is handed. The pair that cannot be compared — a
/// `from` printing that has left `cards` — is allowed through; see the guard's comment. It is
/// not the only way to be uncomparable, and the doc would be flattering the guard to stop
/// there: [`oracle_of`] answers `None` for a NULL `oracle_id` as much as for a missing row, so
/// a null on *either* side skips the comparison — and a null on the **to** side would let an
/// unverified cross-card write through, where the `from` side's is the deliberate case above.
/// That is a fence around a nullable column rather than a card anyone can reach: `oracle_id` is
/// NULLABLE and no live row is null, 0 of 116 590 including all 81 reversible printings,
/// because `card_row` falls back to `card_faces[0]`.
///
/// **The row is rewritten in place, so everything attached to it stays** — its label, its age,
/// its sync identity (issue #643). The reader is choosing which printing a card plays, not
/// making a new card, so nothing but the printing columns may change. A **fold** keeps the
/// surviving row's own label and takes the moved row's only where the survivor has none: a
/// label falls off when the reader removes it or the card, never because the art changed.
///
/// `needs_review` is deliberately **not** carried across. The flag says the row's printing
/// left the card database, and a swap onto a printing that is in it is exactly the cure —
/// the rewritten row is clean. A fold leaves the target row's flag alone, [`add_card`]'s
/// rule and the reconciler's.
///
/// One transaction, for the reason [`update_deck`]'s is one: mid-swap the copies are in
/// neither row, or in both, and neither is a state a reader may see.
///
/// # It moves the reader's cardboard, and Ctrl+Z does not bring it back
///
/// [`release_unclaimed_copies`] runs before the commit, so a swap on a deck that was *holding*
/// the old printing files those copies into `Recently removed`. That is the whole point — under
/// [`owned_by_printing`]'s grain they would otherwise sit in this deck's own group claimed by
/// nothing, and [`crate::deck_pull::CANDIDATE_SQL`] excludes every deck group, so no press
/// anywhere could reach them.
///
/// **The undo step does not follow them.** [`crate::deck_undo`] restores `deck_cards` and touches
/// no collection table, so undoing a swap puts the old printing back on the list and leaves its
/// copies in the holding area — a line reading *missing* whose copies are one folder away.
/// [`clear_category`] and [`clear_variant`] already work exactly this way and for the same
/// reason, so this is the file's existing bargain rather than a new one: half an undo that
/// silently re-filed cardboard would be worse than an undo that plainly did not. The way back is
/// the same as theirs — `Import missing cards from collection…`, which `Recently removed` is
/// ranked **second** in so that the very copies this just released are the ones offered first.
pub fn swap_printing(
    conn: &Connection,
    deck_id: i64,
    from_card_id: &str,
    to_card_id: &str,
    category_id: i64,
    variant: &str,
    finish: Option<&str>,
) -> Result<SwapResult, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    // **Addresses the old row, and is carried across where it can be**: the reader is changing
    // which printing the deck plays, not which object it is, so the foil copy of the old
    // printing becomes the foil copy of the new one. It is deliberately *not* a refusal when the
    // new printing is not sold in it — what a reader wants is the printing they picked — so the
    // finish yields to the regular copy instead ([`landing_finish`], issue #1766).
    let finish = normalise_finish(finish)?;
    // Before the transaction, so a no-op does not move `updated_at` and resort the gallery.
    if from_card_id == to_card_id {
        return Err(SAME_PRINTING.to_owned());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    touch_deck(&tx, deck_id)?;
    let category = category_of_deck(&tx, deck_id, variant, category_id)?;

    // The name comes across with the quantity because a refusal below has to say what is in
    // the deck, and the row's own denormalized name is what the deck list is showing. The set
    // code comes across for the history: "swapped `lea` for `m10`" is the whole of what a
    // reader wants from this line, and the row about to be deleted is the only place the
    // *old* one is still written down.
    // The label comes across for a fold: the row the copies land in may be unlabelled.
    let (from_id, quantity, from_name, from_set, from_label): (
        i64,
        i64,
        String,
        String,
        Option<i64>,
    ) = tx
        .query_row(
            "SELECT id, quantity, name, set_code, label_id FROM deck_cards
              WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?3 AND variant = ?4
                AND coalesce(finish, '') = coalesce(?5, '')",
            params![deck_id, from_card_id, category_id, variant, finish],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        // [`set_card_quantity`]'s asymmetry: a swap adjusts a row, and a row that is not in
        // that category is a stale editor. Putting a card into one is [`add_card`].
        .ok_or_else(|| card_gone(&category))?;

    let (set_code, collector_number, lang, name) =
        printing_row(&tx, to_card_id)?.ok_or_else(|| PRINTING_GONE.to_owned())?;
    // The finish the row plays on the new printing — its own, unless that printing is not sold
    // in it (issue #1766). The fold below looks for its target on this finish, not the old one.
    let to_finish = landing_finish(&tx, to_card_id, finish.clone())?;

    // "Another printing of the same card" is this command's whole promise, and nothing below
    // enforces it: the insert carries the quantity onto whatever id it is handed, so a caller
    // that paired the wrong two would turn four Bolts into four Black Lotuses at the same
    // count, silently. Compared here rather than in the UI because the UI is exactly what
    // could be wrong.
    //
    // Both sides have to resolve for there to be a comparison. A **from** printing that is not
    // in `cards` is the deck's orphan row, and its oracle id is unknowable — refusing on
    // "cannot tell" would fence the copies onto a dead printing, which is the one row this
    // command most needs to be able to move (see the doc above: `needs_review` is not carried
    // across, because a swap is the cure).
    if let (Some(from_oracle), Some(to_oracle)) =
        (oracle_of(&tx, from_card_id)?, oracle_of(&tx, to_card_id)?)
    {
        if from_oracle != to_oracle {
            return Err(not_the_same_card(&from_name, &name));
        }
    }

    // **Both printings' cells, and this is the one that makes the fold reversible.** A swap
    // onto a printing the category already holds sums the two rows into one, and the history
    // records only that it `folded` — a boolean cannot say what the two quantities were. These
    // rows can, so undoing a fold splits it back into exactly the two rows it ate.
    let cells = vec![
        crate::deck_undo::Cell::card(variant, category_id, from_card_id),
        crate::deck_undo::Cell::card(variant, category_id, to_card_id),
    ];
    let before = crate::deck_undo::read_cells(&tx, deck_id, &cells)?;

    // The row the category already holds of the printing swapped to, if any — the fold's
    // target, on the grain every card write answers to.
    let landed: Option<(i64, i64)> = tx
        .query_row(
            "SELECT id, quantity FROM deck_cards
              WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?3 AND variant = ?4
                AND coalesce(finish, '') = coalesce(?5, '')",
            params![deck_id, to_card_id, category_id, variant, to_finish],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let (landed, folded) = match landed {
        // Two rows become one, [`set_card_finish`]'s fold: the row that was there keeps its id,
        // its sentence and its own label, and takes the moved row's label only where it has
        // none — a label falls off when the reader removes it, never because the art changed.
        Some((target_id, there)) => {
            tx.execute(
                "UPDATE deck_cards
                    SET quantity = ?2, label_id = coalesce(label_id, ?3), updated_at = unixepoch()
                  WHERE id = ?1",
                params![target_id, there + quantity, from_label],
            )
            .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM deck_cards WHERE id = ?1", params![from_id])
                .map_err(|e| e.to_string())?;
            (there + quantity, true)
        }
        // Nothing to fold into: the row plays the new printing **in place**, so everything the
        // reader attached to it — the label, the row's age, its sync identity, and any column
        // added after this comment — stays. It used to be an insert of a fresh row and a delete
        // of this one, and the insert named no `label_id`, which is how a swap took the label
        // off (issue #643). `needs_review` is cleared, per the doc above.
        None => {
            tx.execute(
                "UPDATE deck_cards
                    SET card_id = ?2, set_code = ?3, collector_number = ?4, lang = ?5, name = ?6,
                        finish = ?7, needs_review = NULL, updated_at = unixepoch()
                  WHERE id = ?1",
                params![
                    from_id,
                    to_card_id,
                    set_code,
                    collector_number,
                    lang,
                    name,
                    to_finish
                ],
            )
            .map_err(|e| e.to_string())?;
            (quantity, false)
        }
    };
    // The line's identity changed and the group did not follow it, which is the hole the exact
    // grain opens: `deck_cards` is rewritten here and no collection table is touched, so the old
    // printing's copies would sit in this deck's group claimed by nothing — and
    // `deck_pull::CANDIDATE_SQL` excludes every deck group, so no press could reach them. The
    // sweep is a no-op on `theory` and on a deck holding exactly what it lists.
    //
    // The old printing's copies go first, and whether or not the plan still names it — the row
    // stopped claiming them, which is a cut of the old printing as far as the box is concerned
    // (issue #1494; see [`release_displaced_copies`]).
    release_displaced_copies(
        &tx,
        deck_id,
        variant,
        from_card_id,
        finish.as_deref(),
        quantity,
    )?;
    release_unclaimed_copies(&tx, deck_id, variant)?;

    // `delta` 0 and the **new** printing's id: the deck holds the same number of the same card
    // and a different printing of it, so the line the history draws is about the row that
    // exists now. `folded` rides along because a deck list that silently loses a line reads
    // like a bug, and the history is the one place that can say it did not.
    let audit_id = crate::deck_audit::record(
        &tx,
        deck_id,
        variant,
        crate::deck_audit::SWAP,
        Some((to_card_id, &name)),
        &json!({
            "category": category,
            "fromSet": from_set,
            "toSet": set_code,
            "folded": folded,
        }),
        0,
    )?;
    crate::deck_undo::record_cells(&tx, audit_id, deck_id, cells, before, None)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(SwapResult {
        folded,
        quantity: landed,
        finish: to_finish,
    })
}

/// What [`split_printing`] says when it is asked to split off no copies at all.
pub const SPLIT_NONE: &str = "A split moves at least one copy.";

/// What [`split_printing`] says when the split would take every copy the row holds.
///
/// A split leaves a row behind by definition; taking all of them is a swap, and the sentence
/// says so rather than quietly doing the other write — the reader pressed *split*, and a line
/// that vanished would read like a bug.
fn split_leaves_none(held: i64) -> String {
    format!(
        "This row holds {held} — a split has to leave at least one behind. To move every copy, \
         change the printing instead."
    )
}

/// Split some of a deck row's copies onto **another printing of the same card**: same
/// category, same variant, same finish — the deck editor's `Split to new printing` (issue #934).
///
/// [`swap_printing`] for part of a row. The row keeps `quantity − copies` of its own printing,
/// and `copies` land on the printing pressed, folding into whatever that category already
/// holds of it ([`SwapResult::folded`]). Every refusal is the swap's — the same printing, a
/// printing `cards` no longer has, two printings of different cards, a row that is not in that
/// pile — plus the two a quantity owes: none, and all of them.
///
/// **One transaction and one history row**, where the page could have made the two writes a
/// split is made of (a quantity step and an add). Two writes would be two Ctrl+Z presses for
/// one act, and a window between them in which the deck holds too many copies or too few.
///
/// **The new row wears the old one's label** — a split is the reader choosing which art some
/// of the copies play, not filing them anew — and a fold keeps the survivor's own label, taking
/// the split row's only where it has none: [`swap_printing`]'s rule.
///
/// It runs [`release_unclaimed_copies`] for the swap's reason, and the swap's bargain about
/// undo holds here too: the history step restores `deck_cards` and no collection table.
#[allow(clippy::too_many_arguments)]
pub fn split_printing(
    conn: &Connection,
    deck_id: i64,
    from_card_id: &str,
    to_card_id: &str,
    category_id: i64,
    variant: &str,
    finish: Option<&str>,
    copies: i64,
) -> Result<SwapResult, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    let finish = normalise_finish(finish)?;
    // Before the transaction, so a refusal does not move `updated_at`.
    if from_card_id == to_card_id {
        return Err(SAME_PRINTING.to_owned());
    }
    if copies < 1 {
        return Err(SPLIT_NONE.to_owned());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    touch_deck(&tx, deck_id)?;
    let category = category_of_deck(&tx, deck_id, variant, category_id)?;

    let (from_id, held, from_name, from_set, from_label): (i64, i64, String, String, Option<i64>) =
        tx.query_row(
            "SELECT id, quantity, name, set_code, label_id FROM deck_cards
              WHERE deck_id = ?1 AND card_id = ?2 AND category_id = ?3 AND variant = ?4
                AND coalesce(finish, '') = coalesce(?5, '')",
            params![deck_id, from_card_id, category_id, variant, finish],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| card_gone(&category))?;
    if copies >= held {
        return Err(split_leaves_none(held));
    }

    let (set_code, collector_number, lang, name) =
        printing_row(&tx, to_card_id)?.ok_or_else(|| PRINTING_GONE.to_owned())?;
    // The copies split off land in the finish the row has, unless the new printing is not sold
    // in it — [`swap_printing`]'s rule (issue #1766).
    let to_finish = landing_finish(&tx, to_card_id, finish.clone())?;
    // [`swap_printing`]'s fence, for its reason: the insert below carries copies onto whatever
    // id it is handed.
    if let (Some(from_oracle), Some(to_oracle)) =
        (oracle_of(&tx, from_card_id)?, oracle_of(&tx, to_card_id)?)
    {
        if from_oracle != to_oracle {
            return Err(not_the_same_card(&from_name, &name));
        }
    }

    // Both printings' cells, so undoing a split that folded puts the target row back at the
    // count it had rather than deleting a row the reader put there separately.
    let cells = vec![
        crate::deck_undo::Cell::card(variant, category_id, from_card_id),
        crate::deck_undo::Cell::card(variant, category_id, to_card_id),
    ];
    let before = crate::deck_undo::read_cells(&tx, deck_id, &cells)?;

    tx.execute(
        "UPDATE deck_cards SET quantity = quantity - ?2, updated_at = unixepoch() WHERE id = ?1",
        params![from_id, copies],
    )
    .map_err(|e| e.to_string())?;
    // `needs_review` is not carried: the copies land on a printing that is in `cards`, which is
    // the swap's cure. A fold leaves the target row's own flag alone.
    let sql = format!(
        "INSERT INTO deck_cards
            (deck_id, category_id, variant, card_id, set_code, collector_number, lang, name,
             label_id, finish, quantity, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11, unixepoch(), unixepoch())
         ON CONFLICT({grain}) DO UPDATE SET
            quantity = deck_cards.quantity + excluded.quantity,
            label_id = coalesce(deck_cards.label_id, excluded.label_id),
            updated_at = unixepoch()
         RETURNING quantity",
        grain = crate::schema::DECK_CARD_GRAIN
    );
    let landed: i64 = tx
        .query_row(
            &sql,
            params![
                deck_id,
                category_id,
                variant,
                to_card_id,
                set_code,
                collector_number,
                lang,
                name,
                from_label,
                to_finish,
                copies,
            ],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    // A fresh row holds exactly the copies split onto it; anything more was already there.
    let folded = landed > copies;
    // The copies split away stop being claimed by the old printing's row — issue #1494, the
    // swap's rule (see [`release_displaced_copies`]).
    release_displaced_copies(
        &tx,
        deck_id,
        variant,
        from_card_id,
        finish.as_deref(),
        copies,
    )?;
    release_unclaimed_copies(&tx, deck_id, variant)?;

    // `swap`'s kind, because `AUDIT_KINDS` is CHECK-constrained and this is the same act on
    // part of a row; `split` is what tells the history's sentence apart (`auditText.ts`).
    let audit_id = crate::deck_audit::record(
        &tx,
        deck_id,
        variant,
        crate::deck_audit::SWAP,
        Some((to_card_id, &name)),
        &json!({
            "category": category,
            "fromSet": from_set,
            "toSet": set_code,
            "split": copies,
            "folded": folded,
        }),
        0,
    )?;
    crate::deck_undo::record_cells(&tx, audit_id, deck_id, cells, before, None)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(SwapResult {
        folded,
        quantity: landed,
        finish: to_finish,
    })
}

/// Change which object a deck row plays: the regular copy, the foil, or the etched one.
///
/// **The same act as [`swap_printing`], one axis over** — the deck plays a different physical
/// object of the same card — so it answers the same [`SwapResult`], folds the same way, and
/// records the same `swap` audit kind rather than a tenth word. `AUDIT_KINDS` is
/// CHECK-constrained and SQLite has no `ALTER … CHECK`, so a new word would mean rebuilding
/// every reader's whole deck history for a spelling; `import::commit_import` met this
/// first and reused `add`/`remove` for the same reason.
///
/// **The fold is the half worth reading.** Setting the foil row of a pile that already holds a
/// regular row is two rows becoming one: the quantities add and the row that moved is deleted.
/// `label_id` and `needs_review` are the **surviving** row's — [`add_card`]'s rule, because the
/// row that was already there is the one the reader labelled — except that a survivor with **no**
/// label takes the moved row's, [`swap_printing`]'s fold exactly: a label falls off when the
/// reader removes it, never because the finish changed (issue #643).
///
/// Three refusals, each its own sentence: [`SAME_FINISH`] for a press that changes nothing,
/// [`FINISH_NOT_SOLD`] for a finish the printing does not come in, and [`GONE`] for a row that
/// is not in that pile.
///
/// **It moves the reader's cardboard and Ctrl+Z does not bring it back**, which is
/// [`swap_printing`]'s section of that name in full and holds here for the same reason one axis
/// over: [`release_unclaimed_copies`] runs before the commit, so setting a line to foil files the
/// regular copies the deck was holding into `Recently removed`, and [`crate::deck_undo`] restores
/// `deck_cards` alone. Read that section rather than a second copy of it.
pub fn set_card_finish(
    conn: &Connection,
    deck_id: i64,
    card_id: &str,
    category_id: i64,
    variant: &str,
    from_finish: Option<&str>,
    to_finish: Option<&str>,
) -> Result<SwapResult, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    let from = normalise_finish(from_finish)?;
    let to = normalise_finish(to_finish)?;
    // Before the transaction, so a no-op does not move `updated_at` and resort the gallery —
    // `swap_printing`'s fence, for its reason. Compared *after* normalising, so that `None` and
    // `Some("nonfoil")` are the one thing they are.
    if from == to {
        return Err(SAME_FINISH.to_owned());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    touch_deck(&tx, deck_id)?;
    let category = category_of_deck(&tx, deck_id, variant, category_id)?;

    // What the printing is actually sold in. A finish the object does not come in is not a
    // choice the reader can make, whatever the menu happened to be drawing — and the menu
    // drawing it at all means the editor is stale, which is the same situation
    // `PRINTING_GONE` covers one command over.
    //
    // Only the **target** is checked. The finish being left may well be one the printing no
    // longer lists — a corpus can change under a stored row — and refusing to move off it
    // would strand the copies on exactly the value the reader is trying to correct.
    if let Some(want) = to.as_deref() {
        let sold: Option<String> = tx
            .query_row(
                "SELECT finishes FROM cards WHERE id = ?1",
                params![card_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .flatten();
        let sold_here = sold
            .as_deref()
            .and_then(|json| serde_json::from_str::<Vec<String>>(json).ok())
            .is_some_and(|list| list.iter().any(|f| f == want));
        if !sold_here {
            return Err(FINISH_NOT_SOLD.to_owned());
        }
    }

    // **One cell, and it names no finish** — which covers *both* rows of this printing in this
    // pile, deliberately. This write moves quantity between them, so a scope naming one would
    // restore half of what it read. See `deck_undo::Cell`.
    let cells = vec![crate::deck_undo::Cell::card(variant, category_id, card_id)];
    let before = crate::deck_undo::read_cells(&tx, deck_id, &cells)?;

    let row: Option<(i64, i64, String, Option<i64>)> = tx
        .query_row(
            "SELECT id, quantity, name, label_id FROM deck_cards
              WHERE deck_id = ?1 AND variant = ?2 AND category_id = ?3 AND card_id = ?4
                AND coalesce(finish, '') = coalesce(?5, '')",
            params![deck_id, variant, category_id, card_id, from],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    // `set_card_quantity`'s asymmetry: an adjustment to a row that is not there could not do
    // what it was asked.
    let (from_id, moved, name, from_label) = row.ok_or_else(|| card_gone(&category))?;

    let landed: Option<(i64, i64)> = tx
        .query_row(
            "SELECT id, quantity FROM deck_cards
              WHERE deck_id = ?1 AND variant = ?2 AND category_id = ?3 AND card_id = ?4
                AND coalesce(finish, '') = coalesce(?5, '')",
            params![deck_id, variant, category_id, card_id, to],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let (quantity, folded) = match landed {
        // Two rows become one. The target keeps its own id, its label and its sentence, and
        // takes the moved row's label only where it has none of its own.
        Some((target_id, there)) => {
            tx.execute(
                "UPDATE deck_cards
                    SET quantity = ?2, label_id = coalesce(label_id, ?3), updated_at = unixepoch()
                  WHERE id = ?1",
                params![target_id, there + moved, from_label],
            )
            .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM deck_cards WHERE id = ?1", params![from_id])
                .map_err(|e| e.to_string())?;
            (there + moved, true)
        }
        // Nothing to fold into: the row changes finish in place and keeps everything else.
        None => {
            tx.execute(
                "UPDATE deck_cards SET finish = ?2, updated_at = unixepoch() WHERE id = ?1",
                params![from_id, to],
            )
            .map_err(|e| e.to_string())?;
            (moved, false)
        }
    };

    // The line's identity changed and the group did not follow it, which is the hole the exact
    // grain opens: `deck_cards` is rewritten here and no collection table is touched, so the old
    // finish's copies would sit in this deck's group claimed by nothing — and
    // `deck_pull::CANDIDATE_SQL` excludes every deck group, so no press could reach them. The
    // sweep is a no-op on `theory` and on a deck holding exactly what it lists.
    //
    // The old finish's copies go first, whether or not the plan still names them — issue
    // #1494, the swap's rule (see [`release_displaced_copies`]).
    release_displaced_copies(&tx, deck_id, variant, card_id, from.as_deref(), moved)?;
    release_unclaimed_copies(&tx, deck_id, variant)?;

    // `delta` 0 and the `swap` kind: the deck holds the same number of the same card, in a
    // different object. `folded` rides along for `swap_printing`'s reason — a deck list that
    // silently loses a line reads like a bug, and the history is the one place that can say it
    // did not. The two finishes travel as the words the column stores, `null` for the regular
    // copy, and `auditText.ts` is what turns them into a sentence.
    let audit_id = crate::deck_audit::record(
        &tx,
        deck_id,
        variant,
        crate::deck_audit::SWAP,
        Some((card_id, &name)),
        &json!({
            "category": category,
            "fromFinish": from,
            "toFinish": to,
            "folded": folded,
        }),
        0,
    )?;
    crate::deck_undo::record_cells(&tx, audit_id, deck_id, cells, before, None)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(SwapResult {
        folded,
        quantity,
        finish: to,
    })
}

// ---------------------------------------------------------------------------------------
// The read, and what is still missing
// ---------------------------------------------------------------------------------------

/// One card in one category of one deck: what it is, what the validation engine needs to
/// judge it, and how much of it the user actually has.
///
/// Three groups of columns, and the split is the design:
///
/// * **The row's own identity** (`name`, `set_code`, `collector_number`, `lang`) — copied
///   from `cards` at write time and `NOT NULL` ever since. A deck whose printing left the
///   card database still says what it is holding.
/// * **The card facts**, every one an `Option`: an orphaned row is still a card in the deck,
///   so the LEFT JOIN answers NULL rather than dropping the line — [`crate::collection`]'s
///   `FROM` discipline, for its reason.
/// * **The availability numbers**, computed at read time and stored on no row.
///
/// `Deserialize` reads the shape this serialises to back: the deck goldens
/// (`packages/ui/features/decks/__golden__/`, [`crate::deck_golden`]) and a host that received
/// `deck_get` as JSON (the MCP server's decklist text) both rebuild rows from it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckCardRow {
    pub id: i64,
    pub card_id: String,
    pub category_id: i64,
    /// The category's own name, as the user wrote it — what a column heading and every
    /// refusal about this row say. Denormalised into the read rather than looked up per row
    /// by the caller, because the editor draws it beside every line.
    pub category_name: String,
    /// `main` | `side` | `commander` | `companion` | `maybe` — **what the rules read**. The
    /// name is the user's and can be anything; the kind is the fixed word the validation
    /// engine sizes, counts copies and judges a commander by.
    pub category_kind: String,
    /// An inactive category counts toward nothing: not size, not copies, not legality, and
    /// [`attribute_owned`] hands it none of the copies the deck holds — so such a row always
    /// reads `owned_quantity` 0, by design and not because the user is short of it.
    pub category_active: bool,
    /// `live` | `theory` — which of the two decks this row belongs to. Every row in one read
    /// carries the same value (the read asks by variant), and it is here so a caller holding
    /// a row can write it back without remembering which list it came from.
    pub variant: String,
    /// The one label this row carries, or none. A label is per-deck data with a name and a
    /// palette colour, resolved here so a row can be drawn without a second lookup — and
    /// `None` on all three fields together, because a label deleted out from under a card sets
    /// `deck_cards.label_id` to NULL rather than deleting the card.
    pub label_id: Option<i64>,
    pub label_name: Option<String>,
    pub label_color: Option<String>,
    pub quantity: i64,
    pub name: String,
    pub set_code: String,
    /// The set's printed name, for the surfaces that show the three-letter code and have room
    /// to say what it stands for on hover — `PF26` is not a word anybody knows.
    ///
    /// **From `cards`, not from `deck_cards`, and so `None` for an orphan.** The code, the
    /// collector number and the card's name are denormalised onto the row precisely so a
    /// printing that has left the corpus is still listed and counted; a set *name* is not part
    /// of that promise, and inventing one for a card this build cannot find would be the only
    /// dishonest field on the row. A caller draws the code alone when this is `None`.
    pub set_name: Option<String>,
    pub collector_number: String,
    pub lang: String,
    pub needs_review: Option<String>,
    pub oracle_id: Option<String>,
    pub mana_cost: Option<String>,
    pub cmc: Option<f64>,
    pub type_line: Option<String>,
    pub oracle_text: Option<String>,
    /// The card's colours as **concatenated letters** (`"WU"`), not a JSON array: that is
    /// what [`crate::card_row`] stores, so that is what is returned. Parsing it as JSON on
    /// the way out would be a second shape for one fact.
    pub colors: Option<String>,
    /// Scryfall's precomputed `color_identity`, in the same letter form. Precomputed is the
    /// point: it already folds in DFC backs, adventures, colour indicators and basic land
    /// types, so one subset check answers CR 903.5c and 903.5d together.
    pub color_identity: Option<String>,
    /// **This printing's** blob, not the oracle card's — the one thing that makes Old School
    /// come out right with no special case. `oldschool` is the only printing-sensitive
    /// legality key (Serra Angel is legal from `lea`, not from `8ed`), and a deck card names
    /// a printing, so each row's own blob answers the question the engine is asking.
    pub legalities: Option<String>,
    /// The printed power and toughness **as text**, because that is what they are: `"*"`,
    /// `"1+*"` and a printed `"0"` all ship in real data.
    ///
    /// Both NULL means *unknown*, never "no P/T box" — see [`fill_unknown_power_toughness`],
    /// which is what makes that true for a database that has not synced since schema v5.
    pub power: Option<String>,
    pub toughness: Option<String>,
    pub layout: Option<String>,
    pub rarity: Option<String>,
    /// The `card_faces` array verbatim: per-face mana cost, MV and P/T live only here, and
    /// Tiny Leaders' per-face MV cap and DFC commander fronts both read them.
    pub faces: Option<String>,
    pub game_changer: Option<bool>,
    /// `cards.game_changer_category` (corpus schema 11): which of the panel's groups a Game Changer
    /// is in, and `None` on any other card, on an orphan, and on a Game Changer whose row
    /// has not been synced since Scryfall published it.
    pub game_changer_category: Option<String>,
    /// The finishes this printing **is sold in**, as the JSON array `cards.finishes` stores —
    /// a fact about the object, and the list a reader may pick [`DeckCardRow::finish`] from.
    ///
    /// It also answers the narrower question the art carries on its own: whether the printing
    /// leaves no choice at all, which is true of 12 366 foil-only and 892 etched-only paper
    /// printings. `None` for an orphan, whose card has left `cards`.
    pub finishes: Option<String>,
    /// JSON, verbatim: Scryfall's `promo_types`, the column the **kind** of foil lives in.
    ///
    /// [`Self::finishes`] says how shiny the object can be and [`DeckCardRow::finish`] which
    /// one this deck sleeves; neither can say *which* shiny, which is issue #160. Handed over
    /// unread — `packages/ui/lib/treatment.ts` owns the naming, and a deck view draws it from that
    /// stored finish rather than from the printing, so a plain copy of a Surge Foil printing
    /// is still drawn plain. `None` for an orphan, whose card has left `cards`.
    pub promo_types: Option<String>,
    /// Which colours of mana this card can **make** — corpus schema 3, and the deck stats
    /// band's own column.
    ///
    /// **Concatenated single letters, `"WU"`, exactly as [`Self::colors`] and
    /// [`Self::color_identity`] are — this is not JSON.** `"C"` is colourless and a rare `"2"`
    /// is Ancient Tomb's kind; both are one character, so the letter form carries the whole
    /// vocabulary. Parsing it as an array on the way out would be a second shape for one fact,
    /// which is the argument [`Self::colors`] makes one field up.
    ///
    /// ⚠️ **Three answers, not two.** `Some("WU")` is *makes white and blue*; `Some("")` is
    /// *makes no mana at all*, which is what [`crate::card_row::CardRow::produced_mana`] writes
    /// for the key Scryfall omits on Lightning Bolt; and `None` means **this `cards` row
    /// predates the column** — a database that has not synced since corpus schema 3 — or that
    /// the row is an orphan with no `cards` row behind it at all.
    /// [`fill_unknown_produced_mana`] is what makes the first of those two temporary: it fills
    /// from `raw` at read time, and once a sync has run there is nothing left for it to do.
    pub produced_mana: Option<String>,
    /// Printed at uncommon on **any** printing of this oracle card. Computed, not read: a
    /// Pauper Commander commander is eligible for having been uncommon *somewhere*, and the
    /// `paupercommander` legality key answers a different question (the 99).
    pub ever_uncommon: bool,
    /// What one copy costs at the marketplace the read was given —
    /// [`crate::sorting::deck_card_price_expr`], which is two rules told apart by
    /// [`DeckCardRow::finish`].
    ///
    /// **A row that names a finish is quoted at that finish and no other.** No fallback: the
    /// reader has said which object is in the sleeve, and a foil row quoted at the nonfoil rate
    /// is a price nobody quoted.
    ///
    /// **A row that names none is quoted at the printing grain**, in whichever finish that
    /// marketplace sells it in: nonfoil where there is a nonfoil price, else foil, else etched.
    /// **The literal `'nonfoil'` this used to pass was a bug** — 13 515 foil-only and 892
    /// etched-only printings have no nonfoil price at any marketplace, so every one of them
    /// read `None` while the search wall quoted the same printing.
    ///
    /// Still never `cards.price_usd`, which is that chain precomputed for the search's `ORDER
    /// BY`: the numbers agree, and what a deck may not do is sum the display column.
    /// The euro etched hole is unchanged in both arms, because it lives in
    /// [`crate::sorting::price_expr`] — an etched printing is unpriced on Cardmarket.
    pub unit_price: Option<f64>,
    /// Which object this row plays: `None` is the regular copy, `Some("foil")` or
    /// `Some("etched")` the premium ones. Schema v18.
    ///
    /// **`None` is the only spelling of regular and `"nonfoil"` never appears here** —
    /// [`normalise_finish`] maps the word away at the command boundary and the column's CHECK
    /// makes any other path a hard error, because two spellings would be two rows on
    /// [`crate::schema::DECK_CARD_GRAIN`] that draw identically on screen and sum apart. It is
    /// the shape `soleFinish` already answers in on the TypeScript side, for the same reason:
    /// nonfoil is the finish a price is assumed to be.
    ///
    /// It is part of the row's **address**, not just its content — a foil copy and a regular
    /// copy of one printing in one pile are two rows, so every card command takes it.
    pub finish: Option<String>,
    /// Copies of this oracle card the allocator secured for this deck, attributed to this
    /// row in the read's own order (see [`read_deck_cards`]) and clamped to what each entry
    /// still holds — so a collection that shrank under a stored claim reads honestly.
    pub owned_quantity: i64,
}

/// One deck and everything in it: the gallery's row, one variant's cards, and **every**
/// category and label the deck owns.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckDetail {
    pub deck: DeckRow,
    pub cards: Vec<DeckCardRow>,
    /// Every category of the deck, in `sort_order`, **never filtered by what is in it**: an
    /// empty category still draws a column (that is where the next card goes) and an inactive
    /// one always draws (that is the affordance for switching it back on). A category list
    /// narrowed to the categories that happen to hold cards would make an empty deck
    /// uneditable.
    ///
    /// Their `card_count` and both `total_price_*` are scoped to the same variant the cards
    /// are.
    pub categories: Vec<DeckCategoryRow>,
    /// Every label **this list is wearing**, most-used first — the fast row of the right-click
    /// menu, and nothing more than that.
    ///
    /// It was "every label of the deck, worn or not" until schema v21, when a label stopped being a
    /// deck's at all. There is no per-deck palette to send any more: what a deck has is cards,
    /// some of which wear a label, and that is what this is. Scoped to the same `variant` the
    /// cards are, because the live list and the theory list are treated as separate decks where
    /// labels are concerned — a menu opened over a theory row offers what the theory list wears.
    ///
    /// **The other labels are one command away and deliberately not here**: `deck_label_all` is the
    /// whole list, which the Labels dialog and the "Add label" dialog read and a context menu does
    /// not want. `deck_get` is the editor's one read and adding an app-wide table to it would
    /// make every deck open pay for a list that changes for reasons no deck knows about.
    pub labels: Vec<DeckLabelRow>,
}

/// One row of `format_specs` — the rules as data (spec §6), handed to the TS engine whole, and
/// to its Rust port ([`crate::deck_rules`]), which reads the same cells.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(Deserialize))]
#[serde(rename_all = "camelCase")]
pub struct FormatSpecRow {
    pub key: String,
    pub display_name: String,
    pub enabled_in_picker: bool,
    pub deck_min: i64,
    pub deck_max: Option<i64>,
    pub max_copies: Option<i64>,
    pub sideboard_max: Option<i64>,
    pub singleton: bool,
    pub requires_commander: bool,
    pub commander_rule: Option<String>,
    pub life: i64,
    pub restricted_semantic: String,
    pub has_legality_data: bool,
    pub max_mana_value: Option<i64>,
    pub allows_companion: bool,
    pub sort_order: i64,
    /// Which platforms the format is playable on — [`crate::schema::GAMES`] words, **split
    /// here** out of the one comma-joined cell `format_specs.games` stores.
    ///
    /// A list rather than the raw string because a string would make every consumer write the
    /// same `split(',')`, and the day one of them wrote `includes()` instead it would answer
    /// that `arena` is playable in `standardbrawl`. Rust supplies the fact as a list; which
    /// formats a picker then offers is TypeScript's conclusion.
    ///
    /// **Never empty**, and the seed is the whole of that guarantee — the column's `NOT NULL`
    /// only stops a NULL, and `''` would split to one empty word. A cell that somehow held one
    /// would take its format out of every filtered picker with nothing on screen saying why,
    /// which is what `a_format_spec_games_cell_holds_only_scryfall_game_words` exists to catch.
    pub games: Vec<String>,
    /// Whether the TS engine judges a deck in this format **at all** — corpus schema 7.
    ///
    /// `false` on one row, `unspecified`: a deck whose format nobody has chosen yet (the ManaBox
    /// CSV import creates them), where any verdict would be about rules the reader never picked.
    /// A cell rather than a key the engine recognises, because the engine's rule is that every
    /// rule is read from data — and `casual`'s row is not this: it still holds a commander zone
    /// to eligibility and a companion to its condition. Rust supplies the fact; the engine
    /// returning no issues for it, and the panel saying "not checked" rather than "legal", are
    /// TypeScript's conclusions.
    pub validates: bool,
}

/// One deck card and every fact about it, as one row.
///
/// Three joins, and each one's kind is a decision:
///
/// * `LEFT JOIN cards` is [`crate::collection`]'s discipline verbatim — an inner join would
///   delete from the view exactly the rows the denormalised columns exist for.
/// * `LEFT JOIN deck_labels` for the same reason at one remove: `deck_cards.label_id` is
///   `ON DELETE SET NULL`, so an unlabelled row is the ordinary case, not a broken one.
/// * `JOIN deck_categories` is **inner**, and is the only inner join in this file's reads.
///   `category_id` is `NOT NULL` with an enforced foreign key, so a card with no category is
///   a row the schema cannot hold — unlike `card_id`, which is soft by design.
///
/// `ever_uncommon`'s `EXISTS` rides `idx_cards_oracle`, and answers false for an orphan on its
/// own (`NULL = NULL` is not true), which is the right answer — nothing is known about a card
/// that is not there.
///
/// The `ORDER BY` is [`read_deck_cards`]'s contract; see its doc for why it lives in SQL.
fn deck_card_select(marketplace: crate::sorting::Marketplace) -> String {
    format!(
        "SELECT dc.id, dc.card_id,
            dc.category_id, cat.name, cat.kind, cat.is_active,
            dc.variant, dc.label_id, t.name, t.color,
            dc.quantity, dc.name,
            dc.set_code, dc.collector_number, dc.lang, dc.needs_review,
            c.oracle_id, c.mana_cost, c.cmc, c.type_line, c.oracle_text, c.colors,
            c.color_identity, c.legalities, c.power, c.toughness, c.layout, c.rarity,
            c.faces, c.game_changer, c.finishes, c.set_name,
            {price} AS unit_price,
            EXISTS(SELECT 1 FROM cards u
                    WHERE u.oracle_id = c.oracle_id AND u.rarity = 'uncommon') AS ever_uncommon,
            -- **Last, and that is [`deck_row`]'s rule rather than a preference.** This read is
            -- positional, so a column added anywhere but the end shifts every index after it
            -- into a field of the same SQLite type, silently. `finish` is TEXT and would have
            -- landed in `needs_review` — a sentence field — had it gone beside `lang` where it
            -- reads best.
            dc.finish,
            -- 35, after `dc.finish`, for the reason written directly above it — and this one
            -- is that rule's fourth proof: `promo_types` is TEXT and reads like it belongs
            -- beside `c.finishes` at 30, where it would have handed a printing's finishes to
            -- its treatments and a set name to its finishes, both still plausible strings.
            c.promo_types,
            -- 36, after `c.promo_types`, for the reason written above `dc.finish` — and this
            -- one is that rule's fifth proof, from the sharpest end yet: `produced_mana` is
            -- TEXT holding concatenated colour letters, and so are `c.colors` at 21 and
            -- `c.color_identity` at 22, which is exactly where it reads like it belongs. A
            -- column landing there would hand a card's identity to the mana it makes and back
            -- — a Sol Ring reading as colourless-identity, a Bolt's R reading as a mana source
            -- — with every field still holding a string of legal colour letters and nothing
            -- anywhere going red.
            c.produced_mana,
            -- 37, last, for the reason written above `dc.finish`.
            c.game_changer_category
       FROM deck_cards dc
       JOIN deck_categories cat ON cat.id = dc.category_id
       LEFT JOIN deck_labels t ON t.id = dc.label_id
       LEFT JOIN cards c ON c.id = dc.card_id
      WHERE dc.deck_id = ?1 AND dc.variant = ?2
      ORDER BY cat.sort_order, cat.id, dc.name, dc.id",
        price = crate::sorting::deck_card_price_expr(marketplace)
    )
}

/// The whole deck in one read: the gallery's row, one variant's cards, every category, every
/// label, every fact, every number.
///
/// One command rather than five, because the editor and the validation engine ask the same
/// question — *what is in this deck* — and a screen that draws a curve from one query, a
/// legality panel from another, an owned badge from a third and its column headings from a
/// fourth is a screen whose answers can disagree.
///
/// **`variant` scopes the cards, and every number counted over them.** *Which* categories and
/// *which* labels come back does not depend on it (see [`DeckDetail::categories`]), so switching
/// between the live deck and the theory one changes what is in the columns and never which
/// columns there are — but a category's and a label's `card_count` both count the variant that
/// was asked for, because all three parts of this answer describe one list of cards. Threading
/// it into [`crate::deck_meta::list_categories`] and not into
/// [`crate::deck_meta::list_labels`] is exactly how they came to disagree once.
///
/// **`marketplace` scopes every price in the answer, the categories' totals included**, for the
/// same reason `variant` scopes every count: a column header priced on Cardmarket over rows
/// priced on TCGplayer is a screen whose two halves disagree.
///
/// **It scopes the *pool* the owned numbers come out of too, and that is the one thing `variant`
/// decides here that is not simply "which rows"** (2026-09-09,
/// [#435](https://github.com/Msgaihede/mtg-grimoire/issues/435)). A `live` read is attributed
/// from [`owned_by_printing`] — the copies filed in this deck's own group, the cardboard in the
/// box. A `theory` read is attributed from [`available_by_printing`] — every copy the reader
/// could *put* in that box, this deck's group included. Two questions, and the plan's is the
/// wider one because a plan is not sleeved: what it is short of is what the reader has not got,
/// not what they have not filed yet.
pub fn get_deck(
    conn: &Connection,
    id: i64,
    variant: &str,
    marketplace: crate::sorting::Marketplace,
) -> Result<Option<DeckDetail>, String> {
    let variant = crate::deck_meta::valid_variant(variant)?;
    let Some(deck) = read_deck(conn, id)? else {
        return Ok(None);
    };
    let mut cards = read_deck_cards(conn, id, variant, marketplace)?;
    fill_unknown_power_toughness(conn, &mut cards)?;
    // Corpus schema 3's read-time bridge, beside the v5 column's. Both are no-ops on a
    // database that has synced since the rung that owns them.
    fill_unknown_produced_mana(conn, &mut cards)?;
    // **The variant picks the pool, and this line is the whole of that decision** (2026-09-09).
    // A live row is answered by the cardboard in the deck's own box; a theory row is answered by
    // every copy the reader could *put* in that box. See [`available_by_printing`].
    let pool = if variant == LIVE {
        owned_by_printing(conn, id)?
    } else {
        available_by_printing(conn, id)?
    };
    attribute_owned(&mut cards, &pool);
    let categories = crate::deck_meta::list_categories(conn, id, variant, marketplace)?;
    let labels = crate::deck_meta::list_labels(conn, id, variant)?;
    Ok(Some(DeckDetail {
        deck,
        cards,
        categories,
        labels,
    }))
}

/// Every card in one variant of the deck, in the order the editor reads them.
///
/// **Category `sort_order`, then the name the row carries, then row id** — and it is an
/// `ORDER BY` rather than a `sort_by` because the sort key that decides it (`sort_order`)
/// belongs to the category and is not a field of [`DeckCardRow`]. `cat.id` breaks a tie
/// between two categories the user gave the same order, so the walk is total.
///
/// The name is the *row's*, which an orphan has and its `cards` row does not. This order is
/// the read's own and not the caller's: [`attribute_owned`] hands `owned_quantity` out along
/// it, so the number a row shows must not depend on how a view chose to display the list.
fn read_deck_cards(
    conn: &Connection,
    deck_id: i64,
    variant: &str,
    marketplace: crate::sorting::Marketplace,
) -> Result<Vec<DeckCardRow>, String> {
    let sql = deck_card_select(marketplace);
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![deck_id, variant], |r| {
            Ok(DeckCardRow {
                id: r.get(0)?,
                card_id: r.get(1)?,
                category_id: r.get(2)?,
                category_name: r.get(3)?,
                category_kind: r.get(4)?,
                category_active: r.get(5)?,
                variant: r.get(6)?,
                label_id: r.get(7)?,
                label_name: r.get(8)?,
                label_color: r.get(9)?,
                quantity: r.get(10)?,
                name: r.get(11)?,
                set_code: r.get(12)?,
                collector_number: r.get(13)?,
                lang: r.get(14)?,
                needs_review: r.get(15)?,
                oracle_id: r.get(16)?,
                mana_cost: r.get(17)?,
                cmc: r.get(18)?,
                type_line: r.get(19)?,
                oracle_text: r.get(20)?,
                colors: r.get(21)?,
                color_identity: r.get(22)?,
                legalities: r.get(23)?,
                power: r.get(24)?,
                toughness: r.get(25)?,
                layout: r.get(26)?,
                rarity: r.get(27)?,
                faces: r.get(28)?,
                game_changer: r.get(29)?,
                finishes: r.get(30)?,
                set_name: r.get(31)?,
                unit_price: r.get(32)?,
                ever_uncommon: r.get(33)?,
                // 34, at the end of the list, for the reason written at the column.
                finish: r.get(34)?,
                // 35, after it, for the same reason.
                promo_types: r.get(35)?,
                // 36, after it, for the same reason — and the one on this list where the
                // wrong index is hardest to see, because `colors` at 21 and `color_identity`
                // at 22 hold strings of the same letters. See the column's own comment.
                produced_mana: r.get(36)?,
                // 37, after it, for the same reason.
                game_changer_category: r.get(37)?,
                // Filled by `attribute_owned`, once the claims are known.
                owned_quantity: 0,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// Recover a P/T that the `cards` columns do not have yet.
///
/// **Both columns NULL means unknown, never "no P/T box"** — and CR 903.3 (2026) turns on
/// exactly that difference: a legendary Vehicle or Spacecraft *with* a P/T box can be a
/// commander, one without cannot. `power`/`toughness` are schema v5 columns that the ingest
/// fills from here on, but the v5 backfill could only recover the **1 510 of 116 590** rows
/// that keep a `card_faces` array: `raw` is a gzip BLOB, and SQL cannot see into one. Until
/// the next real sync — which the 24 h throttle and the ETag check can put a day or more
/// away — every ordinary creature in every deck reads NULL, and a validator told "no P/T
/// box" would refuse commanders that are legal.
///
/// So the read repairs itself, for the rows that ask and only those: one lookup per distinct
/// printing that is **both** missing its P/T and of a type that could have one, gunzipped
/// **in Rust** through [`crate::card_row::raw_json`] over `CAST(raw AS BLOB)`, because
/// `json_extract` over a gzip member is a hard `malformed JSON` error rather than a NULL
/// (CLAUDE.md).
///
/// The type gate is what keeps this from being permanent: on a *fully synced* database both
/// columns are NULL for every land, instant, sorcery, enchantment and ordinary artifact —
/// Scryfall simply omits the keys, and NULL is then the correct answer — so an ungated
/// recovery would inflate and parse a 2 KB blob for the majority of every deck, forever,
/// and find nothing every time. See [`may_have_a_power_toughness_box`].
fn fill_unknown_power_toughness(conn: &Connection, rows: &mut [DeckCardRow]) -> Result<(), String> {
    let unknown: Vec<String> = {
        let mut ids: Vec<String> = rows
            .iter()
            .filter(|r| {
                r.power.is_none()
                    && r.toughness.is_none()
                    && may_have_a_power_toughness_box(r.type_line.as_deref())
            })
            .map(|r| r.card_id.clone())
            .collect();
        ids.sort_unstable();
        ids.dedup();
        ids
    };
    if unknown.is_empty() {
        return Ok(());
    }
    let mut stmt = conn
        .prepare("SELECT CAST(raw AS BLOB) FROM cards WHERE id = ?1")
        .map_err(|e| e.to_string())?;
    let mut printed: HashMap<String, (Option<String>, Option<String>)> = HashMap::new();
    for card_id in unknown {
        let stored: Option<Vec<u8>> = stmt
            .query_row(params![card_id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        // An orphan has no `raw` to read, and that is the honest answer for it too.
        let Some(json) = stored.as_deref().and_then(crate::card_row::raw_json) else {
            continue;
        };
        printed.insert(card_id, printed_power_toughness(&json));
    }
    for row in rows.iter_mut() {
        if let Some((power, toughness)) = printed.get(&row.card_id) {
            row.power.clone_from(power);
            row.toughness.clone_from(toughness);
        }
    }
    Ok(())
}

/// Whether a missing P/T is worth going to `raw` for.
///
/// The three types that print a P/T box: creatures, and — since 2026 — Vehicles and
/// Spacecraft, which is the same list CR 903.3 gives for what a legendary permanent must be
/// to command a deck. Everything else has no box, so NULL is not a gap in the data but the
/// fact itself, and looking is a guaranteed miss.
///
/// Matched against the **front face's** type line only — the text before the first ` // ` of
/// the combined line `cards` stores — because that is the only face [`printed_power_toughness`]
/// (and the ingest before it) ever reads a P/T from. Gating on the whole line let a back-face
/// creature through (`"Land // Legendary Creature — Demon"`, a NEO Saga's `"Enchantment —
/// Saga // Enchantment Creature — …"`): its blob was inflated and parsed on every deck open,
/// found `(None, None)` on face 0, and was looked at again next time, for ever (issue #1127).
/// A front-face creature with a non-creature back (`"Creature — Human // Land"`, an Adventure)
/// is still looked at. A **NULL** type line is treated as *could be* — an orphan has no type
/// line and neither does a card row that arrived without one, and the conservative direction
/// for an unknown is to look. One wasted lookup is cheaper than a commander refused.
fn may_have_a_power_toughness_box(type_line: Option<&str>) -> bool {
    match type_line {
        None => true,
        Some(t) => {
            let front = t.split(" // ").next().unwrap_or(t);
            ["Creature", "Vehicle", "Spacecraft"]
                .iter()
                .any(|k| front.contains(k))
        }
    }
}

/// Recover a `produced_mana` that the `cards` column does not have yet.
///
/// [`fill_unknown_power_toughness`]'s twin, one column over and with one difference that is the
/// whole of why it is a separate function: **NULL here means exactly one thing.**
///
/// Corpus schema 3 added `cards.produced_mana`, and the ingest writes `Some("")` — never
/// `None` — for a card Scryfall publishes no `produced_mana` array for
/// ([`crate::card_row::CardRow::produced_mana`] is where that is decided and why). So a row
/// that has been through an ingest on this build *always* carries a string, and a NULL is not
/// "this card makes no mana" but "this row predates the column". That is the fence this fill
/// stands on, and it is what the P/T fill next door does not have: there, NULL is ambiguous
/// between *unknown* and *no P/T box*, so that one needs [`may_have_a_power_toughness_box`] to
/// tell the two apart and pays a type-line test per row for ever. Here the `is_none()` test is
/// already the complete gate, and it is **self-extinguishing**: after the reader's next full
/// sync — which drops and recreates `cards` outright — no row is NULL any more and this
/// function does nothing at all, for nothing, on every deck open from then on.
///
/// **A backfill in SQL is not available and this is not a preference.** `raw` is a gzip BLOB
/// from schema v3 on, `json_extract` over one is a hard `malformed JSON` error rather than a
/// NULL (`apps/desktop/src-tauri/CLAUDE.md`), and there is nowhere else the letters are written down. So the
/// rung adds the column empty and the gap is bridged *here*, at read time, in Rust, through
/// [`crate::card_row::raw_json`] over `CAST(raw AS BLOB)` — one gunzip per **distinct printing**
/// that is missing it, ids sorted and deduped exactly as the P/T fill does, because a deck lists
/// the same printing in more than one pile all the time. Scryfall regenerates the bulk file
/// daily, so the window this covers is at most a day wide for a reader who syncs.
///
/// **An orphan keeps its `None`**, and that is honest rather than a gap: there is no `cards`
/// row to read a `raw` out of, and nothing about a printing that has left the corpus is
/// recoverable.
fn fill_unknown_produced_mana(conn: &Connection, rows: &mut [DeckCardRow]) -> Result<(), String> {
    let unknown: Vec<String> = {
        let mut ids: Vec<String> = rows
            .iter()
            .filter(|r| r.produced_mana.is_none())
            .map(|r| r.card_id.clone())
            .collect();
        ids.sort_unstable();
        ids.dedup();
        ids
    };
    if unknown.is_empty() {
        return Ok(());
    }
    let mut stmt = conn
        .prepare("SELECT CAST(raw AS BLOB) FROM cards WHERE id = ?1")
        .map_err(|e| e.to_string())?;
    let mut made: HashMap<String, String> = HashMap::new();
    for card_id in unknown {
        let stored: Option<Vec<u8>> = stmt
            .query_row(params![card_id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        // An orphan has no `raw` to read, and `None` is the honest answer for it too.
        let Some(json) = stored.as_deref().and_then(crate::card_row::raw_json) else {
            continue;
        };
        made.insert(card_id, produced_mana_letters(&json));
    }
    for row in rows.iter_mut() {
        if let Some(letters) = made.get(&row.card_id) {
            row.produced_mana = Some(letters.clone());
        }
    }
    Ok(())
}

/// A bulk line's `produced_mana`, in the stored letter form.
///
/// **The same rule [`crate::card_row::CardRow::produced_mana`] applies to the ingest, spelled
/// once more because the two paths must not disagree**: a missing key is `""` and never a
/// refusal, so a row filled from `raw` is the row the next ingest would have written. A line
/// that will not parse is `""` too — the same answer the ingest would reach for a card with no
/// array, and the alternative is leaving the row NULL and gunzipping it again on every open.
fn produced_mana_letters(json: &str) -> String {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(json) else {
        return String::new();
    };
    value
        .get("produced_mana")
        .and_then(serde_json::Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(serde_json::Value::as_str)
                .collect::<String>()
        })
        .unwrap_or_default()
}

/// A bulk line's printed P/T: top level, then the front face — [`crate::card_row`]'s own
/// fallback, because a transform card keeps its P/T only on its faces.
fn printed_power_toughness(json: &str) -> (Option<String>, Option<String>) {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(json) else {
        return (None, None);
    };
    let pick = |key: &str| {
        value
            .get(key)
            .and_then(serde_json::Value::as_str)
            .or_else(|| {
                value
                    .get("card_faces")
                    .and_then(|f| f.get(0))
                    .and_then(|f| f.get(key))
                    .and_then(serde_json::Value::as_str)
            })
            .map(str::to_owned)
    };
    (pick("power"), pick("toughness"))
}

/// Copies this deck **holds**, per printing **and finish** — the pool a `live` read is
/// attributed from, and since 2026-09-09 only a `live` read ([`available_by_printing`] is the
/// plan's, and it is wider).
///
/// Since schema v25 this is a question about where a collection row physically sits: a deck's
/// group is one `collection_folders` row with `kind = 'deck'` and `deck_id` set, and every
/// `collection_entries` row filed into it is a copy in that deck. There is nothing to clamp any
/// more and nothing that can be out of date — the old `min(a.quantity, e.quantity)` existed
/// because a *claim* could out-live the row it was made against, and custody cannot.
///
/// **Grouped by `(card_id, finish)`, and that is deliberately not the oracle card.** It was the
/// oracle card until 2026-09-07 — "a Bolt is a Bolt", carried over from the allocator, which
/// matched across printings. What that bought was a deck that counted an M10 Bolt toward its LEA
/// line; what it cost was a deck reading *12 missing* whose `deck_pull_plan` could honestly offer
/// nothing, because [`crate::deck_pull::CANDIDATE_SQL`] matches the printing and the finish
/// exactly. Two grains asking one question is a screen that contradicts the dialog it opens, so
/// the count came down to meet the pull rather than the pull going up to meet the count.
///
/// **No inner `JOIN cards`, and its absence is a behaviour change rather than a tidy-up.** The
/// oracle version needed an INNER join to learn a row's oracle id, so an orphaned printing — a row
/// whose `card_id` is not in `cards` — was dropped from the map and read as owned 0 until the next
/// sync gave it its identity back. At this grain there is nothing to look up: the deck row and
/// the collection row name the same `card_id`, so the copy counts.
///
/// **The finish is the one the copy plays, [`entry_finish`]** (2026-09-27) — the stored word,
/// except that a `nonfoil` row of a printing sold only in foil is the foil, because that is all it
/// can be. Only a `LEFT JOIN` for the printing's finishes, so the orphan above still counts, under
/// its own spelling. [`fold_by_played_finish`] does the fold for both pools.
pub(crate) fn owned_by_printing(
    conn: &Connection,
    deck_id: i64,
) -> Result<HashMap<(String, String), i64>, String> {
    fold_by_played_finish(
        conn,
        "SELECT e.card_id, e.finish, c.finishes, sum(e.quantity)
           FROM collection_entries e
           JOIN collection_folders f ON f.id = e.folder_id
           LEFT JOIN cards c ON c.id = e.card_id
          WHERE f.deck_id = ?1
          GROUP BY e.card_id, e.finish",
        params![deck_id],
    )
}

/// Run a pool read — `card_id`, the stored finish, the printing's `finishes` and a copy count, in
/// that order — and fold it onto `(card_id, `[`entry_finish`]`)`.
///
/// Summed rather than inserted, because two stored words can be one key: a `foil` row and a
/// mislabelled `nonfoil` row of one foil-only printing are the same cardboard, and a pool that
/// kept the second under `nonfoil` would hand it to no row at all.
fn fold_by_played_finish(
    conn: &Connection,
    sql: &str,
    args: impl rusqlite::Params,
) -> Result<HashMap<(String, String), i64>, String> {
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(args, |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, i64>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut pool: HashMap<(String, String), i64> = HashMap::new();
    for row in rows {
        let (card_id, finish, finishes, quantity) = row.map_err(|e| e.to_string())?;
        let key = (card_id, entry_finish(Some(&finish), finishes.as_deref()));
        *pool.entry(key).or_insert(0) += quantity;
    }
    Ok(pool)
}

/// Copies this deck **could hold**, per printing and finish — the pool a `theory` read is
/// attributed from.
///
/// **[`owned_by_printing`]'s question asked one shelf wider, and the width is the whole of it**
/// (2026-09-09, [#435](https://github.com/Msgaihede/mtg-grimoire/issues/435)). That one answers
/// *what is in this deck's box*, which is the honest reading of a **live** row: a card is in the
/// deck when the cardboard is in the deck. A **theory** row is not sleeved and never was, so the
/// same question asked of a plan reads as a shortage the reader does not have — a Sol Ring loose
/// in the binder is not a Sol Ring the plan is missing, it is one they have not filed yet.
///
/// So the plan counts **the deck's own group *and* every copy that is free to be moved into
/// it**: the collection root, the reader's own binders, `Recently removed` — everything but
/// another deck's group and a drawer the reader has set aside. That is
/// [`crate::collection_source::Availability::ForDeck`] exactly, and it is *reused* rather than
/// restated: the deck builder's card search has drawn its owned badge from the same scope since
/// [#349](https://github.com/Msgaihede/mtg-grimoire/issues/349), so a badge in the search panel
/// and the number on the row it adds cannot come to disagree about what this deck can use. The
/// folder rules — the root's own arm, the `kind <> 'deck'` term, the **effective** lock — live
/// in that one function and are spelled nowhere here.
///
/// **What it does *not* reach is the shopping list, and that asymmetry is deliberate.**
/// [`crate::deck_theory::OWNED_SPARE_SQL`] excludes every deck group *including this one*,
/// because [`crate::deck_theory::theory_diff`] has already subtracted the live list from each
/// line — folding this deck's own copies into `owned_spare` would count them twice, which is the
/// arithmetic that module's own doc exists to forbid. The diff compares the plan against the
/// **list** that is sleeved; this compares the plan against the **cardboard** the reader can
/// reach. Two questions, and neither is derivable from the other.
///
/// **Before this the answer was a flat 0** — `attribute_owned` zeroed every theory row — so a
/// hundred-card plan with sixty-two of its cards already in the box read *100 of 100 missing*.
/// It reads *38 of 100* now.
///
/// Grouped by `(card_id, finish)` and orphan-tolerant for [`owned_by_printing`]'s reasons, which
/// are unchanged: a foil row wants a foil copy, and a printing that has left `cards` is still a
/// `card_id` on both sides of the match.
pub(crate) fn available_by_printing(
    conn: &Connection,
    deck_id: i64,
) -> Result<HashMap<(String, String), i64>, String> {
    let sql = crate::collection_source::copies_by_printing_and_finish(
        conn,
        crate::collection_source::Availability::ForDeck(deck_id),
    );
    // Wrapped rather than widened: the scope's statement stays `collection_source`'s one spelling
    // of "what this deck can use", and the printing's finishes are joined on outside it for
    // [`fold_by_played_finish`] — [`owned_by_printing`]'s reason, one pool over. A CTE with a
    // column list names the scope's three columns, so nothing here depends on how SQLite would
    // have named a `sum(…)`.
    //
    // No `params!`: `ForDeck` interpolates the deck id into the fragment itself — it is an `i64`,
    // so there is no text in it to escape, and a `?` buried inside a scope's SQL is one the next
    // caller to push a parameter positionally could not see. `collection_source`'s own note.
    fold_by_played_finish(
        conn,
        &format!(
            "WITH scoped(card_id, finish, copies) AS ({sql})
             SELECT s.card_id, s.finish, c.finishes, s.copies
               FROM scoped s
               LEFT JOIN cards c ON c.id = s.card_id"
        ),
        params![],
    )
}

/// Hand the held copies out to the rows that wanted them.
///
/// Pure, and deliberately so: this is the one piece of the availability story with no SQL in
/// it. The walk is the slice's own order, which is [`read_deck_cards`]' `ORDER BY` — the
/// read's order and not a caller's, which is the property that matters: a list that sorted
/// itself differently before calling this would attribute differently, and the number a row
/// shows must not depend on how it was displayed. `get_deck` is the only caller and hands the
/// rows straight over.
///
/// **One kind of row is passed over rather than served last**: a row in an **inactive**
/// category. A switched-off pile counts toward nothing anywhere in the app, so letting it take
/// from the pool would move copies off the rows that *are* the deck onto a scratchpad. It zeroes
/// the row rather than taking from the pool — the copies stay in `left` for the rows that count.
///
/// **There were two until 2026-09-09, and the second was the whole theory list**
/// ([#435](https://github.com/Msgaihede/mtg-grimoire/issues/435)). `variant != LIVE` zeroed every
/// row of a plan, which put *100 of 100 missing* under a deck whose cards were mostly sitting in
/// its own box. The reason it was there was real and has been answered rather than dropped: a
/// theory read must not be handed *the live deck's* pool, because a group is not scoped to a
/// variant and a plan would then have read as covered by cardboard it is not the plan for. What
/// [`get_deck`] does now is hand it **a different pool** — [`available_by_printing`], the copies
/// this deck could put behind those rows — so the conclusion is drawn by the choice of map
/// rather than by a branch in this walk. `a_plan_counts_the_copies_it_could_be_built_from` and
/// `a_plan_does_not_count_another_deck_s_copies` are the pins.
///
/// This function is therefore **variant-blind on purpose**, and that is the property to preserve:
/// it is handed a pool and a list and does one thing to them, so the two readings of "owned"
/// cannot drift apart inside it. `row.variant` is not read here at all.
///
/// **The key is `(card_id, finish)` since 2026-09-07 and was the oracle id before it** — see
/// [`owned_by_printing`] for why the count came down to meet the pull. The pool is a scarce thing
/// handed out in the read's order, so one printing short in two piles shares one pool, and a
/// *different* printing of the same card has a key of its own and a pool of its own.
fn attribute_owned(rows: &mut [DeckCardRow], owned: &HashMap<(String, String), i64>) {
    let mut left = owned.clone();
    for row in rows.iter_mut() {
        // A switched-off pile counts toward nothing anywhere in the app. It zeroes the row rather
        // than taking from the pool — the copies stay in `left` for the rows that are the deck.
        if !row.category_active {
            row.owned_quantity = 0;
            continue;
        }
        // The finish the row plays, in the collection's spelling — [`entry_finish`], the key the
        // pool was folded on. A NULL is the regular copy's `nonfoil` on a printing sold in it,
        // and the sole finish on one that is not (2026-09-27): an unsaid row of a foil-only
        // printing is answered by the foil copies, where it read missing beside them. The
        // `oracle_id` guard this replaced is gone with the join that needed it: a deck row always
        // has a `card_id`.
        let key = (
            row.card_id.clone(),
            entry_finish(row.finish.as_deref(), row.finishes.as_deref()),
        );
        let remaining = left.entry(key).or_insert(0);
        let take = (*remaining).min(row.quantity).max(0);
        *remaining -= take;
        row.owned_quantity = take;
    }
}

/// One printing-and-finish the live list is short of, before anything else is folded onto it.
///
/// **Every caller folds its own answer on top of this**, which is why the row carries both
/// grains' keys at once: [`crate::deck_pull::plan`] hangs candidates off the printing and the
/// finish, [`crate::deck_missing::plan`] hangs wishes off the same pair, and
/// [`missing_to_wishlist`] folds on to [`Self::oracle_id`] and drops the rows that have none.
/// Every field is a fact copied off the deck row and none of them is a conclusion —
/// [`live_shortfall`] decides nothing a caller could disagree with.
#[derive(Debug, Clone)]
pub struct ShortfallRow {
    /// The printing the deck lists — half of the grain [`live_shortfall`] folds at.
    pub card_id: String,
    /// The `cards` row's oracle id, `None` for an orphan. **A property of the printing rather
    /// than of this bucket**, which is exactly what makes a second fold on to it safe; the
    /// argument is on [`live_shortfall`].
    pub oracle_id: Option<String>,
    /// The **deck row's** stored name, not the `cards` row's: that is the one name an orphan
    /// still has, and it is the name every list beside these rows is already showing.
    pub name: String,
    pub set_code: String,
    pub collector_number: String,
    /// The finish the deck rows **play** — [`played_finish`], where `None` is the regular copy —
    /// and the other half of the grain. Not the column as stored: an unsaid row of a printing
    /// sold only in foil folds here as `foil` (2026-09-27), beside a `foil` row of it if the list
    /// holds both, because both are the one object the reader is short of. A caller writing to
    /// `collection_entries` reads [`crate::schema::FINISHES`]`[0]` back out of a `None`.
    pub finish: Option<String>,
    /// The printing's `cards.finishes`, `None` for an orphan — what a caller matching collection
    /// rows needs for [`entry_spellings`]. Taken off the deck row rather than queried again.
    pub finishes: Option<String>,
    /// Copies of this printing and finish the live list still wants, summed over its **active**
    /// piles — `quantity - owned_quantity`, which is the same subtraction the editor's missing
    /// badge draws. Always at least 1: a row that is short of nothing is not returned.
    pub short: i64,
    /// The piles that are short, in the deck's own read order, each named once. **For the reader
    /// and never for the arithmetic**: no caller of [`live_shortfall`] writes a `deck_cards` row,
    /// so there is no pile for anything to land in and nothing here is an argument to anything.
    pub categories: Vec<String>,
}

/// Everything the **live** list is short of, folded at `(card_id, finish)`, in the deck's order.
///
/// Written once because it was written twice, and it has three callers within the week.
/// [`crate::deck_pull::plan`] and [`missing_to_wishlist`] both opened on `get_deck(…, LIVE, …)`,
/// both skipped an inactive pile and both computed `quantity - owned_quantity` — one question
/// asked in two directions, where what differs is only what a hole is filled *with*.
/// [`crate::deck_missing::plan`] is the third direction and was what made the duplication worth
/// paying off: **what the reader has just bought**. Each caller folds its own answer on top of
/// these rows, and the shape is chosen so that a further caller costs its own fold and nothing
/// else — which the third one duly did.
///
/// **The read order is the deck's own** — [`read_deck_cards`]' `ORDER BY`, category then name
/// then row id — and the folded rows keep it. `rows` is the answer and the index map only says
/// where a key already landed; a `BTreeMap` keyed on the pair would have sorted the answer by
/// card id, which is neither the deck's order nor any order a reader chose. It matters for
/// [`attribute_owned`]'s reason: this list is walked to hand out a scarce thing — the shortfall a
/// caller may pick against — so the answer must not depend on how a view sorted itself.
/// **A caller wanting another order sorts what it is given**, and nothing here takes one.
///
/// **The grain is `(card_id, finish)`, and an inactive pile is short of nothing.** The same
/// printing short in two piles is one row for the sum, because what a reader is short of is
/// cardboard; the piles are named on the row for them to read and are never a term in the
/// arithmetic. A switched-off pile counts toward nothing anywhere in the app and
/// [`attribute_owned`] has already handed it no copies, so without that skip every row in it
/// would report its whole quantity as a shortfall for ever.
///
/// **Folding twice gives the same answer as folding once**, and that is what lets
/// [`missing_to_wishlist`] fold these rows on to [`ShortfallRow::oracle_id`] rather than walk the
/// deck itself: `oracle_id` is a property of the `cards` row, so every `(card_id, finish)` bucket
/// of one printing carries the same one, and summing per pair and then per oracle id is the same
/// sum as summing per oracle id directly. The `BTreeMap` on the other side sorts by key whatever
/// order rows arrive in, so its wishes are still written in oracle-id order.
///
/// **The default marketplace, and it costs nothing to be wrong about**: this reads names,
/// finishes and quantities and never a price. Threading the stored setting in would make what a
/// deck is short of depend on where the reader shops.
///
/// `&Connection`, so a bare connection and an open transaction both fit — the pull calls it on
/// the connection it was handed and [`missing_to_wishlist`] on its own `tx`.
///
/// **An empty vector is the ordinary answer.** A deck short of nothing is zero rows, and that is
/// not a failure.
pub fn live_shortfall(conn: &Connection, deck_id: i64) -> Result<Vec<ShortfallRow>, String> {
    let detail = get_deck(conn, deck_id, LIVE, crate::sorting::Marketplace::default())?
        .ok_or_else(|| GONE.to_owned())?;

    let mut rows: Vec<ShortfallRow> = Vec::new();
    let mut at: HashMap<(String, Option<String>), usize> = HashMap::new();
    for card in &detail.cards {
        if !card.category_active {
            continue;
        }
        let short = card.quantity - card.owned_quantity;
        if short <= 0 {
            continue;
        }
        // `.copied()` so the lookup's borrow of `at` is over before the `None` arm inserts into
        // it — the shape every "find or make" in this crate takes. Keyed on the finish the row
        // plays, [`played_finish`], so an unsaid row and a `foil` row of one foil-only printing
        // are one row here — [`attribute_owned`] already drew them from one pool.
        let finish = played_finish(card.finish.clone(), card.finishes.as_deref());
        let key = (card.card_id.clone(), finish.clone());
        match at.get(&key).copied() {
            Some(i) => {
                rows[i].short += short;
                // Named once each. The same pile cannot appear twice for one printing and
                // finish — that pair plus the category is `DECK_CARD_GRAIN` — but a `contains`
                // costs nothing over a handful of piles and says what the field means.
                if !rows[i].categories.iter().any(|c| c == &card.category_name) {
                    rows[i].categories.push(card.category_name.clone());
                }
            }
            None => {
                at.insert(key, rows.len());
                rows.push(ShortfallRow {
                    card_id: card.card_id.clone(),
                    oracle_id: card.oracle_id.clone(),
                    name: card.name.clone(),
                    set_code: card.set_code.clone(),
                    collector_number: card.collector_number.clone(),
                    finish,
                    finishes: card.finishes.clone(),
                    short,
                    categories: vec![card.category_name.clone()],
                });
            }
        }
    }
    Ok(rows)
}

/// One wish per card the deck is still short of. Returns how many wishes were touched.
///
/// **Any printing**, always: a shopping list is not a printing preference, and the copy that
/// fills the hole is whichever one turns up. An **inactive** category is not counted, and the
/// **theory** list is not read at all — a card the user has not decided to play is not a card
/// they need to buy, whether the undecidedness is a switched-off category or a whole plan.
///
/// Written *through* [`crate::wishlist::add_wish_silent`] rather than into `wishlist_entries`:
/// the grain, the canonicalisation and the fold all live there, and a second write path is a
/// second set of rules to keep in step. Clicking twice therefore raises the quantity of one
/// line rather than making two, which is that module's contract and not this function's. **The
/// quiet door and not [`crate::wishlist::add_wish`]**, and only the feed row is different: the
/// two are one write and the loud one records a line per card, which is the paragraph below.
///
/// **`folder_id` says where the wishes are filed, and `None` is the root** (2026-09-09,
/// [issue #437](https://github.com/Msgaihede/mtg-grimoire/issues/437)). **Send missing to
/// wishlist** put every card at the root until then and offered no choice at all; the root is
/// still what a caller that names nothing gets, so nothing written before this argument existed
/// has changed its meaning. The id is passed into [`crate::wishlist::WishInput::folder_id`] and
/// this function decides nothing else about it.
///
/// **Naming a folder writes a *second* wish rather than moving the first**, which is
/// [`WISHLIST_GRAIN`](crate::schema::WISHLIST_GRAIN)'s fourth term — `coalesce(folder_id, 0)` —
/// earning its place. A card the reader filed into *Ordered* last week and the same card sent to
/// the root today are two rows on that grain, and `add_wish`'s `DO UPDATE` clause touches
/// neither one's folder. Without the term this press would land on the row they had already
/// filed and raise its quantity, so the wish would appear to **move** as a side effect of
/// shopping — where moving a wish between folders is its own explicit act
/// ([`crate::wishlist_folders::set_wish_folder`]).
///
/// **The folder is looked up once, up front, and [`crate::wishlist::add_wish_silent`]'s per-row
/// check is not a substitute for it.** A deck that is short of nothing never reaches that door at
/// all, so a reader who picked a folder another window had just deleted would be told the press
/// touched **0 wishes** by a command that never got far enough to notice. It sits *inside* the
/// transaction, where the [`VIRTUAL_HOLDS_NOTHING`] refusal below is deliberately outside one:
/// a deck's kind is a fact about the argument and needs no database open ([`update_deck`]'s rule
/// for its validations), while a folder's existence is a fact about a table this very
/// transaction is about to write against.
///
/// **Nothing is reallocated first, and there is nothing left that could be out of date.** This
/// used to open by rebuilding the deck's claims, because a claim ledger could be a collection
/// edit behind and a button that puts already-bought cards on a shopping list is worse than no
/// button. Since schema v25 what the deck holds is where its rows physically sit, which the read
/// below asks about directly.
///
/// An orphaned row is skipped: a wish needs an oracle card or a printing that resolves, and
/// an orphan has neither. It is already carrying a `needs_review` sentence that says so.
///
/// **The walk that finds the holes is [`live_shortfall`] and is not spelled here.** This
/// function is one of its folds — oracle-grained, dropping what has no oracle id — and that
/// function's doc is where the inactive pile, the read order and the "folding twice is folding
/// once" argument live.
///
/// **Records no history**, and it is the one card-adjacent command that does not: nothing about
/// the deck changed. It writes the wishlist and it reads this deck — and neither is a change to
/// what the deck plays, so the drawer would be reporting a shopping trip as an edit. (This read
/// *"it rewrites this deck's claims"* four lines under the paragraph saying nothing is
/// reallocated; there are no claims to rewrite since schema v25, and this command writes no
/// deck table at all.)
///
/// **It records one [`crate::activity`] line, and one is the whole point.** No `deck_audit` row
/// means nothing to suppress against, so the loop below went through
/// [`crate::wishlist::add_wish`] and wrote a feed line per card until 2026-09-10 — a deck short
/// of forty cards filling the feed the reader opened this button to check. It goes through
/// [`crate::wishlist::add_wish_silent`] now and calls
/// [`crate::wishlist::record_wishes_added`] once afterwards, **only where something was added**:
/// a bulk operation records one row carrying its count, and a press that changed nothing records
/// none at all.
pub fn missing_to_wishlist(
    conn: &Connection,
    deck_id: i64,
    folder_id: Option<i64>,
) -> Result<usize, String> {
    // **A virtual deck has nothing to be short of** (schema v40), so this is the one press on it
    // that would otherwise succeed loudly and wrongly. `live_shortfall` reads what the deck
    // plays against what its group holds; a virtual deck has no group, so every card in it comes
    // back missing and this button would put the entire decklist on the reader's shopping list —
    // a hundred cards they never meant to buy, from a deck that exists precisely because they do
    // not intend to own it. The refusal is [`VIRTUAL_HOLDS_NOTHING`] and it is before the
    // transaction opens, `update_deck`'s rule for its validations: nothing to roll back, and no
    // reason to have taken a write lock to find out.
    if is_virtual(conn, deck_id)? {
        return Err(VIRTUAL_HOLDS_NOTHING.to_owned());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;

    // **The folder, before the shortfall is walked.** [`crate::wishlist::add_wish_silent`]
    // fences this column too, but per row — and a deck short of nothing calls it not once, so
    // without this line naming a folder another window had just deleted would answer "0 wishes"
    // rather than "That folder is not there any more." Those are two different things to be
    // told and only one of them would have been true. Inside the transaction, unlike the deck
    // kind above it: that refusal reads an argument and this one reads a table the loop below is
    // about to write against, so it has to see what that write will see.
    if let Some(id) = folder_id {
        crate::wishlist_folders::require_folder(&tx, id)?;
    }

    // Oracle-grained, so the same card short in two categories is one wish for the sum — which
    // is what "one wish per card still missing" means, and what the reader would count. It is a
    // *second* fold over [`live_shortfall`]'s `(card_id, finish)` one and gives the same answer
    // a single walk would: that function's doc carries the argument. The `BTreeMap` sorts by key
    // whatever order rows arrive in, so `add_wish` below is still called in oracle-id order.
    let mut missing: BTreeMap<String, (String, i64)> = BTreeMap::new();
    for row in live_shortfall(&tx, deck_id)? {
        let Some(oracle_id) = row.oracle_id else {
            continue;
        };
        let entry = missing
            .entry(oracle_id)
            .or_insert_with(|| (row.name.clone(), 0));
        entry.1 += row.short;
    }

    let touched = missing.len();
    let mut copies = 0i64;
    for (oracle_id, (name, quantity)) in missing {
        // **The quiet door**, and the loop is exactly why. `add_wish` records a feed line of its
        // own, so a deck short of forty cards wrote forty of them from one press until
        // 2026-09-10 — the one line the reader wants to read straight after this button, said
        // forty times. The run is recorded once, below.
        crate::wishlist::add_wish_silent(
            &tx,
            &crate::wishlist::WishInput {
                oracle_id: Some(oracle_id),
                // The deck row's own name, which is the one name an orphan-safe row always
                // has — and the same name the list would show for it.
                name: Some(name),
                quantity,
                // Where the reader pointed, straight through — and the root when they pointed
                // nowhere, which is what every press meant before 2026-09-09. It is a grain
                // term, so naming a folder adds a wish rather than moving one; the argument is
                // in this function's doc.
                folder_id,
                ..Default::default()
            },
        )?;
        // `max(1)` is [`crate::wishlist::add_wish`]'s own normalisation restated rather than
        // read back out of the write: a wish for no copies is a wish for one, there and here, and
        // the feed line's count has to be the number that actually landed on the wishlist.
        copies += quantity.max(1);
    }
    // **One line for the press.** Only where something was actually added: a deck short of
    // nothing has changed neither list, and a feed row saying `Added 0 cards to your wishlist`
    // is a press the reader never made. The folder is the one the whole run was filed into.
    if touched > 0 {
        crate::wishlist::record_wishes_added(&tx, touched as i64, copies, folder_id)?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(touched)
}

/// The format rules, as data (spec §6), in the order a picker shows them.
///
/// Read whole and handed to the engine: a new format is a seeded row, never a code branch,
/// and that is only true if nothing here decides which cells matter.
pub fn list_format_specs(conn: &Connection) -> Result<Vec<FormatSpecRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT key, display_name, enabled_in_picker, deck_min, deck_max, max_copies,
                    sideboard_max, singleton, requires_commander, commander_rule, life,
                    restricted_semantic, has_legality_data, max_mana_value, allows_companion,
                    sort_order, games, validates
               FROM format_specs ORDER BY sort_order",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(FormatSpecRow {
                key: r.get(0)?,
                display_name: r.get(1)?,
                enabled_in_picker: r.get(2)?,
                deck_min: r.get(3)?,
                deck_max: r.get(4)?,
                max_copies: r.get(5)?,
                sideboard_max: r.get(6)?,
                singleton: r.get(7)?,
                requires_commander: r.get(8)?,
                commander_rule: r.get(9)?,
                life: r.get(10)?,
                restricted_semantic: r.get(11)?,
                has_legality_data: r.get(12)?,
                max_mana_value: r.get(13)?,
                allows_companion: r.get(14)?,
                sort_order: r.get(15)?,
                // Split here rather than by the caller, so the cell's storage shape stops at
                // this line — see [`FormatSpecRow::games`]. `filter` over the empty string
                // because `"".split(',')` yields one empty word, and a `games` of `[""]` is a
                // format no filtered picker would ever offer.
                games: r
                    .get::<_, String>(16)?
                    .split(',')
                    .filter(|g| !g.is_empty())
                    .map(str::to_owned)
                    .collect(),
                validates: r.get(17)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// How a deck row and a collection row are matched when the question is *does this deck play
/// this card* — on the **oracle card**, falling back to the printing where `cards` has never
/// heard of it.
///
/// **This is where "a Bolt is a Bolt" survives, and since 2026-09-07 it is the only place it
/// does.** [`owned_by_printing`] and [`release_group_copies`] both narrowed to the exact
/// `(card_id, finish)` that day; this key deliberately did not, because it answers a different
/// question. *Does this deck play this card* is about the card, not about which cardboard is
/// sleeved: a reader filing their Alpha copies into a deck that lists the M10 printing must not
/// be told their own deck has never heard of it. What the deck then **counts** is the narrower
/// question, and the two are allowed to differ — [`crate::collection_alloc::collection_to_deck`]
/// accepts the filing and [`release_unclaimed_copies`] is what keeps the group honest afterwards.
///
/// **The `coalesce` is the whole of the NULL trap and is why this is not two comparisons.**
/// `cards.oracle_id` is NULLABLE, and a deck row's `card_id` is a *soft* reference to a table
/// that is dropped and recreated on every sync, so an orphaned row joins to nothing at all.
/// Spelled the obvious way — `c.oracle_id = ?1 OR dc.card_id = ?2` — the first term over an
/// orphan is `NULL = <something>`, which is NULL rather than false; and where the *asked* card
/// is an orphan too it is NULL against NULL, which is still not true. The row silently drops out
/// of the answer and the deck quietly stops playing a card the reader can see on its own list.
/// One `coalesce`d key per side is never NULL: the oracle card where there is one, the printing
/// id itself where there is not, and `=` means what it says on both.
///
/// **Spelled once because three functions below read it.** [`played_keys`], [`plays_card`] and
/// [`decks_playing`] all answer questions about the same rule, and two of them disagreeing about
/// what "the same card" means is a deck that lists a card, refuses its copies, and is right by
/// one query and wrong by the other.
const PLAYED_KEY: &str = "coalesce(c.oracle_id, dc.card_id)";

/// The `FROM` [`PLAYED_KEY`] is written against, in the one place its two aliases are bound so
/// that an expression and its join cannot drift apart.
///
/// **`LEFT JOIN`, never an inner one**, for [`release_group_copies`]' reason: `cards` is dropped
/// and recreated on every sync and `deck_cards.card_id` is soft, so an inner join would take
/// every orphaned row out of the answer — and a deck would stop playing exactly the cards whose
/// rows are already flagged for the reader to look at.
const PLAYED_FROM: &str = "deck_cards dc LEFT JOIN cards c ON c.id = dc.card_id";

/// Every card this deck's **live** list plays, as [`PLAYED_KEY`]s, each once.
///
/// **`LIVE` only, and that is the rule rather than a narrowing of it.** A theory list is a plan
/// and a plan holds no cards ([`crate::collection_alloc::THEORY_HOLDS_NOTHING`]), so a deck that
/// has only *thought about* a card does not play it — filing copies against a theory row would
/// put the reader's cardboard in a folder no list claims, which is the state this whole rule
/// exists to make unreachable.
///
/// `DISTINCT`, because one card can sit in two piles of one deck and the caller is asking which
/// cards the deck plays rather than how many rows say so. `ORDER BY` the key itself, so two runs
/// over one deck answer in one order — a caller comparing two answers must not see a difference
/// SQLite chose.
///
/// A deck with an empty live list answers `[]`, and so does a deck id with no deck behind it:
/// this is a fact about rows, and [`read_deck`] is where "is there a deck" is asked.
pub fn played_keys(conn: &Connection, deck_id: i64) -> Result<Vec<String>, String> {
    let sql = format!(
        "SELECT DISTINCT {key} FROM {from}
          WHERE dc.deck_id = ?1 AND dc.variant = ?2
          ORDER BY 1",
        key = PLAYED_KEY,
        from = PLAYED_FROM,
    );
    let keys: Vec<String> = conn
        .prepare(&sql)
        .and_then(|mut s| s.query_map(params![deck_id, LIVE], |r| r.get(0))?.collect())
        .map_err(|e| e.to_string())?;
    Ok(keys)
}

/// Does this deck's **live** list already play the card this printing is of?
///
/// The one question [`crate::collection_alloc::collection_to_deck`]'s folder rule asks, and it
/// is asked one printing at a time because that is what a filing holds: a `collection_entries`
/// row names a printing, and whether the deck lists *that* printing or another of the same card
/// is exactly the distinction [`PLAYED_KEY`] exists to erase.
///
/// **The printing's own key is resolved first, in Rust, rather than folded into the comparison.**
/// The alternative reads `c.oracle_id = (SELECT oracle_id FROM cards WHERE id = ?) OR
/// dc.card_id = ?`, which is [`PLAYED_KEY`]'s NULL trap on the *other* side of the `=`: an
/// orphaned entry — a `card_id` `cards` has never heard of, or has stopped hearing of since the
/// last sync — makes the sub-select NULL, and NULL against an orphaned deck row's NULL is not a
/// match. So the sub-select is run on its own through
/// [`rusqlite::OptionalExtension::optional`], and a printing with no `cards` row falls back to
/// **its own id**, which is the one thing an orphaned entry always still has. Two orphans of the
/// same printing then match on that id, which is the best answer there is when nothing in the
/// database can say what card either of them is.
pub(crate) fn plays_card(conn: &Connection, deck_id: i64, card_id: &str) -> Result<bool, String> {
    let wanted: String = conn
        .query_row(
            "SELECT coalesce(oracle_id, ?1) FROM cards WHERE id = ?1",
            params![card_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or_else(|| card_id.to_owned());
    let sql = format!(
        "SELECT 1 FROM {from}
          WHERE dc.deck_id = ?1 AND dc.variant = ?2 AND {key} = ?3
          LIMIT 1",
        from = PLAYED_FROM,
        key = PLAYED_KEY,
    );
    let found: Option<i64> = conn
        .query_row(&sql, params![deck_id, LIVE, wanted], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())?;
    Ok(found.is_some())
}

/// Every deck whose **live** list plays **every one** of these keys.
///
/// The rule read from the collection's end: a reader looking at a row of copies asks which of
/// their decks it could be filed into, and a deck that plays three of the four cards on the page
/// is not one of them. `AND` rather than `OR` is the whole contract, and the `HAVING` is where it
/// is said.
///
/// **One statement, and `count(DISTINCT …)` rather than `count(…)`.** A card can sit in two piles
/// of one deck, so a plain row count would read a deck listing one card twice as a deck playing
/// two cards — a two-key question would answer decks that play only one of them, and a one-key
/// question would drop the deck that plays it twice. Counting the distinct *keys* matched is the
/// only count that means what the `HAVING` claims. The `IN` list is what makes it a group filter
/// at all: without it the count would be over the deck's whole list rather than over the asked-for
/// part of it.
///
/// **Keys are deduplicated first**, [`crate::combos::match_combos`]' rule for its reason: a caller
/// naming one card twice has not asked about two cards, and leaving the duplicate in would make
/// the `HAVING` unsatisfiable — every deck refused, with nothing to say why.
///
/// **No keys is no decks.** Nobody plays nothing, and both other answers are wrong rather than
/// merely unhelpful: "every deck" shows the reader decks for a row nothing has identified, and
/// "the decks with an empty list" is what a `HAVING count(…) = 0` over an `IN ()` would drift
/// toward by accident. So the case is answered here, in Rust, where it can be said.
///
/// `ORDER BY dc.deck_id`, so two runs answer in one order — [`played_keys`]' reason.
///
/// **An unsaved draft deck plays nothing here** ([`DeckRow::draft`]): it is not one of the
/// reader's decks until it is saved, so it is neither a deck a row of copies could be filed into
/// nor one the card's "in decks" count names. Filtered in this statement rather than in
/// [`PLAYED_FROM`], which [`played_keys`] and [`plays_card`] also read for one deck by id — a
/// draft deck's editor asks those of itself.
pub fn decks_playing(conn: &Connection, keys: &[String]) -> Result<Vec<i64>, String> {
    let mut wanted: Vec<&str> = Vec::with_capacity(keys.len());
    let mut seen: HashSet<&str> = HashSet::new();
    for key in keys {
        if seen.insert(key.as_str()) {
            wanted.push(key.as_str());
        }
    }
    if wanted.is_empty() {
        return Ok(Vec::new());
    }
    let holes = vec!["?"; wanted.len()].join(",");
    let sql = format!(
        "SELECT dc.deck_id FROM {from}
          WHERE dc.variant = ? AND {key} IN ({holes})
            AND dc.deck_id NOT IN (SELECT id FROM decks WHERE draft = 1)
          GROUP BY dc.deck_id
         HAVING count(DISTINCT {key}) = ?
          ORDER BY dc.deck_id",
        from = PLAYED_FROM,
        key = PLAYED_KEY,
        holes = holes,
    );
    // One boxed list rather than `params_from_iter` over the keys alone, because the variant and
    // the count ride in the same statement and are not keys — [`crate::filters::Sql`]'s shape,
    // for the reason it has it.
    let mut args: Vec<Box<dyn rusqlite::ToSql>> = Vec::with_capacity(wanted.len() + 2);
    args.push(Box::new(LIVE.to_owned()));
    for key in &wanted {
        args.push(Box::new((*key).to_owned()));
    }
    args.push(Box::new(wanted.len() as i64));
    let decks: Vec<i64> = conn
        .prepare(&sql)
        .and_then(|mut s| {
            s.query_map(
                rusqlite::params_from_iter(args.iter().map(|p| p.as_ref())),
                |r| r.get(0),
            )?
            .collect()
        })
        .map_err(|e| e.to_string())?;
    Ok(decks)
}

/// One deck's live list, valued — the home page's deck tile, and the figure `deck_list` has
/// never carried.
///
/// **Every listed deck gets one of these** — a deck holding no cards and an archived deck
/// included, an unsaved draft deck not — so a caller can index the answer by `deck_id` with no
/// missing-key branch and decide for itself what to draw. That is [`deck_values_for`]'s join
/// shape rather than a promise made in prose: the read starts at `decks` and everything below it
/// is a `LEFT JOIN`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckValue {
    pub deck_id: i64,
    /// What the deck's live list is worth at the marketplace the caller named:
    /// `sum(quantity × unit price)` over [`crate::sorting::deck_card_price_expr`], which is
    /// [`DeckCardRow::unit_price`]'s own expression and not a second one — so a tile and the
    /// deck it opens can never quote one pile at two prices. Never `cards.price_usd`, which is
    /// a display/sort fallback chain: summing it is what this crate forbids everywhere.
    ///
    /// **`None` rather than `0.0` when the marketplace prices nothing in the deck**, which is
    /// [`crate::collection_folders::CollectionFolderSummary::value`]'s rule and for its reason:
    /// a tile is a small number beside a name and has no room for the collection header's
    /// "n unpriced" note, so a deck of cards the feed has never heard of would otherwise read
    /// as a deck worth nothing. `None` draws an em dash, which is this app's answer for a price
    /// it does not have.
    pub value: Option<f64>,
    /// Copies **in that same pile** the marketplace has no price for — the note a widget prints
    /// beside the figure, [`crate::collection::CollectionSummary::unpriced`]'s job on a smaller
    /// surface. Copies rather than rows, because the total it qualifies is copies too, and the
    /// number moves with the marketplace, which is the whole point of showing it.
    pub unpriced: i64,
}

/// Every deck's live list valued at one marketplace — one round trip for the whole wall.
///
/// **The pile is [`DeckRow::card_count`]'s, term for term**: `variant = 'live'`,
/// `cat.is_active = 1`, `cat.kind IN ('main','commander','maybe')`, copied off
/// [`DECK_SELECT`]'s correlated subquery rather than re-derived — [`PIP_COSTS_SQL`]'s
/// arrangement, and for its reason. A tile draws this number directly under that count, so a
/// value covering a different pile than the count covers is a tile disagreeing with itself,
/// and nothing on the screen would say which half to believe. Sideboard and companion are
/// played *beside* the deck and are outside the count; they are therefore outside the value.
/// `the_gallery_count_reads_only_live_rows_in_active_categories` pins the count's literals and
/// `a_decks_value_counts_the_same_cards_its_card_count_does` pins these against them.
///
/// **A theory row is never counted.** `'live'` is spelled out rather than interpolated from
/// [`LIVE`] because there is nothing to interpolate with inside a `format!` already spending
/// its braces on the price — the same trade `DECK_SELECT` makes one screen up.
///
/// **The category filter sits in the join's `ON` and not in a `WHERE`**, which is the one thing
/// here that a reader has to get right: a `WHERE` over a LEFT JOIN drops the deck rows this
/// query exists to keep, and a category predicate written below the join would let a sideboard
/// row through with `cat` NULL and its quantity still in the sum. Chaining `decks → the
/// categories that count → their live cards → the printing` puts every term where it filters
/// what it names.
///
/// **No `GROUP BY` arm for the empty cases.** A deck with no counted category, or with one
/// holding no cards, groups to a single row whose `dc` columns are NULL: `sum()` over nothing
/// is NULL — which is exactly [`DeckValue::value`]'s "nothing priced" — and the `coalesce` on
/// the unpriced count turns the same NULL into `0`.
///
/// **Every deck but an unsaved draft deck** ([`DeckRow::draft`]) — the `WHERE` on `decks`
/// itself, the one table here that is not LEFT JOINed: the tiles this feeds draw
/// [`list_decks`]' decks, which leave drafts out.
pub fn deck_values_for(
    conn: &Connection,
    marketplace: crate::sorting::Marketplace,
) -> Result<Vec<DeckValue>, String> {
    let price = crate::sorting::deck_card_price_expr(marketplace);
    let sql = format!(
        "SELECT d.id,
                sum(dc.quantity * ({price})),
                coalesce(sum(CASE WHEN dc.id IS NOT NULL AND ({price}) IS NULL
                                  THEN dc.quantity ELSE 0 END), 0)
           FROM decks d
           LEFT JOIN deck_categories cat
                  ON cat.deck_id = d.id
                 AND cat.is_active = 1
                 AND cat.kind IN ('main','commander','maybe')
           LEFT JOIN deck_cards dc
                  ON dc.category_id = cat.id
                 AND dc.deck_id = d.id
                 AND dc.variant = 'live'
           LEFT JOIN cards c ON c.id = dc.card_id
          WHERE d.draft = 0
          GROUP BY d.id
          ORDER BY d.id"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(DeckValue {
                deck_id: r.get(0)?,
                value: r.get(1)?,
                unpriced: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// Everything the Commander bracket estimate is made of, for one deck.
///
/// Serialised `camelCase`, as every DTO here is.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeckBracketRead {
    pub deck_id: i64,
    pub cards: Vec<BracketCardRow>,
    /// The fourth signal, and the one no amount of reading a card's own text can find: a
    /// two-card infinite is a fact about an *interaction*. **A database that has never fetched
    /// Commander Spellbook's file answers `[]`**, which the crate documents as a supported state
    /// rather than an error — the estimate is then made from three signals instead of four.
    pub combos: Vec<crate::combos::DeckCombo>,
}

/// The pile the bracket is read over: **live rows in an active category, every kind.**
///
/// Deliberately *not* [`PIP_COSTS_SQL`]'s three kinds. A sideboard is inside a Commander deck's
/// bracket — the format has no sideboard, so a reader who has filed cards there has filed them
/// somewhere the estimate still has to see — and this is what `DeckBracket.tsx` hands the
/// estimator today, which filters `categoryActive` and nothing else. Two reads of one deck
/// answering two different piles is the disagreement worth avoiding; the gallery and the editor
/// have to reach the same bracket for the same deck.
///
/// **`SELECT DISTINCT`, because the estimator dedupes by name anyway.** A card in two piles, or
/// as a foil row beside a regular one, is two `deck_cards` rows saying one thing about a bracket
/// — and this read ships oracle text for every deck on the page at once (measured on the dev
/// database: 397 distinct cards across 4 decks, 59 KB of text). The `ORDER BY` names all five
/// selected columns rather than the name alone, so two runs over one database cannot answer in
/// two different orders even where a name is carried by rows that differ.
///
/// `LEFT JOIN cards` is this file's discipline unchanged: an orphaned row keeps its
/// denormalized name and contributes no text, which is the honest reading — nothing is known
/// about a card that is not there.
const BRACKET_CARDS_SQL: &str = "
SELECT DISTINCT dc.name, c.game_changer, c.game_changer_category, c.oracle_text, c.faces
  FROM deck_cards dc
  JOIN deck_categories cat ON cat.id = dc.category_id
  LEFT JOIN cards c ON c.id = dc.card_id
 WHERE dc.deck_id = ?1 AND dc.variant = 'live' AND cat.is_active = 1
 ORDER BY dc.name, c.game_changer, c.game_changer_category, c.oracle_text, c.faces";

/// The printings the combo matcher is asked about — **the same pile [`BRACKET_CARDS_SQL`]
/// reads**, deduped, which is `DeckBracket.tsx:117-121` in SQL.
///
/// The two have to be one pile: `estimateBracket`'s own doc says the combos handed to it are not
/// re-checked, so a caller that matched over a switched-off pile's cards gets back a combo the
/// deck does not really play and nothing downstream can tell.
const BRACKET_IDS_SQL: &str = "
SELECT DISTINCT dc.card_id
  FROM deck_cards dc
  JOIN deck_categories cat ON cat.id = dc.category_id
 WHERE dc.deck_id = ?1 AND dc.variant = 'live' AND cat.is_active = 1
 ORDER BY dc.card_id";

/// Everything the bracket estimate needs, for the decks the caller names.
///
/// **The caller passes the ids, and that is the boundary rather than a convenience.** Which
/// formats have a command zone is a `format_specs.commander_rule` question TypeScript already
/// answers (`useFormatSpecs`), so a `WHERE fs.commander_rule …` here would be this crate drawing
/// a conclusion — and it would have to draw it again, differently, the day a second format grew
/// brackets. The gallery asks about the decks it means to draw a bracket under.
///
/// **One entry per requested id, in request order**, [`crate::tags`]'s contract for its two
/// per-card reads and for its reason: the caller holds a list and wants a lookup, and a deck
/// that has been deleted since the list was taken answers empty lists rather than going missing
/// from a positional answer. An empty request answers an empty list without touching the
/// database.
///
/// **A deck listing more than [`crate::combos::MAX_CARD_IDS`] distinct printings fails the whole
/// read**, with [`crate::combos::TOO_MANY_CARDS`] — [`crate::combos::match_combos`]'s own
/// refusal, propagated rather than caught. That is `combos_for_cards`' behaviour unchanged, and
/// the alternative — a silently truncated id list — would answer a *wrong* combo set that reads
/// exactly like a right one. The bound is 1 000 distinct printings against a Commander deck's
/// hundred.
pub fn bracket_reads(conn: &Connection, deck_ids: &[i64]) -> Result<Vec<DeckBracketRead>, String> {
    if deck_ids.is_empty() {
        return Ok(Vec::new());
    }
    let mut cards_stmt = conn.prepare(BRACKET_CARDS_SQL).map_err(|e| e.to_string())?;
    let mut ids_stmt = conn.prepare(BRACKET_IDS_SQL).map_err(|e| e.to_string())?;

    let mut out = Vec::with_capacity(deck_ids.len());
    for &deck_id in deck_ids {
        let cards: Vec<BracketCardRow> = cards_stmt
            .query_map(params![deck_id], |r| {
                Ok(BracketCardRow {
                    name: r.get(0)?,
                    // `Option<bool>` and then `false`, for the reason on the field itself: the
                    // column is nullable and the LEFT JOIN can leave it absent besides.
                    game_changer: r.get::<_, Option<bool>>(1)?.unwrap_or(false),
                    game_changer_category: r.get(2)?,
                    oracle_text: r.get(3)?,
                    faces: r.get(4)?,
                    // A literal rather than `cat.is_active`, which the `WHERE` has already
                    // pinned to 1. See the field's own doc for why it is carried at all.
                    category_active: true,
                })
            })
            .and_then(|rows| rows.collect())
            .map_err(|e| e.to_string())?;

        let card_ids: Vec<String> = ids_stmt
            .query_map(params![deck_id], |r| r.get::<_, String>(0))
            .and_then(|rows| rows.collect())
            .map_err(|e| e.to_string())?;

        out.push(DeckBracketRead {
            deck_id,
            cards,
            combos: crate::combos::match_combos(conn, &card_ids)?,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::fixtures::*;
    use super::*;

    /// The marketplace a test that is **not about prices** reads through. Named rather than
    /// spelled `Marketplace::default()` at fifteen call sites, so that the handful of tests
    /// that do care about the shop stand out by naming one.
    const ANY_MARKET: crate::sorting::Marketplace = crate::sorting::Marketplace::Tcgplayer;

    /// [`add`], in foil. Named rather than spelled out at each site so that a test about the
    /// finish reads as one at a glance, and so the `None` above stays the visible default.
    fn add_foil(
        conn: &Connection,
        deck_id: i64,
        card_id: &str,
        category_id: i64,
        quantity: i64,
    ) -> EntryChange {
        add_card(
            conn,
            deck_id,
            card_id,
            Some(category_id),
            None,
            LIVE,
            Some("foil"),
            quantity,
        )
        .unwrap()
    }

    /// One collection row, at the plainest grain there is.
    fn own(conn: &Connection, card_id: &str, quantity: i64) -> i64 {
        crate::collection::add_entry(
            conn,
            &crate::collection::EntryInput {
                card_id: card_id.to_owned(),
                finish: "nonfoil".to_owned(),
                quantity,
                ..Default::default()
            },
        )
        .unwrap()
        .id
    }

    /// The collection group that stands for this deck — the `collection_folders` row
    /// [`create_deck`] makes. Panics rather than creating one, [`kind_of`]'s rule: a deck with
    /// no group is a broken invariant and not a fixture to paper over.
    fn group_of(conn: &Connection, deck_id: i64) -> i64 {
        conn.query_row(
            "SELECT id FROM collection_folders WHERE deck_id = ?1",
            params![deck_id],
            |r| r.get(0),
        )
        .unwrap_or_else(|e| panic!("deck {deck_id} has no collection group: {e}"))
    }

    /// One collection row filed into the deck's own group — what "this deck holds this card"
    /// means since schema v25. Written through [`crate::collection::add_entry`] and then
    /// [`crate::collection_folders::refile_entry`], which is the app's own pair of writes
    /// rather than a hand-built row: the grain and the merge are theirs.
    fn file_into_group(conn: &Connection, deck_id: i64, card_id: &str, quantity: i64) -> i64 {
        let folder = group_of(conn, deck_id);
        let entry = own(conn, card_id, quantity);
        crate::collection_folders::refile_entry(conn, entry, Some(folder))
            .unwrap()
            .id
    }

    /// Copies of one printing sitting in one folder — `0` when it holds none. A sum over
    /// `quantity` rather than a row count, because a split leaves two rows where there was one
    /// and the question every test here asks is how many *cards* are in a place.
    fn folder_copies(conn: &Connection, folder: i64, card_id: &str) -> i64 {
        conn.query_row(
            "SELECT coalesce(sum(quantity), 0) FROM collection_entries
              WHERE folder_id = ?1 AND card_id = ?2",
            params![folder, card_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// [`file_into_group`], in a named finish — the axis that helper does not carry, because
    /// the sixty tests above it are about printings and the grain is now both.
    fn file_finish_into_group(
        conn: &Connection,
        deck_id: i64,
        card_id: &str,
        finish: &str,
        quantity: i64,
    ) -> i64 {
        let folder = group_of(conn, deck_id);
        let entry = crate::collection::add_entry(
            conn,
            &crate::collection::EntryInput {
                card_id: card_id.to_owned(),
                finish: finish.to_owned(),
                quantity,
                ..Default::default()
            },
        )
        .unwrap()
        .id;
        crate::collection_folders::refile_entry(conn, entry, Some(folder))
            .unwrap()
            .id
    }

    /// [`folder_copies`] at the grain custody is now kept at. The finish-blind form stays: the
    /// tests that use it are asking "how many of this card are in this place", which is still a
    /// fair question and still its own.
    fn folder_copies_of(conn: &Connection, folder: i64, card_id: &str, finish: &str) -> i64 {
        conn.query_row(
            "SELECT coalesce(sum(quantity), 0) FROM collection_entries
              WHERE folder_id = ?1 AND card_id = ?2 AND finish = ?3",
            params![folder, card_id, finish],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// The one holding area `Recently removed`, by id.
    fn removed_group(conn: &Connection) -> i64 {
        conn.query_row(
            "SELECT id FROM collection_folders WHERE kind = 'removed'",
            [],
            |r| r.get(0),
        )
        .expect("every database past v25 has one `removed` folder")
    }

    fn card_row<'a>(detail: &'a DeckDetail, card_id: &str, category_id: i64) -> &'a DeckCardRow {
        detail
            .cards
            .iter()
            .find(|r| r.card_id == card_id && r.category_id == category_id)
            .unwrap_or_else(|| panic!("no `{card_id}` in category {category_id}"))
    }

    /// What the deck says it owns of one printing, read the way the editor reads it.
    fn owned_of(conn: &Connection, deck_id: i64, card_id: &str, category_id: i64) -> i64 {
        let detail = get_deck(conn, deck_id, LIVE, ANY_MARKET).unwrap().unwrap();
        card_row(&detail, card_id, category_id).owned_quantity
    }

    fn count(conn: &Connection, table: &str) -> i64 {
        conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }

    /// The card write is the collection quick-add's contract on the deck grain: the same
    /// printing in the same category twice is one row with a bigger number, and the printing
    /// AND name are denormalized from `cards` at write time — the only moment they are
    /// knowable, and the reason the row outlives the id (spec §6, CLAUDE.md).
    #[test]
    fn adding_the_same_card_to_the_same_category_twice_folds() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);

        let first = add(&conn, deck.id, "bolt-jp", main, 2);
        let second = add(&conn, deck.id, "bolt-jp", main, 2);

        assert_eq!(first.id, second.id, "the same grain is the same row");
        assert_eq!(second.quantity, 4);
        assert_eq!(count(&conn, "deck_cards"), 1);

        let (set, cn, lang, name): (String, String, String, String) = conn
            .query_row(
                "SELECT set_code, collector_number, lang, name FROM deck_cards WHERE id = ?1",
                params![second.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            (set.as_str(), cn.as_str(), lang.as_str(), name.as_str()),
            ("4ed", "209", "ja", "Lightning Bolt"),
            "the printing and the name are copied from `cards` at write time"
        );

        // `category_id` is in the grain: the same printing in the Maybeboard is a second
        // intention, not the same row somewhere else.
        let scratch = add(
            &conn,
            deck.id,
            "bolt-jp",
            kind_of(&conn, deck.id, "maybe"),
            1,
        );
        assert_ne!(scratch.id, second.id);
        assert_eq!(count(&conn, "deck_cards"), 2);

        // …and so is `variant`: a change tried out in Theory is a row of its own, never a
        // draft that could silently overwrite the deck as it is sleeved. (Filed under the plan's
        // own Main deck, since a pile belongs to one list — user schema v53.)
        let plan_main = plan_pile(&conn, deck.id, main);
        let theory = add_card(
            &conn,
            deck.id,
            "bolt-jp",
            Some(plan_main),
            None,
            THEORY,
            None,
            3,
        )
        .unwrap();
        assert_ne!(theory.id, second.id);
        assert_eq!(
            theory.quantity, 3,
            "and it started from nothing, not from 4"
        );
        assert_eq!(count(&conn, "deck_cards"), 3);
    }

    /// The add path's other arm: a **name** rather than an id, found-or-created. This is what
    /// "when a card is added but not to a specific category, it should find its card category
    /// or create it" means — the word is computed in TypeScript, the find-or-create is here.
    #[test]
    fn adding_by_category_name_finds_or_creates_one_and_needing_neither_is_refused() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let before = count(&conn, "deck_categories");

        let first = add_card(
            &conn,
            deck.id,
            "bolt-lea",
            None,
            Some("Burn spells"),
            LIVE,
            None,
            2,
        )
        .unwrap();
        let second = add_card(
            &conn,
            deck.id,
            "bolt-lea",
            None,
            Some("Burn spells"),
            LIVE,
            None,
            2,
        )
        .unwrap();

        assert_eq!(first.id, second.id, "the second add found the first's pile");
        assert_eq!(second.quantity, 4);
        assert_eq!(
            count(&conn, "deck_categories"),
            before + 1,
            "one new category, not two"
        );
        let (name, kind, active): (String, String, bool) = conn
            .query_row(
                "SELECT cat.name, cat.kind, cat.is_active
                   FROM deck_cards dc JOIN deck_categories cat ON cat.id = dc.category_id
                  WHERE dc.id = ?1",
                params![first.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(
            (name.as_str(), kind.as_str(), active),
            ("Burn spells", "main", true),
            "a category the user's own cards made is a `main` one, and it counts"
        );

        // Neither an id nor a name is refused in words, and before anything is written:
        // `deck_cards.category_id` is NOT NULL, so there is no row to make.
        let err = add_card(&conn, deck.id, "bolt-m10", None, None, LIVE, None, 1).unwrap_err();
        assert_eq!(err, NO_CATEGORY);
        assert_eq!(count(&conn, "deck_cards"), 1, "and nothing was written");

        // Both: the id wins, because it is the more specific instruction and the one a drag
        // carries. The name is not even looked at, so no category is made for it.
        let categories = count(&conn, "deck_categories");
        let explicit = add_card(
            &conn,
            deck.id,
            "bolt-m10",
            Some(kind_of(&conn, deck.id, "side")),
            Some("Ignored"),
            LIVE,
            None,
            1,
        )
        .unwrap();
        assert_eq!(count(&conn, "deck_categories"), categories);
        let landed: String = conn
            .query_row(
                "SELECT cat.name FROM deck_cards dc
                   JOIN deck_categories cat ON cat.id = dc.category_id WHERE dc.id = ?1",
                params![explicit.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(landed, "Sideboard");
    }

    /// The two fences every card write opens with: a variant the schema does not know, and a
    /// category id that resolves to another deck's pile. Neither is stopped by the DDL —
    /// `deck_cards.category_id`'s foreign key only asks that the category *exist* — so both
    /// are refused here, in words, before a row can be filed into the wrong deck.
    #[test]
    fn an_unknown_variant_and_another_decks_category_are_both_refused_in_words() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let other = create_deck(&conn, &input("Angels", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let theirs = main_of(&conn, other.id);

        let err = add_card(
            &conn,
            deck.id,
            "bolt-lea",
            Some(main),
            None,
            "draft",
            None,
            1,
        )
        .unwrap_err();
        assert!(err.contains("draft"), "{err}");
        for variant in crate::schema::DECK_VARIANTS {
            assert!(
                err.contains(variant),
                "the refusal names `{variant}`: {err}"
            );
        }

        let err = add_card(
            &conn,
            deck.id,
            "bolt-lea",
            Some(theirs),
            None,
            LIVE,
            None,
            1,
        )
        .unwrap_err();
        assert_eq!(err, crate::deck_meta::CATEGORY_WRONG_DECK);

        let err = add_card(
            &conn,
            deck.id,
            "bolt-lea",
            Some(theirs + 999),
            None,
            LIVE,
            None,
            1,
        )
        .unwrap_err();
        assert_eq!(
            err,
            crate::deck_meta::CATEGORY_GONE,
            "gone and not-yours are different things to tell a stale editor"
        );
        assert_eq!(count(&conn, "deck_cards"), 0, "and nothing was written");

        // Every card write runs the same two fences, so the CHECK and the FK never reach a
        // user. **The row has to exist first and the refusal has to be compared by text**, and
        // both halves are the point: with an empty deck every one of these calls errors at its
        // row lookup instead, with `card_gone`, so an `is_err()` here goes on passing with the
        // fences deleted from all three commands. That is what this assertion used to be.
        add(&conn, deck.id, "bolt-lea", main, 4);
        assert_eq!(
            set_card_quantity(&conn, deck.id, "bolt-lea", theirs, LIVE, None, 1).unwrap_err(),
            crate::deck_meta::CATEGORY_WRONG_DECK
        );
        let err =
            set_card_quantity(&conn, deck.id, "bolt-lea", main, "draft", None, 1).unwrap_err();
        assert!(err.contains("draft"), "{err}");
        assert_eq!(
            move_card(
                &conn,
                deck.id,
                "bolt-lea",
                main,
                Some(theirs),
                None,
                LIVE,
                None
            )
            .unwrap_err(),
            crate::deck_meta::CATEGORY_WRONG_DECK,
            "the destination is fenced as well as the source"
        );
        assert_eq!(
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", theirs, LIVE, None).unwrap_err(),
            crate::deck_meta::CATEGORY_WRONG_DECK
        );
        assert_eq!(
            count(&conn, "deck_cards"),
            1,
            "and the one row that does exist is untouched"
        );
    }

    /// A deck born with a plan — [`DeckInput::theory_enabled`], which seeds the plan's four
    /// zones beside the live list's and moves nothing.
    fn planned(conn: &Connection, name: &str) -> i64 {
        create_deck(
            conn,
            &DeckInput {
                theory_enabled: Some(true),
                ..input(name, "modern")
            },
        )
        .unwrap()
        .id
    }

    /// One pile's list and shape — `variant`, `kind`, `is_active`, `sort_order`, `origin` —
    /// which is everything `deck_meta::counterpart_in` copies onto a pile it makes, and the list
    /// it made it in.
    fn pile_shape(conn: &Connection, id: i64) -> (String, String, bool, i64, String) {
        conn.query_row(
            "SELECT variant, kind, is_active, sort_order, origin
               FROM deck_categories WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .unwrap()
    }

    /// **`Add to actual` on a theory row** (issue #592): one more copy, in the live pile of the
    /// same name, folded on the grain into the row already there — and the theory row stays
    /// where it was, because the press copies a card across and moves nothing. The history row
    /// is an ordinary `add` in the list the card went into.
    #[test]
    fn adding_to_the_other_list_folds_into_its_pile_of_the_same_name() {
        let conn = seeded();
        let deck = planned(&conn, "Burn");
        let live_main = main_of(&conn, deck);
        let plan_main = plan_pile(&conn, deck, live_main);
        let planned_row = add_card(
            &conn,
            deck,
            "bolt-m10",
            Some(plan_main),
            None,
            THEORY,
            None,
            3,
        )
        .unwrap();
        let sleeved = add(&conn, deck, "bolt-m10", live_main, 2);
        let piles = count(&conn, "deck_categories");

        let landed =
            add_card_to_other_list(&conn, deck, "bolt-m10", plan_main, LIVE, None, 1).unwrap();

        assert_eq!(
            (landed.id, landed.quantity, landed.removed),
            (sleeved.id, 3, false),
            "folded into the live row, 2 + 1"
        );
        assert_eq!(
            count(&conn, "deck_categories"),
            piles,
            "the pile was found, not made"
        );
        let plan_quantity: i64 = conn
            .query_row(
                "SELECT quantity FROM deck_cards WHERE id = ?1",
                params![planned_row.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(plan_quantity, 3, "and the plan's row is untouched");
        let newest = crate::deck_audit::list(&conn, deck, 1).unwrap().remove(0);
        assert_eq!(
            (newest.variant.as_str(), newest.kind.as_str()),
            (LIVE, crate::deck_audit::ADD)
        );
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&newest.payload).unwrap(),
            json!({ "category": "Main deck", "quantity": 1 })
        );
    }

    /// **A predefined zone is matched by kind, not by name** — `counterpart_in`'s rule, so a
    /// plan's Sideboard under another name still lands its card in the live Sideboard rather
    /// than inventing a live pile called that. Renamed in SQL, because `rename_category` refuses
    /// a zone; the name is what a legacy deck's backfill or a synced row can carry.
    #[test]
    fn adding_a_renamed_zone_to_the_other_list_finds_that_lists_zone_of_the_kind() {
        let conn = seeded();
        let deck = planned(&conn, "Burn");
        let plan_side = plan_pile(&conn, deck, kind_of(&conn, deck, "side"));
        conn.execute(
            "UPDATE deck_categories SET name = 'Wishboard' WHERE id = ?1",
            params![plan_side],
        )
        .unwrap();
        add_card(
            &conn,
            deck,
            "bolt-lea",
            Some(plan_side),
            None,
            THEORY,
            None,
            1,
        )
        .unwrap();
        let piles = count(&conn, "deck_categories");

        let landed =
            add_card_to_other_list(&conn, deck, "bolt-lea", plan_side, LIVE, None, 1).unwrap();

        let filed: i64 = conn
            .query_row(
                "SELECT category_id FROM deck_cards WHERE id = ?1",
                params![landed.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(filed, kind_of(&conn, deck, "side"), "the live Sideboard");
        assert_eq!(count(&conn, "deck_categories"), piles, "and no `Wishboard`");
    }

    /// **A pile the other list lacks is made there as a copy of the source** — kind,
    /// `is_active`, `sort_order` and `origin` — and one Ctrl+Z takes it away with the card, which
    /// is `add_card`'s `categories_before` diff doing for this arm what it does for the name arm.
    /// Live into theory, the direction the test above does not drive, and from a switched-off
    /// `auto` pile so the copied columns are not all their defaults.
    #[test]
    fn a_pile_the_other_list_lacks_is_made_as_a_copy_and_undo_takes_it_away() {
        let conn = seeded();
        let deck = planned(&conn, "Burn");
        let burn = crate::deck_meta::category_for_name(&conn, deck, LIVE, "Burn spells").unwrap();
        crate::deck_meta::set_category_active(&conn, burn, false).unwrap();
        add(&conn, deck, "bolt-lea", burn, 2);
        let piles = count(&conn, "deck_categories");

        let landed =
            add_card_to_other_list(&conn, deck, "bolt-lea", burn, THEORY, None, 1).unwrap();

        assert_eq!(count(&conn, "deck_categories"), piles + 1);
        let made: i64 = conn
            .query_row(
                "SELECT category_id FROM deck_cards WHERE id = ?1",
                params![landed.id],
                |r| r.get(0),
            )
            .unwrap();
        let (list, kind, active, order, origin) = pile_shape(&conn, burn);
        assert_eq!(list, LIVE);
        assert_eq!(
            pile_shape(&conn, made),
            (THEORY.to_owned(), kind, active, order, origin),
            "the same shape, in the plan"
        );
        assert_eq!(landed.quantity, 1);

        let cursor = crate::deck_undo::next_undo(&conn, deck).unwrap().unwrap();
        crate::deck_undo::apply_reversal(&conn, deck, cursor, true).unwrap();

        assert_eq!(
            count(&conn, "deck_categories"),
            piles,
            "the pile went with the card"
        );
        assert_eq!(
            count(
                &conn,
                &format!("deck_cards WHERE deck_id = {deck} AND variant = 'theory'")
            ),
            0
        );
        assert_eq!(
            count(
                &conn,
                &format!("deck_cards WHERE deck_id = {deck} AND variant = 'live'")
            ),
            1,
            "and the live row it was copied from stays"
        );
    }

    /// A regular deck and a virtual one keep one list each, so there is no other list to add
    /// to — refused in words, and nothing written, the deck's stamp included.
    #[test]
    fn adding_to_the_other_list_refuses_a_deck_that_keeps_one_list() {
        let conn = seeded();
        for deck in [
            create_deck(&conn, &input("Burn", "modern")).unwrap().id,
            create_deck(&conn, &virtual_input("Arena Burn")).unwrap().id,
        ] {
            let main = main_of(&conn, deck);
            add(&conn, deck, "bolt-lea", main, 1);
            stop_the_clock(&conn, deck);
            let (cards, piles, history) = (
                count(&conn, "deck_cards"),
                count(&conn, "deck_categories"),
                count(&conn, "deck_audit"),
            );

            assert_eq!(
                add_card_to_other_list(&conn, deck, "bolt-lea", main, THEORY, None, 1).unwrap_err(),
                NO_OTHER_LIST
            );
            assert_eq!(
                (
                    count(&conn, "deck_cards"),
                    count(&conn, "deck_categories"),
                    count(&conn, "deck_audit"),
                ),
                (cards, piles, history)
            );
            assert_eq!(touched_at(&conn, deck), UNMOVED, "the stamp rolled back");
        }
    }

    /// The source pile must be this deck's (`counterpart_in`'s own `CATEGORY_GONE`) and must be
    /// in the **other** list — a pile of the list the card is going to would find itself, which
    /// is an ordinary add and not this press.
    #[test]
    fn adding_to_the_other_list_refuses_a_pile_that_is_not_the_other_lists() {
        let conn = seeded();
        let deck = planned(&conn, "Burn");
        let other = planned(&conn, "Angels");
        let live_main = main_of(&conn, deck);
        let plan_main = plan_pile(&conn, deck, live_main);
        let theirs = main_of(&conn, other);
        let (cards, piles) = (count(&conn, "deck_cards"), count(&conn, "deck_categories"));

        let refuse = |source: i64, variant: &str| {
            add_card_to_other_list(&conn, deck, "bolt-lea", source, variant, None, 1).unwrap_err()
        };
        assert_eq!(refuse(live_main, LIVE), SAME_LIST);
        assert_eq!(refuse(plan_main, THEORY), SAME_LIST);
        assert_eq!(refuse(theirs, THEORY), crate::deck_meta::CATEGORY_GONE);
        assert_eq!(
            refuse(theirs + 999, THEORY),
            crate::deck_meta::CATEGORY_GONE
        );
        assert_eq!(
            (count(&conn, "deck_cards"), count(&conn, "deck_categories")),
            (cards, piles),
            "and nothing was written"
        );
    }

    /// A stale editor's dead deck id hears [`GONE`] — the pile check sits behind `touch_deck`,
    /// the crate's placement rule for a write, so neither [`NO_OTHER_LIST`] nor a missing pile
    /// gets to speak first.
    #[test]
    fn adding_to_the_other_list_on_a_deleted_deck_answers_gone() {
        let conn = seeded();
        let deck = planned(&conn, "Burn");
        let live_main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", live_main, 1);
        delete_deck(&conn, deck).unwrap();

        assert_eq!(
            add_card_to_other_list(&conn, deck, "bolt-lea", live_main, THEORY, None, 1)
                .unwrap_err(),
            GONE
        );
    }

    /// **The finish is carried**: a foil theory row added to the live list is a foil live row,
    /// on the grain beside the regular copy the live pile already holds rather than folded into
    /// it.
    #[test]
    fn adding_to_the_other_list_carries_the_finish() {
        let conn = seeded();
        let deck = planned(&conn, "Burn");
        let live_main = main_of(&conn, deck);
        let plan_main = plan_pile(&conn, deck, live_main);
        add_card(
            &conn,
            deck,
            "bolt-m10",
            Some(plan_main),
            None,
            THEORY,
            Some("foil"),
            2,
        )
        .unwrap();
        let regular = add(&conn, deck, "bolt-m10", live_main, 1);

        let landed =
            add_card_to_other_list(&conn, deck, "bolt-m10", plan_main, LIVE, Some("foil"), 1)
                .unwrap();

        assert_ne!(landed.id, regular.id, "a row of its own");
        assert_eq!(landed.quantity, 1);
        let finish: Option<String> = conn
            .query_row(
                "SELECT finish FROM deck_cards WHERE id = ?1",
                params![landed.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(finish.as_deref(), Some("foil"));
        let regular_quantity: i64 = conn
            .query_row(
                "SELECT quantity FROM deck_cards WHERE id = ?1",
                params![regular.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(regular_quantity, 1, "and the regular copy is untouched");
    }

    #[test]
    fn zero_removes_the_deck_card_and_negative_is_refused() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let added = add(&conn, deck.id, "bolt-lea", main, 4);

        let lowered = set_card_quantity(&conn, deck.id, "bolt-lea", main, LIVE, None, 1).unwrap();
        assert_eq!(
            (lowered.id, lowered.quantity, lowered.removed),
            (added.id, 1, false),
            "an absolute quantity, not an addition"
        );

        let err = set_card_quantity(&conn, deck.id, "bolt-lea", main, LIVE, None, -1).unwrap_err();
        assert!(err.contains("is not a quantity"), "{err}");
        assert_eq!(count(&conn, "deck_cards"), 1, "and it never deletes");

        let removed = set_card_quantity(&conn, deck.id, "bolt-lea", main, LIVE, None, 0).unwrap();
        assert_eq!(
            (removed.id, removed.quantity, removed.removed),
            (added.id, 0, true)
        );
        assert_eq!(count(&conn, "deck_cards"), 0);
    }

    /// `Clear stack` empties **one pile of one variant**, and the two things it must not
    /// reach are the other pile and the other list.
    ///
    /// The theory half is the one worth the seeding. Since user schema v53 the plan keeps a
    /// "Main deck" of its own, so the theory row sits in a different pile of the same name —
    /// the one the Theory tab draws beside this one — and a clear of the live pile must leave it
    /// exactly where it was.
    #[test]
    fn clearing_a_stack_empties_one_pile_of_one_variant() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let plan_main = plan_pile(&conn, deck.id, main);

        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-m10", main, 3);
        add(&conn, deck.id, "bolt-lea", side, 2);
        add_card(
            &conn,
            deck.id,
            "bolt-lea",
            Some(plan_main),
            None,
            THEORY,
            None,
            1,
        )
        .unwrap();

        // Copies, not rows: two printings at 4 and 3 is the 7 the confirmation quoted.
        let cleared = clear_category(&conn, deck.id, main, LIVE).unwrap();
        assert_eq!(cleared, 7, "copies, never the two rows it deleted");

        let rows: Vec<(i64, String, i64)> = conn
            .prepare(
                "SELECT category_id, variant, quantity FROM deck_cards
                  WHERE deck_id = ?1 ORDER BY category_id, variant",
            )
            .unwrap()
            .query_map(params![deck.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        // Sideboard first: it is a seeded predefined pile, and `main_of` creates "Main deck" on
        // first ask, so the id it gets is the higher one — and the plan's pile is made after it.
        assert_eq!(
            rows,
            vec![
                (side, LIVE.to_owned(), 2),
                (plan_main, THEORY.to_owned(), 1)
            ],
            "the theory copy in the plan's pile of that name stays, and so does the other \
             pile's live row"
        );

        let history = crate::deck_audit::list(&conn, deck.id, 10).unwrap();
        let removes: Vec<(i64, Option<String>, serde_json::Value)> = history
            .iter()
            .filter(|r| r.kind == crate::deck_audit::REMOVE)
            .map(|r| {
                (
                    r.delta,
                    r.card_id.clone(),
                    serde_json::from_str(&r.payload).unwrap(),
                )
            })
            .collect();
        assert_eq!(
            removes,
            vec![(
                -7,
                None,
                json!({ "action": "clear", "category": "Main deck", "cards": 7 })
            )],
            "one row for the whole pile, naming no card because the event is about a pile — \
             and carrying the `action` that keeps `auditText.ts` from reading it as \
             `Removed 7 × a card`"
        );
    }

    /// An empty pile is not a write. No history, no `updated_at`, no allocator run — the same
    /// choice [`set_card_quantity`]'s zero arm makes, for the same stated reason.
    #[test]
    fn clearing_an_empty_stack_writes_nothing_at_all() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "bolt-lea", main, 4);

        conn.execute(
            "UPDATE decks SET updated_at = 0 WHERE id = ?1",
            params![deck.id],
        )
        .unwrap();
        let before = crate::deck_audit::list(&conn, deck.id, 50).unwrap().len();

        assert_eq!(clear_category(&conn, deck.id, side, LIVE).unwrap(), 0);
        assert_eq!(
            crate::deck_audit::list(&conn, deck.id, 50).unwrap().len(),
            before,
            "a `remove` of zero copies is a history of a change that never happened"
        );
        let touched: i64 = conn
            .query_row(
                "SELECT updated_at FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            touched, 0,
            "and opening a menu on an empty column does not move the deck"
        );
    }

    /// The two fences every card write opens with, on the one command that takes a category
    /// without taking a card.
    #[test]
    fn clearing_a_stack_runs_the_same_two_fences() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let theirs = main_of(
            &conn,
            create_deck(&conn, &input("Somebody else's", "modern"))
                .unwrap()
                .id,
        );
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        assert_eq!(
            clear_category(&conn, deck.id, theirs, LIVE).unwrap_err(),
            crate::deck_meta::CATEGORY_WRONG_DECK
        );
        assert_eq!(
            clear_category(&conn, deck.id, main + 9_999, LIVE).unwrap_err(),
            crate::deck_meta::CATEGORY_GONE,
            "gone and not-yours stay different things to tell a stale editor"
        );
        let err = clear_category(&conn, deck.id, main, "draft").unwrap_err();
        assert!(err.contains("draft"), "{err}");
        assert_eq!(count(&conn, "deck_cards"), 1, "and nothing was emptied");
    }

    /// **Clearing a pile gives the copies behind it back.** A `deck_cards` row is an intention
    /// and dies with the press; a row in the deck's group is a card the reader physically owns,
    /// and it goes to `Recently removed` — [`crate::collection_alloc::deck_to_collection`]'s act
    /// in bulk. Without it the copies stay filed under a deck that has never heard of them:
    /// invisible, and unavailable to every other deck for ever.
    ///
    /// **The split is the half worth seeding.** The group holds *one* row for the grain, three
    /// copies backing two piles, so clearing the main deck may take two of them and no more —
    /// a whole-row refile would empty the sideboard as well and nothing on screen would say so.
    #[test]
    fn clearing_a_pile_files_its_copies_into_recently_removed() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "bolt-lea", main, 2);
        add(&conn, deck.id, "bolt-lea", side, 1);
        file_into_group(&conn, deck.id, "bolt-lea", 3);

        assert_eq!(clear_category(&conn, deck.id, main, LIVE).unwrap(), 2);

        let group = group_of(&conn, deck.id);
        assert_eq!(
            folder_copies(&conn, removed_group(&conn), "bolt-lea"),
            2,
            "the two the main deck was holding are on the reader's desk"
        );
        assert_eq!(
            folder_copies(&conn, group, "bolt-lea"),
            1,
            "and the sideboard's copy is still the deck's"
        );
    }

    /// A theory pile is a plan, and a plan holds no cards — so a clear of one moves nothing,
    /// even where the *live* list of the same deck is holding copies of the very same printing.
    /// [`crate::collection_alloc::THEORY_HOLDS_NOTHING`] is the refusal one card at a time; here
    /// it is simply a loop that never runs, and the live deck's custody is what proves it.
    #[test]
    fn clearing_a_theory_pile_moves_no_copies() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let plan_main = plan_pile(&conn, deck.id, main);
        add(&conn, deck.id, "bolt-lea", main, 2);
        add_card(
            &conn,
            deck.id,
            "bolt-lea",
            Some(plan_main),
            None,
            THEORY,
            None,
            2,
        )
        .unwrap();
        file_into_group(&conn, deck.id, "bolt-lea", 2);

        assert_eq!(
            clear_category(&conn, deck.id, plan_main, THEORY).unwrap(),
            2
        );

        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-lea"),
            2,
            "the live deck still holds every copy"
        );
        assert_eq!(folder_copies(&conn, removed_group(&conn), "bolt-lea"), 0);
    }

    /// **A pile of cards nobody owned clears with nothing landing on the desk**, which is the
    /// answer issue #209 could not find: a card added from search is an intention to buy, the
    /// group is the record of which cards are actually behind a list, and an empty group means
    /// there is nothing to give back. It must not refuse and must not invent a copy.
    #[test]
    fn clearing_a_pile_the_reader_never_owned_files_nothing() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        assert_eq!(clear_category(&conn, deck.id, main, LIVE).unwrap(), 4);
        assert_eq!(count(&conn, "collection_entries"), 0);
    }

    /// A deck may legitimately list two printings of one card with the group holding both. The
    /// old third arm matched on `oracle_id`, so cutting the LEA line while its own copies were
    /// absent gave back an M10 copy the M10 line still claims — the bug the fallback becomes
    /// once [`release_unclaimed_copies`] cures the stranding it was written for.
    #[test]
    fn a_release_never_reaches_a_sibling_printing() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 1);
        add(&conn, deck.id, "bolt-m10", main, 1);
        file_into_group(&conn, deck.id, "bolt-m10", 1);

        let released = release_group_copies(&conn, deck.id, "bolt-lea", None, 1).unwrap();

        assert_eq!(released.moved, 0);
        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-m10"),
            1
        );
        assert_eq!(folder_copies(&conn, removed_group(&conn), "bolt-m10"), 0);
    }

    /// A whole-list clear empties **every pile of one list**, and the two things it must not reach are
    /// the other list and the columns themselves.
    ///
    /// The theory row is what pins the scope, [`clearing_a_stack_empties_one_pile_of_one_variant`]'s
    /// reason: with `variant` dropped from the `WHERE` the live rows still vanish and nothing else
    /// in the assertion would notice. The `deck_categories` read is the other half — a clear is
    /// not [`crate::deck_meta::delete_category`], and a reader emptying a deck to build it again
    /// keeps the columns they built it in.
    #[test]
    fn clearing_a_deck_empties_the_live_list_and_leaves_the_plan_standing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let plan_main = plan_pile(&conn, deck.id, main);

        add(&conn, deck.id, "bolt-lea", main, 2);
        add(&conn, deck.id, "bolt-m10", main, 3);
        add(&conn, deck.id, "bolt-lea", side, 4);
        add_card(
            &conn,
            deck.id,
            "serra-lea",
            Some(plan_main),
            None,
            THEORY,
            None,
            1,
        )
        .unwrap();

        let piles = |c: &Connection| -> Vec<(i64, String)> {
            c.prepare("SELECT id, name FROM deck_categories WHERE deck_id = ?1 ORDER BY id")
                .unwrap()
                .query_map(params![deck.id], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap()
        };
        let columns = piles(&conn);
        assert!(columns.len() > 1, "the fixture has piles to lose");

        // Three live rows across two piles: 2 + 3 + 4.
        assert_eq!(clear_variant(&conn, deck.id, LIVE).unwrap(), 9);

        let rows: Vec<(i64, String, i64)> = conn
            .prepare(
                "SELECT category_id, variant, quantity FROM deck_cards
                  WHERE deck_id = ?1 ORDER BY category_id, variant",
            )
            .unwrap()
            .query_map(params![deck.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            rows,
            vec![(plan_main, THEORY.to_owned(), 1)],
            "every live pile went and the plan is untouched"
        );
        assert_eq!(
            piles(&conn),
            columns,
            "a clear is not a delete: every column survives it, empty"
        );
    }

    /// And the same press on the other list, which is not the test above read backwards: the live
    /// rows are what prove the scope this time.
    #[test]
    fn clearing_a_deck_empties_the_plan_and_leaves_the_live_list_standing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");

        add(&conn, deck.id, "bolt-lea", main, 2);
        add(&conn, deck.id, "bolt-lea", side, 1);
        for pile in [main, side] {
            add_card(
                &conn,
                deck.id,
                "serra-lea",
                Some(plan_pile(&conn, deck.id, pile)),
                None,
                THEORY,
                None,
                3,
            )
            .unwrap();
        }

        assert_eq!(clear_variant(&conn, deck.id, THEORY).unwrap(), 6);

        let rows: Vec<(i64, String, i64)> = conn
            .prepare(
                "SELECT category_id, variant, quantity FROM deck_cards
                  WHERE deck_id = ?1 ORDER BY category_id, variant",
            )
            .unwrap()
            .query_map(params![deck.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            rows,
            vec![(side, LIVE.to_owned(), 1), (main, LIVE.to_owned(), 2)],
            "the sleeved deck is exactly where it was"
        );
    }

    /// **Copies, never rows** — the number the confirmation quoted and the number `delta` means
    /// in the history. Two printings at 2 and 3 is 5 and not 2, and the two can only be told
    /// apart by a deck holding one printing more than once.
    #[test]
    fn clearing_a_deck_answers_copies_and_not_rows() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 2);
        add(&conn, deck.id, "bolt-m10", main, 3);

        assert_eq!(count(&conn, "deck_cards"), 2, "two rows");
        assert_eq!(
            clear_variant(&conn, deck.id, LIVE).unwrap(),
            5,
            "five cards"
        );
    }

    /// **Emptying a deck gives every copy behind it back**, which is
    /// [`clearing_a_pile_files_its_copies_into_recently_removed`] with the pile boundary taken
    /// away: the group's three copies back two piles, and clearing the list takes all three
    /// where clearing the main deck took two. Left undone they stay filed under a deck that no
    /// longer lists them — invisible, and unavailable to every other deck for ever.
    #[test]
    fn clearing_a_deck_files_every_live_copy_into_recently_removed() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "bolt-lea", main, 2);
        add(&conn, deck.id, "bolt-lea", side, 1);
        file_into_group(&conn, deck.id, "bolt-lea", 3);

        assert_eq!(clear_variant(&conn, deck.id, LIVE).unwrap(), 3);

        assert_eq!(
            folder_copies(&conn, removed_group(&conn), "bolt-lea"),
            3,
            "every copy the deck was holding is on the reader's desk"
        );
        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-lea"),
            0,
            "and the group is holding nothing for a list that is empty"
        );
    }

    /// A plan holds no cards, so emptying one moves nothing — even where the *live* list of the
    /// same deck is holding copies of the very printing being cleared.
    /// [`crate::collection_alloc::THEORY_HOLDS_NOTHING`] is the refusal one card at a time; here
    /// it is a loop that never runs, and the live deck's custody is what proves it.
    #[test]
    fn clearing_a_planned_deck_moves_no_copies() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 2);
        add_card(
            &conn,
            deck.id,
            "bolt-lea",
            Some(plan_pile(&conn, deck.id, main)),
            None,
            THEORY,
            None,
            2,
        )
        .unwrap();
        file_into_group(&conn, deck.id, "bolt-lea", 2);

        assert_eq!(clear_variant(&conn, deck.id, THEORY).unwrap(), 2);

        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-lea"),
            2,
            "the live deck still holds every copy"
        );
        assert_eq!(folder_copies(&conn, removed_group(&conn), "bolt-lea"), 0);
    }

    /// An empty list is not a write, [`clearing_an_empty_stack_writes_nothing_at_all`]'s rule one
    /// scope out — and the deck here is not an empty deck, it is a deck whose *other* list holds
    /// everything. No history, no `updated_at`.
    #[test]
    fn clearing_an_empty_deck_writes_nothing_at_all() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        conn.execute(
            "UPDATE decks SET updated_at = 0 WHERE id = ?1",
            params![deck.id],
        )
        .unwrap();
        let before = crate::deck_audit::list(&conn, deck.id, 50).unwrap().len();

        assert_eq!(clear_variant(&conn, deck.id, THEORY).unwrap(), 0);
        assert_eq!(
            crate::deck_audit::list(&conn, deck.id, 50).unwrap().len(),
            before,
            "a `remove` of zero copies is a history of a change that never happened"
        );
        let touched: i64 = conn
            .query_row(
                "SELECT updated_at FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(touched, 0, "and the deck did not move");
        assert_eq!(count(&conn, "deck_cards"), 1, "nor did the other list");
    }

    /// **One press, one line of history** — the whole argument for this being a command rather
    /// than a loop over [`clear_category`], asserted rather than left to the reader of the
    /// transaction. `scope` is the field that tells `auditText.ts` this row is about a whole list,
    /// and there is no `category` at all, because a clear of the deck names none.
    #[test]
    fn clearing_a_deck_records_one_history_row_for_the_whole_list() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-m10", main, 2);
        add(&conn, deck.id, "bolt-lea", side, 1);

        assert_eq!(clear_variant(&conn, deck.id, LIVE).unwrap(), 7);

        let history = crate::deck_audit::list(&conn, deck.id, 50).unwrap();
        let removes: Vec<(i64, Option<String>, serde_json::Value)> = history
            .iter()
            .filter(|r| r.kind == crate::deck_audit::REMOVE)
            .map(|r| {
                (
                    r.delta,
                    r.card_id.clone(),
                    serde_json::from_str(&r.payload).unwrap(),
                )
            })
            .collect();
        assert_eq!(
            removes,
            vec![(
                -7,
                None,
                json!({ "action": "clear", "scope": "deck", "cards": 7 })
            )],
            "one row for three piles, naming no card and no category — and `scope` is what \
             separates it from a `Clear stack` row"
        );
    }

    /// A stepper pointed at a row that is not in that category any more is a stale editor,
    /// and the refusal names the category **by the name the user gave it** — an id says
    /// nothing to the person reading it.
    #[test]
    fn adjusting_a_row_that_is_not_in_that_category_names_the_category() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        let err = set_card_quantity(
            &conn,
            deck.id,
            "bolt-lea",
            kind_of(&conn, deck.id, "side"),
            LIVE,
            None,
            1,
        )
        .unwrap_err();

        assert!(err.contains("Sideboard"), "{err}");
        assert_eq!(count(&conn, "deck_cards"), 1, "and nothing was written");
    }

    #[test]
    fn moving_a_card_between_categories_folds_into_the_target_row() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let scratch = kind_of(&conn, deck.id, "maybe");
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-lea", side, 1);

        move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            Some(side),
            None,
            LIVE,
            None,
        )
        .unwrap();

        assert_eq!(count(&conn, "deck_cards"), 1, "one row, not two");
        let (category, quantity): (i64, i64) = conn
            .query_row("SELECT category_id, quantity FROM deck_cards", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!((category, quantity), (side, 5), "four into one");

        // An empty target category is a create, and the identity comes from the moved row
        // rather than from a fresh lookup — so the printing is dropped from `cards` first,
        // which is what the next sync does to a card Scryfall stopped publishing. The row
        // being tidied out of a deck is exactly the row most likely to be orphaned, and a
        // move that needed the id to resolve would refuse it.
        conn.execute("DELETE FROM cards", []).unwrap();

        move_card(
            &conn,
            deck.id,
            "bolt-lea",
            side,
            Some(scratch),
            None,
            LIVE,
            None,
        )
        .unwrap();

        assert_eq!(count(&conn, "deck_cards"), 1);
        let (category, quantity, name, set): (i64, i64, String, String) = conn
            .query_row(
                "SELECT category_id, quantity, name, set_code FROM deck_cards",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            (category, quantity, name.as_str(), set.as_str()),
            (scratch, 5, "Lightning Bolt", "lea"),
            "an orphaned row still moves, still counted and still sayable"
        );
    }

    /// **A folded move keeps the label too** (issue #643's rule): a label falls off only when the
    /// reader removes it or the card. The row that was already there keeps its own label —
    /// [`add_card`]'s rule, because that is the label the reader put on it — and a row that was
    /// already there **unlabelled** takes the label of the copies moved onto it. The fold's
    /// `ON CONFLICT` touched only `quantity`, so re-filing a labelled card onto an unlabelled row
    /// of the same printing took the reader's label off it.
    #[test]
    fn a_folded_move_keeps_the_label_unless_the_surviving_row_has_its_own() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let flex = crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        let keep = crate::deck_meta::create_label(&conn, Some(deck.id), "Keep", "slate").unwrap();
        let label_on = |card: &str, category: i64, label: i64| {
            crate::deck_meta::set_card_label(
                &conn,
                deck.id,
                card,
                category,
                LIVE,
                None,
                Some(label),
            )
            .unwrap();
        };
        let side_label = || -> Option<i64> {
            conn.query_row(
                "SELECT label_id FROM deck_cards WHERE category_id = ?1 AND card_id = 'bolt-lea'",
                params![side],
                |r| r.get(0),
            )
            .unwrap()
        };

        // Labelled copies folded onto an unlabelled row.
        add(&conn, deck.id, "bolt-lea", main, 3);
        add(&conn, deck.id, "bolt-lea", side, 1);
        label_on("bolt-lea", main, flex.id);
        move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            Some(side),
            None,
            LIVE,
            None,
        )
        .unwrap();
        assert_eq!(count(&conn, "deck_cards"), 1, "folded, not two rows");
        assert_eq!(
            side_label(),
            Some(flex.id),
            "the unlabelled survivor took it"
        );

        // Both rows labelled, and the one that was already there wins.
        add(&conn, deck.id, "bolt-lea", main, 1);
        label_on("bolt-lea", main, flex.id);
        label_on("bolt-lea", side, keep.id);
        move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            Some(side),
            None,
            LIVE,
            None,
        )
        .unwrap();
        assert_eq!(
            side_label(),
            Some(keep.id),
            "the surviving row's own label stands"
        );
    }

    /// The name arm's whole point: the quick zones' `Auto` names a pile the deck has not got,
    /// and one command makes it and files the card into it. `origin` is **`auto`**, because
    /// `category_for_name` is what made it — a pile nobody asked for, which is exactly what
    /// `grouping.ts`'s `drawsWhenEmpty` reads to keep it off the desk once its last card
    /// leaves. Answering the new id is what lets the caret follow the card there.
    #[test]
    fn a_move_by_name_makes_the_pile_it_names_and_marks_it_auto() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        let to = move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            None,
            Some("Removal"),
            LIVE,
            None,
        )
        .unwrap();

        let (name, origin, kind, active): (String, String, String, i64) = conn
            .query_row(
                "SELECT name, origin, kind, is_active FROM deck_categories WHERE id = ?1",
                params![to],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            (name.as_str(), origin.as_str(), kind.as_str(), active),
            ("Removal", "auto", "main", 1),
            "the pile the rule named, recorded as the app's own"
        );
        let (category, quantity): (i64, i64) = conn
            .query_row(
                "SELECT category_id, quantity FROM deck_cards WHERE variant = ?1",
                params![LIVE],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((category, quantity), (to, 4), "every copy went with it");
    }

    /// A pile the reader already made is **found**, not made again — `category_for_name`'s
    /// rule, reached through this arm. So a refile into their own "Removal" keeps that pile's
    /// `user` origin, and the deck grows no second column by the same name.
    #[test]
    fn a_move_by_name_files_into_the_readers_own_pile_and_leaves_its_origin_alone() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let theirs = crate::deck_meta::create_category(&conn, deck.id, LIVE, "Removal").unwrap();
        add(&conn, deck.id, "bolt-lea", main, 4);

        let to = move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            None,
            Some("Removal"),
            LIVE,
            None,
        )
        .unwrap();

        assert_eq!(to, theirs.id, "found, not made");
        let origin: String = conn
            .query_row(
                "SELECT origin FROM deck_categories WHERE id = ?1",
                params![to],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(origin, "user", "a pile they made stays theirs");
        assert_eq!(
            count(&conn, "deck_categories"),
            6,
            "four seeded zones, `main_of`'s own Main deck, and their one Removal — \
             no second column by that name"
        );
    }

    /// **A card the rule files where it already is writes nothing at all**, and the check that
    /// says so runs after the name has been resolved because there is no other moment it could.
    /// `updated_at` must not move: a refile that changed nothing is not an edit to the deck, and
    /// the transaction is dropped rather than committed precisely so the `touch_deck` above it
    /// is rolled back with it.
    #[test]
    fn a_move_by_name_onto_the_cards_own_pile_touches_nothing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        conn.execute(
            "UPDATE decks SET updated_at = 1 WHERE id = ?1",
            params![deck.id],
        )
        .unwrap();
        let audits = count(&conn, "deck_audit");

        let to = move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            None,
            Some("Main deck"),
            LIVE,
            None,
        )
        .unwrap();

        assert_eq!(to, main, "it names the pile the card is in");
        let touched: i64 = conn
            .query_row(
                "SELECT updated_at FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(touched, 1, "a no-op move does not bump the deck");
        assert_eq!(count(&conn, "deck_audit"), audits, "and writes no history");
    }

    /// Neither half of the target given is the one refusal this arm adds, and it is
    /// [`add_card`]'s `NO_CATEGORY` verbatim — two commands answering the same question answer
    /// it with the same sentence.
    #[test]
    fn a_move_with_no_target_at_all_is_refused() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        assert_eq!(
            move_card(&conn, deck.id, "bolt-lea", main, None, None, LIVE, None).unwrap_err(),
            NO_CATEGORY,
        );
    }

    /// A move re-files a card; it never promotes a plan into the deck. The two variants hold
    /// the same printing in a pile of the same name — each list's own "Main deck" since user
    /// schema v53 — and moving one leaves the other exactly where it was.
    #[test]
    fn a_move_stays_inside_its_own_variant() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let plan_main = plan_pile(&conn, deck.id, main);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add_card(
            &conn,
            deck.id,
            "bolt-lea",
            Some(plan_main),
            None,
            THEORY,
            None,
            2,
        )
        .unwrap();

        move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            Some(side),
            None,
            LIVE,
            None,
        )
        .unwrap();

        let rows: Vec<(String, i64, i64)> = conn
            .prepare("SELECT variant, category_id, quantity FROM deck_cards ORDER BY variant, id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            rows,
            vec![
                (LIVE.to_owned(), side, 4),
                (THEORY.to_owned(), plan_main, 2)
            ],
            "the live copies moved and the theory row did not follow them"
        );
    }

    /// The card rows of one deck, in a fixed order, as every swap assertion reads them.
    fn category_rows(conn: &Connection, deck_id: i64) -> Vec<(String, i64, i64)> {
        conn.prepare(
            "SELECT card_id, category_id, quantity FROM deck_cards
              WHERE deck_id = ?1 ORDER BY category_id, card_id",
        )
        .unwrap()
        .query_map(params![deck_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
    }

    /// A clock a rollback can be seen against. `decks.updated_at` is whole seconds, so a
    /// touch inside the same second as the setup would be invisible — every "wrote nothing"
    /// assertion here pins it to a value no `unixepoch()` will ever produce twice.
    const UNMOVED: i64 = 1000;

    fn stop_the_clock(conn: &Connection, deck_id: i64) {
        conn.execute(
            "UPDATE decks SET updated_at = ?2 WHERE id = ?1",
            params![deck_id, UNMOVED],
        )
        .unwrap();
    }

    fn touched_at(conn: &Connection, deck_id: i64) -> i64 {
        read_deck(conn, deck_id).unwrap().unwrap().updated_at
    }

    /// The pane's "Use this printing": the copies move to the other printing's row, and the row
    /// is denormalized from the printing swapped **to**.
    #[test]
    fn a_swap_moves_the_quantity_to_the_new_printing_row() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let scratch = kind_of(&conn, deck.id, "maybe");
        add(&conn, deck.id, "bolt-lea", main, 3);
        // The group holds the **Alpha** copies and the deck is about to run the M10 printing.
        // Until 2026-09-07 that was a swap which changed nothing about what the deck owned —
        // "a Bolt is a Bolt". At the exact grain the LEA copies fill no M10 line, so the deck
        // reads short and `release_unclaimed_copies` puts them back on the reader's desk.
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        file_into_group(&conn, deck.id, "bolt-lea", 3);
        stop_the_clock(&conn, deck.id);

        let swapped =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();

        assert_eq!((swapped.folded, swapped.quantity), (false, 3));
        // The other half of what every refusal below pins: a swap *is* an edit, so the deck
        // rises in a gallery that sorts by this column. Without this the whole file could
        // pass with `touch_deck` deleted.
        assert!(
            touched_at(&conn, deck.id) > UNMOVED,
            "a swap moves `updated_at`: the gallery resorts for it"
        );
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("bolt-m10".to_owned(), main, 3)],
            "one row: the old one is deleted, never left at zero"
        );
        let (set, cn, lang, name): (String, String, String, String) = conn
            .query_row(
                "SELECT set_code, collector_number, lang, name FROM deck_cards",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            (set.as_str(), cn.as_str(), lang.as_str(), name.as_str()),
            ("m10", "146", "en", "Lightning Bolt"),
            "the printing and the name come from the `cards` row swapped TO"
        );
        assert_eq!(
            owned_of(&conn, deck.id, "bolt-m10", main),
            0,
            "the Alpha copies answer no M10 line — the deck lists a printing it does not hold"
        );
        assert_eq!(
            folder_copies(&conn, removed_group(&conn), "bolt-lea"),
            3,
            "and they are on the reader's desk rather than stranded in this deck's own group"
        );

        // Any category, an inactive one included — choosing a printing is exactly what a
        // scratchpad is for, and it still counts nothing.
        add(&conn, deck.id, "serra-lea", scratch, 1);
        swap_printing(
            &conn,
            deck.id,
            "serra-lea",
            "serra-8ed",
            scratch,
            LIVE,
            None,
        )
        .unwrap();
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![
                ("serra-8ed".to_owned(), scratch, 1),
                ("bolt-m10".to_owned(), main, 3),
            ],
        );
        assert_eq!(
            owned_of(&conn, deck.id, "serra-8ed", scratch),
            0,
            "a swap in an inactive category is served nothing, before or after"
        );
    }

    /// Two printings of one card in one category is one row, because the grain says so — the
    /// same fold [`add_card`] and [`move_card`] do, reported so the UI can say "folded".
    #[test]
    fn a_swap_onto_an_existing_row_folds_quantities_on_the_grain() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "bolt-lea", main, 3);
        add(&conn, deck.id, "bolt-m10", main, 2);
        // The same printing in another category: `category_id` is in the grain, so this row
        // is not in the swap's way and must not collect the copies.
        add(&conn, deck.id, "bolt-m10", side, 1);

        let swapped =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();

        assert_eq!(
            (swapped.folded, swapped.quantity),
            (true, 5),
            "three into two, and the answer says it folded"
        );
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![
                ("bolt-m10".to_owned(), side, 1),
                ("bolt-m10".to_owned(), main, 5),
            ],
        );
    }

    /// **The live defect the exact grain would otherwise open.** *Use this printing* rewrites the
    /// row's identity and touches no collection table, so without the sweep the LEA copies would
    /// sit in this deck's own group claimed by nothing — and `deck_pull::CANDIDATE_SQL` excludes
    /// every deck group, so no press anywhere could reach them.
    #[test]
    fn use_this_printing_sends_the_old_printings_copies_back() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        file_into_group(&conn, deck.id, "bolt-lea", 4);

        swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();

        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-lea"),
            0
        );
        assert_eq!(folder_copies(&conn, removed_group(&conn), "bolt-lea"), 4);
        assert_eq!(
            owned_of(&conn, deck.id, "bolt-m10", main),
            0,
            "the deck now lists a printing it does not hold, and says so"
        );
    }

    /// Swapping onto a printing the deck already lists merges the two rows
    /// ([`SwapResult::folded`]). The M10 copies are still claimed by the merged line; only the
    /// LEA ones are surplus — which is why the sweep reads the finished list rather than
    /// releasing a quantity worked out from the swap.
    #[test]
    fn a_folded_swap_evicts_only_the_printing_that_left() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-m10", main, 2);
        file_into_group(&conn, deck.id, "bolt-lea", 4);
        file_into_group(&conn, deck.id, "bolt-m10", 2);

        let result =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();
        assert!(
            result.folded,
            "the fixture is the folded case or this proves nothing"
        );

        let group = group_of(&conn, deck.id);
        assert_eq!(folder_copies(&conn, group, "bolt-m10"), 2);
        assert_eq!(folder_copies(&conn, group, "bolt-lea"), 0);
        assert_eq!(folder_copies(&conn, removed_group(&conn), "bolt-lea"), 4);
    }

    /// **Issue #643: a swap changes which printing the row plays and nothing else about it.**
    /// It was an insert of a fresh row followed by a delete of the old one, and the insert named
    /// no `label_id` — so choosing another art took the reader's label off the card. The row is
    /// rewritten in place now, so the label, the row's age and its id all survive, and so will
    /// any column added after this one. `needs_review` is the one deliberate exception: the swap
    /// is the cure for a printing that left the card database, so the sentence goes.
    #[test]
    fn a_swap_keeps_the_rows_label_and_everything_else_about_it() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let label = crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        add(&conn, deck.id, "bolt-lea", main, 3);
        crate::deck_meta::set_card_label(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            LIVE,
            None,
            Some(label.id),
        )
        .unwrap();
        conn.execute(
            "UPDATE deck_cards SET created_at = 42, needs_review = 'gone from Scryfall'
              WHERE card_id = 'bolt-lea'",
            [],
        )
        .unwrap();
        let before: i64 = conn
            .query_row("SELECT id FROM deck_cards", [], |r| r.get(0))
            .unwrap();

        swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();

        let (id, card, labelled, created, review): (i64, String, Option<i64>, i64, Option<String>) =
            conn.query_row(
                "SELECT id, card_id, label_id, created_at, needs_review FROM deck_cards",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!(card, "bolt-m10");
        assert_eq!(
            labelled,
            Some(label.id),
            "the label came with the new printing"
        );
        assert_eq!(
            created, 42,
            "the row is as old as it was — it is the same row"
        );
        assert_eq!(
            id, before,
            "rewritten in place, never deleted and re-inserted"
        );
        assert_eq!(
            review, None,
            "the swap is the cure, so the review sentence goes"
        );
    }

    /// The fold keeps a label too. A row that was already there and already labelled keeps its
    /// own — [`add_card`]'s rule, because that is the label the reader put on it — but a row that
    /// was already there **unlabelled** takes the label of the copies swapped onto it, since a
    /// label falls off only when the reader removes it or the card (issue #643).
    #[test]
    fn a_folded_swap_keeps_the_label_unless_the_surviving_row_has_its_own() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let flex = crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        let keep = crate::deck_meta::create_label(&conn, Some(deck.id), "Keep", "slate").unwrap();
        let label_of = |category: i64| -> Option<i64> {
            conn.query_row(
                "SELECT label_id FROM deck_cards WHERE category_id = ?1 AND card_id = 'bolt-m10'",
                params![category],
                |r| r.get(0),
            )
            .unwrap()
        };

        // Main deck: labelled copies folded onto an unlabelled row.
        add(&conn, deck.id, "bolt-lea", main, 3);
        add(&conn, deck.id, "bolt-m10", main, 1);
        crate::deck_meta::set_card_label(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            LIVE,
            None,
            Some(flex.id),
        )
        .unwrap();
        let folded =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();
        assert_eq!((folded.folded, folded.quantity), (true, 4));
        assert_eq!(
            label_of(main),
            Some(flex.id),
            "the unlabelled survivor took it"
        );

        // Sideboard: both rows labelled, and the one that was already there wins.
        add(&conn, deck.id, "bolt-lea", side, 1);
        add(&conn, deck.id, "bolt-m10", side, 1);
        for (card, label) in [("bolt-lea", flex.id), ("bolt-m10", keep.id)] {
            crate::deck_meta::set_card_label(&conn, deck.id, card, side, LIVE, None, Some(label))
                .unwrap();
        }
        swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", side, LIVE, None).unwrap();
        assert_eq!(
            label_of(side),
            Some(keep.id),
            "the surviving row's own label stands"
        );
    }

    /// Swapping a printing to itself is not an edit: the pane hides the action on the row the
    /// deck already uses, so reaching here is a double-click or a stale list.
    #[test]
    fn a_swap_refuses_the_same_printing_and_writes_nothing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        stop_the_clock(&conn, deck.id);

        let err =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-lea", main, LIVE, None).unwrap_err();

        assert!(err.contains("already"), "{err}");
        assert_eq!(
            touched_at(&conn, deck.id),
            UNMOVED,
            "a no-op is not an edit — the gallery does not resort for it"
        );
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("bolt-lea".to_owned(), main, 3)]
        );
    }

    /// The [`card_gone`] asymmetry: a swap adjusts a row, and a row that is not in that
    /// category is a stale editor rather than an invitation to create one.
    #[test]
    fn a_swap_of_a_missing_row_says_which_category_it_looked_in() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        stop_the_clock(&conn, deck.id);

        let err = swap_printing(
            &conn,
            deck.id,
            "bolt-lea",
            "bolt-m10",
            kind_of(&conn, deck.id, "side"),
            LIVE,
            None,
        )
        .unwrap_err();

        assert!(err.contains("Sideboard"), "the refusal names it: {err}");
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("bolt-lea".to_owned(), main, 3)],
            "the main-deck row is not what was asked about and is not touched"
        );
        assert_eq!(
            touched_at(&conn, deck.id),
            UNMOVED,
            "and the GONE gate's touch rolled back with the rest"
        );
    }

    /// The printing was clicked out of a *live* printings list, so its absence from `cards`
    /// means one thing: a sync swapped the table out from under the open pane.
    #[test]
    fn a_swap_to_a_printing_the_card_database_lost_blames_the_sync() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        conn.execute("DELETE FROM cards WHERE id = 'bolt-m10'", [])
            .unwrap();
        stop_the_clock(&conn, deck.id);

        let err =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap_err();

        assert!(err.contains("sync"), "{err}");
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("bolt-lea".to_owned(), main, 3)],
            "the copies stay where they are rather than moving to an id that resolves to \
             nothing"
        );
        assert_eq!(touched_at(&conn, deck.id), UNMOVED);
    }

    /// A swap changes **which printing of a card** a deck plays. Nothing about the statements
    /// it runs would stop it changing *which card* — the quantity is carried across whatever
    /// it is pointed at — so a caller that paired the wrong two ids would turn three Bolts
    /// into three Serra Angels at the same count, silently and with no way back.
    #[test]
    fn a_swap_to_a_different_card_is_refused_and_writes_nothing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        stop_the_clock(&conn, deck.id);

        let err =
            swap_printing(&conn, deck.id, "bolt-lea", "serra-lea", main, LIVE, None).unwrap_err();

        assert!(
            err.contains("Lightning Bolt") && err.contains("Serra Angel"),
            "the refusal names both cards, because which two were paired is the whole \
             question: {err}"
        );
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("bolt-lea".to_owned(), main, 3)],
            "the copies stay on the card the reader put in the deck"
        );
        assert_eq!(touched_at(&conn, deck.id), UNMOVED);
    }

    /// The one row the guard must not fence in: a deck card whose printing has left `cards`.
    ///
    /// Its oracle id is unknowable — that is what an orphan *is* — so there is nothing to
    /// compare, and refusing on "cannot tell" would trap the copies on a dead printing that
    /// the reader is trying to escape. The target here is deliberately a **different** card:
    /// with a same-card target the test would pass just as well against a guard that never
    /// skipped, and would prove nothing.
    #[test]
    fn a_swap_off_an_orphaned_printing_is_allowed() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        conn.execute("DELETE FROM cards WHERE id = 'bolt-lea'", [])
            .unwrap();

        let swapped =
            swap_printing(&conn, deck.id, "bolt-lea", "serra-8ed", main, LIVE, None).unwrap();

        assert_eq!((swapped.folded, swapped.quantity), (false, 3));
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("serra-8ed".to_owned(), main, 3)],
            "the copies left the dead printing for the one the reader chose"
        );
    }

    #[test]
    fn a_swap_on_a_deleted_deck_answers_gone() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        delete_deck(&conn, deck.id).unwrap();

        let err =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap_err();

        assert_eq!(err, GONE, "the same sentence every other card write gives");
    }

    /// The rewrite of the row and the history are one write. Failure injected at the last of
    /// them — the state in between is a deck listing a printing its history never swapped to,
    /// and it is not a state anyone can read.
    ///
    /// **The trigger fires on `deck_audit`**, which is the last table the swap writes now that
    /// the allocator is gone; it used to fire on `deck_allocations` for exactly the same
    /// reason. What is being tested is the transaction, not which table aborts it.
    #[test]
    fn a_swap_is_one_transaction() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        stop_the_clock(&conn, deck.id);

        conn.execute_batch(
            "CREATE TRIGGER boom BEFORE INSERT ON deck_audit
             WHEN new.kind = 'swap'
             BEGIN SELECT RAISE(ABORT, 'boom'); END;",
        )
        .unwrap();

        let err =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap_err();

        assert!(err.contains("boom"), "{err}");
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("bolt-lea".to_owned(), main, 3)],
            "the row the copies came from is still there, and the row they went to is not"
        );
        assert_eq!(touched_at(&conn, deck.id), UNMOVED, "the touch rolled back");

        // Nothing was stranded: with the failure gone the same swap goes through.
        conn.execute_batch("DROP TRIGGER boom;").unwrap();
        let swapped =
            swap_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();
        assert_eq!((swapped.folded, swapped.quantity), (false, 3));
    }

    /// `Split to new printing` (issue #934): part of the row moves onto the printing pressed and
    /// the rest stays, as one edit, with the label carried onto the new row.
    #[test]
    fn a_split_leaves_the_rest_of_the_row_and_files_the_copies_on_the_new_printing() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let label = crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        add(&conn, deck.id, "bolt-lea", main, 4);
        crate::deck_meta::set_card_label(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            LIVE,
            None,
            Some(label.id),
        )
        .unwrap();
        stop_the_clock(&conn, deck.id);

        let split =
            split_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None, 3).unwrap();

        assert_eq!((split.folded, split.quantity), (false, 3));
        assert!(touched_at(&conn, deck.id) > UNMOVED, "a split is an edit");
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![
                ("bolt-lea".to_owned(), main, 1),
                ("bolt-m10".to_owned(), main, 3),
            ],
        );
        let (set, labelled): (String, Option<i64>) = conn
            .query_row(
                "SELECT set_code, label_id FROM deck_cards WHERE card_id = 'bolt-m10'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(
            set, "m10",
            "the new row is denormalized from the printing split TO"
        );
        assert_eq!(
            labelled,
            Some(label.id),
            "the split copies keep the row's label"
        );
    }

    /// A split onto a printing the pile already holds folds into it, on the grain — the same
    /// printing in another pile is not in the way.
    #[test]
    fn a_split_onto_an_existing_row_folds_and_says_so() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "bolt-lea", main, 3);
        add(&conn, deck.id, "bolt-m10", main, 2);
        add(&conn, deck.id, "bolt-m10", side, 1);

        let split =
            split_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None, 2).unwrap();

        assert_eq!((split.folded, split.quantity), (true, 4));
        assert_eq!(
            category_rows(&conn, deck.id),
            vec![
                ("bolt-m10".to_owned(), side, 1),
                ("bolt-lea".to_owned(), main, 1),
                ("bolt-m10".to_owned(), main, 4),
            ],
        );
    }

    /// The refusals a quantity owes, on top of the swap's: none, and every copy — a split has to
    /// leave a row behind, and moving all of them is the swap. Neither writes anything.
    #[test]
    fn a_split_refuses_none_all_and_the_same_printing_and_writes_nothing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 3);
        stop_the_clock(&conn, deck.id);

        let none = split_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None, 0)
            .unwrap_err();
        assert_eq!(none, SPLIT_NONE);
        let all = split_printing(&conn, deck.id, "bolt-lea", "bolt-m10", main, LIVE, None, 3)
            .unwrap_err();
        assert!(
            all.contains("holds 3") && all.contains("change the printing"),
            "{all}"
        );
        let same = split_printing(&conn, deck.id, "bolt-lea", "bolt-lea", main, LIVE, None, 1)
            .unwrap_err();
        assert_eq!(same, SAME_PRINTING);
        let other = split_printing(&conn, deck.id, "bolt-lea", "serra-lea", main, LIVE, None, 1)
            .unwrap_err();
        assert!(other.contains("Serra Angel"), "{other}");

        assert_eq!(
            category_rows(&conn, deck.id),
            vec![("bolt-lea".to_owned(), main, 3)]
        );
        assert_eq!(
            touched_at(&conn, deck.id),
            UNMOVED,
            "a refusal is not an edit"
        );
    }

    /// A copy is a copy of the whole deck: its cards in **both** variants, its categories —
    /// **both lists' piles, each keeping its list** (user schema v53) — and its labels as **new
    /// rows**, and none of its state.
    ///
    /// The remap is the part that fails invisibly. `deck_cards.category_id` is an id, so a
    /// copy that carried the source's would file the copy's cards under the *original's*
    /// piles — and deleting the original would then take the copy's cards with it through
    /// `ON DELETE CASCADE`. Deleting the source at the end is what proves it did not. The plan's
    /// "Main deck" shares its name with the live one, so a copy that lost `variant` would either
    /// fail the grain or file the theory row under a live pile; the variant join below is what
    /// says it did neither.
    #[test]
    fn duplicate_copies_categories_labels_and_both_variants_but_not_the_cards_it_holds() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let scratch = kind_of(&conn, deck.id, "maybe");
        let label = crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-jp", scratch, 1);
        add_card(
            &conn,
            deck.id,
            "bolt-m10",
            Some(plan_pile(&conn, deck.id, main)),
            None,
            THEORY,
            None,
            2,
        )
        .unwrap();
        crate::deck_meta::set_card_label(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            LIVE,
            None,
            Some(label.id),
        )
        .unwrap();
        file_into_group(&conn, deck.id, "bolt-lea", 4);

        let copy = duplicate_deck(&conn, deck.id).unwrap();

        assert_ne!(copy.id, deck.id);
        assert_eq!(copy.name, "Burn (copy)");
        assert_eq!(copy.format_key, "modern");
        assert_eq!(
            copy.card_count, 4,
            "live main-deck copies only — the Maybeboard is inactive and the theory row is \
             not the deck"
        );

        // Its categories and labels are its own rows, with its own ids, and every one of them
        // came across — each in the list it belonged to.
        let categories: Vec<(String, String, String, bool)> = conn
            .prepare(
                "SELECT variant, name, kind, is_active FROM deck_categories WHERE deck_id = ?1
                  ORDER BY variant, sort_order, id",
            )
            .unwrap()
            .query_map(params![copy.id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        let pile = |variant: &str, name: &str, kind: &str, active: bool| {
            (variant.to_owned(), name.to_owned(), kind.to_owned(), active)
        };
        assert_eq!(
            categories,
            vec![
                pile(LIVE, "Commander", "commander", true),
                pile(LIVE, "Sideboard", "side", true),
                pile(LIVE, "Companion", "companion", true),
                pile(LIVE, "Maybeboard", "maybe", false),
                pile(LIVE, "Main deck", "main", true),
                pile(THEORY, "Main deck", "main", true),
            ],
            "every category, in the order it was in, active flags and lists and all"
        );
        let shared: i64 = conn
            .query_row(
                "SELECT count(*) FROM deck_categories a JOIN deck_categories b ON a.id = b.id
                  WHERE a.deck_id = ?1 AND b.deck_id = ?2",
                params![deck.id, copy.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(shared, 0, "not one category row is shared between the two");

        let cards: Vec<(String, String, String, Option<String>, i64)> = conn
            .prepare(
                "SELECT dc.card_id, dc.variant, cat.name, t.name, dc.quantity
                   FROM deck_cards dc
                   JOIN deck_categories cat ON cat.id = dc.category_id
                   LEFT JOIN deck_labels t ON t.id = dc.label_id
                  WHERE dc.deck_id = ?1 ORDER BY dc.variant, dc.card_id",
            )
            .unwrap()
            .query_map(params![copy.id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            cards,
            vec![
                (
                    "bolt-jp".to_owned(),
                    LIVE.to_owned(),
                    "Maybeboard".to_owned(),
                    None,
                    1
                ),
                (
                    "bolt-lea".to_owned(),
                    LIVE.to_owned(),
                    "Main deck".to_owned(),
                    Some("Flex".to_owned()),
                    4
                ),
                (
                    "bolt-m10".to_owned(),
                    THEORY.to_owned(),
                    "Main deck".to_owned(),
                    None,
                    2
                ),
            ],
            "both variants, filed under the copy's own categories, label remapped"
        );
        let crossed: i64 = conn
            .query_row(
                "SELECT count(*) FROM deck_cards dc JOIN deck_categories cat
                    ON cat.id = dc.category_id
                  WHERE dc.deck_id = ?1 AND cat.variant <> dc.variant",
                params![copy.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            crossed, 0,
            "and every row sits in a pile of its own list — the theory Bolts in the copy's \
             plan pile, not in its live pile of the same name"
        );

        assert_eq!(
            count(&conn, "collection_entries"),
            1,
            "a copy holds nothing — the original's copies are the original's, and duplicating \
             a row of them would invent cards the reader does not own"
        );
        assert!(
            owned_by_printing(&conn, copy.id).unwrap().is_empty(),
            "so the copy is a draft, which is what `is_built` used to say"
        );

        // The remap, proven the only way it can be: deleting the source fires the CASCADE on
        // every category and label it owns, and the copy is untouched by it.
        delete_deck(&conn, deck.id).unwrap();
        assert_eq!(
            count(&conn, "deck_cards"),
            3,
            "the copy's three rows survive the original's deletion"
        );
    }

    /// A copy's piles are the source's piles, `origin` included — the duplicate must have the
    /// same *shape* as the deck it was made from.
    ///
    /// This is the fourth write site of a column with only four, and the one that would have
    /// been missed: the INSERT is a re-write of a row that already exists, so leaning on the
    /// column's `DEFAULT 'user'` looks harmless and quietly hands the copy a set of auto piles
    /// that now draw empty. Nothing else in the deck would differ, which is what makes it worth
    /// its own test rather than a line in the one above.
    #[test]
    fn duplicate_carries_each_categorys_origin_rather_than_defaulting_it() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        // `main_of` is `category_for_name`, so this pile is app-made; the other is the reader's.
        let auto = main_of(&conn, deck.id);
        let mine = crate::deck_meta::create_category(&conn, deck.id, LIVE, "Flex slots").unwrap();
        assert_eq!(origin_of(&conn, auto), "auto", "the premise, not the claim");
        assert_eq!(origin_of(&conn, mine.id), "user");

        let copy = duplicate_deck(&conn, deck.id).unwrap();

        let origins: Vec<(String, String)> = conn
            .prepare(
                "SELECT name, origin FROM deck_categories WHERE deck_id = ?1
                  ORDER BY sort_order, id",
            )
            .unwrap()
            .query_map(params![copy.id], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            origins,
            vec![
                ("Commander".to_owned(), "user".to_owned()),
                ("Sideboard".to_owned(), "user".to_owned()),
                ("Companion".to_owned(), "user".to_owned()),
                ("Maybeboard".to_owned(), "user".to_owned()),
                ("Main deck".to_owned(), "auto".to_owned()),
                ("Flex slots".to_owned(), "user".to_owned()),
            ],
            "each pile's provenance travels with it"
        );
    }

    /// One category's stored `origin`. The tests above read the column rather than a
    /// [`crate::deck_meta::DeckCategoryRow`], because the column is the fact.
    fn origin_of(conn: &Connection, id: i64) -> String {
        conn.query_row(
            "SELECT origin FROM deck_categories WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .unwrap()
    }

    #[test]
    fn list_decks_counts_the_active_piles_in_the_deck_and_reads_the_cover_artist() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bolt Tribal", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 2);
        add(
            &conn,
            deck.id,
            "bolt-jp",
            kind_of(&conn, deck.id, "commander"),
            1,
        );
        add(
            &conn,
            deck.id,
            "bolt-lea",
            kind_of(&conn, deck.id, "companion"),
            1,
        );
        add(
            &conn,
            deck.id,
            "bolt-lea",
            kind_of(&conn, deck.id, "side"),
            3,
        );
        add(
            &conn,
            deck.id,
            "bolt-jp",
            kind_of(&conn, deck.id, "maybe"),
            7,
        );
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                cover_card_id: Some("bolt-lea".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();

        let old = create_deck(&conn, &input("Old Standard", "standard")).unwrap();
        update_deck(
            &conn,
            old.id,
            &DeckPatch {
                archived: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let decks = list_decks(&conn).unwrap();

        assert_eq!(
            decks.len(),
            2,
            "an archived deck is listed — the UI separates them"
        );
        assert_eq!(decks[0].id, deck.id, "archived decks sort last");
        assert!(decks[1].archived);
        // The gallery's number and the validation panel's are one definition — the engine's
        // `SIZE_KINDS`, which is `main`, `commander` **and `maybe`**. A companion is the
        // reason this is pinned: EDH calls one "effectively a 101st card", so counting it here
        // would put 101 on the tile of a deck the panel had just called exactly 100.
        //
        // The Maybeboard is out of the number below because it is seeded **inactive**, not
        // because of its kind — the switch decides whether a pile counts at all, and an
        // *active* Maybeboard counts like any other pile. This comment used to say "`main` +
        // `commander` and nothing else", which passes for the wrong reason.
        assert_eq!(
            decks[0].card_count, 3,
            "2 main + 1 commander; the companion, sideboard and Maybeboard are not the deck"
        );
        assert_eq!(decks[0].format_name.as_deref(), Some("Commander"));
        assert_eq!(decks[0].cover_artist.as_deref(), Some("Christopher Rush"));
        assert_eq!(decks[1].card_count, 0);
    }

    /// The gallery's caption is about the deck the user has, and two things are not it: a
    /// **theory** row, which is a plan, and a row in a category that has been switched
    /// **off**, which counts toward nothing at all. Neither is a kind check — a main-deck
    /// category the user deactivated stops counting exactly like the Maybeboard does.
    #[test]
    fn the_gallery_count_reads_only_live_rows_in_active_categories() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add_card(
            &conn,
            deck.id,
            "bolt-m10",
            Some(plan_pile(&conn, deck.id, main)),
            None,
            THEORY,
            None,
            40,
        )
        .unwrap();

        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().card_count,
            4,
            "the theory list is a plan, and this is the Actual list's count"
        );

        crate::deck_meta::set_category_active(&conn, main, false).unwrap();
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().card_count,
            0,
            "and a `main` category switched off counts toward nothing, kind or no kind"
        );

        crate::deck_meta::set_category_active(&conn, main, true).unwrap();
        assert_eq!(read_deck(&conn, deck.id).unwrap().unwrap().card_count, 4);
    }

    /// **The plan is sized the way the deck is** (issue #1673): [`DeckRow::theory_card_count`]
    /// is [`DeckRow::card_count`] with the variant turned over and nothing else — a live row,
    /// a switched-off pile, a sideboard and a companion count toward neither number in the
    /// other's list, and an active Maybeboard counts in its own. A tile turned to its theory list prints
    /// this, so it has to mean what the Actual count would mean once the plan is built.
    #[test]
    fn the_theory_count_reads_only_theory_rows_in_active_categories() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let plan_main = plan_pile(&conn, deck.id, main);
        let theory = |card: &str, pile: i64, quantity: i64| {
            add_card(
                &conn,
                deck.id,
                card,
                Some(pile),
                None,
                THEORY,
                None,
                quantity,
            )
            .unwrap();
        };
        let count = || {
            let row = read_deck(&conn, deck.id).unwrap().unwrap();
            (row.card_count, row.theory_card_count)
        };

        assert_eq!(count(), (0, 0), "a deck with no plan sizes it at nothing");

        add(&conn, deck.id, "bolt-lea", main, 4);
        theory("bolt-m10", plan_main, 40);
        assert_eq!(
            count(),
            (4, 40),
            "each list counts its own rows and none of the other's"
        );

        // Played beside the plan rather than in it — `SIZE_KINDS`' two exclusions, in the plan.
        let plan_side = plan_pile(&conn, deck.id, kind_of(&conn, deck.id, "side"));
        let plan_companion = plan_pile(&conn, deck.id, kind_of(&conn, deck.id, "companion"));
        theory("serra-8ed", plan_side, 15);
        theory("serra-lea", plan_companion, 1);
        assert_eq!(
            count(),
            (4, 40),
            "a sideboard and a companion size no plan either"
        );

        // An active Maybeboard is part of the plan, as it is part of the deck.
        let plan_maybe = plan_pile(&conn, deck.id, kind_of(&conn, deck.id, "maybe"));
        theory("bolt-jp", plan_maybe, 2);
        assert_eq!(count(), (4, 40), "the plan's Maybeboard is seeded off");
        crate::deck_meta::set_category_active(&conn, plan_maybe, true).unwrap();
        assert_eq!(count(), (4, 42), "switched on, it sizes the plan");

        crate::deck_meta::set_category_active(&conn, plan_main, false).unwrap();
        assert_eq!(
            count(),
            (4, 2),
            "and a plan's `main` pile switched off counts toward nothing, kind or no kind"
        );

        assert_eq!(
            list_decks(&conn)
                .unwrap()
                .iter()
                .find(|d| d.id == deck.id)
                .map(|d| d.theory_card_count),
            Some(2),
            "the gallery's read carries the column too — it is the one the tiles are drawn from"
        );
    }

    /// **The switch decides whether a pile counts at all; the kind decides only whether it is
    /// played *beside* the deck or *in* it, and only `side` and `companion` are beside it.**
    ///
    /// So an active Maybeboard is part of the deck's size and an inactive one is not — the
    /// same sentence as every other category, which is the point. The alternative was measured
    /// and rejected: with `maybe` left out of the size list, an active Maybeboard was inside
    /// the format's card pool and inside the binder's reservations but outside the size, so a
    /// second Sol Ring in one raised a singleton error under a figure that still read 100.
    ///
    /// Paired with `SIZE_KINDS` in `engine.ts`, which is these three words and must stay them:
    /// [`DeckRow::card_count`] and the validation panel answer one question, and two answers to
    /// it is the bug this whole definition exists to prevent.
    #[test]
    fn an_active_maybeboard_is_part_of_the_deck_and_an_inactive_one_is_not() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let scratch = kind_of(&conn, deck.id, "maybe");
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-jp", scratch, 3);

        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().card_count,
            4,
            "the Maybeboard is seeded off, so it counts toward nothing — including the size"
        );

        crate::deck_meta::set_category_active(&conn, scratch, true).unwrap();

        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().card_count,
            7,
            "switched on, it is a pile played *in* the deck like any other, so it sizes"
        );

        // And the two kinds that really are played beside the deck stay out either way —
        // CR 100.4a for the sideboard, and EDH's "effectively a 101st card" for the companion.
        add(
            &conn,
            deck.id,
            "serra-lea",
            kind_of(&conn, deck.id, "side"),
            15,
        );
        add(
            &conn,
            deck.id,
            "serra-8ed",
            kind_of(&conn, deck.id, "companion"),
            1,
        );
        assert_eq!(read_deck(&conn, deck.id).unwrap().unwrap().card_count, 7);
    }

    // ── The gallery's two second reads ──────────────────────────────────────────────────
    //
    // [`pip_costs`] and [`bracket_reads`], which the deck tile's colour bar and its bracket
    // caption are drawn from. They read two *different* piles on purpose — the bar counts what
    // the tile's card count counts, and the bracket counts every active category — so the tests
    // below assert each against its own definition rather than against the other's.

    /// One deck's colour bar, or `None` if that deck said nothing at all.
    fn bar(conn: &Connection, deck_id: i64) -> Option<Vec<(String, i64)>> {
        pip_costs(conn).unwrap().into_iter().find_map(|d| {
            (d.deck_id == deck_id)
                .then(|| d.costs.into_iter().map(|c| (c.cost, c.copies)).collect())
        })
    }

    /// **A cost is a string and the bar is drawn from copies, so two printings of one card are
    /// one entry with a bigger number.** The fold is the whole reason this read is 90 rows for
    /// a four-deck gallery rather than one row per `deck_cards` row: a deck plays a handful of
    /// distinct costs and forty-odd cards at them.
    #[test]
    fn the_colour_bar_folds_a_cost_and_sums_its_copies() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        // Two printings of one oracle card, in two rows, at one printed cost.
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-jp", main, 3);
        add(&conn, deck.id, "serra-lea", main, 2);

        assert_eq!(
            bar(&conn, deck.id).unwrap(),
            vec![
                ("{3}{W}{W}".to_owned(), 2),
                ("{R}".to_owned(), 7),
                //  ^ the two Bolt printings folded, and their copies summed — not two entries
                //    of 4 and 3, and not one entry of 4.
            ],
            "one entry per printed cost, ordered by the cost string"
        );
    }

    /// **The bar counts the pile the tile's own caption counts, and the three exclusions are
    /// [`DeckRow::card_count`]'s verbatim.** A bar that disagreed with the number printed next
    /// to it is a tile arguing with itself, so this is
    /// `the_gallery_count_reads_only_live_rows_in_active_categories` and
    /// `an_active_maybeboard_is_part_of_the_deck_and_an_inactive_one_is_not` asked one read
    /// over — a theory row, a switched-off category and a `side` pile, each in turn.
    #[test]
    fn the_colour_bar_reads_the_same_pile_the_gallery_count_does() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        // A plan is not a deck: the theory list is counted on no tile and coloured on none.
        add_card(
            &conn,
            deck.id,
            "serra-lea",
            Some(plan_pile(&conn, deck.id, main)),
            None,
            THEORY,
            None,
            40,
        )
        .unwrap();
        // Played *beside* the deck rather than in it — the two kinds `SIZE_KINDS` leaves out.
        add(
            &conn,
            deck.id,
            "serra-8ed",
            kind_of(&conn, deck.id, "side"),
            15,
        );
        add(
            &conn,
            deck.id,
            "serra-lea",
            kind_of(&conn, deck.id, "companion"),
            1,
        );
        assert_eq!(
            bar(&conn, deck.id).unwrap(),
            vec![("{R}".to_owned(), 4)],
            "a theory row, a sideboard and a companion colour nothing"
        );

        // An active Maybeboard *is* part of the deck, and is coloured like any other pile.
        let scratch = kind_of(&conn, deck.id, "maybe");
        add(&conn, deck.id, "serra-lea", scratch, 2);
        assert_eq!(
            bar(&conn, deck.id).unwrap(),
            vec![("{R}".to_owned(), 4)],
            "the Maybeboard is seeded off, so it colours nothing"
        );
        crate::deck_meta::set_category_active(&conn, scratch, true).unwrap();
        assert_eq!(
            bar(&conn, deck.id).unwrap(),
            vec![("{3}{W}{W}".to_owned(), 2), ("{R}".to_owned(), 4)],
            "switched on, it is a pile played in the deck and it colours the bar"
        );

        // And the switch decides whether a pile counts at all, kind or no kind.
        crate::deck_meta::set_category_active(&conn, main, false).unwrap();
        assert_eq!(
            bar(&conn, deck.id).unwrap(),
            vec![("{3}{W}{W}".to_owned(), 2)],
            "a `main` category switched off colours nothing either"
        );
    }

    /// One deck's **theory** bar, or `None` if that deck said nothing at all — [`bar`]'s other
    /// half.
    fn plan_bar(conn: &Connection, deck_id: i64) -> Option<Vec<(String, i64)>> {
        pip_costs(conn).unwrap().into_iter().find_map(|d| {
            (d.deck_id == deck_id).then(|| {
                d.theory_costs
                    .into_iter()
                    .map(|c| (c.cost, c.copies))
                    .collect()
            })
        })
    }

    /// **The plan's bar counts the pile [`DeckRow::theory_card_count`] counts** (issue #1673),
    /// so a tile turned to its theory list, which prints that count, colours its bar from the same cards.
    /// The colour bar test above asked in the other direction; this one asks the plan's half —
    /// a live row, a plan sideboard, a plan companion and a switched-off plan pile, in turn —
    /// and pins that a deck whose only costs are its plan's is **present**, with an empty
    /// Actual half, rather than absent.
    #[test]
    fn the_theory_bar_reads_the_same_pile_the_theory_count_does() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let plan_main = plan_pile(&conn, deck.id, main);
        let theory = |card: &str, pile: i64, quantity: i64| {
            add_card(
                &conn,
                deck.id,
                card,
                Some(pile),
                None,
                THEORY,
                None,
                quantity,
            )
            .unwrap();
        };

        assert_eq!(plan_bar(&conn, deck.id), None, "an empty deck says nothing");

        theory("bolt-m10", plan_main, 4);
        theory("bolt-jp", plan_main, 3);
        assert_eq!(
            bar(&conn, deck.id),
            Some(Vec::new()),
            "a deck with only a plan is present, its Actual half empty"
        );
        assert_eq!(
            plan_bar(&conn, deck.id).unwrap(),
            vec![("{R}".to_owned(), 7)],
            "folded and summed exactly as the Actual half is"
        );

        // Beside the plan rather than in it, and a live row: none of the three colour it.
        theory(
            "serra-8ed",
            plan_pile(&conn, deck.id, kind_of(&conn, deck.id, "side")),
            15,
        );
        theory(
            "serra-lea",
            plan_pile(&conn, deck.id, kind_of(&conn, deck.id, "companion")),
            1,
        );
        add(&conn, deck.id, "serra-lea", main, 2);
        assert_eq!(
            plan_bar(&conn, deck.id).unwrap(),
            vec![("{R}".to_owned(), 7)],
            "a plan sideboard, a plan companion and a live row colour no plan"
        );
        assert_eq!(
            bar(&conn, deck.id).unwrap(),
            vec![("{3}{W}{W}".to_owned(), 2)],
            "and the live row colours the Actual half alone"
        );

        crate::deck_meta::set_category_active(&conn, plan_main, false).unwrap();
        assert_eq!(
            plan_bar(&conn, deck.id).unwrap(),
            Vec::<(String, i64)>::new(),
            "a plan pile switched off colours nothing either"
        );
    }

    /// **A land contributes no pip, and neither does a row whose printing has left the corpus.**
    /// Scryfall publishes `""` for a land's `mana_cost` and this database holds NULL wherever
    /// the cell was never filled, so both spellings are dropped — and a deck that has nothing
    /// but those is absent from the answer entirely rather than present with an empty list. The
    /// reading side treats a deck it cannot find as a deck with no pips, which is what an
    /// all-lands pile has to say.
    #[test]
    fn a_cost_that_is_null_or_empty_draws_no_pip() {
        let conn = seeded();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,mana_cost,cmc,type_line,raw)
               VALUES
                 ('forest-lea','o3','Forest','lea','297','en','normal','common','',0.0,
                  'Basic Land — Forest','{}'),
                 ('nocost','o4','No Cost At All','lea','1','en','normal','common',NULL,0.0,
                  'Artifact','{}');"#,
        )
        .unwrap();
        let lands = create_deck(&conn, &input("All Lands", "modern")).unwrap();
        let main = main_of(&conn, lands.id);
        add(&conn, lands.id, "forest-lea", main, 30);
        add(&conn, lands.id, "nocost", main, 5);

        assert_eq!(
            bar(&conn, lands.id),
            None,
            "a deck with nothing to say is absent, not an empty list"
        );

        // One card with a cost, and the two silent rows stay silent beside it.
        add(&conn, lands.id, "bolt-lea", main, 1);
        assert_eq!(bar(&conn, lands.id).unwrap(), vec![("{R}".to_owned(), 1)]);
    }

    /// A gallery of decks is one read, and the decks in it come back one after another rather
    /// than interleaved — which is what lets [`pip_costs`] fold in a single pass with no map.
    #[test]
    fn every_deck_is_one_entry_in_the_colour_bar_read() {
        let conn = seeded();
        let burn = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let angels = create_deck(&conn, &input("Angels", "modern")).unwrap();
        add(&conn, burn.id, "bolt-lea", main_of(&conn, burn.id), 4);
        add(&conn, angels.id, "serra-lea", main_of(&conn, angels.id), 2);

        let all = pip_costs(&conn).unwrap();
        assert_eq!(
            all.iter().map(|d| d.deck_id).collect::<Vec<_>>(),
            vec![burn.id, angels.id],
            "one entry per deck that has something to say, and no deck twice"
        );
    }

    // ── The command zone's identity ─────────────────────────────────────────────────────
    //
    // [`commander_identities`], which the home page's Deck colors widget files decks from. Its
    // three answers per list — letters, `""`, absent — are the whole contract, so each test
    // below pins one of them against the one beside it.

    /// One deck's `(live, theory)` command-zone identities, or `None` if the deck is absent.
    fn identities(conn: &Connection, deck_id: i64) -> Option<(Option<String>, Option<String>)> {
        commander_identities(conn)
            .unwrap()
            .into_iter()
            .find_map(|d| (d.deck_id == deck_id).then_some((d.identity, d.theory_identity)))
    }

    fn letters(s: &str) -> Option<String> {
        Some(s.to_owned())
    }

    /// **The command zone, and only the command zone**: a mono-red commander files its deck as
    /// red, whatever colours the ninety-nine around it are.
    #[test]
    fn a_commander_files_its_deck_under_its_own_identity() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bolt Tribal", "commander")).unwrap();
        add(&conn, deck.id, "serra-lea", main_of(&conn, deck.id), 1);
        add(
            &conn,
            deck.id,
            "bolt-lea",
            kind_of(&conn, deck.id, "commander"),
            1,
        );

        assert_eq!(
            identities(&conn, deck.id),
            Some((letters("R"), None)),
            "the white card in the main deck is not the command zone's"
        );
    }

    /// **Partners union, in WUBRG order whichever was filed first** — so a red and a white
    /// commander are `"WR"`, the key every Boros deck files under, not `"RW"`.
    #[test]
    fn partners_union_their_identities_in_wubrg_order() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Boros", "commander")).unwrap();
        let zone = kind_of(&conn, deck.id, "commander");
        add(&conn, deck.id, "bolt-lea", zone, 1);
        add(&conn, deck.id, "serra-lea", zone, 1);

        assert_eq!(identities(&conn, deck.id), Some((letters("WR"), None)));
    }

    /// **A colourless commander is `Some("")`, not `None`** — a deck with a command zone, filed
    /// under colourless, where `None` would send TypeScript to the pips. Both spellings of
    /// "no colours" (`''` and NULL) read alike, and either contributes the empty set to a union.
    #[test]
    fn a_colourless_commander_is_an_empty_identity_and_not_an_absent_one() {
        let conn = seeded();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,mana_cost,cmc,type_line,color_identity,raw)
               VALUES
                 ('karn','o5','Karn, Silver Golem','usg','298','en','normal','rare','{5}',5.0,
                  'Legendary Artifact Creature — Construct','','{}'),
                 ('golem','o6','Unknown Golem','usg','299','en','normal','rare','{4}',4.0,
                  'Legendary Artifact Creature — Golem',NULL,'{}');"#,
        )
        .unwrap();
        let karn = create_deck(&conn, &input("Karn", "commander")).unwrap();
        let golem = create_deck(&conn, &input("Golem", "commander")).unwrap();
        add(
            &conn,
            karn.id,
            "karn",
            kind_of(&conn, karn.id, "commander"),
            1,
        );
        add(
            &conn,
            golem.id,
            "golem",
            kind_of(&conn, golem.id, "commander"),
            1,
        );

        assert_eq!(identities(&conn, karn.id), Some((letters(""), None)));
        assert_eq!(
            identities(&conn, golem.id),
            Some((letters(""), None)),
            "a NULL identity is colourless too"
        );

        add(
            &conn,
            karn.id,
            "bolt-lea",
            kind_of(&conn, karn.id, "commander"),
            1,
        );
        assert_eq!(
            identities(&conn, karn.id),
            Some((letters("R"), None)),
            "a colourless partner adds nothing to the union"
        );
    }

    /// **Each list answers for itself**: a plan's commander alone is a present deck with no
    /// live identity, and a live commander beside it fills the other half without touching it.
    #[test]
    fn a_theory_commander_answers_the_theory_half_alone() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Angels", "commander")).unwrap();
        let zone = kind_of(&conn, deck.id, "commander");
        add_card(
            &conn,
            deck.id,
            "serra-lea",
            Some(plan_pile(&conn, deck.id, zone)),
            None,
            THEORY,
            None,
            1,
        )
        .unwrap();

        assert_eq!(
            identities(&conn, deck.id),
            Some((None, letters("W"))),
            "a plan's commander, and no live one"
        );

        add(&conn, deck.id, "bolt-lea", zone, 1);
        assert_eq!(
            identities(&conn, deck.id),
            Some((letters("R"), letters("W")))
        );
    }

    /// **A deck with no command zone is absent**, whether it never had a commander or switched
    /// its Commander pile off — a pile switched off counts toward nothing, here as everywhere.
    #[test]
    fn a_deck_with_no_active_commander_is_absent() {
        let conn = seeded();
        let burn = create_deck(&conn, &input("Burn", "modern")).unwrap();
        add(&conn, burn.id, "bolt-lea", main_of(&conn, burn.id), 4);
        let off = create_deck(&conn, &input("Off", "commander")).unwrap();
        let zone = kind_of(&conn, off.id, "commander");
        add(&conn, off.id, "bolt-lea", zone, 1);
        crate::deck_meta::set_category_active(&conn, zone, false).unwrap();

        assert_eq!(identities(&conn, burn.id), None, "no commander at all");
        assert_eq!(
            identities(&conn, off.id),
            None,
            "a Commander pile switched off"
        );
    }

    /// One entry per deck with a command zone, by deck id — and an unsaved draft deck has none,
    /// as in every gallery read.
    #[test]
    fn every_saved_deck_with_a_commander_is_one_entry_by_id() {
        let conn = seeded();
        let first = create_deck(&conn, &input("First", "commander")).unwrap();
        let second = create_deck(&conn, &input("Second", "commander")).unwrap();
        let draft = create_deck(&conn, &input("Draft", "commander")).unwrap();
        for deck in [&second, &first, &draft] {
            add(
                &conn,
                deck.id,
                "bolt-lea",
                kind_of(&conn, deck.id, "commander"),
                1,
            );
        }
        conn.execute(
            "UPDATE decks SET draft = 1 WHERE id = ?1",
            params![draft.id],
        )
        .unwrap();

        assert_eq!(
            commander_identities(&conn)
                .unwrap()
                .iter()
                .map(|d| d.deck_id)
                .collect::<Vec<_>>(),
            vec![first.id, second.id],
            "by deck id, and the draft deck not at all"
        );
    }

    #[test]
    fn a_card_id_that_does_not_resolve_is_refused() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();

        let err = add_card(
            &conn,
            deck.id,
            "no-such-card",
            Some(main_of(&conn, deck.id)),
            None,
            LIVE,
            None,
            1,
        )
        .unwrap_err();

        assert!(err.contains("no-such-card"), "{err}");
        assert!(err.contains("card database"), "{err}");
        assert_eq!(count(&conn, "deck_cards"), 0);
    }

    /// `format_key` carries no foreign key on purpose — `format_specs` is re-seeded with
    /// `INSERT OR REPLACE` by every migration that corrects a cell — so the check lives
    /// here, in words, at the two moments a key can be chosen.
    #[test]
    fn a_deck_needs_a_name_and_a_format_the_specs_know() {
        let conn = seeded();

        let err = create_deck(&conn, &input("Burn", "kitchen-table")).unwrap_err();
        assert!(err.contains("kitchen-table"), "{err}");
        assert_eq!(count(&conn, "decks"), 0);

        let err = create_deck(&conn, &input("   ", "modern")).unwrap_err();
        assert!(err.contains("name"), "{err}");
        assert_eq!(count(&conn, "decks"), 0);

        // An omitted format is the table's own default, not a refusal.
        let deck = create_deck(
            &conn,
            &DeckInput {
                name: "Burn".to_owned(),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(deck.format_key, DEFAULT_FORMAT);

        let err = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                format_key: Some("kitchen-table".to_owned()),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(err.contains("kitchen-table"), "{err}");

        let renamed = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                name: Some("Burn v2".to_owned()),
                format_key: Some("modern".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(renamed.name, "Burn v2");
        assert_eq!(
            (renamed.format_key.as_str(), renamed.format_name.as_deref()),
            ("modern", Some("Modern"))
        );
    }

    /// A database nobody has made a deck in has no answer, and saying so is the point: the
    /// dialog's fallback is Commander, which is a display decision this function must not make
    /// (and `DEFAULT_FORMAT`, the one SQL would supply, is not it).
    #[test]
    fn a_database_with_no_decks_in_it_remembers_no_format() {
        let conn = seeded();
        assert_eq!(last_deck_format(&conn), None);
    }

    /// The whole feature: the New deck dialog opens on the format the reader last built in, and
    /// the *last* one wins rather than the first.
    #[test]
    fn a_create_remembers_its_format_and_the_next_one_overwrites_it() {
        let conn = seeded();

        create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert_eq!(last_deck_format(&conn).as_deref(), Some("modern"));

        create_deck(&conn, &input("Bolt Tribal", "commander")).unwrap();
        assert_eq!(last_deck_format(&conn).as_deref(), Some("commander"));
    }

    /// The **validated** key is what is remembered, not the input. A blank `formatKey` makes a
    /// `casual` deck (`decks.format_key`'s DDL default, through `valid_format`), so remembering
    /// the empty string would open the next dialog on nothing at all.
    #[test]
    fn a_blank_format_is_remembered_as_the_one_the_deck_actually_got() {
        let conn = seeded();

        let deck = create_deck(
            &conn,
            &DeckInput {
                name: "Burn".to_owned(),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(deck.format_key, DEFAULT_FORMAT);
        assert_eq!(last_deck_format(&conn).as_deref(), Some(DEFAULT_FORMAT));
    }

    /// The write is inside the transaction, and this is what pins it there: a create that is
    /// refused leaves the previous answer standing rather than half-recording an intention. Both
    /// refusals, because one is raised before the transaction opens (`valid_format`) and one
    /// before that (`valid_name`) — and a future reordering must not make either land.
    #[test]
    fn a_refused_create_remembers_nothing() {
        let conn = seeded();
        create_deck(&conn, &input("Burn", "modern")).unwrap();

        create_deck(&conn, &input("Kitchen", "kitchen-table")).unwrap_err();
        create_deck(&conn, &input("   ", "commander")).unwrap_err();

        assert_eq!(
            last_deck_format(&conn).as_deref(),
            Some("modern"),
            "a refused create must leave the last real one's format standing"
        );
        assert_eq!(count(&conn, "decks"), 1);
    }

    /// Three preferences share `app_meta` now, and each has to survive the others being written.
    /// `card.rs`'s `the_grouping_row_and_the_marketplace_row_do_not_collide` makes the same claim
    /// about the two that were there first; this one is here because [`K_LAST_DECK_FORMAT`] is
    /// the odd key out — it is written from this module, as a *side effect* of a create rather
    /// than by a setter of its own, so nothing in `card.rs` or `marketplace.rs` is in a position
    /// to notice it. A write that reached for the wrong key, or one that replaced the table's
    /// contents instead of upserting a row into it, would read as the reader's printing grouping
    /// and marketplace quietly reverting to their defaults the first time they made a deck —
    /// two settings on two other screens, so nothing near the create would say so.
    #[test]
    fn a_create_leaves_the_other_app_meta_rows_standing() {
        let conn = seeded();
        crate::card::store_group_by(&conn, "set").unwrap();
        crate::marketplace::store(&conn, "cardmarket").unwrap();

        create_deck(&conn, &input("Burn", "modern")).unwrap();

        assert_eq!(last_deck_format(&conn).as_deref(), Some("modern"));
        assert_eq!(crate::card::stored_group_by(&conn), "set");
        assert_eq!(crate::marketplace::stored(&conn), "cardmarket");
    }

    /// A new deck is born with the four predefined categories, because a deck that exists but
    /// cannot be filed into anything is a state nothing downstream expects — the v8 migration
    /// only ever seeded these for decks that existed *at* the migration.
    #[test]
    fn a_new_deck_is_born_with_its_predefined_categories() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();

        let rows: Vec<(String, String, bool)> = conn
            .prepare(
                "SELECT kind, name, is_active FROM deck_categories WHERE deck_id = ?1
                  ORDER BY sort_order, id",
            )
            .unwrap()
            .query_map(params![deck.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            rows,
            vec![
                ("commander".to_owned(), "Commander".to_owned(), true),
                ("side".to_owned(), "Sideboard".to_owned(), true),
                ("companion".to_owned(), "Companion".to_owned(), true),
                ("maybe".to_owned(), "Maybeboard".to_owned(), false),
            ],
            "`schema::PREDEFINED_CATEGORIES`, with the Maybeboard alone switched off — and no \
             `main` row, because a deck may own any number of those and predefines none"
        );
    }

    /// One INSERT makes a whole deck, so the deck the user described either exists as they
    /// described it or does not exist at all — the reason [`DeckInput`] is wide rather than the
    /// three fields it was.
    ///
    /// `cover_kind` is the one thing that is **not** settable here, and the assertion says so:
    /// it keeps its DDL default whatever `cover_card_id` holds, because the other word names a
    /// file written against an id this statement is still in the middle of making.
    #[test]
    fn a_create_carrying_every_field_reads_back_with_all_of_them() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let folder = crate::deck_meta::create_folder(&conn, None, "Commander")
            .unwrap()
            .id;

        let deck = create_deck(
            &conn,
            &DeckInput {
                name: "  Burn  ".to_owned(),
                format_key: "modern".to_owned(),
                game_key: "paper".to_owned(),
                description: Some("Fast red".to_owned()),
                cover_card_id: Some("bolt-lea".to_owned()),
                folder_id: Some(folder),
                theory_enabled: Some(true),
                virtual_only: None,
            },
        )
        .unwrap();

        assert_eq!(deck.name, "Burn", "still trimmed by `valid_name`");
        assert_eq!(deck.format_key, "modern");
        assert_eq!(deck.description.as_deref(), Some("Fast red"));
        assert!(
            !deck.notes_open,
            "and the Notes band starts shut — user schema v43's `DEFAULT 0`, never a Rust \
             fallback, and the opposite of `stats_open` one column along"
        );
        assert_eq!(deck.cover_card_id.as_deref(), Some("bolt-lea"));
        assert_eq!(
            deck.cover_artist.as_deref(),
            Some("Christopher Rush"),
            "and the readback joins `cards` for the credit an art crop owes"
        );
        assert_eq!(
            deck.cover_kind, COVER_CARD_ART,
            "a custom picture is written against a deck id, so create cannot ask for one"
        );
        assert_eq!(deck.folder_id, Some(folder));
        assert!(deck.theory_enabled);
        // And the four categories are still seeded in the same transaction — the widened
        // INSERT is one bigger statement inside it, not a second path around it. Four **per
        // list** since user schema v53: a deck born with a plan gets the plan's own four too.
        assert_eq!(count(&conn, "deck_categories"), 8);
        assert_eq!(
            count(
                &conn,
                &format!(
                    "deck_categories WHERE deck_id = {} AND variant = '{THEORY}'",
                    deck.id
                )
            ),
            4
        );
    }

    /// `folder_id: None` at create is **the root of the tree**, and it earns a test of its own
    /// because the same `None` means the opposite thing one struct over:
    /// [`DeckPatch::folder_id`] is written `coalesce(?n, folder_id)`, which reads a bound NULL
    /// as "leave it", so no patch can un-file a deck ([`set_folder`] is that command). An INSERT
    /// has no previous value to leave alone. A reader who has learned the patch rule will assume
    /// it applies here.
    #[test]
    fn a_deck_created_with_no_folder_is_at_the_top_level() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let commander = crate::deck_meta::create_folder(&conn, None, "Commander")
            .unwrap()
            .id;
        let filed = create_deck(
            &conn,
            &DeckInput {
                name: "Sisay".to_owned(),
                format_key: "commander".to_owned(),
                folder_id: Some(commander),
                ..Default::default()
            },
        )
        .unwrap();

        let root = create_deck(&conn, &input("Burn", "modern")).unwrap();

        assert_eq!(
            root.folder_id, None,
            "no folder chosen is the root of the tree, not `leave it`"
        );
        assert_eq!(
            filed.folder_id,
            Some(commander),
            "and a folder that was chosen is kept"
        );
        // A real NULL in the column, not a 0 that a later read would resolve to a folder.
        let stored: Option<i64> = conn
            .query_row(
                "SELECT folder_id FROM decks WHERE id = ?1",
                params![root.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(stored, None);
    }

    /// A folder id naming nothing is refused by the **real foreign key** —
    /// `decks.folder_id REFERENCES deck_folders(id)`, enforced because `decks` and
    /// `deck_folders` are both user tables and neither is dropped by a sync — rather than in
    /// words the way [`set_folder`] refuses one. No sentence is owed here: the folder select is
    /// filled from the live folder list, so an id that resolves to nothing is a caller's bug and
    /// not something a user typed. `foreign_keys` is ON, as `db::open` always sets it.
    #[test]
    fn creating_a_deck_in_a_folder_that_is_not_there_is_refused_by_the_foreign_key() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();

        let err = create_deck(
            &conn,
            &DeckInput {
                name: "Burn".to_owned(),
                format_key: "modern".to_owned(),
                folder_id: Some(404),
                ..Default::default()
            },
        )
        .unwrap_err();

        assert!(err.to_lowercase().contains("foreign key"), "{err}");
        // And the whole deck went with the refusal: the categories and the history line are
        // written inside the same transaction, so there is no half-made deck to find.
        assert_eq!(count(&conn, "decks"), 0);
        assert_eq!(count(&conn, "deck_categories"), 0);
        assert_eq!(count(&conn, "deck_audit"), 0);
    }

    /// Theory at create **sets the column and seeds no cards**, which is not what
    /// [`DeckPatch::theory_enabled`] does: flipping that switch on an existing deck copies its
    /// live list into an empty theory one, because an empty plan beside a full deck reads as
    /// data loss rather than as a blank page. A deck one statement old has no live list, so
    /// there is nothing that could read as anything. (It does seed the plan's four predefined
    /// *piles* since user schema v53 — piles, not cards, and
    /// [`a_create_carrying_every_field_reads_back_with_all_of_them`] counts them.)
    ///
    /// The second half is the half that makes the first honest: the patch route still seeds, so
    /// this is a create that has nothing to copy and not a seeding rule that was removed.
    #[test]
    fn theory_at_create_enables_the_list_and_seeds_no_cards() {
        let conn = seeded();
        let theory_rows = |deck_id: i64| -> i64 {
            conn.query_row(
                "SELECT count(*) FROM deck_cards WHERE deck_id = ?1 AND variant = ?2",
                params![deck_id, THEORY],
                |r| r.get(0),
            )
            .unwrap()
        };

        let born_on = create_deck(
            &conn,
            &DeckInput {
                name: "Burn".to_owned(),
                format_key: "modern".to_owned(),
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        assert!(born_on.theory_enabled);
        assert_eq!(
            count(&conn, "deck_cards"),
            0,
            "a deck one statement old has no live cards to seed from"
        );
        // Cards added afterwards stay in the variant they were added to: enabling at create
        // leaves nothing behind that would carry a later live add into the plan.
        add(&conn, born_on.id, "bolt-lea", main_of(&conn, born_on.id), 4);
        assert_eq!(theory_rows(born_on.id), 0);

        // Meanwhile the patch route seeds exactly as it always did.
        let switched_on = create_deck(&conn, &input("Angels", "modern")).unwrap();
        add(
            &conn,
            switched_on.id,
            "serra-lea",
            main_of(&conn, switched_on.id),
            1,
        );
        update_deck(
            &conn,
            switched_on.id,
            &DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(theory_rows(switched_on.id), 1, "untouched by any of this");
    }

    /// **Being born is one event however many fields it was born with.** [`update_deck`] writes
    /// one history row per field that actually moved, because each of those is a change to
    /// something that already had a value; a create has no `from` side to compare against, and a
    /// drawer that opened with seven lines under one press would read as a deck somebody spent
    /// an evening editing. `deck_audit`'s `every_deck_write_leaves_exactly_one_audit_row` counts
    /// the same single row for `deck_create`.
    #[test]
    fn a_create_carrying_every_field_still_writes_one_history_row() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let folder = crate::deck_meta::create_folder(&conn, None, "Commander")
            .unwrap()
            .id;

        let deck = create_deck(
            &conn,
            &DeckInput {
                name: "Burn".to_owned(),
                format_key: "modern".to_owned(),
                game_key: "paper".to_owned(),
                description: Some("Fast red".to_owned()),
                cover_card_id: Some("bolt-lea".to_owned()),
                folder_id: Some(folder),
                theory_enabled: Some(true),
                virtual_only: None,
            },
        )
        .unwrap();

        let history = crate::deck_audit::list(&conn, deck.id, 10).unwrap();
        assert_eq!(history.len(), 1, "one create, one line");
        assert_eq!(history[0].kind, crate::deck_audit::DECK);
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&history[0].payload).unwrap(),
            json!({ "field": "name", "from": null, "to": "Burn" }),
            "the name, with the null `from` that only a create has — and no `folder` row \
             either, which `set_folder` and a folder patch both write"
        );
    }

    /// A deck delete is a real user deletion — the decks are the user's to destroy — and
    /// the CASCADEs take the cards, the categories and the deck's own group with it. What it
    /// never destroys is a card the reader owns: the copies in the group are re-filed into
    /// `Recently removed` first, which
    /// `deleting_a_deck_refiles_its_cards_into_recently_removed_one_at_a_time` is about.
    ///
    /// **Nor the labels, since schema v21, and that is the change rather than a leak.** A label
    /// used to carry `deck_id … ON DELETE CASCADE` and went with the deck that made it, which
    /// was right while it belonged to one. It belongs to the app now: deleting a deck that
    /// happened to be where "Cut candidate" was first typed must not take the label off the
    /// nine other decks wearing it, so a delete unclaims the label here (through `deck_cards`)
    /// and leaves it standing. Clearing *every* deck is the case that would otherwise strand
    /// them, and `reset::clear_decks` sweeps the table by hand for exactly that reason.
    #[test]
    fn deleting_a_deck_takes_its_cards_and_deleting_it_twice_still_succeeds() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        add(&conn, deck.id, "bolt-lea", main_of(&conn, deck.id), 4);
        crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        file_into_group(&conn, deck.id, "bolt-lea", 4);

        delete_deck(&conn, deck.id).unwrap();

        assert_eq!(count(&conn, "decks"), 0);
        assert_eq!(count(&conn, "deck_cards"), 0);
        assert_eq!(count(&conn, "deck_categories"), 0);
        assert_eq!(
            count(&conn, "deck_labels"),
            1,
            "the label outlives the deck it was made in — see this test's doc"
        );
        assert_eq!(
            count(&conn, "collection_entries"),
            1,
            "the copies are still owned"
        );

        delete_deck(&conn, deck.id).expect("a deck that is already gone is gone");
    }

    /// **Every deck made from here on has a group**, `ensure_predefined_categories`' precedent
    /// one table over — schema v25 gave every deck that already existed one, and this is what
    /// keeps the invariant true for the ones made afterwards. Named after the deck, because the
    /// name is the only thing a reader has to find it by in the folder tree.
    #[test]
    fn a_new_deck_is_born_with_its_own_collection_group() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let (name, kind): (String, String) = conn
            .query_row(
                "SELECT name, kind FROM collection_folders WHERE deck_id = ?1",
                params![deck.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(name, "Burn");
        assert_eq!(kind, "deck");
    }

    /// The group's name is a **snapshot** of `decks.name` and nothing in the schema keeps the
    /// two in step, so the rename is what does. Without this the folder tree goes on showing a
    /// name the gallery has not used for months.
    #[test]
    fn renaming_a_deck_renames_its_collection_group() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                name: Some("  Mono Red  ".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        let name: String = conn
            .query_row(
                "SELECT name FROM collection_folders WHERE deck_id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            name, "Mono Red",
            "the trimmed name the deck itself got, not the raw one"
        );
    }

    /// **Deleting a deck does not delete the cards in it.** They are copies the reader owns, so
    /// they go to `Recently removed` — by hand, before `collection_folders.deck_id`'s CASCADE
    /// takes the group and `collection_entries.folder_id`'s SET NULL scatters them to the root.
    ///
    /// **One at a time, through [`crate::collection_folders::refile_entry`]**, which is
    /// `collection_folders::delete_folder`'s rule and is what makes the destination a *merge*.
    /// The shape that reaches it here is a printing already sitting in `Recently removed` —
    /// which is every second deck delete of a card the reader plays in two decks — and a bulk
    /// `UPDATE … SET folder_id` would answer it with `UNIQUE constraint failed: index
    /// 'idx_collection_grain'`, the folder still standing and nothing moved.
    #[test]
    fn deleting_a_deck_refiles_its_cards_into_recently_removed_and_merges() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let removed = removed_group(&conn);
        // A copy of the same printing that a previous delete already left in the holding area.
        let waiting = own(&conn, "bolt-lea", 1);
        crate::collection_folders::refile_entry(&conn, waiting, Some(removed)).unwrap();

        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        file_into_group(&conn, deck.id, "bolt-lea", 2);
        file_into_group(&conn, deck.id, "bolt-m10", 1);
        assert_eq!(count(&conn, "collection_entries"), 3);

        delete_deck(&conn, deck.id).unwrap();

        let held: Vec<(String, i64)> = conn
            .prepare(
                "SELECT card_id, quantity FROM collection_entries
                  WHERE folder_id = ?1 ORDER BY card_id",
            )
            .unwrap()
            .query_map(params![removed], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            held,
            vec![("bolt-lea".to_owned(), 3), ("bolt-m10".to_owned(), 1)],
            "the deck's Alpha Bolts folded into the one already waiting, and the M10 row moved"
        );
        assert_eq!(
            count(&conn, "collection_entries"),
            2,
            "three rows became two, and not one copy was lost"
        );
        assert_eq!(
            count(&conn, "collection_folders"),
            1,
            "and the group went with the deck — only `Recently removed` is left"
        );
    }

    /// The other half of the same press: a group holding **nothing** is a delete with no
    /// re-filing to do at all, and a deck that is already gone is still a success.
    #[test]
    fn deleting_an_empty_deck_twice_still_succeeds() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        delete_deck(&conn, deck.id).unwrap();
        assert_eq!(count(&conn, "collection_entries"), 0);
        delete_deck(&conn, deck.id).expect("a deck that is already gone is gone");
    }

    /// A copy is a **draft**: it lists the same cards and holds none of them, which is what
    /// `is_built` used to say and what an empty group says now.
    #[test]
    fn a_duplicate_gets_its_own_empty_group() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        add(&conn, deck.id, "bolt-lea", main_of(&conn, deck.id), 4);
        file_into_group(&conn, deck.id, "bolt-lea", 4);

        let copy = duplicate_deck(&conn, deck.id).unwrap();

        let group = group_of(&conn, copy.id);
        assert_ne!(group, group_of(&conn, deck.id));
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM collection_entries WHERE folder_id = ?1",
                params![group],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0,
            "a copy holds nothing"
        );
        assert_eq!(
            owned_by_printing(&conn, deck.id)
                .unwrap()
                .get(&("bolt-lea".to_owned(), "nonfoil".to_owned())),
            Some(&4),
            "and the original still holds everything it held"
        );
    }

    /// **Archiving is a flag and not a delete**, so it touches the group not at all — the
    /// argument schema v25's backfill makes when it gives archived decks a group like every
    /// other deck. An archived deck still holds its cards.
    #[test]
    fn archiving_a_deck_leaves_its_group_and_its_cards_alone() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        add(&conn, deck.id, "bolt-lea", main_of(&conn, deck.id), 4);
        file_into_group(&conn, deck.id, "bolt-lea", 4);

        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                archived: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(
            owned_by_printing(&conn, deck.id)
                .unwrap()
                .get(&("bolt-lea".to_owned(), "nonfoil".to_owned())),
            Some(&4)
        );
    }

    /// **The cover survives a duplicate, and it survives as a card id.**
    ///
    /// Five tests stood here while a cover could also be a *file*: the delete removing
    /// `<id>.webp`, the two kinds taking turns, a set for a deck that is gone writing nothing,
    /// and the duplicate's own file plus its fallback. Custom covers went on 2026-08-31 and all
    /// five went with them. What is worth keeping is the half that is now the whole feature --
    /// `cover_card_id` is a column like any other and the `INSERT ... SELECT` carries it -- plus
    /// the assertion that the statement no longer writes the **retired** `cover_image_path`,
    /// which is the one thing about that statement a reader could get wrong by putting the old
    /// column list back.
    ///
    /// **The source's path is seeded by hand, and without that line this test cannot fail.**
    /// Nothing writes `cover_image_path` any more, so a freshly created deck's is NULL, a
    /// statement that copied the column would copy NULL, and the assertion below would pass
    /// against exactly the defect it exists to catch. The seeded value is what an upgraded
    /// database really holds: the rung flips `cover_kind` and deliberately leaves this column
    /// where it is, so every deck that ever had a custom cover still carries an absolute path
    /// to a file nothing serves.
    #[test]
    fn a_duplicate_carries_the_cover_card_and_writes_no_retired_path() {
        let conn = seeded();
        let deck = create_deck(
            &conn,
            &DeckInput {
                name: "Burn".to_owned(),
                format_key: "modern".to_owned(),
                cover_card_id: Some("bolt-lea".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        conn.execute(
            "UPDATE decks SET cover_image_path = ?2 WHERE id = ?1",
            params![deck.id, "D:\\app\\data\\covers\\1.webp"],
        )
        .unwrap();

        let copy = duplicate_deck(&conn, deck.id).unwrap();

        assert_eq!(copy.cover_card_id.as_deref(), Some("bolt-lea"));
        assert_eq!(copy.cover_kind, COVER_CARD_ART);
        let stored: Option<String> = conn
            .query_row(
                "SELECT cover_image_path FROM decks WHERE id = ?1",
                params![copy.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            stored, None,
            "`cover_image_path` is retired: nothing writes it, a copy included"
        );
        // And the source keeps what it had: phase one stops *writing* the column, it does not
        // clear it. Dropping it is a later rung's, once every device is past this one.
        let source: Option<String> = conn
            .query_row(
                "SELECT cover_image_path FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(source.is_some(), "the source's retired path is left alone");
    }

    /// **A `custom` row arriving over sync is repaired by the next card the reader picks**, and
    /// this is the only path left that writes `decks.cover_kind` at all.
    ///
    /// `cover_kind` is a synced field, and the rung that flips every local `custom` row to
    /// `card_art` cannot reach a device that has not taken it -- so that device can push a
    /// `custom` row here afterwards. Seeded by hand for exactly that reason: no command in this
    /// crate can produce this state any more, which is what makes it worth pinning rather than
    /// leaving to the migration's own test.
    ///
    /// The history line is the second half. Its `from` side says `custom` rather than naming
    /// the card the tile had already fallen back to -- see [`cover_value`].
    #[test]
    fn a_synced_in_custom_row_is_put_back_on_card_art_by_picking_a_card() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        conn.execute(
            "UPDATE decks SET cover_kind = ?2 WHERE id = ?1",
            params![deck.id, COVER_CUSTOM],
        )
        .unwrap();

        let back = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                cover_card_id: Some("bolt-lea".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(back.cover_kind, COVER_CARD_ART);
        assert_eq!(back.cover_card_id.as_deref(), Some("bolt-lea"));
        let payload: String = conn
            .query_row(
                "SELECT payload FROM deck_audit
                  WHERE deck_id = ?1 AND kind = 'deck' ORDER BY id DESC LIMIT 1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&payload).unwrap(),
            json!({ "field": "cover", "from": "custom", "to": "bolt-lea" })
        );
    }

    /// The one thing a [`DeckPatch`] cannot say: **put this deck back at the root**. `None` is
    /// root here because there is nothing else it could be — the whole reason this is a command
    /// rather than a patch field.
    #[test]
    fn a_deck_can_be_filed_and_unfiled() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let commander = crate::deck_meta::create_folder(&conn, None, "Commander")
            .unwrap()
            .id;

        let filed = set_folder(&conn, deck.id, Some(commander)).unwrap();
        assert_eq!(filed.folder_id, Some(commander));

        // The patch route can move it between folders but never out of one: `coalesce` reads a
        // bound NULL as "leave it", which is what this command exists to work around.
        let still_filed = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert_eq!(still_filed.folder_id, Some(commander));

        let unfiled = set_folder(&conn, deck.id, None).unwrap();
        assert_eq!(unfiled.folder_id, None, "back at the root of the tree");

        // Both moves are in the history, and the root one says so with a null rather than an
        // empty string — "filed nowhere" and "filed under a folder called nothing" are
        // different, and only one of them is a state the app can produce.
        let history = crate::deck_audit::list(&conn, deck.id, 10).unwrap();
        let folders: Vec<serde_json::Value> = history
            .iter()
            .filter(|r| r.kind == crate::deck_audit::FOLDER)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .collect();
        assert_eq!(
            folders,
            vec![
                json!({ "action": "move", "folder": null }),
                json!({ "action": "move", "folder": "Commander" }),
            ]
        );
    }

    /// A stale folder id is refused in words, not left to a foreign key that may not even be
    /// enforced on this connection — and a deck that is not there is [`GONE`], as everywhere.
    #[test]
    fn filing_a_deck_somewhere_that_is_not_there_is_refused_by_name() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();

        assert_eq!(
            set_folder(&conn, deck.id, Some(404)).unwrap_err(),
            crate::deck_meta::FOLDER_GONE
        );
        assert_eq!(set_folder(&conn, 404, None).unwrap_err(), GONE);
        // A refused filing wrote nothing, history included.
        let filed: Option<i64> = conn
            .query_row(
                "SELECT folder_id FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(filed, None);
    }

    /// Re-filing a deck where it already is changed nothing, so it records nothing —
    /// [`update_deck`]'s rule, and the reason a settings dialog that saves an untouched form
    /// does not fill the drawer with moves nobody made.
    #[test]
    fn filing_a_deck_where_it_already_is_records_nothing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let folder = crate::deck_meta::create_folder(&conn, None, "Commander")
            .unwrap()
            .id;
        set_folder(&conn, deck.id, Some(folder)).unwrap();
        conn.execute("DELETE FROM deck_audit", []).unwrap();

        set_folder(&conn, deck.id, Some(folder)).unwrap();

        assert_eq!(count(&conn, "deck_audit"), 0);
    }

    /// The two words `decks.cover_kind`'s CHECK allows, walked against the live column — the
    /// discipline `schema::CATEGORY_KINDS` gets, for the same reason: a typo in either constant
    /// is otherwise a `CHECK constraint failed` on the one write nobody exercises by hand.
    ///
    /// **Both words, though only one is written any more.** [`COVER_CUSTOM`] is retired — see
    /// its own doc — and the column still accepts it, because retiring the *feature* and
    /// narrowing the *DDL* are two rungs and this is the first. A row carrying it can still
    /// arrive over sync, and `apply/` writes what it is given: the day this assertion stops
    /// passing is the day such a row is refused at the far end of a sync with nothing in the
    /// app able to say why.
    #[test]
    fn the_cover_kinds_are_the_ones_the_column_allows() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();

        for kind in [COVER_CARD_ART, COVER_CUSTOM] {
            conn.execute(
                "UPDATE decks SET cover_kind = ?2 WHERE id = ?1",
                params![deck.id, kind],
            )
            .unwrap_or_else(|e| panic!("`{kind}` must be a cover kind, but: {e}"));
        }
        assert!(
            conn.execute(
                "UPDATE decks SET cover_kind = 'gradient' WHERE id = ?1",
                params![deck.id],
            )
            .is_err(),
            "and nothing else is"
        );
    }

    /// The gallery sorts by `decks.updated_at`, so a deck that was edited has to rise —
    /// and the same statement is what tells a card write that the deck it names exists.
    #[test]
    fn every_card_write_touches_the_deck_the_gallery_sorts_by() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        // `unixepoch()` has one-second resolution, so the clock is moved back rather than
        // waited on.
        let backdate = |conn: &Connection| {
            conn.execute(
                "UPDATE decks SET updated_at = 0 WHERE id = ?1",
                params![deck.id],
            )
            .unwrap();
        };
        let updated_at = |conn: &Connection| -> i64 {
            conn.query_row(
                "SELECT updated_at FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap()
        };

        backdate(&conn);
        add(&conn, deck.id, "bolt-lea", main, 4);
        assert!(updated_at(&conn) > 0, "the add moved the deck");

        backdate(&conn);
        set_card_quantity(&conn, deck.id, "bolt-lea", main, LIVE, None, 2).unwrap();
        assert!(updated_at(&conn) > 0, "so does the stepper");

        backdate(&conn);
        move_card(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            Some(side),
            None,
            LIVE,
            None,
        )
        .unwrap();
        assert!(updated_at(&conn) > 0, "and so does the move");

        // The same statement is the existence check: a stale deck id from a gallery that
        // has not refreshed is a sentence, never a foreign-key error.
        let err = add_card(
            &conn,
            deck.id + 999,
            "bolt-lea",
            Some(main),
            None,
            LIVE,
            None,
            1,
        )
        .unwrap_err();
        assert_eq!(err, GONE);
        assert_eq!(count(&conn, "deck_cards"), 1, "and nothing was written");
    }

    #[test]
    fn deck_row_json_uses_the_camel_case_names_the_frontend_expects() {
        let value = serde_json::to_value(DeckRow {
            id: 3,
            name: "Burn".to_owned(),
            format_key: "modern".to_owned(),
            format_name: Some("Modern".to_owned()),
            game_key: "paper".to_owned(),
            description: None,
            cover_card_id: Some("bolt-lea".to_owned()),
            cover_kind: "card_art".to_owned(),
            cover_artist: Some("Christopher Rush".to_owned()),
            archived: false,
            card_count: 60,
            updated_at: 1_800_000_000,
            folder_id: Some(7),
            theory_enabled: true,
            // **Not all `true`, and not all `false`.** Schema v38 defaults its two to 1 and v39
            // its one, so a matched trio would read correct on a wire that carried one field
            // three times or none at all — the rule the three comments in the expectation below
            // already state about `defaultCategoryId`, `gameKey` and `bracket`, applied to the
            // one set of fields here that could be confused with each other.
            //
            // **Three booleans cannot all disagree**, so this fixture cannot catch every swap
            // by value alone and does not pretend to: `exact` and `unplanned` read the same,
            // and what separates *them* is the key each is asserted under below. The values are
            // what catch a field that never reached the wire; the names are what catch a pair
            // that crossed.
            theory_mark_exact: false,
            theory_mark_name: true,
            theory_mark_unplanned: false,
            // `false`, the column's non-default, for `bracket`'s reason below.
            managed_wishlist: "missing".to_owned(),
            // `true` rather than the column's `DEFAULT 0`, the rule the comments below state —
            // and `true` where `curve_creatures`' neighbour at 30 is also `true`, so it is the
            // key below, not the value, that separates the two.
            managed_wishlist_tokens: true,
            last_variant: "theory".to_owned(),
            last_group_by: "manaValue".to_owned(),
            last_sort_by: "price".to_owned(),
            separate_x_group: true,
            default_category_id: 12,
            bracket: 3,
            // `true` rather than the column's `DEFAULT 0`, fourth application of the rule the
            // three comments in the expectation below state: `false` is what every deck carries
            // and would read correct on a field that never left Rust.
            tokens_open: true,
            // `true` rather than the column's `DEFAULT 0`, fifth application of that rule — and
            // the one where it bites hardest: `false` is what every deck in every database
            // carries today, so a field that never left Rust would read correct on every deck
            // the app has ever made.
            virtual_only: true,
            // **`false` rather than the column's `DEFAULT 1`**, the same rule as the five above
            // it and the only field here that has to be spelled the *other* way round to obey
            // it: this column defaults open, so `true` is what every deck in every database
            // carries and a field that never left Rust would read correct on all of them.
            stats_open: false,
            // `true` rather than the column's `DEFAULT 0`, sixth application of that rule — and
            // **the value that separates the three disclosures from one another here**. This
            // row now carries three `bool`s that all mean "is a band in the editor open", read
            // at 20, 25 and 26 by `deck_row`; `tokens_open` and this one are `true` where
            // `stats_open` is `false`, so no single crossed pair among the three leaves the
            // object unchanged. The **keys** below are what tell `tokensOpen` from `notesOpen`,
            // which share a value because three booleans cannot be pairwise distinct — the
            // theory marks' own note, one set of fields along.
            notes_open: true,
            // `true` rather than the column's `DEFAULT 0`, the same rule: `false` is what every
            // deck carries and would read correct on a field that never left Rust.
            curve_creatures: true,
            // `true` rather than the column's `DEFAULT 0`, the same rule — and the fourth
            // disclosure, read at 32 beside `notes_open` at 26, its twin. Both are `true`, so it
            // is the key below, not the value, that separates the two; `stats_open` is the one
            // disclosure that disagrees.
            todos_open: true,
            // `hidden` rather than the column's `DEFAULT 'managed'`, the same rule again:
            // `managed` is what every deck carries and would read correct on a field that never
            // left Rust. And a word no other TEXT field here can hold — `managedWishlist` beside
            // it reads `missing` — so a crossed pair of positional reads changes the object.
            token_mode: "hidden".to_owned(),
            // A real slot rather than the column's `DEFAULT -1`, the same rule: `-1` is what
            // every deck carries and would read correct on a field that never left Rust. `2`
            // and not `3`, so it cannot be mistaken for `bracket` beside it.
            token_rail_index: 2,
            // Two tags rather than the column's `DEFAULT '[]'`, the same rule: an empty list is
            // what every deck carries and would read correct on a field that never left Rust.
            // Two, so the order is on the wire as well.
            tags: vec!["No Gamechangers".to_owned(), "Meme".to_owned()],
            // A real uid rather than `None`, the rule above: `null` is what a deck that was never
            // captured carries and would read correct on a field that never left Rust.
            sync_uid: Some("deck-uid-burn".to_owned()),
            // `true` rather than the column's `DEFAULT 0`, the rule above: `false` is what every
            // listed deck carries and would read correct on a field that never left Rust.
            draft: true,
            // Not `60` and not `0`: the one would read correct on a wire that carried
            // `cardCount` twice, the other on one that never carried this at all.
            theory_card_count: 98,
        })
        .unwrap();
        assert_eq!(
            value,
            serde_json::json!({
                "id": 3, "name": "Burn", "formatKey": "modern", "formatName": "Modern",
                "description": null, "coverCardId": "bolt-lea",
                "coverKind": "card_art",
                "coverArtist": "Christopher Rush", "archived": false,
                "cardCount": 60, "updatedAt": 1800000000,
                "folderId": 7, "theoryEnabled": true,
                // Schema v38's pair and v39's third, not all agreeing: all three default to
                // `1`, so a matched trio would be the answer whether or not any column
                // reached the wire — and these three are the only fields on this row a crossed
                // set of positional reads could swap without changing a single value's type.
                // The **keys** are what separate `exact` from `unplanned`, which share a value
                // because three booleans cannot be pairwise distinct.
                "theoryMarkExact": false, "theoryMarkName": true,
                "theoryMarkUnplanned": false,
                // Schema v48, off because `DEFAULT 1` would read correct on a field that never
                // left Rust.
                "managedWishlist": "missing",
                // User schema v57, and `managedWishlistTokens` rather than
                // `managed_wishlist_tokens`: Deck settings reads this key to draw the Tokens
                // toggle, and a snake-cased one would be `undefined` — falsy, so a switch the
                // reader turned on would draw off.
                "managedWishlistTokens": true,
                // The two mode fields carry TypeScript's own vocabulary, so the fixture spells
                // real editor words rather than placeholders: this crate never parses them, and
                // a test written with `"x"` would hide that they are meant to round-trip.
                "lastVariant": "theory", "lastGroupBy": "manaValue", "lastSortBy": "price",
                // `manaValue` above is not an accident either: it is the one grouping the
                // `Split X` chip is drawn under, so this fixture is a deck that would open with
                // the switch on screen and on.
                "separateXGroup": true,
                // A real id rather than `0`, because zero is [`AUTO_CATEGORY`] and would be the
                // answer whether or not the column reached the wire at all.
                "defaultCategoryId": 12,
                // A real platform rather than `"any"`, for the same reason one line up: `any` is
                // the column's default and would read correct on a field that never left Rust.
                "gameKey": "paper",
                // And a real bracket rather than `0`, third application of the same rule:
                // zero is [`AUTO_BRACKET`] and would be the answer whether or not the column
                // reached the wire at all.
                "bracket": 3,
                // Schema v37, and `tokensOpen` rather than `tokens_open`: the panel reads this
                // off the deck row to know whether to draw itself open, and a snake-cased key
                // would be `undefined` at the call site with no type error anywhere.
                "tokensOpen": true,
                // Schema v40, and `virtualOnly` rather than `virtual_only`: the gallery, the
                // editor and every collection surface read this key to decide whether a deck is
                // about cardboard at all, and a snake-cased one would be `undefined` at each of
                // those call sites — which is falsy, so every virtual deck would silently draw
                // as an ordinary one with no type error anywhere.
                "virtualOnly": true,
                // Schema v42, and `statsOpen` rather than `stats_open`, `tokensOpen`'s reason
                // four keys up — the stats band reads this to know whether to draw itself
                // open. **`false` here where `tokensOpen` is `true`**, which is what pins that
                // the two disclosures are two fields: a positional read that crossed them
                // would swap two bools of the same type in one editor and change nothing about
                // the shape of this object.
                "statsOpen": false,
                // User schema v43, and `notesOpen` rather than `notes_open`, `tokensOpen`'s
                // reason two keys up — the Notes band reads this to know whether to draw itself
                // open. **The third disclosure key on this object**, which is what makes the
                // pair's note above a trio's: `deck_row` reads the three at 20, 25 and 26, a
                // crossed index among them succeeds silently, and only the values (`true`,
                // `false`, `true`) and these three keys tell them apart.
                "notesOpen": true,
                // Issue #1032, and `syncUid` rather than `sync_uid`: the deck's Share control
                // keys the share on it, and a snake-cased key would be `undefined` — so the
                // control would draw nothing for every deck.
                "syncUid": "deck-uid-burn",
                // User schema v69, and `draft` as it is: the editor draws its draft bar, and the
                // Draft & Packs page its editor, from this key on the row `deck_get` answers.
                "draft": true,
                // User schema v56, and `curveCreatures` rather than `curve_creatures`: the Mana
                // curve reads this key to know whether to split its bars, and a snake-cased one
                // would be `undefined` — falsy, so a split the reader saved would never draw.
                "curveCreatures": true,
                // User schema v58, and `todosOpen` rather than `todos_open`: the To-do band reads
                // this key to know whether to draw itself open, and a snake-cased one would be
                // `undefined` — falsy, so a band the reader opened would draw shut. **No `todos`
                // key**, which is the other half of the assertion: the list is not on this row.
                "todosOpen": true,
                // User schema v52, and `tokenMode` rather than `token_mode`: the four views read
                // this key to decide whether to draw the token pile at all, and a snake-cased one
                // would be `undefined` — which no mode is, so the page would fall back on
                // whatever it defaults to with no type error anywhere. (`tokenStack` until v52.)
                "tokenMode": "hidden",
                // User schema v51, and `tokenRailIndex` rather than `token_rail_index`: the four
                // views read this key to know where to draw the pile, and a snake-cased one would
                // be `undefined` — which `tokenRail.tsx` reads as *last*, so the pile would snap
                // back on every open with no type error anywhere.
                "tokenRailIndex": 2,
                // User schema v62, and **an array, not the column's JSON text**: `ipc.ts` types
                // this key `string[]`, and the one string `collection_entries.tags` travels as
                // would be iterated a character at a time. One word, so no casing to get wrong.
                "tags": ["No Gamechangers", "Meme"],
                // Issue #1673, and `theoryCardCount` rather than `theory_card_count`: a gallery
                // tile of a deck turned to its theory list prints this key, and a snake-cased one would be
                // `undefined` — `NaN cards` on exactly the tiles the column was added for.
                "theoryCardCount": 98
            })
        );

        // And the two payloads the frontend sends: `#[serde(default)]` throughout, so a
        // dialog sends the fields it has and a patch sends only what it changed.
        let input: DeckInput = serde_json::from_str(r#"{"name":"Burn","formatKey":"modern"}"#)
            .expect("the create payload");
        assert_eq!(
            (input.name.as_str(), input.format_key.as_str()),
            ("Burn", "modern")
        );
        assert!(input.description.is_none());
        assert!(
            input.theory_enabled.is_none(),
            "an omitted flag is absent, not `false` — `create_deck` decides what absent means"
        );
        assert_eq!(
            input.game_key, "",
            "an omitted game is the empty string, which `valid_game` reads as `any` — a caller \
             written before the field existed makes the deck it always made"
        );

        // The widened create payload in full. These camelCase spellings are the contract
        // `packages/ui/lib/ipc.ts` mirrors, and a wrong one here is not a compile error on either side:
        // `#[serde(default)]` would read a misspelled field as an omitted one and the deck would
        // simply come out unconfigured.
        //
        // **`notes` was in this payload until user schema v43 and the key below is what pins
        // that it has gone.** `DeckInput` is not on `ipc.test.ts`'s mirror table — only
        // `DeckRow` is — so these hand-written assertions are the *only* fence on this struct's
        // shape, and a create still sending a notes paragraph has to be read as the
        // `#[serde(default)]` no-op it now is rather than silently accepted.
        let whole: DeckInput = serde_json::from_str(
            r#"{"name":"Burn","formatKey":"modern","gameKey":"arena","description":"Fast red",
                "notes":"Sideboard plan","coverCardId":"bolt-lea","folderId":7,
                "theoryEnabled":true,"virtualOnly":true}"#,
        )
        .expect("the create payload, carrying a whole deck");
        assert_eq!(whole.description.as_deref(), Some("Fast red"));
        assert_eq!(whole.cover_card_id.as_deref(), Some("bolt-lea"));
        assert_eq!(whole.folder_id, Some(7));
        assert_eq!(whole.theory_enabled, Some(true));
        assert_eq!(whole.game_key, "arena");
        // Schema v40. The New deck dialog's kind picker sends this and nothing else does, so a
        // spelling that drifts from `packages/ui/lib/ipc.ts` is a create that quietly makes an ordinary
        // deck — `#[serde(default)]` reads a misspelled key as an omitted one.
        assert_eq!(whole.virtual_only, Some(true));

        let patch: DeckPatch = serde_json::from_str(
            r#"{"coverCardId":"bolt-lea","archived":true,"separateXGroup":true,"gameKey":"mtgo",
                "virtualOnly":true,"tokenMode":"hidden","tokenRailIndex":-1,
                "curveCreatures":true,"managedWishlistTokens":true,"todosOpen":true,
                "tags":[]}"#,
        )
        .expect("the patch payload");
        assert_eq!(patch.cover_card_id.as_deref(), Some("bolt-lea"));
        assert_eq!(patch.archived, Some(true));
        assert_eq!(patch.separate_x_group, Some(true));
        assert_eq!(patch.game_key.as_deref(), Some("mtgo"));
        assert_eq!(patch.virtual_only, Some(true));
        // User schema v52. The mode control sends this, in the band and in Deck settings, and a
        // misspelled key would be read by `#[serde(default)]` as an omitted one — a press that
        // changes nothing.
        assert_eq!(patch.token_mode.as_deref(), Some("hidden"));
        // User schema v51. `-1` because it is the one value a drag back to last sends, and the
        // one a misspelled key would lose: `#[serde(default)]` would read it as `None`, *leave
        // it*, and the pile would stay wherever the reader had just dragged it from.
        assert_eq!(patch.token_rail_index, Some(-1));
        // User schema v56. The Mana curve's `Creatures` toggle sends this, and a misspelled key
        // would be read by `#[serde(default)]` as an omitted one — a press that saves nothing.
        assert_eq!(patch.curve_creatures, Some(true));
        // User schema v57. Deck settings' Tokens toggle sends this beside the managed wishlist's
        // mode, and a misspelled key would be read as an omitted one — a press that saves
        // nothing.
        assert_eq!(patch.managed_wishlist_tokens, Some(true));
        // User schema v58. The To-do band's disclosure sends this, and a misspelled key would be
        // read as an omitted one — a band that opens and forgets it was opened.
        assert_eq!(patch.todos_open, Some(true));
        // User schema v62. **The empty list, because it is the one payload that must not read as
        // absent**: the tag field sends `[]` when the reader removes their last tag, and a `None`
        // here would be *leave it* — a tag that cannot be taken off.
        assert_eq!(patch.tags, Some(Vec::new()));
        assert!(patch.name.is_none(), "an omitted field means leave it");
        // And the two ways of saying nothing about them are one: an omitted key and a `null`.
        for silent in [r#"{"archived":true}"#, r#"{"tags":null}"#] {
            let patch: DeckPatch = serde_json::from_str(silent).expect("a patch without tags");
            assert!(patch.tags.is_none(), "{silent} leaves the tags alone");
        }

        // And the third: `deck_set_view_state`'s `viewState`, which the editor sends one
        // control at a time — so the omitted two have to arrive as `None` rather than as a
        // deserialization error.
        let view: DeckViewState =
            serde_json::from_str(r#"{"groupBy":"manaValue"}"#).expect("the view-state payload");
        assert_eq!(view.group_by.as_deref(), Some("manaValue"));
        assert!(view.variant.is_none() && view.sort_by.is_none());
    }

    /// Where the reader was looking, as `(variant, group by, sort by)`.
    fn view_state(conn: &Connection, deck_id: i64) -> (String, String, String) {
        conn.query_row(
            "SELECT last_variant, last_group_by, last_sort_by FROM decks WHERE id = ?1",
            params![deck_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap()
    }

    /// All three are remembered, and an absent field is left alone — [`update_deck`]'s
    /// `coalesce(?n, column)` convention, so the editor can send the one control the reader
    /// touched instead of the three it has.
    ///
    /// The opening values are asserted first because they are the schema's defaults doing the
    /// job they exist for: a deck that has never been looked at still answers the editor with
    /// the tab and modes it opens on, rather than with three NULLs to guess about.
    #[test]
    fn set_view_state_remembers_each_field_and_leaves_an_absent_one_alone() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert_eq!(
            view_state(&conn, deck.id),
            (
                "live".to_owned(),
                "category".to_owned(),
                "alphabetical".to_owned()
            )
        );

        set_view_state(
            &conn,
            deck.id,
            &DeckViewState {
                variant: Some(THEORY.to_owned()),
                group_by: Some("manaValue".to_owned()),
                sort_by: Some("price".to_owned()),
            },
        )
        .unwrap();
        assert_eq!(
            view_state(&conn, deck.id),
            (
                "theory".to_owned(),
                "manaValue".to_owned(),
                "price".to_owned()
            )
        );

        // One control moved; the other two are not in the payload and must not move with it.
        set_view_state(
            &conn,
            deck.id,
            &DeckViewState {
                sort_by: Some("type".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            view_state(&conn, deck.id),
            (
                "theory".to_owned(),
                "manaValue".to_owned(),
                "type".to_owned()
            )
        );

        // And the deck row carries them, because the editor reads them off `deck_get`'s row
        // rather than through a command of its own.
        let row = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (
                row.last_variant.as_str(),
                row.last_group_by.as_str(),
                row.last_sort_by.as_str()
            ),
            ("theory", "manaValue", "type")
        );
    }

    /// **Reading a deck is not editing it**, and this is the whole of that claim: the gallery's
    /// sort key does not move, and the history gains no line.
    ///
    /// It used to make a third claim — that the allocator does not run — which needed the
    /// collection grown *after* the deck was written so that a stray rebuild would have
    /// something new to find. Schema v25 removed the allocator, and with it the only write in
    /// this file that a read could accidentally trigger.
    #[test]
    fn set_view_state_is_not_an_edit() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);

        conn.execute(
            "UPDATE decks SET updated_at = 0 WHERE id = ?1",
            params![deck.id],
        )
        .unwrap();
        let history_before = count(&conn, "deck_audit");

        set_view_state(
            &conn,
            deck.id,
            &DeckViewState {
                variant: Some(THEORY.to_owned()),
                ..Default::default()
            },
        )
        .unwrap();

        let updated_at: i64 = conn
            .query_row(
                "SELECT updated_at FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            updated_at, 0,
            "the gallery sorts on this: opening a tab must not move a deck to the top of it"
        );
        assert_eq!(
            count(&conn, "deck_audit"),
            history_before,
            "the history holds changes to the deck, and which tab was open is not one"
        );
    }

    /// The variant fence, in words. `decks.last_variant` carries **no CHECK** — `ALTER TABLE ADD
    /// COLUMN` cannot add one (schema v12 says so at the column) — so this refusal is the only
    /// thing standing between a typo and a deck that opens on a tab the editor has never heard
    /// of. It is `deck_meta::valid_variant`'s sentence, the same one every card write answers.
    #[test]
    fn set_view_state_refuses_a_variant_the_schema_does_not_know() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();

        let err = set_view_state(
            &conn,
            deck.id,
            &DeckViewState {
                variant: Some("sideboardish".to_owned()),
                ..Default::default()
            },
        )
        .unwrap_err();

        assert!(err.contains("sideboardish"), "{err}");
        assert!(err.contains("live, theory"), "{err}");
        assert_eq!(
            view_state(&conn, deck.id).0,
            "live",
            "and the refusal wrote nothing"
        );
    }

    /// The whole of what Rust checks about the two mode fields: they hold a **TypeScript**
    /// vocabulary this crate deliberately does not know (grouping and sorting a deck is domain
    /// logic), so the words are stored verbatim and narrowed on read — but a blank is not one of
    /// them in any vocabulary, and remembering it would hand the editor a choice of nothing.
    #[test]
    fn set_view_state_refuses_a_blank_mode() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();

        for state in [
            DeckViewState {
                group_by: Some(String::new()),
                ..Default::default()
            },
            DeckViewState {
                sort_by: Some("   ".to_owned()),
                ..Default::default()
            },
        ] {
            assert_eq!(set_view_state(&conn, deck.id, &state).unwrap_err(), NO_MODE);
        }

        // A word this crate has never heard of is *not* refused, and that is the boundary: a
        // mode the editor adds tomorrow needs no migration and no release here.
        set_view_state(
            &conn,
            deck.id,
            &DeckViewState {
                group_by: Some("colourIdentity".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(view_state(&conn, deck.id).1, "colourIdentity");
    }

    /// A stale editor gets the sentence, like every other deck write — never a write that
    /// silently lands nowhere, which is what `UPDATE … WHERE id = ?` is on its own.
    #[test]
    fn set_view_state_on_a_deck_that_is_gone_is_refused_by_name() {
        let conn = seeded();

        assert_eq!(
            set_view_state(&conn, 404, &DeckViewState::default()).unwrap_err(),
            GONE
        );
    }

    /// The X-group switch, end to end: it is off on a new deck, it survives a patch, it leaves
    /// one history row, and a patch that repeats the value it already has records nothing.
    ///
    /// The last of those is [`update_deck`]'s rule rather than this field's, and it is asserted
    /// here because the field is new: a Save on an untouched form must not fill the drawer with
    /// edits nobody made.
    #[test]
    fn the_x_group_switch_round_trips_and_is_recorded_once() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            !deck.separate_x_group,
            "off on a new deck — the column's own DEFAULT 0, never a Rust fallback"
        );

        let on = |v: bool| {
            update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    separate_x_group: Some(v),
                    ..Default::default()
                },
            )
            .unwrap()
        };

        assert!(on(true).separate_x_group, "and the readback is the write");
        assert!(
            read_deck(&conn, deck.id).unwrap().unwrap().separate_x_group,
            "…including through `DECK_SELECT`'s positional reads, which is where a column \
             added anywhere but the end goes wrong silently"
        );

        // Every other field is untouched by it, which is the `coalesce(?n, column)` contract —
        // and the fence against a mis-numbered `?` hole writing over the neighbour.
        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert!(after.separate_x_group, "an absent field means leave it");
        assert_eq!(after.name, "Burn");
        assert!(!after.theory_enabled);

        assert!(!on(false).separate_x_group);

        let words: Vec<serde_json::Value> = crate::deck_audit::list(&conn, deck.id, 10)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .filter(|p: &serde_json::Value| p["field"] == "xGroup")
            .collect();
        assert_eq!(
            words,
            vec![
                json!({ "field": "xGroup", "from": true, "to": false }),
                json!({ "field": "xGroup", "from": false, "to": true }),
            ],
            "newest first, two presses, and the no-op patch between them recorded nothing"
        );
    }

    /// The Deck stats disclosure, end to end — and **`true` on a new deck is the assertion**.
    ///
    /// `the_x_group_switch_round_trips_and_is_recorded_once`'s job for schema v42, with the
    /// starting value the other way round. `stats_open` is the one flag on this row whose
    /// column defaults **1**, because the band has been on screen for every deck in every
    /// database since before there was a control for it: a rung or a DDL that defaulted it off
    /// would take that band away from every existing deck, and a `create_deck` that read a
    /// Rust fallback instead of the column would do the same to every new one.
    ///
    /// **Both disclosures are moved in the same test, in opposite directions**, which is what
    /// no assertion about one of them alone can do: `tokens_open` and `stats_open` are two
    /// `bool`s over two `INTEGER` columns, adjacent in `DeckPatch`, in `DeckRow` and in the
    /// table, read five columns apart by `deck_row` (20 and 25), and bound to two `?` holes
    /// five apart in `update_deck` (`?14` and `?19`). Every one of those is a place a crossed
    /// pair succeeds silently. `notes_open` is the third of them since user schema v43 and has
    /// [`the_notes_disclosure_round_trips_and_is_not_recorded`] to itself, which moves it
    /// against both of these for the same reason.
    ///
    /// **No history row, which is the other half of `tokens_open`'s rule**: a disclosure is
    /// not an audited edit, `record_deck_edit` has no arm for either flag, and `auditText.ts`'
    /// `default` arm would word one *Changed the deck* — true of every edit, so never wrong and
    /// never useful in a drawer read months later.
    #[test]
    fn the_stats_disclosure_round_trips_and_is_not_recorded() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            deck.stats_open,
            "a new deck shows its stats — the column's own DEFAULT 1, never a Rust fallback"
        );
        assert!(
            !deck.tokens_open,
            "and the other disclosure starts closed, which is what makes the pair tellable apart"
        );

        let patched = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                stats_open: Some(false),
                tokens_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(!patched.stats_open, "the readback is the write");
        assert!(
            patched.tokens_open,
            "and the neighbour moved the other way, so neither `?` hole can be the other's"
        );

        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert!(
            !read.stats_open,
            "…including through `DECK_SELECT`'s positional reads, which is where a column \
             added anywhere but the end goes wrong silently"
        );
        assert!(read.tokens_open);

        // Absent means "leave it", the `coalesce(?n, column)` contract — and the fence against
        // a mis-numbered `?` hole writing over the neighbour.
        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert!(!after.stats_open, "an absent field means leave it");
        assert!(after.tokens_open);
        assert_eq!(after.name, "Burn");

        assert!(
            update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    stats_open: Some(true),
                    ..Default::default()
                },
            )
            .unwrap()
            .stats_open
        );

        // **A real edit first, so the absence below is an absence and not an empty list.** A
        // deck that had only ever had its disclosures poked has no `deck` audit rows at all,
        // and an assertion over nothing passes whatever `record_deck_edit` does.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                name: Some("Burn II".to_owned()),
                stats_open: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        // A disclosure is not an audited edit, `tokens_open`'s rule.
        let words: Vec<String> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| r.payload.clone())
            .collect();
        assert!(
            words.iter().any(|p| p.contains("name")),
            "the drawer has to be reachable for the next assertion to mean anything: {words:?}"
        );
        assert!(
            !words.iter().any(|p| p.contains("statsOpen")),
            "opening a band is not an edit anybody reads a drawer for: {words:?}"
        );
    }

    /// The Notes disclosure, end to end — and **`false` on a new deck is the assertion**.
    ///
    /// [`the_stats_disclosure_round_trips_and_is_not_recorded`]'s job for user schema v43, with
    /// the starting value back the way `tokens_open` has it. The two rungs asked one question
    /// and answered it opposite ways, and which answer applies turns on whether the upgrade
    /// changes what is on screen: v42 defaulted the stats band **open** because it was already
    /// drawn for every deck on every disk, where the Notes band is new and no deck has ever
    /// shown one. A `DEFAULT 1` here would have opened a band under every reader in the
    /// database, and a `create_deck` reading a Rust fallback instead of the column would do the
    /// same to every new deck.
    ///
    /// **All three disclosures are moved in one test and no two of them agree**, which is what
    /// no assertion about a pair can do now that there are three. They are three `bool`s over
    /// three `INTEGER` columns, declared in a run in `DeckPatch` and in `DeckRow`, read at 20,
    /// 25 and 26 by `deck_row`, and bound to `?14`, `?19` and `?20` in `update_deck`. Every one
    /// of those is a place a crossed index succeeds silently and opens the wrong band.
    ///
    /// **No history row**, which is the rule both of its neighbours carry: a disclosure is not
    /// an audited edit, `record_deck_edit` has no arm for any of the three, and `auditText.ts`'
    /// `default` arm would word one *Changed the deck* — true of every edit, so never wrong and
    /// never useful in a drawer read months later.
    #[test]
    fn the_notes_disclosure_round_trips_and_is_not_recorded() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            !deck.notes_open,
            "a new deck's Notes band is shut — the column's own DEFAULT 0, never a Rust fallback"
        );
        assert!(
            deck.stats_open,
            "and the band that defaults the other way still does, which is what makes the two \
             tellable apart"
        );

        let patched = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                notes_open: Some(true),
                stats_open: Some(false),
                tokens_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(patched.notes_open, "the readback is the write");
        assert!(
            !patched.stats_open && patched.tokens_open,
            "and the other two moved with it, no two agreeing — so no one `?` hole can be \
             another's"
        );

        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert!(
            read.notes_open && !read.stats_open && read.tokens_open,
            "…including through `DECK_SELECT`'s positional reads, which is where a column \
             added anywhere but the end goes wrong silently — and v43 both dropped one out of \
             the middle of that list and appended this one to the end of it"
        );

        // Absent means "leave it", the `coalesce(?n, column)` contract — and the fence against
        // a mis-numbered `?` hole writing over a neighbour.
        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert!(after.notes_open, "an absent field means leave it");
        assert!(!after.stats_open && after.tokens_open);
        assert_eq!(after.name, "Burn");

        // **A real edit first, so the absence below is an absence and not an empty list.** A
        // deck that had only ever had its disclosures poked has no `deck` audit rows at all,
        // and an assertion over nothing passes whatever `record_deck_edit` does.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                name: Some("Burn II".to_owned()),
                notes_open: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        let words: Vec<String> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| r.payload.clone())
            .collect();
        assert!(
            words.iter().any(|p| p.contains("name")),
            "the drawer has to be reachable for the next assertion to mean anything: {words:?}"
        );
        assert!(
            !words.iter().any(|p| p.contains("notesOpen")),
            "opening a band is not an edit anybody reads a drawer for: {words:?}"
        );
    }

    /// The Mana curve's creature split, end to end — and **`false` on a new deck is the
    /// assertion**, user schema v56's `DEFAULT 0` and never a Rust fallback.
    ///
    /// [`the_notes_disclosure_round_trips_and_is_not_recorded`]'s job one column along. The
    /// split is a fourth `bool` over an `INTEGER` beside the three disclosures, read at 30 by
    /// `deck_row` and bound to `?24` in `update_deck`, so it is moved against `stats_open` —
    /// the neighbour that defaults the *other* way — and a crossed index or hole between the two
    /// changes both readbacks. No history row, the disclosures' rule.
    #[test]
    fn the_curve_split_round_trips_and_is_not_recorded() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            !deck.curve_creatures,
            "a new deck's curve is unsplit — the column's own DEFAULT 0, never a Rust fallback"
        );
        assert!(
            deck.stats_open,
            "and the neighbour that defaults open still does"
        );

        let patched = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                curve_creatures: Some(true),
                stats_open: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(patched.curve_creatures, "the readback is the write");
        assert!(!patched.stats_open, "and the neighbour moved the other way");

        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert!(
            read.curve_creatures && !read.stats_open,
            "…including through `DECK_SELECT`'s positional reads"
        );

        // Absent means "leave it", the `coalesce(?n, column)` contract.
        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert!(after.curve_creatures, "an absent field means leave it");
        assert!(!after.stats_open);

        assert!(
            !update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    curve_creatures: Some(false),
                    ..Default::default()
                },
            )
            .unwrap()
            .curve_creatures,
            "and it switches back off"
        );

        // A real edit first, so the absence below is an absence and not an empty list.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                name: Some("Burn II".to_owned()),
                curve_creatures: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let words: Vec<String> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| r.payload.clone())
            .collect();
        assert!(
            words.iter().any(|p| p.contains("name")),
            "the drawer has to be reachable for the next assertion to mean anything: {words:?}"
        );
        assert!(
            !words.iter().any(|p| p.contains("curveCreatures")),
            "how a chart is drawn is not an edit anybody reads a drawer for: {words:?}"
        );
    }

    /// The To-do band's disclosure, end to end — and **`false` on a new deck is the assertion**,
    /// user schema v58's `DEFAULT 0` and never a Rust fallback.
    ///
    /// [`the_notes_disclosure_round_trips_and_is_not_recorded`]'s job one band down. It is the
    /// fourth disclosure `bool`, read at 32 by `deck_row` and bound to `?26` in `update_deck`, so
    /// it is moved **against its twin `notes_open`** (26, `?20`) and beside
    /// `managed_wishlist_tokens` (31, `?25`), the column it was appended after: both stay shut
    /// while this opens, so a crossed index or hole with either changes a readback. No history
    /// row, the disclosures' rule.
    #[test]
    fn the_todos_disclosure_round_trips_and_is_not_recorded() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            !deck.todos_open,
            "a new deck's To-do band is shut — the column's own DEFAULT 0, never a Rust fallback"
        );

        let patched = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                todos_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(patched.todos_open, "the readback is the write");
        assert!(
            !patched.notes_open && !patched.managed_wishlist_tokens,
            "and neither neighbour moved with it"
        );

        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert!(
            read.todos_open && !read.notes_open && !read.managed_wishlist_tokens,
            "…including through `DECK_SELECT`'s positional reads"
        );

        // Absent means "leave it", the `coalesce(?n, column)` contract.
        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert!(after.todos_open, "an absent field means leave it");

        // And its twin moves on its own: opening Notes leaves To-do where it was, and shutting
        // To-do leaves Notes open.
        let notes = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                notes_open: Some(true),
                todos_open: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(notes.notes_open && !notes.todos_open);

        // A real edit first, so the absence below is an absence and not an empty list.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                name: Some("Burn II".to_owned()),
                todos_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let words: Vec<String> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| r.payload.clone())
            .collect();
        assert!(
            words.iter().any(|p| p.contains("name")),
            "the drawer has to be reachable for the next assertion to mean anything: {words:?}"
        );
        assert!(
            !words.iter().any(|p| p.contains("todosOpen")),
            "opening a band is not an edit anybody reads a drawer for: {words:?}"
        );
    }

    /// A copy shows its stats, because [`duplicate_deck`] does not carry the column and the
    /// column's own `DEFAULT` is open.
    ///
    /// **The default doing the work is the point rather than an oversight.** `tokens_open` is
    /// left off that INSERT so a copy starts collapsed the way it starts on the Live tab; this
    /// column is left off the same INSERT and the answer comes out the other way, because the
    /// two `DEFAULT`s differ — and *open* is what a copy should show, exactly as its original
    /// does. The original is patched shut first, so the assertion is about the default and not
    /// about a value that happened to travel.
    #[test]
    fn a_duplicate_shows_its_stats_even_when_the_original_is_collapsed() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                stats_open: Some(false),
                tokens_open: Some(true),
                notes_open: Some(true),
                curve_creatures: Some(true),
                todos_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert!(
            !copy.todos_open,
            "nor the To-do band — user schema v58's DEFAULT 0, and the original had it open"
        );
        assert!(
            !copy.curve_creatures,
            "nor the curve split — user schema v56's DEFAULT 0, the disclosures' rule"
        );
        assert!(
            copy.stats_open,
            "a copy shows its stats, which is the column's DEFAULT 1 rather than the \
             original's answer"
        );
        assert!(
            !copy.tokens_open,
            "and the other disclosure is not carried either, which is its DEFAULT 0"
        );
        assert!(
            !copy.notes_open,
            "nor the third — user schema v43's DEFAULT 0, and the original had it open, so \
             this is the default doing the work and not a value that travelled"
        );
    }

    /// A copy reads the way its original read. `separate_x_group` is a property of *how the
    /// list is shown*, not of the deck's state, so it travels with the format, the description
    /// and the theory switch rather than being reset the way `archived` is.
    #[test]
    fn a_duplicate_keeps_the_x_group_switch() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                separate_x_group: Some(true),
                archived: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert!(copy.separate_x_group, "how it is read comes across");
        assert!(!copy.archived, "what state it is in does not");
    }

    /// How a deck treats its tokens, end to end (user schema v52, in place of v47's
    /// `token_stack`): `managed` on a new deck, a patch moves it, an absent field leaves it,
    /// **the move is a history row and one Ctrl+Z puts it back**, a fourth word is refused in
    /// words, and a copy keeps the mode.
    ///
    /// **The part the switch it replaced asserted the opposite of**: `token_stack` was a view
    /// setting and recorded nothing, where a mode decides whether the deck's tokens are part of
    /// it at all. Moved beside a disclosure in the same patch, because `token_mode` is read at 27
    /// — the slot the switch held — and bound to `?21`, one past `notes_open`'s `?20`: a crossed
    /// index there opens a band where it should hide a pile.
    #[test]
    fn token_mode_round_trips_audits_and_undoes() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert_eq!(
            deck.token_mode, "managed",
            "a new deck manages its tokens — the column's own DEFAULT"
        );

        let hidden = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                token_mode: Some("hidden".to_owned()),
                notes_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(hidden.token_mode, "hidden", "the readback is the write");
        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (
                read.token_mode.as_str(),
                read.managed_wishlist.as_str(),
                read.notes_open
            ),
            ("hidden", "off", true),
            "…including through `DECK_SELECT`'s positional reads, the neighbours untouched"
        );

        let payloads: Vec<serde_json::Value> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .collect();
        assert_eq!(
            payloads.first(),
            Some(&json!({ "field": "tokenMode", "from": "managed", "to": "hidden" })),
            "the mode is named in the drawer, from and to, as words: {payloads:?}"
        );

        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert_eq!(after.token_mode, "hidden", "an absent field means leave it");

        // The same word again is no change, and a no-change is no row.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                token_mode: Some("hidden".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            crate::deck_audit::list(&conn, deck.id, 20)
                .unwrap()
                .iter()
                .filter(|r| r.payload.contains("tokenMode"))
                .count(),
            1,
            "re-sending the mode the deck already holds records nothing"
        );

        // A fourth word is refused in words — the sentence, not the column's `CHECK` naming
        // itself — before anything is written.
        let err = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                token_mode: Some("shown".to_owned()),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert_eq!(err, BAD_TOKEN_MODE);
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().token_mode,
            "hidden",
            "and the deck kept its mode"
        );

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(
            copy.token_mode, "hidden",
            "a copy treats its tokens the way its original does"
        );
        assert!(
            !copy.notes_open,
            "the disclosure patched beside it is a band the reader opened, and does not come across"
        );

        // `apply_reversal` itself, `token_rail_index_round_trips_audits_and_undoes`' route: the
        // path Ctrl+Z takes. It reads the columns to put back off `deck_undo::DECK_FIELDS`, which
        // is where `token_mode` has to be for this to pass.
        let cursor = crate::deck_undo::next_undo(&conn, deck.id)
            .unwrap()
            .unwrap();
        crate::deck_undo::apply_reversal(&conn, deck.id, cursor, true).unwrap();
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().token_mode,
            "managed",
            "one Ctrl+Z puts the mode back"
        );
    }

    /// `Smothering Tithe`, which makes a Treasure — the real ids, off the debug corpus.
    const TITHE: &str = "2309fb66-3aa0-4ec5-9a8e-5a0caa19c270";
    /// The Treasure the Tithe's `all_parts` names.
    const TREASURE: &str = "cb7b5024-3a0b-4f14-977e-ba6c4c2567c9";
    /// A second printing of that Treasure, so one token can hold two entries.
    const TREASURE_ALT: &str = "treasure-alt";
    const TREASURE_ORACLE: &str = "3c549374-6c37-42e0-8d88-a8555d46732d";

    /// The Tithe and two printings of its Treasure, beside [`seeded`]'s five.
    ///
    /// **The Tithe's `raw` carries `all_parts`**, gzip as schema v3 on stores it, because that is
    /// the only thing the token resolver derives a deck's tokens from: a fixture without it
    /// would be a deck that makes nothing, and a reconcile over it would delete every entry for
    /// the wrong reason.
    fn seed_treasure_maker(conn: &Connection) {
        let tithe_raw = crate::card_row::gzip_raw(
            &json!({
                "id": TITHE,
                "name": "Smothering Tithe",
                "all_parts": [{
                    "object": "related_card",
                    "id": TREASURE,
                    "component": "token",
                    "name": "Treasure",
                    "uri": format!("https://api.scryfall.com/cards/{TREASURE}"),
                }],
            })
            .to_string(),
        );
        conn.execute(
            "INSERT INTO cards
                 (id, oracle_id, name, type_line, layout, colors, oracle_text, set_code,
                  collector_number, lang, released_at, raw, set_name, rarity, finishes, prices)
             VALUES (?1, '153376c9-dffd-458c-8ce3-a4c8269bc4e9', 'Smothering Tithe',
                     'Enchantment', 'normal', 'W', '', 'cmm', '693', 'en', '2023-08-04', ?2,
                     'Commander Masters', 'rare', '[\"nonfoil\"]', '{}')",
            params![TITHE, tithe_raw],
        )
        .unwrap();
        for (id, number) in [(TREASURE, "48"), (TREASURE_ALT, "49")] {
            let raw =
                crate::card_row::gzip_raw(&json!({ "id": id, "name": "Treasure" }).to_string());
            conn.execute(
                "INSERT INTO cards
                     (id, oracle_id, name, type_line, layout, colors, oracle_text, set_code,
                      collector_number, lang, released_at, raw, set_name, rarity, finishes,
                      prices)
                 VALUES (?1, ?2, 'Treasure', 'Token Artifact — Treasure', 'token', '',
                         '{T}, Sacrifice this token: Add one mana of any color.', 'tcmm', ?3,
                         'en', '2023-08-04', ?4, 'Commander Masters Tokens', 'common',
                         '[\"nonfoil\"]', '{}')",
                params![id, TREASURE_ORACLE, number, raw],
            )
            .unwrap();
        }
    }

    /// A deck's token entries, as `(variant, card_id, finish, quantity)`, in a stable order.
    fn token_entries(conn: &Connection, deck_id: i64) -> Vec<(String, String, String, i64)> {
        conn.prepare(
            "SELECT variant, card_id, finish, quantity FROM deck_token_printings
              WHERE deck_id = ?1 ORDER BY variant, card_id, finish",
        )
        .unwrap()
        .query_map(params![deck_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })
        .unwrap()
        .map(Result::unwrap)
        .collect()
    }

    /// **A token dropped on a pile becomes a token entry, never a deck card** (the token-stacks
    /// spec §4.6, and review focus 4 of its PR 2 plan). [`add_card`] is where every add path
    /// ends, so this is the one place the rule can be structural: the answer is `id: 0`, no
    /// `deck_cards` row is written, the deck's size does not move, and the entry holds the
    /// printing at 1 in the list the add named. A second add steps that entry — rule 5 — and a
    /// real card beside it is still a card.
    ///
    /// **And a token whose layout does not say so is a token all the same**: a `reversible_card`
    /// Role, whose type line says `Token` on both faces, is one of the six printings a layout-only
    /// test would have filed as a deck card. `deck_tokens::printing_is_token` reads the line for
    /// the two-sided layouts, and this is the add path that has to ask it.
    #[test]
    fn a_token_card_added_to_a_pile_becomes_a_token_entry() {
        let conn = seeded();
        seed_treasure_maker(&conn);
        let deck = create_deck(&conn, &input("Tithe", "commander")).unwrap();
        let main = main_of(&conn, deck.id);

        let change = add(&conn, deck.id, TREASURE, main, 1);
        assert_eq!(
            (change.id, change.quantity, change.removed),
            (0, 1, false),
            "`id: 0` is the contract — no deck card was made, so there is none to mark as landed"
        );
        assert_eq!(
            count(&conn, "deck_cards"),
            0,
            "a token is never a deck card"
        );
        assert_eq!(
            token_entries(&conn, deck.id),
            [(
                LIVE.to_owned(),
                TREASURE.to_owned(),
                "nonfoil".to_owned(),
                1
            )],
            "the printing is an entry of the list the add named, in its default finish"
        );
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().card_count,
            0,
            "and the deck's size did not move"
        );

        let again = add(&conn, deck.id, TREASURE, main, 1);
        assert_eq!(
            (again.id, again.quantity),
            (0, 2),
            "a second add steps the entry it already has"
        );
        assert_eq!(count(&conn, "deck_cards"), 0);

        let bolt = add(&conn, deck.id, "bolt-m10", main, 1);
        assert!(bolt.id > 0, "a real card beside it is still a card");

        // A Role: `reversible_card`, not `token`, so only its type line says what it is.
        conn.execute(
            "INSERT INTO cards
                 (id, oracle_id, name, type_line, layout, colors, oracle_text, set_code,
                  collector_number, lang, released_at, raw, set_name, rarity, finishes, prices)
             VALUES ('role-wicked', 'o-role-wicked', 'Wicked Role // Wicked Role',
                     'Token Creature — Role // Token Creature — Role', 'reversible_card', '', '',
                     'twoe', '15', 'en', '2023-09-08', ?1, 'Wilds of Eldraine Tokens', 'common',
                     '[\"nonfoil\"]', '{}')",
            params![crate::card_row::gzip_raw(
                &json!({ "id": "role-wicked", "name": "Wicked Role // Wicked Role" }).to_string()
            )],
        )
        .unwrap();
        let role = add(&conn, deck.id, "role-wicked", main, 1);
        assert_eq!(
            (role.id, role.quantity, role.removed),
            (0, 1, false),
            "a reversible Role is rerouted like any token"
        );
        let role_rows: i64 = conn
            .query_row(
                "SELECT count(*) FROM deck_cards WHERE card_id = 'role-wicked'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(role_rows, 0, "and no deck card is written for it");
        assert!(
            token_entries(&conn, deck.id).contains(&(
                LIVE.to_owned(),
                "role-wicked".to_owned(),
                "nonfoil".to_owned(),
                1
            )),
            "the Role is a live token entry at 1"
        );
    }

    /// A deck holding the Tithe in its live list and **two** Treasure arts beside it — the
    /// fixture both theory-switch tests start from. The entries are written straight into the
    /// table rather than through a command, so that each test is about the switch rather than
    /// about how an entry is added.
    fn tithe_deck_with_two_treasure_arts(conn: &Connection) -> i64 {
        seed_treasure_maker(conn);
        let deck = create_deck(conn, &input("Tithe", "commander")).unwrap();
        let main = main_of(conn, deck.id);
        add(conn, deck.id, TITHE, main, 1);
        conn.execute_batch(&format!(
            "INSERT INTO deck_token_printings
                 (deck_id, variant, oracle_id, card_id, finish, quantity, created_at, updated_at)
             VALUES ({id}, 'live', '{TREASURE_ORACLE}', '{TREASURE}', 'nonfoil', 2, 0, 0),
                    ({id}, 'live', '{TREASURE_ORACLE}', '{TREASURE_ALT}', 'nonfoil', 1, 0, 0);",
            id = deck.id
        ))
        .unwrap();
        deck.id
    }

    /// Switch the deck's plan on — the press that moves the live list into theory.
    fn switch_theory_on(conn: &Connection, deck_id: i64) {
        update_deck(
            conn,
            deck_id,
            &DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    }

    /// The two Treasure entries at their counts, in the one list `variant` names.
    fn two_treasure_arts(variant: &str) -> Vec<(String, String, String, i64)> {
        vec![
            (
                variant.to_owned(),
                TREASURE.to_owned(),
                "nonfoil".to_owned(),
                2,
            ),
            (
                variant.to_owned(),
                TREASURE_ALT.to_owned(),
                "nonfoil".to_owned(),
                1,
            ),
        ]
    }

    /// **The theory switch moves the reader's token printings into the plan with the cards, and
    /// one Ctrl+Z moves them back** (the token-stacks spec §4.2, and review focus 2 of its PR 2
    /// plan, read through the one step that is built by hand).
    ///
    /// Before this, the switch moved the Tithe and left its Treasure entries in the live list,
    /// which then derived nothing — so the reconcile deleted the arts the reader had chosen, and
    /// the plan drew the resolver's default. Both entries have to arrive in theory at their
    /// counts with none left behind in live; undoing has to put them back in live along with the
    /// card; and a redo moves them again.
    #[test]
    fn the_theory_switch_moves_token_entries_into_the_plan_and_undo_moves_them_back() {
        let conn = seeded();
        let deck = tithe_deck_with_two_treasure_arts(&conn);

        switch_theory_on(&conn, deck);
        let theory_cards: i64 = conn
            .query_row(
                "SELECT count(*) FROM deck_cards WHERE deck_id = ?1 AND variant = ?2",
                params![deck, THEORY],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(theory_cards, 1, "the switch moved the Tithe into the plan");
        assert_eq!(
            token_entries(&conn, deck),
            two_treasure_arts(THEORY),
            "both arts arrive in the plan at their counts, and none is left in live"
        );

        let cursor = crate::deck_undo::next_undo(&conn, deck).unwrap().unwrap();
        crate::deck_undo::apply_reversal(&conn, deck, cursor, true).unwrap();
        assert!(!read_deck(&conn, deck).unwrap().unwrap().theory_enabled);
        assert_eq!(
            token_entries(&conn, deck),
            two_treasure_arts(LIVE),
            "one Ctrl+Z puts both arts back in live beside the card"
        );

        let cursor = crate::deck_undo::next_redo(&conn, deck).unwrap().unwrap();
        crate::deck_undo::apply_reversal(&conn, deck, cursor, false).unwrap();
        assert_eq!(
            token_entries(&conn, deck),
            two_treasure_arts(THEORY),
            "and a redo moves them into the plan again"
        );
    }

    /// **A plan with no cards can still hold token entries, and the switch replaces them** —
    /// `deck_theory::theory_is_empty` asks about `deck_cards` alone. v52's launch conversion made
    /// one entry per list out of every picked art, so every deck that has never had a plan carries
    /// theory copies like this one; moving a live entry onto one at the same printing and finish
    /// would hit `idx_deck_token_printings_grain` and fail the whole press. The stale plan here
    /// holds a third art, `TREASURE` at 5, which collides with a live entry on the grain.
    ///
    /// The switch leaves exactly the live arts in the plan, the stale art gone. **The stale art
    /// comes back on an undo, as the reader's own**: a plan with no cards makes no Treasure, and
    /// since issue #671 rule 7 keeps a token with copies rather than deleting it — so the switch's
    /// first reconcile, which runs *before* it reads the step's before-image, turns the plan's five
    /// Treasures `manual` and leaves them standing, and the undo restores exactly what stood before
    /// the press: the live arts, and the plan's copies. Redo replaces them again.
    ///
    /// **The reconcile between the undo and the redo is the point of the test.** In the app every
    /// undo goes through `sync::with_write`, whose backstop reconciles both lists the moment the
    /// undo commits. When the step's before-image held an entry that backstop would delete, the
    /// undo put it back, the backstop deleted it again, and the redo — which first checks that the
    /// deck still holds what the undo restored — was refused for ever, with nothing on screen
    /// saying why. The direct `apply_reversal` calls here bypass `with_write`, so the test runs
    /// that reconcile by hand, and asserts it had nothing to take.
    #[test]
    fn the_theory_switch_replaces_the_plans_stale_token_entries_and_undo_puts_them_back() {
        let conn = seeded();
        let deck = tithe_deck_with_two_treasure_arts(&conn);
        conn.execute(
            "INSERT INTO deck_token_printings
                 (deck_id, variant, oracle_id, card_id, finish, quantity, created_at, updated_at)
             VALUES (?1, 'theory', ?2, ?3, 'nonfoil', 5, 0, 0)",
            params![deck, TREASURE_ORACLE, TREASURE],
        )
        .unwrap();
        assert_eq!(
            token_entries(&conn, deck).len(),
            3,
            "two live arts and the plan's stale copy"
        );

        switch_theory_on(&conn, deck);
        assert_eq!(
            token_entries(&conn, deck),
            two_treasure_arts(THEORY),
            "the plan holds exactly the live arts — the stale count is replaced, not summed"
        );

        let cursor = crate::deck_undo::next_undo(&conn, deck).unwrap().unwrap();
        crate::deck_undo::apply_reversal(&conn, deck, cursor, true).unwrap();
        // What `sync::with_write`'s backstop runs the moment an undo commits.
        let swept = crate::deck_tokens::reconcile_in(&conn, deck, &[LIVE, THEORY]).unwrap();
        let mut before_press = two_treasure_arts(LIVE);
        before_press.push((
            THEORY.to_owned(),
            TREASURE.to_owned(),
            "nonfoil".to_owned(),
            5,
        ));
        assert_eq!(
            token_entries(&conn, deck),
            before_press,
            "undo puts the live arts back beside the card, and the plan's copies with them"
        );

        let cursor = crate::deck_undo::next_redo(&conn, deck).unwrap().unwrap();
        crate::deck_undo::apply_reversal(&conn, deck, cursor, false)
            .expect("a redo after the backstop's reconcile must not be refused");
        assert_eq!(token_entries(&conn, deck), two_treasure_arts(THEORY));
        assert!(
            swept.is_empty(),
            "the undo lands on a deck the backstop agrees with — it had nothing to take, {swept:?}"
        );
    }

    /// Where the token pile sits in the rail, end to end (user schema v51): last on a new deck,
    /// a patch moves it, **the move is a history row and one Ctrl+Z puts it back**, and a copy
    /// keeps the arrangement.
    ///
    /// The part v47's `token_stack` test asserted the opposite of: that was a view setting and
    /// recorded nothing, and this is an arrangement the reader dragged — a category's
    /// `sort_order`'s kind of answer, so the drawer names it and the journal can reverse it.
    /// (`token_mode_round_trips_audits_and_undoes`, which replaced that test, is this one's
    /// twin one column along.)
    #[test]
    fn token_rail_index_round_trips_audits_and_undoes() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert_eq!(
            deck.token_rail_index, -1,
            "a new deck draws its pile last — the column's own DEFAULT -1"
        );

        let moved = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                token_rail_index: Some(1),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(moved.token_rail_index, 1, "the readback is the write");
        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (read.token_rail_index, read.managed_wishlist.as_str()),
            (1, "off"),
            "…including through `DECK_SELECT`'s positional reads, the neighbour untouched"
        );

        let payloads: Vec<serde_json::Value> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .collect();
        assert_eq!(
            payloads.first(),
            Some(&json!({ "field": "tokenRail", "from": -1, "to": 1 })),
            "the move is named in the drawer, from and to: {payloads:?}"
        );

        // The same index again is no change, and a no-change is no row.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                token_rail_index: Some(1),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            crate::deck_audit::list(&conn, deck.id, 20)
                .unwrap()
                .iter()
                .filter(|r| r.payload.contains("tokenRail"))
                .count(),
            1,
            "re-sending the index the deck already holds records nothing"
        );

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(
            copy.token_rail_index, 1,
            "an arrangement comes across with the deck"
        );

        // `apply_reversal` itself, `undo_puts_every_theory_mark_back`'s route: the path Ctrl+Z
        // takes.
        let cursor = crate::deck_undo::next_undo(&conn, deck.id)
            .unwrap()
            .unwrap();
        crate::deck_undo::apply_reversal(&conn, deck.id, cursor, true).unwrap();
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().token_rail_index,
            -1,
            "one Ctrl+Z puts the pile back where it was"
        );
    }

    /// The managed wishlist's **tokens switch**, end to end (user schema v57, issue #617): off on
    /// a new deck, a patch turns it on beside a mode, an absent field leaves it, **the change is a
    /// history row and one Ctrl+Z puts it back**, and a copy keeps it with its mode.
    ///
    /// Patched beside `curve_creatures` — the `bool` one column to its left in `DECK_SELECT` and
    /// one hole below it in the UPDATE — set the other way, so a crossed index or number changes
    /// what this reads.
    #[test]
    fn managed_wishlist_tokens_round_trips_audits_and_undoes() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            !deck.managed_wishlist_tokens,
            "a new deck files no tokens — the column's own DEFAULT"
        );

        let on = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                managed_wishlist: Some("missing".to_owned()),
                managed_wishlist_tokens: Some(true),
                curve_creatures: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(on.managed_wishlist_tokens, "the readback is the write");
        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (
                read.managed_wishlist.as_str(),
                read.managed_wishlist_tokens,
                read.curve_creatures
            ),
            ("missing", true, false),
            "…including through `DECK_SELECT`'s positional reads, the neighbours untouched"
        );

        let payloads: Vec<serde_json::Value> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .collect();
        assert!(
            payloads.contains(&json!({
                "field": "managedWishlistTokens", "from": false, "to": true
            })),
            "the switch is named in the drawer, from and to: {payloads:?}"
        );

        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert!(
            after.managed_wishlist_tokens,
            "an absent field means leave it"
        );

        // The same value again is no change, and a no-change is no row.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                managed_wishlist_tokens: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            crate::deck_audit::list(&conn, deck.id, 20)
                .unwrap()
                .iter()
                .filter(|r| r.payload.contains("managedWishlistTokens"))
                .count(),
            1,
            "re-sending the switch the deck already holds records nothing"
        );

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(
            (copy.managed_wishlist.as_str(), copy.managed_wishlist_tokens),
            ("missing", true),
            "a copy's folder holds what its original's does"
        );

        // `apply_reversal` itself, the path Ctrl+Z takes. It reads the columns to put back off
        // `deck_undo::DECK_FIELDS`, which is where `managed_wishlist_tokens` has to be for this
        // to pass.
        let cursor = crate::deck_undo::next_undo(&conn, deck.id)
            .unwrap()
            .unwrap();
        crate::deck_undo::apply_reversal(&conn, deck.id, cursor, true).unwrap();
        let undone = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (
                undone.managed_wishlist.as_str(),
                undone.managed_wishlist_tokens
            ),
            ("off", false),
            "one Ctrl+Z puts the mode and the switch back together"
        );
    }

    /// **What a tidy tag list is** (user schema v62, issue #834): ends trimmed, inner runs of
    /// whitespace closed to one space, empties dropped, and a repeat dropped whatever its
    /// capitals with the first spelling kept — the reader's order otherwise, and nothing refused.
    #[test]
    fn clean_tags_tidies_and_drops_repeats_but_refuses_nothing() {
        let tags =
            |words: &[&str]| -> Vec<String> { words.iter().map(|w| (*w).to_owned()).collect() };
        assert_eq!(
            clean_tags(&tags(&[
                "  No \t Gamechangers\n",
                "",
                "   ",
                "Meme",
                "meme",
                "MEME ",
                "Budget",
                "no gamechangers",
            ])),
            tags(&["No Gamechangers", "Meme", "Budget"]),
            "tidied, the empties gone, and the first spelling of a repeat kept in its place"
        );
        assert_eq!(clean_tags(&[]), Vec::<String>::new());
        // No cap on a tag's length or on how many a deck wears: neither is this function's to say.
        let long = "x".repeat(500);
        let many: Vec<String> = (0..200).map(|n| format!("tag {n}")).collect();
        assert_eq!(clean_tags(std::slice::from_ref(&long)), vec![long]);
        assert_eq!(clean_tags(&many), many);
    }

    /// **A stored value that is not a list of strings reads as the tags it does hold, and never
    /// fails the read** — the column syncs and its `CHECK` asks only for valid JSON, so each of
    /// these is a row a newer peer could put on this disk.
    #[test]
    fn read_tags_is_lenient_about_a_shape_it_does_not_know() {
        for (stored, want) in [
            (r#"["Meme","Budget"]"#, vec!["Meme", "Budget"]),
            ("[]", vec![]),
            // A non-string item is skipped and its neighbours kept, in order.
            (
                r#"["Meme",7,null,{"name":"x"},["nested"],"Budget"]"#,
                vec!["Meme", "Budget"],
            ),
            // Valid JSON that is not an array at all.
            (r#"{"tags":["Meme"]}"#, vec![]),
            (r#""Meme""#, vec![]),
            ("7", vec![]),
            ("null", vec![]),
            // And text the `CHECK` would never have let in, for a file that lost it.
            ("", vec![]),
            ("Meme, Budget", vec![]),
        ] {
            assert_eq!(read_tags(stored), want, "reading {stored:?}");
        }

        // The same through a whole deck read: one deck holding an object where the list belongs
        // is one untagged deck, and the deck beside it still wears its own.
        let conn = seeded();
        let odd = create_deck(&conn, &input("Odd", "modern")).unwrap();
        let fine = create_deck(&conn, &input("Fine", "modern")).unwrap();
        conn.execute(
            r#"UPDATE decks SET tags = '{"v":2,"tags":["Meme"]}' WHERE id = ?1"#,
            params![odd.id],
        )
        .unwrap();
        conn.execute(
            r#"UPDATE decks SET tags = '["Meme"]' WHERE id = ?1"#,
            params![fine.id],
        )
        .unwrap();
        assert!(read_deck(&conn, odd.id).unwrap().unwrap().tags.is_empty());
        assert_eq!(read_deck(&conn, fine.id).unwrap().unwrap().tags, ["Meme"]);
        // The column itself still refuses what is not JSON at all — the fence is the DDL's.
        assert!(conn
            .execute(
                "UPDATE decks SET tags = 'Meme' WHERE id = ?1",
                params![fine.id]
            )
            .is_err());
    }

    /// A deck's **tags**, end to end (user schema v62, issue #834): none on a new deck, a patch
    /// writes the tidied list, an absent field leaves it, **the change is a history row carrying
    /// both lists and one Ctrl+Z puts it back**, a copy keeps them, and `Some(vec![])` really
    /// clears — a value, where every other way of saying nothing on this patch is *leave it*.
    ///
    /// Patched beside `description`, a `TEXT` the same UPDATE writes, so a crossed hole or a
    /// crossed index changes what this reads.
    #[test]
    fn deck_tags_round_trip_tidy_audit_and_undo() {
        let conn = seeded();
        let tags =
            |words: &[&str]| -> Vec<String> { words.iter().map(|w| (*w).to_owned()).collect() };
        let patch = |words: &[&str]| DeckPatch {
            tags: Some(tags(words)),
            ..Default::default()
        };
        let tag_rows = |conn: &Connection, deck_id: i64| -> Vec<serde_json::Value> {
            crate::deck_audit::list(conn, deck_id, 50)
                .unwrap()
                .iter()
                .filter(|r| r.kind == crate::deck_audit::DECK)
                .map(|r| serde_json::from_str::<serde_json::Value>(&r.payload).unwrap())
                .filter(|p| p["field"] == "tags")
                .collect()
        };
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            deck.tags.is_empty(),
            "a new deck wears no tags — the column's own DEFAULT"
        );

        let tagged = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                tags: Some(tags(&[" No  Gamechangers ", "Meme", "meme", ""])),
                description: Some("Fast red".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            tagged.tags,
            ["No Gamechangers", "Meme"],
            "the readback is the tidied write"
        );
        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (read.tags, read.description.as_deref()),
            (tags(&["No Gamechangers", "Meme"]), Some("Fast red")),
            "…including through `DECK_SELECT`'s positional reads, the neighbour untouched"
        );
        let stored: String = conn
            .query_row(
                "SELECT tags FROM decks WHERE id = ?1",
                params![deck.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            stored, r#"["No Gamechangers","Meme"]"#,
            "a JSON array of strings in the one column, `collection_entries.tags`' shape"
        );
        assert_eq!(
            tag_rows(&conn, deck.id),
            vec![json!({
                "field": "tags", "from": [], "to": ["No Gamechangers", "Meme"]
            })],
            "the drawer has both lists, and the `to` side is what was written, not what was typed"
        );

        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert_eq!(
            after.tags,
            ["No Gamechangers", "Meme"],
            "an absent field means leave it"
        );

        // The list the deck already holds is no change, and a no-change is no row — whether it
        // arrives spelled as stored or only tidies to it.
        update_deck(&conn, deck.id, &patch(&["No Gamechangers", "Meme"])).unwrap();
        update_deck(
            &conn,
            deck.id,
            &patch(&["No Gamechangers  ", " Meme", "MEME"]),
        )
        .unwrap();
        assert_eq!(
            tag_rows(&conn, deck.id).len(),
            1,
            "re-sending the tags the deck already wears records nothing"
        );

        // A re-spelling and a reorder are both changes: the lists are compared exactly, and the
        // case fold is for repeats *within* a list, never between the patch and the row.
        let respelled = update_deck(&conn, deck.id, &patch(&["meme", "No Gamechangers"])).unwrap();
        assert_eq!(respelled.tags, ["meme", "No Gamechangers"]);
        assert_eq!(
            tag_rows(&conn, deck.id).len(),
            2,
            "`Meme` → `meme`, and the order, are the reader's edit"
        );
        assert!(
            tag_rows(&conn, deck.id).contains(&json!({
                "field": "tags",
                "from": ["No Gamechangers", "Meme"],
                "to": ["meme", "No Gamechangers"]
            })),
            "from the list as it stood: {:?}",
            tag_rows(&conn, deck.id)
        );

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(
            copy.tags,
            ["meme", "No Gamechangers"],
            "a copy of a tagged deck is a tagged deck"
        );

        // `apply_reversal` itself, the path Ctrl+Z takes. It reads the columns to put back off
        // `deck_undo::DECK_FIELDS`, which is where `tags` has to be for this to pass.
        let cursor = crate::deck_undo::next_undo(&conn, deck.id)
            .unwrap()
            .unwrap();
        crate::deck_undo::apply_reversal(&conn, deck.id, cursor, true).unwrap();
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().tags,
            ["No Gamechangers", "Meme"],
            "one Ctrl+Z puts the list back as it stood, spelling and order"
        );

        // **`Some(vec![])` clears.** Text `[]` is a value `coalesce` writes; only the absent
        // field is the NULL it reads as unchanged. The copy, so the journal above is left alone.
        let cleared = update_deck(&conn, copy.id, &patch(&[])).unwrap();
        assert!(cleared.tags.is_empty(), "the last tag can be taken off");
        assert_eq!(
            tag_rows(&conn, copy.id),
            vec![json!({
                "field": "tags", "from": ["meme", "No Gamechangers"], "to": []
            })],
            "and emptying the list is a change like any other"
        );
        // A list that tidies to nothing is the same empty list: no second row.
        update_deck(&conn, copy.id, &patch(&["  ", ""])).unwrap();
        assert_eq!(tag_rows(&conn, copy.id).len(), 1);
    }

    /// The deck's bracket, end to end: a new deck is on Auto, a patch moves it, an absent field
    /// leaves it, and `Some(0)` is a real answer that puts it back rather than a "leave it" the
    /// `coalesce` swallows.
    ///
    /// **That last assertion is the whole reason this column is `NOT NULL` with a sentinel**,
    /// and it is `the_default_category_round_trips_and_zero_really_means_auto`'s argument one
    /// column over: a nullable column would have spelled Auto as `None`, which is exactly what
    /// [`DeckPatch`]'s convention reads as *make no change* — so "back to Auto" would have
    /// needed a command of its own, [`set_folder`]'s price.
    #[test]
    fn the_bracket_round_trips_and_zero_really_means_auto() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Atraxa", "commander")).unwrap();
        assert_eq!(
            deck.bracket, AUTO_BRACKET,
            "a new deck has not been asked — the column's own DEFAULT 0, never a Rust fallback"
        );

        let set = |v: i64| {
            update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    bracket: Some(v),
                    ..Default::default()
                },
            )
            .unwrap()
        };

        assert_eq!(set(3).bracket, 3, "the readback is the write");
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().bracket,
            3,
            "…including through `DECK_SELECT`'s positional reads, which is where a column \
             added anywhere but the end goes wrong silently"
        );

        // Every other field is untouched by it, which is the `coalesce(?n, column)` contract —
        // and the fence against a mis-numbered `?` hole writing over the neighbour. The two
        // named here are the ones a mis-numbered hole would actually reach: `?14` is the last
        // in the list, and `default_category_id` and `game_key` are `?12` and `?13`.
        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert_eq!(after.bracket, 3, "an absent field means leave it");
        assert_eq!(after.name, "Atraxa");
        assert_eq!(after.default_category_id, AUTO_CATEGORY);
        assert_eq!(after.game_key, DEFAULT_GAME);

        assert_eq!(set(5).bracket, 5, "the top of the range is a real answer");
        assert_eq!(
            set(AUTO_BRACKET).bracket,
            AUTO_BRACKET,
            "and zero is a value, not an absence"
        );
    }

    /// A deck is born with all three theory marks on, which is what makes schema v38 and v39
    /// need no backfill: the columns' own `DEFAULT 1`, never a Rust fallback.
    ///
    /// **`create_deck` names none of the three columns in its INSERT and must not start to**,
    /// which is
    /// the sentence this asserts from the outside. `theory_enabled`'s absence is resolved in
    /// Rust because [`DeckInput`] can carry it; these three are not on that struct at all, so
    /// the
    /// DDL is the only thing that decides, and a Rust default beside it would be a second
    /// answer to one question.
    #[test]
    fn a_new_deck_draws_every_theory_mark() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        assert!(
            deck.theory_mark_exact && deck.theory_mark_name && deck.theory_mark_unplanned,
            "on for a new deck — the columns' own DEFAULT 1"
        );
        let read = read_deck(&conn, deck.id).unwrap().unwrap();
        assert!(
            read.theory_mark_exact && read.theory_mark_name && read.theory_mark_unplanned,
            "…including through `DECK_SELECT`'s positional reads, which is where a column \
             added anywhere but the end goes wrong silently"
        );
    }

    /// All three switches survive a write and a read, **independently**.
    ///
    /// A deck can draw any subset of the three marks, so all eight states are written and
    /// read back: the `coalesce(?n, column)` contract means a mis-numbered `?` hole writes over
    /// its neighbour, and three adjacent `INTEGER` columns holding a `bool` are exactly the set
    /// where that failure has nothing to make it visible. `(true, true, true)` is deliberately
    /// not
    /// first — it is the state a new deck is already in, so leading with it would let a set of
    /// holes that write nothing at all pass the first round.
    ///
    /// **The last state is all `false`** and it is left standing, which is the one a
    /// single ladder-shaped column could not have spelled: a reader who wants no theory mark at
    /// all has said something, and it is not the same
    /// as switching the theory list off.
    #[test]
    fn every_theory_mark_round_trips_independently() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        for (exact, named, unplanned) in [
            (false, true, true),
            (true, false, true),
            (true, true, false),
            (false, false, true),
            (false, true, false),
            (true, false, false),
            (true, true, true),
            (false, false, false),
        ] {
            let row = update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    theory_mark_exact: Some(exact),
                    theory_mark_name: Some(named),
                    theory_mark_unplanned: Some(unplanned),
                    ..Default::default()
                },
            )
            .unwrap();
            assert_eq!(
                (
                    row.theory_mark_exact,
                    row.theory_mark_name,
                    row.theory_mark_unplanned
                ),
                (exact, named, unplanned),
                "the readback is the write"
            );
            let read = read_deck(&conn, deck.id).unwrap().unwrap();
            assert_eq!(
                (
                    read.theory_mark_exact,
                    read.theory_mark_name,
                    read.theory_mark_unplanned
                ),
                (exact, named, unplanned),
                "…including through `DECK_SELECT`'s positional reads"
            );
        }

        // Each field alone, which is what "independently" costs to prove: a patch naming one
        // must leave the other two exactly where they were, and with all three bound in the
        // loop above a set of holes crossed over each other would have passed every round.
        let only_exact = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_exact: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(only_exact.theory_mark_exact);
        assert!(
            !only_exact.theory_mark_name,
            "an absent field means leave it, and this one was off"
        );
        assert!(
            !only_exact.theory_mark_unplanned,
            "…and so was the third, which is the one `?18` would have reached"
        );

        // And the newest field alone, which is the half the two lines above cannot cover: a
        // patch naming *only* `?18` is what catches a hole bound one short of the end.
        let only_unplanned = update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_unplanned: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(only_unplanned.theory_mark_unplanned);
        assert!(
            only_unplanned.theory_mark_exact && !only_unplanned.theory_mark_name,
            "the other two are exactly where the previous patch left them"
        );

        // Every other field is untouched by them, which is the `coalesce(?n, column)` contract
        // — and the fence against a mis-numbered hole writing over the neighbour. The three
        // named here are the ones a hole one out would actually reach: `?16`, `?17` and `?18`
        // are the last three in the list, and `game_key` and `bracket` are `?13` and `?14`.
        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert!(after.theory_mark_exact && !after.theory_mark_name && after.theory_mark_unplanned);
        assert_eq!(after.name, "Burn");
        assert_eq!(after.game_key, DEFAULT_GAME);
        assert_eq!(after.bracket, AUTO_BRACKET);
    }

    /// Each mark records its **own** history row, once per real change, and a patch that
    /// re-sends the value a field already holds records nothing.
    ///
    /// `the_x_group_switch_round_trips_and_is_recorded_once`'s job for the trio, with the one
    /// thing that test could not have: **all three fields move in one Save**, which is how the
    /// deck
    /// settings dialog actually sends them, and that press must land as **three** rows. One row
    /// saying "changed the theory marks" could be worded into none of the three decisions —
    /// which is
    /// `auditText.ts`'s problem and the reason the keys are three.
    ///
    /// The keys are asserted as literal `theoryMarkExact` / `theoryMarkName` /
    /// `theoryMarkUnplanned` strings, `xGroup`'s
    /// rule: `auditText.ts`'s `default` arm answers an unrecognised field with a sentence true
    /// of every deck edit, so a spelling that drifts reads as a bland line and never fails.
    #[test]
    fn each_theory_mark_records_its_own_history_row_once() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();

        // One Save moving all three, which is three rows and not one.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_exact: Some(false),
                theory_mark_name: Some(false),
                theory_mark_unplanned: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        // A repeat of the same answer, which is no change and therefore no row.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_exact: Some(false),
                theory_mark_name: Some(false),
                theory_mark_unplanned: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        // And one field alone back on, which is one row naming only that field.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_name: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        // The newest field alone, same shape — the row that says v39's key reaches the drawer
        // under its own name rather than under one of its neighbours'.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_unplanned: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let words: Vec<serde_json::Value> = crate::deck_audit::list(&conn, deck.id, 20)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .filter(|p: &serde_json::Value| {
                p["field"] == "theoryMarkExact"
                    || p["field"] == "theoryMarkName"
                    || p["field"] == "theoryMarkUnplanned"
            })
            .collect();
        assert_eq!(
            words,
            vec![
                json!({ "field": "theoryMarkUnplanned", "from": false, "to": true }),
                json!({ "field": "theoryMarkName", "from": false, "to": true }),
                json!({ "field": "theoryMarkUnplanned", "from": true, "to": false }),
                json!({ "field": "theoryMarkName", "from": true, "to": false }),
                json!({ "field": "theoryMarkExact", "from": true, "to": false }),
            ],
            "newest first: one Save moving all three is three rows, the repeat is none, \
             and each single-field Save names only its own field"
        );
    }

    /// Ctrl+Z puts all three marks back, which is what putting them on
    /// [`crate::deck_undo`]'s `DECK_FIELDS` buys.
    ///
    /// **All three moved in one press, and all three come back.** A list carrying only two
    /// would
    /// restore part of one Save — worse than restoring none of it, because the drawer would
    /// still name the change it had not undone.
    #[test]
    fn undo_puts_every_theory_mark_back() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_exact: Some(false),
                theory_mark_name: Some(false),
                theory_mark_unplanned: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        let moved = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (
                moved.theory_mark_exact,
                moved.theory_mark_name,
                moved.theory_mark_unplanned
            ),
            (false, false, false)
        );

        // `apply_reversal` itself rather than a second implementation of the cursor walk, which
        // is `deck_undo`'s own test helper's argument: this is the path Ctrl+Z takes.
        let cursor = crate::deck_undo::next_undo(&conn, deck.id)
            .unwrap()
            .unwrap();
        crate::deck_undo::apply_reversal(&conn, deck.id, cursor, true).unwrap();

        let back = read_deck(&conn, deck.id).unwrap().unwrap();
        assert_eq!(
            (
                back.theory_mark_exact,
                back.theory_mark_name,
                back.theory_mark_unplanned
            ),
            (true, true, true),
            "one press moved all three, so one Ctrl+Z has to move all three back"
        );
    }

    /// A copy inherits all three marks, `separate_x_group`'s and `bracket`'s rule and not the
    /// three
    /// `last_*` columns': these are answers *about the deck*, not about how the reader was
    /// looking at it a moment ago.
    ///
    /// **All three switched off on the source, which is the only setting that can fail.** The
    /// columns are `DEFAULT 1`, so a `duplicate_deck` that named none of them would answer
    /// `true`
    /// for all three and a test written over an all-on source would pass against exactly the
    /// bug it
    /// was for.
    #[test]
    fn a_duplicate_inherits_every_theory_mark() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                theory_mark_exact: Some(false),
                theory_mark_name: Some(false),
                theory_mark_unplanned: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(
            (
                copy.theory_mark_exact,
                copy.theory_mark_name,
                copy.theory_mark_unplanned
            ),
            (false, false, false),
            "the copy wears the source's marks, not the column defaults"
        );
    }

    /// The fence the DDL deliberately does not hold: `decks.bracket` carries no CHECK — not
    /// because `ALTER TABLE … ADD COLUMN` cannot add one, which v19's `deck_cards.finish`
    /// disproves, but because a command parameter reaches it and [`BAD_BRACKET`] can name the
    /// legal answers where `CHECK constraint failed` names only the constraint.
    ///
    /// **Both ends and both edges**, because an off-by-one at either would be invisible to a
    /// test that only tried `6`: `0` and `5` are inside and `-1` and `6` are not, so a
    /// `1..=5` or a `0..=6` fails here rather than in the field.
    ///
    /// **And a refusal writes nothing**, which is the half a "does it return an error" test
    /// misses. [`valid_bracket`] runs before the transaction opens, so a bad number cannot
    /// leave the deck's `updated_at` moved or a history row behind it.
    #[test]
    fn update_deck_refuses_a_bracket_outside_the_five() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Atraxa", "commander")).unwrap();
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                bracket: Some(2),
                ..Default::default()
            },
        )
        .unwrap();

        for bad in [-1, 6, 99] {
            assert_eq!(
                update_deck(
                    &conn,
                    deck.id,
                    &DeckPatch {
                        bracket: Some(bad),
                        ..Default::default()
                    },
                )
                .unwrap_err(),
                BAD_BRACKET,
                "{bad} is not a bracket, and the refusal is a sentence"
            );
        }
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().bracket,
            2,
            "a refused patch changed nothing"
        );

        for good in [AUTO_BRACKET, 1, 5] {
            assert_eq!(
                update_deck(
                    &conn,
                    deck.id,
                    &DeckPatch {
                        bracket: Some(good),
                        ..Default::default()
                    },
                )
                .unwrap()
                .bracket,
                good,
                "{good} is a bracket"
            );
        }
    }

    /// One history row per press, worded by the number rather than a name, and none at all for
    /// a patch that re-sends the value the deck already has — [`update_deck`]'s rule, asserted
    /// here because the field is new.
    #[test]
    fn a_bracket_change_is_recorded_once_and_a_repeat_is_not() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Atraxa", "commander")).unwrap();
        let set = |v: i64| {
            update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    bracket: Some(v),
                    ..Default::default()
                },
            )
            .unwrap();
        };
        set(4);
        set(4); // the no-op
        set(AUTO_BRACKET);

        let words: Vec<serde_json::Value> = crate::deck_audit::list(&conn, deck.id, 10)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .filter(|p: &serde_json::Value| p["field"] == "bracket")
            .collect();
        assert_eq!(
            words,
            vec![
                json!({ "field": "bracket", "from": 4, "to": 0 }),
                json!({ "field": "bracket", "from": 0, "to": 4 }),
            ],
            "newest first, two presses, and the repeat between them recorded nothing"
        );
    }

    /// A copy is the same deck's bracket. It is an answer *about the deck*, the way
    /// `separate_x_group` is — not a note about how the reader was looking at it a moment ago —
    /// so it travels where `archived` is reset.
    #[test]
    fn a_duplicate_keeps_the_bracket() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Atraxa", "commander")).unwrap();
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                bracket: Some(4),
                archived: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(copy.bracket, 4, "what the deck *is* comes across");
        assert!(!copy.archived, "what state it is in does not");
    }

    /// The deck's default pile, end to end: a new deck is on Auto, a patch moves it, an absent
    /// field leaves it, and `Some(0)` is a real answer that puts it back rather than a "leave
    /// it" the `coalesce` swallows.
    ///
    /// **That last assertion is the whole reason this column is `NOT NULL` with a sentinel.** A
    /// nullable one would have spelled Auto as `None`, which is exactly what [`DeckPatch`]'s
    /// convention reads as *make no change* — so "back to Auto" would have needed a command of
    /// its own, `set_folder`'s price. Zero costs nothing and cannot collide: rowids start at 1.
    #[test]
    fn the_default_category_round_trips_and_zero_really_means_auto() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        assert_eq!(
            deck.default_category_id, AUTO_CATEGORY,
            "a new deck files by what the card does — the column's own DEFAULT 0"
        );

        let set = |v: i64| {
            update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    default_category_id: Some(v),
                    ..Default::default()
                },
            )
            .unwrap()
        };

        assert_eq!(
            set(main).default_category_id,
            main,
            "the readback is the write"
        );
        assert_eq!(
            read_deck(&conn, deck.id)
                .unwrap()
                .unwrap()
                .default_category_id,
            main,
            "…including through `DECK_SELECT`'s positional reads, which is where a column \
             added anywhere but the end goes wrong silently"
        );

        let after = update_deck(&conn, deck.id, &DeckPatch::default()).unwrap();
        assert_eq!(
            after.default_category_id, main,
            "an absent field means leave it"
        );
        assert_eq!(after.name, "Burn", "and touches no neighbour");

        assert_eq!(
            set(AUTO_CATEGORY).default_category_id,
            AUTO_CATEGORY,
            "zero is a value, not an absence"
        );
    }

    /// The fence the DDL cannot hold: no foreign key names this column, so "a deck's default
    /// pile is a pile of *that* deck" lives in [`category_of_deck`] — the same two sentences
    /// every card write answers, because "gone" and "not yours" are different things to tell a
    /// stale editor.
    #[test]
    fn the_default_category_must_be_a_pile_of_this_deck() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let other = create_deck(&conn, &input("Elves", "modern")).unwrap();
        let theirs = main_of(&conn, other.id);

        let refuse = |v: i64| {
            update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    default_category_id: Some(v),
                    ..Default::default()
                },
            )
            .unwrap_err()
        };

        assert_eq!(refuse(theirs), crate::deck_meta::CATEGORY_WRONG_DECK);
        assert_eq!(refuse(404_040), crate::deck_meta::CATEGORY_GONE);
        assert_eq!(
            read_deck(&conn, deck.id)
                .unwrap()
                .unwrap()
                .default_category_id,
            AUTO_CATEGORY,
            "and neither refusal wrote anything"
        );
    }

    /// The history says the pile's **name**, and Auto is `null` on both sides.
    ///
    /// A bare category id in a `to` is a number no reader can resolve once the pile has been
    /// renamed or deleted, and this drawer is read months later — `record_filed`'s reasoning for
    /// resolving a folder to its path, applied to the one other column that points at a row with
    /// a name of its own.
    #[test]
    fn the_default_category_history_names_the_pile() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let main_name: String = conn
            .query_row(
                "SELECT name FROM deck_categories WHERE id = ?1",
                params![main],
                |r| r.get(0),
            )
            .unwrap();

        for v in [main, main, AUTO_CATEGORY] {
            update_deck(
                &conn,
                deck.id,
                &DeckPatch {
                    default_category_id: Some(v),
                    ..Default::default()
                },
            )
            .unwrap();
        }

        let words: Vec<serde_json::Value> = crate::deck_audit::list(&conn, deck.id, 10)
            .unwrap()
            .iter()
            .filter(|r| r.kind == crate::deck_audit::DECK)
            .map(|r| serde_json::from_str(&r.payload).unwrap())
            .filter(|p: &serde_json::Value| p["field"] == "defaultCategory")
            .collect();
        assert_eq!(
            words,
            vec![
                json!({ "field": "defaultCategory", "from": main_name, "to": null }),
                json!({ "field": "defaultCategory", "from": null, "to": main_name }),
            ],
            "newest first, two moves, and the patch repeating the value recorded nothing"
        );
    }

    /// Deleting the pile a deck files by puts that deck back on Auto — the clean-up an
    /// `ON DELETE SET NULL` would do for free on a nullable column, and one of the two sites
    /// that pay for the sentinel.
    ///
    /// **The cost of leaving it undone is not cosmetic**: `deck_cards.category_id` carries a real
    /// foreign key, so the next unfiled add would be written at an id with no pile behind it and
    /// refused — on a deck whose settings still read the deleted name.
    #[test]
    fn deleting_the_default_pile_puts_the_deck_back_on_auto() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let pile = crate::deck_meta::create_category(&conn, deck.id, LIVE, "Removal")
            .unwrap()
            .id;
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                default_category_id: Some(pile),
                ..Default::default()
            },
        )
        .unwrap();

        crate::deck_meta::delete_category(&conn, pile, None).unwrap();

        assert_eq!(
            read_deck(&conn, deck.id)
                .unwrap()
                .unwrap()
                .default_category_id,
            AUTO_CATEGORY
        );
    }

    /// A copy files where its original filed — into **its own** pile of that name, never the
    /// original's row. The number is a `deck_categories.id`, and the copy's categories are new
    /// rows, so this is `deck_cards`' remap applied to the one `decks` column that needs it.
    ///
    /// Getting it wrong is quiet: nothing breaks, and every add made in the duplicate lands in a
    /// column of a deck the reader is not looking at.
    #[test]
    fn a_duplicate_files_into_its_own_copy_of_the_default_pile() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let pile = crate::deck_meta::create_category(&conn, deck.id, LIVE, "Removal")
            .unwrap()
            .id;
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                default_category_id: Some(pile),
                ..Default::default()
            },
        )
        .unwrap();

        let copy = duplicate_deck(&conn, deck.id).unwrap();

        assert_ne!(
            copy.default_category_id, pile,
            "never the original's row — that is the failure the id maps exist to prevent"
        );
        let (owner, name): (i64, String) = conn
            .query_row(
                "SELECT deck_id, name FROM deck_categories WHERE id = ?1",
                params![copy.default_category_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((owner, name.as_str()), (copy.id, "Removal"));

        // And a source on Auto stays on Auto, because zero is in no map.
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                default_category_id: Some(AUTO_CATEGORY),
                ..Default::default()
            },
        )
        .unwrap();
        let plain = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(plain.default_category_id, AUTO_CATEGORY);
    }

    /// **The whole point of the narrowing.** The group holds an M10 Bolt and the list names the
    /// LEA one, so the deck is honestly short of the card it actually lists — and
    /// `deck_pull_plan` can now offer to fill exactly the hole the editor draws, which is the
    /// disagreement this replaced.
    ///
    /// This stood as `a_deck_owns_what_its_own_group_holds_across_printings` until 2026-09-07
    /// and asserted the opposite, on the allocator's "a Bolt is a Bolt". It is the same fixture
    /// with the answer inverted, kept here rather than deleted so the change is a line in the
    /// suite rather than a test that quietly went missing.
    #[test]
    fn a_different_printing_of_the_same_card_is_not_owned() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        file_into_group(&conn, deck.id, "bolt-m10", 4);

        assert_eq!(
            owned_of(&conn, deck.id, "bolt-lea", main),
            0,
            "an M10 copy fills no LEA line — the pull cannot move it, so the count must not \
             claim it"
        );
        assert_eq!(
            owned_by_printing(&conn, deck.id)
                .unwrap()
                .get(&("bolt-m10".to_owned(), "nonfoil".to_owned())),
            Some(&4),
            "the map still says where the copies are; it is the key that no longer matches"
        );
    }

    /// The same rule one axis over. `bolt-m10` is the printing `seeded()` sells in both.
    #[test]
    fn a_different_finish_of_the_same_printing_is_not_owned() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);
        file_into_group(&conn, deck.id, "bolt-m10", 2);

        assert_eq!(owned_of(&conn, deck.id, "bolt-m10", main), 0);
    }

    /// And the case that must keep working: the deck row's `NULL` finish is the collection
    /// row's `'nonfoil'` on a printing sold in it — Alpha printed no foils — which is the whole of
    /// the translation between the two tables everywhere but a printing sold in one other finish
    /// (the foil-only block at the foot of this module).
    #[test]
    fn the_exact_printing_and_finish_is_owned() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        file_into_group(&conn, deck.id, "bolt-lea", 3);

        assert_eq!(owned_of(&conn, deck.id, "bolt-lea", main), 3);
    }

    /// A foil line filled by foil copies — the other half of the translation, and the one a
    /// `coalesce` written the wrong way round would break silently.
    #[test]
    fn a_foil_line_is_filled_by_foil_copies() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);
        file_finish_into_group(&conn, deck.id, "bolt-m10", "foil", 2);

        assert_eq!(owned_of(&conn, deck.id, "bolt-m10", main), 2);
    }

    /// **An orphaned printing now counts, where it used to read 0.** `owned_by_oracle` needed an
    /// INNER `JOIN cards` to learn a row's oracle id, so a row whose printing had left the
    /// database was dropped from the map until the next sync gave it its identity back. At this
    /// grain there is nothing to look up.
    #[test]
    fn an_orphaned_printing_now_counts() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-jp", main, 1);
        file_into_group(&conn, deck.id, "bolt-jp", 1);
        conn.execute("DELETE FROM cards WHERE id = 'bolt-jp'", [])
            .unwrap();

        assert_eq!(owned_of(&conn, deck.id, "bolt-jp", main), 1);
    }

    /// Custody, not a claim: a copy sitting in **another** deck's group is that deck's, and no
    /// arithmetic anywhere lets this one count it. The old ledger could overlap two decks on
    /// one row; a placement cannot, which is the whole of what changed at v25.
    #[test]
    fn another_decks_group_is_not_this_decks_owned() {
        let conn = seeded();
        let a = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let b = create_deck(&conn, &input("Storm", "modern")).unwrap();
        add(&conn, a.id, "bolt-lea", main_of(&conn, a.id), 1);
        file_into_group(&conn, b.id, "bolt-lea", 1);

        assert!(owned_by_printing(&conn, a.id).unwrap().is_empty());
    }

    /// **The copies in the group are the deck's, and the binder is not decremented to say so** —
    /// because there is nothing left to decrement. The rows *are* in the deck: they carry its
    /// folder id and the collection's own reads exclude them, which is the whole of spec §6's
    /// non-destructive model restated as custody.
    ///
    /// **The `sum(e.quantity)` in [`owned_by_printing`] is what this is for, and it takes two
    /// rows at one grain key to exercise it.** The fixture was two *printings* until 2026-09-07,
    /// which summed under the oracle grain and does not under this one — each printing answers
    /// its own line now, so a re-point that merely gave the M10 row a deck line of its own would
    /// have left the sum unexercised and the test's name claiming otherwise. So the pair that
    /// sums is two rows of the **same** `(card_id, finish)` differing only in `condition`: the
    /// grain's third term, which the map deliberately does not carry, so a played copy and a
    /// beaten one are two `collection_entries` rows and one number to the deck. The M10 row
    /// stays as the other half of the story — a second printing that does **not** join the sum.
    #[test]
    fn a_deck_reads_owned_from_every_row_in_its_group() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-m10", main, 1);
        let nm = file_into_group(&conn, deck.id, "bolt-lea", 2);
        // Spelled out rather than through [`file_into_group`], because `condition` is the one
        // axis that helper cannot vary and it is the whole point of this fixture: same printing,
        // same finish, a second row only because the cardboard is in a different state.
        let lp = crate::collection::add_entry(
            &conn,
            &crate::collection::EntryInput {
                card_id: "bolt-lea".to_owned(),
                finish: "nonfoil".to_owned(),
                condition: Some("LP".to_owned()),
                quantity: 1,
                ..Default::default()
            },
        )
        .unwrap()
        .id;
        let lp = crate::collection_folders::refile_entry(&conn, lp, Some(group_of(&conn, deck.id)))
            .unwrap()
            .id;
        let m10 = file_into_group(&conn, deck.id, "bolt-m10", 1);
        assert_ne!(nm, lp, "two rows, or this test sums nothing");

        let detail = get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap();
        let row = card_row(&detail, "bolt-lea", main);
        assert_eq!(
            (row.quantity, row.owned_quantity),
            (4, 3),
            "3 of 4 — the NM row and the LP row are one line's copies"
        );
        let row = card_row(&detail, "bolt-m10", main);
        assert_eq!(
            (row.quantity, row.owned_quantity),
            (1, 1),
            "and the other printing answers its own line and joins no sum"
        );

        let held: Vec<(i64, i64)> = conn
            .prepare("SELECT id, quantity FROM collection_entries ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            held,
            vec![(nm, 2), (lp, 1), (m10, 1)],
            "and the rows are untouched — filing a card is not spending it"
        );
    }

    /// **Rule 3: the pool is scarce, shared, and handed out in the read's order.** One printing
    /// in two piles of one live list is two rows drawing on one set of copies — the group holds
    /// three and the two lines want four between them — so the question is not only *how many*
    /// but *which row gets them*, and the answer must be a property of the read rather than of
    /// however a view chose to display the list. It is [`read_deck_cards`]' `ORDER BY
    /// cat.sort_order, cat.id, dc.name, dc.id`, and `deck_meta::create_category` stamps
    /// `max(sort_order) + 1`, so the pile made **first** is served first.
    ///
    /// Spec §5 named this case and nothing tested it. It was merely true before 2026-09-07 and it
    /// is load-bearing now: at the exact grain a printing short in two piles is the shape the
    /// pull dialog has to agree with line by line, so a walk that handed the copies out in some
    /// other order would draw two rows that add up correctly and are individually wrong.
    ///
    /// **The asserted split is 2/1 rather than all-or-nothing on purpose**: a reversed walk
    /// answers 1/2, which totals the same three copies and would pass any assertion written on
    /// the sum.
    #[test]
    fn one_printing_in_two_piles_shares_one_pool_in_read_order() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let first = crate::deck_meta::create_category(&conn, deck.id, LIVE, "Burn spells")
            .unwrap()
            .id;
        let second = crate::deck_meta::create_category(&conn, deck.id, LIVE, "Flex slots")
            .unwrap()
            .id;
        add(&conn, deck.id, "bolt-lea", first, 2);
        add(&conn, deck.id, "bolt-lea", second, 2);
        file_into_group(&conn, deck.id, "bolt-lea", 3);

        let detail = get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap();
        let at = |category_id: i64| {
            detail
                .cards
                .iter()
                .position(|r| r.card_id == "bolt-lea" && r.category_id == category_id)
                .unwrap()
        };
        assert!(
            at(first) < at(second),
            "the fixture must put `Burn spells` first in the READ or this proves nothing about \
             order — `create_category` stamps the next `sort_order`, so the pile made first is"
        );

        assert_eq!(
            card_row(&detail, "bolt-lea", first).owned_quantity,
            2,
            "the pile the read reaches first takes what it can from the pool"
        );
        assert_eq!(
            card_row(&detail, "bolt-lea", second).owned_quantity,
            1,
            "and the pile behind it gets the one copy left, not two of its own"
        );
    }

    /// **Rule 1, and the whole of what the `maybe` zone used to be.** `is_active` is the only
    /// thing this asks: a category of the user's own that they switch off stops being handed
    /// the copies the deck holds, and a Maybeboard they switch **on** starts. Nothing anywhere
    /// reads the word `maybe` to decide it.
    ///
    /// The two halves matter equally. The first is the bug a leftover `zone <> 'maybe'` would
    /// hide — it would look correct until the day a user deactivated a category of their own.
    /// The second is the bug the *fix* could introduce: excluding the `maybe` **kind** as
    /// well as inactive categories would be a special case nobody could switch off.
    #[test]
    fn an_inactive_category_is_handed_nothing_and_a_named_one_is() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let mine = crate::deck_meta::create_category(&conn, deck.id, LIVE, "Flex slots").unwrap();
        let scratch = kind_of(&conn, deck.id, "maybe");
        file_into_group(&conn, deck.id, "bolt-lea", 4);

        add(&conn, deck.id, "bolt-lea", mine.id, 2);
        assert_eq!(
            owned_of(&conn, deck.id, "bolt-lea", mine.id),
            2,
            "a category the user made is active, so it is served"
        );

        crate::deck_meta::set_category_active(&conn, mine.id, false).unwrap();
        assert_eq!(
            owned_of(&conn, deck.id, "bolt-lea", mine.id),
            0,
            "switched off, it is served nothing — and no kind check could have known that"
        );

        // The other direction: the Maybeboard is only special because it is seeded off.
        crate::deck_meta::set_category_active(&conn, scratch, true).unwrap();
        add(&conn, deck.id, "bolt-lea", scratch, 1);
        assert_eq!(
            owned_of(&conn, deck.id, "bolt-lea", scratch),
            1,
            "a Maybeboard the user switched ON is served like any other category"
        );
    }

    /// One theory row of the plan, added to the plan's pile standing for the live pile
    /// `category_id` names ([`plan_pile`]).
    ///
    /// Spelled once because the seven tests below all want the same three lines of `add_card`
    /// with `THEORY` in the sixth slot, and the argument that actually varies between them is
    /// where the *cardboard* is rather than how the row was written. The live pile is mapped
    /// here rather than at each call site because since user schema v53 the plan keeps piles of
    /// its own, and a predefined zone's copy keeps the zone's `is_active` — so the plan's
    /// Maybeboard is seeded off exactly as the live one is.
    fn plan(conn: &Connection, deck_id: i64, card_id: &str, category_id: i64, quantity: i64) {
        add_card(
            conn,
            deck_id,
            card_id,
            Some(plan_pile(conn, deck_id, category_id)),
            None,
            THEORY,
            None,
            quantity,
        )
        .unwrap();
    }

    /// [`owned_of`] read of the **plan** rather than of the sleeved deck — the number the Theory
    /// tab's `N of M missing` band subtracts. `category_id` is the live pile [`plan`] was given,
    /// read back through the same [`plan_pile`] mapping.
    fn plan_owned_of(conn: &Connection, deck_id: i64, card_id: &str, category_id: i64) -> i64 {
        let detail = get_deck(conn, deck_id, THEORY, ANY_MARKET)
            .unwrap()
            .unwrap();
        card_row(&detail, card_id, plan_pile(conn, deck_id, category_id)).owned_quantity
    }

    /// **Rule 2, rewritten on 2026-09-09**
    /// ([#435](https://github.com/Msgaihede/mtg-grimoire/issues/435)). It read *a plan holds
    /// nothing, so every theory row is served nothing* — which put `100 of 100 missing` under a
    /// deck whose cards were mostly sitting in its own box. A plan is a list of cardboard the
    /// reader means to have, so what it is short of is what they **have not got**, not what they
    /// have not filed yet: it counts the deck's own group *and* every copy free to be moved into
    /// it.
    ///
    /// The two halves in one test because the whole point is that they are one pool: the box and
    /// the binder answer the same plan.
    #[test]
    fn a_plan_counts_the_copies_it_could_be_built_from() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        plan(&conn, deck.id, "bolt-lea", main, 4);

        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            0,
            "nothing owned anywhere: the plan is short of all four"
        );

        file_into_group(&conn, deck.id, "bolt-lea", 1);
        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            1,
            "a copy in the deck's own box counts — this is the whole of issue #435"
        );

        // `own` files at the root, which is where an unsorted collection lives.
        own(&conn, "bolt-lea", 2);
        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            3,
            "and a loose copy in the binder counts too: it is one the reader has"
        );
    }

    /// **The live list did not move, and this is the fence on that.** The reader's ruling was
    /// that an actual deck goes on counting exactly as it did — the cardboard in its own box and
    /// nothing else — so the binder copy the plan above happily counted must leave a *live* row
    /// still reading short. Without this, the obvious "just widen the pool" mistake passes every
    /// other test in this block.
    #[test]
    fn the_live_list_still_counts_only_the_deck_s_own_box() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        plan(&conn, deck.id, "bolt-lea", main, 4);

        // The box first and the binder second, which is not stylistic: `file_into_group` writes
        // through `add_entry`, and `COLLECTION_GRAIN` ends `coalesce(folder_id, 0)` — so a root
        // row written *first* is one this would fold into and then carry into the group whole.
        file_into_group(&conn, deck.id, "bolt-lea", 1);
        own(&conn, "bolt-lea", 3);

        assert_eq!(
            owned_of(&conn, deck.id, "bolt-lea", main),
            1,
            "one filed into the box is the deck's; the three loose ones are not, whatever the \
             plan beside them says — `Pull from collection` is the press that changes that"
        );
        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            4,
            "and the two lists disagree on purpose: the plan counts all four"
        );
    }

    /// **The half of the old rule that survives, and the reason the pool is a *scope* rather than
    /// "the whole collection".** A copy sleeved into somebody else's deck is spoken for; a plan
    /// that counted it would tell the reader they were nearly there while the cardboard is in a
    /// box they would have to take apart.
    #[test]
    fn a_plan_does_not_count_another_deck_s_copies() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let other = create_deck(&conn, &input("Storm", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        plan(&conn, deck.id, "bolt-lea", main, 4);

        file_into_group(&conn, other.id, "bolt-lea", 4);
        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            0,
            "every copy is in Storm's box: this plan is short of all four"
        );

        // And the same four, moved home, are the plan's.
        let entry = conn
            .query_row(
                "SELECT id FROM collection_entries WHERE card_id = 'bolt-lea'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .unwrap();
        crate::collection_folders::refile_entry(&conn, entry, Some(group_of(&conn, deck.id)))
            .unwrap();
        assert_eq!(plan_owned_of(&conn, deck.id, "bolt-lea", main), 4);
    }

    /// **A drawer the reader set aside is not a drawer a plan may spend**, and the lock is the
    /// **effective** one — a subfolder of a display case is set aside too. Both arms here,
    /// because the recursive half is the one a hand-written `locked <> 0` term would miss while
    /// passing the first assertion.
    #[test]
    fn a_plan_does_not_count_a_drawer_the_reader_set_aside() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        plan(&conn, deck.id, "bolt-lea", main, 4);

        let case = crate::collection_folders::create_folder(&conn, None, "Display case").unwrap();
        let shelf =
            crate::collection_folders::create_folder(&conn, Some(case.id), "Top shelf").unwrap();
        let in_case = own(&conn, "bolt-lea", 1);
        let on_shelf = own(&conn, "bolt-lea", 1);
        crate::collection_folders::refile_entry(&conn, in_case, Some(case.id)).unwrap();
        crate::collection_folders::refile_entry(&conn, on_shelf, Some(shelf.id)).unwrap();

        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            2,
            "unlocked, a binder of the reader's own is theirs to build from"
        );

        crate::collection_folders::set_folder_locked(&conn, case.id, true).unwrap();
        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            0,
            "locked, both go — the subfolder by inheritance, which is the arm that gets missed"
        );
    }

    /// **`Recently removed` stays on the reader's desk**, which is the same answer
    /// `deck_theory`'s `OWNED_SPARE_SQL` and `collection::scope` already give: a card that left a
    /// deck without leaving the database is one the reader is holding and can file anywhere.
    #[test]
    fn a_plan_counts_a_copy_in_the_holding_area() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        plan(&conn, deck.id, "bolt-lea", main, 2);

        let removed: i64 = conn
            .query_row(
                "SELECT id FROM collection_folders WHERE kind = 'removed'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let entry = own(&conn, "bolt-lea", 2);
        crate::collection_folders::refile_entry(&conn, entry, Some(removed)).unwrap();

        assert_eq!(plan_owned_of(&conn, deck.id, "bolt-lea", main), 2);
    }

    /// **The one arm `attribute_owned` still has, read on the theory side.** A switched-off pile
    /// counts toward nothing anywhere in the app, and widening the pool did not make it an
    /// exception — nor may it take from the pool and leave the piles that *are* the plan short.
    #[test]
    fn an_inactive_theory_pile_is_still_handed_nothing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let scratch =
            crate::deck_meta::category_for_name(&conn, deck.id, LIVE, "Maybeboard").unwrap();
        own(&conn, "bolt-lea", 4);
        plan(&conn, deck.id, "bolt-lea", scratch, 4);
        plan(&conn, deck.id, "bolt-lea", main, 4);

        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", scratch),
            0,
            "the Maybeboard is seeded off, so it is served nothing"
        );
        assert_eq!(
            plan_owned_of(&conn, deck.id, "bolt-lea", main),
            4,
            "and it took nothing out of the pool on its way past"
        );
    }

    /// **The pool is scarce across the plan's own piles**, exactly as it is across the live
    /// deck's — one binder copy covers one row, never two. The walk is unchanged; this pins that
    /// the wider pool did not quietly become a per-row lookup.
    #[test]
    fn the_plan_s_pool_is_scarce_across_its_own_piles() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = crate::deck_meta::category_for_name(&conn, deck.id, LIVE, "Sideboard").unwrap();
        own(&conn, "bolt-lea", 3);
        plan(&conn, deck.id, "bolt-lea", main, 2);
        plan(&conn, deck.id, "bolt-lea", side, 2);

        let in_main = plan_owned_of(&conn, deck.id, "bolt-lea", main);
        let in_side = plan_owned_of(&conn, deck.id, "bolt-lea", side);
        assert_eq!(
            in_main + in_side,
            3,
            "three copies, four wanted: one pool between the two piles, not three each"
        );
        // Which pile is served first is `read_deck_cards`' `ORDER BY cat.sort_order, cat.id`, and
        // here that is the **Sideboard** — the plan's copies keep their live piles' `sort_order`,
        // and the live Sideboard is one of the four piles `create_deck` seeds, where `main_of`
        // creates `Main deck` on first ask, after them. Asserted rather than left to the sum
        // above, because "the first row down the page takes it" is the property that makes the
        // answer deterministic at all.
        assert_eq!((in_side, in_main), (2, 1));
    }

    /// **The read follows the group's row, because there is nothing else it could follow.**
    /// Until schema v25 this test was about a *clamp*: a claim of 4 against an entry the reader
    /// had since stepped to 1 read 1, because a claim could out-live the row it was made
    /// against. Custody cannot, so the number is simply read — and the two halves that mattered
    /// still do: a row stepped down says so, and a row taken to zero is **deleted** (v24's
    /// rule) and holds nothing at all.
    ///
    /// **The row is changed by statement, not by `collection::set_quantity`**, which refuses a
    /// row in a deck's group since issue #1537 (`ENTRY_IN_A_DECK`) — asserted first, because the
    /// reader's stepper is exactly what must not move a deck's copies behind its back. What is
    /// left to pin is the read: whatever moves the group's row, the deck follows it.
    #[test]
    fn owned_quantity_follows_the_group_row_down_to_zero() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        let entry = file_into_group(&conn, deck.id, "bolt-lea", 4);
        assert_eq!(owned_of(&conn, deck.id, "bolt-lea", main), 4);

        assert_eq!(
            crate::collection::set_quantity(&conn, entry, 1).unwrap_err(),
            crate::collection_folders::ENTRY_IN_A_DECK,
            "the reader's stepper is fenced off a deck's copies"
        );
        assert_eq!(owned_of(&conn, deck.id, "bolt-lea", main), 4);

        conn.execute(
            "UPDATE collection_entries SET quantity = 1 WHERE id = ?1",
            params![entry],
        )
        .unwrap();
        assert_eq!(
            owned_of(&conn, deck.id, "bolt-lea", main),
            1,
            "a shrunken row is a shrunken deck, with no write to the deck at all"
        );

        conn.execute(
            "DELETE FROM collection_entries WHERE id = ?1",
            params![entry],
        )
        .unwrap();
        assert_eq!(owned_of(&conn, deck.id, "bolt-lea", main), 0);
        assert_eq!(
            count(&conn, "collection_entries"),
            0,
            "and the row went with the copies"
        );
    }

    /// The state the exact grain creates and this function exists to prevent: a printing sitting
    /// in the group that the list does not name. It leaves for `Recently removed`, which
    /// `CANDIDATE_SQL` ranks **second** — so the next press of the import offers it back.
    #[test]
    fn the_sweep_evicts_a_printing_the_list_does_not_name() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        file_into_group(&conn, deck.id, "bolt-m10", 2);

        release_unclaimed_copies(&conn, deck.id, LIVE).unwrap();

        let group = group_of(&conn, deck.id);
        assert_eq!(folder_copies(&conn, group, "bolt-m10"), 0);
        assert_eq!(folder_copies(&conn, removed_group(&conn), "bolt-m10"), 2);
    }

    /// A row of 4 against a line of 2 is 2 claimed and 2 surplus. `idx_collection_grain` is
    /// UNIQUE with `folder_id` in it, so this cannot be a folder swap: the row is split.
    #[test]
    fn the_sweep_splits_a_partly_claimed_row() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 2);
        file_into_group(&conn, deck.id, "bolt-lea", 4);

        release_unclaimed_copies(&conn, deck.id, LIVE).unwrap();

        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-lea"),
            2
        );
        assert_eq!(folder_copies(&conn, removed_group(&conn), "bolt-lea"), 2);
    }

    /// The finish axis, which the printing test above cannot reach: the list names the foil and
    /// the group holds the regular copy.
    #[test]
    fn the_sweep_evicts_a_finish_the_list_does_not_name() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);
        file_into_group(&conn, deck.id, "bolt-m10", 2);

        release_unclaimed_copies(&conn, deck.id, LIVE).unwrap();

        let group = group_of(&conn, deck.id);
        assert_eq!(folder_copies_of(&conn, group, "bolt-m10", "nonfoil"), 0);
        assert_eq!(
            folder_copies_of(&conn, removed_group(&conn), "bolt-m10", "nonfoil"),
            2
        );
    }

    /// **Custody follows what the list NAMES; the switch decides only what is counted.** A sweep
    /// that read an inactive pile as claiming nothing would turn a display toggle into a press
    /// that moves cardboard out of the reader's deck — the one way this function can be
    /// destructive, so it is pinned here rather than left to the reviewer.
    #[test]
    fn the_sweep_spares_a_switched_off_pile() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "bolt-lea", side, 3);
        file_into_group(&conn, deck.id, "bolt-lea", 3);
        crate::deck_meta::set_category_active(&conn, side, false).unwrap();
        assert_eq!(
            owned_of(&conn, deck.id, "bolt-lea", side),
            0,
            "the fixture is the switched-off case or this proves nothing"
        );

        release_unclaimed_copies(&conn, deck.id, LIVE).unwrap();

        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-lea"),
            3,
            "a switched-off pile still names its cards, so the deck still holds them"
        );
    }

    /// A plan holds no cards, so `theory` is a loop that never runs — `release_live_copies`'
    /// shape, and the reason the guard is inside this function rather than in its two callers.
    #[test]
    fn the_sweep_is_a_loop_that_never_runs_for_theory() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 1);
        file_into_group(&conn, deck.id, "bolt-m10", 1);

        release_unclaimed_copies(&conn, deck.id, THEORY).unwrap();

        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck.id), "bolt-m10"),
            1
        );
    }

    /// The plan switch, by its own patch — the press the reader makes on the deck's header.
    fn switch_plan(conn: &Connection, deck_id: i64, on: bool) {
        update_deck(
            conn,
            deck_id,
            &DeckPatch {
                theory_enabled: Some(on),
                ..Default::default()
            },
        )
        .unwrap();
    }

    /// A deck that holds its cardboard and has just had its plan switched on: four Bolts and an
    /// Angel in the group, the plan naming them, and an Actual list the switch emptied.
    fn planned_deck(conn: &Connection) -> (i64, i64) {
        let deck = create_deck(conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(conn, deck);
        add(conn, deck, "bolt-lea", main, 4);
        add(conn, deck, "serra-lea", main, 1);
        file_into_group(conn, deck, "bolt-lea", 4);
        file_into_group(conn, deck, "serra-lea", 1);
        switch_plan(conn, deck, true);
        assert_eq!(
            count(
                conn,
                &format!("deck_cards WHERE deck_id = {deck} AND variant = 'live'")
            ),
            0,
            "the switch moved the list, so the group's copies are named by the plan alone"
        );
        (deck, main)
    }

    /// The copies the group and `Recently removed` hold of each printing, in that order —
    /// one value to compare, so a failure prints the whole box at once.
    fn custody(conn: &Connection, deck_id: i64, cards: &[&str]) -> Vec<(i64, i64)> {
        let group = group_of(conn, deck_id);
        let removed = removed_group(conn);
        cards
            .iter()
            .map(|card| {
                (
                    folder_copies(conn, group, card),
                    folder_copies(conn, removed, card),
                )
            })
            .collect()
    }

    /// [Issue #1112](https://github.com/Msgaihede/mtg-grimoire/issues/1112), as the reader
    /// met it: the plan switched on, one card added to the Actual list and *Use this printing*
    /// pressed on it. The sweep read the live list alone, found the plan's copies claimed by
    /// nothing and filed every one of them into `Recently removed`.
    #[test]
    fn a_swap_on_the_actual_list_leaves_the_plans_copies_in_the_group() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let (deck, main) = planned_deck(&conn);
        add(&conn, deck, "serra-lea", main, 1);

        swap_printing(&conn, deck, "serra-lea", "serra-8ed", main, LIVE, None).unwrap();

        // The Bolts are the plan's alone and stay in the box. The Angel the swap took off the
        // Actual list leaves it, plan or no plan — issue #1494: a card leaving the deck sends
        // its cardboard to `Recently removed` whichever press took it out.
        assert_eq!(
            custody(&conn, deck, &["bolt-lea", "serra-lea"]),
            vec![(4, 0), (0, 1)],
            "only the swapped printing's copy leaves; the rest of the box stays with the plan"
        );
    }

    /// The same hole through the other two presses that sweep — a finish change and a split.
    #[test]
    fn a_finish_change_or_split_on_the_actual_list_leaves_the_plans_copies_in_the_group() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let (deck, main) = planned_deck(&conn);
        add(&conn, deck, "bolt-m10", main, 2);

        set_card_finish(&conn, deck, "bolt-m10", main, LIVE, None, Some("foil")).unwrap();
        split_printing(
            &conn,
            deck,
            "bolt-m10",
            "bolt-lea",
            main,
            LIVE,
            Some("foil"),
            1,
        )
        .unwrap();

        assert_eq!(
            custody(&conn, deck, &["bolt-lea", "serra-lea"]),
            vec![(4, 0), (1, 0)]
        );
    }

    /// [Issue #1494](https://github.com/Msgaihede/mtg-grimoire/issues/1494), as the reader met
    /// it: a deck whose plan and Actual list both name a printing, the Actual line changed to
    /// another printing and then to foil. The sweep kept the old copy for the plan, so once the
    /// new foil was pulled in the deck's folder held two copies of a card its list names once.
    #[test]
    fn a_swap_then_foil_on_the_actual_list_files_the_old_copy_even_when_the_plan_names_it() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "commander")).unwrap().id;
        let main = main_of(&conn, deck);
        let plan = plan_pile(&conn, deck, main);
        add(&conn, deck, "bolt-lea", main, 1);
        add_card(&conn, deck, "bolt-lea", Some(plan), None, THEORY, None, 1).unwrap();
        file_into_group(&conn, deck, "bolt-lea", 1);

        swap_printing(&conn, deck, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();
        set_card_finish(&conn, deck, "bolt-m10", main, LIVE, None, Some("foil")).unwrap();

        assert_eq!(
            custody(&conn, deck, &["bolt-lea"]),
            vec![(0, 1)],
            "the old printing left the Actual list, so its copy left the deck's folder"
        );

        // The reader's next two presses: the new foil into the collection, and the pull.
        let root = crate::collection::add_entry(
            &conn,
            &crate::collection::EntryInput {
                card_id: "bolt-m10".to_owned(),
                finish: "foil".to_owned(),
                quantity: 1,
                ..Default::default()
            },
        )
        .unwrap()
        .id;
        crate::deck_pull::from_collection(
            &conn,
            deck,
            &[crate::deck_pull::Pick {
                entry_id: root,
                quantity: 1,
            }],
        )
        .unwrap();
        let group = group_of(&conn, deck);
        assert_eq!(folder_copies_of(&conn, group, "bolt-m10", "foil"), 1);
        assert_eq!(
            count(
                &conn,
                &format!("collection_entries WHERE folder_id = {group}")
            ),
            1,
            "the folder holds exactly the one card the list names"
        );
    }

    /// The finish change alone, on a deck whose plan names the regular copy.
    #[test]
    fn a_finish_change_files_the_old_finish_even_when_the_plan_names_it() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let plan = plan_pile(&conn, deck, main);
        add(&conn, deck, "bolt-m10", main, 2);
        add_card(&conn, deck, "bolt-m10", Some(plan), None, THEORY, None, 2).unwrap();
        file_into_group(&conn, deck, "bolt-m10", 2);

        set_card_finish(&conn, deck, "bolt-m10", main, LIVE, None, Some("foil")).unwrap();

        let removed = removed_group(&conn);
        assert_eq!(
            folder_copies_of(&conn, group_of(&conn, deck), "bolt-m10", "nonfoil"),
            0
        );
        assert_eq!(folder_copies_of(&conn, removed, "bolt-m10", "nonfoil"), 2);
    }

    /// A split gives back only the copies it moved off the old printing — the row left behind
    /// keeps its own.
    #[test]
    fn a_split_files_the_copies_it_moved_and_keeps_the_rest() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let plan = plan_pile(&conn, deck, main);
        add(&conn, deck, "bolt-lea", main, 3);
        add_card(&conn, deck, "bolt-lea", Some(plan), None, THEORY, None, 3).unwrap();
        file_into_group(&conn, deck, "bolt-lea", 3);

        split_printing(&conn, deck, "bolt-lea", "bolt-m10", main, LIVE, None, 1).unwrap();

        assert_eq!(custody(&conn, deck, &["bolt-lea"]), vec![(2, 1)]);
    }

    /// **The targeted release never takes a copy another row still claims.** The same printing
    /// sits in two piles and the group holds one copy: swapping one pile's line away leaves that
    /// copy for the other pile, which still names it.
    #[test]
    fn a_swap_leaves_the_copies_another_pile_still_claims() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let side = kind_of(&conn, deck, "side");
        add(&conn, deck, "bolt-lea", main, 1);
        add(&conn, deck, "bolt-lea", side, 1);
        file_into_group(&conn, deck, "bolt-lea", 1);

        swap_printing(&conn, deck, "bolt-lea", "bolt-m10", main, LIVE, None).unwrap();

        assert_eq!(custody(&conn, deck, &["bolt-lea"]), vec![(1, 0)]);
    }

    /// **The stepper's own write gives the copies back** (issue #1494). The editor sends a live
    /// cut through `deck_to_collection`, but a caller without the row's id reached
    /// `set_card_quantity`, which took the card off the list and left its copies in the folder.
    #[test]
    fn stepping_a_live_row_down_files_the_copies_it_stepped_off() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 3);
        file_into_group(&conn, deck, "bolt-lea", 3);

        set_card_quantity(&conn, deck, "bolt-lea", main, LIVE, None, 2).unwrap();
        assert_eq!(custody(&conn, deck, &["bolt-lea"]), vec![(2, 1)]);

        set_card_quantity(&conn, deck, "bolt-lea", main, LIVE, None, 0).unwrap();
        assert_eq!(custody(&conn, deck, &["bolt-lea"]), vec![(0, 3)]);
    }

    /// A step up moves nothing, a theory row moves nothing, and a removal never takes the copies
    /// another pile still claims.
    #[test]
    fn stepping_down_leaves_what_the_list_still_claims() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let side = kind_of(&conn, deck, "side");
        let plan = plan_pile(&conn, deck, main);
        add(&conn, deck, "bolt-lea", main, 1);
        add(&conn, deck, "bolt-lea", side, 1);
        add_card(&conn, deck, "bolt-lea", Some(plan), None, THEORY, None, 2).unwrap();
        file_into_group(&conn, deck, "bolt-lea", 1);

        set_card_quantity(&conn, deck, "bolt-lea", main, LIVE, None, 4).unwrap();
        set_card_quantity(&conn, deck, "bolt-lea", main, LIVE, None, 1).unwrap();
        set_card_quantity(&conn, deck, "bolt-lea", plan, THEORY, None, 0).unwrap();
        assert_eq!(custody(&conn, deck, &["bolt-lea"]), vec![(1, 0)]);

        set_card_quantity(&conn, deck, "bolt-lea", main, LIVE, None, 0).unwrap();
        assert_eq!(
            custody(&conn, deck, &["bolt-lea"]),
            vec![(1, 0)],
            "the sideboard still names the one copy the folder holds"
        );
    }

    /// **An undo that takes a card off the list gives its copies back too** (issue #1494): the
    /// add is undone, and the copy the reader filed behind it since goes to `Recently removed`
    /// rather than staying under a deck that no longer names it.
    #[test]
    fn undoing_an_add_files_the_copies_the_row_held() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 1);
        file_into_group(&conn, deck, "bolt-lea", 1);

        let step = crate::deck_undo::next_undo(&conn, deck)
            .unwrap()
            .expect("the add filed a step");
        crate::deck_undo::apply_reversal(&conn, deck, step, true).unwrap();

        assert_eq!(custody(&conn, deck, &["bolt-lea"]), vec![(0, 1)]);
    }

    /// **The plan claims with its switch off as well**: switching it off hides a tab and keeps
    /// every row, and a display switch must not turn the next swap into an eviction — the
    /// switched-off pile's rule, one level up.
    #[test]
    fn a_swap_after_the_plan_is_switched_off_still_spares_its_copies() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let (deck, main) = planned_deck(&conn);
        switch_plan(&conn, deck, false);
        add(&conn, deck, "serra-lea", main, 1);

        swap_printing(&conn, deck, "serra-lea", "serra-8ed", main, LIVE, None).unwrap();

        // The swapped Angel's copy leaves (issue #1494); the plan's Bolts stay.
        assert_eq!(
            custody(&conn, deck, &["bolt-lea", "serra-lea"]),
            vec![(4, 0), (0, 1)]
        );
    }

    /// **A printing both lists name is one copy, not two.** The Actual list is the sleeved part
    /// of the plan, so each key claims the larger of the two counts: a Bolt in each list against
    /// two in the box is one surplus, and three in the plan against one sleeved is none.
    #[test]
    fn the_sweep_claims_the_larger_of_the_two_lists_not_their_sum() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let plan = plan_pile(&conn, deck, main);
        add(&conn, deck, "bolt-lea", main, 1);
        add_card(&conn, deck, "bolt-lea", Some(plan), None, THEORY, None, 1).unwrap();
        add(&conn, deck, "serra-lea", main, 1);
        add_card(&conn, deck, "serra-lea", Some(plan), None, THEORY, None, 3).unwrap();
        file_into_group(&conn, deck, "bolt-lea", 2);
        file_into_group(&conn, deck, "serra-lea", 3);

        release_unclaimed_copies(&conn, deck, LIVE).unwrap();

        assert_eq!(
            custody(&conn, deck, &["bolt-lea", "serra-lea"]),
            vec![(1, 1), (3, 0)]
        );
    }

    /// **Becoming Virtual still empties the whole box when the deck keeps a plan.** The plan's
    /// claims are on what a group *keeps*, and this group is about to be deleted: a copy the
    /// plan held back would be scattered to the root by `ON DELETE SET NULL`.
    #[test]
    fn becoming_virtual_releases_the_copies_a_plan_names() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let (deck, _) = planned_deck(&conn);

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                virtual_only: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        assert!(
            !has_group(&conn, deck),
            "the drawer goes with the cardboard"
        );
        let removed = removed_group(&conn);
        assert_eq!(folder_copies(&conn, removed, "bolt-lea"), 4);
        assert_eq!(folder_copies(&conn, removed, "serra-lea"), 1);
        assert_eq!(
            count(&conn, "collection_entries WHERE folder_id IS NULL"),
            0,
            "`ON DELETE SET NULL` must never be what moves these rows"
        );
    }

    /// **The sweep is scoped to one group, and the second deck here is deliberately in the wrong
    /// state.** `theirs` holds an M10 Bolt its list does not name — exactly what this function
    /// evicts — and sweeping `mine` must not touch it. The scope is a single `folder_id` in the
    /// `held` query rather than a `deck_id` join, so widening it is a one-word mistake, and a
    /// sweep that reached across decks would file another deck's cards onto the reader's desk
    /// from a press they made somewhere else entirely.
    ///
    /// Custody is per group, [`another_decks_group_is_not_this_decks_owned`]'s rule read from the
    /// writing end: a copy in another deck's group is that deck's, and this one may neither count
    /// it nor move it.
    #[test]
    fn the_sweep_leaves_another_decks_group_alone() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let mine = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let theirs = create_deck(&conn, &input("Angels", "modern")).unwrap();
        add(&conn, mine.id, "bolt-lea", main_of(&conn, mine.id), 1);
        file_into_group(&conn, mine.id, "bolt-lea", 1);
        file_into_group(&conn, theirs.id, "bolt-m10", 2);

        release_unclaimed_copies(&conn, mine.id, LIVE).unwrap();

        assert_eq!(
            folder_copies(&conn, group_of(&conn, theirs.id), "bolt-m10"),
            2,
            "another deck's group is not this sweep's business, however wrong it looks"
        );
    }

    /// A deck with no group holds nothing rather than refusing — [`release_group_copies`]'
    /// asymmetry, carried over so the two behave alike on a hand-edited database.
    /// [`create_deck`] always makes a group, so the only way to reach this state is to delete
    /// the row.
    #[test]
    fn a_deck_with_no_group_is_swept_without_refusing() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 1);
        let stray = own(&conn, "bolt-m10", 2);
        conn.execute(
            "DELETE FROM collection_folders WHERE deck_id = ?1",
            params![deck.id],
        )
        .unwrap();

        release_unclaimed_copies(&conn, deck.id, LIVE).expect("a missing group is not a refusal");

        assert_eq!(
            folder_copies(&conn, removed_group(&conn), "bolt-m10"),
            0,
            "nothing moved: a deck with no group holds nothing to sweep"
        );
        assert_eq!(
            conn.query_row(
                "SELECT quantity FROM collection_entries WHERE id = ?1",
                params![stray],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            2,
            "and the reader's own row at the root is nobody's surplus"
        );
    }

    /// TRAP B and TRAP C ride the read: two printings of one card with different `oldschool`
    /// legalities come back with their own blobs; a rare printing whose oracle card was ever
    /// printed at uncommon reads `ever_uncommon = true`.
    #[test]
    fn the_read_returns_per_printing_legalities_and_ever_uncommon() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Angels", "oldschool")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "serra-lea", main, 1);
        add(&conn, deck.id, "serra-8ed", side, 1);
        add(&conn, deck.id, "bolt-lea", main, 4);

        let detail = get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap();
        let alpha = card_row(&detail, "serra-lea", main);
        let eighth = card_row(&detail, "serra-8ed", side);

        assert!(
            alpha.legalities.as_deref().unwrap().contains("\"legal\""),
            "{:?}",
            alpha.legalities
        );
        assert!(
            eighth
                .legalities
                .as_deref()
                .unwrap()
                .contains("\"oldschool\":\"not_legal\""),
            "the printing's own blob, which is the whole of Old School: {:?}",
            eighth.legalities
        );
        assert_eq!(
            (alpha.rarity.as_deref(), eighth.rarity.as_deref()),
            (Some("uncommon"), Some("rare"))
        );
        assert!(
            alpha.ever_uncommon && eighth.ever_uncommon,
            "a RARE printing of a card that was uncommon somewhere is a PDH commander — \
             eligibility is computed over the oracle card, never read off this printing"
        );
        assert!(
            !card_row(&detail, "bolt-lea", main).ever_uncommon,
            "and a card that never was uncommon is not"
        );

        // The facts the engine reads beside them, from this printing's row.
        assert_eq!(
            (
                alpha.cmc,
                alpha.color_identity.as_deref(),
                alpha.type_line.as_deref(),
                alpha.power.as_deref(),
                alpha.unit_price
            ),
            (
                Some(5.0),
                Some("W"),
                Some("Creature — Angel"),
                Some("4"),
                Some(120.0)
            )
        );
        assert_eq!(
            card_row(&detail, "bolt-lea", main).unit_price,
            Some(400.0),
            "nonfoil `usd` out of the blob, never `price_usd`"
        );
    }

    /// A deck row's one price comes from the marketplace the read was given, and from nowhere
    /// else — no cross-marketplace fallback, at any finish. The etched-only printing is what
    /// separates the four: two of them quote it and two do not, and neither pair borrows the
    /// other's number.
    #[test]
    fn a_deck_row_is_priced_by_the_marketplace_the_read_was_given() {
        let conn = seeded();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    prices,price_usd,price_eur,raw)
               VALUES
                 ('both','o3','Both','tst','1','en','normal',
                  '{"usd":"10.00","eur":"7.50"}',10.0,7.5,'{}'),
                 ('etched-only','o4','Etched Only','tst','2','en','normal',
                  '{"usd":null,"usd_foil":null,"usd_etched":"0.71","eur":null,"eur_foil":null}',
                  0.71,NULL,'{}');"#,
        )
        .unwrap();
        seed_feed(
            &conn,
            &[
                ("cardkingdom", "both", "nonfoil", 9.00),
                // Card Kingdom has never listed `bolt-lea`, and the etched printing has only an
                // etched row — the last link of the chain, and the only one it can be sold in.
                ("cardkingdom", "etched-only", "etched", 0.60),
                ("manapool", "both", "nonfoil", 11.00),
                ("manapool", "bolt-lea", "nonfoil", 390.00),
            ],
        );
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "both", main, 1);
        add(&conn, deck.id, "etched-only", main, 1);
        add(&conn, deck.id, "bolt-lea", main, 1);

        let price = |card: &str, marketplace| {
            let detail = get_deck(&conn, deck.id, LIVE, marketplace)
                .unwrap()
                .unwrap();
            card_row(&detail, card, main).unit_price
        };
        use crate::sorting::Marketplace::{Cardkingdom, Cardmarket, Manapool, Tcgplayer};

        assert_eq!(price("both", Tcgplayer), Some(10.0));
        assert_eq!(price("both", Cardmarket), Some(7.5));
        assert_eq!(price("both", Cardkingdom), Some(9.0));
        assert_eq!(price("both", Manapool), Some(11.0));

        assert_eq!(
            price("etched-only", Tcgplayer),
            Some(0.71),
            "the printing is sold in one finish and TCGplayer quotes it"
        );
        assert_eq!(
            price("etched-only", Cardkingdom),
            Some(0.60),
            "the feed's own etched row, not the blob's figure"
        );
        for marketplace in [Cardmarket, Manapool] {
            assert_eq!(
                price("etched-only", marketplace),
                None,
                "{marketplace:?} does not quote this printing in any finish it is sold in — \
                 Cardmarket because `eur_etched` is a key Scryfall does not have, Mana Pool \
                 because it has never listed it — and neither borrows the other's 0.71"
            );
        }

        assert_eq!(
            price("bolt-lea", Cardmarket),
            None,
            "a blob with no `eur` at all is unpriced, never the dollar figure"
        );
        assert_eq!(
            price("bolt-lea", Cardkingdom),
            None,
            "and a printing the feed has never listed is unpriced too"
        );
        assert_eq!(price("bolt-lea", Manapool), Some(390.0));
    }

    /// `'nonfoil'` is not a value this column stores, and [`normalise_finish`] is where that
    /// becomes true rather than merely intended.
    #[test]
    fn nonfoil_normalises_to_the_regular_row() {
        assert_eq!(normalise_finish(None).unwrap(), None);
        assert_eq!(
            normalise_finish(Some("nonfoil")).unwrap(),
            None,
            "the word and the absence are one thing, or the grain holds two rows that draw alike"
        );
        assert_eq!(
            normalise_finish(Some("foil")).unwrap(),
            Some("foil".to_owned())
        );
        assert_eq!(
            normalise_finish(Some("etched")).unwrap(),
            Some("etched".to_owned())
        );
        assert!(
            normalise_finish(Some("holo")).is_err(),
            "a finish this app has never heard of is refused, never quietly filed as regular"
        );
    }

    /// A pile holds the foil copy **beside** the regular one, and each folds on its own.
    ///
    /// The whole feature in one assertion: `1 × foil` next to `3 × regular` of one printing, in
    /// one pile, as two rows.
    #[test]
    fn a_pile_holds_the_foil_copy_beside_the_regular_one() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-m10", main, 2);
        add(&conn, deck.id, "bolt-m10", main, 1);
        add_foil(&conn, deck.id, "bolt-m10", main, 1);

        let rows = live_rows(&conn, deck.id);
        assert_eq!(
            rows,
            vec![(None, 3), (Some("foil".to_owned()), 1)],
            "the two regular adds folded together and the foil add did not join them"
        );
    }

    /// Setting a finish onto a row the pile already has **folds**, exactly as a swap onto a
    /// printing the pile already holds does — and the surviving row is the one that was there.
    #[test]
    fn setting_a_finish_folds_into_the_row_that_is_already_there() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-m10", main, 3);
        add_foil(&conn, deck.id, "bolt-m10", main, 1);

        let result =
            set_card_finish(&conn, deck.id, "bolt-m10", main, LIVE, Some("foil"), None).unwrap();
        assert!(result.folded, "the pile already held a regular row");
        assert_eq!(result.quantity, 4, "the sum, not the copies that moved");
        assert_eq!(
            live_rows(&conn, deck.id),
            vec![(None, 4)],
            "one row of four, and no foil row left behind"
        );
    }

    /// A finish fold keeps the moved row's label when the row it folds into has none — the same
    /// rule as a folded swap, one axis over (issue #643).
    #[test]
    fn a_finish_fold_keeps_the_moved_rows_label_when_the_survivor_has_none() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        let label = crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        add(&conn, deck.id, "bolt-m10", main, 3);
        add_foil(&conn, deck.id, "bolt-m10", main, 1);
        crate::deck_meta::set_card_label(
            &conn,
            deck.id,
            "bolt-m10",
            main,
            LIVE,
            Some("foil"),
            Some(label.id),
        )
        .unwrap();

        let result =
            set_card_finish(&conn, deck.id, "bolt-m10", main, LIVE, Some("foil"), None).unwrap();

        assert!(result.folded);
        let labelled: Option<i64> = conn
            .query_row("SELECT label_id FROM deck_cards", [], |r| r.get(0))
            .unwrap();
        assert_eq!(labelled, Some(label.id));
    }

    /// With nothing to fold into, the row changes finish **in place** and keeps its quantity.
    #[test]
    fn setting_a_finish_with_no_row_to_fold_into_moves_the_row() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-m10", main, 2);

        let result =
            set_card_finish(&conn, deck.id, "bolt-m10", main, LIVE, None, Some("foil")).unwrap();
        assert!(!result.folded);
        assert_eq!(result.quantity, 2);
        assert_eq!(
            live_rows(&conn, deck.id),
            vec![(Some("foil".to_owned()), 2)]
        );
    }

    /// The same hole one axis over. `bolt-m10` is the printing `seeded()` sells in both finishes,
    /// so [`FINISH_NOT_SOLD`] does not refuse this.
    #[test]
    fn changing_a_rows_finish_sends_the_old_finishs_copies_back() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-m10", main, 2);
        file_into_group(&conn, deck.id, "bolt-m10", 2);

        set_card_finish(&conn, deck.id, "bolt-m10", main, LIVE, None, Some("foil")).unwrap();

        let group = group_of(&conn, deck.id);
        assert_eq!(folder_copies_of(&conn, group, "bolt-m10", "nonfoil"), 0);
        assert_eq!(
            folder_copies_of(&conn, removed_group(&conn), "bolt-m10", "nonfoil"),
            2
        );
    }

    /// Three refusals, each its own sentence, and none of them a panic.
    #[test]
    fn set_card_finish_refuses_the_three_things_it_cannot_do() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-m10", main, 1);
        add(&conn, deck.id, "bolt-lea", main, 1);

        assert_eq!(
            set_card_finish(
                &conn,
                deck.id,
                "bolt-m10",
                main,
                LIVE,
                None,
                Some("nonfoil")
            )
            .unwrap_err(),
            SAME_FINISH,
            "`nonfoil` and absent are the same finish, so this changes nothing and writes nothing"
        );
        // Alpha printed no foils, and this fixture's `cards.finishes` says so.
        assert_eq!(
            set_card_finish(&conn, deck.id, "bolt-lea", main, LIVE, None, Some("foil"))
                .unwrap_err(),
            FINISH_NOT_SOLD
        );
        assert!(
            set_card_finish(&conn, deck.id, "bolt-m10", main, LIVE, Some("etched"), None).is_err(),
            "there is no etched row in that pile to change"
        );
    }

    /// A stepper aimed at one finish must not find the other — the grain is five columns wide,
    /// and every card command's `WHERE` has to agree with it.
    #[test]
    fn a_write_aimed_at_one_finish_leaves_the_other_row_alone() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-m10", main, 3);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);

        set_card_quantity(&conn, deck.id, "bolt-m10", main, LIVE, Some("foil"), 0).unwrap();
        assert_eq!(
            live_rows(&conn, deck.id),
            vec![(None, 3)],
            "the foil row went and the regular one is untouched"
        );
    }

    /// A duplicate of a deck of foils is a deck of foils. The copy has the same shape as its
    /// original — `deck_categories.origin`'s rule, one table over.
    #[test]
    fn a_duplicate_keeps_the_finishes_of_the_deck_it_copies() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);

        let copy = duplicate_deck(&conn, deck.id).unwrap();
        assert_eq!(
            live_rows(&conn, copy.id),
            vec![(Some("foil".to_owned()), 2)]
        );
    }

    /// **A deck row carries the printing's `promo_types`, from the end of a 36-column
    /// positional read.**
    ///
    /// Issue #160: `finishes` says how shiny the object can be and `finish` which copy this
    /// deck sleeves, and neither can say *which* shiny. The naming is TypeScript's
    /// (`packages/ui/lib/treatment.ts`); this is the column reaching it.
    ///
    /// The column went in **after `dc.finish`**, which is [`deck_row`]'s stated rule and not a
    /// preference: this read is positional, and `promo_types` reads like it belongs beside
    /// `c.finishes` at 30 — where it would have handed a printing's finishes to its treatments
    /// and a set name to its finishes, both still plausible strings with nothing going red. So
    /// the three fields that sit between the two candidate positions are asserted alongside it,
    /// and `unit_price` is the one that cannot be got right by accident: this printing is sold
    /// in both finishes at **different** prices, so a shifted index is a wrong number rather
    /// than a null.
    #[test]
    fn a_deck_row_carries_the_printings_promo_types() {
        let conn = seeded();
        conn.execute(
            "UPDATE cards SET promo_types = '[\"surgefoil\"]' WHERE id = 'bolt-m10'",
            [],
        )
        .unwrap();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);
        add(&conn, deck.id, "bolt-lea", main, 1);

        let cards = read_deck_cards(&conn, deck.id, LIVE, ANY_MARKET).unwrap();
        let treated = cards.iter().find(|c| c.card_id == "bolt-m10").unwrap();
        assert_eq!(treated.promo_types.as_deref(), Some(r#"["surgefoil"]"#));
        assert_eq!(treated.finish.as_deref(), Some("foil"));
        assert_eq!(treated.finishes.as_deref(), Some(r#"["nonfoil","foil"]"#));
        assert_eq!(
            treated.unit_price,
            Some(6.00),
            "the foil rate, not the chain"
        );
        assert!(!treated.ever_uncommon);

        // A printing with no treatment answers `None`, not an empty array — four fifths of the
        // corpus is NULL here and that is the shape every reader fences on.
        let plain = cards.iter().find(|c| c.card_id == "bolt-lea").unwrap();
        assert_eq!(plain.promo_types, None);
        assert_eq!(plain.finish, None);
    }

    /// **A swap onto a printing not sold in the row's finish lands as the regular copy** (issue
    /// #1766). A Surge Foil swapped onto a nonfoil-only full-art printing used to stay `foil`, and
    /// every surface drew a foil sheen on cardboard that does not exist. The swap still happens —
    /// the reader picked the printing — and the answer names the finish the row now plays, so a
    /// card modal open on it can follow.
    #[test]
    fn a_swap_onto_a_printing_not_sold_in_the_finish_lands_as_the_regular_copy() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);

        // Alpha printed no foils, and this fixture's `cards.finishes` says so.
        let swapped = swap_printing(
            &conn,
            deck.id,
            "bolt-m10",
            "bolt-lea",
            main,
            LIVE,
            Some("foil"),
        )
        .unwrap();
        assert_eq!(
            (swapped.folded, swapped.quantity, swapped.finish),
            (false, 2, None)
        );
        assert_eq!(
            live_rows(&conn, deck.id),
            vec![(None, 2)],
            "no phantom foil row of a printing sold only as the regular copy"
        );
    }

    /// The fold looks for its target on the finish the row **lands** in, so a foil swapped onto
    /// a nonfoil-only printing the pile already holds joins that regular row rather than sitting
    /// beside it as a second line of the same object (issue #1766).
    #[test]
    fn a_swap_that_drops_the_finish_folds_into_the_regular_row_already_there() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 1);
        add_foil(&conn, deck.id, "bolt-m10", main, 2);

        let swapped = swap_printing(
            &conn,
            deck.id,
            "bolt-m10",
            "bolt-lea",
            main,
            LIVE,
            Some("foil"),
        )
        .unwrap();
        assert_eq!(
            (swapped.folded, swapped.quantity, swapped.finish),
            (true, 3, None)
        );
        assert_eq!(live_rows(&conn, deck.id), vec![(None, 3)]);
    }

    /// The finish is still **carried** where the new printing is sold in it — the foil copy of one
    /// printing becomes the foil copy of the next — and a printing whose list is unknown keeps it
    /// too, because nothing says it is wrong.
    #[test]
    fn a_swap_keeps_the_finish_where_the_new_printing_is_sold_in_it_or_unknown() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        conn.execute(
            "UPDATE cards SET finishes = '[\"nonfoil\",\"foil\"]' WHERE id = 'bolt-lea'",
            [],
        )
        .unwrap();
        conn.execute("UPDATE cards SET finishes = NULL WHERE id = 'bolt-jp'", [])
            .unwrap();
        add_foil(&conn, deck.id, "bolt-m10", main, 1);

        let kept = swap_printing(
            &conn,
            deck.id,
            "bolt-m10",
            "bolt-lea",
            main,
            LIVE,
            Some("foil"),
        )
        .unwrap();
        assert_eq!(kept.finish.as_deref(), Some("foil"));
        let unknown = swap_printing(
            &conn,
            deck.id,
            "bolt-lea",
            "bolt-jp",
            main,
            LIVE,
            Some("foil"),
        )
        .unwrap();
        assert_eq!(unknown.finish.as_deref(), Some("foil"));
        assert_eq!(
            live_rows(&conn, deck.id),
            vec![(Some("foil".to_owned()), 1)]
        );
    }

    /// A split lands its copies by the swap's rule: onto a nonfoil-only printing they are the
    /// regular copy, and the row they left keeps its own finish (issue #1766).
    #[test]
    fn a_split_onto_a_printing_not_sold_in_the_finish_lands_as_the_regular_copy() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add_foil(&conn, deck.id, "bolt-m10", main, 3);

        let split = split_printing(
            &conn,
            deck.id,
            "bolt-m10",
            "bolt-lea",
            main,
            LIVE,
            Some("foil"),
            1,
        )
        .unwrap();
        assert_eq!(
            (split.folded, split.quantity, split.finish),
            (false, 1, None)
        );
        assert_eq!(
            live_rows(&conn, deck.id),
            vec![(None, 1), (Some("foil".to_owned()), 2)]
        );
    }

    /// Every `live` row of a deck as `(finish, quantity)`, ordered so a regular row sorts before
    /// a foil one. The shape almost every test in this group asserts on.
    fn live_rows(conn: &Connection, deck_id: i64) -> Vec<(Option<String>, i64)> {
        conn.prepare(
            "SELECT finish, quantity FROM deck_cards
              WHERE deck_id = ?1 AND variant = 'live'
              ORDER BY coalesce(finish, '')",
        )
        .unwrap()
        .query_map(params![deck_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap()
    }

    /// **A row that names a finish is priced at that finish, and one that names none keeps the
    /// chain** — the two arms of [`crate::sorting::deck_card_price_expr`], driven through real
    /// SQL rather than asserted about its text.
    ///
    /// The text-level test in `sorting.rs` checks that the expression is assembled out of the
    /// right two pieces; this one checks that the assembled thing *runs* and answers, which is
    /// the half a `contains()` cannot see.
    ///
    /// The printing is deliberately sold in **both** finishes at **different** prices, so a
    /// wrong arm is a wrong number rather than a null — an em dash would also be produced by
    /// the expression failing to find anything at all, and the two must not be confusable.
    #[test]
    fn a_deck_row_is_priced_at_the_finish_it_names_and_chained_when_it_names_none() {
        let conn = seeded();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    finishes,prices,raw)
               VALUES ('both','o7','Both Ways','tst','3','en','normal','["nonfoil","foil"]',
                  '{"usd":"1.00","usd_foil":"9.00","usd_etched":null,
                    "eur":"0.90","eur_foil":"8.10"}','{}');"#,
        )
        .unwrap();
        seed_feed(
            &conn,
            &[
                ("cardkingdom", "both", "nonfoil", 1.10),
                ("cardkingdom", "both", "foil", 9.90),
            ],
        );
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "both", main, 1);

        let price = |marketplace| {
            get_deck(&conn, deck.id, LIVE, marketplace)
                .unwrap()
                .unwrap()
                .cards
                .iter()
                .find(|c| c.card_id == "both")
                .unwrap()
                .unit_price
        };
        use crate::sorting::Marketplace::{Cardkingdom, Cardmarket, Tcgplayer};

        // Says nothing: the chain, whose first link is the nonfoil rate.
        assert_eq!(price(Tcgplayer), Some(1.00));
        assert_eq!(price(Cardmarket), Some(0.90));
        assert_eq!(price(Cardkingdom), Some(1.10));

        conn.execute("UPDATE deck_cards SET finish = 'foil'", [])
            .unwrap();

        // Says foil: the foil rate, on every marketplace, out of that marketplace's own source
        // — the blob for two of them and `marketplace_prices` for the feed.
        assert_eq!(price(Tcgplayer), Some(9.00));
        assert_eq!(price(Cardmarket), Some(8.10));
        assert_eq!(price(Cardkingdom), Some(9.90));

        // Says etched, on a printing sold in no such thing: **unpriced, never the nonfoil
        // rate**. The reader has named an object this printing is not, and quoting the plain
        // copy's price for it would be a number nobody published — the same rule the euro
        // etched hole is kept by one module over.
        conn.execute("UPDATE deck_cards SET finish = 'etched'", [])
            .unwrap();
        assert_eq!(price(Tcgplayer), None);
        assert_eq!(price(Cardmarket), None);
        assert_eq!(price(Cardkingdom), None);
    }

    /// **A printing sold only in foil is priced at its foil rate, and this is the bug that made
    /// the rule.**
    ///
    /// A deck row was priced at the literal `'nonfoil'`, on the reasoning that a deck names a
    /// printing and not a finish — but the corpus has **13 515 foil-only and 892 etched-only
    /// printings, and not one of them has a nonfoil price at any marketplace** (measured against
    /// a synced database on 2026-08-15). So the finish a deck row does not name was answered
    /// with a price that does not exist, and a Secret Lair or a promo drew an em dash on the
    /// card's foot while the search panel beside it quoted the same printing.
    ///
    /// The chain is [`crate::sorting::printing_price_by_finish_expr`]'s, so the euro hole is
    /// still the euro hole: `eur_etched` is a key Scryfall does not have, and an etched-only
    /// printing stays unpriced on Cardmarket rather than being quoted at a rate nobody published.
    #[test]
    fn a_foil_only_printing_is_priced_at_the_finish_it_is_sold_in() {
        let conn = seeded();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    finishes,prices,raw)
               VALUES
                 ('foil-only','o5','Foil Only','sld','780','en','normal','["foil"]',
                  '{"usd":null,"usd_foil":"3.48","usd_etched":null,
                    "eur":null,"eur_foil":"2.90"}','{}'),
                 ('etched-only','o6','Etched Only','tst','2','en','normal','["etched"]',
                  '{"usd":null,"usd_foil":null,"usd_etched":"0.71",
                    "eur":null,"eur_foil":null}','{}');"#,
        )
        .unwrap();
        seed_feed(
            &conn,
            &[
                ("cardkingdom", "foil-only", "foil", 3.83),
                ("cardkingdom", "etched-only", "etched", 0.60),
                ("manapool", "foil-only", "foil", 3.20),
            ],
        );
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "foil-only", main, 1);
        add(&conn, deck.id, "etched-only", main, 1);
        add(&conn, deck.id, "bolt-lea", main, 1);

        let price = |card: &str, marketplace| {
            card_row(
                &get_deck(&conn, deck.id, LIVE, marketplace)
                    .unwrap()
                    .unwrap(),
                card,
                main,
            )
            .unit_price
        };
        use crate::sorting::Marketplace::{Cardkingdom, Cardmarket, Manapool, Tcgplayer};

        assert_eq!(price("foil-only", Tcgplayer), Some(3.48));
        assert_eq!(price("foil-only", Cardmarket), Some(2.90));
        assert_eq!(price("foil-only", Cardkingdom), Some(3.83));
        assert_eq!(price("foil-only", Manapool), Some(3.20));

        assert_eq!(price("etched-only", Tcgplayer), Some(0.71));
        assert_eq!(price("etched-only", Cardkingdom), Some(0.60));
        assert_eq!(
            price("etched-only", Cardmarket),
            None,
            "there is no `eur_etched` key in Scryfall's data, and a chain must not reach past a \
             hole into the nonfoil rate"
        );
        assert_eq!(
            price("etched-only", Manapool),
            None,
            "a printing this feed has never listed is unpriced, in any finish"
        );

        assert_eq!(
            price("bolt-lea", Tcgplayer),
            Some(400.0),
            "a printing quoted nonfoil is still quoted nonfoil — the chain starts there"
        );
    }

    /// Rows in `marketplace_prices` — [`crate::collection`]'s helper, kept per module.
    fn seed_feed(conn: &Connection, rows: &[(&str, &str, &str, f64)]) {
        for (marketplace, card_id, finish, price) in rows {
            conn.execute(
                "INSERT OR REPLACE INTO marketplace_prices
                    (marketplace, card_id, finish, price) VALUES (?1,?2,?3,?4)",
                params![marketplace, card_id, finish, price],
            )
            .unwrap();
        }
    }

    /// **Rules 4 and 6.** One read answers with one variant's cards and **every** category of
    /// that variant's list — an empty category still draws its column, an inactive one always
    /// draws — and every label that list wears. The cards come back in category `sort_order`,
    /// then the row's own name, then row id.
    ///
    /// **"Every category" is one list's since user schema v53** (issue #561): the Theory read
    /// used to draw exactly the Actual list's columns, and a pile made on one tab appeared on the
    /// other. This deck never switched its plan on, so its plan holds the one pile its theory row
    /// was filed into and nothing else.
    #[test]
    fn the_read_scopes_cards_by_variant_and_answers_with_every_category_and_label() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let scratch = kind_of(&conn, deck.id, "maybe");
        let plan_main = plan_pile(&conn, deck.id, main);
        let label = crate::deck_meta::create_label(&conn, Some(deck.id), "Flex", "amber").unwrap();
        crate::deck_meta::create_label(&conn, Some(deck.id), "Unworn", "slate").unwrap();
        // Written so the reading order is neither the insert order nor the category order a
        // reader would guess: the Sideboard and the Maybeboard both sort *before* the main
        // pile, because they were seeded with the deck and the main pile was made by the
        // first add. Inside it the Bolt sorts before the Angel on the row's own name, which
        // is the reverse of the order they were written in.
        add(&conn, deck.id, "serra-lea", main, 1);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "bolt-m10", side, 2);
        add(&conn, deck.id, "bolt-jp", scratch, 3);
        add_card(
            &conn,
            deck.id,
            "serra-8ed",
            Some(plan_main),
            None,
            THEORY,
            None,
            7,
        )
        .unwrap();
        crate::deck_meta::set_card_label(
            &conn,
            deck.id,
            "bolt-lea",
            main,
            LIVE,
            None,
            Some(label.id),
        )
        .unwrap();
        crate::deck_meta::set_card_label(
            &conn,
            deck.id,
            "serra-8ed",
            plan_main,
            THEORY,
            None,
            Some(label.id),
        )
        .unwrap();

        let live = get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap();

        assert_eq!(
            live.cards
                .iter()
                .map(|c| (c.card_id.as_str(), c.category_name.as_str(), c.quantity))
                .collect::<Vec<_>>(),
            vec![
                ("bolt-m10", "Sideboard", 2),
                ("bolt-jp", "Maybeboard", 3),
                ("bolt-lea", "Main deck", 4),
                ("serra-lea", "Main deck", 1),
            ],
            "category `sort_order` first, then the name the row carries"
        );
        assert!(
            live.cards.iter().all(|c| c.variant == LIVE),
            "one variant's cards, and only that one's"
        );
        let bolt = card_row(&live, "bolt-lea", main);
        assert_eq!(
            (
                bolt.category_kind.as_str(),
                bolt.category_active,
                bolt.label_name.as_deref(),
                bolt.label_color.as_deref()
            ),
            ("main", true, Some("Flex"), Some("amber")),
            "the kind the rules read, the flag that decides whether they read it at all, and \
             the label the row is wearing"
        );
        assert!(
            !card_row(&live, "bolt-jp", scratch).category_active,
            "the Maybeboard is seeded off, which is the whole of what makes it a scratchpad"
        );
        assert!(card_row(&live, "bolt-m10", side).label_id.is_none());

        assert_eq!(
            live.categories
                .iter()
                .map(|c| (c.name.as_str(), c.card_count))
                .collect::<Vec<_>>(),
            vec![
                ("Commander", 0),
                ("Sideboard", 2),
                ("Companion", 0),
                ("Maybeboard", 3),
                ("Main deck", 5),
            ],
            "every category in `sort_order`, empty ones included — that is where the next \
             card goes"
        );
        assert_eq!(
            live.labels
                .iter()
                .map(|t| (t.name.as_str(), t.card_count))
                .collect::<Vec<_>>(),
            vec![("Flex", 4)],
            "and every label **this list wears**, `Unworn` being a label of the app rather than \
             of a deck since v21 — `card_count` being copies rather than rows, which \
             is why the label on one four-of reads 4"
        );

        let theory = get_deck(&conn, deck.id, THEORY, ANY_MARKET)
            .unwrap()
            .unwrap();
        assert_eq!(
            theory
                .cards
                .iter()
                .map(|c| (c.card_id.as_str(), c.quantity))
                .collect::<Vec<_>>(),
            vec![("serra-8ed", 7)],
            "the other list is its own list"
        );
        assert_eq!(
            theory
                .categories
                .iter()
                .map(|c| (c.id, c.variant.as_str(), c.name.as_str(), c.card_count))
                .collect::<Vec<_>>(),
            vec![(plan_main, THEORY, "Main deck", 7)],
            "and it draws its own columns — the plan's Main deck, with the plan's count — and \
             none of the live list's"
        );
        // **And the labels are counted over that same variant**, which they briefly were not:
        // `get_deck` threaded its variant into the category list and not into the label list, so
        // a Theory read came back with Theory category counts beside Live label counts. Live has
        // 4 labelled copies and Theory has 7, so a leak reads 4 here — a number belonging to a
        // list this answer is not about.
        assert_eq!(
            theory
                .labels
                .iter()
                .map(|t| (t.name.as_str(), t.card_count))
                .collect::<Vec<_>>(),
            vec![("Flex", 7)],
            "one read, one list of cards, one variant — on all three of its parts"
        );
    }

    /// An orphaned deck card is still a row: name/set/cn from the entry, card facts NULL,
    /// owned 0 — listed, never dropped (the LEFT JOIN discipline).
    #[test]
    fn an_orphaned_deck_card_is_listed_from_its_denormalized_columns() {
        let conn = seeded();
        own(&conn, "bolt-jp", 4);
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        add(&conn, deck.id, "bolt-jp", main_of(&conn, deck.id), 4);
        // What the next sync does to a printing Scryfall stopped publishing.
        conn.execute("DELETE FROM cards WHERE id = 'bolt-jp'", [])
            .unwrap();

        let detail = get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap();

        assert_eq!(detail.cards.len(), 1, "listed, never dropped");
        let row = &detail.cards[0];
        assert_eq!(
            (
                row.name.as_str(),
                row.set_code.as_str(),
                row.collector_number.as_str(),
                row.lang.as_str(),
                row.quantity
            ),
            ("Lightning Bolt", "4ed", "209", "ja", 4),
            "everything the row was written with, and it was written with it for this day"
        );
        assert_eq!(
            row.category_name.as_str(),
            "Main deck",
            "its category is a row of its own and has not gone anywhere"
        );
        assert!(row.oracle_id.is_none());
        assert!(row.legalities.is_none());
        assert!(row.type_line.is_none());
        assert!(row.unit_price.is_none());
        assert!(
            !row.ever_uncommon,
            "nothing is known, so nothing is claimed"
        );
        assert_eq!(
            row.owned_quantity, 0,
            "an oracle card nobody can name is an oracle card nobody can count copies of"
        );
    }

    /// NULL power **and** NULL toughness is UNKNOWN, never "no P/T box" — and the difference
    /// is the whole of CR 903.3 (2026): a legendary Vehicle *with* a P/T box can be a
    /// commander and one without cannot. Only 1 510 of 116 590 rows have the columns filled
    /// until the user's next real sync, so the read recovers them from `raw` — which is a
    /// **gzip BLOB**, where `json_extract` is a hard error and only Rust can look.
    #[test]
    fn an_unknown_power_and_toughness_is_recovered_from_the_raw_blob() {
        let conn = seeded();
        let ship = r#"{"object":"card","name":"Skysovereign, Consul Flagship","power":"6","toughness":"5"}"#;
        let delver = r#"{"object":"card","name":"Delver of Secrets","card_faces":[{"name":"Delver of Secrets","power":"1","toughness":"1"},{"name":"Insectile Aberration","power":"3","toughness":"2"}]}"#;
        // A land whose blob *lies*: no land has a P/T, so these keys can only be reached by
        // a lookup — which is exactly what the type gate must not make. If the gate ever
        // goes, this row starts reading 9/9 and says so.
        let island = r#"{"object":"card","name":"Island","power":"9","toughness":"9"}"#;
        // No type line at all: unknown, so it is looked at — the conservative direction.
        let nameless = r#"{"object":"card","name":"Mystery","power":"2","toughness":"3"}"#;
        for (id, oracle, name, set, cn, type_line, raw) in [
            (
                "ship",
                "o3",
                "Skysovereign, Consul Flagship",
                "kld",
                "234",
                Some("Legendary Artifact — Vehicle"),
                ship,
            ),
            (
                "delver",
                "o4",
                "Delver of Secrets // Insectile Aberration",
                "isd",
                "51",
                Some("Creature — Human Wizard"),
                delver,
            ),
            (
                "island",
                "o5",
                "Island",
                "isd",
                "255",
                Some("Basic Land — Island"),
                island,
            ),
            ("mystery", "o6", "Mystery", "ust", "1", None, nameless),
        ] {
            conn.execute(
                "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,type_line,raw)
                 VALUES (?1,?2,?3,?4,?5,'en','normal','rare',?6,?7)",
                params![
                    id,
                    oracle,
                    name,
                    set,
                    cn,
                    type_line,
                    crate::card_row::gzip_raw(raw)
                ],
            )
            .unwrap();
        }
        let deck = create_deck(&conn, &input("Vehicles", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        let commander = kind_of(&conn, deck.id, "commander");
        add(&conn, deck.id, "ship", commander, 1);
        add(&conn, deck.id, "delver", main, 4);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "island", main, 20);
        add(&conn, deck.id, "mystery", main, 1);

        let stored: Option<String> = conn
            .query_row("SELECT power FROM cards WHERE id = 'ship'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert!(
            stored.is_none(),
            "the column is empty until the next sync — that is the case under test"
        );

        let detail = get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap();

        let ship = card_row(&detail, "ship", commander);
        assert_eq!(
            (ship.power.as_deref(), ship.toughness.as_deref()),
            (Some("6"), Some("5")),
            "a Vehicle WITH a P/T box can be a commander; unknown must never read as `no box`"
        );
        let delver = card_row(&detail, "delver", main);
        assert_eq!(
            (delver.power.as_deref(), delver.toughness.as_deref()),
            (Some("1"), Some("1")),
            "the front face's, like every other per-face fallback in this app"
        );
        let bolt = card_row(&detail, "bolt-lea", main);
        assert!(
            bolt.power.is_none() && bolt.toughness.is_none(),
            "and an Instant really has no P/T box — recovery is not invention"
        );

        // The gate, in the only way it can be observed: a land whose blob carries a P/T is
        // read as having none, because the blob is never opened. On a fully synced database
        // this is most of every deck — every land, instant, sorcery, enchantment and
        // ordinary artifact has both columns NULL *correctly*, and an ungated recovery would
        // inflate a 2 KB blob for each of them on every read, for ever, and find nothing.
        let island = card_row(&detail, "island", main);
        assert!(
            island.power.is_none() && island.toughness.is_none(),
            "a Land's blob is never opened — no type that prints a P/T box, no lookup"
        );
        // …and an unknown type line is still looked at, because unknown is not `no`.
        let mystery = card_row(&detail, "mystery", main);
        assert_eq!(
            (mystery.power.as_deref(), mystery.toughness.as_deref()),
            (Some("2"), Some("3"))
        );
    }

    /// The gate itself, over the type lines that decide it. `Vehicle` and `Spacecraft` are
    /// on the list for CR 903.3's reason, and only the front face of a combined type line
    /// counts, because the front face is the only one a P/T is ever read from (issue #1127).
    #[test]
    fn only_a_type_line_that_could_print_a_power_toughness_box_is_worth_a_lookup() {
        for worth in [
            "Creature — Human Wizard",
            "Legendary Artifact — Vehicle",
            "Artifact — Spacecraft",
            "Land Creature — Forest Dryad",
            "Creature — Human Werewolf // Creature — Werewolf",
            "Creature — Giant // Sorcery — Adventure",
        ] {
            assert!(may_have_a_power_toughness_box(Some(worth)), "{worth}");
        }
        for not in [
            "Instant",
            "Sorcery",
            "Basic Land — Island",
            "Enchantment — Aura",
            "Legendary Planeswalker — Jace",
            "Artifact — Equipment",
            // A back-face creature: face 0 has no P/T, so the blob would be a guaranteed miss.
            "Land // Legendary Creature — Demon",
            "Enchantment — Saga // Enchantment Creature — Human Samurai",
        ] {
            assert!(!may_have_a_power_toughness_box(Some(not)), "{not}");
        }
        assert!(
            may_have_a_power_toughness_box(None),
            "unknown is not `no`: an orphan, or a row that arrived without a type line"
        );
    }

    /// **NULL `produced_mana` means one thing and one thing only — this row predates corpus
    /// schema 3 — and the read repairs it out of `raw`.**
    ///
    /// The rung adds the column empty and no SQL backfill is possible: `raw` is a gzip BLOB
    /// and `json_extract` over one is a hard error, so only Rust can look. Every deck row on
    /// every existing install therefore reads NULL until the reader's next full sync, which is
    /// the window [`fill_unknown_produced_mana`] covers.
    ///
    /// ⚠️ **The third card is the assertion the other two cannot make.** Its column is already
    /// filled *and its blob disagrees with it* — the only shape in which "a row that has been
    /// through an ingest is not reopened" is observable at all. A fixture whose blob agreed
    /// would pass over a fill that gunzipped every card in the deck on every open.
    ///
    /// The second is the empty-string half: Scryfall omits the key for a card that makes
    /// nothing, and the fill has to answer `""` there rather than leaving the row NULL — the
    /// same rule the ingest follows, because a row filled here has to be the row the next
    /// ingest would have written. Left NULL, that card would be reopened on every read for ever.
    #[test]
    fn an_unknown_produced_mana_is_recovered_from_the_raw_blob() {
        let conn = seeded();
        // Column NULL, blob carrying the array.
        let forest = r#"{"object":"card","name":"Forest","produced_mana":["G"]}"#;
        // Column NULL, blob carrying no array at all — the ordinary spell.
        let shock = r#"{"object":"card","name":"Shock"}"#;
        // Column already filled, blob deliberately disagreeing.
        let ring = r#"{"object":"card","name":"Sol Ring","produced_mana":["W","U","B","R","G"]}"#;
        for (id, oracle, name, cn, stored, raw) in [
            ("forest", "o7", "Forest", "1", None, forest),
            ("shock", "o8", "Shock", "2", None, shock),
            ("solring", "o9", "Sol Ring", "3", Some("C"), ring),
        ] {
            conn.execute(
                "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,type_line,produced_mana,raw)
                 VALUES (?1,?2,?3,'x',?4,'en','normal','common','Land',?5,?6)",
                params![id, oracle, name, cn, stored, crate::card_row::gzip_raw(raw)],
            )
            .unwrap();
        }
        let deck = create_deck(&conn, &input("Ramp", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "forest", main, 10);
        add(&conn, deck.id, "shock", main, 1);
        add(&conn, deck.id, "solring", main, 1);

        let unset: Option<String> = conn
            .query_row(
                "SELECT produced_mana FROM cards WHERE id = 'forest'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            unset.is_none(),
            "the column is empty until the next sync — that is the case under test"
        );

        let detail = get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap();

        assert_eq!(
            card_row(&detail, "forest", main).produced_mana.as_deref(),
            Some("G"),
            "a row that predates the column is repaired from its own bulk line"
        );
        assert_eq!(
            card_row(&detail, "shock", main).produced_mana.as_deref(),
            Some(""),
            "a card that makes nothing is repaired to the empty string, not left NULL — or it \
             is gunzipped again on every open, for ever"
        );
        assert_eq!(
            card_row(&detail, "solring", main).produced_mana.as_deref(),
            Some("C"),
            "a row that already has the column is never reopened, and the blob disagreeing is \
             the only way to see it"
        );
    }

    /// `live_shortfall`: a switched-off pile is short of nothing, and the same printing in one
    /// is not a second row either.
    ///
    /// The Maybeboard is seeded `is_active = 0`, so the assertion is on the **number** and not
    /// merely on the row count: putting the same printing in both piles is what makes a lost
    /// `category_active` skip change the answer rather than quietly add a row nobody reads.
    #[test]
    fn live_shortfall_counts_an_inactive_pile_as_short_of_nothing() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(
            &conn,
            deck.id,
            "bolt-lea",
            kind_of(&conn, deck.id, "maybe"),
            3,
        );

        let rows = live_shortfall(&conn, deck.id).unwrap();

        assert_eq!(
            rows.len(),
            1,
            "the Maybeboard contributes no row of its own"
        );
        assert_eq!(rows[0].card_id, "bolt-lea");
        assert_eq!(
            rows[0].short, 4,
            "4 in the main pile; the inactive 3 are not a shortfall"
        );
        assert_eq!(
            rows[0].categories,
            vec!["Main deck".to_owned()],
            "a pile that counts toward nothing is not named as short of anything either"
        );
    }

    /// `live_shortfall`: one printing short in two **active** piles is one row for the sum, and
    /// the row names both piles.
    ///
    /// The copy in the deck's own group is what makes this the subtraction rather than the
    /// quantity — `attribute_owned` hands it to the first row in the read's order, so the two
    /// piles are short of 1 and 3 and the fold is 4.
    #[test]
    fn live_shortfall_folds_one_printing_across_two_active_piles_and_names_both() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let spells =
            crate::deck_meta::category_for_name(&conn, deck.id, LIVE, "Burn spells").unwrap();
        file_into_group(&conn, deck.id, "bolt-lea", 1);
        add(&conn, deck.id, "bolt-lea", main, 2);
        add(&conn, deck.id, "bolt-lea", spells, 3);

        let rows = live_shortfall(&conn, deck.id).unwrap();

        assert_eq!(
            rows.len(),
            1,
            "what a reader is short of is cardboard — the pile is not a term in the grain"
        );
        assert_eq!(rows[0].short, 4, "(2 - 1 owned) + 3");
        assert_eq!(
            rows[0].categories,
            vec!["Main deck".to_owned(), "Burn spells".to_owned()],
            "both piles, each once, in the deck's own order"
        );
        assert_eq!(
            rows[0].oracle_id.as_deref(),
            Some("o1"),
            "a property of the `cards` row, which is what lets the wishlist fold on to it"
        );
    }

    /// `live_shortfall`: the answer is in the deck's read order — category, then name, then row
    /// id — and not in card-id order.
    ///
    /// `Commander` is seeded at `sort_order` 0 and `Main deck` is made after the four predefined
    /// piles, so the read's order and the card ids' are exact opposites here. A `BTreeMap` keyed
    /// on the pair — the shape this fold deliberately does not use — would answer the other one.
    #[test]
    fn live_shortfall_answers_in_the_decks_read_order_and_not_by_card_id() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Angels", "modern")).unwrap();
        add(
            &conn,
            deck.id,
            "serra-lea",
            kind_of(&conn, deck.id, "commander"),
            1,
        );
        add(&conn, deck.id, "bolt-lea", main_of(&conn, deck.id), 4);

        let rows = live_shortfall(&conn, deck.id).unwrap();

        let order: Vec<&str> = rows.iter().map(|r| r.card_id.as_str()).collect();
        assert_eq!(
            order,
            vec!["serra-lea", "bolt-lea"],
            "the deck's own order; a caller wanting another one sorts what it is given"
        );
    }

    /// `missing_to_wishlist`: 4 wanted, 1 owned → an any-printing wish for 3 lands through
    /// the wishlist grain; run twice → the wish is 6 (the fold is `add_wish`'s contract, not
    /// double-counted rows); a fully-owned card adds nothing; an inactive category and the
    /// theory list never count.
    ///
    /// **Both presses pass `folder_id: None`, and the fold is why that matters.** The root is
    /// [`WISHLIST_GRAIN`](crate::schema::WISHLIST_GRAIN)'s fourth term like any other value, so
    /// two presses land on one row only because they name the same destination — not because
    /// this command has no destination to name, which is what it had until 2026-09-09. The two
    /// destinations kept apart are
    /// `the_same_card_at_the_root_and_in_a_folder_is_two_wishes`.
    #[test]
    fn missing_to_wishlist_writes_any_printing_wishes_through_the_wishlist_grain() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        // **In the deck's own group, not merely in the collection.** A shopping list is about
        // what this deck is short of, and since schema v25 a copy the reader owns but has not
        // put in the deck is a copy the deck does not have.
        file_into_group(&conn, deck.id, "bolt-lea", 1);
        file_into_group(&conn, deck.id, "serra-lea", 1);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "serra-lea", main, 1);
        // The same oracle card as the main-deck Bolts, so a scratchpad or a plan that leaked
        // into the shortfall would change the number rather than merely add a row.
        add(
            &conn,
            deck.id,
            "bolt-jp",
            kind_of(&conn, deck.id, "maybe"),
            3,
        );
        add_card(
            &conn,
            deck.id,
            "bolt-m10",
            Some(plan_pile(&conn, deck.id, main)),
            None,
            THEORY,
            None,
            3,
        )
        .unwrap();

        let touched = missing_to_wishlist(&conn, deck.id, None).unwrap();

        assert_eq!(touched, 1, "one card is short; the Angel is not");
        let wishes: Vec<(Option<String>, Option<String>, String, i64)> = conn
            .prepare("SELECT oracle_id, card_id, name, quantity FROM wishlist_entries")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            wishes,
            vec![(Some("o1".to_owned()), None, "Lightning Bolt".to_owned(), 3)],
            "any printing will do — a shopping list is not a printing preference"
        );

        assert_eq!(missing_to_wishlist(&conn, deck.id, None).unwrap(), 1);
        let (rows, quantity): (i64, i64) = conn
            .query_row(
                "SELECT count(*), sum(quantity) FROM wishlist_entries",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(
            (rows, quantity),
            (1, 6),
            "the grain folds the repeat — one line, a bigger number"
        );
    }

    // ---------------------------------------------------------------------------------------
    // Where the shopping list is filed. **Send missing to wishlist** put every card at the
    // wishlist's root until 2026-09-09 and offered no choice at all
    // ([issue #437](https://github.com/Msgaihede/mtg-grimoire/issues/437)). What makes offering
    // one safe is `WISHLIST_GRAIN`'s **fourth** term: `coalesce(folder_id, 0)` is in the
    // conflict target, so naming a folder adds a wish rather than quietly moving the one the
    // reader filed last week.
    // ---------------------------------------------------------------------------------------

    /// One folder at the root of the **wishlist's** tree. This file already builds deck folders
    /// and collection folders, so the name says which of the three cabinets is meant.
    fn wish_folder(conn: &Connection, name: &str) -> i64 {
        crate::wishlist_folders::create_folder(conn, None, name)
            .unwrap()
            .id
    }

    /// Every wish as `(oracle card, folder, copies)` in write order — this command writes an
    /// any-printing wish, so the oracle id is the one identifier every row of it carries. The
    /// folder is [`WISHLIST_GRAIN`](crate::schema::WISHLIST_GRAIN)'s fourth term, read as an
    /// `Option<i64>` so that the root is a `None` rather than a magic number and a row which
    /// quietly acquired a folder fails the comparison instead of passing a count.
    fn filed_wishes(conn: &Connection) -> Vec<(Option<String>, Option<i64>, i64)> {
        conn.prepare(
            "SELECT oracle_id, folder_id, quantity
               FROM wishlist_entries ORDER BY id",
        )
        .unwrap()
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
    }

    /// **The wishes land in the folder the press named**, which is the whole of what picking one
    /// does: the id rides on every [`crate::wishlist::WishInput`] the loop builds. Two cards
    /// short rather than one, so a build that carried the folder on the first wish and lost it
    /// afterwards has somewhere to fail.
    #[test]
    fn missing_to_wishlist_files_the_wishes_in_the_folder_it_was_given() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let ordered = wish_folder(&conn, "Ordered");
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "serra-lea", main, 2);

        assert_eq!(
            missing_to_wishlist(&conn, deck.id, Some(ordered)).unwrap(),
            2
        );

        assert_eq!(
            filed_wishes(&conn),
            vec![
                (Some("o1".to_owned()), Some(ordered), 4),
                (Some("o2".to_owned()), Some(ordered), 2),
            ],
            "both wishes are in the folder the reader pointed at, and neither is at the root"
        );
    }

    /// **A press that names no folder still files at the root**, which is where every wish this
    /// command wrote before the argument existed went, and what every caller that has not been
    /// taught about it still means.
    ///
    /// **The folder in the fixture is made and deliberately not named.** A database with no
    /// folders in it could not tell "the reader chose the root" from "there was nowhere else a
    /// wish could have gone", and it is the first of those two this case is pinning.
    #[test]
    fn missing_to_wishlist_still_files_at_the_root_when_no_folder_is_named() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        wish_folder(&conn, "Ordered");
        add(&conn, deck.id, "bolt-lea", main, 4);

        assert_eq!(missing_to_wishlist(&conn, deck.id, None).unwrap(), 1);

        assert_eq!(
            filed_wishes(&conn),
            vec![(Some("o1".to_owned()), None, 4)],
            "the root, exactly as it was before this command could be told anything else"
        );
    }

    /// **A folder that is not there is refused by name, before anything is written** — and the
    /// second deck is the half only the up-front check can answer.
    ///
    /// [`crate::wishlist::add_wish_silent`] fences this column too, but **per row**, and a deck
    /// short of nothing never reaches it: without the lookup at the top of the transaction the reader
    /// would be told the press touched `0` wishes, with nothing anywhere to say that the folder
    /// they had picked was gone. "There was nothing to buy" and "that folder is not there any
    /// more" are different answers and only one of them would have been true.
    ///
    /// The folder is **made and then deleted** rather than invented as a stray id, because that
    /// is the situation the check is for: another window emptied the cabinet between the menu
    /// opening and the button being pressed.
    #[test]
    fn a_folder_that_is_gone_is_refused_before_a_wish_is_written() {
        let conn = seeded();
        let short = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        add(&conn, short, "bolt-lea", main_of(&conn, short), 4);

        // A deck holding every copy it plays. The premise is asserted as the press itself
        // rather than as an empty [`live_shortfall`], because what the case turns on is that
        // this press reaches [`crate::wishlist::add_wish_silent`] **not once** — and a `0` from
        // a successful press is exactly the answer a deleted folder must not be able to hide
        // behind three lines further down.
        let settled = create_deck(&conn, &input("Settled", "modern")).unwrap().id;
        file_into_group(&conn, settled, "serra-lea", 2);
        add(&conn, settled, "serra-lea", main_of(&conn, settled), 2);
        assert_eq!(
            missing_to_wishlist(&conn, settled, None).unwrap(),
            0,
            "the fixture's premise: this deck is short of nothing at all"
        );

        let gone = wish_folder(&conn, "Ordered");
        crate::wishlist_folders::delete_folder(&conn, gone).unwrap();

        assert_eq!(
            missing_to_wishlist(&conn, short, Some(gone)).unwrap_err(),
            crate::deck_meta::FOLDER_GONE
        );
        assert_eq!(
            missing_to_wishlist(&conn, settled, Some(gone)).unwrap_err(),
            crate::deck_meta::FOLDER_GONE,
            "the deck with nothing to buy is told about the folder, not handed a 0"
        );
        assert_eq!(
            count(&conn, "wishlist_entries"),
            0,
            "and neither press wrote a wish — not in the folder, and not at the root either"
        );
    }

    /// **The same card at the root and then in a folder is two wishes, not one folded row.**
    /// This is what [`WISHLIST_GRAIN`](crate::schema::WISHLIST_GRAIN)'s fourth term is for, and
    /// the reason a destination on this button is an *add* rather than a move: take
    /// `coalesce(folder_id, 0)` out of the conflict target and the second press lands on the row
    /// the first one wrote and raises it to eight — the reader watching four copies they had
    /// filed at the root walk into *Ordered* as a side effect of pressing a shopping button.
    ///
    /// **The two presses are identical apart from the folder, deliberately.** Nothing about the
    /// deck changes between them — a wish moves no cardboard — so the shortfall is re-read to
    /// the same four copies of the same oracle card, and the grain's other three terms all
    /// match. Two rows can therefore only have been separated by the fourth; a fixture that
    /// varied the quantity would have passed with that term gone.
    ///
    /// **The third press is what says the fold still works**, so that "two rows" cannot be read
    /// as the upsert having been switched off: it repeats the *first* press exactly, and lands
    /// on the root's row and nowhere else.
    #[test]
    fn the_same_card_at_the_root_and_in_a_folder_is_two_wishes() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        let ordered = wish_folder(&conn, "Ordered");
        add(&conn, deck.id, "bolt-lea", main, 4);

        assert_eq!(missing_to_wishlist(&conn, deck.id, None).unwrap(), 1);
        assert_eq!(
            missing_to_wishlist(&conn, deck.id, Some(ordered)).unwrap(),
            1
        );

        assert_eq!(
            filed_wishes(&conn),
            vec![
                (Some("o1".to_owned()), None, 4),
                (Some("o1".to_owned()), Some(ordered), 4),
            ],
            "two rows of four copies, not one row of eight"
        );

        assert_eq!(missing_to_wishlist(&conn, deck.id, None).unwrap(), 1);
        assert_eq!(
            filed_wishes(&conn),
            vec![
                (Some("o1".to_owned()), None, 8),
                (Some("o1".to_owned()), Some(ordered), 4),
            ],
            "the root's wish doubled on the repeat and the folder's was not touched"
        );
    }

    /* ---------------------------------------------------------------------------------- *
     * What the press says in the activity feed. **One line, whatever it bought.**
     * ---------------------------------------------------------------------------------- */

    /// The wishlist lines in the feed, newest first.
    ///
    /// Filtered, because [`crate::activity::recent`] is a `UNION ALL` over `deck_audit` as well
    /// and every press that builds the fixture writes a deck row. An unfiltered `len()` here
    /// would be counting the fixture.
    fn wishlist_feed(conn: &Connection) -> Vec<crate::activity::ActivityEntry> {
        crate::activity::recent(conn, crate::activity::MAX_LIMIT)
            .unwrap()
            .into_iter()
            .filter(|r| r.scope == crate::activity::WISHLIST)
            .collect()
    }

    /// **A deck short of three cards writes one feed line, not three.**
    ///
    /// This press records no `deck_audit` row — nothing about the deck changed — so there was
    /// nothing to suppress against and the loop wrote one `activity` row per card until
    /// 2026-09-10. Every one of them was true, and between them they were the whole of the feed
    /// the reader had just pressed the button to check.
    ///
    /// **The two shortfalls are deliberately unequal**, because the payload's numbers are
    /// different units and a fixture where they coincide cannot tell them apart: two oracle cards
    /// short by four copies and one is `rows: 2` against `cards: 5`.
    #[test]
    fn missing_to_wishlist_records_one_activity_row_for_the_whole_press() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 4);
        add(&conn, deck.id, "serra-lea", main, 1);

        let touched = missing_to_wishlist(&conn, deck.id, None).unwrap();

        assert_eq!(touched, 2, "two cards are short");
        let rows = wishlist_feed(&conn);
        assert_eq!(rows.len(), 1, "and the press is one line, not two");
        assert_eq!(
            rows[0].kind,
            crate::activity::ADD,
            "an `add`: the reader put cards on a list, they did not import a file"
        );
        assert_eq!(rows[0].card_name, None, "a run names no one card");
        assert_eq!(rows[0].delta, 5);
        let payload: serde_json::Value = serde_json::from_str(&rows[0].payload).unwrap();
        assert_eq!(payload["rows"], 2, "two wishes");
        assert_eq!(payload["cards"], 5, "five copies across them");
        assert_eq!(payload["folder"], serde_json::Value::Null);
    }

    /// The folder the run was filed into is the one clause the line borrows from a single add.
    #[test]
    fn the_press_names_the_folder_its_run_was_filed_into() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let ordered = wish_folder(&conn, "Ordered");
        add(&conn, deck.id, "bolt-lea", main_of(&conn, deck.id), 4);

        missing_to_wishlist(&conn, deck.id, Some(ordered)).unwrap();

        // The `add`, not the `folder` row `wish_folder` wrote making the drawer — both are
        // wishlist-scoped, and the run is the one this case is about.
        let run = wishlist_feed(&conn)
            .into_iter()
            .find(|r| r.kind == crate::activity::ADD)
            .expect("the run is in the feed");
        let payload: serde_json::Value = serde_json::from_str(&run.payload).unwrap();
        assert_eq!(payload["folder"], "Ordered");
    }

    /// **A deck short of nothing writes no line at all.**
    ///
    /// The other half of the rule, and the one a guard on the recording door alone would get
    /// wrong: the press succeeds, answers `0`, and has changed neither list — so *Added 0 cards
    /// to your wishlist* would be a feed row for a press the reader never made.
    ///
    /// The comparison is against a deck that *is* short in the same database, so "no line" cannot
    /// be read as the feed answering nothing whatever.
    #[test]
    fn a_deck_short_of_nothing_writes_no_activity_row() {
        let conn = seeded();
        let settled = create_deck(&conn, &input("Settled", "modern")).unwrap().id;
        file_into_group(&conn, settled, "serra-lea", 2);
        add(&conn, settled, "serra-lea", main_of(&conn, settled), 2);

        assert_eq!(missing_to_wishlist(&conn, settled, None).unwrap(), 0);
        assert!(
            wishlist_feed(&conn).is_empty(),
            "a press that bought nothing says nothing"
        );

        // And the feed is not simply mute: a deck that really is short writes its one line.
        let short = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        add(&conn, short, "bolt-lea", main_of(&conn, short), 4);
        assert_eq!(missing_to_wishlist(&conn, short, None).unwrap(), 1);
        assert_eq!(wishlist_feed(&conn).len(), 1);
    }

    /// The rules as data, all the way out to the frontend: the nullable cells are the ones
    /// worth a fence, because `NULL` means *unlimited* here and `0` means *none*.
    #[test]
    fn the_format_specs_read_carries_every_cell_including_the_nullable_ones() {
        let conn = seeded();

        let specs = list_format_specs(&conn).unwrap();

        // 25 judged formats and `unspecified`, corpus schema 7's row.
        assert_eq!(specs.len(), 26);
        assert_eq!(specs[0].key, "standard", "sort_order, not alphabetical");
        let spec = |key: &str| specs.iter().find(|s| s.key == key).unwrap();
        let edh = spec("commander");
        assert_eq!(
            (
                edh.display_name.as_str(),
                edh.deck_min,
                edh.deck_max,
                edh.max_copies,
                edh.sideboard_max,
                edh.singleton,
                edh.requires_commander,
                edh.commander_rule.as_deref(),
                edh.life,
                edh.allows_companion,
            ),
            (
                "Commander",
                100,
                Some(100),
                Some(1),
                Some(0),
                true,
                true,
                Some("edh"),
                40,
                true
            ),
            "sideboard_max 0 is NO sideboard, and EDH still allows a companion"
        );
        let casual = spec("casual");
        assert_eq!(
            (
                casual.deck_max,
                casual.max_copies,
                casual.sideboard_max,
                casual.has_legality_data,
                casual.commander_rule.as_deref(),
            ),
            (None, None, None, false, None),
            "NULL is unlimited, and a pseudo-format checks no legality at all"
        );
        assert_eq!(
            spec("duel").restricted_semantic,
            "banned_as_commander",
            "TRAP A rides the read: `restricted` means something else here"
        );
        assert_eq!(spec("tlr").max_mana_value, Some(3));
        assert!(!spec("future").enabled_in_picker);
        assert!(!spec("gladiator").allows_companion);

        // `games` arrives **split**, which is the one cell whose storage shape and wire shape
        // differ — see [`FormatSpecRow::games`]. The three sampled here are the three answers
        // that are not the widest one, because the widest one is also the DDL default and would
        // read correct on a column the re-seed had never touched.
        assert_eq!(spec("modern").games, ["paper", "mtgo"]);
        assert_eq!(spec("historic").games, ["arena"]);
        assert_eq!(spec("penny").games, ["mtgo"]);
        assert_eq!(spec("casual").games, ["paper", "arena", "mtgo"]);
        for s in &specs {
            assert!(
                !s.games.is_empty(),
                "`{}` names no platform, so no filtered picker could ever offer it",
                s.key
            );
        }

        // `validates` rides the read, and it is false on exactly one row. `casual` is the
        // control: the loosest *judged* format, which still holds a commander zone and a
        // companion to their rules, and is therefore not the same thing as judging nothing.
        let unspecified = spec("unspecified");
        assert!(
            !unspecified.validates,
            "the format that turns validation off"
        );
        assert!(unspecified.enabled_in_picker && !unspecified.has_legality_data);
        assert_eq!(
            specs.last().unwrap().key,
            "unspecified",
            "last in the picker"
        );
        assert!(spec("casual").validates);
        assert_eq!(specs.iter().filter(|s| !s.validates).count(), 1);
        // And it is a key `valid_format` accepts, because the importer creates decks in it.
        let deck = create_deck(&conn, &input("Binder", "unspecified")).unwrap();
        assert_eq!(deck.format_key, "unspecified");
    }

    /// A deck carries a platform, it survives the round trip, and it is refused by name.
    ///
    /// **The format is not checked against it**, which is the assertion that matters most here:
    /// a Modern deck may say Arena. The pair is the reader's and the game narrows a *picker*,
    /// so a create or a patch that refused the combination would be refusing a deck over a
    /// filter — and `pickerFormats`' `keep` is what keeps such a deck's own format on screen.
    #[test]
    fn a_deck_carries_a_game_and_an_unknown_one_is_refused_by_name() {
        let conn = seeded();

        let born = create_deck(
            &conn,
            &DeckInput {
                name: "Burn".to_owned(),
                format_key: "modern".to_owned(),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            born.game_key, DEFAULT_GAME,
            "a deck nobody asked is `any`, which is the column's own default"
        );

        let arena = update_deck(
            &conn,
            born.id,
            &DeckPatch {
                game_key: Some("arena".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(arena.game_key, "arena");
        assert_eq!(
            arena.format_key, "modern",
            "setting the game moves no format — Modern is not an Arena format and the deck is \
             still a Modern deck"
        );

        let history = crate::deck_audit::list(&conn, born.id, 10).unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&history[0].payload).unwrap(),
            serde_json::json!({ "field": "game", "from": "any", "to": "arena" }),
            "the key, never a display word: `auditText.ts` is the only thing that words a row"
        );

        let err = update_deck(
            &conn,
            born.id,
            &DeckPatch {
                game_key: Some("gameboy".to_owned()),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(
            err.contains("gameboy") && err.contains("mtgo"),
            "the refusal names the value and quotes the vocabulary: {err}"
        );
        assert_eq!(
            read_deck(&conn, born.id).unwrap().unwrap().game_key,
            "arena",
            "and the refused write changed nothing"
        );

        // Blank is the DDL default rather than a wrong answer — `valid_format`'s rule, applied
        // to the column beside it, so a caller that sends `""` gets a working deck.
        let back = update_deck(
            &conn,
            born.id,
            &DeckPatch {
                game_key: Some("  ".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(back.game_key, DEFAULT_GAME);
    }

    // Undoing a game change is `deck_undo.rs`'s `deck_update (game)` case, driven there over
    // the same sweep every other deck-level column goes through.

    #[test]
    fn deck_card_and_format_spec_json_use_the_camel_case_names_the_frontend_expects() {
        let value = serde_json::to_value(DeckCardRow {
            id: 7,
            card_id: "bolt-lea".to_owned(),
            category_id: 2,
            category_name: "Main deck".to_owned(),
            category_kind: "main".to_owned(),
            category_active: true,
            variant: "live".to_owned(),
            label_id: Some(5),
            label_name: Some("Flex".to_owned()),
            label_color: Some("amber".to_owned()),
            quantity: 4,
            name: "Lightning Bolt".to_owned(),
            set_code: "lea".to_owned(),
            set_name: Some("Limited Edition Alpha".to_owned()),
            collector_number: "161".to_owned(),
            lang: "en".to_owned(),
            needs_review: None,
            oracle_id: Some("o1".to_owned()),
            mana_cost: Some("{R}".to_owned()),
            cmc: Some(1.0),
            type_line: Some("Instant".to_owned()),
            oracle_text: Some("Deal 3 damage.".to_owned()),
            colors: Some("R".to_owned()),
            color_identity: Some("R".to_owned()),
            legalities: Some(r#"{"modern":"legal"}"#.to_owned()),
            power: None,
            toughness: None,
            layout: Some("normal".to_owned()),
            rarity: Some("common".to_owned()),
            faces: None,
            game_changer: Some(false),
            game_changer_category: None,
            finishes: Some(r#"["nonfoil","foil"]"#.to_owned()),
            ever_uncommon: false,
            unit_price: Some(400.0),
            // Set rather than `None`, so the wire name is pinned by a value the frontend can
            // tell from an absent key: `finish` is what every deck surface reads to draw the
            // sheen and what every card command addresses by.
            finish: Some("foil".to_owned()),
            // The printing's, not the row's: this deck sleeves the foil copy, and the column
            // beside it is what names which foil that is.
            promo_types: Some(r#"["surgefoil"]"#.to_owned()),
            // **The empty string rather than `None`**, and that is the assertion: a Bolt makes
            // no mana, so the wire has to carry `""` where an un-migrated row carries `null`.
            // A `None` here would pin the key's spelling and nothing about the three states.
            produced_mana: Some(String::new()),
            owned_quantity: 3,
        })
        .unwrap();
        assert_eq!(
            value,
            serde_json::json!({
                "id": 7, "cardId": "bolt-lea", "categoryId": 2, "categoryName": "Main deck",
                "categoryKind": "main", "categoryActive": true, "variant": "live",
                "labelId": 5, "labelName": "Flex", "labelColor": "amber", "quantity": 4,
                "name": "Lightning Bolt", "setCode": "lea",
                "setName": "Limited Edition Alpha", "collectorNumber": "161",
                "lang": "en", "needsReview": null, "oracleId": "o1", "manaCost": "{R}",
                "cmc": 1.0, "typeLine": "Instant", "oracleText": "Deal 3 damage.",
                "colors": "R", "colorIdentity": "R",
                "legalities": "{\"modern\":\"legal\"}", "power": null, "toughness": null,
                "layout": "normal", "rarity": "common", "faces": null,
                "gameChanger": false, "gameChangerCategory": null,
                "finishes": "[\"nonfoil\",\"foil\"]",
                "everUncommon": false, "unitPrice": 400.0, "finish": "foil",
                "promoTypes": "[\"surgefoil\"]",
                "producedMana": "",
                "ownedQuantity": 3
            })
        );

        let conn = seeded();
        let spec = serde_json::to_value(&list_format_specs(&conn).unwrap()[11]).unwrap();
        assert_eq!(
            spec,
            serde_json::json!({
                "key": "commander", "displayName": "Commander", "enabledInPicker": true,
                "deckMin": 100, "deckMax": 100, "maxCopies": 1, "sideboardMax": 0,
                "singleton": true, "requiresCommander": true, "commanderRule": "edh",
                "life": 40, "restrictedSemantic": "max_one", "hasLegalityData": true,
                "maxManaValue": null, "allowsCompanion": true, "sortOrder": 12,
                // An **array**, not the comma-joined string the column holds: the split is
                // `list_format_specs`' and this is what pins that it happens before the wire.
                "games": ["paper"],
                // Corpus schema 7: a JSON boolean, which is what `FormatSpec.validates` mirrors.
                "validates": true
            })
        );

        // The wrapper the command actually answers with: an empty deck still names its four
        // categories, because that is what the editor draws before anything is in it.
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let detail =
            serde_json::to_value(get_deck(&conn, deck.id, LIVE, ANY_MARKET).unwrap().unwrap())
                .unwrap();
        assert_eq!(detail["deck"]["formatKey"], "modern");
        assert_eq!(detail["cards"], serde_json::json!([]));
        assert_eq!(detail["labels"], serde_json::json!([]));
        assert_eq!(detail["categories"].as_array().unwrap().len(), 4);
        assert_eq!(detail["categories"][0]["name"], "Commander");
        assert_eq!(detail["categories"][0]["isActive"], true);
    }

    // ---- the folder rule's three reads ------------------------------------------------
    //
    // [`played_keys`], [`plays_card`] and [`decks_playing`] answer one question from three
    // ends, so the cases below are written to pin the parts they *share* — the oracle match,
    // the `live` fence and the orphan fallback — in more than one of them at a time. A rule
    // that is right in one read and wrong in another is a deck that lists a card and refuses
    // its copies.

    /// A pile of the deck's own beside `Main deck`, so a card can sit in two of them.
    /// [`main_of`]'s call, one name over.
    fn side_of(conn: &Connection, deck_id: i64) -> i64 {
        crate::deck_meta::category_for_name(conn, deck_id, LIVE, "Sideboard").unwrap()
    }

    #[test]
    fn a_decks_played_keys_are_its_oracle_cards_each_once() {
        // Two printings of one card in two piles is **one** key: the caller is asking which
        // cards the deck plays, not how many rows say so.
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let side = side_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 4);
        add(&conn, deck, "bolt-m10", side, 1);
        add(&conn, deck, "serra-lea", main, 1);

        assert_eq!(
            played_keys(&conn, deck).unwrap(),
            vec!["o1".to_owned(), "o2".to_owned()]
        );
    }

    #[test]
    fn a_card_a_deck_only_plans_is_not_played() {
        // **A plan holds no cards** — `collection_alloc::THEORY_HOLDS_NOTHING`, read as the
        // reason the `variant` clause is in all three statements. Drop it from any one of them
        // and copies can be filed into a deck against a row that claims nothing.
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let plan_main = plan_pile(&conn, deck, main);
        add_card(
            &conn,
            deck,
            "serra-lea",
            Some(plan_main),
            None,
            THEORY,
            None,
            1,
        )
        .unwrap();

        assert_eq!(played_keys(&conn, deck).unwrap(), Vec::<String>::new());
        assert!(!plays_card(&conn, deck, "serra-lea").unwrap());
        assert_eq!(
            decks_playing(&conn, &["o2".to_owned()]).unwrap(),
            Vec::<i64>::new()
        );
    }

    #[test]
    fn a_printing_the_corpus_has_lost_is_played_under_its_own_id() {
        // `cards` is dropped and recreated on every sync and `deck_cards.card_id` is a soft
        // reference, so a deck row can name a printing nothing in the corpus knows. It is still
        // on the reader's list, so the deck still plays it — and the only name left to play it
        // under is the printing id itself. An inner join, or a bare `OR` over the two nullable
        // columns, loses this row silently.
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-jp", main, 1);
        conn.execute("DELETE FROM cards WHERE id = 'bolt-jp'", [])
            .unwrap();

        assert_eq!(
            played_keys(&conn, deck).unwrap(),
            vec!["bolt-jp".to_owned()]
        );
        assert!(
            plays_card(&conn, deck, "bolt-jp").unwrap(),
            "an orphaned entry still has its printing id, and so does the row it matches"
        );
        assert!(
            !plays_card(&conn, deck, "bolt-lea").unwrap(),
            "and a row that no longer names an oracle card cannot be reached through one"
        );
        assert_eq!(
            decks_playing(&conn, &["bolt-jp".to_owned()]).unwrap(),
            vec![deck]
        );
    }

    #[test]
    fn a_deck_that_lists_one_printing_plays_every_other_one() {
        // "A Bolt is a Bolt", read from the filing end: a deck listing the Alpha Bolt plays the
        // M10 copies in the binder, and a fence matching the exact printing would refuse a reader
        // their own cards. This was `owned_by_oracle`'s rule and `release_group_copies`' too
        // until 2026-09-07; both narrowed to the printing that day and `PLAYED_KEY` did not.
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 1);

        assert!(
            plays_card(&conn, deck, "bolt-lea").unwrap(),
            "the printing it lists"
        );
        assert!(
            plays_card(&conn, deck, "bolt-m10").unwrap(),
            "and another printing of the same card"
        );
        assert!(
            !plays_card(&conn, deck, "serra-lea").unwrap(),
            "but not a card it has never listed"
        );
        assert!(
            !plays_card(&conn, deck, "no-such-printing").unwrap(),
            "and not an id `cards` has never heard of"
        );
    }

    #[test]
    fn only_a_deck_that_plays_every_key_is_answered() {
        let conn = seeded();
        let both = create_deck(&conn, &input("Both", "modern")).unwrap().id;
        let one = create_deck(&conn, &input("One", "modern")).unwrap().id;
        add(&conn, both, "bolt-lea", main_of(&conn, both), 1);
        add(&conn, both, "serra-lea", main_of(&conn, both), 1);
        add(&conn, one, "bolt-m10", main_of(&conn, one), 1);

        assert_eq!(
            decks_playing(&conn, &["o1".to_owned()]).unwrap(),
            vec![both, one]
        );
        assert_eq!(
            decks_playing(&conn, &["o1".to_owned(), "o2".to_owned()]).unwrap(),
            vec![both],
            "`AND`, not `OR` — a deck short of one of the cards is not an answer"
        );
    }

    #[test]
    fn a_card_in_two_piles_is_one_key_and_no_keys_is_no_decks() {
        // **The `count(DISTINCT …)` pin.** A plain `count(…)` counts *rows*, so this deck would
        // read as playing two cards: the one-key question would drop it and the two-key
        // question would wrongly answer it. Both directions are asserted, because a mutation
        // that only breaks one of them is a mutation half a test catches.
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        let side = side_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 4);
        add(&conn, deck, "bolt-m10", side, 1);

        assert_eq!(
            decks_playing(&conn, &["o1".to_owned()]).unwrap(),
            vec![deck],
            "two rows of one card are one card"
        );
        assert_eq!(
            decks_playing(&conn, &["o1".to_owned(), "o2".to_owned()]).unwrap(),
            Vec::<i64>::new(),
            "and are not two cards"
        );
        assert_eq!(
            decks_playing(&conn, &["o1".to_owned(), "o1".to_owned()]).unwrap(),
            vec![deck],
            "one card named twice is one card, so the `HAVING` stays satisfiable"
        );
        assert_eq!(
            decks_playing(&conn, &[]).unwrap(),
            Vec::<i64>::new(),
            "and nobody plays nothing"
        );
    }

    // ---------------------------------------------------------------------------------------
    // Schema v40 — the third deck kind. A **Virtual** deck tracks a list the reader does not
    // own cardboard for, so it keeps one live list and has no integration with the collection
    // or the wishlist at all. The kind is `theory_enabled`/`virtual_only` read as one pair.
    // ---------------------------------------------------------------------------------------

    /// A virtual create, spelled once so the tests below read as being about the kind.
    fn virtual_input(name: &str) -> DeckInput {
        DeckInput {
            name: name.to_owned(),
            format_key: "modern".to_owned(),
            virtual_only: Some(true),
            ..Default::default()
        }
    }

    /// Does this deck have a `collection_folders` row standing for it? [`group_of`]'s question
    /// asked in the form a virtual deck can answer — that helper panics, deliberately, because
    /// every deck it was written for has one.
    fn has_group(conn: &Connection, deck_id: i64) -> bool {
        deck_group(conn, deck_id).unwrap().is_some()
    }

    /// The deck's kind as the pair that spells it.
    fn kind_pair(conn: &Connection, deck_id: i64) -> (bool, bool) {
        conn.query_row(
            "SELECT theory_enabled, virtual_only FROM decks WHERE id = ?1",
            params![deck_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap()
    }

    /// **A virtual deck is born without a group, and that absence is the feature.**
    ///
    /// [`owned_by_printing`] joins `collection_folders` on `deck_id`, so a deck with no such row
    /// answers 0 owned everywhere with no branch of its own — which is why the alternative, an
    /// empty group nothing may write to, would have been a row every reader had to remember was
    /// special. The ordinary deck beside it is what says the `if` is a condition rather than a
    /// removal.
    #[test]
    fn a_virtual_deck_is_created_with_no_collection_group() {
        let conn = seeded();

        let cardboard = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let tracked = create_deck(&conn, &virtual_input("Arena Burn")).unwrap();

        assert!(tracked.virtual_only, "the row says what kind it is");
        assert!(!cardboard.virtual_only);
        assert!(
            !has_group(&conn, tracked.id),
            "a deck that owns no cardboard has no drawer to keep it in"
        );
        assert!(
            has_group(&conn, cardboard.id),
            "and every other deck still gets one"
        );
        assert_eq!(
            count(&conn, "collection_folders WHERE kind = 'deck'"),
            1,
            "exactly one group, for the one deck that can hold cards"
        );

        // And it is a deck in every other respect: the four predefined categories are there,
        // because a virtual deck is a list the reader files exactly like any other.
        assert_eq!(
            count(
                &conn,
                &format!("deck_categories WHERE deck_id = {}", tracked.id)
            ),
            4
        );
    }

    /// **Setting one half of the kind clears the other, in the values bound.**
    ///
    /// `1/1` names none of the three kinds, and this is the only thing standing between the
    /// database and it — `ALTER TABLE … ADD COLUMN` takes no table-level `CHECK`, so there is no
    /// DDL fence to fall back on. Both directions, because [`deck_kind`] is two arms.
    #[test]
    fn setting_either_half_of_the_kind_clears_the_other() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;

        // Theory on. Nothing to clear yet, and the pair is the ordinary one.
        update_deck(
            &conn,
            deck,
            &DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(kind_pair(&conn, deck), (true, false));

        // Virtual on, and the plan goes with it — the patch names one column and two move.
        let row = update_deck(
            &conn,
            deck,
            &DeckPatch {
                virtual_only: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(kind_pair(&conn, deck), (false, true));
        assert!(
            row.virtual_only && !row.theory_enabled,
            "and the row agrees"
        );

        // And back the other way: turning the plan on takes the deck out of virtual.
        update_deck(
            &conn,
            deck,
            &DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(kind_pair(&conn, deck), (true, false));

        // A patch that asks for both — a caller's bug, since every dialog sends one — resolves
        // to the harmless half. Becoming virtual files a drawer of the reader's cardboard away;
        // turning a plan on moves rows between two of the deck's own lists.
        let deck_b = create_deck(&conn, &input("Storm", "modern")).unwrap().id;
        update_deck(
            &conn,
            deck_b,
            &DeckPatch {
                theory_enabled: Some(true),
                virtual_only: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            kind_pair(&conn, deck_b),
            (true, false),
            "an ambiguous press must not be the one that empties a drawer"
        );

        // And turning a flag *off* names no kind at all, so it clears nothing: a patch that
        // switches the plan off leaves an ordinary deck ordinary rather than making it virtual.
        update_deck(
            &conn,
            deck_b,
            &DeckPatch {
                theory_enabled: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(kind_pair(&conn, deck_b), (false, false));
    }

    /// **Both columns moving is both history rows**, even though the patch names one.
    ///
    /// The reader turned a theory deck virtual, which is two changes they made in one press and
    /// can look up separately months later. A history built off the raw patch would record the
    /// half that was spelled and leave the drawer saying a deck became virtual while its plan
    /// silently went out.
    #[test]
    fn turning_a_theory_deck_virtual_records_both_changes() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        update_deck(
            &conn,
            deck,
            &DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                virtual_only: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let history = crate::deck_audit::list(&conn, deck, 20).unwrap();
        let fields: Vec<String> = history
            .iter()
            .filter_map(|row| {
                let payload: serde_json::Value = serde_json::from_str(&row.payload).unwrap();
                payload
                    .get("field")
                    .and_then(|f| f.as_str())
                    .map(str::to_owned)
            })
            .collect();
        assert!(
            fields.iter().any(|f| f == "virtualOnly"),
            "the change the reader asked for, in {fields:?}"
        );
        assert_eq!(
            fields.iter().filter(|f| *f == "theory").count(),
            2,
            "one row switching the plan on and one switching it off with the kind, in {fields:?}"
        );
    }

    /// **Becoming virtual puts the deck's cardboard back on the reader's desk and takes the
    /// drawer away.**
    ///
    /// Every copy the group held is in `Recently removed` — where `deck_clear`, the category
    /// cascade, the import's `replace` arm and [`delete_deck`] all put copies — and the
    /// `collection_folders` row is gone, which is what makes the deck's owned readout 0 with no
    /// branch anywhere. The **unclaimed** copy is in the fixture on purpose: the group is
    /// emptied by two calls in an order that matters, and a fixture holding only what the live
    /// list claims would pass with either one of them missing.
    #[test]
    fn becoming_virtual_files_the_group_into_recently_removed_and_drops_it() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 2);
        file_into_group(&conn, deck, "bolt-lea", 2);
        // Held over what the list names, and a printing the list does not name at all — the two
        // shapes `release_unclaimed_copies` exists for.
        file_into_group(&conn, deck, "bolt-lea", 1);
        file_into_group(&conn, deck, "serra-lea", 3);
        let group = group_of(&conn, deck);
        assert_eq!(folder_copies(&conn, group, "bolt-lea"), 3);

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                virtual_only: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        assert!(
            !has_group(&conn, deck),
            "the drawer goes with the cardboard"
        );
        let removed = removed_group(&conn);
        assert_eq!(
            folder_copies(&conn, removed, "bolt-lea"),
            3,
            "every copy, claimed and surplus alike"
        );
        assert_eq!(
            folder_copies(&conn, removed, "serra-lea"),
            3,
            "including a printing the live list never named"
        );
        // Nothing was destroyed and nothing was scattered to the root: the reader still owns
        // six cards and every one of them is in the holding area.
        assert_eq!(
            count(&conn, "collection_entries WHERE folder_id IS NULL"),
            0,
            "`ON DELETE SET NULL` must never be what moves these rows"
        );
        // And the deck still lists what it lists — this is a change of kind, not a clear.
        let detail = get_deck(&conn, deck, LIVE, ANY_MARKET).unwrap().unwrap();
        assert_eq!(card_row(&detail, "bolt-lea", main).quantity, 2);
        assert_eq!(
            card_row(&detail, "bolt-lea", main).owned_quantity,
            0,
            "and owns none of it, by the join finding no group"
        );
    }

    /// **Ceasing to be virtual makes the group again**, which is the only way back: a deck with
    /// no group can hold nothing, and `collection_alloc::collection_to_deck` refuses in words
    /// when there is none.
    #[test]
    fn ceasing_to_be_virtual_recreates_the_group() {
        let conn = seeded();
        let deck = create_deck(&conn, &virtual_input("Arena Burn")).unwrap().id;
        assert!(!has_group(&conn, deck));

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                virtual_only: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        assert!(has_group(&conn, deck), "it can hold cards again");
        assert_eq!(
            folder_copies(&conn, group_of(&conn, deck), "bolt-lea"),
            0,
            "and the new drawer is empty"
        );
        assert_eq!(
            count(&conn, "collection_folders WHERE kind = 'deck'"),
            1,
            "one group, not two — the partial unique index would have said so loudly"
        );
    }

    /// **A virtual deck that somehow still has a group can be made Regular** (issue #1113).
    /// Before the journal settled the group, a Ctrl+Z of a switch to Regular left exactly this
    /// state on a reader's disk, and the unconditional INSERT answered "UNIQUE constraint failed"
    /// to every later switch — and to turning Theory on, which forces Virtual off.
    #[test]
    fn ceasing_to_be_virtual_keeps_a_group_that_is_already_there() {
        let conn = seeded();
        let deck = create_deck(&conn, &virtual_input("Arena Burn")).unwrap().id;
        // The wedged state, by hand: virtual, with the group the undone press left behind.
        create_deck_group(&conn, deck, "Arena Burn").unwrap();
        let group = group_of(&conn, deck);

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                virtual_only: Some(false),
                ..Default::default()
            },
        )
        .expect("the switch is not wedged");

        assert_eq!(
            group_of(&conn, deck),
            group,
            "the group it had, not a second"
        );
        assert_eq!(count(&conn, "collection_folders WHERE kind = 'deck'"), 1);
    }

    /// Switch a deck's kind with one `deck_update`, as Deck settings' kind group does.
    fn set_kind(conn: &Connection, deck: i64, theory: bool, virtual_only: bool) {
        update_deck(
            conn,
            deck,
            &DeckPatch {
                theory_enabled: Some(theory),
                virtual_only: Some(virtual_only),
                ..Default::default()
            },
        )
        .unwrap();
    }

    /// **Issue #1768, the reporter's own press**: a Theory + Actual deck switched to Virtual by
    /// accident and straight back. The lists always came back; the copies did not — the group
    /// was made again empty, and every card had to be assigned to the deck again by hand. Now
    /// every copy the group held, claimed and surplus alike, is back in it, `Recently removed` is
    /// as it was, and the ledger that made it possible is gone.
    #[test]
    fn switching_to_virtual_and_back_gives_the_deck_its_copies_back() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 2);
        file_into_group(&conn, deck, "bolt-lea", 3);
        file_into_group(&conn, deck, "serra-lea", 1);
        set_kind(&conn, deck, true, false);
        let removed = removed_group(&conn);

        set_kind(&conn, deck, false, true);
        assert!(!has_group(&conn, deck), "Virtual still holds no cardboard");
        assert_eq!(folder_copies(&conn, removed, "bolt-lea"), 3);
        assert_eq!(
            count(&conn, "deck_parked_copies"),
            2,
            "one row per group row"
        );

        set_kind(&conn, deck, true, false);
        let group = group_of(&conn, deck);
        assert_eq!(
            folder_copies(&conn, group, "bolt-lea"),
            3,
            "every Bolt is back"
        );
        assert_eq!(
            folder_copies(&conn, group, "serra-lea"),
            1,
            "and the copy no list named, which was the deck's too"
        );
        assert_eq!(folder_copies(&conn, removed, "bolt-lea"), 0);
        assert_eq!(folder_copies(&conn, removed, "serra-lea"), 0);
        assert_eq!(count(&conn, "deck_parked_copies"), 0, "the ledger is spent");
        // The lists are where they were too: the plan holds the Bolts, Actual holds nothing.
        let plan = get_deck(&conn, deck, THEORY, ANY_MARKET).unwrap().unwrap();
        assert_eq!(
            plan.cards
                .iter()
                .filter(|c| c.card_id == "bolt-lea")
                .map(|c| c.quantity)
                .sum::<i64>(),
            2
        );
    }

    /// **Only this deck's copies come back** — `Recently removed` is shared, and a Bolt that was
    /// already waiting there from somewhere else stays waiting after the switch back.
    #[test]
    fn switching_back_takes_only_what_this_deck_parked() {
        let conn = seeded();
        let removed = removed_group(&conn);
        let elsewhere = own(&conn, "bolt-lea", 2);
        crate::collection_folders::refile_entry(&conn, elsewhere, Some(removed)).unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        file_into_group(&conn, deck, "bolt-lea", 3);

        set_kind(&conn, deck, false, true);
        assert_eq!(
            folder_copies(&conn, removed, "bolt-lea"),
            5,
            "folded into one row with the two already there"
        );

        set_kind(&conn, deck, false, false);
        assert_eq!(folder_copies(&conn, group_of(&conn, deck), "bolt-lea"), 3);
        assert_eq!(
            folder_copies(&conn, removed, "bolt-lea"),
            2,
            "the two that were never the deck's stay put"
        );
    }

    /// **A copy the reader moved on from `Recently removed` meanwhile stays where they put it**:
    /// the switch back takes what is still waiting, clamped per row, and forgets the rest.
    #[test]
    fn switching_back_leaves_a_copy_the_reader_has_filed_elsewhere_since() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        file_into_group(&conn, deck, "bolt-lea", 3);
        set_kind(&conn, deck, false, true);
        let removed = removed_group(&conn);
        let waiting: i64 = conn
            .query_row(
                "SELECT id FROM collection_entries WHERE folder_id = ?1 AND card_id = 'bolt-lea'",
                params![removed],
                |r| r.get(0),
            )
            .unwrap();
        crate::collection_folders::take_copies(&conn, waiting, 1, None).unwrap();

        set_kind(&conn, deck, false, false);
        assert_eq!(folder_copies(&conn, group_of(&conn, deck), "bolt-lea"), 2);
        assert_eq!(
            count(
                &conn,
                "collection_entries WHERE folder_id IS NULL AND card_id = 'bolt-lea'"
            ),
            1,
            "the one at the root is the reader's decision"
        );
        assert_eq!(count(&conn, "deck_parked_copies"), 0);
    }

    /// Deleting a parked deck takes its ledger with it — whether or not this connection enforces
    /// the foreign key — so a later deck given the same id cannot reclaim its copies.
    #[test]
    fn deleting_a_parked_deck_forgets_its_ledger() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        file_into_group(&conn, deck, "bolt-lea", 3);
        set_kind(&conn, deck, false, true);
        assert_eq!(count(&conn, "deck_parked_copies"), 1);

        delete_deck(&conn, deck).unwrap();
        assert_eq!(count(&conn, "deck_parked_copies"), 0);
        assert_eq!(
            folder_copies(&conn, removed_group(&conn), "bolt-lea"),
            3,
            "and the copies wait in `Recently removed`, as a deleted deck's always do"
        );
    }

    /// The group is made under the name the deck is called **after** the patch, because the
    /// rename in the same press has already run — a drawer labelled with a name the gallery
    /// stopped using in this very transaction is the failure the ordering prevents.
    #[test]
    fn a_rename_that_leaves_virtual_names_the_new_group_after_the_new_name() {
        let conn = seeded();
        let deck = create_deck(&conn, &virtual_input("Arena Burn")).unwrap().id;

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                name: Some("  Paper Burn  ".to_owned()),
                virtual_only: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        let name: String = conn
            .query_row(
                "SELECT name FROM collection_folders WHERE deck_id = ?1",
                params![deck],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            name, "Paper Burn",
            "the trimmed name the deck itself got, not the one it had"
        );
    }

    /// **Becoming virtual does not pour the live list into a plan.** [`update_deck`]'s theory
    /// move reads the *resolved* half of the pair, which the kind forces off on the way in —
    /// reading the raw patch field would leave a `{theoryEnabled: false, virtualOnly: true}` one
    /// careless edit away from moving every row of a deck that is about to own nothing.
    #[test]
    fn becoming_virtual_never_moves_the_live_list_into_theory() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 4);

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                theory_enabled: Some(false),
                virtual_only: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let live = get_deck(&conn, deck, LIVE, ANY_MARKET).unwrap().unwrap();
        assert_eq!(
            card_row(&live, "bolt-lea", main).quantity,
            4,
            "the one list a virtual deck keeps is still there"
        );
        assert_eq!(
            count(
                &conn,
                &format!("deck_cards WHERE deck_id = {deck} AND variant = 'theory'")
            ),
            0
        );
    }

    /// And the move the theory switch has always made still happens, unchanged — the fence
    /// above narrowed nothing it was not meant to.
    #[test]
    fn the_theory_move_still_runs_on_the_press_it_always_ran_on() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 4);

        update_deck(
            &conn,
            deck,
            &DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(
            count(
                &conn,
                &format!("deck_cards WHERE deck_id = {deck} AND variant = 'live'")
            ),
            0,
            "the live list moved across"
        );
        assert_eq!(
            count(
                &conn,
                &format!("deck_cards WHERE deck_id = {deck} AND variant = 'theory'")
            ),
            1
        );
    }

    /// **A copy of a virtual deck is a virtual deck**, group skipped with it. The columns are
    /// answers *about the deck* that a duplicate inherits — and this one runs the failure the
    /// other way from the theory marks': `DEFAULT 0` means a copy that forgot it would come back
    /// *more* connected to the collection than its original, offering to buy cards for a list
    /// that exists because the reader owns none of it.
    #[test]
    fn duplicating_a_virtual_deck_makes_a_virtual_deck() {
        let conn = seeded();
        let deck = create_deck(&conn, &virtual_input("Arena Burn")).unwrap().id;
        let main = main_of(&conn, deck);
        add(&conn, deck, "bolt-lea", main, 4);

        let copy = duplicate_deck(&conn, deck).unwrap();

        assert!(copy.virtual_only, "the kind came across");
        assert!(
            !has_group(&conn, copy.id),
            "and so did the absence the kind implies"
        );
        assert_eq!(count(&conn, "collection_folders WHERE kind = 'deck'"), 0);

        // And an ordinary deck's copy is still an ordinary deck with a group of its own, which
        // is what says the carry is a copy rather than a constant.
        let cardboard = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let cardboard_copy = duplicate_deck(&conn, cardboard).unwrap();
        assert!(!cardboard_copy.virtual_only);
        assert!(has_group(&conn, cardboard_copy.id));
    }

    /// **A virtual deck refuses the shopping list, by name.**
    ///
    /// This is the press that would otherwise succeed loudly and wrongly: [`live_shortfall`]
    /// reads what the deck plays against what its group holds, a virtual deck has no group, so
    /// every card in it comes back missing and the button would put the whole decklist on the
    /// reader's wishlist — a hundred cards they never meant to buy. The ordinary deck beside it
    /// is what says the refusal is a condition rather than a break.
    #[test]
    fn missing_to_wishlist_refuses_a_virtual_deck() {
        let conn = seeded();
        let tracked = create_deck(&conn, &virtual_input("Arena Burn")).unwrap().id;
        let main = main_of(&conn, tracked);
        add(&conn, tracked, "bolt-lea", main, 4);

        let err = missing_to_wishlist(&conn, tracked, None).unwrap_err();
        assert_eq!(err, VIRTUAL_HOLDS_NOTHING);
        assert_eq!(
            count(&conn, "wishlist_entries"),
            0,
            "and nothing reached the wishlist"
        );

        let cardboard = create_deck(&conn, &input("Burn", "modern")).unwrap().id;
        let cardboard_main = main_of(&conn, cardboard);
        add(&conn, cardboard, "bolt-lea", cardboard_main, 4);
        assert_eq!(
            missing_to_wishlist(&conn, cardboard, None).unwrap(),
            1,
            "the same press on a deck about cardboard still works"
        );
    }

    /// [`is_virtual`] answers the fact and refuses nothing — the five modules that call it each
    /// word their own refusal, and a deck that is not there is `false` rather than a second,
    /// differently-worded sentence in front of a state every caller already handles.
    #[test]
    fn is_virtual_answers_the_fact_and_reads_a_missing_deck_as_false() {
        let conn = seeded();
        let tracked = create_deck(&conn, &virtual_input("Arena Burn")).unwrap().id;
        let cardboard = create_deck(&conn, &input("Burn", "modern")).unwrap().id;

        assert!(is_virtual(&conn, tracked).unwrap());
        assert!(!is_virtual(&conn, cardboard).unwrap());
        assert!(
            !is_virtual(&conn, 9_999).unwrap(),
            "a stale id is not this function's refusal to make"
        );
    }

    /// **The tile's two numbers describe one pile**, which is the whole of [`deck_values_for`]'s
    /// contract: `variant = 'live'`, an active category, and one of the three kinds
    /// [`DeckRow::card_count`] counts. The deck below holds a copy of every case at once —
    /// main, commander, an active Maybeboard, the two kinds played *beside* the deck, and a
    /// category of the reader's own switched off — so a filter written one term short is a
    /// wrong number here rather than a case nobody seeded.
    ///
    /// The prices are picked so each excluded pile would be *visible* if it leaked: the
    /// sideboard's four Serra Angels and the companion's would add $5 to a $921.50 deck, and a
    /// switched-off pile would add $360. A fixture priced flat would let three of the five
    /// terms be dropped with the assertion still passing.
    #[test]
    fn a_decks_value_counts_the_same_cards_its_card_count_does() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        let commander = kind_of(&conn, deck.id, "commander");
        let maybe = kind_of(&conn, deck.id, "maybe");
        let bench = crate::deck_meta::category_for_name(&conn, deck.id, LIVE, "Bench").unwrap();

        add(&conn, deck.id, "bolt-lea", main, 2); // 2 × 400.00 = 800.00
        add(&conn, deck.id, "serra-lea", commander, 1); // 1 × 120.00 = 120.00
        crate::deck_meta::set_category_active(&conn, maybe, true).unwrap();
        add(&conn, deck.id, "bolt-m10", maybe, 1); // 1 ×   1.50 =   1.50

        // Played beside the deck rather than in it — CR 100.4a for the sideboard and EDH's
        // "effectively a 101st card" for the companion. Both are outside `card_count`, so both
        // are outside the value.
        add(
            &conn,
            deck.id,
            "serra-8ed",
            kind_of(&conn, deck.id, "side"),
            4,
        );
        add(
            &conn,
            deck.id,
            "serra-8ed",
            kind_of(&conn, deck.id, "companion"),
            1,
        );
        // And a category switched off counts toward nothing, kind or no kind.
        add(&conn, deck.id, "serra-lea", bench, 3);
        crate::deck_meta::set_category_active(&conn, bench, false).unwrap();

        let rows = deck_values_for(&conn, ANY_MARKET).unwrap();

        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].deck_id, deck.id);
        assert_eq!(
            rows[0].value,
            Some(921.50),
            "the two piles beside the deck and the pile switched off are worth nothing here"
        );
        assert_eq!(rows[0].unpriced, 0);
        assert_eq!(
            read_deck(&conn, deck.id).unwrap().unwrap().card_count,
            4,
            "and the count over the same rows is the four copies the value is made of"
        );
    }

    /// **A plan holds no cards**, so it is worth nothing on a tile — [`LIVE`]'s rule, which
    /// [`DeckRow::card_count`] already states and this number has to state the same way. The
    /// theory row is deliberately the expensive one: a query that summed both variants would
    /// read $880 over a deck the gallery captions as holding one card.
    #[test]
    fn a_theory_row_is_not_counted() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-lea", main, 1);
        add_card(
            &conn,
            deck.id,
            "serra-lea",
            Some(plan_pile(&conn, deck.id, main)),
            None,
            THEORY,
            None,
            4,
        )
        .unwrap();

        let rows = deck_values_for(&conn, ANY_MARKET).unwrap();

        assert_eq!(
            rows[0].value,
            Some(400.00),
            "the plan's four Angels are not the deck's"
        );
        assert_eq!(
            rows[0].unpriced, 0,
            "and a theory row is not an unpriced copy either — it is not a copy at all"
        );
    }

    /// **`None`, never `Some(0.0)`** — [`DeckValue::value`]'s rule and
    /// [`crate::collection_folders::CollectionFolderSummary::value`]'s reason: a tile has no
    /// room for the collection header's "n unpriced" note, so a deck of cards the feed has
    /// never heard of would otherwise read as a deck worth nothing rather than as a deck this
    /// marketplace cannot price.
    ///
    /// `bolt-jp` is the fixture's unpriced printing — its `prices` blob is NULL, which is what
    /// "in `cards` and absent from the feed" looks like from a price expression.
    #[test]
    fn a_deck_with_nothing_priced_answers_null_and_not_zero() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Untranslated", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-jp", main, 3);

        let rows = deck_values_for(&conn, ANY_MARKET).unwrap();
        assert_eq!(rows[0].value, None, "no price is not a price of zero");
        assert_eq!(rows[0].unpriced, 3, "copies, not rows");

        // And an unpriced copy beside a priced one is still counted rather than folded into the
        // total at zero — the point of shipping the two numbers together.
        add(&conn, deck.id, "bolt-lea", main, 1);
        let rows = deck_values_for(&conn, ANY_MARKET).unwrap();
        assert_eq!(rows[0].value, Some(400.00));
        assert_eq!(rows[0].unpriced, 3);
    }

    /// **Every deck gets a row**, so the caller can index by id with no missing-key branch. A
    /// deck with nothing in it is a deck the reader just made, and a home page that drew no
    /// tile for it would be answering a question nobody asked.
    #[test]
    fn a_deck_with_no_cards_still_gets_a_row() {
        let conn = seeded();
        let empty = create_deck(&conn, &input("Nothing Yet", "modern")).unwrap();
        let stocked = create_deck(&conn, &input("Burn", "modern")).unwrap();
        add(&conn, stocked.id, "bolt-lea", main_of(&conn, stocked.id), 1);

        let rows = deck_values_for(&conn, ANY_MARKET).unwrap();

        assert_eq!(
            rows.len(),
            2,
            "both decks, and the empty one is not an omission"
        );
        let row = rows.iter().find(|r| r.deck_id == empty.id).unwrap();
        assert_eq!(
            row.value, None,
            "a deck holding nothing is worth nothing sayable"
        );
        assert_eq!(
            row.unpriced, 0,
            "and there are no copies to be unable to price"
        );
    }

    /// **An archived deck gets a row too** — what to draw is the caller's decision, not this
    /// query's. `deck_list` ships archived decks for the same reason and lets the UI separate
    /// them; a read that filtered here would make a pinned archived deck's tile read as a
    /// missing key instead of as an archived deck.
    #[test]
    fn an_archived_deck_gets_a_row_too() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Old Standard", "standard")).unwrap();
        add(&conn, deck.id, "bolt-lea", main_of(&conn, deck.id), 2);
        update_deck(
            &conn,
            deck.id,
            &DeckPatch {
                archived: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let rows = deck_values_for(&conn, ANY_MARKET).unwrap();

        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].deck_id, deck.id);
        assert_eq!(
            rows[0].value,
            Some(800.00),
            "archiving a deck does not spend what is in it"
        );
    }

    // ---- a printing sold in one finish (issue #563's follow-up) ---------------------------

    /// [`sole_finish`] is `finish.ts`'s `soleFinish`, and the two sides of the theory key must
    /// agree on every one of these — `theoryMatch.test.ts` pins the same literals from the other
    /// end of the IPC boundary. It moved here from `deck_theory` with the function.
    #[test]
    fn sole_finish_answers_only_for_a_printing_with_no_choice() {
        for (finishes, sole) in [
            (Some(r#"["foil"]"#), Some("foil")),
            (Some(r#"["etched"]"#), Some("etched")),
            (Some(r#"["nonfoil"]"#), None),
            (Some(r#"["nonfoil","foil"]"#), None),
            (Some(r#"["foil","etched"]"#), None),
            // A repeated word is counted twice, as `parseFinishes` keeps it twice.
            (Some(r#"["foil","foil"]"#), None),
            // An unknown word is dropped before counting, as `parseFinishes` drops it.
            (Some(r#"["foil","glossy"]"#), Some("foil")),
            (Some("not json"), None),
            (Some(r#"{"foil":true}"#), None),
            (None, None),
        ] {
            assert_eq!(sole_finish(finishes), sole, "{finishes:?}");
        }
    }

    /// [`entry_finish`] reads both tables' spelling of the regular copy the same way, and
    /// [`entry_spellings`] is its inverse: every word it can come from, and nothing it cannot.
    #[test]
    fn entry_finish_reads_the_regular_copys_two_spellings_as_one() {
        let foil_only = Some(r#"["foil"]"#);
        let both = Some(r#"["nonfoil","foil"]"#);
        for (stored, finishes, played) in [
            (None, foil_only, "foil"),
            (Some("nonfoil"), foil_only, "foil"),
            (Some("foil"), foil_only, "foil"),
            (None, Some(r#"["etched"]"#), "etched"),
            (None, both, "nonfoil"),
            (Some("nonfoil"), both, "nonfoil"),
            (Some("foil"), both, "foil"),
            // An orphan keeps its own spelling: the finishes went with the card.
            (None, None, "nonfoil"),
            (Some("foil"), None, "foil"),
        ] {
            assert_eq!(
                entry_finish(stored, finishes),
                played,
                "{stored:?} of {finishes:?}"
            );
            assert!(
                entry_spellings(played, finishes).contains(&stored.unwrap_or("nonfoil")),
                "{stored:?} of {finishes:?} is one of {played}'s spellings"
            );
        }
        assert_eq!(entry_spellings("foil", foil_only), ["foil", "nonfoil"]);
        assert_eq!(entry_spellings("foil", both), ["foil", "foil"]);
        assert_eq!(entry_spellings("nonfoil", both), ["nonfoil", "nonfoil"]);
    }

    /// A printing Scryfall sells **only** in foil — issue #563's Palantír of Orthanc, HOC 85, a
    /// Surge Foil — beside `seeded()`'s five. `deck_theory`'s suite seeds the same card for the
    /// comparison; these tests are its owned/missing half.
    fn foil_only(conn: &Connection) {
        conn.execute(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,mana_cost,cmc,type_line,prices,finishes,raw)
               VALUES ('palantir-hoc','o-palantir','Palantír of Orthanc','hoc','85','en',
                       'normal','mythic','{3}',3.0,'Legendary Artifact','{"usd_foil":"12.00"}',
                       '["foil"]','{}')"#,
            [],
        )
        .unwrap();
    }

    /// **A row that said no finish, of a printing sold only in foil, is answered by the foil
    /// copies in its group.** The search's Add, the quick add, every drag and a decklist line
    /// without a `*F*` all store NULL; the collection's own add offers such a printing only in
    /// foil. Keyed on the raw column the row wanted `nonfoil` — a copy nobody sells — and read
    /// as missing beside the very card it lists.
    #[test]
    fn an_unsaid_row_of_a_foil_only_printing_owns_the_foil_copies_in_its_group() {
        let conn = seeded();
        foil_only(&conn);
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "palantir-hoc", main, 1);
        file_finish_into_group(&conn, deck.id, "palantir-hoc", "foil", 1);

        assert_eq!(owned_of(&conn, deck.id, "palantir-hoc", main), 1);
        assert!(
            live_shortfall(&conn, deck.id).unwrap().is_empty(),
            "and the deck is short of nothing"
        );
    }

    /// The plan's wider pool, one table over: a foil copy loose at the root answers an unsaid
    /// theory row of the same foil-only printing.
    #[test]
    fn an_unsaid_plan_row_of_a_foil_only_printing_counts_the_foil_copies_it_could_use() {
        let conn = seeded();
        foil_only(&conn);
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        plan(&conn, deck.id, "palantir-hoc", main, 1);
        crate::collection::add_entry(
            &conn,
            &crate::collection::EntryInput {
                card_id: "palantir-hoc".to_owned(),
                finish: "foil".to_owned(),
                quantity: 1,
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(plan_owned_of(&conn, deck.id, "palantir-hoc", main), 1);
    }

    /// **An unsaid row and a `foil` row of one foil-only printing are one object, so they share
    /// one pool** — the same scarce walk two piles of one printing have always shared. One foil
    /// copy in the group is one owned between them, never one each.
    #[test]
    fn an_unsaid_row_and_a_foil_row_of_a_foil_only_printing_share_one_pool() {
        let conn = seeded();
        foil_only(&conn);
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "palantir-hoc", main, 1);
        add_foil(&conn, deck.id, "palantir-hoc", side, 1);
        file_finish_into_group(&conn, deck.id, "palantir-hoc", "foil", 1);

        assert_eq!(
            owned_of(&conn, deck.id, "palantir-hoc", main)
                + owned_of(&conn, deck.id, "palantir-hoc", side),
            1
        );
        let short = live_shortfall(&conn, deck.id).unwrap();
        assert_eq!(
            short
                .iter()
                .map(|r| (r.card_id.as_str(), r.finish.as_deref(), r.short))
                .collect::<Vec<_>>(),
            vec![("palantir-hoc", Some("foil"), 1)],
            "one row for the one object, spelled as the finish it plays: {short:?}"
        );
    }

    /// **A `nonfoil` collection row of a foil-only printing is read as the foil too**, and that is
    /// what keeps this change from taking copies away. The quick add, *Add missing to collection*,
    /// a collection import that named no finish and the scanner all wrote `nonfoil` for a card
    /// that has no such copy, and every one of those rows answered an unsaid deck row until now
    /// (both sides translated to `nonfoil`). Keyed only on the deck's played finish, they would
    /// stop counting — and the sweep would file them into `Recently removed`.
    #[test]
    fn a_legacy_nonfoil_copy_of_a_foil_only_printing_still_counts() {
        let conn = seeded();
        foil_only(&conn);
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        add(&conn, deck.id, "palantir-hoc", main, 1);
        add_foil(&conn, deck.id, "palantir-hoc", side, 1);
        file_finish_into_group(&conn, deck.id, "palantir-hoc", "nonfoil", 2);

        assert_eq!(owned_of(&conn, deck.id, "palantir-hoc", main), 1);
        assert_eq!(owned_of(&conn, deck.id, "palantir-hoc", side), 1);

        release_unclaimed_copies(&conn, deck.id, LIVE).unwrap();
        let group = group_of(&conn, deck.id);
        assert_eq!(
            folder_copies(&conn, group, "palantir-hoc"),
            2,
            "both rows claim the copies, so the sweep leaves them where they are"
        );
    }

    /// **The sweep must not evict the copies an unsaid row claims** — the destructive half of the
    /// gap. `release_unclaimed_copies` runs after every swap and every finish change, and it
    /// read an unsaid row as claiming `nonfoil`: the foil copy the reader filed was surplus, and
    /// the next *Use this printing* on any card in the deck filed it into `Recently removed`.
    #[test]
    fn the_sweep_leaves_the_foil_copies_an_unsaid_foil_only_row_claims() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        foil_only(&conn);
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "palantir-hoc", main, 1);
        file_finish_into_group(&conn, deck.id, "palantir-hoc", "foil", 1);

        release_unclaimed_copies(&conn, deck.id, LIVE).unwrap();

        let group = group_of(&conn, deck.id);
        assert_eq!(folder_copies_of(&conn, group, "palantir-hoc", "foil"), 1);
        assert_eq!(
            folder_copies(&conn, removed_group(&conn), "palantir-hoc"),
            0
        );
    }

    /// And the other direction: **cutting an unsaid foil-only row gives its foil copies back.**
    /// `release_group_copies` looked for `nonfoil` rows behind it, found none, and left the foil
    /// copy filed under a deck that no longer lists the card.
    #[test]
    fn clearing_an_unsaid_foil_only_row_files_its_foil_copies_into_recently_removed() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        foil_only(&conn);
        let deck = create_deck(&conn, &input("Bling", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "palantir-hoc", main, 1);
        file_finish_into_group(&conn, deck.id, "palantir-hoc", "foil", 1);

        clear_category(&conn, deck.id, main, LIVE).unwrap();

        let group = group_of(&conn, deck.id);
        assert_eq!(folder_copies(&conn, group, "palantir-hoc"), 0);
        assert_eq!(
            folder_copies_of(&conn, removed_group(&conn), "palantir-hoc", "foil"),
            1
        );
    }

    /// **Only a printing with no choice is read this way.** One sold in both finishes keeps the
    /// regular copy and the foil apart exactly as before — an unsaid row there is the regular
    /// copy, a foil copy in the group does not answer it, and the sweep evicts that foil.
    #[test]
    fn a_printing_sold_in_both_finishes_still_keeps_them_apart() {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let deck = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "bolt-m10", main, 1);
        file_finish_into_group(&conn, deck.id, "bolt-m10", "foil", 1);

        assert_eq!(owned_of(&conn, deck.id, "bolt-m10", main), 0);
        assert_eq!(
            live_shortfall(&conn, deck.id)
                .unwrap()
                .iter()
                .map(|r| r.finish.clone())
                .collect::<Vec<_>>(),
            vec![None],
            "the regular copy it lists is what it is short of"
        );
        release_unclaimed_copies(&conn, deck.id, LIVE).unwrap();
        assert_eq!(
            folder_copies_of(&conn, removed_group(&conn), "bolt-m10", "foil"),
            1
        );
    }

    /// **The six fields, each read off the column the estimator's own reader wants** — and the
    /// orphan is the reason `name` is `deck_cards.name`: its printing has left `cards`, so
    /// `c.name` would be NULL and this read would fail rather than answer a row the editor
    /// still draws. `game_changer` is `false` for the same row for the same reason: nothing is
    /// known about a card that is not there, and a NULL must not be counted in either direction.
    #[test]
    fn the_bracket_read_carries_the_six_fields_the_estimator_reads() {
        let conn = seeded();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,mana_cost,cmc,type_line,oracle_text,faces,game_changer,
                    game_changer_category,raw)
               VALUES
                 ('rhystic','o3','Rhystic Study','pcy','45','en','normal','common','{2}{U}',3.0,
                  'Enchantment',
                  'Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.',
                  NULL,1,'advantage','{}'),
                 ('valki','o4','Valki, God of Lies','khm','113','en','modal_dfc','mythic',
                  '{1}{B}',2.0,'Legendary Creature — God',NULL,
                  '[{"oracle_text":"When Valki enters the battlefield, each opponent reveals their hand."}]',
                  0,NULL,'{}'),
                 ('ghost','o5','Ghost Printing','lea','999','en','normal','common','{G}',1.0,
                  'Creature — Spirit','Boo.',NULL,1,'combo','{}');"#,
        )
        .unwrap();
        let deck = create_deck(&conn, &input("Stax", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        add(&conn, deck.id, "rhystic", main, 1);
        add(&conn, deck.id, "valki", main, 1);
        add(&conn, deck.id, "ghost", main, 1);
        // The printing leaves the corpus the way a sync takes one: the deck row stays, with its
        // denormalized name and nothing else.
        conn.execute("DELETE FROM cards WHERE id = 'ghost'", [])
            .unwrap();

        let read = &bracket_reads(&conn, &[deck.id]).unwrap()[0];
        assert_eq!(read.deck_id, deck.id);
        let of = |name: &str| {
            read.cards
                .iter()
                .find(|c| c.name == name)
                .unwrap_or_else(|| panic!("no `{name}` in the bracket read"))
                .clone()
        };

        let rhystic = of("Rhystic Study");
        assert!(
            rhystic.game_changer,
            "the column says 1, so the field says true"
        );
        assert_eq!(rhystic.game_changer_category.as_deref(), Some("advantage"));
        assert!(rhystic
            .oracle_text
            .as_deref()
            .is_some_and(|t| t.contains("unless that player pays")));
        assert_eq!(rhystic.faces, None);
        assert!(
            rhystic.category_active,
            "the pile is `is_active = 1` by construction"
        );

        let valki = of("Valki, God of Lies");
        assert_eq!(
            valki.oracle_text, None,
            "a modal card's text is on its faces"
        );
        assert!(
            valki
                .faces
                .as_deref()
                .is_some_and(|f| f.contains("reveals their hand")),
            "`faces` is carried as its raw JSON for the estimator's own parser"
        );
        assert!(!valki.game_changer);

        let ghost = of("Ghost Printing");
        assert_eq!(
            ghost.oracle_text, None,
            "an orphaned row knows nothing about itself"
        );
        assert_eq!(ghost.faces, None);
        assert_eq!(ghost.game_changer_category, None);
        assert!(
            !ghost.game_changer,
            "a NULL `game_changer` is `false`, never `true` and never a failure"
        );
    }

    /// **Every kind, and only the active ones** — deliberately *not* the colour bar's three
    /// kinds. A Commander deck has no sideboard, so cards a reader has filed in one are still
    /// inside the bracket; the switch is the only thing that takes a pile out, which is exactly
    /// what `DeckBracket.tsx` hands the estimator today. Two reads of one deck answering two
    /// different piles is the gallery and the editor disagreeing about the same deck.
    #[test]
    fn the_bracket_read_keeps_every_kind_and_drops_a_switched_off_one() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Stax", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        let side = kind_of(&conn, deck.id, "side");
        let scratch = kind_of(&conn, deck.id, "maybe");
        add(&conn, deck.id, "bolt-lea", main, 1);
        add(&conn, deck.id, "serra-lea", side, 1);
        add(&conn, deck.id, "serra-8ed", scratch, 1);
        // A plan is not a deck here either.
        add_card(
            &conn,
            deck.id,
            "bolt-m10",
            Some(plan_pile(&conn, deck.id, main)),
            None,
            THEORY,
            None,
            4,
        )
        .unwrap();

        let names = |conn: &Connection| {
            let mut n: Vec<String> = bracket_reads(conn, &[deck.id]).unwrap()[0]
                .cards
                .iter()
                .map(|c| c.name.clone())
                .collect();
            n.sort();
            n
        };
        assert_eq!(
            names(&conn),
            vec!["Lightning Bolt".to_owned(), "Serra Angel".to_owned()],
            "the sideboard counts and the seeded-off Maybeboard does not — and the two Serra \
             rows are one card to an estimator that dedupes by name"
        );

        crate::deck_meta::set_category_active(&conn, side, false).unwrap();
        assert_eq!(
            names(&conn),
            vec!["Lightning Bolt".to_owned()],
            "switched off, the sideboard's cards are out of the estimate"
        );
    }

    /// **A database that has never fetched Commander Spellbook's file estimates from three
    /// signals instead of four**, which the crate documents as a supported state rather than an
    /// error — so the empty list here is the answer and not a gap.
    #[test]
    fn the_bracket_read_answers_no_combos_when_the_feed_has_never_been_fetched() {
        let conn = seeded();
        let deck = create_deck(&conn, &input("Stax", "commander")).unwrap();
        add(&conn, deck.id, "bolt-lea", main_of(&conn, deck.id), 1);

        let read = &bracket_reads(&conn, &[deck.id]).unwrap()[0];
        assert!(
            read.combos.is_empty(),
            "no rows to match against is not a failure"
        );
        assert_eq!(
            read.cards.len(),
            1,
            "and the other three signals still arrive"
        );
    }

    /// **The fourth signal, and that it is read over the same pile the cards are.**
    /// `estimateBracket`'s own doc says the combos handed to it are not re-checked, so a match
    /// made over a switched-off pile's printings would put a combo on a tile for a deck that
    /// does not play it — with nothing downstream able to tell.
    #[test]
    fn the_bracket_read_matches_combos_over_the_same_active_pile() {
        let conn = seeded();
        conn.execute_batch(
            "INSERT INTO combos (id,bracket_tag,card_count,template_count,identity,produces,
                                 popularity)
             VALUES ('c-1','R',2,0,'WR','Infinite damage',77);
             INSERT INTO combo_cards (combo_id,oracle_id,name,quantity,must_be_commander)
             VALUES ('c-1','o1','Lightning Bolt',1,0),('c-1','o2','Serra Angel',1,0);",
        )
        .unwrap();
        let deck = create_deck(&conn, &input("Stax", "commander")).unwrap();
        let main = main_of(&conn, deck.id);
        let scratch = kind_of(&conn, deck.id, "maybe");
        add(&conn, deck.id, "bolt-lea", main, 1);
        add(&conn, deck.id, "serra-lea", scratch, 1);

        // The Maybeboard is seeded off, so the deck holds one of the combo's two cards.
        assert!(
            bracket_reads(&conn, &[deck.id]).unwrap()[0]
                .combos
                .is_empty(),
            "a combo the deck holds half of is not a combo the deck has"
        );

        crate::deck_meta::set_category_active(&conn, scratch, true).unwrap();
        let combos = &bracket_reads(&conn, &[deck.id]).unwrap()[0].combos;
        assert_eq!(combos.len(), 1, "both halves are in an active pile now");
        assert_eq!(combos[0].id, "c-1");
        assert_eq!(combos[0].bracket_tag, "R");
        assert_eq!(combos[0].template_count, 0);
    }

    /// **One entry per requested id, in request order**, `tags`' contract for its two per-card
    /// reads and for its reason: the caller holds a list of decks and wants a lookup, so a deck
    /// deleted since that list was taken answers empty lists rather than shifting every entry
    /// after it by one. An empty request answers an empty list.
    #[test]
    fn the_bracket_read_answers_one_entry_per_requested_deck_in_order() {
        let conn = seeded();
        let burn = create_deck(&conn, &input("Burn", "modern")).unwrap();
        let angels = create_deck(&conn, &input("Angels", "modern")).unwrap();
        add(&conn, burn.id, "bolt-lea", main_of(&conn, burn.id), 4);
        add(&conn, angels.id, "serra-lea", main_of(&conn, angels.id), 2);
        let gone = angels.id + 1000;

        let out = bracket_reads(&conn, &[angels.id, gone, burn.id]).unwrap();
        assert_eq!(
            out.iter().map(|d| d.deck_id).collect::<Vec<_>>(),
            vec![angels.id, gone, burn.id],
            "the caller's order, not the table's"
        );
        assert_eq!(out[0].cards.len(), 1);
        assert!(
            out[1].cards.is_empty() && out[1].combos.is_empty(),
            "a deck that is not there is empty lists, not a missing entry and not an error"
        );
        assert_eq!(out[2].cards.len(), 1);

        assert!(
            bracket_reads(&conn, &[]).unwrap().is_empty(),
            "and nothing asked for is nothing answered"
        );
    }
}

/// **The test scaffolding this module's tests share with the ones `src-tauri` still holds** —
/// behind the `testing` feature, which no build ships. At the foot of the file, below
/// `mod tests`, because `scripts/coverage-rust.ts` counts everything from the first column-0
/// `#[cfg(test)]` down as test code.
#[cfg(any(test, feature = "testing"))]
pub mod fixtures {
    use super::*;

    /// Five printings of two oracle cards.
    ///
    /// **The `finishes` lists are the real ones**, which is what makes them useful rather than
    /// decorative: Alpha printed no foils, so `bolt-lea` is the card `set_card_finish` must
    /// refuse foil on, and M10 did, so `bolt-m10` is the one it must accept. A fixture that
    /// said `["nonfoil","foil"]` everywhere would make the refusal untestable and the
    /// acceptance meaningless.
    ///
    /// `o1` is three printings of one common — the allocator's cross-printing walk needs a
    /// second and a third printing of the *same* card to have anything to walk. `o2` is the
    /// pair the read is judged on: Serra Angel was **uncommon** in Alpha and **rare** in
    /// Eighth, and Old School accepts the Alpha printing and refuses the Eighth. One
    /// fixture, both traps, and neither of them invented — those are the real rarities and
    /// the real legalities.
    pub fn seeded() -> Connection {
        let conn = crate::schema::memory_pair();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,artist,mana_cost,cmc,type_line,oracle_text,colors,color_identity,
                    legalities,power,toughness,prices,finishes,raw)
               VALUES
                 ('bolt-lea','o1','Lightning Bolt','lea','161','en','normal','common',
                  'Christopher Rush','{R}',1.0,'Instant',
                  'Lightning Bolt deals 3 damage to any target.','R','R',
                  '{"oldschool":"legal","modern":"legal"}',NULL,NULL,
                  '{"usd":"400.00","usd_foil":null}','["nonfoil"]','{}'),
                 ('bolt-jp','o1','Lightning Bolt','4ed','209','ja','normal','common',
                  'Christopher Rush','{R}',1.0,'Instant',
                  'Lightning Bolt deals 3 damage to any target.','R','R',
                  '{"oldschool":"not_legal","modern":"legal"}',NULL,NULL,NULL,
                  '["nonfoil"]','{}'),
                 ('bolt-m10','o1','Lightning Bolt','m10','146','en','normal','common',
                  'Christopher Moeller','{R}',1.0,'Instant',
                  'Lightning Bolt deals 3 damage to any target.','R','R',
                  '{"oldschool":"not_legal","modern":"legal"}',NULL,NULL,
                  '{"usd":"1.50","usd_foil":"6.00"}','["nonfoil","foil"]','{}'),
                 ('serra-lea','o2','Serra Angel','lea','175','en','normal','uncommon',
                  'Douglas Shuler','{3}{W}{W}',5.0,'Creature — Angel','Flying, vigilance',
                  'W','W','{"oldschool":"legal","paupercommander":"not_legal"}','4','4',
                  '{"usd":"120.00"}','["nonfoil"]','{}'),
                 ('serra-8ed','o2','Serra Angel','8ed','44','en','normal','rare',
                  'Greg Staples','{3}{W}{W}',5.0,'Creature — Angel','Flying, vigilance',
                  'W','W','{"oldschool":"not_legal","paupercommander":"not_legal"}','4','4',
                  '{"usd":"1.00"}','["nonfoil"]','{}');"#,
        )
        .unwrap();
        conn
    }

    /// The deck's **live** predefined category of one `kind` — the row [`create_deck`] seeded
    /// through `deck_meta::ensure_predefined_categories`. Panics rather than creating one: a
    /// deck missing a predefined kind is a broken invariant, not a fixture to paper over.
    ///
    /// Live only, since user schema v53: each list has its own four zones, so a deck with a plan
    /// holds two rows of every kind and "the Sideboard" has to say which list it means.
    pub fn kind_of(conn: &Connection, deck_id: i64, kind: &str) -> i64 {
        conn.query_row(
            "SELECT id FROM deck_categories WHERE deck_id = ?1 AND variant = ?2 AND kind = ?3",
            params![deck_id, LIVE, kind],
            |r| r.get(0),
        )
        .unwrap_or_else(|e| panic!("deck {deck_id} has no live `{kind}` category: {e}"))
    }

    /// The deck's live main pile, made on first ask.
    ///
    /// There is no predefined `main` category — a deck may own any number of them, so the
    /// schema predefines none — and this is `deck_meta::category_for_name`, which is exactly
    /// the call [`add_card`]'s name arm makes. So a test that asks for it twice gets one
    /// category, the same way the app does.
    pub fn main_of(conn: &Connection, deck_id: i64) -> i64 {
        crate::deck_meta::category_for_name(conn, deck_id, LIVE, "Main deck").unwrap()
    }

    /// The **plan's** pile standing for a live one — `deck_meta::counterpart_in`, found or made
    /// as a copy of it (same name, or same kind for a predefined zone).
    ///
    /// Since user schema v53 a pile belongs to one list and every card write refuses a pile of
    /// the other, so a test that files a `theory` card "into the Main deck" files it here: the
    /// plan's own Main deck, which is what the Theory tab would show under that name.
    pub fn plan_pile(conn: &Connection, deck_id: i64, live_pile: i64) -> i64 {
        crate::deck_meta::counterpart_in(conn, deck_id, THEORY, live_pile).unwrap()
    }

    /// [`add_card`] by explicit category, in the live variant, **as the regular copy** — the
    /// shape almost every test below wants, so the arms it does not want stay visible where
    /// they are used. [`add_foil`] is the same thing one finish over.
    pub fn add(
        conn: &Connection,
        deck_id: i64,
        card_id: &str,
        category_id: i64,
        quantity: i64,
    ) -> EntryChange {
        add_card(
            conn,
            deck_id,
            card_id,
            Some(category_id),
            None,
            LIVE,
            None,
            quantity,
        )
        .unwrap()
    }

    /// The plainest deck there is: a name, a format, and every other column at its default.
    /// The wide creates live in the handful of tests that are *about* the widened input, so
    /// that the sixty tests which only need a deck to exist keep saying so.
    pub fn input(name: &str, format_key: &str) -> DeckInput {
        DeckInput {
            name: name.to_owned(),
            format_key: format_key.to_owned(),
            ..Default::default()
        }
    }
}
