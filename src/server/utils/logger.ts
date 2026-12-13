/**
 * Structured logs (PR-2): one JSON object per line on the console, with the request id when
 * there is one. Never log secrets, passwords, cookies, request bodies or e-mail addresses:
 * users appear by id only.
 */
const LEVELS: Record<string, number> = { debug: 10, info: 20, warn: 30, error: 40 }
let threshold = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? 20

const SECRET_KEYS = /pass(word)?|secret|token|api[-_]?key|authorization|cookie|email/i

function scrub(v: unknown, depth = 0): unknown {
  if (depth > 4 || v === null || v === undefined) return v
  if (typeof v === 'string') return v.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-****')
  if (Array.isArray(v)) return v.map((x) => scrub(x, depth + 1))
  if (typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = SECRET_KEYS.test(k) ? '[redacted]' : scrub(val, depth + 1)
    return out
  }
  return v
}

export function setLogLevel(level: string): void {
  threshold = LEVELS[level.toLowerCase()] ?? threshold
}

export function log(level: 'debug' | 'info' | 'warn' | 'error', msg: string, fields: Record<string, unknown> = {}): void {
  if ((LEVELS[level] ?? 20) < threshold) return
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...(scrub(fields) as object) })
  if (level === 'error' || level === 'warn') process.stderr.write(line + '\n')
  else process.stdout.write(line + '\n')
}

export const logger = {
  debug: (m: string, f?: Record<string, unknown>) => log('debug', m, f),
  info: (m: string, f?: Record<string, unknown>) => log('info', m, f),
  warn: (m: string, f?: Record<string, unknown>) => log('warn', m, f),
  error: (m: string, f?: Record<string, unknown>) => log('error', m, f),
}
