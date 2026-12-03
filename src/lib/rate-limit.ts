const buckets = new Map<string, number[]>();

export function rateLimit(
  key: string,
  opts: { limit: number; windowMs: number },
  now = Date.now(),
) {
  const since = now - opts.windowMs;
  const hits = (buckets.get(key) ?? []).filter((t) => t > since);

  if (hits.length >= opts.limit) {
    buckets.set(key, hits);
    return {
      ok: false as const,
      retryAfterSec: Math.max(
        1,
        Math.ceil((hits[0] + opts.windowMs - now) / 1000),
      ),
    };
  }

  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets)
      if (!v.some((t) => t > since)) buckets.delete(k);
  }
  return { ok: true as const, retryAfterSec: 0 };
}

export const resetRateLimits = () => buckets.clear();

export const clientKey = (req: Request) =>
  req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
  req.headers.get('x-real-ip') ||
  'local';
export function limitOrResponse(
  req: Request,
  name: string,
  limit: number,
  windowMs = 60_000,
): Response | null {
  const r = rateLimit(`${name}:${clientKey(req)}`, { limit, windowMs });
  if (r.ok) return null;
  return Response.json(
    {
      error: 'RATE_LIMITED',
      message: `Too many requests. Try again in ${r.retryAfterSec} seconds.`,
      retryAfterSec: r.retryAfterSec,
    },
    { status: 429, headers: { 'Retry-After': String(r.retryAfterSec) } },
  );
}
