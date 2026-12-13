import { resolve } from 'node:path'
import { all, get, migrate, openDb, run, type DB } from '../server/db'
import { runImport } from '../server/legacy/importJob'
import bcrypt from 'bcryptjs'
import { toActor } from '../server/services/users'
import type { Actor } from '../server/services/core'

export const SAMPLE = resolve(__dirname, '../../sample_data')
export const PROMPTS = resolve(__dirname, '../../prompts')

/** A fresh in-memory database with the sample data imported. */
export function sampleDb(): DB {
  const db = openDb(':memory:')
  migrate(db)
  runImport(db, `${SAMPLE}/exports`, `${SAMPLE}/company_files`, null)
  return db
}

export const PW = 'Test-Password-2026!'
const FAST_HASH = bcrypt.hashSync(PW, 4)
let n = 0
export function makeUser(db: DB, role: Actor['role'], supplierId?: number): Actor {
  n += 1
  // bcrypt cost 4 keeps the tests fast; the real cost (12) is tested in auth.test.ts
  const id = run(db, `INSERT INTO users (email, name, role, supplier_id, password_hash, must_change_password, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, 0, 1, ?)`, `${role}${n}@test.test`, `${role} ${n}`, role, supplierId ?? null, FAST_HASH, new Date().toISOString()).lastInsertRowid
  return toActor(get(db, 'SELECT * FROM users WHERE id = ?', id)!)
}

/** Two SAP suppliers and one item each supplies (so tests can submit real prices). */
export function twoSuppliers(db: DB) {
  const rows = all(db, `SELECT si.supplier_id, min(si.material) material FROM supplier_items si JOIN suppliers s ON s.id = si.supplier_id
    WHERE s.known_in_sap = 1 GROUP BY si.supplier_id ORDER BY si.supplier_id LIMIT 2`)
  return rows.map((r) => ({ supplierId: Number(r.supplier_id), material: String(r.material) }))
}

export function itemNotSuppliedBy(db: DB, supplierId: number): string {
  return String(get(db, 'SELECT material FROM items WHERE material NOT IN (SELECT material FROM supplier_items WHERE supplier_id = ?) LIMIT 1', supplierId)!.material)
}

export const key = () => crypto.randomUUID()
