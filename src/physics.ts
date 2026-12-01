// N-link planar pendulum: point masses on massless rigid rods, hanging from a fixed pin.
// Angles are measured from straight down, counter-clockwise positive (tip x = sum l*sin(theta)).
//
// Equations of motion come from the Lagrangian. With mu_k = sum of masses from link k to the tip:
//   M_ij = mu_max(i,j) * l_i * l_j * cos(theta_i - theta_j)
//   sum_j M_ij * thetaDDot_j = -sum_j mu_max(i,j) l_i l_j sin(theta_i - theta_j) omega_j^2
//                             - mu_i g l_i sin(theta_i) - damping * M_ii * omega_i
// The damping term always removes energy (power = -damping * sum M_ii omega_i^2 <= 0).
// Integration is classic fourth-order Runge-Kutta with a fixed timestep, so a run depends only
// on its starting state and step count, never on frame rate.

export interface PendulumParams {
  n: number;
  masses: number[]; // kg, length n
  lengths: number[]; // m, length n
  g: number; // m/s^2
  damping: number; // 1/s
}

export const DT = 1 / 600; // fixed physics step, seconds

export class Pendulum {
  readonly n: number;
  params: PendulumParams;
  /** [theta_0..theta_{n-1}, omega_0..omega_{n-1}] */
  state: Float64Array;
  time = 0;
  steps = 0;

  private mu: Float64Array;
  private k1: Float64Array;
  private k2: Float64Array;
  private k3: Float64Array;
  private k4: Float64Array;
  private tmp: Float64Array;
  private A: Float64Array;
  private b: Float64Array;

  constructor(params: PendulumParams, thetas: number[], omegas?: number[]) {
    this.n = params.n;
    this.params = params;
    const n = this.n;
    this.state = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) {
      this.state[i] = thetas[i] ?? 0;
      this.state[n + i] = omegas?.[i] ?? 0;
    }
    this.mu = new Float64Array(n);
    this.k1 = new Float64Array(2 * n);
    this.k2 = new Float64Array(2 * n);
    this.k3 = new Float64Array(2 * n);
    this.k4 = new Float64Array(2 * n);
    this.tmp = new Float64Array(2 * n);
    this.A = new Float64Array(n * n);
    this.b = new Float64Array(n);
    this.updateParams(params);
  }

  updateParams(params: PendulumParams): void {
    this.params = params;
    let s = 0;
    for (let i = this.n - 1; i >= 0; i--) {
      s += params.masses[i];
      this.mu[i] = s;
    }
  }

  clone(): Pendulum {
    const p = new Pendulum(this.params, [], []);
    p.state.set(this.state);
    p.time = this.time;
    p.steps = this.steps;
    return p;
  }

  /** Writes d(state)/dt into out. */
  derivative(s: Float64Array, out: Float64Array): void {
    const n = this.n;
    const { lengths: l, g, damping } = this.params;
    const mu = this.mu;
    const A = this.A;
    const b = this.b;
    for (let i = 0; i < n; i++) {
      const ti = s[i];
      let rhs = -mu[i] * g * l[i] * Math.sin(ti);
      for (let j = 0; j < n; j++) {
        const m = mu[i > j ? i : j] * l[i] * l[j];
        const d = ti - s[j];
        A[i * n + j] = m * Math.cos(d);
        const wj = s[n + j];
        rhs -= m * Math.sin(d) * wj * wj;
      }
      rhs -= damping * A[i * n + i] * s[n + i];
      b[i] = rhs;
    }
    solveInPlace(A, b, n);
    for (let i = 0; i < n; i++) {
      out[i] = s[n + i];
      out[n + i] = b[i];
    }
  }

  step(): void {
    const s = this.state;
    const len = s.length;
    const { k1, k2, k3, k4, tmp } = this;
    const h = DT;
    this.derivative(s, k1);
    for (let i = 0; i < len; i++) tmp[i] = s[i] + 0.5 * h * k1[i];
    this.derivative(tmp, k2);
    for (let i = 0; i < len; i++) tmp[i] = s[i] + 0.5 * h * k2[i];
    this.derivative(tmp, k3);
    for (let i = 0; i < len; i++) tmp[i] = s[i] + h * k3[i];
    this.derivative(tmp, k4);
    for (let i = 0; i < len; i++) s[i] += (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    this.steps++;
    this.time = this.steps * DT;
  }

  stepN(count: number): void {
    for (let i = 0; i < count; i++) this.step();
  }

  /** Kinetic + potential energy, with potential zero when hanging straight down. */
  energy(): number {
    const n = this.n;
    const s = this.state;
    const { lengths: l, g } = this.params;
    const mu = this.mu;
    let T = 0;
    let V = 0;
    for (let i = 0; i < n; i++) {
      V += mu[i] * g * l[i] * (1 - Math.cos(s[i]));
      for (let j = 0; j < n; j++) {
        T += 0.5 * mu[i > j ? i : j] * l[i] * l[j] * Math.cos(s[i] - s[j]) * s[n + i] * s[n + j];
      }
    }
    return T + V;
  }

  /** Energy scale used to express drift as a fraction: the energy of the fully inverted pose. */
  energyScale(): number {
    let e = 0;
    for (let i = 0; i < this.n; i++) e += 2 * this.mu[i] * this.params.g * this.params.lengths[i];
    return e;
  }

  /** Bob positions in metres (y up), pin at origin. Writes 2n numbers into out. */
  positions(out: Float64Array | number[]): void {
    let x = 0;
    let y = 0;
    const l = this.params.lengths;
    for (let i = 0; i < this.n; i++) {
      x += l[i] * Math.sin(this.state[i]);
      y -= l[i] * Math.cos(this.state[i]);
      out[2 * i] = x;
      out[2 * i + 1] = y;
    }
  }

  tip(): [number, number] {
    const out = new Float64Array(2 * this.n);
    this.positions(out);
    return [out[2 * this.n - 2], out[2 * this.n - 1]];
  }

  totalLength(): number {
    return this.params.lengths.reduce((a, b) => a + b, 0);
  }
}

/** Gaussian elimination with partial pivoting; A is n*n row-major, solution written into b. */
function solveInPlace(A: Float64Array, b: Float64Array, n: number): void {
  for (let c = 0; c < n; c++) {
    let p = c;
    let best = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) {
      const v = Math.abs(A[r * n + c]);
      if (v > best) {
        best = v;
        p = r;
      }
    }
    if (p !== c) {
      for (let k = 0; k < n; k++) {
        const t = A[c * n + k];
        A[c * n + k] = A[p * n + k];
        A[p * n + k] = t;
      }
      const t = b[c];
      b[c] = b[p];
      b[p] = t;
    }
    const piv = A[c * n + c];
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / piv;
      if (f === 0) continue;
      for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k];
      b[r] -= f * b[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let v = b[r];
    for (let k = r + 1; k < n; k++) v -= A[r * n + k] * b[k];
    b[r] = v / A[r * n + r];
  }
}

export function defaultParams(n: number): PendulumParams {
  return {
    n,
    masses: Array(n).fill(1),
    lengths: Array(n).fill(n === 3 ? 0.75 : 1),
    g: 9.81,
    damping: 0,
  };
}

/** Deterministic seeded RNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
