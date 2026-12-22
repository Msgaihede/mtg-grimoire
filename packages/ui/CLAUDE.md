# packages/ui — the shared React frontend

React 19 + TypeScript frontend for mtg-grimoire, shared by the desktop app, the light app and the share page, which are all built from it. TypeScript owns presentation and domain logic (deck validation, import/export parsing, query syntax); Rust supplies facts and database operations.

`@/` is this package's alias and only this package's; other packages reach these modules as `@grimoire/ui/…`.

Detailed measurements, rationale, and design history are preserved in reference docs:
- [Frontend Architecture Reference](../../docs/reference/frontend-architecture.md)
- [Frontend Design Reference](../../docs/reference/frontend-design.md)
- [Motion Reference](../../docs/reference/motion.md)
- [Toasts & Notifications Reference](../../docs/reference/notifications.md)
- [Keyboard Shortcuts Reference](../../docs/reference/keyboard-shortcuts.md)
- [Image Cache Reference](../../docs/reference/image-cache.md)
- [Search Syntax Reference](../../docs/reference/search-syntax.md)
- [Live UI Verification](../../docs/reference/live-ui-verification.md)

For global repo workflow, style, and testing conventions, refer to:
- [Workflow & Commits](../../docs/agent/WORKFLOW.md)
- [Code Style](../../docs/agent/CODE_STYLE.md)
- [Verification Guide](../../docs/agent/RUNNING_AND_VERIFYING.md)

---

## 1. IPC & Backend Boundary

- **Hand-written wire mirror**: `packages/ui/lib/ipc.ts` mirrors Rust structs — a barrel over `lib/ipc/<domain>.ts`, whose commands objects it spreads into one `ipc`. Import it only as `@/lib/ipc`, never a domain file (ESLint; it is the seam every suite mocks). Checked by `ipc.test.ts`, which parses Rust source files to ensure struct and parameter parity. Its walk covers **every** `export interface`: a new one needs a Rust struct of its name, a `renamed` entry, or an `unmirrored` entry with a reason — otherwise the suite fails naming it. Every closed string or tagged union is walked the same way: a serde `pub enum` of its name, a `unionHomes` entry naming where Rust spells its words, or a `looseUnions` entry with a reason (issue #1185).
- **IPC dispatch (`Core.call`)**: Abstraction layer below `@/lib/core` routing calls to desktop Tauri invoke, Android `core_call`, or WebAssembly Worker dispatch.
- **ASCII JSON headers**: Serializing JSON for IPC headers (e.g. the scanner capture's `x-scanner-capture` sidecar) must use `asciiJson` (escapes non-ASCII) to satisfy header byte constraints.
- **One rejection shape**: every `ipc.*` wrapper rejects with the backend's sentence as a plain `string` on every host (`invoke` runs the rejection through `ipcError`). Never branch on `instanceof Error` for an IPC failure; render it with `ipcError(e)`.
- **The read graph (`lib/graphql/`)**: the page holds no GraphQL schema and no GraphQL library. The graph is the desktop's (`crates/grimoire-graph`, answered from SQLite); `useGraphQL` sends a document to `graphql_query` as a string and keeps it fresh by the roots each answer names (`extensions.invalidatedBy`). Never add `graphql` or a schema builder back to the page. `features/home/graphCoverage.test.ts` holds every read the home widgets make to a root field of the printed schema. See [graphql.md](../../docs/reference/graphql.md).
- **Generated widgets (`features/home/generated/`)**: the json-render catalogue a generated widget is drawn from. Each name draws with the app's own part (never a second component for the same job), colours are palette words, inputs write only the widget's own state and actions only navigate. A component added to `catalog.ts` needs its registry entry and a place in an example (`examples.ts`; the suite checks both); then rewrite the committed `catalog.prompt.md` and `catalog.contract.json` (the MCP server's copies) with `pnpm vitest run -u`. See [generated-widgets.md](../../docs/reference/generated-widgets.md).

---

## 2. Design System & Component Rules

- **Storybook MCP tooling**: Always query `mtg-grimoire-sb-mcp` tools (`list-all-documentation`, `get-documentation`) before using or modifying UI components.
- **Never hallucinate component props**: Use only documented props verified via Storybook MCP tools or story files.
- **Card art rendering (`components/CardImage`)**:
  - Never use raw `<img>` tags for cards. Always use `CardImage`.
  - Keys on image URL to prevent stale frame caching during async loads.
  - Hardcodes `draggable={false}` to prevent native drag conflicts with dnd-kit.
  - Implements 5-second stall watchdog (`useImageRetry`).
  - Sets `decoding="sync"` to prevent blank tiles from delayed compositor passes.
- **Card framing (`components/CardArt`)**: Standard 5:7 card aspect container. Loads via `mtgimg://` (or `/mtgimg` in web). Never fetch images via `fetch()`.
- **Foil & card badges**:
  - Foil glyphs from `FinishMark`: `Sparkles` (foil), `Gem` (etched), `Aperture` (special non-foil).
  - Top-right corner chip: `FoilOverlay` combines finish glyphs and `GameChangerMark`. A crown's category (`Game Changer: Tutors`) is words only, from `lib/gameChangers.ts`; the synced `gameChanger` flag alone decides whether one is drawn.
  - Foil drawing: `FoilOverlay` draws one per kind of foil — `lib/foilEffect.ts` picks it from the finish and the treatments (every wall and display passes `finishTreatments(promoTypes, finish)` — `CardTile`'s `promoTypes` and `CardGrid`'s `GridCard.promoTypes` do it for you — and a row a foil is drawn from carries the printing's `promoTypes`; one that does not draws a Surge Foil as plain foil), `index.css`'s "Foil" section draws it, `scripts/foil-textures.ts` generates its patterns. Only the card under the pointer moves its light, and the card never tilts (the owner's calls: every other card rests at its own angle, strength 0.6). One window-wide listener in `useFoilLight`, never one per card, and a deck of a hundred foils must stay smooth: one pass a frame that touches only the card under the pointer and the one it left, and each foil card's frame its own layer — keep all of that. Never wrap the foil layers themselves in anything with a mask, clip, opacity, filter or transform — it isolates their blend modes and they paint flat (the frame around them holds the picture, so its layer is safe). See [frontend-design.md](../../docs/reference/frontend-design.md).
  - Count badges: `CountTag` for counts overlaid on card art (no `×`, grey by default). Counts beside cards keep `×`.
- **Touch floor (the light app's phone face draws these components too)**:
  - A control grows for a finger through the `coarse:` variant and `--target-min` (44px), never a raw pointer query (`touchTargets.test.ts`). Under a mouse nothing changes size.
  - Settings panels: `controls.ts`' `PANEL_BUTTON` is `BUTTON` plus the floor (`TOUCH_FLOOR`); a text box adds `TOUCH_FIELD` (16px type, below which a phone zooms the page on focus) and its own height. `BUTTON` itself is imported outside Settings and carries no floor — a surface gets one when it has been measured under a finger. `controls.test.ts` pins the classes and compiles them.
  - A fold that depends on a box's width asks that box (`@container`), and a fix for a phone's width must leave every desktop box where it was: measure both, do not reason from the classes.
- **A component that takes a ref is a `forwardRef`, not React 19's `ref` prop**, wherever the design system's bundle can reach it (`.design-sync/entry.ts` and everything it imports). That bundle runs these modules on React 18.3.1, which hands a function component no `ref`: `Dropdown` opened an invisible panel there until `PopupPanel` was one. The same thing under React 19. `node .design-sync/artifact/react18-audit.mjs` names an offender at sync time; see `.design-sync/NOTES.md`.
- **Design tokens**:
  - Dim text uses `text-dim` (never `text-muted`).
  - Magic colors strictly use `--color-mana-w|u|b|r|g|c`. Gold accent uses `--color-accent`.

---

## 3. Layers, Modality, & Dismissal

- **Strict z-index ladder**: All z-indexes originate from `LAYER` in `packages/ui/lib/layers.ts`:
  `raised (10) < header (20) < stage (25) < popup (30) < quickBar (35) < dragTray (40) < overlay (45) < overlayStacked (46) < toast (47) < menuOverDialog (48) < gate (50) < caption (60) < tooltip (70)`. Enforced by `layers.test.ts`.
- **Modal dialogs (`components/Dialog.tsx`)**:
  - Centered over scrim at `LAYER.overlay`.
  - Modals must be bounded to window (`grid-rows-[minmax(0,1fr)]`) with internal scrolling (`min-h-0 flex-1 overflow-y-auto`).
  - Never mount modals inside `@container` elements (containment breaks `position: fixed`).
  - **A face can lend its dialogs a finger's gestures** (`lib/dialogHost.ts`): under a `DialogHostContext` every open `Dialog` claims a Back step (`claimBack`, closed through `onDismiss`; a refused Back claims a fresh one) and, with `swipeToClose`, a header that drags down to close through `onClose`. Only the light app's phone face provides one; with none (the desktop, every story) nothing changes. A dialog whose `open` is already a history entry passes `placeBacked`.
- **Escape dismissal protocol (`useDismissOnEscape`)**:
  - Inner dismissibles (dialogs, popups) register in the window capture phase (`preventDefault()`). Outer layers listen in bubble phase.
  - Search inputs clear on Escape when non-empty (`clearFieldOnEscape`) before dismissing parent views.
- **Toasts & notifications (`lib/notifications.ts`)**: tell the reader what happened with `notify({ title, body?, tone?, duration? })` (or `notify.success/info/warning/error`) — callable from anywhere, no hook. Each call raises a bottom-right toast (`components/Toaster`, once per face — `AppShell`, and the light app's `PhoneFace`, which places it with `className` — `LAYER.toast`, ✕ to close, clock paused on hover/focus, `duration` in ms is the sender's, `null` = until closed) **and** files a notice in the Notifications inbox (the rail's entry; the phone header's bell) (`components/NotificationsDialog`, newest first, kept per device in `localStorage` and **never synced** — never SQLite/`app_meta`). Never build a bespoke toast; an inline answer where the reader is still looking stays inline. See [notifications.md](../../docs/reference/notifications.md).
- **Busy work (`lib/work.ts`)**: reader-started work that can outlast ~400 ms says so with `beginWork(label)` (returns an idempotent end) or `trackWork(label, promise)` — callable from anywhere, no hook. Once a piece has been live `ACTIVITY_DELAY_MS` it is drawn as one indicator (oldest's label, `… and N more`), held at least `WORK_MIN_SHOWN_MS`: the header's activity line (`RANK.work`, above every background job), a pill `Toaster` draws at the foot of the stack (so every face has it), and a `progress` cursor (`html[data-busy]`). It is not a toast or a receipt — the outcome is still the caller's `notify` — and not a progress bar. Never build a bespoke spinner overlay. See [notifications.md](../../docs/reference/notifications.md#busy-work).
- **Collection, wishlist and deck edits always toast** (owner's rule, 2026-10-12): every deliberate add, remove or move of cards — into, out of or between the collection, wishlists, decks and their folders — raises a toast (and so a notification), whatever surface started it: context menu, dialog, sidebar drop, bulk action, import, scanner, trade. Success says what moved where, with a count; failure is `notify.error`. **One action is one toast**: a picked set of 50 cards moved, removed or added in one press is a single toast with the count (`Moved 50 cards to “Trade binder”`), with partial failures folded into it, never one toast per card. Put the call at the deliberate call site, never in a shared hook. **Exempt:** quantity steppers, Quick Add, and drags/reorders inside the open deck editor or list, whose change is drawn where the reader is looking. A page banner (`writeFailure`) draws only the exempt writes' refusals: a toasted write is seated `toasted(write)` (`lib/writes.ts`) so it keeps its timing and is said once — see [notifications.md](../../docs/reference/notifications.md#page-banners-and-the-toast-2026-10-13).
- **Context menus (`packages/ui/components/menu/`)**:
  - Single instance mounted at root (`ContextMenuProvider`) at `LAYER.popup`.
  - Text fields retain native context menus (`isTextField`).

---

## 4. Search, Filtering, & Pricing

- **Container-driven layout**: `FilterBar.tsx` lays out by its own width, never the viewport: `barBand` reads the bar's measured width (`useElementWidth`) and places each control once — on the bar or in the Filters popup's View cell — and the popup's columns are container queries (`@container/fb`). Draggable from 206px. The bar follows the Filter bar design canvas (2026-11): count pills always drawn (grey 0, gold N), Stack printings (pressed by default = one tile per card; inverted `allPrintings`), and Tokens & extras in the Include cell, which is the `ANY_CARD` format sentinel (turning it on puts the format to Any format; picking a format turns it off).
- **Query syntax (`features/search/queryLanguage.ts`)**:
  - Parses Scryfall's whole language (issue #909): keyword terms (`kw:`, `cmc>=3`, `is:fetchland`, `otag:`), `or`, parentheses, `!exact` names and `not:`. Top-level plain terms keep their own paths (free text, tag tokens, predicates); an `or` or a negated group travels as one `anyOf`/`allOf` predicate that Rust answers as a single SQL clause, and the facet index counts it wide.
  - Tag resolution is exact; queries fail closed on unresolved tags to prevent showing stale results.
  - **Every card box speaks it, tags included.** A box with no chip row parses through `useCardSearch`'s `searchTerms`, which sends a top-level `atag:`/`otag:` as an `artTag`/`oracleTag` predicate Rust resolves by name in SQL — never folded into the free text (issue #1765: the wishlist's free text is a name `LIKE`, so a folded tag matched nothing). A box over rows the page holds asks Rust about its terms and keeps only its plain words client-side (`useDeckCardQuery`); never hand-roll a syntax subset in an `.includes()` filter.
  - **A Rust port is held to it** (`crates/grimoire-core/src/query_language.rs`, for the MCP tools): `queryLanguage.golden.test.ts` writes `__golden__/query-language.json` (every table, chosen and seeded random queries with their parses) and both suites read it. A grammar change here means `pnpm vitest run -u` on that test and the same change in the port. See [search-syntax.md](../../docs/reference/search-syntax.md#the-rust-port-project-c).
- **Tag search is the Search page's sidebar (issue #937)**: there is no Tags view. `features/tags/TagSearchPanel` docks `TagPicker` (box, taxonomy notice, rail) on the right through `CardSearchPanel` (surface `"tags"`); the picked tags are the page's (`useTagSelection`) and ride into `useCardSearch` as `tagTerms`, so they keep narrowing while the sidebar is railed. The body mounts only when opened, so no taxonomy is read before then. Open state is `useSearchOpen("tags")`, the dragged width `usePanelWidth("tags")` (`app_meta.panel_width`). The light app's phone face draws the same `TagPicker` in a sheet (`apps/light/phone/search/TagsSheet.tsx`).
- **Filters outlive the page (issue #908)**: the Search page opens on the filters the reader left. `useCardSearch({ rememberAs })` and the picked tags (`useTagSelection`) keep their state in `lib/viewMemory.ts` — window-lifetime module memory, never storage, so a restart opens fresh. The deck builder's docked panels pass no `rememberAs`. `test-setup.ts` and the fake's `installWorld` reset it.
- **The header's quick search (issue #1098)**: `features/quickSearch/` — a combobox centred in `TitleBar` (its `center` slot, filled by `AppShell`), `Ctrl+K` from anywhere. Groups are always Decks, Collection, Wishlist, All cards, Settings (`results.ts`' `GROUP_ORDER`); the corpus group is drawn only once both lists have answered the same text, so a corpus row is never above the reader's own copy. A result navigates through one-shot store hand-offs (`showDeckFolder`, `showTextInSearch`, `revealCard`, plus the existing `pendingFolder`/`pendingSettingsPanel`), each cleared by `setActiveView` and spent by its page. See [quick-search.md](../../docs/reference/quick-search.md).
- **An agent's search arrives the same way** (the MCP server's `show_search`, desktop only): `useSearchHandoffs` (mounted in `DesktopBoot`) hears `search:show` on its own window (`onSearchShow`, never the global `listen`) and calls `showSearchHandoff`, which writes `pendingSearchHandoff` after the view change. `SearchPage` applies it over a clean slate (`useCardSearch`'s `showHandoff`, the chips from `searchHandoff.ts`) and reports what the wall shows once, through `mcp_search_shown`, never on placeholder rows.
- **Pricing & marketplaces**:
  - Currency and pricing formatting strictly use `formatPrice(value, currency)` driven by `useMarketplace()`.
  - `null` prices render as an em dash; never fall back to another marketplace's price. The one surface that prices at several is Open Packs, at the reader's own pick of marketplaces (`features/draft/packs/marketplaces.ts`), and the one that converts a price: a pick of dollars and euros is priced in the app's currency at the ECB's daily rate (`features/draft/packs/currency.ts`).

---

## 5. Motion & Accessibility

- **Animation presets (`packages/ui/lib/motion.ts`)**:
  - Standard timings and curves (`scrim`, `dialog`, `popup`, `press`), and springs for what a finger starts (`SPRING`, `sheet`, `PAGE`, `pressSpring`) — timed by `visualDuration` on the same tiers, `bounce: 0` for anything docked to an edge.
  - Forbidden APIs: `AnimatePresence mode="popLayout"` and `animateView()` (append runtime styles blocked by CSP `style-src 'self'`).
  - `@use-gesture/react` draws nothing and injects no style; its `useDrag` runs on touch events, **never with `filterTaps`** (it swallows every mouse click it did not see begin — `Dialog.tsx` says why).
  - Same policy, any library: a Tiptap editor is built with `injectCSS: false` and imports `prosemirror-view/style/prosemirror.css` for the bundler (`tokens.test.ts` enforces both). Before a new dependency draws anything, grep its `dist/` for `createElement("style")`.
  - `<MotionConfig reducedMotion="user">` mounted once per face (in `App.tsx` and `PhoneApp.tsx`). Non-positional animations require explicit `useReducedMotion()`.
- **Press feedback**: Use `PRESS` recipe from `packages/ui/lib/motion.ts`. Never apply press scaling to text input fields.
- **Keyboard navigation**:
  - Global chords catalogued in `packages/ui/lib/shortcuts.ts`.
  - Focus outlines are gated on `data-kbd` (`keyboardModality.ts`).
  - `tabIndex={-1}` landing pad containers carry no focus ring.
  - Multi-selection: `Ctrl/Cmd` toggles, `Shift` selects range (`packages/ui/lib/multiSelect.ts`). `Ctrl+A` picks every card a wall's filters match, unloaded pages included, and `Escape` puts a picked set down — a wall with a `selectionScope` registers itself (`features/search/selectAllSurface.ts`); a docked search column takes the chord only from inside it. See [keyboard-shortcuts.md](../../docs/reference/keyboard-shortcuts.md#selectall).
  - A drag from a picked tile carries the **whole** set to every target. Deck-shaped targets read the cards (`dnd.ts`'s `dragGroup`, via `readCards`); a folder reads every picked tile's whole `dragRecord` (`lib/recordGroup.ts`, issue #1501) through its own reader, which answers a `"group"` arm (`readCollectionDrop`, `readWishDrop`). A new drop target that reads a feature mark must handle that arm, or it acts on the grabbed tile alone.

---

## 6. Directory Layout & Verification

| Directory | Scope |
| --- | --- |
| `packages/ui/components/` | Reusable design system primitives (`CardImage`, `Dialog`, `VirtualTable`, `menu/`) |
| `packages/ui/features/` | Feature surfaces (`decks/`, `search/`, `collection/`, `wishlist/`, `transfer/`, `settings/`) |
| `packages/ui/lib/` | Infrastructure (`ipc.ts`, `layers.ts`, `motion.ts`, `shortcuts.ts`, `tokens.ts`) |

- **Occasional views are lazy**: `App.tsx` loads Scanner, Settings, Trade, Life (`features/life/LifePage`, its setup and board one chunk), Playtesting (its setup page and the game board, one chunk), the deck editor's goldfish (`features/playtesting/GoldfishPage`, a thin wrapper over the same board), Draft & Packs (`features/draft/DraftPage`) and Shared with `React.lazy` under one `Suspense`; a static import of any of them puts its chunk back in the first load (`App.test.tsx` fences it).
- **A view can be the light app's alone** (`lib/edition.ts`'s `LIGHT_ONLY_VIEWS` — today `life`, the Life tracker): the full edition's `views: null` means every `NAV` row but those. Ask `editionHas` (or `useReaches`) for any list of views — the rail, the chords, the opening-view picker, `isStartView` — never `NAV` alone. See [life-tracker.md](../../docs/reference/life-tracker.md).
- **A view that throws stays in its box** (issue #1181): `components/ViewBoundary` wraps that `Suspense` inside `AppShell`, keyed by where the reader stands, so the caption and the rail outlive a failed render or chunk. The desktop's root has `RootBoundary` (it draws `TitleBar` itself — the window has no other caption) and `onUncaughtError`; the light app's is `FaceBoundary`.

Run verification tests only at the end of feature work:

| Command | Action |
| --- | --- |
| `pnpm test` / `pnpm exec vitest packages/ui/` | Run frontend unit and component tests |
| `pnpm lint` | Run ESLint and token verification |
