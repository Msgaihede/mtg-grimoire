import { create } from "zustand";
import type { DeckVariant } from "@/lib/ipc";

/**
 * Which list each theory deck's **tile** shows — the gallery's `THEORY | ACTUAL` chip (issue
 * #1769).
 *
 * **Its own choice, and never the deck's `lastVariant`.** The chip used to write
 * `decks.last_variant`, the editor's memory of which list it is on, so turning a tile to Theory
 * opened the deck on Theory, and switching the editor to Theory turned the tile. The two are
 * separate things: the editor's switch is how the deck is *worked on*, and the chip is only which
 * list's figures the tile *reads* — the count, the size verdict, the colour bar and the `Cards`
 * sort. Neither now moves the other.
 *
 * **A display preference, so per device and never synced**: remembered across launches in
 * `localStorage`, the arrangement `lib/volume.ts` argues. A deck the reader has not turned shows
 * its Actual list. A host that refuses the store keeps the choices for the session. Every window
 * adopts a change made in another through the `storage` event.
 */
export const TILE_LISTS_KEY = "grimoire.deckTileLists";

function readTheoryTiles(): ReadonlySet<number> {
  try {
    const stored = window.localStorage.getItem(TILE_LISTS_KEY);
    if (stored === null) return new Set();
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is number => Number.isInteger(id)));
  } catch {
    return new Set();
  }
}

function writeTheoryTiles(theory: ReadonlySet<number>): void {
  try {
    if (theory.size === 0) window.localStorage.removeItem(TILE_LISTS_KEY);
    else window.localStorage.setItem(TILE_LISTS_KEY, JSON.stringify([...theory]));
  } catch {
    // Kept for the session.
  }
}

interface TileLists {
  /** The decks whose tile is turned to its theory list; every other tile shows Actual. */
  theory: ReadonlySet<number>;
  /** Turn a deck's tile to its other list. */
  toggle: (deckId: number) => void;
}

/**
 * The store. Subscribe with a selector — `useTileLists((s) => s.theory)` for a whole wall, or
 * {@link useTileListOf} for one tile — so a component re-renders when a chip is pressed.
 */
export const useTileLists = create<TileLists>((set, get) => ({
  theory: readTheoryTiles(),
  toggle: (deckId) => {
    const theory = new Set(get().theory);
    if (theory.has(deckId)) theory.delete(deckId);
    else theory.add(deckId);
    writeTheoryTiles(theory);
    set({ theory });
  },
}));

/** The list a deck's tile chip is turned to, read now — for a caller outside React. */
export function tileChoice(deckId: number): DeckVariant {
  return useTileLists.getState().theory.has(deckId) ? "theory" : "live";
}

/** {@link tileChoice}, subscribed: the component re-renders when this deck's chip is pressed. */
export function useTileListOf(deckId: number): DeckVariant {
  return useTileLists((s) => (s.theory.has(deckId) ? "theory" : "live"));
}

/** Forget every tile's choice — for tests, so a chip one test pressed does not turn the next's. */
export function resetTileLists(): void {
  writeTheoryTiles(new Set());
  useTileLists.setState({ theory: new Set() });
}

/** Another window on this device turned a tile: take it. `null` is a cleared store. */
function adopt(e: StorageEvent): void {
  if (e.key !== TILE_LISTS_KEY && e.key !== null) return;
  useTileLists.setState({ theory: readTheoryTiles() });
}

try {
  window.addEventListener("storage", adopt);
} catch {
  // No window to listen on: nothing to adopt.
}
