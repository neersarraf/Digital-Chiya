import type { Request, Response, NextFunction } from 'express';

interface Bucket {
  timestamps: number[];
}

/**
 * Lightweight in-memory sliding-window rate limiter for authentication endpoints.
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message?: string;
}) {
  const store = new Map<string, Bucket>();
  let lastPrune = Date.now();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const cutoff = now - options.windowMs;

    // Periodically prune stale buckets to keep memory bounded
    if (now - lastPrune > options.windowMs) {
      for (const [k, bucket] of store.entries()) {
        const active = bucket.timestamps.filter((t) => t > cutoff);
        if (active.length === 0) {
          store.delete(k);
        } else {
          bucket.timestamps = active;
        }
      }
      lastPrune = now;
    }

    const clientIp =
      req.ip ||
      String(req.headers['x-forwarded-for'] || '')
        .split(',')[0]
        ?.trim() ||
      'unknown';
    const key = `${options.keyPrefix}:${clientIp}`;
    const existing = store.get(key);
    const active = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

    if (active.length >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((active[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: options.message || 'Too many attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    active.push(now);
    store.set(key, { timestamps: active });
    next();
  };
}
