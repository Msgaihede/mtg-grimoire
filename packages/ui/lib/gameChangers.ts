/**
 * What the app says about a Game Changer: the fact, and which of Wizards' five categories the card
 * is filed under (issue #1801).
 *
 * **The names below word a mark; they never decide one.** Whether a card *is* a Game Changer is
 * `cards.game_changer`, synced from Scryfall, and every crown is still drawn off that column alone.
 * Scryfall publishes no category, so the split is written out here from the list Wizards publishes.
 * The two can therefore drift, and each direction is harmless: a card added to the list since is
 * crowned and says plain `Game Changer`, and a name taken off it is never looked up.
 *
 * Source, read 2026-12-22 (59 cards):
 * https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026
 */
const CARDS_BY_CATEGORY = {
  Disruption: [
    "Aura Shards",
    "Braids, Cabal Minion",
    "Cyclonic Rift",
    "Drannith Magistrate",
    "Farewell",
    "Fierce Guardianship",
    "Force of Will",
    "Glacial Chasm",
    "Grand Arbiter Augustin IV",
    "Humility",
    "Narset, Parter of Veils",
    "Notion Thief",
    "Opposition Agent",
    "Orcish Bowmasters",
    "Teferi's Protection",
    "Tergrid, God of Fright",
    "The Tabernacle at Pendrell Vale",
  ],
  Tutors: [
    "Crop Rotation",
    "Demonic Consultation",
    "Demonic Tutor",
    "Enlightened Tutor",
    "Entomb",
    "Gamble",
    "Gifts Ungiven",
    "Imperial Seal",
    "Intuition",
    "Mystical Tutor",
    "Natural Order",
    "Survival of the Fittest",
    "Tainted Pact",
    "Vampiric Tutor",
    "Worldly Tutor",
  ],
  "Resource Advantage": [
    "Bolas's Citadel",
    "Field of the Dead",
    "Griselbrand",
    "Jeska's Will",
    "Mana Drain",
    "Necropotence",
    "Rhystic Study",
    "Seedborn Muse",
    "Smothering Tithe",
    "Sylvan Primordial",
    "The One Ring",
  ],
  "Permanent Fast Mana": [
    "Ancient Tomb",
    "Chrome Mox",
    "Gaea's Cradle",
    "Gemstone Caverns",
    "Grim Monolith",
    "Lion's Eye Diamond",
    "Mana Vault",
    "Mishra's Workshop",
    "Mox Amber",
    "Mox Diamond",
    "Mox Opal",
    "Serra's Sanctum",
  ],
  "Combo Pieces": ["Ad Nauseam", "Displacer Kitten", "Thassa's Oracle", "Underworld Breach"],
} as const satisfies Record<string, readonly string[]>;

/** One of the five groups, in Wizards' own words and capitals. */
export type GameChangerCategory = keyof typeof CARDS_BY_CATEGORY;

const CATEGORY_BY_NAME: ReadonlyMap<string, GameChangerCategory> = new Map(
  (Object.keys(CARDS_BY_CATEGORY) as GameChangerCategory[]).flatMap((category) =>
    CARDS_BY_CATEGORY[category].map((name) => [name, category] as const),
  ),
);

/** The fact with no category: a mark drawn for no card in particular, or one not on the list. */
export const GAME_CHANGER_LABEL = "Game Changer";

/**
 * The category a Game Changer is filed under, or `null` for a name the list does not carry.
 *
 * Read by the **front face**: Scryfall names a two-faced card `Tergrid, God of Fright // Tergrid's
 * Lantern`, and Wizards lists it by its front alone.
 */
export function gameChangerCategory(cardName: string): GameChangerCategory | null {
  return CATEGORY_BY_NAME.get(cardName.split(" // ")[0]) ?? null;
}

/**
 * `Game Changer: Tutors` — the short form, for an accessible name and for a clause in a sentence
 * about more than this. Only for a card already known to be a Game Changer.
 */
export function gameChangerLabel(cardName?: string): string {
  const category = cardName === undefined ? null : gameChangerCategory(cardName);
  return category === null ? GAME_CHANGER_LABEL : `${GAME_CHANGER_LABEL}: ${category}`;
}

/** The same with room to explain itself, for a pointer that has stopped over the crown. */
export function gameChangerHint(cardName?: string): string {
  return `${gameChangerLabel(cardName)}. Counts toward the Commander bracket.`;
}
