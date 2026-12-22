import { describe, expect, it } from "vitest";
import {
  CHAR,
  INK_HIGH,
  INK_TOP,
  UNDER,
  commonSize,
  partnerBand,
  placeNumber,
  splitView,
  underHigh,
} from "./fit";
import { HUB_SIDE_KEEP, facingSeat, hubRoom, seatBox, seatPlan } from "./seating";

describe("a number with its − and + under it", () => {
  // Four players' B table on a phone, its foot's commander damage open: each long side's panel
  // turns a quarter to face the foot, and is narrow for them.
  const table = seatPlan(4, "B", "table", 390, 844);
  const plan = facingSeat(table, 0);
  const rect = plan.seats[1];
  const { lw, lh } = seatBox(rect, 390, 844);
  const question = {
    lw,
    lh,
    chars: 2,
    common: commonSize(table, 390, 844),
    keep: hubRoom(rect, plan.hub, 390, 844),
    solo: false,
    commanderBand: true,
  };
  const beside = placeNumber(question);
  const under = placeNumber({ ...question, under: true });

  it("has the panel's width, short of the menu button at either side", () => {
    expect(lw).toBeLessThan(lh);
    // Between a − and a + it would be a fraction of the size.
    expect(under.size).toBeGreaterThan(2 * beside.size);
    expect(under.size).toBeLessThanOrEqual(question.common);
    expect(CHAR * 2 * under.size).toBeLessThanOrEqual(lw - 2 * HUB_SIDE_KEEP);
    expect(under.lineWidth).toBe(Math.round(lw - 2 * HUB_SIDE_KEEP));
  });

  it("sits above the − and +, with the line under it", () => {
    const inkTop = under.top + INK_TOP * under.size;
    const lineFoot = inkTop + INK_HIGH * under.size + UNDER + underHigh(lw, lh);
    expect(inkTop).toBeGreaterThanOrEqual(8);
    expect(lineFoot).toBeLessThanOrEqual(lh - under.glyphLift - 52);
    expect(under.glyphLift).toBeGreaterThanOrEqual(6);
  });

  it("leaves every other panel's number as it was", () => {
    expect(beside.glyphLift).toBe(0);
    expect(beside.lineWidth).toBe(Math.round(lw - 150));
  });
});

describe("a panel in two, for a seat's two commanders", () => {
  const none = { top: 0, bottom: 0 };

  it("splits along its longer side", () => {
    expect(splitView(412, 185, none, 2, 200)).toMatchObject({ row: true, tileW: 206, tileH: 185 });
    expect(splitView(185, 412, none, 2, 200)).toMatchObject({ row: false, tileW: 185, tileH: 206 });
  });

  it("keeps a column clear of the menu button at its ends, and a row needs nothing", () => {
    const keep = { top: 40, bottom: 0 };
    expect(splitView(185, 412, keep, 2, 200)).toMatchObject({ top: 40, tileH: 186 });
    expect(splitView(412, 185, keep, 2, 200)).toMatchObject({ top: 0, tileH: 185 });
  });

  it("puts − and + under the number only in a half too narrow for them beside it", () => {
    const wide = splitView(412, 185, none, 2, 200);
    expect(wide.stacked).toBe(false);
    expect(CHAR * 2 * wide.size).toBeLessThanOrEqual(wide.tileW - 96);
    const narrow = splitView(270, 185, none, 2, 200);
    expect(narrow.stacked).toBe(true);
    expect(CHAR * 2 * narrow.size).toBeLessThanOrEqual(narrow.tileW - 16);
  });
});

describe("one player's band of commander chips", () => {
  it("is as it was until somebody has a partner", () => {
    expect(partnerBand(376, 830, 5, { any: false, own: false })).toEqual({ band: 1, shield: 1.25 });
  });

  it("shrinks for ten badges upright, and for two taxes on its side", () => {
    const upright = partnerBand(376, 830, 10, { any: true, own: true });
    expect(upright.band).toBe(1);
    expect(upright.shield).toBeLessThan(1.25);
    expect(partnerBand(830, 376, 7, { any: true, own: true }).band).toBeLessThan(1);
  });
});
