import { draftProduct, openBooster, type ColorsOf } from "@/features/draft/booster/open";
import type { Rng } from "@/features/draft/booster/rng";
import { COMMANDER_DECK_SIZE, MIN_DECK_SIZE } from "@/features/draft/deckSize";
import { parseDecklist } from "@/features/transfer/import/parse";
import type {
  BoosterProduct,
  BoosterSet,
  BoosterSetSummary,
  DraftSeatSetup,
  ImportResolveLine,
  ImportResolveRow,
  DraftMode,
  LobbyPeer,
  PlaytestDifficulty,
  PodFormat,
} from "@/lib/ipc";

/**
 * The table a draft is dealt to, and the boosters on it — the page's half of a draft
 * (`docs/superpowers/specs/2026-10-29-draft-and-packs-design.md` §3–§4: **the page makes the
 * boosters** and hands Rust printing ids).
 *
 * Pure, and seeded through `rng`, so a suite can say exactly which packs a setup deals.
 */

/** Every table a draft is dealt to has eight seats: the reader, and people or bots in the rest. */
export const TABLE_SEATS = 8;

/** The least a deck built from a drafted pool must hold: Limited's 40, a Commander draft's 60. */
export { COMMANDER_DECK_SIZE, MIN_DECK_SIZE };

/** Boosters a draft opens per seat, and the sealed pool's six. */
export const DRAFT_PACKS = 3;
export const SEALED_PACKS = 6;

/** How many seats a table may have, and how many it starts with. */
export interface SeatRange {
  min: number;
  max: number;
  start: number;
}

/**
 * The seats each kind of table allows — draft-core's own bounds (spec §4a): a booster draft 2–8,
 * a Commander draft 3–8 (you and three bots by default), a Winston draft 2–4 (a pod's; a solo
 * Winston is you and one bot).
 */
export const POD_SEATS: Record<PodFormat, SeatRange> = {
  booster: { min: 2, max: TABLE_SEATS, start: TABLE_SEATS },
  commander: { min: 3, max: TABLE_SEATS, start: 4 },
  winston: { min: 2, max: 4, start: 2 },
};

/** A solo Winston draft: you and one bot. */
export const WINSTON_SEATS = 2;

/** The least a deck must hold, by what is drafted: 60 for a Commander draft, else Limited's 40. */
export function minDeckSizeFor(mode: DraftMode, podFormat: PodFormat = "booster"): number {
  return mode === "commander" || (mode === "pod" && podFormat === "commander")
    ? COMMANDER_DECK_SIZE
    : MIN_DECK_SIZE;
}

/**
 * The sets a Commander draft is built for — Commander Legends and Commander Legends: Battle for
 * Baldur's Gate, whose draft boosters hold legends enough to find a commander in three packs.
 * Offered first on a Commander draft's set wall; any set's booster is still allowed.
 */
export const COMMANDER_SETS: readonly string[] = ["cmr", "clb"];

/**
 * `sets` with the ones `codes` names moved to the front, in `codes`' order, and the rest in theirs.
 * A code the list does not hold is passed over — MTGJSON may not list it.
 */
export function suggestedFirst(
  sets: readonly BoosterSetSummary[],
  codes: readonly string[],
): BoosterSetSummary[] {
  const wanted = codes.map((c) => c.toLowerCase());
  const front = wanted.flatMap((code) => sets.filter((s) => s.code.toLowerCase() === code));
  return [...front, ...sets.filter((s) => !wanted.includes(s.code.toLowerCase()))];
}

/** The bots' skill, in the Playtesting setup's words and order (`PlaytestSetup`'s `DIFFICULTIES`,
 *  spelled again here so the Draft chunk does not import the Playtesting one to read five words). */
export const DIFFICULTIES: readonly { id: PlaytestDifficulty; label: string }[] = [
  { id: "veryEasy", label: "Very easy" },
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
  { id: "veryHard", label: "Very hard" },
];

export const DEFAULT_DIFFICULTY: PlaytestDifficulty = "medium";

export function difficultyLabel(id: PlaytestDifficulty): string {
  return DIFFICULTIES.find((d) => d.id === id)?.label ?? id;
}

/** A fresh name for a draft — the page's `draft: u64`, as Playtesting's `game` is a number. */
export function freshDraftName(): number {
  return Date.now();
}

/** The reader at seat 0 and bots in the rest: `You`, `Bot 1` … `Bot 7`. */
export function soloSeats(count: number = TABLE_SEATS): DraftSeatSetup[] {
  return Array.from({ length: count }, (_, seat) =>
    seat === 0
      ? { name: "You", bot: false, peer: null }
      : { name: `Bot ${seat}`, bot: true, peer: null },
  );
}

/**
 * A pod's table: the host, each guest who is in the room now, and bots in the seats left over.
 * A guest who dropped before the start gets no seat — the host cannot pass a pack to someone who
 * is not there, and a bot takes the place.
 */
export function podSeats(
  hostName: string,
  peers: readonly LobbyPeer[],
  count: number = TABLE_SEATS,
): DraftSeatSetup[] {
  const people: DraftSeatSetup[] = [
    { name: hostName, bot: false, peer: null },
    ...peers.filter((p) => p.online).map((p) => ({ name: p.name, bot: false, peer: p.peer })),
  ].slice(0, count);
  let bot = 0;
  while (people.length < count) {
    bot += 1;
    people.push({ name: `Bot ${bot}`, bot: true, peer: null });
  }
  return people;
}

/** "Reality Fracture · Lorwyn Eclipsed · The Hobbit" — each set once, in the order first opened. */
export function setsLabel(names: readonly string[]): string {
  return [...new Set(names)].join(" · ");
}

/**
 * One booster per seat per round, from each round's set's draft product. `rounds[r]` is the set
 * round `r` opens; the answer is `[seat][round]` → printing ids, in the order each was opened.
 *
 * Throws a sentence when a set has nothing to draft from (MTGJSON lists no play or draft booster).
 */
export function dealSetPacks(rounds: readonly BoosterSet[], seats: number, rng: Rng): string[][][] {
  const products = rounds.map((set) => {
    const product = draftProduct(set);
    if (product === null) throw new Error(`${set.name} has no boosters to draft.`);
    const colors = new Map(set.cards.map((c) => [c.cardId, c.colors]));
    return {
      product: playable(product, set),
      colorsOf: (cardId: string) => colors.get(cardId) ?? null,
    };
  });
  const packs: string[][][] = Array.from({ length: seats }, () => []);
  // Round by round, seat by seat — the order a table opens them in, so one seed always deals one
  // table whatever the seat count.
  for (const { product, colorsOf } of products) {
    for (let seat = 0; seat < seats; seat += 1) {
      packs[seat].push(openBooster(product, rng, colorsOf).map((c) => c.cardId));
    }
  }
  return packs;
}

/**
 * A chaos draft's sets (issue #1771): `count` draws from `pool`, each on its own and repeats
 * allowed — `[seat][round]` once the caller cuts them by seat (`chaosTable`). Throws a sentence
 * when the pool is empty.
 */
export function drawChaosSets<T>(pool: readonly T[], count: number, rng: Rng): T[] {
  if (pool.length === 0) throw new Error("There are no sets to draw a chaos draft from.");
  return Array.from({ length: count }, () => pool[Math.floor(rng() * pool.length)]);
}

/** How long ago a chaos draft's sets may have been released, as its setup offers it. */
export type ChaosEra = "any" | "decade" | "recent";

export const CHAOS_ERAS: readonly { id: ChaosEra; label: string }[] = [
  { id: "any", label: "Any year" },
  { id: "decade", label: "Last 10 years" },
  { id: "recent", label: "Last 5 years" },
];

/**
 * The sets a chaos draft draws from: every booster set on the wall released in `era`, counted back
 * from `today` (`YYYY-MM-DD`). An undated set is kept only for `any`.
 */
export function chaosPool(
  sets: readonly BoosterSetSummary[],
  era: ChaosEra,
  today: string,
): BoosterSetSummary[] {
  if (era === "any") return [...sets];
  const back = era === "decade" ? 10 : 5;
  const since = `${Number(today.slice(0, 4)) - back}${today.slice(4, 10)}`;
  return sets.filter((s) => s.releaseDate !== null && s.releaseDate >= since);
}

/**
 * A chaos draft's boosters: `table[seat][round]` is the set that seat opens that round, each from
 * its own draft product (`draftProduct`, as every draft is dealt). Opened round by round, seat by
 * seat, as `dealSetPacks` does, so one seed always deals one table. The answer is
 * `[seat][round]` → printing ids.
 *
 * Throws a sentence when a set has nothing to draft from — the caller draws only from sets it has
 * checked (`draftable`).
 */
export function dealChaosPacks(table: readonly (readonly BoosterSet[])[], rng: Rng): string[][][] {
  const products = new Map<string, { product: BoosterProduct; colorsOf: ColorsOf }>();
  const productOf = (set: BoosterSet) => {
    const known = products.get(set.code);
    if (known !== undefined) return known;
    const product = draftProduct(set);
    if (product === null) throw new Error(`${set.name} has no boosters to draft.`);
    const colors = new Map(set.cards.map((c) => [c.cardId, c.colors]));
    const made = {
      product: playable(product, set),
      colorsOf: (cardId: string) => colors.get(cardId) ?? null,
    };
    products.set(set.code, made);
    return made;
  };
  const rounds = table[0]?.length ?? 0;
  const packs: string[][][] = table.map(() => []);
  for (let round = 0; round < rounds; round += 1) {
    for (let seat = 0; seat < table.length; seat += 1) {
      const { product, colorsOf } = productOf(table[seat][round]);
      packs[seat].push(openBooster(product, rng, colorsOf).map((c) => c.cardId));
    }
  }
  return packs;
}

/** Whether a chaos draft can open `set`: MTGJSON lists a play or draft booster of it. */
export function draftable(set: BoosterSet): boolean {
  return draftProduct(set) !== null;
}

/** "Chaos Draft · 17 sets" — what *Draft in progress* calls a chaos draft. */
export function chaosLabel(table: readonly (readonly { code: string }[])[]): string {
  const sets = new Set(table.flat().map((s) => s.code));
  return `Chaos Draft · ${sets.size === 1 ? "1 set" : `${sets.size} sets`}`;
}

/**
 * `product` without the cards this corpus lacks (`inCorpus: false`). The draft is played on the
 * corpus's facts — the engine refuses a printing it cannot read — so a card MTGJSON knows and this
 * corpus does not yet is left off its sheet, and its weight with it, rather than failing the deal.
 */
export function playable(product: BoosterProduct, set: BoosterSet): BoosterProduct {
  const unknown = new Set(set.cards.filter((c) => !c.inCorpus).map((c) => c.cardId));
  if (unknown.size === 0) return product;
  const sheets = product.sheets.map((sheet) => {
    const cards = sheet.cards.filter((c) => !unknown.has(c.cardId));
    return cards.length === sheet.cards.length
      ? sheet
      : { ...sheet, cards, totalWeight: cards.reduce((sum, c) => sum + c.weight, 0) };
  });
  return { ...product, sheets };
}

/** Fisher–Yates over a copy, on `rng`. */
export function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface CubeShape {
  seats: number;
  packs: number;
  packSize: number;
}

/**
 * A cube's boosters: the list shuffled, then `packs × seats` boosters of `packSize` dealt off the
 * top — round by round, seat by seat. Throws a sentence when the list is too short to deal.
 */
export function dealCube(cards: readonly string[], shape: CubeShape, rng: Rng): string[][][] {
  const need = shape.seats * shape.packs * shape.packSize;
  if (cards.length < need) {
    throw new Error(
      `${shape.seats} seats × ${shape.packs} packs × ${shape.packSize} cards needs ${need} cards. The list has ${cards.length}.`,
    );
  }
  const deck = shuffled(cards, rng);
  const packs: string[][][] = Array.from({ length: shape.seats }, () => []);
  let next = 0;
  for (let round = 0; round < shape.packs; round += 1) {
    for (let seat = 0; seat < shape.seats; seat += 1) {
      packs[seat].push(deck.slice(next, next + shape.packSize));
      next += shape.packSize;
    }
  }
  return packs;
}

/** A cube list read: the lines to resolve (with their counts), and the lines nothing could read. */
export interface CubeList {
  lines: { quantity: number; resolve: ImportResolveLine }[];
  unreadable: string[];
}

/**
 * Read a pasted cube — `1 Lightning Bolt` per line, `(SET) 123` hints allowed — with the
 * importer's own parser (`features/transfer/import/parse.ts`), so a list pasted from Moxfield,
 * Arena or a CubeCobra export reads here exactly as it does in Import. A bare `Lightning Bolt`
 * with no count reads as one, which is how most cube lists are written.
 */
export function readCubeList(text: string): CubeList {
  const parsed = parseDecklist(text);
  return {
    lines: parsed.lines.map((line) => ({
      quantity: line.quantity,
      resolve: {
        name: line.name,
        setCode: line.setCode,
        collectorNumber: line.collectorNumber,
        lang: null,
      },
    })),
    unreadable: parsed.issues.map((issue) => issue.raw.trim()).filter((raw) => raw !== ""),
  };
}

/** The resolver's answer joined back to the list: every copy as a printing id, and the names
 *  nothing matched (each once). */
export function cubeCards(
  list: CubeList,
  rows: readonly ImportResolveRow[],
): { cardIds: string[]; unresolved: string[] } {
  const cardIds: string[] = [];
  const unresolved: string[] = [];
  for (const row of rows) {
    const line = list.lines[row.index];
    if (line === undefined) continue;
    if (row.matched === null) {
      if (!unresolved.includes(line.resolve.name)) unresolved.push(line.resolve.name);
      continue;
    }
    for (let n = 0; n < line.quantity; n += 1) cardIds.push(row.matched.cardId);
  }
  return { cardIds, unresolved };
}
