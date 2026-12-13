/** GET /api/submissions/:id: one submission. A supplier only sees its own (another's looks like "not found"). */
import { defineEventHandler, getRouterParam } from 'h3'
import { getSubmission } from '../../services/submissions'
import { parseId, requireActor, useDb, wrap } from '../../utils/app'

export default defineEventHandler(wrap((event) => ({ submission: getSubmission(useDb(), requireActor(event), parseId(getRouterParam(event, 'id'))) })))
