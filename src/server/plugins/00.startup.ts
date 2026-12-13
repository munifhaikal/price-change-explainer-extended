/**
 * Start and stop cleanly (PR-2): open the database and apply migrations, create the first
 * administrator from the operator's settings, run the legacy import job if folders are set,
 * and close the database when the server shuts down.
 */
import { defineNitroPlugin } from 'nitropack/runtime'
import { migrate, openDb } from '../db'
import { ensureDemoAccounts, ensureFirstAdminFromSettings, runConfiguredImport } from '../services/bootstrap'
import { setDb } from '../utils/app'
import { logger, setLogLevel } from '../utils/logger'
import { getSettings } from '../utils/settings'

export default defineNitroPlugin((nitro) => {
  const s = getSettings()
  setLogLevel(s.logLevel)
  let db
  try {
    db = openDb(s.databasePath)
    const applied = migrate(db)
    setDb(db)
    logger.info('database ready', { path: s.databasePath === ':memory:' ? ':memory:' : s.databasePath.replace(/.*[\\/]/, '.../'), migrationsApplied: applied })
  } catch (e) {
    logger.error('database failed to open; the app runs in degraded mode and /api/health reports it', { error: (e as Error).message })
    return
  }
  const warn = ensureFirstAdminFromSettings(db, s)
  if (warn && !s.desktopMode) logger.warn(warn)
  if (s.importOnStart) {
    try {
      const summary = runConfiguredImport(db, s)
      if (summary) logger.info('legacy import finished', { runId: summary.runId, products: summary.products, items: summary.items, flags: summary.flags })
      else logger.warn('legacy import skipped: EXPORTS_DIR and COMPANY_DIR are not set (and sample mode is off)')
    } catch (e) {
      logger.error('legacy import failed', { error: (e as Error).message })
    }
  }
  try {
    ensureDemoAccounts(db, s)
  } catch (e) {
    logger.error('demo accounts failed', { error: (e as Error).message })
  }
  logger.info('server started', { version: s.appVersion, model: s.llmModel, aiKey: s.llmApiKey ? (s.llmApiKey === 'stub' ? 'stub' : 'set') : 'not set', desktopMode: s.desktopMode, sampleMode: s.sampleMode, httpsOnlySessions: s.cookieSecure })

  nitro.hooks.hook('close', () => {
    try {
      db.close()
      setDb(null)
      logger.info('database closed; server stopped')
    } catch { /* already closed */ }
  })
})
