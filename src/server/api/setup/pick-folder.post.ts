/** POST /api/setup/pick-folder: open the Windows folder picker on this computer. */
import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { AppError } from '../../services/core'
import { pickFolder, setupRequired } from '../../services/setup'
import { actorOf, parseBody, useDb, wrap } from '../../utils/app'
import { requireLocalDesktop } from '../../utils/local'
import { getSettings } from '../../utils/settings'

const Body = z.object({ kind: z.enum(['exports', 'company']) })

export default defineEventHandler(wrap(async (event) => {
  requireLocalDesktop(event)
  if (!setupRequired(useDb(), getSettings()) && actorOf(event)?.role !== 'admin') throw new AppError(403, 'Only an administrator can change the folders.', 'forbidden')
  const body = await parseBody(event, Body)
  const title = body.kind === 'exports' ? 'Folder with the SAP export files' : "Folder with the company's Excel files"
  return { path: pickFolder(title) }
}))
