// Shared by the operator scripts: find the same database file the server uses (same rules as server/utils/settings.ts).
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'

export function dataDir() {
  if (process.env.DATA_DIR) return process.env.DATA_DIR
  return join(process.env.APPDATA || join(process.env.HOME || '.', '.config'), 'PriceChangeExplainerExtended')
}
export function databasePath() {
  const desktop = /^(1|true|yes)$/i.test(process.env.DESKTOP_MODE || '')
  let p = process.env.DATABASE_PATH
  if (!p && desktop) {
    const f = process.env.SETTINGS_FILE || join(dataDir(), 'settings.json')
    if (existsSync(f)) p = JSON.parse(readFileSync(f, 'utf8')).DATABASE_PATH
  }
  p ||= desktop ? join(dataDir(), 'pcx.sqlite') : './.data/pcx.sqlite'
  return isAbsolute(p) ? p : resolve(p)
}
export function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
export function flag(name) { return process.argv.includes(`--${name}`) }
export function fail(msg) { console.error(`Error: ${msg}`); process.exit(1) }
export function stamp() { return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '') }

/** Append to the audit log with the same hash chain as the server (server/services/core.ts). */
export function audit(db, action, entity, entityId, change = {}) {
  const prev = db.prepare('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1').get()
  const prevHash = prev?.hash ?? 'genesis'
  const c = (v) => (v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v))
  const row = { at: new Date().toISOString(), actor_id: null, actor_label: 'system', action, entity, entity_id: entityId === null ? null : String(entityId),
    old_value: c(change.old), new_value: c(change.new), reason: change.reason ?? null, request_id: null, ip: 'operator script' }
  const hash = createHash('sha256').update(prevHash + JSON.stringify(row)).digest('hex')
  db.prepare(`INSERT INTO audit_log (at, actor_id, actor_label, action, entity, entity_id, old_value, new_value, reason, request_id, ip, prev_hash, hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(row.at, null, row.actor_label, action, entity, row.entity_id, row.old_value, row.new_value, row.reason, null, row.ip, prevHash, hash)
}
