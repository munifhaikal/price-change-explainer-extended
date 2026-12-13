/** POST /api/manager/exports: export every approved price not yet exported, as a file for SAP. */
import { defineEventHandler } from 'h3'
import { createSapExport } from '../../../services/submissions'
import { metaOf, requireActor, useDb, wrap } from '../../../utils/app'

export default defineEventHandler(wrap((event) => {
  const r = createSapExport(useDb(), requireActor(event, 'item_manager'), metaOf(event))
  return { id: r.id, fileName: r.fileName, rowCount: r.rowCount }
}))
