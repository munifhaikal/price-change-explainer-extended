/**
 * The system's own database: SQLite through Node's built-in node:sqlite (no native add-on to
 * build, so the same code runs from source, in Docker and inside the Windows installer).
 * WAL mode, foreign keys on, and numbered migrations recorded in schema_migrations.
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import m001 from './migrations/001_init'

export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  { id: 1, name: '001_init', sql: m001 },
]

export type DB = DatabaseSync
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA synchronous = NORMAL')
  return db
}

export function migrate(db: DB): number[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`)
  const done = new Set((db.prepare('SELECT id FROM schema_migrations').all() as Row[]).map((r) => Number(r.id)))
  const applied: number[] = []
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue
    tx(db, () => {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, new Date().toISOString())
    })
    applied.push(m.id)
  }
  return applied
}

let depth = 0
/** Run fn in a transaction (nested calls join the outer one). */
export function tx<T>(db: DB, fn: () => T): T {
  if (depth > 0) return fn()
  db.exec('BEGIN IMMEDIATE')
  depth++
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (e) {
    try { db.exec('ROLLBACK') } catch { /* already rolled back */ }
    throw e
  } finally {
    depth--
  }
}

export function all<T = Row>(db: DB, sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[]
}

export function get<T = Row>(db: DB, sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as never[])) as T | undefined
}

export function run(db: DB, sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
  const r = db.prepare(sql).run(...(params as never[]))
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }
}
