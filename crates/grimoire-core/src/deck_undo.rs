//! Undo and redo for the deck editor: the journal, and the primitives it replays.
//!
//! Three decisions shape this module, and each one is a thing that goes wrong if it is
//! reversed:
//!
//! * **A step restores rows; it does not run a command backwards.** There is no
//!   `unmove_card`, no `unswap_printing`. A step names a **scope** — the cells of `deck_cards`
//!   the write was about — and the rows that were in it, and applying the step deletes exactly
//!   that scope and inserts exactly those rows. That is what makes the swap's *fold* reversible
//!   (two rows became one; the step carries both), what makes a category delete reversible (the
//!   CASCADE took the cards; the step carries them), and what makes every one of these
//!   idempotent. An inverse-command design would need `deck_import_commit` to have an inverse,
//!   and it has none: `replace` cleared rows nothing recorded.
//! * **[`record_step`] is called inside the caller's transaction and never opens its own.**
//!   [`crate::deck_audit::record`]'s rule, for a sharper version of its reason. An audit row
//!   that outlives its change is a history that lies; a *step* that outlives its change is a
//!   reversal that would be applied into a deck that never had it done, and unlike the history
//!   row nobody would read it first.
//! * **Rust restores facts; it draws no conclusion about them.** Nothing here consults
//!   `autoCategoryFor`, decides which pile a card belongs in, or words a sentence — restoring
//!   the exact rows that were there is data plumbing, which is the side of CLAUDE.md's boundary
//!   this belongs on. `auditText.ts` is still the only thing that words an undo.
//!
//! # The cursor, and why the redo stack is not in this table
//!
//! `deck_undo.undone_at` is NULL while a change is still applied, and the cursor is the newest
//! row of a deck that is still NULL ([`next_undo`]). It **persists**, so undo survives a restart
//! and carries on below where it stopped — "as far back as the history allows".
//!
//! **The redo stack is the webview's, and the table only says which id may come off it.** A redo
//! stack is the *reader's* position in a session, not a fact about the deck: the webview holds
//! the ids it has just undone and hands one back to `deck_redo_apply`, and closing the window
//! throws them away — a database-backed redo would resurrect a fortnight-old branch of edits the
//! reader had forgotten making. What the table *does* answer is [`next_redo`], undo's cursor
//! mirrored: the one undone step a redo may take, so an id from a window that another window has
//! overtaken is refused rather than applied out of order.
//!
//! # A reversal is checked against the deck before it writes anything
//!
//! **Not every write to `deck_cards` files a step**: the cut and the Collection tab's filing
//! (`collection_alloc`), a sync pull, another deck's filing that took a copy from this one, and
//! Scryfall's reconcile all change rows with no step. So the cursor alone cannot say the deck
//! still looks the way a step left it, and a step applied blindly deletes its scope and inserts
//! its rows over whatever those writes did. [`apply_reversal`] therefore checks the side it is
//! moving *away from* against the database first — an undo needs the deck to hold the step's
//! redo side, a redo its undo side — and refuses when it does not. What each op kind compares is
//! [`holds`]' to say; what a delete being applied may take is [`deletes_hold`]'s.
//!
//! **A refused undo retires its step; a refused redo changes nothing.** The undo's step is the
//! cursor, and a cursor that refuses is refused again at every press after it: nothing older in
//! the deck could ever be undone. So the refusal deletes that one `deck_undo` row (the history
//! row stays), says [`RETIRED`], and the next Ctrl+Z is the change below it — and a write that
//! *fails* is a refusal too, rolled back to a savepoint first. A redo is the webview's id and the
//! webview drops it on any refusal, so there is nothing to retire; it says [`MOVED_ON`].
//!
//! **`undone_at` is an ordinal, not a time.** An undo stamps `max(now, newest in this deck + 1)`,
//! so it reads as roughly when, but what [`next_redo`] relies on is that it strictly increases
//! within a deck.
//!
//! # An undo is a `deck` audit row and adds no kind
//!
//! [`crate::schema::AUDIT_KINDS`] stays at nine. `deck_audit.kind`'s CHECK cannot be altered —
//! SQLite has no `ALTER … CHECK` — so a tenth word means rebuilding every reader's whole deck
//! history for a spelling. [`crate::import::commit_import`] met this first and reused
//! `add`/`remove` with a keyed payload; this reuses `deck` with
//! `{"field":"undo"|"redo","of":<audit_id>}` — plus `"covers":<n>` for a batch's step that took
//! back more than its one keyed row ([`Step::covers`]). `auditText.ts`'s `deckLine` already answers an
//! unrecognised field with "Changed the deck", so an older build degrades to a true sentence
//! rather than to a hole.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap, HashSet};

/// What an apply says when the id it was handed is not the deck's cursor (or, for a redo, not
/// [`next_redo`]), or when a redo finds the deck no longer the way the undo left it.
///
/// The id travels from the webview rather than being implied, so a window showing a stale
/// toolbar cannot undo something it was not looking at. The sentence names the situation rather
/// than the id, because the reader's next act is to look at the history and not to debug.
pub const MOVED_ON: &str =
    "That is not the most recent change any more — the deck has been edited since. \
     Open the history to see what happened.";

/// What an undo says when the step at the cursor can no longer be applied, and has been taken off
/// the undo list for it.
///
/// **Not [`MOVED_ON`], because that sentence would be false here and the difference is the next
/// press.** The step *is* the most recent change; what happened is that it was discarded, and the
/// Undo button now names an older one. A reader told "not the most recent change" presses Ctrl+Z
/// again to retry — and undoes that older change without meaning to.
pub const RETIRED: &str = "That change can no longer be undone — the deck has changed since, \
     so it was taken off the undo list.";

/// What an apply says when there is nothing at the cursor at all.
pub const NOTHING_TO_UNDO: &str = "There is nothing left to undo in this deck.";

/// What a redo says when the step it was handed is not undone.
pub const NOTHING_TO_REDO: &str = "That change has not been undone, so there is nothing to redo.";

/// What a step says when a row it was told to change back is not there.
///
/// A fence against a **refactor**, like [`DECK_FIELDS`]: the strict-stack cursor means a step
/// is only ever applied to the deck it was recorded against, in order, so a patch that finds
/// nothing is a step built wrong at its call site — and the alternative is a `0 rows changed`
/// that reports success and leaves the reader's deck half-reverted.
pub const MISSING_ROW: &str =
    "That change cannot be undone: part of what it changed is no longer in the deck.";

/// The `decks` columns a [`Op::Deck`] step may write, and the whole of the fence around it.
///
/// A step is JSON that came out of this database, so this is a fence against a **refactor**
/// rather than against a user — the same standing [`crate::deck_audit::record`]'s kind check
/// has. What it buys is that a column added to `decks` later cannot be written by a step
/// recorded before anyone thought about whether undoing it is meaningful: it has to be added
/// here on purpose.
///
/// **`updated_at` is deliberately absent.** Undo is an edit like any other and moves the deck to
/// the top of a gallery sorted by "most recently touched", because that is what happened.
const DECK_FIELDS: &[&str] = &[
    "name",
    "format_key",
    // Schema v18, and on the list for the same reason `format_key` is: it is a deck-level answer
    // an ordinary `deck_update` writes and an ordinary history row records, so a Ctrl+Z that
    // left it alone would put a deck's format back and leave the platform the same press moved.
    "game_key",
    "description",
    // **`notes` was here until user schema v43 and is deliberately not replaced.** The column
    // is gone — one paragraph became [`Op::Notes`]' many rows — and `notes_open` is not its
    // successor on this list any more than `tokens_open` or `stats_open` are on it: a
    // disclosure is not an audited edit, so there is nothing for a Ctrl+Z to put back.
    // User schema v56's `curve_creatures` (the Mana curve's creature split) is absent on the
    // same terms: how a chart is drawn has no history row either.
    // User schema v58's `todos_open` is absent on the same terms: the band's disclosure is a
    // disclosure. So was v58's `todos`, which v59 turned into `deck_todo_lists` rows — and those
    // record no step either, no `Op` for them and none owed: the editor's own Ctrl+Z is a list's
    // undo (`crate::deck_todos`), and a deck delete's cascade takes its lists unrestored.
    // `token_stack` (user schema v47) was absent on the same terms — a view setting with no
    // history row — and user schema v52 dropped the column for `token_mode`, below, which is
    // not a view setting and is on this list.
    "cover_card_id",
    "cover_kind",
    // **Retired, and it must stay on this list until the column itself goes.** Nothing has
    // written `decks.cover_image_path` since custom deck covers were removed on 2026-08-31, so
    // every step recorded from then on carries the same value it read. That is not a reason to
    // drop it: `read_deck_row` records *all* of `DECK_FIELDS` into every step, so every step
    // already on a reader's disk names this column — and `apply` refuses a step naming a field
    // that is not here. Measured by handing `apply` an `Op::Deck` naming only this column: it
    // answers `Ok(())` with the entry present and
    // "`cover_image_path` is not a deck column an undo step may write" without it. So taking it
    // off breaks Ctrl+Z on every deck edit made before the upgrade, on every existing database.
    "cover_image_path",
    "folder_id",
    "theory_enabled",
    // Schema v40's deck kind, beside the other half of the pair it spells. On the list for
    // `theory_enabled`'s reason and for one more of its own: `deck::update_deck` writes **both**
    // columns whenever either is turned on, so a list carrying one and not the other would let
    // Ctrl+Z put a deck's plan back while leaving it virtual — which is `1/1`, the one pair of
    // these two booleans that names no kind at all. The two are on this list together or the
    // journal can produce a deck nothing can read.
    //
    // **Undoing the flag puts the column, the group row and the copies back** (issue #1768).
    // Becoming virtual files the deck's copies into `Recently removed`, records them in
    // `deck_parked_copies` and deletes its `collection_folders` group; ceasing to be makes the
    // group again and takes back every parked copy still waiting there. `apply` settles the group
    // row with the column (`deck::settle_deck_group`, issue #1113) — the column alone left a deck
    // undone to Virtual still holding a group the next switch to Regular collided with, and one
    // undone to Regular with no group to hold anything — and the settle is the press's own act in
    // each direction, so Ctrl+Z on an accidental switch to Virtual brings the cardboard back too.
    // Until #1768 the copies stayed in `Recently removed` because nothing recorded which of a
    // shared holding area's copies had been this deck's, and a step back to Virtual over a group
    // holding copies was refused; the ledger is that record, so the step parks them instead.
    "virtual_only",
    "archived",
    "separate_x_group",
    "default_category_id",
    // Schema v26, and on the list for the same reason `game_key` is: it is a deck-level answer
    // an ordinary `deck_update` writes and an ordinary history row records, so a Ctrl+Z that
    // left it alone would put a deck's format back and leave the bracket the same press moved.
    "bracket",
    // Schema v38's two and v39's third, on the list for the same reason `game_key` and
    // `bracket` are: all three are
    // deck-level answers an ordinary `deck_update` writes and an ordinary history row records,
    // so a Ctrl+Z that left them alone would put a deck's format back and leave the theory marks
    // the same press moved.
    //
    // **All three, never a subset.** They are three independent switches and one Save can move
    // every one of them, so a
    // list carrying only some would restore part of one press — which is worse than
    // restoring none of it, because the drawer would still name the change it had not undone.
    "theory_mark_exact",
    "theory_mark_name",
    "theory_mark_unplanned",
    // Schema v49's managed-wishlist mode — an ordinary `deck_update` answer with a history row.
    "managed_wishlist_mode",
    // User schema v57's tokens switch beside it (issue #617), on the list with it for
    // `theory_mark_*`'s reason: one Save of Deck settings can move both, and a Ctrl+Z that put the
    // mode back and left the switch would restore half of one press.
    "managed_wishlist_tokens",
    // User schema v51's rail index — an arrangement, like a category's `sort_order`: the reader
    // moved the pile and Ctrl+Z moves it back.
    "token_rail_index",
    // User schema v52's token mode — `managed`, `collection` or `hidden` — and on the list for
    // the rail index's reason: a mode is an arrangement the reader chose for this deck, an
    // ordinary `deck_update` writes it with a history row, and a Ctrl+Z that left it alone
    // would put a settings press back and leave the pile shown or hidden where the press put
    // it. It replaced `token_stack`, which was a view setting and never on this list.
    "token_mode",
    // User schema v62's deck tags (issue #834) — the reader's own words about the deck, written
    // by an ordinary `deck_update` with a history row, so on the list for `game_key`'s reason. A
    // step carries the column's JSON text as it stood, never a parsed list: what Ctrl+Z puts back
    // is byte for byte what the press replaced, spelling and order included.
    "tags",
    "last_variant",
    "last_group_by",
    "last_sort_by",
];

/// The [`DECK_FIELDS`] that `deck::set_view_state` writes on every tab switch, with no history
/// row and no step.
///
/// **They never refuse a reversal.** A step that moved one (the theory switch moves
/// `last_variant`) still writes it back, but [`holds`] does not compare them: switching tabs is
/// not an edit, and a Ctrl+Z that depended on which tab was open since would be refused for a
/// reason the reader cannot see.
const VIEW_FIELDS: &[&str] = &["last_variant", "last_group_by", "last_sort_by"];

/// One `deck_cards` row, as a step carries it.
///
/// **`id`, `created_at` and `updated_at` are deliberately not here.** A restored row is a new
/// row: nothing in the schema points at `deck_cards.id` at all, so carrying the old id would buy
/// nothing and would collide the first time an id had been reused. `created_at` would claim the
/// row had been there all along, which is the one thing about it that is not true.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardRow {
    pub category_id: i64,
    pub variant: String,
    pub card_id: String,
    pub set_code: String,
    pub collector_number: String,
    pub lang: String,
    pub name: String,
    /// Which label the card wore — `tag_id` in the column, and `tagId` in this key, until
    /// schema v33.
    ///
    /// **`#[serde(alias = "tagId")]` is what lets a step written before that rung still read.**
    /// It sits on the field and not only on [`Op::Labels`] because this key is on *every
    /// card-shaped step* — a quantity change, a move between piles, an import — and not only on
    /// the ones about a label. The v33 rung keeps `deck_undo`'s rows on the grounds that no label
    /// id moves, which is true of the ids and says nothing about what the keys are called.
    ///
    /// **This half fails silently where the variant's fails loudly, and that is why it is the
    /// half worth writing down.** An unrecognised `op` raises; an unrecognised *field* is
    /// discarded, and a missing `Option` deserialises to `None` with no `#[serde(default)]`
    /// anywhere near it. So without the alias, undoing a step the reader wrote last week would
    /// put every card back **unlabelled**, report success, and leave nothing to say it had
    /// happened.
    ///
    /// **An alias and not a `default`**: an alias is a second spelling of a fact the step
    /// carries, where a default would be this build inventing one for a step that genuinely has
    /// none. Nothing serialises `tagId` any more, so this is a read path with no writer, and it
    /// does not expire — `labelColors.ts`'s `LEGACY_TOKENS` reason, which is that a database is
    /// not migrated by a build being newer than it.
    /// `a_step_written_before_v33_still_reads_and_still_undoes` is the proof.
    #[serde(alias = "tagId")]
    pub label_id: Option<i64>,
    pub quantity: i64,
    pub needs_review: Option<String>,
    /// Which object the row played — `None` the regular copy, `Some("foil")`/`Some("etched")`
    /// the premium ones. Schema v18.
    ///
    /// **Without it a restored foil row comes back regular**, which is a silent wrong answer
    /// rather than a failure: the row is there, the count is right, and the only thing that has
    /// changed is what the deck says it plays and what that copy is worth. Undo is the one
    /// feature whose mistakes the reader cannot see in time to fix by hand.
    ///
    /// `#[serde(default)]`, so a step written before v18 still deserialises — and reads as the
    /// regular copy, which is exactly what a pre-v18 deck row was.
    #[serde(default)]
    pub finish: Option<String>,
}

/// One slot of `deck_cards` a step is about — the unit a scope is built from.
///
/// `card_id: None` means **every card** of that `(variant, category)`, which is what a cleared
/// pile and a deleted category need. Spelling it as an absent id rather than as a second op kind
/// is what keeps [`Op::Cards`] one arm: a clear is a scope of one wide cell, and a quantity
/// change is a scope of one narrow one.
///
/// **A cell names no finish, on purpose** (schema v18). A printing can be two rows in one pile
/// now — the regular copy and the foil — and a cell with a `card_id` covers **both**. That is
/// the correct scope rather than an omission to tidy: `crate::deck::set_card_finish` *moves
/// quantity between* those two rows, so a scope naming one finish would delete half of what the
/// write touched and restore half of what it read. The wide cell deletes both and puts both
/// back, which is exactly what "delete exactly `scope` and insert exactly `rows`" already
/// promised — the fact that has to travel is on [`CardRow::finish`], not here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cell {
    pub variant: String,
    pub category_id: i64,
    pub card_id: Option<String>,
}

impl Cell {
    /// One printing in one pile of one list — the shape almost every card write is about.
    pub fn card(variant: &str, category_id: i64, card_id: &str) -> Self {
        Self {
            variant: variant.to_owned(),
            category_id,
            card_id: Some(card_id.to_owned()),
        }
    }

    /// A whole pile of one list — what a clear and a category delete are about.
    pub fn pile(variant: &str, category_id: i64) -> Self {
        Self {
            variant: variant.to_owned(),
            category_id,
            card_id: None,
        }
    }
}

/// One `deck_categories` row, as a step carries it. `deck_id` is the step's, not the row's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRow {
    pub id: i64,
    /// Which list the pile belongs to — `live` or `theory` (user schema v53, issue #561).
    ///
    /// **`#[serde(default)]` to `live`, because a step is a serialised format** and every step
    /// written before v53 carries no such field. Every pile *was* a live one then — the rung
    /// clones theory piles under fresh ids and leaves the originals where they stood — so `live`
    /// is not a guess about an old step, it is what that step meant. [`patch_category`] never
    /// writes it: a pile does not change lists, and [`categories_hold`] comparing it is what
    /// refuses a step that would.
    #[serde(default = "live_variant")]
    pub variant: String,
    pub name: String,
    pub kind: String,
    pub is_active: bool,
    pub sort_order: i64,
    pub origin: String,
}

/// [`CategoryRow::variant`]'s default — the list every pile belonged to before user schema v53.
fn live_variant() -> String {
    crate::schema::DECK_VARIANTS[0].to_owned()
}

/// One `deck_labels` row, as a step carries it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelRow {
    pub id: i64,
    pub name: String,
    pub color: String,
}

/// Which label one deck card wore.
///
/// Addressed by its **cell and finish** rather than by `deck_cards.id`, because a step is
/// replayed after other steps may have deleted and reinserted that row — [`CardRow`] says why ids
/// are not restored. The cell is stable across all of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Carrier {
    /// Which deck the card is in — **not the step's**, since schema v21.
    ///
    /// A label belongs to no deck now, so a delete's carriers are every card wearing it *in every
    /// deck*, while the step recording that delete is filed under the one deck the reader was
    /// standing in. Without this field the reversal would put the label back on that deck's
    /// cards and quietly leave the other decks' bare — the failure mode being that undo looks
    /// like it worked, on the screen that is open.
    ///
    /// `#[serde(default)]` and `Option`, so a step written before v21 still deserialises;
    /// [`apply`] reads `None` as the step's own deck, which is what such a step meant. Nothing
    /// in a shipped database can be in that state — schema v21 clears `deck_undo` — but a step
    /// is a serialised format and the cheap fallback is worth more than the assertion.
    #[serde(default)]
    pub deck_id: Option<i64>,
    pub variant: String,
    pub category_id: i64,
    pub card_id: String,
    /// Which label the card wore — `tagId` in a step written before schema v33, aliased for
    /// [`CardRow::label_id`]'s reason and with its failure mode: an unrecognised field is
    /// discarded in silence, so without this a reversal would clear the very label it exists to
    /// put back.
    #[serde(alias = "tagId")]
    pub label_id: Option<i64>,
    /// Which of the cell's rows wore it — `Some(None)` the regular copy, `Some(Some("foil"))` the
    /// foil — since issue #1126.
    ///
    /// **A [`Cell`] names no finish on purpose, and a carrier must.** Since schema v18 a cell can
    /// hold a regular row and a foil row, and `set_card_label` labels them independently. A
    /// carrier without a finish relabelled the whole cell, so undoing "remove label Cut" off the
    /// foil row also put Cut on the regular row beside it, which had never worn it.
    ///
    /// The outer `Option` is a step written before this field: `None` (absent from the JSON)
    /// reads as the whole cell, which is what such a step meant, and is never written again —
    /// [`carriers_where`] always records the row's finish. `null` is present, and is the regular
    /// copy; [`present`] is what keeps serde from reading the two as one.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub finish: Option<Option<String>>,
}

/// A field that is in the JSON, `null` included — so `Option<Option<_>>`'s outer `None` is left
/// to `#[serde(default)]`, for a field that is absent.
fn present<'de, D>(deserializer: D) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Option::<String>::deserialize(deserializer).map(Some)
}

/// `Carrier::finish` as the two binds every carrier statement takes: whether the step names no
/// finish (the whole cell), and the finish it names. Matched by
/// `(?a OR coalesce(finish, '') = coalesce(?b, ''))`.
fn finish_binds(carrier: &Carrier) -> (bool, Option<&str>) {
    match &carrier.finish {
        None => (true, None),
        Some(finish) => (false, finish.as_deref()),
    }
}

/// One `deck_notes` row, as a step carries it — user schema v43.
///
/// **`created_at` and `updated_at` are deliberately absent**, [`CardRow`]'s rule: a restored
/// note is a new row and claiming it had been there all along is the one thing about it that is
/// not true. `id` **is** here, unlike `CardRow`'s, because something does point at it —
/// [`NoteCard::note_id`] — and the whole difficulty this variant exists for is that the id may
/// have been taken since.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteRow {
    pub id: i64,
    /// Which deck the note belongs to.
    ///
    /// **Always the step's own deck**, unlike [`Carrier::deck_id`], and carried anyway so the
    /// row is a whole `deck_notes` row rather than most of one: a note hangs off exactly one
    /// deck and nothing in this app records a note step against a different one. A restore
    /// inserts with this value; a *patch* and a *delete* are scoped by the step's deck instead,
    /// which is [`Op::Categories`]' fence and keeps a step from reaching into another deck's
    /// notebook however the row was built.
    pub deck_id: i64,
    /// May be empty. The list prints the body's first line when it is, computed at render — so
    /// there is nothing derived here for a restore to put back inconsistently.
    pub title: String,
    /// CommonMark, in the dialect `noteMarkdown.ts` pins. Text on this side, whole and opaque.
    pub body: String,
    pub sort_order: i64,
}

/// One `deck_note_cards` row — which card a note names, by the identity every printing of it
/// shares.
///
/// **An `oracle_id` and never a `card_id`**, `deck_tokens`' argument: a printing id means
/// nothing on the far device's shelf, and a note written against the Theory list is about the
/// same card as one written against the Live list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteCard {
    /// The note the row hangs off — **remapped through [`Remap`] like every other id in a
    /// step**, because the note it names may have come back under a fresh number.
    pub note_id: i64,
    pub oracle_id: String,
}

/// One `deck_token_printings` row — one printing, in one finish, of one token, in one list —
/// as a step carries it. User schema v52.
///
/// **Addressed by its grain and never by its id**, [`CardRow`]'s rule for [`CardRow`]'s reason:
/// nothing points at `deck_token_printings.id`, so a restored entry is a new row and carrying
/// the old id would buy nothing but a collision the first time a rowid had been handed on.
/// [`crate::schema::DECK_TOKEN_PRINTING_GRAIN`] is `deck_id, variant, card_id, finish`, and the
/// deck is the step's.
///
/// `oracle_id` is carried although it is not a grain term: a printing belongs to one oracle
/// card, so it is a stored fact for grouping (and for an orphan whose printing has left the
/// corpus), and a restore has to write it back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenEntryRow {
    pub variant: String,
    pub oracle_id: String,
    pub card_id: String,
    /// `nonfoil`, `foil` or `etched` — **never NULL**, unlike [`CardRow::finish`]: the column is
    /// `NOT NULL` so that SQLite's unique index cannot hold one regular printing twice.
    pub finish: String,
    pub quantity: i64,
}

/// One `deck_tokens` row — a token's state, shared by both lists — as a step carries it.
///
/// **`state: None` is the row's absence**, and that is a state of its own rather than a
/// missing value: `deck_tokens` stores only deviations, so a token nobody has touched has no
/// row, and putting that back means deleting whatever a write inserted. `card_id` and
/// `quantity` are the legacy columns user schema v52 stopped writing — carried anyway, because
/// a restore that dropped them would move a token's implicit quantity (`quantity ?? 1`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenStateRow {
    pub oracle_id: String,
    pub card_id: Option<String>,
    pub quantity: Option<i64>,
    pub state: Option<String>,
}

/// One reversal instruction. A step is a list of these, applied in order.
///
/// **Order inside a step is load-bearing**: `deck_cards.category_id` and `.label_id` are real
/// foreign keys, so a [`Op::Categories`] or [`Op::Labels`] that restores a row has to run before
/// the [`Op::Cards`] that files cards under it. Every call site builds its list in that order,
/// and [`apply`] threads the id remap forward so the later ops see it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Op {
    /// Delete exactly `scope` and insert exactly `rows`.
    Cards {
        scope: Vec<Cell>,
        rows: Vec<CardRow>,
    },
    /// The same over a whole variant of the deck — an import, or the theory move.
    Variant { variant: String, rows: Vec<CardRow> },
    /// Bring categories back, set existing ones' columns, delete them, and optionally put
    /// `decks.default_category_id` back.
    ///
    /// **`restore` and `patch` are two lists because they are two intents, and one list cannot
    /// tell them apart.** A patch is a rename, a switch or a reorder: the row is there and its
    /// columns go back. A restore is a delete being undone: the row is *gone*, and whatever
    /// holds its id now is somebody else's pile — `deck_categories.id` is a rowid alias, so
    /// deleting the highest-numbered pile and making a new one reuses the number, and that new
    /// pile belongs to the same deck. A single list deciding by "is there a row at this id"
    /// therefore renames the reader's newest pile into the one they deleted, silently, and
    /// leaves the cards in it. That is not a hypothetical: it is what
    /// `a_restored_category_keeps_its_cards_even_when_its_id_was_reused` caught.
    Categories {
        #[serde(default)]
        restore: Vec<CategoryRow>,
        #[serde(default)]
        patch: Vec<CategoryRow>,
        #[serde(default)]
        delete: Vec<i64>,
        #[serde(default)]
        default_category_id: Option<i64>,
    },
    /// The same three lists over `deck_labels`, plus which cards wore them.
    ///
    /// **`tags` on the wire until schema v33.** The variant-level twin of
    /// [`CardRow::label_id`]'s alias, and the loud half of the pair: an internally-tagged enum
    /// refuses a tag it does not know, so a step carrying the old spelling would have failed the
    /// press outright rather than quietly.
    #[serde(alias = "tags")]
    Labels {
        #[serde(default)]
        restore: Vec<LabelRow>,
        #[serde(default)]
        patch: Vec<LabelRow>,
        #[serde(default)]
        delete: Vec<i64>,
        #[serde(default)]
        carriers: Vec<Carrier>,
    },
    /// The same three lists over `deck_notes`, plus which cards each note named — user schema
    /// v43, and the fifth of these.
    ///
    /// **`restore` and `patch` are two lists because they are two intents, and the reason
    /// transfers from [`Op::Categories`] word for word.** A patch is a retitle, a rewrite or a
    /// reorder: the row is there and its columns go back. A restore is a delete being undone:
    /// the row is *gone*, and whatever holds its id now is the reader's own newer note —
    /// `deck_notes.id` is a rowid alias, so deleting the highest-numbered note and writing a
    /// new one reuses the number, and that new note belongs to the same deck. A single list
    /// deciding by "is there a row at this id" would therefore overwrite the reader's newest
    /// note with the one they deleted, silently. That is not a hypothesis: it is what
    /// `a_restored_category_keeps_its_cards_even_when_its_id_was_reused` caught one table over,
    /// and `a_restored_note_keeps_its_cards_even_when_its_id_was_reused` is the same failure
    /// pinned here.
    ///
    /// **`attachments` is the whole `deck_note_cards` set for the notes in this step, not a
    /// diff** — [`Op::Labels`]' `carriers` again, for a sharper reason than its. Those rows
    /// hang off the note with `ON DELETE CASCADE`, so undoing a note's delete finds them *gone*
    /// rather than changed and the step has to rebuild them; and the arm deletes each named
    /// note's rows before inserting the list, which is [`Op::Cards`]' "delete exactly the scope
    /// and insert exactly the rows" and is what makes a replay idempotent.
    ///
    /// ⚠️ **"The notes in this step" is the union of all four lists and never `attachments`
    /// alone.** An empty attachment set is a real state — it is what undoing a note's *first*
    /// attach must reach — and a list of rows cannot carry the id of a note that has none. A
    /// caller therefore has to name such a note in `restore` or `patch`, which is what
    /// `deck_notes`' attach and detach both do; the arm's own comment states the failure.
    ///
    /// **No `#[serde(alias)]`.** The aliases on [`Op::Labels`] exist because schema v33
    /// *renamed* something that steps already on a reader's disk had written down. `Notes` has
    /// never had another spelling, so an alias here would be a read path for a step that has
    /// never existed.
    Notes {
        #[serde(default)]
        restore: Vec<NoteRow>,
        #[serde(default)]
        patch: Vec<NoteRow>,
        #[serde(default)]
        delete: Vec<i64>,
        #[serde(default)]
        attachments: Vec<NoteCard>,
    },
    /// Put named `decks` columns back. Keys are checked against [`DECK_FIELDS`].
    Deck {
        fields: serde_json::Map<String, Value>,
    },
    /// A deck's token entries and token states — user schema v52, and the sixth of these.
    ///
    /// **Every token write is a deck write and files a step**, which reverses what
    /// `crate::deck_tokens` said until v52 ("token writes record nothing"): a reader who steps a
    /// Treasure to 3 by mistake presses Ctrl+Z like anywhere else in the deck.
    ///
    /// `delete` removes `deck_token_printings` rows **by grain**, then `restore` upserts rows to
    /// the recorded quantity, then `states` puts `deck_tokens` rows back (a `None` state deletes
    /// the row). Deletes first, [`Op::Cards`]' "delete exactly the scope, insert exactly the
    /// rows": a token write records every entry of the token in its list on both sides, so an
    /// undo deletes what the write left and restores what it found, and a swap's fold — two
    /// entries became one — comes back as two.
    ///
    /// **It also rides the card writes**, which is the half of it that is not a token command:
    /// [`record_cells`], [`record_variant`] and `deck_meta`'s two hand-built steps (a pile
    /// switched off, a pile deleted) run [`crate::deck_tokens::reconcile_in`] after their write
    /// and append what it did through [`push_removed_tokens`] — the zero-copy entries of a
    /// Treasure nothing makes any more, and the state of one it kept as `manual` because the
    /// reader had copies (issue #671) — so Ctrl+Z on the cut puts back the card **and** the
    /// reader's Treasure as the deck's own. **The theory switch builds its own pair instead** (`deck::token_step`): it
    /// *moves* the live list's entries into the plan as well as reconciling, so its step carries
    /// the net difference between the deck's entries before and after, in both directions.
    ///
    /// No FK to order it against: `deck_token_printings` points at `decks` and at nothing a step
    /// restores, so every caller appends it after the card ops.
    Tokens {
        #[serde(default)]
        restore: Vec<TokenEntryRow>,
        #[serde(default)]
        delete: Vec<TokenEntryRow>,
        #[serde(default)]
        states: Vec<TokenStateRow>,
    },
}

/// One change, reversible both ways.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Step {
    pub undo: Vec<Op>,
    pub redo: Vec<Op>,
    /// The copies the whole press added (negative: removed) — the `delta` its reversal's history
    /// row carries, negated on an undo and straight on a redo ([`apply_reversal`]).
    ///
    /// **`None` for every step but a batch's, and then the history row it is keyed on says it**:
    /// a press that writes one row keys its step on that row and the row's own `delta` is the
    /// press's. A batch (`crate::deck_apply`) writes a row per op and keys on the last, so
    /// three hundred one-copy adds would be undone as `−1` — the day header, which sums `delta`,
    /// would read `+300 / −1` for a deck back where it started. Absent from the JSON when `None`
    /// and defaulted when missing, so every step already in a journal reads as it did.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delta: Option<i64>,
    /// How many journalled history rows — one per op that wrote one — the step takes back: a
    /// batch's count (`crate::deck_apply`), so the buttons can say `Undo — Moved 50 cards` for a
    /// press that undoes fifty cards rather than naming the last of them ([`DeckUndoState`]).
    ///
    /// **`None` for every single command's step**, whose one keyed row is the whole press — and,
    /// like [`Step::delta`], absent from the JSON when `None` and defaulted when missing, so every
    /// step already in a journal (a batch's filed before this field included) reads as it did.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub covers: Option<i64>,
}

impl Step {
    pub fn new(undo: Vec<Op>, redo: Vec<Op>) -> Self {
        Self {
            undo,
            redo,
            delta: None,
            covers: None,
        }
    }

    /// [`Step::covers`] when it is a count worth saying — more than the one row a step is keyed
    /// on. A batch of one op reads exactly as its single command does.
    fn covers_several(&self) -> Option<i64> {
        self.covers.filter(|&n| n > 1)
    }
}

/// Ids that moved while a step was being applied.
///
/// A restored category or label keeps its own id whenever that id is free, which is the case
/// almost every time and is what lets the [`Op::Cards`] beside it name the id it recorded. When
/// the id has been **taken since** — `deck_categories.id` is a rowid alias, so deleting the
/// highest-numbered pile and making a new one reuses the number — the row comes back under a
/// fresh id and every later op in the same step is rewritten through this map. Without it the
/// cards would be filed under a pile belonging to somebody else's press, or refused outright by
/// the foreign key.
#[derive(Debug, Default)]
struct Remap {
    categories: HashMap<i64, i64>,
    labels: HashMap<i64, i64>,
    /// The same for `deck_notes` — user schema v43. A note's id is pointed at by
    /// [`NoteCard::note_id`] and by nothing else, so this map has exactly one reader; it exists
    /// for the same reason the two above it do, which is that a rowid alias hands a deleted
    /// row's number to the next row written.
    notes: HashMap<i64, i64>,
}

impl Remap {
    fn category(&self, id: i64) -> i64 {
        self.categories.get(&id).copied().unwrap_or(id)
    }

    fn label(&self, id: Option<i64>) -> Option<i64> {
        id.map(|t| self.labels.get(&t).copied().unwrap_or(t))
    }

    fn note(&self, id: i64) -> i64 {
        self.notes.get(&id).copied().unwrap_or(id)
    }
}

/// How many steps one deck's journal keeps — the newest by `audit_id`, and every older one is
/// deleted by the [`record_step`] that pushes it past the line (issue #553, 2026-09-27).
///
/// **Until then nothing deleted a `deck_undo` row except deleting the deck** (or a refused undo
/// retiring its own), and a step is not small: it carries rows rather than a delta, and both
/// sides of them. A settings Save records all of [`DECK_FIELDS`] twice; an import or a theory
/// switch records the whole list twice. So a deck edited for a year carried a year of whole
/// copies of itself, every one of them reachable only by pressing Ctrl+Z that many times.
///
/// **The history is not capped, and that is the other half of the decision.** `deck_audit` is
/// the reader's record — the History drawer reads it — and it **syncs**, so it is a fact on
/// every paired device and not this one's to thin. `deck_undo` is neither: it is absent from
/// [`crate::schema::SYNCED_TABLES`], so a prune here is a local decision no peer can see. A history
/// row whose step has been pruned reads exactly as one recorded before schema v17 did: the
/// drawer words it, and nothing offers to reverse it. An undo row's `{"of": …}` names a
/// `deck_audit` id and never a `deck_undo` one, so "Undid: …" still finds its sentence.
///
/// **The prune cannot take either button's target, in any state.** It runs right after the
/// insert, and the row just inserted has the deck's highest `audit_id` (`deck_audit.id` is a
/// rowid assigned by SQLite, never by a caller) and a NULL `undone_at` — so it *is*
/// [`next_undo`]'s answer, and it is the newest row, which the prune never reaches. [`next_redo`]
/// wants an undone row **above** the newest applied one, and at that moment there is none: every
/// undone row of the deck is below the new step, which is the dead branch an edit made after an
/// undo cuts off. So the rows a prune deletes are the oldest applied steps and dead branches, and
/// neither is anything a press could name. Undoing down past the oldest kept step finds no row at
/// the cursor and answers [`NOTHING_TO_UNDO`] — the answer a deck gives at the bottom of any
/// journal.
///
/// **A dead branch counts toward the cap until it ages out**, and deleting it here would be the
/// wrong fix: a stale redo id a window still holds is answered [`MOVED_ON`] because its row is
/// still there to be found undone, and without the row it would read [`NOTHING_TO_UNDO`]. So a
/// reader who undoes fifty changes and then edits can reach fifty fewer than this below it,
/// until those fifty fall off the bottom on their own.
///
/// **A database that already holds more sheds the excess at that deck's next recorded step**,
/// not at a schema rung — a rung would be a second copy of this rule to run once, and a deck
/// nobody edits again is a deck whose journal nobody will press through either.
pub const UNDO_STEPS_PER_DECK: i64 = 200;

/// Write one step, inside the transaction the caller already opened — and prune the deck's
/// journal to [`UNDO_STEPS_PER_DECK`] in the same transaction, so a rolled-back write takes its
/// prune with it.
///
/// `audit_id` is the history row this reverses — [`crate::deck_audit::record`] writes that row,
/// so the call is `record_step(&tx, tx.last_insert_rowid(), …)` immediately after it. For the
/// three commands that write more than one audit row for one press
/// (`deck_update`, `deck_import_commit` in `replace` mode, `deck_folder_delete`), the id is the
/// **last** of them and the earlier rows get no step at all — one press is one Ctrl+Z, and a
/// cursor that could land mid-press would undo half of a reader's single act.
///
/// **This is the only statement in the crate that files a step**, so it is the only place the
/// cap has to live: [`record_cells`], [`record_variant`] and every hand-built step in `deck.rs`,
/// `deck_meta.rs`, `deck_notes.rs` and `deck_tokens.rs` come through here. (The schema rungs
/// that copy `deck_undo` through a table rebuild insert rows too, and are copies, not steps.)
pub fn record_step(
    tx: &Connection,
    audit_id: i64,
    deck_id: i64,
    step: &Step,
) -> Result<(), String> {
    let json = serde_json::to_string(step).map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO deck_undo (audit_id, deck_id, step) VALUES (?1, ?2, ?3)",
        params![audit_id, deck_id, json],
    )
    .map_err(|e| e.to_string())?;
    // The first row past the cap and everything older. The subquery walks
    // `idx_deck_undo_deck` — `(deck_id, audit_id DESC)` — the cap's width and no further, and
    // answers NULL for a journal still under it, which deletes nothing.
    tx.execute(
        "DELETE FROM deck_undo
          WHERE deck_id = ?1
            AND audit_id <= (SELECT audit_id FROM deck_undo
                              WHERE deck_id = ?1
                              ORDER BY audit_id DESC LIMIT 1 OFFSET ?2)",
        params![deck_id, UNDO_STEPS_PER_DECK],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Record the step for a write that changed one scope of `deck_cards` — the shape five of the
/// six card commands have, and the reason none of them spells a `Step` out by hand.
///
/// `before` is the caller's read of `cells` taken **before** its write; the "after" side is
/// read here, from the same transaction, after it. Both sides name the same scope, which is
/// what makes the pair reversible in either direction: undo deletes the scope and puts `before`
/// back, redo deletes it and puts `after` back.
/// `made` is the deck's category ids **before** the write, for the commands that can invent a
/// pile — [`crate::deck::add_card`]'s and [`crate::deck::move_card`]'s name arms and the
/// importer, all through `category_for_name`.
/// `None` where the command cannot create one, which skips the diff.
/// Without it, undoing a quick add that invented `Ramp` puts the card back and leaves the
/// column standing: harmless on screen, because TypeScript hides an empty `auto` pile, and a
/// lie about what the deck contained a moment ago.
pub fn record_cells(
    tx: &Connection,
    audit_id: i64,
    deck_id: i64,
    cells: Vec<Cell>,
    before: Vec<CardRow>,
    made: Option<Vec<i64>>,
) -> Result<(), String> {
    let step = cells_step(tx, deck_id, cells, before, made, None)?;
    record_step(tx, audit_id, deck_id, &step)
}

/// [`record_cells`] for a **batch** of card writes (`crate::deck_apply`): one step over every cell
/// the batch's writes noted in `log`, plus the token half from `tokens` — the token entries the
/// batch's rerouted adds filed, which each file a step of their own when pressed one at a time.
///
/// `journalled` is the batch's journalled history rows, in order: the step is keyed on the last
/// — [`record_step`]'s rule for a press that writes several rows: one press is one Ctrl+Z, keyed
/// on the last of them — and counts them all ([`Step::covers`]). `delta` is the sum of their
/// `delta`s, which the step carries ([`Step::delta`]). No row, no step.
///
/// **A batch that changed nothing files nothing** — an add and a removal of the same card on a
/// list that files its removals (theory, a virtual deck), say: every cell as it found it, no pile
/// made, no token moved. Such a step would be a Ctrl+Z that changes nothing and still writes an
/// "Undid" row. Answers whether a step was filed.
pub(crate) fn record_logged(
    tx: &Connection,
    journalled: &[i64],
    deck_id: i64,
    log: CellLog,
    made: Option<Vec<i64>>,
    tokens: &crate::deck_tokens::TokenLog,
    delta: i64,
) -> Result<bool, String> {
    let Some(&audit_id) = journalled.last() else {
        return Ok(false);
    };
    let mut step = cells_step(tx, deck_id, log.cells, log.before, made, Some(tokens))?;
    // Any other op — a pile made, a token moved, the reconcile's share — is a change by being there.
    let unchanged = match (step.undo.as_slice(), step.redo.as_slice()) {
        ([], []) => true,
        ([Op::Cards { rows: before, .. }], [Op::Cards { rows: after, .. }]) => {
            same_rows(after.clone(), before)
        }
        _ => false,
    };
    if unchanged {
        return Ok(false);
    }
    step.delta = Some(delta);
    step.covers = Some(journalled.len() as i64);
    record_step(tx, audit_id, deck_id, &step)?;
    Ok(true)
}

/// The step [`record_cells`] and [`record_logged`] file.
///
/// With a token log, a batch that touched no cell (every add was a token) carries no
/// [`Op::Cards`] at all, and the token pair goes **last** on both sides, after the reconcile's —
/// the reconcile's share is filtered to the tokens the log does not hold, so the two never name
/// one token and their order is free.
fn cells_step(
    tx: &Connection,
    deck_id: i64,
    cells: Vec<Cell>,
    before: Vec<CardRow>,
    made: Option<Vec<i64>>,
    tokens: Option<&crate::deck_tokens::TokenLog>,
) -> Result<Step, String> {
    let after = read_cells(tx, deck_id, &cells)?;
    // **The token reconcile, inside this write's own transaction** (spec §4.2 rule 7): a list
    // that stopped deriving a token loses that token's entries, and they ride this step so one
    // Ctrl+Z puts back the card *and* the reader's printings of what it made. Read after the
    // write and before the step is built, because what it removed is part of the step.
    let mut removed = crate::deck_tokens::reconcile_in(tx, deck_id, &variants_of(&cells))?;
    let (mut undo, mut redo) = (Vec::new(), Vec::new());
    if tokens.is_none() || !cells.is_empty() {
        undo.push(Op::Cards {
            scope: cells.clone(),
            rows: before,
        });
        redo.push(Op::Cards {
            scope: cells,
            rows: after,
        });
    }
    push_made_categories(tx, deck_id, made, &mut undo, &mut redo)?;
    if let Some(tokens) = tokens {
        removed = tokens.without_mine(removed);
    }
    push_removed_tokens(removed, &mut undo, &mut redo);
    if let Some((back, forth)) = tokens.map(|t| t.settle(tx, deck_id)).transpose()?.flatten() {
        undo.push(back);
        redo.push(forth);
    }
    Ok(Step::new(undo, redo))
}

/// The cells a batch of card writes is about, **found as the writes go**, each read the first
/// time a write names it — so its "before" is the cell as the batch found it, whatever the
/// batch's later writes do to it (`crate::deck_apply`).
///
/// **Found as they go because the batch cannot know them up front**: an add filed by name makes
/// its pile partway through, and the cell is in a pile that did not exist when the batch began.
/// Read at first sight rather than before the batch is the same fact: a cell no earlier write in
/// the batch named is a cell no earlier write changed.
///
/// **Each cell once.** Two adds of one printing into one pile are one cell; a scope naming it
/// twice would delete it once and insert its rows twice on Ctrl+Z.
#[derive(Debug, Default)]
pub struct CellLog {
    cells: Vec<Cell>,
    before: Vec<CardRow>,
    seen: HashSet<(String, i64, Option<String>)>,
}

impl CellLog {
    /// Name `cell` as one the write about to happen changes, reading its rows if this is the
    /// first write to name it. Called **before** that write, inside its transaction.
    pub fn note(&mut self, tx: &Connection, deck_id: i64, cell: Cell) -> Result<(), String> {
        let key = (cell.variant.clone(), cell.category_id, cell.card_id.clone());
        if self.seen.contains(&key) {
            return Ok(());
        }
        let rows = read_cells(tx, deck_id, std::slice::from_ref(&cell))?;
        self.seen.insert(key);
        self.before.extend(rows);
        self.cells.push(cell);
        Ok(())
    }

    /// How far the log has got — taken before one write of a batch, so a write the batch rolls
    /// back can be [`CellLog::rewind`]ed out of it.
    pub fn mark(&self) -> (usize, usize) {
        (self.cells.len(), self.before.len())
    }

    /// Forget every cell noted since `mark`: the write that named them was rolled back.
    pub fn rewind(&mut self, (cells, before): (usize, usize)) {
        for cell in self.cells.drain(cells..) {
            self.seen
                .remove(&(cell.variant, cell.category_id, cell.card_id));
        }
        self.before.truncate(before);
    }

    /// Whether no write has named a cell yet — what `crate::deck_apply` asks before a live cut,
    /// which may land only while the step it would otherwise leak into is still empty.
    pub fn is_empty(&self) -> bool {
        self.cells.is_empty()
    }

    /// The scope and its "before", for a write that records its own step through
    /// [`record_cells`].
    pub fn into_parts(self) -> (Vec<Cell>, Vec<CardRow>) {
        (self.cells, self.before)
    }
}

/// Every list a scope names, once each and in the schema's order — what
/// [`crate::deck_tokens::reconcile_in`] is asked about after a card write.
///
/// A move names one list; a category delete names both. Reconciling a list the write did not
/// touch would cost a derivation and could remove nothing the write caused.
fn variants_of(cells: &[Cell]) -> Vec<&'static str> {
    crate::schema::DECK_VARIANTS
        .into_iter()
        .filter(|v| cells.iter().any(|c| c.variant == *v))
        .collect()
}

/// Append what a card write's reconcile did to both sides of its step, **after** the card ops on
/// both: the entries it removed restored on the undo side and deleted again on the redo side, and
/// the tokens it kept as `manual` (issue #671) put back to their old state on the undo side and
/// made `manual` again on the redo side — so one Ctrl+Z on the cut brings the card back **and** its
/// token back to being one the deck makes, rather than one it keeps by hand.
///
/// Nothing to order against — `deck_token_printings` hangs off `decks` alone — so after is
/// simply where a reader of the step expects the consequence. An empty list appends nothing, so
/// every step recorded for a deck that makes no tokens is the shape it always was.
///
/// `pub(crate)` for `deck_meta`'s two steps built without [`record_cells`] or
/// [`record_variant`] — the pile switch and the pile delete — which append the same op by hand.
/// `deck::update_deck`'s theory switch is the third step built by hand and does **not** come
/// through here: it moves entries as well as removing them, so it records a net difference of
/// its own (`deck::token_step`).
pub(crate) fn push_removed_tokens(
    reconciled: crate::deck_tokens::Reconciled,
    undo: &mut Vec<Op>,
    redo: &mut Vec<Op>,
) {
    if reconciled.is_empty() {
        return;
    }
    let crate::deck_tokens::Reconciled {
        removed,
        states_before,
        states_after,
    } = reconciled;
    undo.push(Op::Tokens {
        restore: removed.clone(),
        delete: vec![],
        states: states_before,
    });
    redo.push(Op::Tokens {
        restore: vec![],
        delete: removed,
        states: states_after,
    });
}

/// Add the piles a write invented to both sides of a step.
///
/// **The order inside each list is the point.** On the undo side the delete goes *after* the
/// cards, because the restore has already emptied the invented pile and a `deck_categories`
/// delete CASCADEs whatever is still in it. On the redo side the restore goes *first*, because
/// `deck_cards.category_id` is a real foreign key and the cards have nowhere to land until the
/// pile is back.
///
/// `pub(crate)` for `deck::update_deck`'s theory switch, the one step built by hand that can
/// invent piles: since user schema v53 a pile belongs to one list, so switching the plan on
/// clones the live piles into it, and an undo that left those clones standing would leave the
/// Theory tab with columns the reader never made.
pub(crate) fn push_made_categories(
    tx: &Connection,
    deck_id: i64,
    made: Option<Vec<i64>>,
    undo: &mut Vec<Op>,
    redo: &mut Vec<Op>,
) -> Result<(), String> {
    let Some(before_ids) = made else {
        return Ok(());
    };
    let invented: Vec<CategoryRow> = read_categories(tx, deck_id)?
        .into_iter()
        .filter(|c| !before_ids.contains(&c.id))
        .collect();
    if invented.is_empty() {
        return Ok(());
    }
    undo.push(Op::Categories {
        restore: vec![],
        patch: vec![],
        delete: invented.iter().map(|c| c.id).collect(),
        default_category_id: None,
    });
    redo.insert(
        0,
        Op::Categories {
            restore: invented,
            patch: vec![],
            delete: vec![],
            default_category_id: None,
        },
    );
    Ok(())
}

/// Add the labels a write invented to both sides of a step — [`push_made_categories`]'s job over
/// `deck_labels`.
///
/// **The order is that function's, and it is load-bearing for the same reason at one remove.** On
/// the undo side the delete goes *after* the cards: `deck_cards.label_id` is `ON DELETE SET NULL`,
/// so deleting an invented label first would be harmless for the rows being restored (none of
/// them wore it — it did not exist when they were read) but would leave the ordering rule
/// different from the categories' for no reason anybody could reconstruct. On the redo side the
/// restore goes **first**, and there it is not a nicety: `label_id` is a real foreign key and
/// `insert_cards` writes the redo rows' labels through `remap.label`, so the rows have nowhere to
/// point until the label is back.
///
/// **No `deck_id` anywhere in here**, unlike its sibling: a label has belonged to no deck since
/// schema v21, so "every label there is" is the only list there is to diff.
fn push_made_labels(
    tx: &Connection,
    made: Option<Vec<i64>>,
    undo: &mut Vec<Op>,
    redo: &mut Vec<Op>,
) -> Result<(), String> {
    let Some(before_ids) = made else {
        return Ok(());
    };
    let invented: Vec<LabelRow> = read_labels(tx)?
        .into_iter()
        .filter(|t| !before_ids.contains(&t.id))
        .collect();
    if invented.is_empty() {
        return Ok(());
    }
    undo.push(Op::Labels {
        restore: vec![],
        patch: vec![],
        delete: invented.iter().map(|t| t.id).collect(),
        // None: the cards wearing these labels are being replaced wholesale by the `Op::Variant`
        // beside this one, which carries each row's own `label_id`. A carrier list would be a
        // second, weaker statement about the same rows.
        carriers: vec![],
    });
    redo.insert(
        0,
        Op::Labels {
            restore: invented,
            patch: vec![],
            delete: vec![],
            carriers: vec![],
        },
    );
    Ok(())
}

/// Every `deck_labels` row — the whole table, because a label belongs to no deck.
pub fn read_labels(conn: &Connection) -> Result<Vec<LabelRow>, String> {
    let mut stmt = conn
        .prepare("SELECT id, name, color FROM deck_labels ORDER BY id")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(LabelRow {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// Every label id there is — the "before" half of [`push_made_labels`]' diff, and
/// [`category_ids`]' opposite number.
pub fn label_ids(conn: &Connection) -> Result<Vec<i64>, String> {
    let mut stmt = conn
        .prepare("SELECT id FROM deck_labels")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// The deck's category ids as they are now — the "before" half of the diff above.
pub fn category_ids(conn: &Connection, deck_id: i64) -> Result<Vec<i64>, String> {
    let mut stmt = conn
        .prepare("SELECT id FROM deck_categories WHERE deck_id = ?1")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![deck_id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// The same for a write that reshapes a whole variant — an import, and the theory move.
pub fn record_variant(
    tx: &Connection,
    audit_id: i64,
    deck_id: i64,
    variant: &str,
    before: Vec<CardRow>,
    made: Option<Vec<i64>>,
    // The `deck_labels` ids as they stood before the write, or `None` for a caller that cannot
    // invent one — the theory move, which files cards that already exist. Every id not in this
    // list afterwards is a label the write made, and undoing it takes that label away again.
    made_labels: Option<Vec<i64>>,
) -> Result<(), String> {
    let after = read_variant(tx, deck_id, variant)?;
    // [`record_cells`]' token reconcile, over the one list this write reshaped — an import
    // that replaced the list, or a copy of live into theory, can stop it making a token.
    let removed = crate::deck_tokens::reconcile_in(tx, deck_id, &[variant])?;
    let mut undo = vec![Op::Variant {
        variant: variant.to_owned(),
        rows: before,
    }];
    let mut redo = vec![Op::Variant {
        variant: variant.to_owned(),
        rows: after,
    }];
    push_made_categories(tx, deck_id, made, &mut undo, &mut redo)?;
    push_made_labels(tx, made_labels, &mut undo, &mut redo)?;
    push_removed_tokens(removed, &mut undo, &mut redo);
    record_step(tx, audit_id, deck_id, &Step::new(undo, redo))
}

/// The rows of `deck_cards` in these cells, as a step carries them.
///
/// Called **before** the write it is recording a reversal for, which is the whole discipline of
/// this module: the "before" side of a step is read inside the caller's transaction, after its
/// fences have passed and before its own statement runs.
pub fn read_cells(conn: &Connection, deck_id: i64, cells: &[Cell]) -> Result<Vec<CardRow>, String> {
    let mut rows = Vec::new();
    for cell in cells {
        // Cached: a batch (`crate::deck_apply`) reads a cell per write, and a step over many
        // cells reads them all twice and checks them once more on Ctrl+Z.
        let mut stmt = conn
            .prepare_cached(
                "SELECT category_id, variant, card_id, set_code, collector_number, lang, name,
                        label_id, quantity, needs_review, finish
                   FROM deck_cards
                  WHERE deck_id = ?1 AND variant = ?2 AND category_id = ?3
                    AND (?4 IS NULL OR card_id = ?4)",
            )
            .map_err(|e| e.to_string())?;
        let found = stmt
            .query_map(
                params![deck_id, cell.variant, cell.category_id, cell.card_id],
                card_row,
            )
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;
        rows.extend(found);
    }
    Ok(rows)
}

/// Every row of one variant of one deck — an import's and the theory move's "before".
pub fn read_variant(
    conn: &Connection,
    deck_id: i64,
    variant: &str,
) -> Result<Vec<CardRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT category_id, variant, card_id, set_code, collector_number, lang, name,
                    label_id, quantity, needs_review, finish
               FROM deck_cards
              WHERE deck_id = ?1 AND variant = ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![deck_id, variant], card_row)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

fn card_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CardRow> {
    Ok(CardRow {
        category_id: r.get(0)?,
        variant: r.get(1)?,
        card_id: r.get(2)?,
        set_code: r.get(3)?,
        collector_number: r.get(4)?,
        lang: r.get(5)?,
        name: r.get(6)?,
        label_id: r.get(7)?,
        quantity: r.get(8)?,
        needs_review: r.get(9)?,
        finish: r.get(10)?,
    })
}

/// One `deck_categories` row, for the "before" side of a category step.
pub fn read_category(conn: &Connection, id: i64) -> Result<Option<CategoryRow>, String> {
    conn.query_row(
        "SELECT id, name, kind, is_active, sort_order, origin, variant
           FROM deck_categories WHERE id = ?1",
        params![id],
        |r| {
            Ok(CategoryRow {
                id: r.get(0)?,
                name: r.get(1)?,
                kind: r.get(2)?,
                is_active: r.get(3)?,
                sort_order: r.get(4)?,
                origin: r.get(5)?,
                variant: r.get(6)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// Every category of a deck, in id order — what a reorder's step carries on both sides.
pub fn read_categories(conn: &Connection, deck_id: i64) -> Result<Vec<CategoryRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, kind, is_active, sort_order, origin, variant
               FROM deck_categories WHERE deck_id = ?1 ORDER BY id",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![deck_id], |r| {
            Ok(CategoryRow {
                id: r.get(0)?,
                name: r.get(1)?,
                kind: r.get(2)?,
                is_active: r.get(3)?,
                sort_order: r.get(4)?,
                origin: r.get(5)?,
                variant: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// One `deck_labels` row, for the "before" side of a label step.
pub fn read_label(conn: &Connection, id: i64) -> Result<Option<LabelRow>, String> {
    conn.query_row(
        "SELECT id, name, color FROM deck_labels WHERE id = ?1",
        params![id],
        |r| {
            Ok(LabelRow {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// Every card wearing one label **in every deck**, as cells — what a label delete's `SET NULL`
/// is about to clear.
///
/// Deck-blind since v8 and *correct* only since v21: while a label belonged to one deck, every
/// carrier was in that deck by construction and the missing `WHERE deck_id` was a distinction
/// with no difference. A label is the app's now, so this genuinely spans decks — which is why
/// [`Carrier::deck_id`] exists.
pub fn read_carriers(conn: &Connection, label_id: i64) -> Result<Vec<Carrier>, String> {
    carriers_where(conn, "label_id = ?1", params![label_id], label_id)
}

/// The same, narrowed to one list of one deck — [`crate::deck_meta::remove_label_from_deck`]'s
/// read, which is about a deck's cards rather than about the label.
pub fn read_carriers_in(
    conn: &Connection,
    label_id: i64,
    deck_id: i64,
    variant: &str,
) -> Result<Vec<Carrier>, String> {
    carriers_where(
        conn,
        "label_id = ?1 AND deck_id = ?2 AND variant = ?3",
        params![label_id, deck_id, variant],
        label_id,
    )
}

/// The one statement both reads are. `where_sql` is a literal from this module and never a
/// caller's string, so building it with `format!` carries no injection risk.
fn carriers_where(
    conn: &Connection,
    where_sql: &str,
    args: impl rusqlite::Params,
    label_id: i64,
) -> Result<Vec<Carrier>, String> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT deck_id, variant, category_id, card_id, finish FROM deck_cards
              WHERE {where_sql}"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(args, |r| {
            Ok(Carrier {
                deck_id: Some(r.get(0)?),
                variant: r.get(1)?,
                category_id: r.get(2)?,
                card_id: r.get(3)?,
                label_id: Some(label_id),
                finish: Some(r.get(4)?),
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

/// The named `decks` columns as they are now — an [`Op::Deck`]'s "before" or "after".
pub fn read_deck_fields(
    conn: &Connection,
    deck_id: i64,
    fields: &[&str],
) -> Result<serde_json::Map<String, Value>, String> {
    for field in fields {
        if !DECK_FIELDS.contains(field) {
            return Err(format!(
                "`{field}` is not a deck column an undo step may write."
            ));
        }
    }
    if fields.is_empty() {
        return Ok(serde_json::Map::new());
    }
    // One statement whatever the field count: [`read_deck_row`] asks for the whole of
    // [`DECK_FIELDS`] on every deck edit, and a query apiece would be two round trips per column
    // for a rename. **A count stood here and went stale on the rung that added `game_key`** —
    // the list is what answers it.
    let sql = format!("SELECT {} FROM decks WHERE id = ?1", fields.join(", "));
    conn.query_row(&sql, params![deck_id], |r| {
        let mut out = serde_json::Map::new();
        for (i, field) in fields.iter().enumerate() {
            out.insert((*field).to_owned(), sql_value(r.get_ref(i)?));
        }
        Ok(out)
    })
    .map_err(|e| e.to_string())
}

/// Every column a step may write — the "before" and "after" of a deck-row edit.
///
/// **Every one of [`DECK_FIELDS`] rather than the ones the patch named**, deliberately.
/// `update_deck` writes
/// through `coalesce(?n, column)` and its theory arm changes `last_variant` as a side effect,
/// so "which columns did this press change" has more than one answer; recording the whole row
/// makes the step correct without anyone having to keep a second list in step with `DeckPatch`.
pub fn read_deck_row(
    conn: &Connection,
    deck_id: i64,
) -> Result<serde_json::Map<String, Value>, String> {
    read_deck_fields(conn, deck_id, DECK_FIELDS)
}

/// A SQLite value as the JSON a step stores it as.
fn sql_value(value: rusqlite::types::ValueRef<'_>) -> Value {
    match value {
        rusqlite::types::ValueRef::Null => Value::Null,
        rusqlite::types::ValueRef::Integer(i) => json!(i),
        rusqlite::types::ValueRef::Real(f) => json!(f),
        rusqlite::types::ValueRef::Text(t) => json!(String::from_utf8_lossy(t).into_owned()),
        // No `decks` column is a BLOB, and a step that invented one could not be put back
        // through `JsonParam` anyway.
        rusqlite::types::ValueRef::Blob(_) => Value::Null,
    }
}

/// Apply a list of ops, inside the caller's transaction.
///
pub fn apply(tx: &Connection, deck_id: i64, ops: &[Op]) -> Result<(), String> {
    let mut remap = Remap::default();
    for op in ops {
        match op {
            Op::Cards { scope, rows } => {
                for cell in scope {
                    tx.execute(
                        "DELETE FROM deck_cards
                          WHERE deck_id = ?1 AND variant = ?2 AND category_id = ?3
                            AND (?4 IS NULL OR card_id = ?4)",
                        params![
                            deck_id,
                            cell.variant,
                            remap.category(cell.category_id),
                            cell.card_id
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                }
                insert_cards(tx, deck_id, rows, &remap)?;
            }
            Op::Variant { variant, rows } => {
                tx.execute(
                    "DELETE FROM deck_cards WHERE deck_id = ?1 AND variant = ?2",
                    params![deck_id, variant],
                )
                .map_err(|e| e.to_string())?;
                insert_cards(tx, deck_id, rows, &remap)?;
            }
            Op::Categories {
                restore,
                patch,
                delete,
                default_category_id,
            } => {
                for id in delete {
                    tx.execute(
                        "DELETE FROM deck_categories WHERE id = ?1 AND deck_id = ?2",
                        params![remap.category(*id), deck_id],
                    )
                    .map_err(|e| e.to_string())?;
                }
                for row in restore {
                    restore_category(tx, deck_id, row, &mut remap)?;
                }
                for row in patch {
                    patch_category(tx, deck_id, row, &remap)?;
                }
                if let Some(id) = default_category_id {
                    tx.execute(
                        "UPDATE decks SET default_category_id = ?2 WHERE id = ?1",
                        params![deck_id, remap.category(*id)],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            Op::Labels {
                restore,
                patch,
                delete,
                carriers,
            } => {
                // No `AND deck_id = ?`, and none of the three statements in this arm has one
                // since schema v21: a label is one app-wide row, so the id *is* the whole
                // address. A deck-scoped clause here would silently match nothing and report a
                // successful undo that undid nothing.
                for id in delete {
                    tx.execute(
                        "DELETE FROM deck_labels WHERE id = ?1",
                        params![remap.label(Some(*id))],
                    )
                    .map_err(|e| e.to_string())?;
                }
                for row in restore {
                    restore_label(tx, row, &mut remap)?;
                }
                for row in patch {
                    let id = remap.label(Some(row.id));
                    let changed = tx
                        .execute(
                            "UPDATE deck_labels
                                SET name = ?2, name_key = ?3, color = ?4,
                                    updated_at = unixepoch()
                              WHERE id = ?1",
                            params![
                                id,
                                row.name,
                                crate::schema::label_name_key(&row.name),
                                row.color
                            ],
                        )
                        .map_err(|e| e.to_string())?;
                    if changed == 0 {
                        return Err(MISSING_ROW.to_owned());
                    }
                }
                for carrier in carriers {
                    // The carrier's own deck, falling back to the step's for a step written
                    // before v21 — see `Carrier::deck_id`. Its own row of the cell, too, and
                    // never the sibling finish's — see `Carrier::finish`.
                    let (any_finish, finish) = finish_binds(carrier);
                    tx.execute(
                        "UPDATE deck_cards SET label_id = ?5, updated_at = unixepoch()
                          WHERE deck_id = ?1 AND variant = ?2 AND category_id = ?3
                            AND card_id = ?4
                            AND (?6 OR coalesce(finish, '') = coalesce(?7, ''))",
                        params![
                            carrier.deck_id.unwrap_or(deck_id),
                            carrier.variant,
                            remap.category(carrier.category_id),
                            carrier.card_id,
                            remap.label(carrier.label_id),
                            any_finish,
                            finish
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            Op::Notes {
                restore,
                patch,
                delete,
                attachments,
            } => {
                // **Deletes first**, [`Op::Labels`]' order and its reason: a note being taken
                // away frees the rowid that a restore below may then be handed, and the
                // CASCADE takes that note's `deck_note_cards` rows with it so nothing here has
                // to.
                //
                // `AND deck_id = ?2`, unlike the label arm one block up: a note belongs to
                // exactly one deck, so the step's deck is a fence rather than a redundancy.
                for id in delete {
                    tx.execute(
                        "DELETE FROM deck_notes WHERE id = ?1 AND deck_id = ?2",
                        params![remap.note(*id), deck_id],
                    )
                    .map_err(|e| e.to_string())?;
                }
                for row in restore {
                    restore_note(tx, row, &mut remap)?;
                }
                for row in patch {
                    patch_note(tx, deck_id, row, &remap)?;
                }
                // **The whole set for the notes this step names, never a diff** — `Op::Cards`'
                // "delete exactly the scope, insert exactly the rows", which is what makes the
                // arm idempotent under a replay.
                //
                // ⚠️ **The scope is the union of all four lists, and drawing it from
                // `attachments` alone is the bug this comment exists to prevent.** That list
                // cannot name a note whose attachment set is *empty* — there is no row in it
                // to carry the id — and empty is exactly the state undoing a note's **first**
                // attach has to reach. A scope read off `attachments` would clear nothing
                // there, the `INSERT OR IGNORE` would add nothing, and the row would survive
                // its own undo: the card goes on wearing a note glyph it should have lost, in
                // a deck whose history says the attach was reversed. Redoing a detach fails
                // the same way. `restore` and `patch` are what carry such a note — `deck_notes`
                // always names the note row on an attach or a detach — and `delete` and
                // `attachments` join them so the scope is well-defined for any step, including
                // one built somewhere that does not follow that convention.
                //
                // `delete`'s ids are in it for a second reason: those rows go through the
                // note's `ON DELETE CASCADE`, and `PRAGMA foreign_keys` is per-connection, so
                // on a connection that has it off the clear is what keeps an orphan from being
                // handed to whatever next takes that rowid.
                //
                // Resolved through [`Remap`] like every other id here, and collected so a note
                // named by two lists is cleared once.
                //
                // `INSERT OR IGNORE`, because `idx_deck_note_cards_grain` is a real unique
                // index and a step listing one card twice describes one fact — a refusal there
                // would fail a reader's Ctrl+Z over a duplicate the schema is already deciding
                // about.
                let scope: BTreeSet<i64> = restore
                    .iter()
                    .chain(patch)
                    .map(|r| r.id)
                    .chain(delete.iter().copied())
                    .chain(attachments.iter().map(|c| c.note_id))
                    .map(|id| remap.note(id))
                    .collect();
                for id in &scope {
                    tx.execute(
                        "DELETE FROM deck_note_cards WHERE note_id = ?1",
                        params![id],
                    )
                    .map_err(|e| e.to_string())?;
                }
                for card in attachments {
                    tx.execute(
                        "INSERT OR IGNORE INTO deck_note_cards
                            (note_id, oracle_id, created_at, updated_at)
                         VALUES (?1, ?2, unixepoch(), unixepoch())",
                        params![remap.note(card.note_id), card.oracle_id],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            Op::Deck { fields } => {
                for (field, value) in fields {
                    if !DECK_FIELDS.contains(&field.as_str()) {
                        return Err(format!(
                            "`{field}` is not a deck column an undo step may write."
                        ));
                    }
                    tx.execute(
                        &format!("UPDATE decks SET {field} = ?2 WHERE id = ?1"),
                        params![deck_id, JsonParam(value)],
                    )
                    .map_err(|e| e.to_string())?;
                }
                // The kind's group row with the kind (issue #1113): the column alone left a deck
                // put back to Virtual with a group the next switch to Regular collided with, and
                // one put back to Regular with none to hold its copies. After the loop, so a
                // step that also renames the deck names the group after the name it lands on.
                if fields.contains_key("virtual_only") {
                    crate::deck::settle_deck_group(tx, deck_id)?;
                }
                // The group wears the deck's name (issue #1538): `update_deck`'s rename writes
                // `collection_folders.name` beside `decks.name`, and nothing else keeps the two
                // together, so a step that writes the name writes the group's too — or Ctrl+Z
                // puts the deck back to "Burn" while the Collection page, `folderName` and every
                // "in <deck>" sentence go on saying "Burn v2". Read back from the row the loop
                // just wrote, so the group gets exactly the name the deck landed on, and only
                // where it differs: `update_deck`'s own rule against a write that moves nothing.
                if fields.contains_key("name") {
                    tx.execute(
                        "UPDATE collection_folders
                            SET name = (SELECT name FROM decks WHERE id = ?1),
                                updated_at = unixepoch()
                          WHERE deck_id = ?1
                            AND name IS NOT (SELECT name FROM decks WHERE id = ?1)",
                        params![deck_id],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            Op::Tokens {
                restore,
                delete,
                states,
            } => apply_tokens(tx, deck_id, restore, delete, states)?,
        }
    }
    Ok(())
}

/// [`Op::Tokens`]' three lists, in the order that makes the op idempotent.
///
/// **Deletes by grain first**, then restores, then states — [`Op::Cards`]' "delete exactly the
/// scope, insert exactly the rows". A step records every entry of the token in its list on both
/// sides, so deleting the side being left and upserting the side being reached lands exactly on
/// the recorded state whether or not a row survived in between.
///
/// ⚠️ **Except a grain the same op also restores, which is left for the upsert to rewrite in
/// place.** Deleting it first would land on the same quantity through a *new row* — and a new
/// row is a new `sync_uid`: a tombstone and a put on the wire for an entry the step only
/// re-counted, and a row a peer still names by the old uid, which add-wins can resurrect beside
/// the new one on the same grain, where the unique index refuses it and that peer's stream
/// stalls. `deck::token_step` records the theory switch's net difference for the same reason;
/// this makes every token step net at the one place they are all applied, so a step recorded
/// whole — as `deck_tokens`' journal records them — keeps its entries' names too.
/// `an_undo_rewrites_the_entries_it_keeps_in_place_and_keeps_their_uids` is the paired fixture.
///
/// **The restore is an upsert on [`crate::schema::DECK_TOKEN_PRINTING_GRAIN`] that writes the
/// recorded quantity**, never a sum: a step carries a state, not a delta, and replaying one twice
/// must not double a reader's Treasures. The grain is interpolated and never retyped, because an
/// `ON CONFLICT` target that does not match the unique index verbatim is a runtime error at the
/// first undo rather than a compile error.
///
/// **No capture suppression**: these are ordinary writes, so the undo reaches the reader's other
/// devices as the ops it is — and a restore is a captured insert, which is what keeps a
/// reconcile's deletion meaningful to undo on the device across the room.
fn apply_tokens(
    tx: &Connection,
    deck_id: i64,
    restore: &[TokenEntryRow],
    delete: &[TokenEntryRow],
    states: &[TokenStateRow],
) -> Result<(), String> {
    let kept = |row: &TokenEntryRow| {
        restore
            .iter()
            .any(|r| r.variant == row.variant && r.card_id == row.card_id && r.finish == row.finish)
    };
    for row in delete.iter().filter(|row| !kept(row)) {
        tx.execute(
            "DELETE FROM deck_token_printings
              WHERE deck_id = ?1 AND variant = ?2 AND card_id = ?3 AND finish = ?4",
            params![deck_id, row.variant, row.card_id, row.finish],
        )
        .map_err(|e| e.to_string())?;
    }
    for row in restore {
        tx.execute(
            &format!(
                "INSERT INTO deck_token_printings
                     (deck_id, variant, oracle_id, card_id, finish, quantity, created_at,
                      updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, unixepoch(), unixepoch())
                 ON CONFLICT ({grain}) DO UPDATE SET
                     quantity = excluded.quantity,
                     updated_at = unixepoch()",
                grain = crate::schema::DECK_TOKEN_PRINTING_GRAIN
            ),
            params![
                deck_id,
                row.variant,
                row.oracle_id,
                row.card_id,
                row.finish,
                row.quantity
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    for row in states {
        match &row.state {
            None => tx.execute(
                "DELETE FROM deck_tokens WHERE deck_id = ?1 AND oracle_id = ?2",
                params![deck_id, row.oracle_id],
            ),
            Some(state) => tx.execute(
                &format!(
                    "INSERT INTO deck_tokens
                         (deck_id, oracle_id, card_id, quantity, state, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, unixepoch(), unixepoch())
                     ON CONFLICT ({grain}) DO UPDATE SET
                         card_id = excluded.card_id,
                         quantity = excluded.quantity,
                         state = excluded.state,
                         updated_at = unixepoch()",
                    grain = crate::schema::DECK_TOKEN_GRAIN
                ),
                params![deck_id, row.oracle_id, row.card_id, row.quantity, state],
            ),
        }
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// What a reversal writes — `forward`, the side being applied — once the deck has been checked
/// against `backward`, the side it is moving away from. `None` means the deck has moved on and
/// nothing may be written.
///
/// **Two ops come back narrower than they were recorded, for one reason.**
///
/// * **[`Op::Deck`] writes only the columns whose two sides differ.** Every `deck_update` step
///   records all of [`DECK_FIELDS`] ([`read_deck_row`]), so a rename carries the folder, the
///   archive flag, the bracket and the view state on both sides; writing them all back reverted
///   whatever had moved them since without a step — a folder delete's SET NULL, a tab switch, a
///   column another device synced — and put a deleted folder's id into a real foreign key. The
///   rule reads the step and not a list, so every step already on a reader's disk keeps working.
/// * **[`Op::Categories`]' `default_category_id` is written only when the two sides differ**, for
///   the same reason: a category delete records the deck's default on both sides whether or not
///   the delete moved it.
///
/// **A `folder_id` naming a folder that has gone refuses rather than being skipped.** The check
/// can pass there — the deck is exactly where the step left it, and the folder it came *from* was
/// deleted — and the write is a foreign-key failure. Skipping the column would answer success for
/// an undo that left the deck where it was, which is the `0 rows changed` [`MISSING_ROW`] exists
/// to refuse. Refusing here is only the case this function can foresee: [`apply_reversal`] also
/// runs the write inside a savepoint and treats *any* failure of it as a refusal, which is what
/// keeps the ones nobody foresaw — a restored card naming a label deleted since, a restored pile
/// whose name was taken since — from wedging the cursor.
///
/// **And a delete being applied may take only what the step recorded** ([`deletes_hold`]), and a
/// carrier being applied may only label a bare cell ([`carriers_free`]).
fn plan(
    tx: &Connection,
    deck_id: i64,
    forward: &[Op],
    backward: &[Op],
) -> Result<Option<Vec<Op>>, String> {
    let ahead = deck_fields(forward)?;
    let behind = deck_fields(backward)?;
    let changed: BTreeSet<&str> = ahead
        .iter()
        .filter(|(field, value)| {
            behind
                .get(field.as_str())
                .is_none_or(|was| !same_value(was, value))
        })
        .map(|(field, _)| field.as_str())
        .collect();
    let default_moved = category_default(forward) != category_default(backward);

    if !holds(tx, deck_id, backward, &changed, default_moved)?
        || !deletes_hold(tx, deck_id, forward, backward)?
        || !carriers_free(tx, deck_id, forward)?
    {
        return Ok(None);
    }

    let mut ops = Vec::with_capacity(forward.len());
    for op in forward {
        ops.push(match op {
            Op::Deck { fields } => {
                let fields: serde_json::Map<String, Value> = fields
                    .iter()
                    .filter(|(field, _)| changed.contains(field.as_str()))
                    .map(|(field, value)| (field.clone(), value.clone()))
                    .collect();
                if let Some(folder) = fields.get("folder_id").and_then(Value::as_i64) {
                    let there: bool = tx
                        .query_row(
                            "SELECT EXISTS(SELECT 1 FROM deck_folders WHERE id = ?1)",
                            params![folder],
                            |r| r.get(0),
                        )
                        .map_err(|e| e.to_string())?;
                    if !there {
                        return Ok(None);
                    }
                }
                Op::Deck { fields }
            }
            Op::Categories {
                restore,
                patch,
                delete,
                default_category_id,
            } => Op::Categories {
                restore: restore.clone(),
                patch: patch.clone(),
                delete: delete.clone(),
                default_category_id: default_category_id.filter(|_| default_moved),
            },
            other => other.clone(),
        });
    }
    Ok(Some(ops))
}

/// Every [`Op::Deck`] column one side of a step names, merged — and refused by name when one is
/// not on [`DECK_FIELDS`], **before** [`plan`] narrows the list. Narrowing first would let a step
/// naming a column nobody decided was undoable through silently whenever its two sides agreed.
fn deck_fields(ops: &[Op]) -> Result<serde_json::Map<String, Value>, String> {
    let mut out = serde_json::Map::new();
    for op in ops {
        if let Op::Deck { fields } = op {
            for (field, value) in fields {
                if !DECK_FIELDS.contains(&field.as_str()) {
                    return Err(format!(
                        "`{field}` is not a deck column an undo step may write."
                    ));
                }
                out.insert(field.clone(), value.clone());
            }
        }
    }
    Ok(out)
}

/// The `decks.default_category_id` one side of a step writes through [`Op::Categories`], if any.
fn category_default(ops: &[Op]) -> Option<i64> {
    ops.iter().rev().find_map(|op| match op {
        Op::Categories {
            default_category_id,
            ..
        } => *default_category_id,
        _ => None,
    })
}

/// Two step values as the one SQLite value each is written as — [`JsonParam`]'s mapping, so a
/// hand-built `true` and the `1` [`read_deck_fields`] reads back are the same value.
fn same_value(a: &Value, b: &Value) -> bool {
    fn canonical(v: &Value) -> Value {
        match v {
            Value::Bool(b) => json!(i64::from(*b)),
            other => other.clone(),
        }
    }
    canonical(a) == canonical(b)
}

/// Does the deck still hold what `ops` — one recorded side of a step — says it holds?
///
/// **Every side is read out of the database after or before a real write**, so each op in it is a
/// set of true facts about one real state, and each can be checked on its own. Content is
/// compared and row ids and timestamps are not — [`CardRow`]'s rule, since a restored row is a new
/// row. Per kind:
///
/// * **[`Op::Cards`]**: the rows in its scope, as a multiset, equal the recorded rows exactly.
/// * **[`Op::Variant`]**: the same over the whole variant.
/// * **[`Op::Categories`] / [`Op::Labels`] / [`Op::Notes`]**: every `restore` and `patch` row is
///   there (categories and notes in *this* deck) with the recorded columns; a note's attachment
///   set is the recorded set; a carrier's row still wears the recorded label (counted as "at
///   least as many rows as the carriers name", which a step written before `Carrier::finish`
///   needs: it names a whole cell, and a cell's foil and regular rows can wear different
///   labels). The deck's default pile
///   is compared only when the step moved it.
/// * **[`Op::Deck`]**: the columns in `changed` — the ones the step moved — hold the recorded
///   values, [`VIEW_FIELDS`] excepted.
/// * **[`Op::Tokens`]**: every `restore` entry is at its grain with the recorded quantity, and
///   every `states` row is what `deck_tokens` holds for that token — absence included
///   ([`tokens_hold`]).
///
/// ⚠️ **`delete` lists are deliberately not checked**, in any of the four kinds that carry one. They state an
/// absence ("no row has this id"), and every row id here is a rowid alias that another deck's, or
/// another label's, next insert is handed — so the check would refuse an undo because somebody
/// elsewhere made a pile. It protects nothing either: every restore finds a taken id and moves
/// through [`Remap`] instead of overwriting it.
///
/// One thing this cannot see: an id a later reversal restored under a **fresh** number (the
/// remap). A step recorded before that names the old id and is refused rather than applied to a
/// pile it no longer describes — which is what applying it would have got wrong.
fn holds(
    tx: &Connection,
    deck_id: i64,
    ops: &[Op],
    changed: &BTreeSet<&str>,
    default_moved: bool,
) -> Result<bool, String> {
    for op in ops {
        let held = match op {
            Op::Cards { scope, rows } => same_rows(read_cells(tx, deck_id, scope)?, rows),
            Op::Variant { variant, rows } => same_rows(read_variant(tx, deck_id, variant)?, rows),
            Op::Categories {
                restore,
                patch,
                default_category_id,
                ..
            } => {
                categories_hold(tx, deck_id, restore.iter().chain(patch))?
                    && match default_category_id.filter(|_| default_moved) {
                        Some(want) => {
                            let now: i64 = tx
                                .query_row(
                                    "SELECT default_category_id FROM decks WHERE id = ?1",
                                    params![deck_id],
                                    |r| r.get(0),
                                )
                                .map_err(|e| e.to_string())?;
                            now == want
                        }
                        None => true,
                    }
            }
            Op::Labels {
                restore,
                patch,
                carriers,
                ..
            } => {
                let mut held = true;
                for row in restore.iter().chain(patch) {
                    held &= read_label(tx, row.id)?.as_ref() == Some(row);
                }
                held && carriers_hold(tx, deck_id, carriers)?
            }
            Op::Notes {
                restore,
                patch,
                attachments,
                ..
            } => notes_hold(tx, deck_id, restore.iter().chain(patch), attachments)?,
            Op::Deck { fields } => {
                let wanted: Vec<&str> = fields
                    .keys()
                    .map(String::as_str)
                    .filter(|f| changed.contains(f) && !VIEW_FIELDS.contains(f))
                    .collect();
                let now = read_deck_fields(tx, deck_id, &wanted)?;
                wanted.iter().all(|f| same_value(&now[*f], &fields[*f]))
            }
            Op::Tokens {
                restore, states, ..
            } => tokens_hold(tx, deck_id, restore, states)?,
        };
        if !held {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Each recorded entry is at its grain with its recorded oracle and quantity, and each recorded
/// token state is what `deck_tokens` holds for that token now — the row itself, or its absence.
///
/// **The side being left, checked; its `delete` list, not** — [`holds`]' rule for every kind:
/// a delete states an absence, and here a sync pull adding the same printing back would refuse
/// an undo for a reason the reader cannot see, while protecting nothing, because the reversal's
/// restore is an upsert that lands on whatever is there.
///
/// This is what refuses an undo after a write that files no step moved the entries — the
/// backstop reconcile behind [`crate::sync::with_write`], a cut through
/// `collection_alloc::deck_to_collection`, a sync pull.
fn tokens_hold(
    tx: &Connection,
    deck_id: i64,
    restore: &[TokenEntryRow],
    states: &[TokenStateRow],
) -> Result<bool, String> {
    for row in restore {
        let now: Option<(String, i64)> = tx
            .query_row(
                "SELECT oracle_id, quantity FROM deck_token_printings
                  WHERE deck_id = ?1 AND variant = ?2 AND card_id = ?3 AND finish = ?4",
                params![deck_id, row.variant, row.card_id, row.finish],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if now != Some((row.oracle_id.clone(), row.quantity)) {
            return Ok(false);
        }
    }
    for row in states {
        let now: Option<(Option<String>, Option<i64>, String)> = tx
            .query_row(
                "SELECT card_id, quantity, state FROM deck_tokens
                  WHERE deck_id = ?1 AND oracle_id = ?2",
                params![deck_id, row.oracle_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let recorded = row
            .state
            .clone()
            .map(|state| (row.card_id.clone(), row.quantity, state));
        if now != recorded {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Two row sets as multisets: the order `read_cells` answers in is not part of the fact.
fn same_rows(mut now: Vec<CardRow>, recorded: &[CardRow]) -> bool {
    fn order(a: &CardRow, b: &CardRow) -> std::cmp::Ordering {
        let key = |r: &CardRow| {
            (
                r.category_id,
                r.variant.clone(),
                r.card_id.clone(),
                r.finish.clone(),
                r.label_id,
                r.quantity,
                r.needs_review.clone(),
                r.set_code.clone(),
                r.collector_number.clone(),
                r.lang.clone(),
                r.name.clone(),
            )
        };
        key(a).cmp(&key(b))
    }
    let mut recorded = recorded.to_vec();
    now.sort_by(order);
    recorded.sort_by(order);
    now == recorded
}

/// Each category is this deck's and has the recorded columns.
fn categories_hold<'a>(
    tx: &Connection,
    deck_id: i64,
    rows: impl Iterator<Item = &'a CategoryRow>,
) -> Result<bool, String> {
    for row in rows {
        let now = tx
            .query_row(
                "SELECT id, name, kind, is_active, sort_order, origin, variant
                   FROM deck_categories WHERE id = ?1 AND deck_id = ?2",
                params![row.id, deck_id],
                |r| {
                    Ok(CategoryRow {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        kind: r.get(2)?,
                        is_active: r.get(3)?,
                        sort_order: r.get(4)?,
                        origin: r.get(5)?,
                        variant: r.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if now.as_ref() != Some(row) {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Each carrier's row — or its whole cell, for a step written before `Carrier::finish` — still
/// holds at least as many rows wearing the recorded label as the carriers name for it.
fn carriers_hold(tx: &Connection, deck_id: i64, carriers: &[Carrier]) -> Result<bool, String> {
    type Grain<'a> = (
        i64,
        &'a str,
        i64,
        &'a str,
        (bool, Option<&'a str>),
        Option<i64>,
    );
    let mut wanted: HashMap<Grain, i64> = HashMap::new();
    for c in carriers {
        *wanted
            .entry((
                c.deck_id.unwrap_or(deck_id),
                c.variant.as_str(),
                c.category_id,
                c.card_id.as_str(),
                finish_binds(c),
                c.label_id,
            ))
            .or_default() += 1;
    }
    for ((deck, variant, category, card, (any_finish, finish), label), count) in wanted {
        let held: i64 = tx
            .query_row(
                "SELECT count(*) FROM deck_cards
                  WHERE deck_id = ?1 AND variant = ?2 AND category_id = ?3 AND card_id = ?4
                    AND label_id IS ?5
                    AND (?6 OR coalesce(finish, '') = coalesce(?7, ''))",
                params![deck, variant, category, card, label, any_finish, finish],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if held < count {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Each note is this deck's with the recorded columns, and every note the op names carries
/// exactly the recorded attachment set.
fn notes_hold<'a>(
    tx: &Connection,
    deck_id: i64,
    rows: impl Iterator<Item = &'a NoteRow>,
    attachments: &[NoteCard],
) -> Result<bool, String> {
    let mut scope: BTreeSet<i64> = attachments.iter().map(|c| c.note_id).collect();
    for row in rows {
        let now = tx
            .query_row(
                "SELECT id, deck_id, title, body, sort_order
                   FROM deck_notes WHERE id = ?1 AND deck_id = ?2",
                params![row.id, deck_id],
                |r| {
                    Ok(NoteRow {
                        id: r.get(0)?,
                        deck_id: r.get(1)?,
                        title: r.get(2)?,
                        body: r.get(3)?,
                        sort_order: r.get(4)?,
                    })
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if now.as_ref() != Some(row) {
            return Ok(false);
        }
        scope.insert(row.id);
    }
    let mut stmt = tx
        .prepare("SELECT oracle_id FROM deck_note_cards WHERE note_id = ?1")
        .map_err(|e| e.to_string())?;
    for id in scope {
        let now: BTreeSet<String> = stmt
            .query_map(params![id], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<_>>()
            .map_err(|e| e.to_string())?;
        let recorded: BTreeSet<String> = attachments
            .iter()
            .filter(|c| c.note_id == id)
            .map(|c| c.oracle_id.clone())
            .collect();
        if now != recorded {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Would a delete in `forward` — the side being applied — take rows the step never recorded?
///
/// [`holds`] reads the side being moved *away from*, which is the right question for every write
/// the reversal makes except a delete's reach. **A pile delete CASCADEs every card under it and a
/// label delete SET-NULLs it off every card in every deck**, so undoing "New category" or a quick
/// add that invented its pile takes a card the Collection tab filed into that pile since (its
/// copies left in the deck's group with no row claiming them), and undoing "New label" strips a
/// label another deck put on a card since — a press filed in *that* deck's journal, where this
/// cursor cannot see it.
///
/// A row is the step's to take when an [`Op::Cards`] scope or an [`Op::Variant`] on the same side
/// rewrites it anyway — those were checked against the other side by [`holds`] — or, for a label,
/// when the other side names its cell as a carrier of that label: those are the cards the step
/// recorded wearing it. Anything else refuses.
fn deletes_hold(
    tx: &Connection,
    deck_id: i64,
    forward: &[Op],
    backward: &[Op],
) -> Result<bool, String> {
    let rewritten = |variant: &str, category_id: i64, card_id: &str| {
        forward.iter().any(|op| match op {
            Op::Cards { scope, .. } => scope.iter().any(|cell| {
                cell.variant == variant
                    && cell.category_id == category_id
                    && cell.card_id.as_deref().is_none_or(|id| id == card_id)
            }),
            Op::Variant { variant: v, .. } => v == variant,
            _ => false,
        })
    };
    for op in forward {
        match op {
            Op::Categories { delete, .. } => {
                let mut stmt = tx
                    .prepare(
                        "SELECT variant, card_id FROM deck_cards
                          WHERE deck_id = ?1 AND category_id = ?2",
                    )
                    .map_err(|e| e.to_string())?;
                for pile in delete {
                    let under: Vec<(String, String)> = stmt
                        .query_map(params![deck_id, pile], |r| Ok((r.get(0)?, r.get(1)?)))
                        .map_err(|e| e.to_string())?
                        .collect::<rusqlite::Result<_>>()
                        .map_err(|e| e.to_string())?;
                    if !under
                        .iter()
                        .all(|(variant, card)| rewritten(variant, *pile, card))
                    {
                        return Ok(false);
                    }
                }
            }
            Op::Labels { delete, .. } => {
                let mut stmt = tx
                    .prepare(
                        "SELECT deck_id, variant, category_id, card_id FROM deck_cards
                          WHERE label_id = ?1",
                    )
                    .map_err(|e| e.to_string())?;
                for label in delete {
                    let wearing: Vec<(i64, String, i64, String)> = stmt
                        .query_map(params![label], |r| {
                            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                        })
                        .map_err(|e| e.to_string())?
                        .collect::<rusqlite::Result<_>>()
                        .map_err(|e| e.to_string())?;
                    let recorded = |deck: i64, variant: &str, category_id: i64, card: &str| {
                        backward.iter().any(|op| match op {
                            Op::Labels { carriers, .. } => carriers.iter().any(|c| {
                                c.deck_id.unwrap_or(deck_id) == deck
                                    && c.variant == variant
                                    && c.category_id == category_id
                                    && c.card_id == card
                                    && c.label_id == Some(*label)
                            }),
                            _ => false,
                        })
                    };
                    if !wearing.iter().all(|(deck, variant, category, card)| {
                        (*deck == deck_id && rewritten(variant, *category, card))
                            || recorded(*deck, variant, *category, card)
                    }) {
                        return Ok(false);
                    }
                }
            }
            _ => {}
        }
    }
    Ok(true)
}

/// May each labelling carrier in `forward` be written? Only over a row (a whole cell, for a step
/// written before `Carrier::finish`) that is bare, or already wears the label the carrier names.
///
/// A carrier's UPDATE labels its row, so applying one over a card labelled since by
/// a write that files no step replaces that label. This is the one check a label delete's undo
/// gets: its redo side records no carriers — the delete's own SET NULL is what cleared them — so
/// [`holds`] has nothing to compare, and it is the carriers being *applied* that can be asked.
///
/// **The label a carrier names stops counting as its own when this op restores it and another
/// label holds that id now** — the freed rowid was handed on, so a row wearing it wears somebody
/// else's label. A clearing carrier (`label_id: None`) is not asked: [`holds`] has already found
/// its cell wearing the label it clears, on the other side.
fn carriers_free(tx: &Connection, deck_id: i64, forward: &[Op]) -> Result<bool, String> {
    for op in forward {
        let Op::Labels {
            restore, carriers, ..
        } = op
        else {
            continue;
        };
        for c in carriers {
            let Some(label) = c.label_id else {
                continue;
            };
            let handed_on = restore.iter().any(|row| row.id == label)
                && tx
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM deck_labels WHERE id = ?1)",
                        params![label],
                        |r| r.get::<_, bool>(0),
                    )
                    .map_err(|e| e.to_string())?;
            let own = (!handed_on).then_some(label);
            let (any_finish, finish) = finish_binds(c);
            let clashing: i64 = tx
                .query_row(
                    "SELECT count(*) FROM deck_cards
                      WHERE deck_id = ?1 AND variant = ?2 AND category_id = ?3 AND card_id = ?4
                        AND label_id IS NOT NULL AND label_id IS NOT ?5
                        AND (?6 OR coalesce(finish, '') = coalesce(?7, ''))",
                    params![
                        c.deck_id.unwrap_or(deck_id),
                        c.variant,
                        c.category_id,
                        c.card_id,
                        own,
                        any_finish,
                        finish
                    ],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            if clashing > 0 {
                return Ok(false);
            }
        }
    }
    Ok(true)
}

/// A JSON value bound as the SQLite value it came out of the database as.
///
/// `serde_json::Value` has no `ToSql`, and a blanket `to_string()` would write the *text*
/// `"true"` into `theory_enabled` — which SQLite accepts, and which every later read then sees
/// as neither 0 nor 1.
struct JsonParam<'a>(&'a Value);

impl rusqlite::ToSql for JsonParam<'_> {
    fn to_sql(&self) -> rusqlite::Result<rusqlite::types::ToSqlOutput<'_>> {
        use rusqlite::types::{ToSqlOutput, Value as SqlValue};
        Ok(match self.0 {
            Value::Null => ToSqlOutput::Owned(SqlValue::Null),
            Value::Bool(b) => ToSqlOutput::Owned(SqlValue::Integer(i64::from(*b))),
            Value::Number(n) => match n.as_i64() {
                Some(i) => ToSqlOutput::Owned(SqlValue::Integer(i)),
                None => ToSqlOutput::Owned(SqlValue::Real(n.as_f64().unwrap_or_default())),
            },
            Value::String(s) => ToSqlOutput::Owned(SqlValue::Text(s.clone())),
            // An array or an object in a `decks` column is not a state this app can produce;
            // storing its JSON text is the least surprising answer and cannot fail the step.
            other => ToSqlOutput::Owned(SqlValue::Text(other.to_string())),
        })
    }
}

fn insert_cards(
    tx: &Connection,
    deck_id: i64,
    rows: &[CardRow],
    remap: &Remap,
) -> Result<(), String> {
    for row in rows {
        tx.execute(
            "INSERT INTO deck_cards
                (deck_id, category_id, variant, card_id, set_code, collector_number, lang,
                 name, label_id, quantity, needs_review, finish, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12,
                     unixepoch(), unixepoch())",
            params![
                deck_id,
                remap.category(row.category_id),
                row.variant,
                row.card_id,
                row.set_code,
                row.collector_number,
                row.lang,
                row.name,
                remap.label(row.label_id),
                row.quantity,
                row.needs_review,
                row.finish
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Bring one category back from a delete, keeping its own id where that id is free.
///
/// **Two cases, and the second is the whole reason this is not an upsert.**
///
/// 1. **Nothing holds that id** — insert with the id it had, and the cards restored beside it
///    resolve with no remap. This is what happens almost every time.
/// 2. **Something holds it** — insert under a fresh id and record the move in the remap, which
///    every later op in this step reads. `deck_categories.id` is a rowid alias, so deleting the
///    highest-numbered pile and creating another one reuses the number, and **that pile belongs
///    to the same deck** — which is why "is it this deck's row?" is not the question. Updating
///    it would rename the reader's newest pile into the one they deleted and hand it their old
///    cards.
///
/// A row that is merely being *changed back* — a rename, a switch, a reorder — is
/// [`patch_category`]'s, not this one's. The two are separate lists on [`Op::Categories`]
/// because no test of the database can tell the two intents apart after the fact.
fn restore_category(
    tx: &Connection,
    deck_id: i64,
    row: &CategoryRow,
    remap: &mut Remap,
) -> Result<(), String> {
    if taken(tx, "deck_categories", row.id)? {
        let fresh: i64 = tx
            .query_row(
                "INSERT INTO deck_categories
                    (deck_id, name, kind, is_active, sort_order, origin, variant,
                     created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, unixepoch(), unixepoch())
                 RETURNING id",
                params![
                    deck_id,
                    row.name,
                    row.kind,
                    row.is_active,
                    row.sort_order,
                    row.origin,
                    row.variant
                ],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        remap.categories.insert(row.id, fresh);
    } else {
        tx.execute(
            "INSERT INTO deck_categories
                (id, deck_id, name, kind, is_active, sort_order, origin, variant,
                 created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, unixepoch(), unixepoch())",
            params![
                row.id,
                deck_id,
                row.name,
                row.kind,
                row.is_active,
                row.sort_order,
                row.origin,
                row.variant
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Put an existing category's columns back — a rename, a switch or a reorder, undone.
///
/// The row must be there. A patch that changes nothing means the step is being replayed against
/// a deck it does not describe, which the strict-stack cursor makes unreachable and which is
/// therefore a bug rather than a state to tolerate silently.
fn patch_category(
    tx: &Connection,
    deck_id: i64,
    row: &CategoryRow,
    remap: &Remap,
) -> Result<(), String> {
    let changed = tx
        .execute(
            "UPDATE deck_categories
                SET name = ?2, kind = ?3, is_active = ?4, sort_order = ?5, origin = ?6,
                    updated_at = unixepoch()
              WHERE id = ?1 AND deck_id = ?7",
            params![
                remap.category(row.id),
                row.name,
                row.kind,
                row.is_active,
                row.sort_order,
                row.origin,
                deck_id
            ],
        )
        .map_err(|e| e.to_string())?;
    (changed > 0)
        .then_some(())
        .ok_or_else(|| MISSING_ROW.to_owned())
}

/// Bring one label back from a delete — [`restore_category`]'s two cases, over `deck_labels`.
///
/// **No `deck_id`, since schema v21**, and one refusal that is new with it: the label being
/// restored may have had its *name* taken in the meantime, by another deck, because the grain
/// is app-wide. The UNIQUE index answers that with an error the reader sees, which is the right
/// outcome — the alternative is a silent second row spelling the same word, which is the one
/// thing the new grain exists to prevent.
fn restore_label(tx: &Connection, row: &LabelRow, remap: &mut Remap) -> Result<(), String> {
    let key = crate::schema::label_name_key(&row.name);
    if taken(tx, "deck_labels", row.id)? {
        let fresh: i64 = tx
            .query_row(
                "INSERT INTO deck_labels (name, name_key, color, created_at, updated_at)
                 VALUES (?1, ?2, ?3, unixepoch(), unixepoch()) RETURNING id",
                params![row.name, key, row.color],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        remap.labels.insert(row.id, fresh);
    } else {
        tx.execute(
            "INSERT INTO deck_labels (id, name, name_key, color, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, unixepoch(), unixepoch())",
            params![row.id, row.name, key, row.color],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Bring one note back from a delete — [`restore_category`]'s two cases, over `deck_notes`.
///
/// The **row's own** `deck_id`, which is the step's in every step this app records — see
/// [`NoteRow::deck_id`]. The two cases are the category's exactly: the id is free and the note
/// comes back under it, so the `attachments` beside it resolve with no remap; or something
/// holds it — almost always the reader's own newer note, `deck_notes.id` being a rowid alias —
/// and the note comes back under a fresh id which every later op in the step reads through
/// [`Remap`]. Updating the row in place instead would overwrite that newer note with the one
/// the reader deleted, which is the whole failure [`Op::Notes`] splits its two lists to avoid.
///
/// **No unique index can refuse this**, unlike [`restore_label`]: `deck_notes` is uid-only and
/// has no grain, deliberately — two devices each typing a note about the mana base must stay
/// two notes.
fn restore_note(tx: &Connection, row: &NoteRow, remap: &mut Remap) -> Result<(), String> {
    if taken(tx, "deck_notes", row.id)? {
        let fresh: i64 = tx
            .query_row(
                "INSERT INTO deck_notes
                    (deck_id, title, body, sort_order, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, unixepoch(), unixepoch())
                 RETURNING id",
                params![row.deck_id, row.title, row.body, row.sort_order],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        remap.notes.insert(row.id, fresh);
    } else {
        tx.execute(
            "INSERT INTO deck_notes
                (id, deck_id, title, body, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, unixepoch(), unixepoch())",
            params![row.id, row.deck_id, row.title, row.body, row.sort_order],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Put an existing note's columns back — a retitle, a rewrite or a reorder, undone.
///
/// [`patch_category`]'s contract: the row must be there, and `AND deck_id = ?5` is the fence
/// that keeps a step from rewriting another deck's notebook. A patch that changes nothing means
/// the step is being replayed against a deck it does not describe, which the strict-stack cursor
/// makes unreachable and which is therefore a bug rather than a state to tolerate in silence.
fn patch_note(tx: &Connection, deck_id: i64, row: &NoteRow, remap: &Remap) -> Result<(), String> {
    let changed = tx
        .execute(
            "UPDATE deck_notes
                SET title = ?2, body = ?3, sort_order = ?4, updated_at = unixepoch()
              WHERE id = ?1 AND deck_id = ?5",
            params![
                remap.note(row.id),
                row.title,
                row.body,
                row.sort_order,
                deck_id
            ],
        )
        .map_err(|e| e.to_string())?;
    (changed > 0)
        .then_some(())
        .ok_or_else(|| MISSING_ROW.to_owned())
}

/// Is anything at all sitting on this rowid?
///
/// **Deck-blind on purpose.** The question a restore asks is "may I have my id back", and the
/// answer is no whoever holds it — a pile of this very deck, made after the delete, is the
/// commonest holder and the one that made the deck-scoped version of this check wrong.
///
/// The table name is interpolated because `PRAGMA`-free SQLite has no parameter position for
/// one; all three call sites pass a literal from this module and no caller reaches it.
fn taken(tx: &Connection, table: &str, id: i64) -> Result<bool, String> {
    tx.query_row(
        &format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE id = ?1)"),
        params![id],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

/// The audit id of the next thing Ctrl+Z would undo in this deck, or `None`.
///
/// The newest step of this deck that is still applied. `audit_id DESC` rather than a stamp:
/// `deck_audit.at` is `unixepoch()` and a single press can write two rows inside one second —
/// the same reason `deck_audit::list` tie-breaks on the id, one table over.
pub fn next_undo(conn: &Connection, deck_id: i64) -> Result<Option<i64>, String> {
    conn.query_row(
        "SELECT audit_id FROM deck_undo
          WHERE deck_id = ?1 AND undone_at IS NULL
          ORDER BY audit_id DESC LIMIT 1",
        params![deck_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// The audit id of the change Ctrl+Y may put back in this deck, or `None` — [`next_undo`]'s
/// mirror, and what makes a redo checked rather than trusted.
///
/// The undone step **above the cursor** with the **newest `undone_at`**:
///
/// * **Above the cursor**, because an applied step newer than an undone one can only have been
///   filed after the undo — the reader edited past it, in this window or another, and that branch
///   is gone.
/// * **Newest stamp**, because among the undone steps above the cursor the one undone last is the
///   top of the stack, and a step undone before the last edit — a dead branch that the cursor has
///   since come back down past — always carries an older stamp than any undone after it. That
///   holds only if stamps strictly increase within a deck, which is why [`apply_reversal`] stamps
///   `max(now, newest + 1)` rather than the wall clock: two presses inside one second would tie,
///   and a tie broken by id picks the dead branch
///   (`a_change_undone_before_a_later_edit_can_never_be_redone`).
pub fn next_redo(conn: &Connection, deck_id: i64) -> Result<Option<i64>, String> {
    conn.query_row(
        "SELECT audit_id FROM deck_undo
          WHERE deck_id = ?1 AND undone_at IS NOT NULL
            AND audit_id > coalesce((SELECT max(audit_id) FROM deck_undo
                                      WHERE deck_id = ?1 AND undone_at IS NULL), 0)
          ORDER BY undone_at DESC, audit_id ASC LIMIT 1",
        params![deck_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// The step stored for one history row, and whether it has been undone.
pub fn read_step(conn: &Connection, audit_id: i64) -> Result<Option<(Step, bool)>, String> {
    let found: Option<(String, Option<i64>)> = conn
        .query_row(
            "SELECT step, undone_at FROM deck_undo WHERE audit_id = ?1",
            params![audit_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    match found {
        Some((json, undone_at)) => {
            let step: Step = serde_json::from_str(&json).map_err(|e| e.to_string())?;
            Ok(Some((step, undone_at.is_some())))
        }
        None => Ok(None),
    }
}

// ---------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------

/// What the toolbar's two buttons draw: the change each would reverse, or `None`.
///
/// The whole `DeckAuditEntry` rather than a sentence, because a sentence is domain logic —
/// `auditText.ts` words it, and the button reads "Undo — Removed 2 × Lightning Bolt" by asking
/// that module. The same split every row of the history drawer already goes through.
///
/// **A batch's step is keyed on one row and takes back many** (`crate::deck_apply`), so the
/// entry alone would label a 50-card move `Undo — Moved Bear`. `undo_covers` / `redo_covers` are
/// that step's [`Step::covers`] — how many journalled rows it takes back — for `auditText.ts` to
/// word as a count; `None` for a step that covers one (every single command's, and a batch's
/// filed before the field).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckUndoState {
    pub undo: Option<crate::deck_audit::DeckAuditEntry>,
    pub redo: Option<crate::deck_audit::DeckAuditEntry>,
    pub undo_covers: Option<i64>,
    pub redo_covers: Option<i64>,
}

/// The `deck` payload an undo or a redo records, and the whole of what makes the pair legible.
///
/// `of` is the history row being reversed, which is what lets `auditText.ts` render the undone
/// change's own sentence inside the verb rather than "Changed the deck". `covers` is the step's
/// count where it took back more than that one row ([`Step::covers`]) — `Undid: Moved 50 cards`
/// rather than the last card's name — and absent otherwise, so a single command's reversal row
/// is written exactly as it always was.
fn reversal_payload(field: &str, of: i64, covers: Option<i64>) -> Value {
    match covers {
        Some(covers) => json!({ "field": field, "of": of, "covers": covers }),
        None => json!({ "field": field, "of": of }),
    }
}

/// One history row for the reversal itself.
///
/// **`delta` is negated on an undo and carried straight on a redo**, so the day header's
/// `+7 / −6` roll-up still adds up: undoing an add of two copies takes two copies out of the
/// day's arithmetic, which is what happened.
fn record_reversal(
    tx: &Connection,
    deck_id: i64,
    field: &str,
    of: i64,
    delta: i64,
    covers: Option<i64>,
) -> Result<(), String> {
    crate::deck_audit::record(
        tx,
        deck_id,
        crate::deck_audit::DECK_LEVEL,
        crate::deck_audit::DECK,
        None,
        &reversal_payload(field, of, covers),
        delta,
    )?;
    Ok(())
}

/// Apply one step, in one transaction, and record the history row for having done it.
///
/// `undoing` picks the direction. The id is checked against the cursor — [`next_undo`], or
/// [`next_redo`] for a redo — rather than trusted: the webview's toolbar can be a moment behind
/// the deck, and undoing "the most recent change" when the most recent change is not the one on
/// the button is exactly the surprise this feature must not produce. **Then the deck itself is
/// checked** ([`plan`]), because a write that files no step moves the rows without moving the
/// cursor; see the module doc.
///
/// **A refused undo at the cursor retires its step** — deletes the `deck_undo` row, keeps the
/// history row, commits that and nothing else, and answers [`RETIRED`] — because the cursor would
/// otherwise refuse the same way at every press and nothing older could ever be undone. "Refused"
/// means [`plan`] said no **or the write itself failed**: it runs inside a savepoint, and any
/// error rolls back to it, so a constraint nobody foresaw (a label deleted since, a pile name
/// taken since) cannot wedge the cursor either. A refused redo writes nothing and answers
/// [`MOVED_ON`], or the write's own error.
pub fn apply_reversal(
    conn: &Connection,
    deck_id: i64,
    audit_id: i64,
    undoing: bool,
) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    if undoing {
        match next_undo(&tx, deck_id)? {
            None => return Err(NOTHING_TO_UNDO.to_owned()),
            Some(cursor) if cursor != audit_id => return Err(MOVED_ON.to_owned()),
            Some(_) => {}
        }
    }
    let (step, undone) = read_step(&tx, audit_id)?.ok_or(NOTHING_TO_UNDO)?;
    if !undoing {
        if !undone {
            return Err(NOTHING_TO_REDO.to_owned());
        }
        if next_redo(&tx, deck_id)? != Some(audit_id) {
            return Err(MOVED_ON.to_owned());
        }
    }
    let entry = crate::deck_audit::by_id(&tx, audit_id)?.ok_or(NOTHING_TO_UNDO)?;
    if entry.deck_id != deck_id {
        return Err(MOVED_ON.to_owned());
    }

    let (forward, backward) = match undoing {
        true => (&step.undo, &step.redo),
        false => (&step.redo, &step.undo),
    };
    // `None` when the reversal went through; otherwise why it did not — no plan (the deck moved
    // on), or the write's own error, already rolled back to the savepoint.
    let refused: Option<Option<String>> = match plan(&tx, deck_id, forward, backward)? {
        None => Some(None),
        Some(ops) => {
            tx.execute_batch("SAVEPOINT reversal")
                .map_err(|e| e.to_string())?;
            // A reversal that takes cards off the live list sends their copies to `Recently
            // removed`, as every other removal does (issue #1494). The step itself still names
            // `deck_cards` alone — the copies' move is the deck module's, inside this savepoint,
            // so a reversal that fails moves no card either.
            let applied = crate::deck::live_claims(&tx, deck_id).and_then(|before| {
                apply(&tx, deck_id, &ops)?;
                crate::deck::release_dropped_claims(&tx, deck_id, &before)
            });
            match applied {
                Ok(()) => {
                    tx.execute_batch("RELEASE reversal")
                        .map_err(|e| e.to_string())?;
                    None
                }
                Err(e) => {
                    tx.execute_batch("ROLLBACK TO reversal; RELEASE reversal")
                        .map_err(|e| e.to_string())?;
                    Some(Some(e))
                }
            }
        }
    };
    if let Some(failure) = refused {
        if !undoing {
            return Err(failure.unwrap_or_else(|| MOVED_ON.to_owned()));
        }
        if let Some(e) = failure {
            // The reader hears [`RETIRED`]; the constraint that failed is worth a line for
            // whoever reads the log, because a step that no check foresaw may be a step built
            // wrong.
            eprintln!("deck {deck_id}: undo of history row {audit_id} failed and was retired: {e}");
        }
        tx.execute(
            "DELETE FROM deck_undo WHERE audit_id = ?1",
            params![audit_id],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        return Err(RETIRED.to_owned());
    }
    if undoing {
        // Strictly increasing within the deck, and never behind the wall clock — see
        // [`next_redo`] for why a plain `unixepoch()` is the bug.
        tx.execute(
            "UPDATE deck_undo
                SET undone_at = max(unixepoch(),
                                    coalesce((SELECT max(undone_at) FROM deck_undo
                                               WHERE deck_id = ?2), 0) + 1)
              WHERE audit_id = ?1",
            params![audit_id, deck_id],
        )
    } else {
        tx.execute(
            "UPDATE deck_undo SET undone_at = NULL WHERE audit_id = ?1",
            params![audit_id],
        )
    }
    .map_err(|e| e.to_string())?;
    crate::deck::touch_deck(&tx, deck_id)?;
    // The press's own net where the step carries one (a batch, [`Step::delta`]); otherwise the
    // row the step is keyed on is the whole press, and its `delta` is the press's.
    let delta = step.delta.unwrap_or(entry.delta);
    record_reversal(
        &tx,
        deck_id,
        if undoing { "undo" } else { "redo" },
        audit_id,
        if undoing { -delta } else { delta },
        step.covers_several(),
    )?;
    tx.commit().map_err(|e| e.to_string())
}

/// What the deck's Undo and Redo buttons would do, or `None` for each.
///
/// **`redo` takes the id from the caller**, because the redo stack lives in the webview and
/// dies with the window — the reader's position in a session is not a fact about the deck. This
/// answers what that id names so the button can be labelled, and refuses nothing: a `redo` that
/// has stopped being redoable simply comes back `None`.
/// The answer itself, over a connection the caller already holds.
pub fn undo_state(
    conn: &Connection,
    deck_id: i64,
    redo_id: Option<i64>,
) -> Result<DeckUndoState, String> {
    let undo = match next_undo(conn, deck_id)? {
        Some(id) => crate::deck_audit::by_id(conn, id)?,
        None => None,
    };
    // The press's own question, [`next_redo`], so a window whose redo another window has
    // overtaken draws a greyed button rather than one that is refused when pressed.
    let redo = match redo_id {
        Some(id) if next_redo(conn, deck_id)? == Some(id) => {
            crate::deck_audit::by_id(conn, id)?.filter(|e| e.deck_id == deck_id)
        }
        _ => None,
    };
    // The step of the same row, read only where there is an entry to label.
    let covers = |entry: &Option<crate::deck_audit::DeckAuditEntry>| match entry {
        Some(e) => Ok(read_step(conn, e.id)?.and_then(|(step, _)| step.covers_several())),
        None => Ok::<_, String>(None),
    };
    Ok(DeckUndoState {
        undo_covers: covers(&undo)?,
        redo_covers: covers(&redo)?,
        undo,
        redo,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::deck::DeckInput;

    /// Two printings of one card and one of another — a swap needs two printings of one oracle
    /// card, and a move needs somewhere to go. `deck_audit`'s fixture, for its reasons.
    fn seeded() -> Connection {
        let conn = crate::schema::memory_pair();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,mana_cost,cmc,type_line,prices,finishes,raw)
               VALUES
                 ('bolt-lea','o1','Lightning Bolt','lea','161','en','normal','common',
                  '{R}',1.0,'Instant','{"usd":"400.00"}','["nonfoil"]','{}'),
                 ('bolt-m10','o1','Lightning Bolt','m10','146','en','normal','common',
                  '{R}',1.5,'Instant','{"usd":"1.50"}','["nonfoil","foil"]','{}'),
                 ('serra-lea','o2','Serra Angel','lea','175','en','normal','uncommon',
                  '{3}{W}{W}',5.0,'Creature — Angel','{"usd":"120.00"}','["nonfoil"]','{}');"#,
        )
        .unwrap();
        conn
    }

    fn deck(conn: &Connection, name: &str) -> i64 {
        crate::deck::create_deck(
            conn,
            &DeckInput {
                name: name.to_owned(),
                format_key: "modern".to_owned(),
                ..Default::default()
            },
        )
        .unwrap()
        .id
    }

    /// The live pile of that name, found or made — the list every fixture here files into
    /// unless it says otherwise.
    fn category(conn: &Connection, deck_id: i64, name: &str) -> i64 {
        category_in(conn, deck_id, "live", name)
    }

    /// The pile of that name in one list, found or made. **Since user schema v53 each list keeps
    /// its own piles** and every card write refuses a pile of the other list, so a theory card is
    /// filed through this with `"theory"` and never through [`category`].
    fn category_in(conn: &Connection, deck_id: i64, variant: &str, name: &str) -> i64 {
        crate::deck_meta::category_for_name(conn, deck_id, variant, name).unwrap()
    }

    fn quantity(conn: &Connection, deck_id: i64, category_id: i64, card_id: &str) -> i64 {
        conn.query_row(
            "SELECT coalesce(sum(quantity), 0) FROM deck_cards
              WHERE deck_id = ?1 AND category_id = ?2 AND card_id = ?3 AND variant = 'live'",
            params![deck_id, category_id, card_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// Everything about this deck that a step is supposed to be able to put back, as one
    /// comparable value.
    ///
    /// **`deck_cards.id`, `created_at` and `updated_at` are deliberately left out**, for
    /// [`CardRow`]'s reason: a restored row is a new row, and a snapshot that compared ids
    /// would assert the one thing this design says is not promised. Everything a reader can
    /// see is in here — including `label_id` and `needs_review`, which are the two columns an
    /// "obvious" reversal built out of the audit payload would silently drop.
    ///
    /// **`finish` is a third column of exactly that kind, and it joined this list late** (v18).
    /// A sweep that did not read it would report every finish case below as passing while undo
    /// restored the right count in the wrong object — the assertion would be there and would be
    /// checking nothing. A column added to `deck_cards` that a reader can see is owed a place
    /// here in the same commit.
    ///
    /// **A pile's `variant` is read for the same reason** (user schema v53): each list keeps its
    /// own piles, and a reversal that put a pile back into the wrong list would otherwise restore
    /// the right name, kind and order and pass — while the Theory tab lost a column and the
    /// Actual tab gained one.
    fn snapshot(conn: &Connection, deck_id: i64) -> Vec<String> {
        let mut out = Vec::new();
        let mut cards = conn
            .prepare(
                "SELECT category_id, variant, card_id, set_code, collector_number, lang, name,
                        coalesce(label_id, -1), quantity, coalesce(needs_review, ''),
                        coalesce(finish, '')
                   FROM deck_cards WHERE deck_id = ?1",
            )
            .unwrap();
        out.extend(
            cards
                .query_map(params![deck_id], |r| {
                    Ok(format!(
                        "card {}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}",
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, i64>(7)?,
                        r.get::<_, i64>(8)?,
                        r.get::<_, String>(9)?,
                        r.get::<_, String>(10)?,
                    ))
                })
                .unwrap()
                .map(Result::unwrap),
        );
        let mut cats = conn
            .prepare(
                "SELECT variant, name, kind, is_active, sort_order, origin
                   FROM deck_categories WHERE deck_id = ?1",
            )
            .unwrap();
        out.extend(
            cats.query_map(params![deck_id], |r| {
                Ok(format!(
                    "category {}|{}|{}|{}|{}|{}",
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, String>(5)?,
                ))
            })
            .unwrap()
            .map(Result::unwrap),
        );
        // **Every label, not this deck's**, since schema v21 — there is no such thing as this
        // deck's. A label write is app-wide now, so a snapshot narrowed to one deck would let a
        // botched reversal leave another deck's label renamed and call the deck restored.
        let mut labels = conn.prepare("SELECT name, color FROM deck_labels").unwrap();
        out.extend(
            labels
                .query_map([], |r| {
                    Ok(format!(
                        "label {}|{}",
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?
                    ))
                })
                .unwrap()
                .map(Result::unwrap),
        );
        for field in DECK_FIELDS {
            let value = read_deck_fields(conn, deck_id, &[field]).unwrap();
            out.push(format!("deck {field}={}", value[*field]));
        }
        // **The token entries and the token states** (user schema v52) — every column a reader
        // can see, for `finish`'s reason above: a token write that restored the right count at
        // the wrong printing, or put a dismissal back without its legacy quantity, would pass a
        // snapshot that did not read them. And the *card* cases need them as much as the token
        // ones do: a cut that reconciles a Treasure away has to put its entries back on undo.
        let mut entries = conn
            .prepare(
                "SELECT variant, oracle_id, card_id, finish, quantity
                   FROM deck_token_printings WHERE deck_id = ?1",
            )
            .unwrap();
        out.extend(
            entries
                .query_map(params![deck_id], |r| {
                    Ok(format!(
                        "token entry {}|{}|{}|{}|{}",
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, i64>(4)?,
                    ))
                })
                .unwrap()
                .map(Result::unwrap),
        );
        let mut states = conn
            .prepare(
                "SELECT oracle_id, coalesce(card_id, ''), coalesce(quantity, -1), state
                   FROM deck_tokens WHERE deck_id = ?1",
            )
            .unwrap();
        out.extend(
            states
                .query_map(params![deck_id], |r| {
                    Ok(format!(
                        "token state {}|{}|{}|{}",
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                    ))
                })
                .unwrap()
                .map(Result::unwrap),
        );
        out.sort();
        out
    }

    /// Undo the deck's newest step — [`apply_reversal`] itself, so the sweeps exercise the
    /// command's own path rather than a second implementation of it that could drift.
    fn undo(conn: &Connection, deck_id: i64) -> Result<(), String> {
        let audit_id = next_undo(conn, deck_id)?.ok_or(NOTHING_TO_UNDO)?;
        apply_reversal(conn, deck_id, audit_id, true)
    }

    /// Redo it again.
    fn redo(conn: &Connection, deck_id: i64, audit_id: i64) -> Result<(), String> {
        apply_reversal(conn, deck_id, audit_id, false)
    }

    /// One command under test: what to call it in a failure, the state it needs, and the one
    /// call being measured.
    ///
    /// **The setup is a separate function and not the first two lines of `drive`**, because the
    /// snapshot is taken between them. A case that built its fixture inside `drive` would be
    /// asserting that undo reverses *two* writes, which is the opposite of the strict-stack
    /// rule — `every_deck_write_leaves_exactly_one_audit_row` splits them the same way, by
    /// clearing the history between the two.
    type Case = (&'static str, fn(&Connection, i64), fn(&Connection, i64));

    /// A case that needs nothing beyond [`fresh`].
    fn nothing(_: &Connection, _: i64) {}

    /// A deck with two piles, a label and some cards in it — enough state that a step which
    /// dropped a column would show up in [`snapshot`] rather than comparing two empty decks.
    ///
    /// **The theory card has a `Ramp` of its own** (user schema v53): a pile belongs to one list,
    /// so the plan's `Ramp` is a second row beside the live one, and filing `bolt-m10` into the
    /// live pile is refused. Two same-named piles in two lists is also what makes a reversal that
    /// restored a pile into the wrong list show up in [`snapshot`].
    fn fresh() -> (Connection, i64) {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let ramp = category(&conn, id, "Ramp");
        let draw = category(&conn, id, "Draw");
        let plan = category_in(&conn, id, "theory", "Ramp");
        crate::deck::add_card(&conn, id, "bolt-lea", Some(ramp), None, "live", None, 2).unwrap();
        crate::deck::add_card(&conn, id, "serra-lea", Some(draw), None, "live", None, 1).unwrap();
        crate::deck::add_card(&conn, id, "bolt-m10", Some(plan), None, "theory", None, 3).unwrap();
        let label = crate::deck_meta::create_label(&conn, Some(id), "Cut candidate", "amber")
            .unwrap()
            .id;
        crate::deck_meta::set_card_label(&conn, id, "serra-lea", draw, "live", None, Some(label))
            .unwrap();
        (conn, id)
    }

    fn ramp(conn: &Connection, deck_id: i64) -> i64 {
        category(conn, deck_id, "Ramp")
    }

    fn draw(conn: &Connection, deck_id: i64) -> i64 {
        category(conn, deck_id, "Draw")
    }

    /// The plan's own `Ramp`, which [`fresh`] files its theory card into — [`ramp`] is the live
    /// list's, and a theory write naming it is refused.
    fn plan_ramp(conn: &Connection, deck_id: i64) -> i64 {
        category_in(conn, deck_id, "theory", "Ramp")
    }

    /// The card commands, each driven once over the same fixture.
    fn card_write_cases() -> Vec<Case> {
        vec![
            ("deck_add_card", nothing, |c, id| {
                crate::deck::add_card(c, id, "serra-lea", Some(ramp(c, id)), None, "live", None, 4)
                    .unwrap();
            }),
            ("deck_add_card (folding onto a row)", nothing, |c, id| {
                crate::deck::add_card(c, id, "bolt-lea", Some(ramp(c, id)), None, "live", None, 3)
                    .unwrap();
            }),
            ("deck_set_card_quantity", nothing, |c, id| {
                crate::deck::set_card_quantity(c, id, "bolt-lea", ramp(c, id), "live", None, 7)
                    .unwrap();
            }),
            ("deck_set_card_quantity (zero)", nothing, |c, id| {
                crate::deck::set_card_quantity(c, id, "bolt-lea", ramp(c, id), "live", None, 0)
                    .unwrap();
            }),
            (
                // The label and the `needs_review` sentence are what a reversal rebuilt from the
                // audit payload would lose: that row records a category, a quantity and a
                // reason, and the label the reader put on the card is in none of them.
                "deck_set_card_quantity (zero, a labelled row)",
                nothing,
                |c, id| {
                    crate::deck::set_card_quantity(
                        c,
                        id,
                        "serra-lea",
                        draw(c, id),
                        "live",
                        None,
                        0,
                    )
                    .unwrap();
                },
            ),
            ("deck_move_card", nothing, |c, id| {
                let to = draw(c, id);
                crate::deck::move_card(
                    c,
                    id,
                    "bolt-lea",
                    ramp(c, id),
                    Some(to),
                    None,
                    "live",
                    None,
                )
                .unwrap();
            }),
            (
                "deck_move_card (folding onto a row)",
                |c, id| {
                    crate::deck::add_card(
                        c,
                        id,
                        "bolt-lea",
                        Some(draw(c, id)),
                        None,
                        "live",
                        None,
                        5,
                    )
                    .unwrap();
                },
                |c, id| {
                    let to = draw(c, id);
                    crate::deck::move_card(
                        c,
                        id,
                        "bolt-lea",
                        ramp(c, id),
                        Some(to),
                        None,
                        "live",
                        None,
                    )
                    .unwrap();
                },
            ),
            (
                // The name arm, which **creates** the pile it moves into — `add_card`'s second
                // entrance, grown on this command by main while this branch was open. Undo has
                // to take the column away along with the card that made it, or the deck keeps a
                // heading for a card that is no longer under it.
                "deck_move_card (inventing a category by name)",
                nothing,
                |c, id| {
                    crate::deck::move_card(
                        c,
                        id,
                        "bolt-lea",
                        ramp(c, id),
                        None,
                        Some("Landfall"),
                        "live",
                        None,
                    )
                    .unwrap();
                },
            ),
            ("deck_swap_printing", nothing, |c, id| {
                crate::deck::swap_printing(
                    c,
                    id,
                    "bolt-lea",
                    "bolt-m10",
                    ramp(c, id),
                    "live",
                    None,
                )
                .unwrap();
            }),
            ("deck_split_printing", nothing, |c, id| {
                crate::deck::split_printing(
                    c,
                    id,
                    "bolt-lea",
                    "bolt-m10",
                    ramp(c, id),
                    "live",
                    None,
                    1,
                )
                .unwrap();
            }),
            (
                // **The row comes back at the finish it had, or undo is a silent data loss.**
                // `CardRow::finish` is the whole of what makes this pass; without it the row is
                // restored with the right count in the wrong object, which nothing on screen
                // announces and no other assertion here would catch.
                "deck_set_card_finish",
                // `bolt-m10` rather than `bolt-lea`, because Alpha printed no foils and
                // `set_card_finish` reads `cards.finishes` — the fixture's lists are the real
                // ones. `fresh` files this printing under `theory`, so the live row is made here.
                |c, id| {
                    crate::deck::add_card(
                        c,
                        id,
                        "bolt-m10",
                        Some(ramp(c, id)),
                        None,
                        "live",
                        None,
                        2,
                    )
                    .unwrap();
                },
                |c, id| {
                    crate::deck::set_card_finish(
                        c,
                        id,
                        "bolt-m10",
                        ramp(c, id),
                        "live",
                        None,
                        Some("foil"),
                    )
                    .unwrap();
                },
            ),
            (
                // The fold, which is the half a boolean in the audit payload cannot reverse:
                // two rows became one, and only the recorded rows say what the two were.
                "deck_set_card_finish (folding onto a row)",
                |c, id| {
                    for finish in [None, Some("foil")] {
                        crate::deck::add_card(
                            c,
                            id,
                            "bolt-m10",
                            Some(ramp(c, id)),
                            None,
                            "live",
                            finish,
                            5,
                        )
                        .unwrap();
                    }
                },
                |c, id| {
                    crate::deck::set_card_finish(
                        c,
                        id,
                        "bolt-m10",
                        ramp(c, id),
                        "live",
                        None,
                        Some("foil"),
                    )
                    .unwrap();
                },
            ),
            (
                "deck_swap_printing (folding onto a row)",
                |c, id| {
                    crate::deck::add_card(
                        c,
                        id,
                        "bolt-m10",
                        Some(ramp(c, id)),
                        None,
                        "live",
                        None,
                        6,
                    )
                    .unwrap();
                },
                |c, id| {
                    crate::deck::swap_printing(
                        c,
                        id,
                        "bolt-lea",
                        "bolt-m10",
                        ramp(c, id),
                        "live",
                        None,
                    )
                    .unwrap();
                },
            ),
            ("deck_category_clear", nothing, |c, id| {
                crate::deck::clear_category(c, id, ramp(c, id), "live").unwrap();
            }),
            (
                // The same press one scope out, and the case above cannot stand in for it:
                // [`fresh`] puts live cards in **two** piles, so this step carries a cell per
                // pile where that one carries a single cell. A `clear_variant` that recorded
                // only the pile it happened to read first would pass every assertion the
                // category clear makes and lose a whole column to Ctrl+Z.
                "deck_clear",
                nothing,
                |c, id| {
                    crate::deck::clear_variant(c, id, "live").unwrap();
                },
            ),
            (
                // The name arm, which **creates** a pile. Undo has to take the column away
                // again along with the card that made it — otherwise the deck keeps a
                // `Landfall` heading for a card it no longer holds, which TypeScript happens to
                // hide (an empty `auto` pile draws nothing) and which is a lie either way.
                "deck_add_card (inventing a category by name)",
                nothing,
                |c, id| {
                    crate::deck::add_card(
                        c,
                        id,
                        "serra-lea",
                        None,
                        Some("Landfall"),
                        "live",
                        None,
                        2,
                    )
                    .unwrap();
                },
            ),
            (
                // The card menu's `Add to actual` (issue #592): the plan's card into the live
                // pile of the same name, which [`fresh`] already has.
                "deck_add_card_to_other_list",
                with_a_plan,
                |c, id| {
                    crate::deck::add_card_to_other_list(
                        c,
                        id,
                        "bolt-m10",
                        plan_ramp(c, id),
                        "live",
                        None,
                        1,
                    )
                    .unwrap();
                },
            ),
            (
                // `Add to theory` out of a pile the plan lacks, which **makes** it. Undo has to
                // take the plan's new `Draw` away with the card — the name arm's case above, one
                // entrance over.
                "deck_add_card_to_other_list (inventing the other list's pile)",
                with_a_plan,
                |c, id| {
                    crate::deck::add_card_to_other_list(
                        c,
                        id,
                        "serra-lea",
                        draw(c, id),
                        "theory",
                        None,
                        1,
                    )
                    .unwrap();
                },
            ),
        ]
    }

    /// [`fresh`]'s deck with its plan switched on — the only kind of deck the card menu offers
    /// `Add to actual` / `Add to theory` on. [`fresh`] has started the plan already, so the switch
    /// moves nothing and only seeds the plan's four zones.
    fn with_a_plan(conn: &Connection, deck_id: i64) {
        crate::deck::update_deck(
            conn,
            deck_id,
            &crate::deck::DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    }

    /// The deck-row, import and theory writes.
    fn deck_write_cases() -> Vec<Case> {
        vec![
            ("deck_update (name)", nothing, |c, id| {
                crate::deck::update_deck(
                    c,
                    id,
                    &crate::deck::DeckPatch {
                        name: Some("Burn v2".to_owned()),
                        ..Default::default()
                    },
                )
                .unwrap();
            }),
            // Schema v18's column, driven here rather than trusted to ride along: [`snapshot`]
            // sweeps [`DECK_FIELDS`], so a column added to the patch and *not* to that list
            // would leave this case passing while the platform stayed where the press put it.
            ("deck_update (game)", nothing, |c, id| {
                crate::deck::update_deck(
                    c,
                    id,
                    &crate::deck::DeckPatch {
                        game_key: Some("arena".to_owned()),
                        ..Default::default()
                    },
                )
                .unwrap();
            }),
            // Schema v26's column, driven for the reason the case above it is: [`snapshot`]
            // sweeps [`DECK_FIELDS`], so a column added to the patch and *not* to that list
            // would leave this case passing while the bracket stayed where the press put it.
            ("deck_update (bracket)", nothing, |c, id| {
                crate::deck::update_deck(
                    c,
                    id,
                    &crate::deck::DeckPatch {
                        bracket: Some(4),
                        ..Default::default()
                    },
                )
                .unwrap();
            }),
            (
                // **Two history rows, one step, one Ctrl+Z.** A cursor that could land between
                // them would put half a settings form back.
                //
                // The second field is arbitrary and is only here to make the press two facts —
                // it was `is_built` until schema v25 dropped that column, and `archived` says
                // the same nothing in its place.
                "deck_update (two fields at once)",
                nothing,
                |c, id| {
                    crate::deck::update_deck(
                        c,
                        id,
                        &crate::deck::DeckPatch {
                            name: Some("Burn v2".to_owned()),
                            archived: Some(true),
                            ..Default::default()
                        },
                    )
                    .unwrap();
                },
            ),
            (
                // The one deck-row write that moves cards. The audit row says
                // `{field:"theory",from:false,to:true}` and nothing anywhere else records which
                // rows were live — this case is why the journal exists at all.
                //
                // **The plan is emptied first**, because [`fresh`] starts one and a started plan
                // is the arm that moves nothing. And since user schema v53 the move also clones
                // every live pile into the plan and files each card into its clone, so the undo
                // has to take those clones away with the cards — [`snapshot`] reads every pile
                // with its list, which is what holds the step to that.
                "deck_update (theory on, which moves the live list)",
                |c, id| {
                    crate::deck::clear_variant(c, id, "theory").unwrap();
                },
                |c, id| {
                    crate::deck::update_deck(
                        c,
                        id,
                        &crate::deck::DeckPatch {
                            theory_enabled: Some(true),
                            ..Default::default()
                        },
                    )
                    .unwrap();
                },
            ),
            (
                // The arm that moves nothing — a plan already started, which is [`fresh`]'s — and
                // still writes piles since user schema v53: the plan's four rules zones, which it
                // has none of until the switch makes them. Undo takes them away again.
                "deck_update (theory on over a plan already started)",
                nothing,
                |c, id| {
                    crate::deck::update_deck(
                        c,
                        id,
                        &crate::deck::DeckPatch {
                            theory_enabled: Some(true),
                            ..Default::default()
                        },
                    )
                    .unwrap();
                },
            ),
            (
                // Schema v40's kind, driven for the reason `game` and `bracket` above it are —
                // [`snapshot`] sweeps [`DECK_FIELDS`], so a column added to the patch and not to
                // that list leaves the case passing while the deck stays where the press put it
                // — and for one more of its own. This is the only patch field whose write moves
                // **two** columns: `deck::deck_kind` clears `theory_enabled` as it sets this, so
                // a list carrying one of the pair and not the other would let Ctrl+Z restore the
                // plan and leave the deck virtual, which is `1/1` — the pair that names no kind
                // at all. The deck is switched to theory first so that both halves have
                // somewhere to move from.
                //
                // **What this case does not claim** is that the cardboard comes back: becoming
                // virtual also files the deck's copies into `Recently removed` and deletes its
                // group, and a step writes neither table. `snapshot` reads `decks` and
                // `deck_cards`, which is exactly the scope an undo restores.
                "deck_update (virtual, which clears the theory flag with it)",
                |c: &Connection, id: i64| {
                    crate::deck::update_deck(
                        c,
                        id,
                        &crate::deck::DeckPatch {
                            theory_enabled: Some(true),
                            ..Default::default()
                        },
                    )
                    .unwrap();
                },
                |c, id| {
                    crate::deck::update_deck(
                        c,
                        id,
                        &crate::deck::DeckPatch {
                            virtual_only: Some(true),
                            ..Default::default()
                        },
                    )
                    .unwrap();
                },
            ),
            ("deck_set_folder", nothing, |c, id| {
                let folder = crate::deck_meta::create_folder(c, None, "Commander")
                    .unwrap()
                    .id;
                crate::deck::set_folder(c, id, Some(folder)).unwrap();
            }),
            (
                // `None` is a real value here rather than "leave it", which is the whole reason
                // this is a command and not a `DeckPatch` field — and the half an undo needs.
                "deck_set_folder (back to the root)",
                |c, id| {
                    let folder = crate::deck_meta::create_folder(c, None, "Commander")
                        .unwrap()
                        .id;
                    crate::deck::set_folder(c, id, Some(folder)).unwrap();
                },
                |c, id| {
                    crate::deck::set_folder(c, id, None).unwrap();
                },
            ),
            ("deck_import_commit (merge)", nothing, |c, id| {
                crate::import::commit_import(
                    c,
                    id,
                    "live",
                    "merge",
                    &[imported("bolt-m10", 4, "Ramp")],
                )
                .unwrap();
            }),
            (
                // The mode that clears the list first. Its `remove` row records `cleared: 42` —
                // a count, which cannot rebuild a decklist.
                "deck_import_commit (replace)",
                nothing,
                |c, id| {
                    crate::import::commit_import(
                        c,
                        id,
                        "live",
                        "replace",
                        &[imported("serra-lea", 4, "Ramp")],
                    )
                    .unwrap();
                },
            ),
            (
                "deck_import_commit (inventing categories)",
                nothing,
                |c, id| {
                    crate::import::commit_import(
                        c,
                        id,
                        "live",
                        "merge",
                        &[
                            imported("bolt-m10", 2, "Burn"),
                            imported("serra-lea", 1, "Angels"),
                        ],
                    )
                    .unwrap();
                },
            ),
            (
                // Archidekt's `^Keeper,#4aab08^`. `snapshot` reads **every** `deck_labels` row, so
                // this case is what proves a step sweeps the labels the import invented — a
                // reversal that left them behind would restore the deck and fail here on two
                // extra `label` lines.
                "deck_import_commit (inventing labels)",
                nothing,
                |c, id| {
                    crate::import::commit_import(
                        c,
                        id,
                        "live",
                        "merge",
                        &[
                            labelled("bolt-m10", "Ramp", "Keeper", "#4aab08"),
                            labelled("serra-lea", "Ramp", "Fence", "#fffc19"),
                        ],
                    )
                    .unwrap();
                },
            ),
        ]
    }

    /// The category and label writes.
    fn meta_write_cases() -> Vec<Case> {
        vec![
            ("deck_category_create", nothing, |c, id| {
                crate::deck_meta::create_category(c, id, "live", "Removal").unwrap();
            }),
            (
                // The Theory tab's press: the pile is made in the plan alone (user schema v53), so
                // a redo that restored it without its list would put it on the Actual tab.
                "deck_category_create (in the plan)",
                nothing,
                |c, id| {
                    crate::deck_meta::create_category(c, id, "theory", "Removal").unwrap();
                },
            ),
            ("deck_category_rename", nothing, |c, id| {
                crate::deck_meta::rename_category(c, ramp(c, id), "Acceleration").unwrap();
            }),
            ("deck_category_set_active (off)", nothing, |c, id| {
                crate::deck_meta::set_category_active(c, ramp(c, id), false).unwrap();
            }),
            ("deck_category_reorder", nothing, |c, id| {
                // One list's piles: each list orders its own since user schema v53, and a reorder
                // naming both is refused. [`fresh`] has piles in both.
                let ids: Vec<i64> = crate::deck_undo::read_categories(c, id)
                    .unwrap()
                    .into_iter()
                    .filter(|cat| cat.variant == "live")
                    .rev()
                    .map(|cat| cat.id)
                    .collect();
                crate::deck_meta::reorder_categories(c, id, &ids).unwrap();
            }),
            (
                // The CASCADE case: the pile goes and takes its cards. Its history row says
                // `cards: 7` and calls that "the only part of a deleted category a reader cannot
                // get back". **One list's cards since user schema v53** — the pile holds nothing
                // else — so the setup gives it a second printing rather than a theory row.
                "deck_category_delete (cascading its cards)",
                |c, id| {
                    crate::deck::add_card(
                        c,
                        id,
                        "serra-lea",
                        Some(ramp(c, id)),
                        None,
                        "live",
                        None,
                        2,
                    )
                    .unwrap();
                },
                |c, id| {
                    crate::deck_meta::delete_category(c, ramp(c, id), None).unwrap();
                },
            ),
            (
                // The same over the plan's `Ramp`, which shares its name with a live pile: the
                // undo has to bring it back **into the plan**, which is `CategoryRow::variant`'s
                // whole job, and the theory card with it.
                "deck_category_delete (a plan's pile, cascading its cards)",
                nothing,
                |c, id| {
                    crate::deck_meta::delete_category(c, plan_ramp(c, id), None).unwrap();
                },
            ),
            (
                // The move arm, which folds into whatever the target already held — so the
                // step has to carry the target's rows too, or undoing gains the deck cards.
                "deck_category_delete (moving its cards, folding)",
                |c, id| {
                    crate::deck::add_card(
                        c,
                        id,
                        "bolt-lea",
                        Some(draw(c, id)),
                        None,
                        "live",
                        None,
                        5,
                    )
                    .unwrap();
                },
                |c, id| {
                    crate::deck_meta::delete_category(c, ramp(c, id), Some(draw(c, id))).unwrap();
                },
            ),
            (
                // The move arm over two finishes of one printing, with the target already holding
                // the foil: the regular copy lands as a row of its own and the foil folds into
                // the foil. Undo has to put both back in the deleted pile at the finish each had,
                // and take the target's foil back to the one it held.
                "deck_category_delete (moving a foil and a regular copy)",
                |c, id| {
                    for (pile, finish, quantity) in [
                        (ramp(c, id), None, 3),
                        (ramp(c, id), Some("foil"), 2),
                        (draw(c, id), Some("foil"), 1),
                    ] {
                        crate::deck::add_card(
                            c,
                            id,
                            "bolt-m10",
                            Some(pile),
                            None,
                            "live",
                            finish,
                            quantity,
                        )
                        .unwrap();
                    }
                },
                |c, id| {
                    crate::deck_meta::delete_category(c, ramp(c, id), Some(draw(c, id))).unwrap();
                },
            ),
            (
                // The `default_category_id` clean-up: deleting the pile a deck files by puts
                // the deck back on Auto, and undo has to put the pile *and* the setting back.
                "deck_category_delete (the deck's default pile)",
                |c, id| {
                    crate::deck::update_deck(
                        c,
                        id,
                        &crate::deck::DeckPatch {
                            default_category_id: Some(ramp(c, id)),
                            ..Default::default()
                        },
                    )
                    .unwrap();
                },
                |c, id| {
                    crate::deck_meta::delete_category(c, ramp(c, id), None).unwrap();
                },
            ),
            ("deck_label_create", nothing, |c, id| {
                crate::deck_meta::create_label(c, Some(id), "Keep", "jade").unwrap();
            }),
            (
                "deck_label_update (renaming and recolouring)",
                nothing,
                |c, id| {
                    let label = label_id(c, id);
                    crate::deck_meta::update_label(c, Some(id), label, "Cut", "jade").unwrap();
                },
            ),
            (
                // `SET NULL` un-labels N cards on the way out, and the history counts them.
                "deck_label_delete (un-labelling its cards)",
                nothing,
                |c, id| {
                    crate::deck_meta::delete_label(c, Some(id), label_id(c, id)).unwrap();
                },
            ),
            ("deck_card_set_label", nothing, |c, id| {
                let label = label_id(c, id);
                crate::deck_meta::set_card_label(
                    c,
                    id,
                    "bolt-lea",
                    ramp(c, id),
                    "live",
                    None,
                    Some(label),
                )
                .unwrap();
            }),
            ("deck_card_set_label (clearing one)", nothing, |c, id| {
                crate::deck_meta::set_card_label(
                    c,
                    id,
                    "serra-lea",
                    draw(c, id),
                    "live",
                    None,
                    None,
                )
                .unwrap();
            }),
        ]
    }

    /// [`seeded`] plus a token maker: `Smothering Tithe`, whose `raw` names a Treasure in
    /// `all_parts` the way Scryfall's does (a `combo_piece` naming its own printing, a `token`
    /// naming the Treasure), and **two** printings of that Treasure — the second sold in foil — so
    /// a swap, a fold and an added printing all have somewhere to go.
    ///
    /// Plain-text `raw`, which [`crate::card_row::raw_json`] reads as readily as gzip; the
    /// resolver's own fixtures in `deck_tokens` exercise the gzip path.
    fn seeded_with_tokens() -> Connection {
        let conn = seeded();
        let tithe_raw = json!({
            "id": "tithe",
            "name": "Smothering Tithe",
            "all_parts": [
                { "object": "related_card", "id": "tithe", "component": "combo_piece",
                  "name": "Smothering Tithe" },
                { "object": "related_card", "id": "treasure-a", "component": "token",
                  "name": "Treasure" },
            ],
        })
        .to_string();
        conn.execute(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,mana_cost,cmc,type_line,prices,finishes,raw)
               VALUES ('tithe','o-tithe','Smothering Tithe','cmm','693','en','normal','rare',
                       '{3}{W}',4.0,'Enchantment','{"usd":"20.00"}','["nonfoil"]',?1)"#,
            params![tithe_raw],
        )
        .unwrap();
        conn.execute_batch(
            r#"INSERT INTO cards (id,oracle_id,name,set_code,collector_number,lang,layout,
                    rarity,type_line,oracle_text,colors,released_at,prices,finishes,raw)
               VALUES
                 ('treasure-a','o-treasure','Treasure','tcmm','48','en','token','common',
                  'Token Artifact — Treasure','{T}, Sacrifice this token: Add one mana.','',
                  '2023-08-04','{"usd":"0.25"}','["nonfoil"]','{}'),
                 ('treasure-b','o-treasure','Treasure','tvow','17','en','token','common',
                  'Token Artifact — Treasure','{T}, Sacrifice this token: Add one mana.','',
                  '2021-11-19','{"usd":"1.50","usd_foil":"4.00"}','["nonfoil","foil"]','{}');"#,
        )
        .unwrap();
        conn
    }

    /// [`fresh`]'s deck over [`seeded_with_tokens`], with the Tithe in its live Ramp pile — so
    /// the live list makes a Treasure, and every card and category write in this fixture can
    /// stop it making one.
    fn fresh_with_tokens() -> (Connection, i64) {
        let conn = seeded_with_tokens();
        let id = deck(&conn, "Tithe");
        let ramp = category(&conn, id, "Ramp");
        let draw = category(&conn, id, "Draw");
        crate::deck::add_card(&conn, id, "bolt-lea", Some(ramp), None, "live", None, 2).unwrap();
        crate::deck::add_card(&conn, id, "serra-lea", Some(draw), None, "live", None, 1).unwrap();
        crate::deck::add_card(&conn, id, "tithe", Some(ramp), None, "live", None, 1).unwrap();
        (conn, id)
    }

    /// Two live Treasure entries — the reader kept both printings, one of them foil.
    ///
    /// **The Tithe's own Treasure is counted first**: an untouched token reads zero since user
    /// schema v55, and an add beside a zero entry clears it, so the add alone would leave one
    /// entry rather than two.
    fn two_treasures(conn: &Connection, deck_id: i64) {
        crate::deck_tokens::set_quantity(conn, deck_id, "live", "o-treasure", None, 1).unwrap();
        crate::deck_tokens::add_printing(conn, deck_id, "live", "treasure-b", Some("foil"))
            .unwrap();
    }

    fn treasure_entry(card_id: &str, finish: &str) -> crate::deck_tokens::TokenEntryKey {
        crate::deck_tokens::TokenEntryKey {
            card_id: card_id.to_owned(),
            finish: finish.to_owned(),
        }
    }

    /// The four token writes, and the card and category writes whose reconcile takes a token's
    /// entries — each driven once over [`fresh_with_tokens`].
    fn token_write_cases() -> Vec<Case> {
        vec![
            (
                "deck_token_set_quantity (materialising)",
                nothing,
                |c, id| {
                    crate::deck_tokens::set_quantity(c, id, "live", "o-treasure", None, 3).unwrap();
                },
            ),
            (
                // Rule 3's first half: one of two entries stepped to nothing is deleted, and the
                // undo has to bring back exactly that one.
                "deck_token_set_quantity (one of two to zero)",
                two_treasures,
                |c, id| {
                    crate::deck_tokens::set_quantity(
                        c,
                        id,
                        "live",
                        "o-treasure",
                        Some(&treasure_entry("treasure-b", "foil")),
                        0,
                    )
                    .unwrap();
                },
            ),
            ("deck_token_swap (the implicit entry)", nothing, |c, id| {
                crate::deck_tokens::swap(
                    c,
                    id,
                    "live",
                    "o-treasure",
                    None,
                    &treasure_entry("treasure-b", "nonfoil"),
                )
                .unwrap();
            }),
            (
                // Rule 4's fold: two entries became one, and only the step's recorded rows say
                // what the two were.
                "deck_token_swap (folding onto an entry)",
                two_treasures,
                |c, id| {
                    crate::deck_tokens::swap(
                        c,
                        id,
                        "live",
                        "o-treasure",
                        Some(&treasure_entry("treasure-a", "nonfoil")),
                        &treasure_entry("treasure-b", "foil"),
                    )
                    .unwrap();
                },
            ),
            ("deck_token_add_printing", nothing, |c, id| {
                crate::deck_tokens::add_printing(c, id, "live", "treasure-b", Some("foil"))
                    .unwrap();
            }),
            ("deck_token_remove (one of two)", two_treasures, |c, id| {
                crate::deck_tokens::remove_entry(
                    c,
                    id,
                    "live",
                    "o-treasure",
                    &treasure_entry("treasure-b", "foil"),
                )
                .unwrap();
            }),
            (
                // The last entry of a derived token goes, and the list draws its implicit one
                // again — the step has to bring back exactly the row it took.
                "deck_token_remove (the last)",
                |c, id| {
                    crate::deck_tokens::set_quantity(c, id, "live", "o-treasure", None, 2).unwrap();
                },
                |c, id| {
                    crate::deck_tokens::remove_entry(
                        c,
                        id,
                        "live",
                        "o-treasure",
                        &treasure_entry("treasure-a", "nonfoil"),
                    )
                    .unwrap();
                },
            ),
            (
                // **Review Focus 2**: cut the card that makes the Treasure while the reader keeps
                // two printings of it. The cut's own step carries the two entries its reconcile
                // removed (`record_cells`' hook), so one Ctrl+Z brings the card **and** both
                // entries back.
                "deck_set_card_quantity (zero, cutting the maker of two Treasure entries)",
                two_treasures,
                |c, id| {
                    crate::deck::set_card_quantity(c, id, "tithe", ramp(c, id), "live", None, 0)
                        .unwrap();
                },
            ),
            (
                // The same through the whole-pile clear, which is `record_cells` over a pile cell.
                "deck_category_clear (the maker's pile)",
                two_treasures,
                |c, id| {
                    crate::deck::clear_category(c, id, ramp(c, id), "live").unwrap();
                },
            ),
            (
                // `record_variant`'s hook: an import replacing the list drops the maker.
                "deck_import_commit (replace, dropping the maker)",
                two_treasures,
                |c, id| {
                    crate::import::commit_import(
                        c,
                        id,
                        "live",
                        "replace",
                        &[imported("serra-lea", 1, "Draw")],
                    )
                    .unwrap();
                },
            ),
            (
                // The first hand-built hook: a pile switched off counts toward nothing.
                "deck_category_set_active (off, the maker's pile)",
                two_treasures,
                |c, id| {
                    crate::deck_meta::set_category_active(c, ramp(c, id), false).unwrap();
                },
            ),
            (
                // The second: a pile deleted takes its cards with it — its own list's, which since
                // user schema v53 is the only list a pile holds.
                "deck_category_delete (the maker's pile)",
                two_treasures,
                |c, id| {
                    crate::deck_meta::delete_category(c, ramp(c, id), None).unwrap();
                },
            ),
        ]
    }

    /// **Every token write undoes and redoes exactly, and so does every card write whose
    /// reconcile takes a token's entries** — the card sweep's own claim, over a deck that makes a
    /// token, with [`snapshot`] reading both token tables.
    #[test]
    fn undoing_any_token_write_restores_the_deck_exactly() {
        drive_cases_on(fresh_with_tokens, token_write_cases());
    }

    /// **The reconcile's changes ride the cut's own step, and nowhere else.** The case in the
    /// sweep above proves the round trip; this pins its shape — one step, whose undo side ends in
    /// an [`Op::Tokens`] restoring exactly the entry at zero and putting the Treasure's state back
    /// to no row, and whose redo side deletes that entry and makes the Treasure `manual` again
    /// (issue #671: the entry with copies is kept) — so a hook that filed its own step, or left
    /// either off the cut's, is caught by name rather than by a snapshot diff.
    #[test]
    fn a_cut_that_reconciles_tokens_carries_them_on_its_own_step() {
        let (conn, id) = fresh_with_tokens();
        two_treasures(&conn, id);
        conn.execute(
            "UPDATE deck_token_printings SET quantity = 0 WHERE card_id = 'treasure-b'",
            [],
        )
        .unwrap();
        let before: i64 = conn
            .query_row("SELECT count(*) FROM deck_undo", [], |r| r.get(0))
            .unwrap();
        crate::deck::set_card_quantity(&conn, id, "tithe", ramp(&conn, id), "live", None, 0)
            .unwrap();
        let after: i64 = conn
            .query_row("SELECT count(*) FROM deck_undo", [], |r| r.get(0))
            .unwrap();
        assert_eq!(after, before + 1, "one press, one step");

        let (step, _) = read_step(&conn, next_undo(&conn, id).unwrap().unwrap())
            .unwrap()
            .unwrap();
        let Some(Op::Tokens {
            restore, states, ..
        }) = step.undo.last()
        else {
            panic!(
                "the undo side must end in the tokens it restores: {:?}",
                step.undo
            );
        };
        let restored: Vec<(&str, &str, i64)> = restore
            .iter()
            .map(|r| (r.card_id.as_str(), r.finish.as_str(), r.quantity))
            .collect();
        assert_eq!(restored, vec![("treasure-b", "foil", 0)]);
        assert_eq!(
            states
                .iter()
                .map(|s| (s.oracle_id.as_str(), s.state.as_deref()))
                .collect::<Vec<_>>(),
            vec![("o-treasure", None)],
            "and puts the Treasure back to the deck's own"
        );
        let Some(Op::Tokens { delete, states, .. }) = step.redo.last() else {
            panic!("the redo side must end in the tokens: {:?}", step.redo);
        };
        assert_eq!(delete.len(), 1, "the redo side deletes the zero again");
        assert_eq!(
            states
                .iter()
                .map(|s| (s.oracle_id.as_str(), s.state.as_deref()))
                .collect::<Vec<_>>(),
            vec![("o-treasure", Some("manual"))],
            "and keeps the Treasure with copies as the reader's"
        );
    }

    /// A step recorded before v52 has no `tokens` op and deserialises; one naming the three
    /// lists by their wire keys does too — the op's JSON shape is `op: "tokens"` with camelCase
    /// keys, and an empty list may be omitted.
    #[test]
    fn a_tokens_op_round_trips_through_its_json_column() {
        let op = Op::Tokens {
            restore: vec![TokenEntryRow {
                variant: "live".to_owned(),
                oracle_id: "o-treasure".to_owned(),
                card_id: "treasure-b".to_owned(),
                finish: "foil".to_owned(),
                quantity: 2,
            }],
            delete: vec![],
            states: vec![TokenStateRow {
                oracle_id: "o-treasure".to_owned(),
                card_id: None,
                quantity: Some(3),
                state: None,
            }],
        };
        let json = serde_json::to_value(&op).unwrap();
        assert_eq!(json["op"], json!("tokens"));
        assert_eq!(json["restore"][0]["oracleId"], json!("o-treasure"));
        assert_eq!(serde_json::from_value::<Op>(json).unwrap(), op);
        assert_eq!(
            serde_json::from_value::<Op>(json!({ "op": "tokens" })).unwrap(),
            Op::Tokens {
                restore: vec![],
                delete: vec![],
                states: vec![],
            }
        );
    }

    /// The label [`fresh`] seeds. **No deck in the lookup**, since v21 there is none on the row
    /// — and no ambiguity either: these fixtures seed one deck and one label.
    fn label_id(conn: &Connection, _deck_id: i64) -> i64 {
        conn.query_row("SELECT id FROM deck_labels", [], |r| r.get(0))
            .unwrap()
    }

    /// One line of an imported decklist.
    fn imported(card_id: &str, quantity: i64, category: &str) -> crate::import::ImportItem {
        crate::import::ImportItem {
            card_id: card_id.to_owned(),
            quantity,
            category_name: category.to_owned(),
            // An ordinary counted pile, which is what an import has always made. The flag says
            // the *file* called this pile a maybeboard (Archidekt's `{noDeck}`); a journal test
            // about restoring rows has no opinion about that, nor about the finish.
            inactive: false,
            finish: None,
            // No label. The label half of an import's step has its own tests below, which name
            // their own items for the reason this helper names none.
            label_name: None,
            label_color: None,
        }
    }

    /// One imported line wearing Archidekt's `^Name,#rrggbb^`.
    fn labelled(
        card_id: &str,
        category: &str,
        label: &str,
        color: &str,
    ) -> crate::import::ImportItem {
        crate::import::ImportItem {
            label_name: Some(label.to_owned()),
            label_color: Some(color.to_owned()),
            ..imported(card_id, 1, category)
        }
    }

    /// **The rule this journal exists for.** Every deck write records a step, and undoing that
    /// step puts the deck back exactly — row for row over `deck_cards`, `deck_categories`,
    /// `deck_labels` and every `decks` column a step may write.
    ///
    /// Written as a list of cases rather than as ten tests for
    /// `every_deck_write_leaves_exactly_one_audit_row`'s reason, one module over: the claim is
    /// about the **set** of commands, and a new write that records no step fails here the
    /// moment its line is added. **Count the list, never a remembered number.**
    ///
    /// **The `folding onto a row` cases are the point of the list.** Add, move and swap all
    /// sum into a row the category already holds, and the history records only that they did —
    /// a boolean, or a delta. Those three are where a reversal built out of the audit payload
    /// is not merely lossy but *wrong*, deleting a row the reader put there separately.
    #[test]
    fn undoing_any_card_write_restores_the_deck_exactly() {
        drive_cases(card_write_cases());
    }

    /// The same claim for the deck-row, import and theory writes. A separate test rather than a
    /// longer list so a failure names which family broke.
    #[test]
    fn undoing_any_deck_row_write_restores_the_deck_exactly() {
        drive_cases(deck_write_cases());
    }

    /// And for the category and label writes.
    #[test]
    fn undoing_any_category_or_label_write_restores_the_deck_exactly() {
        drive_cases(meta_write_cases());
    }

    /// Drive each case once over a fresh deck: set up, snapshot, write, undo, compare, redo,
    /// compare.
    fn drive_cases(cases: Vec<Case>) {
        drive_cases_on(fresh, cases);
    }

    /// [`drive_cases`] over a fixture of the caller's — [`fresh_with_tokens`] for the token
    /// writes, which need a deck that makes a token.
    fn drive_cases_on(fixture: fn() -> (Connection, i64), cases: Vec<Case>) {
        for (name, setup, drive) in cases {
            let (conn, id) = fixture();
            setup(&conn, id);
            let before = snapshot(&conn, id);

            drive(&conn, id);
            assert_ne!(
                snapshot(&conn, id),
                before,
                "`{name}` must actually change the deck, or the case proves nothing"
            );
            let audit_id = next_undo(&conn, id)
                .unwrap()
                .unwrap_or_else(|| panic!("`{name}` recorded no undo step"));
            let after = snapshot(&conn, id);

            undo(&conn, id).unwrap();
            assert_eq!(snapshot(&conn, id), before, "`{name}` must undo exactly");

            redo(&conn, id, audit_id).unwrap();
            assert_eq!(snapshot(&conn, id), after, "`{name}` must redo exactly");
        }
    }

    /// **The half `drive_cases` cannot show for the deck kind: that it is on [`DECK_FIELDS`] at
    /// all.**
    ///
    /// [`snapshot`] iterates that constant, so a column dropped off it disappears from *both*
    /// sides of the comparison and every case in the sweep goes on passing — an assertion that
    /// reads the constant it is asserting about, which is exactly the shape of green that says
    /// nothing. The `game_key` and `bracket` cases above carry comments claiming the sweep
    /// covers them; measured on 2026-09-08 by taking `virtual_only` off the list, it does not,
    /// and this test is what does. It reads the two columns with SQL of its own.
    ///
    /// **Both halves of the pair, because the write moves both.** `deck::deck_kind` clears
    /// `theory_enabled` as it sets `virtual_only`, so a `DECK_FIELDS` carrying one and not the
    /// other would let Ctrl+Z restore the plan and leave the deck virtual — `1/1`, the pair that
    /// names no kind at all, arriving from the one direction no command can produce.
    #[test]
    fn undoing_a_kind_change_puts_both_halves_of_the_pair_back() {
        let (conn, id) = fresh();
        let kind = |c: &Connection| -> (i64, i64) {
            c.query_row(
                "SELECT theory_enabled, virtual_only FROM decks WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap()
        };
        crate::deck::update_deck(
            &conn,
            id,
            &crate::deck::DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(kind(&conn), (1, 0), "a deck with a plan");

        crate::deck::update_deck(
            &conn,
            id,
            &crate::deck::DeckPatch {
                virtual_only: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(kind(&conn), (0, 1), "one press, two columns");
        let audit_id = next_undo(&conn, id).unwrap().unwrap();

        undo(&conn, id).unwrap();
        assert_eq!(kind(&conn), (1, 0), "and one Ctrl+Z, both back");

        redo(&conn, id, audit_id).unwrap();
        assert_eq!(kind(&conn), (0, 1), "and forward again");
    }

    /// Whether the deck has its collection group — the row a kind change makes or deletes.
    fn has_group(conn: &Connection, deck_id: i64) -> bool {
        crate::deck::deck_group(conn, deck_id).unwrap().is_some()
    }

    fn set_virtual(conn: &Connection, deck_id: i64, virtual_only: bool) -> Result<(), String> {
        crate::deck::update_deck(
            conn,
            deck_id,
            &crate::deck::DeckPatch {
                virtual_only: Some(virtual_only),
                ..Default::default()
            },
        )
        .map(|_| ())
    }

    /// **Issue #1113, direction A.** A switch to Regular makes the group; its Ctrl+Z has to take
    /// the group away with the kind, or the next switch to Regular inserts a second group for the
    /// deck and fails `idx_collection_folder_deck` — on that press and every one after it.
    #[test]
    fn undoing_a_switch_to_regular_takes_the_group_with_it() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        set_virtual(&conn, id, true).unwrap();
        assert!(!has_group(&conn, id));

        set_virtual(&conn, id, false).unwrap();
        assert!(has_group(&conn, id), "the press makes the group");
        let audit_id = next_undo(&conn, id).unwrap().unwrap();

        undo(&conn, id).unwrap();
        assert!(!has_group(&conn, id), "and its undo takes it back");

        redo(&conn, id, audit_id).unwrap();
        assert!(has_group(&conn, id), "and the redo makes it again");

        undo(&conn, id).unwrap();
        set_virtual(&conn, id, false).expect("switching to Regular again is not wedged");
        assert!(has_group(&conn, id));
    }

    /// **Issue #1113, direction B, and issue #1768.** A switch to Virtual files the copies away and
    /// deletes the group; its Ctrl+Z puts back a Regular deck, which needs a group to hold anything
    /// at all — and since #1768 the copies the switch parked come back into it, so undoing an
    /// accidental switch is the whole of the undo. The redo parks them again.
    #[test]
    fn undoing_a_switch_to_virtual_gives_the_deck_its_group_and_its_copies_again() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let group = crate::deck::deck_group(&conn, id).unwrap().unwrap();
        let entry = crate::collection::add_entry(
            &conn,
            &crate::collection::EntryInput {
                card_id: "bolt-lea".to_owned(),
                finish: "nonfoil".to_owned(),
                quantity: 3,
                ..Default::default()
            },
        )
        .unwrap()
        .id;
        crate::collection_folders::refile_entry(&conn, entry, Some(group)).unwrap();
        let in_group = |conn: &Connection| -> i64 {
            conn.query_row(
                "SELECT coalesce(sum(e.quantity), 0) FROM collection_entries e
                   JOIN collection_folders f ON f.id = e.folder_id
                  WHERE f.deck_id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert_eq!(in_group(&conn), 3);

        set_virtual(&conn, id, true).unwrap();
        assert!(!has_group(&conn, id));
        assert_eq!(in_group(&conn), 0, "Virtual holds no cardboard");
        let audit_id = next_undo(&conn, id).unwrap().unwrap();

        undo(&conn, id).unwrap();
        assert!(has_group(&conn, id), "a Regular deck can hold copies again");
        assert_eq!(in_group(&conn), 3, "and it holds the ones it had");

        redo(&conn, id, audit_id).unwrap();
        assert!(!has_group(&conn, id), "and the redo drops it again");
        assert_eq!(in_group(&conn), 0);

        undo(&conn, id).unwrap();
        assert_eq!(
            in_group(&conn),
            3,
            "as often as the reader goes back and forth"
        );
    }

    /// A step back to Virtual over a group the reader has **filed copies into since** is no
    /// longer refused (issue #1768): it parks them like the press does, so nothing is scattered to
    /// the root and the switch back out of Virtual brings them home.
    #[test]
    fn an_undo_back_to_virtual_parks_a_group_holding_copies() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        set_virtual(&conn, id, true).unwrap();
        set_virtual(&conn, id, false).unwrap();
        let entry = crate::collection::add_entry(
            &conn,
            &crate::collection::EntryInput {
                card_id: "bolt-lea".to_owned(),
                finish: "nonfoil".to_owned(),
                quantity: 2,
                ..Default::default()
            },
        )
        .unwrap()
        .id;
        let group = crate::deck::deck_group(&conn, id).unwrap().unwrap();
        crate::collection_folders::refile_entry(&conn, entry, Some(group)).unwrap();

        undo(&conn, id).unwrap();
        let (virtual_only, at_root): (i64, i64) = conn
            .query_row(
                "SELECT (SELECT virtual_only FROM decks WHERE id = ?1),
                        (SELECT count(*) FROM collection_entries WHERE folder_id IS NULL)",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(virtual_only, 1, "the undo went through");
        assert_eq!(at_root, 0, "nothing scattered to the root");

        set_virtual(&conn, id, false).unwrap();
        let group = crate::deck::deck_group(&conn, id).unwrap().unwrap();
        let held: i64 = conn
            .query_row(
                "SELECT coalesce(sum(quantity), 0) FROM collection_entries WHERE folder_id = ?1",
                params![group],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(held, 2, "and switching back brings both copies home");
    }

    /// The half `drive_cases` cannot show: undoing an import sweeps the labels it **invented**
    /// and leaves the reader's own alone.
    ///
    /// The sweep above starts from `fresh`, whose one label predates the write, so it proves the
    /// invented ones go and says nothing about the difference. Here there is a label of the
    /// reader's *and* two of the file's, and only the two go — which is `push_made_labels`' whole
    /// job and matters because `deck_labels` is app-wide since schema v21.
    #[test]
    fn undoing_an_import_sweeps_only_the_labels_it_made() {
        let (conn, id) = fresh();
        let names = |c: &Connection| {
            let mut stmt = c
                .prepare("SELECT name FROM deck_labels ORDER BY name")
                .unwrap();
            let rows = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .unwrap()
                .map(Result::unwrap)
                .collect::<Vec<_>>();
            rows
        };
        let mine = names(&conn);
        assert_eq!(mine.len(), 1, "`fresh` makes exactly one label");

        crate::import::commit_import(
            &conn,
            id,
            "live",
            "merge",
            &[
                labelled("bolt-m10", "Ramp", "Keeper", "#4aab08"),
                labelled("serra-lea", "Ramp", "Fence", "#fffc19"),
            ],
        )
        .unwrap();
        let audit_id = next_undo(&conn, id).unwrap().unwrap();
        assert_eq!(names(&conn).len(), 3);

        undo(&conn, id).unwrap();
        assert_eq!(
            names(&conn),
            mine,
            "the reader's label is not the import's to sweep"
        );

        redo(&conn, id, audit_id).unwrap();
        assert_eq!(names(&conn).len(), 3, "and redo puts the two back");
        let worn: Option<String> = conn
            .query_row(
                "SELECT t.name FROM deck_cards dc
                   JOIN deck_labels t ON t.id = dc.label_id
                  WHERE dc.deck_id = ?1 AND dc.card_id = 'bolt-m10'",
                params![id],
                |r| r.get(0),
            )
            .optional()
            .unwrap();
        assert_eq!(
            worn.as_deref(),
            Some("Keeper"),
            "the card wears it again — `Op::Labels` restores before `Op::Variant` inserts, and              `insert_cards` remaps the id"
        );
    }

    /// **A `deck_undo` row written before schema v33 still reads, and still undoes exactly.**
    ///
    /// That rung renamed `deck_tags` to `deck_labels` and `deck_cards.tag_id` to `label_id`, and
    /// it deliberately keeps every step it finds rather than clearing the stack the way v21 did.
    /// The JSON keys moved with the Rust fields, so three `#[serde(alias)]`es are the whole of
    /// what makes that decision true — see [`CardRow::label_id`] for which of them bites hardest.
    ///
    /// **Both halves are driven, because they fail differently.** `{"op":"tags"}` raises, which a
    /// reader would at least see; `"tagId"` is discarded, which would put the cards back
    /// unlabelled and report success. The second is the one a test has to hold.
    ///
    /// **Written by rewinding the stored text rather than by building a `Step`**, because the
    /// thing under test is a spelling nothing in this build can produce any more: a `Step`
    /// serialised here would carry the new names and the test would pass with no aliases at all.
    #[test]
    fn a_step_written_before_v33_still_reads_and_still_undoes() {
        let (conn, id) = fresh();
        let before = snapshot(&conn, id);

        // Two presses, because no one step carries both shapes. The quantity change records an
        // `Op::Cards` over a row that wears a label — that is the `tagId` half — and the delete
        // records an `Op::Labels` with a carrier apiece, which is the `{"op":"tags"}` half.
        crate::deck::set_card_quantity(&conn, id, "serra-lea", draw(&conn, id), "live", None, 4)
            .unwrap();
        let quantity_step = next_undo(&conn, id).unwrap().unwrap();
        crate::deck_meta::delete_label(&conn, Some(id), label_id(&conn, id)).unwrap();
        let label_step = next_undo(&conn, id).unwrap().unwrap();

        let mut wound_back = String::new();
        for audit_id in [quantity_step, label_step] {
            let stored: String = conn
                .query_row(
                    "SELECT step FROM deck_undo WHERE audit_id = ?1",
                    params![audit_id],
                    |r| r.get(0),
                )
                .unwrap();
            let old = stored
                .replace(r#""op":"labels""#, r#""op":"tags""#)
                .replace(r#""labelId""#, r#""tagId""#);
            assert_ne!(old, stored, "step {audit_id} carried no new spelling");
            assert!(!old.contains(r#""labelId""#), "{old}");
            conn.execute(
                "UPDATE deck_undo SET step = ?2 WHERE audit_id = ?1",
                params![audit_id, &old],
            )
            .unwrap();
            wound_back.push_str(&old);
        }
        // The fixture has to carry both old spellings, or this passes against the very step it
        // was written to avoid producing.
        assert!(wound_back.contains(r#""op":"tags""#), "{wound_back}");
        assert!(wound_back.contains(r#""tagId":"#), "{wound_back}");

        undo(&conn, id).unwrap();
        undo(&conn, id).unwrap();
        assert_eq!(
            snapshot(&conn, id),
            before,
            "an old step puts the deck back exactly, the label on the card included"
        );
    }

    /// The primitive the whole module rests on: a scope is exact in both directions — every
    /// cell it names is emptied, and no cell it does not name is touched.
    #[test]
    fn a_cards_op_restores_exactly_the_cells_it_names_and_nothing_else() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let ramp = category(&conn, id, "Ramp");
        let draw = category(&conn, id, "Draw");
        crate::deck::add_card(&conn, id, "bolt-lea", Some(ramp), None, "live", None, 2).unwrap();
        crate::deck::add_card(&conn, id, "serra-lea", Some(draw), None, "live", None, 1).unwrap();

        let scope = vec![Cell::card("live", ramp, "bolt-lea")];
        let before = read_cells(&conn, id, &scope).unwrap();
        crate::deck::set_card_quantity(&conn, id, "bolt-lea", ramp, "live", None, 5).unwrap();
        assert_eq!(quantity(&conn, id, ramp, "bolt-lea"), 5);

        apply(
            &conn,
            id,
            &[Op::Cards {
                scope: scope.clone(),
                rows: before,
            }],
        )
        .unwrap();

        assert_eq!(
            quantity(&conn, id, ramp, "bolt-lea"),
            2,
            "the named cell is back as it was"
        );
        assert_eq!(
            quantity(&conn, id, draw, "serra-lea"),
            1,
            "a cell the scope did not name is untouched"
        );
    }

    /// A cell with no card id is the whole pile, which is what a clear and a category delete
    /// are about — and it must not reach the same printing in another pile.
    #[test]
    fn a_pile_cell_covers_every_card_of_that_category_and_no_other() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let ramp = category(&conn, id, "Ramp");
        let draw = category(&conn, id, "Draw");
        crate::deck::add_card(&conn, id, "bolt-lea", Some(ramp), None, "live", None, 2).unwrap();
        crate::deck::add_card(&conn, id, "serra-lea", Some(ramp), None, "live", None, 3).unwrap();
        crate::deck::add_card(&conn, id, "bolt-lea", Some(draw), None, "live", None, 1).unwrap();

        let scope = vec![Cell::pile("live", ramp)];
        let before = read_cells(&conn, id, &scope).unwrap();
        assert_eq!(before.len(), 2);
        crate::deck::clear_category(&conn, id, ramp, "live").unwrap();

        apply(
            &conn,
            id,
            &[Op::Cards {
                scope,
                rows: before,
            }],
        )
        .unwrap();

        assert_eq!(quantity(&conn, id, ramp, "bolt-lea"), 2);
        assert_eq!(quantity(&conn, id, ramp, "serra-lea"), 3);
        assert_eq!(
            quantity(&conn, id, draw, "bolt-lea"),
            1,
            "the same printing in another pile is a different cell"
        );
    }

    /// A category comes back with its own id, and the cards under it still resolve — the
    /// ordinary case, where nothing has taken the id.
    #[test]
    fn a_deleted_category_comes_back_with_its_own_id() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let ramp = category(&conn, id, "Ramp");
        crate::deck::add_card(&conn, id, "bolt-lea", Some(ramp), None, "live", None, 4).unwrap();

        let row = read_category(&conn, ramp).unwrap().unwrap();
        let cards = read_cells(&conn, id, &[Cell::pile("live", ramp)]).unwrap();
        crate::deck_meta::delete_category(&conn, ramp, None).unwrap();

        apply(
            &conn,
            id,
            &[
                Op::Categories {
                    restore: vec![row],
                    patch: vec![],
                    delete: vec![],
                    default_category_id: None,
                },
                Op::Cards {
                    scope: vec![Cell::pile("live", ramp)],
                    rows: cards,
                },
            ],
        )
        .unwrap();

        assert_eq!(quantity(&conn, id, ramp, "bolt-lea"), 4);
        assert_eq!(read_category(&conn, ramp).unwrap().unwrap().name, "Ramp");
    }

    /// The case the remap exists for. `deck_categories.id` is a rowid alias, so deleting the
    /// highest-numbered pile and creating another one **reuses the number** — and a step that
    /// re-inserted under its recorded id would either collide or file the reader's cards into
    /// a pile they made a moment ago. Neither is a thing a test would notice from row counts,
    /// which is why this one follows the cards.
    #[test]
    fn a_restored_category_keeps_its_cards_even_when_its_id_was_reused() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let ramp = category(&conn, id, "Ramp");
        crate::deck::add_card(&conn, id, "bolt-lea", Some(ramp), None, "live", None, 4).unwrap();

        let row = read_category(&conn, ramp).unwrap().unwrap();
        let cards = read_cells(&conn, id, &[Cell::pile("live", ramp)]).unwrap();
        crate::deck_meta::delete_category(&conn, ramp, None).unwrap();

        // The reader makes another pile, which takes the freed rowid.
        let usurper = crate::deck_meta::create_category(&conn, id, "live", "Draw")
            .unwrap()
            .id;
        assert_eq!(
            usurper, ramp,
            "the fixture only tests anything if the id was reused"
        );

        apply(
            &conn,
            id,
            &[
                Op::Categories {
                    restore: vec![row],
                    patch: vec![],
                    delete: vec![],
                    default_category_id: None,
                },
                Op::Cards {
                    scope: vec![Cell::pile("live", ramp)],
                    rows: cards,
                },
            ],
        )
        .unwrap();

        let restored: i64 = conn
            .query_row(
                "SELECT id FROM deck_categories WHERE deck_id = ?1 AND name = 'Ramp'",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_ne!(restored, ramp, "it had to move, because Draw holds that id");
        assert_eq!(
            quantity(&conn, id, restored, "bolt-lea"),
            4,
            "the cards followed it through the remap"
        );
        assert_eq!(
            quantity(&conn, id, usurper, "bolt-lea"),
            0,
            "and none of them landed in the pile that took the id"
        );
    }

    /// Write one note straight into `deck_notes` and answer its id.
    ///
    /// **Raw SQL rather than `deck_notes::create_note`**, deliberately: what is under test here
    /// is [`Op::Notes`]' replay, and driving it through the command would make the fixture
    /// depend on that module's refusals, its audit row and its own step — three things that can
    /// fail this test for reasons that are not this test's.
    fn note(conn: &Connection, deck_id: i64, title: &str, body: &str, sort_order: i64) -> i64 {
        conn.query_row(
            "INSERT INTO deck_notes (deck_id, title, body, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, unixepoch(), unixepoch())
             RETURNING id",
            params![deck_id, title, body, sort_order],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// The note's title, body and sort order as they are now, or `None`.
    fn read_note(conn: &Connection, id: i64) -> Option<(String, String, i64)> {
        conn.query_row(
            "SELECT title, body, sort_order FROM deck_notes WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .unwrap()
    }

    /// Which cards a note names, in oracle-id order.
    fn attached(conn: &Connection, note_id: i64) -> Vec<String> {
        let mut stmt = conn
            .prepare("SELECT oracle_id FROM deck_note_cards WHERE note_id = ?1 ORDER BY oracle_id")
            .unwrap();
        let rows = stmt
            .query_map(params![note_id], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        rows
    }

    /// [`a_restored_category_keeps_its_cards_even_when_its_id_was_reused`] over `deck_notes`,
    /// and the reason [`Op::Notes`] carries two lists rather than one — user schema v43.
    ///
    /// `deck_notes.id` is a rowid alias, so deleting the highest-numbered note and writing a new
    /// one **reuses the number**. A single list deciding by "is there a row at this id" would
    /// therefore find the reader's newest note sitting where the deleted one was and rewrite it
    /// into the deleted one's title and body — a Ctrl+Z that destroys a note the reader wrote
    /// *after* the change being undone, silently, with the row count unchanged either way. That
    /// is why this test follows the *attachment* as well: a restore that landed on the usurper
    /// would also hang the deleted note's card off the reader's newer one.
    #[test]
    fn a_restored_note_keeps_its_cards_even_when_its_id_was_reused() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let mana = note(&conn, id, "Mana", "Fourteen sources.", 0);
        conn.execute(
            "INSERT INTO deck_note_cards (note_id, oracle_id, created_at, updated_at)
             VALUES (?1, 'o1', unixepoch(), unixepoch())",
            params![mana],
        )
        .unwrap();

        // What the delete's step would have recorded, read before the write it reverses —
        // this module's whole discipline.
        let recorded = NoteRow {
            id: mana,
            deck_id: id,
            title: "Mana".to_owned(),
            body: "Fourteen sources.".to_owned(),
            sort_order: 0,
        };
        let cards = vec![NoteCard {
            note_id: mana,
            oracle_id: "o1".to_owned(),
        }];

        conn.execute("DELETE FROM deck_notes WHERE id = ?1", params![mana])
            .unwrap();
        assert!(
            attached(&conn, mana).is_empty(),
            "the CASCADE took the attachment, which is why `attachments` is a set and not a diff"
        );

        // The reader writes another note, which takes the freed rowid.
        let usurper = note(&conn, id, "Sideboard", "Bolt on the draw.", 1);
        assert_eq!(
            usurper, mana,
            "the fixture only tests anything if the id was reused"
        );

        apply(
            &conn,
            id,
            &[Op::Notes {
                restore: vec![recorded],
                patch: vec![],
                delete: vec![],
                attachments: cards,
            }],
        )
        .unwrap();

        assert_eq!(
            read_note(&conn, usurper),
            Some(("Sideboard".to_owned(), "Bolt on the draw.".to_owned(), 1)),
            "the reader's newer note is untouched — the failure a single list would produce"
        );

        let restored: i64 = conn
            .query_row(
                "SELECT id FROM deck_notes WHERE deck_id = ?1 AND title = 'Mana'",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_ne!(
            restored, mana,
            "it had to move, because the newer note holds that id"
        );
        assert_eq!(
            read_note(&conn, restored),
            Some(("Mana".to_owned(), "Fourteen sources.".to_owned(), 0)),
            "and it came back whole rather than as a row with the right title"
        );
        assert_eq!(
            attached(&conn, restored),
            vec!["o1".to_owned()],
            "the card followed it through the remap"
        );
        assert!(
            attached(&conn, usurper).is_empty(),
            "and it did not land on the note that took the id"
        );
    }

    /// The other three lists, and the property that makes a replay safe.
    ///
    /// **`attachments` is the whole set for the notes in the step**, so applying the same step
    /// twice leaves one row per card and not two — which is what the arm's delete-then-insert
    /// buys and what a diff could not. `patch` puts an existing note's columns back without
    /// touching its id, `delete` takes a note away and the CASCADE takes its cards, and a patch
    /// naming a note that is not there is [`MISSING_ROW`] rather than a silent success.
    #[test]
    fn a_notes_op_patches_deletes_and_rebuilds_the_attachment_set() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let mana = note(&conn, id, "Mana", "Fourteen sources.", 0);
        let plan = note(&conn, id, "Plan", "Race them.", 1);
        conn.execute(
            "INSERT INTO deck_note_cards (note_id, oracle_id, created_at, updated_at)
             VALUES (?1, 'o2', unixepoch(), unixepoch())",
            params![mana],
        )
        .unwrap();

        let step = [Op::Notes {
            restore: vec![],
            patch: vec![NoteRow {
                id: mana,
                deck_id: id,
                title: "Mana base".to_owned(),
                body: "Fifteen sources.".to_owned(),
                sort_order: 3,
            }],
            delete: vec![plan],
            attachments: vec![
                NoteCard {
                    note_id: mana,
                    oracle_id: "o1".to_owned(),
                },
                NoteCard {
                    note_id: mana,
                    oracle_id: "o2".to_owned(),
                },
            ],
        }];

        apply(&conn, id, &step).unwrap();
        assert_eq!(
            read_note(&conn, mana),
            Some(("Mana base".to_owned(), "Fifteen sources.".to_owned(), 3)),
            "a patch puts the columns back and leaves the id alone"
        );
        assert_eq!(
            read_note(&conn, plan),
            None,
            "and the delete took the other"
        );
        assert_eq!(
            attached(&conn, mana),
            vec!["o1".to_owned(), "o2".to_owned()]
        );

        // Replayed. Every statement in the arm is idempotent, which is what "delete exactly the
        // scope and insert exactly the rows" promises — a second pass must not double the set.
        apply(&conn, id, &step).unwrap();
        assert_eq!(
            attached(&conn, mana),
            vec!["o1".to_owned(), "o2".to_owned()],
            "the set was rebuilt rather than added to"
        );

        // A patch naming a note that is not there is a step built wrong at its call site, and
        // the alternative is a `0 rows changed` reporting success — `patch_category`'s rule.
        let err = apply(
            &conn,
            id,
            &[Op::Notes {
                restore: vec![],
                patch: vec![NoteRow {
                    id: plan,
                    deck_id: id,
                    title: "Plan".to_owned(),
                    body: "Race them.".to_owned(),
                    sort_order: 1,
                }],
                delete: vec![],
                attachments: vec![],
            }],
        )
        .unwrap_err();
        assert_eq!(err, MISSING_ROW);
    }

    /// A step reaches the deck it was recorded against and no other.
    ///
    /// `deck_notes.id` is unique across the whole table, so a patch or a delete addressed by id
    /// alone would reach a *different deck's* note — and the strict-stack cursor cannot fence
    /// that, because it only promises the step is replayed against the deck it was filed under.
    /// `AND deck_id = ?` in both statements is what does, and the refusal is [`MISSING_ROW`]
    /// rather than a quiet no-op.
    #[test]
    fn a_notes_op_cannot_reach_another_decks_notebook() {
        let conn = seeded();
        let mine = deck(&conn, "Burn");
        let theirs = deck(&conn, "Storm");
        let elsewhere = note(&conn, theirs, "Theirs", "Not yours.", 0);

        let err = apply(
            &conn,
            mine,
            &[Op::Notes {
                restore: vec![],
                patch: vec![NoteRow {
                    id: elsewhere,
                    deck_id: theirs,
                    title: "Rewritten".to_owned(),
                    body: "By the wrong step.".to_owned(),
                    sort_order: 0,
                }],
                delete: vec![],
                attachments: vec![],
            }],
        )
        .unwrap_err();
        assert_eq!(err, MISSING_ROW);

        apply(
            &conn,
            mine,
            &[Op::Notes {
                restore: vec![],
                patch: vec![],
                delete: vec![elsewhere],
                attachments: vec![],
            }],
        )
        .unwrap();
        assert_eq!(
            read_note(&conn, elsewhere),
            Some(("Theirs".to_owned(), "Not yours.".to_owned(), 0)),
            "the delete named another deck's note and left it standing"
        );
    }

    /// Undoing a note's **first** attach takes its attachment set back to empty.
    ///
    /// ⚠️ **The case a scope drawn from `attachments` cannot reach, and the reason the arm
    /// unions all four lists.** `deck_notes::attach_card` records a step whose undo names the
    /// note in `patch` and carries an **empty** `attachments` — because that is what the note
    /// held before the press. A scope read off `attachments` would be empty too, so the arm
    /// would clear nothing, insert nothing, and answer `Ok(())` over a row that is still there:
    /// the card goes on wearing a note glyph in a deck whose history says the attach was
    /// reversed, and no count anywhere changes. Redoing a detach is the same step from the
    /// other end.
    #[test]
    fn undoing_the_first_attach_on_a_note_leaves_it_naming_nothing() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let mana = note(&conn, id, "Mana", "Fourteen sources.", 0);
        conn.execute(
            "INSERT INTO deck_note_cards (note_id, oracle_id, created_at, updated_at)
             VALUES (?1, 'o1', unixepoch(), unixepoch())",
            params![mana],
        )
        .unwrap();
        assert_eq!(attached(&conn, mana), vec!["o1".to_owned()]);

        // The undo side of an attach: the note row as it stood, and the set it held before —
        // which is nothing at all.
        apply(
            &conn,
            id,
            &[Op::Notes {
                restore: vec![],
                patch: vec![NoteRow {
                    id: mana,
                    deck_id: id,
                    title: "Mana".to_owned(),
                    body: "Fourteen sources.".to_owned(),
                    sort_order: 0,
                }],
                delete: vec![],
                attachments: vec![],
            }],
        )
        .unwrap();

        assert!(
            attached(&conn, mana).is_empty(),
            "the attachment survived its own undo — the card would keep a note glyph it lost"
        );
        assert_eq!(
            read_note(&conn, mana),
            Some(("Mana".to_owned(), "Fourteen sources.".to_owned(), 0)),
            "and the note itself is untouched: an attach is not a note edit"
        );
    }

    /// A `Notes` step survives the round trip through the JSON column it is stored in — and
    /// **without a `#[serde(alias)]`**, which is the one thing about this variant that is a
    /// decision rather than a copy of [`Op::Labels`].
    ///
    /// The aliases on `Labels` exist because schema v33 renamed something steps already on disk
    /// had written down; `Notes` has never had another spelling, so a step carrying one would
    /// be a step no build has ever produced. The four lists are `#[serde(default)]` all the
    /// same, for the reason every list on the four variants above is: a step that names three
    /// of them is the ordinary case.
    #[test]
    fn a_notes_step_round_trips_through_its_json_column() {
        let step = Step::new(
            vec![Op::Notes {
                restore: vec![NoteRow {
                    id: 4,
                    deck_id: 1,
                    title: String::new(),
                    body: "Untitled on purpose.".to_owned(),
                    sort_order: 2,
                }],
                patch: vec![],
                delete: vec![9],
                attachments: vec![NoteCard {
                    note_id: 4,
                    oracle_id: "o1".to_owned(),
                }],
            }],
            vec![],
        );
        let json = serde_json::to_string(&step).unwrap();
        assert_eq!(
            serde_json::from_str::<Step>(&json).unwrap(),
            step,
            "the step that comes back out is the step that went in"
        );
        // camelCase on the wire, `deck_undo`'s convention throughout — and the tag is `notes`,
        // which is what an internally-tagged enum refuses to read if it drifts.
        assert!(
            json.contains(r#""op":"notes""#) && json.contains(r#""sortOrder":2"#),
            "the stored spelling is the one every reader of this column expects: {json}"
        );

        // The ordinary sparse step: three lists absent, and `#[serde(default)]` reads each as
        // empty rather than failing the press.
        let sparse: Op = serde_json::from_str(r#"{"op":"notes","delete":[3]}"#).unwrap();
        assert_eq!(
            sparse,
            Op::Notes {
                restore: vec![],
                patch: vec![],
                delete: vec![3],
                attachments: vec![],
            }
        );
    }

    /// A `Deck` op writes the SQLite value the column came out as, never its JSON text — a
    /// `theory_enabled` of `"true"` is a string SQLite stores happily and every later read
    /// sees as neither 0 nor 1.
    ///
    /// **The null half rode `notes` until user schema v43 took the column away**, and it is
    /// `description` now rather than gone: what it pins is that a `Value::Null` reaches SQLite
    /// as a NULL and not as the four characters `null`, which needs *a* nullable column on
    /// [`DECK_FIELDS`] and does not care which. `description` is the nearest one — same
    /// `TEXT`, same nullability, and the column `notes` spent its whole life being contrasted
    /// with.
    #[test]
    fn a_deck_op_restores_a_flag_as_a_number_and_a_null_as_null() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let before = read_deck_fields(&conn, id, &["theory_enabled", "description"]).unwrap();

        conn.execute(
            "UPDATE decks SET theory_enabled = 1, description = 'x' WHERE id = ?1",
            params![id],
        )
        .unwrap();

        apply(&conn, id, &[Op::Deck { fields: before }]).unwrap();

        let (theory, description): (i64, Option<String>) = conn
            .query_row(
                "SELECT theory_enabled, description FROM decks WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(theory, 0);
        assert_eq!(description, None);
    }

    /// A bracket the reader set and then took back, through the two real commands — schema v26.
    ///
    /// **`deck_write_cases` already sweeps this field and this test is not a duplicate of it.**
    /// That sweep compares a whole-deck snapshot and would go green if `bracket` were simply
    /// missing from [`DECK_FIELDS`] *and* from [`snapshot`]'s sweep, since the sweep reads the
    /// list rather than the table. This one names the column, so a bracket that fell off both
    /// ends at once still fails here — the shape of the hole `apps/desktop/src-tauri/CLAUDE.md` calls a mock
    /// encoding an impossible state.
    ///
    /// **Both directions**, because an undo that restored the value it was already at would
    /// look identical to a working one from either end alone: Auto → 4 and back to Auto, then
    /// the redo that puts 4 back.
    #[test]
    fn undoing_a_bracket_change_puts_the_deck_back_on_auto() {
        let conn = seeded();
        let id = deck(&conn, "Atraxa");
        let bracket = |c: &Connection| -> i64 {
            c.query_row(
                "SELECT bracket FROM decks WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert_eq!(bracket(&conn), 0, "a new deck is on Auto");

        crate::deck::update_deck(
            &conn,
            id,
            &crate::deck::DeckPatch {
                bracket: Some(4),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(bracket(&conn), 4);

        let audit_id = next_undo(&conn, id).unwrap().expect("a step to reverse");
        undo(&conn, id).unwrap();
        assert_eq!(bracket(&conn), 0, "Ctrl+Z puts the deck back on Auto");

        redo(&conn, id, audit_id).unwrap();
        assert_eq!(
            bracket(&conn),
            4,
            "and Ctrl+Y puts the reader's answer back"
        );
    }

    /// The fence against a refactor, not against a user: a step naming a column nobody decided
    /// was undoable is refused by name rather than executed as SQL.
    #[test]
    fn a_deck_op_refuses_a_column_that_is_not_on_the_list() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let mut fields = serde_json::Map::new();
        fields.insert("updated_at".to_owned(), json!(0));

        let refused = apply(&conn, id, &[Op::Deck { fields }]).unwrap_err();

        assert!(refused.contains("updated_at"), "{refused}");
    }

    /// The cursor is the newest step still applied, and it is per deck — two decks edited in
    /// one sitting must not undo into each other.
    #[test]
    fn the_cursor_is_the_newest_applied_step_of_that_deck() {
        let conn = seeded();
        let burn = deck(&conn, "Burn");
        let angels = deck(&conn, "Angels");
        let step = Step::new(vec![], vec![]);
        let audit = |deck_id: i64| -> i64 {
            crate::deck_audit::record(
                &conn,
                deck_id,
                "live",
                crate::deck_audit::ADD,
                None,
                &json!({}),
                0,
            )
            .unwrap();
            conn.last_insert_rowid()
        };

        let first = audit(burn);
        record_step(&conn, first, burn, &step).unwrap();
        let second = audit(burn);
        record_step(&conn, second, burn, &step).unwrap();
        let other = audit(angels);
        record_step(&conn, other, angels, &step).unwrap();

        assert_eq!(next_undo(&conn, burn).unwrap(), Some(second));
        assert_eq!(next_undo(&conn, angels).unwrap(), Some(other));

        conn.execute(
            "UPDATE deck_undo SET undone_at = unixepoch() WHERE audit_id = ?1",
            params![second],
        )
        .unwrap();
        assert_eq!(
            next_undo(&conn, burn).unwrap(),
            Some(first),
            "an undone step is stepped over, not undone twice"
        );
    }

    /// **The cap keeps the newest [`UNDO_STEPS_PER_DECK`] steps of the deck that recorded one, and
    /// touches no other deck** (issue #553).
    ///
    /// The other deck's steps are filed **first**, so they carry the lowest ids in the table: a
    /// prune that lost its `deck_id` term — in the `DELETE` or in the subquery that finds the
    /// line — would take them as "older than the newest two hundred", and this is what says so.
    #[test]
    fn the_journal_keeps_only_the_newest_steps_of_the_deck_that_recorded_one() {
        let conn = seeded();
        let burn = deck(&conn, "Burn");
        let angels = deck(&conn, "Angels");
        let step = Step::new(vec![], vec![]);
        let file = |deck_id: i64| -> i64 {
            crate::deck_audit::record(
                &conn,
                deck_id,
                "live",
                crate::deck_audit::ADD,
                None,
                &json!({}),
                0,
            )
            .unwrap();
            let audit_id = conn.last_insert_rowid();
            record_step(&conn, audit_id, deck_id, &step).unwrap();
            audit_id
        };
        let kept = |deck_id: i64| -> Vec<i64> {
            conn.prepare("SELECT audit_id FROM deck_undo WHERE deck_id = ?1 ORDER BY audit_id")
                .unwrap()
                .query_map(params![deck_id], |r| r.get(0))
                .unwrap()
                .map(Result::unwrap)
                .collect()
        };

        let others: Vec<i64> = (0..3).map(|_| file(angels)).collect();
        let over = 7;
        let filed: Vec<i64> = (0..UNDO_STEPS_PER_DECK + over)
            .map(|_| file(burn))
            .collect();

        assert_eq!(
            kept(burn),
            filed[over as usize..],
            "exactly the newest steps, by audit id"
        );
        assert_eq!(
            kept(angels),
            others,
            "and another deck's journal is its own"
        );
        let history: i64 = conn
            .query_row(
                "SELECT count(*) FROM deck_audit WHERE deck_id = ?1",
                params![burn],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            history >= UNDO_STEPS_PER_DECK + over,
            "the history is not the journal and keeps every row"
        );
    }

    /// **A capped journal undoes down to its oldest kept step and then says so** — through the
    /// command's own path, over real card writes, so the rows a pruned step would have restored
    /// are checked as well as the cursor.
    ///
    /// `fresh`'s own setup files steps too; they are older than every step here and go first.
    /// Each step moves `bolt-lea` to a value no other step does, so the quantity at the bottom
    /// names exactly which step the walk stopped above.
    #[test]
    fn undoing_past_the_oldest_kept_step_answers_nothing_to_undo() {
        let (conn, id) = fresh();
        let over = 5;
        for n in 1..=UNDO_STEPS_PER_DECK + over {
            step_bolt(&conn, id, 2 + n);
        }
        assert_eq!(bolt(&conn, id), 2 + UNDO_STEPS_PER_DECK + over);

        for _ in 0..UNDO_STEPS_PER_DECK {
            undo(&conn, id).unwrap();
        }

        assert_eq!(
            bolt(&conn, id),
            2 + over,
            "the walk stops at the newest pruned step's result, not at the deck's first state"
        );
        assert_eq!(undo(&conn, id).unwrap_err(), NOTHING_TO_UNDO);
    }

    /// **The stack stays linear**, which is the property that makes Ctrl+Z twice go back two
    /// changes rather than toggling one.
    ///
    /// An undo is a deck write and records its own history row — the drawer would otherwise
    /// have a hole in it exactly where the reader was working — but that row gets **no step**,
    /// so the cursor walks straight past it to the change below.
    #[test]
    fn an_undo_records_history_but_is_not_itself_a_step() {
        let (conn, id) = fresh();
        let first = next_undo(&conn, id).unwrap().unwrap();
        crate::deck::add_card(
            &conn,
            id,
            "serra-lea",
            Some(ramp(&conn, id)),
            None,
            "live",
            None,
            1,
        )
        .unwrap();
        let second = next_undo(&conn, id).unwrap().unwrap();
        assert_ne!(first, second);

        undo(&conn, id).unwrap();

        let entry = crate::deck_audit::by_id(&conn, conn.last_insert_rowid())
            .unwrap()
            .unwrap();
        assert_eq!(
            entry.kind,
            crate::deck_audit::DECK,
            "the undo is in the history"
        );
        let payload: Value = serde_json::from_str(&entry.payload).unwrap();
        assert_eq!(payload, json!({ "field": "undo", "of": second }));
        assert_eq!(
            read_step(&conn, entry.id).unwrap(),
            None,
            "and is not itself undoable, or Ctrl+Z twice would toggle one change"
        );
        assert_eq!(
            next_undo(&conn, id).unwrap(),
            Some(first),
            "the cursor moved down to the change before it"
        );
    }

    /// The day header's `+7 / −6` still adds up: undoing an add of two copies takes two copies
    /// out of the day's arithmetic, because that is what happened.
    #[test]
    fn an_undo_negates_the_delta_and_a_redo_carries_it_straight() {
        let (conn, id) = fresh();
        crate::deck::add_card(
            &conn,
            id,
            "serra-lea",
            Some(ramp(&conn, id)),
            None,
            "live",
            None,
            2,
        )
        .unwrap();
        let added = next_undo(&conn, id).unwrap().unwrap();
        assert_eq!(
            crate::deck_audit::by_id(&conn, added)
                .unwrap()
                .unwrap()
                .delta,
            2
        );

        undo(&conn, id).unwrap();
        let undone = crate::deck_audit::by_id(&conn, conn.last_insert_rowid())
            .unwrap()
            .unwrap();
        assert_eq!(undone.delta, -2);

        redo(&conn, id, added).unwrap();
        let redone = crate::deck_audit::by_id(&conn, conn.last_insert_rowid())
            .unwrap()
            .unwrap();
        assert_eq!(redone.delta, 2);
    }

    /// The toolbar can be a moment behind the deck. Undoing "the most recent change" when the
    /// most recent change is not the one on the button is the surprise this feature must not
    /// produce, so the id is checked against the cursor rather than trusted.
    #[test]
    fn undoing_a_change_that_is_no_longer_the_newest_is_refused_by_name() {
        let (conn, id) = fresh();
        crate::deck::add_card(
            &conn,
            id,
            "serra-lea",
            Some(ramp(&conn, id)),
            None,
            "live",
            None,
            1,
        )
        .unwrap();
        let stale = next_undo(&conn, id).unwrap().unwrap();
        crate::deck::add_card(
            &conn,
            id,
            "bolt-m10",
            Some(ramp(&conn, id)),
            None,
            "live",
            None,
            1,
        )
        .unwrap();
        let before = snapshot(&conn, id);

        let refused = apply_reversal(&conn, id, stale, true).unwrap_err();

        assert!(refused.contains("edited since"), "{refused}");
        assert_eq!(snapshot(&conn, id), before, "and it changed nothing");
    }

    /// Redo is the webview's list, so the id it hands back can be one this deck has not undone
    /// — a second window, or a step already redone. Refused rather than applied twice.
    #[test]
    fn redoing_a_change_that_was_never_undone_is_refused_by_name() {
        let (conn, id) = fresh();
        crate::deck::add_card(
            &conn,
            id,
            "serra-lea",
            Some(ramp(&conn, id)),
            None,
            "live",
            None,
            1,
        )
        .unwrap();
        let applied = next_undo(&conn, id).unwrap().unwrap();

        let refused = apply_reversal(&conn, id, applied, false).unwrap_err();

        assert!(refused.contains("not been undone"), "{refused}");
    }

    /// A step filed under another deck is not this deck's to undo, however the id arrived.
    #[test]
    fn a_step_belonging_to_another_deck_is_refused() {
        let (conn, burn) = fresh();
        let angels = deck(&conn, "Angels");
        let pile = category(&conn, angels, "Ramp");
        crate::deck::add_card(
            &conn,
            angels,
            "serra-lea",
            Some(pile),
            None,
            "live",
            None,
            1,
        )
        .unwrap();
        let theirs = next_undo(&conn, angels).unwrap().unwrap();

        let refused = apply_reversal(&conn, burn, theirs, true).unwrap_err();

        assert!(refused.contains("edited since"), "{refused}");
    }

    /// The state command answers what the two buttons would do, and **the redo half is the
    /// caller's id** — the redo stack lives in the webview and dies with the window.
    #[test]
    fn the_state_command_answers_both_buttons() {
        let (conn, id) = fresh();
        crate::deck::add_card(
            &conn,
            id,
            "serra-lea",
            Some(ramp(&conn, id)),
            None,
            "live",
            None,
            1,
        )
        .unwrap();
        let added = next_undo(&conn, id).unwrap().unwrap();

        // Before any undo, the id names a step that is still applied, so there is no redo.
        assert!(matches!(read_step(&conn, added).unwrap(), Some((_, false))));

        undo(&conn, id).unwrap();
        let (step, undone) = read_step(&conn, added).unwrap().unwrap();
        assert!(undone, "the stamp persists, so undo survives a restart");
        assert!(!step.redo.is_empty(), "and the forward half is still there");
    }

    /// The transaction rule, proven by breaking it — `deck_audit`'s own test one table over.
    /// A step that committed while the change it reverses rolled back would be applied into a
    /// deck that never had it done.
    #[test]
    fn a_recorded_step_that_rolls_back_leaves_no_journal_entry() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        crate::deck_audit::record(
            &conn,
            id,
            "live",
            crate::deck_audit::ADD,
            None,
            &json!({}),
            0,
        )
        .unwrap();
        let audit_id = conn.last_insert_rowid();

        let tx = conn.unchecked_transaction().unwrap();
        record_step(&tx, audit_id, id, &Step::new(vec![], vec![])).unwrap();
        drop(tx);

        assert_eq!(next_undo(&conn, id).unwrap(), None);
    }

    /// `bolt-lea`'s quantity in `Ramp`'s live pile — the cell the staleness cases below edit.
    fn bolt(conn: &Connection, deck_id: i64) -> i64 {
        quantity(conn, deck_id, ramp(conn, deck_id), "bolt-lea")
    }

    /// Step `bolt-lea` in `Ramp` to `to`, through the command the stepper calls.
    fn step_bolt(conn: &Connection, deck_id: i64, to: i64) -> i64 {
        let ramp = ramp(conn, deck_id);
        crate::deck::set_card_quantity(conn, deck_id, "bolt-lea", ramp, "live", None, to).unwrap();
        next_undo(conn, deck_id).unwrap().unwrap()
    }

    /// Step `serra-lea` in `Draw` to `to` — a second cell, which shares nothing with `bolt-lea`'s.
    fn step_serra(conn: &Connection, deck_id: i64, to: i64) -> i64 {
        let draw = draw(conn, deck_id);
        crate::deck::set_card_quantity(conn, deck_id, "serra-lea", draw, "live", None, to).unwrap();
        next_undo(conn, deck_id).unwrap().unwrap()
    }

    /// **The step-filing half of a stale redo.** Window A undoes a change and keeps its id on its
    /// redo stack; window B edits the same card, which files a step of its own. A's stack is only
    /// cleared by A's own writes, so A's Ctrl+Y still names the undone change — and applying it
    /// would put A's old quantity over B's newer one.
    #[test]
    fn a_redo_is_refused_once_another_window_has_filed_a_change() {
        let (conn, id) = fresh();
        let a = step_bolt(&conn, id, 3);
        undo(&conn, id).unwrap();

        step_bolt(&conn, id, 5);
        let before = snapshot(&conn, id);

        let refused = redo(&conn, id, a).unwrap_err();

        assert_eq!(refused, MOVED_ON);
        assert_eq!(
            snapshot(&conn, id),
            before,
            "and window B's 5 is still the deck's"
        );
        assert_eq!(bolt(&conn, id), 5);
    }

    /// **The half of a stale redo no cursor can see.** The same stale redo, over a write that files
    /// no step — a sync pull, a cut, the copy another deck's filing took. The undone change is
    /// still the one the next redo would take, so only the rows themselves can say the deck has
    /// moved on.
    #[test]
    fn a_redo_is_refused_when_its_cells_changed_without_a_step() {
        let (conn, id) = fresh();
        let a = step_bolt(&conn, id, 3);
        undo(&conn, id).unwrap();
        conn.execute(
            "UPDATE deck_cards SET quantity = 7
              WHERE deck_id = ?1 AND card_id = 'bolt-lea' AND variant = 'live'",
            params![id],
        )
        .unwrap();
        let before = snapshot(&conn, id);

        let refused = redo(&conn, id, a).unwrap_err();

        assert_eq!(refused, MOVED_ON);
        assert_eq!(
            snapshot(&conn, id),
            before,
            "the 7 nobody filed a step for stays"
        );
        assert!(
            matches!(read_step(&conn, a).unwrap(), Some((_, true))),
            "and a refused redo changes nothing, the journal included"
        );
    }

    /// **Redo mirrors undo's cursor.** Two changes to two cells, both undone: the one undone last
    /// is the only one a redo may take, exactly as the newest applied change is the only one an
    /// undo may take. The cells do not overlap, so nothing but the order can refuse this.
    #[test]
    fn only_the_change_undone_last_can_be_redone() {
        let (conn, id) = fresh();
        let first = step_bolt(&conn, id, 3);
        let second = step_serra(&conn, id, 4);
        undo(&conn, id).unwrap();
        undo(&conn, id).unwrap();
        let before = snapshot(&conn, id);

        let refused = redo(&conn, id, second).unwrap_err();
        assert_eq!(refused, MOVED_ON);
        assert_eq!(snapshot(&conn, id), before, "and it changed nothing");

        redo(&conn, id, first).unwrap();
        redo(&conn, id, second).unwrap();
        assert_eq!(bolt(&conn, id), 3);
        assert_eq!(quantity(&conn, id, draw(&conn, id), "serra-lea"), 4);
    }

    /// **An edit made after an undo cuts that branch off for good** — in the database, and not
    /// only in the window that made it. Both changes end up undone and the dead one has the lower
    /// id, so only the order they were undone in can tell them apart — and a wall-clock
    /// `undone_at` cannot: two presses inside one second tie (and a tie broken by id picks the
    /// dead one), and a clock that steps back puts the later press first.
    ///
    /// **The dead stamp is pushed a hundred seconds ahead to make that deterministic**, rather
    /// than hoping both presses land in one second: `undone_at` is an ordinal that must strictly
    /// increase within a deck, and a wall-clock stamp fails this case every time.
    #[test]
    fn a_change_undone_before_a_later_edit_can_never_be_redone() {
        let (conn, id) = fresh();
        let dead = step_bolt(&conn, id, 3);
        undo(&conn, id).unwrap();
        conn.execute(
            "UPDATE deck_undo SET undone_at = unixepoch() + 100 WHERE audit_id = ?1",
            params![dead],
        )
        .unwrap();
        let live = step_serra(&conn, id, 4);
        undo(&conn, id).unwrap();
        let stamp = |audit_id: i64| -> i64 {
            conn.query_row(
                "SELECT undone_at FROM deck_undo WHERE audit_id = ?1",
                params![audit_id],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert!(
            stamp(live) > stamp(dead),
            "the change undone last carries the later stamp"
        );

        assert_eq!(redo(&conn, id, dead).unwrap_err(), MOVED_ON);
        redo(&conn, id, live).unwrap();
        assert_eq!(
            redo(&conn, id, dead).unwrap_err(),
            MOVED_ON,
            "and it stays dead once the change above it is back"
        );
        assert_eq!(bolt(&conn, id), 2, "the dead branch never came back");
    }

    /// The Redo button asks the same question the press does, so a window whose redo has been
    /// overtaken draws a greyed button rather than one that refuses when pressed.
    #[test]
    fn the_redo_button_is_offered_only_for_the_change_a_redo_would_take() {
        let (conn, id) = fresh();
        let first = step_bolt(&conn, id, 3);
        let second = step_serra(&conn, id, 4);
        undo(&conn, id).unwrap();
        undo(&conn, id).unwrap();

        assert!(
            undo_state(&conn, id, Some(second)).unwrap().redo.is_none(),
            "the second change cannot come back before the first"
        );
        assert_eq!(
            undo_state(&conn, id, Some(first))
                .unwrap()
                .redo
                .map(|e| e.id),
            Some(first)
        );
    }

    /// A connection with `foreign_keys` on, as [`crate::db::open`] hands out every one the app
    /// uses — the folder cases below are about what the `REFERENCES deck_folders(id)` on
    /// `decks.folder_id` does, and an in-memory database starts without it.
    fn seeded_with_fks() -> Connection {
        let conn = seeded();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        conn
    }

    /// The four `decks` columns the folder cases below are about, as they are now.
    fn deck_columns(
        conn: &Connection,
        id: i64,
    ) -> (String, Option<i64>, Option<String>, Option<String>) {
        conn.query_row(
            "SELECT name, folder_id, last_group_by, description FROM decks WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap()
    }

    /// **A rename undone after its folder was deleted.** Every `deck_update` step records every column [`DECK_FIELDS`] names, so
    /// a rename carries the deck's folder on both sides. Deleting that folder from the gallery
    /// SET-NULLs `folder_id` with no step, by design — and an undo that wrote every recorded
    /// column put the deleted folder's id back into a real foreign key, failed, and left the
    /// cursor on a step that could never succeed. The view state and a column another device
    /// synced were reverted by the same statement list, silently.
    ///
    /// Undoing the rename writes the name and nothing else, and the step below it is refused
    /// **and retired** rather than left to refuse every press after it.
    #[test]
    fn undoing_a_rename_writes_the_name_and_leaves_every_other_column_where_it_now_is() {
        let conn = seeded_with_fks();
        let id = deck(&conn, "Burn");
        let folder = crate::deck_meta::create_folder(&conn, None, "Commander")
            .unwrap()
            .id;
        crate::deck::set_folder(&conn, id, Some(folder)).unwrap();
        let filed = next_undo(&conn, id).unwrap().unwrap();
        crate::deck::update_deck(
            &conn,
            id,
            &crate::deck::DeckPatch {
                name: Some("Burn v2".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        let renamed = next_undo(&conn, id).unwrap().unwrap();

        // Three writes that file no step: the gallery's folder delete, a tab switch, and a
        // column another device changed and synced.
        crate::deck_meta::delete_folder(&conn, folder).unwrap();
        crate::deck::set_view_state(
            &conn,
            id,
            &crate::deck::DeckViewState {
                group_by: Some("type".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        conn.execute(
            "UPDATE decks SET description = 'Synced from the laptop.' WHERE id = ?1",
            params![id],
        )
        .unwrap();

        apply_reversal(&conn, id, renamed, true).unwrap();

        assert_eq!(
            deck_columns(&conn, id),
            (
                "Burn".to_owned(),
                None,
                Some("type".to_owned()),
                Some("Synced from the laptop.".to_owned())
            ),
            "the name went back and nothing the rename did not change moved"
        );

        assert_eq!(next_undo(&conn, id).unwrap(), Some(filed));
        let refused = apply_reversal(&conn, id, filed, true).unwrap_err();
        assert_eq!(
            refused, RETIRED,
            "the deck is not in the folder that step filed it in any more"
        );
        assert_eq!(
            next_undo(&conn, id).unwrap(),
            None,
            "and the cursor moved on — a step that can never apply is not left to wedge it"
        );
    }

    /// **The deck's group follows a rename undone and redone** (issue #1538). `update_deck`
    /// renames the group beside the deck; an undo that wrote `decks.name` alone left the
    /// Collection page's pinned folder, `folderName` and every "in <deck>" sentence on the name
    /// that was undone, and synced it.
    #[test]
    fn undoing_and_redoing_a_rename_carries_the_decks_collection_group_with_it() {
        let conn = seeded_with_fks();
        let id = deck(&conn, "Burn");
        let group_name = |conn: &Connection| -> String {
            conn.query_row(
                "SELECT name FROM collection_folders WHERE deck_id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert_eq!(group_name(&conn), "Burn", "a regular deck has its group");
        crate::deck::update_deck(
            &conn,
            id,
            &crate::deck::DeckPatch {
                name: Some("Burn v2".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();
        let renamed = next_undo(&conn, id).unwrap().unwrap();
        assert_eq!(group_name(&conn), "Burn v2");

        undo(&conn, id).unwrap();
        assert_eq!(deck_columns(&conn, id).0, "Burn");
        assert_eq!(
            group_name(&conn),
            "Burn",
            "the group went back with the deck"
        );

        redo(&conn, id, renamed).unwrap();
        assert_eq!(deck_columns(&conn, id).0, "Burn v2");
        assert_eq!(group_name(&conn), "Burn v2", "and came forward with it");
    }

    /// **The folder a reversal would write.** Moving a deck from F to G and then
    /// deleting F leaves the deck exactly where the step says it is — so the rows agree — and the
    /// undo would write F's id into a real foreign key. It is refused in words, with the deck left
    /// in G, and the cursor moves on.
    #[test]
    fn undoing_a_move_out_of_a_folder_deleted_since_is_refused_and_moves_the_cursor_on() {
        let conn = seeded_with_fks();
        let id = deck(&conn, "Burn");
        let from = crate::deck_meta::create_folder(&conn, None, "Old")
            .unwrap()
            .id;
        let to = crate::deck_meta::create_folder(&conn, None, "New")
            .unwrap()
            .id;
        crate::deck::set_folder(&conn, id, Some(from)).unwrap();
        let first = next_undo(&conn, id).unwrap().unwrap();
        crate::deck::set_folder(&conn, id, Some(to)).unwrap();
        let second = next_undo(&conn, id).unwrap().unwrap();
        crate::deck_meta::delete_folder(&conn, from).unwrap();

        let refused = apply_reversal(&conn, id, second, true).unwrap_err();

        assert_eq!(refused, RETIRED);
        assert_eq!(deck_columns(&conn, id).1, Some(to), "the deck stays in G");
        assert_eq!(
            next_undo(&conn, id).unwrap(),
            Some(first),
            "and the next Ctrl+Z is the change below it, not the same refusal"
        );
    }

    /// How many piles the deck's plan has.
    fn plan_piles(conn: &Connection, deck_id: i64) -> i64 {
        conn.query_row(
            "SELECT count(*) FROM deck_categories WHERE deck_id = ?1 AND variant = 'theory'",
            params![deck_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// **The view state is not a reason to refuse.** Turning theory on with an empty plan moves
    /// the live list into it and `last_variant` to `theory`, and switching tabs afterwards moves
    /// that again through `set_view_state`, which files no step. The deck has not been *edited*
    /// since, so Ctrl+Z still works.
    ///
    /// **Not [`fresh`]**: its plan already holds a card, so the switch moves nothing and leaves
    /// `last_variant` alone — and this case would pass with the view columns compared.
    ///
    /// **And the plan's piles go with the undo** (user schema v53): the move cloned every live
    /// pile into the plan, and a Ctrl+Z that put the flag and the cards back while leaving those
    /// clones would leave theory piles on a deck with no plan.
    #[test]
    fn switching_tabs_after_turning_theory_on_does_not_block_its_undo() {
        let conn = seeded();
        let id = deck(&conn, "Burn");
        let ramp = category(&conn, id, "Ramp");
        crate::deck::add_card(&conn, id, "bolt-lea", Some(ramp), None, "live", None, 2).unwrap();
        crate::deck::update_deck(
            &conn,
            id,
            &crate::deck::DeckPatch {
                theory_enabled: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let kind = |c: &Connection| -> (i64, String) {
            c.query_row(
                "SELECT theory_enabled, last_variant FROM decks WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap()
        };
        assert_eq!(
            kind(&conn),
            (1, "theory".to_owned()),
            "the press moved the view, or this case proves nothing"
        );
        assert!(
            plan_piles(&conn, id) > 0,
            "the press cloned the live piles into the plan, or the last assertion proves nothing"
        );
        crate::deck::set_view_state(
            &conn,
            id,
            &crate::deck::DeckViewState {
                variant: Some("live".to_owned()),
                ..Default::default()
            },
        )
        .unwrap();

        undo(&conn, id).unwrap();

        assert_eq!(kind(&conn).0, 0);
        assert_eq!(
            quantity(&conn, id, ramp, "bolt-lea"),
            2,
            "and the list is live again"
        );
        assert_eq!(
            plan_piles(&conn, id),
            0,
            "and the piles the switch cloned into the plan went with it"
        );
    }

    /// `Op::Categories`' `default_category_id`, on [`Op::Deck`]'s rule: a category delete records
    /// the deck's default on both sides, and where the delete did not move it, an undo has no
    /// business writing it back over one another device changed since.
    #[test]
    fn undoing_a_category_delete_leaves_a_default_it_did_not_move_alone() {
        let (conn, id) = fresh();
        let draw = draw(&conn, id);
        crate::deck::update_deck(
            &conn,
            id,
            &crate::deck::DeckPatch {
                default_category_id: Some(draw),
                ..Default::default()
            },
        )
        .unwrap();
        crate::deck_meta::delete_category(&conn, ramp(&conn, id), None).unwrap();
        conn.execute(
            "UPDATE decks SET default_category_id = 0 WHERE id = ?1",
            params![id],
        )
        .unwrap();

        undo(&conn, id).unwrap();

        let default: i64 = conn
            .query_row(
                "SELECT default_category_id FROM decks WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(default, 0, "the synced Auto stands");
        assert_eq!(bolt(&conn, id), 2, "and the pile and its cards came back");
    }

    /// `Op::Categories`: a pile changed without a step is not overwritten by an undo.
    #[test]
    fn undoing_a_pile_rename_is_refused_once_the_pile_changed_without_a_step() {
        let (conn, id) = fresh();
        let ramp = ramp(&conn, id);
        crate::deck_meta::rename_category(&conn, ramp, "Acceleration").unwrap();
        conn.execute(
            "UPDATE deck_categories SET is_active = 0 WHERE id = ?1",
            params![ramp],
        )
        .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        let (name, active): (String, bool) = conn
            .query_row(
                "SELECT name, is_active FROM deck_categories WHERE id = ?1",
                params![ramp],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((name.as_str(), active), ("Acceleration", false));
    }

    /// `Op::Labels`: a label is app-wide, so it can be renamed from somewhere that files no step
    /// in this deck — the Appearance panel files none anywhere. Ctrl+Z here must not put the old
    /// name over that one.
    #[test]
    fn undoing_a_label_rename_is_refused_once_the_label_was_renamed_elsewhere() {
        let (conn, id) = fresh();
        let label = label_id(&conn, id);
        crate::deck_meta::update_label(&conn, Some(id), label, "Keep", "amber").unwrap();
        crate::deck_meta::update_label(&conn, None, label, "Trade", "amber").unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert_eq!(read_label(&conn, label).unwrap().unwrap().name, "Trade");
    }

    /// `Op::Labels`' carriers: taking a label off this deck's cards and then having one of them
    /// labelled again by a write that files no step. Undoing the removal would put the old label
    /// over the new one.
    #[test]
    fn undoing_a_label_removal_is_refused_once_a_carrier_was_relabelled_without_a_step() {
        let (conn, id) = fresh();
        let label = label_id(&conn, id);
        crate::deck_meta::remove_label_from_deck(&conn, id, label, "live").unwrap();
        let other = crate::deck_meta::create_label(&conn, None, "Trade", "jade")
            .unwrap()
            .id;
        conn.execute(
            "UPDATE deck_cards SET label_id = ?2 WHERE deck_id = ?1 AND card_id = 'serra-lea'",
            params![id, other],
        )
        .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        let worn: Option<i64> = conn
            .query_row(
                "SELECT label_id FROM deck_cards WHERE deck_id = ?1 AND card_id = 'serra-lea'",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(worn, Some(other));
    }

    /// The labels `bolt-m10`'s two rows in the live `Ramp` wear, regular first then foil.
    fn bolt_labels(conn: &Connection, deck_id: i64) -> Vec<(Option<String>, Option<i64>)> {
        let mut stmt = conn
            .prepare(
                "SELECT finish, label_id FROM deck_cards
                  WHERE deck_id = ?1 AND variant = 'live' AND card_id = 'bolt-m10'
                  ORDER BY coalesce(finish, '')",
            )
            .unwrap();
        stmt.query_map(params![deck_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    /// A regular `bolt-m10` with no label and a foil one wearing `label`, both in the live `Ramp`.
    fn split_bolt(conn: &Connection, deck_id: i64, label: i64) {
        let ramp = ramp(conn, deck_id);
        crate::deck::add_card(conn, deck_id, "bolt-m10", Some(ramp), None, "live", None, 1)
            .unwrap();
        crate::deck::add_card(
            conn,
            deck_id,
            "bolt-m10",
            Some(ramp),
            None,
            "live",
            Some("foil"),
            1,
        )
        .unwrap();
        crate::deck_meta::set_card_label(
            conn,
            deck_id,
            "bolt-m10",
            ramp,
            "live",
            Some("foil"),
            Some(label),
        )
        .unwrap();
    }

    /// Issue #1126: a carrier names its finish, so undoing a label removal off a foil row puts
    /// the label back on that row alone — never on the regular row beside it, which was bare.
    #[test]
    fn undoing_a_label_removal_relabels_only_the_finish_that_wore_it() {
        let (conn, id) = fresh();
        let label = label_id(&conn, id);
        split_bolt(&conn, id, label);
        let worn = vec![(None, None), (Some("foil".to_owned()), Some(label))];
        assert_eq!(bolt_labels(&conn, id), worn);

        crate::deck_meta::remove_label_from_deck(&conn, id, label, "live").unwrap();
        let step = next_undo(&conn, id).unwrap().unwrap();
        assert_eq!(
            bolt_labels(&conn, id),
            vec![(None, None), (Some("foil".to_owned()), None)]
        );

        undo(&conn, id).unwrap();
        assert_eq!(bolt_labels(&conn, id), worn);

        redo(&conn, id, step).unwrap();
        assert_eq!(
            bolt_labels(&conn, id),
            vec![(None, None), (Some("foil".to_owned()), None)]
        );
    }

    /// The same over a label delete, whose carriers are read app-wide.
    #[test]
    fn undoing_a_label_delete_relabels_only_the_finish_that_wore_it() {
        let (conn, id) = fresh();
        let label = label_id(&conn, id);
        split_bolt(&conn, id, label);

        crate::deck_meta::delete_label(&conn, Some(id), label).unwrap();
        undo(&conn, id).unwrap();

        let label = label_id(&conn, id);
        assert_eq!(
            bolt_labels(&conn, id),
            vec![(None, None), (Some("foil".to_owned()), Some(label))]
        );
    }

    /// A step written before `Carrier::finish` names no finish, and reads as the whole cell it
    /// meant; one written since says `null` for the regular copy, which must not read the same.
    #[test]
    fn a_carrier_tells_a_missing_finish_from_the_regular_one() {
        let read = |json: &str| serde_json::from_str::<Carrier>(json).unwrap().finish;
        let cell = r#""variant":"live","categoryId":1,"cardId":"bolt-m10","labelId":2"#;
        assert_eq!(read(&format!("{{{cell}}}")), None);
        assert_eq!(read(&format!(r#"{{{cell},"finish":null}}"#)), Some(None));
        assert_eq!(
            read(&format!(r#"{{{cell},"finish":"foil"}}"#)),
            Some(Some("foil".to_owned()))
        );

        let regular = Carrier {
            deck_id: Some(1),
            variant: "live".to_owned(),
            category_id: 1,
            card_id: "bolt-m10".to_owned(),
            label_id: Some(2),
            finish: Some(None),
        };
        let round = serde_json::to_string(&regular).unwrap();
        assert_eq!(serde_json::from_str::<Carrier>(&round).unwrap(), regular);
    }

    /// `Op::Notes`: a note body another device synced is not overwritten by an undo of an edit
    /// made before it.
    #[test]
    fn undoing_a_note_edit_is_refused_once_the_note_changed_without_a_step() {
        let (conn, id) = fresh();
        let note = crate::deck_notes::create_note(&conn, id, "Mana", "Fourteen sources.", &[])
            .unwrap()
            .id;
        crate::deck_notes::update_note(&conn, id, note, Some("Mana base"), None).unwrap();
        conn.execute(
            "UPDATE deck_notes SET body = 'Fifteen, from the laptop.' WHERE id = ?1",
            params![note],
        )
        .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert_eq!(
            read_note(&conn, note),
            Some((
                "Mana base".to_owned(),
                "Fifteen, from the laptop.".to_owned(),
                0
            ))
        );
    }

    /// `Op::Notes`' attachment set: undoing an attach rebuilds the note's whole set, so a card
    /// another device attached since would be taken off with it.
    #[test]
    fn undoing_an_attach_is_refused_once_the_note_named_another_card_without_a_step() {
        let (conn, id) = fresh();
        let note = crate::deck_notes::create_note(&conn, id, "Mana", "Fourteen sources.", &[])
            .unwrap()
            .id;
        crate::deck_notes::attach_card(&conn, id, note, "o1").unwrap();
        conn.execute(
            "INSERT INTO deck_note_cards (note_id, oracle_id, created_at, updated_at)
             VALUES (?1, 'o2', unixepoch(), unixepoch())",
            params![note],
        )
        .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert_eq!(
            attached(&conn, note),
            vec!["o1".to_owned(), "o2".to_owned()]
        );
    }

    /// The deck's live piles by name — whether a pile of that name is there, and how many.
    /// **The live list's only**: since user schema v53 [`fresh`]'s plan has a `Ramp` of its own,
    /// and the cases below are about the live one.
    fn piles_named(conn: &Connection, deck_id: i64, name: &str) -> i64 {
        conn.query_row(
            "SELECT count(*) FROM deck_categories
              WHERE deck_id = ?1 AND variant = 'live' AND name = ?2",
            params![deck_id, name],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// **Any write a reversal cannot make retires its step, not only the ones the check
    /// foresees.** Undoing a pile delete restores the pile and then its cards — and a card that
    /// wore a label deleted since from the Appearance panel (which files no step) fails the
    /// label's foreign key at the second op, after the first has written. Every press failed the
    /// same way with the cursor never moving; now the half-written undo is rolled back and the
    /// step retired.
    #[test]
    fn an_undo_whose_write_fails_is_rolled_back_and_retired() {
        let (conn, id) = fresh();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let below = next_undo(&conn, id).unwrap().unwrap();
        crate::deck_meta::delete_category(&conn, draw(&conn, id), None).unwrap();
        let deleted = next_undo(&conn, id).unwrap().unwrap();
        crate::deck_meta::delete_label(&conn, None, label_id(&conn, id)).unwrap();

        assert_eq!(
            apply_reversal(&conn, id, deleted, true).unwrap_err(),
            RETIRED
        );
        assert_eq!(
            piles_named(&conn, id, "Draw"),
            0,
            "the pile the first op restored went back out with the failed second"
        );
        assert_eq!(
            next_undo(&conn, id).unwrap(),
            Some(below),
            "and the cursor moved on"
        );
    }

    /// The same over a pile's name: a pile deleted with a step and made again with none — the
    /// Collection tab's filing by name makes one — passes the check and then fails the
    /// `(deck_id, variant, name)` index on every press.
    #[test]
    fn undoing_a_pile_delete_after_the_pile_was_made_again_is_retired() {
        let (conn, id) = fresh();
        let below = next_undo(&conn, id).unwrap().unwrap();
        crate::deck_meta::delete_category(&conn, ramp(&conn, id), None).unwrap();
        crate::deck_meta::category_for_name(&conn, id, "live", "Ramp").unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert_eq!(piles_named(&conn, id, "Ramp"), 1);
        assert_eq!(next_undo(&conn, id).unwrap(), Some(below));
    }

    /// **A delete in the side being applied takes whatever sits under it, not only what the step
    /// recorded.** Undoing "New category" deletes the pile, and a card filed into it since by a
    /// write that files no step — the Collection tab — would go with it through the CASCADE,
    /// leaving its copies in the deck's group with no row claiming them.
    #[test]
    fn undoing_a_new_pile_is_retired_once_a_card_was_filed_into_it_without_a_step() {
        let (conn, id) = fresh();
        let pile = crate::deck_meta::create_category(&conn, id, "live", "Removal")
            .unwrap()
            .id;
        conn.execute(
            "INSERT INTO deck_cards
                 (deck_id, category_id, variant, card_id, set_code, collector_number, lang,
                  name, quantity, created_at, updated_at)
             VALUES (?1, ?2, 'live', 'bolt-m10', 'm10', '146', 'en', 'Lightning Bolt', 1,
                     unixepoch(), unixepoch())",
            params![id, pile],
        )
        .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert_eq!(quantity(&conn, id, pile, "bolt-m10"), 1);
    }

    /// A second deck playing Serra Angel, for the label cases: a label is app-wide, so the card
    /// a reversal must not touch can be in a deck whose journal this one's cursor cannot see.
    fn angels(conn: &Connection) -> (i64, i64) {
        let other = deck(conn, "Angels");
        let pile = category(conn, other, "Main");
        crate::deck::add_card(conn, other, "serra-lea", Some(pile), None, "live", None, 1).unwrap();
        (other, pile)
    }

    /// The label a card in a deck wears, if any.
    fn worn(conn: &Connection, deck_id: i64) -> Option<i64> {
        conn.query_row(
            "SELECT label_id FROM deck_cards WHERE deck_id = ?1 AND card_id = 'serra-lea'",
            params![deck_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// The same rule over a label, whose delete clears it off every card in every deck. Undoing
    /// "New label" here must not take it off a card another deck labelled with it since — that
    /// press filed its step in *that* deck's journal.
    #[test]
    fn undoing_a_new_label_is_retired_once_another_deck_wears_it() {
        let (conn, id) = fresh();
        let keep = crate::deck_meta::create_label(&conn, Some(id), "Keep", "jade")
            .unwrap()
            .id;
        let (other, pile) = angels(&conn);
        crate::deck_meta::set_card_label(&conn, other, "serra-lea", pile, "live", None, Some(keep))
            .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert!(read_label(&conn, keep).unwrap().is_some());
        assert_eq!(worn(&conn, other), Some(keep));
    }

    /// And from the redo end: a label delete undone, the label then put on a card in another
    /// deck, then Ctrl+Y — the redo's delete would take it off a card the step never recorded
    /// wearing it.
    #[test]
    fn redoing_a_label_delete_is_refused_once_a_card_it_never_recorded_wears_the_label() {
        let (conn, id) = fresh();
        let label = label_id(&conn, id);
        crate::deck_meta::delete_label(&conn, Some(id), label).unwrap();
        let deleted = next_undo(&conn, id).unwrap().unwrap();
        undo(&conn, id).unwrap();
        let (other, pile) = angels(&conn);
        crate::deck_meta::set_card_label(
            &conn,
            other,
            "serra-lea",
            pile,
            "live",
            None,
            Some(label),
        )
        .unwrap();

        assert_eq!(redo(&conn, id, deleted).unwrap_err(), MOVED_ON);
        assert!(read_label(&conn, label).unwrap().is_some());
        assert_eq!(worn(&conn, other), Some(label));
    }

    /// Undoing a label delete puts the label back on every card that wore it, and one of them may
    /// wear another label since, put there by a write that files no step. The delete's redo side
    /// records no carriers — its own SET NULL is what cleared them — so it is the carriers being
    /// *applied* that are checked: a cell may be bare and nothing else.
    #[test]
    fn undoing_a_label_delete_is_retired_once_a_card_that_wore_it_wears_another() {
        let (conn, id) = fresh();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let label = label_id(&conn, id);
        // Made first, so it cannot take the deleted label's rowid.
        let trade = crate::deck_meta::create_label(&conn, None, "Trade", "jade")
            .unwrap()
            .id;
        crate::deck_meta::delete_label(&conn, Some(id), label).unwrap();
        conn.execute(
            "UPDATE deck_cards SET label_id = ?2 WHERE deck_id = ?1 AND card_id = 'serra-lea'",
            params![id, trade],
        )
        .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert_eq!(worn(&conn, id), Some(trade));
    }

    /// The same, when the label made since was **handed the deleted one's rowid**: a card wearing
    /// that id wears the new label, not the one the undo restores, and the restore — which moves
    /// to a fresh id — would relabel it anyway.
    #[test]
    fn undoing_a_label_delete_leaves_a_label_that_took_its_id_alone() {
        let (conn, id) = fresh();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let label = label_id(&conn, id);
        crate::deck_meta::delete_label(&conn, Some(id), label).unwrap();
        let trade = crate::deck_meta::create_label(&conn, None, "Trade", "jade")
            .unwrap()
            .id;
        assert_eq!(
            trade, label,
            "the case only tests anything if the id was reused"
        );
        conn.execute(
            "UPDATE deck_cards SET label_id = ?2 WHERE deck_id = ?1 AND card_id = 'serra-lea'",
            params![id, trade],
        )
        .unwrap();

        assert_eq!(undo(&conn, id).unwrap_err(), RETIRED);
        assert_eq!(worn(&conn, id), Some(trade));
    }
}
