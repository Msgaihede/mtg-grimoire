/**
 * The worlds a story can mount against.
 *
 * A story asks for one by name — `parameters: { fake: { seed: "empty" } }` — and
 * `preview.tsx` hands the result to {@link allHandlers}. The names are questions a screen has to
 * answer rather than sizes of the same answer:
 *
 * * **`empty`** — first run. No cards at all, so every zero state is reachable at once: the
 *   search with nothing to search, the collection with nothing in it, the deck gallery before
 *   there is a deck. It is the only seed whose `cards` is empty, and that is the whole of what
 *   "nothing has been synced yet" means to this app — and the only one that has never asked
 *   GitHub for a release either.
 * * **`starter`** — the default, and what a story gets when it says nothing. The full 43-row
 *   corpus, twelve collection entries, five wishes and three decks, arranged so that the rows
 *   a screen is *interesting* about all exist somewhere: a row at quantity zero, a graded slab,
 *   a proxy, an unpriced finish, a foil wish the nonfoil in the binder does not fill, a built
 *   deck whose claims another deck can feel.
 * * **`needsReview`** — `starter` plus one orphaned row in each of the three user card tables,
 *   each carrying a **real sentence** copied from `reconcile.rs`. `needs_review` is a sentence
 *   and not a flag: it says what happened, and the row stays listed and counted while it says
 *   it.
 * * **`large`** — past `search::TOTAL_CAP`, so `totalIsCapped` is reachable, and deep enough
 *   that the virtualisers are doing work rather than rendering every row they are given.
 * * **`bracketMismatch`** — `starter` plus a fifth deck, a Commander deck the reader has told
 *   `Bracket 2` whose contents force the estimate's floor to **4**. It is the only world where
 *   the deck header's bracket readout has a real disagreement to report, and the only one whose
 *   combo list draws every branch at once — a definite `R`, a *possible* `R` the app cannot
 *   check, a `P`, a `C` and an `E` that raises nothing.
 * * **`paired`** — `starter` with this device in a group of three, one of them removed, at
 *   key version 2 — and **three changes waiting to go** with **no membership connected**, which
 *   is where a reader stands after pairing and before connecting Patreon. It is deliberately not
 *   seeded as a supporter: connecting is two presses a story can make, so a world that arrived
 *   already connected would take the claim flow away from every story that wants to show it.
 * * **`shared`** — `starter` in a group with a live membership, one drawer already published,
 *   **and a link from somebody else waiting to be opened**. Both halves, because sharing has two
 *   sides and each is a screen: the cabinet's Share control draws the published row, and the
 *   shared view draws the binder a friend sent. A seed with only the first would leave the view
 *   this whole feature is *for* with nothing to render.
 * * **`combosMissing`** — `starter` with the combo tables never fetched. A **seed** and not a
 *   fault, where the two taxonomies each get a fault for the same state, because it is not
 *   something that has gone *wrong* with a world: it is where every database is before its first
 *   launch fetch lands, where a machine that cannot reach Spellbook stays, and where
 *   `combos_clear` puts one back. See {@link combosMissingSeed}. (The reason used to be that
 *   `combos::refresh_if_due` never fetched the file uninvited. It does since 2026-09-08, and the
 *   conclusion outlived the premise.)
 * * **`waiting`** — `needsReview` plus copies held in `Recently removed` and unreleased printings
 *   in invented sets: the world the home page's To review and Coming soon widgets are storied in.
 *   See {@link waitingSeed}, including why it carries no scanner tray; how many of each it holds is
 *   pinned in `db.test.ts` and `world.test.ts` rather than written here.
 * * **`trades`** — `starter` with five trades: two open, two finished and one archived without
 *   finishing, and the only world the Trade page has anything to list in. See {@link tradesSeed}
 *   for what it adds to the collection and the wishlist so the open one's lines are true.
 * * **`scanHistory`** — `starter` with three Scanner batches: two filed into the collection (one
 *   at the root, one into `Binder`) and one archived under a name the reader typed, and the only
 *   world the scan history has anything to list in. See {@link scanHistorySeed}.
 *
 * **Every seed builds its rows fresh on every call**, and that is load-bearing rather than
 * tidy: the writes in `db.ts` mutate row objects in place (`existing.quantity += …`), so a
 * module-level array of rows shared between two seeds of the same name would carry the first
 * story's edits into the second. `world.test.ts` is the proof. The one thing deliberately
 * shared is `cards` — by reference in {@link makeDb}, and memoised in {@link largeCards} —
 * because `cards` is the sync's table and **no write in this fake touches it**.
 */
import { CARDS, type FakeCard } from "./cards";
import {
  CLOCK_BASE,
  TOKEN_ORACLE,
  TOKEN_PRINTING,
  artTagEdges,
  artTagIllustrations,
  artTagMeta,
  artTagRows,
  comboCardRows,
  comboFeedMeta,
  comboRows,
  makeDb,
  marketplaceFeedMeta,
  marketplaceFeedPrices,
  neverCheckedUpdate,
  oracleTagCards,
  oracleTagEdges,
  oracleTagMeta,
  oracleTagRows,
  publishShare,
  settleManagedWishlist,
  SUPPORTING_SINCE,
} from "./db";
import type {
  FakeActivity,
  FakeCollectionFolder,
  FakeDb,
  FakeDeck,
  FakeDeckAudit,
  FakeDeckCard,
  FakeDeckCategory,
  FakeDeckFolder,
  FakeDeckLabel,
  FakeDeckNote,
  FakeDeckNoteCard,
  FakeDeckTodoList,
  FakeDeckToken,
  FakeDeckTokenPrinting,
  FakeEntry,
  FakeRelayShare,
  FakeScanBatch,
  FakeScanBatchLine,
  FakeTrade,
  FakeTradeLine,
  FakeWish,
  FakeWishlistFolder,
} from "./db";
import { DECK_CATEGORIES, printing } from "./fixtures";
import type {
  CategoryKind,
  CategoryOrigin,
  DeckAuditKind,
  DeckVariant,
  StickyNote,
  CustomWidget,
} from "@grimoire/ui/lib/ipc";
import { graphAnswerKey } from "./graph";

export type SeedName =
  | "empty"
  | "starter"
  | "needsReview"
  | "large"
  | "bracketMismatch"
  | "combosMissing"
  | "virtualDeck"
  | "paired"
  | "shared"
  | "waiting"
  | "tokenPlan"
  | "trades"
  | "scanHistory";

/* ------------------------------------------------------------------ row builders ------- */

/**
 * Row ids, handed out in insertion order — `INTEGER PRIMARY KEY`'s own behaviour, and what
 * `nextId` continues from after the first write.
 *
 * Not cosmetic. Row id is what `deck_to_collection` takes copies out of a deck's group in
 * ("oldest row first") and it is the whole of both lists' `sort: "added"`, so declaration order
 * below is the order a reader sees under "Recently added" and the order copies come back in.
 */
function ids(): () => number {
  let n = 0;
  return () => (n += 1);
}

/**
 * A collection row with its three denormalised columns copied off the card it names — which is
 * exactly what `collection_add` does at write time, and the reason those columns outlive the
 * printing. Nothing here may pass them by hand: a row that disagrees with its own card is a
 * state the app cannot produce.
 */
function entry(
  id: number,
  card: FakeCard,
  finish: FakeEntry["finish"],
  condition: FakeEntry["condition"],
  quantity: number,
  over: Partial<FakeEntry> = {},
): FakeEntry {
  return {
    id,
    cardId: card.id,
    finish,
    condition,
    quantity,
    tradelistQuantity: 0,
    lang: card.lang,
    setCode: card.setCode,
    collectorNumber: card.collectorNumber,
    purchasePrice: null,
    purchaseCurrency: null,
    acquiredAt: null,
    acquisitionSource: null,
    serialNumber: null,
    altered: false,
    signed: false,
    proxy: false,
    misprint: false,
    grading: null,
    conditionOriginal: null,
    // At the root unless `over` files it — the root is where every copy starts, and `folderId`
    // is the eleventh term of the storage grain, so the same printing filed in two places is two
    // rows here rather than one that moved.
    folderId: null,
    // The column's own `DEFAULT '[]'`. A tags string is never null.
    tags: "[]",
    notes: null,
    needsReview: null,
    // One instant for the whole seeded world. `db.ts` measures a write's `updated_at` from
    // `CLOCK_BASE`, so a seeded row at exactly that value makes the first write of any story
    // land at `CLOCK_BASE + 1` — deterministic, and above everything it was seeded beside.
    updatedAt: CLOCK_BASE,
    ...over,
  };
}

/** A wish **pinned to a printing**: it names a card id, so its own set/collector/lang are
 *  that printing's and it is filled only by copies of it. At the root unless `over` files it —
 *  the root is where every wish starts, and `folderId` is part of the storage grain, so the same
 *  printing filed in two places is two rows here rather than one that moved. */
function pinnedWish(
  id: number,
  card: FakeCard,
  quantity: number,
  over: Partial<FakeWish> = {},
): FakeWish {
  return {
    id,
    cardId: card.id,
    oracleId: card.oracleId,
    name: card.name,
    setCode: card.setCode,
    collectorNumber: card.collectorNumber,
    lang: card.lang,
    quantity,
    preferredFinish: null,
    folderId: null,
    notes: null,
    tags: "[]",
    needsReview: null,
    updatedAt: CLOCK_BASE,
    ...over,
  };
}

/**
 * A wish for **any printing**: `cardId` is null and the three denormalised columns are null
 * with it, because a wish that names no printing has none to copy them from. `wishCard`
 * resolves it to the newest printing of the oracle card, which is a printing and not *the*
 * printing — see the row it is used for below.
 */
function anyPrintingWish(
  id: number,
  card: FakeCard,
  quantity: number,
  over: Partial<FakeWish> = {},
): FakeWish {
  return {
    id,
    cardId: null,
    oracleId: card.oracleId,
    // Never null: a wish carries its own name because it may never have had a card row.
    name: card.name,
    setCode: null,
    collectorNumber: null,
    lang: null,
    quantity,
    preferredFinish: null,
    folderId: null,
    notes: null,
    tags: "[]",
    needsReview: null,
    updatedAt: CLOCK_BASE,
    ...over,
  };
}

/**
 * The categories of all four seeded decks, in **two different shapes**, because the app has two.
 *
 * Decks 1–3 get the five rows schema v8's migration leaves a deck that predates it: one built
 * out of each zone that held cards, plus whichever of the four predefined ones that first pass
 * missed. All three hold `main` cards, so all three come out with the same five —
 * `DECK_CATEGORIES`, sort orders and all, which is why the Commander column sorts ahead of the
 * main deck there.
 *
 * **Deck 4 is in the shape a deck the app makes today is in**: `create_deck` seeds the four
 * predefined at 0–3, and every `main` category arrives later, by name, from the first add. So
 * it has no "Main deck" at all and three piles the reader named instead. Both shapes are real,
 * and having one of each is what stops a story from being written against the accident of the
 * older one.
 *
 * Ids are handed out deck by deck from one sequence, so category 1 is deck 1's Commander and
 * category 6 is deck 2's. Nothing outside this file may assume that arithmetic —
 * {@link categoryOf} and {@link categoryNamed} are how a row finds its category.
 *
 * **`origin` is the third thing these two shapes differ about, and it is the one a name cannot
 * tell you.** Decks 1–3 are all `user`: four predefined seeds plus the pile v8's migration
 * built, which the v15 backfill deliberately leaves alone. Deck 4 has one of each class, so a
 * story can see all three answers at once — see the tuples below.
 *
 * **Decks 3 and 4 carry a second set, for their plans** (user schema v53, issue #561). A pile
 * belongs to one list, and those two decks have `theoryEnabled` — so each has a clone of every
 * live pile in the `theory` variant, same name, kind, switch, order and origin, which is exactly
 * what the v53 rung writes for a deck with a plan. They come **after** every live pile, so the
 * live ids above keep the numbers every test and story already names.
 */
function starterCategories(): FakeDeckCategory[] {
  const next = ids();
  const migrated = [1, 2, 3].flatMap((deckId) =>
    DECK_CATEGORIES.map((c) => ({
      id: next(),
      deckId,
      variant: "live" as const,
      name: c.name,
      kind: c.kind,
      isActive: c.isActive,
      sortOrder: c.sortOrder,
      origin: c.origin,
    })),
  );
  /**
   * Deck 4's, `(kind, name, isActive, origin)` in `sortOrder` — the four predefined first,
   * because `create_deck` writes them before the reader has added anything.
   *
   * **The last three are the whole point of the column.** `Ramp` is a pile no one asked for:
   * the reader added a Sol Ring, `autoCategoryFor` answered "Ramp" and `category_for_name` made
   * it — so it is `auto`, and it draws only for as long as it holds something. The two below it
   * are the reader's own, and *neither is distinguishable from `Ramp` by its name*: "Card
   * advantage" was made by hand and then renamed (the history says so — it used to be "Value"),
   * and "Cut list" is a pile they made and switched off. A rule matching names would have had to
   * guess at all three and would have got at least one wrong.
   */
  const testbed: [CategoryKind, string, boolean, CategoryOrigin][] = [
    ["commander", "Commander", true, "user"],
    ["side", "Sideboard", true, "user"],
    ["companion", "Companion", true, "user"],
    ["maybe", "Maybeboard", false, "user"],
    // Made by the add path, and holding cards in both lists — each list's own `Ramp`, since v53
    // — so it is drawn in both, and what its `auto` says is only that emptying it would take the
    // heading with it.
    ["main", "Ramp", true, "auto"],
    ["main", "Card advantage", true, "user"],
    // **The point of the whole fixture.** A pile the *reader* made and switched off, which
    // counts toward nothing — no size, no copy limit, no legality check — and is attributed no
    // copies, exactly as the Maybeboard above it does. Nothing in the engine, the deck read or
    // the stats knows which of the two is which, and the illegal card filed here is how a story
    // can show that: switch it on and the deck reports a banned card.
    //
    // It is also this seed's **empty user pile**: it holds one card in the live list and none in
    // the plan, so opening deck 4 on its theory tab draws it with nothing under it. An `auto`
    // pile in that state would not be drawn at all.
    ["main", "Cut list", false, "user"],
  ];
  const live: FakeDeckCategory[] = [
    ...migrated,
    ...testbed.map(([kind, name, isActive, origin], sortOrder) => ({
      id: next(),
      deckId: 4,
      variant: "live" as const,
      name,
      kind,
      isActive,
      sortOrder,
      origin,
    })),
  ];
  // The two plans' own piles — every live pile of decks 3 and 4, cloned into `theory`, which is
  // the v53 rung's move for a deck with a plan. Everything but the id and the variant is the
  // original's.
  const plans = live
    .filter((c) => c.deckId === 3 || c.deckId === 4)
    .map((c) => ({ ...c, id: next(), variant: "theory" as const }));
  return [...live, ...plans];
}

/** One list's category of a given kind. Decks 1–3 have exactly one of each of the five per
 *  list, which is why this throws rather than taking the first match of many — deck 4 owns
 *  three `main` categories and is addressed with {@link categoryNamed} instead. `variant` is
 *  which list's pile (v53); a card is filed into its own list's. */
function categoryOf(
  categories: FakeDeckCategory[],
  deckId: number,
  kind: CategoryKind,
  variant: DeckVariant = "live",
): FakeDeckCategory {
  const found = categories.filter(
    (c) => c.deckId === deckId && c.variant === variant && c.kind === kind,
  );
  if (found.length !== 1) {
    throw new Error(`Deck ${deckId} has ${found.length} ${variant} ${kind} categories`);
  }
  return found[0];
}

/** One list's category by name — `DECK_CATEGORY_GRAIN` is `(deck_id, variant, name)`, so this
 *  is exact wherever {@link categoryOf} is ambiguous. */
function categoryNamed(
  categories: FakeDeckCategory[],
  deckId: number,
  name: string,
  variant: DeckVariant = "live",
): FakeDeckCategory {
  const found = categories.find(
    (c) => c.deckId === deckId && c.variant === variant && c.name === name,
  );
  if (!found) throw new Error(`Deck ${deckId} has no ${variant} category called ${name}`);
  return found;
}

/** A deck row, filed under one of its own deck's categories — which is what schema v8 replaced
 *  the zone with. `name` is denormalised alongside the printing: it is the one thing an
 *  orphaned deck card still has to show. */
function deckCard(
  id: number,
  deckId: number,
  card: FakeCard,
  category: FakeDeckCategory,
  quantity: number,
  over: Partial<FakeDeckCard> = {},
): FakeDeckCard {
  return {
    id,
    deckId,
    categoryId: category.id,
    // The deck as it is sleeved. No seed carries a `theory` row: a plan counts on no tile and
    // reserves no copy, so seeding one would make every count in this file need a caveat.
    variant: "live",
    cardId: card.id,
    labelId: null,
    quantity,
    name: card.name,
    setCode: card.setCode,
    collectorNumber: card.collectorNumber,
    lang: card.lang,
    // The regular copy. A seed that wanted a foil row would have to pick a printing whose
    // `finishes` lists one, or the finish menu greys on the very card it seeded.
    finish: null,
    needsReview: null,
    ...over,
  };
}

/* ------------------------------------------------------------------ empty -------------- */

/**
 * First run: the app has never synced.
 *
 * `cards: []` and one more thing, because everything else is already empty in {@link makeDb}.
 * `sync_status` reads `cardCount` straight off this array, so this seed is the one that
 * renders the ribbon's "no cards yet" state honestly rather than by faking a number.
 *
 * {@link neverCheckedUpdate} is the same claim about the *other* thing a first run has not
 * done. `update_status`' `lastCheckAt` is the only field that tells "nothing newer" from
 * "haven't looked", and a window that has never reached the network should not be answering
 * "checked just now" beside a card database it has never filled.
 */
function emptySeed(): FakeDb {
  return makeDb({ cards: [], update: neverCheckedUpdate() });
}

/* ------------------------------------------------------------------ starter ------------ */

/**
 * Twelve collection rows over eleven printings, spanning all three finishes and all six
 * conditions, and every one of them is here for a branch.
 *
 * Counted: nonfoil 8, foil 2, etched 2; NM 7, LP 1, MP 1, HP 1, DMG 1, NONE 1; **21 copies
 * across 12 entries**, which is why `collection_summary`'s `totalCards` and `entries` disagree
 * in every story built on this seed — as they must, since a row is a *thing owned* and four of
 * them hold more than one copy of it. `uniqueCards` is **11**, one short of the row count,
 * because the last row is a second grade of a printing already here rather than a card the
 * reader did not own before.
 *
 * # Every row holds at least one copy
 *
 * **That is a rule and not an accident** (2026-09-08, issue #425). This array carried a
 * thirteenth row at quantity 0 for months, under a comment saying the row survives the day the
 * reader owns none of the card and that deleting is `collection_remove` and only ever that.
 * That was the pre-v24 rule and it was reversed: `set_quantity(id, 0)` deletes the row and
 * answers `EntryChange { removed: true }`, the user ladder's v24 rung deleted every stored zero,
 * and the importer's `set` mode does the same
 * ([collection-folders.md](../../docs/reference/collection-folders.md), *Zero quantity deletes
 * the row*). The live dev database holds none of them in 276 rows.
 *
 * What that row bought was a fake that disagreed with the crate wherever **owned** is asked as an
 * existence question — `collection_source::owns_printing` is an `EXISTS`, and the search facet's
 * `owned` dimension is allowed to be one, *because* zero rows are gone. It had already cost one
 * screen contradicting itself about one card: `ComboPiece.owned` summed quantities while
 * `I own every piece` tested presence, so a panel drew `Not owned` on a piece line inside a combo
 * it was simultaneously offering as fully owned. **A test that needs the impossible row builds it
 * locally** — a shared seed must not be the thing that makes a fence testable, because every
 * story on the seed then stands in a state the app deletes.
 *
 * **Four of the twelve sit in binders the reader named, three sit in a deck's group — two in
 * {@link DECK_1_GROUP} and one in {@link DECK_2_GROUP} — and five are at the root.** Filing moves
 * no copies and changes no total: `CollectionQuery.folderId` is absent by default and means
 * *every* folder, so every count above is what it always was and every story that says nothing
 * about folders sees the list it always saw.
 *
 * **The three in a deck's group are the ones schema v25 made different in kind.** A binder is
 * the reader's filing; a deck's group is *where the cards physically are*, so those four copies
 * are spoken for — `allocation: "unallocated"` drops them, `deck_theory`'s spare count does not
 * see them, and `deck_to_collection` on the matching deck rows is what puts them back on the
 * desk. **Two groups rather than one is what the deck builder's Collection Search needed**: a
 * story opened on deck 1 has to be able to find a copy filed under a deck that is not deck 1,
 * or the cross-deck confirmation has nothing to confirm. Decks 3 and 4 still hold nothing, which
 * is the state a decklist typed out of a file leaves behind and is just as much a shape a story
 * has to draw.
 */
function starterEntries(): FakeEntry[] {
  const next = ids();
  const bolt2x2 = printing("2x2", "117");
  return [
    // The ordinary row, and the only one with a tradelist: two of the four are spoken for.
    entry(next(), bolt2x2, "nonfoil", "NM", 4, {
      tradelistQuantity: 2,
      tags: '["burn","modern"]',
    }),
    // The whole acquisition story on one row — price, currency, date, source, and the
    // condition the seller called it before it was normalised to `HP`. Filed in `Binder`, so
    // the fixture's most-detailed row is also the one a folder story opens on.
    entry(next(), printing("lea", "161"), "nonfoil", "HP", 1, {
      purchasePrice: 450,
      purchaseCurrency: "USD",
      acquiredAt: "2021-06-14",
      acquisitionSource: "Card Kingdom",
      conditionOriginal: "Heavily Played",
      notes: "Corner wear along the top edge — the reason it was affordable.",
      folderId: 1,
    }),
    // The etched finish and a non-English printing in one row: `sta 105` is the fixture's only
    // `lang: "ja"` card and one of two that offer `etched`. `lang` is copied off the card, so
    // a story cannot accidentally file a Japanese printing under `en`.
    entry(next(), printing("sta", "105"), "etched", "NM", 1),
    // **In deck 1's group**, which is what "this card is physically in that deck" looks like
    // since schema v25 — and the fixture that makes `ownedQuantity`'s attribution visible: deck
    // 1 lists four *nonfoil* `mh2 267`, this row is two of them, and the deck reads owned 2.
    // **Nonfoil, not foil, since 2026-09-07** — `attribute_owned` matches the exact printing and
    // finish now, so a foil pair here would be a copy the app's own `release_unclaimed_copies`
    // sweeps out of the group on sight (and the v36 rung sweeps out of every existing file): a
    // fixture staging that would depict a state the app actively prevents rather than one this
    // seed needs to draw.
    entry(next(), printing("mh2", "267"), "nonfoil", "NM", 2, { folderId: DECK_1_GROUP }),
    // Two Sol Rings, and the pair is the fixture for "same card, different printing": the
    // any-printing wish below is filled by both — wherever either is filed, because
    // `ownedAgainstWish` counts copies and not folders — and the row after it is the unpriced
    // one.
    //
    // **In deck 2's group, and it is the only copy in this seed sitting in a deck the reader is
    // not standing in.** Deck-editor stories open deck 1, so this is the one row its Collection
    // Search can find filed under *another* deck — which is the only way a story can draw the
    // cross-deck confirmation, the press that takes a card out of `Kenrith Two-Drops` and off
    // its live list at the same time. Deck 1's own two rows draw the other answer from that
    // same list ("Those copies are already in this deck"), so one seed carries both.
    entry(next(), printing("c21", "263"), "nonfoil", "LP", 1, { folderId: DECK_2_GROUP }),
    // `sld 913` is foil-only and **every key of its prices blob is null** (measured
    // 2026-08-09), so this row is the collection's `unpricedUsd` branch: a card you own,
    // counted, worth nothing the app can quote. Filed in `Trade binder` with the proxy below,
    // which is what makes that folder's `value` **null rather than 0** at TCGplayer.
    entry(next(), printing("sld", "913"), "foil", "NM", 1, { folderId: 2 }),
    // The nonfoil Ragavan that does **not** fill the foil wish below — the wishlist's
    // finish-aware rule, staged as two rows rather than asserted in a comment. Also in deck 1's
    // group, and the second row that makes it non-empty: a wish is finish-aware wherever the
    // copy is filed, so this row proves both things at once.
    entry(next(), printing("mh2", "138"), "nonfoil", "DMG", 1, {
      conditionOriginal: "Damaged",
      folderId: DECK_1_GROUP,
    }),
    entry(next(), printing("fut", "153"), "nonfoil", "MP", 3, { signed: true }),
    entry(next(), printing("mh2", "259"), "nonfoil", "NM", 4, { tradelistQuantity: 1 }),
    // A slab. The JSON is in `GRADING_FIELDS` order (`company`, `grade`, `cert`) because
    // `grading` enters the grain as **raw text** — a seed that spelled it any other way would
    // be a row `canonical_grading` can never produce, and the next edit would fork it.
    entry(next(), printing("mp2", "8"), "foil", "NM", 1, {
      grading: '{"company":"PSA","grade":"9","cert":"88104412"}',
      folderId: 1,
    }),
    // A proxy, and the fixture's second unpriced card (`lea 232` has no `usd` at all — it is
    // priced in euros and in tickets). The archived deck lists a Black Lotus and this is the
    // only copy of one anywhere — filed in `Trade binder`, so that deck reads owned 0 against a
    // card the reader really does have. Which is the point: owning it is not holding it.
    entry(next(), printing("lea", "232"), "nonfoil", "NM", 1, {
      proxy: true,
      notes: "Cube proxy. The real one is not happening.",
      folderId: 2,
    }),
    // **The ungraded copy — `NONE`, schema v35's sixth value, and the seed's only row wearing
    // it.** A state a reader reaches by pressing `+` and saying nothing, which since v35 is
    // every menu quick-add and an add popup opened and submitted untouched.
    //
    // **The same printing and the same finish as the `sta 105` row above**, differing in the
    // grain's third term alone — which is the whole reason it is a second `sta 105` rather than a
    // card of its own. The collection table draws the two together, one reading `Etched · Near
    // mint` and the other `Etched` with nothing after it, so a surface that printed
    // `Etched · NONE` or `Etched · —` has something on screen to be wrong about. It is the
    // sort's fixture too: ordering by Finish puts this row **after** the NM one inside the
    // etched run, because `CONDITION_RANK` ranks `NONE` last while a picker draws it first.
    //
    // Deliberately unfiled and deliberately without a price — a reader who fills in an
    // acquisition story is a reader who picked a grade, so a `NONE` row carrying one would be a
    // row nobody produces.
    //
    // **Last in the array on purpose.** Every id above it is one a story or a test may have
    // written down (`collection_to_deck({ entryId: 5 })`, a drag payload, a `PickCopies` row),
    // and inserting beside its twin would have shifted eight of them by one — a rename with no
    // compiler behind it. `sta 105` is also the one printing here **no deck lists** and no wish
    // pins, so no editor badge and no shortage mark moves: a deck row is what carries either,
    // and there is no row of this printing in any of the five decks to carry one.
    //
    // **That reason used to be "this copy is at the root rather than in a group", and being at
    // the root stopped being the safe half on 2026-09-09** (issue #435). A `live` row still reads
    // only what its deck's own group holds, but a `theory` row now counts every copy the reader
    // could put behind it — the root included — so a loose copy of a printing some plan *did*
    // name would move that plan's owned figure and its `N of M missing` band. Naming no deck is
    // what makes this row inert; sitting at the root no longer is.
    // What does move is `entries` 11 → 12 and `totalCards` 20 → 21, plus this printing's owned
    // pip 1 → 2 and the Lightning Bolt oracle's `card_holdings.owned`; `uniqueCards` stays 11.
    entry(next(), printing("sta", "105"), "etched", "NONE", 1),
  ];
}

/**
 * Three collection folders (schema v24), each a shape the collection page has to be able to
 * draw, and the same three shapes {@link starterWishFolders} carries one table over — because
 * the page is a port of that one and the arithmetic it has to get right is the same.
 *
 * **`Binder` holds cards of its own *and* a sub-folder**, which is the only arrangement that
 * makes a folder card's arithmetic visible: `collection_folder_summary` is direct per folder, so
 * the tile has to add `Trade binder`'s numbers in on the way up. A folder that held only cards,
 * or only sub-folders, would let a tile that summed nothing look right.
 *
 * **`Trade binder` is the nesting** — the breadcrumb's second rung, and somewhere for a drag to
 * go that is not the root. Both rows in it are printings the app cannot price at TCGplayer, so
 * its `value` is **null and not 0**, which is the one number on that tile with a rule of its own.
 * At Cardmarket one of the two prices, so the em dash is a fact about the marketplace rather
 * than about the folder — a story can switch and watch it fill in.
 *
 * **`Someday` is empty on purpose**, and it is the row that proves the most: an empty folder has
 * no `collection_folder_summary` row *at all*, because that read groups the entries. So a page
 * that built its tree from the summary rather than from `collection_folder_list` would draw two
 * folders here and never notice, and the empty-folder sentence would be unreachable.
 *
 * # And one of the three is locked
 *
 * **`Someday` is the folder this seed sets aside** (user schema v33) — the drawer with nothing in
 * it, which is the second job that row now has and the reason it is the right one to carry the
 * lock. **It is `Trade binder` that reads as issue #365's own example** (cards held for a trade:
 * owned, not available, today indistinguishable from a binder), and locking *it* was tried and
 * backed out: it holds the only Black Lotus anywhere in this seed, which `deck_theory_diff`
 * leans on for "wanted 1, and one spare in the box" — and a locked copy is not spare (spec
 * §4.2). A seed lock that quietly rewrote another fixture's meaning would be paying for one
 * story with another.
 *
 * **So the lock costs this seed nothing at all**, and that is the property being bought:
 * `Someday` holds no copies, so no list loses a row, no tile loses a number and no plan loses a
 * spare, whatever a caller asks. What a story gets is the badge — **at the root, beside an
 * unlocked sibling**, which is one screen showing both states rather than a level a reader has
 * to navigate into. A story that wants the *exclusion* presses Lock on `Binder`, and that press
 * is also what draws the inheritance, since `Trade binder` sits underneath it.
 *
 * **Nothing else here is locked**, and nothing that never asks loses anything either way: an
 * absent `excludeLocked` is every folder there is, so a caller that says nothing sees exactly
 * the collection it always saw.
 *
 * `sortOrder` is what `collection_folder_create` writes — `max + 1` **among siblings** — so the
 * two at the root are 0 and 1 while the child starts at 0 again rather than continuing their run.
 *
 * # And then five the reader did not make
 *
 * **Schema v25 turned the app's own folders into the physical ledger**, so this seed carries the
 * world the app really has: **one `kind: "deck"` folder per deck**, wearing the deck's name and
 * carrying its id, plus **exactly one `kind: "removed"` folder** called `Recently removed`. A
 * seed without them could not draw the collection page's pinned section at all, and every
 * `collection_to_deck` in a story would answer "That deck has no folder to hold its cards."
 *
 * **Deck 1's group holds two rows and deck 2's holds one** ({@link starterEntries}), while the
 * two empty ones are the point rather than a shortage: a deck whose cards were typed out of a
 * decklist owns none of them, which is the commoner state by far, and `Recently removed` starts
 * empty because nothing has been cut yet. All three shapes have to draw — and the *second*
 * non-empty group is what lets a Collection Search opened on one deck find a copy sitting in
 * another, which is the whole of the cross-deck confirmation.
 *
 * `sortOrder` is 0 on all five — a deck's group is not something the reader ordered, and
 * `collection_folder_list` sorts by name within a parent anyway.
 */
function starterCollectionFolders(decks: FakeDeck[]): FakeCollectionFolder[] {
  return [
    // **The seed's one folder with a rule** (issue #980): cards under $100, so the Alpha
    // Lightning Bolt filed here is the red one, and `Trade binder` underneath inherits the cap —
    // where both copies are unpriced at TCGplayer and so break nothing (a rule only breaks on a
    // fact the app knows).
    { id: 1, parentId: null, name: "Binder", kind: "user", deckId: null, sortOrder: 0,
      locked: false, rules: [{ kind: "price", min: null, max: 100 }] },
    { id: 2, parentId: 1, name: "Trade binder", kind: "user", deckId: null, sortOrder: 0,
      locked: false },
    // The one folder in this seed the reader has set aside — see the note above.
    { id: 3, parentId: null, name: "Someday", kind: "user", deckId: null, sortOrder: 1,
      locked: true },
    // Ids 4 through 7, in deck order, which is what {@link DECK_1_GROUP} names.
    ...decks.map((d, i) => ({
      id: 4 + i,
      parentId: null,
      name: d.name,
      kind: "deck",
      deckId: d.id,
      sortOrder: 0,
      // The app's own, so the toggle refuses it: a deck's group is already fixed.
      locked: false,
    })),
    {
      id: 4 + decks.length,
      parentId: null,
      name: "Recently removed",
      kind: "removed",
      deckId: null,
      sortOrder: 0,
      // The app's own too, and a holding area is the last thing a lock would mean anything on.
      locked: false,
    },
  ];
}

/** Deck 1's group, and the folder in this seed the *app* filed the most cards into. Named
 *  because {@link starterEntries} has to say where two of its rows are and a bare `4` is a
 *  number no reader can resolve. */
const DECK_1_GROUP = 4;

/** Deck 2's group — `Kenrith Two-Drops`, and the second folder the app filed a card into. It
 *  holds exactly one copy, and that copy is there for one reason: it is the only row a
 *  Collection Search opened on deck 1 can find sitting in a deck the reader is *not* editing,
 *  which is what the cross-deck confirmation is about. See {@link starterEntries}. */
const DECK_2_GROUP = 5;

/** Deck 4's managed wishlist folder (user schema v48) — see {@link starterWishFolders}. */
const MANAGED_TESTBED_FOLDER = 4;

/**
 * Three folders (schema v23), and each is a shape the wishlist page has to be able to draw.
 *
 * **`Ordered` holds wishes of its own *and* a sub-folder**, which is the only arrangement that
 * makes a folder card's arithmetic visible: `wishlist_folder_summary` is direct per folder, so
 * the tile has to add `Backordered`'s numbers in on the way up. A folder that held only wishes,
 * or only sub-folders, would let a card that summed nothing look right.
 *
 * **`Backordered` is the nesting** — the breadcrumb's second rung, and somewhere for a drag to
 * go that is not the root.
 *
 * **`Someday` is empty on purpose**, and it is the row that proves the most: an empty folder has
 * no `wishlist_folder_summary` row *at all*, because that read groups the wishes. So a page that
 * built its tree from the summary rather than from `wishlist_folder_list` would draw two folders
 * here and never notice, and the empty-folder sentence would be unreachable.
 *
 * `sortOrder` is what `wishlist_folder_create` writes — `max + 1` **among siblings** — so the two
 * at the root are 0 and 1 while the child starts at 0 again rather than continuing their run.
 *
 * **The fourth row is not the reader's** — deck 4's managed wishlist ({@link MANAGED_TESTBED_FOLDER}).
 */
function starterWishFolders(): FakeWishlistFolder[] {
  return [
    // **The wishlist's one folder with a rule** (issue #980): blue cards only, so the pinned Sol
    // Ring filed here — colourless, and `C` is not among the values — is the red one, while the
    // Rhystic Study beside it passes. `Backordered` inherits the rule.
    { id: 1, parentId: null, name: "Ordered", sortOrder: 0, rules: [{ kind: "colors", values: ["U"] }] },
    { id: 2, parentId: 1, name: "Backordered", sortOrder: 0 },
    { id: 3, parentId: null, name: "Someday", sortOrder: 1 },
    // **Deck 4's managed wishlist** (user schema v48, issue #512) — the folder a `Theory + Actual`
    // deck keeps with its switch on, which is the column's default. Deck 4 is the one seeded deck
    // with a plan, so a `starter` world without this row is one the app cannot produce: its first
    // launch after v48 makes it. Named after the deck, at the root, and never the reader's —
    // every hand write to it is refused (`db.ts`'s `MANAGED_WISHLIST`). Its wishes are
    // {@link MANAGED_TESTBED_FOLDER}'s rows in {@link starterWishes}.
    {
      id: MANAGED_TESTBED_FOLDER,
      parentId: null,
      name: "Rhystic Testbed",
      sortOrder: 2,
      managedDeckId: 4,
    },
  ];
}

/**
 * Eight wishes: **five loose at the root** and three filed into {@link starterWishFolders}.
 *
 * The five at the root are each a different answer to "is this filled?". The counts a story can
 * rely on, given {@link starterEntries}: the foil Ragavan reads **0 of 1** while a nonfoil
 * Ragavan sits in the collection, the any-printing Sol Ring reads **2 of 1** (both printings
 * count), and the Counterspell reads **2 of 4**. One of them names no printing at all, and that
 * matters beyond pricing now: an any-printing wish is the row a *card* drag cannot pick up,
 * because there is no printing to drag — so it is the row that only the wish drag can move, and
 * a seed without one would leave that path undrawn.
 *
 * **Every filed wish is a second row for a card the root already wants, and that is the point
 * rather than a shortage of cards.** With `folderId` in the storage grain, a card the reader
 * filed in `Ordered` and a deck sweep then re-added at the root arrives as a *new row there* —
 * so the duplicate pair is the state folders create, and `WishRow.elsewhere` is the field that
 * reports it. Three of the five root wishes therefore read `elsewhere: 1`, and Ragavan and Jace
 * read `0`, so a story has both cases without touching the store.
 *
 * **"At the root" is the sweep's default rather than its only option** since issue #437 gave
 * `deck_missing_to_wishlist` and `deck_theory_missing_to_wishlist` a destination — a reader who
 * picks `Ordered` in that dialog folds into the filed row instead, and one who picks `Someday`
 * makes a *third*. The seed is unchanged by that and deliberately so: what it stands up is the
 * pair, and the pair is what the mark is about however the second row was made.
 *
 * It has a second, quieter benefit: no card in the corpus gains a wish it did not already have,
 * so `CardSummary.wishlisted` — the heart on a search tile — is exactly what it was before the
 * folders arrived.
 */
function starterWishes(): FakeWish[] {
  const next = ids();
  return [
    // Pinned **and** foil: `ownedAgainstWish` narrows by finish, so the nonfoil Ragavan in the
    // binder fills none of this. The wishlist's whole finish rule in one row.
    pinnedWish(next(), printing("mh2", "138"), 1, { preferredFinish: "foil" }),
    // Any printing. `wishCard` resolves it to the **newest** printing of the oracle card,
    // which here is `sld 913` (2025-12-01) and not `c21 263` (2021-04-23) — and `sld 913` has
    // no `usd` key at all, so this wish renders with no unit price. That is the loose answer a
    // loose question earns, not a gap: the wish names no printing to price.
    anyPrintingWish(next(), printing("c21", "263"), 1),
    // Unowned, and a game changer — the one wish that is only ever a want.
    pinnedWish(next(), printing("pcy", "45"), 1),
    // Partly filled: two foils owned against a wish for four.
    pinnedWish(next(), printing("mh2", "267"), 4),
    // The one wish wearing entry tags (user schema v67, issue #1398) — and `Modern` capitalised
    // where the 2X2 Bolts in the binder say `modern`, so the stack tag field's suggestions have a
    // spelling to fold across the two tables.
    pinnedWish(next(), printing("wwk", "31"), 1, {
      notes: "Under $25 or not at all. The Worldwake art is the one.",
      tags: '["Cube","Modern"]',
    }),
    // Filed in `Ordered`, and a second row for the Rhystic Study already at the root: this is
    // the pair `elsewhere` exists to report. Unowned, so the folder card has a real `missing`
    // and a real subtotal rather than a row the binder already covers.
    pinnedWish(next(), printing("pcy", "45"), 1, {
      folderId: 1,
      notes: "Ordered from Card Kingdom on the 14th.",
    }),
    // The same oracle card as the any-printing Sol Ring at the root, **pinned** — so the two
    // rows differ on the grain's second term as well as its fourth, and `elsewhere` counts the
    // oracle card rather than the printing. One `c21 263` is in the binder, so this reads 1 of 2.
    pinnedWish(next(), printing("c21", "263"), 2, { folderId: 1 }),
    // The nested folder's only wish, and the narrowest case there is: same printing, same
    // (absent) finish, same everything as the Counterspell at the root — **only the folder is
    // different**, which is exactly what the grain's fourth term makes two wishes rather than
    // one row of seven copies.
    pinnedWish(next(), printing("mh2", "267"), 3, {
      folderId: 2,
      notes: "The reprint is announced; this is the pile that waits for it.",
    }),
    // --- Deck 4's managed wishlist: what its Compare dialog lists, theory less live ------------
    // Written by the deck and not the reader — {@link testbedDeckCards}' plan against its sleeved
    // list. The Black Lotus is short because the live copy sits in the switched-off Cut list; it
    // and the three after it are plain `Missing`, which is the view deck 4 follows.
    //
    // ⚠️ **The foil `sld 913` Sol Ring is NOT what a settle leaves here, and it is kept on
    // purpose.** It is the `Different printing` row — short one, and that one held as the deck's
    // two `c21 263` copies — so `missing` wants none of it (its quantity less `heldAsOtherPrinting`
    // is 0), and the first press that settles deck 4's folder in the fake drops it: a token write,
    // a `deck_update` to the name, the theory switch, the kind or the mode, a delete, an undo or a
    // redo. It predates issue #512's per-view quantity, when the folder held every row of the diff.
    // **Kept because the seeded wishlist is counted with it in**: `WishlistValueWidget`'s stories
    // read *thirteen wishes*, with this row among the copies no marketplace quotes (the corpus's
    // `sld 913` carries no price), and `db.test.ts`'s Compare-send test names it as the managed
    // row its own assertion steps around. Settling the seed would move those counts for a row no
    // story presses; a story that does settle deck 4 sees the folder `missing` really holds.
    pinnedWish(next(), printing("sld", "913"), 1, {
      folderId: MANAGED_TESTBED_FOLDER,
      preferredFinish: "foil",
    }),
    pinnedWish(next(), printing("lea", "232"), 1, { folderId: MANAGED_TESTBED_FOLDER }),
    pinnedWish(next(), printing("kld", "235"), 2, { folderId: MANAGED_TESTBED_FOLDER }),
    pinnedWish(next(), printing("mh2", "259"), 1, { folderId: MANAGED_TESTBED_FOLDER }),
    pinnedWish(next(), printing("wwk", "31"), 1, { folderId: MANAGED_TESTBED_FOLDER }),
  ];
}

/**
 * Four decks: a Modern draft, a built Commander deck, an archived one, and the deck schema v8
 * is *about*.
 *
 * `updatedAt` is staggered and every value is **below** `CLOCK_BASE`, for two reasons. The
 * gallery sorts `archived` last then `updated_at DESC`, so the order here is the order a
 * reader sees; and `stamp` measures a write from the newest row in the store, so keeping the
 * seeds under the base leaves the first edit of any story at `CLOCK_BASE + 1`.
 *
 * **Three of the four wear deck tags** (user schema v62, issue #834) — the three at the root,
 * which is the wall the gallery opens on: two on deck 1, three on deck 2, one on the archived
 * deck 3. `Budget` is on both live ones, so the tag field's suggestions — the tags decks
 * currently wear, with no table behind them — have a tag two decks share and four only one
 * does. Deck 4 wears none, and neither does any deck another seed pushes: an untagged deck is
 * the state every deck is in on the first launch of the build that added the column.
 */
const HOUR = 3_600;
const DAY = 86_400;

/**
 * The folder the fourth deck is filed in — and the reason decks 1–3 stay at the **root**.
 *
 * The gallery draws the folder it is standing in, so a deck filed away is not on the wall the
 * reader opens on. Keeping the first three unfiled is what leaves every gallery story about
 * them saying exactly what it said before folders existed, while
 * {@link starterFolders} still gives the tree something real to draw and
 * `deck_set_folder` something real to move between.
 */
const FILED_DECK_FOLDER = 2;

/** The columns {@link starterDecks}' `deck` helper fills in for a deck that says nothing about
 *  them — the schema v8 ones that are left, the three that remember where the reader was, and
 *  schema v40's kind flag beside the theory one it pairs with. (`notes` was on this list until
 *  user schema v43 replaced that column with rows; see {@link starterDeckNotes}.) */
type DefaultedDeckColumn =
  | "coverKind"
  | "folderId"
  | "theoryEnabled"
  | "virtualOnly"
  | "lastVariant"
  | "lastGroupBy"
  | "lastSortBy";

function starterDecks(): FakeDeck[] {
  /** The v8 columns and the three view-state ones default to their DDL values, so a deck below
   *  says only what is unusual about it. Deck 4 spells them all out and is written without
   *  this. */
  const deck = (
    over: Omit<FakeDeck, DefaultedDeckColumn> & Partial<Pick<FakeDeck, DefaultedDeckColumn>>,
  ): FakeDeck => ({
    coverKind: "card_art",
    folderId: null,
    // Off on the first three: the Theory/Live control **is** this boolean, and a deck that
    // draws one is a deck every story about it has to say which list it is looking at.
    theoryEnabled: false,
    // Off on all four, and required on the row rather than defaulted there because it is half
    // of the deck's *kind* — see `FakeDeck.virtualOnly`. All four of these decks track cardboard,
    // which is what every story about owned counts, shortfalls, pulls and the collection tab was
    // written against; the deck that does not is {@link virtualDeckSeed}, a seed of its own for
    // {@link bracketMismatchSeed}'s stated reason.
    virtualOnly: false,
    // The three defaults, which is what a deck nobody has touched the toolbar on holds — and
    // what keeps every story written before the editor remembered anything saying exactly what
    // it said. Deck 4 is the one that was left somewhere.
    lastVariant: "live",
    lastGroupBy: "category",
    lastSortBy: "alphabetical",
    ...over,
  });
  return [
    deck({
      id: 1,
      name: "Modern Goodstuff",
      formatKey: "modern",
      description: "Sixty legal cards and no plan. The shell every Modern story is cut from.",
      coverCardId: printing("mh2", "138").id,
      // **The deck whose group holds the most cards** — see {@link starterEntries}: two
      // Counterspells (`mh2 267`) and one damaged Ragavan (`mh2 138`) sit in folder 4, this
      // deck's group, against four of each on the list. Both are matched at `(card_id, finish)`
      // since 2026-09-07 — nonfoil against nonfoil, exactly as the list names them — so the
      // Counterspell row reads owned 2 of 4 and the Ragavan row 1 of 4. Those three copies are
      // unavailable to every other deck — the whole of what exclusivity means since schema v25.
      archived: false,
      // Two deck tags, and `Budget` is the one deck 2 wears as well.
      tags: ["Budget", "Only removal"],
      updatedAt: CLOCK_BASE - HOUR,
    }),
    deck({
      id: 2,
      name: "Kenrith Two-Drops",
      formatKey: "commander",
      description:
        "Every permanent in the 99 costs two or less. The commander is the one card that does not.",
      coverCardId: printing("eld", "303").id,
      // **A deck whose group holds exactly one card**, and that is the whole of it: every other
      // card it lists was typed out of a decklist rather than moved off a shelf, so every other
      // row reads owned 0 and `deck_to_collection` on *those* rows files nothing into
      // `Recently removed` — the deck card goes and nothing lands on the reader's desk, because
      // there was never anything behind it. A seed where every deck held its cards could not
      // draw that, and decks 3 and 4 still hold nothing at all.
      //
      // The one copy is the `c21 263` Sol Ring ({@link DECK_2_GROUP}), and it is here for a deck
      // this deck's stories are not about: it is what a Collection Search opened on **deck 1**
      // finds filed under another deck, so the confirmation that takes a card off *this* deck's
      // list has something to take. Its own Sol Ring row therefore reads owned 1 of 1.
      archived: false,
      // Carries one to-do list — see {@link starterDeckTodoLists}. The band stays shut
      // (`todosOpen` absent reads `false`), which is what every editor story written before the
      // band existed was drawn against.
      // Three deck tags, the most any seeded deck wears and on the Commander deck a tile draws
      // at the root — in the order a reader added them, which is not the alphabet's.
      tags: ["Gimmick", "No Gamechangers", "Budget"],
      updatedAt: CLOCK_BASE - DAY,
    }),
    deck({
      id: 3,
      name: "Old School 93/94",
      formatKey: "oldschool",
      description: "Twenty-two cards in, and then the prices were looked up.",
      coverCardId: printing("lea", "232").id,
      archived: true,
      // **A plan that is an exact copy of the deck**, which is not a degenerate fixture: it is
      // the state a reader reaches by building both lists card for card, and no single press
      // produces it — switching the list on **moves** the deck into the plan and leaves live
      // empty, and the explicit copy command that once made it in one step never had a caller
      // and was removed on 2026-09-27. This is the deck whose two lists genuinely agree: the
      // answer `deck_theory_diff` gives when there is nothing to buy, which is a sentence rather
      // than a blank panel. An archived deck is the cheapest place to keep it — nothing else
      // opens it. Both lists are seeded outright rather than left to a toggle, which is what
      // keeps that true whatever the switch does.
      theoryEnabled: true,
      // One deck tag, and no other deck wears it — so `Meme` is on offer only because an
      // archived deck still has it, which is what "the tags decks currently wear" means.
      tags: ["Meme"],
      updatedAt: CLOCK_BASE - 30 * DAY,
    }),
    {
      id: 4,
      name: "Rhystic Testbed",
      formatKey: "commander",
      description: "The plan beside the deck: a theory list, a pile switched off, two labels.",
      // **The one seeded deck with no cover at all**, which is why it credits nobody:
      // `coverArtist` follows the card id, and a deck with no card id has nothing to name. So
      // what its tile draws is the no-cover affordance, which is the state this seeds.
      //
      // It said `coverKind: "custom"` until 2026-08-31 and was the workbench's one deck wearing
      // a picture of the reader's own. The custom cover is deleted — the command, the
      // `/cover/<deckId>` route, the encoder and the directory — and a migration flips every
      // such row to `card_art`, which is what this line now is. **Nothing on screen moved**:
      // the fake image handler never served that route, so this deck drew the no-cover
      // affordance then too.
      coverCardId: null,
      coverKind: "card_art",
      archived: false,
      // The one deck whose managed wishlist is on (user schema v49, where `off` is the default),
      // following the Compare dialog's `Missing` view — which is what the folder seeded for it
      // below holds. A folder beside a deck reading `off` is a state the app cannot produce.
      managedWishlist: "missing",
      // Filed, so the root wall is still the three decks every gallery story was written
      // against — see {@link FILED_DECK_FOLDER}.
      folderId: FILED_DECK_FOLDER,
      // **The deck that carried the old `decks.notes` paragraph**, and the deck that carries the
      // two rows replacing it — {@link starterDeckNotes}. The paragraph is not migrated into
      // them: user schema v43 discards the column's text outright, because a table whose whole
      // point is that its rows are deliberate must not open with one nobody asked to keep.
      // **The one deck with a plan.** Everything the theory list is for is only reachable from
      // a deck that has one: the editor's Theory/Live control, `deck_theory_diff`, and the two
      // theory commands.
      theoryEnabled: true,
      // And **not** virtual, which the pair could not have said together anyway: `deck_update`
      // clears one column as it sets the other, so `true/true` is a state the store cannot hold
      // and this line is what a fixture says instead of relying on that.
      virtualOnly: false,
      // **The one deck that was left somewhere**, and all three columns say so at once: it
      // reopens on Theory, grouped by type and sorted by mana cost. Three defaults would seed
      // a memory nothing could tell from having none, which is the state the other three decks
      // already hold — and the plan is the honest thing for *this* deck to have been left on,
      // since it is the deck whose whole reason to exist is the plan beside it.
      lastVariant: "theory",
      lastGroupBy: "type",
      lastSortBy: "manaCost",
      // Carries two to-do lists — see {@link starterDeckTodoLists}. The band stays shut, deck
      // 2's reason.
      updatedAt: CLOCK_BASE - 2 * HOUR,
    },
  ];
}

/**
 * The filing tree: two roots and one child.
 *
 * Flat rows, exactly as `deck_folders` is — the tree is the reader's to build from `parentId`,
 * and this shape is the smallest one that makes that worth doing. `Ideas` is empty on purpose:
 * an empty folder is a real thing a reader has, and a tree that only ever drew folders with
 * decks in them would never show the state a new folder starts in.
 */
function starterFolders(): FakeDeckFolder[] {
  return [
    { id: 1, parentId: null, name: "Constructed", sortOrder: 0 },
    { id: FILED_DECK_FOLDER, parentId: 1, name: "Commander", sortOrder: 0 },
    { id: 3, parentId: null, name: "Ideas", sortOrder: 1 },
  ];
}

/**
 * What is in those three decks.
 *
 * All three are run through the real `validateDeck` by `world.test.ts`, which pins the exact
 * issue list each one produces (none, one, one). What follows is why those are the right three.
 *
 * **Deck 1, `modern` — 60 in the main deck, 15 in the sideboard, 2 on the Maybeboard, over 20
 * rows** (14 + 5 + 1). The three *copy* totals are what `world.test.ts` pins and none of them has
 * ever moved; the **row** count is quoted only in prose, in `DeckEditor.stories.tsx` and
 * `DecksPage.stories.tsx`, and both say **18** — which was already one short before the
 * sideboard's basic below arrived, because that figure was measured on 2026-08-11 and the foil
 * `mh2 259` row joined the main deck afterwards. A prose-only edit routes to neither CI job,
 * which is exactly how a number gets to be wrong twice. Every
 * row of those first two categories is `modern: "legal"` (measured over `CARDS` 2026-08-09),
 * **one card appears in two of them and it is a Forest**, and the twenty lands are basics plus
 * `Urza's Saga` — so it validates clean, with an issue list of exactly zero. That one overlap is
 * deliberate and is argued at the row itself: a basic is the only card a format's copy limit
 * lets sit in both piles, which is what makes it the seed's fixture for a printing short in two
 * active categories. The corpus has no Plains and no
 * Mountain, which is why a deck whose spells are mostly red runs Forests and Islands; it is a
 * fixture with a real curve and a real land count, not a list anyone would sleeve. The
 * Maybeboard row is `Ancient Tomb`, which is `modern: "not_legal"` **on purpose**: an
 * **inactive** category counts toward nothing at all — not size, not copies, not legality, and
 * no copy of the deck's is attributed to it — and a pile holding an illegal card is the only way
 * a story can show that. It is inactive because it was seeded that way, not because of its kind:
 * switch it on and the deck reports an illegal card.
 *
 * **Deck 2, `commander` — 99 main + 1 commander + 1 companion.** Kenrith commands, so colour
 * identity constrains nothing and every card in the fixture is available. The 15 nonbasics are
 * all permanents of mana value ≤ 2 or non-permanents, which means Lurrus's condition is broken
 * by **exactly one card and that card is the commander** — measured: the deck's whole issue
 * list is one error reading "Lurrus of the Dream-Den needs every permanent card in your deck to
 * have mana value 2 or less; Kenrith, the Returned King does not." `companions.ts`'
 * `STARTING_DECK` is `SIZE_KINDS` (`main`, `commander`, a switched-on `maybe`), so Kenrith at
 * mana value 5 is inside the pile Lurrus judges. That is not a mistake in the fixture — it is
 * unavoidable here and worth staging deliberately. Lurrus is `WB`, so its commander's identity
 * must cover `W` and `B`, and
 * the corpus's only legends that wide are Kenrith (mana value 5) and Tymna (3); every
 * legal-companion arrangement is out of reach, and the app's own note says as much ("most of
 * why Lurrus is not an EDH companion"). The 84 basics are what singleton leaves: 99 − 15
 * distinct nonbasics, and basics are the one card a singleton format lets repeat.
 *
 * **Deck 3, `oldschool` — 22 main, archived.** Under the 60-card minimum on purpose ("Old
 * School decks need at least 60 cards; you have 22." is its whole issue list): an archived deck
 * is one somebody stopped working on, and it is the cheapest place to keep the "below the
 * minimum" branch reachable without spoiling a deck a story is likely to open.
 * Black Lotus and Ancestral Recall are `oldschool: "restricted"`, at one copy each, which is
 * `restricted_semantic: "max_one"` satisfied rather than asserted.
 */
function starterDeckCards(categories: FakeDeckCategory[]): FakeDeckCard[] {
  const next = ids();
  /** A row, filed under this deck's category of that kind. */
  const filed = (deckId: number, card: FakeCard, kind: CategoryKind, quantity: number) =>
    deckCard(next(), deckId, card, categoryOf(categories, deckId, kind), quantity);
  const main = (deckId: number, card: FakeCard, quantity: number) =>
    filed(deckId, card, "main", quantity);
  return [
    // --- deck 1: 20 lands + 40 spells --------------------------------------------------
    main(1, printing("unf", "239"), 10),
    main(1, printing("lea", "288"), 6),
    // **The one seeded foil row in a *live* list** — deck 4's plan holds the other, and the two
    // are seeded for different reasons. This one is deliberately *beside* three regular copies of
    // the same printing: `deck_cards.finish` is part of the grain, so this is what a pile holding
    // a printing twice looks like — and it is the state every foil story needs and no story can
    // build for itself, since a seed is the world.
    //
    // Urza's Saga because MH2 printed one (`finishes: '["nonfoil","foil"]'` in the corpus), and
    // the finish menu greys on a printing sold in one — a foil row seeded on a nonfoil-only
    // card would draw the sheen over a control that refuses to change it.
    deckCard(next(), 1, printing("mh2", "259"), categoryOf(categories, 1, "main"), 1, {
      finish: "foil",
    }),
    main(1, printing("mh2", "259"), 3),
    main(1, printing("2x2", "117"), 4),
    main(1, printing("mh2", "138"), 4),
    main(1, printing("fut", "153"), 4),
    main(1, printing("isd", "51"), 4),
    main(1, printing("mh2", "267"), 4),
    main(1, printing("eld", "115"), 4),
    main(1, printing("gtc", "148"), 4),
    main(1, printing("nph", "57"), 4),
    main(1, printing("wwk", "31"), 4),
    main(1, printing("kld", "235"), 4),
    // 15 exactly, which is `sideboardMax` for Modern. **Four of the five are in neither the main
    // deck nor each other**, because the copy limit counts main and side together.
    filed(1, printing("gtc", "215"), "side", 4),
    filed(1, printing("apc", "128"), "side", 4),
    filed(1, printing("acr", "211"), "side", 4),
    filed(1, printing("nph", "9"), "side", 2),
    // **The fifth is the exception on purpose: the one printing this seed files in two *active*
    // piles.** That is the shape `deck_pull_plan` and `deck_missing_plan` fold — one row whose
    // `short` is the sum over both and whose `categories` names each of them once — and no story
    // can build it for itself, because a seed is the world. A **basic land** is the only card
    // that can sit in both without breaking the copy limit (`copyLimitFor` answers `Infinity`
    // for one), and the copy comes off the Elesh Norn above rather than being added: the
    // sideboard stays at 15, the main deck at 60, the Maybeboard at 2 — so deck 1's size, its
    // empty issue list and its missing count are all exactly what they were.
    //
    // It completes the set of four this deck needs for the `Add missing to collection` dialog,
    // and the other three were already here for their own reasons — worth naming, because each
    // is one line away from being lost to an unrelated edit:
    //
    // * **One card short in two finishes** — the foil and the three regular `mh2 259` above,
    //   which fold to two rows of one printing at `(cardId, finish)` and are ticked separately.
    // * **A row with exactly one matching wish** — `wwk 31`, wished once at the root
    //   ({@link starterWishes}), so the press clears it and the row says which folder it clears
    //   from.
    // * **A row with two matching wishes** — `mh2 267`, wished at the root *and* in
    //   `Backordered`, which is the ambiguous case the write leaves standing: no picker, so none
    //   or two-or-more is untouched.
    filed(1, printing("unf", "239"), "side", 1),
    filed(1, printing("tmp", "315"), "maybe", 2),

    // --- deck 2: the 99, then the two cards outside it ---------------------------------
    main(2, printing("c21", "263"), 1),
    main(2, printing("kld", "235"), 1),
    main(2, printing("dom", "168"), 1),
    main(2, printing("isd", "51"), 1),
    main(2, printing("mh2", "138"), 1),
    main(2, printing("fut", "153"), 1),
    main(2, printing("mh2", "259"), 1),
    main(2, printing("tmp", "315"), 1),
    main(2, printing("2x2", "117"), 1),
    main(2, printing("mh2", "267"), 1),
    main(2, printing("ema", "32"), 1),
    main(2, printing("apc", "128"), 1),
    main(2, printing("gtc", "148"), 1),
    main(2, printing("nph", "57"), 1),
    main(2, printing("acr", "211"), 1),
    main(2, printing("unf", "239"), 42),
    main(2, printing("lea", "288"), 42),
    filed(2, printing("eld", "303"), "commander", 1),
    filed(2, printing("iko", "226"), "companion", 1),

    // --- deck 3 -------------------------------------------------------------------------
    main(3, printing("lea", "232"), 1),
    main(3, printing("lea", "47"), 1),
    main(3, printing("lea", "161"), 4),
    main(3, printing("lea", "288"), 16),
    // Its plan, copy for copy — the only pair of lists in any seed that `deck_theory_diff`
    // answers **nothing** about.
    ...[
      [printing("lea", "232"), 1],
      [printing("lea", "47"), 1],
      [printing("lea", "161"), 4],
      [printing("lea", "288"), 16],
    ].map(([card, quantity]) =>
      deckCard(
        next(),
        3,
        card as FakeCard,
        // The plan's own Main deck (v53) — a theory row is filed into a theory pile.
        categoryOf(categories, 3, "main", "theory"),
        quantity as number,
        { variant: "theory" },
      ),
    ),
  ];
}

/**
 * Deck 4's two lists — **the only rows in any seed with a `theory` variant**, and the only ones
 * carrying a label.
 *
 * Everything schema v8 added is reachable from this one deck, and each piece is here to be seen
 * rather than to be counted:
 *
 * * **A real difference between the two lists, in both of the shapes the dialog files a row
 *   under.** The plan wants a Smuggler's Copter and a Jace the deck does not have — `Missing`,
 *   cards to go and find. It also names the **foil** `sld 913` Sol Ring against the two regular
 *   `c21 263` copies the deck sleeves: short by one, and that one copy is already on the table
 *   as a different printing *and* a different object, so the row reads `heldAsOtherPrinting: 1`
 *   and files under `Different printing`. That pair is what makes this deck the fixture for the
 *   whole of issue #164. What the list still never carries is the other direction — what live
 *   has and theory dropped is a cut the reader already made, and this list runs one way only.
 * * **A card with a rule violation.** Two Sol Rings in a singleton format, which the engine
 *   reports against the card. The plan is the fix, which is what a plan is for.
 * * **Two game changers**, Rhystic Study and Consecrated Sphinx, so the editor's game-changer
 *   figure is a number rather than a zero.
 * * **A card in a switched-off pile the reader named.** Black Lotus is `commander: "banned"`,
 *   and filed under the inactive "Cut list" it produces no issue at all — the same silence the
 *   Maybeboard gives, from a category with no special kind. Switch it on and the deck reports a
 *   banned card.
 * * **A labelled card.** One label on one row — and since schema v21 that is the *whole* of what
 *   `DeckDetail.labels` describes: a label belongs to no deck, so what this deck has is a card
 *   wearing one. The labels no card here wears are `deck_label_all`'s, one section down in the
 *   Labels dialog.
 */
function testbedDeckCards(
  categories: FakeDeckCategory[],
  labels: FakeDeckLabel[],
  startId: number,
): FakeDeckCard[] {
  let id = startId;
  const cut = labels.find((l) => l.name === "Cut candidate")!;
  const filed = (
    card: FakeCard,
    name: string,
    quantity: number,
    variant: DeckVariant,
    over: Partial<FakeDeckCard> = {},
  ) =>
    deckCard(id++, 4, card, categoryNamed(categories, 4, name, variant), quantity, {
      variant,
      ...over,
    });

  return [
    // --- live: what is sleeved up -------------------------------------------------------
    filed(printing("eld", "303"), "Commander", 1, "live"),
    // Two copies in a singleton format, wearing the label that says the reader knows.
    filed(printing("c21", "263"), "Ramp", 2, "live", { labelId: cut.id }),
    filed(printing("pcy", "45"), "Card advantage", 1, "live"),
    filed(printing("mp2", "8"), "Card advantage", 1, "live"),
    // Banned in Commander, and silent because the pile it is in is switched off.
    filed(printing("lea", "232"), "Cut list", 1, "live"),

    // --- theory: the plan ---------------------------------------------------------------
    filed(printing("eld", "303"), "Commander", 1, "theory"),
    // One, not two: the plan is still where the singleton copy limit gets fixed. What changed on
    // 2026-08-22 is *which* Sol Ring — **the foil Secret Lair against the deck's two regular
    // precon copies** — and that one substitution is what makes deck 4 the fixture for the whole
    // of issue #164.
    //
    // A different printing **and** a different object at once, which is the pair the comparison
    // keys on (`(cardId, finish)`) and the pair `heldAsOtherPrinting` folds back together: the
    // row is short by one, every copy of that shortfall is already on the table as cardboard the
    // reader owns, and so it files under `Different printing` rather than `Missing`. That is also
    // why the dialog's view is called `Different printing` and not "different art" — a finish is
    // a different piece of cardboard here, not a different picture. It is deck 4's only theory
    // row with a `FinishMark` to draw, and the only one whose pinned wish carries a
    // `preferredFinish` the whole way to the wishlist.
    //
    // `foil` and not `null` because `sld 913` is `finishes: '["foil"]'`: a regular copy of it is
    // a piece of cardboard that does not exist, and {@link deckCard}'s note above states the
    // convention this row is the second instance of. It is also unpriced in every currency — the
    // foil rate is null too — which the Black Lotus below no longer has to itself.
    filed(printing("sld", "913"), "Ramp", 1, "theory", { finish: "foil" }),
    // **Wanted in an active pile while the live copy sits in the switched-off one**, which is
    // the case that proves the exclusion runs on *both* sides: the Cut list's Black Lotus is
    // not "held", so the plan is short of one. It is also unpriced — `lea` Black Lotus is quoted
    // in euros and in nothing else — so it is a row whose cost a total cannot count, and the
    // figure says so rather than rounding it to zero. Since 2026-08-22 it is not the only one:
    // the `sld 913` Sol Ring above is quoted in no currency at all.
    filed(printing("lea", "232"), "Ramp", 1, "theory"),
    // Wanted and not held. The collection records this printing without holding a copy, so it
    // reads no spare either — a zero that came from the real arithmetic.
    filed(printing("kld", "235"), "Ramp", 2, "theory"),
    filed(printing("mh2", "259"), "Ramp", 1, "theory"),
    filed(printing("pcy", "45"), "Card advantage", 1, "theory"),
    filed(printing("mp2", "8"), "Card advantage", 1, "theory"),
    filed(printing("wwk", "31"), "Card advantage", 1, "theory"),
  ];
}

/**
 * The note that names cards, so the rows in {@link starterDeckNoteCards} can point at it without
 * a lookup — `deck_note_cards.note_id`, which is the only thing an attachment is keyed by.
 */
const TESTBED_NOTE = 1;

/**
 * **Deck 4's two notes**, and the only ones in any seed — user schema v43's `deck_notes`, which
 * is what replaced `decks.notes`.
 *
 * The column they replace was a single paragraph on this very deck, and the rung deliberately
 * **discards** it rather than copying it into a first row: the whole point of the new table is
 * that its rows are ones a reader chose to make, so these are two notes somebody wrote and not
 * one paragraph converted.
 *
 * **Two of them, because "names some cards" and "names none" are the two states the band draws
 * differently**, and a seed carrying one would leave the other to a story that cannot build it —
 * a seed is the world.
 *
 * * **The first names two cards, and both are Game Changers.** Rhystic Study and Consecrated
 *   Sphinx, deck 4's own pair, and that is a fixture rather than decoration: the note glyph is
 *   folded **into** `QuantityTag` beside the crown rather than drawn as a new corner, so a card
 *   that is crowned *and* noted is the one thing that pins the fold, and no story could reach it
 *   without a seeded attachment. It also gives the band's row a card-count chip to draw, and
 *   `notedOracleIds` two ids rather than one.
 * * **The second names none and its title is blank**, which is two states in one row and neither
 *   is a missing value. A note naming no card is the ordinary case; a blank title reads as the
 *   body's first line, a derivation `features/decks/deckNotes.ts` makes at *render* and this
 *   seed therefore stores nothing of — which is exactly why a fixture has to reach it. Its
 *   first line is a heading, so the fallback has the marker to strip as well as the line to
 *   take.
 *
 * **Deck 4 and not deck 1**, which is {@link virtualDeckSeed}'s rule one table down: a note on
 * the shell deck would put a glyph on two tiles in every story ever written against it, where
 * deck 4 is the testbed every unusual deck-level state already lives on — the plan, the
 * switched-off pile, the label, the folder, the remembered tab. It is also where the paragraph
 * this table replaces was seeded.
 *
 * The bodies are CommonMark in the dialect `features/decks/noteMarkdown.ts` pins, and between
 * them they reach a paragraph, a heading, a bullet list, bold and italic — so the read-only
 * renderer has more than one block kind to draw without a story typing one.
 */
function starterDeckNotes(): FakeDeckNote[] {
  return [
    {
      id: TESTBED_NOTE,
      deckId: 4,
      title: "The two game changers, and why there is no third",
      body:
        "Two game changers is the whole budget at bracket 3.\n\n" +
        "- **Rhystic Study** — nobody pays, and that is the whole card\n" +
        "- *Consecrated Sphinx* — worse in a race, better at a long table\n\n" +
        "A third would push the estimate to 4, so these two stay and nothing joins them.",
      sortOrder: 0,
      // Under {@link CLOCK_BASE} like every other seeded row, so the first write of any story
      // still lands at `CLOCK_BASE + 1` — {@link starterDecks}' rule, and these are the first
      // seeded rows outside `decks` to carry a pair of timestamps a reader could sort on.
      createdAt: CLOCK_BASE - DAY,
      updatedAt: CLOCK_BASE - 2 * HOUR,
    },
    {
      id: 2,
      deckId: 4,
      // **Blank, and stored blank.** Not `null` — the column is `TEXT NOT NULL DEFAULT ''` — and
      // not filled in from the body here, because the whole argument for deriving it at render
      // is that a stored copy would go stale the moment the body was edited.
      title: "",
      body:
        "## Cut list is switched off, not emptied\n\n" +
        "The cards are still there when I change my mind. Switch the pile back on and the " +
        "deck reports a banned card, which is the point of leaving it where it is.",
      sortOrder: 1,
      createdAt: CLOCK_BASE - HOUR,
      updatedAt: CLOCK_BASE - HOUR,
    },
  ];
}

/**
 * What the first note names — **by `oracleId`, never by a printing id**.
 *
 * Read off the printings rather than typed, which is this file's rule for every card reference:
 * a row that disagrees with its own card is a fixture nothing can catch. The consequence is the
 * one worth seeing in a story — the note follows the *card*, so it draws on deck 4's live rows
 * and on its theory rows alike, and it would survive the reader swapping either to a different
 * printing.
 */
function starterDeckNoteCards(): FakeDeckNoteCard[] {
  return [
    { id: 1, noteId: TESTBED_NOTE, oracleId: printing("pcy", "45").oracleId },
    { id: 2, noteId: TESTBED_NOTE, oracleId: printing("mp2", "8").oracleId },
  ];
}

/**
 * The seeded `deck_todo_lists` rows (user schema v59) — three lists on two decks.
 *
 * **The first two are v58's two `decks.todos` bodies, converted the way the rung converts
 * them**: one row each, titled `To-do`, stamped with the deck's own `updatedAt`. They keep what
 * they were seeded for — deck 2's is one open item and nothing nested, and deck 4's has an open
 * item with two sub-to-dos, one done and one not, beside a done item, so a done to-do sits at
 * both depths, the widget's `Show completed` switch has something to hide at each and
 * `Show sub-to-dos` has something to fold away. The indent is two spaces, and nothing depends on
 * the number: `todoMarkdown.ts` compares indent widths against a stack rather than dividing by a
 * constant. Every body there is a #672 body — every line a to-do — which is the shape the reader
 * must keep reading exactly as before.
 *
 * **The third makes deck 4 the deck with two lists**, and it is the one written in v59's wider
 * dialect: a heading, to-dos under it, a paragraph between two runs of to-dos. So the band has
 * two cards to lay out, the widget has two lists to group under one deck, and the reader has
 * every block kind to draw without a story typing one. Deck 4 and not a fifth deck, for
 * {@link virtualDeckSeed}'s reason: a new deck in `starter` would move every count every story
 * was written against.
 *
 * Stamped under {@link CLOCK_BASE} and no later than their deck, so `every_deck_todo_list`'s
 * newest-first order reads deck 4's `To-do`, deck 4's `Mana`, then deck 2's.
 */
function starterDeckTodoLists(): FakeDeckTodoList[] {
  return [
    {
      id: 1,
      deckId: 2,
      title: "To-do",
      body: "- [ ] Cut three creatures",
      sortOrder: 0,
      createdAt: CLOCK_BASE - DAY,
      updatedAt: CLOCK_BASE - DAY,
    },
    {
      id: 2,
      deckId: 4,
      title: "To-do",
      body: [
        "- [ ] Revise tokens",
        "  - [ ] Add a Treasure maker",
        "  - [x] Cut Clue tokens",
        "- [x] Sleeve the deck",
      ].join("\n"),
      sortOrder: 0,
      createdAt: CLOCK_BASE - 2 * HOUR,
      updatedAt: CLOCK_BASE - 2 * HOUR,
    },
    {
      id: 3,
      deckId: 4,
      title: "Mana",
      body: [
        "## Mana",
        "",
        "- [ ] Cut a land",
        "  - [x] Check curve",
        "",
        "Some notes about **why**.",
        "",
        "- [ ] Revise tokens",
      ].join("\n"),
      sortOrder: 1,
      createdAt: CLOCK_BASE - 3 * HOUR,
      updatedAt: CLOCK_BASE - 3 * HOUR,
    },
  ];
}

/**
 * **Three labels, belonging to no deck** — one app-wide list, since schema v21.
 *
 * There were four, two of them a second `Cut candidate` made by a second deck, because a label
 * was per-deck data and a name used twice was two rows. That is exactly what the app-wide grain
 * refuses now, so the duplicate is gone and what is left is the shape both label surfaces are
 * about: one label a deck's list is **wearing** (`Cut candidate`, on `Rhystic Testbed`'s two
 * Ramp copies), one worn only elsewhere (`Budget swap`), and one worn by nothing at all
 * (`Combo piece`).
 *
 * That third row is the one no `deck_label_list` can answer and is why `deck_label_all` exists: a
 * label the reader made before any card wore it is still a label they own. Between them the
 * three seed every state the Labels dialog's two sections and the "More labels…" dialog draw.
 */
function starterLabels(): FakeDeckLabel[] {
  return [
    { id: 1, name: "Cut candidate", color: "ember" },
    { id: 2, name: "Budget swap", color: "moss" },
    // Worn by no row, which is the state the Labels dialog's second section and the
    // "More labels…" dialog both exist to draw: a label the reader made that no card in the open
    // list wears.
    // There is no second `Cut candidate` any more — one name is one row, app-wide.
    { id: 3, name: "Combo piece", color: "gold" },
  ];
}

/**
 * The `deck_tokens` rows — **three against a list nothing seeds**, and that asymmetry is the
 * feature rather than a gap in this seed. Shaped **as user schema v52 leaves a database**, so the
 * workbench shows what an upgraded reader sees: every row that named a printing became entries
 * in both lists ({@link starterDeckTokenPrintings}) and kept only its state.
 *
 * The tokens a deck needs are derived from its cards on every read (`db.ts`'s `TOKEN_PARTS`), so
 * the populated panel comes for free: **deck 1 makes five** — a Treasure from Ragavan and from
 * Smuggler's Copter, a Construct from Urza's Saga, the two same-named Wurms from Elesh Norn in
 * its *sideboard*, and the emblem from Jace — while deck 2 makes two, deck 4 makes one, and
 * **deck 3 makes none at all**, which is the empty state a story needs and gets from a real
 * deck rather than from an empty world. Deck 1's Maybeboard names a Treasure too and must
 * contribute nothing, because an inactive category counts toward nothing.
 *
 * * **A legacy count of zero** (deck 1's Construct). A pre-v52 row that stored a count and no
 *   printing, which the rung leaves alone: the count keeps meaning "the implicit entry's
 *   quantity", so the Construct draws one implicit tile at **0**. Every untouched token reads 0
 *   too since managed tokens (spec §3.1), so this row now differs from its neighbours only in
 *   being stored — which is what keeps it: a legacy count is still honoured, and a seed that
 *   dropped it would stop proving that.
 * * **A dismissal** (deck 1's lifelink Wurm), **as an older peer would sync one in**. Dismiss is
 *   retired and a launch pass turns `hidden` back into an ordinary token (spec §3.3), but a word
 *   an older build writes after that pass has run reaches this build first — and until the next
 *   launch it is drawn like any other token (Review Focus 1). So it stays seeded: the band draws
 *   it beside its twin, the two Wurms that differ only in their rules text.
 * * **A hand-added token nothing derives** (deck 2's emblem). Deck 2 runs no Jace, so this row
 *   comes back `derived: false` with an empty `sources` — which is also what
 *   `deck_token_add_printing` makes of a token nothing derives. Its printing is an entry now, in
 *   both lists.
 *
 * **Deck 1's Treasure has no row here any more**: before v52 it carried an art and a count, and
 * the rung moved both into its entries and cleared them, which left a row saying `auto` and
 * nothing else — the empty row, which is not representable. **Nothing is seeded on deck 3**,
 * whose empty panel is the point.
 */
function starterDeckTokens(): FakeDeckToken[] {
  const at = CLOCK_BASE - HOUR;
  return [
    {
      id: 2,
      deckId: 1,
      oracleId: TOKEN_ORACLE.construct,
      quantity: 0,
      state: "auto",
      createdAt: at,
      updatedAt: at,
    },
    {
      id: 3,
      deckId: 1,
      oracleId: TOKEN_ORACLE.wurmLifelink,
      quantity: null,
      state: "hidden",
      createdAt: at,
      updatedAt: at,
    },
    {
      id: 4,
      deckId: 2,
      oracleId: TOKEN_ORACLE.okoEmblem,
      quantity: null,
      state: "manual",
      createdAt: at,
      updatedAt: at,
    },
  ];
}

/**
 * The `deck_token_printings` entries — **what v52's conversion
 * (`deck_tokens::convert_legacy_picks`, a launch pass, not the rung) files from the two pre-v52
 * rows that named a printing**, one entry per list at `coalesce(quantity, 1)` in the printing's
 * default finish — `nonfoil` for both, each sold plain as well as foil:
 *
 * * **Deck 1's Treasure**, the older `tafr` printing at four — the reader kept it over the one
 *   the resolver names (`thob`), so the tile draws an art and a count that are both the
 *   reader's, and Remove printing has a stored entry to take away.
 * * **Deck 2's hand-added emblem** at one — a count nobody set, taken at the conversion's `?? 1`.
 *
 * Both lists get both, because the pre-v52 override was shared by both lists and copying it is
 * what keeps each list drawing what it drew. Every other token here draws its implicit entry.
 */
function starterDeckTokenPrintings(): FakeDeckTokenPrinting[] {
  const at = CLOCK_BASE - HOUR;
  const entry = (
    id: number,
    deckId: number,
    variant: DeckVariant,
    oracleId: string,
    cardId: string,
    quantity: number,
  ): FakeDeckTokenPrinting => ({
    id,
    deckId,
    variant,
    oracleId,
    cardId,
    finish: "nonfoil",
    quantity,
    createdAt: at,
    updatedAt: at,
  });
  return [
    entry(1, 1, "live", TOKEN_ORACLE.treasure, TOKEN_PRINTING.treasureTafr, 4),
    entry(2, 1, "theory", TOKEN_ORACLE.treasure, TOKEN_PRINTING.treasureTafr, 4),
    entry(3, 2, "live", TOKEN_ORACLE.okoEmblem, TOKEN_PRINTING.okoEmblem, 1),
    entry(4, 2, "theory", TOKEN_ORACLE.okoEmblem, TOKEN_PRINTING.okoEmblem, 1),
  ];
}

/**
 * A timestamp `daysAgo` days back at a fixed local hour — **the one clock in this file that is
 * not {@link CLOCK_BASE}**, and the exception is forced.
 *
 * Every other timestamp here is an *ordering* number and `db.ts`'s simplification 7 says so:
 * nothing renders one as a date. `deck_audit.at` is the exception, because `auditText`'s day
 * grouping renders exactly that — so a history dated from a fixed instant in the past would
 * file every row under one absolute heading and put "Today" and "Yesterday" out of reach.
 * A fixed *hour* rather than an offset in seconds, because an offset crosses midnight and files
 * a story's entries under the wrong day whenever the catalogue is opened late.
 */
function daysAgo(days: number, hour: number, minute: number): number {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

/**
 * What has happened to the seeded decks — **the past their writes wrote**, which is what makes
 * a drawer opened on the first frame of a story show a history rather than a blank column.
 * Every write in `db.ts` appends to this same table, so a change made during a story lands
 * above these under "Today" — whatever the hour: today's rows sit at fixed times that are still
 * ahead of the clock for most of the day, so `db.ts`'s `record` stamps one second past the
 * newest of them rather than trusting the wall clock (issue #1189).
 *
 * **Deck 4 carries a week of building**, three days of three different shapes: one that gained
 * and cut, one that only cut, and the day the deck was made. Every kind is represented, because
 * the drawer's filter chips are only worth pressing if there is something behind each of them.
 *
 * **Deck 3 carries rows written by a build that knew more than this one** — a `kind` this app
 * has never met and a payload it cannot parse. That is not a curiosity: a database outlives the
 * app that wrote it, so this build may be older *or* newer than the one that wrote a row, and
 * `auditText.ts` is total over both. An archived deck is the honest place for it.
 *
 * **Decks 1 and 2 carry none**, which is a state too: the drawer's empty column, and the one a
 * reader meets on a deck they have not edited since the table existed.
 */
function starterAudit(): FakeDeckAudit[] {
  let id = 0;
  const row = (
    deckId: number,
    kind: DeckAuditKind,
    at: number,
    payload: string,
    over: Partial<FakeDeckAudit> = {},
  ): FakeDeckAudit => ({
    id: (id += 1),
    deckId,
    at,
    variant: "live",
    kind,
    cardId: null,
    cardName: null,
    payload,
    delta: 0,
    ...over,
  });
  /** A row about one printing, named as the backend denormalises it — the card's own name,
   *  copied at write time, which is the one name a history line keeps when the printing goes. */
  const card = (
    deckId: number,
    kind: DeckAuditKind,
    at: number,
    setCode: string,
    collectorNumber: string,
    payload: string,
    delta: number,
  ): FakeDeckAudit => {
    const p = printing(setCode, collectorNumber);
    return row(deckId, kind, at, payload, { cardId: p.id, cardName: p.name, delta });
  };

  return [
    // --- deck 4: a week of building, oldest first (the read sorts it) --------------------
    row(4, "folder", daysAgo(6, 18, 0), '{"action":"move","folder":"Constructed › Commander"}'),
    row(4, "deck", daysAgo(6, 18, 1), '{"field":"format","from":"casual","to":"commander"}'),
    card(4, "add", daysAgo(6, 18, 2), "eld", "303", '{"category":"Commander","quantity":1}', 1),
    // The one `deck`-kind row that moves the day header's arithmetic, and by five — every
    // *other* nonzero delta in this table belongs to a card-shaped kind. **No build writes this
    // shape any more**: its writer was the theory list's copy-from-live command, removed on
    // 2026-09-27 without ever having had a caller. It stays because `auditText.ts` still renders
    // a `copied` payload and the drawer still sums whatever `delta` a row carries, so the row is
    // the fixture that keeps that reading path drawn rather than a state a reader can reach.
    row(4, "deck", daysAgo(6, 18, 3), '{"field":"theory","copied":5}', {
      variant: "theory",
      delta: 5,
    }),

    row(4, "category", daysAgo(1, 20, 15), '{"action":"deactivate","name":"Cut list"}'),
    // The one shape a `quantity` row takes in a singleton deck: basic lands, which CR 100.2a
    // exempts from every copy limit.
    card(4, "quantity", daysAgo(1, 22, 24), "lea", "288", '{"category":"Ramp","from":3,"to":7}', 4),
    card(4, "remove", daysAgo(1, 22, 31), "isd", "51", '{"category":"Ramp","quantity":1}', -1),

    card(
      4,
      "label",
      daysAgo(0, 11, 4),
      "c21",
      "263",
      '{"label":"Cut candidate","previous":null}',
      0,
    ),
    row(
      4,
      "category",
      daysAgo(0, 11, 20),
      '{"action":"rename","name":"Card advantage","previousName":"Value"}',
    ),
    card(
      4,
      "remove",
      daysAgo(0, 13, 51),
      "mp2",
      "8",
      '{"category":"Draw","reason":"cut for the curve"}',
      -1,
    ),
    card(
      4,
      "swap",
      daysAgo(0, 13, 58),
      "c21",
      "263",
      '{"fromSet":"c21","toSet":"sld","folded":true}',
      0,
    ),
    card(4, "move", daysAgo(0, 14, 9), "avr", "6", '{"from":"Creature","to":"Maybeboard"}', 0),
    card(4, "add", daysAgo(0, 14, 12), "kld", "235", '{"category":"Ramp","quantity":1}', 1),

    // --- deck 3: written by a build that knew more than this one -------------------------
    card(3, "add", daysAgo(0, 15, 55), "mh2", "138", '{"category":"Main deck","quantity":1}', 1),
    // A payload that is not JSON at all. `auditText.ts` degrades to the shortest honest
    // sentence rather than throwing, and the row keeps its date, its delta and its place.
    row(3, "category", daysAgo(0, 16, 12), "{oh dear"),
    // A kind this build has never heard of, which lands in the drawer's sixth chip — the one
    // that exists only when such a row does. A row that matched no chip and quietly vanished
    // would be a log with a hole in it.
    row(3, "teleported" as DeckAuditKind, daysAgo(0, 16, 40), '{"whither":"the shadow realm"}', {
      delta: 3,
    }),
  ];
}

/**
 * What has happened to the seeded **collection and wishlist** — the other half of the home
 * page's feed, and {@link starterAudit}'s design one table over.
 *
 * `activity_recent` reads this and `deck_audit` as one list, so these rows are timed to **land
 * between** the deck rows above rather than beside them: the day a story opens on holds a deck
 * line, a collection line and a wishlist line interleaved, which is the only arrangement that
 * shows what the feed is for. A seed whose two halves sat in different weeks would draw two
 * lists under one heading and prove nothing about the union.
 *
 * **Three days, and each is a different shape of day.** The oldest is one bulk press and its
 * folder — the reader starting over — which is what gives the roll-up a day of `+40 / −89` to
 * print; the middle day is ordinary tidying; today is a mixture with a deck's own week running
 * through it.
 *
 * **Every kind the column CHECKs is here**, which is `starterAudit`'s argument about the
 * drawer's chips read one table over and made about sentences instead: `activityText.ts` words
 * sixteen `(scope, kind)` pairs and a seed reaching eight of them leaves half of that file
 * undrawn in the workbench. What is deliberately *not* here is a kind this build has never heard
 * of — that row is `starterAudit`'s to carry, because the `activity` CHECK refuses a ninth word
 * and a newer build would have to rebuild the constraint to write one.
 *
 * **The two bulk shapes are both here and they are not the same row.** A wishlist `add` naming
 * **no card** and carrying a `cards` count is a *run* — the deck shopping-list press — and it is
 * the one payload that changes which sentence its own kind draws.
 *
 * `delta` is signed copies and `0` wherever the change was not about copies: a move between
 * drawers, a field edit and a folder rename all record `0`, because a roll-up that counted a
 * move would double a card that only ever changed shelf.
 */
function starterActivity(): FakeActivity[] {
  let id = 0;
  const row = (
    scope: FakeActivity["scope"],
    kind: FakeActivity["kind"],
    at: number,
    payload: string,
    delta = 0,
  ): FakeActivity => ({
    id: (id += 1),
    at,
    scope,
    kind,
    cardId: null,
    cardName: null,
    payload,
    delta,
  });
  /** A row about one printing, named as the backend denormalises it — {@link starterAudit}'s
   *  own helper, and for its reason: the name copied at write time is the one a feed line keeps
   *  the day that printing leaves the card database. */
  const card = (
    scope: FakeActivity["scope"],
    kind: FakeActivity["kind"],
    at: number,
    setCode: string,
    collectorNumber: string,
    payload: string,
    delta: number,
  ): FakeActivity => {
    const p = printing(setCode, collectorNumber);
    return { ...row(scope, kind, at, payload, delta), cardId: p.id, cardName: p.name };
  };

  return [
    // --- six days ago: the reader starts over ---------------------------------------------
    row("wishlist", "clear", daysAgo(6, 16, 40), '{"cards":89}', -89),
    row("collection", "import", daysAgo(6, 17, 12), '{"cards":40,"rows":37}', 40),
    row("collection", "folder", daysAgo(6, 17, 20), '{"action":"create","name":"Binder"}'),

    // --- three days ago: ordinary tidying --------------------------------------------------
    card(
      "collection",
      "add",
      daysAgo(3, 9, 40),
      "2x2",
      "117",
      '{"folder":"Binder","finish":"nonfoil"}',
      3,
    ),
    card(
      "wishlist",
      "add",
      daysAgo(3, 9, 55),
      "mh2",
      "138",
      '{"folder":"Ordered","finish":"foil"}',
      1,
    ),
    row(
      "wishlist",
      "folder",
      daysAgo(3, 10, 2),
      '{"action":"rename","name":"Ordered","from":"On order"}',
    ),

    // --- yesterday: between deck 4's two rows ----------------------------------------------
    card("collection", "quantity", daysAgo(1, 19, 30), "mh2", "267", '{"from":4,"to":2}', -2),
    card(
      "collection",
      "move",
      daysAgo(1, 19, 44),
      "isd",
      "51",
      '{"from":"Binder","to":"Recently removed"}',
      0,
    ),
    card("wishlist", "remove", daysAgo(1, 21, 5), "c21", "263", '{"folder":"Backordered"}', -1),
    card(
      "collection",
      "edit",
      daysAgo(1, 21, 12),
      "lea",
      "288",
      '{"fields":["condition","purchasePrice"]}',
      0,
    ),

    // --- today: threaded through deck 4's and deck 3's own rows -----------------------------
    card("collection", "add", daysAgo(0, 9, 15), "fut", "153", '{"folder":null,"finish":"foil"}', 1),
    // **The run, not a card**: no printing, and a `cards` count in the payload. It is what a
    // deck's `Send missing to wishlist` writes, and the one row here whose sentence is chosen by
    // its payload rather than by its kind.
    row("wishlist", "add", daysAgo(0, 10, 2), '{"cards":12,"rows":9,"folder":"Ordered"}', 12),
    card("collection", "remove", daysAgo(0, 12, 30), "mp2", "8", '{"folder":"Trade binder"}', -2),
    card(
      "wishlist",
      "move",
      daysAgo(0, 14, 40),
      "mh2",
      "267",
      '{"from":"Ordered","to":"Backordered"}',
      0,
    ),
    card("wishlist", "quantity", daysAgo(0, 16, 20), "ema", "32", '{"from":2,"to":1}', -1),
    card("wishlist", "edit", daysAgo(0, 16, 48), "gtc", "148", '{"fields":["printing"]}', 0),
  ];
}

/**
 * Both downloaded price feeds, already fetched — which is the state a reader who has ever
 * chosen Card Kingdom is in, and the only one a story about *prices* can be written against.
 *
 * The `never fetched` state is still reachable and is the honest default of every other seed:
 * `empty` has no cards to price, and `large` deliberately skips this so its 5 243-row corpus
 * does not build 30 000 feed rows for a seed whose whole subject is virtualisation. A story that
 * wants "no rows yet" on a full corpus empties `db.marketplacePrices`.
 */
function starterFeeds(cards: readonly FakeCard[]) {
  const marketplacePrices = marketplaceFeedPrices(cards);
  return {
    marketplacePrices,
    marketplaceFeeds: marketplaceFeedMeta(marketplacePrices, FETCHED_AT),
  };
}

/** When the seeded feeds were pulled: an hour before the seeded world's own clock, so a panel
 *  reads `fresh` rather than sitting on the 24 h staleness edge. */
const FETCHED_AT = CLOCK_BASE - HOUR;

/**
 * **Both** tag taxonomies, already ingested — which is the state a reader who has had the app
 * open once is in, and the only one a deck story about *piles* or a Tags-page story about a
 * *motif* can be written against. Without the oracle half every add files by card type, and a
 * story showing "Creature", "Instant", "Land" would be showing the fallback rather than the
 * feature; without the art half the Tags page has nothing on it at all.
 *
 * **`empty` and `large` deliberately go without**, exactly as they go without price feeds:
 * `empty` is a first launch and has no cards to tag, and `large`'s 5 243 synthetic printings
 * carry oracle ids and illustration ids neither taxonomy has ever heard of — they would all
 * answer an empty list anyway, which is honest and is what a seed about virtualisation should
 * show. The `oracleTagsMissing` and `artTagsMissing` faults are how a story stands in the
 * never-ingested state on a *full* corpus, one taxonomy at a time — which matters, because they
 * are two files on two schedules and either can be absent while the other is there.
 *
 * Both ingested at the same instant the feeds were fetched, which is well inside the taxonomies'
 * shared seven-day window: each status answers `stale: false`, so nothing here is due for a
 * refresh until a story forces one.
 *
 * **Four tables per taxonomy and they land together**, because one ingest writes all four: the
 * tags, their parent edges, the flattened closure and the watermark. A watermark with no
 * taxonomy behind it is the one state the backend goes out of its way never to write.
 */
function starterTaxonomy(cards: readonly FakeCard[]) {
  return {
    oracleTags: oracleTagCards(cards),
    oracleTagTaxonomy: oracleTagRows(),
    oracleTagParents: oracleTagEdges(),
    oracleTagMeta: oracleTagMeta(FETCHED_AT),
    artTags: artTagIllustrations(cards),
    artTagTaxonomy: artTagRows(),
    artTagParents: artTagEdges(),
    artTagMeta: artTagMeta(FETCHED_AT),
  };
}

/**
 * The combo catalogue, already ingested — the **fourth** optional feed, seeded here for the
 * reason the price feeds and the two taxonomies are: it is the state a database is in once a
 * launch fetch has landed, which is every database that can reach Spellbook, and the only one a
 * story about a bracket *advisory* can be written against. Without it every Commander deck's
 * advisory reads three signals and says so, which is honest and is what
 * {@link combosMissingSeed} is for.
 *
 * **`empty`, `large` and `needsReview` behave exactly as they do for the other three feeds.**
 * `empty` is a first launch with no cards to match against; `large`'s 5 243 synthetic printings
 * carry oracle ids no combo has ever heard of, so every one of them would answer nothing anyway;
 * `needsReview` is `starter` and inherits this along with everything else.
 *
 * Ingested at the same instant the feeds were fetched, which is well inside the combo table's own
 * seven-day window: the status answers `stale: false`, so nothing is due for a refresh until a
 * story forces one.
 *
 * **Three tables and they land together**, because one file writes all three: the combos, their
 * cards and the watermark. A watermark with no combos behind it is the one state the backend goes
 * out of its way never to write — it is what makes the next check 304 past an empty table.
 */
function starterCombos(cards: readonly FakeCard[]) {
  return {
    combos: comboRows(cards),
    comboCards: comboCardRows(cards),
    comboMeta: comboFeedMeta(FETCHED_AT),
  };
}

/**
 * **Eight sticky notes** — the reader's own prose, user schema v46, and the only seed that
 * carries any.
 *
 * Seeded rather than derived, which is the whole difference between this table and the two
 * `makeDb` fills in from the collection: a card the reader opened and a price it has had are
 * *implied* by a binder, and a note is implied by nothing at all. So every other world has none,
 * `empty` included, and that is the state the widget's empty card draws rather than a hole in
 * this file.
 *
 * **All five colours are used**, because a board of one colour would draw the tinted-tile
 * layout without ever showing what the tint is *for* — and a sixth, unknown word is one press
 * away (nothing validates the column on either side of the wire), so it is not seeded here.
 * Exactly one note is **pinned**: a pin is a mark on a note and would say nothing if every note
 * wore it, and "some are pinned, most are not" is the only arrangement the Pinned-first option
 * visibly changes.
 *
 * **Between them the bodies reach every block kind `features/decks/noteMarkdown.ts` draws** —
 * paragraph, heading, bullet list, ordered list, blockquote, hard break — and strong, em,
 * strike, inline code and a link on top. That is `starterDeckNotes`' rule one table over, and it
 * matters more here: the widget renders a note **read-only**, through `parseNoteBody`, so what
 * a story can see is bounded entirely by what a fixture body contains.
 *
 * ⚠️ **Two bodies carry a hard break and it is spelled as a trailing backslash** — `HARD_BREAK`
 * in that file accepts CommonMark's two trailing spaces *or* prosemirror's `\`, and the
 * backslash is what Tiptap's serializer actually writes, so it is what a stored note really
 * looks like. Two trailing spaces would also be the one character sequence a formatter, an
 * editor or a careless rewrite can delete without changing anything visible. **The break travels
 * as a `"\n"` inside a text run**, so a renderer that forgets `whitespace-pre-line` draws it as
 * a space — seeding one is what makes that a thing a reader *sees* in the workbench rather than
 * only in the shipped window.
 *
 * Every timestamp is under {@link CLOCK_BASE}, this file's rule for every seeded row, so a
 * story's first write still lands above all eight. They are spread over about six weeks and four
 * of the notes have been edited since they were written, which is what gives the `dates` option
 * two different answers to draw.
 *
 * **Every title is filled.** A blank one is legal and reads as the body's first line at render,
 * exactly as a deck note's does — but it is reachable with one press here (create, leave the
 * title box alone), where a deck note's blank had to be seeded, so there is no state a ninth row
 * would buy.
 */
function starterStickyNotes(): StickyNote[] {
  return [
    {
      id: 1,
      title: "Trade night — Friday",
      body:
        "Meeting at the shop at **7**, and the binder has to be packed before then.\n\n" +
        "- Ada wants the *foil* Lightning Bolt — she is offering the Sol Ring\n" +
        "- Ben is still owed a Rhystic Study from last month",
      color: "amber",
      // The one pinned note. See the header: a mark every row wears is a mark that says nothing.
      pinned: true,
      sortOrder: 0,
      createdAt: CLOCK_BASE - 3 * DAY,
      updatedAt: CLOCK_BASE - 2 * HOUR,
    },
    {
      id: 2,
      title: "Bracket 3 — house rules",
      body:
        "## What the table agreed\n\n" +
        "> Two game changers each, no tutoring straight into the win, and a turn-seven clock " +
        "is the ceiling.\n\n" +
        "The estimate is a floor, so a deck that reads 3 can still play like a 4 — which is a " +
        "conversation and not a number.",
      color: "jade",
      pinned: false,
      sortOrder: 1,
      createdAt: CLOCK_BASE - 21 * DAY,
      updatedAt: CLOCK_BASE - 6 * DAY,
    },
    {
      id: 3,
      title: "Cards to proxy",
      body:
        "Testing only, and they come out of the sleeves before anything sanctioned.\n\n" +
        "1. Mana Crypt — the real one is never happening\n" +
        "2. Jeweled Lotus — waiting to see whether it survives the next list\n" +
        "3. Gaea's Cradle",
      color: "azure",
      pinned: false,
      sortOrder: 2,
      createdAt: CLOCK_BASE - 14 * DAY,
      updatedAt: CLOCK_BASE - 14 * DAY,
    },
    {
      id: 4,
      // **The hard-break note.** Three lines in one paragraph, joined by the trailing backslash
      // `HARD_BREAK` accepts — a renderer with no `whitespace-pre-line` draws all three as one
      // run-on line, which is the whole reason this body is shaped like a receipt.
      title: "Sealed box math",
      body:
        "Set booster box: 30 packs\\\n" +
        "Rare or better so far: 11\\\n" +
        "Works out at about 4.10 a pack, which is under what the singles were going for.",
      color: "slate",
      pinned: false,
      sortOrder: 3,
      createdAt: CLOCK_BASE - 9 * DAY,
      updatedAt: CLOCK_BASE - DAY,
    },
    {
      id: 5,
      title: "Wishlist — birthday",
      body:
        "If anybody asks, this is the short version — the wishlist itself is the long one.\n\n" +
        "- Something for the Atraxa pile, ~~anything at all~~ preferably a land\n" +
        "- A second Arcane Signet\n" +
        "- [The set I keep reading about](https://scryfall.com/sets/mh3)",
      color: "rose",
      pinned: false,
      sortOrder: 4,
      createdAt: CLOCK_BASE - 30 * DAY,
      updatedAt: CLOCK_BASE - 30 * DAY,
    },
    {
      id: 6,
      // The shortest body in the seed, and deliberately: a board of eight paragraphs of even
      // length would draw a tidy grid no real one ever is, and the tile that has to survive
      // being nearly empty is the tile a layout gets wrong.
      title: "Sleeve stock",
      body:
        "Down to **two** unopened packs of matte black.\n\n" +
        "Rhystic Testbed is on the last of the old ones and they are going cloudy at the corners.",
      color: "slate",
      pinned: false,
      sortOrder: 5,
      createdAt: CLOCK_BASE - 5 * DAY,
      updatedAt: CLOCK_BASE - 5 * DAY,
    },
    {
      id: 7,
      title: "Draft archetypes",
      body:
        "### What actually wins at this table\n\n" +
        "- *Blue-black control* — slow, but nobody else is drafting the removal\n" +
        "- Red aggro is a trap here; the format is too grindy for it\n\n" +
        "`otag:removal` on the search page is the shortlist I keep coming back to.",
      color: "jade",
      pinned: false,
      sortOrder: 6,
      createdAt: CLOCK_BASE - 45 * DAY,
      updatedAt: CLOCK_BASE - 11 * DAY,
    },
    {
      id: 8,
      // The second hard break, and it is last on purpose: Pad stacks the notes and Board lays
      // them out in columns, so one break at each end of the list means neither layout can draw
      // the whole seed without meeting one.
      title: "Deck ideas — Atraxa",
      body:
        "Superfriends is the obvious build and I do not want it.\n\n" +
        "Counters, but on *creatures* — Hardened Scales, Corpsejack Menace, and a sacrifice " +
        "outlet so the pile has an exit.\\\n" +
        "About four more ramp pieces before it is worth testing.",
      color: "azure",
      pinned: false,
      sortOrder: 7,
      createdAt: CLOCK_BASE - 2 * DAY,
      updatedAt: CLOCK_BASE - HOUR,
    },
  ];
}

function starterSeed(): FakeDb {
  const decks = starterDecks();
  const deckCategories = starterCategories();
  const deckLabels = starterLabels();
  const migrated = starterDeckCards(deckCategories);
  return makeDb({
    ...starterFeeds(CARDS),
    ...starterTaxonomy(CARDS),
    ...starterCombos(CARDS),
    collectionEntries: starterEntries(),
    collectionFolders: starterCollectionFolders(decks),
    wishlistEntries: starterWishes(),
    wishlistFolders: starterWishFolders(),
    decks,
    deckFolders: starterFolders(),
    deckCategories,
    deckLabels,
    // One id sequence over both halves, `INTEGER PRIMARY KEY`'s own behaviour: deck 4's rows
    // continue where decks 1–3's stopped rather than starting again and colliding.
    deckCards: [
      ...migrated,
      ...testbedDeckCards(deckCategories, deckLabels, migrated.length + 1),
    ],
    deckTokens: starterDeckTokens(),
    deckTokenPrintings: starterDeckTokenPrintings(),
    deckNotes: starterDeckNotes(),
    deckNoteCards: starterDeckNoteCards(),
    deckTodoLists: starterDeckTodoLists(),
    deckAudit: starterAudit(),
    // The feed's other half. Its ids restart at 1 alongside `deckAudit`'s and that is what the
    // real tables do — two `INTEGER PRIMARY KEY`s counting independently — so the union holds
    // pairs of rows sharing an id and nothing is wrong: the page keys a line on `scope` plus
    // `id`. A seed that offset one side would hide a caller keying on the id alone.
    activity: starterActivity(),
    // The one table in this seed that is about the reader rather than about their cards — and
    // the only world that has any. See {@link starterStickyNotes}.
    stickyNotes: starterStickyNotes(),
    // Two of the reader's own widgets, and what the desktop's graph would answer their queries —
    // see {@link starterCustomWidgets}.
    customWidgets: starterCustomWidgets(),
    graphAnswers: starterGraphAnswers(),
  });
}

/** The deck shelf's document, as stored: its `$archived` is filled from the setting of that name. */
const DECK_SHELF_QUERY =
  "query DeckShelf($archived: Boolean) { decks(archived: $archived) { id name formatName cardCount } }";

/** The collection's figures. */
const AT_A_GLANCE_QUERY = "query AtAGlance { collectionSummary { totalCards uniqueCards } }";

/**
 * **The reader's own widgets** — two, written the way `CATALOG_RULES` asks a model to write them:
 * the answer at the state root, the widget's inputs under `/ui`, its settings under `/settings`.
 * The deck shelf is a `repeat` of rows that open their deck, with a settings face
 * (`settingsRoot`, the card's settings popover): one switch keeps it to Commander decks on the
 * page, and the other is a query variable — `$archived` asks the graph for the archived decks
 * instead. The glance is two figures and no settings. Seeded only here, the
 * table's rule ({@link FakeDb.customWidgets}).
 */
function starterCustomWidgets(): CustomWidget[] {
  const at = 1_798_000_000;
  return [
    {
      id: 1,
      name: "Deck shelf",
      description: "Every deck with its card count; a press opens it.",
      query: DECK_SHELF_QUERY,
      spec: {
        root: "body",
        elements: {
          body: {
            type: "Stack",
            props: { direction: null, gap: "sm", align: null, justify: null, wrap: null },
            children: ["list"],
          },
          list: {
            type: "RowList",
            props: { label: null },
            repeat: { statePath: "/decks", key: "id" },
            children: ["deck"],
          },
          face: {
            type: "Stack",
            props: { direction: null, gap: "sm", align: null, justify: null, wrap: null },
            children: ["commander", "archived"],
          },
          commander: {
            type: "Checkbox",
            props: { label: "Commander decks only", checked: { $bindState: "/settings/commander" } },
            children: [],
          },
          // A setting the query reads: `$archived` asks again for the other half of the gallery.
          archived: {
            type: "Checkbox",
            props: { label: "Archived decks", checked: { $bindState: "/settings/archived" } },
            children: [],
          },
          deck: {
            type: "Row",
            props: {
              name: { $item: "name" },
              caption: { $item: "formatName" },
              value: { $item: "cardCount" },
              money: null,
              delta: null,
              rarity: null,
              setCode: null,
              track: null,
            },
            on: { press: { action: "openDeck", params: { deckId: { $item: "id" } } } },
            visible: {
              $or: [
                { $state: "/settings/commander", not: true },
                { $item: "formatName", eq: "Commander" },
              ],
            },
            children: [],
          },
        },
        settingsRoot: "face",
        state: { ui: {}, settings: { commander: false, archived: false } },
      },
      w: 4,
      h: 3,
      createdAt: at,
      updatedAt: at,
    },
    {
      id: 2,
      name: "At a glance",
      description: "How many cards, and how many different ones.",
      query: AT_A_GLANCE_QUERY,
      spec: {
        root: "figures",
        elements: {
          figures: {
            type: "Figures",
            props: {
              figures: [
                {
                  label: "Cards",
                  value: { $state: "/collectionSummary/totalCards" },
                  money: null,
                  note: null,
                },
                {
                  label: "Unique",
                  value: { $state: "/collectionSummary/uniqueCards" },
                  money: null,
                  note: null,
                },
              ],
              fill: true,
              divided: true,
            },
            children: [],
          },
        },
      },
      w: 4,
      h: 2,
      createdAt: at + 60,
      updatedAt: at + 60,
    },
  ];
}

/**
 * What the desktop's graph would answer the starter widgets' queries — the starter decks and a
 * collection's counts, written down because the fake holds no graph (`graph.ts`).
 */
function starterGraphAnswers(): Record<string, Record<string, unknown>> {
  return {
    [graphAnswerKey(DECK_SHELF_QUERY, { archived: true })]: {
      decks: [{ id: 5, name: "Pauper Elves", formatName: "Pauper", cardCount: 60 }],
    },
    [graphAnswerKey(DECK_SHELF_QUERY, { archived: false })]: {
      decks: [
        { id: 1, name: "Modern Goodstuff", formatName: "Modern", cardCount: 60 },
        { id: 2, name: "Kenrith Two-Drops", formatName: "Commander", cardCount: 100 },
        { id: 3, name: "Old School 93/94", formatName: "Old School", cardCount: 60 },
        { id: 4, name: "Rhystic Testbed", formatName: "Commander", cardCount: 100 },
      ],
    },
    [AT_A_GLANCE_QUERY]: { collectionSummary: { totalCards: 1284, uniqueCards: 812 } },
  };
}

/* ------------------------------------------------------------------ needsReview -------- */

/**
 * Three card ids no row of `CARDS` carries, one per user card table.
 *
 * Deliberately outside the fixture rather than deleted from it: an orphan is a row whose
 * printing left the database, and the only way to be one is to name an id `cards` has no row
 * for. `world.test.ts` asserts all three are absent, so a future corpus refresh that happened
 * to mint one of them fails a test rather than quietly healing the seed.
 */
const ORPHAN_ENTRY_ID = "f3c1a0d2-5e47-4b98-9a3c-71d8e6b40f21";
const ORPHAN_WISH_ID = "a7b209e4-8c31-4d5f-b062-9e14c7a3d885";
const ORPHAN_DECK_CARD_ID = "0c62f9b1-4a7d-4e83-8f15-2b90d4c6e737";

/**
 * The sentences, copied verbatim from `reconcile.rs` — one from each of the three writers, so
 * a story renders three genuinely different explanations rather than one repeated.
 *
 * `sweep_orphans`' is the common one (it runs after every ingest); `flag_deleted`'s is what a
 * `/migrations` `delete` writes, with the date interpolated as the real one does; `merge`'s is
 * the note left on a row that *was* repointed, onto an id that has not arrived yet — which is
 * why the id in that sentence is the id the row now carries.
 */
const MISSING_NOTE =
  "This printing is not in the card database. It may have been removed by the last " +
  "card-data sync, or it may return with the next one.";
const DELETED_NOTE =
  "Scryfall removed this printing from its database on 2026-07-31. Your copies are still " +
  "recorded — check the printing and re-add it if you can identify it, or remove this entry.";
const MERGED_NOTE =
  `Scryfall merged this printing into ${ORPHAN_DECK_CARD_ID}, which is not in the card ` +
  "database yet. It should arrive with the next card-data sync.";

/**
 * The fourth sentence, and the first that is not `reconcile.rs`'.
 *
 * `sync_engine::apply::CYCLE_BROKEN`, verbatim - spec 7.4's **second** surfaced outcome, and
 * the one user schema v29 added a column to the three folder tables for. It is here rather
 * than in a seed of its own because the column is one column: a reader looking at this queue
 * does not care which subsystem wanted their attention, and a world that could only ever show
 * three card rows would let the panel's folder groups go undrawn.
 */
const CYCLE_NOTE =
  "A folder move on another device would have put this folder inside itself. It was moved to " +
  "the top level.";

/**
 * `starter`, plus one flagged orphan in each of `collection_entries`, `wishlist_entries` and
 * `deck_cards` — the three tables `reconcile::sweep_orphans` walks.
 *
 * The denormalised columns on these rows are **the row's own record and are checked against
 * nothing**, which is the point of denormalising them: there is no card left to re-read. So the
 * collection orphan renders with a null name under a set and collector number, the wish renders
 * under the name it stored, and the deck row keeps the name it was added with. They are the
 * only three rows in any seed that name a card `cards` does not have.
 *
 * The deck orphan goes in deck 1's `main`, taking it to 61 — legal, because Modern's `deckMax`
 * is null. It is not in deck 2, where a 101st card would bury the orphan under a size error,
 * and not in deck 1's sideboard, where it would be the 16th of 15.
 */
function needsReviewSeed(): FakeDb {
  const db = starterSeed();
  // The builders are called with an arbitrary real printing and then overridden: they are here
  // for the column *defaults* (`tags: "[]"`, the eleven nulls, the timestamp), and every column
  // that says anything about the row is replaced below. The card handed in is never referenced
  // by the result.
  db.collectionEntries.push({
    ...entry(db.collectionEntries.length + 1, printing("2x2", "117"), "nonfoil", "LP", 2),
    cardId: ORPHAN_ENTRY_ID,
    setCode: "mh3",
    collectorNumber: "108",
    lang: "en",
    needsReview: MISSING_NOTE,
  });
  db.wishlistEntries.push({
    ...pinnedWish(db.wishlistEntries.length + 1, printing("2x2", "117"), 1),
    cardId: ORPHAN_WISH_ID,
    oracleId: null,
    name: "Orcish Bowmasters",
    setCode: "ltr",
    collectorNumber: "103",
    lang: "en",
    needsReview: DELETED_NOTE,
  });
  db.deckCards.push({
    ...deckCard(
      db.deckCards.length + 1,
      1,
      printing("2x2", "117"),
      categoryOf(db.deckCategories, 1, "main"),
      1,
    ),
    cardId: ORPHAN_DECK_CARD_ID,
    name: "Psychic Frog",
    setCode: "mh3",
    collectorNumber: "56",
    lang: "en",
    needsReview: MERGED_NOTE,
  });
  // **The fourth flagged row, and the only one that is not a card.** `Commander` is a folder
  // *inside* `Constructed` (see {@link starterFolders}), so it is the row a concurrent move
  // could really have made a loop out of - flagging a root folder would draw the sentence over
  // a folder that was already where it says it was put.
  const filed = db.deckFolders.find((f) => f.id === FILED_DECK_FOLDER);
  if (filed !== undefined) filed.needsReview = CYCLE_NOTE;
  return db;
}

/* ------------------------------------------------------------------ large -------------- */

/**
 * 26 words and 25 words, one synthetic card name per pair.
 *
 * 26 × 25 = **650** oracle cards, and the first list covers A–Z so the name order a
 * virtualised list scrolls through spans the alphabet evenly instead of piling up under one
 * letter. Invented rather than measured, and they are the only invented *strings* in any seed:
 * every column of every synthetic card below is a real column of a real printing.
 */
const ADJECTIVES = [
  "Ancient",
  "Blighted",
  "Crimson",
  "Dire",
  "Ember",
  "Fabled",
  "Gilded",
  "Hallowed",
  "Ivory",
  "Jagged",
  "Keening",
  "Luminous",
  "Molten",
  "Nameless",
  "Obsidian",
  "Pale",
  "Quicksilver",
  "Ruined",
  "Sunlit",
  "Thornclad",
  "Umbral",
  "Verdant",
  "Wailing",
  "Xanthic",
  "Yawning",
  "Zealous",
];
const NOUNS = [
  "Aegis",
  "Bulwark",
  "Chorus",
  "Drake",
  "Effigy",
  "Falcon",
  "Gauntlet",
  "Harbinger",
  "Idol",
  "Juggernaut",
  "Kraken",
  "Lantern",
  "Marauder",
  "Nomad",
  "Oracle",
  "Phalanx",
  "Quarry",
  "Reliquary",
  "Sentinel",
  "Talisman",
  "Undertow",
  "Vigil",
  "Warden",
  "Yeoman",
  "Zealot",
];

/** 650 oracle cards × 8 printings = 5 200, which clears `search::TOTAL_CAP` (5 000) by enough
 *  that a filtered search still exceeds it. */
const LARGE_PRINTINGS_EACH = 8;
/** Six hundred collection rows: deep enough that the collection table virtualises, small
 *  enough that `collection_summary` is still summing rows a reader could in principle check. */
const LARGE_ENTRY_COUNT = 600;

/**
 * The rows of `CARDS` a synthetic card may be cut from: **34 of the 43**, measured 2026-08-14.
 *
 * **Single-faced**, which drops five (the transform, split, adventure, modal DFC and art
 * series rows): a synthetic name on a multi-faced template would leave the `faces` blob naming
 * the card it was copied from, and a pane that renders face names would show two cards at once.
 * A story about a double-faced card belongs on `starter`, where the five real ones are.
 *
 * **And paper**, which drops two more — `Black Lotus vma` and `A-Vivi Ornitier fin`. Not
 * squeamishness about digital printings: `paperOnly` is *omitted-means-true* in
 * `matchesCardFilters`, so a corpus that reached 5 200 with digital rows in it answers 4 965
 * to the search a story actually makes (measured before this filter was added) and the seed
 * whose entire job is to clear the cap does not clear it.
 *
 * **And playable somewhere**, which drops the last two — `Kozilek, Compleated` (a Mystery
 * Booster 2 playtest card) and `Little Girl` (Unhinged), both legal in no format at all. Same
 * failure as the paper one and found the same way: `legalities` is taken **card-shaped**, so
 * each of those two templates made *eight* unplayable printings 18 times over, and the search
 * view's `playableOnly` default then answered **4 950** — 50 short of the cap this seed exists
 * to clear. Two of 36 templates cost 288 printings, which is the arithmetic that makes a
 * one-in-eighteen fixture detail a story-wide failure.
 */
const LARGE_TEMPLATES = CARDS.filter(
  (c) => c.faces === "[]" && c.isPaper && /"(legal|restricted)"/.test(c.legalities),
);

/** A deterministic uuid-shaped id. `f` in the first nibble and a counter in the node field:
 *  unique across the synthetic corpus by construction, and obviously not a Scryfall id to
 *  anyone who reads one in a URL. */
function synthId(kind: number, n: number): string {
  return `f000000${kind}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

let largeCardsMemo: FakeCard[] | null = null;

/**
 * The `large` corpus: the 43 real printings followed by 5 200 synthetic ones — **5 243 rows**,
 * of which **5 241 are paper** and **5 238 are also playable somewhere**, which is what a
 * default search counts (`paperOnly` is omitted-means-true and the search view sends
 * `playableOnly`) and is comfortably past the 5 000 cap. All 5 200 synthetic rows are in that
 * figure by construction; the five it drops are the two digital and the three unplayable real
 * ones. Collapsed — which is also the default — that is **683 cards**.
 *
 * The real rows stay at the front so a story on this seed can still find Lightning Bolt; the
 * synthetic ones are what push the count past the cap.
 *
 * Each synthetic oracle card takes its **card-shaped** columns from one template — name aside:
 * type line, mana cost, mana value, colours, legalities, power/toughness, `gameChanger`,
 * `everUncommon` — and each of its eight printings takes its **printing-shaped** columns from a
 * second real row: set, rarity, prices, finishes, artist, release date, frame, `isPaper`. That
 * split is not decoration. It is what makes eight printings of one synthetic card *agree* about
 * the card and *differ* about the printing, which is the only thing a printings list is about.
 * The one column that straddles the split is `legalities`, taken card-shaped: `oldschool` is
 * printing-sensitive in real data and is not here, so all eight printings answer it alike.
 *
 * Oracle text is rewritten to name the synthetic card wherever the template named itself (6 of
 * the 43 rows do), so a card called "Ancient Aegis" does not deal 3 damage as Lightning Bolt.
 *
 * Memoised, and safe for exactly the reason {@link makeDb} shares `CARDS` by reference: `cards`
 * is the sync's table and no write in this fake touches it. The 600 entries below are **not**
 * memoised — those are rows a story edits.
 */
function largeCards(): FakeCard[] {
  if (largeCardsMemo) return largeCardsMemo;
  const out: FakeCard[] = [...CARDS];
  for (let k = 0; k < ADJECTIVES.length * NOUNS.length; k += 1) {
    const template = LARGE_TEMPLATES[k % LARGE_TEMPLATES.length];
    const name = `${ADJECTIVES[Math.floor(k / NOUNS.length)]} ${NOUNS[k % NOUNS.length]}`;
    const oracleId = synthId(1, k);
    const oracleText =
      template.oracleText === null ? null : template.oracleText.split(template.name).join(name);
    for (let j = 0; j < LARGE_PRINTINGS_EACH; j += 1) {
      const n = k * LARGE_PRINTINGS_EACH + j;
      const print = LARGE_TEMPLATES[(k + j) % LARGE_TEMPLATES.length];
      out.push({
        ...template,
        id: synthId(0, n),
        oracleId,
        name,
        oracleText,
        setCode: print.setCode,
        setName: print.setName,
        // Unique across the whole synthetic corpus, so two printings that landed in the same
        // set cannot claim the same slot in it.
        collectorNumber: String(n + 1),
        lang: print.lang,
        rarity: print.rarity,
        prices: print.prices,
        priceUsd: print.priceUsd,
        finishes: print.finishes,
        artist: print.artist,
        illustrationId: print.illustrationId,
        releasedAt: print.releasedAt,
        imageStatus: print.imageStatus,
        promo: print.promo,
        fullArt: print.fullArt,
        frameEffects: print.frameEffects,
        borderColor: print.borderColor,
        isPaper: print.isPaper,
        digital: print.digital,
        artCropUrl: print.artCropUrl,
        normalUrl: print.normalUrl,
      });
    }
  }
  largeCardsMemo = out;
  return out;
}

/**
 * A collection deep enough to virtualise: 600 rows, one per oracle card, on the **first**
 * printing of each — so no two rows share a card id and the grain is distinct by construction
 * without any of the other nine terms doing work.
 *
 * Finish is drawn from each card's own `finishes` array rather than cycled blindly: a foil row
 * on a nonfoil-only printing is a state the app cannot produce, and it would price as null and
 * look like a bug in the summary.
 *
 * **The condition cycle is the five real grades and deliberately not the six.** `NONE` is the
 * *absence* of a grade, and a sixth of a 600-row wall wearing it would say the reader left one
 * card in six ungraded, which is a claim about a reader rather than a shape a screen needs. So
 * a Condition filter narrowed to `Not set` finds nothing in this world, on purpose: `starter`
 * is where that row lives, and depth is the only thing this seed is for.
 */
function largeEntries(cards: FakeCard[]): FakeEntry[] {
  const next = ids();
  const conditions: FakeEntry["condition"][] = ["NM", "LP", "MP", "HP", "DMG"];
  const rows: FakeEntry[] = [];
  for (let i = 0; i < LARGE_ENTRY_COUNT; i += 1) {
    const card = cards[CARDS.length + i * LARGE_PRINTINGS_EACH];
    const finishes = JSON.parse(card.finishes) as FakeEntry["finish"][];
    rows.push(
      entry(
        next(),
        card,
        finishes[i % finishes.length],
        conditions[i % conditions.length],
        1 + (i % 4),
      ),
    );
  }
  return rows;
}

/** How many days of history {@link largeActivity} writes, and how many rows on each. Twelve and
 *  fifteen because the product is what this seed is for: 180 rows past `ActivityWidget`'s
 *  default limit of 50, so the widget is deciding where to stop rather than showing everything
 *  there is — and twelve **day headings**, where `starter`'s three all fit on one screen. */
const LARGE_ACTIVITY_DAYS = 12;
const LARGE_ACTIVITY_PER_DAY = 15;

/**
 * A feed deep enough to be cut off — {@link largeEntries}' argument applied to the home page.
 *
 * **Collection rows only, and no `deck_audit` half at all**, because this seed has no decks:
 * that is not a gap to fill but the honest shape of a world whose whole subject is one cabinet's
 * depth. `starter` is where the union of the two tables means something.
 *
 * **Generated rather than written out**, which is `fillerCombos`' rule in `db.ts` and for its
 * reason: a hundred and eighty typed rows are a hundred and eighty chances to disagree with each
 * other, and nothing here is meant to be read individually. Two properties of them are
 * load-bearing rather than arbitrary — `at` and `id` **ascend together**, which is what an
 * `INTEGER PRIMARY KEY` written by a clock looks like, so a handler that forgot to sort would
 * answer the exact reverse of the truth; and each row names a card from the synthetic corpus, so
 * every line has a real name and none of them collides with a `starter` story's expectations.
 *
 * The five kinds are the **card-shaped** ones. `folder`, `import` and `clear` are bulk presses
 * that say nothing about a card and would read as the same sentence a dozen times over; the
 * seed that words all eight is `starter`.
 */
function largeActivity(cards: FakeCard[]): FakeActivity[] {
  const kinds: FakeActivity["kind"][] = ["add", "quantity", "remove", "move", "edit"];
  const payloads: Record<string, [string, number]> = {
    add: ['{"folder":"Binder","finish":"nonfoil"}', 2],
    quantity: ['{"from":3,"to":2}', -1],
    remove: ['{"folder":"Binder"}', -1],
    move: ['{"from":"Binder","to":"Recently removed"}', 0],
    edit: ['{"fields":["condition"]}', 0],
  };
  const rows: FakeActivity[] = [];
  for (let day = LARGE_ACTIVITY_DAYS - 1; day >= 0; day -= 1) {
    for (let n = 0; n < LARGE_ACTIVITY_PER_DAY; n += 1) {
      const kind = kinds[(day * LARGE_ACTIVITY_PER_DAY + n) % kinds.length];
      const [payload, delta] = payloads[kind];
      const card = cards[CARDS.length + rows.length * LARGE_PRINTINGS_EACH];
      rows.push({
        id: rows.length + 1,
        // A fixed hour and a walking minute, {@link daysAgo}'s rule: an offset in seconds
        // crosses midnight and files a row under the wrong day whenever a story is opened late.
        at: daysAgo(day, 9 + Math.floor(n / 4), (n % 4) * 13),
        scope: "collection",
        kind,
        cardId: card.id,
        cardName: card.name,
        payload,
        delta,
      });
    }
  }
  return rows;
}

/**
 * Past the cap, and nothing else.
 *
 * No decks and no wishes: this seed exists for the two things only depth can show — a count
 * that stops at 5 000 and says so, and a list long enough that the virtualiser is deciding what
 * to render. A deck story wants `starter`, where the decks mean something.
 *
 * **The activity feed is the third thing depth shows**, and it is here rather than in `starter`
 * for the same reason the 600 entries are: `ActivityWidget` reads 50 rows and this world holds
 * 180 over twelve days, so a story on it is about a feed that has been *cut off* — which is a
 * state three days of tidying cannot reach.
 */
function largeSeed(): FakeDb {
  const cards = largeCards();
  return makeDb({
    cards,
    collectionEntries: largeEntries(cards),
    activity: largeActivity(cards),
  });
}

/* ------------------------------------------------------------------ brackets ----------- */

/** The fifth deck's id, and the fifth deck's group. Named because a bare `5` in three places is
 *  a number a story author has to resolve by reading this file. */
const BRACKET_DECK = 5;

/** What the reader has told the fifth deck it is: **`2`, against a floor of `4`**.
 *
 * The one thing the whole seed exists to produce. `2` is a deliberate, plausible answer — the
 * bracket a reader picks when they think of a deck as their casual one — and every combo and
 * game changer below is a card they actually sleeved. Nothing here is a deck nobody would build;
 * it is a deck whose owner is wrong about it, which is the only interesting case. */
const BRACKET_DECK_SET = 2;

/**
 * `starter`, plus a Commander deck whose stored bracket and estimated floor **disagree**.
 *
 * The header's bracket readout has three states — an estimate (`Bracket ~3`), a set answer
 * (`Bracket 3`), and a set answer *below* the floor its own cards imply. `starter` reaches the
 * first two and cannot reach the third: every deck in it is on Auto. This seed is the third.
 *
 * **What forces the floor to 4** is the `R` combo `4109-1983` — Thrasios plus Consecrated Sphinx
 * — and the two like it below, never the cards: the deck's two game changers (Rhystic Study, Consecrated Sphinx) would take it to
 * 3 on their own, so a story can point at a combo as *the* reason and be right. What is
 * deliberately in the deck beside it:
 *
 * * **A possible combo of the same letter** — `4109-2030--17`, Thrasios plus Sol Ring with one
 *   template this app cannot resolve. It sits on its own line and raises **nothing**, which is
 *   the rule that is hardest to believe from a screenshot and easiest to get wrong in code.
 * * **A `P` and a `C`** (Consecrated Sphinx + Jace; Bruna + Gisela), two cards each and so 4 like
 *   the `R`: below bracket 4 the rules bar a two-card combo whatever it is for.
 * * **An `E`** (Smuggler's Copter + Ragavan), which is drawn like the rest and counts for
 *   nothing at all.
 * * **Neither of the two `S` combos**, whose cards are simply not here — which is what proves
 *   `combos_for_cards` is matching this deck rather than listing the catalogue.
 *
 * **A hundred cards exactly**, so the deck's own validation is quiet and the bracket panel is
 * the only thing with something to say: the commander, fifteen spells, and 84 basics. The
 * basics are two rows at quantity 42, `starter`'s own arrangement for deck 2.
 *
 * Written as a push onto {@link starterSeed} rather than as a fifth entry in
 * {@link starterDecks}, which is not tidiness: `db.test.ts` pins `deck_list()` at four rows for
 * the starter world, and every gallery story ever written was written against those four.
 */
function bracketMismatchSeed(): FakeDb {
  const db = starterSeed();
  db.decks.push({
    id: BRACKET_DECK,
    name: "Bracket Testbed",
    formatKey: "commander",
    description: "Filed under bracket 2 by its owner. Its cards disagree.",
    coverCardId: printing("eld", "303").id,
    coverKind: "card_art",
    archived: false,
    folderId: null,
    theoryEnabled: false,
    // A deck whose owner is wrong about its bracket is a deck they built out of cardboard —
    // and a virtual one would have no owned figures for the panel beside the readout to draw.
    virtualOnly: false,
    lastVariant: "live",
    lastGroupBy: "category",
    lastSortBy: "alphabetical",
    bracket: BRACKET_DECK_SET,
    // Newer than every other deck, so the gallery opens on it — this is the deck the seed is
    // about — and still under `CLOCK_BASE`, which is {@link starterDecks}' rule and what keeps
    // the first edit of any story at `CLOCK_BASE + 1`.
    updatedAt: CLOCK_BASE - 60,
  });
  // The five every deck is born with, `ensure_predefined_categories`' rows — ids continuing the
  // store's own sequence rather than restarting, which is `INTEGER PRIMARY KEY`'s behaviour and
  // what {@link categoryOf} then resolves against.
  let nextCategory = Math.max(...db.deckCategories.map((c) => c.id));
  for (const c of DECK_CATEGORIES) {
    db.deckCategories.push({
      id: (nextCategory += 1),
      deckId: BRACKET_DECK,
      // Live only: the deck is born without a plan, so its theory list has no piles to seed.
      variant: "live",
      name: c.name,
      kind: c.kind,
      isActive: c.isActive,
      sortOrder: c.sortOrder,
      origin: c.origin,
    });
  }
  // Its group in the collection cabinet, empty and named after the deck — `deck_create`'s line,
  // and the row schema v25 makes every deck have. Nothing is filed into it: this deck was typed
  // out of a list rather than built off a shelf, so every row of it reads owned 0.
  db.collectionFolders.push({
    id: Math.max(...db.collectionFolders.map((f) => f.id)) + 1,
    parentId: null,
    name: "Bracket Testbed",
    kind: "deck",
    deckId: BRACKET_DECK,
    sortOrder: 0,
    locked: false,
  });
  const main = categoryNamed(db.deckCategories, BRACKET_DECK, "Main deck");
  const commander = categoryOf(db.deckCategories, BRACKET_DECK, "commander");
  let nextCard = db.deckCards.length;
  const add = (card: FakeCard, category: FakeDeckCategory, quantity: number) =>
    db.deckCards.push(deckCard((nextCard += 1), BRACKET_DECK, card, category, quantity));
  // Five colours from a mono-white card, so nothing in the 99 is out of identity — which is why
  // this is Kenrith and not one of the corpus's other legends.
  add(printing("eld", "303"), commander, 1);
  // The four combo pieces the advisory turns on, and they are four cards rather than six because
  // Thrasios and Consecrated Sphinx are each in two of the five combos this deck holds.
  add(printing("fca", "58"), main, 1); // Thrasios, Triton Hero
  add(printing("mp2", "8"), main, 1); // Consecrated Sphinx
  add(printing("c21", "263"), main, 1); // Sol Ring — the *possible* combo's second card
  add(printing("wwk", "31"), main, 1); // Jace, the Mind Sculptor
  add(printing("emn", "15"), main, 1); // Bruna, the Fading Light
  add(printing("emn", "28"), main, 1); // Gisela, the Broken Blade
  add(printing("kld", "235"), main, 1); // Smuggler's Copter
  add(printing("mh2", "138"), main, 1); // Ragavan, Nimble Pilferer
  // The second game changer beside the Sphinx, so the estimate has a *second* signal and the combo
  // is visibly the one that outranks it — two of them is a floor of 3 on their own. Never Ancient
  // Tomb: it is fast mana, which is a 4 by itself.
  add(printing("pcy", "45"), main, 1); // Rhystic Study
  add(printing("nph", "57"), main, 1); // Dismember
  // Filler, so the deck is a hundred cards and its own validation has nothing to say. Ordinary
  // Commander staples, none of them in any combo here.
  add(printing("mh2", "267"), main, 1); // Counterspell
  add(printing("ema", "32"), main, 1); // Swords to Plowshares
  add(printing("dom", "168"), main, 1); // Llanowar Elves
  add(printing("2x2", "117"), main, 1); // Lightning Bolt
  add(printing("mh2", "259"), main, 1); // Urza's Saga
  // 84 basics in two rows, which is the only thing in a singleton deck that may repeat.
  add(printing("unf", "239"), main, 42);
  add(printing("lea", "288"), main, 42);
  return db;
}

/**
 * `starter`, with the combo file **never fetched**.
 *
 * A supported state and not a failure, which is why it is a seed rather than a fault — and the
 * argument for that moved on 2026-09-08 while the conclusion did not. It used to be that a first
 * launch pulled the two taxonomies and refused to pull this one; a launch fetches all three now.
 * What still makes it a seed is that nothing in it has gone *wrong*: it is the *opening* state
 * of the feature — where every database is before its first launch fetch lands, where a machine
 * that cannot reach Spellbook stays, and where `combos_clear` deliberately puts one back —
 * rather than a state a world falls into.
 *
 * `combos_status` answers `combos: 0`, `cards: 0`, every stamp `null` and `stale: true`, and
 * `combos_for_cards` answers `[]` for every deck — which is the same empty answer a deck with no
 * combos gives, and telling those apart is what the status call is for. The bracket advisory has
 * its own sentence for it, and this is the only world it can be storied in on a full corpus.
 *
 * **The rows go rather than a handler branching**, `oracleTagsMissing`'s shape: it is what lets a
 * story open here, press Refresh, and watch the deck's advisory fill in — which a branch could
 * never do, because the branch would still be there after the write.
 */
/**
 * `starter` with this device already in a pairing group of three, one of them removed.
 *
 * **A seed rather than a fault**, `combosMissing`'s argument the other way up: being paired is
 * not something that has gone wrong with a world, it is the state a reader is in after two
 * presses — and every panel state that matters (the roster, a removed row, the key version) is
 * only reachable from it.
 *
 * **The removed device is what earns the third row, and the third row is the one the panel must
 * not draw.** §7.6 keeps a revoked device in `sync_devices` — `add_device` clears the mark on a
 * re-pair and `baseline::peers_needing` reads it — and `pairing::status` filters it out of what
 * the reader sees, so the row has to be *here* for the `Paired` story to be able to assert its
 * absence on screen. A seed with two live devices would make that assertion pass against a
 * fixture that could not fail. `epoch: 2` is the consequence of the removal having happened: the
 * rotation *is* the removal, so the number is a count of them.
 */
function pairedSeed(): FakeDb {
  const db = starterSeed();
  const now = Math.floor(Date.now() / 1000);
  db.pairing = {
    deviceId: db.pairing.deviceId,
    deviceName: "Desk",
    group: { groupId: "0f1e2d3c4b5a69788796a5b4c3d2e1f0", epoch: 2 },
    devices: [
      { deviceId: db.pairing.deviceId, name: "Desk", addedAt: now - 86_400 * 30, revokedAt: null },
      { deviceId: "c0ffee00c0ffee00c0ffee00c0ffee00", name: "Phone", addedAt: now - 86_400 * 12, revokedAt: null },
      {
        deviceId: "dead10ccdead10ccdead10ccdead10cc",
        name: "Old laptop",
        addedAt: now - 86_400 * 200,
        revokedAt: now - 86_400 * 3,
      },
    ],
    pending: null,
  };
  // **Three changes written and never handed over, and no membership connected.** That is the
  // honest state of a device that has paired and gone no further — pairing carries a grant only
  // when the *other* device had one (§6.2), and nothing in this world did. What it can come with
  // is something to send, which is the whole of what the Sync panel's *waiting* line and its
  // first round trip are drawn against.
  db.relay = { pending: 3, lastSyncAt: null };
  return db;
}

function combosMissingSeed(): FakeDb {
  const db = starterSeed();
  db.combos = [];
  db.comboCards = [];
  db.comboMeta = null;
  return db;
}

/* ------------------------------------------------------------------ shared ------------- */

/** The link `sharedSeed`'s friend handed over, and the id inside it. Named because a story has
 *  to paste it and `db.test.ts` has to open it, and a link written out twice is a link that can
 *  disagree with itself. */
export const FRIEND_SHARE_ID = "giradeli000000";
export const FRIEND_SHARE_URL = `https://share.example/s/${FRIEND_SHARE_ID}`;

/** The two folders the friend published, as their uids travel. */
const FRIEND_ROOT = "giradeli-trade";
const FRIEND_STAPLES = "giradeli-staples";

/**
 * Somebody else's binder, as the relay is holding it.
 *
 * **Hand-written, where this seed's *own* share goes through {@link publishShare}**, and the
 * asymmetry is the honest one: a share this device published is a function of this device's
 * rows, and a share somebody else published is a function of a database this fake does not have.
 * So the only thing to write down is what the wire carries.
 *
 * Every copy in it earns its place against `starter`'s own two lists, because the whole reason
 * this view exists is the cross-reference:
 *
 * * **Rhystic Study** — wanted **2** (a wish at the root and a second in `Ordered`) and owned 0.
 *   The row the want list is *for*, and the one that makes the dialog's already-wanted line
 *   say something.
 * * **Jace** — wanted 1, owned 0, and **ungraded**, so it carries no `c` at all while the
 *   snapshot advertises `condition`. The format's first absence, on a card a reader wants.
 * * **Ragavan, foil** — the reader's wish for this printing is a wish for the *foil*
 *   (`preferredFinish`), and their own copy is nonfoil. So the tile reads owned and wanted at
 *   once, and the want list carries a finish rather than dropping it.
 * * **Lightning Bolt `2x2 117`** — owned **4**, wanted 0. The row a reader scrolls past, and
 *   proof the wall is not just a list of things they want.
 * * **Sol Ring `sld 913`** — the corpus's one printing with **no `usd` key at all**, so it
 *   carries no `p` while the snapshot advertises `value`: the format's second absence. It is
 *   also matched by `starter`'s **any-printing** Sol Ring wish, which is the only row here that
 *   exercises `wantedByName` rather than the printing map.
 * * **Swords to Plowshares** — neither owned nor wanted, so the *You do not own it* chip and the
 *   *On your wishlist* chip narrow to different sets rather than to the same one.
 *
 * `updatedAt` is below `CLOCK_BASE` for {@link starterDecks}' reason, so nothing here pushes a
 * story's first write past the fixture's clock.
 */
function friendsBinder(): FakeRelayShare {
  const copy = (
    card: FakeCard,
    folderUid: string,
    quantity: number,
    over: { finish?: string; condition?: string } = {},
  ) => ({
    cardId: card.id,
    finish: over.finish ?? "nonfoil",
    quantity,
    folderUid,
    condition: over.condition ?? "NM",
    lang: card.lang,
  });
  return {
    id: FRIEND_SHARE_ID,
    owner: "Giradeli",
    title: "Trade binder",
    updatedAt: CLOCK_BASE - DAY * 3,
    marketplace: "tcgplayer",
    // All three advertised, which is what makes the two absences above visible: `fields` says
    // which question the publisher answered and never that every card has an answer.
    fields: { condition: true, lang: true, value: true },
    folders: [
      { uid: FRIEND_ROOT, name: "Trade binder", parent: null },
      { uid: FRIEND_STAPLES, name: "Staples", parent: FRIEND_ROOT },
    ],
    copies: [
      copy(printing("pcy", "45"), FRIEND_ROOT, 2),
      copy(printing("wwk", "31"), FRIEND_STAPLES, 1, { condition: "NONE" }),
      copy(printing("mh2", "138"), FRIEND_STAPLES, 1, { finish: "foil" }),
      copy(printing("2x2", "117"), FRIEND_ROOT, 3, { condition: "LP" }),
      copy(printing("sld", "913"), FRIEND_ROOT, 1),
      copy(printing("ema", "32"), FRIEND_STAPLES, 4),
    ],
    state: "live",
  };
}

/**
 * `starter` with sharing having **happened**, in both directions.
 *
 * A seed rather than a fault, `paired`'s argument and its wording: nothing here has gone wrong.
 * It is where a reader arrives after connecting a membership and pressing Share once, plus the
 * one thing that needs no press at all — a link somebody sent them.
 *
 * # What it takes to have published, and why the membership is here
 *
 * `share_create` refuses a device with no entitlement, so a world holding a published row and no
 * membership is one the app cannot produce. The group and the grant are therefore part of the
 * seed rather than something a story presses first — and this is the one seed that arrives
 * **connected**, which `paired` deliberately is not: connecting is two presses a story can make,
 * and a published share is not.
 *
 * # The published drawer is `Binder`, and it is published through the press
 *
 * {@link publishShare} rather than a hand-written row, so the seeded share is exactly what the
 * button produces — `commitShare` is one function and both callers go through it. `Binder`
 * (folder id 1) rather than the whole collection, because the interesting half of the cabinet's
 * Share control is a *folder* share: the badge on one drawer, the two drawers this seed leaves
 * unshared beside it, and `Someday` — which is **locked**, and therefore the folder whose Share
 * row is refused in words rather than greyed by taste.
 */
function sharedSeed(): FakeDb {
  const db = starterSeed();
  const now = Math.floor(Date.now() / 1000);
  db.pairing = {
    ...db.pairing,
    deviceName: "Desk",
    group: { groupId: "5a6b7c8d9e0f1a2b3c4d5e6f70819283", epoch: 1 },
    devices: [
      { deviceId: db.pairing.deviceId, name: "Desk", addedAt: now - 86_400 * 40, revokedAt: null },
    ],
    pending: null,
  };
  // Connected, and connected **on this device** — `refreshSecret` true. The second device's
  // shape, entitled through the group with no secret of its own, is `patreonGroupEntitled`'s
  // fault and stays there: one world, one answer to that question.
  db.supporter = {
    refreshSecret: true,
    status: "active",
    since: SUPPORTING_SINCE,
    groupBound: true,
  };
  db.relay = { pending: 0, lastSyncAt: now - 3_600 };
  publishShare(db, {
    // `folder-uid-1` is `Binder`'s, derived the same way `toCollectionFolder` derives it — the
    // seed says nothing about `syncUid`, so both sides answer `folder-uid-<id>`.
    folderUid: "folder-uid-1",
    ownerName: "Ada",
    // Condition and value, and **not** language: a published share that answers two of the three
    // is what makes `fields` worth carrying at all, and it is the state a snapshot with every
    // column ticked could never show.
    fields: { condition: true, lang: false, value: true },
    at: CLOCK_BASE - DAY,
  });
  db.relayShares.push(friendsBinder());
  return db;
}

/* ------------------------------------------------------------------ virtualDeck -------- */

/** The fifth deck this seed adds — a **Virtual** one, `decks.virtual_only` (schema v40). Named
 *  because three functions have to agree about it and a bare `5` is a number no reader can
 *  resolve. It is the same id {@link BRACKET_DECK} takes in *its* seed, and the two never meet:
 *  each is `starter` plus one deck. */
const VIRTUAL_DECK = 5;

/**
 * `starter`, plus a deck the reader tracks **without owning the cardboard** — issue #401's third
 * deck kind.
 *
 * # Why a seed of its own rather than a fifth entry in {@link starterDecks}
 *
 * {@link bracketMismatchSeed}'s reason verbatim, and it is not tidiness: `db.test.ts` pins
 * `deck_list()` at four rows for the starter world, `world.test.ts` pins `db.decks` at four, and
 * every gallery story ever written was written against those four. A fifth deck in `starter`
 * would also be the one deck in that world with **no `collection_folders` group**, which is the
 * row `starterCollectionFolders` mints per deck — so the folder ids that seed hands out, and
 * `DECK_1_GROUP`/`DECK_2_GROUP` with them, would have to be re-reasoned for a deck that must not
 * have one at all. Two costs, both paid for nothing: a story that wants a virtual deck says so.
 *
 * # What makes this deck a fixture rather than a fourth copy of deck 2
 *
 * **It has no group, and that absence is the whole feature.** Every other deck in every seed has
 * one; this one is created without it, which is what `deck_create` does for a virtual deck and
 * what `deck_update` takes away on the way in to the kind. `ownedByPrinting` looks it up, finds
 * nothing and answers an empty map, so **every row reads owned 0 with no branch anywhere** — and
 * the nine collection and wishlist commands refuse it by name (`VIRTUAL_HOLDS_NOTHING`) rather
 * than answering the empty shortfall that 0 would otherwise produce. A story can point at either.
 *
 * **Its cards are ordinary `live` rows**, which is the part that looks like an oversight and is
 * not: a virtual deck keeps one list and it is the list every other read already counts, so the
 * tile shows a real card count and `deck_pip_costs` gives it a real colour bar. Seeding them as
 * `theory` would have drawn **0 cards under an empty bar, forever** — see `DeckRow.virtualOnly`,
 * where that trade is argued. It is the same rule that kept `live` as the stored word when the
 * tab was renamed `Actual`.
 *
 * **Brawl, `gameKey: "arena"`, and both are load-bearing.** `SPECS.brawl` is `games: ["arena"]`,
 * so this is a deck in a format that has no paper printing to own in the first place — the
 * honest reason a reader tracks a list they own nothing for, rather than a paper deck with the
 * switch flipped. And it holds the corpus's one **Arena-rebalanced** card, `A-Vivi Ornitier`
 * (`fin A-248`), which is `not_legal` in every paper format and carries `null` in **every**
 * currency of its `prices` blob: a row the price strip has to draw an em dash for, in a deck
 * that will never be bought. No other seed reaches that card.
 *
 * **A hundred cards exactly** — Kenrith commanding, fifteen nonbasics, and 84 basics in two rows
 * of 42, which is `starter`'s own arrangement for deck 2 and what singleton leaves. Kenrith is
 * `colorIdentity: "BGRUW"`, so nothing in the fixture is out of identity; the fifteen span all
 * five colours plus a colourless artifact, so the colour bar has something to say rather than
 * being one block.
 */
function virtualDeckSeed(): FakeDb {
  const db = starterSeed();
  db.decks.push({
    id: VIRTUAL_DECK,
    name: "Arena Brawl Ladder",
    formatKey: "brawl",
    // The one seeded deck pinned to a platform that is not paper. `starter`'s four all leave
    // this absent, which `toDeckRow` resolves to `"any"` — so this is also the seed a story
    // about the format picker's game filter reaches for.
    gameKey: "arena",
    description: "Played on Arena. There is no cardboard for it and there never will be.",
    coverCardId: printing("fin", "A-248").id,
    coverKind: "card_art",
    archived: false,
    folderId: null,
    // **The kind, and the pair is the whole of it.** `false/true` is Virtual; `deck_update`
    // writes the other column whenever a patch sets one, so a fixture spelling `true/true`
    // would be a fixture of a state the store cannot hold.
    theoryEnabled: false,
    virtualOnly: true,
    lastVariant: "live",
    lastGroupBy: "category",
    lastSortBy: "alphabetical",
    // Newer than every other deck, so the gallery opens on it — this is the deck the seed is
    // about — and still under `CLOCK_BASE`, which is {@link starterDecks}' rule and what keeps
    // the first edit of any story at `CLOCK_BASE + 1`.
    updatedAt: CLOCK_BASE - 60,
  });
  // The five every deck is born with, `ensure_predefined_categories`' rows — ids continuing the
  // store's own sequence rather than restarting, which is `INTEGER PRIMARY KEY`'s behaviour and
  // what {@link categoryOf} then resolves against. A virtual deck is born with these like any
  // other: what it is missing is a *collection* folder, not a set of piles.
  let nextCategory = Math.max(...db.deckCategories.map((c) => c.id));
  for (const c of DECK_CATEGORIES) {
    db.deckCategories.push({
      id: (nextCategory += 1),
      deckId: VIRTUAL_DECK,
      // Live only, for the same reason — a virtual deck has no plan.
      variant: "live",
      name: c.name,
      kind: c.kind,
      isActive: c.isActive,
      sortOrder: c.sortOrder,
      origin: c.origin,
    });
  }
  // **And no `collection_folders` row, which is the one line this function is about.** Every
  // other seeded deck gets one here ({@link starterCollectionFolders}, and
  // {@link bracketMismatchSeed} pushes one for its fifth deck); this deck is the deck that must
  // not have one. Written as a comment rather than left as an absence, because an absence is
  // exactly what a later edit adds back without noticing.
  const main = categoryNamed(db.deckCategories, VIRTUAL_DECK, "Main deck");
  const commander = categoryOf(db.deckCategories, VIRTUAL_DECK, "commander");
  let nextCard = db.deckCards.length;
  const add = (card: FakeCard, category: FakeDeckCategory, quantity: number) =>
    db.deckCards.push(deckCard((nextCard += 1), VIRTUAL_DECK, card, category, quantity));
  // Five colours off a mono-white card (`colorIdentity: "BGRUW"`), so nothing in the 99 is out
  // of identity — deck 2's reason for the same commander, and the corpus offers no other legend
  // that wide.
  add(printing("eld", "303"), commander, 1);
  // **The card this seed exists to be able to draw**: Arena's rebalanced Vivi, `not_legal` in
  // every paper format and priced `null` in all six currencies. No other seed holds it.
  add(printing("fin", "A-248"), main, 1);
  // Blue.
  add(printing("mh2", "267"), main, 1); // Counterspell
  add(printing("wwk", "31"), main, 1); // Jace, the Mind Sculptor
  add(printing("pcy", "45"), main, 1); // Rhystic Study
  add(printing("isd", "51"), main, 1); // Delver of Secrets
  // Red.
  add(printing("2x2", "117"), main, 1); // Lightning Bolt
  add(printing("mh2", "138"), main, 1); // Ragavan, Nimble Pilferer
  add(printing("eld", "115"), main, 1); // Bonecrusher Giant
  // Green, white, black — and the black one is the corpus's **only `{X}` printing**, so this
  // deck is a second place the editor's `Split X` toggle has a bar to move.
  add(printing("dom", "168"), main, 1); // Llanowar Elves
  add(printing("fut", "153"), main, 1); // Tarmogoyf
  add(printing("ema", "32"), main, 1); // Swords to Plowshares
  add(printing("gtc", "148"), main, 1); // Boros Charm
  add(printing("nph", "57"), main, 1); // Dismember
  add(printing("znr", "90"), main, 1); // Agadeem's Awakening
  // Colourless, so the bar has a segment that is not one of the five.
  add(printing("kld", "235"), main, 1); // Smuggler's Copter
  // 84 basics in two rows, which is the only thing in a singleton deck that may repeat — and
  // what takes the list to the hundred `SPECS.brawl` asks for: 1 commander + 15 + 84.
  add(printing("unf", "239"), main, 42);
  add(printing("lea", "288"), main, 42);
  return db;
}

/* ------------------------------------------------------------------ waiting ------------ */

/**
 * `YYYY-MM-DD`, `days` after the fixture's today, in UTC — what `date('now', '+N days')` answers
 * and what `cards.released_at` holds. `db.ts`'s `dayOf` is the same arithmetic and is private to
 * that module.
 */
function dayAfter(days: number): string {
  return new Date((CLOCK_BASE + days * DAY) * 1_000).toISOString().slice(0, 10);
}

/**
 * Three sets Scryfall has started previewing and not yet released — **invented** names on **real**
 * rows, {@link largeCards}' split: every column of every printing is the corpus row it is cut from,
 * and only the set, the number, the date and the id are this seed's.
 *
 * Three rather than two so each of Coming soon's windows answers a different list — 30 days sees
 * `Foretold Frontiers` alone, 90 adds `Vigil of the Drowned`, a year adds `Lumen Reach` — and each
 * clause of a row's caption has a set that draws it and one that does not:
 *
 * * **`Foretold Frontiers`** — four previewed, **two in your decks**: Lightning Bolt and
 *   Counterspell. Its Forest is held by decks too and is left out because it is a basic; its
 *   Emrakul is in no deck. The Counterspell lands three days after the rest, so the set answers
 *   its **earliest** date.
 * * **`Vigil of the Drowned`** — two previewed and **none** in a deck, so the caption's last clause
 *   is absent. Its Emrakul is the same oracle card as the first set's: a second set's reprint.
 * * **`Lumen Reach`** — one previewed, one in a deck (Sol Ring).
 *
 * **Every code is one no real printing uses**, which the crate's released-set rule makes a
 * requirement rather than a nicety: a set holding one paper card already out is not coming soon,
 * so a template's own set code here would silently answer nothing.
 */
const UPCOMING_SETS: readonly {
  code: string;
  name: string;
  printings: readonly (readonly [setCode: string, collectorNumber: string, inDays: number])[];
}[] = [
  {
    code: "ftf",
    name: "Foretold Frontiers",
    printings: [
      ["2x2", "117", 12],
      ["mh2", "267", 15],
      ["unf", "239", 12],
      ["roe", "4", 12],
    ],
  },
  {
    code: "vgd",
    name: "Vigil of the Drowned",
    printings: [
      ["avr", "6", 40],
      ["roe", "4", 40],
    ],
  },
  { code: "lmr", name: "Lumen Reach", printings: [["c21", "263", 200]] },
];

/**
 * The unreleased printings themselves, cut from real rows.
 *
 * **Unpriced and unpictured, which is what a preview is**: Scryfall publishes no price before a
 * card is on sale, and `artCropUrl`/`normalUrl` are nulled so Live art falls back to the synthetic
 * frame naming *this* printing rather than drawing the picture of the one it was cut from. The
 * TCGplayer ids go for the same reason — an `Open on` link would name the template's product.
 * Ids are {@link synthId}'s third block, clear of `large`'s two.
 */
function upcomingCards(): FakeCard[] {
  const out: FakeCard[] = [];
  for (const set of UPCOMING_SETS) {
    set.printings.forEach(([setCode, collectorNumber, inDays], i) => {
      out.push({
        ...printing(setCode, collectorNumber),
        id: synthId(2, out.length),
        setCode: set.code,
        setName: set.name,
        collectorNumber: String(i + 1),
        releasedAt: dayAfter(inDays),
        // A preview posted on each of the days before the seed's clock, **newest last in
        // collector order** — so the Coming soon press's `Image updated` sort (issue #1214) reads
        // as a reversal of the set's own order rather than as no sort at all.
        imageUpdatedAt: `${dayAfter(i - set.printings.length)}T16:00:00Z`,
        prices:
          '{"eur":null,"eur_foil":null,"tix":null,"usd":null,"usd_etched":null,"usd_foil":null}',
        priceUsd: null,
        tcgplayerId: null,
        tcgplayerEtchedId: null,
        artCropUrl: null,
        normalUrl: null,
      });
    });
  }
  return out;
}

/**
 * `needsReview`, plus the two things the home page's To review and Coming soon widgets read that no
 * other world carries: **copies waiting in `Recently removed`** and **sets not yet released**.
 *
 * So To review has a count behind four of its five rows here — the flagged binder entry, the
 * flagged wish, the flagged deck card (all three `needsReview`'s) and the two removed copies — and
 * **the fifth, the scanner's tray, is deliberately not seeded**: that is `FakeDb.scannerTray`'s
 * rule, because a tray row is a card somebody scanned. A story that wants it writes `TRAY_ROWS` —
 * which already carries a Lightning Bolt still waiting on a printing — through `set_scanner_tray`,
 * `ScannerPage.stories.tsx`'s `Written` arrangement.
 *
 * **A seed of its own rather than rows added to `needsReview`**, {@link virtualDeckSeed}'s reason:
 * seven more `cards` rows move every count over the corpus in every story that world serves, and a
 * Recently removed row changes that folder's card on every collection story. **`cards` is a new
 * array**, never a push onto the shared one — every other world holds `CARDS` by reference.
 */
function waitingSeed(): FakeDb {
  const db = needsReviewSeed();
  db.cards = [...db.cards, ...upcomingCards()];
  const removed = db.collectionFolders.find((f) => f.kind === "removed");
  if (removed === undefined) throw new Error("the starter world has no Recently removed folder");
  // Two copies a cut filed away — what `deck_to_collection` leaves behind — so the To review row
  // says `2 copies`, and the folder answers a summary row at all: an empty folder answers none.
  db.collectionEntries.push(
    entry(db.collectionEntries.length + 1, printing("2ed", "48"), "nonfoil", "NM", 2, {
      folderId: removed.id,
    }),
  );
  return db;
}

/* ------------------------------------------------------------------ tokenPlan ---------- */

/**
 * `starter`, plus **the two things the managed-tokens stories need** (managed tokens spec, 2026-09-27)
 * and `starter` cannot carry without moving every story on it:
 *
 * - **A plan that counts tokens.** Deck 4's theory list holds three plain and one foil Treasure
 *   (`thob` 13) and two Constructs, where its live list holds one plain Treasure — so Compare
 *   answers three token rows (two Treasures and one foil short, two Constructs), `isToken` all,
 *   under **Tokens & Emblems**. In `starter` the same plan makes the same three tokens and counts
 *   none of them — every untouched token reads 0 since spec §3.1 — so its Compare has no token row,
 *   which is what every existing Compare story was written against and why this is a seed.
 * - **A token the deck does not make, kept by hand on the live list.** Deck 4's live list runs no
 *   Treasure maker, so that one Treasure is hand-added there (`manual`, `derived: false` in that
 *   list): its pile card wears the destructive edge and `NOT MADE BY DECK`, and its band tile the
 *   outline and the badge. Deck 2's emblem is `starter`'s own hand-added token, at one copy in both
 *   lists; this one sits beside cards that make tokens, which is the case a reader meets.
 *
 * **Deck 4's managed wishlist follows `All` with its tokens switch on** — what v57's migration
 * made of an `all` deck (issue #617), since All carried tokens until then — so it files the plan's
 * missing tokens in a `Tokens` subfolder inside its folder (user schema v55, spec §3.8) — and the
 * folders are **settled rather than written**: {@link settleManagedWishlist} is asked for them over the finished world, which is
 * the answer the crate would have left at rest, where a hand-written list would be a guess at it.
 *
 * And **deck 1 counts a second token** — two deathtouch Wurms beside its four Treasures — so its
 * token pile has more than one card to draw a plan's two marks on.
 */
function tokenPlanSeed(): FakeDb {
  const db = starterSeed();
  const at = CLOCK_BASE - HOUR;
  let id = Math.max(0, ...db.deckTokenPrintings.map((e) => e.id));
  const entry = (
    deckId: number,
    variant: DeckVariant,
    oracleId: string,
    cardId: string,
    finish: "nonfoil" | "foil",
    quantity: number,
  ) => {
    id += 1;
    db.deckTokenPrintings.push({
      id,
      deckId,
      variant,
      oracleId,
      cardId,
      finish,
      quantity,
      createdAt: at,
      updatedAt: at,
    });
  };
  entry(4, "theory", TOKEN_ORACLE.treasure, TOKEN_PRINTING.treasureThob, "nonfoil", 3);
  entry(4, "theory", TOKEN_ORACLE.treasure, TOKEN_PRINTING.treasureThob, "foil", 1);
  entry(4, "theory", TOKEN_ORACLE.construct, TOKEN_PRINTING.construct, "nonfoil", 2);
  entry(4, "live", TOKEN_ORACLE.treasure, TOKEN_PRINTING.treasureThob, "nonfoil", 1);
  entry(1, "live", TOKEN_ORACLE.wurmDeathtouch, TOKEN_PRINTING.wurmDeathtouch, "nonfoil", 2);
  // The live Treasure is one nothing on that list makes, so it is kept by hand — the state an
  // add from the picker leaves. The state is the token's in both lists; the plan still derives
  // it, which is exactly the case where `manual` and `derived` part company.
  db.deckTokens.push({
    id: Math.max(0, ...db.deckTokens.map((t) => t.id)) + 1,
    deckId: 4,
    oracleId: TOKEN_ORACLE.treasure,
    quantity: null,
    state: "manual",
    createdAt: at,
    updatedAt: at,
  });
  const testbed = db.decks.find((d) => d.id === 4);
  if (testbed === undefined) throw new Error("the starter world has no deck 4");
  testbed.managedWishlist = "all";
  testbed.managedWishlistTokens = true;
  settleManagedWishlist(db, 4);
  return db;
}

/**
 * A fixed instant in 2026, as unix seconds — what a trade's two clocks are seeded with.
 *
 * **A date and never an offset from now**, which is the opposite of {@link daysAgo} and for the
 * opposite reason: the trades list prints `Opened 2 Oct`, an absolute day, so a moving clock would
 * make every story's caption a function of when it was opened. **Noon UTC unless a row says
 * otherwise**, so the day printed is the same one in every timezone a reader is likely to be in.
 */
function on(month: number, day: number, hour = 12): number {
  return Date.UTC(2026, month - 1, day, hour) / 1000;
}

/**
 * `starter` with five trades in it — every state the Trade page's list and its open trade have
 * to draw, and the only world that holds any.
 *
 * | id | name | status | shape |
 * | --- | --- | --- | --- |
 * | 5 | `Trade 5` | open | the design's own trade: four lines for four, 6 copies for 5 |
 * | 4 | `Trade 4` | open | 2 for 1, and nothing on the reader's side is owned |
 * | 3 | `Store night swaps` | finished | 4 for 6, and even to the cent |
 * | 2 | `Trade 2` | finished | 3 for 3, with an outcome that used three of the four steps |
 * | 1 | `Trade 1` | archived | 1 for 2, put away without finishing |
 *
 * **Trade 5 is live and the three closed trades are frozen**, which is the feature's whole price
 * rule staged in one list. Trade 5's eight lines are priced by the corpus at TCGplayer and add up
 * to **64.39 against 87.09** — *You owe them $22.70*, which is the figure the design draws.
 * Trade 4 is live too: 6.43 against 0.33. The closed ones carry the prices they closed with, and
 * two of those deliberately differ from what the corpus says today (Trade 1's Lightning Bolt and
 * Trade 2's Bruna), so a list that priced a closed trade live would state a different balance.
 *
 * **Names tell the two ways a trade gets one apart**: four are the default `Trade {id}` and one
 * is a name somebody typed. Created in id order, so newest-first is 5 down to 1.
 *
 * # What it adds to the collection and the wishlist, and the one thing it takes away
 *
 * Trade 5's four lines on the reader's side are all marked `collection`, so the copies have to
 * really be there. `starter` holds a Ragavan and two Counterspells — **in deck 1's group**, which
 * a finish takes from last — so this seed lays its own beside them: a nonfoil Ragavan and two
 * etched Counterspells at the root, a foil Swords to Plowshares filed in `Binder` (the folder arm
 * of a finish's removal, where the other three are the root arm), and **three** Boros Charms
 * against a line of two, so one finish leaves a row standing with a copy in it.
 *
 * **`starter`'s Ragavan is the one deck copy a line on the reader's side names**, and it costs
 * this seed no row: nonfoil, in `Modern Goodstuff`'s group, so Trade 5's Ragavan line reads
 * `owned: 1` beside `ownedInDecks: 1` under that deck's name. The line asks for one and the loose
 * copy covers it, so a default finish takes nothing from the deck and the line reads
 * `ownedInDecks: 1` afterwards too; stepping the line to two is what reaches into the deck. The
 * two Counterspells there are nonfoil against an etched line and count for nothing. Trade 5's Sol
 * Ring line carries the same fact on **their** side — the LP copy in `Kenrith Two-Drops` — where
 * it means nothing: a finish takes only what the reader gives.
 *
 * **Trades 2 and 3 store an outcome with no `removedFromDecks`**, which is what a finish from
 * before 2026-10-11 left in the column. `trade_get` answers both with a zero.
 *
 * Two wishes arrive, for the two cards the design marks *on your wishlist*: an Urza's Saga at the
 * root and a Tarmogoyf filed in `Ordered`. `starter` already wishes for an Urza's Saga — in deck
 * 4's **managed** folder, which a trade neither counts nor spends, so that one changes nothing.
 *
 * ⚠️ **And `starter`'s two Sol Ring wishes are not in this world.** `wished` counts the *card*, in
 * any printing, so the any-printing Sol Ring at the root and the pinned one in `Ordered` would
 * both mark Trade 5's Sol Ring line and make the Finish dialog read *3 of them are on it* where
 * the design reads two. They are the only rows of `starter` this seed leaves out, and nothing
 * else about that world moves: every id it hands out is still the id it was.
 */
function tradesSeed(): FakeDb {
  const db = starterSeed();

  const solRing = printing("c21", "263");
  db.wishlistEntries = db.wishlistEntries.filter(
    (w) => w.oracleId !== solRing.oracleId || w.folderId === MANAGED_TESTBED_FOLDER,
  );

  const nextEntry = idsAfter(db.collectionEntries);
  db.collectionEntries.push(
    entry(nextEntry(), printing("mh2", "138"), "nonfoil", "NM", 1),
    entry(nextEntry(), printing("mh2", "267"), "etched", "NM", 2),
    // `Binder` — a drawer of the reader's own, not set aside.
    entry(nextEntry(), printing("ema", "32"), "foil", "LP", 1, { folderId: 1 }),
    entry(nextEntry(), printing("gtc", "148"), "nonfoil", "NM", 3),
  );
  const nextWish = idsAfter(db.wishlistEntries);
  db.wishlistEntries.push(
    pinnedWish(nextWish(), printing("mh2", "259"), 1),
    // `Ordered` — a folder the reader made, so a trade counts it where it skips the managed one.
    pinnedWish(nextWish(), printing("fut", "153"), 1, { folderId: 1 }),
  );

  const trade = (
    id: number,
    name: string,
    status: FakeTrade["status"],
    createdAt: number,
    closedAt: number | null,
    over: Partial<FakeTrade> = {},
  ): FakeTrade => ({
    id,
    name,
    marketplace: "tcgplayer",
    rateMine: 100,
    rateTheirs: 100,
    status,
    finishedBefore: status === "finished",
    outcome: null,
    createdAt,
    closedAt,
    ...over,
  });
  db.trades = [
    trade(1, "Trade 1", "archived", on(8, 22), on(8, 23)),
    trade(2, "Trade 2", "finished", on(9, 5), on(9, 6), {
      // Three of the four steps: the cards given came out, the cards received went in, and one
      // of those was on the wishlist. Nothing was wished back.
      outcome: {
        removedFromCollection: 3,
        addedToCollection: 3,
        removedFromWishlist: 1,
        addedToWishlist: 0,
      },
    }),
    // Opened and finished across one evening at the shop — an hour either side of noon UTC, so
    // both land on the 19th wherever the story is opened.
    trade(3, "Store night swaps", "finished", on(9, 19, 11), on(9, 19, 13), {
      outcome: {
        removedFromCollection: 4,
        addedToCollection: 6,
        removedFromWishlist: 0,
        addedToWishlist: 0,
      },
    }),
    trade(4, "Trade 4", "open", on(9, 28), null),
    trade(5, "Trade 5", "open", on(10, 2), null),
  ];

  const nextLine = ids();
  const positions = new Map<number, number>();
  /** One line. `frozen` is the price a **closed** trade's line closed with; an open trade's
   *  lines say nothing and are priced live. Positions run in the order written, per trade. */
  const line = (
    tradeId: number,
    side: FakeTradeLine["side"],
    card: FakeCard,
    finish: FakeTradeLine["finish"],
    quantity: number,
    source: FakeTradeLine["source"],
    frozen: number | null = null,
  ): FakeTradeLine => {
    const position = positions.get(tradeId) ?? 0;
    positions.set(tradeId, position + 1);
    return {
      id: nextLine(),
      tradeId,
      side,
      cardId: card.id,
      // Copied off the printing, as `trade_add_lines` copies them — {@link entry}'s rule: a row
      // that disagrees with its own card is a state the app cannot produce.
      name: card.name,
      setCode: card.setCode,
      collectorNumber: card.collectorNumber,
      finish,
      quantity,
      source,
      position,
      unitPrice: frozen,
    };
  };
  db.tradeLines = [
    // --- Trade 1: archived, never finished. 26.78 against 30.53 — *You owe $3.75*, and still
    // owed, because nothing was ever handed over. The Bolt closed at 2.15; it is 2.50 today.
    line(1, "mine", printing("nph", "57"), "foil", 1, "collection", 26.78),
    line(1, "theirs", printing("znr", "90"), "nonfoil", 1, "search", 28.38),
    line(1, "theirs", printing("2x2", "117"), "nonfoil", 1, "search", 2.15),

    // --- Trade 2: finished. 7.18 against 4.83 — *They owed you $2.35*. Bruna closed at 4.17
    // and is 3.77 today.
    line(2, "mine", printing("iko", "226"), "nonfoil", 1, "collection", 2.66),
    line(2, "mine", printing("eld", "303"), "foil", 2, "collection", 2.26),
    line(2, "theirs", printing("eld", "115"), "nonfoil", 2, "scan", 0.33),
    line(2, "theirs", printing("emn", "15"), "nonfoil", 1, "search", 4.17),

    // --- Trade 3: finished, and even — 14.60 a side, four copies for six.
    line(3, "mine", printing("gtc", "215"), "foil", 2, "collection", 3.5),
    line(3, "mine", printing("dom", "168"), "foil", 2, "collection", 3.8),
    line(3, "theirs", printing("unf", "239"), "nonfoil", 3, "scan", 1),
    line(3, "theirs", printing("ema", "32"), "foil", 1, "scan", 4),
    line(3, "theirs", printing("nph", "57"), "nonfoil", 1, "search", 3.95),
    line(3, "theirs", printing("emn", "15"), "nonfoil", 1, "search", 3.65),

    // --- Trade 4: open and live. 6.43 against 0.33 — *They owe you $6.10*. Neither card on the
    // reader's side is in the collection, so the Finish dialog's first step has nothing to take.
    line(4, "mine", printing("emn", "15"), "nonfoil", 1, "search"),
    line(4, "mine", printing("iko", "226"), "nonfoil", 1, "search"),
    line(4, "theirs", printing("dom", "168"), "nonfoil", 1, "scan"),

    // --- Trade 5: the design's own. 64.39 against 87.09.
    line(5, "mine", printing("mh2", "138"), "nonfoil", 1, "collection"),
    line(5, "mine", printing("mh2", "267"), "etched", 2, "collection"),
    line(5, "mine", printing("ema", "32"), "foil", 1, "collection"),
    line(5, "mine", printing("gtc", "148"), "nonfoil", 2, "collection"),
    line(5, "theirs", printing("sta", "105"), "foil", 1, "scan"),
    line(5, "theirs", printing("mh2", "259"), "nonfoil", 1, "search"),
    line(5, "theirs", printing("fut", "153"), "nonfoil", 1, "search"),
    line(5, "theirs", printing("c21", "263"), "nonfoil", 2, "scan"),
  ];
  return db;
}

/**
 * `starter` with three batches in its scan history (issue #989) — every state the history's list
 * and an opened batch have to draw, and the only world that holds any.
 *
 * | id | name | status | shape |
 * | --- | --- | --- | --- |
 * | 3 | `Bob's binder` | archived | three printings, four copies, a name the reader typed |
 * | 2 | `Scan 2` | filed | one slab, into `Binder` |
 * | 1 | `Scan 1` | filed | two printings, five copies, at the collection's root |
 *
 * **The two filed batches name copies `starter` really holds**, where they say they went: four
 * nonfoil Urza's Sagas (`mh2 259`) and the etched Japanese Lightning Bolt (`sta 105`) at the
 * root, and the PSA-graded foil Consecrated Sphinx (`mp2 8`) in `Binder`. A batch owns none of those rows (deleting it takes nothing out of the collection),
 * but a filed batch beside a collection that never held its cards would stage a past the app
 * cannot have had.
 *
 * **The archived batch names cards the reader does not own**, which is what Archive is for: a
 * friend's binder, scanned for a record and filed nowhere — so its `folderId` and `folderName`
 * are `null`, as every archive's are. Its name is the one thing the reader changed, so the list
 * shows both kinds of name side by side.
 *
 * Created in id order on fixed days ({@link on}'s rule — the list prints a date), so newest-first
 * is 3 down to 1. The lines copy their three words off the printing, as `record_batch` copies
 * them.
 */
function scanHistorySeed(): FakeDb {
  const db = starterSeed();
  const batch = (
    id: number,
    name: string,
    status: FakeScanBatch["status"],
    folderId: number | null,
    createdAt: number,
  ): FakeScanBatch => ({
    id,
    name,
    status,
    folderId,
    // Read off the seed's own folder, as `record_batch` reads it when the batch is written — so
    // the row cannot name a folder the world does not hold.
    folderName:
      folderId === null
        ? null
        : (db.collectionFolders.find((f) => f.id === folderId)?.name ?? null),
    condition: "NM",
    createdAt,
  });
  db.scanBatches = [
    batch(1, "Scan 1", "filed", null, on(9, 12)),
    // `Binder` — a drawer of the reader's own.
    batch(2, "Scan 2", "filed", 1, on(9, 26)),
    batch(3, "Bob's binder", "archived", null, on(10, 4)),
  ];

  const nextLine = ids();
  const positions = new Map<number, number>();
  /** One line, positioned in the order written per batch, its words copied off the printing. */
  const line = (
    batchId: number,
    card: FakeCard,
    finish: FakeScanBatchLine["finish"],
    quantity: number,
  ): FakeScanBatchLine => {
    const position = positions.get(batchId) ?? 0;
    positions.set(batchId, position + 1);
    return {
      id: nextLine(),
      batchId,
      cardId: card.id,
      name: card.name,
      setCode: card.setCode,
      collectorNumber: card.collectorNumber,
      finish,
      quantity,
      position,
    };
  };
  db.scanBatchLines = [
    // --- Scan 1: filed at the root — `starter`'s own root rows of both printings.
    line(1, printing("mh2", "259"), "nonfoil", 4),
    line(1, printing("sta", "105"), "etched", 1),
    // --- Scan 2: filed into `Binder` — the slab `starter` keeps there.
    line(2, printing("mp2", "8"), "foil", 1),
    // --- Scan 3: archived. A friend's pile, none of it the reader's.
    line(3, printing("emn", "15"), "nonfoil", 2),
    line(3, printing("znr", "90"), "nonfoil", 1),
    line(3, printing("iko", "226"), "nonfoil", 1),
  ];
  return db;
}

/** {@link ids}, continuing from the rows a world already holds — what a seed built on top of
 *  another hands its own rows, and what `nextId` would hand the first write of a story. */
function idsAfter(rows: readonly { id: number }[]): () => number {
  let n = rows.reduce((max, row) => Math.max(max, row.id), 0);
  return () => (n += 1);
}

/* ------------------------------------------------------------------ the switch --------- */

/**
 * The world for one story.
 *
 * A fresh {@link FakeDb} every call — see this file's header for why that is the contract and
 * not an implementation detail.
 */
export function seed(name: SeedName): FakeDb {
  switch (name) {
    case "empty":
      return emptySeed();
    case "needsReview":
      return needsReviewSeed();
    case "large":
      return largeSeed();
    case "bracketMismatch":
      return bracketMismatchSeed();
    case "combosMissing":
      return combosMissingSeed();
    case "virtualDeck":
      return virtualDeckSeed();
    case "paired":
      return pairedSeed();
    case "shared":
      return sharedSeed();
    case "waiting":
      return waitingSeed();
    case "tokenPlan":
      return tokenPlanSeed();
    case "trades":
      return tradesSeed();
    case "scanHistory":
      return scanHistorySeed();
    default:
      return starterSeed();
  }
}
