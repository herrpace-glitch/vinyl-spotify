import type { PlaybackState, VinylRecord, Side } from '../types';
import { normalizeTitle } from '../record/match';

export interface PlayerApi {
  playUris(uris: string[], deviceId: string): Promise<void>;
  pause(): Promise<void>;
  setShuffle(on: boolean, deviceId: string): Promise<void>;
  setRepeat(mode: 'off', deviceId: string): Promise<void>;
  getPlaybackState(): Promise<PlaybackState | null>;
}

export type PlayerStatus = 'idle' | 'playing' | 'paused' | 'sideEnded' | 'recordEnded' | 'error';

export interface PlayerSnapshot {
  status: PlayerStatus;
  sideIndex: number;
  currentUri: string | null;
  message?: string;
}

interface Options {
  pollMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const END_PROGRESS_MS = 1500;
const START_GRACE_POLLS = 10; // ~25 s fremde Wiedergabe, bis wir melden, dass die Seite nicht startet
const START_MAX_POLLS = 24;   // ~60 s insgesamt warten, auch wenn der Lautsprecher langsam aufwacht
const MAX_POLL_ERRORS = 3;

/**
 * Spielt eine Platte Seite für Seite über Spotify Connect.
 * flip() ist die eine Umdreh-Aktion – auch für ein späteres physisches Gerät.
 */
export class SidePlayer {
  private record: VinylRecord | null = null;
  private deviceId = '';
  private snap: PlayerSnapshot = { status: 'idle', sideIndex: 0, currentUri: null };
  private listeners = new Set<(s: PlayerSnapshot) => void>();
  private timer: unknown = null;
  private generation = 0;

  // Beobachtungen der laufenden Seite
  private sawSideTrack = false;
  private sawLastTrack = false;
  private pollsSinceStart = 0;
  private foreignPlayingPolls = 0;
  private pollErrors = 0;

  private readonly pollMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;

  constructor(private api: PlayerApi, opts: Options = {}) {
    this.pollMs = opts.pollMs ?? 2500;
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as number));
  }

  onChange(cb: (s: PlayerSnapshot) => void): () => void {
    this.listeners.add(cb);
    cb(this.snap);
    return () => this.listeners.delete(cb);
  }

  get snapshot(): PlayerSnapshot { return this.snap; }

  load(record: VinylRecord, deviceId: string): void {
    this.stop();
    this.record = record;
    this.deviceId = deviceId;
    this.emit({ status: 'idle', sideIndex: 0, currentUri: null });
  }

  setDevice(deviceId: string): void { this.deviceId = deviceId; }

  async playSide(index: number): Promise<void> {
    if (!this.record) throw new Error('Keine Platte geladen');
    const side = this.record.sides[index];
    if (!side) return this.finishRecord();
    this.stop();
    const gen = this.generation;
    try {
      await this.api.setShuffle(false, this.deviceId);
      await this.api.setRepeat('off', this.deviceId);
      await this.api.playUris(side.tracks.map((t) => t.uri), this.deviceId);
    } catch (e) {
      this.emit({ status: 'error', sideIndex: index, currentUri: null, message: errorText(e) });
      return;
    }
    if (gen !== this.generation) return;
    this.sawSideTrack = false;
    this.sawLastTrack = false;
    this.pollsSinceStart = 0;
    this.foreignPlayingPolls = 0;
    this.pollErrors = 0;
    this.emit({ status: 'playing', sideIndex: index, currentUri: null });
    this.schedule();
  }

  /**
   * Übernimmt eine Seite, die in Spotify schon läuft (z. B. das Album läuft bereits), ohne neu zu starten.
   * Spielt Spotify danach in die nächste Seite weiter, hält die App dort an.
   */
  async attach(index: number, currentUri: string): Promise<void> {
    if (!this.record?.sides[index]) throw new Error('Seite nicht gefunden');
    this.stop();
    const gen = this.generation;
    try {
      await this.api.setShuffle(false, this.deviceId);
      await this.api.setRepeat('off', this.deviceId);
    } catch (e) {
      this.emit({ status: 'error', sideIndex: index, currentUri, message: errorText(e) });
      return;
    }
    if (gen !== this.generation) return;
    const uris = this.record.sides[index].tracks.map((t) => t.uri);
    this.sawSideTrack = true;
    this.sawLastTrack = currentUri === uris[uris.length - 1];
    this.pollsSinceStart = 0;
    this.foreignPlayingPolls = 0;
    this.pollErrors = 0;
    this.emit({ status: 'playing', sideIndex: index, currentUri });
    this.schedule();
  }

  /** Umdrehen: nächste Seite auflegen. */
  async flip(): Promise<void> {
    if (!this.record) return;
    const next = this.snap.sideIndex + 1;
    if (next >= this.record.sides.length) return this.finishRecord();
    await this.playSide(next);
  }

  stop(): void {
    this.generation++;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  private finishRecord() {
    this.stop();
    this.emit({ ...this.snap, status: 'recordEnded' });
  }

  private emit(s: PlayerSnapshot) {
    this.snap = s;
    for (const l of this.listeners) l(s);
  }

  private schedule() {
    const gen = this.generation;
    this.timer = this.setTimer(() => { void this.poll(gen); }, this.pollMs);
  }

  private async poll(gen: number) {
    if (gen !== this.generation || !this.record) return;
    let state: PlaybackState | null;
    try {
      state = await this.api.getPlaybackState();
      this.pollErrors = 0;
    } catch (e) {
      if (++this.pollErrors >= MAX_POLL_ERRORS) {
        this.emit({ ...this.snap, status: 'error', message: errorText(e) });
        return;
      }
      return this.schedule();
    }
    if (gen !== this.generation) return;
    this.pollsSinceStart++;

    const side = this.record.sides[this.snap.sideIndex];
    const uris = side.tracks.map((t) => t.uri);
    const lastUri = uris[uris.length - 1];
    const uri = resolveUri(side, state);
    const inSide = uri !== null && uris.includes(uri);

    if (inSide && state!.isPlaying) this.sawSideTrack = true;
    if (uri === lastUri && state!.isPlaying) this.sawLastTrack = true;

    // Fremder Titel nach Seitenstart (z. B. Autoplay) → anhalten.
    if (uri !== null && !inSide) {
      if (this.sawSideTrack) {
        await this.api.pause().catch(() => {});
        return this.endSide(null);
      }
      if (state!.isPlaying) this.foreignPlayingPolls++;
      if (this.foreignPlayingPolls >= START_GRACE_POLLS || this.pollsSinceStart >= START_MAX_POLLS) {
        this.emit({ ...this.snap, status: 'error', message: 'Die Seite ist nicht gestartet. Läuft Spotify auf dem gewählten Gerät?' });
        return;
      }
      return this.schedule();
    }

    const stoppedAtStart = state !== null && !state.isPlaying && state.progressMs < END_PROGRESS_MS;
    if (this.sawLastTrack && (state === null || stoppedAtStart)) return this.endSide(uri);
    if (uri === lastUri && stoppedAtStart && this.sawSideTrack) return this.endSide(uri);

    if (state === null) {
      this.emit({ ...this.snap, status: 'paused', message: 'Kein aktives Spotify-Gerät.' });
    } else {
      this.emit({ ...this.snap, status: state.isPlaying ? 'playing' : 'paused', currentUri: uri, message: undefined });
    }
    this.schedule();
  }

  private endSide(uri: string | null) {
    this.stop();
    const isLast = this.record ? this.snap.sideIndex >= this.record.sides.length - 1 : true;
    this.emit({ ...this.snap, status: isLast ? 'recordEnded' : 'sideEnded', currentUri: uri, message: undefined });
  }
}

function errorText(e: unknown): string {
  const reason = (e as { reason?: string })?.reason;
  if (reason === 'NO_ACTIVE_DEVICE') return 'Kein aktives Spotify-Gerät. Öffne Spotify auf einem Gerät.';
  if (reason === 'PREMIUM_REQUIRED') return 'Dafür braucht Spotify ein Premium-Konto.';
  if ((e as { status?: number })?.status === 429) return 'Spotify bremst gerade zu viele Anfragen dieser App. Bitte ein, zwei Minuten warten.';
  return e instanceof Error ? e.message : String(e);
}

/**
 * URI des laufenden Titels aus Sicht der Seite. Meldet Spotify eine andere ID (z. B. Länderversion),
 * zählt ein Titel der Seite mit gleichem Namen und fast gleicher Länge.
 */
function resolveUri(side: Side, state: PlaybackState | null): string | null {
  const uri = state?.itemUri ?? null;
  if (!uri || side.tracks.some((t) => t.uri === uri)) return uri;
  const name = state?.itemName ? normalizeTitle(state.itemName) : '';
  if (!name) return uri;
  const match = side.tracks.find((t) => normalizeTitle(t.name) === name
    && (state?.itemDurationMs == null || Math.abs(t.durationMs - state.itemDurationMs) < 3000));
  return match ? match.uri : uri;
}
