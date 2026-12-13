/** POST /api/procurement/explain: the AI answer, checked against the data; falls back to raw reasons within 30 s. */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { explain } from '../../ai/explain'
import { compareProduct } from '../../services/compare'
import { notFound } from '../../services/core'
import { explainContext } from '../../utils/ai'
import { parseBody, requireActor, useDb, wrap, zDate, zMaterial } from '../../utils/app'
import { getSettings } from '../../utils/settings'

const Body = z.object({ product: zMaterial, date: zDate.optional(), includePending: z.boolean().default(false) })

export default defineEventHandler(wrap(async (event) => {
  const actor = requireActor(event, 'procurement', 'item_manager', 'admin')
  const body = await parseBody(event, Body)
  const db = useDb()
  const c = compareProduct(db, body.product, { recostDate: body.date ?? null, includePending: body.includePending })
  if (!c) throw notFound('This product is not in the SAP costed BOM export.')
  const answer = await explain(c, explainContext(db, getSettings(), actor.id))
  return { explanation: answer }
}))
