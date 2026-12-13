/**
 * Glue between the services and the HTTP layer: the database handle, who is signed in,
 * request metadata for the audit trail, schema validation of every body and query (PR-10),
 * and turning service errors into plain-language HTTP errors.
 */
import type { H3Event } from 'h3'
import { createError, getQuery, getRequestHeader, getRequestIP, readRawBody } from 'h3'
import { z, type ZodType } from 'zod'
import type { DB } from '../db'
import { AppError, type Actor, type RequestMeta, type Role, requireRole } from '../services/core'
import { isIsoDate } from './dates'
import { logger } from './logger'

let database: DB | null = null

export function setDb(db: DB | null): void {
  database = db
}

export function useDb(): DB {
  if (!database) throw new AppError(503, 'The database is not available. Try again in a minute.', 'db_unavailable')
  return database
}

export function hasDb(): boolean {
  return database !== null
}

export function actorOf(event: H3Event): Actor | null {
  return (event.context.actor as Actor | undefined) ?? null
}

export function requireActor(event: H3Event, ...roles: Role[]): Actor {
  return requireRole(actorOf(event), ...(roles.length ? roles : (['supplier', 'item_manager', 'procurement', 'admin'] as Role[])))
}

export function metaOf(event: H3Event): RequestMeta {
  return { requestId: event.context.requestId as string | undefined, ip: clientIp(event) }
}

export function clientIp(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: !!event.context.trustProxy }) ?? 'unknown'
}

export const MAX_BODY_BYTES = 64 * 1024

/** Read and validate a JSON body against a zod schema. Bodies over 64 KB are refused. */
export async function parseBody<T extends ZodType>(event: H3Event, schema: T): Promise<z.infer<T>> {
  const type = getRequestHeader(event, 'content-type') ?? ''
  if (!type.includes('application/json')) throw new AppError(415, 'Send the form as JSON.', 'unsupported_media_type')
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw new AppError(413, 'The request is too large.', 'too_large')
  let data: unknown
  try {
    data = raw ? JSON.parse(raw) : {}
  } catch {
    throw new AppError(400, 'The request could not be read.', 'bad_json')
  }
  return check(schema, data)
}

export function parseQuery<T extends ZodType>(event: H3Event, schema: T): z.infer<T> {
  return check(schema, getQuery(event))
}

export function parseId(value: string | undefined): number {
  const n = Number(value)
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 31) throw new AppError(404, 'Not found', 'not_found')
  return n
}

function check<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data)
  if (!r.success) {
    const messages = r.error.issues.map((i) => i.message)
    throw new AppError(400, messages.join(' '), 'invalid', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })))
  }
  return r.data
}

/** Convert any error into a safe HTTP error: our own messages are shown, others are hidden. */
export function toHttpError(event: H3Event, e: unknown) {
  if (e instanceof AppError) {
    return createError({ statusCode: e.status, statusMessage: e.code, message: e.message, data: { code: e.code, message: e.message, details: e.details } })
  }
  const h = e as { statusCode?: number; message?: string }
  if (h && typeof h.statusCode === 'number' && h.statusCode < 500) return e
  logger.error('unhandled error', { requestId: event.context.requestId, path: event.path, error: (e as Error)?.message, stack: (e as Error)?.stack?.split('\n').slice(0, 4).join(' | ') })
  return createError({ statusCode: 500, statusMessage: 'internal', message: 'Something went wrong on the server. The error has been logged.', data: { code: 'internal', message: 'Something went wrong on the server. The error has been logged.' } })
}

export function wrap<T>(fn: (event: H3Event) => T | Promise<T>) {
  return async (event: H3Event) => {
    try {
      return await fn(event)
    } catch (e) {
      throw toHttpError(event, e)
    }
  }
}

// ---------- shared schemas ----------
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const noControl = (s: string) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s)
export const zText = (min: number, max: number, label: string) => z.string({ error: (iss) => (iss.input === undefined ? `${label} is required.` : `${label} must be text.`) })
  .trim().min(min, `${label} must have at least ${min} characters.`).max(max, `${label} must have at most ${max} characters.`)
  .refine(noControl, `${label} contains characters that are not allowed.`)
export const zEmail = z.string({ error: 'E-mail is required.' }).trim().toLowerCase().max(200, 'E-mail is too long.').pipe(z.email('Enter a valid e-mail address.'))
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as YYYY-MM-DD.').refine(isIsoDate, 'This date does not exist.')
export const zMaterial = z.string().trim().regex(/^\d{1,18}$/, 'Choose an item from the list.')
