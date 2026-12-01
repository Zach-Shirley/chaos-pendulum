# Chaos Pendulum

**Live:** https://chaos-pendulum.vercel.app

**Status:** Playable, v1.0.1 (2026-12-01). Sandbox and the daily Call It game are complete; only tested in desktop Chromium so far.

A browser toy about chaos, built around double and triple pendulums, with a small prediction game on top.

- **Sandbox.** Drag any bob to set the start, let go, and watch. Sliders for each bob's mass and arm length, gravity (with Moon/Mars/Earth/Jupiter presets), air friction and speed. Trails on or off.
- **Butterfly mode.** Up to 100 copies of the same pendulum, each started 0.000001 radians from the next, each in its own colour. They swing as one for a while, then split apart. A meter shows the spread and the caption reports when they split.
- **Call It.** Five rounds a day, the same for everyone. Watch one second of motion, then call it: is the tip left or right of the pin at time T? Does the bottom arm flip over the top? Tap where the tip will be. The answer plays out with ten faint "ghost twins" started a millionth of a radian away, so you can see whether the round was predictable or pure chaos. Rounds get harder (longer horizons, then a triple pendulum). Local best score and a shareable emoji result. There is also a random practice mode.

## How to run it

```
npm install
npm run dev          # http://127.0.0.1:5371
npm test             # physics and game tests
npm run build        # static site in dist/
npm run build:single # also writes dist/chaos-pendulum.html, one offline file
```

No backend, no network requests, no external fonts or audio files. `build:single` inlines everything into one HTML file that opens straight from disk.

## How it works

The pendulum is a chain of point masses on massless rods. The equations of motion come from the Lagrangian and are solved as a small linear system each step (Gaussian elimination, n ≤ 3), so double and triple pendulums use the same code (`src/physics.ts`). Integration is classic 4th-order Runge-Kutta with a fixed 1/600 s step. Frames only decide *how many* fixed steps to take, so a run depends on its start and step count, never on frame rate. That is what makes the daily game fair: the answer is computed once from the seed, and the reveal replays the same steps.

Air friction is a damping term that can only remove energy. With friction at 0 the sandbox shows energy drift live; it typically stays below 0.0001% of the system's energy scale.

The daily rounds come from a seeded RNG keyed on the local date. A generator rejects unfair starts: side questions whose tip ends near the centre line, and flip questions where the flip already happened during the preview.

## Verification

- **Automated (Vitest, 14 tests):** energy conservation with damping 0 (double pendulum over 30 s, triple pendulum with unequal masses and lengths over 20 s); damping never adds energy; bit-identical determinism for the same start, for unevenly chunked stepping, and for cloned states; small-angle single-pendulum period matches 2π√(l/g); copies 1e-6 apart diverge; daily rounds are reproducible per date, fair, and get harder; click scoring is generous early and strict late.
- **Manual:** played the sandbox and Call It rounds in desktop Chromium; checked bob dragging and that the offline single file opens from disk. A Haiku browser agent played the live site end to end (all sandbox controls except the copies/mass/length/speed sliders, a full daily, practice, a 375 px phone viewport). Its findings were fixed in v1.0.1: the game froze if you started Practice from the results screen, Share had no fallback when the clipboard was blocked, the phone hint overlapped the caption, and some wording was unclear.
- **Performance:** physics for the worst case (100 triple-pendulum copies) costs about 2.3 ms per frame on a desktop PC; the default (50 double copies) is about a third of that. Not measured on a real Chromebook.
- **Not tested:** real Chromebook, phones and tablets, Safari and Firefox, how the sound actually sounds on speakers, and real kids playing it.

## Known limitations

- Daily answers are computed on each device. Different browsers can round `Math.sin` slightly differently; over the game's horizons (6 s at most) that should not change an answer, but it is not proven for every browser.
- The daily date is the player's local date, so the puzzle changes at local midnight.
- The sandbox drag sets angles only; starting velocities are always zero.
- Rods are rigid and massless, and the pendulum cannot collide with itself.

## Story

Zach suggested the idea: a double pendulum, plus a guessing game about where it goes. It's built for his younger sister and cousin (11 to 13) and his social following, so the explanation is kept to a line or two and the game takes a couple of minutes.

## AI assistance and Zach's role

Built with Claude Code (Anthropic), working from Zach's brief. Zach chose the concept and the guessing-game hook, set the audience and the visual style (dark, cinematic, rounded), and the standards: accurate physics with tests, static and offline-capable, no licensed assets. The code, tests and README were written by the AI agent and checked in a browser.

## Attribution

No third-party assets. All sound and music are generated in code with the Web Audio API.

## License

All rights reserved; source is public to read.
