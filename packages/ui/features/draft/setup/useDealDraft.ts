import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { mulberry32, randomSeed } from "@/features/draft/booster/rng";
import { boosterSetKey } from "@/features/draft/sets";
import {
  ipc,
  type BoosterSet,
  type BoosterSetSummary,
  type DraftMode,
  type DraftSeatSetup,
  type DraftSetup,
  type PlaytestDifficulty,
  type PodFormat,
} from "@/lib/ipc";
import {
  chaosLabel,
  dealChaosPacks,
  dealCube,
  dealSetPacks,
  draftable,
  DRAFT_PACKS,
  drawChaosSets,
  minDeckSizeFor,
  setsLabel,
  soloSeats,
  type CubeShape,
} from "./deal";

/**
 * What a set-booster draft is dealt from: a set per round, the bots' skill, and the table. Every
 * set mode deals the same `[seat][round]` boosters — a Winston draft's host shuffles them into its
 * stack — so only the seat count and the deck's floor differ.
 */
export interface SetDraftChoice {
  mode: Extract<DraftMode, "quick" | "sealed" | "pod" | "commander" | "winston">;
  rounds: readonly BoosterSetSummary[];
  difficulty: PlaytestDifficulty;
  seats?: DraftSeatSetup[];
  /** What a pod drafts; ignored (sent as `"booster"`) for every other mode. */
  podFormat?: PodFormat;
}

export interface CubeDraftChoice {
  name: string;
  cardIds: readonly string[];
  shape: CubeShape;
  difficulty: PlaytestDifficulty;
  minDeckSize: number;
}

/** What a chaos draft is dealt from (issue #1771): the sets it may draw, the bots' skill, the table. */
export interface ChaosDraftChoice {
  pool: readonly BoosterSetSummary[];
  difficulty: PlaytestDifficulty;
  seats?: DraftSeatSetup[];
}

/** How many times a chaos draft draws again for a set it cannot open, before it settles for the
 *  sets it could. */
const CHAOS_REDRAWS = 3;

/**
 * The deal, as a `DraftSetup` the host takes: the boosters opened here (spec §3, one generator for
 * Packs and Draft), the bots' dice, the table. **Nothing is started** — the caller hands the setup
 * to `draft_start` or, for a pod, `lobby_start`.
 *
 * A set's booster data is read through `useBoosterSet`'s own cache entry (`boosterSetKey`), so a set
 * the reader opened on the Packs page is not fetched again, and the reverse. A failure rejects with
 * the host's sentence, or the deal's own (a set with no booster to draft from, a cube too short).
 */
export function useDealDraft(): {
  dealSets: (choice: SetDraftChoice) => Promise<DraftSetup>;
  dealCubeDraft: (choice: CubeDraftChoice) => DraftSetup;
  dealChaos: (choice: ChaosDraftChoice) => Promise<DraftSetup>;
} {
  const client = useQueryClient();

  const boosterSet = useCallback(
    (code: string) =>
      client.fetchQuery({
        queryKey: boosterSetKey(code),
        queryFn: () => ipc.packsBoosterSet(code, false),
        staleTime: Infinity,
        retry: false,
      }),
    [client],
  );

  const dealSets = useCallback(
    async (choice: SetDraftChoice): Promise<DraftSetup> => {
      const codes = [...new Set(choice.rounds.map((s) => s.code))];
      const fetched = await Promise.all(codes.map(boosterSet));
      const byCode = new Map<string, BoosterSet>(codes.map((code, i) => [code, fetched[i]]));
      const seats = choice.seats ?? soloSeats();
      const podFormat: PodFormat =
        choice.mode === "pod" ? (choice.podFormat ?? "booster") : "booster";
      const seed = randomSeed();
      const rng = mulberry32(seed);
      const packs = dealSetPacks(
        choice.rounds.map((s) => byCode.get(s.code) as BoosterSet),
        seats.length,
        rng,
      );
      return {
        mode: choice.mode,
        difficulty: choice.difficulty,
        seed,
        label: setsLabel(choice.rounds.map((s) => s.name)),
        seats,
        packs,
        packSets: choice.rounds.map((s) => s.code.toUpperCase()),
        minDeckSize: minDeckSizeFor(choice.mode, podFormat),
        podFormat,
      };
    },
    [boosterSet],
  );

  const dealCubeDraft = useCallback((choice: CubeDraftChoice): DraftSetup => {
    const seed = randomSeed();
    const packs = dealCube(choice.cardIds, choice.shape, mulberry32(seed));
    return {
      mode: "cube",
      difficulty: choice.difficulty,
      seed,
      label: choice.name.trim() || "Cube",
      seats: soloSeats(choice.shape.seats),
      packs,
      packSets: Array.from({ length: choice.shape.packs }, () => ""),
      minDeckSize: choice.minDeckSize,
      podFormat: "booster",
    };
  }, []);

  /**
   * A chaos draft: every seat's every booster from a set drawn at random from the pool, so the
   * table opens a different mix each round. A drawn set that cannot be opened — MTGJSON lists no
   * play or draft booster of it, or its file could not be read — is struck from the pool and its
   * boosters drawn again, up to {@link CHAOS_REDRAWS} times; after that they are drawn from the
   * sets that did open. Only the sets drawn are fetched, never the whole wall.
   */
  const dealChaos = useCallback(
    async (choice: ChaosDraftChoice): Promise<DraftSetup> => {
      const seats = choice.seats ?? soloSeats();
      const seed = randomSeed();
      const rng = mulberry32(seed);
      const opened = new Map<string, BoosterSet>();
      const refused = new Set<string>();
      let firstFailure: unknown = null;
      let draws = drawChaosSets(choice.pool, seats.length * DRAFT_PACKS, rng);
      for (let attempt = 0; attempt <= CHAOS_REDRAWS; attempt += 1) {
        const wanted = [...new Set(draws.map((s) => s.code))].filter(
          (code) => !opened.has(code) && !refused.has(code),
        );
        const answers = await Promise.allSettled(wanted.map(boosterSet));
        answers.forEach((answer, i) => {
          if (answer.status === "fulfilled" && draftable(answer.value)) {
            opened.set(wanted[i], answer.value);
          } else {
            if (answer.status === "rejected" && firstFailure === null) firstFailure = answer.reason;
            refused.add(wanted[i]);
          }
        });
        if (draws.every((s) => opened.has(s.code))) break;
        const left = choice.pool.filter((s) => !refused.has(s.code));
        if (left.length === 0 || attempt === CHAOS_REDRAWS) {
          const good = choice.pool.filter((s) => opened.has(s.code));
          if (good.length === 0) {
            if (firstFailure !== null) throw firstFailure;
            throw new Error("None of the sets drawn has a booster to draft.");
          }
          draws = draws.map((s) => (opened.has(s.code) ? s : drawChaosSets(good, 1, rng)[0]));
          break;
        }
        draws = draws.map((s) => (opened.has(s.code) ? s : drawChaosSets(left, 1, rng)[0]));
      }
      const table = seats.map((_, seat) =>
        draws.slice(seat * DRAFT_PACKS, (seat + 1) * DRAFT_PACKS),
      );
      const packs = dealChaosPacks(
        table.map((round) => round.map((s) => opened.get(s.code) as BoosterSet)),
        rng,
      );
      return {
        mode: "chaos",
        difficulty: choice.difficulty,
        seed,
        label: chaosLabel(table),
        seats,
        packs,
        // No round is one set's: each seat opens its own.
        packSets: Array.from({ length: DRAFT_PACKS }, () => ""),
        minDeckSize: minDeckSizeFor("chaos"),
        podFormat: "booster",
        seatSets: table.map((round) => round.map((s) => s.code.toUpperCase())),
      };
    },
    [boosterSet],
  );

  return { dealSets, dealCubeDraft, dealChaos };
}
