/** GET /api/admin/ai-usage: AI calls, tokens and cost, today and in total, against the daily cap. */
import { defineEventHandler } from 'h3'
import { all, get } from '../../db'
import { spentTodayUsd } from '../../ai/explain'
import { requireActor, useDb, wrap } from '../../utils/app'
import { getSettings, maskKey } from '../../utils/settings'

export default defineEventHandler(wrap((event) => {
  requireActor(event, 'admin')
  const db = useDb()
  const s = getSettings()
  const total = get(db, `SELECT count(*) n, coalesce(sum(input_tokens),0) i, coalesce(sum(output_tokens),0) o, coalesce(avg(CASE WHEN outcome='ok' THEN duration_ms END),0) ms FROM ai_calls`)!
  const recent = all(db, `SELECT a.at, a.product, a.model, a.input_tokens, a.output_tokens, a.cost_usd, a.duration_ms, a.outcome, a.accepted, a.rejected, u.name AS user_name
    FROM ai_calls a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 50`)
  return {
    model: s.llmModel, key: s.desktopMode ? maskKey(s.llmApiKey) : (s.llmApiKey ? 'set (server environment)' : 'not set'),
    dailyCapUsd: s.aiDailyCostCapUsd, spentTodayUsd: Number(spentTodayUsd(db).toFixed(6)), perUserPerHour: s.aiRateLimitPerHour,
    totals: { calls: Number(total.n), inputTokens: Number(total.i), outputTokens: Number(total.o), avgMs: Math.round(Number(total.ms)) },
    recent, desktopMode: s.desktopMode,
  }
}))
