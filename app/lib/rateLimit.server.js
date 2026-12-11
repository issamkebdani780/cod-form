// Lightweight in-memory sliding-window rate limiter to protect public
// storefront endpoints (/apps/cod/submit) against bot floods and spam bursts.
// Safe for single-instance Node servers; swap the store for Redis when scaling
// horizontally across multiple instances in Phase 2.

const buckets = new Map();
let lastSweep = Date.now();
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

function sweep(now) {
  if (now - lastSweep < SWEEP_INTERVAL_MS) return;
  lastSweep = now;
  for (const [key, entry] of buckets.entries()) {
    if (entry.expiresAt <= now) buckets.delete(key);
  }
}

/**
 * Checks and records one hit for `key`.
 * @returns {{ ok: boolean, remaining: number, retryAfterSec: number }}
 */
export function checkRateLimit(key, { limit = 10, windowMs = 60_000 } = {}) {
  const now = Date.now();
  sweep(now);

  let entry = buckets.get(key);
  if (!entry || entry.expiresAt <= now) {
    entry = { hits: [], expiresAt: now + windowMs };
    buckets.set(key, entry);
  }

  const cutoff = now - windowMs;
  entry.hits = entry.hits.filter((ts) => ts > cutoff);

  if (entry.hits.length >= limit) {
    const oldest = entry.hits[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    entry.expiresAt = now + windowMs;
    return { ok: false, remaining: 0, retryAfterSec };
  }

  entry.hits.push(now);
  entry.expiresAt = now + windowMs;
  return {
    ok: true,
    remaining: Math.max(0, limit - entry.hits.length),
    retryAfterSec: 0,
  };
}

// Shopify documents X-Forwarded-For on app proxy requests as the shopper's IP,
// but it has at times carried a Shopify server IP instead, so treat it as a hint.
export function clientIp(request) {
  const header = request.headers.get("x-forwarded-for") || "";
  return header.split(",")[0].trim() || null;
}

export function rateLimitedResponse(result) {
  return Response.json(
    { ok: false, error: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } },
  );
}

export function resetRateLimitStore() {
  buckets.clear();
}
