import { useContext, useEffect, useRef, useState, type JSX } from "react";
import { User } from "lucide-react";
import { CardImage } from "@/components/CardImage";
import { QuantityStepper } from "@/components/QuantityStepper";
import { cardImageUrl } from "@/lib/images";
import { cn } from "@/lib/utils";
import { LifeCommitsContext } from "./lifeCommits";

/**
 * How long the plate waits after the last change before it tells the game.
 *
 * **`QuantityStepper` reports every press of `−` and `+`**, so seven presses would otherwise be
 * seven hits and seven lines in the log. Waiting for the reader to stop is what makes them one:
 * the log reads "The opponent took 7, down to 12", which is how a reader says it. A *typed*
 * number needs no waiting — the stepper holds it as a draft and reports it once, on Enter or
 * blur (issue #1110) — and goes through the same wait only so that the two cannot interleave.
 */
const SETTLE_MS = 400;

/**
 * One player's life, the artboard's plate: a round portrait, the seat's name in small capitals
 * and a stepper — the opponents' in their band or their areas, the reader's at the foot.
 *
 * **A stepper only while the sandbox is on**: a life total set by hand is a sandbox move
 * (`setLife`). With it off the plate is `readOnly` — the number as plain text, nothing to press —
 * and with it on but its moves not working now (a question asked, the engine busy) the
 * stepper is drawn `disabled`, so the reader sees it is there to come back to.
 *
 * The number shown is the reader's draft while one is in flight, and the game's otherwise: it
 * lets go of the draft when the game's own number moves (the engine's answer arriving), so a
 * committed change does not flash back to the old life for the length of the round trip — or,
 * on a board, when the engine has settled with the number unmoved: the change was refused, and
 * the plate shows the game's life again (issue #1593). The board also has every plate send a
 * waiting change before any other action goes (`lifeCommits.ts`), so a press of `+` and then
 * Space is sent in that order.
 */
export function LifePlate({
  seat,
  title,
  life,
  onChange,
  cardId,
  face = 0,
  highlight = false,
  disabled = false,
  readOnly = false,
  compact = false,
  label,
  className,
}: {
  seat: "you" | "opponent";
  title: string;
  life: number;
  onChange: (life: number) => void;
  /** The reader's commander, drawn as their portrait. Absent or `null`: the silhouette every
   *  opponent wears. */
  cardId?: string | null;
  /** The side of that printing the commander shows. */
  face?: number;
  /** The plate's edge goes gold: the winner, or the goldfish dead on a turn of the reader's. */
  highlight?: boolean;
  /** A stepper that cannot be pressed now: a game being dealt, the engine busy, a question
   *  asked. */
  disabled?: boolean;
  /** No stepper at all, the life as plain text: the sandbox is off. */
  readOnly?: boolean;
  /**
   * One row, 38 px tall: a small portrait, the name beside a small stepper — an opponent, whose
   * plate shares a thin band with their hand. Absent, the reader's two-row plate.
   */
  compact?: boolean;
  /**
   * The stepper's name for a screen reader. Absent, "Your life" or "Opponent's life" by `seat` —
   * the playtest board's four-player table names each opponent ("Opponent 2's life").
   */
  label?: string;
  /** On the plate's own box: `min-w-0` lets a narrow row shrink its title. */
  className?: string;
}): JSX.Element {
  const [draft, setDraft] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [seen, setSeen] = useState(life);
  /** A change has been sent and its answer is not yet known. */
  const [sent, setSent] = useState(false);
  const { hold, working } = useContext(LifeCommitsContext);
  // The game answered with a new number: it is the truth now, unless the reader has already
  // started another change on top of it (`pending`), which will be sent in its turn.
  if (seen !== life) {
    setSeen(life);
    if (!pending) setDraft(null);
  }
  // The engine has settled since the change was sent and the number did not move (or it did and
  // the draft is already gone): refused. `working` is already true in the render that has `sent`
  // — the board's action is queued in the same task as the report — so this waits for the answer.
  if (sent && working === false && !pending) {
    setSent(false);
    setDraft(null);
  }

  const timer = useRef<number | null>(null);
  const latest = useRef<number | null>(null);
  const report = useRef(onChange);
  const current = useRef(life);
  useEffect(() => {
    report.current = onChange;
    current.current = life;
  });
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const commit = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setPending(false);
    const next = latest.current;
    latest.current = null;
    if (next === null) return;
    // Stepped down and back up again: nothing to tell the game, and no answer will come to
    // clear the draft, so clear it here.
    if (next === current.current) setDraft(null);
    else {
      report.current(next);
      setSent(true);
    }
  };
  const commitNow = useRef(commit);
  useEffect(() => {
    commitNow.current = commit;
  });
  // The board sends a waiting change before any action of its own: only one still in its wait.
  useEffect(
    () =>
      hold(() => {
        if (timer.current !== null) commitNow.current();
      }),
    [hold],
  );

  const change = (next: number) => {
    setDraft(next);
    setPending(true);
    latest.current = next;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(commit, SETTLE_MS);
  };

  const named = label ?? (seat === "opponent" ? "Opponent's life" : "Your life");
  const portrait = seat === "you" && cardId != null ? cardId : null;

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-[14px] border bg-surface py-2 pl-2",
        seat === "opponent" ? "pr-3" : "pr-4",
        highlight ? "border-accent" : "border-border",
        compact && "max-w-full min-w-0 gap-2 rounded-full py-1 pr-1.5 pl-1",
        className,
      )}
    >
      {portrait !== null ? (
        <span
          aria-hidden="true"
          className={cn(
            "size-11 flex-none overflow-hidden rounded-full border border-border",
            compact && "size-7",
          )}
        >
          <CardImage
            src={cardImageUrl(portrait, face, "art")}
            alt=""
            className="block h-full w-full object-cover"
          />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "inline-flex size-11 flex-none items-center justify-center rounded-full border border-border bg-bg text-dim",
            compact && "size-7",
          )}
        >
          <User className={cn("size-[22px]", compact && "size-4")} />
        </span>
      )}
      {/* A `fieldset` because `disabled` on one reaches every control inside it, and the stepper
          has no `disabled` of its own: while a game is being dealt there is no life to change. */}
      <fieldset
        disabled={disabled}
        className={cn(
          "m-0 flex min-w-0 flex-col gap-1 border-0 p-0",
          compact && "flex-row items-center gap-2",
        )}
        onBlur={(e) => {
          // Leaving the box commits what was typed; moving between `−`, the box and `+` does
          // not, so a run of presses stays one change.
          if (e.target instanceof HTMLInputElement) commit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      >
        <span
          title={compact ? title : undefined}
          className={cn(
            "text-[11px] tracking-[0.08em] text-dim uppercase",
            compact && "max-w-[180px] min-w-0 truncate",
          )}
        >
          {title}
        </span>
        {readOnly ? (
          <span
            className={cn(
              "font-mono text-2xl/8 font-semibold text-text tabular-nums",
              compact && "text-base/7",
            )}
          >
            <span className="sr-only">{named}: </span>
            {life}
          </span>
        ) : (
          <QuantityStepper
            value={draft ?? life}
            onChange={change}
            min={0}
            max={999}
            label={named}
            size={compact ? "sm" : "md"}
          />
        )}
      </fieldset>
    </div>
  );
}
