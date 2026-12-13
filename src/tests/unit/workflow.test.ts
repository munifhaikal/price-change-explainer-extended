// The approval flow, who may do what (PR-7), and the append-only audit trail (PR-4).
import { beforeEach, describe, expect, it } from 'vitest'
import { all, get, type DB } from '../../server/db'
import { compareProduct } from '../../server/services/compare'
import { verifyAuditChain, type Actor } from '../../server/services/core'
import { createSapExport, createSubmission, decide, getSapExport, getSubmission, listOwnSubmissions, managerQueue, withdrawSubmission } from '../../server/services/submissions'
import { listUsers } from '../../server/services/users'
import { addDays, todayKL } from '../../server/utils/dates'
import { itemNotSuppliedBy, key, makeUser, sampleDb, twoSuppliers } from '../helpers'

let db: DB
let supA: Actor, supB: Actor, mgr: Actor, proc: Actor, admin: Actor
let itemA: string
const settings = { largeChangePct: 20 }
const input = (material: string, over: Record<string, unknown> = {}) => ({
  material, price: '9.99', currency: 'MYR', per: 1, effectiveDate: addDays(todayKL(), 5), reason: 'Copper price rose 7% on the LME in November.', clientKey: key(), ...over,
})

beforeEach(() => {
  db = sampleDb()
  const [a, b] = twoSuppliers(db)
  supA = makeUser(db, 'supplier', a!.supplierId); supB = makeUser(db, 'supplier', b!.supplierId)
  mgr = makeUser(db, 'item_manager'); proc = makeUser(db, 'procurement'); admin = makeUser(db, 'admin')
  itemA = a!.material
})

describe('approval flow', () => {
  it('submit, approve, re-cost and export for SAP', () => {
    const { submission } = createSubmission(db, supA, input(itemA), settings)
    expect(submission.status).toBe('pending')
    expect(managerQueue(db, mgr).map((s) => s.id)).toContain(submission.id)
    expect(get(db, `SELECT count(*) n FROM notifications WHERE role = 'item_manager' OR user_id = ?`, mgr.id)!.n).toBeGreaterThan(0)

    const approved = decide(db, mgr, submission.id, 'approve', 'agreed')
    expect(approved.status).toBe('approved')
    expect(get(db, 'SELECT count(*) n FROM notifications WHERE user_id = ?', supA.id)!.n).toBe(1)

    // the product using this item now re-costs with the approved price
    const product = String(get(db, 'SELECT product FROM bom_lines WHERE material = ? LIMIT 1', itemA)!.product)
    const c = compareProduct(db, product, { recostDate: addDays(todayKL(), 10) })!
    expect(c.items.find((i) => i.material === itemA)!.suppliers.some((s) => s.recost?.includes('9.99'))).toBe(true)
    const before = compareProduct(db, product, { recostDate: addDays(todayKL(), 1) })!
    expect(before.totals.recost).toBe(before.totals.sap) // not in effect yet the day before

    const ex = createSapExport(db, mgr)
    expect(ex.rowCount).toBe(1)
    const file = getSapExport(db, mgr, ex.id)
    expect(file.content).toMatch(/9,99/) // SAP decimal comma
  })

  it('rejecting needs a reason, and a decided submission cannot be decided again', () => {
    const { submission } = createSubmission(db, supA, input(itemA), settings)
    expect(() => decide(db, mgr, submission.id, 'reject', '')).toThrow(/reason/)
    decide(db, mgr, submission.id, 'reject', 'Price not agreed in the contract.')
    expect(() => decide(db, mgr, submission.id, 'approve', '')).toThrow(/already rejected/)
  })

  it('the same form sent twice makes one submission', () => {
    const body = input(itemA)
    const first = createSubmission(db, supA, body, settings)
    const again = createSubmission(db, supA, body, settings)
    expect(again.duplicate).toBe(true)
    expect(again.submission.id).toBe(first.submission.id)
  })

  it('refuses a second pending price for the same item and date', () => {
    createSubmission(db, supA, input(itemA), settings)
    expect(() => createSubmission(db, supA, input(itemA), settings)).toThrow()
  })

  it('flags a large change for the manager', () => {
    const { submission } = createSubmission(db, supA, input(itemA, { price: '999' }), settings)
    expect(submission.flagged).toBe(true)
    expect(submission.flagReasons.join()).toMatch(/Large change/)
  })

  it('a supplier can withdraw only a pending submission', () => {
    const { submission } = createSubmission(db, supA, input(itemA), settings)
    expect(withdrawSubmission(db, supA, submission.id).status).toBe('withdrawn')
    expect(() => withdrawSubmission(db, supA, submission.id)).toThrow()
  })
})

describe('permissions', () => {
  it('a supplier cannot see or withdraw another supplier\'s submission', () => {
    const { submission } = createSubmission(db, supA, input(itemA), settings)
    expect(() => getSubmission(db, supB, submission.id)).toThrow(/No such/)
    expect(() => withdrawSubmission(db, supB, submission.id)).toThrow()
    expect(listOwnSubmissions(db, supB)).toHaveLength(0)
  })
  it('a supplier cannot price an item it does not supply', () => {
    expect(() => createSubmission(db, supA, input(itemNotSuppliedBy(db, supA.supplierId!)), settings)).toThrow()
  })
  it('only the item manager decides', () => {
    const { submission } = createSubmission(db, supA, input(itemA), settings)
    for (const who of [supA, proc, admin]) expect(() => decide(db, who, submission.id, 'approve', '')).toThrow()
  })
  it('only an administrator lists users', () => {
    for (const who of [supA, mgr, proc]) expect(() => listUsers(db, who)).toThrow()
    expect(listUsers(db, admin).length).toBeGreaterThan(0)
  })
  it('non-suppliers cannot submit prices', () => {
    for (const who of [mgr, proc, admin]) expect(() => createSubmission(db, who, input(itemA), settings)).toThrow()
  })
})

describe('audit trail', () => {
  it('records each step with who and why, and the hash chain verifies', () => {
    const { submission } = createSubmission(db, supA, input(itemA), settings)
    decide(db, mgr, submission.id, 'approve', 'agreed')
    const actions = all(db, 'SELECT action, actor_id, reason FROM audit_log ORDER BY id').map((r) => r.action)
    expect(actions).toEqual(expect.arrayContaining(['submission_created', 'submission_approved', 'price_change']))
    const pc = get(db, `SELECT * FROM audit_log WHERE action = 'price_change'`)!
    expect(Number(pc.actor_id)).toBe(mgr.id)
    expect(pc.reason).toMatch(/Copper/)
    expect(JSON.parse(pc.new_value).price).toBe('9.99')
    expect(verifyAuditChain(db)).toBeNull()
  })
  it('cannot be changed or deleted, even with direct SQL', () => {
    createSubmission(db, supA, input(itemA), settings) // so there are rows to try on
    expect(() => db.exec(`UPDATE audit_log SET reason = 'x'`)).toThrow(/append-only/)
    expect(() => db.exec('DELETE FROM audit_log')).toThrow(/append-only/)
  })
  it('detects a row slipped in with a wrong hash', () => {
    db.exec(`INSERT INTO audit_log (at, actor_label, action, entity, prev_hash, hash) VALUES ('2026-01-01', 'x', 'forged', 'x', 'bad', 'bad')`)
    expect(verifyAuditChain(db)).not.toBeNull()
  })
})
