<script setup lang="ts">
definePageMeta({ roles: ['procurement', 'item_manager', 'admin'] })
interface Product { material: string; description: string; sap_total: string; old_total: string | null; approved: number; pending: number }
interface Ev { ref: string; kind: string; supplier: string; supplierId: number; date: string; currency: string | null; oldPrice: string | null; newPrice: string | null; per: number; pct: string | null; direction: string; reason: string; reasonStatus: string; note: string; status: string; window: string; source: { file: string; sheet: string; row: number } | null }
interface Sup { supplierId: number; supplier: string; knownInSap: boolean; old: string | null; sap: string | null; recost: string | null; status: string; exchangeRateEffect: boolean; conflict: string | null }
interface Item { material: string; description: string; status: string; qty: string | null; old: { value: string }; sap: { value: string; reproduced: boolean }; recost: { value: string }; changeSinceLastYear: string; changeSinceSap: string; pctSinceLastYear: string | null; shareOfChange: string | null; suppliers: Sup[]; events: Ev[]; flags: { kind: string; message: string }[] }
interface Cmp { product: string; description: string; dates: { old: string | null; sap: string; recost: string }; totals: { old: string; sap: string; baseline: string; recost: string }; reproducesSap: boolean
  change: { sinceLastYear: string; pctSinceLastYear: string | null; sinceSap: string; pctSinceSap: string | null; lastYearToSap: string; pctLastYearToSap: string | null; direction: string }
  items: Item[]; flags: { kind: string; message: string; material: string | null }[]; includePending: boolean }
interface Reason { id: string; quote: string; theme: string; problem: string; supplier: string | null; date: string | null; kind: string | null; source: { file: string; sheet: string; row: number } | null; approved: boolean | null }
interface Expl { usedAi: boolean; model: string | null; promptVersion: string; summary: string; themes: { theme: string; explanation: string; citations: { id: string; quote: string }[] }[]
  items: { item: string; description: string; status: string; comment: string; reasons: Reason[] }[]; warnings: string[]; rejected: Reason[]; error: string | null; errorKind: string | null; ms: number; costUsd: string }

const route = useRoute()
const products = ref<Product[]>([])
const product = ref(String(route.query.product ?? ''))
const date = ref('')
const includePending = ref(false)
const cmp = ref<Cmp | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const expl = ref<Expl | null>(null)
const explError = ref<string | null>(null)
const asking = ref(false)
const elapsed = ref(0)
const showAll = ref(false)
let timer: ReturnType<typeof setInterval> | null = null

onMounted(async () => {
  try {
    products.value = (await api<{ products: Product[] }>('/api/procurement/products')).products
    if (product.value) await load()
  } catch (e) { error.value = (e as ApiError).message }
})

async function load() {
  if (!product.value) return
  loading.value = true; error.value = null; expl.value = null; explError.value = null
  try {
    const q = new URLSearchParams({ pending: includePending.value ? '1' : '0' })
    if (date.value) q.set('date', date.value)
    cmp.value = (await api<{ comparison: Cmp }>(`/api/procurement/products/${product.value}?${q}`)).comparison
    if (!date.value) date.value = cmp.value.dates.recost
    useRouter().replace({ query: { product: product.value } })
  } catch (e) { error.value = (e as ApiError).message; cmp.value = null } finally { loading.value = false }
}

async function ask() {
  if (!cmp.value) return
  asking.value = true; explError.value = null; expl.value = null; elapsed.value = 0
  const started = Date.now()
  timer = setInterval(() => { elapsed.value = Math.round((Date.now() - started) / 1000) }, 500)
  try {
    expl.value = (await api<{ explanation: Expl }>('/api/procurement/explain', { method: 'POST', body: { product: cmp.value.product, date: cmp.value.dates.recost, includePending: cmp.value.includePending }, timeout: 40000 })).explanation
    nextTick(() => document.getElementById('answer')?.focus())
  } catch (e) { explError.value = (e as ApiError).message + ' The comparison and the reasons below still apply.' } finally {
    asking.value = false
    if (timer) clearInterval(timer)
  }
}

const shownItems = computed(() => (cmp.value?.items ?? []).filter((i) => showAll.value || i.status !== 'unchanged'))
const productFlags = computed(() => (cmp.value?.flags ?? []).filter((f) => !f.material))
const statusLabel: Record<string, string> = { reason: 'Reason given', vague: 'Too vague to count as a reason', none: 'No reason recorded', suspicious: 'Suspicious text, ignored', 'no change': 'Price did not change' }
const biggest = computed(() => Math.max(1, ...shownItems.value.map((i) => Math.abs(Number(i.shareOfChange) || 0))))
const opened = reactive<Record<string, boolean>>({})
// In the answer, items with a price submitted in this system come first and open; the rest open with a click.
const isNew = (it: Expl['items'][number]) => it.reasons.some((r) => r.kind === 'submission')
const answers = computed(() => [...(expl.value?.items ?? [])].sort((x, y) => Number(isNew(y)) - Number(isNew(x))))
</script>

<template>
  <div>
    <div class="page-head"><div><h1>Why did a product's cost change?</h1><p>Choose a product to see its cost last year, today in SAP, and with the prices approved since.</p></div></div>
    <form class="card" @submit.prevent="load">
      <div class="row fields">
        <div class="field" style="flex:3 1 200px">
          <label for="product">Product</label>
          <select id="product" v-model="product">
            <option value="" disabled>Choose a product</option>
            <option v-for="p in products" :key="p.material" :value="p.material">{{ p.material }} {{ p.description }}{{ p.approved ? ` (${p.approved} approved price${p.approved > 1 ? 's' : ''})` : '' }}{{ p.pending ? `, ${p.pending} waiting` : '' }}</option>
          </select>
        </div>
        <div class="field">
          <label for="date">Re-cost on</label>
          <input id="date" v-model="date" type="date" aria-describedby="date-hint">
          <p id="date-hint" class="hint">Counts approved prices that start by this day.</p>
        </div>
        <div class="field no-label" style="flex:0 1 auto">
          <label class="check"><input v-model="includePending" type="checkbox"> Include waiting prices</label>
        </div>
        <div class="field no-label" style="flex:0 0 auto"><button type="submit" :disabled="!product || loading">{{ loading ? 'Calculating…' : 'Show' }}</button></div>
      </div>
    </form>
    <ErrorBox :message="error" />
    <LoadingState v-if="loading" label="Re-costing the product…" />
    <EmptyState v-if="!cmp && !loading && !error" title="Choose a product to see its cost and why it changed." />

    <template v-if="cmp && !loading">
      <div class="result-head">
        <h2>{{ cmp.product }} {{ itemName(cmp.description) }}</h2>
        <span :class="['badge', cmp.reproducesSap ? 'approved' : 'rejected']">{{ cmp.reproducesSap ? "Our total matches SAP exactly" : "Our total does NOT match SAP" }}</span>
      </div>
      <div class="tiles">
        <div class="tile"><span>Last year</span><b>RM {{ money(cmp.totals.old) }}</b><small>{{ dateText(cmp.dates.old) }}</small></div>
        <div class="tile"><span>Today in SAP</span><b>RM {{ money(cmp.totals.sap) }}</b><small>{{ dateText(cmp.dates.sap) }}</small></div>
        <div class="tile"><span>With approved prices</span><b>RM {{ money(cmp.totals.recost) }}</b><small>{{ dateText(cmp.dates.recost) }}, <span class="inline" :class="dirClass(cmp.change.sinceSap)">{{ signed(cmp.change.sinceSap) }}</span> from SAP</small></div>
        <div class="tile"><span>Change since last year</span><b :class="dirClass(cmp.change.sinceLastYear)">{{ signed(cmp.change.sinceLastYear) }}</b><small>{{ pctText(cmp.change.pctSinceLastYear) }}</small></div>
      </div>
      <div v-if="cmp.includePending" class="alert warn">Preview: prices still waiting for approval are included.</div>
      <div v-for="(f, i) in productFlags" :key="i" class="alert warn">{{ f.message }}</div>

      <section aria-labelledby="ai-h" class="card">
        <div class="split">
          <div><h2 id="ai-h">Why it changed</h2><p v-if="!expl" class="muted" style="margin:4px 0 0">The AI explains the numbers on this page. Every reason it gives is checked against the records before you see it.</p></div>
          <button type="button" :class="{ secondary: !!expl }" :disabled="asking" @click="ask">{{ asking ? 'Asking the AI…' : expl ? 'Ask again' : 'Explain with AI' }}</button>
        </div>
        <div v-if="asking" role="status" aria-live="polite">
          <div class="progress" aria-hidden="true"><div :style="{ width: Math.min(100, (elapsed / 30) * 100) + '%' }" /></div>
          <p class="muted">Reading the reasons, {{ elapsed }} s. It takes 30 s at most.</p>
        </div>
        <ErrorBox :message="explError" style="margin-top:16px" />
        <div v-if="expl" id="answer" tabindex="-1" style="margin-top:14px">
          <div v-if="!expl.usedAi" class="alert warn" role="status">{{ expl.error || 'The AI was not used.' }} {{ expl.errorKind === 'auth' ? 'An administrator needs to check the AI key under AI usage.' : '' }}</div>
          <p class="summary">{{ expl.summary }}</p>
          <template v-if="expl.themes.length">
            <h3>Main reasons</h3>
            <ul class="feed">
              <li v-for="t in expl.themes" :key="t.theme" class="theme">
                <div><strong>{{ t.theme }}</strong><div>{{ t.explanation }}</div></div>
                <details v-if="t.citations.length">
                  <summary>{{ t.citations.length === 1 ? '1 recorded reason' : `${t.citations.length} recorded reasons` }}</summary>
                  <div class="chips"><span v-for="c in t.citations" :key="c.id" class="chip">{{ c.id }}</span></div>
                </details>
              </li>
            </ul>
          </template>
          <h3>Item by item</h3>
          <ul class="feed">
            <li v-for="it in answers" :key="it.item">
              <details :open="isNew(it)">
                <summary><strong>{{ itemName(it.description) }}</strong> <span class="muted">{{ it.item }}</span>&ensp;<span :class="badgeClass(it.status)">{{ it.status }}</span></summary>
                <p v-if="it.comment" class="muted">{{ it.comment }}</p>
                <ul v-if="it.reasons.length" class="reason-list">
                  <li v-for="r in it.reasons" :key="r.id">
                    <q>{{ r.quote }}</q><ReasonCite :r="r" />
                    <span v-if="r.problem" class="badge pending">Caution: {{ r.problem }}</span>
                  </li>
                </ul>
                <p v-else class="muted">No reason recorded for this change.</p>
              </details>
            </li>
          </ul>
          <details v-if="expl.warnings.length" style="margin-top:14px">
            <summary>Data warnings ({{ expl.warnings.length }})</summary>
            <ul><li v-for="(w, i) in expl.warnings" :key="i">{{ w }}</li></ul>
          </details>
          <details v-if="expl.rejected.length" style="margin-top:8px">
            <summary>Reasons removed by the check ({{ expl.rejected.length }})</summary>
            <ul><li v-for="(r, i) in expl.rejected" :key="i">{{ r.id }} "{{ r.quote }}": {{ r.problem }}</li></ul>
          </details>
          <p v-if="expl.usedAi" class="muted" style="margin:16px 0 0">Written by {{ expl.model }} ({{ expl.promptVersion }}) in {{ (expl.ms / 1000).toFixed(1) }} s, about USD {{ Number(expl.costUsd).toFixed(4) }}.</p>
        </div>
      </section>

      <section class="card flush" aria-labelledby="items-h">
        <div class="card-head">
          <div><h2 id="items-h">{{ showAll ? 'All items' : 'Items that changed' }}</h2><p class="muted">Amounts in MYR. Open an item to see the reasons and supplier prices.</p></div>
          <label class="check"><input v-model="showAll" type="checkbox"> Show unchanged items too</label>
        </div>
        <div class="table-scroll">
          <table>
            <caption class="sr-only">Cost per item: last year, SAP today and with approved prices, in MYR</caption>
            <thead><tr><th>Item</th><th class="num">Last year</th><th class="num">SAP today</th><th class="num">With approved</th><th class="num">Change</th><th>Share of the change</th></tr></thead>
            <tbody>
              <template v-for="i in shownItems" :key="i.material">
                <tr class="item-row" @click="opened[i.material] = !opened[i.material]">
                  <td><button type="button" class="expander" :aria-expanded="!!opened[i.material]"><span class="chev" aria-hidden="true" /><span><strong>{{ itemName(i.description) }}</strong><small>{{ i.material }}<template v-if="i.status === 'added' || i.status === 'removed'">, {{ i.status }}</template></small></span></button></td>
                  <td class="num">{{ money(i.old.value) }}</td>
                  <td class="num">{{ money(i.sap.value) }}</td>
                  <td class="num">{{ money(i.recost.value) }}<div v-if="Number(i.changeSinceSap) !== 0" class="small" :class="dirClass(i.changeSinceSap)">{{ signed(i.changeSinceSap) }}</div></td>
                  <td class="num"><span :class="dirClass(i.changeSinceLastYear)">{{ signed(i.changeSinceLastYear) }}</span><div class="muted">{{ pctText(i.pctSinceLastYear) }}</div></td>
                  <td class="share">{{ i.shareOfChange === null ? '–' : i.shareOfChange + '%' }}<div v-if="i.shareOfChange !== null" class="bar" aria-hidden="true"><i :class="{ less: Number(i.shareOfChange) < 0 }" :style="{ width: `${(100 * Math.abs(Number(i.shareOfChange))) / biggest}%` }" /></div></td>
                </tr>
                <tr v-if="opened[i.material]" class="detail">
                  <td colspan="6" class="detail-cell">
                    <div class="detail-box">
                      <h3>Price changes and their reasons</h3>
                      <p v-if="!i.events.length" class="muted">No dated price change is recorded for this item in the period.</p>
                      <ul v-else class="reason-list">
                        <li v-for="e in i.events" :key="e.ref">
                          <strong>{{ e.currency }} {{ e.oldPrice ? priceText(e.oldPrice) : '?' }} to {{ e.newPrice ? priceText(e.newPrice) : 'no price' }} {{ perText(e.per) }}</strong><span v-if="e.pct" class="pct" :class="dirClass(e.pct)">{{ pctText(e.pct) }}</span>
                          <div><q>{{ e.reason || '(blank)' }}</q></div>
                          <ReasonCite :r="{ ref: e.ref, kind: e.kind, supplier: e.supplier, date: e.date, source: e.source, status: e.status }" />
                          <span v-if="e.reasonStatus !== 'reason'" class="badge neutral" :title="e.note">{{ statusLabel[e.reasonStatus] ?? e.reasonStatus }}</span>
                        </li>
                      </ul>
                      <details style="margin-top:16px">
                        <summary>Supplier prices ({{ i.suppliers.length }})</summary>
                        <p class="muted">The cost of the item is the average over these suppliers.</p>
                        <div class="table-scroll"><table class="compact">
                          <caption class="sr-only">Supplier prices</caption>
                          <thead><tr><th>Supplier</th><th>Last year</th><th>SAP today</th><th>With approved</th><th>Status</th></tr></thead>
                          <tbody><tr v-for="s in i.suppliers" :key="s.supplierId">
                            <td>{{ s.supplier }} <span v-if="!s.knownInSap" class="badge flag">Not in SAP</span></td><td>{{ s.old ?? '–' }}</td><td>{{ s.sap ?? '–' }}</td><td>{{ s.recost ?? '–' }}</td>
                            <td>{{ s.status }}<span v-if="s.exchangeRateEffect">, exchange rate moved</span><div v-if="s.conflict" class="up">{{ s.conflict }}</div></td>
                          </tr></tbody>
                        </table></div>
                      </details>
                      <ul v-if="i.flags.length" class="alert warn" style="margin:16px 0 0"><li v-for="(f, k) in i.flags" :key="k">{{ f.message }}</li></ul>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
