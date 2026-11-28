<script setup lang="ts">
import type { Ticket } from '../tickets'
import { ElButton, ElEmpty, ElTag } from 'element-plus'
import { priorityLabels } from '../tickets'
import TicketStatus from './TicketStatus.vue'

defineProps<{ tickets: readonly Ticket[] }>()
const emit = defineEmits<{ complete: [id: Ticket['id']] }>()
</script>

<template>
  <div class="surface">
    <div v-if="tickets.length" class="table-scroll" role="region" aria-label="工单记录" tabindex="0">
      <table aria-label="工单">
        <thead>
          <tr>
            <th scope="col">
              工单标题
            </th>
            <th scope="col">
              优先级
            </th>
            <th scope="col">
              状态
            </th>
            <th scope="col">
              操作
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ticket in tickets" :key="ticket.id">
            <th scope="row">
              <span class="ticket-id">{{ `TK-${ticket.id}` }}</span>
              <span>{{ ticket.title }}</span>
            </th>
            <td>
              <ElTag :type="ticket.priority === 'high' ? 'danger' : 'info'" effect="plain">
                {{ priorityLabels[ticket.priority] }}
              </ElTag>
            </td>
            <td>
              <TicketStatus :status="ticket.status" />
            </td>
            <td>
              <ElButton v-if="ticket.status === 'open'" type="primary" plain size="small" @click="emit('complete', ticket.id)">
                标记完成
              </ElButton>
              <span v-else>无需操作</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <ElEmpty v-else description="没有符合条件的工单" :image-size="76" />
  </div>
</template>

<style scoped>
.table-scroll {
  max-inline-size: 100%;
  overflow: auto;
  border-radius: inherit;
}

table {
  inline-size: 100%;
  min-inline-size: 35rem;
  border-collapse: separate;
  border-spacing: 0;
  text-align: start;
}

th,
td {
  padding: 0.875rem 1rem;
  text-align: start;
}

thead th {
  background: #f8fafb;
  color: var(--muted);
  font-size: 0.8125rem;
}

tbody th,
td {
  border-block-start: 1px solid var(--line);
}

tbody th {
  min-inline-size: 12rem;
  font-weight: 600;
}

.ticket-id {
  display: block;
}
</style>
