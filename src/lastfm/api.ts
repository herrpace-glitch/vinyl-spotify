const BASE = 'https://ws.audioscrobbler.com/2.0/';
const USER_KEY = 'vs.lastfm.user';
const API_KEY_KEY = 'vs.lastfm.key';

export interface ChartAlbum { artist: string; name: string; playcount: number }

export const getLastfmUser = () => localStorage.getItem(USER_KEY);
export const getLastfmKey = () => localStorage.getItem(API_KEY_KEY);
export function setLastfm(user: string | null, key: string | null) {
  user?.trim() ? localStorage.setItem(USER_KEY, user.trim()) : localStorage.removeItem(USER_KEY);
  key?.trim() ? localStorage.setItem(API_KEY_KEY, key.trim()) : localStorage.removeItem(API_KEY_KEY);
}

async function call(method: string, params: Record<string, string>, key: string): Promise<any> {
  const qs = new URLSearchParams({ method, ...params, api_key: key, format: 'json' });
  const res = await fetch(`${BASE}?${qs}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Last.fm: ${data.message ?? res.status}`);
  return data;
}

/** Wann das Last.fm-Konto angelegt wurde (Unix-Sekunden). */
export async function getRegistered(user: string, key: string): Promise<number> {
  const data = await call('user.getinfo', { user }, key);
  return Number(data.user?.registered?.unixtime ?? data.user?.registered?.['#text'] ?? 0);
}

export async function getAlbumChart(user: string, fromSec: number, toSec: number, key: string): Promise<ChartAlbum[]> {
  const data = await call('user.getweeklyalbumchart', { user, from: String(fromSec), to: String(toSec) }, key);
  const list = data.weeklyalbumchart?.album ?? [];
  return (Array.isArray(list) ? list : [list]).map((a: any) => ({
    artist: a.artist?.['#text'] ?? a.artist?.name ?? '',
    name: a.name ?? '',
    playcount: Number(a.playcount ?? 0),
  })).filter((a: ChartAlbum) => a.artist && a.name);
}
