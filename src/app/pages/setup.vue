<script setup lang="ts">
// First-run pop-up of the desktop program (and later: Settings for an administrator on this PC).
interface Status { desktopMode: boolean; required: boolean; hasAdmin: boolean; configured: boolean; maskedKey: string; model: string; exportsDir: string; companyDir: string; sampleAvailable: boolean; sampleMode: boolean }
interface Folder { ok: boolean; message: string; found: string[] }
const s = useSession()
const st = ref<Status | null>(null)
const error = ref<string | null>(null)
const key = ref('')
const model = ref('')
const keyResult = ref<{ ok: boolean; message: string } | null>(null)
const testing = ref(false)
const useSample = ref(false)
const dirs = reactive({ exports: '', company: '' })
const checks = reactive<Record<'exports' | 'company', Folder | null>>({ exports: null, company: null })
const admin = reactive({ name: '', email: '', password: '', confirm: '' })
const saving = ref(false)
const done = ref<string | null>(null)

onMounted(async () => {
  try {
    st.value = await api<Status>('/api/setup/status')
    model.value = st.value.model
    dirs.exports = st.value.exportsDir
    dirs.company = st.value.companyDir
    useSample.value = st.value.sampleMode || (!st.value.exportsDir && st.value.sampleAvailable && st.value.required)
  } catch (e) { error.value = (e as ApiError).message }
})

watch([key, model], () => { keyResult.value = null })
const keyOk = computed(() => keyResult.value?.ok || (!key.value && !!st.value?.maskedKey))
const foldersOk = computed(() => useSample.value || (checks.exports?.ok && checks.company?.ok) || (!!st.value?.configured && !checks.exports && !checks.company && dirs.exports === st.value.exportsDir && dirs.company === st.value.companyDir))
const adminOk = computed(() => st.value?.hasAdmin || (admin.name && admin.email && admin.password.length >= 12 && admin.password === admin.confirm))
const canSave = computed(() => keyOk.value && foldersOk.value && adminOk.value && !saving.value)

async function testKey() {
  testing.value = true; keyResult.value = null
  try { keyResult.value = await api<{ ok: boolean; message: string }>('/api/setup/test-key', { method: 'POST', body: { key: key.value || undefined, model: model.value || undefined }, timeout: 30000 }) } catch (e) { keyResult.value = { ok: false, message: (e as ApiError).message } } finally { testing.value = false }
}
async function pick(kind: 'exports' | 'company') {
  try {
    const r = await api<{ path: string }>('/api/setup/pick-folder', { method: 'POST', body: { kind }, timeout: 310000 })
    if (r.path) { dirs[kind] = r.path; await check(kind) }
  } catch (e) { error.value = (e as ApiError).message }
}
async function check(kind: 'exports' | 'company') {
  checks[kind] = null
  if (!dirs[kind]) return
  try { checks[kind] = await api<Folder>('/api/setup/check-folder', { method: 'POST', body: { path: dirs[kind], kind } }) } catch (e) { checks[kind] = { ok: false, message: (e as ApiError).message, found: [] } }
}
async function save() {
  saving.value = true; error.value = null
  try {
    const r = await api<{ import: { products: number; items: number; flags: number } | null; demoAccounts: unknown[] }>('/api/setup/save', { method: 'POST', timeout: 120000, body: {
      key: key.value || undefined, model: model.value || undefined, useSample: useSample.value,
      exportsDir: useSample.value ? undefined : dirs.exports, companyDir: useSample.value ? undefined : dirs.company,
      admin: st.value?.hasAdmin ? undefined : { name: admin.name, email: admin.email, password: admin.password },
    } })
    done.value = r.import ? `Saved. Imported ${r.import.products} products and ${r.import.items} items (${r.import.flags} data warnings to review under Import).` : 'Saved.'
    await s.refresh()
    key.value = ''
  } catch (e) { error.value = (e as ApiError).message } finally { saving.value = false }
}
</script>

<template>
  <div class="narrow" style="max-width:720px">
    <h1>{{ st?.required ? 'Set up Price Change Explainer' : 'Settings' }}</h1>
    <ErrorBox :message="error" />
    <LoadingState v-if="!st && !error" label="Loading settings…" />
    <div v-if="st && !st.desktopMode" class="alert info">This server is set up through its .env file. See the README.</div>
    <form v-if="st && st.desktopMode && !done" @submit.prevent="save">
      <fieldset class="card">
        <legend><strong>1. AI key</strong></legend>
        <p class="small muted">Stored only on this computer, in your user profile. It is never shown again in full.</p>
        <div class="field">
          <label for="key">OpenAI API key</label>
          <input id="key" v-model="key" type="password" autocomplete="off" :placeholder="st.maskedKey ? `Saved: ${st.maskedKey} (leave empty to keep)` : 'sk-…'" aria-describedby="key-result">
        </div>
        <details class="small"><summary>Advanced</summary>
          <div class="field" style="margin-top:.5rem"><label for="model">Model</label><input id="model" v-model="model" autocomplete="off"></div>
        </details>
        <button type="button" class="secondary" :disabled="testing || (!key && !st.maskedKey)" @click="testKey">{{ testing ? 'Testing…' : 'Test key' }}</button>
        <p id="key-result" role="status" aria-live="polite" :class="keyResult ? (keyResult.ok ? 'down' : 'up') : ''">{{ keyResult?.message }}</p>
      </fieldset>

      <fieldset class="card">
        <legend><strong>2. Data</strong></legend>
        <p class="small muted">Only exported files are read. The program never connects to SAP.</p>
        <label v-if="st.sampleAvailable" class="check"><input v-model="useSample" type="checkbox"> Use the sample data (to try the program; creates demo accounts)</label>
        <template v-if="!useSample">
          <div v-for="k in (['exports', 'company'] as const)" :key="k" class="field">
            <label :for="`dir-${k}`">{{ k === 'exports' ? 'Folder with the SAP export files' : "Folder with the company's Excel files" }}</label>
            <div class="row" style="align-items:center">
              <input :id="`dir-${k}`" v-model="dirs[k]" style="flex:1 1 300px" :aria-describedby="`chk-${k}`" @change="check(k)">
              <button type="button" class="secondary" @click="pick(k)">Pick…</button>
              <button type="button" class="secondary" :disabled="!dirs[k]" @click="check(k)">Check</button>
            </div>
            <p :id="`chk-${k}`" role="status" class="small" :class="checks[k] ? (checks[k]!.ok ? 'down' : 'up') : ''">{{ checks[k]?.message }}</p>
          </div>
        </template>
      </fieldset>

      <fieldset v-if="!st.hasAdmin" class="card">
        <legend><strong>3. First administrator</strong></legend>
        <p class="small muted">There is no default password. Choose at least 12 characters mixing letters, digits and symbols.</p>
        <div class="field"><label for="an">Name</label><input id="an" v-model="admin.name" autocomplete="name"></div>
        <div class="field"><label for="ae">E-mail</label><input id="ae" v-model="admin.email" type="email" autocomplete="username"></div>
        <div class="field"><label for="ap">Password</label><input id="ap" v-model="admin.password" type="password" autocomplete="new-password"></div>
        <div class="field"><label for="ac">Repeat password</label><input id="ac" v-model="admin.confirm" type="password" autocomplete="new-password" :aria-invalid="!!admin.confirm && admin.confirm !== admin.password">
          <p v-if="admin.confirm && admin.confirm !== admin.password" class="field-error">The passwords do not match.</p></div>
      </fieldset>

      <p v-if="!keyOk" class="small muted">Press Test key first; Save becomes available once the key works.</p>
      <button type="submit" :disabled="!canSave">{{ saving ? 'Saving and importing…' : 'Save' }}</button>
    </form>
    <div v-if="done" class="alert ok" role="status">{{ done }} <NuxtLink :to="s.user.value ? homeFor(s.user.value.role) : '/login'">Continue</NuxtLink></div>
  </div>
</template>
