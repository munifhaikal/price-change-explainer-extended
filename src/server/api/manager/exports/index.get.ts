/** GET /api/manager/exports: files produced for keying approved prices into SAP. */
import { defineEventHandler } from 'h3'
import { listSapExports } from '../../../services/submissions'
import { get } from '../../../db'
import { requireActor, useDb, wrap } from '../../../utils/app'

export default defineEventHandler(wrap((event) => {
  const db = useDb()
  const actor = requireActor(event, 'item_manager', 'admin')
  const waiting = Number(get(db, `SELECT count(*) n FROM submissions WHERE status = 'approved' AND sap_status = 'not_exported'`)!.n)
  return { exports: listSapExports(db, actor), waiting }
}))
