/**
 * Starting the system: migrations, the first administrator (from the operator's settings, never
 * a built-in password), the optional sample-data demonstration accounts, and the legacy import.
 */
import { all, get, type DB } from '../db'
import { runImport, type ImportSummary } from '../legacy/importJob'
import { logger } from '../utils/logger'
import type { Settings } from '../utils/settings'
import { sampleDirs } from '../utils/settings'
import { audit } from './core'
import { createUser, hasAdmin, passwordProblem } from './users'

/** The stated demonstration password, used ONLY when SAMPLE_MODE is on (README, "Try it"). */
export const SAMPLE_DEMO_PASSWORD = 'Sample-Demo-2026!'

export function ensureFirstAdminFromSettings(db: DB, s: Settings): string | null {
  if (hasAdmin(db)) return null
  if (!s.firstAdminEmail || !s.firstAdminPassword || !s.firstAdminName) {
    return 'No administrator yet. Set FIRST_ADMIN_NAME, FIRST_ADMIN_EMAIL and FIRST_ADMIN_PASSWORD (or use the setup page of the desktop program).'
  }
  const problem = passwordProblem(s.firstAdminPassword, s.firstAdminEmail)
  if (problem) return `FIRST_ADMIN_PASSWORD is not strong enough: ${problem}`
  createUser(db, null, { name: s.firstAdminName, email: s.firstAdminEmail, role: 'admin', password: s.firstAdminPassword }, { mustChange: false })
  logger.info('first administrator created from settings')
  return null
}

export function importFolders(s: Settings): { exports: string; company: string; sample: boolean } | null {
  if (s.exportsDir && s.companyDir) return { exports: s.exportsDir, company: s.companyDir, sample: false }
  if (s.sampleMode) {
    const d = sampleDirs()
    if (d) return { ...d, sample: true }
  }
  return null
}

export function runConfiguredImport(db: DB, s: Settings, triggeredBy: number | null = null): ImportSummary | null {
  const f = importFolders(s)
  if (!f) return null
  const summary = runImport(db, f.exports, f.company, triggeredBy)
  audit(db, null, 'legacy_import', 'import_run', summary.runId, { new: { products: summary.products, items: summary.items, flags: summary.flags, sample: f.sample } })
  return summary
}

/**
 * Sample mode only: demonstration accounts with the stated demo password, so someone without
 * the legacy system can try the whole journey. Never created in a normal installation.
 */
export function ensureDemoAccounts(db: DB, s: Settings): { email: string; role: string; supplier?: string }[] {
  if (!s.sampleMode) return []
  const password = s.demoPassword || SAMPLE_DEMO_PASSWORD
  const made: { email: string; role: string; supplier?: string }[] = []
  const add = (name: string, email: string, role: 'supplier' | 'item_manager' | 'procurement', supplierId?: number, supplier?: string) => {
    if (get(db, 'SELECT 1 FROM users WHERE email = ?', email)) return
    createUser(db, null, { name, email, role, supplierId, password }, { mustChange: false, isDemo: true })
    made.push({ email, role, supplier })
  }
  add('Demo Item Manager', 'manager@demo.test', 'item_manager')
  add('Demo Procurement', 'procurement@demo.test', 'procurement')
  // the three SAP vendors with the most items, plus one supplier SAP does not know (a hard case)
  const top = all(db, `SELECT s.id, s.name, s.known_in_sap, count(*) n FROM suppliers s JOIN supplier_items si ON si.supplier_id = s.id
    JOIN bom_lines b ON b.material = si.material GROUP BY s.id ORDER BY s.known_in_sap DESC, n DESC, s.name`)
  const known = top.filter((r) => r.known_in_sap).slice(0, 3)
  const unknown = top.filter((r) => !r.known_in_sap).slice(0, 1)
  for (const r of [...known, ...unknown]) {
    const slug = String(r.name).toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').split('.').slice(0, 2).join('.')
    add(`${r.name} (demo)`, `${slug}@demo.test`, 'supplier', Number(r.id), r.name)
  }
  if (made.length) logger.info('sample mode: demonstration accounts created', { count: made.length })
  return made
}
