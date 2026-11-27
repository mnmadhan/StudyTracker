// src/limits.js
// Small in-memory rate limiters. Good enough for a single free-tier instance;
// swap for Redis if you ever run more than one.

export function rateLimit({ windowMs, max, keyFn, code = "RATE_LIMIT", message = "Too many requests — please slow down." }) {
  const buckets = new Map();
  // Prune expired buckets so the map can't grow without bound.
  setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) if (now > b.resetAt) buckets.delete(k);
  }, windowMs).unref();

  return (req, res, next) => {
    const key = keyFn ? keyFn(req) : req.ip || "unknown";
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || now > b.resetAt) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    if (b.count > max) {
      res.setHeader("Retry-After", Math.ceil((b.resetAt - now) / 1000));
      return res.status(429).json({ error: code, message });
    }
    next();
  };
}
