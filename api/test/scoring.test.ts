import { describe, expect, it } from "vitest";
import { buildCard, handicapOn, holeScore, normalDayOf, rankCards, suggestHandicap, targetFor } from "../src/scoring.js";
import { addDays, isDate, isWeekend } from "../src/dates.js";

describe("dates", () => {
  it("validates and adds days", () => {
    expect(isDate("2026-02-29")).toBe(false);
    expect(isDate("2028-02-29")).toBe(true);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isWeekend("2026-11-14")).toBe(true); // Saturday
    expect(isWeekend("2026-11-16")).toBe(false);
  });
});

describe("handicapOn", () => {
  const h = [
    { effectiveDate: "0000-01-01", value: 40 },
    { effectiveDate: "2026-11-10", value: 30 },
  ];
  it("uses the latest value that has started", () => {
    expect(handicapOn(h, "2026-11-09")).toBe(40);
    expect(handicapOn(h, "2026-11-10")).toBe(30);
    expect(handicapOn([], "2026-11-10")).toBe(0);
  });
});

describe("buildCard", () => {
  const holes = [
    { hole: 1, date: "2026-11-09", par: 4 },
    { hole: 2, date: "2026-11-10", par: 5 },
    { hole: 3, date: "2026-11-11", par: 3 },
  ];
  const hist = [
    { effectiveDate: "0000-01-01", value: 40 },
    { effectiveDate: "2026-11-10", value: 30 },
  ];
  it("scales the target by par", () => {
    // Par 5 is the handicap. On "normal", par 4 is 90% and par 3 is 80%.
    expect([3, 4, 5].map((par) => targetFor(80, par))).toEqual([64, 72, 80]);
    expect([3, 4, 5].map((par) => targetFor(10, par))).toEqual([8, 9, 10]);
    expect([3, 4, 5].map((par) => targetFor(80, par, "easy"))).toEqual([72, 76, 80]);
    expect([3, 4, 5].map((par) => targetFor(80, par, "hard"))).toEqual([48, 64, 80]);
    // Half rounds up: 75 * 0.9 = 67.5.
    expect(targetFor(75, 4)).toBe(68);
    // Par 0 (the Practice Course) and par 6 are the handicap.
    expect(targetFor(80, 0)).toBe(80);
    expect(targetFor(80, 6, "hard")).toBe(80);
    // normalDayOf is the opposite of targetFor.
    expect(normalDayOf(64, 3)).toBe(80);
    expect(normalDayOf(48, 3, "hard")).toBe(80);
    expect(normalDayOf(75, 0)).toBe(75);
  });

  it("scores a hole from -2 to +2", () => {
    // Target 9: 25% is 2.25. Thus 6 or fewer is an eagle and 12 or more is a double bogey.
    expect([5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => holeScore(n, 9))).toEqual([-2, -2, -1, -1, 0, 1, 1, 2, 2]);
    // Target 72: 54 and 90.
    expect([54, 55, 71, 72, 73, 89, 90].map((n) => holeScore(n, 72))).toEqual([-2, -1, -1, 0, 1, 1, 2]);
    // A player with a 10 and a player with a 40, both about 11% under: the same score.
    expect(holeScore(8, 9)).toBe(holeScore(32, 36));
  });

  it("computes net and to-par with literal counts", () => {
    const scores = new Map([
      ["2026-11-09", { date: "2026-11-09", count: 55, metric: "unlocks", source: "auto" }],
      ["2026-11-10", { date: "2026-11-10", count: 35, metric: "unlocks", source: "manual" }],
    ]);
    const card = buildCard({ id: "p", name: "P" }, holes, hist, scores);
    // Hole 1 (par 4): 90% of 40 = 36. Hole 2 (par 5): 30. Hole 3 (par 3): 80% of 30 = 24.
    // 55 is 19 over 36 (25% or more): +2. 35 is 5 over 30 (less than 25%): +1.
    expect(card.holes[0]).toMatchObject({ gross: 55, handicap: 40, target: 36, net: 6, toPar: 2 });
    expect(card.holes[1]).toMatchObject({ gross: 35, handicap: 30, target: 30, net: 6, toPar: 1 });
    expect(card.holes[2]).toMatchObject({ gross: null, target: 24, toPar: null });
    expect(card).toMatchObject({ thru: 2, totalGross: 90, totalNet: 12, totalToPar: 3, handicap: 30 });
  });
});

describe("rankCards", () => {
  const card = (name: string, thru: number, totalToPar: number) =>
    ({ playerId: name, name, handicap: 0, thru, totalGross: 0, totalNet: 0, totalToPar, holes: [] });
  it("sorts by to-par, non-players last", () => {
    const r = rankCards([card("a", 0, 0), card("b", 2, 5), card("c", 2, -3), card("d", 3, -3)]);
    expect(r.map((c) => c.name)).toEqual(["d", "c", "b", "a"]);
  });
});

describe("suggestHandicap", () => {
  it("needs three days", () => {
    expect(suggestHandicap([10, 20])).toBeNull();
  });
  it("averages the best half", () => {
    // best 3 of 5: 10, 20, 30
    expect(suggestHandicap([50, 10, 40, 20, 30])).toEqual({ suggested: 20, used: 3 });
  });
});
