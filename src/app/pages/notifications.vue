<script setup lang="ts">
interface Note { id: number; subject: string; body: string; link: string | null; created_at: string }
const notes = ref<Note[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
onMounted(async () => {
  try { notes.value = (await api<{ notifications: Note[] }>('/api/notifications')).notifications } catch (e) { error.value = (e as ApiError).message } finally { loading.value = false }
})
</script>
<template>
  <div>
    <div class="page-head"><div><h1>Notifications</h1><p>Messages about prices and approvals. E-mail is simulated, so they are shown here only.</p></div></div>
    <LoadingState v-if="loading" />
    <ErrorBox :message="error" />
    <EmptyState v-if="!loading && !error && !notes.length" title="No notifications yet." />
    <ul v-else-if="notes.length" class="card feed">
      <li v-for="n in notes" :key="n.id">
        <div class="split"><strong>{{ n.subject }}</strong> <span class="muted nowrap">{{ dateText(n.created_at) }}</span></div>
        <p style="margin:4px 0">{{ n.body }}</p>
        <NuxtLink v-if="n.link" :to="n.link">Open</NuxtLink>
      </li>
    </ul>
  </div>
</template>
