import { beforeEach, describe, expect, it } from 'vitest';

import {
  clientKey,
  limitOrResponse,
  rateLimit,
  resetRateLimits,
} from '@/lib/rate-limit';

const opts = { limit: 3, windowMs: 60_000 };
beforeEach(() => resetRateLimits());

describe('rateLimit', () => {
  it('allows up to the limit, then blocks and says when to retry', () => {
    const t = 1_000_000;
    expect([1, 2, 3].map((i) => rateLimit('k', opts, t + i).ok)).toEqual([
      true,
      true,
      true,
    ]);
    const blocked = rateLimit('k', opts, t + 10);
    expect(blocked).toMatchObject({ ok: false });
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(59);
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it('is a sliding window: the oldest hit expires first', () => {
    const t = 5_000_000;
    rateLimit('k', opts, t);
    rateLimit('k', opts, t + 20_000);
    rateLimit('k', opts, t + 40_000);
    expect(rateLimit('k', opts, t + 50_000).ok).toBe(false);
    expect(rateLimit('k', opts, t + 60_001).ok).toBe(true);
  });

  it('counts every key on its own', () => {
    const t = 9_000_000;
    for (let i = 0; i < 3; i++) rateLimit('a', opts, t);
    expect(rateLimit('a', opts, t).ok).toBe(false);
    expect(rateLimit('b', opts, t).ok).toBe(true);
  });
});

describe('limitOrResponse', () => {
  const req = (ip?: string) =>
    new Request('http://x/api/intent', {
      headers: ip ? { 'x-forwarded-for': ip } : {},
    });

  it('returns null while under the limit, then a 429 with Retry-After', async () => {
    for (let i = 0; i < 2; i++)
      expect(limitOrResponse(req('1.1.1.1'), 't', 2)).toBeNull();
    const res = limitOrResponse(req('1.1.1.1'), 't', 2)!;
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await res.json()).toMatchObject({
      error: 'RATE_LIMITED',
      message: expect.stringContaining('Try again in'),
    });
  });

  it('limits per client and per endpoint', () => {
    for (let i = 0; i < 2; i++) limitOrResponse(req('2.2.2.2'), 'intent', 2);
    expect(limitOrResponse(req('2.2.2.2'), 'intent', 2)).not.toBeNull();
    expect(limitOrResponse(req('3.3.3.3'), 'intent', 2)).toBeNull(); // second client
    expect(limitOrResponse(req('2.2.2.2'), 'execute', 2)).toBeNull(); // second endpoint
  });

  it('uses the first address of x-forwarded-for', () => {
    expect(clientKey(req('9.9.9.9, 10.0.0.1'))).toBe('9.9.9.9');
    expect(clientKey(req())).toBe('local');
  });
});
