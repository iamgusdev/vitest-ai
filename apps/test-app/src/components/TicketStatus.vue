<script setup lang="ts">
import type { TicketStatus } from '../tickets'
import { ElTag } from 'element-plus'
import { statusLabels } from '../tickets'

defineProps<{ status: TicketStatus }>()
</script>

<template>
  <ElTag :type="status === 'done' ? 'success' : 'warning'" effect="light" round>
    {{ statusLabels[status] }}
  </ElTag>
</template>
