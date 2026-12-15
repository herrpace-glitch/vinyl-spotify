// The player's three views: 'classic' (phone), 'side' (record left, tracks right),
// 'center' (side A | record | side B). You page through them by swiping or with the arrow keys.

export const LAYOUTS = ['classic', 'side', 'center'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_NAMES: Record<Layout, string> = { classic: 'Classic', side: 'Record left', center: 'Record in the middle' };

const KEY = 'vs.layout';
const MIN_SWIPE = 70;

export function stepLayout(current: Layout, dir: 1 | -1): Layout {
  const i = LAYOUTS.indexOf(current);
  return LAYOUTS[(i + dir + LAYOUTS.length) % LAYOUTS.length];
}

/** 1 = next layout (finger moved left), -1 = previous, 0 = not a swipe. */
export function swipeDirection(dx: number, dy: number): 1 | -1 | 0 {
  if (Math.abs(dx) < MIN_SWIPE || Math.abs(dy) > Math.abs(dx) * 0.6) return 0;
  return dx < 0 ? 1 : -1;
}

export function savedLayout(): Layout {
  const v = localStorage.getItem(KEY);
  return (LAYOUTS as readonly string[]).includes(v ?? '') ? (v as Layout) : 'classic';
}

export function saveLayout(layout: Layout): void {
  localStorage.setItem(KEY, layout);
}

const DEFAULT_KEY = 'vs.layout.default';

/** The view the player opens with: a fixed one, or 'last' = the one you swiped to last. */
export function defaultLayout(): Layout | 'last' {
  const v = localStorage.getItem(DEFAULT_KEY);
  return (LAYOUTS as readonly string[]).includes(v ?? '') ? (v as Layout) : 'last';
}

export function setDefaultLayout(choice: Layout | 'last'): void {
  if (choice === 'last') localStorage.removeItem(DEFAULT_KEY);
  else localStorage.setItem(DEFAULT_KEY, choice);
}

export function startLayout(): Layout {
  const d = defaultLayout();
  return d === 'last' ? savedLayout() : d;
}

/** For the centered layout: first half of the sides on the left, the rest on the right (A | B, or A B | C D). */
export function splitColumns(sideCount: number): [number[], number[]] {
  const leftCount = Math.ceil(sideCount / 2);
  const all = Array.from({ length: sideCount }, (_, i) => i);
  return [all.slice(0, leftCount), all.slice(leftCount)];
}
