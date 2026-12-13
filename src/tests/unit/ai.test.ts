// The AI only explains; code checks every citation, and anything wrong or slow falls back to raw reasons (PR-9, PR-10).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { DB } from '../../server/db'
import { AIError, OpenAIClient, StubClient } from '../../server/ai/client'
import { buildPayload, explain, type ExplainContext } from '../../server/ai/explain'
import { compareProduct, type ProductComparison } from '../../server/services/compare'
import { PROMPTS, sampleDb } from '../helpers'

let db: DB
let c: ProductComparison
beforeAll(() => {
  db = sampleDb()
  c = compareProduct(db, '200001')!
})
afterEach(() => { vi.unstubAllGlobals() })

const ctx = (client: ExplainContext['client'], over: Partial<ExplainContext> = {}): ExplainContext => ({
  db, client, userId: null, promptsDir: PROMPTS, logFile: null, rateLimitPerHour: 0, dailyCapUsd: 0, priceInPerM: 0.1, priceOutPerM: 0.5, ...over,
})

describe('explanation with a working model', () => {
  it('keeps only citations that exist and quote the reason exactly', async () => {
    const e = await explain(c, ctx(new StubClient()))
    expect(e.usedAi).toBe(true)
    expect(e.rejected).toHaveLength(0)
    const cited = e.items.flatMap((i) => i.reasons)
    expect(cited.length).toBeGreaterThan(0)
    for (const r of cited) expect(r.supplier && r.date).toBeTruthy() // every reason shows who and when
  })

  it('removes invented ids, misquotes and citations on the wrong item', async () => {
    const { index } = buildPayload(c)
    const [realId, hit] = [...index.entries()].find(([, v]) => v.event.reasonStatus === 'reason')!
    const real = { id: realId, reason: hit.event.reason }
    const item = { item: hit.item.material }
    const other = { item: c.items.find((i) => i.status !== 'unchanged' && i.material !== item.item)!.material }
    const lying = new StubClient(0, () => JSON.stringify({
      summary: 'Costs rose.', total_direction: c.change.direction, data_warnings: [], themes: [],
      items: [
        { item: item.item, status: 'explained', comment: '', reasons: [
          { id: 'L999999', quote: 'made up', theme: 'x' },
          { id: real.id, quote: 'words the supplier never wrote', theme: 'x' },
        ] },
        { item: other.item, status: 'explained', comment: '', reasons: [{ id: real.id, quote: real.reason.slice(0, 10), theme: 'x' }] },
      ],
    }))
    const e = await explain(c, ctx(lying))
    expect(e.rejected.length).toBe(3)
    expect(e.items.flatMap((i) => i.reasons)).toHaveLength(0)
  })

  it('withholds a summary that contradicts the computed direction', async () => {
    const wrong = new StubClient(0, () => JSON.stringify({ summary: 'Costs fell sharply.', total_direction: c.change.direction === 'up' ? 'down' : 'up', data_warnings: [], themes: [], items: [] }))
    const e = await explain(c, ctx(wrong))
    expect(e.summary).toMatch(/withheld/)
  })
})

describe('fallback when the AI is not available', () => {
  it('no key: shows the comparison and raw reasons', async () => {
    const e = await explain(c, ctx(null, { clientError: new AIError('no_key', 'No AI key is set.') }))
    expect(e.usedAi).toBe(false)
    expect(e.errorKind).toBe('no_key')
    expect(e.items.length).toBeGreaterThan(0)
  })

  it('a model that does not answer gives up within the deadline', async () => {
    vi.stubGlobal('fetch', (_u: string, init: { signal: AbortSignal }) => new Promise((_r, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'TimeoutError' })))
    }))
    const client = new OpenAIClient({ apiKey: 'sk-test', model: 'm', baseUrl: 'http://ai.invalid', timeoutSeconds: 1, retries: 1 })
    const t0 = Date.now()
    await expect(client.complete('s', 'u', {}, Date.now() + 4000)).rejects.toMatchObject({ kind: 'timeout' })
    expect(Date.now() - t0).toBeLessThan(4500)
  })

  it('a rejected key is reported as such and not retried', async () => {
    const f = vi.fn(async () => new Response('{"error":"invalid_api_key"}', { status: 401 }))
    vi.stubGlobal('fetch', f)
    const client = new OpenAIClient({ apiKey: 'sk-bad', model: 'm', baseUrl: 'http://ai.invalid', timeoutSeconds: 5 })
    const e = await explain(c, ctx(client))
    expect(e.usedAi).toBe(false)
    expect(e.errorKind).toBe('auth')
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('an answer that is not JSON falls back', async () => {
    const e = await explain(c, ctx(new StubClient(0, () => 'Sure! Here is my answer...')))
    expect(e.usedAi).toBe(false)
  })

  it('stops after the hourly limit per user', async () => {
    const limited = ctx(new StubClient(), { userId: 4242, rateLimitPerHour: 1 })
    expect((await explain(c, limited)).usedAi).toBe(true)
    const second = await explain(c, limited)
    expect(second.usedAi).toBe(false)
    expect(second.errorKind).toBe('rate_limited')
  })
})

describe('what is sent to the AI', () => {
  it('wraps supplier text as data and flags text that tries to give instructions', () => {
    const { payload } = buildPayload(c)
    const text = JSON.stringify(payload)
    expect(text).not.toMatch(/password|token/i)
    expect(Array.isArray((payload as { suspicious_text: unknown[] }).suspicious_text)).toBe(true)
  })
})

describe('fallback warnings', () => {
  it('tells the user about instruction-like text even without the AI', async () => {
    const c2 = structuredClone(c)
    const item = c2.items.find((i) => i.events.length && i.status !== 'unchanged')!
    item.events[0]!.reasonStatus = 'suspicious'
    const e = await explain(c2, ctx(null, { clientError: new AIError('no_key', 'No AI key is set.') }))
    expect(e.warnings.join()).toContain(item.events[0]!.ref)
  })
})
