/** GET /api/admin/import-runs: the import job's history and the latest run's flags. */
import { defineEventHandler } from 'h3'
import { all, type Row } from '../../db'
import { requireActor, useDb, wrap } from '../../utils/app'

export default defineEventHandler(wrap((event) => {
  requireActor(event, 'admin', 'item_manager')
  const db = useDb()
  const runs = all(db, `SELECT id, started_at, finished_at, status, costing_date, summary_json, error FROM import_runs ORDER BY id DESC LIMIT 20`)
    .map((r) => ({ ...r, summary: r.summary_json ? JSON.parse(r.summary_json) : null, summary_json: undefined }) as Row)
  const latest = runs.find((r) => r.status === 'ok')
  const flags = latest ? all(db, 'SELECT kind, material, message, source FROM import_flags WHERE run_id = ? ORDER BY kind, material', latest.id) : []
  return { runs, flags }
}))
