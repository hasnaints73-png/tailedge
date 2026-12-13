import { NextRequest } from "next/server";

const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();
const MAX_BUCKETS = 1000;

export function getClientIp(req: NextRequest): string {
  const vercelIp = req.headers.get("x-vercel-forwarded-for");
  if (vercelIp) return vercelIp.split(",")[0].trim().slice(0, 64);
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "anonymous";
}

export function checkRateLimit(
  req: NextRequest,
  limit = 60,
  windowMs = 60_000
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const ip = getClientIp(req);

  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets.entries()) {
      if (b.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > MAX_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest) buckets.delete(oldest);
    }
  }

  const existing = buckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSec: 0,
  };
}

export function isValidSolanaAddress(value: string): boolean {
  return BASE58_REGEX.test(value.trim());
}

export function sanitizePublicError(err: unknown): string {
  if (err instanceof Error) {
    const cleaned = err.message
      .replace(/CG-[A-Za-z0-9_-]+/g, "[redacted]")
      .replace(/https?:\/\/\S+/g, "[upstream]");
    if (cleaned.length > 0 && cleaned.length <= 160) return cleaned;
  }
  return "Market data temporarily unavailable. Please retry.";
}
