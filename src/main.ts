import "./style.css";
import { Sandbox } from "./sandbox";
import { CallIt } from "./callit";
import { audio } from "./audio";

const sandbox = new Sandbox();
const game = new CallIt();

type View = "sandbox" | "callit";

function route(): void {
  const view: View = location.hash === "#callit" ? "callit" : "sandbox";
  for (const v of ["sandbox", "callit"] as View[]) {
    const el = document.getElementById(`view-${v}`)!;
    el.hidden = v !== view;
    document.getElementById(`tab-${v}`)!.classList.toggle("on", v === view);
    document.getElementById(`tab-${v}`)!.setAttribute("aria-selected", String(v === view));
  }
  if (view === "sandbox") {
    game.deactivate();
    sandbox.activate();
  } else {
    sandbox.deactivate();
    game.activate();
  }
}

document.querySelectorAll<HTMLButtonElement>(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    audio.unlock();
    audio.click();
    location.hash = `#${b.dataset.view}`;
  }),
);
window.addEventListener("hashchange", route);
route();

// Pause rendering when the tab is hidden; the physics clock clamps on return anyway.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    sandbox.deactivate();
    game.deactivate();
  } else route();
});

const sfx = document.getElementById("btn-sfx")!;
const music = document.getElementById("btn-music")!;
const syncAudio = () => {
  sfx.setAttribute("aria-pressed", String(audio.prefs.sfx));
  music.setAttribute("aria-pressed", String(audio.prefs.music));
};
sfx.addEventListener("click", () => {
  audio.unlock();
  audio.setSfx(!audio.prefs.sfx);
  audio.click();
  syncAudio();
});
music.addEventListener("click", () => {
  audio.setMusic(!audio.prefs.music);
  syncAudio();
});
syncAudio();
// Browsers only allow audio after a gesture; resume music then if it was left on.
window.addEventListener("pointerdown", () => audio.unlock(), { once: true });
