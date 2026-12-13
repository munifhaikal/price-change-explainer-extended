/** GET /api/notifications: your notifications (simulated e-mail: shown on the page, kept in the outbox table). */
import { defineEventHandler } from 'h3'
import { all } from '../../db'
import { requireActor, useDb, wrap } from '../../utils/app'

export default defineEventHandler(wrap((event) => {
  const a = requireActor(event)
  const rows = all(useDb(), `SELECT id, subject, body, link, created_at, read_at FROM notifications
    WHERE user_id = ? OR (user_id IS NULL AND role = ?) ORDER BY id DESC LIMIT 30`, a.id, a.role)
  return { notifications: rows, unread: rows.filter((r) => !r.read_at && r.user_id !== null).length }
}))
