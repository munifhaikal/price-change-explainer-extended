/** Build the AI client from settings: the real service, the stand-in (LLM_API_KEY=stub), or none. */
import { OpenAIClient, StubClient, type AIClient, type AIError } from '../ai/client'
import type { ExplainContext } from '../ai/explain'
import type { DB } from '../db'
import type { Settings } from './settings'

export function makeClient(s: Settings): { client: AIClient | null; error: AIError | null } {
  if (s.llmApiKey === 'stub') return { client: new StubClient(Number(process.env.STUB_DELAY_MS ?? 0)), error: null }
  try {
    return { client: new OpenAIClient({ apiKey: s.llmApiKey, model: s.llmModel, baseUrl: s.llmBaseUrl, timeoutSeconds: s.llmTimeoutSeconds }), error: null }
  } catch (e) {
    return { client: null, error: e as AIError }
  }
}

export function explainContext(db: DB, s: Settings, userId: number | null): ExplainContext {
  const { client, error } = makeClient(s)
  return {
    db, client, clientError: error, userId, promptsDir: s.promptsDir, logFile: s.aiLogFile, rateLimitPerHour: s.aiRateLimitPerHour,
    dailyCapUsd: s.aiDailyCostCapUsd, priceInPerM: s.llmPriceInPerM, priceOutPerM: s.llmPriceOutPerM,
  }
}
