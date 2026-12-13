<script setup lang="ts">
definePageMeta({ roles: ['admin'] })
interface Usage { model: string; key: string; dailyCapUsd: number; spentTodayUsd: number; perUserPerHour: number; desktopMode: boolean
  totals: { calls: number; inputTokens: number; outputTokens: number; avgMs: number }
  recent: { at: string; product: string; model: string | null; input_tokens: number; output_tokens: number; cost_usd: string; duration_ms: number; outcome: string; accepted: number; rejected: number; user_name: string | null }[] }
const u = ref<Usage | null>(null)
const error = ref<string | null>(null)
onMounted(async () => { try { u.value = await api<Usage>('/api/admin/ai-usage') } catch (e) { error.value = (e as ApiError).message } })
</script>

<template>
  <div>
    <div class="page-head"><div><h1>AI usage</h1><p>What the AI was asked and what it cost.</p></div></div>
    <ErrorBox :message="error" />
    <LoadingState v-if="!u && !error" />
    <template v-if="u">
      <div class="tiles">
        <div class="tile"><span>Spent today</span><b>USD {{ u.spentTodayUsd.toFixed(4) }}</b><small>Daily limit USD {{ u.dailyCapUsd.toFixed(2) }}</small></div>
        <div class="tile"><span>Questions asked</span><b>{{ u.totals.calls }}</b><small>Each person can ask {{ u.perUserPerHour }} an hour</small></div>
        <div class="tile"><span>Average answer time</span><b>{{ (u.totals.avgMs / 1000).toFixed(1) }} s</b><small>At most 30 s</small></div>
        <div class="tile"><span>Model</span><b style="font-size:20px;line-height:35px">{{ u.model }}</b><small>{{ u.key ? `Key ${u.key}` : 'No key is set' }}</small></div>
      </div>
      <p v-if="u.desktopMode"><NuxtLink to="/setup" class="button secondary">Change the AI key, model or data folders</NuxtLink></p>
      <p v-else class="muted">On a server installation the key and model are set in the environment (see the runbook).</p>
      <EmptyState v-if="!u.recent.length" title="Nobody has asked the AI yet." />
      <section v-else class="card flush" aria-labelledby="recent"><div class="card-head"><h2 id="recent">Recent questions</h2></div><div class="table-scroll"><table>
        <caption class="sr-only">Recent AI calls</caption>
        <thead><tr><th>When</th><th>User</th><th>Product</th><th>Outcome</th><th class="num">Tokens in / out</th><th class="num">Cost USD</th><th class="num">Seconds</th><th class="num">Reasons kept / removed</th></tr></thead>
        <tbody><tr v-for="(r, i) in u.recent" :key="i">
          <td class="nowrap">{{ dateText(r.at) }}</td><td>{{ r.user_name }}</td><td>{{ r.product }}</td><td>{{ r.outcome === 'ok' ? 'Answered' : r.outcome.replaceAll('_', ' ') }}</td>
          <td class="num">{{ r.input_tokens }} / {{ r.output_tokens }}</td><td class="num">{{ Number(r.cost_usd).toFixed(5) }}</td><td class="num">{{ (r.duration_ms / 1000).toFixed(1) }}</td><td class="num">{{ r.accepted }} / {{ r.rejected }}</td>
        </tr></tbody>
      </table></div></section>
    </template>
  </div>
</template>
