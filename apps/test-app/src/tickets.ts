import type { ComputedRef, InjectionKey } from 'vue'
import { computed, inject, provide, shallowRef } from 'vue'

export const statusLabels = { open: '待处理', done: '已完成' }
export const priorityLabels = { normal: '普通', high: '高' }

export type TicketStatus = keyof typeof statusLabels
export type TicketPriority = keyof typeof priorityLabels

export interface TicketDraft {
  title: string
  priority: TicketPriority
}

export interface Ticket extends TicketDraft {
  id: number
  status: TicketStatus
}

interface TicketStore {
  tickets: ComputedRef<readonly Ticket[]>
  summary: ComputedRef<Record<'total' | TicketStatus, number>>
  addTicket: (draft: TicketDraft) => void
  completeTicket: (id: Ticket['id']) => void
}

const initialTickets: readonly Ticket[] = [
  {
    id: 104,
    title: '修复设备登记表单',
    priority: 'high',
    status: 'open',
  },
  {
    id: 103,
    title: '导出巡检记录',
    priority: 'normal',
    status: 'open',
  },
  {
    id: 102,
    title: '更新仓库值班安排',
    priority: 'normal',
    status: 'done',
  },
  {
    id: 101,
    title: '补充资产分类选项',
    priority: 'normal',
    status: 'open',
  },
]

function createTicketStore(): TicketStore {
  const records = shallowRef(initialTickets)
  let nextId = 105

  const tickets = computed(() => records.value)
  const summary = computed(() => {
    const total = records.value.length
    const open = records.value.filter(ticket => ticket.status === 'open').length
    return { total, open, done: total - open }
  })

  function addTicket(draft: TicketDraft): void {
    const ticket: Ticket = { ...draft, id: nextId++, status: 'open' }
    records.value = [ticket, ...records.value]
  }

  function completeTicket(id: Ticket['id']): void {
    records.value = records.value.map(ticket =>
      ticket.id === id
        ? { ...ticket, status: 'done' }
        : ticket,
    )
  }

  return {
    tickets,
    summary,
    addTicket,
    completeTicket,
  }
}

const ticketStoreKey: InjectionKey<TicketStore> = Symbol('tickets')

export function provideTickets(): void {
  provide(ticketStoreKey, createTicketStore())
}

export function useTickets(): TicketStore {
  const store = inject(ticketStoreKey)
  if (!store)
    throw new Error('Ticket pages require the app ticket store.')
  return store
}
