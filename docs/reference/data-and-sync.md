# Data, schema and sync

Moved out of the root `CLAUDE.md` verbatim, so nothing measured was lost. Every figure keeps the date and the build it was taken on.

- Data dir is `<exe dir>/data`, falling back to `%APPDATA%/com.mtggrimoire.app/data`.
  **Except when `<exe dir>/data` already holds `user.db` or `mtg.db` and cannot be written**
  (a write-protected stick, Controlled Folder Access, an antivirus refusing the probe): that is
  a startup refusal naming the folder, never the fallback — which used to open an empty
  collection there and leave two diverging databases (issue #1147, `paths::resolve_data_dir`).
  **Under `tauri dev` the exe is `target/debug/`, so the databases are
  `target/debug/data/user.db` and `corpus.db`** — not `apps/desktop/src-tauri/data/`, and
  **not one file since schema 27**: the reader's tables are `main` and the rebuildable ones are
  `ATTACH`ed as `corpus`. (Eighteen against twenty-five at the split itself; the user side is what
  has grown since, and this line carried the user figure and said eighteen until user schema v43,
  twenty-seven until v44, twenty-eight until v45, twenty-nine until v46, thirty until v52 and
  thirty-one until v54 — a count in prose that no build checks, which is the rot this file's own
  header warns about, so it carries none now. Both halves are
  `grep -c '^\s*("[a-z_]*", Side::User),'` and the same with `Side::Corpus` over
  `schema.rs` (`crates/grimoire-core/src/` since 2026-10-02) — re-run 2026-09-27 at v54: **32**
  and **25**, and again 2026-10-07 at v60: **34** and **25** (v59's `deck_todo_lists` and v60's
  `sync_orphans`), and 2026-10-11 at v61: **35** and **25** (`sync_heard`), and the same day at v63: **37** and **25**
  (`trades` and `trade_lines`), and 2026-10-14 at v65: **39** and **25** (`scan_batches` and
  `scan_batch_lines`), and 2026-10-24 at v66: **40** and **25** (`wish_snapshots`), and 2026-10-30 at v68: **41** and **25** (`custom_widgets`), and 2026-12-06 at v70: **42** and **25** (`deck_parked_copies`); **a bare `grep -c 'Side::User'`
  over-counts** — 37 against 32 at v54 and 39 against 34 at v60, because `mod tests` matches the
  enum by name five more
  times (this said four until v52's stray-table test began asking the registry). Count them,
  never add to a number written here; `packages/ui/lib/userTables.json` holds the same list and a Rust
  test holds the two equal.)
  A folder still holding a single
  `mtg.db` is converted at the next launch by `split::convert`, which never touches that
  file until the new one is safely renamed into place. Delete that `data/` folder to force
  a clean first-run sync. All three locations are gitignored.
  **The fallback's folder name is the Tauri `identifier`, and the rename changed it** —
  `com.mtgcollection.tracker` → `com.mtggrimoire.app`. A machine that ran the v0.2.0
  _installer_ still has the old folder and its database; nothing migrates it, deliberately
  (portable copies keep `data/` beside the exe and are untouched). So "my collection is
  gone" after upgrading an installed 0.2.0 has exactly one cause and one fix: copy the old
  folder across.
- A sync yields ~116.6 k cards / ~1 050 sets from a 77 MB download. **Timings, measured
  2026-08-05 over three live forced syncs (debug build):** `checking` <1 s · `downloading`
  ~2.5 s · `ingesting` **~81 s** · `reclaiming` ~6 s · `sets` ~5 s — **92–99 s end to end**.
  Re-measured 2026-08-06 on the day's rotated bulk file: **93 s**, corpus **116,590**
  unchanged. Scryfall regenerates "once every 12–24 hours" in a 21:00–21:45 UTC window
  (`default_cards` at ~21:16), so a forced Refresh finds a genuinely new file about once a
  day; after that the ETag answers 304 until the next rotation, and the only way to make it
  ingest again is the `sync_meta` reset below.
  The old **44.8 s** figure predates schema v3: the ingest now gzips `raw` on the way in,
  and that is where the extra minute went. A run that finds nothing new is **1.8 s**.
- `mtg.db` was **2.02 GB** and is **547 MB** after the two things Plan 3 added: the one-time
  `compacting` conversion (which reclaimed a 996 MB freelist) and gzip `raw`
  (**622 MB → 235 MB**, 38 % of the original — not the quarter that was estimated). A
  full re-ingest afterwards leaves the file within 0.03 % of that and the freelist at **0**,
  which is the post-swap `incremental_vacuum` doing its job.
- The app never closes its SQLite connection, so a `mtg.db-wal` the size of the ingest
  (~857 MB) used to outlive the process. `RunEvent::Exit` now runs
  `PRAGMA wal_checkpoint(TRUNCATE)`, and `journal_size_limit` caps the file at 64 MB.
- A second launch inside 24 h makes **no network call at all** — the throttle returns
  before the ETag check and writes nothing, so `last_check_at` does not move.
- A **forced** Refresh skips only the throttle, not the ETag/`updated_at` check: if the
  bulk file has not changed it answers "Already up to date" in well under a second and
  emits nothing but a `checking` phase. To exercise a real ingest out of turn, clear
  `bulk_etag` _and_ `bulk_updated_at` from `sync_meta` — clearing the etag alone still
  short-circuits. That reset works, and it is the right tool for developing an ingest; it is
  the wrong tool inside a **smoke**, because a hand-written `sync_meta` makes every timing
  and every "what the app did on its own" claim afterwards a fiction. A smoke takes the
  ingest the day offers it, or does without one and says so.
- **The two halves of the reconciler run on different schedules, and that decides how a
  fixture is staged.** `reconcile::apply` — the `/migrations` poll — runs on _every_ finished
  run, the "already up to date" path included (`finish_unchanged` calls it deliberately: 304
  is the answer most runs get). `reconcile::sweep_orphans` runs **only after a real ingest**.
  So a merge can be exercised any time by deleting its `card_migrations` bookkeeping row and
  forcing a Refresh; an orphan flag needs the day's ingest.
- Searches keep answering through every second of a sync — 20 timed searches across one,
  every one correct, none stalled (that is what `db_read` bought).
- **A header press now costs _hundreds_ of milliseconds more than doing nothing, and
  `idx_cards_collapse` is why the gap grew.** Re-measured 2026-08-11 end to end through
  `invoke` on a **release** build over the live 107 346-row paper corpus, medians of five,
  collapsed (the app's own default) — with the uncollapsed figure beside it:

  | order                         | collapsed    | uncollapsed |
  | ----------------------------- | ------------ | ----------- |
  | **name** (the default browse) | **134.6 ms** | 32.3 ms     |
  | **price**                     | 134.8 ms     | 26.0 ms     |
  | `set`                         | **524.2 ms** | 609.0 ms    |
  | `rarity`                      | **489.7 ms** | 570.2 ms    |
  | `rarity+price`                | **512.4 ms** | 529.8 ms    |

  **The split is whether the sort's column is in the index.** `name` and `price_usd` are, and
  cost the browse and nothing more; `set_code` and `rarity` are not, and cost ~490–610 ms —
  which is `schema.rs`'s own note that widening the index with those two "left the sorts it
  was meant to help unchanged, because those cost row lookups rather than index reads".
  The 2026-08-09 table (`set` 313 · `rarity` 325 · `rarity+price` 339 · `price` 345 against
  **277 ms**) predates the index and **every number in it is superseded**, in both directions:
  the browse got ~2× cheaper and the two uncovered sorts got ~1.6× dearer, so a press that
  used to cost +36 ms now costs +390 ms. The earlier claim that this was a "fraction more"
  survived one rewrite of this bullet on nothing but plausibility; it was false when written.

- **Two keys joined that list on 2026-08-20 — `manaValue`, which orders by `c.cmc`, and
  `released`, which orders by `c.released_at`.** Both are reachable only from the search filter
  bar's sort picker: there is no column to press, the same way the collection's `added` has
  none. Collapsed, both are answered **in the group step** rather than after the join, which is
  why neither is in `REPRESENTATIVE_SORTS` — and both halves of that were checked exhaustively
  against the corpus rather than argued. `min(c.cmc)` is that group's one mana value, exactly:
  mana value is a fact about the _oracle_ card and the group key is
  `coalesce(c.oracle_id, c.id)`, so every printing in a group should agree — and
  **0 of 31 894 groups disagree**. And
  `max(c.released_at)` _is_ the representative printing's own date rather than an aggregate
  standing in for it, because `collapse_rep` picks the representative by `released_at` DESC
  before it reaches price or `id` — **0 of 31 894 groups** have the two differ. Both counts are
  of the corpus named in the next bullet, on the day it was read: strong evidence for a claim
  about the SQL's structure, not a proof of it.
- **Both new orders land in the _cheap_ class, and the four known ones were re-measured in the
  same process to place them.** Measured 2026-08-20 through read-only `node:sqlite`
  (Node v24.16.0) against the **debug** database at `src-tauri/target/debug/data/mtg.db`,
  Windows, over **98 323 paper printings legal somewhere / 31 894 collapse groups**
  (`is_paper = 1 AND legal_mask != 0` — the default browse). Prepared statement, two warm-ups,
  median of nine, first page of 50 at offset 0.

  | order                            | collapsed    | uncollapsed | path       |
  | -------------------------------- | ------------ | ----------- | ---------- |
  | `name` (control, index-covered)  | 105.0 ms     | 1.8 ms      | group step |
  | `price` (control, index-covered) | 96.8 ms      | 20.7 ms     | group step |
  | `set` (control, uncovered)       | 578.6 ms     | 748.3 ms    | after join |
  | `rarity` (control, uncovered)    | 797.3 ms     | 767.7 ms    | after join |
  | **`manaValue`**                  | **147.2 ms** | **28.7 ms** | group step |
  | **`released`**                   | **152.2 ms** | **29.8 ms** | group step |

  Collapsed, the two new orders are **~1.4–1.5×** the `name` control, against **~5.5–7.6×**
  for the pair that runs after the join: pressing `Mana value` or `Released` costs tens of
  milliseconds where a `set` or `rarity` press costs hundreds. Uncollapsed they are ~29 ms
  against the control's 1.8 ms — both columns ride in `idx_cards_collapse` but **neither leads
  it**, so neither order can be read off an index and each is a sort pass — and still ~25×
  under the uncovered pair. So it is the **group step** that puts them in the cheap class, not
  the "is the sort's column in the index" split above — the two rules agree on these two keys
  only because both columns happen to be in the index as well.

- **`imageUpdated` joined it on 2026-10-21 (issue #1214), and is the other kind** — it orders by
  `c.image_updated_at` and is in `REPRESENTATIVE_SORTS`, so collapsed it runs **after the join**,
  in the `set`/`rarity` class. Not measured: no aggregate is the representative's own image date
  the way `max(c.released_at)` is its release date — images are replaced printing by printing, so
  the group's newest scan can belong to a printing the row does not show — and sorting by one
  would order rows by a timestamp they do not carry. Its one standing caller is the Coming soon
  widget's set press, which always narrows to a single set, so the join it pays for is that set's
  (the "~40 ms as soon as anything narrows" case), not the corpus's. Picked unfiltered from the
  filter bar it costs what a `set` press does.

  **These figures do not belong in the table above and must not be compared to its numbers row
  by row.** The SQL was rebuilt from `search.rs` by hand — the same `collapse_rep`, the same
  group step, both correlated status subqueries — but it is **not** `run_search`: a different
  SQLite build, no IPC hop, no DTO serialisation, a debug database, and a different corpus day
  from the 2026-08-11 release session above. They were also taken on the **pre-fix** statement
  shape, the join still re-sorting every page by name — the defect the collapsed-sort bullet
  further down records — and whether restating the sort there moves them is unmeasured. The
  controls are the whole reason this session answers anything: it was taken to place two
  orders in a class, and it does that _internally_, against its own
  `name`/`price`/`set`/`rarity` numbers and nothing else. **The rows in the table above are
  still owed**, end to end through `invoke` on a release build, the way every row in it was
  earned.

- **"A text filter makes every sort cheap" is only true of a _narrow_ term**, and the old
  12–15 ms figure named none. Measured the same way, collapsed, over three breadths:
  `bolt` (45 matches) **4.4–4.5 ms** and the three orders indistinguishable; `dragon` (722)
  **68.7–77.6 ms**; `a` (capped at 5 000) **2 077–2 432 ms**. FTS narrowing first is real, but
  what it buys scales with how much it narrowed. No index was added _for sorting_: a
  multi-term sort cannot use one past its leading column, and `schema::swap_staging` drops and
  replays every index on `cards` on each sync. (**That sync's ~93 s is a debug figure**,
  measured 2026-08-05 under `tauri dev`; the one release first-run measured 2026-08-11 had the
  facet index answering `ready: true` 21 s after launch, which puts the whole opening sync
  inside ~20 s. Every "~93 s sync" in this file is the debug number until someone times a
  release sync end to end.)
- **The browse today: 27.4 ms uncollapsed, 131.8 ms collapsed.** Measured 2026-08-11 end to
  end through the shipped window over the live 107 346-row paper corpus — a **release** build,
  `invoke("search_cards")` from the webview, medians of nine after two warm-ups — which puts
  the IPC hop and the DTO serialisation inside the figure, unlike the `run_search` numbers
  below (25 ms / 145 ms). The two **corroborate** each other rather than decompose into each
  other: they are different sessions on different corpus days, and the pair straddles the
  `run_search` figures in _both_ directions (27.4 > 25, 131.8 < 145), so no per-call overhead
  can be read out of the difference. `idx_cards_collapse` is why both are what
  they are, and the stale 277 ms is what the uncollapsed one replaces.
  **Name the build**: the identical measurement on a _debug_ build is 38.4 ms / 181.6 ms.
  The gap is only ~1.4× because the work is inside SQLite, which is C compiled with
  optimisations either way — but a figure with no build named is still not a figure.
  **The collapsed browse's cost is the count, not the page**: at `limit: 1` it is 119.9 ms of
  the 131.8, because `TOTAL_CAP` walks the grouping until it has 5 000 cards.
- **The search collapses printings into one row per card, and `idx_cards_collapse` is what
  pays for it.** Measured 2026-08-11 through `run_search` itself (release build, read-only
  copy of the live corpus, medians of five): **today's un-indexed browse 397 ms** (`SCAN c`,
  a full table scan) → **25 ms uncollapsed** and **145 ms collapsed** with the index. The
  index is worth more than the feature it was added for — every uncollapsed search gets that
  16× for nothing — while grouping 107 337 rows into 37 553 costs ~120 ms on top. 14 MB,
  0.7 s per sync, and it lives in `schema::CARDS_INDEXES` like every other index on `cards`.
- **Time the query the app runs, not a transcription of it — and when a change adds an index,
  measure the before-state with the index too.** The first draft of that table was wrong in
  exactly that way: the uncollapsed baseline was taken before the index existed and the
  collapsed figures after, which credited the grouping with a 2.3× win the index had paid
  for. A `#[test]` calling `run_search` found it in one run.
- **PR #282 put the front face's picture on `CardSummary`, and it cost the query nothing that can
  be measured.** Two `json_extract`s a row joined both branches of the page `SELECT` —
  `image_uris` and `face_image_uris[0]` for the `display` variant, folded in Rust by
  `image_uri::front_face_map` and fenced by `is_fetchable`. Re-measured 2026-08-29 the way the two
  figures above were: **release** build, through `run_search` itself, against a byte copy of the
  dev pair (`user.db` + `corpus.db` — **117 606 printings, 108 261 of them paper**), `limit: 50`,
  `offset: 0`, TCGplayer, medians of five after two warm-ups. Two binaries were built from one
  tree with the two `json_extract`s replaced by `NULL` in one of them, and **run alternately in a
  single session**, four rounds each, so whatever the desk is doing falls on both:

  | arrangement                                      | with the pictures | without  | delta           |
  | ------------------------------------------------ | ----------------- | -------- | --------------- |
  | uncollapsed browse                               | **28.7 ms**       | 28.4 ms  | +0.4 ms, +1.2 % |
  | collapsed browse                                 | **146.6 ms**      | 149.6 ms | −3.1 ms, −2.0 % |
  | collapsed + `playableOnly` — what the wall sends | **137.4 ms**      | 139.3 ms | −1.9 ms, −1.3 % |

  Medians over the 20 pooled samples per cell. **Two of the three deltas have the wrong sign**,
  and that is the whole reading: the difference is under the run-to-run spread — the eight round
  medians for the collapsed browse span **141.6–159.7 ms**, a band that straddles both variants —
  so no cost can be resolved out of it. The minima say the same (140.7 with against 142.5
  without), and they are the least load-contaminated statistic available. It is what the shape
  predicts: the two columns are read off a `cards` row the query is already holding, for the
  **50 rows the page produces**, while every figure in the collapsed column is dominated by the
  count walking to `TOTAL_CAP`. What the `NULL` variant does _not_ back out is the per-row
  `front_face_map` call, which still runs over two NULL columns — 50 map lookups a page, and not
  a thing a stopwatch can see either.

  **The 2026-08-11 pair — 25 ms / 145 ms — corroborates rather than decomposes**, which is the
  standard the bullet above it sets and it applies here too: a different machine-day and a
  different corpus (107 337 paper rows against today's 108 261), so it cannot carry a delta on
  its own. What it does say is that the with-pictures browse is still where that session left
  it, 146.6 ms against 145 ms, so the with-and-without pair is not being read against a corpus
  that has drifted somewhere else entirely.

  **To a reader, the pictures were free.** A collapsed browse was ~147 ms carrying them and ~150 ms
  without; the wall's own request ~137 ms either way. Those differences sat under the IPC hop
  and the paint that follow them. The 123 B a row bought the browser build a wall that could draw
  art at all, since `mtgimg://` is a Tauri protocol; that build was removed on 2026-09-27, and
  the field went with it the same day — the next bullet closes the record.

- **2026-08-31 doubled those two `json_extract`s to four, and the query cost was _not_
  re-measured.** `image_uri::LIST_VARIANTS` gained `art` beside `display`, because a deck cover,
  a folder card's member strip, both halves of the cover picker and the theory diff all draw the
  frameless crop and every one of them was a blank frame in the browser build — five surfaces, five
  readers, which is what that constant's doc asks for before a name goes on it. **The payload
  was re-measured** the same way the figure above was taken (debug, `run_search`, a byte copy of
  the dev pair, one collapsed 50-row page, `serde_json`): 23 196 B with no field → 29 346 B with
  `display` → **34 396 B with both, so +5 050 B, +17.2 %, 101 B a row**. The same run reproduces
  2026-08-29's four-variant figure exactly (+21 600 B, +93.1 %), which is what makes the two
  comparable.

  **Removed on 2026-09-27, with the browser build that was the field's only reader.** The desktop
  draws every picture through `mtgimg://` by printing id, so `imageUris` left every list DTO and
  `LIST_VARIANTS`, `ART_VARIANT` and `front_face_map` left `image_uri` with it; the share snapshot
  is the one list reader left, on a single `display` URL
  ([collection-sharing.md](collection-sharing.md)). Measured that day (node:sqlite, read-only,
  the dev `corpus.db`, 118 610 printings, 162 with no fetchable picture): the field —
  `,"imageUris":{"art":…,"display":…}` — averaged **223.7 B a row** over the corpus and
  **224.0 B** over both the reader's 277 collection entries and 699 deck cards, which is the
  page above to the byte: **34 396 B → 23 196 B, −32.6 %**.

  **The stopwatch half was a gap, and the removal closed it without a measurement.** A cost that
  could not be resolved at two columns was never going to resolve at four — the `json_extract`s
  read a `cards` row the query already held, for the 50 rows a page produces, under a count
  walking to `TOTAL_CAP` — and with all four gone from every read a page makes there is no longer
  a with-and-without pair to time.

  **One caveat, because it nearly became a fiction.** The first with-and-without pair taken this
  session read 28.4 / 146.6 against 61.4 / 318.9 — a 2× "regression" that reproduced on a second
  run. It was the machine: rebuilding the _with_ binary and running it again gave 57.7 / 276.7
  too. **Two builds measured minutes apart on this desk are not comparable to each other**, and
  the table above is four alternating pairs inside one quiet session for exactly that reason.

- **v9 widened `idx_cards_collapse` to carry `legal_mask`, `cmc` and `color_identity`, and a
  filtered collapsed browse went 505 ms → 41 ms for it.** Measured 2026-08-11 over the live
  corpus: 455–505 ms without the three columns against 22–47 ms with them, because without
  them the filter predicate knocks the group scan off the index and into per-row lookups. The
  cost is **+0.89 MB** and **4 ms** on the unfiltered browse, which the paragraph above is
  about.
- **That win exists only because `filters.rs` stopped parsing JSON, and the index alone made
  things _worse_.** With the widened index in place, the same format-filtered collapsed browse
  is **40.6 ms** through `legal_mask` and **591 ms** through `json_extract` — slightly worse
  than the 505 ms before widening, because a wider index is a larger thing to scan when the
  predicate cannot use it. An index and the query that reads it are one change; shipping the
  first without the second buys the whole cost and none of the benefit.
- **The collapsed shape is a `GROUP BY` step that also computes the representative's id, then
  a primary-key join back.** The whole pick is **one fixed-width sortable string per row fed
  to `max()`**, with `substr()` slicing the winning `id` back off the end — which is what
  makes the join `JOIN cards c ON c.id = g.rep`, a primary-key lookup. That shape is 108 ms
  against 767 ms for joining on the group key and matching the composite expression a second
  time, and against **2 486 ms** for the obvious `row_number() OVER (PARTITION BY …)`, which
  stays slow even with the index. (Measured 2026-08-11, release build, Windows, when the
  string was just `coalesce(released_at,'0000-00-00') || id`. The comparison is between
  _shapes_ and the shape has not changed; what the wider string below costs to build is
  measured per marketplace two bullets down.)
- **The representative is the cheapest printing of the card's _latest release date_** — since
  2026-08-14. Before that it was simply the newest printing, ties to the greatest `id`. Three
  keys over the printings that **matched the search**: `released_at` DESC (NULL coalesced to
  `'0000-00-00'`), then **price ASC at the reader's marketplace**, then `c.id` DESC. Each is
  one fixed-width segment of the `max()` string, and the price segment is written **inverted**:
  `max()` takes the _greatest_ string, so the cheapest price has to encode as the largest
  segment, and an unpriced printing encodes to the losing extreme so that a NULL loses to every
  priced printing instead of winning by default. `search::COLLAPSE_REP` is the one spelling,
  and the segment widths and the `substr` offset live there.
- **"The latest set" is resolved by price, not by set code, and that is the deliberate part.**
  Every candidate shares the card's latest release date, so every candidate sits in a set
  released on that date — and **2 503 of 37 556 paper groups have a latest date spanning more
  than one set**, so the case is common enough to decide on purpose. Where two sets tie, the
  cheapest printing across both wins. A `set_code DESC` tie-break was written, measured and
  **rejected**: promo sets are `p`-prefixed (`piko`, `pneo`, `pkhm`) and so sort _above_ their
  parent set, which handed a same-day tie to the promo printing — usually the dearer one.
  Icebreaker Kraken went `khm 63` **$0.36** → `pkhm 63p` **$0.88** under that variant, which is
  a rule called "cheapest" making the row more expensive.
- **The change moves 4 011 of 37 556 groups (10.7 %) and makes none of them dearer.**
  Measured 2026-08-14 on the live database (Windows, 116 703 cards, 37 556 paper oracle groups,
  TCGplayer prices). **0 of the 4 011 get a dearer representative** — a property of the key
  rather than a lucky sample, because every printing the old rule could have picked is still a
  candidate, so the one chosen is never more expensive than it. **163** go from an unpriced
  representative to a priced one, closing an em dash on a card that has a price. **1 155** of
  the changes cross a set boundary inside the same release date: `pfrf 143s` $2.59 →
  `frf 143` $0.35, `peld 185s` $0.82 → `eld 185` $0.34.
- **The pick is therefore marketplace-dependent — switching marketplace can change which
  printing represents a card.** That is consistent rather than surprising: a `SearchRequest`
  already carries a `marketplace` and the frontend already has it in the query key, and a
  collapsed row that offers the cheapest way to own the card has to mean cheapest _where the
  reader shops_. `COLLAPSE_REP` is a **function** of `sorting::printing_price_expr`'s output
  for that reason and not a constant any more. **Only `c.price_usd` is a column of
  `idx_cards_collapse`**, so the group step stays a covering scan at TCGplayer and pays row
  lookups (Cardmarket) or a correlated subquery into `marketplace_prices` (Card Kingdom, Mana
  Pool) at the other three — the same asymmetry `printing_price_expr` already carries for the
  price _column_, now owed by the _grouping_ as well.
- **What the third price evaluation costs, per marketplace.** The group step evaluated the
  price expression twice (`min`, `max`) and now evaluates it three times. Measured 2026-08-14
  against the same 563 MB database, timing the two-step collapsed query with **no filter** —
  the worst case there is, because every one of the 37 556 groups is built before the `LIMIT`:

  | Marketplace                                              | Old rule | New rule     |       |
  | -------------------------------------------------------- | -------- | ------------ | ----- |
  | TCGplayer — `c.price_usd`, in `idx_cards_collapse`       | 108 ms   | **127 ms**   | 1.18× |
  | Cardmarket — `c.price_eur`, row lookups                  | 548 ms   | **577 ms**   | 1.05× |
  | Card Kingdom / Mana Pool — `marketplace_prices` subquery | 891 ms   | **1 044 ms** | 1.17× |

  A **narrowed** browse — anything a reader actually types — is a wash: `name LIKE '%dragon%'`
  is 24 → 24 ms at TCGplayer and 27 → 28 ms at Card Kingdom. So the whole cost is the
  unfiltered browse's: **~19 ms** where the price expression is an indexed column, **~150 ms**
  where it is a correlated subquery. `EXPLAIN QUERY PLAN` still opens
  `SCAN c USING COVERING INDEX idx_cards_collapse`: the wider string did not cost the covering
  scan.

  **Provenance, and its limit.** Medians of old and new run **interleaved** (15 pairs
  unfiltered, 40 narrowed, 9 for the feed), because run-to-run drift on this machine is wider
  than the effect being measured — a first, non-interleaved pass had the narrowed browse
  getting _faster_, which it does not. Taken through Python's SQLite **3.40.1** against the
  app's own database file rather than through the crate, so these figures are comparable _to
  each other_ and not to a release-build number — the reason to trust the pair is that the old
  rule's 108 ms lands exactly on the release-build figure above. **The feed row is
  against 116 314 _synthetic_ `marketplace_prices` rows**, because no feed had ever been synced
  into this database: the row count is realistic, the prices are not, and only the timing is a
  fact. The ~900 ms the feed marketplaces already cost unfiltered is **pre-existing** and had
  never been measured before — `sorting::printing_price_expr` says so in as many words — and it
  dwarfs what this change added to it.

- **What the wishlist's cheapest-printing join costs.** The subquery that
  picks the printing an **any-printing** wish is drawn as used to order by `released_at DESC,
id ASC`, an indexed column; since 2026-08-26 it orders by the wish's own price expression first
  (`sorting::row_price_expr`, `ASC NULLS LAST`, with the old clause demoted to a tiebreak), so it is
  correlated on a **price** rather than on an index. See
  [wishlist-folders.md](wishlist-folders.md) for the rule and why the picture has to move with the
  price.

  **Measured 2026-08-26**, against the 116 843-card corpus copied into a worktree, through
  `node:sqlite` rather than the app — the statement is the subquery in isolation, warmed, over 200–300
  repetitions, so these are the _pick's_ cost and not a `wishlist_list` round trip. The comparison is
  against the clause it replaced (`released_at DESC, id ASC`), which is what the index answers.

  | Printings of the oracle card | Cheapest pick | Newest pick | Delta         |
  | ---------------------------- | ------------- | ----------- | ------------- |
  | 1                            | 0.006 ms      | 0.005 ms    | +0.001 ms     |
  | 5                            | 0.008 ms      | 0.006 ms    | +0.003 ms     |
  | 20                           | 0.020 ms      | 0.007 ms    | +0.013 ms     |
  | 51                           | 0.040 ms      | 0.014 ms    | +0.026 ms     |
  | 141                          | 0.098 ms      | 0.021 ms    | +0.077 ms     |
  | 949 (the corpus's worst)     | 5.108 ms      | 0.067 ms    | **+5.041 ms** |

  **The distribution is what makes those figures readable, and it is the reason the worst case is not
  the interesting one.** Across 38 626 oracle cards the mean is **3.02** printings, the **median is
  2**, and the 95th percentile is **8** — so a typical unpinned wish pays under 0.01 ms more than it
  did, and the 5 ms row is a **basic land** wished for by oracle card, where nine hundred printings
  are one card's reprints. A page of unpinned wishes for basic lands is the shape to watch: at
  `MAX_LIMIT` it is the only way this reaches a figure a reader could feel, and it is bounded by how
  many wishes name no printing rather than by the size of the corpus.

  Debug build, Windows. Nobody has run a Linux build of this repo, and the same measurement can
  differ by ~8× between debug and release — so read these as the shape of the cost, not as a budget.

  **Three things bound it before anything is measured.** `coalesce` short-circuits, so the subquery
  runs **once per _unpinned_ wish** and never for a pinned one — 0 of 88 wishes in the dev database
  name no printing. A page is at most `MAX_LIMIT` (500) rows. And the feed marketplaces probe
  `marketplace_prices` on its own `(marketplace, card_id, finish)` primary key, which is a
  `WITHOUT ROWID` PK lookup per candidate printing rather than a scan. The one place the page bound
  does **not** apply is `wishlist_folders::folder_summary`, which carries the same subquery over
  every wish in every folder.

  The figure has to come off the shipped window and is Task 14 of
  [the plan](../superpowers/plans/2026-08-26-card-chin-and-exact-prices.md). It is left blank on
  purpose: a prose-only edit routes to neither CI job, so a number written before it was measured
  would sit here unchallenged.

- **The group key is `coalesce(c.oracle_id, c.id)`, and the status subqueries must _not_ be.**
  `oracle_id` is nullable, so a bare `GROUP BY c.oracle_id` merges every null-oracle printing
  into one card — silently, with a printing count and price range spanning unrelated cards.
  Null-safety costs 69 ms and no live row needs it (0 of 116 590); it is spent because the
  failure is invisible. But `owned`/`wishlisted` probe **`c.oracle_id` on the joined
  representative row**: written against the group key instead they cost **1 514 ms** on the
  browse and **12 729 ms** on the rarity sort, because `coalesce(…)` is not indexable and all
  37 553 groups then re-scan `cards`. An _expression_ index does not rescue it either —
  SQLite scans one but will not treat it as covering (700 ms).
- **`bm25()` cannot be aggregated.** `min(bm25(…))`, the same expression in a subquery, and an
  ordinary CTE all fail with _"unable to use function bm25 in the requested context"_; only
  `WITH … AS MATERIALIZED` works, so that keyword is load-bearing syntax. FTS5's `rank` column
  _does_ aggregate and carries the table's default weights, which would silently discard this
  app's 10× name weighting. The CTE is built **only for ranked searches** — wrapping an
  unranked browse in a `MATERIALIZED` CTE would materialise all 107 k paper rows.
- Collapsed, `set`/`rarity`/`type` are the **representative's** columns, so the group step
  gives up its `LIMIT` and the sort runs after the join; name, price and — since 2026-08-20 —
  `manaValue` and `released` are answered inside the grouping. **But the grouping answers only
  _which_ groups reach the page, never the order they arrive in** — the outer join carries its
  own `ORDER BY`, and unless that restates the sort the page comes back in name order. It did
  not restate it until 2026-08-20, and the older wording here ("name and price are answered by
  the grouping itself") read as though it did: **right rows, wrong order**, on every collapsed
  search the group step answered but name-ascending. Reproduced against the live database
  2026-08-20 — price DESC returned the ten dearest groups listed alphabetically, and name DESC
  the Z-end of the corpus presented ascending. The mechanism stands; **its numbers are
  superseded and must not be quoted** — the 670 ms unfiltered figure by the end-to-end table
  above (collapsed `set` 524.2 ms, `rarity` 489.7 ms), and "88 ms with any text" by the
  breadth bullet above, which is the finding that a text filter's help scales with how far it
  narrowed (4.4 ms on `bolt`, 69–78 ms on `dragon`, 2.1–2.4 s on `a`). One mid-breadth term is
  not "any text".
- **Art series outrank the card they depict, and collapse does not fix it.**
  `Lightning Bolt // Lightning Bolt` (`astx 76s`, `layout='art_series'`) held the phrase twice
  in its name field and bm25 rewarded it; art series carry their own `oracle_id`, so grouping
  leaves them as their own rows. One `CASE` term at the front of the **relevance fallback
  only** fixes it at 0.2 ms — a ranking nudge, never a filter, and an explicit sort is left
  exactly as the reader asked for it. `min()` over that term is exact because no oracle group
  mixes the two kinds: 3 610 groups are represented by an art or token row and **0** of them
  also contains a real printing.
- **The default browse used to be a full table scan, and one `DESC` was why.** (Superseded as
  a _number_ — it was the 277 ms above, and `idx_cards_collapse` has since taken the
  uncollapsed browse to 27.4 ms — but the mechanism is unchanged and still decides the sort.)
  `ORDER_NAME`
  is `c.name ASC, c.released_at DESC` — `idx_cards_name` can satisfy a leading `c.name` and
  block-sort **one** trailing term within each group of identically-named printings, and with
  two it gives up and sorts all 107 k rows through a temp b-tree. Measured against
  `c.name ASC, c.id ASC`, which is what the Name column's own header sends: **0.1 ms, using
  the index**. The `released_at` term is kept deliberately — dropping it changes which
  printing of a card the browse opens on, which is a product decision and not a performance
  one — and `search::tests::the_default_browse_puts_the_newest_printing_of_a_name_first`
  pins the behaviour it buys.
- The page query keeps its flat shape. The two correlated status subqueries
  (`owned_quantity`, `wishlisted`) do run once per _matching_ row under an unindexed sort,
  but that is only ~35 ms of it (313 ms full vs 280 ms lean) — and the two-step form that
  would avoid them **does not preserve the sort's order**: `row_number() OVER ()` numbers
  rows before the `ORDER BY`, measured rather than read.
- The ingest **commits every 2 000 rows and releases the write connection between batches**,
  so a collection edit during a sync waits one batch, not one sync. `ingest_gz` takes
  `&Mutex<Connection>` for exactly that reason. **Measured mid-ingest: 10 `collection_add`
  calls, 4–7 ms each, 0 `BUSY` refusals.** A killed ingest therefore leaves a _committed_
  `cards_staging`; `prepare_database` drops it at the next launch, because the ETag that
  would short-circuit the next check is written only after a _successful_ ingest.
- `cards.raw` is a **gzip BLOB** from schema v3 (the column is still _declared_ `TEXT` — v1
  is frozen — and SQLite's TEXT affinity leaves a BLOB alone). `json_extract` over it is a
  hard error, not a NULL: read it with `CAST(raw AS BLOB)` and `card_row::raw_json`.
  Nothing reads it at runtime; `artist` has had a column since v3. The v3 migration does
  **not** rewrite existing rows — the corpus converts on the next sync's swap.
- **v13 adds one column — `decks.separate_x_group INTEGER NOT NULL DEFAULT 0`,
  whether a deck gathers its `{X}` spells under a heading of their own. Per **deck** and not a
  preference, for `theory_enabled`'s reason: it says how _this_ list is read, so a copy must read
  the same way and a second deck must be free to disagree; a global setting would have made
  opening one deck change the shape of every other. **The `DEFAULT` is the whole of the upgrade's
  promise** — `ALTER TABLE … ADD COLUMN` fills every existing row, so a user who has never heard
  of the switch opens their decks and finds them grouped exactly as they left them, and there is
  no backfill because there is nothing to compute. Nullable would have been three states for a
  two-state switch and a `coalesce` at every read site. It touches `cards` not at all, so it takes
  the same free pass v8, v9, v11 and v12 take below: it neither needs the `CARDS_INDEXES` replay
  nor takes it over, and no `cards_fts` rebuild is owed. **It was written as v12 and renumbered
  to v13 on the merge** — main's view-state step claimed the same number the same day — which
  is the ordinary weather of this ladder rather than an accident; v10's paragraph below is the
  standing warning. What the column _means_ is [decks-storage.md](decks-storage.md); nothing
  about the grouping it controls is in Rust.
  v12 adds three columns to `decks` — `last_variant`, `last_group_by` and
  `last_sort_by`, all `TEXT NOT NULL` with defaults `live`, `category` and `alphabetical` — so
  the deck editor reopens on whatever the reader was last looking at, per deck. Like v8, v9 and
  v11 it touches `cards` not at all, so it neither needs the `CARDS_INDEXES` replay nor takes it
  over, and it owes no `cards_fts` rebuild. None of the three is constrained in SQL — **and not because
  `ALTER TABLE … ADD COLUMN` cannot add a CHECK**, which is what this said until 2026-08-17 and
  is false (v19's `deck_cards.finish` adds one and it is enforced). The fence sits where the
  vocabulary is owned:
  `last_variant` against `schema::DECK_VARIANTS` in Rust, the other two narrowed in TypeScript on
  read — [decks-storage.md](decks-storage.md) has the reasoning.
  v11 adds `marketplace_prices` (`marketplace, card_id, finish, price`,
  `PRIMARY KEY (marketplace, card_id, finish)`, `WITHOUT ROWID`) and `marketplace_feed_meta`
  (`marketplace, fetched_at, feed_built_at, row_count`) for the Card Kingdom and Mana Pool
  price feeds. **They are tables and not `cards` columns because `swap_staging` drops `cards`
  on every sync**, and re-downloading 112 MiB of feed to restore a price column is not a
  recovery plan; `card_id` is a _soft_ reference with **no foreign key**, since a feed and the
  corpus are collected on different days and a price for a printing this database has never
  seen is the expected case. The step touches `cards` not at all, so — like v8 and v9 — it
  neither needs the `CARDS_INDEXES` replay nor takes it over, and it owes no `cards_fts`
  rebuild. See
  [the price-feed spec](../superpowers/specs/2026-08-12-marketplace-price-feeds-design.md).
  v10 adds `cards.legal_mask`, backfills it, and widens
  `idx_cards_collapse` to carry the filter columns. **Our step sits _below_ main's v8 and v9
  in the ladder deliberately** — it has now been renumbered **twice**, from v8 when main's
  deck-category step landed and from v9 when main's error log did, and each time it had to
  move _down_ the file as well as up in number. `migrate` reads `user_version` **once** and
  then walks every block above it, so a higher-numbered block placed above a lower one commits
  its version and then has the lower block write back over it. Position in the file is the
  order of execution; the number is only the gate. **Expect a third renumber**, and treat
  "renumber, then move to the bottom, then re-point the fixtures" as one operation.
  v9 adds `error_log` — see [scryfall.md](scryfall.md). v8 replaced `deck_cards.zone` with a
  user-owned category and added the deck's four new tables —
  [decks-storage.md](decks-storage.md) describes it.
  v7 is the collapse index's version and has **no statements of its own**: `CARDS_INDEXES`
  describes the table _at head_ and now names `legal_mask` and `illustration_id`, so **only the
  newest step may create from that list**, and every step below the current holder creates no
  index at all. Every statement in it is `IF NOT EXISTS`, which is what makes that replay "bring
  the index list up to date" rather than a rebuild — but a step that _changes_ a definition must
  `DROP` it first, or the
  widening is a silent no-op on exactly the machines that need it. (v6 added `app_meta`; the
  paragraph below describes v5.)
- **`app_meta`'s census is `grep -rn 'get_app_meta\|set_app_meta' apps/desktop/src-tauri/src`, not a list
  here** — a total written down in prose is a fact about a tree, and every open branch has a
  different one. Grep the _calls_ rather than the `K_*` constants: `maintenance.rs` names two of
  those and both are `sync_meta` keys. What is worth knowing without grepping is the split: most
  of these rows are a reader's _choice_ (`marketplace`, `printing_group_by`, `nav_collapsed`,
  `card_zoom`, `list_view`, `search_open`, `shelf_folds`, `hidden_stacks`, `deck_search_width`), one is a _memory_ of what they last
  did (`last_deck_format`), and the rest are the app's own bookkeeping (the update check's three,
  `scryfall_penalty_until`). **None of them belongs in `sync_meta`** — a row in that one the sync
  did not write makes every later timing claim a fiction.
  **`flatten` was on that first list until 2026-09-26**, when folder shelves deleted the Flatten
  switch, its `flatten.rs` module and both commands. Nothing reads or writes the row now and no
  rung deletes it — the same standing as `deck_search_open` below. **`shelf_folds` is the row that
  arrived in the same change**: `shelffolds.rs`, one JSON object per page of folder id → folded,
  holding only the shelves a reader moved off their default
  ([collection-folders.md](collection-folders.md#shelves-2026-09-26)).
  **`search_open` replaced `deck_search_open` on 2026-09-07 and no rung was spent on it**, which
  is the shape to copy the next time a one-surface preference grows a second surface. It is a JSON
  object of section → bool (`{"deck":true,"collection":false}`), `searchopen.rs`, and it exists
  because the collection and the wishlist each grew a docked search column of their own: three
  rows, six commands and three query keys for one fact, against one keyed map — which is what
  `zoom` and `listview` already are (and `flatten` was, until 2026-09-26; `shelf_folds` is the
  same shape one level deeper). **The old row is carried across by the read rather
  than by a migration.** `searchopen::stored` falls back to `deck_search_open` when the map has no
  `deck` entry, and **the bridge decays on its own**: nothing writes the legacy row again, so the
  first press stores the map and the fallback is only ever consulted for a reader who has not
  pressed a chevron since upgrading. The dead row is left where it is — the one precedent for
  deleting an orphaned `app_meta` key (v25's `deck_driven_collection`, below) was a passenger on a
  rung already doing structural work, and a standalone `DELETE FROM app_meta` rung has no
  precedent here. A key in a table that has existed since v6 is a preference that cannot fail a
  launch, which is the whole reason `SCHEMA_VERSION` did not move.
  **`deck_driven_collection` was orphaned from the day its setting was removed and stayed
  orphaned through v24** — the row sat unread on every database that had one. v24 was expected to
  delete it and deliberately did not: that rung creates the collection's folders and files
  nothing, and deleting the key in the rung that also had to keep the allocator working would have
  been its only statement that was not about folders. **v25 sweeps it**, in the same
  `execute_batch` that drops `deck_allocations` and `decks.is_built`, because that rung is what
  answers the question the switch was asking — the decks _are_ where the cards are now.
- **Corpus schema 10 is Scryfall's rulings** (2026-11-25, project D of the MCP improvements,
  [the design](../superpowers/specs/2026-11-25-mcp-rulings-design.md)): `rulings` (`oracle_id`,
  `seq`, `source`, `published_at`, `comment`; `WITHOUT ROWID`, primary key `(oracle_id, seq)` and
  no other index) and the one-row `ruling_meta` watermark (`etag`, `updated_at`, `ingested_at`,
  `checked_at`, `ruling_count`, `card_count`) — `oracle_tag_meta`'s shape and its
  `checked_at`/`ingested_at` split. **The rung asks `sqlite_master` for the two names** where the
  column rungs ask `PRAGMA table_info`, fires when either is missing, and runs the same
  `CREATE TABLE IF NOT EXISTS` literal the v0 build runs (`RULING_TABLES_SQL`), so a built corpus
  and a climbed one store one text; nothing is backfilled, and a corpus with no `ruling_meta` row
  is a feed never fetched, so the next launch fetches it. `grimoire_core::rulings` is the feed:
  the desktop alone spawns it at launch (the owner's decision — its one reader is the local MCP
  server), weekly, through the one Scryfall client; a push sink stages the file into
  `rulings_staging` 2 000 rows to a transaction, drops a ruling the file repeats word for word for
  one card, keeps the file's order as `seq` (which is date order), refuses a file with no rulings or
  more bad lines than good, and swaps by rename with the watermark in one transaction. Measured
  2026-11-25 over that day's file: 5 508 481 bytes gzipped, 80 928 rulings over 20 387 oracle ids
  (median 3 a card, most 32), 43 exact repeats, 22.4 MB stored and 0.03 ms for one card's rulings.
  `oracle_id` is a soft reference, like every other reference to `cards`.
- **The single-file ladder is frozen at v26**, and `schema::LEGACY_SINGLE_FILE_VERSION` is the
  answer; schema 27 splits the file in two and the halves number themselves separately
  (`USER_SCHEMA_VERSION` on the reader's file — this page stops spelling out which number two
  sentences from here, and says why — `CORPUS_SCHEMA_VERSION` on the rebuildable one, which stood
  at **1** from the split until it grew its first rung on 2026-09-08: **corpus schema
  2**, four prose columns on `combos`, described in
  [commander-brackets.md](commander-brackets.md). (That sentence said "first and only" and five
  more have landed since, all gated on the table's _shape_ for the reason
  `schema::migrate_corpus` gives: **corpus schema 3** is `cards.produced_mana` (2026-09-10),
  **corpus schema 4** is `sets.printed_size` (2026-09-15), Scryfall's printed-run denominator,
  written only by the `/sets` fetch — which `sync::sets_need_fetch` now also asks for when the
  table holds rows and not one size, so the column fills at the next sync rather than at the next
  bulk rotation — **corpus schema 5** is `cards.type_mask` (2026-09-22), the rung with its
  own paragraph below, **corpus schema 6** is `cards.keywords` (2026-09-22), and **corpus
  schema 7** is `format_specs.validates` with the `unspecified` row it exists for (2026-10-11),
  described in [decks-storage.md](decks-storage.md), and **corpus schema 8** is
  `cards.print_facts` with `sets.block_code`/`sets.block` (2026-10-11, issue #909), the facts the
  search box's `ft:`, `wm:`, `loy:`, `frame:`, `stamp:`, `b:` and a dozen `is:` values read —
  described in [search-syntax.md](search-syntax.md), and **corpus schema 9** is `combos.requires`
  (2026-11-24), the feed's template names, which widens the combo-shape probe so schema 2's
  rebuild fires again — described in [commander-brackets.md](commander-brackets.md), and **corpus
  schema 10** is the rulings feed's `rulings` and `ruling_meta` (2026-11-25), the first corpus rung
  that adds tables rather than columns — the bullet below, and **corpus schema 11** is
  `cards.game_changer_category` (2026-12-22, issue #1800), which group of the Game Changers list a
  card is in, backfilled from each row's stored JSON — described in
  [commander-brackets.md](commander-brackets.md).) This page names that rung rather than parking
  the head number beside it, for the reason the next two sentences give about the other half of
  the pair — and note the two scales are **deliberately incomparable**, so nothing may subtract
  one from the other: a user version says what has been done to rows that exist nowhere else, a
  corpus version says whether this file's shape is what the build expects, and only the corpus
  one is allowed to give up and rebuild.) This
  line read **v18** for two
  whole rungs, because a prose-only edit routes to neither CI job and nothing goes red when a
  ladder entry rots. **It then read 30 for two more**, through v31 and v32, and so did
  `apps/desktop/src-tauri/CLAUDE.md`'s copy of the same pair — the identical failure, twice over, on the one
  number in this file that a single `grep USER_SCHEMA_VERSION crates/grimoire-core/src/schema.rs`
  answers (`apps/desktop/src-tauri/src/schema.rs` until the file moved on 2026-10-02).
  **It then read 33 for three more after that**, through v34, v35 and v36 — this time in this file
  alone, since `apps/desktop/src-tauri/CLAUDE.md`'s own copy stayed only one rung behind, at 34, until this
  pass corrected both. Three drifts now on the one number a `grep` settles, which is why this
  page stops writing one down here at all rather than opening a fourth. **v37 then landed the
  same day as v36 and had to be renumbered twice on its way in**, which is the same lesson from
  the other end: the number is not stable enough to write down even while you are writing it. Read it off the
  constant; v30 and v31 have no paragraph of their own below, and
  `USER_SCHEMA_VERSION`'s own doc comment is where every rung from 27 to head is described in
  one place, one sentence each.
  **v28 is the first rung above the split, and it is what turned `migrate_user` from a version
  check into a ladder.** It creates pairing's three tables — `sync_identity`, `sync_group`,
  `sync_devices` — and mints nothing: an upgrading machine gets the tables and no identity,
  because a migration that handed every reader a keypair could not report what it had done.
  Two things a rung here owes that a rung on the frozen ladder does not: a line in
  `USER_SCHEMA_SQL`, which is what a converted or fresh file is built from and never climbs
  anything, held to the rung by
  `the_user_schema_is_byte_identical_to_what_the_ladder_builds`; and a thought about
  `split::extract_user_file`, which copies the user tables out of a pre-27 `mtg.db` and now
  **skips one the legacy file never had**. That could not happen before v28 — the frozen
  ladder and the head shape were the same fifteen tables — and left alone it would have
  failed every upgrade from a pre-27 folder with `cannot split: 'sync_identity' has no
columns in common`. The whole record is [sync.md](sync.md).
  **v29 is sync's own rung and it is the widest one on either ladder.** It adds `sync_uid` with a
  unique index to **the eleven tables that were on the census then** — this line said "all twelve"
  until 2026-09-07 and was wrong in both directions, since the rung's own `ALTER TABLE`s are
  eleven (spelled out below) and the census is **seventeen** now: `device_names` joined
  at v31, `deck_tokens` at v37, `deck_notes` and `deck_note_cards` at v43, `sticky_notes` at
  v46 and `deck_token_printings` at v52, and each carries
  the column in its own `CREATE TABLE` rather than through this rung. It also adds `needs_review` to the three folder tables,
  the op log (`sync_ops`, `sync_clock`, `sync_state`, `sync_peers`), and it **rebuilds
  `error_log`** so `source` can be `'relay'` — that vocabulary is inside a `CHECK` and SQLite
  has no `ALTER — CHECK`. The user side is **twenty-two tables and thirty-six indexes**
  afterwards, up from eighteen and twenty-three. Three things about it are worth carrying:
  `ALTER TABLE — ADD COLUMN` refuses a non-constant `DEFAULT` (verified on SQLite 3.53.0:
  `Cannot add a column with non-constant default`), so the uid is a nullable column plus an
  `UPDATE` — a `CREATE TABLE` would take the default, and using it would make an upgraded file
  a different shape from a fresh one; the rung **spells its eleven `ALTER TABLE`s out** rather
  than reading `SYNCED_TABLES`, because a step that read the constant would try to alter a
  twelfth table on every database that climbs through it after v30 adds one; and minting a uid
  takes **three** sites, not one — the rung for an upgraded file, `schema::mint_missing_uids`
  inside `split::extract_user_file` for a converted one, and `USER_SEED_SQL` for a fresh one.
  Measured on a copy of the real database: **14.35 ms** over 1 069 synced rows (debug).
  **v32 is the first rung on either ladder that changes no shape at all**, and everything odd
  about it follows from that. It is one statement —
  `UPDATE decks SET cover_kind = 'card_art' WHERE cover_kind = 'custom'` — landed 2026-08-31 with
  the removal of the reader-picked deck cover, so that the word no writer in the crate spells any
  more is also not sitting in anybody's rows. **It owes no line in `USER_SCHEMA_SQL`**, which is
  the first exception to the rule v28's paragraph states above: that literal describes a
  _shape_, and
  `the_user_schema_is_byte_identical_to_what_the_ladder_builds` compares shapes, so a rung that
  only moves values has nothing to add to it and nothing for that fence to catch. Nothing is
  FTS-indexed, no `cards` rowid is renumbered, no index is rebuilt, and there is no rewind
  constant beside it because a v31 and a v32 database _are_ the same schema.
  **Three things about it are worth carrying.** First, the `CHECK` still names `'custom'` and
  `decks.cover_image_path` is still a column: SQLite has no `ALTER … CHECK`, so narrowing the
  vocabulary is a whole-table rebuild — v29's `error_log` is what one costs — and
  `cover_image_path` is on `sync_engine::capture`'s `decks` `Spec`, so dropping it changes what
  this device puts on the wire as well as what the file holds. Both go together in a later rung,
  which **must repeat this `UPDATE` rather than assume this one ran**, since a database
  `split::convert` built never climbed this one. Second, **it is the first rung to `UPDATE` a
  _captured_ column with the capture triggers live**, and the resulting sync traffic is the
  wanted behaviour rather than a side effect to suppress: the triggers are persistent, so on any
  machine that has launched before they are already in the file, each flipped deck writes one
  `put` carrying `cover_kind`, and a peer still on the old build is moved to the state it was
  going to reach anyway. An unpaired device records nothing — the trigger's cross join against
  `sync_group` produces no row. Third, **a file `split::convert` built never climbs this rung**,
  which is left open on purpose rather than missed: that path stamps `USER_SCHEMA_VERSION`
  directly, the same hole `mint_missing_uids` and the clock repair were each written to close —
  but a leftover `'custom'` is **already a supported state**, because it is exactly what a peer
  on an older rung pushes over sync, so `deck.rs` has to tolerate one whatever this rung does. It
  reads such a row as card art and repairs it the next time the reader picks a cover. There is
  nothing here for a repair to protect that is not protected one module over.
  ⚠️ **And the thing that rung _could_ have done and did not: taking a field off a `Spec` is safe
  in both directions, which is written nowhere else.** The plan for v32 first claimed the
  opposite — that there was no unknown-field handling and a removal was therefore an unbudgeted
  wire risk — and it was checked rather than assumed. `apply::updates` and `apply::creations`
  both iterate **`spec.fields`, the _local_ spec**, and look each name up with `.get` on the
  incoming op: a field an op carries that this device's spec does not name is never read, and a
  field the spec names that the op omits is skipped by the same `get`. `merge::fold` folds a
  `BTreeMap` with no spec reference at all. What has no fence is the _census_ —
  `capture::tests::every_column_a_spec_names_exists_on_its_table` runs one direction only
  (spec ⊆ table) and would not have caught a removal either way. **So the reason
  `cover_image_path` stays on the `decks` spec is not danger.** It is that removing it buys one
  dead key out of a deck op that is sent regardless, which is not worth a second change to the
  sync surface in the week the relay work is moving.
  **v33 is the deck label's rename, and it is the only rung on either ladder that changes nothing
  but names.** `deck_tags` becomes `deck_labels` and `deck_cards.tag_id` becomes `label_id` — two
  `ALTER TABLE … RENAME`s — both of that table's indexes come down and go back up under the new
  names (SQLite has no `ALTER INDEX`), and `deck_audit`'s `kind` vocabulary and the `payload` key
  those rows carry move from `tag` to `label` with them. No behaviour moves; what moves is that
  "tag" in this app now means Scryfall's taxonomy and nothing else. **Five things about it are
  worth carrying.**
  First, **`ALTER TABLE … RENAME TO` rewrites `deck_cards`' `REFERENCES` clause whatever
  `PRAGMA foreign_keys` says.** The documented rule reads as though the rewrite were conditional
  on that pragma; driven on the bundled build (SQLite 3.53 — `node:sqlite` 3.53.0 against
  `libsqlite3-sys` 0.38.1's 3.53.2, 2026-09-03) it is not, and ON and OFF leave byte-identical
  `sqlite_master`. That is worth knowing rather than assuming, because the app always runs the
  pragma ON (`db::open_write`) while every ladder test in `schema.rs` walks over a bare
  `Connection::open_in_memory`, which is OFF — a rewrite that happened on only one of the two
  would be a dangling foreign key no test could ever see.
  Second, **the six capture triggers come off first.** `sync_engine::capture` writes persistent
  `CREATE TRIGGER`s, and `ALTER TABLE` rewrites a trigger the way it rewrites a reference — so
  `sync_ins_deck_tags` would survive as a second, older trigger firing on `deck_labels` beside the
  `sync_ins_deck_labels` that `capture::install` then creates, and every insert would emit two
  ops. Dropping them costs nothing: `prepare_database` calls `install` immediately afterwards,
  so the gap is shut before anything can write.
  Third, **`deck_audit` is a full rebuild**, v29's `error_log` argument exactly — `kind` sits
  inside a CHECK and SQLite has no `ALTER … CHECK`. The rows are rewritten on the way across, and
  the payload key moves through **`json_insert` then `json_remove` rather than a text
  substitution**, because the value beside that key is a label _name_ the reader typed and a
  reader who called a label `tag` must not have their own history rewritten. `"tag": null` — a
  card that had its label taken off — is a value rather than an absence, so the guard is
  `json_type(…) IS NOT NULL` and never the value itself.
  Fourth, **the trap is `deck_undo`, and it is `globalise_tags`' trap one table over.**
  `deck_undo.audit_id` CASCADEs off `deck_audit`, so that rebuild's `DROP TABLE` would silently
  empty the undo stack on every real launch while leaving it intact in every test — the worst
  shape a bug can have. Unlike v21 there is nothing here that _invalidates_ a step: audit ids come
  across unchanged and no label id moves, so losing them would be gratuitous. They are held by
  hand across the drop, and `deck_undo` is emptied explicitly first so that the two pragma
  settings arrive at the same state rather than at one duplicate-key failure.
  Fifth, **a rename cannot touch a comment**, so the stored DDL keeps the words the rungs that
  wrote it used: `deck_cards` still says _"deleting a tag must never delete a card"_ and
  `deck_labels` still says _"see `tag_name_key`"_. `USER_SCHEMA_SQL` wears both, for the same
  reason it wears the quotes — it is byte-compared against what the ladder builds.
  **`UNDO_V33` is the newest rewind on the user ladder and every fixture chain below now starts
  with it**, which v32 was exempt from and this rung is not: `ALTER TABLE deck_tags RENAME TO
deck_labels` against a database that already has `deck_labels` is `no such table`, so a fixture
  that skipped the line would not quietly test nothing — it would take the whole chain down with
  an error about a table the test is not about. The rewind rebuilds `deck_audit` narrow again for
  `UNDO_V29`'s reason, since a fixture below v33 that kept the widened CHECK would accept a
  `'label'` row while claiming to be a version that never had one.
  **On the wire this rename is a version boundary**, and [sync.md](sync.md) carries what it costs:
  the table name is what an op is addressed by, so a device on this build and one still on v32 do
  not exchange label rows until both have updated.
  **v34 adds `collection_folders.locked` and is a shape rung again**, so it owes the two things
  v32 was the first to owe neither of: a line in `USER_SCHEMA_SQL` and an `UNDO_V34` beside it.
  One statement — `ALTER TABLE collection_folders ADD COLUMN locked INTEGER NOT NULL DEFAULT 0`
  — landed 2026-09-03 for [issue #365](https://github.com/Msgaihede/mtg-grimoire/issues/365).
  **`NOT NULL DEFAULT 0` is what makes the upgrade invisible**, v24's third trap answered the
  same way round: every folder that already exists is unlocked, which is the state it was in,
  so the unset value is not a lie a `DEFAULT` is telling — it is the answer. No index, so the
  `sqlite_master` count v33 left behind does not move. It is on
  `sync_engine::capture`'s `collection_folders` `Spec` as a plain field, which makes it
  last-writer-wins per field and needs no `apply::META` entry — it is in no grain, is no
  counter and is not the tree column. The lock's whole design is
  [collection-folders.md](collection-folders.md).
  **It was written as v33 and renumbered on the way in**, which is the ladder's own rule
  working rather than an accident worth hiding: the rung above took 33 while this branch was
  open, and the number belongs to whoever lands first.
  **v35 widens `collection_entries.condition` to a sixth value and makes it the column's
  `DEFAULT`.** `NONE` is _not set_ — the grade that says nobody assessed the copy — landed
  2026-09-07 for [issue #361](https://github.com/Msgaihede/mtg-grimoire/issues/361), and it is a
  shape rung, so it owes the `USER_SCHEMA_SQL` line and the `UNDO_V35` that v34 owed before it.
  **It is a table rebuild, and a CHECK is the whole reason**: SQLite cannot alter one, so the
  rung builds `collection_entries_v35`, copies all 27 columns **including `id`**, drops, renames
  and replays all five indexes as frozen literals — the v8 `deck_cards` shape, and the user
  ladder's third rebuild after v29's `error_log` and v33's `deck_audit`.
  **A sentinel string rather than a nullable column, and the grain is why.** `condition` is
  `idx_collection_grain`'s third term and SQLite counts two NULLs as **distinct** in a unique
  index, so a nullable one would make every ungraded add a brand-new row rather than folding onto
  the row already there — a reader pressing `+` four times would end with four rows of one copy.
  Reproduced against real SQLite while the rung was being written: four ungraded adds under a
  nullable column give four rows, under the sentinel one. It costs the fold, the reconcile and the
  sync no special case at all, and it sorts **last** (`COLLECTION_SORTS` runs `NM 0 … DMG 4,
NONE 5`) while every picker lists it **first** — two orders, neither derived from the other,
  because a sorted column is the scale read as a scale and a dropdown is a default read first.
  **No existing row is rewritten.** A database full of `NM` stays full of `NM`: nothing can tell
  which of those grades a reader assessed and which the app chose for them before this rung
  existed.
  **It is the first user rung to change `USER_SCHEMA_SQL`'s _shape_ for a table rather than only
  adding to it**, and both halves were forced by
  `the_user_schema_is_byte_identical_to_what_the_ladder_builds` rather than chosen.
  `ALTER TABLE … RENAME TO` **quotes the stored name** (measured on SQLite 3.53.0), so
  `collection_entries` joins `deck_cards`/`deck_labels`/`deck_audit`/`error_log` in wearing quotes
  there; and the rebuild erases the ALTER artefact tail that v24 and v28 left behind
  (`… updated_at INTEGER NOT NULL\n, folder_id INTEGER …, sync_uid TEXT);`), which becomes
  ordinary column lines. `IF NOT EXISTS` is stripped from stored SQL, which is why the head
  literal's index text has never carried it and the rung's does not either — the `DROP TABLE`
  takes all five indexes, so there is nothing to guard against.
  **The rebuild emits no sync ops**, which is the answer to the obvious worry about a table that
  is dropped and refilled: `DROP TABLE` takes `sync_ins/upd/del_collection_entries` with it,
  `prepare_database` calls `capture::install` on the very next line, and the copy lands in a table
  that has no triggers on it while it is being written. SQLite's implicit `DELETE FROM` under
  `foreign_keys=ON` fires none either. Nothing points an enforced foreign key at
  `collection_entries` at head — `deck_allocations` went at v25 — so the `foreign_keys` pragma
  cannot make this rung behave two ways.
  **`UNDO_V35` maps rather than deletes, and it runs third** — behind `UNDO_V38` and `UNDO_V37`, ahead of
  everything else. It read "and it runs first" for as long as v35 was head, which **the theory
  rung made false the same day**; every chain is `{UNDO_V38} {UNDO_V37} {UNDO_V35} {UNDO_V34} …` — **with no
  `UNDO_V36` in it, because v36 writes no shape** — and was right throughout,
  because a chain is code and this sentence is not. The rewind carries an ungraded row
  back as `'NM'`, which is precisely what the old `DEFAULT` would have recorded for the same
  press, because no rewind on either ladder may lose one of the reader's cards. It **can** collide
  on the grain where one printing is held at both `NONE` and `NM`, and the closing
  `CREATE UNIQUE INDEX` is where that fails loudly rather than quietly; no fixture seeds such a
  pair. **What is load-bearing is the rung it must precede rather than the place it holds in the
  list**: `UNDO_V29` does
  `ALTER TABLE collection_entries DROP COLUMN sync_uid`, and `DROP COLUMN` refuses a column an
  index names — so `UNDO_V35` has to have put `idx_collection_entries_uid` back before `UNDO_V29`
  comes to take it away. `UNDO_V38` above it changes nothing there — it drops two `decks` columns
  and names no index at all.
  **Two prose chains in `schema.rs` were already stale before this branch opened** and were
  corrected while the rung was being written: `UNDO_V33` still called itself "the newest rewind on
  the user ladder", which `UNDO_V34` had already made false, and
  `migrate_the_real_database_to_v29` enumerated `UNDO_V33/31/30/29` with `UNDO_V34` missing.
  Neither could go red — a prose-only edit routes to neither CI job — which is this file's own
  recurring lesson arriving inside the crate rather than in a document.
  **On the wire this is a version boundary of the quiet kind.** Nothing gates sync on
  `USER_SCHEMA_VERSION`, so a v35 device pushing a `NONE` row at a device still on v34 lands
  against that device's narrower CHECK. That is true of every shape rung this repo has shipped —
  v34's `collection_folders.locked` has exactly the same property — and it is not v35's to fix;
  it is written down here so the next person meets it in a document rather than in a failure.
  **Driven on a real v34 database, 2026-09-07, debug `tauri dev`** — a copy of the main
  checkout's own `user.db`, because a worktree is a fresh install and can never show an upgrade
  bug. Before: `user_version` **34**, **275** rows over **330** copies, every one of them `NM`,
  no `purchase_price` anywhere, ids **1–275**, the five-value CHECK. After the app opened it
  once: `user_version` **35**, the CHECK reading `('NONE','NM','LP','MP','HP','DMG')`, and
  **all 275 rows still `NM`** at the same ids with all five indexes back. That is the whole of
  what the rung promises — a widened constraint and nothing rewritten — measured rather than
  argued. The rebuild is fast enough not to be worth a figure: the window was up and drawing the
  collection within the ordinary start-up.
  **The one trap in taking that measurement is reading too early.** Probed 8 s after
  `mtg-grimoire.exe` appeared in the process list, the file still said **34** — the process
  exists well before `prepare_database` has opened the user half, and `user.db-wal` was still
  0 bytes. A single probe at that moment reads exactly like a rung that never ran. Wait for the
  window to draw, then probe; and note that a read-only `node:sqlite` open **creates the `-shm`
  file itself**, so a fresh `-shm` timestamp is not evidence the app has touched anything.
  **v36 is the only rung on either ladder that moves the reader's physical card records between
  folders, and everything worth carrying about it follows from that one fact.** Every other rung
  changes shape, renames, or backfills a column with a computed value; this one, landed
  2026-09-07, sweeps every `collection_folders` row with `kind = 'deck'` and moves whatever copy
  no **live** `deck_cards` row claims at `(card_id, finish)` into `Recently removed` — the
  one-time pass that brings a file the v25 conversion filed by matching the old allocator's
  claims **across** printings under the exact-printing rule `deck::owned_by_printing` now reads
  by (`owned_by_oracle` before that day). **They land in `Recently removed` and not at the
  root, and that is chosen rather than convenient**: it is ranked second in `deck_pull.rs`'s
  `CANDIDATE_SQL`, after the root and before the reader's own folders, so the first press of the
  new `Import missing cards from collection…` button offers every one of them straight back for
  the lines that genuinely match, and the lines that do not match are honestly missing.
  **"Claimed" counts a switched-off pile's rows too** — reading it the other way would empty a
  reader's Maybeboard into the holding area on the first launch after the upgrade, which is the
  one way this rung could have been destructive rather than merely correct; `variant = 'live'` is
  the same sentence's other half, since a plan reserves nothing. **A missing `Recently removed`
  folder skips the move rather than failing the rung** — a rung that errors blocks startup, and a
  hand-edited file without that folder must still open. **It adds no DDL, so
  `the_user_schema_is_byte_identical_to_what_the_ladder_builds` is untouched by it** — the second
  rung on either ladder to earn that exemption, where v34 and v35 just above it each owed a
  `USER_SCHEMA_SQL` line and a rewind of their own, and v32 was the first.
  **It was written as v35 and renumbered on the way in**, the same rule v34 above records: the
  sixth grade took 35 while this branch was open, and the number belongs to whoever lands first.
  **Order on the ladder is not cosmetic either** — v35 rebuilds `collection_entries` and this
  rung reads and writes that table, so it has to run after it.
  `deck::release_unclaimed_copies`
  — called from `swap_printing` and `set_card_finish` after each rewrites a row's identity —
  keeps the same rule true on every write from here on; this rung is only what brings a file made
  before that day under it once.
  [collection-folders.md](collection-folders.md) and
  [decks-storage.md](decks-storage.md) carry the whole change.
  **v37 gives a deck the tokens it makes, and it is the first rung since v31 to add a table to the
  sync census.** Landed 2026-09-07 for
  [issue #388](https://github.com/Msgaihede/mtg-grimoire/issues/388). One `CREATE TABLE`, two
  indexes and one `ALTER TABLE`: `deck_tokens` (`id`, `deck_id` CASCADEing off `decks`, `oracle_id`, a nullable
  `card_id` and `quantity`, a `state` CHECKed to `auto | hidden | manual`, the two timestamps and
  `sync_uid`), `idx_deck_tokens_grain` on `schema::DECK_TOKEN_GRAIN`, `idx_deck_tokens_uid`, and
  `ALTER TABLE decks ADD COLUMN tokens_open INTEGER NOT NULL DEFAULT 0`. A shape rung, so it owes
  its `USER_SCHEMA_SQL` lines and its `UNDO_V37` — and the undo has to take **all four** things
  back, because `CREATE TABLE` without `IF NOT EXISTS` and `ADD COLUMN` are both non-idempotent
  and every fixture below replays over it.
  Four things about it are worth carrying.
  First, **the list this table exists for is never stored.** The tokens a deck needs are derived
  on every open out of each deck card's `all_parts`, ~5 ms for a 100-card pool; the table holds
  only the reader's _deviations_, so a token nobody has touched has no row, and `state = 'auto'`
  with no printing and no quantity is deleted rather than written because it carries nothing. A
  stored list would need a reconciliation pass on every deck edit and would go stale the next time
  a Scryfall sync changed a card's `all_parts`, with nothing to notice.
  Second, **the grain is `(deck_id, oracle_id)`, the schema's third _plain_ grain constant beside
  `DECK_CATEGORY_GRAIN` and `DECK_LABEL_GRAIN`.** Carrying no `coalesce`, it can be read back
  through `PRAGMA index_info`, which is why
  `every_plain_grain_constant_names_the_index_the_head_schema_carries` fences it — the only
  thing that did until the first `ON CONFLICT ({DECK_TOKEN_GRAIN})` interpolated it. Not
  `card_id`, because the row survives the reader changing which printing they want; not grained on
  `variant`, because an art choice reverting between the Actual list and the plan would be a
  surprise with nothing to recommend it.
  Third, **`deck_tokens` is the thirteenth synced table and the first whose `quantity` is a
  field rather than a counter.** The column is nullable, so there is no `NEW - OLD` to carry —
  `deck_cards.quantity` can be a counter precisely because it is `NOT NULL` — and last-write-wins
  is what a _setting_ wants: two devices each sleeving a copy means two copies, but two devices
  each asking for four Treasures must mean four. No counter, so no `Floor` in `apply::META`. The
  rung is also what established that **a new synced table owes ten registrations and not nine**;
  the tenth is `sync_engine/apply/tests.rs`'
  `every_unique_index_on_a_synced_table_has_been_decided_about`, easy to miss because it sits in a
  `tests.rs` rather than beside the other nine.
  Fourth, **the DDL's SQL comments carry no double quote, and they cannot.** The rung is a plain
  `"…"` Rust string, and since it and `USER_SCHEMA_SQL` are compared byte for byte, both copies
  lose them — the design document's own two comments had to be rewritten to land. The whole
  feature, with every measurement:
  [decks-storage.md](decks-storage.md).
  **v38 gives `decks` two columns, `theory_mark_exact` and `theory_mark_name`** — which of the
  theory mark's two tiers a deck draws, now that a live row can be the printing the plan named
  _or_ the same card in one it did not. `NOT NULL DEFAULT 1` both, which is the whole of the
  upgrade: every deck that already exists draws both marks from the first launch on the new
  build, so there is no backfill because there is nothing for one to do. **Two columns rather
  than one three-valued one**, because `none | exact | both` cannot spell blue _without_ green,
  and blue without green is a real answer — a reader who cares that a card is present and not
  which printing it is. **Appended at the end**, which is what keeps `deck.rs`'s positional
  `r.get(n)` reads honest: both are `INTEGER` beside seven other `INTEGER`s on that row, so a
  column inserted anywhere but last hands a bracket to a bool with nothing going red.
  **It was written as v35 and renumbered three times — to v36, to v37, to v38** — the sixth grade
  took 35, the deck-group sweep took 36 and the token rung took 37, all while this branch was
  open. That is this ladder's rule working for the fourth, fifth and sixth time; v12/v13/v14
  collided three ways in one day and v33/v34 twice. **Three times on one branch is the record**,
  and the token rung was itself renumbered twice on its own way in — so this is a property of the
  ladder under parallel work rather than of any one branch, and the strongest argument it has for
  taking the next free number at the moment you land rather than at the moment you start.
  **Both columns are on the capture spec and travel**, `bracket`'s precedent at v26: which tier a
  deck draws is an answer _about the deck_, and two devices showing one deck's marks differently
  with nothing on screen explaining it is the failure that edit prevents. The mark's **colours**
  are deliberately not on it, and strictly there was nothing to leave off: they are one
  `mark_colors` row in `app_meta`, which is in no `SYNCED_TABLES` entry at all, so that decision
  was made one table over. It is the same decision either way — a rendering choice belongs to the
  device that draws it, where what a _deck is_ travels.
  **The three `last_*` columns are not the analogy for it**, which this sentence claimed until
  2026-09-07 and which `capture.rs`'s own comment claimed beside it: `last_variant`,
  `last_group_by` and `last_sort_by` are all three **on** the `decks` spec, and `tokens_open`
  joined them at v37 on exactly the opposite argument — per-deck view state is about the deck.
  Where they _are_ absent is `duplicate_deck`, which is a different list answering a different
  question, and that is where the sentence had been read from.
  **`capture.rs` spells its `decks` field list out by hand and there is no fence in the other
  direction** — nothing asserts every column of a
  synced table is on its spec — so the two names needed a deliberate edit rather than travelling
  for free, and a column added to a synced table and not to that list is captured by nothing and
  goes red nowhere.
  **`DEFAULT 1` is load-bearing for the sync as well as for the no-backfill argument**, which
  only reading `sync_engine::apply` settles: `updates` walks the **local** spec and `continue`s
  past a field an old peer's op lacks, so the column is left as it was, and `creations` omits it
  from the INSERT, so it falls to the DDL default and a deck built from an old peer's op arrives
  with both marks on. A `NOT NULL` column with no default would have failed that INSERT instead,
  and `insert_row`'s caller answers a failed insert with `ROLLBACK TO savepoint` and
  `Outcome::Deferred` — the group would stall at that op for ever. (Since 2026-09-27 an older
  peer's row this build cannot build is skipped and recorded rather than held, so the deck would
  never arrive at all; the default is as load-bearing as it was.)
  **v39 gives `decks` a third one, `theory_mark_unplanned`** (2026-09-08) — whether a Live row the
  plan does not ask for _at all_ wears the red X the tier landed with. `INTEGER NOT NULL DEFAULT 1`,
  one rung after v38 and one day after it, and every sentence v38's paragraph above spends on the
  shape of that column is true of this one word for word: the `DEFAULT 1` is the whole of the
  upgrade, so there is no backfill because there is nothing for one to do; it is **appended at the
  end**, which is what keeps `deck.rs`'s positional `r.get(n)` reads honest and moves `IMAGE_COL`
  one further along; and it is on `capture.rs`'s hand-written `decks` field list, because which
  marks a deck draws is an answer _about the deck_ on all three tiers or on none.
  **Three columns rather than one enumerated field, and the third is what settles the argument
  the first two only started.** v38 justified two booleans on the ground that `none | exact |
both` cannot spell blue _without_ green; the unplanned tier answers a different question
  again — _is this card in the plan at all_ rather than _which printing of it_ — so no ordering of
  a single field can turn it on while leaving the other two alone. The switches are genuinely
  independent, which is a shape a ladder cannot hold.
  **A separate rung rather than a third `ALTER` bolted onto v38**, which is this ladder's ordinary
  rule and not a judgement call — v38 had already landed on `main`, and a database that has run a
  rung never runs it again. Editing it would leave every install already at 38 with two columns
  while a fresh one had three, and **the byte-for-byte comparison against `USER_SCHEMA_SQL` would
  stay green throughout**, because that comparison is built by running the ladder end to end on an
  empty file. The disagreement would exist only on the databases a suite never opens, and arrive
  as a `no such column` in the shipped window.
  **v43 gives a deck many notes and takes its one away** (2026-09-10, issue #447) — `deck_notes`
  and `deck_note_cards` in, `decks.notes` out, `decks.notes_open` in. It is the first rung on
  either ladder to **drop a synced column**, and the two directions cost very different things.
  Adding a synced table is the ordinary job [sync.md](sync.md) lists — ten sites as it was
  counted then, twelve since v52 counted the two TypeScript ones. Dropping a synced
  column turns out to cost nothing on the wire at all, because `apply::updates()` walks the
  _local_ spec's field list rather than the incoming op's — so a v42 peer that goes on sending
  `notes` has it skipped rather than deferred, and the stream that an unknown _table_ would stall
  keeps flowing.
  ⚠️ **Its real trap is local and would have landed at a reader's first upgrade, not in any
  test starting from a fresh database** — v25's lesson exactly. Capture triggers are persistent
  objects, and `sync_upd_decks` reads `NEW.notes`, so SQLite refuses `DROP COLUMN` on it. _(This
  said the `AFTER UPDATE OF` list was the reason until 2026-09-26, when an experiment on the
  bundled SQLite 3.53.2 showed a column named only in that list drops cleanly — the read in the
  `WHEN` or the body is what refuses, and the capture triggers always have one.)_ The rung drops
  the three `decks` triggers first and `prepare_database`
  reinstalls them on the next line, which is **v33's** move rather than a new one.
  **`notes_open` is `DEFAULT 0`, which is v37's answer and not v42's** — v42 gave `stats_open`
  a `1` because that band was already on screen for every deck on every disk, where this band is
  new and a collapsed default takes nothing from anybody.
  **The old paragraph is discarded rather than migrated**, decided by the repository owner on
  2026-09-10 and stated here rather than buried: a reader who used the old field loses it, with
  no undo, at the upgrade.
  **v44 adds `activity`, the collection's and the wishlist's history** (2026-09-10,
  [issue #448](https://github.com/Msgaihede/mtg-grimoire/issues/448)) — one table and one index,
  `idx_activity_recent (at DESC, id DESC)`, and the twenty-eighth user table. It is `deck_audit`'s
  shape with a _scope_ where that one has a deck: Rust records what happened as a kind, a card, a
  JSON `payload` and a signed copy `delta`, and the webview writes the sentence, because a
  sentence is domain logic and a table that stored one would hold the phrasing of whichever
  release wrote each row. **It is deliberately not in `SYNCED_TABLES` and carries no `sync_uid`**,
  where `deck_audit` is on both — so in a paired group the deck lines in the home page's feed
  arrive from every device and the collection lines are that device's. That asymmetry is a
  recorded consequence and a follow-up, argued in
  [home-page.md](home-page.md) §5, and the rung's own DDL carries the sentence as a comment so the
  next reader of `schema.rs` meets it at the table. **It is also the first user table with a
  pruner**: `maintenance.rs` trims it to the newest 5 000 rows at launch, because `deck_audit` is
  bounded by how many cards a person actually puts in a deck and a log of every press is not
  bounded at all.
  ⚠️ **It was written as v43 and renumbered**, which is this ladder's ordinary rule and not a
  judgement call: `deck_notes` took v43 on `main` the same day, so the home-page branch moved to
  v44 **before** merging. Renumbering after the merge is the expensive direction — fixture names
  collide as well as rung numbers.
  (**v40, v41 and v42 have no paragraph on this page** — the ladder narrative here stops at v39
  and has done since before this rung. Naming the gap so nobody reads the absence as a claim.)
  **v45 adds `price_snapshots`, the home page's price history** (2026-09-15) — the twenty-ninth
  user table and one index, `idx_price_snapshots_printing (marketplace, card_id, finish, day)`.
  One row per UTC day (SQLite's `date('now')`) per _priced_ marketplace per owned
  `(card_id, finish)`, the price `sorting::price_expr` quotes; `price_history::snapshot` writes it
  at launch, after a card ingest and after a feed store, and `price_movers` compares today's live
  price against the latest row on or before a 7- or 30-day cutoff (or the oldest, for `all`).
  **Not synced and no `sync_uid`**, for `activity`'s reason and a plainer one: every device reads
  the same public prices. **`WITHOUT ROWID` with the key leading on `day`**, which stores the key
  twice rather than three times and puts the table in `db::CrossFileFence`'s blind spot — closed
  structurally, because the snapshot opens its own transaction and SQLite refuses one inside
  another. **It is pruned _and thinned_**: nothing older than 400 days, and beyond 35 days one row
  per printing per seven-day bucket, on the first snapshot of each day. **Both halves were
  measured** (2026-09-15, this table's exact DDL on Node 24's bundled SQLite, not the app's build):
  a thousand owned printings in two priced marketplaces for 400 daily days is **800 000 rows and
  114.7 MB** after a `VACUUM`, and thinned **176 000 rows and 25.3 MB**. The thinning itself costs
  ~10 µs a row weighed — **2.4 s** to weigh 104 000 already-thinned rows and delete nothing — so the
  day's first snapshot weighs only the rows that crossed the 35-day line since the previous
  snapshot day, which for a daily reader is one day's rows.
  **v46 adds `sticky_notes`, the reader's own prose on the home page** (2026-09-20,
  [issue #479](https://github.com/Msgaihede/mtg-grimoire/issues/479)) — one table and one index,
  `idx_sticky_notes_uid`, and the **thirtieth** user table: `(id, title, body, color, pinned,
sort_order, created_at, updated_at, sync_uid)`, drawn by the home page's tenth widget kind,
  `stickyNotes`. The head shape at this rung was thirty tables and forty-seven indexes — a figure
  for v46 alone, which v48's `idx_wishlist_folders_managed` has since moved — both re-counted off
  the `USER_SCHEMA_SQL` literal in the commit that moved them, never reached by adding one, and the
  `want.len()` beside them is 80 rather than 81 because an `INTEGER PRIMARY KEY` brings no
  `sqlite_autoindex` row.
  **It is synced, where the two rungs above it are not**, and the difference is the only thing
  that decides it: `activity` and `price_snapshots` are machine-generated, while this is typing —
  a reader who writes a note on the desktop and finds it missing on the laptop has lost prose
  rather than a preference, which is v43's argument for `deck_notes` verbatim. **No grain index,
  uid only**, also `deck_notes`': two devices each typing a note about the same thing must stay
  two notes. It is the **sixteenth** synced table; [sync.md](sync.md) is the record, including
  the correction that its empty `parents` is the _fourth_ on that census and not the first.
  ⚠️ **`color` carries no CHECK, and that is a sync decision rather than laxity** — but the rule
  is _not_ that a synced column may not carry one, since `collection_entries.condition`,
  `deck_cards.variant`, `deck_tokens.state` and five more enumerated columns on synced tables do.
  Those vocabularies are Magic's or this app's own model and
  only a rung adds to them, where **a note's colour is a palette the page owns and expects to
  grow**: a constraint here would make a build that adds a sixth colour emit rows an older build
  refuses _at apply_, and a refused row is a failed apply rather than a note that arrives looking
  wrong. Rust stores the string it is handed; the page maps an unknown word to `slate`.
  **`sort_order` is monotonic and never dense**: a delete leaves a hole, `reorder_notes` lets an
  unknown id consume a position, and neither is repaired — the column answers _before or after_
  and nothing more.
  **v47 adds `decks.token_stack`** (2026-09-24,
  [issue #507](https://github.com/Msgaihede/mtg-grimoire/issues/507)) — whether the deck views draw
  the deck's tokens and emblems as a trailing pile. One `ALTER TABLE … ADD COLUMN`, v42's shape,
  `NOT NULL DEFAULT 0` because the pile is new and off is today's behaviour, so it owes its
  `USER_SCHEMA_SQL` line and an `UNDO_V47` and changes no table or index count. On the `decks`
  capture spec; on no history row and no `deck_undo::DECK_FIELDS`; **carried by `duplicate_deck`**,
  unlike the `*_open` disclosures beside it, because it is a setting. **v52 dropped it** for
  `decks.token_mode`, below. [decks-storage.md](decks-storage.md) has the rest.
  (**v48 and v49 have no paragraph on this page** — the managed wishlist's two rungs, recorded in
  `schema.rs`'s `USER_SCHEMA_VERSION` doc and in
  [wishlist-folders.md](wishlist-folders.md). Named for v40–v42's reason above: so nobody reads
  the absence as a claim.)
  **v50 makes `price_snapshots` a record of holdings, for the home page's collection value graph**
  (2026-09-26). It adds `copies`, the copies of each printing and finish held on the day its price
  was recorded, and it makes `price` nullable: a held printing the marketplace does not quote is
  now a row with a NULL price, where it used to be no row. **A table rebuild, v35's shape**, because
  SQLite cannot drop a `NOT NULL`: build, copy, drop, rename, and recreate the one index. The rename
  quotes the stored name, so `USER_SCHEMA_SQL` says `"price_snapshots"`. `UNDO_V50` rebuilds back
  to v45's shape. No table or index count moves. The snapshot writes `copies` in the statement that
  writes the price: `snapshot_sql`'s `owned(card_id, finish, copies)` was already computing it to
  decide what is owned, so the column records a number that statement was holding anyway. **Why
  it had to exist**: v45 kept prices and not holdings, so `Σ copies × price` for a past day had
  nothing to multiply by. **Why the NULL price**: without it, a card whose price started or
  stopped being quoted entered or left the table, and the graph read a price as a purchase or a
  sale. `price_movers`, `price_history` and `days` skip a NULL row exactly as they skipped an
  absent one, and the prune keeps each bucket's newest priced row beside its newest row. The rung
  was written as a bare `ADD COLUMN` and rebuilt in place before it shipped. ⚠️ **A row written
  before the upgrade carries NULL `copies` and is never read** — the read filters on
  `copies IS NOT NULL` — and there is **no backfill**, because
  the only number to hand is today's quantity and written into last month's rows it would draw
  cards bought last week as owned all along. So the graph starts on the upgrade day. The read,
  `collection_value_history`, applies the table's own seven-day bucket again at read time, keeping
  each printing's latest row per bucket, so a printing sold mid-week cannot make a point of its own
  and a band the prune has not reached yet reads like one it has; and it ends on a live point for
  today computed the way `collection_summary` computes the collection's value, so the graph's last
  figure is the Collection value widget's to the cent. **Not synced**, the table's own rule.
  [home-page.md](home-page.md) §14 has the rest.
  **v51 adds `decks.token_rail_index`** (2026-09-26,
  [the token-stacks spec](../superpowers/specs/2026-09-26-token-stacks-design.md) §3.4) — where
  the Tokens & Emblems pile sits among the right-hand rail's piles, stored as the number of rail
  piles drawn above it. **Written as v50 and renumbered before merging**: the v50 above landed on
  `main` first, and a shipped number is spent. One `ALTER TABLE … ADD COLUMN`, v47's shape, so it
  owes its `USER_SCHEMA_SQL` line and an `UNDO_V51`, and moves no table or index count: the head
  at this rung was thirty tables and **forty-eight** indexes — v48's `idx_wishlist_folders_managed`
  moved the second figure the v46 paragraph above states, and neither v50 nor this rung moves
  either — read off `the_user_schema_is_byte_identical_to_what_the_ladder_builds`' own sentence
  rather than added.
  **`NOT NULL DEFAULT -1`, with `-1` meaning last**, where the spec asked for a nullable column
  with `NULL` for last: `deck::update_deck` writes every field through `coalesce(?n, col)`, which
  reads a bound `NULL` as _leave it_, so a nullable "last" could never be written back once the
  reader had moved the pile. On the `decks` capture spec after `token_stack` and carried by
  `duplicate_deck`, like it — **and unlike it, on a history row and on
  `deck_undo::DECK_FIELDS`**, because it is an arrangement the reader drags rather than a setting.
  [decks-storage.md](decks-storage.md) has the rest.
  **v53 gives `deck_categories` a `variant`, so a deck's Theory and Actual lists stop sharing one
  pile set** (2026-09-27, issue [#561](https://github.com/Msgaihede/mtg-grimoire/issues/561)). One
  transaction: the six capture triggers on `deck_categories` and `deck_cards` dropped first (v43's
  move), `variant TEXT NOT NULL DEFAULT 'live'` added with no `CHECK`, both unique indexes rebuilt
  as `(deck_id, variant, name)` and `(deck_id, variant, kind) WHERE kind <> 'main'`, and
  `schema::split_theory_piles` — every pile of every deck with a plan cloned into the theory list
  under a uid derived from the original's, the deck's theory cards repointed, and those decks'
  undo journals cleared. `split::convert` runs the same function. The net for a group that did not
  climb together, and the rule that it should: `apps/desktop/src-tauri/CLAUDE.md`'s v53 entry and
  [sync.md](sync.md) _A pile's list is on the wire since user schema v53_.
  **v52 makes a token's printings _entries_, and replaces `decks.token_stack` with
  `decks.token_mode`** (2026-09-26,
  [the token-stacks spec](../superpowers/specs/2026-09-26-token-stacks-design.md) §4). One
  transaction: `deck_token_printings` created with its two unique indexes
  (`idx_deck_token_printings_grain` on `DECK_TOKEN_PRINTING_GRAIN`, `deck_id, variant, card_id,
finish`, and `idx_deck_token_printings_uid`); `decks.token_mode TEXT NOT NULL DEFAULT 'managed'
CHECK (token_mode IN ('managed','collection','hidden'))` added; and `decks.token_stack` dropped.
  **The rung converts no pick**: every `deck_tokens` row with a picked `card_id` becomes one entry
  per list in `deck_tokens::convert_legacy_picks`, a **captured** pass behind a gate — on a device
  in no sync group `prepare_database` runs it at every launch after `capture::install`, and on a
  device in one it runs behind each pull at v52 and at launch only once such a pull has landed
  (the first two bullets below). It is the **thirty-first**
  user table and the **seventeenth** synced one, and leaves the user file at thirty-one tables and
  **fifty** indexes — `the_user_schema_is_byte_identical_to_what_the_ladder_builds` compared 84
  objects at this rung, 31 + 50 + 3 autoindexes, counted off the literal rather than added. It owes
  its `USER_SCHEMA_SQL` lines and an `UNDO_V52`, which headed all twenty rewind chains when it
  landed. What it and the launch steps beside it do that no rung before had to, each argued at
  length in the rung's comment in `schema.rs` or in the conversion's own:
  - ⚠️ **The conversion is a captured launch pass, and until 2026-09-26 it was the rung.** The
    rung copied each pick into an entry per list uncaptured, named `<override uid>-<list>`, on the
    argument that every device climbs over the same synced picks and so derives the same rows
    under the same names. **A group with a device still on v51 broke that both ways, and each
    break stalled a sync stream for good**: a pick made on the v51 device after another had climbed
    was converted by the picker alone, so the picker's next count step reached the other device as
    a sparse `{quantity}` update for a row it had never heard of — deferred, and the picker's whole
    stream held behind it (reproduced by a two-device test before the move); and a pick the v51
    device _reset_ left the converter the only holder of an entry, whose own later steps stalled
    the other way. Each entry now announces itself with a captured insert — a peer that derived it
    too merges on the uid, one that did not builds the row from the put — and a pick that arrives
    after the climb is converted on the pull that brings it. Per pick and per list: a list
    already holding
    the token at that printing, **in any finish**, keeps it; a grain another token's entry holds is
    skipped (two tokens of one deck can have picked **one printing** — a double-faced token carries
    two — and the pick first in **`oracle_id` order, never rowid** wins, which every device sorts
    alike; the loser keeps its **count** as its token's implicit one and loses only the art); the
    entry this pick named at an earlier conversion is **moved** to the new art in place, keeping its
    count and its name; otherwise it is inserted at `max(coalesce(quantity, 1), 0)` — floored
    because `deck_tokens.quantity` is a synced field with no `CHECK`. Then every pick's
    `card_id` is cleared, and its `quantity` wherever an entry of its token exists (a quantity-only
    row is never touched — that number goes on meaning the implicit entry's count), **all after
    the entries**, so each clear rides behind an entry op a v51 peer defers — and, because a v51
    client drops a deferral where v52's holds it ([sync.md](sync.md) _Held while it can resolve,
    skipped when it cannot_), loses with it.
    **One savepoint per pick**: a pick whose writes fail is rolled back alone, written to stderr and
    left set for the next pass, where one transaction over the file had let one bad pick block every
    conversion at every launch. Idempotent: every later pass scans the table and writes nothing, no
    op included. **Two losses are accepted**, both confined to a v51 device's last days: a reset
    made there after another device converted, and a count stepped there on a pick another device
    had already cleared.
  - ⚠️ **A paired device converts only behind a pull, and until the fifth review round it
    converted at launch.** A launch conversion is a conversion before the device has heard its
    group, and a laggard's then reverted what an earlier climber had done since: A converts a pick
    at 3 and steps the live entry to 5; B, still on v51, defers A's batch (a table it does not
    know, with A's clear held behind the entries) while its clock observes the stamps; B climbs,
    converts at launch, and inserts `<uid>-live` at 3 under a later stamp than A's step, which
    last-writer-wins then took back to 3 on **both** devices — a finish change, a theory-switch move
    or a delete made on A went the same way. So `deck_tokens::convert_legacy_picks_at_launch` runs
    it only on a device in no sync group or once the `sync_state` key `token_picks_ready` is set,
    and `sync_engine::client::pull` sets that key and converts, captured, behind every pull that
    read everything and advanced its cursor — never one held, whatever held it: at an epoch, and
    since 2026-09-27 on a newer device's page or on a parent a later page may still bring. By then
    B has applied A's entries and A's clear — ⚠️ unless B
    _pulled_ at v51 during the window, whose v51 client dropped them rather than holding them, so
    that B reverts A the same way; the delivery holds ship in v52 and cannot fetch that page back,
    though they keep the gate's promise for every laggard on v52 or later — so it has no pick left
    to convert, and a pick it re-made since is a case-3 move of A's entry
    rather than an insert over it. `a_laggards_conversion_never_reverts_an_edit_made_since` went red
    — 3 on both devices, not 5 — with the gate switched off. **The cost**: a paired device draws an
    unconverted token at its resolver's printing until its first pull at v52 lands, and a paired
    device that never completes one (no membership, no relay) goes on doing so.
  - **The conversion files each art in its printing's own finish, and a repair is the net.** v51
    stored a printing and no finish. The retired rung wrote `'nonfoil'` for every art, because no
    rung reads the corpus; the launch pass runs after `migrate_corpus`, so it files the printing's
    `default_finish` — the resolver's own, the finish an implicit entry is drawn in — and every
    device whose corpus holds the printing announces **identical content** under one name. Only
    where this device's corpus cannot say (the printing absent, its `finishes` unreadable, no
    `cards` table) does it fall back to `nonfoil`. `deck_tokens::repair_entry_finishes`, run
    straight after it at the end of `prepare_database` and logged-and-left-owing like it, is the
    net for those entries and for a printing whose sold finishes change later: it moves each entry
    whose finish its printing is not sold in to the printing's sole finish, folding on the grain
    where it has to, **in `sync_uid` order** so a fold keeps the lower uid on every device
    (`apply`'s `min` rule — walked in local row order, two devices holding two wrong finishes of
    one printing could keep the entry under two names). Idempotent, and behind
    `capture::suppressed`, because whether a printing is foil-only is a fact of this device's
    corpus — and **in place**, keeping each entry's row and uid, because a row re-inserted under
    `suppressed` comes back with no name and its next captured stepper press fails on
    `sync_ops.uid NOT NULL`. It can touch nothing a reader chose: the picker offers only a finish a
    printing is sold in. **What it costs now lives only on the fallback**: a peer whose corpus
    lacked the printing announced `nonfoil`, and that put landing after this device's repair, with
    a later stamp, writes the guess back until the next launch repairs it again.
  - ⚠️ **The entries are named, not minted**: `<pick uid>-<list>`. A pick with no uid of its own —
    one written behind `capture::suppressed`, where the insert trigger's mint is guarded off — is
    given that mint first (`sync_uid` is on no capture spec, so the naming is no op), and its clear
    is written uncaptured: it was never announced under any name, so a captured clear would be a
    sparse update no peer could find, deferred for good. Until the fifth review round such a pick's
    entries took a random uid each and its clear failed the pass on `sync_ops.uid NOT NULL` on a
    paired device. The derived name is what lets two devices that converted one pick merge on it,
    and what a later conversion finds the entry by when a re-pick moves it. [sync.md](sync.md) has
    the minting table and the mixed-version windows.
  - ⚠️ **The rung drops the three `decks` capture triggers**, for v43's reason (`sync_upd_decks`
    reads `NEW.token_stack`, and SQLite refuses `DROP COLUMN` on a column a trigger reads —
    measured against 3.53.0 and the bundled 3.53.2; an `OF` list alone is not refused), and
    `capture::install` puts them back. It dropped `deck_tokens`' three as well while it cleared the
    picks itself; it writes nothing to that table now, and they stay.
  - **`token_mode`'s `CHECK` carries `collection` a PR early**, so PR 3 adds a button and a
    behaviour and no rung; `sticky_notes.color`'s objection to a CHECK on a synced column does not
    bite, because these three words are this app's model rather than a palette that grows. **Every
    deck starts on `managed`**, the ones whose stack was off included (the reader's answer), and
    `token_stack` is dropped rather than read, because neither of its values names a mode to keep.
    On the `decks` capture spec under the new name — v49's precedent: a v51 peer skips a field it
    does not know, where a word landing in its INTEGER column would fail its deck read — on
    `deck_undo::DECK_FIELDS` and on a history row (`tokenMode`), and carried by `duplicate_deck`.
    `deck_row` reads it in `token_stack`'s slot at 27 and `update_deck` binds it in that column's
    `?21`, so no positional read moved and `IMAGE_COL` stays 30.

  **Proven on a copy of the real dev database** (2026-09-26, a user file at v46 with five decks and
  one picked override carrying no quantity). node:sqlite 3.53.0 replayed rungs 47–52 over the copy:
  all five decks `managed`, the pick **untouched by the climb**, zero entries, **0 `sync_ops`
  written**, `foreign_key_check` clean, `integrity_check` ok, and the real `decks` DDL byte-equal to
  the head literal. Then the real `convert_legacy_picks`, run by a throwaway cargo test over that
  climbed copy after `capture::install`: two entries named `<uid>-live` / `<uid>-theory` at 1, the
  pick cleared, and a second call changing nothing (the file is unpaired, so neither call recorded
  an op). The copies were deleted afterwards. (An earlier pass the same day replayed the rung as
  first written, when it did the converting; its two entries and cleared override are what the
  launch pass now produces.) The totality and the naming are held by `schema.rs`' own tests —
  `the_climb_and_the_conversion_are_total_over_a_negative_count_and_a_shared_printing` and
  `the_launch_conversion_names_a_pick_with_no_uid_before_deriving_from_it` — and the capture, the
  re-pick, both mixed-version stalls, the reversion the gate closes and the per-pick savepoint by
  `deck_tokens.rs`'.
  [decks-storage.md](decks-storage.md) has the entries, the commands and the reconcile.
  **v54 adds `sync_gone`, one tombstone per deleted row of a table other rows are filed under**
  (2026-09-27,
  [folder deletes across devices](../superpowers/specs/2026-09-27-folder-deletes-across-devices-design.md)
  §3.1). A tombstone here is a row saying a parent went — not the `del` op in `sync_ops` that
  [sync.md](sync.md) also calls one. **One table, `WITHOUT ROWID`** — `(tbl TEXT NOT NULL, uid
TEXT NOT NULL, PRIMARY KEY (tbl, uid))` — whose composite key is the table, so it brings no index
  and no autoindex: the index figure does not move, and the table figure is the grep at the top of
  this page, both re-counted off `USER_SCHEMA_SQL` in the landing commit rather than added. **Not
  synced**, on no capture spec and with no `sync_uid`: which parents a device has seen deleted is a
  fact about that device, and each writes its own. **Written by a trigger** — `capture::install`'s
  `sync_gone_{table}`, `AFTER DELETE` on every table `capture::parent_tables()` reads off
  `capture::TABLES`, gated on the row having a uid and **not** on the apply guard or on a group —
  so this device's own delete, one applied from a peer and every cascade either sets off all land
  there, where before only the first left anything `apply`'s `gone` could read, and a device in no
  group still records what it deletes; **and by `apply::tombstone` for a row `apply` deletes
  without ever having held it**, since a `DELETE` that finds nothing fires no trigger (a parent a
  third device made and deleted between two pulls, a folder a peer made under one deleted here).
  Nothing else writes it. **The rung backfills it from this device's own `del` ops**
  for the seven parent tables of the day — `deck_folders`, `decks`, `deck_categories`,
  `deck_labels`, `deck_notes`, `collection_folders` and `wishlist_folders`, spelled in the rung
  because a rung is history while live code derives the list — so nothing `gone` answered the day
  before stops answering. ⚠️ **A delete applied from a peer before the upgrade is not recovered**:
  it ran behind the guard and recorded nothing anywhere. It owes its `USER_SCHEMA_SQL` lines and
  **`UNDO_V54`**, for `UNDO_V37`'s loud reason (a bare `CREATE TABLE`), in every rewind chain
  ahead of `UNDO_V53` — at the head until v55's `UNDO_V55` landed above it, and v56's above
  that. ⚠️ **`UNDO_V54` drops
  the table and leaves the `sync_gone_*` triggers standing**, because they belong to the parent
  tables: a fixture that ran `capture::install` and then rewinds finds a delete from any of those
  tables, and a `DROP COLUMN` or `RENAME` on one, refused with `no such table: main.sync_gone`
  (measured against 3.53.0) — which is why `UNDO_V55`'s `DROP COLUMN` on `wishlist_folders` runs
  _before_ it, while the table is still there, and so does `UNDO_V56`'s on `decks` — so such a
  fixture may rewind v56, v55 and v54 and nothing below them: `UNDO_V53` opens with a delete from
  `deck_categories`, refused over `sync_gone_deck_categories` even when it matches no row
  (measured against 3.53.0 on 2026-09-27). No production path drops the table. **It was written
  as v53**, the number token stacks PR 3 had planned for a new `collection_folders.kind` word —
  that PR was dropped the same day — **and renumbered to v54 at the merge with `main`**, whose
  per-list piles (v53, above) had landed first. [sync.md](sync.md) _Held while it can resolve,
  skipped when it cannot_ has what reads the table, and the folder delete that shipped beside it —
  one that would clear rows out of a folder waits for the page's retry and re-homes what is left.
  **v55 adds `wishlist_folders.managed_tokens INTEGER NOT NULL DEFAULT 0`** (2026-09-27,
  [managed tokens, improved](../superpowers/specs/2026-09-27-token-improvements-design.md) §3.8) —
  the managed wishlist's **Tokens** subfolder, `1` on the child a theory deck's managed folder
  files its token wishes in — and widens `idx_wishlist_folders_managed` to `(managed_deck_id,
managed_tokens)`, **dropping it first** so the widening is not the silent no-op an `IF NOT
EXISTS` would be on exactly the machines that climbed. A column and an index rebuilt under its own
  name, so neither figure at the top of this page moves. Not synced, v48's column's reason. It owes
  `UNDO_V55` — the index first, because SQLite refuses `DROP COLUMN` on a column an index names,
  and v48's one-column index put back last — at the head of every chain until `UNDO_V56` landed
  above it. **Written as v54 and
  renumbered at the merge** with the folder-deletes branch, which had `main`'s v53 and its own v54.
  Two things the same build does are **not** rungs: an untouched token reads 0 rather than 1, which
  writes nothing, and `deck_tokens::retire_hidden` retires every pre-v55 dismissal at launch, which
  reads the corpus. [wishlist-folders.md](wishlist-folders.md) and [decks-storage.md](decks-storage.md)
  have both.
  **v56 adds `decks.curve_creatures INTEGER NOT NULL DEFAULT 0`** (2026-09-28,
  [the deck-stats band plan](../superpowers/plans/2026-09-28-deck-stats-band-redesign.md) §3) —
  whether the Deck stats band's Mana curve splits each bar into creatures and noncreatures, the
  `Creatures` toggle in that card's header, remembered per deck. It is v42's `stats_open` one
  control further in and keeps every rule of that rung: per-deck view state riding `deck_update`,
  **on the `decks` capture spec** (a split curve on one device must not draw whole on the next,
  and `DEFAULT 0` keeps the old-peer direction safe — a v55 peer names no such field and the curve
  arrives unsplit), on no history row and no `deck_undo::DECK_FIELDS`, and **not carried by
  `duplicate_deck`**, so a copy takes the default. **`DEFAULT 0` is v43's `notes_open` answer
  rather than v42's**: the split is new, so off is exactly the chart every deck already drew and
  the upgrade changes nothing on screen. One `ADD COLUMN`, no index, so neither figure at the top
  of this page moves. It owes **`UNDO_V56`**, for `UNDO_V13`'s loud reason, in every chain
  — and ⚠️ **that rewind drops the three `decks` capture triggers before the column**, v43's
  move in the rewind direction: on a fixture that ran `capture::install` (the v54 rung's test,
  which rewinds to 53), `sync_ins_decks` and `sync_upd_decks` read `NEW.curve_creatures` and SQLite
  refuses the `DROP COLUMN` with `error in trigger sync_ins_decks after drop column`. `IF EXISTS`,
  so a chain over a fixture that never installed them is unchanged, and `capture::install` rebuilds
  all three whenever a launch runs it. `UNDO_V56` was the head of every chain until v57's
  `UNDO_V57` landed above it.
  **v57 adds `decks.managed_wishlist_tokens INTEGER NOT NULL DEFAULT 0`** (2026-09-28,
  [issue #617](https://github.com/Msgaihede/mtg-grimoire/issues/617)) — whether a theory deck's
  managed wishlist files the token printings its plan is short of in the **Tokens** subfolder, a
  switch beside `managed_wishlist_mode` where until now tokens were a fact about the mode (`all`
  counted them, `missing` and `other` did not, and v55's fifth word `tokens` meant them alone).
  **The first rung since v52 that rewrites synced rows, and it converts them uncaptured**: it drops
  the three `decks` capture triggers before its `ADD COLUMN` and its two `UPDATE`s, because every
  device converts its own copy of the synced mode the same way, and a captured conversion would
  carry `missing` to a v56 peer that converted nothing. `all` becomes `all` with the switch on,
  `tokens` becomes `missing` with the switch on — the reader's answer on 2026-09-28, since of the
  three modes that can carry the switch it adds the fewest wishes nobody asked for — and `missing`,
  `other` and `off` keep `0`. `capture::install` puts the triggers back right after `migrate_user`,
  and `the_v57_conversion_is_not_captured` pins both halves. On the `decks` capture spec, with a
  history row, a place on `deck_undo::DECK_FIELDS` and a seat in `duplicate_deck` — the mode's
  rules. One `ADD COLUMN`, no index. It owes **`UNDO_V57`**, which drops the capture triggers before
  the column for `UNDO_V56`'s reason and does not convert the mode back, and which was the head of
  every chain until v58's `UNDO_V58` landed above it.
  **v58 adds `decks.todos TEXT NOT NULL DEFAULT ''` and `decks.todos_open INTEGER NOT NULL DEFAULT
0`** (2026-09-29, [issue #672](https://github.com/Msgaihede/mtg-grimoire/issues/672),
  [the deck to-dos spec](../superpowers/specs/2026-09-29-deck-todos-design.md) §4) — a deck's
  to-do checklist, in the dialect `todoMarkdown.ts` reads (`''` is no list), and whether the
  editor's To-do band is expanded. **Two columns and not a table**, because one list to a deck is a
  column's shape: a table would owe the synced-table census, a uid and a grain, where these inherit
  the deck's delete cascade, its change mask and its capture trigger. Otherwise v56's rules: **both
  on the `decks` capture spec** (per-field last-writer-wins, so a to-do edit and a rename on two
  devices both survive, while two devices editing one list apart keep the later write whole), on no
  history row and no `deck_undo::DECK_FIELDS`, and **not carried by `duplicate_deck`**, so a copy
  starts with no list and a shut band. `todos_open` is `notes_open`'s twin and `DEFAULT 0` for v43's
  reason, and it syncs where `notes_open` does not, on `tokens_open`'s argument. `todos` rides
  neither `DeckRow` nor `DeckPatch`; `deck_todos.rs` is the only thing that reads or writes it. **No
  trigger comes off**, unlike v57, because nothing here writes a row and an `ADD COLUMN` is no edit
  to capture. Two `ADD COLUMN`s and no index, so neither figure at the top of this page moves. It
  owes **`UNDO_V58`**, for `UNDO_V13`'s loud reason, **at the head of every chain** — `grep -c
'{UNDO_V58}' crates/grimoire-core/src/schema.rs apps/desktop/src-tauri/src/schema/mod.rs` counts the chains plus
  the rung test's own rewind (two files since 2026-10-02: one chain stayed in `src-tauri` with the
  tests that name a module still there), so read that rather than a number here. Like `UNDO_V56`
  it drops the three `decks` capture triggers before its two `DROP COLUMN`s, because `sync_ins_decks` and `sync_upd_decks` read `NEW.todos` and
  `NEW.todos_open` on a fixture that ran `capture::install`, and it drops the columns in the reverse
  of the order the rung adds them. [decks-storage.md](decks-storage.md)'s _Deck to-dos_ has the three
  commands and the compare-and-set. (**v59**, `deck_todo_lists`, has no paragraph here: that
  same section has its rung and its rewind.)
  **v60 adds `sync_orphans`, one row per synced row whose parent was gone when another device's op
  for it was applied** (2026-10-07; the gone-reversal the light app's step 6.5b found, PR #829,
  which [sync.md](sync.md) carried under _What is still owed_). `sync_gone` (v54, above) says a
  parent went; this says what `sync_engine::apply` then did with a child that named it — wrote it
  at the root, folded it onto a twin, or built nothing — and keeps what it takes to redo that if
  the parent comes back through add-wins. Until this rung nothing recorded the decision: it is made
  behind the apply guard, so no op says it happened, and a binder a later push resurrected came
  back without the copies that had been filed in it, while their sender kept them there. **One
  table, `WITHOUT ROWID`, and three indexes** — `(tbl TEXT NOT NULL, uid TEXT NOT NULL, parent_tbl
TEXT NOT NULL, parent_uid TEXT NOT NULL, twin TEXT, alias TEXT, state TEXT NOT NULL, PRIMARY KEY
(tbl, uid))`, with `idx_sync_orphans_parent ON sync_orphans (parent_tbl, parent_uid)`,
  `idx_sync_orphans_twin ON sync_orphans (tbl, twin) WHERE twin IS NOT NULL` and
  `idx_sync_orphans_alias ON sync_orphans (tbl, alias) WHERE alias IS NOT NULL`. `(tbl, uid)` is
  the child, one decision to a row; `(parent_tbl, parent_uid)` the gone parent it rests on;
  `twin` the uid of the row a _folded_ child is inside right now, NULL for one that was placed or
  never built, and re-pointed by `apply` whenever that row is renamed; `alias` that row's own
  uid — given up when a fold renamed it to a child's lower one, and held by the entry of
  whichever child's uid the row is wearing — NULL otherwise; `state` JSON whose
  shape is `apply`'s and is spelled nowhere in `schema.rs` (no `json_valid` CHECK). **One index to
  each question the key cannot answer**, since the key leads with the child: a parent coming back
  asks who was waiting on it; a renamed row asks who is lent to it (`WHERE tbl = ?1 AND twin =
?2`); and every group that finds no row under its own uid asks whose old name that is (`WHERE
tbl = ?1 AND alias = ?2`) — which is every new row a pull brings, and unindexed walked the key's
  `tbl` prefix: **2.25 s per 1,000 new rows over 20,000 entries**, measured in review of the
  applier, which is what added the second and third index and the `twin` column to a rung first
  written with one. **Those two are partial** because almost every row has neither a twin nor an
  alias; ⚠️ a partial index serves only a query whose own terms rule a NULL out, which `= ?` does
  and `IS ?` does not (checked through node:sqlite 3.53.0: the `=` form plans `SEARCH … USING
COVERING INDEX idx_sync_orphans_alias`, the `IS` form does not name the index), and
  `the_orphan_table_holds_one_decision_to_a_child_and_finds_them_by_parent` asserts all three
  plans. The composite key is the table, so it brings no autoindex: the figure in
  `the_user_schema_is_byte_identical_to_what_the_ladder_builds` went **88 → 92** (34 tables, 55
  indexes, 3 autoindexes), re-counted off `USER_SCHEMA_SQL` through node:sqlite rather than added.
  **Not synced**, v54's rule: on no capture spec, with no `sync_uid`, off `SYNCED_TABLES` — which
  decisions a device made while a parent was gone is a fact about that device. **Written and read
  by `sync_engine::apply` alone, by hand — there is no trigger**, which is the one place it parts
  from `sync_gone`, and no window draws a row of it. **The rung creates it empty: no backfill is
  possible**, because a decision made before the upgrade was written down nowhere — the child is
  at the root like any row the reader filed there, and nothing tells the two apart. It owes the
  same eight things `sync_gone` did ([sync.md](sync.md) lists them): the rung, its
  `USER_SCHEMA_SQL` lines, `schema::TABLES`, the mirror's decided-about list,
  `changes::WRITTEN_BY_THE_APP` (the eighth `WITHOUT ROWID` user table), `packages/ui/lib/userTables.json`,
  `TABLE_KEYS` as `sync_orphans: []`, and **`UNDO_V60` at the head of every rewind chain, ahead of
  `UNDO_V59`** — `grep -c '{UNDO_V60}' crates/grimoire-core/src/schema.rs
apps/desktop/src-tauri/src/schema/mod.rs` counts them (31 on the day: thirty chains and the rung test's own
  rewind). `UNDO_V60` drops the three indexes and then the table and **has none of `UNDO_V54`'s
  ⚠️**: with
  no trigger naming the table, a fixture that ran `capture::install` rewinds it like any other.
  One more site than `sync_gone` had on its day: **`archive::replace` clears it on a restore**,
  beside `sync_gone` — once, at the top, since nothing refills it while the user tables are
  emptied — because it describes the discarded database, by uids the restored rows may carry too.
  It is not in an archive at all: `archive::tables()` leaves out every `sync_*` table.
  ⚠️ **The rung moves `USER_SCHEMA_VERSION`, and sync stamps every op with it** — so, like every
  rung, a v59 peer holds a v60 device's ops until it updates, and `pnpm web:deploy-guard`
  refuses a by-hand web deploy from a tree at 60 until a release carries it.
  **v61 adds `sync_heard`, one row per synced row another device has written — what this device
  remembers of those writes** (2026-10-11, issue #842). `sync_engine::apply` decided
  last-writer-wins and add-wins by folding a page with this device's _own_ op log, and kept no
  stamp for anything another device wrote, so with three devices the second of two pulls won
  whatever its stamp: an older note, an older move and an older delete each beat a newer op heard
  first, on the one device that wrote neither ([sync.md](sync.md), _…and every other device's,
  remembered_). **One table, `WITHOUT ROWID`, no index** — `(tbl TEXT NOT NULL, uid TEXT NOT
NULL, memory TEXT NOT NULL, PRIMARY KEY (tbl, uid))`. `(tbl, uid)` is the row by the uid it
  wears, one memory to a row; `memory` is JSON whose shape is `merge::Memory`'s and is spelled
  nowhere in `schema.rs`, `sync_orphans`' `state` exactly. `apply` asks by row, and its one walk —
  the cycle-break's, over a folder table's memories — asks by the key's `tbl` prefix, so the key is
  the only index it needs; the figure in `the_user_schema_is_byte_identical_to_what_the_ladder_builds`
  went **92 → 93** (35 tables, 55 indexes, 3 autoindexes). **What it costs** is the issue's own
  estimate: a row for every row a peer has written, about the size of that row — each distinct
  stamp stored once and named by index, so an insert's twenty fields share one: measured **596
  bytes** for a copy and **204** for a binder (debug, a 32-character device id), where a stamp
  spelled beside every field was most of the row. What the peer's own `sync_ops` already holds of
  it, once, folded rather than per op. On
  `sync_orphans`' footing everywhere else: not synced, written and read by `sync_engine::apply`
  alone by hand with no trigger, drawn by no window, `changes::WRITTEN_BY_THE_APP` (the ninth
  `WITHOUT ROWID` user table), the mirror's decided-about list, `packages/ui/lib/userTables.json`,
  `TABLE_KEYS` as `sync_heard: []`, `archive::replace` clearing it beside `sync_orphans`, and
  **`UNDO_V61` at the head of every rewind chain, ahead of `UNDO_V60`**. **The rung creates it
  empty and backfills nothing**: the ops applied before the upgrade were consumed and the
  watermark passed them, so a row's memory starts with the first op applied to it after the climb.
  **v62 adds `decks.tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags))`** (2026-10-11,
  [issue #834](https://github.com/Msgaihede/mtg-grimoire/issues/834)) — the reader's own free-text
  tags for a deck, a JSON array of strings, `collection_entries.tags`' declaration word for word.
  **A column and not a table**, v58's argument without v59's reversal waiting behind it: a tag is a
  word, so there is no row for a uid to name and no table of tags at all. **On the `decks` capture
  spec as one field**, so last-writer-wins takes the whole list — two devices tagging one deck
  while apart keep the later one — and the `CHECK` is `json_valid` and nothing narrower, so no
  shape a newer build sends is refused at apply; `deck::read_tags` reads what it can. With a
  history row (`tags`, both lists), a place on `deck_undo::DECK_FIELDS` and a seat in
  `duplicate_deck`, v57's rules. One `ADD COLUMN`, no index, **no trigger off** (it writes no row),
  so neither figure at the top of this page moves. It owes **`UNDO_V62`** at the head of every
  chain, ahead of `UNDO_V61` — the same `grep -c` over `'{UNDO_V62}'` counts them (34 on the day:
  the thirty-two that carried `UNDO_V61` and the two rung tests' own rewinds) — which drops the three
  `decks` capture triggers before the column for `UNDO_V56`'s reason. One fixture moved with it:
  `a_rewind_from_v59_lands_on_v58s_exact_shape` reads head's `decks` tail as `todos_open` **and**
  `tags`. [decks-storage.md](decks-storage.md)'s _Deck tags_ has the read, the tidy and the
  history row. Like every rung it moves `USER_SCHEMA_VERSION`: a v61 peer holds a v62 device's ops
  until it updates.
  **v63 adds `trades` and `trade_lines`, the two tables behind the Trade page** (2026-10-11,
  issue #363). A trade is a name, a marketplace, a percentage for each side, a status
  (`open`, `finished`, `archived`) and what its finishes did; a line is one printing in one
  finish on one side, with a quantity, where it came from, and a `unit_price` that is NULL while
  the trade is open and the price it closed with afterwards. Both are rowid tables with CHECKed
  vocabularies and one index, `idx_trade_lines_trade`; a line's `card_id` is a soft reference
  and it carries its own name, set and number so it outlives its printing. **Neither syncs, and
  the mirror writes neither**: absent from `SYNCED_TABLES`, no `sync_uid`, on the mirror's
  ignored list, and in `TABLE_KEYS` under the one `["trade"]` root. The byte-identity figure went
  **93 → 96** (37 tables, 56 indexes, 3 autoindexes), `UNDO_V63` heads every rewind chain, and the
  rung creates both empty. [trades.md](trades.md) is the record.
  **v65 adds `scan_batches` and `scan_batch_lines`, the Scanner's history** (2026-10-14,
  issue #989). A batch is one press that put the review tray away — `filed` by Add to collection
  or `archived` by Archive — with a name (`Scan N`), the folder an Add filed into (a soft id and
  the folder's name beside it) and the condition it filed at; a line is one printing in one
  finish with a quantity, carrying its own name, set and number so it outlives its printing.
  v63's shape for v63's reasons: two rowid tables with CHECKed vocabularies and one index,
  `idx_scan_batch_lines_batch`; **neither syncs, and the mirror writes neither** — absent from
  `SYNCED_TABLES`, no `sync_uid`, on the mirror's ignored list, and in `TABLE_KEYS` under the one
  `["scanHistory"]` root. The byte-identity figure went **96 → 99** (39 tables, 57 indexes, 3
  autoindexes), `UNDO_V65` heads every rewind chain, and the rung creates both empty — the stored
  tray is not history. [card-scanner.md](card-scanner.md)'s _Scan history_ is the record.
  **v66 adds `wish_snapshots`, the wishlist's holding per day** (2026-10-24, issue #1378) — one
  row per wish per marketplace, keyed by the wish (the pinned printing, or `oracle:` and the
  oracle id for any printing) and its finish (or `any`), with the printing that priced it, the
  Wishlist value widget's unit price (NULL where unquoted) and the copies wanted. Written by
  `price_history::snapshot` beside `price_snapshots`, in one transaction and by its rules, and
  read by `value_history::wishlist_history` for the home page's Wishlist value graph.
  `price_snapshots`' footing: `WITHOUT ROWID`, one index (`idx_wish_snapshots_wish`, the
  thinning's probe), not synced, on the mirror's ignored list and the desktop's
  `WRITTEN_BY_THE_APP`. The byte-identity figure went **99 → 101** (40 tables, 58 indexes, 3
  autoindexes), `UNDO_V66` heads every rewind chain, and the rung creates it empty.
  [home-page.md](home-page.md) §14 is the record.
  **v68 adds `custom_widgets`, the reader's own home-page widgets** (2026-10-30) — one row per
  widget: a name, a description, a GraphQL query over the read graph, a json-render spec as JSON
  text (`CHECK (json_valid(spec))`, the one CHECK) and the footprint it is placed at, written by
  `grimoire_core::custom_widgets` (four table commands, `custom_widgets` and
  `custom_widget_create`/`_update`/`_delete`, with desktop wrappers) and by the desktop MCP
  server's `widget_create`. **Device-local, the owner's decision**: not synced (absent from
  `SYNCED_TABLES`, no `sync_uid`, no capture spec) **but in the full export**, since `archive`
  carries every user table but sync's own. A rowid table with no index, on the mirror's ignored
  list. The byte-identity figure went **101 → 102** (41 tables, 58 indexes, 3 autoindexes),
  `UNDO_V68` heads every rewind chain, and the rung creates it empty.
  [generated-widgets.md](generated-widgets.md)'s _Stored custom widgets (Rust)_ is the record.
  **v69 adds `decks.draft`, the unsaved draft deck's flag** (2026-11-02, issue #1467) —
  `INTEGER NOT NULL DEFAULT 0`, appended last, 1 on the deck Draft & Packs' _Build deck_ makes
  until the reader presses _Save deck_. **The flag is what keeps a draft separate**: out of every
  deck list, search, picker, home widget, mirror, share and integration, and **off sync** — the
  capture triggers of `decks` and of every table whose parent chain reaches it emit nothing for a
  draft's rows (the uid mint still runs), a discard deletes it under suppressed capture, and the
  save clears the flag and announces the whole subtree as if newly created. Not itself a synced
  field, not on any history row or undo list, not carried by `duplicate_deck`. **The rung also
  deletes `app_meta` `draft_decks`**, the retired list of unsaved draft decks, and **backfills
  nothing from it**: the decks that list named were captured when they were made and their peers
  hold them, so marking them drafts now would hide them on one device alone and re-announce them
  on a save, doubling every counter delta their rows carry. One `ADD COLUMN`, no index, no table,
  so neither figure at the top of this page moves. **`UNDO_V69`** heads every rewind chain and is
  `UNDO_V62`'s ⚠️ ten tables wide: it drops the three capture triggers of `decks`,
  `collection_folders`, `deck_audit`, `deck_cards`, `deck_categories`, `deck_notes`,
  `deck_note_cards`, `deck_todo_lists`, `deck_token_printings` and `deck_tokens` before the column,
  because those triggers read `decks.draft` and SQLite refuses a `DROP COLUMN` a trigger names.
  Two fixtures moved with it: `a_rewind_from_v59_lands_on_v58s_exact_shape` and
  `v62_gives_every_deck_an_empty_tag_list_behind_a_json_check` read head's `decks` tail as ending
  in `draft`. [decks-storage.md](decks-storage.md)'s _Draft decks_ has the readers.
  **v70 adds `deck_parked_copies`, the copies a switch to Virtual parked** (2026-12-06, issue
  #1768) — one row per collection row a deck's group held when it was switched to Virtual:
  `deck_id` (`ON DELETE CASCADE`), `COLLECTION_GRAIN`'s terms minus the folder, and the quantity
  (`CHECK (quantity > 0)`). Written by `deck::park_deck_group` before the copies are filed into
  `Recently removed`, read and cleared by `deck::reclaim_parked_copies` when the deck stops being
  Virtual — the press and its Ctrl+Z alike — so the switch back takes every copy still waiting
  there back into the deck. **Device-local**, v68's footing: not synced (the copies travel as the
  `collection_entries` rows they are; a switch back on another device makes an empty group, as
  every switch did before), in the full export, on the mirror's ignored list. A rowid table with no
  index. The byte-identity figure went **102 → 103** (42 tables, 58 indexes, 3 autoindexes),
  `UNDO_V70` heads every rewind chain, and the rung creates it empty.
  [decks-storage.md](decks-storage.md)'s virtual section is the record.
  **v25 makes the collection's folders the physical ledger of where every card sits.** It inserts
  the single `Recently removed` folder and one `deck` folder per deck (**archived decks
  included** — archiving is a flag and an archived deck still holds its cards), converts every
  `deck_allocations` row into a placement in the owning deck's group, and only then drops
  `deck_allocations`, `decks.is_built` and the `app_meta` row above. **Order is the whole of its
  correctness**: dropping the ledger before reading it destroys the only copy of what is being
  converted. The conversion is in **Rust rather than SQL, because it splits rows** — one statement
  cannot both create the placement and reduce the row it came from — takes `min(claim, row)`
  because the old ledger could out-claim a row later stepped down, walks claims **ascending by
  `id`** (first-claim-first-served, since a claim could overlap and a placement cannot), and
  carries **every provenance column** onto the placement so a deck's copies keep their condition,
  price and acquisition story. What shipped is
  [collection-folders.md](collection-folders.md); the deck side is
  [decks-storage.md](decks-storage.md).
  **It is the first rung on this ladder that takes something away**, which is why `UNDO_V25` has
  to put a table _back_ and why its tests start from a real v24 database (`v24_database`) rather
  than a fresh install — a fresh install has no claims to convert. `DROP TABLE` takes
  `idx_deck_allocations_grain` and `idx_deck_allocations_entry` with it, so neither is named; and
  `ALTER TABLE decks DROP COLUMN is_built` was only safe because nothing indexes that column,
  SQLite refusing `DROP COLUMN` on an indexed one — a failure that would have landed at a real
  reader's first upgrade and in no test starting from a fresh database.
  **v24 gives the collection the wishlist's filing cabinet** — `collection_folders` (nesting on
  `parent_id … ON DELETE CASCADE`), `collection_entries.folder_id`
  (`… ON DELETE SET NULL`), `idx_collection_folder`, and a **rebuilt** `idx_collection_grain`
  carrying `coalesce(folder_id, 0)` as its **eleventh** term.
  [Issue #215](https://github.com/Msgaihede/mtg-grimoire/issues/215); the design is
  [the collection-folders spec](../superpowers/specs/2026-08-23-collection-folders-design.md) and
  what shipped is [collection-folders.md](collection-folders.md).
  Every trap v23 paid for is live again and is not re-argued here: the index is **rebuilt rather
  than widened** (no `ALTER INDEX`, and the `DROP` first or the widening is a silent no-op on
  exactly the machines that already carry the narrow one), the `ADD COLUMN` is **probed for**
  through `pragma_table_info('collection_entries')` rather than guarded, and there is **no
  backfill** — NULL is the root, so the upgrade is invisible until the reader makes their first
  folder.
  **Three things about this rung are its own.**
  It carries **two columns and two partial unique indexes that nothing writes yet** — `kind`
  (`user|deck|removed`) and `deck_id`, with `idx_collection_folder_removed` and
  `idx_collection_folder_deck` — because the spec's single rung could not ship: it dropped
  `deck_allocations`, which was the app's only source of owned/missing until v25 replaced it.
  Creating the unused columns there is what let **v25** be inserts, a conversion and drops with no
  `ALTER TABLE` at all, and the partial index on `kind` is what makes v25's single `removed`
  insert also the assertion that there is exactly one.
  It has a **third `ON DELETE` action**, which neither of the other two cabinets has:
  `collection_folders.deck_id` CASCADEs onto `decks`, because a folder that _stands for_ a deck has
  no meaning once that deck is gone — the opposite of what the folder's contents get.
  And **one of its statements is not additive**, which is the one to read twice before rewinding
  anything: `DELETE FROM collection_entries WHERE quantity = 0` — the rung paying for a state that
  stops being reachable. A stored zero was a placeholder for a printing the reader owns none of,
  and with a folder in the grain it is indistinguishable from a row somebody filed and emptied. It
  is the one thing here a rewind cannot give back, and it reverses a rule this repo had written
  down: the row's condition, purchase price, acquisition story, notes and tags go with it.
  `CHECK (quantity >= 0)` stays — a stepper still passes through zero within a session.
  **v23 gives the wishlist the deck gallery's filing cabinet** — `wishlist_folders` (nesting on
  `parent_id … ON DELETE CASCADE`), `wishlist_entries.folder_id`
  (`… ON DELETE SET NULL`), `idx_wishlist_folder`, and a **rebuilt** `idx_wishlist_grain`
  carrying `coalesce(folder_id, 0)` as its fourth term.
  [Issue #165](https://github.com/Msgaihede/mtg-grimoire/issues/165); the design is
  [the wishlist-folders spec](../superpowers/specs/2026-08-22-wishlist-folders-design.md).
  The two `ON DELETE` actions are `deck_folders`' verbatim and say what a folder is: a folder
  inside a deleted folder has nowhere else to be, and a wish is the reader's shopping list
  rather than a thing they filed away. NULL is the root, so **there is no backfill and the
  upgrade is invisible** until the reader makes their first folder — the one shape of
  `ADD COLUMN` that owes neither a fence nor a backfill under the rule v22 was paid for, because
  the unset value is the answer rather than a lie a `DEFAULT` is telling.
  The index is **rebuilt rather than widened** because SQLite has no `ALTER INDEX`, and the
  `DROP` has to come first or the widening is a silent no-op on exactly the machines that
  already have the narrow one. **The `ADD COLUMN` is probed for rather than guarded**:
  `IF NOT EXISTS` exists on `CREATE TABLE` and `CREATE INDEX` and on neither half of
  `ALTER TABLE`, so the step asks `pragma_table_info('wishlist_entries')` first — which it must,
  because `UNDO_V23` cannot take the column back off (SQLite refuses `DROP COLUMN` on a column
  an index names, and this one is the grain's fourth term), so every rewound fixture re-enters
  the step already carrying it.
  **v22 writes no shape at all — it repairs one column's contents**, and it is the first rung
  here that does. v20 added `oracle_tags.slug_norm` with `ALTER TABLE … ADD COLUMN`, which
  cannot add a `NOT NULL` column without a default, so every row an existing database carried
  over read `''`. That step argued the value was never read, because a refresh drops and rebuilds
  the taxonomy wholesale — and it is wrong by up to a week, which is
  `tags::oracle::REFRESH_INTERVAL_SECS`. `tags::query` matches every typed needle against exactly
  that column, so between the upgrade and the next refresh **every oracle tag search answered
  nothing**: no error, nothing in `error_log`, the rail still listing the tags the box could not
  find (it reads `slug`), and the art taxonomy — created empty by the same step, so ingested in
  full at the first launch — working perfectly beside it. That is
  [issue #180](https://github.com/Msgaihede/mtg-grimoire/issues/180), and it is the shape of
  failure a `DEFAULT` on a column only an ingest can fill will produce every time.
  `backfill_oracle_slug_norm` recomputes it through `tags::normalize` — **the same function the
  ingest writes the column with, and there is one copy of that rule deliberately**: a second
  normalisation spelled in SQL would leave both halves self-consistent, the search wrong, and no
  test in either half failing. It is also not expressible in SQLite, which cannot walk a string
  to strip non-alphanumerics. Recomputed rather than waited for because a refresh is not
  something this app can promise: a machine that cannot reach Scryfall is a supported state.
  **`oracle_tags.id` is deliberately not backfilled and cannot be** — it is Scryfall's uuid and
  nothing derives it — so a mute stays refused-in-words until the next refresh, which is the
  state `tags::query::not_muted`'s `id <> ''` clause and `tag_mute`'s refusal already exist for.
  **v21 rebuilds one table and takes one column off it**, and both halves of that sentence are
  the feature: the label store loses `deck_id` and gains `name_key`, so a label belongs to no deck
  and its grain (`DECK_LABEL_GRAIN`) becomes one name, app-wide. **The rung's own SQL still says
  `deck_tags`** — that is the table it built, and v33 is the rung that renames it;
  `globalise_tags` describes a shape no database between v21 and v33 ever had if it is edited.
  `label_name_key` is what "one name"
  means — NFC, Unicode lowercase, NFC again — computed in Rust and **stored**, because SQLite
  cannot answer it: `COLLATE NOCASE` folds ASCII and nothing else, and the bundled build carries
  no normalisation at all. That is the one dependency the rung added, `unicode-normalization`.
  **Three things about the step are worth knowing before touching it.** The survivor of a merge
  is the row worn by the most **copies** (then `updated_at`, then the lowest id) and it **keeps
  its own id**, so every `deck_cards.tag_id` (`label_id` since v33) and every audit row that
  already named it still
  does — only the losers are remapped. The rebuild carries the labels across the drop **by hand**
  (`deck_tags_carry`), because under `PRAGMA foreign_keys=ON` a `DROP TABLE` on a _parent_ runs
  an implicit `DELETE FROM` that fires that column's own `ON DELETE SET NULL` — which
  would strip the label off every card in every deck and leave a perfectly-shaped empty answer
  behind it — and
  the pragma cannot be turned off to dodge that, since toggling `foreign_keys` is a documented
  no-op inside a transaction and `migrate` is always inside one. And it **deletes every
  `deck_undo` row**: a step names label ids (`Op::Labels` directly, every _card_ step through
  `CardRow::label_id`), so one could restore a card's label as a foreign key resolving to nothing,
  or re-insert a name another deck now holds, which the new grain refuses. `deck_audit` is left
  alone — the history still reads in full, and only the arrows lose their charge, once.
  v20 adds **six tables, two columns, five indexes and a replay that moved**, and every one of
  them is named below — a bare count is the thing that rots here, and a list is not.
  Five of them: `art_tags`, `art_tag_parents`, `art_taggings`, the closure `art_tag_illustrations`
  and the watermark `art_tag_meta` — Scryfall Tagger's _art_ taxonomy, a parallel set rather than
  a `kind` column on the oracle five, because an art tag is a fact about an **illustration** and a
  single table would need a key that is an `oracle_id` on some rows and an `illustration_id` on
  others. The sixth is the user table `muted_tags` (`namespace, tag_id, slug, muted_at`),
  deliberately outside both `*_TAG_TABLES` lists: those are what a refresh drops and rebuilds
  wholesale, and a reader's mutes must survive one.
  The two columns are `oracle_tags.id` and `oracle_tags.slug_norm`, both
  `TEXT NOT NULL DEFAULT ''` — the default is what makes `ADD COLUMN` legal on a `NOT NULL`
  column, and it is why `tags::query`'s not-muted clause is `{alias}.id <> ''`: without that
  fence one `muted_tags` row with an empty `tag_id` would equal every un-refreshed row and take
  the whole oracle taxonomy off the page silently. Neither staging twin carries the default.
  The five indexes are `idx_cards_illustration`, which joins `CARDS_INDEXES`, plus the **four**
  in `TAG_INDEXES_SQL`: `idx_art_tags_norm` and `idx_oracle_tags_norm` over the two `slug_norm`
  columns the type-ahead matches against, and `idx_art_tag_illustrations_slug` and
  `idx_oracle_tag_cards_slug` over the two closures the reach count scans. **Those two
  constants are the census** — read them rather than this sentence. The arithmetic that keeps
  the number honest is `UNDO_V20`'s: three of the five come down by hand and two ride along on
  the `art_*` tables being dropped. The four sit beside the tables rather than in them, because
  both live tag tables are renamed over by a swap.
  **This sentence said _three_ on the day it was written**, and it is worth leaving the scar:
  the paragraph below it already said four, `UNDO_V20` already said five, and the count still
  went in wrong — inside the entry that opens by warning about exactly this. A number nobody
  can go red over is a number to name a constant instead of writing down.
  **And v20 takes the `CARDS_INDEXES` replay over from v10** — the ladder's standing rule, since
  the list describes `cards` at head and v20 is the newest step to touch it. A database sitting
  anywhere above v10 would otherwise never be handed `idx_cards_illustration`.
  **`TAG_INDEXES_SQL` is also replayed at the tail of `migrate`, outside the ladder and from every
  version, and that one is fatal** where `prepare_database`'s other repairs merely log. The reason
  is a measurement rather than caution: `tags::query` counts a tag's reach with a correlated
  `count(*)` over the closure — **49 ms** with `idx_art_tag_illustrations_slug` and **531 seconds**
  without it, 11 531 candidate tags against a 951 499-row scan each, on a release build
  2026-08-20. A database missing it does not get a slow Tags page; it gets a window that stops
  responding on the first keystroke in the tag box, and nothing about that symptom points here.
  A rung fires once and in one direction; an interrupted swap, a restored older data folder or a
  future rename all lose an index a rung already spent. Every statement is
  `CREATE INDEX IF NOT EXISTS`, so an ordinary launch pays four catalog lookups.
  The corpus figures behind all of it:
  [the art-tags research](../superpowers/research/2026-08-20-scryfall-art-tags.md).

- v19 adds one column and rebuilds one index — `deck_cards.finish`
  (`NULL | 'foil' | 'etched'`, CHECKed) and `idx_deck_cards_grain` widened with
  `coalesce(finish, '')`. **A deck card names a finish**, which reverses the rule that had held
  since v5: foil is a _finish of a printing_ in Scryfall's model rather than a printing, so
  53 224 of 107 337 paper printings carry one under the same id and wanting the shiny copy was a
  thing the model had no way to say. **No backfill** — the column is nullable and NULL is the
  regular copy, which is what every existing row already meant — and the `coalesce` is
  `COLLECTION_GRAIN`'s device for its reason: SQLite treats NULLs in a UNIQUE index as
  _distinct_, so the bare column would have stopped every regular add folding into the row
  already there. It is the **first rewind on this ladder that has to drop an index first**
  (SQLite refuses `DROP COLUMN` on an indexed column), so `UNDO_V19` is three statements, and
  `DECK_CARD_GRAIN` leaves
  `every_plain_grain_constant_names_the_index_the_head_schema_carries` to join the two grains
  held to their indexes by their `ON CONFLICT` targets instead. **It also settles a claim this
  file made twice**: `ALTER TABLE … ADD COLUMN` _can_ carry a CHECK, and it is enforced — which
  is why the v18 entry below no longer gives that as the reason its own two columns have none.
  **It was written as v18 and landed as v19**, which is this ladder's own collision rule doing
  its job: the game columns were written on another branch against the same head of 17 and
  merged first. The whole design:
  [the spec](../superpowers/specs/2026-08-17-deck-card-finish-design.md).
- **v18 adds two columns and re-seeds one table** —
  `format_specs.games TEXT NOT NULL DEFAULT 'paper,arena,mtgo'` (which platforms each format is
  playable on, a comma-joined list of `schema::GAMES`) and
  `decks.game_key TEXT NOT NULL DEFAULT 'any'` (which platform a deck is for, `schema::DECK_GAMES`).
  The deck's answer is a **filter over the format picker** and nothing else: it narrows which
  formats every format select offers, and `pickerFormats`' `keep` folds the deck's own format
  back in, so a Modern deck set to Arena still says Modern. Rust supplies both facts and draws
  no conclusion; the narrowing is `packages/ui/features/decks/useFormatSpecs.ts`'s.
  **`'any'` is a stored sentinel rather than a NULL**, `default_category_id`'s argument one rung
  down: `DeckPatch` writes `coalesce(?n, column)`, so a bound NULL means _leave it_ and a
  nullable column could never say "back to Any". Neither column carries a CHECK — not because
  `ADD COLUMN` cannot add one, which is what this said until v19 and is false, but because the
  fence belongs where a caller can reach: `deck::valid_game` is Rust's on the one of the two a
  command parameter reaches, and `format_specs.games` needs none because only the seed writes it.
  **The step also forced the format seed to split in two.** `FORMAT_SPECS_SEED_V5` is now frozen
  history — what v5 wrote, replayed by every fresh install long before this column exists — and
  `FORMAT_SPECS_SEED` is head, carrying `games`, re-run here with `INSERT OR REPLACE`. Leaving
  one constant was not available: a head seed naming `games` fails at v5 on a new machine, and a
  head seed _not_ naming it would silently reset every row's platforms to the DDL default the
  next time a migration corrected any other cell.
  `the_head_format_seed_agrees_with_v5_on_every_shared_cell` compares the two column by column,
  which is what keeps the split from becoming two opinions about the other fifteen cells.
- v17 adds one table — `deck_undo`, the deck editor's undo journal: one step
  per deck write, keyed 1:1 to the `deck_audit` row it reverses, with a nullable `undone_at` that
  is the cursor. A **sibling** of the history rather than a column on it, because `deck_audit` is
  append-only and read whole every time the drawer opens while a step for a deleted category
  carries the rows the CASCADE took. Its DDL is `CREATE TABLE IF NOT EXISTS`, so `UNDO_V17` is
  owed for `UNDO_V14`'s quieter reason rather than `UNDO_V13`'s — a fixture that forgot it would
  still migrate, and would simply have stopped describing the version it is named for. The whole
  design: [decks-storage.md](decks-storage.md).
- v16 adds one column — `decks.default_category_id INTEGER NOT NULL DEFAULT 0`,
  **which of the deck's own categories an add that names no pile lands in**. It is the deck
  editor's old "Add to" answer, which lived in a `useState` in `DeckEditor` and a select on the
  docked search panel until 2026-08-15: a reader who pointed it at their Sideboard lost the choice
  the moment they closed the deck, and the _other_ surface it governed — the toolbar's quick-add
  field — drew no control at all. It is asked in the deck settings dialog now, beside the format
  and the folder.
  **`0` is `Auto` and is a value rather than an absence**, which is the whole of why this is a
  `NOT NULL` sentinel and not a nullable foreign key. Three things follow. `deck_categories.id` is
  an `INTEGER PRIMARY KEY`, so rowids start at 1 and no pile can ever collide with the sentinel —
  the frontend already rested on that, spelling it `AUTO_CATEGORY`, and Rust now spells the same
  number `deck::AUTO_CATEGORY`. `DeckPatch` writes `coalesce(?n, column)`, where a bound NULL means
  _leave it alone_, so a nullable column would have needed a command of its own to say "back to
  Auto" — `decks.folder_id`'s exact problem, and `deck::set_folder` is the price it pays. And **the
  cost is that `ON DELETE SET NULL` cannot do the clean-up**, so two sites do it by hand and are
  named at the step: `deck_meta::delete_category` puts a deck filing by the deleted pile back to
  `0` in the transaction that deletes it, and `deck::duplicate_deck` **remaps** the id onto the
  copy's own categories — a verbatim copy would point the duplicate at a pile of the original,
  which breaks nothing and files every add into a deck the reader is not looking at.
  **The `DEFAULT` is the whole of the upgrade's promise and there is no backfill**, because there
  is nothing to recover: the value it would recover was never stored anywhere, and every deck that
  predates the column opens exactly where the editor used to open. Rust owns one fence — a non-zero
  id must name a category **of this deck** (`category_of_deck`), since nothing in the DDL says so —
  and knows nothing about what Auto _does_: `autoCategoryFor` reads Oracle tags and is TypeScript's.
  The step touches `cards` not at all, so like v8, v9, v11, v12, v13, v14 and v15 it neither needs
  the `CARDS_INDEXES` replay nor takes it over, and owes no `cards_fts` rebuild.
- v15 adds `deck_categories.origin`
  (`TEXT NOT NULL DEFAULT 'user'`) — **who made the pile**: `'auto'` is the app, filing a card it
  had to invent a column for, `'user'` is the reader pressing "New category", and the four seeded
  zones count as the reader's. TypeScript hides an _empty_ `auto` pile and always draws a `user`
  one; Rust records the fact and concludes nothing from it. **No CHECK** (`ALTER TABLE ADD COLUMN`
  cannot add one, `decks.last_variant`'s constraint) and **no Rust fence either**, which is the
  deliberate difference from `last_variant`: `origin` is never a caller's value — four INSERTs
  inside the crate write it (`deck_meta::category_for_name` → `'auto'`,
  `deck_meta::create_category` → `'user'`, `deck_meta::ensure_predefined_categories` → `'user'`,
  and `deck::duplicate_deck`, which **copies** the source pile's answer rather than re-deciding
  it) and no command parameter reaches it. **The point of storing it is that `category_for_name`
  finds before it creates**: `DECK_CATEGORY_GRAIN` is `(deck_id, variant, name)`, so a reader's own "Ramp"
  is found rather than re-made and keeps `'user'` forever, which is exactly the case a rule driven
  off the _name_ — "Ramp", "Draw", "Removal", "Land" are what people call their own piles — gets
  wrong. The backfill is a **one-time frozen guess**: `kind = 'main'` plus one of the 22 names
  `autoCategoryFor` could answer with on the day it shipped (the 13 functional buckets, the 8 type
  buckets, `Uncategorised`), spelled as literals and deliberately **not** kept in step with
  TypeScript's list, for `PREDEFINED_CATEGORIES`' reason. **That divergence is real rather than
  theoretical since 2026-08-16**: the rule's fallback was renamed to `Uncategorized`, with a `z`,
  and this step still says `Uncategorised` because it is a record of what the rule answered on the
  day it ran — a machine that has already run v15 never runs it again, so editing the literal here
  would describe a backfill nobody performed. Nothing is stranded by the split: `category_for_name`
  writes `'auto'` for any pile it invents, so a `Uncategorized` pile made after the rename is
  marked correctly without this step's help. **`Main deck` is not on it** — that is
  the v8 migration's own pile, holding real cards. Both ways of being wrong are mild and
  self-correcting: a mis-marked pile either hides until a card is added or draws until the reader
  deletes it, and neither loses a card. The step touches `cards` not at all, so like v8, v9, v11,
  v12, v13 and v14 it neither needs the `CARDS_INDEXES` replay nor takes it over, and owes no
  `cards_fts` rebuild.
- v14 adds Scryfall's Oracle Tags: `oracle_tags` (`slug` PK, label,
  description), `oracle_tag_parents` (`child_slug, parent_slug` — **many parents per child**,
  684 of 4 521 tags have several), `oracle_taggings` (`oracle_id, slug, weight, annotation`)
  and `oracle_tag_cards` (`oracle_id, slug`), all four `WITHOUT ROWID` with no index but their
  own primary key, plus a one-row `oracle_tag_meta` watermark (`etag`, `updated_at`,
  `ingested_at`, `checked_at`, `tag_count`, `tagging_count`). **`checked_at` is separate from
  `ingested_at` for `sync_meta.last_check_at`'s reason**: a 304 leaves the rows alone, so only
  the "when did we last ask" stamp may move — without it a taxonomy that is simply up to date
  reads as due on every launch and spends one API call per start to learn nothing. `oracle_tag_cards` is the **closure** — every
  tag a card holds _and_ every ancestor of those tags, flattened once at ingest — and it is
  the only one the app reads at query time, as a prefix scan per card. Measured live
  2026-08-14 over that day's file: 4 521 tags · 926 roots · **684 with more than one parent** ·
  max depth 5 · no cycles and no dangling parent ids (neither of which the ingest assumes) ·
  229 633 taggings over 35 969 distinct oracle ids · `weight` is `median` on 99.74 % of them
  and nothing branches on it. `oracle_id` is a **soft** reference like every other reference to
  `cards` in this schema, and the step touches `cards` not at all — so, like v8, v9 and v11, it
  neither needs the `CARDS_INDEXES` replay nor takes it over, and it owes no `cards_fts`
  rebuild. The four tables are filled through `oracle_tag_*_staging` and promoted by one rename
  transaction that carries the watermark with it: a half-populated closure is the one state a
  reader must never see, because a card whose ancestors landed and whose siblings did not
  simply reads as not being in that category.
- **`legal_mask` is Scryfall's `legalities` object as one integer, and its key order is
  frozen.** `legalities::LEGALITY_KEYS` is 23 keys and bit _k_ is `LEGALITY_KEYS[k]` — **bit
  positions are stored data**, held in every `cards` row, so reordering the list silently
  reinterprets the whole corpus. Keys may only ever be **appended**: a key Scryfall removes
  keeps its bit and stops being set, a key Scryfall adds sets no bit until it is appended
  _and_ a sync has run. `restricted` counts as playable alongside `legal` — a Vintage search
  that hid Black Lotus would be wrong. It buys two things: a facet pass over the live corpus
  is **16.8 ms against 695 ms** for 23 `json_extract`s per row, and a JSON path cannot be
  indexed while a bitwise test on a column can. **Name the build**: that pair, and every
  other SQL figure this branch added (`filters.rs`'s 40.6/591 ms, `schema.rs`'s 455–505 →
  22–47 ms and +0.89 MB, `index/mod.rs`'s 2 238/62/106–167 ms) was timed 2026-08-11 through
  `node:sqlite` against a **page-for-page online backup** of the live database — SQLite's own
  C, which is compiled the same whether the caller is a debug or a release crate, so the
  fixture is the thing worth naming and a cargo profile would say nothing. It is derived natively by `card_row` from the
  next sync on, so the v9 backfill's `legalities::mask_sql` is the only time it is ever
  computed in SQL. **Verified live 2026-08-11 over the whole 116 695-row corpus**, both ways
  in: the migration backfill and a full fresh ingest each agree with `json_extract` on all 23
  keys, 0 rows disagreeing and 0 NULL masks.
- **Our `legal_mask` migration on a real database is ~7 s of launch, before there is a window
  to say so in.** Measured 2026-08-11 on the live 563 MB / 116 695-row file (debug build,
  67 MB WAL to replay), when the step was still numbered v9: `user_version` flipped **7.0 s**
  after the process started, and the app
  came up on the corpus rather than on "move `mtg.db` aside". That is process start, WAL
  recovery, the `ALTER`, the full-table backfill and the index rebuild together — the
  synthetic 469 MB stand-in the step's own comment quotes measured the backfill alone at
  2.9–5.0 s in a release build, and this is the first time the step has run against real data.
- **`cards.type_mask` is `legal_mask`'s argument one column over, and it is corpus schema 5**
  (2026-09-22, with the card-type filter). `cardtypes::TYPE_KEYS` is eight words — `Artifact`,
  `Battle`, `Creature`, `Enchantment`, `Instant`, `Land`, `Planeswalker`, `Sorcery` — bit _k_ is
  `TYPE_KEYS[k]`, and **bit positions are stored data** on exactly `LEGALITY_KEYS`' terms: the
  list is **append-only**, because reordering it silently reinterprets every row already on disk.
  The reason it is a column at all rather than a `LIKE` on `type_line` is the one `CARDS_INDEXES`
  already measured: `type_line` is not in `idx_cards_collapse`, putting it there "was built and
  measured, and is a straight loss", and a predicate the index cannot answer knocks the collapsed
  group scan into row lookups — **the 455–505 ms against 22–47 ms** band that comment records for
  the other filter columns, taken 2026-08-11 against a page-for-page backup of the live database.
  A bitwise test on an integer stays inside the index. **That band is a figure about this index
  _without_ `type_mask` in it, and nobody has re-measured it with one**: what the extra column
  costs in bytes, in sync time and on the unfiltered browse is unmeasured, and so is a
  type-filtered browse. Quote the 455–505/22–47 ms for _why the column exists_, never for what it
  now costs.
  **The mask answers "does this card have this type", which is a third question and a third
  vocabulary.** `autoCategory.ts` files a card into exactly one bucket (Land first, so Dryad Arbor
  is a land) and `deckBuckets.ts` into exactly one bar (Creature first, so an artifact land heads
  the Artifact bar); those two disagree with each other about Land on purpose. A _filter_ is
  neither: Dryad Arbor (`Land Creature — Forest Dryad`) carries both bits, and a reader pressing
  `Creature` who cannot find an artifact creature has been told a falsehood. Both faces of a
  double-faced card count, because `cards.type_line` holds `Sorcery // Land` and an MDFC land is a
  land to anyone filtering for lands — the one place this rule diverges from the front-face-only
  reading the two deck constants share. Matching is **whole-word and deliberately not a
  substring**: the day anyone appends `Plane` to the list, a substring test matches every
  Planeswalker, and `cardtypes.rs` carries the assertion that keeps that test honest as the list
  grows.
- **Corpus schema 5 is the first corpus rung that _backfills_, and corpus schema 3 and 4 do not
  — the difference is where the data lives, not how thorough the rung is.** `produced_mana` and
  `printed_size` leave every existing row NULL because their data is not in the database: the
  letters live inside a gzip `raw` blob SQL cannot see into, and a printed run size only arrives
  with the next `/sets` fetch. A **type line is already in `cards`**, so there is nothing to wait
  for — and `type_mask` is `NOT NULL DEFAULT 0`, which is what turns the omission from a delay
  into a wrong answer: an un-backfilled column reads as _this card has no type_, and the new
  filter would answer an empty wall on every upgraded database until the next sync. That is the
  fail-closed failure this repo refuses everywhere else, and the rung's own test asserts a
  **non-zero** mask on a seeded Dryad Arbor rather than only that the column arrived — a backfill
  that leaves 0 passes every column-shape assertion ever written. The `UPDATE` runs
  `cardtypes::type_mask_sql`, a SQL mirror of the Rust function pinned against it by
  `the_backfill_sql_and_the_rust_function_agree` over one fixture list of type lines —
  `legalities::mask_sql`'s arrangement exactly, and for its reason: the
  backfill and the ingest are two implementations of one rule, and the only thing stopping them
  drifting is that a build compares them. **Nobody has timed this rung against the real corpus**,
  and a worktree can never show it — its database is built fresh, so the rung it runs is the one
  that repairs nothing. The comparison worth reaching for is the `legal_mask` bullet two above —
  ~7 s of launch on the live 563 MB file, for a full-table backfill and an index rebuild together
  — but that is a _neighbour's_ figure and not this rung's. A launch against a backed-up copy of
  `target/debug/data/corpus.db` is the only thing that settles it.
  **The rung is three statements and the third is the one with a trap.** The `ALTER`, the
  `UPDATE`, and then `DROP INDEX IF EXISTS {schema}.idx_cards_collapse` **before** the
  `CARDS_INDEXES` replay — because every statement in that list is spelled `IF NOT EXISTS`, and
  `CREATE INDEX IF NOT EXISTS` over a name that already exists is a **silent no-op**. Replaying
  the widened definition over a narrow index changes nothing, costs nothing and says nothing,
  on exactly the machines that need the widening; it is v7's rule ("a step that _changes_ a
  definition must `DROP` it first") arriving on the corpus half of the split for the first time.
  It is **shape-gated and not version-gated**, for `migrate_corpus`' standing reason: every
  converted database and every fresh install reaches that function already stamped at head with a
  v26-shaped `cards`, so a version gate would skip the two largest populations and the next ingest
  would die on `table cards_staging has no column named type_mask` — `create_staging` derives
  staging's layout from the live table's own `PRAGMA table_info`. And it owes **no `cards_fts`
  rebuild**: it adds an unindexed column, rewrites none of `name`/`type_line`/`search_text`, and
  renumbers no rowids, which is schema v2's precedent.
- **A migration that touches `cards` must take the `CARDS_INDEXES` replay from the step below
  it**, and `schema::tests::every_version_ends_with_the_same_schema_as_a_fresh_install` is
  what fails if it does not: it migrates a v1, a v6 and a v9 fixture to head and compares
  `cards`' columns _and_ its indexes — by stored SQL, since a narrow and a widened
  `idx_cards_collapse` share a name. **Since v12 it compares `decks`' columns too, in _ordinal_
  order** (`deck_columns`, `card_columns`' counterpart): `decks` has an `ALTER` ladder of its own
  now — v8's three columns, v12's three, v13's one, v16's one and v18's one — and every read of a
  deck row is
  **positional**, so a route that reaches head with the same column _set_ in a different order is
  a `DeckRow` reading the wrong fields with no error anywhere. **Since v15 it compares
  `deck_categories`' columns as well** (`category_columns`), for the half of that reasoning that is
  not about ordinals: mirroring `origin` into v8's `CREATE TABLE` so a fresh install "has it"
  breaks **only** fresh installs, because the v15 `ALTER` then hits a duplicate column — the one
  population no upgrade fixture can stand in for.
  **"Head minus one" is a title that moves between fixtures, not a fixture that is renamed.**
  `schema::tests::the_head_minus_one_fixture_really_sits_one_step_below_head` asserts
  `LEGACY_SINGLE_FILE_VERSION - 1` so the claim and the constant cannot drift apart, and each new step hands
  the title on rather than renumbering the holder: v12 handed it to a new **`v11_database`**, v13
  to a new **`v12_database`**, v14 to **`v13_database`**, v15 to **`v14_database`**, v16 to
  **`v15_database`**, v17 to **`v16_database`**, v18 to **`v17_database`**, v19 to
  **`v18_database`**, v20 to **`v19_database`**, v21 to **`v20_database`**, v22 to
  **`v21_database`**, v23 to **`v22_database`**, v24 to **`v23_database`** and v25 to
  **`v24_database`** — the first one that has to be a _rewind_ rather than a hand-written old
  schema, because v25 is the first rung that takes a table away and a fresh install has no claims
  to convert. The fixtures it
  passes stay exactly where they are, each pinned to
  a literal because each proves something only a database genuinely _at_ that version can —
  `v11_database` to 11, so the step that adds the view-state columns has a database it can
  actually run over, and `v10_database` to 10 before it, for
  `the_v11_step_creates_the_marketplace_price_tables`. `v9_database` is a _different_ claim again
  and is pinned to the literal 9: it **was** the last version below the `CARDS_INDEXES` replay,
  and it kept its number when v20 took that replay over rather than following it — what only a
  pre-v10 database can show is a _narrow_ `idx_cards_collapse` being replaced, which is a fact
  about version 9 and no other. `v19_database` is the last version below the replay now, and
  proving that a machine entering the ladder below it still ends up with every index a fresh
  install has is that fixture's job.
  **A rewind fixture may only undo the steps _above_ where it claims to sit — and it owes a line
  for every one of them whose DDL is not idempotent.** Every rewind fixture —
  `v9_database`, `v10_database`, `v11_database`, `v12_database`, `v13_database`, `v14_database`,
  `v15_database`, `v16_database`, `v17_database`, `v18_database`, `v19_database`, `v20_database`,
  `v21_database`, `v22_database`, `v23_database` — is built the
  same way, because
  only version 1's DDL is frozen and there is no way to _build_ a later database forwards:
  migrate to head, undo by hand, renumber. `migrate` then reads `user_version` once and walks
  every step above it, so each of those steps is **replayed** over the fixture.
  **The forward-built fixtures owe the mirror of that rule, and v18 is what made it bite.**
  `v1_database` and `v6_deck_database` are hand-written old schemas rather than rewinds, so a step
  _above_ them that writes to a table they never created fails on them alone — and v18 writes to
  `format_specs`, which v5 creates and `v6_deck_database` had simply never bothered with. Four
  tests died on `no such table: format_specs`, none of them about games. The fixture creates the
  table now (v5's DDL as a literal, seeded through `FORMAT_SPECS_SEED_V5`), which is the same
  argument its own comment already made about the five `cards` columns it replays: a fixture that
  stopped at an earlier shape is a pre-v5 database wearing a v6 label.
  **v23 is the second time it bit, which is what makes it a rule rather than an anecdote**: that
  step alters `wishlist_entries`, which v4 creates and the same fixture had also never bothered
  with, and it fails there and nowhere else with `no such table: wishlist_entries`. The fixture
  now carries v4's table and its three indexes as literals — the grain among them at **v4's three
  terms**, because a fixture describes history and the fourth is v23's to add.
  `CREATE TABLE IF NOT EXISTS` survives a replay; **`ALTER TABLE … ADD COLUMN` does not** — SQLite
  answers `duplicate column name`. That is why **every non-idempotent rung has to come back out of
  every rewind fixture below it** — v20's two `oracle_tags` columns, v19's `deck_cards.finish`
  (index first: SQLite refuses `DROP COLUMN` on an indexed column), v18's two game columns, v16's
  `decks.default_category_id`, v15's `deck_categories.origin`, v13's `separate_x_group`, and v12's
  three view-state columns, which travel together as one `UNDO_V12` constant so they cannot drift
  apart fixture by fixture — while v11's `CREATE TABLE IF NOT EXISTS` tables need no line in
  `v9_database` at all.
  **The per-rung fixture counts that used to be written out here are gone on purpose.** They read
  "all six below it" and "the five below that" against a fixture set that has grown twice since,
  and a count is a fact about a _tree_: `grep -c "{UNDO_V33}" crates/grimoire-core/src/schema.rs
apps/desktop/src-tauri/src/schema/mod.rs` is the census of how many fixtures the newest rung reaches — over both
  files since 2026-10-02, when the schema moved to the core and one chain stayed behind — and it
  answers for the tree you are actually in. (The constant in that command moves with the ladder —
  it named `UNDO_V23` until v24 landed, `UNDO_V24` until v25 did, and then stood at `UNDO_V25` across the split and four rungs
  above it before v33 moved it, which is the drift a command was supposed to prevent and only
  half did — and the whole point of writing a command rather than a number is that only the command
  needed changing.) **v21 is a rebuild rather than an `ADD COLUMN`, and it still needs a line in every
  fixture**: `UNDO_V21` drops `deck_tags` — the name that table had until v33 — and recreates the
  per-deck shape v8 built, because
  `ALTER TABLE … DROP COLUMN` refuses a column an index names and the shape changed both ways.
  **v22 is the only rung with no `UNDO_V22` at all, and that is a fact about the rung rather
  than an omission**: it writes no table, no column and no index — it repairs the contents of
  `oracle_tags.slug_norm` — so a v21 database and a v22 one are the same schema and a
  `PRAGMA user_version = 21` is the honest whole of _that_ step's rewind. `v21_database` is built
  that way and `v22_database` is that fixture wearing the next number, which is the same
  statement read forwards. Neither is on
  `every_version_ends_with_the_same_schema_as_a_fresh_install`'s list, because that test compares
  `cards`, `decks` and `deck_categories` and neither rung touches any of the three. What
  `v21_database` seeds instead is the v22 rung's real input — a blank `slug_norm` — and that is
  now `the_v21_fixture_still_receives_the_v22_backfill`'s to assert:
  `the_head_minus_one_fixture_really_sits_one_step_below_head` moved up to `v22_database` with
  the title, and its second half is back to asking what head-minus-one **lacks**, which v23 gave
  it something to be again (`wishlist_folders`). It has since moved on to `v23_database`, and
  what that one lacks is `collection_folders` — the assertion is written against
  `LEGACY_SINGLE_FILE_VERSION - 1` precisely so the title travels without anybody renumbering a
  fixture.
  **`UNDO_V23` is deliberately a partial rewind**, and the half it cannot do is the half worth
  knowing: it drops `wishlist_folders` and `idx_wishlist_folder` and leaves
  `wishlist_entries.folder_id` standing, because SQLite refuses `DROP COLUMN` on a column an
  index names and that column is the grain's fourth term. Putting the three-term index back so
  the column could go would rebuild an index _narrower_ than the rows beneath it were written
  on. So every fixture below head re-enters the v23 step carrying the column, which is what the
  step's `pragma_table_info` probe is for and what
  `migrating_a_v22_wishlist_files_every_existing_wish_at_the_root` drives on purpose.
  **`UNDO_V24` is the same partial rewind one table over, and its reason is a different one worth
  reading.** SQLite would in fact allow `collection_entries.folder_id` to go, once
  `idx_collection_grain` and `idx_collection_folder` were dropped first. What a **shared** rewind
  may not do is the statement after that: putting the ten-column index back means building a
  _narrower_ unique index over rows written on the eleven-column grain, which is a constraint
  failure the moment two of them differ only by folder — inside somebody else's fixture. So every
  fixture beneath head re-enters the v24 step carrying the column, exactly as they do v23's.
  The one fixture that goes on to **write** entries pays the full rewind instead: `schema_at_23`
  drops both indexes, then the column, then the table, then rebuilds the ten-column index as a
  literal. It has to, and not for the `DROP COLUMN`'s sake — `libsqlite3-sys` builds the
  amalgamation with `SQLITE_DEFAULT_FOREIGN_KEYS=1`, so a surviving `folder_id` whose `REFERENCES`
  names a table `UNDO_V24` took away answers `no such table: main.collection_folders` at the very
  next insert. **`UNDO_V24` runs before `UNDO_V23`**, newest-first, which is that constant's own
  stated rule.
  **`UNDO_V25` is the awkward one, because v25 is the first rung on the ladder that _takes_ a
  table.** Every rewind before it undoes an addition; this one has to put `deck_allocations`
  (v8's DDL verbatim, both indexes included), `decks.is_built` and the `app_meta` row back before
  it can delete the two folder kinds the rung inserted. It is **unskippable for `UNDO_V13`'s loud
  reason**: neither drop is idempotent in either direction, so a fixture that walked to head and
  forgot this line does not mislabel itself quietly — it dies at
  `no such table: main.deck_allocations` on the way back up. **The `ALTER` is the one statement
  that cannot be guarded**: `ADD COLUMN` has no `IF NOT EXISTS` and always appends, so `is_built`
  comes back at the _end_ of `decks` — harmless only because v25 drops it again on the way up,
  which keeps `every_version_ends_with_the_same_schema_as_a_fresh_install` comparing two tables
  that have both lost it. And it **runs before `UNDO_V24`** for a load-bearing reason rather than
  a tidy one: its `DELETE` names a table `UNDO_V24` drops. **One named `UNDO_V…` constant per rung that writes shape** is the shape that
  keeps this
  cheap: v13 and v14 have each been renumbered since they were written, and the rename was the
  whole of what it cost. (`v10_database` drops them for a different reason: a fixture claiming to
  be a v10 must not already hold what the v11 step is being tested for creating.) Rewinding
  _too far_ fails the same way from the other direction: a head database rewound two versions
  re-runs v8's deck rebuild over v8-shaped tables and dies on a duplicate column — a failure no
  real upgrade can produce.
- v5 added the four deck tables (`decks`, `deck_cards`, `deck_allocations` — **dropped again at
  v25** — and the seeded `format_specs`) and two `cards` columns, `power`/`toughness` — CR 903.3
  (2026) makes a commander out of a Vehicle or Spacecraft _with a P/T box_, and that is
  unanswerable without them. Its backfill reads `raw` through `schema::json_raw` exactly as
  v3's `artist` did, so it could only recover the **1 510 of 116 590** rows that keep a
  `card_faces` array; everything else fills on the next sync's swap. Until then **both
  columns NULL means unknown, never "no P/T box"**, and `deck::get_deck` repairs the rows
  that ask (`fill_unknown_power_toughness`, gunzipped in Rust, gated on a type line that
  could have one).
