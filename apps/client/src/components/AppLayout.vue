<template>
  <div class="app-shell">
    <!-- ── Header ─────────────────────────────────────────────────────────── -->
    <header class="app-header">
      <div class="header-left">
        <img src="/logo.svg" alt="" class="logo-icon" />
        <span class="logo-text">OpenCode Observability</span>
      </div>

      <div class="header-center">
        <div class="connection-pill" :class="{ connected: isConnected }">
          <span class="pulse-dot"></span>
          <span>{{ isConnected ? 'Live' : 'Offline' }}</span>
        </div>
      </div>

      <div class="header-right">
        <div class="stat-pill">
          <span class="stat-value">{{ events.length }}</span>
          <span class="stat-label">events</span>
        </div>
      </div>
    </header>

    <!-- ── Body ──────────────────────────────────────────────────────────── -->
    <div class="app-body">
      <!-- Sidebar navigation -->
      <nav class="app-nav" aria-label="Main navigation">
        <RouterLink to="/"          class="nav-item" :class="{ active: route.path === '/' }">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
          </svg>
          <span>Events</span>
        </RouterLink>

        <RouterLink to="/sessions"  class="nav-item" :class="{ active: route.path.startsWith('/sessions') }">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
            <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
          </svg>
          <span>Sessions</span>
        </RouterLink>

        <RouterLink to="/costs"     class="nav-item" :class="{ active: route.path === '/costs' }">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="12" y1="1" x2="12" y2="23"/>
            <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>
          </svg>
          <span>Costs</span>
        </RouterLink>

        <RouterLink to="/models"    class="nav-item" :class="{ active: route.path === '/models' }">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="3"/>
            <path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/>
          </svg>
          <span>Models</span>
        </RouterLink>
      </nav>

      <!-- Main content area -->
      <main class="app-main">
        <slot />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRoute } from 'vue-router'
import { useWebSocket } from '../composables/useWebSocket'

const route = useRoute()
const { events, isConnected } = useWebSocket()
</script>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--bg-primary);
}

/* ── Header ──────────────────────────────────────────────────────────────── */
.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.875rem 1.5rem;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
  z-index: 10;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}

.logo-icon  { width: 28px; height: 28px; object-fit: contain; }
.logo-text  { font-size: 1rem; font-weight: 700; letter-spacing: -0.02em; color: var(--text-primary); }

.header-center { display: flex; align-items: center; }

.connection-pill {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.3rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 100px;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--text-muted);
  transition: all 0.2s;
}

.connection-pill.connected {
  background: rgba(34,197,94,0.1);
  border-color: rgba(34,197,94,0.3);
  color: var(--accent-green);
}

.pulse-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 0.4; transform: scale(1); }
  50%       { opacity: 1;   transform: scale(1.1); }
}

.header-right { display: flex; align-items: center; }

.stat-pill {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.3rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 100px;
}

.stat-value { font-size: 0.875rem; font-weight: 700; color: var(--text-primary); }
.stat-label { font-size: 0.75rem;  color: var(--text-secondary); }

/* ── Body ────────────────────────────────────────────────────────────────── */
.app-body {
  flex: 1;
  display: flex;
  overflow: hidden;
}

/* ── Sidebar nav ─────────────────────────────────────────────────────────── */
.app-nav {
  width: 200px;
  flex-shrink: 0;
  background: var(--bg-secondary);
  border-right: 1px solid var(--border-color);
  padding: 1rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  overflow-y: auto;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 0.875rem;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  text-decoration: none;
  font-size: 0.875rem;
  font-weight: 500;
  transition: all 0.15s;
}

.nav-item svg {
  width: 16px; height: 16px;
  flex-shrink: 0;
}

.nav-item:hover { background: var(--bg-tertiary); color: var(--text-primary); }

.nav-item.active {
  background: rgba(99,102,241,0.12);
  color: var(--accent-indigo);
}

/* ── Main content ────────────────────────────────────────────────────────── */
.app-main {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
</style>
