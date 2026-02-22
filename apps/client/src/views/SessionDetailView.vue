<template>
  <div class="session-detail-view">
    <!-- Back navigation -->
    <div class="view-header">
      <button class="back-btn" @click="$router.push('/sessions')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
        Sessions
      </button>
      <div class="session-title">
        <span class="color-dot" :style="{ background: getSessionColor(sessionId) }"></span>
        <span class="mono">{{ sessionId }}</span>
        <span class="status-badge" :class="stats?.status === 'active' ? 'status-active' : 'status-completed'">
          {{ stats?.status ?? 'active' }}
        </span>
      </div>
    </div>

    <div v-if="loading" class="loading-state">Loading session…</div>
    <div v-if="error" class="error-banner">{{ error }}</div>
    <template v-else-if="!loading">
      <!-- ── Stat cards ──────────────────────────────────────────────────── -->
      <div class="stat-cards">
        <div class="stat-card">
          <span class="stat-label">Events</span>
          <span class="stat-value">{{ stats.eventCount }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Tool Calls</span>
          <span class="stat-value">{{ stats.toolCallCount }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Errors</span>
          <span class="stat-value" :class="{ 'text-error': stats.errorCount > 0 }">{{ stats.errorCount }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Total Cost</span>
          <span class="stat-value">${{ stats.totalCost?.toFixed(4) ?? '0.0000' }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Tokens In</span>
          <span class="stat-value">{{ formatNumber(stats.totalTokensInput ?? 0) }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Tokens Out</span>
          <span class="stat-value">{{ formatNumber(stats.totalTokensOutput ?? 0) }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Duration</span>
          <span class="stat-value">{{ formatDuration(stats.lastEventTime - stats.startTime) }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Models</span>
          <span class="stat-value">{{ stats.modelsUsed }}</span>
        </div>
      </div>

      <!-- ── Main content: event list + tool calls ─────────────────────── -->
      <div class="content-grid">
        <!-- Event list -->
        <div class="panel">
          <h3 class="panel-title">Events <span class="count">{{ events.length }}</span></h3>
          <div class="event-list">
            <div
              v-for="event in events"
              :key="event.id"
              class="event-row"
              :class="{ selected: selectedEvent?.id === event.id }"
              @click="selectedEvent = selectedEvent?.id === event.id ? null : event"
            >
              <span class="type-dot" :class="getStatusClass(event)"></span>
              <span class="evt-type">{{ formatEventType(event.eventType) }}</span>
              <span v-if="event.toolName" class="evt-tool mono">{{ event.toolName }}</span>
              <span v-if="event.modelId" class="evt-model">{{ truncate(event.modelId, 14) }}</span>
              <span v-if="event.cost != null" class="evt-cost">${{ event.cost.toFixed(4) }}</span>
              <span class="evt-time">{{ formatTime(event.timestamp) }}</span>
            </div>
          </div>
        </div>

        <!-- Tool calls -->
        <div class="panel">
          <h3 class="panel-title">Tool Calls <span class="count">{{ tools.length }}</span></h3>
          <div v-if="tools.length === 0" class="panel-empty">No tool calls recorded</div>
          <div v-else class="tool-list">
            <div v-for="(t, i) in tools" :key="i" class="tool-row">
              <span class="tool-status-dot" :class="t.status === 'error' ? 'dot-error' : 'dot-success'"></span>
              <span class="tool-name mono">{{ t.toolName }}</span>
              <span v-if="t.modelId" class="tool-model">{{ truncate(t.modelId, 14) }}</span>
              <span class="tool-duration">{{ t.duration != null ? formatDuration(t.duration) : 'N/A' }}</span>
              <span class="tool-status" :class="t.status === 'error' ? 'text-error' : 'text-success'">
                {{ t.status }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- ── Detail panel ───────────────────────────────────────────────── -->
      <transition name="panel">
        <div v-if="selectedEvent" class="detail-panel-wrapper">
          <div class="detail-panel-header">
            <span>Event Detail</span>
            <button class="close-btn" @click="selectedEvent = null">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <DetailPanel :event="selectedEvent" />
        </div>
      </transition>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, watch, ref } from 'vue'
import { useRoute } from 'vue-router'
import { getSessionColor } from '../composables/useSessionColors'
import { formatEventType, formatDuration, formatNumber, truncate } from '../utils/format'
import DetailPanel from '../components/DetailPanel.vue'
import type { EventRecord } from '../types'

const API_URL  = import.meta.env.VITE_API_URL || 'http://localhost:4000'
const route    = useRoute()
const sessionId = computed(() => route.params.id as string)

const loading       = ref(true)
const error         = ref<string | null>(null)
const stats         = ref<any>({})
const events        = ref<EventRecord[]>([])
const tools         = ref<any[]>([])
const selectedEvent = ref<EventRecord | null>(null)

async function loadSession() {
  loading.value = true
  error.value = null
  try {
    const [sessionRes, toolsRes] = await Promise.all([
      fetch(`${API_URL}/sessions/${encodeURIComponent(sessionId.value)}`),
      fetch(`${API_URL}/sessions/${encodeURIComponent(sessionId.value)}/tools`),
    ])
    if (!sessionRes.ok || !toolsRes.ok) throw new Error('Failed to load session')
    const sessionData = await sessionRes.json()
    const toolsData   = await toolsRes.json()
    stats.value  = sessionData.stats  ?? {}
    events.value = sessionData.events ?? []
    tools.value  = toolsData.tools    ?? []
  } catch (err) {
    console.error('[SessionDetail] Failed to load:', err)
    error.value = 'Failed to load session details. Check server connection.'
  } finally {
    loading.value = false
  }
}

watch(sessionId, () => loadSession(), { immediate: true })

function getStatusClass(event: any) {
  if (event.eventType?.includes('error')) return 'dot-error'
  if (event.eventType?.includes('stop'))  return 'dot-warning'
  return 'dot-success'
}

function formatTime(ts: number) {
  return new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}


</script>

<style scoped>
.session-detail-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 1.5rem;
  gap: 1.25rem;
  position: relative;
}

.view-header {
  display: flex;
  align-items: center;
  gap: 1.5rem;
}

.back-btn {
  display: flex; align-items: center; gap: 0.4rem;
  padding: 0.4rem 0.875rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: 0.8125rem;
  cursor: pointer;
  transition: all 0.15s;
}
.back-btn:hover { color: var(--text-primary); border-color: var(--border-hover); }
.back-btn svg   { width: 14px; height: 14px; }

.session-title { display: flex; align-items: center; gap: 0.625rem; }
.color-dot     { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.mono          { font-family: 'JetBrains Mono', monospace; font-size: 0.875rem; color: var(--text-secondary); }

.status-badge { padding: 0.2rem 0.5rem; border-radius: 100px; font-size: 0.6875rem; font-weight: 600; }
.status-active    { background: rgba(34,197,94,0.12); color: var(--accent-green); border: 1px solid rgba(34,197,94,0.2); }
.status-completed { background: rgba(107,107,123,0.12); color: var(--text-muted); border: 1px solid rgba(107,107,123,0.2); }

/* Stat cards */
.stat-cards { display: flex; gap: 0.875rem; flex-wrap: wrap; }

.stat-card {
  flex: 1; min-width: 100px;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  padding: 0.875rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.stat-label { font-size: 0.6875rem; color: var(--text-muted); font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em; }
.stat-value { font-size: 1.25rem; font-weight: 700; color: var(--text-primary); font-family: 'JetBrains Mono', monospace; }
.text-error   { color: var(--accent-rose); }
.text-success { color: var(--accent-green); }

/* Content grid */
.content-grid {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
  overflow: hidden;
}

.panel {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.panel-title {
  padding: 0.875rem 1rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--text-primary);
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.count {
  font-size: 0.6875rem;
  padding: 0.1rem 0.4rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 100px;
  color: var(--text-muted);
}

.panel-empty { padding: 2rem; text-align: center; color: var(--text-muted); font-size: 0.875rem; }

.event-list, .tool-list { flex: 1; overflow-y: auto; }

.event-row {
  display: flex; align-items: center; gap: 0.625rem;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--border-color);
  cursor: pointer;
  transition: background 0.1s;
  font-size: 0.8125rem;
}

.event-row:hover   { background: var(--bg-tertiary); }
.event-row.selected { background: rgba(99,102,241,0.08); border-color: rgba(99,102,241,0.2); }

.type-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.dot-success { background: var(--accent-green); }
.dot-warning { background: var(--accent-amber); }
.dot-error   { background: var(--accent-rose); }

.evt-type  { color: var(--text-secondary); flex: 1; }
.evt-tool  { color: var(--accent-cyan); font-size: 0.75rem; }
.evt-model { color: #a78bfa; font-size: 0.6875rem; }
.evt-cost  { color: var(--accent-green); font-family: 'JetBrains Mono', monospace; font-size: 0.6875rem; }
.evt-time  { color: var(--text-muted); font-family: 'JetBrains Mono', monospace; font-size: 0.6875rem; }

.tool-row {
  display: flex; align-items: center; gap: 0.625rem;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--border-color);
  font-size: 0.8125rem;
}

.tool-status-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.tool-name       { flex: 1; color: var(--text-primary); font-size: 0.75rem; }
.tool-model      { color: #a78bfa; font-size: 0.6875rem; }
.tool-duration   { font-family: 'JetBrains Mono', monospace; font-size: 0.6875rem; color: var(--accent-cyan); }
.tool-status     { font-size: 0.6875rem; font-weight: 600; }

/* Detail panel overlay */
.detail-panel-wrapper {
  position: absolute;
  top: 0; right: 0; bottom: 0;
  width: 450px;
  background: var(--bg-secondary);
  border-left: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  z-index: 20;
}

.detail-panel-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 0.875rem 1rem;
  border-bottom: 1px solid var(--border-color);
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--text-secondary);
}

.close-btn {
  width: 26px; height: 26px;
  display: flex; align-items: center; justify-content: center;
  background: transparent;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  cursor: pointer;
  transition: all 0.15s;
}
.close-btn:hover { background: var(--border-color); color: var(--text-primary); }
.close-btn svg   { width: 12px; height: 12px; }

.loading-state { display: flex; align-items: center; justify-content: center; flex: 1; color: var(--text-muted); }

.error-banner {
  padding: 0.75rem 1rem;
  background: rgba(244, 63, 94, 0.1);
  border: 1px solid rgba(244, 63, 94, 0.2);
  border-radius: var(--radius-md);
  color: var(--accent-rose);
  font-size: 0.8125rem;
}

.panel-enter-active, .panel-leave-active { transition: transform 0.2s ease, opacity 0.2s ease; }
.panel-enter-from, .panel-leave-to { transform: translateX(100%); opacity: 0; }
</style>
