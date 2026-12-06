# Draft & Packs

A desktop page with a rail row of its own (no chord — `keyboard-shortcuts.md` says why), built
2026-10-29 at the owner's request: draft a pool from boosters or a cube list against phase.rs's
draft bots or with people in a pod, build it into a deck in the deck editor without the collection
or the card search, save or export the deck; and open a booster or a box of any set and product,
and compare it with what that product is worth on average (botbox.dev's idea). The binding rules
are in [`packages/ui/features/draft/CLAUDE.md`](../../packages/ui/features/draft/CLAUDE.md) and
[`crates/grimoire-play/CLAUDE.md`](../../crates/grimoire-play/CLAUDE.md); the design is
[the spec](../superpowers/specs/2026-10-29-draft-and-packs-design.md). This page holds the reasons
and the figures.

## Contents

- [Booster data: MTGJSON](#booster-data-mtgjson)
- [One collation, and the math in TypeScript](#one-collation-and-the-math-in-typescript)
- [The draft: phase.rs's draft-core](#the-draft-phasers-draft-core)
- [The draft deck](#the-draft-deck)
- [Pods and lobby codes](#pods-and-lobby-codes)
- [What is not there yet](#what-is-not-there-yet)

## Booster data: MTGJSON

**MTGJSON's per-set file is the only public source that describes boosters as print sheets and
weights**, every product of a set (play, draft, set, collector, jumpstart, box topper, prerelease…)
and the sealed products that hold them (boxes, cases, bundles). Scryfall describes printings, not
products. phase.rs reads the same files for its own draft pools (`draft-core`'s `extraction.rs`,
which keeps the draftable product alone); this app keeps every product, because the Packs page
opens any of them.

- `https://mtgjson.com/api/v5/{CODE}.json.gz`, measured 2026-10-29: `HOB.json.gz` is 646 KB, 2.7 MB
  of JSON. A sheet names cards by MTGJSON `uuid`; the set's `cards[]` and `tokens[]` map each to a
  Scryfall id. A sheet may name another set's cards (`sourceSetCodes` — HOB's box topper is HOC's),
  so those files are fetched too.
- Parsed and joined to the corpus in `crates/grimoire-core/src/boosters.rs`; fetched and cached by
  the desktop host (`packs/`) under the data dir, `boosters/{CODE}.json.gz`, for 7 days.
- **The set walls are MTGJSON's too, never the corpus's** (Open Packs and a draft's pack order,
  `useBoosterSets`). Scryfall splits a release into sets no booster is sold of (a bonus sheet like
  `big`, the List, `tsb`, a commander's promos), so a wall built from `list_sets` and a list of set
  types offered tiles MTGJSON had no booster for. The wall is `SetList.json.gz` (2.5 MB, cached as
  `boosters/SetList.json.gz` on the same 7 days), kept to the sets a sealed product of category
  `booster_pack` opens a booster of (`booster_set_list`), then to those out now or within a week.
  Measured 2026-10-30: 190 sets; against 17 sampled per-set files the rule matched the `booster`
  block every time, and the one set it leaves out that has pack references at all is `sld` (Secret
  Lair's bonus sheets, sold in a box).
- **The wall is divided by release year** (`SetGrid`'s `byYear`, issue #1456): newest first, each
  year a list of its own under a divider (the year between two rules), on Open Packs and in a
  draft's pack order alike. `byYear` only cuts the order it is given into runs of one year, never
  re-sorts it, and the filter drops a year whose sets it hides. The year left the tiles' code line
  with it — the divider says it once.
- **A tile is mostly its set's symbol** (issue #1497): the symbol is how a reader knows a set, so
  it fills a 6rem box at 5rem over the name, and the code moved to the tile's top-right corner
  (_Suggested_ keeps the top-left). Columns are at least 10rem. The size is the box's, not the
  `<i>`'s: keyrune's `.ss` rule is unlayered and says `font-size: inherit`, so it beats every
  Tailwind size class on the glyph — before this the symbol drew at the button's 16px whatever
  `text-[2rem]` said.
- **A set page switches set from its own bar** (`packs/SetSwitcher`, issue #1466): a searchable
  single-select `Dropdown` over the same `useBoosterSets` list, in the wall's order, matched the
  wall's way (`setMatches`, name or code). Not the search page's `SetCombobox`, which is a
  multi-select over `list_sets`. Picking a set remounts the stage (keyed on its code), so its fetch,
  product and opened packs start over; 190 sets need no paging.
- **Fetched again with the card data** (`packs::spawn_refresh`): a card sync that brought a new
  bulk file (the launch's or Settings') or was forced also fetches the set list and every set file
  already cached, in the background, then emits `packs:refreshed`; the walls (`usePacksRefreshed`)
  ask every `["packs", …]` answer again. So MTGJSON's sheets follow Scryfall's printings instead of
  trailing them by up to the 7 days; a file that cannot be fetched keeps its copy.
- **Optional by construction**: nothing is asked until a reader opens the Packs page or a draft's
  setup (the set list), or picks a set (its file). A failure is a sentence on that page and a Retry.
- Checked against the real HOB + HOC files: 4 products (box topper, collector, play, prerelease),
  21 sealed products kept (kits and welcome decks with no booster dropped), 423 distinct cards.

What the parse drops, and why: a sheet card whose `uuid` maps to no Scryfall id (its weight leaves
the sheet), a product left with no sheet, a variant naming a dropped sheet, a sealed product that
holds no booster directly or through what it holds (worked out to a fixed point, so master case →
case → box → pack holds whatever order the file lists them in), and `variable` contents.

## One collation, and the math in TypeScript

`features/draft/booster/open.ts` opens a booster for both halves of the page: a variant by weight;
each slot draws `count` cards from its sheet by weight, without replacement unless the sheet allows
duplicates; a `fixed` sheet gives every card `weight` times; `balanceColors` draws one card of each
colour first when the slot holds five or more. A drafted booster is therefore collated exactly as an
opened one.

The figures (`value.ts`) are conclusions, so they are TypeScript's: Rust answers the sheets and the
weights, `printing_prices` answers the prices at the marketplaces the page prices at (below), and
the page computes

- **expected value** — per sheet the weighted mean price, × the slot's count, summed per variant and
  weighted by the variant; a colour-balanced slot counts its one card of each colour from that
  colour's cards, as it is opened. Found on the story's own figures (2026-10-29): without it the
  theory read $676 against a simulated $1,076 on the fake corpus, whose red commons include a $620 Lightning
  Bolt;
- **standard deviation** — per variant `Σ count · Var(sheet)` plus the variance of the variant means
  (draws with replacement: an approximation the simulation corrects);
- **the simulation** — 10 000 boosters opened with a fixed seed (the figures do not move between
  presses), sorted; the median, the opened pack's percentile (mid-rank), the chance to beat a price
  the reader types, and a histogram (equal bins to the 99th percentile, the tail folded into the
  last), each bar told as its share of the simulation — the chance a pack lands in it — never a
  raw count (issue #1451);
- a sealed product's figures as the sum of its boosters'.

A card opened from a foil sheet is priced foil, else nonfoil, else etched; an unpriced card counts 0
and is drawn with an em dash. A card MTGJSON knows and this corpus does not (`inCorpus: false`) has
no image and no price, and is never dealt into a draft.

**The product picker is a combobox** (issue #1464, `packs/products.ts`' `openableMatches`): a set
can sell a dozen boosters and sealed products, so the _Product_ dropdown is `searchable`. Typing
keeps the products holding every word typed, in any order, case-insensitively, against the name,
the kind (`booster` or `sealed`) and a sealed product's MTGJSON category in words (`booster box`,
`bundle`) — "collector box" finds the collector booster box. The shell owns the query (the
`Dropdown`'s `matches` prop), so the trigger keeps naming the picked product while a search hides it.

**A product pick opens one** (issue #1496, `ProductStage`'s `pick`): nobody picks a product and
does not want to open it, so the pick is the first press, and _Open another_ is beside the wall it
drew. Picking the product already on the wall is no press (the reader closed the list on what they
had); after _Back_, picking the shown product opens it. A pick made before the prices answer waits
for them — the session's tally adds a pack's value at the press, and an open made before then would
count $0 for ever — while _Open_ itself never waits, since a read that failed never answers. The
stage still arrives on its first product unopened: arriving on a set is not a pick of a product.

**The marketplaces are the page's own** (issue #1446, `packs/marketplaces.ts`): a combobox at the
head of the right-hand column, _Prices from_ (`packs/MarketplaceCombobox.tsx`, issue #1463) — the
picked marketplaces as chips, a search typed beside them, and under it the marketplaces it matches
by name or currency, each pressed to add or put down — that starts at the app's marketplace
(Settings) and is the reader's pick after that — kept per device in `localStorage`
(`grimoire.packs.marketplaces`), never in `app_meta`, and never written back to the app's setting.
`useBoosterPrices` reads
`printing_prices` once per picked marketplace (each its own cache entry) and takes each finish's
lowest quote (`lowestPrices`) before the foil-else-nonfoil fallback, so one marketplace's non-foil
never stands in for another's foil. **Dollars and euros together** (issue #1463, `packs/currency.ts`):
a pick of one currency is priced in it, untouched; a pick of both — TCGplayer with Cardmarket — is
priced in the app's currency (the owner's decision, 2026-11-02), the other currency's answers
multiplied by the European Central Bank's daily rate (`packs_exchange_rate`, the desktop's
`packs/fx.rs`) before the lowest is taken. The rate is asked only for such a pick; until it answers
no figure is drawn, and with none at all (the ECB unreachable and nothing cached) the other
currency's marketplaces are left out and the line under the picker says so — a euro is never
compared with a dollar unconverted. The line also names the rate and its day when one was used.
The last picked marketplace cannot be put down; Card trader (unpriced) and a feed the host cannot reach are greyed. Picking a
feed that has never landed a row fetches it, as Settings does.

**The reduced price is the page's own too** (`packs/reducedPick.ts`, `packs/ReducedInputs.tsx`): a
_Sell at_ percentage and a _Minimum_ card value under _Prices from_, apart from Settings ›
Collection value — neither read from it nor written to it — and kept per device in `localStorage`
(`grimoire.packs.reduced`). Its sum is the collection's ([collection-value.md](collection-value.md)):
each priced card strictly under the minimum is taken out, then the percentage of what is left. The
minimum is in whatever currency the page prices in, and nothing converts it.

**Set, the reduced price is every figure on the page** (issue
[#1502](https://github.com/Msgaihede/mtg-grimoire/issues/1502)): a reader who will not sell a card
under $0.41 wants to know what a pack would fetch, and a figure that counted those cards was
misleading. Until then the reduced price had been drawn in brackets beside a full _Total value_,
and the expected value, the simulation and the histogram had stayed at full value. Now:

- **The opening's and the session's _Total value_ are the reduced price**, unbracketed
  (`ReducedPrice bracketed={false}`), the full value only in the tooltip's breakdown.
- **The expected value, the standard deviation, the median, the ten thousand simulated packs, the
  histogram, the percentile and the chance to beat _What you paid_** are figured with
  `reducedPrices(priceOf, settings)` — each card at `reducedCopy`, `reducedValue`'s sum one copy at
  a time — so a pack's reduced price is placed among simulated reduced prices. A line under
  _Expected value_ says what the figures are reduced by (`reductionLine`).
- **The session's _Total expected_** is repriced like its _Total value_: the tally keeps, beside
  every priced card's price, each press's expected copies by price (`expectedOpening`, over
  `booster/value.ts`' `expectedPrices`, `expectedValue`'s mean card by card), and the total is
  `Σ reducedCopy(price) × copies` at the figures as they stand — so changing a figure mid-session
  reprices the whole session, even after the set's sheets are gone.
- **A card under the minimum has its price in red** on the opened wall (`OpenedWall`'s `minimum`),
  its tooltip and a screen reader saying it is not counted (or counted at the bulk price). The tile
  keeps the market's price: it is the fact the figures were reduced from.

**A _Bulk_ price is this page's own too** (issue
[#1477](https://github.com/Msgaihede/mtg-grimoire/issues/1477)): set beside the minimum, each card
under the minimum is counted at it instead of taken out — every card under $1 worth $0.01, say.
It is added **after** the percentage, `(full − below) × percent + cards below × bulk`: a bulk price
is already what a buyer pays for such a card, so a percentage off it would reduce it twice. The
breakdown states it as a line of its own (_Bulk at $0.01 · 6 cards +$0.06_). With no minimum the box
is greyed, since there is nothing under it to price, and its figure is kept for when one is set. It
is kept with the other two (`bulkPrice` in `grimoire.packs.reduced`); figures kept before it existed
read as no bulk price. Settings › Collection value has a bulk price of its own for the collection,
and the two never meet.

**The session's tally can be started over** (issue
[#1503](https://github.com/Msgaihede/mtg-grimoire/issues/1503)): _This session_ — packs opened, their
total value and their total expected — runs for the window's life (`lib/viewMemory.ts`), across
sets, and a change of currency starts it over. A _Reset_ beside its heading starts it over at once,
without a restart: the pack on the wall, the product and the page's prices stay as they are, and the
next _Open another_ counts from one. It asks nothing first — the tally is a running sum for the
reader's eyes, nothing is written — and it is greyed while the tally is empty.

**Every price control is in the right-hand column** (issue #1465): _Prices from_, _Sell at_,
_Minimum_ and _Bulk_ sit above the expected value and the figures, so the product row (product, _Open_,
_Back_) is the only band at the top and the column starts level with it. On a narrow page the
column folds under the wall, controls first.

## The draft: phase.rs's draft-core

`crates/grimoire-play/src/draft/` runs one draft over `draft-core`, from phase.rs's repository at
the same `rev` as the engine and the AI (the three move together). **The page deals the boosters**
and hands them over as printing ids; a `PackSource` of this crate's hands draft-core exactly those.
A card's instance id is `"{cardId}#{seat}.{round}.{index}"`, so a guest's app finds the printing in
its own corpus.

**The bots are phase.rs's, ported.** Its pick-and-pass bot lives in `draft-wasm`, a `cdylib` that
cannot be linked, so `bots.rs` carries the same strategies — Very Easy random, Easy by rarity,
Medium and Hard `phase_ai::draft_eval` quality plus colour and curve, Very Hard stricter on colour —
over a `CardDatabase` of the draft's own cards. Their dice are seeded from the setup's seed, the
cards picked so far and the seat, with nothing stored, so a restored draft picks exactly as the
original would have.

| Mode                                                                              | draft-core                                                                                | Seats it allows                                                                       |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Quick (sets, you + 7 bots)                                                        | `Quick`, set source                                                                       | 2–8                                                                                   |
| Cube (a pasted list, you + bots)                                                  | `Quick`, cube source                                                                      | 1–255                                                                                 |
| Sealed (six boosters into your pool)                                              | `Sealed`                                                                                  | exactly 6 boosters; a lone seat is padded with a hidden bot that opens six empty ones |
| Pod (people from a lobby, bots in the empty seats)                                | `Premier` with bot seats; a pod drafts any of booster, Commander or Winston (`podFormat`) | 2–8 booster, 3–8 Commander, 2–4 Winston                                               |
| Commander (sets, you + 3 bots, two cards a pick, a 60-card deck with a commander) | `CommanderDraft`                                                                          | 3–8 (the setup offers 3–8, default 4)                                                 |
| Winston (sets, you + 1 bot, one shared stack in three piles)                      | `Winston`, `SharedStackPiles { pile_count: 3 }`                                           | 2–4 (solo is 2)                                                                       |
| Chaos (you + 7 bots, every booster from a set drawn at random, issue #1771)       | `Quick`, set source with phase's `SetLayout::Chaos` (`seatSets` are its assignments)      | 2–8                                                                                   |

A Commander draft's set wall puts Commander Legends (`cmr`) and Battle for Baldur's Gate (`clb`)
first, marked _Suggested_, where the corpus has them; any set's booster is allowed. Its pick
screen chooses two cards and picks them together (`draft_pick` with two ids), and its deck is a
virtual Casual deck with a Commander pile (`draft_deck_create(…, commander: true)`); the draft bar
checks 60 cards and a commander itself. A Winston draft deals its boosters `[seat][round]` like
every other mode — the host shuffles them into the stack — and draws a table in the pack's place:
the stack and the piles face down with their counts, the active pile face up on your turn with
**Take pile** and **Decline** (`draft_winston`, or a guest's `lobby_winston`).

**A chaos draft** (issue #1771) is a booster draft in which every seat's every booster is from a
set drawn at random, repeats allowed. The setup offers no pack order, only how far back the sets
may go — any year, the last ten or the last five (`chaosPool`) — over the same MTGJSON wall. Start
draws a set for each of the table's 24 boosters (`drawChaosSets`), fetches only the sets drawn, and
strikes and draws again for a set that cannot be opened (no play or draft booster, or a file that
would not load), up to three times before it settles for the sets that did open. Each booster is
opened by the one collation (`dealChaosPacks`), and the setup carries `seatSets`, `[seat][round]` →
set code, which the host hands phase as `SetLayout::Chaos { candidate_codes, assignments }` (the
candidates are the sets drawn; the pool they were drawn from is the page's). A round names no one
set, so `packSets` are `""` and the round strip shows none; a card's own set is its printing's.
Boosters of one round can differ in size, so a chaos view measures the pack in hand for its
`packSize` (the cards left plus one a pick so far) where phase keeps seat 0's.

**The cards zoom like every other wall** (issue #1433): ctrl+wheel over a draft steps
`cardZoom.draft`, one section for the pack, a face-up Winston pile and the pool, because they are
one table a card is dragged across, and it is remembered with the other walls'. The gesture is
the only control: the pick screen's **Card size** slider, which walked the same ladder, was removed
as redundant (issue #1470).
The pool's eight columns take the zoom as a ceiling (`minmax(0, 190px × zoom)`) so the pool still
fits without a scroll. Open Packs' opened wall is a section of its own, `packs`.

**An opened card is the app's own tile** (issue #1462): `OpenedWall` draws each card with
`components/CardTile` — the art, and under it the `CardChin` every other wall draws, with the
rarity, `SET · number`, the finish and the price at the page's marketplaces. A card MTGJSON knows
and the corpus does not is the same tile with no picture and no press, its chin still naming the
printing. It had drawn its own art-and-caption row (a rarity label and a price, no set or number)
until a reader asked why its cards looked unlike every other wall's.

**The pool is below the pack, or in a tray beside it** (issue #1474, MTG Arena's two drafting
views): the curve of stacked cards under the pack is the default; the pack heading's **Pool**
toggle moves it to a compact side tray (`pick/PoolTray.tsx`) — one row per card name with its
count, in the curve's columns (mana value, then lands), a colour edge down each row, and the card's
art after a quarter second's rest on a row (the card modal's printings dwell, `usePrintingDwell`).
In that layout the pack and the tray scroll apart, so the tray — the drop target there — stays in
reach under a zoomed-in pack. The choice is kept per device in `localStorage`
(`grimoire.draft.trayLayout`), the Packs page's arrangement: it is a way of looking at this screen.
A Winston table and the Build step keep the curve: neither has a pack heading to carry the toggle.

**The pick screen as drawn on the 2026-11-03 canvas** (issues #1498 and #1499, and the owner's
iterations on them):

- **Under the pack, Deck and Sideboard sit side by side** on one panel (`PoolZones`), so either is a
  drop away without a scroll. The sideboard's curve is folded into four columns — `0–2`, `3–4`,
  `5+`, lands (`pool.ts`' `shelfColumns`, `grouped`) — of the deck's column width: each zone is as
  wide as its columns want and the two shrink in step, so a deck column and a sideboard column stay
  one size. The panel is the side tray's, setting the pool apart from the pack it is picked from.
- **Every pool column is headed in symbols** (`pick/ColumnSymbols.tsx`): a mana value as its generic
  mana symbol (`{3}`, `{6}+`, `{0}–{2}`), the lands as the land symbol, named in words for a screen
  reader. Words and symbols mixed read as two systems.
- **A tray row reads `2× {R} Lightning Bolt`**: the printed cost leads the name and flows with it,
  no column of its own. `DraftCard.manaCost` carries it — the front face's for a card of two faces,
  a split card's both halves (`draft/mod.rs`' `printed_costs`; phase's card instance has none, so
  the draft keeps a map built from the same facts it starts and restores from). A host on an older
  app sends none, so it is `#[serde(default)]`. The tray is **one scroller** (the panel, which is
  also the rows' preview frame), never a scroll per tray, and 20rem wide.
- **Beside the tray, Pick and To sideboard hold the foot of the pack's scroller** (`PackWall`'s
  `pinned`), so a pick is never a scroll away.
- **The rounds and the table share a row** while both fit, rounds left and table right; the table
  drops below as a unit before it wraps. A round's chip says `Pack 2`, not `P2`.
- **The deck's stats** (`pick/PickStats.tsx`) are drawn at the right-hand edge on a page at least
  `STATS_MIN_WIDTH` wide (a 1920 window and up): the mana curve with its creature split (the `0`
  column only when the deck holds a 0-cost spell), the cards by type, and the nonland cards by color
  as the land pie draws lands — each built from the deck editor's own pieces. **Only the deck's
  picks are counted, never the sideboard's.** The width is measured (`useElementWidth`), never a
  container query: the screen's card previews and Sort menu are `fixed`. A toggle beside the Pool
  switch hides them, kept per device (`grimoire.draft.stats`).

**A card rested on is drawn large** (issue #1472, `pick/CardPreview.tsx`): the pack, a face-up
Winston pile and the pool's curve open the card's `display` image beside the pointer once it has rested
on a card — the playtest board's inspect box, with its delay (`INSPECT_DELAY`), width
(`INSPECT_WIDTH`) and placement (`placePreview`), so the two pages read a card the same way. Unlike
the board's, the wheel does not resize it (the pick screen scrolls, and a resting pointer is over a
card nearly all the time); it is instead never smaller than half again the tile under it. It is
`fixed` so the pick screen's scroller cannot cut it off, takes no pointer, and goes down on leaving
the card, a press (a choice or a drag onto the pool), a scroll and Escape; a click's release rests
anew. A tile the arrows move to opens it beside the tile, and none opens while a popup is open.
The side tray keeps the printings dwell below: its rows are names, not tiles.

A refused pick changes nothing (the session is cloned and put back on any error). A solo draft is
saved after each change (`app_meta` `draft_session`) and can be resumed; a pod cannot.

## The draft deck

A finished pool becomes a **virtual** Limited deck (`draft_deck::create`): nothing is allocated and
nothing reaches the collection, which is the owner's rule. Its sideboard is the deck's own
Sideboard renamed **Pool** (one `side` pile per list is all `idx_deck_categories_kind` allows).

**Deck or sideboard is chosen while picking** (issue #1471, MTG Arena's two lists): the pick
screen draws the pool as **Deck** and **Sideboard** (`pick/PoolZones.tsx`) — two curves under the
pack, or two trays beside it in the side layout, the deck's the taller. A card
dropped on either is picked into it; the Pick button and Enter pick into the deck, _To sideboard_
and Shift+Enter into the sideboard (a double-click picks into the deck); a press on a picked card —
or on a tray row, which moves its last-picked copy — sends it to the other list, through the Build
step too. The split is the page's (`pick/split.ts`) — the engine never hears of it — and
is kept per device in `localStorage` (one draft at a time, so one row), started over by a draft
that opens with an empty pool and forgotten when the draft is put away. A pick's list is applied
only once the pick is taken, so a refused pick leaves nothing behind.

At **Build**, the deck's cards are filed by **the add path's own rule** — `autoCategoryFor`, over one
`oracle_tags_for_printings` read (a failed read files by type line) — and handed to
`draft_deck_create` as `deck: [{ cardId, pile }]`; the sideboard's go in as `cardIds`, into Pool.
The piles are found or made `'auto'` (gone with their last card), Pool is put after them, and the
deck's adds are filed by the rule too (`default_category_id = AUTO_CATEGORY`), so a basic from the
draft bar joins the other lands. A deck card filed into a zone's name is refused
(`NOT_A_DECK_PILE`). With no card in the deck, the deck has an empty **Deck** pile instead (main,
the default, drawn while empty) — the pile the reader drags their first cards out of Pool into.

**Until the reader saves it, it is an unsaved draft deck, and nobody else's** (the owner's rule,
2026-11-02). The flag is the row's own — `decks.draft` (user schema v69), written by the INSERT
that makes the deck (`deck::create_deck_with(…, true)`) — and it is the only truth:

- **Hidden from every deck surface.** `deck_list` (`deck::list_decks`) leaves it out, and so the
  gallery, every picker, the home widgets, the mirror and the read graph's `decks` do too; so do the
  readers that sum or search across decks — `deck_ids_playing` and a card's "in decks" count,
  `deck_values`, `deck_pip_costs`, the labels' counts, a card's notes, the to-do widget, deck
  completion, New printings' watched decks and the activity feed's deck rows. `deck_get` still
  answers it by id, with `draft: true`, which is what the editor draws draft mode from.
  `draft_deck_list` (`deck::list_draft_decks`, oldest first) is the page's own list.
- **Never synced until it is saved.** The capture triggers record no op for a draft's row or any
  row under it, `sync_engine::baseline` skips it, and the integrations projection and a share never
  see it (a share of one answers `DECK_NOT_FOUND`). **Save deck** (`draft_deck::keep`) clears the
  flag and announces the deck in one transaction (`capture::announce_deck`: a `put` for every row
  of the subtree, parents first), so a peer receives it as a deck just made. **Discard**
  (`draft_deck::discard`, refused with `NOT_A_DRAFT_DECK` for any deck whose row does not say
  `draft = 1`) deletes it with capture switched off (`deck::delete_deck` runs a draft's delete under
  `capture::suppressed`, because the cascade's child triggers fire after the parent row is gone and
  cannot see the flag) — it never left the device.
- **Virtual until saved.** `deck_update` refuses to move `virtualOnly` or `theoryEnabled` on a draft
  (`DRAFT_STAYS_VIRTUAL`). The flag is never copied (`duplicate_deck` makes an ordinary deck), never
  on the deck's history or undo, and classified `Absent` in `Projection v1`.

**The editor for a draft deck opens inside the Draft & Packs page** (view `draft`), under a **Draft
& Packs ›** breadcrumb rather than in the Decks view. It is in **draft mode**: no card search dock
(neither the corpus search nor the Collection tab), no Quick Add, no import, no `Add to ▸
Collection/Wishlist`, and `DraftDeckBar` in their place — basics from a printing of the draft's
sets, **Save deck** (a deck like any other, and the reader is taken to the Decks view's editor on
it), **Export** (the editor's own dialog) and **Discard** (deleted).

**Why a column and not the `app_meta` list it replaced.** Until v69 a draft deck was an ordinary
deck named on `app_meta` `draft_decks` (never synced) — in the gallery and on every peer from its
first card, so nothing was hidden. And a list of ids could name the wrong deck (issue #1467):
`decks.id` has no `AUTOINCREMENT`, so a draft deck deleted from the gallery gave its id to the next
deck the reader made, which then opened in draft mode with a **Discard** that deleted it; the list
had started carrying each deck's `sync_uid` beside its id (`DraftDeckRef`) to tell the two apart.
A flag on the row cannot outlive its row or name another, so a deck that takes a deleted draft's id
is born with `draft = 0`. The v69 rung deletes the old row and **flags nothing**: the decks it named
had already reached every peer, so they stay the ordinary decks they were. The list's query key
stays under the decks root (`["decks", "draftDecks"]`), so every deck write's invalidation asks it
again.

## Pods and lobby codes

The host's app runs the draft; each guest's app receives its own seat's view and sends its picks.
The relay's `Lobby` Durable Object (`infrastructure/relay/src/lobby.ts`) routes frames between one
host and up to seven guests and knows nothing of a draft. **Creating a lobby is a supporter's**: the
host sends the relay's access token, which the relay mints only for an active or grace membership.
**Joining needs only the code** (six characters of `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`). A lobby lives
six hours. The frames and close codes are the spec's §6; the relay's README has the routes and what
is stored (the roster, for the lobby's life).

The webview reaches no host but its own (the desktop CSP), so the socket is the host's: a task per
lobby in `apps/desktop/src-tauri/src/draft/lobby.rs` that applies a guest's pick to the draft and
sends every seat its view, and tells the page through `lobby:state` and `draft:view`.

**A seat left mid-draft is taken again** (issue #1468). The lobby and the host's draft live in the
host process, so leaving the page — another view, or a reload of the window — leaves the pod
drafting on. The hub lists a drafting lobby under _Draft in progress_ like any other draft (where
this seat was, when the window kept it) with **Rejoin**. The window's kept seat (`pick/current.ts`)
opens directly; otherwise the lobby's screen calls `lobby_rejoin`: a host is answered its draft's
name and reads its view with `draft_view`, and a guest sends the guest body `sync`, which the host
answers by pushing the room and that seat's view (`draft:view`). A guest's draft asks the same on
every arrival, since its view only ever arrives pushed, so a view kept from before (a pick behind,
or still waiting on a pack that has since come) is brought up to date. Creating, joining or leaving
a lobby forgets a pod seat kept from an earlier one.

**A guest's sent pick is a flag beside the view, never part of it** (issue #1585). `lobby_pick` and
`lobby_winston` resolve once the frame is queued, not once the host has applied it: the relay drops
a guest's frame while the host is off it (the host reconnects with a 1–16 s backoff), and the host
may refuse a pick. The page once wrote `waiting: true` into its own copy of the view, which
`progressOf` scores half a step past the pick, so the host's re-send of the seat as it stands (same
pick, not waiting) scored lower and was turned away by `acceptsView` — and the fabricated view was
what `currentDraft` kept, so no remount or Rejoin helped. Now `DraftSession` holds the view the
decision went out on (`sentOn`, by identity) and draws it as waiting — the pack greyed, a Winston
turn's buttons down — until any view of the seat is pushed. While `LobbyState.hostOnline` is false
a guest's pick is greyed with a line saying so, and the host coming back is asked for the seat
again (`lobby_rejoin`).

**A lobby seats a draft or a game** (`LobbyKind`, issue #1419): the Playtesting page opens the same
lobby for a game, and the host's room tells its guests which (`LobbyRoom.kind`; a guest's
`LobbyState.kind` is `null` until it does). A game's lobby carries each guest's deck name beside
its seat (`LobbyPeer.deck`) and is `playing` once started where a draft's is `drafting`. Each page
draws only its own kind; [playtest.md](playtest.md#lobbies-playing-with-people-issue-1419) has the
game's half.

## What is not there yet

- Playing the drafted deck against the bots' decks; the deck can be goldfished or playtested
  against a deck of the reader's from the editor as any deck can.
- A sealed product's own price: the Packs page asks the reader what they paid.
- A pod's draft is not resumable after the host's app closes.
- A chaos draft is solo (you and seven bots); a pod does not offer one yet.
- The relay's refusal of a guest with 4003/4004 (accept, then close) has run under the test fake and
  not yet under workerd.
