import { DT, Pendulum, type PendulumParams } from "./physics";
import { Stage, Trail, drawPendulum, hslToRgb } from "./render";
import { audio } from "./audio";

const EPS = 1e-6; // butterfly nudge between neighbouring copies, radians
const MAX_STEPS_PER_FRAME = 60; // if the device falls behind, slow time instead of spiralling

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface LinkSettings {
  masses: number[];
  lengths: number[];
}

export class Sandbox {
  private stage: Stage;
  private n = 2;
  private links: Record<number, LinkSettings> = {
    2: { masses: [1, 1], lengths: [1, 1] },
    3: { masses: [1, 1, 1], lengths: [0.75, 0.75, 0.75] },
  };
  private g = 9.81;
  private damping = 0;
  private speed = 1;
  private trailsOn = true;
  private butterfly = true;
  private copies = 50;

  private params!: PendulumParams;
  private start: number[] = [];
  private sims: Pendulum[] = [];
  private trails: Trail[] = [];
  private colors: string[] = [];
  private pos = new Float64Array(6);
  private e0 = 0;
  private playing = true;
  private acc = 0;
  private last = 0;
  private active = false;
  private raf = 0;
  private dragging = -1;
  private splitAt: number | null = null;
  private hintShown = true;

  constructor() {
    this.stage = new Stage($("sandbox-canvas"));
    this.start = [2.1, 2.6];
    this.buildLinkControls();
    this.rebuild();
    this.wire();
  }

  // ---------- simulation setup ----------

  private makeParams(): PendulumParams {
    const l = this.links[this.n];
    return { n: this.n, masses: l.masses.slice(), lengths: l.lengths.slice(), g: this.g, damping: this.damping };
  }

  /** Recreate every copy from the current start angles. */
  private rebuild(): void {
    this.params = this.makeParams();
    const count = this.butterfly ? this.copies : 1;
    this.sims = [];
    this.trails = [];
    this.colors = [];
    for (let k = 0; k < count; k++) {
      const th = this.start.slice();
      th[0] += k * EPS;
      this.sims.push(new Pendulum(this.params, th));
      this.trails.push(new Trail(this.butterfly ? 48 : 420));
      this.colors.push(this.butterfly ? hslToRgb((k / count) * 330, 0.85, 0.62) : "225,29,72");
    }
    this.e0 = this.sims[0].energy();
    this.splitAt = null;
    this.acc = 0;
    this.stage.maxDpr = this.butterfly && count > 40 ? 1.5 : 2;
    this.updateCaption();
  }

  /** Apply slider changes to running sims without restarting them. */
  private applyParams(): void {
    this.params = this.makeParams();
    for (const s of this.sims) s.updateParams(this.params);
    this.e0 = this.sims[0].energy();
  }

  private setN(n: number): void {
    if (n === this.n) return;
    const old = this.start;
    this.n = n;
    this.start = n === 3 ? [old[0], old[1], (old[1] ?? 0) * 0.8 - 0.6] : [old[0], old[1]];
    this.buildLinkControls();
    this.rebuild();
  }

  private preset(name: string): void {
    const n = this.n;
    if (name === "gentle") this.start = n === 2 ? [0.6, 0.9] : [0.5, 0.7, 0.9];
    else if (name === "wild") this.start = n === 2 ? [2.1, 2.6] : [2.0, 2.6, -1.4];
    else this.start = Array(n).fill(Math.PI - 0.02);
    this.rebuild();
    this.playing = true;
    this.syncPlay();
  }

  private shuffle(): void {
    this.start = Array.from({ length: this.n }, () => (Math.random() * 2 - 1) * 2.9);
    this.rebuild();
    this.playing = true;
    this.syncPlay();
  }

  // ---------- controls ----------

  private buildLinkControls(): void {
    const box = $("sb-links");
    const l = this.links[this.n];
    const names = ["Top", "Middle", "Bottom"];
    const label = (i: number) => (this.n === 2 ? ["Top", "Bottom"][i] : names[i]);
    let html = "<h3>Arms</h3>";
    for (let i = 0; i < this.n; i++) {
      html += `
      <div class="link-card">
        <div class="link-title"><span class="dot" style="--s:${0.7 + 0.15 * i}"></span>${label(i)} bob</div>
        <div class="slider-row">
          <label>Mass <output data-o="m${i}">${l.masses[i].toFixed(1)} kg</output></label>
          <input type="range" min="0.2" max="3" step="0.1" value="${l.masses[i]}" data-k="m${i}" />
        </div>
        <div class="slider-row">
          <label>Length <output data-o="l${i}">${l.lengths[i].toFixed(2)} m</output></label>
          <input type="range" min="0.3" max="1.5" step="0.05" value="${l.lengths[i]}" data-k="l${i}" />
        </div>
      </div>`;
    }
    box.innerHTML = html;
    box.querySelectorAll<HTMLInputElement>("input[type=range]").forEach((inp) => {
      paintRange(inp);
      inp.addEventListener("input", () => {
        const k = inp.dataset.k!;
        const i = Number(k.slice(1));
        const v = Number(inp.value);
        if (k[0] === "m") l.masses[i] = v;
        else l.lengths[i] = v;
        const out = box.querySelector<HTMLOutputElement>(`output[data-o="${k}"]`)!;
        out.textContent = k[0] === "m" ? `${v.toFixed(1)} kg` : `${v.toFixed(2)} m`;
        paintRange(inp);
        this.applyParams();
      });
    });
  }

  private wire(): void {
    const canvas = this.stage.canvas;

    $("sb-n").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      audio.click();
      $("sb-n").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      this.setN(Number(b.dataset.n));
    });

    const bf = $<HTMLInputElement>("sb-butterfly");
    bf.checked = this.butterfly;
    bf.addEventListener("change", () => {
      audio.click();
      this.butterfly = bf.checked;
      // Keep the current motion: restart copies from the main pendulum's present state.
      this.start = Array.from(this.sims[0].state.slice(0, this.n));
      const omegas = Array.from(this.sims[0].state.slice(this.n));
      this.rebuild();
      for (const s of this.sims) s.state.set(omegas, this.n);
      this.e0 = this.sims[0].energy();
      $("sb-copies-row").classList.toggle("disabled", !this.butterfly);
    });

    slider("sb-copies", (v) => {
      this.copies = v;
      $("sb-copies-out").textContent = String(v);
    }, () => this.butterfly && this.rebuild());
    slider("sb-g", (v) => {
      this.g = v;
      $("sb-g-out").textContent = `${v.toFixed(2)} m/s²`;
      this.applyParams();
    });
    slider("sb-damp", (v) => {
      this.damping = v;
      $("sb-damp-out").textContent = v === 0 ? "off" : v.toFixed(2);
      this.applyParams();
    });
    slider("sb-speed", (v) => {
      this.speed = v;
      $("sb-speed-out").textContent = `${v.toFixed(2).replace(/\.?0+$/, "")}×`;
    });
    $("sb-g-out").textContent = "9.81 m/s²";
    $("sb-damp-out").textContent = "off";

    $("sb-gchips").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      audio.click();
      const inp = $<HTMLInputElement>("sb-g");
      inp.value = b.dataset.g!;
      inp.dispatchEvent(new Event("input"));
    });

    $("sb-presets").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      audio.click();
      this.preset(b.dataset.preset!);
    });

    const tr = $<HTMLInputElement>("sb-trails");
    tr.addEventListener("change", () => {
      this.trailsOn = tr.checked;
      for (const t of this.trails) t.clear();
    });

    $("sb-play").addEventListener("click", () => {
      audio.click();
      this.playing = !this.playing;
      this.syncPlay();
    });
    $("sb-reset").addEventListener("click", () => {
      audio.click();
      this.rebuild();
    });
    $("sb-random").addEventListener("click", () => {
      audio.click();
      this.shuffle();
    });
    $("sb-panel-toggle").addEventListener("click", () => {
      audio.click();
      document.body.classList.toggle("panel-open");
    });

    window.addEventListener("keydown", (e) => {
      if (!this.active || (e.target as HTMLElement).tagName === "INPUT") return;
      if (e.code === "Space") {
        e.preventDefault();
        this.playing = !this.playing;
        this.syncPlay();
      } else if (e.key === "r" || e.key === "R") this.rebuild();
    });

    // Dragging a bob sets the start. Lower bobs keep their own angles so the chain follows naturally.
    canvas.addEventListener("pointerdown", (e) => {
      const hit = this.hitTest(e);
      if (hit < 0) return;
      audio.unlock();
      this.dragging = hit;
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add("grabbing");
      this.dismissHint();
      this.dragTo(e);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.dragging >= 0) this.dragTo(e);
      else canvas.classList.toggle("grab", this.hitTest(e) >= 0);
    });
    const release = () => {
      if (this.dragging < 0) return;
      this.dragging = -1;
      canvas.classList.remove("grabbing");
      this.rebuild();
      this.playing = true;
      this.syncPlay();
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
  }

  private hitTest(e: PointerEvent): number {
    const r = this.stage.canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    this.sims[0].positions(this.pos);
    let best = -1;
    let bestD = e.pointerType === "touch" ? 44 : 30;
    for (let i = 0; i < this.n; i++) {
      const d = Math.hypot(this.stage.sx(this.pos[2 * i]) - px, this.stage.sy(this.pos[2 * i + 1]) - py);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  private dragTo(e: PointerEvent): void {
    const r = this.stage.canvas.getBoundingClientRect();
    const wx = this.stage.wx(e.clientX - r.left);
    const wy = this.stage.wy(e.clientY - r.top);
    const main = this.sims[0];
    main.positions(this.pos);
    const k = this.dragging;
    const px = k === 0 ? 0 : this.pos[2 * (k - 1)];
    const py = k === 0 ? 0 : this.pos[2 * (k - 1) + 1];
    const th = Array.from(main.state.slice(0, this.n));
    th[k] = Math.atan2(wx - px, -(wy - py));
    this.start = th;
    // Show the pose live on every copy; motion restarts on release.
    for (const s of this.sims) {
      s.state.fill(0);
      s.state.set(th, 0);
      s.time = 0;
      s.steps = 0;
    }
    for (const t of this.trails) t.clear();
  }

  private dismissHint(): void {
    if (!this.hintShown) return;
    this.hintShown = false;
    $("sb-hint").classList.add("gone");
  }

  private syncPlay(): void {
    $("sb-play").classList.toggle("paused", !this.playing);
  }

  private updateCaption(): void {
    const cap = $("sb-caption");
    cap.hidden = !this.butterfly;
    if (!this.butterfly) return;
    const text = $("sb-caption-text");
    if (this.splitAt === null) {
      text.innerHTML = `<b>${this.copies} pendulums</b>, each started a millionth of a radian from the next. Same rules, almost the same start. Watch.`;
    } else {
      text.innerHTML = `They split apart after <b>${this.splitAt.toFixed(1)} s</b>. A difference too small to see grew until the future was different. That's the <b>butterfly effect</b>.`;
    }
  }

  // ---------- loop ----------

  activate(): void {
    if (this.active) return;
    this.active = true;
    this.last = performance.now();
    const loop = (t: number) => {
      if (!this.active) return;
      this.raf = requestAnimationFrame(loop);
      try {
        this.frame(t);
      } catch (err) {
        console.error(err);
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  deactivate(): void {
    this.active = false;
    cancelAnimationFrame(this.raf);
  }

  private frame(now: number): void {
    const dtFrame = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const stage = this.stage;
    stage.resize();
    const reach = this.params.lengths.reduce((a, b) => a + b, 0);
    const narrow = stage.w < 760;
    const panelW = !narrow ? 340 : 0;
    const cx = (stage.w - panelW) / 2;
    const availH = stage.h - (narrow ? 130 : 90);
    const radius = Math.max(60, Math.min((stage.w - panelW) * 0.46, availH * 0.46));
    stage.frame(cx, availH / 2 + 30, reach, radius);

    if (this.playing && this.dragging < 0) {
      this.acc += dtFrame * this.speed;
      let steps = Math.floor(this.acc / DT);
      if (steps > MAX_STEPS_PER_FRAME) {
        steps = MAX_STEPS_PER_FRAME;
        this.acc = 0;
      } else this.acc -= steps * DT;
      const main = this.sims[0];
      const many = this.sims.length > 1;
      // Main trail samples several times per frame so fast swings stay smooth.
      for (let s = 0; s < steps; s++) {
        main.step();
        if (this.trailsOn && !many && s % 3 === 2) {
          const [x, y] = main.tip();
          this.trails[0].push(x, y);
        }
      }
      for (let k = 1; k < this.sims.length; k++) this.sims[k].stepN(steps);
      if (this.trailsOn && many && steps > 0) {
        for (let k = 0; k < this.sims.length; k++) {
          const [x, y] = this.sims[k].tip();
          this.trails[k].push(x, y);
        }
      }
    }

    // ---- draw ----
    stage.begin();
    stage.reachRing(reach);
    const n = this.n;
    const masses = this.params.masses;
    if (this.sims.length === 1) {
      if (this.trailsOn) this.trails[0].draw(stage, "225,29,72", 2.4, 0.9, 10);
      this.sims[0].positions(this.pos);
      drawPendulum(stage, this.pos, n, masses, {
        rod: "rgba(242,233,238,0.9)",
        rodWidth: 3,
        bob: "#e11d48",
        glow: "rgba(225,29,72,0.35)",
      });
    } else {
      if (this.trailsOn) for (let k = 0; k < this.sims.length; k++) this.trails[k].draw(stage, this.colors[k], 1.6, 0.7, 3);
      for (let k = this.sims.length - 1; k >= 0; k--) {
        this.sims[k].positions(this.pos);
        drawPendulum(stage, this.pos, n, masses, {
          rod: `rgba(${this.colors[k]},0.35)`,
          rodWidth: 1.5,
          bob: `rgb(${this.colors[k]})`,
          bobScale: 0.55,
        });
      }
    }
    stage.pin();

    // ---- readouts ----
    const main = this.sims[0];
    $("sb-time").textContent = `${main.time.toFixed(1)} s`;
    const e = main.energy();
    if (this.damping > 0) {
      $("sb-energy-k").textContent = "energy left";
      $("sb-energy").textContent = this.e0 > 1e-9 ? `${Math.max(0, (100 * e) / this.e0).toFixed(1)}%` : "-";
    } else {
      $("sb-energy-k").textContent = "energy drift";
      const drift = Math.abs(e - this.e0) / main.energyScale();
      const pct = drift * 100;
      $("sb-energy").textContent = pct < 0.0001 ? "under 0.0001%" : `${pct.toFixed(4)}%`;
    }

    if (this.sims.length > 1) {
      const [x0, y0] = main.tip();
      let spread = 0;
      for (let k = 1; k < this.sims.length; k++) {
        const [x, y] = this.sims[k].tip();
        spread = Math.max(spread, Math.hypot(x - x0, y - y0));
      }
      const frac = Math.min(1, spread / (2 * reach));
      $("sb-spread").style.width = `${Math.max(1, Math.sqrt(frac) * 100)}%`;
      if (this.splitAt === null && frac > 0.2) {
        this.splitAt = main.time;
        this.updateCaption();
      }
    }
  }
}

function paintRange(inp: HTMLInputElement): void {
  const min = Number(inp.min);
  const max = Number(inp.max);
  inp.style.setProperty("--p", `${((Number(inp.value) - min) / (max - min)) * 100}%`);
}

function slider(id: string, onInput: (v: number) => void, onChange?: () => void): void {
  const inp = document.getElementById(id) as HTMLInputElement;
  paintRange(inp);
  inp.addEventListener("input", () => {
    paintRange(inp);
    onInput(Number(inp.value));
  });
  if (onChange) inp.addEventListener("change", onChange);
}

