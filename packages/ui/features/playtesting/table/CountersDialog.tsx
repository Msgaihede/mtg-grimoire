import { useEffect, useRef, useState, type JSX } from "react";
import { Dialog } from "@/components/Dialog";
import { QuantityStepper } from "@/components/QuantityStepper";
import type { GameCard, PlaytestAction } from "@/lib/ipc";
import { FOCUS } from "@/lib/focus";
import { PRESS } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  MOST_COUNTERS,
  counterChanges,
  counterKinds,
  countOf,
  likelyKind,
  typedKind,
} from "./counterTotals";
import { shownName } from "./Inspect";

/**
 * **A card's counters set to a total in one go** (issue #1770), the card menu's Counters ▸ Set
 * counters…: one row a kind — the menu's four, then any other the card carries — each a stepper
 * whose number is typed, and a last row whose kind is typed too, for any counter the menu does
 * not name (time, oil, page).
 *
 * **Each number is the total the card is left with**, the way the table and the log count
 * counters ("Fire Nation Turret has 8 charge counters"): the reader types 20 over 8 rather than
 * working out 12. Apply sends one `counters` action per kind that changed (`counterChanges`), so a
 * change of one kind is one action and one undo; Enter in any field applies, and Escape, the ✕ or
 * Cancel puts it all down.
 *
 * Drawn by the board while the sandbox's moves work (`editsAfterBusy`) and the card is on the
 * table; `disabled` while the engine answers an earlier action.
 */
export function CountersDialog({
  card,
  disabled,
  onAct,
  onClose,
}: {
  card: GameCard;
  disabled: boolean;
  onAct: (action: PlaytestAction) => void;
  onClose: () => void;
}): JSX.Element {
  const name = shownName(card);
  return (
    <Dialog
      open
      title={`Counters on ${name}`}
      subtitle="Type how many of each it should have."
      closeLabel={`Close the counters on ${name}`}
      size="w-[26rem]"
      onDismiss={onClose}
      onClose={onClose}
    >
      <CountersForm card={card} disabled={disabled} onAct={onAct} onClose={onClose} />
    </Dialog>
  );
}

/** What the reader has set: each listed kind's total, and the typed kind's name and total. */
interface Totals {
  listed: Readonly<Record<string, number>>;
  other: string;
  otherTotal: number;
}

/**
 * The dialog's body — **a component of its own so its effect runs before `Dialog`'s**: a child's
 * effects run first, and `Dialog` leaves the caret wherever its body has already put it. This is a
 * question with an answer to type, not a panel of settled values, so the caret starts in the
 * number of the kind the card most likely wants (`likelyKind`), selected, and typing replaces it.
 */
function CountersForm({
  card,
  disabled,
  onAct,
  onClose,
}: {
  card: GameCard;
  disabled: boolean;
  onAct: (action: PlaytestAction) => void;
  onClose: () => void;
}): JSX.Element {
  // The rows are the card's as the dialog opened: a total typed into a row is not moved by it.
  const [kinds] = useState(() => counterKinds(card));
  const [first] = useState(() => likelyKind(card, kinds));
  const [totals, setTotalsState] = useState<Totals>(() => ({
    listed: Object.fromEntries(kinds.map((k) => [k, countOf(card, k)])),
    other: "",
    otherTotal: 0,
  }));
  /**
   * **The totals as the last event left them, read by Apply** — not the render's `totals`. A
   * number box reports a typed number on Enter or on blur (`QuantityStepper`), and that report and
   * Apply are one press apart: Enter's report and the apply it also means are one `keydown`, and a
   * click on Apply is the blur that reports. Either way the render Apply was drawn by has not seen
   * the number yet.
   */
  const latest = useRef(totals);
  const setTotals = (next: Totals) => {
    latest.current = next;
    setTotalsState(next);
  };

  const caret = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const input = caret.current?.querySelector("input");
    input?.focus({ preventScroll: true });
    input?.select();
  }, []);

  const extra = typedKind(totals.other);
  /** The typed kind is one of the rows above: that row is the one that counts. */
  const listedAlready = extra !== null && kinds.includes(extra);

  const apply = () => {
    if (disabled) return;
    const { listed, other, otherTotal } = latest.current;
    const kind = typedKind(other);
    const wanted: [string, number][] = kinds.map((k) => [k, listed[k] ?? 0]);
    if (kind !== null && !kinds.includes(kind)) wanted.push([kind, otherTotal]);
    for (const action of counterChanges(card, wanted)) onAct(action);
    onClose();
  };

  return (
    <div
      className="flex flex-col gap-3 px-5 py-4"
      onKeyDown={(e) => {
        // After the field's own Enter, which has just reported what was typed into it.
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        apply();
      }}
    >
      <ul aria-label="Counters" className="m-0 flex list-none flex-col gap-1.5 p-0">
        {kinds.map((kind) => (
          <li key={kind} className={ROW}>
            <span className="rounded-full border border-border px-2 font-mono text-[12px]">
              {kind}
            </span>
            <Change from={countOf(card, kind)} to={totals.listed[kind] ?? 0} />
            <span ref={kind === first ? caret : undefined} className="contents">
              <QuantityStepper
                size="sm"
                label={`${kind} counters`}
                max={MOST_COUNTERS}
                value={totals.listed[kind] ?? 0}
                onChange={(n) =>
                  setTotals({ ...latest.current, listed: { ...latest.current.listed, [kind]: n } })
                }
              />
            </span>
          </li>
        ))}
        <li className={ROW}>
          <input
            type="text"
            aria-label="Another kind of counter"
            placeholder="Another kind: time, oil…"
            value={totals.other}
            onChange={(e) => setTotals({ ...latest.current, other: e.target.value })}
            autoComplete="off"
            spellCheck={false}
            className={cn(
              "h-7 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 font-mono",
              "text-[12px] text-text placeholder:font-sans placeholder:text-dim",
              FOCUS,
            )}
          />
          <Change from={0} to={extra === null || listedAlready ? 0 : totals.otherTotal} />
          <QuantityStepper
            size="sm"
            // Named for its kind once one is typed — unless that kind has its row above, whose
            // stepper already has the name.
            label={`${extra !== null && !listedAlready ? extra : "other"} counters`}
            max={MOST_COUNTERS}
            value={totals.otherTotal}
            onChange={(n) => setTotals({ ...latest.current, otherTotal: n })}
          />
        </li>
      </ul>
      {listedAlready && (
        <p role="status" className="m-0 text-xs text-dim">
          {extra} is in the list above: set it there.
        </p>
      )}
      <div className="flex justify-end gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className={cn(
            BUTTON,
            "border-border text-text transition-colors motion-reduce:transition-none hover:border-accent",
          )}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={apply}
          className={cn(
            BUTTON,
            "border-accent font-semibold text-accent transition-colors motion-reduce:transition-none",
            "hover:bg-accent hover:text-accent-fg disabled:opacity-45",
          )}
        >
          Apply
        </button>
      </div>
    </div>
  );
}

/**
 * What Apply will do to a kind, beside its stepper: "+12", "−3", or nothing when it stays. A
 * typed number shows here once it is entered (Enter, or leaving the box).
 */
function Change({ from, to }: { from: number; to: number }): JSX.Element {
  const delta = to - from;
  return (
    <span className="ml-auto w-10 flex-none text-right font-mono text-xs text-dim tabular-nums">
      {delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : ""}
    </span>
  );
}

const ROW = "flex h-11 min-w-0 items-center gap-2 rounded-lg border border-border px-2 text-[13px]";

const BUTTON = cn(
  "inline-flex h-9 items-center rounded-full border bg-surface px-4 text-[13px]",
  PRESS,
  FOCUS,
);
