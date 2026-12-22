//! Commander Spellbook's combo database: fetch, reduce, and answer three questions.
//!
//! A two-card infinite combo is the one bracket signal that cannot be read out of a card's own
//! text, because it is a fact about an *interaction* rather than about a card. [Commander
//! Spellbook](https://commanderspellbook.com) is the community database of them and publishes a
//! public, unauthenticated bulk file, which is what this module ingests. Everything below was
//! measured live on 2026-08-27; see
//! `docs/superpowers/research/2026-08-27-commander-brackets-and-combos.md`.
//!
//! | | |
//! | --- | --- |
//! | Endpoint | `json.commanderspellbook.com/variants.json.gz` |
//! | Compressed | 27 542 314 bytes |
//! | Uncompressed | 639 585 506 bytes |
//! | Shape | one object: `{ timestamp, version, variants: [ … ] }` |
//! | Rotation | continuous — the file's own `timestamp` was 20 minutes old when fetched |
//!
//! Six rules shape this module, and they are [`crate::marketplace_feed`]'s rules read against a
//! different host — this is its sibling, not the tag family's.
//!
//! * **This is not Scryfall.** Its own [`client`], its own timeouts, no share of Scryfall's
//!   rate-limit budget and no place in its 429 penalty state. A combo feed that is slow must
//!   never be the reason the card corpus stops syncing, or the reverse. Routing this through
//!   [`crate::scryfall::Client`] would spend Scryfall's pacing budget on a host Scryfall has
//!   nothing to do with, and a Spellbook 429 would lock the corpus out.
//! * **Streaming, end to end, because the ratio is the whole problem.** The file expands 23×,
//!   and almost all of that is Scryfall image URLs — every `uses[].card` carries ten `imageUri*`
//!   fields plus a type line, and every variant carries a description, notes and prices. None of
//!   it is wanted. So: byte stream → a temp file under `tmp/` → 64 KB chunks →
//!   [`crate::feed::frame::Decoder`], which sniffs the gzip magic and decompresses →
//!   [`crate::feed::frame::Elements`], which frames one `variants[]` element at a time by
//!   brace depth → `serde_json::from_slice` on that one element. Exactly one variant is live
//!   at a time and every image URL is dropped with the raw variant that carried it.
//!   `from_str` on 639 MB is not available, and neither is `serde_json::Value`.
//!
//!   [`ingest_gz`] goes through [`read_stream`], which is push-shaped. [`read_file`] and the
//!   [`DeserializeSeed`] over the array below are the file-shaped entry point the tests use.
//!   **On a host that keeps no files the temp file is the step that goes** (a browser;
//!   `platform::host`): the response's chunks are pushed into [`StreamRead`] as they arrive
//!   and [`store`] follows — `refresh_streamed`, which also says what stands in for the
//!   ETag there.
//! * **A size guard, against the declared length *and* the streamed total.** [`MAX_FEED_BYTES`]
//!   is a bound on what a host that is not the one we think it is can make this process spend,
//!   not a budget. A chunked response declares nothing, which is why the running total is
//!   checked too and is the one that actually holds.
//! * **A failure leaves the previous combos in place** and writes the reason to `error_log`.
//!   The parse finishes before the write begins; the write goes to staging tables no reader can
//!   see and is promoted by one rename transaction. A file that yields **zero** combos is
//!   refused outright ([`ComboError::Empty`]) rather than swapped in — the same reasoning
//!   [`crate::ingest`] applies to a bulk card file that holds no cards, and the same reasoning
//!   [`crate::tags`] applies to a tag file that tagged nothing.
//! * **Nothing here may break a launch.** A database that has never fetched this file is still a
//!   supported state — every command answers it and the bracket estimate simply reads three
//!   signals instead of four — but it is no longer a state a launch leaves alone.
//!   [`refresh_if_due`] goes and gets the file uninvited, on the same weekly schedule and for
//!   the same reason `tags::{oracle,art}::refresh_if_due` do; a failure there is silent, leaves
//!   whatever combos were already stored, and is retried at the next launch.
//! * **Everything is `Option` on the way in and nothing is `deny_unknown_fields`.** This is
//!   somebody else's catalogue, it grows keys without notice, and a variant missing a field is a
//!   variant to skip rather than a reason to abandon the rest.
//!
//! # What survives the reduction
//!
//! Per variant: its id, its `bracketTag` (or the letter [`letter_of`] reads out of the fields
//! that are to replace it), its colour identity, its popularity, how many
//! `requires[]` templates it also needs (the count, and since corpus schema 9 their names joined with `\n`), its `produces[]` feature names joined with `\n`, and
//! **four prose fields** — `description`, `easyPrerequisites`, `notablePrerequisites` and
//! `manaNeeded`. Per `uses[]` entry: an oracle id, a name, a quantity and whether the card must
//! be the commander. Everything else is read and dropped.
//!
//! **The four prose fields are stored for [`card_combos`] and for nothing else.** The bracket
//! estimate never reads them and [`match_combos`] does not select them: they are what a reader
//! looking at *one card's* combos needs in order to be told how the combo is actually played,
//! and a panel that could only say "Infinite mana" over two card names is a panel that sends
//! them to Spellbook's website to find out how. `description` is the numbered steps,
//! `\n`-separated; the other three are one line each. **All four are commonly `""` in the file
//! itself** — Spellbook writes an empty string rather than null — so `""` is a *value* here and
//! never a reason to skip a variant.
//!
//! **Deliberately not stored**, though the wire carries them: `notes` (Spellbook's editorial
//! remarks to itself), `manaValueNeeded` (derivable from `manaNeeded` and read by nothing),
//! `of` / `includes` / `variantCount` (the feed's own graph of which variants generalise which,
//! which this app draws no conclusion from), `spoiler`, `prices` (this app has two price feeds
//! of its own and neither is Spellbook's), and the per-`uses` `zoneLocations` and `*CardState`
//! strings — "on the battlefield, tapped" is a fact about *playing* the combo that the
//! description already spells out in prose.
use crate::filters::{push_card_filters, CardFilters, Predicates};
use crate::platform::files::aio;
use crate::platform::http;
use crate::state::State;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::de::{DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

// ---------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------

/// Where the combo database lives. Every other filename tried on that host answers 403, so
/// there is exactly one file and no lighter variant of it to prefer.
pub const FEED_URL: &str = "https://json.commanderspellbook.com/variants.json.gz";

/// The event a refresh reports itself through.
///
/// **Its own event rather than a new value on an existing phase union**, which is
/// [`crate::marketplace_feed::PROGRESS_EVENT`]'s reason for its own: `SyncPhase` is a closed
/// union on the TypeScript side with a total label map over it, and a phase it does not know
/// renders as `undefined`. This is also not a sync and not a price refresh — it can run while
/// either is in flight, and three services sharing one line would fight over it.
pub const PROGRESS_EVENT: &str = "combos:progress";

/// Every value [`ComboProgress::phase`] takes, in the order one refresh produces them.
/// Mirrored by hand on the other side of the IPC boundary.
pub const PHASES: [&str; 5] = ["checking", "downloading", "ingesting", "done", "error"];

/// The only `status` a published combo has. The others — `N` New, `D` Draft, `NR` Needs
/// Review, `E` Example, `R` Restore, `NW` Not Working — are Spellbook's editorial pipeline
/// showing through the file, and none of them is a combo to tell a reader about.
const STATUS_OK: &str = "OK";

/// Spellbook's `BracketTagEnum`, verbatim: Ruthless, Spicy, Powerful, Oddball, Core,
/// Exhibition, Banned. The names are Spellbook's and no surface draws them.
///
/// **A variant wearing anything else is skipped rather than stored**, because the TypeScript
/// side spells this list as a closed union and a letter it has never heard of would reach a
/// total map as `undefined`. If Spellbook ever adds an eighth letter the honest symptom is a
/// jump in `combo_meta.skipped`, and — if it renamed all seven at once — [`ComboError::Empty`],
/// which keeps the rows already stored and says why in `error_log`.
///
/// **A variant with no letter at all is a different case**: Spellbook is replacing the letter with
/// brackets and reasons, and [`letter_of`] says which of these a variant in that shape is stored as.
pub const BRACKET_TAGS: [&str; 7] = ["R", "S", "P", "O", "C", "E", "B"];

/// The letter stored for a combo that is barred below bracket 4 whatever its size.
const TAG_BARRED: &str = "R";
/// The letter stored for a combo that does something, so that its size decides: `comboFloor` reads
/// it as a 4 with two pieces and as nothing with more. `S`, `P` and `O` mean the same to it.
const TAG_RELEVANT: &str = "C";
/// The letter stored for a combo that raises nothing at any size.
const TAG_HARMLESS: &str = "E";

/// The largest body this process will accept, declared or streamed.
///
/// A bound on what a host that is not the one we think it is can make this process spend, **not
/// a budget**: the file was 27 542 314 bytes when measured, so 128 MiB is a little under five
/// times it — room for the catalogue to grow for years, and still a number a wrong answer
/// cannot hide behind. Enforced against the declared `Content-Length` *and* against the running
/// total, because a chunked response declares nothing and the running total is therefore the
/// one that actually holds.
///
/// The decompressed side needs no bound of its own: the parse holds one variant at a time and
/// what it keeps is a fraction of a percent of what it reads, so a file that expands
/// unreasonably costs CPU on a background thread rather than memory.
const MAX_FEED_BYTES: u64 = 128 * 1024 * 1024;

/// Bytes of download between progress events. reqwest's chunk callback fires thousands of
/// times over 27.5 MB, which is far more than a progress bar can use —
/// [`crate::marketplace_feed`]'s number, for its reason.
const PROGRESS_EMIT_BYTES: u64 = 1_000_000;

/// How long an ingested combo database stays fresh.
///
/// **A week, against a file that rotates continuously**, and the two must not be blurred: the
/// file's own `timestamp` was twenty minutes old when it was fetched, so Spellbook rebuilds it
/// through the day. The week is *this app's* answer to how often to ask, and it is the same
/// answer `tags::{oracle,art}::REFRESH_INTERVAL_SECS` gives for the same reason — the catalogue
/// is hand-curated and moves in increments, while a deck's bracket readout quietly changing
/// between two sessions on the same afternoon, for a reason the reader cannot see, is the
/// failure worth avoiding. 27.5 MB an ask is the other half of it.
///
/// The ETag makes a check that finds nothing cost zero bytes either way, and
/// a forced refresh is the way past this for anyone who wants today's file.
pub const REFRESH_INTERVAL_SECS: i64 = 7 * 86_400;

/// The connect timeout. This is an ordinary web host, not a CDN this app has measured.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);

/// The longest gap between two chunks of the body before the connection is called dead.
/// Deliberately *not* an overall timeout: 27.5 MB legitimately runs for a minute on a slow
/// line, and a `timeout()` would kill it partway every time — [`crate::scryfall`]'s rule.
const READ_TIMEOUT: Duration = Duration::from_secs(60);

/// Rows per transaction on the way into staging.
///
/// The write is chunked for [`crate::tags::ingest_gz`]'s reason and not
/// [`crate::marketplace_feed::store`]'s: these rows go to tables no reader can see, so a commit
/// partway costs nobody a half-swapped view, and `db` is the shared write connection — holding
/// it for the length of the insert is what turns a reader's edit into a frozen button.
const BATCH: usize = 2_000;

/// Let a waiting writer see the connection is free. **Call it with no guard in scope.**
///
/// `tags::YIELD_BETWEEN_BATCHES`' number and its limit: it hands the connection to a caller
/// that blocks, and a user write that polls is served by [`crate::db::lock_background`], which
/// every batch below takes the connection through (issue #551).
const YIELD_BETWEEN_BATCHES: Duration = Duration::from_millis(5);

fn stand_aside() {
    crate::platform::pause(YIELD_BETWEEN_BATCHES);
}

/// The largest deck a combo check will accept in one call.
///
/// The match query is **one statement** and is deliberately not chunked: `have` is counted per
/// combo across the whole deck, so two halves of a split list would each report a two-card
/// combo as half-matched and neither would answer. That makes the list length a real bound
/// rather than a formality — 1 000 is ten Commander decks' worth of distinct printings, and
/// still far under every `SQLITE_MAX_VARIABLE_NUMBER` SQLite has shipped (32 766 since 3.32).
pub const MAX_CARD_IDS: usize = 1_000;

/// What a caller asking about more than [`MAX_CARD_IDS`] cards is told. A sentence, because a
/// bound that answers `Err(())` is a bound the caller can only guess at.
pub const TOO_MANY_CARDS: &str =
    "That is more cards than one combo check can look at. Ask about 1000 or fewer.";

// ---------------------------------------------------------------------------------------
// The file, as it arrives
// ---------------------------------------------------------------------------------------

/// One `variants[]` entry, narrowed to the fifteen keys that matter.
///
/// `#[serde(rename_all = "camelCase")]` because the file is camelCase throughout —
/// `bracketTag`, `oracleId`, `mustBeCommander`. Every field is `Option` or defaulted and none
/// of the structs here is `deny_unknown_fields`: see the module header.
///
/// **The four prose fields are `Option<String>` on the way in and `String` on the way out**,
/// which is this module's rule read against a field the file writes as `""` rather than as
/// null. `None` (the key is absent) and `Some("")` (the key is there and empty) are two
/// different documents and exactly one storable answer — [`reduce`] flattens both to `""`,
/// because "the combo has no stated mana cost" is what each of them means and a panel with two
/// spellings of *nothing* is a panel with two empty states.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawVariant {
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    bracket_tag: Option<String>,
    /// The lowest bracket the variant is not barred from, in the shape that has no `bracketTag`.
    #[serde(default, deserialize_with = "readable")]
    bracket: Option<i64>,
    /// Why, in that same shape. See [`letter_of`].
    #[serde(default, deserialize_with = "readable")]
    bracket_reasons: Option<Vec<RawBracketReason>>,
    #[serde(default)]
    identity: Option<String>,
    #[serde(default)]
    popularity: Option<i64>,
    #[serde(default)]
    legalities: Option<RawLegalities>,
    /// The numbered steps, `\n`-separated. Read the module header for why this and the three
    /// below are the only prose the reduction keeps.
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    easy_prerequisites: Option<String>,
    #[serde(default)]
    notable_prerequisites: Option<String>,
    /// What the combo costs to run, in Scryfall's mana-symbol spelling — `{6}`, `{2}{U}`.
    #[serde(default)]
    mana_needed: Option<String>,
    #[serde(default)]
    uses: Vec<RawUse>,
    /// The templates ("a creature with flying"). Counted for [`Combo::template_count`] and,
    /// since corpus schema 9, read for their names, which [`Combo::requires`] keeps.
    #[serde(default)]
    requires: Vec<RawRequire>,
    #[serde(default)]
    produces: Vec<RawProduces>,
}

/// One rule a variant triggers: the brackets it bars, and those it leaves to the table.
///
/// **The two lists are required and that is deliberate.** An entry without them is a shape this
/// build cannot read, and it must fail the list — so [`letter_of`] falls back to `bracket` — rather
/// than pass as a rule that bars nothing.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawBracketReason {
    not_allowed: Vec<i64>,
    judgement_call: Vec<i64>,
    /// The cards that trigger the rule by themselves, empty when the combo does.
    #[serde(default)]
    cards: Vec<String>,
}

/// A field whose shape is not settled upstream: a value this build cannot read is `None`, and never
/// the reason a variant — or, in [`read_file`], the whole document — is refused.
fn readable<'de, D, T>(de: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned,
{
    let value = serde_json::Value::deserialize(de)?;
    Ok(serde_json::from_value(value).ok())
}

/// Twenty-odd formats arrive here; exactly one is read. A shape this app does not expect must
/// not fail the variant behind it, so the field is an `Option<bool>` rather than a hard `bool`.
#[derive(Debug, Deserialize)]
struct RawLegalities {
    #[serde(default)]
    commander: Option<bool>,
}

/// One card the combo uses. `card` carries ten image URLs and a type line as well; all of them
/// are parsed past and none is allocated into this struct.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawUse {
    #[serde(default)]
    card: Option<RawCard>,
    #[serde(default)]
    quantity: Option<i64>,
    #[serde(default)]
    must_be_commander: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCard {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    oracle_id: Option<String>,
}

/// One `produces[]` entry: `{ feature: { name, … }, quantity }`.
#[derive(Debug, Deserialize)]
struct RawProduces {
    #[serde(default)]
    feature: Option<RawFeature>,
}

/// One `requires[]` entry: `{ template: { name, … } }`.
#[derive(Debug, Deserialize)]
struct RawRequire {
    #[serde(default)]
    template: Option<RawTemplate>,
}

#[derive(Debug, Deserialize)]
struct RawTemplate {
    #[serde(default)]
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawFeature {
    #[serde(default)]
    name: Option<String>,
}

// ---------------------------------------------------------------------------------------
// The file, after it has been reduced
// ---------------------------------------------------------------------------------------

/// One card a stored combo names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComboCard {
    /// `cards.oracle_id`, which is what the match query joins on. A `uses[]` entry without one
    /// never becomes a `ComboCard`.
    pub oracle_id: String,
    /// The card's name as the file spells it, kept because `combo_cards` is what
    /// [`combos_for_cards`] reads the names back out of — a join against `cards` would answer
    /// nothing for a combo piece the corpus has not synced yet.
    pub name: String,
    pub quantity: i64,
    pub must_be_commander: bool,
}

/// One combo, reduced to what this app stores.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Combo {
    pub id: String,
    /// One of [`BRACKET_TAGS`].
    pub bracket_tag: String,
    /// **Distinct oracle ids among [`cards`](Combo::cards)**, because the match query compares
    /// against a `count(DISTINCT cc.oracle_id)`. A combo that names the same card twice — one
    /// copy in the command zone and one in the library, say — is a *one*-card requirement as
    /// far as a deck list is concerned, and counting the rows instead would make it
    /// permanently unmatchable.
    pub card_count: i64,
    /// Requirements this app cannot resolve to a card id, so it can never confirm them.
    ///
    /// **`requires[]` plus any `uses[]` entry with no `oracleId`**, which is the one place this
    /// deliberately reads wider than the field name. `templateCount == 0` is documented on the
    /// wire as "a combo the deck definitely has", and a card the file named but did not
    /// identify is exactly as uncheckable as "a creature with flying" — storing the rest of the
    /// combo and calling it complete would claim a deck holds a combo that it might not.
    /// Nothing in the file measured so far has an unidentified `uses[]` entry; this is the
    /// direction to be wrong in if one ever appears.
    pub template_count: i64,
    pub identity: String,
    /// Feature names, `\n`-joined.
    pub produces: String,
    /// The templates' names ("a creature with flying"), `\n`-joined; `""` when there are none.
    pub requires: String,
    /// How the combo is actually played: the numbered steps, `\n`-separated.
    ///
    /// **`""` is a value and not a skip reason**, for all four of these. The file writes an
    /// empty string where a variant has no prose, so a missing description is the ordinary
    /// state of thousands of published combos and refusing one would throw away a combo whose
    /// *cards* are perfectly storable.
    pub description: String,
    /// Setup the combo needs that any deck can arrange — "all permanents are untapped".
    pub easy_prerequisites: String,
    /// Setup worth calling out — "you have infinite mana available".
    pub notable_prerequisites: String,
    /// What it costs to run, the feed's own mana-symbol spelling: `{6}`.
    pub mana_needed: String,
    pub popularity: Option<i64>,
    /// The file's order, which is the order [`combos_for_cards`] answers in.
    pub cards: Vec<ComboCard>,
}

/// One parsed file.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ComboFile {
    /// The file's own `timestamp`, verbatim.
    ///
    /// **The honest "what we hold" line**, and the reason `combo_meta` stores it beside
    /// `checked_at`: the file rotates through the day, so the clock at fetch time says when we
    /// asked and this says which build we got.
    pub stamp: Option<String>,
    pub combos: Vec<Combo>,
    /// Variants the file held that produced nothing: not `OK`, not Commander-legal, no id, no
    /// bracket [`letter_of`] can read, or not one card it could identify. Counted rather than
    /// fatal — [`crate::ingest`]'s rule, for its reason.
    pub skipped: u64,
    /// Variants the file held, including the ones that produced nothing.
    pub seen: u64,
}

/// The letter a variant is stored under, or `None` for one that says nothing readable about brackets.
///
/// **Two shapes, told apart a variant at a time.** The file published today carries `bracketTag`.
/// Commander Spellbook's draft backend change (its pull request 1341, open on 2026-12-22) drops it
/// for `bracket`, `bracketVerdicts` and `bracketReasons`, and until every variant has been generated
/// again one file may hold both. A letter this build knows always wins.
///
/// The new shape is reduced **to a letter rather than stored**, because its names are not settled:
/// `comboFloor` stays the only place a combo becomes a bracket, and nothing past this function knows
/// there are two shapes.
///
/// * **`bracketReasons` first, and only the rules the combo itself triggers.** A rule that names
///   cards is about Game Changers, fast mana, extra turns or land denial printed on them, and the
///   estimate counts those cards in the deck itself. Of the rest, one that bars bracket 3 is
///   [`TAG_BARRED`]; any other, judgement calls included, says the combo does something and is
///   [`TAG_RELEVANT`], so that two pieces are still a 4; and no rule at all is [`TAG_HARMLESS`].
/// * **`bracket` where the reasons are missing, unreadable, or empty beside a number above 1.** That
///   last one is a variant upstream has not generated again: its migration fills `bracket` from the
///   letter (`R` 4, `S` and `P` 3, `O` and `C` 2, `E` 1) and leaves the reasons empty, so the number
///   gives the old reading back exactly. For a variant of the new rules it is coarser: a two-card
///   combo left to a judgement call is a 1 there, and reads as [`TAG_HARMLESS`].
///
/// `bracketVerdicts` is not read. It is the reasons summed up, cards included, and has nothing to
/// add. Neither is a rule's own name: what it bars is what this needs, and the list of rules can grow.
fn letter_of(raw: &RawVariant) -> Option<&'static str> {
    let known = raw
        .bracket_tag
        .as_deref()
        .and_then(|tag| BRACKET_TAGS.into_iter().find(|known| *known == tag));
    if known.is_some() {
        return known;
    }
    let reasons = raw
        .bracket_reasons
        .as_deref()
        .filter(|reasons| !(reasons.is_empty() && raw.bracket.is_some_and(|n| n > 1)));
    if let Some(reasons) = reasons {
        let of_the_combo = || {
            reasons.iter().filter(|r| {
                r.cards.is_empty() && !(r.not_allowed.is_empty() && r.judgement_call.is_empty())
            })
        };
        return Some(if of_the_combo().any(|r| r.not_allowed.contains(&3)) {
            TAG_BARRED
        } else if of_the_combo().next().is_some() {
            TAG_RELEVANT
        } else {
            TAG_HARMLESS
        });
    }
    match raw.bracket? {
        1 => Some(TAG_HARMLESS),
        2 | 3 => Some(TAG_RELEVANT),
        4 | 5 => Some(TAG_BARRED),
        _ => None,
    }
}

/// Reduce one raw variant, or say why it is not one this app stores.
///
/// Every `None` here is a `combo_meta.skipped`.
fn reduce(raw: RawVariant) -> Option<Combo> {
    // Only `OK` is a published combo; the rest of the enum is Spellbook's editorial pipeline.
    if raw.status.as_deref() != Some(STATUS_OK) {
        return None;
    }
    // The only format this feature is about. `Some(false)`, `None` and a shape that did not
    // deserialise all mean the same thing here: not something to show a Commander deck.
    if raw.legalities.as_ref().and_then(|l| l.commander) != Some(true) {
        return None;
    }
    let bracket_tag = letter_of(&raw)?.to_owned();
    let id = raw
        .id
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())?;

    let mut cards: Vec<ComboCard> = Vec::with_capacity(raw.uses.len());
    let mut unidentified: usize = 0;
    for u in raw.uses {
        let oracle_id = u
            .card
            .as_ref()
            .and_then(|c| c.oracle_id.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let Some(oracle_id) = oracle_id else {
            unidentified += 1;
            continue;
        };
        cards.push(ComboCard {
            oracle_id: oracle_id.to_owned(),
            name: u
                .card
                .as_ref()
                .and_then(|c| c.name.clone())
                .unwrap_or_default(),
            // A quantity below one is not a requirement anybody could meet, and the column is
            // read as "how many copies"; the file has never sent one, and clamping is cheaper
            // than a row nothing can satisfy.
            quantity: u.quantity.unwrap_or(1).max(1),
            must_be_commander: u.must_be_commander.unwrap_or(false),
        });
    }
    // Nothing could ever match a combo this app cannot identify a single card of, and a
    // `card_count` of 0 would sit in the table forever without ever reaching the match query's
    // join. Dropped, and counted.
    if cards.is_empty() {
        return None;
    }

    let card_count = cards
        .iter()
        .map(|c| c.oracle_id.as_str())
        .collect::<HashSet<_>>()
        .len() as i64;
    let produces = raw
        .produces
        .into_iter()
        .filter_map(|p| p.feature.and_then(|f| f.name))
        .map(|n| n.trim().to_owned())
        .filter(|n| !n.is_empty())
        .collect::<Vec<_>>()
        .join("\n");

    let template_count = (raw.requires.len() + unidentified) as i64;
    let requires = raw
        .requires
        .into_iter()
        .filter_map(|r| r.template.and_then(|t| t.name))
        .map(|n| n.trim().to_owned())
        .filter(|n| !n.is_empty())
        .collect::<Vec<_>>()
        .join("\n");

    Some(Combo {
        id,
        bracket_tag,
        card_count,
        template_count,
        identity: raw.identity.unwrap_or_default(),
        produces,
        requires,
        // **Verbatim, and untrimmed.** These are the only fields here whose *formatting* is
        // part of the value: `description`'s newlines are the numbered steps, and a trim would
        // be this crate concluding something about prose it is only carrying. `unwrap_or_default`
        // is what collapses an absent key and an empty string into the one storable answer —
        // see [`RawVariant`]. **None of the four may ever return `None` from this function**: a
        // combo with no prose is a combo, and skipping it would take its cards with it.
        description: raw.description.unwrap_or_default(),
        easy_prerequisites: raw.easy_prerequisites.unwrap_or_default(),
        notable_prerequisites: raw.notable_prerequisites.unwrap_or_default(),
        mana_needed: raw.mana_needed.unwrap_or_default(),
        popularity: raw.popularity,
        cards,
    })
}

// ---------------------------------------------------------------------------------------
// The streaming reader
// ---------------------------------------------------------------------------------------

/// Read `{ timestamp, version, variants: [ … ] }` from `body`, reducing every variant as it
/// arrives and returning the file's own `timestamp`.
///
/// What makes it *streaming* is [`Variants`] below: `next_element` decodes one variant, [`reduce`]
/// keeps the handful of scalars it wants, and the raw variant — image URLs, description, notes,
/// prices and all — is dropped before the next is read. Nothing but the reduced list is alive
/// at the end.
///
/// Keys are walked in whatever order the document uses, and unknown keys are skipped with
/// `IgnoredAny`, which still *parses* their values but builds nothing from them.
pub fn read_file(body: &mut dyn Read) -> Result<ComboFile, ComboError> {
    let mut file = ComboFile::default();
    let mut de = serde_json::Deserializer::from_reader(std::io::BufReader::new(body));
    file.stamp = Document {
        sink: &mut |raw: RawVariant| {
            file.seen += 1;
            match reduce(raw) {
                Some(combo) => file.combos.push(combo),
                None => file.skipped += 1,
            }
        },
    }
    .deserialize(&mut de)?;
    Ok(file)
}

/// Reading the `variants` array as an object the caller pushes into — the sink
/// [`read_stream`] hands each chunk to.
///
/// Peak memory is one element plus the reduced list, and [`StreamRead::peak_buffer`] is how
/// a caller checks that claim. That is not diagnostics: the spike's first framer found
/// **63 elements in 610 MB** and grew its buffer to 609.82 MB without erroring, and a row
/// count cannot see that.
pub struct StreamRead {
    file: ComboFile,
    decoder: crate::feed::frame::Decoder,
    elements: crate::feed::frame::Elements,
    decoded: Vec<u8>,
    /// The document's own `timestamp` sits before `variants`, so it is scraped from the
    /// head rather than parsed structurally - the framer deliberately does not model the
    /// enclosing object.
    head: Vec<u8>,
}

impl StreamRead {
    pub fn new() -> Self {
        StreamRead {
            file: ComboFile::default(),
            decoder: crate::feed::frame::Decoder::new(),
            elements: crate::feed::frame::Elements::new(),
            decoded: Vec::new(),
            head: Vec::new(),
        }
    }

    /// The largest the element framer's buffer has ever been, in bytes.
    ///
    /// Measured at **2.01 MB against the real 610.2 MB document**, on a desktop. Anything
    /// approaching the document's own size means the framer has
    /// desynchronised and is silently accumulating rather than draining.
    pub fn peak_buffer(&self) -> usize {
        self.elements.peak_buffer()
    }

    /// Whether the bytes pushed so far arrived gzipped — `None` until two of them have.
    /// A caller counting what it receives against a size bound has to know which size it is
    /// counting: a browser hands over a `Content-Encoding: gzip` body already decompressed.
    pub fn is_gzip(&self) -> Option<bool> {
        self.decoder.is_gzip()
    }

    pub fn push(&mut self, chunk: &[u8]) -> Result<(), ComboError> {
        self.decoded.clear();
        self.decoder.push(chunk, &mut self.decoded)?;
        crate::feed::frame::take_head(&mut self.head, &self.decoded);
        let file = &mut self.file;
        // The framer's own refusal, lifted through `io::Error` into the `Io` variant this
        // enum already has: a buffer past `feed::frame::MAX_ELEMENT_BYTES` is the
        // desynchronisation `peak_buffer` can only report on afterwards.
        self.elements
            .push(&self.decoded, |el| take_element(file, el))
            .map_err(std::io::Error::from)?;
        Ok(())
    }

    pub fn finish(mut self) -> Result<ComboFile, ComboError> {
        self.decoded.clear();
        self.decoder.finish(&mut self.decoded)?;
        crate::feed::frame::take_head(&mut self.head, &self.decoded);
        {
            let file = &mut self.file;
            self.elements
                .push(&self.decoded, |el| take_element(file, el))
                .map_err(std::io::Error::from)?;
        }
        // **A body that ended inside `variants` is not the file**, however many whole
        // variants came before the cut — and every one the framer handed over was whole, so
        // nothing above has noticed. A real `.gz` cut short has already failed at the
        // decoder's trailer; a body the host decompressed for us (a browser, over
        // `Content-Encoding: gzip`) has no trailer left to fail at, and without this the
        // prefix would be promoted over the whole catalogue and stamped as today's file.
        if self.elements.cut_short() {
            return Err(cut_short(self.file.seen).into());
        }
        self.file.stamp = stamp_from_head(&self.head);
        Ok(self.file)
    }
}

/// What a [`StreamRead`] says of a body that ended before its `variants` array did.
fn cut_short(seen: u64) -> std::io::Error {
    std::io::Error::new(
        std::io::ErrorKind::UnexpectedEof,
        format!(
            "the combo file ended before its list of variants did, after {seen} of them; \
             keeping the previous ones"
        ),
    )
}

impl Default for StreamRead {
    fn default() -> Self {
        Self::new()
    }
}

/// Read `{ timestamp, version, variants: [ … ] }` from a stream of byte chunks.
///
/// This frames each element by brace depth and hands it whole to `from_slice`, which keeps
/// serde doing the part serde is good at.
///
/// Peak memory is one element plus the reduced list, the same as [`read_file`]'s.
pub fn read_stream(
    chunks: impl Iterator<Item = std::io::Result<Vec<u8>>>,
) -> Result<ComboFile, ComboError> {
    let mut sink = StreamRead::new();
    for chunk in chunks {
        sink.push(&chunk?)?;
    }
    sink.finish()
}

/// Reduce one framed element into `file`, counting it either way.
///
/// A variant that will not deserialise is `skipped`, not fatal - [`crate::ingest`]'s rule,
/// for its reason. Note that this is *more* forgiving than [`read_file`], where a variant
/// serde cannot read aborts the whole document with [`ComboError::Parse`].
fn take_element(file: &mut ComboFile, el: &[u8]) {
    file.seen += 1;
    match serde_json::from_slice::<RawVariant>(el) {
        Ok(raw) => match reduce(raw) {
            Some(combo) => file.combos.push(combo),
            None => file.skipped += 1,
        },
        Err(_) => file.skipped += 1,
    }
}

/// Pull the document's `"timestamp"` out of its first bytes.
///
/// A scrape and not a parse, because the enclosing object is never modelled: the framer
/// starts at the first `[`. `None` for a document that omits the key, which is what
/// [`read_file`] also produces - `ComboFile::stamp` is `Option<String>` precisely because
/// a file without one is a real state rather than an error.
fn stamp_from_head(head: &[u8]) -> Option<String> {
    crate::feed::frame::scrape_string(head, "timestamp")
}

struct Document<'a> {
    sink: &'a mut dyn FnMut(RawVariant),
}

impl<'de> DeserializeSeed<'de> for Document<'_> {
    /// The file's own `timestamp`, where it carries one.
    type Value = Option<String>;

    fn deserialize<D: serde::Deserializer<'de>>(
        self,
        deserializer: D,
    ) -> Result<Self::Value, D::Error> {
        deserializer.deserialize_map(self)
    }
}

impl<'de> Visitor<'de> for Document<'_> {
    type Value = Option<String>;

    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("a combo document with a `variants` array")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut stamp = None;
        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "timestamp" => stamp = map.next_value::<Option<String>>()?,
                // Reborrowed, not moved: this loop may see more keys after `variants`.
                "variants" => map.next_value_seed(Variants {
                    sink: &mut *self.sink,
                })?,
                _ => {
                    map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(stamp)
    }
}

/// The array, one element at a time.
struct Variants<'a> {
    sink: &'a mut dyn FnMut(RawVariant),
}

impl<'de> DeserializeSeed<'de> for Variants<'_> {
    type Value = ();

    fn deserialize<D: serde::Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
        deserializer.deserialize_seq(self)
    }
}

impl<'de> Visitor<'de> for Variants<'_> {
    type Value = ();

    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("an array of combo variants")
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
        while let Some(raw) = seq.next_element::<RawVariant>()? {
            (self.sink)(raw);
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------

#[derive(Debug, thiserror::Error)]
pub enum ComboError {
    #[error("could not reach Commander Spellbook: {0}")]
    Http(crate::platform::http::Error),
    #[error("Commander Spellbook answered {status}")]
    Status { status: u16 },
    /// The body is longer than [`MAX_FEED_BYTES`], declared or streamed.
    #[error("the combo file is larger than {MAX_FEED_BYTES} bytes; refusing it")]
    TooLarge,
    #[error("could not read the downloaded combo file: {0}")]
    Io(#[from] std::io::Error),
    #[error("the combo file could not be read as JSON: {0}")]
    Parse(#[from] serde_json::Error),
    #[error("could not store the combos: {0}")]
    Db(#[from] rusqlite::Error),
    /// The document parsed and held no combo this app could store. A gzipped error page, an
    /// empty `variants: []`, a schema change that renamed `status` or `legalities` — all land
    /// here, and none of them may replace a working combo table with nothing.
    ///
    /// **Refusing is what self-heals.** A swap here would promote an empty table *and* stamp
    /// the ETag in the same transaction, so the next weekly check would replay that ETag, be
    /// told 304, and keep an empty database forever with nothing in `error_log` to say why.
    #[error(
        "the combo file held no usable combos ({skipped} of {seen} variants skipped); \
         keeping the previous ones"
    )]
    Empty { skipped: u64, seen: u64 },
    /// More variants were skipped than kept — [`crate::feed::mostly_unusable`], and [`Empty`]'s
    /// larger sibling (issue #551). A healthy file skips 1.4 %.
    ///
    /// [`Empty`]: ComboError::Empty
    #[error(
        "the combo file held {kept} usable combos and {skipped} it could not use \
         ({seen} variants); keeping the previous ones"
    )]
    MostlySkipped { kept: u64, skipped: u64, seen: u64 },
}

impl ComboError {
    /// How the error log should classify this. A dead connection and a body that is not what it
    /// claimed to be must never be flattened into one word.
    pub fn kind(&self) -> crate::errors::Kind {
        use crate::errors::Kind;
        match self {
            ComboError::Http(e) if e.is_timeout() => Kind::Timeout,
            ComboError::Http(_) => Kind::Http,
            ComboError::Status { .. } => Kind::Http,
            ComboError::TooLarge => Kind::Http,
            ComboError::Io(_) => Kind::Io,
            ComboError::Db(_) => Kind::Io,
            ComboError::Parse(_) | ComboError::Empty { .. } | ComboError::MostlySkipped { .. } => {
                Kind::Parse
            }
        }
    }
}

// ---------------------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------------------

/// What one completed ingest did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ingested {
    pub combos: usize,
    pub cards: usize,
    pub skipped: u64,
    pub seen: u64,
}

/// Fill `combos_staging` / `combo_cards_staging` from `file` and promote them.
///
/// # A failed run leaves nothing half-built
///
/// Everything is written to the staging twins, which no reader can see, and promoted by one
/// rename transaction at the end — with the `combo_meta` row in that same transaction, which is
/// the contract: a watermark without its rows would 304 past an empty database forever, and
/// rows without their watermark would re-download a file the database already holds. A failure
/// partway leaves the previous combos exactly where they were and a committed staging table
/// that the next run's [`crate::schema::create_combo_staging`] drops before it writes a row.
///
/// # The connection is taken a batch at a time
///
/// [`crate::tags::ingest_gz`]'s discipline, and its reason: `db` is the shared write connection
/// and holding it for the length of an insert is what turns a reader's edit into a frozen
/// button. This is where the module parts company with [`crate::marketplace_feed::store`],
/// which writes the *live* table and therefore cannot commit in pieces.
///
/// # One body for every host
///
/// This is [`store_in_turns`] with no turn to take, run where it stands
/// (`platform::timer::unbroken`) — on a host with threads, the synchronous function it always
/// was, statement for statement.
pub fn store(
    db: &Mutex<Connection>,
    file: &ComboFile,
    etag: Option<&str>,
    fetched_at: i64,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Ingested, ComboError> {
    crate::platform::timer::unbroken(store_in_turns(
        db,
        file,
        etag,
        fetched_at,
        progress,
        &mut crate::platform::timer::NoTurn,
    ))
}

/// [`store`], **giving the host a turn in the gap after every batch**.
///
/// Each batch takes the write connection, commits and lets go; what it wrote is in the
/// staging twins, which no reader can see, and the live tables are the previous combos until
/// the swap. In that gap `turn` is awaited: handed a `platform::timer::Breather`, the engine
/// goes back to its event loop there on a budget of work, so a command a page sent is
/// answered — from the previous combos — before the next batch. On a host with one thread
/// nothing else could let it in: the first measured browser run answered nothing for 3.8 s of
/// this write (`docs/reference/light-app.md` §9.2). `tags::StreamTags::finish_in_turns` is the
/// same arrangement, one feed over.
///
/// **Nothing is held across a turn**: [`store_batch`] takes the connection and has let go
/// before it returns, and the swap is one scope with no `.await` in it —
/// `nothing_is_held_across_a_turn` is the compiler's word for it.
///
/// # What a command in a gap can and cannot do
///
/// * **A second refresh is refused**: the claim ([`RefreshGuard`]) is held by the refresh
///   this write belongs to, from before its request until after the swap.
/// * **A [`clear`] is not, and the swap that follows it stands.** The clear empties the live
///   tables and deletes the watermark; the staging twins are not its to touch; and the swap
///   then installs the file this run downloaded, with its watermark, in one transaction. That
///   is the right end state rather than a clear undone: the one press that reaches `clear` is
///   *discard and download again* — the page follows it with a forced refresh, and a launch
///   fetches the combos uninvited anyway — and a file fetched a moment ago is exactly what
///   that asks for. What the reader sees in between is the forced refresh refused as *already
///   being refreshed*, which is also true. It was already so natively, where the clear is
///   another thread's write between two batches;
///   `a_clear_taken_between_two_batches_is_followed_by_the_swap` holds it.
/// * **A cache clear is refused** (`reset::cache_clear_refusal`) for as long as the claim is
///   held, on every host.
pub async fn store_in_turns<P: FnMut(u64, u64) + ?Sized>(
    db: &Mutex<Connection>,
    file: &ComboFile,
    etag: Option<&str>,
    fetched_at: i64,
    progress: &mut P,
    turn: &mut impl crate::platform::timer::Turn,
) -> Result<Ingested, ComboError> {
    // Before a single staging table is created, so a refused file costs the database nothing
    // at all — not even a table to drop next time.
    if file.combos.is_empty() {
        return Err(ComboError::Empty {
            skipped: file.skipped,
            seen: file.seen,
        });
    }
    let kept = file.combos.len() as u64;
    if crate::feed::mostly_unusable(kept, file.skipped) {
        return Err(ComboError::MostlySkipped {
            kept,
            skipped: file.skipped,
            seen: file.seen,
        });
    }

    {
        let conn = crate::db::lock_background(db);
        crate::schema::create_combo_staging(&conn)?;
    }

    let total = file.combos.len() as u64;
    let mut written = 0u64;
    let mut cards_written = 0usize;
    progress(0, total);

    for chunk in file.combos.chunks(BATCH) {
        cards_written += store_batch(db, chunk)?;
        written += chunk.len() as u64;
        progress(written, total);
        turn.take().await;
    }

    {
        let mut conn = crate::db::lock_background(db);
        let tx = conn.transaction()?;
        crate::schema::swap_combo_staging(&tx)?;
        tx.execute(
            "INSERT INTO combo_meta
                (id, etag, stamp, fetched_at, checked_at, combo_count, skipped)
             VALUES (1, ?1, ?2, ?3, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
                etag = excluded.etag,
                stamp = excluded.stamp,
                fetched_at = excluded.fetched_at,
                checked_at = excluded.checked_at,
                combo_count = excluded.combo_count,
                skipped = excluded.skipped",
            // `?3` twice: an ingest is also a check, and the two stamps only come apart when a
            // later run is told 304.
            params![
                etag,
                file.stamp,
                fetched_at,
                file.combos.len() as i64,
                file.skipped as i64
            ],
        )?;
        tx.commit()?;
    }

    Ok(Ingested {
        combos: file.combos.len(),
        cards: cards_written,
        skipped: file.skipped,
        seen: file.seen,
    })
}

/// One batch of [`store_in_turns`]: these variants and their cards into the staging twins,
/// in one transaction, then let go of the connection. Answers how many card rows it wrote.
fn store_batch(db: &Mutex<Connection>, chunk: &[Combo]) -> Result<usize, ComboError> {
    let mut cards_written = 0usize;
    let mut conn = crate::db::lock_background(db);
    let tx = conn.transaction()?;
    {
        // **Every column named, and that is the whole of the defence.** The four prose
        // columns were added to `combos` and `combos_staging` after this statement was
        // first written, and `INSERT INTO t VALUES (…)` binds by *position* — so a column
        // list is what makes the schema's order and this statement's order two separate
        // facts rather than one silent dependency. `TEXT NOT NULL DEFAULT ''` on the
        // schema side and a named column here means a rung that inserts one of them
        // somewhere else in the table cannot quietly file a description under `identity`.
        let mut combo = tx.prepare_cached(
            "INSERT INTO combos_staging
                (id, bracket_tag, card_count, template_count, identity, produces,
                 popularity, description, easy_prerequisites, notable_prerequisites,
                 mana_needed, requires)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        )?;
        let mut card = tx.prepare_cached(
            "INSERT INTO combo_cards_staging
                (combo_id, oracle_id, name, quantity, must_be_commander)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;
        for c in chunk {
            combo.execute(params![
                c.id,
                c.bracket_tag,
                c.card_count,
                c.template_count,
                c.identity,
                c.produces,
                c.popularity,
                c.description,
                c.easy_prerequisites,
                c.notable_prerequisites,
                c.mana_needed,
                c.requires
            ])?;
            // **In the file's order, and that is load-bearing**: `combo_cards` has no
            // ordinal column, so insert order is rowid order and rowid order is what
            // `combos_for_cards` reads the names back in. A rename carries rowids, so the
            // swap preserves it.
            for u in &c.cards {
                card.execute(params![
                    c.id,
                    u.oracle_id,
                    u.name,
                    u.quantity,
                    u.must_be_commander
                ])?;
                cards_written += 1;
            }
        }
    }
    tx.commit()?;
    drop(conn);
    stand_aside();
    Ok(cards_written)
}

/// Decompress a downloaded `variants.json.gz`, reduce it, and replace the stored combos.
///
/// The blocking half of a refresh, and the reason the two halves are separate functions: the
/// parse is seconds of CPU over 639 MB of decompressed JSON and the write is a lock this app is
/// careful with, so neither belongs on the async runtime and neither may hold the other's
/// resource.
pub fn ingest_gz(
    db: &Mutex<Connection>,
    gz_path: &Path,
    etag: Option<&str>,
    fetched_at: i64,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Ingested, ComboError> {
    use std::io::Read as _;

    // Opened before the database is touched: a missing or unreadable path must not cost the
    // caller the staging tables it was about to fill.
    let mut handle = crate::platform::files::open(gz_path)?;
    let chunks = std::iter::from_fn(move || {
        let mut buf = vec![0u8; 64 * 1024];
        match handle.read(&mut buf) {
            Ok(0) => None,
            Ok(n) => {
                buf.truncate(n);
                Some(Ok(buf))
            }
            Err(e) => Some(Err(e)),
        }
    });
    ingest_stream(db, chunks, etag, fetched_at, progress)
}

/// Ingest the combo feed from a stream of byte chunks.
///
/// **The parse finishes before the write begins.** What it keeps is small - an id, a letter,
/// a colour string, the feature names and two or three card rows per variant - and holding
/// it costs a fraction of what the file would if any of it were read twice.
pub fn ingest_stream(
    db: &Mutex<Connection>,
    chunks: impl Iterator<Item = std::io::Result<Vec<u8>>>,
    etag: Option<&str>,
    fetched_at: i64,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Ingested, ComboError> {
    let file = read_stream(chunks)?;
    store(db, &file, etag, fetched_at, progress)
}

/// Throw away every combo this database holds, watermark included.
///
/// **The `combo_meta` row is deleted rather than blanked.** No row is the never-ingested state
/// this whole module is already written against, and it is the state every reader of that table
/// already handles: [`read_status`] answers it with two zeros, three nulls and `stale: true`,
/// [`due_at_startup`] reads it as due, and [`mark_checked`] deliberately writes nothing over it.
/// A row with its columns nulled would be a fourth state, indistinguishable at a glance from the
/// three and handled by none of them.
///
/// **`combo_cards` is emptied by its own statement even though `combo_id` CASCADEs**, and the
/// child goes first. `PRAGMA foreign_keys` is per-connection and nothing about this signature
/// says who set it on the connection handed in — so leaning on the cascade would be a clear that
/// works or leaves a table of orphans depending on a setting made somewhere else entirely.
/// Spelled this way the order is right whichever way that pragma happens to be.
///
/// One transaction, because a clear that emptied `combos` and then failed would leave a
/// watermark describing rows that are gone. That is precisely the state [`conditional_etag`]
/// exists to survive, and there is no reason to manufacture it here.
///
/// **What makes the clear honest is [`conditional_etag`], not this function.** The stored ETag
/// is gone with the row, but even if it were not, that helper asks whether there are *rows*
/// before replaying one — so a cleared database really re-downloads rather than being told 304
/// into staying empty. The caller is expected to follow this with a forced refresh.
///
/// **A clear that lands while a refresh is writing does not stop it**, on any host: it empties
/// the live tables, the refresh's staging twins are not its to touch, and the swap that
/// follows installs the new file with its watermark. [`store_in_turns`] has why that is the
/// right end.
///
/// Takes a `&Connection` and not a [`State`], so the rule can be asserted against
/// [`crate::schema::memory_pair`] with no state built — the split every other helper here uses.
pub fn clear_combos(conn: &Connection) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM combo_cards", [])?;
    tx.execute("DELETE FROM combos", [])?;
    tx.execute("DELETE FROM combo_meta", [])?;
    tx.commit()
}

/// Clear the combos and answer what is left, on a connection the caller already holds.
///
/// [`combos_clear`] runs it on the blocking pool under the write lock. The work is
/// [`clear_combos`] above; what this adds is the answer.
///
/// It answers a [`ComboStatus`] rather than nothing because the page that pressed this would
/// otherwise have to ask a second time to learn what it did — and the answer is always
/// [`status_of`]'s never-ingested one: two zeros, three nulls and `stale: true`.
pub fn clear(conn: &Connection) -> Result<ComboStatus, String> {
    clear_combos(conn).map_err(|e| format!("could not clear the combos: {e}"))?;
    let now = conn
        .query_row("SELECT unixepoch()", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0);
    Ok(read_status(conn, now))
}

/// Write a failed refresh to `error_log`, best-effort.
///
/// **`Source::Database` is the closest source this schema has, and it is not a good fit** —
/// these are HTTP failures against `json.commanderspellbook.com`, which is not this app's own
/// SQLite. [`crate::marketplace_feed`] borrows the same one for the same reason: a source of
/// its own would need a CHECK rebuild on `error_log`, a variant in [`crate::errors::Source`]
/// and an arm in the frontend's total `SOURCE_LABEL` map. The `operation` carries the feed's
/// name instead — that field is free text precisely so a new call site can report a failure
/// without a migration first.
fn note_failure(db: &Mutex<Connection>, err: &ComboError) {
    // Skipped rather than waited for if the connection is busy: this describes a failure that
    // has already happened, on a path that is already returning an error.
    if let Some(conn) = crate::db::lock_for(db, crate::db::WRITE_LOCK_WAIT) {
        crate::errors::record(
            &conn,
            crate::errors::Source::Database,
            "combos",
            err.kind(),
            &err.to_string(),
            Some(FEED_URL),
        );
    }
}

// ---------------------------------------------------------------------------------------
// The network
// ---------------------------------------------------------------------------------------

/// The HTTP client Commander Spellbook is talked to with.
///
/// **Deliberately not [`crate::scryfall::Client`]** — see the module header. The user agent is
/// shared because it is accurate here too: it names this app, its version and its repository,
/// which is what a public bulk endpoint is owed.
fn client() -> &'static http::Client {
    static CLIENT: OnceLock<http::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        http::Client::new(&http::Config {
            user_agent: crate::scryfall::USER_AGENT,
            connect_timeout: Some(CONNECT_TIMEOUT),
            read_timeout: Some(READ_TIMEOUT),
        })
    })
}

/// What one conditional GET produced.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fetch {
    /// A 304: the file we already hold is still the current one, and it cost zero bytes.
    NotModified,
    /// A body, on disk at the destination, with whatever ETag came with it.
    Fetched { etag: Option<String> },
}

/// Stream the combo file to `dest`, reporting `(done, total)` as it goes.
///
/// To a file and not into memory, for [`crate::sync`]'s reason: the parse wants a `Read` and
/// a response is only ever an async stream, so the choice is a temp file or 27.5 MB of `Vec<u8>`
/// held while a second copy of it is decompressed. `total` is `0` when the host declares no
/// `Content-Length`, which is a progress bar with no denominator rather than an error.
///
/// **A refusal leaves nothing at `dest`** — including a size refusal that trips mid-stream,
/// where the partial is deleted before returning. There is no resume here, and a half-written
/// body would only fail to decompress next time.
pub async fn download(
    url: &str,
    dest: &Path,
    if_none_match: Option<&str>,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<Fetch, ComboError> {
    download_capped(url, dest, if_none_match, MAX_FEED_BYTES, progress).await
}

/// [`download`] with the bound handed in, which is the seam the size-guard tests drive.
async fn download_capped(
    url: &str,
    dest: &Path,
    if_none_match: Option<&str>,
    max_bytes: u64,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<Fetch, ComboError> {
    let mut req = client().get(url);
    if let Some(etag) = if_none_match {
        req = req.header("If-None-Match", etag);
    }
    let resp = req.send().await.map_err(ComboError::Http)?;
    let status = resp.status();
    // The common case once a database has the file, and it costs zero bytes. Checked before the
    // success range, because 304 is not in it.
    if status == 304 {
        return Ok(Fetch::NotModified);
    }
    if !(200..300).contains(&status) {
        return Err(ComboError::Status { status });
    }
    let etag = resp.header("etag").map(str::to_owned);

    // The cheap check first: a declared length past the bound is refused before a byte of body
    // is read. It is a claim, though, and a chunked response makes none — so the streamed total
    // below is the one that actually holds.
    let total = resp.content_length().unwrap_or(0);
    if total > max_bytes {
        return Err(ComboError::TooLarge);
    }

    if let Some(parent) = dest.parent() {
        aio::create_dir_all(parent).await?;
    }
    let mut file = aio::Writer::create(dest).await?;
    let mut done = 0u64;
    let mut last_emit = 0u64;
    let mut body = resp.into_body();
    progress(0, total);
    while let Some(chunk) = body.chunk().await {
        let chunk = chunk.map_err(ComboError::Http)?;
        done += chunk.len() as u64;
        if done > max_bytes {
            // Closed before it is removed: Windows refuses to delete a file that is still open.
            file.close();
            let _ = aio::remove(dest).await;
            return Err(ComboError::TooLarge);
        }
        file.write_all(&chunk).await?;
        if done.saturating_sub(last_emit) >= PROGRESS_EMIT_BYTES || done >= total {
            last_emit = done;
            progress(done, total.max(done));
        }
    }
    file.flush().await?;
    Ok(Fetch::Fetched { etag })
}

/// Where the file is downloaded to. Beside the bulk file's and the price feeds' `tmp/`, and
/// deleted either way.
fn temp_path(state: &State) -> PathBuf {
    state
        .data_dir
        .join("tmp")
        .join("spellbook-variants.json.gz")
}

// ---------------------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------------------

/// What the UI needs to say whether this app has combo data and how old it is.
///
/// Serialised `camelCase` to the shape `packages/ui/lib/ipc.ts` mirrors by hand.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ComboStatus {
    /// Combos stored.
    pub combos: i64,
    /// **Distinct cards** those combos name, not card rows: a card in three combos is one card.
    pub cards: i64,
    /// The file's own `timestamp` for the rows we hold, verbatim. `None` on a database that has
    /// never ingested — and, separately, on a file that carried none.
    pub stamp: Option<String>,
    /// Unix seconds when rows last changed. **`None` is "never ingested"**, which is a
    /// different state from a check that found nothing, and the one that means the bracket
    /// estimate is reading three signals instead of four.
    pub fetched_at: Option<i64>,
    /// Unix seconds: when Spellbook was last **asked**. Moves on a 304, where `fetchedAt` does
    /// not — so the two coming apart is the ordinary state of an up-to-date database, not a
    /// fault.
    pub checked_at: Option<i64>,
    /// Checked longer ago than [`REFRESH_INTERVAL_SECS`], or never ingested at all.
    pub stale: bool,
}

/// The stored watermark: which file the rows came from, and when we last asked.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct ComboMeta {
    etag: Option<String>,
    stamp: Option<String>,
    fetched_at: Option<i64>,
    checked_at: Option<i64>,
}

fn read_meta(conn: &Connection) -> Option<ComboMeta> {
    conn.query_row(
        "SELECT etag, stamp, fetched_at, checked_at FROM combo_meta WHERE id = 1",
        [],
        |r| {
            Ok(ComboMeta {
                etag: r.get(0)?,
                stamp: r.get(1)?,
                fetched_at: r.get(2)?,
                checked_at: r.get(3)?,
            })
        },
    )
    .optional()
    .ok()
    .flatten()
}

/// Are there combos to read? The second half of the ETag decision.
///
/// `tags::closure_is_populated`'s rule, for its reason: metadata can outlive the rows it
/// describes, and replaying an `If-None-Match` for a file whose rows are gone earns a 304 that
/// no amount of refreshing can get past.
fn is_populated(conn: &Connection) -> bool {
    conn.query_row("SELECT EXISTS(SELECT 1 FROM combos)", [], |r| {
        r.get::<_, i64>(0)
    })
    .map(|n| n == 1)
    .unwrap_or(false)
}

/// Has this file earned another look? **`checked_at`, not `fetched_at`** — a 304 means the rows
/// are current, and asking again tomorrow because they were *built* a week ago would spend a
/// request per launch to learn nothing. Never checked is stale by definition, and a stamp in
/// the future (a clock that moved) counts as stale rather than underflowing.
pub fn is_stale(checked_at: Option<i64>, now: i64) -> bool {
    match checked_at {
        None => true,
        Some(at) => at > now || now - at >= REFRESH_INTERVAL_SECS,
    }
}

/// The combo database's state, read from a connection the caller already holds.
///
/// **Both counts come from the tables and neither from `combo_meta.combo_count`**, deliberately:
/// a watermark can outlive the rows it describes — that is the whole reason [`is_populated`]
/// exists one function up — and a status that read the meta row would report a full database
/// over two empty tables. The cost is an index scan of `combos`' primary key and one of
/// `idx_combo_cards_oracle`; both are answered on the read-only connection, off the IPC thread.
pub fn read_status(conn: &Connection, now: i64) -> ComboStatus {
    let meta = read_meta(conn);
    // A count that cannot be read is reported as zero rather than failing the call: this is the
    // answer a settings panel and a bracket advisory draw their copy from, and there is nothing
    // useful either could do with an error that it does not already do with a zero.
    let combos = conn
        .query_row("SELECT count(*) FROM combos", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0);
    let cards = conn
        .query_row(
            "SELECT count(DISTINCT oracle_id) FROM combo_cards",
            [],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0);
    ComboStatus {
        combos,
        cards,
        stamp: meta.as_ref().and_then(|m| m.stamp.clone()),
        fetched_at: meta.as_ref().and_then(|m| m.fetched_at),
        checked_at: meta.as_ref().and_then(|m| m.checked_at),
        stale: is_stale(meta.as_ref().and_then(|m| m.checked_at), now),
    }
}

/// [`read_status`] over the read-only connection, with the clock read off that connection.
pub fn status_of(state: &State) -> ComboStatus {
    let conn = state.lock_db_read();
    let now = conn
        .query_row("SELECT unixepoch()", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0);
    read_status(&conn, now)
}

/// Seconds since the Unix epoch. A clock before 1970 reads as 0, which makes the combo
/// database stale — [`crate::sync`]'s choice, for its reason.
fn unix_now() -> i64 {
    crate::platform::clock::now_secs()
}

// ---------------------------------------------------------------------------------------
// The match
// ---------------------------------------------------------------------------------------

/// One combo a deck holds every named card of.
///
/// Serialised `camelCase` to the shape `packages/ui/lib/ipc.ts` mirrors by hand.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(Deserialize))]
#[serde(rename_all = "camelCase")]
pub struct DeckCombo {
    pub id: String,
    /// One of [`BRACKET_TAGS`].
    pub bracket_tag: String,
    /// Card names, the file's order.
    pub cards: Vec<String>,
    /// Templates the combo also needs ("a creature with flying") — unresolvable here. `0` is a
    /// combo the deck definitely has.
    pub template_count: i64,
    /// What it does — feature names, one per line.
    pub produces: String,
    pub popularity: Option<i64>,
}

/// **Start from the deck, never from `combos`.** `idx_combo_cards_oracle` is the index this
/// turns on: the deck's distinct oracle ids are a hundred-odd values, each a point lookup into
/// that index, and `hit` is therefore built out of the few hundred combo rows those cards
/// appear in rather than out of the whole catalogue. Reversing it — scanning `combos` and
/// asking whether the deck holds each — is a scan of every combo Spellbook has ever published,
/// per deck, per keystroke.
///
/// `{holes}` is a placeholder per card id. **Never interpolated values**: the ids come off the
/// wire.
const MATCH_SQL: &str = "
WITH deck(oracle_id) AS (SELECT DISTINCT oracle_id FROM cards
                          WHERE id IN ({holes}) AND oracle_id IS NOT NULL),
     hit AS (SELECT cc.combo_id, count(DISTINCT cc.oracle_id) AS have
               FROM combo_cards cc JOIN deck d ON d.oracle_id = cc.oracle_id
              GROUP BY cc.combo_id)
SELECT c.id, c.bracket_tag, c.template_count, c.produces, c.popularity
  FROM hit h JOIN combos c ON c.id = h.combo_id
 WHERE h.have = c.card_count
 ORDER BY c.template_count, c.popularity DESC, c.id";

/// Every combo whose named cards are all in `card_ids`.
///
/// The `ORDER BY` is this app's and not the query's contract: fully-checkable combos first (a
/// `template_count` of 0 is a combo the deck definitely has), then most-played, then the id so
/// two runs over one deck cannot answer in two different orders. SQLite sorts NULLs first, so
/// `popularity DESC` puts an unranked combo last, which is where it belongs.
///
/// A deck with no combos, and a database that has never ingested, both answer `[]`. The
/// difference between them is [`ComboStatus::fetched_at`]'s to tell, because a caller that
/// cannot tell "no combos" from "no data" will say the wrong one of the two.
pub fn match_combos(conn: &Connection, card_ids: &[String]) -> Result<Vec<DeckCombo>, String> {
    // Trimmed and deduplicated before the cap is applied: a caller sending one card twice has
    // not asked about two cards, and refusing it would be refusing a deck over a list.
    let mut wanted: Vec<&str> = Vec::with_capacity(card_ids.len());
    let mut seen: HashSet<&str> = HashSet::new();
    for id in card_ids {
        let id = id.trim();
        if !id.is_empty() && seen.insert(id) {
            wanted.push(id);
        }
    }
    if wanted.is_empty() {
        return Ok(Vec::new());
    }
    if wanted.len() > MAX_CARD_IDS {
        return Err(TOO_MANY_CARDS.to_owned());
    }

    let holes = vec!["?"; wanted.len()].join(",");
    let mut stmt = conn
        .prepare_cached(&MATCH_SQL.replace("{holes}", &holes))
        .map_err(|e| format!("could not look for combos: {e}"))?;
    let matched: Vec<(String, String, i64, String, Option<i64>)> = stmt
        .query_map(params_from_iter(wanted.iter()), |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .and_then(|rows| rows.collect())
        .map_err(|e| format!("could not look for combos: {e}"))?;

    // The names, per matched combo. A second statement rather than a join, because a join would
    // multiply every combo row by its cards and the caller wants one entry per combo with its
    // names in order — and the number of matched combos is small enough that a prepared lookup
    // per combo over `idx_combo_cards_combo` is cheaper than the fold would be.
    //
    // **`ORDER BY rowid` is the file's order**: `combo_cards` carries no ordinal column, the
    // ingest inserts in the order the file listed, and a staging swap is a rename, which keeps
    // rowids.
    let mut out = Vec::with_capacity(matched.len());
    for (id, bracket_tag, template_count, produces, popularity) in matched {
        let cards = combo_card_names(conn, &id)?;
        out.push(DeckCombo {
            id,
            bracket_tag,
            cards,
            template_count,
            produces,
            popularity,
        });
    }
    Ok(out)
}

// ---------------------------------------------------------------------------------------
// One card's combos
// ---------------------------------------------------------------------------------------

/// The largest page [`card_combos`] will hand back, however much was asked for.
///
/// **A ceiling on one answer, not a ceiling on the question** — [`CardCombosPage::total`] says
/// how many there really are and the caller pages through them. 100 because the dialog asks for
/// 25 and a bound that is not comfortably above what the only caller wants is a bound that will
/// be raised by the next feature rather than thought about; and because the expensive part of
/// this call is the two passes over the hit set rather than the page, so a page four times too
/// big costs a fraction of what the counts already cost. The worst card in the catalogue —
/// Ashnod's Altar, 6 044 combos — is 61 pages of 100 and 242 of 25.
pub const MAX_PAGE: i64 = 100;

/// One card a combo names, with everything a panel needs to draw it.
///
/// Serialised `camelCase` to the shape `packages/ui/lib/ipc.ts` mirrors by hand.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ComboPiece {
    pub oracle_id: String,
    /// **`combo_cards.name` — the feed's spelling, and deliberately not the corpus's.** A
    /// combo can name a card this database has never synced (a brand-new set, a
    /// language-limited corpus, a card Scryfall renamed), and the row that answers *which* card
    /// has to stay readable when the id stops resolving. That is the same argument every user
    /// table in this schema makes for denormalising a printing's name.
    pub name: String,
    pub quantity: i64,
    pub must_be_commander: bool,
    /// The printing this app draws the card as: **[`crate::deck_tokens`]' tie-break, verbatim.**
    ///
    /// `None` when no `cards` row carries this oracle id, which is a supported state and not an
    /// error — see [`Self::name`]. A piece in that state still carries its name, its quantity
    /// and its [`owned`](Self::owned) count, because none of those came from `cards`.
    pub card_id: Option<String>,
    /// Copies of this card the reader owns, across **every printing and every finish**.
    ///
    /// `0` is an answer rather than a gap: this panel exists to tell a reader which of a
    /// combo's pieces they are missing, and a blank where the zero belongs is the same
    /// rendering as "we did not look".
    pub owned: i64,
}

/// One combo that names the card being asked about.
///
/// **Not [`DeckCombo`], and the difference is the question.** That one answers *which combos
/// does this deck completely hold* and carries the card **names** because that is all a
/// one-line bracket advisory needs. This answers *which combos name this card at all*, makes
/// no claim about the other pieces, and therefore has to say what each of them is and whether
/// the reader has it.
///
/// Serialised `camelCase` to the shape `packages/ui/lib/ipc.ts` mirrors by hand.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CardCombo {
    pub id: String,
    /// One of [`BRACKET_TAGS`].
    pub bracket_tag: String,
    /// Distinct oracle ids the combo names — the same stored count the size filter matches on.
    pub card_count: i64,
    /// Templates it also needs ("a creature with flying"), which this app cannot resolve to a
    /// card and therefore never counts as held. `0` is a combo whose every piece is nameable.
    pub template_count: i64,
    pub identity: String,
    /// What it does — feature names, one per line.
    pub produces: String,
    /// The templates' names ("a creature with flying"), one per line. `""` where there are none.
    pub requires: String,
    /// How it is played — the numbered steps, `\n`-separated. `""` where the feed carries none.
    pub description: String,
    /// `""` where the feed carries none, which is the common case for all three of these.
    pub easy_prerequisites: String,
    pub notable_prerequisites: String,
    /// What it costs to run, the feed's mana-symbol spelling. `""` where the feed carries none.
    pub mana_needed: String,
    pub popularity: Option<i64>,
    /// Every card the combo names, **in the feed's order** — `combo_cards` rowid order, which
    /// is what [`match_combos`] reads its names in and what a reader comparing this against
    /// Spellbook's own page needs.
    pub pieces: Vec<ComboPiece>,
}

/// How many of this card's combos need exactly `cards` cards.
///
/// **Over the searched set and over neither facet**, so the size chips can say what each one
/// would show without a round trip per chip — and so a chip whose count is zero can be left off
/// the row entirely rather than offered and then answering nothing. It read *unfiltered* until
/// the search box landed, and the difference is [`CardCombosPage`]'s subject-versus-facet rule:
/// a chip counted over a set the search has already left behind offers a number pressing it
/// cannot produce.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ComboCountBucket {
    pub cards: i64,
    pub combos: i64,
}

/// One page of one card's combos, with the three counts the panel's chrome is drawn from.
///
/// **Three counts and not one, because they answer three questions and a panel that conflated
/// any two of them would lie about the other.** `total` is what the card is *in*; `matching` is
/// what the narrowings left; `owned_total` is how many of the set the reader could actually
/// assemble today — which is the number the "you own every piece of N of these" line is drawn
/// from, and it deliberately ignores the **size** filter so that narrowing to two-card combos
/// does not make that line change its meaning underneath the reader.
///
/// **The search is not one of those filters, and that is why it moves three of these four
/// numbers where the size chip moves one.** A needle is the reader changing the *subject* —
/// "only the combos with Thassa's Oracle in them" — and the chips and the owned toggle are
/// facets *of* a subject; a facet has to count what pressing it would yield. So `by_card_count`
/// and `owned_total` are taken over the searched set, and `total` alone stays the card's own
/// census, because "this card is in 6 044 combos" is a fact the search does not touch and the
/// one thing the panel can still say over a list of four. [`card_combos`] has the table.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CardCombosPage {
    /// Combos naming this oracle card. **No filters and no search** — the only number here
    /// a needle leaves alone.
    pub total: i64,
    /// After the search **and** `card_count` **and** `owned_only`.
    pub matching: i64,
    /// Of the **searched** set, those the reader owns every piece of — **no size filter**.
    pub owned_total: i64,
    /// Over the searched set, ascending, and only the sizes that occur.
    pub by_card_count: Vec<ComboCountBucket>,
    /// This page, `limit` long at most.
    pub combos: Vec<CardCombo>,
}

/// Every combo naming one oracle card, once each.
///
/// **Start from `combo_cards`, never from `combos`** — [`MATCH_SQL`]'s rule read the other way
/// round, and its reason: `idx_combo_cards_oracle` turns one oracle id into a point lookup,
/// where asking `combos` "does this one name the card" is a scan of the whole catalogue every
/// time the dialog opens.
///
/// **`DISTINCT`, and it costs about 3 ms of the 6 044 rows Ashnod's Altar produces.** A combo
/// may name the same card twice — a copy in the command zone and one in the library — so
/// without it that combo would be counted twice by the histogram and listed twice on the page.
/// Only the histogram's `GROUP BY` would have collapsed it anyway; spending the three
/// milliseconds is what keeps *one* definition of the hit set instead of one that is safe here
/// and a trap one statement over.
///
/// **This is the card's own census and nothing narrows it** — [`SEL_CTE`] is where a search
/// lands, and [`total_sql`] is the one statement that still counts *this*. Keeping the two
/// apart is what lets [`CardCombosPage::total`] go on answering "this card is in 6 044 combos"
/// while every other number on the page describes what the reader asked for.
///
/// **`?1` and not a bare `?`**, since [`SEL_CTE`] introduced a second parameter that has to
/// keep one index across four composed statements — see [`page_sql`].
const HIT_CTE: &str =
    "hit(combo_id) AS (SELECT DISTINCT combo_id FROM combo_cards WHERE oracle_id = ?1)";

/// The hit set narrowed by the reader's search: **the one place "which combos are we talking
/// about" is decided**, and what [`GRP_CTE`], [`counts_sql`] and [`page_sql`] all read.
///
/// A sibling of [`HIT_CTE`] rather than a clause inside it, because those two are different
/// questions and exactly one of them may narrow: `hit` is the card's census and `sel` is the
/// subject. Bolting the predicate onto the three statements separately was the other option
/// and is how a histogram, a page and an owned count come to disagree about a set nobody
/// changed.
///
/// # Any piece's name, the asked-about card included
///
/// The `EXISTS` walks **every** `combo_cards` row of the combo, so typing the asked-about
/// card's own name matches all of its combos. That is the rule that needs no explaining in the
/// UI: a reader looking at Ashnod's Altar and typing "ashnod" is not shown an empty list.
///
/// # `instr`, and why the wildcards cannot come off the wire
///
/// **`instr(lower(name), lower(?2)) > 0` rather than `LIKE`, and the reason is the fence rather
/// than the speed.** A `LIKE` needle has three metacharacters to neutralise — `%`, `_` and
/// whatever `ESCAPE` character is chosen to neutralise them — and getting that wrong is
/// *silent*: a reader typing `%` would match every combo and a reader typing `_` would match
/// every one-character difference, with nothing anywhere to say the search had stopped meaning
/// what they typed. `instr` has no pattern language at all, so there is nothing to escape and
/// no escaping to get wrong. This is `{holes}`' rule in [`pieces_sql`] read one layer up: the
/// safety comes from the shape of the statement, never from a sanitiser.
///
/// It costs nothing to prefer it. `LIKE '%x%'` cannot use an index either — the search is a
/// scan of the hit set's names whichever operator spells it — and SQLite's built-in `LIKE` is
/// ASCII-only for case folding, exactly as `lower()` is.
///
/// **Both sides are folded by the *same* function**, which is why the needle is lowered in SQL
/// and not in Rust: `str::to_lowercase` is Unicode-aware and SQLite's `lower()` is ASCII-only,
/// so folding the needle in Rust would make `Æ` and `æ` two different searches over a column
/// that holds neither folded. Measured at no cost — 58.3 ms against 59.2 ms for a needle
/// pre-lowered in Rust, median of 15 over the real corpus.
///
/// # `?6` is what the combo must produce
///
/// A JSON array of lower-cased words, `[]` for no filter: the combo stays only if **no** word is
/// missing from its `produces` text, so the words match in any order and across lines.
/// [`card_combos`] builds it; every statement that composes `sel` binds it.
///
/// # `?2 = ''` is *no search*
///
/// [`card_combos`] trims the needle and binds `''` for `None`, for a blank and for a string
/// that trims to one, so those three cases are one bound value and one code path rather than
/// three. The comparison short-circuits the `EXISTS` for every combo, which is what keeps an
/// unsearched read at the cost it had before this constant existed: [`counts_sql`] for Ashnod's
/// Altar measures **59.2 ms with `sel` in it and 59.0 ms without**, the two statements
/// interleaved in one run, median of 15.
const SEL_CTE: &str = "sel(combo_id) AS (
        SELECT h.combo_id
          FROM hit h
         WHERE (?2 = ''
                OR EXISTS (SELECT 1 FROM combo_cards s
                            WHERE s.combo_id = h.combo_id
                              AND instr(lower(s.name), lower(?2)) > 0))
           AND NOT EXISTS (SELECT 1 FROM json_each(?6) w
                             JOIN combos pc ON pc.id = h.combo_id
                            WHERE instr(lower(pc.produces), lower(w.value)) = 0))";

/// Which oracle cards the reader owns at least one copy of.
///
/// **The set form of [`crate::collection_source::copies_of_oracle`] under
/// [`Availability::Everything`](crate::collection_source::Availability::Everything)**, and it
/// is a fourth statement naming `collection_entries` by hand — the three that module's header
/// lists, plus this. It earns that the way they do, by asking a question no fragment there
/// answers: not *how many copies of this card*, correlated per row, but *the whole set of
/// cards the reader owns any of*, materialised once. The naive shape is the fragment in a
/// `NOT EXISTS` per candidate combo — ~21 000 correlated probes for the worst card, measured
/// at 1.3–2.5 s where this is 7 ms.
///
/// **`CROSS JOIN` rather than `JOIN`, and it is worth 65 ms.** Written as a plain join, SQLite
/// drove it from `cards` — a full scan of `idx_cards_collapse`, 117 606 rows, probing
/// `collection_entries` for each — and took 72.7 ms against a 276-row collection. `CROSS JOIN`
/// is SQLite's documented way to pin the outer loop, and pinning it to the *small* table takes
/// the same answer to 7.1 ms.
///
/// **`k.oracle_id IS NOT NULL` is a correctness fence and not tidiness.** The column is
/// nullable; one NULL in this set makes `p.oracle_id IN (SELECT …)` return NULL for every
/// unowned piece, and SQLite's `min()` *skips* NULLs — so a combo with one owned piece and one
/// unowned would answer `all_owned = 1`, reporting a combo the reader cannot assemble as one
/// they can. It is the empty-set trap this repo has already paid for once, one operator over.
///
/// **`e.quantity > 0` is redundant against a healthy database and is here anyway**, which is the
/// one guard in this statement that is *not* load-bearing today. A collection row cannot hold
/// zero copies: `set_quantity(id, 0)` deletes the row, the user ladder's v24 rung deleted every
/// stored zero, and the importer's `set` mode does the same — so `EXISTS` and `sum(quantity) > 0`
/// are the same question, which is exactly why `collection_source::owns_printing` is allowed to
/// be an `EXISTS` at all (`collection-folders.md`, *Zero quantity deletes the row*).
///
/// It is here because of what the *disagreement* looks like if that invariant is ever broken
/// somewhere else. `ComboPiece::owned` is `copies_of_oracle`, which sums; this decides the
/// `all_owned` the filter reads. Without the clause those two answer differently for a zero row,
/// and the panel prints *Not owned* on a piece line inside a combo it is simultaneously offering
/// under **I own every piece** — one screen contradicting itself about one card, with no error
/// anywhere. The Storybook fake reached that state on the first try, off a fixture written before
/// the zero-row rule changed. A guard that costs nothing on 276 rows is cheaper than an invariant
/// two modules have to keep agreeing about.
const OWNED_CTE: &str = "owned(oracle_id) AS (
        SELECT DISTINCT k.oracle_id
          FROM collection_entries e CROSS JOIN cards k ON k.id = e.card_id
         WHERE k.oracle_id IS NOT NULL AND e.quantity > 0)";

/// One row per **searched** combo, saying whether the reader owns **every** card it names.
///
/// `min()` over a 0/1 per piece is *all of them*, in one pass over the subject's cards, where
/// a `NOT EXISTS` per combo is a correlated probe per candidate. Requires [`OWNED_CTE`]'s
/// NULL fence to mean what it says — see there.
///
/// **It joins [`SEL_CTE`] and not [`HIT_CTE`], which is what makes `owned_total` narrow with
/// the search.** That is the design decision this whole shape turns on: the owned toggle and
/// the size chips are *facets of a subject*, and a facet's count has to predict what pressing
/// it yields — so once a reader has typed, "you own every piece of N of these" has to be N of
/// the ones they can see. `total` is the one number that stays put, because it answers a
/// different question that the search does not change.
///
/// **Ownership here is presence and not quantity**, which is [`match_combos`]' rule: that one
/// asks whether a deck *lists* each named card and never how many copies, and a combo needing
/// two Altars is not a combo the reader half-owns. `ComboPiece::owned` carries the count for a
/// reader who wants to judge that themselves.
const GRP_CTE: &str = "grp(combo_id, all_owned) AS (
        SELECT p.combo_id, min(p.oracle_id IN (SELECT oracle_id FROM owned))
          FROM combo_cards p JOIN sel h ON h.combo_id = p.combo_id
         GROUP BY p.combo_id)";

/// How many combos name this card at all — [`CardCombosPage::total`], and nothing else.
///
/// **A statement of its own, because it is the one number the search does not narrow.** It
/// used to be the sum of [`counts_sql`]'s rows, which was free while the histogram was over
/// the whole hit set; now that the histogram describes the *searched* set, a sum over it
/// answers a different question, and a search that matched nothing would have no rows to sum
/// at all — the case where the panel most needs to be able to say "this card is in 6 044
/// combos, none of them matching".
///
/// **It counts [`HIT_CTE`] rather than re-spelling it**, so "combos naming this card" is
/// written down once and this is literally the size of that set. A hand-typed
/// `count(DISTINCT combo_id) …` beside it would be a second definition to keep in step.
///
/// **What it costs, measured against the real corpus** (107 016 combos, 378 197 `combo_cards`
/// rows; `node:sqlite` over the dev pair, median of 15, warm): **0.02 ms** for an ordinary card
/// — 52 combos — and **11.1 ms** for Ashnod's Altar, the worst card in the catalogue at 6 044.
/// The whole of that is `idx_combo_cards_oracle` not being a covering index: the same count
/// without the `DISTINCT` is 0.14 ms, so what the 11 ms buys is 6 044 row lookups to fetch a
/// `combo_id` the index does not carry. A `(oracle_id, combo_id)` index would take it back to
/// nothing and would speed [`HIT_CTE`] up in every statement here; that is a `COMBO_INDEXES_SQL`
/// change, deliberately not made under a feature branch that only reads.
fn total_sql() -> String {
    format!("WITH {HIT_CTE} SELECT count(*) FROM hit")
}

/// The one pass that touches every combo in the **searched** set — and therefore the one that
/// answers three of [`CardCombosPage`]'s five numbers.
///
/// `by_card_count` is the rows; `owned_total` is the sum of the third column; and `matching` is
/// the same sums taken over the buckets the two facets keep. Splitting those into three
/// statements would be three scans of 6 044 rows to answer questions one scan already has in
/// hand, and — worse — three chances for the panel's chrome to disagree with itself about a set
/// that has not changed. **The page is the only other pass over the subject**, because it is the
/// only thing here that needs the rows rather than counts of them; [`total_sql`] is a fourth
/// statement over a *different* set, which is exactly why it is not folded in here.
///
/// **Every row of it moved under the search on the day the box was added**, and that is the
/// decision rather than a side effect. A text search is the reader changing the *subject* —
/// "I only care about combos with Thassa's Oracle in them" — where the size chips and the owned
/// toggle are facets *of* that subject. A facet's count has to predict what pressing it yields,
/// so the census has to be taken over the searched set or every chip on the row is a lie from
/// the first keystroke.
fn counts_sql() -> String {
    format!(
        "WITH {HIT_CTE},
              {SEL_CTE},
              {OWNED_CTE},
              {GRP_CTE}
         SELECT c.card_count, count(*), sum(g.all_owned)
           FROM grp g JOIN combos c ON c.id = g.combo_id
          GROUP BY c.card_count
          ORDER BY c.card_count"
    )
}

/// One page of combos, ordered and narrowed in SQL.
///
/// **`LIMIT`/`OFFSET` in the statement, never in Rust.** A dialog handed 6 044 rows — every
/// one of them carrying a description, a produces list and its own card rows — is the failure
/// this whole shape exists to avoid, and a `.take(25)` after the fact would have paid for all
/// of it first.
///
/// **The order is [`match_combos`]' own, one term different.** That one leads with
/// `template_count` because a deck asking *what have I got* wants the combos it can be sure of;
/// this leads with `card_count` because a reader asking *what does this card do* wants the
/// two-card combos before the five-card ones. Then `popularity DESC`, then the id so two runs
/// over one card cannot answer in two different orders. SQLite sorts NULLs first, so
/// `popularity DESC` already puts an unranked combo last — the same sentence [`match_combos`]
/// writes, and the reason neither needs a `NULLS LAST`.
///
/// **The size filter is `coalesce(?3, c.card_count)` rather than a clause that comes and goes.**
/// One SQL text, one bound parameter in one position, whichever way the caller asked: a filter
/// spliced in by a `format!` is a filter whose parameter index moves, and every `?` after it
/// moves with it.
///
/// **Every index is written out since the search landed, and that is that rule enforced rather
/// than restated.** `?2` lives inside [`SEL_CTE`], which is *ahead* of these `?`s in the text
/// and absent from neither branch — with bare `?`s, SQLite would number what follows by
/// position and the two branches would only agree by luck. Spelled `?1` oracle id, `?2` needle,
/// `?3` size, `?4` limit, `?5` offset, both branches and [`counts_sql`] bind the same list
/// prefix and a reordered `WITH` cannot silently renumber anything.
fn page_sql(owned_only: bool) -> String {
    // The columns, in the order `card_combos` reads them back by index.
    const COLUMNS: &str = "SELECT c.id, c.bracket_tag, c.card_count, c.template_count,
                                  c.identity, c.produces, c.description, c.easy_prerequisites,
                                  c.notable_prerequisites, c.mana_needed, c.popularity,
                                  c.requires";
    const TAIL: &str = "ORDER BY c.card_count, c.popularity DESC, c.id LIMIT ?4 OFFSET ?5";
    if owned_only {
        // `grp` is already one row per searched combo, so it stands in for `sel` here rather
        // than being joined beside it.
        format!(
            "WITH {HIT_CTE},
                  {SEL_CTE},
                  {OWNED_CTE},
                  {GRP_CTE}
             {COLUMNS}
               FROM grp g JOIN combos c ON c.id = g.combo_id
              WHERE g.all_owned = 1 AND c.card_count = coalesce(?3, c.card_count)
              {TAIL}"
        )
    } else {
        // **`sel` and not `hit`.** The page is a window onto the same subject the counts
        // describe, so a page still reading the unsearched hit set would list combos the
        // histogram above it had already stopped counting.
        format!(
            "WITH {HIT_CTE},
                  {SEL_CTE}
             {COLUMNS}
               FROM sel h JOIN combos c ON c.id = h.combo_id
              WHERE c.card_count = coalesce(?3, c.card_count)
              {TAIL}"
        )
    }
}

/// Every card of every combo on one page, in one statement.
///
/// **One statement over the page's ids, and the pieces are matched back to their combos by
/// id.** A statement per combo is 68 µs each — fine for 25 and 410 ms if anyone ever ran it
/// over a whole hit set — and matching back by *position* would quietly mis-file every piece
/// the moment a combo on the page turned out to have no rows at all.
///
/// **`ORDER BY p.rowid` is the feed's order**, [`store`]'s contract: `combo_cards` carries no
/// ordinal column, the ingest inserts in the order the file listed, and the staging swap is a
/// rename, which keeps rowids.
///
/// Two reads join the corpus to this, and neither is spelled twice:
///
/// * **The default printing is [`crate::deck_tokens`]' `newest_printing`, verbatim** —
///   `released_at DESC, set_code ASC, collector_number ASC, id ASC` over `cards` for the oracle
///   id. Verbatim on purpose: the art in this panel and the art of a token derived from the
///   same oracle card must not disagree about which printing *is* that card, and two orderings
///   that mean to be the same are two orderings that will not be. A `LEFT JOIN`, so a piece the
///   corpus has never synced answers `NULL` for the id rather than dropping the piece.
/// * **The owned count is [`crate::collection_source::copies_of_oracle`]** under
///   [`Availability::Everything`](crate::collection_source::Availability::Everything), which is
///   this crate's single definition of *copies of an oracle card*. **`Everything` and not
///   `ForDeck`, deliberately**: a locked folder is a drawer the app stops *offering* from, and
///   this panel is telling the reader a fact about their collection rather than offering to
///   move anything out of it. Narrowing here would report a card they own, and can see on the
///   Collection page, as one they do not.
///
/// `{holes}` is a placeholder per combo id. **Never interpolated values** — the ids come off
/// the wire, and `p` / `d` / `n` are the only aliases free to use: `copies_of_oracle` binds `e`
/// and `k` inside itself.
fn pieces_sql(conn: &Connection, holes: &str) -> String {
    format!(
        "SELECT p.combo_id, p.oracle_id, p.name, p.quantity, p.must_be_commander,
                {owned}, d.id
           FROM combo_cards p
           LEFT JOIN cards d ON d.id = {printing}
          WHERE p.combo_id IN ({holes})
          ORDER BY p.rowid",
        printing = newest_printing_sql("p.oracle_id"),
        owned = crate::collection_source::copies_of_oracle(
            conn,
            "p.oracle_id",
            crate::collection_source::Availability::Everything,
        ),
    )
}

/// Every combo that **names** one card, paged.
///
/// **The opposite question to [`match_combos`], and a second statement rather than a parameter
/// on the first.** That one asks *which combos does this deck completely hold* and answers only
/// the ones it does; this asks *which combos name this card at all* and makes no claim about
/// the rest of the pieces — which is the only question a reader looking at a single card can
/// be asking. Folding the two into one query would mean a `have = card_count` that is sometimes
/// applied and sometimes not, which is two queries wearing one name.
///
/// Four statements, in this order and for these reasons:
///
/// 1. [`total_sql`] — how many combos name the card at all, over [`HIT_CTE`] and no filters.
/// 2. [`counts_sql`] — the histogram over the *searched* set, and with it `owned_total` and
///    `matching`.
/// 3. [`page_sql`] — the rows, narrowed and ordered and `LIMIT`ed in SQL.
/// 4. [`pieces_sql`] — every card of the combos on that page, in one statement, folded back
///    per combo **by id**.
///
/// The last is skipped when the page is empty, because `IN ()` is not SQL. The first three run
/// unconditionally: an unknown oracle id costs one index probe that finds nothing, and deciding
/// to skip the page from a count derived by the statement before it is exactly the shape that
/// hides the bug where those two disagree. **The first runs even when there is no search**, for
/// that same reason: `total` computed one way with a needle and another way without it is two
/// definitions of one number, and the cheap path would be the one nothing exercises.
///
/// # What the search narrows, and what it does not
///
/// | field | over what set |
/// | --- | --- |
/// | `total` | combos naming this card, **no filters at all** |
/// | `by_card_count` | the search-filtered set |
/// | `owned_total` | the search-filtered set |
/// | `matching` | after the search **and** `card_count` **and** `owned_only` |
///
/// A text search is the reader changing the **subject** — "I only care about combos with
/// Thassa's Oracle in them" — where the size chips and the owned toggle are **facets** of that
/// subject. A facet's count has to predict what pressing it yields, so the census behind the
/// chips and behind "you own every piece of N of these" is taken over the searched set or both
/// are lies the moment anybody types. `total` stays the card's own census because it answers a
/// question the search does not change, and it is what lets the panel go on saying *this card
/// is in 6 044 combos* over a list showing four of them.
///
/// The needle is matched case-insensitively against **any** piece's `combo_cards.name`,
/// the asked-about card's own row included — see [`SEL_CTE`] for that rule, for why the
/// wildcards cannot come off the wire, and for what a blank one means.
///
/// **An unknown oracle id and a database that has never ingested answer the same empty page**,
/// which is [`match_combos`]' documented rule and holds here for its reason: the caller tells
/// those two apart from [`ComboStatus::fetched_at`], and a reader shown "this card is in no
/// combos" when the truth is "we have no combos at all" has been told something false.
#[allow(clippy::too_many_arguments)]
pub fn card_combos(
    conn: &Connection,
    oracle_id: &str,
    search: Option<&str>,
    produces: Option<&str>,
    card_count: Option<i64>,
    owned_only: bool,
    limit: i64,
    offset: i64,
) -> Result<CardCombosPage, String> {
    let oracle_id = oracle_id.trim();
    // **`None`, `Some("")` and a `Some` that trims to empty are one value and one code path.**
    // A text box that has been typed into and cleared sends a string the reader means nothing
    // by, and a caller that has no box at all sends nothing — folding both to `""` here is what
    // makes [`SEL_CTE`]'s `?2 = ''` the single spelling of *no search*, rather than a branch
    // that has to be taken identically in three composed statements.
    let needle = search
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("");
    // **What the combo produces, as a JSON array of lower-cased words** for `?6`: every word
    // must be found in the combo's `produces` text, in any order and across its lines, so
    // `"infinite mana"` finds a combo producing "Infinite mana" and one producing "Infinite
    // colorless mana". `[]` is no filter, and so are `None` and a blank string.
    let words: Vec<String> = produces
        .unwrap_or("")
        .split_whitespace()
        .map(str::to_lowercase)
        .collect();
    let words = serde_json::to_string(&words).map_err(|e| e.to_string())?;
    // Clamped rather than refused: every one of these is a number a page composed and none is
    // a reader's answer to anything, so a bound this app can meet quietly is worth more than a
    // sentence nobody will read. `limit` is clamped *up* as well — a `0` asked for by a page
    // that has not finished setting itself up is an empty list forever otherwise.
    let limit = limit.clamp(1, MAX_PAGE);
    let offset = offset.max(0);

    // **Before the histogram, and unfiltered by anything.** See the table above: this is the
    // only number the search leaves alone, and the only one a search that matched nothing still
    // has to be able to answer.
    let total: i64 = conn
        .prepare_cached(&total_sql())
        .and_then(|mut s| s.query_row(params![oracle_id], |r| r.get(0)))
        .map_err(|e| format!("could not look for this card's combos: {e}"))?;

    let mut counts = conn
        .prepare_cached(&counts_sql())
        .map_err(|e| format!("could not look for this card's combos: {e}"))?;
    let buckets: Vec<(i64, i64, i64)> = counts
        .query_map(
            params![oracle_id, needle, Option::<i64>::None, 0, 0, words],
            |r| {
                // `sum()` over a group is never NULL here — every group has a row and `all_owned`
                // is a 0 or a 1 — but a count read as an `Option` costs nothing and cannot panic a
                // reader's window over an arithmetic surprise.
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                ))
            },
        )
        .and_then(|rows| rows.collect())
        .map_err(|e| format!("could not look for this card's combos: {e}"))?;

    let owned_total: i64 = buckets.iter().map(|(_, _, owned)| owned).sum();
    // **The two facets, applied to the buckets rather than asked of the database again.** They
    // are the same two predicates the page statement carries, over a set the statement above has
    // already partitioned by exactly the column one of them tests — so another pass over 6 044
    // rows would spend 60 ms to arrive at a sum this loop takes in nanoseconds. The search is
    // *not* one of them and cannot be applied here: it is already in the set these buckets
    // describe.
    let matching: i64 = buckets
        .iter()
        .filter(|(cards, _, _)| card_count.is_none_or(|want| *cards == want))
        .map(|(_, n, owned)| if owned_only { owned } else { n })
        .sum();
    let by_card_count = buckets
        .iter()
        .map(|(cards, combos, _)| ComboCountBucket {
            cards: *cards,
            combos: *combos,
        })
        .collect();

    let mut page = conn
        .prepare_cached(&page_sql(owned_only))
        .map_err(|e| format!("could not look for this card's combos: {e}"))?;
    let mut combos: Vec<CardCombo> = page
        .query_map(
            params![oracle_id, needle, card_count, limit, offset, words],
            |r| {
                Ok(CardCombo {
                    id: r.get(0)?,
                    bracket_tag: r.get(1)?,
                    card_count: r.get(2)?,
                    template_count: r.get(3)?,
                    identity: r.get(4)?,
                    produces: r.get(5)?,
                    description: r.get(6)?,
                    easy_prerequisites: r.get(7)?,
                    notable_prerequisites: r.get(8)?,
                    mana_needed: r.get(9)?,
                    popularity: r.get(10)?,
                    requires: r.get(11)?,
                    pieces: Vec::new(),
                })
            },
        )
        .and_then(|rows| rows.collect())
        .map_err(|e| format!("could not look for this card's combos: {e}"))?;

    if !combos.is_empty() {
        // **By id, never by position.** The statement returns the page's cards in rowid order,
        // which is neither the page's order nor one row per combo, and a combo whose cards this
        // database somehow has none of contributes no rows at all — so anything that walked the
        // two lists in step would file the next combo's pieces under it.
        //
        // The index is keyed off `ids` rather than off `combos` for a plain borrow reason: the
        // fold below takes `combos` mutably, and a map holding `&str` into it could not still
        // be alive by then.
        let ids: Vec<String> = combos.iter().map(|c| c.id.clone()).collect();
        let where_to: HashMap<&str, usize> = ids
            .iter()
            .enumerate()
            .map(|(i, id)| (id.as_str(), i))
            .collect();
        let holes = vec!["?"; ids.len()].join(",");
        let mut stmt = conn
            .prepare_cached(&pieces_sql(conn, &holes))
            .map_err(|e| format!("could not read a combo's cards: {e}"))?;
        let rows: Vec<(String, ComboPiece)> = stmt
            .query_map(params_from_iter(ids.iter()), |r| {
                Ok((r.get(0)?, piece_at(r, 1)?))
            })
            .and_then(|rows| rows.collect())
            .map_err(|e| format!("could not read a combo's cards: {e}"))?;
        for (combo_id, piece) in rows {
            if let Some(i) = where_to.get(combo_id.as_str()) {
                combos[*i].pieces.push(piece);
            }
        }
    }

    Ok(CardCombosPage {
        total,
        matching,
        owned_total,
        by_card_count,
        combos,
    })
}

/// One combo whole, by its id: the page's own columns and [`pieces_sql`] for that one id, so it
/// answers exactly the [`CardCombo`] [`card_combos`] lists for it. `Ok(None)` for an id this
/// database does not hold.
pub fn combo_by_id(conn: &Connection, id: &str) -> Result<Option<CardCombo>, String> {
    let mut stmt = conn
        .prepare_cached(
            "SELECT c.id, c.bracket_tag, c.card_count, c.template_count,
                    c.identity, c.produces, c.description, c.easy_prerequisites,
                    c.notable_prerequisites, c.mana_needed, c.popularity,
                    c.requires
               FROM combos c WHERE c.id = ?1",
        )
        .map_err(|e| format!("could not read a combo: {e}"))?;
    let mut combo = match stmt
        .query_row(params![id], |r| {
            Ok(CardCombo {
                id: r.get(0)?,
                bracket_tag: r.get(1)?,
                card_count: r.get(2)?,
                template_count: r.get(3)?,
                identity: r.get(4)?,
                produces: r.get(5)?,
                description: r.get(6)?,
                easy_prerequisites: r.get(7)?,
                notable_prerequisites: r.get(8)?,
                mana_needed: r.get(9)?,
                popularity: r.get(10)?,
                requires: r.get(11)?,
                pieces: Vec::new(),
            })
        })
        .optional()
        .map_err(|e| format!("could not read a combo: {e}"))?
    {
        Some(c) => c,
        None => return Ok(None),
    };
    let mut stmt = conn
        .prepare_cached(&pieces_sql(conn, "?"))
        .map_err(|e| format!("could not read a combo's cards: {e}"))?;
    combo.pieces = stmt
        .query_map(params![id], |r| piece_at(r, 1))
        .and_then(|rows| rows.collect())
        .map_err(|e| format!("could not read a combo's cards: {e}"))?;
    Ok(Some(combo))
}

// ---------------------------------------------------------------------------------------
// One card away
// ---------------------------------------------------------------------------------------

/// One combo a deck or a collection holds, whole or all but one card.
///
/// Serialised `camelCase`. The short shape [`DeckCombo`] has, plus [`Self::missing`].
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HeldCombo {
    pub id: String,
    /// One of [`BRACKET_TAGS`].
    pub bracket_tag: String,
    /// Card names, the file's order.
    pub cards: Vec<String>,
    pub template_count: i64,
    pub produces: String,
    pub popularity: Option<i64>,
    /// The one card that is not held: its name, the printing this app draws it as and how many
    /// copies the reader owns. `None` for a combo that is held whole.
    pub missing: Option<ComboPiece>,
}

/// One page of [`HeldCombo`]s; `total` counts the whole filtered set, not the page.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HeldCombosPage {
    pub total: i64,
    pub combos: Vec<HeldCombo>,
}

/// The printing this app draws one oracle card as, as a scalar subquery over `oracle_col`.
///
/// **[`crate::deck_tokens`]' `newest_printing`, verbatim**, and written once: [`pieces_sql`], the
/// combos one card away and anything else that has to name "the" printing of an oracle card use
/// this, so two orderings that mean to be the same cannot drift. Binds the alias `n`.
pub(crate) fn newest_printing_sql(oracle_col: &str) -> String {
    format!(
        "(SELECT n.id FROM cards n WHERE n.oracle_id = {oracle_col}
           ORDER BY n.released_at DESC, n.set_code ASC, n.collector_number ASC, n.id ASC
           LIMIT 1)"
    )
}

/// The cards a held-combo statement starts from, and what its first parameters bind.
struct Held {
    /// A CTE defining [`Self::name`] over `oracle_id`.
    cte: String,
    name: &'static str,
    binds: Vec<String>,
}

impl Held {
    /// The distinct oracle ids of the given printings. A placeholder per id, never interpolated.
    fn deck(ids: Vec<String>) -> Held {
        let holes = vec!["?"; ids.len()].join(",");
        Held {
            cte: format!(
                "held(oracle_id) AS (SELECT DISTINCT oracle_id FROM cards
                                      WHERE id IN ({holes}) AND oracle_id IS NOT NULL)"
            ),
            name: "held",
            binds: ids,
        }
    }

    /// Every oracle card the reader owns any copy of ([`OWNED_CTE`]).
    fn collection() -> Held {
        Held {
            cte: OWNED_CTE.to_owned(),
            name: "owned",
            binds: Vec::new(),
        }
    }
}

/// One `combo_cards` row as a [`ComboPiece`], its six columns starting at `first`.
fn piece_at(r: &rusqlite::Row, first: usize) -> rusqlite::Result<ComboPiece> {
    Ok(ComboPiece {
        oracle_id: r.get(first)?,
        name: r.get(first + 1)?,
        quantity: r.get(first + 2)?,
        must_be_commander: r.get(first + 3)?,
        owned: r.get(first + 4)?,
        card_id: r.get(first + 5)?,
    })
}

/// A combo's card names in the file's order — `ORDER BY rowid`, [`match_combos`]' reasoning.
fn combo_card_names(conn: &Connection, combo_id: &str) -> Result<Vec<String>, String> {
    conn.prepare_cached("SELECT name FROM combo_cards WHERE combo_id = ?1 ORDER BY rowid")
        .and_then(|mut s| {
            s.query_map(params![combo_id], |r| r.get::<_, String>(0))
                .and_then(|rows| rows.collect())
        })
        .map_err(|e| format!("could not read a combo's cards: {e}"))
}

/// The combos `held` holds whole (`near` false) or all but one card of (`near` true), paged.
///
/// **[`MATCH_SQL`]'s shape, driven from the held set**: `hit` is `held CROSS JOIN combo_cards`
/// through `idx_combo_cards_oracle`, never a walk of `combo_cards` and never a scan of
/// `combos`. (Left to itself the planner walks all ~394 000 `combo_cards` rows for the `GROUP
/// BY`; the `CROSS JOIN` pins the outer loop to the small side, as [`OWNED_CTE`] does.)
///
/// For `near` the missing piece is **exactly one** `combo_cards` row: the first (by rowid) whose
/// oracle id is not held — the store keeps two rows for a card a combo names twice, and a join
/// would list that combo twice. It is narrowed by [`push_card_filters`] over an `EXISTS` on the
/// missing card's printings, so a card no `cards` row resolves leaves its combo out, and `format`
/// and `identity` (both oracle-level facts) are asked of any printing. **`paper_only: Some(false)`**:
/// a digital-only printing of a card does not make it unplayable, and the filter's default would
/// drop combos whose newest printing happens to be digital. A held combo has no missing piece to
/// filter and so ignores both.
///
/// **One statement**: `total` rides along as `count(*) OVER ()`, and the page's printing
/// ([`newest_printing_sql`]) and owned count are resolved only for the page's rows, in the outer
/// query. A page past the end answers no row to read the total from, so that case asks again at
/// offset 0.
fn held_combos(
    conn: &Connection,
    held: Held,
    near: bool,
    format: Option<&str>,
    identity: Option<&str>,
    limit: i64,
    offset: i64,
) -> Result<HeldCombosPage, String> {
    let limit = limit.clamp(1, MAX_PAGE);
    let offset = offset.max(0);
    let h = held.name;
    let mut filters = Predicates::default();
    let (from, missing) = if near {
        push_card_filters(
            &mut filters,
            &CardFilters {
                format: format.map(str::to_owned),
                colors: identity.map(str::to_owned),
                paper_only: Some(false),
                ..Default::default()
            },
            "d",
            None,
        );
        (
            format!(
                "FROM hit JOIN combos c ON c.id = hit.combo_id
                   JOIN combo_cards m ON m.rowid =
                        (SELECT min(x.rowid) FROM combo_cards x
                          WHERE x.combo_id = c.id
                            AND x.oracle_id NOT IN (SELECT oracle_id FROM {h}))
                  WHERE hit.have = c.card_count - 1 AND c.card_count >= 2
                    AND EXISTS (SELECT 1 FROM cards d
                                 WHERE d.oracle_id = m.oracle_id AND {filters})",
                filters = filters.where_sql(),
            ),
            "m.oracle_id AS mo, m.name AS mn, m.quantity AS mq, m.must_be_commander AS mm",
        )
    } else {
        (
            "FROM hit JOIN combos c ON c.id = hit.combo_id WHERE hit.have = c.card_count"
                .to_owned(),
            "NULL AS mo, NULL AS mn, NULL AS mq, NULL AS mm",
        )
    };
    let sql = format!(
        "WITH {cte},
              hit AS (SELECT cc.combo_id, count(DISTINCT cc.oracle_id) AS have
                        FROM {h} CROSS JOIN combo_cards cc ON cc.oracle_id = {h}.oracle_id
                       GROUP BY cc.combo_id)
         SELECT p.id, p.bracket_tag, p.template_count, p.produces, p.popularity,
                p.mo, p.mn, p.mq, p.mm, {owned}, {printing}, p.total
           FROM (SELECT c.id, c.bracket_tag, c.template_count, c.produces, c.popularity,
                        {missing}, count(*) OVER () AS total
                   {from}
                  ORDER BY c.template_count, c.popularity DESC, c.id
                  LIMIT ? OFFSET ?) p
          ORDER BY p.template_count, p.popularity DESC, p.id",
        cte = held.cte,
        owned = crate::collection_source::copies_of_oracle(
            conn,
            "p.mo",
            crate::collection_source::Availability::Everything,
        ),
        printing = newest_printing_sql("p.mo"),
    );
    // The held cards bind first, the filters' parameters next: the order they appear in the text.
    let mut binds: Vec<Box<dyn rusqlite::ToSql>> = held
        .binds
        .into_iter()
        .map(|b| Box::new(b) as Box<dyn rusqlite::ToSql>)
        .collect();
    binds.append(&mut filters.params);
    let fail = |e: rusqlite::Error| format!("could not look for combos: {e}");

    let run = |limit: i64, offset: i64| -> Result<(i64, Vec<HeldCombo>), String> {
        let mut args: Vec<&dyn rusqlite::ToSql> = binds.iter().map(|b| b.as_ref()).collect();
        args.push(&limit);
        args.push(&offset);
        let mut page = conn.prepare_cached(&sql).map_err(fail)?;
        let rows: Vec<(HeldCombo, i64)> = page
            .query_map(params_from_iter(args), |r| {
                Ok((
                    HeldCombo {
                        id: r.get(0)?,
                        bracket_tag: r.get(1)?,
                        cards: Vec::new(),
                        template_count: r.get(2)?,
                        produces: r.get(3)?,
                        popularity: r.get(4)?,
                        missing: match r.get::<_, Option<String>>(5)? {
                            Some(_) => Some(piece_at(r, 5)?),
                            None => None,
                        },
                    },
                    r.get(11)?,
                ))
            })
            .and_then(|rows| rows.collect())
            .map_err(fail)?;
        let total = rows.first().map_or(0, |(_, t)| *t);
        Ok((total, rows.into_iter().map(|(c, _)| c).collect()))
    };
    let (mut total, mut combos) = run(limit, offset)?;
    if combos.is_empty() && offset > 0 {
        total = run(1, 0)?.0;
    }
    for combo in &mut combos {
        combo.cards = combo_card_names(conn, &combo.id)?;
    }
    Ok(HeldCombosPage { total, combos })
}

/// Every combo `card_ids` holds all but one card of, with the missing card named.
///
/// **Offered only if the deck could play the missing card**: `format` (a legality key) must be
/// one it is legal in and `identity` (colour letters, `"C"` for colourless, blank for neither)
/// must contain its colour identity. A combo whose missing card no `cards` row resolves is left
/// out — nothing can be said about it. Ordered as [`match_combos`] is.
pub fn near_combos(
    conn: &Connection,
    card_ids: &[String],
    format: Option<&str>,
    identity: Option<&str>,
    limit: i64,
    offset: i64,
) -> Result<HeldCombosPage, String> {
    let mut wanted: Vec<String> = Vec::with_capacity(card_ids.len());
    let mut seen: HashSet<&str> = HashSet::new();
    for id in card_ids {
        let id = id.trim();
        if !id.is_empty() && seen.insert(id) {
            wanted.push(id.to_owned());
        }
    }
    if wanted.is_empty() {
        return Ok(HeldCombosPage {
            total: 0,
            combos: Vec::new(),
        });
    }
    if wanted.len() > MAX_CARD_IDS {
        return Err(TOO_MANY_CARDS.to_owned());
    }
    held_combos(
        conn,
        Held::deck(wanted),
        true,
        format,
        identity,
        limit,
        offset,
    )
}

/// The combos the reader's whole collection holds (`near` false) or is one card away from
/// (`near` true), the filters of [`near_combos`] applying to the missing card.
///
/// Ownership is **presence across every printing, finish and folder** ([`OWNED_CTE`]), and the
/// missing piece's `owned` is the same count [`ComboPiece::owned`] reads.
pub fn collection_combos(
    conn: &Connection,
    near: bool,
    format: Option<&str>,
    identity: Option<&str>,
    limit: i64,
    offset: i64,
) -> Result<HeldCombosPage, String> {
    held_combos(
        conn,
        Held::collection(),
        near,
        format,
        identity,
        limit,
        offset,
    )
}

// ---------------------------------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------------------------------

/// One refresh at a time.
///
/// **A flag rather than [`crate::tags`]'s list of names**, because there is one file: that list
/// exists so an art refresh does not refuse because an oracle one is running, and there is no
/// second dataset here to be refused by. Module-level rather than a field on the [`State`]
/// because it is this module's concern alone.
static REFRESHING: AtomicBool = AtomicBool::new(false);

/// Clears the claim however the refresh ends — an early return, an error, a dropped future.
/// `sync::SyncingGuard`'s shape, for its reason: a latched flag locks the reader out until they
/// restart the app.
struct RefreshGuard;

impl RefreshGuard {
    /// Claim the refresh, or `None` if one is already running.
    fn claim() -> Option<RefreshGuard> {
        REFRESHING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| RefreshGuard)
    }
}

impl Drop for RefreshGuard {
    fn drop(&mut self) {
        REFRESHING.store(false, Ordering::SeqCst);
    }
}

/// Is a refresh in flight?
///
/// **It was test-only until [`crate::reset::cache_clear`] needed it, and the status still does
/// not carry it.** [`ComboStatus`] has no `refreshing` field where `FeedStatus` and `TagStatus`
/// both do, and that is unchanged: a page learns a refresh is running from [`PROGRESS_EVENT`],
/// which is the fast path and the only one that can say *how far in* it is. The cache clear's
/// question is a different one — whether `data/tmp/spellbook-variants.json.gz` is in use —
/// because a refresh downloads it and then reopens it to ingest, and a sweep landing between
/// the two fails the refresh and costs another 27.5 MB at the next launch. Named for its
/// siblings in [`crate::marketplace_feed`] and [`crate::tags`], which answer the same question
/// over a list of names; here there is one file, so it is the flag.
pub(crate) fn any_refresh_running() -> bool {
    REFRESHING.load(Ordering::SeqCst)
}

/// The ETag to replay, or `None`.
///
/// **The stored ETag describes a *file*, not the state of this database.** Replaying it when the
/// tables are empty earns a 304 for a database that has nothing in it, and no amount of
/// refreshing gets past that — the rows would be gone, the watermark would say they were
/// current, and every weekly check from then on would agree. `tags::refresh` has the same line
/// one family over, and it is there because the version without it shipped.
///
/// Its own function rather than an inline `filter` so the rule can be asserted without a
/// network in the way.
fn conditional_etag(etag: Option<&str>, populated: bool) -> Option<&str> {
    etag.filter(|_| populated)
}

/// Should a launch go and refresh this? See [`refresh_if_due`] for the reasoning; this is the
/// arithmetic of it, split out so it can be asserted directly, with no network and no database.
///
/// **Staleness and nothing else** — `tags::{oracle,art}::refresh_if_due`'s question, asked of
/// this feed's watermark. [`is_stale`] already reads a missing `checked_at` as stale, so a
/// database that has never asked is due by definition and the never-ingested case needs no arm
/// of its own. It had two of them until combos joined the tag datasets in fetching uninvited:
/// one for no `combo_meta` row and one for a row with no `fetched_at`, both answering `false`,
/// which together meant a database that had never fetched the file never would.
///
/// The function survives the collapse to a single expression because the rule is worth being
/// able to assert on its own; that is the split every other helper in this module uses.
fn due_at_startup(meta: Option<&ComboMeta>, now: i64) -> bool {
    is_stale(meta.and_then(|m| m.checked_at), now)
}

/// [`due_at_startup`], unless the last file arrived and could not be used within the day —
/// [`crate::feed::backoff`]. A reader's Refresh does not ask this. `pub` for
/// [`crate::downloads::launch_due`], which asks every launch download the same question.
pub fn due_at_launch(conn: &Connection, now: i64) -> bool {
    due_at_startup(read_meta(conn).as_ref(), now)
        && !crate::feed::backoff::resting(conn, BACKOFF_FEED, now)
}

/// Note that Spellbook has been asked, on a run that found nothing to ingest.
///
/// Best-effort and skipped rather than waited for if the connection is busy: the worst a lost
/// stamp costs is one more conditional request a week from now. **Nothing is written when there
/// is no row**, which is the never-ingested state: a watermark with no rows behind it is exactly
/// what would make the next run 304 past an empty database.
fn mark_checked(state: &State) {
    let Some(conn) = crate::db::lock_for(&state.db, crate::db::WRITE_LOCK_WAIT) else {
        return;
    };
    let _ = conn.execute(
        "UPDATE combo_meta SET checked_at = ?1 WHERE id = 1",
        params![unix_now()],
    );
}

/// Fetch the combo file if it has changed, and replace the stored combos with it.
///
/// `force` skips the [`REFRESH_INTERVAL_SECS`] throttle but **not** the ETag check: a forced
/// refresh that finds the same file answers in well under a second and downloads nothing.
///
/// `progress` is called with `(phase, done, total)`; a caller that has somebody to tell hands
/// it [`emit`], which says each as [`PROGRESS_EVENT`]. Taken as a callback for
/// [`crate::ingest`]'s reason — it is what lets the whole path be driven from a test.
///
/// Every failure leaves the previous combos exactly where they were and is written to
/// `error_log`. A file that arrived and could not be used — refused as too large, or failed in
/// the ingest — also rests the feed for a day at launch ([`crate::feed::backoff`]): 27.5 MB and
/// a 639 MB parse is what every launch used to spend on a file upstream had broken.
pub async fn refresh(
    state: &Arc<State>,
    force: bool,
    progress: &mut (dyn FnMut(&str, u64, u64) + Send),
) -> Result<ComboStatus, String> {
    refresh_from(state, FEED_URL, force, progress).await
}

/// [`refresh`] with the feed's address handed in, which is the seam its tests drive:
/// [`FEED_URL`] is the live host. `marketplace_feed::refresh_from`'s shape.
async fn refresh_from(
    state: &Arc<State>,
    url: &str,
    force: bool,
    progress: &mut (dyn FnMut(&str, u64, u64) + Send),
) -> Result<ComboStatus, String> {
    let Some(_guard) = RefreshGuard::claim() else {
        // Refused rather than queued, exactly as a second concurrent sync is: the run already
        // in flight is the one driving the progress event, and a second would download the same
        // 27.5 MB to write the same rows.
        return Err("Combo data is already being refreshed.".to_owned());
    };

    let (etag, checked_at, populated) = {
        let conn = state.lock_db_read();
        let meta = read_meta(&conn);
        (
            meta.as_ref().and_then(|m| m.etag.clone()),
            meta.as_ref().and_then(|m| m.checked_at),
            is_populated(&conn),
        )
    };
    if !force && !is_stale(checked_at, unix_now()) {
        return Ok(status_of(state));
    }

    progress("checking", 0, 0);
    let conditional = conditional_etag(etag.as_deref(), populated);

    // A host that keeps no files has no `tmp/` to download into: the body is reduced as it
    // arrives. Decided here, before anything is asked for — this used to send its request
    // and find out at the folder, which on such a host spent 27.5 MB on every launch.
    if !crate::platform::host::keeps_files() {
        return refresh_streamed(
            state,
            url,
            conditional,
            MAX_FEED_BYTES,
            crate::scryfall::STALL,
            progress,
        )
        .await;
    }

    let gz = temp_path(state);
    let fetched = download(url, &gz, conditional, &mut |done, total| {
        progress("downloading", done, total)
    })
    .await;
    let etag = match fetched {
        Ok(Fetch::NotModified) => {
            // The common case once a database holds the file, and it costs zero bytes. The rows
            // are untouched and only the "when did we last ask" stamp moves — without which an
            // up-to-date database would be due again on the very next launch.
            mark_checked(state);
            progress("done", 0, 0);
            return Ok(status_of(state));
        }
        Ok(Fetch::Fetched { etag }) => etag,
        Err(e) => {
            // The partial is no use to anyone: there is no resume here and a half-written body
            // would only fail to decompress next time. (A size refusal has already removed it.)
            let _ = crate::platform::files::remove(&gz);
            note_failure(&state.db, &e);
            // A refusal on size is Spellbook's answer and will be the same at the next launch;
            // a connection that failed or a status is this machine's network, and is not.
            if matches!(e, ComboError::TooLarge) {
                note_unusable(state);
            }
            progress("error", 0, 0);
            return Err(e.to_string());
        }
    };

    progress("ingesting", 0, 0);
    let fetched_at = unix_now();
    let joined = {
        let state = state.clone();
        let gz = gz.clone();
        // 639 MB of decompressed JSON and hundreds of thousands of inserts: off the async
        // task where the host has somewhere to put it, and never across an `.await` with a
        // lock in hand.
        crate::platform::spawn::blocking(move || {
            ingest_gz(&state.db, &gz, etag.as_deref(), fetched_at, &mut |_, _| {})
        })
        .await
    };
    let _ = crate::platform::files::remove(&gz);

    match joined {
        Ok(Ok(_)) => {
            if let Some(conn) = crate::db::lock_for(&state.db, crate::db::WRITE_LOCK_WAIT) {
                let _ = crate::feed::backoff::clear(&conn, BACKOFF_FEED);
            }
            progress("done", 0, 0);
            Ok(status_of(state))
        }
        Ok(Err(e)) => {
            note_failure(&state.db, &e);
            note_unusable(state);
            progress("error", 0, 0);
            Err(e.to_string())
        }
        Err(e) => {
            note_unusable(state);
            progress("error", 0, 0);
            Err(format!("the combo file could not be processed: {e}"))
        }
    }
}

/// How much of a body a host that keeps no files will take when it arrives **already
/// decompressed**.
///
/// Spellbook sends its file with `Content-Encoding: gzip`, and a browser's `fetch` decodes
/// that whether asked to or not — so there the chunks are the 639 MB of JSON, not the
/// 27.5 MB the wire carried, and [`MAX_FEED_BYTES`] would refuse the real file a fifth of the
/// way in. A little over three times the document as measured, for that constant's reason: a
/// bound on what a wrong host can make this process read, not a budget. Nothing is *held* at
/// this size — the reader keeps one variant at a time — and a stream that has stopped framing
/// is refused long before, at `feed::frame::MAX_ELEMENT_BYTES`.
const MAX_DECODED_FEED_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// [`refresh`]'s download and ingest as one pass, **on a host that keeps no files**: one
/// streamed `GET`, each chunk pushed into [`StreamRead`] as it arrives, then [`store`].
///
/// **No conditional header, because a page may not send one** (`platform::host`), and no
/// `ETag` to keep, because a page cannot read one. What stands in for both is the one
/// validator a cross-origin `fetch` *can* read: `Last-Modified`. It is stored where a host
/// with files stores the ETag (`combo_meta.etag`, which is "whatever says which file this is"
/// on either), and a run whose answer carries the value the database already holds stops
/// there — **the response is dropped with its body unread**, which aborts the request, the
/// stamp moves, and nothing is ingested. `held` is that stored value, and is `None` for a
/// database with no rows ([`conditional_etag`]), which must download whatever it is told.
///
/// **No lock crosses an `.await`, and none is taken while the body arrives**: [`StreamRead`]
/// never touches the database. The write is [`store_in_turns`], after the last chunk, in its
/// own batches **with a turn for the host after each**, so a command a page sends during it
/// is answered from the previous combos; only the swap, one transaction, answers nothing
/// until it has committed.
///
/// **Two bounds on the body.** Every wait — for the answer, and for each chunk — gives up
/// after `stall`. And the bytes received are counted against `max_bytes` when they arrive
/// still gzipped, or against [`MAX_DECODED_FEED_BYTES`] when the host has already
/// decompressed them, which the first two bytes say.
///
/// The phases are the file-backed run's. `downloading` counts bytes received, on the byte
/// step and never per chunk, **against the declared length only for a body that arrived
/// still gzipped**; a body the host decompressed is 639 MB against a declared 28.8 MB, so it
/// is reported with a total of `0`, which the page draws as a bar with no fraction
/// (`feed::StreamedProgress`). `ingesting` is said once, for the write.
async fn refresh_streamed(
    state: &Arc<State>,
    url: &str,
    held: Option<&str>,
    max_bytes: u64,
    stall: Duration,
    progress: &mut (dyn FnMut(&str, u64, u64) + Send),
) -> Result<ComboStatus, String> {
    let read = read_streamed(url, held, max_bytes, stall, &mut |done, total| {
        progress("downloading", done, total)
    })
    .await;
    let (file, validator) = match read {
        Ok(Streamed::Unchanged) => {
            mark_checked(state);
            progress("done", 0, 0);
            return Ok(status_of(state));
        }
        Ok(Streamed::Read { file, validator }) => (file, validator),
        Err(e) => {
            note_failure(&state.db, &e);
            // As for a file-backed run: a refusal on size, or a body that is not the
            // document, is Spellbook's answer and will be the same at the next launch; a
            // connection that failed, stalled or answered a status is this machine's network.
            if matches!(e, ComboError::TooLarge | ComboError::Io(_)) {
                note_unusable(state);
            }
            progress("error", 0, 0);
            return Err(e.to_string());
        }
    };

    progress("ingesting", 0, 0);
    // A breather of its own, on the budget the download's kept: the write is a run of short
    // transactions, and a command a page sent is answered in the gap after any of them.
    let mut breather = crate::platform::timer::Breather::new(crate::feed::WORK_BUDGET);
    let stored = store_in_turns(
        &state.db,
        &file,
        validator.as_deref(),
        unix_now(),
        &mut |_, _| {},
        &mut breather,
    )
    .await;
    match stored {
        Ok(_) => {
            if let Some(conn) = crate::db::lock_for(&state.db, crate::db::WRITE_LOCK_WAIT) {
                let _ = crate::feed::backoff::clear(&conn, BACKOFF_FEED);
            }
            progress("done", 0, 0);
            Ok(status_of(state))
        }
        Err(e) => {
            note_failure(&state.db, &e);
            note_unusable(state);
            progress("error", 0, 0);
            Err(e.to_string())
        }
    }
}

/// What [`read_streamed`] made of the one request a page may send.
enum Streamed {
    /// The answer carried the validator the database already holds: nothing was read.
    Unchanged,
    /// The document, reduced, and the validator it came with.
    Read {
        file: ComboFile,
        validator: Option<String>,
    },
}

/// The request and the read of [`refresh_streamed`], with no database in it.
async fn read_streamed(
    url: &str,
    held: Option<&str>,
    max_bytes: u64,
    stall: Duration,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<Streamed, ComboError> {
    let resp = client()
        .get(url)
        .send_within(stall)
        .await
        .map_err(ComboError::Http)?;
    let status = resp.status();
    if !(200..300).contains(&status) {
        return Err(ComboError::Status { status });
    }
    let validator = resp.header("last-modified").map(str::to_owned);
    if held.is_some() && held == validator.as_deref() {
        // Dropped unread, which is what cancels it.
        return Ok(Streamed::Unchanged);
    }
    // The declared length is the *wire's*, so it is only held against the wire's bound — and
    // is only a progress bar's denominator for a body that arrives still gzipped
    // (`feed::StreamedProgress`).
    let declared = resp.content_length().unwrap_or(0);
    if declared > max_bytes {
        return Err(ComboError::TooLarge);
    }

    let mut sink = StreamRead::new();
    let mut done = 0u64;
    let mut said = crate::feed::StreamedProgress::new(declared, PROGRESS_EMIT_BYTES);
    let mut breather = crate::platform::timer::Breather::new(crate::feed::WORK_BUDGET);
    let mut body = resp.into_body();
    // No total yet: whether the length declared is this body's is not known until its first
    // bytes are.
    progress(0, 0);
    while let Some(chunk) = body.chunk_within(stall).await {
        let chunk = chunk.map_err(ComboError::Http)?;
        done += chunk.len() as u64;
        sink.push(&chunk)?;
        // After the push, which is what decides whether these bytes are still compressed.
        if done > streamed_bound(sink.is_gzip(), max_bytes) {
            return Err(ComboError::TooLarge);
        }
        if let Some((done, total)) = said.after(done, sink.is_gzip()) {
            progress(done, total);
        }
        // The turn a queued command is answered in: a chunk the network had already buffered
        // resumes this loop without one (`platform::timer::yield_to_host`).
        breather.breathe().await;
    }
    if let Some((done, total)) = said.at_end(done, sink.is_gzip()) {
        progress(done, total);
    }
    Ok(Streamed::Read {
        file: sink.finish()?,
        validator,
    })
}

/// How many received bytes a streamed body may run to, once its first two have said whether
/// it is still gzipped: the wire's bound for one that is, and [`MAX_DECODED_FEED_BYTES`] for
/// one the host has already decompressed. Undecided — fewer than two bytes in — is the wire's.
fn streamed_bound(is_gzip: Option<bool>, max_bytes: u64) -> u64 {
    match is_gzip {
        Some(false) => MAX_DECODED_FEED_BYTES.max(max_bytes),
        _ => max_bytes,
    }
}

/// This feed's name in [`crate::feed::backoff`].
const BACKOFF_FEED: &str = "combos";

/// Rest the feed for a day at launch — its file arrived and could not be used. Best-effort, for
/// [`note_failure`]'s reason.
fn note_unusable(state: &State) {
    if let Some(conn) = crate::db::lock_for(&state.db, crate::db::WRITE_LOCK_WAIT) {
        let _ = crate::feed::backoff::note_unusable(&conn, BACKOFF_FEED, unix_now());
    }
}

/// Refresh the combo database at startup if it is due.
///
/// **It fetches uninvited, which is a reversal.** This used to return early on a database whose
/// `fetched_at` was NULL, so nothing downloaded until a reader pressed Refresh in Settings, on
/// the grounds that the tag files are what a deck add is categorised by while combos are only
/// the *fourth* bracket signal and a database without them simply reads three. The argument does
/// not survive contact with the reader: a bracket readout that silently reads three signals
/// instead of four — for as long as it takes somebody to find a button they have no reason to
/// look for — is a worse failure than 27.5 MB spent on a schedule this app already spends
/// ~18 MB on for the two tagger files. So combos join [`crate::tags::oracle::refresh_if_due`]
/// and [`crate::tags::art::refresh_if_due`] rather than
/// [`crate::marketplace_feed::refresh_selected_if_due`], where a marketplace nobody picked is
/// still never downloaded because nobody has asked to be shown its prices.
/// [`due_at_startup`] is the whole of the new rule: stale, where never asked is stale.
///
/// **[`REFRESH_INTERVAL_SECS`] is untouched by any of that.** The week is a statement about how
/// often to *ask*, and its reason — a bracket readout that changes between two sessions on one
/// afternoon, for a reason the reader cannot see — reads the same whether the first ask was a
/// launch's or a press's.
///
/// **Silent, best-effort and never blocking.** It runs before there is a window to complain in,
/// a failure is already in `error_log`, and the honest fallback is the combos already on disk —
/// or, on a first run that fails, the three signals the estimate had before this feed existed.
/// A failed first fetch leaves no watermark at all, because [`mark_checked`] updates a row that
/// is not there, so it is retried at the next launch rather than throttled out for a week.
pub async fn refresh_if_due(state: &Arc<State>) {
    let due = {
        let conn = state.lock_db_read();
        due_at_launch(&conn, unix_now())
    };
    if !due {
        return;
    }
    if let Err(e) = refresh(state, false, &mut |phase, done, total| {
        emit(state, phase, done, total)
    })
    .await
    {
        eprintln!("could not refresh combo data: {e}");
    }
}

// ---------------------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------------------

/// Payload of [`PROGRESS_EVENT`].
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ComboProgress {
    /// One of [`PHASES`].
    pub phase: String,
    pub done: u64,
    pub total: u64,
}

/// Say one step of a refresh, as [`PROGRESS_EVENT`], through the host's event sink
/// ([`crate::events::EventSink`]). Dropped if nobody is listening, which is why a status read
/// exists beside it: the event is the fast path, the tables are what a reader can still consult
/// a minute later.
pub fn emit(state: &State, phase: &str, done: u64, total: u64) {
    debug_assert!(PHASES.contains(&phase), "unknown combo phase `{phase}`");
    crate::events::emit(
        &*state.events,
        PROGRESS_EVENT,
        &ComboProgress {
            phase: phase.to_owned(),
            done,
            total,
        },
    );
}

/// **The fence, and it is the compiler's**: a store that takes turns may hold no lock across
/// one, and a future that keeps a `MutexGuard` across an `.await` is not `Send`.
/// `sync_engine::client`'s has the argument, and why the bound is
/// [`crate::platform::Sendable`] rather than `Send`. Never called.
#[allow(dead_code)]
fn nothing_is_held_across_a_turn(
    db: &Mutex<Connection>,
    file: &ComboFile,
    breather: &mut crate::platform::timer::Breather,
) {
    fn sendable<T: crate::platform::Sendable>(_: T) {}
    sendable(store_in_turns(db, file, None, 0, &mut |_, _| {}, breather));
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Write;

    // ---- fixtures ---------------------------------------------------------------------

    fn mem_db() -> Mutex<Connection> {
        let conn = crate::schema::memory_pair();
        Mutex::new(conn)
    }

    /// A `uses[]` entry carrying the ten image URLs and the type line the real file does, so
    /// every assertion about what is *kept* is also an assertion about what is dropped.
    fn uses(name: &str, oracle: &str) -> String {
        let images: String = [
            "artCrop",
            "artCropFoil",
            "borderCrop",
            "borderCropFoil",
            "large",
            "largeFoil",
            "normal",
            "normalFoil",
            "small",
            "smallFoil",
        ]
        .iter()
        .map(|k| format!(r#""imageUri{k}":"https://cards.scryfall.io/{k}/{oracle}.jpg","#))
        .collect();
        format!(
            r#"{{"card":{{"name":"{name}","oracleId":"{oracle}",{images}"typeLine":"Creature"}},
                "quantity":1,"mustBeCommander":false,"zoneLocations":["H"]}}"#
        )
    }

    /// A whole document, from raw `variants[]` entries.
    fn document(variants: &[String]) -> String {
        format!(
            r#"{{"timestamp":"2026-08-27T03:12:44Z","version":"v2","variants":[{}]}}"#,
            variants.join(",")
        )
    }

    /// A published, Commander-legal two-card variant.
    fn ok_variant(id: &str, tag: &str, cards: &[(&str, &str)]) -> String {
        let uses: Vec<String> = cards.iter().map(|(n, o)| uses(n, o)).collect();
        format!(
            r#"{{"id":"{id}","status":"OK","bracketTag":"{tag}","identity":"UB",
                 "popularity":4200,"legalities":{{"commander":true,"legacy":true}},
                 "uses":[{}],"requires":[],
                 "produces":[{{"feature":{{"name":"Infinite mana"}},"quantity":1}}],
                 "description":"Long prose.","notes":"More prose.",
                 "prices":{{"tcgplayer":"12.34"}}}}"#,
            uses.join(",")
        )
    }

    fn parse(body: &str) -> ComboFile {
        read_file(&mut body.as_bytes()).unwrap()
    }

    /// Seed the live tables directly, which is how a "the previous rows are still there" test
    /// gets something to stand.
    fn seed_one(db: &Mutex<Connection>, id: &str, oracle: &str) {
        let conn = crate::db::lock_blocking(db);
        conn.execute(
            "INSERT INTO combos (id, bracket_tag, card_count, template_count, identity,
                                 produces, popularity)
             VALUES (?1, 'R', 1, 0, 'B', 'Infinite turns', 9)",
            params![id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO combo_cards (combo_id, oracle_id, name, quantity, must_be_commander)
             VALUES (?1, ?2, 'Seeded Card', 1, 0)",
            params![id, oracle],
        )
        .unwrap();
    }

    /// A card row, so the match query's `deck` CTE has something to resolve.
    fn seed_card(conn: &Connection, id: &str, oracle: &str, name: &str) {
        conn.execute(
            "INSERT INTO cards (id, oracle_id, name, set_code, collector_number, lang,
                                layout, raw)
             VALUES (?1, ?2, ?3, 'tst', '1', 'en', 'normal', '{}')",
            params![id, oracle, name],
        )
        .unwrap();
    }

    fn gz_fixture(body: &str, tag: &str) -> PathBuf {
        use flate2::{write::GzEncoder, Compression};
        let p = crate::scratch::path(&format!("combos-{tag}.json.gz"));
        let mut enc = GzEncoder::new(std::fs::File::create(&p).unwrap(), Compression::fast());
        enc.write_all(body.as_bytes()).unwrap();
        enc.finish().unwrap();
        p
    }

    // ---- the parse --------------------------------------------------------------------

    /// **What survives the reduction, and what does not.** Every `uses[].card` in the fixture
    /// carries the ten `imageUri*` fields and the type line the real file does, and every
    /// variant carries a description, notes and prices; none of it may appear in the result.
    #[test]
    fn the_parse_keeps_the_fields_that_matter_and_drops_the_image_urls() {
        let file = parse(&document(&[ok_variant(
            "1957-4050-7918--204",
            "R",
            &[
                ("Thassa's Oracle", "o-thassa"),
                ("Demonic Consultation", "o-dc"),
            ],
        )]));

        assert_eq!(file.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        assert_eq!(file.seen, 1);
        assert_eq!(file.skipped, 0);
        assert_eq!(
            file.combos,
            vec![Combo {
                id: "1957-4050-7918--204".into(),
                bracket_tag: "R".into(),
                card_count: 2,
                template_count: 0,
                identity: "UB".into(),
                produces: "Infinite mana".into(),
                requires: String::new(),
                // The fixture carries a `description` and no other prose, so this is also the
                // assertion that an **absent** key lands as `""` rather than as anything else.
                description: "Long prose.".into(),
                easy_prerequisites: String::new(),
                notable_prerequisites: String::new(),
                mana_needed: String::new(),
                popularity: Some(4200),
                cards: vec![
                    ComboCard {
                        oracle_id: "o-thassa".into(),
                        name: "Thassa's Oracle".into(),
                        quantity: 1,
                        must_be_commander: false,
                    },
                    ComboCard {
                        oracle_id: "o-dc".into(),
                        name: "Demonic Consultation".into(),
                        quantity: 1,
                        must_be_commander: false,
                    },
                ],
            }]
        );
        // Said again from the other end, because the point of the streaming parse is that
        // 23× of the file never becomes anything: no field of the result may hold a URL.
        //
        // **`notes` is the prose canary now that `description` is kept.** The fixture carries
        // both, and the difference between them is the whole of what "read and dropped" means
        // after the four prose fields landed: one is what a reader is told how to play the
        // combo with, and the other is Spellbook's editorial remarks to itself.
        let rendered = format!("{:?}", file.combos);
        assert!(!rendered.contains("scryfall.io"), "{rendered}");
        assert!(!rendered.contains("More prose"), "{rendered}");
        assert!(!rendered.contains("tcgplayer"), "{rendered}");
    }

    /// The two conditions a variant has to meet, each failed on its own. Everything else in
    /// Spellbook's `status` enum is its editorial pipeline showing through the file, and a
    /// combo that is not Commander-legal is not what this feature is about.
    #[test]
    fn a_variant_that_is_not_ok_or_not_commander_legal_is_skipped_and_counted() {
        let draft = ok_variant("draft", "C", &[("A", "oa"), ("B", "ob")])
            .replace(r#""status":"OK""#, r#""status":"D""#);
        let modern = ok_variant("modern", "C", &[("A", "oa"), ("B", "ob")])
            .replace(r#""commander":true"#, r#""commander":false"#);
        let nothing = ok_variant("nothing", "C", &[("A", "oa"), ("B", "ob")])
            .replace(r#""legalities":{"commander":true,"legacy":true},"#, "");
        let good = ok_variant("good", "C", &[("A", "oa"), ("B", "ob")]);

        let file = parse(&document(&[draft, modern, nothing, good]));

        assert_eq!(file.seen, 4);
        assert_eq!(file.skipped, 3, "three of the four produce nothing");
        assert_eq!(
            file.combos
                .iter()
                .map(|c| c.id.as_str())
                .collect::<Vec<_>>(),
            vec!["good"]
        );
    }

    /// A variant no card of which can be identified could never match a deck, and a
    /// `card_count` of 0 would sit in the table forever without reaching the join.
    ///
    /// **And a variant only *some* of whose cards lack an oracle id counts the rest as
    /// templates**, which is the one place this reads wider than `requires[]`: a card the file
    /// named but did not identify is exactly as uncheckable as "a creature with flying", and
    /// storing the remainder as complete would claim a deck holds a combo it might not.
    #[test]
    fn a_variant_whose_cards_have_no_oracle_id_is_skipped_and_a_missing_one_counts_as_a_template() {
        let none = r#"{"id":"none","status":"OK","bracketTag":"C","legalities":{"commander":true},
            "uses":[{"card":{"name":"Mystery"},"quantity":1},
                    {"card":{"name":"Other","oracleId":"  "},"quantity":1}],
            "requires":[],"produces":[]}"#;
        let half = r#"{"id":"half","status":"OK","bracketTag":"C","legalities":{"commander":true},
            "uses":[{"card":{"name":"Known","oracleId":"ok1"},"quantity":1},
                    {"card":{"name":"Mystery"},"quantity":1}],
            "requires":[{"template":{"name":"a creature with flying"}}],"produces":[]}"#;

        let file = parse(&document(&[none.to_owned(), half.to_owned()]));

        assert_eq!(file.skipped, 1, "only `none` is unmatchable");
        assert_eq!(file.combos.len(), 1);
        let kept = &file.combos[0];
        assert_eq!(kept.id, "half");
        assert_eq!(kept.card_count, 1, "one identified card");
        assert_eq!(
            kept.template_count, 2,
            "the `requires[]` entry and the card that could not be identified"
        );
    }

    /// **`card_count` is the distinct oracle id count**, because the match query compares
    /// against a `count(DISTINCT cc.oracle_id)`. A combo naming one card twice — a copy in the
    /// command zone and one in the library — is a one-card requirement as far as a deck list is
    /// concerned, and counting the rows would make it permanently unmatchable.
    #[test]
    fn card_count_is_the_distinct_oracle_id_count() {
        let twice = r#"{"id":"twice","status":"OK","bracketTag":"S","legalities":{"commander":true},
            "uses":[{"card":{"name":"Kiki","oracleId":"o-kiki"},"quantity":1,
                     "mustBeCommander":true},
                    {"card":{"name":"Kiki","oracleId":"o-kiki"},"quantity":1}],
            "requires":[],"produces":[]}"#;

        let file = parse(&document(&[twice.to_owned()]));

        let kept = &file.combos[0];
        assert_eq!(kept.cards.len(), 2, "both rows are stored");
        assert_eq!(kept.card_count, 1, "and they are one card to a deck list");
        assert!(kept.cards[0].must_be_commander);
        assert!(!kept.cards[1].must_be_commander);
    }

    /// A letter this build has never heard of is skipped rather than stored: the TypeScript
    /// side spells the seven as a closed union with a total map over it, and an eighth would
    /// reach that map as `undefined`.
    #[test]
    fn a_bracket_tag_the_app_does_not_know_is_skipped() {
        let unknown = ok_variant("x", "Z", &[("A", "oa"), ("B", "ob")]);
        let absent =
            ok_variant("y", "C", &[("A", "oa"), ("B", "ob")]).replace(r#""bracketTag":"C","#, "");
        let known: Vec<String> = BRACKET_TAGS
            .iter()
            .map(|t| ok_variant(&format!("id-{t}"), t, &[("A", "oa"), ("B", "ob")]))
            .collect();

        let mut all = vec![unknown, absent];
        all.extend(known);
        let file = parse(&document(&all));

        assert_eq!(file.skipped, 2);
        assert_eq!(
            file.combos
                .iter()
                .map(|c| c.bracket_tag.as_str())
                .collect::<Vec<_>>(),
            BRACKET_TAGS,
            "all seven letters are kept and nothing else is"
        );
    }

    /// [`ok_variant`] in the shape that has no letter: `fields` stands where `bracketTag` stood.
    fn new_shape(id: &str, fields: &str) -> String {
        ok_variant(id, "C", &[("A", "oa"), ("B", "ob")])
            .replace(r#""bracketTag":"C","#, &format!("{fields},"))
    }

    /// `(id, letter)` for every combo kept.
    fn letters(file: &ComboFile) -> Vec<(&str, &str)> {
        file.combos
            .iter()
            .map(|c| (c.id.as_str(), c.bracket_tag.as_str()))
            .collect()
    }

    /// **The shape Commander Spellbook's draft replaces the letter with**, spelled as its serializer
    /// writes it. Each combo lands on the letter `comboFloor` reads the right bracket out of.
    #[test]
    fn a_variant_without_a_bracket_tag_is_read_from_its_reasons() {
        let barred = new_shape(
            "barred",
            r#""bracket":4,
               "bracketVerdicts":[{"bracket":1,"verdict":"not_allowed"},
                                  {"bracket":2,"verdict":"not_allowed"},
                                  {"bracket":3,"verdict":"not_allowed"},
                                  {"bracket":4,"verdict":"allowed"},
                                  {"bracket":5,"verdict":"allowed"}],
               "bracketReasons":[{"rule":"two_card_combo","notAllowed":[1,2,3],
                                  "judgementCall":[],"cards":[]}],
               "possibleCommander":false"#,
        );
        // Upstream answers bracket 1 here, and two pieces are a 4 to this app all the same.
        let judgement = new_shape(
            "judgement",
            r#""bracket":1,"bracketReasons":[{"rule":"weak_two_card_combo","notAllowed":[],
                                              "judgementCall":[1,2,3],"cards":[]}]"#,
        );
        let lock = new_shape(
            "lock",
            r#""bracket":3,"bracketReasons":[{"rule":"lock","notAllowed":[1,2],
                                              "judgementCall":[3],"cards":[]}]"#,
        );
        // The rule is about a card, which the deck's own fast-mana count reads.
        let card_only = new_shape(
            "card-only",
            r#""bracket":4,"bracketReasons":[{"rule":"fast_mana_game_changer","notAllowed":[1,2,3],
                                              "judgementCall":[],"cards":["A"]}]"#,
        );
        let none = new_shape("none", r#""bracket":1,"bracketReasons":[]"#);

        let file = parse(&document(&[barred, judgement, lock, card_only, none]));

        assert_eq!(file.skipped, 0);
        assert_eq!(
            letters(&file),
            [
                ("barred", "R"),
                ("judgement", "C"),
                ("lock", "C"),
                ("card-only", "E"),
                ("none", "E"),
            ]
        );
    }

    /// The names are a draft's. Reasons that are missing, renamed inside or another type altogether
    /// leave the number to go on, and never cost the variant or the document.
    #[test]
    fn a_variant_whose_reasons_cannot_be_read_falls_back_to_its_bracket() {
        let file = parse(&document(&[
            new_shape("one", r#""bracket":1"#),
            new_shape("two", r#""bracket":2"#),
            new_shape("three", r#""bracket":3,"bracketReasons":null"#),
            new_shape("four", r#""bracket":4,"bracketReasons":"two_card_combo""#),
            new_shape(
                "five",
                r#""bracket":5,"bracketReasons":[{"rule":"mass_land_denial","barred":[1,2,3,4]}]"#,
            ),
            new_shape("nothing", r#""bracket":null"#),
            new_shape("word", r#""bracket":"four""#),
            new_shape("six", r#""bracket":6"#),
        ]));

        assert_eq!(
            letters(&file),
            [
                ("one", "E"),
                ("two", "C"),
                ("three", "C"),
                ("four", "R"),
                ("five", "R"),
            ]
        );
        assert_eq!(file.skipped, 3, "a variant that says nothing readable");
    }

    /// A variant upstream has migrated and not generated again: `bracket` is the old letter's number
    /// and the reasons are empty. Reading the empty list would drop every combo to nothing.
    #[test]
    fn empty_reasons_beside_a_bracket_above_one_leave_the_bracket_to_decide() {
        let migrated = |n: i64| {
            new_shape(
                &format!("b{n}"),
                &format!(r#""bracket":{n},"bracketReasons":[]"#),
            )
        };
        let file = parse(&document(&[
            migrated(4),
            migrated(3),
            migrated(2),
            migrated(1),
        ]));

        assert_eq!(
            letters(&file),
            [("b4", "R"), ("b3", "C"), ("b2", "C"), ("b1", "E")]
        );
    }

    /// Upstream regenerates its variants over time, so one file can hold both shapes, and a variant
    /// could carry both. The letter wins wherever this build knows it.
    #[test]
    fn both_shapes_are_read_out_of_one_file() {
        const REASONS: &str = r#""bracket":4,"bracketReasons":[{"rule":"win_from_hand",
            "notAllowed":[1,2,3],"judgementCall":[],"cards":[]}]"#;
        let body = document(&[
            ok_variant("old", "S", &[("A", "oa"), ("B", "ob")]),
            new_shape("new", REASONS),
            new_shape("both", &format!(r#""bracketTag":"P",{REASONS}"#)),
            new_shape("unknown-letter", &format!(r#""bracketTag":"Z",{REASONS}"#)),
        ]);
        let want = [
            ("old", "S"),
            ("new", "R"),
            ("both", "P"),
            ("unknown-letter", "R"),
        ];

        let pulled = parse(&body);
        assert_eq!(letters(&pulled), want);
        assert_eq!(pulled.skipped, 0);

        // The route the app takes: `ingest_gz` is push-shaped and `read_file` is not.
        let pushed = read_stream(std::iter::once(Ok(body.into_bytes()))).unwrap();
        assert_eq!(letters(&pushed), want);
    }

    /// The feed grows keys without notice, and a new one must not cost the reader their combos.
    #[test]
    fn unknown_keys_anywhere_in_the_document_are_ignored() {
        let body = r#"{
          "version": "v2",
          "variants": [{"id":"a","status":"OK","bracketTag":"P","identity":"R",
                        "legalities":{"commander":true,"pauper":false},
                        "uses":[{"card":{"name":"A","oracleId":"oa","somethingNew":{"deep":[1]}},
                                 "quantity":2,"battlefieldCardState":"tapped"}],
                        "requires":[],"produces":[{"feature":{"name":"Win"},"quantity":1}],
                        "spoiler": false, "variantCount": 3}],
          "timestamp": "2026-08-27T03:12:44Z",
          "trailing": {"after": "variants"}
        }"#;

        let file = parse(body);

        assert_eq!(file.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        assert_eq!(file.combos.len(), 1);
        assert_eq!(file.combos[0].produces, "Win");
        assert_eq!(file.combos[0].cards[0].quantity, 2);
    }

    /// Two features come back `\n`-joined, which is what the wire's `produces` is.
    #[test]
    fn produces_is_the_feature_names_one_per_line() {
        let two = r#"{"id":"two","status":"OK","bracketTag":"O","legalities":{"commander":true},
            "uses":[{"card":{"name":"A","oracleId":"oa"}}],"requires":[],
            "produces":[{"feature":{"name":"Infinite mana"}},
                        {"feature":{"name":"Infinite lifegain"}},
                        {"feature":{}},
                        {"quantity":1}]}"#;

        let file = parse(&document(&[two.to_owned()]));

        assert_eq!(
            file.combos[0].produces, "Infinite mana\nInfinite lifegain",
            "a feature with no name contributes no line"
        );
    }

    /// **The four prose fields, in the three states the file actually sends them in**, all the
    /// way from the wire to a row read back out of the database.
    ///
    /// The three are *different inputs*: a key carrying text, a key carrying `""` — which is
    /// what Spellbook writes for a variant with no prose, rather than null — and a key that is
    /// not in the document at all. Two of them must land as the same stored value and the
    /// third must not, so a reduction that dropped one field, or that read one field into
    /// another's column, cannot pass. The `INSERT` names its columns for exactly the second of
    /// those failures.
    #[test]
    fn the_four_prose_fields_survive_the_wire_the_reduction_and_the_write() {
        let full = r#"{"id":"full","status":"OK","bracketTag":"P","identity":"C",
            "legalities":{"commander":true},
            "uses":[{"card":{"name":"Altar","oracleId":"o-altar"}}],"requires":[],
            "produces":[{"feature":{"name":"Infinite mana"}}],
            "description":"Activate Marneus by paying {6}.\nRepeat.",
            "easyPrerequisites":"All permanents are untapped.",
            "notablePrerequisites":"Marneus is on the battlefield.",
            "manaNeeded":"{6}",
            "notes":"Editorial remarks.","manaValueNeeded":6,"variantCount":3}"#;
        let empty = r#"{"id":"empty","status":"OK","bracketTag":"P","identity":"C",
            "legalities":{"commander":true},
            "uses":[{"card":{"name":"Altar","oracleId":"o-altar"}}],"requires":[],
            "produces":[],
            "description":"","easyPrerequisites":"","notablePrerequisites":"","manaNeeded":""}"#;
        let absent = r#"{"id":"absent","status":"OK","bracketTag":"P","identity":"C",
            "legalities":{"commander":true},
            "uses":[{"card":{"name":"Altar","oracleId":"o-altar"}}],"requires":[],
            "produces":[]}"#;

        let file = parse(&document(&[
            full.to_owned(),
            empty.to_owned(),
            absent.to_owned(),
        ]));

        // **All three are kept.** `""` in every prose field is not a reason to skip a variant:
        // it is the ordinary state of thousands of published combos, and dropping them would
        // take their cards with them.
        assert_eq!(file.skipped, 0, "no prose is not a reason to skip");
        assert_eq!(file.combos.len(), 3);
        let by_id = |id: &str| file.combos.iter().find(|c| c.id == id).unwrap();
        assert_eq!(
            by_id("full").description,
            "Activate Marneus by paying {6}.\nRepeat.",
            "the newlines are the numbered steps and are part of the value"
        );
        assert_eq!(
            by_id("full").easy_prerequisites,
            "All permanents are untapped."
        );
        assert_eq!(
            by_id("full").notable_prerequisites,
            "Marneus is on the battlefield."
        );
        assert_eq!(by_id("full").mana_needed, "{6}");
        for id in ["empty", "absent"] {
            let c = by_id(id);
            assert_eq!(
                (
                    c.description.as_str(),
                    c.easy_prerequisites.as_str(),
                    c.notable_prerequisites.as_str(),
                    c.mana_needed.as_str()
                ),
                ("", "", "", ""),
                "`{id}`: an empty key and an absent one are two documents and one value"
            );
        }
        // And the fields beside them are still dropped, which is what makes this an assertion
        // about *which four* rather than about prose in general.
        let rendered = format!("{:?}", file.combos);
        assert!(!rendered.contains("Editorial remarks"), "{rendered}");

        // Through `store` and back out, per column and by name — the half a parse test cannot
        // reach, and the one a column list left out of the `INSERT` breaks.
        let db = mem_db();
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();
        let conn = crate::db::lock_blocking(&db);
        let row: (String, String, String, String) = conn
            .query_row(
                "SELECT description, easy_prerequisites, notable_prerequisites, mana_needed
                   FROM combos WHERE id = 'full'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            row,
            (
                "Activate Marneus by paying {6}.\nRepeat.".to_owned(),
                "All permanents are untapped.".to_owned(),
                "Marneus is on the battlefield.".to_owned(),
                "{6}".to_owned(),
            ),
            "each field in its own column, and not one shifted into the next"
        );
        let blanks: i64 = conn
            .query_row(
                "SELECT count(*) FROM combos
                  WHERE description = '' AND easy_prerequisites = ''
                    AND notable_prerequisites = '' AND mana_needed = ''",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(blanks, 2, "`empty` and `absent`, stored the same way");
    }

    /// **The template text is kept, not just counted.** `requires[]` was read for its length
    /// alone; the names ("a creature with flying") are what an agent reading a combo needs, and
    /// they come back through [`card_combos`] `\n`-joined, the way `produces` does.
    #[test]
    fn a_combo_keeps_its_template_text() {
        let with = r#"{"id":"with","status":"OK","bracketTag":"C","identity":"U",
            "legalities":{"commander":true},
            "uses":[{"card":{"name":"Altar","oracleId":"o-altar"}}],
            "requires":[{"template":{"name":"a creature with flying"}},
                        {"template":{"name":"an artifact"}}],
            "produces":[]}"#;
        let without = r#"{"id":"without","status":"OK","bracketTag":"C","identity":"U",
            "legalities":{"commander":true},
            "uses":[{"card":{"name":"Altar","oracleId":"o-altar"}}],
            "requires":[],"produces":[]}"#;
        let file = parse(&document(&[with.to_owned(), without.to_owned()]));
        let db = mem_db();
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();
        let conn = crate::db::lock_blocking(&db);

        let page = card_combos(&conn, "o-altar", None, None, None, false, 25, 0).unwrap();

        let by_id = |id: &str| page.combos.iter().find(|c| c.id == id).unwrap();
        assert_eq!(
            by_id("with").requires,
            "a creature with flying\nan artifact"
        );
        assert_eq!(by_id("with").template_count, 2);
        assert_eq!(by_id("without").requires, "");
        assert_eq!(by_id("without").template_count, 0);
    }

    // ---- the write --------------------------------------------------------------------

    /// The parse is genuinely streaming and the write is genuinely batched: a document far
    /// larger than one batch is read without the variants being collected first, every one of
    /// them lands, and progress is reported more than once.
    #[test]
    fn a_document_larger_than_a_batch_streams_through() {
        let variants: Vec<String> = (0..(BATCH + 137))
            .map(|i| ok_variant(&format!("v{i}"), "C", &[("A", &format!("o{i}"))]))
            .collect();
        let file = parse(&document(&variants));
        assert_eq!(file.seen as usize, BATCH + 137);
        assert_eq!(file.combos.len(), BATCH + 137);

        let db = mem_db();
        let mut ticks: Vec<(u64, u64)> = Vec::new();
        let done = store(&db, &file, Some("W/\"abc\""), 1_800_000_000, &mut |d, t| {
            ticks.push((d, t))
        })
        .unwrap();

        assert_eq!(done.combos, BATCH + 137);
        assert_eq!(done.cards, BATCH + 137);
        assert!(ticks.len() > 2, "more than one batch: {ticks:?}");
        assert_eq!(
            ticks.last(),
            Some(&((BATCH + 137) as u64, (BATCH + 137) as u64))
        );

        let conn = crate::db::lock_blocking(&db);
        let stored: i64 = conn
            .query_row("SELECT count(*) FROM combos", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stored as usize, BATCH + 137);
        // The staging tables are gone: the swap renamed them over the live ones.
        let staging: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name LIKE 'combo%_staging'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(staging, 0);
    }

    /// `n` storable two-card variants, as a parsed file.
    fn file_of(n: usize, prefix: &str) -> ComboFile {
        let variants: Vec<String> = (0..n)
            .map(|i| {
                ok_variant(
                    &format!("{prefix}{i}"),
                    "C",
                    &[("A", &format!("{prefix}-o{i}")), ("B", "o-shared")],
                )
            })
            .collect();
        parse(&document(&variants))
    }

    /// Every transaction `db` commits from here on, counted by SQLite itself.
    fn count_commits(db: &Mutex<Connection>) -> Arc<std::sync::atomic::AtomicUsize> {
        let commits = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counted = commits.clone();
        crate::db::lock_blocking(db)
            .commit_hook(Some(move || {
                counted.fetch_add(1, Ordering::SeqCst);
                false
            }))
            .unwrap();
        commits
    }

    /// **The store commits exactly what it did before it learned to take turns**: the same
    /// batches, so the same transactions, counted by SQLite's commit hook. Read off the tree
    /// before the store was restated (2026-10-04) and pinned as a number on purpose — three
    /// batches of variants and the swap, and the two `CREATE`s that make the staging tables, each
    /// its own transaction.
    #[test]
    fn the_store_commits_exactly_the_batches_it_always_did() {
        let file = file_of(2 * BATCH + 137, "v");
        let db = mem_db();
        let commits = count_commits(&db);
        let done = store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();
        assert_eq!(done.combos, 2 * BATCH + 137);
        assert_eq!(commits.load(Ordering::SeqCst), NATIVE_COMMITS);
    }

    /// What [`the_store_commits_exactly_the_batches_it_always_did`] pins.
    const NATIVE_COMMITS: usize = 6;

    /// **A file that yields nothing is refused, and the previous combos stand.** A swap here
    /// would promote two empty tables *and* stamp the ETag in one transaction, so the next
    /// weekly check would replay it, be told 304, and keep an empty database forever with
    /// nothing in `error_log` to say why.
    #[test]
    fn a_parse_that_yields_zero_combos_is_refused_and_leaves_the_previous_rows_standing() {
        let db = mem_db();
        seed_one(&db, "old", "o-old");

        // Every variant fails a condition: one draft, one not Commander-legal.
        let draft =
            ok_variant("a", "C", &[("A", "oa")]).replace(r#""status":"OK""#, r#""status":"NW""#);
        let illegal = ok_variant("b", "C", &[("B", "ob")])
            .replace(r#""commander":true"#, r#""commander":false"#);
        let file = parse(&document(&[draft, illegal]));
        assert!(file.combos.is_empty());

        let err = store(&db, &file, Some("W/\"new\""), 1_800_000_000, &mut |_, _| {}).unwrap_err();

        assert!(
            matches!(
                err,
                ComboError::Empty {
                    skipped: 2,
                    seen: 2
                }
            ),
            "{err}"
        );
        assert_eq!(err.kind(), crate::errors::Kind::Parse);

        let conn = crate::db::lock_blocking(&db);
        let kept: i64 = conn
            .query_row("SELECT count(*) FROM combos", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kept, 1, "the seeded combo is untouched");
        // And no watermark was written, so the next run cannot 304 past this.
        assert_eq!(read_meta(&conn), None);
        // Not even a staging table was created: the refusal happens before the first one.
        let staging: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name LIKE 'combo%_staging'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(staging, 0);
    }

    /// The watermark that a later check reads: the file's own stamp, the ETag to replay, and
    /// how many variants were dropped. Both time columns are written by one ingest, because an
    /// ingest is also a check.
    #[test]
    fn an_ingest_stores_the_file_stamp_the_etag_and_the_skipped_count() {
        let db = mem_db();
        let good = ok_variant("good", "P", &[("A", "oa")]);
        let bad =
            ok_variant("bad", "P", &[("B", "ob")]).replace(r#""status":"OK""#, r#""status":"E""#);
        let file = parse(&document(&[good, bad]));

        store(&db, &file, Some("W/\"v1\""), 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let meta = read_meta(&conn).unwrap();
        assert_eq!(meta.etag.as_deref(), Some("W/\"v1\""));
        assert_eq!(meta.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        assert_eq!(meta.fetched_at, Some(1_800_000_000));
        assert_eq!(meta.checked_at, Some(1_800_000_000));
        let skipped: i64 = conn
            .query_row("SELECT skipped FROM combo_meta WHERE id = 1", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(skipped, 1);
        assert!(is_populated(&conn), "and the ETag may now be replayed");
        drop(conn);

        // **A second ingest replaces the watermark rather than leaving the first standing.**
        // The row is `CHECK (id = 1)`, so every run after the first lands on a conflict — and
        // a version of this that only inserted would keep re-fetching a file it already held
        // while reporting last week's stamp, with nothing anywhere to say so.
        let later = parse(&document(&[ok_variant("other", "R", &[("C", "oc")])]));
        store(&db, &later, Some("W/\"v2\""), 1_800_000_600, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let meta = read_meta(&conn).unwrap();
        assert_eq!(meta.etag.as_deref(), Some("W/\"v2\""));
        assert_eq!(meta.fetched_at, Some(1_800_000_600));
        let count: i64 = conn
            .query_row("SELECT combo_count FROM combo_meta WHERE id = 1", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(count, 1);
    }

    /// **The stored ETag describes a file, not this database.** Replaying it over empty tables
    /// earns a 304 for a database with nothing in it, and no amount of refreshing gets past
    /// that — the rows would be gone, the watermark would insist they were current, and every
    /// weekly check from then on would agree. `tags` shipped that bug once already.
    #[test]
    fn a_stored_etag_is_only_replayed_when_there_are_rows_behind_it() {
        assert_eq!(conditional_etag(Some("W/\"v1\""), true), Some("W/\"v1\""));
        assert_eq!(
            conditional_etag(Some("W/\"v1\""), false),
            None,
            "empty tables mean a full fetch, whatever the watermark says"
        );
        assert_eq!(conditional_etag(None, true), None);
    }

    /// **A launch fetches the combos, including on a database that has never asked for them.**
    /// This test used to pin the opposite rule, and its name was that rule's whole argument:
    /// combos were the fourth bracket signal, so a first run left them alone. What replaced it
    /// is `tags::{oracle,art}`'s rule — a readout that silently reads three signals instead of
    /// four, until somebody finds a button they have no reason to look for, is the worse
    /// failure. Staleness is the only question left, and never-asked is stale by definition.
    #[test]
    fn a_launch_fetches_the_combos_even_when_it_has_never_asked_for_them() {
        assert!(
            due_at_startup(None, 1_800_000_000),
            "no watermark at all: never asked, and due"
        );

        let asked_but_never_ingested = ComboMeta {
            etag: None,
            stamp: None,
            fetched_at: None,
            checked_at: Some(1_000),
        };
        assert!(
            due_at_startup(Some(&asked_but_never_ingested), 1_800_000_000),
            "a watermark with no fetch behind it goes stale like any other, rather than \
             exempting the database forever"
        );

        let ingested = ComboMeta {
            etag: Some("W/\"v1\"".into()),
            stamp: None,
            fetched_at: Some(1_800_000_000),
            checked_at: Some(1_800_000_000),
        };
        assert!(
            !due_at_startup(Some(&ingested), 1_800_000_060),
            "checked a minute ago: fetching uninvited is not fetching every launch"
        );
        assert!(
            due_at_startup(Some(&ingested), 1_800_000_000 + 7 * 86_400),
            "a week on, the file has earned another look"
        );
        assert!(
            due_at_startup(Some(&ingested), 1_799_000_000),
            "checked in the future — the clock moved — and stale is the safe reading"
        );
    }

    /// **A clear is a clear: the combos, the cards they name and the watermark.** What is left
    /// is exactly the never-ingested state the rest of the module is written against, which is
    /// why the `combo_meta` row is deleted rather than having its columns blanked.
    #[test]
    fn clearing_the_combos_leaves_a_never_ingested_database() {
        let db = mem_db();
        let file = parse(&document(&[ok_variant(
            "c1",
            "P",
            &[("A", "oa"), ("B", "ob")],
        )]));
        store(&db, &file, Some("W/\"v1\""), 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        assert!(read_meta(&conn).is_some(), "a watermark to clear");
        assert_eq!(read_status(&conn, 1_800_000_060).combos, 1);

        clear_combos(&conn).unwrap();

        assert_eq!(
            read_meta(&conn),
            None,
            "the watermark row is gone, not blanked"
        );
        assert_eq!(
            read_status(&conn, 1_800_000_060),
            ComboStatus {
                combos: 0,
                cards: 0,
                stamp: None,
                fetched_at: None,
                checked_at: None,
                stale: true,
            },
            "which is the answer a database that never ingested gives"
        );
        let combos: i64 = conn
            .query_row("SELECT count(*) FROM combos", [], |r| r.get(0))
            .unwrap();
        let cards: i64 = conn
            .query_row("SELECT count(*) FROM combo_cards", [], |r| r.get(0))
            .unwrap();
        assert_eq!((combos, cards), (0, 0), "both tables, not just the parent");

        // And `clear`, which the command calls, answers that same status, rather than
        // leaving the page to ask a second time what the press did.
        assert_eq!(
            clear(&conn).unwrap(),
            read_status(&conn, 1_800_000_060),
            "`clear` is `clear_combos` plus the answer, and clearing twice is not an error"
        );
    }

    /// **The child table is emptied by its own statement and not by a cascade.**
    /// `combo_cards.combo_id` is `ON DELETE CASCADE`, but `PRAGMA foreign_keys` is
    /// per-connection and nothing about [`clear_combos`]' signature says who set it — so this
    /// runs on a connection with it off, which is the one where a clear leaning on the cascade
    /// leaves a table full of rows whose combos are gone.
    #[test]
    fn a_clear_empties_the_card_table_with_foreign_keys_off() {
        let db = mem_db();
        seed_one(&db, "c1", "oa");
        let conn = crate::db::lock_blocking(&db);
        conn.pragma_update(None, "foreign_keys", false).unwrap();

        clear_combos(&conn).unwrap();

        let cards: i64 = conn
            .query_row("SELECT count(*) FROM combo_cards", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cards, 0, "no orphans, whatever the pragma says");
    }

    /// **A cleared database really re-downloads, and that is what makes the clear honest.**
    /// The stored ETag describes a *file*: replayed over empty tables it earns a 304 that no
    /// amount of refreshing gets past. [`conditional_etag`] asks whether there are rows rather
    /// than whether there is a watermark, so a clear cannot leave a database that is told
    /// nothing has changed while holding nothing at all — the round trip below is that
    /// promise, from a stored ETag to an unconditional fetch.
    #[test]
    fn after_a_clear_the_stored_etag_is_not_replayed() {
        let db = mem_db();
        let file = parse(&document(&[ok_variant("c1", "P", &[("A", "oa")])]));
        store(&db, &file, Some("W/\"v1\""), 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let stored = read_meta(&conn).unwrap().etag;
        assert_eq!(stored.as_deref(), Some("W/\"v1\""));
        assert_eq!(
            conditional_etag(stored.as_deref(), is_populated(&conn)),
            Some("W/\"v1\""),
            "with rows behind it, the ETag is worth replaying"
        );

        clear_combos(&conn).unwrap();

        assert!(!is_populated(&conn), "nothing behind it any more");
        assert_eq!(
            conditional_etag(stored.as_deref(), is_populated(&conn)),
            None,
            "so the next fetch is unconditional, whatever a watermark ever said"
        );
    }

    /// A gzipped file goes in the front of the ingest and rows come out the other end — the
    /// one test that proves the decompressor, the parse and the write are wired to each other.
    #[test]
    fn a_gzipped_file_ingests_end_to_end() {
        let db = mem_db();
        let path = gz_fixture(
            &document(&[ok_variant("z", "S", &[("A", "oa"), ("B", "ob")])]),
            "endtoend",
        );

        let done = ingest_gz(&db, &path, Some("W/\"gz\""), 1_800_000_000, &mut |_, _| {}).unwrap();

        assert_eq!(done.combos, 1);
        assert_eq!(done.cards, 2);
        let _ = std::fs::remove_file(&path);
    }

    // ---- the match --------------------------------------------------------------------

    /// **Every named card, or no answer.** A combo the deck is one card short of is not a
    /// combo the deck has, and a combo with unresolvable templates still matches on its named
    /// cards — it is reported as *possible*, which is what `templateCount` is for.
    #[test]
    fn a_combo_matches_only_when_every_card_is_present() {
        let db = mem_db();
        {
            let conn = crate::db::lock_blocking(&db);
            seed_card(&conn, "p-thassa", "o-thassa", "Thassa's Oracle");
            seed_card(&conn, "p-dc", "o-dc", "Demonic Consultation");
            seed_card(&conn, "p-kiki", "o-kiki", "Kiki-Jiki");
        }
        let both = ok_variant(
            "both",
            "R",
            &[
                ("Thassa's Oracle", "o-thassa"),
                ("Demonic Consultation", "o-dc"),
            ],
        );
        let missing = ok_variant(
            "missing",
            "P",
            &[("Thassa's Oracle", "o-thassa"), ("Not Owned", "o-nope")],
        );
        let templated = r#"{"id":"templated","status":"OK","bracketTag":"S",
            "legalities":{"commander":true},
            "uses":[{"card":{"name":"Kiki-Jiki","oracleId":"o-kiki"},"quantity":1}],
            "requires":[{"template":{"name":"a creature with a tap ability"}}],
            "produces":[{"feature":{"name":"Infinite tokens"}}]}"#;
        let file = parse(&document(&[both, missing, templated.to_owned()]));
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let deck = vec![
            "p-thassa".to_owned(),
            "p-dc".to_owned(),
            "p-kiki".to_owned(),
        ];
        let found = match_combos(&conn, &deck).unwrap();

        assert_eq!(
            found.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(),
            vec!["both", "templated"],
            "the one card the deck is missing keeps `missing` out"
        );
        assert_eq!(found[0].template_count, 0);
        assert_eq!(
            found[0].cards,
            vec![
                "Thassa's Oracle".to_owned(),
                "Demonic Consultation".to_owned()
            ],
            "the names come back in the file's order"
        );
        assert_eq!(found[0].bracket_tag, "R");
        assert_eq!(found[0].produces, "Infinite mana");
        assert_eq!(
            found[1].template_count, 1,
            "a templated combo matches on its named cards and says it cannot be confirmed"
        );

        // Take one card away and the two-card combo goes with it.
        let shorter = vec!["p-thassa".to_owned(), "p-kiki".to_owned()];
        assert_eq!(
            match_combos(&conn, &shorter)
                .unwrap()
                .iter()
                .map(|c| c.id.as_str())
                .collect::<Vec<_>>(),
            vec!["templated"]
        );
    }

    /// **The names come back in the file's order**, which is what the wire promises and what a
    /// reader comparing a combo against Spellbook's own page needs. `combo_cards` carries no
    /// ordinal column, so the whole of the mechanism is: insert in the order the file listed,
    /// read back by `rowid`, and let the swap's rename carry the rowids over.
    ///
    /// Three cards, deliberately in an order that is neither alphabetical nor its reverse — with
    /// two, a sort by name is indistinguishable from the file's order half the time.
    #[test]
    fn the_stored_card_names_come_back_in_the_files_order() {
        let db = mem_db();
        {
            let conn = crate::db::lock_blocking(&db);
            seed_card(&conn, "p-basalt", "o-basalt", "Basalt Monolith");
            seed_card(&conn, "p-ashnod", "o-ashnod", "Ashnod's Altar");
            seed_card(&conn, "p-curio", "o-curio", "Cloudstone Curio");
        }
        let three = ok_variant(
            "three",
            "P",
            &[
                ("Basalt Monolith", "o-basalt"),
                ("Ashnod's Altar", "o-ashnod"),
                ("Cloudstone Curio", "o-curio"),
            ],
        );
        let file = parse(&document(&[three]));
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let found = match_combos(
            &conn,
            &[
                "p-curio".to_owned(),
                "p-basalt".to_owned(),
                "p-ashnod".to_owned(),
            ],
        )
        .unwrap();

        assert_eq!(
            found[0].cards,
            vec![
                "Basalt Monolith".to_owned(),
                "Ashnod's Altar".to_owned(),
                "Cloudstone Curio".to_owned(),
            ],
            "the file's order, not the deck's and not the alphabet's"
        );
    }

    /// A combo that names the same card twice matches a deck holding one copy of it, which is
    /// the whole reason `card_count` is a distinct count.
    #[test]
    fn a_combo_naming_one_card_twice_matches_a_deck_holding_it_once() {
        let db = mem_db();
        {
            let conn = crate::db::lock_blocking(&db);
            seed_card(&conn, "p-kiki", "o-kiki", "Kiki-Jiki");
        }
        let twice = r#"{"id":"twice","status":"OK","bracketTag":"S","legalities":{"commander":true},
            "uses":[{"card":{"name":"Kiki-Jiki","oracleId":"o-kiki"},"quantity":1},
                    {"card":{"name":"Kiki-Jiki","oracleId":"o-kiki"},"quantity":1}],
            "requires":[],"produces":[]}"#;
        let file = parse(&document(&[twice.to_owned()]));
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let found = match_combos(&conn, &["p-kiki".to_owned()]).unwrap();

        assert_eq!(found.len(), 1);
        assert_eq!(found[0].cards.len(), 2, "both rows are named to the reader");
    }

    /// The bound on the list, and the two things that are not a refusal: an empty list, and a
    /// list that is long only because it repeats itself.
    #[test]
    fn the_card_list_is_capped_with_a_sentence() {
        let db = mem_db();
        let conn = crate::db::lock_blocking(&db);

        assert_eq!(match_combos(&conn, &[]).unwrap(), Vec::new());
        assert_eq!(
            match_combos(&conn, &["   ".to_owned(), String::new()]).unwrap(),
            Vec::new(),
            "blank ids are not cards"
        );

        let repeated = vec!["p-one".to_owned(); MAX_CARD_IDS + 50];
        assert!(
            match_combos(&conn, &repeated).is_ok(),
            "one card asked about many times is one card"
        );

        let too_many: Vec<String> = (0..=MAX_CARD_IDS).map(|i| format!("p{i}")).collect();
        assert_eq!(
            match_combos(&conn, &too_many),
            Err(TOO_MANY_CARDS.to_owned())
        );
    }

    /// A database that has never ingested answers `[]` rather than failing, so
    /// `DeckBracket` needs no guard around the query — only around what it *says* about the
    /// answer, which is `combosStatus`' job.
    #[test]
    fn a_database_with_no_combos_answers_an_empty_list() {
        let db = mem_db();
        let conn = crate::db::lock_blocking(&db);
        seed_card(&conn, "p-a", "o-a", "A Card");

        assert_eq!(
            match_combos(&conn, &["p-a".to_owned()]).unwrap(),
            Vec::new()
        );
    }

    // ---- one card's combos ------------------------------------------------------------

    /// A `cards` row carrying everything the default-printing tie-break sorts on.
    fn seed_printing(
        conn: &Connection,
        id: &str,
        oracle: &str,
        name: &str,
        set_code: &str,
        collector_number: &str,
        released_at: &str,
    ) {
        conn.execute(
            "INSERT INTO cards (id, oracle_id, name, set_code, collector_number, lang, layout,
                                released_at, raw)
             VALUES (?1, ?2, ?3, ?4, ?5, 'en', 'normal', ?6, '{}')",
            params![id, oracle, name, set_code, collector_number, released_at],
        )
        .unwrap();
    }

    /// Copies of one printing in the reader's collection.
    ///
    /// `finish` and `folder` are two of the eleven grain terms, so two calls differing only in
    /// either are two rows rather than a UNIQUE violation — which is what lets one card be
    /// owned in two finishes across two printings and in two places at once.
    fn own(conn: &Connection, card_id: &str, finish: &str, quantity: i64, folder: Option<i64>) {
        conn.execute(
            "INSERT INTO collection_entries (card_id, set_code, collector_number, lang, finish,
                                             condition, quantity, folder_id, created_at,
                                             updated_at)
                  VALUES (?1, 'tst', '1', 'en', ?2, 'NM', ?3, ?4, 0, 0)",
            params![card_id, finish, quantity, folder],
        )
        .unwrap();
    }

    /// [`ok_variant`] with the one field every ordering assertion below turns on. `None` is the
    /// unranked combo the wire really sends, which SQLite sorts first and `DESC` puts last.
    fn ranked_variant(id: &str, popularity: Option<i64>, cards: &[(&str, &str)]) -> String {
        let pop = popularity.map_or("null".to_owned(), |p| p.to_string());
        let uses: Vec<String> = cards.iter().map(|(n, o)| uses(n, o)).collect();
        format!(
            r#"{{"id":"{id}","status":"OK","bracketTag":"P","identity":"C",
                 "popularity":{pop},"legalities":{{"commander":true}},
                 "uses":[{}],"requires":[],
                 "produces":[{{"feature":{{"name":"Infinite mana"}}}}],
                 "manaNeeded":"{{6}}"}}"#,
            uses.join(",")
        )
    }

    /// Six combos naming `o-altar`, one that does not, and a reader who owns two of the four
    /// cards involved.
    ///
    /// **Every list here disagrees with every list asserted against it.** The variants are
    /// stored in an order that is neither the expected answer nor its reverse nor sorted by id,
    /// because a fixture already in the right order is green against an implementation that
    /// does no sorting at all; the pieces of `c3b` are stored with the *unsynced* card in the
    /// middle, so a `LEFT JOIN` turned into a `JOIN` shifts the two around it rather than
    /// merely losing one off the end; and two printings of one card differ on release date
    /// while two others differ only on set code, so each half of the tie-break is measured on
    /// its own.
    ///
    /// | combo | cards | popularity | every piece owned |
    /// | --- | --- | --- | --- |
    /// | `c2a` | Altar, Basalt | 10 | yes |
    /// | `c2z` | Altar, Basalt | 10 | yes |
    /// | `c2b` | Altar, Curio | 90 | no |
    /// | `c3a` | Altar, Basalt, Curio | 50 | no |
    /// | `c3b` | Altar, Chaos Orb, Basalt | — | no |
    /// | `c4` | Altar, Basalt, Curio, Sword | 20 | no |
    /// | `cnone` | Basalt, Curio | 99 | — (does not name the Altar) |
    fn card_combo_db() -> Mutex<Connection> {
        let db = mem_db();
        {
            let conn = crate::db::lock_blocking(&db);
            seed_printing(
                &conn,
                "p-altar",
                "o-altar",
                "Ashnod's Altar",
                "atq",
                "12",
                "1994-03-04",
            );
            // Two printings a decade apart: `released_at DESC` is what picks between them.
            seed_printing(
                &conn,
                "p-basalt-old",
                "o-basalt",
                "Basalt Monolith",
                "zzz",
                "1",
                "2000-01-01",
            );
            seed_printing(
                &conn,
                "p-basalt-new",
                "o-basalt",
                "Basalt Monolith",
                "aaa",
                "9",
                "2020-01-01",
            );
            // Two printings released the same day: only `set_code ASC` can separate them.
            seed_printing(
                &conn,
                "p-curio-b",
                "o-curio",
                "Cloudstone Curio",
                "bbb",
                "5",
                "2010-01-01",
            );
            seed_printing(
                &conn,
                "p-curio-a",
                "o-curio",
                "Cloudstone Curio",
                "aaa",
                "5",
                "2010-01-01",
            );
            // A locked display case, and the Altar sleeved into it.
            conn.execute(
                "INSERT INTO collection_folders (id, name, kind, sort_order, created_at,
                                                 updated_at, locked)
                      VALUES (7, 'Display case', 'user', 0, 0, 0, 1)",
                [],
            )
            .unwrap();
            own(&conn, "p-altar", "nonfoil", 2, Some(7));
            own(&conn, "p-basalt-old", "nonfoil", 3, None);
            own(&conn, "p-basalt-new", "foil", 1, None);
        }

        let altar = ("Ashnod's Altar", "o-altar");
        let basalt = ("Basalt Monolith", "o-basalt");
        let curio = ("Cloudstone Curio", "o-curio");
        let orb = ("Chaos Orb", "o-nothing");
        let sword = ("Sword of Nothing", "o-unsynced");
        let variants = vec![
            ranked_variant("c3b", None, &[altar, orb, basalt]),
            ranked_variant("c4", Some(20), &[altar, basalt, curio, sword]),
            ranked_variant("c2z", Some(10), &[altar, basalt]),
            ranked_variant("c2a", Some(10), &[altar, basalt]),
            ranked_variant("c3a", Some(50), &[altar, basalt, curio]),
            ranked_variant("c2b", Some(90), &[altar, curio]),
            ranked_variant("cnone", Some(99), &[basalt, curio]),
        ];
        let file = parse(&document(&variants));
        assert_eq!(file.combos.len(), 7, "the fixture itself must have stored");
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();
        db
    }

    // ---- one card away ----------------------------------------------------------------

    /// A printing with the two columns a filter reads: its colour identity and its legality
    /// mask (`commander` is the only format these tests turn on).
    fn seed_legal_card(
        conn: &Connection,
        id: &str,
        oracle: &str,
        name: &str,
        identity: &str,
        commander_legal: bool,
    ) {
        seed_card(conn, id, oracle, name);
        let mask = if commander_legal {
            crate::legalities::bit("commander").unwrap() as i64
        } else {
            0
        };
        conn.execute(
            "UPDATE cards SET color_identity = ?2, legal_mask = ?3 WHERE id = ?1",
            params![id, identity, mask],
        )
        .unwrap();
    }

    fn stored(variants: &[String]) -> Mutex<Connection> {
        let db = mem_db();
        let file = parse(&document(variants));
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();
        db
    }

    fn held_ids(page: &HeldCombosPage) -> Vec<&str> {
        page.combos.iter().map(|c| c.id.as_str()).collect()
    }

    /// `(printing id, oracle id, name, colour identity, legal in commander)` rows.
    fn legal_cards(conn: &Connection, rows: &[(&str, &str, &str, &str, bool)]) {
        for (id, oracle, name, identity, legal) in rows {
            seed_legal_card(conn, id, oracle, name, identity, *legal);
        }
    }

    const A: (&str, &str) = ("Card A", "o-a");
    const B: (&str, &str) = ("Card B", "o-b");
    const C: (&str, &str) = ("Card C", "o-c");

    fn abc(conn: &Connection) {
        legal_cards(
            conn,
            &[
                ("p-a", "o-a", "Card A", "U", true),
                ("p-b", "o-b", "Card B", "U", true),
                ("p-c", "o-c", "Card C", "U", true),
            ],
        );
    }

    #[test]
    fn a_deck_one_card_away_is_told_the_missing_card() {
        let db = stored(&[ranked_variant("tri", Some(5), &[A, B, C])]);
        let conn = crate::db::lock_blocking(&db);
        abc(&conn);
        let deck = vec!["p-a".to_owned(), "p-b".to_owned()];
        let page = near_combos(&conn, &deck, None, None, 20, 0).unwrap();

        assert_eq!(page.total, 1);
        let got = &page.combos[0];
        assert_eq!(got.id, "tri");
        assert_eq!(got.cards, vec!["Card A", "Card B", "Card C"]);
        assert_eq!(got.produces, "Infinite mana");
        assert_eq!(got.popularity, Some(5));
        let missing = got
            .missing
            .as_ref()
            .expect("a near combo names its missing card");
        assert_eq!(missing.oracle_id, "o-c");
        assert_eq!(missing.name, "Card C");
        assert_eq!(missing.card_id.as_deref(), Some("p-c"));
        assert_eq!(missing.owned, 0);

        own(&conn, "p-c", "foil", 2, None);
        let page = near_combos(&conn, &deck, None, None, 20, 0).unwrap();
        assert_eq!(page.combos[0].missing.as_ref().unwrap().owned, 2);
    }

    #[test]
    fn a_complete_combo_is_not_one_card_away() {
        let db = stored(&[
            ranked_variant("tri", Some(5), &[A, B, C]),
            ranked_variant("solo", Some(9), &[A]),
        ]);
        let conn = crate::db::lock_blocking(&db);
        abc(&conn);
        let all = vec!["p-a".to_owned(), "p-b".to_owned(), "p-c".to_owned()];
        assert_eq!(
            near_combos(&conn, &all, None, None, 20, 0).unwrap().total,
            0
        );
        // A one-card combo has no "one away": a deck holding none of it is not one short.
        let page = near_combos(&conn, &["p-b".to_owned()], None, None, 20, 0).unwrap();
        assert_eq!(page.total, 0, "{:?}", held_ids(&page));
        assert_eq!(near_combos(&conn, &[], None, None, 20, 0).unwrap().total, 0);
    }

    #[test]
    fn a_missing_card_the_deck_cannot_play_is_not_offered() {
        let db = stored(&[ranked_variant("tri", Some(5), &[A, B, C])]);
        let conn = crate::db::lock_blocking(&db);
        legal_cards(
            &conn,
            &[
                ("p-a", "o-a", "Card A", "U", true),
                ("p-b", "o-b", "Card B", "U", true),
                ("p-c", "o-c", "Card C", "R", false),
            ],
        );
        let deck = vec!["p-a".to_owned(), "p-b".to_owned()];
        let total = |f: Option<&str>, i: Option<&str>| {
            near_combos(&conn, &deck, f, i, 20, 0).unwrap().total
        };
        assert_eq!(total(None, None), 1, "no filter, no refusal");
        assert_eq!(total(Some("commander"), None), 0, "not legal in commander");
        conn.execute(
            "UPDATE cards SET legal_mask = ?1 WHERE id = 'p-c'",
            [crate::legalities::bit("commander").unwrap() as i64],
        )
        .unwrap();
        assert_eq!(total(Some("commander"), None), 1);
        assert_eq!(total(Some("commander"), Some("UB")), 0, "red is outside UB");
        assert_eq!(total(Some("commander"), Some("UR")), 1);
        assert_eq!(total(None, Some("")), 1, "a blank identity is no filter");
        assert_eq!(total(None, Some("C")), 0, "red is not colourless");
        conn.execute("UPDATE cards SET color_identity = '' WHERE id = 'p-c'", [])
            .unwrap();
        assert_eq!(total(None, Some("C")), 1);
    }

    #[test]
    fn a_combo_whose_missing_card_is_not_in_the_corpus_is_left_out() {
        let db = stored(&[ranked_variant("tri", Some(5), &[A, B, C])]);
        let conn = crate::db::lock_blocking(&db);
        legal_cards(
            &conn,
            &[
                ("p-a", "o-a", "Card A", "U", true),
                ("p-b", "o-b", "Card B", "U", true),
            ],
        );
        let deck = vec!["p-a".to_owned(), "p-b".to_owned()];
        let page = near_combos(&conn, &deck, None, None, 20, 0).unwrap();
        assert_eq!((page.total, page.combos.len()), (0, 0));
    }

    #[test]
    fn the_collection_holds_complete_and_near_combos() {
        let db = stored(&[
            ranked_variant("whole", Some(1), &[A, B]),
            ranked_variant("near", Some(1), &[A, C]),
        ]);
        let conn = crate::db::lock_blocking(&db);
        abc(&conn);
        own(&conn, "p-a", "nonfoil", 1, None);
        own(&conn, "p-b", "nonfoil", 1, None);

        let whole = collection_combos(&conn, false, None, None, 20, 0).unwrap();
        assert_eq!(held_ids(&whole), vec!["whole"]);
        assert_eq!(whole.total, 1);
        assert_eq!(whole.combos[0].missing, None);

        let near = collection_combos(&conn, true, None, None, 20, 0).unwrap();
        assert_eq!(held_ids(&near), vec!["near"]);
        let missing = near.combos[0].missing.as_ref().unwrap();
        assert_eq!((missing.oracle_id.as_str(), missing.owned), ("o-c", 0));
        assert_eq!(missing.card_id.as_deref(), Some("p-c"));

        let none = collection_combos(&conn, true, Some("modern"), None, 20, 0).unwrap();
        assert_eq!(none.total, 0, "p-c is legal in commander alone");
        let some = collection_combos(&conn, true, Some("commander"), Some("U"), 20, 0).unwrap();
        assert_eq!(some.total, 1);
    }

    /// A digital printing newer than the paper one is the "newest printing", and that must not
    /// make the card unplayable: `paper_only` stays off for the missing card.
    #[test]
    fn a_missing_card_whose_newest_printing_is_digital_is_still_offered() {
        let db = stored(&[ranked_variant("tri", Some(5), &[A, B, C])]);
        let conn = crate::db::lock_blocking(&db);
        abc(&conn);
        conn.execute(
            "UPDATE cards SET released_at = '2000-01-01' WHERE id = 'p-c'",
            [],
        )
        .unwrap();
        seed_legal_card(&conn, "p-c-arena", "o-c", "Card C", "U", true);
        conn.execute(
            "UPDATE cards SET is_paper = 0, released_at = '2020-01-01' WHERE id = 'p-c-arena'",
            [],
        )
        .unwrap();
        let deck = vec!["p-a".to_owned(), "p-b".to_owned()];
        let page = near_combos(&conn, &deck, Some("commander"), Some("U"), 20, 0).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(
            page.combos[0].missing.as_ref().unwrap().card_id.as_deref(),
            Some("p-c-arena"),
            "the piece still names the newest printing"
        );
    }

    /// The store keeps two rows for a card a combo names twice; one combo is one answer.
    #[test]
    fn a_combo_naming_the_missing_card_twice_is_offered_once() {
        let db = stored(&[ranked_variant("twice", Some(5), &[A, C, C])]);
        let conn = crate::db::lock_blocking(&db);
        abc(&conn);
        let page = near_combos(&conn, &["p-a".to_owned()], None, None, 20, 0).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(held_ids(&page), vec!["twice"]);
        assert_eq!(page.combos[0].missing.as_ref().unwrap().oracle_id, "o-c");
    }

    #[test]
    fn a_long_list_pages_without_repeats() {
        let variants: Vec<String> = (0..30)
            .map(|i| {
                let id = format!("n{i:02}");
                let oracle = format!("o-x{i:02}");
                let name = format!("Extra {i:02}");
                ranked_variant(&id, Some(i % 4), &[A, (name.as_str(), oracle.as_str())])
            })
            .collect();
        let db = stored(&variants);
        let conn = crate::db::lock_blocking(&db);
        legal_cards(&conn, &[("p-a", "o-a", "Card A", "U", true)]);
        for i in 0..30 {
            seed_legal_card(
                &conn,
                &format!("p-x{i:02}"),
                &format!("o-x{i:02}"),
                &format!("Extra {i:02}"),
                "U",
                true,
            );
        }
        let deck = vec!["p-a".to_owned()];
        let mut seen = Vec::new();
        for offset in [0, 10, 20] {
            let page = near_combos(&conn, &deck, None, None, 10, offset).unwrap();
            assert_eq!(page.total, 30);
            assert_eq!(page.combos.len(), 10);
            seen.extend(page.combos.iter().map(|c| c.id.clone()));
        }
        let mut distinct = seen.clone();
        distinct.sort();
        distinct.dedup();
        assert_eq!(distinct.len(), 30, "{seen:?}");
        // `popularity DESC`, then the id: the 3s come first.
        assert_eq!(seen[0], "n03");

        let too_many: Vec<String> = (0..=MAX_CARD_IDS).map(|i| format!("p{i}")).collect();
        assert_eq!(
            near_combos(&conn, &too_many, None, None, 10, 0).unwrap_err(),
            TOO_MANY_CARDS
        );
    }

    /// A card's combos produce different things, so the filter has something to separate.
    fn produces_db() -> Mutex<Connection> {
        let db = mem_db();
        let combo = |id: &str, produces: &str| {
            format!(
                r#"{{"id":"{id}","status":"OK","bracketTag":"P","identity":"C",
                     "legalities":{{"commander":true}},
                     "uses":[{{"card":{{"name":"Ashnod's Altar","oracleId":"o-altar"}}}}],
                     "requires":[],"produces":[{produces}]}}"#
            )
        };
        let feature = |n: &str| format!(r#"{{"feature":{{"name":"{n}"}},"quantity":1}}"#);
        let file = parse(&document(&[
            combo("mana", &feature("Infinite mana")),
            combo(
                "colorless",
                &format!(
                    "{},{}",
                    feature("Infinite colorless mana"),
                    feature("Win the game")
                ),
            ),
            combo("etb", &feature("Infinite ETB")),
            combo(
                "storm",
                &format!("{},{}", feature("Mana"), feature("Infinite storm")),
            ),
        ]));
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();
        db
    }

    #[test]
    fn one_combo_reads_whole_with_its_pieces_and_owned_counts() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);
        let listed = card_combos(&conn, "o-altar", None, None, None, false, 25, 0).unwrap();
        for want in &listed.combos {
            assert_eq!(combo_by_id(&conn, &want.id).unwrap().as_ref(), Some(want));
        }
        let c4 = combo_by_id(&conn, "c4").unwrap().unwrap();
        assert_eq!(c4.pieces.len(), 4);
        assert_eq!(c4.pieces[0].name, "Ashnod's Altar");
        assert_eq!(c4.pieces[1].owned, 4, "Basalt: 3 + 1 across printings");
        assert_eq!(combo_by_id(&conn, "nope").unwrap(), None);
    }

    #[test]
    fn a_card_s_combos_narrow_to_what_they_produce() {
        let db = produces_db();
        let conn = crate::db::lock_blocking(&db);
        let ask =
            |p: Option<&str>| card_combos(&conn, "o-altar", None, p, None, false, 25, 0).unwrap();
        let mut got: Vec<String> = ask(Some("infinite mana"))
            .combos
            .iter()
            .map(|c| c.id.clone())
            .collect();
        got.sort();
        assert_eq!(
            got,
            ["colorless", "mana", "storm"],
            "any order, across lines, case-folded"
        );
        let page = ask(Some("INFINITE   Mana"));
        assert_eq!(page.matching, 3);
        assert_eq!(page.total, 4, "total is the card's own census");
        assert_eq!(page.by_card_count.iter().map(|b| b.combos).sum::<i64>(), 3);
        assert_eq!(ask(None).combos.len(), 4);
        assert_eq!(ask(Some("  ")).combos.len(), 4);
        assert_eq!(ask(Some("zzz")).combos.len(), 0);
    }

    fn ids(page: &CardCombosPage) -> Vec<&str> {
        page.combos.iter().map(|c| c.id.as_str()).collect()
    }

    /// **Smallest first, then most played, then the id** — and the combo the card is not in
    /// never appears at all.
    ///
    /// The fixture stores them in a sixth order on purpose: with the rows already sorted, this
    /// assertion is green against a statement with no `ORDER BY` in it. Each of the three
    /// terms is separable — two sizes, two combos of one size on different popularities, and
    /// two on the *same* popularity that only the id can split.
    #[test]
    fn card_combos_orders_by_size_then_popularity_then_id() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let page = card_combos(&conn, "o-altar", None, None, None, false, 25, 0).unwrap();

        assert_eq!(
            ids(&page),
            vec!["c2b", "c2a", "c2z", "c3a", "c3b", "c4"],
            "size ascending; within a size popularity descending; `c2a` before `c2z` on the id"
        );
        assert_eq!(
            page.combos[4].popularity, None,
            "and an unranked combo sorts last inside its own size, not first"
        );
        assert!(
            !ids(&page).contains(&"cnone"),
            "a combo that does not name the card is not this card's combo"
        );
    }

    /// **Three numbers, three questions, three different values on one call.** `total` is what
    /// the card is in; `matching` is what the filters left; `owned_total` is how much of the
    /// whole set the reader could assemble — and it deliberately ignores the size filter, so
    /// narrowing to two-card combos must not move it.
    ///
    /// 6, 3 and 2 rather than any two of them being equal: a wiring that answered `matching`
    /// with `total`, or `owned_total` with `matching`, passes a fixture where they coincide.
    #[test]
    fn card_combos_counts_total_matching_and_owned_total_as_three_different_numbers() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let page = card_combos(&conn, "o-altar", None, None, Some(2), false, 25, 0).unwrap();

        assert_eq!(page.total, 6, "every combo naming the Altar, unfiltered");
        assert_eq!(page.matching, 3, "the three two-card ones");
        assert_eq!(
            page.owned_total, 2,
            "`c2a` and `c2z`, and the size filter must not touch this"
        );
        assert_eq!(page.combos.len(), 3, "and the page is the matching ones");
        assert_eq!(ids(&page), vec!["c2b", "c2a", "c2z"]);
    }

    /// The histogram is over the set **neither facet has touched**, ascending, and names only
    /// the sizes that occur — a chip row cannot offer a size that would answer nothing.
    ///
    /// A *search* does narrow it, which is the one narrowing that is not a facet;
    /// `a_search_narrows_the_histogram_the_owned_count_and_matching_but_never_total` is that
    /// half and this call passes no needle.
    #[test]
    fn by_card_count_is_ascending_and_names_only_the_sizes_that_occur() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);

        // Asked with a filter on, deliberately: the histogram describes the whole set whatever
        // the page is showing, or the chips would empty themselves as soon as one was pressed.
        let page = card_combos(&conn, "o-altar", None, None, Some(4), true, 25, 0).unwrap();

        assert_eq!(
            page.by_card_count,
            vec![
                ComboCountBucket {
                    cards: 2,
                    combos: 3
                },
                ComboCountBucket {
                    cards: 3,
                    combos: 2
                },
                ComboCountBucket {
                    cards: 4,
                    combos: 1
                },
            ],
            "ascending, and there is no bucket for a size no combo has"
        );
        assert_eq!(page.total, 6);
        assert_eq!(page.matching, 0, "no four-card combo is fully owned");
        assert!(page.combos.is_empty());
    }

    /// The two filters, alone and together, against the page **and** against `matching` —
    /// which have to agree, because one is derived from the histogram and the other is a
    /// `WHERE` clause in a different statement.
    #[test]
    fn the_size_and_owned_filters_narrow_the_page_and_the_matching_count_together() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);
        let ask = |cards: Option<i64>, owned: bool| {
            let page = card_combos(&conn, "o-altar", None, None, cards, owned, 25, 0).unwrap();
            assert_eq!(
                page.matching as usize,
                page.combos.len(),
                "the count and the page disagree for {cards:?}/{owned}"
            );
            ids(&page).iter().map(|s| s.to_string()).collect::<Vec<_>>()
        };

        assert_eq!(ask(None, false).len(), 6);
        assert_eq!(ask(Some(3), false), vec!["c3a", "c3b"]);
        assert_eq!(
            ask(None, true),
            vec!["c2a", "c2z"],
            "the Curio and the two cards with no printing keep the rest out"
        );
        assert_eq!(ask(Some(2), true), vec!["c2a", "c2z"]);
        assert_eq!(ask(Some(3), true), Vec::<String>::new());
        assert_eq!(
            ask(Some(9), false),
            Vec::<String>::new(),
            "a size nothing has"
        );
    }

    /// **Paging walks the one order with no gap and no repeat**, and the limit is clamped
    /// rather than obeyed.
    ///
    /// Three pages of two are concatenated and compared against the whole list, so an `OFFSET`
    /// that was dropped shows up as the first page repeated and a mis-ordered statement shows
    /// up as a set that does not reassemble.
    #[test]
    fn paging_walks_the_order_with_no_gap_and_no_repeat_and_clamps_the_limit() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);
        let all = card_combos(&conn, "o-altar", None, None, None, false, 25, 0).unwrap();
        let whole: Vec<String> = ids(&all).iter().map(|s| s.to_string()).collect();

        let mut walked: Vec<String> = Vec::new();
        for offset in [0, 2, 4, 6] {
            let page = card_combos(&conn, "o-altar", None, None, None, false, 2, offset).unwrap();
            assert_eq!(page.total, 6, "the counts do not move as the page does");
            assert!(page.combos.len() <= 2, "the limit is a limit");
            walked.extend(ids(&page).iter().map(|s| s.to_string()));
        }
        assert_eq!(walked, whole, "no gap and no repeat");

        // The clamp, from both ends. SQLite reads a negative `LIMIT` as *no limit* and a `0`
        // as *nothing*, so an unclamped `limit` fails loudly in one direction and silently in
        // the other; `MAX_PAGE + 50` is the ceiling the caller does not get to raise.
        assert_eq!(
            card_combos(&conn, "o-altar", None, None, None, false, 0, 0)
                .unwrap()
                .combos
                .len(),
            1,
            "a zero is clamped up to one row, not down to none"
        );
        assert_eq!(
            card_combos(&conn, "o-altar", None, None, None, false, -1, 0)
                .unwrap()
                .combos
                .len(),
            1
        );
        assert_eq!(
            card_combos(&conn, "o-altar", None, None, None, false, MAX_PAGE + 50, 0)
                .unwrap()
                .combos
                .len(),
            6,
            "and a page larger than the answer is the answer"
        );
    }

    /// **A combo can name a card this corpus has never synced**, and that is a supported state
    /// rather than a reason to drop the piece: the name and the owned count did not come from
    /// `cards`, so they are still answerable.
    ///
    /// `c3b` stores that card **between** two the corpus does have, so a `LEFT JOIN` written as
    /// a `JOIN` reorders the pieces around it instead of merely shortening the list.
    #[test]
    fn a_piece_the_corpus_has_never_synced_keeps_its_name_and_its_owned_count() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let page = card_combos(&conn, "o-altar", None, None, Some(3), false, 25, 0).unwrap();
        let c3b = page.combos.iter().find(|c| c.id == "c3b").unwrap();

        assert_eq!(
            c3b.pieces
                .iter()
                .map(|p| p.name.as_str())
                .collect::<Vec<_>>(),
            vec!["Ashnod's Altar", "Chaos Orb", "Basalt Monolith"],
            "three pieces, the unsynced one still in the middle where the feed put it"
        );
        let orb = &c3b.pieces[1];
        assert_eq!(orb.oracle_id, "o-nothing");
        assert_eq!(orb.card_id, None, "no `cards` row to name a printing from");
        assert_eq!(orb.owned, 0, "which is an answer, not a gap");
        assert_eq!(orb.quantity, 1);
    }

    /// **The default printing is [`crate::deck_tokens`]' tie-break, and both halves of it are
    /// measured.** The Basalt pair differ on release date; the Curio pair were released the
    /// same day and can only be split by set code.
    #[test]
    fn a_pieces_default_printing_is_the_token_resolvers_tie_break() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let page = card_combos(&conn, "o-altar", None, None, Some(4), false, 25, 0).unwrap();
        let pieces = &page.combos[0].pieces;
        let by_oracle = |o: &str| pieces.iter().find(|p| p.oracle_id == o).unwrap();

        assert_eq!(
            by_oracle("o-basalt").card_id.as_deref(),
            Some("p-basalt-new"),
            "the newest release, not the lowest set code"
        );
        assert_eq!(
            by_oracle("o-curio").card_id.as_deref(),
            Some("p-curio-a"),
            "released the same day, so the lowest set code wins"
        );
    }

    /// **The pieces come back in the feed's order, under their own combo.**
    ///
    /// Two combos on one page whose card lists start with the same card and then diverge, so a
    /// fold that matched pieces to combos by *position* rather than by id files the wrong three
    /// under one of them and still returns the right total number of pieces.
    #[test]
    fn the_pieces_come_back_in_the_feeds_order_under_their_own_combo() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let page = card_combos(&conn, "o-altar", None, None, Some(3), false, 25, 0).unwrap();

        assert_eq!(ids(&page), vec!["c3a", "c3b"]);
        assert_eq!(
            page.combos[0]
                .pieces
                .iter()
                .map(|p| p.oracle_id.as_str())
                .collect::<Vec<_>>(),
            vec!["o-altar", "o-basalt", "o-curio"],
        );
        assert_eq!(
            page.combos[1]
                .pieces
                .iter()
                .map(|p| p.oracle_id.as_str())
                .collect::<Vec<_>>(),
            vec!["o-altar", "o-nothing", "o-basalt"],
            "the feed's order for this combo, which is not the alphabet's and not the other's"
        );
        assert!(
            !page.combos[0].pieces[0].must_be_commander,
            "and the per-piece facts came across with it"
        );
        assert_eq!(page.combos[0].pieces[0].quantity, 1);
    }

    /// **The owned count crosses printings and finishes, and counts a locked binder.**
    ///
    /// Basalt is held as 3 nonfoil of one printing and 1 foil of another — four copies of one
    /// card. The Altar's two copies are sleeved into a locked display case, which is exactly
    /// the row [`Availability::ForDeck`](crate::collection_source::Availability::ForDeck) drops:
    /// a locked folder is a drawer the app stops *offering* from, and this panel is reporting
    /// what the reader owns rather than offering to move any of it.
    #[test]
    fn an_owned_count_crosses_printings_and_finishes_and_counts_a_locked_binder() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let page = card_combos(&conn, "o-altar", None, None, Some(2), false, 25, 0).unwrap();
        let c3 = page.combos.iter().find(|c| c.id == "c3a");
        assert!(c3.is_none(), "the size filter is on");
        let pieces = &page.combos.iter().find(|c| c.id == "c2a").unwrap().pieces;

        assert_eq!(
            pieces
                .iter()
                .map(|p| (p.oracle_id.as_str(), p.owned))
                .collect::<Vec<_>>(),
            vec![("o-altar", 2), ("o-basalt", 4)],
            "two in a locked case, and four across two printings and two finishes"
        );
        let curio = card_combos(&conn, "o-altar", None, None, Some(3), false, 25, 0)
            .unwrap()
            .combos[0]
            .pieces
            .iter()
            .find(|p| p.oracle_id == "o-curio")
            .unwrap()
            .owned;
        assert_eq!(curio, 0, "a printing with a `cards` row and no copies is 0");
    }

    /// **A card the reader owns whose printing carries no `oracle_id` cannot make a combo look
    /// owned.**
    ///
    /// The column is nullable, and one NULL in the owned set turns `piece IN (owned)` into NULL
    /// for every *unowned* piece — which `min()` then skips, reporting a combo the reader
    /// cannot assemble as one they can. This is the empty-set trap this repo has paid for
    /// before, one operator over, and the fence is `k.oracle_id IS NOT NULL`.
    #[test]
    fn an_owned_printing_with_no_oracle_id_cannot_make_a_combo_read_as_owned() {
        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);
        assert_eq!(
            card_combos(&conn, "o-altar", None, None, None, false, 25, 0)
                .unwrap()
                .owned_total,
            2,
            "before: `c2a` and `c2z`"
        );

        conn.execute(
            "INSERT INTO cards (id, name, set_code, collector_number, lang, layout, raw)
                  VALUES ('p-nameless', 'A Token', 'tst', '1', 'en', 'token', '{}')",
            [],
        )
        .unwrap();
        own(&conn, "p-nameless", "nonfoil", 1, None);

        assert_eq!(
            card_combos(&conn, "o-altar", None, None, None, false, 25, 0)
                .unwrap()
                .owned_total,
            2,
            "a NULL oracle id in the collection owns nothing and hides nothing"
        );
        assert_eq!(
            ids(&card_combos(&conn, "o-altar", None, None, None, true, 25, 0).unwrap()),
            vec!["c2a", "c2z"],
            "and the owned page is the same two it was"
        );
    }

    /// **A combo naming the asked-about card twice is one combo, counted once and listed
    /// once.** `combo_cards` really does carry two rows for it — that is what `card_count`
    /// being a distinct count is for — so the hit set has to be a `DISTINCT` one or the
    /// histogram double-counts and the page repeats.
    #[test]
    fn a_combo_naming_the_asked_card_twice_is_counted_and_listed_once() {
        let db = mem_db();
        let twice = r#"{"id":"twice","status":"OK","bracketTag":"S","identity":"R",
            "popularity":5,"legalities":{"commander":true},
            "uses":[{"card":{"name":"Kiki-Jiki","oracleId":"o-kiki"},"quantity":1},
                    {"card":{"name":"Kiki-Jiki","oracleId":"o-kiki"},"quantity":1}],
            "requires":[],"produces":[]}"#;
        let file = parse(&document(&[twice.to_owned()]));
        assert_eq!(file.combos[0].card_count, 1);
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let page = card_combos(&conn, "o-kiki", None, None, None, false, 25, 0).unwrap();

        assert_eq!(page.total, 1);
        assert_eq!(ids(&page), vec!["twice"]);
        assert_eq!(
            page.by_card_count,
            vec![ComboCountBucket {
                cards: 1,
                combos: 1
            }]
        );
        assert_eq!(
            page.combos[0].pieces.len(),
            2,
            "and both rows are still named to the reader"
        );
    }

    /// **An unknown card and a database that has never ingested answer the same empty page,
    /// and neither is an error.** Telling those two apart is `ComboStatus::fetchedAt`'s job —
    /// [`match_combos`]' documented rule, and it holds here for its reason: a reader told
    /// "this card is in no combos" when the truth is "we hold no combos" has been told
    /// something false.
    #[test]
    fn an_unknown_card_and_a_database_with_no_combos_both_answer_an_empty_page() {
        let empty = CardCombosPage {
            total: 0,
            matching: 0,
            owned_total: 0,
            by_card_count: Vec::new(),
            combos: Vec::new(),
        };

        let never = crate::schema::memory_pair();
        assert_eq!(
            card_combos(&never, "o-altar", None, None, None, false, 25, 0).unwrap(),
            empty,
            "never ingested"
        );

        let db = card_combo_db();
        let conn = crate::db::lock_blocking(&db);
        assert_eq!(
            card_combos(&conn, "o-who", None, None, None, false, 25, 0).unwrap(),
            empty,
            "a card no combo names"
        );
        assert_eq!(
            card_combos(&conn, "  ", None, None, None, false, 25, 0).unwrap(),
            empty,
            "and a blank is a card nothing names, rather than a match on everything"
        );
    }

    // ---- one card's combos: the search ------------------------------------------------

    /// Seven combos naming `o-altar`, one that does not, and six pieces chosen so that **every
    /// number the search touches moves by a different amount**.
    ///
    /// | combo | pop | cards | size | names Basalt | every piece owned |
    /// | --- | --- | --- | --- | --- | --- |
    /// | `s2a` | 90 | Altar, `_____ Goblin` | 2 | no | yes |
    /// | `s2b` | 80 | Altar, Basalt Monolith | 2 | **yes** | yes |
    /// | `s3a` | 70 | Altar, Basalt Monolith, Cloudstone Curio | 3 | **yes** | no |
    /// | `s3e` | 70 | Altar, Basalt Monolith, Chaos Orb | 3 | **yes** | no |
    /// | `s3b` | 60 | Altar, `_____ Goblin`, `Discount 50% Off` | 3 | no | yes |
    /// | `s3c` | 50 | Altar, Cloudstone Curio, Chaos Orb | 3 | no | no |
    /// | `s4a` | 40 | Altar, Basalt Monolith, `_____ Goblin`, `Discount 50% Off` | 4 | **yes** | yes |
    /// | `snone` | 30 | Basalt Monolith, Cloudstone Curio | — | — | — |
    ///
    /// Searching `basalt` leaves `total` at **7**, the histogram summing to **4**,
    /// `owned_total` at **2** and — with the two-card chip pressed — `matching` at **1**. Four
    /// numbers, four values, and each one strictly below what the same call answers with no
    /// search (7, 7, 4, 2): a wiring that read any of them off the wrong set lands on a number
    /// that is in this table and is not the one asserted.
    ///
    /// **Two of the six card names are here for the wildcard fence.** `_____ Goblin` is a real
    /// Magic card and the live corpus holds eleven `combo_cards` rows whose names carry an
    /// underscore; nothing in it carries a `%` at all, measured, so `Discount 50% Off` is an
    /// invention against a name Spellbook has not published yet. Under an unescaped
    /// `LIKE '%_%'` or `LIKE '%%%'` both needles match every one of the seven, which is why the
    /// fixture also holds `s3c`, whose names contain neither.
    ///
    /// **`s3a` and `s3e` share a popularity on purpose**, so the searched order is one only the
    /// id can finish and the paging walk below is a real walk.
    fn search_combo_db() -> Mutex<Connection> {
        let db = mem_db();
        {
            let conn = crate::db::lock_blocking(&db);
            for (id, oracle, name) in [
                ("p-altar", "o-altar", "Ashnod's Altar"),
                ("p-basalt", "o-basalt", "Basalt Monolith"),
                ("p-goblin", "o-goblin", "_____ Goblin"),
                ("p-off", "o-off", "Discount 50% Off"),
                ("p-curio", "o-curio", "Cloudstone Curio"),
                ("p-orb", "o-orb", "Chaos Orb"),
            ] {
                seed_printing(&conn, id, oracle, name, "tst", "1", "2020-01-01");
            }
            // Four of the six. The Curio and the Orb are what keep `s3a`, `s3e` and `s3c` out
            // of `owned_total`, and they are in different combos so the owned count and the
            // search narrow along different lines.
            for printing in ["p-altar", "p-basalt", "p-goblin", "p-off"] {
                own(&conn, printing, "nonfoil", 1, None);
            }
        }

        let altar = ("Ashnod's Altar", "o-altar");
        let basalt = ("Basalt Monolith", "o-basalt");
        let goblin = ("_____ Goblin", "o-goblin");
        let off = ("Discount 50% Off", "o-off");
        let curio = ("Cloudstone Curio", "o-curio");
        let orb = ("Chaos Orb", "o-orb");
        let variants = vec![
            // Stored in an order that is neither the answer nor its reverse, for
            // `card_combo_db`'s reason.
            ranked_variant("s3c", Some(50), &[altar, curio, orb]),
            ranked_variant("s4a", Some(40), &[altar, basalt, goblin, off]),
            ranked_variant("s2a", Some(90), &[altar, goblin]),
            ranked_variant("s3e", Some(70), &[altar, basalt, orb]),
            ranked_variant("snone", Some(30), &[basalt, curio]),
            ranked_variant("s2b", Some(80), &[altar, basalt]),
            ranked_variant("s3a", Some(70), &[altar, basalt, curio]),
            ranked_variant("s3b", Some(60), &[altar, goblin, off]),
        ];
        let file = parse(&document(&variants));
        assert_eq!(file.combos.len(), 8, "the fixture itself must have stored");
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();
        db
    }

    /// [`card_combos`] over [`search_combo_db`] with the three narrowings named.
    ///
    /// **`None, None` at a call site is a positional trap**: `search` and `card_count` are
    /// adjacent and both `Option`, so the one spelling that swaps them silently is exactly the
    /// one every default call uses. Every assertion below goes through this, and the compiler
    /// checks the order once.
    fn ask(
        conn: &Connection,
        search: Option<&str>,
        cards: Option<i64>,
        owned_only: bool,
    ) -> CardCombosPage {
        card_combos(conn, "o-altar", search, None, cards, owned_only, 25, 0).unwrap()
    }

    fn bucket_sum(page: &CardCombosPage) -> i64 {
        page.by_card_count.iter().map(|b| b.combos).sum()
    }

    /// **The whole design decision, in four numbers that cannot be confused for one another.**
    ///
    /// A search is the reader changing the *subject*, so the histogram and the owned count —
    /// which are facets *of* that subject and have to predict what pressing them yields — move
    /// with it, while `total` goes on answering the question the card page asks ("this card is
    /// in seven combos") whatever is typed.
    ///
    /// 7, 4, 2 and 1, and each is strictly below the 7, 7, 4 and 2 the same call answers with
    /// no search at all — so a field read off the wrong set lands on a number this test is
    /// already asserting somewhere else.
    #[test]
    fn a_search_narrows_the_histogram_the_owned_count_and_matching_but_never_total() {
        let db = search_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let wide = ask(&conn, None, Some(2), false);
        assert_eq!(wide.total, 7, "every combo naming the Altar");
        assert_eq!(bucket_sum(&wide), 7, "the histogram, unsearched");
        assert_eq!(wide.owned_total, 4, "s2a, s2b, s3b and s4a");
        assert_eq!(wide.matching, 2, "the two two-card ones");

        let narrow = ask(&conn, Some("basalt"), Some(2), false);
        assert_eq!(
            narrow.total, 7,
            "`total` is the card's own census and a search does not change the question it \
             answers"
        );
        assert_eq!(
            narrow.by_card_count,
            vec![
                ComboCountBucket {
                    cards: 2,
                    combos: 1
                },
                ComboCountBucket {
                    cards: 3,
                    combos: 2
                },
                ComboCountBucket {
                    cards: 4,
                    combos: 1
                },
            ],
            "the chips count the searched set, or every one of them is a lie once somebody types"
        );
        assert_eq!(bucket_sum(&narrow), 4);
        assert_eq!(
            narrow.owned_total, 2,
            "s2b and s4a — `s2a` and `s3b` are owned and name no Basalt"
        );
        assert_eq!(narrow.matching, 1, "s2b alone is a searched two-card combo");
        assert_eq!(ids(&narrow), vec!["s2b"]);
    }

    /// **No search, an empty search and a whitespace-only search are one answer.**
    ///
    /// Compared as whole pages rather than field by field, so a difference anywhere in the
    /// shape is a failure — including in the combos and their pieces.
    #[test]
    fn a_missing_a_blank_and_a_whitespace_only_search_all_answer_what_no_search_answers() {
        let db = search_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let none = ask(&conn, None, None, false);
        assert_eq!(
            none.total, 7,
            "the fixture, so the comparisons below mean something"
        );
        assert_eq!(ids(&none).len(), 7);

        assert_eq!(ask(&conn, Some(""), None, false), none, "an empty box");
        assert_eq!(
            ask(&conn, Some("   "), None, false),
            none,
            "and one holding only spaces — this is what the trim is for, and without it the \
             needle would be three literal spaces and match nothing"
        );
        assert_eq!(
            ask(&conn, Some("  basalt  "), None, false),
            ask(&conn, Some("basalt"), None, false),
            "the trim is on both ends of a real needle too"
        );
    }

    /// **Case-insensitive in both directions, which is two halves of one expression.**
    ///
    /// Dropping `lower(?2)` fails the shouted needle; dropping `lower(s.name)` fails the
    /// whispered one. Neither half can be removed and leave this green.
    #[test]
    fn a_search_is_case_insensitive_in_both_directions() {
        let db = search_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let want = vec!["s2b", "s3a", "s3e", "s4a"];
        assert_eq!(ids(&ask(&conn, Some("basalt"), None, false)), want);
        assert_eq!(
            ids(&ask(&conn, Some("BASALT"), None, false)),
            want,
            "an upper-case needle against a mixed-case name"
        );
        assert_eq!(
            ids(&ask(&conn, Some("basalt monolith"), None, false)),
            want,
            "and a lower-case needle against the same name's capitals"
        );
    }

    /// **The asked-about card's own name matches every one of its combos**, which is the rule
    /// that needs no explaining in the UI: a reader looking at Ashnod's Altar and typing
    /// "ashnod" is not shown an empty list.
    ///
    /// An `EXISTS` that excluded the subject's own `combo_cards` row — `AND s.oracle_id <> ?1`,
    /// which is a perfectly reasonable-looking line — answers nothing here and passes every
    /// other test in this file.
    #[test]
    fn searching_for_the_asked_about_cards_own_name_matches_all_of_its_combos() {
        let db = search_combo_db();
        let conn = crate::db::lock_blocking(&db);

        assert_eq!(
            ask(&conn, Some("ashnod"), None, false),
            ask(&conn, None, None, false),
            "the card's own name is a search that narrows nothing"
        );
        assert_eq!(
            ids(&ask(&conn, Some("Altar"), None, false)).len(),
            7,
            "and so is any part of it"
        );
    }

    /// **A `%` and a `_` are searched for as characters, never as patterns.**
    ///
    /// This is the whole reason the predicate is `instr` and not `LIKE`: `LIKE '%' || ?2 || '%'`
    /// with either of these needles matches **all seven** combos, and does it silently — the
    /// reader gets a full list back and no error anywhere says the search stopped meaning what
    /// they typed. Three counts, none of them seven, and `s3c`'s names carry neither character
    /// so the broken answer is always strictly larger than the right one.
    ///
    /// There is no third case to write, and that is the argument for `instr` rather than for a
    /// careful escape: `LIKE` needs `%`, `_` **and** whatever `ESCAPE` character neutralises
    /// them, where `instr` has no pattern language and therefore no character to get wrong.
    #[test]
    fn a_percent_and_an_underscore_in_a_search_are_matched_literally() {
        let db = search_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let underscore = ask(&conn, Some("_"), None, false);
        assert_eq!(
            ids(&underscore),
            vec!["s2a", "s3b", "s4a"],
            "the three naming `_____ Goblin`, not the seven a single-character wildcard reaches"
        );
        assert_eq!(underscore.total, 7, "and the census is still the census");

        assert_eq!(
            ids(&ask(&conn, Some("%"), None, false)),
            vec!["s3b", "s4a"],
            "the two naming `Discount 50% Off`"
        );
        assert_eq!(
            ids(&ask(&conn, Some("50% Off"), None, false)),
            vec!["s3b", "s4a"],
            "and a needle carrying one inside a longer string still means the character"
        );
        assert_eq!(
            ids(&ask(&conn, Some("_____ Gob"), None, false)),
            vec!["s2a", "s3b", "s4a"],
            "five of them in a row are five characters"
        );
    }

    /// **The search composes with the size chip and the owned toggle rather than replacing
    /// either**, and `matching` agrees with the page on every one of the eight combinations —
    /// which it has to, because one is summed off the histogram in Rust and the other is a
    /// `WHERE` clause in a different statement.
    ///
    /// The `?2` this feature added sits *ahead* of the size, limit and offset parameters in the
    /// composed text, so a `TAIL` left holding bare `?`s renumbers all three: the size filter
    /// would read the needle, and `LIMIT`/`OFFSET` would read the size and the limit. Every row
    /// below is wrong in that world.
    #[test]
    fn the_search_composes_with_the_size_filter_and_the_owned_toggle() {
        let db = search_combo_db();
        let conn = crate::db::lock_blocking(&db);
        let check = |search: Option<&str>, cards: Option<i64>, owned: bool| {
            let page = ask(&conn, search, cards, owned);
            assert_eq!(
                page.matching as usize,
                page.combos.len(),
                "the count and the page disagree for {search:?}/{cards:?}/{owned}"
            );
            assert_eq!(page.total, 7, "and `total` never moves");
            ids(&page).iter().map(|s| s.to_string()).collect::<Vec<_>>()
        };

        assert_eq!(check(None, None, false).len(), 7);
        assert_eq!(
            check(Some("basalt"), None, false),
            vec!["s2b", "s3a", "s3e", "s4a"]
        );
        assert_eq!(check(Some("basalt"), Some(3), false), vec!["s3a", "s3e"]);
        assert_eq!(check(Some("basalt"), None, true), vec!["s2b", "s4a"]);
        assert_eq!(check(Some("basalt"), Some(2), true), vec!["s2b"]);
        assert_eq!(check(Some("basalt"), Some(4), true), vec!["s4a"]);
        assert_eq!(
            check(None, Some(3), true),
            vec!["s3b"],
            "the owned three-card combo the search would have removed"
        );
        assert_eq!(
            check(Some("curio"), None, true),
            Vec::<String>::new(),
            "searched but owned by nobody, which is a narrowing rather than a fallback to all"
        );
        assert_eq!(
            check(Some("zzz"), None, false),
            Vec::<String>::new(),
            "and a needle nothing carries is an empty list, not the whole one"
        );
    }

    /// **Paging walks the *searched* order with no gap and no repeat**, and the counts do not
    /// move as the page does.
    ///
    /// The one mutation only this catches: a page statement still reading `hit` where the
    /// counts read `sel`. Its first page would be `s2a`, `s2b` — the head of the *unsearched*
    /// list — which is why `s2a` is asserted absent by name as well as by the concatenation.
    #[test]
    fn paging_walks_the_searched_order_with_no_gap_and_no_repeat() {
        let db = search_combo_db();
        let conn = crate::db::lock_blocking(&db);

        let whole: Vec<String> = ids(&ask(&conn, Some("basalt"), None, false))
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(whole, vec!["s2b", "s3a", "s3e", "s4a"]);

        let mut walked: Vec<String> = Vec::new();
        for offset in [0, 2, 4] {
            let page = card_combos(
                &conn,
                "o-altar",
                Some("basalt"),
                None,
                None,
                false,
                2,
                offset,
            )
            .unwrap();
            assert_eq!(page.total, 7, "the counts do not move as the page does");
            assert_eq!(page.matching, 4);
            assert!(page.combos.len() <= 2, "the limit is a limit");
            walked.extend(ids(&page).iter().map(|s| s.to_string()));
        }
        assert_eq!(walked, whole, "no gap and no repeat");
        assert!(
            !walked.contains(&"s2a".to_owned()),
            "`s2a` is the head of the unsearched order and names no Basalt; a page reading the \
             hit set instead of the searched one puts it first"
        );
    }

    /// The wire shapes this panel is drawn from, mirrored by hand on the other side of the IPC
    /// boundary. A field renamed on either side is a page reading `undefined`, which no type
    /// checker on either side would catch.
    #[test]
    fn the_card_combo_dtos_use_the_camel_case_names_the_frontend_expects() {
        let page = CardCombosPage {
            total: 6_044,
            matching: 61,
            owned_total: 3,
            by_card_count: vec![ComboCountBucket {
                cards: 2,
                combos: 61,
            }],
            combos: vec![CardCombo {
                id: "628-2034--5".into(),
                bracket_tag: "S".into(),
                card_count: 2,
                template_count: 1,
                identity: "B".into(),
                produces: "Infinite colorless mana".into(),
                requires: "a creature with flying".into(),
                description: "Sacrifice a token.\nRepeat.".into(),
                easy_prerequisites: "All permanents are untapped.".into(),
                notable_prerequisites: String::new(),
                mana_needed: "{6}".into(),
                popularity: None,
                pieces: vec![ComboPiece {
                    oracle_id: "o-altar".into(),
                    name: "Ashnod's Altar".into(),
                    quantity: 1,
                    must_be_commander: false,
                    card_id: Some("p-altar".into()),
                    owned: 2,
                }],
            }],
        };

        assert_eq!(
            serde_json::to_value(page).unwrap(),
            serde_json::json!({
                "total": 6_044,
                "matching": 61,
                "ownedTotal": 3,
                "byCardCount": [{"cards": 2, "combos": 61}],
                "combos": [{
                    "id": "628-2034--5",
                    "bracketTag": "S",
                    "cardCount": 2,
                    "templateCount": 1,
                    "identity": "B",
                    "produces": "Infinite colorless mana",
                    "requires": "a creature with flying",
                    "description": "Sacrifice a token.\nRepeat.",
                    "easyPrerequisites": "All permanents are untapped.",
                    "notablePrerequisites": "",
                    "manaNeeded": "{6}",
                    "popularity": null,
                    "pieces": [{
                        "oracleId": "o-altar",
                        "name": "Ashnod's Altar",
                        "quantity": 1,
                        "mustBeCommander": false,
                        "cardId": "p-altar",
                        "owned": 2,
                    }],
                }],
            })
        );
    }

    // ---- status -----------------------------------------------------------------------

    /// **Never fetched is its own state**, and it is the one the settings panel has to be able
    /// to say out loud: nothing ingested is not the same as "this deck has no combos".
    #[test]
    fn a_never_ingested_database_reports_itself_as_never_and_stale() {
        let conn = crate::schema::memory_pair();

        assert_eq!(
            read_status(&conn, 1_800_000_000),
            ComboStatus {
                combos: 0,
                cards: 0,
                stamp: None,
                fetched_at: None,
                checked_at: None,
                stale: true,
            }
        );
    }

    /// The counts a panel draws, and the staleness rule around them. A clock that moved
    /// backwards counts as stale rather than underflowing.
    #[test]
    fn an_ingested_database_counts_combos_and_distinct_cards_and_goes_stale_after_a_week() {
        let db = mem_db();
        let shared = ok_variant("one", "C", &[("A", "oa"), ("B", "ob")]);
        let overlap = ok_variant("two", "P", &[("B", "ob"), ("C", "oc")]);
        let file = parse(&document(&[shared, overlap]));
        store(&db, &file, None, 1_800_000_000, &mut |_, _| {}).unwrap();

        let conn = crate::db::lock_blocking(&db);
        let fresh = read_status(&conn, 1_800_000_000 + 60);
        assert_eq!(fresh.combos, 2);
        assert_eq!(fresh.cards, 3, "four card rows over three distinct cards");
        assert_eq!(fresh.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        assert_eq!(fresh.fetched_at, Some(1_800_000_000));
        assert!(!fresh.stale);

        assert!(
            read_status(&conn, 1_800_000_000 + 7 * 86_400).stale,
            "a week old is due for a refresh"
        );
        assert!(is_stale(None, 1_800_000_000), "never checked is due");
        assert!(
            is_stale(Some(1_900_000_000), 1_800_000_000),
            "a stamp in the future is due, not a throttle until the clock catches up"
        );
    }

    /// The wire shapes the frontend mirrors by hand. A field renamed on either side is a page
    /// reading `undefined`, which no type checker on either side would catch.
    #[test]
    fn the_dtos_use_the_camel_case_names_the_frontend_expects() {
        let status = serde_json::to_value(ComboStatus {
            combos: 142_318,
            cards: 61_204,
            stamp: Some("2026-08-27T03:12:44Z".into()),
            fetched_at: Some(1_800_000_000),
            checked_at: Some(1_800_000_060),
            stale: false,
        })
        .unwrap();
        assert_eq!(
            status,
            serde_json::json!({
                "combos": 142_318,
                "cards": 61_204,
                "stamp": "2026-08-27T03:12:44Z",
                "fetchedAt": 1_800_000_000i64,
                "checkedAt": 1_800_000_060i64,
                "stale": false,
            })
        );

        let combo = serde_json::to_value(DeckCombo {
            id: "1957-4050-7918--204".into(),
            bracket_tag: "R".into(),
            cards: vec!["Thassa's Oracle".into(), "Demonic Consultation".into()],
            template_count: 0,
            produces: "Win the game".into(),
            popularity: None,
        })
        .unwrap();
        assert_eq!(
            combo,
            serde_json::json!({
                "id": "1957-4050-7918--204",
                "bracketTag": "R",
                "cards": ["Thassa's Oracle", "Demonic Consultation"],
                "templateCount": 0,
                "produces": "Win the game",
                "popularity": null,
            })
        );

        let progress = serde_json::to_value(ComboProgress {
            phase: "downloading".into(),
            done: 5,
            total: 10,
        })
        .unwrap();
        assert_eq!(
            progress,
            serde_json::json!({"phase": "downloading", "done": 5, "total": 10})
        );
    }

    /// The phases and the event the frontend mirrors.
    #[test]
    fn the_progress_phases_are_the_ones_the_frontend_mirrors() {
        assert_eq!(
            PHASES,
            ["checking", "downloading", "ingesting", "done", "error"]
        );
        assert_eq!(PROGRESS_EVENT, "combos:progress");
    }

    /// One refresh at a time, and the claim clears however it ends — a latched flag would lock
    /// the reader out of refreshing until they restarted the app.
    #[test]
    fn a_second_refresh_is_refused_and_the_claim_always_clears() {
        let _serial = PAGE_REFRESHES.blocking_lock();
        {
            let held = RefreshGuard::claim().expect("first claim");
            assert!(RefreshGuard::claim().is_none(), "no second");
            assert!(any_refresh_running());
            drop(held);
        }
        assert!(!any_refresh_running());
        assert!(RefreshGuard::claim().is_some(), "and again");
    }

    // ---- the network ------------------------------------------------------------------

    fn scratch(tag: &str) -> PathBuf {
        let dir = crate::scratch::path(&format!("combos-{tag}"));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    /// The download, end to end over HTTP: the body reaches disk, the ETag comes back, and
    /// progress is reported against the declared length.
    #[tokio::test]
    async fn a_fetch_writes_the_body_and_reports_the_etag() {
        let server = httpmock::MockServer::start_async().await;
        let body = "{\"variants\":[]}";
        server
            .mock_async(|when, then| {
                when.method(httpmock::Method::GET).path("/variants.json.gz");
                then.status(200).header("etag", "W/\"abc\"").body(body);
            })
            .await;

        let dir = scratch("fetch");
        let dest = dir.join("tmp").join("spellbook-variants.json.gz");
        let mut seen: Vec<(u64, u64)> = Vec::new();

        let got = download(
            &server.url("/variants.json.gz"),
            &dest,
            None,
            &mut |done, total| seen.push((done, total)),
        )
        .await
        .unwrap();

        assert_eq!(
            got,
            Fetch::Fetched {
                etag: Some("W/\"abc\"".to_owned())
            }
        );
        assert_eq!(std::fs::read_to_string(&dest).unwrap(), body);
        assert_eq!(seen.first(), Some(&(0, body.len() as u64)));
        assert_eq!(seen.last(), Some(&(body.len() as u64, body.len() as u64)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// **A 304 costs zero bytes and writes no file.** This is the ordinary weekly outcome once
    /// a database holds the file, and the reason the ETag is stored at all.
    #[tokio::test]
    async fn a_304_writes_nothing_and_reports_not_modified() {
        let server = httpmock::MockServer::start_async().await;
        server
            .mock_async(|when, then| {
                when.method(httpmock::Method::GET)
                    .path("/variants.json.gz")
                    .header("If-None-Match", "W/\"abc\"");
                then.status(304);
            })
            .await;

        let dir = scratch("notmodified");
        let dest = dir.join("tmp").join("spellbook-variants.json.gz");

        let got = download(
            &server.url("/variants.json.gz"),
            &dest,
            Some("W/\"abc\""),
            &mut |_, _| {},
        )
        .await
        .unwrap();

        assert_eq!(got, Fetch::NotModified);
        assert!(!dest.exists(), "a 304 has no body to write");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A refusal never reaches the disk, and the status is an answer rather than a body.
    #[tokio::test]
    async fn a_refused_fetch_fails_before_anything_is_written() {
        let server = httpmock::MockServer::start_async().await;
        server
            .mock_async(|when, then| {
                when.method(httpmock::Method::GET).path("/variants.json.gz");
                then.status(503).body("Service Unavailable");
            })
            .await;

        let dir = scratch("refused");
        let dest = dir.join("tmp").join("spellbook-variants.json.gz");

        let err = download(
            &server.url("/variants.json.gz"),
            &dest,
            None,
            &mut |_, _| {},
        )
        .await
        .unwrap_err();

        assert!(matches!(err, ComboError::Status { status: 503 }), "{err}");
        assert_eq!(err.kind(), crate::errors::Kind::Http);
        assert!(!dest.exists(), "nothing may be written on a refusal");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// **The declared half of the size guard.** A `Content-Length` past the bound is refused
    /// before a byte of body is read, so a host answering with something enormous costs this
    /// process one request and nothing else.
    #[tokio::test]
    async fn the_size_guard_refuses_a_declared_length_past_the_bound() {
        let server = httpmock::MockServer::start_async().await;
        let body = "x".repeat(4_096);
        server
            .mock_async(|when, then| {
                when.method(httpmock::Method::GET).path("/variants.json.gz");
                then.status(200).body(body);
            })
            .await;

        let dir = scratch("toolarge");
        let dest = dir.join("tmp").join("spellbook-variants.json.gz");
        let mut seen: Vec<(u64, u64)> = Vec::new();

        let err = download_capped(
            &server.url("/variants.json.gz"),
            &dest,
            None,
            1_024,
            &mut |done, total| seen.push((done, total)),
        )
        .await
        .unwrap_err();

        assert!(matches!(err, ComboError::TooLarge), "{err}");
        assert_eq!(err.kind(), crate::errors::Kind::Http);
        assert!(!dest.exists(), "refused before the file was created");
        // **The declared check and not the streamed one**, which would also have answered
        // `TooLarge` over this body and left the assertions above unable to tell them apart.
        // Progress is first reported once the destination exists, so an empty log is the proof
        // that the refusal happened before a byte of body was read.
        assert!(seen.is_empty(), "{seen:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// **The streamed half**, which is the one that actually holds: a chunked response declares
    /// no length, so the declared check above passes it and only the running total can stop it.
    /// A hand-written server, because a well-behaved mock always declares a length and would
    /// therefore never reach this branch.
    #[tokio::test]
    async fn the_size_guard_refuses_a_chunked_body_that_runs_past_the_bound() {
        use std::io::{Read as _, Write as _};

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let Ok((mut sock, _)) = listener.accept() else {
                return;
            };
            let mut buf = [0u8; 2048];
            let _ = sock.read(&mut buf);
            let _ = sock.write_all(
                b"HTTP/1.1 200 OK\r\nContent-Type: application/gzip\r\n\
                  Transfer-Encoding: chunked\r\n\r\n",
            );
            // 64 KiB in 64-byte chunks, so the bound below is crossed long before the end.
            for _ in 0..1_024 {
                if sock.write_all(b"40\r\n").is_err() {
                    return;
                }
                if sock.write_all(&[b'x'; 64]).is_err() {
                    return;
                }
                if sock.write_all(b"\r\n").is_err() {
                    return;
                }
            }
            let _ = sock.write_all(b"0\r\n\r\n");
        });

        let dir = scratch("chunked");
        let dest = dir.join("tmp").join("spellbook-variants.json.gz");

        let err = download_capped(
            &format!("http://{addr}/variants.json.gz"),
            &dest,
            None,
            1_024,
            &mut |_, _| {},
        )
        .await
        .unwrap_err();

        assert!(matches!(err, ComboError::TooLarge), "{err}");
        assert!(
            !dest.exists(),
            "the partial is deleted, because there is no resume here"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
    /// **The live file, end to end** — the one thing no fixture can prove.
    ///
    /// Every other test in this module runs the parse over a document written by hand. That
    /// checks the shape it was written for and nothing about what Commander Spellbook actually
    /// publishes: a key that moved, a `bracketTag` letter this build has never seen, a variant
    /// with no `oracleId` on any card. The measurements in
    /// `docs/reference/commander-brackets.md` come from this test, and it is how they are
    /// re-taken when a figure there looks wrong.
    ///
    /// `#[ignore]` because it downloads 27.5 MB and then decompresses and parses ~640 MB, which
    /// is not a per-commit cost. Run it deliberately:
    ///
    /// ```text
    /// cargo test -p grimoire-core -- --ignored combos::tests::live_ingest --nocapture
    /// ```
    #[test]
    #[ignore]
    fn live_ingest() {
        let dir = scratch("live");
        let gz = dir.join("tmp").join("spellbook-variants.json.gz");
        std::fs::create_dir_all(gz.parent().unwrap()).unwrap();

        let started = crate::platform::clock::Tick::now();
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let fetched = runtime
            .block_on(download_capped(
                FEED_URL,
                &gz,
                None,
                MAX_FEED_BYTES,
                &mut |_, _| {},
            ))
            .expect("the feed answered");
        assert!(matches!(fetched, Fetch::Fetched { .. }), "{fetched:?}");
        let on_disk = std::fs::metadata(&gz).unwrap().len();
        println!("downloaded {on_disk} bytes in {:?}", started.elapsed());

        // A **file** database rather than an in-memory one, because one of the figures this
        // test exists to take is what the feed costs a reader on disk. Built at head, as a
        // fresh install's is.
        let db_path = dir.join(crate::db::CORPUS_DB);
        let db = Mutex::new(crate::db::open_write(&dir).unwrap());
        crate::schema::build_pair(&db.lock().unwrap());

        let parsing = crate::platform::clock::Tick::now();
        let ingested =
            ingest_gz(&db, &gz, Some("live"), 1_800_000_000, &mut |_, _| {}).expect("it ingested");
        println!(
            "kept {} combos over {} card rows, skipped {} of {} seen, in {:?}",
            ingested.combos,
            ingested.cards,
            ingested.skipped,
            ingested.seen,
            parsing.elapsed()
        );

        let conn = db.lock().unwrap();
        // The distribution, which is what tells a plausible ingest from one that filed every
        // combo under a single letter because a key moved.
        let rows: Vec<(String, i64)> = {
            let mut stmt = conn
                .prepare(
                    "SELECT bracket_tag, count(*) FROM combos GROUP BY bracket_tag ORDER BY 2 DESC",
                )
                .unwrap();
            let out = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            out
        };
        println!("bracket tags: {rows:?}");

        let two_card: i64 = conn
            .query_row(
                "SELECT count(*) FROM combos WHERE card_count = 2",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let templated: i64 = conn
            .query_row(
                "SELECT count(*) FROM combos WHERE template_count > 0",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let status = read_status(&conn, 1_800_000_000);
        println!(
            "two-card {two_card}, templated {templated}, status {} combos / {} cards",
            status.combos, status.cards
        );

        // **Nothing here pins a figure.** The file rotates through the day, so a test asserting
        // today's count would go red on a morning when nothing was wrong. What it asserts is
        // that the *shape* survived contact: a real corpus, more than one bracket letter (three is
        // all `letter_of` writes for a file in the shape without `bracketTag`), and
        // both of the kinds of combo the estimator sorts on.
        assert!(ingested.combos > 10_000, "only {} combos", ingested.combos);
        assert!(
            rows.len() >= 3,
            "only {} distinct bracket tags: {rows:?}",
            rows.len()
        );
        assert!(two_card > 0, "no two-card combos at all");
        assert!(templated > 0, "no templated combos at all");
        assert!(status.cards > 0 && status.cards < status.combos * 4);

        // **The hot path, at full corpus size.** `combos_for_cards` runs on every deck edit,
        // so the number that matters is not the ingest above but this: a hundred oracle ids
        // against 105 k combos and 374 k card rows. The `cards` rows are invented here — the
        // query resolves printing ids through that table and an in-memory database has none —
        // which is legitimate only because this database is a throwaway.
        let ids: Vec<String> = {
            let mut stmt = conn
                .prepare("SELECT DISTINCT oracle_id FROM combo_cards LIMIT 100")
                .unwrap();
            let out = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            out
        };
        let card_ids: Vec<String> = ids
            .iter()
            .enumerate()
            .map(|(i, oracle)| {
                let id = format!("printing-{i}");
                conn.execute(
                    "INSERT INTO cards (id, oracle_id, name, set_code, collector_number, lang,
                                          layout, raw)
                       VALUES (?1, ?2, ?1, 'tst', ?1, 'en', 'normal', '{}')",
                    rusqlite::params![id, oracle],
                )
                .unwrap();
                id
            })
            .collect();

        let matching = crate::platform::clock::Tick::now();
        let found = match_combos(&conn, &card_ids).expect("the match ran");
        println!(
            "matched {} combos from {} cards in {:?}",
            found.len(),
            card_ids.len(),
            matching.elapsed()
        );

        drop(conn);
        println!(
            "database {} bytes",
            std::fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0)
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The sink and `read_stream` must reduce a document identically — same counts, same
    /// stamp, same combos in the same order.
    ///
    /// **What this can and cannot catch.** `read_stream` *is* `StreamRead` now, so both sides
    /// run the same drain and a bug in it leaves them agreeing — both were run as mutations
    /// and this test stayed green for each. What went red was `read_stream_matches_read_file`
    /// and `read_stream_accepts_plain_and_gzipped_alike`, which compare this parser against
    /// `read_file`'s independent serde implementation; those are the real cross-check. This
    /// one pins the driver loop and the public shape of `new`/`push`/`finish`.
    #[test]
    fn the_combo_sink_and_read_stream_agree() {
        let doc = many_variants(120);
        let bytes = doc.clone().into_bytes();

        let from_iter = read_stream(bytes.chunks(97).map(|c| Ok(c.to_vec()))).unwrap();

        let mut sink = StreamRead::new();
        for chunk in bytes.chunks(97) {
            sink.push(chunk).unwrap();
        }
        let from_sink = sink.finish().unwrap();

        assert_eq!(from_iter.seen, from_sink.seen);
        assert_eq!(from_iter.skipped, from_sink.skipped);
        assert_eq!(from_iter.stamp, from_sink.stamp);
        assert_eq!(from_iter.combos.len(), from_sink.combos.len());
        for (a, b) in from_iter.combos.iter().zip(from_sink.combos.iter()) {
            assert_eq!(a.id, b.id);
        }
    }

    /// The regression the spike paid for: a framer that stops draining still returns rows
    /// for a while and then quietly holds the whole document. The row count cannot see it;
    /// `peak_buffer` can, so the sink has to expose it.
    #[test]
    fn the_combo_sink_exposes_a_peak_buffer_that_stays_small() {
        let doc = many_variants(2000);
        let bytes = doc.into_bytes();
        assert!(
            bytes.len() > 200_000,
            "the fixture must be big enough to matter"
        );

        let mut sink = StreamRead::new();
        for chunk in bytes.chunks(64) {
            sink.push(chunk).unwrap();
        }
        let peak = sink.peak_buffer();
        let file = sink.finish().unwrap();

        assert_eq!(file.seen, 2000);
        assert!(
            peak < 16 * 1024,
            "peak buffer was {peak} bytes against a {} byte document; the framer is not draining",
            bytes.len()
        );
    }

    /// Many distinct variants, built from the module's own helpers.
    fn many_variants(n: usize) -> String {
        let vs: Vec<String> = (0..n)
            .map(|i| {
                ok_variant(
                    &format!("v{i}"),
                    "R",
                    &[("Card A", &format!("o{i}a")), ("Card B", &format!("o{i}b"))],
                )
            })
            .collect();
        document(&vs)
    }

    /// The stream path must reduce a document to exactly what the file path does.
    #[test]
    fn read_stream_matches_read_file() {
        let doc = many_variants(120);
        let bytes = doc.clone().into_bytes();

        let from_file = parse(&doc);
        let chunks = bytes.chunks(97).map(|c| Ok(c.to_vec())).collect::<Vec<_>>();
        let from_stream = read_stream(chunks.into_iter()).unwrap();

        assert_eq!(from_file.seen, from_stream.seen);
        assert_eq!(from_file.skipped, from_stream.skipped);
        assert_eq!(from_file.combos.len(), from_stream.combos.len());
        // `stamp` is Option<String>; both paths must find the document's own timestamp.
        assert_eq!(from_file.stamp, from_stream.stamp);
        assert_eq!(from_stream.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        for (a, b) in from_file.combos.iter().zip(from_stream.combos.iter()) {
            assert_eq!(a.id, b.id);
            assert_eq!(a.bracket_tag, b.bracket_tag);
            assert_eq!(a.card_count, b.card_count);
        }
    }

    /// Already-decompressed bytes must ingest like gzipped ones.
    #[test]
    fn read_stream_accepts_plain_and_gzipped_alike() {
        use flate2::{write::GzEncoder, Compression};
        use std::io::Write as _;

        let doc = many_variants(40);
        let plain = doc.into_bytes();
        let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
        enc.write_all(&plain).unwrap();
        let gz = enc.finish().unwrap();

        let a = read_stream(plain.chunks(64).map(|c| Ok(c.to_vec()))).unwrap();
        let b = read_stream(gz.chunks(64).map(|c| Ok(c.to_vec()))).unwrap();
        assert_eq!(a.combos.len(), b.combos.len());
        assert_eq!(a.seen, b.seen);
        assert_eq!(a.stamp, b.stamp);
        assert!(a.seen > 0, "the fixture must actually contain variants");
    }

    /// **A file more unusable than usable is refused like an empty one** (issue #551), before a
    /// staging table exists. A healthy file skips 1.4 % of its variants; one that kept a single
    /// combo out of three used to swap and leave the card modal saying "in no combo" for
    /// nearly every card.
    #[test]
    fn a_mostly_skipped_file_refuses_to_swap() {
        let db = crate::tags::testing::mem_db();
        seed_one(&db, "old", "o-old");
        let mut variants = vec![ok_variant("g", "C", &[("A", "oa")])];
        variants.extend((0..2).map(|i| {
            ok_variant(&format!("d{i}"), "C", &[("B", "ob")])
                .replace(r#""status":"OK""#, r#""status":"NW""#)
        }));
        let file = parse(&document(&variants));

        let err = store(&db, &file, Some("W/\"new\""), 1_800_000_000, &mut |_, _| {}).unwrap_err();
        assert!(
            matches!(
                err,
                ComboError::MostlySkipped {
                    kept: 1,
                    skipped: 2,
                    seen: 3
                }
            ),
            "expected MostlySkipped, got {err:?}"
        );
        let conn = crate::db::lock_blocking(&db);
        let ids: Vec<String> = conn
            .prepare("SELECT id FROM combos")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(ids, vec!["old".to_owned()], "the previous combos stay");
        assert!(read_meta(&conn).is_none(), "and no watermark is stamped");
    }

    /// A combo file that arrived and could not be used rests the launch's refresh for a day
    /// (issue #551) — 27.5 MB and a 639 MB parse is what each launch used to spend on it.
    #[test]
    fn an_unusable_file_rests_the_launch_refresh_for_a_day() {
        let conn = crate::schema::memory_pair();
        let now = 1_800_000_000;
        assert!(due_at_launch(&conn, now), "never fetched is due");

        crate::feed::backoff::note_unusable(&conn, BACKOFF_FEED, now).unwrap();
        assert!(!due_at_launch(&conn, now + 3_600));
        assert!(due_at_launch(
            &conn,
            now + crate::feed::backoff::FAILURE_BACKOFF_SECS
        ));
    }

    /// **What the page hears**: the event's name, and the keys it reads — camelCase, nothing
    /// more. The payload leaves through the host's sink, which is what took a window's place.
    #[test]
    fn a_step_of_a_refresh_reaches_the_sink_as_the_event_the_page_listens_for() {
        let (state, heard, dir) = crate::state::fixtures::listening("combos-heard");

        emit(&state, "downloading", 3, 10);
        emit(&state, "done", 0, 0);

        assert_eq!(
            heard.taken(),
            vec![
                (
                    "combos:progress".to_owned(),
                    serde_json::json!({"phase": "downloading", "done": 3, "total": 10})
                ),
                (
                    "combos:progress".to_owned(),
                    serde_json::json!({"phase": "done", "done": 0, "total": 0})
                ),
            ]
        );
        drop(state);
        let _ = std::fs::remove_dir_all(dir);
    }

    // ---- the refresh on a host that keeps no files -------------------------------------
    //
    // `platform::host::emulate_page` makes the test's thread a browser's Worker: one thread,
    // no files, and the response headers a cross-origin `fetch` hides hidden. The state is
    // the browser's too — one connection.

    /// Held by every test in this binary that claims the refresh — these that run one, the
    /// claim's own test, and `commands`' every-command test, whose `combos_refresh` claims it in
    /// passing. The claim is process-wide, so a claimer without this lock fails another at
    /// random: the claim's own test lost its first claim to these on two runs in three.
    pub(crate) static PAGE_REFRESHES: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    fn gzipped(body: &str) -> Vec<u8> {
        use flate2::{write::GzEncoder, Compression};
        let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
        enc.write_all(body.as_bytes()).unwrap();
        enc.finish().unwrap()
    }

    /// [`refresh_from`], asked again when the one other test in this binary that claims the
    /// refresh in passing happens to hold it.
    async fn refresh_on_a_page(
        state: &Arc<State>,
        url: &str,
        force: bool,
    ) -> (Result<ComboStatus, String>, Vec<(String, u64, u64)>) {
        loop {
            let mut said: Vec<(String, u64, u64)> = Vec::new();
            let answer = refresh_from(state, url, force, &mut |phase, done, total| {
                said.push((phase.to_owned(), done, total))
            })
            .await;
            match answer {
                Err(e) if e.contains("already being refreshed") => {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
                answer => return (answer, said),
            }
        }
    }

    fn phases_of(said: &[(String, u64, u64)]) -> Vec<&str> {
        let mut phases: Vec<&str> = said.iter().map(|(p, _, _)| p.as_str()).collect();
        phases.dedup();
        phases
    }

    /// **A combo refresh with nowhere to put a file**: one request with no conditional
    /// header, the body reduced as it arrives, and the write after it. Then the run after
    /// that, which a desktop would be told `304` for — and which here stops at the answer's
    /// `Last-Modified`, the one validator a page can read. Then a file that did change.
    #[tokio::test]
    async fn a_refresh_with_no_files_streams_the_document_and_stops_at_an_unchanged_one() {
        let _serial = PAGE_REFRESHES.lock().await;
        use httpmock::prelude::*;
        let first = gzipped(&document(&[
            ok_variant(
                "a",
                "R",
                &[("Thassa's Oracle", "o1"), ("Consultation", "o2")],
            ),
            ok_variant(
                "b",
                "S",
                &[("Kiki-Jiki", "o3"), ("Zealous Conscripts", "o4")],
            ),
        ]));
        let server = MockServer::start_async().await;
        // What a page may not send: the real host answers the pre-flight it costs with 403.
        let conditional = server.mock(|when, then| {
            when.method(GET)
                .path("/variants.json.gz")
                .header_exists("if-none-match");
            then.status(500);
        });
        let mut file = server.mock(|when, then| {
            when.method(GET).path("/variants.json.gz");
            then.status(200)
                .header("etag", "\"a-desktop-would-keep-this\"")
                .header("last-modified", "Sun, 04 Oct 2026 08:00:00 GMT")
                .body(first.clone());
        });
        let url = server.url("/variants.json.gz");

        let _page = crate::platform::host::emulate_page();
        let (state, _heard, dir) =
            crate::state::fixtures::single("combos-page", "http://127.0.0.1:1");

        let (status, said) = refresh_on_a_page(&state, &url, false).await;
        let status = status.unwrap();
        assert_eq!(
            phases_of(&said),
            ["checking", "downloading", "ingesting", "done"]
        );
        let size = first.len() as u64;
        assert!(
            said.contains(&("downloading".to_owned(), size, size)),
            "a body that arrives still gzipped is counted against the length it declared: \
             {said:?}"
        );
        assert_eq!(status.combos, 2);
        assert_eq!(status.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        let fetched_at = status.fetched_at.expect("an ingest stamps when");
        let held: Option<String> = state
            .lock_db()
            .query_row("SELECT etag FROM combo_meta", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            held.as_deref(),
            Some("Sun, 04 Oct 2026 08:00:00 GMT"),
            "the validator a page can read is what is kept, never the ETag it cannot"
        );
        assert!(!dir.join("tmp").exists(), "nothing was written to a file");
        file.assert_calls(1);

        // Forced past the week: the same `Last-Modified`, so nothing is read and nothing moves
        // but the stamp that says Spellbook was asked.
        state
            .lock_db()
            .execute("UPDATE combo_meta SET checked_at = 1, fetched_at = 1", [])
            .unwrap();
        let (again, said) = refresh_on_a_page(&state, &url, true).await;
        let again = again.unwrap();
        assert_eq!(phases_of(&said), ["checking", "done"]);
        assert_eq!(again.combos, 2);
        assert_eq!(again.fetched_at, Some(1), "nothing was ingested");
        assert!(
            again.checked_at.is_some_and(|at| at >= fetched_at),
            "and the check is stamped: {:?}",
            again.checked_at
        );
        file.assert_calls(2);

        // The file moves on: a new `Last-Modified`, and the document is taken whole.
        file.delete();
        let second = gzipped(&document(&[ok_variant(
            "c",
            "P",
            &[("Dramatic Reversal", "o5"), ("Isochron Scepter", "o6")],
        )]));
        server.mock(|when, then| {
            when.method(GET).path("/variants.json.gz");
            then.status(200)
                .header("last-modified", "Mon, 05 Oct 2026 08:00:00 GMT")
                .body(second.clone());
        });
        let (moved, said) = refresh_on_a_page(&state, &url, true).await;
        assert_eq!(moved.unwrap().combos, 1);
        assert_eq!(
            phases_of(&said),
            ["checking", "downloading", "ingesting", "done"]
        );
        conditional.assert_calls(0);
        assert!(!any_refresh_running(), "the claim is given back");

        drop(state);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// **An empty database downloads whatever `Last-Modified` says** — the stored validator
    /// describes a file, not the state of the tables, and a watermark that outlived its rows
    /// must not be what keeps them empty ([`conditional_etag`]'s rule, on a page).
    #[tokio::test]
    async fn an_empty_database_with_no_files_downloads_whatever_the_validator_says() {
        let _serial = PAGE_REFRESHES.lock().await;
        use httpmock::prelude::*;
        let body = gzipped(&document(&[ok_variant(
            "a",
            "R",
            &[("Thassa's Oracle", "o1"), ("Consultation", "o2")],
        )]));
        let server = MockServer::start_async().await;
        server.mock(|when, then| {
            when.method(GET).path("/variants.json.gz");
            then.status(200)
                .header("last-modified", "Sun, 04 Oct 2026 08:00:00 GMT")
                .body(body.clone());
        });
        let _page = crate::platform::host::emulate_page();
        let (state, _heard, dir) =
            crate::state::fixtures::single("combos-page-empty", "http://127.0.0.1:1");
        // A watermark naming this very file, over tables with nothing in them.
        state
            .lock_db()
            .execute(
                "INSERT INTO combo_meta (id, etag, checked_at)
                 VALUES (1, 'Sun, 04 Oct 2026 08:00:00 GMT', 1)",
                [],
            )
            .unwrap();

        let (status, said) =
            refresh_on_a_page(&state, &server.url("/variants.json.gz"), true).await;
        assert_eq!(status.unwrap().combos, 1);
        assert!(phases_of(&said).contains(&"ingesting"), "{said:?}");

        drop(state);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// **What a failed streamed refresh leaves**: the combos already stored and a row in
    /// `error_log` — for a refused status, for a body past the bound, and for a body that
    /// stops arriving, which only the stall bound ends. And the claim is given back.
    #[tokio::test]
    async fn a_streamed_refresh_that_fails_keeps_the_combos_and_says_why() {
        let _serial = PAGE_REFRESHES.lock().await;
        use httpmock::prelude::*;
        let body = gzipped(&document(&[ok_variant(
            "a",
            "R",
            &[("Thassa's Oracle", "o1"), ("Consultation", "o2")],
        )]));
        let quiet = crate::feed::quiet_host::start(body[..body.len() / 2].to_vec(), body.len());
        let server = MockServer::start_async().await;
        server.mock(|when, then| {
            when.method(GET).path("/gone.json.gz");
            then.status(503);
        });
        server.mock(|when, then| {
            when.method(GET).path("/variants.json.gz");
            then.status(200).body(body.clone());
        });
        let _page = crate::platform::host::emulate_page();
        let (state, _heard, dir) =
            crate::state::fixtures::single("combos-page-fails", "http://127.0.0.1:1");
        seed_one(&state.db, "kept", "o-kept");
        let stall = Duration::from_millis(300);
        let logged = |state: &State| -> Vec<String> {
            let conn = state.lock_db();
            let mut stmt = conn
                .prepare("SELECT kind FROM error_log WHERE operation = 'combos' ORDER BY rowid")
                .unwrap();
            let kinds = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .unwrap()
                .map(Result::unwrap)
                .collect();
            kinds
        };
        let combos = |state: &State| -> i64 {
            state
                .lock_db()
                .query_row("SELECT count(*) FROM combos", [], |r| r.get(0))
                .unwrap()
        };

        // A status that is not a body.
        let err = refresh_streamed(
            &state,
            &server.url("/gone.json.gz"),
            None,
            MAX_FEED_BYTES,
            stall,
            &mut |_, _, _| {},
        )
        .await
        .unwrap_err();
        assert!(err.contains("503"), "{err}");

        // A body past the bound, still gzipped — so it is the wire's bound that holds.
        let err = refresh_streamed(
            &state,
            &server.url("/variants.json.gz"),
            None,
            16,
            stall,
            &mut |_, _, _| {},
        )
        .await
        .unwrap_err();
        assert!(err.contains("larger than"), "{err}");

        // A body that stops arriving.
        let began = crate::platform::clock::Tick::now();
        let err = refresh_streamed(
            &state,
            &format!("{quiet}/variants.json.gz"),
            None,
            MAX_FEED_BYTES,
            stall,
            &mut |_, _, _| {},
        )
        .await
        .unwrap_err();
        assert!(err.contains("stalled"), "{err}");
        assert!(
            began.elapsed() < Duration::from_secs(20),
            "the stall bound is what ended it: {:?}",
            began.elapsed()
        );

        // And through the door a command comes in by: the claim is given back on a failure.
        let (refused, _) = refresh_on_a_page(&state, &server.url("/gone.json.gz"), true).await;
        assert!(refused.unwrap_err().contains("503"));
        assert!(
            !any_refresh_running(),
            "a failed refresh gives the claim back"
        );

        assert_eq!(
            combos(&state),
            1,
            "the combos already stored are still there"
        );
        assert_eq!(logged(&state), ["http", "http", "timeout"]);
        assert!(!dir.join("tmp").exists());

        drop(state);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// **A body the host has already decompressed is held to the decoded bound, not the
    /// wire's.** A browser's `fetch` decodes Spellbook's `Content-Encoding: gzip` whether asked
    /// or not, so there the chunks are the 639 MB document — which the wire's 128 MiB bound
    /// would refuse a fifth of the way in. And such a body reduces to what the gzipped one does.
    #[tokio::test]
    async fn a_body_that_arrives_decompressed_is_held_to_the_decoded_bound_and_reads_the_same() {
        assert_eq!(streamed_bound(Some(true), MAX_FEED_BYTES), MAX_FEED_BYTES);
        assert_eq!(
            streamed_bound(None, MAX_FEED_BYTES),
            MAX_FEED_BYTES,
            "undecided is the wire's bound"
        );
        assert_eq!(
            streamed_bound(Some(false), MAX_FEED_BYTES),
            MAX_DECODED_FEED_BYTES
        );
        // The document as measured (639 585 506 bytes) is inside the decoded bound and outside
        // the wire's, which is why there are two.
        let measured = std::hint::black_box(639_585_506u64);
        assert!(MAX_DECODED_FEED_BYTES > measured && MAX_FEED_BYTES < measured);

        use httpmock::prelude::*;
        let plain = document(&[ok_variant(
            "a",
            "R",
            &[("Thassa's Oracle", "o1"), ("Consultation", "o2")],
        )]);
        let server = MockServer::start_async().await;
        server.mock(|when, then| {
            when.method(GET).path("/plain");
            then.status(200).body(plain.clone());
        });
        server.mock(|when, then| {
            when.method(GET).path("/gzipped");
            then.status(200).body(gzipped(&plain));
        });
        let mut reads = Vec::new();
        for path in ["/plain", "/gzipped"] {
            let read = read_streamed(
                &server.url(path),
                None,
                MAX_FEED_BYTES,
                Duration::from_secs(5),
                &mut |_, _| {},
            )
            .await
            .unwrap();
            let Streamed::Read { file, .. } = read else {
                panic!("nothing is held, so nothing can be unchanged");
            };
            reads.push((file.seen, file.skipped, file.stamp, file.combos.len()));
        }
        assert_eq!(reads[0], reads[1]);
        assert_eq!(reads[0].3, 1);
    }

    /// **A document that ends before its `variants` array does is refused, however many whole
    /// variants came first.** Every element the framer hands over is whole, so a body cut off
    /// after its second variant reduces to two good combos and no error. A real `.gz` cut
    /// short fails at the decoder's trailer; a body the host has already decompressed — a
    /// browser, over `Content-Encoding: gzip` — has no trailer left to fail at, and stored,
    /// the prefix would replace the catalogue and be stamped as today's file.
    #[test]
    fn a_document_that_ends_before_its_variants_do_is_refused_by_the_push_reader() {
        let whole = document(&[
            ok_variant(
                "a",
                "R",
                &[("Thassa's Oracle", "o1"), ("Consultation", "o2")],
            ),
            ok_variant(
                "b",
                "S",
                &[("Kiki-Jiki", "o3"), ("Zealous Conscripts", "o4")],
            ),
            ok_variant(
                "c",
                "P",
                &[("Dramatic Reversal", "o5"), ("Isochron Scepter", "o6")],
            ),
        ]);
        let pushed = |body: &str, chunk: usize| {
            read_stream(body.as_bytes().chunks(chunk).map(|c| Ok(c.to_vec())))
        };
        assert_eq!(pushed(&whole, 64).unwrap().combos.len(), 3);

        let third = whole.find(r#"{"id":"c""#).expect("the third variant");
        let between_two = &whole[..third];
        let inside_one = &whole[..third + 40];
        for cut in [between_two, inside_one] {
            for chunk in [1, 64, 1 << 20] {
                let refused = pushed(cut, chunk)
                    .expect_err("two whole variants of a cut body are not the file");
                assert!(
                    matches!(&refused, ComboError::Io(e)
                        if e.kind() == std::io::ErrorKind::UnexpectedEof),
                    "{refused:?}"
                );
                assert_eq!(
                    refused.to_string(),
                    "could not read the downloaded combo file: the combo file ended before \
                     its list of variants did, after 2 of them; keeping the previous ones"
                );
            }
        }
    }

    /// **And through the whole refresh, on a host that keeps no files**: a body cut short
    /// leaves the combos already stored, keeps the validator it had, and says why — so the
    /// next refresh is not told "unchanged" about a file it never finished.
    #[tokio::test]
    async fn a_refresh_whose_body_is_cut_short_with_no_files_keeps_the_previous_combos() {
        let _serial = PAGE_REFRESHES.lock().await;
        use httpmock::prelude::*;
        let whole = document(&[
            ok_variant(
                "a",
                "R",
                &[("Thassa's Oracle", "o1"), ("Consultation", "o2")],
            ),
            ok_variant(
                "b",
                "S",
                &[("Kiki-Jiki", "o3"), ("Zealous Conscripts", "o4")],
            ),
            ok_variant(
                "c",
                "P",
                &[("Dramatic Reversal", "o5"), ("Isochron Scepter", "o6")],
            ),
        ]);
        // As a browser is handed it: already decompressed, so no gzip trailer guards the end.
        let cut = whole[..whole.find(r#"{"id":"c""#).unwrap()].to_owned();
        let server = MockServer::start_async().await;
        server.mock(|when, then| {
            when.method(GET).path("/variants.json.gz");
            then.status(200)
                .header("last-modified", "Mon, 05 Oct 2026 08:00:00 GMT")
                .body(cut.clone());
        });
        let _page = crate::platform::host::emulate_page();
        let (state, _heard, dir) =
            crate::state::fixtures::single("combos-page-cut", "http://127.0.0.1:1");
        seed_one(&state.db, "kept", "o-kept");
        state
            .lock_db()
            .execute(
                "INSERT INTO combo_meta (id, etag, fetched_at, checked_at, combo_count, skipped)
                 VALUES (1, 'Sun, 04 Oct 2026 08:00:00 GMT', 1, 1, 1, 0)",
                [],
            )
            .unwrap();

        let (refused, said) =
            refresh_on_a_page(&state, &server.url("/variants.json.gz"), true).await;
        let err = refused.unwrap_err();
        assert!(
            err.contains("ended before its list of variants did"),
            "{err}"
        );
        assert_eq!(phases_of(&said).last(), Some(&"error"));
        assert!(!phases_of(&said).contains(&"ingesting"), "{said:?}");
        let (combos, held, fetched_at): (i64, Option<String>, Option<i64>) = {
            let conn = state.lock_db();
            (
                conn.query_row("SELECT count(*) FROM combos", [], |r| r.get(0))
                    .unwrap(),
                conn.query_row("SELECT etag FROM combo_meta", [], |r| r.get(0))
                    .unwrap(),
                conn.query_row("SELECT fetched_at FROM combo_meta", [], |r| r.get(0))
                    .unwrap(),
            )
        };
        assert_eq!(combos, 1, "the combos already stored are still there");
        assert_eq!(
            held.as_deref(),
            Some("Sun, 04 Oct 2026 08:00:00 GMT"),
            "and the validator is yesterday's, so the next refresh downloads again"
        );
        assert_eq!(fetched_at, Some(1));
        assert!(!any_refresh_running());

        drop(state);
        let _ = std::fs::remove_dir_all(dir);
    }

    // ---- a store that takes turns --------------------------------------------------------

    /// One gap's answers: what each command the page sent in it was told.
    type Gap = Vec<Result<serde_json::Value, String>>;

    /// **A forced refresh as the web host runs it, with a page asking in every gap of its
    /// write.** The page is the second future of a `join!`: on one thread it runs only when
    /// the refresh gives the event loop a turn, which is a Worker's rule — and `biased`, so
    /// each turn the refresh takes is followed by one pass of the page, never two or none.
    /// So what it is told while the phase is `ingesting` was asked between two batches of
    /// [`store`]. `asks(n)` is what the page sends in the `n`th such gap.
    ///
    /// `platform::timer::turn_at_every_pass` makes every gap a turn, so nothing here turns on
    /// whether this machine spends the breather's fifty milliseconds.
    async fn refresh_with_a_page_asking(
        state: &Arc<State>,
        url: &str,
        asks: impl Fn(usize) -> Vec<(&'static str, serde_json::Value)>,
    ) -> (Result<ComboStatus, String>, Vec<Gap>) {
        let _every = crate::platform::timer::turn_at_every_pass();
        loop {
            let phases: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
            let finished = AtomicBool::new(false);
            let refreshing = async {
                let said = phases.clone();
                let answer = refresh_from(state, url, true, &mut |phase, _, _| {
                    said.lock().unwrap().push(phase.to_owned())
                })
                .await;
                finished.store(true, Ordering::SeqCst);
                answer
            };
            let page = async {
                let mut gaps: Vec<Gap> = Vec::new();
                while !finished.load(Ordering::SeqCst) {
                    let phase = phases.lock().unwrap().last().cloned();
                    if phase.as_deref() == Some("ingesting") {
                        let mut gap = Gap::new();
                        for (name, args) in asks(gaps.len()) {
                            gap.push(crate::commands::dispatch(state, name, args, None).await);
                        }
                        gaps.push(gap);
                    }
                    tokio::task::yield_now().await;
                }
                gaps
            };
            let (answer, gaps) = tokio::join!(biased; refreshing, page);
            match answer {
                // The one other test in this binary that claims the refresh in passing.
                Err(e) if gaps.is_empty() && e.contains("already being refreshed") => {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
                answer => return (answer, gaps),
            }
        }
    }

    /// A mock Spellbook serving `body`, and the address to ask it at.
    async fn serving(body: Vec<u8>, last_modified: &str) -> (httpmock::MockServer, String) {
        use httpmock::prelude::*;
        let server = MockServer::start_async().await;
        let stamp = last_modified.to_owned();
        server.mock(move |when, then| {
            when.method(GET).path("/variants.json.gz");
            then.status(200).header("last-modified", stamp).body(body);
        });
        let url = server.url("/variants.json.gz");
        (server, url)
    }

    /// The previous combos a page should go on being told about: one, with its watermark.
    fn hold_one_previous_combo(state: &State) {
        seed_one(&state.db, "kept", "o-kept");
        state
            .lock_db()
            .execute(
                "INSERT INTO combo_meta (id, etag, stamp, fetched_at, checked_at, combo_count, skipped)
                 VALUES (1, 'Sat, 03 Oct 2026 08:00:00 GMT', 'the-old-file', 1, 1, 1, 0)",
                [],
            )
            .unwrap();
    }

    /// **A command a page sends while the combos are being written is answered — from the
    /// previous combos — and the write then lands the new ones.** With [`store`] handed no
    /// turn there is no gap at all, which is the 3.8 s the first browser run measured.
    ///
    /// What each gap is asked, and what it must be told: the status and a card's combos, as
    /// they were before the refresh; **a second refresh**, refused, because the claim is held
    /// until the swap; and **a cache clear**, refused for the same claim.
    #[tokio::test]
    async fn a_command_sent_during_a_streamed_store_is_answered_from_the_previous_combos() {
        let _serial = PAGE_REFRESHES.lock().await;
        use serde_json::{json, Value};
        let variants: Vec<String> = (0..2 * BATCH + 137)
            .map(|i| ok_variant(&format!("v{i}"), "C", &[("A", &format!("o{i}"))]))
            .collect();
        let (_server, url) = serving(
            gzipped(&document(&variants)),
            "Sun, 04 Oct 2026 08:00:00 GMT",
        )
        .await;

        let _page = crate::platform::host::emulate_page();
        let (state, _heard, dir) =
            crate::state::fixtures::single("combos-page-turns", "http://127.0.0.1:1");
        hold_one_previous_combo(&state);

        let (after, gaps) = refresh_with_a_page_asking(&state, &url, |_| {
            vec![
                ("combos_status", Value::Null),
                (
                    "combos_for_card",
                    json!({ "oracleId": "o-kept", "ownedOnly": false, "limit": 5, "offset": 0 }),
                ),
                ("combos_refresh", json!({ "force": true })),
                ("cache_clear", Value::Null),
            ]
        })
        .await;
        let after = after.unwrap();

        assert_eq!(gaps.len(), 3, "one gap after each batch of variants");
        for (n, gap) in gaps.iter().enumerate() {
            let status = gap[0].as_ref().expect("the status answers");
            assert_eq!(status["combos"], json!(1), "gap {n}: {status}");
            assert_eq!(status["stamp"], json!("the-old-file"), "gap {n}: {status}");
            assert_eq!(status["fetchedAt"], json!(1), "gap {n}: {status}");
            let named = gap[1].as_ref().expect("the read answers");
            assert_eq!(named["total"], json!(1), "gap {n}: {named}");
            assert_eq!(
                gap[2].as_ref().unwrap_err(),
                "Combo data is already being refreshed.",
                "gap {n}"
            );
            let clear = gap[3].as_ref().unwrap_err();
            assert!(clear.contains("download is running"), "gap {n}: {clear}");
        }

        assert_eq!(after.combos as usize, 2 * BATCH + 137);
        assert_eq!(after.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        let kept: i64 = state
            .lock_db()
            .query_row("SELECT count(*) FROM combos WHERE id = 'kept'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(kept, 0, "the previous combos went with the swap");
        assert!(!any_refresh_running(), "the claim is given back");

        drop(state);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// **A clear taken between two batches is followed by the swap, and the swap stands** —
    /// the race [`store_in_turns`] writes down. The clear is answered, and truthfully: the
    /// combos are gone and the watermark with them. The staging twins are not its to touch,
    /// so the write goes on, and its one closing transaction installs the file this run
    /// downloaded *with* its watermark: rows and the record of where they came from, never
    /// one without the other, which is the only state that could strand a database.
    ///
    /// The page's own next step, a forced refresh, is refused in the same gap — the claim is
    /// still held — and that refusal is what the reader is shown; the combos arrive anyway.
    #[tokio::test]
    async fn a_clear_taken_between_two_batches_is_followed_by_the_swap() {
        let _serial = PAGE_REFRESHES.lock().await;
        use serde_json::{json, Value};
        let variants: Vec<String> = (0..2 * BATCH + 137)
            .map(|i| ok_variant(&format!("v{i}"), "C", &[("A", &format!("o{i}"))]))
            .collect();
        let (_server, url) = serving(
            gzipped(&document(&variants)),
            "Sun, 04 Oct 2026 08:00:00 GMT",
        )
        .await;

        let _page = crate::platform::host::emulate_page();
        let (state, _heard, dir) =
            crate::state::fixtures::single("combos-page-clear", "http://127.0.0.1:1");
        hold_one_previous_combo(&state);

        // The Settings press, in the first gap: clear, then refresh. Then a status in each.
        let (after, gaps) = refresh_with_a_page_asking(&state, &url, |gap| {
            let mut asks = Vec::new();
            if gap == 0 {
                asks.push(("combos_clear", Value::Null));
                asks.push(("combos_refresh", json!({ "force": true })));
            }
            asks.push(("combos_status", Value::Null));
            asks
        })
        .await;
        let after = after.unwrap();
        assert_eq!(gaps.len(), 3);

        // The clear's own answer: a database that has never ingested.
        let cleared = gaps[0][0].as_ref().expect("the clear is taken");
        assert_eq!(cleared["combos"], json!(0), "{cleared}");
        assert_eq!(cleared["fetchedAt"], Value::Null, "{cleared}");
        assert_eq!(cleared["stale"], json!(true), "{cleared}");
        assert_eq!(
            gaps[0][1].as_ref().unwrap_err(),
            "Combo data is already being refreshed."
        );
        // …and it stays that way for as long as the write is still staging.
        for gap in &gaps {
            let status = gap.last().unwrap().as_ref().unwrap();
            assert_eq!(status["combos"], json!(0), "{status}");
            assert_eq!(status["fetchedAt"], Value::Null, "{status}");
        }

        // Then the swap: the new file's rows, and its watermark with them.
        assert_eq!(after.combos as usize, 2 * BATCH + 137);
        assert_eq!(after.stamp.as_deref(), Some("2026-08-27T03:12:44Z"));
        assert!(after.fetched_at.is_some());
        let (rows, cards, held, staging): (i64, i64, Option<String>, i64) = {
            let conn = state.lock_db();
            (
                conn.query_row("SELECT count(*) FROM combos", [], |r| r.get(0))
                    .unwrap(),
                conn.query_row("SELECT count(*) FROM combo_cards", [], |r| r.get(0))
                    .unwrap(),
                conn.query_row("SELECT etag FROM combo_meta", [], |r| r.get(0))
                    .unwrap(),
                conn.query_row(
                    "SELECT count(*) FROM corpus.sqlite_master WHERE name LIKE 'combo%_staging'",
                    [],
                    |r| r.get(0),
                )
                .unwrap(),
            )
        };
        assert_eq!(rows as usize, 2 * BATCH + 137);
        assert_eq!(cards as usize, 2 * BATCH + 137);
        assert_eq!(held.as_deref(), Some("Sun, 04 Oct 2026 08:00:00 GMT"));
        assert_eq!(staging, 0);
        assert!(!any_refresh_running());

        drop(state);
        let _ = std::fs::remove_dir_all(dir);
    }
}
