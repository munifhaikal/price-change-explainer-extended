<script setup lang="ts">
definePageMeta({ roles: ['supplier'] })
interface Sub { id: number; ref: string; material: string; itemDescription: string; price: string; currency: string; per: number; effectiveDate: string; reason: string; displayStatus: string; status: string; submittedAt: string; reviewedAt: string | null; reviewReason: string | null; flagged: boolean }
const subs = ref<Sub[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)

async function load() {
  try { subs.value = (await api<{ submissions: Sub[] }>('/api/supplier/submissions')).submissions } catch (e) { error.value = (e as ApiError).message } finally { loading.value = false }
}
onMounted(load)

async function withdraw(s: Sub) {
  if (!confirm(`Withdraw submission ${s.ref}? It stays in your history as withdrawn.`)) return
  error.value = null
  try {
    await api(`/api/supplier/submissions/${s.id}/withdraw`, { method: 'POST' })
    notice.value = `${s.ref} was withdrawn.`
    await load()
  } catch (e) { error.value = (e as ApiError).message }
}
</script>

<template>
  <div>
    <div class="page-head"><div><h1>My submissions</h1><p>Every price your company sent, newest first.</p></div></div>
    <div v-if="notice" class="alert ok" role="status">{{ notice }}</div>
    <ErrorBox :message="error" />
    <LoadingState v-if="loading" />
    <EmptyState v-else-if="!subs.length && !error" title="You have not submitted any prices yet." hint="Use Submit a price to send your first one." />
    <section v-else-if="subs.length" class="card flush" aria-label="Your prices"><div class="table-scroll">
      <table>
        <caption class="sr-only">Your price submissions</caption>
        <thead><tr><th>Item</th><th class="num">Price</th><th>Starts</th><th>Reason</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          <tr v-for="s in subs" :key="s.id">
            <td><strong>{{ itemName(s.itemDescription) }}</strong><div class="muted">{{ s.material }}, {{ s.ref }}</div></td>
            <td class="num">{{ s.currency }} {{ priceText(s.price) }}<div class="muted">{{ perText(s.per) }}</div></td>
            <td class="nowrap">{{ dateText(s.effectiveDate) }}</td>
            <td><div class="plain-reason">{{ s.reason }}</div>
              <div v-if="s.reviewReason" class="muted">Item manager: {{ s.reviewReason }}</div></td>
            <td><span :class="badgeClass(s.displayStatus)">{{ s.displayStatus }}</span><div class="muted nowrap" style="margin-top:5px">Sent {{ dateText(s.submittedAt) }}</div></td>
            <td><button v-if="s.status === 'pending'" class="secondary small" :aria-label="`Withdraw ${s.ref}`" @click="withdraw(s)">Withdraw</button></td>
          </tr>
        </tbody>
      </table>
    </div></section>
  </div>
</template>
