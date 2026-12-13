/** POST /api/setup/test-key: one tiny request to the AI service with the key typed in the pop-up. */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { AIError, OpenAIClient } from '../../ai/client'
import { AppError } from '../../services/core'
import { setupRequired } from '../../services/setup'
import { actorOf, parseBody, useDb, wrap } from '../../utils/app'
import { requireLocalDesktop } from '../../utils/local'
import { getSettings } from '../../utils/settings'

const Body = z.object({ key: z.string().trim().max(300).optional(), model: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,80}$/, 'The model name is not valid.').optional() })

export default defineEventHandler(wrap(async (event) => {
  requireLocalDesktop(event)
  const s = getSettings()
  if (!setupRequired(useDb(), s) && actorOf(event)?.role !== 'admin') throw new AppError(403, 'Only an administrator can change the AI settings.', 'forbidden')
  const body = await parseBody(event, Body)
  const key = body.key || s.llmApiKey
  if (!key) throw new AppError(400, 'Paste your AI key first.', 'no_key')
  try {
    await new OpenAIClient({ apiKey: key, model: body.model || s.llmModel, baseUrl: s.llmBaseUrl, timeoutSeconds: 20 }).testKey()
    return { ok: true, message: 'The key works.' }
  } catch (e) {
    return { ok: false, message: e instanceof AIError ? e.message : 'The key could not be tested.' }
  }
}))
