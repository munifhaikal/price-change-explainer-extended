<script setup lang="ts">
definePageMeta({ roles: ['supplier'] })
interface Item { material: string; description: string; uom: string | null; knownInSap: boolean; pending: number; latest: { price: string; currency: string; per: number; since: string } | null }
const CURRENCIES = ['MYR', 'USD', 'EUR', 'CNY', 'SGD', 'JPY', 'THB', 'TWD', 'VND', 'IDR']
const { user } = useSession()
const items = ref<Item[]>([])
const loading = ref(true)
const loadError = ref<string | null>(null)
const form = reactive({ material: '', price: '', currency: 'MYR', per: 1, effectiveDate: '', reason: '' })
const errors = reactive<Record<string, string>>({})
const serverError = ref<string | null>(null)
const result = ref<{ ref: string; flagged: boolean; flagReasons: string[] } | null>(null)
const busy = ref(false)
let clientKey = newClientKey()

const selected = computed(() => items.value.find((i) => i.material === form.material) ?? null)

onMounted(async () => {
  try {
    items.value = (await api<{ items: Item[] }>('/api/supplier/items')).items
  } catch (e) { loadError.value = (e as ApiError).message } finally { loading.value = false }
})

watch(() => form.material, () => {
  const l = selected.value?.latest
  if (l) { form.currency = l.currency; form.per = l.per }
})

function check(): boolean {
  for (const k of Object.keys(errors)) errors[k] = ''
  if (!form.material) errors.material = 'Choose the item.'
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(form.price.trim()) || Number(form.price) <= 0) errors.price = 'Enter the price as a number above zero, for example 12.50.'
  if (!CURRENCIES.includes(form.currency)) errors.currency = 'Choose a currency.'
  if (![1, 100, 1000].includes(Number(form.per))) errors.per = 'Choose 1, 100 or 1000.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.effectiveDate)) errors.effectiveDate = 'Choose the date the new price starts.'
  const r = form.reason.trim()
  if (r.length < 8) errors.reason = 'Give the reason for the change in a few words (at least 8 characters).'
  else if (/^(tbc|tba|n\/?a|see email|-+|\?+)$/i.test(r)) errors.reason = 'Please state the actual reason, not a placeholder.'
  return Object.values(errors).every((v) => !v)
}

async function submit() {
  serverError.value = null
  result.value = null
  if (!check()) {
    nextTick(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
    return
  }
  busy.value = true
  try {
    const r = await api<{ submission: { ref: string; flagged: boolean; flagReasons: string[] } }>('/api/supplier/submissions', {
      method: 'POST',
      body: { ...form, price: form.price.trim(), per: Number(form.per), reason: form.reason.trim(), clientKey },
    })
    result.value = r.submission
    clientKey = newClientKey()
    Object.assign(form, { price: '', reason: '' })
    items.value = (await api<{ items: Item[] }>('/api/supplier/items')).items
  } catch (e) {
    const err = e as ApiError
    serverError.value = err.message
    for (const d of err.details ?? []) if (d.field) errors[d.field] = d.message
  } finally { busy.value = false }
}
</script>

<template>
  <div>
    <div class="page-head"><div><h1>Submit a new price</h1><p>For {{ user?.supplierName }}. The item manager checks every price. You can follow yours under <NuxtLink to="/supplier/history">My submissions</NuxtLink>.</p></div></div>
    <LoadingState v-if="loading" label="Loading your items…" />
    <ErrorBox :message="loadError" />
    <EmptyState v-if="!loading && !loadError && !items.length" title="No items are linked to your company yet." hint="Ask the item manager to check that SAP or the price lists list your company for its items." />
    <div v-if="result" class="alert ok" role="status" tabindex="-1">
      Submission <strong>{{ result.ref }}</strong> was sent and is waiting for approval.
      <span v-if="result.flagged"> It was flagged for the item manager: {{ result.flagReasons.join(' ') }}</span>
    </div>
    <form v-if="items.length" class="card" novalidate @submit.prevent="submit">
      <ErrorBox :message="serverError" />
      <div class="field">
        <label for="material">Item</label>
        <select id="material" v-model="form.material" :aria-invalid="!!errors.material" aria-describedby="material-hint material-err">
          <option value="" disabled>Choose an item you supply</option>
          <option v-for="i in items" :key="i.material" :value="i.material">{{ i.material }} {{ i.description }}</option>
        </select>
        <p id="material-hint" class="hint">Only the items your company supplies are listed.</p>
        <p v-if="errors.material" id="material-err" class="field-error">{{ errors.material }}</p>
      </div>
      <div v-if="selected" class="alert info">
        <template v-if="selected.latest">Your current price: <strong>{{ selected.latest.currency }} {{ priceText(selected.latest.price) }}</strong> {{ perText(selected.latest.per) }}, since {{ dateText(selected.latest.since) }}.</template>
        <template v-else>No current price is recorded for your company on this item.</template>
        <span v-if="selected.pending"> You have {{ selected.pending }} submission(s) waiting for approval for this item.</span>
        <span v-if="!selected.knownInSap"> SAP has no price record for your company on this item yet.</span>
      </div>
      <div class="row fields">
        <div class="field">
          <label for="price">New price</label>
          <input id="price" v-model="form.price" inputmode="decimal" autocomplete="off" :aria-invalid="!!errors.price" aria-describedby="price-err" placeholder="e.g. 12.50">
          <p v-if="errors.price" id="price-err" class="field-error">{{ errors.price }}</p>
        </div>
        <div class="field">
          <label for="currency">Currency</label>
          <select id="currency" v-model="form.currency" :aria-invalid="!!errors.currency" aria-describedby="currency-err">
            <option v-for="c in CURRENCIES" :key="c" :value="c">{{ c }}</option>
          </select>
          <p v-if="errors.currency" id="currency-err" class="field-error">{{ errors.currency }}</p>
        </div>
        <div class="field">
          <label for="per">Price per</label>
          <select id="per" v-model.number="form.per" :aria-invalid="!!errors.per" aria-describedby="per-err">
            <option :value="1">1 unit</option><option :value="100">100 units</option><option :value="1000">1000 units</option>
          </select>
          <p v-if="errors.per" id="per-err" class="field-error">{{ errors.per }}</p>
        </div>
        <div class="field">
          <label for="eff">Effective date</label>
          <input id="eff" v-model="form.effectiveDate" type="date" :aria-invalid="!!errors.effectiveDate" aria-describedby="eff-hint eff-err">
          <p id="eff-hint" class="hint">The day the new price starts.</p>
          <p v-if="errors.effectiveDate" id="eff-err" class="field-error">{{ errors.effectiveDate }}</p>
        </div>
      </div>
      <div class="field">
        <label for="reason">Reason for the change (required)</label>
        <textarea id="reason" v-model="form.reason" maxlength="500" :aria-invalid="!!errors.reason" aria-describedby="reason-hint reason-err" />
        <p id="reason-hint" class="hint">Say what changed, for example "Aluminium price up 8% since July".</p>
        <p v-if="errors.reason" id="reason-err" class="field-error">{{ errors.reason }}</p>
      </div>
      <button type="submit" :disabled="busy">{{ busy ? 'Sending…' : 'Submit for approval' }}</button>
    </form>
  </div>
</template>
