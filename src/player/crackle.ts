// Needle crackle when a side starts, played on this device while Spotify gets going,
// then faded out under the first notes.
// The sound is a real record: “vinyl_record_needle_static_01” by joedeshon, freesound.org/s/140295,
// CC BY 4.0 (cut to the needle drop + 30 s). If it can't load, a made-up crackle stands in.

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
/** Overall level (the recording is quiet; the made-up one is set to match). */
const LEVEL = 1.6;
/** The needle drop at the start of the recording; after it, the crackle goes on from a random spot. */
const DROP_S = 0.5;
const SEAM_S = 0.08;
const RECORDING = 'needle.mp3';

let recording: AudioBuffer | null = null;
let loading: Promise<void> | null = null;

/** Fetches and decodes the recording once (in the background). */
export function loadRecording(): Promise<void> {
  loading ??= (async () => {
    try {
      const res = await fetch(new URL(RECORDING, document.baseURI).href);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.arrayBuffer();
      const c = context();
      recording = await new Promise<AudioBuffer>((ok, fail) => c.decodeAudioData(data, ok, fail));
    } catch {
      loading = null; // try again next time; the made-up crackle plays meanwhile
    }
  })();
  return loading;
}

/** Where the crackle goes on after the needle drop: a different spot each time. */
export function continueAt(duration: number, rand: () => number = Math.random): number {
  const from = DROP_S + 1;
  const to = Math.max(from, duration - 8);
  return from + rand() * (to - from);
}

function context(): AudioContext {
  if (!ctx) {
    // iPhone: mix with other audio instead of taking it over. 'playback' would pause Spotify on this
    // phone, iOS then puts Spotify to sleep and the phone drops out of the speaker list.
    try { (navigator as any).audioSession && ((navigator as any).audioSession.type = 'ambient'); } catch { /* older Safari */ }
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
  if (crackleOn()) void loadRecording();
  const unlock = () => {
    if (!crackleOn()) return;
    try {
      const c = context();
      void loadRecording();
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
  const now = c.currentTime;
  const out = c.createGain();
  out.gain.setValueAtTime(LEVEL, now);
  out.connect(c.destination);
  const sources: AudioBufferSourceNode[] = [];
  const play = (buf: AudioBuffer, at: number, offset: number, loop: boolean, fadeIn: number, until?: number) => {
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    if (loop && buf === recording) { src.loopStart = DROP_S + 1; src.loopEnd = buf.duration - 0.2; }
    const g = c.createGain();
    g.gain.setValueAtTime(fadeIn ? 0 : 1, at);
    if (fadeIn) g.gain.linearRampToValueAtTime(1, at + fadeIn);
    if (until !== undefined) { g.gain.setValueAtTime(1, until - SEAM_S); g.gain.linearRampToValueAtTime(0, until); }
    src.connect(g).connect(out);
    src.start(at, offset);
    if (until !== undefined) src.stop(until + 0.02);
    sources.push(src);
  };
  if (recording) {
    // The real needle drop, then a seamless move to a random spot in the crackle.
    play(recording, now, 0, false, 0, now + DROP_S);
    play(recording, now + DROP_S - SEAM_S, continueAt(recording.duration), true, SEAM_S);
  } else {
    void loadRecording();
    const buf = c.createBuffer(1, Math.floor(LENGTH_S * c.sampleRate), c.sampleRate);
    buf.getChannelData(0).set(crackleSamples(LENGTH_S, c.sampleRate));
    play(buf, now, 0, true, 0.05);
  }
  return (afterMs = 0, fadeMs = 300) => {
    const at = c.currentTime + afterMs / 1000;
    out.gain.setValueAtTime(LEVEL, at);
    out.gain.linearRampToValueAtTime(0, at + fadeMs / 1000);
    for (const src of sources) { try { src.stop(at + fadeMs / 1000 + 0.05); } catch { /* already stopped */ } }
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
