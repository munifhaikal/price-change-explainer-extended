/** POST /api/auth/password: change your own password (required after an administrator set it). */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { changePassword } from '../../services/users'
import { metaOf, parseBody, requireActor, useDb, wrap } from '../../utils/app'

const Body = z.object({ current: z.string().min(1, 'Enter your current password.').max(200), next: z.string().min(1, 'Enter a new password.').max(200) })

export default defineEventHandler(wrap(async (event) => {
  const actor = requireActor(event)
  const body = await parseBody(event, Body)
  await changePassword(useDb(), actor, body.current, body.next, metaOf(event))
  return { ok: true }
}))
