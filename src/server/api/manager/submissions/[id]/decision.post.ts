/** POST /api/manager/submissions/:id/decision: approve, or reject with a reason (item manager only). */
import { defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { decide } from '../../../../services/submissions'
import { metaOf, parseBody, parseId, requireActor, useDb, wrap } from '../../../../utils/app'

const Body = z.object({ decision: z.enum(['approve', 'reject'], { error: 'Choose approve or reject.' }), note: z.string().trim().max(500, 'Keep the note under 500 characters.').optional() })

export default defineEventHandler(wrap(async (event) => {
  const actor = requireActor(event, 'item_manager')
  const body = await parseBody(event, Body)
  return { submission: decide(useDb(), actor, parseId(getRouterParam(event, 'id')), body.decision, body.note, metaOf(event)) }
}))
