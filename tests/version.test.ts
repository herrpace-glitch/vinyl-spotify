import { describe, it, expect, vi, beforeEach } from 'vitest';
import { newerVersion, versionLabel } from '../src/version';

describe('version', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('reports a newer version when the deployed one differs', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ version: 'abc1234' }), { status: 200 }));
    expect(await newerVersion('old0000')).toBe('abc1234');
    expect((f.mock.calls[0][1] as RequestInit).cache).toBe('no-store');
  });

  it('same version → null', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ version: 'abc1234' }), { status: 200 }));
    expect(await newerVersion('abc1234')).toBeNull();
  });

  it('offline or broken → null, never an error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    expect(await newerVersion('x')).toBeNull();
  });

  it('label shows version and build time', () => {
    expect(versionLabel('abc1234', '2026-12-15T12:50:00Z')).toMatch(/^Version abc1234, \d/);
  });
});
