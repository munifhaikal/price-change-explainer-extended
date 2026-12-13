/** GET /api/setup/status: what the first-run pop-up needs. The key is only ever shown masked. */
import { defineEventHandler } from 'h3'
import { configured, setupRequired } from '../../services/setup'
import { hasAdmin } from '../../services/users'
import { useDb, wrap } from '../../utils/app'
import { getSettings, maskKey, sampleDirs } from '../../utils/settings'

export default defineEventHandler(wrap(() => {
  const s = getSettings()
  const db = useDb()
  return {
    desktopMode: s.desktopMode,
    required: setupRequired(db, s),
    hasAdmin: hasAdmin(db),
    configured: configured(s),
    maskedKey: s.desktopMode ? maskKey(s.llmApiKey) : '',
    model: s.llmModel,
    exportsDir: s.desktopMode ? s.exportsDir : '',
    companyDir: s.desktopMode ? s.companyDir : '',
    sampleAvailable: !!sampleDirs(),
    sampleMode: s.sampleMode,
  }
}))
