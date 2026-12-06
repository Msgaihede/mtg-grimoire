import { useMemo, useState } from "react";
import { Dialog } from "@grimoire/ui/components/Dialog";
import type { DeckCore } from "@grimoire/ui/features/decks/useDeckCore";
import { inDeckByOracle } from "@grimoire/ui/features/decks/inDeck";
import {
  useCardSearch,
  type ColorKey,
  type FormatFilterOption,
} from "@grimoire/ui/features/search/useCardSearch";
import { count } from "@grimoire/ui/lib/counts";
import type { DeckCard } from "@grimoire/ui/lib/ipc";
import { searchItem } from "../items";
import type { WallItem } from "../CardWall";
import { SearchLine, SearchResults } from "../pages/SearchPage";
import { useMore } from "../pages/parts";
import { toasted } from "../toasted";
import { ReceiptBar, type Receipt } from "./receipt";

/**
 * **Add cards** — the card database, searched from a deck, where a press on a tile puts one copy
 * of that printing into the list on screen.
 *
 * **The desktop's docked search panel, as a sheet**: the same `useCardSearch`, opened on the deck's
 * own format where the database can answer it (`defaultFormat`, a seed the reader can move — the
 * editor's `searchFormatDefault` rule), on a commander deck's colour identity (`defaultColors`,
 * the editor's `searchColorsDefault`, issue #1725) and counting owned copies as *copies this deck can use*
 * (`availableForDeck`). The line and the wall are the Search page's own, so the box, the filters
 * sheet and the count read here exactly as they do there.
 *
 * **One copy per press**, the app's rule for every Add: a playset is four presses. It is
 * `useDeck`'s `addCard` with `deckDefault`, so the card lands in the pile Deck settings names for
 * new cards — and, where that is Auto, in the pile the card's Oracle tags file it under, the
 * editor's own rule, resolved in the mutation rather than here. A token is filed as one of the
 * deck's token entries by Rust, as everywhere.
 *
 * **A sheet over the page, not a place**: page state, as the filters sheet is. Its foot is the
 * write's receipt — what the deck's history filed, how many of that card the list now holds, and
 * `Undo`. **Each press also toasts** (`Added “Sol Ring” to “Atraxa”`): it is the desktop's docked
 * search panel, whose adds the owner's rule counts — one press, one copy, one toast. Not Quick Add,
 * which is a box typed into on the page, and not a stepper.
 *
 * **Each tile marks the copies the deck already holds** (issue #1776) — the Decks glyph and a
 * count in the art's bottom-right corner, by card rather than by printing and across every pile,
 * the desktop column's `inDeckByOracle` rule. The receipt's `N in this list` is the other
 * question: that printing, after the press.
 *
 * The body is mounted only while the sheet is open (`Dialog` mounts children only then), so the
 * search asks nothing until a reader presses `Add cards`.
 */
export function AddCards({
  open,
  deck,
  cards,
  listWord,
  defaultFormat,
  defaultColors,
  receipt,
  onClose,
}: {
  open: boolean;
  deck: DeckCore;
  cards: readonly DeckCard[];
  /** `Theory` / `Actual` on a deck that keeps a plan, `null` on one that does not. */
  listWord: string | null;
  defaultFormat: FormatFilterOption | null;
  /** The commander's colour identity, or `null` — a seed the reader can clear (issue #1725). */
  defaultColors: readonly ColorKey[] | null;
  receipt: Receipt;
  onClose: () => void;
}) {
  const name = deck.deck?.name ?? "this deck";
  return (
    <Dialog
      open={open}
      title="Add cards"
      subtitle={listWord === null ? `To ${name}` : `To ${name} · ${listWord}`}
      closeLabel="Close add cards"
      // The filters sheet's own shape: the whole window below 640px, less the page sheet's sliver
      // and the top inset the scrim keeps (`DialogHost.sheets`); a tall centred panel above it. A height, not
      // content, because the wall is a virtualised scroller and has none of its own.
      size="h-full w-[40rem]"
      onDismiss={onClose}
      onClose={onClose}
    >
      <Body
        deck={deck}
        cards={cards}
        defaultFormat={defaultFormat}
        defaultColors={defaultColors}
        receipt={receipt}
      />
    </Dialog>
  );
}

function Body({
  deck,
  cards,
  defaultFormat,
  defaultColors,
  receipt,
}: {
  deck: DeckCore;
  cards: readonly DeckCard[];
  defaultFormat: FormatFilterOption | null;
  defaultColors: readonly ColorKey[] | null;
  receipt: Receipt;
}) {
  const search = useCardSearch({
    defaultFormat,
    defaultColors,
    availableForDeck: deck.deck?.id ?? null,
  });
  const { query, marketplace } = search;
  const more = useMore(query, query.hasNextPage);
  const [added, setAdded] = useState<string | null>(null);
  const where = deck.deck === null ? "the deck" : `“${deck.deck.name}”`;

  // Copies of each card the list on screen already holds, by oracle id — the desktop's docked
  // search column's rule (issue #1672), so a Bolt from another set marks this one too, and a card
  // waiting in Maybe or the Sideboard counts: it is already somewhere in the deck (issue #1776).
  const inDeck = useMemo(() => inDeckByOracle(cards), [cards]);

  // The tile's name says what its press does: this wall adds, where the Search page's opens.
  const items = useMemo(
    () =>
      search.rows.map((row) => {
        const item = searchItem(row, marketplace.currency);
        return {
          ...item,
          pressLabel: `Add ${item.pressLabel}`,
          inDeck: row.oracleId === null ? 0 : (inDeck.get(row.oracleId) ?? 0),
        };
      }),
    [search.rows, marketplace.currency, inDeck],
  );

  const add = (item: WallItem) => {
    const row = search.rows.find((r) => r.id === item.key);
    if (row === undefined) return;
    setAdded(row.id);
    receipt.track(
      toasted(
        deck.addCard.mutateAsync({
          cardId: row.id,
          deckDefault: true,
          typeLine: row.typeLine,
          quantity: 1,
        }),
        {
          done: `Added “${row.name}” to ${where}`,
          failed: `Couldn't add “${row.name}” to ${where}`,
        },
      ),
      () => `Added 1 \u00d7 ${row.name}.`,
    );
  };

  // How many of that printing the list holds now, across its piles — read off the deck the page is
  // drawing, so it is the number the page will show when the sheet closes. A token is filed as a
  // token entry and holds no deck row, so it says nothing rather than `0`.
  const held =
    added === null
      ? 0
      : cards.reduce((sum, card) => (card.cardId === added ? sum + card.quantity : sum), 0);

  return (
    <>
      <SearchLine search={search} label="Search cards to add" />
      <SearchResults search={search} label="Cards to add" items={items} onOpen={add} more={more} />
      <ReceiptBar
        receipt={receipt}
        className="shrink-0 pb-[env(safe-area-inset-bottom)]"
        extra={held > 0 ? `${count(held)} in this list` : undefined}
      />
    </>
  );
}
