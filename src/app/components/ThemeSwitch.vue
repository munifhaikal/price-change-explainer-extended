<script setup lang="ts">
// Light and dark switch. public/theme.js applies the saved choice before the first paint.
const dark = useState<boolean>('dark', () => document.documentElement.dataset.theme === 'dark')
function toggle() {
  dark.value = !dark.value
  document.documentElement.dataset.theme = dark.value ? 'dark' : 'light'
  try { localStorage.setItem('theme', dark.value ? 'dark' : 'light') } catch { /* keep for this visit only */ }
}
</script>
<template>
  <button type="button" class="theme-switch" role="switch" :aria-checked="dark" @click="toggle">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" /></svg>
    Dark mode<span class="knob" aria-hidden="true" />
  </button>
</template>
