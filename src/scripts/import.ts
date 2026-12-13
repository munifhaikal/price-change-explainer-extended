// Run the legacy import job by hand (same as Admin > Import): npm run import [-- --exports <dir> --company <dir>]
import { migrate, openDb } from '../server/db'
import { runImport } from '../server/legacy/importJob'
import { importFolders } from '../server/services/bootstrap'
import { audit } from '../server/services/core'
import { getSettings } from '../server/utils/settings'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined }
const s = getSettings()
const f = arg('exports') && arg('company') ? { exports: arg('exports')!, company: arg('company')!, sample: false } : importFolders(s)
if (!f) { console.error('Set EXPORTS_DIR and COMPANY_DIR (or pass --exports and --company).'); process.exit(1) }
const db = openDb(s.databasePath)
migrate(db)
const summary = runImport(db, f.exports, f.company, null)
audit(db, null, 'legacy_import', 'import_run', summary.runId, { new: { products: summary.products, items: summary.items, flags: summary.flags, by: 'import script' } })
db.close()
console.log(JSON.stringify(summary, null, 2))
