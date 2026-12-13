<script setup lang="ts">
definePageMeta({ roles: ['admin'] })
interface U { id: number; name: string; email: string; role: string; supplierName: string | null; disabled: boolean; locked: boolean; mustChangePassword: boolean; isDemo: boolean; lastLoginAt: string | null }
interface S { id: number; name: string; vendor_code: string | null; known_in_sap: boolean; items: number; accounts: number }
const users = ref<U[]>([])
const suppliers = ref<S[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const form = reactive({ name: '', email: '', role: 'supplier', supplierId: '' as string | number, password: '' })
const formError = ref<string | null>(null)
const busy = ref(false)

async function load() {
  try {
    const [u, s] = await Promise.all([api<{ users: U[] }>('/api/admin/users'), api<{ suppliers: S[] }>('/api/admin/suppliers')])
    users.value = u.users
    suppliers.value = s.suppliers
  } catch (e) { error.value = (e as ApiError).message } finally { loading.value = false }
}
onMounted(load)

async function create() {
  formError.value = null
  if (form.role === 'supplier' && !form.supplierId) { formError.value = 'Choose the supplier for a supplier account.'; return }
  busy.value = true
  try {
    await api('/api/admin/users', { method: 'POST', body: { ...form, supplierId: form.role === 'supplier' ? Number(form.supplierId) : null } })
    notice.value = `Account for ${form.email} created. Give the person the starting password privately; they must change it when they first sign in.`
    Object.assign(form, { name: '', email: '', password: '', supplierId: '' })
    await load()
  } catch (e) { formError.value = (e as ApiError).message } finally { busy.value = false }
}

async function act(u: U, action: 'disable' | 'enable' | 'unlock' | 'reset_password') {
  error.value = null
  let password: string | undefined
  if (action === 'reset_password') {
    password = prompt(`New starting password for ${u.email} (12+ characters; they must change it):`) ?? undefined
    if (!password) return
  } else if (action === 'disable' && !confirm(`Disable ${u.email}? They are signed out at once.`)) return
  try {
    await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { action, password } })
    notice.value = `${u.email}: ${action.replace('_', ' ')} done.`
    await load()
  } catch (e) { error.value = (e as ApiError).message }
}
</script>

<template>
  <div>
    <div class="page-head"><div><h1>Accounts</h1><p>People who can sign in, and the suppliers they belong to.</p></div></div>
    <div v-if="notice" class="alert ok" role="status">{{ notice }}</div>
    <ErrorBox :message="error" />
    <form class="card" novalidate @submit.prevent="create">
      <h2>Create an account</h2>
      <ErrorBox :message="formError" />
      <div class="row fields even">
        <div class="field"><label for="n">Name</label><input id="n" v-model="form.name" autocomplete="off"></div>
        <div class="field"><label for="e">E-mail</label><input id="e" v-model="form.email" type="email" autocomplete="off"></div>
        <div class="field"><label for="r">Role</label>
          <select id="r" v-model="form.role"><option value="supplier">Supplier</option><option value="item_manager">Item manager</option><option value="procurement">Procurement</option><option value="admin">Administrator</option></select></div>
        <div v-if="form.role === 'supplier'" class="field"><label for="s">Supplier</label>
          <select id="s" v-model="form.supplierId"><option value="" disabled>Choose…</option>
            <option v-for="s in suppliers" :key="s.id" :value="s.id">{{ s.name }}{{ s.known_in_sap ? '' : ' (not in SAP)' }}</option></select></div>
        <div class="field"><label for="p">Starting password</label><input id="p" v-model="form.password" type="password" autocomplete="new-password" aria-describedby="p-hint"><p id="p-hint" class="hint">At least 12 characters. They must change it.</p></div>
      </div>
      <button type="submit" :disabled="busy">Create account</button>
    </form>
    <LoadingState v-if="loading" />
    <section v-else class="card flush" aria-labelledby="all">
      <div class="card-head"><h2 id="all">All accounts</h2></div>
      <div class="table-scroll"><table>
        <caption class="sr-only">All accounts</caption>
        <thead><tr><th>Person</th><th>Role</th><th>Status</th><th class="hide-sm">Last sign-in</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td><strong>{{ u.name }}</strong><div class="muted">{{ u.email }}</div></td>
            <td>{{ ROLE_LABEL[u.role] }}<div v-if="u.supplierName" class="muted">{{ u.supplierName }}</div></td>
            <td><span v-if="u.disabled" class="badge rejected">disabled</span><span v-else-if="u.locked" class="badge pending">locked</span><span v-else class="badge approved">active</span></td>
            <td class="hide-sm nowrap">{{ dateText(u.lastLoginAt) }}</td>
            <td class="buttons">
              <button v-if="!u.disabled" class="secondary small" @click="act(u, 'disable')">Disable</button>
              <button v-else class="secondary small" @click="act(u, 'enable')">Enable</button>
              <button v-if="u.locked" class="secondary small" @click="act(u, 'unlock')">Unlock</button>
              <button class="secondary small" @click="act(u, 'reset_password')">Reset password</button>
            </td>
          </tr>
        </tbody>
      </table></div>
    </section>
    <section class="card flush" aria-labelledby="sup">
      <div class="card-head"><h2 id="sup">Suppliers</h2></div>
      <div class="table-scroll"><table>
        <caption class="sr-only">Suppliers</caption>
        <thead><tr><th>Supplier</th><th>SAP vendor</th><th class="num">Items</th><th class="num">Active accounts</th></tr></thead>
        <tbody>
          <tr v-for="s in suppliers" :key="s.id"><td>{{ s.name }}</td><td>{{ s.vendor_code ?? 'not in SAP' }}</td><td class="num">{{ s.items }}</td><td class="num">{{ s.accounts }}</td></tr>
        </tbody>
      </table></div>
    </section>
  </div>
</template>
