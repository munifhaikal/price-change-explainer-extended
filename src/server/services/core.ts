/**
 * Shared pieces for the services: who is acting, typed errors, the audit trail and
 * notifications. Services take the database and the actor explicitly, so every permission
 * check lives here on the server and is unit-tested without a browser.
 */
import { createHash } from 'node:crypto'
import { get, run, type DB } from '../db'
import { nowIso } from '../utils/dates'

export type Role = 'supplier' | 'item_manager' | 'procurement' | 'admin'
export const ROLES: Role[] = ['supplier', 'item_manager', 'procurement', 'admin']

export interface Actor {
  id: number
  role: Role
  supplierId: number | null
  name: string
}

export interface RequestMeta { requestId?: string; ip?: string }

export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'error', public details?: unknown) {
    super(message)
  }
}

export const notFound = (what = 'Not found') => new AppError(404, what, 'not_found')
export const forbidden = (what = 'You do not have access to this.') => new AppError(403, what, 'forbidden')

export function requireRole(actor: Actor | null | undefined, ...roles: Role[]): Actor {
  if (!actor) throw new AppError(401, 'Please sign in.', 'unauthenticated')
  if (!roles.includes(actor.role)) throw forbidden()
  return actor
}

/** A supplier actor always has its supplier id: queries are filtered by it on the server. */
export function requireSupplier(actor: Actor | null | undefined): Actor & { supplierId: number } {
  const a = requireRole(actor, 'supplier')
  if (!a.supplierId) throw forbidden('This supplier account is not linked to a supplier.')
  return a as Actor & { supplierId: number }
}

export function actorLabel(actor: Actor | null): string {
  return actor ? `user ${actor.id} (${actor.role})` : 'system'
}

function canonical(v: unknown): string | null {
  if (v === null || v === undefined) return null
  return typeof v === 'string' ? v : JSON.stringify(v)
}

/**
 * Append one audit record (PR-4). There is no update or delete function anywhere in the code,
 * the database triggers refuse both, and each row chains a hash of the previous one.
 */
export function audit(db: DB, actor: Actor | null, action: string, entity: string, entityId: string | number | null,
  change: { old?: unknown; new?: unknown; reason?: string | null } = {}, meta: RequestMeta = {}): void {
  const prev = get(db, 'SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1')
  const prevHash: string = prev?.hash ?? 'genesis'
  const row = {
    at: nowIso(), actor_id: actor?.id ?? null, actor_label: actorLabel(actor), action, entity,
    entity_id: entityId === null ? null : String(entityId), old_value: canonical(change.old), new_value: canonical(change.new),
    reason: change.reason ?? null, request_id: meta.requestId ?? null, ip: meta.ip ?? null,
  }
  const hash = createHash('sha256').update(prevHash + JSON.stringify(row)).digest('hex')
  run(db, `INSERT INTO audit_log (at, actor_id, actor_label, action, entity, entity_id, old_value, new_value, reason, request_id, ip, prev_hash, hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  row.at, row.actor_id, row.actor_label, row.action, row.entity, row.entity_id, row.old_value, row.new_value, row.reason,
  row.request_id, row.ip, prevHash, hash)
}

/** Recompute the hash chain: returns the first broken row id, or null when intact. */
export function verifyAuditChain(db: DB): number | null {
  let prevHash = 'genesis'
  const stmt = db.prepare('SELECT * FROM audit_log ORDER BY id')
  for (const r of stmt.iterate() as Iterable<Record<string, unknown>>) {
    const row = {
      at: r.at, actor_id: r.actor_id, actor_label: r.actor_label, action: r.action, entity: r.entity, entity_id: r.entity_id,
      old_value: r.old_value, new_value: r.new_value, reason: r.reason, request_id: r.request_id, ip: r.ip,
    }
    const hash = createHash('sha256').update(prevHash + JSON.stringify(row)).digest('hex')
    if (r.prev_hash !== prevHash || r.hash !== hash) return Number(r.id)
    prevHash = hash
  }
  return null
}

/** Simulated e-mail (allowed by the brief): notifications shown on the page, kept in the outbox table. */
export function notify(db: DB, to: { userId?: number; role?: Role }, subject: string, body: string, link?: string): void {
  run(db, 'INSERT INTO notifications (user_id, role, subject, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    to.userId ?? null, to.role ?? null, subject, body, link ?? null, nowIso())
}
