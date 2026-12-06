import type { JSX, MouseEvent } from "react";
import type { GameCard, GamePlace, PlaytestAction, PlaytestSeat } from "@/lib/ipc";
import { FOCUS } from "@/lib/focus";
import { LAYER } from "@/lib/layers";
import { cn } from "@/lib/utils";
import { Battlefield, type CardMark, type TablePick } from "../table/Battlefield";
import type { DropAim, TableAim, TableDrag } from "../table/tableDrag";
import type { Across, ZoneSize } from "../table/layout";
import { LifePlate } from "../table/LifePlate";
import { playerMenu } from "../table/menus";
import type { ControlSeat, Pointed, ZoneLook } from "../table/types";
import { OpponentCommand, OpponentHand, OpponentLibrary, OpponentPile } from "./OpponentZones";
import { PlateFrame } from "./PlateFrame";
import { playerName, playerPossessive } from "./players";

/**
 * The zone tiles of a four-player table's opponent: two thirds of the duel's 60 × 84, so their
 * hand, library, graveyard, exile and command zone stand in a two-wide grid beside the
 * battlefield, three rows in the area's height.
 */
export const AREA_ZONE: ZoneSize = { width: 40, height: 56, compact: true };

/**
 * One opponent's side at a four-player table (issue #994) — the duel's opponent half, shrunk to a
 * third of the width, so three stand side by side above the middle line in turn order.
 *
 * **The duel's pieces, each with a smaller size**: the compact `LifePlate` in a `PlateFrame` (the
 * turn's gold glow, poison, commander damage, the rest of their standing and the Curses on them),
 * their zones from `OpponentZones` at {@link AREA_ZONE} — the hand a
 * face-down tile with its count among them, since an area has no edge of its own to hang a hand
 * from — and the `Battlefield` flipped, read-only and dense, the creature lane nearest the middle
 * line as on a duel's table. `data-plate` and `data-table` carry the player's own name, so the
 * arrows and the pops find each opponent apart.
 *
 * **Looked at, and handled only through the sandbox**, as a duel's opponent is: the cards point
 * for the preview, the graveyard and exile open to look through, and a click picks only when the
 * rules ask for one (`pick`). With the sandbox's moves working (`sandbox`) a permanent has the
 * sandbox's card menu — tap, counters, a token copy, control handed to another player (`control`,
 * issue #1713), a move to its owner's zones — the graveyard's
 * and exile's cards the reader's own places (issue #1521), and with the
 * sandbox on (`steppers`) the plate has a life stepper — and, with its moves working, a
 * right-click menu of their counters (`playerMenu`, issue #1775); nothing of theirs is ever dragged — but
 * the reader's cards are carried onto theirs, and onto the plate, to attack or aim (`aim`).
 * **A player who is out** (`seat.out`) stays drawn, dimmed, with "Out" across their table: the
 * others play on, and what they left behind is still worth a look.
 */
export function OpponentArea({
  seat,
  deckName,
  opponents,
  lethal,
  active,
  won,
  sandbox,
  steppers,
  marks,
  pick,
  across,
  control,
  aimable,
  onAim,
  aim,
  plateAim,
  onLife,
  onAct,
  onDrop,
  onPoint,
  onPointEmblem,
  onUnpoint,
  onLook,
  onActivate,
  onCounters,
  curses,
  onPointCard,
  className,
}: {
  seat: PlaytestSeat;
  deckName: string;
  /** How many opponents the game has, for the names. */
  opponents: number;
  /** The commander damage that loses the game; `null` outside a Commander game. */
  lethal: number | null;
  /** It is this player's turn. */
  active: boolean;
  /** This player won the game. */
  won: boolean;
  /** The sandbox's moves work now (on, the reader playing or declaring, nothing out): the
   *  battlefield's card menus, and a life stepper that can be pressed. */
  sandbox: boolean;
  /** The sandbox is on: the plate has a life stepper at all (greyed while `sandbox` is not). */
  steppers: boolean;
  marks?: ReadonlyMap<number, CardMark>;
  pick?: TablePick;
  /** The attachments that cross between this table and the others (`Battlefield`'s). */
  across?: Across;
  /** Who this player's permanents can be put under the control of by hand (`Battlefield`'s). */
  control?: readonly ControlSeat[];
  /** The reader's attacker waiting to be aimed can attack this player: the plate is a target. */
  aimable: boolean;
  onAim: () => void;
  /** Where on this player's table a carried card may be let go for the rules (`Battlefield`'s). */
  aim?: TableAim;
  /** The player as a drop target: attacked, or aimed at (`PlateFrame`'s). */
  plateAim?: DropAim;
  onLife: (life: number) => void;
  onAct: (action: PlaytestAction) => void;
  onDrop: (drag: TableDrag, to: GamePlace) => void;
  onPoint: (pointed: Pointed) => void;
  /** Point at one of their emblems (`Battlefield`'s). */
  onPointEmblem?: (pointed: Pointed) => void;
  onUnpoint: () => void;
  onLook: (look: ZoneLook) => void;
  /** Activate one of their permanents the rules let the reader activate (`Battlefield`'s). */
  onActivate?: (id: number) => void;
  /** Open the board's Counters dialog on one of their permanents (`Battlefield`'s). */
  onCounters?: (id: number) => void;
  /** The permanents attached to this player — a Curse (`PlateFrame`'s). */
  curses?: readonly GameCard[];
  /** Point at a Curse's chip on the plate (`PlateFrame`'s). */
  onPointCard?: (card: GameCard, e: MouseEvent) => void;
  className?: string;
}): JSX.Element {
  const name = playerName(seat.player, opponents);
  const owner = playerPossessive(seat.player, opponents, "mid");
  return (
    <section
      aria-label={`${name} · ${deckName}`}
      data-out={seat.out || undefined}
      className={cn("relative flex min-w-0 flex-col gap-1.5", className)}
    >
      <div className="flex h-[38px] min-w-0 flex-none items-center">
        <PlateFrame
          seat={seat.player}
          active={active}
          poison={seat.poison}
          commanderDamage={seat.commanderDamage}
          lethal={lethal}
          standing={seat}
          companion={seat.companion}
          curses={curses}
          onPointCard={onPointCard}
          onUnpoint={onUnpoint}
          compact
          aim={plateAim}
          buildMenu={() =>
            playerMenu({ seat: seat.player, counts: seat, sandbox: sandbox && !seat.out, onAct })
          }
          className="max-w-full min-w-0"
        >
          <LifePlate
            seat="opponent"
            title={`${name} · ${deckName}`}
            label={`${name}'s life`}
            life={seat.life}
            highlight={won}
            readOnly={!steppers}
            disabled={!sandbox || seat.out}
            onChange={onLife}
            compact
            className="min-w-0"
          />
          {aimable && (
            <button
              type="button"
              onClick={onAim}
              className={cn(
                "absolute inset-0 rounded-full bg-transparent outline-2 outline-offset-2 outline-accent outline-dashed",
                FOCUS,
              )}
            >
              <span className="sr-only">Attack {name}</span>
            </button>
          )}
        </PlateFrame>
      </div>

      <div className={cn("flex min-h-0 flex-1 gap-2", seat.out && "opacity-40")}>
        <div className="grid flex-none grid-cols-2 content-center gap-1">
          <OpponentHand
            count={seat.handCount}
            cards={seat.hand}
            owner={owner}
            size={AREA_ZONE}
            onPoint={onPoint}
            onUnpoint={onUnpoint}
          />
          <OpponentLibrary
            seat={seat}
            size={AREA_ZONE}
            owner={owner}
            onPoint={onPoint}
            onUnpoint={onUnpoint}
          />
          <OpponentPile
            seat={seat}
            zone="graveyard"
            size={AREA_ZONE}
            owner={owner}
            onPoint={onPoint}
            onUnpoint={onUnpoint}
            onLook={onLook}
          />
          <OpponentPile
            seat={seat}
            zone="exile"
            size={AREA_ZONE}
            owner={owner}
            onPoint={onPoint}
            onUnpoint={onUnpoint}
            onLook={onLook}
          />
          <OpponentCommand
            seat={seat}
            size={AREA_ZONE}
            owner={owner}
            onPoint={onPoint}
            onUnpoint={onUnpoint}
          />
        </div>
        <div
          data-table={seat.player}
          className="relative min-w-0 flex-1 rounded-[18px] border border-dashed border-border/50"
        >
          <Battlefield
            label={`${playerPossessive(seat.player, opponents)} battlefield`}
            cards={seat.battlefield}
            emblems={seat.emblems}
            onPointEmblem={onPointEmblem}
            sandbox={sandbox && !seat.out}
            onAct={onAct}
            onDrop={onDrop}
            onPoint={onPoint}
            onUnpoint={onUnpoint}
            flipped
            readOnly
            dense
            marks={marks}
            pick={pick}
            across={across}
            control={control}
            onActivate={seat.out ? undefined : onActivate}
            onCounters={onCounters}
            aim={seat.out ? undefined : aim}
            className="h-full w-full"
          />
        </div>
      </div>

      {seat.out && (
        <span
          className={cn(
            "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
            "rounded-full border border-border bg-surface px-4 py-1 text-[13px] font-semibold tracking-[0.08em] text-dim uppercase",
            LAYER.raised,
          )}
        >
          Out
        </span>
      )}
    </section>
  );
}
