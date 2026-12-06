import { create } from "zustand";

/**
 * How the phone's deck page draws a deck's cards (issue #1779): **`wall`**, each pile a wall of
 * card tiles that a pinch makes denser or roomier, or **`list`**, each pile a column of compact
 * rows — the page as it was drawn from 2026-10-03 until the wall arrived.
 *
 * **The wall is the default**, the issue's ask: a deck is a thing a reader looks at before it is a
 * list they read, and the wall is what Search, the collection and the wishlist already draw on
 * this face. The list stays one press away, for the reader who wants a dozen names on a screen.
 */
export type DeckView = "wall" | "list";

/**
 * **One answer for every deck, remembered across launches in `localStorage`** — the page's own,
 * like `wallDensity.ts` beside it, and for its reason: it is how this reader likes to look at a
 * deck, not a fact about one deck, so a reader who prefers the list does not press it again on
 * every deck they open. Never synced and never a deck column: the desktop editor's view switch
 * (`DeckDesk`'s Stacks / Grid / Table / Text) answers a different question at a different width.
 *
 * A host that refuses the store (a private window) keeps the choice for the session, and a value
 * this build does not know is the default.
 */
const KEY = "grimoire.phone.deckView";

const DEFAULT_VIEW: DeckView = "wall";

function readView(): DeckView {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw === "wall" || raw === "list" ? raw : DEFAULT_VIEW;
  } catch {
    return DEFAULT_VIEW;
  }
}

interface DeckViewState {
  view: DeckView;
  setView: (view: DeckView) => void;
}

export const useDeckView = create<DeckViewState>((set) => ({
  view: readView(),
  setView: (view) => {
    try {
      window.localStorage.setItem(KEY, view);
    } catch {
      // Kept for the session.
    }
    set({ view });
  },
}));

/**
 * Back to the default, and nothing remembered — for a test, whose next test would otherwise open
 * every deck in the view this one left it in (the store outlives a test; `localStorage` outlives
 * the store).
 */
export function resetDeckView(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
  useDeckView.setState({ view: DEFAULT_VIEW });
}
