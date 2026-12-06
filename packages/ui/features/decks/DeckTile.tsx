/**
 * One deck on the gallery wall, and the three things drawn inside it: the cover frame, the
 * badge that says what kind of deck it is — which of its two lists exist, or that it keeps no
 * cardboard at all — and the question the trash icon asks.
 *
 * Lifted out of `DecksPage.tsx` on 2026-08-16, whole. **The tile's own menu handlers stay on
 * the tile's own `<button>`** — `packages/ui/CLAUDE.md`'s rule, and the reason this component is the one
 * that calls `useContextMenu` rather than being handed an opener: a menu opener has to be able
 * to take focus, and `focus()` on a node with no `tabIndex` is a no-op, so a handler tidied onto
 * the `<li>` would drop the caret on `<body>` every time Escape closed the panel.
 *
 * `Panel` comes from `panels.ts` and not from the page: the page holds it and hands it here, so
 * reading it out of `DecksPage.tsx` would have been an import back into the file this was lifted
 * out of — erased at runtime, and a cycle to a reader and to `import/no-cycle` all the same.
 */
import { useEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from "react";
import { Archive, ArchiveRestore, Check, Copy, FolderInput, Pencil, Trash2, X } from "lucide-react";
import { CardImage } from "@/components/CardImage";
import { useFolderFieldReturn } from "@/components/FolderNameField";
import { useContextMenu } from "@/components/menu/useContextMenu";
import { useTooltip } from "@/components/tooltip/useTooltip";
import { REVEAL_ON_HOVER } from "@/features/collection/AddToCollection";
import { cardScaleVars } from "@/lib/cardZoom";
import { FOCUS } from "@/lib/focus";
import { ART_ASPECT } from "@/lib/images";
import type { DeckRow, DeckVariant } from "@/lib/ipc";
import { LAYER } from "@/lib/layers";
import type { PipCounts } from "@/lib/mana";
import { PRESS } from "@/lib/motion";
import { notify } from "@/lib/notifications";
import { useImageRetry } from "@/lib/useImageRetry";
import { cn } from "@/lib/utils";
import { DeckColorBar } from "./DeckColorBar";
import {
  coverUrl,
  deckBadge,
  hasCover,
  tileCardCount,
  tileList,
  type DeckBadge,
} from "./deckCover";
import { buildDeckMenu, type DeckMenuDeps } from "./deckMenu";
import { listChipLabel, ListWords } from "./listChip";
import { useTileListOf, useTileLists } from "./tileLists";
import { deckColorsLabel } from "./deckPips";
import { deckDraggable, MoveToFolder, type FolderNode } from "./FolderTree";
import type { Panel } from "./panels";
import { useTagOverflow, type TagOverflow } from "./tagRow";
import { receipt, type Decks } from "./useDecks";
import { DeckCardCount } from "./deckSizeMark";
import { ANY_GAME, gameLabel } from "./useFormatSpecs";

// The badge moved to `deckCover.ts` with the cover rules, so the phone gallery can draw both
// without this tile; re-exported so every importer of it from here is unchanged.
export { deckBadge, type DeckBadge } from "./deckCover";

/**
 * Every icon control on a tile, so four of them are one row rather than four sizes.
 *
 * The press is {@link PRESS}, the app's one recipe. It never greys — all four controls are live
 * whatever state the deck is in — so it carries no out-of-reach clause. The heading row's
 * `HEADING_BUTTON` in `DecksPage.tsx` is the same press for the same reason, at that row's size.
 */
const ICON_BUTTON = cn(
  "grid size-[calc(1.5rem*var(--control-scale,1))] place-items-center rounded-md",
  "text-dim hover:text-text",
  PRESS,
  FOCUS,
);

/**
 * The glyph inside one of those controls — 14px at 100%, and on `--control-scale` rather than
 * `--mark-scale` because it is drawn *on* a picture and takes `CONTROL_SHRINK`'s 85% with the
 * button around it.
 *
 * Its own constant because there are five of them (Archive and Restore are one control drawn two
 * ways), and a glyph that disagreed with its own button's box would centre off by a pixel at one
 * end of the ladder and overflow it at the other.
 */
const ICON = "size-[calc(0.875rem*var(--control-scale,1))]";

/**
 * The deck's name, and the first of the four sizes on this tile that move with the zoom.
 *
 * A constant because the line is drawn in two states — as the name, and `sr-only` behind the
 * rename field that takes its place — and a second spelling would be the one that stopped scaling.
 * `0.875rem` is `text-sm`, `1.25rem` its leading.
 *
 * **The 8px above it is measured from a band rather than from a hairline, and it stays 8px.** The
 * colour bar used to leave 4px above itself and take 5px, so this margin was air under a rule that
 * was air under a picture; the band abuts the crop and is 20px tall, so what these 8px now
 * separate is the *picture* — crop and band, one object — from the words under it. That is the
 * design's number and it is the one this line was always about. The rename field takes the same
 * margin, so the field opens exactly where the name was.
 */
const NAME_LINE = cn(
  "mt-[calc(0.5rem*var(--mark-scale,1))] block truncate",
  "text-[calc(0.875rem*var(--mark-scale,1))] leading-[calc(1.25rem*var(--mark-scale,1))]",
);

/**
 * `Modern · Arena · 60 cards` — the tile's third line, and a constant for {@link NAME_LINE}'s
 * reason twice over: it is drawn inside the button at rest and again beside the rename field, and
 * the two have to be one box or the tile would change height the moment a reader started typing.
 */
const CAPTION_LINE = cn(
  "mt-[calc(0.125rem*var(--mark-scale,1))] block truncate text-dim",
  "text-[calc(0.75rem*var(--mark-scale,1))] leading-[calc(1rem*var(--mark-scale,1))]",
);

/**
 * The box both of the art's marks are drawn in — the kind badge at its bottom-left, the bracket
 * pill at its bottom-right.
 *
 * **One constant because they are one mark drawn twice**, rather than two that happen to agree
 * today: they sit at the two ends of the same edge of the same picture, so a padding, a face or a
 * radius changed on one of them alone is two vocabularies in one corner. That is `packages/ui/CLAUDE.md`'s
 * *N independent decisions* rule met at the smallest scale it can be met at, and the pair had two
 * class lists for exactly as long as it took to notice they were the same list.
 *
 * **Every size in it scales with `--mark-scale`, and the inset is the reason.** A mark drawn *on*
 * a picture is read against that picture: 6px in from a 200px crop is a corner, 6px in from a
 * 400px one is a smudge against the edge. Its type and padding follow for the same reason, and
 * the variable is inherited from the tile's root so no call site is involved — `cardZoom.ts`'s
 * arrangement.
 *
 * Accent on both, where the dim arm used to be the ordinary deck's: every badge left is a deck
 * that is not the ordinary case, and a bracket is a reading worth pointing at. What is *not*
 * shared is the dash — see {@link deckBadge} and the pill's own comment.
 */
const TILE_MARK = cn(
  "absolute bottom-[calc(0.375rem*var(--mark-scale,1))] rounded-sm border bg-bg/70",
  "px-[calc(0.375rem*var(--mark-scale,1))]",
  "font-mono tracking-wide",
  "text-[calc(0.6rem*var(--mark-scale,1))] leading-[calc(1rem*var(--mark-scale,1))]",
  "border-accent text-accent",
);

/**
 * One of the reader's own tags, in the row over the art's two marks (issue #834).
 *
 * **{@link TILE_MARK}'s box and deliberately not its face.** Same radius, same felt, same
 * padding and the same scaled type size, so the row sits on the picture as part of one set of
 * marks — but the border and the ink are the neutral pair and the words keep their own
 * capitals in the reading face. Accent, mono and capitals are how this tile spells what the
 * *app* says about a deck (its kind, its bracket); a tag is what the *reader* said, and
 * `NO GAMECHANGERS` in gold beside `BRACKET 3` would read as a third thing the app had worked
 * out. Not positioned here, unlike the marks: a tag is a flex item of the row that holds it.
 */
const TILE_TAG = cn(
  "min-w-0 max-w-full truncate rounded-sm border border-border bg-bg/70",
  "px-[calc(0.375rem*var(--mark-scale,1))]",
  "text-[calc(0.6rem*var(--mark-scale,1))] leading-[calc(1rem*var(--mark-scale,1))]",
  "text-text",
);

/**
 * One tag in the hover over an overflowing tag row (issue #901) — {@link TILE_TAG}'s felt, border
 * and ink, so the list reads as the row it completes, and none of its clipping.
 *
 * **It wraps where the row's pill truncates**: this is the one place the reader asked to see a
 * tag whole, so a tag wider than the panel breaks onto a second line rather than losing its end
 * again. Unscaled, because the panel is drawn at the app root and never inside a tile — there is
 * no `--mark-scale` to read, and the hover is sized for reading rather than for the art.
 */
const TIP_TAG = cn(
  "min-w-0 max-w-full break-words rounded-sm border border-border bg-bg/70",
  "px-1.5 text-xs leading-5 text-text",
);

/**
 * Where the tag row sits on the art, shared by the row and by the hover over it (issue #901) so
 * the two cannot come to cover different strips of the picture.
 *
 * The offset from the bottom is the marks' inset, plus a mark (its line and its two hairlines,
 * which are the one thing here that does not scale), plus a quarter-rem of air — written as one
 * `calc` so the gap between the two rows scales with the marks instead of growing as they do.
 */
function tagRowBox(edgeTaken: boolean): string {
  return cn(
    "absolute inset-x-[calc(0.375rem*var(--mark-scale,1))]",
    // `_+_` spells the spaces CSS wants round a `+` in `calc()`. Tailwind adds them to the tight
    // spelling too (`DeckTile.test.ts` compiles both), so this is the readable form rather than
    // the only working one.
    "h-[calc(1rem*var(--mark-scale,1)_+_2px)]",
    edgeTaken
      ? "bottom-[calc(1.625rem*var(--mark-scale,1)_+_2px)]"
      : "bottom-[calc(0.375rem*var(--mark-scale,1))]",
  );
}

/**
 * One deck: its cover art, what colours it is, its name, what it is and how big it is.
 *
 * The art is the tile — an `art` crop rather than a card image, because a wall of full cards
 * is what the *search* looks like and a deck is not a card. The price of the crop is the
 * illustrator's name, which an art crop carries no printed frame to give: see {@link Cover},
 * which is where that credit now lives.
 *
 * **The colours and the bracket arrived 2026-09-07 and the credit line left in the same pass**
 * (issue #387). The tile said four things about a deck and one about its illustrator, and the
 * two facts a reader actually browses a wall by — what colours it is, and how strong it is —
 * were reachable only by opening it. {@link DeckColorBar} is the first and the bracket is the
 * second; the credit became a tooltip on the picture it belongs to, which is a row of chrome off
 * every tile and a name that has moved *closer* to the thing it names.
 * `docs/superpowers/plans/2026-09-07-deck-gallery-overview.md` carries the whole argument,
 * including the policy reading behind the move.
 *
 * **The bracket spent that one iteration inside the caption and is a pill on the art since**, and
 * the redesign moved it for what the caption is: the tile's least important line, truncating from
 * the end, in a column narrow enough that a fourth segment is the segment that goes. A bracket is
 * not the fourth thing about a format — it is the one number on the tile a reader compares decks
 * by — so it is a mark on the picture beside the badge, and the caption is back to the three
 * terms that describe the *list* (`Commander · Paper · 100 cards`).
 *
 * **So the tile has marks that belong to the art rather than to the tile, and they live in one
 * overlay** — the badge bottom-left, the pill bottom-right. Both stay outside the `<button>` for
 * the badge's own long-standing reason (see the overlay below), and the art's bottom is not the
 * tile's bottom, which is the whole of why that box exists.
 */
export function DeckTile({
  deck,
  pips,
  bracketLabel,
  bracketExpected,
  sizeProblem,
  decks,
  nodes,
  folderId,
  zoom,
  panel,
  moving,
  onOpen,
  onAskDelete,
  onAskMove,
  onStartRename,
  onRename,
  menuDeps,
  menuOpenerRef,
  onMove,
  onConfirmDelete,
  onCancelPanel,
  onClosePanel,
}: {
  deck: DeckRow;
  /**
   * The deck's pip distribution, or `null` while the read is out — see `useDeckPips`.
   *
   * A prop rather than a read of this deck's own, for the reason {@link zoom} is one: the
   * gallery asks `deck_pip_costs` once for every deck on the wall and hands each tile its
   * record, where forty tiles each fetching their own would be forty queries for one screen.
   * `null` is the honest shape of "not yet" and {@link DeckColorBar} draws nothing for it —
   * a bar that appeared a moment after the wall did would be forty tiles changing height
   * under the reader's pointer.
   */
  pips: PipCounts | null;
  /**
   * `Bracket 3` when the reader answered, `Bracket ~3` for a reading, `null` where the format
   * has no command zone or nothing has answered yet.
   *
   * **The tile draws the string and decides nothing.** Whether a format has a command zone is
   * `format_specs.commanderRule`, and whether the number is an answer or a reading is
   * `useDeckBrackets`' own — both are questions with a source of truth elsewhere, and a tile
   * that re-derived either would be a second opinion about a deck the editor has already
   * stated one about.
   *
   * **The `~` means here exactly what it means on the editor's `DeckBracket` button, and the
   * two spellings may not diverge.** There it is the whole of the visible difference between
   * what the cards read as and what the reader told the deck it is; a gallery that spelled a
   * reading differently would teach the mark twice, and a reader who has had the bracket
   * conversation at their table would see their own answer hedged on the wall. It is drawn and
   * not spoken — a screen reader says "tilde three" or nothing at all — which is why the mark it
   * is drawn in stays plain visible text rather than a glyph with an `sr-only` twin.
   *
   * **The string is this prop and the pill only shapes it.** `BRACKET ~3` is `text-transform`
   * over `Bracket ~3`, never a second string built here: the page owns the words, the tile owns
   * the type, and a spelling that existed in two places is a spelling that would eventually be
   * corrected in one.
   */
  bracketLabel: string | null;
  /**
   * Whether this deck's format has a command zone at all — so whether a bracket pill is *coming*,
   * answered or not. It decides one thing: where the tag row sits.
   *
   * {@link bracketLabel} is `null` both for a format with no bracket and for a Commander deck
   * whose estimate is still out, and the tag row sits a mark higher when the art's bottom edge
   * is taken. Read off the label alone, an untold Commander deck would draw its tags on the edge
   * and then lift them a mark's height when `deck_bracket_reads` answered — a row moving under
   * the reader's eye on every opening of the gallery. So the row is placed by what the edge
   * *will* hold. The page already asks the format this exact question to decide whether to
   * print a label; this is that answer handed down rather than a second opinion formed here.
   */
  bracketExpected: boolean;
  /**
   * Why the deck's card count does not fit its format — the editor's own deck-size sentence —
   * or `null` when it fits or the format judges nothing. The page answers it from the engine
   * (`useDeckWallMarks`' `sizeProblemFor`); the tile only draws the count red (issue #1524).
   */
  sizeProblem: string | null;
  decks: Decks;
  nodes: readonly FolderNode[];
  /** The folder it is in now, normalised through the folder list this screen actually has. */
  folderId: number | null;
  /**
   * How large the reader draws a deck — `cardZoom.deckGallery`, read once by the page and handed
   * to every tile on the wall.
   *
   * A prop rather than a store read of its own for the reason the page's own comment gives: a
   * folder of forty decks would otherwise be forty subscriptions to one number. What it sizes is
   * the tile's *chrome* — the name, the caption, the badge, the credit and the four controls —
   * through the two variables {@link cardScaleVars} sets on the root below. The art needs
   * nothing: the cover is a full-width box on a fixed aspect, so it follows the grid track the
   * page sized with the same number.
   */
  zoom: number;
  panel: Panel;
  moving: boolean;
  onOpen: (id: number) => void;
  onAskDelete: (deck: DeckRow, opener: HTMLButtonElement) => void;
  onAskMove: (deck: DeckRow, opener: HTMLButtonElement) => void;
  /** F2 — and the context menu's "Rename…", which is the pointer's route to the same field. */
  onStartRename: (deck: DeckRow, opener: HTMLButtonElement | null) => void;
  /** The field's own Save. */
  onRename: (name: string) => void;
  /** Everything the tile's right-click menu does that is not the deck. One object for the whole
   *  wall, built by `DecksPage` — a menu is data, and `buildDeckMenu` is what turns this
   *  and the deck into rows. */
  menuDeps: DeckMenuDeps;
  /** Where this tile writes itself when its menu opens, so that a layer the menu raises has an
   *  opener to hand the caret back to. See `DecksPage`'s `menuOpenerRef`. */
  menuOpenerRef: RefObject<HTMLButtonElement | null>;
  onMove: (folderId: number | null) => void;
  onConfirmDelete: (deck: DeckRow) => void;
  /** Cancel: a control *in* the layer, so the caret goes back to what opened it. */
  onCancelPanel: () => void;
  /** Clicked or tabbed away: the layer goes and the caret stays where it went. */
  onClosePanel: () => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const tip = useTooltip();
  const { id, name } = deck;
  const { menu, menuKey } = useContextMenu();
  /** This tile's rows, built when the reader right-clicks it and never before — and from **one**
   *  thunk for both doors, so the pointer and the keyboard cannot come to two menus. */
  const build = () => buildDeckMenu(deck, menuDeps);
  const openMenu = menu(build);
  const openMenuByKey = menuKey(build);

  /**
   * Archive or restore, from the tray — **with a receipt, because the tile leaves the wall it
   * was pressed on.** An archived deck goes behind the `Archived` disclosure, which is usually
   * shut, so the only thing on screen afterwards is a gap; a restored one jumps back to the live
   * wall from the filed one. Either way the reader is no longer looking at the result.
   */
  const archive = (archived: boolean) =>
    receipt(
      decks.update.mutateAsync({ id, patch: { archived } }),
      () => notify.success(archived ? `Archived “${name}”` : `Restored “${name}”`),
      archived ? `Couldn't archive “${name}”` : `Couldn't restore “${name}”`,
    );

  // The gesture half of filing. The whole tile is the handle — the art is the deck — and the
  // controls in the corner mark themselves `data-no-drag` so a press on Delete is a press on
  // Delete rather than the first five pixels of a drag.
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return deckDraggable({ element, payload: () => ({ deckId: id, name }) });
  }, [id, name]);

  /** The plural for the delete question. **The Actual list's count, never the tile's**: the
   *  question is about the copies the reader owns going back to Recently removed, and a plan's
   *  rows are not cardboard — so a tile turned to its theory list may print its plan's count
   *  while this still says what deleting it returns. */
  const unit = deck.cardCount === 1 ? "card" : "cards";
  const colorsLabel = deckColorsLabel(pips);
  const badge = deckBadge(deck);
  /** Whether a mark is drawn on the art's bottom edge right now — what mounts the overlay. */
  const hasMarks = badge !== null || bracketLabel !== null;
  /** Whether that edge is taken *or about to be* — what decides where the tag row sits, so it
   *  does not move when a bracket that was always coming arrives. See {@link bracketExpected}. */
  const edgeTaken = hasMarks || bracketExpected;
  /** Whether the tag row has tags it cannot draw — and if so, the room its `…` pill takes. */
  const overflow = useTagOverflow(deck.tags.join("\n"));
  const tagsHidden = overflow.reserve !== null && deck.tags.length > 0;
  const confirming = panel?.kind === "deleteDeck" && panel.deckId === deck.id;
  const choosingFolder = panel?.kind === "moveDeck" && panel.deckId === deck.id;
  const renaming = panel?.kind === "renameDeck" && panel.deckId === deck.id;

  /**
   * What is in the rename field.
   *
   * Held here rather than in a component of its own because the field is three elements on this
   * tile — the input in the caption's place and the two answers in the tray over the art — and a
   * component drawn around them would have to be the whole tile.
   *
   * **Reseeded on the render that opens the field, during render rather than in an effect**
   * (issue #1545). The tile does not unmount when the field closes, so this state outlives a
   * cancelled rename — and a reseed in the focus effect below came one render late: the input
   * mounted holding the stale draft, `select()` ran over it, and the re-render that then wrote the
   * real name collapsed the selection to the end, so F2 → `Zoo` after a cancelled `Sunburn` read
   * `BurnZoo`. Set here, the value is already the deck's current name — renamed elsewhere or not —
   * by the time the input commits, which is `FolderNameField`'s `round` reset, and React's own
   * pattern for resetting state on a prop change.
   */
  const [draft, setDraft] = useState(deck.name);
  const [draftSeededOpen, setDraftSeededOpen] = useState(renaming);
  if (renaming !== draftSeededOpen) {
    setDraftSeededOpen(renaming);
    if (renaming) setDraft(deck.name);
  }
  const renameRef = useRef<HTMLInputElement>(null);
  /**
   * The caret's way back to the pencil, and it has to be a ref taken here rather than the element
   * the page remembered.
   *
   * The pencil is what the field's tray replaces, so by the time the page's `dismiss` runs it is a
   * detached node whose `focus()` is a silent no-op — which is why {@link onStartRename} is passed
   * `null` from that one control and the tile answers for itself. The hook restores only when
   * nothing else has taken the caret, so F2 and the tile's menu — whose opener is the tile's own
   * button, still mounted the whole time — are unaffected, and a click on another tile lands where
   * the reader clicked. `CollectionFolderCard`'s arrangement, and the same hook.
   */
  const pencilRef = useFolderFieldReturn<HTMLButtonElement>(renaming);
  const wasRenaming = useRef(renaming);
  // The caret starts in the field with the current name **selected**: the commonest rename
  // replaces the word rather than edits inside it.
  //
  // **Both calls, in this order, and `focus()` is not the redundant one.** Per spec
  // `HTMLInputElement.select()` sets a selection and does not move focus; Chromium focuses anyway,
  // which is exactly what makes the bug invisible where a person would meet it. This repo has
  // written the pair the wrong way round twice — `metaRows.tsx`'s `RenameField` carries the
  // account — so it is copied rather than reasoned about.
  //
  // Keyed on the *transition* rather than on mount, because the tile does not unmount when the
  // field closes: it is one `<li>` that is drawing a name one render and a field the next.
  useEffect(() => {
    const opened = renaming && !wasRenaming.current;
    wasRenaming.current = renaming;
    if (!opened) return;
    const input = renameRef.current;
    if (input === null) return;
    input.focus();
    input.select();
  }, [renaming]);

  const trimmed = draft.trim();
  /** The one place the rename is sent, because two controls send it: the form's Enter and the
   *  tray's ✓, which is outside the form and therefore cannot be a `type="submit"`.
   *
   *  **An unchanged name is not a write** (issue #1545): `update_deck` stamps `updated_at`
   *  whatever it is sent, so F2 → Enter would move the tile to the front of a "Last updated"
   *  wall. It closes the field the way a landed rename does — the caret back on the opener. */
  const submitRename = () => {
    if (!trimmed || decks.update.isPending) return;
    if (trimmed === deck.name) {
      onCancelPanel();
      return;
    }
    onRename(trimmed);
  };

  /**
   * Looking away discards a half-typed name, and **"away" is measured against the whole tile**:
   * the ✓ and the ✕ live in the tray over the art, outside the form, so a press on either is a
   * blur that must not cancel first. Bound on the `<li>` while the field stands rather than on the
   * form, so a Tab on past the ✕ is a look away too — on the form it only heard the input leave.
   *
   * **`onClosePanel`, never `onCancelPanel`** (issue #1545): the reader has put the caret somewhere
   * else — the filter box, another tile — and the cancel path's hand-back would pull it off that
   * and onto this tile's button. The delete question and the move popup on this tile make the
   * same split. Suspended while the write is in flight — a control the browser disables on the
   * press is blurred with no `relatedTarget` at all, which would read as looking away.
   */
  const onRenameBlur = (e: FocusEvent<HTMLLIElement>) => {
    if (decks.update.isPending) return;
    if (!ref.current?.contains(e.relatedTarget)) onClosePanel();
  };

  /** The caption's words, drawn in the button at rest and again under the field — see
   *  {@link CAPTION_LINE}. One node, so the two drawings cannot come to say different things. */
  const caption = <DeckCaption deck={deck} sizeProblem={sizeProblem} />;
  /** The chip turns only what this tile shows — never the deck's `lastVariant`, the list the
   *  editor opens on (issue #1769, `tileLists.ts`). */
  const toggleTileList = useTileLists((s) => s.toggle);

  return (
    // The two scale variables are set here, on the tile's own root, so everything drawn inside it
    // inherits them — including the shared marks in `components/`, which read
    // `var(--mark-scale, 1)` and get the fallback on every surface that is not a card. That is
    // the whole mechanism: a table's 12px gem stays 12px without knowing this variable exists.
    <li
      ref={ref}
      style={cardScaleVars(zoom)}
      className="group relative"
      onBlur={renaming ? onRenameBlur : undefined}
    >
      {/* The art and the caption are one button — a deck is picked by looking at it, and a
          reader who aims at the name should not miss. The controls below are siblings of it
          rather than children: a button inside a button is invalid HTML. */}
      <button
        type="button"
        onClick={() => onOpen(deck.id)}
        // The tile's right-click menu, **on the button rather than on the `<li>`**: the panel
        // hands the caret back to the element the menu was opened on, and an `<li>` cannot take
        // it — `focus()` on a non-focusable node is a no-op, so Escape would drop the reader on
        // `<body>`. It is also the element a `menuKey` (Shift+F10) has to sit on, since only a
        // focusable one receives the press.
        //
        // `build` is a thunk, so a wall of forty tiles builds no menu until one is right-clicked;
        // the handler stops the event itself, so an outer surface offering its own menu never
        // replaces these rows.
        //
        // **The stash is this handler's own line and `e.currentTarget` is this button.** It is
        // written even for a press `menu` then declines (a right-click inside a text field), and
        // that is harmless rather than sloppy: nothing reads the opener until a menu *row* is
        // chosen, which can only follow a menu that opened. Writing it inside the `build` thunk
        // would be exact, and `react-hooks/refs` rejects it — a ref read in a callback handed to
        // a function during render is indistinguishable, to the rule, from a ref read *during*
        // render.
        onContextMenu={(e) => {
          menuOpenerRef.current = e.currentTarget;
          openMenu(e);
        }}
        // **F2 renames the tile the caret is on** — the tree's own key, one floor along
        // (`FolderTree`'s row answers the same press), and the keyboard's route to the field
        // below. A shortcut rather than the only way in: the tile's context menu is the
        // pointer's route to the same field.
        //
        // **Shift+F10 and the ContextMenu key open the same menu the right-click does, and they
        // are composed with F2 rather than put in its place.** The reader chose a menu that
        // opens by keyboard over a pointer-only one, and this is the element the press has to
        // land on for the same reason the right-click is here: an `<li>` cannot take the caret
        // back. A `menuKey` that *replaced* this handler would open a menu and take the rename
        // with it — which the F2 case in this file's suite is what catches.
        //
        // The stash is this handler's own line for the reason the right-click's is, and is
        // written even for a press `menuKey` declines: nothing reads the opener until a menu
        // *row* is chosen, which can only follow a menu that opened.
        onKeyDown={(e) => {
          menuOpenerRef.current = e.currentTarget;
          openMenuByKey(e);
          if (e.defaultPrevented) return;
          if (e.key !== "F2") return;
          e.preventDefault();
          onStartRename(deck, e.currentTarget);
        }}
        // How the caret finds its way back here from an editor: the tile the reader left
        // through is the tile they should return to, and this is the only handle that
        // survives the gallery unmounting while the editor is up.
        data-deck-id={deck.id}
        className={cn("block w-full rounded-lg text-left", FOCUS)}
      >
        {/* The crop loses its bottom corners exactly when a band is coming — see {@link Cover}. */}
        <Cover deck={deck} />
        {/* What colours the deck is, between the picture and the name — **inside the button**,
            because it is part of the tile's flow rather than a mark laid on the art, and the
            reader who is about to press this tile is reading it in that order: the picture, the
            colours, the name.
            **In the flow is also what makes it sit flush**: the band carries no top margin and
            the crop above it no bottom radius, so the two abut with nothing between them and read
            as one object. Nothing may be introduced here that reopens that seam — an element, a
            margin or a gap on the button would put a hairline of page between a picture and the
            band it belongs to.
            **Drawn on every deck, and empty where there is nothing to say.** An all-lands pile
            and a read still in flight both get a bare 20px course of the tile's surface rather
            than no band at all: the band is a course of the tile now, and a tile missing one
            stands 20px short of the row, which reads as a layout fault rather than as a deck
            with no colours. The component's head has the measurement.
            **It is `aria-hidden`, and the words are the `sr-only` span under the name.** The
            picture may sit above the name; the *sentence* may not, and that is the badge's rule
            below applied one element up — a tile is named for its deck, and a bar that named
            itself here made the button read `White, Red Zoo …`, which is a tile that no longer
            answers to "click Zoo". */}
        <DeckColorBar pips={pips} />
        {/* The deck's name, and the first of the four sizes on this tile that move with the
            zoom. Written as a `calc` off `--mark-scale` rather than as a scaled pixel prop for
            `cardZoom.ts`'s reason: the variable is inherited, so the marks drawn inside a tile
            follow it with no call site involved. 0.875rem is `text-sm`, 1.25rem its leading.
            **The 8px above it is measured from a band now rather than from a hairline, and it
            stays 8px.** The colour bar used to leave 4px above itself and take 5px, so this
            margin was air under a rule that was air under a picture; the band abuts the crop and
            is 20px tall, so what these 8px now separate is the *picture* — crop and band, one
            object — from the words under it. That is the design's number and it is the one this
            line was always about. */}
        <span
          className={cn(
            NAME_LINE,
            // **`sr-only` rather than gone**, while the field below stands on this line. The
            // button's accessible name is computed from its contents, so removing the deck's name
            // would leave a tile named for its format and its card count — one control answering
            // to two different sentences depending on whether somebody is typing in it. Hidden
            // this way the name takes no space (`sr-only` is `position: absolute`), so the field
            // sits exactly where the name was, and the sentence a screen reader hears never
            // changes.
            renaming && "sr-only",
          )}
        >
          {deck.name}
        </span>
        {/* The bar, in words, for a reader who cannot see it — and **after the name**, which is
            the whole point of its being here rather than on the bar itself. `deckColorsLabel` is
            the one definition the two share, so the picture and the sentence cannot come to name
            different colours. `null` exactly where the bar draws nothing.

            **What this button's name looks like under test is not what it sounds like.** An
            accessible name is its parts concatenated, and the separator between them comes from
            each part being block-level — a fact about the *stylesheet*. jsdom applies none, so it
            computes `ZooWhiteModern · 60 cards` where a browser says `Zoo White Modern · 60
            cards`; padding this string with spaces does not fix it either, because the algorithm
            trims each part before joining. (`ManaText`'s trailing space works because its spans
            are inline siblings, which is a different join.) So the test over this asserts the
            **anchor** and the DOM order rather than the whole sentence — `^Zoo` is exactly the
            thing that broke, and it breaks in jsdom too. This repo has the same class of failure
            recorded once already, where a `gap` between a label and its count computed to
            `Missing2`. */}
        {colorsLabel !== null && <span className="sr-only">{colorsLabel}</span>}
        {/* `Modern · Arena · 60 cards`, and `Modern · 60 cards` on a deck that has been given
            no platform. **The `Any` row is deliberately not drawn**: it is what every deck is
            born as, so printing it would put a word that says nothing on nearly every tile in
            the gallery — and this caption already truncates in a narrow column. A deck that
            *has* been pinned is the one worth marking, which is the same argument the badge
            above makes about what kind of deck this is — the ordinary deck, one list read
            against the reader's binder, wears none.

            **The bracket was a fourth segment here for one iteration and is a pill on the art
            now** — see the overlay below. What sent it there is this line's own weakness: it is
            the tile's least important line, it truncates from the end in a narrow column, and a
            fourth segment is the segment that goes. The three that are left all describe the
            *list* — what rules it is built to, where it is played, how big it is — where a
            bracket describes how strong it is, which is a different question and now has a
            different place to be asked in.

            **The truncation is the existing behaviour and is still correct.** The answer was
            never a shorter format name or a wider tile: the deck's name above this is what a
            reader is scanning, and the full string is a hover away on any surface that needs
            it. */}
        <span className={cn(CAPTION_LINE, renaming && "sr-only")}>{caption}</span>
        {/* The hover over a tag row that cannot draw every tag (issue #901): the whole list, as
            pills, on the strip the row occupies.

            **Inside the button, and empty, and that is what lets it be hovered at all.** The
            row itself is drawn in the marks' overlay below, which is `pointer-events-none` so a
            corner of the picture is never a dead spot — so a tooltip bound there could never
            open. Giving the row its pointer back would make it one: a press on a tag would
            open nothing, a right-click would be a menu opened from a `<ul>` that cannot take
            the caret back, and neither could be forwarded without a second copy of the tile's
            own handlers. A box in the button gets the hover and leaves every press where it
            was — the click opens the deck, the right-click is the tile's menu, the drag files
            it — because the button is what the pointer is over.

            `aria-hidden` and holding no text, so the button's name is still the deck's alone;
            a screen reader already hears every tag in the row's list, clipped or not, which is
            also why the hover describes nothing. Mounted only while something is hidden: a row
            that draws every tag has nothing to add, and the cover's own hint should answer
            there. Absolute against the `<li>`, inside an art-sized box like the overlay's, so
            {@link tagRowBox} lands it on the row exactly. */}
        {tagsHidden && <TagHover tags={deck.tags} edgeTaken={edgeTaken} />}
      </button>

      {/* Renaming a deck, **on the line the name occupies**.
          A tile's name is already in flow under its picture, so the field takes that line and
          nothing above it moves: the crop, the colour band and both of the art's marks are
          exactly where they were, which is what a reader renaming one deck out of forty needs in
          order to see which. It replaced a bordered strip drawn *under* the whole tile with its
          own `Save` and `Cancel` spelled out in words — a second box, below the object it was
          about, that reflowed every tile after it on the wall.
          **A sibling of the button rather than a child**: a form inside a button is not markup a
          browser will build. `data-no-drag` because the tile is a drag handle — without it a
          press into the field plus five pixels of travel files the deck.
          **Escape is not handled here.** The field is one arm of the page's `Panel`, so the
          page's `"inner"` rung already closes it; a handler here would be a second registration
          for one layer that could never run first anyway. Enter is the form's own implicit
          submission. */}
      {renaming && (
        <>
          <form
            data-no-drag=""
            className="mt-[calc(0.5rem*var(--mark-scale,1))]"
            onSubmit={(e) => {
              e.preventDefault();
              submitRename();
            }}
            // Looking away is the `<li>`'s `onRenameBlur`, which measures "away" against the
            // whole tile rather than this form.
          >
            <input
              ref={renameRef}
              aria-label={`Rename ${deck.name}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className={cn(
                "block w-full rounded-md border border-accent bg-bg",
                "px-[calc(0.375rem*var(--mark-scale,1))]",
                // **Exactly the name line's leading, and that is the number the wall depends
                // on.** A tile's name is in flow, so a field any taller than the line it replaces
                // grows the tile — measured in the shipped window at the wall's own 1.2× zoom,
                // a 26px field under a 20px line took the tile from 266px to 273 and pushed the
                // whole grid row down 7px the moment a reader started typing. The box is
                // `border-box`, so the 1px hairlines come out of these 20 and the 14px text has
                // 18 to sit in. The folder card's field carries the same rule for its caption's
                // sake; only the hairline does not scale, which is this app's standing exception.
                "h-[calc(1.25rem*var(--mark-scale,1))]",
                "text-[calc(0.875rem*var(--mark-scale,1))] leading-[calc(1.25rem*var(--mark-scale,1))]",
                "text-text caret-accent outline-none",
              )}
            />
          </form>
          {/* The caption goes on saying what the deck is, under the field exactly as it sat under
              the name. `aria-hidden`, because the button above still carries these words in its
              own accessible name — the line inside it is `sr-only` rather than gone — so this is
              a second drawing of one sentence and not a second sentence. */}
          <span aria-hidden="true" className={CAPTION_LINE}>
            {caption}
          </span>
        </>
      )}

      {/* The art's two marks — what kind of deck this is, and what bracket it reads as — in one
          box that *is* the art.

          **Both stay outside the `<button>`, and that is the badge's own rule rather than a new
          one.** An accessible name is computed from a button's contents, so a mark inside it is
          read *before* the deck: the tile is named for its deck, and `getByRole("button", { name:
          /^Zoo/ })` is the assertion that catches it. What is new is only that there are two of
          them and that the badge has moved down to join the second.

          **The box is a sibling of the button and exactly the cover's box**: full tile width from
          the top, on {@link ART_ASPECT}, so its height resolves to the picture's height with
          nothing measured — no ref, no `ResizeObserver`, and no frame of disagreement. Both boxes
          are driven by the same grid track, so it stays exact at every stop on the zoom ladder,
          which a copied pixel height could not be. It has to be its own box because the art's
          bottom is *not* the tile's bottom — under the picture sit the colour band, the name and
          the caption, and a mark anchored to the `<li>`'s bottom would land on the caption.

          **Not `aria-hidden`, deliberately, and the design source says otherwise.** On the canvas
          both marks duplicated caption text, so hiding them was right there and is wrong here:
          the badge has always been announced, and the caption has *lost* the bracket, so this
          pill is now the only place the bracket is said at all. Hiding it would take a fact off
          the wall for a screen reader and leave it on for everybody else. A later reader
          comparing this against the canvas will want to "restore" the attribute — this paragraph
          is the answer.

          `pointer-events-none` on the wrapper, so a corner of the picture is not a dead spot, and
          the two marks inside inherit it rather than repeating it. That is also what settles the
          pill's hint: `pointer-events` inherits, so a tooltip bound in here could never open
          (`packages/ui/CLAUDE.md`), and the way `FoilOverlay` buys one back — `pointer-events-auto` on
          the mark itself — is not available to a mark that is a *sibling* of the button rather
          than a child of it. There the press still opens the card; here it would open nothing.
          The pill says its words in visible type anyway, which is exactly what the caption gave
          before it, so the hint would buy a sentence at the price of a hole in the picture. */}
      <ArtMarks
        deck={deck}
        badge={badge}
        bracketLabel={bracketLabel}
        edgeTaken={edgeTaken}
        overflow={overflow}
        onToggleList={() => toggleTileList(id)}
      />

      {/* Invisible until the tile is hovered or holds the caret — a wall of art is not a wall
          of buttons — and always in the tab order, because "visible on hover" is not a state a
          keyboard has. Over the art's corner on the app's own felt at 85%, which is the
          quietest thing that can sit on a picture.

          Mounted through the delete question as well, rather than swapped out for it: the
          question hands the caret back to the control that asked it, and a control that
          unmounts on the way up is one that drops focus onto `<body>` on the way down. Focus
          being *inside* the tile is also what keeps this row visible while the question is
          open — `group-focus-within`, the same clause that answers a keyboard. */}
      <div
        className={cn(
          // The tray's own inset, gap and felt move with the controls it holds rather than with
          // the marks, so the row stays one object at every stop: four buttons at 85% inside a
          // 4px pad reads as a control, and four scaled buttons inside a fixed one reads as four
          // buttons that have outgrown their tray.
          "absolute flex rounded-md bg-bg/85",
          "right-[calc(0.25rem*var(--control-scale,1))] top-[calc(0.25rem*var(--control-scale,1))]",
          "gap-[calc(0.125rem*var(--control-scale,1))] p-[calc(0.125rem*var(--control-scale,1))]",
          // The tray is what the field's two answers are drawn in, so it may not fade while one
          // is open. Focus is inside the tile whenever it is — the caret is in the input —
          // so `group-focus-within` already holds it up; the explicit clause is what keeps it
          // there for the beat between a press on ✓ and the write closing the panel, and for a
          // pointer that has left the tile with the field still standing.
          renaming ? "opacity-100" : REVEAL_ON_HOVER,
        )}
      >
        {renaming ? (
          <>
            {/* **`type="button"` and an `onClick`, not a submit.** The tray is over the art and
                the field is on the caption's line, so the two are not in one form — and putting
                the form around both would mean a `<form>` wrapping the tile's own `<button>`,
                which is the arrangement the field is a sibling to avoid. `submitRename` is the
                one place either route sends, so Enter and this press cannot part. */}
            <button
              type="button"
              data-no-drag=""
              aria-label="Save name"
              // `aria-disabled`, never the attribute: it greys as the reader types, and a
              // `disabled` ✓ left the tab order, so Tab from the field skipped to Cancel (#558).
              // `submitRename` refuses the same two states.
              aria-disabled={trimmed === "" || decks.update.isPending}
              {...tip("Save", { describes: false })}
              onClick={submitRename}
              className={cn(
                "grid size-[calc(1.5rem*var(--control-scale,1))] place-items-center rounded-md",
                "text-accent transition-colors duration-150",
                "hover:bg-accent hover:text-accent-foreground",
                "aria-disabled:opacity-40 aria-disabled:hover:bg-transparent aria-disabled:hover:text-accent",
                "motion-reduce:transition-none",
                FOCUS,
              )}
            >
              <Check className={ICON} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-no-drag=""
              aria-label="Cancel"
              {...tip("Cancel", { describes: false })}
              onClick={onCancelPanel}
              className={ICON_BUTTON}
            >
              <X className={ICON} aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            {/* The visible way into the field F2 and the tile's menu already open. It leads the
                tray because a rename is the commonest thing a reader does to a tile they are
                looking at, and because the folder card beside it puts its pencil in the same
                place — one corner, one glyph, whichever kind of tile the pointer is over. */}
            <button
              ref={pencilRef}
              type="button"
              data-no-drag=""
              // **`Rename the X deck`, never the bare `Rename X` the field answers to.** The two
              // are never on screen together — the tray draws ✓ / ✕ while the field is open — but
              // a query that cannot tell them apart is a query that reports the pencil as the
              // field, which is how a cancelled rename read as a field that never closed. The
              // folder card's pencil says the same thing about its own kind of tile, and there
              // that collision is on screen: see `FolderCard.tsx`.
              aria-label={`Rename the ${deck.name} deck`}
              {...tip("Rename", { describes: false })}
              // `null` rather than `e.currentTarget`: this control *is* what the field's tray
              // replaces, so the element the page would hold is detached by the time it tries to
              // focus it. {@link pencilRef} is the hand-back instead.
              onClick={() => onStartRename(deck, null)}
              className={ICON_BUTTON}
            >
              <Pencil className={ICON} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-no-drag=""
              aria-label={`Move ${deck.name} to a folder`}
              aria-expanded={choosingFolder}
              aria-haspopup="dialog"
              {...tip("Move to a folder", { describes: false })}
              onClick={(e) => (choosingFolder ? onCancelPanel() : onAskMove(deck, e.currentTarget))}
              className={ICON_BUTTON}
            >
              <FolderInput className={ICON} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-no-drag=""
              aria-label={`Duplicate ${deck.name}`}
              {...tip("Duplicate", { describes: false })}
              // The menu's own `Duplicate`, so the press and the row raise one receipt from one
              // place — `DecksPage`'s `duplicateDeck`, which names the copy it made.
              onClick={() => menuDeps.duplicate(deck.id)}
              className={ICON_BUTTON}
            >
              <Copy className={ICON} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-no-drag=""
              aria-label={`${deck.archived ? "Restore" : "Archive"} ${deck.name}`}
              {...tip(deck.archived ? "Restore" : "Archive", { describes: false })}
              onClick={() => archive(!deck.archived)}
              className={ICON_BUTTON}
            >
              {deck.archived ? (
                <ArchiveRestore className={ICON} aria-hidden="true" />
              ) : (
                <Archive className={ICON} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              data-no-drag=""
              aria-label={`Delete ${deck.name}`}
              {...tip("Delete", { describes: false })}
              onClick={(e) => onAskDelete(deck, e.currentTarget)}
              className={cn(ICON_BUTTON, "hover:text-destructive")}
            >
              <Trash2 className={ICON} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {choosingFolder && (
        <MoveToFolder
          label={`Move ${deck.name} to a folder`}
          nodes={nodes}
          currentId={folderId}
          pending={moving}
          onPick={onMove}
          onClose={onClosePanel}
        />
      )}

      {confirming && (
        <DeleteConfirm
          deck={deck}
          cards={`${deck.cardCount} ${unit}`}
          pending={decks.remove.isPending}
          onConfirm={() => onConfirmDelete(deck)}
          onCancel={onCancelPanel}
          onClose={onClosePanel}
        />
      )}
    </li>
  );
}

/**
 * What a cover is doing about its image — `CardGrid`'s `Tile`, in the one shape a deck needs.
 *
 * The frame is its own, because the two disagree about what a failure *looks* like: a card
 * tile falls back to the card's own name inside the frame, while a deck tile already has its
 * name in the caption underneath and needs the frame to say what happened instead — and it has
 * a third thing to say, "No cover", which is not a failure at all. What is shared is
 * {@link useImageRetry}: the schedule, and the reason for it.
 *
 * **One thing changes what this frame should be painting, and it changes the URL.** Picking a
 * different card hands this component a different {@link coverUrl}, which is the reset the retry
 * hook does and the key `CardImage` puts on its own `<img>` — so nothing about staleness is
 * written here.
 *
 * **It took a `key` until 2026-08-31, and the reason it needed one is the reason the feature is
 * gone.** A cover could be a picture the reader had chosen off disk, served at `/cover/<deckId>`
 * — a route naming the *deck* rather than the picture, with `images.ts` forbidding a
 * cache-buster on it. Replacing that file therefore changed no URL at all, and the `no-store`
 * the route was served with never got a say: a header decides what happens to a *request*, and a
 * browser with no reason to make one goes on painting the frame it already decoded. So the
 * custom arm was keyed on `deck.updatedAt`, which every write to a deck moves — a whole-second
 * floor, since `decks.updated_at` is `unixepoch()`, so two uploads inside one clock second left
 * the element in place. This screen was where it bit: `DeckSettingsDialog`, the surface that
 * uploaded a cover, is mounted right here over this wall. Every line of that is now unreachable,
 * because a printing's URL names its own picture.
 *
 * **The card-art arm deliberately took no key even then**, and that is what survives: `updatedAt`
 * moves for very nearly every write to the deck — a rename does, and `deck_set_view_state` is
 * the one that deliberately does not, because reading a deck is not editing it — so keying it
 * would throw away a crop the browser has already decoded and leave the tile blank while it came
 * back, for a rename.
 *
 * ## The bottom corners, which belong to whatever is under the picture
 *
 * **`rounded-t-lg` and never all four**, because {@link DeckColorBar} is always under this crop.
 * The band is a 20px solid fused to the bottom edge, so for the two to read as one object the
 * crop stops rounding the edge they share.
 *
 * **It was conditional for one day and the condition is gone** (2026-09-08). The band used to
 * draw nothing for a deck with no pips, so this frame took a `fused` prop off `hasColorBar` and
 * kept all four of its corners when it was on its own — which was right about the *corners* and
 * wrong about the wall: a bandless tile stood 20px shorter than its neighbours, and in a grid of
 * stretched cells that put one tile's name and caption out of line with the row. The band now
 * always draws, empty where there is nothing to say, so there is no case left where this crop has
 * nothing under it and no question for a call site to answer. `DeckColorBar`'s own head carries
 * the argument.
 *
 * ## The illustrator's name, which is this frame's since 2026-09-07
 *
 * **It is a tooltip on the picture now, where it was a line of text under the tile — and this is
 * a policy question rather than a tidy-up.** The rule is Scryfall's, it is a *must*, and where it
 * lives is worth stating because **nothing in this repo named a URL for it before 2026-09-07** —
 * this file said "Scryfall's image policy" and left a reader to find it. The obvious page to look
 * on is `docs/api/images`, and it is **not** on it. The Card Imagery page carries no artist rule at
 * all any more — it is a table of image variants and their statuses, and the word "artist" does
 * not appear on it. The rule is on `https://scryfall.com/docs/api`, under *"When using images
 * from Scryfall, you must adhere to the following guidelines"*, and reads verbatim (fetched live
 * 2026-09-07):
 *
 * > When using the art_crop, list the artist name and copyright elsewhere in the same interface
 * > presenting the art crop, or use the full card image elsewhere in the same interface.
 * >
 * > Users should be able to identify the artist and source of the image somehow.
 *
 * So it is satisfied two ways, and neither of them is "a permanent line under every tile". The
 * gallery draws `art` crops and shows no full card image anywhere, so it has to take the first
 * arm: **the artist has to stay reachable here.** The tooltip is that, and it satisfies
 * *somehow* more directly than the line did — the name is on the picture it belongs to, which is
 * where a reader who wants to know who painted it points, rather than under a different element
 * of the tile.
 *
 * **The credit and nothing else.** Issue #840 led this bubble with the deck's description; issue
 * #912 moved the description into the deck editor, as a band beside the notes and to-do lists
 * (`DeckDescriptionPanel`), where it is read at full length rather than clamped under a pointer.
 *
 * **Always shown, never `whenClipped`.** That option opens a tooltip only when the anchor's own
 * text is genuinely cut off, which is exactly right for a truncating cell repeating itself and
 * exactly wrong here: there is no text in this frame to clip, so a `whenClipped` binding would
 * open for nobody and the name would be unreachable on every tile in the gallery. The credit is
 * the one hint on this tile that is not a convenience.
 *
 * **`describes` is left at its default, where the four controls in the tray pass
 * `describes: false`.** Those already say their words in an `aria-label`, so a description would
 * be the same sentence twice; this frame says the artist nowhere else, and the guideline asks
 * that a reader be able to identify them *somehow*. The `alt` stays empty — the crop is
 * decorative, the deck's name is two lines down, and putting the illustrator into the tile's
 * accessible name would announce a painter before the deck on every tile on the wall.
 */
function Cover({ deck }: { deck: DeckRow }) {
  const tip = useTooltip();
  const url = coverUrl(deck);
  const chosen = hasCover(deck);
  const image = useImageRetry(url);

  return (
    <span
      // `null` binds nothing — `useTooltip` refuses falsy content — so a deck with no artist to
      // credit is a frame with no hint, which is the same silence {@link coverUrl} answers with
      // for the picture itself. The two cannot come apart: they are one test on one field.
      {...tip(deck.coverArtist && `Art by ${deck.coverArtist}`)}
      className={cn(
        "grid w-full place-items-center overflow-hidden bg-surface",
        // The join rather than a decoration: a rounded corner over a square band is a picture
        // sitting *on* something, and the two are meant to be one object. Unconditional, because
        // the band always draws — see the note above the component. `overflow-hidden` above is
        // what makes it reach the crop as well as the frame.
        "rounded-t-lg",
      )}
      style={{ aspectRatio: ART_ASPECT }}
    >
      {image.src ? (
        <CardImage
          // Decorative: the deck's name is in the caption two lines down, and an `alt` here
          // would announce the tile twice.
          alt=""
          // No `key` of this component's own: `CardImage` keys itself on the `src`, which is
          // the whole answer for a card cover, because a different printing is a different URL.
          // See the note above the component for the key this had while a cover could be a file.
          src={image.src}
          loading="lazy"
          onError={image.onError}
          className={cn(
            "size-full object-cover transition-transform duration-150",
            "group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100",
          )}
        />
      ) : (
        // Says what the empty frame is for rather than leaving a grey rectangle that reads as
        // a rendering fault — and tells "this deck has no cover yet" apart from "the art did
        // not arrive", which are two different things to do something about. Out of the
        // accessible name, which is the deck.
        // Inside the frame, so it takes the frame's scale like everything else drawn on a tile —
        // three words centred in a doubled box at their shipped size read as a caption that
        // missed the zoom.
        <span aria-hidden="true" className="text-[calc(0.7rem*var(--mark-scale,1))] text-dim">
          {!chosen ? "No cover" : image.retrying ? "Retrying…" : "No image"}
        </span>
      )}
    </span>
  );
}

/**
 * The one question this view asks before doing something it cannot undo.
 *
 * `deckDelete` really deletes — the deck row and every `deck_cards` row in it, by cascade — and
 * a deck is minutes of work, so the destructive control asks once, in words, naming what it
 * would take and offering the reversible thing instead.
 *
 * **It says where the cards go, and it says so unconditionally.** A card is in a deck because
 * its collection row physically sits in that deck's group, so deleting the deck does not
 * destroy anything the reader owns — the copies are refiled into `Recently removed`, the one
 * pinned folder in the collection that exists to catch them. "Its 60 cards go with it" was
 * true of the rows and wrong about the cardboard, which is the half a reader is actually
 * afraid of. The collection's own folder-delete confirmation set the precedent — "Its cards
 * move back to your collection; folders inside it are deleted" — and it is the same rule: a
 * destructive question names the destination as well as the loss.
 *
 * **No checkbox and no "ask me each time."** Where the copies land is a fact about the write
 * rather than a choice being offered, and a switch here would imply the other answer exists.
 */
function DeleteConfirm({
  deck,
  cards,
  pending,
  onConfirm,
  onCancel,
  onClose,
}: {
  deck: DeckRow;
  cards: string;
  pending: boolean;
  onConfirm: () => void;
  /** The Cancel control, which is *in* here: hands the caret back to what opened the layer. */
  onCancel: () => void;
  /** Focus left the layer on its own. Closes and hands nothing back. */
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  // The caret moves into the layer, as it does for every other one in the app: the panel's
  // own controls are then the next thing Tab reaches, and Escape has something to hand back.
  // Neither button is focused — the reader has not decided yet, and a stray Enter should not
  // decide for them.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="dialog"
      aria-label={`Delete ${deck.name}`}
      data-no-drag=""
      // Anchored to the tile, not portalled: the shipped CSP is `style-src 'self'` and every
      // overlay primitive in reach injects a runtime <style> the moment it opens — fine under
      // `tauri dev`, blank in a packaged build. `SetCombobox`'s decision, for its reason. Not
      // `aria-modal` either: the gallery behind it stays live.
      // `top-8` rather than the tile's own top edge: the actions row stays where it was, so
      // the question reads as having dropped out of the control that asked it — and the
      // control the caret goes back to is still on screen while the reader decides.
      className={cn(
        "absolute inset-x-0 top-8 rounded-lg border border-border bg-bg/95 p-2",
        "text-xs shadow-lg",
        LAYER.popup,
        // No focus outline: a landing pad, not a control — `tabIndex={-1}` only so the caret has
        // somewhere to go while the confirmation is open, and neither Tab nor an arrow reaches
        // it. Its two buttons keep theirs. `packages/ui/lib/focus.ts` has the rule.
      )}
      // Clicking or tabbing away is an answer too, and it is the safe one — `onClose`, not
      // `onCancel`: the reader is already somewhere else, and yanking the caret back to the
      // trash icon would bounce a Tab forward straight backwards.
      //
      // Not while the delete is in flight. `Delete deck` disables itself on the press, a
      // disabled control is blurred by the browser with no `relatedTarget` at all, and this
      // handler would read that as the reader leaving and take the panel down mid-write —
      // so the pending state is never seen and the answer arrives over a question that is
      // no longer on screen.
      onBlur={(e) => {
        if (pending) return;
        if (!panelRef.current?.contains(e.relatedTarget)) onClose();
      }}
    >
      <p>Delete “{deck.name}”?</p>
      <p className="mt-1 text-dim">
        Its {cards} {deck.cardCount === 1 ? "moves" : "move"} to Recently removed. To keep the
        deck, archive it instead.
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          className={cn(
            "rounded-md border border-destructive px-2 py-1 text-destructive",
            "transition-colors duration-150 hover:bg-destructive hover:text-bg",
            "disabled:opacity-50 motion-reduce:transition-none",
            FOCUS,
          )}
        >
          Delete deck
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={cn(
            "rounded-md border border-border px-2 py-1 text-dim",
            "transition-colors duration-150 hover:text-text motion-reduce:transition-none",
            FOCUS,
          )}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The marks laid **on** a tile's art — the reader's tags, what kind of deck it is and the bracket
 * it reads as — in one box that is exactly the cover's box. {@link DeckTile} mounts it where its
 * comment says why the box is a sibling of the button; {@link DeckPickTile} mounts the same one,
 * so a deck wears the same marks on every wall it is drawn on.
 *
 * `overflow` is the tile's own {@link useTagOverflow}: the tile measures the row once and hands
 * the answer both here and to {@link TagHover} inside its button, which is where the hover over a
 * clipped row has to live.
 */
function ArtMarks({
  deck,
  badge,
  bracketLabel,
  edgeTaken,
  overflow: { rowRef, moreRef, reserve },
  onToggleList,
}: {
  deck: DeckRow;
  badge: DeckBadge | null;
  bracketLabel: string | null;
  edgeTaken: boolean;
  overflow: TagOverflow;
  /** Turn a theory deck's tile to its other list; absent where the chip is only a reading. */
  onToggleList?: () => void;
}) {
  useTileListOf(deck.id); // redrawn when this deck's chip is pressed
  const hasMarks = badge !== null || bracketLabel !== null;
  const tagsHidden = reserve !== null && deck.tags.length > 0;
  if (!hasMarks && deck.tags.length === 0) return null;
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0"
      style={{ aspectRatio: ART_ASPECT }}
    >
      {/* The reader's own tags, in one row **above** the two marks (issue #834) — and on the
          art's bottom edge, in their place, on a deck that wears neither: a Modern list read
          against the binder has no badge and no bracket, and a row floating a mark's height
          above an empty edge would read as a layout fault.

          **Outside the `<button>` for the marks' reason, and a list for its own.** The tile
          is still named for its deck, and a reader who cannot see the row hears `Tags` and
          then each word, rather than three stray phrases after a bracket.

          **One line, and whole tags only.** `flex-wrap-reverse` fills the bottom line first
          and stacks any overflow *above* it, where the box — exactly one tag tall — clips
          it. So a deck with more tags than the tile is wide shows the first few entire
          rather than the last one cut through the middle of a word; a single tag wider than
          the tile truncates instead (`TILE_TAG`).

          **And it says when it has dropped one** (issue #901). The row is measured
          (`useTagOverflow`), and when the tags want more than the line an `…` pill stands at
          its end, with its own width kept clear as `padding-right` so the tags wrap off
          before it rather than under it; the whole list is a hover on the row (the box in
          the button above says why the hover is not here). The pill is always mounted — its
          width has to be known before it is shown — and `aria-hidden`, because the list
          already holds every tag for a screen reader and `…` is not one of them.

          **Packed to the right**, over the bracket, which is where the issue drew it and
          the corner the tile already uses for "how to think about this deck". The row is as
          wide as the art less the marks' own inset, so a long list runs back toward the
          badge's corner before it wraps. Its place is {@link tagRowBox}. */}
      {deck.tags.length > 0 && (
        <ul
          ref={rowRef}
          aria-label="Tags"
          className={cn(
            tagRowBox(edgeTaken),
            "flex flex-wrap-reverse content-start justify-end overflow-hidden",
            "gap-[calc(0.25rem*var(--mark-scale,1))]",
          )}
          style={tagsHidden ? { paddingRight: reserve } : undefined}
        >
          {deck.tags.map((tag) => (
            <li key={tag} data-tag="" className={TILE_TAG}>
              {tag}
            </li>
          ))}
          <li
            ref={moreRef}
            aria-hidden="true"
            className={cn(TILE_TAG, "absolute right-0 bottom-0", !tagsHidden && "invisible")}
          >
            …
          </li>
        </ul>
      )}
      {/* What kind of deck this is — that it keeps a plan, or that it keeps no cardboard.
          Absent on the ordinary one-list deck, which is the majority of the wall;
          {@link deckBadge} argues why that absence is the rule rather than an omission. */}
      {badge === "VIRTUAL" && (
        <span className={cn(TILE_MARK, BADGE_PLACE)}>{badge}</span>
      )}
      {/* A theory deck's chip is the tile's switch between its two lists (`tileList`): the
          gold word is the list the count, the verdict and the colour bar are read from. It is
          the tile's own choice and never the list the deck opens on (issue #1769). A
          button only where a host hands it `onToggleList` — the Playtesting lobby's wall only
          picks decks, so there it says which list is showing and nothing more. */}
      {badge === "THEORY | ACTUAL" && (
        <ListChip showing={tileList(deck)} onToggle={onToggleList} />
      )}
      {/* What the deck reads as, in the opposite corner of the same edge — one mark for what
          the deck *is* and one for how strong it is, which is the pair a reader browses a
          wall by.

          **Never dashed, and that is the one thing it does not take from the badge.** The
          dash means provisional — a plan, a container, something not yet standing for itself
          — and a bracket is an estimate, which is a different word: it is the deck's real
          strength as the cards read today, not a strength the deck intends to have.

          **`null` draws nothing, exactly as the caption's segment did.** It covers both "this
          format has no command zone" and "nothing has answered yet", and the two are treated
          alike on purpose — neither is a fact about the deck worth a mark, and a placeholder
          for the second would be a pill that appeared a beat after the wall did. Never
          `Bracket ?`, never a skeleton, never a dash.

          `uppercase` rather than a second string: the words are {@link bracketLabel}'s and
          the page's, the shape is the tile's. */}
      {bracketLabel !== null && (
        <span className={cn(TILE_MARK, "right-[calc(0.375rem*var(--mark-scale,1))] uppercase")}>
          {bracketLabel}
        </span>
      )}
    </div>
  );
}

/** Where the kind mark sits on the art's bottom edge — the left corner, the bracket's opposite. */
const BADGE_PLACE = "left-[calc(0.375rem*var(--mark-scale,1))]";

/**
 * `THEORY | ACTUAL`, the word for the list the tile shows in bold ({@link ListWords}) — a switch
 * between a theory deck's two lists, whatever either holds, so an empty or oversized list is
 * never hidden.
 *
 * As a button it sits outside the tile's own `<button>` (the marks' overlay) and takes back the
 * `pointer-events` the overlay sets to none, and `data-no-drag` keeps a press on it from being the
 * start of a drag of the deck.
 */
function ListChip({ showing, onToggle }: { showing: DeckVariant; onToggle?: () => void }) {
  if (onToggle === undefined) {
    return (
      <span
        className={cn(TILE_MARK, BADGE_PLACE)}
        role="img"
        aria-label={listChipLabel(showing, false)}
      >
        <ListWords showing={showing} />
      </span>
    );
  }
  return (
    <button
      type="button"
      data-no-drag=""
      onClick={onToggle}
      aria-label={listChipLabel(showing, true)}
      className={cn(TILE_MARK, BADGE_PLACE, "pointer-events-auto hover:bg-bg/90", FOCUS)}
    >
      <ListWords showing={showing} />
    </button>
  );
}

/**
 * The hover over a tag row that cannot draw every tag (issue #901): the whole list, as pills, on
 * the strip the row occupies — mounted **inside** a tile's button, where {@link DeckTile}'s note
 * at its mount says why. One component for both tiles that draw it, so the strip and the row
 * cannot come to cover different parts of the picture.
 */
function TagHover({ tags, edgeTaken }: { tags: readonly string[]; edgeTaken: boolean }) {
  const tip = useTooltip();
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0"
      style={{ aspectRatio: ART_ASPECT }}
    >
      <span
        data-tag-hover=""
        className={cn(tagRowBox(edgeTaken), "pointer-events-auto")}
        {...tip(
          <ul className="flex flex-wrap gap-1 py-0.5">
            {tags.map((tag) => (
              <li key={tag} className={TIP_TAG}>
                {tag}
              </li>
            ))}
          </ul>,
          { describes: false },
        )}
      />
    </span>
  );
}

/**
 * `Modern · Arena · 60 cards` — what rules the list is built to, where it is played and how big
 * it is. One definition for every tile that captions a deck; {@link DeckTile}'s note on the line
 * says why `Any` is never printed and why the bracket is not a fourth segment. The count goes red
 * when it does not fit the format ({@link DeckCardCount}, issue #1524), and it is the count of
 * the list the tile's `THEORY | ACTUAL` chip shows ({@link tileList}).
 */
function DeckCaption({ deck, sizeProblem }: { deck: DeckRow; sizeProblem: string | null }) {
  useTileListOf(deck.id); // redrawn when this deck's chip is pressed
  return (
    <>
      {deck.formatName ?? deck.formatKey}
      {deck.gameKey !== ANY_GAME && ` · ${gameLabel(deck.gameKey)}`} ·{" "}
      <DeckCardCount count={tileCardCount(deck)} list={tileList(deck)} problem={sizeProblem} />
    </>
  );
}

/**
 * A deck on a wall it is only **picked** from — the Playtesting lobby's — drawn exactly as the
 * gallery draws it and holding none of the gallery's hands: no menu, no drag, no tray, no rename.
 * The reader there is choosing a deck to play, not managing one.
 *
 * **Built from {@link DeckTile}'s own parts** — {@link Cover}, {@link DeckColorBar}, the name and
 * caption lines, {@link ArtMarks} and {@link TagHover} — so the two walls cannot come to draw one
 * deck two ways, and every argument on that tile about why a part sits where it does holds here.
 *
 * What it adds is the pick. `picked` rings the picture — cover and band, the object the reader
 * pointed at — in accent, the app's selection mark. `corner` is laid on the art's top edge for
 * the page to say what the pick means (the lobby's seat plates): outside the button for the
 * marks' reason, so the tile is still named for its deck, and in the art's own box so it lands on
 * the picture at every zoom.
 */
export function DeckPickTile({
  deck,
  pips,
  bracketLabel,
  bracketExpected,
  sizeProblem,
  zoom,
  picked,
  onPick,
  corner,
}: {
  deck: DeckRow;
  /** The deck's printed pips, as {@link DeckTile} takes them — `null` draws a bare band. */
  pips: PipCounts | null;
  /** As {@link DeckTile}'s: the pill's words, or `null` for none. */
  bracketLabel: string | null;
  /** As {@link DeckTile}'s: whether a pill is coming, which places the tag row. */
  bracketExpected: boolean;
  /** As {@link DeckTile}'s: why the count does not fit the format, or `null`. */
  sizeProblem: string | null;
  /** How large the reader draws the deck gallery — the lobby's wall follows the same zoom. */
  zoom: number;
  picked: boolean;
  onPick: (deck: DeckRow) => void;
  corner?: ReactNode;
}) {
  const colorsLabel = deckColorsLabel(pips);
  const badge = deckBadge(deck);
  const edgeTaken = badge !== null || bracketLabel !== null || bracketExpected;
  const overflow = useTagOverflow(deck.tags.join("\n"));
  const tagsHidden = overflow.reserve !== null && deck.tags.length > 0;
  return (
    <li style={cardScaleVars(zoom)} className="group relative">
      <button
        type="button"
        onClick={() => onPick(deck)}
        className={cn("block w-full rounded-lg text-left", FOCUS)}
      >
        {/* The ring goes round the crop and the band together — one object, as the gallery's
            note on the band argues — and the wrapper adds no gap, margin or edge between them. */}
        <span className={cn("block rounded-lg", picked && "ring-2 ring-accent")}>
          <Cover deck={deck} />
          <DeckColorBar pips={pips} />
        </span>
        <span className={NAME_LINE}>{deck.name}</span>
        {colorsLabel !== null && <span className="sr-only">{colorsLabel}</span>}
        <span className={CAPTION_LINE}>
          <DeckCaption deck={deck} sizeProblem={sizeProblem} />
        </span>
        {tagsHidden && <TagHover tags={deck.tags} edgeTaken={edgeTaken} />}
      </button>
      <ArtMarks
        deck={deck}
        badge={badge}
        bracketLabel={bracketLabel}
        edgeTaken={edgeTaken}
        overflow={overflow}
      />
      {corner !== undefined && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0"
          style={{ aspectRatio: ART_ASPECT }}
        >
          {corner}
        </div>
      )}
    </li>
  );
}
