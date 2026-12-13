<script setup lang="ts">
definePageMeta({ roles: ['admin'] })
interface E { id: number; at: string; actor_label: string; actor_name: string | null; action: string; entity: string; entity_id: string | null; old_value: string | null; new_value: string | null; reason: string | null; request_id: string | null }
const entries = ref<E[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const chain = ref<{ intact: boolean; firstBrokenId: number | null; entries: number } | null>(null)
const action = ref('')
async function load(before?: number) {
  try {
    const q = new URLSearchParams()
    if (before) q.set('before', String(before))
    if (action.value) q.set('action', action.value)
    const r = await api<{ entries: E[] }>(`/api/admin/audit?${q}`)
    entries.value = before ? [...entries.value, ...r.entries] : r.entries
  } catch (e) { error.value = (e as ApiError).message } finally { loading.value = false }
}
onMounted(async () => { await load(); chain.value = await api<NonNullable<typeof chain.value>>('/api/admin/audit/verify').catch(() => null) })
watch(action, () => load())
const ACTIONS: Record<string, string> = {
  login: 'Signed in',
  login_failed: 'Wrong password',
  account_locked: 'Account locked',
  logout: 'Signed out',
  submission_created: 'Price submitted',
  submission_approved: 'Price approved',
  submission_rejected: 'Price rejected',
  submission_withdrawn: 'Price withdrawn',
  price_change: 'Latest price changed',
  sap_export_created: 'SAP export file created',
  sap_entry_confirmed: 'Entered in SAP',
  user_created: 'Account created',
  user_disable: 'Account disabled',
  user_enable: 'Account enabled',
  user_unlock: 'Account unlocked',
  user_reset_password: 'Password reset',
  password_changed: 'Password changed',
  legacy_import: 'Data imported',
  settings_saved: 'Settings saved',
}
const ENTITIES: Record<string, string> = { submission: 'Submission S', user: 'Account ', sap_export: 'Export file ', import_run: 'Import ', supplier_item: 'Supplier and item ', settings: 'Settings' }
const what = (e: E) => `${ENTITIES[e.entity] ?? `${e.entity} `}${e.entity_id ?? ''}`
/** Stored values are JSON objects; show them as plain "name: value" lines. */
function lines(v: string | null): [string, string][] {
  if (!v) return []
  try {
    const o = JSON.parse(v) as unknown
    if (o && typeof o === 'object') return Object.entries(o).map(([k, x]) => [k.replaceAll('_', ' '), Array.isArray(x) ? x.join(', ') : x !== null && typeof x === 'object' ? JSON.stringify(x) : String(x ?? '–')])
  } catch { /* plain text */ }
  return [['value', v]]
}
</script>

<template>
  <div>
    <div class="page-head"><div><h1>Audit trail</h1><p>Who did what, and when. These records can only be added, never edited or deleted.</p></div></div>
    <ErrorBox :message="error" />
    <div v-if="chain && !chain.intact" class="alert error" role="status">Record {{ chain.firstBrokenId }} does not match the one before it. Records were changed outside this application.</div>
    <section class="card flush" aria-label="Audit records">
      <div class="card-head">
        <div class="field"><label for="act">Show</label>
          <select id="act" v-model="action">
            <option value="">Everything</option>
            <option v-for="(name, a) in ACTIONS" :key="a" :value="a">{{ name }}</option>
          </select></div>
        <span v-if="chain?.intact" class="badge approved" role="status" title="Each record carries a hash of the one before, so a changed record is noticed.">All {{ chain.entries }} records checked, none changed</span>
      </div>
      <LoadingState v-if="loading" />
      <div v-else class="table-scroll"><table>
        <caption class="sr-only">Audit records, newest first</caption>
        <thead><tr><th>When</th><th>Who</th><th>What happened</th><th>Record</th><th>Details</th></tr></thead>
        <tbody><tr v-for="e in entries" :key="e.id">
          <td class="nowrap">{{ dateText(e.at) }}</td><td>{{ e.actor_name ?? e.actor_label }}</td><td><strong>{{ ACTIONS[e.action] ?? e.action }}</strong></td>
          <td>{{ what(e) }}</td>
          <td style="width:34%"><details>
            <summary>Show</summary>
            <dl class="changes">
              <template v-for="[k, v] in lines(e.old_value)" :key="`o${k}`"><dt>Before, {{ k }}</dt><dd>{{ v }}</dd></template>
              <template v-for="[k, v] in lines(e.new_value)" :key="`n${k}`"><dt>{{ e.old_value ? `After, ${k}` : k }}</dt><dd>{{ v }}</dd></template>
              <template v-if="e.reason"><dt>Reason</dt><dd>{{ e.reason }}</dd></template>
              <dt>Record number</dt><dd>{{ e.id }}</dd>
            </dl>
          </details></td>
        </tr></tbody>
      </table></div>
    </section>
    <button v-if="entries.length && entries.length % 100 === 0" type="button" class="secondary" @click="load(entries[entries.length - 1]!.id)">Load older</button>
  </div>
</template>
