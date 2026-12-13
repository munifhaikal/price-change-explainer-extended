<script setup lang="ts">
const { user, sampleMode, logout } = useSession()
const unread = ref(0)

const ICON: Record<string, string> = {
  price: 'M12 3v18M16.5 7.5C15.5 6.5 14 6 12 6 9.5 6 8 7.2 8 9c0 4 8.5 2 8.5 6 0 1.9-1.8 3-4.5 3-2 0-3.5-.6-4.5-1.8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  check: 'M4 12l5 5L20 6',
  file: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  chart: 'M4 18l5-6 4 3 7-9M15 6h5v5',
  import: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 2-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M17 14c3 0 4 2 4 5',
  record: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  ai: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
}

const links = computed(() => {
  const r = user.value?.role
  if (!r) return []
  const costs = { to: '/procurement', label: 'Product costs', icon: 'chart' }
  const imports = { to: '/admin/import', label: 'Import', icon: 'import' }
  const all: Record<string, { to: string; label: string; icon: string }[]> = {
    supplier: [{ to: '/supplier/submit', label: 'Submit a price', icon: 'price' }, { to: '/supplier/history', label: 'My submissions', icon: 'list' }],
    item_manager: [{ to: '/manager', label: 'Approval queue', icon: 'check' }, { to: '/manager/exports', label: 'SAP export', icon: 'file' }, costs, imports],
    procurement: [costs],
    admin: [{ to: '/admin/users', label: 'Accounts', icon: 'people' }, imports, { to: '/admin/audit', label: 'Audit trail', icon: 'record' }, { to: '/admin/ai', label: 'AI usage', icon: 'ai' }, costs],
  }
  return [...(all[r] ?? []), { to: '/notifications', label: 'Notifications', icon: 'bell' }]
})

async function loadUnread() {
  if (!user.value) return
  try {
    const r = await api<{ notifications: { read_at: string | null }[] }>('/api/notifications')
    unread.value = r.notifications.filter((n) => !n.read_at).length
  } catch { /* the bell is optional */ }
}
onMounted(loadUnread)
watch(() => useRoute().path, loadUnread)
</script>

<template>
  <div :class="user ? 'signed-in' : 'signed-out'">
    <a href="#main" class="skip">Skip to main content</a>
    <header v-if="user" class="sidebar">
      <NuxtLink to="/" class="brand"><span class="brand-mark" aria-hidden="true">P</span><span>Price Change Explainer<small>Supplier prices and costs</small></span></NuxtLink>
      <nav class="nav-tabs" aria-label="Main">
        <NuxtLink v-for="l in links" :key="l.to" :to="l.to" exact-active-class="active">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON[l.icon]" /></svg>{{ l.label }}
          <span v-if="l.icon === 'bell' && unread" class="nav-count">{{ unread }}</span>
        </NuxtLink>
      </nav>
      <ThemeSwitch />
      <div class="side-foot">
        <div class="who"><span class="muted">{{ ROLE_LABEL[user.role] }}</span><strong>{{ user.name }}</strong><NuxtLink to="/account/password" class="small">Change password</NuxtLink></div>
        <button type="button" class="quiet" @click="logout">Sign out</button>
      </div>
    </header>
    <main id="main" class="container" tabindex="-1">
      <div v-if="!user" class="login-head brand"><span class="brand-mark" aria-hidden="true">P</span><span>Price Change Explainer<small>Supplier prices and costs</small></span></div>
      <slot />
      <div v-if="!user" class="narrow"><ThemeSwitch /></div>
      <footer v-else class="foot"><span v-if="sampleMode" role="note">Sample data. The suppliers and prices are made up for demonstration. </span>Prices come from SAP export files. This system never writes to SAP.</footer>
    </main>
  </div>
</template>
