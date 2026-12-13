<script setup lang="ts">
defineProps<{ label?: string }>()
</script>
<template>
  <p class="muted" role="status" aria-live="polite">{{ label ?? 'Loading…' }}</p>
</template>
