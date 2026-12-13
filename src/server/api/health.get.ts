/** GET /api/health (PR-2): the state of the app and its database. Public; no personal data. */
import { defineEventHandler, setResponseStatus } from 'h3'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { get } from '../db'
import { hasDb, useDb } from '../utils/app'
import { getSettings } from '../utils/settings'

const startedAt = new Date().toISOString()

export default defineEventHandler((event) => {
  const s = getSettings()
  let database: Record<string, unknown> = { status: 'down' }
  if (hasDb()) {
    try {
      const db = useDb()
      const t0 = performance.now()
      const m = get(db, 'SELECT max(id) AS v FROM schema_migrations')
      const imp = get(db, `SELECT id, finished_at, status FROM import_runs ORDER BY id DESC LIMIT 1`)
      database = { status: 'up', schemaVersion: m?.v ?? 0, pingMs: Math.round((performance.now() - t0) * 100) / 100, lastImport: imp ? { id: imp.id, status: imp.status, finishedAt: imp.finished_at } : null }
    } catch {
      database = { status: 'down', error: 'query failed' }
    }
  }
  const ok = database.status === 'up'
  setResponseStatus(event, ok ? 200 : 503)
  return {
    status: ok ? 'ok' : 'degraded',
    app: { name: 'price-change-explainer-extended', version: s.appVersion, startedAt, uptimeSeconds: Math.round(process.uptime()), node: process.version },
    database,
    ai: { configured: !!s.llmApiKey, model: s.llmModel, promptPresent: existsSync(join(s.promptsDir, 'explain_v1.md')) },
  }
})
