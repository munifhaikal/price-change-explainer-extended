/** POST /api/admin/users: create an account with a starting password the user must change. */
import { defineEventHandler, setResponseStatus } from 'h3'
import { z } from 'zod'
import { createUser, publicUser } from '../../../services/users'
import { metaOf, parseBody, requireActor, useDb, wrap, zEmail, zText } from '../../../utils/app'

const Body = z.object({
  name: zText(2, 100, 'Name'),
  email: zEmail,
  role: z.enum(['supplier', 'item_manager', 'procurement', 'admin'], { error: 'Choose a role.' }),
  supplierId: z.number().int().positive().nullable().optional(),
  password: z.string().min(1, 'Give a starting password.').max(200),
})

export default defineEventHandler(wrap(async (event) => {
  const actor = requireActor(event, 'admin')
  const body = await parseBody(event, Body)
  const u = createUser(useDb(), actor, body, { mustChange: true }, metaOf(event))
  setResponseStatus(event, 201)
  return { user: publicUser(u) }
}))
