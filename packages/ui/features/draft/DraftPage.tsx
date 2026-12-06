import { useCallback, useEffect, useState, type JSX, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Boxes,
  Crown,
  Hammer,
  Layers,
  Package,
  PackageOpen,
  Shuffle,
  Users,
  type LucideIcon,
} from "lucide-react";
import { openDraftDeck } from "@/features/draft/navigation";
import { PackOpener } from "@/features/draft/packs/PackOpener";
import { useDraftDecks } from "@/features/draft/useDraftDecks";
import { plural } from "@/lib/counts";
import { FOCUS } from "@/lib/focus";
import {
  ipc,
  ipcError,
  type DraftMode,
  type DraftSaved,
  type DraftView,
  type LobbyState,
} from "@/lib/ipc";
import { PRESS_SOFT } from "@/lib/motion";
import { ago } from "@/lib/relativeTime";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import { viewMemory } from "@/lib/viewMemory";
import { useViewRootRequest } from "@/lib/viewRoot";
import type { DraftRole } from "./build/BuildPanel";
import { WinstonPiles } from "./icons";
import { LobbyScreen } from "./lobby/LobbyScreen";
import { isLive, lobbyFor, useLobbyState } from "./lobby/useLobby";
import { currentDraft, type CurrentDraft } from "./pick/current";
import { DraftSession, MODE_TITLE } from "./pick/DraftSession";
import { resetSideboard } from "./pick/split";
import { freshDraftName } from "./setup/deal";
import { InlineError, LABEL, PANEL, QUIET_BUTTON } from "./setup/parts";
import { SetupScreen, type SetupMode } from "./setup/SetupScreen";
import {
  DRAFT_SAVED_KEY,
  hostsDraftingPod,
  POD_HOLDS_TABLE,
  useSavedDraft,
  whereOf,
} from "./table";

/** Which screen of the page is up. The page keeps its own — there is no router below a view. */
type Flow =
  | { kind: "hub" }
  | { kind: "setup"; mode: SetupMode }
  | { kind: "lobby" }
  | { kind: "packs" }
  | { kind: "draft"; draft: number | null; role: DraftRole; view: DraftView | null };

/** The screen the reader left, for the window's life. A draft's is only its kind: which draft and
 *  the last view seen are `./pick/current.ts`'s, which `DraftSession` keeps as the view moves. */
const flowMemory = viewMemory<Flow>("draft.flow");

/**
 * The screen to open on: the one the reader left (issue #1588). A draft under way is reopened only
 * when its pick screen was what was left — a reader who went back to the hub, or on to Open Packs,
 * with a draft still under way comes back there, and the draft waits under *Draft in progress*.
 * Nothing left yet is the hub, unless this window already holds a draft.
 */
function firstFlow(): Flow {
  const left = flowMemory.recall();
  if (left !== undefined && left.kind !== "draft") return left;
  const current = currentDraft.recall();
  return current ? { kind: "draft", ...current } : { kind: "hub" };
}

/**
 * The Draft & Packs view (`docs/superpowers/specs/2026-10-29-draft-and-packs-design.md` §7): a hub
 * — *Draft in progress* (a saved solo draft to resume, the draft decks not saved yet, a live lobby
 * or a drafting pod's seat to rejoin) and *Start new* (Quick Draft, Sealed, Cube Draft, Pod Draft, Commander Draft, Winston Draft,
 * Chaos Draft, Open Packs) — and the flow each starts: Choose → Draft → Build.
 *
 * **The page holds which screen is up** (`Flow`), as Playtesting holds its setup and its board:
 * a state here, kept in window memory so going to another view and back lands on the same screen.
 * A draft under way is `./pick/current.ts`'s, so coming back to its pick screen opens on the pick
 * as it stands now; coming back to the hub or Open Packs opens there ({@link firstFlow}).
 *
 * `App.tsx` loads it lazily; desktop only, like Playtesting (phase.rs's draft module is linked by
 * the desktop alone).
 */
export function DraftPage(): JSX.Element {
  // A re-press of the rail's Draft & Packs entry from the draft deck's editor mounts this page
  // with the request already waiting: open on the hub then, rather than on the screen remembered
  // and a commit later on the hub.
  const [flow, setFlowState] = useState<Flow>(() =>
    useAppStore.getState().rootRequest === "draft" ? { kind: "hub" } : firstFlow(),
  );
  const queryClient = useQueryClient();
  // A game's lobby is the Playtesting page's (issue #1419): no *Draft in progress* row for it,
  // and no notice on a guest's pool when it closes.
  const lobby = lobbyFor(useLobbyState(), "draft");

  const setFlow = useCallback((next: Flow) => {
    flowMemory.keep(next);
    setFlowState(next);
  }, []);
  const toHub = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: DRAFT_SAVED_KEY });
    setFlow({ kind: "hub" });
  }, [queryClient, setFlow]);
  // A press on the rail's Draft & Packs entry while a flow is up — Open Packs, a setup, the lobby,
  // a draft — is the page's own back to the hub (issue #1507). Nothing is ended: a draft under way
  // stays under *Draft in progress*, and a lobby stays joined, exactly as the flow's back leaves
  // them.
  useViewRootRequest("draft", toHub);
  const toDraft = useCallback(
    (draft: number | null, view: DraftView | null, role: DraftRole) => {
      currentDraft.keep({ draft, role, view });
      setFlow({ kind: "draft", draft, role, view });
    },
    [setFlow],
  );

  switch (flow.kind) {
    case "setup":
      return (
        <SetupScreen
          mode={flow.mode}
          onMode={(mode) => setFlow({ kind: "setup", mode })}
          onBack={toHub}
          onStarted={(draft, view) => {
            // A new deal is a new split (issue #1588): a Sealed pool's first view already holds
            // the whole pool, and its instance ids — seat 0, rounds 0–5 — are the last pool's
            // again, so a sideboard left behind would claim cards of this one.
            resetSideboard();
            toDraft(draft, view, "solo");
          }}
        />
      );
    case "lobby":
      return <LobbyScreen onBack={toHub} onDraft={toDraft} />;
    case "packs":
      return <PackOpener onBack={toHub} />;
    case "draft":
      return (
        <DraftSession
          // A new draft is a new session: nothing of the last one's state carries over.
          key={`${flow.role}:${flow.draft ?? "guest"}`}
          draft={flow.draft}
          role={flow.role}
          initial={flow.view}
          onBack={toHub}
          notice={
            flow.role === "guest" && lobby?.phase === "closed"
              ? `The lobby closed${lobby.closedReason ? `: ${lobby.closedReason}` : "."} Your pool is still yours to build.`
              : null
          }
        />
      );
    case "hub":
      return (
        <DraftHub
          lobby={lobby}
          onStart={(mode) =>
            setFlow(
              mode === "pod"
                ? { kind: "lobby" }
                : mode === "packs"
                  ? { kind: "packs" }
                  : { kind: "setup", mode },
            )
          }
          onDraft={toDraft}
          onLobby={() => {
            // The seat this window kept, if it has one; else the lobby's screen, which takes a
            // drafting pod's seat again (`lobby_rejoin`, issue #1468) — after a reload, or for a
            // guest who was elsewhere when the host dealt.
            const current = podSeat(lobby);
            setFlow(current ? { kind: "draft", ...current } : { kind: "lobby" });
          }}
        />
      );
  }
}

/** The pod seat this window kept (`./pick/current.ts`), while `lobby` is drafting — a solo draft
 *  is the saved row's, and a seat is no use once its lobby has stopped drafting. */
function podSeat(lobby: LobbyState | null): CurrentDraft | null {
  const current = currentDraft.recall();
  return lobby?.phase === "drafting" && current && current.role !== "solo" ? current : null;
}

type StartMode = SetupMode | "pod" | "packs";

const MODES: readonly {
  id: StartMode;
  title: string;
  blurb: string;
  icon: LucideIcon;
}[] = [
  {
    id: "quick",
    title: "Quick Draft",
    blurb: "Three boosters from sets you choose, drafted against seven bots.",
    icon: Layers,
  },
  {
    id: "sealed",
    title: "Sealed",
    blurb: "Open six boosters and build a 40-card deck.",
    icon: Package,
  },
  {
    id: "cube",
    title: "Cube Draft",
    blurb: "Paste a cube list and draft it against bots.",
    icon: Boxes,
  },
  {
    id: "pod",
    title: "Pod Draft",
    blurb: "Draft with friends through a lobby code. Bots fill the empty seats.",
    icon: Users,
  },
  {
    id: "commander",
    title: "Commander Draft",
    blurb: "Pick two cards at a time, then build a 60-card Commander deck.",
    icon: Crown,
  },
  {
    id: "winston",
    title: "Winston Draft",
    blurb: "Three face-down piles: take one or decline it.",
    icon: WinstonPiles,
  },
  {
    id: "chaos",
    title: "Chaos Draft",
    blurb: "Three packs each, every one from a random set, against seven bots.",
    icon: Shuffle,
  },
  {
    id: "packs",
    title: "Open Packs",
    blurb: "Open a booster or box and compare it to its expected value.",
    icon: PackageOpen,
  },
];

/** The hub: what is under way, and the eight ways to start something new. */
function DraftHub({
  lobby,
  onStart,
  onDraft,
  onLobby,
}: {
  lobby: LobbyState | null;
  onStart: (mode: StartMode) => void;
  onDraft: (draft: number | null, view: DraftView | null, role: DraftRole) => void;
  onLobby: () => void;
}): JSX.Element {
  const savedDraft = useSavedDraft();
  // Whole rows from `draft_deck_list`: no deck list answers a draft deck, so there is nothing to
  // filter — the row's `draft` flag is what put each one here.
  const draftDecks = useDraftDecks();
  const live = isLive(lobby) ? lobby : null;
  const anything = savedDraft !== null || draftDecks.length > 0 || live !== null;

  return (
    <section className="flex h-full min-h-0 flex-col overflow-y-auto pb-8">
      <header className="flex flex-col gap-2 pb-6 pt-2">
        <p className={LABEL}>Draft</p>
        <h2 className="m-0 font-heading text-[2.25rem] font-semibold leading-none tracking-[0.02em]">
          Draft &amp; Packs
        </h2>
        <p className="m-0 max-w-[70ch] text-sm text-dim">
          Draft against bots or friends, or open packs. Nothing here changes your collection.
        </p>
      </header>

      {anything && (
        <HubSection title="In progress">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {savedDraft !== null && (
              <SavedDraftRow
                saved={savedDraft}
                hostingPod={hostsDraftingPod(live)}
                onResumed={(draft, view) => onDraft(draft, view, "solo")}
              />
            )}
            {live !== null && <LobbyRow lobby={live} onReturn={onLobby} />}
            {draftDecks.map((deck) => (
              <ProgressRow
                key={deck.id}
                icon={Hammer}
                title={deck.name}
                chip="Building"
                detail={`${plural(deck.cardCount, "card")} · not saved`}
                actions={
                  <button
                    type="button"
                    onClick={() => openDraftDeck(deck.id)}
                    className={cn(QUIET_BUTTON, "border-accent/60 text-accent")}
                  >
                    Continue building
                  </button>
                }
              />
            ))}
          </ul>
        </HubSection>
      )}

      <HubSection title="Start new">
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3 p-0">
          {MODES.map((mode) => (
            <li key={mode.id} className="flex">
              <ModeCard {...mode} onEnter={() => onStart(mode.id)} />
            </li>
          ))}
        </ul>
      </HubSection>
    </section>
  );
}

function HubSection({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section aria-label={title} className="flex flex-col gap-3 pb-8">
      <div className="flex items-center gap-4">
        <h3 className={LABEL}>{title}</h3>
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
      </div>
      {children}
    </section>
  );
}

/** One thing under way: its glyph, its name, a status chip, a line of detail, and its presses. */
function ProgressRow({
  icon: Icon,
  title,
  chip,
  detail,
  actions,
  error = null,
  note = null,
}: {
  icon: LucideIcon;
  title: string;
  chip: string;
  detail: string;
  actions: ReactNode;
  error?: string | null;
  /** Why a press is withheld, said under the row. */
  note?: string | null;
}): JSX.Element {
  return (
    <li className={cn(PANEL, "flex flex-col gap-2 px-4 py-3")}>
      <div className="flex items-center gap-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface text-accent">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="truncate font-medium">{title}</span>
            <span className="shrink-0 rounded-full border border-accent/50 bg-accent/10 px-2 text-[0.6875rem] leading-5 text-accent">
              {chip}
            </span>
          </div>
          <span className="truncate text-xs text-dim">{detail}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </div>
      {note !== null && <p className="m-0 text-xs text-dim">{note}</p>}
      <InlineError message={error} />
    </li>
  );
}

const MODE_ICON: Record<DraftMode, LucideIcon> = {
  quick: Layers,
  sealed: Package,
  cube: Boxes,
  pod: Users,
  commander: Crown,
  winston: WinstonPiles,
  chaos: Shuffle,
};

/**
 * The solo draft left off. **Resume** takes it back up — the one this window is already running
 * if there is one, else the saved copy under a fresh name (`draft_resume`) — and is withheld
 * while a pod this app hosts is drafting (issue #1586): the app holds one draft, and the pod's
 * guests are answered from it. **Abandon** asks twice and drops the saved copy — this window's
 * draft through `draft_end`, else `draft_discard`, which never takes the table, so abandoning
 * this row never touches a pod's draft — and forgets its Deck/Sideboard split with it.
 */
function SavedDraftRow({
  saved,
  hostingPod,
  onResumed,
}: {
  saved: DraftSaved;
  hostingPod: boolean;
  onResumed: (draft: number, view: DraftView) => void;
}): JSX.Element {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  // The clock once, as the row mounts: the hub is drawn fresh each time it is opened.
  const [now] = useState(() => Date.now());
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);

  /** This window's own solo draft, when the host still holds it under the name it kept. */
  const running = async (): Promise<{ draft: number; view: DraftView } | null> => {
    const current = currentDraft.recall();
    if (current && current.role === "solo" && current.draft !== null) {
      const view = await ipc.draftView(current.draft);
      if (view !== null) return { draft: current.draft, view };
    }
    return null;
  };

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(ipcError(e));
    } finally {
      setBusy(false);
    }
  };

  const resume = () =>
    void act(async () => {
      const mine = await running();
      if (mine !== null) return onResumed(mine.draft, mine.view);
      const draft = freshDraftName();
      onResumed(draft, await ipc.draftResume(draft));
    });
  const abandon = () =>
    void act(async () => {
      const mine = await running();
      // Never `draft_resume` to have a name to end: that would take the table from whatever is
      // at it — a hosted pod's draft included.
      if (mine !== null) await ipc.draftEnd(mine.draft);
      else await ipc.draftDiscard();
      currentDraft.keep(null);
      resetSideboard();
      setArmed(false);
      await queryClient.invalidateQueries({ queryKey: DRAFT_SAVED_KEY });
    });

  const where = whereOf(saved);
  return (
    <ProgressRow
      icon={MODE_ICON[saved.mode]}
      title={saved.label || MODE_TITLE[saved.mode]}
      chip={saved.status === "deckbuilding" ? "Building" : "Drafting"}
      detail={`${MODE_TITLE[saved.mode]} · ${where} · ${ago(saved.updatedAt / 1000, now)}`}
      error={error}
      note={hostingPod ? POD_HOLDS_TABLE : null}
      actions={
        <>
          <button
            type="button"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) (armed ? abandon : () => setArmed(true))();
            }}
            className={cn(QUIET_BUTTON, armed && "border-destructive/60 text-destructive")}
          >
            {armed ? "Abandon this draft?" : "Abandon"}
          </button>
          <button
            type="button"
            aria-disabled={busy || hostingPod}
            onClick={() => {
              if (!busy && !hostingPod) resume();
            }}
            className={cn(QUIET_BUTTON, "border-accent/60 text-accent", hostingPod && "opacity-50")}
          >
            Resume
          </button>
        </>
      }
    />
  );
}

/**
 * The pod this app is in. Once it drafts it is a draft in progress like any other (issue #1468):
 * where this seat was, when the window kept it, and **Rejoin** to take the seat again — the one
 * the window kept, or, when it lost it, through the lobby's screen (`lobby_rejoin`).
 */
function LobbyRow({ lobby, onReturn }: { lobby: LobbyState; onReturn: () => void }): JSX.Element {
  const people = 1 + lobby.peers.filter((p) => p.online).length;
  const drafting = lobby.phase === "drafting";
  const seen = podSeat(lobby)?.view ?? null;
  return (
    <ProgressRow
      icon={Users}
      title={lobby.label || `Lobby ${lobby.code}`}
      chip={drafting ? "Drafting" : lobby.role === "host" ? "Hosting" : "Joined"}
      detail={[
        "Pod Draft",
        ...(seen !== null ? [whereOf(seen)] : []),
        `code ${lobby.code}`,
        plural(people, "person", "people"),
        ...(lobby.role === "guest" ? [`hosted by ${lobby.hostName}`] : []),
      ].join(" · ")}
      actions={
        <button
          type="button"
          onClick={onReturn}
          className={cn(QUIET_BUTTON, "border-accent/60 text-accent")}
        >
          {drafting ? "Rejoin" : "Return"}
        </button>
      }
    />
  );
}

/** One way to start: its glyph, its name, two lines on what it is, and the way in — with the glyph
 *  again, large and faint, in the corner. The whole card is the press. */
function ModeCard({
  title,
  blurb,
  icon: Icon,
  onEnter,
}: {
  title: string;
  blurb: string;
  icon: LucideIcon;
  onEnter: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onEnter}
      className={cn(
        "group relative flex min-h-44 w-full flex-col gap-3 overflow-hidden rounded-xl border border-border",
        "bg-surface/45 p-5 text-left hover:border-accent/60 hover:bg-surface",
        PRESS_SOFT,
        FOCUS,
      )}
    >
      {/* First in the order, so the text after it — `relative` — paints over it. */}
      <Icon
        aria-hidden="true"
        strokeWidth={1}
        className="pointer-events-none absolute -bottom-6 -right-6 size-36 text-accent opacity-[0.07]"
      />
      <span className="relative grid size-10 place-items-center rounded-lg border border-accent/40 bg-accent/10 text-accent">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="relative flex flex-col gap-1">
        <span className="font-heading text-lg font-semibold leading-tight">{title}</span>
        <span className="line-clamp-2 text-sm text-dim">{blurb}</span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "relative mt-auto inline-flex items-center gap-1.5 text-[0.6875rem] font-medium tracking-[0.08em] text-accent uppercase",
          "transition-[gap] duration-150 group-hover:gap-2.5 motion-reduce:transition-none",
        )}
      >
        Enter
        <ArrowRight className="size-3.5" />
      </span>
    </button>
  );
}
