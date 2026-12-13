<script setup lang="ts">
definePageMeta({ roles: ['admin', 'item_manager'] })
interface Run { id: number; started_at: string; finished_at: string | null; status: string; costing_date: string | null; error: string | null; summary: Record<string, unknown> | null }
interface Flag { kind: string; material: string | null; message: string; source: string | null }
const runs = ref<Run[]>([])
const flags = ref<Flag[]>([])
const loading = ref(true)
const busy = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const kinds = computed(() => [...new Set(flags.value.map((f) => f.kind))])
const kind = ref('')
const shown = computed(() => flags.value.filter((f) => !kind.value || f.kind === kind.value))

async function load() {
  try { const r = await api<{ runs: Run[]; flags: Flag[] }>('/api/admin/import-runs'); runs.value = r.runs; flags.value = r.flags } catch (e) { error.value = (e as ApiError).message } finally { loading.value = false }
}
onMounted(load)
async function runNow() {
  busy.value = true; error.value = null
  try { await api('/api/admin/import', { method: 'POST' }); notice.value = 'Import finished.'; await load() } catch (e) { error.value = (e as ApiError).message } finally { busy.value = false }
}
const KINDS: Record<string, string> = {
  unreadable_value: 'Value cannot be read', no_reply: 'Supplier has not replied', old_bom_issue: "Last year's sheet", no_old_bom: 'No cost from last year', no_price_list: 'No price list',
  price_not_in_sap: 'Price missing in SAP', price_conflict: 'Prices disagree', unknown_vendor: 'Supplier not in SAP', cost_mismatch: 'Costs disagree', qty_changed: 'Quantity changed', costing_issue: 'Costing problem',
  supplier_not_in_sap: 'Supplier not in SAP', old_total_mismatch: 'Last year total disagrees', next_year_quotes: 'Next year quotes', export_issue: 'SAP export file', price_list_issue: 'Price list problem',
  duplicate_price_list: 'Two price lists', unknown_item: 'Item not in SAP', unmatched_supplier: 'Supplier name not matched', supplier_not_in_sap_for_item: 'Supplier has no SAP price',
}
const kindName = (k: string) => KINDS[k] ?? k.replaceAll('_', ' ')
</script>

<template>
  <div>
    <div class="page-head">
      <div><h1>Import</h1><p>Reads items, suppliers, costs and exchange rates from the SAP export files and the company's Excel files. The files are never changed, and running it again is safe.</p></div>
      <button type="button" :disabled="busy" @click="runNow">{{ busy ? 'Importing…' : 'Run the import again' }}</button>
    </div>
    <div v-if="notice" class="alert ok" role="status">{{ notice }}</div>
    <ErrorBox :message="error" />
    <LoadingState v-if="loading" />
    <template v-else>
      <section class="card flush" aria-labelledby="runs">
        <div class="card-head"><h2 id="runs">Latest imports</h2></div>
        <div class="table-scroll"><table>
          <caption class="sr-only">Import runs</caption>
          <thead><tr><th>Started</th><th>Result</th><th>SAP cost date</th><th class="num">Products</th><th class="num">Items</th><th class="num">Suppliers</th><th class="num">To check</th></tr></thead>
          <tbody><tr v-for="r in runs" :key="r.id">
            <td class="nowrap">{{ dateText(r.started_at) }}</td>
            <td><span :class="badgeClass(r.status === 'ok' ? 'approved' : r.status === 'failed' ? 'rejected' : 'pending')">{{ r.status === 'ok' ? 'Finished' : r.status }}</span><div v-if="r.error" class="small up">{{ r.error }}</div></td>
            <td class="nowrap">{{ dateText(r.costing_date) }}</td>
            <td class="num">{{ r.summary?.products ?? '–' }}</td><td class="num">{{ r.summary?.items ?? '–' }}</td>
            <td class="num">{{ r.summary?.suppliers ?? '–' }}<div v-if="r.summary?.suppliersNotInSap" class="muted">{{ r.summary.suppliersNotInSap }} not in SAP</div></td>
            <td class="num">{{ r.summary?.flags ?? '–' }}</td>
          </tr></tbody>
        </table></div>
      </section>
      <section class="card flush" aria-labelledby="flags">
        <div class="card-head">
          <div><h2 id="flags">Things to check ({{ flags.length }})</h2><p class="muted">Differences found in the files during the latest import.</p></div>
          <div class="field"><label for="k" class="sr-only">Show</label>
            <select id="k" v-model="kind"><option value="">All kinds</option><option v-for="k in kinds" :key="k" :value="k">{{ kindName(k) }}</option></select></div>
        </div>
        <div class="table-scroll"><table>
          <caption class="sr-only">Things to check</caption>
          <thead><tr><th>Kind</th><th>Item</th><th>What was found</th></tr></thead>
          <tbody><tr v-for="(f, i) in shown" :key="i"><td><strong>{{ kindName(f.kind) }}</strong></td><td>{{ f.material ?? '–' }}</td><td>{{ f.message }}<div v-if="f.source" class="muted">{{ f.source }}</div></td></tr></tbody>
        </table></div>
      </section>
    </template>
  </div>
</template>
