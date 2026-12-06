import { useId, useState, type JSX } from "react";
import { Play, Shuffle } from "lucide-react";
import { useBoosterSets } from "@/features/draft/sets";
import { ConfirmDialog } from "@/features/settings/ConfirmDialog";
import { FOCUS } from "@/lib/focus";
import {
  ipc,
  ipcError,
  type BoosterSetSummary,
  type DraftSaved,
  type DraftSetup,
  type DraftView,
  type PlaytestDifficulty,
} from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { viewMemory } from "@/lib/viewMemory";
import { MODE_TITLE } from "../pick/DraftSession";
import { hostsDraftingPod, POD_HOLDS_TABLE, whereOf } from "../table";
import {
  CHAOS_ERAS,
  chaosPool,
  type ChaosEra,
  COMMANDER_DECK_SIZE,
  COMMANDER_SETS,
  cubeCards,
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DRAFT_PACKS,
  freshDraftName,
  MIN_DECK_SIZE,
  POD_SEATS,
  readCubeList,
  SEALED_PACKS,
  soloSeats,
  TABLE_SEATS,
  WINSTON_SEATS,
} from "./deal";
import { AddPackWall, PackOrder } from "./PackOrder";
import {
  FIELD,
  FlowBar,
  InlineError,
  LABEL,
  PANEL,
  PrimaryButton,
  QUIET_BUTTON,
  Segmented,
  SeatPicker,
} from "./parts";
import { useDealDraft } from "./useDealDraft";

/** The modes the setup's tabs switch between. A pod has a lobby of its own (`lobby/`). */
export type SetupMode = "quick" | "sealed" | "cube" | "commander" | "winston" | "chaos";

/** The modes whose packs the reader chooses from sets — each with its own pack order. A chaos
 *  draft's packs are drawn, not chosen. */
type SetMode = Exclude<SetupMode, "cube" | "chaos">;

const TABS: readonly { id: SetupMode; label: string }[] = [
  { id: "quick", label: "Quick Draft" },
  { id: "sealed", label: "Sealed" },
  { id: "cube", label: "Cube Draft" },
  { id: "commander", label: "Commander" },
  { id: "winston", label: "Winston" },
  { id: "chaos", label: "Chaos" },
];

/** What the setup holds, for the window's life (`lib/viewMemory.ts`): a reader who drafts, builds,
 *  and comes back for another finds their packs and their cube list where they left them. */
interface SetupHeld {
  quick: BoosterSetSummary[];
  sealed: BoosterSetSummary[];
  commander: BoosterSetSummary[];
  winston: BoosterSetSummary[];
  /** A Commander draft's table: you and the bots, 3–8 seats. */
  commanderSeats: number;
  difficulty: PlaytestDifficulty;
  cube: CubeHeld;
  /** How far back a chaos draft's sets may go (issue #1771). */
  chaosEra: ChaosEra;
}

interface CubeHeld {
  name: string;
  seats: number;
  packs: number;
  packSize: number;
  minDeckSize: number;
  list: string;
}

const FRESH: SetupHeld = {
  quick: [],
  sealed: [],
  commander: [],
  winston: [],
  commanderSeats: POD_SEATS.commander.start,
  difficulty: DEFAULT_DIFFICULTY,
  chaosEra: "any",
  cube: {
    name: "",
    seats: TABLE_SEATS,
    packs: 3,
    packSize: 15,
    minDeckSize: MIN_DECK_SIZE,
    list: "",
  },
};

const memory = viewMemory<SetupHeld>("draft.setup");

/**
 * The Choose step for a draft against bots: Quick Draft (three boosters, any sets, repeats
 * allowed), Sealed (six boosters straight into the pool), Cube Draft (a pasted list, dealt into
 * boosters), Commander Draft (three boosters each round a table of 3–8, two cards a pick, a
 * 60-card deck — Commander Legends' sets first on the wall) and Winston Draft (you and one bot,
 * three boosters each shuffled by the host into one shared stack) and Chaos Draft (you and seven
 * bots, every booster from a set drawn at random — issue #1771). Start deals the boosters here
 * and hands them to the host (`draft_start`), and the page moves on to the pick screen with the
 * view it answers.
 *
 * **Start never puts a draft away unasked** (issue #1586): the app holds one draft, so a saved solo
 * draft is named in a question first, and while a pod this app hosts is drafting Start is refused
 * — its guests are answered from that one draft. Both are read at the press, not at mount.
 */
export function SetupScreen({
  mode,
  onMode,
  onBack,
  onStarted,
}: {
  mode: SetupMode;
  onMode: (mode: SetupMode) => void;
  onBack: () => void;
  onStarted: (draft: number, view: DraftView) => void;
}): JSX.Element {
  // Over `FRESH`, so a shape kept before a field was added (a hot reload) still has every field.
  const [held, setHeldState] = useState<SetupHeld>(() => ({ ...FRESH, ...memory.recall() }));
  const setHeld = (patch: Partial<SetupHeld>) =>
    setHeldState((cur) => {
      const next = { ...cur, ...patch };
      memory.keep(next);
      return next;
    });
  const setCube = (patch: Partial<CubeHeld>) => setHeld({ cube: { ...held.cube, ...patch } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A cube whose list named cards this corpus lacks: those names, and the cards it did find. */
  const [missing, setMissing] = useState<{ names: string[]; cardIds: string[] } | null>(null);
  /**
   * The tab the two answers above were given on, reset during render when it changes.
   *
   * Both are about the press on the tab the reader was on: a cube's unknown names and its
   * "Draft without them" deal a cube draft, so carried onto the Sealed tab they would be an alert
   * about a list that is not on screen and a button that deals something the tab does not offer.
   * During render rather than in an effect, so the next tab never paints one frame of them.
   */
  const [answeredMode, setAnsweredMode] = useState(mode);
  if (answeredMode !== mode) {
    setAnsweredMode(mode);
    setError(null);
    setMissing(null);
  }
  const { dealSets, dealCubeDraft, dealChaos } = useDealDraft();
  const boosterSets = useBoosterSets();
  const pool = chaosPool(boosterSets.sets, held.chaosEra, new Date().toISOString().slice(0, 10));

  const packsFor = mode === "sealed" ? SEALED_PACKS : DRAFT_PACKS;
  const setMode: SetMode = mode === "cube" || mode === "chaos" ? "quick" : mode;
  const chosen = held[setMode];
  const setChosen = (next: BoosterSetSummary[]) =>
    setHeld({ [setMode]: next } as Partial<SetupHeld>);

  const ready =
    mode === "cube"
      ? held.cube.list.trim() !== ""
      : mode === "chaos"
        ? pool.length > 0
        : chosen.length === packsFor;

  /** The start the reader is asked about, and the saved draft it would put away. */
  const [replacing, setReplacing] = useState<{
    saved: DraftSaved;
    deal: () => Promise<DraftSetup>;
  } | null>(null);

  /** Start, unless the table holds a draft in progress: then refused (a hosted pod) or asked. */
  const begin = async (deal: () => Promise<DraftSetup>) => {
    setBusy(true);
    setError(null);
    try {
      const [lobby, saved] = await Promise.all([ipc.lobbyState(), ipc.draftSaved()]);
      if (hostsDraftingPod(lobby)) {
        setError(POD_HOLDS_TABLE);
        setBusy(false);
        return;
      }
      if (saved !== null) {
        setReplacing({ saved, deal });
        setBusy(false);
        return;
      }
    } catch (e) {
      setError(ipcError(e));
      setBusy(false);
      return;
    }
    await run(deal);
  };

  /** Deal and start — the table's answer to a start the reader has agreed to. */
  const run = async (deal: () => Promise<DraftSetup>) => {
    setBusy(true);
    setError(null);
    try {
      const setup = await deal();
      const draft = freshDraftName();
      const view = await ipc.draftStart(setup, draft);
      onStarted(draft, view);
    } catch (e) {
      setError(ipcError(e));
      setBusy(false);
    }
  };

  const startCube = (cardIds: readonly string[]) =>
    begin(async () =>
      dealCubeDraft({
        name: held.cube.name,
        cardIds,
        shape: { seats: held.cube.seats, packs: held.cube.packs, packSize: held.cube.packSize },
        difficulty: held.difficulty,
        minDeckSize: held.cube.minDeckSize,
      }),
    );

  const start = async () => {
    setMissing(null);
    if (mode === "chaos") {
      await begin(() => dealChaos({ pool, difficulty: held.difficulty, seats: soloSeats() }));
      return;
    }
    if (mode !== "cube") {
      await begin(() =>
        dealSets({
          mode,
          rounds: chosen,
          difficulty: held.difficulty,
          // Sealed passes nothing, so it is dealt to the reader alone: six boosters, one seat
          // (the draft module's rule for `DraftKind::Sealed`). A quick draft is the full table,
          // a Commander draft the table the reader chose, a Winston draft the reader and a bot.
          seats:
            mode === "sealed"
              ? soloSeats(1)
              : mode === "commander"
                ? soloSeats(held.commanderSeats)
                : mode === "winston"
                  ? soloSeats(WINSTON_SEATS)
                  : soloSeats(),
        }),
      );
      return;
    }
    const list = readCubeList(held.cube.list);
    if (list.lines.length === 0) {
      setError("No cards found in the list. Write one per line, like “1 Lightning Bolt”.");
      return;
    }
    setBusy(true);
    setError(null);
    let found: ReturnType<typeof cubeCards>;
    try {
      // One call for the whole list — the importer's resolver (`import_resolve`).
      found = cubeCards(list, await ipc.importResolve(list.lines.map((l) => l.resolve)));
    } catch (e) {
      setError(ipcError(e));
      setBusy(false);
      return;
    }
    setBusy(false);
    if (found.unresolved.length > 0) {
      setMissing({ names: found.unresolved, cardIds: found.cardIds });
      return;
    }
    await startCube(found.cardIds);
  };

  return (
    <section className="flex h-full min-h-0 flex-col">
      <FlowBar title={MODE_TITLE[mode]} onBack={onBack} step="choose" />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-y-auto pb-6 pr-6 pt-3">
          <ModeTabs mode={mode} onMode={onMode} />
          {mode === "cube" ? (
            <CubeList value={held.cube.list} onChange={(list) => setCube({ list })} />
          ) : mode === "chaos" ? (
            <ChaosPool
              era={held.chaosEra}
              onEra={(chaosEra) => setHeld({ chaosEra })}
              pool={pool.length}
              loading={boosterSets.loading}
              error={boosterSets.error}
              onRetry={boosterSets.retry}
            />
          ) : (
            <AddPackWall
              chosen={chosen}
              max={packsFor}
              onChange={setChosen}
              suggested={mode === "commander" ? COMMANDER_SETS : undefined}
            />
          )}
        </div>
        <aside
          aria-label="Draft setup"
          className="flex w-[24rem] shrink-0 flex-col gap-6 overflow-y-auto border-l border-border bg-surface/45 px-6 pb-6 pt-3"
        >
          {mode !== "sealed" && (
            <Segmented
              label="Bot difficulty"
              options={DIFFICULTIES}
              value={held.difficulty}
              onPick={(difficulty) => setHeld({ difficulty })}
            />
          )}
          {mode === "commander" && (
            <SeatPicker
              range={POD_SEATS.commander}
              value={held.commanderSeats}
              onPick={(commanderSeats) => setHeld({ commanderSeats })}
            />
          )}
          {(mode === "commander" || mode === "winston" || mode === "chaos") && (
            <ModeRules mode={mode} held={held} />
          )}
          {mode === "cube" ? (
            <CubeFields cube={held.cube} onChange={setCube} />
          ) : mode === "chaos" ? null : (
            <PackOrder chosen={chosen} max={packsFor} onChange={setChosen} />
          )}
          {missing !== null && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-lg border border-destructive/50 p-3"
            >
              <p className="m-0 text-sm">
                {missing.names.length === 1
                  ? "One name matches"
                  : `${missing.names.length} names match`}{" "}
                no card here:
              </p>
              <ul className="m-0 flex max-h-40 list-none flex-col gap-0.5 overflow-y-auto p-0 text-sm text-dim">
                {missing.names.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  const ids = missing.cardIds;
                  setMissing(null);
                  void startCube(ids);
                }}
                className="self-start text-sm text-accent hover:text-text"
              >
                Draft without them
              </button>
            </div>
          )}
          <ConfirmDialog
            open={replacing !== null}
            title="Replace the draft in progress?"
            confirmLabel={mode === "sealed" ? "Open new pool" : "Start new draft"}
            // Nothing typed: the question is one press away from the start it guards, and what
            // it costs is named in the sentence.
            typeToConfirm={false}
            pending={busy}
            onConfirm={() => {
              const deal = replacing?.deal;
              setReplacing(null);
              if (deal) void run(deal);
            }}
            onDismiss={() => setReplacing(null)}
            onClose={() => setReplacing(null)}
          >
            {replacing !== null &&
              `${replacing.saved.label || MODE_TITLE[replacing.saved.mode]} (${MODE_TITLE[replacing.saved.mode]} · ${whereOf(replacing.saved)}) is in progress. Only one draft is kept: starting this one abandons it for good.`}
          </ConfirmDialog>
          <div className="mt-auto flex flex-col gap-2 pt-2">
            <PrimaryButton ready={ready} busy={busy} onPress={() => void start()}>
              <Play className="size-4 fill-current" aria-hidden="true" />
              {mode === "sealed" ? "Open sealed pool" : "Start draft"}
            </PrimaryButton>
            <InlineError message={error} />
            {!ready && error === null && (
              <p className="m-0 text-center text-xs text-dim">
                {mode === "cube"
                  ? "Paste a cube list to start."
                  : mode === "chaos"
                    ? boosterSets.loading
                      ? "Fetching sets from MTGJSON…"
                      : "No sets to draw from. Pick another time span."
                    : `Choose ${packsFor - chosen.length} more ${packsFor - chosen.length === 1 ? "pack" : "packs"} to start.`}
              </p>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}

/** What a Commander or a Winston draft asks of the reader, said once beside its setup. */
function ModeRules({
  mode,
  held,
}: {
  mode: "commander" | "winston" | "chaos";
  held: SetupHeld;
}): JSX.Element {
  const bots = held.commanderSeats - 1;
  return (
    <p className="m-0 text-xs leading-relaxed text-dim">
      {mode === "commander"
        ? `You and ${bots} ${bots === 1 ? "bot" : "bots"}, three packs each, two cards a pick. Build a ${COMMANDER_DECK_SIZE}-card deck with a commander. Any set works; Commander Legends sets are made for it.`
        : mode === "chaos"
          ? `You and ${TABLE_SEATS - 1} bots, three packs each, every pack from a random set. You see a pack's set when you open it. Build a ${MIN_DECK_SIZE}-card deck.`
          : "You and one bot share a face-down stack of six packs, dealt into three piles. On your turn, take a pile or decline it and look at the next. Decline the last and you take the stack's top card."}
    </p>
  );
}

/**
 * What a chaos draft draws from (issue #1771): every booster set MTGJSON lists, or those released
 * in the last ten or five years. The sets are drawn at Start, one per pack, so nothing is chosen
 * here but the span.
 */
function ChaosPool({
  era,
  onEra,
  pool,
  loading,
  error,
  onRetry,
}: {
  era: ChaosEra;
  onEra: (era: ChaosEra) => void;
  pool: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}): JSX.Element {
  return (
    <div className={cn(PANEL, "flex max-w-[42rem] flex-col gap-5 p-5")}>
      <div className="flex items-start gap-3">
        <Shuffle className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
        <div className="flex flex-col gap-1.5">
          <h3 className="m-0 text-base font-semibold">Every pack from a random set</h3>
          <p className="m-0 text-sm text-dim">
            Each player, bots included, gets three packs, each from a set drawn at random. No two
            players need open the same set, and packs are passed as in any draft.
          </p>
        </div>
      </div>
      <Segmented label="Draw sets from" options={CHAOS_ERAS} value={era} onPick={onEra} />
      {loading ? (
        <p role="status" className="m-0 text-sm text-dim">
          Fetching sets from MTGJSON…
        </p>
      ) : error !== null ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="m-0 text-sm text-destructive">
            {error}
          </p>
          <button type="button" onClick={onRetry} className={QUIET_BUTTON}>
            Try again
          </button>
        </div>
      ) : (
        <p className="m-0 text-sm text-dim">
          <span className="font-mono tabular-nums text-text">{pool}</span>{" "}
          {pool === 1 ? "set" : "sets"} to draw from. A set with no draft or play booster is
          skipped.
        </p>
      )}
    </div>
  );
}

/** Quick Draft | Sealed | Cube Draft | Commander | Winston | Chaos — the setup's ways to sit down
 *  against bots. */
function ModeTabs({
  mode,
  onMode,
}: {
  mode: SetupMode;
  onMode: (mode: SetupMode) => void;
}): JSX.Element {
  return (
    <div
      role="group"
      aria-label="Draft mode"
      className="flex self-start rounded-full border border-border bg-surface p-1"
    >
      {TABS.map((tab) => {
        const pressed = tab.id === mode;
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={pressed}
            onClick={() => onMode(tab.id)}
            className={cn(
              "h-8 rounded-full px-4 text-sm",
              "transition-colors duration-150 motion-reduce:transition-none",
              pressed ? "bg-accent font-medium text-accent-fg" : "text-dim hover:text-text",
              FOCUS,
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** The cube's list, one card per line. */
function CubeList({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}): JSX.Element {
  const id = useId();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <label htmlFor={id} className={LABEL}>
        Cube list
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        placeholder={"1 Lightning Bolt\n1 Counterspell\n1 Llanowar Elves\n…"}
        className={cn(FIELD, "h-auto min-h-80 flex-1 resize-none py-2 font-mono leading-relaxed")}
      />
      <p className="m-0 text-xs text-dim">
        One card per line, like “1 Lightning Bolt” or “1 Lightning Bolt (M10) 146” for a printing.
        Moxfield, Arena and CubeCobra lists work as pasted.
      </p>
    </div>
  );
}

/**
 * A number field with its label. What is typed is held as typed — clamping each keystroke would
 * turn the `1` of a `15` into the floor — and a number in `[min, max]` is passed on at once; the
 * field is clamped into range when it is left.
 */
function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}): JSX.Element {
  const id = useId();
  const [text, setText] = useState(String(value));
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== "" && Number.isInteger(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => {
          const n = Math.round(Number(text));
          const clamped =
            Number.isFinite(n) && text !== "" ? Math.min(max, Math.max(min, n)) : value;
          setText(String(clamped));
          onChange(clamped);
        }}
        className={cn(FIELD, "w-full font-mono tabular-nums")}
      />
    </div>
  );
}

function CubeFields({
  cube,
  onChange,
}: {
  cube: CubeHeld;
  onChange: (patch: Partial<CubeHeld>) => void;
}): JSX.Element {
  const nameId = useId();
  const need = cube.seats * cube.packs * cube.packSize;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={nameId} className={LABEL}>
          Cube name
        </label>
        <input
          id={nameId}
          value={cube.name}
          placeholder="My Vintage Cube"
          onChange={(e) => onChange({ name: e.target.value })}
          className={FIELD}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="Seats"
          value={cube.seats}
          min={2}
          max={TABLE_SEATS}
          onChange={(seats) => onChange({ seats })}
        />
        <NumberField
          label="Packs"
          value={cube.packs}
          min={1}
          max={5}
          onChange={(packs) => onChange({ packs })}
        />
        <NumberField
          label="Pack size"
          value={cube.packSize}
          min={5}
          max={20}
          onChange={(packSize) => onChange({ packSize })}
        />
        <NumberField
          label="Min deck"
          value={cube.minDeckSize}
          min={20}
          max={60}
          onChange={(minDeckSize) => onChange({ minDeckSize })}
        />
      </div>
      <p className="m-0 text-xs text-dim">
        You and {cube.seats - 1} {cube.seats === 2 ? "bot" : "bots"}. Uses{" "}
        <span className="font-mono tabular-nums">{need}</span> cards from the list.
      </p>
    </div>
  );
}
