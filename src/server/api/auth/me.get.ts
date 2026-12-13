/** GET /api/auth/me: who is signed in (or null), and whether first-run setup is still needed. */
import { defineEventHandler } from 'h3'
import { publicUser } from '../../services/users'
import { setupRequired } from '../../services/setup'
import { hasDb, useDb, wrap } from '../../utils/app'
import { getSettings } from '../../utils/settings'

export default defineEventHandler(wrap((event) => {
  const s = getSettings()
  const user = event.context.user ? publicUser(event.context.user) : null
  return {
    user,
    setupRequired: hasDb() ? setupRequired(useDb(), s) : false,
    sampleMode: s.sampleMode,
    desktopMode: s.desktopMode,
  }
}))
