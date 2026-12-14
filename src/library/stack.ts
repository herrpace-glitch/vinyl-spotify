import type { SpotifyAlbum } from '../types';

const KEY = 'vs.stack';
export const STACK_SIZE = 8;

export function getStack(): SpotifyAlbum[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

/** Puts a record on top of the stack (no duplicates). */
export function pushStack(album: SpotifyAlbum): SpotifyAlbum[] {
  const stack = [album, ...getStack().filter((a) => a.id !== album.id)].slice(0, STACK_SIZE);
  localStorage.setItem(KEY, JSON.stringify(stack));
  return stack;
}
