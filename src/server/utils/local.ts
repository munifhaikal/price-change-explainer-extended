import type { H3Event } from 'h3'
import { getRequestHeader } from 'h3'
import { AppError } from '../services/core'
import { isLocalRequest } from '../services/setup'
import { getSettings } from './settings'

/** Setup and desktop settings: only the desktop program, only from this computer. */
export function requireLocalDesktop(event: H3Event): void {
  const s = getSettings()
  if (!s.desktopMode) throw new AppError(404, 'Not found', 'not_found')
  if (!isLocalRequest(event.node.req.socket.remoteAddress, getRequestHeader(event, 'host'), getRequestHeader(event, 'x-forwarded-for'))) {
    throw new AppError(403, 'Setup can only be done on the computer where the program runs.', 'not_local')
  }
}
