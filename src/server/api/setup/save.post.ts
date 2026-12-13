/**
 * POST /api/setup/save: save the first-run settings to %APPDATA%\PriceChangeExplainerExtended\settings.json,
 * create the first administrator (password chosen by the user; no default exists), run the import.
 * Also used later by an administrator (Settings) to change the key, model or folders.
 */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { OpenAIClient, AIError } from '../../ai/client'
import { runConfiguredImport, ensureDemoAccounts } from '../../services/bootstrap'
import { AppError, audit } from '../../services/core'
import { describeFolder, setupRequired } from '../../services/setup'
import { createUser, hasAdmin, passwordProblem } from '../../services/users'
import { actorOf, metaOf, parseBody, useDb, wrap, zEmail, zText } from '../../utils/app'
import { requireLocalDesktop } from '../../utils/local'
import { getSettings, sampleDirs, writeStoredSettings } from '../../utils/settings'

const Body = z.object({
  key: z.string().trim().max(300).optional(),
  model: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,80}$/, 'The model name is not valid.').optional(),
  useSample: z.boolean().default(false),
  exportsDir: z.string().trim().max(500).optional(),
  companyDir: z.string().trim().max(500).optional(),
  admin: z.object({ name: zText(2, 100, 'Name'), email: zEmail, password: z.string().min(1, 'Choose a password.').max(200) }).optional(),
})

export default defineEventHandler(wrap(async (event) => {
  requireLocalDesktop(event)
  const db = useDb()
  const s = getSettings()
  const firstRun = setupRequired(db, s)
  const actor = actorOf(event)
  if (!firstRun && actor?.role !== 'admin') throw new AppError(403, 'Setup is complete. Only an administrator can change these settings.', 'forbidden')
  const body = await parseBody(event, Body)

  const key = body.key || s.llmApiKey
  if (!key) throw new AppError(400, 'Paste your AI key and press Test key first.', 'no_key')
  if (body.key) {
    try {
      await new OpenAIClient({ apiKey: key, model: body.model || s.llmModel, baseUrl: s.llmBaseUrl, timeoutSeconds: 20 }).testKey()
    } catch (e) {
      throw new AppError(400, e instanceof AIError ? e.message : 'The key could not be tested.', 'bad_key')
    }
  }
  if (body.useSample) {
    if (!sampleDirs()) throw new AppError(400, 'The sample data is missing from the installation.', 'no_sample')
  } else {
    for (const [path, kind] of [[body.exportsDir ?? s.exportsDir, 'exports'], [body.companyDir ?? s.companyDir, 'company']] as const) {
      const r = describeFolder(path, kind)
      if (!r.ok) throw new AppError(400, `${kind === 'exports' ? 'SAP export folder' : 'Company files folder'}: ${r.message}`, 'bad_folder')
    }
  }
  const needAdmin = !hasAdmin(db)
  if (needAdmin && !body.admin) throw new AppError(400, 'Create the first administrator: name, e-mail and password.', 'admin_required')
  if (needAdmin && body.admin) {
    const problem = passwordProblem(body.admin.password, body.admin.email)
    if (problem) throw new AppError(400, `Administrator password: ${problem}`, 'weak_password')
  }

  writeStoredSettings({
    LLM_API_KEY: key,
    LLM_MODEL: body.model || s.llmModel,
    SAMPLE_MODE: body.useSample ? 'true' : 'false',
    EXPORTS_DIR: body.useSample ? '' : (body.exportsDir ?? s.exportsDir),
    COMPANY_DIR: body.useSample ? '' : (body.companyDir ?? s.companyDir),
  })
  const next = getSettings()
  let adminId: number | null = actor?.id ?? null
  if (needAdmin && body.admin) {
    const u = createUser(db, null, { name: body.admin.name, email: body.admin.email, role: 'admin', password: body.admin.password }, { mustChange: false }, metaOf(event))
    adminId = Number(u.id)
  }
  audit(db, actor, 'settings_saved', 'settings', null, { new: { model: next.llmModel, sample: next.sampleMode, key: body.key ? 'changed' : 'unchanged' } }, metaOf(event))
  const summary = runConfiguredImport(db, next, adminId)
  const demo = ensureDemoAccounts(db, next)
  return { ok: true, import: summary, demoAccounts: demo }
}))
