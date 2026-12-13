/**
 * Talk to the AI service, from the server only (PR-12). OpenAI Chat Completions with a strict
 * JSON schema, a timeout per attempt, a few retries, and an overall deadline so the answer
 * finishes within 30 seconds or falls back. The key never leaves the server.
 *
 * StubClient answers from the data itself (it cites every reason as-is) so tests, the load
 * test and the demo can run without calling or paying for the real service.
 */
export class AIError extends Error {
  constructor(public kind: 'auth' | 'model' | 'timeout' | 'rate_limit' | 'server' | 'bad_response' | 'no_key' | 'network' | 'bad_request', message: string) {
    super(message)
  }
}

export interface Completion { text: string; model: string; inputTokens: number; outputTokens: number; ms: number }

export interface AIClient {
  model: string
  complete(system: string, user: string, schema: object, deadlineMs: number): Promise<Completion>
}

export interface OpenAIOptions { apiKey: string; model: string; baseUrl: string; timeoutSeconds: number; retries?: number; maxOutputTokens?: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class OpenAIClient implements AIClient {
  model: string
  private reasoning: string | null = 'low' // keeps hidden reasoning from eating the token budget
  constructor(private o: OpenAIOptions) {
    if (!o.apiKey) throw new AIError('no_key', 'No AI key is set. An administrator can add it under Settings.')
    this.model = o.model
  }

  async complete(system: string, user: string, schema: object, deadlineMs: number): Promise<Completion> {
    const retries = this.o.retries ?? 2
    let last: AIError | null = null
    for (let attempt = 0; attempt <= retries; attempt++) {
      const remaining = deadlineMs - Date.now()
      if (remaining < 1500) break
      const started = Date.now()
      const body: Record<string, unknown> = {
        model: this.model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        max_completion_tokens: this.o.maxOutputTokens ?? 12000,
        response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
      }
      if (this.reasoning) body.reasoning_effort = this.reasoning
      try {
        const res = await fetch(`${this.o.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${this.o.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(Math.min(this.o.timeoutSeconds * 1000, remaining)),
        })
        const textBody = await res.text()
        if (!res.ok) {
          const detail = textBody.slice(0, 500)
          if ((res.status === 403 || res.status === 404) && /model/.test(detail) && /(not_found|access)/.test(detail)) {
            throw new AIError('model', `The AI key works, but it has no access to the model '${this.model}'. Choose another model in Settings.`)
          }
          if (res.status === 401 || res.status === 403) throw new AIError('auth', 'The AI service rejected the key (it may be wrong, revoked or out of credit).')
          if (res.status === 400 && /reasoning_effort/.test(detail) && this.reasoning) {
            this.reasoning = null // this model has no reasoning setting: ask again without it
            attempt--
            continue
          }
          if (res.status === 400) throw new AIError('bad_request', 'The AI service refused the request.')
          last = new AIError(res.status === 429 ? 'rate_limit' : 'server', `The AI service answered with HTTP ${res.status}.`)
        } else {
          const payload = JSON.parse(textBody)
          const choice = payload.choices?.[0]
          const text: string = choice?.message?.content ?? ''
          if (!text.trim()) {
            throw new AIError('bad_response', 'The AI returned no answer' + (choice?.finish_reason === 'length' ? ' (it ran out of output tokens).' : '.'))
          }
          return {
            text, model: payload.model ?? this.model, inputTokens: Number(payload.usage?.prompt_tokens ?? 0),
            outputTokens: Number(payload.usage?.completion_tokens ?? 0), ms: Date.now() - started,
          }
        }
      } catch (e) {
        if (e instanceof AIError && ['auth', 'model', 'bad_request', 'bad_response'].includes(e.kind)) throw e
        if (e instanceof AIError) last = e
        else if ((e as Error).name === 'TimeoutError' || (e as Error).name === 'AbortError') last = new AIError('timeout', 'The AI service did not answer in time.')
        else if (e instanceof SyntaxError) last = new AIError('bad_response', 'The AI service sent an answer that could not be read.')
        else last = new AIError('network', 'Could not reach the AI service.')
      }
      if (attempt < retries) await sleep(Math.min(1000 * 2 ** attempt, Math.max(0, deadlineMs - Date.now() - 2000)))
    }
    throw last ?? new AIError('timeout', 'The AI service did not answer in time.')
  }

  /** One tiny request, used by the setup pop-up's Test key button. */
  async testKey(): Promise<void> {
    const res = await fetch(`${this.o.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.o.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages: [{ role: 'user', content: 'Reply with OK.' }], max_completion_tokens: 64 }),
      signal: AbortSignal.timeout(20000),
    }).catch(() => { throw new AIError('network', 'Could not reach the AI service. Check the internet connection.') })
    if (res.ok) return
    const detail = (await res.text()).slice(0, 500)
    if ((res.status === 403 || res.status === 404) && /model/.test(detail)) throw new AIError('model', `The key works, but it has no access to the model '${this.model}'.`)
    if (res.status === 401 || res.status === 403) throw new AIError('auth', 'The AI service rejected this key.')
    if (res.status === 429) throw new AIError('rate_limit', 'The key was accepted but the account is out of credit or rate limited.')
    if (res.status === 400 && /max_completion_tokens|max_tokens/.test(detail)) return // the key itself works
    throw new AIError('server', `The AI service answered with HTTP ${res.status}.`)
  }
}

/** Stand-in model: builds a valid answer from the data (cites each 'reason' change verbatim). */
export class StubClient implements AIClient {
  model = 'stub'
  constructor(private delayMs = 0, private override?: (system: string, user: string) => string) {}
  async complete(system: string, user: string): Promise<Completion> {
    if (this.delayMs) await sleep(this.delayMs)
    const text = this.override ? this.override(system, user) : stubAnswer(user)
    return { text, model: this.model, inputTokens: Math.round((system.length + user.length) / 4), outputTokens: Math.round(text.length / 4), ms: this.delayMs }
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

export function stubAnswer(user: string): string {
  const data: Any = JSON.parse(user.replace(/^<data>\n?/, '').replace(/\n?<\/data>$/, ''))
  const themes = new Map<string, { id: string; quote: string }[]>()
  const items = (data.changed_items as Any[]).map((it) => {
    const reasons: Any[] = []
    for (const s of it.suppliers) for (const c of s.changes) {
      if (c.reason_status !== 'reason') continue
      const theme = c.window === 'submitted since SAP' ? 'Submitted reasons' : 'Reasons already in SAP'
      reasons.push({ id: c.id, quote: c.reason, theme })
      if (!themes.has(theme)) themes.set(theme, [])
      themes.get(theme)!.push({ id: c.id, quote: c.reason })
    }
    return { item: it.item, status: reasons.length ? 'explained' : 'unexplained', reasons, comment: 'Stand-in answer: reasons listed as written.' }
  })
  return JSON.stringify({
    total_direction: data.total_direction,
    summary: `Stand-in answer (no AI used): the cost went ${data.total_direction}. The reasons below are the suppliers' own words.`,
    themes: [...themes].map(([theme, citations]) => ({ theme, explanation: 'Reasons as written by the suppliers.', citations })),
    items,
    data_warnings: (data.suspicious_text as string[]) ?? [],
  })
}
