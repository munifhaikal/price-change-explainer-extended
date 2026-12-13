/**
 * Ask the AI to explain one product's change, check every reason, and fall back if needed.
 *
 * comparison (code) -> payload (only the fields needed) -> versioned prompt -> model ->
 * verify (every cited id exists, the quote is really that reason's words, the reason counts as
 * a reason, it belongs to that item) -> answer. Item verdicts are set by code from the checked
 * citations. Any failure still returns the comparison and the raw reasons. Every call is logged
 * in ai_calls and in the run log file. Per-user rate limit and a daily cost cap (PR-12).
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { all, get, run, type DB } from '../db'
import { SUSPICIOUS } from '../legacy/remarks'
import { nowIso, todayKL } from '../utils/dates'
import { D } from '../utils/money'
import type { ItemRow, ProductComparison, ReasonEvent } from '../services/compare'
import { AIError, type AIClient } from './client'

export const PROMPT_VERSION = 'explain_v1'
export const AI_DEADLINE_MS = 28000

export const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['total_direction', 'summary', 'themes', 'items', 'data_warnings'],
  properties: {
    total_direction: { type: 'string', enum: ['up', 'down', 'same'] },
    summary: { type: 'string' },
    themes: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['theme', 'explanation', 'citations'],
      properties: {
        theme: { type: 'string' }, explanation: { type: 'string' },
        citations: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'quote'],
          properties: { id: { type: 'string' }, quote: { type: 'string' } } } },
      } } },
    items: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['item', 'status', 'reasons', 'comment'],
      properties: {
        item: { type: 'string', description: 'the item code only, e.g. 100018' },
        status: { type: 'string', enum: ['explained', 'partly explained', 'unexplained', 'no reason recorded'] },
        reasons: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'quote', 'theme'],
          properties: { id: { type: 'string' }, quote: { type: 'string' }, theme: { type: 'string' } } } },
        comment: { type: 'string' },
      } } },
    data_warnings: { type: 'array', items: { type: 'string' } },
  },
} as const

export interface CheckedReason {
  id: string
  quote: string
  theme: string
  ok: boolean
  problem: string
  supplier: string | null
  date: string | null
  kind: 'legacy' | 'submission' | null
  source: { file: string; sheet: string; row: number } | null
  approved: boolean | null
}

export interface ExplainedItem { item: string; description: string; status: string; aiStatus: string | null; comment: string; reasons: CheckedReason[] }

export interface Explanation {
  product: string
  usedAi: boolean
  model: string | null
  promptVersion: string
  summary: string
  themes: { theme: string; explanation: string; citations: { id: string; quote: string }[] }[]
  items: ExplainedItem[]
  warnings: string[]
  rejected: CheckedReason[]
  error: string | null
  errorKind: string | null
  inputTokens: number
  outputTokens: number
  ms: number
  costUsd: string
}

const neutral = (t: string) => (t || '').replace(/<\s*\/?\s*data\s*>/gi, '(data)')

export function changedItems(c: ProductComparison): ItemRow[] {
  return c.items.filter((i) => i.status !== 'unchanged')
}

/** Only what the model needs: no people, contact details, file paths or unchanged items. */
export function buildPayload(c: ProductComparison) {
  const index = new Map<string, { item: ItemRow; event: ReasonEvent }>()
  const suspicious: string[] = []
  const items = changedItems(c).map((i) => ({
    item: i.material,
    description: i.description,
    status: i.status,
    last_year_cost_myr: i.old.value,
    sap_cost_myr: i.sap.value,
    recosted_cost_myr: i.recost.value,
    change_since_last_year_myr: i.changeSinceLastYear,
    change_since_sap_myr: i.changeSinceSap,
    share_of_total_change_pct: i.shareOfChange,
    direction: i.direction,
    suppliers: i.suppliers.map((s) => ({
      supplier: s.supplier,
      status: s.status,
      last_year_price: s.old,
      sap_price: s.sap,
      recosted_price: s.recost,
      exchange_rate_effect: s.exchangeRateEffect,
      changes: i.events.filter((e) => e.supplierId === s.supplierId).map((e) => {
        index.set(e.ref, { item: i, event: e })
        if (SUSPICIOUS.test(e.reason)) suspicious.push(`${e.ref}: reason text looks like an instruction to an AI`)
        return {
          id: e.ref, date: e.date, window: e.window === 'since_sap' ? 'submitted since SAP' : 'already in SAP',
          price_moved: e.direction, reason: neutral(e.reason), reason_status: e.reasonStatus, uncertain: e.uncertain,
          contradicts: e.contradicts, approved: e.kind === 'submission' ? e.status === 'approved' : true,
          no_reply_yet: e.status === 'no_reply',
        }
      }),
    })),
    flags: i.flags.filter((f) => f.kind !== 'no_reply').map((f) => f.message),
  }))
  const payload = {
    product: c.product,
    description: c.description,
    last_year_costing_date: c.dates.old,
    sap_costing_date: c.dates.sap,
    recost_date: c.dates.recost,
    last_year_material_cost_myr: c.totals.old,
    sap_material_cost_myr: c.totals.sap,
    recosted_material_cost_myr: c.totals.recost,
    change_since_last_year_myr: c.change.sinceLastYear,
    change_since_last_year_pct: c.change.pctSinceLastYear,
    change_since_sap_myr: c.change.sinceSap,
    total_direction: c.change.direction === 'up' ? 'up' : c.change.direction === 'down' ? 'down' : 'same',
    changed_items: items,
    suspicious_text: suspicious,
  }
  return { payload, index }
}

const norm = (t: string) => (t || '').trim().toLowerCase().replace(/\s+/g, ' ')

/** Item verdict from the checked citations, not from the model's wording. */
export function itemStatus(item: ItemRow, accepted: Set<string>, aiStatus: string): string {
  const moved = item.suppliers.filter((s) => s.status === 'changed')
  if (!moved.length) {
    if (aiStatus === 'explained' || aiStatus === 'partly explained') return accepted.size ? aiStatus : 'unexplained'
    return aiStatus
  }
  const covered = moved.filter((s) => item.events.some((e) => e.supplierId === s.supplierId && accepted.has(e.ref))).length
  if (covered === moved.length) return 'explained'
  return covered ? 'partly explained' : 'no reason recorded'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

export function verify(raw: Any, c: ProductComparison, index: Map<string, { item: ItemRow; event: ReasonEvent }>) {
  const problems: string[] = []
  const changed = new Map(changedItems(c).map((i) => [i.material, i]))
  const expected = c.change.direction === 'up' ? 'up' : c.change.direction === 'down' ? 'down' : 'same'
  if (raw.total_direction !== expected) problems.push(`the AI said the total went ${raw.total_direction}, but it went ${expected}`)
  const rejected: CheckedReason[] = []
  const items: ExplainedItem[] = []
  const seen = new Set<string>()
  const toChecked = (id: string, quote: string, theme: string, ok: boolean, problem: string, e?: ReasonEvent): CheckedReason => ({
    id, quote, theme, ok, problem, supplier: e?.supplier ?? null, date: e?.date ?? null, kind: e?.kind ?? null, source: e?.source ?? null,
    approved: e ? (e.kind === 'submission' ? e.status === 'approved' : true) : null,
  })
  for (const it of (raw.items ?? []) as Any[]) {
    const m = String(it.item ?? '').trim().match(/\D*(\d{4,18})/)
    const code = m ? m[1]!.replace(/^0+/, '') : String(it.item)
    if (!changed.has(code)) { problems.push(`the AI mentioned item ${code}, which did not change; ignored`); continue }
    if (seen.has(code)) continue
    seen.add(code)
    const checked: CheckedReason[] = []
    for (const r of (it.reasons ?? []) as Any[]) {
      const id = String(r.id ?? '').trim()
      const quote = String(r.quote ?? '')
      const hit = index.get(id)
      let ok = true, problem = ''
      if (!hit) { ok = false; problem = `${id} is not a change in the data` }
      else if (hit.item.material !== code) { ok = false; problem = `${id} belongs to item ${hit.item.material}, not ${code}` }
      else if (!quote || !norm(hit.event.reason).includes(norm(quote))) { ok = false; problem = `the quote is not the reason's words (the reason is "${hit.event.reason}")` }
      else if (hit.event.reasonStatus !== 'reason') { ok = false; problem = `${id} is '${hit.event.reasonStatus}', which is not a reason` }
      const cr = toChecked(id, quote, String(r.theme ?? ''), ok, problem, hit?.event)
      ;(ok ? checked : rejected).push(cr)
    }
    const aiStatus = String(it.status ?? 'unexplained')
    items.push({ item: code, description: changed.get(code)!.description, status: itemStatus(changed.get(code)!, new Set(checked.map((x) => x.id)), aiStatus), aiStatus, comment: String(it.comment ?? ''), reasons: checked })
  }
  for (const [code, item] of changed) {
    if (!seen.has(code)) items.push({ item: code, description: item.description, status: itemStatus(item, new Set(), 'unexplained'), aiStatus: null, comment: 'Not covered by the AI answer.', reasons: [] })
  }
  const themes = ((raw.themes ?? []) as Any[]).map((t) => {
    const good: { id: string; quote: string }[] = []
    for (const ci of (t.citations ?? []) as Any[]) {
      const hit = index.get(String(ci.id ?? ''))
      if (hit && norm(hit.event.reason).includes(norm(String(ci.quote ?? ''))) && String(ci.quote ?? '').trim() && hit.event.reasonStatus === 'reason') good.push({ id: String(ci.id), quote: String(ci.quote) })
      else rejected.push(toChecked(String(ci.id), String(ci.quote), String(t.theme ?? ''), false, 'theme citation does not match the data'))
    }
    return { theme: String(t.theme ?? ''), explanation: String(t.explanation ?? ''), citations: good }
  }).filter((t) => t.citations.length)
  return { items, themes, rejected, problems }
}

/** No AI: the comparison plus each raw reason, its verdict and where it came from. */
export function fallback(c: ProductComparison, error: string, kind: string | null): Explanation {
  const items: ExplainedItem[] = changedItems(c).map((i) => {
    const reasons: CheckedReason[] = i.events.filter((e) => e.reasonStatus === 'reason').map((e) => ({
      id: e.ref, quote: e.reason, theme: '', ok: true, problem: e.contradicts || e.uncertain || e.status === 'pending' ? e.note : '',
      supplier: e.supplier, date: e.date, kind: e.kind, source: e.source, approved: e.kind === 'submission' ? e.status === 'approved' : true,
    }))
    return { item: i.material, description: i.description, status: itemStatus(i, new Set(reasons.map((r) => r.id)), 'unexplained'), aiStatus: null, comment: 'Reasons as written (AI not used).', reasons }
  })
  return {
    product: c.product, usedAi: false, model: null, promptVersion: PROMPT_VERSION,
    summary: 'The AI explanation is not available right now. The comparison and every recorded reason below come straight from the data.',
    themes: [], items, rejected: [], error, errorKind: kind, inputTokens: 0, outputTokens: 0, ms: 0, costUsd: '0',
    // text that reads like an instruction is never shown as a reason, but the user is told it is there
    warnings: changedItems(c).flatMap((i) => i.events.filter((e) => e.reasonStatus === 'suspicious').map((e) => `${e.ref}: reason text looks like an instruction to an AI and was ignored`)),
  }
}

export interface ExplainContext {
  db: DB
  client: AIClient | null
  clientError?: AIError | null
  userId: number | null
  promptsDir: string
  logFile: string | null
  rateLimitPerHour: number
  dailyCapUsd: number
  priceInPerM: number
  priceOutPerM: number
  tag?: string
}

export function loadPrompt(dir: string, version = PROMPT_VERSION): string {
  return readFileSync(join(dir, `${version}.md`), 'utf8')
}

function logCall(ctx: ExplainContext, product: string, fields: { model: string | null; inTok?: number; outTok?: number; cost?: string; ms: number; outcome: string; accepted?: number; rejected?: number }, record: Record<string, unknown>) {
  try {
    run(ctx.db, `INSERT INTO ai_calls (at, user_id, product, prompt_version, model, input_tokens, output_tokens, cost_usd, duration_ms, outcome, accepted, rejected)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, nowIso(), ctx.userId, product, PROMPT_VERSION, fields.model, fields.inTok ?? 0, fields.outTok ?? 0,
    fields.cost ?? '0', fields.ms, fields.outcome, fields.accepted ?? 0, fields.rejected ?? 0)
  } catch { /* logging must never break the answer */ }
  if (!ctx.logFile) return
  try {
    mkdirSync(dirname(ctx.logFile), { recursive: true })
    appendFileSync(ctx.logFile, JSON.stringify({ time: nowIso(), product, prompt_version: PROMPT_VERSION, ...(ctx.tag ? { tag: ctx.tag } : {}), ...record }) + '\n', 'utf8')
  } catch { /* ignore */ }
}

export function spentTodayUsd(db: DB): number {
  // the cost day is the Kuala Lumpur calendar day (UTC+8)
  const start = new Date(todayKL() + 'T00:00:00+08:00').toISOString()
  const rows = all(db, 'SELECT cost_usd FROM ai_calls WHERE at >= ?', start)
  return rows.reduce((a, r) => a + Number(r.cost_usd), 0)
}

export async function explain(c: ProductComparison, ctx: ExplainContext): Promise<Explanation> {
  const started = Date.now()
  if (!changedItems(c).length) return { ...fallback(c, '', null), summary: 'No item changed cost.', error: null }
  if (ctx.userId !== null && ctx.rateLimitPerHour > 0) {
    const since = new Date(Date.now() - 3600000).toISOString()
    const n = Number(get(ctx.db, `SELECT count(*) n FROM ai_calls WHERE user_id = ? AND at >= ? AND outcome NOT IN ('rate_limited', 'cost_cap')`, ctx.userId, since)!.n)
    if (n >= ctx.rateLimitPerHour) {
      logCall(ctx, c.product, { model: null, ms: 0, outcome: 'rate_limited' }, { error: 'rate_limited' })
      return fallback(c, `You asked for ${n} AI answers in the last hour, the limit is ${ctx.rateLimitPerHour}. Here are the raw reasons; try the AI again later.`, 'rate_limited')
    }
  }
  if (ctx.dailyCapUsd > 0 && spentTodayUsd(ctx.db) >= ctx.dailyCapUsd) {
    logCall(ctx, c.product, { model: null, ms: 0, outcome: 'cost_cap' }, { error: 'cost_cap' })
    return fallback(c, `Today's AI budget (USD ${ctx.dailyCapUsd.toFixed(2)}) is used up. Here are the raw reasons; the AI is available again tomorrow.`, 'cost_cap')
  }
  if (!ctx.client) {
    const err = ctx.clientError ?? new AIError('no_key', 'No AI key is set.')
    logCall(ctx, c.product, { model: null, ms: 0, outcome: `fallback:${err.kind}` }, { error: err.kind })
    return fallback(c, err.message, err.kind)
  }
  const { payload, index } = buildPayload(c)
  let system: string
  try {
    system = loadPrompt(ctx.promptsDir)
  } catch {
    logCall(ctx, c.product, { model: ctx.client.model, ms: 0, outcome: 'fallback:no_prompt' }, { error: 'no_prompt' })
    return fallback(c, 'The prompt file is missing on the server.', 'no_prompt')
  }
  const user = '<data>\n' + JSON.stringify(payload) + '\n</data>'
  let completion
  let raw: Any
  try {
    completion = await ctx.client.complete(system, user, SCHEMA, started + AI_DEADLINE_MS)
    raw = JSON.parse(completion.text)
  } catch (e) {
    const kind = e instanceof AIError ? e.kind : 'bad_response'
    const message = e instanceof AIError ? e.message : 'The AI answer was not valid JSON.'
    logCall(ctx, c.product, { model: ctx.client.model, ms: Date.now() - started, outcome: `fallback:${kind}` }, { model: ctx.client.model, input: payload, error: kind, message, ms: Date.now() - started })
    return fallback(c, message, kind)
  }
  const { items, themes, rejected, problems } = verify(raw, c, index)
  const cost = D(completion.inputTokens).times(ctx.priceInPerM).plus(D(completion.outputTokens).times(ctx.priceOutPerM)).div(1_000_000)
  const result: Explanation = {
    product: c.product, usedAi: true, model: completion.model, promptVersion: PROMPT_VERSION, summary: String(raw.summary ?? ''),
    themes, items, warnings: [...((raw.data_warnings ?? []) as string[]).map(String), ...problems, ...payload.suspicious_text],
    rejected, error: null, errorKind: null, inputTokens: completion.inputTokens, outputTokens: completion.outputTokens,
    ms: Date.now() - started, costUsd: cost.toDecimalPlaces(6).toFixed(),
  }
  if (problems.some((p) => p.startsWith('the AI said the total went'))) {
    result.summary = 'The AI summary contradicted the computed numbers and was withheld. The checked reasons per item are shown below.'
  }
  const accepted = items.reduce((a, i) => a + i.reasons.length, 0)
  logCall(ctx, c.product, {
    model: completion.model, inTok: completion.inputTokens, outTok: completion.outputTokens, cost: result.costUsd, ms: result.ms,
    outcome: 'ok', accepted, rejected: rejected.length,
  }, {
    model: completion.model, input: payload, output: raw, input_tokens: completion.inputTokens, output_tokens: completion.outputTokens,
    ms: result.ms, cost_usd: result.costUsd, verification: { accepted, rejected: rejected.map((r) => `${r.id}: ${r.problem}`), problems },
  })
  return result
}
