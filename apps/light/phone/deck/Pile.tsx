import type { ReactNode } from "react";
import type { CardGroup } from "@grimoire/ui/features/decks/grouping";
import { GroupHeader } from "@grimoire/ui/features/decks/views/GroupHeader";
import type { Marketplace } from "@grimoire/ui/lib/marketplace";

/**
 * One pile of the deck page, **in either view**: the editor's own heading — name, count, the rule
 * and switched-off markers, the pile's price — over its cards, or a sentence where it holds none.
 *
 * **One section for both views** (issue #1779), so the list's rows and the wall's tiles sit under
 * one heading drawn one way, and the page's regions — the piles, then the rail — are the same
 * landmarks whichever view the reader picked: a screen reader walks a deck the same way in both.
 * What goes under the heading is the view's, handed the heading's id to name its list by.
 */
export function Pile({
  group,
  marketplace,
  children,
}: {
  group: CardGroup;
  marketplace: Marketplace;
  /** The pile's cards, drawn only when it holds some — given the heading's id for the list's
   *  `aria-labelledby`. */
  children: (headingId: string) => ReactNode;
}) {
  const id = `pile-${group.key}`;
  return (
    <section aria-labelledby={id} className="border-b border-border pt-2">
      <GroupHeader group={group} marketplace={marketplace} id={id} className="px-4 pb-1" />
      {group.cards.length === 0 ? (
        <p className="px-4 pb-2 text-xs text-dim">No cards</p>
      ) : (
        children(id)
      )}
    </section>
  );
}
