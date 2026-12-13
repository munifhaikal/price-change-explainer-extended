<script setup lang="ts">
// Where a reason comes from: a submission (supplier and date) or a price-list row (file, sheet, row).
defineProps<{ r: { id?: string; ref?: string; kind: string | null; supplier: string | null; date: string | null; source?: { file: string; sheet: string; row: number } | null; approved?: boolean | null; status?: string } }>()
</script>
<template>
  <span class="cite">
    {{ r.supplier ?? 'Unknown supplier' }}, {{ r.kind === 'submission' ? 'effective' : 'price list of' }} {{ dateText(r.date) }}<template v-if="r.kind === 'submission'">, {{ r.approved === false || r.status === 'pending' ? 'NOT approved yet' : 'approved' }}</template><br>
    {{ r.id ?? r.ref }}<template v-if="r.kind === 'submission'">, submitted in this system</template><template v-else-if="r.source">, {{ r.source.file }}, sheet "{{ r.source.sheet }}", row {{ r.source.row }}</template>
  </span>
</template>
