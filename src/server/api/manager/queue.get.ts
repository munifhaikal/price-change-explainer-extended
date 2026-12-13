/** GET /api/manager/queue?status=pending|decided|all: the item manager's approval queue (flagged first). */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { managerQueue } from '../../services/submissions'
import { parseQuery, requireActor, useDb, wrap } from '../../utils/app'

const Q = z.object({ status: z.enum(['pending', 'decided', 'approved', 'rejected', 'withdrawn', 'all']).default('pending') })

export default defineEventHandler(wrap((event) => {
  const actor = requireActor(event, 'item_manager', 'admin')
  const q = parseQuery(event, Q)
  return { submissions: managerQueue(useDb(), actor, q) }
}))
