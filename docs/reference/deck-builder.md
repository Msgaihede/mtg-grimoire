# Deck Builder Architecture & Frontend Rules

The frontend deck builder lives in `packages/ui/features/decks/`. It manages deck authoring, card categorization,
validation, notes, and to-do lists across desktop and mobile.

Storage tables, IPC commands, and audit logs are documented in [decks-storage.md](decks-storage.md);
live UI measurements and historical verification findings are in [decks-live-findings.md](decks-live-findings.md).

---

## The Validation Layer

Validation is decided in TypeScript on the page (the core's port, below, is held to it):
- **Rust provides facts**: The backend returns `DeckCardRow` containing per-printing facts: `legalities`, `color_identity`, power/toughness, `ever_uncommon`, and `game_changer`.
- **TypeScript draws conclusions**: `packages/ui/features/decks/engine.ts` evaluates deck size, copy limits, format legality, commander color identity, and banned/restricted status.

### The core's port, held to this by goldens (2026-11-25)
- The page decides everything in TypeScript, and nothing on the page changed. **`grimoire-core` holds a Rust port** of the same rules and arithmetic, for a host with no window — the MCP server's deck tools, and the remote tier after it: `deck_rules/` (`engine`, `singleton`, `commanders`, `companions`, `bracket`) and `deck_stats/` (`mana`, `buckets`, `summary`, `types`, `odds`), one file per TypeScript file, read through two table commands no page calls, `deck_check` and `deck_stats`.
- **The TypeScript is the behaviour of record.** `packages/ui/features/decks/golden/*.golden.test.ts` build named cases with `validation/fixtures.ts`' builders and write `packages/ui/features/decks/__golden__/*.json` from the TypeScript's answers (`toMatchFileSnapshot`); each Rust module's golden test reads the same file and must answer the same, numbers exactly. A coverage fence on both sides (`coverage.golden.test.ts`, `deck_rules::tests::the_goldens_cover_every_rule`) fails when an issue code, a commander rule, a companion, a bracket reason or a combo letter has no case.
- **A change to the ported TypeScript regenerates its golden and is ported in the same commit**: `pnpm exec vitest run --project ui <suite> -u` (the flag after the path), then make the Rust suite green again. A golden is never edited by hand.
- No `regex` in the core: each expression is a hand-written matcher beside the constant it replaces, with tests. JavaScript's `Number`, `trim`, `\s` and ASCII `\b` are spelled out (`deck_rules::{js_number, js_trim, is_js_space}`).

### `validateDeck` vs `validateForMarks`
1. **`validateDeck`**: Evaluates the whole deck for overall legality and format compliance.
2. **`validateForMarks`**: Evaluates individual cards to display error marks/warnings in the UI. Crucially, cards placed in disabled category piles (e.g., Sideboard, Maybeboard, or custom excluded piles) are excluded from deck copy and legality counts.

### A format that judges nothing (`unspecified`)
- `format_specs.validates` (corpus schema 7) is whether the engine judges a deck in that format **at all**. It is false on one row, `unspecified` (`UNSPECIFIED_FORMAT` in `FormatSelect.tsx`): a deck whose format nobody has chosen yet, which the ManaBox CSV import creates and the "New deck" picker also offers. It is not the default — new decks stay `casual`.
- Both entry points return `[]` when `!spec.validates`, read from the cell and never the key. `casual` is not the same thing: it is still judged (commander zone, companion condition).
- Every surface that would otherwise read an empty list as a pass says **Not checked** instead: `ValidationPanel`'s chip (grey `CircleDashed`, `Not checked · Unspecified`) and its findings sentence, and the phone rail's Check section. `companionRefusal` refuses nothing in such a format, so `Set as companion` never refuses what the panel accepts.

### The gallery's card count (issue #1524)
- A deck tile's caption count (`Commander · Paper · 73 cards`) is drawn `text-destructive` when it does not fit the deck's format, so a wall of decks says at a glance which are playable. Desktop gallery, Playtesting lobby and the phone gallery alike (`deckSizeMark.tsx`'s `DeckCardCount`).
- The rule is the engine's own: `deckSizeIssue(size, spec)` is what `validateDeck` sizes a deck with, exported so the wall can judge `DeckRow.cardCount` — which counts the same `SIZE_KINDS` in active categories of the live list. The tile's hover and its accessible name carry the panel's sentence; colour is never the only signal.
- No mark where nothing can judge: an `unspecified` format (`validates` false) or a key the seed no longer carries draws a plain count, never a verdict.

### The docked search opens on the commander's colours (issue #1725)
- The docked search panel (both tabs) and the phone's `Add cards` sheet open with the colour row set to the deck's commander colour identity, beside the deck's own format. `searchColorDefault(cards, spec)` is the rule, and it is the validator's own `commanderIdentity` over the **active** command zone: partners union, Oathbreaker reads the planeswalkers alone, a colourless commander gives the colourless-only `C` chip, and a format with no `commanderRule` or an empty zone gives `null` (no colours).
- Seeded **loose** (`strict: false`): the backend's colour filter is a subset test on `color_identity`, so the wall is exactly the cards the identity check would pass, colourless included.
- `defaultFormat`'s contract over `useCardSearch`/`useCollectionSearch`'s `defaultColors`: a default, never a constraint. The reader can clear it or press other colours; Reset all clears it and it stays cleared until the identity itself changes (a commander added, swapped or removed), when the render-phase guard re-seeds it. A seeded identity is not the reader asking (`unfiltered`), while Reset all still counts it. The editor memoises the array on its letters so a stepper press is not a new seed.

### A theory deck's tile shows the list its chip is turned to (2026-11-26; was issue #1673; decoupled 2026-12-06, issue #1769)
- A theory deck's tile wears a `THEORY | ACTUAL` chip, and the chip is a **button**: a press turns the tile to the other list, whatever either holds, and the word in bold gold is the list the caption count, the red verdict, the colour bar and the `Cards` sort read; the other word and the bar are dim grey. It replaced #1673's automatic rule (a `THEORY ONLY` badge and the plan's figures while the Actual list was empty, the Actual list's otherwise), which hid an empty or oversized list and the other list's colours.
- **The chip is display only, and never the deck's `lastVariant`** (issue #1769). It first wrote `decks.last_variant`, the editor's memory of which list it is on, so a press on the tile changed the list the deck opened on and switching lists in the editor turned the tile. Now the choice is `tileLists.ts`' own: a zustand store over `localStorage` (`grimoire.deckTileLists`, the theory-turned deck ids), per device and never synced, adopted across windows by the `storage` event. A deck nobody has turned shows its Actual list. The editor still opens on `lastVariant`, so each deck reopens on the list it was last worked on. `useDecks().setVariant` went with the coupling. The chip keeps its size: each word sits over an invisible bold copy of itself (`listChip.tsx`). The Playtesting lobby's tiles draw the chip as a reading, not a button.
- One rule, `deckCover.ts`' `tileList(deck)` (the tile store's choice on a theory deck, `live` otherwise), with `tileCardCount(deck)` for the number; `deckPips.ts`' `tilePips` picks each tile's bar the same way. `tileList` reads the store as it is, so whatever draws from it subscribes (`useTileLists`, `useTileListOf`): the tile's marks and caption, `useDeckPips`, the gallery's sort context, the phone gallery and the Deck colors widget. The caption stays three terms; the count's accessible text adds `in the theory list`.
- Rust supplies both facts: `DeckRow.theoryCardCount` (`DECK_SELECT`'s count subquery over `variant = 'theory'`) and `DeckPipCosts.theoryCosts` (`PIP_COSTS_SQL` grouped by variant), each with `cardCount`'s three exclusions. The read graph's `deckPipCosts` stays the live list's.
- The delete confirmation still quotes the **Actual** count: it is about owned copies going back to Recently removed, and plan rows are not cardboard. The editor needed no change — its ledger and stats band already follow the list on screen.

### Commander Bracket Estimation
- `estimateBracket` calculates a **floor**, never an absolute bracket.
- Commander bracket rules are formulated as negative prohibitions (e.g., Bracket 4 may not run mass land denial; Bracket 3 may run at most three Game Changers, none of them fast mana).
- The estimation computes the lowest bracket that does not prohibit any card in the deck list. Full specifications are documented in [commander-brackets.md](commander-brackets.md).

---

## The Bands Row: Description, Notes, To-do (issues #685, #912)

Below `PriceStrip`, the editor draws one intrinsic grid (`repeat(auto-fit, minmax(min(100%, NOTES_TODOS_COLUMN), 1fr))`, `NOTES_TODOS_COLUMN = 28rem`) holding up to three bands, in this order:

1. **Description** (`DeckDescriptionPanel.tsx`) — `decks.description`, read-only (it is written in Deck settings). Mounted only when `shownDescription(row.description)` is non-null, so a blank or whitespace description takes no column. **Open on arrival**; its disclosure is local editor state with no `decks.*_open` column, so every deck opens with its description showing.
2. **Notes** (`DeckNotesPanel.tsx`), then 3. **To-do** (`DeckTodosPanel.tsx`).

The row folds by its own width, never a viewport breakpoint and never `@container` (the bands mount dialogs, and a container box would trap their `fixed` scrims): three tracks from **1392px** of row, two from **920px**, one below. The description used to be the gallery cover's tooltip (#840); #912 moved it here, and the cover's hint is the artist credit alone again. The phone face draws it as a `Description` section ahead of `Notes` in `DeckRail`, under the same blank rule.

---

## The Notes Band (`deck_notes`)

The Notes band (`DeckNotesPanel.tsx`) renders markdown notes attached to decks and specific cards:

1. **Hook Ordering & TDZ Prevention**:
   - In `DeckEditor.tsx`, `useDeckNotes(deckId)` **must be declared above `deckCardMenu`**.
   - `notes.notes` is referenced in `deckCardMenu`'s `useCallback` dependency array. Because dependency arrays are evaluated during the render phase, declaring the hook below the callback results in a Temporal Dead Zone (`ReferenceError`) on first paint.
2. **Ref-Guarded Request Effects**:
   - The note request effect is guarded by a `useRef`, not a local boolean flag.
   - It executes `onToggle(true)` on request; `useRef` ensures re-runs in React 19 `StrictMode` do not trigger infinite loops or `react-hooks/set-state-in-effect` lint failures.
3. **Lazy Loading Invariant**:
   - `NoteEditor` must strictly be loaded via `React.lazy`.
   - `DeckNotesPanel.test.tsx` asserts via static analysis that no static import of `NoteEditor` exists in the feature bundle. This ensures decks without open notes do not load heavy markdown editor bundles.
4. **Nothing typed is lost without a question (issue #1549)**:
   - `NoteEditorDialog` routes every way out — Escape, the ✕, the scrim, Cancel — through one `requestClose`. A draft with words to lose (a create with any words; an edit whose body differs from the one it opened on) turns the footer into *Discard …?* with the caret on the question; a second Escape, ✕ or scrim press means *keep writing*, and only **Discard** throws text away.
   - Save does not close the dialog. The host (`NotesBand`, and the phone face's `DeckRail`) closes it from the write's **success** and, on a refusal, keeps it open with the text and passes the reason as `error`. `NotesBand` guards both answers with `savingRef` so a late one never acts on a dialog opened since.
   - The editor's link row is an `"inner"` `useDismissOnEscape` layer while it is open, so Escape in **Link address** puts the row away instead of reaching the dialog's capture-phase listener first.

---

## The To-do Band (`deck_todo_lists`)

The To-do band manages multiple titled checklist documents per deck (`DeckTodosPanel.tsx`, `TodoListCard.tsx`, `TodoListDialog.tsx`):

1. **Compare-and-Set (`expected`) Updates**:
   - Ticking a checkbox calls `deck_todo_list_update(deckId, id, null, nextBody, expectedBody)`.
   - `expectedBody` is the text currently rendered on the card. If the list was concurrently modified by another window, the home widget, or background sync, the update is safely refused rather than clobbering unseen edits.
2. **Autosave in `TodoListDialog`**:
   - Moving the editor into a dialog preserves the 600ms debounced autosave behavior.
   - Saves are automatically flushed when the text caret blurs, when the dialog closes, and upon unmount.
   - **Atomic Title & Body**: Both the title `<input>` and checklist body ride the same autosave payload so they never drift apart.
   - Unlike in-place card toggles, authoring inside `TodoListDialog` writes without `expectedBody` (the open draft is the author's intentional truth).
3. **Card Rendering Isolation**:
   - Summary cards render parsed markdown blocks (`parseTodoBody`) and lightweight checkboxes. They never mount or import `NoteEditor`.

---

## The Category Model & Piles

- **Category Assignment**: Cards are categorized by custom category, tag match, or automatic fallback (`type_line` heuristics).
- **Excluded Piles**: A category may be marked as excluded from main deck totals. Cards in these piles do not contribute to copy limit warnings or format size constraints.
- **Tokens & Emblems**: Token rows are managed via `DeckTokensPanel.tsx`, `TokenArtPicker.tsx`, and `views/TokenPile.tsx`. Tokens are separated from library cards and evaluated under dedicated token stack rules.

## The Missing Figure's Colour (issue #986)

The `owned/wanted` figure in a stacked card's and a grid tile's chin (`ShortfallFigure.tsx`) is drawn only on a live-list row that is short of copies (`deckCardShort`), and its colour says what the reader has to do about it:

- **Red** (`text-destructive`): no copy of the card anywhere in the collection outside this deck's own group — it has to be bought.
- **Gold** (`text-accent`, the app's warning colour, as the Toaster's `warning` tone): copies sit elsewhere — at the collection root, in a binder, in another deck's group, or in `Recently removed` — and the tooltip lists each place with its count (`3 in Binder`, `2 in Burn (deck)`). It has to be fetched, not bought.

The answer is `deck_owned_elsewhere` (`grimoire-core`'s `deck_pull::elsewhere`), read once per deck by `DeckEditor` (`useOwnedElsewhere`, keyed under `["decks"]` so every deck write re-reads it) and handed to the figures through `OwnedElsewhereContext`, not through the four memoised view layers' props. **Its grain is the oracle card** — any printing and finish counts, one grain coarser than the pull plan's `(card_id, finish)` — because the colour answers *"do I own this card?"*. Unlike the pull, it counts another deck's group: a copy sleeved elsewhere is still owned. A virtual deck and the theory list never ask. With no provider (the light app) or no answer yet, the figure reads red as it always did.
