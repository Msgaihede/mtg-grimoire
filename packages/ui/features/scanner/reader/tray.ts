/**
 * The review tray, as pure functions over its rows — the scanner's one piece of reader-facing
 * *state* and the one thing about it that can be wrong without a camera in the room.
 *
 * **Newest first, and every writer here keeps it that way rather than a sort somewhere else.** A
 * scanned card lands at index 0; a bump refreshes the row that is already there; nothing else
 * moves a row. So the order a reader sees is the order the reducer produced, and a component that
 * draws the array straight through is drawing the tray.
 *
 * **Rust decides, TypeScript files.** A `ScannerDecision` is the session's fact about one card
 * that left the frame; what that fact *becomes* — a new row, a bump, a row waiting for a pick —
 * is this module's conclusion. It never reaches for IPC, and nothing in it knows about a folder:
 * the destination is the commit's argument, not a property of a row.
 */
import type { Condition } from "@/lib/conditions";
import type {
  CollectionImportItem,
  ScanBatchLine,
  ScannerDecision,
  ScannerTrayChoice,
  ScannerTrayFinish,
  ScannerTrayLayout,
  ScannerTrayRow,
} from "@/lib/ipc";
import { fitFinish, isKnownFinish, offeredFinishes } from "./trayFinish";

/**
 * What a new row starts as that the decision itself cannot say.
 *
 * `finish` is already a conclusion — `trayFinish.ts`'s answer for this decision, `unknown`
 * included — so the reducer never learns that the reader's finish choice (the desktop dock's
 * Finish menu, the phone's options sheet) can say `detect`.
 */
export interface RowDefaults {
  finish: ScannerTrayFinish;
}

/**
 * What a row is called when the session could name no printing.
 *
 * A decision with no `label` is a session whose labels did not load — `corpus.db` absent, or a
 * read that failed — so the match still landed and the row still commits; it simply has no words.
 */
const UNKNOWN_NAME = "Unknown card";

/** One of a decision's candidates, in the tray's own spelling. */
function choiceOf(choice: ScannerDecision["choices"][number]): ScannerTrayChoice {
  return {
    cardId: choice.id,
    oracleId: choice.oracle_id,
    name: choice.label?.name ?? UNKNOWN_NAME,
    setCode: choice.label?.set ?? "",
    collectorNumber: choice.label?.number ?? "",
    finishes: choice.finishes,
  };
}

/** Collector numbers as a reader counts them: `9` before `10`, `117` before `117a`. */
const COLLECTOR_ORDER = new Intl.Collator("en", { numeric: true });

/**
 * The order a waiting row offers its printings in (issue #1764): **each set together, and within a
 * set the lower collector number first** — on the left of the desktop tile's strip and the phone's
 * grid. Printings of one set the picture cannot tell apart (a card and its Surge Foil, a
 * borderless and its serialized twin) are the pick a reader makes hundreds of times in a sitting,
 * and the session ranks them by crop evidence that can flip between two scans of the same card —
 * so the press the reader wants moved from left to right at random. The higher number is the
 * fancier treatment, so it lands on the right every time.
 *
 * **The sets keep the session's order**, each where its best-ranked printing stood: between sets
 * the evidence is the only ranking there is. This is a presentation order and nothing more — it
 * never names a printing (the provisional one is still the session's best, {@link rowFromDecision}),
 * so it is not the evidence-free guess the printing-evidence design refuses (PR #1224). The sort is
 * stable, so choices with no label (no set, no number) keep the session's order among themselves.
 */
export function pickOrder(choices: readonly ScannerTrayChoice[]): ScannerTrayChoice[] {
  const setRank = new Map<string, number>();
  for (const c of choices) if (!setRank.has(c.setCode)) setRank.set(c.setCode, setRank.size);
  return [...choices].sort(
    (a, b) =>
      (setRank.get(a.setCode) ?? 0) - (setRank.get(b.setCode) ?? 0) ||
      COLLECTOR_ORDER.compare(a.collectorNumber, b.collectorNumber),
  );
}

/**
 * One decision as one row.
 *
 * **An ambiguous decision carries every candidate and wears the session's first one
 * provisionally.** The row needs *some* printing to draw a picture and a name while it waits, and
 * the session ranks its choices best first, so the head of that list is the honest placeholder.
 * The choices themselves are kept in {@link pickOrder}, so the press a reader wants stays put
 * between scans. The row still counts as unresolved — {@link unresolvedCount} reads `choices`,
 * never the provisional id — so the commit refuses it until a reader picks.
 *
 * An ambiguous decision with no choices at all has nothing to offer and nothing to wait for; it
 * files as the printing the decision named, exactly as a resolved one does.
 *
 * **The row carries its printing's finishes** — what its finish control offers — and a settled
 * row's finish is fitted to them ({@link fitFinish}), so no default can file a foil-only card as
 * nonfoil (issue #982). A row still waiting wears its head's finishes provisionally, and its
 * finish is left alone until the reader picks.
 */
export function rowFromDecision(
  d: ScannerDecision,
  defaults: RowDefaults,
  now: number,
  key: string,
): ScannerTrayRow {
  const ranked = d.outcome === "ambiguous" ? d.choices.map(choiceOf) : [];
  const head = ranked[0];
  const finishes = head ? (head.finishes ?? []) : d.finishes;
  return {
    key,
    cardId: head?.cardId ?? d.printing,
    oracleId: head ? head.oracleId : d.oracle_id,
    name: head?.name ?? d.label?.name ?? UNKNOWN_NAME,
    setCode: head?.setCode ?? d.label?.set ?? "",
    collectorNumber: head?.collectorNumber ?? d.label?.number ?? "",
    finish: head ? defaults.finish : fitFinish(defaults.finish, finishes),
    finishes,
    quantity: 1,
    choices: pickOrder(ranked),
    addedAt: now,
  };
}

/**
 * Put a decision into the tray.
 *
 * **Only the newest row can be bumped, only by a resolved decision naming its printing, and only
 * while that row is in the finish a new row would start in — never `unknown`.** The collection's grain includes the
 * finish, so a foil row the reader set by hand and a nonfoil copy scanned after it are two rows in
 * the binder — counting the second onto the first would file a plain card as a foil one. A
 * card that leaves the frame and comes back is a second copy of the card just scanned — that is
 * the whole of the re-presentation gesture — while the same printing ten cards ago is a reader
 * sorting a pile out of order, and folding it into a row they have scrolled past would move a
 * number nobody is looking at. A row still waiting for a pick is never bumped: it has not decided
 * what it *is*, so "the same printing again" is not a question it can answer. **A row of unknown
 * finish is never bumped either, for the same reason one field over**: two copies the scanner could
 * not read may be one foil and one not, and a row of two can only ever be set to one finish — so
 * each lands on a row of its own, where the reader can answer it on its own.
 *
 * **A bump refreshes `addedAt`**, because it *is* an add — the row is the newest thing that
 * happened in the tray, and a surface keying a flash on that stamp replays it for the second copy.
 *
 * **A decision that `replaces_previous` is a second opinion, not a second copy, and it replaces
 * the newest row instead of adding one** — but only when that row is the same oracle card, or
 * the same printing when neither has an oracle id. Tokens and art cards can have no oracle id;
 * that must not turn a second opinion about the same printing into another copy (#742).
 * A filter changed with one card on the mat — "not that set, the other one" — is one card
 * re-read, and adding would file it twice. The row keeps its key, quantity and finish — the
 * reader's own answers, and the flash's identity — and takes everything that says *which
 * printing* from the decision, its choices included. **An `unknown` finish is no answer to
 * keep**, so a row still waiting on one takes the second opinion's — the printing it now names
 * may be one printed in a single finish. The session's flag alone is not enough: a row the reader removed
 * or scanned past is not the card the session remembers, and replacing it would overwrite a
 * different card. So a newest row of another card is an ordinary add.
 */
export function addDecision(
  rows: readonly ScannerTrayRow[],
  d: ScannerDecision,
  defaults: RowDefaults,
  now: number,
  key: string,
): { rows: ScannerTrayRow[]; bumped: boolean; replaced: boolean } {
  const newest = rows[0];
  if (
    newest !== undefined &&
    d.replaces_previous &&
    ((d.oracle_id !== null && newest.oracleId === d.oracle_id) ||
      (d.oracle_id === null && newest.oracleId === null && newest.cardId === d.printing))
  ) {
    const fresh = rowFromDecision(d, defaults, now, newest.key);
    // The reader's finish is kept, but fitted to the second opinion's printing once it is one.
    const kept = isKnownFinish(newest.finish) ? newest.finish : fresh.finish;
    return {
      rows: [
        {
          ...fresh,
          quantity: newest.quantity,
          finish: fresh.choices.length > 0 ? kept : fitFinish(kept, fresh.finishes),
        },
        ...rows.slice(1),
      ],
      bumped: false,
      replaced: true,
    };
  }
  if (
    newest !== undefined &&
    d.outcome === "resolved" &&
    newest.choices.length === 0 &&
    newest.cardId === d.printing &&
    isKnownFinish(newest.finish) &&
    newest.finish === fitFinish(defaults.finish, d.finishes)
  ) {
    return {
      rows: [{ ...newest, quantity: newest.quantity + 1, addedAt: now }, ...rows.slice(1)],
      bumped: true,
      replaced: false,
    };
  }
  return {
    rows: [rowFromDecision(d, defaults, now, key), ...rows],
    bumped: false,
    replaced: false,
  };
}

/** A printing the reader named by hand — the tray's own spelling of the fields a row needs. */
export interface PickedPrinting {
  cardId: string;
  oracleId: string | null;
  name: string;
  setCode: string;
  collectorNumber: string;
  /**
   * The finishes the printing exists in — what the row's finish control offers, as for a scanned
   * row (issue #1557). Empty when the card database did not say, which constrains nothing.
   */
  finishes: string[];
}

/**
 * Put a printing the reader searched for into the tray — *Add a card…*, for the card the camera
 * would not read (issue #978).
 *
 * **The reader's answer is already settled**, so the row never waits on a pick, and it lands
 * newest first like any scan. It bumps the newest row by {@link addDecision}'s rule for a
 * resolved decision — the same printing in the same known finish — so adding a card by hand and
 * then scanning another copy of it (or the other way round) reads as one row of two, never as two
 * rows the reader has to fold together.
 *
 * **The row carries the printing's finishes**, like a scanned one, and its finish is fitted to
 * them ({@link fitFinish}) — so a hand-added foil-only card offers `Foil, Unknown` and is never
 * filed as nonfoil, whatever the caller handed over (issue #1557).
 */
export function addPicked(
  rows: readonly ScannerTrayRow[],
  picked: PickedPrinting,
  finish: ScannerTrayFinish,
  now: number,
  key: string,
): { rows: ScannerTrayRow[]; bumped: boolean } {
  const fitted = fitFinish(finish, picked.finishes);
  const newest = rows[0];
  if (
    newest !== undefined &&
    newest.choices.length === 0 &&
    newest.cardId === picked.cardId &&
    isKnownFinish(newest.finish) &&
    newest.finish === fitted
  ) {
    return {
      rows: [{ ...newest, quantity: newest.quantity + 1, addedAt: now }, ...rows.slice(1)],
      bumped: true,
    };
  }
  const row: ScannerTrayRow = {
    key,
    ...picked,
    finish: fitted,
    quantity: 1,
    choices: [],
    addedAt: now,
  };
  return { rows: [row, ...rows], bumped: false };
}

/**
 * The most rows the tray's store keeps — `scanner::MAX_TRAY_ROWS`, spelled again so a pile put
 * back from the history ({@link addBatch}) is refused before the write that would refuse it.
 */
export const MAX_TRAY_ROWS = 5_000;

/** {@link addBatch}'s refusal: the pile would take the tray past {@link MAX_TRAY_ROWS}. */
export const BATCH_WONT_FIT =
  "That scan won't fit in the tray. Add or archive what's in it first.";

/**
 * **A past scan back into the tray** — *Put back in tray* (issue #1374), the way back from a pile
 * filed by mistake and taken out of the collection again, or archived when it was meant to be
 * filed. The batch's lines land as rows at the head of the tray, in the order the batch holds them
 * (the tray's own order when it was put away, newest first), and the reader files or archives
 * them again with the tray's own presses — into whichever folder, at whichever condition, the
 * tray's *File into* and *Condition* now say.
 *
 * **Each line is one row, settled**: its printing is the one the reader filed, so nothing waits
 * on a pick, and its finish is the one it was filed in, fitted to the printing's finishes as they
 * are now ({@link fitFinish}) — a printing whose finishes have changed since asks again rather than
 * filing a word it no longer has. **No row is bumped**: a pile put back is many rows at once, not
 * the second copy of the card just scanned that {@link addDecision}'s bump is for.
 *
 * **A line whose printing has left the card database is left out** and counted in `left`, so the
 * caller can say so: a row naming it is a row no Add could file. It throws {@link BATCH_WONT_FIT}
 * rather than build a tray the store would refuse.
 */
export function addBatch(
  rows: readonly ScannerTrayRow[],
  lines: readonly ScanBatchLine[],
  now: number,
  newKey: () => string,
): { rows: ScannerTrayRow[]; copies: number; left: number } {
  const kept = lines.filter((line) => !line.printingGone);
  if (rows.length + kept.length > MAX_TRAY_ROWS) throw new Error(BATCH_WONT_FIT);
  const back = kept.map((line): ScannerTrayRow => ({
    key: newKey(),
    cardId: line.cardId,
    oracleId: line.oracleId,
    name: line.name,
    setCode: line.setCode,
    collectorNumber: line.collectorNumber,
    finish: fitFinish(line.finish, line.finishes),
    finishes: line.finishes,
    quantity: line.quantity,
    choices: [],
    addedAt: now,
  }));
  const gone = lines.filter((line) => line.printingGone);
  return { rows: [...back, ...rows], copies: totalCopies(back), left: totalCopies(gone) };
}

/** The one row a write is about, changed by `change`; every other row is the same object. */
function update(
  rows: readonly ScannerTrayRow[],
  key: string,
  change: (row: ScannerTrayRow) => ScannerTrayRow,
): ScannerTrayRow[] {
  return rows.map((row) => (row.key === key ? change(row) : row));
}

/**
 * A row's quantity — and **zero is the row's removal**, the same write as its `×` (issue #1500).
 *
 * A tray row never *holds* `0`: it would commit an import line the backend has nothing to do
 * with. But a reader stepping a card down past one, or typing `0` in its box, is saying they do
 * not want it, the way `0` in a collection box deletes the entry — so the floor is not a wall the
 * stepper stops at, it is {@link removeRow}. A non-number is read as one copy rather than none: a
 * stepper box emptied mid-type must not reach here as `NaN` and take the card with it.
 */
export function setQuantity(
  rows: readonly ScannerTrayRow[],
  key: string,
  quantity: number,
): ScannerTrayRow[] {
  const next = Number.isFinite(quantity) ? Math.floor(quantity) : 1;
  if (next < 1) return removeRow(rows, key);
  return update(rows, key, (row) => ({ ...row, quantity: next }));
}

/** A row's finish, `unknown` included: a reader may set a row back to it to hold that card out of
 *  the next Add without removing it. **A finish the row's printing was never made in changes
 *  nothing** — the controls do not offer one, and a stale press must not file a foil-only card as
 *  nonfoil (issue #982). */
export function setFinish(
  rows: readonly ScannerTrayRow[],
  key: string,
  finish: ScannerTrayFinish,
): ScannerTrayRow[] {
  return update(rows, key, (row) =>
    isKnownFinish(finish) && !offeredFinishes(row.finishes).includes(finish)
      ? row
      : { ...row, finish },
  );
}

/**
 * A printing adopted whole — every identifying field at once, so a row cannot end up half one
 * printing and half another — and the question it was waiting on closed.
 *
 * **The finish is fitted to the printing adopted** ({@link fitFinish}). An Unknown finish is settled
 * by a printing that exists in one finish: an ambiguous decision files its row Unknown when its
 * candidates disagree about finishes — measured live on 2026-10-01, Ruthless Invasion's two
 * candidates were PLST NPH-93 (non-foil only) and NPH 93 — and once the reader names the printing
 * that question has an answer. A finish the reader chose stands wherever the printing exists in
 * it; one it was never made in is asked again (issue #982). A printing whose finishes are not
 * known constrains nothing.
 */
function adopt(row: ScannerTrayRow, p: ScannerTrayChoice): ScannerTrayRow {
  const finishes = p.finishes ?? [];
  return {
    ...row,
    finish: fitFinish(row.finish, finishes),
    finishes,
    cardId: p.cardId,
    oracleId: p.oracleId,
    name: p.name,
    setCode: p.setCode,
    collectorNumber: p.collectorNumber,
    choices: [],
  };
}

/**
 * Settle an ambiguous row on one of its own candidates.
 *
 * A `cardId` the row does not offer changes nothing: a press can only name a choice the row drew,
 * so a miss is a stale press against a row that has already moved on, and the honest answer to it
 * is to leave the row alone rather than invent a printing out of an id with no name.
 */
export function pickChoice(
  rows: readonly ScannerTrayRow[],
  key: string,
  cardId: string,
): ScannerTrayRow[] {
  return update(rows, key, (row) => {
    const choice = row.choices.find((c) => c.cardId === cardId);
    return choice === undefined ? row : adopt(row, choice);
  });
}

/**
 * Any printing, from outside the row's own candidates — the all-printings dialog's answer to
 * *More printings…*. It clears `choices` too: a reader who went and found the printing has
 * answered the question the candidates were asking.
 */
export function setPrinting(
  rows: readonly ScannerTrayRow[],
  key: string,
  p: ScannerTrayChoice,
): ScannerTrayRow[] {
  return update(rows, key, (row) => adopt(row, p));
}

export function removeRow(rows: readonly ScannerTrayRow[], key: string): ScannerTrayRow[] {
  return rows.filter((row) => row.key !== key);
}

/** Rows still waiting for a pick — the one thing that stops a commit. */
export function unresolvedCount(rows: readonly ScannerTrayRow[]): number {
  return rows.filter((row) => row.choices.length > 0).length;
}

/**
 * A row the reader still owes an answer: **a printing to pick, or a finish to name.** The two
 * questions the tray asks, and the only two — a row with neither is one Add files as it stands.
 */
export function needsDecision(row: ScannerTrayRow): boolean {
  return row.choices.length > 0 || !isKnownFinish(row.finish);
}

/**
 * The key of the next row waiting on a decision **after** `afterKey`, in the order the tray draws
 * — newest first — and round to the top again past the last; `null` when no row is waiting.
 *
 * **The cursor is a key, never an index**, because the tray moves under it: a scan lands at index
 * 0 and pushes every row down, so an index remembered across one would skip a row. A cursor whose
 * row has gone — removed, or filed by an Add — starts the walk from the top. The cursor's own row
 * is the walk's last stop rather than its first, so a tray with one question left still answers
 * with that row instead of `null`.
 */
export function nextDecisionKey(
  rows: readonly ScannerTrayRow[],
  afterKey: string | null,
): string | null {
  const from = afterKey === null ? -1 : rows.findIndex((row) => row.key === afterKey);
  for (let step = 1; step <= rows.length; step++) {
    const row = rows[(from + step) % rows.length];
    if (row !== undefined && needsDecision(row)) return row.key;
  }
  return null;
}

/**
 * Whether `next` has a card at its head that `before` did not — **a landing**: a scan, a second
 * copy, a second opinion, or a card added by hand (issue #1320).
 *
 * **Read off the head row's key and `addedAt`, the stamp only a landing writes** — a new row is a
 * new key, and a bump or a re-read keeps the key and refreshes the stamp. Every other writer leaves
 * the stamp alone, so a pick, a finish or a quantity is no landing; and a head the reader removed
 * or an Add took uncovers a row `before` already had, with its stamp, which is none either.
 */
export function headLanded(
  before: readonly ScannerTrayRow[],
  next: readonly ScannerTrayRow[],
): boolean {
  const head = next[0];
  if (head === undefined) return false;
  return !before.some((row) => row.key === head.key && row.addedAt === head.addedAt);
}

/**
 * The stored layout word as a layout. **Anything but `list` is the grid**, the Rust default: the
 * row stores the word verbatim, so a value an older or newer build wrote must still draw a tray.
 */
export function trayLayoutOf(stored: string): ScannerTrayLayout {
  return stored === "list" ? "list" : "grid";
}

/** Copies, not rows: a bumped row of three is three cards going into the collection. */
export function totalCopies(rows: readonly Pick<ScannerTrayRow, "quantity">[]): number {
  return rows.reduce((sum, row) => sum + row.quantity, 0);
}

/** The rows an Add files: every one whose finish is known. */
export function readyRows(rows: readonly ScannerTrayRow[]): ScannerTrayRow[] {
  return rows.filter((row) => isKnownFinish(row.finish));
}

/**
 * Copies still waiting on a finish — **copies, like {@link totalCopies}**, so the Add button's two
 * figures (`Add 8 to collection · 2 need a finish`) sum to the count at the head of the tray rather
 * than mixing copies with rows.
 */
export function needsFinishCount(rows: readonly ScannerTrayRow[]): number {
  return totalCopies(rows.filter((row) => !isKnownFinish(row.finish)));
}

/** Why nothing can be filed yet, as the press's own refusal: `waiting` rows have no printing. */
function stillWaiting(waiting: number): string {
  return `${waiting} scanned ${waiting === 1 ? "card is" : "cards are"} still waiting for a printing.`;
}

/**
 * The tray as `collection_import_commit`'s lines.
 *
 * **One condition for the whole commit** — the reader's *Condition*, in the tray's footer on the
 * desktop and the options sheet on the phone — because a tray row records none:
 * condition is a judgement a reader makes about a pile they are holding, not something a camera
 * reads off a card. **It throws while any row is unresolved** rather than dropping those rows —
 * a commit that quietly left three cards behind is one the reader would believe had taken them,
 * and the panel greys its button on exactly this condition so a press never reaches here.
 *
 * **It throws on an `unknown` finish too, and that is a fence rather than a rule.** Rows waiting
 * on a finish *are* left behind by an Add — but by {@link commitPlan}, out loud, with the button
 * saying how many; a row of unknown finish reaching this function is a caller that skipped that
 * split, and the collection would refuse the word anyway.
 */
export function importItems(
  rows: readonly ScannerTrayRow[],
  condition: Condition,
): CollectionImportItem[] {
  const waiting = unresolvedCount(rows);
  if (waiting > 0) throw new Error(stillWaiting(waiting));
  return rows.map((row) => {
    if (!isKnownFinish(row.finish)) {
      throw new Error(`${row.name} has no finish yet. Pick one before adding it.`);
    }
    return { cardId: row.cardId, quantity: row.quantity, finish: row.finish, condition };
  });
}

/** Why an Add cannot go: every card in the tray is still waiting on a finish. */
export const NO_FINISHED_ROWS = "Pick a finish for at least one card first";

/** Why an Add cannot go: there is nothing in the tray. */
export const EMPTY_REASON = "Nothing scanned yet";
/** Why an Add cannot go: a row is still waiting for the reader to say which printing it is. */
export const UNPICKED_REASON = "Pick a printing for every card first";
/** Why a deck cannot be made yet: a deck's rows each need a finish, where an Add leaves those out. */
export const DECK_NEEDS_FINISHES = "Pick a finish for every card first";

/**
 * Why Add is out of reach, in the order a reader can do something about each — **the order
 * {@link commitPlan} refuses in**, so the drawing and the press agree — or `null` when it can go.
 *
 * Words rather than a flag, because both Scanner surfaces say them: the desktop's tray in a
 * tooltip over the greyed button, the phone's under it — a finger has no hover.
 */
export function addRefusal(rows: readonly ScannerTrayRow[]): string | null {
  if (rows.length === 0) return EMPTY_REASON;
  if (unresolvedCount(rows) > 0) return UNPICKED_REASON;
  if (readyRows(rows).length === 0) return NO_FINISHED_ROWS;
  return null;
}

/**
 * Why *Create deck…* is out of reach: everything that stops an Add, and any row still waiting on a
 * finish — a deck files every row or none, so there is no "the rest stay in the tray" for it.
 */
export function deckRefusal(rows: readonly ScannerTrayRow[]): string | null {
  return addRefusal(rows) ?? (needsFinishCount(rows) > 0 ? DECK_NEEDS_FINISHES : null);
}

/**
 * The Add button's words: the copies it files, and — while there are any — the copies it leaves
 * behind for want of a finish. **One string, never a second element**: the name is computed from
 * the button's content and a span beside the count would fuse into `collection· 2` (`packages/ui/CLAUDE.md`,
 * the `Missing2` rule).
 *
 * `where` is the destination as the end of that sentence — `collection` unless the tray is filing
 * somewhere else (`useTrayDestination.ts`), where it is that place's own name: `their side`.
 */
export function addLabel(ready: number, needsFinish: number, where = "collection"): string {
  const add = `Add ${ready} to ${where}`;
  if (needsFinish === 0) return add;
  return `${add} · ${needsFinish} ${needsFinish === 1 ? "needs" : "need"} a finish`;
}

/**
 * How many rows still ask the reader something — a printing or a finish ({@link needsDecision}):
 * **rows, not copies**, one stop of the walk each. The one count behind every *N need you* —
 * the desktop tray's header, the phone's peek, its tray sheet and its list — so they agree by
 * construction.
 */
export function needYouCount(rows: readonly ScannerTrayRow[]): number {
  return rows.filter(needsDecision).length;
}

/** The tray header's count of cards still asking something: `1 needs you`, `2 need you`. */
export function needYouLabel(n: number): string {
  return `${n} ${n === 1 ? "needs" : "need"} you`;
}

/** The walk through the tray's open questions — the issue's words, and the press's name. */
export const NEXT_DECISION_LABEL = "Next card needing a decision";

/**
 * **What one press of Add files, and which rows it takes** — the known-finish rows as import
 * lines, and those same rows as `taken`, for the page to subtract from the tray once the commit
 * answers. Rows of unknown finish are in neither and stay in the tray, marked, which is the whole
 * of what `Add 8 to collection · 2 need a finish` promises.
 *
 * **An unresolved printing still stops everything, whatever its finish.** That rule is older than
 * this one and its reason has not moved: the reader is being asked a question, and an Add that went
 * ahead around it would read as having answered it. A tray of nothing but unknown finishes is
 * refused with {@link NO_FINISHED_ROWS} rather than committing an empty import. Both refusals are
 * the ones the panel greys its button on, so the press handler and the drawing agree.
 */
export function commitPlan(
  rows: readonly ScannerTrayRow[],
  condition: Condition,
): { items: CollectionImportItem[]; taken: ScannerTrayRow[] } {
  const taken = takenRows(rows);
  return { items: importItems(taken, condition), taken };
}

/**
 * **Which rows one press of Add takes, wherever it files them** — {@link commitPlan}'s two
 * refusals and its split, without the collection's lines. A destination that is not the collection
 * (`useTrayDestination.ts`) has no condition to file under and writes lines of its own, and it must
 * still be refused for the same two reasons in the same order, in the same words.
 */
export function takenRows(rows: readonly ScannerTrayRow[]): ScannerTrayRow[] {
  // The whole tray first, so an unresolved row of unknown finish still stops the press.
  const waiting = unresolvedCount(rows);
  if (waiting > 0) throw new Error(stillWaiting(waiting));
  const taken = readyRows(rows);
  if (rows.length > 0 && taken.length === 0) throw new Error(NO_FINISHED_ROWS);
  return taken;
}
