/**
 * Small, pure functions that turn messy text from the legacy files into clean values.
 * Ported from Scenario 1 (src/clean/normalize.py). Every function returns a clean value or
 * null. null means "could not read this"; the caller decides whether that becomes a flag.
 *
 * Dates are ISO calendar dates ('2026-01-01'), money is Decimal (never a float).
 */
import { D, Decimal } from '../utils/money'

export type Raw = string | number | boolean | Date | null | undefined

export function materialCode(raw: Raw): string | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null
  let t = String(raw).trim()
  if (/^\d+\.0+$/.test(t)) t = t.split('.')[0]!
  if (!/^\d+$/.test(t)) return null
  return t.replace(/^0+/, '') || '0'
}

export const vendorCode = materialCode

export function text(raw: Raw): string {
  if (raw === null || raw === undefined) return ''
  return String(raw).replace(/\s+/g, ' ').trim()
}

/** Upper case, letters and digits only: 'Perkasa Industries' -> 'PERKASAINDUSTRIES'. */
export function nameKey(raw: Raw): string {
  return text(raw).toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/**
 * Parse a number written in any style found in the files: SAP decimal comma ('0,70012'),
 * thousand separators ('1.234,50' / '1,234.50'), trailing minus ('7,32-'), currency symbols
 * ('RM 1.20'), and Excel floats with binary noise (rounded to 10 places, like Scenario 1).
 */
export function decimalValue(raw: Raw): Decimal | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean' || raw instanceof Date) return null
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null
    if (Number.isInteger(raw)) return D(raw)
    // String(n) is the shortest round-trip text, the same as Python's repr(float).
    const v = D(String(raw)).toDecimalPlaces(10, Decimal.ROUND_HALF_EVEN)
    return D(v.toString())
  }
  let s = String(raw).trim()
  if (!s) return null
  let negative = false
  if (s.endsWith('-')) { negative = true; s = s.slice(0, -1) }
  if (s.startsWith('-')) { negative = true; s = s.slice(1) }
  s = s.replace(/[^\d,.]/g, '')
  if (!s || !/\d/.test(s)) return null
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(/,/g, '.') : s.replace(/,/g, '')
  } else if (s.includes(',')) {
    s = (s.match(/,/g)!.length === 1) ? s.replace(',', '.') : s.replace(/,/g, '')
  }
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null
  try {
    const v = D(s)
    return negative ? v.negated() : v
  } catch {
    return null
  }
}

/** SAP list numbers: '.' for thousands and ',' for decimals. '1.000' is one thousand. */
export function sapNumber(raw: Raw): Decimal | null {
  const s = text(raw)
  if (!s) return null
  const fixed = (s.includes(',') || s.includes('.')) ? s.replace(/\./g, '').replace(/,/g, '.') : s
  return decimalValue(fixed)
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
}

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** Excel serial day number -> ISO date (epoch 1899-12-30, as Excel counts). */
export function excelSerialToIso(serial: number): string | null {
  const whole = Math.trunc(serial)
  if (!(whole > 20000 && whole < 80000)) return null
  const ms = Date.UTC(1899, 11, 30) + whole * 86400000
  return new Date(ms).toISOString().slice(0, 10)
}

/** Parse a date from an Excel serial, a Date, or any text format seen in the files. */
export function dateValue(raw: Raw): string | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10)
  if (typeof raw === 'number') return excelSerialToIso(raw)
  const s = String(raw).trim()
  if (!s) return null
  if (/^\d{5}(\.0+)?$/.test(s)) return excelSerialToIso(Math.trunc(Number(s)))
  let m: RegExpMatchArray | null
  if ((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) return iso(+m[3]!, +m[2]!, +m[1]!)
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return iso(+m[3]!, +m[2]!, +m[1]!)
  if ((m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[- ](\d{2}|\d{4})$/))) {
    const mon = MONTHS[m[2]!.toUpperCase()]
    if (!mon) return null
    let y = +m[3]!
    if (m[3]!.length === 2) y += y < 69 ? 2000 : 1900 // Python %y rule
    return iso(y, mon, +m[1]!)
  }
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T][\d:.]+)?$/))) return iso(+m[1]!, +m[2]!, +m[3]!)
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return iso(+m[1]!, +m[2]!, +m[3]!)
  return null
}

/** TCURR stores dates inverted: 99999999 - yyyymmdd. '79739898' -> 2026-01-01. */
export function sapInvertedDate(raw: Raw): string | null {
  const s = text(raw)
  if (!/^\d{8}$/.test(s)) return null
  return dateValue(String(99999999 - Number(s)))
}

/** 'Per' column: 1, 10, 100 or 1000. Text such as 'pc', 'EA' or blank means per 1 piece. */
export function priceUnit(raw: Raw | Decimal): number | null {
  const value = raw instanceof Decimal ? raw : decimalValue(raw as Raw)
  if (value === null) {
    const s = text(raw as Raw).toUpperCase()
    return ['', 'PC', 'PCS', 'EA', 'UNIT'].includes(s) ? 1 : null
  }
  for (const n of [1, 10, 100, 1000]) if (value.eq(n)) return n
  return null
}

export function currency(raw: Raw): string | null {
  let s = text(raw).toUpperCase()
  if (s === 'RM') s = 'MYR'
  return /^[A-Z]{3}$/.test(s) ? s : null
}
