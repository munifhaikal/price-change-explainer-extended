/**
 * Exact money maths. Prices are stored in the database as decimal TEXT ('2.6400') with their
 * currency in another column, and computed with decimal.js. Never a JavaScript float, except
 * for the one rounding step that copies SAP's own binary-float behaviour (see costing.ts).
 */
import DecimalJs from 'decimal.js'

export const Decimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP })
export type Decimal = InstanceType<typeof Decimal>

export function D(v: string | number | Decimal): Decimal {
  return new Decimal(v)
}

export const ZERO = D(0)

/** Plain text for storage and JSON: no exponent, trailing zeros removed ('2.64'). */
export function dstr(v: Decimal | null | undefined): string | null {
  if (v === null || v === undefined) return null
  return v.toFixed()
}

/** Fixed number of places for display/storage ('2.6400'). */
export function dfix(v: Decimal, places: number): string {
  return v.toFixed(places, Decimal.ROUND_HALF_UP)
}

export function pct(oldV: Decimal | null, newV: Decimal | null, places = 2): Decimal | null {
  if (!oldV || oldV.isZero() || !newV) return null
  return newV.minus(oldV).div(oldV).times(100).toDecimalPlaces(places, Decimal.ROUND_HALF_UP)
}

export function direction(delta: Decimal | null): 'up' | 'down' | 'same' | 'unknown' {
  if (!delta) return 'unknown'
  return delta.gt(0) ? 'up' : delta.lt(0) ? 'down' : 'same'
}

export const CURRENCIES = ['MYR', 'USD', 'EUR', 'CNY', 'SGD', 'JPY', 'THB', 'TWD', 'VND', 'IDR'] as const
