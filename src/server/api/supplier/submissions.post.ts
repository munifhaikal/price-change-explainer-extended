/** POST /api/supplier/submissions: submit a new price with its reason (validated by schema, then by business rules). */
import { defineEventHandler, setResponseStatus } from 'h3'
import { z } from 'zod'
import { CURRENCIES } from '../../utils/money'
import { createSubmission } from '../../services/submissions'
import { metaOf, parseBody, requireActor, useDb, wrap, zDate, zMaterial, zText } from '../../utils/app'
import { getSettings } from '../../utils/settings'

export const SubmissionBody = z.object({
  material: zMaterial,
  price: z.string({ error: 'Enter the price.' }).trim().regex(/^\d{1,9}(\.\d{1,6})?$/, 'Enter the price as a number, for example 12.50 (at most 6 decimals).'),
  currency: z.enum(CURRENCIES, { error: 'Choose a currency from the list.' }),
  per: z.union([z.literal(1), z.literal(100), z.literal(1000)], { error: 'Price per must be 1, 100 or 1000 units.' }),
  effectiveDate: zDate,
  reason: zText(8, 500, 'Reason'),
  clientKey: z.string().regex(/^[A-Za-z0-9-]{16,64}$/, 'Reload the page and try again.'),
})

export default defineEventHandler(wrap(async (event) => {
  const actor = requireActor(event, 'supplier')
  const body = await parseBody(event, SubmissionBody)
  const r = createSubmission(useDb(), actor, body, { largeChangePct: getSettings().largeChangePct }, metaOf(event))
  setResponseStatus(event, r.duplicate ? 200 : 201)
  return r
}))
