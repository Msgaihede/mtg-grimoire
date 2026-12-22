import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { offerBulkUndo } from "@/features/card/useCardAdds";
import { plural } from "@/lib/counts";
import { ipc, type CollectionFolder, type FolderConflicts, type FolderRule } from "@/lib/ipc";
import { useCollectionValue } from "@/lib/useCollectionValue";
import { useMarketplace } from "@/lib/useMarketplace";
import { invalidateOwnedWrite, refreshCardSearches } from "@/lib/searchMarks";

/** Stable identity for "no folders yet" — a collection nobody has filed is the ordinary case, and
 *  the tree builder's `useMemo` does not see a new identity every render. */
const NONE: readonly CollectionFolder[] = [];

/** Stable identities for "no rule conflicts" — `NONE`'s reason, for the two readers of
 *  {@link useCollectionRuleConflicts} that memoise on them. */
const NO_CONFLICT_IDS: ReadonlySet<number> = new Set();
const NO_CONFLICT_FOLDERS: readonly FolderConflicts[] = [];

/**
 * Every folder there is, and nothing else — one query, no summary, no writes.
 *
 * **The card menu is why this is a hook of its own**, exactly as `useWishlistFolderList` is.
 * `Add to → Collection` offers the binder as a submenu, so `useCardMenuDeps` wants this list on
 * every surface that draws a card menu: the two search views, the collection, the tags page, the
 * deck editor and the card pane. Not one of them draws a folder card or a price subtotal, and
 * `collection_folder_summary` is a `GROUP BY` over `collection_entries` carrying a marketplace
 * price expression — real work, computed on each of those mounts and thrown away. The summary is
 * **opt-in** because the list has several times as many readers as it does.
 *
 * **A split rather than a second `useQuery`, and that is the whole point of the shape.** The key
 * and its `queryFn` are written once, here; two hooks want the same rows and TanStack serves both
 * from one cache entry, so the collection page — which mounts both, through its folder cards and
 * through the card menu on its own rows — still asks the backend for the list exactly once.
 */
export function useCollectionFolderList({ enabled = true }: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: ["collection", "folders"],
    queryFn: () => ipc.collectionFolderList(),
    // Off for a reader who only sometimes needs the folders — the Price movers widget reads them
    // only once its reader narrows it to chosen folders. `useWishlistFolderList`'s switch.
    enabled,
  });

  return {
    query,
    /** Every folder, flat. Empty until the first answer — a collection that files nothing and one
     *  that has not loaded are told apart by `query.isPending`, not by this. */
    folders: query.data ?? NONE,
  };
}

/**
 * A new folder — at the root with `parentId: null`, or inside another one — on
 * {@link useCollectionFolders}' settle (`invalidateOwnedWrite`, on success and on error).
 *
 * **A hook of its own for {@link useCollectionFolderList}'s reason**: the Scanner's folder pickers
 * make a folder where the tray's destination is chosen (issue #1357), and they draw no folder
 * card — mounting the whole cabinet for this one write would ask the summary's `GROUP BY` for
 * nothing. The cabinet composes this rather than repeating it, so the write and its settle are
 * spelled once.
 */
export function useCreateCollectionFolder() {
  const queryClient = useQueryClient();
  const invalidate = () => invalidateOwnedWrite(queryClient);
  return useMutation({
    mutationFn: ({ parentId, name }: { parentId: number | null; name: string }) =>
      ipc.collectionFolderCreate(parentId, name),
    onSuccess: invalidate,
    onError: invalidate,
  });
}

/**
 * The collection's filing cabinet: every folder there is, the five writes that shape them, and the
 * per-folder summary a folder card is drawn from.
 *
 * **The folder list itself comes from {@link useCollectionFolderList}**, which this composes
 * rather than repeats — see there for why the summary below is something a caller opts into.
 *
 * **Flat rows, and the tree is the reader's to build from `parentId`** — `collection_folders` has
 * no notion of depth and the command takes no entry id, because a folder belongs to no entry: it
 * files them. So there is one query here for the whole app rather than one per row, and no
 * argument to this hook at all.
 *
 * **Both keys sit under `["collection"]`** — `["collection", "folders"]` and
 * `["collection", "folderSummary", marketplace.id]`. That is not tidiness. Every collection write
 * in this app already fires `invalidateQueries({ queryKey: ["collection"] })`, so a folder card's
 * copy count and subtotal stay honest when a stepper two views away moves a quantity. And a folder
 * **delete** re-files the cards inside it — `collection_folders.delete_folder` walks the sub-tree
 * by hand and the `ON DELETE SET NULL` behind it is only the backstop — so the rows surface at the
 * root, and a hook that refreshed only its own folder list would leave the table drawing cards in
 * a folder that no longer exists.
 */
export function useCollectionFolders() {
  const queryClient = useQueryClient();
  const { marketplace } = useMarketplace();
  const { minimum } = useCollectionValue();

  const { query, folders } = useCollectionFolderList();

  /**
   * The numbers a folder card is drawn from, one row per folder that has anything in it.
   *
   * **Keyed on the marketplace, not just on `["collection", "folderSummary"]`** — two
   * marketplaces are two answers to the same question, exactly as every other price-bearing query
   * in this app carries the marketplace in its key (`useMarketplace`'s own doc comment): Card
   * Kingdom's and Mana Pool's prices live in `marketplace_prices` rather than `cards.prices`, so
   * neither marketplace's folder cards may be served from the other's cached page.
   */
  const summaryQuery = useQuery({
    queryKey: [
      "collection",
      "folderSummary",
      marketplace.id,
      ...(minimum === undefined ? [] : [minimum]),
    ],
    queryFn: () => ipc.collectionFolderSummary(marketplace.id, minimum),
  });

  /**
   * `summaryQuery.data`, indexed by folder id — a caller draws the tree one node at a time and
   * looks a folder's numbers up rather than scanning the whole list per node.
   *
   * **Direct per folder, never recursive, and an empty folder is not in here at all.**
   * `collection_folder_summary` is a `GROUP BY` over `collection_entries`, so a folder holding
   * nothing emits no row — which is why the *list* is the census and this is a lookup layered onto
   * it. A page that built its tree from this map would have no node for exactly the drawer whose
   * whole job on screen is to be empty.
   */
  const summary = useMemo(
    () => new Map((summaryQuery.data ?? []).map((s) => [s.folderId, s])),
    [summaryQuery.data],
  );

  /**
   * The whole `["collection"]` root, on success **and** on error — `useWishlistFolders`' rule, on
   * the definition rather than on a call site.
   *
   * A refusal here is a busy database, a folder another surface has already deleted, or one of
   * the cabinet's **six** refusals in words; the middle one must not leave a tree drawing a node
   * that is gone. Five are `FOLDER_GONE`, `FOLDER_CYCLE`, `FOLDER_NOT_YOURS`, `FOLDER_IS_LOCKED`
   * and `FOLDER_HOLDS_LOCKED` — which are the ones these five writes can raise — plus
   * `ENTRY_IN_A_DECK`, which belongs to `set_entry_folder` and reaches
   * {@link useSetCollectionFolder} below rather than this hook. That last one is the odd one out:
   * the other five are about a **folder**, and
   * it is about the **row** being filed, refusing to let a copy walk out of a deck's group by
   * hand.
   *
   * Nothing outside `["collection"]` moves **for a quantity's sake** — none of these five writes
   * changes one, so no wish's `ownedQuantity` moves and no *unscoped* search row's owned badge
   * can be different afterwards. What does move is every count that reads the **effective lock**,
   * and there are two roots of those now.
   *
   * **`["cards", "search"]` joined on 2026-09-03 with issue #349.** The deck builder's card
   * search counts *what a deck can use* (`SearchRequest.availableForDeck`), and that answer reads
   * the effective lock — so `setLocked`, and a `move` that carries a subtree under a locked
   * parent, do move a badge.
   *
   * **`["decks"]` joined on 2026-09-09 with
   * [issue #435](https://github.com/Msgaihede/mtg-grimoire/issues/435), and the sentence it
   * replaces was flatly false.** This paragraph read *nor any deck's owned count, which since
   * schema v25 is the sum over that deck's own group: all five writes are fenced to `user`
   * folders, so none can reach a deck's group* — and the fence is still real while the conclusion
   * no longer follows. A **theory** row's `DeckCard.ownedQuantity` is not the deck's own
   * group any more; it is `Availability::ForDeck`, the very pool the card search above counts by,
   * effective lock and all. So a lock, or a move that carries a subtree under a locked parent,
   * changes what every plan in the gallery reads as owned — `DeckLedger`'s `Owned` term and
   * `DeckStats`' `N of M missing` band on the Theory tab, and `["decks", "detail", id]` is where
   * they come from. **A live row is unaffected and always was**, which is why this is one root
   * added rather than the old sentence merely deleted.
   *
   * `lib/query.ts` sets `staleTime: 30_000`, so the failure this closes is a **stale number**
   * rather than an error: the plan would go on quoting the shortfall it had before the drawer was
   * locked, for as long as the reader stayed on the page, and nothing on screen would say so.
   *
   * **All five fire all three rather than the ones that need them**, deliberately: splitting the
   * helper would put the decision at five call sites where most of them are "no", and a rename
   * that invalidates a root nothing is observing costs nothing at all — the reader is on the
   * collection page, where neither a card search nor a deck editor is mounted.
   *
   * **`["wishlist"]` is the fourth root, since 2026-10-20** (issue #1168), and with it the set is
   * exactly `OWNED_WRITE_KEYS`, so it is fired through `invalidateOwnedWrite` rather than spelled
   * here. A wish row's `ownedPlaces` names the folder each owned copy sits in and whether that
   * folder is `held` — a deck's group, or locked by its own flag or an ancestor's — so a lock, a
   * move under a locked parent or a delete that re-files a sub-tree turns a wall's `Own` chip into
   * `In use` or back without moving a single quantity, and a wishlist wall a navigation away went
   * on drawing the old chip for up to the 30 s `staleTime`.
   */
  const invalidate = () => invalidateOwnedWrite(queryClient);
  const writes = { onSuccess: invalidate, onError: invalidate };

  /** A new folder — at the root with `parentId: null`, or inside another one. */
  const create = useCreateCollectionFolder();

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      ipc.collectionFolderRename(id, name),
    ...writes,
  });

  /**
   * Re-parent a folder; `parentId: null` moves it back to the root.
   *
   * A move into itself or into one of its own descendants is refused by the backend, and that
   * guard is not cosmetic: `collection_folders.parent_id` is `ON DELETE CASCADE` **on itself**, so
   * a cycle is a graph SQLite's recursive cascade would walk forever the day the folder is
   * deleted. The picker still greys the illegal destinations — the refusal is a fence, not the
   * affordance.
   */
  const move = useMutation({
    mutationFn: ({ id, parentId }: { id: number; parentId: number | null }) =>
      ipc.collectionFolderMove(id, parentId),
    ...writes,
  });

  /**
   * **`["collection", "folders"]` alone — the one write on this page that does not take a root** —
   * and the narrowing is the point rather than an oversight, because the comments either side of
   * it are arguments for the two biggest settle sets in the app.
   *
   * `invalidate` above takes the whole `["collection"]` root because the other five writes reach
   * **entries**: a delete re-files the sub-tree by hand, so copies surface at the root and the
   * table, both folder subtotals and the header are all suddenly wrong; a lock changes which rows
   * the list itself answers with. It takes `["decks"]` too since 2026-09-09 (issue #435), because
   * a theory row's owned count reads the effective lock. And
   * {@link useSetCollectionFolder} adds `["decks"]` for a second reason of its own, because since
   * schema v25 a deck owns exactly the copies filed in its own group and filing a copy is how one
   * enters or leaves.
   *
   * **A reorder is neither of those.** It writes `collection_folders.sort_order` and
   * `collection_folders.parent_id`; it moves no `collection_entries.folder_id`, so no quantity, no
   * membership and no folder's contents change. Every number counted from entries is therefore
   * still true — `["collection", "list", …]`, `["collection", "summary", …]`, and
   * `["collection", "folderSummary", marketplace]`, which is a `GROUP BY` over every entry
   * carrying a price expression and is the most expensive query on the page to throw away for
   * nothing.
   *
   * ⚠️ **`["decks"]` and `["cards", "search"]` are absent here on a narrower argument than the
   * one above, and the gap is written down rather than closed.** A reorder writes `parent_id` as
   * well as `sort_order`, so a level placed under a **locked** parent moves the *effective* lock
   * — which is exactly what {@link useCollectionFolders}' `invalidate` fires those two roots for.
   * Neither root has ever been settled here: `["cards", "search"]` was not added when the search
   * began reading the effective lock (2026-09-03, issue #349) and `["decks"]` was not added when
   * a theory row began to (2026-09-09, issue #435). Both are the *same* omission and both are out
   * of scope for the change that noticed the second; whoever closes it should close it once, for
   * the re-parent arm, and say in this comment that a plain same-level placement still settles
   * narrowly. `["wishlist"]` (issue #1168, a wish's `held` places) is the third member of the
   * same omission and belongs in that one change.
   *
   * **The re-parent half is what tempts a wider set, and it is answered by the same key.** A
   * folder card's recursive total is summed by the *tree builder*, in TypeScript, over these flat
   * rows — so a folder that moved to a different branch changes which subtree its (unchanged)
   * numbers roll up into, and re-reading the list is precisely what recomputes that. The summary
   * map is keyed by folder id and is untouched by where the folder sits.
   *
   * **And `["collection", "ruleConflicts"]`, the one entry-counted read a re-parent does move**
   * (issue #1570). A folder's rules inherit on read — a subfolder is judged by its own and every
   * ancestor's (`collection_folders::set_folder_rules`) — so a folder dragged into, or out of, a
   * folder with rules changes which copies break one without a single entry moving. Without it the
   * badge counts and the wall's red outlines stayed as they were until something else re-read them,
   * and a badge could open an empty "breaks rules" wall. A same-level placement re-reads it for
   * nothing; one conflicts read is cheap beside the folder summary this comment exists to spare.
   *
   * On error as well as on success, `writes`' rule: a refusal is a busy database, a cycle, or an
   * id in `ids` another surface has already deleted — and the last must not leave a tree drawing a
   * node that is gone.
   */
  const settleOrder = () => {
    void queryClient.invalidateQueries({ queryKey: ["collection", "folders"] });
    void queryClient.invalidateQueries({ queryKey: ["collection", "ruleConflicts"] });
  };

  /**
   * Place a whole level: `ids` is **every** child of `parentId`, in the order they are to sit in.
   *
   * `sortOrder` is written from position and `parentId` from the argument, in one transaction — so
   * one gesture both re-parents and places, and a reader never sees half of it. Sending only the
   * folder that moved is the mistake the name invites; see `ipc.collectionFolderReorder`.
   */
  const reorder = useMutation({
    mutationFn: ({ parentId, ids }: { parentId: number | null; ids: number[] }) =>
      ipc.collectionFolderReorder(parentId, ids),
    onSuccess: settleOrder,
    onError: settleOrder,
  });

  /**
   * Delete a folder. Named `remove` for `useDecks`' reason — `delete` is a reserved word.
   *
   * **Its cards are not deleted**, and a confirmation must say so: they surface at the root, filed
   * nowhere and otherwise exactly as they were — with their condition, their purchase price and
   * their acquisition story. Its **sub-folders are**, by cascade. An id that resolves to nothing is
   * a success: the caller wanted that folder gone.
   */
  const remove = useMutation({
    mutationFn: (id: number) => ipc.collectionFolderDelete(id),
    ...writes,
  });

  /**
   * Set a folder aside, or bring it back — `collection_folder_set_locked`, writing the folder's
   * **own** flag. The lock inherits down the tree, so what the reader sees afterwards is
   * `lockedFolderIds` over the re-read list and never this one row.
   *
   * **On `writes`, not on {@link settleOrder}, and the difference is the whole reason this is
   * commented at all.** A reorder settles narrowly because it moves no
   * `collection_entries.folder_id` and therefore changes no number counted from entries. A lock
   * moves none either — and it is still the opposite case, because it changes what the page
   * *says* about rows that have not moved: every copy in that drawer gains a lock on its tile's
   * caption and in its Folder cell, and the folder card above them gains its badge.
   *
   * **It used to change which rows came back at all, and the correction is worth keeping.**
   * Until 2026-09-09 the collection page asked its list with `excludeLocked: true`, so locking a
   * drawer took its copies out of the table *and* out of the header's totals — which is exactly
   * what [#436](https://github.com/Msgaihede/mtg-grimoire/issues/436) reported as a bug: a
   * set-aside card is still a card the reader owns. The settle is unchanged by that, and the
   * reason it is unchanged is the point — a stale mark is as wrong as a stale row. Every query
   * this touches lives under `["collection"]`, including
   * `["collection", "folderSummary", marketplace]`, and a settle that named only
   * `["collection", "folders"]` would leave the table drawing unmarked copies until something
   * else happened to invalidate it. `lib/query.ts` sets `staleTime: 30_000`, so a mounted
   * observer that is merely stale never refetches on its own.
   *
   * **`["decks"]` is in the set since 2026-09-09, and this is the write that put it there**
   * ([issue #435](https://github.com/Msgaihede/mtg-grimoire/issues/435)). It used to stay out on
   * `reorder`'s reason — *a deck owns exactly the copies filed in its own group since schema v25,
   * a lock is fenced to the reader's own folders, and §1 of the design is explicit that locking
   * cannot move a deck's owned or missing figures in either direction* — every clause of which is
   * still true of a **live** row and none of which survives on a **theory** one. A plan's owned
   * count is `Availability::ForDeck` now, which reads the *effective* lock, so setting a drawer
   * aside is the one folder write a reader can make that changes what a deck they are not looking
   * at says it owns.
   * `["cards", "search"]` is the root that never stayed out, and this is the write it was added
   * for: the deck builder's card search counts what a deck can use and reads the same effective
   * lock, so setting a drawer aside changes an `×N` a reader may be one navigation away from. The
   * two roots are one fact with two readers, which is why they move together.
   *
   * On error as well as on success: a refusal is a busy database, a folder another surface has
   * already deleted, or one of the app's own that this write refuses in words — and the middle
   * one must not leave a tree drawing a node that is gone.
   */
  const setLocked = useMutation({
    mutationFn: ({ id, locked }: { id: number; locked: boolean }) =>
      ipc.collectionFolderSetLocked(id, locked),
    ...writes,
  });

  /**
   * Replace a folder's own rules (issue #980) — the whole list; `[]` clears them.
   *
   * On `writes`, the whole `["collection"]` root, because a rule changes no row and yet changes
   * what the page says about rows: `["collection", "ruleConflicts", marketplace]` is under that
   * root, so the wall's red outlines and the folder badges' counts follow the edit. The other
   * two roots are spent for nothing here and that is `writes`' own rule — one helper, not a
   * decision per call site.
   */
  const setRules = useMutation({
    mutationFn: ({ id, rules }: { id: number; rules: FolderRule[] }) =>
      ipc.collectionFolderSetRules(id, rules),
    ...writes,
  });

  return {
    // Both passed straight through, so this hook's public surface is exactly what it would have
    // been without the split: the page reads `query` and `folders` off this object and must not
    // have to know that the card menu shares the list with it.
    query,
    folders,
    summary,
    summaryQuery,
    create,
    rename,
    move,
    reorder,
    remove,
    setLocked,
    setRules,
  };
}

/**
 * Which collection entries break their folder's rules, and how many each folder holds (issue
 * #980, spec §4).
 *
 * **Keyed on the marketplace** for the folder summary's reason: a price rule is judged at the
 * page's marketplace, so two marketplaces are two answers. **Under `["collection"]`**, so every
 * collection write that already settles that root — a quantity, a move, a delete, a rule edit —
 * refreshes the outlines without knowing they exist.
 *
 * `enabled` for a surface that draws no outlines until the reader asks; off, it answers the empty
 * identities below rather than `undefined`.
 */
export function useCollectionRuleConflicts({ enabled = true }: { enabled?: boolean } = {}) {
  const { marketplace } = useMarketplace();
  const query = useQuery({
    queryKey: ["collection", "ruleConflicts", marketplace.id],
    queryFn: () => ipc.collectionRuleConflicts(marketplace.id),
    enabled,
  });
  const ids = useMemo<ReadonlySet<number>>(
    () => (query.data ? new Set(query.data.ids) : NO_CONFLICT_IDS),
    [query.data],
  );
  return {
    query,
    /** Every conflicting `collection_entries.id` — what the wall outlines. */
    ids,
    /** Per folder, counted in that folder alone; `subtreeConflicts` sums a sub-tree. */
    folders: query.data?.folders ?? NO_CONFLICT_FOLDERS,
  };
}

/** The whole of what a folder tree consumes, named so the view and the hook agree. */
export type CollectionFolders = ReturnType<typeof useCollectionFolders>;

/**
 * What a caller does about a refusal, which is the only thing the two callers of
 * {@link useSetCollectionFolder} do differently.
 */
export interface SetCollectionFolderHandlers {
  /** Before the write. Both callers use it to clear whatever the last refusal left on screen. */
  onMutate?: () => void;
  /** The refusal, for a surface to draw. The invalidation is not this hook's caller's business
   *  and happens either way. */
  onError?: (error: unknown) => void;
}

/**
 * Filing one copy — `collection_set_folder` — and **the only mutation in the app that does it**.
 *
 * There were two for a while, the drag's and the card menu's, with different settle sets and a
 * comment on the page claiming there was one. Two implementations of one write disagree the first
 * time either changes, and these already had: the menu's took `["decks"]` and the drag's did not,
 * so the same gesture left a deck's owned count stale or fresh depending on which hand made it.
 * Since schema v25 that half is not optional — filing a copy is *how* a card enters or leaves a
 * deck, so a settle set without `["decks"]` is an editor still drawing cards it no longer holds.
 * The hook is the settle set plus the two hooks a surface needs to draw its own refusal, and
 * nothing else.
 *
 * **Not optimistic, deliberately, and the wishlist is why this is written down rather than merely
 * done.** That page shipped a `setFolder` that removed the row optimistically from every cached
 * list page and then invalidated only the summary and the card search — so **nothing ever put it
 * back where it went**. The folder card read `1 wish` while the folder's own contents read
 * `Nothing filed here yet`, with the row in the database the whole time; it reproduced on all
 * three routes and cleared only on reload.
 *
 * Every optimistic answer to "which list does this row belong to now" is a guess a surface is not
 * entitled to make:
 *
 * * Taking the row off the level is the guess that shipped, and it is wrong in both directions —
 *   out to the root as well as in.
 * * Putting the row in is the other guess, and it is worse: the destination list is sorted and
 *   paged by the backend, so an insert has to invent both the position and the page and then be
 *   undone whenever the answer disagrees.
 * * And **a merge answers a different id than the one asked about** — filing a copy into a drawer
 *   that already holds the same eleven-column grain sums the quantities into the *destination* row
 *   and deletes the source (`collection_folders::refile_entry`) — so there is not always a row
 *   left to patch at all.
 *
 * So the answer is a re-read, both ways. A folder move is one deliberate press rather than a
 * held-down stepper, so there is no second press racing the first — which is the whole reason the
 * collection table's quantity stepper *is* optimistic.
 */
export function useSetCollectionFolder({ onMutate, onError }: SetCollectionFolderHandlers = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ entryId, folderId }: { entryId: number; folderId: number | null }) =>
      ipc.collectionSetFolder(entryId, folderId),
    onMutate: () => {
      onMutate?.();
    },
    onError: (error) => onError?.(error),
    // **On success and on failure both**, and one handler because there is one behaviour: a
    // refusal leaves the list exactly as unknown as a success does, since a refused move is
    // almost always a row another surface has already moved or deleted.
    onSettled: () => settleFiling(queryClient),
  });
}

/**
 * Filing **part** of a stack — `collection_move_copies`, the card menu's `Move 1 to` (issue #1796).
 *
 * {@link useSetCollectionFolder}'s settle set for its reasons, and not optimistic for them either:
 * the copies that leave land on a row the page has no id for until it asks again.
 */
export function useMoveCollectionCopies({ onMutate, onError }: SetCollectionFolderHandlers = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      entryId,
      quantity,
      folderId,
    }: {
      entryId: number;
      quantity: number;
      folderId: number | null;
    }) => ipc.collectionMoveCopies(entryId, quantity, folderId),
    onMutate: () => {
      onMutate?.();
    },
    onError: (error) => onError?.(error),
    onSettled: () => settleFiling(queryClient),
  });
}

/**
 * What a filing owes the cache, success or refusal — {@link useSetCollectionFolder}'s settle set,
 * written once so {@link useSetCollectionFolderMany} cannot drift from it. The two are one write
 * at two grains, and the history above is of exactly that drift happening between two copies.
 */
function settleFiling(queryClient: QueryClient): void {
  // **The whole `["collection"]` root, which is the list as well as everything counted from
  // it** — the level being left, the level being joined, both folder subtotals and the
  // header. `invalidateQueries` matches by key *prefix*, so this reaches
  // `["collection", "list", …]` itself and refetches it because it is mounted; a settle that
  // named only the summary and the folder keys is precisely the wishlist bug above. And
  // marking it stale would not be enough on its own: `lib/query.ts` sets `staleTime: 30_000`,
  // so a mounted observer that is merely stale never refetches.
  void queryClient.invalidateQueries({ queryKey: ["collection"] });
  // **And every deck, which is the half the drag's own mutation was missing.** A move changes
  // no quantity, so no wish's `ownedQuantity` and no *unscoped* search row's owned badge can
  // be different afterwards — but since schema v25 a deck owns exactly the copies filed in its
  // own group, and this is the write that files copies.
  //
  // **Both ends are fenced now, which is newer than the sentence that stood here** (it read
  // *"only the destination of this write is fenced … The source is not"*).
  // `set_entry_folder` refuses a `deck` or `removed` **destination** (`FOLDER_NOT_YOURS`) and,
  // since fan-in, a row whose **source** is a `deck` folder (`ENTRY_IN_A_DECK` — a sibling
  // sentence rather than a reuse: that one is about the folder, this one about the row). So
  // the case this key was added for — a copy dragged out of a group, leaving the deck listing
  // a card whose copies have walked off — is a refusal rather than a silent loss of custody.
  // **The key stays, and deliberately**: a refusal settles here too, and what the fences
  // protect is an invariant rather than this callback, so the day one of them is relaxed the
  // editor must not be the last thing to hear about it. `refile_entry` underneath carries no
  // fence at all, which is exactly what lets `collection_alloc`'s two writes and
  // `delete_deck` file into those folders.
  void queryClient.invalidateQueries({ queryKey: ["decks"] });
  // **And the card search, since 2026-09-03** (issue #349). The deck builder's card search
  // counts *what a deck can use*, which is a fact about where each copy is filed — so this
  // write, whose whole job is to change that, moves an `×N` even though it moves no quantity.
  // A copy dragged into a locked drawer is the plainest case: nothing was gained or lost and
  // every deck's badge for that card is one lower.
  void refreshCardSearches(queryClient);
  // **And the wishlist, since 2026-10-20** (issue #1168) — the same drawer, read by a wish. A
  // wish row's `ownedPlaces` breaks its owned copies down by folder and marks the ones in a
  // deck's group or a locked folder `held`, which the wall draws as `In use` rather than `Own`.
  // No `ownedQuantity` moves, so the sentence at the top of the decks paragraph still holds;
  // where the copies sit is what changed, and that is this row's whole reading. The four roots
  // are `OWNED_WRITE_KEYS`, but spelled out here so each keeps the paragraph that says why.
  void queryClient.invalidateQueries({ queryKey: ["wishlist"] });
}

/** What {@link useSetCollectionFolderMany} files: the entries, the drawer, and the drawer's name
 *  for the undo notice's sentence. */
export interface FileManyInput {
  entryIds: readonly number[];
  /** `null` is the root of the collection — a destination, never an omission. */
  folderId: number | null;
  /**
   * What the destination is called, for `Moved 5 cards to Trade binder.` — the caller's word,
   * because both callers already hold the folder list and the root's name is a surface's to say
   * (the page's `ROOT_LABEL`, the breadcrumb's first segment).
   */
  destination: string;
  /** `false` for half of a mixed press — `AddManyInput.undoable`'s rule (`useCardAdds.ts`): no
   *  offer, and the scope's older one taken down. */
  undoable?: boolean;
}

/** `Moved 5 cards to Trade binder.` — counted in **entries**, the unit the menu row counts in. */
export function movedLabel(entries: number, destination: string): string {
  return `Moved ${plural(entries, "card")} to ${destination}.`;
}

/**
 * Filing several entries in **one** write — `collection_set_folder_many`, issue #555.
 *
 * {@link useSetCollectionFolder}'s merge rule per entry, in one transaction with one activity row,
 * where a `Move to` over several used to be one `collection_set_folder` per id: N transactions, N
 * feed lines, and a refusal part-way left the press half filed. **Any refusal rolls the whole press
 * back**, so the settle set is the single write's, success or refusal, for its reasons.
 *
 * **The undo offer is made here rather than at each caller**, because both callers — the page's
 * copy picker and the card menu's `moveCopies` — are this write, and an offer one of them forgot
 * would be a bulk move that could not be taken back from exactly one door. `offerUndo` is a no-op
 * for a `null` ticket, which is what a press that changed nothing answers.
 *
 * Not optimistic, for the single write's three reasons — a merge answers ids other than the ones
 * sent, which is the whole of why `BulkMoveOutcome.changes` exists.
 */
export function useSetCollectionFolderMany({
  onMutate,
  onError,
}: SetCollectionFolderHandlers = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ entryIds, folderId }: FileManyInput) =>
      ipc.collectionSetFolderMany(entryIds, folderId),
    onMutate: () => {
      onMutate?.();
    },
    onError: (error) => onError?.(error),
    onSuccess: (outcome, { entryIds, destination, undoable }) => {
      offerBulkUndo(
        "collection",
        undoable,
        outcome.undoId,
        movedLabel(outcome.changes.length || entryIds.length, destination),
      );
    },
    onSettled: () => settleFiling(queryClient),
  });
}
