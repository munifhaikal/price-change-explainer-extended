/**
 * Time zone rule (PR-3): effective dates are calendar days in Asia/Kuala_Lumpur (MYT, UTC+8,
 * no daylight saving). A price with effective date D applies from 00:00 MYT on D. "Today" is
 * always today's date in Kuala Lumpur, whatever the server's own time zone is. Timestamps
 * (created_at, audit time) are stored in UTC as ISO-8601 text.
 */
export const BUSINESS_TZ = 'Asia/Kuala_Lumpur'

export function todayKL(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** 2026-12-01 -> 01.12.2026, the date format SAP's screens and imports use. */
export function sapDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}
