/** GET /api/admin/audit?before=&action=: read the append-only audit trail (administrator only). */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { all } from '../../../db'
import { parseQuery, requireActor, useDb, wrap } from '../../../utils/app'

const Q = z.object({
  before: z.coerce.number().int().positive().optional(),
  action: z.string().regex(/^[a-z_]{1,40}$/).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
})

export default defineEventHandler(wrap((event) => {
  requireActor(event, 'admin')
  const q = parseQuery(event, Q)
  const where: string[] = []
  const params: unknown[] = []
  if (q.before) { where.push('a.id < ?'); params.push(q.before) }
  if (q.action) { where.push('a.action = ?'); params.push(q.action) }
  const rows = all(useDb(), `SELECT a.id, a.at, a.actor_id, a.actor_label, u.name AS actor_name, a.action, a.entity, a.entity_id, a.old_value, a.new_value, a.reason, a.request_id
    FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ?`, ...params, q.limit)
  return { entries: rows }
}))
