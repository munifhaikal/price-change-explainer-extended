<script setup lang="ts">
const { user, refresh } = useSession()
const current = ref('')
const next = ref('')
const again = ref('')
const error = ref<string | null>(null)
const done = ref(false)
const busy = ref(false)

async function submit() {
  error.value = null
  if (next.value !== again.value) { error.value = 'The two new passwords are not the same.'; return }
  busy.value = true
  try {
    await api('/api/auth/password', { method: 'POST', body: { current: current.value, next: next.value } })
    done.value = true
    current.value = next.value = again.value = ''
    await refresh()
  } catch (e) {
    error.value = (e as ApiError).message
  } finally { busy.value = false }
}
</script>

<template>
  <div class="narrow">
    <h1>Change password</h1>
    <div v-if="user?.mustChangePassword" class="alert warn">Your administrator gave you a starting password. Choose your own before you continue.</div>
    <div v-if="done" class="alert ok" role="status">Your password was changed. <NuxtLink :to="homeFor(user?.role)">Continue</NuxtLink></div>
    <form class="card" novalidate @submit.prevent="submit">
      <ErrorBox :message="error" />
      <div class="field"><label for="cur">Current password</label><input id="cur" v-model="current" type="password" autocomplete="current-password" required></div>
      <div class="field">
        <label for="new">New password</label>
        <input id="new" v-model="next" type="password" autocomplete="new-password" required aria-describedby="new-hint">
        <p id="new-hint" class="hint">At least 12 characters, mixing three of: lower case, upper case, digits and symbols.</p>
      </div>
      <div class="field"><label for="again">New password again</label><input id="again" v-model="again" type="password" autocomplete="new-password" required></div>
      <button type="submit" :disabled="busy">{{ busy ? 'Saving…' : 'Change password' }}</button>
    </form>
  </div>
</template>
