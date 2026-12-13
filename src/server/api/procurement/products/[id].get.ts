/** GET /api/procurement/products/:id?date=&pending=: the computed comparison (no AI). Fast: pages stay under a second. */
import { defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { compareProduct } from '../../../services/compare'
import { notFound } from '../../../services/core'
import { parseQuery, requireActor, useDb, wrap, zDate, zMaterial } from '../../../utils/app'

const Q = z.object({ date: zDate.optional(), pending: z.enum(['0', '1']).default('0') })

export default defineEventHandler(wrap((event) => {
  requireActor(event, 'procurement', 'item_manager', 'admin')
  const product = zMaterial.parse(getRouterParam(event, 'id'))
  const q = parseQuery(event, Q)
  const c = compareProduct(useDb(), product, { recostDate: q.date ?? null, includePending: q.pending === '1' })
  if (!c) throw notFound('This product is not in the SAP costed BOM export.')
  return { comparison: c }
}))
