//! The owned-cards table: what the user has, at what grain, and what it is worth.
//!
//! Shaped like [`crate::card`]: pure functions over a `Connection`, testable without a
//! Tauri app, wrapped in `async` commands that run on the blocking pool. The difference is
//! which connection — these *write*, so they take `AppState.db` with a bound rather than
//! `db_read`, and a lock they cannot get is an answer rather than a wait.

// Every bulk write here answers an undo ticket, and `bulk_undo` is what captures and keeps it.
use crate::bulk_undo::{json_list, Capture, Feed, Table};

// The two sentences a folder an add cannot use gets, reached across rather than re-spelled —
// `collection_folders`' own import of `FOLDER_GONE` makes the argument at length, and this is
// the fifth write over a `folder_id` column to need it. `FOLDER_NOT_YOURS` and `USER_KIND` come
// from that module for the sharper version of the same reason: it owns what a folder's `kind`
// means and how the app says no to one of its own, and a second wording here would be a second
// answer to one mistake.
use crate::collection_folders::{ENTRY_IN_A_DECK, FOLDER_NOT_YOURS, USER_KIND};
use crate::deck_meta::FOLDER_GONE;
use crate::schema::{COLLECTION_GRAIN, FINISHES};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// The NA condition scale, in descending order, with the **not-set sentinel in front of it**.
/// The EU scale (`M/NM/EX/GD/LP/PL/PO`) is normalised into this one at the edge — see
/// `packages/ui/lib/conditions.ts` — and the string it arrived as is kept in `condition_original`.
///
/// `NONE` leads the list because it is the *default* rather than a grade, and every dropdown
/// built from this array opens on its first entry. It is deliberately not where it **sorts**:
/// [`COLLECTION_SORTS`]' `finish` key ranks it last, after `DMG`, so the scale stays a scale and
/// the ungraded pile lands at the end of it. A list that is neither alphabetical nor its own sort
/// order is worth the sentence it costs to say why.
pub const CONDITIONS: [&str; 6] = ["NONE", "NM", "LP", "MP", "HP", "DMG"];

/// What a write records when nobody says otherwise — and it is no longer a guess.
///
/// This was `NM` until 2026-09-07, which meant an add stating no grade recorded the **best**
/// grade on the scale: the app answering a question about a physical card on the reader's behalf,
/// in their favour, with nothing on the row to say that it had. `NONE` is the answer that says
/// nothing, so an unmarked card is no longer *assumed* to be anything.
///
/// **Existing rows keep the grade they have.** A database full of `NM` stays full of `NM`,
/// because nothing can tell which of those the reader meant and which the app chose for them —
/// the v35 rung in `schema.rs` rebuilds the table for the widened `CHECK` and touches no value.
pub const DEFAULT_CONDITION: &str = "NONE";

/// The stored grade that means *the reader did not say*, for the code that means the sentinel
/// rather than the default.
///
/// The same string as [`DEFAULT_CONDITION`] and not the same idea. That one is what a **write**
/// lands on when its caller is silent; this one is what a **read** has to recognise on the way
/// back out — the export mapping turns it into an empty Condition cell, which is what lets a
/// not-set copy round-trip through a file format that has no word for one. Two constants because
/// the two come apart the day a default stops being the sentinel, and a bare `"NONE"` spelled at
/// a call site would belong to neither.
///
/// **A sentinel and not NULL**, which is the question this column keeps being asked.
/// `condition` is the third term of `idx_collection_grain`, and SQLite treats two NULLs in a
/// unique index as distinct — so a nullable column would make every ungraded add a brand-new row
/// instead of folding onto the one already there, and a reader pressing `+` four times would end
/// with four rows of one copy. A string folds correctly and needs no special case in
/// [`fold_entry`], in `reconcile` or in the sync.
pub const CONDITION_NOT_SET: &str = "NONE";

/// What an *adjustment* says when the row it names is not there — an edit that could not be
/// applied, unlike a delete that finds nothing (see [`remove_entry`]).
pub const GONE: &str = "That collection entry is not there any more.";

/// What an *add* says when it was asked for no copies.
///
/// One sentence for two tables, because it is one rule: adding zero copies is a no-op
/// dressed as a write, and it would conjure a row out of nothing — a card the user never
/// said they had here, an intention they never expressed in [`crate::deck::add_card`].
/// Zero is a state a row can be moved to ([`set_quantity`]), never one it can be created
/// in. A second copy of the sentence is a second thing to drift.
pub const ZERO_ADD: &str = "Adding a card needs a quantity of at least one.";

/// One quick-add, as the UI sends it.
///
/// `#[serde(default)]` throughout: the popup sends the three fields it has (`cardId`,
/// `finish`, `quantity`) and the entry editor sends more. `lang`, `set_code` and
/// `collector_number` are deliberately *not* here — they are properties of the printing,
/// read from `cards` at write time, and letting a caller supply them would let a caller
/// disagree with the card it named.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EntryInput {
    pub card_id: String,
    pub finish: String,
    pub condition: Option<String>,
    pub condition_original: Option<String>,
    pub quantity: i64,
    pub tradelist_quantity: i64,
    pub purchase_price: Option<f64>,
    pub purchase_currency: Option<String>,
    pub acquired_at: Option<String>,
    pub acquisition_source: Option<String>,
    pub serial_number: Option<String>,
    pub altered: bool,
    pub signed: bool,
    pub proxy: bool,
    pub misprint: bool,
    /// `{"company":"PSA","grade":"9","cert":"12345678"}` as JSON text, canonicalised
    /// through [`Grading`] before it is stored. See that struct for why it cannot be
    /// stored as it arrived.
    pub grading: Option<String>,
    /// A JSON array of strings. `None` means the row keeps whatever it has.
    pub tags: Option<String>,
    pub notes: Option<String>,
    /// Which folder the copies are filed in. `None` is the **root**, which is where every add
    /// landed before schema v24 and where every add that names no folder still lands.
    ///
    /// **On the input rather than left to a follow-up `collection_set_folder`, because it is
    /// part of the grain.** `coalesce(folder_id, 0)` is `COLLECTION_GRAIN`'s eleventh term, so
    /// "Add to → Binder" and "Add to → Collection" are two different rows of the same printing —
    /// an add that could not name a folder would land at the root and then have to be *moved*,
    /// which is a merge into whatever the root already held followed by a move back out. The
    /// column has to be written by the statement that decides the conflict target.
    ///
    /// Fenced in words against `collection_folders` ([`folder_named`]) rather than by the
    /// foreign key, which is `crate::wishlist::WishInput::folder_id`'s argument on the same
    /// field one table over: the key is per-connection (`PRAGMA foreign_keys`) and
    /// `FOREIGN KEY constraint failed` names a constraint rather than the mistake.
    ///
    /// **The kind is fenced as well as the existence**, with
    /// `collection_folders::set_entry_folder`'s wording and for its reason: an add that filed
    /// into a `deck` or `removed` folder would be asserting something only the app can make
    /// true. The menu the reader presses offers `kind == "user"` and nothing else, so a request
    /// naming one of the app's folders is a stale client or a bug either way. The deck-driven
    /// writes reach those folders through `collection_folders::refile_entry`, which is
    /// deliberately unfenced and is the whole difference between the two doors.
    pub folder_id: Option<i64>,
}

/// An edit to one existing row. Every field is optional: absent means "leave it".
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EntryPatch {
    pub finish: Option<String>,
    pub condition: Option<String>,
    /// Editable, because the normalisation that produced `condition` is lossy (EU `GD` and
    /// NA `MP` arrive as one grade) and correcting the grade without correcting the record
    /// of what the file said would leave the row disagreeing with its own provenance.
    pub condition_original: Option<String>,
    pub quantity: Option<i64>,
    pub tradelist_quantity: Option<i64>,
    pub purchase_price: Option<f64>,
    pub purchase_currency: Option<String>,
    pub acquired_at: Option<String>,
    pub acquisition_source: Option<String>,
    pub serial_number: Option<String>,
    pub altered: Option<bool>,
    pub signed: Option<bool>,
    pub proxy: Option<bool>,
    pub misprint: Option<bool>,
    pub grading: Option<String>,
    pub tags: Option<String>,
    pub notes: Option<String>,
}

/// What a write did. `removed` is the difference between "you now have zero" and "that row
/// is gone", which the list has to know to drop it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryChange {
    pub id: i64,
    pub quantity: i64,
    pub removed: bool,
}

/// A graded slab: the **one** struct that owns the shape of the `grading` column.
///
/// [`COLLECTION_GRAIN`] compares this column byte for byte rather than as JSON, so
/// `{"company":"PSA","grade":10}` and `{"grade":10,"company":"PSA"}` describe one slab and
/// would be two rows — the same physical card forking on every edit, silently, with no
/// constraint anywhere to catch it. `json_valid` is enforced by the table's CHECK;
/// *canonical* is enforced by nothing but this type, so everything that reaches the column
/// is parsed into it and re-serialised out of it. Key order stops being something a caller
/// can get wrong.
///
/// Field order is therefore load-bearing, and so is `skip_serializing_if` on `cert`: an
/// absent cert and an explicit `"cert": null` are the same slab and must not be two rows.
///
/// Scalars are normalised to strings because a grade genuinely arrives as both — `10` in
/// the schema's own examples, `"9"` from a text input — and `10` and `"10"` are one grade.
/// Spec §6 fixes the shape at `{company, grade, cert}` and puts richer slab tracking out of
/// scope, so an unknown key is refused rather than dropped: silently canonicalising away
/// something the user typed is worse than saying it does not belong.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Grading {
    #[serde(deserialize_with = "scalar_string")]
    pub company: String,
    #[serde(deserialize_with = "scalar_string")]
    pub grade: String,
    #[serde(
        default,
        deserialize_with = "optional_scalar_string",
        skip_serializing_if = "Option::is_none"
    )]
    pub cert: Option<String>,
}

/// A JSON string or number, both read as the text they mean.
#[derive(Deserialize)]
#[serde(untagged)]
enum Scalar {
    Text(String),
    Number(serde_json::Number),
}

impl Scalar {
    fn into_string(self) -> String {
        match self {
            Scalar::Text(s) => s.trim().to_owned(),
            Scalar::Number(n) => n.to_string(),
        }
    }
}

fn scalar_string<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    Ok(Scalar::deserialize(d)?.into_string())
}

fn optional_scalar_string<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<String>, D::Error> {
    Ok(Option::<Scalar>::deserialize(d)?
        .map(Scalar::into_string)
        .filter(|s| !s.is_empty()))
}

/// `grading` as the column must hold it: canonical text, or nothing at all.
///
/// Blank is `None` rather than an error — an empty field on a form means "no slab", and
/// the grain's `coalesce(grading, '')` already reads `''` and NULL as the same thing, so
/// letting `""` through would only be a second spelling of nothing.
fn canonical_grading(grading: Option<&str>) -> Result<Option<String>, String> {
    let Some(text) = grading.map(str::trim).filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    let refuse = |why: String| {
        format!(
            "`{text}` is not a grading ({why}). It needs a company and a grade, and may have a \
             cert — like {{\"company\":\"PSA\",\"grade\":\"10\",\"cert\":\"12345678\"}}."
        )
    };
    // Through a `Value` for one purpose only: a `#[derive(Deserialize)]` struct also reads
    // itself from a *sequence* — that is how the compact binary formats address it — so
    // `["PSA", 10]` would otherwise deserialize as happily as the object does, and the wire
    // would have two spellings for one slab. Spec §6 fixes the shape at an object. The
    // canonical text below still comes from the struct in declaration order; nothing is ever
    // re-serialized out of this `Value`, which is the whole point of the exercise.
    let value: serde_json::Value = serde_json::from_str(text).map_err(|e| refuse(e.to_string()))?;
    if !value.is_object() {
        return Err(refuse("it is not a JSON object".to_owned()));
    }
    let slab: Grading = serde_json::from_value(value).map_err(|e| refuse(e.to_string()))?;
    serde_json::to_string(&slab)
        .map(Some)
        .map_err(|e| format!("that grading could not be stored: {e}"))
}

/// A quantity the database will accept, refused in words rather than as a CHECK failure.
///
/// **Zero is allowed here, and what it then means is the caller's.** This function's whole
/// rule is that a negative number is not a quantity and must never be a back door to one;
/// zero is a state a row can legitimately be asked for, and the column's `CHECK` is `>= 0`
/// so that it can. Which of the three answers it gets is decided at the write:
/// [`set_quantity`] deletes the row (schema v24), [`update_entry`] keeps it — an edit form
/// must not delete the row being edited — and [`remove_entry`] is the unconditional delete
/// that takes no quantity at all.
///
/// `what` names the field, so the one message serves every caller. The wishlist shares it
/// (`crate::wishlist::set_wish_quantity`) for the *negative* half only — its zero is a
/// removal, because `wishlist_entries` carries `CHECK (quantity > 0)` and a wish holds
/// nothing worth keeping once emptied. Both refuse below zero for the same reason, and
/// there is no second wording of it.
pub(crate) fn valid_quantity(n: i64, what: &str) -> Result<i64, String> {
    (n >= 0)
        .then_some(n)
        .ok_or_else(|| format!("{n} is not a quantity. A {what} cannot be less than zero."))
}

/// One of [`FINISHES`], or a refusal in words. `price_history::history` borrows it too, so a
/// request naming a finish is refused in one sentence wherever it arrives.
pub(crate) fn valid_finish(finish: &str) -> Result<&str, String> {
    FINISHES.contains(&finish).then_some(finish).ok_or_else(|| {
        format!(
            "`{finish}` is not a finish. Use one of: {}.",
            FINISHES.join(", ")
        )
    })
}

/// `tags` as the column will take it, refused in words rather than as a constraint failure —
/// or, worse, as silence.
///
/// The column is `tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags))`, and this asks the
/// same question one layer up. **It exists because [`PATCH_SQL`] is `UPDATE OR IGNORE`**: a
/// statement that violates a CHECK there does not raise, it updates nothing — which is
/// indistinguishable from the grain collision the ignore is *for*, and from an id that resolves
/// to no row. [`update_entry`] would look for the collision, find none, and answer [`GONE`]:
/// "that collection entry is not there any more" about a row that is plainly there, sending the
/// reader to look for something that was never deleted. Refusing before the statement runs is
/// what keeps a rejected write and a missing row two different answers.
///
/// **`json_valid` and no more**, deliberately. The wire calls this a JSON array of strings, but
/// the column has never said so and the collection can already hold rows that are not one; a
/// validator stricter than the constraint it stands in for would refuse an edit to a row the
/// database is perfectly happy with.
fn valid_tags(tags: &str) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(tags)
        .map(|_| ())
        .map_err(|e| {
            format!(
                "`{tags}` is not a tag list ({e}). Tags are stored as JSON, like \
                 [\"cube\", \"trade\"]."
            )
        })
}

/// The grade a write is about to store, refused in words unless it is one of [`CONDITIONS`].
///
/// **An absent one is [`DEFAULT_CONDITION`], which since 2026-09-07 is the sentinel rather than a
/// grade** — so what comes back out of here is no longer guaranteed to be a state a physical card
/// can be in. That is the point, and no caller minds: all three ([`add_entry_filed`],
/// [`set_entry`] and [`update_entry`]) hand the result straight to a bound parameter, and the
/// column's `CHECK` takes `NONE` from schema v35 on. Nothing here ranks it, prints it or compares
/// it to another grade.
fn valid_condition(condition: Option<&str>) -> Result<&str, String> {
    let c = condition.unwrap_or(DEFAULT_CONDITION);
    CONDITIONS.contains(&c).then_some(c).ok_or_else(|| {
        format!(
            "`{c}` is not a condition. Use one of: {}.",
            CONDITIONS.join(", ")
        )
    })
}

/// The folder an add names, refused in words unless it is there **and is the reader's own**.
/// `None` is the root and is always a destination — there is no row to look up, so the fence must
/// not reach it.
///
/// `crate::wishlist::add_wish`'s check on the same field one table over, and the fourth write in
/// the crate to make the same argument: `collection_entries.folder_id` **is** a real foreign key
/// between two user tables, so an id nothing answers to does fail — with
/// `FOREIGN KEY constraint failed`, a sentence about a constraint, and only while
/// `PRAGMA foreign_keys` happens to be on, which is per-connection. The reader who deleted a
/// folder in one pane and pressed "Add to" in another must meet the sentence they met in the
/// deck gallery and on the wishlist. One mistake, one wording.
///
/// **The kind is checked too, which is `collection_folders`' own fence and its own wording**
/// ([`crate::collection_folders::FOLDER_NOT_YOURS`], the constant the four writes in that module
/// already answer with). A `deck` or `removed` folder is reached only through the dedicated
/// deck-driven writes, and the card menu offers `kind == "user"` and nothing else — so a request
/// naming one of the app's folders is a stale client or a bug, and honouring it would let an
/// ordinary add assert something only the app can make true. `collection_folders::refile_entry`
/// is deliberately unfenced and is the door those writes come through.
///
/// One statement for both halves, because they are one question — a folder that is not there
/// cannot be the app's, which is `collection_folders::user_folder`'s ordering, and a NULL `kind`
/// is unreachable (the column is `NOT NULL`, CHECKed against
/// `schema::COLLECTION_FOLDER_KINDS`).
fn folder_named(conn: &Connection, folder_id: Option<i64>, kinds: &[&str]) -> Result<(), String> {
    Ok(folder_fenced(conn, folder_id, kinds)?)
}

/// [`folder_named`] with its two answers kept apart — the refusal ([`ItemError::Refused`]) and a
/// database that could not be asked ([`ItemError::Failed`]) — for [`add_entries`], which skips an
/// item over the first and gives up the whole batch over the second. `prepare_cached` because a
/// batch asks it once per item.
fn folder_fenced(
    conn: &Connection,
    folder_id: Option<i64>,
    kinds: &[&str],
) -> Result<(), ItemError> {
    let Some(folder) = folder_id else {
        return Ok(());
    };
    let kind: Option<String> = conn
        .prepare_cached("SELECT kind FROM collection_folders WHERE id = ?1")
        .and_then(|mut stmt| stmt.query_row(params![folder], |r| r.get(0)).optional())
        .map_err(ItemError::failed)?;
    match kind.as_deref() {
        None => Err(ItemError::Refused(FOLDER_GONE.to_owned())),
        Some(kind) if kinds.contains(&kind) => Ok(()),
        Some(_) => Err(ItemError::Refused(FOLDER_NOT_YOURS.to_owned())),
    }
}

/// Why one item of a batch did not land: **refused** — the sentence the single command would have
/// answered, and the batch goes on without it — or **failed**, a database that could not be read
/// or written, which no later item can be expected to get past, so it fails the whole batch.
///
/// The single doors never needed the difference (every error was the reader's answer either way),
/// so they keep `Result<_, String>` and reach this through `From`, which is the same sentence.
#[derive(Debug)]
pub(crate) enum ItemError {
    Refused(String),
    Failed(String),
}

impl ItemError {
    pub(crate) fn failed(e: impl ToString) -> Self {
        ItemError::Failed(e.to_string())
    }

    /// A write's error, sorted: a **constraint** the row broke (a CHECK, a NOT NULL) is about that
    /// row, so it is refused alone; anything else is the database's and fails the batch.
    pub(crate) fn of_statement(e: rusqlite::Error) -> Self {
        if e.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation) {
            ItemError::Refused(e.to_string())
        } else {
            ItemError::Failed(e.to_string())
        }
    }

    /// The answer of a `Result<_, String>` helper whose **every** refusal is one of `refusals` —
    /// constants, compared whole — sorted: one of those sentences is that refusal, and any other
    /// text can only be the database's. Exact only over such a helper; one that can refuse in a
    /// sentence built at the time (`format!`) has to answer an `ItemError` itself.
    pub(crate) fn sorted(e: String, refusals: &[&str]) -> Self {
        if refusals.contains(&e.as_str()) {
            ItemError::Refused(e)
        } else {
            ItemError::Failed(e)
        }
    }
}

impl From<ItemError> for String {
    fn from(e: ItemError) -> String {
        match e {
            ItemError::Refused(s) | ItemError::Failed(s) => s,
        }
    }
}

/// What an ordinary add may file into: the reader's own drawers, and nothing else.
///
/// The default set — [`add_entry`]'s door, and the whole of the paragraph above. A `deck` or
/// `removed` folder named here is a stale client or a bug.
///
/// `pub(crate)` for [`crate::trade::finish_trade`], which files a run of received cards through
/// [`add_entry_filed`] with this fence — the reader's own add, made once per line with one feed
/// row for the run.
pub(crate) const READER_FOLDERS: &[&str] = &[USER_KIND];

/// …and what a **deck-driven write** may file into, which is the reader's drawers plus the group
/// of the deck that same press answers for.
///
/// **The one widening of the fence in the crate, and it is a widening of that fence rather than
/// a second check.** The argument the paragraph above makes is that a request naming a `deck`
/// folder asserts something only the app's own writes may make true — *this deck holds these
/// copies* — so a caller passing this set has to be able to answer for the `deck_cards` row
/// behind them. **Two callers do, and each answers in its own way:**
///
/// * [`commit_import`], from `useImport`'s deck arm, which calls `deck_import_commit` and this
///   command in one press: it **wrote the list itself**, so the `deck_cards` rows and the copies
///   backing them are written together or not at all. Filed at the root instead, the deck would
///   read *missing* on every line the reader had just told the app they own, and every other
///   deck could still claim the copies.
/// * [`crate::deck_quick_add::quick_add`], the per-card menu row, which **checks that the list
///   already says so** — [`crate::deck::plays_card`] and
///   [`crate::collection_alloc::NOT_IN_DECK`], issue #358's invariant read from the creating
///   side.
///
/// **It was called `IMPORT_FOLDERS` until 2026-09-03 and the rename came with the second
/// caller.** A constant named after one press that a different press passes is exactly the rot
/// this repo greps for: the next reader would have gone looking for an import.
///
/// `removed` stays out. `Recently removed` is where copies go when they *leave* a deck, and a
/// write naming it would be cardboard that arrives already discarded.
pub(crate) const DECK_WRITE_FOLDERS: &[&str] = &[USER_KIND, DECK_KIND];

/// `COLLECTION_FOLDER_KINDS[1]` — the one folder that stands for a deck.
///
/// By index rather than by spelling, [`crate::collection_alloc`]'s rule: the word here and the
/// word the CHECK allows cannot drift. `collection_folders`' own copy is private to that module.
const DECK_KIND: &str = crate::schema::COLLECTION_FOLDER_KINDS[1];

/// **The deck-custody fence on the reader's own writes to a row** (issue #1537) —
/// [`ENTRY_IN_A_DECK`] when the row `id` names is filed in a deck's group, `Ok` otherwise, and
/// `Ok` for an id that names nothing (the caller's own [`GONE`], or [`remove_entry`]'s silent
/// success, answers that).
///
/// A copy in a deck's group is the deck's arithmetic: the deck reads what it owns off the rows in
/// its group at its printing and finish. So a write that changes how many copies sit there, or
/// which printing or finish they are, changes what the deck says it owns without the deck being
/// told — a `+` left a copy the list did not claim, a `−` to zero deleted the deck's copy, and a
/// finish or a printing changed left the deck reading the card missing while its copy sat in its
/// own folder. The Collection page drew this fence (`entryFences.ts`) and the card modal did not;
/// here it covers every surface at once.
///
/// **Asked by [`set_quantity`], [`update_entry`] (its `finish` and `quantity`),
/// [`set_entry_printing`], [`remove_entry`] and [`remove_entries`]** — the commands a reader
/// reaches — and **never by [`delete_entry`] or [`fold_entry`]**, the primitives the deck's own
/// writes (`collection_alloc`, `deck_pull`, trades) are built from. Those are the sanctioned
/// routes: they change the copies and the deck in one transaction. The way out of a group is to
/// cut the card from the deck ([`crate::collection_alloc::deck_to_collection`]), which is what
/// the sentence says.
pub(crate) fn refuse_in_a_deck(conn: &Connection, id: i64) -> Result<(), String> {
    let in_a_deck: bool = conn
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM collection_entries e
                              JOIN collection_folders f ON f.id = e.folder_id
                             WHERE e.id = ?1 AND f.kind = ?2)",
            params![id, DECK_KIND],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if in_a_deck {
        return Err(ENTRY_IN_A_DECK.to_owned());
    }
    Ok(())
}

/// The printing, as the entry will remember it.
fn printing_of(conn: &Connection, card_id: &str) -> Result<(String, String, String), String> {
    Ok(printing_checked(conn, card_id)?)
}

/// [`printing_of`] with the unknown printing ([`ItemError::Refused`]) kept apart from a read that
/// failed — [`folder_fenced`]'s split, for the same caller.
fn printing_checked(
    conn: &Connection,
    card_id: &str,
) -> Result<(String, String, String), ItemError> {
    conn.prepare_cached("SELECT set_code, collector_number, lang FROM cards WHERE id = ?1")
        .and_then(|mut stmt| {
            stmt.query_row(params![card_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .optional()
        })
        .map_err(ItemError::failed)?
        .ok_or_else(|| {
            ItemError::Refused(format!(
                "no card with the id `{card_id}` is in the card database"
            ))
        })
}

/// What a [`crate::activity`] row says about one entry, read **before** the write changes it.
///
/// Every recording site in this module wants the same four facts and three of them stop being
/// answerable afterwards: the quantity and the folder are what the write is about to change, and
/// the row itself may not survive it. One `SELECT` rather than one per site, and `None` for an
/// id nothing answers to — which every caller here already has a refusal for.
///
/// `card_name` is denormalised into the feed for `activity.card_name`'s stated reason: a line
/// that can only say `bolt-lea` once the printing leaves `cards` is not a line. It is `None`
/// when the join finds nothing, which the sentence degrades over rather than guessing at.
pub(crate) struct EntryFacts {
    pub(crate) card_id: Option<String>,
    pub(crate) card_name: Option<String>,
    pub(crate) quantity: i64,
    pub(crate) folder: Option<String>,
}

/// [`EntryFacts`] for one entry, or `None` when there is no such row.
///
/// The `cards` join is `from_sql`'s in shape and a `LEFT JOIN` for its reason — an entry whose
/// printing has left the corpus is exactly the row the denormalised name exists for.
pub(crate) fn entry_facts(conn: &Connection, id: i64) -> Result<Option<EntryFacts>, String> {
    conn.query_row(
        "SELECT e.card_id, c.name, e.quantity, f.name
           FROM collection_entries e
           LEFT JOIN cards c ON c.id = e.card_id
           LEFT JOIN collection_folders f ON f.id = e.folder_id
          WHERE e.id = ?1",
        params![id],
        |r| {
            Ok(EntryFacts {
                card_id: r.get(0)?,
                card_name: r.get(1)?,
                quantity: r.get(2)?,
                folder: r.get(3)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// The drawer's name for a feed payload — `None` for the root, which is a **place** and not an
/// absence (`activityText.ts` draws no clause for it rather than naming it).
fn folder_name(conn: &Connection, folder_id: Option<i64>) -> Result<Option<String>, String> {
    let Some(id) = folder_id else {
        return Ok(None);
    };
    conn.query_row(
        "SELECT name FROM collection_folders WHERE id = ?1",
        params![id],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// The card's name, for the one site that has an id and no row to read it off.
fn card_name_of(conn: &Connection, card_id: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT name FROM cards WHERE id = ?1",
        params![card_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// Add copies, folding into the row that already holds this grain.
///
/// **The grain includes the folder since schema v24**, which is what makes "Add to → Binder" an
/// *add* rather than a move: the same printing filed in two places is two rows, so an add can
/// never quietly relocate copies the reader filed last week. [`EntryInput::folder_id`] is the
/// field, `None` is the root, and the column has to be written by this statement rather than by
/// a follow-up move — the conflict target is `COLLECTION_GRAIN` verbatim, so the column that
/// decides which row is folded into must be set before the conflict is resolved.
///
/// **This is where the reader's own add is recorded in [`crate::activity`], and
/// [`add_entry_filed`] deliberately is not.** The two callers that reach past this door are a
/// bulk import — which records one row carrying its count — and `deck_quick_add::quick_add`,
/// which writes a `deck_audit` row and by the feed's first rule must not write a second line
/// about the same press. The production caller of *this* function, `collection_add`, is the
/// reader's own gesture, which is what makes this the right rung.
///
/// **The upsert and its feed row are one savepoint** ([`crate::db::in_savepoint`], issue #550).
/// Neither command wrapper opens a transaction, so until then the upsert autocommitted on its
/// own — and a `card_name_of`, a `folder_name` or the activity insert that failed after it
/// answered an error over copies already added, which the reader's second press then added
/// again. A savepoint rather than a transaction because it nests: a caller that holds its own
/// transaction still owns this write, and a rollback there still takes both rows back.
pub fn add_entry(conn: &Connection, input: &EntryInput) -> Result<EntryChange, String> {
    crate::db::in_savepoint(conn, "collection_add", || {
        let change = add_entry_filed(conn, input, READER_FOLDERS)?;
        // The folder is read back by name because the feed outlives the folder, exactly as
        // `card_name` outlives the printing.
        crate::activity::record(
            conn,
            crate::activity::COLLECTION,
            crate::activity::ADD,
            Some(&input.card_id),
            card_name_of(conn, &input.card_id)?.as_deref(),
            &serde_json::json!({
                "folder": folder_name(conn, input.folder_id)?,
                "finish": input.finish,
            }),
            input.quantity,
        )
        .map_err(|e| e.to_string())?;
        Ok(change)
    })
}

/// [`add_entry`] with the folder fence handed in, for the two callers that file into a folder no
/// reader may name themselves.
///
/// **A parameter rather than a second write**, and a `pub(crate)` door rather than a widening of
/// the public one: [`commit_import`] and [`crate::deck_quick_add::quick_add`] pass
/// [`DECK_WRITE_FOLDERS`] so a deck-driven write can file into that deck's group, and everything
/// else in the crate — 70-odd call sites, every one of them the reader's own add — reaches this
/// through [`add_entry`] and keeps [`READER_FOLDERS`]. The alternative was an add that landed at
/// the root and was then *moved*, which for a printing the reader already owns is a fold into
/// their root row followed by a move of the whole thing.
///
/// **`pub(crate)` and not `pub`.** `collection_add` refuses a `deck` folder outright and must go
/// on refusing; this door is reachable from inside the crate, where a caller can be held to
/// answering for the `deck_cards` row behind the copies, and from nowhere else.
///
/// **It writes no [`crate::activity`] row**, and neither do its two callers per line:
/// [`commit_import`] records one row carrying its count, and `deck_quick_add::quick_add` writes
/// a `deck_audit` row instead (one event, one line). [`add_entry`] is where the reader's own add
/// is recorded.
pub(crate) fn add_entry_filed(
    conn: &Connection,
    input: &EntryInput,
    folders: &[&str],
) -> Result<EntryChange, String> {
    Ok(add_entry_checked(conn, input, folders)?)
}

/// [`add_entry_filed`]'s body, answering an [`ItemError`] so [`add_entries`] can tell an item it
/// should skip from a database it cannot go on writing. **One body for both**, so a batch refuses
/// exactly what a single add refuses, in its words.
///
/// The statements are `prepare_cached`: a batch of a thousand adds parses the upsert once rather
/// than a thousand times, and a single add pays nothing for it.
fn add_entry_checked(
    conn: &Connection,
    input: &EntryInput,
    folders: &[&str],
) -> Result<EntryChange, ItemError> {
    let finish = valid_finish(&input.finish).map_err(ItemError::Refused)?;
    let condition = valid_condition(input.condition.as_deref()).map_err(ItemError::Refused)?;
    // Not `valid_quantity`: *adding* zero copies is a no-op dressed as a write, and would
    // conjure a row out of nothing on a card the user never said they had. Zero is a state
    // a row can be moved to (`set_quantity`), never a state it can be created in.
    if input.quantity <= 0 {
        return Err(ItemError::Refused(ZERO_ADD.to_owned()));
    }
    valid_quantity(input.tradelist_quantity, "tradelist quantity").map_err(ItemError::Refused)?;
    let grading = canonical_grading(input.grading.as_deref()).map_err(ItemError::Refused)?;
    folder_fenced(conn, input.folder_id, folders)?;
    let (set_code, collector_number, lang) = printing_checked(conn, &input.card_id)?;

    // The conflict target is `COLLECTION_GRAIN` verbatim — the same text the unique index
    // was created from. Anything else is a runtime "ON CONFLICT clause does not match any
    // PRIMARY KEY or UNIQUE constraint", which is why the fragment is a constant.
    //
    // The quantities add; everything else is a first-writer-wins detail. A second add of a
    // card you already own is the user saying "one more of these", not "and here is what I
    // paid for it this time" — so a purchase price, a source or a note already on the row
    // stays, and one supplied for a row that has none is taken.
    //
    // `tags` and `condition_original` are deliberately not in the `DO UPDATE` at all, and
    // for opposite reasons. Tags are a set the user curates on the row; folding a quick-add's
    // (usually empty) tags in would either wipe that set or need a merge this statement is
    // the wrong place for. `condition_original` is the *provenance* of the condition already
    // on the row — the string the first import used — and a later add cannot retroactively
    // change what an earlier file said. Both stay as they are; the entry editor is where
    // they change, through `update_entry`.
    //
    // `tradelist_quantity` is clamped to `quantity` in both arms: a tradelist bigger than
    // the pile it is drawn from is not a promise anyone can keep, and the importer is the
    // caller that will send one. `set_quantity` and `update_entry` already enforce it.
    let sql = format!(
        "INSERT INTO collection_entries
            (card_id, set_code, collector_number, lang, finish, condition, condition_original,
             quantity, tradelist_quantity, purchase_price, purchase_currency, acquired_at,
             acquisition_source, serial_number, altered, signed, proxy, misprint, grading,
             tags, notes, folder_id, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,min(?9,?8),?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,
                 coalesce(?20,'[]'),?21,?22, unixepoch(), unixepoch())
         ON CONFLICT({COLLECTION_GRAIN}) DO UPDATE SET
            quantity = collection_entries.quantity + excluded.quantity,
            tradelist_quantity =
                min(collection_entries.tradelist_quantity + excluded.tradelist_quantity,
                    collection_entries.quantity + excluded.quantity),
            purchase_price = coalesce(collection_entries.purchase_price, excluded.purchase_price),
            purchase_currency =
                coalesce(collection_entries.purchase_currency, excluded.purchase_currency),
            acquired_at = coalesce(collection_entries.acquired_at, excluded.acquired_at),
            acquisition_source =
                coalesce(collection_entries.acquisition_source, excluded.acquisition_source),
            notes = coalesce(collection_entries.notes, excluded.notes),
            updated_at = unixepoch()
         RETURNING id, quantity"
    );
    let mut stmt = conn.prepare_cached(&sql).map_err(ItemError::failed)?;
    let (id, quantity): (i64, i64) = stmt
        .query_row(
            params![
                input.card_id,
                set_code,
                collector_number,
                lang,
                finish,
                condition,
                input.condition_original,
                input.quantity,
                input.tradelist_quantity,
                input.purchase_price,
                input.purchase_currency,
                input.acquired_at,
                input.acquisition_source,
                input.serial_number,
                input.altered,
                input.signed,
                input.proxy,
                input.misprint,
                grading,
                input.tags,
                input.notes,
                input.folder_id,
            ],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(ItemError::of_statement)?;
    Ok(EntryChange {
        id,
        quantity,
        removed: false,
    })
}

/// One line of an import, after TypeScript has decided everything a *collection* decision is.
///
/// The condition is `Option` rather than defaulted here: an absent one means the file said
/// nothing, and the **dialog** is where the reader chose what that becomes. Defaulting it in two
/// places is how the preview and the write come to disagree.
///
/// # Six of these fields are the grain, and they were hard-coded until schema v24
///
/// `altered`, `signed`, `proxy`, `misprint`, `serial_number` and `grading` are terms of
/// [`COLLECTION_GRAIN`], and [`commit_import`] used to write a default for every one of them.
/// The consequence was not a lost flag: it was that a re-import could **never** land on a
/// reader's altered or graded row, because the row it conflicted against was at a different
/// grain. It wrote a second all-defaults entry beside the real one — quietly, on the one screen
/// whose whole job is not to duplicate what the collection already records.
///
/// **`#[serde(default)]` on the six**, so a planner written before they existed still
/// deserialises and an absent field still means the plain copy an import has always described.
/// That is `crate::import::ImportItem::inactive`'s rule, for its reason.
///
/// `grading` rides as the **text the file carried** and is canonicalised by the write rather
/// than here: [`Grading`] is the one struct that owns that column's key order, and
/// [`canonical_grading`] — which [`add_entry`] and [`set_entry`] both call — is the one place it
/// is parsed and re-serialised. A second spelling built anywhere else is the same physical card
/// forking into a new row on every edit, with no constraint anywhere to catch it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionImportItem {
    pub card_id: String,
    pub quantity: i64,
    pub finish: String,
    pub condition: Option<String>,
    pub condition_original: Option<String>,
    pub purchase_price: Option<f64>,
    pub purchase_currency: Option<String>,
    pub acquired_at: Option<String>,
    pub acquisition_source: Option<String>,
    pub notes: Option<String>,
    #[serde(default)]
    pub serial_number: Option<String>,
    #[serde(default)]
    pub altered: bool,
    #[serde(default)]
    pub signed: bool,
    #[serde(default)]
    pub proxy: bool,
    #[serde(default)]
    pub misprint: bool,
    /// `{"company":"PSA","grade":"9","cert":"12345678"}` as JSON text — see the type doc.
    #[serde(default)]
    pub grading: Option<String>,
    /// The copies of this line on offer for trade — the export's `Tradelist quantity` read back
    /// (issue #555). **`None` is the file saying nothing**, and leaves the row's own number
    /// alone in both modes; `Some` **adds** in `add` mode — the copies came in with their offer,
    /// so the offer is first clamped to the copies the line brings — and **replaces** in `set`
    /// mode. Clamped to the row's quantity either way, every other write's rule: a tradelist
    /// bigger than the pile it is drawn from is not a promise anyone can keep.
    #[serde(default)]
    pub tradelist_quantity: Option<i64>,
    /// `collection_entries.tags` as the column holds it — a JSON array, `["cube"]` (issue #555).
    /// Refused in words by [`valid_tags`] when it is not JSON at all. **`None` leaves the row's
    /// tags alone**; `Some` is the new row's tags on an insert, is **unioned** into an existing
    /// row's in `add` mode (the row's own order first, then what the file adds, no duplicates) and
    /// **replaces** them in `set` mode. [`import_extras`] says why that is a follow-up statement
    /// rather than a change to the shared upserts.
    #[serde(default)]
    pub tags: Option<String>,
}

/// What a bulk import did — or, from [`preview_import`], would do. **`removed` is both lists'
/// since schema v24** — a `set` of 0 deletes a wish, and now deletes a collection row too
/// ([`set_quantity`] is where that reversal is argued). It was the wishlist's alone and 0 here, and
/// the one shape covering both commands is what made the change a count rather than a field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCommitOutcome {
    pub added: i64,
    pub updated: i64,
    pub removed: i64,
    /// The net copies the write gained — negative when a `set` file lowers more than it raises.
    /// The same number as the feed row's `delta`, which is what the preview's sentence and the
    /// day header must agree on.
    pub copies: i64,
    /// **A collection `set` at the root only**, and `0` everywhere else: copies of a line's grain
    /// filed in folders beyond what the file's number accounts for, left where they are (issue
    /// #555) — see [`walk_import`].
    pub left_in_folders: i64,
    /// The ticket [`crate::bulk_undo::undo`] takes back, or `None` when nothing changed — and
    /// always from the preview, the scanner's tray commit and an import into a deck's group (see
    /// [`commit_import`] for the last).
    pub undo_id: Option<u64>,
}

/// [`add_entry`] with one clause changed: the grain's quantity is **written**, not accumulated.
/// A `set` import means "this file's number is the truth", not "add these copies to what is
/// already there" — the collection's own asymmetry [`set_quantity`] already carries, reused here
/// for a row the caller named by grain instead of by id.
///
/// Every other column keeps `add_entry`'s first-writer-wins rule: a second write of a card the
/// reader already tracks is not licence to overwrite a purchase story they already recorded, and
/// a `set` import is still a second write. `tradelist_quantity` follows [`set_quantity`]'s own
/// clamp — `min(existing, new quantity)` — rather than `add_entry`'s additive cap, because a
/// written total is not a delta and clamping against the *old* quantity as well would let the
/// tradelist outlive the very quantity that bounds it.
/// `folders` is [`add_entry_filed`]'s parameter for [`add_entry_filed`]'s reason. This function
/// has exactly one caller, so it takes the fence directly rather than through a door of its own.
///
/// **Records no [`crate::activity`] row**: it is a consequence of [`commit_import`], which
/// records one row for the whole file.
fn set_entry(
    conn: &Connection,
    input: &EntryInput,
    folders: &[&str],
) -> Result<EntryChange, String> {
    let finish = valid_finish(&input.finish)?;
    let condition = valid_condition(input.condition.as_deref())?;
    valid_quantity(input.quantity, "collection quantity")?;
    valid_quantity(input.tradelist_quantity, "tradelist quantity")?;
    let grading = canonical_grading(input.grading.as_deref())?;
    folder_named(conn, input.folder_id, folders)?;
    let (set_code, collector_number, lang) = printing_of(conn, &input.card_id)?;

    // The conflict target is `COLLECTION_GRAIN` verbatim, exactly as [`add_entry`]'s is.
    let sql = format!(
        "INSERT INTO collection_entries
            (card_id, set_code, collector_number, lang, finish, condition, condition_original,
             quantity, tradelist_quantity, purchase_price, purchase_currency, acquired_at,
             acquisition_source, serial_number, altered, signed, proxy, misprint, grading,
             tags, notes, folder_id, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,min(?9,?8),?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,
                 coalesce(?20,'[]'),?21,?22, unixepoch(), unixepoch())
         ON CONFLICT({COLLECTION_GRAIN}) DO UPDATE SET
            quantity = excluded.quantity,
            tradelist_quantity =
                min(collection_entries.tradelist_quantity, excluded.quantity),
            purchase_price = coalesce(collection_entries.purchase_price, excluded.purchase_price),
            purchase_currency =
                coalesce(collection_entries.purchase_currency, excluded.purchase_currency),
            acquired_at = coalesce(collection_entries.acquired_at, excluded.acquired_at),
            acquisition_source =
                coalesce(collection_entries.acquisition_source, excluded.acquisition_source),
            notes = coalesce(collection_entries.notes, excluded.notes),
            updated_at = unixepoch()
         RETURNING id, quantity"
    );
    let (id, quantity): (i64, i64) = conn
        .query_row(
            &sql,
            params![
                input.card_id,
                set_code,
                collector_number,
                lang,
                finish,
                condition,
                input.condition_original,
                input.quantity,
                input.tradelist_quantity,
                input.purchase_price,
                input.purchase_currency,
                input.acquired_at,
                input.acquisition_source,
                input.serial_number,
                input.altered,
                input.signed,
                input.proxy,
                input.misprint,
                grading,
                input.tags,
                input.notes,
                input.folder_id,
            ],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    Ok(EntryChange {
        id,
        quantity,
        removed: false,
    })
}

/// Whether a pass over a file writes. [`walk_import`] is one function for the commit and the
/// preview, and this is the whole of the difference between them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Pass {
    Write,
    Preview,
}

/// The eleven terms of [`COLLECTION_GRAIN`] for one import line, with the index's `coalesce`s
/// applied — so two lines the unique index would call one grain are one key to the walk.
#[derive(Clone, PartialEq, Eq, Hash)]
struct ImportGrain {
    card_id: String,
    finish: String,
    condition: String,
    lang: String,
    altered: bool,
    signed: bool,
    proxy: bool,
    misprint: bool,
    serial_number: String,
    grading: String,
    folder: i64,
}

/// The row a grain holds, as far as the walk knows. `id` is `None` only for a row a preview has
/// planned and never written.
#[derive(Clone, Copy)]
struct Landed {
    id: Option<i64>,
    quantity: i64,
}

/// The row at exactly this grain, or `None`.
///
/// **All eleven terms, spelled out** — `collection_folders::refile_entry`'s probe and its rule:
/// every writer that probes for a collided collection row spells every term, because
/// [`COLLECTION_GRAIN`] is a list of expressions over one row and this compares it against bound
/// values. A probe short of the folder would plan a fold into a row in another drawer, and the
/// upsert — which does honour all eleven — would then insert: a preview promising an update over a
/// write that adds a row. `a_set_line_counts_only_copies_of_its_own_grain_as_filed_elsewhere` pins
/// the ten-term twin below; the write's own debug check pins this one on every import test.
fn row_at(conn: &Connection, g: &ImportGrain) -> Result<Option<Landed>, String> {
    conn.query_row(
        "SELECT id, quantity FROM collection_entries
          WHERE card_id = ?1 AND finish = ?2 AND condition = ?3 AND lang = ?4
            AND altered = ?5 AND signed = ?6 AND proxy = ?7 AND misprint = ?8
            AND coalesce(serial_number, '') = ?9 AND coalesce(grading, '') = ?10
            AND coalesce(folder_id, 0) = ?11",
        params![
            g.card_id,
            g.finish,
            g.condition,
            g.lang,
            g.altered,
            g.signed,
            g.proxy,
            g.misprint,
            g.serial_number,
            g.grading,
            g.folder
        ],
        |r| {
            Ok(Landed {
                id: Some(r.get(0)?),
                quantity: r.get(1)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// Copies of this line's grain **filed in any folder** — the first ten terms of
/// [`COLLECTION_GRAIN`] and `folder_id IS NOT NULL` for the eleventh. Deck groups and
/// `Recently removed` count: they are copies the reader has, and a file listing their whole
/// collection lists those too.
fn filed_elsewhere(conn: &Connection, g: &ImportGrain) -> Result<i64, String> {
    conn.query_row(
        "SELECT coalesce(sum(quantity), 0) FROM collection_entries
          WHERE card_id = ?1 AND finish = ?2 AND condition = ?3 AND lang = ?4
            AND altered = ?5 AND signed = ?6 AND proxy = ?7 AND misprint = ?8
            AND coalesce(serial_number, '') = ?9 AND coalesce(grading, '') = ?10
            AND folder_id IS NOT NULL",
        params![
            g.card_id,
            g.finish,
            g.condition,
            g.lang,
            g.altered,
            g.signed,
            g.proxy,
            g.misprint,
            g.serial_number,
            g.grading
        ],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

/// One import line as the shared writes take it.
fn import_input(item: &CollectionImportItem, folder_id: Option<i64>) -> EntryInput {
    EntryInput {
        card_id: item.card_id.clone(),
        finish: item.finish.clone(),
        condition: item.condition.clone(),
        condition_original: item.condition_original.clone(),
        quantity: item.quantity,
        // What the upserts do with it is exactly the import's rule on a *new* row — `min(offer,
        // copies)` — and, in `add` mode, on an existing one too: `add_entry_filed`'s `DO UPDATE`
        // adds the offers and clamps to the added copies. `set` onto an existing row is the one
        // case the shared statement answers differently, and [`import_extras`] finishes it.
        tradelist_quantity: item.tradelist_quantity.unwrap_or(0),
        purchase_price: item.purchase_price,
        purchase_currency: item.purchase_currency.clone(),
        acquired_at: item.acquired_at.clone(),
        acquisition_source: item.acquisition_source.clone(),
        // The six grain columns, carried rather than defaulted. Hard-coded here until schema
        // v24, which is why a re-import could not land on an altered or graded row — see
        // [`CollectionImportItem`].
        serial_number: item.serial_number.clone(),
        altered: item.altered,
        signed: item.signed,
        proxy: item.proxy,
        misprint: item.misprint,
        grading: item.grading.clone(),
        // A **new** row's tags, which both upserts' `INSERT` arms write as they stand. Onto an
        // existing row neither `DO UPDATE` touches the column, deliberately, and
        // [`import_extras`] is where the file's tags reach it.
        tags: item.tags.clone(),
        notes: item.notes.clone(),
        // The whole file into one folder, and `None` — the root — is what every caller that
        // names none still gets. **A file says nothing about a reader's filing**, which is why
        // this is the *command's* argument rather than a column on [`CollectionImportItem`]: the
        // import dialog's plain arm sends nothing and its rows land at the root exactly as they
        // always have, and only the deck arm names a destination, because that press wrote the
        // deck list in the same breath.
        folder_id,
    }
}

/// The two columns an import line carries that the shared upserts leave alone on an existing
/// row, written onto the row the upsert landed on — `tradelist` as a new offer clamped to the
/// row's copies, `tags` as the row's whole new list. `None` leaves a column as it is.
///
/// **A follow-up statement rather than a change to [`add_entry_filed`] or [`set_entry`]**,
/// because those statements are not the import's alone: seventy-odd call sites add through the
/// first, and their `DO UPDATE`s keep `tags` out **on purpose** — a quick-add's empty list folded
/// into a row would wipe the set the reader curated there. Only an import line can say something
/// about a row's tags, so only the import writes them, and only when the line carried some.
fn import_extras(
    conn: &Connection,
    id: i64,
    tradelist: Option<i64>,
    tags: Option<&str>,
) -> Result<(), String> {
    if tradelist.is_none() && tags.is_none() {
        return Ok(());
    }
    conn.execute(
        "UPDATE collection_entries
            SET tradelist_quantity =
                    CASE WHEN ?2 IS NULL THEN tradelist_quantity ELSE min(?2, quantity) END,
                tags = coalesce(?3, tags),
                updated_at = unixepoch()
          WHERE id = ?1",
        params![id, tradelist, tags],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// The row's tags with the file's appended — the row's own order first, then what the file adds,
/// nothing twice — or `None` when the file adds nothing the row does not already carry, so an
/// unchanged row is not rewritten (and a sync op is not spent saying so).
///
/// Both sides are read as lists: [`valid_tags`] asks for JSON and no more, so a row can hold a
/// bare `"cube"` or a `null`, and those read as the one tag and as none rather than failing the
/// file.
fn tag_union(row: &str, file: &str) -> Result<Option<String>, String> {
    let list = |text: &str| -> Result<Vec<serde_json::Value>, String> {
        Ok(
            match serde_json::from_str::<serde_json::Value>(text).map_err(|e| e.to_string())? {
                serde_json::Value::Array(tags) => tags,
                serde_json::Value::Null => Vec::new(),
                one => vec![one],
            },
        )
    };
    let mut merged = list(row)?;
    let had = merged.len();
    for tag in list(file)? {
        if !merged.contains(&tag) {
            merged.push(tag);
        }
    }
    if merged.len() == had {
        return Ok(None);
    }
    serde_json::to_string(&merged)
        .map(Some)
        .map_err(|e| e.to_string())
}

/// Write one line onto its grain, answering the id of the row it landed on. `target` is the
/// quantity the walk decided the row ends at; `existed` is whether it held a row already.
fn write_import_line(
    conn: &Connection,
    item: &CollectionImportItem,
    input: &EntryInput,
    set: bool,
    target: i64,
    existed: bool,
) -> Result<i64, String> {
    if set {
        let change = set_entry(
            conn,
            &EntryInput {
                quantity: target,
                ..input.clone()
            },
            DECK_WRITE_FOLDERS,
        )?;
        debug_assert_eq!(change.quantity, target, "the walk and the upsert disagree");
        // `set` replaces: the file's offer (clamped) and the file's tags, where it gave them.
        // A new row already took both from the `INSERT`.
        if existed {
            import_extras(
                conn,
                change.id,
                item.tradelist_quantity,
                item.tags.as_deref(),
            )?;
        }
        return Ok(change.id);
    }
    let change = add_entry_filed(conn, input, DECK_WRITE_FOLDERS)?;
    debug_assert_eq!(change.quantity, target, "the walk and the upsert disagree");
    // `add` unions: the row keeps every tag it had, and gains the file's.
    if let (true, Some(file)) = (existed, item.tags.as_deref()) {
        let row: String = conn
            .query_row(
                "SELECT tags FROM collection_entries WHERE id = ?1",
                params![change.id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if let Some(merged) = tag_union(&row, file)? {
            import_extras(conn, change.id, None, Some(&merged))?;
        }
    }
    Ok(change.id)
}

/// `add` or `set`, or a refusal — asked before anything is read, by the commit and the preview
/// alike.
fn valid_mode(mode: &str) -> Result<(), String> {
    if mode == "add" || mode == "set" {
        Ok(())
    } else {
        Err(format!(
            "`{mode}` is not an import mode. Use `add` or `set`."
        ))
    }
}

/// Both halves of an import — [`commit_import`], which writes, and [`preview_import`], which
/// does not — as **one pass**, so the numbers a preview promises are the numbers the press
/// answers (issue #555).
///
/// **What agrees by construction is the decision, not a recount.** Every line is validated with
/// its write's own refusals in its write's own order, placed on its grain, and classified here —
/// *added* (no row held the grain), *updated* (one did), *removed* (a `set` took it to zero) or
/// nothing at all — and [`Pass`] decides only whether the statements then run. The walk remembers
/// each grain it has touched, so a second line on one grain meets the row the first one planned
/// whether or not it was written. The commit also recounts the table in a debug build and
/// asserts the two agree, which is what holds [`row_at`]'s spelling of the grain to the upsert's.
///
/// **Counts are per line now, and that retires two oddities the row-count arithmetic had.** A
/// `set` of 0 for a grain holding no row used to *insert and delete* one — "1 added, 1 removed"
/// over a line that changed nothing, with `updated` clamped at zero to stop it going negative. It
/// writes nothing and counts nothing now; `added + updated + removed` can therefore be less than
/// the line count, and the feed's `rows` is exactly the lines that reached a row.
///
/// # `set` at the root counts what is filed elsewhere
///
/// **A `set` with no folder reads the file's number as the total at that grain across every
/// folder**, because that is what a file listing a collection means: an export writes copies
/// wherever they are filed, and a re-import says nothing about filing (issue #555). Until this,
/// the number was written into the root row while copies of the same grain sat in binders — so
/// importing an export back doubled every filed copy. Now the copies filed elsewhere count toward
/// it, and the **root row takes the difference**: `max(0, file − elsewhere)`. When the folders
/// alone already hold more, the root goes to zero and the surplus is reported in
/// [`ImportCommitOutcome::left_in_folders`] — **left where it is**, because moving or deleting a
/// reader's filed copies is not something a file can ask for. The grain's other ten terms must all
/// match; a foil in the binder is not a copy of a plain line.
///
/// **A `set` into a named folder is unchanged**: the file's number is that folder's row, which is
/// the deck arm's meaning — it wrote the list and files exactly the copies behind it.
fn walk_import(
    conn: &Connection,
    items: &[CollectionImportItem],
    mode: &str,
    folder_id: Option<i64>,
    pass: Pass,
) -> Result<ImportCommitOutcome, String> {
    let set = mode == "set";
    let mut slots: HashMap<ImportGrain, Option<Landed>> = HashMap::new();
    // Per grain rather than summed per line: the planner folds every line of one grain into one
    // item, and if a hand-made file repeats one the last line is the grain's `set`, so the last
    // surplus is the one left.
    let mut surplus: HashMap<ImportGrain, i64> = HashMap::new();
    let mut out = ImportCommitOutcome {
        added: 0,
        updated: 0,
        removed: 0,
        copies: 0,
        left_in_folders: 0,
        undo_id: None,
    };
    for item in items {
        let input = import_input(item, folder_id);
        // The refusals of the write this line reaches, in its order — so a preview of a file the
        // commit would refuse refuses in the commit's words. `folder_named` is the caller's, once.
        let finish = valid_finish(&input.finish)?;
        let condition = valid_condition(input.condition.as_deref())?;
        if set {
            valid_quantity(input.quantity, "collection quantity")?;
        } else if input.quantity <= 0 {
            return Err(ZERO_ADD.to_owned());
        }
        valid_quantity(input.tradelist_quantity, "tradelist quantity")?;
        let grading = canonical_grading(input.grading.as_deref())?;
        if let Some(tags) = input.tags.as_deref() {
            valid_tags(tags)?;
        }
        let (_, _, lang) = printing_of(conn, &input.card_id)?;
        let grain = ImportGrain {
            card_id: input.card_id.clone(),
            finish: finish.to_owned(),
            condition: condition.to_owned(),
            lang,
            altered: input.altered,
            signed: input.signed,
            proxy: input.proxy,
            misprint: input.misprint,
            serial_number: input.serial_number.clone().unwrap_or_default(),
            grading: grading.unwrap_or_default(),
            folder: folder_id.unwrap_or(0),
        };

        let landed = match slots.get(&grain) {
            Some(known) => *known,
            None => row_at(conn, &grain)?,
        };
        let held = landed.map_or(0, |row| row.quantity);
        let target = if !set {
            held + input.quantity
        } else if folder_id.is_some() {
            input.quantity
        } else {
            let elsewhere = filed_elsewhere(conn, &grain)?;
            surplus.insert(grain.clone(), (elsewhere - input.quantity).max(0));
            (input.quantity - elsewhere).max(0)
        };

        let now = match (landed, target) {
            // Only a `set` reaches zero, and with no row there is nothing to take away.
            (None, 0) => None,
            (Some(row), 0) => {
                out.removed += 1;
                if let (Pass::Write, Some(id)) = (pass, row.id) {
                    // [`delete_entry`] and not [`remove_entry`]: the recording door would write
                    // one feed line per zeroed line of the file, which is the bulk rule broken.
                    delete_entry(conn, id)?;
                }
                None
            }
            (row, target) => {
                if row.is_some() {
                    out.updated += 1;
                } else {
                    out.added += 1;
                }
                let id = match pass {
                    Pass::Preview => row.and_then(|r| r.id),
                    Pass::Write => Some(write_import_line(
                        conn,
                        item,
                        &input,
                        set,
                        target,
                        row.is_some(),
                    )?),
                };
                Some(Landed {
                    id,
                    quantity: target,
                })
            }
        };
        out.copies += now.map_or(0, |row| row.quantity) - held;
        slots.insert(grain, now);
    }
    out.left_in_folders = surplus.values().sum();
    Ok(out)
}

/// Whether `folder_id` names a deck's group — the one destination an import may file into that
/// its undo may not take back out of (see [`commit_import`]).
fn is_deck_group(conn: &Connection, folder_id: Option<i64>) -> Result<bool, String> {
    let Some(folder) = folder_id else {
        return Ok(false);
    };
    conn.query_row(
        "SELECT coalesce((SELECT kind = ?2 FROM collection_folders WHERE id = ?1), 0)",
        params![folder, DECK_KIND],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

/// **One transaction for the whole file**, which is the whole reason this exists rather than the
/// page calling `collection_add` per line: a 500-row CSV would otherwise be 500 transactions, and
/// a failure halfway through would leave a collection nobody can reason about.
///
/// [`walk_import`] decides and writes every line, and is where the counting, the `set` rule at the
/// root and the tags and tradelist columns are argued. **A `set` of 0 removes the row**, which is
/// [`set_quantity`]'s reversal reaching the importer: a file that says a printing is at zero is a
/// file saying the reader does not own it.
///
/// **It answers an undo ticket** ([`crate::bulk_undo`]), captured over every row of every card the
/// file names — the only rows a line can fold into, insert or delete — and registered after the
/// commit. **Except into a deck's group**: that import is one half of `useImport`'s deck arm,
/// which wrote the deck list in the same press through a command this ticket knows nothing about,
/// so taking the copies back out would leave the deck listing cards whose copies had walked off —
/// `set_entry_folder`'s `ENTRY_IN_A_DECK` invariant broken by an undo. Half an undo is worse than
/// none, which is `deck_to_collection`'s argument about `deck_undo` one boundary over.
pub fn commit_import(
    conn: &Connection,
    items: &[CollectionImportItem],
    mode: &str,
    folder_id: Option<i64>,
) -> Result<ImportCommitOutcome, String> {
    commit_import_in(conn, items, mode, folder_id, |_| Ok(()), true)
}

/// [`commit_import`], with one more write inside **its** transaction — run after the last item and
/// the activity row, before the commit — so the import and that write land together or not at
/// all. A refusal from `also` rolls the whole import back.
///
/// **One caller, `scanner::scanner_tray_commit`**, which stores what is left of the review tray
/// here: written by a second command after this one committed, an app closed in between restored
/// the rows this had already filed and the next commit filed them twice.
///
/// **It answers no undo ticket**, and that is the tray's doing: the lines the import filed have
/// left the stored tray in the same transaction, so an undo that took the copies back would leave
/// the scanned cards in neither place.
pub fn commit_import_with(
    conn: &Connection,
    items: &[CollectionImportItem],
    mode: &str,
    folder_id: Option<i64>,
    also: impl FnOnce(&Connection) -> Result<(), String>,
) -> Result<ImportCommitOutcome, String> {
    commit_import_in(conn, items, mode, folder_id, also, false)
}

/// Both doors' body; `undoable` is [`commit_import`]'s `true` and the scanner's `false`.
fn commit_import_in(
    conn: &Connection,
    items: &[CollectionImportItem],
    mode: &str,
    folder_id: Option<i64>,
    also: impl FnOnce(&Connection) -> Result<(), String>,
    undoable: bool,
) -> Result<ImportCommitOutcome, String> {
    // Before the transaction opens, not inside it: a refusal that has already begun a write
    // is a rollback the reader pays for.
    valid_mode(mode)?;
    // The folder, for the same reason and one line later. [`add_entry_filed`] and [`set_entry`]
    // each ask again per item — that is their own door and it stays theirs — but a stale folder
    // id asked about *here* is a sentence rather than a rollback, which is what the mode check
    // above is buying too.
    folder_named(conn, folder_id, DECK_WRITE_FOLDERS)?;
    let undoable = undoable && !is_deck_group(conn, folder_id)?;
    // The row and copy totals, read on both sides of the walk in a debug build only: the walk's
    // own per-line counts are the outcome, and this is the check that they describe the table.
    let totals = |c: &Connection| -> Result<(i64, i64), String> {
        c.query_row(
            "SELECT count(*), coalesce(sum(quantity), 0) FROM collection_entries",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())
    };
    let before = if cfg!(debug_assertions) {
        Some(totals(conn)?)
    } else {
        None
    };

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let capture = if undoable {
        let cards: Vec<&str> = items.iter().map(|i| i.card_id.as_str()).collect();
        Some(Capture::begin(
            &tx,
            Table::Collection,
            "card_id IN (SELECT value FROM json_each(?1))",
            vec![json_list(&cards)],
        )?)
    } else {
        None
    };
    let mut out = walk_import(&tx, items, mode, folder_id, Pass::Write)?;
    if let Some((rows, copies)) = before {
        let (rows_after, copies_after) = totals(&tx)?;
        debug_assert_eq!(
            (rows_after - rows, copies_after - copies),
            (out.added - out.removed, out.copies),
            "the import's per-line counts disagree with the table it wrote"
        );
    }

    // **One row for the whole file**, the feed's second rule: an import of 5 000 cards must not
    // be 5 000 lines. `cards` is what the *file* said — the copies it named, which is the number
    // the reader recognises — and `rows` is the collection lines it landed on, which is the unit
    // somebody who wants to go and find them counts. `delta` is neither: it is the net copies
    // the collection gained, which a `set` file can make negative.
    let feed = Feed {
        kind: crate::activity::IMPORT,
        card_id: None,
        card_name: None,
        payload: serde_json::json!({
            "cards": items.iter().map(|i| i.quantity).sum::<i64>(),
            "rows": out.added + out.updated + out.removed,
        }),
        delta: out.copies,
    };
    feed.record(&tx, Table::Collection)?;
    let changes = capture.map(|c| c.finish(&tx)).transpose()?;
    also(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    // After the commit and never before it — a ticket for a write that rolled back would put
    // back rows that were never taken away.
    out.undo_id = changes.and_then(|c| crate::bulk_undo::register(c, feed));
    Ok(out)
}

/// What [`commit_import`] would answer for the same arguments, **writing nothing** — the numbers
/// the import dialog's sentence is built from, so a `set` file stops promising "N cards will be
/// added" over a press that lowers some quantities and leaves others alone (issue #555).
///
/// **The same [`walk_import`] with [`Pass::Preview`]**, on the read connection: every refusal,
/// every count and the `set` rule at the root are the commit's own code. A rolled-back write was
/// the other way to get that agreement, and it was refused on measurement of what a rollback does
/// *not* undo: the write connection's update hook marks the mirror and every other window's
/// change mask per row, and `rollback_hook` clears only the cross-file fence — so a preview
/// would have re-rendered the plain-text backup and refetched every open window's collection over
/// a write that never happened, and queued behind the write lock besides.
///
/// `undo_id` is always `None`: nothing was done, so there is nothing to take back.
pub fn preview_import(
    conn: &Connection,
    items: &[CollectionImportItem],
    mode: &str,
    folder_id: Option<i64>,
) -> Result<ImportCommitOutcome, String> {
    valid_mode(mode)?;
    folder_named(conn, folder_id, DECK_WRITE_FOLDERS)?;
    walk_import(conn, items, mode, folder_id, Pass::Preview)
}

/// Set an absolute quantity. **Zero removes the row**, and the row's whole story with it.
///
/// This is the reversal of the ruling `collection_entries`' schema comment was written under,
/// and it was the reader's own call. A collection is what somebody *has*; a row saying they
/// have none of a printing is a row that says nothing, and every list, count and total in the
/// app carried a special case to describe it. So the stepper in the collection table taken to
/// zero now means what it looks like it means.
///
/// **What that costs is exactly what the old rule was preserving**, and it is worth naming
/// rather than discovering: the row's `condition` and `condition_original`, the purchase price
/// and currency, `acquired_at`, the acquisition source, the notes and the tags all go. A reader
/// who trades a playset away and buys it back next year retypes every one of them.
///
/// [`remove_entry`] is therefore no longer the only door out — but it is still the only one
/// that is *unconditional*: an id that resolves to nothing is a success there and [`GONE`]
/// here, because an adjustment to a row that is not there could not do what it was asked.
///
/// **`CHECK (quantity >= 0)` stays on the column** and is not a leftover: the guard is the
/// command, and an intermediate zero inside a transaction — [`commit_import`]'s `set` mode
/// writes one before deleting it — is still legal. [`update_entry`] is the other deliberate
/// exception, and its own doc says why.
///
/// **The write and its feed row are one savepoint** — [`add_entry`]'s rule and issue #550's
/// reason: a feed insert that failed after an autocommitted write answered an error over a
/// change that had landed. Each early [`GONE`] in [`set_quantity_inner`] leaves the savepoint
/// having written nothing, so its rollback costs nothing.
pub fn set_quantity(conn: &Connection, id: i64, quantity: i64) -> Result<EntryChange, String> {
    valid_quantity(quantity, "collection quantity")?;
    crate::db::in_savepoint(conn, "collection_set_quantity", || {
        set_quantity_inner(conn, id, quantity)
    })
}

/// [`set_quantity`]'s body, inside the savepoint that function opens — split out so the early
/// returns below stay a function's early returns rather than becoming a closure's.
fn set_quantity_inner(conn: &Connection, id: i64, quantity: i64) -> Result<EntryChange, String> {
    // Read before the write, because the write is what makes them unanswerable — and a `None`
    // here is the same [`GONE`] both arms below answer, asked one statement earlier.
    let Some(facts) = entry_facts(conn, id)? else {
        return Err(GONE.to_owned());
    };
    // The deck-custody fence (issue #1537). **Asked even when the number is the one already
    // there**: the stepper that sent it is a control on copies the reader may not count, and a
    // success would tell it otherwise.
    refuse_in_a_deck(conn, id)?;
    if quantity == 0 {
        let gone = conn
            .execute("DELETE FROM collection_entries WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        if gone == 0 {
            return Err(GONE.to_owned());
        }
        // **A stepper taken to zero is a `remove` and not a `quantity` change**, because the row
        // is gone and its whole story with it — the sentence a reader needs is "Removed 2 ×
        // Lightning Bolt", not "changed it from 2 to 0" about a row they can no longer open.
        crate::activity::record(
            conn,
            crate::activity::COLLECTION,
            crate::activity::REMOVE,
            facts.card_id.as_deref(),
            facts.card_name.as_deref(),
            &serde_json::json!({ "folder": facts.folder }),
            -facts.quantity,
        )
        .map_err(|e| e.to_string())?;
        return Ok(EntryChange {
            id,
            quantity: 0,
            removed: true,
        });
    }
    let changed = conn
        .execute(
            "UPDATE collection_entries
                SET quantity = ?2,
                    -- A tradelist bigger than the pile it is drawn from is not a promise
                    -- anyone can keep — and at zero copies there is nothing to offer.
                    tradelist_quantity = min(tradelist_quantity, ?2),
                    updated_at = unixepoch()
              WHERE id = ?1",
            params![id, quantity],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err(GONE.to_owned());
    }
    crate::activity::record(
        conn,
        crate::activity::COLLECTION,
        crate::activity::QUANTITY,
        facts.card_id.as_deref(),
        facts.card_name.as_deref(),
        &serde_json::json!({ "from": facts.quantity, "to": quantity }),
        quantity - facts.quantity,
    )
    .map_err(|e| e.to_string())?;
    Ok(EntryChange {
        id,
        quantity,
        removed: false,
    })
}

/// The edit, as one statement. Absent fields are left alone (`coalesce(?n, column)`), which is
/// what makes it usable from a form that only sends what it changed.
///
/// **`OR IGNORE`, and that is [`update_entry`]'s whole collision detector**: eight of the
/// eighteen holes are grain columns, so an edit really can land on a row the collection already
/// holds — and a plain `UPDATE` answers that as `UNIQUE constraint failed`, from inside a
/// statement that has already decided nothing. Ignored, it changes no row and returns nothing,
/// which is the same answer an id that is not there gives; telling the two apart is the caller's
/// next question, and it is a cheaper one than unpicking an error string.
///
/// **`OR IGNORE` ignores *every* constraint on the table, though, not only
/// `idx_collection_grain` — so the ignore is narrowed by refusing the rest in words before this
/// statement ever runs.** Otherwise a third reason for "no row changed" arrives dressed as the
/// first two: a bad value updates nothing, no collision target is found, and the answer is
/// [`GONE`] about a row that is sitting right there. The census, and where each one is stopped:
/// `finish` and `condition` by [`valid_finish`] and [`valid_condition`], `quantity` and
/// `tradelist_quantity` by [`valid_quantity`], `grading`'s `json_valid` by [`canonical_grading`],
/// which re-serialises it, and `tags`' by [`valid_tags`], which was the one hole and the one this
/// paragraph was written for. `NOT NULL` cannot fire — every hole is a `coalesce` over the
/// column's own value — and the two soft columns (`card_id`, `lang`) are not reachable from a
/// patch at all. **A new CHECK on `collection_entries` needs its refusal on this list**, or it
/// will be reported to a reader as a deleted row.
///
/// One constant because [`update_entry`] runs it **three times** on the folding path — once with
/// every hole filled, then with only the two quantities onto the source before the fold, then
/// with the grain and quantity holes bound to NULL onto the survivor after it, which is the same
/// statement saying "leave the grain alone".
const PATCH_SQL: &str = "UPDATE OR IGNORE collection_entries SET
                finish = coalesce(?2, finish),
                condition = coalesce(?3, condition),
                condition_original = coalesce(?4, condition_original),
                quantity = coalesce(?5, quantity),
                tradelist_quantity = min(coalesce(?6, tradelist_quantity),
                                         coalesce(?5, quantity)),
                purchase_price = coalesce(?7, purchase_price),
                purchase_currency = coalesce(?8, purchase_currency),
                acquired_at = coalesce(?9, acquired_at),
                acquisition_source = coalesce(?10, acquisition_source),
                serial_number = coalesce(?11, serial_number),
                altered = coalesce(?12, altered),
                signed = coalesce(?13, signed),
                proxy = coalesce(?14, proxy),
                misprint = coalesce(?15, misprint),
                grading = coalesce(?16, grading),
                tags = coalesce(?17, tags),
                notes = coalesce(?18, notes),
                updated_at = unixepoch()
             WHERE id = ?1
             RETURNING quantity";

/// Apply an edit. Absent fields are left alone — see [`PATCH_SQL`], which is the statement.
///
/// A `quantity` of zero is applied like any other and **keeps the row**, which is the one place
/// left in this module where zero does. [`set_quantity`] deletes at zero because a stepper taken
/// to zero says "I have none of these"; this is an edit form, and nothing a reader types into a
/// number field beside seven other fields should delete the row they are editing. The
/// asymmetry is deliberate and is the reason the column's `CHECK` is `>= 0`.
///
/// # An edit onto a grain the collection already holds folds into it
///
/// Eight of the patch's fields are grain columns, so a reader can ask a row to become a row they
/// already have — the same LP copy edited to NM when an NM row is already there. That answered
/// a refusal until schema v24 ("You already have an entry for that printing at that finish and
/// condition — change its quantity instead"), which put the work back on the reader and was
/// already the odd one out: `collection_folders::set_entry_folder` merges rather than refusing
/// when a card is filed into a folder that holds its printing, and `reconcile` has folded a
/// collided repoint since Plan 2. An edit is the same fact from the third side — the reader has
/// said these two rows are one row — so it is answered the same way, by the same five statements
/// ([`fold_entry`]).
///
/// **The answer therefore names a row the caller did not pass in.** That is what [`EntryChange`]
/// carries an `id` for, and the collection table has to follow it: the row the reader was editing
/// is gone.
///
/// **The patch's two quantities are applied to the source *before* the fold**, so a reader who
/// corrects the condition and the quantity in one press folds the quantity they typed rather
/// than the one the row had. **The rest of its non-grain half is applied to the survivor
/// *after* it** (issue #1124): [`fold_entry`] keeps the survivor's own price, date, source and
/// note and never moves `tags` or `condition_original`, which is right for a fold nobody typed
/// and wrong for this one — a tag or a price typed into the form is the reader's latest
/// statement about these copies, and the feed line names it as changed. The grain half is
/// applied to nothing at all — the surviving row already carries every value it names, which is
/// precisely why the two collided.
///
/// **Why not `collection_folders::refile_entry`, which is the crate's other merge-on-taken-grain
/// door**: that one probes for a target using the row's grain *as stored*, so it can express
/// "this row moved onto a folder that is taken" and cannot express "this row was edited onto a
/// grain that is taken" — the ten non-folder terms differ at the moment it would have to look.
/// The fields an [`EntryPatch`] actually names, in the spelling the wire uses.
///
/// **camelCase and not the column names**, because `activityText.ts` turns `purchasePrice` into
/// *purchase price* by splitting on case — a transformation rather than a table, so a column
/// added later needs no second list over there. The order is the struct's, which is the order
/// the editor draws them in.
fn patched_fields(patch: &EntryPatch) -> Vec<&'static str> {
    let mut fields = Vec::new();
    let mut named = |present: bool, name: &'static str| {
        if present {
            fields.push(name);
        }
    };
    named(patch.finish.is_some(), "finish");
    named(patch.condition.is_some(), "condition");
    named(patch.condition_original.is_some(), "conditionOriginal");
    named(patch.quantity.is_some(), "quantity");
    named(patch.tradelist_quantity.is_some(), "tradelistQuantity");
    named(patch.purchase_price.is_some(), "purchasePrice");
    named(patch.purchase_currency.is_some(), "purchaseCurrency");
    named(patch.acquired_at.is_some(), "acquiredAt");
    named(patch.acquisition_source.is_some(), "acquisitionSource");
    named(patch.serial_number.is_some(), "serialNumber");
    named(patch.altered.is_some(), "altered");
    named(patch.signed.is_some(), "signed");
    named(patch.proxy.is_some(), "proxy");
    named(patch.misprint.is_some(), "misprint");
    named(patch.grading.is_some(), "grading");
    named(patch.tags.is_some(), "tags");
    named(patch.notes.is_some(), "notes");
    fields
}

pub fn update_entry(conn: &Connection, id: i64, patch: &EntryPatch) -> Result<EntryChange, String> {
    if let Some(f) = patch.finish.as_deref() {
        valid_finish(f)?;
    }
    if let Some(c) = patch.condition.as_deref() {
        valid_condition(Some(c))?;
    }
    if let Some(q) = patch.quantity {
        valid_quantity(q, "collection quantity")?;
    }
    if let Some(t) = patch.tradelist_quantity {
        valid_quantity(t, "tradelist quantity")?;
    }
    // The one CHECK on this table that nothing else here stands in front of — see [`valid_tags`]
    // for why `OR IGNORE` makes it this function's problem rather than SQLite's.
    if let Some(t) = patch.tags.as_deref() {
        valid_tags(t)?;
    }
    let grading = canonical_grading(patch.grading.as_deref())?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // Read inside the transaction and before the patch, for [`entry_facts`]' reason: the edit is
    // free to change the card's folder-less half of the grain, and on the folding path the row
    // this id names is about to stop existing.
    let facts = entry_facts(&tx, id)?;
    // The deck-custody fence (issue #1537), on the two fields a deck reads — how many copies sit
    // in its group, and which finish they are. **Only on a change**: a form that resends the
    // values the row already holds moves nothing a deck reads. The grade, the price, the tags and
    // the rest are the reader's to correct on a copy wherever it is filed — a fold they cause
    // stays inside the same group, so the deck's count is unchanged.
    if patch.finish.is_some() || patch.quantity.is_some() {
        let held: Option<(String, i64)> = tx
            .query_row(
                "SELECT e.finish, e.quantity FROM collection_entries e
                   JOIN collection_folders f ON f.id = e.folder_id
                  WHERE e.id = ?1 AND f.kind = ?2",
                params![id, DECK_KIND],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some((finish, quantity)) = held {
            if patch.finish.as_deref().is_some_and(|f| f != finish)
                || patch.quantity.is_some_and(|q| q != quantity)
            {
                return Err(ENTRY_IN_A_DECK.to_owned());
            }
        }
    }

    let applied: Option<i64> = tx
        .query_row(
            PATCH_SQL,
            params![
                id,
                patch.finish,
                patch.condition,
                patch.condition_original,
                patch.quantity,
                patch.tradelist_quantity,
                patch.purchase_price,
                patch.purchase_currency,
                patch.acquired_at,
                patch.acquisition_source,
                patch.serial_number,
                patch.altered,
                patch.signed,
                patch.proxy,
                patch.misprint,
                grading,
                patch.tags,
                patch.notes,
            ],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(quantity) = applied {
        record_edit(&tx, facts.as_ref(), patch)?;
        tx.commit().map_err(|e| e.to_string())?;
        return Ok(EntryChange {
            id,
            quantity,
            removed: false,
        });
    }

    // Nothing changed, and `OR IGNORE` will not say which of the two reasons it was. The
    // grain the edit *would have* landed on is the question that separates them: a row
    // answering it is the row in the way, and no row answering it means there was nothing to
    // edit. Ten of the eleven terms are `coalesce(<patch>, <the source's own>)` — the grain
    // **after** the patch rather than before it, which is `reconcile::collision_target`'s rule
    // and its reason. `card_id` and `lang` are properties of the printing and no patch reaches
    // them — [`set_entry_printing`] is the write that does, and it has a probe of its own for
    // this reason's mirror image; `folder_id` is `collection_folders`' to move and no patch reaches that either, so
    // both are read straight off the source row. Spelled out rather than interpolated from
    // `schema::COLLECTION_GRAIN` for that constant's own reason: it is a list of expressions
    // over one row, and this compares the same list between two.
    //
    // At most one row can match, because these eleven terms *are* `idx_collection_grain`.
    let target: Option<i64> = tx
        .query_row(
            "SELECT t.id FROM collection_entries t, collection_entries s
              WHERE s.id = ?1 AND t.id <> s.id
                AND t.card_id = s.card_id
                AND t.lang = s.lang
                AND t.finish = coalesce(?2, s.finish)
                AND t.condition = coalesce(?3, s.condition)
                AND t.altered = coalesce(?4, s.altered)
                AND t.signed = coalesce(?5, s.signed)
                AND t.proxy = coalesce(?6, s.proxy)
                AND t.misprint = coalesce(?7, s.misprint)
                AND coalesce(t.serial_number,'') = coalesce(?8, s.serial_number, '')
                AND coalesce(t.grading,'') = coalesce(?9, s.grading, '')
                AND coalesce(t.folder_id, 0) = coalesce(s.folder_id, 0)",
            params![
                id,
                patch.finish,
                patch.condition,
                patch.altered,
                patch.signed,
                patch.proxy,
                patch.misprint,
                patch.serial_number,
                grading,
            ],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(target) = target else {
        return Err(GONE.to_owned());
    };

    // The same statement with only the two quantity holes filled, onto the row that is about to
    // fold: the counts the reader typed are what the fold sums.
    tx.query_row(
        PATCH_SQL,
        params![
            id,
            None::<String>,
            None::<String>,
            None::<String>,
            patch.quantity,
            patch.tradelist_quantity,
            None::<f64>,
            None::<String>,
            None::<String>,
            None::<String>,
            None::<String>,
            None::<bool>,
            None::<bool>,
            None::<bool>,
            None::<bool>,
            None::<String>,
            None::<String>,
            None::<String>,
        ],
        |r| r.get::<_, i64>(0),
    )
    .map_err(|e| e.to_string())?;
    fold_entry(&tx, target, id).map_err(|e| e.to_string())?;
    // And once more onto the survivor, with the grain and quantity holes bound to NULL:
    // everything else the reader typed wins over what either row had, because `fold_entry`'s
    // "the survivor's own answer stands" is a rule for folds nobody typed (issue #1124).
    tx.query_row(
        PATCH_SQL,
        params![
            target,
            None::<String>,
            None::<String>,
            patch.condition_original,
            None::<i64>,
            None::<i64>,
            patch.purchase_price,
            patch.purchase_currency,
            patch.acquired_at,
            patch.acquisition_source,
            None::<String>,
            None::<bool>,
            None::<bool>,
            None::<bool>,
            None::<bool>,
            None::<String>,
            patch.tags,
            patch.notes,
        ],
        |r| r.get::<_, i64>(0),
    )
    .map_err(|e| e.to_string())?;
    let quantity: i64 = tx
        .query_row(
            "SELECT quantity FROM collection_entries WHERE id = ?1",
            params![target],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    // **One line for the fold too, and it is still an `edit`.** The reader pressed Save on a
    // form; that the two rows turned out to be one row is the app's answer to what they typed,
    // not a second thing that happened to them.
    record_edit(&tx, facts.as_ref(), patch)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(EntryChange {
        id: target,
        quantity,
        removed: false,
    })
}

/// [`update_entry`]'s feed row, written on both of that function's two success paths.
///
/// **`delta` is `0` even when the patch names a quantity**, which is the plan's rule and worth
/// the sentence: an edit form is not a stepper, the day header's `+7 / −6` is about copies coming
/// and going, and a correction typed into a number field beside seven others is neither.
///
/// A `None` facts is a row that was not there when the transaction opened — nothing to name, and
/// the statement that follows answers [`GONE`] anyway.
fn record_edit(
    tx: &Connection,
    facts: Option<&EntryFacts>,
    patch: &EntryPatch,
) -> Result<(), String> {
    let Some(facts) = facts else {
        return Ok(());
    };
    crate::activity::record(
        tx,
        crate::activity::COLLECTION,
        crate::activity::EDIT,
        facts.card_id.as_deref(),
        facts.card_name.as_deref(),
        &serde_json::json!({ "fields": patched_fields(patch) }),
        0,
    )
    .map_err(|e| e.to_string())
}

/// What [`set_entry_printing`] says when it was handed no printing at all.
///
/// A blank id is a caller sending an empty text input rather than a card, and it gets a sentence
/// of its own rather than [`printing_of`]'s: "no card with the id `` is in the card database" is
/// true, and names a lookup the reader never asked for.
const NO_PRINTING: &str = "Changing a printing needs the printing to change it to.";

/// What [`set_entry_printing`] says when the two ids are printings of *different cards*.
///
/// `deck::swap_printing`'s sentence one table over, and for its reason: which two were paired is
/// the whole question, so it names both — the one the row holds as `cards` has it, and the one
/// it was asked to become. The second half is re-spelled rather than borrowed because that one
/// is about what a *deck* plays, and this is about what a pile of cardboard *is*.
fn not_the_same_card(from: &str, to: &str) -> String {
    format!(
        "`{to}` is not another printing of `{from}`. Changing a printing changes which \
         printing these copies are, never which card they are."
    )
}

/// Change which printing a collection entry is — the card pane's "Use this printing", and
/// [issue #564](https://github.com/Msgaihede/mtg-grimoire/issues/564).
///
/// **The one write that reaches `collection_entries.card_id` after the row exists.** Until this,
/// a reader who had filed a Bolt under the wrong set could correct its finish, its condition and
/// every field of the editor, and not the one fact the row is *about*: [`update_entry`]'s
/// [`EntryPatch`] names neither `card_id` nor `lang`, deliberately, because they are properties
/// of the printing and a patch that could set them could disagree with the card it named. The
/// way out was to delete the row and add it again, which throws away what the reader paid, the
/// day they bought it and their note. This is `wishlist::set_wish_printing` one table over, and
/// its shape is that function's, clause for clause, where the two tables agree.
///
/// **All four printing columns move together, and none of them is the caller's.** `card_id` is
/// what was asked for; `set_code`, `collector_number` and `lang` are read off `cards` by
/// [`printing_of`] in the same transaction — [`EntryInput`]'s rule, for its reason: a caller that
/// could supply them could describe a printing other than the one it named. An id `cards` does
/// not have is refused in [`add_entry`]'s words, because it is [`printing_of`]'s sentence and the
/// same fact; a blank one is [`NO_PRINTING`]; a row id nothing answers to is [`GONE`], the
/// module's word for an adjustment that has nothing to adjust.
///
/// **The printing the row already holds is a no-op**, answered with the row's own
/// [`EntryChange`] and **no feed row**: nothing changed, and a line reading *Edited Lightning
/// Bolt · printing* over a press that picked the printing already there would be the feed
/// describing a change that did not happen. It is checked before the printing is looked up, so
/// a row whose printing has left `cards` can still be "changed" to itself without a refusal.
///
/// # Another printing of the same card, and never another card
///
/// The two ids' `oracle_id`s are compared and a mismatch is refused ([`not_the_same_card`]),
/// which is `deck::swap_printing`'s fence and **not** the wishlist's. `set_wish_printing`
/// deliberately does not police it, and says why: a wish is something the reader does not have,
/// and the worst a mispaired call does there is describe it as the wrong cardboard. Here the row
/// *is* cardboard — four copies repointed from Lightning Bolt to Black Lotus would be the
/// collection claiming four Lotuses at the same count, priced at Lotus prices, silently. The
/// pane offers only the card's own printings, but a fence in the UI is exactly what could be
/// wrong.
///
/// Both sides have to resolve for there to be a comparison, and that is swap_printing's rule
/// verbatim ([`crate::deck::oracle_of`] is the one read of it): **a row whose printing has left
/// `cards` is let through**, because its oracle id is unknowable and refusing on "cannot tell"
/// would fence the copies onto a dead printing — the one row this write most needs to be able to
/// move, since repointing it *is* the cure `needs_review` asks for.
///
/// # The finish is not re-checked against the new printing
///
/// **[`add_entry`] does not police a finish against `cards.finishes`, so neither does this.** It
/// asks [`valid_finish`] whether the word is one of [`FINISHES`] and nothing more, and a foil row
/// of a printing Scryfall lists as nonfoil-only is a row the collection can already hold today —
/// by an add, an import or a reconcile. A second, stricter rule here would make a repoint refuse
/// a row the table is perfectly happy with, and would be the first place in the module to have
/// an opinion about it. The finish rides across unchanged; [`update_entry`] is where it changes.
///
/// # A repoint onto a grain the collection already holds folds into it
///
/// `card_id` and `lang` are the first and fourth terms of [`COLLECTION_GRAIN`], so a reader can
/// ask a row to become one they already have — the LEA Bolt repointed to M10 while an M10 row at
/// the same finish, condition and folder is standing there. That is [`update_entry`]'s collision
/// read from its last side, and it is answered the same way, by [`fold_entry`]: the quantities
/// sum into the survivor, the source is deleted, and **the answer names the survivor's id and
/// quantity**, with `removed: false` because the copies are emphatically still in the
/// collection. The target is looked up by **every** term — the new printing's `card_id` and
/// `lang`, and the source's own other nine, **the folder included** — so an M10 row in another
/// binder is not the row in the way and is left alone: filing is `collection_folders`' to move,
/// and a fold that matched across folders is the exact bug the eleventh term exists to make
/// impossible.
///
/// # `needs_review` is cleared, but only on the path that keeps the row
///
/// Choosing a printing **is** the review, as `set_wish_printing` has it: the only sentences that
/// column carries are the reconciler's, and both are about an id — "Scryfall merged this
/// printing into …", "Scryfall removed this printing …" — that the row no longer holds once this
/// write lands. On the folding path the source goes and its flag with it, and the survivor's is
/// left alone for `reconcile`'s fold rule: that sentence is about the row that is staying, and
/// this press was not about it.
///
/// # The rest
///
/// **One `edit` row in [`crate::activity`] on both success paths**, `{"fields":["printing"]}` —
/// the word `set_wish_printing` already writes, so `activityText.ts` prints *Edited Lightning Bolt
/// · printing* for both tables with no new vocabulary. The facts are read **before** the write,
/// [`update_entry`]'s rule: on the folding path the row they describe is about to stop existing,
/// and the name is the old printing's, which is the card the reader was looking at when they
/// pressed. `delta` is 0 — which printing a pile is, is not a count.
///
/// **Captured for sync by the ordinary trigger** and needing nothing of its own:
/// `sync_engine::capture`'s `collection_entries` spec lists all four printing columns and
/// `needs_review` as fields, so the in-place path is one `put`, and the fold is a `put` on the
/// survivor and a `delete` of the source — the same two ops [`update_entry`]'s fold makes.
///
/// One transaction, for the reason every fold in this crate is one: mid-merge the copies are in
/// both rows or in neither.
pub fn set_entry_printing(
    conn: &Connection,
    id: i64,
    card_id: &str,
) -> Result<EntryChange, String> {
    let card_id = card_id.trim();
    if card_id.is_empty() {
        return Err(NO_PRINTING.to_owned());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // Before anything is decided: the repoint can fold this row into another and take it with
    // it, and a `None` here is the same [`GONE`] the statements below would answer later.
    let Some(facts) = entry_facts(&tx, id)? else {
        return Err(GONE.to_owned());
    };
    // `entry_facts` reads `card_id` off the entry itself, so it is never `None` for a row that
    // exists — the `Option` is the feed's, which shares the struct with rows that have no card.
    if facts.card_id.as_deref() == Some(card_id) {
        return Ok(EntryChange {
            id,
            quantity: facts.quantity,
            removed: false,
        });
    }
    // The deck-custody fence (issue #1537): the deck reads its copies at its printing, so a
    // repoint here would leave it reading the card missing while the copy sat in its own group.
    // After the no-op above, which changes nothing a deck reads.
    refuse_in_a_deck(&tx, id)?;
    let (set_code, collector_number, lang) = printing_of(&tx, card_id)?;

    if let Some(from) = facts.card_id.as_deref() {
        if let (Some(from_oracle), Some(to_oracle)) = (
            crate::deck::oracle_of(&tx, from)?,
            crate::deck::oracle_of(&tx, card_id)?,
        ) {
            if from_oracle != to_oracle {
                // Both resolved, so both are in `cards` and both have a name to give.
                let to_name = card_name_of(&tx, card_id)?.unwrap_or_else(|| card_id.to_owned());
                let from_name = facts.card_name.clone().unwrap_or_else(|| from.to_owned());
                return Err(not_the_same_card(&from_name, &to_name));
            }
        }
    }

    // The grain the repoint is *about to land on*: the new printing's two terms, and the
    // source's own nine. Spelled out rather than interpolated from [`COLLECTION_GRAIN`] for
    // [`update_entry`]'s reason — that constant is a list of expressions over one row, and this
    // compares the same list between two. At most one row can match, because these eleven terms
    // *are* `idx_collection_grain`.
    let target: Option<i64> = tx
        .query_row(
            "SELECT t.id FROM collection_entries t, collection_entries s
              WHERE s.id = ?1 AND t.id <> s.id
                AND t.card_id = ?2
                AND t.lang = ?3
                AND t.finish = s.finish
                AND t.condition = s.condition
                AND t.altered = s.altered
                AND t.signed = s.signed
                AND t.proxy = s.proxy
                AND t.misprint = s.misprint
                AND coalesce(t.serial_number,'') = coalesce(s.serial_number,'')
                AND coalesce(t.grading,'') = coalesce(s.grading,'')
                AND coalesce(t.folder_id, 0) = coalesce(s.folder_id, 0)",
            params![id, card_id, lang],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let change = match target {
        Some(target) => {
            fold_entry(&tx, target, id).map_err(|e| e.to_string())?;
            let quantity: i64 = tx
                .query_row(
                    "SELECT quantity FROM collection_entries WHERE id = ?1",
                    params![target],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            EntryChange {
                id: target,
                quantity,
                removed: false,
            }
        }
        None => {
            // A plain `UPDATE` and not [`PATCH_SQL`]'s `OR IGNORE`: the one constraint this
            // statement could trip is the grain index, and the read above has just said no row
            // holds that grain — so a failure here is a real error and should say so.
            tx.execute(
                "UPDATE collection_entries SET
                    card_id = ?2, set_code = ?3, collector_number = ?4, lang = ?5,
                    needs_review = NULL, updated_at = unixepoch()
                  WHERE id = ?1",
                params![id, card_id, set_code, collector_number, lang],
            )
            .map_err(|e| e.to_string())?;
            EntryChange {
                id,
                quantity: facts.quantity,
                removed: false,
            }
        }
    };

    // `["printing"]`, the payload table's own word and `set_wish_printing`'s — see the doc.
    crate::activity::record(
        &tx,
        crate::activity::COLLECTION,
        crate::activity::EDIT,
        facts.card_id.as_deref(),
        facts.card_name.as_deref(),
        &serde_json::json!({ "fields": ["printing"] }),
        0,
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(change)
}

/// Delete the row outright — the **unconditional** delete, where [`set_quantity`]'s zero and
/// [`fold_entry`] are the two conditional ones.
///
/// (It was the only delete in this module until schema v24, and it is worth knowing which of
/// the three a stale id reaches.) Deliberately asymmetric with [`set_quantity`] and
/// [`update_entry`], which answer [`GONE`] for an id that resolves to nothing: an adjustment to
/// a row that is not there could not do what it was asked, but a delete that finds nothing
/// already has what it wanted. The caller that sends a stale id here is a list still holding a
/// row something else removed, and telling it the row it wants gone is gone is not
/// information — it is an error dialog over a success.
///
/// **The reader's own delete, and the one that records it.** [`delete_entry`] is the same
/// statement without the feed row, for [`commit_import`]'s per-line zeroes — see there. The
/// delete and that row are one savepoint, [`add_entry`]'s rule (issue #550).
pub fn remove_entry(conn: &Connection, id: i64) -> Result<EntryChange, String> {
    crate::db::in_savepoint(conn, "collection_remove", || {
        // Before the delete, and `None` is not a refusal here: an id that resolves to nothing is
        // a success (see above), and there is no change to record because there was no change.
        let facts = entry_facts(conn, id)?;
        // The deck-custody fence (issue #1537) — the deck's copy is the deck's to let go of.
        refuse_in_a_deck(conn, id)?;
        let change = delete_entry(conn, id)?;
        if let Some(facts) = facts {
            crate::activity::record(
                conn,
                crate::activity::COLLECTION,
                crate::activity::REMOVE,
                facts.card_id.as_deref(),
                facts.card_name.as_deref(),
                &serde_json::json!({ "folder": facts.folder }),
                -facts.quantity,
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(change)
    })
}

/// [`remove_entry`] with no feed row — the statement, and none of the history.
///
/// **`pub(crate)` and two callers, both bulk**: [`commit_import`]'s `set` mode deletes a row per
/// line of the file that named zero copies, and [`remove_entries`] a row per id — and a bulk press
/// records **one** row carrying its count. Going through the public door there would put a line
/// in the feed per line of a file, or per card of a selection.
pub(crate) fn delete_entry(conn: &Connection, id: i64) -> Result<EntryChange, String> {
    conn.execute("DELETE FROM collection_entries WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(EntryChange {
        id,
        quantity: 0,
        removed: true,
    })
}

/// `ids` with every repeat after the first dropped, in the order they were sent — so a selection
/// that names one row twice is one removal or one move rather than a second pass over a row the
/// first already took away.
pub(crate) fn distinct_ids(ids: &[i64]) -> Vec<i64> {
    let mut seen = std::collections::HashSet::new();
    ids.iter().copied().filter(|id| seen.insert(*id)).collect()
}

/// What `Remove from collection` over several entries did (issue #555).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkRemoveOutcome {
    /// Entries deleted. An id that named nothing is skipped — [`remove_entry`]'s own rule.
    pub removed: i64,
    /// The copies those entries held.
    pub copies: i64,
    /// See [`ImportCommitOutcome::undo_id`]; `None` when no id named a row.
    pub undo_id: Option<u64>,
}

/// Delete several entries in **one transaction with one feed row** (issue #555) — where the page
/// used to call [`remove_entry`] once per selected row: N transactions, N feed lines, and a
/// refusal part-way left the press half applied.
///
/// **[`remove_entry`]'s rules, per id**: unconditional, and an id that resolves to nothing is
/// skipped as the success it is there. **Any error rolls the whole press back** — every delete
/// and the feed row are one transaction.
///
/// **The feed row keeps [`remove_entry`]'s shape for a press that removed one entry** — the card,
/// `{"folder": …}` and minus its copies — because a one-row selection is the same event as the
/// row menu's Remove and must read as one. Several entries are one line about no one card:
/// `{"entries": n}` and minus the copies between them, [`crate::activity`]'s bulk rule.
///
/// It answers an undo ticket captured over exactly the ids.
pub fn remove_entries(conn: &Connection, ids: &[i64]) -> Result<BulkRemoveOutcome, String> {
    let ids = distinct_ids(ids);
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let capture = Capture::begin(
        &tx,
        Table::Collection,
        "id IN (SELECT value FROM json_each(?1))",
        vec![json_list(&ids)],
    )?;
    let mut gone: Vec<EntryFacts> = Vec::new();
    for &id in &ids {
        // Read before the delete — it is what makes the facts unanswerable — and a `None` is the
        // skip, not a refusal.
        if let Some(facts) = entry_facts(&tx, id)? {
            // The deck-custody fence (issue #1537), and **the whole press refuses** rather than
            // skipping the row: the transaction is the rule above, and a press that removed nine
            // of ten and said nothing of the tenth would be a half-applied press by another name.
            refuse_in_a_deck(&tx, id)?;
            delete_entry(&tx, id)?;
            gone.push(facts);
        }
    }
    let copies: i64 = gone.iter().map(|f| f.quantity).sum();
    let removed = gone.len() as i64;
    let feed = match gone.as_slice() {
        // Nothing was there: no change, no line, no ticket — and nothing written to roll back.
        [] => {
            return Ok(BulkRemoveOutcome {
                removed: 0,
                copies: 0,
                undo_id: None,
            })
        }
        [one] => Feed {
            kind: crate::activity::REMOVE,
            card_id: one.card_id.clone(),
            card_name: one.card_name.clone(),
            payload: serde_json::json!({ "folder": one.folder }),
            delta: -one.quantity,
        },
        _ => Feed {
            kind: crate::activity::REMOVE,
            card_id: None,
            card_name: None,
            payload: serde_json::json!({ "entries": removed }),
            delta: -copies,
        },
    };
    feed.record(&tx, Table::Collection)?;
    let changes = capture.finish(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(BulkRemoveOutcome {
        removed,
        copies,
        undo_id: crate::bulk_undo::register(changes, feed),
    })
}

/// One item of a batch add that did not land, and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkRefusal {
    /// Its position in the list that was sent, so the page can name the card it was.
    pub index: usize,
    /// The sentence the single add (`collection_add`, `wishlist_add`) would have refused it with.
    pub reason: String,
}

/// What "Add N cards to → Collection / Wishlist" did in one press — [`add_entries`] and
/// `wishlist::add_wishes`.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkAddOutcome {
    /// Items that landed — each a fold onto a row or a new one, so two items of one grain count
    /// twice here and once in the feed row's `rows`.
    pub added: i64,
    /// The copies those items asked for, which is the copies the table gained.
    pub copies: i64,
    /// Every item that did not land, in the order sent. The rest landed regardless.
    pub refused: Vec<BulkRefusal>,
    /// See [`ImportCommitOutcome::undo_id`]; `None` when nothing landed.
    pub undo_id: Option<u64>,
}

/// What [`land_each`] answers: each landed item's answer beside its index, and the refusals.
pub(crate) type LandedItems<T> = (Vec<(usize, T)>, Vec<BulkRefusal>);

/// The loop under both batch adds: each item in **a savepoint of its own**, inside the caller's
/// transaction, so an item that is refused is taken back alone — whatever it had written — and
/// the batch goes on; an [`ItemError::Failed`] (or a savepoint that could not be opened or
/// released) ends it, answering that error for the caller's transaction to roll back.
///
/// Answers what landed, by index, beside what was refused.
pub(crate) fn land_each<I, T>(
    conn: &Connection,
    savepoint: &str,
    items: &[I],
    mut one: impl FnMut(&I) -> Result<T, ItemError>,
) -> Result<LandedItems<T>, String> {
    let mut landed = Vec::new();
    let mut refused = Vec::new();
    for (index, item) in items.iter().enumerate() {
        let mut refusal = None;
        let result = crate::db::in_savepoint(conn, savepoint, || match one(item) {
            Ok(value) => Ok(value),
            Err(ItemError::Refused(reason)) => {
                refusal = Some(reason.clone());
                Err(reason)
            }
            Err(ItemError::Failed(e)) => Err(e),
        });
        match (result, refusal) {
            (Ok(value), _) => landed.push((index, value)),
            (Err(_), Some(reason)) => refused.push(BulkRefusal { index, reason }),
            (Err(e), None) => return Err(e),
        }
    }
    Ok((landed, refused))
}

/// **N × [`add_entry`] in one transaction with one feed row and one undo ticket** — the press
/// that adds a picked set of hundreds of cards, or a multi-card drop on a folder, which used to be
/// one `collection_add` per card: N transactions, N feed lines, N rebuilds of the facet index's
/// `owned` dimension, and enough parallel writes to meet `db::BUSY`.
///
/// **Each item goes through [`add_entry`]'s own path** ([`add_entry_checked`] with
/// [`READER_FOLDERS`]): the same validation, the same folder fence, the same fold on the grain.
/// Unlike [`remove_entries`] and `set_entries_folder`, **a refusal is not the press's**: an add
/// of three hundred cards in which one printing has left `cards` should land the other two hundred
/// and ninety-nine and say which one did not ([`BulkAddOutcome::refused`], by index, in the single
/// command's sentence). A database that cannot be written fails the whole call ([`land_each`]).
///
/// **The feed row keeps [`add_entry`]'s shape when exactly one item landed** — the card,
/// `{"folder", "finish"}` and its copies — so a batch of one is the same event as the single add.
/// Several are one line about no one card, the wishlist's run shape
/// (`wishlist::record_wishes_added`): `{"cards": copies, "rows": distinct rows landed on,
/// "folder": <name when every landed item shares one, else null>}`, which `activityText.ts` words
/// as *Added 300 cards to your collection · in Binder* — an `add` and never an `import`, for that
/// function's reason. Nothing landed is no line and no ticket.
///
/// **The undo ticket is captured over every row of every card named**, the import's filter: those
/// are the only rows an item can fold into or create. No item can file into a deck's group
/// ([`READER_FOLDERS`] refuses it), so the import's one reason to decline a ticket cannot arise.
pub fn add_entries(conn: &Connection, items: &[EntryInput]) -> Result<BulkAddOutcome, String> {
    if items.is_empty() {
        return Ok(BulkAddOutcome::default());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut cards: Vec<&str> = items.iter().map(|i| i.card_id.as_str()).collect();
    cards.sort_unstable();
    cards.dedup();
    let capture = Capture::begin(
        &tx,
        Table::Collection,
        "card_id IN (SELECT value FROM json_each(?1))",
        vec![json_list(&cards)],
    )?;
    let (landed, refused) = land_each(&tx, "collection_add_item", items, |input| {
        add_entry_checked(&tx, input, READER_FOLDERS)
    })?;
    let copies: i64 = landed.iter().map(|(i, _)| items[*i].quantity).sum();
    let feed = match landed.as_slice() {
        // Nothing landed: every savepoint was taken back, so the transaction is dropped (and
        // rolled back) with nothing in it.
        [] => {
            return Ok(BulkAddOutcome {
                refused,
                ..BulkAddOutcome::default()
            })
        }
        [(index, _)] => {
            let input = &items[*index];
            Feed {
                kind: crate::activity::ADD,
                card_id: Some(input.card_id.clone()),
                card_name: card_name_of(&tx, &input.card_id)?,
                payload: serde_json::json!({
                    "folder": folder_name(&tx, input.folder_id)?,
                    "finish": input.finish,
                }),
                delta: input.quantity,
            }
        }
        many => {
            let rows: std::collections::HashSet<i64> = many.iter().map(|(_, c)| c.id).collect();
            let first = items[many[0].0].folder_id;
            let shared = many.iter().all(|(i, _)| items[*i].folder_id == first);
            Feed {
                kind: crate::activity::ADD,
                card_id: None,
                card_name: None,
                payload: serde_json::json!({
                    "cards": copies,
                    "rows": rows.len(),
                    "folder": if shared { folder_name(&tx, first)? } else { None },
                }),
                delta: copies,
            }
        }
    };
    feed.record(&tx, Table::Collection)?;
    let changes = capture.finish(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(BulkAddOutcome {
        added: landed.len() as i64,
        copies,
        refused,
        // After the commit, never before it — `bulk_undo::register`'s rule.
        undo_id: crate::bulk_undo::register(changes, feed),
    })
}

/// Fold `source` into `target` and delete it — the crate's answer to "one collection row
/// becomes another", with no opinion at all about *why* the two are one row.
///
/// Four callers ask that question four ways and share this answer:
/// [`update_entry`], where the reader edited a row onto a grain another row holds;
/// [`set_entry_printing`], where they repointed one onto a printing another row already holds
/// at that grain; `reconcile::fold_into_existing`, where an upstream id merge repointed one onto
/// another; and `collection_folders::merge_entry`, where a card was filed — by a drag, or by the
/// re-filing a folder delete does one row at a time — into a folder that already holds its
/// printing. It lived in the reconciler until schema v24 made the fourth and the first possible
/// in one release; the second arrived with issue #564.
///
/// **This is the only copy in the crate, and that is the point.** The reconciler and the folder
/// tree each carried their own spelling of these statements while v24 was being built. Two
/// implementations of one rule disagree the first time either changes, so both now call it and
/// neither keeps a statement of its own.
///
/// **`pub(crate)` and taking a `&Connection` rather than a `&Transaction`**, so either caller's
/// handle fits, and it commits nothing: whoever opened the transaction owns it.
///
/// # What moves
///
/// The quantities add, and the five columns the user typed themselves — what they paid, in what
/// currency, when, where from, and their note — are taken by the survivor **only where it has
/// none**. That is [`add_entry`]'s `ON CONFLICT` rule verbatim, and for the same reason: the
/// survivor's own answers are not up for revision, but a fold that dropped the other row's is a
/// receipt destroyed to resolve a collision the reader did not cause.
///
/// `tags` and `condition_original` are deliberately absent, exactly as they are from
/// `add_entry`'s `DO UPDATE`. Tags are a set the user curates per row, and merging two sets is
/// not something one statement should decide; `condition_original` is the provenance of *this*
/// row's condition — the string one import used — and it cannot describe a condition it was
/// never written beside. Both stay the survivor's, and the entry editor is where they change.
///
/// # And nothing else has to move
///
/// **Sum into the survivor, delete the source — two statements**, and the delete owes no
/// clean-up to anybody. Reading the source is not a third: it rides in the `UPDATE`'s own
/// `FROM (SELECT … WHERE id = ?2)` subquery. *"Read the source, sum into the survivor, delete the
/// source"* is the same code in three **steps**, which is a true sentence about a two-statement
/// function and the other number a reader will meet — say **two**, as
/// `collection_folders::merge_entry` and
/// [collection-folders.md](../../docs/reference/collection-folders.md) both do.
///
/// It stood at **five** while `deck_allocations.collection_entry_id` was an `ON DELETE CASCADE`
/// pointed at this table: three of those statements repointed a built deck's claims off the
/// folding row so the cascade could not strip them. Schema v25 took the table and those three
/// with it. No enforced foreign key points at a collection entry any more, and **where a deck's
/// copies are is now which folder they sit in** — a fact this fold cannot disturb, because the
/// survivor is on the grain the source was landing on and the folder is the eleventh term of it.
///
/// Every statement is inside the caller's transaction, so a pass that fails takes the whole
/// fold back with it.
///
/// **It records no [`crate::activity`] row**, and none of its four callers would want it to: a
/// fold is a *consequence* of the write that made two rows one, and each of those records the
/// press that caused it — [`update_entry`] and [`set_entry_printing`] an `edit`,
/// `collection_folders::merge_entry` the `move` or the folder delete above it, and
/// `reconcile::fold_into_existing` an upstream id merge nobody pressed at all.
pub fn fold_entry(tx: &Connection, target: i64, source: i64) -> rusqlite::Result<()> {
    tx.execute(
        "UPDATE collection_entries AS t SET
            quantity = t.quantity + s.quantity,
            tradelist_quantity = t.tradelist_quantity + s.tradelist_quantity,
            purchase_price = coalesce(t.purchase_price, s.purchase_price),
            purchase_currency = coalesce(t.purchase_currency, s.purchase_currency),
            acquired_at = coalesce(t.acquired_at, s.acquired_at),
            acquisition_source = coalesce(t.acquisition_source, s.acquisition_source),
            notes = coalesce(t.notes, s.notes),
            updated_at = unixepoch()
          FROM (SELECT * FROM collection_entries WHERE id = ?2) AS s
          WHERE t.id = ?1",
        params![target, source],
    )?;
    tx.execute(
        "DELETE FROM collection_entries WHERE id = ?1",
        params![source],
    )?;
    Ok(())
}

/// What one owned card is worth at the reader's marketplace, **by finish** — the entry's own
/// `e.finish`, handed to [`crate::sorting::held_price_expr`], whose named arm is
/// [`crate::sorting::price_expr`] at that finish. A `nonfoil` entry of a printing not sold in
/// nonfoil (a surge-foil-only printing, issue #983) is priced at the finish the printing *is*
/// sold in rather than drawn as unpriced; that function's doc says why.
///
/// Never `cards.price_usd`: that column is a display/sort fallback chain
/// (`usd → usd_foil → usd_etched`) and would price a plain copy of a card whose only
/// listed price is its foil at the foil's price. A finish with no price is `NULL` —
/// which is a different statement from `0.00`, and is counted as such, in every marketplace.
pub const ENTRY_FINISH: &str = "e.finish";

/// Rows per page. The collection is not 116 k rows, but it can be tens of thousands, and
/// the table is virtualised for the same reason the search results are.
const DEFAULT_LIMIT: u32 = 100;
const MAX_LIMIT: u32 = 500;

/// Whether the list is narrowed to copies that are still the reader's to do something with.
///
/// **The vocabulary is about folders and nothing else**, and since schema v25 that is the whole
/// of what "spoken for" means: a `deck` folder holds the copies its deck holds. There is no
/// second answer to disagree with — the claim ledger that used to give one was dropped with that
/// rung, which is why this filter is one `kind` lookup rather than a subtraction.
///
/// `All` is what every caller written before folders existed gets, and is what an absent field
/// means: a collection lists what its owner owns.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Allocation {
    /// Every row, wherever it is filed. Today's behaviour, and the default.
    All,
    /// Everything except the copies a deck holds — the root, every folder the reader made, and
    /// `Recently removed`, because all three are cards on the reader's desk. `removed` is on
    /// this side deliberately: a card that left the collection without leaving the database is
    /// not a card a deck is using, and the folder exists so the reader can put it back.
    Unallocated,
}

/// A collection list, as the UI asks for it.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CollectionQuery {
    /// The card filters, flattened onto the same JSON object — so `{"sets":["lea"],
    /// "finishes":["foil"]}` is one payload rather than a nested shape the UI has to build.
    #[serde(flatten)]
    pub cards: crate::filters::CardFilters,
    pub finishes: Option<Vec<String>>,
    pub conditions: Option<Vec<String>>,
    /// `Some(true)` narrows to the rows a Scryfall migration or a vanished printing flagged.
    pub needs_review: Option<bool>,
    /// `true` narrows to the entries that break a rule of the folder they are filed in — the
    /// red-outlined tiles, [`crate::folder_rules::conflicts`]' `ids` (issue #1057). The folder
    /// badge's press is what asks; the rules are judged at [`Self::marketplace`], so a price rule
    /// narrows by the price the wall shows. **Default `false`**: an unasked question keeps
    /// today's answer, `root_only`'s argument.
    pub rule_breaks: bool,
    /// Where the list is being read — **three states**, this field and [`Self::root_only`]
    /// together:
    ///
    /// - `Some(id)`: that folder's direct members. **It wins over `root_only`**, which is not
    ///   arbitration for its own sake — a query that names a folder has said where it is
    ///   standing, and a stale flag riding beside it must not silently answer the empty
    ///   intersection instead.
    /// - `None` with `root_only` false: **every folder there is**. The reading this field has
    ///   always had, and what an omitted payload sends.
    /// - `None` with `root_only` true: `e.folder_id IS NULL` — the root, and only the root.
    ///
    /// **The opposite convention to [`crate::wishlist::WishlistQuery::folder_id`]**, where
    /// `None` is the root and a second [`crate::wishlist::WishlistQuery::flatten`] flag says
    /// "do not filter". That shape is the better one and this is not it, for one reason: this
    /// field was added to a query that had always answered the whole collection, and every
    /// caller — the mirror's `Source::WholeCollection`, the export's paged sweep, the deck
    /// builder's collection panel, the table, the summary header — must keep getting exactly
    /// what it got. A `None` that meant the root would silently narrow all of them on the day it
    /// landed, and the failure would not look like a bug on a page: the plain-text mirror would
    /// write a whole-collection backup holding only the rows nobody had filed, and raise nothing.
    ///
    /// **So "the root, and only the root" is a third field rather than a flip of this one.** The
    /// collection page asked it for the root, the wishlist's question one table over, until the
    /// Shelves wall replaced its folder questions with [`Self::shelves`] (2026-09-26); nothing in
    /// the app sends it today, and the third state was how it got asked without touching
    /// anybody else's answer. An unasked question keeps today's answer, so a caller nobody
    /// updated cannot silently lose rows; flipping the meaning of a field every caller already
    /// sends would have made "nobody updated it" the *failure* mode instead of the safe one.
    ///
    /// Direct members only — a folder's page lists what is filed *in* it, never what is filed in
    /// the folders inside it, which is `collection_folders::folder_summary`'s rule and
    /// `folderTree.ts`'s job.
    pub folder_id: Option<i64>,
    /// `true` narrows an absent [`Self::folder_id`] to the root — `e.folder_id IS NULL`, the
    /// rows nobody has filed — where absent otherwise means every folder there is. Ignored
    /// entirely when `folder_id` names a folder; see that field for the three states.
    ///
    /// **Default `false`**, which `#[serde(default)]` on this struct gives an omitted `rootOnly`
    /// and `..Default::default()` gives every caller that never mentions it. That is the whole
    /// point of it being a separate field: the narrowing has to be *asked for*, so the mirror,
    /// the export sweep and the deck panel go on reading the whole collection without a line
    /// changing anywhere.
    ///
    /// It is [`crate::wishlist::WishlistQuery::flatten`] read from the other end — that flag
    /// widens the root to everything, this one narrows everything to the root — because the two
    /// surfaces mean opposite things by an absent folder. One question, opposite polarity.
    pub root_only: bool,
    /// **The shelves to answer, in the order to answer them** — folder ids, with `0` standing for
    /// the shelf of rows filed nowhere (`e.folder_id IS NULL`). The collection page's Shelves wall
    /// sends the shelves it draws expanded, depth-first, for the list; and every shelf at and below
    /// the level it stands on for [`shelf_counts`] and [`summarise`].
    ///
    /// **Present, it replaces the folder question outright**: [`Self::folder_id`],
    /// [`Self::root_only`] and [`Self::exclude_locked`] are not read. A list that names every
    /// folder it wants has said where it is standing — the named-folder rule those three fields
    /// already follow, applied to a list — so a stale folder id riding beside it cannot narrow it,
    /// and a locked folder it names is served whole. Rows come back in **list position first**,
    /// then the sort, then the `e.id` tiebreak [`crate::sorting::order_by`] appends.
    ///
    /// **The list is TypeScript's, and this crate never walks the tree to build one.**
    /// `folderTree.ts` orders siblings `sortOrder, name, id` and `collection_folders.rs` orders
    /// them `sort_order, id`; with the list arriving from one side, only one of them ever decides.
    /// An id no folder answers to matches nothing and refuses nothing — a folder deleted in
    /// another window is a shelf with no rows, not an error.
    ///
    /// **Absent is today's behaviour, byte for byte** — `root_only`'s argument again: the mirror,
    /// the export sweep, the importer and the deck builder's Collection Search never send it, and
    /// an unasked question keeps its old answer.
    #[serde(default)]
    pub shelves: Option<Vec<i64>>,
    /// `true` leaves out the copies filed in a **locked** folder — a drawer the reader has set
    /// aside — and in every folder inside one, because a lock inherits down the tree. Ignored
    /// entirely when [`Self::folder_id`] names a folder, which is [`Self::root_only`]'s own rule
    /// applied to a second field: standing in a locked folder, or in a subfolder of one, *names*
    /// it, and a named folder is served whole.
    ///
    /// **Default `false`, and the default is the whole of its safety.** This is
    /// [`Self::root_only`]'s argument verbatim, one field along: an unasked question keeps
    /// today's answer, so a caller nobody updated cannot silently lose rows. And the callers
    /// that must go on reading everything are not hypothetical — **the plain-text mirror and
    /// the export sweep both page through [`list_entries`]**, and `mirror/read.rs` already says
    /// in words that a whole-collection backup is "the one read that must never ask" the
    /// narrowing question. An unconditional term in [`scope`] would make every backup and every
    /// CSV export silently omit the reader's locked cards while raising nothing: no error, no
    /// empty page, just a file on disk missing exactly the cards its reader was most careful
    /// about. That is the worst failure available in this feature, and the default is what
    /// forecloses it.
    ///
    /// **Who asks: the deck builder's Collection Search tab, and nothing else** — the surface
    /// whose question is "what can I build with today", which is the one thing a set-aside
    /// drawer is not part of. Who does not: the mirror and the export sweep, and
    /// `a_query_that_never_asks_still_sees_a_locked_folders_copies` is the fence around that
    /// silence.
    ///
    /// **The collection page was on that first list until 2026-09-09 and is on the second now**
    /// ([#436](https://github.com/Msgaihede/mtg-grimoire/issues/436)). Its list and its header
    /// both asked, so a locked drawer's copies left the flattened wall and left the reader's
    /// card count, unique count and total value with them — and a card set aside is still a
    /// card they own. The lock is about what the app *offers a deck*; it was never about what
    /// the reader *has*, and the page had been reading it as both. Nothing in this module
    /// changed: the field, its default and the term in [`scope`] are what they were, and one
    /// caller stopped sending it. The page marks those copies with a lock instead
    /// (`CollectionTable`'s Folder cell, and the wall's caption), which is a statement rather
    /// than a filter and therefore not this struct's business.
    pub exclude_locked: bool,
    /// Whether to leave out the copies a deck holds. Absent is [`Allocation::All`], which is
    /// what every caller written before folders existed asked for without saying so.
    pub allocation: Option<Allocation>,
    /// The band one **copy** has to cost, at the marketplace this query names — the deck
    /// builder's Collection Search tab is the one sender (2026-08-25), and it draws the same
    /// control the card search has drawn since the tray landed.
    ///
    /// **The entry's own per-finish price and never the printing's fallback chain**: the
    /// expression is [`crate::sorting::price_expr`] over [`ENTRY_FINISH`], which is the figure
    /// this list already reports as `unit_price` and the one the `price` sort orders by. A row
    /// inside the band is therefore a row the wall prices inside it — where
    /// [`crate::sorting::printing_price_expr`], which the *search* filters by, would price a
    /// plain copy at its foil's price whenever that is the only listing.
    ///
    /// A copy that marketplace has no price for is `NULL`, so it fails both bounds and drops out
    /// of a banded list. That is the same statement the price sort makes with `NULLS LAST` and
    /// the summary makes with its `unpriced` count: no price is not a price of zero.
    pub price_min: Option<f64>,
    pub price_max: Option<f64>,
    /// The price below which a copy is reported rather than left in — [`summarise`] and
    /// [`shelf_counts`] answer [`BelowMinimum`] for it, and nothing else reads this field.
    ///
    /// **Not [`Self::price_min`], though they sound alike.** That one narrows: a copy outside the
    /// band leaves the list, the count and the value. This one narrows nothing, because the page
    /// wants the full price and what the minimum takes off it from one answer, and it is the page
    /// that subtracts. Rust supplies the fact and TypeScript draws the conclusion.
    ///
    /// Absent, zero or negative asks nothing ([`asked_minimum`]): the setting's own default is `0`,
    /// and it must leave every answer as it was.
    pub minimum_value: Option<f64>,
    /// How to order the list: columns in priority order, the first deciding and the rest
    /// breaking its ties. Empty or absent is name order. Keys outside [`COLLECTION_SORTS`]
    /// are dropped, never interpolated.
    pub sort: Option<Vec<crate::sorting::SortTerm>>,
    /// Where to quote prices from — the source of every figure on the page and the order the
    /// `value` and `price` sorts read. Absent, or anything this build does not recognise,
    /// means `tcgplayer`, which is what every caller had before there was a marketplace to
    /// pick. See [`crate::sorting::Marketplace`].
    pub marketplace: crate::sorting::Marketplace,
    pub limit: u32,
    pub offset: u32,
}

/// One row of the collection table: the entry, plus whatever `cards` still knows about the
/// printing it names. Every `cards`-derived field is `Option` — a row whose printing has
/// left the database is still a card the user owns.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionRow {
    pub id: i64,
    pub card_id: String,
    pub name: Option<String>,
    /// The oracle card this printing is of — read straight off `cards.oracle_id`, never
    /// denormalised onto the entry.
    ///
    /// **`None` means exactly one thing: this entry is orphaned.** `cards.oracle_id` is
    /// NULLABLE by the JSON's own contract, but no live row is ever null (0 of 116,590,
    /// reversible printings included — see [`crate::card_row`]), so a healthy entry's card
    /// row always answers one. This is the fact the card menu's "View all printings" reads
    /// to tell "this printing has left the card database" from "the reader's copy is fine" —
    /// before this field existed every row read `None` and the menu could not draw that
    /// distinction at all.
    pub oracle_id: Option<String>,
    /// From the *entry*, not the card: this is what the user recorded owning.
    pub set_code: String,
    pub set_name: Option<String>,
    pub collector_number: String,
    pub lang: String,
    pub rarity: Option<String>,
    pub mana_cost: Option<String>,
    pub type_line: Option<String>,
    pub layout: Option<String>,
    pub finish: String,
    /// What state the copy is in — `e.condition`, straight off the entry, and always one of
    /// [`CONDITIONS`].
    ///
    /// **Not `Option`, because the column is `TEXT NOT NULL DEFAULT 'NONE'`** (`schema.rs`, from
    /// the v35 rung) and no write in the crate can leave it unset: [`valid_condition`] turns an
    /// absent one into [`DEFAULT_CONDITION`] before either insert, and no patch can clear it. It
    /// was `Option` for three releases as a fence around the wire, which cost every reader of the
    /// row a branch that could not be reached and a `null` the export layer had to decide about.
    ///
    /// **A reader who never stated a grade reads [`CONDITION_NOT_SET`] here**, and that is the
    /// change of 2026-09-07 rather than a restatement. This paragraph used to point at
    /// `condition_original` being `None` as the record of an unstated grade — which was always a
    /// different question and is now not an answer at all. That column records what a *file*
    /// said, so it is `None` for every copy added by hand, graded or not, and it was `None` on
    /// exactly the `NM` rows the app had graded on the reader's behalf. The grade itself carries
    /// the fact now, and a surface that draws this field has a third case to draw: the finish
    /// alone, never `NONE` and never an em dash beside it.
    pub condition: String,
    pub quantity: i64,
    pub tradelist_quantity: i64,
    /// Per copy, per finish, at the marketplace the query named. `None` when that marketplace
    /// has no price for that finish — a fact about the marketplace, never filled in from
    /// another one.
    pub unit_price: Option<f64>,
    pub purchase_price: Option<f64>,
    pub purchase_currency: Option<String>,
    pub acquired_at: Option<String>,
    pub acquisition_source: Option<String>,
    pub serial_number: Option<String>,
    pub altered: bool,
    pub signed: bool,
    pub proxy: bool,
    pub misprint: bool,
    pub grading: Option<String>,
    pub tags: String,
    pub notes: Option<String>,
    /// A sentence when this row needs the user's attention, `None` otherwise.
    pub needs_review: Option<String>,
    pub updated_at: i64,
    /// JSON, verbatim: Scryfall's `promo_types` for the printing this entry names — the column
    /// the **kind** of foil lives in, and `None` for an orphan whose card has left `cards`.
    ///
    /// From the *card*, unlike [`Self::finish`] two fields up, and the two are read together:
    /// the entry says which copy the reader owns and this says what that copy is called, so a
    /// `foil` entry on a Surge Foil printing is a Surge Foil and a `nonfoil` one on the same
    /// printing is not. `packages/ui/lib/treatment.ts` owns the naming.
    pub promo_types: Option<String>,
    /// JSON, verbatim: this printing's `legalities` object, the same blob
    /// [`crate::deck::DeckCard::legalities`] carries and for the same reason — a fact, read by
    /// TypeScript, never a verdict decided here.
    ///
    /// **It rides here for the Arena export filter and nothing else on this screen.** The
    /// collection view draws none of it; `packages/ui/features/transfer/export/arena.ts` is the one
    /// reader, and the export's paged sweep goes through this command like any other list. Its
    /// cost is on the record because it is the largest string on the row by some way — 483
    /// bytes on average and 528 at most, over the 116,712-printing corpus of 2026-08-22, where
    /// `promo_types` beside it averages 23. The blob rather than `cards.legal_mask`, which
    /// would have cost 8: bit positions are stored data this half of the app owns
    /// ([`crate::legalities`]), and a copy of them in TypeScript would be a second place for
    /// the frozen order to drift. Key *names* are Scryfall's public vocabulary and cannot.
    pub legalities: Option<String>,
    /// Which folder this row is filed in, `None` for the root — the eleventh term of
    /// [`COLLECTION_GRAIN`] since schema v24, and the reason two rows for one printing at one
    /// finish and condition can both be real.
    ///
    /// The table needs it to draw the row's filing menu with its own folder already ticked, and
    /// a drag needs it to tell a move from a drop that changes nothing.
    pub folder_id: Option<i64>,
    /// That folder's name, or `None` at the root — a correlated lookup rather than a second
    /// join, for the reason [`from_sql`] gives about widening the one `FROM`.
    ///
    /// **On the row rather than resolved on the page from `collection_folder_list`**, because a
    /// row and its folder have to be *one* answer: the list is paged and the census is a
    /// separate command, so a folder created, renamed or deleted between the two would print a
    /// row under a name the cabinet no longer has. `None` means the root and never "a folder
    /// whose name I could not find" — `collection_entries.folder_id` is a real foreign key, so
    /// the id and the name arrive together or not at all.
    pub folder_name: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionPage {
    pub items: Vec<CollectionRow>,
    /// Rows matching the filters, counted in full — a collection is thousands of rows, not
    /// the 116 k the search has to cap.
    pub total: i64,
}

/// The aggregate header (spec §7): total cards, unique cards, estimated value.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionSummary {
    /// Copies, not rows. A row holding none contributes 0 here — which is the whole reason
    /// this sums `quantity` rather than counting rows. Rare since schema v24, because
    /// [`set_quantity`] deletes at zero and only [`update_entry`] still writes one, but the
    /// sum is the right arithmetic whether or not such a row exists this week.
    pub total_cards: i64,
    /// Distinct printings **recorded**, not distinct printings currently held: a row holding
    /// no copies still names a card the user has an entry for, and it is still on the screen
    /// this number captions. Counting only what has copies today would make the header
    /// disagree with the list under it.
    pub unique_cards: i64,
    pub entries: i64,
    pub tradelist_cards: i64,
    /// What the listed rows are worth at the marketplace the query named.
    pub value: f64,
    /// Copies that marketplace has no price for. Shown beside the value, because a total that
    /// silently omits 400 cards is a number that lies by rounding down — and the figure moves
    /// with the marketplace, which is the point of showing it.
    pub unpriced: i64,
    pub needs_review: i64,
    /// What [`CollectionQuery::minimum_value`] asked about, over the same rows as
    /// [`Self::value`]. **Absent from the wire when nothing was asked**, so a caller that does not
    /// ask gets the answer it always got.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub below_minimum: Option<BelowMinimum>,
}

/// The copies priced below a reader's minimum card value, and what they add up to — the fact the
/// page takes off the full price before it applies the sell percentage
/// ([`crate::collection_value`]). Asked, and nothing below, is a zero and not an absence.
///
/// **Per copy, at the copy's own price**: the same expression `value` sums, so a foil and a
/// nonfoil of one printing are judged apart, and a stack of cheap cards stays cheap however many
/// copies it holds. Never a `quantity × price` subtotal.
///
/// **Strictly below.** A copy priced exactly at the minimum has reached it. **A copy with no price
/// is not below**: it is [`CollectionSummary::unpriced`], already reported, and already worth
/// nothing in the value this is subtracted from. Counting it here too would say something about a
/// price nobody quoted.
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BelowMinimum {
    /// Copies, not entries — [`CollectionSummary::total_cards`]' unit.
    pub cards: i64,
    /// `sum(quantity × unit price)` over those copies, at the query's marketplace.
    pub value: f64,
}

/// A minimum that asks anything: a positive one. **`0` is the setting's default and asks nothing**,
/// since no price is below it, so a reader who never set one sends what every caller sends and
/// gets back exactly what they always did. `None` here is the one decision about the wire, and it
/// is made in Rust before a statement is built.
pub(crate) fn asked_minimum(minimum: Option<f64>) -> Option<f64> {
    minimum.filter(|m| *m > 0.0)
}

/// The two columns behind a [`BelowMinimum`], with a leading comma to go on the end of a `SELECT`
/// list, and nothing at all when `minimum` asks nothing — so a statement nobody asked this of is
/// byte for byte the one it was, at the cost it was.
///
/// **The minimum binds as `?1`.** These columns stand in the `SELECT` list, ahead of every bare `?`
/// in the `WHERE`, and SQLite numbers a bare `?` one past the highest it has met — so the caller
/// binds the minimum first and [`scope`]'s parameters follow it unchanged. `NULL < ?1` is NULL, and
/// that is the whole of the rule that an unpriced copy is not below.
pub(crate) fn below_columns(minimum: Option<f64>, copies: &str, price: &str) -> String {
    match minimum {
        Some(_) => format!(
            ", coalesce(sum(CASE WHEN {price} < ?1 THEN {copies} ELSE 0 END), 0),
               coalesce(sum(CASE WHEN {price} < ?1 THEN {copies} * {price} ELSE 0.0 END), 0.0)"
        ),
        None => String::new(),
    }
}

/// The [`BelowMinimum`] read from the two columns [`below_columns`] added at `first`, or `None`
/// when `minimum` asked nothing and they are not there.
pub(crate) fn below_at(
    r: &rusqlite::Row<'_>,
    first: usize,
    minimum: Option<f64>,
) -> rusqlite::Result<Option<BelowMinimum>> {
    minimum
        .map(|_| {
            Ok(BelowMinimum {
                cards: r.get(first)?,
                value: r.get(first + 1)?,
            })
        })
        .transpose()
}

/// The rows every statement here reads, and the only join any of them makes.
///
/// LEFT JOIN, always: an entry whose printing is gone is the case the denormalised columns
/// exist for, and an inner join would delete exactly those rows from the view that most
/// needs them. Nothing widens this — see [`scope`] for why even the text filter reaches
/// `cards_fts` through a subquery rather than a second join.
///
/// One function rather than a literal in three statements, because the page, the count and the
/// summary must all read the same rows: a `FROM` spelled out three times is three places for
/// the next change to reach two of.
fn from_sql() -> String {
    "collection_entries e LEFT JOIN cards c ON c.id = e.card_id".to_owned()
}

/// The bound value behind every shelf **membership** term — the list as a JSON array,
/// `[3,0,12]`. (The position binds [`shelf_order`] instead.)
///
/// **One bound string rather than a `?` per id**, so a statement's text is the same whatever the
/// list's length, and nothing a caller sent is ever interpolated. Built by hand because every
/// element is an `i64`, which has exactly one spelling and nothing to escape.
pub(crate) fn shelf_list(ids: &[i64]) -> String {
    let joined = ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
    format!("[{joined}]")
}

/// The bound value behind a shelf's **position** — the list in order between commas,
/// `,3,0,12,`. [`shelf_position`] reads an offset into it. Built by hand for [`shelf_list`]'s
/// reason. **The comma on both sides of every id is what keeps one id from being found inside
/// another**: without the trailing comma, shelf `1`'s `,1` is found at the front of `,12,`, and
/// without the leading one, shelf `2`'s `2,` is found at its back — either way a shelf would take
/// another shelf's place, with every total still right.
pub(crate) fn shelf_order(ids: &[i64]) -> String {
    let joined = ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
    format!(",{joined},")
}

/// `column`'s shelf is one the list names — `coalesce(…, 0)`, so a NULL is the unfiled shelf.
/// Binds [`shelf_list`] once.
///
/// **The form a list naming `0` takes**, and [`shelf_term`] is what picks it. It scans: no index
/// can answer `coalesce(folder_id, 0)`. That is the measured choice for the lists that need it —
/// every index plan timed for a list naming Not sorted (an `OR folder_id IS NULL` over
/// `idx_collection_folder`, an expression index) lost to this scan at the root, on a
/// 100,000-entry copy in both debug and release builds (`collection-folders.md`, *What the
/// `shelves` query costs*). An id nothing answers to is simply a value no row has: no error, no
/// row.
pub(crate) fn shelf_member(column: &str) -> String {
    format!("coalesce({column}, 0) IN (SELECT j.value FROM json_each(?) AS j)")
}

/// The membership term a list takes — the list's scope (shared with `wishlist::wishlist_scope`,
/// which passes `w.folder_id`) and both peek statements. Binds [`shelf_list`] once, either way.
///
/// **A list that leaves out Not sorted asks `column IN (…)`, which the folder index can
/// search** (`idx_collection_folder`, `idx_wishlist_folder`). Written as [`shelf_member`] it
/// scanned the whole table: on a 100,000-entry copy, one 120-row folder four levels down took
/// 25× (debug build) and 33× (release build) what `folderId` takes for the same rows, and this
/// form takes 1.09× (debug) and 1.04× (release) — `collection-folders.md`, *What the `shelves`
/// query costs*. **A list naming `0` keeps [`shelf_member`]**, because only the `coalesce` finds
/// a NULL and every index plan for that list measured slower than its scan. Two statement
/// shapes, decided here in Rust from the list itself — the SQL spelling of the same split
/// (`… OR folder_id IS NULL AND 0 IN (…)`) kept a 3.5–7 ms floor, walking every unfiled row to
/// evaluate a constant.
pub(crate) fn shelf_term(column: &str, shelves: &[i64]) -> String {
    if shelves.contains(&0) {
        shelf_member(column)
    } else {
        format!("{column} IN (SELECT j.value FROM json_each(?) AS j)")
    }
}

/// Where `column`'s shelf stands in the list — an offset into [`shelf_order`]'s string, which
/// sorts exactly as the list does. Binds [`shelf_order`] once.
///
/// **`instr` answers the first occurrence**, so a list naming one shelf twice answers its
/// **first** place. It replaced a correlated `json_each` lookup per row, which was most of the
/// like-for-like cost at the root: on a 100,000-entry copy, `instr` alone took the root wall's
/// statements from 1263 to 902 ms in a release build and from 1643 to 1021 ms in a debug one
/// (`collection-folders.md`, *What the `shelves` query costs*). It is an `ORDER BY` term and
/// defeats any index the sort could have used; nothing here could use one anyway, since no index
/// orders by a list only the caller knows.
pub(crate) fn shelf_position(column: &str) -> String {
    format!("instr(?, ',' || coalesce({column}, 0) || ',')")
}

/// The `WHERE` shared by the page, the count and the summary — because a summary taken
/// over different rows than the list is a header that describes a different screen.
/// The entries [`CollectionQuery::rule_breaks`] narrows to, as the JSON array [`scope`] binds —
/// `None` when the query does not ask. Read here, before the statements are built, because the
/// answer is [`crate::folder_rules::conflicts`]' walk of the folder tree rather than one SQL term.
fn rule_break_ids(conn: &Connection, q: &CollectionQuery) -> Result<Option<String>, String> {
    if !q.rule_breaks {
        return Ok(None);
    }
    let found = crate::folder_rules::conflicts(
        conn,
        crate::folder_rules::Scope::Collection,
        q.marketplace,
    )?;
    Ok(Some(
        serde_json::to_string(&found.ids).map_err(|e| e.to_string())?,
    ))
}

fn scope(q: &CollectionQuery, rule_breaks: Option<&str>) -> crate::filters::Predicates {
    let mut p = crate::filters::Predicates::default();

    // The free text **and** every `t:`/`o:` term the box was parsed into, in the one MATCH
    // string [`crate::filters::fts_match`] builds — so a typed `t:goblin` narrows a binder
    // exactly as it narrows the search wall, through the same index and with no second
    // spelling of the rule.
    let (matched, negatives) = crate::filters::fts_match(
        crate::filters::nonblank(&q.cards.text),
        q.cards.predicates.as_deref().unwrap_or(&[]),
    );
    if let Some(query) = matched {
        // Searching by text is a statement about a card's name or rules, so it can only
        // match rows that still have a card — this narrows the list to those, on
        // purpose.
        //
        // A subquery over `c.rowid`, **not** the `JOIN cards_fts ON cards_fts.rowid =
        // c.rowid` the search uses, and the difference is not style. Joined, SQLite
        // offers `cards_fts.rowid = c.rowid` to FTS5's own `xBestIndex`, which drops a
        // rowid constraint whose value is NULL rather than failing it — so on this
        // query's LEFT JOIN *every orphaned row* would survive any text at all that
        // matched something, and a search for "counterspell" would list a Lightning
        // Bolt whose printing had vanished. `NULL IN (…)` is NULL, which is the answer
        // this needs. (`a_text_filter_matches_through_the_search_index_and_never_lists
        // _an_orphan` is the evidence; the search's own join is safe because it has no
        // LEFT JOIN and so no NULL rowid to offer.)
        p.push(
            "c.rowid IN (SELECT rowid FROM cards_fts WHERE cards_fts MATCH ?)".to_owned(),
            Box::new(query),
        );
    }
    // A negated text term is its own subquery, because FTS5's `NOT` is binary — see
    // [`crate::filters::fts_match`]. **An orphan fails this too**: its `c.rowid` is NULL
    // over the LEFT JOIN and `NULL NOT IN (…)` is NULL, which is the same rule
    // `push_card_filters` states for every other card-row claim, arrived at by the same
    // three-valued logic rather than by a branch.
    for negative in negatives {
        p.push(
            "c.rowid NOT IN (SELECT rowid FROM cards_fts WHERE cards_fts MATCH ?)".to_owned(),
            Box::new(negative),
        );
    }
    // `paper_only` is forced off: the user owns what the user owns, and `c.is_paper = 1`
    // over a LEFT JOIN would also throw away every orphan (`NULL = 1` is not true).
    let cards = crate::filters::CardFilters {
        text: None,
        paper_only: Some(false),
        ..q.cards.clone()
    };
    // `Some("e")`: the entry carries its own `set_code`, so a set filter reads through to it
    // for the rows `cards` no longer knows about — the ones this list still shows under that
    // very code. Every other card filter stays card-only; `push_card_filters` says why.
    crate::filters::push_card_filters(&mut p, &cards, "c", Some("e"));

    push_in_list(&mut p, "e.finish", q.finishes.as_deref(), &FINISHES);
    push_in_list(&mut p, "e.condition", q.conditions.as_deref(), &CONDITIONS);
    match q.needs_review {
        Some(true) => p.wheres.push("e.needs_review IS NOT NULL".to_owned()),
        Some(false) => p.wheres.push("e.needs_review IS NULL".to_owned()),
        None => {}
    }
    // One bound JSON array rather than a `?` per id: a cabinet out of order can be thousands of
    // entries, past what a statement may bind.
    if let Some(ids) = rule_breaks {
        p.push(
            "e.id IN (SELECT value FROM json_each(?))".to_owned(),
            Box::new(ids.to_owned()),
        );
    }
    // Where the reader is standing, in the three states [`CollectionQuery::folder_id`] and
    // [`CollectionQuery::root_only`] spell between them. The named folder wins, an unasked
    // question pushes no term at all — which is this surface's default and every pre-folder
    // caller's answer — and the root is the one state that had to be added rather than flipped
    // into.
    //
    // `IS NULL` as a bare where-clause with nothing bound, rather than
    // `crate::wishlist::scope`'s `folder_id IS ?`: there is no value to bind here, because the
    // root is not a folder id this query carries. (The wishlist binds because its one term
    // serves both the root and a named folder.)
    //
    // **A shelves list replaces all three states above**: it names every folder it wants, so it
    // is where the reader is standing and `folder_id` / `root_only` are not read — see
    // [`CollectionQuery::shelves`].
    match (&q.shelves, q.folder_id, q.root_only) {
        (Some(shelves), _, _) => {
            p.push(
                shelf_term("e.folder_id", shelves),
                Box::new(shelf_list(shelves)),
            );
        }
        (None, Some(folder), _) => p.push("e.folder_id = ?".to_owned(), Box::new(folder)),
        (None, None, true) => p.wheres.push("e.folder_id IS NULL".to_owned()),
        (None, None, false) => {}
    }
    // A correlated lookup rather than a join, for [`from_sql`]'s reason: the page, the count
    // and the summary all read that one `FROM`, and widening it for a filter two of them do not
    // use is how a total comes to describe different rows than the list above it. `IS NULL`
    // first because the root is where most copies are and is not a folder to look up — a
    // `<> 'deck'` over a NULL id is NULL, which is not true, so the root would drop out of the
    // very list that is mostly root.
    if q.allocation == Some(Allocation::Unallocated) {
        p.wheres.push(
            "(e.folder_id IS NULL
              OR (SELECT f.kind FROM collection_folders f WHERE f.id = e.folder_id) <> 'deck')"
                .to_owned(),
        );
    }
    // The copies the reader has set aside. Three things about this term are each load-bearing.
    //
    // **`q.folder_id.is_none()` is what makes "except inside the folder" true.** Standing in a
    // locked folder — or in a subfolder of one — *names* it, and a named folder is served whole.
    // That is [`CollectionQuery::root_only`]'s own rule ("ignored entirely when `folder_id`
    // names a folder") applied to a second field, so the three-state convention above gains no
    // fourth state and the reader can always reach what they filed.
    //
    // **`e.folder_id IS NULL` comes first**, for the arm above's reason: the root is where most
    // copies are and is not a folder to look up, and a `NOT IN` over a NULL is NULL rather than
    // true — so the root would drop out of the very list that is mostly root.
    //
    // **A correlated lookup and never a join**, for [`from_sql`]'s reason: the page, the count
    // and the summary all read that one `FROM`, and widening it for a filter two of them do not
    // use is how a header comes to describe different rows than the list below it. The statement
    // inside is [`crate::collection_folders::LOCKED_FOLDER_IDS`], spelled once there because
    // `deck_theory` reads it too — a second copy here would be a second place for the
    // inheritance rule to drift — and it binds nothing.
    //
    // `q.shelves.is_none()` for `folder_id`'s reason: a shelves list names its folders, and a
    // named folder is served whole — and a field the list makes the query ignore must not be
    // what decides this term.
    if q.exclude_locked && q.folder_id.is_none() && q.shelves.is_none() {
        p.wheres.push(format!(
            "(e.folder_id IS NULL
              OR e.folder_id NOT IN ({locked}))",
            locked = crate::collection_folders::LOCKED_FOLDER_IDS
        ));
    }
    // **Built here rather than in `filters.rs` because the expression is the marketplace's**, and
    // [`crate::sorting::price_expr`] is the one place that mapping is written — the same
    // expression this list reports as `unit_price` and the `price` sort reads, so a copy inside
    // the band is a copy the wall prices inside it. `search::scope` says the same thing about
    // `printing_price_expr`; the two differ only in which price a row *has*, and that difference
    // is [`ENTRY_FINISH`]'s whole reason.
    //
    // Interpolated as SQL and bound as a parameter: `price_expr` returns a *fragment* built from
    // a closed enum and a constant column name with no user text anywhere in it, and the numbers
    // are bound.
    //
    // Two half-open bounds rather than a `BETWEEN`, so a reader who has moved only one end sends
    // only one predicate — and so an inverted pair (`min` above `max`) narrows to nothing rather
    // than being silently reordered into a range nobody asked for.
    //
    // In `scope` rather than in `list_entries`, which is what keeps the header honest: the page,
    // the full count beside it and `summary`'s value all read this one predicate list, so a band
    // cannot leave a total describing rows the list does not draw.
    if q.price_min.is_some() || q.price_max.is_some() {
        let price = crate::sorting::held_price_expr(q.marketplace, ENTRY_FINISH);
        if let Some(min) = q.price_min {
            p.push(format!("{price} >= ?"), Box::new(min));
        }
        if let Some(max) = q.price_max {
            p.push(format!("{price} <= ?"), Box::new(max));
        }
    }
    p
}

/// `column IN (…)` for a filter over a known enum.
///
/// Values outside the enum are dropped rather than bound: they can only come from a stale
/// or hand-made payload, they can never match, and binding them would turn a typo into an
/// empty list with no explanation.
fn push_in_list(
    p: &mut crate::filters::Predicates,
    column: &str,
    picked: Option<&[String]>,
    allowed: &[&str],
) {
    let Some(picked) = picked else { return };
    let values: Vec<String> = picked
        .iter()
        .filter(|v| allowed.contains(&v.as_str()))
        .cloned()
        .collect();
    if values.is_empty() {
        return;
    }
    let holes = vec!["?"; values.len()].join(",");
    p.wheres.push(format!("{column} IN ({holes})"));
    for v in values {
        p.params.push(Box::new(v));
    }
}

/// The columns the collection table's headers can sort on, plus the two the filter bar's
/// select offers that have no column to press.
///
/// Matched against literals and never interpolated; [`crate::sorting::order_by`] appends
/// the `e.id` tiebreak, so ties — the common case here, one card name covering a dozen
/// rows — page deterministically.
///
/// `set` is the binder order: natural collector number, which is a `CAST` because ~9% of
/// them are not numeric (`741z`, `1★`, `A-123`) and a plain string sort puts `100` before
/// `2`. `name` coalesces to the card id so orphans sort under something rather than at the
/// top under an empty string.
///
/// **`value` and `price` are two different questions about the same column, and both are
/// real.** `value` is what the row is worth — unit price × copies, which is the figure the
/// Value cell prints, and therefore what its header sorts by, because a column that
/// reorders by something other than the number written in it is a column that lies.
/// `price` is what one copy costs, which is the order a reader means by "what is my most
/// expensive card"; it has no header and stays reachable from the select.
///
/// `finish` ranks the condition rather than spelling it: `DMG` before `LP` is alphabetical
/// order, not grade order. **`NONE` is spelled out at 5 even though the `ELSE 5` beside it would
/// catch it anyway** — it is a stored value now rather than one that cannot happen, and an `ELSE`
/// that happens to be right is not a rule; the next grade appended to [`CONDITIONS`] would land on
/// it silently. It ranks **last**, because a pile nobody has graded belongs at the end of a scale
/// it is not on. The dropdowns put it **first**, where it is the default rather than a grade, and
/// the two orders disagreeing on purpose is why both are written down.
///
/// `value` and `price` are not here — they are the two keys whose SQL depends on the reader's
/// marketplace, so they live in [`COLLECTION_PRICE_SORTS`] and are appended by
/// [`crate::sorting::sorts_for`].
const COLLECTION_SORTS: &[crate::sorting::SortColumn] = &[
    crate::sorting::SortColumn {
        key: "name",
        asc: "coalesce(c.name, e.card_id) ASC",
        desc: "coalesce(c.name, e.card_id) DESC",
    },
    crate::sorting::SortColumn {
        key: "set",
        asc: "e.set_code ASC, CAST(e.collector_number AS INTEGER) ASC, e.collector_number ASC",
        desc: "e.set_code DESC, CAST(e.collector_number AS INTEGER) DESC, e.collector_number DESC",
    },
    crate::sorting::SortColumn {
        key: "finish",
        asc: "e.finish ASC, CASE e.condition WHEN 'NM' THEN 0 WHEN 'LP' THEN 1 \
              WHEN 'MP' THEN 2 WHEN 'HP' THEN 3 WHEN 'DMG' THEN 4 WHEN 'NONE' THEN 5 \
              ELSE 5 END ASC",
        desc: "e.finish DESC, CASE e.condition WHEN 'NM' THEN 0 WHEN 'LP' THEN 1 \
               WHEN 'MP' THEN 2 WHEN 'HP' THEN 3 WHEN 'DMG' THEN 4 WHEN 'NONE' THEN 5 \
               ELSE 5 END DESC",
    },
    crate::sorting::SortColumn {
        key: "quantity",
        asc: "e.quantity ASC",
        desc: "e.quantity DESC",
    },
    // The id carries the rest of the answer, and it is not the builder's tiebreak doing it:
    // `created_at` is whole seconds, so a handful of entries added in one go all share one,
    // and the appended `e.id ASC` would read them out oldest-first under a heading that
    // says "Recently added". The duplicate id term the builder then appends is unreachable
    // and harmless — the same shape `search`'s `ORDER_NAME` has.
    crate::sorting::SortColumn {
        key: "added",
        asc: "e.created_at ASC, e.id ASC",
        desc: "e.created_at DESC, e.id DESC",
    },
];

/// `value` and `price` — the two keys that turn on the reader's marketplace.
///
/// Both order by the **output alias** of the per-finish price expression the page already
/// selects, and never by any column of either table, so the order and the cell cannot come
/// from two marketplaces. That alias is what [`UNIT_PRICE_ALIAS`] names and what
/// [`crate::sorting::sorts_for`] fills the hole with.
///
/// The marketplace's own holes ride along: an etched row is NULL on Cardmarket — there is no
/// `eur_etched` key — and sorts last in both directions, where on TCGplayer it has a price and
/// does not. That is the marketplace being honest rather than the sort being wrong.
const COLLECTION_PRICE_SORTS: &[crate::sorting::PricedSort] = &[
    crate::sorting::PricedSort {
        key: "value",
        asc: "{price} * e.quantity ASC NULLS LAST",
        desc: "{price} * e.quantity DESC NULLS LAST",
    },
    crate::sorting::PricedSort {
        key: "price",
        asc: "{price} ASC NULLS LAST",
        desc: "{price} DESC NULLS LAST",
    },
];

/// What the page calls its price column, and therefore what its money sorts order by.
const UNIT_PRICE_ALIAS: &str = "unit_price";

/// Name order, with the orphans under their card id rather than at the top under an empty
/// string. It is also how every tie under an explicit sort reads — see [`collection_tiebreak`].
const COLLECTION_DEFAULT_ORDER: &str =
    "coalesce(c.name, e.card_id) ASC, e.set_code ASC, CAST(e.collector_number AS INTEGER) ASC";

/// What breaks every tie the reader's own terms leave: the view's name order, then `e.id`.
///
/// **The id alone was issue #939.** A money sort's `NULLS LAST` put every unpriced copy at the
/// foot in both directions, but *inside* that block — and inside any run of equal prices — the
/// rows came out by `e.id`, which is the order they were added in. A reader saw the foot of the
/// list as a shuffle that no column on screen explained. Name order first makes the unpriced
/// block read A→Z in either direction, the way a deck's price sort already breaks its ties
/// (`sortCards`' `byName`); the id stays last, because the pager's `OFFSET` needs a total order.
///
/// After the reader's terms rather than inside a money clause, so a second term the reader
/// chose still decides the ties of the first.
fn collection_tiebreak() -> String {
    format!("{COLLECTION_DEFAULT_ORDER}, e.id ASC")
}

/// The two statements a list reads, with every value they bind — [`list_entries`]' pair, and
/// `wishlist::list_wishes`' one table over.
///
/// **Split out of the functions that step them so a test can ask SQLite how each is planned**
/// against the very text the page runs, never a copy of it: whether a shelves list reaches the
/// folder index is a property of that text, and nothing about a list's *answer* shows it.
pub(crate) struct ListStatements {
    /// `SELECT count(*)` over the scope — the pager's total, counted in full.
    pub(crate) count: String,
    /// The page itself.
    pub(crate) page: String,
    /// The page's values in hole order: the scope's, then the shelf order when a list was
    /// sent, then `LIMIT` and `OFFSET`.
    pub(crate) params: Vec<Box<dyn rusqlite::ToSql>>,
    /// How many of [`Self::params`] the count binds — the scope's, which lead the list.
    pub(crate) scope_params: usize,
}

impl ListStatements {
    /// The values [`Self::count`] binds.
    pub(crate) fn count_params(&self) -> &[Box<dyn rusqlite::ToSql>] {
        &self.params[..self.scope_params]
    }
}

/// The count and the page [`list_entries`] steps, built once and stepped there.
fn list_statements(q: &CollectionQuery, rule_breaks: Option<&str>) -> ListStatements {
    let limit = if q.limit == 0 {
        DEFAULT_LIMIT
    } else {
        q.limit.min(MAX_LIMIT)
    };
    let p = scope(q, rule_breaks);
    let where_sql = p.where_sql();
    let mut params = p.params;
    let scope_params = params.len();
    let from = from_sql();

    // The count binds exactly the filter parameters, which is why they lead the list. Counted in
    // full — this is a collection, not a 116 k-row table, and a pager that says "1 240 cards"
    // should mean it.
    let count = format!("SELECT count(*) FROM {from} WHERE {where_sql}");

    let sorted = crate::sorting::order_by(
        q.sort.as_deref(),
        &crate::sorting::sorts_for(COLLECTION_SORTS, COLLECTION_PRICE_SORTS, UNIT_PRICE_ALIAS),
        COLLECTION_DEFAULT_ORDER,
        &collection_tiebreak(),
    );
    // **Shelves order the page before the reader's sort does**, and the sort only ever reorders
    // inside a shelf. The position term binds the list a second time, as [`shelf_order`]'s comma
    // string, and its `?` sits after every `WHERE` hole and before `LIMIT ? OFFSET ?` — so it is
    // pushed here, after the scope's own parameters the count binds and before the two paging
    // values below.
    let order = match &q.shelves {
        Some(shelves) => {
            params.push(Box::new(shelf_order(shelves)));
            let position = shelf_position("e.folder_id");
            format!("{position} ASC, {sorted}")
        }
        None => sorted,
    };
    let page = format!(
        "SELECT e.id, e.card_id, c.name, e.set_code, c.set_name, e.collector_number, e.lang,
                c.rarity, c.mana_cost, c.type_line, c.layout,
                e.finish, e.condition, e.quantity, e.tradelist_quantity,
                {price} AS {UNIT_PRICE_ALIAS},
                e.purchase_price, e.purchase_currency, e.acquired_at, e.acquisition_source,
                e.serial_number, e.altered, e.signed, e.proxy, e.misprint, e.grading,
                e.tags, e.notes, e.needs_review, e.updated_at, c.oracle_id, c.promo_types,
                c.legalities, e.folder_id,
                (SELECT f.name FROM collection_folders f WHERE f.id = e.folder_id)
         FROM {from} WHERE {where_sql} ORDER BY {order} LIMIT ? OFFSET ?",
        price = crate::sorting::held_price_expr(q.marketplace, ENTRY_FINISH),
    );
    params.push(Box::new(limit));
    params.push(Box::new(q.offset));
    ListStatements {
        count,
        page,
        params,
        scope_params,
    }
}

pub fn list_entries(conn: &Connection, q: &CollectionQuery) -> Result<CollectionPage, String> {
    let breaks = rule_break_ids(conn, q)?;
    let s = list_statements(q, breaks.as_deref());
    let total: i64 = conn
        .query_row(
            &s.count,
            rusqlite::params_from_iter(s.count_params().iter().map(|p| p.as_ref())),
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let mut stmt = conn.prepare(&s.page).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(
            rusqlite::params_from_iter(s.params.iter().map(|p| p.as_ref())),
            |r| {
                Ok(CollectionRow {
                    id: r.get(0)?,
                    card_id: r.get(1)?,
                    name: r.get(2)?,
                    set_code: r.get(3)?,
                    set_name: r.get(4)?,
                    collector_number: r.get(5)?,
                    lang: r.get(6)?,
                    rarity: r.get(7)?,
                    mana_cost: r.get(8)?,
                    type_line: r.get(9)?,
                    layout: r.get(10)?,
                    finish: r.get(11)?,
                    condition: r.get(12)?,
                    quantity: r.get(13)?,
                    tradelist_quantity: r.get(14)?,
                    unit_price: r.get(15)?,
                    purchase_price: r.get(16)?,
                    purchase_currency: r.get(17)?,
                    acquired_at: r.get(18)?,
                    acquisition_source: r.get(19)?,
                    serial_number: r.get(20)?,
                    altered: r.get(21)?,
                    signed: r.get(22)?,
                    proxy: r.get(23)?,
                    misprint: r.get(24)?,
                    grading: r.get(25)?,
                    tags: r.get(26)?,
                    notes: r.get(27)?,
                    needs_review: r.get(28)?,
                    updated_at: r.get(29)?,
                    // Appended rather than inserted at its logical place beside `name`, so
                    // every index above stays exactly what it was — one changed line instead
                    // of thirty.
                    oracle_id: r.get(30)?,
                    // 31, appended for the same reason — and `oracle_id` and this are both
                    // nullable TEXT, so an insertion above would have swapped two fields that
                    // each still held a plausible string.
                    promo_types: r.get(31)?,
                    // 32, appended for the third time and for the same reason.
                    legalities: r.get(32)?,
                    // 33 and 34, appended for the fourth and fifth. The rule this file has
                    // followed three times over is worth stating: **every new column goes on
                    // the end**, never at its logical place beside its neighbours, because an
                    // insertion shifts every `r.get(N)` below it and the compiler cannot see
                    // it — `oracle_id`, `promo_types` and `legalities` are all nullable TEXT,
                    // so two of them swapping would still hand back a plausible string.
                    folder_id: r.get(33)?,
                    folder_name: r.get(34)?,
                })
            },
        )
        .map_err(|e| e.to_string())?;
    let items = rows
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    Ok(CollectionPage { items, total })
}

/// The aggregate header, over the *same* rows the list is showing.
pub fn summarise(conn: &Connection, q: &CollectionQuery) -> Result<CollectionSummary, String> {
    let breaks = rule_break_ids(conn, q)?;
    let mut p = scope(q, breaks.as_deref());
    let where_sql = p.where_sql();
    let price = crate::sorting::held_price_expr(q.marketplace, ENTRY_FINISH);
    let minimum = asked_minimum(q.minimum_value);
    let sql = format!(
        "SELECT coalesce(sum(e.quantity), 0),
                count(DISTINCT e.card_id),
                count(*),
                coalesce(sum(e.tradelist_quantity), 0),
                coalesce(sum(e.quantity * coalesce({price}, 0.0)), 0.0),
                coalesce(sum(CASE WHEN {price} IS NULL THEN e.quantity ELSE 0 END), 0),
                coalesce(sum(CASE WHEN e.needs_review IS NOT NULL THEN 1 ELSE 0 END), 0)
                {below}
         FROM {from} WHERE {where_sql}",
        from = from_sql(),
        below = below_columns(minimum, "e.quantity", &price),
    );
    if let Some(minimum) = minimum {
        p.params.insert(0, Box::new(minimum));
    }
    conn.query_row(
        &sql,
        rusqlite::params_from_iter(p.params.iter().map(|p| p.as_ref())),
        |r| {
            Ok(CollectionSummary {
                total_cards: r.get(0)?,
                unique_cards: r.get(1)?,
                entries: r.get(2)?,
                tradelist_cards: r.get(3)?,
                value: r.get(4)?,
                unpriced: r.get(5)?,
                needs_review: r.get(6)?,
                below_minimum: below_at(r, 7, minimum)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

/// How many card ids a shelf's heading peeks at while it is collapsed.
pub const SHELF_PEEK: i64 = 4;

/// One shelf of a Shelves wall, counted — the heading's figures, the size the grid reserves for a
/// shelf before a page of its cards has arrived, the pictures a collapsed heading shows, and
/// (summed) the wishlist's Total cost.
///
/// **One struct for two commands**, [`BreakdownRow`]'s arrangement: defined here and answered by
/// [`crate::wishlist::shelf_counts`] too, because a shelf of wishes and a shelf of copies are the
/// same questions asked of different rows.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfCount {
    /// The folder, or `0` for the shelf of rows filed nowhere.
    pub folder_id: i64,
    /// What the wall draws. Here `count(DISTINCT card_id, finish)` — two grades of one printing
    /// in one folder are one tile, and the same printing in two folders is one tile on each shelf
    /// (spec decision 11). On the wishlist, one per wish.
    pub tiles: i64,
    /// `sum(quantity)`.
    pub copies: i64,
    /// `sum(quantity × unit price)` at the query's marketplace, over the rows it prices — the same
    /// `price_expr` the list's `unit_price` column is. **`None` when it prices none of them**,
    /// [`crate::collection_folders::CollectionFolderSummary::value`]'s rule: an em dash, never
    /// `0.00`.
    pub value: Option<f64>,
    /// What the marketplace has no price for, **in the unit the shelf's heading counts in**. Here
    /// **copies** — `sum(quantity)` of the unpriced entries — so "42 cards · $x · 3 unpriced"
    /// reads in one unit, the same one [`CollectionSummary::unpriced`] uses. On the wishlist,
    /// **wishes** (rows), matching its "6 wishes".
    pub unpriced: i64,
    /// Up to [`SHELF_PEEK`] card ids for a **collapsed** heading's thumbnails — the only source,
    /// because a collapsed shelf's cards are never fetched. Ordered by card name then id, one id
    /// per card (a printing held at two grades or in two finishes is one picture), and each the
    /// id the wall draws that card's tile from: the entry's printing here, the wish row's
    /// `art_card_id` on the wishlist. **Unfiltered**: a search or a filter opens every shelf, so a
    /// peek is only ever drawn with none active, and it shows what the shelf holds.
    pub peek: Vec<String>,
    /// What [`CollectionQuery::minimum_value`] asked about, over the rows [`Self::value`] sums.
    /// **Absent from the wire when nothing was asked, and always on the wishlist**: a wish is not
    /// held, and a sell percentage has nothing to say about what a card would cost.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub below_minimum: Option<BelowMinimum>,
}

/// Fill each count's `peek` from the statement `sql` builds for the returned shelves — one that
/// binds them as **one** [`shelf_list`] and answers `(shelf, card id)` rows already ordered and
/// already cut to [`SHELF_PEEK`] per shelf. Shared with [`crate::wishlist::shelf_counts`], which
/// passes its own builder; an empty `counts` asks nothing.
///
/// **The builder is handed the shelves because the statement's text depends on them**:
/// [`shelf_term`] searches the folder index for a list without Not sorted and scans for one with
/// it, so the peek of a wall standing inside a folder is an index search and not a pass over the
/// whole table.
pub(crate) fn fill_peek(
    conn: &Connection,
    counts: &mut [ShelfCount],
    sql: impl FnOnce(&[i64]) -> String,
) -> Result<(), String> {
    if counts.is_empty() {
        return Ok(());
    }
    let shelves: Vec<i64> = counts.iter().map(|c| c.folder_id).collect();
    let mut stmt = conn.prepare(&sql(&shelves)).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([shelf_list(&shelves)], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (shelf, card_id) = row.map_err(|e| e.to_string())?;
        if let Some(count) = counts.iter_mut().find(|c| c.folder_id == shelf) {
            count.peek.push(card_id);
        }
    }
    Ok(())
}

/// The collection's peek statement: per shelf, the first [`SHELF_PEEK`] printings by card name
/// (an orphan under its card id, [`COLLECTION_DEFAULT_ORDER`]'s rule) then id, one row per
/// printing — the `GROUP BY` is what lists a printing held at two grades once.
///
/// **No [`scope`] and no filter**, only shelf membership: the peek describes what a shelf holds.
/// One `row_number()` window over every returned shelf rather than a query per shelf, so it is
/// one round trip whatever the shelf count, and the per-shelf `LIMIT 4` is the window's `n`.
///
/// **Its membership term is [`shelf_term`]'s for the shelves it is built for**, so a peek that
/// leaves out Not sorted searches `idx_collection_folder` where it used to read every entry —
/// with no filter to narrow it, the term is the whole of what bounds the statement.
fn collection_peek_sql(shelves: &[i64]) -> String {
    format!(
        "SELECT shelf, card_id FROM (
             SELECT shelf, card_id,
                    row_number() OVER (PARTITION BY shelf ORDER BY name, card_id) AS n
               FROM (SELECT coalesce(e.folder_id, 0) AS shelf,
                            e.card_id AS card_id,
                            min(coalesce(c.name, e.card_id)) AS name
                       FROM {from}
                      WHERE {member}
                      GROUP BY shelf, e.card_id))
          WHERE n <= {SHELF_PEEK}
          ORDER BY shelf, n",
        from = from_sql(),
        member = shelf_term("e.folder_id", shelves),
    )
}

/// One [`ShelfCount`] per non-empty shelf in the query's scope, ordered by folder id.
///
/// **The figures are over [`scope`], search and filters included**, so a count and the list it
/// sizes can never describe different rows; **the peek is not** — see [`collection_peek_sql`].
/// The page sends `shelves` set to every shelf at and below its level, collapsed ones too; `sort`,
/// `limit` and `offset` are read by nothing here.
///
/// The price is evaluated once per row in the inner `SELECT` and aggregated by name outside it —
/// `wishlist_folders::folder_summary`'s note: a feed marketplace's price is a correlated subquery,
/// and spelling it in three aggregates would run it three times per row. The tile key joins the
/// two columns with a `/`, which neither a card id (a uuid) nor a finish can contain.
///
/// **`unpriced` sums the unpriced entries' copies**, `summarise`'s own `CASE … THEN e.quantity`
/// — a heading's "n unpriced" sits beside its "n cards", and the two must be one unit.
pub fn shelf_counts(conn: &Connection, q: &CollectionQuery) -> Result<Vec<ShelfCount>, String> {
    let breaks = rule_break_ids(conn, q)?;
    let mut p = scope(q, breaks.as_deref());
    let where_sql = p.where_sql();
    let minimum = asked_minimum(q.minimum_value);
    let sql = format!(
        "SELECT shelf,
                count(DISTINCT tile),
                coalesce(sum(copies), 0),
                sum(copies * unit_price),
                coalesce(sum(CASE WHEN unit_price IS NULL THEN copies ELSE 0 END), 0)
                {below}
           FROM (SELECT coalesce(e.folder_id, 0) AS shelf,
                        e.card_id || '/' || e.finish AS tile,
                        e.quantity AS copies,
                        {price} AS unit_price
                   FROM {from} WHERE {where_sql})
          GROUP BY shelf
          ORDER BY shelf",
        from = from_sql(),
        price = crate::sorting::held_price_expr(q.marketplace, ENTRY_FINISH),
        below = below_columns(minimum, "copies", "unit_price"),
    );
    if let Some(minimum) = minimum {
        p.params.insert(0, Box::new(minimum));
    }
    let mut counts = {
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(
                rusqlite::params_from_iter(p.params.iter().map(|p| p.as_ref())),
                |r| {
                    Ok(ShelfCount {
                        folder_id: r.get(0)?,
                        tiles: r.get(1)?,
                        copies: r.get(2)?,
                        value: r.get(3)?,
                        unpriced: r.get(4)?,
                        peek: Vec::new(),
                        below_minimum: below_at(r, 5, minimum)?,
                    })
                },
            )
            .map_err(|e| e.to_string())?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?
    };
    fill_peek(conn, &mut counts, collection_peek_sql)?;
    Ok(counts)
}

/// One bucket of a breakdown — a key, a name for it when the key is not its own name, the
/// copies in it and what they are worth.
///
/// **`value` is `Option<f64>`, and a bucket the marketplace prices nothing in answers `None`
/// rather than `Some(0.0)`.** That is
/// [`crate::collection_folders::CollectionFolderSummary::value`]'s rule, and it parts company
/// with [`CollectionSummary::value`]'s `coalesce(…, 0.0)` for that field's own reason: a bar
/// in a widget is a small number beside a label and has no room for the header's "n unpriced"
/// note, so a bucket full of cards the feed has never heard of would otherwise read as a
/// bucket worth nothing. `None` draws an em dash, which is this app's answer for a price it
/// does not have.
///
/// **The consequence is worth writing down, because it is the one place the two spellings
/// meet:** a caller adding these rows up lands on the header's figure only if it reads `None`
/// as zero. `every_dimension_sums_to_the_summary_total` is that caller, and it does exactly
/// that — the rows sum to [`summarise`]'s `value` because a `None` bucket contributed nothing
/// to the header either.
///
/// `name` is `Some` on the `set` dimension and nowhere else: a set key is a code, and only the
/// corpus knows that `isd` is called *Innistrad*. Every other dimension's key is its own name
/// as far as this file is concerned — the vocabulary that turns `multi` or `mythic` into a word
/// on screen is TypeScript's, which is this crate's boundary and not a gap here.
///
/// Shared with [`crate::wishlist`], which returns the same shape from the same question asked
/// of the other list. One struct rather than two, so the widget that draws both draws one.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BreakdownRow {
    pub key: String,
    pub name: Option<String>,
    pub cards: i64,
    pub value: Option<f64>,
}

/// The refusal for a dimension this file has no column for. A sentence, because it reaches a
/// reader through the same channel every other refusal does.
const NOT_A_DIMENSION: &str = "That is not a way to break down a collection.";

/// The two SQL fragments a dimension names: what to group by, and what to call the group.
///
/// **Four arms and no fallthrough.** A `&str` off the wire never reaches the statement — every
/// fragment returned here is a literal in this file, which is the fence
/// [`crate::sorting::price_expr`] puts around a marketplace id and for the same reason.
///
/// **Every arm produces a non-NULL key, and that is what makes the dimensions partition.** A
/// breakdown whose buckets do not add up to the header above them is worse than no breakdown,
/// so nothing is allowed to fall out of one:
///
/// * `rarity` — `c.rarity` is NULL on an orphan, whose printing has left `cards`; it is bucketed
///   as `unknown` rather than dropped. No Scryfall rarity is spelled that way, so the bucket
///   cannot collide with a real one.
/// * `color` — `c.color_identity` is **concatenated letters** (`"WU"`), not a JSON array: that
///   is what [`crate::card_row`] stores and what `filters.rs` reads with `instr`. Three cases,
///   which between them cover every row: one letter keys on that letter, two or more key
///   `multi`, and *none* — `''` for a colourless card, NULL for an orphan — keys `c`. The two
///   special keys are lowercase where a colour key is the stored uppercase letter; that is the
///   wire the plan fixed, and TypeScript maps all six.
/// * `set` — `c.set_code`, falling back to the entry's own `set_code`, which is `NOT NULL`. That
///   fallback is [`scope`]'s, spelled there as the `Some("e")` a set *filter* reads through: the
///   entry records what the reader owns in the terms printed on the card, so an orphan still
///   files under the set it came from rather than under a hole. `c.set_name` rides along as the
///   name, and is `None` for exactly those orphans.
/// * `finish` — `e.finish`, `TEXT NOT NULL` with a `CHECK`, so there is nothing to bucket.
///
/// **`pub(crate)` for [`crate::value_history`]**, whose colour split takes the `color` key from
/// here rather than respelling the `CASE` — two spellings of one bucket would let the graph and
/// the value widget file the same card under two colours the first time either changed.
pub(crate) fn breakdown_columns(dimension: &str) -> Result<(&'static str, &'static str), String> {
    match dimension {
        "rarity" => Ok(("coalesce(c.rarity, 'unknown')", "NULL")),
        "color" => Ok((
            "CASE WHEN coalesce(c.color_identity, '') = '' THEN 'c'
                  WHEN length(c.color_identity) > 1 THEN 'multi'
                  ELSE c.color_identity END",
            "NULL",
        )),
        "set" => Ok(("coalesce(c.set_code, e.set_code)", "c.set_name")),
        "finish" => Ok(("e.finish", "NULL")),
        _ => Err(NOT_A_DIMENSION.to_owned()),
    }
}

/// The whole collection, cut one way — the rows a value widget draws its bars from.
///
/// **It groups over [`crate::sorting::price_expr`] at [`ENTRY_FINISH`], which is the *same*
/// fragment [`summarise`] sums**, so a breakdown can never disagree with the total printed
/// above it. Two implementations of one figure disagree the first time either changes; this is
/// the argument [`crate::collection_folders::folder_summary`] makes about a tile, applied to a
/// bar.
///
/// **The whole collection, and not a scope.** It takes a marketplace and nothing else: the
/// widget it feeds is a picture of what the reader has, not of what a filtered list is showing,
/// so there is no [`CollectionQuery`] to narrow it and no `WHERE` but the one below.
///
/// **A row at quantity zero contributes nothing — no copies, and no bucket of its own.** Schema
/// v24 lets an entry sit at zero, keeping its condition, its price and its acquisition story
/// while the reader owns none of that printing today, so every aggregate over this table has to
/// decide deliberately what such a row means. This one counts *copies*, which is
/// [`CollectionSummary::total_cards`]' arithmetic: a zero row adds zero to the header, and
/// `WHERE e.quantity > 0` is what keeps it from conjuring an otherwise-empty bar out of a
/// printing the reader no longer holds.
///
/// **The price is evaluated once per row, in the inner `SELECT`.** Card Kingdom and Mana Pool
/// price through a correlated subquery over `marketplace_prices`, and naming that expression
/// three times in one aggregate — the sum, and either of the counts — is three lookups per row
/// for one number. The outer statement aggregates a column instead.
///
/// The join is [`from_sql`]'s, `LEFT` for its reason: an entry whose printing is gone is still a
/// card the reader owns, and an inner join would delete exactly those rows from a picture of
/// their collection.
pub fn breakdown(
    conn: &Connection,
    dimension: &str,
    marketplace: crate::sorting::Marketplace,
) -> Result<Vec<BreakdownRow>, String> {
    let (key, label) = breakdown_columns(dimension)?;
    let sql = format!(
        "SELECT b.bucket,
                max(b.label),
                coalesce(sum(b.copies), 0),
                sum(b.copies * b.unit)
           FROM (SELECT {key} AS bucket,
                        {label} AS label,
                        e.quantity AS copies,
                        {price} AS unit
                   FROM {from}
                  WHERE e.quantity > 0) b
          GROUP BY b.bucket
          ORDER BY b.bucket",
        from = from_sql(),
        price = crate::sorting::held_price_expr(marketplace, ENTRY_FINISH)
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(BreakdownRow {
                key: r.get(0)?,
                name: r.get(1)?,
                cards: r.get(2)?,
                // `sum()` over a bucket whose every unit price is NULL is NULL, which is the
                // answer this field wants and the reason it is not `coalesce`d. A bucket with
                // *some* prices sums the ones it has, exactly as the header does.
                value: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::fixtures::*;
    use super::*;

    /// One sort term, in the shape the UI sends.
    fn term(key: &str, dir: &str) -> crate::sorting::SortTerm {
        crate::sorting::SortTerm {
            key: key.to_owned(),
            dir: dir.to_owned(),
        }
    }

    fn seeded() -> Connection {
        let conn = crate::schema::memory_pair();
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                rarity,finishes,prices,raw)
             VALUES ('bolt-lea','o1','Lightning Bolt','lea','161','en','normal','common',
                '[\"nonfoil\"]',
                '{\"usd\":\"400.50\",\"usd_foil\":null,\"eur\":\"320.00\"}','{}')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                rarity,finishes,prices,raw)
             VALUES ('bolt-jp','o1','Lightning Bolt','4ed','209','ja','normal','common',
                '[\"nonfoil\",\"foil\"]','{\"usd\":\"12.00\",\"usd_foil\":\"90.00\"}','{}')",
            [],
        )
        .unwrap();
        // A generic printing for `commit_import`'s tests, which name their cards `card-1`
        // rather than a real Lightning Bolt — the import commands operate on ids alone.
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                rarity,finishes,prices,raw)
             VALUES ('card-1','o2','Test Card','tst','1','en','normal','common',
                '[\"nonfoil\",\"foil\"]','{\"usd\":\"1.00\"}','{}')",
            [],
        )
        .unwrap();
        conn
    }

    /// **A collection row carries the printing's `promo_types` beside the entry's own
    /// `finish`, and the two are read together.**
    ///
    /// Issue #160: the entry says which copy the reader owns and this says what that copy is
    /// called, so the foil of a Surge Foil printing is a Surge Foil and the plain copy of the
    /// same printing is not. That distinction is `packages/ui/lib/treatment.ts`' to draw; this test is
    /// about the column arriving, and arriving at the right index.
    ///
    /// Appended after `c.oracle_id` on that field's own argument — every index above stays what
    /// it was. Both are **nullable TEXT**, which is exactly why it is worth an assertion: an
    /// insertion above would have swapped two fields that each still held a plausible string,
    /// and `oracle_id` is what the card menu reads to tell an orphan from a healthy row.
    #[test]
    fn a_collection_row_carries_the_printings_promo_types() {
        let conn = seeded();
        conn.execute(
            "UPDATE cards SET promo_types = '[\"surgefoil\"]' WHERE id = 'bolt-jp'",
            [],
        )
        .unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();

        let rows = list_entries(&conn, &CollectionQuery::default())
            .unwrap()
            .items;
        let of = |card: &str, finish: &str| {
            rows.iter()
                .find(|r| r.card_id == card && r.finish == finish)
                .unwrap_or_else(|| panic!("no {finish} row for {card}"))
        };

        // Both copies of the treated printing carry the column — the printing is a Surge Foil
        // printing either way, and *which copy this is* is the other field on the same row.
        assert_eq!(
            of("bolt-jp", "foil").promo_types.as_deref(),
            Some(r#"["surgefoil"]"#)
        );
        assert_eq!(
            of("bolt-jp", "nonfoil").promo_types.as_deref(),
            Some(r#"["surgefoil"]"#)
        );
        // The neighbour an insertion would have displaced, and the field that is not the card's.
        assert_eq!(of("bolt-jp", "foil").oracle_id.as_deref(), Some("o1"));
        assert!(of("bolt-jp", "foil").updated_at > 0);

        // A printing with no treatment answers `None` rather than an empty array.
        assert_eq!(of("bolt-lea", "nonfoil").promo_types, None);
    }

    /// **A collection row carries the printing's `legalities`, at the index the appended
    /// column put it at.**
    ///
    /// Issue #192: the Arena export offers to leave out cards that are not in MTG Arena, and
    /// this blob is the only fact that answers it — `packages/ui/features/transfer/export/arena.ts`
    /// reads the key *names*, never a bit position. The verdict is TypeScript's; the column
    /// arriving is this test's.
    ///
    /// Appended after `c.promo_types` on that field's own argument, and worth an assertion for
    /// that field's own reason: it is the **third** nullable TEXT column on the end of the
    /// list, so a fourth inserted above rather than appended would swap two fields that each
    /// still held a plausible string. Both neighbours are asserted here for exactly that.
    #[test]
    fn a_collection_row_carries_the_printings_legalities() {
        let conn = seeded();
        conn.execute(
            "UPDATE cards SET legalities = '{\"timeless\":\"legal\"}' WHERE id = 'bolt-lea'",
            [],
        )
        .unwrap();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();

        let rows = list_entries(&conn, &CollectionQuery::default())
            .unwrap()
            .items;
        let of = |card: &str| rows.iter().find(|r| r.card_id == card).unwrap();

        assert_eq!(
            of("bolt-lea").legalities.as_deref(),
            Some(r#"{"timeless":"legal"}"#)
        );
        // The two nullable TEXT neighbours an insertion would have displaced.
        assert_eq!(of("bolt-lea").oracle_id.as_deref(), Some("o1"));
        assert_eq!(of("bolt-lea").promo_types, None);
        // A printing the seed gave no legalities answers `None`, not an empty object.
        assert_eq!(of("bolt-jp").legalities, None);
    }

    /// One line of a bulk import, in the shape [`commit_import`]'s tests use it — the plain
    /// copy, which is what an absent field means on the wire and what every line of a file
    /// that says nothing about slabs or alterations describes.
    fn item(card_id: &str, quantity: i64, finish: &str) -> CollectionImportItem {
        CollectionImportItem {
            card_id: card_id.to_owned(),
            quantity,
            finish: finish.to_owned(),
            condition: None,
            condition_original: None,
            purchase_price: None,
            purchase_currency: None,
            acquired_at: None,
            acquisition_source: None,
            notes: None,
            serial_number: None,
            altered: false,
            signed: false,
            proxy: false,
            misprint: false,
            grading: None,
            tradelist_quantity: None,
            tags: None,
        }
    }

    /// **An import line carries the six grain columns it used to have written for it.**
    ///
    /// `commit_import` hard-coded `altered`, `signed`, `proxy`, `misprint`, `serial_number` and
    /// `grading` until schema v24, and the damage was not a dropped flag: an altered copy and a
    /// plain one are two rows of `COLLECTION_GRAIN`, so a file describing the altered one landed
    /// on the *plain* grain every time. A reader re-importing their own export got a second
    /// all-defaults row beside the row they already had, quietly, on the one screen whose whole
    /// job is not to duplicate what the collection already records.
    ///
    /// One altered line and one plain line for the same printing is the cheapest seed where the
    /// two answers differ: two rows if the column is carried, one folded row of two copies if it
    /// is not. The graded half is the same statement through the column that enters identity as
    /// **raw text** — [`canonical_grading`] is what makes `{"grade":10,"company":"PSA"}` and
    /// `{"company":"PSA","grade":"10"}` one row rather than two, and it runs inside the write
    /// rather than in the planner, so this proves the text reached it at all.
    #[test]
    fn an_import_line_lands_on_its_own_grain_rather_than_on_the_plain_one() {
        let conn = seeded();
        let altered = CollectionImportItem {
            altered: true,
            ..item("card-1", 2, "nonfoil")
        };
        let graded = CollectionImportItem {
            grading: Some(r#"{"grade":10,"company":"PSA"}"#.to_owned()),
            ..item("card-1", 1, "nonfoil")
        };

        let out = commit_import(
            &conn,
            &[item("card-1", 3, "nonfoil"), altered, graded],
            "add",
            None,
        )
        .unwrap();

        assert_eq!(
            (out.added, out.updated, out.removed),
            (3, 0, 0),
            "three lines, three grains, three rows"
        );
        let rows: Vec<(i64, bool, Option<String>)> = conn
            .prepare(
                "SELECT quantity, altered, grading FROM collection_entries
                  WHERE card_id = 'card-1' ORDER BY id",
            )
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            rows,
            vec![
                (3, false, None),
                (2, true, None),
                // Canonical, and in the struct's declaration order — not the order the file
                // spelled it in, which is the whole of why `grading` goes through `Grading`.
                (
                    1,
                    false,
                    Some(r#"{"company":"PSA","grade":"10"}"#.to_owned())
                ),
            ],
            "the plain copy, the altered one and the slab are three rows"
        );

        // The other half of the fix: re-importing the same three lines now folds onto the rows
        // it made, which is what a hard-coded default could never do.
        let again = commit_import(
            &conn,
            &[
                item("card-1", 1, "nonfoil"),
                CollectionImportItem {
                    altered: true,
                    ..item("card-1", 1, "nonfoil")
                },
            ],
            "add",
            None,
        )
        .unwrap();
        assert_eq!((again.added, again.updated), (0, 2));
        assert_eq!(entry_count(&conn), 3, "and made no fourth row");

        // Imports name no folder: a file says nothing about this reader's filing.
        let filed: Vec<Option<i64>> = conn
            .prepare("SELECT folder_id FROM collection_entries")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert!(filed.iter().all(Option::is_none), "every row at the root");
    }

    /// The one row a grain names, read back for the assertion.
    fn quantity_of(conn: &Connection, card_id: &str, finish: &str) -> i64 {
        conn.query_row(
            "SELECT quantity FROM collection_entries WHERE card_id = ?1 AND finish = ?2",
            params![card_id, finish],
            |r| r.get(0),
        )
        .unwrap()
    }

    fn entry_count(conn: &Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM collection_entries", [], |r| r.get(0))
            .unwrap()
    }

    /// One folder, straight into the table. `create_folder` is
    /// `collection_folders`' command and makes `user` rows only; a `deck` folder needs a deck
    /// to name — `collection_folders` CHECKs `(kind = 'deck') = (deck_id IS NOT NULL)` — so the
    /// two cannot be seeded apart.
    ///
    /// **`removed` is found rather than made**, because schema v25's rung inserts it into every
    /// database and the partial unique index on `kind` makes a second one impossible. A helper
    /// that tried would fail with `UNIQUE constraint failed: collection_folders.kind`, which is
    /// the migration working — there is exactly one holding area per database, by construction.
    fn folder(conn: &Connection, kind: &str, name: &str) -> i64 {
        if kind == "removed" {
            return conn
                .query_row(
                    "SELECT id FROM collection_folders WHERE kind = 'removed'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
        }
        let deck_id: Option<i64> = (kind == "deck").then(|| {
            conn.query_row(
                "INSERT INTO decks (name, created_at, updated_at)
                 VALUES ('Mono red', unixepoch(), unixepoch()) RETURNING id",
                [],
                |r| r.get(0),
            )
            .unwrap()
        });
        conn.query_row(
            "INSERT INTO collection_folders
                (parent_id, name, kind, deck_id, sort_order, created_at, updated_at)
             VALUES (NULL, ?1, ?2, ?3, 0, unixepoch(), unixepoch())
             RETURNING id",
            params![name, kind, deck_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// One owned row, filed where the test says. Written straight into the table because
    /// `add_entry` cannot name a folder: filing is `collection_folders::set_entry_folder`'s act,
    /// and these tests want a filed row rather than the press that files it. Every column
    /// outside `folder_id` is held constant, so the folder **is** the grain as far as they are
    /// concerned — which is the point.
    fn filed_in(conn: &Connection, card_id: &str, folder_id: Option<i64>, quantity: i64) -> i64 {
        conn.query_row(
            "INSERT INTO collection_entries
                (card_id, set_code, collector_number, lang, finish, condition, quantity,
                 folder_id, created_at, updated_at)
             VALUES (?1, 'lea', '161', 'en', 'nonfoil', 'NM', ?2, ?3, unixepoch(), unixepoch())
             RETURNING id",
            params![card_id, quantity, folder_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// **Adding into a folder is an *add*, and the eleventh grain term is what makes it one.**
    ///
    /// `EntryInput` is `#[serde(default)]` and not `deny_unknown_fields`, so before this field
    /// existed a page sending `folderId` on an add was answered by the field being **silently
    /// dropped**: every "Add to → Collection → \<binder\>" landed at the root, folded into
    /// whatever was already there, and reported success. Nothing raised, nothing logged, and
    /// the copies appear to *move* out of the binder the reader was pointing at — which is
    /// precisely the failure `COLLECTION_GRAIN`'s eleventh term exists to make impossible.
    ///
    /// Two rows for one printing at one finish, condition and language is therefore the whole
    /// assertion; the second half is that a *second* add into the same folder still folds, so
    /// the term narrows the grain rather than disabling the fold.
    #[test]
    fn adding_the_same_printing_into_a_folder_is_a_second_row() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let in_folder = |quantity: i64| EntryInput {
            folder_id: Some(binder),
            ..input("bolt-lea", "nonfoil", quantity)
        };

        let at_root = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        let filed = add_entry(&conn, &in_folder(3)).unwrap();

        assert_ne!(
            filed.id, at_root.id,
            "the folder is part of the grain, so this is a row and not a fold"
        );
        assert_eq!(
            filed.quantity, 3,
            "and none of the root's copies came with it"
        );
        assert_eq!(entry_count(&conn), 2);
        let where_they_are: Vec<(i64, Option<i64>, i64)> = conn
            .prepare("SELECT id, folder_id, quantity FROM collection_entries ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            where_they_are,
            vec![(at_root.id, None, 2), (filed.id, Some(binder), 3)],
            "the column is written, not defaulted to the root"
        );

        // The same press again is "one more of these", which is what the fold is for.
        let again = add_entry(&conn, &in_folder(1)).unwrap();
        assert_eq!(again.id, filed.id, "the second add folds into the first");
        assert_eq!(again.quantity, 4);
        assert_eq!(entry_count(&conn), 2);

        // A folder that is not there is a sentence, not a constraint failure — and the refused
        // add writes nothing.
        assert_eq!(
            add_entry(
                &conn,
                &EntryInput {
                    folder_id: Some(404),
                    ..input("bolt-lea", "nonfoil", 1)
                },
            )
            .unwrap_err(),
            FOLDER_GONE
        );
        assert_eq!(entry_count(&conn), 2);
    }

    /// **An add may not file into a folder the app owns**, and the two kinds it refuses are the
    /// two nothing writes before v25: the folder standing for a deck, and `Recently removed`.
    ///
    /// The fence is `folder_named`'s and the wording is `collection_folders`', because the
    /// mistake is that module's: a `deck` folder's contents are what a built deck is made of and
    /// a `removed` one's are cards that left the collection, so an ordinary add landing in
    /// either would be asserting something only the app can make true. Those folders are written
    /// through `collection_folders::refile_entry`, which carries no such fence deliberately.
    ///
    /// **The pair is the assertion.** A check that only looked the folder up would pass a `deck`
    /// id happily — it exists — which is exactly the shape the bug had, so the root and a `user`
    /// folder are added into in the same test to prove the fence is about the *kind* and has not
    /// closed the door on the reader's own binders. Nothing is written by either refusal.
    #[test]
    fn an_add_refuses_a_folder_the_app_owns_and_still_takes_the_readers_own() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let deck_folder = folder(&conn, "deck", "Mono red");
        let removed = folder(&conn, "removed", "Recently removed");

        let into = |id: i64| EntryInput {
            folder_id: Some(id),
            ..input("bolt-lea", "nonfoil", 1)
        };
        assert_eq!(
            add_entry(&conn, &into(deck_folder)).unwrap_err(),
            crate::collection_folders::FOLDER_NOT_YOURS
        );
        assert_eq!(
            add_entry(&conn, &into(removed)).unwrap_err(),
            crate::collection_folders::FOLDER_NOT_YOURS
        );
        assert_eq!(entry_count(&conn), 0, "a refused add writes nothing");

        // …and the reader's own two destinations still answer.
        add_entry(&conn, &into(binder)).unwrap();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        assert_eq!(entry_count(&conn), 2);
    }

    /// **`Unallocated` is about deck folders and nothing else.** The root, a folder the reader
    /// made and `Recently removed` are all cards on the reader's desk — the last one especially,
    /// because a card that left the collection without leaving the database is not a card a deck
    /// is using, and that folder exists so it can be put back.
    ///
    /// All four rows are the same printing at the same finish, condition and language, so they
    /// are four rows only because `coalesce(folder_id, 0)` is the eleventh term of
    /// `COLLECTION_GRAIN` — which makes the seed itself a check on schema v24.
    #[test]
    fn unallocated_excludes_only_deck_folders() {
        let conn = seeded();
        let user = folder(&conn, "user", "Binder");
        let removed = folder(&conn, "removed", "Recently removed");
        let deck = folder(&conn, "deck", "Mono red");
        let at_root = filed_in(&conn, "bolt-lea", None, 1);
        let in_binder = filed_in(&conn, "bolt-lea", Some(user), 1);
        let put_aside = filed_in(&conn, "bolt-lea", Some(removed), 1);
        let sleeved = filed_in(&conn, "bolt-lea", Some(deck), 1);

        let list = |allocation: Option<Allocation>| -> Vec<i64> {
            let page = list_entries(
                &conn,
                &CollectionQuery {
                    allocation,
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap();
            assert_eq!(
                page.total,
                page.items.len() as i64,
                "the count agrees with the page it captions"
            );
            page.items.iter().map(|r| r.id).collect()
        };

        assert_eq!(
            list(Some(Allocation::Unallocated)),
            vec![at_root, in_binder, put_aside],
            "only the deck folder's copies are spoken for"
        );
        assert!(!list(Some(Allocation::Unallocated)).contains(&sleeved));
        // Both spellings of "do not filter", because an absent field is what every caller
        // written before folders existed sends.
        assert_eq!(
            list(Some(Allocation::All)),
            vec![at_root, in_binder, put_aside, sleeved]
        );
        assert_eq!(list(None), list(Some(Allocation::All)));

        // The header describes the same rows as the list under it, which is `scope`'s whole
        // reason for existing.
        let narrowed = summarise(
            &conn,
            &CollectionQuery {
                allocation: Some(Allocation::Unallocated),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!((narrowed.total_cards, narrowed.entries), (3, 3));
    }

    /// The folder rides on the row, and the row can be narrowed to one folder.
    ///
    /// **Both fields are appended at indices 33 and 34**, which is this mapper's standing rule
    /// and the third time it has mattered: `oracle_id`, `promo_types` and `legalities` are all
    /// nullable TEXT on the end, so a column inserted at its logical place instead would swap
    /// two fields that each still held a plausible string. `folder_name` is asserted beside
    /// `legalities` here for exactly that.
    #[test]
    fn a_collection_row_carries_the_folder_it_is_filed_in() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let at_root = filed_in(&conn, "bolt-lea", None, 2);
        let in_binder = filed_in(&conn, "bolt-lea", Some(binder), 3);
        conn.execute(
            "UPDATE cards SET legalities = '{\"modern\":\"legal\"}' WHERE id = 'bolt-lea'",
            [],
        )
        .unwrap();

        let all = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap()
        .items;
        let of = |id: i64| all.iter().find(|r| r.id == id).unwrap();
        assert_eq!(of(at_root).folder_id, None, "NULL is the root");
        assert_eq!(of(at_root).folder_name, None, "and the root has no name");
        assert_eq!(of(in_binder).folder_id, Some(binder));
        assert_eq!(of(in_binder).folder_name.as_deref(), Some("Binder"));
        // The nullable-TEXT neighbour an insertion above would have displaced.
        assert_eq!(
            of(in_binder).legalities.as_deref(),
            Some(r#"{"modern":"legal"}"#)
        );

        let only_binder = list_entries(
            &conn,
            &CollectionQuery {
                folder_id: Some(binder),
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(only_binder.total, 1);
        assert_eq!(only_binder.items[0].id, in_binder);
        // Absent is every folder there is, which is what every caller written before folders
        // existed asked for — the opposite of `WishlistQuery`, and its own field says why.
        assert_eq!(all.len(), 2);
    }

    /// **An unasked `root_only` answers exactly what this query answered before the field
    /// existed**, which is the whole licence for adding a third state instead of flipping
    /// `folder_id`'s.
    ///
    /// The mirror's `Source::WholeCollection`, the export's paged sweep and the deck builder's
    /// collection panel all send an absent folder, fill this struct with
    /// `..Default::default()`, and will never mention the new field. A default that narrowed
    /// would not look like a bug on a page — it would put a whole-collection backup on disk
    /// holding only the rows nobody had filed. So the assertion is today's behaviour verbatim:
    /// both folders' rows, and a count that agrees with them.
    #[test]
    fn root_only_at_its_default_answers_every_folder() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let at_root = filed_in(&conn, "bolt-lea", None, 2);
        let in_binder = filed_in(&conn, "bolt-lea", Some(binder), 3);

        let q = CollectionQuery {
            limit: 50,
            ..Default::default()
        };
        assert!(!q.root_only, "the struct's own default is off");
        let page = list_entries(&conn, &q).unwrap();
        assert_eq!(
            page.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![at_root, in_binder],
            "an unasked question keeps every folder there is"
        );
        assert_eq!(page.total, 2, "and the count is over the same scope");
    }

    /// **`root_only` is what makes "the root, and only the root" expressible**, and it narrows
    /// the page, the count beside it and the summary together — [`scope`]'s reason for
    /// existing, and the same assertion the price band and [`Allocation`] each make.
    ///
    /// `folder_id: None` goes on meaning every folder on this surface, so the root had to arrive
    /// as a second field rather than as a new reading of the first —
    /// [`crate::wishlist::WishlistQuery::flatten`] from the other end. **The total is asserted
    /// as well as the items** because a predicate written into `list_entries` instead of `scope`
    /// would pass on the page alone and leave a header counting rows the wall does not draw.
    ///
    /// Every row is the same printing at the same finish, condition and language, so they are
    /// three rows only because `coalesce(folder_id, 0)` is `COLLECTION_GRAIN`'s eleventh term.
    #[test]
    fn root_only_narrows_the_page_the_count_and_the_summary_to_the_root() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let removed = folder(&conn, "removed", "Recently removed");
        let at_root = filed_in(&conn, "bolt-lea", None, 2);
        filed_in(&conn, "bolt-lea", Some(binder), 3);
        filed_in(&conn, "bolt-lea", Some(removed), 4);

        let q = CollectionQuery {
            root_only: true,
            limit: 50,
            ..Default::default()
        };
        let page = list_entries(&conn, &q).unwrap();
        assert_eq!(
            page.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![at_root],
            "`e.folder_id IS NULL` — a filed row is somewhere else, whoever filed it"
        );
        assert_eq!(
            page.total, 1,
            "the caption narrows with the list, not just the items"
        );

        let header = summarise(
            &conn,
            &CollectionQuery {
                root_only: true,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            (header.entries, header.total_cards),
            (1, 2),
            "and the summary describes the same rows the page draws"
        );
    }

    /// **A named folder wins over `root_only`**, which is the third state's arbitration and not
    /// an accident of match order.
    ///
    /// A query that names a folder has said where the reader is standing; a flag still set from
    /// the render before must not turn that into the empty intersection — a folder's page that
    /// silently lists nothing, with no error anywhere. The rows are asserted rather than the
    /// count alone, because "the folder's members" and "the root's" are both one row here and a
    /// length check could not tell them apart.
    #[test]
    fn a_named_folder_wins_over_root_only() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let at_root = filed_in(&conn, "bolt-lea", None, 2);
        let in_binder = filed_in(&conn, "bolt-lea", Some(binder), 3);

        let page = list_entries(
            &conn,
            &CollectionQuery {
                folder_id: Some(binder),
                root_only: true,
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            page.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![in_binder],
            "the folder decides, and the root's row is not what came back"
        );
        assert_eq!(page.total, 1);
        assert!(
            !page.items.iter().any(|r| r.id == at_root),
            "the two terms are not ANDed into nothing, nor the root preferred"
        );
    }

    /// The wire's spelling and its default, which is where `root_only` is really decided: the
    /// page sends JSON, and `#[serde(rename_all = "camelCase", default)]` on the struct is what
    /// makes an omitted field the *old* answer instead of a parse error.
    ///
    /// `wishlist::tests::the_page_and_the_query_carry_the_names_the_frontend_uses` is the model
    /// and the contrast: that one pins an omitted `flatten` to "the root", this one pins an
    /// omitted `rootOnly` to "every folder", and the pair is the record that the two surfaces
    /// disagree on purpose.
    #[test]
    fn the_query_takes_root_only_from_the_wire_and_omitting_it_reads_every_folder() {
        let bare: CollectionQuery = serde_json::from_str("{}").unwrap();
        assert!(
            !bare.root_only,
            "an omitted `rootOnly` reads every folder rather than the root — which is what \
             every caller written before the page grew a Flatten switch already asks for"
        );
        assert_eq!(
            bare.folder_id, None,
            "and the absent folder is still absent"
        );

        let root: CollectionQuery = serde_json::from_str(r#"{"rootOnly":true}"#).unwrap();
        assert!(root.root_only, "camelCase on the way in, too");

        // Both fields arrive together on every render of a folder's page with the switch off;
        // `scope` is what decides the folder wins.
        let filed: CollectionQuery =
            serde_json::from_str(r#"{"folderId":4,"rootOnly":true}"#).unwrap();
        assert_eq!(filed.folder_id, Some(4));
        assert!(filed.root_only);
    }

    /// **Two finish fields on one flattened object, and neither may swallow the other.**
    /// `finishes` is this query's own — the finish one *copy* is in — and `printedFinishes` is
    /// [`crate::filters::CardFilters::printed_finishes`], the finishes the printing is published
    /// in, arriving through `#[serde(flatten)]`. Had the card filter taken the name `finishes`,
    /// serde would hand the key to one field and leave the other `None`, and a binder filtered
    /// by the copy's finish would silently stop being filtered by it.
    #[test]
    fn a_collection_payload_carries_the_copys_finish_and_the_printings_finishes_apart() {
        let q: CollectionQuery = serde_json::from_str(
            r#"{"finishes":["nonfoil"],"printedFinishes":["foil"],"borders":["fullart"]}"#,
        )
        .unwrap();
        assert_eq!(q.finishes, Some(vec!["nonfoil".to_owned()]), "the copy's");
        assert_eq!(
            q.cards.printed_finishes,
            Some(vec!["foil".to_owned()]),
            "the printing's, through the flatten"
        );
        assert_eq!(q.cards.borders, Some(vec!["fullart".to_owned()]));
    }

    /// Set a folder aside, straight into the column. `collection_folders::set_folder_locked` is
    /// the reader's press and that module's to test; these tests want a folder that **is**
    /// locked rather than the press that locks it — [`filed_in`]'s reason, one table over.
    ///
    /// The affected count is asserted rather than discarded, because an `UPDATE` naming an id
    /// that is not there succeeds and changes nothing, which would make every assertion below
    /// it a statement about an unlocked folder.
    fn lock(conn: &Connection, id: i64) {
        assert_eq!(
            conn.execute(
                "UPDATE collection_folders SET locked = 1 WHERE id = ?1",
                params![id],
            )
            .unwrap(),
            1,
            "the folder the test means to set aside is there"
        );
    }

    /// One folder **inside** another, which [`folder`] cannot make — it builds root siblings, and
    /// the whole of the inheritance rule needs a child to inherit.
    fn nested(conn: &Connection, parent: i64, name: &str) -> i64 {
        conn.query_row(
            "INSERT INTO collection_folders
                (parent_id, name, kind, deck_id, sort_order, created_at, updated_at)
             VALUES (?1, ?2, 'user', NULL, 0, unixepoch(), unixepoch())
             RETURNING id",
            params![parent, name],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// **A locked folder's copies leave a list that asks, and the folder inside it goes with
    /// them.** The flag is stored on the folder the reader pressed Lock on and the *answer* is
    /// computed over ancestry, so a subfolder is locked while carrying no flag of its own —
    /// which is the whole reason the term is a recursive CTE rather than an
    /// `IN (SELECT id FROM collection_folders WHERE locked <> 0)`.
    ///
    /// **The one caller that asks is the deck builder's Collection Search tab**, since #436 took
    /// the collection page off that list — see [`CollectionQuery::exclude_locked`]. So this is a
    /// test about the *mechanism* and not about any wall a reader looks at, and the paragraph
    /// below is why it still asserts the summary beside the page.
    ///
    /// **The summary is asserted beside the page**, which is [`scope`]'s reason for existing:
    /// the term is pushed there so a list, the count beside it and the header narrow together,
    /// and a predicate written into [`list_entries`] instead would pass here on the items alone
    /// while leaving a header counting rows the list does not draw.
    ///
    /// Every row is the same printing at the same finish, condition and language, so they are
    /// four rows only because `coalesce(folder_id, 0)` is `COLLECTION_GRAIN`'s eleventh term.
    #[test]
    fn a_locked_folders_copies_drop_out_of_a_flattened_list() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let case = folder(&conn, "user", "Display case");
        let shelf = nested(&conn, case, "Top shelf");
        lock(&conn, case);
        let at_root = filed_in(&conn, "bolt-lea", None, 2);
        let in_binder = filed_in(&conn, "bolt-lea", Some(binder), 3);
        filed_in(&conn, "bolt-lea", Some(case), 4);
        filed_in(&conn, "bolt-lea", Some(shelf), 5);

        let page = list_entries(
            &conn,
            &CollectionQuery {
                exclude_locked: true,
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            page.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![at_root, in_binder],
            "the root and the unlocked binder — and neither the drawer nor the shelf in it"
        );
        assert_eq!(
            page.total, 2,
            "the caption narrows with the list, not just the items"
        );

        let header = summarise(
            &conn,
            &CollectionQuery {
                exclude_locked: true,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            (header.entries, header.total_cards),
            (2, 5),
            "and the summary describes the same rows the page draws"
        );
    }

    /// **Standing in a locked folder still lists its copies**, which is the half of this feature
    /// that keeps a lock from being a hiding place: the app stops *offering* what the reader set
    /// aside without ever stopping them *reaching* it.
    ///
    /// The mechanism is `q.folder_id.is_none()` on the term — `root_only`'s own "ignored
    /// entirely when `folder_id` names a folder" applied to a second field — so an
    /// `excludeLocked` still set from the render before cannot turn a folder's page into the
    /// empty intersection: a wall that draws nothing, with no error anywhere.
    ///
    /// **The subfolder is the second case and the sharper one.** That folder carries no flag of
    /// its own and is locked only by ancestry, so a guard that asked "is the *named* folder
    /// locked?" instead of not asking at all would serve the drawer and refuse the shelf inside
    /// it — the one place the two readings of the rule come apart.
    #[test]
    fn standing_in_a_locked_folder_still_lists_its_copies() {
        let conn = seeded();
        let case = folder(&conn, "user", "Display case");
        let shelf = nested(&conn, case, "Top shelf");
        lock(&conn, case);
        filed_in(&conn, "bolt-lea", None, 2);
        let in_case = filed_in(&conn, "bolt-lea", Some(case), 3);
        let on_shelf = filed_in(&conn, "bolt-lea", Some(shelf), 4);

        let standing_in = |id: i64| -> CollectionPage {
            list_entries(
                &conn,
                &CollectionQuery {
                    folder_id: Some(id),
                    exclude_locked: true,
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
        };

        let drawer = standing_in(case);
        assert_eq!(
            drawer.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![in_case],
            "the folder the reader named is served whole, lock and all"
        );
        assert_eq!(drawer.total, 1);

        let inside = standing_in(shelf);
        assert_eq!(
            inside.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![on_shelf],
            "and so is a subfolder, which is locked by its parent and by nothing of its own"
        );
        assert_eq!(inside.total, 1);
    }

    /// **The most important assertion in this feature, and it is about a question nobody asks.**
    ///
    /// The plain-text mirror's `Source::WholeCollection` and the export's paged sweep both fill
    /// this struct with `..Default::default()` and will never mention the new field, and
    /// `mirror/read.rs` already says in words that a whole-collection backup is "the one read
    /// that must never ask" the narrowing question. A default of `true`, or a term in [`scope`]
    /// that had been "tidied" into an unconditional one, would put a backup on disk holding
    /// everything except the cards the reader was most careful about — no error, no empty page,
    /// nothing on any screen to notice.
    ///
    /// So the assertion is today's behaviour verbatim, from three directions: the struct's own
    /// default, the wire's, and the rows an unasked query still answers.
    /// Issue #1057: the folder badge's press narrows the wall to the red-outlined entries — the
    /// list, its count, the header and the shelf counts alike — and a subfolder's entries are
    /// judged by the rules it inherits.
    #[test]
    fn rule_breaks_narrows_every_read_to_the_entries_that_break_their_folders_rules() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Played binder");
        let inside = nested(&conn, binder, "Inside");
        let free = folder(&conn, "user", "Anything goes");
        crate::collection_folders::set_folder_rules(
            &conn,
            binder,
            vec![crate::folder_rules::FolderRule::Conditions {
                values: vec!["LP".to_owned()],
            }],
        )
        .unwrap();
        // `filed_in` files every copy NM, so both ruled folders' copies break the rule.
        let at_root = filed_in(&conn, "bolt-lea", None, 1);
        let broken = filed_in(&conn, "bolt-lea", Some(binder), 2);
        let inherited = filed_in(&conn, "bolt-lea", Some(inside), 3);
        let fine = filed_in(&conn, "bolt-lea", Some(free), 4);

        let asked = CollectionQuery {
            rule_breaks: true,
            limit: 50,
            ..Default::default()
        };
        let page = list_entries(&conn, &asked).unwrap();
        assert_eq!(
            page.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![broken, inherited]
        );
        assert_eq!(page.total, 2);
        let header = summarise(&conn, &asked).unwrap();
        assert_eq!((header.entries, header.total_cards), (2, 5));
        let shelves = shelf_counts(
            &conn,
            &CollectionQuery {
                shelves: Some(vec![0, binder, inside, free]),
                ..asked
            },
        )
        .unwrap();
        assert_eq!(
            shelves.iter().map(|s| s.folder_id).collect::<Vec<_>>(),
            vec![binder, inside]
        );

        let unasked = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            unasked.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![at_root, broken, inherited, fine],
            "an unasked question keeps every copy"
        );
        let bare: CollectionQuery = serde_json::from_str("{}").unwrap();
        assert!(!bare.rule_breaks);
        let wire: CollectionQuery = serde_json::from_str(r#"{"ruleBreaks":true}"#).unwrap();
        assert!(wire.rule_breaks, "camelCase on the way in");
    }

    #[test]
    fn a_query_that_never_asks_still_sees_a_locked_folders_copies() {
        let conn = seeded();
        let case = folder(&conn, "user", "Display case");
        let shelf = nested(&conn, case, "Top shelf");
        lock(&conn, case);
        let at_root = filed_in(&conn, "bolt-lea", None, 2);
        let in_case = filed_in(&conn, "bolt-lea", Some(case), 3);
        let on_shelf = filed_in(&conn, "bolt-lea", Some(shelf), 4);

        let q = CollectionQuery {
            limit: 50,
            ..Default::default()
        };
        assert!(!q.exclude_locked, "the struct's own default is off");
        let page = list_entries(&conn, &q).unwrap();
        assert_eq!(
            page.items.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![at_root, in_case, on_shelf],
            "an unasked question keeps every copy the reader owns, set aside or not"
        );
        assert_eq!(page.total, 3, "and the count is over the same scope");

        let header = summarise(&conn, &CollectionQuery::default()).unwrap();
        assert_eq!(
            (header.entries, header.total_cards),
            (3, 9),
            "the backup's own header counts them too"
        );

        // The wire's spelling and its default, which is where this is really decided: an
        // omitted field has to parse to `false` rather than to a narrowing or an error.
        let bare: CollectionQuery = serde_json::from_str("{}").unwrap();
        assert!(
            !bare.exclude_locked,
            "an omitted `excludeLocked` reads the whole collection — which is what the mirror \
             and the export sweep send, and what they must go on getting"
        );
        let asked: CollectionQuery = serde_json::from_str(r#"{"excludeLocked":true}"#).unwrap();
        assert!(asked.exclude_locked, "camelCase on the way in, too");
    }

    /// One row at a grain these tests choose — printing, finish, condition and folder — written
    /// straight into the table for [`filed_in`]'s reason. `filed_in` holds finish and condition
    /// constant, and a shelf's tile count is a question about exactly those two.
    fn shelved(
        conn: &Connection,
        card_id: &str,
        finish: &str,
        condition: &str,
        folder_id: Option<i64>,
        quantity: i64,
    ) -> i64 {
        conn.query_row(
            "INSERT INTO collection_entries
                (card_id, set_code, collector_number, lang, finish, condition, quantity,
                 folder_id, created_at, updated_at)
             VALUES (?1, 'lea', '161', 'en', ?2, ?3, ?4, ?5, unixepoch(), unixepoch())
             RETURNING id",
            params![card_id, finish, condition, quantity, folder_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// The shelves fixture, with every id named so an assertion reads as a sentence.
    struct Shelved {
        conn: Connection,
        binder: i64,
        sleeve: i64,
        foils: i64,
        empty: i64,
        binder_nm: i64,
        binder_lp: i64,
        binder_foil: i64,
        sleeve_nm: i64,
        foils_foil: i64,
        root_card: i64,
        root_foil: i64,
    }

    /// A binder with a sleeve inside it, a drawer of foils, an empty folder, and two rows at the
    /// root. At TCGplayer: `bolt-lea` nonfoil is 400.50 and its foil is **unpriced**
    /// (`usd_foil: null`), `bolt-jp` foil is 90.00, `card-1` nonfoil is 1.00.
    ///
    /// Every row writes `set_code 'lea'`, `collector_number '161'`, so the default order inside a
    /// shelf is name, then the `e.id` tiebreak — which is insertion order below.
    fn shelved_collection() -> Shelved {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let sleeve = nested(&conn, binder, "Sleeve");
        let foils = folder(&conn, "user", "Foils");
        let empty = folder(&conn, "user", "Empty");
        // The binder: one printing at two grades — one tile — and a foil of the other printing.
        let binder_nm = shelved(&conn, "bolt-lea", "nonfoil", "NM", Some(binder), 2);
        let binder_lp = shelved(&conn, "bolt-lea", "nonfoil", "LP", Some(binder), 1);
        let binder_foil = shelved(&conn, "bolt-jp", "foil", "NM", Some(binder), 1);
        // The same printing one folder down: a tile of its own on its own shelf.
        let sleeve_nm = shelved(&conn, "bolt-lea", "nonfoil", "NM", Some(sleeve), 1);
        // A shelf the marketplace prices nothing on.
        let foils_foil = shelved(&conn, "bolt-lea", "foil", "NM", Some(foils), 2);
        // Not sorted: a priced row and an unpriced one.
        let root_card = shelved(&conn, "card-1", "nonfoil", "NM", None, 5);
        let root_foil = shelved(&conn, "bolt-lea", "foil", "NM", None, 1);
        Shelved {
            conn,
            binder,
            sleeve,
            foils,
            empty,
            binder_nm,
            binder_lp,
            binder_foil,
            sleeve_nm,
            foils_foil,
            root_card,
            root_foil,
        }
    }

    /// A query that asks for these shelves and nothing else.
    fn on_shelves(shelves: Vec<i64>) -> CollectionQuery {
        CollectionQuery {
            shelves: Some(shelves),
            limit: 50,
            ..Default::default()
        }
    }

    fn row_ids(page: &CollectionPage) -> Vec<i64> {
        page.items.iter().map(|r| r.id).collect()
    }

    /// **List position first, then the reader's sort, then the id** — and the sort never moves a
    /// row across a shelf. `0` is Not sorted and only that. Paging is a window over the same
    /// order, with a total over the whole scope.
    #[test]
    fn shelves_order_the_list_by_position_then_sort_then_id() {
        let s = shelved_collection();

        let page = list_entries(&s.conn, &on_shelves(vec![s.foils, 0, s.binder])).unwrap();
        assert_eq!(
            row_ids(&page),
            vec![
                s.foils_foil,
                s.root_foil,
                s.root_card,
                s.binder_nm,
                s.binder_lp,
                s.binder_foil
            ],
            "the foils shelf, then Not sorted (Lightning Bolt before Test Card), then the binder"
        );
        assert_eq!(page.total, 6);

        let unfiled = list_entries(&s.conn, &on_shelves(vec![0])).unwrap();
        assert_eq!(row_ids(&unfiled), vec![s.root_foil, s.root_card]);
        assert_eq!(
            unfiled.total, 2,
            "`0` is the rows filed nowhere, and only those"
        );

        let by_quantity = list_entries(
            &s.conn,
            &CollectionQuery {
                sort: Some(vec![term("quantity", "desc")]),
                ..on_shelves(vec![s.binder, 0])
            },
        )
        .unwrap();
        assert_eq!(
            row_ids(&by_quantity),
            vec![
                s.binder_nm,
                s.binder_lp,
                s.binder_foil,
                s.root_card,
                s.root_foil
            ],
            "the sort reorders inside a shelf; the root's 5 copies never jump the binder"
        );

        let window = list_entries(
            &s.conn,
            &CollectionQuery {
                limit: 2,
                offset: 2,
                ..on_shelves(vec![s.foils, 0, s.binder])
            },
        )
        .unwrap();
        assert_eq!(row_ids(&window), vec![s.root_card, s.binder_nm]);
        assert_eq!(
            window.total, 6,
            "the total is over the scope, not the window"
        );
    }

    /// **`shelves` wins over every folder field** — the pinned precedence. `exclude_locked` is on
    /// the list because its gate reads `folder_id`, and a field `shelves` makes the query ignore
    /// cannot be allowed to change what a shelves query answers.
    #[test]
    fn shelves_win_over_folder_id_root_only_and_exclude_locked() {
        let s = shelved_collection();
        lock(&s.conn, s.binder);
        let stale = CollectionQuery {
            folder_id: Some(s.foils),
            root_only: true,
            exclude_locked: true,
            ..on_shelves(vec![s.binder])
        };

        let page = list_entries(&s.conn, &stale).unwrap();
        assert_eq!(
            row_ids(&page),
            vec![s.binder_nm, s.binder_lp, s.binder_foil],
            "the named shelf, lock and all — not the stale folder, not the root, not nothing"
        );
        assert_eq!(page.total, 3);

        let header = summarise(&s.conn, &stale).unwrap();
        assert_eq!((header.entries, header.total_cards), (3, 4));

        let unfiled = list_entries(
            &s.conn,
            &CollectionQuery {
                folder_id: Some(s.binder),
                ..on_shelves(vec![0])
            },
        )
        .unwrap();
        assert_eq!(row_ids(&unfiled), vec![s.root_foil, s.root_card]);
    }

    /// **Review Focus 5**: a folder deleted in another window leaves a stale id in the list. It
    /// answers nothing and refuses nothing, and costs its own shelf and no other.
    #[test]
    fn an_unknown_shelf_id_returns_no_rows_and_no_error() {
        let s = shelved_collection();

        let gone = list_entries(&s.conn, &on_shelves(vec![9_999])).unwrap();
        assert!(gone.items.is_empty());
        assert_eq!(gone.total, 0);
        let header = summarise(&s.conn, &on_shelves(vec![9_999])).unwrap();
        assert_eq!((header.entries, header.total_cards), (0, 0));

        let mixed = list_entries(&s.conn, &on_shelves(vec![9_999, s.sleeve])).unwrap();
        assert_eq!(row_ids(&mixed), vec![s.sleeve_nm]);

        // An empty list names no shelves: nothing, never everything.
        assert_eq!(list_entries(&s.conn, &on_shelves(vec![])).unwrap().total, 0);
    }

    /// **Absent is today's answer, byte for byte.** The callers that must keep it are fenced by
    /// their own tests — `root_only_at_its_default_answers_every_folder` and
    /// `a_query_that_never_asks_still_sees_a_locked_folders_copies` here,
    /// `mirror::read::tests::the_whole_collection_means_every_folder_and_a_folder_means_its_direct_members`
    /// for the mirror and the export sweep — and this is the direct pin: the wire's default, and
    /// every row in the old order.
    #[test]
    fn a_query_without_shelves_answers_exactly_what_it_did_before() {
        let bare: CollectionQuery = serde_json::from_str("{}").unwrap();
        assert_eq!(bare.shelves, None);
        let null: CollectionQuery = serde_json::from_str(r#"{"shelves":null}"#).unwrap();
        assert_eq!(null.shelves, None);
        let asked: CollectionQuery = serde_json::from_str(r#"{"shelves":[4,0]}"#).unwrap();
        assert_eq!(asked.shelves, Some(vec![4, 0]));

        let s = shelved_collection();
        let page = list_entries(
            &s.conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            row_ids(&page),
            vec![
                s.binder_nm,
                s.binder_lp,
                s.binder_foil,
                s.sleeve_nm,
                s.foils_foil,
                s.root_foil,
                s.root_card
            ],
            "every folder, in name order with the id tiebreak"
        );
        assert_eq!(page.total, 7);
        let header = summarise(&s.conn, &CollectionQuery::default()).unwrap();
        assert_eq!((header.entries, header.total_cards), (7, 13));
    }

    /// **The summary takes `shelves` through `scope`**, and the subtree is what the page sends —
    /// the crate walks no tree.
    #[test]
    fn the_summary_takes_shelves_and_covers_the_subtree_it_is_handed() {
        let s = shelved_collection();

        let subtree = summarise(&s.conn, &on_shelves(vec![s.binder, s.sleeve])).unwrap();
        assert_eq!(
            (subtree.entries, subtree.total_cards, subtree.unique_cards),
            (4, 5, 2)
        );
        assert_eq!(subtree.value, 1692.0, "801 + 400.50 + 90 + 400.50");
        assert_eq!(subtree.unpriced, 0);

        let binder_alone = summarise(&s.conn, &on_shelves(vec![s.binder])).unwrap();
        assert_eq!(
            (binder_alone.entries, binder_alone.total_cards),
            (3, 4),
            "the sleeve is below the binder, and only the list says so"
        );
    }

    /// **A list naming one shelf twice answers its first place** — `shelf_position`'s promise, and
    /// the one nothing else pins: every other list here names each shelf once, so a position that
    /// took the *last* occurrence would pass them all. The binder is first and third; its rows
    /// come before Not sorted's, and a shelf named twice is still one shelf's rows.
    #[test]
    fn a_list_naming_one_shelf_twice_answers_its_first_place() {
        let s = shelved_collection();
        let page = list_entries(&s.conn, &on_shelves(vec![s.binder, 0, s.binder])).unwrap();
        assert_eq!(
            row_ids(&page),
            vec![
                s.binder_nm,
                s.binder_lp,
                s.binder_foil,
                s.root_foil,
                s.root_card
            ],
            "the binder at its first place, not its last"
        );
        assert_eq!(page.total, 5, "named twice, counted once");
    }

    /// What SQLite says it will do with a statement, one `detail` line per step.
    fn plan_of(conn: &Connection, sql: &str, params: &[Box<dyn rusqlite::ToSql>]) -> Vec<String> {
        let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}")).unwrap();
        stmt.query_map(
            rusqlite::params_from_iter(params.iter().map(|p| p.as_ref())),
            |r| r.get::<_, String>(3),
        )
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap()
    }

    /// **A shelves list that leaves out Not sorted is searched through `idx_collection_folder`**,
    /// the index `folderId` has always used. Planned as a scan, one small folder cost 25× (debug)
    /// and 33× (release) what `folderId` costs for the same 120 rows on a 100,000-entry copy —
    /// `collection-folders.md`, *What the `shelves` query costs*. **A list naming Not sorted
    /// scans, on purpose**: `coalesce(folder_id, 0)` is what finds the unfiled rows, and every
    /// index plan measured for such a list (a `MULTI-INDEX OR`, an expression index) lost to the
    /// scan at the root. Both of [`list_entries`]' statements are explained from the text it
    /// runs, so neither half can regress without this going red.
    #[test]
    fn a_list_without_the_unfiled_shelf_is_searched_through_the_folder_index() {
        let s = shelved_collection();

        let filed = list_statements(&on_shelves(vec![s.binder, s.sleeve]), None);
        for (what, plan) in [
            (
                "count",
                plan_of(&s.conn, &filed.count, filed.count_params()),
            ),
            ("page", plan_of(&s.conn, &filed.page, &filed.params)),
        ] {
            assert!(
                plan.iter().any(|d| d.starts_with("SEARCH e ")
                    && d.contains("INDEX idx_collection_folder (folder_id=?)")),
                "the {what} statement reaches the folder index: {plan:?}"
            );
        }

        let unfiled = list_statements(&on_shelves(vec![0, s.binder]), None);
        for (what, plan) in [
            (
                "count",
                plan_of(&s.conn, &unfiled.count, unfiled.count_params()),
            ),
            ("page", plan_of(&s.conn, &unfiled.page, &unfiled.params)),
        ] {
            assert!(
                plan.iter().any(|d| d.starts_with("SCAN e")),
                "the {what} statement scans for a list naming Not sorted: {plan:?}"
            );
            assert!(
                !plan.iter().any(|d| d.contains("MULTI-INDEX OR")),
                "the {what} statement takes no OR over the index, the plan that lost: {plan:?}"
            );
        }
    }

    /// **The peek takes the list's own membership term**, so a wall standing inside a folder
    /// peeks through `idx_collection_folder` rather than reading every entry in the collection —
    /// the peek has no filter to narrow it, so its membership term is the whole of what bounds
    /// it. A peek naming Not sorted scans, for the list's reason. Explained from the text
    /// [`collection_peek_sql`] builds for the shelves [`fill_peek`] hands it.
    #[test]
    fn a_peek_without_the_unfiled_shelf_is_searched_through_the_folder_index() {
        let s = shelved_collection();
        let peek_plan = |shelves: &[i64]| {
            plan_of(
                &s.conn,
                &collection_peek_sql(shelves),
                &[Box::new(shelf_list(shelves)) as Box<dyn rusqlite::ToSql>],
            )
        };

        let filed = peek_plan(&[s.binder, s.sleeve]);
        assert!(
            filed.iter().any(|d| d.starts_with("SEARCH e ")
                && d.contains("INDEX idx_collection_folder (folder_id=?)")),
            "the peek reaches the folder index: {filed:?}"
        );

        let unfiled = peek_plan(&[0, s.binder]);
        assert!(
            unfiled.iter().any(|d| d.starts_with("SCAN e")),
            "the peek scans for a list naming Not sorted: {unfiled:?}"
        );
        assert!(
            !unfiled.iter().any(|d| d.contains("MULTI-INDEX OR")),
            "the peek takes no OR over the index: {unfiled:?}"
        );
    }

    /// **`fill_peek` builds its statement for exactly the shelves the counts answered** — the
    /// ones it then binds — so the term [`shelf_term`] picks is decided by the shelves that are
    /// really there: a Not sorted with nothing in scope answers no count row, and its absence is
    /// what lets the peek search the index.
    #[test]
    fn fill_peek_builds_its_statement_for_the_shelves_the_counts_answered() {
        let s = shelved_collection();
        let mut counts = vec![
            counted(s.binder, 2, 4, None, 0, &[]),
            counted(s.sleeve, 1, 1, None, 0, &[]),
        ];
        let mut asked: Vec<i64> = Vec::new();
        fill_peek(&s.conn, &mut counts, |shelves| {
            asked = shelves.to_vec();
            collection_peek_sql(shelves)
        })
        .unwrap();
        assert_eq!(asked, vec![s.binder, s.sleeve]);
        assert_eq!(counts[0].peek, vec!["bolt-jp", "bolt-lea"]);
        assert_eq!(counts[1].peek, vec!["bolt-lea"]);
    }

    /// A [`ShelfCount`] in one line — the four figures, then the peek's card ids in order.
    fn counted(
        folder_id: i64,
        tiles: i64,
        copies: i64,
        value: Option<f64>,
        unpriced: i64,
        peek: &[&str],
    ) -> ShelfCount {
        ShelfCount {
            folder_id,
            tiles,
            copies,
            value,
            unpriced,
            peek: peek.iter().map(|id| (*id).to_owned()).collect(),
            below_minimum: None,
        }
    }

    /// **One row per non-empty shelf**, ordered by folder id: tiles, copies, value, unpriced and
    /// the peek. `value` is `None` where the marketplace prices nothing
    /// (`CollectionFolderSummary::value`'s rule), and `unpriced` counts **copies** — the foils
    /// shelf's one unpriced row of two copies is `2` — the unit of the heading's own "n cards" and
    /// of `CollectionSummary::unpriced`. The peek is card name then id: the binder's two Lightning
    /// Bolts sort `bolt-jp` before `bolt-lea`.
    #[test]
    fn shelf_counts_are_tiles_copies_value_and_unpriced_per_shelf() {
        let s = shelved_collection();
        let counts = shelf_counts(
            &s.conn,
            &on_shelves(vec![0, s.binder, s.sleeve, s.foils, s.empty]),
        )
        .unwrap();
        assert_eq!(
            counts,
            vec![
                counted(0, 2, 6, Some(5.0), 1, &["bolt-lea", "card-1"]),
                counted(s.binder, 2, 4, Some(1291.5), 0, &["bolt-jp", "bolt-lea"]),
                counted(s.sleeve, 1, 1, Some(400.5), 0, &["bolt-lea"]),
                counted(s.foils, 1, 2, None, 2, &["bolt-lea"]),
            ]
        );
        assert!(
            !counts.iter().any(|c| c.folder_id == s.empty),
            "an empty shelf answers no row at all"
        );
    }

    /// **Decision 11**: a collection tile is a printing and a finish **on one shelf**. Two grades
    /// of one printing in one folder are one tile; the same printing in a second folder is a tile
    /// there as well.
    #[test]
    fn a_tile_is_a_printing_and_finish_on_one_shelf() {
        let s = shelved_collection();
        let counts = shelf_counts(&s.conn, &on_shelves(vec![s.binder, s.sleeve])).unwrap();
        let tiles = |id: i64| counts.iter().find(|c| c.folder_id == id).unwrap().tiles;
        assert_eq!(
            tiles(s.binder),
            2,
            "NM and LP of bolt-lea are one tile; bolt-jp's foil is the second"
        );
        assert_eq!(
            tiles(s.sleeve),
            1,
            "bolt-lea one folder down is a tile of its own"
        );
    }

    /// **The counts read the list's own `scope`**, so the search box and every filter narrow the
    /// figures — which is what makes a heading's "3 of 42" and hiding a shelf with no match
    /// possible. **The peek does not narrow**: a filter opens every shelf, so a peek is only ever
    /// drawn with no filter active, and it shows what the shelf holds — the root's peek keeps the
    /// Test Card the search dropped.
    #[test]
    fn shelf_counts_honour_the_search_and_every_filter() {
        let s = shelved_collection();
        // External-content FTS with no triggers: rows added after the schema is built are
        // invisible to the index until it is rebuilt.
        s.conn
            .execute_batch("INSERT INTO cards_fts(cards_fts) VALUES('rebuild');")
            .unwrap();
        let every = vec![0, s.binder, s.sleeve, s.foils, s.empty];

        let searched = shelf_counts(
            &s.conn,
            &CollectionQuery {
                cards: crate::filters::CardFilters {
                    text: Some("light bol".into()),
                    ..Default::default()
                },
                ..on_shelves(every.clone())
            },
        )
        .unwrap();
        assert_eq!(
            searched,
            vec![
                counted(0, 1, 1, None, 1, &["bolt-lea", "card-1"]),
                counted(s.binder, 2, 4, Some(1291.5), 0, &["bolt-jp", "bolt-lea"]),
                counted(s.sleeve, 1, 1, Some(400.5), 0, &["bolt-lea"]),
                counted(s.foils, 1, 2, None, 2, &["bolt-lea"]),
            ],
            "the Test Card at the root is the one row the search drops — from the figures only"
        );

        let foil_only = shelf_counts(
            &s.conn,
            &CollectionQuery {
                finishes: Some(vec!["foil".into()]),
                ..on_shelves(every.clone())
            },
        )
        .unwrap();
        assert_eq!(
            foil_only,
            vec![
                counted(0, 1, 1, None, 1, &["bolt-lea", "card-1"]),
                counted(s.binder, 1, 1, Some(90.0), 0, &["bolt-jp", "bolt-lea"]),
                counted(s.foils, 1, 2, None, 2, &["bolt-lea"]),
            ],
            "the sleeve holds no foil, so it answers no row"
        );

        let graded = shelf_counts(
            &s.conn,
            &CollectionQuery {
                conditions: Some(vec!["LP".into()]),
                ..on_shelves(every)
            },
        )
        .unwrap();
        assert_eq!(
            graded,
            vec![counted(
                s.binder,
                1,
                1,
                Some(400.5),
                0,
                &["bolt-jp", "bolt-lea"]
            )]
        );
    }

    /// **An unpriced entry of three copies is three unpriced on the collection** — the unit of the
    /// heading's "n cards" beside it and of the header's own `unpriced`, which is why the header is
    /// asserted over the same shelf. (`wishlist::tests::an_unpriced_wish_of_three_copies_counts_one_unpriced_on_the_wishlist`
    /// is the other half: there it is one, because that heading counts wishes.)
    #[test]
    fn an_unpriced_entry_of_three_copies_counts_three_unpriced_on_a_collection_shelf() {
        let s = shelved_collection();
        let unpriced = folder(&s.conn, "user", "Unpriced");
        shelved(&s.conn, "bolt-lea", "foil", "NM", Some(unpriced), 3);
        assert_eq!(
            shelf_counts(&s.conn, &on_shelves(vec![unpriced])).unwrap(),
            vec![counted(unpriced, 1, 3, None, 3, &["bolt-lea"])]
        );
        let header = summarise(&s.conn, &on_shelves(vec![unpriced])).unwrap();
        assert_eq!(
            header.unpriced, 3,
            "the heading and the header count one unit"
        );
    }

    /// Review Focus 5 for the counts: a stale id counts nothing and refuses nothing.
    #[test]
    fn shelf_counts_for_an_unknown_shelf_are_empty() {
        let s = shelved_collection();
        assert!(shelf_counts(&s.conn, &on_shelves(vec![9_999]))
            .unwrap()
            .is_empty());
    }

    /// One card row straight into `cards`, for the peek tests — which need more distinct names
    /// than [`seeded`]'s three. Its own oracle card, and unpriced everywhere (`prices` is `{}`).
    fn peek_card(conn: &Connection, id: &str, name: &str) {
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,prices,raw)
             VALUES (?1,?1,?2,'tst','1','en','normal','{}','{}')",
            params![id, name],
        )
        .unwrap();
    }

    /// A shelf of six distinct cards, filed in scrambled order: `aa` Ancestral Recall, `bb` Black
    /// Lotus, `bolt-jp` and `bolt-lea` (both Lightning Bolt), `card-1` Test Card and `zz` Zodiac
    /// Dragon — every copy NM except `zz`, the one LP row a filter below matches.
    fn six_card_shelf() -> (Connection, i64) {
        let conn = seeded();
        peek_card(&conn, "aa", "Ancestral Recall");
        peek_card(&conn, "bb", "Black Lotus");
        peek_card(&conn, "zz", "Zodiac Dragon");
        let six = folder(&conn, "user", "Six");
        for card in ["zz", "card-1", "bolt-lea", "bb", "bolt-jp", "aa"] {
            let condition = if card == "zz" { "LP" } else { "NM" };
            shelved(&conn, card, "nonfoil", condition, Some(six), 1);
        }
        (conn, six)
    }

    /// **The peek is the first four cards by name, then id** — whatever order they were filed in,
    /// and with the two Lightning Bolts told apart by id.
    #[test]
    fn a_shelf_of_six_cards_peeks_at_the_first_four_by_name_then_id() {
        let (conn, six) = six_card_shelf();
        let counts = shelf_counts(&conn, &on_shelves(vec![six])).unwrap();
        assert_eq!(counts.len(), 1);
        assert_eq!(counts[0].tiles, 6);
        assert_eq!(counts[0].peek, vec!["aa", "bb", "bolt-jp", "bolt-lea"]);
    }

    /// **A filter narrows the figures and never the peek** — it is the collapsed heading's only
    /// source of pictures, and a collapsed heading is only drawn with no filter active.
    #[test]
    fn a_filter_matching_one_card_still_peeks_at_four_on_the_shelf() {
        let (conn, six) = six_card_shelf();
        let graded = shelf_counts(
            &conn,
            &CollectionQuery {
                conditions: Some(vec!["LP".into()]),
                ..on_shelves(vec![six])
            },
        )
        .unwrap();
        assert_eq!(
            graded,
            vec![counted(
                six,
                1,
                1,
                None,
                1,
                &["aa", "bb", "bolt-jp", "bolt-lea"]
            )],
            "the figures are the one LP card; the peek is the shelf"
        );
    }

    /// **One printing is one picture**, so a printing held at two grades — or in two finishes — is
    /// one id in the peek, never two thumbnails of the same card.
    #[test]
    fn one_printing_at_two_grades_is_one_card_in_the_shelf_peek() {
        let s = shelved_collection();
        let counts = shelf_counts(&s.conn, &on_shelves(vec![s.binder])).unwrap();
        assert_eq!(
            counts[0].peek,
            vec!["bolt-jp", "bolt-lea"],
            "bolt-lea at NM and at LP is listed once"
        );
    }

    /// The wire names `packages/ui/lib/ipc.ts`'s `ShelfCount` reads — `value` crosses as `null`, never as
    /// `0`, and `peek` as an array of card ids.
    #[test]
    fn a_shelf_count_serialises_under_the_names_the_page_reads() {
        let json = serde_json::to_value(counted(0, 2, 6, None, 1, &["bolt-lea"])).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "folderId": 0,
                "tiles": 2,
                "copies": 6,
                "value": null,
                "unpriced": 1,
                "peek": ["bolt-lea"]
            })
        );
    }

    /// The default query, priced somewhere other than the default.
    fn on(marketplace: crate::sorting::Marketplace) -> CollectionQuery {
        CollectionQuery {
            marketplace,
            ..Default::default()
        }
    }

    /// Rows in `marketplace_prices` — schema v10's table, which `migrate_single_file` has already made.
    ///
    /// Written by hand rather than through `crate::marketplace_feed`, because what these tests
    /// are about is what a *query* does with a feed's rows and not how they got there.
    fn seed_feed(conn: &Connection, rows: &[(&str, &str, &str, f64)]) {
        for (marketplace, card_id, finish, price) in rows {
            conn.execute(
                "INSERT OR REPLACE INTO marketplace_prices
                    (marketplace, card_id, finish, price) VALUES (?1,?2,?3,?4)",
                rusqlite::params![marketplace, card_id, finish, price],
            )
            .unwrap();
        }
    }

    /// The whole quick-add contract: the same printing, finish and condition twice is one
    /// row with a bigger number, not two rows a collection view would show side by side.
    #[test]
    fn adding_the_same_printing_twice_adds_to_the_row_that_is_already_there() {
        let conn = seeded();

        let first = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        let second = add_entry(&conn, &input("bolt-lea", "nonfoil", 3)).unwrap();

        assert_eq!(first.id, second.id, "the same grain is the same row");
        assert_eq!(second.quantity, 5);
        let rows: i64 = conn
            .query_row("SELECT count(*) FROM collection_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 1);
    }

    /// The printing is denormalised *at write time*, from `cards` — which is the only
    /// moment it is knowable. After the next sync drops and rebuilds that table, this row
    /// is still a Japanese Fourth Edition Lightning Bolt whatever happens to the id.
    #[test]
    fn an_entry_records_the_printing_it_was_made_from() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();

        let (set, cn, lang): (String, String, String) = conn
            .query_row(
                "SELECT set_code, collector_number, lang FROM collection_entries",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(
            (set.as_str(), cn.as_str(), lang.as_str()),
            ("4ed", "209", "ja")
        );
    }

    /// Different finish, different condition, different flags, different serial: four
    /// different physical things, four rows. This is the grain in the language a user
    /// would use for it.
    #[test]
    fn copies_that_differ_in_the_grain_are_separate_rows() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();
        add_entry(
            &conn,
            &EntryInput {
                condition: Some("LP".into()),
                ..input("bolt-jp", "foil", 1)
            },
        )
        .unwrap();
        add_entry(
            &conn,
            &EntryInput {
                signed: true,
                ..input("bolt-jp", "foil", 1)
            },
        )
        .unwrap();
        add_entry(
            &conn,
            &EntryInput {
                serial_number: Some("042/500".into()),
                ..input("bolt-jp", "foil", 1)
            },
        )
        .unwrap();

        let rows: i64 = conn
            .query_row("SELECT count(*) FROM collection_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 5);
    }

    /// The enum, refused in words rather than as a constraint violation the UI would have
    /// to translate. `"Foil"` is what an import writes and what a boolean would have
    /// flattened; it is not a finish.
    #[test]
    fn an_unknown_finish_or_condition_is_refused_with_a_sentence() {
        let conn = seeded();
        let bad_finish = add_entry(
            &conn,
            &EntryInput {
                finish: "Foil".into(),
                ..input("bolt-lea", "foil", 1)
            },
        )
        .unwrap_err();
        assert!(bad_finish.contains("nonfoil"), "{bad_finish}");

        let bad_condition = add_entry(
            &conn,
            &EntryInput {
                condition: Some("Near Mint".into()),
                ..input("bolt-lea", "nonfoil", 1)
            },
        )
        .unwrap_err();
        assert!(bad_condition.contains("NM"), "{bad_condition}");
    }

    /// **An add that states no grade records that nobody stated one**, which reverses the rule
    /// this table shipped with. `condition` defaulted to `NM` until 2026-09-07, so every quick
    /// add and every silent import line asserted the *best* grade on the scale on the reader's
    /// behalf — and left nothing on the row to say the app had answered rather than the reader.
    ///
    /// The stored value is compared against the **literal** `"NONE"` and never against
    /// [`DEFAULT_CONDITION`]: an assertion that reads its own constant passes whatever that
    /// constant happens to say, `"NM"` included, which is precisely the value this test exists
    /// to rule out. The one constant-to-constant line is a different claim — that the sentinel a
    /// *read* recognises is the value a silent *write* leaves behind, which is the whole reason
    /// [`CONDITION_NOT_SET`] may be spelled at a call site and `"NONE"` may not.
    #[test]
    fn an_add_that_states_no_condition_records_not_set() {
        let conn = seeded();
        let change = add_entry(&conn, &input("bolt-lea", "nonfoil", 3)).unwrap();

        let condition: String = conn
            .query_row(
                "SELECT condition FROM collection_entries WHERE id = ?1",
                [change.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(condition, "NONE");
        assert_eq!(
            CONDITION_NOT_SET, condition,
            "the sentinel a read recognises is the value a silent write stores"
        );
    }

    /// [`valid_condition`] is the fence all three writes share, and the sentinel has to pass it:
    /// `NONE` is a value the column stores from schema v35 on, not a spelling to refuse.
    ///
    /// The second line is the one worth having. `valid_condition(None)` is what an add with no
    /// grade goes through, and what it answers is bound straight into the insert — so this is
    /// the same fact as the test above, read one layer down where a fixture cannot stand in
    /// for it.
    #[test]
    fn the_not_set_sentinel_passes_the_condition_fence() {
        assert_eq!(valid_condition(Some(CONDITION_NOT_SET)), Ok("NONE"));
        assert_eq!(valid_condition(None), Ok("NONE"));
        assert!(
            valid_condition(Some("none")).is_err(),
            "exact, like every other grade: `packages/ui/lib/conditions.ts` is where a reader's spelling \
             becomes a storage code, and this fence is what makes that the only door"
        );
    }

    /// **A copy the reader has not graded is not a Near Mint copy**, and the grain is where that
    /// stops being a matter of opinion: `condition` is its third term, so the two rows can no
    /// more merge than an `LP` and an `HP` one could.
    ///
    /// The second half is the half that argues for a sentinel string rather than a NULL. SQLite
    /// treats two NULLs in a unique index as **distinct**, so a nullable column would have made
    /// every ungraded add a brand-new row — four presses of `+`, four rows of one card. `NONE`
    /// folds like any other value, which is what the last two assertions are for.
    #[test]
    fn a_not_set_row_and_a_near_mint_row_of_one_printing_are_two_rows() {
        let conn = seeded();
        let ungraded = add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(
            &conn,
            &EntryInput {
                condition: Some("NM".into()),
                ..input("bolt-lea", "nonfoil", 1)
            },
        )
        .unwrap();

        let rows: i64 = conn
            .query_row("SELECT count(*) FROM collection_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            rows, 2,
            "the sentinel is a grain term like every other grade"
        );

        let again = add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        assert_eq!(again.id, ungraded.id, "a second ungraded add folds");
        assert_eq!(again.quantity, 2);
        let rows: i64 = conn
            .query_row("SELECT count(*) FROM collection_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 2);
    }

    /// An id with no card behind it is a bug in the caller, not a card nobody has heard
    /// of: every add starts from a printing the user is looking at.
    #[test]
    fn adding_an_unknown_card_id_is_an_error_not_an_empty_row() {
        let conn = seeded();
        let err = add_entry(&conn, &input("no-such-card", "nonfoil", 1)).unwrap_err();
        assert!(err.contains("no card"), "{err}");
    }

    /// **Zero is a removal, and it takes everything recorded on the row with it.**
    ///
    /// This test stood as `a_quantity_of_zero_keeps_the_row_and_everything_recorded_on_it` and
    /// asserted the opposite: that a stepper taken to zero was "I have none of these today", and
    /// that the condition, the price paid, the tags and the story of where the copies came from
    /// were all still true and all still there when the next one turned up. That was a
    /// deliberate ruling and it has been deliberately reversed, so the test is rewritten rather
    /// than deleted — and it is rewritten around the same columns, because **they are the
    /// price**. `condition`, `condition_original`, `purchase_price`, `purchase_currency`,
    /// `acquired_at`, `acquisition_source`, `notes` and `tags` go with the row. Nothing recovers
    /// them.
    ///
    /// [`update_entry`] is the one place zero still keeps the row, and the last third of this
    /// test is that exception rather than an oversight: an edit form sends every field at once,
    /// and nothing a reader types into a number field beside seven others should delete the row
    /// they are editing.
    #[test]
    fn a_quantity_of_zero_removes_the_row_and_everything_recorded_on_it() {
        let conn = seeded();
        let recorded = || EntryInput {
            purchase_price: Some(12.5),
            acquisition_source: Some("Local shop".into()),
            tags: Some(r#"["cube"]"#.into()),
            tradelist_quantity: 2,
            ..input("bolt-lea", "nonfoil", 3)
        };
        let added = add_entry(&conn, &recorded()).unwrap();

        let lowered = set_quantity(&conn, added.id, 1).unwrap();
        assert_eq!((lowered.quantity, lowered.removed), (1, false));
        assert_eq!(entry_count(&conn), 1);

        let emptied = set_quantity(&conn, added.id, 0).unwrap();

        assert_eq!(
            (emptied.id, emptied.quantity, emptied.removed),
            (added.id, 0, true),
            "the answer says the row is gone, which is what a list has to know"
        );
        assert_eq!(
            entry_count(&conn),
            0,
            "the row does not survive its own emptiness -- and the price paid, the source and \
             the tags are gone with it"
        );
        // A second press on a row that has already gone is `GONE` and not a success: an
        // adjustment to a row that is not there could not do what it was asked.
        assert_eq!(set_quantity(&conn, added.id, 0).unwrap_err(), GONE);

        // The edit form sends zero the same way and must never delete the row being edited.
        let editing = add_entry(&conn, &recorded()).unwrap();
        let kept = update_entry(
            &conn,
            editing.id,
            &EntryPatch {
                quantity: Some(0),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            (kept.id, kept.quantity, kept.removed),
            (editing.id, 0, false)
        );
        let (rows, qty, tradelist, price, source, tags): (i64, i64, i64, f64, String, String) =
            conn.query_row(
                "SELECT count(*), quantity, tradelist_quantity, purchase_price,
                        acquisition_source, tags
                 FROM collection_entries",
                [],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(rows, 1, "the edited row is still there");
        assert_eq!(qty, 0);
        assert_eq!(tradelist, 0, "nothing to offer from a pile of none");
        assert_eq!(
            (price, source.as_str(), tags.as_str()),
            (12.5, "Local shop", r#"["cube"]"#),
            "and the whole story with it"
        );

        // The unconditional delete still does what it always did.
        let gone = remove_entry(&conn, editing.id).unwrap();
        assert!(gone.removed);
        assert_eq!(entry_count(&conn), 0);
    }

    /// Below zero is not a quantity at all, and must never be the back door to the deletion
    /// zero stopped being.
    #[test]
    fn a_negative_quantity_is_refused_and_never_deletes_anything() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 3)).unwrap();

        for err in [
            set_quantity(&conn, added.id, -1).unwrap_err(),
            update_entry(
                &conn,
                added.id,
                &EntryPatch {
                    quantity: Some(-1),
                    ..Default::default()
                },
            )
            .unwrap_err(),
            update_entry(
                &conn,
                added.id,
                &EntryPatch {
                    tradelist_quantity: Some(-2),
                    ..Default::default()
                },
            )
            .unwrap_err(),
        ] {
            assert!(err.contains("not a quantity"), "{err}");
            // Not the database's own voice: a CHECK failure names `quantity >= 0` and a
            // constraint the reader has no way to act on.
            assert!(!err.contains("CHECK"), "{err}");
        }

        let (rows, qty): (i64, i64) = conn
            .query_row(
                "SELECT count(*), quantity FROM collection_entries",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((rows, qty), (1, 3), "a refused write changes nothing");
    }

    /// The grain compares `grading` as raw text, so the same slab written with its keys in
    /// a different order — a different JSON serialiser, a hand-built string, a map that
    /// iterates however it likes — would fork one physical card into a second row, silently,
    /// with no constraint anywhere to catch it. Canonicalising at this boundary is what
    /// makes that impossible rather than merely discouraged.
    #[test]
    fn the_same_slab_written_two_ways_is_one_row() {
        let conn = seeded();
        let graded = |grading: &str| {
            add_entry(
                &conn,
                &EntryInput {
                    grading: Some(grading.to_owned()),
                    ..input("bolt-lea", "nonfoil", 1)
                },
            )
        };

        let first = graded(r#"{"company":"PSA","grade":10,"cert":"12345678"}"#).unwrap();
        // Keys reordered, the grade as a string rather than a number, and whitespace: one
        // slab, described three ways it might genuinely arrive.
        let second = graded(r#"{ "cert": "12345678", "grade": "10", "company": "PSA" }"#).unwrap();
        assert_eq!(first.id, second.id, "the same slab is the same row");
        assert_eq!(second.quantity, 2);

        // An absent cert and an explicit null are also one slab — `skip_serializing_if`.
        let bare = graded(r#"{"company":"PSA","grade":10}"#).unwrap();
        let null_cert = graded(r#"{"grade":10,"cert":null,"company":"PSA"}"#).unwrap();
        assert_eq!(bare.id, null_cert.id);
        assert_ne!(
            bare.id, first.id,
            "a certified slab is not an uncertified one"
        );

        // Stored canonically, in declaration order, whatever order it arrived in.
        let stored: Vec<String> = conn
            .prepare("SELECT grading FROM collection_entries ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            stored,
            vec![
                r#"{"company":"PSA","grade":"10","cert":"12345678"}"#.to_owned(),
                r#"{"company":"PSA","grade":"10"}"#.to_owned(),
            ]
        );

        // A grader is not a company name away from being the same slab, either.
        graded(r#"{"company":"CGC","grade":10}"#).unwrap();
        let rows: i64 = conn
            .query_row("SELECT count(*) FROM collection_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 3);
    }

    /// A grading the struct cannot account for is refused in a sentence naming the shape,
    /// rather than by the table's `json_valid` CHECK (which lets `{"nonsense":1}` straight
    /// through) or by nothing at all. An unknown key is an error and not a silent drop:
    /// canonicalising away something the user typed is worse than saying it does not belong.
    #[test]
    fn a_grading_that_is_not_a_grading_is_refused_with_a_sentence() {
        let conn = seeded();
        for bad in [
            "not json at all",
            r#"{"company":"PSA"}"#,
            r#"{"grade":10}"#,
            r#"{"company":"PSA","grade":10,"subgrades":{"centering":9}}"#,
            r#"["PSA", 10]"#,
        ] {
            let err = add_entry(
                &conn,
                &EntryInput {
                    grading: Some(bad.to_owned()),
                    ..input("bolt-lea", "nonfoil", 1)
                },
            )
            .unwrap_err();
            assert!(err.contains("is not a grading"), "{bad}: {err}");
            assert!(err.contains("company"), "{bad}: {err}");
        }
        // The same guard on the edit path, which is the one that can fork an existing row.
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        let err = update_entry(
            &conn,
            added.id,
            &EntryPatch {
                grading: Some("{}".into()),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(err.contains("is not a grading"), "{err}");

        // Nothing but the one legitimate add landed.
        let rows: i64 = conn
            .query_row("SELECT count(*) FROM collection_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 1);
    }

    /// **A malformed `tags` is refused in words, not reported as a row that is gone.**
    ///
    /// [`PATCH_SQL`]'s `OR IGNORE` from the other end: the column carries
    /// `CHECK (json_valid(tags))`, an ignored CHECK failure updates nothing, and "nothing was
    /// updated" is exactly what [`update_entry`] then reads as either a grain collision or a
    /// missing row. With nothing standing in front of it the reader was told the entry was not
    /// there any more — about the row this test reads back, unchanged, on the next line.
    #[test]
    fn an_edit_with_malformed_tags_says_so_rather_than_calling_the_row_gone() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();

        let err = update_entry(
            &conn,
            added.id,
            &EntryPatch {
                tags: Some("cube, trade".into()),
                ..Default::default()
            },
        )
        .unwrap_err();

        assert!(err.contains("is not a tag list"), "{err}");
        assert!(
            !err.contains(GONE),
            "a row that is there must not be reported as deleted: {err}"
        );
        // And nothing was written on the way to the refusal — the guard runs before the
        // transaction, so there is no half-applied patch to roll back.
        let (quantity, tags): (i64, String) = conn
            .query_row(
                "SELECT quantity, tags FROM collection_entries WHERE id = ?1",
                params![added.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((quantity, tags.as_str()), (2, "[]"));
    }

    /// A tradelist bigger than the pile it is drawn from is not a promise anyone can keep.
    /// `set_quantity` and `update_entry` clamp already; the importer is the caller that will
    /// send one to `add_entry`, on the insert and on the fold alike.
    #[test]
    fn a_tradelist_can_never_be_larger_than_the_pile_it_comes_from() {
        let conn = seeded();
        let over = |quantity: i64, tradelist: i64| {
            add_entry(
                &conn,
                &EntryInput {
                    tradelist_quantity: tradelist,
                    ..input("bolt-lea", "nonfoil", quantity)
                },
            )
            .unwrap()
        };

        over(2, 5);
        let clamped: i64 = conn
            .query_row(
                "SELECT tradelist_quantity FROM collection_entries",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(clamped, 2, "the insert clamps");

        // The fold: 2 + 1 copies against 2 + 4 offered.
        over(1, 4);
        let (qty, tradelist): (i64, i64) = conn
            .query_row(
                "SELECT quantity, tradelist_quantity FROM collection_entries",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((qty, tradelist), (3, 3), "the fold clamps too");

        let err = add_entry(
            &conn,
            &EntryInput {
                tradelist_quantity: -1,
                ..input("bolt-lea", "nonfoil", 1)
            },
        )
        .unwrap_err();
        assert!(err.contains("not a quantity"), "{err}");
    }

    /// Editing a row onto a grain that already exists used to be the one edit that could not
    /// just be applied — it answered "You already have an entry for that printing at that finish
    /// and condition — change its quantity instead", which named the way out and left the reader
    /// to walk it. It folds now, and that sentence is deleted rather than left standing beside a
    /// state nothing can reach: a user-facing message for an impossible case is a half-deleted
    /// rule, and the next reader of `friendly()` would have had to work out which half.
    ///
    /// This is [`an_edit_onto_a_taken_grain_merges_instead_of_refusing`] through the *finish*
    /// rather than the condition, which is worth keeping: `finish` and `condition` are different
    /// terms of the grain reached by different holes of the same statement, and the patch here
    /// also carries a non-grain field — proving it lands on the folding row before it goes,
    /// rather than being dropped along with it.
    #[test]
    fn editing_a_row_onto_an_existing_grain_folds_the_two_together() {
        let conn = seeded();
        let nonfoil = add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();
        let foil = add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();

        let change = update_entry(
            &conn,
            nonfoil.id,
            &EntryPatch {
                finish: Some("foil".into()),
                quantity: Some(4),
                notes: Some("the good one".into()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(change.id, foil.id, "the answer names the surviving row");
        assert_eq!(
            change.quantity, 5,
            "the quantity the reader typed is what folded, not the one the row had"
        );
        assert_eq!(entry_count(&conn), 1);
        let notes: Option<String> = conn
            .query_row(
                "SELECT notes FROM collection_entries WHERE id = ?1",
                params![foil.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            notes.as_deref(),
            Some("the good one"),
            "the survivor had no note of its own, so it takes the folded row's"
        );
    }

    /// Issue #1124: the fold keeps the survivor's own price and never moves tags — right for a
    /// fold nobody typed, wrong for this one. The reader changed LP to NM, tagged it and typed a
    /// new price in one press; an NM row with a price, tags and a note of its own was already
    /// there. What the reader typed wins; what they did not type stays the survivor's.
    #[test]
    fn an_edit_that_folds_keeps_the_tags_and_price_the_reader_typed() {
        let conn = seeded();
        let nm = add_entry(
            &conn,
            &EntryInput {
                condition: Some("NM".into()),
                purchase_price: Some(3.0),
                purchase_currency: Some("EUR".into()),
                tags: Some(r#"["binder"]"#.into()),
                notes: Some("from the box".into()),
                acquisition_source: Some("Local shop".into()),
                ..input("bolt-lea", "nonfoil", 2)
            },
        )
        .unwrap();
        let lp = add_entry(
            &conn,
            &EntryInput {
                condition: Some("LP".into()),
                ..input("bolt-lea", "nonfoil", 1)
            },
        )
        .unwrap();

        let change = update_entry(
            &conn,
            lp.id,
            &EntryPatch {
                condition: Some("NM".into()),
                tags: Some(r#"["cube"]"#.into()),
                purchase_price: Some(9.5),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(change.id, nm.id);
        assert_eq!(change.quantity, 3, "the quantities still sum");
        assert_eq!(entry_count(&conn), 1);
        let text = |column: &str| -> Option<String> {
            conn.query_row(
                &format!("SELECT {column} FROM collection_entries WHERE id = ?1"),
                params![nm.id],
                |r| r.get(0),
            )
            .unwrap()
        };
        let price: Option<f64> = conn
            .query_row(
                "SELECT purchase_price FROM collection_entries WHERE id = ?1",
                params![nm.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            text("tags").as_deref(),
            Some(r#"["cube"]"#),
            "the typed tags win"
        );
        assert_eq!(price, Some(9.5), "the typed price wins");
        assert_eq!(
            text("purchase_currency").as_deref(),
            Some("EUR"),
            "an untyped field stays the survivor's"
        );
        assert_eq!(text("notes").as_deref(), Some("from the box"));
        assert_eq!(text("acquisition_source").as_deref(), Some("Local shop"));
    }

    /// `packages/ui/lib/ipc.ts` mirrors this by hand and nothing checks that the two still agree.
    #[test]
    fn entry_change_json_uses_the_camel_case_names_the_frontend_expects() {
        let value = serde_json::to_value(EntryChange {
            id: 7,
            quantity: 3,
            removed: false,
        })
        .unwrap();
        assert_eq!(
            value,
            serde_json::json!({"id": 7, "quantity": 3, "removed": false})
        );
    }

    /// `invoke` matches argument names, and the payload the popup sends omits every field
    /// it has no value for — so every one of them has to have a default.
    #[test]
    fn a_partial_camel_case_payload_deserialises_into_a_usable_entry() {
        let input: EntryInput =
            serde_json::from_str(r#"{"cardId":"bolt-lea","finish":"foil","quantity":2}"#).unwrap();
        assert_eq!(input.card_id, "bolt-lea");
        assert_eq!(input.condition, None, "absent means the default, NONE");
        assert!(!input.altered && !input.signed && !input.proxy && !input.misprint);

        let conn = seeded();
        let change = add_entry(&conn, &input).unwrap();
        let condition: String = conn
            .query_row(
                "SELECT condition FROM collection_entries WHERE id = ?1",
                [change.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(condition, DEFAULT_CONDITION);
    }

    /// Every field of the add payload, under the exact name the frontend sends.
    ///
    /// This is the one contract nothing else can catch. `#[serde(default)]` means an
    /// unrecognised key is silently ignored, so a name that does not match — a `serialNo`
    /// for a `serialNumber`, a `rename_all` lost in a refactor — is not an error anywhere:
    /// it is a **dropped grain column**, and the card the user marked as serialised folds
    /// into the row of the one they did not. `packages/ui/lib/ipc.ts` mirrors these by hand.
    ///
    /// Two things give it teeth. Every value is non-default, so a field that quietly failed
    /// to arrive reads as its default and fails a line below. And the result is
    /// *destructured without a `..`*, so a field added to `EntryInput` and never mirrored on
    /// the wire fails to compile here rather than defaulting silently for the rest of time.
    #[test]
    fn every_entry_input_field_arrives_under_the_name_the_frontend_sends() {
        let payload = serde_json::json!({
            "cardId": "bolt-jp",
            "finish": "etched",
            "condition": "MP",
            "conditionOriginal": "GD",
            "quantity": 4,
            "tradelistQuantity": 2,
            "purchasePrice": 12.5,
            "purchaseCurrency": "USD",
            "acquiredAt": "2020-05-01",
            "acquisitionSource": "Local shop",
            "serialNumber": "042/500",
            "altered": true,
            "signed": true,
            "proxy": true,
            "misprint": true,
            "grading": r#"{"company":"PSA","grade":10}"#,
            "tags": r#"["cube"]"#,
            "notes": "the good one",
            "folderId": 3
        });
        let EntryInput {
            card_id,
            finish,
            condition,
            condition_original,
            quantity,
            tradelist_quantity,
            purchase_price,
            purchase_currency,
            acquired_at,
            acquisition_source,
            serial_number,
            altered,
            signed,
            proxy,
            misprint,
            grading,
            tags,
            notes,
            folder_id,
        } = serde_json::from_value(payload).unwrap();

        assert_eq!(card_id, "bolt-jp");
        assert_eq!(finish, "etched");
        assert_eq!(condition.as_deref(), Some("MP"));
        assert_eq!(condition_original.as_deref(), Some("GD"));
        assert_eq!(quantity, 4);
        assert_eq!(tradelist_quantity, 2);
        assert_eq!(purchase_price, Some(12.5));
        assert_eq!(purchase_currency.as_deref(), Some("USD"));
        assert_eq!(acquired_at.as_deref(), Some("2020-05-01"));
        assert_eq!(acquisition_source.as_deref(), Some("Local shop"));
        assert_eq!(serial_number.as_deref(), Some("042/500"));
        assert!(altered && signed && proxy && misprint);
        assert_eq!(grading.as_deref(), Some(r#"{"company":"PSA","grade":10}"#));
        assert_eq!(tags.as_deref(), Some(r#"["cube"]"#));
        assert_eq!(notes.as_deref(), Some("the good one"));
        // The field the card menu sends on "Add to -> Collection -> <binder>". It is part of
        // the grain, so a name that does not match here is not a cosmetic miss: the add lands
        // at the root, folds into whatever is already there, and reports success.
        assert_eq!(folder_id, Some(3));
    }

    /// The edit payload, pinned exactly as the add payload is and for a sharper reason: a
    /// name that does not match here is a **silent no-op edit**. `coalesce(?n, column)`
    /// reads the resulting `None` as "leave it", so the write succeeds, the command answers
    /// `Ok`, the form closes — and nothing changed.
    #[test]
    fn every_entry_patch_field_arrives_under_the_name_the_frontend_sends() {
        let payload = serde_json::json!({
            "finish": "etched",
            "condition": "MP",
            "conditionOriginal": "GD",
            "quantity": 4,
            "tradelistQuantity": 2,
            "purchasePrice": 12.5,
            "purchaseCurrency": "USD",
            "acquiredAt": "2020-05-01",
            "acquisitionSource": "Local shop",
            "serialNumber": "042/500",
            "altered": true,
            "signed": true,
            "proxy": true,
            "misprint": true,
            "grading": r#"{"company":"PSA","grade":10}"#,
            "tags": r#"["cube"]"#,
            "notes": "the good one"
        });
        let EntryPatch {
            finish,
            condition,
            condition_original,
            quantity,
            tradelist_quantity,
            purchase_price,
            purchase_currency,
            acquired_at,
            acquisition_source,
            serial_number,
            altered,
            signed,
            proxy,
            misprint,
            grading,
            tags,
            notes,
        } = serde_json::from_value(payload).unwrap();

        assert_eq!(finish.as_deref(), Some("etched"));
        assert_eq!(condition.as_deref(), Some("MP"));
        assert_eq!(condition_original.as_deref(), Some("GD"));
        assert_eq!(quantity, Some(4));
        assert_eq!(tradelist_quantity, Some(2));
        assert_eq!(purchase_price, Some(12.5));
        assert_eq!(purchase_currency.as_deref(), Some("USD"));
        assert_eq!(acquired_at.as_deref(), Some("2020-05-01"));
        assert_eq!(acquisition_source.as_deref(), Some("Local shop"));
        assert_eq!(serial_number.as_deref(), Some("042/500"));
        assert_eq!(
            (altered, signed, proxy, misprint),
            (Some(true), Some(true), Some(true), Some(true))
        );
        assert_eq!(grading.as_deref(), Some(r#"{"company":"PSA","grade":10}"#));
        assert_eq!(tags.as_deref(), Some(r#"["cube"]"#));
        assert_eq!(notes.as_deref(), Some("the good one"));
    }

    /// Every one of those names has to reach a *column*, not just a struct field. The patch
    /// is applied whole and read back, so a field parsed correctly and then dropped from the
    /// `UPDATE` — the way `condition_original` was — fails here.
    #[test]
    fn a_whole_patch_reaches_every_column_it_names() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();
        update_entry(
            &conn,
            added.id,
            &EntryPatch {
                finish: Some("etched".into()),
                condition: Some("MP".into()),
                condition_original: Some("GD".into()),
                quantity: Some(4),
                tradelist_quantity: Some(2),
                purchase_price: Some(12.5),
                purchase_currency: Some("USD".into()),
                acquired_at: Some("2020-05-01".into()),
                acquisition_source: Some("Local shop".into()),
                serial_number: Some("042/500".into()),
                altered: Some(true),
                signed: Some(true),
                proxy: Some(true),
                misprint: Some(true),
                grading: Some(r#"{"company":"PSA","grade":10}"#.into()),
                tags: Some(r#"["cube"]"#.into()),
                notes: Some("the good one".into()),
            },
        )
        .unwrap();

        let row: (
            String,
            String,
            String,
            i64,
            i64,
            f64,
            String,
            String,
            String,
            String,
        ) = conn
            .query_row(
                "SELECT finish, condition, condition_original, quantity, tradelist_quantity,
                        purchase_price, purchase_currency, acquired_at, acquisition_source,
                        serial_number
                 FROM collection_entries",
                [],
                |r| {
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
                    ))
                },
            )
            .unwrap();
        assert_eq!(
            row,
            (
                "etched".to_owned(),
                "MP".to_owned(),
                "GD".to_owned(),
                4,
                2,
                12.5,
                "USD".to_owned(),
                "2020-05-01".to_owned(),
                "Local shop".to_owned(),
                "042/500".to_owned()
            )
        );
        let (altered, signed, proxy, misprint, grading, tags, notes): (
            bool,
            bool,
            bool,
            bool,
            String,
            String,
            String,
        ) = conn
            .query_row(
                "SELECT altered, signed, proxy, misprint, grading, tags, notes
                 FROM collection_entries",
                [],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                    ))
                },
            )
            .unwrap();
        assert!(altered && signed && proxy && misprint);
        // Canonicalised on the way in, here as everywhere else.
        assert_eq!(grading, r#"{"company":"PSA","grade":"10"}"#);
        assert_eq!(tags, r#"["cube"]"#);
        assert_eq!(notes, "the good one");
    }

    /// Money, per finish, out of the blob. The fixture is built so that using `price_usd`
    /// — the derived fallback chain — instead would give a *different, higher* number:
    /// the Alpha printing has no foil price at all, and `price_usd` would fall through to
    /// the nonfoil one and quietly value a foil that does not exist at $400.
    #[test]
    fn value_is_summed_per_finish_from_the_prices_blob() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap(); // 2 × 400.50
        add_entry(&conn, &input("bolt-jp", "foil", 3)).unwrap(); //     3 × 90.00
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap(); //  1 × 12.00

        let s = summarise(&conn, &CollectionQuery::default()).unwrap();

        assert_eq!(s.total_cards, 6);
        assert_eq!(s.unique_cards, 2, "two printings, three rows");
        assert_eq!(s.entries, 3);
        assert!(
            (s.value - (2.0 * 400.50 + 3.0 * 90.00 + 12.00)).abs() < 0.005,
            "got {}",
            s.value
        );
        assert_eq!(s.unpriced, 0);

        // The same rows on Cardmarket: the Japanese printing has no EUR price of any kind, so
        // those four cards are counted as unpriced rather than valued at their dollar figure.
        let s = summarise(&conn, &on(crate::sorting::Marketplace::Cardmarket)).unwrap();
        assert!((s.value - 2.0 * 320.00).abs() < 0.005, "got {}", s.value);
        assert_eq!(s.unpriced, 4);
    }

    /// `eur_etched` is documented and **does not exist in the data**. An etched card is
    /// therefore unpriced on Cardmarket — never priced at the nonfoil rate, which is what a
    /// naive `coalesce` chain would do.
    #[test]
    fn an_etched_card_has_no_cardmarket_price_at_all() {
        let conn = seeded();
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                finishes,prices,raw)
             VALUES ('bolt-etch','o1','Lightning Bolt','sld','1','en','normal',
                '[\"etched\"]','{\"usd\":\"5.00\",\"usd_etched\":\"25.00\",\"eur\":\"4.00\"}','{}')",
            [],
        )
        .unwrap();
        add_entry(&conn, &input("bolt-etch", "etched", 2)).unwrap();

        let s = summarise(&conn, &CollectionQuery::default()).unwrap();
        assert!((s.value - 50.00).abs() < 0.005, "got {}", s.value);

        let s = summarise(&conn, &on(crate::sorting::Marketplace::Cardmarket)).unwrap();
        assert_eq!(s.value, 0.0, "there is no eur_etched key in the data");
        assert_eq!(s.unpriced, 2);
    }

    /// **The ungraded pile sorts to the end of the scale, and the dropdowns open on it — the two
    /// orders disagree on purpose.** [`CONDITIONS`] leads with `NONE` because it is the default a
    /// `<select>` opens on; this sort ends with it because a card nobody has graded is not the
    /// worst-conditioned card in the binder, it is a card that is not on the scale at all.
    ///
    /// The rows are added worst-first, so a sort that did nothing would fail rather than pass by
    /// accident on insertion order. And the assertion is the whole list rather than `NONE`'s
    /// position alone: the `CASE` is one expression, and a rung mis-numbered anywhere in it
    /// reorders two grades a reader *did* state.
    #[test]
    fn the_finish_sort_puts_the_ungraded_pile_after_dmg() {
        let conn = seeded();
        for c in ["DMG", "NONE", "HP", "MP", "LP", "NM"] {
            add_entry(
                &conn,
                &EntryInput {
                    condition: Some(c.to_owned()),
                    ..input("bolt-lea", "nonfoil", 1)
                },
            )
            .unwrap();
        }

        let graded = |dir: &str| -> Vec<String> {
            list_entries(
                &conn,
                &CollectionQuery {
                    sort: Some(vec![term("finish", dir)]),
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
            .items
            .into_iter()
            .map(|r| r.condition)
            .collect()
        };

        assert_eq!(graded("asc"), ["NM", "LP", "MP", "HP", "DMG", "NONE"]);
        assert_eq!(graded("desc"), ["NONE", "DMG", "HP", "MP", "LP", "NM"]);
    }

    /// Collector numbers are TEXT and ~9% of them are not numeric. A plain string sort puts
    /// `100` before `2`; this is the sort a printed binder is in.
    #[test]
    fn the_set_sort_orders_collector_numbers_naturally() {
        let conn = seeded();
        for (id, cn) in [
            ("c-100", "100"),
            ("c-2", "2"),
            ("c-9", "9"),
            ("c-741z", "741z"),
            ("c-star", "1★"),
            ("c-a", "A-123"),
        ] {
            conn.execute(
                "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,raw)
                 VALUES (?1,'o9','Filler','tst',?2,'en','normal','{}')",
                rusqlite::params![id, cn],
            )
            .unwrap();
            add_entry(&conn, &input(id, "nonfoil", 1)).unwrap();
        }

        let page = list_entries(
            &conn,
            &CollectionQuery {
                sort: Some(vec![term("set", "asc")]),
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        let numbers: Vec<&str> = page
            .items
            .iter()
            .filter(|r| r.set_code == "tst")
            .map(|r| r.collector_number.as_str())
            .collect();
        assert_eq!(numbers, ["A-123", "1★", "2", "9", "100", "741z"]);
    }

    /// The card filters are the *same* filters the search view uses — that is what
    /// `filters.rs` is for — and the entry filters AND with them.
    #[test]
    fn the_card_filters_and_the_entry_filters_combine() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();

        let by_set = list_entries(
            &conn,
            &CollectionQuery {
                cards: crate::filters::CardFilters {
                    sets: Some(vec!["lea".into()]),
                    ..Default::default()
                },
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(by_set.total, 1);
        assert_eq!(by_set.items[0].set_code, "lea");

        let foils = list_entries(
            &conn,
            &CollectionQuery {
                finishes: Some(vec!["foil".into()]),
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(foils.total, 1);
        assert_eq!(foils.items[0].finish, "foil");

        let neither = list_entries(
            &conn,
            &CollectionQuery {
                cards: crate::filters::CardFilters {
                    sets: Some(vec!["lea".into()]),
                    ..Default::default()
                },
                finishes: Some(vec!["foil".into()]),
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(neither.total, 0, "the filters AND, they do not OR");
    }

    /// A healthy entry's `oracleId` answers the card it names — the fact
    /// `card/cardMenu.tsx`'s "View all printings" needs, and the one `CollectionRow` never
    /// carried before this. `seeded()`'s `bolt-lea` is `oracle_id = 'o1'`.
    #[test]
    fn a_healthy_entrys_oracle_id_answers_the_card_it_names() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();

        let page = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].oracle_id.as_deref(), Some("o1"));
    }

    /// A row whose printing has left the card database still lists, still counts, and
    /// still says which card it is — from the columns denormalised at write time. This is
    /// the payoff for spec §6's insurance, and the reason the join is a LEFT JOIN.
    #[test]
    fn an_orphaned_entry_still_lists_with_its_denormalised_printing() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        conn.execute("DELETE FROM cards WHERE id = 'bolt-lea'", [])
            .unwrap();

        let page = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(page.total, 1);
        let row = &page.items[0];
        assert_eq!(row.name, None, "there is no card row to name it");
        assert_eq!(
            (row.set_code.as_str(), row.collector_number.as_str()),
            ("lea", "161")
        );
        assert_eq!(row.unit_price, None, "and no price either — not zero");
        // The distinction the card menu's null-oracle arm draws: an orphan's `oracleId` is
        // `None` for the honest reason (no live row is ever null — 0 of 116,590), never
        // because this DTO happened not to carry the column.
        assert_eq!(
            row.oracle_id, None,
            "there is no card row to answer it either"
        );
        let s = summarise(&conn, &CollectionQuery::default()).unwrap();
        assert_eq!(s.total_cards, 2, "the cards are still owned");
        assert_eq!(s.unpriced, 2);
    }

    /// **A `nonfoil` copy of a printing not sold in nonfoil is priced at the finish it is**
    /// (issue #983).
    ///
    /// A surge-foil-only printing holds a `nonfoil` entry — the finish an import or an add files
    /// when nobody chose one, and nothing polices it against `cards.finishes` — and was drawn as
    /// an em dash beside a printings list quoting it at $47.97. A finish somebody *named* keeps
    /// its rule: a `foil` copy of nonfoil-only `bolt-lea` stays unpriced rather than taking the
    /// nonfoil rate, and so does `card-1`'s foil, sold but quoted only nonfoil.
    #[test]
    fn a_nonfoil_copy_of_a_printing_not_sold_in_nonfoil_is_priced_at_the_finish_it_is() {
        let conn = seeded();
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                rarity,finishes,prices,raw)
             VALUES ('palantir-hoc','o3','Palantir of Orthanc','hoc','85','en','normal',
                'mythic','[\"foil\"]','{\"usd\":null,\"usd_foil\":\"47.97\"}','{}')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                rarity,finishes,prices,raw)
             VALUES ('sol-etched','o4','Sol Ring','cmm','400','en','normal','uncommon',
                '[\"etched\"]','{\"usd\":null,\"usd_etched\":\"5.00\"}','{}')",
            [],
        )
        .unwrap();
        add_entry(&conn, &input("palantir-hoc", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("sol-etched", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-lea", "foil", 1)).unwrap();
        add_entry(&conn, &input("card-1", "foil", 1)).unwrap();

        let page = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        let price_of = |id: &str| {
            page.items
                .iter()
                .find(|r| r.card_id == id)
                .map(|r| r.unit_price)
                .unwrap()
        };
        assert_eq!(
            price_of("palantir-hoc"),
            Some(47.97),
            "a nonfoil copy of a foil-only printing is the foil"
        );
        assert_eq!(
            price_of("sol-etched"),
            Some(5.00),
            "and of an etched-only printing, the etched"
        );
        assert_eq!(
            price_of("bolt-lea"),
            None,
            "a named finish the printing lacks is still unpriced — never the nonfoil rate"
        );
        assert_eq!(
            price_of("card-1"),
            None,
            "a sold finish nobody quotes is still unpriced — never the nonfoil rate"
        );

        let s = summarise(&conn, &CollectionQuery::default()).unwrap();
        assert!((s.value - 52.97).abs() < 1e-9, "{}", s.value);
        assert_eq!(s.unpriced, 2);
    }

    /// **The zero-quantity ruling, reversed — and what the reversal costs.**
    ///
    /// This test replaces `a_row_emptied_to_zero_still_lists_and_is_still_a_printing_the_
    /// collection_knows`, which fenced the opposite rule and named three "tidy-ups" that
    /// would have broken it: a `WHERE e.quantity > 0` bolted onto [`scope`], a `count(*)` in
    /// place of `sum(e.quantity)`, and a `unique_cards` narrowed to what is held today. Those
    /// three are no longer traps — a row at zero cannot reach a reader through this module at
    /// all — and the test that guarded them is gone rather than quietly deleted, because the
    /// decision it recorded was deliberate and has been deliberately reversed.
    ///
    /// **What the reversal costs is the whole of what the old rule was preserving**: the row's
    /// `condition`, its `condition_original`, the purchase price and currency, `acquired_at`,
    /// the acquisition source, the notes and the tags all go with it. A reader who trades a
    /// playset away and buys it back next year retypes every one of them. That was the
    /// argument for keeping the row, it is still true, and it was weighed and overruled: a
    /// collection is what the reader *has*, a row saying they have none of something is a row
    /// that says nothing, and every list, count and total in the app had to carry a special
    /// case to describe it. [`remove_entry`] is no longer the only door out.
    ///
    /// `CHECK (quantity >= 0)` stays on the column, and that is not a leftover: the guard is
    /// the command, and an intermediate zero inside a transaction — [`commit_import`]'s `set`
    /// mode writes one before deleting it — is still legal SQL.
    #[test]
    fn a_quantity_taken_to_zero_removes_the_row() {
        let conn = seeded();
        let lea = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 3)).unwrap();

        let before = summarise(&conn, &CollectionQuery::default()).unwrap();
        assert_eq!(
            (before.total_cards, before.unique_cards, before.entries),
            (5, 2, 2)
        );

        let change = set_quantity(&conn, lea.id, 0).unwrap();

        assert!(change.removed, "no copies means the reader does not own it");
        assert_eq!(change.quantity, 0);
        let left: i64 = conn
            .query_row(
                "SELECT count(*) FROM collection_entries WHERE id = ?1",
                params![lea.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0, "and the row itself is gone, story and all");

        let page = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(page.total, 1, "the emptied row is not a row");
        assert!(page.items.iter().all(|r| r.id != lea.id));

        // Every aggregate follows the row out rather than describing it — which is the half
        // of the old ruling that needed three separate assertions and now needs none.
        let after = summarise(&conn, &CollectionQuery::default()).unwrap();
        assert_eq!(after.total_cards, 3, "the two Alpha copies are gone");
        assert_eq!(after.unique_cards, 1, "and so is the printing they were");
        assert_eq!(after.entries, 1);
        assert!(
            (after.value - 3.0 * 90.00).abs() < 0.005,
            "got {}",
            after.value
        );
    }

    /// **An edit that lands on a grain the collection already holds folds into it.**
    ///
    /// Until schema v24 this answered a refusal — "You already have an entry for that printing
    /// at that finish and condition" — and the reader was told to go and edit the other row
    /// themselves. `collection_folders::set_entry_folder` already merges rather than refusing
    /// when a card is filed into a folder that holds its printing, and an edit is the same
    /// fact from the other side: the reader has said these two rows are one row. The quantities
    /// sum, the source goes, and the answer names the row that survived — which is *not* the
    /// id the caller passed in, and is exactly why [`EntryChange`] carries an `id` at all.
    #[test]
    fn an_edit_onto_a_taken_grain_merges_instead_of_refusing() {
        let conn = seeded();
        // **Stated, and it has to be.** This read `add_entry(&input(…))` and patched the other
        // row to `"NM"`, which worked only because `"NM"` was what an *unstated* grade became —
        // an assertion resting on `DEFAULT_CONDITION` without ever naming it. Schema v35 moved
        // that default to `CONDITION_NOT_SET`, the patch stopped landing on the row it was aimed
        // at, and the merge this test is about simply did not happen. Neither grade here is the
        // default, so neither may arrive by way of one.
        let a = add_entry(
            &conn,
            &EntryInput {
                condition: Some("NM".into()),
                ..input("bolt-lea", "nonfoil", 2)
            },
        )
        .unwrap();
        let b = add_entry(
            &conn,
            &EntryInput {
                condition: Some("LP".into()),
                ..input("bolt-lea", "nonfoil", 1)
            },
        )
        .unwrap();
        assert_ne!(a.id, b.id, "two conditions are two rows");

        let change = update_entry(
            &conn,
            b.id,
            &EntryPatch {
                condition: Some("NM".into()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(change.id, a.id, "the answer names the surviving row");
        assert_eq!(change.quantity, 3, "and the quantities sum");
        assert_eq!(entry_count(&conn), 1, "the edited row folded away");
        assert_eq!(quantity_of(&conn, "bolt-lea", "nonfoil"), 3);
    }

    /// The set filter is the one card filter whose value the *entry* also carries, and it has
    /// to read through to it. The list shows an orphan under the set code denormalised at
    /// write time; a filter that then hid that row would be contradicting the column printed
    /// beside it — the reader clicks `lea` on a row that says `lea` and it disappears.
    ///
    /// The other half is the part that keeps this honest: `rarity` (and format, colours, mana
    /// value) is a claim only a card row can answer, so the orphan still fails it. There is
    /// nowhere to read it from, and inventing an answer would be a claim about a printing
    /// that is gone.
    #[test]
    fn an_orphan_still_matches_the_set_it_is_recorded_under_but_not_a_card_only_filter() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();
        // The surviving printing is Modern-legal, so the format filter below is a filter
        // that finds something — otherwise "the orphan is not in the list" would be true of
        // an empty list and would prove nothing. Both columns, the way a synced row carries
        // them, so the assertion holds whichever of the two the filter reads.
        conn.execute(
            "UPDATE cards SET legalities = '{\"modern\":\"legal\"}', legal_mask = ?1
             WHERE id = 'bolt-jp'",
            [crate::legalities::bit("modern").unwrap() as i64],
        )
        .unwrap();
        conn.execute("DELETE FROM cards WHERE id = 'bolt-lea'", [])
            .unwrap();

        let filtered = |cards: crate::filters::CardFilters| {
            list_entries(
                &conn,
                &CollectionQuery {
                    cards,
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
        };
        let by_sets = |code: &str| {
            filtered(crate::filters::CardFilters {
                sets: Some(vec![code.to_owned()]),
                ..Default::default()
            })
        };

        let lea = by_sets("lea");
        assert_eq!(
            lea.total, 1,
            "the list shows this row as `lea`, so filtering to `lea` has to find it"
        );
        assert_eq!(lea.items[0].card_id, "bolt-lea");
        assert_eq!(
            by_sets("4ed").total,
            1,
            "and a row with a card still matches"
        );
        assert_eq!(by_sets("zzz").total, 0, "it is still a filter");

        // The single-set filter is the same claim and answers the same way.
        let single = filtered(crate::filters::CardFilters {
            set_code: Some("lea".into()),
            ..Default::default()
        });
        assert_eq!(single.total, 1);

        let commons = filtered(crate::filters::CardFilters {
            rarity: Some("common".into()),
            ..Default::default()
        });
        assert_eq!(commons.total, 1, "the orphan has no rarity to match");
        assert_eq!(commons.items[0].card_id, "bolt-jp");

        // Format is the same claim through a different column, and the reason it is spelled
        // out separately: the filter is `c.legal_mask & ? != 0`, and the LEFT JOIN gives an
        // orphan a NULL alias, so the test is `NULL & ?`, which is NULL — false, exactly as
        // `json_extract(NULL, …) IN (…)` was before the mask. An implementation reaching for
        // `coalesce(c.legal_mask, …)` or moving the column onto the entry would list a
        // printing that is gone as legal in a format nobody can check.
        let modern = filtered(crate::filters::CardFilters {
            format: Some("modern".into()),
            ..Default::default()
        });
        assert_eq!(modern.total, 1, "the orphan has no legalities to match");
        assert_eq!(modern.items[0].card_id, "bolt-jp");
    }

    /// The digital-printing rule the search applies does **not** apply here: the user owns
    /// what the user owns, and a paper-only predicate over a LEFT JOIN would also delete
    /// every orphan from the list, because `NULL = 1` is not true.
    #[test]
    fn the_collection_does_not_hide_rows_behind_the_paper_only_default() {
        let conn = seeded();
        conn.execute(
            "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                is_paper,digital,raw)
             VALUES ('bolt-mtgo','o1','Lightning Bolt','pmtg1','7','en','normal',0,1,'{}')",
            [],
        )
        .unwrap();
        add_entry(&conn, &input("bolt-mtgo", "nonfoil", 1)).unwrap();

        let page = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(page.total, 1);
    }

    /// Text is the one filter that is not a column comparison: it reaches `cards_fts`, and
    /// its parameter has to bind ahead of every card and entry predicate that follows it in
    /// the `WHERE`. A `?` bound one position out here would search the index for a set code.
    ///
    /// It is also the one filter that *narrows to rows that still have a card*, because
    /// "matches this rules text" is a claim only a card row can answer — and the last third
    /// of this test is why `scope` reaches the index through a subquery rather than through
    /// the join the search uses. Written as `JOIN cards_fts ON cards_fts.rowid = c.rowid`
    /// over this query's LEFT JOIN, FTS5's `xBestIndex` **drops** the rowid constraint when
    /// the value is NULL instead of failing it, and every orphaned row is returned by every
    /// text that matches anything at all.
    #[test]
    fn a_text_filter_matches_through_the_search_index_and_never_lists_an_orphan() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();
        // External-content FTS with no triggers: rows added after `migrate_single_file` are invisible
        // to the index until it is rebuilt.
        conn.execute_batch("INSERT INTO cards_fts(cards_fts) VALUES('rebuild');")
            .unwrap();

        let by_text = |text: &str, sets: Option<Vec<String>>| {
            list_entries(
                &conn,
                &CollectionQuery {
                    cards: crate::filters::CardFilters {
                        text: Some(text.to_owned()),
                        sets,
                        ..Default::default()
                    },
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
        };

        assert_eq!(by_text("light bol", None).total, 2, "both printings match");
        assert_eq!(by_text("counterspell", None).total, 0);
        // The MATCH parameter and the set list, in one statement: bound out of order, the
        // set code would be fed to `cards_fts` and this would be an FTS syntax error or a
        // silent zero.
        let narrowed = by_text("light bol", Some(vec!["lea".into()]));
        assert_eq!(narrowed.total, 1);
        assert_eq!(narrowed.items[0].set_code, "lea");

        // An orphan has no card row and therefore no rules text — the inner join is what
        // says so, and it is the one thing a text search is allowed to hide.
        conn.execute("DELETE FROM cards WHERE id = 'bolt-lea'", [])
            .unwrap();
        conn.execute_batch("INSERT INTO cards_fts(cards_fts) VALUES('rebuild');")
            .unwrap();
        assert_eq!(by_text("light bol", None).total, 1);
        let unfiltered = list_entries(
            &conn,
            &CollectionQuery {
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            unfiltered.total, 2,
            "and the list without one still has both"
        );
    }

    /// **The design's central bet, and this is the only thing that checks it.**
    ///
    /// All three card searches call one `push_card_filters` with the same `"c"` alias, so a
    /// predicate emitted there reaches `search_cards`, `collection_list` **and**
    /// `wishlist_list` in one edit and needs no new plumbing in two of them. Asserted
    /// end to end rather than by reading the call graph, because "the wishlist joins `cards`
    /// too" is the load-bearing half and it is not obvious from that file.
    ///
    /// **Both halves of the split are exercised**, because they travel in the same list and
    /// leave by different doors: `t:goblin` rides the FTS `MATCH` string
    /// (`filters::fts_match`) and `cmc>=3` is SQL out of `push_card_filters`. A regression in
    /// either is a filter that silently does nothing.
    ///
    /// **And an orphan fails both**, which is `push_card_filters`' documented rule inherited
    /// rather than a new one: `ghost-goblin` keeps its collection row and its wish after its
    /// printing leaves `cards`, both still *listed* — an orphan is flagged, never hidden — and
    /// neither answers a claim only a card row can make.
    #[test]
    fn one_predicate_list_narrows_all_three_card_searches_and_excludes_an_orphan() {
        let conn = seeded();
        conn.execute_batch(
            "UPDATE cards SET type_line = 'Instant', search_text = 'Lightning Bolt Instant',
                              cmc = 1.0 WHERE oracle_id = 'o1';
             UPDATE cards SET type_line = 'Creature — Goblin',
                              search_text = 'Test Card Creature Goblin', cmc = 3.0
                        WHERE id = 'card-1';
             INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                 rarity,type_line,search_text,cmc,raw)
             VALUES ('ghost-goblin','o3','Ghost Goblin','tst','2','en','normal','common',
                 'Creature — Goblin','Ghost Goblin Creature Goblin',3.0,'{}');
             INSERT INTO cards_fts(cards_fts) VALUES('rebuild');",
        )
        .unwrap();

        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("card-1", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("ghost-goblin", "nonfoil", 1)).unwrap();
        for card_id in ["bolt-lea", "card-1", "ghost-goblin"] {
            crate::wishlist::add_wish(
                &conn,
                &crate::wishlist::WishInput {
                    card_id: Some(card_id.to_owned()),
                    quantity: 1,
                    ..Default::default()
                },
            )
            .unwrap();
        }

        // The orphan: the entry and the wish stay, the printing goes. Both rows keep their
        // denormalised columns and are still listed by an unfiltered query below.
        conn.execute("DELETE FROM cards WHERE id = 'ghost-goblin'", [])
            .unwrap();
        conn.execute_batch("INSERT INTO cards_fts(cards_fts) VALUES('rebuild');")
            .unwrap();

        let goblin = || {
            vec![crate::filters::QueryPredicate {
                field: crate::filters::PredicateField::TypeLine,
                op: crate::filters::PredicateOp::Colon,
                value: "goblin".into(),
                negated: false,
                terms: Vec::new(),
            }]
        };
        let heavy = || {
            vec![crate::filters::QueryPredicate {
                field: crate::filters::PredicateField::Cmc,
                op: crate::filters::PredicateOp::Gte,
                value: "3".into(),
                negated: false,
                terms: Vec::new(),
            }]
        };

        let searched = |preds: Option<Vec<crate::filters::QueryPredicate>>| {
            crate::search::run_search(
                &conn,
                &crate::search::SearchRequest {
                    predicates: preds,
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
            .total
        };
        let filed = |preds: Option<Vec<crate::filters::QueryPredicate>>| {
            list_entries(
                &conn,
                &CollectionQuery {
                    cards: crate::filters::CardFilters {
                        predicates: preds,
                        ..Default::default()
                    },
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
            .total
        };
        let wished = |preds: Option<Vec<crate::filters::QueryPredicate>>| {
            crate::wishlist::list_wishes(
                &conn,
                &crate::wishlist::WishlistQuery {
                    cards: crate::filters::CardFilters {
                        predicates: preds,
                        ..Default::default()
                    },
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
            .total
        };

        // Unfiltered: the orphan is listed everywhere it has a row of its own, and is gone
        // from the search because the search *is* `cards`.
        assert_eq!(searched(None), 3, "bolt-lea, bolt-jp, card-1");
        assert_eq!(filed(None), 3);
        assert_eq!(wished(None), 3);

        // `t:goblin` — the FTS half, in all three.
        assert_eq!(searched(Some(goblin())), 1);
        assert_eq!(filed(Some(goblin())), 1, "the orphan answers no type line");
        assert_eq!(wished(Some(goblin())), 1, "nor does the orphaned wish");

        // `cmc>=3` — the SQL half, out of the one `push_card_filters` all three call.
        assert_eq!(searched(Some(heavy())), 1);
        assert_eq!(filed(Some(heavy())), 1, "the orphan has no mana value");
        assert_eq!(wished(Some(heavy())), 1);

        // And the wishlist's free text is still its own `LIKE` over the denormalised name,
        // which is what keeps an orphaned wish findable at all — the reason `fts_match` is
        // called there with `None` and never with `q.cards.text`.
        let by_name = crate::wishlist::list_wishes(
            &conn,
            &crate::wishlist::WishlistQuery {
                cards: crate::filters::CardFilters {
                    text: Some("Ghost".into()),
                    ..Default::default()
                },
                limit: 50,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(by_name.total, 1, "the orphaned wish still answers its name");
    }

    /// **Issue #1765: a tag typed at the top level narrows all three card searches.**
    ///
    /// `atag:"star trek"` in the wishlist's box answered nothing: the page folded the tag into
    /// the free text, which this list answers with a `LIKE` over the wish's own name. The boxes
    /// with no chip row now send a top-level tag as the `artTag`/`oracleTag` predicate a tag
    /// inside an `or` has always been, and this is the check that `push_card_filters` answers
    /// one standing alone, in every list that calls it, matched by name on `slug_norm` — any
    /// spelling Scryfall accepts, and nothing for a name no tag has.
    ///
    /// **An orphan fails a positive tag and survives a negated one**: `filters::tag_clause` is
    /// *false* rather than NULL for a row with no illustration or oracle id, so `-atag:` keeps
    /// it, as it keeps a printing nobody has tagged — `ghost-trek` is not a Star Trek wish once
    /// its printing has gone, and it is still on the list.
    #[test]
    fn a_top_level_tag_predicate_narrows_all_three_card_searches() {
        let conn = seeded();
        conn.execute_batch(
            "UPDATE cards SET illustration_id = 'ill-trek' WHERE id = 'card-1';
             UPDATE cards SET illustration_id = 'ill-bolt' WHERE id = 'bolt-lea';
             INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                 rarity,illustration_id,raw)
             VALUES ('ghost-trek','o3','Ghost Trek','tst','2','en','normal','common',
                 'ill-trek','{}');
             INSERT INTO art_tags (slug,id,label,slug_norm)
                 VALUES ('star-trek','a-1','Star Trek','startrek');
             INSERT INTO art_tag_illustrations (illustration_id,slug,weight)
                 VALUES ('ill-trek','star-trek','median');
             INSERT INTO oracle_tags (slug,label,id,slug_norm)
                 VALUES ('ramp','Ramp','o-1','ramp');
             INSERT INTO oracle_tag_cards (oracle_id,slug) VALUES ('o2','ramp');",
        )
        .unwrap();

        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("card-1", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("ghost-trek", "nonfoil", 1)).unwrap();
        for card_id in ["bolt-lea", "card-1", "ghost-trek"] {
            crate::wishlist::add_wish(
                &conn,
                &crate::wishlist::WishInput {
                    card_id: Some(card_id.to_owned()),
                    quantity: 1,
                    ..Default::default()
                },
            )
            .unwrap();
        }
        conn.execute("DELETE FROM cards WHERE id = 'ghost-trek'", [])
            .unwrap();

        let tag = |field, value: &str, negated| {
            Some(vec![crate::filters::QueryPredicate {
                field,
                op: crate::filters::PredicateOp::Colon,
                value: value.into(),
                negated,
                terms: Vec::new(),
            }])
        };
        let art =
            |value: &str, negated| tag(crate::filters::PredicateField::ArtTag, value, negated);
        let oracle =
            |value: &str, negated| tag(crate::filters::PredicateField::OracleTag, value, negated);

        let searched = |preds: Option<Vec<crate::filters::QueryPredicate>>| {
            crate::search::run_search(
                &conn,
                &crate::search::SearchRequest {
                    predicates: preds,
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
            .total
        };
        let filed = |preds: Option<Vec<crate::filters::QueryPredicate>>| {
            list_entries(
                &conn,
                &CollectionQuery {
                    cards: crate::filters::CardFilters {
                        predicates: preds,
                        ..Default::default()
                    },
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
            .total
        };
        let wished = |preds: Option<Vec<crate::filters::QueryPredicate>>| {
            crate::wishlist::list_wishes(
                &conn,
                &crate::wishlist::WishlistQuery {
                    cards: crate::filters::CardFilters {
                        predicates: preds,
                        ..Default::default()
                    },
                    limit: 50,
                    ..Default::default()
                },
            )
            .unwrap()
            .total
        };

        assert_eq!(searched(None), 3, "bolt-lea, bolt-jp, card-1");
        assert_eq!(filed(None), 3);
        assert_eq!(wished(None), 3);

        // The issue's own query, and two more spellings Scryfall folds onto the same tag.
        for spelling in ["star trek", "star-trek", "STARTREK"] {
            assert_eq!(searched(art(spelling, false)), 1, "{spelling}: card-1");
            assert_eq!(
                filed(art(spelling, false)),
                1,
                "{spelling}: the orphan has no art"
            );
            assert_eq!(
                wished(art(spelling, false)),
                1,
                "{spelling}: nor the orphaned wish"
            );
        }

        // `-atag:"star trek"`: bolt-jp has no illustration at all and is kept, as the orphan is.
        assert_eq!(searched(art("star trek", true)), 2, "bolt-lea, bolt-jp");
        assert_eq!(filed(art("star trek", true)), 2, "bolt-lea and the orphan");
        assert_eq!(
            wished(art("star trek", true)),
            2,
            "bolt-lea and the orphaned wish"
        );

        // The oracle side, keyed on the oracle id rather than the illustration.
        assert_eq!(searched(oracle("ramp", false)), 1);
        assert_eq!(filed(oracle("ramp", false)), 1);
        assert_eq!(wished(oracle("ramp", false)), 1);

        // A name no tag has is a narrowing that matches nothing — never a dropped term.
        assert_eq!(searched(art("star wars", false)), 0);
        assert_eq!(filed(art("star wars", false)), 0);
        assert_eq!(wished(art("star wars", false)), 0);
    }

    /// Every sort key is a *string interpolated into the statement*, so one that names a
    /// column or an alias the query does not have is a `prepare` error at run time — an
    /// empty list and an error dialog, not a differently-ordered one. `price` and `value`
    /// earn this on their own: both order by the `unit_price` **output alias**, not by
    /// any column of either table. Paged two at a time as well, so a sort that is not a
    /// total order shows a row twice here rather than in front of a reader — and the
    /// two-key case is in the list, because a second key makes an order *look* more
    /// determined than it is.
    #[test]
    fn every_sort_key_prepares_and_pages_without_repeating_a_row() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();

        let orders: [(&str, Vec<crate::sorting::SortTerm>); 9] = [
            ("name", vec![term("name", "asc")]),
            ("set", vec![term("set", "desc")]),
            ("finish", vec![term("finish", "asc")]),
            ("added", vec![term("added", "desc")]),
            ("quantity", vec![term("quantity", "desc")]),
            ("price", vec![term("price", "desc")]),
            ("value", vec![term("value", "desc")]),
            (
                "quantity+name",
                vec![term("quantity", "desc"), term("name", "asc")],
            ),
            ("nonsense", vec![term("nonsense", "asc")]),
        ];
        // Every marketplace, because each writes a *different expression* into the same
        // statement — and two of them reach a table `cards` does not join, so a spelling
        // mistake there is a prepare error that would only ever fire on one shop.
        for marketplace in MARKETPLACES {
            for (label, sort) in orders.clone() {
                let mut seen: Vec<i64> = Vec::new();
                for page in 0..2 {
                    let p = list_entries(
                        &conn,
                        &CollectionQuery {
                            sort: Some(sort.clone()),
                            marketplace,
                            limit: 2,
                            offset: page * 2,
                            ..Default::default()
                        },
                    )
                    .unwrap_or_else(|e| {
                        panic!("sorting by `{label}` on {marketplace:?} failed: {e}")
                    });
                    assert_eq!(p.total, 3, "the count is the same set whatever the order");
                    seen.extend(p.items.iter().map(|r| r.id));
                }
                let mut unique = seen.clone();
                unique.sort_unstable();
                unique.dedup();
                assert_eq!(
                    (unique.len(), seen.len()),
                    (3, 3),
                    "paging by `{label}` on {marketplace:?} \
                     returned a row twice or lost one: {seen:?}"
                );
            }
        }
    }

    /// Every marketplace a price can come from, so a loop over them cannot quietly miss the
    /// one that was added last.
    const MARKETPLACES: [crate::sorting::Marketplace; 4] = [
        crate::sorting::Marketplace::Tcgplayer,
        crate::sorting::Marketplace::Cardmarket,
        crate::sorting::Marketplace::Cardkingdom,
        crate::sorting::Marketplace::Manapool,
    ];

    /// `sorting`'s rule, applied to this table's list: a money clause with no `{price}` hole
    /// in it is a clause that quotes one marketplace whatever the reader picked.
    #[test]
    fn every_collection_money_sort_names_the_price_hole() {
        for p in COLLECTION_PRICE_SORTS {
            assert!(p.asc.contains(crate::sorting::PRICE_HOLE), "{}", p.asc);
            assert!(p.desc.contains(crate::sorting::PRICE_HOLE), "{}", p.desc);
        }
    }

    /// Three entries whose order disagrees between every pair of marketplaces, one of them
    /// **etched** — and the etched card's blob carries a perfectly good `$.eur`, which is
    /// exactly the number a naive fallback would charge for it.
    ///
    /// The feeds are seeded to make two further points. **Card Kingdom has never heard of the
    /// etched printing**, which is what "unpriced at this marketplace" looks like from a
    /// table; **Mana Pool prices it**, because that feed publishes an etched column where
    /// Scryfall's euro keys do not. The same card, three different right answers.
    fn seeded_marketplaces() -> Connection {
        let conn = crate::schema::memory_pair();
        for (id, prices) in [
            ("cheap-usd", r#"{"usd":"1.00","eur":"90.00"}"#),
            ("dear-usd", r#"{"usd":"50.00","eur":"2.00"}"#),
            (
                "etched",
                r#"{"usd":"9.00","usd_etched":"9.00","eur":"7.00"}"#,
            ),
        ] {
            conn.execute(
                "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    finishes,prices,raw)
                 VALUES (?1,?1,?1,'tst','1','en','normal','[\"nonfoil\",\"etched\"]',?2,'{}')",
                rusqlite::params![id, prices],
            )
            .unwrap();
        }
        seed_feed(
            &conn,
            &[
                ("cardkingdom", "cheap-usd", "nonfoil", 3.00),
                ("cardkingdom", "dear-usd", "nonfoil", 20.00),
                // and no `cardkingdom` row for `etched` at all.
                ("manapool", "cheap-usd", "nonfoil", 8.00),
                ("manapool", "dear-usd", "nonfoil", 1.00),
                ("manapool", "etched", "etched", 4.00),
            ],
        );
        // Quantities chosen so `value` and `price` disagree as well: the cheapest card is
        // held ten times and the dearest once.
        add_entry(&conn, &input("cheap-usd", "nonfoil", 10)).unwrap();
        add_entry(&conn, &input("dear-usd", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("etched", "etched", 3)).unwrap();
        conn
    }

    /// Issue #939: the unpriced copies sit at the foot in **both** directions, and read A→Z
    /// there rather than in the order they were added. The three are added Zulu, Mike, Alpha
    /// so that an id tiebreak and a name tiebreak cannot agree by accident.
    #[test]
    fn unpriced_copies_sort_last_and_by_name_in_both_directions() {
        let conn = crate::schema::memory_pair();
        for (id, prices) in [
            ("Zulu", "{}"),
            ("Mike", "{}"),
            ("Alpha", "{}"),
            ("Dear", r#"{"usd":"50.00"}"#),
            ("Cheap", r#"{"usd":"1.00"}"#),
        ] {
            conn.execute(
                "INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    finishes,prices,raw)
                 VALUES (?1,?1,?1,'tst','1','en','normal','[\"nonfoil\"]',?2,'{}')",
                rusqlite::params![id, prices],
            )
            .unwrap();
            add_entry(&conn, &input(id, "nonfoil", 1)).unwrap();
        }
        for key in ["price", "value"] {
            for (dir, priced) in [("asc", "Cheap,Dear"), ("desc", "Dear,Cheap")] {
                let ids: Vec<String> = list_entries(
                    &conn,
                    &CollectionQuery {
                        sort: Some(vec![term(key, dir)]),
                        ..Default::default()
                    },
                )
                .unwrap()
                .items
                .into_iter()
                .map(|r| r.card_id)
                .collect();
                assert_eq!(ids, C(&format!("{priced},Alpha,Mike,Zulu")), "{key} {dir}");
            }
        }
    }

    /// Ordering happens inside SQLite, so the chosen marketplace is the one thing about it
    /// that has to cross the wire. Both keys, both directions, all four shops.
    #[test]
    fn the_value_and_price_sorts_order_by_the_marketplace_they_are_asked_for() {
        let conn = seeded_marketplaces();
        let ids = |key: &str, dir: &str, marketplace| -> Vec<String> {
            list_entries(
                &conn,
                &CollectionQuery {
                    sort: Some(vec![term(key, dir)]),
                    marketplace,
                    ..Default::default()
                },
            )
            .unwrap()
            .items
            .into_iter()
            .map(|r| r.card_id)
            .collect()
        };
        use crate::sorting::Marketplace::{Cardkingdom, Cardmarket, Manapool, Tcgplayer};

        // Per copy. TCGplayer $1 / $50 / $9; Cardmarket €90 / €2 / —; Card Kingdom
        // $3 / $20 / — (no feed row); Mana Pool $8 / $1 / $4.
        assert_eq!(
            ids("price", "asc", Tcgplayer),
            C("cheap-usd,etched,dear-usd")
        );
        assert_eq!(
            ids("price", "desc", Tcgplayer),
            C("dear-usd,etched,cheap-usd")
        );
        assert_eq!(
            ids("price", "asc", Cardmarket),
            C("dear-usd,cheap-usd,etched")
        );
        assert_eq!(
            ids("price", "desc", Cardmarket),
            C("cheap-usd,dear-usd,etched"),
            "the etched row has no euro price and stays last in both directions"
        );
        assert_eq!(
            ids("price", "asc", Cardkingdom),
            C("cheap-usd,dear-usd,etched"),
            "a card the feed has never listed is unpriced and sorts last"
        );
        assert_eq!(
            ids("price", "desc", Cardkingdom),
            C("dear-usd,cheap-usd,etched")
        );
        assert_eq!(
            ids("price", "asc", Manapool),
            C("dear-usd,etched,cheap-usd")
        );
        assert_eq!(
            ids("price", "desc", Manapool),
            C("cheap-usd,etched,dear-usd"),
            "Mana Pool prices the etched copies, so they place rather than trail"
        );

        // × copies: 10 / 1 / 3. TCGplayer $10 / $50 / $27; Cardmarket €900 / €2 / —;
        // Card Kingdom $30 / $20 / —; Mana Pool $80 / $1 / $12.
        assert_eq!(
            ids("value", "asc", Tcgplayer),
            C("cheap-usd,etched,dear-usd")
        );
        assert_eq!(
            ids("value", "desc", Tcgplayer),
            C("dear-usd,etched,cheap-usd")
        );
        assert_eq!(
            ids("value", "asc", Cardmarket),
            C("dear-usd,cheap-usd,etched")
        );
        assert_eq!(
            ids("value", "desc", Cardmarket),
            C("cheap-usd,dear-usd,etched")
        );
        assert_eq!(
            ids("value", "asc", Cardkingdom),
            C("dear-usd,cheap-usd,etched"),
            "`value` and `price` disagree on Card Kingdom, which is the point of the copies"
        );
        assert_eq!(
            ids("value", "desc", Cardkingdom),
            C("cheap-usd,dear-usd,etched")
        );
        assert_eq!(
            ids("value", "asc", Manapool),
            C("dear-usd,etched,cheap-usd")
        );
        assert_eq!(
            ids("value", "desc", Manapool),
            C("cheap-usd,etched,dear-usd")
        );
    }

    /// A comma-separated expectation, so an eight-way table of orders reads as a table.
    #[allow(non_snake_case)]
    fn C(ids: &str) -> Vec<String> {
        ids.split(',').map(str::to_owned).collect()
    }

    /// The etched contrast, on the row itself. **Every one of these four answers is right
    /// about its own marketplace**, and no two of them agree:
    ///
    /// * TCGplayer prices it through `usd_etched`;
    /// * Cardmarket cannot, **even though the blob names a `$.eur`** — there is no
    ///   `eur_etched` key and the nonfoil rate is not a stand-in for one;
    /// * Card Kingdom's feed has never listed the printing, so there is no row to read;
    /// * Mana Pool publishes an etched column, so there is.
    ///
    /// Nothing is filled in from a neighbour. That is the whole rule.
    #[test]
    fn an_etched_row_is_priced_or_not_by_each_marketplace_on_its_own() {
        let conn = seeded_marketplaces();
        let price = |id: &str, marketplace| {
            list_entries(&conn, &on(marketplace))
                .unwrap()
                .items
                .iter()
                .find(|r| r.card_id == id)
                .unwrap()
                .unit_price
        };
        use crate::sorting::Marketplace::{Cardkingdom, Cardmarket, Manapool, Tcgplayer};

        assert_eq!(price("etched", Tcgplayer), Some(9.00));
        assert_eq!(
            price("etched", Cardmarket),
            None,
            "and not the €7.00 beside it"
        );
        assert_eq!(
            price("etched", Cardkingdom),
            None,
            "in `cards`, absent from the feed — unpriced, never another shop's number"
        );
        assert_eq!(
            price("etched", Manapool),
            Some(4.00),
            "this feed has an etched column, which is exactly the contrast"
        );

        // And the neighbouring row, so the NULLs above are about the etched printing rather
        // than about the marketplace having no rows at all.
        assert_eq!(price("cheap-usd", Cardmarket), Some(90.00));
        assert_eq!(price("cheap-usd", Cardkingdom), Some(3.00));
    }

    /// Absent means TCGplayer — the prices every caller had before there was a picker — and
    /// so does an id this build has never heard of. Deserialized from the wire, because it
    /// is the *payload* that omits the field.
    #[test]
    fn a_query_with_no_marketplace_quotes_tcgplayer() {
        let conn = seeded_marketplaces();
        let ids = |json: &str| -> Vec<String> {
            let q: CollectionQuery = serde_json::from_str(json).unwrap();
            list_entries(&conn, &q)
                .unwrap()
                .items
                .into_iter()
                .map(|r| r.card_id)
                .collect()
        };
        let sort = r#""sort":[{"key":"price","dir":"asc"}]"#;

        let tcgplayer = C("cheap-usd,etched,dear-usd");
        assert_eq!(ids(&format!("{{{sort}}}")), tcgplayer, "absent");
        assert_eq!(
            ids(&format!(r#"{{{sort},"marketplace":"ebay"}}"#)),
            tcgplayer,
            "and an id this build has never heard of"
        );
        assert_eq!(
            ids(&format!(r#"{{{sort},"marketplace":"cardtrader"}}"#)),
            tcgplayer,
            "and one it lists but cannot price"
        );
        assert_eq!(
            ids(&format!(r#"{{{sort},"marketplace":"manapool"}}"#)),
            C("dear-usd,etched,cheap-usd")
        );
    }

    /// **A price band narrows the page, the count beside it and the summary together**, which
    /// is the whole reason the predicate is pushed in [`scope`] rather than in
    /// [`list_entries`]: those three read one predicate list, and a band written into only the
    /// page would leave a header counting rows the wall does not draw.
    #[test]
    fn a_price_band_narrows_the_list_the_count_and_the_summary_together() {
        let conn = seeded();
        // 400.50, 12.00 and 1.00 at TCGplayer — one above the band, one inside it, one below.
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("card-1", "nonfoil", 1)).unwrap();

        let q = CollectionQuery {
            price_min: Some(1.50),
            price_max: Some(100.00),
            ..Default::default()
        };
        let page = list_entries(&conn, &q).unwrap();
        assert_eq!(
            page.items
                .iter()
                .map(|r| r.card_id.clone())
                .collect::<Vec<_>>(),
            C("bolt-jp"),
            "12.00 is inside the band; 400.50 and 1.00 are outside its two ends"
        );
        assert_eq!(
            page.total, 1,
            "the count is of the banded rows, not of the table"
        );
        let s = summarise(&conn, &q).unwrap();
        assert_eq!(s.unique_cards, 1, "and the header describes the same rows");
    }

    /// **The band reads the entry's own finish, which is what makes it agree with the Price
    /// column** — and is exactly where the card search's filter would answer differently.
    ///
    /// `bolt-jp` is 12.00 nonfoil and 90.00 foil. A 50–100 band keeps the foil copy and drops
    /// the plain one. [`crate::sorting::printing_price_expr`], which the *search* filters by, is
    /// a `usd → usd_foil → usd_etched` fallback chain and would price **both** rows at 12.00 —
    /// so both would fall out of a band the Price column beside them says one of them is in.
    #[test]
    fn a_price_band_reads_the_entrys_own_finish_and_not_a_fallback_chain() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 1)).unwrap();

        let rows = list_entries(
            &conn,
            &CollectionQuery {
                price_min: Some(50.00),
                price_max: Some(100.00),
                ..Default::default()
            },
        )
        .unwrap()
        .items;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].finish, "foil");
        assert_eq!(
            rows[0].unit_price,
            Some(90.00),
            "the figure the band tested"
        );
    }

    /// One bound on its own is one predicate — a reader who has moved only one end of the
    /// slider has not asked anything about the other.
    #[test]
    fn one_end_of_a_price_band_is_one_predicate() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("card-1", "nonfoil", 1)).unwrap();

        let ids = |q: CollectionQuery| {
            list_entries(&conn, &q)
                .unwrap()
                .items
                .into_iter()
                .map(|r| r.card_id)
                .collect::<Vec<_>>()
        };
        assert_eq!(
            ids(CollectionQuery {
                price_min: Some(100.00),
                ..Default::default()
            }),
            C("bolt-lea"),
            "from 100 up"
        );
        assert_eq!(
            ids(CollectionQuery {
                price_max: Some(100.00),
                ..Default::default()
            }),
            C("card-1"),
            "up to 100"
        );
    }

    /// **An inverted pair lists nothing, rather than being tidied into a range nobody asked
    /// for.** Two half-open bounds is what makes that true with no line to enforce it, and an
    /// empty wall is the honest report of a band with nothing in it.
    #[test]
    fn an_inverted_price_band_lists_nothing() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();

        let page = list_entries(
            &conn,
            &CollectionQuery {
                price_min: Some(100.00),
                price_max: Some(10.00),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(page.items.is_empty());
        assert_eq!(page.total, 0);
    }

    /// **A copy the marketplace has no price for fails both bounds and drops out**, which is
    /// the statement `NULLS LAST` makes in the sort and `unpriced` makes in the summary: no
    /// price is not a price of zero, and it is not the nonfoil rate either.
    ///
    /// `bolt-jp`'s blob names no `$.eur` at all, so it is unpriced in euros while `bolt-lea` is
    /// 320.00 — the neighbour is what proves the NULL is about that card rather than about the
    /// marketplace having no rows here.
    #[test]
    fn a_copy_the_marketplace_cannot_price_drops_out_of_a_band() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();

        let rows = list_entries(
            &conn,
            &CollectionQuery {
                marketplace: crate::sorting::Marketplace::Cardmarket,
                price_min: Some(0.00),
                price_max: Some(1_000_000.00),
                ..Default::default()
            },
        )
        .unwrap()
        .items;
        assert_eq!(
            rows.iter().map(|r| r.card_id.clone()).collect::<Vec<_>>(),
            C("bolt-lea"),
            "a band as wide as the data still cannot hold a NULL"
        );
    }

    /// The feed arm of [`crate::sorting::price_expr`] is a correlated scalar subquery, so this
    /// is the one shape of the expression whose behaviour in a `WHERE` is worth pinning apart
    /// from its behaviour in a `SELECT`.
    #[test]
    fn a_price_band_on_a_feed_marketplace_reads_that_feed() {
        let conn = seeded_marketplaces();

        // Per copy: Card Kingdom quotes $3 / $20 / — and TCGplayer $1 / $50 / $9, so one 2–10
        // band picks a **different** card at each shop out of the same three rows — and the
        // etched copy Card Kingdom has never listed is unpriced there rather than cheap.
        let band = |marketplace| CollectionQuery {
            marketplace,
            price_min: Some(2.00),
            price_max: Some(10.00),
            ..Default::default()
        };
        let ids = |q: CollectionQuery| {
            list_entries(&conn, &q)
                .unwrap()
                .items
                .into_iter()
                .map(|r| r.card_id)
                .collect::<Vec<_>>()
        };
        assert_eq!(
            ids(band(crate::sorting::Marketplace::Cardkingdom)),
            C("cheap-usd"),
            "$3 is in the band at this feed; $20 is over it and the etched row has no row here"
        );
        assert_eq!(
            ids(band(crate::sorting::Marketplace::Tcgplayer)),
            C("etched"),
            "and at Scryfall's prices the same band holds only the $9 etched copy"
        );
    }

    /// The Value column shows unit price × copies, so its header sorts by that. A column
    /// that reorders by something other than the figure printed in it is a column that
    /// lies — and the unit-price order the filter bar still offers really does disagree,
    /// which is why both keys exist.
    #[test]
    fn value_sorts_by_the_total_and_price_by_the_unit() {
        let conn = seeded();
        // A cheap card held ten times is worth more than a dear one held once.
        conn.execute(
            "UPDATE cards SET prices='{\"usd\":\"2.00\"}' WHERE id='bolt-lea'",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE cards SET prices='{\"usd\":\"15.00\"}' WHERE id='bolt-jp'",
            [],
        )
        .unwrap();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 10)).unwrap();
        add_entry(&conn, &input("bolt-jp", "nonfoil", 1)).unwrap();

        let first = |sort: &str| -> String {
            list_entries(
                &conn,
                &CollectionQuery {
                    sort: Some(vec![term(sort, "desc")]),
                    ..Default::default()
                },
            )
            .unwrap()
            .items[0]
                .card_id
                .clone()
        };
        assert_eq!(first("value"), "bolt-lea", "$2 × 10 beats $15 × 1");
        assert_eq!(
            first("price"),
            "bolt-jp",
            "and one $15 copy is the dearest card"
        );
    }

    /// The hand-mirrored wire contract, pinned whole so a field added on this side and
    /// never mirrored in `packages/ui/lib/ipc.ts` fails here rather than rendering as `undefined`.
    #[test]
    fn collection_row_json_uses_the_camel_case_names_the_frontend_expects() {
        let value = serde_json::to_value(CollectionRow {
            id: 7,
            card_id: "bolt-lea".into(),
            name: Some("Lightning Bolt".into()),
            oracle_id: Some("o1".into()),
            set_code: "lea".into(),
            set_name: Some("Limited Edition Alpha".into()),
            collector_number: "161".into(),
            lang: "en".into(),
            rarity: Some("common".into()),
            mana_cost: Some("{R}".into()),
            type_line: Some("Instant".into()),
            layout: Some("normal".into()),
            finish: "nonfoil".into(),
            condition: "NM".into(),
            quantity: 4,
            tradelist_quantity: 1,
            unit_price: Some(400.5),
            purchase_price: Some(12.5),
            purchase_currency: Some("USD".into()),
            acquired_at: Some("2020-05-01".into()),
            acquisition_source: Some("Local shop".into()),
            serial_number: None,
            altered: false,
            signed: true,
            proxy: false,
            misprint: false,
            grading: None,
            tags: "[]".into(),
            notes: None,
            needs_review: None,
            updated_at: 1_800_000_000,
            // From the card, not the entry — and the entry above owns the plain copy, which is
            // the pair the two fields exist to tell apart.
            promo_types: Some(r#"["surgefoil"]"#.into()),
            legalities: Some(r#"{"timeless":"legal","standard":"not_legal"}"#.into()),
            folder_id: Some(3),
            folder_name: Some("Trade binder".into()),
        })
        .unwrap();

        assert_eq!(
            value,
            serde_json::json!({
                "id": 7, "cardId": "bolt-lea", "name": "Lightning Bolt", "oracleId": "o1",
                "setCode": "lea",
                "setName": "Limited Edition Alpha", "collectorNumber": "161", "lang": "en",
                "rarity": "common", "manaCost": "{R}", "typeLine": "Instant", "layout": "normal",
                "finish": "nonfoil", "condition": "NM", "quantity": 4, "tradelistQuantity": 1,
                "unitPrice": 400.5, "purchasePrice": 12.5,
                "purchaseCurrency": "USD", "acquiredAt": "2020-05-01",
                "acquisitionSource": "Local shop", "serialNumber": null, "altered": false,
                "signed": true, "proxy": false, "misprint": false, "grading": null,
                "tags": "[]", "notes": null, "needsReview": null,
                "updatedAt": 1800000000, "promoTypes": "[\"surgefoil\"]",
                "legalities": "{\"timeless\":\"legal\",\"standard\":\"not_legal\"}",
                "folderId": 3, "folderName": "Trade binder"
            })
        );

        let summary = serde_json::to_value(CollectionSummary {
            total_cards: 6,
            unique_cards: 2,
            entries: 3,
            tradelist_cards: 1,
            value: 1213.0,
            unpriced: 4,
            needs_review: 0,
            below_minimum: None,
        })
        .unwrap();
        assert_eq!(
            summary,
            serde_json::json!({
                "totalCards": 6, "uniqueCards": 2, "entries": 3, "tradelistCards": 1,
                "value": 1213.0, "unpriced": 4, "needsReview": 0
            })
        );
    }

    // ---- what a minimum card value takes off ----

    /// A query that asks about `minimum` over the whole collection.
    fn below(minimum: f64) -> CollectionQuery {
        CollectionQuery {
            minimum_value: Some(minimum),
            ..Default::default()
        }
    }

    /// `bolt-jp` at 12.00 nonfoil and 90.00 foil, `card-1` at 1.00, and `bolt-lea`'s foil, which
    /// TCGplayer does not quote.
    fn below_fixture() -> Connection {
        let conn = seeded();
        shelved(&conn, "bolt-jp", "nonfoil", "NM", None, 2);
        shelved(&conn, "bolt-jp", "foil", "NM", None, 1);
        shelved(&conn, "card-1", "nonfoil", "NM", None, 4);
        shelved(&conn, "bolt-lea", "foil", "NM", None, 3);
        conn
    }

    /// **Strictly below, and a copy priced exactly at the minimum has reached it**: 12.00 leaves
    /// the two `bolt-jp` where a cent more takes them. Each is counted in copies, at the sum of
    /// what those copies are worth.
    #[test]
    fn a_copy_priced_at_the_minimum_is_not_below_it() {
        let conn = below_fixture();
        assert_eq!(
            summarise(&conn, &below(12.0)).unwrap().below_minimum,
            Some(BelowMinimum {
                cards: 4,
                value: 4.0
            }),
            "only the four card-1 at 1.00"
        );
        assert_eq!(
            summarise(&conn, &below(12.01)).unwrap().below_minimum,
            Some(BelowMinimum {
                cards: 6,
                value: 4.0 + 24.0
            }),
            "the quantity counts: two copies of bolt-jp, not one row"
        );
    }

    /// **A copy with no price is not below any minimum**: it is `unpriced`, already reported. The
    /// `bolt-lea` foils are in neither figure, however high the minimum climbs.
    #[test]
    fn an_unpriced_copy_is_not_below_a_minimum() {
        let conn = below_fixture();
        let header = summarise(&conn, &below(1_000_000.0)).unwrap();
        assert_eq!(header.unpriced, 3);
        assert_eq!(
            header.below_minimum,
            Some(BelowMinimum {
                cards: 7,
                value: 118.0
            }),
            "every priced copy, and the three unpriced ones in neither"
        );
        assert_eq!(header.below_minimum.unwrap().value, header.value);
    }

    /// **A foil and a nonfoil of one printing are judged at their own prices**, and a stack is
    /// judged by the copy: four `card-1` add up to more than the minimum and are still below it.
    #[test]
    fn a_minimum_judges_each_finish_at_its_own_price_and_never_a_subtotal() {
        let conn = below_fixture();
        assert_eq!(
            summarise(&conn, &below(50.0)).unwrap().below_minimum,
            Some(BelowMinimum {
                cards: 6,
                value: 4.0 + 24.0
            }),
            "bolt-jp's nonfoils at 12.00 are below; its foil at 90.00 is not"
        );
        assert_eq!(
            summarise(&conn, &below(2.0)).unwrap().below_minimum,
            Some(BelowMinimum {
                cards: 4,
                value: 4.0
            }),
            "4 x 1.00 is 4.00, above the minimum, and each copy is still 1.00"
        );
    }

    /// **The same rows as `value`**: a filtered page's reduced price is of the filtered rows, and
    /// a filter binding a parameter of its own keeps its place behind the minimum's.
    #[test]
    fn a_minimum_reads_the_rows_the_filters_leave() {
        let conn = below_fixture();
        let header = summarise(
            &conn,
            &CollectionQuery {
                finishes: Some(vec!["foil".into()]),
                conditions: Some(vec!["NM".into()]),
                price_max: Some(100.0),
                ..below(1_000.0)
            },
        )
        .unwrap();
        assert_eq!(header.value, 90.0);
        assert_eq!(
            header.below_minimum,
            Some(BelowMinimum {
                cards: 1,
                value: 90.0
            }),
            "the nonfoils are filtered out of both figures"
        );
    }

    /// **The figure moves with the marketplace**: Cardmarket prices `bolt-lea` at 320.00 where
    /// TCGplayer's 400.50 clears a 350.00 minimum. And every marketplace's price expression
    /// prepares in the new columns, the feed's correlated subquery included.
    #[test]
    fn a_minimum_is_judged_at_the_marketplace_the_query_names() {
        let conn = seeded();
        shelved(&conn, "bolt-lea", "nonfoil", "NM", None, 1);
        let at = |marketplace| CollectionQuery {
            marketplace,
            ..below(350.0)
        };
        let tcg = summarise(&conn, &at(crate::sorting::Marketplace::Tcgplayer)).unwrap();
        assert_eq!(tcg.below_minimum.unwrap().cards, 0);
        let eur = summarise(&conn, &at(crate::sorting::Marketplace::Cardmarket)).unwrap();
        assert_eq!(
            eur.below_minimum,
            Some(BelowMinimum {
                cards: 1,
                value: 320.0
            })
        );
        for id in crate::marketplace::MARKETPLACE_IDS {
            let market = crate::sorting::Marketplace::from_id(id);
            summarise(&conn, &at(market)).unwrap_or_else(|e| panic!("{id}: {e}"));
            shelf_counts(&conn, &at(market)).unwrap_or_else(|e| panic!("{id}: {e}"));
        }
    }

    /// **An unasked question keeps today's answer, byte for byte**: absent, zero and negative all
    /// ask nothing, and the field is not on the wire. Asked with nothing below is a zero on the
    /// wire, under the name the page reads — not an absence.
    #[test]
    fn a_minimum_nobody_asked_is_absent_from_the_wire() {
        let conn = below_fixture();
        for query in [
            CollectionQuery::default(),
            below(0.0),
            below(-1.0),
            below(f64::NAN),
        ] {
            let header = summarise(&conn, &query).unwrap();
            assert_eq!(header.below_minimum, None, "{:?}", query.minimum_value);
            let json = serde_json::to_value(&header).unwrap();
            assert!(json.get("belowMinimum").is_none(), "{json}");
        }

        let asked = serde_json::to_value(summarise(&conn, &below(0.01)).unwrap()).unwrap();
        assert_eq!(
            asked["belowMinimum"],
            serde_json::json!({ "cards": 0, "value": 0.0 })
        );
    }

    /// `minimumValue` is the name the page sends, inside `query`, and the card filters flattened
    /// onto the same object leave it alone.
    #[test]
    fn a_minimum_arrives_under_the_name_the_page_sends() {
        let query: CollectionQuery =
            serde_json::from_value(serde_json::json!({ "minimumValue": 1, "sets": ["lea"] }))
                .unwrap();
        assert_eq!(query.minimum_value, Some(1.0));
        let unasked: CollectionQuery = serde_json::from_value(serde_json::json!({})).unwrap();
        assert_eq!(unasked.minimum_value, None);
    }

    /// **A shelf's minimum is that shelf's, over the rows its `value` sums**: the search or a
    /// filter narrows it with them, a shelf with nothing below answers a zero, a shelf the
    /// marketplace prices nothing on is not below, and the figures beside it do not move. The
    /// shelves are one statement, so a shelf list binding `?` behind the minimum is asked here.
    #[test]
    fn a_shelf_counts_what_is_below_the_minimum_on_that_shelf() {
        let s = shelved_collection();
        let every = vec![0, s.binder, s.sleeve, s.foils];
        let query = CollectionQuery {
            minimum_value: Some(100.0),
            ..on_shelves(every.clone())
        };
        let counts = shelf_counts(&s.conn, &query).unwrap();
        let below_on: Vec<(i64, Option<BelowMinimum>)> = counts
            .iter()
            .map(|c| (c.folder_id, c.below_minimum))
            .collect();
        let none = BelowMinimum {
            cards: 0,
            value: 0.0,
        };
        assert_eq!(
            below_on,
            vec![
                (
                    0,
                    Some(BelowMinimum {
                        cards: 5,
                        value: 5.0
                    })
                ),
                (
                    s.binder,
                    Some(BelowMinimum {
                        cards: 1,
                        value: 90.0
                    })
                ),
                (s.sleeve, Some(none)),
                (s.foils, Some(none)),
            ]
        );
        assert_eq!(
            counts[1].value,
            Some(1291.5),
            "the value beside it is still the whole shelf's"
        );

        let header = summarise(&s.conn, &query).unwrap();
        let summed: f64 = below_on
            .iter()
            .map(|(_, b)| b.map(|b| b.value).unwrap_or(0.0))
            .sum();
        assert_eq!(
            header.below_minimum.unwrap().value,
            summed,
            "the shelves add up to the header"
        );

        let filtered = shelf_counts(
            &s.conn,
            &CollectionQuery {
                conditions: Some(vec!["LP".into()]),
                ..query
            },
        )
        .unwrap();
        assert_eq!(filtered.len(), 1);
        assert_eq!(
            filtered[0].below_minimum,
            Some(none),
            "the binder's foil is NM, so the filter takes it out of this figure too"
        );

        let unasked = shelf_counts(&s.conn, &on_shelves(every)).unwrap();
        assert!(unasked.iter().all(|c| c.below_minimum.is_none()));
        let json = serde_json::to_value(&unasked[0]).unwrap();
        assert!(json.get("belowMinimum").is_none(), "{json}");
    }

    #[test]
    fn an_add_import_accumulates_quantities_on_the_grain() {
        let conn = seeded();
        let items = vec![item("card-1", 2, "nonfoil"), item("card-1", 3, "nonfoil")];
        let out = commit_import(&conn, &items, "add", None).unwrap();
        // Two items, one row: the file named the same grain twice and the copies add up.
        assert_eq!(out.added, 1);
        assert_eq!(out.updated, 1);
        assert_eq!(quantity_of(&conn, "card-1", "nonfoil"), 5);
    }

    #[test]
    fn a_set_import_writes_the_files_quantity_rather_than_adding_to_it() {
        let conn = seeded();
        commit_import(&conn, &[item("card-1", 4, "nonfoil")], "add", None).unwrap();
        commit_import(&conn, &[item("card-1", 1, "nonfoil")], "set", None).unwrap();
        assert_eq!(quantity_of(&conn, "card-1", "nonfoil"), 1);
    }

    /// **A `set` of 0 deletes the row, and `removed` counts it** — [`set_quantity`]'s reversal
    /// reaching the importer, and the path the counter was added for. A file saying a printing is
    /// at zero is a file saying the reader does not own it.
    #[test]
    fn a_set_of_zero_deletes_the_row_the_reader_owned_and_counts_it_removed() {
        let conn = seeded();
        commit_import(&conn, &[item("card-1", 4, "nonfoil")], "add", None).unwrap();

        let out = commit_import(&conn, &[item("card-1", 0, "nonfoil")], "set", None).unwrap();

        assert_eq!(
            (out.added, out.updated, out.removed),
            (0, 0, 1),
            "the row was emptied and deleted, not updated to zero"
        );
        assert_eq!(entry_count(&conn), 0);
    }

    /// **The same line for a printing the reader does *not* own writes nothing and counts
    /// nothing.**
    ///
    /// It used to insert the row and delete it again inside the one transaction, reading "1
    /// added, 1 removed" over a line that changed nothing — with `updated` clamped at zero so the
    /// row-count arithmetic could not go negative. [`walk_import`] counts per line now, and a `set`
    /// of 0 onto a grain holding no row is a line with nothing to do. It became reachable the day
    /// a `set` at the root started counting copies filed elsewhere: a file naming exactly what the
    /// binders hold takes the root to zero, and "1 added, 1 removed" was the preview's sentence
    /// for every such line.
    #[test]
    fn a_set_of_zero_for_an_unowned_printing_writes_nothing_and_counts_nothing() {
        let conn = seeded();

        let out = commit_import(&conn, &[item("card-1", 0, "nonfoil")], "set", None).unwrap();

        assert_eq!(
            (out.added, out.updated, out.removed, out.copies),
            (0, 0, 0, 0),
            "no row, no statement, no count"
        );
        assert_eq!(out.undo_id, None, "and nothing to take back");
        assert_eq!(entry_count(&conn), 0);
    }

    #[test]
    fn a_foil_and_a_regular_copy_are_two_rows_in_both_modes() {
        let conn = seeded();
        commit_import(
            &conn,
            &[item("card-1", 1, "nonfoil"), item("card-1", 1, "foil")],
            "add",
            None,
        )
        .unwrap();
        assert_eq!(quantity_of(&conn, "card-1", "nonfoil"), 1);
        assert_eq!(quantity_of(&conn, "card-1", "foil"), 1);
    }

    #[test]
    fn a_refused_item_rolls_the_whole_file_back() {
        let conn = seeded();
        // A finish no CHECK will take. A half-imported collection is worse than a refused one.
        let items = vec![item("card-1", 1, "nonfoil"), item("card-1", 1, "glitter")];
        assert!(commit_import(&conn, &items, "add", None).is_err());
        assert_eq!(entry_count(&conn), 0);
    }

    #[test]
    fn an_unknown_mode_is_refused_rather_than_defaulted() {
        let conn = seeded();
        assert!(commit_import(&conn, &[item("card-1", 1, "nonfoil")], "replace", None).is_err());
    }

    /// **A deck import files the copies into that deck's own group, and the root is where they
    /// used to land.**
    ///
    /// This is the whole of the blocker. "Add cards to collection" on a deck import is one press
    /// that writes two things — the `deck_cards` rows and the copies backing them — so a file
    /// whose copies stopped at the root left the deck reading *missing* on every line the reader
    /// had just said they own, with every other deck still free to claim them.
    ///
    /// The assertion is the **folder column**, never the count: a root import and a group import
    /// both answer `added: 1`, which is exactly why the bug survived the counters that were
    /// already tested. `coalesce(folder_id, 0)` being the eleventh term of `COLLECTION_GRAIN` is
    /// what makes the two land in different rows at all — the same printing at the root and in
    /// the group is two rows — so the second half of this test imports the same line twice, once
    /// each way, and counts them.
    #[test]
    fn a_deck_import_files_the_copies_into_that_decks_group() {
        let conn = seeded();
        let group = folder(&conn, "deck", "Mono red");

        commit_import(&conn, &[item("card-1", 4, "nonfoil")], "add", Some(group)).unwrap();

        let filed: Vec<Option<i64>> = conn
            .prepare("SELECT folder_id FROM collection_entries")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            filed,
            vec![Some(group)],
            "the copies are in the deck's group, not at the root"
        );

        // The same line again with no folder is the *other* import, and it is a second row
        // rather than four more copies in the group — the folder is part of the grain.
        commit_import(&conn, &[item("card-1", 4, "nonfoil")], "add", None).unwrap();
        let rows: Vec<(Option<i64>, i64)> = conn
            .prepare("SELECT folder_id, quantity FROM collection_entries ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(rows, vec![(Some(group), 4), (None, 4)]);
    }

    /// **The widened fence is widened by exactly one kind**, and the two it still refuses are
    /// refused before the transaction opens.
    ///
    /// `DECK_WRITE_FOLDERS` is the only place in the crate where a `deck` folder may be *named* by a
    /// caller, so the pair of refusals is what says it is a widening rather than a hole: an id
    /// nothing answers to is still `FOLDER_GONE`, and `Recently removed` is still
    /// `FOLDER_NOT_YOURS` — a file naming it would be an import that arrives already discarded.
    /// Nothing is written by either, which is the point of checking before the loop.
    #[test]
    fn an_import_still_refuses_a_folder_that_is_gone_or_is_the_holding_area() {
        let conn = seeded();
        let removed = folder(&conn, "removed", "Recently removed");
        let line = [item("card-1", 1, "nonfoil")];

        assert_eq!(
            commit_import(&conn, &line, "add", Some(404)).unwrap_err(),
            crate::deck_meta::FOLDER_GONE
        );
        assert_eq!(
            commit_import(&conn, &line, "add", Some(removed)).unwrap_err(),
            crate::collection_folders::FOLDER_NOT_YOURS
        );
        assert_eq!(entry_count(&conn), 0, "a refused import writes nothing");

        // …and the reader's own binder is still a destination, which is what keeps this a fence
        // about the *kind* rather than a list of two ids.
        let binder = folder(&conn, "user", "Binder");
        commit_import(&conn, &line, "add", Some(binder)).unwrap();
        assert_eq!(entry_count(&conn), 1);
    }

    // -----------------------------------------------------------------------------------
    // Issue #555 — tags and tradelist, `set` at the root, the preview, and the bulk undo
    // -----------------------------------------------------------------------------------

    /// One row's tradelist and tags, read back for the assertion.
    fn extras_of(conn: &Connection, id: i64) -> (i64, i64, String) {
        conn.query_row(
            "SELECT quantity, tradelist_quantity, tags FROM collection_entries WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap()
    }

    /// The only row of a printing at the root, for the tests that seed it by hand.
    fn root_id(conn: &Connection, card_id: &str) -> i64 {
        conn.query_row(
            "SELECT id FROM collection_entries WHERE card_id = ?1 AND folder_id IS NULL",
            params![card_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// A line with the extras the export writes, and the grade [`filed_in`] seeds, so a line and
    /// a hand-filed row share every grain term but the folder.
    fn line(
        card_id: &str,
        quantity: i64,
        tradelist: Option<i64>,
        tags: Option<&str>,
    ) -> CollectionImportItem {
        CollectionImportItem {
            condition: Some("NM".to_owned()),
            tradelist_quantity: tradelist,
            tags: tags.map(str::to_owned),
            ..item(card_id, quantity, "nonfoil")
        }
    }

    /// **`add` takes the file's tags onto a new row and unions them onto an existing one, and
    /// the tradelist adds, clamped.** A re-import of an export used to drop both columns on the
    /// floor — `commit_import` wrote `tags: None` and `tradelist_quantity: 0` for every line.
    #[test]
    fn an_add_import_carries_tags_and_the_tradelist_and_unions_tags_onto_an_existing_row() {
        let conn = seeded();
        commit_import(
            &conn,
            &[line("card-1", 2, Some(1), Some(r#"["cube"]"#))],
            "add",
            None,
        )
        .unwrap();
        let id = root_id(&conn, "card-1");
        assert_eq!(extras_of(&conn, id), (2, 1, r#"["cube"]"#.to_owned()));

        conn.execute(
            r#"UPDATE collection_entries SET tags = '["trade","cube"]' WHERE id = ?1"#,
            params![id],
        )
        .unwrap();
        commit_import(
            &conn,
            &[line(
                "card-1",
                3,
                Some(9),
                Some(r#"["cube","foil","foil"]"#),
            )],
            "add",
            None,
        )
        .unwrap();
        assert_eq!(
            extras_of(&conn, id),
            (5, 4, r#"["trade","cube","foil"]"#.to_owned()),
            "the row's order first and nothing twice; the 9 offered is clamped to the 3 copies \
             the line brought, and adds to the 1 already offered"
        );

        // A line that says nothing about either leaves both alone.
        commit_import(&conn, &[line("card-1", 1, None, None)], "add", None).unwrap();
        assert_eq!(
            extras_of(&conn, id),
            (6, 4, r#"["trade","cube","foil"]"#.to_owned())
        );
    }

    /// **`set` replaces both, clamped, and a silent line leaves them** — beyond the clamp every
    /// quantity change already applies to the tradelist.
    #[test]
    fn a_set_import_replaces_tags_and_the_tradelist_and_leaves_them_when_the_file_is_silent() {
        let conn = seeded();
        commit_import(
            &conn,
            &[line("card-1", 4, Some(2), Some(r#"["a"]"#))],
            "add",
            None,
        )
        .unwrap();
        let id = root_id(&conn, "card-1");

        commit_import(
            &conn,
            &[line("card-1", 3, Some(10), Some(r#"["b"]"#))],
            "set",
            None,
        )
        .unwrap();
        assert_eq!(extras_of(&conn, id), (3, 3, r#"["b"]"#.to_owned()));

        commit_import(&conn, &[line("card-1", 2, None, None)], "set", None).unwrap();
        assert_eq!(
            extras_of(&conn, id),
            (2, 2, r#"["b"]"#.to_owned()),
            "clamped, not replaced"
        );

        // A new row takes both from the line, in `set` as in `add`.
        commit_import(
            &conn,
            &[line("bolt-lea", 2, Some(5), Some(r#"["x"]"#))],
            "set",
            None,
        )
        .unwrap();
        let fresh = root_id(&conn, "bolt-lea");
        assert_eq!(extras_of(&conn, fresh), (2, 2, r#"["x"]"#.to_owned()));
    }

    /// Tags that are not JSON are refused in words, and the file is not half written.
    #[test]
    fn an_import_refuses_tags_that_are_not_json_and_writes_nothing() {
        let conn = seeded();
        let err = commit_import(
            &conn,
            &[
                line("card-1", 1, None, None),
                line("bolt-lea", 1, None, Some("cube, trade")),
            ],
            "add",
            None,
        )
        .unwrap_err();
        assert!(err.contains("is not a tag list"), "{err}");
        assert_eq!(entry_count(&conn), 0);
        assert_eq!(
            crate::bulk_undo::tickets_held(),
            0,
            "and a rolled-back write leaves no ticket"
        );
    }

    /// **A `set` at the root counts the copies filed in folders toward the file's number**, and
    /// the root row takes the difference (issue #555). Writing the number into the root while
    /// the binder held copies of the same grain doubled every filed copy on a re-import.
    #[test]
    fn a_set_at_the_root_counts_copies_filed_elsewhere_rather_than_doubling_them() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let filed = filed_in(&conn, "card-1", Some(binder), 3);
        filed_in(&conn, "card-1", None, 1);
        let root = root_id(&conn, "card-1");

        // The file names the four the reader has: nothing to change.
        let out = commit_import(&conn, &[line("card-1", 4, None, None)], "set", None).unwrap();
        assert_eq!(
            (
                out.added,
                out.updated,
                out.removed,
                out.copies,
                out.left_in_folders
            ),
            (0, 1, 0, 0, 0)
        );
        assert_eq!(
            extras_of(&conn, root).0,
            1,
            "not 4 at the root beside 3 in the binder"
        );

        // Six: the root takes the two more.
        let out = commit_import(&conn, &[line("card-1", 6, None, None)], "set", None).unwrap();
        assert_eq!((out.copies, out.left_in_folders), (2, 0));
        assert_eq!(extras_of(&conn, root).0, 3);

        // Two: the root goes, and the binder's one more than the file says is left where it is.
        let out = commit_import(&conn, &[line("card-1", 2, None, None)], "set", None).unwrap();
        assert_eq!(
            (
                out.added,
                out.updated,
                out.removed,
                out.copies,
                out.left_in_folders
            ),
            (0, 0, 1, -3, 1)
        );
        assert_eq!(
            extras_of(&conn, filed).0,
            3,
            "a folder row is never touched"
        );
        assert_eq!(entry_count(&conn), 1);

        // Three, with nothing at the root: the binder already holds it, so nothing is written.
        let out = commit_import(&conn, &[line("card-1", 3, None, None)], "set", None).unwrap();
        assert_eq!(
            (
                out.added,
                out.updated,
                out.removed,
                out.copies,
                out.left_in_folders
            ),
            (0, 0, 0, 0, 0)
        );
        assert_eq!(entry_count(&conn), 1, "no empty root row made and deleted");
    }

    /// Only copies of the line's **own** grain count as filed elsewhere — all ten terms but the
    /// folder. A foil or an LP copy in the binder is not a copy of a plain NM line.
    #[test]
    fn a_set_line_counts_only_copies_of_its_own_grain_as_filed_elsewhere() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        filed_in(&conn, "card-1", Some(binder), 3);
        conn.execute(
            "UPDATE collection_entries SET condition = 'LP' WHERE folder_id = ?1",
            params![binder],
        )
        .unwrap();

        let out = commit_import(&conn, &[line("card-1", 2, None, None)], "set", None).unwrap();
        assert_eq!((out.added, out.copies, out.left_in_folders), (1, 2, 0));
        assert_eq!(extras_of(&conn, root_id(&conn, "card-1")).0, 2);
    }

    /// **A `set` into a named folder is unchanged**: the file's number is that folder's row.
    #[test]
    fn a_set_into_a_folder_still_writes_the_files_number_into_that_folder() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let filed = filed_in(&conn, "card-1", Some(binder), 3);
        let root = filed_in(&conn, "card-1", None, 5);

        let out =
            commit_import(&conn, &[line("card-1", 1, None, None)], "set", Some(binder)).unwrap();
        assert_eq!((out.updated, out.copies, out.left_in_folders), (1, -2, 0));
        assert_eq!(extras_of(&conn, filed).0, 1);
        assert_eq!(
            extras_of(&conn, root).0,
            5,
            "the root is not the file's business here"
        );
    }

    /// Everything a preview must not move, read in one place.
    fn untouched(conn: &Connection) -> (Vec<Vec<rusqlite::types::Value>>, usize) {
        (
            crate::bulk_undo::table_image(conn, "collection_entries"),
            feed(conn).len(),
        )
    }

    /// Preview, check it wrote nothing, then commit — and answer both, for the comparison.
    fn preview_then_commit(
        conn: &Connection,
        items: &[CollectionImportItem],
        mode: &str,
        folder_id: Option<i64>,
    ) -> (ImportCommitOutcome, ImportCommitOutcome) {
        let before = untouched(conn);
        let preview = preview_import(conn, items, mode, folder_id).unwrap();
        assert_eq!(
            untouched(conn),
            before,
            "a preview writes nothing, feed included"
        );
        assert_eq!(preview.undo_id, None);
        let commit = commit_import(conn, items, mode, folder_id).unwrap();
        (preview, commit)
    }

    /// **The preview answers exactly what the commit then does** — the same walk, so this is a
    /// fence on [`Pass`] being the only difference — over every shape a file can take: new rows,
    /// a grain named twice, folds onto existing rows, `set` lowering, raising and zeroing, a
    /// `set` at the root around filed copies, and a `set` into a folder.
    #[test]
    fn the_preview_answers_what_the_commit_then_does_and_writes_nothing() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        filed_in(&conn, "card-1", Some(binder), 3);

        let shapes: Vec<(Vec<CollectionImportItem>, &str, Option<i64>)> = vec![
            (
                vec![
                    line("card-1", 2, Some(1), Some(r#"["a"]"#)),
                    line("card-1", 1, None, None),
                ],
                "add",
                None,
            ),
            (
                vec![
                    line("card-1", 1, None, Some(r#"["b"]"#)),
                    line("bolt-lea", 4, None, None),
                ],
                "add",
                None,
            ),
            (
                vec![
                    line("card-1", 5, None, None),
                    line("bolt-lea", 0, None, None),
                    line("bolt-jp", 2, None, None),
                    item("card-1", 1, "foil"),
                ],
                "set",
                None,
            ),
            (vec![line("card-1", 1, None, None)], "set", None),
            (vec![line("card-1", 7, None, None)], "set", Some(binder)),
            (vec![line("bolt-jp", 0, None, None)], "set", None),
        ];
        for (items, mode, folder_id) in shapes {
            let (preview, commit) = preview_then_commit(&conn, &items, mode, folder_id);
            assert_eq!(
                ImportCommitOutcome {
                    undo_id: None,
                    ..commit.clone()
                },
                preview,
                "{mode} into {folder_id:?}: {commit:?}"
            );
        }
    }

    /// And what the commit refuses, the preview refuses in the same words.
    #[test]
    fn a_preview_refuses_what_the_commit_refuses_in_its_words() {
        let conn = seeded();
        let removed = folder(&conn, "removed", "Recently removed");
        let cases: Vec<(Vec<CollectionImportItem>, &str, Option<i64>)> = vec![
            (vec![item("card-1", 1, "glitter")], "add", None),
            (vec![item("card-1", 0, "nonfoil")], "add", None),
            (vec![item("card-1", -1, "nonfoil")], "set", None),
            (vec![item("nope", 1, "nonfoil")], "add", None),
            (vec![line("card-1", 1, Some(-2), None)], "add", None),
            (vec![line("card-1", 1, None, Some("{"))], "add", None),
            (vec![item("card-1", 1, "nonfoil")], "replace", None),
            (vec![item("card-1", 1, "nonfoil")], "add", Some(404)),
            (vec![item("card-1", 1, "nonfoil")], "add", Some(removed)),
        ];
        for (items, mode, folder_id) in cases {
            let previewed = preview_import(&conn, &items, mode, folder_id).unwrap_err();
            let committed = commit_import(&conn, &items, mode, folder_id).unwrap_err();
            assert_eq!(previewed, committed);
        }
        assert_eq!(entry_count(&conn), 0);
    }

    /// **An import's undo puts back the exact rows it found** — the row it raised, the row it
    /// deleted (under its old id) and the row it made, gone again — and records one line saying
    /// so: the import's own kind and payload, marked, with the copies going the other way.
    #[test]
    fn an_import_can_be_undone_back_to_the_exact_rows_it_found() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        commit_import(
            &conn,
            &[line("card-1", 2, Some(1), Some(r#"["keep"]"#))],
            "add",
            None,
        )
        .unwrap();
        commit_import(&conn, &[line("bolt-lea", 5, None, None)], "add", None).unwrap();
        filed_in(&conn, "card-1", Some(binder), 1);
        let found = crate::bulk_undo::table_image(&conn, "collection_entries");

        let out = commit_import(
            &conn,
            &[
                line("card-1", 4, Some(4), Some(r#"["x"]"#)),
                line("bolt-lea", 0, None, None),
                line("bolt-jp", 2, None, None),
            ],
            "set",
            None,
        )
        .unwrap();
        assert_eq!((out.added, out.updated, out.removed), (1, 1, 1));
        let ticket = out
            .undo_id
            .expect("an import that changed rows offers an undo");

        let undone = crate::bulk_undo::undo(&conn, ticket).unwrap();
        assert_eq!((undone.scope, undone.restored), ("collection", 3));
        assert_eq!(
            crate::bulk_undo::table_image(&conn, "collection_entries"),
            found
        );

        let line = &feed(&conn)[0];
        assert_eq!(line.kind, crate::activity::IMPORT);
        assert_eq!(line.delta, -out.copies);
        assert_eq!(payload(line)["undo"], true);
        assert_eq!(payload(line)["cards"], 6);
    }

    /// An import into a deck's group answers no ticket: the same press wrote the deck's list,
    /// and an undo that took the copies back would leave the deck listing cards it holds none of.
    #[test]
    fn an_import_into_a_decks_group_offers_no_undo() {
        let conn = seeded();
        let group = folder(&conn, "deck", "Mono red");
        let out =
            commit_import(&conn, &[item("card-1", 2, "nonfoil")], "add", Some(group)).unwrap();
        assert_eq!(out.added, 1);
        assert_eq!(out.undo_id, None);
    }

    /// A row filed in a deck's group, and the deck's own sentence for touching it (issue #1537).
    fn in_a_deck(conn: &Connection, card_id: &str, finish: &str, quantity: i64) -> i64 {
        let group = folder(conn, "deck", "Mono red");
        let id = filed_in(conn, card_id, Some(group), quantity);
        conn.execute(
            "UPDATE collection_entries SET finish = ?2 WHERE id = ?1",
            params![id, finish],
        )
        .unwrap();
        id
    }

    fn quantity_at(conn: &Connection, id: i64) -> Option<i64> {
        conn.query_row(
            "SELECT quantity FROM collection_entries WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .unwrap()
    }

    /// **The stepper cannot change a deck's copies** (issue #1537 A and B): neither a `+`, which
    /// left a copy in the group the list did not claim, nor a `−` to zero, which deleted the
    /// deck's copy with the deck untouched. Both refuse in the deck's words and write nothing —
    /// no row moved and no feed line.
    #[test]
    fn the_stepper_cannot_change_a_copy_in_a_decks_group() {
        let conn = seeded();
        let id = in_a_deck(&conn, "bolt-lea", "nonfoil", 1);
        let history = feed(&conn).len();

        for asked in [2, 0, 1] {
            assert_eq!(
                set_quantity(&conn, id, asked).unwrap_err(),
                crate::collection_folders::ENTRY_IN_A_DECK,
                "set_quantity({asked})"
            );
        }
        assert_eq!(quantity_at(&conn, id), Some(1));
        assert_eq!(feed(&conn).len(), history);
    }

    /// **And the stepper's fence is the folder's kind, nothing wider**: a drawer the reader made,
    /// and `Recently removed`, which holds copies no deck claims any more, step as they always did.
    #[test]
    fn the_stepper_still_changes_copies_in_a_drawer_and_in_recently_removed() {
        let conn = seeded();
        for kind in ["user", "removed"] {
            let drawer = folder(&conn, kind, "Binder");
            let id = filed_in(&conn, "bolt-lea", Some(drawer), 1);
            assert_eq!(set_quantity(&conn, id, 3).unwrap().quantity, 3, "{kind}");
            assert!(set_quantity(&conn, id, 0).unwrap().removed, "{kind}");
        }
    }

    /// **An edit may not change the two things a deck reads** (issue #1537 C) — the finish and
    /// the count — and may change everything else: a grade or a note on a deck's copy is the
    /// reader correcting cardboard, and the deck's arithmetic never reads it. A patch that resends
    /// the values the row already holds is no change and is let through.
    #[test]
    fn an_edit_cannot_change_the_finish_or_the_count_of_a_copy_in_a_decks_group() {
        let conn = seeded();
        let id = in_a_deck(&conn, "bolt-jp", "nonfoil", 2);

        for patch in [
            EntryPatch {
                finish: Some("foil".to_owned()),
                ..EntryPatch::default()
            },
            EntryPatch {
                quantity: Some(3),
                ..EntryPatch::default()
            },
        ] {
            assert_eq!(
                update_entry(&conn, id, &patch).unwrap_err(),
                crate::collection_folders::ENTRY_IN_A_DECK
            );
        }
        let finish: String = conn
            .query_row(
                "SELECT finish FROM collection_entries WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            (finish.as_str(), quantity_at(&conn, id)),
            ("nonfoil", Some(2))
        );

        let kept = update_entry(
            &conn,
            id,
            &EntryPatch {
                finish: Some("nonfoil".to_owned()),
                quantity: Some(2),
                notes: Some("Played at the store championship".to_owned()),
                ..EntryPatch::default()
            },
        )
        .unwrap();
        assert_eq!((kept.id, kept.quantity), (id, 2));
    }

    /// **Nor may a repoint** (issue #1537 C): the deck reads its copies at its printing. The
    /// printing the row already holds is still the silent no-op it always was.
    #[test]
    fn a_copy_in_a_decks_group_cannot_change_its_printing() {
        let conn = seeded();
        let id = in_a_deck(&conn, "bolt-lea", "nonfoil", 1);
        let history = feed(&conn).len();

        assert_eq!(
            set_entry_printing(&conn, id, "bolt-jp").unwrap_err(),
            crate::collection_folders::ENTRY_IN_A_DECK
        );
        let card: String = conn
            .query_row(
                "SELECT card_id FROM collection_entries WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(card, "bolt-lea");
        assert_eq!(set_entry_printing(&conn, id, "bolt-lea").unwrap().id, id);
        assert_eq!(feed(&conn).len(), history);
    }

    /// **Nor may the collection's Remove** — alone, or anywhere in a bulk press, which refuses
    /// whole rather than removing the rest around the deck's copy: a press is one transaction.
    #[test]
    fn removing_a_copy_in_a_decks_group_is_refused_alone_and_in_a_bulk_press() {
        let conn = seeded();
        let held = in_a_deck(&conn, "bolt-lea", "nonfoil", 1);
        let loose = add_entry(&conn, &input("card-1", "nonfoil", 2)).unwrap().id;

        assert_eq!(
            remove_entry(&conn, held).unwrap_err(),
            crate::collection_folders::ENTRY_IN_A_DECK
        );
        assert_eq!(
            remove_entries(&conn, &[loose, held]).unwrap_err(),
            crate::collection_folders::ENTRY_IN_A_DECK
        );
        assert_eq!(quantity_at(&conn, held), Some(1));
        assert_eq!(
            quantity_at(&conn, loose),
            Some(2),
            "the press rolled back whole"
        );
        // And an id that names nothing is still the success it was.
        assert!(remove_entry(&conn, 4040).unwrap().removed);
    }

    /// **Several removals are one transaction and one feed line about no one card**, and an id
    /// that names nothing is skipped rather than refused.
    #[test]
    fn removing_several_entries_is_one_row_of_history_carrying_the_count() {
        let conn = seeded();
        let a = add_entry(&conn, &input("bolt-lea", "nonfoil", 2))
            .unwrap()
            .id;
        let b = add_entry(&conn, &input("bolt-jp", "foil", 3)).unwrap().id;
        let kept = add_entry(&conn, &input("card-1", "nonfoil", 1)).unwrap().id;
        let history = feed(&conn).len();

        let out = remove_entries(&conn, &[a, 4040, b, a]).unwrap();

        assert_eq!((out.removed, out.copies), (2, 5));
        assert!(out.undo_id.is_some());
        let rows = feed(&conn);
        assert_eq!(rows.len(), history + 1, "one line for the press");
        assert_eq!(rows[0].kind, crate::activity::REMOVE);
        assert_eq!((rows[0].card_id.as_deref(), rows[0].delta), (None, -5));
        assert_eq!(payload(&rows[0]), serde_json::json!({ "entries": 2 }));
        let left: Vec<i64> = conn
            .prepare("SELECT id FROM collection_entries")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(left, vec![kept]);
    }

    /// A one-row selection is the row menu's Remove and reads as one.
    #[test]
    fn removing_one_entry_through_the_bulk_door_records_the_single_removal_line() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Trade box");
        let id = add_entry(
            &conn,
            &EntryInput {
                folder_id: Some(binder),
                ..input("bolt-lea", "nonfoil", 4)
            },
        )
        .unwrap()
        .id;

        remove_entries(&conn, &[id]).unwrap();

        let rows = feed(&conn);
        assert_eq!(rows[0].kind, crate::activity::REMOVE);
        assert_eq!(rows[0].card_name.as_deref(), Some("Lightning Bolt"));
        assert_eq!(rows[0].delta, -4);
        assert_eq!(
            payload(&rows[0]),
            serde_json::json!({ "folder": "Trade box" })
        );
    }

    /// Nothing to remove is no change: no line and no ticket.
    #[test]
    fn removing_entries_that_are_not_there_records_nothing_and_offers_no_undo() {
        let conn = seeded();
        let out = remove_entries(&conn, &[]).unwrap();
        assert_eq!((out.removed, out.copies, out.undo_id), (0, 0, None));
        let out = remove_entries(&conn, &[404]).unwrap();
        assert_eq!((out.removed, out.copies, out.undo_id), (0, 0, None));
        assert!(feed(&conn).is_empty());
    }

    /// **Any failure takes the whole press back** — every delete, and no ticket.
    #[test]
    fn a_failed_bulk_removal_rolls_every_row_back_and_leaves_no_ticket() {
        let conn = seeded();
        let a = add_entry(&conn, &input("bolt-lea", "nonfoil", 2))
            .unwrap()
            .id;
        let b = add_entry(&conn, &input("bolt-jp", "foil", 3)).unwrap().id;
        let before = crate::bulk_undo::table_image(&conn, "collection_entries");
        refuse_activity(&conn);

        assert!(remove_entries(&conn, &[a, b]).is_err());

        allow_activity(&conn);
        assert_eq!(
            crate::bulk_undo::table_image(&conn, "collection_entries"),
            before
        );
        assert_eq!(crate::bulk_undo::tickets_held(), 0);
    }

    /// A bulk removal's undo brings every row back under its own id, and a second press is told
    /// the ticket is spent.
    #[test]
    fn a_bulk_removal_can_be_undone_under_the_same_ids() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let a = add_entry(&conn, &input("bolt-lea", "nonfoil", 2))
            .unwrap()
            .id;
        let b = add_entry(
            &conn,
            &EntryInput {
                folder_id: Some(binder),
                tags: Some(r#"["mine"]"#.to_owned()),
                notes: Some("from the prerelease".to_owned()),
                ..input("bolt-jp", "foil", 3)
            },
        )
        .unwrap()
        .id;
        let found = crate::bulk_undo::table_image(&conn, "collection_entries");

        let out = remove_entries(&conn, &[a, b]).unwrap();
        let undone = crate::bulk_undo::undo(&conn, out.undo_id.unwrap()).unwrap();

        assert_eq!(undone.restored, 2);
        assert_eq!(
            crate::bulk_undo::table_image(&conn, "collection_entries"),
            found
        );
        let line = &feed(&conn)[0];
        assert_eq!(
            (line.kind.as_str(), line.delta),
            (crate::activity::REMOVE, 5)
        );
        assert_eq!(
            payload(line),
            serde_json::json!({ "entries": 2, "undo": true })
        );
        assert_eq!(
            crate::bulk_undo::undo(&conn, out.undo_id.unwrap()).unwrap_err(),
            crate::bulk_undo::UNDO_GONE
        );
    }

    /// **An undo over a collection that has moved on is refused, and the ticket retired** — the
    /// reader added the same printing back after removing it, so putting the old row back would
    /// collide with the new one.
    #[test]
    fn an_undo_the_collection_has_moved_past_is_refused_and_retired() {
        let conn = seeded();
        let a = add_entry(&conn, &input("bolt-lea", "nonfoil", 2))
            .unwrap()
            .id;
        let out = remove_entries(&conn, &[a]).unwrap();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        let now = crate::bulk_undo::table_image(&conn, "collection_entries");

        let ticket = out.undo_id.unwrap();
        assert_eq!(
            crate::bulk_undo::undo(&conn, ticket).unwrap_err(),
            crate::bulk_undo::UNDO_STALE
        );
        assert_eq!(
            crate::bulk_undo::table_image(&conn, "collection_entries"),
            now
        );
        assert_eq!(
            crate::bulk_undo::undo(&conn, ticket).unwrap_err(),
            crate::bulk_undo::UNDO_GONE
        );
    }

    /// And one the import's own rows changed under: a quantity stepped after an import.
    #[test]
    fn an_import_undo_is_refused_once_a_row_it_wrote_has_changed() {
        let conn = seeded();
        let out = commit_import(&conn, &[line("card-1", 2, None, None)], "add", None).unwrap();
        set_quantity(&conn, root_id(&conn, "card-1"), 5).unwrap();

        assert_eq!(
            crate::bulk_undo::undo(&conn, out.undo_id.unwrap()).unwrap_err(),
            crate::bulk_undo::UNDO_STALE
        );
        assert_eq!(extras_of(&conn, root_id(&conn, "card-1")).0, 5);
    }

    // -----------------------------------------------------------------------------------
    // `breakdown` — the four dimensions a value widget cuts the collection by
    // -----------------------------------------------------------------------------------

    /// The marketplace every breakdown test quotes, named once so the seed's arithmetic below
    /// and [`CollectionQuery::default`]'s own marketplace cannot drift apart: the sum test
    /// compares a breakdown against a summary, and two different marketplaces would make that
    /// comparison meaningless rather than red.
    const TCG: crate::sorting::Marketplace = crate::sorting::Marketplace::Tcgplayer;

    /// Five printings and six entries, chosen so **each of the four dimensions splits the same
    /// sixteen copies a different way** — which is the only kind of seed a sum test can say
    /// anything on.
    ///
    /// | entry | set | rarity | identity | copies | worth |
    /// | --- | --- | --- | --- | --- | --- |
    /// | `r1` nonfoil | `lea` | common | `R` | 2 | 4.00 |
    /// | `r1` foil | `lea` | common | `R` | 1 | 10.00 |
    /// | `wu1` | `isd` | rare | `WU` | 3 | 15.00 |
    /// | `l1` (a land) | `isd` | uncommon | none | 4 | 2.00 |
    /// | `a1` (an artifact) | `isd` | uncommon | none | 1 | 0.25 |
    /// | `x1` | `ody` | special | `G` | 5 | — |
    ///
    /// Sixteen copies, **31.25** at TCGplayer. `x1` carries an empty `prices` object and is
    /// quoted by nobody, which is what makes a nullable `value` worth testing; `r1`'s two
    /// entries are one printing at two prices, which is what makes [`ENTRY_FINISH`]
    /// load-bearing rather than decorative.
    fn breakdown_seeded() -> Connection {
        let conn = crate::schema::memory_pair();
        conn.execute_batch(
            r#"INSERT INTO cards
                 (id,oracle_id,name,set_code,set_name,collector_number,lang,layout,
                  rarity,color_identity,finishes,prices,raw)
               VALUES
                 ('r1','o1','Mono Red','lea','Limited Edition Alpha','1','en','normal',
                  'common','R','["nonfoil","foil"]','{"usd":"2.00","usd_foil":"10.00"}','{}'),
                 ('wu1','o2','Two Colours','isd','Innistrad','2','en','normal',
                  'rare','WU','["nonfoil"]','{"usd":"5.00"}','{}'),
                 ('l1','o3','A Land','isd','Innistrad','3','en','normal',
                  'uncommon','','["nonfoil"]','{"usd":"0.50"}','{}'),
                 ('a1','o4','An Artifact','isd','Innistrad','4','en','normal',
                  'uncommon','','["nonfoil"]','{"usd":"0.25"}','{}'),
                 ('x1','o5','Nobody Quotes This','ody','Odyssey','5','en','normal',
                  'special','G','["nonfoil"]','{}','{}');"#,
        )
        .unwrap();

        add_entry(&conn, &input("r1", "nonfoil", 2)).unwrap();
        add_entry(&conn, &input("r1", "foil", 1)).unwrap();
        add_entry(&conn, &input("wu1", "nonfoil", 3)).unwrap();
        add_entry(&conn, &input("l1", "nonfoil", 4)).unwrap();
        add_entry(&conn, &input("a1", "nonfoil", 1)).unwrap();
        add_entry(&conn, &input("x1", "nonfoil", 5)).unwrap();
        conn
    }

    /// The whole point of the command: **a bar chart cannot disagree with the total printed
    /// above it.**
    ///
    /// Both figures, on every dimension. `cards` sums to [`CollectionSummary::total_cards`] and
    /// `value` sums to [`CollectionSummary::value`], because the breakdown groups over the
    /// *same* [`crate::sorting::price_expr`] fragment [`summarise`] sums rather than over a
    /// second spelling of it.
    ///
    /// **`None` is read as zero here, and this is the only place the two spellings meet.**
    /// [`BreakdownRow::value`] answers `None` where the header answers `0.0`, and the two
    /// arithmetics land on one number precisely because a bucket that priced nothing
    /// contributed nothing to the header either.
    ///
    /// **Then again with an orphan**, which is where a partition breaks if it is going to: a row
    /// whose printing has left `cards` reads NULL for its rarity, its colour identity and its
    /// set code all at once, so a `GROUP BY` that dropped such a row — or handed back a NULL
    /// key — would fail this on three dimensions at once. Deleting `x1`'s card row moves no
    /// money, because `x1` was never priced.
    #[test]
    fn every_dimension_sums_to_the_summary_total() {
        let conn = breakdown_seeded();
        let query = CollectionQuery {
            marketplace: TCG,
            ..Default::default()
        };

        for pass in ["whole", "with an orphan"] {
            let total = summarise(&conn, &query).unwrap();
            // Neither assertion below can pass vacuously.
            assert_eq!(total.total_cards, 16, "{pass}");
            assert!(
                (total.value - 31.25).abs() < 1e-9,
                "{pass}: {}",
                total.value
            );

            for dimension in ["rarity", "color", "set", "finish"] {
                let rows = breakdown(&conn, dimension, TCG).unwrap();
                assert!(
                    rows.len() > 1,
                    "{pass}/{dimension}: a dimension that does not split is not a breakdown"
                );
                let cards: i64 = rows.iter().map(|r| r.cards).sum();
                let value: f64 = rows.iter().map(|r| r.value.unwrap_or(0.0)).sum();
                assert_eq!(cards, total.total_cards, "{pass}/{dimension}");
                assert!(
                    (value - total.value).abs() < 1e-9,
                    "{pass}/{dimension}: {value} vs {}",
                    total.value
                );
                assert!(
                    rows.iter().all(|r| !r.key.is_empty()),
                    "{pass}/{dimension}: every bucket is named"
                );
            }

            conn.execute("DELETE FROM cards WHERE id = 'x1'", [])
                .unwrap();
        }
    }

    /// **A copy the marketplace cannot price counts in `cards` and leaves `value` NULL** —
    /// `None`, never `Some(0.0)`, which is [`BreakdownRow::value`]'s whole rule.
    ///
    /// And the case that proves it is a `sum()` rather than a flag: a bucket holding priced
    /// *and* unpriced copies is worth what it can price, exactly as the header is.
    #[test]
    fn an_unpriced_copy_counts_in_cards_and_leaves_value_null() {
        let conn = breakdown_seeded();

        let rarities = breakdown(&conn, "rarity", TCG).unwrap();
        let special = rarities
            .iter()
            .find(|r| r.key == "special")
            .expect("the unpriced card's own bucket");
        assert_eq!(
            special.cards, 5,
            "the copies are the reader's whether or not a feed quotes them"
        );
        assert_eq!(
            special.value, None,
            "an unpriced bucket is an em dash, not a zero"
        );

        // The same statement through a second dimension, so it is a fact about the query
        // rather than about one column.
        let sets = breakdown(&conn, "set", TCG).unwrap();
        assert_eq!(sets.iter().find(|r| r.key == "ody").unwrap().value, None);

        // A mixed bucket: fifteen nonfoil copies, five of which nobody quotes.
        let finishes = breakdown(&conn, "finish", TCG).unwrap();
        let nonfoil = finishes.iter().find(|r| r.key == "nonfoil").unwrap();
        assert_eq!(nonfoil.cards, 15);
        assert!(
            (nonfoil.value.unwrap() - 21.25).abs() < 1e-9,
            "{:?}",
            nonfoil.value
        );
    }

    /// **The `set` dimension is the one that carries a `name`**, because a set key is a code and
    /// only the corpus knows that `isd` is called *Innistrad*.
    ///
    /// The orphan half is the other side of that sentence, and is why the key falls back to the
    /// entry's own `set_code` — [`scope`]'s `Some("e")`, for that term's reason. A printing that
    /// has left `cards` takes its *name* with it and leaves behind the code the reader recorded
    /// owning, so the copies file under `ody` with no name rather than under a hole.
    #[test]
    fn the_set_dimension_returns_the_set_name_beside_the_code() {
        let conn = breakdown_seeded();

        let rows = breakdown(&conn, "set", TCG).unwrap();
        let isd = rows
            .iter()
            .find(|r| r.key == "isd")
            .expect("three printings share it");
        assert_eq!(isd.name.as_deref(), Some("Innistrad"));
        assert_eq!(isd.cards, 8);
        assert_eq!(
            rows.iter()
                .find(|r| r.key == "lea")
                .unwrap()
                .name
                .as_deref(),
            Some("Limited Edition Alpha")
        );

        // No other dimension invents one: the key is its own name, and the word that reaches a
        // screen is TypeScript's.
        for dimension in ["rarity", "color", "finish"] {
            assert!(
                breakdown(&conn, dimension, TCG)
                    .unwrap()
                    .iter()
                    .all(|r| r.name.is_none()),
                "{dimension} carried a name"
            );
        }

        conn.execute("DELETE FROM cards WHERE id = 'x1'", [])
            .unwrap();
        let orphaned = breakdown(&conn, "set", TCG).unwrap();
        let ody = orphaned
            .iter()
            .find(|r| r.key == "ody")
            .expect("the entry still records the set the copies were bought in");
        assert_eq!(ody.name, None, "the name left with the printing");
        assert_eq!(ody.cards, 5);
        // …and the same row is bucketed rather than dropped on a dimension whose column has
        // gone NULL with it.
        assert_eq!(
            breakdown(&conn, "rarity", TCG)
                .unwrap()
                .iter()
                .find(|r| r.key == "unknown")
                .map(|r| r.cards),
            Some(5)
        );
    }

    /// **A card with no colours is a bucket, not a gap.** The land and the artifact both land
    /// under `c`, the two-colour card under `multi`, and a mono-coloured card under its own
    /// stored letter — four keys that between them cover every row, which is what lets
    /// `every_dimension_sums_to_the_summary_total` hold on this dimension at all.
    ///
    /// `c.color_identity` is **concatenated letters and not a JSON array** (`crate::card_row`
    /// stores `"WU"`), so the bucket is a `length()` and never a `json_array_length`: read as
    /// JSON the column answers NULL on every row, and the whole collection would arrive in one
    /// bucket with the sums still adding up.
    #[test]
    fn the_colour_dimension_buckets_a_colourless_card_rather_than_dropping_it() {
        let conn = breakdown_seeded();
        let rows = breakdown(&conn, "color", TCG).unwrap();

        let colourless = rows
            .iter()
            .find(|r| r.key == "c")
            .expect("the land and the artifact are somewhere");
        assert_eq!(
            colourless.cards, 5,
            "four of the land and one of the artifact, in one bucket"
        );
        assert!((colourless.value.unwrap() - 2.25).abs() < 1e-9);

        let of = |key: &str| rows.iter().find(|r| r.key == key).map(|r| r.cards);
        assert_eq!(of("R"), Some(3), "one colour keys on that colour");
        assert_eq!(of("multi"), Some(3), "two or more do not");
        assert_eq!(of("G"), Some(5));

        let mut keys: Vec<&str> = rows.iter().map(|r| r.key.as_str()).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            ["G", "R", "c", "multi"],
            "no fifth bucket, and no empty key"
        );
    }

    /// **A row holding no copies contributes nothing — not to a bucket, and not *as* one.**
    ///
    /// Schema v24 lets an entry sit at zero, keeping its condition, its price and its
    /// acquisition story while the reader owns none of that printing today, so every aggregate
    /// over this table has to decide deliberately what such a row means. This one counts copies,
    /// which is [`CollectionSummary::total_cards`]' arithmetic — and a bar labelled *The List*
    /// over a card the reader traded away is worse than a missing bar, so the row does not
    /// conjure its own bucket either.
    ///
    /// The zero row is a printing that shares no bucket with anything in the seed on any of the
    /// four dimensions, and it is listed at 99.00 — so a query counting rows, or summing prices
    /// without the quantity beside them, would be red four ways over.
    #[test]
    fn a_zero_quantity_row_contributes_nothing() {
        let conn = breakdown_seeded();
        conn.execute_batch(
            r#"INSERT INTO cards
                 (id,oracle_id,name,set_code,set_name,collector_number,lang,layout,
                  rarity,color_identity,finishes,prices,raw)
               VALUES ('z1','o9','Traded Away','plst','The List','9','en','normal',
                       'bonus','B','["etched"]','{"usd_etched":"99.00"}','{}');"#,
        )
        .unwrap();
        let id = add_entry(&conn, &input("z1", "etched", 3)).unwrap().id;
        update_entry(
            &conn,
            id,
            &EntryPatch {
                quantity: Some(0),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            entry_count(&conn),
            7,
            "the row is still standing — which is what makes this test worth writing"
        );

        for (dimension, key) in [
            ("rarity", "bonus"),
            ("color", "B"),
            ("set", "plst"),
            ("finish", "etched"),
        ] {
            let rows = breakdown(&conn, dimension, TCG).unwrap();
            assert!(
                rows.iter().all(|r| r.key != key),
                "{dimension} conjured a {key} bucket out of a row holding no copies"
            );
            assert_eq!(
                rows.iter().map(|r| r.cards).sum::<i64>(),
                16,
                "{dimension}: the copies are the sixteen the reader owns"
            );
            assert!(
                (rows.iter().map(|r| r.value.unwrap_or(0.0)).sum::<f64>() - 31.25).abs() < 1e-9,
                "{dimension}: a copy nobody owns is worth nothing, whatever it is listed at"
            );
        }
    }

    /// **Four dimensions and no fifth.** The `&str` comes off the wire, and the only thing
    /// between it and the statement is that `match` — so a name it does not know is a sentence
    /// rather than an interpolation.
    #[test]
    fn an_unknown_dimension_is_refused() {
        let conn = breakdown_seeded();
        assert_eq!(
            breakdown(&conn, "sideboard", TCG).unwrap_err(),
            NOT_A_DIMENSION
        );
        for bad in [
            "",
            "colour",
            "RARITY",
            "c.rarity",
            "rarity; DROP TABLE collection_entries",
        ] {
            assert!(breakdown(&conn, bad, TCG).is_err(), "accepted {bad:?}");
        }
        // …and all four it does know are answerable, so the fence is a fence and not a wall.
        for good in ["rarity", "color", "set", "finish"] {
            assert!(breakdown(&conn, good, TCG).is_ok(), "refused {good}");
        }
    }

    /* ---------------------------------------------------------------------------------- *
     * The activity feed. One test per recording site, plus two of the three rules the spec
     * names — the deck-boundary one lives in `collection_folders`, beside the write it is
     * about.
     * ---------------------------------------------------------------------------------- */

    /// The whole feed, newest first — `MAX_LIMIT` so no assertion below can be true only
    /// because a row fell off the end of a short read.
    fn feed(conn: &Connection) -> Vec<crate::activity::ActivityEntry> {
        crate::activity::recent(conn, crate::activity::MAX_LIMIT).unwrap()
    }

    /// One feed row's payload as JSON. `activityText.ts` is the only *shipped* reader of a
    /// payload; these assertions are the contract it is written against.
    fn payload(entry: &crate::activity::ActivityEntry) -> serde_json::Value {
        serde_json::from_str(&entry.payload).unwrap()
    }

    #[test]
    fn adding_a_card_records_one_activity_row() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 3)).unwrap();

        let rows = feed(&conn);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].scope, crate::activity::COLLECTION);
        assert_eq!(rows[0].kind, crate::activity::ADD);
        assert_eq!(rows[0].delta, 3);
        assert_eq!(rows[0].card_id.as_deref(), Some("bolt-lea"));
        assert_eq!(rows[0].card_name.as_deref(), Some("Lightning Bolt"));
        assert_eq!(
            payload(&rows[0])["folder"],
            serde_json::Value::Null,
            "the root is a null folder, which draws no clause"
        );
        assert_eq!(payload(&rows[0])["finish"], "nonfoil");
    }

    /// The drawer is named by **name** rather than by id, because the feed outlives the folder.
    #[test]
    fn an_add_into_a_folder_names_the_folder() {
        let conn = seeded();
        let binder = crate::collection_folders::create_folder(&conn, None, "Binder A")
            .unwrap()
            .id;
        add_entry(
            &conn,
            &EntryInput {
                folder_id: Some(binder),
                ..input("bolt-jp", "foil", 1)
            },
        )
        .unwrap();

        let rows = feed(&conn);
        let add = rows
            .iter()
            .find(|r| r.kind == crate::activity::ADD)
            .expect("the add is in the feed");
        assert_eq!(payload(add)["folder"], "Binder A");
        assert_eq!(payload(add)["finish"], "foil");
    }

    #[test]
    fn a_quantity_change_records_the_two_numbers() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 4)).unwrap();
        set_quantity(&conn, added.id, 1).unwrap();

        let rows = feed(&conn);
        assert_eq!(rows.len(), 2, "the add and the change, and nothing else");
        assert_eq!(rows[0].kind, crate::activity::QUANTITY);
        assert_eq!(rows[0].delta, -3, "signed copies, not the new total");
        assert_eq!(payload(&rows[0])["from"], 4);
        assert_eq!(payload(&rows[0])["to"], 1);
    }

    /// A stepper taken to zero deletes the row, so the honest line is a **removal** — the
    /// reader cannot open a row to see that it went from 2 to 0.
    #[test]
    fn a_stepper_taken_to_zero_records_a_removal_and_not_a_quantity_change() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        set_quantity(&conn, added.id, 0).unwrap();

        let rows = feed(&conn);
        assert_eq!(rows[0].kind, crate::activity::REMOVE);
        assert_eq!(rows[0].delta, -2);
        assert_eq!(rows[0].card_name.as_deref(), Some("Lightning Bolt"));
    }

    #[test]
    fn removing_a_row_records_the_copies_that_left_and_the_drawer_they_left() {
        let conn = seeded();
        let binder = crate::collection_folders::create_folder(&conn, None, "Trade box")
            .unwrap()
            .id;
        let added = add_entry(
            &conn,
            &EntryInput {
                folder_id: Some(binder),
                ..input("bolt-lea", "nonfoil", 5)
            },
        )
        .unwrap();
        remove_entry(&conn, added.id).unwrap();

        let rows = feed(&conn);
        assert_eq!(rows[0].kind, crate::activity::REMOVE);
        assert_eq!(rows[0].delta, -5);
        assert_eq!(payload(&rows[0])["folder"], "Trade box");
    }

    /// An id that resolves to nothing is a success **and records nothing** — a delete that
    /// found no row deleted no row.
    #[test]
    fn removing_a_row_that_is_not_there_records_nothing() {
        let conn = seeded();
        remove_entry(&conn, 4242).unwrap();
        assert!(feed(&conn).is_empty());
    }

    #[test]
    fn an_edit_records_the_fields_it_named_and_no_copies() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        update_entry(
            &conn,
            added.id,
            &EntryPatch {
                condition: Some("LP".into()),
                notes: Some("bought at the prerelease".into()),
                ..Default::default()
            },
        )
        .unwrap();

        let rows = feed(&conn);
        assert_eq!(rows[0].kind, crate::activity::EDIT);
        assert_eq!(rows[0].delta, 0, "an edit is not about copies");
        assert_eq!(
            payload(&rows[0])["fields"],
            serde_json::json!(["condition", "notes"]),
            "camelCase, in the struct's own order — `activityText.ts` words them by splitting \
             on case rather than from a table"
        );
    }

    /// An edit onto a grain the collection already holds folds the two rows into one, and that
    /// is still **one** line: the reader pressed Save once.
    #[test]
    fn an_edit_that_folds_two_rows_records_one_edit() {
        let conn = seeded();
        add_entry(
            &conn,
            &EntryInput {
                condition: Some("NM".into()),
                ..input("bolt-lea", "nonfoil", 1)
            },
        )
        .unwrap();
        let lp = add_entry(
            &conn,
            &EntryInput {
                condition: Some("LP".into()),
                ..input("bolt-lea", "nonfoil", 2)
            },
        )
        .unwrap();
        update_entry(
            &conn,
            lp.id,
            &EntryPatch {
                condition: Some("NM".into()),
                ..Default::default()
            },
        )
        .unwrap();

        let edits: Vec<_> = feed(&conn)
            .into_iter()
            .filter(|r| r.kind == crate::activity::EDIT)
            .collect();
        assert_eq!(edits.len(), 1);
        assert_eq!(edits[0].card_name.as_deref(), Some("Lightning Bolt"));
    }

    /// **The spec's second rule.** A bulk operation records one row carrying its count — 40
    /// cards over 3 lines is one sentence, not three and certainly not forty.
    #[test]
    fn an_import_records_one_row_carrying_its_count() {
        let conn = seeded();
        let items = vec![
            item("bolt-lea", 20, "nonfoil"),
            item("bolt-jp", 15, "foil"),
            item("card-1", 5, "nonfoil"),
        ];
        commit_import(&conn, &items, "add", None).unwrap();

        let rows = feed(&conn);
        assert_eq!(rows.len(), 1, "one row for the whole file");
        assert_eq!(rows[0].kind, crate::activity::IMPORT);
        assert_eq!(rows[0].card_id, None, "an import is about no one card");
        assert_eq!(rows[0].card_name, None);
        assert_eq!(payload(&rows[0])["cards"], 40, "the copies the file named");
        assert_eq!(
            payload(&rows[0])["rows"],
            3,
            "the collection lines it wrote"
        );
        assert_eq!(rows[0].delta, 40, "and the copies the collection gained");
    }

    /// A `set` file that lowers a quantity is still one row, and its `delta` goes **down** —
    /// which is what a count of the rows it wrote could never say.
    #[test]
    fn a_set_import_that_lowers_a_quantity_records_a_negative_delta() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 10)).unwrap();
        commit_import(&conn, &[item("bolt-lea", 4, "nonfoil")], "set", None).unwrap();

        let import = feed(&conn)
            .into_iter()
            .find(|r| r.kind == crate::activity::IMPORT)
            .expect("the import row is in the feed");
        assert_eq!(payload(&import)["cards"], 4, "what the file said");
        assert_eq!(import.delta, -6, "what the collection actually lost");
    }

    /// A whole-collection wipe is one line too, and it does **not** clear the feed: history is
    /// not a card.
    #[test]
    fn clearing_the_collection_records_one_row_and_leaves_the_feed_standing() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 7)).unwrap();
        add_entry(&conn, &input("bolt-jp", "foil", 2)).unwrap();
        crate::reset::clear_collection(&conn).unwrap();

        let rows = feed(&conn);
        assert_eq!(rows.len(), 3, "two adds and one clear");
        assert_eq!(rows[0].kind, crate::activity::CLEAR);
        assert_eq!(payload(&rows[0])["cards"], 2, "two rows went");
        assert_eq!(rows[0].delta, -9, "and nine copies with them");
    }

    /// **The spec's third rule.** `record` never opens a transaction of its own, so a change
    /// that rolls back takes its history with it — the one direction a reader cannot check,
    /// because the row a lying line names is not there to disagree with it.
    #[test]
    fn a_rolled_back_change_leaves_no_activity_row() {
        let conn = seeded();
        let tx = conn.unchecked_transaction().unwrap();
        add_entry(&tx, &input("bolt-lea", "nonfoil", 3)).unwrap();
        assert_eq!(
            crate::activity::recent(&tx, 10).unwrap().len(),
            1,
            "the row is there inside the transaction"
        );
        drop(tx); // rusqlite rolls back a `Transaction` that is not committed.

        assert!(
            feed(&conn).is_empty(),
            "and it is gone with the change it described"
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM collection_entries", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0,
            "which is the same rollback, seen from the other table"
        );
    }

    /* ---------------------------------------------------------------------------------- *
     * `set_entry_printing` — issue #564, `set_wish_printing`'s tests one table over.
     * ---------------------------------------------------------------------------------- */

    /// The four printing columns of one row, as the table holds them.
    fn printing_columns(conn: &Connection, id: i64) -> (String, String, String, String) {
        conn.query_row(
            "SELECT card_id, set_code, collector_number, lang FROM collection_entries
              WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap()
    }

    /// **All four move together, and three of them come from `cards`.** `bolt-lea` to `bolt-jp`
    /// changes every one — set, number *and* language — so a write that refreshed only the id
    /// would leave a row printed as an English Alpha Bolt over a Japanese 4ED picture. And the
    /// reconciler's flag goes, because choosing a printing is the review it was asking for.
    #[test]
    fn set_entry_printing_repoints_a_row_and_refreshes_its_set_number_and_language() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        conn.execute(
            "UPDATE collection_entries SET needs_review = 'Scryfall merged this printing'
              WHERE id = ?1",
            params![added.id],
        )
        .unwrap();

        let change = set_entry_printing(&conn, added.id, "bolt-jp").unwrap();

        assert_eq!(
            change.id, added.id,
            "nothing folded, so the row keeps its id"
        );
        assert_eq!(change.quantity, 2);
        assert!(!change.removed);
        assert_eq!(
            printing_columns(&conn, added.id),
            ("bolt-jp".into(), "4ed".into(), "209".into(), "ja".into())
        );
        let review: Option<String> = conn
            .query_row(
                "SELECT needs_review FROM collection_entries WHERE id = ?1",
                params![added.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(review, None, "choosing a printing is the review");
    }

    #[test]
    fn set_entry_printing_refuses_a_card_the_database_does_not_have() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();

        let err = set_entry_printing(&conn, added.id, "bolt-unhinged").unwrap_err();

        assert_eq!(
            err,
            printing_of(&conn, "bolt-unhinged").unwrap_err(),
            "the same sentence `add_entry` gives the same fact"
        );
        assert_eq!(printing_columns(&conn, added.id).0, "bolt-lea");
    }

    /// A blank id is an empty text input rather than a printing, and a stale id is [`GONE`] —
    /// the module's word for an adjustment with nothing to adjust.
    #[test]
    fn set_entry_printing_refuses_a_blank_id_and_answers_gone_for_a_missing_row() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();

        assert_eq!(
            set_entry_printing(&conn, added.id, "  ").unwrap_err(),
            NO_PRINTING
        );
        assert_eq!(
            set_entry_printing(&conn, 4242, "bolt-jp").unwrap_err(),
            GONE
        );
    }

    /// **The fence `set_wish_printing` does not have and `deck::swap_printing` does**: a row is
    /// cardboard, and repointing it to another oracle card would claim copies of a card nobody
    /// owns. Refused before anything is written — the row, and the feed, are as they were.
    #[test]
    fn set_entry_printing_refuses_a_printing_of_a_different_card() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 4)).unwrap();
        let before = feed(&conn).len();

        let err = set_entry_printing(&conn, added.id, "card-1").unwrap_err();

        assert_eq!(err, not_the_same_card("Lightning Bolt", "Test Card"));
        assert_eq!(printing_columns(&conn, added.id).0, "bolt-lea");
        assert_eq!(feed(&conn).len(), before, "a refusal records nothing");
    }

    /// **A row whose printing has left `cards` can be moved**, and has to be: its oracle id is
    /// unknowable, and refusing on "cannot tell" would fence the copies onto a dead printing —
    /// the one row this write is the cure for.
    #[test]
    fn set_entry_printing_moves_a_row_whose_printing_has_left_the_card_database() {
        let conn = seeded();
        let orphan = filed_in(&conn, "bolt-gone", None, 3);

        let change = set_entry_printing(&conn, orphan, "bolt-jp").unwrap();

        assert_eq!(change.id, orphan);
        assert_eq!(
            printing_columns(&conn, orphan),
            ("bolt-jp".into(), "4ed".into(), "209".into(), "ja".into())
        );
    }

    /// The printing the row already holds changes nothing, and a feed line saying it did would
    /// describe a press that did not happen.
    #[test]
    fn set_entry_printing_to_the_printing_it_already_holds_is_a_no_op() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        let before = feed(&conn).len();

        let change = set_entry_printing(&conn, added.id, "bolt-lea").unwrap();

        assert_eq!(change.id, added.id);
        assert_eq!(change.quantity, 2);
        assert!(!change.removed);
        assert_eq!(feed(&conn).len(), before, "no edit row for no edit");
    }

    /// **A repoint onto a taken grain folds, and the answer names the survivor.** Two Alpha
    /// Bolts repointed onto three 4ED Bolts at the same finish, condition and folder are one row
    /// of five — `update_entry`'s collision, reached through the printing rather than a patch.
    #[test]
    fn set_entry_printing_folds_onto_a_row_the_grain_already_holds() {
        let conn = seeded();
        let lea = add_entry(
            &conn,
            &EntryInput {
                notes: Some("from the binder at the shop".into()),
                ..input("bolt-lea", "nonfoil", 2)
            },
        )
        .unwrap();
        let jp = add_entry(&conn, &input("bolt-jp", "nonfoil", 3)).unwrap();

        let change = set_entry_printing(&conn, lea.id, "bolt-jp").unwrap();

        assert_eq!(change.id, jp.id, "the answer names the surviving row");
        assert_eq!(change.quantity, 5, "the two quantities summed");
        assert!(!change.removed, "the copies are still in the collection");
        assert_eq!(entry_count(&conn), 1);
        let notes: Option<String> = conn
            .query_row(
                "SELECT notes FROM collection_entries WHERE id = ?1",
                params![jp.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            notes.as_deref(),
            Some("from the binder at the shop"),
            "`fold_entry`'s rule: the survivor had no note, so it takes the folded row's"
        );
    }

    /// **The folder is the grain's eleventh term, and the probe asks it.** A 4ED Bolt filed in a
    /// binder is not the row a root Alpha Bolt collides with — a fold that matched across
    /// folders would move copies out of a drawer the reader put them in on purpose.
    #[test]
    fn set_entry_printing_does_not_fold_across_folders() {
        let conn = seeded();
        let binder = crate::collection_folders::create_folder(&conn, None, "Binder A")
            .unwrap()
            .id;
        let filed = add_entry(
            &conn,
            &EntryInput {
                folder_id: Some(binder),
                ..input("bolt-jp", "nonfoil", 3)
            },
        )
        .unwrap();
        let root = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();

        let change = set_entry_printing(&conn, root.id, "bolt-jp").unwrap();

        assert_eq!(change.id, root.id, "repointed in place, not folded");
        assert_eq!(change.quantity, 2);
        assert_eq!(entry_count(&conn), 2);
        let held: i64 = conn
            .query_row(
                "SELECT quantity FROM collection_entries WHERE id = ?1",
                params![filed.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(held, 3, "the binder's row is left exactly as it was");
    }

    /// One `edit` row carrying the wishlist's own field word, named for the printing the reader
    /// was looking at when they pressed — and one on the folding path too, because the fold is
    /// the app's answer to the press and not a second thing that happened.
    #[test]
    fn set_entry_printing_records_one_printing_edit_on_both_paths() {
        let conn = seeded();
        let lea = add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();
        set_entry_printing(&conn, lea.id, "bolt-jp").unwrap();

        let rows = feed(&conn);
        assert_eq!(rows[0].scope, crate::activity::COLLECTION);
        assert_eq!(rows[0].kind, crate::activity::EDIT);
        assert_eq!(rows[0].delta, 0, "which printing a pile is, is not a count");
        assert_eq!(
            rows[0].card_id.as_deref(),
            Some("bolt-lea"),
            "read before the write"
        );
        assert_eq!(rows[0].card_name.as_deref(), Some("Lightning Bolt"));
        assert_eq!(payload(&rows[0])["fields"], serde_json::json!(["printing"]));

        // The fold: another Alpha Bolt row, repointed onto the 4ED row the first one became.
        let again = add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        set_entry_printing(&conn, again.id, "bolt-jp").unwrap();
        let edits = feed(&conn)
            .into_iter()
            .filter(|r| r.kind == crate::activity::EDIT)
            .count();
        assert_eq!(edits, 2, "one line per press, the folding one included");
    }

    /* ---------------------------------------------------------------------------------- *
     * Issue #550: a write and its feed row land together. Neither command wrapper opens a
     * transaction, so each door holds a savepoint of its own — and a feed insert that fails
     * must take the write back with it, or the reader's retry counts the copies twice.
     * ---------------------------------------------------------------------------------- */

    /// Make every `activity` insert fail, as a full disk or a locked table would — a temp
    /// trigger, so it lives on this connection only and [`allow_activity`] takes it away.
    fn refuse_activity(conn: &Connection) {
        conn.execute_batch(
            "CREATE TEMP TRIGGER refuse_activity BEFORE INSERT ON main.activity
             BEGIN SELECT RAISE(ABORT, 'the feed is full'); END;",
        )
        .unwrap();
    }

    fn allow_activity(conn: &Connection) {
        conn.execute_batch("DROP TRIGGER temp.refuse_activity")
            .unwrap();
    }

    /// The quantity on the one `bolt-lea` nonfoil row, or `None` when there is no such row.
    fn bolt_quantity(conn: &Connection) -> Option<i64> {
        conn.query_row(
            "SELECT quantity FROM collection_entries WHERE card_id = 'bolt-lea'",
            [],
            |r| r.get(0),
        )
        .optional()
        .unwrap()
    }

    #[test]
    fn a_failed_activity_row_takes_the_add_back_with_it() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 2)).unwrap();

        refuse_activity(&conn);
        assert!(add_entry(&conn, &input("bolt-lea", "nonfoil", 3)).is_err());
        assert_eq!(
            bolt_quantity(&conn),
            Some(2),
            "the fold rolled back with the feed row"
        );
        assert!(
            conn.is_autocommit(),
            "and the savepoint left no transaction open behind it"
        );

        allow_activity(&conn);
        add_entry(&conn, &input("bolt-lea", "nonfoil", 3)).unwrap();
        assert_eq!(
            bolt_quantity(&conn),
            Some(5),
            "the retry counts the three copies once"
        );
        assert_eq!(feed(&conn).len(), 2, "one line per add that landed");
    }

    /// The first add of a printing is an `INSERT` rather than a fold, and it goes too.
    #[test]
    fn a_failed_activity_row_leaves_no_new_row_behind() {
        let conn = seeded();
        refuse_activity(&conn);
        assert!(add_entry(&conn, &input("bolt-lea", "nonfoil", 3)).is_err());
        assert_eq!(bolt_quantity(&conn), None);
    }

    #[test]
    fn a_failed_activity_row_takes_the_quantity_change_back_with_it() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 4)).unwrap();

        refuse_activity(&conn);
        assert!(set_quantity(&conn, added.id, 1).is_err());
        assert_eq!(bolt_quantity(&conn), Some(4), "the update rolled back");
        assert!(set_quantity(&conn, added.id, 0).is_err());
        assert_eq!(
            bolt_quantity(&conn),
            Some(4),
            "and so did the zero's delete"
        );

        allow_activity(&conn);
        set_quantity(&conn, added.id, 1).unwrap();
        assert_eq!(bolt_quantity(&conn), Some(1));
    }

    #[test]
    fn a_failed_activity_row_takes_the_removal_back_with_it() {
        let conn = seeded();
        let added = add_entry(&conn, &input("bolt-lea", "nonfoil", 4)).unwrap();

        refuse_activity(&conn);
        assert!(remove_entry(&conn, added.id).is_err());
        assert_eq!(
            bolt_quantity(&conn),
            Some(4),
            "the row is still there to remove"
        );

        allow_activity(&conn);
        remove_entry(&conn, added.id).unwrap();
        assert_eq!(bolt_quantity(&conn), None);
    }

    /// **The savepoint nests**, which is why it is one rather than a transaction: a failure
    /// inside a caller's transaction undoes that one write and leaves the caller's others, and
    /// the transaction is still the caller's to commit.
    #[test]
    fn a_failed_add_inside_a_callers_transaction_undoes_only_itself() {
        let conn = seeded();
        let tx = conn.unchecked_transaction().unwrap();
        add_entry(&tx, &input("bolt-lea", "nonfoil", 2)).unwrap();
        refuse_activity(&tx);
        assert!(add_entry(&tx, &input("bolt-jp", "foil", 1)).is_err());
        allow_activity(&tx);
        tx.commit().unwrap();

        assert_eq!(
            bolt_quantity(&conn),
            Some(2),
            "the caller's first write committed"
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM collection_entries WHERE card_id = 'bolt-jp'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0,
            "and the failed one did not"
        );
        assert_eq!(feed(&conn).len(), 1);
    }

    /// Every write in this module goes through
    /// [`crate::collection_source::with_write_owned`], and this is what that
    /// buys: the facet index's `owned` dimension is true again by the time the command
    /// answers, so the panel the user is looking at does not grey out "Owned" for a card they
    /// have just added.
    ///
    /// And **only on success**, which is asserted on the published `Arc`'s identity rather
    /// than on its contents: a refusal changed no rows, so a refresh after one arrives at the
    /// same counts and a count is therefore blind to whether the work was done. A new `Arc` is
    /// the only visible trace of ~1 MB of index copied to learn nothing. (Measured: with the
    /// `is_ok` guard removed, the count assertion still passes and this one fails.)
    ///
    /// The refusal is [`GONE`] rather than [`crate::db::BUSY`]: a busy write would need the
    /// lock held from another thread, and the point being pinned is the same either way.
    #[test]
    fn a_write_that_lands_refreshes_the_owned_facet_and_one_that_is_refused_does_not() {
        let state = crate::index::fixtures::state_with_seeded_cards("collection-owned");
        crate::index::lifecycle::build_now(&state).unwrap();
        let before = crate::index::lifecycle::current(&state).unwrap();
        assert_eq!(before.owned.count(), 0);

        crate::collection_source::with_write_owned(&state, |c| {
            add_entry(c, &input("1", "nonfoil", 2))
        })
        .unwrap();
        let refreshed = crate::index::lifecycle::current(&state).unwrap();
        assert_eq!(
            refreshed.owned.count(),
            1,
            "the index has to know about the row the command just wrote"
        );

        let refused =
            crate::collection_source::with_write_owned(&state, |c| set_quantity(c, 4_242, 3));
        assert_eq!(refused.unwrap_err(), GONE);
        let after = crate::index::lifecycle::current(&state).unwrap();
        assert!(
            std::sync::Arc::ptr_eq(&refreshed, &after),
            "a refused write must not republish the index at all"
        );
        assert_eq!(after.owned.count(), 1);
    }

    /// The rows a batch add is compared on: the grain's card, finish and folder, and the copies.
    fn added_rows(conn: &Connection) -> Vec<(String, String, Option<i64>, i64)> {
        conn.prepare(
            "SELECT card_id, finish, folder_id, quantity FROM collection_entries ORDER BY id",
        )
        .unwrap()
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
    }

    /// **A batch leaves the rows N single adds leave** — the quantities fold on the grain and each
    /// item lands in the folder it names.
    #[test]
    fn a_batch_add_lands_what_the_single_adds_land() {
        let items = |binder: i64| {
            vec![
                input("bolt-lea", "nonfoil", 2),
                input("bolt-lea", "nonfoil", 3),
                EntryInput {
                    folder_id: Some(binder),
                    ..input("bolt-lea", "nonfoil", 1)
                },
                EntryInput {
                    folder_id: Some(binder),
                    ..input("bolt-jp", "foil", 4)
                },
                input("card-1", "nonfoil", 1),
            ]
        };
        let one_by_one = seeded();
        let binder = folder(&one_by_one, "user", "Binder");
        for item in items(binder) {
            add_entry(&one_by_one, &item).unwrap();
        }
        let batched = seeded();
        let binder = folder(&batched, "user", "Binder");

        let out = add_entries(&batched, &items(binder)).unwrap();

        assert_eq!(added_rows(&batched), added_rows(&one_by_one));
        assert_eq!((out.added, out.copies), (5, 11));
        assert!(out.refused.is_empty());
        assert!(out.undo_id.is_some());
    }

    /// **A refused item is skipped and reported by its index, in the single add's own sentence**,
    /// while the items around it land.
    #[test]
    fn a_batch_add_skips_and_reports_a_refused_item() {
        let conn = seeded();
        let deck_group = folder(&conn, "deck", "Mono red");
        let items = vec![
            input("bolt-lea", "nonfoil", 2),
            input("bolt-unhinged", "nonfoil", 1),
            input("card-1", "nonfoil", 1),
            input("card-1", "nonfoil", 0),
            EntryInput {
                folder_id: Some(deck_group),
                ..input("bolt-jp", "nonfoil", 1)
            },
            input("bolt-jp", "shiny", 1),
        ];

        let out = add_entries(&conn, &items).unwrap();

        let expected: Vec<BulkRefusal> = [1usize, 3, 4, 5]
            .into_iter()
            .map(|index| BulkRefusal {
                index,
                reason: add_entry(&conn, &items[index]).unwrap_err(),
            })
            .collect();
        assert_eq!(out.refused, expected);
        assert_eq!(out.refused[2].reason, FOLDER_NOT_YOURS);
        assert_eq!((out.added, out.copies), (2, 3));
        assert_eq!(
            added_rows(&conn),
            vec![
                ("bolt-lea".to_owned(), "nonfoil".to_owned(), None, 2),
                ("card-1".to_owned(), "nonfoil".to_owned(), None, 1),
            ]
        );
    }

    /// **Many items are one feed row about no one card**, carrying the copies, the rows they
    /// landed on and the one folder they share — an `add`, never an `import`.
    #[test]
    fn a_batch_add_records_one_run_row() {
        let conn = seeded();
        let binder = folder(&conn, "user", "Binder");
        let filed = |card: &str, n: i64| EntryInput {
            folder_id: Some(binder),
            ..input(card, "nonfoil", n)
        };

        add_entries(
            &conn,
            &[
                filed("bolt-lea", 2),
                filed("bolt-lea", 1),
                filed("card-1", 4),
            ],
        )
        .unwrap();

        let rows = feed(&conn);
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (
                rows[0].kind.as_str(),
                rows[0].card_name.as_deref(),
                rows[0].delta
            ),
            (crate::activity::ADD, None, 7)
        );
        assert_eq!(
            payload(&rows[0]),
            serde_json::json!({ "cards": 7, "rows": 2, "folder": "Binder" })
        );

        // Items in different drawers name none.
        add_entries(
            &conn,
            &[input("bolt-lea", "nonfoil", 1), filed("card-1", 1)],
        )
        .unwrap();
        assert_eq!(
            payload(&feed(&conn)[0]),
            serde_json::json!({ "cards": 2, "rows": 2, "folder": null })
        );
    }

    /// **A batch of one is the single add's event** — the same card, payload and delta.
    #[test]
    fn a_batch_add_of_one_records_the_single_add_row() {
        let single = seeded();
        let batched = seeded();
        let item = EntryInput {
            folder_id: Some(folder(&single, "user", "Binder")),
            ..input("bolt-jp", "foil", 2)
        };
        folder(&batched, "user", "Binder");
        add_entry(&single, &item).unwrap();

        // The refused item around it does not change what the landed one says.
        add_entries(&batched, &[input("nope", "nonfoil", 1), item]).unwrap();

        let (want, got) = (&feed(&single)[0], &feed(&batched)[0]);
        assert_eq!(feed(&batched).len(), 1);
        assert_eq!(
            (
                &got.kind,
                &got.card_id,
                &got.card_name,
                got.delta,
                payload(got)
            ),
            (
                &want.kind,
                &want.card_id,
                &want.card_name,
                want.delta,
                payload(want)
            )
        );
    }

    /// **The ticket takes the whole batch back** — the folded row to its old quantity and the new
    /// rows out — and the feed says what was undone.
    #[test]
    fn a_batch_add_can_be_undone_whole() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        let before = crate::bulk_undo::table_image(&conn, "collection_entries");

        let out = add_entries(
            &conn,
            &[
                input("bolt-lea", "nonfoil", 2),
                input("card-1", "foil", 3),
                input("bolt-jp", "nonfoil", 1),
            ],
        )
        .unwrap();
        let undone = crate::bulk_undo::undo(&conn, out.undo_id.unwrap()).unwrap();

        assert_eq!(undone.restored, 3);
        assert_eq!(
            crate::bulk_undo::table_image(&conn, "collection_entries"),
            before
        );
        let line = &feed(&conn)[0];
        assert_eq!((line.kind.as_str(), line.delta), (crate::activity::ADD, -6));
        assert_eq!(
            payload(line),
            serde_json::json!({ "cards": 6, "rows": 3, "folder": null, "undo": true })
        );
    }

    /// Nothing sent, or nothing landed: no change, no line, no ticket.
    #[test]
    fn a_batch_add_of_nothing_writes_nothing() {
        let conn = seeded();
        let none = add_entries(&conn, &[]).unwrap();
        assert_eq!((none.added, none.copies, none.undo_id), (0, 0, None));
        assert!(none.refused.is_empty());

        let refused = add_entries(&conn, &[input("nope", "nonfoil", 1)]).unwrap();
        assert_eq!((refused.added, refused.undo_id), (0, None));
        assert_eq!(refused.refused.len(), 1);

        assert!(added_rows(&conn).is_empty());
        assert!(feed(&conn).is_empty());
        assert_eq!(crate::bulk_undo::tickets_held(), 0);
    }

    /// **A failure that is not an item's fails the whole call** and leaves nothing behind — here
    /// the feed row, written after every item has landed.
    #[test]
    fn a_batch_add_that_cannot_record_lands_nothing() {
        let conn = seeded();
        add_entry(&conn, &input("bolt-lea", "nonfoil", 1)).unwrap();
        let before = crate::bulk_undo::table_image(&conn, "collection_entries");
        refuse_activity(&conn);

        let failed = add_entries(
            &conn,
            &[input("bolt-lea", "nonfoil", 2), input("card-1", "foil", 1)],
        );

        allow_activity(&conn);
        assert!(failed.is_err());
        assert_eq!(
            crate::bulk_undo::table_image(&conn, "collection_entries"),
            before
        );
        assert_eq!(crate::bulk_undo::tickets_held(), 0);
    }
}

/// **The test scaffolding this module's tests share with the ones `src-tauri` still holds** —
/// behind the `testing` feature, which no build ships. At the foot of the file, below
/// `mod tests`, because `scripts/coverage-rust.ts` counts everything from the first column-0
/// `#[cfg(test)]` down as test code.
#[cfg(any(test, feature = "testing"))]
pub mod fixtures {
    use super::*;

    pub fn input(card_id: &str, finish: &str, quantity: i64) -> EntryInput {
        EntryInput {
            card_id: card_id.to_owned(),
            finish: finish.to_owned(),
            quantity,
            ..Default::default()
        }
    }
}
