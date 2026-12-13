/** POST /api/auth/login: e-mail + password -> httpOnly session cookie (PR-6). Rate limited per IP and per account. */
import { defineEventHandler, setCookie, setResponseHeader } from 'h3'
import { z } from 'zod'
import { AppError } from '../../services/core'
import { login, publicUser } from '../../services/users'
import { SESSION_COOKIE } from '../../middleware/01.session'
import { clientIp, metaOf, parseBody, useDb, wrap, zEmail } from '../../utils/app'
import { hit } from '../../utils/rateLimit'
import { getSettings } from '../../utils/settings'

const Body = z.object({ email: zEmail, password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200) })

export default defineEventHandler(wrap(async (event) => {
  const s = getSettings()
  const ipCheck = hit(`login-ip:${clientIp(event)}`, 20, 10 * 60000)
  if (!ipCheck.ok) {
    setResponseHeader(event, 'Retry-After', ipCheck.retryAfterS)
    throw new AppError(429, 'Too many sign-in attempts from this computer. Wait a few minutes and try again.', 'rate_limited')
  }
  const body = await parseBody(event, Body)
  const r = await login(useDb(), body.email, body.password, { maxFailures: s.loginMaxFailures, lockMinutes: s.loginLockMinutes, sessionHours: s.sessionHours }, metaOf(event))
  setCookie(event, SESSION_COOKIE, r.token, {
    httpOnly: true, sameSite: 'strict', secure: s.cookieSecure, path: '/', expires: new Date(r.expiresAt),
  })
  return { user: publicUser(r.user) }
}))
