/**
 * Every request: a request id (kept from X-Request-Id when it is safe, otherwise new), one
 * structured log line when the response finishes, security headers (PR-11), a per-IP API rate
 * limit, a cross-site check for state-changing requests, and a size limit on bodies (PR-10).
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { createError, defineEventHandler, getRequestHeader, setResponseHeader, setResponseHeaders } from 'h3'
import { clientIp, MAX_BODY_BYTES } from '../utils/app'
import { logger } from '../utils/logger'
import { hit } from '../utils/rateLimit'
import { getSettings } from '../utils/settings'

export default defineEventHandler((event) => {
  const settings = getSettings()
  const incoming = getRequestHeader(event, 'x-request-id')
  const requestId = incoming && /^[A-Za-z0-9._-]{8,64}$/.test(incoming) ? incoming : randomUUID()
  const nonce = randomBytes(16).toString('base64')
  event.context.requestId = requestId
  event.context.cspNonce = nonce
  event.context.trustProxy = settings.trustProxy
  const started = performance.now()
  const path = event.path.split('?')[0]!
  event.node.res.once('finish', () => {
    if (path.startsWith('/_nuxt/') || path === '/favicon.ico') return
    logger.info('request', {
      requestId, method: event.method, path, status: event.node.res.statusCode,
      ms: Math.round(performance.now() - started), user: (event.context.actor as { id?: number } | undefined)?.id ?? null,
    })
  })

  setResponseHeaders(event, {
    'X-Request-Id': requestId,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  })
  if (settings.cookieSecure) setResponseHeader(event, 'Strict-Transport-Security', 'max-age=31536000; includeSubDomains')

  if (!path.startsWith('/api/')) return
  setResponseHeader(event, 'Cache-Control', 'no-store')

  // Per-IP limit for the whole API (health checks excluded so monitoring never trips it).
  if (path !== '/api/health') {
    const r = hit(`api:${clientIp(event)}`, settings.apiRateLimitPerMinute, 60000)
    if (!r.ok) {
      setResponseHeader(event, 'Retry-After', r.retryAfterS)
      throw createError({ statusCode: 429, statusMessage: 'rate_limited', message: 'Too many requests. Wait a moment and try again.', data: { code: 'rate_limited', message: 'Too many requests. Wait a moment and try again.' } })
    }
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(event.method)) {
    // Cross-site request check: a browser always sends Origin on a cross-site POST.
    const origin = getRequestHeader(event, 'origin')
    const host = getRequestHeader(event, 'x-forwarded-host') && settings.trustProxy ? getRequestHeader(event, 'x-forwarded-host') : getRequestHeader(event, 'host')
    if (origin && host && new URL(origin).host !== host) {
      throw createError({ statusCode: 403, statusMessage: 'cross_site', message: 'Cross-site requests are not allowed.', data: { code: 'cross_site', message: 'Cross-site requests are not allowed.' } })
    }
    const len = Number(getRequestHeader(event, 'content-length') ?? '0')
    const chunked = /chunked/i.test(getRequestHeader(event, 'transfer-encoding') ?? '')
    if (len > MAX_BODY_BYTES || chunked) {
      throw createError({ statusCode: 413, statusMessage: 'too_large', message: 'The request is too large.', data: { code: 'too_large', message: 'The request is too large.' } })
    }
  }
})
