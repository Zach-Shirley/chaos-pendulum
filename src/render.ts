// Canvas helpers shared by the sandbox and the game. No shadowBlur anywhere: it is the
// single most expensive canvas feature on low-end Chromebooks.

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  ox = 0;
  oy = 0;
  scale = 100;
  maxDpr = 2;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) throw new Error("Canvas 2D not supported");
    this.ctx = ctx;
  }

  /** Resize the backing store to the element size. Returns true if anything changed. */
  resize(): boolean {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return false;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    return true;
  }

  /** Place the pin at (cx, cy) in CSS px, with `reach` metres mapping to `radiusPx`. */
  frame(cx: number, cy: number, reach: number, radiusPx: number): void {
    this.ox = cx;
    this.oy = cy;
    this.scale = radiusPx / reach;
  }

  begin(): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
  }

  sx(x: number): number {
    return this.ox + x * this.scale;
  }
  sy(y: number): number {
    return this.oy - y * this.scale;
  }
  wx(px: number): number {
    return (px - this.ox) / this.scale;
  }
  wy(py: number): number {
    return (this.oy - py) / this.scale;
  }

  reachRing(reach: number, alpha = 0.08): void {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 7]);
    ctx.beginPath();
    ctx.arc(this.ox, this.oy, reach * this.scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  pin(): void {
    const { ctx } = this;
    ctx.fillStyle = "#1a1420";
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.ox, this.oy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

export interface PendulumStyle {
  rod: string;
  rodWidth: number;
  bob: string; // css colour
  glow?: string; // css colour for soft halo under bobs, omitted for copies
  bobScale?: number;
}

/** Draws rods and bobs from a positions array [x0,y0,x1,y1,...] in metres. */
export function drawPendulum(
  stage: Stage,
  pos: ArrayLike<number>,
  n: number,
  masses: number[],
  style: PendulumStyle,
): void {
  const { ctx } = stage;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = style.rod;
  ctx.lineWidth = style.rodWidth;
  ctx.beginPath();
  ctx.moveTo(stage.ox, stage.oy);
  for (let i = 0; i < n; i++) ctx.lineTo(stage.sx(pos[2 * i]), stage.sy(pos[2 * i + 1]));
  ctx.stroke();

  const k = style.bobScale ?? 1;
  for (let i = 0; i < n; i++) {
    const x = stage.sx(pos[2 * i]);
    const y = stage.sy(pos[2 * i + 1]);
    const r = (7 + 5 * Math.cbrt(masses[i])) * k;
    if (style.glow) {
      const g = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 3.2);
      g.addColorStop(0, style.glow);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
      const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      body.addColorStop(0, "#ffd9e0");
      body.addColorStop(0.35, style.bob);
      body.addColorStop(1, "#3b0613");
      ctx.fillStyle = body;
    } else {
      ctx.fillStyle = style.bob;
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Fixed-capacity ring buffer of tip positions, drawn as a fading polyline. */
export class Trail {
  private buf: Float32Array;
  private start = 0;
  len = 0;
  readonly cap: number;

  constructor(cap: number) {
    this.cap = cap;
    this.buf = new Float32Array(cap * 2);
  }

  clear(): void {
    this.start = 0;
    this.len = 0;
  }

  push(x: number, y: number): void {
    const idx = (this.start + this.len) % this.cap;
    this.buf[2 * idx] = x;
    this.buf[2 * idx + 1] = y;
    if (this.len < this.cap) this.len++;
    else this.start = (this.start + 1) % this.cap;
  }

  /** rgb is "r,g,b". Draws `chunks` segments with alpha rising toward the newest point. */
  draw(stage: Stage, rgb: string, width: number, maxAlpha: number, chunks = 6): void {
    if (this.len < 2) return;
    const { ctx } = stage;
    const per = Math.ceil((this.len - 1) / chunks);
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let c = 0; c < chunks; c++) {
      const a = c * per;
      const b = Math.min(this.len - 1, a + per);
      if (a >= b) break;
      ctx.strokeStyle = `rgba(${rgb},${(maxAlpha * (c + 1)) / chunks})`;
      ctx.beginPath();
      for (let i = a; i <= b; i++) {
        const idx = (this.start + i) % this.cap;
        const x = stage.sx(this.buf[2 * idx]);
        const y = stage.sy(this.buf[2 * idx + 1]);
        if (i === a) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
}

export function hslToRgb(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `${f(0)},${f(8)},${f(4)}`;
}
