import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { DraftPage } from "./DraftPage";

/**
 * The Draft & Packs page over the fake: its `packs_booster_set` answers a small booster made of the
 * fake corpus, its draft passes boosters round bots that take the first card (the first two, in a
 * Commander draft), and its Winston table's bot always takes the first pile.
 */
const meta = {
  title: "Draft/Draft & Packs",
  component: DraftPage,
  decorators: [
    // A 1440 window's page by default; `wide` is a 1920 window's (the rail taken off), where the
    // pick screen draws the deck's stats (`PickScreen`'s `STATS_MIN_WIDTH`).
    (Story, { parameters }) => (
      <div
        className={
          parameters.wide === true
            ? "h-[1040px] w-[1712px] overflow-auto bg-bg p-6"
            : "h-[860px] w-[1280px] overflow-auto bg-bg p-6"
        }
      >
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DraftPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The hub: the eight ways to start, and nothing in progress. */
export const Hub: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const mode of [
      "Quick Draft",
      "Sealed",
      "Cube Draft",
      "Pod Draft",
      "Commander Draft",
      "Winston Draft",
      "Chaos Draft",
      "Open Packs",
    ]) {
      await expect(
        await canvas.findByRole("button", { name: new RegExp(`^${mode}`) }),
      ).toBeVisible();
    }
  },
};

/** Choose a mode from the hub, one set for every pack, and start. */
async function startFromHub(canvasElement: HTMLElement, mode: RegExp): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("button", { name: mode }));
  const wall = await canvas.findByRole("list", { name: "Sets" });
  await userEvent.click(within(wall).getAllByRole("button")[0]);
  await userEvent.click(await canvas.findByRole("button", { name: / for the rest$/ }));
  await userEvent.click(canvas.getByRole("button", { name: /Start draft/ }));
}

/**
 * A quick draft dealt from one set and started: the first pack on the table, one pick made into
 * the deck and one into the sideboard (issue #1471).
 */
export const Drafting: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await startFromHub(canvasElement, /^Quick Draft/);
    const pack = await canvas.findByRole("list", { name: "Pack" }, { timeout: 5000 });
    const before = within(pack).getAllByRole("button").length;
    const card = within(pack).getAllByRole("button")[0];
    // A click chooses; the Pick button picks (a second click on the card no longer does).
    await userEvent.click(card);
    await userEvent.click(
      canvas.getByRole("button", { name: `Pick ${card.getAttribute("aria-label")}` }),
    );
    // The bots have passed: the next pack is one card smaller.
    await waitFor(async () => {
      const next = await canvas.findByRole("list", { name: "Pack" });
      await expect(within(next).getAllByRole("button")).toHaveLength(before - 1);
    });
    // The second pick goes to the sideboard: the pool is drawn as Deck and Sideboard.
    const second = within(await canvas.findByRole("list", { name: "Pack" })).getAllByRole(
      "button",
    )[0];
    await userEvent.click(second);
    await userEvent.click(
      canvas.getByRole("button", {
        name: `Pick ${second.getAttribute("aria-label")} into the sideboard`,
      }),
    );
    const sideboard = canvas.getByRole("region", { name: "Sideboard" });
    await waitFor(() =>
      expect(within(sideboard).getAllByRole("button", { name: /to the deck$/ })).toHaveLength(1),
    );
  },
};

/**
 * A chaos draft (issue #1771): nothing to choose but how far back the sets may go (any year here) —
 * Start draws a
 * set for every seat's every pack, and the first pack is on the table.
 */
export const ChaosDrafting: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: /^Chaos Draft/ }));
    await expect(await canvas.findByText("Every pack from a random set")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Any year" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const begin = canvas.getByRole("button", { name: /Start draft/ });
    await waitFor(() => expect(begin).toHaveAttribute("aria-disabled", "false"));
    await userEvent.click(begin);
    const pack = await canvas.findByRole("list", { name: "Pack" }, { timeout: 5000 });
    await expect(within(pack).getAllByRole("button").length).toBeGreaterThan(0);
  },
};

/**
 * The pool in the side tray (issue #1474): one pick made, then the Pool toggle moved to the side —
 * the pack keeps the room, and the pool is a list of names beside it.
 */
export const DraftingSideTray: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await startFromHub(canvasElement, /^Quick Draft/);
    const pack = await canvas.findByRole("list", { name: "Pack" }, { timeout: 5000 });
    const card = within(pack).getAllByRole("button")[0];
    await userEvent.click(card);
    await userEvent.click(
      canvas.getByRole("button", { name: `Pick ${card.getAttribute("aria-label")}` }),
    );
    await userEvent.click(await canvas.findByRole("button", { name: "Pool beside the pack" }));
    const pool = await canvas.findByRole("region", { name: "Deck" });
    await waitFor(() => expect(within(pool).getByText("1 card")).toBeVisible());
    // No card art in the tray: its rows are names, and its headings are symbols, not cards.
    const picked = card.getAttribute("aria-label") ?? "";
    await expect(within(pool).queryAllByRole("img", { name: picked })).toHaveLength(0);
    await expect(within(pool).getByText("1×")).toBeVisible();
  },
};

/**
 * A 1920 window: the deck's stats beside the pick, counting the deck and never the sideboard, and
 * the toggle beside the Pool switch that hides them.
 *
 * **The play makes the picks and claims nothing about the stats**: they are drawn from a measured
 * width (`useElementWidth`), and `stories.test.tsx` runs plays in jsdom, whose observer never
 * reports — so whether they draw is a browser's claim, read here in Storybook. The panel itself is
 * `PickStats.test.tsx`'s.
 */
export const DraftingWithStats: Story = {
  parameters: { wide: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await startFromHub(canvasElement, /^Quick Draft/);
    const pack = await canvas.findByRole("list", { name: "Pack" }, { timeout: 5000 });
    const first = within(pack).getAllByRole("button")[0];
    await userEvent.click(first);
    await userEvent.click(
      canvas.getByRole("button", { name: `Pick ${first.getAttribute("aria-label")}` }),
    );
    const second = within(
      await canvas.findByRole("list", { name: "Pack" }, { timeout: 5000 }),
    ).getAllByRole("button")[0];
    await userEvent.click(second);
    await userEvent.click(
      canvas.getByRole("button", {
        name: `Pick ${second.getAttribute("aria-label")} into the sideboard`,
      }),
    );
    // One card in the deck, one on the sideboard: the stats beside it count the one.
    const sideboard = canvas.getByRole("region", { name: "Sideboard" });
    await waitFor(() =>
      expect(within(sideboard).getAllByRole("button", { name: /to the deck$/ })).toHaveLength(1),
    );
  },
};

/** A Commander draft round you and three bots: two cards chosen, and picked together. */
export const CommanderDraft: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await startFromHub(canvasElement, /^Commander Draft/);
    const pack = await canvas.findByRole("list", { name: "Pack" }, { timeout: 5000 });
    await expect(canvas.getByText("Choose 2")).toBeVisible();
    const before = within(pack).getAllByRole("button").length;
    const [a, b] = within(pack).getAllByRole("button");
    await userEvent.click(a);
    await userEvent.click(b);
    await userEvent.click(
      canvas.getByRole("button", { name: /^Pick .+ and .+(?<! into the sideboard)$/ }),
    );
    await waitFor(async () => {
      const next = await canvas.findByRole("list", { name: "Pack" });
      await expect(within(next).getAllByRole("button")).toHaveLength(before - 2);
    });
  },
};

/** A Winston draft against a bot: the stack, three piles, the first face up — and a pile taken. */
export const WinstonDraft: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await startFromHub(canvasElement, /^Winston Draft/);
    const table = await canvas.findByRole("list", { name: "Stack and piles" }, { timeout: 5000 });
    const stack = within(table).getByRole("img", { name: /^The stack, \d+ cards$/ });
    const count = Number(/(\d+)/.exec(stack.getAttribute("aria-label") ?? "")?.[1]);
    await expect(canvas.getByRole("list", { name: "Pile 1" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Take pile" }));
    // The pile is refilled from the stack, and the bot takes pile 1 and its refill too.
    await waitFor(() =>
      expect(
        within(table).getByRole("img", { name: `The stack, ${count - 2} cards` }),
      ).toBeVisible(),
    );
  },
};
