/**
 * In-memory sliding-window rate limiter (PR-11). One process serves the whole company, so
 * memory is enough; account lockout after failed sign-ins is stored in the database instead,
 * so it survives a restart.
 */
const buckets = new Map<string, number[]>()
let lastSweep = Date.now()

export function hit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterS: number } {
  const now = Date.now()
  if (now - lastSweep > 60000) {
    for (const [k, list] of buckets) if (!list.length || now - list[list.length - 1]! > 3600000) buckets.delete(k)
    lastSweep = now
  }
  const list = (buckets.get(key) ?? []).filter((t) => now - t < windowMs)
  if (list.length >= limit) {
    buckets.set(key, list)
    return { ok: false, retryAfterS: Math.ceil((windowMs - (now - list[0]!)) / 1000) }
  }
  list.push(now)
  buckets.set(key, list)
  return { ok: true, retryAfterS: 0 }
}

export function resetRateLimits(): void {
  buckets.clear()
}
