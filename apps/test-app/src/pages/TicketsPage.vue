<script setup lang="ts">
import type { TicketDraft } from '../tickets'
import { ElButton, ElInput, ElRadioButton, ElRadioGroup } from 'element-plus'
import { computed, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TicketForm from '../components/TicketForm.vue'
import TicketTable from '../components/TicketTable.vue'
import { useTickets } from '../tickets'

const { tickets, addTicket, completeTicket } = useTickets()
const route = useRoute()
const router = useRouter()
const search = shallowRef('')
const formOpen = shallowRef(false)

const status = computed(() => {
  const value = route.query.status
  return value === 'open' || value === 'done'
    ? value
    : 'all'
})

const visibleTickets = computed(() => {
  const query = search.value.trim().toLowerCase()
  return tickets.value.filter(ticket =>
    (status.value === 'all' || ticket.status === status.value)
    && (ticket.title.toLowerCase().includes(query) || `tk-${ticket.id}`.includes(query)),
  )
})

function selectStatus(value: unknown) {
  const next = value === 'open' || value === 'done'
    ? value
    : undefined
  void router.replace({
    name: 'tickets',
    query: { status: next },
  })
}

function saveTicket(draft: TicketDraft) {
  addTicket(draft)
  search.value = ''
  selectStatus('all')
}
</script>

<template>
  <div class="page-heading">
    <div>
      <h1>工单列表</h1>
      <p>查找工单，或更新处理状态。</p>
    </div>
    <ElButton type="primary" size="large" @click="formOpen = true">
      新建工单
    </ElButton>
  </div>

  <search class="filters" aria-label="筛选工单">
    <div class="search-field">
      <label for="ticket-search">搜索工单</label>
      <ElInput
        id="ticket-search"
        v-model="search"
        name="query"
        type="search"
        placeholder="输入标题或工单编号"
      />
    </div>
    <ElRadioGroup :model-value="status" aria-label="工单状态" @update:model-value="selectStatus">
      <ElRadioButton value="all">
        全部
      </ElRadioButton>
      <ElRadioButton value="open">
        待处理
      </ElRadioButton>
      <ElRadioButton value="done">
        已完成
      </ElRadioButton>
    </ElRadioGroup>
  </search>
  <p class="result-count" role="status">
    {{ visibleTickets.length }} 张工单
  </p>

  <TicketTable :tickets="visibleTickets" @complete="completeTicket" />
  <TicketForm v-model="formOpen" @save="saveTicket" />
</template>

<style scoped>
.filters {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
}

.search-field {
  display: grid;
  gap: 0.25rem;
  inline-size: min(100%, 20rem);
}

.search-field label {
  font-weight: 600;
}

.result-count {
  margin-block: 0.75rem;
  color: var(--muted);
  font-size: 0.875rem;
}
</style>
