<template>
  <div class="sessions-view">
    <div class="view-header">
      <h1>Sessions</h1>
      <div class="header-actions">
        <select v-model="filterSourceApp" class="filter-select">
          <option value="">All Apps</option>
          <option v-for="app in sourceApps" :key="app" :value="app">{{ app }}</option>
        </select>
        <button class="refresh-btn" @click="load" title="Refresh">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="23 4 23 10 17 10"/>
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
          </svg>
        </button>
      </div>
    </div>

    <!-- Summary cards -->
    <div class="summary-cards">
      <div class="summary-card">
        <span class="card-label">Total Sessions</span>
        <span class="card-value">{{ sessions.length }}</span>
      </div>
      <div class="summary-card">
        <span class="card-label">Active</span>
        <span class="card-value accent-green">{{ activeSessions }}</span>
      </div>
      <div class="summary-card">
        <span class="card-label">Total Cost</span>
        <span class="card-value">${{ totalCost.toFixed(4) }}</span>
      </div>
      <div class="summary-card">
        <span class="card-label">Total Tokens</span>
        <span class="card-value">{{ formatNumber(totalTokens) }}</span>
      </div>
    </div>

    <div v-if="loading" class="loading-state">Loading sessions…</div>
    <div v-if="error" class="error-banner">{{ error }}</div>
    <div v-else-if="!loading && sessions.length === 0" class="empty-state">
      <p>No sessions found</p>
      <span>Sessions appear once the plugin sends its first event</span>
    </div>

    <div v-else class="table-wrapper">
      <table class="sessions-table">
        <thead>
          <tr>
            <th @click="sort('sessionId')" :aria-sort="sortKey === 'sessionId' ? (sortAsc ? 'ascending' : 'descending') : 'none'">Session <span class="sort-icon">{{ sortIcon('sessionId') }}</span></th>
            <th @click="sort('sourceApp')" :aria-sort="sortKey === 'sourceApp' ? (sortAsc ? 'ascending' : 'descending') : 'none'">App <span class="sort-icon">{{ sortIcon('sourceApp') }}</span></th>
            <th>Status</th>
            <th @click="sort('eventCount')" :aria-sort="sortKey === 'eventCount' ? (sortAsc ? 'ascending' : 'descending') : 'none'">Events <span class="sort-icon">{{ sortIcon('eventCount') }}</span></th>
            <th @click="sort('toolCallCount')" :aria-sort="sortKey === 'toolCallCount' ? (sortAsc ? 'ascending' : 'descending') : 'none'">Tools <span class="sort-icon">{{ sortIcon('toolCallCount') }}</span></th>
            <th @click="sort('errorCount')" :aria-sort="sortKey === 'errorCount' ? (sortAsc ? 'ascending' : 'descending') : 'none'">Errors <span class="sort-icon">{{ sortIcon('errorCount') }}</span></th>
            <th @click="sort('totalCost')" :aria-sort="sortKey === 'totalCost' ? (sortAsc ? 'ascending' : 'descending') : 'none'">Cost <span class="sort-icon">{{ sortIcon('totalCost') }}</span></th>
            <th>Tokens</th>
            <th>Models</th>
            <th @click="sort('startTime')" :aria-sort="sortKey === 'startTime' ? (sortAsc ? 'ascending' : 'descending') : 'none'">Started <span class="sort-icon">{{ sortIcon('startTime') }}</span></th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in sortedSessions"
            :key="s.sessionId"
            class="session-row"
            role="button"
            tabindex="0"
            @click="$router.push({ name: 'session-detail', params: { id: s.sessionId } })"
            @keydown.enter="$router.push({ name: 'session-detail', params: { id: s.sessionId } })"
          >
            <td>
              <div class="session-id-cell">
                <span class="color-dot" :style="{ background: getSessionColor(s.sessionId) }"></span>
                <span class="mono">{{ formatSessionId(s.sessionId) }}</span>
              </div>
            </td>
            <td><span class="app-name">{{ s.sourceApp }}</span></td>
            <td>
              <span class="status-badge" :class="s.status === 'active' ? 'status-active' : 'status-completed'">
                {{ s.status }}
              </span>
            </td>
            <td class="num">{{ s.eventCount }}</td>
            <td class="num">{{ s.toolCallCount }}</td>
            <td class="num" :class="{ 'text-error': s.errorCount > 0 }">{{ s.errorCount }}</td>
            <td class="num">${{ s.totalCost.toFixed(4) }}</td>
            <td class="num">{{ formatNumber(s.totalTokensInput + s.totalTokensOutput) }}</td>
            <td>
              <div class="models-cell">
                <span
                  v-for="m in parseModels(s.modelsUsed)"
                  :key="m"
                  class="model-chip"
                >{{ truncate(m, 16) }}</span>
              </div>
            </td>
            <td class="num muted">{{ reactiveRelativeTime(s.startTime) }}</td>
            <td class="num muted">{{ duration(s.startTime, s.endTime) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { getSessionColor } from '../composables/useSessionColors'
import { formatSessionId, formatNumber, truncate, relativeTime } from '../utils/format'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000'

interface SessionRow {
  sessionId: string
  sourceApp: string
  status: string
  eventCount: number
  toolCallCount: number
  errorCount: number
  totalCost: number
  totalTokensInput: number
  totalTokensOutput: number
  startTime: number
  endTime: number | null
  modelsUsed: string
}

const sessions        = ref<SessionRow[]>([])
const loading         = ref(true)
const error           = ref<string | null>(null)
const filterSourceApp = ref('')
const sortKey         = ref<keyof SessionRow>('startTime')
const sortAsc         = ref(false)

const sourceApps = computed(() => [...new Set(sessions.value.map(s => s.sourceApp))].sort())

const filteredSessions = computed(() =>
  filterSourceApp.value
    ? sessions.value.filter(s => s.sourceApp === filterSourceApp.value)
    : sessions.value
)

const sortedSessions = computed(() => {
  const key = sortKey.value
  return [...filteredSessions.value].sort((a, b) => {
    const av = a[key] as any, bv = b[key] as any
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return -1
    const cmp = av < bv ? -1 : av > bv ? 1 : 0
    return sortAsc.value ? cmp : -cmp
  })
})

const activeSessions = computed(() => sessions.value.filter(s => s.status === 'active').length)
const totalCost      = computed(() => sessions.value.reduce((s, r) => s + (r.totalCost ?? 0), 0))
const totalTokens    = computed(() => sessions.value.reduce((s, r) => s + (r.totalTokensInput ?? 0) + (r.totalTokensOutput ?? 0), 0))

function sort(key: keyof SessionRow) {
  if (sortKey.value === key) sortAsc.value = !sortAsc.value
  else { sortKey.value = key; sortAsc.value = false }
}

function sortIcon(key: keyof SessionRow) {
  if (sortKey.value !== key) return '↕'
  return sortAsc.value ? '↑' : '↓'
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const url = `${API_URL}/sessions${filterSourceApp.value ? `?source_app=${encodeURIComponent(filterSourceApp.value)}` : ''}`
    const res  = await fetch(url)
    if (!res.ok) throw new Error('Failed to load sessions')
    const data = await res.json()
    sessions.value = data.sessions ?? []
  } catch (err) {
    console.error('[Sessions] Failed to load:', err)
    error.value = 'Failed to load sessions. Check server connection.'
  } finally {
    loading.value = false
  }
}

const tick = ref(0)
let tickTimer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  load()
  tickTimer = setInterval(() => tick.value++, 60_000)
})
onUnmounted(() => { if (tickTimer) clearInterval(tickTimer) })

function parseModels(raw: string): string[] {
  if (!raw) return []
  return raw.split(',').filter(Boolean).filter(m => m !== 'null')
}

// Local wrapper: trigger Vue reactivity via tick so relative times refresh
function reactiveRelativeTime(ts: number) {
  void tick.value
  return relativeTime(ts)
}

function duration(start: number, end: number | null) {
  const ms = (end ?? Date.now()) - start
  if (ms < 1000)    return `${ms}ms`
  if (ms < 60_000)  return `${(ms / 1000).toFixed(0)}s`
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`
  return `${Math.floor(ms / 3_600_000)}h`
}
</script>

<style scoped>
.sessions-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 1.5rem;
  gap: 1.25rem;
}

.view-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.view-header h1 { font-size: 1.125rem; font-weight: 700; color: var(--text-primary); }

.header-actions { display: flex; align-items: center; gap: 0.75rem; }

.filter-select {
  padding: 0.4rem 1.75rem 0.4rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font-size: 0.8125rem;
  cursor: pointer;
  appearance: none;
  outline: none;
}

.refresh-btn {
  width: 32px; height: 32px;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.refresh-btn:hover { background: var(--border-color); color: var(--text-primary); }
.refresh-btn svg   { width: 14px; height: 14px; }

/* Summary cards */
.summary-cards {
  display: flex;
  gap: 1rem;
}

.summary-card {
  flex: 1;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  padding: 1rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.card-label { font-size: 0.75rem; color: var(--text-muted); font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em; }
.card-value { font-size: 1.5rem; font-weight: 700; color: var(--text-primary); font-family: 'JetBrains Mono', monospace; }
.card-value.accent-green { color: var(--accent-green); }

/* Table */
.table-wrapper {
  flex: 1;
  overflow: auto;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
}

.sessions-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;
}

.sessions-table th {
  padding: 0.75rem 1rem;
  text-align: left;
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.07em;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border-color);
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
}

.sessions-table th:hover { color: var(--text-primary); }
.sort-icon { opacity: 0.5; font-size: 0.6875rem; }

.session-row {
  cursor: pointer;
  transition: background 0.1s;
}

.session-row:hover td { background: var(--bg-tertiary); }

.sessions-table td {
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--border-color);
  color: var(--text-primary);
  vertical-align: middle;
}

.session-id-cell { display: flex; align-items: center; gap: 0.5rem; }
.color-dot       { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.mono            { font-family: 'JetBrains Mono', monospace; font-size: 0.75rem; color: var(--text-secondary); }
.app-name        { color: var(--text-secondary); }
.num             { text-align: right; font-family: 'JetBrains Mono', monospace; color: var(--text-secondary); }
.muted           { color: var(--text-muted); }
.text-error      { color: var(--accent-rose); }

.status-badge {
  padding: 0.2rem 0.5rem;
  border-radius: 100px;
  font-size: 0.6875rem;
  font-weight: 600;
}

.status-active    { background: rgba(34,197,94,0.12); color: var(--accent-green); border: 1px solid rgba(34,197,94,0.2); }
.status-completed { background: rgba(107,107,123,0.12); color: var(--text-muted); border: 1px solid rgba(107,107,123,0.2); }

.models-cell { display: flex; gap: 0.25rem; flex-wrap: wrap; }
.model-chip {
  padding: 0.15rem 0.4rem;
  background: rgba(139,92,246,0.1);
  color: #a78bfa;
  border: 1px solid rgba(139,92,246,0.2);
  border-radius: 4px;
  font-size: 0.625rem;
  font-weight: 500;
  white-space: nowrap;
}

.loading-state, .empty-state {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 4rem; text-align: center; color: var(--text-muted); gap: 0.5rem;
}

.error-banner {
  padding: 0.75rem 1rem;
  background: rgba(244, 63, 94, 0.1);
  border: 1px solid rgba(244, 63, 94, 0.2);
  border-radius: var(--radius-md);
  color: var(--accent-rose);
  font-size: 0.8125rem;
}

.empty-state p { font-size: 1rem; font-weight: 600; color: var(--text-primary); }
</style>
