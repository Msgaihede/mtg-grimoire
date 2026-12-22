//! Scryfall JSONL card object -> one `cards` row.
//!
//! Pure parsing: no I/O, no database. The layout zoo is the whole difficulty here.
//! Measured against real `default_cards` data, the traps this module absorbs are:
//!
//! - `reversible_card` has **no** top-level `oracle_id`, `cmc`, `type_line` or
//!   `mana_cost` — they live in `card_faces[0]`, so every one of those reads falls
//!   back to the first face.
//! - Every layout with two physical sides — `reversible_card`, `transform`, `modal_dfc`,
//!   `double_faced_token`, `art_series` — has **no** top-level `illustration_id` either: each
//!   face carries its own. It falls back to the front face like the fields above, or the
//!   printing joins no art tag at all (issue #1727: the eight Star Trek Secret Lair reversibles
//!   missing from `atag:star-trek`).
//! - `colors` is absent on cards whose colors are defined per face (transform,
//!   modal_dfc, reversible), so it falls back too. `color_identity` never does:
//!   it is a whole-card property and only ever appears at the top level.
//! - `meld` has top-level images and **no** `card_faces` at all; `transform`,
//!   `modal_dfc`, `double_faced_token` and `art_series` are the reverse — images per
//!   face and nothing at the top level. Both shapes are resolved here, into two
//!   columns that live data never fills at once, and a few hundred printings (art
//!   series, mostly) fill neither.
//! - `prices` values are decimal **strings** or `null`, never JSON numbers.
//! - `collector_number` is text (`"1★"`, `"99b"`, `"A-193"`) and `cmc` is decimal
//!   (`0.5` on un-cards), so neither may be narrowed to an integer.
//! - `games` — not `digital` — decides whether a printing is ownable on paper.

use serde_json::Value;

/// One row of `cards`. Field order mirrors the `cards` column list in [`crate::schema`].
#[derive(Debug, Clone)]
pub struct CardRow {
    pub id: String,
    pub oracle_id: Option<String>,
    pub name: String,
    pub lang: String,
    pub released_at: Option<String>,
    pub set_code: String,
    pub set_name: Option<String>,
    pub collector_number: String,
    pub rarity: Option<String>,
    pub layout: String,
    pub mana_cost: Option<String>,
    pub cmc: Option<f64>,
    pub type_line: Option<String>,
    pub oracle_text: Option<String>,
    pub colors: Option<String>,
    pub color_identity: Option<String>,
    pub legalities: Option<String>,
    /// [`crate::legalities`]' mask of the line above, a column of its own since v9: the
    /// format filter is a bitwise test rather than 23 `json_extract`s per row, and — the
    /// part no blob can do at any price — it can live in an index.
    pub legal_mask: u64,
    pub games: Option<String>,
    pub finishes: Option<String>,
    pub prices: Option<String>,
    pub price_usd: Option<f64>,
    pub price_eur: Option<f64>,
    pub faces: Option<String>,
    /// The picture this printing carries — the key art tags join on. Top level first, then
    /// `card_faces[0]`: a printing with two physical sides keeps its illustration ids on its
    /// faces only, so without the fallback every DFC, reversible card and art-series card read
    /// NULL here and matched no art tag (issue #1727). The front face, because that is the
    /// face the printing is shown and filed by — the same choice [`CardRow::artist`] makes.
    pub illustration_id: Option<String>,
    pub frame_effects: Option<String>,
    pub border_color: Option<String>,
    pub full_art: bool,
    pub promo: bool,
    pub promo_types: Option<String>,
    pub digital: bool,
    pub is_paper: bool,
    pub edhrec_rank: Option<i64>,
    pub game_changer: bool,
    /// Which of the Commander Format Panel's five groups a Game Changer is in — Scryfall's
    /// `game_changer_category`, verbatim (`fastmana`, `tutor`, `advantage`, `disruption`,
    /// `combo`). `None` on every card that is not one: Scryfall leaves the key off.
    pub game_changer_category: Option<String>,
    pub image_status: Option<String>,
    pub image_updated_at: Option<String>,
    /// The four WEBP variants from the top-level `image_uris`, as compact JSON.
    /// `None` for the 3.7% of printings that have no top-level image object at all.
    pub image_uris: Option<String>,
    /// One entry per `card_faces[i]`: the same object, or JSON `null` for a face with no
    /// images. `None` when no face has any, which keeps `split`/`adventure`/`flip`
    /// (two faces, one physical side, images at the top level) out of the column.
    pub face_image_uris: Option<String>,
    /// Who drew it. A column of its own since v3: it is one short string per row, and
    /// reading it back out of `raw` on every card-detail query was the last thing keeping
    /// that blob in the hot path. Top level first, then the front face — a reversible card
    /// has no top-level artist.
    pub artist: Option<String>,
    /// The printed power and toughness, **as text**, columns of their own since v5.
    ///
    /// Text because that is what they are: `"*"`, `"1+*"`, `"7-*"` and `"∞"` all ship in
    /// real data, and `"0"` is a printed zero while absent means *no P/T box at all* — the
    /// distinction CR 903.3 turns on, since a Vehicle or Spacecraft **with a P/T box** can
    /// be a commander in 2026 and one without cannot. Same fallback as [`CardRow::artist`]:
    /// top level, then `card_faces[0]`, because a transform's P/T live only on its faces.
    pub power: Option<String>,
    pub toughness: Option<String>,
    pub search_text: String,
    /// The original bulk line, gzipped. `raw` is far and away the largest column in the
    /// database — 622 MB of it, measured live over 116 568 rows, in a `mtg.db` of 2 018 MB
    /// — and nothing reads it at runtime any more, so it is stored the way an archive is
    /// stored: gzip takes those 622 MB to roughly 236 MB. Written into a column *declared*
    /// `TEXT NOT NULL` — SQLite's TEXT affinity leaves a BLOB a BLOB, so the storage class
    /// is honest even though the declaration is v1's and frozen.
    pub raw: Vec<u8>,
    /// Which colours of mana this card can **make** — corpus schema 3.
    ///
    /// **Concatenated single letters, [`CardRow::colors`]' form and never JSON**: `["W","U"]`
    /// becomes `"WU"`, built by the same [`joined_letters`]. Scryfall also emits `"C"` for
    /// colourless and, on a handful of cards, `"2"` (Ancient Tomb's kind); both are single
    /// characters, so the letter form carries them with no second shape.
    ///
    /// ⚠️ **`Some("")` for a card that produces nothing, and never `None` — this is the whole
    /// fence.** Scryfall omits the key entirely for Lightning Bolt, and [`joined_letters`]
    /// answers `None` for a missing key, so the read below deliberately does not pass that
    /// `None` through. Every row written from a bulk line therefore carries a *string*, which
    /// is what makes `cards.produced_mana IS NULL` mean exactly one thing on disk: **this row
    /// predates the column**. [`crate::deck::fill_unknown_produced_mana`] is built on that and
    /// on nothing else — a `None` here would make an ordinary Bolt indistinguishable from an
    /// un-migrated row and buy it a gunzip on every deck open, for ever.
    ///
    /// **Top level only, no face fallback**, unlike [`CardRow::colors`]. `produced_mana` is a
    /// whole-card property in Scryfall's schema (an MDFC with a land back carries it at the top
    /// level), so a face read would be a second source for one fact.
    pub produced_mana: Option<String>,
    /// The card's **keyword abilities** — corpus schema 5.
    ///
    /// **Lowercased, pipe-delimited _and wrapped_**: `["Flying","Vigilance"]` becomes
    /// `"|flying|vigilance|"`. Scryfall matches `kw:` against a closed vocabulary rather than
    /// as a substring — `kw:fly` is refused outright, measured 2026-09-22 — and
    /// [`crate::filters::push_card_filters`] reproduces that with
    /// `instr(keywords, '|flying|') > 0`, so the **leading and trailing** delimiters are the
    /// whole of what stops `kw:fly` matching `flying`. A separator-only form (`flying|
    /// vigilance`) would leave the first and last keyword unfenced on one side each.
    ///
    /// ⚠️ **`Some("")` for a card with no keywords, never `None` — [`CardRow::produced_mana`]'s
    /// fence exactly, and NULL therefore means one thing only: this row predates the column.**
    ///
    /// This read `None` until the live pass on 2026-09-22 and it was wrong in a way only real
    /// rows showed. The `kw:` predicate bridges the pre-ingest window with a `keywords IS NULL`
    /// arm that falls back to the card's rules text — sound while NULL means "not ingested
    /// yet", and unsound the moment it also means "ingested, has no keywords". After a full
    /// ingest **68,808 of 118,609 printings were NULL**, all of them simply keywordless, and
    /// every one of them was being matched from its rules text: `kw:flying` picked up 2,435
    /// printings that merely *mention* flying — *Mystic Skyfish* ("gains flying"),
    /// *Workshop Elders* ("have flying"), *Destructive Tampering* ("creatures without
    /// flying"). Not a window that closes at the next sync: a permanent 58%-of-the-corpus hole.
    ///
    /// An empty string cannot match, and the direction is worth stating because the doc this
    /// replaces had it backwards: the predicate is `instr(keywords, '|flying|')`, so the
    /// **row** is the haystack and the wrapped keyword is the needle. A row holding `""` — or
    /// `"|"` — contains no `|flying|` and answers no `kw:` at all. A bare delimiter would only
    /// match everything if it were the *needle*, which it never is.
    ///
    /// **`to_ascii_lowercase`, matching what the predicate binds.** `str::to_lowercase` is
    /// Unicode-aware and the query side folds with `to_ascii_lowercase`; two different folds
    /// over one column is a match that depends on which side saw the string first.
    ///
    /// **Top level only, no face fallback**, for `produced_mana`'s reason: Scryfall publishes
    /// `keywords` as a whole-card property and a face read would be a second source for one
    /// fact.
    pub keywords: Option<String>,
    /// The facts about this printing that the search box's newer terms ask and no column holds —
    /// corpus schema 8 — as **one compact JSON object**, built by [`print_facts`].
    ///
    /// Thirteen keys, each **written only when the bulk line carries it** with the type below:
    ///
    /// - strings: `loyalty` (`loy:`, text for [`CardRow::power`]'s reason — `"X"` and `"*"`
    ///   ship), `flavor_text` (`ft:`), `watermark` (`wm:`), `frame` (`frame:1993` … `future`),
    ///   `security_stamp` (`stamp:`), and `color_indicator` (`has:indicator`), the last as
    ///   concatenated letters, [`CardRow::colors`]' form (`["G"]` -> `"G"`);
    /// - booleans, copied as sent whichever way they point: `reserved`, `reprint`, `textless`,
    ///   `oversized`, `story_spotlight`, `booster`, `variation` (the `is:` words).
    ///
    /// `frame`, `security_stamp` and the booleans are whole-printing properties and read the top
    /// level only. **`loyalty`, `watermark`, `color_indicator` and `flavor_text` fall back to the
    /// faces**, because on a multi-faced printing that is where Scryfall puts them: the first three
    /// take the top level, then the **first face that carries one** — a colour indicator is almost
    /// always on a transform's *back* face (Insectile Aberration's `U`), and a planeswalker's
    /// loyalty can be too (Jace, Telepath Unbound behind Jace, Vryn's Prodigy), so a front-face-only
    /// read would make `has:indicator` miss nearly every card it exists for. `flavor_text` takes the
    /// top level, else **every** face's joined with `"\n"`, since an `ft:` term over a split card
    /// should find a word on either half. An empty string is a fact nobody printed and is left out,
    /// so `has:flavor` and its siblings read *key present*.
    ///
    /// ⚠️ **`Some("{}")` at the least, never `None`** — [`CardRow::keywords`]' fence, and NULL in
    /// the column therefore means one thing only: *this row predates corpus schema 8*. A bare card
    /// with none of the thirteen is the object `{}`, a fact about the card and not a missing row.
    ///
    /// **Keys are inserted in alphabetical order**, so the stored text is one string whether
    /// `serde_json`'s map sorts (its default) or keeps insertion order (its `preserve_order`
    /// feature, which any crate in the build could turn on for everyone).
    pub print_facts: Option<String>,
}

/// A bulk line, gzipped for storage.
///
/// `Compression::fast` rather than the default, and this runs 116 568 times inside a sync
/// the user is watching. Measured over 5 828 real bulk lines: level 1 compresses 2.64:1 at
/// roughly **twice** the throughput of level 6, which manages 2.93:1 — so the default buys
/// about a tenth more ratio (236 MB against 212 MB across the corpus) for double the time.
/// Level 1 costs ~3.4 s over a full ingest; level 6 would cost ~7.1 s.
///
/// A compressor that somehow fails hands back the plain bytes — [`raw_json`] reads both,
/// so the fallback costs disk rather than correctness.
pub fn gzip_raw(line: &str) -> Vec<u8> {
    use std::io::Write;
    let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    if enc.write_all(line.as_bytes()).is_err() {
        return line.as_bytes().to_vec();
    }
    enc.finish().unwrap_or_else(|_| line.as_bytes().to_vec())
}

/// The stored `raw` bytes as JSON text, whichever way they were written.
///
/// A gzip member always begins `1f 8b`; a Scryfall card line always begins `{`. That is
/// the whole discriminator, and it is what lets a database that has migrated to v3 but not
/// yet synced — every row still plain text — be read by the same code as one that has.
///
/// Read the column with `CAST(raw AS BLOB)`: rusqlite will not hand a TEXT value out as
/// `Vec<u8>`, and the cast is free for a value that is already a BLOB.
pub fn raw_json(stored: &[u8]) -> Option<String> {
    use std::io::Read;
    if stored.starts_with(&[0x1f, 0x8b]) {
        let mut out = String::new();
        flate2::read::GzDecoder::new(stored)
            .read_to_string(&mut out)
            .ok()?;
        return Some(out);
    }
    String::from_utf8(stored.to_vec()).ok()
}

/// A string field, if present and actually a string.
fn s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_owned)
}

/// `["W","U"]` -> `"WU"`. Scryfall's color arrays are single letters, and the
/// concatenated form is what queries like `colors LIKE '%R%'` need.
fn joined_letters(v: &Value, k: &str) -> Option<String> {
    v.get(k)
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect::<String>())
}

/// `["Flying","Vigilance"]` -> `"|flying|vigilance|"` — corpus schema 5's storage form.
///
/// [`joined_letters`]' neighbour and deliberately not a reuse of it: colour letters are one
/// character each and concatenate unambiguously, while keywords are words and need a
/// separator that cannot occur inside one. `|` is that separator — no Scryfall keyword
/// contains a pipe, and several contain spaces (`First strike`, `Protection from`), a comma
/// (`Partner with`) and a hyphen.
///
/// **Wrapped as well as delimited**, so the first and last entries are fenced on both sides
/// and `instr(keywords, '|flying|')` cannot match a prefix. And **`Some("")` rather than
/// `None`** for the empty and absent cases alike, so that NULL in the column keeps exactly one
/// meaning — "this row predates corpus schema 5" — which is what the `kw:` predicate's bridge
/// arm is built on. Both rules are [`CardRow::keywords`]', and the second one cost a live pass
/// to find.
///
/// An entry that is not a string is dropped rather than stringified, which is [`s`]'s rule
/// and `joined_letters`'; an array of nothing but such entries is therefore `Some("")` too —
/// the card has no storable keywords, which is a fact about the card and not a missing row.
fn delimited_keywords(v: &Value) -> String {
    let words: Vec<String> = v
        .get("keywords")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .filter(|w| !w.is_empty())
                .map(str::to_ascii_lowercase)
                .collect()
        })
        .unwrap_or_default();
    if words.is_empty() {
        String::new()
    } else {
        format!("|{}|", words.join("|"))
    }
}

/// A string field, if present, a string, and not empty — [`print_facts`]' read, where an empty
/// string is a fact nobody printed.
fn printed(v: &Value, k: &str) -> Option<String> {
    s(v, k).filter(|t| !t.is_empty())
}

/// The [`CardRow::print_facts`] object for one bulk line — corpus schema 8.
///
/// Every key is optional and written only when the line carries a value of the right type; see
/// the field's doc for the thirteen keys, their sources and why four of them fall back to the
/// faces. The map is filled in **alphabetical key order** so its text does not depend on which
/// `serde_json` map is compiled in.
///
/// Always a `String` and at least `{}`: the caller stores it as `Some`, so a NULL in the column
/// keeps exactly the meaning "predates the column".
fn print_facts(v: &Value, faces: Option<&Vec<Value>>) -> String {
    let faces: &[Value] = faces.map_or(&[], Vec::as_slice);
    // Top level, then the first face that carries the key — not `card_faces[0]` alone: a
    // transform's colour indicator, and sometimes its loyalty, live on the back face.
    let top_then_faces =
        |read: &dyn Fn(&Value) -> Option<String>| read(v).or_else(|| faces.iter().find_map(read));
    let flavor = printed(v, "flavor_text").or_else(|| {
        let each: Vec<String> = faces
            .iter()
            .filter_map(|f| printed(f, "flavor_text"))
            .collect();
        (!each.is_empty()).then(|| each.join("\n"))
    });
    let indicator =
        top_then_faces(&|o: &Value| joined_letters(o, "color_indicator").filter(|l| !l.is_empty()));

    let text = |t: Option<String>| t.map(Value::String);
    let flag = |k: &str| v.get(k).and_then(Value::as_bool).map(Value::Bool);
    // Alphabetical, so insertion order and sorted order are one order — see the doc above.
    let facts = [
        ("booster", flag("booster")),
        ("color_indicator", text(indicator)),
        ("flavor_text", text(flavor)),
        ("frame", text(printed(v, "frame"))),
        (
            "loyalty",
            text(top_then_faces(&|o: &Value| printed(o, "loyalty"))),
        ),
        ("oversized", flag("oversized")),
        ("reprint", flag("reprint")),
        ("reserved", flag("reserved")),
        ("security_stamp", text(printed(v, "security_stamp"))),
        ("story_spotlight", flag("story_spotlight")),
        ("textless", flag("textless")),
        ("variation", flag("variation")),
        (
            "watermark",
            text(top_then_faces(&|o: &Value| printed(o, "watermark"))),
        ),
    ];
    let out: serde_json::Map<String, Value> = facts
        .into_iter()
        .filter_map(|(k, val)| val.map(|x| (k.to_owned(), x)))
        .collect();
    Value::Object(out).to_string()
}

/// The names a printing carries on the cardboard that are not its Oracle name.
///
/// Two Scryfall fields, at the top level and on every face: **`flavor_name`** (Godzilla,
/// Secret Lair, the Avatar reprints — TLE 44 is *Return of the Wildspeaker* printed as
/// *Earth Rumble Triumph*) and **`printed_name`**, which English cards carry too since the
/// September 2025 Omenpaths change (OM1 1 is *Spectacular Spider-Man* printed as *Ademi of the
/// Silkchutes*); a localised printing's translated name comes along with it. Both verified
/// against `api.scryfall.com` on 2026-09-27, including a double-faced Secret Lair whose two
/// `flavor_name`s live on its faces and nowhere else.
///
/// Split on `" // "` and de-duplicated case-insensitively, and **anything that is already one
/// of the card's own names is dropped** — a printed name that merely repeats the Oracle one
/// would only double that word's weight in `bm25`.
fn print_names(v: &Value, faces: Option<&Vec<Value>>) -> Vec<String> {
    let objects = || std::iter::once(v).chain(faces.into_iter().flatten());
    let mut seen: Vec<String> = objects()
        .filter_map(|o| o.get("name").and_then(Value::as_str))
        .flat_map(|n| n.split(" // "))
        .map(str::to_lowercase)
        .collect();
    let mut out = Vec::new();
    for o in objects() {
        for k in ["flavor_name", "printed_name"] {
            let Some(names) = o.get(k).and_then(Value::as_str) else {
                continue;
            };
            for n in names.split(" // ").map(str::trim).filter(|n| !n.is_empty()) {
                let folded = n.to_lowercase();
                if !seen.contains(&folded) {
                    seen.push(folded);
                    out.push(n.to_owned());
                }
            }
        }
    }
    out
}

/// Store an object/array field verbatim as compact JSON. Used for the fields whose
/// shape grows over time (`legalities` gained formats; `promo_types` is open-ended),
/// so a new Scryfall key never needs a migration.
fn compact(v: &Value, k: &str) -> Option<String> {
    v.get(k).filter(|x| !x.is_null()).map(|x| x.to_string())
}

/// The four WEBP variants of an object's `image_uris`, as a JSON object — `None` when
/// the object carries no `image_uris` at all.
///
/// Reduced rather than stored verbatim: Scryfall ships eleven keys, seven of them the
/// legacy JPG/PNG family its own docs mark as *replaced*. `raw` keeps the rest.
///
/// All four keys are always written, a variant the source lacks as JSON `null`, because
/// the v2 backfill builds the same object with `json_object('thumb', json_extract(…), …)`
/// and SQLite writes those nulls too. A backfilled row and an ingested row have to be the
/// same object for the same input — see
/// `schema::tests::the_backfill_and_the_ingest_agree_on_every_image_shape`. (The one
/// input the two would answer differently is an `image_uris` that is not an object at
/// all, which the API does not emit and which is better stored as nothing.)
fn webp_uris(o: &Value) -> Option<Value> {
    let uris = o.get("image_uris")?.as_object()?;
    let out = crate::schema::IMAGE_VARIANTS
        .iter()
        .map(|k| {
            let uri = uris.get(*k).and_then(Value::as_str);
            let uri = uri.map_or(Value::Null, |u| Value::String(u.to_owned()));
            ((*k).to_owned(), uri)
        })
        .collect();
    Some(Value::Object(out))
}

/// A price, which Scryfall sends as a decimal string (`"0.32"`) or `null` — never a
/// JSON number. `as_str` is therefore the only correct read: a numeric parse would
/// silently return `None` for every real price if the type ever flipped.
fn price(v: &Value, k: &str) -> Option<f64> {
    v.get("prices")?.get(k)?.as_str()?.parse().ok()
}

impl CardRow {
    /// The parse without a line to remember, where `raw` is the serialization of `v`.
    ///
    /// Test-only, and deliberately so: production reads a line and parses it, so it always
    /// has the verbatim bytes and must pass them. This exists because most of the parser's
    /// tests are about the *derived* columns and have no interest in `raw` — building the
    /// line back out of the `Value` keeps their call shape a single argument.
    #[cfg(any(test, feature = "testing"))]
    pub fn from_json(v: &Value) -> Option<CardRow> {
        CardRow::from_json_line(v, &v.to_string())
    }

    /// `None` => skip line (not a card object).
    ///
    /// `line` is borrowed, not moved. It used to be moved because it *became* the row's
    /// `raw` and copying 117 k lines of ~5 KB was half a gigabyte of pointless memcpy;
    /// since v3 `raw` is [`gzip_raw`]'s output — a buffer of its own either way — so
    /// taking ownership would buy nothing and only constrain the caller.
    ///
    /// It is the line the value was parsed *from*, not `v.to_string()`: serde re-orders
    /// and re-formats, and the column's promise is verbatim — gzipped, but verbatim.
    pub fn from_json_line(v: &Value, line: &str) -> Option<CardRow> {
        if v.get("object")?.as_str()? != "card" {
            return None;
        }
        let faces = v.get("card_faces").and_then(Value::as_array);
        let face0 = faces.and_then(|f| f.first());
        // Top level first, then the front face: the fallback that keeps reversible
        // cards (and anything else that moves fields onto faces) out of the skip pile.
        let pick = |k: &str| s(v, k).or_else(|| face0.and_then(|f| s(f, k)));
        let cmc = v
            .get("cmc")
            .and_then(Value::as_f64)
            .or_else(|| face0.and_then(|f| f.get("cmc")).and_then(Value::as_f64));
        let games: Vec<&str> = v
            .get("games")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();

        // The FTS haystack. Face name/type/text are folded in so a search for the back
        // half of a DFC ("Insectile Aberration") finds the printing it belongs to.
        let mut search_text = v
            .get("oracle_text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if let Some(fs) = faces {
            for f in fs {
                for k in ["name", "type_line", "oracle_text"] {
                    if let Some(t) = f.get(k).and_then(Value::as_str) {
                        search_text.push(' ');
                        search_text.push_str(t);
                    }
                }
            }
        }
        // And the names this *printing* was printed under, so "Earth Rumble Triumph" finds
        // the TLE Return of the Wildspeaker — issue #580. Per printing by construction, which
        // is what lets a collapsed search offer the printing that bears the name.
        for alt in print_names(v, faces) {
            search_text.push(' ');
            search_text.push_str(&alt);
        }

        Some(CardRow {
            id: s(v, "id")?,
            oracle_id: pick("oracle_id"),
            name: s(v, "name")?,
            lang: s(v, "lang")?,
            released_at: s(v, "released_at"),
            set_code: s(v, "set")?,
            set_name: s(v, "set_name"),
            collector_number: s(v, "collector_number")?,
            rarity: s(v, "rarity"),
            layout: s(v, "layout")?,
            mana_cost: pick("mana_cost"),
            cmc,
            type_line: pick("type_line"),
            oracle_text: s(v, "oracle_text"),
            colors: joined_letters(v, "colors")
                .or_else(|| face0.and_then(|f| joined_letters(f, "colors"))),
            color_identity: joined_letters(v, "color_identity"),
            legalities: compact(v, "legalities"),
            legal_mask: v.get("legalities").map_or(0, crate::legalities::legal_mask),
            games: compact(v, "games"),
            finishes: compact(v, "finishes"),
            prices: compact(v, "prices"),
            // Foil-only and etched-only printings have a null `usd`; fall through so a
            // collection still shows a value for them.
            price_usd: price(v, "usd")
                .or_else(|| price(v, "usd_foil"))
                .or_else(|| price(v, "usd_etched")),
            price_eur: price(v, "eur").or_else(|| price(v, "eur_foil")),
            faces: compact(v, "card_faces"),
            illustration_id: pick("illustration_id"),
            frame_effects: compact(v, "frame_effects"),
            border_color: s(v, "border_color"),
            full_art: v.get("full_art").and_then(Value::as_bool).unwrap_or(false),
            promo: v.get("promo").and_then(Value::as_bool).unwrap_or(false),
            promo_types: compact(v, "promo_types"),
            digital: v.get("digital").and_then(Value::as_bool).unwrap_or(false),
            is_paper: games.contains(&"paper"),
            edhrec_rank: v.get("edhrec_rank").and_then(Value::as_i64),
            game_changer: v
                .get("game_changer")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            game_changer_category: s(v, "game_changer_category"),
            image_status: s(v, "image_status"),
            image_updated_at: s(v, "image_updated_at"),
            image_uris: webp_uris(v).map(|u| u.to_string()),
            // Per face index, never per card: `transform` and friends have two physical
            // sides and the URL path segment is `front`/`back` accordingly. Iterating
            // `card_faces` in order is what makes index 0 the front — the order is the
            // array's, not something reconstructed from the URLs. A face with no images
            // becomes a JSON `null` in place, so index 1 never silently resolves to
            // index 0's art, and a faces array with no images at all stays `None`.
            face_image_uris: faces.and_then(|fs| {
                let per: Vec<Value> = fs
                    .iter()
                    .map(|f| webp_uris(f).unwrap_or(Value::Null))
                    .collect();
                let any = per.iter().any(|x| !x.is_null());
                any.then(|| Value::Array(per).to_string())
            }),
            artist: pick("artist"),
            power: pick("power"),
            toughness: pick("toughness"),
            search_text,
            raw: gzip_raw(line),
            // **`Some` unconditionally**, so that NULL in the column keeps exactly one
            // meaning — see the field's doc. `joined_letters` answers `None` for the key
            // Scryfall omits on every card that makes no mana, and passing that through
            // would spell "makes nothing" and "row predates the column" the same way.
            produced_mana: Some(joined_letters(v, "produced_mana").unwrap_or_default()),
            // **`None` where `produced_mana` above is `Some("")`**, and the asymmetry is the
            // point rather than an oversight — see the field's doc. A wrapped empty value is
            // `"|"`, which is a substring of every other value this column ever holds, so
            // storing it would make one keywordless card match every `kw:` in the app.
            // `Some` unconditionally, `produced_mana`'s rule one field up: NULL in this
            // column must mean "predates corpus schema 5" and nothing else, because the
            // `kw:` bridge reads it that way.
            keywords: Some(delimited_keywords(v)),
            // `Some` unconditionally and `{}` at the least, the fence `keywords` keeps one line
            // up: NULL in this column must mean "predates corpus schema 8" and nothing else.
            print_facts: Some(print_facts(v, faces)),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(line: &str) -> CardRow {
        CardRow::from_json(&serde_json::from_str(line).unwrap()).unwrap()
    }

    #[test]
    fn normal_card_maps_hot_columns() {
        let c = parse(
            r#"{"object":"card","id":"aaa","oracle_id":"ooo","name":"Lightning Bolt","lang":"en","layout":"normal","set":"lea","set_name":"Limited Edition Alpha","collector_number":"161","rarity":"common","cmc":1.0,"type_line":"Instant","oracle_text":"Deal 3 damage.","mana_cost":"{R}","colors":["R"],"color_identity":["R"],"legalities":{"vintage":"restricted"},"games":["paper"],"finishes":["nonfoil"],"prices":{"usd":"400.50","usd_foil":null,"usd_etched":null,"eur":"380.00","eur_foil":null,"tix":"1.2"},"digital":false}"#,
        );
        assert_eq!(c.name, "Lightning Bolt");
        assert_eq!(c.colors.as_deref(), Some("R"));
        assert_eq!(c.price_usd, Some(400.50));
        assert!(c.is_paper);
        assert!(c.search_text.contains("Deal 3 damage."));
    }

    #[test]
    fn reversible_card_tolerates_missing_top_level_fields() {
        let c = parse(
            r#"{"object":"card","id":"bbb","name":"Jinnie Fay // Jinnie Fay","lang":"en","layout":"reversible_card","set":"sld","collector_number":"1556","games":["paper"],"finishes":["foil"],"digital":false,"card_faces":[{"name":"Jinnie Fay","oracle_id":"o1","cmc":3.0,"type_line":"Legendary Creature","oracle_text":"Face text.","image_uris":{"grid":"u"}},{"name":"Jinnie Fay","oracle_id":"o2","type_line":"Legendary Creature"}]}"#,
        );
        assert_eq!(c.oracle_id.as_deref(), Some("o1")); // falls back to first face
        assert_eq!(c.cmc, Some(3.0));
        assert_eq!(c.type_line.as_deref(), Some("Legendary Creature"));
        assert!(c.search_text.contains("Face text."));
    }

    /// Issue #1727: Momentary Blink (sld 2745) has no top-level `illustration_id` — each face
    /// carries its own — and read NULL, so `atag:star-trek` never reached it. The front face's
    /// id is the printing's, as every other face fallback here takes the front.
    #[test]
    fn a_reversible_card_takes_its_illustration_from_the_front_face() {
        let c = parse(
            r#"{"object":"card","id":"dca9d627","name":"Momentary Blink // Momentary Blink","lang":"en","layout":"reversible_card","set":"sld","collector_number":"2745","games":["paper"],"card_faces":[{"name":"Momentary Blink","oracle_id":"a3ec","illustration_id":"fa0208b1"},{"name":"Momentary Blink","oracle_id":"a3ec","illustration_id":"5dccb55a"}]}"#,
        );
        assert_eq!(c.illustration_id.as_deref(), Some("fa0208b1"));
    }

    /// The same gap on every two-sided layout, not only reversibles: Delver's picture is on
    /// its faces too.
    #[test]
    fn a_transform_card_takes_its_illustration_from_the_front_face() {
        let c = parse(
            r#"{"object":"card","id":"d","name":"Delver of Secrets // Insectile Aberration","lang":"en","layout":"transform","set":"isd","collector_number":"51","games":["paper"],"card_faces":[{"name":"Delver of Secrets","illustration_id":"1c2fee9b"},{"name":"Insectile Aberration","illustration_id":"c2b5f731"}]}"#,
        );
        assert_eq!(c.illustration_id.as_deref(), Some("1c2fee9b"));
    }

    /// The top level still wins where it exists — an adventure or a split card carries its
    /// one picture there, and its faces may name the same id or none.
    #[test]
    fn a_top_level_illustration_beats_the_faces() {
        let c = parse(
            r#"{"object":"card","id":"b","name":"Bonecrusher Giant // Stomp","lang":"en","layout":"adventure","set":"eld","collector_number":"115","games":["paper"],"illustration_id":"top","card_faces":[{"name":"Bonecrusher Giant","illustration_id":"face"},{"name":"Stomp"}]}"#,
        );
        assert_eq!(c.illustration_id.as_deref(), Some("top"));

        let none = parse(
            r#"{"object":"card","id":"n","name":"Faceless","lang":"en","layout":"normal","set":"x","collector_number":"1","games":["paper"]}"#,
        );
        assert_eq!(
            none.illustration_id, None,
            "no picture anywhere is still NULL"
        );
    }

    #[test]
    fn collector_number_star_and_fractional_cmc_survive() {
        let c = parse(
            r#"{"object":"card","id":"ccc","name":"Little Girl","lang":"en","layout":"normal","set":"unh","collector_number":"1★","cmc":0.5,"type_line":"Creature","games":["paper"],"finishes":["nonfoil"],"digital":false}"#,
        );
        assert_eq!(c.collector_number, "1★");
        assert_eq!(c.cmc, Some(0.5));
    }

    /// The ingest fills the mask natively, so the v9 backfill is only ever paid once — and
    /// a printing Scryfall gave no `legalities` at all masks to zero, which is legal
    /// nowhere and is an answer rather than a gap.
    #[test]
    fn a_parsed_row_carries_its_legality_mask() {
        let c = parse(
            r#"{"object":"card","id":"x","name":"Bolt","lang":"en","layout":"normal","set":"lea",
                "collector_number":"1","legalities":{"modern":"legal"},"games":["paper"]}"#,
        );
        assert_eq!(c.legal_mask, crate::legalities::bit("modern").unwrap());

        let none = parse(
            r#"{"object":"card","id":"y","name":"No Legalities","lang":"en","layout":"normal",
                "set":"lea","collector_number":"2","games":["paper"]}"#,
        );
        assert_eq!(none.legal_mask, 0);
    }

    #[test]
    fn non_card_object_returns_none() {
        assert!(CardRow::from_json(&serde_json::json!({"object":"error"})).is_none());
    }

    #[test]
    fn arena_only_card_is_not_paper() {
        let c = parse(
            r#"{"object":"card","id":"ddd","name":"A-Nadu","lang":"en","layout":"normal","set":"mh3","collector_number":"A-193","games":["arena"],"finishes":["nonfoil"],"digital":true}"#,
        );
        assert!(!c.is_paper);
        assert!(c.digital);
    }

    #[test]
    fn top_level_images_are_reduced_to_the_four_webp_variants() {
        let c = parse(
            r#"{"object":"card","id":"aaa","name":"Lightning Bolt","lang":"en","layout":"normal","set":"lea","collector_number":"161","games":["paper"],"finishes":["nonfoil"],"digital":false,"image_uris":{"small":"s.jpg","normal":"n.jpg","large":"l.jpg","png":"p.png","art_crop":"ac.jpg","border_crop":"bc.jpg","thumb":"t.webp","grid":"g.webp","display":"d.webp","art":"a.webp","crop":"c.webp"}}"#,
        );
        let uris: serde_json::Value =
            serde_json::from_str(c.image_uris.as_deref().unwrap()).unwrap();
        assert_eq!(uris["thumb"], "t.webp");
        assert_eq!(uris["grid"], "g.webp");
        assert_eq!(uris["display"], "d.webp");
        assert_eq!(uris["art"], "a.webp");
        assert_eq!(uris.as_object().unwrap().len(), 4, "WEBP only: {uris}");
        assert_eq!(c.face_image_uris, None);
    }

    /// The #1 image gotcha: transform / modal_dfc / double_faced_token / art_series /
    /// reversible_card carry no top-level `image_uris` at all, and a naive read blanks
    /// every double-faced card in the database.
    #[test]
    fn a_transform_carries_its_images_per_face() {
        let c = parse(
            r#"{"object":"card","id":"bbb","name":"Delver of Secrets // Insectile Aberration","lang":"en","layout":"transform","set":"isd","collector_number":"51","games":["paper"],"finishes":["nonfoil"],"digital":false,"card_faces":[{"name":"Delver of Secrets","image_uris":{"thumb":"f0t.webp","grid":"f0g.webp","display":"f0d.webp","art":"f0a.webp"}},{"name":"Insectile Aberration","image_uris":{"thumb":"f1t.webp","grid":"f1g.webp","display":"f1d.webp","art":"f1a.webp"}}]}"#,
        );
        assert_eq!(c.image_uris, None);
        let faces: serde_json::Value =
            serde_json::from_str(c.face_image_uris.as_deref().unwrap()).unwrap();
        assert_eq!(faces[0]["grid"], "f0g.webp");
        assert_eq!(faces[1]["grid"], "f1g.webp");
    }

    /// `split`, `adventure`, `flip` and `prepare` have two faces but one physical side:
    /// images live at the top level and the faces carry none. The face column must stay
    /// NULL rather than becoming `[null, null]`, because "no face images" and "faces with
    /// no images" are the same thing and only one of them is worth a row of storage.
    #[test]
    fn a_split_card_keeps_its_images_at_the_top_level() {
        let c = parse(
            r#"{"object":"card","id":"ccc","name":"Fire // Ice","lang":"en","layout":"split","set":"apc","collector_number":"128","games":["paper"],"finishes":["nonfoil"],"digital":false,"image_uris":{"thumb":"t.webp","grid":"g.webp","display":"d.webp","art":"a.webp"},"card_faces":[{"name":"Fire"},{"name":"Ice"}]}"#,
        );
        assert!(c.image_uris.is_some());
        assert_eq!(c.face_image_uris, None);
    }

    /// 6 of 105 art_series printings in the sample had images on neither the card nor its
    /// faces, and 162 printings have none anywhere in the live data. Both columns NULL is
    /// what the placeholder path keys on, so it has to be reachable.
    #[test]
    fn a_printing_with_no_images_anywhere_leaves_both_columns_null() {
        let c = parse(
            r#"{"object":"card","id":"ddd","name":"Nameless Art","lang":"en","layout":"art_series","set":"sld","collector_number":"1","games":["paper"],"finishes":["nonfoil"],"digital":false,"card_faces":[{"name":"Nameless Art"},{"name":"Nameless Art"}]}"#,
        );
        assert_eq!(c.image_uris, None);
        assert_eq!(c.face_image_uris, None);
    }

    /// One face imaged, one not — art_series again. The gap has to be a JSON `null` at
    /// the right index, not a shorter array, or face 1 would resolve to face 0's art.
    #[test]
    fn a_face_without_images_is_a_null_at_its_own_index() {
        let c = parse(
            r#"{"object":"card","id":"eee","name":"Half Art","lang":"en","layout":"art_series","set":"sld","collector_number":"2","games":["paper"],"finishes":["nonfoil"],"digital":false,"card_faces":[{"name":"Half Art"},{"name":"Half Art","image_uris":{"thumb":"t.webp","grid":"g.webp","display":"d.webp","art":"a.webp"}}]}"#,
        );
        let faces: serde_json::Value =
            serde_json::from_str(c.face_image_uris.as_deref().unwrap()).unwrap();
        assert!(faces[0].is_null(), "{faces}");
        assert_eq!(faces[1]["grid"], "g.webp");
    }

    /// Face order is positional, not emergent: `card_faces[0]` is the front, `[1]` the
    /// back, and the URL path segment (`/front/`, `/back/`) says so. Iterating the array
    /// in order is what makes that structural — a face read out of order would point the
    /// front of a transform at the back's art.
    #[test]
    fn face_order_follows_card_faces_order() {
        let c = parse(
            r#"{"object":"card","id":"fff","name":"Front // Back","lang":"en","layout":"transform","set":"isd","collector_number":"1","games":["paper"],"finishes":["nonfoil"],"digital":false,"card_faces":[{"name":"Front","image_uris":{"grid":"https://cards.scryfall.io/grid/front/f/f/fff.webp?1"}},{"name":"Back","image_uris":{"grid":"https://cards.scryfall.io/grid/back/f/f/fff.webp?1"}}]}"#,
        );
        let faces: serde_json::Value =
            serde_json::from_str(c.face_image_uris.as_deref().unwrap()).unwrap();
        assert!(
            faces[0]["grid"].as_str().unwrap().contains("/front/"),
            "{faces}"
        );
        assert!(
            faces[1]["grid"].as_str().unwrap().contains("/back/"),
            "{faces}"
        );
    }

    /// Parity with the v2 backfill, which builds the same object with
    /// `json_object('thumb', json_extract(…), …)` and so always writes four keys, a
    /// missing variant among them as JSON `null`. Dropping absent keys here instead would
    /// make a backfilled row and an ingested row two different objects for one input —
    /// see `schema::tests::the_backfill_and_the_ingest_agree_on_every_image_shape`.
    #[test]
    fn a_variant_missing_from_the_source_is_an_explicit_null_key() {
        let c = parse(
            r#"{"object":"card","id":"ggg","name":"Partial","lang":"en","layout":"normal","set":"x","collector_number":"1","games":["paper"],"finishes":["nonfoil"],"digital":false,"image_uris":{"grid":"g.webp","normal":"n.jpg"}}"#,
        );
        let uris: serde_json::Value =
            serde_json::from_str(c.image_uris.as_deref().unwrap()).unwrap();
        assert_eq!(uris["grid"], "g.webp");
        assert_eq!(uris.as_object().unwrap().len(), 4, "{uris}");
        for k in ["thumb", "display", "art"] {
            assert!(uris[k].is_null(), "{k} must be an explicit null: {uris}");
        }
    }

    /// The fixture shared with the ingest test. Its lines are full-shape Scryfall
    /// objects, so parsing them here is what proves the fallbacks work on real data
    /// rather than on the trimmed literals above.
    fn fixture_rows() -> Vec<CardRow> {
        let sample = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/cards_sample.jsonl"
        ))
        .unwrap();
        sample
            .lines()
            .enumerate()
            .map(|(i, line)| {
                let v: Value = serde_json::from_str(line)
                    .unwrap_or_else(|e| panic!("fixture line {} is not valid JSON: {e}", i + 1));
                CardRow::from_json(&v)
                    .unwrap_or_else(|| panic!("fixture line {} did not parse as a card", i + 1))
            })
            .collect()
    }

    fn row<'a>(rows: &'a [CardRow], name: &str) -> &'a CardRow {
        rows.iter()
            .find(|r| r.name.starts_with(name))
            .unwrap_or_else(|| panic!("no fixture row named {name}"))
    }

    /// Task 6 ingests this file and asserts `inserted == lines.len()`, so a line that
    /// silently returns `None` must fail here — in the parser's own tests — not there.
    #[test]
    fn every_fixture_line_parses_and_covers_the_layout_zoo() {
        let rows = fixture_rows();
        assert_eq!(rows.len(), 11, "fixture must stay at 11 lines");

        // The eleventh line is Rhystic Study (cm1 15), and it is there for one field: it is
        // the only printing in the fixture that publishes `"game_changer": true`. The
        // Commander bracket estimate reads nothing else, and the flag can only ever come
        // from a sync — the Commander Format Panel maintains the list — so the parser
        // answering `true` here is where that claim starts.
        assert!(row(&rows, "Rhystic Study").game_changer);
        assert!(
            !row(&rows, "Lightning Bolt").game_changer,
            "absent key is false"
        );
        assert!(
            !row(&rows, "Ragnarok").game_changer,
            "printed false stays false"
        );

        let layouts: Vec<&str> = rows.iter().map(|r| r.layout.as_str()).collect();
        for want in [
            "normal",
            "transform",
            "reversible_card",
            "meld",
            "split",
            "art_series",
        ] {
            assert!(layouts.contains(&want), "fixture must cover layout {want}");
        }
        for r in &rows {
            assert!(!r.id.is_empty() && !r.name.is_empty() && !r.set_code.is_empty());
        }
    }

    #[test]
    fn fixture_layout_gotchas_map_as_expected() {
        let rows = fixture_rows();

        // transform: no top-level colors, oracle_text or mana_cost — all on the faces.
        let delver = row(&rows, "Delver of Secrets");
        assert_eq!(delver.colors.as_deref(), Some("U"), "colors from face 0");
        assert_eq!(delver.mana_cost.as_deref(), Some("{U}"), "cost from face 0");
        assert!(delver.oracle_text.is_none());
        assert!(
            delver.search_text.contains("Insectile Aberration"),
            "the back face must be searchable"
        );

        // reversible_card: no top-level oracle_id/cmc/type_line at all.
        let jinnie = row(&rows, "Jinnie Fay");
        assert!(jinnie.oracle_id.is_some() && jinnie.cmc == Some(3.0));
        assert!(jinnie.type_line.is_some());

        // meld: top-level everything, and no `card_faces` to fall back to.
        let ragnarok = row(&rows, "Ragnarok");
        assert!(ragnarok.faces.is_none(), "meld carries no card_faces");
        assert_eq!(
            ragnarok.type_line.as_deref(),
            Some("Legendary Creature — Eidolon")
        );

        // split: one physical card, two faces, no top-level oracle_text.
        let fire = row(&rows, "Fire // Ice");
        assert!(fire.oracle_text.is_none());
        assert!(fire.search_text.contains("Tap target permanent."));

        // etched-only: `usd` is null, so the price must fall through to `usd_etched`,
        // and `eur_etched` does not exist in real data at all.
        let miara = row(&rows, "Miara");
        assert_eq!(miara.price_usd, Some(0.71));
        assert_eq!(miara.price_eur, None);
        assert_eq!(miara.finishes.as_deref(), Some(r#"["etched"]"#));

        // P/T, the pair CR 903.3 turns on: printed at the top level on a normal creature,
        // only on `card_faces[0]` for a transform (a naive top-level read blanks every
        // double-faced creature in the database), and absent on anything with no P/T box —
        // which is the *answer*, not a gap, so it may never become a zero.
        assert_eq!(
            (miara.power.as_deref(), miara.toughness.as_deref()),
            (Some("2"), Some("1"))
        );
        assert_eq!(
            (delver.power.as_deref(), delver.toughness.as_deref()),
            (Some("1"), Some("1")),
            "a transform's P/T are on its front face"
        );

        // Un-card: half a mana symbol, so `cmc` cannot be an integer.
        assert_eq!(row(&rows, "Little Girl").cmc, Some(0.5));

        // ★ collector number, and a basic land's empty `colors` array.
        let forest = row(&rows, "Forest");
        assert_eq!(forest.collector_number, "1★");
        assert!(forest.promo);
        assert_eq!(forest.colors.as_deref(), Some(""), "[] stays colorless");
        assert_eq!(
            (&forest.power, &forest.toughness),
            (&None, &None),
            "a land has no P/T box, which is an answer and not a gap"
        );

        // Alchemy rebalance: digital-only, so not ownable on paper, and unpriced.
        let alchemy = row(&rows, "A-Alrund's Epiphany");
        assert!(alchemy.digital && !alchemy.is_paper);
        assert_eq!(alchemy.price_usd, None);

        // art_series: images on neither face, `type_line` missing from one of them.
        let art = row(&rows, "Sheoldred");
        assert_eq!(art.image_status.as_deref(), Some("missing"));
        assert!(art.full_art);
        assert_eq!(art.type_line.as_deref(), Some("Card"));
    }

    /// The fixture is the only place the three image populations meet real Scryfall
    /// objects — eleven-key `image_uris` at the top level, per-face objects on the
    /// double-faced lines, and nothing at all on the art series. If a line ever loses its
    /// image keys, every ingest test that reads them still passes while covering nothing.
    #[test]
    fn the_fixture_covers_all_three_image_populations() {
        let rows = fixture_rows();
        let json =
            |s: &Option<String>| -> Value { serde_json::from_str(s.as_ref().unwrap()).unwrap() };

        // Top level only: `normal`, `meld`, and `split` (two faces, one physical side).
        for name in ["Lightning Bolt", "Ragnarok", "Fire // Ice"] {
            let r = row(&rows, name);
            let uris = json(&r.image_uris);
            assert_eq!(uris.as_object().unwrap().len(), 4, "{name}: {uris}");
            for k in crate::schema::IMAGE_VARIANTS {
                let u = uris[k]
                    .as_str()
                    .unwrap_or_else(|| panic!("{name} has no {k}: {uris}"));
                assert!(u.contains(&format!("/{k}/")) && u.contains(".webp"), "{u}");
            }
            assert!(r.face_image_uris.is_none(), "{name} has no face images");
        }

        // Per face only: `transform` and `reversible_card`, front then back.
        for name in ["Delver of Secrets", "Jinnie Fay"] {
            let r = row(&rows, name);
            assert!(r.image_uris.is_none(), "{name} has no top-level images");
            let faces = json(&r.face_image_uris);
            assert_eq!(faces.as_array().unwrap().len(), 2, "{name}: {faces}");
            assert!(faces[0]["grid"].as_str().unwrap().contains("/front/"));
            assert!(faces[1]["grid"].as_str().unwrap().contains("/back/"));
        }

        // Neither: the art series printing, which is what the placeholder path keys on.
        let art = row(&rows, "Sheoldred");
        assert_eq!((&art.image_uris, &art.face_image_uris), (&None, &None));
    }

    /// The column is declared `TEXT NOT NULL` by a frozen v1 constant and now holds gzip.
    /// SQLite's TEXT affinity converts *numbers* to text and leaves a BLOB alone, so the
    /// storage class stays honest — and this is the test that says so, because the failure
    /// mode of the alternative (silent UTF-8 mangling of a compressed stream) is a `raw`
    /// column that no longer decompresses.
    #[test]
    fn raw_is_stored_as_a_blob_and_reads_back_byte_for_byte() {
        let conn = crate::schema::memory_pair();
        let line = r#"{"object":"card","id":"x","name":"Lightning Bolt","lang":"en","layout":"normal","set":"lea","collector_number":"161","artist":"Christopher Rush"}"#;
        let row = CardRow::from_json_line(&serde_json::from_str(line).unwrap(), line).unwrap();
        conn.execute(
            "INSERT INTO cards (id,name,set_code,collector_number,lang,layout,artist,raw)
             VALUES (?1,?2,'lea','161','en','normal',?3,?4)",
            rusqlite::params![row.id, row.name, row.artist, row.raw],
        )
        .unwrap();

        let (kind, stored): (String, Vec<u8>) = conn
            .query_row(
                "SELECT typeof(raw), CAST(raw AS BLOB) FROM cards WHERE id='x'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(kind, "blob", "a gzip member must not be stored as text");
        assert_eq!(raw_json(&stored).as_deref(), Some(line), "verbatim, still");
        assert_eq!(row.artist.as_deref(), Some("Christopher Rush"));
        // The weak form of the claim: this sample line is far too short to reach the
        // 2.64:1 measured across 5 828 real bulk lines (gzip's header alone is 18 bytes),
        // so all that is checked here is that compression happened at all.
        assert!(row.raw.len() < line.len(), "compressed, not merely wrapped");
    }

    /// Issue #580: a printing is findable by every name printed on it. The three shapes are
    /// Scryfall's own, verified 2026-09-27 — a top-level `flavor_name` (TLE 44), an English
    /// `printed_name` (OM1 1), and a double-faced Secret Lair whose `flavor_name`s are on the
    /// faces only and repeat one another.
    #[test]
    fn every_printed_name_is_searchable_and_the_oracle_name_is_not_repeated() {
        let tle = parse(
            r#"{"object":"card","id":"tle44","name":"Return of the Wildspeaker","flavor_name":"Earth Rumble Triumph","lang":"en","layout":"normal","set":"tle","collector_number":"44","oracle_text":"Choose one"}"#,
        );
        assert_eq!(tle.search_text, "Choose one Earth Rumble Triumph");

        let om1 = parse(
            r#"{"object":"card","id":"om1-1","name":"Spectacular Spider-Man","printed_name":"Ademi of the Silkchutes","lang":"en","layout":"normal","set":"om1","collector_number":"1"}"#,
        );
        assert!(om1.search_text.contains("Ademi of the Silkchutes"));

        let sld = parse(
            r#"{"object":"card","id":"sld1079","name":"Blightsteel Colossus // Blightsteel Colossus","lang":"en","layout":"reversible_card","set":"sld","collector_number":"1079","card_faces":[{"name":"Blightsteel Colossus","flavor_name":"Megatron"},{"name":"Blightsteel Colossus","flavor_name":"Megatron"}]}"#,
        );
        assert_eq!(
            sld.search_text.matches("Megatron").count(),
            1,
            "two faces printing one name add it once: {}",
            sld.search_text
        );

        let plain = parse(
            r#"{"object":"card","id":"bolt","name":"Lightning Bolt","printed_name":"lightning bolt","lang":"en","layout":"normal","set":"lea","collector_number":"161","oracle_text":"Deal 3 damage."}"#,
        );
        assert_eq!(
            plain.search_text, "Deal 3 damage.",
            "a printed name that is the Oracle name adds nothing"
        );
    }

    /// Corpus schema 5's storage form, stated as the exact string because two other files
    /// depend on it byte for byte: `filters.rs` binds `|flying|` and `schema.rs`'s
    /// `the_keyword_predicate_reads_both_arms_against_real_rows` runs the pair against rows.
    ///
    /// Serra Angel's array is `["Flying","Vigilance"]` — verified live against
    /// `api.scryfall.com` on 2026-09-22 — so the capitalisation being folded here is
    /// Scryfall's own and not a hypothetical.
    #[test]
    fn keywords_are_lowercased_delimited_and_wrapped() {
        let two = parse(
            r#"{"object":"card","id":"serra","name":"Serra Angel","lang":"en","layout":"normal","set":"lea","collector_number":"1","keywords":["Flying","Vigilance"]}"#,
        );
        assert_eq!(two.keywords.as_deref(), Some("|flying|vigilance|"));

        let one = parse(
            r#"{"object":"card","id":"shivan","name":"Shivan Dragon","lang":"en","layout":"normal","set":"lea","collector_number":"2","keywords":["Flying"]}"#,
        );
        assert_eq!(
            one.keywords.as_deref(),
            Some("|flying|"),
            "a single keyword is wrapped on both sides too — the fence is not about the join"
        );

        // A keyword with a space in it is why the delimiter is a pipe rather than nothing.
        let spaced = parse(
            r#"{"object":"card","id":"white","name":"White Knight","lang":"en","layout":"normal","set":"lea","collector_number":"3","keywords":["First strike","Protection from"]}"#,
        );
        assert_eq!(
            spaced.keywords.as_deref(),
            Some("|first strike|protection from|")
        );
    }

    /// ⚠️ **The one that matters: no keywords is `Some("")`, never `None`.**
    ///
    /// [`CardRow::produced_mana`]'s fence one field up, for its reason: NULL in this column
    /// must mean "this row predates corpus schema 5" and nothing else, because the `kw:`
    /// predicate bridges that window by falling back to the card's rules text. Let NULL also
    /// mean "ingested, has no keywords" and the bridge fires on every vanilla card forever.
    ///
    /// **That is not hypothetical — it is what the live pass found on 2026-09-22.** With
    /// `None` here, a fully ingested corpus held **68,808 NULLs out of 118,609 printings**,
    /// and `kw:flying` matched 2,435 printings whose rules text merely mentions flying:
    /// *Mystic Skyfish*, *Workshop Elders*, *Destructive Tampering*. The suite was green
    /// throughout, because no test had ever asked what a keywordless card does *after* an
    /// ingest.
    ///
    /// Three inputs, because Scryfall really does send all three: the key absent (older
    /// bulk rows), an empty array (the common modern case for a vanilla card), and an array
    /// whose entries are not strings, which nothing has sent but which `filter_map` would
    /// otherwise reduce to the same empty list.
    #[test]
    fn a_card_with_no_keywords_is_an_empty_string_rather_than_null() {
        for (label, json) in [
            (
                "no key at all",
                r#"{"object":"card","id":"bolt","name":"Lightning Bolt","lang":"en","layout":"normal","set":"lea","collector_number":"161"}"#,
            ),
            (
                "an empty array",
                r#"{"object":"card","id":"bear","name":"Grizzly Bears","lang":"en","layout":"normal","set":"lea","collector_number":"162","keywords":[]}"#,
            ),
            (
                "nothing storable",
                r#"{"object":"card","id":"junk","name":"Nothing","lang":"en","layout":"normal","set":"lea","collector_number":"163","keywords":[null,7]}"#,
            ),
        ] {
            assert_eq!(
                parse(json).keywords.as_deref(),
                Some(""),
                "{label}: NULL here would put this card back on the rules-text bridge"
            );
        }
    }

    /// A database that has migrated to v3 but has not synced yet holds plain-text `raw` in
    /// every row, and the same reader has to serve both.
    #[test]
    fn raw_json_reads_a_row_written_before_the_gzip_switch() {
        let line = r#"{"object":"card","name":"Lightning Bolt"}"#;
        assert_eq!(raw_json(line.as_bytes()).as_deref(), Some(line));
        assert_eq!(raw_json(&gzip_raw(line)).as_deref(), Some(line));
        assert_eq!(raw_json(&[0x1f, 0x8b, 0x00, 0x01]), None, "truncated gzip");
    }

    /// The `print_facts` object of a line, parsed back, so a test compares values rather than
    /// a spelling.
    fn facts(line: &str) -> serde_json::Value {
        serde_json::from_str(parse(line).print_facts.as_deref().expect("always Some")).unwrap()
    }

    /// Corpus schema 8: every top-level key lands under its own name with its own type —
    /// strings as strings, the colour indicator as concatenated letters, and the seven booleans
    /// copied as sent, `false` included, because Scryfall sending `false` is a fact too.
    #[test]
    fn print_facts_carries_every_top_level_value_under_its_own_name() {
        let got = facts(
            r#"{"object":"card","id":"liliana","name":"Liliana","lang":"en","layout":"normal","set":"x","collector_number":"1","loyalty":"3","flavor_text":"FLAVOUR","watermark":"phyrexian","frame":"2015","security_stamp":"oval","color_indicator":["B","G"],"reserved":true,"reprint":false,"textless":true,"oversized":false,"story_spotlight":true,"booster":true,"variation":false}"#,
        );
        assert_eq!(
            got,
            serde_json::json!({
                "loyalty": "3",
                "flavor_text": "FLAVOUR",
                "watermark": "phyrexian",
                "frame": "2015",
                "security_stamp": "oval",
                "color_indicator": "BG",
                "reserved": true,
                "reprint": false,
                "textless": true,
                "oversized": false,
                "story_spotlight": true,
                "booster": true,
                "variation": false,
            })
        );
    }

    /// The stored text is compact and its keys alphabetical, whichever `serde_json` map is
    /// compiled in — the builder inserts in that order, so sorted and insertion order agree.
    #[test]
    fn print_facts_is_compact_with_its_keys_in_alphabetical_order() {
        let c = parse(
            r#"{"object":"card","id":"x","name":"X","lang":"en","layout":"normal","set":"x","collector_number":"1","watermark":"set","booster":true,"frame":"1997","loyalty":"X"}"#,
        );
        assert_eq!(
            c.print_facts.as_deref(),
            Some(r#"{"booster":true,"frame":"1997","loyalty":"X","watermark":"set"}"#)
        );
    }

    /// A multi-faced printing keeps loyalty, watermark and colour indicator on its faces, and
    /// the read falls back to **the first face that carries one** — the back face, for a
    /// transform's indicator (Insectile Aberration's `U`) and for a flip-walker's loyalty, which
    /// a front-face-only read would miss. The top level still wins when it has the key.
    #[test]
    fn print_facts_falls_back_to_the_first_face_that_carries_a_value() {
        let got = facts(
            r#"{"object":"card","id":"delver","name":"Jace, Vryn's Prodigy // Jace, Telepath Unbound","lang":"en","layout":"transform","set":"ori","collector_number":"60","card_faces":[{"name":"Jace, Vryn's Prodigy","watermark":"FRONTMARK"},{"name":"Jace, Telepath Unbound","loyalty":"5","color_indicator":["U"],"watermark":"BACKMARK"}]}"#,
        );
        assert_eq!(got["loyalty"], "5", "{got}");
        assert_eq!(got["color_indicator"], "U", "{got}");
        assert_eq!(
            got["watermark"], "FRONTMARK",
            "the first face that has one, in face order"
        );

        let top_wins = facts(
            r#"{"object":"card","id":"t","name":"T","lang":"en","layout":"transform","set":"x","collector_number":"1","watermark":"TOP","loyalty":"4","card_faces":[{"name":"A","watermark":"FACE","loyalty":"9"},{"name":"B"}]}"#,
        );
        assert_eq!(top_wins["watermark"], "TOP");
        assert_eq!(top_wins["loyalty"], "4");
    }

    /// Flavour text with none at the top level is **every** face's, joined by a newline, so an
    /// `ft:` term finds a word on either half of a split card; a face with none adds nothing.
    #[test]
    fn print_facts_joins_flavour_text_across_the_faces() {
        let got = facts(
            r#"{"object":"card","id":"s","name":"Fire // Ice","lang":"en","layout":"split","set":"apc","collector_number":"128","card_faces":[{"name":"Fire","flavor_text":"HOT"},{"name":"Middle"},{"name":"Ice","flavor_text":"COLD"}]}"#,
        );
        assert_eq!(got["flavor_text"], "HOT\nCOLD");

        let top = facts(
            r#"{"object":"card","id":"t","name":"T","lang":"en","layout":"adventure","set":"x","collector_number":"1","flavor_text":"TOP","card_faces":[{"name":"A","flavor_text":"FACE"}]}"#,
        );
        assert_eq!(
            top["flavor_text"], "TOP",
            "the top level answers alone when it has one"
        );
    }

    /// ⚠️ **A bare card is `Some("{}")`, never `None`** — [`CardRow::keywords`]' fence, so a NULL
    /// in the column means only *this row predates corpus schema 8*. Values of the wrong type and
    /// empty strings are facts nobody printed and are left out rather than stored.
    #[test]
    fn a_card_with_no_print_facts_is_an_empty_object_rather_than_null() {
        for (label, json) in [
            (
                "no key at all",
                r#"{"object":"card","id":"bear","name":"Grizzly Bears","lang":"en","layout":"normal","set":"lea","collector_number":"162"}"#,
            ),
            (
                "wrong types and empty values",
                r#"{"object":"card","id":"junk","name":"Nothing","lang":"en","layout":"normal","set":"lea","collector_number":"163","loyalty":3,"flavor_text":"","reserved":"yes","color_indicator":[],"frame":null}"#,
            ),
        ] {
            assert_eq!(
                parse(json).print_facts.as_deref(),
                Some("{}"),
                "{label}: NULL is reserved for a row that predates the column"
            );
        }
    }
}
