<template>
  <AppLayout>
    <RouterView />
  </AppLayout>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import AppLayout from './components/AppLayout.vue'
import { connectWebSocket, disconnectWebSocket, loadInitialEvents } from './composables/useWebSocket'

onMounted(() => {
  loadInitialEvents()
  connectWebSocket()
})

onUnmounted(() => {
  disconnectWebSocket()
})
</script>

<style>
/* ── Design Tokens ───────────────────────────────────────────────────────────── */
:root {
  --bg-primary:     #0a0a0f;
  --bg-secondary:   #12121a;
  --bg-tertiary:    #1a1a25;
  --bg-card:        #161620;
  --border-color:   #2a2a3a;
  --border-hover:   #3a3a50;
  --text-primary:   #f1f1f4;
  --text-secondary: #a1a1b0;
  --text-muted:     #6b6b7b;
  --accent-indigo:  #6366f1;
  --accent-violet:  #8b5cf6;
  --accent-pink:    #ec4899;
  --accent-rose:    #f43f5e;
  --accent-orange:  #f97316;
  --accent-amber:   #eab308;
  --accent-green:   #22c55e;
  --accent-cyan:    #06b6d4;
  --accent-blue:    #3b82f6;
  --shadow-sm:      0 1px 2px rgba(0,0,0,0.3);
  --shadow-md:      0 4px 6px -1px rgba(0,0,0,0.4), 0 2px 4px -2px rgba(0,0,0,0.3);
  --shadow-lg:      0 10px 15px -3px rgba(0,0,0,0.5), 0 4px 6px -4px rgba(0,0,0,0.4);
  --radius-sm:      6px;
  --radius-md:      8px;
  --radius-lg:      12px;

  /* DetailPanel compat aliases */
  --color-bg-secondary:  var(--bg-secondary);
  --color-bg-tertiary:   var(--bg-tertiary);
  --color-border:        var(--border-color);
  --color-text-primary:  var(--text-primary);
  --color-text-secondary:var(--text-secondary);
  --color-text-muted:    var(--text-muted);
  --color-accent:        var(--accent-indigo);
  --color-accent-light:  #818cf8;
}

* { margin: 0; padding: 0; box-sizing: border-box; }

body {
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  background: var(--bg-primary);
  color: var(--text-primary);
  height: 100vh;
  overflow: hidden;
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

/* Shared scrollbar */
::-webkit-scrollbar       { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: var(--bg-primary); }
::-webkit-scrollbar-thumb { background: var(--border-color); border-radius: 4px; }
::-webkit-scrollbar-thumb:hover { background: var(--border-hover); }
::selection { background: rgba(99,102,241,0.3); color: var(--text-primary); }

/* Shared JSON pre block */
.json-block {
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  padding: 0.75rem;
  font-family: 'JetBrains Mono', monospace;
  font-size: 0.75rem;
  color: var(--text-secondary);
  overflow-x: auto;
  max-height: 200px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
