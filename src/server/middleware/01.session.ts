/** Load who is signed in (from the httpOnly session cookie) for every API request (PR-7). */
import { defineEventHandler, getCookie } from 'h3'
import { hasDb, useDb } from '../utils/app'
import { toActor, touchSession, userForToken } from '../services/users'

export const SESSION_COOKIE = 'pcx_session'

export default defineEventHandler((event) => {
  if (!event.path.startsWith('/api/') || !hasDb()) return
  const token = getCookie(event, SESSION_COOKIE)
  if (!token) return
  const db = useDb()
  const user = userForToken(db, token)
  if (!user) return
  event.context.actor = toActor(user)
  event.context.user = user
  event.context.sessionToken = token
  if (!user.session_seen || Date.now() - Date.parse(user.session_seen) > 300000) touchSession(db, token)
})
