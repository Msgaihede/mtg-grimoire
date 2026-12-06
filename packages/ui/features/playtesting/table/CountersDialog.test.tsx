import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { GameCard } from "@/lib/ipc";
import { CountersDialog } from "./CountersDialog";
import { gameCard } from "./fixtures";

function open(card: GameCard, { disabled = false } = {}) {
  const onAct = vi.fn();
  const onClose = vi.fn();
  render(<CountersDialog card={card} disabled={disabled} onAct={onAct} onClose={onClose} />);
  const dialog = screen.getByRole("dialog", { name: `Counters on ${card.name}` });
  const field = (name: string) => within(dialog).getByRole("spinbutton", { name });
  return { onAct, onClose, dialog, field, user: userEvent.setup() };
}

const turret = () =>
  gameCard("Fire Nation Turret", {
    typeLine: "Artifact",
    counters: [{ kind: "charge", count: 8 }],
  });

describe("CountersDialog", () => {
  it("lists the menu's four kinds, then the card's own, then one to name", () => {
    const saga = gameCard("Urza's Saga", {
      typeLine: "Enchantment Land — Urza's Saga",
      counters: [{ kind: "lore", count: 2 }],
    });
    const { dialog } = open(saga);
    expect(
      within(dialog)
        .getAllByRole("spinbutton")
        .map((f) => f.getAttribute("aria-label")),
    ).toEqual([
      "+1/+1 counters",
      "-1/-1 counters",
      "loyalty counters",
      "charge counters",
      "lore counters",
      "other counters",
    ]);
    expect(within(dialog).getByRole("textbox", { name: "Another kind of counter" })).toHaveValue(
      "",
    );
  });

  // Issue #1770: twenty charge counters is a number and Enter, not twelve presses.
  it("puts the caret in the kind the card carries, so a total and Enter applies it at once", async () => {
    const card = turret();
    const { onAct, onClose, field, user } = open(card);
    expect(field("charge counters")).toHaveFocus();
    expect(field("charge counters")).toHaveValue(8);

    await user.clear(field("charge counters"));
    await user.type(field("charge counters"), "20{Enter}");

    expect(onAct).toHaveBeenCalledTimes(1);
    expect(onAct).toHaveBeenCalledWith({
      type: "counters",
      id: card.id,
      kind: "charge",
      delta: 12,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sets several kinds and a named one with Apply, one action a kind in the list's order", async () => {
    const elves = gameCard("Llanowar Elves", {
      typeLine: "Creature — Elf Druid",
      counters: [{ kind: "+1/+1", count: 2 }],
    });
    const { onAct, onClose, dialog, field, user } = open(elves);
    expect(field("+1/+1 counters")).toHaveFocus();

    await user.clear(field("+1/+1 counters"));
    await user.type(field("+1/+1 counters"), "5");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Another kind of counter" }),
      "Shield",
    );
    // The named row's stepper takes its kind's name.
    await user.click(within(dialog).getByRole("button", { name: "Increase shield counters" }));
    await user.click(within(dialog).getByRole("button", { name: "Increase shield counters" }));
    // The +1/+1 box's typed 5 was entered by leaving it, and its row says what Apply will do.
    expect(within(dialog).getByText("+3")).toBeInTheDocument();
    expect(within(dialog).getByText("+2")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect(onAct.mock.calls).toEqual([
      [{ type: "counters", id: elves.id, kind: "+1/+1", delta: 3 }],
      [{ type: "counters", id: elves.id, kind: "shield", delta: 2 }],
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("applies a number still being typed when Apply is pressed", async () => {
    const card = turret();
    const { onAct, field, dialog, user } = open(card);
    await user.clear(field("charge counters"));
    await user.type(field("charge counters"), "3");
    // No Enter, no blur: the press on Apply is what enters it.
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect(onAct).toHaveBeenCalledWith({
      type: "counters",
      id: card.id,
      kind: "charge",
      delta: -5,
    });
  });

  it("leaves a named kind that is already listed to its own row", async () => {
    const { onAct, onClose, dialog, user } = open(turret());
    await user.type(
      within(dialog).getByRole("textbox", { name: "Another kind of counter" }),
      "Charge",
    );
    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "charge is in the list above: set it there.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Increase charge counters" }));
    await user.click(within(dialog).getByRole("button", { name: "Increase other counters" }));
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    // The listed row's +1 is the one change: the named row's total is not a second charge total.
    expect(onAct.mock.calls).toEqual([
      [{ type: "counters", id: expect.any(Number), kind: "charge", delta: 1 }],
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it("puts nothing on the card when cancelled or dismissed", async () => {
    const { onAct, onClose, dialog, field, user } = open(turret());
    await user.clear(field("charge counters"));
    await user.type(field("charge counters"), "12");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.keyboard("{Escape}");
    expect(onAct).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("applies nothing while the engine is answering an earlier action", async () => {
    const { onAct, onClose, dialog, field, user } = open(turret(), { disabled: true });
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.clear(field("charge counters"));
    await user.type(field("charge counters"), "20{Enter}");
    expect(onAct).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
