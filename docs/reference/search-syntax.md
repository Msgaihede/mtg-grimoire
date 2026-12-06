# Scryfall query syntax in the card search boxes

`t:goblin`, `o:"draw a card"`, `c>=rg`, `cmc>=3`, `-kw:flying`, `otag:"spot removal"`,
`(t:goblin or t:elf) is:commander`, `!"lightning bolt"` — typed into any box in this app that
searches cards, and meaning what they mean on Scryfall.

**Since 2026-10-11 (issue [#909](https://github.com/Msgaihede/mtg-grimoire/issues/909)) that is
Scryfall's whole language** — `or`, parentheses, `is:`/`not:`/`has:`, exact names and some forty
more keywords — and the fourteen-keyword table below is the first half of it. The second half,
and the handful of Scryfall features that are still refused, are in
[The whole language](#the-whole-language-issue-909) at the foot of this file; read that section
before you trust any sentence above it that says "no `or`".

Two measurement dates run through this document and neither is a guess.

- Every **Scryfall** behaviour quoted was taken live against `api.scryfall.com/cards/search` —
  the tag figures on **2026-08-20**, recorded in full in
  [the art-tags research](../superpowers/research/2026-08-20-scryfall-art-tags.md), and
  everything else on **2026-09-22** for
  [the query-syntax design](../superpowers/specs/2026-09-22-scryfall-query-syntax-design.md)
  (issue [#485](https://github.com/Msgaihede/mtg-grimoire/issues/485)).
- Every **corpus** figure was taken on 2026-09-22 against the real **117,738-card** `corpus.db`
  through **`node:sqlite`** — SQLite's own C, not a cargo profile, so a debug/release split does
  not apply to it. The one live-window pass at the bottom names its own build.

## The keywords

Fourteen of them. `:` is each keyword's **default operator**, and the defaults are not the same
— that is the trap worth stating before the table rather than after it.

| keywords | field | default op | ops | how it is matched |
| --- | --- | --- | --- | --- |
| `t` `type` | type line | `:` | `: =` | FTS prefix, `type_line` column |
| `o` `oracle` | oracle text | `:` | `: =` | FTS prefix, `search_text` column |
| `kw` `keyword` | keyword ability | `:` | `: =` | exact, delimited — corpus schema 5 |
| `a` `artist` | artist | `:` | `: =` | `instr` on an unindexed column |
| `c` `color` `colour` | card colours | `>=` | `: = != > >= < <=` | letter set |
| `id` `identity` `ci` | colour identity | `<=` | `: = != > >= < <=` | letter set |
| `cmc` `mv` `manavalue` | mana value | `=` | `: = != > >= < <=` | numeric |
| `pow` `power` | power | `=` | `: = != > >= < <=` | numeric, cast |
| `tou` `tough` `toughness` | toughness | `=` | `: = != > >= < <=` | numeric, cast |
| `r` `rarity` | rarity | `=` | `: = != > >= < <=` | ordered enum |
| `s` `set` `e` `edition` | set code | `=` | `: =` | exact |
| `f` `format` `legal` | format legality | `=` | `: =` | legality mask |
| `otag` `oracletag` `function` | oracle **tag** | `:` | `:` | `tag_resolve`, unchanged |
| `atag` `arttag` `art` | art **tag** | `:` | `:` | `tag_resolve`, unchanged |

A leading `-` negates any term, and terms **AND** together — this app's rule and Scryfall's
alike (`t:goblin t:creature` = **557** there, measured). On a bare word or a quoted phrase the
same `-` excludes a card **by name** — `-bolt`, `-"lightning bolt"` — which has its own
section below, because no keyword in the table produces it. **`or` and parentheses exist since
2026-10-11** and ride beside this table rather than through it — see
[The whole language](#the-whole-language-issue-909).

The keyword is matched with separators dropped and case folded (`queryLanguage.ts`'s
`keywordKey`), which is why each tag row lists three keys where five spellings work:
`art_tag:` and `art-tag:` both fold onto `arttag:`, `oracle_tag:` and `oracle-tag:` onto
`oracletag:`, and `MANAVALUE:`, `mana_value:` and `mana-value:` are one keyword with `manavalue:`
for free.

**Twelve of the fourteen are predicates and two are tags**, and the split is not cosmetic: a
predicate is a claim about a column, a tag is a name that has to be resolved against a taxonomy
first, and only the second kind can be *unknown*. Everything below about failure turns on that.

### The default operator is not one rule

Measured on Scryfall, 2026-09-22: `c:rg` = `c>=rg` = **676** cards, while `id:rg` = `id<=rg` =
**13,399**. Scryfall's `c:` asks *has at least these colours* and its `id:` asks *fits inside
this identity*. One rule for `:` would get one of the two wrong by a factor of twenty.

The same split is why `cmc:3` is equality and `t:goblin` is not: the parser resolves `:` to the
keyword's own default from the table above, and only `t`, `o`, `kw`, `a` and the two tag
keywords keep `:` meaning "contains".

### Rarity is ordered

`r>=rare` answers **13,951** and `r:rare` answers **11,856** — so rarity is an enum with an
order, `common < uncommon < rare < mythic`, and `:` on it is equality rather than "at least".
The app's own `rarities` filter is a set of chips ORed together; `r:rare` maps onto it directly,
and `r>=rare` expands to the set of rarities at or above the named one before it does.

## `a:` and `o:` changed meaning on 2026-09-22

They were the two taxonomies until then. **They are Scryfall's now** — `a:` is the artist and
`o:` is the card's rules text.

| spelling | meant, 2026-08-22 → 2026-09-22 | means now |
| --- | --- | --- |
| `o:` | oracle **tag** | oracle **text** |
| `a:` | art **tag** | **artist** |

This reverses [`81251d3b`](https://github.com/Msgaihede/mtg-grimoire/commit/81251d3b)
(2026-08-22), which took the two single letters deliberately and wrote the consequence down:
*"they are `artist:` and `oracle:` on Scryfall, so those two spellings are now spent here."* The
grounds then were that `atag:`/`otag:` are the spellings nobody mistypes and also the ones nobody
reaches for twice a minute. The grounds for spending them back are that the box now speaks
Scryfall's whole language, and a reader carrying Scryfall muscle memory is no longer an edge
case in it. The standing warning at the grammar module's head is deleted rather than reworded,
because it has been discharged.

Both taxonomies keep every unambiguous spelling they had — `otag:`, `oracletag:`, `oracle_tag:`,
`oracle-tag:`, `function:`, `atag:`, `arttag:`, `art_tag:`, `art-tag:` and `art:`. **`art:`
stays a tag keyword because it is one on Scryfall**: measured 2026-08-20, `art:` `atag:`
`arttag:` `art_tag:` all answer **1,145** for `dragon`, and the oracle spellings all answer
**6,428** for `removal`. Only the two single letters moved.

**There is no migration, and the break is silent.** Nothing in this app persists a query string
— not the deck view state, not the store — so no stored data needed converting. What a reader
loses is `o:ramp` meaning the tag: it now returns cards whose rules text contains "ramp". It
fails by answering the wrong thing rather than by erroring, which is the same cost the original
departure accepted, now paid in the other direction.

## The grammar, and what is deliberately not in it

- `keyword<op>value`, where `<op>` is one of `:` `=` `!=` `>=` `<=` `>` `<`, **longest match
  first** so `>=` is never read as `>` followed by a value beginning `=`.
- `"…"` or `'…'` around a value with a space in it. An unterminated quote runs to the end.
  **A quote opens only where a value can begin** — at the start of a chunk, after a lone `-`,
  or straight after `keyword<op>` — and a `'` closes only at the end of a word (issue #552).
  Until 2026-09-27 any `'` opened one, so the apostrophe in `sensei's -t:artifact` swallowed the
  type exclusion into free text and `o:can't t:creature` swallowed the type filter into the
  rules-text value. `Urza's`, `can't` and `o:'can't block'` are now what they look like.
- A leading `-` excludes: `-t:goblin`, `-atag:dragon`.
- Everything unrecognised is free text for FTS. `bolt t:creature` searches the index for `bolt`
  alone and filters by the type line beside it.
- **Unless it starts with `-`**, in which case it is a name to exclude rather than free text:
  `-bolt`, `-"lightning bolt"`. See [A `-` on plain words excludes a name](#a---on-plain-words-excludes-a-name).

**`or` and parentheses were refused here until 2026-10-11**, on the ground that predicates are
composed by conjunction and grouping would need new SQL in `filters.rs` *and* in
`index/facets.rs`. Issue #909 paid the first half and declined the second: a group is one
self-contained SQL clause, and the facet index leaves it out and counts wide, which is the
direction this file already accepts for every predicate but `t:` and `o:`. See
[Groups](#groups-or-and-parentheses).

**A keyword with nothing after it is neither a term nor free text.** Every keystroke on the way
to `cmc>=3` passes through `cmc`, `cmc>` and `cmc>=`, and none of those three should narrow
anything: as a term the first would sit there reporting an empty value through the whole of the
next word, as free text it would search the corpus for `cmc`. The scanner answers `"partial"`
and the query is whatever the rest of the box says. A term whose operator is present but whose
value is empty is `"partial"` too.

**An unparseable value is free text, not an error.** `cmc>=banana` is not a number, so the term
goes to FTS as the words the reader typed — the same rule that has always made `itag:dragon`
free text. This keeps the box's one failure mode about tags, where it already was.

So the scanner's per-chunk answer went from three to **four** — `"text"`, `"partial"`, a tag
token or a predicate token — and the token kinds that reach the backend from two to **three**.

## Where each term is answered

### One function, four searches

All three card searches already called one function, with the same alias, before any of this —
and the deck editor's filter box became the fourth caller on 2026-09-28 (issue #621):

| caller | call |
| --- | --- |
| `search_cards` | `push_card_filters(&mut p, …, "c", None)` |
| `collection_list` | `… , "c", Some("e")` |
| `wishlist_list` | `… , "c", Some("w")` |
| `deck_query_cards` | `… , "c", Some("dc")` — see *Where it is typed* |

**The wishlist joins `cards` too**; only its *free text* is the outlier — a `LIKE` over the
denormalised `wishlist_entries.name`, deliberately, so a wish whose printing has left the corpus
still answers a name search. Every structured filter there already reads `c.…`. So a predicate
emitted inside `push_card_filters` reaches all three searches in one edit, and two of them need
no new plumbing at all. That is the whole of "across every card search", and it is the design's
central bet — which is why one test sends the same payload at all three.

**An orphan row fails a predicate, and that is the existing documented rule** rather than a new
one: `push_card_filters`' own doc already said format, colours, rarity and mana value "are
claims only a card row can answer… an orphan simply fails them." `t:`, `o:`, `kw:`, `pow:` and
the rest are card-row claims of exactly that kind, so they inherit the rule instead of arguing
with it.

### `t:` and `o:` ride FTS, and the reason is measured

`type_line` is **already an FTS column** — `cards_fts(name, type_line, search_text)` — so `t:` is
a column-filtered MATCH with no schema change at all, and oracle text is reachable through
`search_text`. The alternative was `LIKE`. Measured through `node:sqlite` against the
117,738-card corpus, 2026-09-22:

| query | rows | time |
| --- | --- | --- |
| `cards_fts MATCH 'type_line : goblin*'` | 1,825 | **8.0 ms** |
| `cards.type_line LIKE '%goblin%'` | 1,825 | **16,656 ms** (cold) |
| `cards.type_line LIKE '%reature%'` | 56,007 | **653 ms** (warm) |
| `cards_fts MATCH 'search_text : draw*'` | 15,359 | **6.7 ms** |
| `cards.oracle_text LIKE '%draw%'` | 14,753 | **1,858 ms** (warm) |

Dividing the rows of that table: **82×** on the warm type-line probe (653 / 8.0), **277×** on
the warm oracle-text one (1,858 / 6.7), and **2,082×** against the cold scan. LIKE is not an
option for a box that fires on a debounce, so `t:` and `o:` are folded into the FTS MATCH string
`filters::fts_query` already built, as FTS5 column filters — and `search_cards` and
`collection_list` share them for free because both already call it.

**What this costs is mid-word fragments.** Scryfall's `t:` and `o:` are true substring matches:
`o:raw` answers **3,802** there, matching "draw", and `t:reature` answers **18,909**. FTS prefix
reaches neither. **For type lines the gap is empty in practice** — type lines are built of whole
words, and the two engines agreed exactly on both probes above, 1,825 against 1,825 and 56,007
against 56,007. For oracle text a reader who types a mid-word fragment gets fewer cards than
Scryfall would give them. That is the accepted cost, written here rather than discovered later.

**`search_text` is wider than oracle text, by about 4%** — 15,359 against 14,753 on the `draw`
probe, which is 1.041. It holds top-level `oracle_text` plus every face's `name`, `type_line`
and `oracle_text`, so `o:goblin` also matches a card whose back face is *named* Goblin. Two
things make it the right column anyway: `cards.oracle_text` is **NULL for every double-faced
card**, so the narrower column is wrong in a worse direction, and the extra matches are face
text a reader searching rules text would mostly want. A clean `oracle_all` FTS column is a
possible later rung and is deliberately not this change.

**It also holds every name the printing was _printed_ under** since
[issue #580](https://github.com/Msgaihede/mtg-grimoire/issues/580): Scryfall's `flavor_name`
and `printed_name`, top level and per face (`card_row::print_names`). So *Earth Rumble Triumph*
finds *Return of the Wildspeaker* — and, because `search_text` is per printing, finds it **by
TLE 44 alone**, which is what makes a collapsed search (the wall, the deck editor's quick add)
offer that printing rather than the card's usual representative. Scryfall's own free-text search
answers the same query the same way (1 card, checked 2026-09-27). Two costs, both accepted: `o:`
now matches a word in a printed name, on that printing only; and a corpus ingested before the
change has no printed names in its index until the next daily bulk sync re-ingests it, because
the fields live in the gzip `raw` and no rung can read them back out.

**Negation needs care, because FTS5's `NOT` is binary.** A query that is *only* `-t:goblin` has
no left operand and is a syntax error as a MATCH string, so a purely negative text term compiles
to `c.rowid NOT IN (SELECT rowid FROM cards_fts WHERE cards_fts MATCH ?)` instead. Mixed queries
put the positive terms in the MATCH and every negative one in its own subquery — splitting
unconditionally is uniform and cheaper to reason about than deciding per query.

### `a:` is an `instr`, and that is defensible

There is no artist FTS column and `cards.artist` carries no b-tree index (`CARDS_INDEXES` covers
`oracle_id`, `(set_code, collector_number)`, `name`, the collapse covering index and
`illustration_id`), so `a:` emits `instr(lower(c.artist), lower(?)) > 0`.

This is the one predicate that scans, and it is acceptable where `t:`/`o:` were not, because **it
never runs alone against the whole corpus in the ordinary case**: it is ANDed into a statement
the FTS join, the format mask or the collapse index has usually already narrowed. A bare `a:` in
an otherwise empty box is the worst case.

**Measured, and it needed the index.** A bare `a:` against the real corpus, debug build,
2026-09-22, through `node:sqlite`: **466–510 ms** best-of-three — `a:rebecca` 486 ms for 170
collapsed rows, `a:seb mckinnon` 466 ms, and `a:zzzzzznobody`, which matches nothing, 477 ms. The
"never alone" argument held: ANDed with a text term it is **12 ms**. But the bare case was four
times over the threshold, and the cause was exactly the missing index — `instr(lower(c.artist),…)`
planned as a bare `SCAN c` at **417.7 ms**, while the identical expression on the indexed `name`
column was **15.7 ms** under `SCAN c USING COVERING INDEX idx_cards_name`.

So `idx_cards_artist` was added, and **built by the corpus schema 5 rung rather than left to
`CARDS_INDEXES`**. That list is replayed only by `swap_staging`, so a corpus already at head would
have kept the full scan until its next ingest; every corpus in the world is below schema 5 the day
the rung lands, so the rung reaches all of them. Confirmed on the real 936 MB file immediately
after migration: the plan is `SCAN c USING COVERING INDEX idx_cards_artist` and a bare
`a:rebecca` answers 408 rows in **17.8 ms**. A measured **26×**, with no sync in between.

### Everything else is a plain predicate

`c:`, `id:`, `cmc:`, `pow:`, `tou:`, `r:`, `s:` and `f:` become ordinary SQL in
`push_card_filters` over columns that already exist: `colors`, `color_identity`, `cmc`, `power`,
`toughness`, `rarity`, `set_code`, `legal_mask`. `negated` wraps the clause in `NOT (…)`.
`s:` reuses the `set_code` expression built at the top of that function so the collection's
coalesce rule is not bypassed, and `f:` reuses `crate::legalities::bit` exactly as the existing
format filter does.

**`c:` is new and `id:` is not, and getting that backwards is the expensive mistake.** The app's
existing `colors` filter is *colour identity with subset semantics* — precisely Scryfall's
`id:` — so `id:` maps onto machinery that is already there and already faceted. Card **colors**
(`cards.colors`) had never been filtered on and needed a new predicate. Confusing the two would
make `c:rg` answer 13,399 where Scryfall answers 676.

### `power` and `toughness` are TEXT

Both columns are `TEXT`, because a power can be `*`, `1+`, `X` or `∞`. Comparisons need a cast,
and a cast needs a rule for what a non-numeric value compares as. Scryfall's own answer is
measured: `pow>=0` answers **19,128** and `pow>=*` answers the same **19,128**, while `pow:*`
answers **1,059** — so `*` participates in comparisons rather than being excluded from them.

The implementation casts with `CAST(c.power AS REAL)`, which yields `0.0` for `*` and for every
other non-numeric, and so matches the `pow>=0` observation. `pow:*` — a literal star as the
value — is matched as **string equality** before any cast is attempted, which is the only way to
ask that question at all.

**Measured against this corpus, 2026-09-22**: `pow:*` answers **866** printings through the
string-equality arm, and `pow>=*` answers **51,740** — the same as `pow>=0`, because the cast
resolves `*` to `0.0`. Both arms of the split behave as Scryfall's do (`pow>=0` = `pow>=*` =
19,128 there, over its own deduplicated corpus).

## `kw:` and corpus schema 5

`kw:` was the one keyword in the table with no column behind it, and it cannot be faked from
oracle text. Measured on Scryfall, 2026-09-22: `kw:flying` = **3,318**, `o:flying` = **4,617**,
and **`kw:flying -o:flying` = 0**. So every keyword does appear in the card's rules text — but
the text over-matches by **39%** ((4,617 − 3,318) / 3,318), on reminder text and on phrases like
"can't be blocked by creatures with flying". `kw:` is genuinely narrower and is worth a column.

Scryfall ships it as an array of capitalised strings — verified live, Serra Angel is
`["Flying", "Vigilance"]` — and matching there is **exact against a known vocabulary**, not
substring: `kw:fly` answers *"All of your terms were ignored"*. So the column stores the
keywords lowercased, delimited and wrapped — `|flying|vigilance|` — and the predicate is a
boundary-anchored `instr` on `|flying|`, never a bare substring. A card with no keywords is
the empty string `""` — **never** `"|"`, because a bare delimiter would make every keywordless
card match every `kw:`, and **never `NULL`**, because NULL is what the bridge below reads as
"predates the rung". It was NULL at first, and that cost the live pass of 2026-09-22 recorded
under [the second defect](#the-second-defect-null-meant-two-things): the bridge fired on 68,808
of 118,609 printings.

⚠️ **The delimiters fence the column arm and only the column arm, so `kw:fly` is not empty
here.** An ingested row holding `|flying|` refuses `fly`, matching Scryfall. A row that
predates the rung has no column to fence and falls to the bridge below, where the rules text
says "Flying" and `fly` is a substring of it — so the same query answers those rows and not the
ingested ones. That is the bridge working rather than a hole in it: over-inclusive until the
next ingest, never empty. Do not write down that `kw:fly` returns nothing.

**The rung copies corpus schema 3 (`cards.produced_mana`) in every respect**, which is the
precedent for this shape:

- `CORPUS_SCHEMA_VERSION` 4 → **5**, one `ALTER TABLE {schema}.cards ADD COLUMN keywords TEXT`.
- Gated on the **column's absence** through `PRAGMA table_info`, never on `sqlite_master`'s text
  — `cards` is dropped and recreated by `swap_staging` on every sync, so its stored
  `CREATE TABLE` is whatever `create_staging` rebuilt, and a text probe would re-issue the
  `ALTER` and die at `duplicate column name` on exactly the databases that are already correct.
- A corpus with no `cards` table **owes nothing**. `ALTER` on a missing table raises, and a
  launch must survive a repair it cannot carry out.
- Schema-qualified through `on_schema`, or the column lands on `user.db`.
- **No backfill is possible.** `raw` is a gzip BLOB from schema v3 on and `json_extract` over
  one is a hard error, not a NULL. Every existing row reads NULL until the next full ingest,
  which is at most a day away because Scryfall regenerates the bulk file daily.
- No `cards_fts` rebuild and no `CARDS_INDEXES` entry: the rung adds an unindexed column and
  renumbers no rowid.

**That NULL gap needs a bridge, and the measurement above is what licenses it.** Between the rung
and the next full ingest `keywords` is NULL for every row, so a bare `kw:flying` would answer
zero cards and read as *you own no fliers* — a narrowing failing in the one direction a search
must never fail in. Because `kw:flying -o:flying` is empty, oracle text is a **superset** of the
keyword, so the predicate has two arms:

```sql
(c.keywords IS NOT NULL AND <exact delimited match>)
OR (c.keywords IS NULL AND <oracle text contains the keyword>)
```

Precise once ingested, over-inclusive before, never empty. `fill_unknown_produced_mana` is the
same idea one column over.

## A `-` on plain words excludes a name

[Issue #571](https://github.com/Msgaihede/mtg-grimoire/issues/571), 2026-09-27. Until then
`-bolt` was free text: the scanner found no keyword in it, and `fts_query` splits on everything
non-alphanumeric, so the `-` vanished and the box searched **for** bolt — the opposite of what
was typed, with nothing on screen to say so. `-"my name"` did the same with two words.

It is now a predicate on a thirteenth field, `name`, always `negated: true`. **No keyword
produces it**: `excludedName` in `queryLanguage.ts` reads any chunk that would have been free
text and starts with `-`. So it rides everything a predicate already rides — all three searches
through the one payload, and a chip under the box — and an unparseable negated term negates as
the free text it would have been, `-cmc>=banana` included, which is Scryfall's reading too.

### Name only, which is not what the free text reads

A positive bare word has no column filter — `bolt` matches a name, a type line or rules text —
while the negation reads **`name` alone**. The asymmetry is Scryfall's, measured live on
2026-09-27:

| query | cards |
| --- | --- |
| `t:instant` | 3,909 |
| `t:instant bolt` | 18 |
| `t:instant -bolt` | **3,891** |
| `t:instant -name:bolt` | **3,891** |

It is also what a reader means. Against the dev corpus (**118,610** printings) through
`node:sqlite` the same day:

| `MATCH` | every column | `name` alone |
| --- | --- | --- |
| `"goblin"*` | 2,224 | **969** |
| `"bolt"*` | 171 | **161** |

Read across every column, `-goblin` would take every Goblin creature and every card that makes
one off the wall, where the reader asked to lose the 969 printings *called* Goblin.

### A quoted phrase is ordered

On Scryfall `t:instant -"lightning bolt"` answers 3,907 — two removed — and `-"bolt lightning"`
answers 3,909, none removed. `fts_query`'s unordered token list would remove Lightning Bolt for
both, so the name term is built by `filters::fts_phrase` instead: the same prefix-matched tokens
joined by FTS5's `+`, which makes them one phrase that must stand adjacent and in order. On the
dev corpus `name : ("lightn"* + "bolt"*)` finds Lightning Bolt, and `name : ("guide"* +
"goblin"*)` finds nothing where the unordered form finds Goblin Guide. `t:` and `o:` keep the
unordered form they shipped with; this changes neither.

Two costs, both FTS's and both in the forgiving direction:

- **Prefix, not substring.** `-bolt` does not remove *Thunderbolt*, which Scryfall's substring
  would. The positive free text has had the same gap all along, so the two directions agree.
- **A double-faced card's `//` is not a token**, so `"bolt" + "lightning"*` finds
  `Lightning Bolt // Lightning Bolt` across the seam — a card that does carry both words.

### Where it is answered

- **The search and the collection**: `fts_match` puts it among the negatives, so it is
  `c.rowid NOT IN (SELECT rowid FROM cards_fts WHERE cards_fts MATCH 'name : (…)')` — **14 ms**
  over the whole corpus for `-bolt` (`node:sqlite`, 2026-09-27). In the collection an orphaned
  row fails it, which is the existing orphan rule: `collection_entries` carries no name to answer
  from.
- **The wishlist** answers it from `wishlist_entries.name` with `NOT LIKE`, escaped through
  `escape_like`, beside the positive free text's `LIKE` on the same column. Through `cards_fts`,
  `NULL NOT IN (…)` over the LEFT JOIN would drop every orphaned wish for not being called Bolt,
  which is exactly the row that column exists for. It is a substring there, as the free text is.
- **Facets** subtract it with every other negated text term: the same `MATCH`, resolved to
  rowids and taken away with `and_not`. They discarded it until 2026-09-27 (issue #552), on the
  stated ground that the index's `BitSet` had no complement — it had one all along, in
  `index/facets.rs` — so the counts read high under `-bolt`, `-t:` and `-o:` for nothing.

### The chip, and the one press it does not survive

`-bolt` draws `not bolt`. Its ✕ removes the term like any other; its include press writes
`bolt` back, which is free text and draws no chip, because a positive name has no spelling in
this box. Scryfall has one — `name:`, the `-name:bolt` above — and it was **not** added: the
issue asked for the exclusion, and a keyword would spend a row of the F1 table on a positive that
plain text already answers with the name among its columns. The panel's one line of prose names
the form instead, `-"lightning bolt"`, beside `-t:land`.

A lone `-`, `-"`, `--` or `-!!!` is **`"partial"`**, not a term: nothing indexable follows the
dash. The first two are keystrokes on the way to one, and as a term any of the four would be a
chip that narrows nothing, since `fts_phrase` answers `None` for a value with no word in it.

## Tag resolution: exact, through `slug_norm`

`filters::picked_tags` matches `slug` byte for byte and case-sensitively, and its doc says why —
a slug arrives there from the tag search's own results rather than from a keyboard. Typed syntax
breaks that assumption, and there were two ways to mend it:

1. teach the filter SQL to normalise, or
2. normalise at the edge and go on handing the filter real slugs.

**This is the second**, `tags::query::run_tag_resolve` (command `tag_resolve`). Three things
follow, and they are why it was the cheaper of the two:

- `slug` keeps one meaning throughout the crate.
- `index/facets.rs` goes on narrowing by exactly the list the search does, with no second copy
  of a normalisation to drift from it.
- The caller learns **which** name was unknown — which SQL that quietly matched nothing could
  never tell it, and which is the whole of the unknown-tag UI below.

Matching is on `slug_norm`, the column the ingest wrote with `tags::normalize`. That is
Scryfall's own rule: `otag:"spot removal"`, `otag:spot-removal`, `otag:spotremoval` and
`otag:SPOT-REMOVAL` all return exactly **4,907** cards, while `otag:remov` 404s and `otag:*spot*`
answers nothing — `*` is stripped as punctuation rather than expanded, which is the decisive
measurement.

### Why not substring, when the Tags page is substring

`tags::query::run_tag_search` matches a substring and ranks the exact hit first, deliberately:
the Tags page is a type-ahead, and a reader who types `dog` and is told "no such tag" until they
spell `dogs-of-war` is not using a search box.

A **filter** cannot borrow that. A substring resolves one typed name to many tags, which would
have to be ORed — while every tag filter in this app intersects, so `atag:dragon` would silently
also answer `dragonborn`. The box offers the near misses instead, from the command that is built
to find them.

### A muted tag still resolves

`muted_tags` is absent from `run_tag_resolve`'s statement, and it is the one read in
`tags/query.rs` that leaves it out. Muting hides a *tag* — from the search box, the rail and a
parent's `childCount` — and is documented never to hide a *card*; nothing in `crate::filters`
consults that table. A reader who spells a tag out in the query box has named it rather than
browsed onto it, and refusing them the cards would be muting doing the one thing it is
documented never to do.

### A blank needle is `None`, never a query

`otag:` on its own, `otag:"---"`, and every keystroke on the way to a real tag normalise to `""`.
Bound into the statement that is `slug_norm = ''`, which is **not** "no rows": schema v20 added
the column with `DEFAULT ''` and v22's `backfill_oracle_slug_norm` is what repairs it, so a
database between those two rungs has a whole taxonomy sitting at `''` and a half-typed keyword
would resolve onto an arbitrary one of them. See
[issue #180](https://github.com/Msgaihede/mtg-grimoire/issues/180) — that column has been wrong
before, and the guard is why it cannot be wrong in this direction.

### The cap

`MAX_LOOKUPS = 64`. `picked_tags` deliberately has none and argues why: a chip arrives one press
at a time from a rail, so that list cannot grow by accident. This one is built from a string a
reader can **paste**, so the assumption that paragraph rests on does not hold. Asks past the cap
are answered `None` rather than dropped, so the answer still lines up index-for-index with them
and the box reports those names as unknown instead of silently applying nothing.

## How this fails — one arm closed, everything else open

Everywhere in this file's neighbourhood the rule is to fail **open**: an unrecognised weight
floor is no floor, an absent facet count leaves a chip live. `useCardSearch`'s `tagQueryBlocked`
is the exception, **it gates on tags only**, and all three of its arms are deliberate:

- **Pending.** A search fired before its names have resolved goes out with **no tag filter at
  all** and caches the whole corpus under the key that afterwards means "filtered" — the wall
  wrong, served instantly from cache, with nothing on screen to notice. The query is
  `enabled: false` until the resolve settles.
- **Unknown.** A name that resolves to nothing empties the wall. Answering it as though the term
  were not there would show the unfiltered corpus in reply to a narrowing the reader asked for,
  which is the one direction a search must never fail in.
- **Refused** (issue #1165). `tag_resolve` itself failed — a SQL error, a host that would not
  answer — and its retry with it. There is no answer to skip a token for, so before this arm
  every typed tag dropped out of the payload with no chip and no note, and `otag:ramp bolt`
  answered with every bolt. The search is held and `TagQueryRow` says why, with the backend's
  sentence and a *Try again*; the summary line says the search is on hold (`failureOf`). Only
  while nothing was ever answered: query-core keeps the last answer through a failed refetch,
  and an answer in hand is still the right one to filter by. The deck editor's box
  (`useDeckCardQuery`) fails the same way closed — an empty deck, as for an unknown name.

`rows` and `total` are emptied **in the hook** rather than at each of the three call sites,
because `placeholderData: keepPreviousData` is doing its job: a wall left to itself goes on
showing the *previous* search's cards, which reads as "these are your results".

**Predicates cannot fail closed, because they cannot be unknown.** A tag name is a string that
may or may not exist in a taxonomy the backend holds; `t:goblin` is a string that either matches
rows or does not. There is no third *this name is not a thing* state to gate on, so a predicate
that matches nothing is simply a search with no results, and the `No cards match these filters`
empty state already says so. A predicate must therefore never reach `tagQueryBlocked` — if one
did, every `t:` keystroke would blank the wall waiting for a resolve that never comes.

**Facets fail open, and that is a decision.** `index/facets.rs` is a second, in-memory
implementation of what `push_card_filters` answers, and the index carries no text, power,
toughness, artist or card-colour dimension. `t:` and `o:` narrow the counts for free because
they ride the FTS-derived bitset `run_facets` already folds — negated as well as positive since
2026-09-27 (issue #552), when a `-t:`, `-o:` or `-bolt` began to be subtracted from that bitset
rather than dropped. **Every other predicate leaves the
facet counts wider than the result set** — a chip may advertise more cards than pressing it
returns. That is the documented direction in
[search-faceting.md](search-faceting.md) and the right one: a count that is too high is a
cosmetic wrong, a chip that vanished is a filter the reader cannot reach. Growing the index was
considered and refused.

## Where it is typed

**Five surfaces get it free, because they share `useCardSearch` → `search_cards`**: the search
page, the deck editor's *All cards* tab, the collection's docked search column, the wishlist's
docked search column, and the Tags page. One hook, one parse.

**Three hooks had the parse added** — `useCollection`, `useCollectionSearch` and `useWishlist`
each debounced a raw string straight into their query and never called the parser. Their
backends needed nothing, because of the one shared function above. These three have **no chip
row**, and until 2026-12-06 that meant no tags either: a tag keyword typed into one of them was
folded back into the free text rather than dropped. **That fold was a bug on the wishlist** and is
gone — see [Tags in the boxes with no chip row](#tags-in-the-boxes-with-no-chip-row-issue-1765).

**Two call sites had it added** — `QuickAdd.tsx` and `DeckCoverPicker.tsx` call `ipc.searchCards`
with raw text, so `t:creature` would otherwise reach FTS as two words.

**The deck editor's `Filter this deck` box had it added on 2026-09-28 (issue #621), and not as
a client-side dialect.** It filters rows the editor already holds, which is the case the next
paragraph keeps out — but a deck row carries no keywords, no artist and no tags, so an `.includes()`
filter could not have answered `kw:`, `a:` or `otag:` at all and would have been a fifth dialect
for the rest. So the box is split in two, in `useDeckCardQuery`: **its free text stays the
webview's substring test over the name and type line**, per keystroke, exactly as it always was
(`oblin` still finds the goblins, which an FTS prefix would not); **every typed term and resolved
tag goes to `deck_query_cards`**, which runs them through `fts_match` and `push_card_filters` over
`deck_cards LEFT JOIN cards` and answers the matching printings — the collection's `scope`, down to
the `c.rowid IN (…)` subquery that keeps an orphan out. The terms are debounced by the search's own
300 ms, tags fail closed exactly as `useCardSearch`'s do, and the read sits under the `["decks"]`
root so every deck write re-asks it. An orphan row answers the free text and its own set code, and
no other term.

**Four filters were out of it until 2026-12-06** — `printingFilters.ts`, `deckFilter.ts`,
`NoteCardsDialog.tsx` and the shared-collection web viewer all filter an already-fetched array
in the client, and half-implementing the syntax in four hand-rolled `.includes()` filters would
have created four dialects. **Two of them are card filters and speak it now** (issue #1765), by
the deck filter's cut rather than by a dialect — the plain words stay the webview's substring
test, every typed term is asked of Rust:

- **The deck notes' card picker** (`NoteCardsDialog.tsx`) reads its find box through
  `useDeckCardQuery` itself, so it and `Filter this deck` cannot read one term two ways. A row is
  one card and stands for every printing of it the deck holds (`NoteCardChoice.printings`), and
  passes when any of them answers; a card the note names that the deck no longer holds has no
  deck row to ask, so a typed term hides it while its name still finds it.
- **The All printings dialog** (`printingFilters.ts`, `usePrintingTerms.ts`) asks `search_cards`
  with the card's `oracleId`, `collapse: false` and the terms alone — scoped exactly as
  `card_printings`' `PRINTINGS_WHERE` (`oracle_id = ? AND is_paper = 1`), so the ids answered
  intersect the wall with nothing lost either side — swept in pages of 200 up to the wall's own
  1000. A refused search empties the wall rather than dropping the terms, because the tags ride
  inside it. The free text keeps matching set name, set code, collector number and artist.

**The other two are not card searches, and keep their substring.** `deckFilter.ts` narrows the
deck gallery by *deck* name. The shared-collection viewer is a stranger's page over a snapshot
that carries a name, a set code and a collector number per card and no corpus behind it, so
there is nothing for `t:`, `cmc>=` or a tag to be asked of.

## Tags in the boxes with no chip row (issue #1765)

[Issue #1765](https://github.com/Msgaihede/mtg-grimoire/issues/1765), 2026-12-06:
*filtering the wishlist by `atag:"star trek"` returns no results despite matching cards.*

**The cause was the fold above, not the backend.** `searchTerms` — the one parse every box without
a chip row calls — turned a top-level tag back into free text, on the argument that a dropped term
silently widens a search. On the collection that cost precision (`atag:dragon` became a
name-and-rules search for the word). On the wishlist it cost everything, because the wishlist's
free text is a `LIKE` over the wish's own denormalised name: `atag:"star trek"` asked for wishes
*called* "star trek", and there are none. The backend was never asked a tag question at all.

**The fix sends the tag as the predicate Rust already answers.** A tag inside an `or` group has
travelled as an `oracleTag`/`artTag` predicate since issue #909, resolved **in SQL** by its
normalised name (`filters::tag_clause`: `slug_norm`, through the same `slug::normalize`
`tag_resolve` uses, against the closure tables the chip arms read). `push_card_filters` answers
that field wherever it stands, so a top-level tag in `searchTerms` is now the same predicate, and
every caller gets it with no new plumbing:

| surface | hook / call site |
| --- | --- |
| the wishlist page (desktop and the light app) | `useWishlist` |
| the collection page (desktop and the light app) | `useCollection` |
| the deck editor's collection column | `useCollectionSearch` |
| Quick Add, the cover picker | `QuickAdd.tsx`, `DeckCoverPicker.tsx` |
| the header's quick search (`Ctrl+K`) | `useQuickSearch` |
| the trade picker, the price movers widget, the scanner's printing picker | `useTradeCandidates`, `PriceMoversWidget`, `PrintingPicker` |

What that inherits, each a rule this file already had rather than a new one:

- **It never widens.** The fold's one sound argument survives: the term is sent, not dropped.
- **An unknown name matches nothing**, so the list empties — the narrowing failing closed, which
  is the direction `tagQueryBlocked` already takes on the search page. These boxes have no chip
  row to name the unknown tag on, so the empty list is their whole answer; the search page and
  the deck filter still name it and offer the near misses.
- **`-atag:` keeps what has no illustration**: `tag_clause` is *false*, not NULL, on a printing
  with no `illustration_id`, so the `NOT (…)` keeps it — and an orphaned collection row or wish
  with it, which is not tagged anything once its printing is gone.
- **A positive tag fails an orphan**, `push_card_filters`' rule for every card-row claim.
- **No weight floor**, as on the deck filter (`floor: "any"`): the syntax has no keyword for one.
- **An unpinned wish is asked about the printing the list joined for it** — the cheapest —
  which is the loose answer the set filter already gives a wish that names no printing. An
  `atag:` over an any-printing wish is a question about that picture.

`collection::tests::a_top_level_tag_predicate_narrows_all_three_card_searches` sends one tag at
`search_cards`, `collection_list` and `wishlist_list` and holds all three to the same answer, in
three spellings Scryfall folds together, negated, on the oracle side, and for a name no tag has.

## What the reader sees

`TagQueryRow`, drawn under the filter row and **only when there is something to say** — a
permanent strip would spend the deck panel's scarcest axis on a feature most searches never use.

- **Chips**, through the Tags page's own `TagChips`, so a tag picked two ways looks the same
  both times. Labelled `Tags from the search box` rather than `Picked tags`, because the Tags
  page draws both rows at once and two groups sharing a name are two controls a screen reader
  cannot tell apart.
- **Predicates get chips too**, labelled with the keyword the reader typed, or a reader would
  have no way to see or remove one. They are deduplicated by field, operator and value, where
  tags are deduplicated by tag.
- The ✕ and the include/exclude press **rewrite the box**. The text stays the one source of
  truth for the query; a chip driven from a hidden list beside it would be a second thing to
  disagree with what the reader can see. Both flush the debounce, because a press is already the
  reader's final answer.
- A deduplicated chip's ✕ removes **both** terms, so `atag:dog atag:dog` is one chip and clearing
  it clears the filter — a chip that vanished and left the wall still narrowed would be worse
  than no chip at all.
- **No weight floor control.** The syntax has no keyword for one — Scryfall has none to borrow —
  and a control here the query language cannot express would be a setting the reader could not
  write down.
- **An unknown tag name is named**, with the closest tags from `tag_search` offered beside it.
  Pressing one rewrites that term and keeps the keyword the reader typed, so `otag:remov` becomes
  `otag:removal` rather than `oracletag:removal`. This is the part Scryfall has nothing to teach
  us: it 404s and says no more, and a reader who mistypes and is shown a silent empty wall
  concludes their collection has no removal in it.

**The F1 panel carries the reference**, as a second tab beside Shortcuts rather than as a longer
list below them: the panel is 384px wide and a reader opens it to find a chord, so fourteen
keywords with examples appended under the chord sections would bury the thing it is for. Tab
state is local to the panel and resets on close, for the same reason.

**That table is generated from the parser's own keyword table**, exactly as `SHORTCUTS` is the
single source for both a binding and its panel row. A keyword the panel advertises that nothing
parses is the drift `shortcuts.ts` exists to prevent, and the fix is the same one — one table,
two readers — with a test that every advertised example round-trips through `parseQuery` to
exactly one term.

## Where it lives

| file | what it owns |
| --- | --- |
| `packages/ui/features/search/queryLanguage.ts` | The grammar. `parseQuery`, `QUERY_KEYWORDS`, `excludedName`, the source spans, and the three rewrites (`removeToken`, `setTokenNegated`, `setTokenValue`) |
| `crates/grimoire-core/src/filters.rs` | `QueryPredicate` and the SQL — one arm per field in `push_card_filters`, and `fts_match` (with `fts_phrase` for a name) for the three that ride the index |
| `crates/grimoire-core/src/wishlist.rs` | The one search that answers a name term from its own column rather than from `cards_fts` |
| `crates/grimoire-core/src/schema.rs` | Corpus schema 5, `cards.keywords` |
| `crates/grimoire-core/src/tags/query.rs` (command: `apps/desktop/src-tauri/src/tags/query/mod.rs`) | `run_tag_resolve` / `tag_resolve` — names to slugs, exact, through `slug_norm` |
| `packages/ui/features/tags/tagFilters.ts` | `mergeTagTerms` — the caller's chips ANDed with the typed ones |
| `packages/ui/features/search/useCardSearch.ts` | The wiring: parse, resolve, merge, gate, and the two chip rewrites |
| `packages/ui/features/search/TagQueryRow.tsx` | The chip row, the unknown-tag note and the refused-lookup note |
| `packages/ui/components/QuerySyntaxHelp.tsx` | The F1 panel's Search syntax tab, drawn from `QUERY_KEYWORDS` |
| `crates/grimoire-core/src/query_language.rs` | The grammar's Rust port (project C, 2026-11-25): `parse_query`, its tables, and `read`, the MCP tools' stricter door — see [The Rust port](#the-rust-port-project-c) |
| `packages/ui/features/search/__golden__/query-language.json` | The golden both suites read, written by `queryLanguage.golden.test.ts` |

The tag merge is a union rather than one side winning: a Tags page reader who has chipped `dog`
and then types `otag:ramp` is asking for a dog that ramps. Each list is deduplicated and sorted,
which changes no answer (`picked_tags` sorts and dedups anyway) and is what keeps chipping `dog`
*and* typing `atag:dog` one **query key** rather than two.

## Driven in the shipped window

### The tagger pass, 2026-08-22

`pnpm tauri dev` from the `tag-search` worktree, **debug build**, window 1920×1080, first-run
sync: **116,700 cards**, **4,525 oracle tags** / 230,243 taggings, **11,530 art tags**. Both
surfaces were driven — the search page and the deck editor's docked panel — and they answered
identically, which is the claim "one wiring reaches both" made good.

**Driven twice**, because `main` moved the deck editor underneath that branch mid-way
(issue #183: the card pane became an overlay and the search column opens by default again).
The search-page figures are from the first pass and the deck-panel ones were re-taken on the merge,
so no number here describes a tree that was not shipped.

⚠️ **This pass predates the `a:`/`o:` reversal above and every line of it typed those two letters
as tag keywords.** The counts are still the taxonomy's counts; the *spellings* are not
reproducible as typed. Read `o:` as `otag:` and `a:` as `atag:` throughout the table.

| what was typed (2026-08-22 spelling) | what the window did |
| --- | --- |
| `o:ramp` | one chip (`ORACLE ramp`), wall narrows to **2,149 cards** |
| `bolt a:dragon -o:removal` | two chips, one of them `not removal`; wall answers **1 card / 3 printings** |
| ✕ on the `dragon` chip | box becomes `bolt -o:removal`, wall widens to **6 cards** |
| `o:remov` | wall reads *No cards match these filters*, note reads **No oracle tag called "remov". Did you mean removal · removal-creature · removal-burn** |
| pressing `removal` | box becomes **`o:removal`** — the reader's keyword kept, not normalised to `oracletag:` — note gone, chip in its place |

`tag_resolve` over the real oracle taxonomy: **4 ms for six lookups**, debug build. All three
spellings of `spot removal` (`spot removal`, `spot-removal`, `SPOTREMOVAL`) folded onto
`spot-removal`; `remov` and `""` both answered `null`. That is Scryfall's measured behaviour
reproduced against a local 4,525-tag file.

In the deck editor's panel, on the merged tree: `a:dragon -o:removal` draws both chips and
answers **774 cards**, at `panelScrollWidth` **383** against `clientWidth` **383** and a page
`scrollWidth` of 1920 against a `clientWidth` of 1920 — no overflow in either.

**One thing found and deliberately not fixed there.** Dragged to its floor
(`MIN_PANEL_WIDTH_PX`, 206), that panel overflows its own content box — `scrollWidth` **258**
against `clientWidth` **205**. It is **not this feature's**, and the before/after was taken in
one pass to prove it: clearing the box so the tag row is gone leaves the figure at **258**. The
two culprits are the search `<input>` (`min-w-56`, a hard 224px floor a flex item cannot shrink
below) and the `Color identity` group, `flex gap-1.5` with **no `flex-wrap`** — six 36px chips
plus five 6px gaps = **246**. That is exactly the failure `packages/ui/CLAUDE.md` warns about under "a
row of fixed-width controls is sized by the narrowest surface that draws it", live and
pre-existing. The tag chip row itself wraps and fits: **193px wide over two lines, 0px
overhang** at that width, and 290px at the panel's normal 384.

### The query-syntax pass

`pnpm tauri dev` from the `scryfall-search-syntax` worktree, **debug build**, 2026-09-22,
window 1920×1080, against a copy of the main checkout's real data. The launch migrated the corpus
to schema 5 and then ran a full ingest: **118,609 printings, 49,801 of them carrying keywords**.

**It found two defects that 2,700 Rust tests and 4,000 frontend tests had all passed over.** Both
are recorded below rather than quietly fixed, because each is a shape of test failure worth
recognising again.

### The counts

| typed | wall |
| --- | --- |
| `t:goblin` | **525 cards** |
| `t:"legendary creature"` | **3,447** |
| `o:"draw a card"` | **4,165** |
| `kw:flying` | **3,906** |
| `c>=rg` | **625** |
| `id<=wu` | 5,000+ (the caption's cap) |
| `cmc>=15` | **5** |
| `pow>=4` | **4,412** |
| `tou<=2` | 5,000+ |
| `r>=rare` | 5,000+ |
| `s:neo` | **287** |
| `f:modern` | 5,000+ |
| `a:rebecca` | **165** |
| `otag:removal` | 5,000+ |
| `atag:dragon` | **1,092** |
| `power` | **2,273** — free text, the bare-keyword rule |
| `cmc>=banana` | *No cards match* — free text, nothing narrowed |
| `t:goblin o:haste` | **89** |
| `bolt t:creature` | **9** |
| `t:goblin t:creature` | **518** |
| `o:flying -t:creature` | **782** |
| `a:rebecca t:legendary` | **8** |

The caption caps at `5,000+`, so it cannot measure a filter above that — an old finding, and the
reason the narrow queries are the informative ones here.

### The first defect: FTS5's implicit AND is not a conjunction after a column filter

`t:goblin o:haste` answered **`fts5: syntax error near "search_text"`** in the window. A space is
FTS5's implicit AND between bare phrases and a *syntax error* after a column filter, so every
query combining two text terms was broken — `t:` beside `o:`, `t:` beside `t:`, and the commonest
shape of all, **free text beside a type**: `bolt t:creature`. Measured against the corpus: both
space forms refuse to parse, both `AND` forms answer 314.

**Why the suite was green** is the part worth keeping. The one test that ran a MATCH string
against a real index built *one* positive term and one **negated** one — and a negated term goes
to its own `NOT IN` subquery rather than into the MATCH. So the join was only ever exercised with
a single element, where `join` returns it untouched and any separator is correct. The test that
did cover two positives asserted the string's **shape** and never handed it to FTS5.

### The second defect: NULL meant two things

`kw:flying` answered 3,906 where Scryfall says 3,318, and the split says why. `card_row` wrote
`None` for a card with **no** keywords, so `keywords IS NULL` meant "predates the rung" *and*
"vanilla card" at once — and the `kw:` bridge reads the first and falls back to rules text. On the
freshly ingested corpus that was **68,808 NULLs out of 118,609**, so the bridge fired on every
vanilla card permanently rather than on un-ingested rows briefly.

Arm by arm, for `flying`: the column arm answered **10,979** printings and the NULL arm added
**2,435** more — *Mystic Skyfish* ("gains flying"), *Workshop Elders* ("have flying"),
*Destructive Tampering* ("creatures without flying"). None of them has the keyword.

A keywordless card now stores `""`, which is `produced_mana`'s fence one field up, and NULL means
"predates corpus schema 5" again. ⚠️ **The corpus this was measured on still holds the old NULLs**,
so the arithmetic above is what the fix removes rather than a re-measurement of it; the unit tests
pin the new extraction, and the next full ingest is what makes the live number match.

### The collection and the wishlist

The two surfaces nothing else proves — neither had a parser before this change.

| typed | collection (flattened) | wishlist |
| --- | --- | --- |
| *(empty)* | 340 cards / 273 unique | 20 tiles |
| `t:creature` | **92 / 89** | 20 |
| `t:instant` | **78 / 77** | — |
| `t:land` | — | **18** |
| `o:flying` | **41 / 40** | **6** |
| `kw:flying` | **37 / 37** | — |
| `c>=g` | **42 / 33** | — |
| `r:common` | — | **3** |
| `cmc>=5` / `cmc>=7` | **15 / 15** | **16** |
| `a:zzzznope` | **0 / 0** | **0** |

`kw:flying` (37) narrower than `o:flying` (41) is the relationship Scryfall shows, reproduced
locally. On the wishlist — whose free text is a `LIKE` over its own denormalised name column —
the predicates reach `cards` through the shared `push_card_filters` while the text path is
untouched, which is what §"One function, three searches" claims and this is the check of it.

### The F1 panel

Two tabs, `Shortcuts` selected on open. The syntax tab draws all **14** keywords in three groups,
`role="tab"`/`role="tabpanel"` with `aria-selected` tracking. Measured: tab panel **358 px** wide
inside the 384 px frame, `scrollWidth` equal to `clientWidth` — **no horizontal overflow** — and
648 px tall against a `scrollHeight` of 815, so `max-h-[60vh]` is scrolling as intended. The whole
panel sits inside the window (`right` 1769 of 1920, `bottom` 726 of 1080).

## Refused, and named so it is a decision

- ~~**`or`, parentheses and nested boolean grouping.**~~ Built 2026-10-11 — see
  [Groups](#groups-or-and-parentheses).
- **A clean `oracle_all` FTS column.** The 4% over-match above is what would buy it.
- ~~**`name:` as a keyword.**~~ Built 2026-10-11, with `!` for an exact name.
- ~~**`is:`, `ft:`, `game:`, `year:`, `border:`, `frame:` and the rest of Scryfall's long tail.**~~
  Built 2026-10-11, over the columns that were already there plus corpus schema 8. What is still
  refused is listed under [Still refused](#still-refused).
- **Growing the in-memory facet index**, so every predicate but `t:` and `o:` could narrow a
  facet count.
- ~~**The four client-side array filters.**~~ The two that filter cards speak it since
  2026-12-06 (issue #1765); the deck gallery's name box and the shared-collection viewer are
  not card searches. See [Where it is typed](#where-it-is-typed).

## The whole language (issue #909)

[Issue #909](https://github.com/Msgaihede/mtg-grimoire/issues/909), 2026-10-11: *support every
filter in Scryfall's syntax documentation*. The fourteen keywords above are unchanged in meaning;
everything here is added beside them. The vocabulary is too long to restate in prose and has one
home — `QUERY_KEYWORDS` in `queryLanguage.ts` (what the parser reads and the F1 panel draws) and
`filters::PredicateField` in Rust (what the SQL answers), held to each other by `ipc.test.ts`.

⚠️ **No figure in this section was measured against Scryfall.** The session that built it could
not reach `scryfall.com` or `api.scryfall.com`, so the vocabulary is Scryfall's documented one as
the implementer knew it, and every count in the sections above remains the only measured one.
The first live pass that checks a keyword here against Scryfall should write its number down
beside it.

### Groups: `or` and parentheses

- **`or` between two terms is a disjunction, `and` is an explicit conjunction, and AND binds
  tighter than OR** — `t:goblin t:creature or t:elf` is `(goblin AND creature) OR elf`, which is
  Scryfall's precedence. A dangling `or` — first, last, doubled — is dropped, because every
  keystroke on the way to `t:goblin or t:elf` passes through `t:goblin or`.
- **`(` opens a group at the start of a chunk, after an optional `-`; `)` closes one at the end
  of a chunk when one is open.** An unclosed group runs to the end of the box (the state it is in
  while the reader types), and a `)` with nothing open is a character of its word. A quote
  swallows both, so `o:"(this ability)"` is one value.
- **The top level stays the flat conjunction it always was.** A plain term there — free text, a
  tag, a predicate — takes exactly the path it took before #909: the FTS `MATCH`, `tag_resolve`
  with its fail-closed gate and its chips, `push_card_filters`. A parenthesised AND group that is
  not negated is flattened into that top level (`(t:goblin cmc>=3)` is two ordinary terms). Only
  **an `or`, or a negated group `-( … )`**, survives as a group, and it travels as **one
  predicate** — field `anyOf` or `allOf`, its members in `terms` — so it rides every caller's
  existing `predicates` list with no new plumbing, and draws one chip labelled with its own
  source text, removable and negatable like any other.
- **Inside a group every member must be one self-contained SQL clause**, because SQL's `OR`
  cannot reach into a single `MATCH` string. So a name, type-line, rules-text or free-text member
  becomes `c.rowid IN (SELECT rowid FROM cards_fts WHERE cards_fts MATCH ?)` — still FTS, still
  the measured index, one subquery per member — and a tag member is resolved **in SQL** by its
  normalised name (`slug_norm`, through the same `slug::normalize` `tag_resolve` uses) rather than
  through the round trip. An unknown tag inside an `or` therefore matches nothing in that branch
  and the other branches still answer; it does not blank the wall, because blanking it would
  refuse the branches the reader also asked for.
- **The facet index does not see groups and counts wide**, the direction
  [How this fails](#how-this-fails--one-arm-closed-everything-else-open) already accepts for
  every predicate but `t:` and `o:`.

### Exact names, `name:`, `not:`, and what is ignored

- **`!fire` and `!"sift through sands"`** are an exact name — case-folded, and equal to the whole
  name or to either face of `A // B`. It is SQL rather than FTS, because a prefix index cannot say
  "and nothing else". `name:` is the positive substring-ish form (the FTS prefix, name column
  only) that `-bolt` was always the negation of. The wishlist answers both from its own
  denormalised name, so an orphaned wish still answers.
- **`not:x` is `-is:x`.**
- **`unique:`, `order:`, `direction:`, `prefer:`, `display:` and `include:extras` are recognised
  and ignored** — neither a term nor free text. They ask Scryfall how to *present* results, never
  which cards match, and this app's sort and collapse controls already own that question; read as
  free text they would have searched the corpus for the word `prints`.

### The keyword families

| family | keywords |
| --- | --- |
| text | `name` `!` `fo` `fulloracle` (aliases of `o:` — `search_text` already holds reminder text) `ft` `flavor` `wm` `watermark` |
| mana | `m` `mana` (symbol multiset), `devotion`, `produces`, `cmc:even`/`cmc:odd` |
| stats | `loy` `loyalty`, `pt` `powtou`, and `pow>tou`-style comparisons between two stats |
| colours | the colour names (`white` `blue` `black` `red` `green`, and `c` `colorless` `colourless`), guild, college, shard, wedge and four-colour names, `m`/`multi`/`multicolor`/`multicolour`, and a bare number as a colour *count* (`c=2`, `id>=3`), on both `c:` and `id:` |
| printing | `cn` `number`, `st` `settype`, `b` `block`, `in`, `game`, `lang`, `year`, `date`, `border`, `frame`, `stamp`, `new` |
| prices | `usd`, `eur`, `tix` |
| legality | `banned`, `restricted` |
| reprints | `prints`, `paperprints`, `sets`, `papersets` |
| flags | `is` / `not` (116 values — layouts, card kinds, printing flags, frame effects, promo types (`universesbeyond` and its short form `ub` among them) and land nicknames; `filters::IS_VALUES` is the list) and `has` (`watermark` `indicator` `flavor` `stamp`) |

**An unknown value is free text, the rule this file has always had** — `is:banana` searches for
the words, exactly as `cmc>=banana` does. The TS parser and Rust's `IS_VALUES` hold the same
list, and a test reads the Rust file to keep them equal.

**The land nicknames, `is:modal` and `is:frenchvanilla` are rules-text patterns, not lists of
cards** — `is:fetchland` is "`{T}, Pay 1 life, Sacrifice` … `Search your library for`" over a
land, not 10 names. That is cheaper to keep right than a list Scryfall's own grows, and it errs
at the edges: a land templated unlike its cycle is missed. `is:spell`, `is:permanent`,
`is:commander` and `is:brawler` read the front face's type line.

**`m:` compares symbols, not quantities.** `{3}` is one symbol, so `m<={3}{R}` does not find
`{1}{R}`, and hybrid symbols match as Scryfall writes them (`{W/U}`), not in either order.

### Corpus schema 8

Most of the families above read columns `cards` already had — `released_at`, `lang`, `games`,
`prices`, `legalities`, `border_color`, `frame_effects`, `promo_types`, `finishes`,
`image_status`, `produced_mana`, `layout`, `collector_number`. The rest needed **corpus schema
8**: one `cards.print_facts` column and `sets.block_code`/`sets.block`.

- **`print_facts` is one compact JSON object rather than thirteen columns** — `loyalty`,
  `flavor_text`, `watermark`, `frame`, `security_stamp`, `color_indicator` and the booleans
  `reserved`, `reprint`, `textless`, `oversized`, `story_spotlight`, `booster`, `variation`. They
  are read only by the long-tail keywords, always ANDed beside something narrower, so a
  `json_extract` per row is affordable where an index-backed column was not owed; and one column
  is one rung, one `STAGING_INSERT` slot and one ingest key rather than thirteen. Keys are written
  in alphabetical order so the stored text does not depend on serde's `preserve_order`.
- **It is the `keywords` rung's shape** — gated on `PRAGMA table_info`, schema-qualified, a
  missing table owes nothing, no backfill (the facts live in the gzip `raw`), and `{}` rather
  than NULL for a card with none, so **NULL means one thing: the row predates schema 8**. There
  is no bridge: until the next full ingest — at most a day — every `print_facts` term answers
  nothing on such a row. Unlike `kw:` there is no superset to fall back to.
- **The face fallback is the first face that has the key**, not face 0: a colour indicator and
  often a loyalty live on a transform's *back* (Insectile Aberration, Jace, Telepath Unbound), so
  face 0 alone would make `has:indicator` miss nearly every card it exists for.
- **`sets.block_code` and `sets.block` are written by the `/sets` fetch**, and
  `sync::sets_need_fetch` asks for one when the table holds rows and not one block — corpus schema
  4's `printed_size` bridge exactly, so `b:` works from the next sync rather than the next bulk
  rotation.

### Still refused

- **Regular expressions** (`o:/^{T}:/`). SQLite has no `REGEXP` until one is registered, and
  registering one means a new dependency and a function installed on every connection of three
  hosts, one of them a single-threaded WASM Worker. A slash-delimited value is free text.
- **`~` as the card's own name** inside `o:`. It tokenises to nothing and is dropped, so
  `o:"~ deals 3"` matches "deals 3".
- **`cube:`, `cheapest:`, `artists>`, `illustrations>`.** No data behind them in this corpus; each
  is free text.

## The Rust port (project C)

2026-11-25, [the design](../superpowers/specs/2026-11-25-mcp-scryfall-syntax-design.md). The
MCP server's tools take Scryfall syntax (`find_cards`, `search_collection` and `search_wishlist`'s
`syntax`), and the server has no window to parse it in, so the grammar was **ported** to
`crates/grimoire-core/src/query_language.rs`: the owner's rule for every piece of TypeScript the
MCP needs (2026-11-24), because the planned remote tier has no window either. **The TypeScript is
unchanged and is still what every box in the app parses with.**

### What is ported, and what is not

- **Ported, function by function and under the same names**: `keywordKey`, the vocabulary tables,
  `predicateValue`, `classify`, `excludedName`, `lex`, `parseSequence`, `simplify`, `termOf`,
  `groupOf` and `parseQuery`. Each Rust function names the one it ports; the reasons stay in the
  TypeScript's doc comments, the one home they have.
- **Not ported**: the chip rewrites (`removeToken`, `setTokenNegated`, `setTokenValue`,
  `predicateLabel`), which edit a text box and have no use without one, and the spans' readers.
- `filters::QueryPredicate`, `PredicateField` and `PredicateOp` gained `Serialize`, in
  `wirePredicate`'s shape (`terms` only on a group), so a Rust parse is handed to `search_cards` as
  the page would send it.

### One answer, held by a golden

`packages/ui/features/search/__golden__/query-language.json` holds every vocabulary table, some
three hundred chosen queries (every branch of the grammar, and the cases that exist only because
there are two languages) and five hundred seeded random queries, each with the page's parse.
`queryLanguage.golden.test.ts` writes it (`pnpm vitest run -u`; the diff is the review) and
`query_language.rs`' tests read it. A grammar change fails the TypeScript suite until the golden
is rewritten, and then the Rust one until the port follows. The random queries exist for the drift
nobody would think to write a case for; the seed is stored so the set can be regrown on purpose.

**Where JavaScript and Rust disagree, the port follows JavaScript**, and the golden has a case for
each:

| The page | Rust's nearest | The port |
| --- | --- | --- |
| `/\s/` and `.trim()`: U+FEFF is a space, U+0085 is not | `char::is_whitespace`: the opposite on both | `js_space`, `js_trim` |
| `/[\p{L}\p{N}]/u`: a letter or a number | `char::is_alphanumeric`, which also takes every Other_Alphabetic mark (Ⓐ) | the general category, from `unicode-properties` |
| `\d`, `[A-Za-z]`, `/i` without `u`: ASCII | Unicode-aware classes | ASCII tests |
| spans in UTF-16 code units | byte offsets | byte offsets; the golden test converts |

Every regular expression the grammar uses is deterministic (no backtracking changes the match),
so each is a short scan in Rust rather than a regex dependency. **Letters follow each engine's
Unicode version** (Node's ICU, WebView2's, the crate's tables), so a letter assigned in the newest
Unicode could read differently across hosts; the golden uses only long-assigned characters, and a
case added to it should too.

### `read`: the tools refuse what the box forgives

The page reads `cmc>=banana` as the words *cmc banana*, drops a bare `t:` and runs an unclosed `(`
to the end, because the box is parsed on every keystroke. An agent that wrote those would read the
empty answer as "no such cards". So the tools call `query_language::read`, which answers the same
parse as `parse_query` or refuses, naming **every** term it would not apply as written, each in a
sentence with what its keyword takes (the owner's decision, 2026-11-25):

- a value or a sign the keyword does not take (`cmc>=banana`, `is:fetchlnad`, `t>goblin`);
- a keyword this app does not read, when it has a value (`cube:vintage`; `Protection:` alone stays
  a word, so `Circle of Protection: Red` is a name);
- a regular expression; a display keyword (`unique:`, `order:`, `include:extras`); a keyword, `!`
  or `-` with nothing after it;
- a dangling `or` or `and`, a `(` never closed, a `)` that closes nothing, `()`, a quote never
  closed;
- a term with no word to search for (`+++`, `t:'--'`), which the page lets stand on its way to
  one;
- more than 2,000 characters, or groups nested more than 16 deep, checked by a scan that does
  not recurse before anything that does.

The reasons are the classifier's own (`classify_why`, which `parse_query` ignores), so the check
cannot disagree with the parse. **Tags are stricter in the tools too**: every tag a search names,
inside an `or` as well, is resolved before the search runs, and an unknown one is refused with its
closest names, where the page lets an unknown tag inside an `or` match nothing in its branch.

The MCP side is `apps/desktop/src-tauri/src/mcp/syntax.rs`; the `scryfall_syntax` prompt teaches
the language and closes with a keyword reference generated from the port's table, and every
example search in every prompt must pass `read` (`prompts::every_example_search_reads_as_written`).

