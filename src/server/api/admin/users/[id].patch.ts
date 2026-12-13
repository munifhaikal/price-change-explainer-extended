/** PATCH /api/admin/users/:id: disable, enable, unlock or reset the password of an account. */
import { defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { updateUser } from '../../../services/users'
import { metaOf, parseBody, parseId, requireActor, useDb, wrap } from '../../../utils/app'

const Body = z.object({
  action: z.enum(['disable', 'enable', 'unlock', 'reset_password'], { error: 'Choose an action.' }),
  password: z.string().max(200).optional(),
  reason: z.string().trim().max(300).optional(),
})

export default defineEventHandler(wrap(async (event) => {
  const actor = requireActor(event, 'admin')
  const body = await parseBody(event, Body)
  return { user: updateUser(useDb(), actor, parseId(getRouterParam(event, 'id')), body, metaOf(event)) }
}))
