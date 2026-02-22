<template>
  <div class="event-stream-view">
    <!-- ── Filters sidebar ──────────────────────────────────────────────── -->
    <aside class="filters-sidebar">
      <div class="filter-section">
        <h3 class="section-title">Filters</h3>

        <div class="filter-group">
          <label>Search</label>
          <input v-model="searchInput" @input="onSearchInput" class="filter-input" placeholder="tool, content, session…" />
        </div>

        <div class="filter-group">
          <label>Source App</label>
          <div class="select-wrapper">
            <select v-model="selectedFilters.sourceApp">
              <option value="">All Apps</option>
              <option v-for="app in sourceApps" :key="app" :value="app">{{ app }}</option>
            </select>
            <svg class="select-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>

        <div class="filter-group">
          <label>Session</label>
          <div class="select-wrapper">
            <select v-model="selectedFilters.sessionId">
              <option value="">All Sessions</option>
              <option v-for="sid in sessionIds" :key="sid" :value="sid">{{ formatSessionId(sid) }}</option>
            </select>
            <svg class="select-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>

        <div class="filter-group">
          <label>Event Type</label>
          <div class="select-wrapper">
            <select v-model="selectedFilters.eventType">
              <option value="">All Types</option>
              <option v-for="type in eventTypes" :key="type" :value="type">{{ formatEventType(type) }}</option>
            </select>
            <svg class="select-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>

        <div class="filter-group">
          <label>Tool</label>
          <div class="select-wrapper">
            <select v-model="selectedFilters.toolName">
              <option value="">All Tools</option>
              <option v-for="tool in toolNames" :key="tool" :value="tool">{{ tool }}</option>
            </select>
            <svg class="select-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>
      </div>

      <!-- Quick stats -->
      <div class="quick-stats">
        <div class="stat-item">
          <span class="stat-dot success"></span>
          <span class="stat-name">Success</span>
          <span class="stat-count">{{ successCount }}</span>
        </div>
        <div class="stat-item">
          <span class="stat-dot warning"></span>
          <span class="stat-name">Warnings</span>
          <span class="stat-count">{{ warningCount }}</span>
        </div>
        <div class="stat-item">
          <span class="stat-dot error"></span>
          <span class="stat-name">Errors</span>
          <span class="stat-count">{{ errorCount }}</span>
        </div>
      </div>
    </aside>

    <!-- ── Event feed ────────────────────────────────────────────────────── -->
    <section class="event-feed" :class="{ 'with-panel': !!selectedEvent }">
      <!-- Live pulse chart -->
      <div class="pulse-chart-section">
        <LivePulseChart :events="filteredEvents" />
      </div>

      <div v-if="error" class="error-banner" style="margin: 0.75rem 1.25rem 0;">{{ error }}</div>

      <div class="feed-header">
        <h2>Event Stream
          <span class="count-badge">{{ filteredEvents.length }}</span>
        </h2>
        <div class="feed-actions">
          <button class="action-btn" title="Clear events" aria-label="Clear events" @click="clearEvents">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
        </div>
      </div>

      <div v-if="filteredEvents.length === 0" class="empty-state">
        <div class="empty-illustration">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
          </svg>
        </div>
        <p>No events yet</p>
        <span>Waiting for observability data…</span>
      </div>

      <div v-else class="events-list">
        <transition-group name="event">
          <div
            v-for="event in visibleEvents"
            :key="event.id"
            class="event-card"
            :class="{ selected: selectedEvent?.id === event.id }"
            role="button"
            tabindex="0"
            @click="selectEvent(event)"
            @keydown.enter="selectEvent(event)"
          >
            <!-- Card header -->
            <div class="card-header">
              <div class="header-badges">
                <span class="app-badge" :style="{
                  backgroundColor: getSessionColor(event.sessionId) + '15',
                  color: getSessionColor(event.sessionId),
                  borderColor: getSessionColor(event.sessionId) + '30',
                }">{{ truncate(event.sourceApp, 12) }}</span>

                <span class="session-badge">{{ formatSessionId(event.sessionId) }}</span>

                <span class="type-badge" :class="getEventBadgeClass(event.eventType)">
                  {{ formatEventType(event.eventType) }}
                </span>

                <span v-if="event.modelId" class="model-badge">{{ truncate(event.modelId, 20) }}</span>
              </div>

              <div class="header-meta">
                <span v-if="event.cost != null" class="cost-badge">${{ event.cost.toFixed(4) }}</span>
                <span v-if="event.payload?.duration" class="duration-badge">
                  {{ formatDuration(event.payload.duration) }}
                </span>
                <span class="event-time">{{ formatTime(event.timestamp) }}</span>
                <span class="status-indicator" :class="getStatusClass(event)"></span>
              </div>
            </div>

            <!-- Card body -->
            <div class="card-body">
              <div v-if="event.toolName" class="operation-detail">
                <div class="operation-main">
                  <svg class="operation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
                  </svg>
                  <span class="operation-name">{{ event.toolName }}</span>
                </div>
                <div v-if="event.toolInput" class="operation-params">
                  {{ formatToolInputSummary(event.toolInput) }}
                </div>
              </div>

              <div v-else-if="event.eventType === 'message.updated'" class="message-detail">
                <div class="message-content">{{ truncate(event.payload?.info?.content || event.payload?.message?.content || '', 200) }}</div>
              </div>

              <div v-else-if="event.eventType.includes('session')" class="session-detail">
                <span class="session-action">{{ formatEventType(event.eventType) }}</span>
                <span v-if="event.summary" class="session-info">{{ event.summary }}</span>
              </div>

              <div v-else class="operation-line">
                <span>{{ formatEventType(event.eventType) }}</span>
              </div>
            </div>

            <!-- Card footer -->
            <div v-if="event.summary || event.toolOutput || event.tokensInput" class="card-footer">
              <div class="footer-content">
                <svg class="detail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <polyline points="14 2 14 8 20 8"/>
                </svg>
                <span class="detail-text">
                  <template v-if="event.summary">{{ truncate(event.summary, 100) }}</template>
                  <template v-else-if="event.tokensInput != null">
                    {{ event.tokensInput }} in / {{ event.tokensOutput ?? 0 }} out tokens
                  </template>
                  <template v-else-if="event.toolOutput">{{ truncate(getOutputSummary(event), 100) }}</template>
                </span>
              </div>
            </div>
          </div>
        </transition-group>

        <!-- Load more -->
        <div v-if="filteredEvents.length > visibleCount" class="load-more">
          <button class="load-more-btn" @click="visibleCount += 100">
            Load more ({{ filteredEvents.length - visibleCount }} remaining)
          </button>
        </div>
      </div>
    </section>

    <!-- ── Detail panel ─────────────────────────────────────────────────── -->
    <transition name="panel">
      <div v-if="selectedEvent" class="detail-panel-wrapper">
        <button class="panel-close" @click="selectedEvent = null">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <DetailPanel :event="selectedEvent" />
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import type { EventRecord } from '../types'
import { useWebSocket } from '../composables/useWebSocket'
import { getSessionColor } from '../composables/useSessionColors'
import { formatSessionId, formatDuration, formatEventType, truncate } from '../utils/format'
import LivePulseChart from '../components/LivePulseChart.vue'
import DetailPanel from '../components/DetailPanel.vue'

const { events, clearEvents } = useWebSocket()

const searchInput     = ref('')
const search          = ref('')
let debounceTimer: ReturnType<typeof setTimeout> | undefined
const error           = ref<string | null>(null)
const visibleCount    = ref(100)
const selectedEvent   = ref<EventRecord | null>(null)

function onSearchInput() {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => { search.value = searchInput.value }, 300)
}

const selectedFilters = ref({
  sourceApp: '',
  sessionId: '',
  eventType: '',
  toolName:  '',
})

// ── Derived filter options ──────────────────────────────────────────────────
const sourceApps = computed(() => [...new Set(events.value.map(e => e.sourceApp).filter(Boolean))].sort())
const sessionIds = computed(() => [...new Set(events.value.map(e => e.sessionId).filter(Boolean))].sort())
const eventTypes = computed(() => [...new Set(events.value.map(e => e.eventType).filter(Boolean))].sort())
const toolNames  = computed(() => [...new Set(events.value.map(e => e.toolName).filter(Boolean))].sort() as string[])

// ── Filtered events ─────────────────────────────────────────────────────────
const filteredEvents = computed(() => {
  const s     = search.value.toLowerCase()
  const f     = selectedFilters.value
  return events.value.filter(e => {
    if (f.sourceApp && e.sourceApp !== f.sourceApp) return false
    if (f.sessionId && e.sessionId !== f.sessionId) return false
    if (f.eventType && e.eventType !== f.eventType) return false
    if (f.toolName  && e.toolName  !== f.toolName)  return false
    if (s) {
      const hay = [e.toolName, e.eventType, e.sessionId, e.sourceApp, e.modelId, e.summary,
                   JSON.stringify(e.toolInput), JSON.stringify(e.payload)]
                    .join(' ').toLowerCase()
      if (!hay.includes(s)) return false
    }
    return true
  })
})

const visibleEvents = computed(() => filteredEvents.value.slice(0, visibleCount.value))

// ── Quick stats ─────────────────────────────────────────────────────────────
const successCount = computed(() => filteredEvents.value.filter(e => !e.eventType.includes('error') && !e.eventType.includes('stop')).length)
const warningCount = computed(() => filteredEvents.value.filter(e => e.eventType.includes('stop')).length)
const errorCount   = computed(() => filteredEvents.value.filter(e => e.eventType.includes('error')).length)

// ── Helpers ──────────────────────────────────────────────────────────────────
function selectEvent(event: EventRecord) {
  selectedEvent.value = selectedEvent.value?.id === event.id ? null : event
}

function formatTime(ts: number) {
  return new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

function getEventBadgeClass(type: string) {
  const map: Record<string, string> = {
    'tool.execute.before':  'badge-pretool',
    'tool.execute.after':   'badge-posttool',
    'session.created':      'badge-session',
    'session.deleted':      'badge-session',
    'session.idle':         'badge-idle',
    'session.error':        'badge-error',
    'session.compacted':    'badge-session',
    'session.status':       'badge-session',
    'session.updated':      'badge-session',
    'session.diff':         'badge-diff',
    'message.updated':      'badge-message',
    'message.part.updated': 'badge-message',
    'todo.updated':         'badge-todo',
    'stop':                 'badge-stop',
    'permission.replied':   'badge-permission',
    'notification':         'badge-notification',
  }
  return map[type] || 'badge-default'
}

function getStatusClass(event: EventRecord) {
  if (event.eventType.includes('error')) return 'status-error'
  if (event.eventType.includes('stop'))  return 'status-warning'
  return 'status-success'
}

function formatToolInputSummary(input: any) {
  if (!input) return ''
  if (typeof input === 'string') return truncate(input, 80)
  if (input.file_path) return input.file_path
  if (input.path)      return input.path
  if (input.command)   return truncate(input.command, 80)
  return truncate(JSON.stringify(input), 80)
}

function getOutputSummary(event: EventRecord) {
  if (!event.toolOutput) return 'Completed'
  if (typeof event.toolOutput === 'string') return truncate(event.toolOutput, 80)
  if (event.toolOutput?.output) return truncate(event.toolOutput.output, 80)
  if (event.toolOutput?.success !== undefined) return event.toolOutput.success ? 'Success' : 'Failed'
  return 'Completed'
}
</script>

<style scoped>
.event-stream-view {
  display: flex;
  flex: 1;
  overflow: hidden;
}

/* ── Filters ─────────────────────────────────────────────────────────────── */
.filters-sidebar {
  width: 240px;
  flex-shrink: 0;
  padding: 1.25rem;
  background: var(--bg-secondary);
  border-right: 1px solid var(--border-color);
  overflow-y: auto;
}

.section-title {
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.1em;
  margin-bottom: 1rem;
}

.filter-group {
  margin-bottom: 1rem;
}

.filter-group label {
  display: block;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--text-secondary);
  margin-bottom: 0.375rem;
}

.filter-input {
  width: 100%;
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font-size: 0.8125rem;
  outline: none;
  transition: border-color 0.2s;
}

.filter-input:focus { border-color: var(--accent-indigo); }
.filter-input::placeholder { color: var(--text-muted); }

.select-wrapper { position: relative; }

.select-wrapper select {
  width: 100%;
  padding: 0.5rem 2rem 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font-size: 0.8125rem;
  cursor: pointer;
  appearance: none;
  outline: none;
  transition: border-color 0.2s;
}

.select-wrapper select:focus { border-color: var(--accent-indigo); }

.select-icon {
  position: absolute; right: 0.625rem; top: 50%; transform: translateY(-50%);
  width: 14px; height: 14px; color: var(--text-muted); pointer-events: none;
}

.quick-stats {
  margin-top: 1.5rem;
  padding-top: 1.25rem;
  border-top: 1px solid var(--border-color);
}

.stat-item  { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0; }
.stat-dot   { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.stat-dot.success { background: var(--accent-green); }
.stat-dot.warning { background: var(--accent-amber); }
.stat-dot.error   { background: var(--accent-rose); }
.stat-name  { flex: 1; font-size: 0.8125rem; color: var(--text-secondary); }
.stat-count { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); font-family: 'JetBrains Mono', monospace; }

/* ── Feed ────────────────────────────────────────────────────────────────── */
.event-feed {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: flex 0.2s;
}

.pulse-chart-section { margin: 1.25rem 1.25rem 0; }

.feed-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.875rem 1.25rem;
  border-bottom: 1px solid var(--border-color);
}

.feed-header h2 {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.count-badge {
  font-size: 0.6875rem;
  font-weight: 600;
  padding: 0.125rem 0.5rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 100px;
  color: var(--text-muted);
}

.feed-actions { display: flex; gap: 0.5rem; }

.action-btn {
  width: 30px; height: 30px;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.action-btn:hover { background: var(--border-color); color: var(--text-primary); }
.action-btn svg   { width: 14px; height: 14px; }

.empty-state {
  display: flex; flex-direction: column; align-items: center;
  justify-content: center; padding: 4rem; text-align: center; flex: 1;
}

.empty-illustration {
  width: 56px; height: 56px;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  margin-bottom: 1rem;
}

.empty-illustration svg { width: 28px; height: 28px; color: var(--text-muted); }
.empty-state p    { font-size: 1rem; font-weight: 600; color: var(--text-primary); margin-bottom: 0.25rem; }
.empty-state span { font-size: 0.875rem; color: var(--text-muted); }

.events-list {
  flex: 1; overflow-y: auto;
  padding: 1rem 1.25rem;
  display: flex; flex-direction: column; gap: 0.625rem;
}

/* ── Event card ──────────────────────────────────────────────────────────── */
.event-card {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  padding: 0.875rem;
  cursor: pointer;
  transition: all 0.15s;
}

.event-card:hover  { border-color: var(--border-hover); transform: translateY(-1px); box-shadow: var(--shadow-md); }
.event-card.selected { border-color: var(--accent-indigo); box-shadow: 0 0 0 2px rgba(99,102,241,0.15); }

.card-header {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 0.625rem;
}

.header-badges { display: flex; align-items: center; gap: 0.375rem; flex-wrap: wrap; }

.app-badge, .session-badge, .type-badge, .model-badge {
  padding: 0.2rem 0.5rem;
  border-radius: 100px;
  font-size: 0.6875rem;
  font-weight: 600;
  white-space: nowrap;
}

.app-badge { border: 1px solid; max-width: 110px; overflow: hidden; text-overflow: ellipsis; }
.session-badge { background: var(--bg-tertiary); color: var(--text-secondary); border: 1px solid var(--border-color); font-family: 'JetBrains Mono', monospace; }
.model-badge   { background: rgba(139,92,246,0.12); color: #a78bfa; border: 1px solid rgba(139,92,246,0.2); max-width: 140px; overflow: hidden; text-overflow: ellipsis; }

.header-meta { display: flex; align-items: center; gap: 0.625rem; flex-shrink: 0; }

.cost-badge {
  padding: 0.15rem 0.45rem; border-radius: 100px;
  font-size: 0.6875rem; font-weight: 600; font-family: 'JetBrains Mono', monospace;
  background: rgba(34,197,94,0.12); color: var(--accent-green);
  border: 1px solid rgba(34,197,94,0.2);
}

.duration-badge {
  padding: 0.15rem 0.45rem; border-radius: 100px;
  font-size: 0.6875rem; font-weight: 600; font-family: 'JetBrains Mono', monospace;
  background: rgba(6,182,212,0.12); color: var(--accent-cyan);
  border: 1px solid rgba(6,182,212,0.2);
}

.event-time { font-size: 0.6875rem; color: var(--text-muted); font-family: 'JetBrains Mono', monospace; }

.status-indicator { width: 7px; height: 7px; border-radius: 50%; }
.status-indicator.status-success { background: var(--accent-green); box-shadow: 0 0 0 2px rgba(34,197,94,0.2); }
.status-indicator.status-warning { background: var(--accent-amber); box-shadow: 0 0 0 2px rgba(234,179,8,0.2); }
.status-indicator.status-error   { background: var(--accent-rose);  box-shadow: 0 0 0 2px rgba(244,63,94,0.2); }

/* Event type badge colours */
.type-badge { border: 1px solid; }
.badge-pretool    { background: rgba(59,130,246,0.12);  color: #60a5fa; border-color: rgba(59,130,246,0.25); }
.badge-posttool   { background: rgba(34,197,94,0.12);   color: #4ade80; border-color: rgba(34,197,94,0.25); }
.badge-session    { background: rgba(148,163,184,0.12); color: #94a3b8; border-color: rgba(148,163,184,0.25); }
.badge-idle       { background: rgba(234,179,8,0.12);   color: #facc15; border-color: rgba(234,179,8,0.25); }
.badge-error      { background: rgba(244,63,94,0.12);   color: #fb7185; border-color: rgba(244,63,94,0.25); }
.badge-message    { background: rgba(139,92,246,0.12);  color: #a78bfa; border-color: rgba(139,92,246,0.25); }
.badge-diff       { background: rgba(6,182,212,0.12);   color: #22d3ee; border-color: rgba(6,182,212,0.25); }
.badge-todo       { background: rgba(249,115,22,0.12);  color: #fb923c; border-color: rgba(249,115,22,0.25); }
.badge-stop       { background: rgba(244,63,94,0.12);   color: #fb7185; border-color: rgba(244,63,94,0.25); }
.badge-permission { background: rgba(234,179,8,0.12);   color: #facc15; border-color: rgba(234,179,8,0.25); }
.badge-notification { background: rgba(249,115,22,0.12); color: #fb923c; border-color: rgba(249,115,22,0.25); }
.badge-default    { background: rgba(107,107,123,0.12); color: #6b6b7b; border-color: rgba(107,107,123,0.25); }

.card-body { margin-bottom: 0.5rem; }

.operation-detail { display: flex; flex-direction: column; gap: 0.3rem; }
.operation-main   { display: flex; align-items: center; gap: 0.5rem; }
.operation-icon   { width: 14px; height: 14px; color: var(--accent-cyan); flex-shrink: 0; }
.operation-name   { font-family: 'JetBrains Mono', monospace; font-size: 0.9rem; color: var(--text-primary); font-weight: 500; }
.operation-params { font-size: 0.8125rem; color: var(--text-muted); font-family: 'JetBrains Mono', monospace; padding-left: 1.375rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.message-content { font-size: 0.875rem; color: var(--text-secondary); line-height: 1.5; }
.session-detail  { display: flex; flex-direction: column; gap: 0.3rem; }
.session-action  { font-size: 0.9rem; color: var(--text-primary); font-weight: 500; }
.session-info    { font-size: 0.8125rem; color: var(--text-muted); }
.operation-line  { font-size: 0.875rem; color: var(--text-secondary); }

.card-footer {
  padding-top: 0.5rem;
  border-top: 1px solid var(--border-color);
}

.footer-content { display: flex; align-items: flex-start; gap: 0.4rem; }
.detail-icon    { width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0; margin-top: 0.1rem; }
.detail-text    { font-size: 0.8125rem; color: var(--text-secondary); line-height: 1.4; }

/* ── Detail panel ────────────────────────────────────────────────────────── */
.detail-panel-wrapper {
  width: 450px;
  flex-shrink: 0;
  position: relative;
  border-left: 1px solid var(--border-color);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.panel-close {
  position: absolute; top: 0.75rem; right: 0.75rem; z-index: 10;
  width: 28px; height: 28px;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  cursor: pointer;
  transition: all 0.15s;
}

.panel-close:hover { background: var(--border-color); color: var(--text-primary); }
.panel-close svg   { width: 14px; height: 14px; }

/* ── Load more ───────────────────────────────────────────────────────────── */
.load-more { padding: 1rem 0; display: flex; justify-content: center; }

.load-more-btn {
  padding: 0.5rem 1.25rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: 0.8125rem;
  cursor: pointer;
  transition: all 0.15s;
}

.load-more-btn:hover { border-color: var(--border-hover); color: var(--text-primary); }

/* ── Animations ──────────────────────────────────────────────────────────── */
.event-enter-active, .event-leave-active { transition: all 0.25s ease; }
.event-enter-from { opacity: 0; transform: translateY(-8px); }
.event-leave-to   { opacity: 0; transform: translateX(-16px); }

.panel-enter-active, .panel-leave-active { transition: all 0.2s ease; }
.panel-enter-from, .panel-leave-to { width: 0; opacity: 0; }

.error-banner {
  padding: 0.75rem 1rem;
  background: rgba(244, 63, 94, 0.1);
  border: 1px solid rgba(244, 63, 94, 0.2);
  border-radius: var(--radius-md);
  color: var(--accent-rose);
  font-size: 0.8125rem;
}
</style>
