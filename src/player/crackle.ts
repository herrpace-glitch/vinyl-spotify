// Needle crackle when a side starts: made up on the spot (hiss + random pops + the thud of the needle),
// played on this device while Spotify gets going, then faded out under the first notes.

const KEY = 'vs.crackle';
/** How long the needle runs in the lead-in groove before Spotify gets the play command. */
export const LEAD_IN_MS = 1800;
/** Fade-out once the play command went through (Spotify needs a moment to sound). */
const FADE_DELAY_MS = 500;
const FADE_MS = 1400;
const LENGTH_S = 6;

export const crackleOn = () => localStorage.getItem(KEY) === 'on';
export function setCrackle(on: boolean): void { localStorage.setItem(KEY, on ? 'on' : 'off'); }

/** Small seeded random, so tests are repeatable. */
export function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

/** Mono samples: soft filtered hiss, a pop now and then, the needle's thud at the start. */
export function crackleSamples(seconds: number, rate: number, rand: () => number = Math.random): Float32Array {
  const n = Math.floor(seconds * rate);
  const out = new Float32Array(n);
  // Hiss: white noise through a gentle low-pass, very quiet.
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += 0.35 * ((rand() * 2 - 1) - lp);
    out[i] = lp * 0.025;
  }
  // Pops: short clicks that die away fast, a few per second, mostly small, sometimes bigger.
  const popsPerSecond = 7;
  let t = 0;
  while (true) {
    t += -Math.log(1 - rand()) / popsPerSecond;
    const at = Math.floor(t * rate);
    if (at >= n) break;
    const size = 0.08 + 0.5 * rand() ** 4;
    const len = Math.floor(rate * (0.001 + 0.003 * rand()));
    const sign = rand() < 0.5 ? -1 : 1;
    for (let k = 0; k < len && at + k < n; k++) out[at + k] += sign * size * Math.exp(-k / (len / 4)) * (k % 2 ? -0.6 : 1);
  }
  // The needle going down: a low, soft thud in the first 60 ms.
  const thud = Math.floor(rate * 0.06);
  for (let i = 0; i < thud && i < n; i++) out[i] += 0.35 * Math.sin((2 * Math.PI * 55 * i) / rate) * (1 - i / thud) ** 2;
  for (let i = 0; i < n; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
  return out;
}

let ctx: AudioContext | null = null;
/** Overall level of the crackle on top of the generated samples. */
const LEVEL = 1.8;

function context(): AudioContext {
  if (!ctx) {
    // iPhone: count as media playback, so the mute switch doesn't silence it.
    try { (navigator as any).audioSession && ((navigator as any).audioSession.type = 'playback'); } catch { /* older Safari */ }
    const AC = window.AudioContext ?? (window as any).webkitAudioContext;
    ctx = new AC();
  }
  return ctx!;
}

/**
 * Browsers only allow sound right after a tap. The record starts later (after loading the tracks),
 * so the sound gets unlocked at the first tap or key press anywhere in the app.
 */
export function unlockAudioOnFirstTap(): void {
  const unlock = () => {
    if (!crackleOn()) return;
    try {
      const c = context();
      void c.resume();
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, c.sampleRate); // a moment of silence wakes the speaker
      src.connect(c.destination);
      src.start();
    } catch { /* no sound here */ }
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown'] as const) document.addEventListener(ev, unlock, { capture: true, passive: true });
}

/** Plays the crackle once, a few seconds, for the test button in Settings. */
export function crackleSample(): void {
  try { start()?.(2600, 900); } catch { /* no sound here */ }
}

/** Starts the crackle; returns a function that fades it out. */
function start(): ((afterMs?: number, fadeMs?: number) => void) | null {
  const c = context();
  if (c.state !== 'running') void c.resume();
  const buf = c.createBuffer(1, Math.floor(LENGTH_S * c.sampleRate), c.sampleRate);
  buf.getChannelData(0).set(crackleSamples(LENGTH_S, c.sampleRate));
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, c.currentTime);
  gain.gain.exponentialRampToValueAtTime(LEVEL, c.currentTime + 0.05);
  src.connect(gain).connect(c.destination);
  src.start();
  return (afterMs = 0, fadeMs = 300) => {
    const at = c.currentTime + afterMs / 1000;
    gain.gain.setValueAtTime(LEVEL, at);
    gain.gain.linearRampToValueAtTime(0, at + fadeMs / 1000);
    src.stop(at + fadeMs / 1000 + 0.05);
  };
}

/**
 * Plays the crackle (if switched on), waits the lead-in, then runs `play` (the Spotify play command)
 * and fades the crackle out under the first notes. Must be called from a tap (browsers need that for sound).
 */
export async function withNeedleDrop(play: () => Promise<void>): Promise<void> {
  if (!crackleOn()) return play();
  let stop: (afterMs?: number, fadeMs?: number) => void = () => {};
  try {
    stop = start() ?? stop;
  } catch {
    return play(); // no sound here: just play
  }
  await new Promise((r) => setTimeout(r, LEAD_IN_MS));
  try {
    await play();
    stop(FADE_DELAY_MS, FADE_MS);
  } catch (e) {
    stop(0, 200);
    throw e;
  }
}
