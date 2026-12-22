import type { ReactNode } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => import("@grimoire/fake/core"));
vi.mock("@tauri-apps/api/event", () => import("@grimoire/fake/event"));
vi.mock("@tauri-apps/api/window", () => import("@grimoire/fake/window"));

import { registerCommands } from "@grimoire/fake/core";
import { deckDetailKey } from "@grimoire/ui/features/decks/deckQuery";
import { ipc, type DeckDetail } from "@grimoire/ui/lib/ipc";
import { DEFAULT_MARKETPLACE } from "@grimoire/ui/lib/marketplace";
import { resetDeckView } from "../deck/deckView";
import { PhoneFace } from "../PhoneApp";
import { navigate } from "../router";
import { installLayout, renderPhone } from "../testing";
import { useWallDensity } from "../wallDensity";

beforeAll(installLayout);

/** Long enough for a fake round trip and the reads that follow it. */
const SETTLE = { timeout: 3000 };

/**
 * The starter seed's decks, as these tests lean on them. Deck 2 is a Commander deck with a
 * commander and a companion at the root. Deck 4 is filed two folders deep (`Constructed` ▸
 * `Commander`), keeps a plan and was last looked at on Theory, and carries the seed's two deck
 * notes and a to-do list. Deck 3 is archived at the root.
 */
const MODERN = 1;
const KENRITH = 2;
const TESTBED = 4;

const refused = () =>
  vi.fn(() => {
    throw new Error("database is locked");
  });

const tab = (name: string) =>
  within(screen.getByRole("navigation", { name: "Views" })).getByRole("link", { name });

/** Every labelled section on the page, in document order, by name — the piles and the rail. */
/** The page's own regions — inside `main`, so the face's toast landmark is not one of them. */
const regions = (): string[] =>
  within(screen.getByRole("main"))
    .getAllByRole("region")
    .map((region) => {
      const id = region.getAttribute("aria-labelledby");
      return id === null ? "" : (document.getElementById(id)?.textContent ?? "");
    });

describe("the deck gallery", () => {
  it("draws the decks at the top level as covers, each a link to its own page", async () => {
    renderPhone(<PhoneFace />, { path: "/decks" });
    const wall = await screen.findByRole("list", { name: "Your decks" }, SETTLE);
    const first = await waitFor(() => within(wall).getAllByRole("link")[0], SETTLE);
    // The name first and whole — the marks over the art are not inside the link — then the
    // colours, then the caption, with a space between each.
    expect(first).toHaveAccessibleName(/^Modern Goodstuff .*Modern · 60 cards$/);
    expect(first).toHaveAttribute("href", "/decks/1");
    // The filed deck is not on the top-level wall, and the archived one is not drawn until asked.
    expect(within(wall).queryByRole("link", { name: /^Rhystic Testbed/ })).toBeNull();
    expect(within(wall).queryByRole("link", { name: /^Old School/ })).toBeNull();
  });

  it("credits the illustrator of a cover in words on the picture", async () => {
    renderPhone(<PhoneFace />, { path: "/decks" });
    await screen.findByRole("list", { name: "Your decks" }, SETTLE);
    expect(await screen.findAllByText(/^Art by /, undefined, SETTLE)).not.toHaveLength(0);
  });

  it("draws the bracket reading on a Commander deck's cover, and none on a Modern one", async () => {
    renderPhone(<PhoneFace />, { path: "/decks" });
    const wall = await screen.findByRole("list", { name: "Your decks" }, SETTLE);
    const kenrith = (await within(wall).findByRole("link", { name: /^Kenrith Two-Drops/ }, SETTLE))
      .parentElement as HTMLElement;
    expect(
      await within(kenrith).findByText(/^Bracket ~?\d$/, undefined, SETTLE),
    ).toBeInTheDocument();
    const modern = within(wall).getByRole("link", { name: /^Modern Goodstuff/ })
      .parentElement as HTMLElement;
    expect(within(modern).queryByText(/^Bracket/)).toBeNull();
  });

  it("walks into a folder and back out by links, with the folder in the address", async () => {
    renderPhone(<PhoneFace />, { path: "/decks" });
    const folders = await screen.findByRole("list", { name: "Folders" }, SETTLE);
    const constructed = within(folders).getByRole("link", { name: /^Constructed/ });
    expect(constructed).toHaveAttribute("href", "/decks?folder=1");

    await userEvent.click(constructed);
    expect(window.location.search).toBe("?folder=1");
    expect(screen.getByRole("heading", { level: 2, name: "Constructed" })).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole("list", { name: "Folders" })).getByRole("link", {
        name: /^Commander/,
      }),
    );

    expect(window.location.search).toBe("?folder=2");
    const wall = await screen.findByRole("list", { name: "Decks in Commander" }, SETTLE);
    expect(within(wall).getByRole("link", { name: /^Rhystic Testbed/ })).toHaveAttribute(
      "href",
      "/decks/4",
    );
    // One level up, not to the top: the way out of a drawer is its parent.
    expect(screen.getByRole("link", { name: "Up one folder" })).toHaveAttribute(
      "href",
      "/decks?folder=1",
    );
  });

  it("reads a folder the cabinet does not hold as the top level", async () => {
    renderPhone(<PhoneFace />, { path: "/decks?folder=999" });
    expect(await screen.findByRole("list", { name: "Your decks" }, SETTLE)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("keeps the archived decks behind a disclosure", async () => {
    renderPhone(<PhoneFace />, { path: "/decks" });
    const disclosure = await screen.findByRole("button", { name: /^Archived/ }, SETTLE);
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Archived decks" })).toBeNull();

    await userEvent.click(disclosure);

    const archived = screen.getByRole("list", { name: "Archived decks" });
    expect(within(archived).getByRole("link", { name: /^Old School 93\/94/ })).toHaveAttribute(
      "href",
      "/decks/3",
    );
  });

  it("says so when the decks cannot be read", async () => {
    renderPhone(<PhoneFace />, { path: "/scanner" });
    registerCommands({ deck_list: refused() });

    await userEvent.click(tab("Decks"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your decks.");
  });

  it("says there are no decks yet, and offers both ways to make one", async () => {
    renderPhone(<PhoneFace />, { path: "/decks", fake: { seed: "empty" } });
    expect(await screen.findByText("No decks yet.", undefined, SETTLE)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Your decks" })).toBeNull();
    // A light install has no other way to its first deck — no sync, and no desktop face.
    expect(screen.getByRole("button", { name: "New deck" })).toHaveAttribute(
      "aria-haspopup",
      "dialog",
    );
    expect(screen.getByRole("button", { name: "New deck from a list" })).toBeInTheDocument();
  });

  it("makes a first deck through the desktop's own dialog and opens it", async () => {
    const user = userEvent.setup();
    renderPhone(<PhoneFace />, { path: "/decks", fake: { seed: "empty" } });
    await screen.findByText("No decks yet.", undefined, SETTLE);

    await user.click(screen.getByRole("button", { name: "New deck" }));
    const dialog = await screen.findByRole("dialog", { name: "New deck" });
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Pauper Elves");
    await user.click(within(dialog).getByRole("button", { name: "Create deck" }));

    // On the deck's own page, by a push — Back is the gallery it was made from.
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/decks\/\d+$/), SETTLE);
    expect(
      await screen.findByRole("heading", { level: 2, name: "Pauper Elves" }, SETTLE),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("No cards in this deck yet.", undefined, SETTLE),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "New deck" })).toBeNull();
  });

  it("offers New deck beside the decks too, and files one made in a folder there", async () => {
    const user = userEvent.setup();
    renderPhone(<PhoneFace />, { path: "/decks" });
    await screen.findByRole("list", { name: "Your decks" }, SETTLE);
    expect(screen.getByRole("button", { name: "New deck" })).toBeInTheDocument();

    await user.click(
      within(screen.getByRole("list", { name: "Folders" })).getByRole("link", {
        name: /^Constructed/,
      }),
    );
    expect(window.location.search).toBe("?folder=1");

    await user.click(screen.getByRole("button", { name: "New deck" }));
    const dialog = await screen.findByRole("dialog", { name: "New deck" });
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Filed here");
    await user.click(within(dialog).getByRole("button", { name: "Create deck" }));

    await screen.findByRole("heading", { level: 2, name: "Filed here" }, SETTLE);
    const id = Number(window.location.pathname.split("/").pop());
    const made = (await ipc.deckList()).find((deck) => deck.id === id);
    expect(made?.folderId).toBe(1);
    // And its way back is the folder it was made in.
    expect(screen.getByRole("link", { name: "Back to decks" })).toHaveAttribute(
      "href",
      "/decks?folder=1",
    );
  });

  it("makes a deck from a pasted list, filed where the gallery stands, and opens it", async () => {
    const user = userEvent.setup();
    renderPhone(<PhoneFace />, { path: "/decks?folder=1" });
    await screen.findByRole("heading", { level: 2, name: "Constructed" }, SETTLE);

    await user.click(screen.getByRole("button", { name: "New deck from a list" }));
    const sheet = await screen.findByRole("dialog", { name: "Import cards" });
    expect(sheet).toHaveTextContent("Into a new deck in Constructed");
    await user.click(within(sheet).getByRole("textbox"));
    await user.paste("4 Lightning Bolt\n4 Sol Ring");
    await user.click(within(sheet).getByRole("button", { name: "Preview" }));

    const name = await within(sheet).findByRole("textbox", { name: "Name" }, SETTLE);
    await user.type(name, "Pasted in");
    await user.click(within(sheet).getByRole("button", { name: "Import" }));

    await screen.findByRole("heading", { level: 2, name: "Pasted in" }, SETTLE);
    const id = Number(window.location.pathname.split("/").pop());
    const made = (await ipc.deckList()).find((deck) => deck.id === id);
    expect(made?.folderId).toBe(1);
    expect(made?.cardCount).toBeGreaterThan(0);
  });
});

/**
 * The header's `‹` on a deck and on a folder goes *up*: a Back where the place above is the entry
 * beneath, so Android's back gesture goes on to the start view rather than into the deck or the
 * folder just left (issue #1597) — and a replace where it is not.
 */
describe("the way back", () => {
  it("leaves a deck for the gallery, and Back from there is the start view", async () => {
    renderPhone(<PhoneFace />, { path: "/search" });
    await userEvent.click(tab("Decks"));
    await userEvent.click(await screen.findByRole("link", { name: /^Modern Goodstuff/ }, SETTLE));
    expect(window.location.pathname).toBe("/decks/1");
    const length = window.history.length;

    await userEvent.click(screen.getByRole("link", { name: "Back to decks" }));
    expect(await screen.findByRole("list", { name: "Your decks" }, SETTLE)).toBeInTheDocument();
    expect(window.location.pathname).toBe("/decks");
    expect(window.history.length).toBe(length);

    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/search"), SETTLE);
  });

  it("walks out of a folder one Back at a time, and never into the folder left", async () => {
    renderPhone(<PhoneFace />, { path: "/search" });
    await userEvent.click(tab("Decks"));
    await userEvent.click(
      within(await screen.findByRole("list", { name: "Folders" }, SETTLE)).getByRole("link", {
        name: /^Constructed/,
      }),
    );
    expect(window.location.search).toBe("?folder=1");

    await userEvent.click(screen.getByRole("link", { name: "Back to all decks" }));
    await waitFor(() => expect(window.location.search).toBe(""), SETTLE);
    expect(window.location.pathname).toBe("/decks");

    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/search"), SETTLE);
  });

  it("renames a deck that was opened from somewhere else, so Back goes there", async () => {
    // The collection's deck link: the collection is beneath the deck rather than the gallery,
    // and a Back would land there while the arrow said decks.
    renderPhone(<PhoneFace />, { path: "/search" });
    await userEvent.click(tab("Collection"));
    act(() => navigate({ view: "decks", deckId: 1, cardId: null }));
    await screen.findByRole("heading", { level: 2, name: "Modern Goodstuff" }, SETTLE);
    const length = window.history.length;

    await userEvent.click(screen.getByRole("link", { name: "Back to decks" }));
    expect(await screen.findByRole("list", { name: "Your decks" }, SETTLE)).toBeInTheDocument();
    expect(window.location.pathname).toBe("/decks");
    expect(window.history.length).toBe(length);

    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/collection"), SETTLE);
  });
});

describe("a deck", () => {
  it("draws the commander first, then the companion, then the deck's piles, then the rail", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${KENRITH}` });
    expect(
      await screen.findByRole("heading", { level: 2, name: "Kenrith Two-Drops" }, SETTLE),
    ).toBeInTheDocument();
    await screen.findByRole("region", { name: "Check" }, SETTLE);

    // The command zones head the column, the deck's piles follow in its own order with the ones
    // played beside it last, and then the rail in the desktop's order down the page. Deck 2
    // keeps no notes, and the Notes section is drawn anyway — `New note` is where one starts. It
    // does keep a description, which is drawn ahead of the notes (issue #912).
    expect(regions()).toEqual([
      "Commander",
      "Companion",
      "Main deck",
      "Sideboard",
      "Maybeboard",
      "Check",
      "Bracket",
      "Tokens",
      "Mana curve",
      "Description",
      "Notes",
      "To-do lists",
    ]);

    const commander = screen.getByRole("region", { name: "Commander" });
    expect(
      within(commander).getByRole("button", { name: /^Kenrith, the Returned King/ }),
    ).toBeInTheDocument();
  });

  it("draws a switched-off pile after the deck, and the notes and to-do lists after the check", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${TESTBED}` });
    await screen.findByRole("region", { name: "Notes" }, SETTLE);
    await screen.findByRole("region", { name: "To-do lists" }, SETTLE);
    const names = regions();
    expect(names[0]).toBe("Commander");
    expect(names.indexOf("Cut list")).toBeLessThan(names.indexOf("Check"));
    expect(names.indexOf("Ramp")).toBeLessThan(names.indexOf("Sideboard"));
    expect(names.indexOf("Notes")).toBeGreaterThan(names.indexOf("Check"));
    expect(names.indexOf("To-do lists")).toBe(names.indexOf("Notes") + 1);
    expect(names.indexOf("Description")).toBe(names.indexOf("Notes") - 1);

    // The deck's own description, read-only, in the reader's words.
    expect(screen.getByRole("region", { name: "Description" })).toHaveTextContent(
      "The plan beside the deck: a theory list, a pile switched off, two labels.",
    );

    // A deck note: its title, its prose, and the two presses that write it.
    const notes = screen.getByRole("region", { name: "Notes" });
    expect(
      within(notes).getByText("The two game changers, and why there is no third"),
    ).toBeInTheDocument();
    expect(
      within(notes).getByRole("button", {
        name: "Edit The two game changers, and why there is no third",
      }),
    ).toBeInTheDocument();
    // A to-do list's boxes are real checkboxes, named for their own line.
    const todos = screen.getByRole("region", { name: "To-do lists" });
    expect(
      within(todos).getByRole("checkbox", { name: "Mark “Sleeve the deck” not done" }),
    ).toBeChecked();
  });

  it("opens on the list the deck remembers, and reads the other one when switched", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${TESTBED}` });
    const lists = await screen.findByRole("group", { name: "Deck list" }, SETTLE);
    const theory = within(lists).getByRole("button", { name: "Theory" });
    const actual = within(lists).getByRole("button", { name: "Actual" });
    expect(theory).toHaveAttribute("aria-pressed", "true");
    // Urza's Saga is in the plan and not in the deck.
    expect(await screen.findByRole("button", { name: /^Urza's Saga/ }, SETTLE)).toBeInTheDocument();

    await userEvent.click(actual);

    expect(actual).toHaveAttribute("aria-pressed", "true");
    await waitFor(
      () => expect(screen.queryByRole("button", { name: /^Urza's Saga/ })).toBeNull(),
      SETTLE,
    );
    expect(
      await screen.findByRole("button", { name: /^Sol Ring, 2 copies/ }, SETTLE),
    ).toBeInTheDocument();
  });

  it("draws no switch on a deck that keeps one list", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${KENRITH}` });
    await screen.findByRole("heading", { level: 2, name: "Kenrith Two-Drops" }, SETTLE);
    expect(screen.queryByRole("group", { name: "Deck list" })).toBeNull();
  });

  it("reads the deck under the desktop editor's own key", async () => {
    let client: QueryClient | null = null;
    function Probe(): ReactNode {
      client = useQueryClient();
      return null;
    }
    renderPhone(
      <>
        <PhoneFace />
        <Probe />
      </>,
      { path: `/decks/${TESTBED}` },
    );
    await screen.findByRole("heading", { level: 2, name: "Rhystic Testbed" }, SETTLE);
    const cached = (client as QueryClient | null)?.getQueryData<DeckDetail>(
      deckDetailKey(TESTBED, "theory", DEFAULT_MARKETPLACE),
    );
    expect(cached?.deck.id).toBe(TESTBED);
  });

  it("opens a card from its row", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${TESTBED}` });
    const row = await screen.findByRole("button", { name: /^Rhystic Study/ }, SETTLE);
    await userEvent.click(row);
    expect(new URLSearchParams(window.location.search).get("card")).not.toBeNull();
    expect(window.location.pathname).toBe(`/decks/${TESTBED}`);
  });

  it("opens a card from its name in the check's findings", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${TESTBED}` });
    const check = await screen.findByRole("region", { name: "Check" }, SETTLE);
    await userEvent.click(within(check).getByRole("button", { name: "Black Lotus" }));
    expect(new URLSearchParams(window.location.search).get("card")).not.toBeNull();
  });

  it("goes back to the folder the deck is filed in", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${TESTBED}` });
    await screen.findByRole("heading", { level: 2, name: "Rhystic Testbed" }, SETTLE);
    expect(screen.getByRole("link", { name: "Back to decks" })).toHaveAttribute(
      "href",
      "/decks?folder=2",
    );
  });

  it("says so when the deck has no cards", async () => {
    renderPhone(<PhoneFace />, { path: "/scanner" });
    const made = await ipc.deckCreate({ name: "Empty shell", formatKey: "modern" });
    await userEvent.click(tab("Decks"));
    await userEvent.click(await screen.findByRole("link", { name: /^Empty shell/ }, SETTLE));
    expect(window.location.pathname).toBe(`/decks/${made.id}`);
    expect(
      await screen.findByText("No cards in this deck yet.", undefined, SETTLE),
    ).toBeInTheDocument();
  });

  it("draws no title until the deck has a name to put in it, and says it is gone", async () => {
    renderPhone(<PhoneFace />, { path: "/decks/999999" });
    expect(await screen.findByText("That deck is gone.", undefined, SETTLE)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    // An empty heading is a stop a screen reader lands on and hears nothing at.
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();

    await userEvent.click(screen.getByRole("link", { name: "Back to decks" }));

    expect(window.location.pathname).toBe("/decks");
    expect(await screen.findByRole("list", { name: "Your decks" }, SETTLE)).toBeInTheDocument();
  });

  it("says the deck could not be read when the read fails, not that the deck is gone", async () => {
    renderPhone(<PhoneFace />, { path: "/scanner" });
    registerCommands({ deck_get: refused() });
    await userEvent.click(tab("Decks"));
    const wall = await screen.findByRole("list", { name: "Your decks" }, SETTLE);

    await userEvent.click(await waitFor(() => within(wall).getAllByRole("link")[0], SETTLE));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load that deck.");
    expect(screen.queryByText("That deck is gone.")).toBeNull();
  });
});

/**
 * A deck's cards as a wall of tiles or a list of rows (issue #1779) — the wall by default, the
 * list one press away, and the reader's pick kept for every deck.
 */
describe("a deck's two views", () => {
  afterEach(resetDeckView);

  const views = () => screen.findByRole("group", { name: "Deck view" }, SETTLE);

  it("opens on the wall, each tile named and edited as its row is, its printing in its chin", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${MODERN}` });
    const switcher = await views();
    expect(within(switcher).getByRole("button", { name: "Grid" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(switcher).getByRole("button", { name: "List" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    const main = await screen.findByRole("list", { name: "Main deck" }, SETTLE);
    // The editor's own sentence names the tile, copies and all, and nothing is said twice.
    const bolt = within(main).getByRole("button", { name: /^Lightning Bolt, 4 copies/ });
    expect(bolt).not.toHaveAccessibleName(/copies.*copies/);
    expect(
      within(main).getByRole("button", { name: "Edit Lightning Bolt in Main deck" }),
    ).toHaveAttribute("aria-haspopup", "dialog");
    // The printing is the chin's, which a row does not draw.
    expect(within(main).getByText(/^2X2/i)).toBeInTheDocument();

    // The tile opens the card, as the row does.
    await userEvent.click(bolt);
    expect(new URLSearchParams(window.location.search).get("card")).not.toBeNull();
  });

  it("draws the piles as rows when List is pressed, under the same headings", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${MODERN}` });
    const switcher = await views();
    const wall = await screen.findByRole("list", { name: "Main deck" }, SETTLE);
    expect(within(wall).getByText(/^2X2/i)).toBeInTheDocument();
    await screen.findByRole("region", { name: "Check" }, SETTLE);
    const onTheWall = regions();

    await userEvent.click(within(switcher).getByRole("button", { name: "List" }));

    expect(within(switcher).getByRole("button", { name: "List" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // The same landmarks in the same order, whichever view draws the cards.
    expect(regions()).toEqual(onTheWall);
    const rows = screen.getByRole("list", { name: "Main deck" });
    // The same card under the same names — and a row draws no chin, so no printing.
    expect(
      within(rows).getByRole("button", { name: /^Lightning Bolt, 4 copies/ }),
    ).toBeInTheDocument();
    expect(
      within(rows).getByRole("button", { name: "Edit Lightning Bolt in Main deck" }),
    ).toBeInTheDocument();
    expect(within(rows).queryByText(/^2X2/i)).toBeNull();
  });

  it("keeps the reader's pick for every deck, across a relaunch", async () => {
    const first = renderPhone(<PhoneFace />, { path: `/decks/${MODERN}` });
    await userEvent.click(within(await views()).getByRole("button", { name: "List" }));
    first.unmount();

    renderPhone(<PhoneFace />, { path: `/decks/${KENRITH}` });
    expect(within(await views()).getByRole("button", { name: "List" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(window.localStorage.getItem("grimoire.phone.deckView")).toBe("list");
  });

  it("says a tile's rule break in its name, as the row does", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${TESTBED}` });
    await views();
    const check = await screen.findByRole("region", { name: "Check" }, SETTLE);
    expect(within(check).getByRole("button", { name: "Black Lotus" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByRole("button", {
        name: /^Black Lotus, .*rule break: /,
      }),
    ).toBeInTheDocument();
  });

  it("steps its columns with a pinch, the one density every wall on the face reads", async () => {
    // jsdom measures nothing, and an unmeasured wall is two columns whatever the pinch says
    // (`wall.ts`'s `columnsAt`), so the wall is given a phone's width here.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly heard: ResizeObserverCallback) {}
        observe(target: Element) {
          const box = { width: 360, height: 600 };
          this.heard(
            [
              { target, contentRect: box, borderBoxSize: [{ inlineSize: 360, blockSize: 600 }] },
            ] as unknown as ResizeObserverEntry[],
            this as unknown as ResizeObserver,
          );
        }
        unobserve() {}
        disconnect() {}
      },
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
      useWallDensity.getState().setOffset(0);
    });
    renderPhone(<PhoneFace />, { path: `/decks/${MODERN}` });
    const main = await screen.findByRole("list", { name: "Main deck" }, SETTLE);
    // 360 less the wall's inset each side is the 336 a search's wall draws two tiles across.
    expect(main.style.gridTemplateColumns).toBe("repeat(2, minmax(0, 1fr))");

    // Two fingers closing on a tile: the gesture is heard on the page's scroller, which every
    // touch on the wall reaches. Each finger as a browser lists it — `PageStack.test.tsx`'s shape,
    // because the page's swipe back (`useSwipeBack`) hears the same touches.
    const pinchIn = (on: HTMLElement) => {
      const finger = (identifier: number, x: number) => ({
        identifier,
        target: on,
        clientX: x,
        clientY: 300,
        pageX: x,
        pageY: 300,
      });
      const down = [finger(0, 0), finger(1, 200)];
      const closed = [finger(0, 0), finger(1, 100)];
      const at = (touches: object[], changed: object[]) => ({
        touches,
        targetTouches: touches,
        changedTouches: changed,
      });
      fireEvent.touchStart(on, at(down, down));
      fireEvent.touchMove(on, at(closed, closed));
      fireEvent.touchEnd(on, at([], closed));
    };
    pinchIn(within(main).getByRole("button", { name: /^Lightning Bolt/ }));

    await waitFor(() => expect(main.style.gridTemplateColumns).toBe("repeat(3, minmax(0, 1fr))"));
    // The face's one offset — Search, the collection and the wishlist open at this density too.
    expect(useWallDensity.getState().offset).toBe(1);

    // And a pinch on the list does nothing: it has no columns to step.
    await userEvent.click(within(await views()).getByRole("button", { name: "List" }));
    const rows = await screen.findByRole("list", { name: "Main deck" }, SETTLE);
    pinchIn(within(rows).getByRole("button", { name: /^Lightning Bolt/ }));
    expect(useWallDensity.getState().offset).toBe(1);
  });
});

/**
 * The deck's filter box (issue #1780) — the desktop editor's own reading of it, over the piles.
 */
describe("a deck's filter", () => {
  afterEach(resetDeckView);

  const box = () => screen.findByRole("searchbox", { name: "Filter this deck" }, SETTLE);
  const status = () => screen.getByRole("status", { name: "Cards shown" });
  const main = () => within(screen.getByRole("main"));

  it("narrows the piles to the cards typed, drops the piles with none, and leaves the rail", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${KENRITH}` });
    const field = await box();
    await screen.findByRole("region", { name: "Check" }, SETTLE);
    const whole = regions();
    expect(status()).toBeEmptyDOMElement();

    await userEvent.type(field, "kenrith");

    const commander = within(screen.getByRole("list", { name: "Commander" }));
    expect(
      commander.getByRole("button", { name: /^Kenrith, the Returned King/ }),
    ).toBeInTheDocument();
    // One pile answers; the rail under it is the whole deck's and stays.
    expect(regions()).toEqual(["Commander", ...whole.slice(whole.indexOf("Check"))]);
    expect(status()).toHaveTextContent("Shown 1");

    await userEvent.clear(field);
    expect(regions()).toEqual(whole);
    expect(status()).toBeEmptyDOMElement();
  });

  it("filters the list view as it filters the wall", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${MODERN}` });
    await userEvent.type(await box(), "lightning bolt");
    const view = screen.getByRole("group", { name: "Deck view" });
    for (const name of ["Grid", "List"]) {
      await userEvent.click(within(view).getByRole("button", { name }));
      const pile = within(screen.getByRole("list", { name: "Main deck" }));
      expect(pile.getAllByRole("listitem")).toHaveLength(1);
      expect(pile.getByRole("button", { name: /^Lightning Bolt, 4 copies/ })).toBeInTheDocument();
    }
  });

  it("reads the search syntax, through the deck's own query", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${MODERN}` });
    const field = await box();
    const whole = main().getAllByRole("button", { name: /^Edit .* in / }).length;

    await userEvent.type(field, "t:instant");

    await waitFor(() => expect(status()).toHaveTextContent(/^Shown \d/), SETTLE);
    expect(main().getByRole("button", { name: /^Lightning Bolt/ })).toBeInTheDocument();
    expect(main().getAllByRole("button", { name: /^Edit .* in / }).length).toBeLessThan(whole);
  });

  it("says so when nothing matches", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${MODERN}` });
    await userEvent.type(await box(), "zzzz");
    expect(screen.getByText("No cards match.")).toBeInTheDocument();
    expect(status()).toHaveTextContent("Shown 0");
    expect(screen.queryByRole("list", { name: "Main deck" })).toBeNull();
  });

  it("keeps what was typed across Theory and Actual", async () => {
    renderPhone(<PhoneFace />, { path: `/decks/${TESTBED}` });
    await userEvent.type(await box(), "urza's saga");
    expect(await screen.findByRole("button", { name: /^Urza's Saga/ }, SETTLE)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Actual" }));

    // In the plan and not in the deck — which is the question the reader was asking.
    expect(await screen.findByText("No cards match.", undefined, SETTLE)).toBeInTheDocument();
    expect(await box()).toHaveValue("urza's saga");
  });

  it("draws no box over a list with no cards", async () => {
    renderPhone(<PhoneFace />, { path: "/scanner" });
    const made = await ipc.deckCreate({ name: "Empty shell", formatKey: "modern" });
    act(() => navigate({ view: "decks", deckId: made.id, cardId: null }));
    await screen.findByText("No cards in this deck yet.", undefined, SETTLE);
    expect(screen.queryByRole("searchbox", { name: "Filter this deck" })).toBeNull();
  });
});
