import { spotifyFetch } from './http';
import type { SpotifyAlbum, SpotifyTrack, Device, PlaybackState } from '../types';

export class SpotifyError extends Error {
  constructor(public status: number, public reason: string, message: string) {
    super(message);
  }
}

async function check(res: Response, what: string): Promise<Response> {
  if (res.ok) return res;
  let reason = '';
  let message = `${what} failed (${res.status})`;
  try {
    const body = await res.json();
    reason = body?.error?.reason ?? '';
    if (body?.error?.message) message += `: ${body.error.message}`;
  } catch { /* not JSON */ }
  if (res.status === 403 && /not registered|developer dashboard/i.test(message)) {
    message = 'Your Spotify account isn’t added to this Spotify app. Ask the owner to add you, or set up your own Spotify app in Settings.';
    reason = 'USER_NOT_REGISTERED';
  }
  throw new SpotifyError(res.status, reason, message);
}

export async function searchAlbums(q: string): Promise<SpotifyAlbum[]> {
  const res = await check(await spotifyFetch(`search?type=album&limit=10&q=${encodeURIComponent(q)}`), 'Search');
  const data = await res.json();
  return (data.albums?.items ?? []).map((a: any): SpotifyAlbum => ({
    id: a.id,
    name: a.name,
    artists: (a.artists ?? []).map((x: any) => x.name),
    imageUrl: a.images?.[0]?.url ?? null,
    totalTracks: a.total_tracks ?? 0,
    albumType: a.album_type,
    year: String(a.release_date ?? '').slice(0, 4),
  }));
}

export async function getAlbumTracks(albumId: string): Promise<SpotifyTrack[]> {
  const tracks: SpotifyTrack[] = [];
  // market=from_token: the track IDs that actually play in your country
  let path: string | null = `albums/${albumId}/tracks?limit=50&market=from_token`;
  while (path) {
    const res = await check(await spotifyFetch(path), 'Loading tracks');
    const data: any = await res.json();
    for (const t of data.items ?? []) {
      tracks.push({ uri: t.uri, name: t.name, durationMs: t.duration_ms, discNumber: t.disc_number, trackNumber: t.track_number });
    }
    path = data.next ? String(data.next).replace('https://api.spotify.com/v1/', '') : null;
  }
  return tracks;
}

export async function getDevices(): Promise<Device[]> {
  const res = await check(await spotifyFetch('me/player/devices'), 'Loading speakers');
  const data = await res.json();
  return (data.devices ?? [])
    .filter((d: any) => d.id)
    .map((d: any): Device => ({ id: d.id, name: d.name, type: d.type, isActive: !!d.is_active, isRestricted: !!d.is_restricted }));
}

export interface PlayFrom { offsetUri?: string; positionMs?: number }

/** Plays these tracks on a device. With `from`, starts at that track and position (used to resume). */
export async function playUris(uris: string[], deviceId: string, from?: PlayFrom): Promise<void> {
  const body: Record<string, unknown> = { uris };
  if (from?.offsetUri) body.offset = { uri: from.offsetUri };
  if (from?.positionMs != null) body.position_ms = Math.max(0, Math.floor(from.positionMs));
  const play = () => spotifyFetch(`me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  let res = await play();
  if (res.status === 403) {
    // Often the speaker is asleep or not the active one: wake it, then try once more.
    const first = await res.clone().text().catch(() => '');
    if (/not registered|developer dashboard/i.test(first)) return void (await check(res, 'Play'));
    await spotifyFetch('me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play: false }) }).catch(() => null);
    await new Promise((r) => setTimeout(r, 600));
    res = await play();
    if (res.status === 403) {
      const err = await check(res, 'Play').catch((e: SpotifyError) => e);
      throw new SpotifyError(403, (err as SpotifyError).reason ?? '',
        `Spotify refused to play on this speaker (403). Open Spotify on it once and play anything for a second, or pick another speaker in Settings. (${(err as Error).message})`);
    }
  }
  await check(res, 'Play');
}

export async function pause(): Promise<void> {
  const res = await spotifyFetch('me/player/pause', { method: 'PUT' });
  // 403 = already paused, which is fine for us.
  if (res.status === 403) return;
  await check(res, 'Pause');
}

export async function setShuffle(on: boolean, deviceId: string): Promise<void> {
  await check(await spotifyFetch(`me/player/shuffle?state=${on}&device_id=${encodeURIComponent(deviceId)}`, { method: 'PUT' }), 'Shuffle');
}

export async function setRepeat(mode: 'off', deviceId: string): Promise<void> {
  await check(await spotifyFetch(`me/player/repeat?state=${mode}&device_id=${encodeURIComponent(deviceId)}`, { method: 'PUT' }), 'Repeat');
}

export async function getPlaybackState(): Promise<PlaybackState | null> {
  const res = await spotifyFetch('me/player');
  if (res.status === 204) return null;
  await check(res, 'Status');
  const data = await res.json();
  const a = data.item?.type === 'track' ? data.item.album : null;
  return {
    isPlaying: !!data.is_playing,
    itemUri: data.item?.uri ?? null,
    itemName: data.item?.name ?? null,
    itemDurationMs: data.item?.duration_ms ?? null,
    progressMs: data.progress_ms ?? 0,
    deviceId: data.device?.id ?? null,
    album: a ? {
      id: a.id,
      name: a.name,
      artists: (a.artists ?? []).map((x: any) => x.name),
      imageUrl: a.images?.[0]?.url ?? null,
      totalTracks: a.total_tracks ?? 0,
    albumType: a.album_type,
      year: String(a.release_date ?? '').slice(0, 4),
    } : null,
  };
}

/** Moves playback to another device. play=true keeps the music going there. */
export async function transferPlayback(deviceId: string, play: boolean): Promise<void> {
  await check(await spotifyFetch('me/player', {
    method: 'PUT',
    body: JSON.stringify({ device_ids: [deviceId], play }),
  }), 'Switch speaker');
}
