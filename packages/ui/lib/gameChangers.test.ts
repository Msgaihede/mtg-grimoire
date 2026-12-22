import { describe, expect, it } from "vitest";
import {
  GAME_CHANGER_LABEL,
  gameChangerCategory,
  gameChangerHint,
  gameChangerLabel,
} from "./gameChangers";

describe("gameChangerCategory", () => {
  it.each([
    ["Cyclonic Rift", "Disruption"],
    ["Demonic Tutor", "Tutors"],
    ["Rhystic Study", "Resource Advantage"],
    ["Ancient Tomb", "Permanent Fast Mana"],
    ["Thassa's Oracle", "Combo Pieces"],
  ])("files %s under %s", (name, category) => {
    expect(gameChangerCategory(name)).toBe(category);
  });

  /** Wizards lists the front face; Scryfall's name, which is the app's, carries both. */
  it("reads a two-faced card by its front", () => {
    expect(gameChangerCategory("Tergrid, God of Fright // Tergrid's Lantern")).toBe("Disruption");
  });

  it("has no category for a card the list does not carry", () => {
    expect(gameChangerCategory("Consecrated Sphinx")).toBeNull();
  });
});

describe("the words", () => {
  it("name the category where there is one", () => {
    expect(gameChangerLabel("Demonic Tutor")).toBe("Game Changer: Tutors");
    expect(gameChangerHint("Demonic Tutor")).toBe(
      "Game Changer: Tutors. Counts toward the Commander bracket.",
    );
  });

  /** A card Wizards adds after this list was written is crowned by the synced column and must
   *  still be called what it is. */
  it("fall back to the bare fact", () => {
    expect(gameChangerLabel("Some Later Addition")).toBe(GAME_CHANGER_LABEL);
    expect(gameChangerLabel()).toBe(GAME_CHANGER_LABEL);
    expect(gameChangerHint()).toBe("Game Changer. Counts toward the Commander bracket.");
  });
});
