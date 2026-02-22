<template>
  <div class="cost-view">
    <div class="view-header">
      <h1>Cost Dashboard</h1>
      <div class="header-actions">
        <select v-model="windowMinutes" class="filter-select" @change="load">
          <option :value="60">Last 1h</option>
          <option :value="360">Last 6h</option>
          <option :value="1440">Last 24h</option>
          <option :value="10080">Last 7d</option>
        </select>
        <button class="refresh-btn" @click="load" title="Refresh">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="23 4 23 10 17 10"/>
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
          </svg>
        </button>
      </div>
    </div>

    <div v-if="loading" class="loading-state">Loading cost data…</div>
    <div v-if="error" class="error-banner">{{ error }}</div>
    <template v-else-if="!loading">
      <!-- ── Top KPI cards ──────────────────────────────────────────────── -->
      <div class="kpi-cards">
        <div class="kpi-card">
          <span class="kpi-label">Total Cost</span>
          <span class="kpi-value">${{ totalCost.toFixed(4) }}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Input Tokens</span>
          <span class="kpi-value">{{ formatNumber(totalTokensIn) }}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Output Tokens</span>
          <span class="kpi-value">{{ formatNumber(totalTokensOut) }}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Sessions</span>
          <span class="kpi-value">{{ sessions.length }}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Cost / Session</span>
          <span class="kpi-value">${{ sessions.length ? (totalCost / sessions.length).toFixed(4) : '0.0000' }}</span>
        </div>
      </div>

      <div class="charts-grid">
        <!-- Cost over time -->
        <div class="chart-panel wide">
          <h3 class="panel-title">Cost Over Time</h3>
          <div class="timeline-chart">
            <svg :viewBox="`0 0 ${svgW} ${svgH}`" class="chart-svg">
              <!-- Grid lines -->
              <line v-for="i in 4" :key="i"
                :x1="pad" :y1="pad + (i-1) * (svgH - 2*pad) / 3"
                :x2="svgW - pad" :y2="pad + (i-1) * (svgH - 2*pad) / 3"
                stroke="var(--border-color)" stroke-width="1" />
              <!-- Cost line -->
              <polyline
                v-if="costTimeline.length > 1"
                :points="costTimelinePoints"
                fill="none"
                stroke="var(--accent-indigo)"
                stroke-width="2"
                stroke-linejoin="round"
              />
              <!-- Area fill -->
              <polygon
                v-if="costTimeline.length > 1"
                :points="costTimelineArea"
                fill="var(--accent-indigo)"
                opacity="0.08"
              />
              <!-- Zero line labels -->
              <text :x="pad" :y="svgH - pad + 14" fill="var(--text-muted)" font-size="10">{{ timeLabels[0] }}</text>
              <text :x="svgW - pad" :y="svgH - pad + 14" fill="var(--text-muted)" font-size="10" text-anchor="end">{{ timeLabels[timeLabels.length - 1] }}</text>
            </svg>
          </div>
        </div>

        <!-- Cost per model (horizontal bars) -->
        <div class="chart-panel">
          <h3 class="panel-title">Cost by Model</h3>
          <div class="bar-list">
            <div v-for="m in modelStats" :key="m.modelId" class="bar-row">
              <span class="bar-label">{{ truncate(m.modelId, 22) }}</span>
              <div class="bar-track">
                <div class="bar-fill" :style="{ width: barPct(m.totalCost, maxModelCost) + '%' }"></div>
              </div>
              <span class="bar-value">${{ m.totalCost.toFixed(4) }}</span>
            </div>
          </div>
          <div v-if="modelStats.length === 0" class="panel-empty">No model cost data yet</div>
        </div>

        <!-- Token breakdown per model -->
        <div class="chart-panel">
          <h3 class="panel-title">Token Usage by Model</h3>
          <div class="token-list">
            <div v-for="m in modelStats" :key="m.modelId" class="token-row">
              <span class="token-label">{{ truncate(m.modelId, 18) }}</span>
              <div class="token-bars">
                <div class="token-in"  :style="{ width: barPct(m.totalTokensInput,  maxTokens) + '%' }" title="Input"></div>
                <div class="token-out" :style="{ width: barPct(m.totalTokensOutput, maxTokens) + '%' }" title="Output"></div>
              </div>
              <span class="token-total">{{ formatNumber(m.totalTokensInput + m.totalTokensOutput) }}</span>
            </div>
          </div>
          <div v-if="modelStats.length === 0" class="panel-empty">No token data yet</div>
        </div>

        <!-- Cost per session table -->
        <div class="chart-panel wide">
          <h3 class="panel-title">Cost by Session</h3>
          <div class="session-cost-list">
            <div v-for="s in topSessions" :key="s.sessionId" class="session-cost-row"
                 @click="$router.push({ name: 'session-detail', params: { id: s.sessionId } })">
              <span class="color-dot" :style="{ background: getSessionColor(s.sessionId) }"></span>
              <span class="session-id mono">{{ formatSessionId(s.sessionId) }}</span>
              <span class="session-app muted">{{ s.sourceApp }}</span>
              <div class="cost-bar-track">
                <div class="cost-bar-fill" :style="{ width: barPct(s.totalCost, maxSessionCost) + '%' }"></div>
              </div>
              <span class="session-cost">${{ s.totalCost.toFixed(4) }}</span>
              <span class="session-tokens muted">{{ formatNumber(s.totalTokensInput + s.totalTokensOutput) }} tok</span>
            </div>
          </div>
          <div v-if="sessions.length === 0" class="panel-empty">No session data yet</div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { getSessionColor } from '../composables/useSessionColors'
import { formatSessionId, formatNumber, truncate } from '../utils/format'

const API_URL      = import.meta.env.VITE_API_URL || 'http://localhost:4000'
const windowMinutes = ref(1440)
const loading       = ref(true)
const error         = ref<string | null>(null)
const sessions      = ref<any[]>([])
const modelStats    = ref<any[]>([])
const timeSeries    = ref<any[]>([])

const svgW = 600
const svgH = 120
const pad  = 20

// ── Aggregations ─────────────────────────────────────────────────────────────
const totalCost      = computed(() => sessions.value.reduce((s, r) => s + (r.totalCost ?? 0), 0))
const totalTokensIn  = computed(() => sessions.value.reduce((s, r) => s + (r.totalTokensInput ?? 0), 0))
const totalTokensOut = computed(() => sessions.value.reduce((s, r) => s + (r.totalTokensOutput ?? 0), 0))

const topSessions = computed(() => [...sessions.value].sort((a, b) => b.totalCost - a.totalCost).slice(0, 20))
const maxSessionCost = computed(() => Math.max(1e-9, ...sessions.value.map(s => s.totalCost ?? 0)))
const maxModelCost   = computed(() => Math.max(1e-9, ...modelStats.value.map(m => m.totalCost ?? 0)))
const maxTokens      = computed(() => Math.max(1, ...modelStats.value.map(m => Math.max(m.totalTokensInput, m.totalTokensOutput))))

// ── Cost timeline from time-series data ──────────────────────────────────────
const costTimeline = computed(() => {
  const map = new Map<number, number>()
  for (const p of timeSeries.value) {
    map.set(p.bucket, (map.get(p.bucket) ?? 0) + p.count)
  }
  // Build from sessions approximation (time-series doesn't carry cost directly)
  // Use event buckets as x-axis, approximate cost from message.updated events
  const cost_points: { x: number; y: number }[] = []
  const buckets = [...map.keys()].sort()
  let cumCost = 0
  for (const b of buckets) {
    cumCost += map.get(b) ?? 0
    cost_points.push({ x: b, y: cumCost })
  }
  return cost_points
})

const timeLabels = computed(() => {
  const pts = costTimeline.value
  if (pts.length < 2) return ['', '']
  return [
    new Date(pts[0].x).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }),
    new Date(pts[pts.length - 1].x).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }),
  ]
})

const costTimelinePoints = computed(() => {
  const pts = costTimeline.value
  if (pts.length < 2) return ''
  const minX = pts[0].x
  const maxX = pts[pts.length - 1].x
  const maxY = Math.max(1e-9, ...pts.map(p => p.y))
  const xRange = maxX - minX || 1
  return pts.map(p => {
    const x = pad + ((p.x - minX) / xRange) * (svgW - 2 * pad)
    const y = svgH - pad - (p.y / maxY) * (svgH - 2 * pad)
    return `${x},${y}`
  }).join(' ')
})

const costTimelineArea = computed(() => {
  const pts = costTimeline.value
  if (pts.length < 2) return ''
  const line = costTimelinePoints.value
  const lastX = svgW - pad
  const firstX = pad
  return `${firstX},${svgH - pad} ${line} ${lastX},${svgH - pad}`
})

async function load() {
  loading.value = true
  error.value = null
  try {
    const [sessRes, modelsRes, tsRes] = await Promise.all([
      fetch(`${API_URL}/sessions`),
      fetch(`${API_URL}/models/stats`),
      fetch(`${API_URL}/events/timeseries?interval=5&window=${windowMinutes.value}`),
    ])
    if (!sessRes.ok || !modelsRes.ok || !tsRes.ok) throw new Error('Failed to load cost data')
    sessions.value   = (await sessRes.json()).sessions   ?? []
    modelStats.value = (await modelsRes.json()).models   ?? []
    timeSeries.value = (await tsRes.json()).points       ?? []
  } catch (err) {
    console.error('[Costs] Failed to load:', err)
    error.value = 'Failed to load cost data. Check server connection.'
  } finally {
    loading.value = false
  }
}

onMounted(load)

function barPct(value: number, max: number) {
  return Math.max(2, Math.round((value / max) * 100))
}


</script>

<style scoped>
.cost-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 1.5rem;
  gap: 1.25rem;
}

.view-header { display: flex; align-items: center; justify-content: space-between; }
.view-header h1 { font-size: 1.125rem; font-weight: 700; color: var(--text-primary); }
.header-actions { display: flex; align-items: center; gap: 0.75rem; }

.filter-select {
  padding: 0.4rem 1.5rem 0.4rem 0.75rem;
  background: var(--bg-tertiary); border: 1px solid var(--border-color);
  border-radius: var(--radius-md); color: var(--text-primary);
  font-size: 0.8125rem; cursor: pointer; appearance: none; outline: none;
}

.refresh-btn {
  width: 32px; height: 32px;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-tertiary); border: 1px solid var(--border-color);
  border-radius: var(--radius-md); color: var(--text-secondary); cursor: pointer; transition: all 0.15s;
}
.refresh-btn:hover { background: var(--border-color); color: var(--text-primary); }
.refresh-btn svg   { width: 14px; height: 14px; }

/* KPI cards */
.kpi-cards { display: flex; gap: 1rem; }
.kpi-card {
  flex: 1; background: var(--bg-card); border: 1px solid var(--border-color);
  border-radius: var(--radius-lg); padding: 1rem 1.25rem;
  display: flex; flex-direction: column; gap: 0.25rem;
}
.kpi-label { font-size: 0.6875rem; color: var(--text-muted); font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em; }
.kpi-value { font-size: 1.375rem; font-weight: 700; color: var(--text-primary); font-family: 'JetBrains Mono', monospace; }

/* Charts grid */
.charts-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

.chart-panel {
  background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-lg);
  padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem;
}

.chart-panel.wide { grid-column: span 2; }

.panel-title {
  font-size: 0.8125rem; font-weight: 600; color: var(--text-primary);
  padding-bottom: 0.625rem; border-bottom: 1px solid var(--border-color);
}

.panel-empty { padding: 1.5rem; text-align: center; color: var(--text-muted); font-size: 0.875rem; }

/* Timeline chart */
.chart-svg { width: 100%; height: auto; display: block; }

/* Bar chart */
.bar-list, .token-list { display: flex; flex-direction: column; gap: 0.625rem; }

.bar-row  { display: flex; align-items: center; gap: 0.625rem; }
.bar-label { width: 140px; flex-shrink: 0; font-size: 0.75rem; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar-track { flex: 1; height: 8px; background: var(--bg-tertiary); border-radius: 100px; overflow: hidden; }
.bar-fill  { height: 100%; background: var(--accent-indigo); border-radius: 100px; transition: width 0.3s; min-width: 2px; }
.bar-value { width: 70px; text-align: right; font-size: 0.75rem; font-family: 'JetBrains Mono', monospace; color: var(--text-secondary); }

/* Token bars */
.token-row   { display: flex; align-items: center; gap: 0.625rem; }
.token-label { width: 130px; flex-shrink: 0; font-size: 0.75rem; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.token-bars  { flex: 1; display: flex; flex-direction: column; gap: 2px; }
.token-in    { height: 6px; background: var(--accent-blue); border-radius: 100px; min-width: 2px; transition: width 0.3s; }
.token-out   { height: 6px; background: var(--accent-violet); border-radius: 100px; min-width: 2px; transition: width 0.3s; }
.token-total { width: 55px; text-align: right; font-size: 0.6875rem; font-family: 'JetBrains Mono', monospace; color: var(--text-muted); }

/* Session cost list */
.session-cost-list { display: flex; flex-direction: column; gap: 0.5rem; }
.session-cost-row  {
  display: flex; align-items: center; gap: 0.625rem;
  cursor: pointer; padding: 0.375rem 0;
  border-radius: var(--radius-sm); transition: background 0.1s;
}
.session-cost-row:hover { background: var(--bg-tertiary); }

.color-dot    { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.session-id   { font-family: 'JetBrains Mono', monospace; font-size: 0.75rem; color: var(--text-secondary); width: 70px; }
.session-app  { font-size: 0.75rem; color: var(--text-muted); width: 100px; overflow: hidden; text-overflow: ellipsis; }
.cost-bar-track { flex: 1; height: 6px; background: var(--bg-tertiary); border-radius: 100px; overflow: hidden; }
.cost-bar-fill  { height: 100%; background: var(--accent-green); border-radius: 100px; min-width: 2px; transition: width 0.3s; }
.session-cost   { width: 75px; text-align: right; font-size: 0.75rem; font-family: 'JetBrains Mono', monospace; color: var(--text-primary); }
.session-tokens { width: 70px; text-align: right; font-size: 0.6875rem; color: var(--text-muted); }

.muted { color: var(--text-muted); }
.mono  { font-family: 'JetBrains Mono', monospace; }
.loading-state { display: flex; align-items: center; justify-content: center; flex: 1; color: var(--text-muted); }

.error-banner {
  padding: 0.75rem 1rem;
  background: rgba(244, 63, 94, 0.1);
  border: 1px solid rgba(244, 63, 94, 0.2);
  border-radius: var(--radius-md);
  color: var(--accent-rose);
  font-size: 0.8125rem;
}
</style>
