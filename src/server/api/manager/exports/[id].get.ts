/** GET /api/manager/exports/:id: download the export file (CSV, ';' separated, SAP number and date formats). */
import { defineEventHandler, getRouterParam, setResponseHeaders } from 'h3'
import { getSapExport } from '../../../services/submissions'
import { parseId, requireActor, useDb, wrap } from '../../../utils/app'

export default defineEventHandler(wrap((event) => {
  const e = getSapExport(useDb(), requireActor(event, 'item_manager', 'admin'), parseId(getRouterParam(event, 'id')))
  setResponseHeaders(event, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${String(e.file_name).replace(/[^A-Za-z0-9_.-]/g, '_')}"`,
  })
  return '﻿' + e.content
}))
