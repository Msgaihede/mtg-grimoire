# packages/ui/features/decks — the deck builder

TypeScript owns deck validation, category management, view presentation, and editing interactions. Rust supplies facts via `DeckCardRow` (legalities, color identity, P/T, game changers) and executes database transactions.

Detailed storage architectures, live measurements, and visual findings are in reference docs:

- Architecture, validation, notes TDZ, and to-do autosave: [deck-builder.md](../../../../docs/reference/deck-builder.md)
- Storage, tables, and undo: [decks-storage.md](../../../../docs/reference/decks-storage.md)
- Live WebView verification and interaction findings: [decks-live-findings.md](../../../../docs/reference/decks-live-findings.md)
- Commander bracket rules and calculations: [commander-brackets.md](../../../../docs/reference/commander-brackets.md)
- Deck builder layout and visual design: [frontend-design.md](../../../../docs/reference/frontend-design.md)

For global repo workflow, style, and testing conventions, refer to:

- [Workflow & Commits](../../../../docs/agent/WORKFLOW.md)
- [Code Style](../../../../docs/agent/CODE_STYLE.md)
- [Verification Guide](../../../../docs/agent/RUNNING_AND_VERIFYING.md)

---

## 1. The Validation Layer (`validation/`)

Pure TypeScript engine analyzing deck rules:

- **Core modules**:
  - `engine.ts`: Evaluates deck size, copy limits, format legality, and restricted semantics (`max_one`, `banned_as_commander`).
  - Two validation entry points:
    - `validateDeck`: Evaluates the whole deck (deck size floors/ceilings, copy limits, overall legality).
    - `validateForMarks`: Evaluates individual cards rendered in views to render rule-break marks on card tiles. Inactive piles are evaluated for mark warnings but excluded from deck totals.
    - Both return `[]` when `spec.validates` is false — the `unspecified` format (corpus schema 7), for decks whose format nobody has chosen yet (the ManaBox import). Read the cell, never the key; surfaces say **Not checked**, never "No issues".
  - `singleton.ts`: Evaluates exceptions derived from oracle text rules (e.g. Relentless Rats, Seven Dwarves), never static card name lists.
  - `commanders.ts` & `companions.ts`: Enforces eligibility, partner combinations (Partner, Friends Forever, Choose a Background), color identity rules, and companion deck constraints.
  - `bracket.ts` (`estimateBracket`): Advisory Commander power floor calculation (2–5, the December 2026 limits). Returns `BASE_FLOOR = 2` where nothing fires; never 1 (bracket 2's card limits plus an intent). Does not invalidate decks. **Brackets are drawn by number, never by name** (the owner's call, issue #1800) — that covers Spellbook's names for its tags too.
- **The core holds a Rust port of this folder, `stats/`'s arithmetic, `deckBuckets.ts`, `openingHand.ts` and the parts of `lib/mana.ts` they read** (`crates/grimoire-core/src/deck_rules/`, `deck_stats/`), for hosts with no window. **A change to any of them regenerates its golden and is ported in the same commit**: the suites in `../golden/` write `../__golden__/*.json` from the TypeScript (`pnpm exec vitest run --project ui <suite> -u`, flag after the path) and the Rust reproduces them; a red Rust suite after a TypeScript change is the port owing the change, never a golden to edit. See [deck-builder.md](../../../../docs/reference/deck-builder.md#the-cores-port-held-to-this-by-goldens-2026-11-25).

---

## 2. Category Model & Pile Architecture

- **Category structure**: Categories (`deck_categories`) own user-defined names, ordering, and active flags. Piles belong to one of five fixed kinds (`main | side | commander | companion | maybe`).
- **List isolation (Theory vs. Actual)**:
  - Piles belong strictly to one list variant (`variant = 'live'` or `'theory'`). Categories and cards never cross lists implicitly.
  - Moving cards across lists (`Add to actual` / `Add to theory`) uses `deck_meta::counterpart_in` to locate or synthesize matching category counterparts in the target list.
- **Active state (`is_active`)**: Inactive piles (`is_active = 0`) are excluded from deck count totals, format validation, shortfall checks, and cardboard allocations. Never branch on `kind === 'maybe'`.
- **Category origin**: Stored as `'user'` (user-created) or `'auto'` (system-filed). Governs whether empty piles render in views (`drawsWhenEmpty`).

---

## 3. The Three Deck Kinds

Normalized via `deckKind.ts` (`regular`, `theory`, `virtual`):

- **Regular decks (`false, false`)**: Single live list tracking owned physical cardboard.
- **Theory decks (`true, false`)**: Dual-list structure pairing an Actual cardboard list with a Theory planning list.
- **Virtual decks (`false, true`)**: Decks tracked without physical cardboard allocation (proxies, MTGO/Arena lists).
- **Collection tracking boundary**:
  - Checked via `tracksCollection(deck)`. Required prop across deck components.
  - Virtual decks hide shortfall indicators, collection shortfall buttons, `Owned` columns in tables, and `Collection ▸` card actions.
  - Changing deck kinds always updates both flags simultaneously via `deckKindPatch`.
  - **A switch to Virtual is reversible, cardboard included** (issue #1768): the copies it files into `Recently removed` are recorded (`deck_parked_copies`, user schema v70) and the switch back out of Virtual — or its Ctrl+Z — takes every one still waiting there back into the deck. No confirmation prompt guards the kind group; the hint says the way back.
- **Draft decks (Draft & Packs, 2026-10-29)**: a virtual `limited` deck a draft made, its row's `draft` flag (`DeckRow.draft`, user schema v69) set until saved — `deck_list` never answers it. It opens only in Draft & Packs' editor, `DeckEditor host="draft"` (`App.tsx`, the store's `draftDeckId`): a one-crumb `Draft & Packs ›` trail (`DeckEditorHeader`'s `hostCrumb`), and the crumb and Escape go back to the Draft page. `draft` is `row.draft` once the row is in, the host's answer before. The flag mounts no `DeckSearchPanel` (neither tab), no Quick Add (toolbar or undocked bar — `DeckHeaderBar`'s `onQuickAdd: null`), no Share, no goldfish, strips `Add to ▸ Collection/Wishlist` from the card menu (`withoutCollectionAdds`), locks the kind in Deck settings (`kindLocked`), and draws `features/draft/deck/DraftDeckBar` (basics, Save, Export, Discard) in the notices slot. The collection surfaces are already gone by `tracksCollection`.

---

## 4. Deck Writes & State Lifecycle

- **Architecture separation**:
  - `useDeckCore.ts`: Core TanStack queries and mutations operating independently of UI state or store singletons (reused by mobile/web light app).
  - `useDeck.ts`: Desktop host wrapper managing modal anchors and card selection continuity.
- **Write safety & atomic transactions**:
  - All deck modifications route through transactional backend functions wrapped in `state::with_write`.
  - Deck updates trigger per-deck undo journaling (`deck_undo`), allowing scoped rollback via `Ctrl+Z`.
  - Batch modifications (imports, bulk category operations) execute in single transactions rather than per-line loops.
  - **A gesture over more than one card is one `deck_apply`** (issue #1164): a drop of a picked set, Delete over one, the card menu's plural rows (`Category for N`, `Label N`, `Remove N`, `Add N to theory/actual`), `More labels…` over a set, and the quick category's filing. `useDeckCore`'s `applyEdits` takes the editor's own requests (`DeckEdit`: add, Auto refile, move, remove, set label, add to the other list), plans them on the single writes' rules (`planAdds`/`fileAdd`, `autoCategoryFor`; one default-pile read, one tag read) and sends one batch: one transaction, one undo step, one `["decks"]` re-read, a refusal per op. `useDeckDrops`' `editBatch` is the editor's door to it (busy indicator, follow-ups, the banner's `lastBatch`). **A gesture over one card keeps its single mutation** (optimistic patch, `useStepSettle`, `useLatestPress`) — never route a single press through the batch. An `addToOtherList` edit writes the other list and cannot share a batch with this list's edits.
  - Card mutations support adding, removing, updating counts, moving piles, swapping printings, splitting part of a row onto another printing (`deck_split_printing`, issue #934 — one write, never a quantity step plus an add), and tagging labels (`deck_labels`).

---

## 5. Views, Controls, & Interaction

- **Four primary views**:
  - `Stacks`: Visual vertical card stacks with hover expansion and pushdown offsets (cards move down without increasing container height).
  - `Grid`: Card face tiles arranged in responsive category columns.
  - `Table`: Virtualized tabular view with roving tab indices.
  - `Text`: Compact line-oriented decklist view.
- **Zoom & geometry**: Deck views scale geometry independently via Ctrl+wheel; zoom values persist per view in `app_meta` (`useCardZoomPersistence`).
- **Multi-selection & drag**: `Ctrl/Cmd` toggles, `Shift` selects ranges (`useCardSelection`). Multi-card dragging moves all selected cards into the destination pile as **one write** (issue #1164): `applyDrops` (`useDeckDrops.ts`) sends a drop of two or more cards — adds and moves mixed, in the drop's order — as one `deck_apply`, so an N-card move is one transaction and **one** press of Ctrl+Z (the step is keyed to the batch's last history row and counts the rows it covers — `DeckUndoState.undoCovers` — so the undo label reads `Undo — Moved 50 cards`, `auditText`'s `stepSentence`). A refused op is rolled back alone and the rest land; `editBatch` files every op's outcome as one `lastBatch`, so the banner reads `1 of 50 cards wasn't changed — …` and a toasted press (menu, Delete) folds it into its one receipt instead. Removals leave the desk at the press (`applyEdits`' patch). A drop of one card is the single write it always was.
- **Ledger presses filter the desk**: the `Game Changers` chip and the red `N missing` figure (issue #985) are toggles in `DeckLedger`, held as editor state (`gcOnly`/`missingOnly`) and read only through fenced derivations (`gcFilter`/`missingFilter`) that drop when the control is no longer drawn. `DeckDesk` ORs them with the label chips — fenced the same way (`activeLabelIds`: pressed ids the list still wears, issue #1532) — and ANDs the lot with the text box. The gallery's format chips follow the same rule (`deckFilter.ts`' `effectiveDeckFilter`: pressed formats the drawer still draws a chip for). The missing filter matches `isShort` (`DeckStats.tsx`) — the exact rows the figure counts.
- **The filter's total is the desk's, never the ledger's** (issue #1706): while any filter narrows, a `role="status"` readout (`Cards shown`) after the filter box reads `Shown 19+6` — `filterTally.ts` over `shown`, the headline being `deckStats`' `sized` and the `+n` every other copy on screen (sideboard, then switched-off piles, which the ledger leaves out but the desk draws). The ledger keeps counting the whole deck and is never handed the filter. The undocked bar does not draw it.
- **Undocked bar (`UndockedBar.tsx`)**: Floating bottom controls hosting view mode toggles, zoom steppers, card search dock toggle, and bulk selection actions.
- **Quick Add (`QuickAdd.tsx`)**: High-speed keyboard card entry supporting instant search, quantity increments, and category targeting without leaving the keyboard (Enter commits, Escape reverts).
- **Tokens & Emblems (`DeckTokensPanel`)**: Dedicated token management (`deck_token_printings`), supporting three modes (`managed`, `collection`, `hidden`).
- **Description, Notes & To-dos** (one row below the price strip: three columns when wide, two, then one — an intrinsic `auto-fit` grid over `NOTES_TODOS_COLUMN`, never `@container`):
  - Description band (`DeckDescriptionPanel.tsx`, issue #912): `decks.description`, read-only, first in the row. Not mounted when blank (`shownDescription`), so it takes no column. Open on arrival; the disclosure is editor state, not a deck column. The gallery cover's hint is the artist credit only.
  - Notes band: Titled multi-document rich text notes (`deck_notes`) with Markdown/ProseMirror formatting.
  - `NoteEditor.tsx` (both bands' editor) passes `injectCSS: false`: Tiptap's default appends a runtime stylesheet the shipped CSP refuses. Its header has what that sheet carried and why no rule replaced it.
  - To-do band: Structured deck checklists (`deck_todo_lists`) supporting item completion and ordering.
- **Sharing (issue #1032)**: the header's Share control is the cabinets' `ShareFolderMenu` with a `deck` target (`deckShare.ts`, key `deck:<syncUid>`). It publishes the live list read-only; the shared viewers reuse the four views with **no `actions` and no `onSelect`** — keep every write behind `actions` so that stays a read-only mount. See [collection-sharing.md](../../../../docs/reference/collection-sharing.md#issue-1032--a-deck-through-the-same-pipe).
- **Keyboard focus handling**: Floating toolbars automatically avoid intercepting typing gestures while text inputs or note editors have active focus.
- **Deck tags (`deckTags.ts`, `DeckTagsField.tsx`)**: The reader's free text about a whole deck (`decks.tags`, user schema v62) — not Scryfall tags and not deck labels ([DOMAIN_VOCABULARY.md](../../../../docs/agent/DOMAIN_VOCABULARY.md)).
  - Typed in Deck settings; `DeckSettingsForm` draws the field when a host passes `tagsInUse`, so the create dialog draws none.
  - The gallery tile's right-click menu (`deckMenu.tsx`, issue #914) has **Add tag ▸** (the tags other decks wear, then **New tag…**, which opens Deck settings with the caret in the Tags field — `DeckSettingsDialog`'s `focus="tags"`) and **Remove tag ▸** (greyed on a deck with none). Plain `submenu`s: `DecksPage` hands over `tagsInUse(decks.decks)`, so a right-click reads nothing.
  - A tag write sends the whole list (`deckUpdate({ tags })`, `[]` clears). `DeckSettingsDialog` holds the list it last sent until the row catches up, so a second tag is built on the first.
  - The order is the reader's (issue #913): a chip is dragged by its word onto another (`tagDrag.ts`, its own drag mark) or moved with ←/→ on the word, and the write is the whole list from `movedTag` — no reorder command.
  - The field is `TagsField` in the deck's words (`DeckTagsField`); the collection's and the wishlist's **entry tags** (issue #1398, `features/entryTags/`) draw the same `TagsField` with their own words and their own suggestions. Change the field's behaviour once, here, and both follow; never make the entry field suggest deck tags or the reverse.
  - Suggestions are `tagsInUse(deck_list)` — there is no table of tags. Compare two tags with `tagKey`/`hasTag`, which fold capitals exactly as Rust's `clean_tags` does.
  - `DeckTile` draws them in one row on the art: above the badge and bracket marks, or on the art's bottom edge when the deck has neither. Outside the tile's `<button>`, like the marks.
  - A row that cannot draw every tag (too many, or one too long) ends in an `…` pill and shows the whole list as pills on hover (issue #901). `useTagOverflow` (`tagRow.ts`) measures natural widths rather than what wrapped, because the pill's reserved room is itself what wraps tags off. The hover is an empty box **inside** the button: the row is `pointer-events-none`, and a press on the strip must still open, menu and drag the deck.

---

## 5a. The Editor's Seams & Re-render Scope (issue #557)

`DeckEditor.tsx` is still the one entry (`<DeckEditor key={openDeckId} deckId={openDeckId} />`, plus the re-exports its tests import), split along the seams it already had:

| File                                     | Owns                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DeckEditor.tsx`                         | Which deck and which list (variant + its restore), every read and write, the `Layer` slot, the menus, the banners, the bands below the desk.                                                                                                                                                                             |
| `DeckDesk.tsx`                           | How the deck is _looked at_: view, group-by, sort, the filter box and label chips — and what derives from them (`shown`, `groups`, selection order, card walk, `actions`, `viewProps`). Draws the toolbar, the undocked bar and the desk row; the editor's parts arrive as slots (`header`, `tools`, `notices`, `dock`). |
| `DeckEditorHeader.tsx`                   | The header's first line (back, name, Theory/Actual, Compare, transfer pair, actions) and its width constants.                                                                                                                                                                                                            |
| `DeckEditorLayers.tsx`                   | The `Layer` union, `layerMatches`, and every overlay, mounted as a fragment at the editor's top level.                                                                                                                                                                                                                   |
| `useDeckDrops.ts` / `useDeckKeyboard.ts` | Every write a drop makes (plus the caret hand-off); the undo/redo and Delete bindings on `window`.                                                                                                                                                                                                                       |

- **State lives where it is drawn.** The filter is `DeckDesk`'s, so a keystroke never re-renders the editor, the header, the ledger, the docked search wall, or the stats/tokens/notes/to-do bands. Do not lift desk state back into the editor; hand the desk a stable callback instead. `DeckDesk.test.tsx` measures this with render-counting probes.
- **Memo only holds on stable props.** The four views, `CardStack`, each view's per-pile component, `DeckLedger`, `DeckNotesPanel`, `DeckTodosPanel` and `DeckEditorHeader` are `React.memo`. Callbacks handed down are `useCallback` over `mutate`/`mutateAsync` (stable) — never over a whole mutation object (fresh every render) — or read through a ref.
- **A Ctrl/Shift-click redraws the piles it touched** (2026-11): the picked set rides beside `actions` (`viewProps.picked`), never in it — each view hands each pile its own picked slots (`views/pickedMarks.ts`), which `sameDrawnProps` compares by item. Nothing in `actions` (nor `deckCardMenuFor`) may depend on the set; read it through `pickedRef` at the press. The docked search column is memoised the same way: hand it `mutateAsync` and plain values, never a mutation object or a fresh object per render. `DeckDesk.test.tsx` counts both.
- **Per-pile memo compares rows, not arrays** (`views/sameDrawn.ts`): a filter rebuilds every `CardGroup`, but a pile whose row objects are the same in the same order is not redrawn. Never make that comparator deep — a re-read replaces rows precisely when a price or count may have moved.
- **A stepper press redraws one pile** (issue #1402): every press is a new `deck.cards`, so nothing in the desk's `actions` bag (or the card and pile menus) may depend on it — read the rows through a ref at the press. `violations` keeps its map while `sameViolations` holds. The press's re-read of `["decks"]` is `useStepSettle`'s (`lib/useStepSettle.ts`): once, after a run of presses goes quiet. `DeckDesk.test.tsx` counts it. Only a slot's newest press writes its answer or rolls back its refusal (`lib/useLatestPress.ts`, issue #1535) — an older answer landing after a newer guess put the box back a press. The collection's and the wishlist's steppers follow the same two rules.

---

## 6. Build and Verification Commands

Execute verification tests only at the end of feature work:

| Command                                                     | Action                                     |
| ----------------------------------------------------------- | ------------------------------------------ |
| `pnpm test` / `pnpm exec vitest packages/ui/features/decks` | Run deck builder unit and validation tests |
| `pnpm exec vitest packages/ui/features/decks/validation`    | Run isolated deck validation rules tests   |
| `cargo test -p grimoire-core deck::`                        | Run Rust core deck storage tests           |
| `cargo test -p mtg-grimoire deck::`                         | Run desktop host wrapper tests             |
