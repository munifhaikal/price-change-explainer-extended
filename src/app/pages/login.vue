<script setup lang="ts">
const { refresh, user, sampleMode } = useSession()
const email = ref('')
const password = ref('')
const error = ref<string | null>(null)
const busy = ref(false)

async function submit() {
  error.value = null
  if (!email.value.trim() || !password.value) {
    error.value = 'Enter your e-mail and password.'
    return
  }
  busy.value = true
  try {
    await api('/api/auth/login', { method: 'POST', body: { email: email.value.trim(), password: password.value } })
    password.value = ''
    await refresh()
    await navigateTo(user.value?.mustChangePassword ? '/account/password' : homeFor(user.value?.role))
  } catch (e) {
    error.value = (e as ApiError).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="narrow">
    <h1>Sign in</h1>
    <form class="card" novalidate @submit.prevent="submit">
      <ErrorBox :message="error" />
      <div class="field">
        <label for="email">E-mail</label>
        <input id="email" v-model="email" type="email" autocomplete="username" required :aria-invalid="!!error">
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" v-model="password" type="password" autocomplete="current-password" required :aria-invalid="!!error">
      </div>
      <button type="submit" :disabled="busy">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
      <p class="hint">Forgot your password? Ask your administrator. Five wrong tries lock the account for 15 minutes.</p>
    </form>
    <p class="muted"><NuxtLink to="/privacy">Privacy notice</NuxtLink></p>
    <details v-if="sampleMode">
      <summary>Demonstration accounts</summary>
      <dl class="changes">
        <dt>Item manager</dt><dd><code>manager@demo.test</code></dd>
        <dt>Procurement</dt><dd><code>procurement@demo.test</code></dd>
        <dt>Suppliers</dt><dd>listed on the Accounts page</dd>
        <dt>Sign in with</dt><dd><code>Sample-Demo-2026!</code> unless your administrator set another</dd>
      </dl>
    </details>
  </div>
</template>
