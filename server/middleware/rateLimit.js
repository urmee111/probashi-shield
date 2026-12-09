// Per-process limits complement the database quotas on stored reports and cases.
function rateLimit({ limit, windowMs, key = req => req.ip }) {
  const buckets = new Map();
  return (req, res, next) => {
    const id = key(req);
    const now = Date.now();
    let entry = buckets.get(id);
    if (!entry || entry.reset <= now) {
      buckets.delete(id);
      while (buckets.size >= 10_000) buckets.delete(buckets.keys().next().value);
      entry = { count: 0, reset: now + windowMs };
      buckets.set(id, entry);
    }
    if (entry.count >= limit) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Wait and try again.' });
    }
    entry.count += 1;
    return next();
  };
}

module.exports = { rateLimit };
