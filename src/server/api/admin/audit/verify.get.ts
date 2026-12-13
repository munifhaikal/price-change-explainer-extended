/** GET /api/admin/audit/verify: recompute the audit hash chain to detect changes made outside the app. */
import { defineEventHandler } from 'h3'
import { get } from '../../../db'
import { verifyAuditChain } from '../../../services/core'
import { requireActor, useDb, wrap } from '../../../utils/app'

export default defineEventHandler(wrap((event) => {
  requireActor(event, 'admin')
  const db = useDb()
  const broken = verifyAuditChain(db)
  return { intact: broken === null, firstBrokenId: broken, entries: Number(get(db, 'SELECT count(*) n FROM audit_log')!.n) }
}))
