import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { frame, frameData, MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach } from "vitest";
import { resetBulkUndo } from "@/lib/bulkUndo";
import { resetNotifications } from "@/lib/notifications";
import { resetViewMemory } from "@/lib/viewMemory";
import { resetWork } from "@/lib/work";
import { resetPackMarketplaces } from "@/features/draft/packs/marketplacePick";
import { resetPackReduced } from "@/features/draft/packs/reducedPick";
import { resetSideboard } from "@/features/draft/pick/split";
import { resetDraftTrayLayout } from "@/features/draft/pick/trayLayout";
import { resetTileLists } from "@/features/decks/tileLists";

/**
 * Every `motion` animation lands on its final value in one frame, for the whole suite.
 *
 * **jsdom animates for real without this**, which is the thing worth knowing: it has no
 * `Element.prototype.animate` — measured, `typeof` is `undefined` — so `motion` never takes its
 * WAAPI path, and falls back to its own main-thread driver on `requestAnimationFrame`, which
 * jsdom does have. Probed 2026-08-12 with a 180ms fade: `opacity: 0.08` at mount, `0.50` at
 * 60ms, `1` at 360ms. Nothing throws and nothing needs shimming; the animations are simply
 * *real*, and therefore timing-dependent.
 *
 * That is fine for a component test that awaits a `findBy*` and fatal for the ~256 story `play`
 * functions `packages/ui/stories.test.tsx` composes: a `play` asserts on the DOM the moment it renders,
 * and half a fade is an element that is present, focusable, and at `opacity: 0.08`. This is a
 * setup file rather than something `stories.test.tsx` does for itself because
 * `MotionGlobalConfig` is a module-level object read at animation time — one assignment before
 * any test file loads covers every file, the composed stories included. `motion.test.ts`
 * asserts the flag is set, which is what fails if this line is ever dropped or if the module
 * graph ever hands a test a second copy of `motion`.
 *
 * Deliberately **not** done in `.storybook/preview.tsx`: that file is also the real Storybook
 * browser, where the whole point is that a reader can watch the motion.
 */
MotionGlobalConfig.skipAnimations = true;

/**
 * …and lands it **synchronously**, because "one frame" was still one frame too many.
 *
 * `skipAnimations` shortens an animation; it does not remove the hop through the frame loop.
 * `motion-dom`'s `animateMotionValue` applies the skipped animation's final keyframe inside
 * `frame.update(...)` (see `animation/interfaces/motion-value.mjs`), and that batch is
 * scheduled on `requestAnimationFrame`. A `motion` element therefore paints its `initial` —
 * for every preset in `lib/motion.ts` that is `opacity: 0` — and only reaches `opacity: 1` on
 * the next frame.
 *
 * **That one frame is a flake, and it is the one that has been biting CI.** `findBy*` resolves
 * the moment the element lands in the DOM, which is the render *before* the frame; the
 * assertion that follows then runs against an ancestor still at `opacity: 0`. It fails as
 * `expect(element).toBeVisible()`, and the two things that make it hard to read are worth
 * writing down:
 *
 * * **`byRole` and `toBeVisible` disagree about opacity, and only about opacity.**
 *   `isSubtreeInaccessible` tests `hidden`, `aria-hidden` and `display: none`; `toBeVisible`
 *   tests those *and* `opacity`. So the query finds the element and the assertion then refuses
 *   it — which reads like nonsense until you know that only an ancestor's opacity can do it.
 * * **The failure prints the element with no children**, because jest-dom prints
 *   `element.cloneNode(false)` — a *shallow* clone. An empty `<button />` in the message is the
 *   printer, never evidence that the content had not arrived.
 *
 * Two CI runs pin it, and the pair is the proof it was never anyone's diff: run 32337273661
 * failed `CardDetailPane.test.tsx > the foil view > is a view again…` on a feature branch, and
 * run 32330052897 failed `CardDetailPane.stories.tsx > Legalities plays` on **`main`**.
 *
 * Running the batch inline closes the gap: the final keyframe is applied during the layout
 * effect that starts the animation, so a `motion` element's `initial` is never observable
 * after the commit and no assertion can lose the race. `keepAlive` work — the continuous
 * loops, which are the ones that would recurse forever — is left on the real frame loop.
 * Verified by delaying every `requestAnimationFrame` in the suite to **500ms**, 30× worse than
 * a starved runner: with this the whole class passes, without it eight tests fail.
 */
const inline =
  (scheduled: typeof frame.update): typeof frame.update =>
  (process, keepAlive = false, immediate = false) => {
    if (keepAlive) return scheduled(process, keepAlive, immediate);
    process(frameData);
    return process;
  };
// The two steps a skipped animation passes through: `update` carries the final keyframe onto
// the motion value, `render` is what writes it to the element.
frame.update = inline(frame.update);
frame.render = inline(frame.render);

// Testing Library only registers its own `afterEach(cleanup)` when Vitest runs with
// `globals: true`, which this project does not. Without it every render stacks up in the
// same `document.body` and the second test in a file sees two of everything.
afterEach(cleanup);

// `@/lib/bulkUndo` is module state a test's import or bulk remove writes (issue #555), and one
// test's offer would otherwise be the next test's Undo button — `store-state-leaks-between-tests`
// read forward. Tests that assert on offers still reset it themselves before they start.
afterEach(resetBulkUndo);

// `@/lib/viewMemory` is the same kind of module state (issue #908): a search page a test left
// narrowed would otherwise open narrowed in the next test that mounts it.
afterEach(resetViewMemory);

// The Packs page's marketplace pick (issue #1446) is kept in `localStorage` and a store over it:
// a pick one test made would otherwise be what the next test's page priced at.
afterEach(resetPackMarketplaces);
// Its sell percentage and minimum too, kept the same way and for the same reason.
afterEach(resetPackReduced);
// A draft's deck-or-sideboard split (issue #1471), kept the same way and for the same reason.
afterEach(resetSideboard);
// The draft pick screen's pool layout (issue #1474), kept the same way: a test that put the pool in
// the side tray would otherwise open the next test's draft with it there.
afterEach(resetDraftTrayLayout);
// Which list each deck tile's `THEORY | ACTUAL` chip shows (issue #1769), kept the same way.
afterEach(resetTileLists);

// `@/lib/notifications` too: a toast one test raised would otherwise be on screen, and in the
// inbox, of the next.
afterEach(resetNotifications);

// `@/lib/work` too: a piece of work one test left running would hold the next test's busy pill,
// header line and `data-busy` cursor up — and its timers would fire into that test.
afterEach(resetWork);

/**
 * **A file that scrolled a virtualised list waits out the scroll's trailing timer before its
 * environment goes.** `@tanstack/virtual-core` answers every `scroll` event with a debounced
 * is-scrolling reset — `isScrollingResetDelay`, 150ms — on a plain Node timer, and neither
 * `unmount()` nor Testing Library's `cleanup` cancels it. Fired inside the file it updates an
 * unmounted component and nothing happens. Fired after the jsdom environment has been torn down,
 * React's `resolveUpdatePriority` reads `window` and the run fails with an unhandled
 * `ReferenceError: window is not defined`, attributed to whichever file was last on the worker —
 * with every test green.
 *
 * It is a race on the file's last 150ms, which is why it stayed latent on one serial runner and
 * surfaced the first time CI split the suite into shards (PR #581, `CardGrid.shelves.test.tsx`).
 * Reproduced by scrolling a `useVirtualizer` list, unmounting it and deleting `window` for 250ms:
 * the same stack, frame for frame. Only a file that dispatched a `scroll` pays the wait, and it
 * pays it once — scroll events do not bubble, so the listener captures on `document`.
 */
let scrolled = false;
document.addEventListener("scroll", () => (scrolled = true), { capture: true });
afterAll(async () => {
  if (scrolled) await new Promise((resolve) => setTimeout(resolve, 200));
});

/**
 * **The test's window is the focused one, the way a browser's is while a reader is in it.**
 * jsdom answers `document.hasFocus()` with "is anything focused": after a bare `el.blur()`, or a
 * press on non-focusable content, it says `false`. A browser keeps saying `true` in both cases and
 * says `false` only when the window itself deactivates (Alt+Tab). `blurLeftTheWindow`
 * (`lib/focus.ts`, issue #1571) reads that difference, so under jsdom's answer every "blur that
 * left the caret nowhere" in the suite looked like the window going away and closed nothing.
 * A test about the window losing focus spies on `document.hasFocus` itself.
 */
Document.prototype.hasFocus = () => true;

// jsdom has no layout engine and no ResizeObserver. The card grid measures its container
// to decide how many columns fit, so without this every grid test renders nothing — and
// `@tanstack/react-virtual` observes its scroll element with one too.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// jsdom has no layout, so it answers no questions about what is at a point either — and the
// drag auto-scroller asks one on every frame of a drag (`pragmatic-drag-and-drop-auto-scroll`
// looks through what is under the pointer to find the scroller it should move). An
// unimplemented method there throws outside every test's stack: an unhandled error that fails
// the run without failing an assertion. Nothing is under a pointer in a window with no layout,
// and that is what this answers — the auto-scroll itself is the live CDP pass's to prove.
document.elementsFromPoint ??= () => [];

// jsdom implements no pointer capture either, and the deck editor's search panel resizes with
// it: the handle captures on `pointerdown` so the drag survives the pointer leaving a 9px strip
// that is *moving away from it*, and releases on `pointerup`. An unimplemented method there
// throws inside the event handler, so a resize test would fail on the API rather than on the
// behaviour. `??=`, so a jsdom that grows a real implementation is used instead of this.
Element.prototype.setPointerCapture ??= () => {};
Element.prototype.releasePointerCapture ??= () => {};

// The four globals `@dnd-kit/dom` needs and jsdom does not have. Each of them throws *outside*
// a test's stack — an unhandled error that fails the run without failing an assertion — so they
// read as the library being broken rather than as the environment being thin. `??=` throughout,
// so a jsdom that grows a real implementation is preferred to any of these. The whole reading,
// including the fifth thing no shim fixes, is in `docs/reference/frontend-design.md`.
//
// dnd-kit's `PositionObserver` constructs one of these per element it tracks during a drag.
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;

// The **singular** one, which is a different method from the `elementsFromPoint` above: that is
// pragmatic-dnd's auto-scroller asking what is under the pointer, this is dnd-kit's `Scroller`
// asking which single element is.
document.elementFromPoint ??= () => null;

// jsdom implements no WAAPI. dnd-kit's `DOMRectangle` force-finishes running animations before
// it measures — so this one is on the path to every rectangle, not only to the drag preview —
// and its `Feedback` plugin animates that preview.
document.getAnimations ??= () => [];
Element.prototype.getAnimations ??= () => [];
Element.prototype.animate ??= (() => ({
  finish() {},
  cancel() {},
  play() {},
  pause() {},
  addEventListener() {},
  removeEventListener() {},
  finished: Promise.resolve(),
  effect: null,
})) as unknown as typeof Element.prototype.animate;

// `Feedback` asks this about `prefers-reduced-motion`. Answering `false` is the honest default
// for a suite: `MotionGlobalConfig.skipAnimations` above is how this project takes motion out of
// a test, and it does it without lying to a component about the reader's setting.
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

/**
 * **Every element is a clipping ancestor in jsdom, and that is what makes every dnd-kit drop
 * target invisible.**
 *
 * dnd-kit clamps an element's visible rectangle against each ancestor whose `isOverflowVisible`
 * is false, and that predicate reads
 * `overflow === "visible" && overflowX === "visible" && overflowY === "visible"`. **jsdom answers
 * the empty string for all three, on every element** — it implements no cascade for the property
 * and loads no stylesheet — so every ancestor counts as clipping, each one's own
 * `getBoundingClientRect()` is `0×0`, and a target a test has carefully measured comes back with
 * zero area. A zero-area element is invisible, an invisible droppable never gets a shape, and a
 * droppable with no shape can never be collided with — while its registration is correct, its
 * `accepts()` answers true, and `operation.target` is `null` on every single frame. It reads
 * exactly like a drop target that does not work.
 *
 * `visible` is the CSS initial value and is what a real browser reports for a plain `<div>`, so
 * this is jsdom being incomplete rather than jsdom disagreeing. Only the empty answer is
 * replaced; anything that really set the property keeps what it set.
 *
 * **What it costs is worth naming: no test can see a clipping ancestor.** That is not a loss,
 * because jsdom applies no stylesheet — a `overflow-y-auto` class computes to the empty string
 * here just like everything else — so the alternative was not "the suite models clipping" but
 * "the suite models it wrongly, as clipping everywhere". Whether a real scroller cuts a drop
 * target off stays the live pass's to prove, alongside every other question about layout.
 */
const computedStyle = window.getComputedStyle.bind(window);
window.getComputedStyle = ((element: Element, pseudo?: string | null) => {
  const styles = computedStyle(element, pseudo);
  for (const property of ["overflow", "overflowX", "overflowY"] as const) {
    if (styles[property] === "") {
      Object.defineProperty(styles, property, { value: "visible", configurable: true });
    }
  }
  return styles;
}) as typeof window.getComputedStyle;
