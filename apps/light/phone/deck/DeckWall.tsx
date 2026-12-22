import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { TriangleAlert } from "lucide-react";
import { QuantityTag } from "@grimoire/ui/features/decks/CardMarks";
import type { CardGroup } from "@grimoire/ui/features/decks/grouping";
import type { DeckCard } from "@grimoire/ui/lib/ipc";
import type { Currency, Marketplace } from "@grimoire/ui/lib/marketplace";
import { useElementWidth } from "@grimoire/ui/lib/useElementWidth";
import { cn } from "@grimoire/ui/lib/utils";
import { deckCardItem } from "../items";
import { GAP } from "../wall";
import { useWallColumns } from "../wallDensity";
import { WallTile } from "../WallTile";
import { Pile } from "./Pile";

/** The wall's inset from the page's edges, each side — `CardWall`'s `p-3`, so a deck's tiles
 *  stand where a search's do and the two walls draw one tile size at one density. */
const INSET = 12;

/**
 * A deck drawn as a wall of cards (issue #1779) — **each pile a wall of its own** under the pile's
 * heading, in the page's order: the command zone, the deck's piles, the piles played beside it.
 *
 * **The tiles are the phone's** (`WallTile`), the ones Search, the collection and the wishlist
 * draw, at the width those walls draw them (`wall.ts`), so a card looks one way everywhere on this
 * face. **The density is theirs too**: two fingers apart for bigger cards, together for more of
 * them — `useWallColumns`, the one offset every wall on the face reads (`wallDensity.ts`), so a
 * reader who pinched Search to three columns opens a deck in three. That is a column count and
 * never `cardZoom`, which the mobile layout record (2026-08-28) leaves frozen on a touchscreen and
 * this does not touch.
 *
 * **Not virtualised**, where every other wall on the face is, because a deck is not a search: it
 * is a hundred rows or so where a search is thousands, the list view beside it has always mounted
 * every row, and a mounted wall keeps each pile a real `<section>` around a real list — the same
 * landmarks in both views ({@link Pile}), and heights the browser lays out rather than ones this
 * file would have to sum. What a mounted wall must not do is fetch a hundred pictures nobody has
 * scrolled to, so every tile asks for its picture `lazy`.
 *
 * It scrolls with the page rather than inside itself: the deck's figures are above it and the
 * side rail below, in the page's one scroller (`scroller`), which is also what the pinch is heard
 * on — anywhere on the page, as anywhere on a shelved wall's header is.
 */
export function DeckWall({
  scroller,
  piles,
  marketplace,
  renderTile,
}: {
  /** The page's scroller — where a pinch is heard and whose place a pinch keeps. */
  scroller: RefObject<HTMLElement | null>;
  /** The piles to draw, in the page's order. */
  piles: readonly CardGroup[];
  marketplace: Marketplace;
  /** One deck row as a tile — the page's, which holds the marks and the presses. */
  renderTile: (card: DeckCard) => ReactNode;
}) {
  // The whole width, less the inset the tiles are drawn inside: the box measured is the piles'
  // own, which runs edge to edge so their headings and rules can, and `0` stays unmeasured.
  const [measure, width] = useElementWidth<HTMLDivElement>();
  const columns = useWallColumns(scroller, width > 0 ? Math.max(0, width - 2 * INSET) : 0);
  useKeepTile(scroller, columns);
  return (
    <div ref={measure}>
      {piles.map((group) => (
        <Pile key={group.key} group={group} marketplace={marketplace}>
          {(id) => (
            <ul
              aria-labelledby={id}
              // A switched-off pile is dimmed as the list dims it, and as the desktop's Grid dims
              // its tiles; the heading's own marker says why.
              className={cn("grid px-3 pt-1 pb-3", !group.isActive && "opacity-70")}
              // Inline, because the count moves with the pinch and a class built from a number
              // emits no rule (`GridView`'s note). `minmax(0, 1fr)` so a long name in a chin can
              // never widen its column past its share.
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: GAP }}
            >
              {group.cards.map((card) => (
                <li key={card.id} data-tile={card.id} className="flex min-w-0">
                  {renderTile(card)}
                </li>
              ))}
            </ul>
          )}
        </Pile>
      ))}
    </div>
  );
}

/**
 * One deck row as a wall tile: the phone's `WallTile`, saying what the deck says about the card.
 *
 * - **Its name is the editor's sentence** (`deckCardName`, handed in as `name`) — the list row's
 *   name, word for word, so every mark below is also said and the two views name one card alike.
 * - **The desktop deck's own tag on the art** (`QuantityTag`): the copies, painted in the label's
 *   colour, with the Game Changer crown and the note glyph — one object carrying four facts, as
 *   it is on the desktop's Stacks and Grid, in the corner every phone wall draws its count in.
 *   Drawn at one copy too, as the desktop draws it: a deck's count is what the deck plays, and
 *   the label rides on it.
 * - **A card owned short of the deck's count** wears the list's red dot beside the tag.
 * - **A card that breaks a rule** is outlined in the destructive colour, as the desktop's tile
 *   is, and carries the list's warning glyph in the art's free corner — a glyph as well as a
 *   colour, because a colour alone says nothing to a reader who cannot tell red.
 * - **`⋯` opens the row's action sheet**, named as the list's `⋯` is (`actionsLabelOf`).
 */
export function DeckTile({
  card,
  currency,
  name,
  actionsLabel,
  ruleBreak,
  short,
  noted,
  onOpen,
  onAct,
}: {
  card: DeckCard;
  currency: Currency;
  /** `deckCardName` over this row — the whole of what the tile's press is called. */
  name: string;
  actionsLabel: string;
  /** The rule this row breaks, in words, or `null`. */
  ruleBreak: string | null;
  /** `deckCardShort` — owned short of what the deck plays, on a deck that reads the binder. */
  short: boolean;
  /** `deckCardNoted` — a deck note names this card. */
  noted: boolean;
  onOpen: (cardId: string) => void;
  onAct: () => void;
}) {
  return (
    <WallTile
      item={deckCardItem(card, currency)}
      name={name}
      onOpen={() => onOpen(card.cardId)}
      onActions={onAct}
      actionsLabel={actionsLabel}
      loading="lazy"
      className={cn("min-w-0 flex-1 rounded-lg", ruleBreak !== null && "ring-2 ring-destructive")}
      marks={
        <>
          <span aria-hidden className="absolute bottom-1 left-1 flex items-center gap-1">
            <QuantityTag
              quantity={card.quantity}
              name={card.labelName}
              color={card.labelColor}
              gameChanger={card.gameChanger === true}
              cardName={card.name}
              noted={noted}
            />
            {short && (
              <span className="size-2 shrink-0 rounded-full bg-destructive shadow-[0_0_0_1px_var(--color-bg)]" />
            )}
          </span>
          {ruleBreak !== null && (
            // Bottom-right: top-left is the `⋯`, top-right the finish chip, bottom-left the tag.
            <span
              aria-hidden
              className="absolute right-1 bottom-1 flex size-6 items-center justify-center rounded-full bg-bg/88 shadow-sm"
            >
              <TriangleAlert className="size-3.5 text-destructive" />
            </span>
          )}
        </>
      }
    />
  );
}

/**
 * A point on the wall the reader is looking at, held to a card: which row's tile, how far down it
 * as a share of its height (`0` its top, `1` its bottom), and how far below the top of the glass
 * that point stood. A point in the gap or the heading above a tile is read as its top: those are
 * fixed heights, and a share of them scaled by a tile five times taller put the point in the card
 * before (measured going from four columns to one).
 */
interface Anchor {
  key: string;
  at: number;
  y: number;
}

/**
 * The tile at the point (`x`, `y`, viewport px) on `scroller`'s wall: the row that point is in or
 * just above — the first whose bottom is below `y` — and, in that row, the tile nearest `x`. `null`
 * once every tile is above `y`, which is a reader down in the side rail.
 *
 * The row is found by a binary search, because tiles in document order never stand higher than
 * the tile before them (row by row, then pile by pile), so a question costs a handful of
 * measurements and not one per tile; the row itself is a few tiles wide.
 */
function tileAt(scroller: HTMLElement, x: number, y: number): Anchor | null {
  const tiles = scroller.querySelectorAll<HTMLElement>("[data-tile]");
  let lo = 0;
  let hi = tiles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tiles[mid].getBoundingClientRect().bottom > y) hi = mid;
    else lo = mid + 1;
  }
  const first = tiles.item(lo) as HTMLElement | null;
  if (first === null) return null;
  const top = first.getBoundingClientRect().top;
  let best = first;
  let bestBox = first.getBoundingClientRect();
  for (let i = lo + 1; i < tiles.length; i++) {
    const box = tiles[i].getBoundingClientRect();
    if (box.top !== top) break;
    const away = (b: DOMRect) => Math.max(b.left - x, x - b.right, 0);
    if (away(box) < away(bestBox)) {
      best = tiles[i];
      bestBox = box;
    }
  }
  if (bestBox.height <= 0) return null;
  return {
    key: best.dataset.tile ?? "",
    at: Math.max(0, (y - bestBox.top) / bestBox.height),
    y: y - scroller.getBoundingClientRect().top,
  };
}

/** The middle of `scroller`'s glass, in viewport px — the point a reader is looking at when
 *  nothing says otherwise. */
function middleOf(scroller: HTMLElement): { x: number; y: number } {
  const box = scroller.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/**
 * **Keep the reader's place when the columns change under them** — a pinch, or a phone turned on
 * its side: the card being looked at is put back where it stood, the same part of it on the same
 * line, so the wall grows or shrinks about it rather than about its top edge.
 *
 * - **Under a pinch, the card under the two fingers** — their midpoint as the second finger
 *   lands, which is the point a pinch zooms about everywhere else a reader has met one — **held
 *   for the whole gesture**. A pinch that keeps going steps more than once, and after each step
 *   the wall has reflowed, so a different card is under the fingers: re-noted per move (or by the
 *   scroll each step makes), the second step held that other card and the first one drifted off.
 *   Heard in the **capture** phase, so it is noted before `useWallColumns`' own listener, in the
 *   bubble phase, can step the columns.
 * - **Otherwise, the card under the middle of the glass**, noted as the reader scrolls (once a
 *   frame) — what a phone turned on its side keeps. Anchored at the top instead, a tile mostly
 *   scrolled past shrank clean off the glass and took the reader's place with it; anchored at the
 *   first tile of a row, a pinch out from four columns kept the wrong card of the four (both
 *   measured at 360px in headless Chromium under touch emulation, 2026-12-06).
 *
 * Nothing noted is a reader who has neither scrolled nor pinched since the wall was drawn — at
 * the top of the deck, which is where they stay.
 *
 * `useKeepPlace` (`wallDensity.ts`) answers this for the virtualised walls by scaling the offset
 * with the wall's height, which is exact there because the wall is the whole of the scroller. Here
 * it is not — the figures are above it, a heading above every pile and the side rail below, none
 * of which a pinch resizes — so the place is kept by the card itself.
 */
function useKeepTile(scroller: RefObject<HTMLElement | null>, columns: number): void {
  const anchor = useRef<Anchor | null>(null);

  useEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    let frame = 0;
    // Two fingers are down: the card they landed on is the anchor until one lifts.
    let pinching = false;
    const note = () => {
      frame = 0;
      if (pinching) return;
      const { x, y } = middleOf(el);
      anchor.current = tileAt(el, x, y);
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(note);
    };
    const onDown = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      pinching = true;
      const [a, b] = [e.touches[0], e.touches[1]];
      anchor.current = tileAt(el, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
    };
    const onUp = (e: TouchEvent) => {
      if (e.touches.length < 2) pinching = false;
    };
    const capture = { passive: true, capture: true };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("touchstart", onDown, capture);
    el.addEventListener("touchend", onUp, capture);
    el.addEventListener("touchcancel", onUp, capture);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("touchstart", onDown, capture);
      el.removeEventListener("touchend", onUp, capture);
      el.removeEventListener("touchcancel", onUp, capture);
      cancelAnimationFrame(frame);
    };
  }, [scroller]);

  // Before paint, or one frame shows the wall reflowed at the old offset.
  useLayoutEffect(() => {
    const el = scroller.current;
    const was = anchor.current;
    if (el === null || was === null) return;
    const tile = Array.from(el.querySelectorAll<HTMLElement>("[data-tile]")).find(
      (t) => t.dataset.tile === was.key,
    );
    // A row that has gone (removed since) leaves nothing to hold on to.
    if (tile === undefined) return;
    const box = tile.getBoundingClientRect();
    const drift = box.top + was.at * box.height - (el.getBoundingClientRect().top + was.y);
    el.scrollTo({ top: el.scrollTop + drift, behavior: "instant" });
  }, [scroller, columns]);
}
