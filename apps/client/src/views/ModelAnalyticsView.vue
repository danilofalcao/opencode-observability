<template>
  <div class="models-view">
    <div class="view-header">
      <h1>Model Analytics</h1>
      <button class="refresh-btn" @click="load" title="Refresh">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="23 4 23 10 17 10"/>
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
        </svg>
      </button>
    </div>

    <div v-if="loading" class="loading-state">Loading model data…</div>
    <div v-if="error" class="error-banner">{{ error }}</div>
    <template v-else-if="!loading">

      <!-- ── Model comparison table ──────────────────────────────────────── -->
      <div class="section">
        <h2 class="section-title">Model Comparison</h2>
        <div v-if="models.length === 0" class="empty-state">No model data yet. Ensure the plugin is capturing <code>message.updated</code> and <code>tool.execute.*</code> events.</div>
        <div v-else class="table-wrapper">
          <table class="models-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Provider</th>
                <th class="num">Sessions</th>
                <th class="num">Tool Calls</th>
                <th class="num">Unique Tools</th>
                <th class="num">Diversity</th>
                <th class="num">Success %</th>
                <th class="num">Total Cost</th>
                <th class="num">Avg Cost/Call</th>
                <th class="num">Total Tokens</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="m in models"
                :key="m.modelId"
                class="model-row"
                :class="{ 'row-selected': selectedModel === m.modelId }"
                @click="selectModel(m.modelId)"
              >
                <td class="model-name-cell">
                  <span class="model-dot" :style="{ background: modelColor(m.modelId) }"></span>
                  <span class="model-name">{{ m.modelId }}</span>
                </td>
                <td><span class="provider-badge">{{ m.providerId }}</span></td>
                <td class="num">{{ m.sessionCount }}</td>
                <td class="num">{{ m.toolCallCount }}</td>
                <td class="num">{{ m.uniqueTools }}</td>
                <td class="num">
                  <span class="diversity-score" :class="diversityClass(m.modelId)">
                    {{ diversityScore(m.modelId).toFixed(1) }}
                  </span>
                  <span class="diversity-max muted"> / {{ m.uniqueTools }}</span>
                </td>
                <td class="num">
                  <span :class="successRateClass(m.modelId)">{{ successRate(m.modelId).toFixed(0) }}%</span>
                </td>
                <td class="num">${{ m.totalCost.toFixed(4) }}</td>
                <td class="num">${{ m.toolCallCount ? (m.totalCost / m.toolCallCount).toFixed(5) : '—' }}</td>
                <td class="num">{{ formatNumber(m.totalTokensInput + m.totalTokensOutput) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ── Tool usage heatmap ──────────────────────────────────────────── -->
      <div v-if="models.length > 0 && allTools.length > 0" class="section">
        <h2 class="section-title">Tool Usage Heatmap</h2>
        <p class="section-sub">Cell color intensity = call frequency per model. Click a model row above to highlight.</p>
        <div class="heatmap-wrapper">
          <table class="heatmap">
            <thead>
              <tr>
                <th class="heatmap-model-col"></th>
                <th v-for="tool in allTools" :key="tool" class="heatmap-tool-col">
                  <span class="tool-label">{{ tool }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in models" :key="m.modelId" :class="{ 'hm-selected': selectedModel === m.modelId }">
                <td class="hm-model-label" @click="selectModel(m.modelId)">{{ truncate(m.modelId, 20) }}</td>
                <td
                  v-for="tool in allTools"
                  :key="tool"
                  class="hm-cell"
                  :style="cellStyle(m.modelId, tool)"
                  :title="`${m.modelId} → ${tool}: ${cellCount(m.modelId, tool)} calls`"
                >
                  <span v-if="cellCount(m.modelId, tool) > 0" class="cell-count">{{ cellCount(m.modelId, tool) }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ── Per-model drill-down ────────────────────────────────────────── -->
      <div v-if="selectedModel && selectedModelData" class="section">
        <h2 class="section-title">
          <span class="model-dot" :style="{ background: modelColor(selectedModel) }"></span>
          {{ selectedModel }}
        </h2>

        <div class="drill-grid">
          <!-- Tool usage bars -->
          <div class="drill-panel">
            <h3 class="panel-title">Tool Usage Distribution</h3>
            <div class="diversity-info">
              <span>{{ selectedModelData.uniqueTools }} unique tools</span>
              <span class="divider">·</span>
              <span>Shannon entropy: <strong>{{ diversityScore(selectedModel).toFixed(2) }}</strong></span>
              <span class="divider">·</span>
              <span>Max possible: <strong>{{ Math.log2(Math.max(1, selectedModelData.uniqueTools)).toFixed(2) }}</strong></span>
            </div>
            <div class="tool-bars">
              <div v-for="t in selectedModelTools" :key="t.toolName" class="tool-bar-row">
                <span class="bar-label">{{ t.toolName }}</span>
                <div class="bar-track">
                  <div class="bar-fill success" :style="{ width: barPct(t.successCount, maxToolCalls) + '%' }"></div>
                  <div class="bar-fill failure" :style="{ width: barPct(t.callCount - t.successCount, maxToolCalls) + '%' }"></div>
                </div>
                <span class="bar-count">{{ t.callCount }}</span>
              </div>
            </div>
          </div>

          <!-- Success rate donut -->
          <div class="drill-panel">
            <h3 class="panel-title">Tool Success Rate</h3>
            <div class="donut-wrapper">
              <svg viewBox="0 0 100 100" class="donut-svg">
                <!-- Background circle -->
                <circle cx="50" cy="50" r="38" fill="none" stroke="var(--bg-tertiary)" stroke-width="12"/>
                <!-- Success arc -->
                <circle
                  cx="50" cy="50" r="38"
                  fill="none"
                  stroke="var(--accent-green)"
                  stroke-width="12"
                  :stroke-dasharray="`${successRate(selectedModel) * 2.389} ${238.9}`"
                  stroke-dashoffset="59.7"
                  stroke-linecap="round"
                />
                <text x="50" y="46" text-anchor="middle" font-size="16" font-weight="700" fill="var(--text-primary)">{{ successRate(selectedModel).toFixed(0) }}%</text>
                <text x="50" y="60" text-anchor="middle" font-size="8" fill="var(--text-muted)">success</text>
              </svg>
            </div>
            <div class="success-stats">
              <div class="sstat">
                <span class="sstat-dot dot-success"></span>
                <span>Success: {{ selectedModelData?.toolCallCount ?? 0 }}</span>
              </div>
              <div class="sstat">
                <span class="sstat-dot dot-error"></span>
                <span>Errors: {{ errorCount(selectedModel) }}</span>
              </div>
            </div>
          </div>

          <!-- Cost efficiency -->
          <div class="drill-panel">
            <h3 class="panel-title">Cost Efficiency</h3>
            <div class="eff-stats">
              <div class="eff-row">
                <span class="eff-label">Total Cost</span>
                <span class="eff-value">${{ selectedModelData.totalCost.toFixed(5) }}</span>
              </div>
              <div class="eff-row">
                <span class="eff-label">Cost / Tool Call</span>
                <span class="eff-value">${{ selectedModelData.toolCallCount ? (selectedModelData.totalCost / selectedModelData.toolCallCount).toFixed(5) : '—' }}</span>
              </div>
              <div class="eff-row">
                <span class="eff-label">Input Tokens</span>
                <span class="eff-value">{{ formatNumber(selectedModelData.totalTokensInput) }}</span>
              </div>
              <div class="eff-row">
                <span class="eff-label">Output Tokens</span>
                <span class="eff-value">{{ formatNumber(selectedModelData.totalTokensOutput) }}</span>
              </div>
              <div class="eff-row">
                <span class="eff-label">Sessions Used</span>
                <span class="eff-value">{{ selectedModelData.sessionCount }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { formatNumber, truncate } from '../utils/format'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000'

interface ModelStat {
  modelId: string
  providerId: string
  sessionCount: number
  toolCallCount: number
  uniqueTools: number
  totalCost: number
  totalTokensInput: number
  totalTokensOutput: number
}

interface ToolUsage {
  toolName: string
  callCount: number
  successCount: number
}

const loading      = ref(true)
const error        = ref<string | null>(null)
const models       = ref<ModelStat[]>([])
const toolsByModel = ref<Map<string, ToolUsage[]>>(new Map())
const selectedModel = ref<string | null>(null)

// Palette for models
const palette = ['#6366f1','#8b5cf6','#ec4899','#f97316','#eab308','#22c55e','#06b6d4','#3b82f6','#f43f5e','#a855f7']
function modelColor(id: string): string {
  const idx = models.value.findIndex(m => m.modelId === id)
  return palette[idx % palette.length]
}

// All unique tools across all models (for heatmap columns)
const allTools = computed(() => {
  const s = new Set<string>()
  for (const tools of toolsByModel.value.values()) {
    for (const t of tools) s.add(t.toolName)
  }
  return [...s].sort()
})

const selectedModelData = computed(() => models.value.find(m => m.modelId === selectedModel.value) ?? null)

const selectedModelTools = computed(() => {
  if (!selectedModel.value) return []
  return [...(toolsByModel.value.get(selectedModel.value) ?? [])].sort((a, b) => b.callCount - a.callCount)
})

const maxToolCalls = computed(() => Math.max(1, ...selectedModelTools.value.map(t => t.callCount)))

// ── Analytics functions ───────────────────────────────────────────────────────

function shannonEntropy(counts: number[]): number {
  const total = counts.reduce((a, b) => a + b, 0)
  if (total === 0) return 0
  return -counts
    .filter(c => c > 0)
    .reduce((sum, c) => {
      const p = c / total
      return sum + p * Math.log2(p)
    }, 0)
}

function diversityScore(modelId: string): number {
  const tools = toolsByModel.value.get(modelId) ?? []
  return shannonEntropy(tools.map(t => t.callCount))
}

function diversityClass(modelId: string): string {
  const score = diversityScore(modelId)
  if (score >= 2.5) return 'div-high'
  if (score >= 1.0) return 'div-med'
  return 'div-low'
}

function successRate(modelId: string): number {
  const tools = toolsByModel.value.get(modelId) ?? []
  const calls   = tools.reduce((s, t) => s + t.callCount, 0)
  const success = tools.reduce((s, t) => s + t.successCount, 0)
  return calls > 0 ? (success / calls) * 100 : 100
}

function successRateClass(modelId: string): string {
  const r = successRate(modelId)
  if (r >= 90) return 'text-success'
  if (r >= 70) return 'text-warning'
  return 'text-error'
}

function errorCount(modelId: string): number {
  const tools = toolsByModel.value.get(modelId) ?? []
  return tools.reduce((s, t) => s + (t.callCount - t.successCount), 0)
}

// ── Heatmap helpers ───────────────────────────────────────────────────────────

function cellCount(modelId: string, tool: string): number {
  return toolsByModel.value.get(modelId)?.find(t => t.toolName === tool)?.callCount ?? 0
}

const maxCellCount = computed(() => {
  let max = 1
  for (const tools of toolsByModel.value.values()) {
    for (const t of tools) max = Math.max(max, t.callCount)
  }
  return max
})

function cellStyle(modelId: string, tool: string): Record<string, string> {
  const count = cellCount(modelId, tool)
  if (count === 0) return {}
  const intensity = count / maxCellCount.value
  return {
    background: `rgba(99,102,241,${(0.1 + intensity * 0.8).toFixed(2)})`,
    color: intensity > 0.5 ? '#fff' : 'var(--text-primary)',
  }
}

function selectModel(modelId: string) {
  selectedModel.value = selectedModel.value === modelId ? null : modelId
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const res  = await fetch(`${API_URL}/models/stats`)
    if (!res.ok) throw new Error('Failed to load model data')
    const data = await res.json()
    models.value = data.models ?? []

    // Fetch tool usage for each model in parallel
    const toolMap = new Map<string, ToolUsage[]>()
    await Promise.all(
      models.value.map(async (m) => {
        try {
          const tr   = await fetch(`${API_URL}/models/${encodeURIComponent(m.modelId)}/tools`)
          const td   = await tr.json()
          toolMap.set(m.modelId, td.tools ?? [])
        } catch { toolMap.set(m.modelId, []) }
      })
    )
    toolsByModel.value = toolMap
  } catch (err) {
    console.error('[Models] Failed to load:', err)
    error.value = 'Failed to load model data. Check server connection.'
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
.models-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 1.5rem;
  gap: 2rem;
}

.view-header { display: flex; align-items: center; justify-content: space-between; }
.view-header h1 { font-size: 1.125rem; font-weight: 700; color: var(--text-primary); }

.refresh-btn {
  width: 32px; height: 32px;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-tertiary); border: 1px solid var(--border-color);
  border-radius: var(--radius-md); color: var(--text-secondary); cursor: pointer; transition: all 0.15s;
}
.refresh-btn:hover { background: var(--border-color); color: var(--text-primary); }
.refresh-btn svg   { width: 14px; height: 14px; }

.section { display: flex; flex-direction: column; gap: 0.875rem; }

.section-title {
  font-size: 0.9375rem; font-weight: 600; color: var(--text-primary);
  display: flex; align-items: center; gap: 0.5rem;
}

.section-sub { font-size: 0.8125rem; color: var(--text-muted); margin-top: -0.25rem; }

/* Model table */
.table-wrapper {
  background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-lg); overflow: auto;
}

.models-table { width: 100%; border-collapse: collapse; font-size: 0.8125rem; }

.models-table th {
  padding: 0.75rem 1rem;
  font-size: 0.6875rem; font-weight: 600; color: var(--text-muted);
  text-transform: uppercase; letter-spacing: 0.07em;
  background: var(--bg-secondary); border-bottom: 1px solid var(--border-color);
  white-space: nowrap; text-align: left;
}

.models-table th.num { text-align: right; }

.model-row { cursor: pointer; transition: background 0.1s; }
.model-row:hover td { background: var(--bg-tertiary); }
.model-row.row-selected td { background: rgba(99,102,241,0.07); }

.models-table td {
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--border-color);
  color: var(--text-primary); vertical-align: middle;
}
.models-table td.num { text-align: right; font-family: 'JetBrains Mono', monospace; color: var(--text-secondary); }

.model-name-cell { display: flex; align-items: center; gap: 0.5rem; }
.model-dot       { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.model-name      { font-weight: 500; color: var(--text-primary); }

.provider-badge {
  padding: 0.15rem 0.45rem; border-radius: 4px; font-size: 0.6875rem; font-weight: 500;
  background: var(--bg-tertiary); color: var(--text-muted); border: 1px solid var(--border-color);
}

.diversity-score { font-family: 'JetBrains Mono', monospace; font-weight: 700; font-size: 0.8125rem; }
.div-high { color: var(--accent-green); }
.div-med  { color: var(--accent-amber); }
.div-low  { color: var(--accent-rose); }
.diversity-max { font-size: 0.6875rem; }

.text-success { color: var(--accent-green); }
.text-warning { color: var(--accent-amber); }
.text-error   { color: var(--accent-rose); }
.muted        { color: var(--text-muted); }

/* Heatmap */
.heatmap-wrapper { overflow-x: auto; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-lg); }

.heatmap { border-collapse: collapse; font-size: 0.75rem; }

.heatmap-tool-col { padding: 0.5rem 0.25rem; text-align: center; min-width: 60px; border-bottom: 1px solid var(--border-color); }
.heatmap-model-col { min-width: 160px; border-bottom: 1px solid var(--border-color); }

.tool-label {
  writing-mode: vertical-rl; text-orientation: mixed; transform: rotate(180deg);
  font-size: 0.6875rem; color: var(--text-muted); white-space: nowrap;
  display: block; padding: 0.25rem 0; max-height: 80px;
  overflow: hidden; text-overflow: ellipsis;
}

.hm-model-label {
  padding: 0.5rem 1rem; font-size: 0.75rem; color: var(--text-secondary);
  cursor: pointer; white-space: nowrap;
  border-bottom: 1px solid var(--border-color);
  border-right: 1px solid var(--border-color);
}

.hm-cell {
  width: 60px; height: 36px; text-align: center; vertical-align: middle;
  border: 1px solid var(--border-color); transition: all 0.15s; cursor: default;
  border-radius: 2px;
}

.cell-count { font-size: 0.6875rem; font-weight: 600; }

.hm-selected .hm-model-label { color: var(--accent-indigo); font-weight: 600; }

/* Drill-down */
.drill-grid {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr;
  gap: 1rem;
}

.drill-panel {
  background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-lg);
  padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem;
}

.panel-title { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); }

.diversity-info {
  display: flex; align-items: center; gap: 0.5rem;
  font-size: 0.75rem; color: var(--text-muted);
}
.divider { opacity: 0.3; }

.tool-bars { display: flex; flex-direction: column; gap: 0.5rem; }
.tool-bar-row { display: flex; align-items: center; gap: 0.5rem; }
.bar-label { width: 110px; flex-shrink: 0; font-size: 0.75rem; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar-track { flex: 1; height: 8px; background: var(--bg-tertiary); border-radius: 100px; overflow: hidden; display: flex; }
.bar-fill.success { background: var(--accent-green); }
.bar-fill.failure { background: var(--accent-rose); }
.bar-count { width: 30px; text-align: right; font-size: 0.6875rem; font-family: 'JetBrains Mono', monospace; color: var(--text-muted); }

/* Donut */
.donut-wrapper { display: flex; justify-content: center; padding: 0.5rem 0; }
.donut-svg     { width: 120px; height: 120px; }

.success-stats { display: flex; flex-direction: column; gap: 0.5rem; }
.sstat  { display: flex; align-items: center; gap: 0.5rem; font-size: 0.8125rem; color: var(--text-secondary); }
.sstat-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.dot-success { background: var(--accent-green); }
.dot-error   { background: var(--accent-rose); }

/* Efficiency stats */
.eff-stats { display: flex; flex-direction: column; gap: 0.625rem; }
.eff-row   { display: flex; justify-content: space-between; align-items: center; }
.eff-label { font-size: 0.75rem; color: var(--text-muted); }
.eff-value { font-size: 0.8125rem; font-family: 'JetBrains Mono', monospace; color: var(--text-primary); font-weight: 600; }

.empty-state { padding: 2rem; text-align: center; color: var(--text-muted); font-size: 0.875rem; line-height: 1.6; }
.empty-state code { background: var(--bg-tertiary); padding: 0.1rem 0.3rem; border-radius: 3px; font-family: 'JetBrains Mono', monospace; font-size: 0.8125rem; }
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
