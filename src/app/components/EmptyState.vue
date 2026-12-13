<script setup lang="ts">
defineProps<{ title: string; hint?: string }>()
</script>
<template>
  <div class="card" role="status"><strong>{{ title }}</strong><p v-if="hint" class="muted" style="margin:4px 0 0">{{ hint }}</p></div>
</template>
