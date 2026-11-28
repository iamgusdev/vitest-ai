<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import TicketStatus from '../components/TicketStatus.vue'
import { useTickets } from '../tickets'

const { summary, tickets } = useTickets()

const metrics = computed(() => [
  { label: '全部工单', count: summary.value.total, status: undefined },
  { label: '待处理', count: summary.value.open, status: 'open' },
  { label: '已完成', count: summary.value.done, status: 'done' },
])
const recent = computed(() => tickets.value.slice(0, 3))
</script>

<template>
  <div class="page-heading">
    <div>
      <h1>工单概览</h1>
      <p>查看处理进度，或按状态打开工单列表。</p>
    </div>
  </div>

  <section aria-label="工单统计" class="metrics">
    <RouterLink
      v-for="metric in metrics"
      :key="metric.label"
      :to="{ name: 'tickets', query: { status: metric.status } }"
      class="metric surface"
    >
      <span class="metric-label">{{ metric.label }}</span>
      <strong>{{ metric.count }}</strong>
      <span class="metric-arrow" aria-hidden="true">↗</span>
    </RouterLink>
  </section>

  <section class="recent surface" aria-labelledby="recent-title">
    <div class="recent-heading">
      <h2 id="recent-title">
        最近录入
      </h2>
      <RouterLink :to="{ name: 'tickets' }" class="text-link">
        查看全部 <span aria-hidden="true">→</span>
      </RouterLink>
    </div>
    <ul class="recent-list">
      <li v-for="ticket in recent" :key="ticket.id">
        <div class="recent-name">
          <span class="ticket-id">TK-{{ ticket.id }}</span>
          {{ ticket.title }}
        </div>
        <TicketStatus :status="ticket.status" />
      </li>
    </ul>
  </section>
</template>

<style scoped>
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: 1rem;
  margin-block-end: 1.5rem;
}

.metric {
  position: relative;
  display: grid;
  gap: 0.25rem;
  padding: 1.25rem;
}

.metric:hover {
  border-color: var(--accent);
}

.metric-label {
  color: var(--muted);
}

.metric strong {
  font-size: 2.5rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.metric-arrow {
  position: absolute;
  inset-block-start: 1.25rem;
  inset-inline-end: 1.25rem;
  color: var(--accent-ink);
}

.recent-heading,
.recent-list li,
.recent-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.recent-heading,
.recent-list li {
  justify-content: space-between;
  padding: 1rem 1.25rem;
}

.recent-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.recent-list li {
  border-block-start: 1px solid var(--line);
}
</style>
