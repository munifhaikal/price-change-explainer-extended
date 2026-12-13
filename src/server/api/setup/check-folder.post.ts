/** POST /api/setup/check-folder: say in plain words what a chosen folder holds. Read only. */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { AppError } from '../../services/core'
import { describeFolder, setupRequired } from '../../services/setup'
import { actorOf, parseBody, useDb, wrap } from '../../utils/app'
import { requireLocalDesktop } from '../../utils/local'
import { getSettings } from '../../utils/settings'

const Body = z.object({ path: z.string().trim().min(1, 'Choose a folder.').max(500), kind: z.enum(['exports', 'company']) })

export default defineEventHandler(wrap(async (event) => {
  requireLocalDesktop(event)
  if (!setupRequired(useDb(), getSettings()) && actorOf(event)?.role !== 'admin') throw new AppError(403, 'Only an administrator can change the folders.', 'forbidden')
  const body = await parseBody(event, Body)
  return describeFolder(body.path, body.kind)
}))
