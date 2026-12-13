/**
 * Procurement's comparison for one product, computed in code (the AI only explains it):
 *
 *   last year's BOM (Old Product Bom sheet)  ->  today's SAP cost (CS03)  ->  re-costed with
 *   the prices approved in this system (on a chosen date)
 *
 * For each item: line cost in each of the three, the change in MYR and %, its share of the
 * product's total change, each supplier's price at each point, and every price change with
 * the reason behind it: price-list remarks for changes already in SAP (cited L12, with file,
 * sheet and row) and supplier submissions for changes since (cited S5, with supplier and date).
 * Before anything else the re-costing is checked to reproduce today's CS03 cost.
 */
import { all, get, type DB } from '../db'
import { judge } from '../legacy/remarks'
import type { Decimal} from '../utils/money';
import { D, ZERO, direction, dstr, pct } from '../utils/money'
import { costProduct, fxRate, lineValue, loadCostingData, unitCost, validPrices, type CostingData, type CostingOptions, type PricePoint } from './costing'

export interface ReasonEvent {
  ref: string
  kind: 'legacy' | 'submission'
  id: number
  supplierId: number
  supplier: string
  date: string
  currency: string | null
  oldPrice: string | null
  newPrice: string | null
  per: number
  pct: string | null
  direction: string
  reason: string
  reasonStatus: string
  uncertain: boolean
  contradicts: boolean
  note: string
  status: string // 'history', 'no_reply', 'approved', 'pending'
  window: 'last_year_to_sap' | 'since_sap'
  source: { file: string; sheet: string; row: number } | null
  submittedAt: string | null
}

export interface SupplierLine {
  supplierId: number
  supplier: string
  knownInSap: boolean
  old: string | null
  sap: string | null
  recost: string | null
  oldMyr: string | null
  sapMyr: string | null
  recostMyr: string | null
  status: string
  exchangeRateEffect: boolean
  conflict: string | null
}

export interface ItemRow {
  material: string
  description: string
  status: 'changed' | 'unchanged' | 'added' | 'removed'
  qty: string | null
  qtyOld: string | null
  old: { unit: string | null; value: string }
  sap: { unit: string | null; value: string; reproduced: boolean }
  recost: { unit: string | null; value: string }
  changeSinceLastYear: string
  changeSinceSap: string
  changeLastYearToSap: string
  pctSinceLastYear: string | null
  shareOfChange: string | null
  shareSinceSap: string | null
  direction: string
  suppliers: SupplierLine[]
  events: ReasonEvent[]
  flags: { kind: string; message: string }[]
}

export interface ProductComparison {
  product: string
  description: string
  dates: { old: string | null; sap: string; recost: string }
  totals: { old: string; sap: string; baseline: string; recost: string }
  sapTotalFromExport: string | null
  oldTotalFromSheet: string | null
  reproducesSap: boolean
  change: {
    sinceLastYear: string; pctSinceLastYear: string | null
    sinceSap: string; pctSinceSap: string | null
    lastYearToSap: string; pctLastYearToSap: string | null
    direction: string
  }
  includePending: boolean
  items: ItemRow[]
  flags: { kind: string; message: string; material: string | null }[]
  sources: { oldBom: string | null; sapBom: string | null }
}

const fmt = (v: Decimal | null | undefined) => (v === null || v === undefined ? null : dstr(v))

/** Price changes in a window, oldest first, each with the reason judged in code. */
function eventsFor(points: PricePoint[], after: string | null, until: string, window: ReasonEvent['window'], includePending: boolean): ReasonEvent[] {
  const out: ReasonEvent[] = []
  const previous = new Map<number, PricePoint>()
  const relevant = points.filter((p) => p.date && (p.kind === 'legacy' || p.kind === 'submission'))
  for (const p of relevant) {
    const before = previous.get(p.supplierId)
    const countsAsPrice = p.price !== null && (p.kind === 'legacy' ? p.status === 'history' : p.status === 'approved' || (includePending && p.status === 'pending'))
    if (p.kind === 'legacy' && p.afterCosting) continue
    const inWindow = (after === null || p.date! > after) && p.date! <= until
    if (countsAsPrice) previous.set(p.supplierId, p)
    if (!inWindow) continue
    if (p.kind === 'submission' && !countsAsPrice) continue
    if (window === 'since_sap' && p.kind !== 'submission') continue
    if (window === 'last_year_to_sap' && p.kind !== 'legacy') continue
    const oldPrice = p.oldPrice ?? (before?.price ?? null)
    const comparable = p.price && oldPrice && (!before || before.currency === p.currency) && (!before || before.per === p.per)
    const delta = comparable ? p.price!.minus(oldPrice!) : null
    const dir = delta ? direction(delta) : (!before && p.price ? 'new' : 'unknown')
    const verdict = judge(p.reason, ['up', 'down', 'same'].includes(dir) ? dir : 'unknown')
    let status: string = verdict.status
    let note = verdict.note
    if (dir === 'same' && verdict.status !== 'none' && verdict.status !== 'suspicious') {
      status = 'no change'
      note = 'price did not change on this date'
    }
    if (p.status === 'no_reply') note = 'no reply yet from supplier; ' + note
    if (p.kind === 'submission' && p.status === 'pending') note = 'NOT APPROVED YET; ' + note
    out.push({
      ref: p.ref, kind: p.kind as 'legacy' | 'submission', id: p.id, supplierId: p.supplierId, supplier: p.supplierName, date: p.date!,
      currency: p.currency, oldPrice: fmt(oldPrice), newPrice: fmt(p.price), per: p.per,
      pct: comparable ? fmt(pct(oldPrice, p.price)) : null, direction: dir, reason: p.reason, reasonStatus: status,
      uncertain: verdict.uncertain, contradicts: verdict.contradicts, note, status: p.status, window, source: p.source,
      submittedAt: p.submittedAt,
    })
  }
  return out
}

export interface CompareOptions { recostDate?: string | null; includePending?: boolean; data?: CostingData }

/** Default re-cost date: the latest effective date of an approved price for this product, or SAP's costing date. */
export function defaultRecostDate(db: DB, product: string, sapDate: string, includePending = false): string {
  const statuses = includePending ? `('approved','pending')` : `('approved')`
  const r = get(db, `SELECT max(s.effective_date) d FROM submissions s JOIN bom_lines b ON b.material = s.material
     WHERE b.product = ? AND s.status IN ${statuses}`, product)
  return r?.d && r.d > sapDate ? r.d : sapDate
}

export function compareProduct(db: DB, product: string, opts: CompareOptions = {}): ProductComparison | null {
  const p = get(db, 'SELECT * FROM products WHERE material = ?', product)
  if (!p) return null
  const data = opts.data ?? loadCostingData(db)
  const includePending = !!opts.includePending
  const sapDate: string = p.sap_costing_date ?? data.costingDate
  const recostDate = opts.recostDate && opts.recostDate >= sapDate ? opts.recostDate : defaultRecostDate(db, product, sapDate, includePending)
  const oldDate: string | null = p.old_costing_date
  const costOpts: CostingOptions = { includePending }

  const bom = all(db, 'SELECT * FROM bom_lines WHERE product = ? ORDER BY item_no', product)
  const oldLines = all(db, 'SELECT * FROM old_bom_lines WHERE product = ?', product)
  const oldBy = new Map(oldLines.map((l) => [l.material, l]))
  const newBy = new Map(bom.map((l) => [l.material, l]))
  const oldFx: Record<string, string> = p.old_fx_json ? JSON.parse(p.old_fx_json) : {}
  const oldRate = (cur: string | null) => (cur === 'MYR' ? D(1) : cur && oldFx[cur] ? D(oldFx[cur]) : (cur && oldDate ? fxRate(data, cur, oldDate) : null))

  const lines = bom.map((l) => ({ material: l.material as string, qty: D(l.qty) }))
  const baseline = costProduct(data, lines, sapDate, { ignoreSubmissions: true })
  const recost = costProduct(data, lines, recostDate, costOpts)

  const importFlags = all(db, `SELECT kind, material, message FROM import_flags WHERE run_id = (SELECT max(id) FROM import_runs WHERE status = 'ok')`)
  const materials = new Set([...newBy.keys(), ...oldBy.keys()])
  const flags: ProductComparison['flags'] = importFlags
    .filter((f) => (f.material === null ? false : materials.has(f.material)) && f.kind !== 'next_year_quotes')
    .map((f) => ({ kind: f.kind, message: f.message, material: f.material }))

  const items: ItemRow[] = []
  for (const material of [...newBy.keys(), ...[...oldBy.keys()].filter((m) => !newBy.has(m))]) {
    const nl = newBy.get(material)
    const ol = oldBy.get(material)
    const bl = baseline.lines.find((x) => x.material === material)
    const rl = recost.lines.find((x) => x.material === material)
    const oldValue = ol?.value ? D(ol.value) : ZERO
    const sapValue = nl?.sap_value ? D(nl.sap_value) : ZERO
    const recostValue = rl?.value ?? (nl ? sapValue : ZERO)
    const reproduced = !nl || (bl?.value ? bl.value.eq(sapValue) : false)
    const status: ItemRow['status'] = !ol ? 'added' : !nl ? 'removed' : recostValue.eq(oldValue) ? 'unchanged' : 'changed'
    const points = data.points.get(material) ?? []

    // supplier by supplier: price last year, in SAP today, and on the re-cost date
    const atOld = oldDate ? validPrices(points, oldDate, data.costingDate, { ignoreSubmissions: true }) : new Map<number, PricePoint>()
    const atSap = validPrices(points, sapDate, data.costingDate, { ignoreSubmissions: true })
    const atNew = validPrices(points, recostDate, data.costingDate, costOpts)
    const ids = [...new Set([...atNew.keys(), ...atSap.keys(), ...atOld.keys()])]
    const suppliers: SupplierLine[] = ids.map((id) => {
      const o = atOld.get(id), s = atSap.get(id), n = atNew.get(id)
      const ref = n ?? s ?? o!
      const label = (x?: PricePoint) => (x && x.price ? `${x.currency} ${x.price.toFixed()} per ${x.per}` : null)
      const myr = (x: PricePoint | undefined, rate: Decimal | null) => (x && x.price && rate ? x.price.div(x.per || 1).times(rate) : null)
      const oM = myr(o, o ? oldRate(o.currency) : null)
      const sM = myr(s, s ? fxRate(data, s.currency, sapDate) : null)
      const nM = myr(n, n ? fxRate(data, n.currency, recostDate) : null)
      const samePrice = (a?: PricePoint, b?: PricePoint) => !!a && !!b && a.currency === b.currency && a.price!.div(a.per).eq(b.price!.div(b.per))
      let st = 'unchanged'
      if (!o && (s || n)) st = 'new supplier'
      else if (o && !n) st = 'dropped'
      else if (!samePrice(o, n)) st = 'changed'
      else if (oM && nM && !oM.eq(nM)) st = 'exchange rate only'
      const rOld = o ? oldRate(o.currency) : null
      const rNew = n ? fxRate(data, n.currency, recostDate) : null
      const exchangeRateEffect = !!(o && n && o.currency === n.currency && o.currency !== 'MYR' && rOld && rNew && !rOld.eq(rNew))
      return {
        supplierId: id, supplier: ref.supplierName, knownInSap: ref.supplierKnownInSap, old: label(o), sap: label(s), recost: label(n),
        oldMyr: oM ? oM.toDecimalPlaces(5).toFixed() : null, sapMyr: sM ? sM.toDecimalPlaces(5).toFixed() : null,
        recostMyr: nM ? nM.toDecimalPlaces(5).toFixed() : null, status: st, exchangeRateEffect, conflict: s?.conflict ?? null,
      }
    })

    const events = [
      ...eventsFor(points, oldDate, sapDate, 'last_year_to_sap', includePending),
      ...eventsFor(points, sapDate, recostDate, 'since_sap', includePending),
    ]
    const itemFlags = flags.filter((f) => f.material === material).map(({ kind, message }) => ({ kind, message }))
    if (nl && !reproduced) itemFlags.push({ kind: 'cost_mismatch', message: `re-costing gives ${bl?.value?.toFixed() ?? 'no value'} for today's SAP line value ${nl.sap_value}; check the SAP price records` })
    if (ol && nl && ol.qty && !D(ol.qty).eq(D(nl.qty))) itemFlags.push({ kind: 'qty_changed', message: `quantity changed from ${ol.qty} to ${nl.qty}` })
    if (rl && rl.unit.issues.length) itemFlags.push(...rl.unit.issues.map((m) => ({ kind: 'costing_issue', message: m })))
    for (const s of suppliers) if (!s.knownInSap) itemFlags.push({ kind: 'supplier_not_in_sap', message: `${s.supplier} is not a vendor in SAP` })

    items.push({
      material, description: (nl?.description || ol?.description || '') as string, status,
      qty: nl?.qty ?? null, qtyOld: ol?.qty ?? null,
      old: { unit: ol?.unit_cost ?? null, value: oldValue.toFixed() },
      sap: { unit: nl?.sap_unit_cost ?? null, value: sapValue.toFixed(), reproduced },
      recost: { unit: fmt(rl?.unit.unitCost ?? null), value: recostValue.toFixed() },
      changeSinceLastYear: recostValue.minus(oldValue).toFixed(),
      changeSinceSap: recostValue.minus(sapValue).toFixed(),
      changeLastYearToSap: sapValue.minus(oldValue).toFixed(),
      pctSinceLastYear: fmt(pct(oldValue, recostValue)),
      shareOfChange: null, shareSinceSap: null,
      direction: direction(recostValue.minus(oldValue)),
      suppliers, events, flags: itemFlags,
    })
  }

  const sum = (f: (i: ItemRow) => string) => items.reduce((a, i) => a.plus(D(f(i))), ZERO)
  const oldTotal = sum((i) => i.old.value)
  const sapTotal = sum((i) => i.sap.value)
  const recostTotal = sum((i) => i.recost.value)
  const dYear = recostTotal.minus(oldTotal)
  const dSap = recostTotal.minus(sapTotal)
  for (const i of items) {
    i.shareOfChange = dYear.isZero() ? null : D(i.changeSinceLastYear).div(dYear).times(100).toDecimalPlaces(1).toFixed()
    i.shareSinceSap = dSap.isZero() ? null : D(i.changeSinceSap).div(dSap).times(100).toDecimalPlaces(1).toFixed()
  }
  items.sort((a, b) => D(b.changeSinceLastYear).abs().cmp(D(a.changeSinceLastYear).abs()))

  const reproducesSap = baseline.complete && p.sap_total !== null && baseline.total.eq(D(p.sap_total)) && items.every((i) => i.sap.reproduced)
  if (!reproducesSap) flags.unshift({ kind: 'cost_mismatch', message: `Re-costing at ${sapDate} gives ${baseline.total.toFixed()} MYR but CS03 says ${p.sap_total}. Numbers below may not be reliable.`, material: null })
  if (p.old_total && !D(p.old_total).eq(oldTotal)) flags.push({ kind: 'old_total_mismatch', message: `Old BOM lines add up to ${oldTotal.toFixed()} but the sheet's total says ${p.old_total}`, material: null })
  if (!oldDate) flags.push({ kind: 'no_old_bom', message: `No Old Product Bom sheet for product ${product}: last year's cost is unknown`, material: null })

  return {
    product, description: p.description,
    dates: { old: oldDate, sap: sapDate, recost: recostDate },
    totals: { old: oldTotal.toFixed(), sap: sapTotal.toFixed(), baseline: baseline.total.toFixed(), recost: recostTotal.toFixed() },
    sapTotalFromExport: p.sap_total, oldTotalFromSheet: p.old_total, reproducesSap,
    change: {
      sinceLastYear: dYear.toFixed(), pctSinceLastYear: fmt(pct(oldTotal, recostTotal)),
      sinceSap: dSap.toFixed(), pctSinceSap: fmt(pct(sapTotal, recostTotal)),
      lastYearToSap: sapTotal.minus(oldTotal).toFixed(), pctLastYearToSap: fmt(pct(oldTotal, sapTotal)),
      direction: direction(dYear),
    },
    includePending, items, flags,
    sources: { oldBom: p.old_source, sapBom: bom[0]?.source_file ?? null },
  }
}

/** The latest price per supplier for an item today: what a supplier's new offer is compared with. */
export function latestPrice(data: CostingData, supplierId: number, material: string, on: string): PricePoint | null {
  return validPrices(data.points.get(material) ?? [], on, data.costingDate).get(supplierId) ?? null
}

export { unitCost, lineValue }
