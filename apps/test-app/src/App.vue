<script setup lang="ts">
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { RouterLink, RouterView } from 'vue-router'
import { provideTickets } from './tickets'

provideTickets()
</script>

<template>
  <ElConfigProvider :locale="zhCn">
    <header class="site-bar">
      <div class="shell bar-content">
        <RouterLink :to="{ name: 'overview' }" class="brand">
          <span class="brand-icon" aria-hidden="true">▧</span>
          工单实验台
        </RouterLink>

        <nav class="navigation" aria-label="主导航">
          <RouterLink :to="{ name: 'overview' }">
            概览
          </RouterLink>
          <RouterLink :to="{ name: 'tickets' }">
            工单列表
          </RouterLink>
        </nav>
      </div>
    </header>

    <main class="shell main-content">
      <RouterView />
    </main>
  </ElConfigProvider>
</template>

<style scoped>
.site-bar {
  border-block-end: 1px solid var(--line);
  background: var(--surface);
}

.bar-content,
.brand,
.navigation {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.bar-content {
  min-block-size: 4rem;
  justify-content: space-between;
  flex-wrap: wrap;
  padding-block: 0.5rem;
}

.brand {
  gap: 0.625rem;
  font-size: 1.125rem;
  font-weight: 700;
}

.brand-icon {
  display: grid;
  inline-size: 2rem;
  block-size: 2rem;
  place-items: center;
  border-radius: 0.5rem;
  background: var(--ink);
  color: #aef2da;
}

.navigation {
  gap: 0.25rem;
}

.navigation a {
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  color: var(--muted);
}

.navigation a:hover,
.navigation a[aria-current='page'] {
  background: #e6f6f0;
  color: var(--accent-ink);
}

.main-content {
  padding-block: clamp(2rem, 1rem + 4vw, 4rem);
}
</style>
