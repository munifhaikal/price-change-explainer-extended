/** POST /api/admin/import: run the legacy import job again (read-only on the files; safe to repeat). */
import { defineEventHandler } from 'h3'
import { AppError } from '../../services/core'
import { runConfiguredImport } from '../../services/bootstrap'
import { ImportError } from '../../legacy/importJob'
import { requireActor, useDb, wrap } from '../../utils/app'
import { getSettings } from '../../utils/settings'

export default defineEventHandler(wrap((event) => {
  const actor = requireActor(event, 'admin', 'item_manager')
  try {
    const r = runConfiguredImport(useDb(), getSettings(), actor.id)
    if (!r) throw new AppError(400, 'No folders are set. Set EXPORTS_DIR and COMPANY_DIR (or use the sample data).', 'no_folders')
    return { summary: r }
  } catch (e) {
    if (e instanceof ImportError) throw new AppError(400, e.message, 'import_failed')
    throw e
  }
}))
