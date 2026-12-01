import { DT, Pendulum, defaultParams, hashString, mulberry32, type PendulumParams } from "../physics";

export type RoundKind = "side" | "click" | "flip";

export interface RoundSpec {
  kind: RoundKind;
  n: number;
  params: PendulumParams;
  thetas: number[];
  preview: number; // seconds of motion shown before the question
  horizon: number; // T: the moment the question is about
  /** Click rounds: full points inside `tolFull * reach`, zero beyond `tolZero * reach`. */
  tolFull: number;
  tolZero: number;
  label: string;
}

export interface RoundAnswer {
  tip: [number, number];
  side: "left" | "right";
  flipped: boolean;
  /** Time of the first flip, if any. */
  flipTime: number | null;
}

interface Template {
  kind: RoundKind;
  n: number;
  preview: number;
  horizon: number;
  tolFull: number;
  tolZero: number;
  energy: [number, number]; // range of starting angle magnitudes, radians
  label: string;
}

const TEMPLATES: Template[] = [
  { kind: "side", n: 2, preview: 1.0, horizon: 2.5, tolFull: 0, tolZero: 0, energy: [1.4, 2.0], label: "Warm-up" },
  { kind: "click", n: 2, preview: 1.0, horizon: 3.0, tolFull: 0.15, tolZero: 0.9, energy: [1.6, 2.3], label: "Pinpoint" },
  { kind: "flip", n: 2, preview: 1.0, horizon: 5.0, tolFull: 0, tolZero: 0, energy: [1.9, 2.8], label: "Over the top" },
  { kind: "side", n: 3, preview: 1.0, horizon: 5.0, tolFull: 0, tolZero: 0, energy: [1.5, 2.4], label: "Triple trouble" },
  { kind: "click", n: 3, preview: 1.0, horizon: 6.0, tolFull: 0.08, tolZero: 0.6, energy: [1.6, 2.5], label: "Final call" },
];

export const ROUND_COUNT = TEMPLATES.length;

/** Simulate a spec from t=0 to its horizon and report the facts the questions ask about. */
export function solveRound(spec: RoundSpec): RoundAnswer {
  const p = new Pendulum(spec.params, spec.thetas);
  const steps = Math.round(spec.horizon / DT);
  const last = spec.n - 1;
  let flipTime: number | null = null;
  for (let i = 0; i < steps; i++) {
    p.step();
    if (flipTime === null && Math.abs(p.state[last]) > Math.PI) flipTime = p.time;
  }
  const tip = p.tip();
  return { tip, side: tip[0] < 0 ? "left" : "right", flipped: flipTime !== null, flipTime };
}

function makeSpec(t: Template, rand: () => number): RoundSpec {
  const params = defaultParams(t.n);
  const thetas: number[] = [];
  for (let i = 0; i < t.n; i++) {
    const mag = t.energy[0] + rand() * (t.energy[1] - t.energy[0]);
    const sign = rand() < 0.5 ? -1 : 1;
    // Lower links get a bit of independent wiggle so starts look varied.
    thetas.push(i === 0 ? sign * mag : sign * mag + (rand() - 0.5) * 1.6);
  }
  return {
    kind: t.kind,
    n: t.n,
    params,
    thetas,
    preview: t.preview,
    horizon: t.horizon,
    tolFull: t.tolFull,
    tolZero: t.tolZero,
    label: t.label,
  };
}

/** Rejects starts whose answer would be unfair (tip near the centre line, flip already shown). */
function isFair(spec: RoundSpec, wantFlip: boolean | null): boolean {
  const ans = solveRound(spec);
  const reach = spec.params.lengths.reduce((a, b) => a + b, 0);
  if (spec.kind === "side") return Math.abs(ans.tip[0]) > 0.18 * reach;
  if (spec.kind === "flip") {
    if (ans.flipTime !== null && ans.flipTime <= spec.preview + 0.25) return false;
    return wantFlip === null || ans.flipped === wantFlip;
  }
  return true;
}

export function generateRounds(seed: number): RoundSpec[] {
  const rand = mulberry32(seed);
  return TEMPLATES.map((t) => {
    // Coin-flip the flip answer so "yes" and "no" are both common.
    const wantFlip = t.kind === "flip" ? rand() < 0.5 : null;
    for (let attempt = 0; attempt < 60; attempt++) {
      const spec = makeSpec(t, rand);
      if (isFair(spec, wantFlip)) return spec;
    }
    return makeSpec(t, rand);
  });
}

export const EPOCH = "2026-12-01";

export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dailyNumber(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  const [ey, em, ed] = EPOCH.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) - Date.UTC(ey, em - 1, ed);
  return Math.round(ms / 86400000) + 1;
}

export function dailySeed(key: string): number {
  return hashString("call-it:" + key);
}

/** Points for a click guess, given the distance from the true tip in metres. */
export function clickPoints(spec: RoundSpec, dist: number): number {
  const reach = spec.params.lengths.reduce((a, b) => a + b, 0);
  const r = dist / reach;
  if (r <= spec.tolFull) return 100;
  if (r >= spec.tolZero) return 0;
  return Math.round(100 * (1 - (r - spec.tolFull) / (spec.tolZero - spec.tolFull)));
}

export function emojiFor(points: number): string {
  if (points >= 90) return "🟩";
  if (points >= 50) return "🟨";
  if (points > 0) return "🟧";
  return "🟥";
}
