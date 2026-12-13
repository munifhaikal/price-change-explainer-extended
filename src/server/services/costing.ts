/**
 * SAP's costing rule, reproduced in code (worked out from CS03 and the Old Product Bom sheets
 * in Scenario 1, and checked here against every product before any submission is applied):
 *
 *  - price per piece = price / price unit (per 1, 100 or 1000)
 *  - converted to MYR at the latest TCURR rate whose valid-from date is on or before the date
 *  - unit cost = simple average over every supplier with a valid price on the date (a
 *    supplier's valid price is its latest price dated on or before it), rounded to 5 places
 *  - line value = quantity x rounded unit cost, rounded to 4 places. SAP does this last step in
 *    binary floating point (0.93595 becomes 0.9359), so lineValue() copies that one step;
 *    everything else is exact decimal maths.
 *
 * Prices come from two places: the price history imported from the item manager's Excel price
 * lists (up to SAP's costing date: this reproduces today's CS03 cost), and supplier
 * submissions approved in this system (their effective date decides when they count).
 */
import { all, type DB } from '../db'
import { D, Decimal, ZERO } from '../utils/money'

export interface Source { file: string; sheet: string; row: number }

export interface PricePoint {
  kind: 'sap' | 'legacy' | 'submission'
  id: number
  ref: string // 'P3' (SAP price record), 'L12' (price list row) or 'S5' (submission)
  supplierId: number
  supplierName: string
  supplierKnownInSap: boolean
  material: string
  price: Decimal | null
  currency: string | null
  per: number
  date: string | null
  oldPrice: Decimal | null
  reason: string
  status: 'history' | 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'no_reply'
  afterCosting: boolean
  validTo?: string | null
  exactFrom?: string | null // SAP records: the price list row whose unrounded price was used
  conflict?: string | null  // SAP records: the price list disagrees with SAP
  source: Source | null
  submittedAt: string | null
  reviewedAt: string | null
}

export interface CostingData {
  costingDate: string
  fx: Map<string, { date: string; rate: Decimal }[]>
  points: Map<string, PricePoint[]> // material -> every price point, oldest first
}

export interface CostingOptions { includePending?: boolean; ignoreSubmissions?: boolean }

export function loadCostingData(db: DB): CostingData {
  const costing = all(db, 'SELECT max(sap_costing_date) d FROM products')[0]?.d
  const fx = new Map<string, { date: string; rate: Decimal }[]>()
  for (const r of all(db, 'SELECT currency, valid_from, rate FROM fx_rates ORDER BY valid_from')) {
    if (!fx.has(r.currency)) fx.set(r.currency, [])
    fx.get(r.currency)!.push({ date: r.valid_from, rate: D(r.rate) })
  }
  const points = new Map<string, PricePoint[]>()
  const push = (p: PricePoint) => {
    if (!points.has(p.material)) points.set(p.material, [])
    points.get(p.material)!.push(p)
  }
  for (const r of all(db, `SELECT q.*, s.name AS supplier_name, s.known_in_sap AS s_known FROM legacy_quotes q
      JOIN suppliers s ON s.id = q.supplier_id ORDER BY q.material, q.source_file, q.source_row`)) {
    push({
      kind: 'legacy', id: Number(r.id), ref: `L${r.id}`, supplierId: Number(r.supplier_id), supplierName: r.supplier_name,
      supplierKnownInSap: !!r.s_known, material: r.material, price: r.price === null ? null : D(r.price), currency: r.currency,
      per: Number(r.per ?? 1), date: r.valid_from, oldPrice: r.old_price === null ? null : D(r.old_price), reason: r.remark ?? '',
      status: r.pending ? 'no_reply' : 'history', afterCosting: !!r.after_costing,
      source: { file: r.source_file, sheet: r.source_sheet, row: Number(r.source_row) }, submittedAt: null, reviewedAt: null,
    })
  }
  // SAP price records (info records): the prices CS03 costs. SAP's export rounds them to two
  // decimals, so where the item manager's price list has the same price with more decimals
  // (for the same supplier and validity period), that exact price is used. Where the two
  // disagree, SAP's price is used and the conflict is shown.
  for (const r of all(db, `SELECT pc.*, s.id AS supplier_id, s.name AS supplier_name FROM sap_price_conditions pc
      JOIN suppliers s ON s.vendor_code = pc.vendor_code ORDER BY pc.material, pc.vendor_code, pc.valid_from`)) {
    if (r.price === null || !r.valid_from) continue
    const sapPrice = D(r.price)
    const end = r.valid_to ?? '9999-12-31'
    const candidates = (points.get(r.material) ?? []).filter((q) => q.kind === 'legacy' && q.supplierId === Number(r.supplier_id)
      && q.status === 'history' && !q.afterCosting && q.price !== null && q.date !== null && q.date >= r.valid_from && q.date <= end)
    const q = candidates.length ? candidates[candidates.length - 1]! : null
    let price = sapPrice
    let exactFrom: string | null = null
    let conflict: string | null = null
    if (q && q.price) {
      const same = q.currency === r.currency && (q.per || 1) === Number(r.per || 1) && q.price.toDecimalPlaces(2).eq(sapPrice)
      if (same) { price = q.price; exactFrom = q.ref }
      else conflict = `price list ${q.ref} says ${q.currency} ${q.price.toFixed()} per ${q.per}, SAP says ${r.currency} ${sapPrice.toFixed()} per ${r.per ?? 1}`
    }
    push({
      kind: 'sap', id: Number(r.id), ref: `P${r.id}`, supplierId: Number(r.supplier_id), supplierName: r.supplier_name,
      supplierKnownInSap: true, material: r.material, price, currency: r.currency, per: Number(r.per ?? 1), date: r.valid_from,
      oldPrice: null, reason: '', status: 'history', afterCosting: false, validTo: r.valid_to, exactFrom, conflict,
      source: { file: 'SAP_EXPORT_PRICE_CONDITIONS', sheet: '', row: Number(r.source_row) }, submittedAt: null, reviewedAt: null,
    })
  }
  for (const r of all(db, `SELECT sub.*, s.name AS supplier_name, s.known_in_sap AS s_known FROM submissions sub
      JOIN suppliers s ON s.id = sub.supplier_id WHERE sub.status IN ('approved', 'pending') ORDER BY sub.id`)) {
    push({
      kind: 'submission', id: Number(r.id), ref: `S${r.id}`, supplierId: Number(r.supplier_id), supplierName: r.supplier_name,
      supplierKnownInSap: !!r.s_known, material: r.material, price: D(r.price), currency: r.currency, per: Number(r.per),
      date: r.effective_date, oldPrice: r.previous_price === null ? null : D(r.previous_price), reason: r.reason, status: r.status,
      afterCosting: true, source: null, submittedAt: r.submitted_at, reviewedAt: r.reviewed_at,
    })
  }
  for (const list of points.values()) {
    // oldest first; on the same date a submission comes after the SAP record it replaces
    const rank = { legacy: 0, sap: 1, submission: 2 }
    list.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || rank[a.kind] - rank[b.kind])
  }
  return { costingDate: costing ?? '9999-12-31', fx, points }
}

/** MYR per 1 unit of the currency, at the latest rate valid on or before the date. */
export function fxRate(data: Pick<CostingData, 'fx'>, currency: string | null, on: string): Decimal | null {
  if (currency === 'MYR') return D(1)
  if (!currency) return null
  let best: Decimal | null = null
  for (const r of data.fx.get(currency) ?? []) if (r.date <= on) best = r.rate
  return best
}

/** Does this price point count on this date? */
export function counts(p: PricePoint, on: string, costingDate: string, opts: CostingOptions = {}): boolean {
  if (p.price === null || p.date === null || p.date > on) return false
  if (p.kind === 'legacy') return false // history and reasons only; SAP's records carry the price
  if (p.kind === 'sap') return !p.validTo || on <= p.validTo || on > costingDate
  if (opts.ignoreSubmissions) return false
  return p.status === 'approved' || (!!opts.includePending && p.status === 'pending')
}

/** For each supplier, the latest price point that counts on the date. */
export function validPrices(points: PricePoint[], on: string, costingDate: string, opts: CostingOptions = {}): Map<number, PricePoint> {
  const latest = new Map<number, PricePoint>()
  for (const p of points) {
    if (!counts(p, on, costingDate, opts)) continue
    const cur = latest.get(p.supplierId)
    if (!cur || p.date! >= cur.date!) latest.set(p.supplierId, p)
  }
  return latest
}

export interface SupplierPrice {
  supplierId: number
  supplierName: string
  point: PricePoint
  fxRate: Decimal
  myrPerPiece: Decimal
}

export interface UnitCost {
  material: string
  on: string
  unitCost: Decimal | null
  suppliers: SupplierPrice[]
  issues: string[]
}

export const roundUnit = (v: Decimal) => v.toDecimalPlaces(5, Decimal.ROUND_HALF_UP)

export function unitCost(data: CostingData, material: string, on: string, opts: CostingOptions = {}): UnitCost {
  const result: UnitCost = { material, on, unitCost: null, suppliers: [], issues: [] }
  for (const p of validPrices(data.points.get(material) ?? [], on, data.costingDate, opts).values()) {
    const rate = fxRate(data, p.currency, on)
    if (rate === null) {
      result.issues.push(`no exchange rate for ${p.currency} on ${on}`)
      continue
    }
    result.suppliers.push({
      supplierId: p.supplierId, supplierName: p.supplierName, point: p, fxRate: rate,
      myrPerPiece: p.price!.div(p.per || 1).times(rate),
    })
  }
  if (result.suppliers.length) {
    const total = result.suppliers.reduce((acc, s) => acc.plus(s.myrPerPiece), ZERO)
    result.unitCost = roundUnit(total.div(result.suppliers.length))
  } else {
    result.issues.push(`no supplier price valid on ${on}`)
  }
  return result
}

/** qty x unit cost rounded to 4 places, the way the legacy system rounds it (binary float). */
export function lineValue(qty: Decimal | null, unit: Decimal | null): Decimal | null {
  if (qty === null || unit === null) return null
  const f = Number(qty.toString()) * Number(unit.toString())
  // toPrecision gives the exact decimal expansion of the binary number; round half-even like Python's round()
  return D(f.toPrecision(60)).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN)
}

export interface CostedLine { material: string; qty: Decimal; unit: UnitCost; value: Decimal | null }

export function costProduct(data: CostingData, lines: { material: string; qty: Decimal }[], on: string, opts: CostingOptions = {}) {
  const out: CostedLine[] = lines.map((l) => {
    const unit = unitCost(data, l.material, on, opts)
    return { material: l.material, qty: l.qty, unit, value: lineValue(l.qty, unit.unitCost) }
  })
  const total = out.reduce((acc, l) => acc.plus(l.value ?? ZERO), ZERO)
  return { lines: out, total, complete: out.every((l) => l.value !== null) }
}

/** Is the per-piece MYR price of a new offer far from the supplier's latest price? */
export function changePct(newPerPieceMyr: Decimal, oldPerPieceMyr: Decimal | null): Decimal | null {
  if (!oldPerPieceMyr || oldPerPieceMyr.isZero()) return null
  return newPerPieceMyr.minus(oldPerPieceMyr).div(oldPerPieceMyr).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}
