import type { PlaybackState, VinylRecord, Side } from '../types';
import { findTrackUri } from '../record/findTrack';

export interface PlayerApi {
  playUris(uris: string[], deviceId: string, from?: { offsetUri?: string; positionMs?: number }): Promise<void>;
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
  /** The side's last track is in its final seconds: time to offer the flip. */
  nearEnd?: boolean;
}

interface Options {
  pollMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const END_PROGRESS_MS = 1500;
/** Offer the flip this long before the side ends; songs usually fade out by then. */
export const FLIP_OFFER_MS = 20_000;
const START_GRACE_POLLS = 10; // ~25 s of other music before we report that the side didn't start
const START_MAX_POLLS = 24;   // ~60 s in total, for speakers that wake up slowly
const MAX_POLL_ERRORS = 3;

/**
 * Plays a record side by side through Spotify Connect.
 * flip() is the single flip action, also meant for a physical device later.
 */
export class SidePlayer {
  private record: VinylRecord | null = null;
  private deviceId = '';
  private snap: PlayerSnapshot = { status: 'idle', sideIndex: 0, currentUri: null };
  private listeners = new Set<(s: PlayerSnapshot) => void>();
  private timer: unknown = null;
  private generation = 0;

  // What we've seen of the current side
  private sawSideTrack = false;
  private sawLastTrack = false;
  private pollsSinceStart = 0;
  private foreignPlayingPolls = 0;
  private lastProgressMs = 0;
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
    if (!this.record) throw new Error('No record loaded');
    const side = this.record.sides[index];
    if (!side) return this.finishRecord();
    this.stop();
    const gen = this.generation;
    await this.quietSettings();
    try {
      await this.api.playUris(side.tracks.map((t) => t.uri), this.deviceId);
    } catch (e) {
      this.emit({ status: 'error', sideIndex: index, currentUri: null, message: errorText(e) });
      return;
    }
    if (gen !== this.generation) return;
    this.sawSideTrack = false;
    this.sawLastTrack = false;
    this.lastProgressMs = 0;
    this.pollsSinceStart = 0;
    this.foreignPlayingPolls = 0;
    this.pollErrors = 0;
    this.emit({ status: 'playing', sideIndex: index, currentUri: null });
    this.schedule();
  }

  /**
   * Takes over a side that is already playing in Spotify, without restarting it.
   * If Spotify then plays on into the next side, the app stops there.
   */
  async attach(index: number, currentUri: string): Promise<void> {
    if (!this.record?.sides[index]) throw new Error('Side not found');
    this.stop();
    const gen = this.generation;
    await this.quietSettings();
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

  /**
   * Shuffle and repeat off, so the side plays in order and stops.
   * Best effort: some speakers refuse these commands (403), the side still plays.
   */
  private async quietSettings(): Promise<void> {
    await this.api.setShuffle(false, this.deviceId).catch(() => {});
    await this.api.setRepeat('off', this.deviceId).catch(() => {});
  }

  /** Pause the side (tap on the record). Keeps watching, so resuming in Spotify is noticed too. */
  async pause(): Promise<void> {
    try {
      await this.api.pause();
      this.emit({ ...this.snap, status: 'paused', message: undefined });
    } catch (e) {
      this.emit({ ...this.snap, status: 'error', message: errorText(e) });
    }
  }

  /**
   * Resume the side on the chosen speaker, at the same track and spot.
   * Works even if Spotify moved on elsewhere in the meantime, because the side is put on again.
   */
  async resume(): Promise<void> {
    if (!this.record) return;
    const index = this.snap.sideIndex;
    const side = this.record.sides[index];
    const uri = this.snap.currentUri;
    if (!side || !uri || !side.tracks.some((t) => t.uri === uri)) return this.playSide(index);
    this.stop();
    const gen = this.generation;
    try {
      await this.api.playUris(side.tracks.map((t) => t.uri), this.deviceId, { offsetUri: uri, positionMs: this.lastProgressMs });
    } catch (e) {
      this.emit({ ...this.snap, status: 'error', message: errorText(e) });
      return;
    }
    if (gen !== this.generation) return;
    this.sawSideTrack = true;
    this.sawLastTrack = uri === side.tracks[side.tracks.length - 1].uri;
    this.pollsSinceStart = 0;
    this.foreignPlayingPolls = 0;
    this.pollErrors = 0;
    this.emit({ ...this.snap, status: 'playing', message: undefined });
    this.schedule();
  }

  /** Flip: put on the next side. */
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

    if (inSide) this.lastProgressMs = state!.progressMs;
    if (inSide && state!.isPlaying) this.sawSideTrack = true;
    if (uri === lastUri && state!.isPlaying) this.sawLastTrack = true;

    // Other music after the side started (e.g. Autoplay) → stop.
    if (uri !== null && !inSide) {
      if (this.sawSideTrack) {
        await this.api.pause().catch(() => {});
        return this.endSide(null);
      }
      if (state!.isPlaying) this.foreignPlayingPolls++;
      if (this.foreignPlayingPolls >= START_GRACE_POLLS || this.pollsSinceStart >= START_MAX_POLLS) {
        this.emit({ ...this.snap, status: 'error', message: 'The side didn’t start. Is Spotify open on the chosen speaker?' });
        return;
      }
      return this.schedule();
    }

    const stoppedAtStart = state !== null && !state.isPlaying && state.progressMs < END_PROGRESS_MS;
    if (this.sawLastTrack && (state === null || stoppedAtStart)) return this.endSide(uri);
    if (uri === lastUri && stoppedAtStart && this.sawSideTrack) return this.endSide(uri);

    if (state === null) {
      this.emit({ ...this.snap, status: 'paused', message: 'No active Spotify speaker.' });
    } else {
      const last = side.tracks[side.tracks.length - 1];
      const nearEnd = uri === last.uri && last.durationMs - state.progressMs <= FLIP_OFFER_MS;
      this.emit({ ...this.snap, status: state.isPlaying ? 'playing' : 'paused', currentUri: uri, message: undefined, nearEnd });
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
  if (reason === 'NO_ACTIVE_DEVICE') return 'No active Spotify speaker. Open Spotify on a device.';
  if (reason === 'PREMIUM_REQUIRED') return 'This needs Spotify Premium.';
  if ((e as { status?: number })?.status === 429) return 'Spotify is slowing this app down. Wait a minute or two.';
  return e instanceof Error ? e.message : String(e);
}

/** URI of the playing track as the side knows it (other tracks keep their own ID). */
function resolveUri(side: Side, state: PlaybackState | null): string | null {
  const uri = state?.itemUri ?? null;
  return findTrackUri(side.tracks, uri, state?.itemName, state?.itemDurationMs) ?? uri;
}
