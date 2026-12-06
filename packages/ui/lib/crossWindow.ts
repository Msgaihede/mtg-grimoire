/**
 * Which queries a write in *another* window makes stale — the TypeScript half of the cross-window
 * refresh (spec `docs/superpowers/specs/2026-09-19-multi-window-design.md` §4).
 *
 * Rust supplies the fact — `db:changed { tables }`, the user tables a commit wrote — and this module
 * draws the conclusion. **Each table's entry is the union of what that table's own mutations
 * already invalidate in the window that made them**, so the second window refreshes exactly what
 * the first one did. `userTables.json` is the one list both suites read: a table added in Rust
 * without an entry here is a red test in `crossWindow.test.ts`.
 *
 * **View preferences stay per window, and two fences keep them there.** A per-window key must not
 * sit under any root a table maps to — `crossWindow.test.ts` fails one that does — because the
 * *writing* window's own invalidations carry no predicate: deck sort sat at `["decks", "sort"]`,
 * and every deck write a window made re-read whichever order another window had pressed last. It
 * is `["deckSort"]` now. The predicate below is the second fence, for this refresh alone.
 *
 * **The same map answers a write from another _device_**, which is {@link DEVICE_SYNC_INVALIDATED}:
 * a pull is a write to the synced tables that no window here made, so the question is this one
 * with a different writer, and a second answer kept beside it would drift from the first.
 */
import type { Query, QueryClient, QueryKey } from "@tanstack/react-query";
import { MCP_KEY, OWNED_WRITE_KEYS, RELAY_KEY, REVIEW_KEY, SYNC_KEY } from "./query";
import SYNCED_TABLE_NAMES from "./syncedTables.json";

/**
 * The `app_meta`-backed queries every window follows: Settings choices, and the home layout — a
 * whole-value save, refreshed so every window writes it from fresh data rather than overwriting
 * another window's change.
 *
 * **And the home page's count of the scanner's tray** (`features/home/keys.ts`'
 * `scannerTrayCountKey`, spelled rather than imported because `lib` imports nothing from
 * `features`). It reads the same stored row as `["scanner", "tray"]` below and is the opposite
 * case: a reader that writes nothing — `scanner_tray` is a plain `SELECT` of the row, so a refresh
 * answers no write and starts no loop — and whose key sits *beside* the tray's rather than under
 * it, so the single-writer predicate never spares it. With a second window the Scanner and the home
 * page are on screen at once, and a scan there is an `app_meta` write here.
 */
export const FOLLOW_LIVE_APP_META: readonly QueryKey[] = [
  ["startView"],
  ["homeLayout"],
  ["marketplace"],
  ["markColors"],
  ["recentCards"],
  ["decks", "lastFormat"],
  ["mirror"],
  ["scanner", "trayCount"],
  // The scanner's sounds (`features/scanner/sounds/useScanSoundSettings.ts`' `SCAN_SOUNDS_KEY`,
  // spelled here for `trayCount`'s reason): set in Settings, heard in a Scanner another window has.
  ["scanSounds"],
  // The reduced price's two figures (`useCollectionValue`'s `COLLECTION_VALUE_KEY`): set in
  // Settings, drawn beside every collection value another window has open.
  ["collectionValue"],
  // The local MCP server's switch, port and token (issue #1395): stored in `app_meta` and served
  // by this one process, so a second window's Integrations panel would otherwise keep drawing a
  // token the first has just replaced. Imported rather than spelled — `query.ts` is this folder's,
  // so there is no `features` import to avoid. `mcp_status` writes only the first token an
  // install ever has, so a refresh here answers no write of its own and starts no loop.
  MCP_KEY,
];

/**
 * View preferences each window keeps for itself (spec §2, decision 4) — never refreshed by another
 * window's write, even one under the same root. Card zoom and list/grid are not here because they
 * are store state seeded once at launch, never a query.
 *
 * **`["shelfFolds"]` is spelled here rather than imported**, because `lib` imports nothing from
 * `features`: it is `features/shelves/useShelfFolds.ts`'s `SHELF_FOLDS_KEY`, and
 * `crossWindow.test.ts` pins the two to one value. Collapse is a view preference (spec §5.7), so a
 * second window keeps its own folds until it relaunches — and the key sits under no root a table
 * maps to, which is the fence the writing window's own invalidations need.
 */
export const PER_WINDOW_KEYS: readonly QueryKey[] = [
  ["navCollapsed"],
  ["searchOpen"],
  ["panelWidth"],
  ["deckFolderPane"],
  ["deckSort"],
  ["deckSearchTab"],
  ["printingGroupBy"],
  ["shelfFolds"],
  // `features/decks/useHiddenStacks.ts`' `HIDDEN_STACKS_KEY`, spelled here for `["shelfFolds"]`'s
  // reason above: which stacks a deck hides is a view preference, per window like the folds.
  ["hiddenStacks"],
  // `features/decks/useDeckSearchWidth.ts`' `DECK_SEARCH_WIDTH_KEY` (issue #932): how wide a
  // deck's search column was dragged is a view preference, per window like the stacks.
  ["deckSearchWidth"],
];

/**
 * The `app_meta`-backed queries only one window ever writes, and so the two a refresh must never
 * touch while they are live: the scanner's prefs and its review tray.
 *
 * **The scanner lease is what makes them single-writer.** Only the window holding it mounts
 * `useTray` and `useScannerPrefs` — `ScannerPage` refuses before either hook in any other — and a
 * mounted view holds it on a heartbeat whatever its camera is doing, while every prefs and tray
 * write takes it too. So a live query under these keys is always the owner's, nobody else has
 * anything newer, and a window whose writes have not landed keeps the scanner until they do.
 *
 * **Refreshing the owner's would lose cards.** Its cache *is* the tray: `useTray` holds a card it
 * has just scanned only there, and stores the whole tray 400 ms after scanning pauses. The owner
 * hears its own `db:changed` too, and every one of those stores writes `app_meta` — so a refetch
 * inside that pause replaces the cache with the older stored rows, and the pending write then
 * stores *those*, taking the new cards with it. Invalidating without a refetch is no escape: an
 * invalidated live query refetches on the next focus.
 *
 * So {@link refreshForTables} leaves a live query here alone, and **removes** an idle one — a
 * window that takes the lease later then reads the stored row from scratch, rather than drawing a
 * stale tray while a background refetch catches up — **unless its hook reports something
 * unsaved** ({@link registerUnsavedCheck}). An idle entry is also where a card waits out a write
 * the view left behind: leave the Scanner during a sync and the flush answers `BUSY`, and dropping
 * the entry then either loses the card or hands the retry nothing to write, so it stores `[]` or
 * the default prefs over the row. Such an entry is left exactly as it is — not removed, and not
 * invalidated either, since an invalidated idle query refetches on its next mount.
 */
export const SINGLE_WRITER_KEYS: readonly QueryKey[] = [
  ["scanner", "prefs"],
  ["scanner", "tray"],
];

/** Whether `client` holds rows under one single-writer key that its store has not confirmed. */
type UnsavedCheck = (client: QueryClient) => boolean;

const unsavedChecks = new Map<string, UnsavedCheck>();

/**
 * Let the hook that owns a single-writer key say whether this client has anything under it that
 * is not yet stored — a write queued, on the wire, waiting to retry, or refused with nothing
 * landed since.
 *
 * **The hooks call this at module load and `lib` imports nothing from `features`**, so the
 * dependency runs the one way this folder allows. A key nobody registered reports nothing unsaved,
 * which is right: a hook that was never loaded has never put anything in the cache. Answers the
 * function that takes the check back out, which is what a test needs and the app never calls.
 */
export function registerUnsavedCheck(key: QueryKey, check: UnsavedCheck): () => void {
  const id = JSON.stringify(key);
  unsavedChecks.set(id, check);
  return () => {
    if (unsavedChecks.get(id) === check) unsavedChecks.delete(id);
  };
}

function hasUnsaved(client: QueryClient, key: QueryKey): boolean {
  return unsavedChecks.get(JSON.stringify(key))?.(client) ?? false;
}

const DECKS: readonly QueryKey[] = [["decks"]];

/**
 * The card modal's **In your grimoire** figures — `HOLDINGS_KEY` in `features/card/cardKeys.ts`,
 * spelled rather than imported.
 *
 * **No mutation names it, and that is why it has to be named here.** The writing window refreshes
 * it when a mutation settles (`useHoldingsFreshness`) — *any* write, while a card is open — and
 * a mutation's settling never crosses a window. `card_holdings` counts `collection_entries`, `wishlist_entries` and the
 * live `deck_cards`, so those three owe it; the first two reach it through `["card"]` below.
 */
const HOLDINGS: QueryKey = ["card", "holdings"];

/**
 * The two reads a `needs_review` sentence feeds: the Needs-review list and the Sync panel's
 * `reviewCount`.
 *
 * *Looks fine* (`ReviewPanel`) is a write to whichever of the six reviewable tables holds the row,
 * and settles exactly these — `REVIEW_KEY` by `setQueryData`, `RELAY_KEY` by invalidation. It is
 * captured into `sync_ops` too, but only on a paired device (`capture.rs`'s cross join), and
 * `reconcile.rs` writes sentences on a device that has paired nothing — so the six tables carry
 * them rather than `sync_ops`.
 */
const REVIEWED: readonly QueryKey[] = [REVIEW_KEY, RELAY_KEY];

/** User table → the query roots a write to it makes stale. */
export const TABLE_KEYS: Readonly<Record<string, readonly QueryKey[]>> = {
  activity: [["activity"]],
  app_meta: [...FOLLOW_LIVE_APP_META, ...SINGLE_WRITER_KEYS],
  card_migrations: [],
  // `OWNED_WRITE_KEYS` is what an ordinary collection write owes; Settings' *Clear collection*
  // owes the two whole card roots on top (`useDataReset`'s `COLLECTION_ROOTS`) — the facets'
  // owned tri-state is under `["cards"]`, and every printing's count and the holdings under
  // `["card"]`.
  // `["trade"]` because a trade line says how many copies the collection could give.
  collection_entries: [...OWNED_WRITE_KEYS, ["cards"], ["card"], ["trade"], ...REVIEWED],
  // A folder write moves no quantity but does move the effective lock, which the deck builder's
  // search counts by — `useCollectionFolders` settles all three roots for that reason.
  // `["trade"]` too: a trade line names the decks its copies sit in, and a folder's lock decides
  // whether a binder's copies count as ones a finish may take.
  collection_folders: [["collection"], ["cards", "search"], ["decks"], ["trade"], ...REVIEWED],
  // **Nothing, and it cannot be `["share"]`.** `share_list` is a read that *writes*: it reconciles
  // against the relay and upserts every row it hears of on each call
  // (`grimoire_core::share::cache`), so an entry reaching the list turns a mounted collection
  // page into a refetch loop across windows —
  // one relay round trip a lap, each holding the write lock. It was latent while `SHARE_BASE`
  // was a placeholder and is real since 2026-10-01, when the share Worker got an address. The
  // cost of `[]` is a second window's share list going stale until it remounts.
  collection_shares: [],
  // The reader's own widgets: one list read (`useCustomWidgets`), so one key, `sticky_notes`'
  // shape below. The read is a plain `SELECT`, so the refresh-loop rule has nothing to say.
  custom_widgets: [["customWidgets"]],
  deck_audit: DECKS,
  deck_cards: [["decks"], HOLDINGS, ...REVIEWED],
  deck_categories: DECKS,
  deck_folders: [["decks"], ...REVIEWED],
  deck_labels: DECKS,
  deck_note_cards: DECKS,
  deck_notes: DECKS,
  // The copies a switch to Virtual parked (user schema v70, issue #1768): bookkeeping no page
  // reads. What the switch and its way back move is `collection_entries` and
  // `collection_folders`, whose keys above make every surface that shows them stale.
  deck_parked_copies: [],
  // A deck's titled to-do lists (user schema v59), read by `useDeckTodoLists` under
  // `["decks", "todos", deckId]` and by the home widget under `["decks", "todos", "lists"]` — both
  // under the `["decks"]` root on purpose, so another window's tick or save reaches both.
  deck_todo_lists: DECKS,
  // A token's entries (user schema v52), read by `useDeckTokens` under `["decks", "tokens", …]`
  // exactly as `deck_tokens` beside it is — so `["decks"]` is what another window's step makes
  // stale.
  deck_token_printings: DECKS,
  deck_tokens: DECKS,
  deck_undo: DECKS,
  // A deck's name titles its group in the collection's cabinet — `mirror/watch.rs` maps it to both
  // surfaces for the same reason.
  decks: [["decks"], ["collection"]],
  device_names: [SYNC_KEY],
  error_log: [["errorLog"]],
  muted_tags: [["tags-muted"], ["tag-search"], ["tag-children"], ["tags"]],
  price_snapshots: [],
  // The Scanner's history (user schema v65), read under the one `["scanHistory"]` root by
  // `features/scanner/history/useScanHistory`. Written by the tray's Add and Archive, and by the
  // history's own rename and delete. Neither table syncs between devices.
  scan_batch_lines: [["scanHistory"]],
  scan_batches: [["scanHistory"]],
  // The home page's sticky notes, and **one key** because one query reads the whole table: the
  // list is small, every one of the four writes changes its order or its contents, and
  // `useStickyNotes` invalidates exactly this root in the window that made them. It is its own
  // root rather than a child of `["home", …]` because no other query reads `sticky_notes`.
  //
  // ⚠️ Checked against the refresh-loop rule (`multi-window.md`), which is what `collection_shares`
  // above maps to nothing for: a query whose command *writes* the table its own key reads is
  // answered by a write that makes it stale again, once a lap, for ever. `sticky_notes` reads and
  // writes nothing on the way past — the read is a plain `SELECT` — so this table maps normally.
  sticky_notes: [["stickyNotes"]],
  sync_clock: [],
  sync_devices: [SYNC_KEY],
  sync_gone: [],
  sync_group: [SYNC_KEY],
  sync_heard: [],
  sync_identity: [SYNC_KEY],
  sync_ops: [],
  sync_orphans: [],
  sync_peers: [],
  // The membership lives here (`entitlement::SUPPORTER_STATUS`), and *Connect Patreon*'s claim is
  // a press that writes it and settles three keys under `["sync"]`. The table is `WITHOUT ROWID`,
  // which the update hook never sees, so Rust marks it by hand from that command and from *Leave
  // group* (`changes::MARKED_BY_COMMAND`).
  sync_state: [SYNC_KEY],
  // A trade and its lines (user schema v63), read under the one `["trade"]` root by
  // `features/trade/useTrades`. Neither table syncs between devices.
  trade_lines: [["trade"]],
  trades: [["trade"]],
  // The Wishlist value graph's history (user schema v66): `price_snapshots`' answer, written by the
  // app's own snapshot and never by a press, so no other window has a write of it to hear.
  wish_snapshots: [],
  // Every search row and every printing draws `wishlisted` (`["cards"]`, `["card"]` — the
  // *Clear wishlist* roots), and a deck's missing plan lists the wishes each shortfall could take
  // down — *Send missing to wishlist* settles `["decks"]` for it.
  // And `["trade"]`: a line on the other side is marked when its card is on the wishlist.
  wishlist_entries: [["wishlist"], ["cards"], ["card"], ["decks"], ["trade"], ...REVIEWED],
  wishlist_folders: [["wishlist"], ...REVIEWED],
};

const BY_TABLE = new Map(Object.entries(TABLE_KEYS));

/** Whether `key` is, or sits under, one of `roots`. */
function under(roots: readonly QueryKey[], key: QueryKey): boolean {
  return roots.some((root) => root.every((part, i) => key[i] === part));
}

/** Whether `key` is, or sits under, a per-window root. */
export function isPerWindowKey(key: QueryKey): boolean {
  return under(PER_WINDOW_KEYS, key);
}

/** Every query root the `tables` make stale, once each. An unknown table maps to nothing. */
export function keysForTables(tables: readonly string[]): QueryKey[] {
  const seen = new Map<string, QueryKey>();
  for (const table of tables) {
    for (const key of BY_TABLE.get(table) ?? []) seen.set(JSON.stringify(key), key);
  }
  return [...seen.values()];
}

/**
 * The tables a pairing group keeps in step — `schema::SYNCED_TABLES`, read out of
 * `syncedTables.json`, which is `userTables.json`'s arrangement for a second list: `changes.rs`'
 * tests hold the file to the Rust constant and `crossWindow.test.ts` holds {@link TABLE_KEYS} to
 * the file, so a table added to the constant alone is red in `cargo test`, and one added to the
 * file with no entry in the map is red here.
 */
export const SYNCED_TABLES: readonly string[] = SYNCED_TABLE_NAMES;

/**
 * What a device sync that pulled something can have changed on screen — every root a synced
 * table's write reaches, and `SYNC_KEY`.
 *
 * **Read off the table map rather than listed, because the list was wrong.** It was
 * `[...OWNED_WRITE_KEYS, SYNC_KEY]`, which is what a write to `collection_entries` owes — one
 * synced table's worth, of every one `schema::SYNCED_TABLES` names. A pull that brought another device's sticky note refreshed no
 * `["stickyNotes"]`, a mute refreshed none of the four tag roots, and a copy, a wish or a deck
 * card refreshed no `["card"]` — which this comment used to call corpus data no relay op can
 * touch, while `CardDetailModal`'s holdings and every printing's `wishlisted` are filed under it.
 * Nothing rescued any of them: `db:changed` is emitted only while two windows are open
 * (`changes.rs`), and WebView2 never fires `visibilitychange`, so a refetch on focus never comes
 * either. The sticky note is where it stopped being a stale screen and became a lost edit —
 * `StickyNoteDialog` saves a whole body built from the text it was showing, which put the old
 * words back over the other device's.
 *
 * **The outermost roots only** — a key under another root in the list is dropped, so
 * `["cards", "search"]` goes under `["cards"]` and `["card", "holdings"]` under `["card"]`. Two
 * invalidations reaching one live query start its fetch twice, the second cancelling the first,
 * and **a cancelled TanStack fetch does not abort a Tauri invoke**: a search scrolled deep into
 * would read every page it holds twice (`DeckCompletionWidget`'s bridge has the measurement).
 *
 * **No predicate, where {@link refreshForTables} carries one**: `app_meta` is not a synced table,
 * so no single-writer key is under any of these roots, and no per-window key is either —
 * `crossWindow.test.ts` fences both. `["sets"]` is still absent, and for the old reason: a pull
 * writes the reader's own rows and never the corpus.
 */
export const DEVICE_SYNC_INVALIDATED: readonly QueryKey[] = outermost([
  ...keysForTables(SYNCED_TABLES),
  // Already there through `device_names`, and spelled anyway: the relay's own figures move on
  // every round trip whatever it applied, which no table map says.
  SYNC_KEY,
]);

/** `keys` without any key that sits under a shorter one among them, and each key once. */
function outermost(keys: readonly QueryKey[]): QueryKey[] {
  const kept = new Map<string, QueryKey>();
  for (const key of keys) {
    if (keys.some((root) => root.length < key.length && under([root], key))) continue;
    kept.set(JSON.stringify(key), key);
  }
  return [...kept.values()];
}

/**
 * Invalidate what another window's write made stale, sparing the per-window keys — and settle the
 * single-writer keys the one safe way: a live one untouched, an idle one dropped unless its hook
 * still holds something unsaved ({@link SINGLE_WRITER_KEYS} has why).
 *
 * `cancelRefetch: false` because the writing window hears the event too, after already refreshing
 * itself: this joins that fetch rather than cancelling and restarting it. **The cost lands in the
 * other window**: a read it already had in flight from before the commit is joined as well, and
 * can settle on pre-commit data that stays on screen until the next trigger refreshes it.
 */
export function refreshForTables(client: QueryClient, tables: readonly string[]): void {
  for (const queryKey of keysForTables(tables)) {
    void client.invalidateQueries(
      {
        queryKey,
        predicate: (query: Query) =>
          !isPerWindowKey(query.queryKey) && !under(SINGLE_WRITER_KEYS, query.queryKey),
      },
      { cancelRefetch: false },
    );
    client.removeQueries({
      queryKey,
      predicate: (query: Query) =>
        under(SINGLE_WRITER_KEYS, query.queryKey) &&
        query.getObserversCount() === 0 &&
        !hasUnsaved(client, query.queryKey),
    });
  }
}
