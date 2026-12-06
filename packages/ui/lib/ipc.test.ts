import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const listen = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));

// Read as text, not imported as a module: this pair is the only thing in the build that
// compares the hand-written mirror below with the crate it mirrors. `viewports.test.ts`
// reads `tauri.conf.json` the same way, for the same reason — Rust owns the fact and
// TypeScript only quotes it, so the quote is what can rot.
import activityRsCore from "../../../crates/grimoire-core/src/activity.rs?raw";
import activityRsDesktop from "../../../apps/desktop/src-tauri/src/activity/mod.rs?raw";
import cardRsCore from "../../../crates/grimoire-core/src/card.rs?raw";
import cardRsDesktop from "../../../apps/desktop/src-tauri/src/card/mod.rs?raw";
import changesRs from "../../../apps/desktop/src-tauri/src/changes.rs?raw";
import bulkUndoRsCore from "../../../crates/grimoire-core/src/bulk_undo.rs?raw";
import bulkUndoRsDesktop from "../../../apps/desktop/src-tauri/src/bulk_undo/mod.rs?raw";
import collectionRsCore from "../../../crates/grimoire-core/src/collection.rs?raw";
import commandsRs from "../../../crates/grimoire-core/src/commands.rs?raw";
import collectionRsDesktop from "../../../apps/desktop/src-tauri/src/collection/mod.rs?raw";
import collectionFoldersRsCore from "../../../crates/grimoire-core/src/collection_folders.rs?raw";
import collectionFoldersRsDesktop from "../../../apps/desktop/src-tauri/src/collection_folders/mod.rs?raw";
import importRsCore from "../../../crates/grimoire-core/src/import.rs?raw";
import importRsDesktop from "../../../apps/desktop/src-tauri/src/import/mod.rs?raw";
import combosRsCore from "../../../crates/grimoire-core/src/combos.rs?raw";
import combosRsDesktop from "../../../apps/desktop/src-tauri/src/combos/mod.rs?raw";
import deckRsCore from "../../../crates/grimoire-core/src/deck.rs?raw";
import deckRsDesktop from "../../../apps/desktop/src-tauri/src/deck/mod.rs?raw";
import deckpaneRsCore from "../../../crates/grimoire-core/src/deckpane.rs?raw";
import deckpaneRsDesktop from "../../../apps/desktop/src-tauri/src/deckpane/mod.rs?raw";
import decksortRsCore from "../../../crates/grimoire-core/src/decksort.rs?raw";
import decksortRsDesktop from "../../../apps/desktop/src-tauri/src/decksort/mod.rs?raw";
import deckCompletionRsCore from "../../../crates/grimoire-core/src/deck_completion.rs?raw";
import deckCompletionRsDesktop from "../../../apps/desktop/src-tauri/src/deck_completion/mod.rs?raw";
import deckMetaRsCore from "../../../crates/grimoire-core/src/deck_meta.rs?raw";
import deckMetaRsDesktop from "../../../apps/desktop/src-tauri/src/deck_meta/mod.rs?raw";
import deckMissingRsCore from "../../../crates/grimoire-core/src/deck_missing.rs?raw";
import deckMissingRsDesktop from "../../../apps/desktop/src-tauri/src/deck_missing/mod.rs?raw";
import deckNotesRsCore from "../../../crates/grimoire-core/src/deck_notes.rs?raw";
import deckNotesRsDesktop from "../../../apps/desktop/src-tauri/src/deck_notes/mod.rs?raw";
import deckPullRsCore from "../../../crates/grimoire-core/src/deck_pull.rs?raw";
import deckPullRsDesktop from "../../../apps/desktop/src-tauri/src/deck_pull/mod.rs?raw";
import deckQuickAddRsCore from "../../../crates/grimoire-core/src/deck_quick_add.rs?raw";
import deckQuickAddRsDesktop from "../../../apps/desktop/src-tauri/src/deck_quick_add/mod.rs?raw";
import deckTheoryRsCore from "../../../crates/grimoire-core/src/deck_theory.rs?raw";
import deckTheoryRsDesktop from "../../../apps/desktop/src-tauri/src/deck_theory/mod.rs?raw";
import deckTodosRsCore from "../../../crates/grimoire-core/src/deck_todos.rs?raw";
import deckTodosRsDesktop from "../../../apps/desktop/src-tauri/src/deck_todos/mod.rs?raw";
import deckTokensRsCore from "../../../crates/grimoire-core/src/deck_tokens.rs?raw";
import deckTokensRsDesktop from "../../../apps/desktop/src-tauri/src/deck_tokens/mod.rs?raw";
import desktopRs from "../../../apps/desktop/src-tauri/src/desktop.rs?raw";
// `cardFiltersRs` rather than `filtersRs`, which the scanner's own `filters.rs` already holds
// below — two files of that name in two crates, and the engine's (`grimoire-core`, where it
// moved from `src-tauri/src` on 2026-10-02) is the one `CardFilters` lives in.
import cardFiltersRs from "../../../crates/grimoire-core/src/filters.rs?raw";
import homeRsCore from "../../../crates/grimoire-core/src/home.rs?raw";
import homeRsDesktop from "../../../apps/desktop/src-tauri/src/home/mod.rs?raw";
import facetsRsCore from "../../../crates/grimoire-core/src/index/facets.rs?raw";
import facetsRsDesktop from "../../../apps/desktop/src-tauri/src/index/facets/mod.rs?raw";
import markcolorsRsCore from "../../../crates/grimoire-core/src/markcolors.rs?raw";
import markcolorsRsDesktop from "../../../apps/desktop/src-tauri/src/markcolors/mod.rs?raw";
import marketplaceFeedRsCore from "../../../crates/grimoire-core/src/marketplace_feed.rs?raw";
import marketplaceFeedRsDesktop from "../../../apps/desktop/src-tauri/src/marketplace_feed/mod.rs?raw";
import newPrintingsRsCore from "../../../crates/grimoire-core/src/new_printings.rs?raw";
import newPrintingsRsDesktop from "../../../apps/desktop/src-tauri/src/new_printings/mod.rs?raw";
import priceHistoryRsCore from "../../../crates/grimoire-core/src/price_history.rs?raw";
import priceHistoryRsDesktop from "../../../apps/desktop/src-tauri/src/price_history/mod.rs?raw";
import recentCardsRsCore from "../../../crates/grimoire-core/src/recent_cards.rs?raw";
import recentCardsRsDesktop from "../../../apps/desktop/src-tauri/src/recent_cards/mod.rs?raw";
import resetRsCore from "../../../crates/grimoire-core/src/reset.rs?raw";
import resetRsDesktop from "../../../apps/desktop/src-tauri/src/reset/mod.rs?raw";
import searchRsCore from "../../../crates/grimoire-core/src/search.rs?raw";
import searchRsDesktop from "../../../apps/desktop/src-tauri/src/search/mod.rs?raw";
import setCompletionRsCore from "../../../crates/grimoire-core/src/set_completion.rs?raw";
import setCompletionRsDesktop from "../../../apps/desktop/src-tauri/src/set_completion/mod.rs?raw";
// The share cache moved into the engine with issue #1396 (`grimoire_core::share`, so the light
// hosts refresh shares too): `ShareRow` is the core's `cache.rs` now, and the desktop's
// `commands.rs` keeps the publish commands and `ShareFieldsArg`. Joined below as `shareRs`.
import shareRsCore from "../../../crates/grimoire-core/src/share/cache.rs?raw";
import shareRsDesktop from "../../../apps/desktop/src-tauri/src/share/commands.rs?raw";
// The integrations store's two shapes (issue #1396, plan §3.3): the field policy in the projector
// that obeys it, and the panel's status beside the switch's commands.
import integrationProjectionRs from "../../../crates/grimoire-core/src/integration/projection.rs?raw";
import integrationSettingsRs from "../../../crates/grimoire-core/src/integration/settings.rs?raw";
// The local MCP server (issues #1395 and #1396, PR 1): the desktop's own module — a socket on the
// reader's computer, not the engine's, so it is in `src-tauri` alone.
import mcpRs from "../../../apps/desktop/src-tauri/src/mcp/mod.rs?raw";
import mcpShowRs from "../../../apps/desktop/src-tauri/src/mcp/show.rs?raw";
// PR 3's review list (plan `2026-10-29-integrations-intents.md` §3.5): the parked intents and the
// device's policy, beside the four commands that answer them.
import integrationReviewRs from "../../../crates/grimoire-core/src/integration/review.rs?raw";
import panelwidthRsCore from "../../../crates/grimoire-core/src/panelwidth.rs?raw";
import panelwidthRsDesktop from "../../../apps/desktop/src-tauri/src/panelwidth/mod.rs?raw";
import shelffoldsRsCore from "../../../crates/grimoire-core/src/shelffolds.rs?raw";
import shelffoldsRsDesktop from "../../../apps/desktop/src-tauri/src/shelffolds/mod.rs?raw";
import searchwidthRsCore from "../../../crates/grimoire-core/src/searchwidth.rs?raw";
import searchwidthRsDesktop from "../../../apps/desktop/src-tauri/src/searchwidth/mod.rs?raw";
import stackhideRsCore from "../../../crates/grimoire-core/src/stackhide.rs?raw";
import stackhideRsDesktop from "../../../apps/desktop/src-tauri/src/stackhide/mod.rs?raw";
// The table's shared pieces on the game board's wire (a card, a place, a seat).
import tableViewRs from "../../../crates/grimoire-play/src/view.rs?raw";
// The game board — the goldfish and the AI alike: the desktop's four commands, and the actions
// and facts of its wire.
import playtestRs from "../../../apps/desktop/src-tauri/src/playtest/mod.rs?raw";
import playtestViewRs from "../../../crates/grimoire-play/src/playtest/view.rs?raw";
// The lobby a pod drafts in and a game is played over (issue #1419): its commands, the game's
// among them, and the events a game's lobby pushes.
import draftLobbyRs from "../../../apps/desktop/src-tauri/src/draft/lobby.rs?raw";
import playtestLobbyRs from "../../../apps/desktop/src-tauri/src/playtest/lobby.rs?raw";
import startupRs from "../../../apps/desktop/src-tauri/src/startup.rs?raw";
import startviewRsCore from "../../../crates/grimoire-core/src/startview.rs?raw";
import startviewRsDesktop from "../../../apps/desktop/src-tauri/src/startview/mod.rs?raw";
import customWidgetsRsCore from "../../../crates/grimoire-core/src/custom_widgets.rs?raw";
import customWidgetsRsDesktop from "../../../apps/desktop/src-tauri/src/custom_widgets/mod.rs?raw";
import stickyNotesRsCore from "../../../crates/grimoire-core/src/sticky_notes.rs?raw";
import stickyNotesRsDesktop from "../../../apps/desktop/src-tauri/src/sticky_notes/mod.rs?raw";
import syncClientRs from "../../../crates/grimoire-core/src/sync_engine/client.rs?raw";
import syncCommandsRsCore from "../../../crates/grimoire-core/src/sync_engine/commands.rs?raw";
import syncCommandsRsDesktop from "../../../apps/desktop/src-tauri/src/sync_engine/commands/mod.rs?raw";
import syncLiveRs from "../../../crates/grimoire-core/src/sync_engine/live.rs?raw";
import tradeRsCore from "../../../crates/grimoire-core/src/trade.rs?raw";
import tradeRsDesktop from "../../../apps/desktop/src-tauri/src/trade/mod.rs?raw";
import upcomingSetsRsCore from "../../../crates/grimoire-core/src/upcoming_sets.rs?raw";
import upcomingSetsRsDesktop from "../../../apps/desktop/src-tauri/src/upcoming_sets/mod.rs?raw";
import valueHistoryRsCore from "../../../crates/grimoire-core/src/value_history.rs?raw";
import valueHistoryRsDesktop from "../../../apps/desktop/src-tauri/src/value_history/mod.rs?raw";
import wishlistFoldersRsCore from "../../../crates/grimoire-core/src/wishlist_folders.rs?raw";
import wishlistFoldersRsDesktop from "../../../apps/desktop/src-tauri/src/wishlist_folders/mod.rs?raw";
import wishlistRsCore from "../../../crates/grimoire-core/src/wishlist.rs?raw";
import wishlistRsDesktop from "../../../apps/desktop/src-tauri/src/wishlist/mod.rs?raw";
import wishlistOptimizeRsCore from "../../../crates/grimoire-core/src/wishlist_optimize.rs?raw";
import wishlistOptimizeRsDesktop from "../../../apps/desktop/src-tauri/src/wishlist_optimize/mod.rs?raw";
// The scanner's sources. The verdict's shapes are in the `card-scanner` crate rather than under
// `apps/desktop/src-tauri/src` — the session is a library with a CLI of its own, and the shapes the
// page reads are declared there (`session.rs`, and `reference.rs` for a match's) — and the app's
// own `scanner` is two files since the extraction's seventh step: the session glue, the stored
// prefs and tray in the core, the commands in `src-tauri`, joined below as `scannerRs`.
import scanHistoryRsCore from "../../../crates/grimoire-core/src/scan_history.rs?raw";
import scanHistoryRsDesktop from "../../../apps/desktop/src-tauri/src/scan_history/mod.rs?raw";
import scannerRsCore from "../../../crates/grimoire-core/src/scanner.rs?raw";
import scannerRsDesktop from "../../../apps/desktop/src-tauri/src/scanner/mod.rs?raw";
// Sending a scan to the inbox (issue #776): the engine's module, whose `Submission` the page
// fills in and whose `Submitted` it reads the reference out of.
import scannerSubmitRs from "../../../crates/grimoire-core/src/scanner_submit.rs?raw";
import sessionRs from "../../../crates/card-scanner/src/session.rs?raw";
import filtersRs from "../../../crates/card-scanner/src/filters.rs?raw";
import referenceRs from "../../../crates/card-scanner/src/reference.rs?raw";
// The finish mark (2026-10-24, brought back for the Neural scanner): the collector line's
// separator, measured on full-resolution frames — `DecisionView::finish_mark`'s type.
import finishRs from "../../../crates/card-scanner/src/finish.rs?raw";
import ipcBarrel from "./ipc.ts?raw";
import { CONDITIONS, CONDITION_NOT_SET } from "@/lib/conditions";
import { DEFAULT_SCANNER_PREFS, TRAY_ROWS } from "@/features/scanner/fixtures";
import { RUN_MAX_BYTES, RUN_MAX_FRAMES, RUN_MIN_FRAMES } from "@/features/scanner/submit/run";
import {
  SCANNER_NOT_IN_A_BROWSER_YET,
  SCANNER_OPEN_ELSEWHERE,
} from "@/features/scanner/verdictText";
import { RATE_MAX, RATE_MIN, RATE_STEP } from "@/features/trade/trade";
import { COLOR_NAMES, IS_VALUES } from "@/features/search/queryLanguage";
import {
  AUTO_BRACKET,
  ipc,
  ipcError,
  type ArtTagProgressEvent,
  type CardCombosPage,
  type CardNote,
  type ComboProgress,
  type DbChanged,
  type DeckNote,
  type DeckOp,
  type DeckTodoList,
  type DeckTodoListEntry,
  type DeckTokenRow,
  type FeedProgressEvent,
  type FolderRule,
  type McpStatus,
  type SearchShownReport,
  type OracleTagProgressEvent,
  type RelayOutcome,
  type ScannerSubmission,
  type StartupStatus,
  type SyncLiveEvent,
  type SyncProgressEvent,
  type TheorySlot,
} from "@/lib/ipc";

/**
 * **The mirror as one text: the barrel and every domain file under `./ipc/`** (issue #557).
 * `ipc.ts` was one 11,000-line file until 2026-10-11; it is now the barrel, and the interfaces and
 * wrappers every check below reads are in thirteen domain files beside the transport. Read with a
 * glob rather than one import each, so a fourteenth domain is read the day it is added — a file
 * this test did not read would be a file no fence covered. The order is the glob's; nothing below
 * depends on where in the text a declaration sits.
 */
const IPC_DOMAINS = import.meta.glob<string>("./ipc/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});
const ipcSource = [ipcBarrel, ...Object.values(IPC_DOMAINS)].join("\n");

// **A module the core extraction split in two is read as both halves** — the engine's file in
// `crates/grimoire-core` and the desktop's command wrappers, which stayed in `src-tauri` — under
// the one name every assertion below already uses.
const activityRs = activityRsCore + "\n" + activityRsDesktop;
const cardRs = cardRsCore + "\n" + cardRsDesktop;
const bulkUndoRs = bulkUndoRsCore + "\n" + bulkUndoRsDesktop;
const collectionRs = collectionRsCore + "\n" + collectionRsDesktop;
const combosRs = combosRsCore + "\n" + combosRsDesktop;
const collectionFoldersRs = collectionFoldersRsCore + "\n" + collectionFoldersRsDesktop;
const importRs = importRsCore + "\n" + importRsDesktop;
const deckRs = deckRsCore + "\n" + deckRsDesktop;
const deckpaneRs = deckpaneRsCore + "\n" + deckpaneRsDesktop;
const decksortRs = decksortRsCore + "\n" + decksortRsDesktop;
const deckCompletionRs = deckCompletionRsCore + "\n" + deckCompletionRsDesktop;
const deckMetaRs = deckMetaRsCore + "\n" + deckMetaRsDesktop;
const deckMissingRs = deckMissingRsCore + "\n" + deckMissingRsDesktop;
const deckNotesRs = deckNotesRsCore + "\n" + deckNotesRsDesktop;
const deckPullRs = deckPullRsCore + "\n" + deckPullRsDesktop;
const deckQuickAddRs = deckQuickAddRsCore + "\n" + deckQuickAddRsDesktop;
const deckTheoryRs = deckTheoryRsCore + "\n" + deckTheoryRsDesktop;
const deckTodosRs = deckTodosRsCore + "\n" + deckTodosRsDesktop;
const deckTokensRs = deckTokensRsCore + "\n" + deckTokensRsDesktop;
const facetsRs = facetsRsCore + "\n" + facetsRsDesktop;
const homeRs = homeRsCore + "\n" + homeRsDesktop;
const markcolorsRs = markcolorsRsCore + "\n" + markcolorsRsDesktop;
const marketplaceFeedRs = marketplaceFeedRsCore + "\n" + marketplaceFeedRsDesktop;
const newPrintingsRs = newPrintingsRsCore + "\n" + newPrintingsRsDesktop;
const priceHistoryRs = priceHistoryRsCore + "\n" + priceHistoryRsDesktop;
const recentCardsRs = recentCardsRsCore + "\n" + recentCardsRsDesktop;
const resetRs = resetRsCore + "\n" + resetRsDesktop;
const scannerRs = scannerRsCore + "\n" + scannerRsDesktop;
const searchRs = searchRsCore + "\n" + searchRsDesktop;
const setCompletionRs = setCompletionRsCore + "\n" + setCompletionRsDesktop;
const shareRs = shareRsCore + "\n" + shareRsDesktop;
const panelwidthRs = panelwidthRsCore + "\n" + panelwidthRsDesktop;
const shelffoldsRs = shelffoldsRsCore + "\n" + shelffoldsRsDesktop;
const stackhideRs = stackhideRsCore + "\n" + stackhideRsDesktop;
const searchwidthRs = searchwidthRsCore + "\n" + searchwidthRsDesktop;
const startviewRs = startviewRsCore + "\n" + startviewRsDesktop;
const stickyNotesRs = stickyNotesRsCore + "\n" + stickyNotesRsDesktop;
const customWidgetsRs = customWidgetsRsCore + "\n" + customWidgetsRsDesktop;
const syncCommandsRs = syncCommandsRsCore + "\n" + syncCommandsRsDesktop;
const tradeRs = tradeRsCore + "\n" + tradeRsDesktop;
const upcomingSetsRs = upcomingSetsRsCore + "\n" + upcomingSetsRsDesktop;
const valueHistoryRs = valueHistoryRsCore + "\n" + valueHistoryRsDesktop;
const wishlistFoldersRs = wishlistFoldersRsCore + "\n" + wishlistFoldersRsDesktop;
const wishlistRs = wishlistRsCore + "\n" + wishlistRsDesktop;
const wishlistOptimizeRs = wishlistOptimizeRsCore + "\n" + wishlistOptimizeRsDesktop;

beforeEach(() => {
  invoke.mockReset();
  listen.mockReset();
});

/**
 * `invoke` matches arguments *by name* against the Rust command's parameters, so a
 * wrapper that spells one of them differently fails at runtime with a deserialization
 * error and no type error anywhere. These pin the three names Rust declares:
 * `search_cards(req)`, `sync_run(force)`, `sync_status()`.
 */
describe("ipc argument names match the Rust command signatures", () => {
  it("sends a search under `req`", async () => {
    invoke.mockResolvedValue({ items: [], total: 0, totalIsCapped: false });

    const res = await ipc.searchCards({ text: "bolt", limit: 50, offset: 0 });

    expect(invoke).toHaveBeenCalledWith("search_cards", {
      req: { text: "bolt", limit: 50, offset: 0 },
    });
    expect(res).toEqual({ items: [], total: 0, totalIsCapped: false });
  });

  it("sends the throttle override under `force`", async () => {
    invoke.mockResolvedValue({ updated: false, cardCount: 7, updatedAt: null });

    await ipc.syncRun(true);

    expect(invoke).toHaveBeenCalledWith("sync_run", { force: true });
  });

  it("asks for status with no arguments", async () => {
    invoke.mockResolvedValue({
      cardCount: 1,
      lastCheckAt: null,
      bulkUpdatedAt: null,
      lastError: null,
      lastIngestSkipped: 12,
      dataDir: "d",
      syncing: false,
    });

    const res = await ipc.syncStatus();

    expect(invoke).toHaveBeenCalledWith("sync_status");
    // Pinned rather than assumed: spec §8 requires the skipped-line count reach the user,
    // and a field this side spells differently is `undefined` with no type error anywhere.
    expect(res.lastIngestSkipped).toBe(12);
  });

  it("sends the new filters under the names Rust deserializes", async () => {
    invoke.mockResolvedValue({ items: [], total: 0, totalIsCapped: false });

    await ipc.searchCards({ sets: ["lea"], manaValues: [1, 8], limit: 50, offset: 0 });

    // `search.rs` renames to camelCase, so `manaValues` — not `mana_values` — is the
    // spelling that lands in `SearchRequest.mana_values`.
    expect(invoke).toHaveBeenCalledWith("search_cards", {
      req: { sets: ["lea"], manaValues: [1, 8], limit: 50, offset: 0 },
    });

    // Same trap for `oracleId`: `#[serde(rename_all = "camelCase")]` makes a mismatch
    // silent on the Rust side too — a wrapper spelling this `oracle_id` would deserialize
    // to `None` with no error anywhere, and an unset filter returns the whole corpus rather
    // than one card's printings.
    await ipc.searchCards({ oracleId: "o1", limit: 50, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("search_cards", {
      req: { oracleId: "o1", limit: 50, offset: 0 },
    });
  });

  /**
   * Facets are a **second command over the same request shape**, which is what makes them
   * easy to get wrong here: `facet_cards(req)` spells its parameter exactly as
   * `search_cards` does, so a wrapper that reached for `search_cards` — or for a plausible
   * `facets` — is a runtime failure with no type error anywhere, and both surfaces send the
   * identical object.
   */
  it("sends a facet request under `req`, to its own command", async () => {
    invoke.mockResolvedValue({
      colors: {},
      manaValues: {},
      manaX: 0,
      formats: {},
      sets: {},
      owned: { owned: 0, missing: 0 },
      total: 0,
      ready: false,
    });

    const res = await ipc.facetCards({ text: "bolt", limit: 50, offset: 0 });

    expect(invoke).toHaveBeenCalledWith("facet_cards", {
      req: { text: "bolt", limit: 50, offset: 0 },
    });
    // `ready` is the field a cold index answers with, and it is the one a mirror that typed
    // this as a bare count map would throw away — the UI cannot tell "empty" from "not yet".
    expect(res.ready).toBe(false);
  });

  it("takes no arguments for the set list", async () => {
    invoke.mockResolvedValue([]);
    await ipc.listSets();
    expect(invoke).toHaveBeenCalledWith("list_sets");
  });

  it("sends a card id under `id`, an oracle id under `oracleId`, and both with a marketplace", async () => {
    invoke.mockResolvedValue(null);
    await ipc.cardDetail("p1", "cardkingdom");
    // The marketplace is not a formatting choice here: it decides `finishPrices` on the answer,
    // so a wrapper that dropped it would quote TCGplayer's dollars under a Card Kingdom heading
    // — the cross-marketplace fallback the whole feature refuses, and invisible from the page.
    expect(invoke).toHaveBeenCalledWith("card_detail", { id: "p1", marketplace: "cardkingdom" });

    invoke.mockResolvedValue({ items: [], total: 0 });
    const printings = await ipc.cardPrintings("o1", "manapool");
    // Tauri maps a camelCase key onto the `oracle_id` parameter; spelling it
    // `oracle_id` here would be the runtime deserialization error no type can catch.
    expect(invoke).toHaveBeenCalledWith("card_printings", {
      oracleId: "o1",
      marketplace: "manapool",
    });
    // Not a bare array: `card::list_printings` caps the page at 400 and answers
    // `PrintingsResponse`, whose `total` is the only thing that says a list was truncated.
    // A mirror typed as `Printing[]` would read `.length` as the whole story and the
    // compiler would agree with it.
    expect(printings).toEqual({ items: [], total: 0 });
  });

  /**
   * The TCGplayer product ids, whose **failure is the feature's own fallback**.
   *
   * `card_tcgplayer_ids` is what the `Open on TCGplayer` row asks before it opens an exact
   * product page, and a printing with no id is a designed answer rather than an error — so
   * `openMarketplaceForCard` treats a rejection and two `null`s alike and opens the name search
   * that row used to open unconditionally. That is the right behaviour and it is why this needs
   * pinning: a name Rust does not register rejects at runtime, the helper swallows it, and every
   * card in the app quietly goes back to a name search with nothing red and nothing logged.
   * The bug and the design read identically from the page.
   *
   * **No `marketplace`, unlike the two reads above it.** Which products exist is a fact about
   * the printing; the marketplace decides only whether this wrapper is *called*, and that
   * branch is the helper's.
   */
  it("asks for a printing's TCGplayer product ids under `id`, with no marketplace", async () => {
    invoke.mockResolvedValue({ productId: 1174, etchedProductId: null });

    const ids = await ipc.cardTcgplayerIds("p1");

    expect(invoke).toHaveBeenCalledWith("card_tcgplayer_ids", { id: "p1" });
    // **Both ends of the name, because either alone is half a fence.** The wire name *is* the
    // Rust function name, so renaming that function and its `generate_handler!` entry together
    // compiles clean, ships, and leaves this wrapper invoking a command nothing registers —
    // which is the silent fallback above. Read out of the crate rather than restated, the way
    // `finishBearing` below reads its parameter lists.
    expect(cardRs).toContain("pub async fn card_tcgplayer_ids(");
    // The argument too: `id: String` is what Tauri matches the `{ id }` above against, and a
    // parameter renamed on the Rust side is a deserialization rejection at the boundary.
    expect(cardRs).toMatch(/pub async fn card_tcgplayer_ids\([^)]*\bid: String\b/s);
    // Read the answer back rather than only the call: `TcgplayerIds` is on the `mirrors` table
    // below, so the *field* names cannot drift from the crate — but a wrapper that unwrapped,
    // renamed or defaulted them on the way through would satisfy that table and still hand the
    // helper something it reads as "no product". The DTO travels verbatim.
    expect(ids).toEqual({ productId: 1174, etchedProductId: null });
  });

  /**
   * The scanner tray's batch price read. Both ends of the name and both arguments, for the reason
   * the TCGplayer id test above gives: a wrapper invoking a command nothing registers fails
   * quietly, and a tray whose prices never arrive draws an em dash on every row.
   */
  it("asks for a pile of printings' prices under `cardIds` and `marketplace`", async () => {
    const answer = [{ cardId: "p1", finishPrices: { nonfoil: 1, foil: null, etched: null } }];
    invoke.mockResolvedValue(answer);

    expect(await ipc.printingPrices(["p1", "p2"], "cardkingdom")).toEqual(answer);
    expect(invoke).toHaveBeenCalledWith("printing_prices", {
      cardIds: ["p1", "p2"],
      marketplace: "cardkingdom",
    });
    expect(cardRs).toMatch(
      /pub async fn printing_prices\([^)]*\bcard_ids: Vec<String>,\s*marketplace: Option<String>/s,
    );
  });

  /**
   * The page size, which only the printings modal names.
   *
   * `limit` is what `card_printings` declares. A wrapper that spelled it `pageSize` — or dropped
   * it — deserializes to `None` with no error anywhere, and the modal would then filter the
   * newest 400 of Forest's 862 printings: narrowing to a set outside that page draws an empty
   * wall that reads as an answer rather than as a truncation.
   */
  it("sends a page size under `limit` when one is asked for", async () => {
    invoke.mockResolvedValue({ items: [], total: 0 });

    await ipc.cardPrintings("o1", "manapool", 1000);

    expect(invoke).toHaveBeenCalledWith("card_printings", {
      oracleId: "o1",
      marketplace: "manapool",
      limit: 1000,
    });
  });

  it("sends no page size when none is asked for, so the card pane's page is unchanged", async () => {
    invoke.mockResolvedValue({ items: [], total: 0 });

    await ipc.cardPrintings("o1", "manapool");

    expect(invoke).toHaveBeenCalledWith("card_printings", {
      oracleId: "o1",
      marketplace: "manapool",
      limit: undefined,
    });
    // Read off the call as well, because `toHaveBeenCalledWith` compares like `toEqual`: an
    // absent key and an `undefined` one are the same object to it, so the assertion above would
    // still pass if this wrapper invented a page size of its own. Absent has to reach Rust as
    // `None` for `MAX_PRINTINGS` — the pane's 400, and its cache key — to stay what it was.
    const sent = invoke.mock.calls[0][1] as { limit?: number };
    expect(sent.limit).toBeUndefined();
  });

  /**
   * The ten writes and reads Plan 3 added, in one table.
   *
   * Every one of them is a name `invoke` matches positionally-by-key against the Rust
   * command's parameters — `collection_add(entry)`, `collection_update(id, patch)`,
   * `wishlist_add(wish)` — and a wrapper that spells one of them `input` or `body` is a
   * runtime deserialization error that no type in this file would catch.
   */
  it("sends every collection write under the name its command declares", async () => {
    invoke.mockResolvedValue({ id: 1, quantity: 4, removed: false });

    await ipc.collectionAdd({ cardId: "p1", finish: "foil", quantity: 4 });
    expect(invoke).toHaveBeenCalledWith("collection_add", {
      entry: { cardId: "p1", finish: "foil", quantity: 4 },
    });

    await ipc.collectionSetQuantity(7, 0);
    expect(invoke).toHaveBeenCalledWith("collection_set_quantity", { id: 7, quantity: 0 });

    await ipc.collectionUpdate(7, { condition: "LP" });
    expect(invoke).toHaveBeenCalledWith("collection_update", { id: 7, patch: { condition: "LP" } });

    await ipc.collectionRemove(7);
    expect(invoke).toHaveBeenCalledWith("collection_remove", { id: 7 });
  });

  it("sends both collection reads under `query`", async () => {
    invoke.mockResolvedValue({ items: [], total: 0 });
    await ipc.collectionList({ sort: [{ key: "set", dir: "asc" }], limit: 100, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("collection_list", {
      query: { sort: [{ key: "set", dir: "asc" }], limit: 100, offset: 0 },
    });

    invoke.mockResolvedValue({ totalCards: 0 });
    // The header is taken over the *same* filters as the list it captions, which is why
    // both take one query shape rather than the summary taking a narrower one.
    await ipc.collectionSummary({ finishes: ["foil"], limit: 100, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("collection_summary", {
      query: { finishes: ["foil"], limit: 100, offset: 0 },
    });
  });

  /**
   * **`allocation`'s two words, on the wire.**
   *
   * This field has existed since schema v25 and had **no sender at all** until the deck builder's
   * Collection Search tab landed (2026-08-23), which is exactly why it is pinned here: the
   * TypeScript union is a fact about `ipc.ts` and nothing checks it against
   * `collection::Allocation`, whose `rename_all = "camelCase"` is what actually decides the two
   * strings. A third spelling — `"unAllocated"`, `"free"` — is a serde failure at runtime and a
   * type error nowhere, and the symptom is a list that answers the *unfiltered* question, which
   * looks like a working panel.
   *
   * Both ends, because `"all"` is genuinely sent rather than left off: it is one end of a control
   * the reader can see, and the payload says which end it is at.
   */
  it("carries the collection list's allocation, in both of its spellings", async () => {
    invoke.mockResolvedValue({ items: [], total: 0 });

    await ipc.collectionList({ allocation: "unallocated", limit: 60, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("collection_list", {
      query: { allocation: "unallocated", limit: 60, offset: 0 },
    });

    await ipc.collectionList({ allocation: "all", limit: 60, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("collection_list", {
      query: { allocation: "all", limit: 60, offset: 0 },
    });
  });

  /**
   * **The collection's price band, in the two spellings `serde(rename_all = "camelCase")` turns
   * `price_min`/`price_max` into.**
   *
   * Pinned for `allocation`'s reason and with one of its own. The field is new (2026-08-25) and
   * the deck builder's Collection Search tab is its only sender, so nothing else would notice a
   * name that does not deserialize — and a `CollectionQuery` is `#[serde(default)]`, so an
   * unrecognised key is **dropped silently** rather than refused. The symptom would be a slider
   * the reader can move over a wall that never narrows.
   *
   * Each bound alone as well as the pair, because sending one end is the ordinary case: half a
   * band is one predicate, and a caller that folded a missing end into a `0` or an `Infinity`
   * would be asking a question the reader did not.
   */
  it("carries the collection list's price band, each bound on its own", async () => {
    invoke.mockResolvedValue({ items: [], total: 0 });

    await ipc.collectionList({ priceMin: 2.5, priceMax: 40, limit: 60, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("collection_list", {
      query: { priceMin: 2.5, priceMax: 40, limit: 60, offset: 0 },
    });

    await ipc.collectionList({ priceMin: 2.5, limit: 60, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("collection_list", {
      query: { priceMin: 2.5, limit: 60, offset: 0 },
    });

    await ipc.collectionList({ priceMax: 40, limit: 60, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("collection_list", {
      query: { priceMax: 40, limit: 60, offset: 0 },
    });
  });

  /**
   * **The folder a bulk import files into, and the default that keeps every other caller
   * unchanged.**
   *
   * `commit_import` hard-coded `folder_id: None` until 2026-08-23, so ticking "Add cards to
   * collection" on a **deck** import landed the copies at the root: the deck went on reading
   * *missing* on every line, and every other deck could still claim them. The field is on the
   * wire as `folderId` — Tauri matches arguments by name and `#[serde(rename_all)]` does not
   * apply to command parameters, so `folder_id` here would deserialize to `None` and reinstate
   * exactly the bug, silently and with no type error anywhere.
   *
   * Both ends are pinned because the **absence** is a product decision of its own: a file says
   * nothing about a reader's filing, so the plain collection import must go on sending `null`.
   */
  it("carries the import's folder, and sends null when nobody names one", async () => {
    invoke.mockResolvedValue({
      added: 1,
      updated: 0,
      removed: 0,
      copies: 1,
      leftInFolders: 0,
      undoId: null,
    });
    const items = [{ cardId: "c1", quantity: 1, finish: "nonfoil" as const }];

    await ipc.collectionImportCommit(items, "add");
    expect(invoke).toHaveBeenCalledWith("collection_import_commit", {
      items,
      mode: "add",
      folderId: null,
    });

    await ipc.collectionImportCommit(items, "add", 7);
    expect(invoke).toHaveBeenCalledWith("collection_import_commit", {
      items,
      mode: "add",
      folderId: 7,
    });
  });

  it("sends every wishlist command under the name its command declares", async () => {
    invoke.mockResolvedValue({ id: 2, quantity: 1, removed: false });

    // `wish`, not `entry`: the two modules name their input differently and Tauri matches
    // by name, so the one that is copied from the other is the one that fails at runtime.
    await ipc.wishlistAdd({ oracleId: "o1", name: "Lightning Bolt", quantity: 1 });
    expect(invoke).toHaveBeenCalledWith("wishlist_add", {
      wish: { oracleId: "o1", name: "Lightning Bolt", quantity: 1 },
    });

    await ipc.wishlistSetQuantity(2, 3);
    expect(invoke).toHaveBeenCalledWith("wishlist_set_quantity", { id: 2, quantity: 3 });

    await ipc.wishlistRemove(2);
    expect(invoke).toHaveBeenCalledWith("wishlist_remove", { id: 2 });

    // The whole level in order — {@link ipc.deckFolderReorder}'s rule, one cabinet over.
    // **This cabinet's folder commands had no pins at all before this one**, which is worth
    // knowing rather than quietly fixing: `invoke` matches by name, so a typo in any of them is
    // a runtime rejection nothing in the suite can see. The three that predate this are still
    // unpinned; adding them is not this change's business, but they are not covered.
    invoke.mockResolvedValue([]);
    await ipc.wishlistFolderReorder(null, [4, 1]);
    expect(invoke).toHaveBeenCalledWith("wishlist_folder_reorder", { parentId: null, ids: [4, 1] });

    // `needsReview` rather than the `fulfilled` this carried until 2026-09-08: that field is off
    // `WishlistQuery` entirely, because the wishlist compares itself to the collection nowhere.
    // A three-state boolean is still what this pin is for — `false` is a real question and has to
    // reach the wire, where `undefined` must not.
    invoke.mockResolvedValue({ items: [], total: 0 });
    await ipc.wishlistList({ needsReview: false, limit: 100, offset: 0 });
    expect(invoke).toHaveBeenCalledWith("wishlist_list", {
      query: { needsReview: false, limit: 100, offset: 0 },
    });
  });

  /**
   * **The two folder writes that delete wishes, pinned on the day they were written** (issue
   * #471) — `wishlist_folder_clear` empties one level, `wishlist_folder_delete_with_wishes` takes
   * the whole sub-tree. They are one case because they are one pair of buttons' worth of wire and
   * share the one trap: both take a bare `id` beside `wishlist_folder_delete`'s bare `id`, so a
   * wrapper copied from the wrong line type-checks perfectly and invokes a command that deletes a
   * different amount of the reader's list.
   *
   * Both ends of each name, `card_tcgplayer_ids`' rule: the wire name *is* the Rust function
   * name, so a rename on that side alone compiles clean and leaves this wrapper invoking nothing.
   * A regex over the signature rather than `commandParams`, for the home reads' reason above — a
   * command in this crate may be spelled `pub async fn` or `#[tauri::command(async)] pub fn`.
   */
  it("sends the folder clear and the delete-with-wishes under the names their commands declare", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(wishlistFoldersRs.length, "wishlist_folders.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue(4);
    // The count travels verbatim: it is what the reader is told went, and a wrapper that
    // swallowed it would hand the page `undefined` to say.
    await expect(ipc.wishlistFolderClear(3)).resolves.toBe(4);
    expect(invoke).toHaveBeenLastCalledWith("wishlist_folder_clear", { id: 3 });

    invoke.mockResolvedValue(9);
    await expect(ipc.wishlistFolderDeleteWithWishes(3)).resolves.toBe(9);
    expect(invoke).toHaveBeenLastCalledWith("wishlist_folder_delete_with_wishes", { id: 3 });

    for (const command of ["wishlist_folder_clear", "wishlist_folder_delete_with_wishes"]) {
      expect(wishlistFoldersRs, `\`${command}\` declares no \`id\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\bid\\s*:\\s*i64\\b`, "s"),
      );
    }
  });

  /**
   * **`Recently removed`'s clear, pinned on the day it was written** (issue #506) — the
   * collection's counterpart of the wishlist drawer's clear above, and the one command in
   * `collection_folders.rs` that takes **no** argument. That absence is the trap: its neighbours
   * all take a bare `id`, so a wrapper copied from `collectionFolderDelete` would send `{ id }` to
   * a command that has no such parameter, and a Rust side that grew one would be a clear the
   * page could no longer reach. Both ends are read: the wire name, the empty parameter list, and
   * the desktop registration — an unregistered command is a wrapper invoking nothing.
   */
  it("sends the Recently removed clear with no arguments under the name its command declares", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(collectionFoldersRs.length, "collection_folders.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue(6);
    // The count travels verbatim: it is what the confirmation tells the reader went.
    await expect(ipc.collectionRemovedClear()).resolves.toBe(6);
    expect(invoke).toHaveBeenLastCalledWith("collection_removed_clear");

    expect(
      collectionFoldersRs,
      "`collection_removed_clear` takes something other than the app state",
    ).toMatch(/fn collection_removed_clear\(\s*state: tauri::State<'_, Arc<AppState>>,?\s*\)/);
    expect(desktopRs).toContain("collection_folders::collection_removed_clear,");
  });

  /**
   * **The home page's five reads, pinned on the day they were written** — `wishlist_summary`,
   * `collection_breakdown`, `wishlist_breakdown`, `deck_values` and `activity_recent`. They are
   * one case rather than five because they are one page's worth of wire, and because three of the
   * five are the same two-argument shape.
   *
   * That shape is the trap, and neither compiler can see it: `dimension` and `marketplace` are two
   * bare strings side by side, so a wrapper that swapped them type-checks perfectly, and the
   * command answers a refusal in words about a dimension nobody asked for. `activity_recent` is
   * the other one — its neighbour `deck_audit_list` takes `deckId` **first**, so a wrapper copied
   * from that line would send a deck id where a row count goes and read as an empty feed.
   *
   * The crate is read for each command's own declaration rather than trusted — `deck_folder_pane`'s
   * rule below, and by *name* rather than by type for its reason. A regex over the signature
   * rather than `commandParams`, because a read in this crate is as likely to be
   * `#[tauri::command(async)] pub fn` as `pub async fn` (`nav.rs` writes one of each, and says
   * why), and a fence that knew only one of those spellings would go red for a command that is
   * perfectly correct — which is worse than the drift, since it trains a reader to disbelieve it.
   */
  it("sends the home page's five reads under the names their commands declare", async () => {
    // A pass must never be able to mean "the crate was never read".
    for (const [name, src] of [
      ["collection.rs", collectionRs],
      ["wishlist.rs", wishlistRs],
      ["deck.rs", deckRs],
      ["activity.rs", activityRs],
    ] as const) {
      expect(src.length, `${name} was not read`).toBeGreaterThan(1_000);
    }

    invoke.mockResolvedValue({ wishes: 3, copies: 5, cost: 12.5, unpriced: 1 });
    await ipc.wishlistSummary("cardkingdom");
    expect(invoke).toHaveBeenCalledWith("wishlist_summary", { marketplace: "cardkingdom" });

    invoke.mockResolvedValue([]);
    await ipc.collectionBreakdown("rarity", "cardkingdom");
    expect(invoke).toHaveBeenCalledWith("collection_breakdown", {
      dimension: "rarity",
      marketplace: "cardkingdom",
    });

    await ipc.wishlistBreakdown("set", "manapool");
    expect(invoke).toHaveBeenCalledWith("wishlist_breakdown", {
      dimension: "set",
      marketplace: "manapool",
    });

    await ipc.deckValues("manapool");
    expect(invoke).toHaveBeenCalledWith("deck_values", { marketplace: "manapool" });

    await ipc.activityRecent(50);
    expect(invoke).toHaveBeenCalledWith("activity_recent", { limit: 50 });

    const declares = (src: string, command: string, param: string) =>
      expect(src, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );

    declares(wishlistRs, "wishlist_summary", "marketplace");
    declares(collectionRs, "collection_breakdown", "dimension");
    declares(collectionRs, "collection_breakdown", "marketplace");
    declares(wishlistRs, "wishlist_breakdown", "dimension");
    declares(wishlistRs, "wishlist_breakdown", "marketplace");
    declares(deckRs, "deck_values", "marketplace");
    declares(activityRs, "activity_recent", "limit");
  });

  /**
   * **The Shelves wall's four commands, pinned on the day they were written.** Two counts that
   * take a whole query under `query`, like `collection_list` beside them, and the folds pair —
   * whose `changes` carries `null` for "take the override off", which a wrapper that dropped nulls
   * on the way through would turn into a fold that can never be undone.
   *
   * The crate is read for each declaration and each registration rather than trusted — an
   * unregistered command is a wrapper invoking nothing, and the wire name *is* the Rust name.
   */
  it("sends the shelf counts and the shelf folds under the names their commands declare", async () => {
    // A pass must never be able to mean "the crate was never read".
    for (const [name, src] of [
      ["collection.rs", collectionRs],
      ["wishlist.rs", wishlistRs],
      ["shelffolds.rs", shelffoldsRs],
    ] as const) {
      expect(src.length, `${name} was not read`).toBeGreaterThan(1_000);
    }

    invoke.mockResolvedValue([]);
    await ipc.collectionShelfCounts({ shelves: [0, 12], limit: 0, offset: 0 });
    expect(invoke).toHaveBeenLastCalledWith("collection_shelf_counts", {
      query: { shelves: [0, 12], limit: 0, offset: 0 },
    });
    await ipc.wishlistShelfCounts({ shelves: [3], text: "bolt", limit: 0, offset: 0 });
    expect(invoke).toHaveBeenLastCalledWith("wishlist_shelf_counts", {
      query: { shelves: [3], text: "bolt", limit: 0, offset: 0 },
    });

    // `shelves` rides the two list reads too, verbatim and in order.
    invoke.mockResolvedValue({ items: [], total: 0 });
    await ipc.collectionList({ shelves: [12, 0], limit: 100, offset: 0 });
    expect(invoke).toHaveBeenLastCalledWith("collection_list", {
      query: { shelves: [12, 0], limit: 100, offset: 0 },
    });
    await ipc.wishlistList({ shelves: [0, 7], limit: 100, offset: 0 });
    expect(invoke).toHaveBeenLastCalledWith("wishlist_list", {
      query: { shelves: [0, 7], limit: 100, offset: 0 },
    });

    invoke.mockResolvedValue({ collection: { "12": true }, wishlist: {} });
    await expect(ipc.shelfFolds()).resolves.toEqual({ collection: { "12": true }, wishlist: {} });
    expect(invoke).toHaveBeenLastCalledWith("shelf_folds");

    invoke.mockResolvedValue(undefined);
    await ipc.setShelfFolds("wishlist", { "7": true, "9": null });
    expect(invoke).toHaveBeenLastCalledWith("set_shelf_folds", {
      page: "wishlist",
      changes: { "7": true, "9": null },
    });

    const declares = (src: string, command: string, param: string) =>
      expect(src, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );
    declares(collectionRs, "collection_shelf_counts", "query");
    declares(wishlistRs, "wishlist_shelf_counts", "query");
    declares(shelffoldsRs, "set_shelf_folds", "page");
    declares(shelffoldsRs, "set_shelf_folds", "changes");
    expect(shelffoldsRs, "`shelf_folds` takes something other than the app state").toMatch(
      /fn shelf_folds\(\s*state: tauri::State<'_, Arc<AppState>>,?\s*\)/,
    );
    for (const registered of [
      "collection::collection_shelf_counts,",
      "wishlist::wishlist_shelf_counts,",
      "shelffolds::shelf_folds,",
      "shelffolds::set_shelf_folds,",
    ]) {
      expect(desktopRs).toContain(registered);
    }
  });

  /**
   * The hidden stacks (issue #618) — the deck's id rides both commands, and the write names the
   * pile and the state. Tauri maps each camelCase key onto its snake_case parameter, so the Rust
   * parameter names are read rather than trusted.
   */
  /**
   * The docked panels' widths — `searchOpen`'s pair with a number where the `boolean` is. The
   * section and the width ride by name, so the Rust parameter names are read rather than trusted,
   * and the bounds the wrapper's doc quotes are `panelwidth.rs`'s own.
   */
  it("sends the panel widths under the names their commands declare", async () => {
    expect(panelwidthRs.length, "panelwidth.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue({ tags: 320 });
    await expect(ipc.panelWidth()).resolves.toEqual({ tags: 320 });
    expect(invoke).toHaveBeenLastCalledWith("panel_width");

    invoke.mockResolvedValue(undefined);
    await ipc.setPanelWidth("tags", 300);
    expect(invoke).toHaveBeenLastCalledWith("set_panel_width", { section: "tags", width: 300 });

    expect(panelwidthRs).toMatch(
      /fn panel_width\(\s*state: tauri::State<'_, Arc<AppState>>,?\s*\)/,
    );
    expect(panelwidthRs).toMatch(/fn set_panel_width\([^)]*\bsection\s*:\s*String/s);
    expect(panelwidthRs).toMatch(/fn set_panel_width\([^)]*\bwidth\s*:\s*u32/s);
    expect(panelwidthRs).toContain("pub const MIN_PANEL_WIDTH: u32 = 80;");
    expect(panelwidthRs).toContain("pub const MAX_PANEL_WIDTH: u32 = 4000;");
    for (const registered of ["panelwidth::panel_width,", "panelwidth::set_panel_width,"]) {
      expect(desktopRs).toContain(registered);
    }
  });

  it("sends the hidden stacks under the names their commands declare", async () => {
    expect(stackhideRs.length, "stackhide.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue([9, 12]);
    await expect(ipc.hiddenStacks(4)).resolves.toEqual([9, 12]);
    expect(invoke).toHaveBeenLastCalledWith("hidden_stacks", { deckId: 4 });

    invoke.mockResolvedValue(undefined);
    await ipc.setStackHidden(4, 12, true);
    expect(invoke).toHaveBeenLastCalledWith("set_stack_hidden", {
      deckId: 4,
      categoryId: 12,
      hidden: true,
    });

    const declares = (command: string, param: string) =>
      expect(stackhideRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );
    declares("hidden_stacks", "deck_id");
    declares("set_stack_hidden", "deck_id");
    declares("set_stack_hidden", "category_id");
    declares("set_stack_hidden", "hidden");
    for (const registered of ["stackhide::hidden_stacks,", "stackhide::set_stack_hidden,"]) {
      expect(desktopRs).toContain(registered);
    }
  });

  /**
   * The variants of a Rust enum tagged `type`, each with its fields, as serde spells them once
   * `rename_all` and `rename_all_fields` have made them camelCase: `"move id to"`.
   */
  const rustVariants = (source: string, name: string): string[] => {
    const body = source.slice(source.indexOf(`pub enum ${name} {`));
    const block = body.slice(0, body.indexOf("\n}\n"));
    return [...block.matchAll(/^ {4}([A-Z][A-Za-z0-9]*)(?: \{([^}]*)\})?,?$/gm)].map((m) => {
      const tag = m[1][0].toLowerCase() + m[1].slice(1);
      const fields = [...(m[2] ?? "").matchAll(/(\w+):/g)].map((f) =>
        f[1].replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
      );
      return [tag, ...fields].join(" ");
    });
  };
  /** The same for a TypeScript union of `{ type: "…"; … }` objects. */
  const tsVariants = (name: string): string[] => {
    const src = ipcSource.slice(ipcSource.indexOf(`export type ${name} =`));
    // The union ends at the first `;` that ends a line of its own: a member Prettier spread over
    // lines has `;` at the end of its indented field lines too.
    const block = src.slice(0, src.search(/;\n(?![ \t])/));
    // `\s*`: Prettier puts a long member on lines of its own (`| {\n  type: "dealt"; …`).
    return [...block.matchAll(/\{\s*type: "(\w+)"([^}]*)\}/g)].map((m) => {
      const fields = [...m[2].matchAll(/(\w+):/g)].map((f) => f[1]);
      return [m[1], ...fields].join(" ");
    });
  };

  /**
   * The game board's four commands — the goldfish's game and the AI's alike, since goldfishing is
   * a playtest against an opponent that does nothing, and `playtest_support`, what the engine
   * plays of a deck. `playtest_act` carries one `PlaytestAction`, a Rust enum tagged `type` with
   * camelCase variants and fields, so each variant and field this side can send, and each fact it
   * reads back, is read out of `playtest/view.rs` rather than trusted.
   */
  it("sends the playtest board's commands under the names their commands declare", async () => {
    expect(playtestRs.length, "playtest/mod.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue({});
    // A four-player game's three opponents, each a deck and its list (issue #994); a duel's one.
    const opponents = [
      { deckId: 9, variant: "theory" },
      { deckId: 9, variant: "live" },
      { deckId: 11, variant: "live" },
    ];
    await ipc.playtestStart(21, 4, "live", opponents, "hard", 99);
    expect(invoke).toHaveBeenLastCalledWith("playtest_start", {
      game: 21,
      deckId: 4,
      variant: "live",
      opponents,
      difficulty: "hard",
      seed: 99,
      first: "random",
    });
    // No opponents is the goldfish: the same command, an empty list.
    await ipc.playtestStart(22, 4, "theory", [], "medium", 7, "draw");
    expect(invoke).toHaveBeenLastCalledWith("playtest_start", {
      game: 22,
      deckId: 4,
      variant: "theory",
      opponents: [],
      difficulty: "medium",
      seed: 7,
      first: "draw",
    });
    await ipc.playtestAct(22, { type: "setSandbox", on: true });
    expect(invoke).toHaveBeenLastCalledWith("playtest_act", {
      game: 22,
      action: { type: "setSandbox", on: true },
    });
    await ipc.playtestAct(22, { type: "block", blocks: [{ blocker: 3, attacker: 8 }] });
    expect(invoke).toHaveBeenLastCalledWith("playtest_act", {
      game: 22,
      action: { type: "block", blocks: [{ blocker: 3, attacker: 8 }] },
    });
    invoke.mockResolvedValue(undefined);
    await ipc.playtestEnd(22);
    expect(invoke).toHaveBeenLastCalledWith("playtest_end", { game: 22 });
    invoke.mockResolvedValue({ cards: 0, unsupported: [] });
    await ipc.playtestSupport(9, "theory");
    expect(invoke).toHaveBeenLastCalledWith("playtest_support", { deckId: 9, variant: "theory" });

    const declares = (command: string, param: string) =>
      expect(playtestRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );
    for (const param of [
      "game",
      "deck_id",
      "variant",
      "opponents",
      "difficulty",
      "seed",
      "first",
    ]) {
      declares("playtest_start", param);
    }
    declares("playtest_act", "game");
    declares("playtest_act", "action");
    declares("playtest_end", "game");
    declares("playtest_support", "deck_id");
    declares("playtest_support", "variant");
    for (const registered of [
      "playtest::playtest_start,",
      "playtest::playtest_act,",
      "playtest::playtest_end,",
      "playtest::playtest_support,",
    ]) {
      expect(desktopRs).toContain(registered);
    }
    // The goldfish board's own commands are gone: its game is this one.
    expect(desktopRs).not.toContain("goldfish::");

    const variants = (name: string) => rustVariants(playtestViewRs, name);
    expect(variants("PlaytestAction").length, "the actions were not read").toBeGreaterThan(15);
    expect(variants("PlaytestHappened").length, "the facts were not read").toBeGreaterThan(15);
    expect(tsVariants("PlaytestAction")).toEqual(variants("PlaytestAction"));
    expect(tsVariants("PlaytestHappened")).toEqual(variants("PlaytestHappened"));
    // The string unions: each is a Rust enum of unit variants, camelCased.
    for (const name of [
      "PlaytestStage",
      "PlaytestPhase",
      "PlaytestPickPurpose",
      "PlaytestStopStep",
      "PlaytestPlayer",
      "PlaytestFirst",
      "PlaytestDesignation",
      "PlaytestDayNight",
      "PlaytestRemoval",
      "PlaytestPlayerCounter",
      "PlaytestClash",
      "Difficulty",
    ]) {
      const ts = name === "Difficulty" ? "PlaytestDifficulty" : name;
      const union = ipcSource.slice(ipcSource.indexOf(`export type ${ts} =`));
      const words = [...union.slice(0, union.indexOf(";\n")).matchAll(/"(\w+)"/g)].map((m) => m[1]);
      expect(words, name).toEqual(variants(name));
    }
    // The table's string unions, `view.rs`' unit enums under a `Game` name.
    for (const [ts, rust] of [
      ["GameLane", "Lane"],
      ["GamePlace", "Place"],
      ["GameSeat", "Seat"],
      ["GameEffectKind", "EffectKind"],
      ["GameManaKind", "ManaKind"],
      ["GameCardMark", "CardMark"],
    ]) {
      const union = ipcSource.slice(ipcSource.indexOf(`export type ${ts} =`));
      const words = [...union.slice(0, union.indexOf(";\n")).matchAll(/"(\w+)"/g)].map((m) => m[1]);
      expect(words, ts).toEqual(rustVariants(tableViewRs, rust));
    }
  });

  /**
   * A game over a lobby (issue #1419): the lobby is created for its kind, a guest sends its deck
   * and its actions, and the host deals from seats. The commands are the draft lobby's file's;
   * the events are emitted under the names `ipc.ts` listens on.
   */
  it("sends a lobby game's commands under the names their commands declare", async () => {
    expect(draftLobbyRs.length, "draft/lobby.rs was not read").toBeGreaterThan(1_000);
    expect(playtestLobbyRs.length, "playtest/lobby.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue({});
    await ipc.lobbyCreate("Ada", "game");
    expect(invoke).toHaveBeenLastCalledWith("lobby_create", { name: "Ada", kind: "game" });
    invoke.mockResolvedValue("Mono Red");
    await ipc.lobbyDeck(4, "theory");
    expect(invoke).toHaveBeenLastCalledWith("lobby_deck", { deckId: 4, variant: "theory" });
    invoke.mockResolvedValue(undefined);
    await ipc.lobbyAct({ type: "pass" });
    expect(invoke).toHaveBeenLastCalledWith("lobby_act", { action: { type: "pass" } });
    const seats = [
      { peer: "p1", deckId: null, variant: null },
      { peer: null, deckId: 9, variant: "live" as const },
    ];
    invoke.mockResolvedValue({});
    await ipc.lobbyGameStart(21, 4, "live", seats, "hard", 99);
    expect(invoke).toHaveBeenLastCalledWith("lobby_game_start", {
      game: 21,
      deckId: 4,
      variant: "live",
      seats,
      difficulty: "hard",
      seed: 99,
    });

    const declares = (command: string, param: string) =>
      expect(draftLobbyRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );
    declares("lobby_create", "name");
    declares("lobby_create", "kind");
    declares("lobby_deck", "deck_id");
    declares("lobby_deck", "variant");
    declares("lobby_act", "action");
    for (const param of ["game", "deck_id", "variant", "seats", "difficulty", "seed"]) {
      declares("lobby_game_start", param);
    }
    for (const registered of [
      "draft::lobby::lobby_create,",
      "draft::lobby::lobby_deck,",
      "draft::lobby::lobby_act,",
      "draft::lobby::lobby_game_start,",
    ]) {
      expect(desktopRs).toContain(registered);
    }
    // The events `onLobbyGame`, `onLobbyRefused` and `onPlaytestStep` listen on.
    expect(draftLobbyRs).toContain('emit("lobby:game"');
    expect(draftLobbyRs).toContain('emit("lobby:refused"');
    expect(playtestLobbyRs).toContain('emit("playtest:step"');
  });

  /**
   * A trade over a lobby: the lobby is created and joined with the reader's own copy of the
   * trade, and the offer and the acceptance are the draft lobby's file's two trade commands.
   */
  it("sends a trade lobby's commands under the names their commands declare", async () => {
    invoke.mockResolvedValue({});
    await ipc.lobbyCreate("Ada", "trade", 7);
    expect(invoke).toHaveBeenLastCalledWith("lobby_create", {
      name: "Ada",
      kind: "trade",
      trade: 7,
    });
    await ipc.lobbyJoin("K7QX2M", "Bo", 8);
    expect(invoke).toHaveBeenLastCalledWith("lobby_join", { code: "K7QX2M", name: "Bo", trade: 8 });
    await ipc.lobbyJoin("K7QX2M", "Bo");
    expect(invoke).toHaveBeenLastCalledWith("lobby_join", { code: "K7QX2M", name: "Bo" });
    invoke.mockResolvedValue(undefined);
    await ipc.lobbyTradeOffer();
    expect(invoke).toHaveBeenLastCalledWith("lobby_trade_offer");
    await ipc.lobbyTradeAccept(3, true);
    expect(invoke).toHaveBeenLastCalledWith("lobby_trade_accept", { rev: 3, accept: true });

    const declares = (command: string, param: string) =>
      expect(draftLobbyRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );
    declares("lobby_create", "trade");
    declares("lobby_join", "code");
    declares("lobby_join", "name");
    declares("lobby_join", "trade");
    declares("lobby_trade_accept", "rev");
    declares("lobby_trade_accept", "accept");
    for (const registered of [
      "draft::lobby::lobby_join,",
      "draft::lobby::lobby_trade_offer,",
      "draft::lobby::lobby_trade_accept,",
    ]) {
      expect(desktopRs).toContain(registered);
    }
  });

  /**
   * The deck search column's width (issue #932) — the deck's id rides both commands, and the
   * write names the width. Read from the Rust source rather than trusted, like the hidden stacks.
   */
  it("sends the deck search width under the names its commands declare", async () => {
    expect(searchwidthRs.length, "searchwidth.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue(512);
    await expect(ipc.deckSearchWidth(4)).resolves.toBe(512);
    expect(invoke).toHaveBeenLastCalledWith("deck_search_width", { deckId: 4 });

    invoke.mockResolvedValue(undefined);
    await ipc.setDeckSearchWidth(4, 512);
    expect(invoke).toHaveBeenLastCalledWith("set_deck_search_width", { deckId: 4, width: 512 });

    const declares = (command: string, param: string) =>
      expect(searchwidthRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );
    declares("deck_search_width", "deck_id");
    declares("set_deck_search_width", "deck_id");
    declares("set_deck_search_width", "width");
    for (const registered of [
      "searchwidth::deck_search_width,",
      "searchwidth::set_deck_search_width,",
    ]) {
      expect(desktopRs).toContain(registered);
    }
  });

  it("sends a prefetch batch under `cardIds` and `variant`", async () => {
    invoke.mockResolvedValue(undefined);

    await ipc.prefetchImages(["p1", "p2"], "grid");

    // `prefetch_images(card_ids, variant)` — Tauri maps the camelCase key onto
    // `card_ids`, and `variant` is parsed by `Variant::parse`, which rejects anything
    // outside the four WEBP names with an error rather than silently prefetching nothing.
    expect(invoke).toHaveBeenCalledWith("prefetch_images", {
      cardIds: ["p1", "p2"],
      variant: "grid",
    });
  });

  /**
   * The four deck **reads**.
   *
   * `format_specs_list` and `deck_last_format` are the odd ones out and are pinned for it: each
   * takes only the managed state, so an argument object here would be a deserialization error
   * rather than a type error — `prewarm_collection`'s trap, in the module that added ten
   * commands beside it.
   */
  it("sends every deck read under the name its command declares", async () => {
    invoke.mockResolvedValue([]);
    await ipc.deckList();
    expect(invoke).toHaveBeenCalledWith("deck_list");

    invoke.mockResolvedValue(null);
    // The variant is a parameter of the command and not a filter this side applies: it scopes
    // the **cards** and nothing else, so a mirror that dropped it would not read the live deck
    // by luck — Tauri refuses a call whose parameters it cannot fill. The marketplace is the
    // same shape of fact one step over: it prices every card and every category heading in the
    // answer, so a call that dropped it would read a deck quoted at somebody else's prices.
    await ipc.deckGet(3, "live", "cardkingdom");
    expect(invoke).toHaveBeenCalledWith("deck_get", {
      id: 3,
      variant: "live",
      marketplace: "cardkingdom",
    });

    invoke.mockResolvedValue([]);
    await ipc.formatSpecs();
    expect(invoke).toHaveBeenCalledWith("format_specs_list");

    // No assertion on what comes back. The mirror is `invoke(...) as Promise<string | null>`
    // and does nothing to the answer, so reading back a value this line just mocked would test
    // the mock. What can really drift is the name and the arity — the two things below.
    invoke.mockResolvedValue("commander");
    await ipc.deckLastFormat();
    expect(invoke).toHaveBeenCalledWith("deck_last_format");
  });

  /**
   * The gallery overview's two reads, and the pair that remembers the wall's order.
   *
   * **`set_deck_sort`'s parameter is the one this test exists for.** It is `sort` and not
   * `value`, and there is nothing in either build that would say so: `invoke` fills a command's
   * parameters **by name**, so a wrapper sending `{ value }` is a runtime rejection with a green
   * TypeScript build on one side and a green `cargo test` on the other — the picker would look
   * like it worked all session and open on the default order at the next launch, which is a bug
   * report about *persistence* pointing at a spelling. The crate is read for the word rather
   * than trusted, `deck_played_keys`' rule one test down.
   *
   * `deck_pip_costs` takes **no arguments at all**, which is the opposite trap and the one
   * `prewarm_collection` shipped: a command that takes only the managed state is a
   * deserialization error when an argument object arrives, not a type error. `deck_bracket_reads`
   * is the only one of the four with a payload, and `deck_ids` reaches the wire camelCased —
   * `deckIds` here and `deck_ids: Vec<i64>` there are one name and have to agree.
   *
   * The ids go in and come back **in request order** (`bracket_reads` pushes one entry per id
   * rather than grouping), so a caller may zip the answer against what it sent; a re-ordering
   * mirror would hand every deck its neighbour's bracket.
   */
  it("asks the gallery's overview reads and the remembered sort under the names the crate declares", async () => {
    // Not `toContain` on the sources alone: a pass has to mean "the crate spells it", never
    // "the crate was never read".
    expect(deckRs.length).toBeGreaterThan(1_000);
    expect(decksortRs.length).toBeGreaterThan(500);

    invoke.mockResolvedValue([]);
    await ipc.deckPipCosts();
    expect(invoke).toHaveBeenCalledWith("deck_pip_costs");
    expect(deckRs).toContain("pub async fn deck_pip_costs(");

    // The home page's Deck colors read, `deck_pip_costs`' shape: no arguments at all.
    await ipc.deckCommanderIdentities();
    expect(invoke).toHaveBeenCalledWith("deck_commander_identities");
    expect(deckRs).toContain("pub async fn deck_commander_identities(");

    await ipc.deckBracketReads([4, 2]);
    expect(invoke).toHaveBeenCalledWith("deck_bracket_reads", { deckIds: [4, 2] });
    expect(deckRs).toContain("pub async fn deck_bracket_reads(");
    expect(deckRs).toContain("deck_ids: Vec<i64>");

    invoke.mockResolvedValue("name:asc");
    await ipc.deckSort();
    expect(invoke).toHaveBeenCalledWith("deck_sort");
    expect(decksortRs).toContain("pub fn deck_sort(");

    invoke.mockResolvedValue(undefined);
    await ipc.setDeckSort("colors:asc");
    expect(invoke).toHaveBeenCalledWith("set_deck_sort", { sort: "colors:asc" });
    expect(decksortRs).toContain("sort: String,");
  });

  /**
   * The mark colours — and the one `app_meta` write where a misspelled argument is **destructive
   * rather than refused**.
   *
   * `set_mark_color(mark: String, color: Option<String>)`, and Tauri fills a missing `Option`
   * argument with `None`. So the two halves fail in opposite directions: a wrapper that spelled
   * `mark` wrong is a parameter Tauri cannot fill and a clean rejection, while one that spelled
   * `color` wrong — `colour`, `value`, `hex` — is accepted, arrives as `None`, and `None` here
   * **deletes the entry**. Every colour the reader picked would read back as unset at the next
   * launch, with a green build on both sides and a write that reported success. That asymmetry is
   * the whole reason this case exists, and it is why the crate is read for both words rather than
   * trusted.
   *
   * `mark_colors` takes **no arguments at all** — `prewarm_collection`'s trap, where an argument
   * object sent to a command that declares only the managed state is a deserialization error and
   * not a type error.
   */
  it("sends both mark-colour commands under the names `markcolors.rs` declares", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(markcolorsRs.length).toBeGreaterThan(1_000);

    const stored = { theoryExact: "#56bd78", theoryName: "#0e68ab" };
    invoke.mockResolvedValue(stored);
    const colors = await ipc.markColors();
    expect(invoke).toHaveBeenCalledWith("mark_colors");
    expect(colors).toEqual(stored);
    expect(markcolorsRs).toContain("pub fn mark_colors(");

    invoke.mockResolvedValue(undefined);
    await ipc.setMarkColor("theoryExact", "#56BD78");
    // `mark` and `color`, not `key` and `value` — and the uppercase goes over the wire as typed,
    // because the folding is the far end's (`to_ascii_lowercase`) and a mirror that folded here
    // would be a second opinion about a rule the crate already owns.
    expect(invoke).toHaveBeenCalledWith("set_mark_color", {
      mark: "theoryExact",
      color: "#56BD78",
    });
    expect(markcolorsRs).toContain("mark: String,");
    expect(markcolorsRs).toContain("color: Option<String>,");

    // **Reset**, and it is `null` on the wire rather than an omitted key. Both reach Rust as
    // `None` and both clear the row, so this pins the mirror's *signature* — `string | null`,
    // which is what lets the panel's Reset button say what it means — rather than a difference
    // the backend can see.
    await ipc.setMarkColor("theoryExact", null);
    expect(invoke).toHaveBeenCalledWith("set_mark_color", { mark: "theoryExact", color: null });
    // The clearing arm is the crate's, not an inference from the signature.
    expect(markcolorsRs).toContain("colors.remove(mark);");
  });

  /**
   * The two reads a **collection-folder filing rule** is answered from — one deck's played
   * cards, and the decks that play a given set.
   *
   * **They are one question asked from both ends, so they are the shape a copy-paste gets
   * wrong**: `deck_played_keys` takes a `deckId` and answers card keys, `deck_ids_playing`
   * takes card keys and answers deck ids. Both parameters are single-word and neither is
   * `id` — so a wrapper that reached for `id`, or that sent `cardIds` for `keys` because that
   * is what the array holds elsewhere in this file, is a parameter Tauri cannot fill and a
   * runtime rejection with no type error anywhere. And a swap between the two commands
   * type-checks on neither side while both answer an array.
   *
   * **The crate is read for the wire names**, `deck_category_clear`'s argument above: nothing
   * else in this build compares the two sides, and a name Rust does not register is a menu
   * whose rows all grey for a reason nothing on screen explains.
   *
   * The answers are read back because the mirrors are typed rather than inert — `string[]` one
   * way and `number[]` the other, and a mirror that had them the wrong way round would hand a
   * consumer a `Set` of card keys to test deck ids against, which matches nothing and looks
   * exactly like a deck that plays nothing.
   */
  it("asks both play reads under the names their commands declare, and the crate declares them", async () => {
    // Not `toContain` on the source alone: a pass has to mean "the crate spells it", never
    // "the crate was never read".
    expect(deckRs.length).toBeGreaterThan(1_000);
    expect(deckRs).toContain("fn deck_played_keys(");
    expect(deckRs).toContain("fn deck_ids_playing(");

    // `deckId`, not `id` — the four `deck_update`-family writes above take `id`, and this is a
    // read in the other family. Camel-cased on the wire, because `deck.rs` renames.
    invoke.mockResolvedValue(["o1", "o2"]);
    expect(await ipc.deckPlayedKeys(4)).toEqual(["o1", "o2"]);
    expect(invoke).toHaveBeenCalledWith("deck_played_keys", { deckId: 4 });

    // `keys`, and the array is passed through untouched: sorting and deduping are the caller's
    // (`useDecksPlaying` does both), so a mirror that quietly reordered here would make the
    // hook's own guarantee unfalsifiable.
    invoke.mockResolvedValue([7, 9]);
    expect(await ipc.deckIdsPlaying(["o1", "o2"])).toEqual([7, 9]);
    expect(invoke).toHaveBeenCalledWith("deck_ids_playing", { keys: ["o1", "o2"] });

    // The empty set still travels as an explicit key rather than being dropped: Tauri fills
    // parameters by name and an absent one is a refusal, not a default — and the backend's
    // answer to no keys is `[]`, never every deck.
    invoke.mockResolvedValue([]);
    expect(await ipc.deckIdsPlaying([])).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("deck_ids_playing", { keys: [] });
  });

  /**
   * The four writes over a whole deck. `deck`, not `input` or `entry`: three modules now
   * name their one-object payload differently (`entry`, `wish`, `deck`) and Tauri matches
   * by name, so the one copied from another is the one that fails at runtime.
   */
  it("sends every deck write under the name its command declares", async () => {
    invoke.mockResolvedValue({ id: 4 });

    await ipc.deckCreate({ name: "Burn", formatKey: "modern" });
    expect(invoke).toHaveBeenCalledWith("deck_create", {
      deck: { name: "Burn", formatKey: "modern" },
    });

    // A create carries the **whole deck** now, so every field is pinned by name. Nothing
    // type-checks this mirror against `deck::DeckInput`, and serde fills a field it cannot
    // find with that field's default — so a key misspelled here is not a type error, it is a
    // deck quietly born without its blurb.
    //
    // The bare call above is the other half of the pin: an omitted `folderId` travels as
    // omitted, and on an INSERT that *is* the top level — unlike `DeckPatch.folderId`, where
    // a missing value means "leave it" and only `deck_set_folder` reaches the root.
    //
    // ⚠️ **This literal is the _whole_ fence on `DeckInput`'s field list.** `DeckRow` is on the
    // mirror table further down and `DeckInput` is on neither table, so nothing else in this
    // build compares it with `deck::DeckInput`. That is why `notes` — the v8 column, dropped at
    // schema v43 with the rest of the single-notes model — was deleted from *here* in the same
    // commit as from `ipc.ts`: a field left standing in this object would have gone on being
    // sent to a command that no longer names it, and Tauri drops a payload field a command does
    // not declare, silently. A note is `ipc.deckNoteCreate` now, after the deck exists.
    await ipc.deckCreate({
      name: "Rakdos Sacrifice",
      formatKey: "commander",
      description: "Aristocrats, but rude",
      coverCardId: "p1",
      folderId: 3,
      theoryEnabled: true,
    });
    expect(invoke).toHaveBeenCalledWith("deck_create", {
      deck: {
        name: "Rakdos Sacrifice",
        formatKey: "commander",
        description: "Aristocrats, but rude",
        coverCardId: "p1",
        folderId: 3,
        theoryEnabled: true,
      },
    });

    // The third deck kind, born virtual — `decks.virtual_only`, schema v40. Pinned here for
    // the reason the whole case exists: serde fills a field it cannot find with that field's
    // default, so `virtualOnly` misspelt is not a type error but a deck born tracking a
    // collection the reader said it should not.
    await ipc.deckCreate({ name: "Arena Standard", formatKey: "standard", virtualOnly: true });
    expect(invoke).toHaveBeenCalledWith("deck_create", {
      deck: { name: "Arena Standard", formatKey: "standard", virtualOnly: true },
    });

    await ipc.deckUpdate(4, { archived: true });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { archived: true } });

    // **Both kind columns on one patch, and that is the shape rather than an accident.**
    // `deckKindPatch` in `features/decks/deckKind.ts` always names the pair, because naming
    // only the column that changed would leave the other standing and spell the one
    // combination — theory *and* virtual — that neither side allows. Rust writes the pair
    // defensively as well; this pins that the near side sends it that way in the first place.
    await ipc.deckUpdate(4, { theoryEnabled: false, virtualOnly: true });
    expect(invoke).toHaveBeenCalledWith("deck_update", {
      id: 4,
      patch: { theoryEnabled: false, virtualOnly: true },
    });

    // **The third disclosure rides the ordinary patch**, `decks.notes_open` at schema v43, and
    // it is pinned here for the reason `DeckInput`'s literal above is — `DeckPatch` stood on
    // neither mirror table until user schema v51, so this object was the whole of what compared
    // it with `deck::DeckPatch`; the plain-mirror table below carries it now, and these literals
    // stay as the pin on what reaches the wire rather than on the declaration. The
    // failure is the quiet kind — Tauri drops a payload field a command does not declare, so a
    // misspelt key is a band that closes itself on every reload with nothing red anywhere, which
    // is indistinguishable from a reader who never opened it.
    //
    // ⚠️ **Opening the band is not writing a note.** This patch carries a boolean about a
    // disclosure; the notes themselves are rows, written by the eight `deckNote*` commands
    // pinned further down. The v8 `notes` field that used to be spellable here is gone with the
    // column, and its absence is fenced by this literal and nothing else.
    await ipc.deckUpdate(4, { notesOpen: true });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { notesOpen: true } });
    // User schema v52's token mode rides the same patch — it replaced v47's `tokenStack` switch
    // in the same rung — and a misspelt key is the same quiet failure: a mode control that never
    // takes the pile away. The word travels as the word; `deck.rs` refuses one it does not know.
    await ipc.deckUpdate(4, { tokenMode: "hidden" });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { tokenMode: "hidden" } });
    // User schema v51's rail slot, and the one number on this patch whose sentinel is **not**
    // an absence: `-1` is *last*, a value the reader writes by dragging the pile to the end, so
    // it has to travel as `-1` rather than be dropped the way an absent key reads as "leave it".
    await ipc.deckUpdate(4, { tokenRailIndex: 2 });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { tokenRailIndex: 2 } });
    await ipc.deckUpdate(4, { tokenRailIndex: -1 });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { tokenRailIndex: -1 } });
    // User schema v56's Mana curve split, the same quiet failure as `notesOpen` above: a
    // misspelt key is a `Creatures` toggle that turns itself off on every reload.
    await ipc.deckUpdate(4, { curveCreatures: true });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { curveCreatures: true } });
    // User schema v58's To-do band, `notesOpen`'s twin one band down and the same quiet failure:
    // a misspelt key is a band that closes itself on every reload — and a home widget whose deck
    // heading opens the deck with the band still shut. ⚠️ **Opening the band is not writing a
    // list** for `notesOpen`'s reason: the lists are `deck_todo_lists` rows (user schema v59),
    // written by `deckTodoListCreate` and `deckTodoListUpdate` and pinned further down, and never a
    // key on this patch.
    await ipc.deckUpdate(4, { todosOpen: true });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { todosOpen: true } });

    // The deck's own tags (user schema v62, issue #834): the whole list under `tags`, and an
    // empty one sent as an empty array — the key that says "no tags", where an absent key says
    // "leave them". A wrapper that dropped an empty list would make the last tag irremovable.
    await ipc.deckUpdate(4, { tags: ["Budget", "Meme"] });
    expect(invoke).toHaveBeenCalledWith("deck_update", {
      id: 4,
      patch: { tags: ["Budget", "Meme"] },
    });
    await ipc.deckUpdate(4, { tags: [] });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 4, patch: { tags: [] } });

    invoke.mockResolvedValue(undefined);
    await ipc.deckDelete(4);
    expect(invoke).toHaveBeenCalledWith("deck_delete", { id: 4 });

    invoke.mockResolvedValue({ id: 5 });
    await ipc.deckDuplicate(4);
    expect(invoke).toHaveBeenCalledWith("deck_duplicate", { id: 4 });
  });

  /**
   * The bracket rides the **ordinary patch**, and `AUTO_BRACKET` is the trap in it.
   *
   * `deck_update` is `coalesce(?n, column)` on every field, so an absent key means "leave it" —
   * which makes `0` the *only* way to say "back to Auto" and makes it a value rather than an
   * absence. A wrapper that dropped a falsy field, or a caller that sent `undefined` for Auto,
   * would turn the picker's first row into the one entry that does nothing, and **nothing would
   * go red**: the patch is accepted, the command answers a row, and the deck simply keeps the
   * bracket it had.
   *
   * It is also pinned as travelling with the rename and the format rather than through
   * `deck_set_view_state`, because that is the split `DeckRow.bracket` documents: an answer about
   * the deck, not one of the three `last*` fields that say how it was last looked at.
   */
  it("sends a deck's bracket through the ordinary patch, `0` and all", async () => {
    invoke.mockResolvedValue({ id: 7, bracket: 3 });

    const row = await ipc.deckUpdate(7, { bracket: 3 });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 7, patch: { bracket: 3 } });
    // Read back rather than assumed: `bracket` is on the row as well as in the patch, because a
    // setting the app can write and never see is a setting nothing can draw.
    expect(row.bracket).toBe(3);

    invoke.mockResolvedValue({ id: 7, bracket: AUTO_BRACKET });
    const auto = await ipc.deckUpdate(7, { bracket: AUTO_BRACKET });
    expect(invoke).toHaveBeenCalledWith("deck_update", { id: 7, patch: { bracket: 0 } });
    expect(auto.bracket).toBe(0);
    // The sentinel Rust spells `deck::AUTO_BRACKET`. Pinned to the literal, because the two sides
    // are one vocabulary and a constant that drifted would be a silent "leave it".
    expect(AUTO_BRACKET).toBe(0);

    invoke.mockResolvedValue({ id: 7, bracket: 4 });
    await ipc.deckUpdate(7, { name: "Ezuri", formatKey: "commander", bracket: 4 });
    expect(invoke).toHaveBeenCalledWith("deck_update", {
      id: 7,
      patch: { name: "Ezuri", formatKey: "commander", bracket: 4 },
    });
  });

  /**
   * The card writes, and the one command in this module that does not take `id`.
   *
   * Every card write addresses a slot by **deck, card and category**, never by the
   * `deck_cards.id` it answers with: a stale row id is the difference between emptying the
   * slot the reader pressed and emptying somebody else's. Since schema v8 the slot carries a
   * `variant` too, and it is a *fourth* part of the grain rather than a mode — the same
   * printing in the same category is two rows, one `live` and one `theory`, so a write that
   * dropped it would edit whichever the backend defaulted to. And `deck_missing_to_wishlist`
   * takes `deckId` where its four siblings take `id` — the one break in the pattern is the one
   * a copy-paste gets wrong, and it is a runtime rejection with no type error anywhere.
   */
  it("addresses every card write by deck, card and category, and the wishlist push by `deckId`", async () => {
    invoke.mockResolvedValue({ id: 9, quantity: 4, removed: false });

    await ipc.deckAddCard(4, "p1", 7, null, "live", null, 4);
    expect(invoke).toHaveBeenCalledWith("deck_add_card", {
      deckId: 4,
      cardId: "p1",
      categoryId: 7,
      categoryName: null,
      variant: "live",
      finish: null,
      quantity: 4,
    });

    // The other half of the one command that takes two ways of naming a pile: an id is a drop
    // onto a column the reader pointed at, a name is "file it where this card belongs",
    // found-or-created. **Both keys travel either way** — the unused one as an explicit
    // `null`, because Tauri fills parameters by name and an absent key is a refusal rather
    // than a default.
    await ipc.deckAddCard(4, "p1", null, "Main deck", "live", null, 1);
    expect(invoke).toHaveBeenCalledWith("deck_add_card", {
      deckId: 4,
      cardId: "p1",
      categoryId: null,
      categoryName: "Main deck",
      variant: "live",
      finish: null,
      quantity: 1,
    });

    // The card menu's `Add to actual` / `Add to theory` (issue #592): the pile is the one the
    // card is in **now**, spelled `fromCategoryId` because it is a source rather than where the
    // copy lands — Rust finds that — and `variant` is the list it goes **into**. A payload that
    // said `categoryId`, as every sibling does, is refused before the command runs: the
    // parameter is not an `Option`, so its absent key is a missing argument.
    await ipc.deckAddCardToOtherList(4, "p1", 7, "theory", "foil", 1);
    expect(invoke).toHaveBeenCalledWith("deck_add_card_to_other_list", {
      deckId: 4,
      cardId: "p1",
      fromCategoryId: 7,
      variant: "theory",
      finish: "foil",
      quantity: 1,
    });

    await ipc.deckSetCardQuantity(4, "p1", 7, "live", null, 0);
    expect(invoke).toHaveBeenCalledWith("deck_set_card_quantity", {
      deckId: 4,
      cardId: "p1",
      categoryId: 7,
      variant: "live",
      finish: null,
      quantity: 0,
    });

    // The one write that names **two** categories, so it spells neither of them `categoryId`
    // the way its siblings do — and `from`/`to` alone, which is what the zones took, would
    // deserialize into neither parameter.
    invoke.mockResolvedValue(2);
    await ipc.deckMoveCard(4, "p1", 9, 2, null, "live", null);
    expect(invoke).toHaveBeenCalledWith("deck_move_card", {
      deckId: 4,
      cardId: "p1",
      fromCategoryId: 9,
      toCategoryId: 2,
      toCategoryName: null,
      variant: "live",
      finish: null,
    });

    // The **name** arm — the quick zones' `Auto`, where the pile is `autoCategoryFor`'s answer
    // and may not exist yet. Both halves are always sent, because Rust's parameters are
    // `Option`s and an absent key deserializes to `None` on the wrong one as readily as on the
    // right one. It answers the category the copies are now in, which is the only way this
    // caller learns what was found or made.
    invoke.mockResolvedValue(31);
    expect(await ipc.deckMoveCard(4, "p1", 9, null, "Removal", "live", null)).toBe(31);
    expect(invoke).toHaveBeenCalledWith("deck_move_card", {
      deckId: 4,
      cardId: "p1",
      fromCategoryId: 9,
      toCategoryId: null,
      toCategoryName: "Removal",
      variant: "live",
      finish: null,
    });

    // The one card write that names **two** cards, so it spells neither of them `cardId` the
    // way its siblings do — a payload that did would deserialize into neither parameter.
    // The answer is read back too: `folded` is the server's arithmetic, and a mirror typed
    // `void` would throw away the one thing the UI has to say about a swap.
    invoke.mockResolvedValue({ folded: true, quantity: 5, finish: null });
    const swapped = await ipc.deckSwapPrinting(4, "p1", "p2", 7, "live", null);
    expect(invoke).toHaveBeenCalledWith("deck_swap_printing", {
      deckId: 4,
      fromCardId: "p1",
      toCardId: "p2",
      categoryId: 7,
      variant: "live",
      finish: null,
    });
    expect(swapped).toEqual({ folded: true, quantity: 5, finish: null });

    // The split is the swap with a count (issue #934), and the count is the one key the swap
    // does not send.
    invoke.mockResolvedValue({ folded: false, quantity: 2, finish: null });
    const split = await ipc.deckSplitPrinting(4, "p1", "p2", 7, "live", "foil", 2);
    expect(invoke).toHaveBeenCalledWith("deck_split_printing", {
      deckId: 4,
      fromCardId: "p1",
      toCardId: "p2",
      categoryId: 7,
      variant: "live",
      finish: "foil",
      quantity: 2,
    });
    expect(split).toEqual({ folded: false, quantity: 2, finish: null });

    invoke.mockResolvedValue(2);
    const wishes = await ipc.deckMissingToWishlist(4);
    // **No destination named, so nothing about the folder is sent** — which is what every call
    // site that predates issue #437 means and what the root has always been. `folderId` is left
    // off this expectation deliberately rather than written as `undefined`: `toHaveBeenCalledWith`
    // compares like `toEqual`, so the two are the same object to it either way, and the case
    // below is where that absence is read off the call and asserted.
    expect(invoke).toHaveBeenCalledWith("deck_missing_to_wishlist", { deckId: 4 });
    // How many wishes were *touched*, not how many copies were added — clicking twice raises
    // one line rather than making two, which is `add_wish`'s fold.
    expect(wishes).toBe(2);
  });

  /**
   * **`deck_apply`, the batched card write** — one command for a multi-card gesture.
   *
   * Three keys, and the third is a list of tagged objects whose own keys are serde's: the op's
   * fields travel exactly as the single commands' parameters do (`fromCategoryId`,
   * `toCategoryName`, …), so a `DeckOp` arm that spelled one differently deserialises to a refusal
   * per op rather than a type error anywhere. The shapes are held by the walks below (`DeckOp` to
   * `pub enum DeckOp`, the two answers to their structs); this case holds the command's own
   * parameters and its registration, found by search rather than by path — `deck_apply.rs` or
   * `deck.rs`, whichever the crate keeps it in.
   */
  it("sends a batch of deck writes under `deckId`, `variant` and `ops`", async () => {
    const ops: DeckOp[] = [
      {
        op: "add",
        cardId: "p1",
        categoryId: null,
        categoryName: "Ramp",
        finish: null,
        quantity: 1,
      },
      {
        op: "move",
        cardId: "p2",
        fromCategoryId: 3,
        toCategoryId: 4,
        toCategoryName: null,
        finish: "foil",
      },
      { op: "remove", cardId: "p3", categoryId: 3, finish: null },
      { op: "setLabel", cardId: "p4", categoryId: 3, finish: null, labelId: 2 },
      { op: "addToOtherList", cardId: "p5", fromCategoryId: 3, finish: null, quantity: 1 },
    ];
    const answer = {
      results: ops.map(() => ({ change: null, categoryId: null, refusal: null })),
      landed: 5,
      collectionMoved: false,
    };
    invoke.mockResolvedValue(answer);

    expect(await ipc.deckApply(4, "live", ops)).toEqual(answer);
    expect(invoke).toHaveBeenCalledWith("deck_apply", { deckId: 4, variant: "live", ops });

    const sources = import.meta.glob<string>(
      [
        "/crates/grimoire-core/src/**/*.rs",
        "/apps/desktop/src-tauri/src/**/*.rs",
        "!/{crates/grimoire-core/src,apps/desktop/src-tauri/src}/**/tests/**",
        "!/{crates/grimoire-core/src,apps/desktop/src-tauri/src}/**/*tests.rs",
      ],
      { query: "?raw", import: "default", eager: true },
    );
    const commandAt = /#\[tauri::command[^\]]*\]\s*pub (?:async )?fn deck_apply\(/;
    const homes = Object.entries(sources).flatMap(([path, src]) => {
      const m = commandAt.exec(src);
      return m === null ? [] : [[path, src.slice(m.index + m[0].length)] as const];
    });
    expect(
      homes.map(([path]) => path),
      "`deck_apply` should be one `#[tauri::command]`",
    ).toHaveLength(1);
    const params = [
      ...`,${homes[0][1].slice(0, homes[0][1].indexOf(")"))}`.matchAll(
        /,\s*(?:mut\s+)?(\w+)\s*:(?!:)/g,
      ),
    ].map((m) => m[1] ?? "");
    const sent = payloadKeys(ipcSource, "deck_apply").map(snake);
    expect(sent).toEqual(["deck_id", "variant", "ops"]);
    for (const key of sent) {
      expect(params, `\`deck_apply\` is sent \`${key}\` and does not declare it`).toContain(key);
    }
    expect(desktopRs, "`deck_apply` is not registered in desktop.rs").toMatch(/::deck_apply,/);
  });

  /**
   * The quick add's two commands, and the crate is read for both names.
   *
   * **`invoke` matches by name and nothing in this build type-checks either half**, which is the
   * ordinary reason; what makes this pair worth its own case is that the two are one press split
   * across a read and a write, and the write's argument list is the longest in this file. Six
   * parameters, two of which are nullable and one of which is a bare `string` — so a payload
   * that spelled `wishId` `wish_id`, or sent `deckId` where the read wants none, is a
   * deserialization failure with no type error anywhere and a menu row that simply never works.
   *
   * **`condition` is `MENU_CONDITION`'s `"NM"` and travels as an explicit argument**, never as a
   * default the backend fills in: a collection row's identity includes its condition, so
   * something has to choose, and the menu says so where the choice is made.
   *
   * **`finish` is the deck row's** — `null` is the regular copy, which the crate translates to
   * `nonfoil` on its own side — and it is sent on **both** commands, because the wish predicate
   * matches on it too. `null` is a value the wire carries rather than an omission: an absent
   * parameter is a refusal, not a default.
   *
   * **`wishId: null` is the whole of "record these copies and clear nothing"**, and it is the
   * commonest press of the three menu rows, so it is asserted beside the named-wish form.
   */
  it("sends both quick-add commands under the names the crate declares", async () => {
    // Not `toContain` on the source alone: a pass has to mean "the crate spells it", never
    // "the crate was never read".
    expect(deckQuickAddRs.length).toBeGreaterThan(1_000);
    expect(deckQuickAddRs).toContain("fn deck_quick_add_wishes(");
    expect(deckQuickAddRs).toContain("fn deck_quick_add_to_collection(");

    // The read names **no deck**: a wish is a fact about a shopping list and a printing, and
    // which deck the press came from decides only where the copies are filed.
    invoke.mockResolvedValue([{ id: 7, quantity: 3, folderId: null, folderName: null }]);
    const wishes = await ipc.deckQuickAddWishes("p1", null);
    expect(invoke).toHaveBeenCalledWith("deck_quick_add_wishes", { cardId: "p1", finish: null });
    expect(wishes).toEqual([{ id: 7, quantity: 3, folderId: null, folderName: null }]);

    await ipc.deckQuickAddWishes("p1", "foil");
    expect(invoke).toHaveBeenLastCalledWith("deck_quick_add_wishes", {
      cardId: "p1",
      finish: "foil",
    });

    // The write, and the answer is read back because it is what a sentence quotes — the copies
    // recorded, the row they folded into, and what came off the wish.
    invoke.mockResolvedValue({ copies: 4, entryId: 44, wishCopies: 3 });
    const outcome = await ipc.deckQuickAddToCollection(4, "p1", null, "NM", 4, 7);
    expect(invoke).toHaveBeenLastCalledWith("deck_quick_add_to_collection", {
      deckId: 4,
      cardId: "p1",
      finish: null,
      condition: "NM",
      quantity: 4,
      wishId: 7,
    });
    expect(outcome).toEqual({ copies: 4, entryId: 44, wishCopies: 3 });

    // No wish named — the plain `Quick add N copies` row — and `null` still travels.
    await ipc.deckQuickAddToCollection(4, "p1", "etched", "NM", 1, null);
    expect(invoke).toHaveBeenLastCalledWith("deck_quick_add_to_collection", {
      deckId: 4,
      cardId: "p1",
      finish: "etched",
      condition: "NM",
      quantity: 1,
      wishId: null,
    });
  });

  /**
   * The deck write that is **not** a `DeckPatch`, and the reason it cannot be one.
   *
   * `deck_update` writes every column with `coalesce(?n, column)`, which reads a bound NULL as
   * "leave it" — so a patch has no way to say *clear this*. Filing a deck back at the **root**
   * of the folder tree is exactly that sentence, which is why `deck_set_folder` exists and
   * takes an `Option<i64>` of its own where `null` means the root.
   *
   * **It was two, and the other was `deck_set_cover_image`** — a cover could be a file on disk
   * rather than a column, so it arrived as the path the picker answered. That command is gone
   * with the whole custom-cover feature; a cover is `DeckPatch.coverCardId`, a string, and this
   * module has no second exception left.
   */
  it("sends the deck write a patch cannot express under its own name", async () => {
    invoke.mockResolvedValue({ id: 4 });

    await ipc.deckSetFolder(4, 2);
    expect(invoke).toHaveBeenCalledWith("deck_set_folder", { deckId: 4, folderId: 2 });

    // The whole reason this command is not a patch field: an explicit `null` is the root, and
    // it must travel as a key rather than be dropped — `DeckPatch` would read it as "leave it".
    await ipc.deckSetFolder(4, null);
    expect(invoke).toHaveBeenCalledWith("deck_set_folder", { deckId: 4, folderId: null });
  });

  /**
   * The third deck write that is not a patch — and the one that is not about the deck's
   * *contents* at all: which tab, which grouping, which sort the reader left it on.
   *
   * `viewState`, not `patch` or `state`: Tauri fills parameters by name, and this module now has
   * three one-object payloads under three different words (`deck`, `patch`, `viewState`), so the
   * one copied from a neighbour is the one that fails at runtime with no type error anywhere.
   * An absent field means "leave it", so the editor sends the **one** control that moved.
   */
  it("sends the view state under its own parameter name, one field at a time", async () => {
    invoke.mockResolvedValue(undefined);

    await ipc.deckSetViewState(4, { variant: "theory" });
    expect(invoke).toHaveBeenCalledWith("deck_set_view_state", {
      deckId: 4,
      viewState: { variant: "theory" },
    });

    // Only the field that moved travels: a press on Sort must not write back a grouping read
    // out of a stale render.
    await ipc.deckSetViewState(4, { sortBy: "price" });
    expect(invoke).toHaveBeenCalledWith("deck_set_view_state", {
      deckId: 4,
      viewState: { sortBy: "price" },
    });

    // All three at once is legal and is what a caller with three fresh values sends.
    await ipc.deckSetViewState(4, { variant: "live", groupBy: "manaValue", sortBy: "type" });
    expect(invoke).toHaveBeenCalledWith("deck_set_view_state", {
      deckId: 4,
      viewState: { variant: "live", groupBy: "manaValue", sortBy: "type" },
    });
  });

  /**
   * The six category commands.
   *
   * Three different first parameters between them — `deckId` on the two that are about a
   * *deck's* categories (list, create, reorder) and a bare `id` on the three that are about
   * **one** category (rename, setActive, delete) — and Tauri matches by name, so the one
   * copied from its neighbour is the one that fails at runtime with no type error anywhere.
   */
  it("sends every category command under the name its command declares", async () => {
    invoke.mockResolvedValue([]);
    await ipc.deckCategoryList(4, "theory", "manapool");
    // The variant picks which list's piles come back — each list has its own since user schema
    // v53 (issue #561). The marketplace scopes one of the two numbers on each: `totalPrice` is a
    // sum *at* a marketplace, and two of them are not conversions of each other.
    expect(invoke).toHaveBeenCalledWith("deck_category_list", {
      deckId: 4,
      variant: "theory",
      marketplace: "manapool",
    });

    invoke.mockResolvedValue({ id: 7 });
    await ipc.deckCategoryCreate(4, "theory", "Ramp");
    // A pile is made in one list — the variant is part of its grain, not a filter on its counts.
    expect(invoke).toHaveBeenCalledWith("deck_category_create", {
      deckId: 4,
      variant: "theory",
      name: "Ramp",
    });

    await ipc.deckCategoryRename(7, "Acceleration");
    // `id`, not `deckId`: a category names its own deck, so a rename does not.
    expect(invoke).toHaveBeenCalledWith("deck_category_rename", { id: 7, name: "Acceleration" });

    await ipc.deckCategorySetActive(7, false);
    // `isActive` — the flag that is the whole of "counts toward nothing", and the one field of
    // a category every kind accepts, `commander` included.
    expect(invoke).toHaveBeenCalledWith("deck_category_set_active", { id: 7, isActive: false });

    invoke.mockResolvedValue([]);
    await ipc.deckCategoryReorder(4, [7, 1, 2]);
    expect(invoke).toHaveBeenCalledWith("deck_category_reorder", { deckId: 4, ids: [7, 1, 2] });

    invoke.mockResolvedValue(undefined);
    await ipc.deckCategoryDelete(7, 1);
    expect(invoke).toHaveBeenCalledWith("deck_category_delete", { id: 7, moveToCategoryId: 1 });

    // `null` is not "no argument": it is the destructive half of one command — the cards go
    // with the category, by `ON DELETE CASCADE`. The key must travel either way.
    await ipc.deckCategoryDelete(7, null);
    expect(invoke).toHaveBeenCalledWith("deck_category_delete", { id: 7, moveToCategoryId: null });
  });

  /**
   * The two clears, and the **name** is what is really under test on the second one.
   *
   * They are the same write at two grains — `deck_category_clear` empties one pile of one
   * variant, `deck_clear` empties one variant of the whole deck — so the payloads differ by
   * exactly one key, which is the shape a copy-paste gets wrong without a type error anywhere:
   * a `categoryId` sent to `deck_clear` is a parameter Tauri cannot fill, and a `deck_clear`
   * that dropped `variant` would empty whichever list the backend defaulted to. Both answer a
   * **number of copies** rather than a row, and both are read back here for it — a mirror typed
   * `void` would throw away the figure the confirmation counted.
   *
   * **The crate is read for the wire name, because nothing else in this build compares the two
   * sides.** These are irreversible commands behind one confirmation each, and a name Rust does
   * not register is a runtime rejection with no type error and nothing on screen naming the
   * culprit — the same argument `reset.rs`'s four clears are pinned on, one module over. The
   * `includes` is deliberately crude: this is a name check, not a parse, and what it catches is
   * the whole class that has bitten this repo — a rename on either side, or the plural
   * `decks_clear` (the Settings danger zone's command, which empties *every* deck) reached for
   * by autocomplete.
   */
  it("sends both clears under the name its command declares, and the crate declares them", async () => {
    // Not `toContain` on the source alone: a pass has to mean "the crate spells it", never
    // "the crate was never read".
    expect(deckRs.length).toBeGreaterThan(1_000);
    expect(deckRs).toContain("fn deck_category_clear(");
    expect(deckRs).toContain("fn deck_clear(");

    invoke.mockResolvedValue(4);
    expect(await ipc.deckCategoryClear(4, 7, "live")).toBe(4);
    expect(invoke).toHaveBeenCalledWith("deck_category_clear", {
      deckId: 4,
      categoryId: 7,
      variant: "live",
    });

    // No `categoryId`, and `variant` is the whole of what says which list is emptied — the piles
    // themselves are untouched, so there is no id to name.
    invoke.mockResolvedValue(99);
    expect(await ipc.deckClear(4, "theory")).toBe(99);
    expect(invoke).toHaveBeenCalledWith("deck_clear", { deckId: 4, variant: "theory" });

    invoke.mockResolvedValue(0);
    expect(await ipc.deckClear(4, "live")).toBe(0);
    expect(invoke).toHaveBeenCalledWith("deck_clear", { deckId: 4, variant: "live" });
  });

  /**
   * The seven label commands, and the two that break the module's own pattern.
   *
   * `deck_label_all` takes **no deck id at all** — the palette is a property of the app's whole
   * history rather than of one deck — so an argument object here is a deserialization error,
   * `prewarm_collection`'s trap again. And `deck_card_set_label` is a *card* write wearing a
   * label command's name: it addresses the slot by the full grain, like every other card write,
   * and not by the label.
   */
  it("sends every label command under the name its command declares", async () => {
    invoke.mockResolvedValue([]);
    await ipc.deckLabelList(4, "live");
    expect(invoke).toHaveBeenCalledWith("deck_label_list", { deckId: 4, variant: "live" });

    invoke.mockResolvedValue({ id: 3 });
    await ipc.deckLabelCreate(4, "Cut candidate", "ember");
    expect(invoke).toHaveBeenCalledWith("deck_label_create", {
      deckId: 4,
      name: "Cut candidate",
      color: "ember",
    });

    // One command for the rename **and** the recolour, and both are required: there is no
    // patch shape here, so a caller changing one sends the other back unchanged. `deckId` is
    // where the reader was standing — the write itself is app-wide.
    await ipc.deckLabelUpdate(4, 3, "Cut", "moss");
    expect(invoke).toHaveBeenCalledWith("deck_label_update", {
      deckId: 4,
      id: 3,
      name: "Cut",
      color: "moss",
    });

    invoke.mockResolvedValue(undefined);
    await ipc.deckLabelDelete(4, 3);
    expect(invoke).toHaveBeenCalledWith("deck_label_delete", { deckId: 4, id: 3 });

    // The other destructive one, and the distinction the app-wide list needed: this takes the
    // label off one deck's one list and leaves the label standing.
    invoke.mockResolvedValue(2);
    expect(await ipc.deckLabelRemoveFromDeck(4, 3, "theory")).toBe(2);
    expect(invoke).toHaveBeenCalledWith("deck_label_remove_from_deck", {
      deckId: 4,
      labelId: 3,
      variant: "theory",
    });

    const every = [{ id: 3, name: "Cut candidate", color: "ember", cardCount: 9, deckCount: 2 }];
    invoke.mockResolvedValue(every);
    const palette = await ipc.deckLabelAll();
    expect(invoke).toHaveBeenCalledWith("deck_label_all");
    expect(palette).toEqual(every);

    invoke.mockResolvedValue(undefined);
    await ipc.deckCardSetLabel(4, "p1", 7, "live", null, 3);
    expect(invoke).toHaveBeenCalledWith("deck_card_set_label", {
      deckId: 4,
      cardId: "p1",
      categoryId: 7,
      variant: "live",
      finish: null,
      labelId: 3,
    });

    // Unlabelling is the same command with `null`, not a second one — `deck_cards.label_id` is
    // a nullable column and clearing it is a write to it.
    await ipc.deckCardSetLabel(4, "p1", 7, "live", null, null);
    expect(invoke).toHaveBeenCalledWith("deck_card_set_label", {
      deckId: 4,
      cardId: "p1",
      categoryId: 7,
      variant: "live",
      finish: null,
      labelId: null,
    });

    // **Three of them take `deckId: number | null`, and `null` is Settings' Appearance panel.**
    // The label was never the deck's — a label has been one app-wide row since v21, and the deck
    // is only what the *side effects* need, its `updated_at` and its history row. So a call from
    // a page with no deck open sends `null` and writes neither. `list` and `removeFromDeck` above
    // are untouched, and have to be: those two really are about one deck's list.
    invoke.mockResolvedValue({ id: 5 });
    await ipc.deckLabelCreate(null, "Playtest", "moss");
    expect(invoke).toHaveBeenCalledWith("deck_label_create", {
      deckId: null,
      name: "Playtest",
      color: "moss",
    });

    await ipc.deckLabelUpdate(null, 5, "Playtesting", "ember");
    expect(invoke).toHaveBeenCalledWith("deck_label_update", {
      deckId: null,
      id: 5,
      name: "Playtesting",
      color: "ember",
    });

    invoke.mockResolvedValue(undefined);
    await ipc.deckLabelDelete(null, 5);
    expect(invoke).toHaveBeenCalledWith("deck_label_delete", { deckId: null, id: 5 });

    // The crate is read for the optionality rather than trusted — three separate declarations, so
    // a `deck_id: i64` surviving on any one of them is a runtime rejection from that one panel
    // with nothing red in either build. Sliced per command rather than counted across the file:
    // `deck_meta.rs` spells `deck_id: Option<i64>` on its plain helpers too, so a bare count of
    // the whole source would pass on the helpers alone.
    expect(deckMetaRs.length).toBeGreaterThan(1_000);
    for (const command of ["deck_label_create", "deck_label_update", "deck_label_delete"]) {
      const at = deckMetaRs.indexOf(`pub async fn ${command}(`);
      expect(at, `\`${command}\` is not declared in deck_meta.rs`).toBeGreaterThan(-1);
      const signature = deckMetaRs.slice(at, deckMetaRs.indexOf(")", at));
      expect(signature, `\`${command}\` still requires a deck`).toContain("deck_id: Option<i64>");
    }
  });

  /**
   * **Every argument `ipc.ts` sends is one the command declares — for the family where a missing
   * one is silent.**
   *
   * `deck_card_set_label` sent `finish` from the day the finish grain landed and the command
   * never declared it. **Tauri drops a payload field a command does not name**, so the writer
   * behind it was handed `None` and addressed the row on four terms of a five-term grain: every
   * foil and etched deck row answered "that card is not in this deck's category any more" for a
   * row the reader was looking straight at, and 148 of the 611 rows in the developer's own
   * database are one of those. It shipped, and it survived readings on both sides, because each
   * side is separately correct — the argument goes missing in the gap between them.
   *
   * Nothing else could have caught it. The type checker never sees the crate; `invoke` is typed
   * on its return, not its payload; and the Storybook fake matched on four fields too, so the
   * suite agreed with the bug. This is the only place the two spellings meet.
   *
   * **Scoped to the commands carrying a finish** rather than to all 131, because that is the
   * term whose absence is invisible: drop `deckId` and nothing works at all, drop `finish` and
   * three rows in four keep working. The expected list is read out of `ipc.ts` rather than
   * written down here, so this cannot pass by agreeing with itself.
   */
  const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

  /** The keys of the object literal a command is invoked with. Shorthand only, which is what
   *  all of these use — a `key: value` pair is read by its key just the same. */
  const payloadKeys = (src: string, command: string): string[] => {
    const marker = `"${command}", {`;
    const start = src.indexOf(marker);
    if (start === -1) return [];
    const open = start + marker.length - 1;
    let depth = 0;
    let end = open;
    for (let i = open; i < src.length; i += 1) {
      if (src[i] === "{") depth += 1;
      else if (src[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    return src
      .slice(open + 1, end)
      .split(",")
      .map((part) => (part.split(":")[0] ?? "").trim())
      .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
  };

  /** The parameter names of a `#[tauri::command]`, which are one per line in this crate. */
  const commandParams = (src: string, fn: string): string[] => {
    const marker = `pub async fn ${fn}(`;
    const start = src.indexOf(marker);
    if (start === -1) return [];
    const open = start + marker.length - 1;
    let depth = 0;
    let end = open;
    for (let i = open; i < src.length; i += 1) {
      if (src[i] === "(") depth += 1;
      else if (src[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    return [...src.slice(open + 1, end).matchAll(/^\s*(\w+):/gm)].map((m) => m[1] ?? "");
  };

  const finishBearing: [command: string, rustSource: string][] = [
    ["deck_card_set_label", deckMetaRs],
    ["deck_set_card_finish", deckRs],
    ["deck_quick_add_wishes", deckQuickAddRs],
    // Issue #592's `Add to actual` / `Add to theory`: a dropped `finish` would copy a foil row
    // into the other list as the regular copy, so the two lists would hold different objects.
    ["deck_add_card_to_other_list", deckRs],
  ];

  it.each(finishBearing)("%s declares every argument ipc.ts sends it", (command, rustSource) => {
    const sent = payloadKeys(ipcSource, command).map(snake);
    const declared = commandParams(rustSource, command);

    // Not `toEqual` on the two lists: the *parsers* are what a green result has to be trusted
    // against, so a pass must never be able to mean "both found nothing". `state` is declared
    // and never sent, which is why this is containment rather than equality.
    expect(sent.length, `nothing parsed out of ipc.ts for \`${command}\``).toBeGreaterThan(1);
    expect(declared.length, `nothing parsed out of the crate for \`${command}\``).toBeGreaterThan(
      1,
    );
    expect(sent, `\`${command}\` sends no finish; this table is for the ones that do`).toContain(
      sent.find((k) => k.includes("finish")) ?? "finish",
    );

    for (const key of sent) {
      expect(declared, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(key);
    }
  });

  /**
   * **`combos_for_card` on the same fence, for the same reason one grain over** — added
   * 2026-09-08 with the search box.
   *
   * This is `deck_card_set_label`'s failure in a different family. The command gained a sixth
   * parameter, `search: Option<String>`, and the two sides spell it independently: Rust in the
   * signature, `ipc.ts` in the object literal. **Tauri drops a payload field a command does not
   * name**, so a crate that called it `query`, or `term`, or `name_search` — every one of which
   * reads perfectly at its own site — hands `card_combos` a `None` and answers the *unsearched*
   * page. Nothing goes wrong: the dialog gets combos, the pager pages, the counts add up. They
   * are simply the counts for a question the reader did not ask, and a search box that narrows
   * nothing is read as a UI bug for as long as it takes somebody to look at the crate.
   *
   * The suite cannot otherwise see it. `invoke` is typed on its return and not its payload, the
   * argument-naming case below sends `search` to a mock that would accept any key at all, and
   * the Storybook fake takes `CardCombosQuery` — the camelCase side — so it agrees with the
   * bug. This is the only place the two spellings meet.
   *
   * Containment rather than equality, `finishBearing`'s rule: `state` is declared and never
   * sent. The two length guards are what stop a parser that found nothing from reading as a
   * pass — a `pub async fn` this parser cannot see is a green test over an empty list.
   */
  it("combos_for_card declares every argument ipc.ts sends it, `search` included", () => {
    const sent = payloadKeys(ipcSource, "combos_for_card").map(snake);
    const declared = commandParams(combosRs, "combos_for_card");

    expect(sent, "nothing parsed out of ipc.ts for `combos_for_card`").toContain("oracle_id");
    expect(declared, "nothing parsed out of the crate for `combos_for_card`").toContain(
      "oracle_id",
    );
    // Named rather than left to the loop: the loop is only as strong as what `ipc.ts` happens to
    // send, so a wrapper that dropped `q.search` on the floor would make it vacuous — green on
    // both sides while the box narrows nothing.
    expect(sent, "`ipc.ts` sends `combos_for_card` no search").toContain("search");
    expect(declared, "the crate's `combos_for_card` declares no `search`").toContain("search");

    for (const key of sent) {
      expect(declared, `\`combos_for_card\` is sent \`${key}\` and does not declare it`).toContain(
        key,
      );
    }
  });

  /**
   * **`share_create` on the same fence, and it is the loudest member of this family yet.**
   *
   * Tauri camel-cases a command's parameters, so `folder_uid: Option<String>` is `folderUid` on
   * the wire — and a wrapper spelling it `folderId`, or `uid`, or the snake name sends a key the
   * command does not declare. **Tauri drops a payload field a command does not name**, so
   * `folder_uid` arrives `None`, and `None` is not an error here: it is *the whole collection*.
   * The press succeeds, the link works, and it publishes every card the reader owns instead of
   * the one binder they picked — a refusal would have been the kinder failure.
   *
   * The expected list is read out of `ipc.ts` rather than written down here, which is exactly
   * what the share `describe` further down cannot do: its expectations are hand-typed, so it
   * pins the two sides against a third opinion and this pins them against the crate.
   *
   * Containment rather than equality, `finishBearing`'s rule: `state` is declared and never
   * sent. Both length guards are what stop a parser that found nothing from reading as a pass.
   */
  it("share_create declares every argument ipc.ts sends it", () => {
    const sent = payloadKeys(ipcSource, "share_create").map(snake);
    const declared = commandParams(shareRs, "share_create");

    expect(sent, "nothing parsed out of ipc.ts for `share_create`").toContain("folder_uid");
    expect(declared, "nothing parsed out of the crate for `share_create`").toContain("folder_uid");
    // Named on its own as well as looped over: the loop is only as strong as what `ipc.ts`
    // happens to send, so a wrapper that dropped the owner's name on the floor would make it
    // vacuous — and spec §4.3 has the *second* device in a group publish under that name.
    expect(sent, "`ipc.ts` sends `share_create` no owner name").toContain("owner_name");
    expect(declared, "the crate's `share_create` declares no `owner_name`").toContain("owner_name");

    for (const key of sent) {
      expect(declared, `\`share_create\` is sent \`${key}\` and does not declare it`).toContain(
        key,
      );
    }
  });

  /**
   * **The two deck→wishlist pushes on the same fence, for the term that decides _where_** —
   * added 2026-09-09 with the destination folder (issue #437).
   *
   * `deck_card_set_label`'s failure again, in the family where it is quietest. Both commands
   * gained `folder_id: Option<i64>`, and the two sides spell it independently: Rust in the
   * signature, `ipc.ts` in the object literal. **Tauri drops a payload field a command does not
   * name**, so a crate that called it `folder`, or `dest_folder_id`, or `wishlist_folder` — each
   * of which reads perfectly at its own site — hands the writer a `None`. And `None` here is not
   * an error: it is **the root**. The press succeeds, the count is right, the wishes are real;
   * they are simply in a drawer the reader did not choose, and there is nothing for them to read
   * that as except a folder picker that does not work.
   *
   * Nothing else in the build compares the two spellings. `invoke` is typed on its return and
   * not its payload, the behavioural case further down sends `folderId` to a mock that would
   * accept any key at all, and the Storybook fake takes the camelCase side — so it agrees with
   * the bug.
   *
   * Containment rather than equality, `finishBearing`'s rule: `state` is declared and never
   * sent. Both length guards are what stop a parser that found nothing from reading as a pass —
   * and the source each command is looked up in is worth one line of care, because
   * **`deck_missing_to_wishlist` is declared in `deck.rs` and not in `deck_missing.rs`**, which
   * is a module about the pull's picks. Pointed at the wrong file this is a green test over an
   * empty list, which is the one way a fence lies.
   */
  const folderBearing: [command: string, rustSource: string][] = [
    ["deck_missing_to_wishlist", deckRs],
    ["deck_theory_missing_to_wishlist", deckTheoryRs],
  ];

  it.each(folderBearing)("%s declares the folder ipc.ts sends it", (command, rustSource) => {
    const sent = payloadKeys(ipcSource, command).map(snake);
    const declared = commandParams(rustSource, command);

    expect(sent.length, `nothing parsed out of ipc.ts for \`${command}\``).toBeGreaterThan(1);
    expect(declared.length, `nothing parsed out of the crate for \`${command}\``).toBeGreaterThan(
      1,
    );
    // Named as well as looped over: the loop is only as strong as what `ipc.ts` happens to send,
    // so a wrapper that took a `folderId` parameter and then dropped it on the floor would make
    // this vacuous — green on both sides while every press files at the root.
    expect(sent, `\`ipc.ts\` sends \`${command}\` no folder`).toContain("folder_id");
    expect(declared, `the crate's \`${command}\` declares no \`folder_id\``).toContain("folder_id");

    for (const key of sent) {
      expect(declared, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(key);
    }
  });

  /**
   * The five folder commands — the one family in the deck surface that is about **no deck**.
   *
   * `deck_folder_list` therefore takes nothing, and `create`/`move` both spell their target
   * `parentId` with `null` meaning the root of the tree. That `null` is load-bearing twice
   * over: it is how a folder is made at the top level and how one is moved back out.
   */
  it("sends every folder command under the name its command declares", async () => {
    invoke.mockResolvedValue([]);
    await ipc.deckFolderList();
    expect(invoke).toHaveBeenCalledWith("deck_folder_list");

    invoke.mockResolvedValue({ id: 2 });
    await ipc.deckFolderCreate(null, "Commander");
    expect(invoke).toHaveBeenCalledWith("deck_folder_create", {
      parentId: null,
      name: "Commander",
    });

    await ipc.deckFolderCreate(2, "Legends");
    expect(invoke).toHaveBeenCalledWith("deck_folder_create", { parentId: 2, name: "Legends" });

    await ipc.deckFolderRename(2, "EDH");
    expect(invoke).toHaveBeenCalledWith("deck_folder_rename", { id: 2, name: "EDH" });

    await ipc.deckFolderMove(3, null);
    expect(invoke).toHaveBeenCalledWith("deck_folder_move", { id: 3, parentId: null });

    // **`ids` is the whole level, in its new order** — the command writes `sort_order` from
    // position *and* `parent_id` from the argument, so one gesture both re-parents and places.
    // Pinned by value rather than by length: an order-insensitive assertion would pass a
    // reorder that shuffled the level.
    invoke.mockResolvedValue([]);
    await ipc.deckFolderReorder(null, [3, 2]);
    expect(invoke).toHaveBeenCalledWith("deck_folder_reorder", { parentId: null, ids: [3, 2] });

    invoke.mockResolvedValue(undefined);
    await ipc.deckFolderDelete(3);
    expect(invoke).toHaveBeenCalledWith("deck_folder_delete", { id: 3 });
  });

  /**
   * The history and the theory list.
   *
   * `deck_audit_list` takes a **required** `limit`: the backend clamps it into `1..=500`, and
   * a mirror that made it optional would send `undefined` — which Tauri cannot fill an `i64`
   * from, so the drawer would fail to open rather than quietly reading everything.
   *
   * The two theory writes both answer a **count**, and they count different things:
   * `copyFromLive` answers rows written, `missingToWishlist` answers wishes touched.
   *
   * `deck_theory_slots` is the read the editor's tick is drawn from, and it takes the deck and
   * **nothing else** — nothing in it is priced, so there is no `marketplace` beside the id as
   * there is on the diff.
   */
  /**
   * `deck_query_cards` takes the deck and **one** `filters` object — `CardFilters` rather than
   * flattened fields, because the command declares it as one argument and Tauri names an argument
   * after the Rust parameter. A mirror that spread the terms beside `deckId` would reach Rust as
   * an empty filter and answer every card of the deck, which reads as a filter that does nothing.
   */
  it("sends the deck filter's typed terms as one filters argument", async () => {
    invoke.mockResolvedValue(["bolt-lea"]);
    const read = await ipc.deckQueryCards(4, {
      predicates: [{ field: "typeLine", op: "colon", value: "goblin", negated: false }],
      oracleTags: { include: ["removal"] },
    });
    expect(invoke).toHaveBeenCalledWith("deck_query_cards", {
      deckId: 4,
      filters: {
        predicates: [{ field: "typeLine", op: "colon", value: "goblin", negated: false }],
        oracleTags: { include: ["removal"] },
      },
    });
    expect(read).toEqual(["bolt-lea"]);
    expect(desktopRs).toContain("deck_query::deck_query_cards");
  });

  it("sends the history and theory commands under the names their commands declare", async () => {
    invoke.mockResolvedValue([]);
    await ipc.deckAuditList(4, 200);
    expect(invoke).toHaveBeenCalledWith("deck_audit_list", { deckId: 4, limit: 200 });

    invoke.mockResolvedValue([]);
    await ipc.deckTheoryDiff(4, "tcgplayer");
    expect(invoke).toHaveBeenCalledWith("deck_theory_diff", {
      deckId: 4,
      marketplace: "tcgplayer",
    });

    /**
     * **`nameKey` is nullable and the annotation is the assertion.** The `null` below only
     * type-checks because {@link TheorySlot.nameKey} is `string | null`; a mirror that typed it
     * `string` — which is what the field looks like on every card whose printing is still in the
     * corpus — makes this line a build error, and would make `theoryNameKey` fold `undefined` on
     * exactly the orphan rows the loose tier exists to survive. Nothing else in the build
     * compares the two sides, so this and the crate line below are the whole fence.
     */
    const slots: TheorySlot[] = [
      { key: "sol-ring-c21|", nameKey: "Sol Ring", quantity: 1 },
      { key: "gone-from-corpus|foil", nameKey: null, quantity: 2 },
    ];
    invoke.mockResolvedValue(slots);
    const read = await ipc.deckTheorySlots(4);
    expect(invoke).toHaveBeenCalledWith("deck_theory_slots", { deckId: 4 });
    // Read back rather than only called: the mirror hands the answer through untouched, so an
    // orphan has to arrive as `null` and not as an absent key a consumer would read as
    // `undefined`.
    expect(read[0]?.nameKey).toBe("Sol Ring");
    expect(read[1]?.nameKey).toBeNull();
    // The crate is read for the shape rather than trusted — `deck_theory_diff`'s rule above.
    expect(deckTheoryRs.length).toBeGreaterThan(1_000);
    expect(deckTheoryRs).toContain("pub name_key: Option<String>,");

    invoke.mockResolvedValue(3);
    const wishes = await ipc.deckTheoryMissingToWishlist(4);
    // A **second** command rather than a variant argument on `deck_missing_to_wishlist`: that
    // one reads `live` and only `live`, and the two shopping lists are different questions.
    // Neither `only` nor `folderId` is written out here — both are absent, both compare equal to
    // an omitted key under `toEqual`, and the case below is where the absence is the assertion.
    expect(invoke).toHaveBeenCalledWith("deck_theory_missing_to_wishlist", { deckId: 4 });
    expect(wishes).toBe(3);
  });

  /**
   * **Where the two shopping lists file, which is a fourth thing the wire now has to carry** —
   * issue #437.
   *
   * Both commands wrote at the root and offered nothing else until 2026-09-09. The root is still
   * the default and still a destination a reader can pick; what is new is that they can point at
   * a wishlist folder instead, and the whole of that instruction is one key on the payload.
   *
   * **Both commands in one case on purpose.** The destination is a single feature spread across
   * two commands that answer different questions, and the failure a per-command case reads
   * straight past is the wrapper that grew the argument on the live side and not the theory side
   * — a folder picker that works from the deck's own footer and silently files at the root from
   * the plan's diff dialog.
   *
   * **The absence leg is what protects every existing call site**, and it cannot be written as an
   * expectation object. `toHaveBeenCalledWith` compares like `toEqual`, so an absent key and an
   * `undefined` one are the same object to it — which means the two destination assertions would
   * still pass if these wrappers invented a folder of their own. The payload is read off the call
   * for that, which is `cardPrintings`' rule one command family over.
   *
   * **`null` is asserted as itself, and the distinction is observable here where it is not on the
   * wire.** `toEqual` does *not* fold `null` into an absent key, so a wrapper that coerced
   * `folderId ?? undefined` goes red on the explicit-root leg. It should: Rust reads either
   * spelling as `None` and cannot tell them apart, but a **caller** can, because
   * {@link WishInput.folderId} and every folder-aware surface in this app hold a
   * `number | null` — so forwarding that value unchanged has to be legal, and a seam that
   * quietly rewrote it would make the root reachable only by leaving an argument out. What this
   * pins is the honesty of the seam, not a difference the backend can see.
   */
  it("files both deck shopping lists where it is told, and at the root when it is not", async () => {
    invoke.mockResolvedValue(2);
    await ipc.deckMissingToWishlist(4, 12);
    expect(invoke).toHaveBeenCalledWith("deck_missing_to_wishlist", { deckId: 4, folderId: 12 });

    // The two narrowings are independent: `only` picks the rows, `folderId` picks the drawer.
    invoke.mockResolvedValue(3);
    await ipc.deckTheoryMissingToWishlist(4, ["ring-c21|"], 12);
    expect(invoke).toHaveBeenCalledWith("deck_theory_missing_to_wishlist", {
      deckId: 4,
      only: ["ring-c21|"],
      folderId: 12,
    });

    // The footer's untouched press with a folder picked — the whole difference, into one folder.
    // A positional third argument means the second has to be spellable as "no narrowing", so the
    // `undefined` here is the call shape a dialog with nothing ticked actually makes.
    invoke.mockResolvedValue(9);
    await ipc.deckTheoryMissingToWishlist(4, undefined, 12);
    expect(invoke).toHaveBeenCalledWith("deck_theory_missing_to_wishlist", {
      deckId: 4,
      only: undefined,
      folderId: 12,
    });

    // The explicit root: a destination the reader chose from a menu, forwarded as the `null` the
    // menu is holding rather than translated into an omission on the way past.
    invoke.mockResolvedValue(1);
    await ipc.deckMissingToWishlist(4, null);
    expect(invoke).toHaveBeenCalledWith("deck_missing_to_wishlist", { deckId: 4, folderId: null });
    await ipc.deckTheoryMissingToWishlist(4, undefined, null);
    expect(invoke).toHaveBeenCalledWith("deck_theory_missing_to_wishlist", {
      deckId: 4,
      only: undefined,
      folderId: null,
    });

    // And the omission, read off the call rather than compared against an object: a caller from
    // before the folder existed sends no folder at all, and JSON drops an `undefined` key, so
    // this is also the assertion that nothing new reaches Rust for those callers.
    await ipc.deckMissingToWishlist(4);
    const live = invoke.mock.lastCall?.[1] as { deckId?: number; folderId?: number | null };
    expect(live.deckId, "the deck stopped being sent, so this proves nothing").toBe(4);
    expect(live.folderId).toBeUndefined();

    await ipc.deckTheoryMissingToWishlist(4);
    const theory = invoke.mock.lastCall?.[1] as {
      deckId?: number;
      only?: readonly string[];
      folderId?: number | null;
    };
    expect(theory.deckId, "the deck stopped being sent, so this proves nothing").toBe(4);
    expect(theory.only).toBeUndefined();
    expect(theory.folderId).toBeUndefined();
  });

  /**
   * **The token commands** — the read, one row per entry (user schema v52); the four writes, of
   * which Remove printing is the newest (managed tokens spec §3.4); and `token_printings`, the
   * whole game's tokens behind Add printing's `All tokens` (§3.6). Dismiss (`deck_token_state`)
   * and Reset printings (`deck_token_reset`) are retired and must be gone from both ends.
   *
   * Three separations carry this case, and none of them is visible to the compiler:
   *
   * - **`variant` on every write that names a list.** A step, a swap, an added printing and a
   *   removed one write *this list's* entries — each list has its own since v52. A wrapper that
   *   dropped `variant` is a refusal.
   * - **`oracleId` against `cardId`.** Three writes address the token; `deck_token_add_printing`
   *   addresses a **printing** because the reader picks out of a printings grid and Rust resolves
   *   the oracle id from it. One word apart and interchangeable to a type checker.
   * - **`null` is a value.** An implicit entry travels as `entry: null` / `from: null`, and a
   *   step to `0` as `quantity: 0` — both are the reader saying something, and both have to
   *   travel as explicit keys, because Tauri fills parameters by name. **Remove never sends a
   *   `null`**: it deletes a stored entry, and an implicit one is not stored.
   *
   * `deck_tokens` and `token_printings` are priced by `marketplace`, and that fails quietly: an
   * absent marketplace reads as TCGplayer, so a misspelt key would quote dollars under a Card
   * Kingdom heading with nothing red.
   *
   * **And the crate declares every key sent**, read out of `deck_tokens.rs` with the deck notes'
   * `commandParams` — so a spelling that parts goes red here rather than dropping a removal on the
   * floor at runtime.
   */
  it("names the deck token command arguments the way Rust spells them", async () => {
    const row: DeckTokenRow = {
      promoTypes: null,
      oracleId: "o-1",
      name: "Treasure",
      typeLine: "Token Artifact — Treasure",
      layout: "token",
      // The four disambiguation fields, and a `null` in each is a real answer: an artifact
      // token has no power or toughness and Treasure is colourless. They are typed here rather
      // than left off, because 104 token names in the corpus name more than one `oracle_id`
      // and a mirror that dropped these would draw them as one tile.
      power: null,
      toughness: null,
      colors: "",
      oracleText: "{T}, Sacrifice this artifact: Add one mana of any color.",
      defaultCardId: "c-default",
      sources: [{ cardId: "d-1", name: "Smothering Tithe" }],
      derived: true,
      // The entry's own five (user schema v52): the token's effective state, and this entry's
      // printing, finish, count and implicitness. A foil entry at 0 is two values a mirror is
      // likeliest to lose — `finish` misspelt draws every foil tile plain, and `0` read through
      // `||` would draw a zeroed entry at 1.
      state: "auto",
      cardId: "c-9",
      finish: "foil",
      quantity: 0,
      implicit: false,
      // The entry's chin and its price (user schema v51's token pile). Typed here for the four
      // fields' reason above: `unitPrice` misspelt is an em dash on every token tile, which
      // reads as "this marketplace does not quote it" rather than as a bug.
      setCode: "tafr",
      collectorNumber: "15",
      setName: "Adventures in the Forgotten Realms Tokens",
      rarity: "common",
      finishes: '["nonfoil","foil"]',
      unitPrice: 0.23,
    };
    invoke.mockResolvedValue([row]);

    // Read back rather than assumed: the DTO reaches this side already camelCased by serde and
    // the wrapper transforms nothing, so a mirror that renamed or dropped a field here would
    // be the only thing standing between the crate and every caller. The annotation above is
    // half the assertion — a field this side spells differently is a compile error here and
    // `undefined` everywhere else.
    expect(await ipc.deckTokens(7, "live", "cardkingdom")).toEqual([row]);
    expect(invoke).toHaveBeenCalledWith("deck_tokens", {
      deckId: 7,
      variant: "live",
      marketplace: "cardkingdom",
    });

    invoke.mockResolvedValue(undefined);

    // The implicit entry is `null`, sent as a key — and the step to zero is `0`, not absent.
    await ipc.deckTokenSetQuantity(7, "theory", "o-1", null, 0);
    expect(invoke).toHaveBeenLastCalledWith("deck_token_set_quantity", {
      deckId: 7,
      variant: "theory",
      oracleId: "o-1",
      entry: null,
      quantity: 0,
    });
    // A stored entry travels as its grain **and nothing else**: a wider object handed in (a
    // view's `TokenEntryRef` carries `oracleId` and `implicit` too) is cut down to the two
    // fields the command reads.
    const wide = { cardId: "c-9", finish: "foil" as const, oracleId: "o-1", implicit: false };
    await ipc.deckTokenSetQuantity(7, "live", "o-1", wide, 3);
    expect(invoke).toHaveBeenLastCalledWith("deck_token_set_quantity", {
      deckId: 7,
      variant: "live",
      oracleId: "o-1",
      entry: { cardId: "c-9", finish: "foil" },
      quantity: 3,
    });

    await ipc.deckTokenSwap(7, "live", "o-1", null, { cardId: "c-2", finish: "nonfoil" });
    expect(invoke).toHaveBeenLastCalledWith("deck_token_swap", {
      deckId: 7,
      variant: "live",
      oracleId: "o-1",
      from: null,
      to: { cardId: "c-2", finish: "nonfoil" },
    });
    await ipc.deckTokenSwap(7, "live", "o-1", wide, { cardId: "c-2", finish: "etched" });
    expect(invoke).toHaveBeenLastCalledWith("deck_token_swap", {
      deckId: 7,
      variant: "live",
      oracleId: "o-1",
      from: { cardId: "c-9", finish: "foil" },
      to: { cardId: "c-2", finish: "etched" },
    });

    // A **printing**, not a token: the one write here with no `oracleId`.
    await ipc.deckTokenAddPrinting(7, "theory", "c-9", "foil");
    expect(invoke).toHaveBeenLastCalledWith("deck_token_add_printing", {
      deckId: 7,
      variant: "theory",
      cardId: "c-9",
      finish: "foil",
    });

    // Remove printing: one stored entry, by its grain and nothing wider — the view's own
    // `TokenEntryRef` handed in is cut down to the two fields the command reads.
    await ipc.deckTokenRemove(7, "theory", "o-1", wide);
    expect(invoke).toHaveBeenLastCalledWith("deck_token_remove", {
      deckId: 7,
      variant: "theory",
      oracleId: "o-1",
      entry: { cardId: "c-9", finish: "foil" },
    });

    // Every token in the game, priced at the marketplace asked — the only argument it takes.
    invoke.mockResolvedValue([]);
    await ipc.tokenPrintings("cardkingdom");
    expect(invoke).toHaveBeenLastCalledWith("token_printings", { marketplace: "cardkingdom" });

    // **And the crate declares every key sent** — the deck notes' fence, applied to this family.
    // The expected list is read out of `ipc.ts` rather than written down here, so this cannot
    // pass by agreeing with itself; containment rather than equality, because every command also
    // declares the managed state it is never sent. Both length guards stop a parser that found
    // nothing from reading as a pass.
    expect(deckTokensRs.length).toBeGreaterThan(1_000);
    for (const command of [
      "deck_tokens",
      "deck_token_set_quantity",
      "deck_token_swap",
      "deck_token_add_printing",
      "deck_token_remove",
      "token_printings",
    ]) {
      const sent = payloadKeys(ipcSource, command).map(snake);
      const declared = commandParams(deckTokensRs, command);
      expect(sent, `nothing parsed out of ipc.ts for \`${command}\``).not.toHaveLength(0);
      expect(
        declared,
        `\`${command}\` is not declared \`pub async fn\` in deck_tokens.rs`,
      ).not.toHaveLength(0);
      for (const key of sent) {
        expect(declared, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(
          key,
        );
      }
      // Registered, or the wrapper invokes a command nothing answers.
      expect(desktopRs).toContain(`deck_tokens::${command},`);
    }

    // **The five retired commands are gone from both ends** — v52's three and managed tokens' two
    // (Dismiss and Reset printings). A wrapper left behind would compile and be answered by
    // nothing; a command left registered would be a write no caller can reach, which is the shape
    // `deck_token_add` had for its whole life (no caller, measured 2026-09-26).
    for (const retired of [
      "deck_token_set",
      "deck_token_clear",
      "deck_token_add",
      "deck_token_state",
      "deck_token_reset",
    ]) {
      expect(ipcSource).not.toContain(`"${retired}"`);
      expect(deckTokensRs).not.toContain(`pub async fn ${retired}(`);
      expect(desktopRs).not.toContain(`deck_tokens::${retired},`);
    }
  });

  /**
   * **The eight note commands** — schema v43, issue #447 — and the family where two ids that a
   * type checker cannot tell apart do opposite things.
   *
   * Three separations carry this case and none of them is visible to the compiler.
   *
   * **`id` against `noteId`.** The four deck-scoped writes take `(deckId, id)` and the two
   * attachment writes take `(deckId, noteId)`, because Rust spells them that way — and both are
   * `i64` addressing the same row. **Tauri drops a payload field a command does not name**, so a
   * wrapper that reached for the sibling spelling hands the command a missing argument rather
   * than a wrong one, and the loop at the bottom is what compares the two sides.
   *
   * **`oracleId` against a printing id.** A note attaches by the card's identity across every
   * printing of it, which is `deck_tokens`' argument verbatim — a printing id means nothing on
   * the far device's shelf. The two are one word apart and interchangeable to a type checker, so
   * a wrapper sending `cardId` here would attach nothing on the near device and nothing on any
   * other, with no rejection: an oracle id nothing matches is a note that simply names no card,
   * which is a legitimate answer.
   *
   * **`title` and `body` against "leave it".** `deck_note_update` is the one patch-shaped write
   * in the family, so both keys travel on every call with `undefined` folded to `null` —
   * the rule the retired `deck_token_set` was written to, and with `??` rather than `||` for
   * exactly its reason: `""` is a **title the reader deliberately cleared** and `||` would send
   * it as "leave it alone". That is this command's `quantity: 0`, and it is the arm a reader hits
   * every time they take a heading off a note.
   *
   * The two DTOs are annotated rather than left inferred, which is half the assertion: a field
   * this side spells differently is a compile error here and `undefined` everywhere else.
   * `DeckNote` and `CardNote` are two shapes for one table asking opposite questions, so the
   * pair is spelled out rather than assumed — `CardNote` carries `deckName` and no `cards`,
   * because the caller asked about one card and already knows which.
   */
  it("names the deck note command arguments the way Rust spells them", async () => {
    const note: DeckNote = {
      id: 3,
      deckId: 7,
      title: "Mana base",
      body: "Fourteen sources is the floor.",
      sortOrder: 0,
      // Empty would be the ordinary case; one entry is what pins the nested shape, which no
      // parity check on the outer struct can see.
      cards: [{ oracleId: "o-bolt", name: "Lightning Bolt", cardId: "m10-146" }],
      createdAt: 1,
      updatedAt: 2,
    };
    invoke.mockResolvedValue([note]);

    // Read back rather than assumed: the DTO reaches this side already camelCased by serde and
    // the wrapper transforms nothing, so this mirror is the only thing standing between the
    // crate and every caller.
    expect(await ipc.deckNotes(7)).toEqual([note]);
    expect(invoke).toHaveBeenLastCalledWith("deck_notes", { deckId: 7 });

    // **Not scoped by `variant`**, unlike every other deck read in this file. A note attaches by
    // `oracleId` and both of a deck's lists hold the same oracle ids, so scoping it would make
    // one sentence appear and disappear as the reader flipped a toggle. Equality rather than
    // `not.toContain`, which a parser that found nothing would pass trivially.
    expect(payloadKeys(ipcSource, "deck_notes")).toEqual(["deckId"]);

    invoke.mockResolvedValue(note);
    await ipc.deckNoteCreate(7, "Mana base", "Fourteen sources is the floor.", ["o-bolt"]);
    expect(invoke).toHaveBeenLastCalledWith("deck_note_create", {
      deckId: 7,
      title: "Mana base",
      body: "Fourteen sources is the floor.",
      oracleIds: ["o-bolt"],
    });

    // The empty array still travels as an explicit key rather than being dropped — a note about
    // the mana base names no card, and that is the commonest note there is.
    await ipc.deckNoteCreate(7, "", "", []);
    expect(invoke).toHaveBeenLastCalledWith("deck_note_create", {
      deckId: 7,
      title: "",
      body: "",
      oracleIds: [],
    });

    await ipc.deckNoteUpdate(7, 3, { body: "Sixteen, after the flood swap." });
    expect(invoke).toHaveBeenLastCalledWith("deck_note_update", {
      deckId: 7,
      id: 3,
      title: null,
      body: "Sixteen, after the flood swap.",
    });

    // The `??`-not-`||` half, stated as its own call: a blank title is the reader taking the
    // heading off, and `||` would travel as `null` — "leave it" — so the heading would spring
    // back the next time the note was read.
    await ipc.deckNoteUpdate(7, 3, { title: "" });
    expect(invoke).toHaveBeenLastCalledWith("deck_note_update", {
      deckId: 7,
      id: 3,
      title: "",
      body: null,
    });

    // `noteId`, not `id` — the two attachment writes are the break in the family's pattern, and
    // a copy-paste from the update above is a runtime rejection with no type error anywhere.
    await ipc.deckNoteAttach(7, 3, "o-bolt");
    expect(invoke).toHaveBeenLastCalledWith("deck_note_attach", {
      deckId: 7,
      noteId: 3,
      oracleId: "o-bolt",
    });

    await ipc.deckNoteDetach(7, 3, "o-bolt");
    expect(invoke).toHaveBeenLastCalledWith("deck_note_detach", {
      deckId: 7,
      noteId: 3,
      oracleId: "o-bolt",
    });

    invoke.mockResolvedValue(undefined);
    await ipc.deckNoteDelete(7, 3);
    expect(invoke).toHaveBeenLastCalledWith("deck_note_delete", { deckId: 7, id: 3 });

    // The whole list in the order the reader put it, passed through untouched: `sort_order` is
    // rewritten from this array's positions, so a wrapper that sorted or deduped here would
    // rearrange a deck's notes behind the reader's back.
    await ipc.deckNoteReorder(7, [3, 1, 2]);
    expect(invoke).toHaveBeenLastCalledWith("deck_note_reorder", { deckId: 7, ids: [3, 1, 2] });

    // **The one read in the family that is not deck-scoped**, and the second shape. A card
    // opened from the collection or from search has no deck in hand, so the row carries the deck
    // it was found in — `deckName` is the field that would otherwise be missing, and a bare
    // `deckId` names nothing to a reader looking at five decks.
    const found: CardNote = {
      id: 3,
      deckId: 7,
      deckName: "Rakdos Sacrifice",
      title: "Mana base",
      body: "Fourteen sources is the floor.",
    };
    invoke.mockResolvedValue([found]);
    expect(await ipc.cardNotes("o-bolt")).toEqual([found]);
    expect(invoke).toHaveBeenLastCalledWith("card_notes", { oracleId: "o-bolt" });

    // **And the crate declares every one of them**, which is `combos_for_card`'s fence below
    // applied to a whole family at once. The expected list is read out of `ipc.ts` rather than
    // written down here, so this cannot pass by agreeing with itself; containment rather than
    // equality, `finishBearing`'s rule, since a command may declare `state` and never be sent
    // it. Both length guards are what stop a parser that found nothing from reading as a pass —
    // a `pub async fn` this parser cannot see is a green test over an empty list.
    expect(deckNotesRs.length).toBeGreaterThan(1_000);
    for (const command of [
      "deck_notes",
      "deck_note_create",
      "deck_note_update",
      "deck_note_delete",
      "deck_note_attach",
      "deck_note_detach",
      "deck_note_reorder",
      "card_notes",
    ]) {
      const sent = payloadKeys(ipcSource, command).map(snake);
      const declared = commandParams(deckNotesRs, command);
      expect(sent, `nothing parsed out of ipc.ts for \`${command}\``).not.toHaveLength(0);
      expect(
        declared,
        `\`${command}\` is not declared \`pub async fn\` in deck_notes.rs`,
      ).not.toHaveLength(0);
      for (const key of sent) {
        expect(declared, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(
          key,
        );
      }
    }
  });

  /**
   * The three import commands, and the one in the whole file that takes **no managed state**.
   *
   * `import_pick_file` touches no database and takes **no argument at all**, which is the whole
   * of its contract (issue #545): Rust opens the dialog and the file, so nothing this side sends
   * can name a path. It used to be `import_read_file(path)`, and a script in the page could hand
   * that any path on the disk. A wrapper that grew an argument again would type-check perfectly
   * and be the hole back — Tauri ignores an argument a command does not declare, so nothing at
   * runtime would say so either.
   *
   * The other two break the module's own patterns in opposite directions: `import_resolve`
   * takes a bare `lines` array where every other list-shaped read in this file wraps its payload
   * in `query` or `req`, and `deck_import_commit` takes `deckId` where the card writes beside it
   * take `deckId` too but spell their payload out field by field rather than as `items`.
   */
  it("sends every import command under the name its command declares", async () => {
    invoke.mockResolvedValue([]);
    await ipc.importResolve([{ name: "Sol Ring", setCode: null, collectorNumber: null }]);
    // `lines`, not `query` or `req` — and both hints travel as explicit `null`s, because Tauri
    // fills parameters by name and the preview must be able to say a hint was *given*.
    expect(invoke).toHaveBeenCalledWith("import_resolve", {
      lines: [{ name: "Sol Ring", setCode: null, collectorNumber: null }],
    });

    invoke.mockResolvedValue({ added: 100, removed: 0, categoriesCreated: 2 });
    const outcome = await ipc.deckImportCommit(4, "live", "merge", [
      { cardId: "p1", quantity: 1, categoryName: "Ramp" },
    ]);
    expect(invoke).toHaveBeenCalledWith("deck_import_commit", {
      deckId: 4,
      variant: "live",
      mode: "merge",
      items: [{ cardId: "p1", quantity: 1, categoryName: "Ramp" }],
    });
    // The three numbers the report is written from, read back rather than assumed: a mirror
    // typed `void` would throw away the whole of what an import has to say for itself.
    expect(outcome).toEqual({ added: 100, removed: 0, categoriesCreated: 2 });

    // An object since issue #555 — the text and the encoding the backend read it in, which is
    // what lets the dialog say a file was read as Windows-1252 rather than decoded lossily.
    invoke.mockResolvedValue({ text: "1 Sol Ring\n", encoding: "utf-8" });
    const file = await ipc.importPickFile();
    expect(invoke).toHaveBeenLastCalledWith("import_pick_file");
    expect(file).toEqual({ text: "1 Sol Ring\n", encoding: "utf-8" });
    // Cancel is an answer, not a rejection.
    invoke.mockResolvedValue(null);
    expect(await ipc.importPickFile()).toBeNull();
  });

  /**
   * **Issue #555's four new commands, each spelled the way the crate declares it.** Two of them
   * carry a `folderId`, and that is the name to watch: the Rust parameter is `folder_id`, Tauri
   * camel-cases a command's arguments, and a `folder_id` on this side would arrive as nothing — a
   * preview counted against the wrong folder, and a bulk move that files everything at the root.
   * `undoId` is the other: the parameter is `undo_id: u64`, and a misspelt key is a Tauri
   * deserialisation refusal on every Undo press, which the notice would word as the undo failing.
   */
  it("spells the preview, the two bulk writes and the undo the way the crate declares them", async () => {
    const items = [{ cardId: "c1", quantity: 2, finish: "nonfoil" as const }];
    invoke.mockResolvedValue({
      added: 0,
      updated: 1,
      removed: 0,
      copies: 2,
      leftInFolders: 0,
      undoId: null,
    });
    await ipc.collectionImportPreview(items, "set");
    expect(invoke).toHaveBeenCalledWith("collection_import_preview", {
      items,
      mode: "set",
      folderId: null,
    });
    expect(collectionRs).toMatch(
      /fn collection_import_preview\([^)]*\bitems\s*:\s*Vec<CollectionImportItem>\s*,\s*mode\s*:\s*String\s*,\s*folder_id\s*:\s*Option<i64>/s,
    );

    invoke.mockResolvedValue({ removed: 2, copies: 5, undoId: 3 });
    await ipc.collectionRemoveMany([4, 9]);
    expect(invoke).toHaveBeenCalledWith("collection_remove_many", { ids: [4, 9] });
    expect(collectionRs).toMatch(/fn collection_remove_many\([^)]*\bids\s*:\s*Vec<i64>/s);

    invoke.mockResolvedValue({ added: 2, copies: 3, refused: [], undoId: 5 });
    const entries = [
      { cardId: "c1", finish: "nonfoil" as const, quantity: 2 },
      { cardId: "c2", finish: "foil" as const, quantity: 1, folderId: 7 },
    ];
    await ipc.collectionAddMany(entries);
    expect(invoke).toHaveBeenCalledWith("collection_add_many", { items: entries });
    expect(collectionRs).toMatch(/fn collection_add_many\([^)]*\bitems\s*:\s*Vec<EntryInput>/s);

    const wishes = [
      { cardId: "c1", quantity: 1 },
      { oracleId: "o2", quantity: 2, folderId: 3 },
    ];
    await ipc.wishlistAddMany(wishes);
    expect(invoke).toHaveBeenCalledWith("wishlist_add_many", { items: wishes });
    expect(wishlistRs).toMatch(/fn wishlist_add_many\([^)]*\bitems\s*:\s*Vec<WishInput>/s);

    invoke.mockResolvedValue({ changes: [], undoId: 6 });
    await ipc.wishlistSetFolderMany([4, 9], 7);
    expect(invoke).toHaveBeenCalledWith("wishlist_set_folder_many", { ids: [4, 9], folderId: 7 });
    await ipc.wishlistSetFolderMany([4], null);
    expect(invoke).toHaveBeenCalledWith("wishlist_set_folder_many", { ids: [4], folderId: null });
    expect(wishlistFoldersRs).toMatch(
      /fn wishlist_set_folder_many\([^)]*\bids\s*:\s*Vec<i64>\s*,\s*folder_id\s*:\s*Option<i64>/s,
    );

    invoke.mockResolvedValue({ changes: [], undoId: 4 });
    await ipc.collectionSetFolderMany([4, 9], 7);
    expect(invoke).toHaveBeenCalledWith("collection_set_folder_many", { ids: [4, 9], folderId: 7 });
    await ipc.collectionSetFolderMany([4], null);
    expect(invoke).toHaveBeenCalledWith("collection_set_folder_many", { ids: [4], folderId: null });
    expect(collectionFoldersRs).toMatch(
      /fn collection_set_folder_many\([^)]*\bids\s*:\s*Vec<i64>\s*,\s*folder_id\s*:\s*Option<i64>/s,
    );

    invoke.mockResolvedValue({ scope: "collection", restored: 2 });
    expect(await ipc.bulkUndo(3)).toEqual({ scope: "collection", restored: 2 });
    expect(invoke).toHaveBeenCalledWith("bulk_undo", { undoId: 3 });
    expect(bulkUndoRs).toMatch(/fn bulk_undo\([^)]*\bundo_id\s*:\s*u64/s);
  });

  it("asks for a collection pre-warm with no arguments and reads back the queue size", async () => {
    invoke.mockResolvedValue(412);

    const queued = await ipc.prewarmCollection();

    // `prewarm_collection()` takes only the managed state, so an argument object here
    // would be a deserialization error rather than a type error.
    expect(invoke).toHaveBeenCalledWith("prewarm_collection");
    // The count is what was *queued*, not fetched — the command resolves as soon as the
    // background loop owns the batch.
    expect(queued).toBe(412);
  });

  /**
   * The error log's two commands, and the trap `prewarm_collection` documents above: a
   * command that takes no arguments must be invoked with none, or Tauri answers a
   * deserialization error rather than a type error the compiler could have caught.
   */
  /**
   * The marketplace setting and the two price-feed commands.
   *
   * `set_marketplace` and `marketplace_feed_refresh` both take one argument and they spell it
   * **differently** — `id` and `marketplace` — which is exactly the pair a copy-paste gets
   * wrong, and Tauri matches by name. `marketplace_feed_status` takes none at all, which is
   * `prewarm_collection`'s trap: an argument object there is a deserialization error rather
   * than a type error the compiler could have caught.
   */
  it("sends the marketplace commands under the names they declare", async () => {
    invoke.mockResolvedValue(undefined);
    await ipc.setMarketplace("cardkingdom");
    expect(invoke).toHaveBeenCalledWith("set_marketplace", { id: "cardkingdom" });

    invoke.mockResolvedValue({
      marketplace: "cardkingdom",
      fetchedAt: 1_800_000_000,
      feedBuiltAt: "2026-08-11 21:07:02",
      rowCount: 149_989,
    });
    const status = await ipc.marketplaceFeedRefresh("cardkingdom");
    expect(invoke).toHaveBeenCalledWith("marketplace_feed_refresh", {
      marketplace: "cardkingdom",
    });
    // The feed's own build stamp, which is not `fetchedAt` and is `null` for Mana Pool — a
    // mirror that dropped it would leave the panel unable to draw the difference at all.
    expect(status.feedBuiltAt).toBe("2026-08-11 21:07:02");

    invoke.mockResolvedValue([]);
    await ipc.marketplaceFeedStatus();
    expect(invoke).toHaveBeenCalledWith("marketplace_feed_status");
  });

  /**
   * The four Oracle-tag commands, and **three different spellings of "the ids I am asking
   * about"** between the two reads — `cardIds` for the printing-keyed one, `oracleIds` for the
   * oracle-keyed one, and neither for the status. They are the pair a copy-paste gets wrong,
   * Tauri matches by name, and the two take ids from *different columns*: sending an array of
   * `cards.id` under `oracleIds` deserializes perfectly and answers an empty slug list for every
   * one of them, which is indistinguishable from a card the taxonomy has nothing to say about.
   * That is the failure this test exists for — it is silent, and it degrades to the type-line
   * fallback rather than to an error anyone would see.
   */
  it("sends the tag reads under the id names their commands declare", async () => {
    invoke.mockResolvedValue([{ cardId: "p1", slugs: ["removal", "removal-creature"] }]);
    const printings = await ipc.oracleTagsForPrintings(["p1", "p2"]);
    expect(invoke).toHaveBeenCalledWith("oracle_tags_for_printings", { cardIds: ["p1", "p2"] });
    // `cardId`, echoed back — the field a mirror typed as `oracleId` would make into a lie the
    // caller has no way to notice, since both are opaque UUID strings.
    expect(printings).toEqual([{ cardId: "p1", slugs: ["removal", "removal-creature"] }]);

    invoke.mockResolvedValue([{ oracleId: "o1", slugs: [] }]);
    const cards = await ipc.oracleTagsForCards(["o1"]);
    expect(invoke).toHaveBeenCalledWith("oracle_tags_for_cards", { oracleIds: ["o1"] });
    // An empty `slugs` is an **answer**, not a miss: an untagged card, an id `cards` does not
    // have and a printing whose `oracle_id` is NULL all come back like this on purpose.
    expect(cards).toEqual([{ oracleId: "o1", slugs: [] }]);

    // An empty request is a real call and not something the wrapper may short-circuit — Rust
    // prepares no statement for it and answers `[]`, which is the whole of what it costs.
    invoke.mockResolvedValue([]);
    await ipc.oracleTagsForPrintings([]);
    expect(invoke).toHaveBeenCalledWith("oracle_tags_for_printings", { cardIds: [] });
  });

  /**
   * The status read, and the two traps in it.
   *
   * `oracle_tags_status` takes **no arguments** — `prewarm_collection`'s trap, where an argument
   * object is a deserialization error rather than a type error the compiler could have caught.
   * And the fields are the second half: `ingestedAt` and `checkedAt` are separate columns
   * because a 304 moves only the latter, so a mirror that folded them into one would make an
   * up-to-date taxonomy read as due on every launch and cost an API call per start.
   *
   * The refresh that used to share this case went with its wrapper on 2026-09-27 — nothing but
   * this file and one story ever called `ipc.oracleTagsRefresh`. Nothing on this side sends the
   * command any more, so there is no spelling of its `force` argument here to pin.
   */
  it("asks for the tag status with no arguments", async () => {
    const status = {
      updatedAt: "2026-08-11T09:04:16.113+00:00",
      ingestedAt: 1_800_000_000,
      checkedAt: 1_800_003_600,
      tagCount: 4_521,
      taggingCount: 229_633,
      stale: false,
      refreshing: false,
    };
    invoke.mockResolvedValue(status);

    const read = await ipc.oracleTagsStatus();

    expect(invoke).toHaveBeenCalledWith("oracle_tags_status");
    // Read back rather than assumed: every one of these is camelCase on the wire
    // (`#[serde(rename_all = "camelCase")]` on `OracleTagStatus`), and a field this side spells
    // `tag_count` is `undefined` with no type error anywhere.
    expect(read).toEqual(status);
    // The two stamps are apart by design — the ordinary state of a taxonomy whose last check
    // was a 304 — and nothing here may collapse them.
    expect(read.checkedAt).not.toBe(read.ingestedAt);
  });

  /**
   * The **art** taxonomy's status and progress, which are the oracle pair's shape under a
   * different command name and one different event channel — and that last one is the trap.
   *
   * `oracle-tags:progress` and `art-tags:progress` are two channels because either taxonomy may
   * be refreshing while the other is, so a listener wired to the wrong one is a progress bar that
   * never moves and never errors. Both payloads are the same `tags::TagProgress`, which is
   * exactly what makes the mistake invisible to the compiler.
   */
  it("reads the art tag status and listens on its own channel", async () => {
    const status = {
      updatedAt: "2026-08-20T09:12:44.207+00:00",
      ingestedAt: 1_800_000_000,
      checkedAt: 1_800_003_600,
      tagCount: 11_531,
      taggingCount: 475_163,
      stale: false,
      refreshing: false,
    };
    invoke.mockResolvedValue(status);

    expect(await ipc.artTagsStatus()).toEqual(status);
    expect(invoke).toHaveBeenCalledWith("art_tags_status");

    let emit: ((evt: { payload: ArtTagProgressEvent }) => void) | undefined;
    listen.mockImplementation(
      (_name: string, handler: (evt: { payload: ArtTagProgressEvent }) => void) => {
        emit = handler;
        return Promise.resolve(vi.fn());
      },
    );
    const heard: ArtTagProgressEvent[] = [];

    await ipc.onArtTagProgress((e) => heard.push(e));
    emit?.({ payload: { phase: "downloading", done: 512_000, total: 12_544_874 } });

    expect(listen).toHaveBeenCalledWith("art-tags:progress", expect.any(Function));
    expect(heard).toEqual([{ phase: "downloading", done: 512_000, total: 12_544_874 }]);
  });

  /**
   * The five tag commands the Tags page is built out of, and **three different argument shapes
   * between them** — the family a copy-paste gets wrong in a way nothing type-checks.
   *
   * `tag_search` takes three, `tag_children` takes a namespace and a nullable slug, and the mute
   * pair takes `tagId` — snake_case `tag_id` on the Rust side, so a wrapper that sent `tag_id`
   * deserializes to nothing and the mute silently never lands. `tags_muted` takes none at all,
   * which is `prewarm_collection`'s trap: an argument object is a deserialization error rather
   * than something the compiler could have caught.
   */
  it("sends the tag reads and the mute pair under the argument names their commands declare", async () => {
    invoke.mockResolvedValue([]);

    await ipc.tagSearch("dog", "both", 25);
    expect(invoke).toHaveBeenCalledWith("tag_search", {
      text: "dog",
      namespace: "both",
      limit: 25,
    });

    // **`null` must travel as a key.** The roots are what an absent slug means, and Tauri fills
    // `Option<String>` by name — a wrapper that omitted the key would still resolve, and would
    // answer the roots when a rail asked for a named parent's children only by accident.
    await ipc.tagChildren("art", null);
    expect(invoke).toHaveBeenCalledWith("tag_children", { namespace: "art", slug: null });
    await ipc.tagChildren("art", "dog");
    expect(invoke).toHaveBeenCalledWith("tag_children", { namespace: "art", slug: "dog" });

    invoke.mockResolvedValue(undefined);
    await ipc.tagMute("oracle", "b8f1", "removal");
    expect(invoke).toHaveBeenCalledWith("tag_mute", {
      namespace: "oracle",
      tagId: "b8f1",
      slug: "removal",
    });
    // The unmute drops `slug` and keeps the other two: the row is keyed on the pair, and the
    // slug it stored was only ever there so Settings could name it.
    await ipc.tagUnmute("oracle", "b8f1");
    expect(invoke).toHaveBeenCalledWith("tag_unmute", { namespace: "oracle", tagId: "b8f1" });

    invoke.mockResolvedValue([{ namespace: "art", tagId: "b8f1", slug: "dog", mutedAt: 1 }]);
    const muted = await ipc.tagsMuted();
    expect(invoke).toHaveBeenCalledWith("tags_muted");
    // Read back rather than assumed: `tag_id` and `muted_at` are camelCase on the wire, and a
    // mirror that spelled either the column's way would be `undefined` with no type error.
    expect(muted).toEqual([{ namespace: "art", tagId: "b8f1", slug: "dog", mutedAt: 1 }]);
  });

  /**
   * Three of the combo feed's five commands, and **the id name is the trap** — the one this file
   * exists for. The fourth, `combos_clear`, is the case below: it carries nothing at all, which
   * is a different trap and gets a different assertion. The fifth is `combos_for_card`, two cases
   * below, whose name is this one's with a letter taken off — so the two are pinned apart there
   * as well as pinned individually here.
   *
   * `combos_for_cards` declares `card_ids: Vec<String>`, which Tauri fills from `cardIds`, exactly
   * as `oracle_tags_for_printings` does. A wrapper sending `card_ids`, or `cards`, or `ids` is a
   * deserialization error with no type error anywhere on this side — and the *silent* half is
   * worse than the loud one: a combo read that never lands leaves the bracket advisory saying the
   * deck has no combos, which is indistinguishable from a deck that really has none.
   *
   * `combos_status` takes **no arguments** (`prewarm_collection`'s trap: an argument object is a
   * deserialization error rather than something the compiler could have caught), and
   * `combos_refresh` spells its one argument `force`, as `sync_run` and both tag refreshes do.
   *
   * The figures below are fixtures and not measurements — the one measured number in this test is
   * the feed's compressed size in the progress case that follows.
   */
  it("sends the combo commands under the names they declare, and the ids under `cardIds`", async () => {
    const status = {
      combos: 1_200,
      cards: 2_800,
      stamp: "2026-08-27T03:12:44Z",
      fetchedAt: 1_800_000_000,
      checkedAt: 1_800_003_600,
      stale: false,
    };
    invoke.mockResolvedValue(status);

    const read = await ipc.combosStatus();

    expect(invoke).toHaveBeenCalledWith("combos_status");
    // Read back rather than assumed: every field is camelCase on the wire, and one spelled
    // `fetched_at` here is `undefined` with no type error anywhere — which reads as "never
    // ingested" and would put the Settings panel's honest copy on an up-to-date table.
    expect(read).toEqual(status);
    // The two stamps are apart by design — a 304 moves `checkedAt` and not `fetchedAt` — and
    // nothing here may collapse them.
    expect(read.checkedAt).not.toBe(read.fetchedAt);

    // A database that has never ingested the feed: `null` rather than `0`, because "never
    // fetched" and "fetched nothing" are two states and only the first is the supported one the
    // bracket estimate drops a signal for.
    invoke.mockResolvedValue({
      combos: 0,
      cards: 0,
      stamp: null,
      fetchedAt: null,
      checkedAt: null,
      stale: true,
    });
    const cold = await ipc.combosStatus();
    expect(cold.fetchedAt).toBeNull();
    expect(cold.combos).toBe(0);

    invoke.mockResolvedValue(status);
    await ipc.combosRefresh(true);
    expect(invoke).toHaveBeenCalledWith("combos_refresh", { force: true });
    // `false` must travel as a key: Tauri fills parameters by name and an absent one is a
    // refusal, not a default.
    await ipc.combosRefresh(false);
    expect(invoke).toHaveBeenCalledWith("combos_refresh", { force: false });

    const combo = {
      id: "1957-4050-7918--204",
      bracketTag: "R",
      cards: ["Thassa's Oracle", "Demonic Consultation"],
      templateCount: 0,
      produces: "Win the game",
      popularity: 9_001,
    };
    invoke.mockResolvedValue([combo]);

    const found = await ipc.combosForCards(["p1", "p2"]);

    expect(invoke).toHaveBeenCalledWith("combos_for_cards", { cardIds: ["p1", "p2"] });
    // `bracketTag` and `templateCount` are the two the estimator reads: the letter is the floor
    // and `0` is what makes the combo count toward it at all. A mirror that dropped either would
    // leave the advisory drawing combos that raise nothing.
    expect(found).toEqual([combo]);

    // An empty request is a real call and not something the wrapper may short-circuit — a deck
    // with no countable piles asks, and Rust answers `[]`.
    invoke.mockResolvedValue([]);
    await ipc.combosForCards([]);
    expect(invoke).toHaveBeenCalledWith("combos_for_cards", { cardIds: [] });
  });

  /**
   * The fourth combo command, whose whole contract is that it carries **nothing**.
   *
   * `combos_clear` declares no parameters, so this is `prewarm_collection`'s trap and
   * `combos_status`' assertion one command over: Tauri deserializes the argument object into the
   * command's parameters, and a command with none refuses an object it never declared rather
   * than ignoring it. `invoke("combos_clear", {})` is therefore a rejection with no type error
   * anywhere on this side — and the press it breaks is the pair, so the tables would be left
   * standing and the forced refresh after them would find nothing to do.
   *
   * The answer read back is the never-ingested {@link ComboStatus} — two zeros, three `null`s
   * and `stale: true` — which is the same shape `combos_status` gives on a database that has
   * never fetched the file, and it is checked field by field for that case's reason: one field
   * spelled `fetched_at` here is `undefined` with no type error, and `undefined` reads as
   * "never ingested" whether or not the clear actually ran.
   */
  it("sends `combos_clear` under its own name, with no arguments object at all", async () => {
    const cleared = {
      combos: 0,
      cards: 0,
      stamp: null,
      fetchedAt: null,
      checkedAt: null,
      stale: true,
    };
    invoke.mockResolvedValue(cleared);

    const after = await ipc.combosClear();

    // One argument and not two. `toHaveBeenCalledWith` is exact about arity, which is the whole
    // of what this line is for: an `{}` sent beside the name would satisfy every other
    // assertion in this case and fail only in the running app.
    expect(invoke).toHaveBeenCalledWith("combos_clear");
    expect(after).toEqual(cleared);
    // Zeros for the counts and `null` for all three stamps, which is the distinction
    // `ComboStatus.fetchedAt` exists to keep: "never fetched" is not "fetched nothing", and this
    // is the one command that puts a database back in the first of those on purpose.
    expect(after.combos).toBe(0);
    expect(after.cards).toBe(0);
    expect(after.stamp).toBeNull();
    expect(after.fetchedAt).toBeNull();
    expect(after.checkedAt).toBeNull();
    expect(after.stale).toBe(true);

    // The press is a pair and the order is load-bearing: the forced refresh after the clear is
    // what re-downloads, and it downloads rather than being told 304 because
    // `combos::conditional_etag` replays the stored ETag only when there are rows behind it.
    await ipc.combosRefresh(true);
    expect(invoke.mock.calls).toEqual([["combos_clear"], ["combos_refresh", { force: true }]]);
  });

  /**
   * The fifth combo command, whose **name is the fourth one's with a letter taken off**.
   *
   * `combos_for_card` and `combos_for_cards` are opposite questions over one table — which
   * combos a pile of printings fully *contains* (the deck advisory) against what one card is
   * *part of* — and a wrapper that routed either to the other's name would be answered rather
   * than rejected. That is the worst shape a drift can take here: the deck read handed an oracle
   * id in place of `card_ids` deserialises nothing and the dialog draws an empty list, which is
   * exactly what a card in no combo looks like. So the two names are asserted together, in one
   * `invoke.mock.calls` comparison, rather than each on its own.
   *
   * **`cardCount: null` is the case a number alone would pass over.** The Rust parameter is
   * `Option<i64>`, `null` is how `None` is spelled on the wire, and Tauri fills parameters *by
   * name* — so a mapper that dropped the key when there was no size filter (`...(size && {
   * cardCount: size })` is the shape that writes itself) would be a rejection on every
   * unfiltered read, which is the read the dialog opens on. A test that only ever sent a number
   * would be green the whole time.
   *
   * **`search: null` is that trap a second time and it is the newer of the two** (2026-09-08).
   * `Option<String>` this time, and the shape that writes itself is worse than `cardCount`'s
   * because it *reads* correctly: `...(term && { search: term })` folds the empty box away, which
   * is exactly the fold the key helper performs one file over — and here it produces an object
   * Tauri refuses on every unsearched read, i.e. on the read the dialog opens on and returns to
   * every time the reader clears the box. So the assertion below is on the **key set**, not on
   * the object: `toHaveBeenCalledWith` compares the way `toEqual` does and cannot tell a key
   * holding `undefined` from a key that is not there.
   *
   * `ownedOnly: false` carries the same trap one field over and is `combos_refresh`'s `force`
   * argument again: an absent boolean is a refusal, not a default.
   *
   * **A third read sends a real term**, because the two failures are opposite: a wrapper that
   * hard-coded `search: null` would satisfy every assertion the unsearched case makes, and the
   * symptom — a search box that narrows nothing while the caption keeps changing — is a bug in
   * the dialog everywhere except where it is.
   *
   * The answer is read back through a typed local rather than asserted as an opaque blob,
   * because that is the half `tsc` can see: every field named below has to exist on
   * {@link CardCombosPage}, so a mirror spelling `owned_total` or `by_card_count` the column's
   * way fails the build rather than reaching a caption as `undefined`.
   */
  it("sends `combos_for_card` with `search` and `cardCount` null as explicit keys", async () => {
    const page = {
      total: 41,
      matching: 12,
      ownedTotal: 3,
      byCardCount: [
        { cards: 2, combos: 12 },
        { cards: 3, combos: 29 },
      ],
      combos: [
        {
          id: "1957-4050-7918--204",
          bracketTag: "R",
          cardCount: 2,
          templateCount: 0,
          identity: "UB",
          produces: "Win the game",
          description: "1. Cast Demonic Consultation naming a card not in your deck.",
          easyPrerequisites: "All permanents are untapped.",
          notablePrerequisites: "Thassa's Oracle is on the battlefield.",
          manaNeeded: "{U}{B}",
          popularity: 9_001,
          pieces: [
            {
              oracleId: "oracle-thassa",
              name: "Thassa's Oracle",
              quantity: 1,
              mustBeCommander: false,
              cardId: "printing-thassa",
              owned: 2,
            },
            {
              oracleId: "oracle-consultation",
              name: "Demonic Consultation",
              quantity: 1,
              mustBeCommander: false,
              // A piece the corpus has never synced: no printing to address, no picture, and
              // the feed's own spelling is the whole of what the row can draw.
              cardId: null,
              owned: 0,
            },
          ],
        },
      ],
    };
    invoke.mockResolvedValue(page);

    // The unfiltered read the dialog opens on — an empty search, a size filter of `null` and the
    // owned box off.
    const opened: CardCombosPage = await ipc.combosForCard({
      oracleId: "oracle-thassa",
      search: null,
      cardCount: null,
      ownedOnly: false,
      limit: 20,
      offset: 0,
    });

    expect(invoke).toHaveBeenCalledWith("combos_for_card", {
      oracleId: "oracle-thassa",
      search: null,
      cardCount: null,
      ownedOnly: false,
      limit: 20,
      offset: 0,
    });
    // Said again, and not as ceremony: `toHaveBeenCalledWith` compares the way `toEqual` does,
    // which treats a key holding `undefined` as a key that is not there. A mapper writing
    // `cardCount: size ?? undefined` — or `...(term && { search: term })`, which is the shape
    // that writes itself for a search box — would therefore satisfy the assertion above while
    // sending an object Tauri refuses. These lines are about the keys *existing* and about them
    // holding `null` rather than `undefined`, which is the distinction the wire actually has.
    const sent = invoke.mock.calls[0][1] as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual([
      "cardCount",
      "limit",
      "offset",
      "oracleId",
      "ownedOnly",
      "search",
    ]);
    expect(sent.cardCount).toBeNull();
    expect(sent.search).toBeNull();

    // Read back through the typed local: the three totals are three different questions —
    // `total` is the card's whole match set, `matching` is what the pager pages through, and
    // `ownedTotal` is a share of `total` and never of `matching`.
    expect(opened.total).toBe(41);
    expect(opened.matching).toBe(12);
    expect(opened.ownedTotal).toBe(3);
    // The census is over the **searched** set — which on this read is the whole set, because
    // nothing was searched — so its buckets sum past `matching` rather than to it. A bucket list
    // that agreed with the filtered count would be the client-side filter this key exists to
    // prevent, arriving through the back door. (Under a term the sum tracks the searched set
    // instead, and it is the *facets* that follow the subject: see `CardCombosPage` in `ipc.ts`.)
    expect(opened.byCardCount.map((b) => b.cards)).toEqual([2, 3]);
    expect(opened.byCardCount.reduce((n, b) => n + b.combos, 0)).toBe(41);
    // The piece fields nothing else in this file names. `mustBeCommander` is the column the
    // ingest has always stored and no shape carried until now, and `owned` is a count across
    // every printing and finish — `0` is an answer, so a mirror dropping it would read as
    // "owns none" on a card the reader has four of, with nothing red anywhere.
    const [thassa, consultation] = opened.combos[0].pieces;
    expect(thassa.mustBeCommander).toBe(false);
    expect(thassa.owned).toBe(2);
    expect(thassa.cardId).toBe("printing-thassa");
    // The unsynced piece keeps its name and loses everything a printing would have given it.
    expect(consultation.cardId).toBeNull();
    expect(consultation.name).toBe("Demonic Consultation");

    // A narrowed read: the size comes from a bucket and the owned box is on. Still no term, so
    // `search` has to travel as `null` here too rather than being dropped once something else is
    // set — a mapper spreading only the fields that are "on" would pass the first assertion and
    // fail this one.
    invoke.mockResolvedValue({ ...page, matching: 12, combos: [] });
    await ipc.combosForCard({
      oracleId: "oracle-thassa",
      search: null,
      cardCount: 2,
      ownedOnly: true,
      limit: 20,
      offset: 20,
    });
    expect(invoke).toHaveBeenLastCalledWith("combos_for_card", {
      oracleId: "oracle-thassa",
      search: null,
      cardCount: 2,
      ownedOnly: true,
      limit: 20,
      offset: 20,
    });

    // A searched read — the opposite failure to the two above. A wrapper hard-coding
    // `search: null`, or dropping `q.search` on the floor, satisfies every assertion so far and
    // ships a search box that narrows nothing; only a call carrying a real term can see it.
    // The term is a substring and is sent **as typed**: no trimming, no lower-casing, no `%`
    // wrapping. Case-insensitivity and the substring match are the backend's, and a wrapper that
    // pre-cooked the string would be doing half of a job the SQL does the whole of.
    invoke.mockResolvedValue({ ...page, matching: 1, ownedTotal: 1, combos: [] });
    await ipc.combosForCard({
      oracleId: "oracle-thassa",
      search: "Thassa",
      cardCount: null,
      ownedOnly: false,
      limit: 20,
      offset: 0,
    });
    expect(invoke).toHaveBeenLastCalledWith("combos_for_card", {
      oracleId: "oracle-thassa",
      search: "Thassa",
      cardCount: null,
      ownedOnly: false,
      limit: 20,
      offset: 0,
    });
    const searched = invoke.mock.calls[2][1] as Record<string, unknown>;
    expect(searched.search).toBe("Thassa");
    // And `cardCount` is still an explicit `null` beside it: the two `Option`s are independent,
    // so a term must not smuggle a size away.
    expect(Object.keys(searched)).toContain("cardCount");
    expect(searched.cardCount).toBeNull();

    // **The two reads are pinned apart, not just each pinned.** One character between the two
    // command names, and a wrapper sending either under the other's would be answered — the
    // wrong question, correctly, with an empty list at the end of it.
    invoke.mockResolvedValue([]);
    await ipc.combosForCards(["p1"]);
    expect(invoke.mock.calls.map((c) => c[0])).toEqual([
      "combos_for_card",
      "combos_for_card",
      "combos_for_card",
      "combos_for_cards",
    ]);
  });

  /**
   * The combo feed's own progress channel, which is the mistake the compiler cannot see.
   *
   * `combos:progress` sits beside `marketplace:progress`, `oracle-tags:progress` and
   * `art-tags:progress`, and every one of those payloads is `{ phase, done, total }` — so a
   * listener wired to the wrong channel is a progress line that never moves and never errors.
   */
  it("listens for combo progress on its own channel", async () => {
    let emit: ((evt: { payload: ComboProgress }) => void) | undefined;
    listen.mockImplementation(
      (_name: string, handler: (evt: { payload: ComboProgress }) => void) => {
        emit = handler;
        return Promise.resolve(vi.fn());
      },
    );
    const heard: ComboProgress[] = [];

    await ipc.onCombosProgress((e) => heard.push(e));
    // 27 542 314 is the feed's measured compressed size (2026-08-27), so `total` is bytes in this
    // phase and variants in `ingesting` — two counts on one pair of fields.
    emit?.({ payload: { phase: "downloading", done: 1_048_576, total: 27_542_314 } });

    expect(listen).toHaveBeenCalledWith("combos:progress", expect.any(Function));
    expect(heard).toEqual([{ phase: "downloading", done: 1_048_576, total: 27_542_314 }]);
  });

  /**
   * A tag-filtered search, in the shape the request really goes out in.
   *
   * **`artTags`, `oracleTags` and `artWeightFloor` are pinned by a Rust end-to-end JSON test**
   * (`search::tests`), and a misspelling on this side is an *ignored unknown key* rather than an
   * error — the search would simply not narrow, and the wall would look like a filter that found
   * a lot of matches. The nested `include`/`exclude` are the same trap one level down.
   */
  it("sends the tag filters under the keys the request deserializes", async () => {
    invoke.mockResolvedValue({ items: [], total: 0, totalIsCapped: false });

    await ipc.searchCards({
      artTags: { include: ["dog"], exclude: ["skeleton"] },
      oracleTags: { include: ["ramp"] },
      artWeightFloor: "strong",
      limit: 60,
      offset: 0,
    });

    expect(invoke).toHaveBeenCalledWith("search_cards", {
      req: {
        artTags: { include: ["dog"], exclude: ["skeleton"] },
        oracleTags: { include: ["ramp"] },
        artWeightFloor: "strong",
        limit: 60,
        offset: 0,
      },
    });
  });

  /**
   * The printings list's grouping — one of the settings that carry no struct at all, and the
   * pair a copy of the marketplace one gets wrong. (There are four of them now; the header of
   * `ipc.ts` is where the list lives, and this test is about one pair's argument names rather
   * than about the count.)
   *
   * `set_marketplace` spells its single argument `id` and `set_printing_group_by` spells its
   * own `mode`; Tauri matches by name, so the wrapper copied from the neighbour two lines up
   * is a runtime deserialization error with no type error anywhere. And `printing_group_by`
   * takes none at all — `prewarm_collection`'s trap, in the module that added the pair.
   */
  it("sends the printings grouping under `mode` and reads it back with no arguments", async () => {
    invoke.mockResolvedValue("set");

    const mode = await ipc.printingGroupBy();

    expect(invoke).toHaveBeenCalledWith("printing_group_by");
    // A bare string, not a narrowed union: the row may have been written by a build that
    // offered a mode this one does not, and it has to reach `isPrintingGroupBy` as what it is.
    expect(mode).toBe("set");

    invoke.mockResolvedValue(undefined);
    await ipc.setPrintingGroupBy("price");
    expect(invoke).toHaveBeenCalledWith("set_printing_group_by", { mode: "price" });
  });

  /**
   * The decks page's folder tree — the **first stored preference in this file that carries a
   * struct**, and the settings write with the most ways to get the wire wrong.
   *
   * Three of them, none caught by either compiler. `set_deck_folder_pane(width, collapsed)` takes
   * **two** arguments where most of this family takes one, so a wrapper that reached for the
   * neighbour's shape and sent `{ pane: … }` — the shape the *read* answers in, and therefore the
   * plausible mistake — is a parameter Tauri cannot fill and a runtime rejection. A wrapper that
   * spelled the second argument as the thing it is about rather than as the thing it is
   * (`folded`, `open`, `railed`) is the same rejection, silently, on a press whose whole contract
   * is that a refusal is *not* surfaced — see `useFolderPane`, which swallows it. And
   * `deck_folder_pane` takes **no arguments at all**, which is `prewarm_collection`'s trap: an
   * argument object sent to a command that declares only the managed state is a deserialization
   * error and not a type error.
   *
   * The crate is read for both parameter names rather than trusted, and read by *name* rather
   * than by type: how wide a column is could honestly be stored as any of several numbers, and a
   * fence that pinned `i64` would go red for a change that broke nothing.
   */
  it("reads the folder pane with no arguments and writes both of its fields by name", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(deckpaneRs.length).toBeGreaterThan(1_000);

    const stored = { width: 288, collapsed: true };
    invoke.mockResolvedValue(stored);
    const pane = await ipc.deckFolderPane();
    expect(invoke).toHaveBeenCalledWith("deck_folder_pane");
    expect(pane).toEqual(stored);
    expect(deckpaneRs).toContain("fn deck_folder_pane(");

    invoke.mockResolvedValue(undefined);
    await ipc.setDeckFolderPane(288, true);
    expect(invoke).toHaveBeenCalledWith("set_deck_folder_pane", { width: 288, collapsed: true });
    expect(deckpaneRs).toMatch(/fn set_deck_folder_pane\([^)]*\bwidth\s*:/s);
    expect(deckpaneRs).toMatch(/fn set_deck_folder_pane\([^)]*\bcollapsed\s*:\s*bool/s);

    // **`null` is an answer and not a missing field.** It is what the row says on a database
    // nobody has dragged, and it has to reach this side as itself — a mirror that typed `width`
    // as a bare `number` would make `?? DEFAULT_FOLDER_TREE_WIDTH_PX` unreachable code on one
    // side of the wire and a `null` width on the other.
    invoke.mockResolvedValue({ width: null, collapsed: false });
    expect(await ipc.deckFolderPane()).toEqual({ width: null, collapsed: false });
  });

  /**
   * The home page's two stored settings — the **eleventh and twelfth** `app_meta` rows, and the
   * one above's traps arriving in a second family.
   *
   * Both reads take **no arguments at all**, which is `prewarm_collection`'s trap: an argument
   * object sent to a command that declares only the managed state is a deserialization error and
   * not a type error. Both writes take exactly one, and each is a name a wrapper could plausibly
   * get wrong from its own side of the wire — `set_home_layout` carries the *document* the read
   * answers with, so `{ home: … }`, `{ widgets: … }` and `{ value: … }` all read perfectly at the
   * call site and are all a parameter Tauri cannot fill.
   *
   * **`startView` is typed `string` and that is the assertion, not an oversight.** The vocabulary
   * of views is TypeScript's — `startview.rs` refuses a blank and validates nothing else — so a
   * word a *newer* build wrote has to reach this side as itself and degrade to the default in
   * `features/home`, where a union here would have made it unparseable instead.
   */
  it("reads both home settings with no arguments and writes each under its own name", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(homeRs.length, "home.rs was not read").toBeGreaterThan(1_000);
    expect(startviewRs.length, "startview.rs was not read").toBeGreaterThan(1_000);

    // An unknown `kind` and an opaque `config`, deliberately: what a build cannot draw it must
    // still hand back, so the round trip below is the one this pair exists to keep honest. Version
    // 2's geometry and the version-1 `span` ride along, because both are what the page writes.
    const layout = {
      version: 2,
      widgets: [
        {
          id: "w1",
          kind: "somethingFromTheFuture",
          x: 5,
          y: 9,
          w: 6,
          h: 3,
          span: 2,
          config: { keep: [1, 2, 3] },
        },
      ],
    };
    invoke.mockResolvedValue(layout);
    expect(await ipc.homeLayout()).toEqual(layout);
    expect(invoke).toHaveBeenCalledWith("home_layout");
    expect(homeRs).toContain("fn home_layout(");

    invoke.mockResolvedValue(undefined);
    await ipc.setHomeLayout(layout);
    expect(invoke).toHaveBeenCalledWith("set_home_layout", { layout });
    expect(homeRs).toMatch(/fn set_home_layout\([^)]*\blayout\s*:/s);

    invoke.mockResolvedValue("someViewFromTheFuture");
    const view = await ipc.startView();
    expect(invoke).toHaveBeenCalledWith("start_view");
    expect(view).toBe("someViewFromTheFuture");
    expect(startviewRs).toContain("fn start_view(");

    invoke.mockResolvedValue(undefined);
    await ipc.setStartView("decks");
    expect(invoke).toHaveBeenCalledWith("set_start_view", { view: "decks" });
    expect(startviewRs).toMatch(/fn set_start_view\([^)]*\bview\s*:/s);
  });

  /**
   * **The cell grid's three new widgets' wire** — the Recently viewed pair, Set completion and
   * Price movers — pinned on the day they were written, one case because they are one page's
   * worth of commands.
   *
   * Three traps, one per command family, and none of them visible to either compiler.
   * `record_recent_card` takes a card id, and its neighbours on the card surface take `id`
   * (`card_tcgplayer_ids`) or `oracleId` (`combos_for_card`) — a wrapper copied from either line
   * sends a key Tauri cannot map onto `card_id`, and because the caller deliberately ignores this
   * write's refusal, the symptom is a widget that never fills rather than an error. `set_completion`
   * takes **no arguments**, `home_layout`'s trap: an argument object sent to a command that
   * declares only the managed state is a deserialisation error. And `price_movers` is four
   * arguments of which three are bare strings side by side, `collection_breakdown`'s trap
   * tripled: a wrapper that swapped `window` and `direction` type-checks and is refused in words
   * about a window nobody asked for.
   *
   * The crate is read for each declaration by name, with the same signature regex the home
   * page's five reads use and for its reason — a read here is as likely to be
   * `#[tauri::command(async)] pub fn` as `pub async fn`.
   */
  it("sends the new widgets' reads and the recently viewed write under the names their commands declare", async () => {
    // A pass must never be able to mean "the crate was never read".
    for (const [name, src] of [
      ["recent_cards.rs", recentCardsRs],
      ["set_completion.rs", setCompletionRs],
      ["price_history.rs", priceHistoryRs],
      ["new_printings.rs", newPrintingsRs],
    ] as const) {
      expect(src.length, `${name} was not read`).toBeGreaterThan(1_000);
    }
    const declares = (src: string, command: string, param: string) =>
      expect(src, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );

    invoke.mockResolvedValue([]);
    await ipc.recentCards(8);
    expect(invoke).toHaveBeenCalledWith("recent_cards", { limit: 8 });
    declares(recentCardsRs, "recent_cards", "limit");

    invoke.mockResolvedValue(undefined);
    await ipc.recordRecentCard("bolt-lea");
    expect(invoke).toHaveBeenCalledWith("record_recent_card", { cardId: "bolt-lea" });
    declares(recentCardsRs, "record_recent_card", "card_id");

    invoke.mockResolvedValue([]);
    await ipc.setCompletion();
    expect(invoke).toHaveBeenCalledWith("set_completion");
    expect(setCompletionRs).toContain("fn set_completion(");

    invoke.mockResolvedValue({ movers: [], since: null, days: 0 });
    await ipc.priceMovers("30d", "down", "manapool", 12);
    expect(invoke).toHaveBeenCalledWith("price_movers", {
      window: "30d",
      direction: "down",
      marketplace: "manapool",
      limit: 12,
    });
    for (const param of ["window", "direction", "marketplace", "limit", "scope"]) {
      declares(priceHistoryRs, "price_movers", param);
    }

    // **The scope (issue #906) is a fifth argument and only when given**: an unscoped read stays
    // the exact four-key request it always was, and a scoped one carries the struct under `scope`
    // — `#[serde(default)]` on every field, so the struct's own names are pinned by the walk.
    const scope = {
      collectionFolders: [0, 7],
      wishlistFolders: [3],
      cards: ["bolt-lea"],
      printings: [{ cardId: "ring-lea", finish: "foil" as const }],
    };
    await ipc.priceMovers("7d", "both", "tcgplayer", 100, scope);
    expect(invoke).toHaveBeenLastCalledWith("price_movers", {
      window: "7d",
      direction: "both",
      marketplace: "tcgplayer",
      limit: 100,
      scope,
    });
    expect(Object.keys(invoke.mock.calls[invoke.mock.calls.length - 2][1] as object)).not.toContain(
      "scope",
    );

    // The watch list the snapshots read — `record_recent_card`'s trap: the ids must reach
    // `card_ids`, and a wrapper that sent `ids` would be refused at the door.
    invoke.mockResolvedValue(undefined);
    await ipc.setPriceWatch(["bolt-lea", "ring-lea"]);
    expect(invoke).toHaveBeenLastCalledWith("set_price_watch", {
      cardIds: ["bolt-lea", "ring-lea"],
    });
    declares(priceHistoryRs, "set_price_watch", "card_ids");

    // The movers popup's read (issue #515) — `record_recent_card`'s trap and `price_movers`' at
    // once: the card id must reach `card_id`, and `finish` and `marketplace` are bare strings side
    // by side, so a wrapper that swapped them type-checks and answers an unpriced history.
    invoke.mockResolvedValue({ points: [], now: null, today: 0 });
    await ipc.priceHistory("bolt-lea", "foil", "cardkingdom");
    expect(invoke).toHaveBeenCalledWith("price_history", {
      cardId: "bolt-lea",
      finish: "foil",
      marketplace: "cardkingdom",
    });
    for (const param of ["card_id", "finish", "marketplace"]) {
      declares(priceHistoryRs, "price_history", param);
    }

    /**
     * **Eight arguments, three of them bare booleans side by side** — `price_movers`' own trap
     * one worse. A wrapper that swapped `includeTheory` and `includeBasics` type-checks, is
     * refused by nothing, and answers a feed that hides theory cards and shows basic lands: a
     * list that is wrong in both directions at once and looks perfectly ordinary.
     */
    invoke.mockResolvedValue({
      printings: [],
      decksWatched: 0,
      since: "2026-06-22",
      oldest: null,
      seenAt: null,
    });
    await ipc.newPrintings("chosen", [3, 7], 90, ["en", "ja"], false, true, false, 100);
    expect(invoke).toHaveBeenCalledWith("new_printings", {
      scope: "chosen",
      deckIds: [3, 7],
      days: 90,
      langs: ["en", "ja"],
      includeVirtual: false,
      includeTheory: true,
      includeBasics: false,
      limit: 100,
    });
    for (const param of [
      "scope",
      "deck_ids",
      "days",
      "langs",
      "include_virtual",
      "include_theory",
      "include_basics",
      "limit",
    ]) {
      declares(newPrintingsRs, "new_printings", param);
    }

    invoke.mockResolvedValue(undefined);
    await ipc.markNewPrintingsSeen(1_700_000_000);
    expect(invoke).toHaveBeenCalledWith("mark_new_printings_seen", { at: 1_700_000_000 });
    declares(newPrintingsRs, "mark_new_printings_seen", "at");
  });

  /**
   * **The Collection value graph's read** (user schema v50), pinned beside the movers' on the day
   * it was written — its own case rather than a line in the one above, because its crate is its
   * own file and a pass there must never mean this one was not read.
   *
   * The trap is the one every read on this page has: `invoke` matches by name, and a key Tauri
   * cannot map onto a parameter is a deserialisation error with no type error anywhere. It is
   * sharper here than it looks. The command takes `marketplace` as an `Option`, so a wrapper that
   * spelled it `market` is **not** refused — the crate reads `None`, prices at TCGplayer, and a
   * Cardmarket reader's graph ends on a dollar figure beside a Collection value widget quoting
   * euros, which is exactly the disagreement the live point exists to rule out.
   */
  it("sends the value graph's split and marketplace under the names its command declares", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(valueHistoryRs.length, "value_history.rs was not read").toBeGreaterThan(1_000);
    const declares = (param: string) =>
      expect(valueHistoryRs, `\`collection_value_history\` declares no \`${param}\``).toMatch(
        new RegExp(`fn collection_value_history\\([^)]*\\b${param}\\s*:`, "s"),
      );

    invoke.mockResolvedValue({ buckets: [], points: [], today: 0 });
    await ipc.collectionValueHistory("color", "cardmarket");
    expect(invoke).toHaveBeenCalledWith("collection_value_history", {
      split: "color",
      marketplace: "cardmarket",
    });
    declares("split");
    declares("marketplace");
  });

  /** The Wishlist value graph's read (issue #1378) — the case above, for its sibling command. */
  it("sends the wishlist graph's split and marketplace under the names its command declares", async () => {
    const declares = (param: string) =>
      expect(valueHistoryRs, `\`wishlist_value_history\` declares no \`${param}\``).toMatch(
        new RegExp(`fn wishlist_value_history\\([^)]*\\b${param}\\s*:`, "s"),
      );

    invoke.mockResolvedValue({ buckets: [], points: [], today: 0 });
    await ipc.wishlistValueHistory("set", "cardmarket");
    expect(invoke).toHaveBeenCalledWith("wishlist_value_history", {
      split: "set",
      marketplace: "cardmarket",
    });
    declares("split");
    declares("marketplace");
  });

  /**
   * **Round two's three reads** (2026-09-26) — Deck completion, To review's deck-card count and
   * Coming soon — pinned on the day they were written, one case because they are one page's worth.
   *
   * Three traps, one per command. `deck_completion` takes `marketplace` alone, `deck_values`' shape
   * one read over, and a wrapper copied from `price_movers` would send three more keys Tauri has
   * nowhere to put. `deck_review_count` takes **no arguments**, `set_completion`'s trap: an argument
   * object sent to a command that declares only the managed state is a deserialisation error, not a
   * type error. And `upcoming_sets` takes `days` — `new_printings`' own word for its window — where
   * a wrapper copied from `recent_cards` would send `limit` and read an empty feed as "nothing
   * announced".
   *
   * **The registrations are asserted too**, because a command the handler list forgot answers
   * `unknown command` at run time with both suites green.
   */
  it("sends round two's three reads under the names their commands declare", async () => {
    // A pass must never be able to mean "the crate was never read".
    for (const [name, src] of [
      ["deck_completion.rs", deckCompletionRs],
      ["upcoming_sets.rs", upcomingSetsRs],
    ] as const) {
      expect(src.length, `${name} was not read`).toBeGreaterThan(1_000);
    }
    const declares = (src: string, command: string, param: string) =>
      expect(src, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );

    invoke.mockResolvedValue([]);
    await ipc.deckCompletion("cardkingdom", "theory", "missing");
    expect(invoke).toHaveBeenCalledWith("deck_completion", {
      marketplace: "cardkingdom",
      compare: "theory",
      theoryMatch: "missing",
    });
    declares(deckCompletionRs, "deck_completion", "marketplace");
    declares(deckCompletionRs, "deck_completion", "compare");
    declares(deckCompletionRs, "deck_completion", "theory_match");

    invoke.mockResolvedValue(2);
    await ipc.deckReviewCount();
    expect(invoke).toHaveBeenCalledWith("deck_review_count");
    expect(deckCompletionRs).toContain("fn deck_review_count(");

    invoke.mockResolvedValue({ today: "2026-09-26", sets: [] });
    await ipc.upcomingSets(90);
    expect(invoke).toHaveBeenCalledWith("upcoming_sets", { days: 90 });
    declares(upcomingSetsRs, "upcoming_sets", "days");

    for (const registered of [
      "deck_completion::deck_completion,",
      "deck_completion::deck_review_count,",
      "upcoming_sets::upcoming_sets,",
    ]) {
      expect(desktopRs).toContain(registered);
    }
  });

  /**
   * **The sticky notes' five** (user schema v46), pinned on the day they were written — one case,
   * because they are one widget's worth of commands and the traps are one family's.
   *
   * `sticky_notes` takes **no arguments at all**, `home_layout`'s trap: an argument object sent to
   * a command that declares only the managed state is a deserialisation error and not a type
   * error. It is also the one read here that is `#[tauri::command(async)]` on a *sync* `fn`, so
   * the crate is matched on `fn <name>(` rather than through `commandParams`, which only sees a
   * `pub async fn` — the home page's five reads' reason exactly.
   *
   * **`sticky_note_update` is the one worth the case.** Its patch is *spread*, so the four
   * optional columns travel as four top-level keys beside `id` — and `payloadKeys` cannot see
   * through a `...patch`, which is what makes the four names below the assertion rather than
   * anything the parser could infer. A wrapper that nested them as `{ id, patch }` type-checks
   * perfectly, is refused at run time, and the symptom is a note that never saves. The same
   * parser blindness is why the four are asserted against the crate by name.
   *
   * `sticky_note_reorder` sends `ids` where `deck_note_reorder` beside it sends `deckId, ids` —
   * a wrapper copied from that line sends a deck this command does not declare.
   */
  it("sends every sticky-note command under the name its command declares", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(stickyNotesRs.length, "sticky_notes.rs was not read").toBeGreaterThan(1_000);
    const declares = (command: string, param: string) =>
      expect(stickyNotesRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );

    invoke.mockResolvedValue([]);
    expect(await ipc.stickyNotes()).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("sticky_notes");
    expect(stickyNotesRs).toContain("fn sticky_notes(");

    invoke.mockResolvedValue(7);
    expect(await ipc.stickyNoteCreate("Trade night", "Bring the binder", "amber")).toBe(7);
    expect(invoke).toHaveBeenCalledWith("sticky_note_create", {
      title: "Trade night",
      body: "Bring the binder",
      color: "amber",
    });

    // The whole patch, so every optional column is pinned at least once — and a second call with
    // one key, because *absent means leave it* is the command's rule and a wrapper that folded
    // the missing keys to `null` would blank three columns on every edit.
    invoke.mockResolvedValue(undefined);
    await ipc.stickyNoteUpdate(7, { title: "Renamed", body: "x", color: "jade", pinned: true });
    expect(invoke).toHaveBeenCalledWith("sticky_note_update", {
      id: 7,
      title: "Renamed",
      body: "x",
      color: "jade",
      pinned: true,
    });
    await ipc.stickyNoteUpdate(7, { body: "only the body" });
    expect(invoke).toHaveBeenLastCalledWith("sticky_note_update", { id: 7, body: "only the body" });

    await ipc.stickyNoteDelete(7);
    expect(invoke).toHaveBeenLastCalledWith("sticky_note_delete", { id: 7 });

    await ipc.stickyNoteReorder([3, 1, 2]);
    expect(invoke).toHaveBeenLastCalledWith("sticky_note_reorder", { ids: [3, 1, 2] });

    // And the crate declares every one of them. The four writes are `pub async fn`, so their
    // payloads are read out of `ipc.ts` rather than written down here — containment rather than
    // equality, `finishBearing`'s rule, since each also declares a `state` it is never sent.
    for (const command of [
      "sticky_note_create",
      "sticky_note_update",
      "sticky_note_delete",
      "sticky_note_reorder",
    ]) {
      const sent = payloadKeys(ipcSource, command).map(snake);
      const declared = commandParams(stickyNotesRs, command);
      expect(sent, `nothing parsed out of ipc.ts for \`${command}\``).not.toHaveLength(0);
      expect(
        declared,
        `\`${command}\` is not declared \`pub async fn\` in sticky_notes.rs`,
      ).not.toHaveLength(0);
      for (const key of sent) {
        expect(declared, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(
          key,
        );
      }
    }
    // The four the spread hides from `payloadKeys`, by name.
    for (const param of ["id", "title", "body", "color", "pinned"]) {
      declares("sticky_note_update", param);
    }
  });

  /**
   * **The custom widgets' four** (`custom_widgets.rs`) — `sticky_notes`' shape: a read that takes
   * no arguments, and an update whose patch is spread, so the six optional columns are asserted
   * against the crate by name.
   */
  it("sends every custom-widget command under the name its command declares", async () => {
    expect(customWidgetsRs.length, "custom_widgets.rs was not read").toBeGreaterThan(1_000);
    const declares = (command: string, param: string) =>
      expect(customWidgetsRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );

    invoke.mockResolvedValue([]);
    expect(await ipc.customWidgets()).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("custom_widgets");
    expect(customWidgetsRs).toContain("fn custom_widgets(");

    const spec = { root: "a", elements: { a: { type: "Divider", props: {}, children: [] } } };
    invoke.mockResolvedValue({ id: 1 });
    await ipc.customWidgetCreate("Burn", "", "{ decks { name } }", spec, 4, 3);
    expect(invoke).toHaveBeenCalledWith("custom_widget_create", {
      name: "Burn",
      description: "",
      query: "{ decks { name } }",
      spec,
      w: 4,
      h: 3,
    });

    await ipc.customWidgetUpdate(1, { name: "Renamed" });
    expect(invoke).toHaveBeenLastCalledWith("custom_widget_update", { id: 1, name: "Renamed" });

    invoke.mockResolvedValue(undefined);
    await ipc.customWidgetDelete(1);
    expect(invoke).toHaveBeenLastCalledWith("custom_widget_delete", { id: 1 });

    for (const command of [
      "custom_widget_create",
      "custom_widget_update",
      "custom_widget_delete",
    ]) {
      const sent = payloadKeys(ipcSource, command).map(snake);
      const declared = commandParams(customWidgetsRs, command);
      expect(sent, `nothing parsed out of ipc.ts for \`${command}\``).not.toHaveLength(0);
      expect(declared, `\`${command}\` is not declared \`pub async fn\``).not.toHaveLength(0);
      for (const key of sent) {
        expect(declared, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(
          key,
        );
      }
    }
    for (const param of ["id", "name", "description", "query", "spec", "w", "h"]) {
      declares("custom_widget_update", param);
    }
  });

  /**
   * **The entry tags' three** (user schema v67, issue #1398) — a stack's free-text tags on the
   * collection and the wishlist, and the one read across both tables.
   *
   * Found by search rather than imported by path: the engine's module is
   * `crates/grimoire-core/src/entry_tags.rs`, and the desktop's `#[tauri::command]` wrappers are
   * wherever the desktop crate keeps them — the assertion is that **some** source declares each
   * command, exactly once, with every parameter the wrapper sends. A command found nowhere is a
   * red row naming it, never a green test over an empty list.
   *
   * `entry_tags_in_use` takes **no arguments at all**, `sticky_notes`' trap. The two setters send
   * `id` and `tags` — and `tags` is the one worth the case: a wrapper that sent `tagList`, or the
   * JSON string the row carries, type-checks and is refused (or worse, dropped) at run time.
   */
  it("sends every entry-tag command under the names its command declares", async () => {
    const sources = import.meta.glob<string>(
      [
        "/crates/grimoire-core/src/**/*.rs",
        "/apps/desktop/src-tauri/src/**/*.rs",
        "!/{crates/grimoire-core/src,apps/desktop/src-tauri/src}/**/tests/**",
        "!/{crates/grimoire-core/src,apps/desktop/src-tauri/src}/**/*tests.rs",
      ],
      { query: "?raw", import: "default", eager: true },
    );
    /** The parameter names of the one `#[tauri::command]` called `command`, wherever it is. */
    const declared = (command: string): string[] => {
      const commandAt = new RegExp(
        `#\\[tauri::command[^\\]]*\\]\\s*pub (?:async )?fn ${command}\\(`,
      );
      const homes = Object.entries(sources).flatMap(([path, src]) => {
        const m = commandAt.exec(src);
        return m === null ? [] : [[path, src.slice(m.index + m[0].length)] as const];
      });
      expect(
        homes.map(([path]) => path),
        `\`${command}\` should be one \`#[tauri::command]\``,
      ).toHaveLength(1);
      // From just inside the `(` to its match — a parameter's type may carry parentheses of its
      // own only in a tuple, which none of these takes, so depth is counted anyway for safety.
      const rest = homes[0][1];
      let depth = 1;
      let end = 0;
      while (end < rest.length && depth > 0) {
        if (rest[end] === "(") depth += 1;
        else if (rest[end] === ")") depth -= 1;
        end += 1;
      }
      // A parameter is a name after the `(` or a `,`, then one colon — `tauri::State`'s `::` is
      // a path, not a parameter.
      return [...`,${rest.slice(0, end - 1)}`.matchAll(/,\s*(?:mut\s+)?(\w+)\s*:(?!:)/g)].map(
        (m) => m[1] ?? "",
      );
    };

    invoke.mockResolvedValue(["Cube", "Trade"]);
    expect(await ipc.collectionSetTags(7, ["Cube", " Trade "])).toEqual(["Cube", "Trade"]);
    expect(invoke).toHaveBeenLastCalledWith("collection_set_tags", {
      id: 7,
      tags: ["Cube", " Trade "],
    });
    await ipc.wishlistSetTags(9, []);
    expect(invoke).toHaveBeenLastCalledWith("wishlist_set_tags", { id: 9, tags: [] });

    invoke.mockResolvedValue([{ tag: "Cube", count: 2 }]);
    expect(await ipc.entryTagsInUse()).toEqual([{ tag: "Cube", count: 2 }]);
    expect(invoke).toHaveBeenLastCalledWith("entry_tags_in_use");

    for (const command of ["collection_set_tags", "wishlist_set_tags"]) {
      const sent = payloadKeys(ipcSource, command).map(snake);
      expect(sent, `nothing parsed out of ipc.ts for \`${command}\``).toEqual(["id", "tags"]);
      const params = declared(command);
      for (const key of sent) {
        expect(params, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(key);
      }
    }
    // Nothing but the managed state — an argument here would be a key the command never names.
    expect(declared("entry_tags_in_use").filter((p) => p !== "state")).toEqual([]);

    for (const command of ["collection_set_tags", "wishlist_set_tags", "entry_tags_in_use"]) {
      expect(desktopRs, `\`${command}\` is not registered in desktop.rs`).toMatch(
        new RegExp(`::${command},`),
      );
    }
  });

  /**
   * **The trade builder's fourteen** (user schema v63, issue #363; `trade_swap_sides`, issue
   * #936), pinned on the day they were written — one case, because they are one page's worth of
   * commands.
   *
   * **`trade_update_line` and `trade_remove_line` are the two worth the case.** Every other
   * command here names a *trade* and sends `id`; these two name a *line* and send `lineId`,
   * which Tauri hands to a parameter spelled `line_id`. A wrapper copied from the row above
   * sends `{ id }`, type-checks perfectly and is refused at run time — and the symptom is a
   * quantity stepper that does nothing.
   *
   * `trade_list` takes **no arguments at all**, `sticky_notes`' trap: an argument object sent to
   * a command that declares only the managed state is a deserialisation error and not a type
   * error.
   *
   * **The parameters are compared both ways, and read off the crate whatever `rustfmt` did to
   * them.** `commandParams` above wants one parameter per line, and half of these wrappers fit
   * on one — so this case reads the parenthesised list itself. Equality rather than containment,
   * because both directions fail at run time: a key the command does not declare is dropped, and
   * a parameter `ipc.ts` never sends is a missing required key.
   */
  it("sends every trade command under the name and arguments its command declares", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(tradeRsCore.length, "trade.rs was not read").toBeGreaterThan(1_000);
    expect(tradeRsDesktop.length, "trade/mod.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue([]);
    expect(await ipc.tradeList()).toEqual([]);
    expect(invoke).toHaveBeenLastCalledWith("trade_list");

    invoke.mockResolvedValue(null);
    expect(await ipc.tradeGet(4)).toBeNull();
    expect(invoke).toHaveBeenLastCalledWith("trade_get", { id: 4 });

    invoke.mockResolvedValue(4);
    expect(await ipc.tradeCreate({ name: "Store night", marketplace: "cardmarket" })).toBe(4);
    expect(invoke).toHaveBeenLastCalledWith("trade_create", {
      trade: { name: "Store night", marketplace: "cardmarket" },
    });
    // Both fields are optional, and an empty object is what New trade sends when neither is
    // filled in — still under `trade`, never spread.
    await ipc.tradeCreate({});
    expect(invoke).toHaveBeenLastCalledWith("trade_create", { trade: {} });

    invoke.mockResolvedValue(undefined);
    await ipc.tradeRename(4, "Friday");
    expect(invoke).toHaveBeenLastCalledWith("trade_rename", { id: 4, name: "Friday" });

    await ipc.tradeSetRate(4, "theirs", 80);
    expect(invoke).toHaveBeenLastCalledWith("trade_set_rate", { id: 4, side: "theirs", rate: 80 });

    const line = { cardId: "bolt-lea", finish: "foil", quantity: 2, source: "scan" } as const;
    await ipc.tradeAddLines(4, "mine", [line]);
    expect(invoke).toHaveBeenLastCalledWith("trade_add_lines", {
      id: 4,
      side: "mine",
      lines: [line],
    });

    // The change is nested, not spread: `side` and `quantity` are fields of the change and
    // `lineId` is the command's own argument.
    await ipc.tradeUpdateLine(9, { quantity: 3, side: "theirs" });
    expect(invoke).toHaveBeenLastCalledWith("trade_update_line", {
      lineId: 9,
      change: { quantity: 3, side: "theirs" },
    });

    await ipc.tradeRemoveLine(9);
    expect(invoke).toHaveBeenLastCalledWith("trade_remove_line", { lineId: 9 });

    const options = {
      removeGiven: true,
      addReceived: true,
      folderId: null,
      unwishReceived: true,
      wishGiven: false,
    };
    const outcome = {
      removedFromCollection: 2,
      removedFromDecks: 1,
      addedToCollection: 1,
      removedFromWishlist: 1,
      addedToWishlist: 0,
    };
    invoke.mockResolvedValue(outcome);
    expect(await ipc.tradeFinish(4, options)).toEqual(outcome);
    expect(invoke).toHaveBeenLastCalledWith("trade_finish", { id: 4, options });

    invoke.mockResolvedValue(undefined);
    await ipc.tradeSwapSides(4);
    expect(invoke).toHaveBeenLastCalledWith("trade_swap_sides", { id: 4 });
    await ipc.tradeArchive(4);
    expect(invoke).toHaveBeenLastCalledWith("trade_archive", { id: 4 });
    await ipc.tradeReopen(4);
    expect(invoke).toHaveBeenLastCalledWith("trade_reopen", { id: 4 });
    invoke.mockResolvedValue(5);
    expect(await ipc.tradeDuplicate(4)).toBe(5);
    expect(invoke).toHaveBeenLastCalledWith("trade_duplicate", { id: 4 });
    invoke.mockResolvedValue(undefined);
    await ipc.tradeDelete(4);
    expect(invoke).toHaveBeenLastCalledWith("trade_delete", { id: 4 });

    /** A wrapper's parameter names, in order, however `rustfmt` laid the list out. No type here
     *  holds a parenthesis, so the first `)` closes the list; and `tauri::State` is not a name,
     *  because a name is followed by one colon and preceded by none. */
    const wrapperParams = (command: string): string[] => {
      const marker = `pub async fn ${command}(`;
      const start = tradeRsDesktop.indexOf(marker);
      expect(start, `\`${command}\` has no wrapper in trade/mod.rs`).toBeGreaterThan(-1);
      const open = start + marker.length;
      const list = tradeRsDesktop.slice(open, tradeRsDesktop.indexOf(")", open));
      return [...list.matchAll(/(?<![:\w])(\w+)\s*:(?!:)/g)].map((m) => m[1] ?? "");
    };

    const commands = [
      "trade_list",
      "trade_get",
      "trade_create",
      "trade_rename",
      "trade_set_rate",
      "trade_add_lines",
      "trade_update_line",
      "trade_remove_line",
      "trade_swap_sides",
      "trade_finish",
      "trade_archive",
      "trade_reopen",
      "trade_duplicate",
      "trade_delete",
    ];
    for (const command of commands) {
      // What `ipc.ts` sends is read out of `ipc.ts`, so this cannot pass by agreeing with a
      // list written down here. `trade_list` sends nothing, and `payloadKeys` answers `[]` for
      // a call with no argument object.
      const sent = payloadKeys(ipcSource, command).map(snake);
      const declared = wrapperParams(command);
      expect(declared[0], `\`${command}\` does not take the managed state first`).toBe("state");
      expect(declared.slice(1), `the arguments of \`${command}\``).toEqual(sent);
      expect(desktopRs, `\`${command}\` is not registered`).toContain(`trade::${command},`);
      // And the table the Android and web hosts dispatch through spells the same name.
      expect(commandsRs, `\`${command}\` is not in the core's table`).toMatch(
        new RegExp(`^\\s*(?:read|write|owned) ${command} in trade\\(`, "m"),
      );
    }
    // The parsers are the thing under suspicion, so two of their answers are written down: a
    // pass above must not be able to mean "both found nothing".
    expect(payloadKeys(ipcSource, "trade_update_line")).toEqual(["lineId", "change"]);
    expect(wrapperParams("trade_finish")).toEqual(["state", "id", "options"]);
    expect(wrapperParams("trade_list")).toEqual(["state"]);
  });

  /**
   * **The trade builder's three vocabularies and its percentage grid**, which both sides spell
   * and neither reads off the other. `trade_lines.side`, `.source` and `trades.status` are
   * CHECKed columns, so a word this file's union has and the crate's array has not is a refused
   * write; the grid is `set_trade_rate`'s refusal against `trade.ts`'s slider, and a slider that
   * can reach a figure the command refuses is a control that fails on its last notch.
   */
  it("spells a trade's sides, statuses, sources and rates as trade.rs does", () => {
    const quoted = (text: string): string[] =>
      [...text.matchAll(/"([^"]+)"/g)].map((word) => word[1] ?? "");
    const rustWords = (name: string): string[] => {
      const m = new RegExp(`pub const ${name}: \\[&str; (\\d+)\\] = \\[([^\\]]*)\\];`).exec(
        tradeRsCore,
      );
      expect(m, `trade.rs no longer declares \`${name}\``).not.toBeNull();
      const words = quoted((m as RegExpExecArray)[2] ?? "");
      // The `N` in `[&str; N]` is a third statement of the same fact.
      expect(words).toHaveLength(Number((m as RegExpExecArray)[1]));
      return words;
    };
    const tsWords = (name: string): string[] => {
      const m = new RegExp(`export type ${name} = ([^;]+);`).exec(ipcSource);
      expect(m, `ipc.ts no longer declares \`${name}\``).not.toBeNull();
      return quoted((m as RegExpExecArray)[1] ?? "");
    };
    expect(tsWords("TradeSide")).toEqual(rustWords("SIDES"));
    expect(tsWords("TradeStatus")).toEqual(rustWords("STATUSES"));
    expect(tsWords("TradeSource")).toEqual(rustWords("SOURCES"));

    const rustNumber = (name: string): number => {
      const m = new RegExp(`pub const ${name}: i64 = (\\d+);`).exec(tradeRsCore);
      expect(m, `trade.rs no longer declares \`${name}\``).not.toBeNull();
      return Number((m as RegExpExecArray)[1]);
    };
    expect(rustNumber("RATE_MIN")).toBe(RATE_MIN);
    expect(rustNumber("RATE_MAX")).toBe(RATE_MAX);
    expect(rustNumber("RATE_STEP")).toBe(RATE_STEP);
  });

  /**
   * **The Scanner's history** (user schema v65, issue #989): four commands, each sent under the
   * name and the arguments its wrapper declares — read out of `ipc.ts` and out of the crate, so
   * this cannot pass by agreeing with a list written here — registered on the desktop and in the
   * core's table under the same name. And the one vocabulary both sides spell: `ScanBatchStatus`
   * against `scan_history::STATUSES`, a CHECKed column whose words the history's status chip
   * branches on.
   */
  it("sends every scan history command under the name and arguments its command declares", async () => {
    expect(scanHistoryRsCore.length, "scan_history.rs was not read").toBeGreaterThan(1_000);
    expect(scanHistoryRsDesktop.length, "scan_history/mod.rs was not read").toBeGreaterThan(1_000);

    invoke.mockResolvedValue([]);
    expect(await ipc.scanHistoryList()).toEqual([]);
    expect(invoke).toHaveBeenLastCalledWith("scan_history_list");
    invoke.mockResolvedValue(null);
    expect(await ipc.scanHistoryGet(3)).toBeNull();
    expect(invoke).toHaveBeenLastCalledWith("scan_history_get", { id: 3 });
    invoke.mockResolvedValue(undefined);
    await ipc.scanHistoryRename(3, "Bob's binder");
    expect(invoke).toHaveBeenLastCalledWith("scan_history_rename", { id: 3, name: "Bob's binder" });
    await ipc.scanHistoryDelete(3);
    expect(invoke).toHaveBeenLastCalledWith("scan_history_delete", { id: 3 });

    /** A wrapper's parameter names, in order — `trade`'s case's reader, over this module. */
    const wrapperParams = (command: string): string[] => {
      const marker = `pub async fn ${command}(`;
      const start = scanHistoryRsDesktop.indexOf(marker);
      expect(start, `\`${command}\` has no wrapper in scan_history/mod.rs`).toBeGreaterThan(-1);
      const open = start + marker.length;
      const list = scanHistoryRsDesktop.slice(open, scanHistoryRsDesktop.indexOf(")", open));
      return [...list.matchAll(/(?<![:\w])(\w+)\s*:(?!:)/g)].map((m) => m[1] ?? "");
    };
    for (const command of [
      "scan_history_list",
      "scan_history_get",
      "scan_history_rename",
      "scan_history_delete",
    ]) {
      const sent = payloadKeys(ipcSource, command).map(snake);
      const declared = wrapperParams(command);
      expect(declared[0], `\`${command}\` does not take the managed state first`).toBe("state");
      expect(declared.slice(1), `the arguments of \`${command}\``).toEqual(sent);
      expect(desktopRs, `\`${command}\` is not registered`).toContain(`scan_history::${command},`);
      expect(commandsRs, `\`${command}\` is not in the core's table`).toMatch(
        new RegExp(`^\\s*(?:read|write) ${command} in scan_history\\(`, "m"),
      );
    }
    expect(wrapperParams("scan_history_rename")).toEqual(["state", "id", "name"]);

    const statuses = /pub const STATUSES: \[&str; (\d+)\] = \[([^\]]*)\];/.exec(scanHistoryRsCore);
    expect(statuses, "scan_history.rs no longer declares `STATUSES`").not.toBeNull();
    const ts = /export type ScanBatchStatus = ([^;]+);/.exec(ipcSource);
    expect(ts, "ipc.ts no longer declares `ScanBatchStatus`").not.toBeNull();
    const words = (text: string) => [...text.matchAll(/"([^"]+)"/g)].map((w) => w[1] ?? "");
    expect(words((ts as RegExpExecArray)[1] ?? "")).toEqual(
      words((statuses as RegExpExecArray)[2] ?? ""),
    );
  });

  /**
   * **The deck to-do lists' five** (user schema v59, issue #688), pinned on the day they were
   * written — one case, because they are one band's and one widget's worth of commands. They
   * replaced #672's three (`deck_todos`, `deck_todos_set` and a `deck_todo_lists` that took no
   * argument), when one checklist column on the deck became a table of titled lists.
   *
   * ⚠️ **`deck_todo_lists` kept its name and changed its contract**: it was the home widget's
   * every-deck read with no arguments, and it is the band's one-deck read now, taking `deckId`.
   * The widget's read is `every_deck_todo_list`, which takes **no arguments at all** —
   * `sticky_notes`' trap: an argument object sent to a command that declares only the managed
   * state is a deserialisation error and not a type error. The two reads are
   * `#[tauri::command(async)]` on a *sync* `fn`, so the crate is matched on `fn <name>(` for them
   * rather than through `commandParams`, which only sees a `pub async fn`.
   *
   * **`deck_todo_list_update`'s `expected` is the one worth the case.** It is an `Option` in the
   * crate, so a wrapper that spelled it any other way is **not** refused: Tauri drops the key, the
   * crate reads `None`, and every tick becomes a blind write. The compare-and-set is what stops a
   * tick from flipping line *n* of a list that moved since it was read — the dialog autosaving in
   * another window, a sync apply — so losing it flips the wrong to-do, with both suites green and
   * nothing on screen to say why. `title` and `body` are the same kind of `Option`, where `None`
   * is *leave it*: a wrapper that dropped `title` on a body-only change would be harmless, but one
   * that folded a blank title to `null` with `||` would put the old heading back.
   *
   * **The registrations are asserted too**, because a command the handler list forgot answers
   * `unknown command` at run time with both suites green — and matched on a word boundary, since
   * `deck_todos::deck_todo_list` would otherwise be a prefix of four of them.
   */
  it("sends the deck to-do lists' five commands under the names they declare", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(deckTodosRs.length, "deck_todos.rs was not read").toBeGreaterThan(1_000);
    const declares = (command: string, param: string) =>
      expect(deckTodosRs, `\`${command}\` declares no \`${param}\``).toMatch(
        new RegExp(`fn ${command}\\([^)]*\\b${param}\\s*:`, "s"),
      );

    // Annotated rather than inferred, which is half the assertion: a field this side spells
    // differently is a compile error here and `undefined` in the band.
    const list: DeckTodoList = {
      id: 3,
      deckId: 7,
      title: "Before the league",
      body: "## Mana\n\n- [ ] Revise tokens\n  - [x] Cut Clue tokens",
      sortOrder: 0,
      createdAt: 10,
      updatedAt: 20,
    };

    invoke.mockResolvedValue([list]);
    expect(await ipc.deckTodoLists(7)).toEqual([list]);
    expect(invoke).toHaveBeenLastCalledWith("deck_todo_lists", { deckId: 7 });
    declares("deck_todo_lists", "deck_id");

    // A create sends every field, the empty ones included: a list made from a title alone is a
    // list with an empty body, and a dropped `body` key is a deserialisation error on a `String`.
    invoke.mockResolvedValue(list);
    expect(await ipc.deckTodoListCreate(7, "Before the league", "")).toEqual(list);
    expect(invoke).toHaveBeenLastCalledWith("deck_todo_list_create", {
      deckId: 7,
      title: "Before the league",
      body: "",
    });

    // A tick: the body it read travels back as `expected`, byte for byte, and the title is left.
    invoke.mockResolvedValue(undefined);
    await ipc.deckTodoListUpdate(7, 3, {
      body: "- [x] Revise tokens",
      expected: "- [ ] Revise tokens",
    });
    expect(invoke).toHaveBeenLastCalledWith("deck_todo_list_update", {
      deckId: 7,
      id: 3,
      title: null,
      body: "- [x] Revise tokens",
      expected: "- [ ] Revise tokens",
    });
    // The dialog's autosave compares nothing, and says so with an explicit `null` rather than a
    // dropped key — equality here, so a wrapper that left a key off is red. And the `??`-not-`||`
    // half: a blank title is the reader taking the heading off, and must travel as `""`.
    await ipc.deckTodoListUpdate(7, 3, { title: "", body: "", expected: null });
    expect(invoke).toHaveBeenLastCalledWith("deck_todo_list_update", {
      deckId: 7,
      id: 3,
      title: "",
      body: "",
      expected: null,
    });

    await ipc.deckTodoListDelete(7, 3);
    expect(invoke).toHaveBeenLastCalledWith("deck_todo_list_delete", { deckId: 7, id: 3 });

    const entry: DeckTodoListEntry = {
      id: 3,
      deckId: 7,
      deckName: "Rakdos Sacrifice",
      archived: false,
      todosOpen: true,
      title: "Before the league",
      body: "- [ ] Revise tokens",
      sortOrder: 0,
      updatedAt: 20,
    };
    invoke.mockResolvedValue([entry]);
    expect(await ipc.everyDeckTodoList()).toEqual([entry]);
    // Exactly one argument — the name — and no payload object, `sticky_notes`' trap.
    expect(invoke).toHaveBeenLastCalledWith("every_deck_todo_list");
    expect(invoke.mock.lastCall).toHaveLength(1);
    expect(deckTodosRs).toMatch(/fn every_deck_todo_list\(/);

    // The three writes are `pub async fn`, so their payloads are read out of `ipc.ts` rather than
    // written down here — containment rather than equality on the crate's side, `finishBearing`'s
    // rule, since each also declares a `state` it is never sent.
    const payloads: Record<string, string[]> = {
      deck_todo_list_create: ["deck_id", "title", "body"],
      deck_todo_list_update: ["deck_id", "id", "title", "body", "expected"],
      deck_todo_list_delete: ["deck_id", "id"],
    };
    for (const [command, expected] of Object.entries(payloads)) {
      const sent = payloadKeys(ipcSource, command).map(snake);
      const declared = commandParams(deckTodosRs, command);
      expect(sent, `what ipc.ts sends for \`${command}\``).toEqual(expected);
      expect(
        declared,
        `\`${command}\` is not declared \`pub async fn\` in deck_todos.rs`,
      ).not.toHaveLength(0);
      for (const key of sent) {
        expect(declared, `\`${command}\` is sent \`${key}\` and does not declare it`).toContain(
          key,
        );
      }
    }

    for (const command of [
      "deck_todo_lists",
      "deck_todo_list_create",
      "deck_todo_list_update",
      "deck_todo_list_delete",
      "every_deck_todo_list",
    ]) {
      expect(desktopRs, `\`${command}\` is not registered`).toMatch(
        new RegExp(`deck_todos::${command}\\b`),
      );
    }
  });

  it("reads the error log with a limit and clears it with nothing", async () => {
    invoke.mockResolvedValue([]);
    await ipc.errorLogList(50);
    expect(invoke).toHaveBeenCalledWith("error_log_list", { limit: 50 });

    invoke.mockResolvedValue(3);
    const gone = await ipc.errorLogClear();
    expect(invoke).toHaveBeenCalledWith("error_log_clear");
    expect(gone).toBe(3);
  });

  /**
   * `card_image_uri(cardId, variant)` — the context menu's one round trip for an image URL.
   * `variant` is a bare string on the wire, so a wrapper that reached for `imageVariant` or
   * dropped it silently would be a runtime deserialization error no type here catches.
   */
  it("sends a card image request under `cardId` and `variant`", async () => {
    invoke.mockResolvedValue("https://cards.scryfall.io/display/x.webp?1");
    const uri = await ipc.cardImageUri("p1", "display");
    expect(invoke).toHaveBeenCalledWith("card_image_uri", { cardId: "p1", variant: "display" });
    expect(uri).toBe("https://cards.scryfall.io/display/x.webp?1");
  });

  /**
   * `export_save_file(fileName, contents)` — a **suggested name** and the text, and never a path:
   * Rust opens the save dialog and writes at what it answered (issue #545). `fileName` is the
   * name to watch — the Rust parameter is `file_name`, Tauri camel-cases a command's arguments,
   * and a `file_name` key on this side would arrive as nothing and fail the command.
   */
  it("sends an export save under `fileName` and `contents`, and hears whether it saved", async () => {
    invoke.mockResolvedValue(true);
    expect(await ipc.exportSaveFile("out.txt", "1 Lightning Bolt\n")).toBe(true);
    expect(invoke).toHaveBeenCalledWith("export_save_file", {
      fileName: "out.txt",
      contents: "1 Lightning Bolt\n",
    });
  });

  /**
   * The plain-text mirror's four. One of them carries an argument, and its name is the crate's
   * parameter name — `mirror_set_enabled(enabled)` — so a wrapper that spelled it differently
   * would fail at runtime with a deserialization error and no type error anywhere. The folder is
   * **not** an argument any more: `mirror_pick_root` opens the picker itself (issue #545).
   */
  it("asks for the mirror's state with no arguments", async () => {
    invoke.mockResolvedValue({
      enabled: true,
      root: "D:\\app\\data\\export",
      lastRunAt: null,
      lastReport: null,
      lastError: null,
    });

    const status = await ipc.mirrorStatus();

    expect(invoke).toHaveBeenCalledWith("mirror_status");
    // `lastRunAt` is a **string** on the wire and `null` for no pass having finished — the two
    // facts this whole panel's "not run yet" arm rests on.
    expect(status.lastRunAt).toBeNull();
  });

  it("keeps archive paths and confirmation in the host and preserves cancellation", async () => {
    invoke.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await ipc.archiveExport()).toBe(true);
    expect(invoke).toHaveBeenCalledWith("archive_export");
    expect(await ipc.archiveImport()).toBe(false);
    expect(invoke).toHaveBeenLastCalledWith("archive_import");
  });

  it("sends the mirror switch under `enabled`", async () => {
    invoke.mockResolvedValue(undefined);
    await ipc.mirrorSetEnabled(false);
    expect(invoke).toHaveBeenCalledWith("mirror_set_enabled", { enabled: false });
  });

  it("asks for the mirror folder picker with no arguments, and hears whether it moved", async () => {
    invoke.mockResolvedValue(false);
    expect(await ipc.mirrorPickRoot()).toBe(false);
    expect(invoke).toHaveBeenLastCalledWith("mirror_pick_root");
  });

  it("asks for a rebuild with no arguments and gets the pass back", async () => {
    invoke.mockResolvedValue({ written: 142, unchanged: 208, pruned: 0, failed: 0 });

    const report = await ipc.mirrorRebuild();

    expect(invoke).toHaveBeenCalledWith("mirror_rebuild");
    expect(report).toEqual({ written: 142, unchanged: 208, pruned: 0, failed: 0 });
  });

  /**
   * **The call shape, and this is the only pin it has.**
   *
   * A camera frame has no fields to name, so it is Tauri's raw byte body — the JPEG and nothing
   * else, since there is one scanner (2026-10-24): no options header. A header sent with a frame
   * alone would be read by nothing, and a body with more than the frame in it is a JPEG the
   * decoder refuses.
   */
  it("scanner_frame sends a frame alone as its bytes, with no header", async () => {
    const jpeg = new Uint8Array([1, 2, 3]);
    await ipc.scannerFrame(jpeg);
    expect(invoke).toHaveBeenCalledWith("scanner_frame", jpeg);
    expect(invoke.mock.lastCall).toHaveLength(2);
    expect(scannerRsDesktop).toMatch(
      /pub async fn scanner_frame\(\s*state: tauri::State<'_, Arc<AppState>>,\s*request: tauri::ipc::Request<'_>,/,
    );
  });

  /**
   * **The full frame is the frame's tail, and the header is the only thing that says where the
   * frame ends.** `scanner::frame_from` cuts the body at `x-scanner-full`'s number, so a length
   * counted off the wrong array — the full frame's, or the concatenation's — hands the decoder
   * half a JPEG. Nothing type-checks it: the header name is a string on both sides.
   */
  it("scanner_frame puts a full frame behind the frame, with the frame's length in a header", async () => {
    const jpeg = new Uint8Array([1, 2, 3]);
    const full = new Uint8Array([7, 8, 9, 10]);
    await ipc.scannerFrame(jpeg, full);
    expect(invoke).toHaveBeenCalledWith("scanner_frame", new Uint8Array([1, 2, 3, 7, 8, 9, 10]), {
      headers: { "x-scanner-full": "3" },
    });
  });

  it("scanner_frame with a null or empty full frame is the frame alone, with no header", async () => {
    const jpeg = new Uint8Array([1, 2, 3]);
    await ipc.scannerFrame(jpeg, null);
    expect(invoke).toHaveBeenLastCalledWith("scanner_frame", jpeg);
    expect(invoke.mock.lastCall).toHaveLength(2);
    // The far end refuses an empty full frame in words, so the page must never send one.
    await ipc.scannerFrame(jpeg, new Uint8Array());
    expect(invoke).toHaveBeenLastCalledWith("scanner_frame", jpeg);
    expect(invoke.mock.lastCall).toHaveLength(2);
  });

  /**
   * **A scan sent to the inbox is one ordinary argument, not a raw body** — the one scanner call
   * with pictures in it that is. The table's entry is a `task`, which refuses a body, so a
   * wrapper here that sent the bytes the way a frame goes would be refused on every host of the
   * table and work on the desktop alone.
   *
   * **And it is a run of frames, with no picture beside it.** The wrapper takes the submission
   * and nothing else: a second argument carrying one still is the shape this replaced, and a
   * still is a picture the scanner never judged.
   */
  it("scanner_submit sends a run of frames inside what the reader chose, and nothing beside it", async () => {
    const submission = {
      cardId: "c-bolt",
      finish: "foil" as const,
      reported: null,
      confidence: 0.5,
      distance: 12,
      filters: { sets: ["2x2"], released_from: null, released_to: null },
      run: [-440, -330, -220, -110, 0].map((ms) => ({
        jpeg: "QUJD",
        ms,
        ok: ms === 0,
        confidence: null,
        distance: null,
        decided: null,
      })),
    } satisfies ScannerSubmission;
    await ipc.scannerSubmit(submission);
    expect(invoke).toHaveBeenCalledWith("scanner_submit", { submission });
    expect(ipc.scannerSubmit).toHaveLength(1);
    // The desktop wrapper and the core function it calls, by the names the wire is read with —
    // and neither takes a picture of its own.
    const wrapper = /pub async fn scanner_submit\(([^)]*)\)/s.exec(scannerRs)?.[1];
    expect(wrapper).toMatch(/\bsubmission: Submission,/);
    expect(wrapper).not.toMatch(/\bframe\b/);
    expect(scannerSubmitRs).toMatch(
      /pub async fn submit\(\s*state: &Arc<State>,\s*submission: Submission,?\s*\)/,
    );
    expect(desktopRs).toContain("scanner::scanner_submit,");
  });

  /**
   * **What the page keeps is what the engine will take.** The ring in `submit/run.ts` and the
   * engine's `pictures` each bound a run, in two languages: a page that kept more frames than
   * the engine takes, or opened its dialog on fewer than the engine calls a run, would show a
   * reader a Send that can only be refused. The bytes are the one that is *under* and not
   * *equal* — the page's budget is in JPEG as the pump made it, and leaves the engine's cap room.
   */
  it("a run is bounded on the page where the engine bounds it", () => {
    const engine = (name: string): number => {
      const written = new RegExp(`pub const ${name}: usize = ([0-9* ]+);`).exec(
        scannerSubmitRs,
      )?.[1];
      if (written === undefined) throw new Error(`scanner_submit.rs no longer declares ${name}`);
      return written.split("*").reduce((product, factor) => product * Number(factor), 1);
    };
    expect(RUN_MIN_FRAMES).toBe(engine("MIN_RUN_FRAMES"));
    expect(RUN_MAX_FRAMES).toBe(engine("MAX_RUN_FRAMES"));
    expect(RUN_MAX_BYTES).toBeLessThanOrEqual(engine("MAX_RUN_BYTES"));
    // Never one picture, whatever the floor is moved to.
    expect(RUN_MIN_FRAMES).toBeGreaterThan(1);
    expect(RUN_MAX_FRAMES).toBeGreaterThanOrEqual(RUN_MIN_FRAMES);
  });

  it("scanner_capture carries the sidecar the same way", async () => {
    const sidecar = {
      expected: "Plains",
      reported: "",
      confidence: "",
      votes: "8.0",
      distance: "74",
    };
    await ipc.scannerCapture(new Uint8Array([9]), sidecar);
    expect(invoke).toHaveBeenCalledWith("scanner_capture", new Uint8Array([9]), {
      headers: { "x-scanner-capture": JSON.stringify(sidecar) },
    });
  });

  /**
   * **A non-ASCII card name has to survive the header, and `JSON.stringify` alone does not get
   * it there.** Three layers disagree about what a header value may contain: `JSON.stringify`
   * leaves `Æ` as itself, a browser sends 0x80–0xFF as Latin-1 and throws a `TypeError` above
   * that, and Rust's `HeaderValue::to_str` refuses anything outside visible ASCII. So a capture
   * of `Æther Vial` either kills the call in the page or arrives unreadable — and the cards this
   * would refuse are exactly the ones whose names are worth filing correctly.
   *
   * Three assertions, and the first is what ties the other two to the wrapper: the exact string
   * pins what `scannerCapture` produced, so the ASCII sweep and the round-trip are about the
   * value that actually goes on the wire rather than about a constant this test wrote.
   */
  it("escapes a non-ASCII card name into the capture header, losslessly", async () => {
    const sidecar = {
      expected: "Æther Vial",
      reported: "Jötun Grunt",
      confidence: "0.91",
      votes: "8.0",
      distance: "74",
    };
    const header =
      '{"expected":"\\u00c6ther Vial","reported":"J\\u00f6tun Grunt","confidence":"0.91","votes":"8.0","distance":"74"}';

    await ipc.scannerCapture(new Uint8Array([9]), sidecar);

    expect(invoke).toHaveBeenCalledWith("scanner_capture", new Uint8Array([9]), {
      headers: { "x-scanner-capture": header },
    });
    // Visible ASCII only — the range `HeaderValue::to_str` accepts and the one a browser will
    // put on the wire without reinterpreting a byte.
    expect(header).toMatch(/^[\x20-\x7e]*$/);
    // Still the same JSON: escaping is a spelling, not a lossy transport encoding, so the far
    // end's `serde_json` reads back the characters the reader saw.
    expect(JSON.parse(header)).toEqual(sidecar);
  });

  it("scanner_status and scanner_reset take nothing", async () => {
    await ipc.scannerStatus();
    expect(invoke).toHaveBeenCalledWith("scanner_status");
    await ipc.scannerReset();
    expect(invoke).toHaveBeenCalledWith("scanner_reset");
  });

  /**
   * **The scanner's filters, prefs and tray** (2026-09-15) — five ordinary named-argument
   * commands beside the two raw-body ones above, and each carries one of this file's traps.
   *
   * The two reads take **no arguments at all**, `home_layout`'s trap: an argument object sent to a
   * command that declares only the managed state is a deserialisation error and not a type error.
   * The three writes each take exactly one, and every one is a name a wrapper could plausibly get
   * wrong from its own side of the wire — `{ tray }` or `{ items }` for the rows, `{ scannerPrefs }`
   * for the prefs, `{ filter }` for the filters. The quiet one is `scanner_set_filters`: the page
   * persists the filters only **after** it succeeds, so a parameter Tauri cannot fill is a filter
   * control that refuses every press, and the sentence it shows is about the wire rather than the
   * sets the reader picked.
   *
   * The crate is read for each command name and each parameter name rather than trusted, because
   * the wire name *is* the Rust function name and a rename that reaches `desktop.rs`'s
   * `generate_handler!` compiles clean and ships.
   */
  it("reads the scanner prefs and tray with no arguments and writes each under its own name", async () => {
    // A pass must never be able to mean "the crate was never read".
    expect(scannerRs.length, "scanner.rs was not read").toBeGreaterThan(1_000);

    const filters = { sets: ["hob", "ltr"], released_from: "2023-06-23", released_to: null };
    invoke.mockResolvedValue(undefined);
    await ipc.scannerSetFilters(filters);
    expect(invoke).toHaveBeenCalledWith("scanner_set_filters", { filters });
    expect(scannerRs).toMatch(/fn scanner_set_filters\([^)]*\bfilters\s*:\s*ScanFilters/s);

    const prefs = {
      ...DEFAULT_SCANNER_PREFS,
      mode: "exact" as const,
      folderId: 4,
      developer: true,
    };
    invoke.mockResolvedValue(prefs);
    expect(await ipc.scannerPrefs()).toEqual(prefs);
    expect(invoke).toHaveBeenCalledWith("scanner_prefs");
    expect(scannerRs).toContain("fn scanner_prefs(");

    invoke.mockResolvedValue(undefined);
    await ipc.setScannerPrefs(prefs);
    expect(invoke).toHaveBeenCalledWith("set_scanner_prefs", { prefs });
    expect(scannerRs).toMatch(/fn set_scanner_prefs\([^)]*\bprefs\s*:\s*ScannerPrefs/s);

    invoke.mockResolvedValue(TRAY_ROWS);
    expect(await ipc.scannerTray()).toEqual(TRAY_ROWS);
    expect(invoke).toHaveBeenCalledWith("scanner_tray");
    expect(scannerRs).toContain("fn scanner_tray(");

    invoke.mockResolvedValue(undefined);
    await ipc.setScannerTray(TRAY_ROWS);
    expect(invoke).toHaveBeenCalledWith("set_scanner_tray", { rows: TRAY_ROWS });
    expect(scannerRs).toMatch(/fn set_scanner_tray\([^)]*\brows\s*:\s*Vec<ScannerTrayRow>/s);
  });

  /**
   * **The tray's commit is its own command, and three argument names ride it** (2026-09-15). The
   * collection import and the stored tray are one transaction there, so a name Tauri cannot fill
   * is not a half-written commit — it is an Add button that refuses every press. `folderId` is the
   * one to watch: the Rust parameter is `folder_id`, and Tauri camel-cases a command's arguments,
   * so `folder_id` on this side would arrive as nothing and file into the root.
   */
  it("commits the tray under its own name with the items, the folder and what is left", async () => {
    expect(scannerRs.length, "scanner.rs was not read").toBeGreaterThan(1_000);
    const items = [
      {
        cardId: TRAY_ROWS[0].cardId,
        quantity: 1,
        finish: "nonfoil" as const,
        condition: "NM" as const,
      },
    ];
    const outcome = { added: 1, updated: 0, removed: 0 };
    invoke.mockResolvedValue(outcome);
    expect(await ipc.scannerTrayCommit(items, 7, [TRAY_ROWS[1]])).toEqual(outcome);
    expect(invoke).toHaveBeenCalledWith("scanner_tray_commit", {
      items,
      folderId: 7,
      remaining: [TRAY_ROWS[1]],
    });
    expect(scannerRs).toMatch(
      /fn scanner_tray_commit\([^)]*\bitems\s*:\s*Vec<crate::collection::CollectionImportItem>\s*,\s*folder_id\s*:\s*Option<i64>\s*,\s*remaining\s*:\s*Vec<ScannerTrayRow>/s,
    );
  });

  /**
   * **The tray's Archive is the commit without the collection** (issue #989), and two argument
   * names ride it — no folder, because an archive files nowhere. A name Tauri cannot fill is an
   * Archive button that refuses every press; a `folderId` sent to it is dropped on the floor.
   * Read off both the desktop wrapper and the core's table, which the light hosts dispatch
   * through.
   */
  it("archives the tray under its own name with the items and what is left", async () => {
    const items = [
      {
        cardId: TRAY_ROWS[0].cardId,
        quantity: 1,
        finish: "nonfoil" as const,
        condition: "NM" as const,
      },
    ];
    invoke.mockResolvedValue(4);
    expect(await ipc.scannerTrayArchive(items, [TRAY_ROWS[1]])).toBe(4);
    expect(invoke).toHaveBeenCalledWith("scanner_tray_archive", {
      items,
      remaining: [TRAY_ROWS[1]],
    });
    expect(scannerRsDesktop).toMatch(
      /pub async fn scanner_tray_archive\([^)]*\bitems\s*:\s*Vec<crate::collection::CollectionImportItem>\s*,\s*remaining\s*:\s*Vec<ScannerTrayRow>\s*,\s*webview\s*:/s,
    );
    expect(commandsRs).toMatch(
      /blocking scanner_tray_archive in scanner\(items: Vec<crate::collection::CollectionImportItem>, remaining: Vec<ScannerTrayRow>\)/,
    );
    expect(desktopRs).toContain("scanner::scanner_tray_archive,");
  });
});

it("unwraps the sync:progress payload and returns the unlisten handle", async () => {
  const unlisten = vi.fn();
  let emit: ((evt: { payload: SyncProgressEvent }) => void) | undefined;
  listen.mockImplementation(
    (_name: string, handler: (evt: { payload: SyncProgressEvent }) => void) => {
      emit = handler;
      return Promise.resolve(unlisten);
    },
  );
  const seen: SyncProgressEvent[] = [];

  const stop = await ipc.onSyncProgress((e) => seen.push(e));
  emit?.({ payload: { phase: "downloading", done: 5, total: 10, message: null } });

  expect(listen).toHaveBeenCalledWith("sync:progress", expect.any(Function));
  expect(seen).toEqual([{ phase: "downloading", done: 5, total: 10, message: null }]);
  // Not `toBe(unlisten)`. `ipc` reaches Tauri through `@/lib/core` now, so the handle it
  // hands back is the boundary's own unsubscribe rather than the object Tauri returned.
  // That identity was precisely the transport detail the boundary exists to hide; that the
  // handle *unsubscribes* is the claim worth pinning, and it is the stronger of the two —
  // `toBe` passed for a handle that was never wired to anything.
  stop();
  expect(unlisten).toHaveBeenCalledTimes(1);
});

/**
 * `startup_status` and `startup:changed` — the pair `boot/DesktopBoot` gates the whole app on.
 *
 * The gate asks nothing else, so a misspelling on either is not one broken panel: the command
 * name wrong is a poll that rejects forever and a window that never leaves its loader, and the
 * event name wrong is a subscriber that hears nothing and hides behind the poll. Both are
 * pinned here as strings for that reason. The payload is passed through untouched — `message`
 * is the reader's only account of a folder that would not open.
 */
describe("the startup gate's command and event", () => {
  it("asks for startup status with no arguments", async () => {
    invoke.mockResolvedValue({ state: "loading" });

    const res = await ipc.startupStatus();

    expect(invoke).toHaveBeenCalledWith("startup_status");
    expect(res).toEqual({ state: "loading" });
  });

  it("unwraps the startup:changed payload and returns the unlisten handle", async () => {
    const unlisten = vi.fn();
    let emit: ((evt: { payload: StartupStatus }) => void) | undefined;
    listen.mockImplementation(
      (_name: string, handler: (evt: { payload: StartupStatus }) => void) => {
        emit = handler;
        return Promise.resolve(unlisten);
      },
    );
    const seen: StartupStatus[] = [];

    const stop = ipc.onStartupChanged((e) => seen.push(e));
    // The core's registration settles on a microtask; the handle must be live by then.
    await Promise.resolve();
    emit?.({ payload: { state: "failed", message: "line one\nline two" } });

    expect(listen).toHaveBeenCalledWith("startup:changed", expect.any(Function));
    expect(seen).toEqual([{ state: "failed", message: "line one\nline two" }]);
    stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});

/**
 * `sync:applied` and `sync:live` — the connection manager's two events (`sync_engine/live.rs`,
 * `sync_engine/commands.rs`). Same trap as every event name in this file: the string is the
 * whole contract and nothing in the type system holds it, so a subscriber spelling either one
 * differently — a hyphen, an underscore — hears nothing at all, forever, with no error
 * anywhere. `RelayOutcome` already exists above as `syncNow`'s answer; `onSyncApplied` hands
 * that same shape through unwrapped rather than redeclaring it.
 */
it("subscribes to sync:applied and hands the payload through unwrapped", async () => {
  const unlisten = vi.fn();
  let emit: ((evt: { payload: RelayOutcome }) => void) | undefined;
  listen.mockImplementation((_name: string, handler: (evt: { payload: RelayOutcome }) => void) => {
    emit = handler;
    return Promise.resolve(unlisten);
  });
  const seen: RelayOutcome[] = [];
  const outcome: RelayOutcome = {
    pushed: 1,
    pulled: 2,
    unreadable: 0,
    applied: 3,
    resurrected: 0,
    cyclesBroken: 0,
    skipped: 0,
    deferred: 0,
    heldNewer: 0,
    dropped: 0,
    moot: 0,
    changed: true,
    baselineOps: 0,
    baselineHistory: 0,
    pullPages: 1,
    pullWhole: false,
  };

  const stop = await ipc.onSyncApplied((o) => seen.push(o));
  emit?.({ payload: outcome });

  expect(listen).toHaveBeenCalledWith("sync:applied", expect.any(Function));
  expect(seen[0]).toEqual(outcome);
  stop();
  expect(unlisten).toHaveBeenCalledTimes(1);
});

it("subscribes to sync:live and hands the payload through unwrapped", async () => {
  const unlisten = vi.fn();
  let emit: ((evt: { payload: SyncLiveEvent }) => void) | undefined;
  listen.mockImplementation((_name: string, handler: (evt: { payload: SyncLiveEvent }) => void) => {
    emit = handler;
    return Promise.resolve(unlisten);
  });
  const seen: SyncLiveEvent[] = [];

  const stop = await ipc.onSyncLive((e) => seen.push(e));
  emit?.({ payload: { state: "connecting" } });

  expect(listen).toHaveBeenCalledWith("sync:live", expect.any(Function));
  expect(seen).toEqual([{ state: "connecting" }]);
  stop();
  expect(unlisten).toHaveBeenCalledTimes(1);
});

/**
 * **The two tests above pin only this side of the seam, and that is the failure this repo has
 * already had twice.** A Rust↔`ipc.ts` contract has no compiler and no shared type: renaming
 * `app.emit("sync:applied", …)` in the crate leaves every assertion here green, because they
 * assert that `onSyncApplied` subscribes to the string *this file* wrote down — a listener
 * hearing nothing, forever, with both suites passing.
 *
 * So the string is read out of the crate, the same way the DTO mirrors below read their struct
 * fields. Two emitters, because the events come from two places: `sync_engine/live.rs` emits
 * both from the background loop, and `sync_engine/commands.rs` emits `sync:applied` again for
 * the manual **Sync now** press.
 *
 * The loop is `grimoire-core`'s, so it speaks through the state's event sink
 * (`events::emit(sink, "name", …)`) and every host forwards what it says; the press is the
 * desktop wrapper's, which still names its window (`app.emit`). On a light host the press is the
 * core's table entry, in `commands.rs` beside the loop's spelling.
 *
 * The `raw.includes` shape is deliberately crude — this is a name check and not a parse. What
 * it can catch is the whole class that has bitten: a rename on either side, a hyphen for a
 * colon, an underscore for a hyphen.
 */
describe("the sync event names agree with the crate that emits them", () => {
  const emitters: [name: string, source: string][] = [
    ["sync_engine/live.rs", syncLiveRs],
    ["sync_engine/commands.rs", syncCommandsRs],
  ];

  // Not `toContain` on the raw sources alone: a pass has to mean "both ends spell it", never
  // "neither end was read", so each source is checked for length first.
  it.each(emitters)("%s was read", (_name, source) => {
    expect(source.length).toBeGreaterThan(1_000);
  });

  it("emits sync:applied on both sides of the boundary", () => {
    expect(syncLiveRs).toContain('events::emit(&*state.events, "sync:applied"');
    expect(syncCommandsRs).toContain('app.emit("sync:applied"');
    expect(ipcSource).toContain('"sync:applied"');
  });

  it("emits sync:live on both sides of the boundary", () => {
    expect(syncLiveRs).toContain('events::emit(sink, "sync:live"');
    expect(ipcSource).toContain('"sync:live"');
  });
});

/**
 * The startup gate's two names, held to the crate. Both are silent when they drift, and in
 * opposite ways: a misspelt event is merely a gate that waits for its poll, but a misspelt command
 * is a poll that rejects forever — and `DesktopBoot` reads a rejection as "still loading", so the
 * window would show the loader for the rest of the session with nothing in any log.
 */
describe("the startup gate's names agree with the crate", () => {
  it("was read", () => {
    expect(startupRs.length).toBeGreaterThan(1_000);
  });

  it("spells the command and the event the way startup.rs does", () => {
    expect(startupRs).toContain("pub fn startup_status(");
    expect(startupRs).toContain('pub const CHANGED_EVENT: &str = "startup:changed";');
    expect(ipcSource).toContain('invoke<StartupStatus>("startup_status")');
    expect(ipcSource).toContain('core.listen<StartupStatus>("startup:changed"');
  });

  it("tags the status on the field the page matches", () => {
    expect(startupRs).toContain('#[serde(tag = "state", rename_all = "camelCase")]');
  });
});

/**
 * Multi-window's four names. Each is a string on both sides with nothing in either type system
 * holding them together — a subscriber spelling the event differently hears nothing, forever.
 */
describe("multi-window's cross-boundary names", () => {
  it("subscribes to db:changed and hands the payload through unwrapped", async () => {
    const unlisten = vi.fn();
    let emit: ((evt: { payload: DbChanged }) => void) | undefined;
    listen.mockImplementation((_name: string, handler: (evt: { payload: DbChanged }) => void) => {
      emit = handler;
      return Promise.resolve(unlisten);
    });
    const seen: DbChanged[] = [];
    const stop = await ipc.onDbChanged((e) => seen.push(e));
    emit?.({ payload: { tables: ["decks"] } });

    expect(listen).toHaveBeenCalledWith("db:changed", expect.any(Function));
    expect(seen).toEqual([{ tables: ["decks"] }]);
    stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(changesRs).toContain('pub const DB_CHANGED: &str = "db:changed";');
    expect(changesRs).toContain("pub tables: Vec<&'static str>,");
  });

  it("opens and counts windows by the Rust commands' names, with no arguments", async () => {
    invoke.mockResolvedValue(undefined);
    await ipc.windowNew();
    expect(invoke).toHaveBeenCalledWith("window_new");
    invoke.mockResolvedValue(2);
    expect(await ipc.windowCount()).toBe(2);
    expect(invoke).toHaveBeenCalledWith("window_count");
    expect(desktopRs).toContain("async fn window_new(");
    expect(desktopRs).toContain("fn window_count(");
  });

  it("asks the scanner lease by its Rust name, and quotes its refusal", async () => {
    invoke.mockResolvedValue(true);
    expect(await ipc.scannerElsewhere()).toBe(true);
    expect(invoke).toHaveBeenCalledWith("scanner_elsewhere");
    expect(scannerRs).toContain("pub fn scanner_elsewhere(");
    // Built from the page's own constant, so the sentence the page draws and the one Rust refuses
    // with are tied here rather than agreeing by hand.
    expect(scannerRs).toContain(`pub const OPEN_ELSEWHERE: &str = "${SCANNER_OPEN_ELSEWHERE}";`);
  });

  /**
   * **The sentence a page is refused the scanner's session in**, tied the same way: the engine
   * answers it from a browser (`scanner::not_in_a_browser_yet`), and `useScannerPrefs` matches on
   * it byte for byte to keep the view from opening a camera and pumping frames into the refusal.
   * A reworded Rust sentence would turn that match off silently, and the pump back on.
   */
  it("quotes the sentence a page is refused the scanner's session in", () => {
    expect(scannerRsCore).toContain(
      `pub const NOT_IN_A_BROWSER_YET: &str = "${SCANNER_NOT_IN_A_BROWSER_YET}";`,
    );
  });

  /**
   * **The two header names, on both sides of both wires.** The desktop reads them off Tauri's
   * request and a light host off the call's arguments (`packages/ui/lib/core/table.ts` sends the
   * headers object as `args`), and both hand `scanner::capture_from` / `frame_from` a lookup by
   * these names — defined once, in the core. The page spells each by hand in `ipc.ts`, so a
   * renamed constant is a capture whose sidecar is silently empty, or a frame and its full copy
   * decoded as one JPEG, on every host. The options header a frame used to carry is gone from
   * the core since there is one scanner (2026-10-24).
   */
  it("names the scanner's two headers as the engine names them", async () => {
    expect(scannerRsCore).toContain('pub const CAPTURE_HEADER: &str = "x-scanner-capture";');
    expect(scannerRsCore).toContain('pub const FULL_HEADER: &str = "x-scanner-full";');
    expect(scannerRsCore).not.toMatch(/pub const (OPTIONS|DETAIL)_HEADER/);
    // And not a second time in the desktop's file, where they lived until the table took them.
    expect(scannerRsDesktop).not.toMatch(/pub const (OPTIONS|DETAIL|CAPTURE|FULL)_HEADER/);

    invoke.mockResolvedValue({});
    await ipc.scannerFrame(new Uint8Array([1]));
    await ipc.scannerFrame(new Uint8Array([1]), new Uint8Array([2]));
    await ipc.scannerCapture(new Uint8Array([1]), {
      expected: "",
      reported: "",
      confidence: "",
      votes: "",
      distance: "",
    });
    const sent = invoke.mock.calls.flatMap(([, , options]) =>
      Object.keys((options as { headers?: Record<string, string> } | undefined)?.headers ?? {}),
    );
    expect(sent.sort()).toEqual(["x-scanner-capture", "x-scanner-full"]);
  });

  /**
   * **The heartbeat takes the lease and sends nothing else.** A mounted Scanner view calls it on
   * mount and once a poll while it stays — the argument object is the trap: the command declares
   * only the managed state and the calling webview, so `{}` or `{ label }` sent from here is a
   * deserialisation error on every beat, and a view whose every beat is refused re-asks the gate
   * forever and never scans.
   */
  it("holds the scanner lease by the heartbeat's Rust name, with no arguments", async () => {
    invoke.mockResolvedValue(undefined);
    await ipc.scannerHold();
    expect(invoke).toHaveBeenCalledWith("scanner_hold");
    expect(scannerRs).toContain("pub fn scanner_hold(");
    expect(desktopRs).toContain("scanner::scanner_hold,");
  });
});

/**
 * `marketplace:progress` — its **own** event rather than a ninth `SyncPhase`.
 *
 * The name is the whole contract and there is nothing in the type system holding it: a
 * subscriber spelling it `marketplace_feed:progress` hears nothing at all, forever, with no
 * error anywhere. It follows `update:progress`'s precedent for a stated reason — `SyncPhase` is
 * a closed union behind a total `PHASE_LABEL` map, so a phase added there would render
 * `undefined` on the ribbon — and the payload carries `marketplace`, because two feeds exist
 * and either can be the one running.
 */
it("unwraps the marketplace:progress payload and returns the unlisten handle", async () => {
  const unlisten = vi.fn();
  let emit: ((evt: { payload: FeedProgressEvent }) => void) | undefined;
  listen.mockImplementation(
    (_name: string, handler: (evt: { payload: FeedProgressEvent }) => void) => {
      emit = handler;
      return Promise.resolve(unlisten);
    },
  );
  const seen: FeedProgressEvent[] = [];

  const stop = await ipc.onMarketplaceProgress((e) => seen.push(e));
  emit?.({
    payload: { marketplace: "cardkingdom", phase: "downloading", done: 5, total: 66_787_283 },
  });

  expect(listen).toHaveBeenCalledWith("marketplace:progress", expect.any(Function));
  expect(seen).toEqual([
    { marketplace: "cardkingdom", phase: "downloading", done: 5, total: 66_787_283 },
  ]);
  stop();
  expect(unlisten).toHaveBeenCalledTimes(1);
});

/**
 * `oracle-tags:progress` — a **hyphen** where both of its neighbours have none.
 *
 * `sync:progress`, `update:progress` and `marketplace:progress` are one word each, and this one
 * is not; `oracle_tags.rs` spells it `oracle-tags:progress` and that string is the whole
 * contract. A subscriber that guessed `oracle_tags:progress` — or `oracletags:progress` —
 * hears nothing at all, forever, with no error anywhere and nothing in the type system holding
 * it. The failure is invisible twice over here: the ribbon simply never draws a line for a
 * refresh that is running perfectly, and the categories it produces are right either way.
 */
it("unwraps the oracle-tags:progress payload and returns the unlisten handle", async () => {
  const unlisten = vi.fn();
  let emit: ((evt: { payload: OracleTagProgressEvent }) => void) | undefined;
  listen.mockImplementation(
    (_name: string, handler: (evt: { payload: OracleTagProgressEvent }) => void) => {
      emit = handler;
      return Promise.resolve(unlisten);
    },
  );
  const seen: OracleTagProgressEvent[] = [];

  const stop = await ipc.onOracleTagProgress((e) => seen.push(e));
  emit?.({ payload: { phase: "downloading", done: 512_000, total: 5_850_000 } });

  expect(listen).toHaveBeenCalledWith("oracle-tags:progress", expect.any(Function));
  expect(seen).toEqual([{ phase: "downloading", done: 512_000, total: 5_850_000 }]);
  stop();
  expect(unlisten).toHaveBeenCalledTimes(1);
});

/**
 * Every command returns `Result<_, String>`, so a rejection carries a bare string —
 * `e.message` would be `undefined` and `String(e)` would be `[object Object]` for the
 * cases that are not strings.
 */
describe("ipcError", () => {
  it("passes a Rust error string through unchanged", () => {
    expect(ipcError("sync already running")).toBe("sync already running");
  });

  it("reads an Error's message", () => {
    expect(ipcError(new Error("window closed"))).toBe("window closed");
  });

  it("never renders an object as [object Object]", () => {
    expect(ipcError({ code: 42 })).toContain('{"code":42}');
  });
});

/**
 * **One shape out of `invoke`, whatever shape went in** (issue #557). Tauri refuses with the
 * command's `Err(String)`, the fake core with an `Error`, and a transport fault with whatever it
 * likes — so a caller that branched on one of them was right on some hosts and wrong on the rest.
 * Every wrapper now rejects with the sentence as a plain string; each case here is one host's
 * shape going in.
 */
describe("a rejected ipc call", () => {
  beforeEach(() => invoke.mockReset());

  it("keeps a Rust refusal's string as it is", async () => {
    invoke.mockRejectedValueOnce("sync already running");
    await expect(ipc.syncStatus()).rejects.toBe("sync already running");
  });

  it("turns an Error into its message", async () => {
    invoke.mockRejectedValueOnce(new Error("window closed"));
    await expect(ipc.syncStatus()).rejects.toBe("window closed");
  });

  it("turns anything else into a sentence rather than an object", async () => {
    invoke.mockRejectedValueOnce({ code: 42 });
    const rejection = await ipc.syncStatus().catch((e: unknown) => e);
    expect(typeof rejection).toBe("string");
    expect(rejection).toContain('{"code":42}');
  });
});

/**
 * The four clears take **no arguments at all**, so the only half of the contract that can drift
 * is the command name — and a name Rust does not register is a runtime rejection with no type
 * error anywhere. These are irreversible commands reached from one button each, so "it silently
 * did nothing" and "it silently did it to the wrong table" are both worth a spelling test.
 */
describe("the Settings clears name the commands `reset.rs` registers", () => {
  it.each([
    ["collectionClear", "collection_clear"],
    ["wishlistClear", "wishlist_clear"],
    ["decksClear", "decks_clear"],
    ["cacheClear", "cache_clear"],
  ] as const)("%s invokes %s with no arguments", async (method, command) => {
    invoke.mockResolvedValue({});

    await ipc[method]();

    expect(invoke).toHaveBeenCalledWith(command);
  });
});

/**
 * The collection's eight folder commands.
 *
 * **Every one of them is a name and a set of argument spellings that nothing type-checks.**
 * `invoke` matches by name against the Rust parameter list, and `collection_folders.rs` renames
 * to camelCase — so a wrapper reaching for a plausible `collection_folder_set` or spelling
 * `parent_id` is a runtime rejection, or worse a bound `None` that files at the root, with no
 * type error anywhere. The eight names below are eight of the `collection_folders::` entries in
 * `desktop.rs`'s `generate_handler!`, and the `null`s are load-bearing: `null` is how a folder is
 * made at the top level, moved back out of one, and how a card is filed back at the root of the
 * collection.
 */
describe("the collection folder wrappers name the commands `collection_folders.rs` registers", () => {
  it("asks for the folder list with no arguments at all", async () => {
    invoke.mockResolvedValue([]);

    await ipc.collectionFolderList();

    // No card id scopes it: a folder belongs to no card, the way a directory belongs to no file.
    expect(invoke).toHaveBeenCalledWith("collection_folder_list");
  });

  it("spells the four folder writes the way their commands declare them", async () => {
    invoke.mockResolvedValue({ id: 2, parentId: null, name: "Binder", kind: "user", deckId: null });

    await ipc.collectionFolderCreate(null, "Binder");
    expect(invoke).toHaveBeenCalledWith("collection_folder_create", {
      parentId: null,
      name: "Binder",
    });

    await ipc.collectionFolderCreate(2, "Rares");
    expect(invoke).toHaveBeenCalledWith("collection_folder_create", { parentId: 2, name: "Rares" });

    await ipc.collectionFolderRename(2, "Trade binder");
    expect(invoke).toHaveBeenCalledWith("collection_folder_rename", {
      id: 2,
      name: "Trade binder",
    });

    // `null` is the root and is a destination rather than an omission — the way back out.
    await ipc.collectionFolderMove(3, null);
    expect(invoke).toHaveBeenCalledWith("collection_folder_move", { id: 3, parentId: null });

    // The whole level in order — {@link ipc.deckFolderReorder}'s rule, one cabinet over. This
    // one alone fences the reader's own `kind`, because it is the only cabinet with one.
    invoke.mockResolvedValue([]);
    await ipc.collectionFolderReorder(2, [5, 3]);
    expect(invoke).toHaveBeenCalledWith("collection_folder_reorder", { parentId: 2, ids: [5, 3] });

    invoke.mockResolvedValue(undefined);
    await ipc.collectionFolderDelete(3);
    expect(invoke).toHaveBeenCalledWith("collection_folder_delete", { id: 3 });
  });

  /**
   * The eighth, and the newest — setting a drawer aside.
   *
   * **`collection_folder_set_locked`, not the `collection_folder_set` this family's own doc names
   * as the plausible wrong guess**, and `locked` is sent on both presses rather than one: it is a
   * flag the caller states, never a toggle the backend works out, so the write is idempotent and
   * two surfaces pressing at once cannot leave the folder in whichever state the second press
   * flipped it to.
   */
  it("spells the lock write and sends the flag both ways round", async () => {
    invoke.mockResolvedValue({
      id: 2,
      parentId: null,
      name: "Binder",
      kind: "user",
      deckId: null,
      sortOrder: 0,
      locked: true,
    });

    await ipc.collectionFolderSetLocked(2, true);
    expect(invoke).toHaveBeenCalledWith("collection_folder_set_locked", { id: 2, locked: true });

    // `false` is a value the wire carries, not an omission — an unlock has to reach the column.
    await ipc.collectionFolderSetLocked(2, false);
    expect(invoke).toHaveBeenLastCalledWith("collection_folder_set_locked", {
      id: 2,
      locked: false,
    });
  });

  /**
   * **Folder rules' four commands** (issue #980) — a write per cabinet that sends the whole list,
   * and a read per cabinet priced at the page's marketplace, `*_folder_summary`'s shape. Both ends
   * of each name, `card_tcgplayer_ids`' rule: the wrapper's literal here, and the desktop's
   * registration and the core's table there, so a rename on one side alone is red. The rule
   * objects travel verbatim: `FolderRule` is an internally tagged enum, and a wrapper that
   * reshaped one would be refused by serde at the boundary.
   */
  it("sends the folder-rule writes and conflict reads under the names their commands declare", async () => {
    const rules: FolderRule[] = [
      { kind: "price", min: null, max: 1 },
      { kind: "colors", values: ["U"] },
      // A group (issue #1053) travels as it nests — the wrapper never flattens one.
      {
        kind: "group",
        op: "or",
        rules: [
          { kind: "rarities", values: ["rare"] },
          { kind: "group", op: "and", rules: [{ kind: "types", values: ["Land"] }] },
        ],
      },
    ];

    invoke.mockResolvedValue({ id: 2, rules });
    await ipc.collectionFolderSetRules(2, rules);
    expect(invoke).toHaveBeenLastCalledWith("collection_folder_set_rules", { id: 2, rules });
    // `[]` is a value the wire carries — it is how a reader clears the rules.
    await ipc.collectionFolderSetRules(2, []);
    expect(invoke).toHaveBeenLastCalledWith("collection_folder_set_rules", { id: 2, rules: [] });

    invoke.mockResolvedValue({ id: 5, rules });
    await ipc.wishlistFolderSetRules(5, rules);
    expect(invoke).toHaveBeenLastCalledWith("wishlist_folder_set_rules", { id: 5, rules });

    const answer = { folders: [{ folderId: 2, entries: 1, copies: 3 }], ids: [7] };
    invoke.mockResolvedValue(answer);
    await expect(ipc.collectionRuleConflicts("cardkingdom")).resolves.toEqual(answer);
    expect(invoke).toHaveBeenLastCalledWith("collection_rule_conflicts", {
      marketplace: "cardkingdom",
    });
    await expect(ipc.wishlistRuleConflicts("tcgplayer")).resolves.toEqual(answer);
    expect(invoke).toHaveBeenLastCalledWith("wishlist_rule_conflicts", {
      marketplace: "tcgplayer",
    });

    for (const command of [
      "collection_folder_set_rules",
      "wishlist_folder_set_rules",
      "collection_rule_conflicts",
      "wishlist_rule_conflicts",
    ]) {
      expect(desktopRs, `\`${command}\` is not registered`).toMatch(new RegExp(`::${command},`));
      expect(commandsRs, `\`${command}\` is not in the core's table`).toMatch(
        new RegExp(`^\\s*(?:read|write|owned) ${command} in \\w+\\(`, "m"),
      );
    }
  });

  /**
   * The one write that is about a **card** rather than a folder, and the one whose name breaks
   * the family's pattern: `collection_set_folder`, not `collection_folder_set`.
   */
  it("moves an owned row with `collection_set_folder`, and `null` is the root", async () => {
    invoke.mockResolvedValue({ id: 7, quantity: 3, removed: false });

    await ipc.collectionSetFolder(7, 4);
    expect(invoke).toHaveBeenCalledWith("collection_set_folder", { id: 7, folderId: 4 });

    // Not an omission: the root of the collection is where every unfiled copy is, and this is
    // the only way back to it.
    await ipc.collectionSetFolder(7, null);
    expect(invoke).toHaveBeenCalledWith("collection_set_folder", { id: 7, folderId: null });
  });

  /**
   * The two writes that move a row across the deck boundary. **The command names have no
   * prefix** — `collection_alloc::commands` exists so the wire name and the function name can be
   * the same word — so neither follows the `collection_*`/`deck_*` family above, and a mirror
   * that "corrected" them would fail only at runtime.
   *
   * `collectionToDeck`'s one caller is the deck builder's Collection Search tab
   * (`features/decks/useCollectionSearch.ts`, 2026-08-23). It had **none** when these names were
   * pinned, which was the reason to pin them: nothing else would have noticed a typo until the
   * day something called it, and by then the four names are load-bearing in a write.
   */
  it("names the two deck-boundary moves without a prefix", async () => {
    invoke.mockResolvedValue({ entryId: 9, fromDeck: null, quantity: 2 });

    await ipc.collectionToDeck(7, 3, { id: 11 }, 2);
    expect(invoke).toHaveBeenCalledWith("collection_to_deck", {
      entryId: 7,
      deckId: 3,
      categoryId: 11,
      categoryName: null,
      quantity: 2,
    });

    // The other arm of {@link DeckPile}: a name the backend finds or creates through
    // `category_for_name`, which is the one write that marks an invented pile `origin: "auto"`.
    // **The two fields are exclusive on the wire and the union is what enforces it** — Rust
    // refuses a payload carrying both in words, and no caller here can build one.
    await ipc.collectionToDeck(7, 3, { name: "Ramp" }, 2);
    expect(invoke).toHaveBeenCalledWith("collection_to_deck", {
      entryId: 7,
      deckId: 3,
      categoryId: null,
      categoryName: "Ramp",
      quantity: 2,
    });

    // Addressed by `deck_cards.id` — the one deck command that is, where every other one takes
    // the grain.
    const out = await ipc.deckToCollection(42, 2);
    expect(invoke).toHaveBeenCalledWith("deck_to_collection", { deckCardId: 42, quantity: 2 });
    expect(out.entryId).toBe(9);
  });

  /**
   * **The pile is read by its `id`'s *value*, never by the key being present.**
   *
   * Both members of {@link DeckPile} declare `id` — the name arm as `?: undefined`, which is the
   * whole trick that stops `{ id, name }` satisfying either — so `{ name: "Ramp", id: undefined }`
   * is a legal `DeckPile` that an `"id" in pile` test calls the id arm. That sends
   * `categoryId: undefined, categoryName: null`, both of which deserialise to `None`, and
   * `Pile::from_args` answers `NO_CATEGORY`: a filing by name refused for naming no pile.
   *
   * No caller writes it today — both build object literals — which is exactly why it is pinned
   * here rather than left to the day one spreads a partial object into the argument.
   */
  it("reads the pile by the id's value, not by the key being there", async () => {
    invoke.mockResolvedValue({ entryId: 9, fromDeck: null, deckCardId: 4, quantity: 1 });

    await ipc.collectionToDeck(7, 3, { name: "Ramp", id: undefined }, 1);

    expect(invoke).toHaveBeenCalledWith("collection_to_deck", {
      entryId: 7,
      deckId: 3,
      categoryId: null,
      categoryName: "Ramp",
      quantity: 1,
    });
  });

  /**
   * **What moved is the answer, never the argument.** A deck card nobody owned reports `0` and
   * `entryId: null` rather than failing — the group is the record of which cards the reader
   * actually has behind a list — and a caller that quoted its own `quantity` would tell them
   * two copies are on their desk when none are.
   */
  it("reports what a cut actually moved, which can be nothing", async () => {
    invoke.mockResolvedValue({ entryId: null, fromDeck: null, quantity: 0 });

    const out = await ipc.deckToCollection(42, 2);

    expect(out).toEqual({ entryId: null, fromDeck: null, quantity: 0 });
  });

  it("prices the folder summary at the marketplace it is given", async () => {
    invoke.mockResolvedValue([{ folderId: 4, cards: 12, value: null }]);

    const rows = await ipc.collectionFolderSummary("cardkingdom");

    expect(invoke).toHaveBeenCalledWith("collection_folder_summary", {
      marketplace: "cardkingdom",
    });
    // `null`, never `0`: a folder of cards the feed has never listed is unpriced rather than
    // worthless, and the tile draws an em dash for it.
    expect(rows[0].value).toBeNull();
  });

  /**
   * The folder an **add** files into, which is a field on `EntryInput` rather than a command of
   * its own — because `folder_id` is part of the collection's storage grain, so adding the same
   * printing to two folders is two rows.
   */
  it("carries the add's destination folder on the entry", async () => {
    invoke.mockResolvedValue({ id: 1, quantity: 1, removed: false });

    await ipc.collectionAdd({ cardId: "bolt", finish: "nonfoil", quantity: 1, folderId: 4 });

    expect(invoke).toHaveBeenCalledWith("collection_add", {
      entry: { cardId: "bolt", finish: "nonfoil", quantity: 1, folderId: 4 },
    });
  });
});

/**
 * The five share commands — publishing one of those folders read-only.
 *
 * **`invoke` matches by name**, and Tauri camel-cases a command's parameters — so a wrapper
 * spelling `folder_uid` binds nothing, the command is handed `None`, and `None` is not a
 * rejection here: it is **the whole collection**. That is the failure this block exists for, and
 * it is worse than an error — a publish that succeeds and shares more than the reader asked for.
 *
 * These expectations are hand-typed, so they pin the two sides against a third opinion rather
 * than against the crate; `share_create declares every argument ipc.ts sends it` above is the
 * half that reads `share/commands.rs` itself. Neither is redundant: this one sees the *values*
 * a wrapper sends, that one sees a name this file could have got wrong twice.
 */
describe("the share wrappers name the commands `share/commands.rs` registers", () => {
  /** One published share, shaped as `ShareRow` serializes — nine fields, `ownerName` and `url`
   *  among them, because both are stored columns rather than anything a page rebuilds. */
  const row = {
    id: "kQ2p7fMx9Lb0RtVw",
    folderUid: "uid-1",
    title: "Trade binder",
    ownerName: "Giradeli",
    url: "https://share.example/s/kQ2p7fMx9Lb0RtVw",
    fields: ["value"],
    state: "live",
    published: 1_757_308_800,
    updatedAt: 1_757_308_800,
  };

  it("sends a folder share under `folderUid`, and a whole-collection share as null", async () => {
    invoke.mockResolvedValue(row);

    await ipc.shareCreate("uid-1", "Giradeli", { condition: true, lang: true, value: true });
    expect(invoke).toHaveBeenCalledWith("share_create", {
      folderUid: "uid-1",
      ownerName: "Giradeli",
      fields: { condition: true, lang: true, value: true },
    });

    // `null` is the whole collection, and it has to reach the wire as a value rather than as an
    // omitted key — an absent `folderUid` and an explicit null are the same on this wire only
    // because Rust reads `Option`; do not rely on it.
    await ipc.shareCreate(null, "Giradeli", { condition: false, lang: false, value: false });
    expect(invoke).toHaveBeenLastCalledWith("share_create", {
      folderUid: null,
      ownerName: "Giradeli",
      fields: { condition: false, lang: false, value: false },
    });
  });

  /**
   * **Three booleans under their own names, never a list of field names** — `ShareFieldsArg` is
   * a struct precisely so a page cannot invent a fourth field by spelling one.
   *
   * Each of the three is `#[serde(default)]`, which is what makes a misspelling here silent
   * rather than a rejection: it arrives `false`, the publish succeeds, and the column the reader
   * ticked is missing from every card in the snapshot. So the three are sent **mixed** here
   * rather than all on or all off, which is what the case above sends: a wrapper that passed two
   * of them through each other's names satisfies both of those and only this one.
   */
  it("names each of the three field switches, on and off", async () => {
    invoke.mockResolvedValue(row);

    await ipc.shareCreate(null, "Giradeli", { condition: true, lang: false, value: true });

    expect(invoke).toHaveBeenLastCalledWith("share_create", {
      folderUid: null,
      ownerName: "Giradeli",
      fields: { condition: true, lang: false, value: true },
    });
  });

  it.each([
    ["shareRefresh", "share_refresh"],
    ["shareRevoke", "share_revoke"],
  ] as const)("%s sends the id under `id`", async (method, command) => {
    invoke.mockResolvedValue(method === "shareRefresh" ? row : undefined);

    await ipc[method]("kQ2p7fMx9Lb0RtVw");

    expect(invoke).toHaveBeenCalledWith(command, { id: "kQ2p7fMx9Lb0RtVw" });
  });

  it("shareList takes no arguments", async () => {
    invoke.mockResolvedValue([]);

    await ipc.shareList();

    expect(invoke).toHaveBeenCalledWith("share_list");
  });

  /**
   * **`share_open` answers unknown JSON on purpose, and this pins that the wrapper passes it
   * through untouched.**
   *
   * The crate answers `serde_json::Value` because spec §10 wants a snapshot from a *newer* build
   * told about rather than refused, and a strict Rust struct turns that into a parse error at the
   * wrong layer. `parseSnapshot` in `@/lib/shareSnapshot` is what draws the conclusion, so a
   * wrapper that narrowed the answer here would be a fourth implementation of the format.
   */
  it("shareOpen sends the pasted link under `url` and answers what it was given", async () => {
    const body = { v: 1, title: "Trade binder", cards: [], folders: [] };
    invoke.mockResolvedValue(body);

    const out = await ipc.shareOpen("https://share.example/s/kQ2p7fMx9Lb0RtVw");

    expect(invoke).toHaveBeenCalledWith("share_open", {
      url: "https://share.example/s/kQ2p7fMx9Lb0RtVw",
    });
    expect(out).toEqual(body);
  });
});

/**
 * The integrations switch's four commands (issue #1396, plan §3.3).
 *
 * `invoke` matches arguments by name, so a wrapper that spelt `fields` differently would have the
 * key **dropped** rather than refused, and the store would be created carrying none of the
 * columns the reader ticked. The five switches are sent **mixed** — `ShareFields`' lesson above:
 * all on or all off cannot tell two booleans passed through each other's names apart.
 */
describe("the integrations wrappers name the commands plan §3.3 declares", () => {
  const status = {
    available: true,
    entitled: true,
    enabled: true,
    fields: { condition: true, lang: false, value: true, tags: false, notes: true },
    checkedAt: 1_786_266_000,
    publishedAt: 1_786_266_000,
    error: null,
  };

  it.each([
    ["integrationsStatus", "integrations_status"],
    ["integrationsDisable", "integrations_disable"],
  ] as const)("%s takes no arguments", async (method, command) => {
    invoke.mockResolvedValue(status);

    await ipc[method]();

    expect(invoke).toHaveBeenCalledWith(command);
  });

  it.each([
    ["integrationsEnable", "integrations_enable"],
    ["integrationsSetFields", "integrations_set_fields"],
  ] as const)("%s sends the five switches under `fields`", async (method, command) => {
    invoke.mockResolvedValue(status);

    const out = await ipc[method]({
      condition: true,
      lang: false,
      value: true,
      tags: false,
      notes: true,
    });

    expect(invoke).toHaveBeenCalledWith(command, {
      fields: { condition: true, lang: false, value: true, tags: false, notes: true },
    });
    // The answer is handed back whole: the panel writes it straight into its cache.
    expect(out).toEqual(status);
  });
});

/**
 * The local MCP server's seven commands (issues #1395 and #1396, PR 1) — desktop-only; the first
 * five answer a fresh {@link McpStatus}, the last two build Claude Desktop's extension.
 *
 * Six take no arguments, `sticky_notes`' trap: an argument object sent to a command that
 * declares none is a deserialisation error and not a type error. `mcp_set_port` takes one, and
 * `port` under that name is the case worth writing down — `invoke` matches by name, and a wrapper
 * that sent `{ value }` would type-check and be refused with a sentence about a missing field.
 *
 * **The parameters are read off the crate, found by search** (the entry tags' way): whichever
 * file under `src-tauri/src/mcp/` declares a command, it must be declared exactly once and with
 * exactly the parameters the wrapper sends — the managed state and the app handle aside, which
 * Tauri injects and no caller names. `port` is held to `u16` too, because that is what the panel's
 * 1024–65535 check is the lower half of: a wider type would accept a port the panel refuses.
 */
describe("the local MCP server's wrappers name the commands mcp/mod.rs declares", () => {
  const status: McpStatus = {
    enabled: true,
    running: true,
    port: 39147,
    url: "http://127.0.0.1:39147/mcp",
    token: "ab".repeat(32),
    error: null,
  };

  it.each([
    ["mcpStatus", "mcp_status"],
    ["mcpEnable", "mcp_enable"],
    ["mcpDisable", "mcp_disable"],
    ["mcpRotateToken", "mcp_rotate_token"],
  ] as const)("%s takes no arguments", async (method, command) => {
    invoke.mockResolvedValue(status);

    // The answer is handed back whole: the panel writes it straight into its cache.
    expect(await ipc[method]()).toEqual(status);
    expect(invoke).toHaveBeenCalledWith(command);
  });

  it("mcpClaudeDesktopInstall and mcpClaudeDesktopSave take no arguments", async () => {
    invoke.mockResolvedValue(null);
    await ipc.mcpClaudeDesktopInstall();
    expect(invoke).toHaveBeenCalledWith("mcp_claude_desktop_install");

    invoke.mockResolvedValue(true);
    expect(await ipc.mcpClaudeDesktopSave()).toBe(true);
    expect(invoke).toHaveBeenCalledWith("mcp_claude_desktop_save");
  });

  it("mcpSetPort sends the port under `port`", async () => {
    invoke.mockResolvedValue({ ...status, port: 40000, url: "http://127.0.0.1:40000/mcp" });

    await ipc.mcpSetPort(40000);

    expect(invoke).toHaveBeenCalledWith("mcp_set_port", { port: 40000 });
  });

  it("mcpSearchShown sends the id and the report under their own names", async () => {
    invoke.mockResolvedValue(null);
    const report: SearchShownReport = {
      total: 3,
      totalIsCapped: false,
      keywords: ["t:creature"],
      words: "",
      unknownTags: [],
      failure: null,
    };

    await ipc.mcpSearchShown(7, report);

    expect(invoke).toHaveBeenCalledWith("mcp_search_shown", { id: 7, report });
  });

  const MCP_SOURCES = import.meta.glob<string>(
    ["/apps/desktop/src-tauri/src/mcp/**/*.rs", "!/apps/desktop/src-tauri/src/mcp/**/*tests.rs"],
    { query: "?raw", import: "default", eager: true },
  );

  /**
   * `name: type` for each parameter of the one `#[tauri::command]` called `command` under `mcp/`,
   * less what Tauri injects. Depth-counted from the `(` to its match, so a `State<'_, Mutex<…>>`
   * with commas of its own is one parameter.
   */
  const declared = (command: string): [name: string, type: string][] => {
    const commandAt = new RegExp(`#\\[tauri::command[^\\]]*\\]\\s*pub (?:async )?fn ${command}\\(`);
    const homes = Object.entries(MCP_SOURCES).flatMap(([path, src]) => {
      const m = commandAt.exec(src);
      return m === null ? [] : [[path, src.slice(m.index + m[0].length)] as const];
    });
    expect(
      homes.map(([path]) => path),
      `\`${command}\` should be one \`#[tauri::command]\` under src-tauri/src/mcp/`,
    ).toHaveLength(1);
    const rest = homes[0][1];
    const params: string[] = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < rest.length; i += 1) {
      const c = rest[i];
      if (c === "(" || c === "<" || c === "[") depth += 1;
      else if ((c === ">" && rest[i - 1] !== "-") || c === "]") depth -= 1;
      else if (c === ")") {
        if (depth === 0) {
          params.push(rest.slice(from, i));
          break;
        }
        depth -= 1;
      } else if (c === "," && depth === 0) {
        params.push(rest.slice(from, i));
        from = i + 1;
      }
    }
    return (
      params
        .map((p) => p.trim())
        .filter((p) => p !== "")
        .map((p) => {
          const at = p.search(/:(?!:)/);
          return [
            p
              .slice(0, at)
              .replace(/^mut\s+/, "")
              .trim(),
            p.slice(at + 1).trim(),
          ] as [string, string];
        })
        // `State` at the end of a name, not a word: the module's `SlotState<'_>` is an alias of
        // `tauri::State`, injected like it.
        .filter(([, type]) => !/(State|AppHandle|Window|Webview)\b/.test(type))
    );
  };

  it.each([
    "mcp_status",
    "mcp_enable",
    "mcp_disable",
    "mcp_rotate_token",
    "mcp_claude_desktop_install",
    "mcp_claude_desktop_save",
  ])("%s declares no parameter a caller names", (command) => {
    expect(
      Object.keys(MCP_SOURCES).length,
      "nothing read under src-tauri/src/mcp/",
    ).toBeGreaterThan(0);
    expect(declared(command)).toEqual([]);
  });

  it("mcp_set_port declares `port: u16` and nothing else a caller names", () => {
    expect(
      Object.keys(MCP_SOURCES).length,
      "nothing read under src-tauri/src/mcp/",
    ).toBeGreaterThan(0);
    expect(declared("mcp_set_port")).toEqual([["port", "u16"]]);
  });

  it("mcp_search_shown declares `id: u64` and `report: SearchShownReport`, the names the wrapper sends", () => {
    expect(
      Object.keys(MCP_SOURCES).length,
      "nothing read under src-tauri/src/mcp/",
    ).toBeGreaterThan(0);
    expect(declared("mcp_search_shown")).toEqual([
      ["id", "u64"],
      ["report", "SearchShownReport"],
    ]);
  });
});

/**
 * The review list's four commands (issue #1396, plan `2026-10-29-integrations-intents.md` §3.5).
 *
 * Arguments by their Rust names, for the switch's reason above: `invoke` drops a misspelt key,
 * and `integrations_set_automatic` with its `on` dropped would be refused as a missing argument at
 * best. `source` and `kind` are sent **different**, so two passed through each other's names show.
 */
describe("the review wrappers name the commands plan §3.5 declares", () => {
  const review = {
    intents: [],
    automatic: [{ source: "mcp", kind: "wishlist.add", on: false, fixed: false }],
  };

  it("integrationsReview takes no arguments", async () => {
    invoke.mockResolvedValue(review);
    expect(await ipc.integrationsReview()).toEqual(review);
    expect(invoke).toHaveBeenCalledWith("integrations_review");
  });

  it.each([
    ["integrationsReviewApply", "integrations_review_apply"],
    ["integrationsReviewDecline", "integrations_review_decline"],
  ] as const)("%s sends the intent under `id`", async (method, command) => {
    invoke.mockResolvedValue(review);
    expect(await ipc[method]("AAAAAAAAAAAAAAAAAAAAAA")).toEqual(review);
    expect(invoke).toHaveBeenCalledWith(command, { id: "AAAAAAAAAAAAAAAAAAAAAA" });
  });

  it("integrationsSetAutomatic sends `source`, `kind` and `on`", async () => {
    invoke.mockResolvedValue(review);
    await ipc.integrationsSetAutomatic("mcp", "wishlist.add", true);
    expect(invoke).toHaveBeenCalledWith("integrations_set_automatic", {
      source: "mcp",
      kind: "wishlist.add",
      on: true,
    });
  });
});

/**
 * Pairing's commands — spec §7.5 and §7.6.
 *
 * **The number is deliberately not written down.** This line said *eight* while `desktop.rs`
 * registered nine; a count is a fact about a tree and every open branch has a different one, which
 * is the same argument `apps/desktop/src-tauri/CLAUDE.md` already makes about this exact list.
 *
 * `invoke` matches arguments **by name**, so a wrapper that spells one differently fails at
 * runtime with a deserialization error and no type error anywhere. These pin the three names
 * Rust declares: `code`, `deviceId` and `name`. **`response` and `sealedKey` are gone from this
 * list** (they were `sync_pairing_respond`'s and `sync_pairing_complete`'s own): a relay carries
 * both blobs now, so the two commands that used to hand them to a reader for hand-carrying are
 * folded into `sync_pairing_poll`, which takes no arguments of its own.
 */
describe("pairing", () => {
  const status = {
    deviceId: "aa".repeat(16),
    deviceName: "MAIN-PC",
    groupId: null,
    epoch: null,
    devices: [],
  };

  it("reads the panel with no arguments", async () => {
    invoke.mockResolvedValue(status);

    const answered = await ipc.syncPairingStatus();

    expect(invoke).toHaveBeenCalledWith("sync_pairing_status");
    // `groupId` and `epoch` are null on an unpaired device, and the panel draws a different
    // section for that — a mirror that typed them as numbers would make "not paired" and
    // "in a group with epoch 0" the same thing.
    expect(answered.groupId).toBeNull();
    expect(answered.epoch).toBeNull();
  });

  it("starts an offer with no arguments and reads back both forms of it", async () => {
    invoke.mockResolvedValue({ code: "ABCDE-FGHJK", qr: { width: 21, modules: [true, false] } });

    const offer = await ipc.syncPairingBegin();

    expect(invoke).toHaveBeenCalledWith("sync_pairing_begin");
    expect(offer.code).toBe("ABCDE-FGHJK");
    // The matrix is booleans, not a data URI: the page draws the SVG.
    expect(offer.qr.modules[0]).toBe(true);
  });

  it("sends the typed code under `code` and answers six digits, and nothing to carry back", async () => {
    invoke.mockResolvedValue({ sas: "042913" });

    const shake = await ipc.syncPairingAccept("ABCDE-FGHJK");

    expect(invoke).toHaveBeenCalledWith("sync_pairing_accept", { code: "ABCDE-FGHJK" });
    // A string and not a number, and the leading zero is why: `042913` and `42913` are the
    // same number and not the same code, and the reader is comparing characters.
    expect(shake.sas).toBe("042913");
    // `PairingHandshake` no longer has a `response` field to carry to the other device — the
    // relay is what carries it now (spec §1).
    expect(shake).not.toHaveProperty("response");
  });

  it("confirms with no arguments and answers the sealed key", async () => {
    invoke.mockResolvedValue({ sealedKey: "SEALED" });

    const sealed = await ipc.syncPairingConfirm();

    expect(invoke).toHaveBeenCalledWith("sync_pairing_confirm");
    expect(sealed.sealedKey).toBe("SEALED");
  });

  /**
   * `sync_pairing_poll` replaces `sync_pairing_respond` and `sync_pairing_complete` — one
   * command, no arguments, asked on an interval rather than pressed once a paste box is filled.
   */
  it("polls with no arguments and answers idle when nothing is in flight", async () => {
    invoke.mockResolvedValue({ stage: "idle", sas: null });

    const progress = await ipc.syncPairingPoll();

    expect(invoke).toHaveBeenCalledWith("sync_pairing_poll");
    expect(progress.stage).toBe("idle");
    expect(progress.sas).toBeNull();
  });

  it("polls and answers the six digits once both sides have them", async () => {
    invoke.mockResolvedValue({ stage: "compare", sas: "042913" });

    const progress = await ipc.syncPairingPoll();

    expect(invoke).toHaveBeenCalledWith("sync_pairing_poll");
    expect(progress.stage).toBe("compare");
    expect(progress.sas).toBe("042913");
  });

  it("cancels with no arguments", async () => {
    invoke.mockResolvedValue(undefined);

    await ipc.syncPairingCancel();

    expect(invoke).toHaveBeenCalledWith("sync_pairing_cancel");
  });

  it("renames and revokes by `deviceId`", async () => {
    invoke.mockResolvedValue(undefined);

    await ipc.syncDeviceRename("cc".repeat(16), "Phone");
    expect(invoke).toHaveBeenCalledWith("sync_device_rename", {
      deviceId: "cc".repeat(16),
      name: "Phone",
    });

    await ipc.syncDeviceRevoke("cc".repeat(16));
    expect(invoke).toHaveBeenCalledWith("sync_device_revoke", { deviceId: "cc".repeat(16) });
  });

  it("reads the relay with no arguments", async () => {
    invoke.mockResolvedValue({
      paired: false,
      pending: 0,
      lastSyncAt: null,
      reviewCount: 0,
    });

    const status = await ipc.syncRelayStatus();

    expect(invoke).toHaveBeenCalledWith("sync_relay_status");
    expect(status.pending).toBe(0);
  });

  /**
   * **`sync_relay_set_url` is gone, and this is the assertion that says so rather than a gap.**
   * The relay became one hosted service whose address is compiled into the crate, so there is
   * nothing for a reader to set — and a mirror that kept the method would leave `ipc.ts`
   * offering a command `desktop.rs` no longer registers, which fails at the IPC boundary and
   * nowhere a type-checker looks. `relayUrl` left the same way and for the same reason: what
   * makes sync on or off is now an entitlement.
   */
  it("no longer offers a way to set a relay address", () => {
    expect(ipc).not.toHaveProperty("syncRelaySetUrl");
  });

  it("begins a Patreon connection with no arguments, and opens nothing itself", async () => {
    invoke.mockResolvedValue("https://www.patreon.com/oauth2/authorize?client_id=x&state=y");

    const url = await ipc.syncPatreonBegin();

    expect(invoke).toHaveBeenCalledWith("sync_patreon_begin");
    // A string and not a side effect: the browser hop belongs to the `opener` plugin, which is
    // TypeScript's, so a panel that merely *offers* to connect has visited nothing.
    expect(url).toMatch(/^https:\/\//);
  });

  it("sends the claim code under `code`", async () => {
    invoke.mockResolvedValue({
      entitled: true,
      status: "active",
      since: 1_756_000_000,
      groupBound: true,
    });

    const supporter = await ipc.syncPatreonClaim("PQRS-TVWX-YZ01");

    expect(invoke).toHaveBeenCalledWith("sync_patreon_claim", { code: "PQRS-TVWX-YZ01" });
    expect(supporter.entitled).toBe(true);
  });

  /**
   * **Four fields, `camelCase`, and two of them are worth an assertion of their own.**
   *
   * The Rust is `group_bound` under `#[serde(rename_all = "camelCase")]`, and it is the only
   * signal separating *Membership ended* from *Not connected* — a lapse clears the refresh
   * secret **and** the date, so `entitled`, `status` and `since` all read exactly as they do on
   * a device out of the box. A mirror that misspelled that one field would leave every lapsed
   * reader told they had never connected, with nothing red anywhere.
   *
   * ⚠️ **`entitled` is the second, and it is here because this file is the only fence there
   * is.** The crate renamed `connected` → `entitled` in spec §2.5 and this hand-written mirror
   * kept the old spelling for a wave: TypeScript compiled, every test passed, and
   * `status.connected` was `undefined` in the shipped window — so `supporterState` fell to
   * *Not connected* and drew **Connect Patreon at a paid-up supporter on every device but one**.
   * Naming the field in a mock is what makes the next such rename a red build; a mock that keeps
   * an old spelling is green for ever.
   */
  it("reads the supporter status with no arguments, and names its fields in camelCase", async () => {
    invoke.mockResolvedValue({
      entitled: false,
      status: "dead",
      since: null,
      groupBound: true,
    });

    const supporter = await ipc.syncSupporterStatus();

    expect(invoke).toHaveBeenCalledWith("sync_supporter_status");
    expect(supporter.groupBound).toBe(true);
    expect(supporter.since).toBeNull();
    // Named rather than inferred: a DTO that stopped carrying this field would answer
    // `undefined`, which is falsy and would satisfy a `toBeFalsy()` written for tidiness.
    expect(supporter.entitled).toBe(false);
  });

  /**
   * The other half of the same fence, and **it is a compile-time assertion rather than a
   * runtime one**.
   *
   * A mirror that carried *both* names — the rename made as an addition — would satisfy every
   * assertion above while a call site went on reading the dead one. Nothing at runtime can
   * catch that: `invoke` is mocked here, so `Object.keys` would only ever report the keys this
   * file's own fixture wrote, which is an assertion reading its own constant. `@ts-expect-error`
   * is the check that bites — it fails the build when the line **stops** being an error, which
   * is precisely the day `connected` comes back.
   */
  it("carries no `connected` field, which is the name that was renamed away", async () => {
    invoke.mockResolvedValue({
      entitled: true,
      status: "active",
      since: 1_756_000_000,
      groupBound: true,
    });

    const supporter = await ipc.syncSupporterStatus();

    // @ts-expect-error `connected` became `entitled` in spec §2.5. If this stops erroring the
    // dead name is back on the interface and a call site can read it again.
    expect(supporter.connected).toBeUndefined();
  });

  it("syncs now with no arguments, and null is not a failure", async () => {
    invoke.mockResolvedValue(null);

    // `null` means there was nothing to do — no connected membership, or no pairing group —
    // which is the state every existing installation is in and is not an error.
    expect(await ipc.syncNow()).toBeNull();
    expect(invoke).toHaveBeenCalledWith("sync_now");
  });

  it("reads the socket's current state with no arguments", async () => {
    invoke.mockResolvedValue("connecting");

    expect(await ipc.syncLiveState()).toBe("connecting");
    expect(invoke).toHaveBeenCalledWith("sync_live_state");
  });

  it("lists the review queue with no arguments and clears one row by table and uid", async () => {
    invoke.mockResolvedValue([]);
    await ipc.syncReviewList();
    expect(invoke).toHaveBeenCalledWith("sync_review_list");

    // By `sync_uid` and never by a rowid: `muted_tags` has none at all, and a rowid means
    // nothing on the other device anyway.
    await ipc.syncReviewClear("collection_entries", "aa".repeat(16));
    expect(invoke).toHaveBeenCalledWith("sync_review_clear", {
      table: "collection_entries",
      uid: "aa".repeat(16),
    });
  });
});
/**
 * **`packages/ui/lib/ipc.ts` is a hand-written mirror and nothing in the build type-checks it against
 * the crate.** A field added to a Rust DTO and forgotten here is `undefined` at the call site
 * with no type error anywhere; a field renamed on either side is the same. Every other pin in
 * this file guards an *argument* name — the shape going out. This one guards the shape coming
 * back, for the one DTO the card walls are built on.
 *
 * Read as text rather than reflected over, because there is nothing to reflect over: a
 * TypeScript `interface` is erased at run time and the Rust struct is not in this process at
 * all. `#[serde(rename_all = "camelCase")]` makes the mapping mechanical, which is what lets
 * two lists of names be compared instead of two schemas.
 */
describe("the CardSummary mirror agrees with the Rust struct field for field", () => {
  /**
   * Both parsers split on `/\r?\n/` rather than on `"\n"`, and it is not tidiness.
   *
   * A file's line endings are not a fact about the code in it, but `body.indexOf("}")` compares
   * a whole line — so a source checked out or written with CRLF ends every struct in `"}\r"`,
   * the closing brace is never found, and the row fails with `has no closing brace` for a
   * mirror that is perfectly correct. That is a *fence reporting a drift that does not exist*,
   * which is worse than the drift: it trains a reader to disbelieve this table. Two of the
   * `card-scanner` sources were CRLF and four were LF when the scanner rows were added
   * (2026-09-08), which is the shape this arrives in — an editor or a generated write flips one
   * file and nothing else in either build notices.
   */
  const srcLines = (text: string): string[] => text.split(/\r?\n/);

  /**
   * The `pub` fields of a `pub struct` in a Rust source file, in declaration order — each with
   * its type as written and the run of attribute and doc lines directly above it.
   *
   * {@link rustFields} is this less the skipped fields, and it is what every table below reads.
   * The walk at the bottom of this block reads the attributes as well, because it meets the two
   * the tables never had to: `#[serde(flatten)]`, whose field carries no key of its own, and a
   * field-level `#[serde(rename = "…")]`.
   */
  const rustFieldDecls = (
    src: string,
    name: string,
  ): { name: string; type: string; attrs: string[] }[] => {
    const start = src.indexOf(`pub struct ${name} {`);
    expect(start, `\`pub struct ${name}\` is not in the Rust source given`).toBeGreaterThan(-1);
    const body = srcLines(src.slice(start)).slice(1);
    const end = body.indexOf("}");
    expect(end, `\`${name}\` has no closing brace`).toBeGreaterThan(0);
    // `r#match` is the one raw identifier in either tree, because `match` is a keyword in Rust
    // and is not one in TypeScript — the page reads `verdict.match`, so the mirror carries the
    // bare name and the parser has to see through the prefix.
    //
    // The attributes are the whole run above the field, not only the line before it: a doc
    // comment between `#[serde(…)]` and `pub name:` is legal Rust, and a parser that looked one
    // line up would read that field as plain.
    const lines = body.slice(0, end);
    return lines.flatMap((line, i) => {
      const field = /^\s*pub\s+(?:r#)?([a-z0-9_]+)\s*:\s*(.*?),?\s*$/.exec(line);
      if (!field) return [];
      const attrs: string[] = [];
      for (let j = i - 1; j >= 0 && /^\s*(?:#\[|\/\/)/.test(lines[j]); j--) attrs.push(lines[j]);
      return [{ name: field[1], type: field[2], attrs }];
    });
  };

  /** Field names of a `pub struct` in a Rust source file, in declaration order. */
  const rustFields = (src: string, name: string): string[] =>
    // **Two things the plain `pub name:` line cannot express.**
    //
    // A `#[serde(skip)]` field is not in the JSON at all, so it must not be in the mirror
    // either — `Device::public_key` is the live one, and the row for `PairedDevice` would fail
    // for a field the page can never receive. The attribute is on a line *before* the field, so
    // the walk needs the neighbouring lines and not just its own. `skip_serializing_if` is
    // deliberately not matched: that field *is* in the JSON whenever it has a value, and
    // `Verdict::error` is the one that has to stay.
    rustFieldDecls(src, name)
      .filter((d) => !d.attrs.some((a) => /^\s*#\[serde\(skip\)\]/.test(a)))
      .map((d) => d.name);

  /**
   * Where `export interface X` starts, whether or not it `extends` anything.
   *
   * The `extends` arm is the walk's: until it, every caller named a plain interface and the two
   * that extend one (`CollectionQuery`, `TokenPrinting`) were sliced by hand where they are
   * tested. The walk meets all three of them and reads the parents itself.
   */
  const tsInterfaceAt = (src: string, name: string): RegExpExecArray | null =>
    new RegExp(`^export interface ${name}(?: extends ([^{]+))? \\{`, "m").exec(src);

  /** Field names of an exported `interface`, comments stripped first. */
  const tsFields = (src: string, name: string): string[] => {
    const start = tsInterfaceAt(src, name)?.index ?? -1;
    expect(start, `\`export interface ${name}\` is not in ipc.ts`).toBeGreaterThan(-1);
    const body = srcLines(src.slice(start)).slice(1);
    const end = body.indexOf("}");
    expect(end, `\`${name}\` has no closing brace`).toBeGreaterThan(0);
    return body
      .slice(0, end)
      .join("\n")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .map((line) => /^ {2}([A-Za-z0-9_]+)\??:/.exec(line)?.[1])
      .filter((f): f is string => f !== undefined);
  };

  const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

  it("carries every field the Rust struct declares, and no field it does not", () => {
    const rust = rustFields(searchRs, "CardSummary").map(camel);
    const ts = tsFields(ipcSource, "CardSummary");

    // Not `toEqual` on the raw arrays: the parsers are the thing under suspicion, so a pass
    // has to mean "both found fields", never "both found nothing".
    expect(rust.length).toBeGreaterThan(10);
    expect(ts.length).toBeGreaterThan(10);
    expect([...ts].sort()).toEqual([...rust].sort());
  });

  /**
   * The request's side of the same rot, for the one field on it that changes what a *number*
   * means rather than which rows come back.
   *
   * A misspelling here is silent in the worst way this file guards: `#[serde(default)]` means
   * an unrecognised key is simply dropped, so the deck builder would go on rendering every
   * copy the reader owns — the exact behaviour issue #349 reports — with a green build, a
   * passing wall and no error anywhere. Pinned by name rather than field for field, because
   * `SearchRequest`'s two sides part company on purpose elsewhere (`CardFilters` is flattened
   * into the Rust struct and spelled out in the TypeScript one).
   */
  it("names the deck-relative owned scope on both sides of the search request", () => {
    expect(rustFields(searchRs, "SearchRequest")).toContain("available_for_deck");
    expect(tsFields(ipcSource, "SearchRequest")).toContain("availableForDeck");
  });

  /** Variant names of a `pub enum` in a Rust source file, in declaration order. */
  const rustVariants = (src: string, name: string): string[] => {
    const start = src.indexOf(`pub enum ${name} {`);
    expect(start, `\`pub enum ${name}\` is not in the Rust source given`).toBeGreaterThan(-1);
    const body = srcLines(src.slice(start)).slice(1);
    const end = body.indexOf("}");
    expect(end, `\`${name}\` has no closing brace`).toBeGreaterThan(0);
    return body
      .slice(0, end)
      .join("\n")
      .replace(/\/\/.*$/gm, "")
      .split(/[,\n]/)
      .map((piece) => piece.trim())
      .filter((piece) => /^[A-Z][A-Za-z0-9]*$/.test(piece));
  };

  /**
   * What `#[serde(rename_all = "camelCase")]` does to a **variant**, which is not what
   * {@link camel} does to a field: a variant is already PascalCase, so serde only lower-cases
   * its first character — `Cmc` → `cmc`, `TypeLine` → `typeLine`. Passing one through `camel`
   * leaves it PascalCase and every comparison below fails for the wrong reason.
   */
  const variantName = (v: string) => v[0].toLowerCase() + v.slice(1);

  /** The string members of an exported string-union type in `ipc.ts`. */
  const tsUnion = (src: string, name: string): string[] => {
    const body = new RegExp(`export type ${name} =([^;]*);`).exec(src);
    expect(body, `\`export type ${name}\` is not in ipc.ts`).not.toBeNull();
    return [...(body?.[1] ?? "").matchAll(/"([A-Za-z0-9_]+)"/g)].map((m) => m[1]);
  };

  /**
   * **`filters::QueryPredicate` is a cross-boundary contract with a closed enum at each end,
   * and nothing in either build type-checks one against the other.**
   *
   * The failure it guards is the quietest kind this file knows. `CardFilters` carries
   * `#[serde(rename_all = "camelCase", default)]`, so a field whose name the two sides spell
   * differently is **dropped** rather than refused: the chip draws, the reader believes the
   * wall is narrowed, and every card is still there. `vi.fn()` mocks erase the mirror, so no
   * suite on this side can see it either.
   *
   * The variant names are the sharp end. serde's camelCase leaves a one-word variant alone
   * (`Cmc` → `cmc`) and lower-cases only the first word of a two-word one (`TypeLine` →
   * `typeLine`), which is a rule a reader would have to know serde to predict — and a union
   * member spelled `typeline` here would be a keyword that silently filters nothing.
   * `filters::tests::the_wire_names_every_field_and_operator_in_camel_case` is the Rust end
   * of the same contract, written out rather than derived for the same reason.
   */
  it("mirrors the query predicate, its two enums and every one of their names", () => {
    const rustPredicate = rustFields(cardFiltersRs, "QueryPredicate").map(camel);
    const tsPredicate = tsFields(ipcSource, "QueryPredicate");
    // `terms` is the group's branches (issue #909) — `#[serde(default)]` in Rust, optional here.
    expect(rustPredicate).toEqual(["field", "op", "value", "negated", "terms"]);
    expect([...tsPredicate].sort()).toEqual([...rustPredicate].sort());

    const fields = rustVariants(cardFiltersRs, "PredicateField").map(variantName);
    // Thirteen until issue #909, which added the two groups, the three in-group fields and
    // Scryfall's long tail of keywords.
    expect(fields).toHaveLength(48);
    expect(fields).toContain("typeLine");
    expect(fields).toContain("cmc");
    // Reached by `-bolt`, `name:` and `!` — the first was its only spelling until issue #909.
    expect(fields).toContain("name");
    // Two-word variants, where serde's camelCase is the trap this test exists for.
    expect(fields).toContain("anyOf");
    expect(fields).toContain("collectorNumber");
    expect(fields).toContain("paperPrints");
    expect([...tsUnion(ipcSource, "PredicateField")].sort()).toEqual([...fields].sort());

    const ops = rustVariants(cardFiltersRs, "PredicateOp").map(variantName);
    expect(ops).toEqual(["colon", "eq", "ne", "gt", "gte", "lt", "lte"]);
    expect([...tsUnion(ipcSource, "PredicateOp")].sort()).toEqual([...ops].sort());
  });

  /**
   * The field itself, on all three payloads that carry it — and the three are one edit in
   * Rust and three here, because `CollectionQuery` and `WishlistQuery` flatten
   * `filters::CardFilters` while `SearchRequest` declares its own copy of the same fields.
   *
   * A missing one is a search box whose typed terms narrow one list and not the next, with a
   * green build and no error: `#[serde(default)]` drops the unknown key on the way in.
   */
  /**
   * **`is:`'s vocabulary is a list at each end** — `filters::IS_VALUES` answers the values, and
   * `queryLanguage.ts`' `IS_VALUES` decides which of them the box sends at all (any other value
   * is free text). Nothing type-checks one against the other, and the two ways they can part are
   * both silent: a value only the parser knows draws a chip over a search Rust answers with
   * nothing, and a value only Rust knows is one the reader can never reach. So the Rust text is
   * read and compared, as every other mirror here is. Sorted rather than in order: the lists are
   * sets to both readers, and a reorder for readability on one side is not a drift.
   */
  it("holds the parser's is: vocabulary to the crate's IS_VALUES", () => {
    const at = cardFiltersRs.indexOf("pub const IS_VALUES");
    expect(at, "`pub const IS_VALUES` is not in filters.rs").toBeGreaterThan(-1);
    const open = cardFiltersRs.indexOf("[", cardFiltersRs.indexOf("=", at));
    const close = cardFiltersRs.indexOf("];", open);
    const rust = [
      ...cardFiltersRs
        .slice(open, close)
        .replace(/\/\/.*$/gm, "")
        .matchAll(/"([^"]+)"/g),
    ].map((m) => m[1]);
    // The parsers are under suspicion too: a pass must mean both lists were found.
    expect(rust.length).toBeGreaterThan(100);
    expect([...IS_VALUES].sort()).toEqual([...rust].sort());
  });

  /**
   * **`c:`/`id:`'s colour names are a list at each end too** — `filters::COLOR_NAMES` turns a
   * name into letters (and `color_value` matches the multicolour spellings before it), while
   * `queryLanguage.ts`' `COLOR_NAMES` decides which names the box sends at all. They drifted once
   * (issue #1564): Rust answered `c:red`, the parser left it as free text, and `-c:red` excluded
   * nothing. A name only the parser knows would be read by Rust letter by letter — `grixis` as G
   * and R — so both directions are wrong answers, and both are silent.
   */
  it("holds the parser's colour names to the crate's COLOR_NAMES", () => {
    const at = cardFiltersRs.indexOf("const COLOR_NAMES");
    expect(at, "`const COLOR_NAMES` is not in filters.rs").toBeGreaterThan(-1);
    const open = cardFiltersRs.indexOf("[", cardFiltersRs.indexOf("=", at));
    const close = cardFiltersRs.indexOf("];", open);
    const names = [
      ...cardFiltersRs
        .slice(open, close)
        .replace(/\/\/.*$/gm, "")
        .matchAll(/\("([^"]+)",\s*"[A-Z]*"\)/g),
    ].map((m) => m[1]);
    const fn = cardFiltersRs.indexOf("fn color_value");
    expect(fn, "`fn color_value` is not in filters.rs").toBeGreaterThan(-1);
    const multi = /matches!\(value\.as_str\(\),\s*([^)]*)\)/.exec(cardFiltersRs.slice(fn));
    expect(multi, "color_value's multicolour match is not in filters.rs").not.toBeNull();
    const multicolour = [...(multi?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    // The parsers are under suspicion too: a pass must mean both lists were found.
    expect(names.length).toBeGreaterThan(40);
    expect(multicolour).toContain("multicolor");
    expect([...COLOR_NAMES].sort()).toEqual([...names, ...multicolour].sort());
  });

  it("carries the predicate list on the card filters and on the search request", () => {
    expect(rustFields(cardFiltersRs, "CardFilters")).toContain("predicates");
    expect(tsFields(ipcSource, "CardFilters")).toContain("predicates");
    expect(rustFields(searchRs, "SearchRequest")).toContain("predicates");
    expect(tsFields(ipcSource, "SearchRequest")).toContain("predicates");
  });

  /**
   * **`shelves` on both folder-bearing queries, and the fold pages on both sides.**
   *
   * `CollectionQuery` and `WishlistQuery` are `#[serde(default)]`, so a `shelves` spelled
   * differently on one side is **dropped** rather than refused — the wall would draw every row of
   * every folder under the first heading, with nothing red. `tsFields` reads only a plain
   * `export interface X {`, and both of these `extends CardFilters`, so their bodies are sliced
   * here instead. `ShelfFoldPage` is a union rather than an interface, so it is held to the Rust
   * struct's field list — which `shelffolds::PAGES` is held to by the crate's own test.
   */
  it("carries shelves on both folder-bearing queries, and the fold pages match the Rust struct", () => {
    const extendsBody = (name: string): string => {
      const start = ipcSource.indexOf(`export interface ${name} extends CardFilters {`);
      expect(start, `\`${name}\` is not in ipc.ts`).toBeGreaterThan(-1);
      const rest = ipcSource.slice(start);
      return rest.slice(0, rest.search(/\r?\n\}/));
    };
    expect(rustFields(collectionRs, "CollectionQuery")).toContain("shelves");
    expect(extendsBody("CollectionQuery")).toMatch(/^ {2}shelves\?: number\[\];/m);
    expect(rustFields(wishlistRs, "WishlistQuery")).toContain("shelves");
    expect(extendsBody("WishlistQuery")).toMatch(/^ {2}shelves\?: number\[\];/m);

    const pages = rustFields(shelffoldsRs, "ShelfFolds");
    expect(pages).toEqual(["collection", "wishlist"]);
    expect([...tsUnion(ipcSource, "ShelfFoldPage")].sort()).toEqual([...pages].sort());
  });

  /**
   * **The other three card walls, pinned the same way**, and the two other wide rows beside
   * them — the deck gallery's `DeckRow` and the token pile's `DeckTokenRow`.
   *
   * Nothing in the build type-checks this mirror against the crate, so a field renamed or
   * dropped on one side is `undefined` at the call site with no type error anywhere, and parity
   * on both sides is the whole of the fence.
   */
  // Annotated rather than inferred: without the tuple type TypeScript widens each row to
  // `string[]` and the three arguments below lose their names.
  const mirrors: [tsName: string, rustSource: string, rustName: string][] = [
    ["CollectionRow", collectionRs, "CollectionRow"],
    ["WishRow", wishlistRs, "WishRow"],
    // The one pair whose two names differ: the crate calls a deck's line `DeckCardRow` and
    // this file calls it `DeckCard`, so the mapping is spelled out rather than assumed.
    ["DeckCard", deckRs, "DeckCardRow"],
    ["DeckRow", deckRs, "DeckRow"],
    // Four of `DeckTokenRow`'s fields exist solely to tell two tokens apart — `power`,
    // `toughness`, `colors`, `oracleText` — because a token's name does not identify it: 104
    // token/emblem names are shared by more than one `oracle_id` (debug corpus, 2026-09-07), and
    // `Wurmcoil Engine` alone puts two tokens both called `Wurm 3/3` in one deck. A field
    // dropped on either side of this mirror would draw two tiles that look and announce the
    // same, which is the collection wall's shipped bug again and which neither suite can see.
    // `colors` typed as an array rather than the concatenated letters `cards.colors` actually
    // stores would be caught here too, by name parity alone.
    ["DeckTokenRow", deckTokensRs, "DeckTokenRow"],
    // **The trade builder's two wide ones** (user schema v63, issue #363): a line with the facts
    // the page draws conclusions from, and the trade around it. The other seven are on
    // `plainMirrors` below, for the field floor.
    //
    // Every drift is the quiet kind. A renamed `unitPrice` is `undefined`, which is not `null`,
    // so a line's value is `NaN` and the balance with it. A renamed `owned` reads `undefined`
    // and the Finish dialog promises to take `NaN` copies; a renamed `wished` is falsy, so no
    // line is ever marked *on your wishlist*. And a renamed `finishedBefore` is falsy too, so a
    // reopened trade's dialog opens with every box on and a second finish does the collection
    // and wishlist steps twice.
    //
    // **`ownedInDecks` and `deckNames` are the two a drift costs most** (2026-10-11, when a
    // finish became able to take a deck's copies). A renamed `ownedInDecks` reads `undefined`,
    // every `> 0` beside it takes the other branch, and the red section that says a card is
    // leaving a deck is never drawn — while the finish still takes the copy. `TradeOutcome`'s
    // `removedFromDecks` is on `plainMirrors` below for the same reason, one sentence later.
    ["TradeLine", tradeRs, "TradeLine"],
    ["Trade", tradeRs, "Trade"],
  ];

  it.each(mirrors)(
    "the %s mirror agrees with the Rust struct field for field",
    (tsName, rustSource, rustName) => {
      const rust = rustFields(rustSource, rustName).map(camel);
      const ts = tsFields(ipcSource, tsName);

      // Not `toEqual` on the raw arrays: the parsers are the thing under suspicion, so a pass
      // has to mean "both found fields", never "both found nothing".
      expect(rust.length, `nothing parsed out of \`${rustName}\``).toBeGreaterThan(10);
      expect(ts.length, `nothing parsed out of \`${tsName}\``).toBeGreaterThan(10);
      expect([...ts].sort()).toEqual([...rust].sort());
    },
  );

  /**
   * The same fence, for structs that are **not** card rows.
   *
   * `mirrors` above asserts one thing beyond field parity — that more than ten fields parsed —
   * and that is a property of a wide row rather than of a mirror. `DecksCleared` is two fields,
   * so it needs the parity rule and not the floor.
   *
   * **These three are here because one of them drifted unnoticed on 2026-08-31.** Rust dropped
   * `DecksCleared::covers` along with the custom deck cover; this file's mirror kept it, and
   * `clearOutcome`'s `r.covers > 0` quietly became `undefined > 0` — **`false` rather than a
   * type error** — so the panel stopped reporting a count while every mock still supplied
   * `covers: 0`. Nothing went red. **A removal presents more quietly than a rename**: a renamed
   * field at least reads `undefined` where a value is expected, whereas a removed number
   * compared with `>` simply takes the other branch for ever.
   *
   * The lesson is the table itself. This fence was **opt-in per struct**, so "is this checked?"
   * was answered by whether a name appeared on one of these two lists and by nothing else, and
   * adding a row was the whole of the fix. **Since 2026-10-11 it is not opt-in**: the walk at the
   * bottom of this block holds every exported interface to a struct whether or not it is listed
   * here, and a row on this table is now the way to name a Rust struct the walk would not find
   * by the interface's own name — the walk's `renamed` map does the same for rows it checks.
   */
  const plainMirrors: [tsName: string, rustSource: string, rustName: string][] = [
    ["CollectionCleared", resetRs, "CollectionCleared"],
    ["DecksCleared", resetRs, "DecksCleared"],
    ["CacheCleared", resetRs, "CacheCleared"],
    // **Added with `locked` (2026-09-03), which is the field that showed why it was missing.**
    // A folder row is small and had been on neither list since folders shipped — so a boolean
    // added to the Rust struct and forgotten here would be `undefined` on every folder, and
    // `if (folder.locked)` takes the other branch for ever: no badge, no greyed Delete, and
    // nothing red anywhere. That is `DecksCleared::covers`' failure exactly, in a field the
    // reader presses a menu row to set.
    ["CollectionFolder", collectionFoldersRs, "CollectionFolder"],
    // **The pull's four, added with the feature** (2026-09-03, issue #351). Three of them are
    // read-only shapes and the fourth is the only DTO in this file the app *sends*, which is
    // the one where a drift is loudest: `deck_pull_from_collection` is all-or-nothing, so a
    // renamed `Pick` field deserialises to a serde default and the batch is refused whole
    // rather than half-applied — a press that always fails, with nothing red anywhere.
    ["DeckPullRow", deckPullRs, "PullRow"],
    ["DeckPullCandidate", deckPullRs, "PullCandidate"],
    ["DeckPullPick", deckPullRs, "Pick"],
    ["DeckPullOutcome", deckPullRs, "PullOutcome"],
    // Issue #986's pair: the missing figure's colour and tooltip. A renamed `quantity` would
    // read `undefined` and every tooltip would say "undefined in Binder".
    ["DeckOwnedElsewhere", deckPullRs, "ElsewhereRow"],
    ["DeckElsewherePlace", deckPullRs, "ElsewherePlace"],
    // **The quick add's two, added with the feature** (2026-09-03, issue #350). Both are
    // read-only shapes, and both are exactly the kind of small row `CollectionFolder` above is
    // on this list for: `QuickAddOutcome`'s three numbers are all counts a sentence quotes, so a
    // renamed one arrives as `undefined`, prints as `0` through the audit's own defensive
    // readers, and reads as a press that recorded nothing — with nothing red anywhere, because a
    // press that *did* record nothing is a legitimate answer.
    ["DeckQuickAddWish", deckQuickAddRs, "QuickAddWish"],
    ["DeckQuickAddOutcome", deckQuickAddRs, "QuickAddOutcome"],
    // **The deck-wide add's three, added with the feature** (2026-09-08) — one row per struct,
    // which is two commands' worth: `deck_missing_plan` answers `MissingRow[]` and
    // `deck_missing_to_collection` takes `MissingPick[]` and answers a `MissingOutcome`.
    //
    // `MissingPick` is the one the app **sends**, where a drift is loudest —
    // `WishOptimizeApplyItem`'s lesson below and `deck_pull_from_collection`'s above: the write
    // is all-or-nothing, so a renamed field deserialises to a serde default, matches nothing in
    // the backend's re-plan, and every ticked row is refused whole. A press that always fails,
    // with nothing red anywhere. It is also the one DTO in this pair carrying **no id at all** —
    // the address is `(card_id, finish)` because the row being created does not exist yet — so
    // both of its naming fields are load-bearing and neither can be inferred from the other side.
    //
    // `MissingOutcome`'s three numbers are all counts a sentence quotes, which is
    // `QuickAddOutcome`'s note three rows up: a renamed one arrives `undefined`, prints as `0`,
    // and reads as a press that recorded nothing — and a press that *did* record nothing is a
    // legitimate answer, so nothing goes red.
    ["DeckMissingRow", deckMissingRs, "MissingRow"],
    ["DeckMissingPick", deckMissingRs, "MissingPick"],
    ["DeckMissingOutcome", deckMissingRs, "MissingOutcome"],
    // **The cheapest-printing sweep's six, added with the feature** (2026-09-03, issue #352).
    // They are here rather than on `mirrors` above for `DecksCleared`'s reason and not for a new
    // one: none is a card wall's row, and the smallest of them is two fields — so the parity
    // rule is the only one of that table's two they can pass.
    //
    // The list is longer than the feature looks because a plan is **nested**: `OptimizePrinting`
    // is not sent or received on its own, it is the `from` and the `to` of every move, and a
    // field renamed inside it would leave the row's two halves reading `undefined` while
    // `WishOptimizeMove` itself still agreed field for field. A parity check on the outer struct
    // cannot see that, so each level is named.
    //
    // `WishOptimizeApplyItem` is the one the app **sends**, which is where a drift is loudest —
    // `deck_pull_from_collection`'s lesson four rows up: apply is one transaction, so a renamed
    // field deserialises to a serde default, `fromCardId` matches nothing, and every ticked row
    // comes back `stale`. A press that always appears to do nothing, with nothing red anywhere.
    //
    // `WishOptimizeStatus` is deliberately absent: it is a TypeScript union and a Rust `enum`,
    // and this fence parses `pub struct`/`export interface` field lists. The four words are
    // pinned by `WishOptimizeResult.status`'s type on one side and `#[serde(rename_all)]` on the
    // other, which is a gap worth naming rather than one worth papering over here.
    ["OptimizePrinting", wishlistOptimizeRs, "OptimizePrinting"],
    ["WishOptimizeMove", wishlistOptimizeRs, "WishOptimizeMove"],
    ["WishlistOptimizePlan", wishlistOptimizeRs, "WishlistOptimizePlan"],
    ["WishOptimizeApplyItem", wishlistOptimizeRs, "WishOptimizeApplyItem"],
    ["WishOptimizeResult", wishlistOptimizeRs, "WishOptimizeResult"],
    ["WishlistOptimizeOutcome", wishlistOptimizeRs, "WishlistOptimizeOutcome"],
    // **The deck gallery's two reads, added with the feature** (2026-09-07, issue #387). Four
    // rows because both are **nested** for `OptimizePrinting`'s reason: `PipCost` is the whole
    // content of a `DeckPipCosts` and `BracketCardRow` the whole content of a
    // `DeckBracketRead`, so a field renamed one level down leaves the outer struct agreeing
    // field for field while every value inside it arrives `undefined`.
    //
    // **`BracketCardRow` is on this list and not on `mirrors` above, and it is the closest call
    // either table has had.** It is card-shaped — a name, oracle text, the faces blob — so the
    // obvious reading is that the card table is where it goes. It is not: that table's floor is a
    // property of a card *wall's* row rather than of a card, and this row is five fields against
    // it — it is `estimateBracket`'s input and nothing else.
    //
    // What a drift here costs is worth stating because none of it is loud. A renamed
    // `game_changer` reads `undefined`, `=== true` takes the other branch, and every deck in the
    // gallery quietly estimates one bracket too low. A renamed `oracle_text` or `faces` empties
    // the mass-land-denial and extra-turn greps, which fire on *no* deck rather than on the
    // wrong one. A renamed `cost` on `PipCost` gives `countPips(undefined)` — no pips, no bar,
    // on every tile at once. Every one of those is a plausible-looking gallery with a green
    // build behind it.
    ["PipCost", deckRs, "PipCost"],
    ["DeckPipCosts", deckRs, "DeckPipCosts"],
    // The Deck colors widget's read beside the colour bar's. A renamed `theory_identity` reads
    // `undefined`, which `!= null` takes for "no commander" and files the plan by its pips.
    ["DeckCommanderIdentity", deckRs, "DeckCommanderIdentity"],
    ["BracketCardRow", deckRs, "BracketCardRow"],
    ["DeckBracketRead", deckRs, "DeckBracketRead"],
    // **The card-side combo read's four, added with the feature** (issue #359) — and four rows
    // for one command because the shape is **nested three deep**, which is `OptimizePrinting`'s
    // reason arriving at its worst case: `CardCombosPage` holds `CardCombo`s, each of which
    // holds `ComboPiece`s, and the page also holds a list of `ComboCountBucket`s. A field
    // renamed at any level below the top leaves the outer struct agreeing field for field while
    // everything inside it arrives `undefined`, so each level is named.
    //
    // What a drift costs here is quiet in the way this table exists for. A renamed `owned` reads
    // `undefined` and prints as though the reader owns none of a card they have four of. A
    // renamed `must_be_commander` is `undefined`, `=== true` takes the other branch, and the one
    // piece a combo insists on in the command zone is drawn as an ordinary card. A renamed
    // `matching` or `owned_total` on the page gives a caption `NaN` or a pager that stops early.
    // Every one of those is a screen that looks like an answer.
    ["ComboPiece", combosRs, "ComboPiece"],
    ["CardCombo", combosRs, "CardCombo"],
    ["ComboCountBucket", combosRs, "ComboCountBucket"],
    ["CardCombosPage", combosRs, "CardCombosPage"],
    // **The first *stored preference* on either table** (2026-09-08), and it is here because it is
    // the first one with fields at all: the other nine `app_meta` settings answer a bare string, a
    // bare map or a bare `boolean`, and this fence parses `pub struct`/`export interface` field
    // lists — so none of them can be on a list here, and this one cannot be left off it for the
    // same reason.
    //
    // Two fields, and what a drift costs is the quiet kind this table exists for. A renamed
    // `width` reads `undefined`, `?? DEFAULT_FOLDER_TREE_WIDTH_PX` takes the fallback arm, and the
    // decks page opens at its default width for ever — which is exactly what a reader who has
    // never dragged the tree sees, so nothing looks wrong. A renamed `collapsed` reads
    // `undefined`, the `typeof … === "boolean"` narrowing takes the same fallback, and the tree
    // simply never remembers a fold. Both are a green build, a drawable page and a setting that
    // silently stopped working.
    ["DeckFolderPane", deckpaneRs, "DeckFolderPane"],
    // **The share list's two, added with the feature** (2026-09-08). `ShareRow` is here rather
    // than on `mirrors` above because it is nine fields against that table's floor of ten, and
    // the floor is a property of a card *wall's* row rather than of a mirror.
    //
    // What a drift costs is the quiet kind this table exists for, and every one of the four is a
    // page that still draws. A renamed `state` reads `undefined`, the *Lapsed* row never draws,
    // and the reader learns their share stopped answering from the friend they sent it to. A
    // renamed `url` gives a Copy-link row that copies `undefined` — the one field that cannot be
    // rebuilt from anything, because the Worker builds the link from its own `SHARE_BASE`. A
    // renamed `ownerName` empties the name the *next* device in the group publishes under (spec
    // §4.3), which is a field this device never has to look at. And a renamed `published` is
    // nullish for ever, so a second device offers *Share* where it owes *Update*.
    //
    // `ShareFieldsArg` is the one the app **sends**, which is where a drift is loudest —
    // `MissingPick`'s and `WishOptimizeApplyItem`'s lesson above, and sharper here because all
    // three of its fields are `#[serde(default)]`: a renamed one is not a refusal, it is `false`.
    // The publish succeeds and the column the reader ticked is missing from every card in it.
    // Named `ShareFields` on this side, which is why the pair is spelled out rather than assumed
    // — `DeckCard`/`DeckCardRow`'s row above is the precedent.
    ["ShareRow", shareRs, "ShareRow"],
    ["ShareFields", shareRs, "ShareFieldsArg"],
    // **The integrations switch's two** (issue #1396, plan §3.3), each pinned to the file the plan
    // names rather than left to the walk below, which would find a struct of the name anywhere.
    //
    // `IntegrationFields` is `ShareFieldsArg`'s case one feature over and with more at stake: it
    // is **sent**, and a key renamed on one side arrives `false`. The store is then created — or
    // every table dropped and re-sent — carrying none of what the reader ticked, and the panel
    // reads its own answer back as the reader's choice with nothing red anywhere. A renamed
    // `enabled` on `IntegrationsStatus` is the mirror image: `undefined` is falsy, so a group whose
    // store exists draws its switch Off, and the press that follows asks to create a store that is
    // already there. A renamed `available` or `entitled` disables the switch for every reader.
    ["IntegrationFields", integrationProjectionRs, "IntegrationFields"],
    ["IntegrationsStatus", integrationSettingsRs, "IntegrationsStatus"],
    // **The local MCP server's one** (issues #1395 and #1396, PR 1), pinned to its module for the
    // pair above's reason. Every field is a control or the thing a reader copies: a renamed
    // `enabled` draws the switch Off over a server that is listening, and the press that follows
    // asks to start one already started; a renamed `running` is falsy, so a healthy server reads
    // as enabled-but-not-running and its line goes blank; and a renamed `url` or `token` puts
    // `undefined` into every client snippet the panel offers — copied, pasted into an agent's
    // config, and refused there with nothing in this app to say why.
    ["McpStatus", mcpRs, "McpStatus"],
    // **`show_search`'s wire** (project B), pinned to `mcp/show.rs`: the hand-off the desktop emits
    // as `search:show` and the report the page answers with. A renamed field on either side is a
    // silently empty filter or a report the waiting tool reads as a default.
    ["SearchHandoff", mcpShowRs, "SearchHandoff"],
    ["HandoffSort", mcpShowRs, "HandoffSort"],
    ["SearchShownReport", mcpShowRs, "SearchShownReport"],
    // **The review list's three** (plan `2026-10-29-integrations-intents.md` §3.5). A renamed
    // `intents` reads `undefined` and the list draws *nothing waiting* over intents the store
    // holds; a renamed `fixed` is falsy, and Discord's rows draw as switches the reader can turn
    // off, whose press the engine then refuses; a renamed `createdAt` is `NaN` in every row's age.
    ["IntentReview", integrationReviewRs, "IntentReview"],
    ["ParkedIntent", integrationReviewRs, "ParkedIntent"],
    ["IntentAutomatic", integrationReviewRs, "IntentAutomatic"],
    // Added 2026-09-08 by a rename that this table would have caught and nothing else could.
    // `missing` became `copies` on both sides by hand when the wishlist stopped subtracting the
    // collection, and a rename reaching only one of them is the quiet kind: every folder card
    // reads `undefined` for the field, `face()` takes its "not counted yet" arm, and the whole
    // cabinet draws an em dash over drawers that are full. Green build, drawable page, no figure.
    ["WishlistFolderSummary", wishlistFoldersRs, "WishlistFolderSummary"],
    // **The first row from `card.rs`, and it is here because its drift is _indistinguishable
    // from the feature working_** (2026-09-09). `TcgplayerIds` carries the two product ids the
    // `Open on TCGplayer` row opens an exact page with, and a printing that has **neither** is a
    // designed answer rather than an error — 1.62 % of paper English non-token printings, and
    // every digital-only card — whose fallback is the name search that row used to open
    // unconditionally. So a field renamed on one side only reads `undefined` here, is treated as
    // *absent* by `openMarketplaceForCard`, and falls back to that same search — on every card in
    // the app at once, with no rejection, no console line and nothing red. **The bug and the
    // design are the same picture**, which is the quiet kind this table exists for and the
    // sharpest case of it on either list: the other rows here lose a figure or a control, where
    // this one loses a feature and leaves its own fallback standing in for it.
    //
    // **What this row does _not_ catch is a dropped `#[serde(rename_all = "camelCase")]`, and
    // that is true of every row on both tables** (measured 2026-09-09 by removing the attribute
    // and re-running: 183 passed). `rustFields(...).map(camel)` applies the camel step
    // *unconditionally*, so it reads `product_id` as `productId` whether or not serde actually
    // renames anything — the step assumes the attribute rather than proving it. The attribute is
    // fenced on the Rust side instead, by `card.rs`'s own
    // `the_tcgplayer_dto_serialises_under_the_names_the_page_reads`, which asserts against
    // `serde_json::to_value` and so reads the real wire names. Worth knowing before trusting this
    // table with a struct whose rename is the only thing standing between two spellings.
    //
    // On this table rather than on `mirrors` above for `ShareRow`'s reason: it is **two** fields
    // against that table's floor of ten. Two fields are also the whole of what needs comparing —
    // both are `Option<i64>` → `number | null`, so there is no nested struct to walk and no enum
    // to keep in step — and the `camel` step this table applies is load-bearing, because the
    // struct does carry `rename_all = "camelCase"`.
    //
    // The command **name** and its `id` argument are pinned separately, in *"asks for a
    // printing's TCGplayer product ids under `id`"* above: this row compares struct fields and
    // would say nothing about either.
    ["TcgplayerIds", cardRs, "TcgplayerIds"],
    // The scanner tray's batch price read (issue #736): two fields, the second the nested
    // `FinishPrices` every price surface reads. A renamed `cardId` keys the tray's map on
    // `undefined`, and every row then reads unpriced — an em dash, which is also the honest answer
    // for a printing nobody quotes, so nothing on screen would say the wire had drifted.
    ["PrintingPrices", cardRs, "PrintingPrices"],
    // **The home page's six, added with the feature** (2026-09-10). None is a card wall's row, so
    // they are here rather than on `mirrors` above for `DecksCleared`'s reason — and the smallest
    // of them, `HomeLayout`, is two fields.
    //
    // Every one of them is a **figure** rather than a control, which is the flavour of drift this
    // table is worst at being noticed without. A renamed `unpriced` on either summary reads
    // `undefined`, and the caption that says how much of a total the marketplace could not price
    // is the one thing on the page that would have admitted something was wrong — so the page
    // quietly starts claiming a number it has just been told is incomplete. A renamed `value` on
    // `BreakdownRow` is the same failure with the em-dash rule inverted: `undefined` is not
    // `null`, so a bucket the feed priced at nothing and a bucket it could not price at all become
    // indistinguishable to the renderer that draws one as `0.00` and the other as a dash.
    //
    // `ActivityEntry` earns its row for a different reason and the sharpest one here: its `deckId`
    // is the field that decides whether a feed line is *clickable*, and it is `null` on every
    // `activity` row by design. A rename reads `undefined`, `undefined` is falsy, and every deck
    // line silently stops linking anywhere — which looks exactly like the design working.
    //
    // `HomeWidget` is the row this table can say least about, deliberately: `kind` is a word this
    // side invents and `config` is opaque to both sides, so parity over the names is the whole of
    // what is checkable and the round trip is pinned in the settings case above instead. **It
    // earned more to say with layout version 2**: `x`, `y`, `w` and `h` are the widget's place on
    // the grid, and a renamed one reads `undefined` — which `parseLayout` treats as *never placed*
    // and quietly re-lays out from `span`, so the reader's arrangement resets on every launch with
    // a page that still draws. `span` stays on both sides for the older build that requires it.
    ["HomeWidget", homeRs, "HomeWidget"],
    ["HomeLayout", homeRs, "HomeLayout"],
    // **The cell grid's three new widgets' four** (2026-09-15). `RecentCard` from
    // `recent_cards.rs`, `SetCompletion` from `set_completion.rs`, and `PriceMover` nested inside
    // `PriceMovers` from `price_history.rs` — two rows for that one command for
    // `OptimizePrinting`'s reason, since a field renamed inside a mover leaves the outer struct
    // agreeing while every tile reads `undefined`.
    //
    // Every one is the quiet kind. A renamed `viewedAt` is `undefined` and the tile's caption
    // prints no time; a renamed `size` is `undefined`, which is not `null`, so a set with a printed
    // size draws as one Scryfall published none for and its bar vanishes. A renamed `delta` or
    // `then` gives a mover `NaN`, and a renamed `days` on `PriceMovers` is exactly the field that
    // tells *nothing moved* from *there is no history yet* — the two sentences that type says a
    // reader must never confuse, confused on every launch with nothing red.
    ["RecentCard", recentCardsRs, "RecentCard"],
    ["SetCompletion", setCompletionRs, "SetCompletion"],
    // **The sticky notes' one** (user schema v46). Here rather than on `mirrors` for
    // `HomeLayout`'s reason — it draws no card and it has eight fields against that table's floor
    // of ten — and **`StickyNote`/`StickyNoteRow` is a third pair whose two spellings differ**,
    // `DeckNote`/`DeckNoteRow`'s precedent, so both names are written out rather than assumed.
    //
    // Every drift it can catch is the quiet kind, and each leaves a board that still draws. A
    // renamed `title` reads `undefined`, `stickyTitle` takes its body's-first-line arm, and every
    // note on the page is headed by its own opening sentence — which is a *designed* state for a
    // note with no heading, so the bug and the feature are one picture. A renamed `color` makes
    // `noteColor` answer `slate` for every note, which is the same word an unknown colour gets,
    // so the reader's whole filing turns grey and nothing anywhere says why. A renamed `pinned`
    // is `undefined`, which is falsy, so the widget's *pinned first* toggle lifts nothing. And a
    // renamed `sortOrder` makes the arrangement `undefined` on every row, so the board stops
    // remembering a drag — `deck_notes`' failure one table over.
    ["StickyNote", stickyNotesRs, "StickyNoteRow"],
    ["PriceMover", priceHistoryRs, "PriceMover"],
    ["PriceMovers", priceHistoryRs, "PriceMovers"],
    // **What the widget is narrowed to** (issue #906) — the request's side, and the quiet kind at
    // its quietest: every field is `#[serde(default)]`, so a renamed `wishlistFolders` is not a
    // refusal but an empty list, and a widget narrowed to a wishlist folder answers nothing moved.
    ["PriceMoverScope", priceHistoryRs, "PriceMoverScope"],
    // **A card chosen in one finish** (issue #1675), nested for `PriceMovers`' reason: a renamed
    // `cardId` or `finish` leaves the scope agreeing while every pair deserialises as a refusal.
    ["PriceMoverPrinting", priceHistoryRs, "PriceMoverPrinting"],
    // **The movers popup's two** (issue #515), nested for `PriceMovers`' reason: a field renamed
    // inside `PricePoint` leaves `PriceHistory` agreeing while every point of the line reads
    // `undefined`. Both are the quiet kind. A renamed `day` or `price` gives the chart `NaN`s and
    // an empty plot that looks exactly like a printing with no history; a renamed `now` is
    // `undefined`, which is not `null`, so an unpriced today can no longer be told apart; and
    // a renamed `today` leaves the page no day to place the live point on.
    ["PricePoint", priceHistoryRs, "PricePoint"],
    ["PriceHistory", priceHistoryRs, "PriceHistory"],
    // **The Collection value graph's three** (user schema v50), nested two deep for `PriceMovers`'
    // reason: a field renamed inside `ValuePoint` or `ValueBucket` leaves `ValueHistory` agreeing
    // while every point of every line reads `undefined`.
    //
    // Each is the quiet kind, and two are quieter than any row above them. A renamed `moved` is
    // `undefined`, which is not `null`, so the *first point* test the readout keys on never fires
    // and every step's collection change is `total − previous − undefined` — `NaN`, drawn as no
    // marker and no note, which is exactly what a week with no additions looks like. A renamed
    // `live` makes the last point an ordinary snapshot, and the readout dates today's figure
    // instead of saying *Today*. A renamed `values` empties every line but the total, which reads
    // as a collection all of one kind; a renamed `key` puts every line under a label for nothing.
    ["ValueBucket", valueHistoryRs, "ValueBucket"],
    ["ValuePoint", valueHistoryRs, "ValuePoint"],
    ["ValueHistory", valueHistoryRs, "ValueHistory"],
    // **The tenth widget's three**, and they are nested two deep for `PriceMovers`' reason: a
    // field renamed inside `NewPrintingDeck` leaves both structs above it agreeing while every
    // row of the drill-down popover reads `undefined`.
    //
    // Each is the quiet kind. A renamed `releasedAt` puts every printing in no day group at all;
    // a renamed `decksWatched` is `undefined`, which is not `0`, so the *no decks are watched*
    // sentence never fires and a reader watching nothing is told nothing was reprinted; a renamed
    // `seenAt` marks every row unseen for ever; and a renamed `quantity` draws `×undefined`
    // beside a deck name.
    ["NewPrintingDeck", newPrintingsRs, "NewPrintingDeck"],
    ["NewPrinting", newPrintingsRs, "NewPrinting"],
    ["NewPrintings", newPrintingsRs, "NewPrintings"],
    // **Round two's three** (2026-09-26): `DeckCompletion` from `deck_completion.rs`, and
    // `UpcomingSet` nested inside `UpcomingSets` from `upcoming_sets.rs` — two rows for that one
    // command for `PriceMovers`' reason, since a field renamed inside a set leaves the outer struct
    // agreeing while every row reads `undefined`. Here and not on `mirrors`: none reaches ten
    // fields.
    //
    // Every drift is the quiet kind. A renamed `missingCost` is `undefined`, which is not `null`,
    // so a deck's cost draws `NaN` where an em dash belongs; a renamed `wanted` makes every ratio
    // `NaN` and the order meaningless; a renamed `today` leaves the page no day to count *in N
    // days* from; and a renamed `inDecks` is `undefined`, so a caption's last clause never draws —
    // which is exactly what a set with no deck cards in it looks like.
    ["DeckCompletion", deckCompletionRs, "DeckCompletion"],
    ["UpcomingSet", upcomingSetsRs, "UpcomingSet"],
    ["UpcomingSets", upcomingSetsRs, "UpcomingSets"],
    ["WishlistSummary", wishlistRs, "WishlistSummary"],
    // Defined in `collection.rs` and imported by `wishlist.rs` — one struct for two commands, so
    // one row here rather than two, and a second definition in the wishlist would be the drift
    // this row is meant to catch.
    ["BreakdownRow", collectionRs, "BreakdownRow"],
    // **The Shelves wall's counts**, one struct for two commands exactly as `BreakdownRow` above
    // is — defined in `collection.rs` and answered by `wishlist.rs` too, so one row. Every field
    // is a figure a heading prints, and every drift is the quiet kind: a renamed `tiles` makes the
    // grid reserve `undefined` slots for a shelf, and a renamed `value` is `undefined`, which is
    // not `null`, so a shelf priced nowhere prints `$0.00` where it should print an em dash. A
    // renamed `peek` is the quietest of the six: a collapsed heading draws no thumbnails, which is
    // exactly what an empty shelf's heading looks like.
    ["ShelfCount", collectionRs, "ShelfCount"],
    ["DeckValue", deckRs, "DeckValue"],
    ["ActivityEntry", activityRs, "ActivityEntry"],
    // **The notes feature's three, added with it** (2026-09-10, issue #447) — three rows for two
    // commands, because `DeckNoteCard` is **nested** and that is `OptimizePrinting`'s reason at
    // the scale it bites hardest: a note's `cards` list is the whole content of a submenu, a
    // chip and the deck's per-card marks, so a field renamed one level down leaves `DeckNoteRow`
    // agreeing field for field while every card the note names arrives `undefined`.
    //
    // **On this table and not on `mirrors` above because of the field floor**: `DeckNoteRow` 8,
    // `CardNoteRow` 5, `DeckNoteCard` 3, against a floor of ten that is a property of a card
    // *wall's* row rather than of a mirror. So **a later rung that takes one of these past ten
    // fields is a row that should move up to `mirrors`**.
    //
    // **`DeckNote`/`DeckNoteRow` and `CardNote`/`CardNoteRow` are the two spellings that differ**,
    // `DeckCard`/`DeckCardRow`'s precedent, so both pairs are written out rather than assumed.
    // They are also two shapes over one table asking opposite questions — a `DeckNote` carries
    // the cards it names, a `CardNote` carries the deck it was found in — so a row copied from
    // one to the other would compare a struct with the wrong half of the feature.
    //
    // What a drift costs is the quiet kind this table exists for, and every one of it is a band
    // that still draws. A renamed `title` reads `undefined`, `noteTitle` takes its
    // body's-first-line arm, and every note in the app is headed by its own opening sentence —
    // which is a **designed** state for a note with no heading, so the bug and the feature are
    // the same picture. A renamed `body` empties `parseNoteBody` and draws a row with a title
    // and nothing under it, which reads as a note somebody left blank. A renamed `sortOrder`
    // makes the reader's own arrangement `undefined` on every row and the list stops
    // remembering a drag. A renamed `oracleId` one level down gives `notedOracleIds` a `Set` of
    // `undefined`, so **no** card in any deck draws the note glyph — the mark simply never
    // appears, which is indistinguishable from a reader who has written no notes. And a renamed
    // `deckName` leaves the card modal listing five notes under five blanks.
    //
    // ⚠️ **`rustFields` needs one field per line and a closing brace of its own**, so a
    // `DeckNoteCard` written as a one-line struct fails this row with `has no closing brace` for
    // a mirror that is perfectly correct — the CRLF trap above, arriving from the other
    // direction. `cargo fmt` expands it, and CI runs `cargo fmt --check`.
    ["DeckNote", deckNotesRs, "DeckNoteRow"],
    ["DeckNoteCard", deckNotesRs, "DeckNoteCard"],
    ["CardNote", deckNotesRs, "CardNoteRow"],
    // **The deck to-do lists' two** (user schema v59, issue #688) — a row of `deck_todo_lists`
    // for the band, and the same row with its deck's facts for the home widget. They replaced
    // #672's one `DeckTodoList`, which was the widget's shape under that name while a list was a
    // column on the deck with no id of its own: **the name now means the band's row**, so a
    // mirror still spelling the old six fields is red here rather than quietly half-right. Here
    // rather than on `mirrors` for `HomeLayout`'s reason: neither reaches ten fields.
    //
    // Every drift is the quiet kind. A renamed `body` empties every list, and the band draws
    // *No to-do lists yet* for a reader with a dozen. A renamed `id` is `undefined`, so every tick
    // and every dialog save writes to no list and is refused as gone. On the entry, a renamed
    // `todosOpen` is `undefined`, which is falsy, so a heading press writes the disclosure on every
    // deck whether its band was shut or not; and a renamed `archived` is `undefined` too, so the
    // `Include archived decks` switch filters nothing and an archived deck's to-dos sit among the
    // live ones.
    ["DeckTodoList", deckTodosRs, "DeckTodoList"],
    ["DeckTodoListEntry", deckTodosRs, "DeckTodoListEntry"],
    // **The scanner's three stored rows** (2026-09-15) — the only camelCase structs in
    // `scanner.rs`, because they are this app's `app_meta` rows rather than the detector's JSON,
    // so they are here and not on `snakeMirrors` below. Here rather than on `mirrors` for
    // `HomeLayout`'s reason: none reaches ten fields.
    //
    // The app **sends** all three as well as reading them, which is where a drift is quietest: all
    // three structs are `#[serde(default)]`, so a renamed `folderId` is not a refusal, it is
    // `None` — the commit files every scanned card at the root while the picker says a binder —
    // and a renamed `quantity` on a tray row is `0`, which the write refuses in words for a row
    // the page believes holds a copy. `ScannerTrayChoice` is nested inside every ambiguous row,
    // `OptimizePrinting`'s reason: a field renamed one level down leaves the row agreeing while
    // the picker's candidates arrive `undefined`.
    ["ScannerPrefs", scannerRs, "ScannerPrefs"],
    ["ScannerTrayRow", scannerRs, "ScannerTrayRow"],
    ["ScannerTrayChoice", scannerRs, "ScannerTrayChoice"],
    // **A scan sent to the inbox** (issue #776): what the reader chose and what the scanner had
    // said, the run of frames it is made of, and the reference that comes back. camelCase, the
    // app's own — but for `filters`, which is the scanner crate's struct and on `snakeMirrors`.
    //
    // `Submission`'s three figures are `Option`s, so a renamed one is not a refusal: it is
    // `None`, and every label in the inbox says the scanner read nothing — the half of a
    // submission that says what it got wrong, gone, with every test of the dialog still green.
    // A frame's three are the same, twenty times over. A renamed `cardId`, `finish`, `run` or
    // `jpeg` is at least loud. A renamed `id` on the answer is a reader thanked and shown no
    // reference, which is the only way a scan is found again.
    ["ScannerSubmission", scannerSubmitRs, "Submission"],
    ["ScannerSubmissionFrame", scannerSubmitRs, "SubmissionFrame"],
    ["ScannerSubmitted", scannerSubmitRs, "Submitted"],
    // **The three oldest structs in the app, and none of them had ever been fenced** (2026-09-22,
    // added with strict colours and the type chips). `SearchRequest` is every search the window
    // asks for, `CardFilters` is the half of it the collection and the wishlist flatten into
    // their own queries, and `FacetResponse` is what greys a chip — so between them they carry
    // every filter in the app, and until this row they drifted in silence like everything else
    // off these lists.
    //
    // Here rather than on `mirrors` above for `DecksCleared`'s reason: none is a card row. Two of
    // them do clear that table's floor of ten fields, so either table would hold them, and the
    // parity check is the same on both.
    //
    // **Two of the three are structs the app _sends_, which is where a drift is loudest** —
    // `WishOptimizeApplyItem`'s lesson above, and quieter here than at any of its other sites,
    // because both carry `#[serde(default)]` on every field. A filter field renamed on one side
    // is not a refusal and not an error: it deserialises to `None`, the backend emits no clause
    // for it, and the search answers **as though the reader had never pressed the chip**. The
    // control is drawn, it toggles, its count is right, and the result set does not move. That
    // is the shape this feature can produce in one careless commit — `types` reaching `ipc.ts`
    // under a name `filters.rs` does not know — and it is indistinguishable on screen from a
    // filter that matched everything.
    //
    // `FacetResponse` fails the other way round and just as quietly. Every count on it is read
    // with `?? undefined` and a missing key means *unknown*, which leaves a chip **live** — the
    // fail-open rule the whole facet row is built on — so a renamed map greys nothing, for ever,
    // and a reader is offered eight type chips that each answer zero cards.
    ["SearchRequest", searchRs, "SearchRequest"],
    ["CardFilters", cardFiltersRs, "CardFilters"],
    ["FacetResponse", facetsRs, "FacetResponse"],
    // **The deck patch, added with user schema v51's rail slot** (2026-09-26) — the struct the
    // app sends on every deck write, and one `DeckRow` beside it has been on `mirrors` above
    // since the start while this half of the pair stood on nothing but the literals in "sends
    // every deck write under the name its command declares". A literal pins the fields somebody
    // thought to write out; this pins all of them, so a column added to `deck::DeckPatch` and
    // forgotten here is red rather than a switch whose press Tauri drops on the way in.
    //
    // It is the loudest kind of drift and the quietest at once: every field is `Option` and
    // `coalesce(?n, column)` reads an absent one as *leave it*, so a misspelt key is not an error
    // anywhere — the patch lands, `updated_at` moves, and the one column the reader changed does
    // not. `tokenRailIndex` is the case that added the row: a pile dragged to a new slot that
    // snapped back on the next read would look like a drop target that refused.
    ["DeckPatch", deckRs, "DeckPatch"],
    // **A token entry's address** (user schema v52) — the one struct four token writes send
    // nested inside their payload, as `entry`, `from` and `to`. The command-argument fence above
    // checks the *outer* keys and cannot see inside one, and serde refuses a missing `cardId` or
    // `finish` only at the moment a reader presses a stepper. Two fields, so the smallest row on
    // this table, and the only one whose drift would refuse every token write at once.
    ["TokenEntryKey", deckTokensRs, "TokenEntryKey"],
    // **The Sync panel's two, added with the delivery holds** (2026-09-27) — the pair this file
    // had never fenced by name, standing on the `sync:applied` payload literal above instead.
    // That literal catches a rename in an *event*, and says nothing about a field renamed or
    // dropped on the command answers this same shape rides on, `sync_relay_status` and
    // `sync_now`. Here rather than on `mirrors` above for `DecksCleared`'s reason: neither
    // reaches ten fields.
    ["RelayStatus", syncCommandsRs, "RelayStatus"],
    ["RelayOutcome", syncClientRs, "RelayOutcome"],
    // The theory diff's row: ten fields when its picture left it, one short of `mirrors`' floor,
    // and eleven with `isToken` — kept here, since a Compare line is no card wall either way.
    ["TheoryDiffRow", deckTheoryRs, "TheoryDiffRow"],
    // **Issue #555's seven.** `CollectionImportItem` is the one the app **sends**, which is where
    // a drift is loudest and quietest at once — `tradelistQuantity` and `tags` are `serde(default)`
    // on the Rust side, so a key misspelt here deserialises to `None` and a restore quietly drops
    // the column again, which is the bug the issue was filed for. `ImportCommitOutcome`'s
    // `undoId` is the ticket an Undo button presses: renamed, it arrives `undefined`, `offerUndo`
    // reads that as "nothing changed", and every import stops offering itself back with nothing
    // red anywhere. `ImportResolveLine` is the other one sent, and its `lang` is the same
    // `serde(default)` trap one command over.
    ["CollectionImportItem", collectionRs, "CollectionImportItem"],
    ["ImportCommitOutcome", collectionRs, "ImportCommitOutcome"],
    ["BulkRemoveOutcome", collectionRs, "BulkRemoveOutcome"],
    ["BulkMoveOutcome", collectionFoldersRs, "BulkMoveOutcome"],
    // The batch adds' answer: `refused` renamed arrives `undefined`, and a press that skipped
    // half its cards would toast as if every one had landed.
    ["BulkAddOutcome", collectionRs, "BulkAddOutcome"],
    ["BulkRefusal", collectionRs, "BulkRefusal"],
    ["BulkUndoOutcome", bulkUndoRs, "BulkUndoOutcome"],
    ["ImportFile", importRs, "ImportFile"],
    ["ImportResolveLine", importRs, "ResolveLine"],
    // **A price feed's status, on the table since it grew `reachable`** (the light app's phase 5,
    // step 5.2). The field is the host saying it cannot ask a feed — Mana Pool in a browser —
    // and two things turn on it with nothing else to catch a drift: the picker greys the row,
    // and `useMarketplace` quotes another marketplace in place of a stored choice. Renamed on
    // either side it arrives `undefined`, which this side reads as *reachable* on purpose (a
    // status that does not say must not grey a working row) — so a browser would offer Mana
    // Pool again and draw a window of em dashes, with nothing red anywhere but here.
    ["MarketplaceFeedStatus", marketplaceFeedRs, "FeedStatus"],
    // **The trade builder's other seven** (user schema v63, issue #363) — the list's row and the
    // line inside it, what a finish answers, and the four shapes the app **sends**.
    //
    // The sent ones are where a drift is loudest and least visible at once: all four structs are
    // `#[serde(default)]`, so a renamed field is not a parse error — it is the default.
    // `TradeFinishOptions.removeGiven` renamed leaves the box ticked on screen and the step off
    // in the crate, so a finished trade reports nothing taken out of a collection that still
    // holds every card; `TradeLineInput.cardId` renamed sends an empty id and every add is
    // refused as a printing the database does not have; and `TradeLineChange.quantity` renamed
    // is *leave it alone*, so the stepper answers success and the line never moves.
    //
    // `TradeSummaryLine` is **nested** in `TradeSummary`, `DeckNoteCard`'s reason: a field
    // renamed one level down leaves the outer row agreeing while every balance in the trades
    // list reads `NaN`.
    ["TradeSummary", tradeRs, "TradeSummary"],
    ["TradeSummaryLine", tradeRs, "TradeSummaryLine"],
    ["TradeOutcome", tradeRs, "TradeOutcome"],
    ["TradeFinishOptions", tradeRs, "TradeFinishOptions"],
    ["TradeLineInput", tradeRs, "TradeLineInput"],
    ["TradeLineChange", tradeRs, "TradeLineChange"],
    ["TradeCreate", tradeRs, "TradeCreate"],
  ];

  it.each(plainMirrors)(
    "the %s mirror agrees with the Rust struct field for field",
    (tsName, rustSource, rustName) => {
      const rust = rustFields(rustSource, rustName).map(camel);
      const ts = tsFields(ipcSource, tsName);

      // A floor of one rather than ten, for the same reason the card table has ten: a pass has
      // to mean "both parsers found fields", never "both found nothing".
      expect(rust.length, `nothing parsed out of \`${rustName}\``).toBeGreaterThan(0);
      expect(ts.length, `nothing parsed out of \`${tsName}\``).toBeGreaterThan(0);
      expect([...ts].sort()).toEqual([...rust].sort());
    },
  );

  /**
   * **Snake case on both sides.** The scanner's JSON is the debug page's, which reads
   * `decide_at` and `best_distance` by name and is not changing — so these mirrors keep the
   * Rust field names verbatim and the row compares them with no camel step.
   *
   * That makes this the third table rather than a longer `plainMirrors`: the `camel` call in
   * both tables above is not decoration, it is the `#[serde(rename_all = "camelCase")]` those
   * structs carry, and none of these does. A scanner row on `plainMirrors` would fail on every
   * multi-word field for a spelling that is correct — except the three stored rows
   * (`ScannerPrefs` and the tray's two), which *are* camelCase and are on `plainMirrors`.
   *
   * **Most of this list is one command's answer**, because a `Verdict` is a tree of structs and
   * parity on the outer one sees none of it — `OptimizePrinting`'s lesson above, at the scale
   * the detector works at. A renamed `best_distance` inside `StandingView` leaves `Verdict`
   * agreeing field for field while every standing in the list reads `undefined`, which draws a
   * candidate table of `NaN`s rather than an empty one. So each level is named.
   */
  const snakeMirrors: [tsName: string, rustSource: string, rustName: string][] = [
    ["ScannerAsset", scannerRs, "Asset"],
    ["ScannerStatus", scannerRs, "ScannerStatus"],
    ["ScannerSidecar", scannerRs, "Sidecar"],
    ["ScannerCaptured", scannerRs, "Captured"],
    ["ScannerVerdict", sessionRs, "Verdict"],
    ["ScannerFrameSize", sessionRs, "FrameSize"],
    ["ScannerStanding", sessionRs, "StandingView"],
    ["ScannerTracked", sessionRs, "TrackedView"],
    // **Filters and the decision** (2026-09-15). `ScannerDecision` is what the page builds a tray
    // row from, and it nests `ScannerChoice` for `StandingView`'s reason above: a renamed
    // `oracle_id` inside a choice leaves the decision agreeing field for field while every
    // candidate a reader picks from arrives unkeyed, and a tray that groups a card's printings by
    // it groups nothing. `ScanFilters` is the one of these the app **sends**, and it is
    // `#[serde(default)]` — a renamed `released_from` is not a refusal, it is no lower bound, and
    // the scanner answers from sets the reader excluded.
    ["ScannerDecision", sessionRs, "DecisionView"],
    ["ScannerChoice", sessionRs, "ChoiceView"],
    // **The finish mark**, nested in `DecisionView::finish_mark`, which is what files a row's
    // finish under Detect. `StandingView`'s reason once more: a renamed `reading` leaves the
    // decision agreeing field for field while every mark arrives with no reading, and a tray
    // under Detect files every two-finish printing as Unknown with nothing on screen to say why.
    ["ScannerFinishMark", finishRs, "FinishMark"],
    ["ScanFilters", filtersRs, "ScanFilters"],
    ["ScannerLabel", referenceRs, "Label"],
    ["ScannerCandidate", referenceRs, "Candidate"],
    ["ScannerMatch", referenceRs, "MatchReport"],
  ];

  it.each(snakeMirrors)(
    "the %s mirror agrees with the Rust struct field for field, snake case kept",
    (tsName, rustSource, rustName) => {
      const rust = rustFields(rustSource, rustName);
      const ts = tsFields(ipcSource, tsName);
      expect(rust.length, `nothing parsed out of \`${rustName}\``).toBeGreaterThan(0);
      expect(ts.length, `nothing parsed out of \`${tsName}\``).toBeGreaterThan(0);
      expect([...ts].sort()).toEqual([...rust].sort());
    },
  );

  /**
   * **`isToken` on both sides of the Compare row** (managed tokens spec §3.7) — named on its own as
   * well as counted by `mirrors`, because its absence is the quietest kind this file guards: a row
   * with no `isToken` reads `undefined`, which is falsy, so every token row would be filed as a
   * card row — in Missing and Different printing, where the plan's tokens do not belong, and never
   * in the Tokens view. Nothing on screen would say why.
   */
  it("names isToken on both sides of the Compare row", () => {
    expect(
      rustFields(deckTheoryRs, "TheoryDiffRow"),
      "`TheoryDiffRow` (Rust) has no `is_token`",
    ).toContain("is_token");
    expect(
      tsFields(ipcSource, "TheoryDiffRow"),
      "`TheoryDiffRow` (ipc.ts) has no `isToken`",
    ).toContain("isToken");
  });

  /**
   * **`managedTokens` on both sides of the wishlist folder** (user schema v55) — named for
   * `isToken`'s reason one test up. A folder with no `managedTokens` reads `undefined`, which is
   * falsy, so every deck's Tokens child would be listed among the managed folders by name — one
   * indistinguishable `Tokens` row per deck — and nothing would say why.
   */
  it("names managedTokens on both sides of the wishlist folder", () => {
    expect(
      rustFields(wishlistFoldersRs, "WishlistFolder"),
      "`WishlistFolder` (Rust) has no `managed_tokens`",
    ).toContain("managed_tokens");
    expect(
      tsFields(ipcSource, "WishlistFolder"),
      "`WishlistFolder` (ipc.ts) has no `managedTokens`",
    ).toContain("managedTokens");
  });

  /**
   * **`TokenPrinting` is a `Printing` with the token's facts beside it** (managed tokens spec §3.6)
   * — `#[serde(flatten)]` in the crate, `extends Printing` here — so the picker's tile code renders
   * both answers without a branch. `tsFields` reads a plain `export interface X {`, so the
   * extending body is sliced here, the way the two `extends CardFilters` queries are above. The
   * Rust struct's own fields are compared less the one flattened field, which carries no key of
   * its own on the wire, and that field is held to being flattened rather than trusted to be.
   */
  it("mirrors TokenPrinting: the token's facts, and the printing flattened into it", () => {
    const start = ipcSource.indexOf("export interface TokenPrinting extends Printing {");
    expect(start, "`TokenPrinting extends Printing` is not in ipc.ts").toBeGreaterThan(-1);
    const rest = ipcSource.slice(start);
    const ts = rest
      .slice(0, rest.search(/\r?\n\}/))
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split(/\r?\n/)
      .map((line) => /^ {2}([A-Za-z0-9_]+)\??:/.exec(line)?.[1])
      .filter((f): f is string => f !== undefined);

    const rust = rustFields(deckTokensRs, "TokenPrinting");
    expect(rust, "`TokenPrinting` (Rust) flattens no `printing`").toContain("printing");
    const body = deckTokensRs.slice(deckTokensRs.indexOf("pub struct TokenPrinting {"));
    expect(body.slice(0, body.indexOf("pub printing:"))).toMatch(/#\[serde\(flatten\)\]\s*$/);

    const own = rust.filter((f) => f !== "printing").map(camel);
    expect(own.length, "nothing parsed out of `TokenPrinting`").toBeGreaterThan(0);
    expect(ts.length, "nothing parsed out of `TokenPrinting`'s own body").toBeGreaterThan(0);
    expect([...ts].sort()).toEqual([...own].sort());
  });

  /**
   * **The walk: every `export interface` in `ipc.ts` is field-checked or says why it is not**
   * (issue #557, item 4).
   *
   * The three tables above are opt-in per struct, and `plainMirrors`' own comment says what that
   * costs: "is this checked?" was answered by whether someone remembered to add a row. When the
   * issue was filed 86 of the file's 176 interfaces were on no table — `CardDetail`, `DeckDetail`,
   * `EntryPatch` and `CollectionQuery` among them, each the shape of a command a reader presses
   * every day — and a scripted comparison found no drift in any of them. That was luck rather
   * than a fence, and `DecksCleared::covers` (2026-08-31) is what luck running out looks like.
   *
   * So this walks the file instead of a list. For every exported interface it finds the Rust
   * struct of the same name in **every Rust source in the workspace** (`RUST_SOURCES`, a glob —
   * a struct in a module nobody has imported here yet is still found), works out what serde
   * puts on the wire from the struct's own attributes, and compares names. An interface with no
   * struct of its name has to be on one of two lists, and a new one that is on neither fails
   * below by name:
   *
   * * {@link renamed} — the crate and this file call it different things (`DeckCategory` is
   *   `DeckCategoryRow`), and the entry is the mapping, so the pair is checked rather than
   *   excused;
   * * {@link unmirrored} — there is genuinely no struct to compare with, and the entry says
   *   why in one line.
   *
   * The tables above stay as they are: a name on one of them is checked there, with the floor
   * that table asserts, and the walk only makes sure nothing escapes all of them.
   *
   * **What it compares is the wire, not the declarations**, which is what lets one rule serve
   * the whole file rather than a table per casing:
   *
   * * `#[serde(rename_all = "camelCase")]` on the struct camel-cases the keys, and no
   *   `rename_all` keeps them verbatim — the scanner's `snakeMirrors` shape, found rather than
   *   declared. Any other `rename_all` fails, because this walk would be guessing.
   * * A field-level `#[serde(rename = "…")]` is that key; `#[serde(skip)]` is no key at all,
   *   exactly as {@link rustFields} reads it.
   * * `#[serde(flatten)]` contributes the flattened struct's keys and none of its own, and
   *   `extends` on this side contributes the parent's — so `CollectionQuery` (which flattens
   *   `CardFilters` in Rust and `extends CardFilters` here) is compared whole, both halves.
   *
   * Names only, like every table above: optionality and types are not read. That is the same
   * bargain the tables make, and the one that makes a text parse of two languages tractable.
   */
  // Absolute from the project root, the way `tokens.test.ts` globs the app's sources: the two
  // roots every crate and every Tauri host keep their code under. `target/` is under neither, so
  // a build's generated `out/*.rs` is never read as somebody's struct.
  //
  // The scanner's `bin/` tools and the out-of-line test modules are left out: nothing in them
  // reaches the page, and a test's own `pub struct Progress` is exactly the kind of namesake
  // that would make the walk ask for an `in` it should not need. Reading the other ~255 files
  // (12 MB) costs this file about three seconds (6.4 s against 3.7 s, 2026-10-11) — the price
  // of a struct in a module nobody imported here still being found.
  //
  // **`crates/grimoire-graph` is left out too**: the read graph is not the `ipc` wire. Its
  // wrapper types are named after the GraphQL types they print (`DeckDetail`, `ReleaseNote`),
  // which are the core's names on purpose, and none of them is what a command sends.
  const RUST_SOURCES = import.meta.glob<string>(
    [
      "/crates/*/src/**/*.rs",
      "/apps/*/src-tauri/src/**/*.rs",
      "!/crates/grimoire-graph/**",
      "!/crates/*/src/bin/**",
      "!/{crates/*/src,apps/*/src-tauri/src}/**/tests/**",
      "!/{crates/*/src,apps/*/src-tauri/src}/**/*tests.rs",
    ],
    { query: "?raw", import: "default", eager: true },
  );

  /**
   * TypeScript name → the Rust struct that is its wire shape, where the two names differ.
   *
   * `in` is a path fragment for a Rust name the workspace declares more than once — `Asset` is
   * both a release's download and the scanner's model file, and only one of them is
   * `UpdateAsset`. A short name gets one even while it is unique — `Progress`, the card sync's,
   * is the one of its name today: a second struct of that name, added anywhere, would
   * otherwise turn a green row into a "declared twice" failure in somebody else's change.
   */
  const renamed: Record<string, { rust: string; in?: string }> = {
    // `deck_meta.rs`' three reads, each a row of its table with the table's suffix.
    DeckCategory: { rust: "DeckCategoryRow" },
    DeckLabel: { rust: "DeckLabelRow" },
    DeckFolder: { rust: "DeckFolderRow" },
    FormatSpec: { rust: "FormatSpecRow" },
    // The progress events' payloads: this side names them for the event, the crate for the
    // thing that is progressing.
    SyncProgressEvent: { rust: "Progress", in: "grimoire-core/src/sync.rs" },
    FeedProgressEvent: { rust: "FeedProgress" },
    TagProgressEvent: { rust: "TagProgress" },
    UpdateProgressEvent: { rust: "UpdateProgress" },
    // `update::Asset`, a release's download — not `scanner::Asset`, the scanner's model file,
    // which is `ScannerAsset` on `snakeMirrors`.
    UpdateAsset: { rust: "Asset", in: "src-tauri/src/update.rs" },
    // Pairing's four, prefixed here because `Offer` and `Device` say nothing on their own in a
    // file of 200 interfaces. `Device::public_key` is `#[serde(skip)]`, which is the "public key
    // is deliberately not sent" the interface's comment promises.
    PairedDevice: { rust: "Device", in: "sync_pair/identity.rs" },
    PairingOffer: { rust: "Offer", in: "sync_pair/pairing.rs" },
    PairingHandshake: { rust: "Handshake", in: "sync_pair/pairing.rs" },
    PairingSealedKey: { rust: "SealedKey", in: "sync_pair/pairing.rs" },
  };

  /**
   * TypeScript name → why there is no Rust struct to hold it to. One line each, and a reason a
   * reader can check: "the Rust side is a `json!`" can be grepped, "not needed" cannot.
   *
   * A `json!` payload is the honest case for this list rather than a gap in it — the keys are
   * written inline at the one `emit` call, so there is no declaration to parse. Both of today's
   * are pinned on the Rust side instead: `sync_engine/live.rs`' own tests compare whole
   * `json!({ "state": … })` events, and `sync/run_tests.rs` compares the reconciled payload's
   * three keys.
   */
  const unmirrored: Record<string, string> = {
    CardCombosQuery:
      "TS-only: `combos_for_card` takes six flat parameters, and this object is what the wrapper spreads",
    StickyNotePatch:
      "TS-only: `sticky_note_update` takes `title`, `body`, `color` and `pinned` as four parameters",
    CustomWidgetPatch:
      "TS-only: `custom_widget_update` takes `name`, `description`, `query`, `spec`, `w` and `h` as six parameters",
    SyncLiveEvent: 'Rust side is `json!({ "state": state })` in `sync_engine/live.rs`\'s `emit`',
    ReconciledEvent:
      "Rust side is a `json!` of three of `ReconcileStats`' four counts, in `sync.rs` — `skipped` stays home",
    GraphResponse:
      "async-graphql's `Response`, serialised by `graph.rs`' `graphql_query` — the GraphQL specification's shape, not a struct of ours",
    GraphError: "async-graphql's `ServerError`, serialised inside a `GraphResponse`",
  };

  const tabled = new Set([...mirrors, ...plainMirrors, ...snakeMirrors].map(([ts]) => ts));
  const interfaces = [...ipcSource.matchAll(/^export interface ([A-Za-z0-9_]+)/gm)].map(
    (m) => m[1],
  );

  /** Every source that declares `pub struct <name> {`, narrowed by a rename's `in`. */
  const rustHomes = (rust: string, within?: string): string[] =>
    Object.keys(RUST_SOURCES).filter(
      (path) =>
        RUST_SOURCES[path].includes(`pub struct ${rust} {`) &&
        (within === undefined || path.includes(within)),
    );

  /**
   * The keys serde writes for a struct — {@link rustFieldDecls} with the struct's `rename_all`,
   * each field's `rename` and `skip`, and every `flatten` followed into the struct it names.
   */
  const rustWireKeys = (path: string, rust: string): string[] => {
    const src = RUST_SOURCES[path];
    // The struct's own attributes: the run of non-blank lines above `pub struct`, back to the
    // end of whatever came before it. A `#[derive(…)]` split over lines is inside that run too.
    const above = srcLines(src.slice(0, src.indexOf(`pub struct ${rust} {`)));
    let from = above.length - 1;
    while (from > 0 && above[from - 1].trim() !== "" && !/[;}]\s*$/.test(above[from - 1])) from--;
    const renameAll = /rename_all\s*=\s*"([^"]+)"/.exec(above.slice(from).join("\n"))?.[1];
    expect(
      renameAll === undefined || renameAll === "camelCase",
      `\`${rust}\` (${path}) is \`rename_all = "${renameAll}"\`, which this walk does not spell`,
    ).toBe(true);

    return rustFieldDecls(src, rust).flatMap((d) => {
      const serde = d.attrs.filter((a) => /^\s*#\[serde\(/.test(a)).join(" ");
      // `skip` the word, not `skip_serializing_if`: that field is on the wire whenever it has a
      // value, which is {@link rustFields}' rule too.
      if (/\bskip\b/.test(serde)) return [];
      if (/\bflatten\b/.test(serde)) {
        // The type's own name: `crate::filters::CardFilters` is how both queries spell theirs.
        const inner =
          d.type
            .replace(/^Option<(.*)>$/, "$1")
            .split("::")
            .pop() ?? d.type;
        // The same file first — a flattened struct is almost always its neighbour — and then
        // anywhere, which has to be exactly one place.
        const homes = RUST_SOURCES[path].includes(`pub struct ${inner} {`)
          ? [path]
          : rustHomes(inner);
        expect(homes, `\`${rust}.${d.name}\` flattens \`${inner}\`, found in`).toHaveLength(1);
        return rustWireKeys(homes[0], inner);
      }
      const rename = /\brename\s*=\s*"([^"]+)"/.exec(serde)?.[1];
      return [rename ?? (renameAll === "camelCase" ? camel(d.name) : d.name)];
    });
  };

  /**
   * The keys an interface promises — its own fields and every parent's it `extends`, once each.
   *
   * Once each because a field may be declared again below `extends` to carry a comment of its
   * own: `CollectionQuery.paperOnly` re-states `CardFilters.paperOnly` to say the collection
   * ignores it. That is one key on the wire, and counting it twice would fail a mirror that is
   * exactly right.
   */
  const tsWireKeys = (name: string): string[] => {
    const parents = (tsInterfaceAt(ipcSource, name)?.[1] ?? "")
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p !== "");
    return [...new Set([...parents.flatMap(tsWireKeys), ...tsFields(ipcSource, name)])];
  };

  /** What the walk decided about each interface: checked against a home, or why not. */
  const walk = interfaces.map((ts) => {
    if (tabled.has(ts)) return { ts, verdict: "tabled" as const };
    if (ts in unmirrored) return { ts, verdict: "unmirrored" as const };
    const rust = renamed[ts]?.rust ?? ts;
    const within = renamed[ts]?.in;
    return { ts, verdict: "walked" as const, rust, within, homes: rustHomes(rust, within) };
  });
  const walked = walk.flatMap((w) =>
    w.verdict === "walked" && w.homes.length === 1 ? [[w.ts, w.rust, w.homes[0]] as const] : [],
  );

  it("reads every Rust source in the workspace, and finds ipc.ts' interfaces in it", () => {
    // A glob that matched nothing — a root renamed, a pattern typo'd — would turn every row
    // below into "no struct of its name", which is loud but points at the wrong thing.
    expect(Object.keys(RUST_SOURCES).length).toBeGreaterThan(100);
    expect(Object.keys(RUST_SOURCES)).toContain("/crates/grimoire-core/src/deck.rs");
    expect(interfaces.length).toBeGreaterThan(150);
    expect(new Set(interfaces).size, "an interface is exported twice").toBe(interfaces.length);
  });

  it("holds every exported interface to a Rust struct, or names why it cannot", () => {
    const loose = walk.flatMap((w) =>
      w.verdict !== "walked" || w.homes.length === 1
        ? []
        : w.homes.length === 0
          ? [
              `${w.ts}: no \`pub struct ${w.rust}\` ` +
                (w.within === undefined ? "anywhere in the workspace" : `under \`${w.within}\``) +
                " — map it on " +
                "`renamed` if the crate calls it something else, or put it on `unmirrored` " +
                "with the reason there is nothing to compare it with",
            ]
          : [
              `${w.ts}: \`pub struct ${w.rust}\` is declared in ${w.homes.join(", ")} — give ` +
                "its `renamed` entry an `in` that names the one this interface mirrors",
            ],
    );
    expect(loose).toEqual([]);
  });

  it.each(walked)(
    "the %s mirror agrees with `%s` field for field, on the wire (%s)",
    (ts, rust, path) => {
      const rustKeys = rustWireKeys(path, rust);
      const tsKeys = tsWireKeys(ts);
      // The tables' guard, and for the tables' reason: the parsers are the thing under
      // suspicion, so a pass has to mean "both found fields", never "both found nothing".
      expect(rustKeys.length, `nothing parsed out of \`${rust}\``).toBeGreaterThan(0);
      expect(tsKeys.length, `nothing parsed out of \`${ts}\``).toBeGreaterThan(0);
      expect([...tsKeys].sort()).toEqual([...rustKeys].sort());
    },
  );

  /**
   * The two lists rot the other way: an interface renamed or deleted leaves its entry behind,
   * and an entry for a name that is not exported excuses nothing and checks nothing — it only
   * reads as coverage. So each entry has to name something the walk would otherwise have met.
   */
  it("keeps no stale entry on either list, and no name on two", () => {
    const exported = new Set(interfaces);
    for (const [name, reason] of Object.entries(unmirrored)) {
      expect(
        exported.has(name),
        `\`unmirrored\` names \`${name}\`, which ipc.ts no longer exports`,
      ).toBe(true);
      expect(reason.length, `\`unmirrored.${name}\` gives no reason`).toBeGreaterThan(10);
      expect(name in renamed, `\`${name}\` is on both \`renamed\` and \`unmirrored\``).toBe(false);
      expect(
        tabled.has(name),
        `\`${name}\` is checked by a table and excused by \`unmirrored\``,
      ).toBe(false);
    }
    for (const name of Object.keys(renamed)) {
      expect(
        exported.has(name),
        `\`renamed\` names \`${name}\`, which ipc.ts no longer exports`,
      ).toBe(true);
      expect(
        tabled.has(name),
        `\`${name}\` is on a table, which already names its Rust struct`,
      ).toBe(false);
    }
  });

  /**
   * **The walk's other half: every closed union in `ipc.ts` is held to the Rust that spells its
   * words** (issue #1185).
   *
   * The interface walk reads field names, and a union is never one of those. `ErrorKind`,
   * `CollectionSortKey`, `TokenMode` and some sixty more are closed lists of words, most of them
   * behind a total `Record<Union, string>` label map or a `switch` — so a variant Rust adds is a
   * label that renders `undefined`, and a word this side keeps after Rust dropped it is a menu
   * row the backend refuses, while every suite stays green. A few had a test of their own
   * (`SyncPhase`, the trade words, `StartupStatus`); most had none, and "is this checked?" was
   * the question the interface walk was written to stop asking.
   *
   * So this walks them the same way. It reads every `export type X = …` that is **a union of
   * string literals** (`"a" | "b"`) or **a tagged union of object literals** (`{ kind: "a"; … }
   * | …`, a member named by another exported alias followed — `FolderRule`'s `FolderRuleGroup`),
   * and compares its words with the words Rust puts on the wire. Where Rust keeps them is
   * {@link unionHomes}' entry, or by default a `pub enum` of the union's own name:
   *
   * * `enum` — a serde enum's variants, spelled by its `rename_all` and each variant's `rename`,
   *   less any `skip`. A string union needs an untagged enum, and a tagged union an enum whose
   *   `tag = "…"` is the field this side discriminates on.
   * * `consts` — `const`s of one file: a `&str`, or an array of `&str`s, of tuples (their first
   *   word: `REVIEWABLE`'s pairs) or of rows (their `key`: the sort tables). Another `const` of
   *   the same file named in one is followed (`managed_wishlist::MODES`' `OFF`).
   * * `fn` — `Type::name` or a free `name`: the words its body matches on (`"a" =>`), returns
   *   from an arm (`=> "a"`) or compares with (`== "a"`). A `format!` sentence is none of those,
   *   so the words a refusal *mentions* are never read as words it accepts.
   *
   * A union with no home fails by name, unless it is on {@link looseUnions} with the reason
   * there is no closed list to hold it to — and every reason there is a forgiving reader
   * (`Window::parse` takes anything but `30d` and `all` as a week) or a word written inline in
   * SQL, which a reader can grep.
   *
   * **Sets, not orders** — the condition scale's bargain below: a dropdown's order is this side's
   * to choose. And **equality, not containment**: a word only one side knows is a drift whichever
   * side it is on. Unions of other types (`Game | "any"`, `Finish | "detect"`) are not read: what
   * they add to a walked union is this side's own.
   */
  describe("the string unions, against the words Rust spells", () => {
    /** Where a union's words live in Rust, when it is not a `pub enum` of the union's name. */
    type UnionHome =
      { enum: string; in?: string } | { consts: string[]; in: string } | { fn: string; in: string };

    /**
     * TypeScript union → its Rust words, where the default (a serde `pub enum` of the same name)
     * is not it. `in` is a path fragment, for `renamed`'s reason: a short name gets one even
     * while it is unique, so a namesake added anywhere fails here and not in somebody else's
     * change.
     */
    const unionHomes: Record<string, UnionHome> = {
      // `errors.rs`' two closed lists, CHECK-constrained in SQL and keyed by hand: no serde.
      ErrorSource: { fn: "Source::key", in: "grimoire-core/src/errors.rs" },
      ErrorKind: { fn: "Kind::key", in: "grimoire-core/src/errors.rs" },
      FeedPhase: { consts: ["FEED_PHASES"], in: "grimoire-core/src/marketplace_feed.rs" },
      // The sort tables: a column's `key`, and the priced sorts' beside it.
      SearchSortKey: {
        consts: ["SEARCH_SORTS", "SEARCH_PRICE_SORT"],
        in: "grimoire-core/src/search.rs",
      },
      CollectionSortKey: {
        consts: ["COLLECTION_SORTS", "COLLECTION_PRICE_SORTS"],
        in: "grimoire-core/src/collection.rs",
      },
      WishlistSortKey: {
        consts: ["WISHLIST_SORTS", "WISHLIST_PRICE_SORTS"],
        in: "grimoire-core/src/wishlist.rs",
      },
      TransferImportMode: { fn: "valid_mode", in: "grimoire-core/src/collection.rs" },
      ShelfFoldPage: { consts: ["PAGES"], in: "grimoire-core/src/shelffolds.rs" },
      FolderRuleOp: { enum: "GroupOp", in: "grimoire-core/src/folder_rules.rs" },
      ComboBracketTag: { consts: ["BRACKET_TAGS"], in: "grimoire-core/src/combos.rs" },
      ComboPhase: { consts: ["PHASES"], in: "grimoire-core/src/combos.rs" },
      CategoryKind: { consts: ["CATEGORY_KINDS"], in: "grimoire-core/src/schema.rs" },
      DeckVariant: { consts: ["DECK_VARIANTS"], in: "grimoire-core/src/schema.rs" },
      DeckAuditKind: { consts: ["AUDIT_KINDS"], in: "grimoire-core/src/schema.rs" },
      ManagedWishlistMode: { consts: ["MODES"], in: "grimoire-core/src/managed_wishlist.rs" },
      TokenMode: { consts: ["TOKEN_MODES"], in: "grimoire-core/src/deck.rs" },
      // The second word survives in the column's CHECK and on the sync wire — see the union.
      DeckCoverKind: {
        consts: ["COVER_CARD_ART", "COVER_CUSTOM"],
        in: "grimoire-core/src/deck.rs",
      },
      Game: { consts: ["GAMES"], in: "grimoire-core/src/schema.rs" },
      DeckTokenState: { consts: ["TOKEN_STATES"], in: "grimoire-core/src/deck_tokens.rs" },
      ValueSplit: { fn: "Split::parse", in: "grimoire-core/src/value_history.rs" },
      PlaytestDifficulty: { enum: "Difficulty", in: "grimoire-play/src/playtest/view.rs" },
      ScanBatchStatus: { consts: ["STATUSES"], in: "grimoire-core/src/scan_history.rs" },
      // The scanner's, which this side prefixes for the reason `renamed` gives for pairing's.
      ScannerAssetSource: { enum: "AssetSource", in: "grimoire-core/src/scanner.rs" },
      ScannerOutcome: { enum: "Outcome", in: "card-scanner/src/session.rs" },
      ScannerMarkReading: { enum: "MarkReading", in: "card-scanner/src/finish.rs" },
      SyncPhase: { consts: ["PHASES"], in: "grimoire-core/src/sync.rs" },
      ReviewTable: { consts: ["REVIEWABLE"], in: "sync_engine/commands.rs" },
      // The table's three, which this side names for the game rather than the view.
      GameLane: { enum: "Lane", in: "grimoire-play/src/view.rs" },
      GamePlace: { enum: "Place", in: "grimoire-play/src/view.rs" },
      GameSeat: { enum: "Seat", in: "grimoire-play/src/view.rs" },
      GameEffectKind: { enum: "EffectKind", in: "grimoire-play/src/view.rs" },
      GameManaKind: { enum: "ManaKind", in: "grimoire-play/src/view.rs" },
      GameCardMark: { enum: "CardMark", in: "grimoire-play/src/view.rs" },
      TagPhase: { consts: ["PHASES"], in: "grimoire-core/src/tags/mod.rs" },
      TradeSide: { consts: ["SIDES"], in: "grimoire-core/src/trade.rs" },
      TradeStatus: { consts: ["STATUSES"], in: "grimoire-core/src/trade.rs" },
      TradeSource: { consts: ["SOURCES"], in: "grimoire-core/src/trade.rs" },
      ImportMode: { consts: ["IMPORT_MODES"], in: "grimoire-core/src/import.rs" },
      // The light app's host keeps a `StartupStatus` of its own; this mirrors the desktop's.
      StartupStatus: { enum: "StartupStatus", in: "desktop/src-tauri/src/startup.rs" },
    };

    /**
     * TypeScript union → why there is no closed Rust list to hold it to, in one line a reader can
     * check. A forgiving reader is the usual reason: it names the words it acts on and takes
     * anything else as its default, so the default's own word is spelled nowhere.
     */
    const looseUnions: Record<string, string> = {
      CategoryOrigin:
        "never sent and never checked: `deck_meta.rs` writes `'user'` and `'auto'` inline in its INSERTs",
      PriceMoverWindow:
        "`price_history::Window::parse` reads `30d` and `all` and takes anything else as a week",
      PriceMoverDirection:
        "`price_history::Direction::parse` reads `up` and `down` and takes anything else as `both`",
      DeckCompletionCompare:
        "`deck_completion::Compare::from_opt` reads `theory` and takes anything else as `collection`",
      DeckCompletionMatch:
        "`deck_completion::TheoryMatch::from_opt` reads `missing` and takes anything else as `exact`",
      ArtWeightFloor:
        "`filters.rs` names `ART_WEIGHT_FLOOR_STRONG` alone; `any` is anything else, absent included",
      TagNamespace:
        "`tags::query` writes the two words inline, and `namespaces_for` also takes `both`, an input",
      ScannerTrayLayout:
        "`ScannerPrefs.tray_layout` is a `String` stored as written; the crate names only `grid`",
    };

    /**
     * `text` cut at each `sep` outside every bracket, string and comment — the one scanner both
     * languages are read with here. `first` stops at the first cut, which is how a declaration's
     * end is found: an enum's `}`, a const's `;`, a type alias's `;`.
     */
    const splitTop = (text: string, sep: string, first = false): string[] => {
      const parts: string[] = [];
      let depth = 0;
      let from = 0;
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '"') {
          while (++i < text.length && text[i] !== '"') if (text[i] === "\\") i++;
        } else if (c === "/" && text[i + 1] === "/") {
          i = text.indexOf("\n", i);
          if (i < 0) break;
        } else if (c === "/" && text[i + 1] === "*") {
          i = text.indexOf("*/", i) + 1;
          if (i < 1) break;
        } else if (depth === 0 && c === sep) {
          parts.push(text.slice(from, i));
          if (first) return parts;
          from = i + 1;
        } else if ("([{".includes(c)) depth++;
        else if (")]}".includes(c)) depth--;
      }
      parts.push(text.slice(from));
      return parts;
    };

    const uncomment = (text: string) =>
      text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

    /** The text of `export type <name> = …;`, comments stripped, or `undefined`. */
    const tsAliasBody = (name: string): string | undefined => {
      const at = new RegExp(`^export type ${name}\\s*=`, "m").exec(ipcSource);
      if (!at) return undefined;
      return uncomment(splitTop(ipcSource.slice(at.index + at[0].length), ";", true)[0]).trim();
    };

    /**
     * A union's words, and the field it is tagged on when its members are objects — or
     * `undefined` for an alias that is not a closed union of either kind.
     */
    const tsUnion = (name: string): { tag?: string; words: string[] } | undefined => {
      const body = tsAliasBody(name);
      if (body === undefined) return undefined;
      const members = splitTop(body, "|")
        .map((m) => m.trim())
        .filter((m) => m !== "");
      if (members.length < 2) return undefined;
      if (members.every((m) => /^"[^"]*"$/.test(m))) {
        return { words: members.map((m) => m.slice(1, -1)) };
      }
      // A tagged member is an object literal whose first property is a string literal, or an
      // exported alias of one — followed once, which is all `FolderRuleGroup` needs.
      const tagged = members.map((m) => {
        const object = /^[A-Z]\w*$/.test(m) ? tsAliasBody(m) : m;
        return /^\{\s*(\w+)\s*:\s*"([^"]*)"/.exec(object ?? "");
      });
      if (tagged.some((t) => t === null)) return undefined;
      const tags = new Set(tagged.map((t) => t![1]));
      if (tags.size !== 1) return undefined;
      return { tag: [...tags][0], words: tagged.map((t) => t![2]) };
    };

    /** Every source that declares `enum <name> {`, narrowed by `in`. */
    const enumHomes = (name: string, within?: string): string[] =>
      Object.keys(RUST_SOURCES).filter(
        (path) =>
          new RegExp(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?enum ${name}\\s*\\{`, "m").test(
            RUST_SOURCES[path],
          ) &&
          (within === undefined || path.includes(within)),
      );

    /** serde's spelling of a variant under the enum's `rename_all`. */
    const spell = (variant: string, renameAll: string | undefined, where: string): string => {
      switch (renameAll) {
        case undefined:
          return variant;
        case "camelCase":
          return variant[0].toLowerCase() + variant.slice(1);
        case "lowercase":
          return variant.toLowerCase();
        case "snake_case":
          return variant.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
        default:
          throw new Error(
            `${where} is \`rename_all = "${renameAll}"\`, which this walk does not spell`,
          );
      }
    };

    /** The words a serde enum puts on the wire, and the field it is tagged on, if any. */
    const enumWords = (path: string, name: string): { tag?: string; words: string[] } => {
      const src = RUST_SOURCES[path];
      const at = new RegExp(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?enum ${name}\\s*\\{`, "m").exec(src)!;
      // The enum's own attributes: the run of lines above it back to the end of whatever came
      // before — `rustWireKeys`' rule, which a `#[serde(` split over lines is inside of too.
      const above = srcLines(src.slice(0, at.index));
      let from = above.length - 1;
      while (from > 0 && above[from - 1].trim() !== "" && !/[;}]\s*$/.test(above[from - 1])) from--;
      const attrs = above.slice(from).join("\n");
      expect(
        attrs,
        `\`${name}\` (${path}) derives no serde: give its union a \`fn\` or \`consts\` home`,
      ).toMatch(/\b(?:Serialize|Deserialize)\b/);
      const renameAll = /\brename_all\s*=\s*"([^"]+)"/.exec(attrs)?.[1];
      const tag = /\btag\s*=\s*"([^"]+)"/.exec(attrs)?.[1];
      const body = splitTop(src.slice(at.index + at[0].length), "}", true)[0];
      const words = splitTop(body, ",").flatMap((variant) => {
        const text = uncomment(variant);
        const serde = [...text.matchAll(/#\[serde\(([^\]]*)\)\]/g)].map((m) => m[1]).join(" ");
        const ident = /^\s*([A-Z]\w*)/.exec(text.replace(/#\[[^\]]*\]/g, ""))?.[1];
        if (ident === undefined || /\bskip\b/.test(serde)) return [];
        const rename = /\brename\s*=\s*"([^"]+)"/.exec(serde)?.[1];
        return [rename ?? spell(ident, renameAll, `\`${name}\` (${path})`)];
      });
      return { tag, words };
    };

    /** The words a `const` holds — see {@link unionHomes}' `consts`. */
    const constWords = (src: string, name: string, where: string): string[] => {
      const at = new RegExp(`\\bconst ${name}\\s*:[^=]*=`).exec(src);
      expect(at, `\`const ${name}\` is not in ${where}`).not.toBeNull();
      const value = splitTop(src.slice(at!.index + at![0].length), ";", true)[0].trim();
      const word = (item: string): string[] => {
        const text = uncomment(item).trim();
        if (/^"[^"]*"$/.test(text)) return [text.slice(1, -1)];
        if (/^[A-Z][A-Z0-9_]*$/.test(text)) return constWords(src, text, where);
        // A pair is its first word; a row is its `key`.
        const first = /^\(\s*"([^"]*)"/.exec(text)?.[1] ?? /\bkey\s*:\s*"([^"]*)"/.exec(text)?.[1];
        expect(
          first,
          `\`${name}\` (${where}) holds \`${text}\`, which this walk cannot read`,
        ).toBeDefined();
        return [first!];
      };
      const list = /^&?\[([\s\S]*)\]$/.exec(value);
      return list
        ? splitTop(list[1], ",")
            .filter((item) => uncomment(item).trim() !== "")
            .flatMap(word)
        : word(value);
    };

    /** The words a function matches on, returns from an arm, or compares with. */
    const fnWords = (src: string, name: string, where: string): string[] => {
      const [type, fn] = name.includes("::") ? name.split("::") : [undefined, name];
      // A method is looked for in each `impl Type {` in turn, so a namesake on another type
      // in the same file is never read for it.
      const scopes =
        type === undefined
          ? [src]
          : [...src.matchAll(new RegExp(`^impl ${type}\\s*\\{`, "gm"))].map(
              (m) => splitTop(src.slice(m.index + m[0].length), "}", true)[0],
            );
      const scope = scopes.find((s) => new RegExp(`\\bfn ${fn}\\s*\\(`).test(s));
      expect(scope, `\`fn ${name}\` is not in ${where}`).toBeDefined();
      const sig = new RegExp(`\\bfn ${fn}\\s*\\(`).exec(scope!)!;
      const open = scope!.indexOf("{", sig.index);
      const body = uncomment(splitTop(scope!.slice(open + 1), "}", true)[0]);
      return [...body.matchAll(/"([^"]*)"\s*(?:=>|\|)|=>\s*"([^"]*)"|==\s*"([^"]*)"/g)].map(
        (m) => m[1] ?? m[2] ?? m[3],
      );
    };

    const aliases = [...ipcSource.matchAll(/^export type ([A-Za-z0-9_]+)\s*=/gm)].map((m) => m[1]);
    const unions = aliases.flatMap((ts) => {
      const union = tsUnion(ts);
      return union === undefined ? [] : [{ ts, ...union }];
    });
    const unionNames = new Set(unions.map((u) => u.ts));

    /** What the walk decided about each union: a home it is checked against, or why not. */
    const unionWalk = unions
      .filter((u) => !(u.ts in looseUnions))
      .map((u) => {
        const home: UnionHome = unionHomes[u.ts] ?? { enum: u.ts };
        const homes =
          "enum" in home
            ? enumHomes(home.enum, home.in)
            : Object.keys(RUST_SOURCES).filter((p) => p.includes(home.in));
        return { ...u, home, homes };
      });

    it("finds ipc.ts' closed unions, of both kinds", () => {
      // A parser that read nothing would pass every row below vacuously.
      expect(unions.length).toBeGreaterThan(50);
      expect(unionNames).toContain("ErrorKind");
      expect(unionNames).toContain("CollectionSortKey");
      // Tagged, and with a member named by an alias.
      expect(unions.find((u) => u.ts === "FolderRule")).toMatchObject({ tag: "kind" });
      expect(unions.find((u) => u.ts === "FolderRule")?.words).toContain("group");
      // Not closed unions: a type joined to a word, and an alias of one.
      expect(unionNames).not.toContain("DeckGame");
      expect(unionNames).not.toContain("OracleTagPhase");
    });

    it("holds every union to a Rust home, or names why it cannot", () => {
      const loose = unionWalk.flatMap((w) =>
        w.homes.length === 1
          ? []
          : "enum" in w.home
            ? [
                `${w.ts}: \`enum ${w.home.enum}\` is declared ` +
                  (w.homes.length === 0
                    ? (w.home.in === undefined
                        ? "nowhere in the workspace"
                        : `nowhere under \`${w.home.in}\``) +
                      " — give it a `unionHomes` entry naming where its words are, or put it on " +
                      "`looseUnions` with the reason there is no closed list"
                    : `in ${w.homes.join(", ")} — give its \`unionHomes\` entry an \`in\``),
              ]
            : [`${w.ts}: \`in: "${w.home.in}"\` matches ${w.homes.length} sources, not one`],
      );
      expect(loose).toEqual([]);
    });

    /** A home in a row's title, the way `walked` names a struct and its file. */
    const homeLabel = (home: UnionHome): string =>
      "enum" in home
        ? `enum ${home.enum}`
        : "consts" in home
          ? home.consts.join(" + ")
          : `fn ${home.fn}`;
    const unionRows = unionWalk.flatMap((w) =>
      w.homes.length === 1 ? [[w.ts, homeLabel(w.home), w.homes[0]] as const] : [],
    );
    const unionAt = new Map(unionWalk.map((w) => [w.ts, w]));

    it.each(unionRows)("the %s union agrees with %s, word for word (%s)", (ts, _label, path) => {
      const { home, tag, words } = unionAt.get(ts)!;
      const src = RUST_SOURCES[path];
      const rust: { tag?: string; words: string[] } =
        "enum" in home
          ? enumWords(path, home.enum)
          : "consts" in home
            ? { words: home.consts.flatMap((c) => constWords(src, c, path)) }
            : { words: fnWords(src, home.fn, path) };
      // A tagged union is tagged on the same field, and a string union is not tagged at all —
      // a tagged enum's unit variant is `{ "kind": "a" }` on the wire, never `"a"`.
      expect(rust.tag, `the field \`${ts}\` is tagged on`).toBe(tag);
      // The tables' guard: a pass has to mean "both found words", never "both found nothing".
      expect(rust.words.length, `nothing read out of ${path}`).toBeGreaterThan(1);
      expect(new Set(words).size, `\`${ts}\` names a word twice`).toBe(words.length);
      expect([...words].sort()).toEqual([...new Set(rust.words)].sort());
    });

    /** `renamed` and `unmirrored`'s rot, for the same reason: an entry has to name a union. */
    it("keeps no stale entry on either list, and no name on both", () => {
      for (const name of Object.keys(unionHomes)) {
        expect(
          unionNames.has(name),
          `\`unionHomes\` names \`${name}\`, which is no union of ipc.ts`,
        ).toBe(true);
        expect(
          name in looseUnions,
          `\`${name}\` is on both \`unionHomes\` and \`looseUnions\``,
        ).toBe(false);
      }
      for (const [name, reason] of Object.entries(looseUnions)) {
        expect(
          unionNames.has(name),
          `\`looseUnions\` names \`${name}\`, which is no union of ipc.ts`,
        ).toBe(true);
        expect(reason.length, `\`looseUnions.${name}\` gives no reason`).toBeGreaterThan(10);
      }
    });
  });
});

/**
 * **The condition scale is a Rust↔TypeScript contract with no compiler behind it**, and it is
 * the same shape of seam as the sync event names above: `collection.rs` refuses a grade it does
 * not know *in words* (`valid_condition`), and `conditions.ts` is what fills every dropdown the
 * reader picks from. Nothing else in the build makes the two agree.
 *
 * The two ways it breaks are not symmetrical, and both are silent on this side:
 *
 * * a grade in `CONDITIONS` here that Rust does not know is a menu row that always fails, with
 *   the backend's sentence surfacing as a red line under a control that looked ordinary;
 * * a grade Rust accepts that this list omits is a stored row this app cannot label, filter or
 *   offer — which is exactly what an imported database or a synced device can hand it.
 *
 * So the crate is read for the list, the way `deck_played_keys` is read for its name above.
 * Compared as **sets**, because the two orders are allowed to differ and are not the same
 * question: Rust's is the order `COLLECTION_SORTS`' `CASE` ranks a column by, and this side's is
 * the order a dropdown offers.
 */
describe("the condition scale agrees with the crate that enforces it", () => {
  /** Not `toContain` on the source alone: a pass has to mean "the crate spells it", never
   *  "the crate was never read". */
  it("read collection.rs", () => {
    expect(collectionRs.length).toBeGreaterThan(1_000);
  });

  /** `[\s\S]` rather than the `s` flag, and a lazy body: the array fits on one line today and
   *  rustfmt is free to wrap it the day a seventh grade is added. */
  const rustList = (): string[] => {
    const m = /pub const CONDITIONS: \[&str; \d+\] = \[([\s\S]*?)\];/.exec(collectionRs);
    expect(
      m,
      "`collection.rs` no longer declares `CONDITIONS` in a shape this test can read",
    ).not.toBeNull();
    return [...(m as RegExpExecArray)[1].matchAll(/"([^"]+)"/g)].map((g) => g[1]);
  };

  it("offers exactly the grades the backend accepts", () => {
    expect([...rustList()].sort()).toEqual([...CONDITIONS].sort());
  });

  it("declares the same length on both sides", () => {
    // The `N` in Rust's `[&str; N]` is a third statement of the same fact and can rot on its
    // own. A *widened* array with a stale length does not compile; a narrowed one does not
    // either — but the pair only stays honest while something reads the number, and this is the
    // only thing that does.
    const m = /pub const CONDITIONS: \[&str; (\d+)\]/.exec(collectionRs);
    expect(m).not.toBeNull();
    expect(Number((m as RegExpExecArray)[1])).toBe(CONDITIONS.length);
  });

  it("records the same grade for a write that names none", () => {
    // What a write naming no grade stores, asked on both sides by unrelated code —
    // `valid_condition`'s `unwrap_or` there, `MENU_CONDITION` and the add popup's opening value
    // here. A disagreement draws one grade and stores another.
    const m = /pub const DEFAULT_CONDITION: &str = "([^"]+)";/.exec(collectionRs);
    expect(m, "`collection.rs` no longer declares `DEFAULT_CONDITION`").not.toBeNull();
    expect((m as RegExpExecArray)[1]).toBe(CONDITION_NOT_SET);
  });

  it("agrees on the sentinel's spelling", () => {
    // `CONDITION_NOT_SET` and `DEFAULT_CONDITION` hold one string and are not one idea: the
    // sentinel is *the grade meaning nobody said*, the default is *what an unnamed write
    // records*. Pinned separately so a later release that defaults to something else does not
    // silently take the sentinel with it.
    const m = /pub const CONDITION_NOT_SET: &str = "([^"]+)";/.exec(collectionRs);
    expect(m, "`collection.rs` no longer declares `CONDITION_NOT_SET`").not.toBeNull();
    expect((m as RegExpExecArray)[1]).toBe(CONDITION_NOT_SET);
    expect(CONDITIONS).toContain(CONDITION_NOT_SET);
  });
});

/**
 * **The barrel and its domains agree** (issue #557). `ipc` is the domains' commands objects spread
 * together, and a spread is quiet in both of the ways that matter: a method two domains both
 * name keeps whichever was spread last, and a domain file nobody spread is a set of wrappers no
 * page can reach. Neither is a type error. So both are held here, against the modules themselves
 * rather than their text.
 */
describe("the ipc domain split", () => {
  const modules = import.meta.glob<Record<string, unknown>>("./ipc/*.ts", { eager: true });

  it("puts every domain's commands in ipc, and no method in two domains", () => {
    const owner = new Map<string, string>();
    for (const [path, mod] of Object.entries(modules)) {
      for (const [name, value] of Object.entries(mod)) {
        if (!name.endsWith("Commands")) continue;
        for (const method of Object.keys(value as object)) {
          expect(owner.get(method), `${method} is in ${path} and ${owner.get(method)}`).toBe(
            undefined,
          );
          owner.set(method, path);
        }
      }
    }
    expect(Object.keys(ipc).sort()).toEqual([...owner.keys()].sort());
  });

  it("re-exports every domain's types from the barrel", () => {
    const domains = Object.keys(modules)
      .map((path) => path.replace(/^\.\/ipc\/(.*)\.ts$/, "$1"))
      .filter((name) => name !== "invoke");
    expect(domains.length).toBeGreaterThan(10);
    for (const name of domains) expect(ipcBarrel).toContain(`export type * from "./ipc/${name}";`);
  });
});
