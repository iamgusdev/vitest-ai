import type { Router, RouterHistory } from 'vue-router'
import { createRouter } from 'vue-router'
import OverviewPage from './pages/OverviewPage.vue'
import TicketsPage from './pages/TicketsPage.vue'

export function createAppRouter(history: RouterHistory): Router {
  return createRouter({
    history,
    routes: [
      { path: '/', name: 'overview', component: OverviewPage },
      { path: '/tickets', name: 'tickets', component: TicketsPage },
    ],
  })
}
