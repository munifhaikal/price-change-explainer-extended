/**
 * The submission workflow (PR-8): a supplier submits a price with a reason -> pending -> the
 * item manager approves or rejects it (a rejection needs a reason) -> an approved price takes
 * effect on its effective date and becomes the supplier's latest price for that item ->
 * the item manager exports approved prices to key into SAP (PR-9).
 *
 * Every step is checked here on the server (PR-7): a supplier only ever reads or changes rows
 * of its own supplier id, whatever the browser sends.
 */
import { all, get, run, tx, type DB, type Row } from '../db'
import { judge, reasonProblem } from '../legacy/remarks'
import { addDays, isIsoDate, nowIso, sapDate, todayKL } from '../utils/dates'
import type { Decimal} from '../utils/money';
import { CURRENCIES, D, dstr } from '../utils/money'
import { changePct, fxRate, loadCostingData, validPrices } from './costing'
import { AppError, audit, notFound, notify, requireRole, requireSupplier, type Actor, type RequestMeta } from './core'

export const PRICE_UNITS = [1, 100, 1000] as const

export interface SubmissionInput {
  material: string
  price: string
  currency: string
  per: number
  effectiveDate: string
  reason: string
  clientKey: string
}

export interface WorkflowSettings { largeChangePct: number }

export function displayStatus(s: Row, today = todayKL()): string {
  if (s.status === 'approved') return s.effective_date <= today ? 'in effect' : 'approved'
  return s.status
}

function shape(s: Row, today = todayKL()) {
  return {
    id: Number(s.id), ref: `S${s.id}`, supplierId: Number(s.supplier_id), supplierName: s.supplier_name ?? null,
    supplierKnownInSap: s.supplier_known === undefined ? null : !!s.supplier_known,
    material: s.material, itemDescription: s.item_description ?? null, price: s.price, currency: s.currency, per: Number(s.per),
    effectiveDate: s.effective_date, reason: s.reason, reasonStatus: s.reason_status, status: s.status,
    displayStatus: displayStatus(s, today), previousPrice: s.previous_price, previousCurrency: s.previous_currency,
    previousPer: s.previous_per, changePct: s.change_pct, flagged: !!s.flagged, flagReasons: JSON.parse(s.flag_reasons || '[]') as string[],
    submittedAt: s.submitted_at, reviewedAt: s.reviewed_at, reviewReason: s.review_reason, reviewerName: s.reviewer_name ?? null,
    sapStatus: s.sap_status,
  }
}
export type SubmissionView = ReturnType<typeof shape>

const SELECT = `SELECT s.*, sup.name AS supplier_name, sup.known_in_sap AS supplier_known, i.description AS item_description,
  r.name AS reviewer_name FROM submissions s JOIN suppliers sup ON sup.id = s.supplier_id
  JOIN items i ON i.material = s.material LEFT JOIN users r ON r.id = s.reviewed_by`

/** Items this supplier supplies (from the SAP price records and the price lists), with today's price. */
export function supplierItems(db: DB, actor: Actor) {
  const a = requireSupplier(actor)
  const data = loadCostingData(db)
  const today = todayKL()
  const on = today > data.costingDate ? today : data.costingDate
  return all(db, `SELECT si.material, i.description, i.uom, i.known_in_sap AS item_known, si.known_in_sap AS pair_known,
      (SELECT count(*) FROM submissions s WHERE s.supplier_id = si.supplier_id AND s.material = si.material AND s.status = 'pending') AS pending
      FROM supplier_items si JOIN items i ON i.material = si.material WHERE si.supplier_id = ? ORDER BY si.material`, a.supplierId)
    .map((r) => {
      const latest = validPrices(data.points.get(r.material) ?? [], on, data.costingDate).get(a.supplierId)
      return {
        material: r.material, description: r.description, uom: r.uom, knownInSap: !!r.item_known && !!r.pair_known,
        pending: Number(r.pending),
        latest: latest?.price ? { price: latest.price.toFixed(), currency: latest.currency, per: latest.per, since: latest.date, ref: latest.ref } : null,
      }
    })
}

export function validateBusiness(input: SubmissionInput, today = todayKL()): string[] {
  const errors: string[] = []
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(input.price) || D(input.price).lte(0)) errors.push('Enter a price above zero, with at most 6 decimals.')
  if (!(CURRENCIES as readonly string[]).includes(input.currency)) errors.push('Choose a currency from the list.')
  if (!(PRICE_UNITS as readonly number[]).includes(input.per)) errors.push('Price per must be 1, 100 or 1000 units.')
  if (!isIsoDate(input.effectiveDate)) errors.push('Enter the effective date as a calendar date.')
  else if (input.effectiveDate < addDays(today, -31)) errors.push('The effective date is more than a month in the past. Contact the item manager for back-dated prices.')
  else if (input.effectiveDate > addDays(today, 550)) errors.push('The effective date is too far ahead (more than 18 months).')
  const rp = reasonProblem(input.reason)
  if (rp) errors.push(rp)
  return errors
}

export function createSubmission(db: DB, actor: Actor, input: SubmissionInput, settings: WorkflowSettings, meta: RequestMeta = {}) {
  const a = requireSupplier(actor)
  const today = todayKL()
  // Idempotency: the same form sent twice (double click, retry) returns the first submission.
  const again = get(db, `${SELECT} WHERE s.client_key = ?`, input.clientKey)
  if (again) {
    if (Number(again.supplier_id) !== a.supplierId) throw new AppError(409, 'This form was already used. Reload the page.', 'duplicate')
    return { submission: shape(again, today), duplicate: true }
  }
  const pair = get(db, 'SELECT si.*, i.known_in_sap AS item_known FROM supplier_items si JOIN items i ON i.material = si.material WHERE si.supplier_id = ? AND si.material = ?', a.supplierId, input.material)
  if (!pair) throw new AppError(403, 'You can only submit prices for items your company supplies.', 'not_your_item')
  const errors = validateBusiness(input, today)
  if (errors.length) throw new AppError(400, errors.join(' '), 'invalid', errors)
  if (get(db, `SELECT 1 FROM submissions WHERE supplier_id = ? AND material = ? AND effective_date = ? AND status = 'pending'`, a.supplierId, input.material, input.effectiveDate)) {
    throw new AppError(409, 'You already have a submission waiting for approval for this item and date. Withdraw it first if you want to change it.', 'duplicate_pending')
  }
  const price = D(input.price)
  if (get(db, `SELECT 1 FROM submissions WHERE supplier_id = ? AND material = ? AND effective_date = ? AND status = 'approved' AND price = ? AND currency = ? AND per = ?`,
    a.supplierId, input.material, input.effectiveDate, dstr(price), input.currency, input.per)) {
    throw new AppError(409, 'This exact price was already approved for this item and date.', 'duplicate_approved')
  }

  // Compare with the supplier's latest price, per piece in MYR, at the effective date's rate.
  const data = loadCostingData(db)
  const on = input.effectiveDate > data.costingDate ? input.effectiveDate : data.costingDate
  const previous = validPrices(data.points.get(input.material) ?? [], addDays(on, -1) >= data.costingDate ? addDays(on, -1) : data.costingDate, data.costingDate).get(a.supplierId) ?? null
  const rateNew = fxRate(data, input.currency, on)
  const rateOld = previous ? fxRate(data, previous.currency, on) : null
  const newMyr = rateNew ? price.div(input.per).times(rateNew) : null
  const oldMyr = previous?.price && rateOld ? previous.price.div(previous.per).times(rateOld) : null
  const change = newMyr && oldMyr ? changePct(newMyr, oldMyr) : null
  const dir = change ? (change.gt(0) ? 'up' : change.lt(0) ? 'down' : 'same') : 'unknown'
  const verdict = judge(input.reason, dir)

  const flags: string[] = []
  if (change && change.abs().gt(settings.largeChangePct)) flags.push(`Large change: ${change.gt(0) ? '+' : ''}${change.toFixed()}% from the latest price (limit ${settings.largeChangePct}%).`)
  if (!previous) flags.push('No earlier price from this supplier for this item.')
  if (!rateNew) flags.push(`No SAP exchange rate for ${input.currency}; the change could not be measured.`)
  if (previous && previous.currency !== input.currency) flags.push(`Currency changed from ${previous.currency} to ${input.currency}.`)
  if (verdict.status === 'vague') flags.push('The reason is vague: it says the price changed but not why.')
  if (verdict.status === 'suspicious') flags.push('The reason contains text that reads like instructions to an AI. It will never be used as a reason.')
  if (verdict.contradicts) flags.push(`The reason does not fit a price that went ${dir}.`)
  if (dir === 'same') flags.push('The price is the same as the latest price.')
  if (!pair.known_in_sap) flags.push('SAP has no price record for this supplier and item yet: create the info record in SAP when entering it.')
  const supplier = get(db, 'SELECT * FROM suppliers WHERE id = ?', a.supplierId)!
  if (!supplier.known_in_sap) flags.push('This supplier is not a vendor in SAP (LFA1): the vendor must be created in SAP first.')
  if (!pair.item_known) flags.push('This item is not in SAP (MARA).')
  if (input.effectiveDate < today) flags.push('The effective date is in the past.')
  const bigFlag = flags.some((f) => f.startsWith('Large change') || f.startsWith('The reason') || f.includes('not a vendor') || f.includes('not in SAP') || f.includes('Currency changed'))

  const id = tx(db, () => {
    const newId = run(db, `INSERT INTO submissions (supplier_id, material, price, currency, per, effective_date, reason, reason_status, status,
      previous_price, previous_currency, previous_per, change_pct, flagged, flag_reasons, submitted_by, submitted_at, client_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    a.supplierId, input.material, dstr(price), input.currency, input.per, input.effectiveDate, input.reason.trim(), verdict.status,
    previous?.price ? previous.price.toFixed() : null, previous?.currency ?? null, previous?.per ?? null, change ? change.toFixed() : null,
    bigFlag ? 1 : 0, JSON.stringify(flags), a.id, nowIso(), input.clientKey).lastInsertRowid
    audit(db, a, 'submission_created', 'submission', newId, {
      old: previous?.price ? { price: previous.price.toFixed(), currency: previous.currency, per: previous.per } : null,
      new: { material: input.material, price: dstr(price), currency: input.currency, per: input.per, effectiveDate: input.effectiveDate },
      reason: input.reason.trim(),
    }, meta)
    notify(db, { role: 'item_manager' }, `New price submission S${newId}${bigFlag ? ' (flagged)' : ''}`,
      `${supplier.name} submitted ${input.currency} ${dstr(price)} per ${input.per} for item ${input.material}, effective ${input.effectiveDate}.`, '/manager')
    return newId
  })
  return { submission: shape(get(db, `${SELECT} WHERE s.id = ?`, id)!, today), duplicate: false }
}

export function listOwnSubmissions(db: DB, actor: Actor) {
  const a = requireSupplier(actor)
  const today = todayKL()
  return all(db, `${SELECT} WHERE s.supplier_id = ? ORDER BY s.submitted_at DESC, s.id DESC`, a.supplierId).map((s) => shape(s, today))
}

export function withdrawSubmission(db: DB, actor: Actor, id: number, meta: RequestMeta = {}) {
  const a = requireSupplier(actor)
  const s = get(db, 'SELECT * FROM submissions WHERE id = ? AND supplier_id = ?', id, a.supplierId)
  if (!s) throw notFound('No such submission.') // another supplier's id looks exactly like a missing one
  if (s.status !== 'pending') throw new AppError(409, 'Only a submission waiting for approval can be withdrawn.', 'not_pending')
  tx(db, () => {
    run(db, `UPDATE submissions SET status = 'withdrawn', reviewed_at = ? WHERE id = ?`, nowIso(), id)
    audit(db, a, 'submission_withdrawn', 'submission', id, { old: { status: 'pending' }, new: { status: 'withdrawn' } }, meta)
  })
  return shape(get(db, `${SELECT} WHERE s.id = ?`, id)!)
}

export function managerQueue(db: DB, actor: Actor, filter: { status?: string } = {}) {
  requireRole(actor, 'item_manager', 'admin')
  const today = todayKL()
  const status = filter.status ?? 'pending'
  const where = status === 'all' ? '' : status === 'decided' ? `WHERE s.status IN ('approved', 'rejected')` : 'WHERE s.status = ?'
  const params = status === 'all' || status === 'decided' ? [] : [status]
  const order = status === 'pending' ? 's.flagged DESC, s.submitted_at ASC' : 'coalesce(s.reviewed_at, s.submitted_at) DESC'
  return all(db, `${SELECT} ${where} ORDER BY ${order} LIMIT 500`, ...params).map((s) => shape(s, today))
}

export function getSubmission(db: DB, actor: Actor, id: number) {
  const s = get(db, `${SELECT} WHERE s.id = ?`, id)
  if (!s) throw notFound('No such submission.')
  if (actor.role === 'supplier' && Number(s.supplier_id) !== actor.supplierId) throw notFound('No such submission.')
  if (!['supplier', 'item_manager', 'admin', 'procurement'].includes(actor.role)) throw notFound()
  return shape(s)
}

export function decide(db: DB, actor: Actor, id: number, decision: 'approve' | 'reject', note: string | undefined, meta: RequestMeta = {}) {
  const a = requireRole(actor, 'item_manager')
  const s = get(db, `${SELECT} WHERE s.id = ?`, id)
  if (!s) throw notFound('No such submission.')
  if (s.status !== 'pending') throw new AppError(409, `This submission is already ${s.status}.`, 'not_pending')
  const reason = (note ?? '').trim()
  if (decision === 'reject' && reason.length < 5) throw new AppError(400, 'Give the supplier a reason for the rejection (at least 5 characters).', 'reason_required')
  const now = nowIso()
  const status = decision === 'approve' ? 'approved' : 'rejected'
  tx(db, () => {
    run(db, 'UPDATE submissions SET status = ?, reviewed_by = ?, reviewed_at = ?, review_reason = ? WHERE id = ? AND status = ?', status, a.id, now, reason || null, id, 'pending')
    audit(db, a, `submission_${status}`, 'submission', id, { old: { status: 'pending' }, new: { status }, reason: reason || null }, meta)
    if (decision === 'approve') {
      audit(db, a, 'price_change', 'supplier_item', `${s.supplier_id}:${s.material}`, {
        old: s.previous_price ? { price: s.previous_price, currency: s.previous_currency, per: s.previous_per } : null,
        new: { price: s.price, currency: s.currency, per: Number(s.per), effectiveDate: s.effective_date, submission: `S${id}` },
        reason: s.reason,
      }, meta)
    }
    for (const u of all(db, 'SELECT id FROM users WHERE supplier_id = ? AND disabled = 0', s.supplier_id)) {
      notify(db, { userId: Number(u.id) }, `Submission S${id} ${status}`,
        decision === 'approve'
          ? `Your price ${s.currency} ${s.price} per ${s.per} for item ${s.material} was approved and takes effect on ${s.effective_date}.`
          : `Your price for item ${s.material} was rejected: ${reason}`, '/supplier/history')
    }
  })
  return shape(get(db, `${SELECT} WHERE s.id = ?`, id)!)
}

// ---------- export for SAP (the legacy system stays in step without us writing to it) ----------

/** CSV-injection safe: a cell starting with = + - @ (or tab/CR) is prefixed with an apostrophe. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const sapCode = (code: string | null, width: number) => (code ? code.padStart(width, '0') : '')
const sapDecimal = (v: string) => v.replace('.', ',')

export function createSapExport(db: DB, actor: Actor, meta: RequestMeta = {}) {
  const a = requireRole(actor, 'item_manager')
  const rows = all(db, `SELECT s.*, sup.vendor_code, sup.name AS supplier_name, i.description AS item_description, i.uom, r.name AS reviewer_name
      FROM submissions s JOIN suppliers sup ON sup.id = s.supplier_id JOIN items i ON i.material = s.material LEFT JOIN users r ON r.id = s.reviewed_by
      WHERE s.status = 'approved' AND s.sap_status = 'not_exported' ORDER BY s.effective_date, s.id`)
  if (!rows.length) throw new AppError(409, 'There are no approved prices waiting to be exported.', 'nothing_to_export')
  const header = ['Vendor', 'Vendor name', 'Material', 'Material description', 'Net price', 'Crcy', 'Per', 'UoM', 'Valid from', 'Reason', 'Submission', 'Approved by', 'Approved on', 'Note']
  const lines = [
    'Approved supplier prices for entry into SAP (ME11/ME12 info records)',
    `Created: ${nowIso()}   Rows: ${rows.length}   Source: Price Change Explainer Extended`,
    '',
    header.join(';'),
    ...rows.map((r) => [
      sapCode(r.vendor_code, 10), r.supplier_name, sapCode(r.material, 18), r.item_description, sapDecimal(D(r.price).toFixed(Math.max(2, D(r.price).decimalPlaces()))),
      r.currency, r.per, r.uom ?? 'EA', sapDate(r.effective_date), r.reason, `S${r.id}`, r.reviewer_name ?? '', r.reviewed_at ? sapDate(r.reviewed_at.slice(0, 10)) : '',
      r.vendor_code ? '' : 'Vendor not in SAP: create the vendor first',
    ].map(csvCell).join(';')),
  ]
  const content = lines.join('\r\n') + '\r\n'
  const stamp = nowIso().replace(/[-:]/g, '').slice(0, 15)
  const fileName = `SAP_PRICE_UPDATE_${stamp}.csv`
  const id = tx(db, () => {
    const exportId = run(db, 'INSERT INTO sap_exports (created_at, created_by, file_name, row_count, content) VALUES (?, ?, ?, ?, ?)',
      nowIso(), a.id, fileName, rows.length, content).lastInsertRowid
    for (const r of rows) run(db, `UPDATE submissions SET sap_status = 'exported', sap_export_id = ? WHERE id = ?`, exportId, r.id)
    audit(db, a, 'sap_export_created', 'sap_export', exportId, { new: { file: fileName, rows: rows.length, submissions: rows.map((r) => `S${r.id}`) } }, meta)
    return exportId
  })
  return { id, fileName, rowCount: rows.length, content }
}

export function listSapExports(db: DB, actor: Actor) {
  requireRole(actor, 'item_manager', 'admin')
  return all(db, `SELECT e.id, e.created_at, e.file_name, e.row_count, u.name AS created_by_name FROM sap_exports e
    JOIN users u ON u.id = e.created_by ORDER BY e.id DESC LIMIT 100`)
}

export function getSapExport(db: DB, actor: Actor, id: number) {
  requireRole(actor, 'item_manager', 'admin')
  const e = get(db, 'SELECT * FROM sap_exports WHERE id = ?', id)
  if (!e) throw notFound('No such export.')
  return e
}

export function markEnteredInSap(db: DB, actor: Actor, exportId: number, meta: RequestMeta = {}) {
  const a = requireRole(actor, 'item_manager')
  const e = get(db, 'SELECT * FROM sap_exports WHERE id = ?', exportId)
  if (!e) throw notFound('No such export.')
  const n = tx(db, () => {
    const r = run(db, `UPDATE submissions SET sap_status = 'in_sap' WHERE sap_export_id = ? AND sap_status = 'exported'`, exportId)
    audit(db, a, 'sap_entry_confirmed', 'sap_export', exportId, { new: { rows: r.changes } }, meta)
    return r.changes
  })
  return { updated: n }
}

export type { Decimal }
