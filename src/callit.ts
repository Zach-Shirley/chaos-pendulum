import { DT, Pendulum } from "./physics";
import { Stage, Trail, drawPendulum } from "./render";
import { audio } from "./audio";
import {
  ROUND_COUNT,
  clickPoints,
  dailyNumber,
  dailySeed,
  dayKey,
  emojiFor,
  generateRounds,
  solveRound,
  type RoundAnswer,
  type RoundSpec,
} from "./game/rounds";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const STORE_KEY = "chaos-pendulum:callit:v1";
const GHOSTS = 10;
const GHOST_EPS = 1e-6;
const MAX_REVEAL_SECONDS = 3.5;

type Phase = "menu" | "watch" | "preview" | "question" | "reveal" | "result" | "summary";

interface Store {
  best: number;
  bestDaily: number;
  games: number;
  daily: Record<string, { score: number; emojis: string }>;
}

function loadStore(): Store {
  const base: Store = { best: 0, bestDaily: 0, games: 0, daily: {} };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return { ...base, ...JSON.parse(raw) };
  } catch {
    /* private mode or blocked storage: play without saving */
  }
  return base;
}

function saveStore(s: Store): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

interface RoundResult {
  points: number;
  emoji: string;
}

export class CallIt {
  private stage: Stage;
  private store = loadStore();
  private phase: Phase = "menu";
  private daily = true;
  private dayKey = dayKey();
  private rounds: RoundSpec[] = [];
  private answers: RoundAnswer[] = [];
  private results: RoundResult[] = [];
  private idx = 0;

  private sim: Pendulum | null = null;
  private ghosts: Pendulum[] = [];
  private trail = new Trail(360);
  private pos = new Float64Array(6);
  private gpos = new Float64Array(6);
  private startPos = new Float64Array(6);
  private phaseStart = 0;
  private acc = 0;
  private last = 0;
  private revealSpeed = 1;
  private guess: [number, number] | null = null;
  private choice: string | null = null;
  private flashedFlip = false;
  private active = false;
  private raf = 0;
  private menuSim: Pendulum;
  private menuTrail = new Trail(500);

  constructor() {
    this.stage = new Stage($("game-canvas"));
    this.menuSim = new Pendulum({ n: 2, masses: [1, 1], lengths: [1, 1], g: 9.81, damping: 0 }, [2.3, 2.9]);
    this.wireCanvas();
    window.addEventListener("keydown", (e) => this.onKey(e));
    this.showMenu();
  }

  private get spec(): RoundSpec {
    return this.rounds[this.idx];
  }

  private get reach(): number {
    return this.spec.params.lengths.reduce((a, b) => a + b, 0);
  }

  // ---------------- flow ----------------

  private showMenu(): void {
    this.phase = "menu";
    $("g-top").hidden = true;
    $("g-clock").hidden = true;
    const key = this.dayKey;
    const num = dailyNumber(key);
    const done = this.store.daily[key];
    const best = this.store.best;
    $("g-dock").innerHTML = `
      <div class="card menu-card">
        <div class="eyebrow">Daily #${num}</div>
        <h1>Call It</h1>
        <p class="lead">Watch the pendulum for one second. Then call where it goes.</p>
        <ul class="rules">
          <li><span>5</span> rounds, each a little harder</li>
          <li><span>⏱</span> later rounds look further ahead, then a triple pendulum</li>
          <li><span>🦋</span> a millionth of a nudge can change everything</li>
        </ul>
        ${
          done
            ? `<div class="done-row"><div><div class="muted">Today</div><div class="big">${done.score}<small>/500</small></div></div><div class="emoji-row">${done.emojis}</div></div>
               <div class="btn-row"><button class="btn primary" data-act="practice">Practice round</button><button class="btn" data-act="share-daily">Share today</button></div>`
            : `<div class="btn-row"><button class="btn primary" data-act="daily">Play today's 5</button><button class="btn" data-act="practice">Practice</button></div>`
        }
        <div class="foot">${best > 0 ? `Best score <b>${best}</b>` : "Everyone gets the same daily puzzle."}</div>
      </div>`;
    this.bindDock();
  }

  private startGame(daily: boolean): void {
    audio.unlock();
    this.daily = daily;
    this.dayKey = dayKey();
    const seed = daily ? dailySeed(this.dayKey) : (Math.random() * 2 ** 32) >>> 0;
    this.rounds = generateRounds(seed);
    this.answers = this.rounds.map(solveRound);
    this.results = [];
    this.idx = 0;
    $("g-top").hidden = false;
    this.startRound();
  }

  private startRound(): void {
    const spec = this.spec;
    this.sim = new Pendulum(spec.params, spec.thetas);
    this.sim.positions(this.startPos);
    this.ghosts = [];
    this.trail.clear();
    this.guess = null;
    this.choice = null;
    this.flashedFlip = false;
    this.setPhase("watch");
    this.renderPips();
    $("g-clock").hidden = false;
    $("g-dock").innerHTML = `
      <div class="card slim">
        <div class="eyebrow">Round ${this.idx + 1} of ${ROUND_COUNT} · ${spec.label}</div>
        <p class="lead">${spec.n === 3 ? "A <b>triple</b> pendulum. " : ""}Watch closely&hellip;</p>
      </div>`;
  }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.phaseStart = performance.now();
    this.acc = 0;
  }

  private askQuestion(): void {
    this.setPhase("question");
    audio.tick();
    const spec = this.spec;
    const T = spec.horizon.toFixed(1);
    let body = "";
    if (spec.kind === "side") {
      body = `<p class="q">At <b>${T} s</b>, will the tip be <b>left</b> or <b>right</b> of the pin?</p>
        <div class="btn-row two"><button class="btn choice" data-act="left">&larr; Left</button><button class="btn choice" data-act="right">Right &rarr;</button></div>`;
    } else if (spec.kind === "flip") {
      body = `<p class="q">Will the bottom arm swing <b>over the top</b> of its joint before <b>${T} s</b>?</p>
        <div class="btn-row two"><button class="btn choice" data-act="yes">Yes, it flips</button><button class="btn choice" data-act="no">No flip</button></div>`;
    } else {
      body = `<p class="q">Tap where the tip will be at <b>${T} s</b>.</p>
        <div class="btn-row"><button class="btn primary" data-act="lock" disabled>Lock it in</button></div>`;
    }
    $("g-dock").innerHTML = `
      <div class="card">
        <div class="eyebrow">Round ${this.idx + 1} of ${ROUND_COUNT} · ${spec.label}</div>
        ${body}
        <button class="link-btn" data-act="replay">Watch again</button>
      </div>`;
    this.bindDock();
  }

  private replayPreview(): void {
    if (!this.sim) return;
    this.sim = new Pendulum(this.spec.params, this.spec.thetas);
    this.trail.clear();
    const keepGuess = this.guess;
    const keepPhaseHtml = $("g-dock").innerHTML;
    this.setPhase("preview");
    this.onPreviewDone = () => {
      this.guess = keepGuess;
      this.setPhase("question");
      $("g-dock").innerHTML = keepPhaseHtml;
      this.bindDock();
      if (this.spec.kind === "click") this.syncLock();
    };
  }

  private onPreviewDone: (() => void) | null = null;

  private commit(choice: string | null): void {
    if (this.phase !== "question") return;
    if (this.spec.kind === "click" && !this.guess) return;
    this.choice = choice;
    audio.whoosh();
    // Ghosts: near-identical twins of the current state, nudged a millionth of a radian.
    const sim = this.sim!;
    this.ghosts = [];
    for (let k = 1; k <= GHOSTS; k++) {
      const g = sim.clone();
      g.state[0] += (k - GHOSTS / 2 - 0.5) * GHOST_EPS;
      this.ghosts.push(g);
    }
    const remaining = this.spec.horizon - sim.time;
    this.revealSpeed = Math.max(1, remaining / MAX_REVEAL_SECONDS);
    this.setPhase("reveal");
    $("g-dock").innerHTML = `<div class="card slim"><p class="lead">${this.lockedText()}</p></div>`;
  }

  private lockedText(): string {
    const s = this.spec;
    if (s.kind === "click") return "Locked in. Let's see&hellip;";
    const c = this.choice;
    const label = c === "left" ? "Left" : c === "right" ? "Right" : c === "yes" ? "It flips" : "No flip";
    return `You called <b>${label}</b>. Let's see&hellip;`;
  }

  private finishReveal(): void {
    const spec = this.spec;
    const ans = this.answers[this.idx];
    // The live sim must match the precomputed answer exactly (same start, same step count).
    const tip = this.sim!.tip();
    let points = 0;
    let headline = "";
    let detail = "";
    if (spec.kind === "side") {
      const ok = this.choice === ans.side;
      points = ok ? 100 : 0;
      headline = ok ? "Called it!" : "Nope.";
      detail = `It ended up on the <b>${ans.side}</b>.`;
    } else if (spec.kind === "flip") {
      const ok = (this.choice === "yes") === ans.flipped;
      points = ok ? 100 : 0;
      headline = ok ? "Called it!" : "Nope.";
      detail = ans.flipped ? `It flipped at <b>${ans.flipTime!.toFixed(1)} s</b>.` : "It never went over the top.";
    } else {
      const d = Math.hypot(this.guess![0] - tip[0], this.guess![1] - tip[1]);
      points = clickPoints(spec, d);
      headline = points >= 90 ? "Bullseye!" : points >= 50 ? "Close!" : points > 0 ? "In the neighbourhood." : "Way off.";
      detail = `Off by <b>${d.toFixed(1)} m</b>. (The whole pendulum is ${this.reach.toFixed(1)} m long.)`;
    }
    if (points >= 50) audio.correct();
    else audio.wrong();
    this.results.push({ points, emoji: emojiFor(points) });
    this.renderPips();

    // How chaotic was it? Compare the ghost twins with the real run.
    let spread = 0;
    for (const g of this.ghosts) {
      const [x, y] = g.tip();
      spread = Math.max(spread, Math.hypot(x - tip[0], y - tip[1]));
    }
    const frac = spread / this.reach;
    const ghostLine =
      frac < 0.03
        ? points >= 50
          ? "The ghost twins (started a millionth of a radian off) all landed together. This one was predictable, and you read it."
          : "The ghost twins (started a millionth of a radian off) all landed together. This one was predictable, so chaos can't take the blame!"
        : frac < 0.35
          ? "The ghost twins (started a millionth of a radian off) began drifting apart. Chaos is creeping in."
          : "Even the ghost twins (started a millionth of a radian off) scattered. Nobody could have called this one for sure.";

    this.setPhase("result");
    const last = this.idx === ROUND_COUNT - 1;
    $("g-dock").innerHTML = `
      <div class="card">
        <div class="result-head ${points >= 50 ? "good" : "bad"}"><span>${headline}</span><span class="pts">+${points}</span></div>
        <p class="detail">${detail}</p>
        <p class="ghost-line">${ghostLine}</p>
        <div class="btn-row"><button class="btn primary" data-act="next">${last ? "See results" : "Next round"}</button></div>
      </div>`;
    this.bindDock();
  }

  private showSummary(): void {
    this.setPhase("summary");
    $("g-clock").hidden = true;
    const score = this.results.reduce((a, r) => a + r.points, 0);
    const emojis = this.results.map((r) => r.emoji).join("");
    const s = this.store;
    const newBest = score > s.best;
    s.games++;
    s.best = Math.max(s.best, score);
    if (this.daily && !s.daily[this.dayKey]) {
      s.daily[this.dayKey] = { score, emojis };
      s.bestDaily = Math.max(s.bestDaily, score);
    }
    saveStore(s);
    const verdict =
      score >= 450 ? "Fortune teller." : score >= 350 ? "Sharp eyes." : score >= 200 ? "Not bad against chaos." : "Chaos wins this time.";
    $("g-dock").innerHTML = `
      <div class="card summary-card">
        <div class="eyebrow">${this.daily ? `Daily #${dailyNumber(this.dayKey)}` : "Practice"}</div>
        <div class="big">${score}<small>/500</small></div>
        <div class="emoji-row">${emojis}</div>
        <p class="lead">${verdict}${newBest ? ' <span class="new-best">New best!</span>' : ""}</p>
        <p class="explain"><b>The butterfly effect:</b> the rules are exact, but a nudge too small to see keeps growing until the future can't be called. It's why weather forecasts run out after about two weeks.</p>
        <div class="btn-row">
          <button class="btn primary" data-act="share">Share</button>
          <button class="btn" data-act="practice">Practice</button>
          <button class="btn" data-act="sandbox">Try the sandbox</button>
        </div>
        <button class="link-btn" data-act="menu">Back to menu</button>
      </div>`;
    this.bindDock();
  }

  private shareText(score: number, emojis: string, daily: boolean): string {
    const url = location.origin + location.pathname;
    const head = daily ? `Call It #${dailyNumber(this.dayKey)}: ${score}/500` : `Call It (practice): ${score}/500`;
    return `${head}\n${emojis}\nCan you predict chaos? ${url}#callit`;
  }

  private async share(text: string, btn: HTMLElement): Promise<void> {
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied!";
    } catch {
      // Clipboard blocked: show the text so it can be copied by hand.
      const card = btn.closest(".card");
      if (card && !card.querySelector(".share-box")) {
        const ta = document.createElement("textarea");
        ta.className = "share-box";
        ta.readOnly = true;
        ta.value = text;
        card.appendChild(ta);
        ta.select();
      }
      btn.textContent = "Copy below";
    }
    setTimeout(() => (btn.textContent = "Share"), 1600);
  }

  private bindDock(): void {
    $("g-dock")
      .querySelectorAll<HTMLButtonElement>("[data-act]")
      .forEach((b) => b.addEventListener("click", () => this.act(b.dataset.act!, b)));
  }

  private act(a: string, btn: HTMLElement): void {
    audio.unlock();
    audio.click();
    switch (a) {
      case "daily":
        return this.startGame(true);
      case "practice":
        return this.startGame(false);
      case "left":
      case "right":
      case "yes":
      case "no":
        return this.commit(a);
      case "lock":
        return this.commit(null);
      case "replay":
        return this.replayPreview();
      case "next":
        // Keep idx on the last round for the summary so the scene still has a spec to draw.
        if (this.idx + 1 >= ROUND_COUNT) this.showSummary();
        else {
          this.idx++;
          this.startRound();
        }
        return;
      case "share": {
        const score = this.results.reduce((x, r) => x + r.points, 0);
        void this.share(this.shareText(score, this.results.map((r) => r.emoji).join(""), this.daily), btn);
        return;
      }
      case "share-daily": {
        const d = this.store.daily[this.dayKey];
        if (d) void this.share(this.shareText(d.score, d.emojis, true), btn);
        return;
      }
      case "sandbox":
        location.hash = "#sandbox";
        return;
      case "menu":
        this.showMenu();
        return;
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.active || this.phase !== "question") return;
    const k = this.spec.kind;
    if (k === "side" && e.key === "ArrowLeft") this.commit("left");
    else if (k === "side" && e.key === "ArrowRight") this.commit("right");
    else if (k === "flip" && (e.key === "y" || e.key === "Y")) this.commit("yes");
    else if (k === "flip" && (e.key === "n" || e.key === "N")) this.commit("no");
    else if (k === "click" && e.key === "Enter") this.commit(null);
  }

  private wireCanvas(): void {
    const c = this.stage.canvas;
    c.addEventListener("pointerdown", (e) => {
      if (this.phase !== "question" || this.spec.kind !== "click") return;
      audio.unlock();
      const r = c.getBoundingClientRect();
      let x = this.stage.wx(e.clientX - r.left);
      let y = this.stage.wy(e.clientY - r.top);
      // Clamp to the reachable disc: the tip can never be further than the total length.
      const d = Math.hypot(x, y);
      if (d > this.reach) {
        x *= this.reach / d;
        y *= this.reach / d;
      }
      this.guess = [x, y];
      audio.tick();
      this.syncLock();
    });
  }

  private syncLock(): void {
    const b = $("g-dock").querySelector<HTMLButtonElement>('[data-act="lock"]');
    if (b) b.disabled = !this.guess;
  }

  private renderPips(): void {
    let html = "";
    for (let i = 0; i < ROUND_COUNT; i++) {
      const r = this.results[i];
      const cls = r ? "done" : i === this.idx ? "now" : "";
      html += `<span class="pip ${cls}">${r ? r.emoji : i + 1}</span>`;
    }
    $("g-pips").innerHTML = html;
    $("g-score").textContent = String(this.results.reduce((a, r) => a + r.points, 0));
  }

  private flash(text: string): void {
    const f = $("g-flash");
    f.textContent = text;
    f.classList.remove("show");
    void f.offsetWidth;
    f.classList.add("show");
  }

  // ---------------- loop ----------------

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

  /** Advance a sim toward `target` seconds using whole fixed steps only. */
  private advance(sim: Pendulum, seconds: number, target: number, ghosts = false): void {
    this.acc += seconds;
    let steps = Math.floor(this.acc / DT);
    this.acc -= steps * DT;
    const left = Math.round(target / DT) - sim.steps;
    if (steps > left) steps = left;
    for (let s = 0; s < steps; s++) {
      sim.step();
      if (s % 3 === 2) {
        const [x, y] = sim.tip();
        this.trail.push(x, y);
      }
    }
    if (ghosts) for (const g of this.ghosts) g.stepN(steps);
  }

  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const stage = this.stage;
    stage.resize();
    const dock = $("g-dock");
    const dockH = dock.getBoundingClientRect().height;
    const top = this.phase === "menu" ? 20 : 64;
    const bottom = dockH + 28;
    const availH = Math.max(120, stage.h - top - bottom);
    const radius = Math.max(50, Math.min(stage.w * 0.44, availH * 0.47));

    stage.begin();

    if (this.phase === "menu") {
      // Attract loop: a lone chaotic pendulum swinging behind the menu card.
      stage.frame(stage.w / 2, top + availH / 2, 2, radius);
      this.menuSim.stepN(Math.min(60, Math.round(dt / DT)));
      const [x, y] = this.menuSim.tip();
      this.menuTrail.push(x, y);
      this.menuTrail.draw(stage, "225,29,72", 2, 0.35, 8);
      this.menuSim.positions(this.pos);
      drawPendulum(stage, this.pos, 2, [1, 1], { rod: "rgba(242,233,238,0.25)", rodWidth: 2.5, bob: "rgba(225,29,72,0.5)" });
      return;
    }

    const spec = this.spec;
    const sim = this.sim!;
    const reach = this.reach;
    stage.frame(stage.w / 2, top + availH / 2, reach, radius);
    const elapsed = (now - this.phaseStart) / 1000;

    if (this.phase === "watch" && elapsed > 1.1) this.setPhase("preview");
    if (this.phase === "preview") {
      this.advance(sim, dt, spec.preview);
      if (sim.steps >= Math.round(spec.preview / DT)) {
        if (this.onPreviewDone) {
          const f = this.onPreviewDone;
          this.onPreviewDone = null;
          f();
        } else this.askQuestion();
      }
    }
    if (this.phase === "reveal") {
      this.advance(sim, dt * this.revealSpeed, spec.horizon, true);
      if (spec.kind === "flip" && !this.flashedFlip && Math.abs(sim.state[spec.n - 1]) > Math.PI) {
        this.flashedFlip = true;
        this.flash("FLIP!");
      }
      if (sim.steps >= Math.round(spec.horizon / DT)) this.finishReveal();
    }

    // ---- scene ----
    const showCenter = spec.kind === "side" && this.phase !== "watch" && this.phase !== "preview";
    if (showCenter) {
      const ctx = stage.ctx;
      const h = reach * stage.scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(stage.ox, stage.oy, h, 0, Math.PI * 2);
      ctx.clip();
      const gl = ctx.createLinearGradient(stage.ox - h, 0, stage.ox, 0);
      gl.addColorStop(0, "rgba(96,165,250,0)");
      gl.addColorStop(1, "rgba(96,165,250,0.07)");
      ctx.fillStyle = gl;
      ctx.fillRect(stage.ox - h, stage.oy - h, h, 2 * h);
      const gr = ctx.createLinearGradient(stage.ox, 0, stage.ox + h, 0);
      gr.addColorStop(0, "rgba(251,146,60,0.07)");
      gr.addColorStop(1, "rgba(251,146,60,0)");
      ctx.fillStyle = gr;
      ctx.fillRect(stage.ox, stage.oy - h, h, 2 * h);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(stage.ox, stage.oy - h - 10);
      ctx.lineTo(stage.ox, stage.oy + h + 10);
      ctx.stroke();
      ctx.restore();
      ctx.font = "600 13px var(--font, system-ui)";
      ctx.fillStyle = "rgba(147,197,253,0.7)";
      ctx.textAlign = "center";
      ctx.fillText("LEFT", stage.ox - h * 0.6, stage.oy - h + 18);
      ctx.fillStyle = "rgba(253,186,116,0.7)";
      ctx.fillText("RIGHT", stage.ox + h * 0.6, stage.oy - h + 18);
    }
    stage.reachRing(reach, spec.kind === "click" && this.phase === "question" ? 0.2 : 0.08);

    // Freeze frame: a faint copy of the starting pose so players remember where it began.
    if (this.phase !== "watch") {
      drawPendulum(stage, this.startPos, spec.n, spec.params.masses, { rod: "rgba(255,255,255,0.07)", rodWidth: 2, bob: "rgba(255,255,255,0.08)" });
    }

    this.trail.draw(stage, "225,29,72", 2.4, 0.85, 8);

    if (this.phase === "reveal" || this.phase === "result") {
      for (const g of this.ghosts) {
        g.positions(this.gpos);
        drawPendulum(stage, this.gpos, spec.n, spec.params.masses, {
          rod: "rgba(200,220,255,0.12)",
          rodWidth: 1.2,
          bob: "rgba(200,220,255,0.35)",
          bobScale: 0.5,
        });
      }
    }

    sim.positions(this.pos);
    drawPendulum(stage, this.pos, spec.n, spec.params.masses, {
      rod: "rgba(242,233,238,0.92)",
      rodWidth: 3,
      bob: "#e11d48",
      glow: "rgba(225,29,72,0.35)",
    });
    stage.pin();

    // Guess marker and answer marker.
    if (this.guess) {
      const gx = stage.sx(this.guess[0]);
      const gy = stage.sy(this.guess[1]);
      const ctx = stage.ctx;
      if (this.phase === "result") {
        const tip = sim.tip();
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.5)";
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(stage.sx(tip[0]), stage.sy(tip[1]));
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(gx, gy, 11, 0, Math.PI * 2);
      ctx.moveTo(gx - 17, gy);
      ctx.lineTo(gx - 6, gy);
      ctx.moveTo(gx + 6, gy);
      ctx.lineTo(gx + 17, gy);
      ctx.moveTo(gx, gy - 17);
      ctx.lineTo(gx, gy - 6);
      ctx.moveTo(gx, gy + 6);
      ctx.lineTo(gx, gy + 17);
      ctx.stroke();
    }
    if (this.phase === "result") {
      const tip = sim.tip();
      const tx = stage.sx(tip[0]);
      const ty = stage.sy(tip[1]);
      const pulse = 18 + 6 * Math.sin(now / 180);
      const ctx = stage.ctx;
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx, ty, pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Clock
    const clock = $("g-clock");
    const t = sim.time;
    const T = spec.horizon;
    if (this.phase === "watch") clock.innerHTML = `<span class="lbl">ready</span>`;
    else if (this.phase === "preview") clock.innerHTML = `<span class="lbl">watching</span> ${t.toFixed(2)} s`;
    else if (this.phase === "question") clock.innerHTML = `<span class="lbl">paused at</span> ${t.toFixed(2)} s <span class="lbl">· question at</span> ${T.toFixed(1)} s`;
    else clock.innerHTML = `${t.toFixed(2)} <span class="lbl">/ ${T.toFixed(1)} s</span>`;
  }
}
