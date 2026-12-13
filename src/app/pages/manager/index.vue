<script setup lang="ts">
definePageMeta({ roles: ['item_manager', 'admin'] })
interface Sub {
  id: number; ref: string; supplierName: string; supplierKnownInSap: boolean; material: string; itemDescription: string; price: string; currency: string; per: number
  effectiveDate: string; reason: string; reasonStatus: string; status: string; displayStatus: string; previousPrice: string | null; previousCurrency: string | null
  previousPer: number | null; changePct: string | null; flagged: boolean; flagReasons: string[]; submittedAt: string; reviewedAt: string | null; reviewReason: string | null
  reviewerName: string | null; sapStatus: string
}
const { user } = useSession()
const canDecide = computed(() => user.value?.role === 'item_manager')
const tab = ref<'pending' | 'decided' | 'withdrawn'>('pending')
const subs = ref<Sub[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const notes = reactive<Record<number, string>>({})
const noteErrors = reactive<Record<number, string>>({})
const busy = ref<number | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try { subs.value = (await api<{ submissions: Sub[] }>(`/api/manager/queue?status=${tab.value}`)).submissions } catch (e) { error.value = (e as ApiError).message } finally { loading.value = false }
}
onMounted(load)
watch(tab, load)

const verdictLabel: Record<string, string> = { reason: 'reason given', vague: 'vague reason', none: 'no reason', suspicious: 'suspicious text' }

async function decide(s: Sub, decision: 'approve' | 'reject') {
  noteErrors[s.id] = ''
  const note = (notes[s.id] ?? '').trim()
  if (decision === 'reject' && note.length < 5) {
    noteErrors[s.id] = 'Write the reason for rejecting (the supplier will see it).'
    nextTick(() => document.getElementById(`note-${s.id}`)?.focus())
    return
  }
  busy.value = s.id
  try {
    await api(`/api/manager/submissions/${s.id}/decision`, { method: 'POST', body: { decision, note: note || undefined } })
    notice.value = `${s.ref} ${decision === 'approve' ? 'approved' : 'rejected'}.`
    await load()
  } catch (e) { error.value = (e as ApiError).message } finally { busy.value = null }
}
</script>

<template>
  <div>
    <div class="page-head"><div><h1>Approval queue</h1><p>Prices that need a careful check come first. Approved prices go to <NuxtLink to="/manager/exports">SAP export</NuxtLink>.</p></div></div>
    <div class="tabs" role="group" aria-label="Which submissions">
      <button type="button" class="tab" :aria-pressed="tab === 'pending'" @click="tab = 'pending'">Waiting</button>
      <button type="button" class="tab" :aria-pressed="tab === 'decided'" @click="tab = 'decided'">Decided</button>
      <button type="button" class="tab" :aria-pressed="tab === 'withdrawn'" @click="tab = 'withdrawn'">Withdrawn</button>
    </div>
    <div v-if="notice" class="alert ok" role="status">{{ notice }}</div>
    <ErrorBox :message="error" />
    <LoadingState v-if="loading" />
    <EmptyState v-else-if="!subs.length && !error" :title="tab === 'pending' ? 'Nothing is waiting for approval.' : 'No submissions here yet.'" />
    <article v-for="s in subs" v-else :key="s.id" :class="['card', { flag: s.flagged && s.status === 'pending' }]" :aria-labelledby="`h-${s.id}`">
      <div class="split">
        <h2 :id="`h-${s.id}`">{{ itemName(s.itemDescription) }}</h2>
        <span><span v-if="s.flagged" class="badge flag" style="margin-right:6px">Check carefully</span><span :class="badgeClass(s.displayStatus)">{{ s.displayStatus }}</span></span>
      </div>
      <p class="muted">{{ s.supplierName }}, item {{ s.material }}. {{ s.ref }}, sent {{ dateText(s.submittedAt) }}.</p>
      <div class="old-new">
        <div><span>Price now</span><b>{{ s.previousPrice ? `${s.previousCurrency} ${priceText(s.previousPrice)}` : 'None' }}</b> <small v-if="s.previousPer">{{ perText(s.previousPer) }}</small></div>
        <div><span>New price</span><b>{{ s.currency }} {{ priceText(s.price) }}</b> <small>{{ perText(s.per) }}</small></div>
        <div v-if="s.changePct"><span>Change in MYR</span><b :class="dirClass(s.changePct)">{{ pctText(s.changePct) }}</b></div>
        <div><span>Starts</span><b>{{ dateText(s.effectiveDate) }}</b></div>
      </div>
      <blockquote class="reason">{{ s.reason }}</blockquote>
      <p class="muted" style="margin:6px 0 14px">Supplier's reason. Automatic check: {{ verdictLabel[s.reasonStatus] ?? s.reasonStatus }}.</p>
      <ul v-if="s.flagReasons.length" class="alert warn">
        <li v-for="f in s.flagReasons" :key="f">{{ f }}</li>
      </ul>
      <p v-if="s.reviewedAt" style="margin:0">
        {{ s.status === 'approved' ? 'Approved' : 'Rejected' }} by {{ s.reviewerName ?? '–' }}, {{ dateText(s.reviewedAt) }}.
        <template v-if="s.reviewReason">Note: {{ s.reviewReason }}</template>
        <template v-if="s.status === 'approved'">{{ s.sapStatus === 'not_exported' ? 'Not exported to SAP yet.' : s.sapStatus === 'exported' ? 'Exported, waiting for entry in SAP.' : 'Entered in SAP.' }}</template>
      </p>
      <div v-if="s.status === 'pending' && canDecide" class="row fields">
        <div class="field" style="flex:3 1 260px;margin-bottom:0">
          <label :for="`note-${s.id}`">Note to the supplier (required to reject)</label>
          <input :id="`note-${s.id}`" v-model="notes[s.id]" maxlength="500" :aria-invalid="!!noteErrors[s.id]" :aria-describedby="`note-err-${s.id}`">
          <p v-if="noteErrors[s.id]" :id="`note-err-${s.id}`" class="field-error">{{ noteErrors[s.id] }}</p>
        </div>
        <div class="field no-label" style="flex:0 0 auto;display:flex;gap:10px;margin-bottom:0">
          <button type="button" class="ok" :disabled="busy === s.id" @click="decide(s, 'approve')">Approve</button>
          <button type="button" class="danger" :disabled="busy === s.id" @click="decide(s, 'reject')">Reject</button>
        </div>
      </div>
    </article>
  </div>
</template>
