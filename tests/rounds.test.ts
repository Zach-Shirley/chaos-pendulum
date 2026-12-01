import { describe, expect, it } from "vitest";
import { ROUND_COUNT, clickPoints, dailyNumber, dailySeed, generateRounds, solveRound } from "../src/game/rounds";

describe("Call It rounds", () => {
  it("daily rounds are identical for the same date", () => {
    const a = generateRounds(dailySeed("2026-12-05"));
    const b = generateRounds(dailySeed("2026-12-05"));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a).toHaveLength(ROUND_COUNT);
  });

  it("different dates give different rounds", () => {
    const a = generateRounds(dailySeed("2026-12-05"));
    const b = generateRounds(dailySeed("2026-12-06"));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it("side rounds never land near the centre line and flips are not shown in the preview", () => {
    for (let d = 1; d <= 25; d++) {
      const rounds = generateRounds(dailySeed(`2027-01-${String(d).padStart(2, "0")}`));
      for (const r of rounds) {
        const ans = solveRound(r);
        const reach = r.params.lengths.reduce((x, y) => x + y, 0);
        if (r.kind === "side") expect(Math.abs(ans.tip[0])).toBeGreaterThan(0.18 * reach);
        if (r.kind === "flip" && ans.flipTime !== null) expect(ans.flipTime).toBeGreaterThan(r.preview);
      }
    }
  });

  it("gets harder: later rounds look further ahead and the last ones use a triple pendulum", () => {
    const r = generateRounds(1234);
    for (let i = 1; i < r.length; i++) expect(r[i].horizon).toBeGreaterThanOrEqual(r[i - 1].horizon);
    expect(r[r.length - 1].n).toBe(3);
    expect(r[0].n).toBe(2);
  });

  it("click scoring is generous early and strict late", () => {
    const r = generateRounds(99);
    const early = r.find((x) => x.kind === "click" && x.n === 2)!;
    const late = r.find((x) => x.kind === "click" && x.n === 3)!;
    const reachE = early.params.lengths.reduce((a, b) => a + b, 0);
    const reachL = late.params.lengths.reduce((a, b) => a + b, 0);
    expect(clickPoints(early, 0)).toBe(100);
    expect(clickPoints(early, 0.3 * reachE)).toBeGreaterThan(clickPoints(late, 0.3 * reachL));
    expect(clickPoints(late, 2 * reachL)).toBe(0);
  });

  it("daily numbers count from 1 on launch day", () => {
    expect(dailyNumber("2026-12-01")).toBe(1);
    expect(dailyNumber("2026-12-31")).toBe(31);
  });
});
