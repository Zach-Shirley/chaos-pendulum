import { describe, expect, it } from "vitest";
import { DT, Pendulum, defaultParams } from "../src/physics";

const seconds = (s: number) => Math.round(s / DT);

describe("energy conservation (damping = 0)", () => {
  it("double pendulum in chaotic motion keeps energy within 1e-6 of scale over 30 s", () => {
    const p = new Pendulum(defaultParams(2), [2.2, -1.1]);
    const e0 = p.energy();
    const scale = p.energyScale();
    let worst = 0;
    for (let i = 0; i < 30; i++) {
      p.stepN(seconds(1));
      worst = Math.max(worst, Math.abs(p.energy() - e0) / scale);
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it("triple pendulum with unequal masses and lengths keeps energy within 1e-5 over 20 s", () => {
    const params = { n: 3, masses: [1.5, 0.7, 1.2], lengths: [0.9, 0.6, 0.8], g: 9.81, damping: 0 };
    const p = new Pendulum(params, [2.6, -0.4, 1.9], [0, 1, -2]);
    const e0 = p.energy();
    const scale = p.energyScale();
    let worst = 0;
    for (let i = 0; i < 20; i++) {
      p.stepN(seconds(1));
      worst = Math.max(worst, Math.abs(p.energy() - e0) / scale);
    }
    expect(worst).toBeLessThan(1e-5);
  });
});

describe("damping", () => {
  it("only ever removes energy", () => {
    const p = new Pendulum({ ...defaultParams(2), damping: 0.3 }, [2.0, 1.0]);
    let prev = p.energy();
    for (let i = 0; i < seconds(10); i++) {
      p.step();
      const e = p.energy();
      expect(e).toBeLessThanOrEqual(prev + 1e-12);
      prev = e;
    }
    expect(prev).toBeLessThan(0.5 * new Pendulum({ ...defaultParams(2), damping: 0.3 }, [2.0, 1.0]).energy());
  });
});

describe("determinism", () => {
  it("same start gives bit-identical states", () => {
    const a = new Pendulum(defaultParams(3), [2.0, 1.5, -1.0]);
    const b = new Pendulum(defaultParams(3), [2.0, 1.5, -1.0]);
    a.stepN(seconds(15));
    b.stepN(seconds(15));
    expect(Array.from(a.state)).toEqual(Array.from(b.state));
  });

  it("result depends on step count, not on how stepping is chunked", () => {
    const a = new Pendulum(defaultParams(2), [2.5, 0.3]);
    const b = new Pendulum(defaultParams(2), [2.5, 0.3]);
    a.stepN(seconds(8));
    // Uneven chunks, like variable frame times would produce.
    let left = seconds(8);
    const chunks = [1, 7, 13, 2, 40, 9, 3];
    let k = 0;
    while (left > 0) {
      const c = Math.min(left, chunks[k++ % chunks.length]);
      b.stepN(c);
      left -= c;
    }
    expect(Array.from(b.state)).toEqual(Array.from(a.state));
    expect(b.time).toBe(a.time);
  });

  it("clone continues identically", () => {
    const a = new Pendulum(defaultParams(2), [1.9, -2.0]);
    a.stepN(1000);
    const c = a.clone();
    a.stepN(2000);
    c.stepN(2000);
    expect(Array.from(c.state)).toEqual(Array.from(a.state));
  });
});

describe("physics sanity", () => {
  it("single pendulum small-angle period matches 2*pi*sqrt(l/g)", () => {
    const params = { n: 1, masses: [1], lengths: [1], g: 9.81, damping: 0 };
    const p = new Pendulum(params, [0.01]);
    // Find the first two upward zero crossings of theta.
    const crossings: number[] = [];
    let prev = p.state[0];
    while (crossings.length < 3 && p.time < 10) {
      p.step();
      const cur = p.state[0];
      if (prev < 0 && cur >= 0) crossings.push(p.time - DT * (cur / (cur - prev)));
      prev = cur;
    }
    const period = crossings[2] - crossings[1];
    expect(period).toBeCloseTo(2 * Math.PI * Math.sqrt(1 / 9.81), 3);
  });

  it("tiny differences grow: butterfly copies 1e-6 apart diverge in a chaotic double pendulum", () => {
    const a = new Pendulum(defaultParams(2), [2.4, 2.4]);
    const b = new Pendulum(defaultParams(2), [2.4 + 1e-6, 2.4]);
    a.stepN(seconds(1));
    b.stepN(seconds(1));
    const d1 = Math.hypot(a.tip()[0] - b.tip()[0], a.tip()[1] - b.tip()[1]);
    a.stepN(seconds(19));
    b.stepN(seconds(19));
    const d20 = Math.hypot(a.tip()[0] - b.tip()[0], a.tip()[1] - b.tip()[1]);
    expect(d1).toBeLessThan(1e-4);
    expect(d20).toBeGreaterThan(0.1);
  });
});
