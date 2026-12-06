import { describe, expect, it } from "vitest";
import type { DeckRow } from "@/lib/ipc";
import { tileList } from "./deckCover";
import { TILE_LISTS_KEY, tileChoice, useTileLists } from "./tileLists";

const row = (over: Partial<DeckRow>) =>
  ({ id: 5, theoryEnabled: true, virtualOnly: false, lastVariant: "live", ...over }) as DeckRow;

/** The tile chip's own choice (issue #1769), apart from the deck's `lastVariant`. */
describe("tileLists", () => {
  it("shows Actual until the chip is turned, and turns back", () => {
    expect(tileChoice(5)).toBe("live");

    useTileLists.getState().toggle(5);
    expect(tileChoice(5)).toBe("theory");
    expect(JSON.parse(window.localStorage.getItem(TILE_LISTS_KEY)!)).toEqual([5]);

    useTileLists.getState().toggle(5);
    expect(tileChoice(5)).toBe("live");
    expect(window.localStorage.getItem(TILE_LISTS_KEY)).toBeNull();
  });

  it("is what a theory deck's tile reads, whatever list the editor was left on", () => {
    expect(tileList(row({ lastVariant: "theory" }))).toBe("live");

    useTileLists.getState().toggle(5);
    expect(tileList(row({ lastVariant: "live" }))).toBe("theory");
  });

  it("is never read for a deck that keeps no plan", () => {
    useTileLists.getState().toggle(5);

    expect(tileList(row({ theoryEnabled: false }))).toBe("live");
    expect(tileList(row({ theoryEnabled: false, virtualOnly: true }))).toBe("live");
  });
});
