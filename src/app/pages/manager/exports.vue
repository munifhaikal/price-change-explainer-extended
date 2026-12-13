<script setup lang="ts">
definePageMeta({ roles: ['item_manager', 'admin'] })
interface Exp { id: number; created_at: string; file_name: string; row_count: number; created_by_name: string }
const { user } = useSession()
const exportsList = ref<Exp[]>([])
const waiting = ref(0)
const loading = ref(true)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const busy = ref(false)

async function load() {
  try {
    const r = await api<{ exports: Exp[]; waiting: number }>('/api/manager/exports')
    exportsList.value = r.exports
    waiting.value = r.waiting
  } catch (e) { error.value = (e as ApiError).message } finally { loading.value = false }
}
onMounted(load)

async function create() {
  busy.value = true
  error.value = null
  try {
    const r = await api<{ id: number; fileName: string; rowCount: number }>('/api/manager/exports', { method: 'POST' })
    notice.value = `${r.fileName} created with ${r.rowCount} price(s). Download it and key the prices into SAP (ME12), then mark it as entered.`
    await load()
  } catch (e) { error.value = (e as ApiError).message } finally { busy.value = false }
}

async function entered(e: Exp) {
  if (!confirm(`Confirm that all ${e.row_count} prices in ${e.file_name} were entered in SAP?`)) return
  try {
    const r = await api<{ updated: number }>(`/api/manager/exports/${e.id}/entered`, { method: 'POST' })
    notice.value = `${r.updated} price(s) marked as entered in SAP. The next SAP export import will confirm them.`
  } catch (err) { error.value = (err as ApiError).message }
}
</script>

<template>
  <div>
    <div class="page-head"><div><h1>SAP export</h1><p>This system cannot write to SAP. Create a file of approved prices, key them into SAP, then mark the file as entered. The next import checks that each price arrived.</p></div></div>
    <div v-if="notice" class="alert ok" role="status">{{ notice }}</div>
    <ErrorBox :message="error" />
    <div class="card">
      <div class="split">
        <p style="margin:0"><strong>{{ waiting }}</strong> approved {{ waiting === 1 ? 'price is' : 'prices are' }} waiting to be exported.</p>
        <button v-if="user?.role === 'item_manager'" :disabled="busy || !waiting" @click="create">{{ busy ? 'Creating…' : 'Create export file' }}</button>
      </div>
    </div>
    <LoadingState v-if="loading" />
    <EmptyState v-else-if="!exportsList.length" title="No export files yet." />
    <section v-else class="card flush" aria-labelledby="files">
      <div class="card-head"><h2 id="files">Export files</h2></div>
      <div class="table-scroll"><table>
        <caption class="sr-only">Export files</caption>
        <thead><tr><th>File</th><th class="num">Prices</th><th>Created</th><th>By</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          <tr v-for="e in exportsList" :key="e.id">
            <td><a :href="`/api/manager/exports/${e.id}`" :download="e.file_name">{{ e.file_name }}</a></td>
            <td class="num">{{ e.row_count }}</td>
            <td class="nowrap">{{ dateText(e.created_at) }}</td>
            <td>{{ e.created_by_name }}</td>
            <td><button v-if="user?.role === 'item_manager'" class="secondary small" @click="entered(e)">Mark entered in SAP</button></td>
          </tr>
        </tbody>
      </table></div>
    </section>
  </div>
</template>
