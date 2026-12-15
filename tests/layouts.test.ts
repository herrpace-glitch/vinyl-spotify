import { describe, it, expect, beforeEach } from 'vitest';
import { LAYOUTS, stepLayout, swipeDirection, savedLayout, saveLayout, defaultLayout, setDefaultLayout, startLayout } from '../src/layouts';

describe('player layouts', () => {
  beforeEach(() => localStorage.clear());

  it('three layouts in a fixed order, wrapping around', () => {
    expect(LAYOUTS).toEqual(['classic', 'side', 'center']);
    expect(stepLayout('classic', 1)).toBe('side');
    expect(stepLayout('center', 1)).toBe('classic');
    expect(stepLayout('classic', -1)).toBe('center');
  });

  it('a clear horizontal move is a swipe, a tap or a scroll is not', () => {
    expect(swipeDirection(-120, 10)).toBe(1);   // finger to the left → next layout
    expect(swipeDirection(120, -5)).toBe(-1);
    expect(swipeDirection(30, 0)).toBe(0);       // too short
    expect(swipeDirection(-120, 150)).toBe(0);   // mostly vertical (scrolling)
  });

  it('remembers the layout, falls back to classic', () => {
    expect(savedLayout()).toBe('classic');
    saveLayout('center');
    expect(savedLayout()).toBe('center');
    localStorage.setItem('vs.layout', 'nonsense');
    expect(savedLayout()).toBe('classic');
  });

  it('default view: a fixed layout wins over the last used one', () => {
    localStorage.clear();
    expect(defaultLayout()).toBe('last');
    saveLayout('side');
    expect(startLayout()).toBe('side');
    setDefaultLayout('center');
    expect(startLayout()).toBe('center');
    setDefaultLayout('last');
    expect(startLayout()).toBe('side');
  });
});
