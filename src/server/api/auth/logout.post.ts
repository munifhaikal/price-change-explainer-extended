/** POST /api/auth/logout: end the session and clear the cookie. */
import { defineEventHandler, deleteCookie } from 'h3'
import { logout } from '../../services/users'
import { SESSION_COOKIE } from '../../middleware/01.session'
import { actorOf, metaOf, useDb, wrap } from '../../utils/app'
import { getSettings } from '../../utils/settings'

export default defineEventHandler(wrap((event) => {
  const token = event.context.sessionToken as string | undefined
  if (token) logout(useDb(), token, actorOf(event), metaOf(event))
  deleteCookie(event, SESSION_COOKIE, { httpOnly: true, sameSite: 'strict', secure: getSettings().cookieSecure, path: '/' })
  return { ok: true }
}))
