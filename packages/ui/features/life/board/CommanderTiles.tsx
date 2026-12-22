import { motion } from "motion/react";
import { X } from "lucide-react";
import { FOCUS_INSET } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { numberButtonWidth, splitView, type SplitView } from "../game/fit";
import {
  LETHAL_COMMANDER,
  SLOT_NAMES,
  commanderName,
  commandersOf,
  damageFrom,
  type CommanderSlot,
  type GameState,
} from "../game/gameState";
import { DIP, PARTNER_SHADE } from "./chips";
import { LifeHalves } from "./LifeHalves";
import type { PanelActions } from "./panelParts";
import { usePop } from "./usePop";

export interface CommanderTilesProps {
  game: GameState;
  /** The seat the damage was dealt to. */
  target: number;
  /** The seat (or one player's opponent) whose two commanders dealt it. */
  source: number;
  /** The box split, in its own turned frame, and what the menu button takes out of it. */
  lw: number;
  lh: number;
  keep?: { top: number; bottom: number };
  /** The most a number may be drawn at (`commonSize`), where the board has one. */
  most?: number;
  /** The counted seat's colour, for the dot after *Dealt to*. Left out where there is only one
   *  player it could be. */
  dot?: string;
  reduced: boolean;
  act: PanelActions;
}

/**
 * A seat with two commanders, while commander damage is being counted: **its panel in two, a half
 * for each** — the primary always first (left, or on top in a tall panel), then the partner. Each
 * half works like a panel: its own − and +, a held press for the calculator, its own *Lethal*.
 *
 * Three things tell the halves apart, so a count never lands on the wrong commander: the word at
 * the top, the place, and the shade — the partner's half is the seat's colour in shadow and its
 * word stands on a dark pill, which also takes the partner away again.
 */
export function CommanderTiles(p: CommanderTilesProps) {
  const { game, target, source, lw, lh, keep = { top: 0, bottom: 0 }, most = Infinity } = p;
  const slots = commandersOf(game, source);
  const digits = Math.max(
    ...slots.map((slot) => String(damageFrom(game, target, source, slot)).length),
  );
  const view = splitView(lw, lh, keep, digits, most);
  return (
    <div
      className="absolute inset-0 flex"
      style={{
        flexDirection: view.row ? "row" : "column",
        paddingTop: view.top,
        paddingBottom: view.bottom,
      }}
    >
      {slots.map((slot) => (
        <CommanderTile key={slot} {...p} slot={slot} view={view} />
      ))}
    </div>
  );
}

function CommanderTile({
  game,
  target,
  source,
  dot,
  reduced,
  act,
  slot,
  view,
}: CommanderTilesProps & { slot: CommanderSlot; view: SplitView }) {
  const taken = damageFrom(game, target, source, slot);
  const lethal = taken >= LETHAL_COMMANDER;
  const whose = commanderName(game, source, slot);
  const partner = slot === "partner";
  const pop = usePop(taken, reduced);
  const word =
    "inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[13px] leading-none font-semibold";
  return (
    <div
      role="group"
      aria-label={whose}
      className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
      style={{ background: partner ? PARTNER_SHADE : undefined }}
    >
      <LifeHalves
        minusLabel={`One less commander damage from ${whose}`}
        plusLabel={`One more commander damage from ${whose}`}
        dark={false}
        tile={view.stacked ? "stacked" : "side"}
        zoom={view.zoom}
        onMinus={() => act.tapLife(source, -1, slot)}
        onPlus={() => act.tapLife(source, 1, slot)}
        onPointerDown={(e) => act.holdLife(source, e, slot)}
      />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center justify-center"
        style={{ bottom: view.glyphs }}
      >
        {partner ? (
          <button
            type="button"
            aria-label={`Take away ${whose}`}
            onClick={() => act.dispatch({ type: "partner", source })}
            className={cn(
              "group pointer-events-auto -my-2.5 inline-flex h-11 shrink-0 cursor-pointer items-center border-0 bg-transparent p-0",
              FOCUS_INSET,
            )}
          >
            <span className={cn(word, "bg-accent-fg pr-2 text-text", DIP)}>
              {SLOT_NAMES[slot]}
              <X aria-hidden size={13} strokeWidth={2.5} />
            </span>
          </button>
        ) : (
          <span className={cn(word, "shrink-0 shadow-[inset_0_0_0_1.5px_currentColor]")}>
            {SLOT_NAMES[slot]}
          </span>
        )}
        <div className="relative flex shrink-0 justify-center">
          <motion.span
            aria-hidden
            className="font-mono leading-none font-semibold tracking-[-0.02em] tabular-nums"
            style={{ fontSize: view.size, scale: pop }}
          >
            {taken}
          </motion.span>
          {/* `CountView`'s way to the calculator for a keyboard or a screen reader. */}
          <button
            type="button"
            aria-label={`${whose} has dealt ${taken} commander damage. Set the damage`}
            onClick={() => act.openCalc(source, slot)}
            className={cn(
              "pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 border-0 bg-transparent p-0",
              FOCUS_INSET,
            )}
            style={{ width: numberButtonWidth(view.tileW, String(taken).length, view.size) }}
          />
        </div>
        <span
          aria-live="polite"
          className="h-4 shrink-0 text-xs leading-4 font-semibold whitespace-nowrap"
        >
          {lethal && "Lethal"}
          {lethal && dot !== undefined && " · "}
          {dot !== undefined && (
            <>
              <span className="font-normal">{lethal ? "to" : "Dealt to"}</span>
              <span
                className="ml-[5px] inline-block size-2.5 rounded-full align-[-1px] shadow-[0_0_0_1.5px_currentColor]"
                style={{ background: dot }}
              />
            </>
          )}
        </span>
      </div>
    </div>
  );
}
