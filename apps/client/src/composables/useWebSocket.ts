// Shared singleton WebSocket state — all views share the same event buffer
// and connection, avoiding duplicate connections when navigating between routes.
import { ref } from 'vue'
import type { EventRecord } from '../types'

const WS_URL  = import.meta.env.VITE_WS_URL  || 'ws://localhost:4000/stream'
const API_URL = import.meta.env.VITE_API_URL  || 'http://localhost:4000'
const MAX_BUFFER = 500
const MAX_RECONNECT = 50

export const events       = ref<EventRecord[]>([])
export const isConnected  = ref(false)

// Deduplication: track IDs of events already in the buffer
const seenIds = new Set<number>()

let ws: WebSocket | null = null
let reconnectAttempt = 0
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

function addEvent(event: EventRecord) {
  if (seenIds.has(event.id)) return
  seenIds.add(event.id)
  events.value.unshift(event)
  if (events.value.length > MAX_BUFFER) {
    const removed = events.value.pop()
    if (removed) seenIds.delete(removed.id)
  }
}

export async function loadInitialEvents() {
  try {
    const res  = await fetch(`${API_URL}/events/recent?limit=100`)
    const data = await res.json()
    // Server returns DESC order; reverse to oldest-first then prepend newest
    const reversed: EventRecord[] = [...data.events].reverse()
    for (const event of reversed) addEvent(event)
  } catch (err) {
    console.error('[Observability] Failed to load initial events:', err)
  }
}

export function connectWebSocket() {
  if (ws && ws.readyState === WebSocket.OPEN) return

  ws = new WebSocket(WS_URL)

  ws.onopen = () => {
    isConnected.value = true
    reconnectAttempt  = 0
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  }

  ws.onmessage = (msg) => {
    try {
      const data = JSON.parse(msg.data)
      if (data.type === 'event') addEvent(data.data)
    } catch (err) {
      console.error('[Observability] Failed to parse WS message:', err)
    }
  }

  ws.onerror = (err) => {
    console.error('[Observability] WebSocket error:', err)
  }

  ws.onclose = () => {
    isConnected.value = false
    if (reconnectAttempt >= MAX_RECONNECT) {
      console.warn('[Observability] Max reconnect attempts reached. Giving up.')
      return
    }
    // Exponential backoff: 1s → 2s → 4s → 8s → … capped at 30s
    const delay = Math.min(30_000, 1_000 * Math.pow(2, reconnectAttempt))
    reconnectAttempt++
    reconnectTimer = setTimeout(connectWebSocket, delay)
  }
}

export function disconnectWebSocket() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  ws?.close()
  ws = null
}

export function clearEvents() {
  events.value = []
  seenIds.clear()
}

export function useWebSocket() {
  return {
    events,
    isConnected,
    loadInitialEvents,
    connectWebSocket,
    disconnectWebSocket,
    clearEvents,
  }
}
