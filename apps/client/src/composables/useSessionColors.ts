// Shared session color palette — single source of truth used by both the
// event stream cards and the LivePulseChart so colors are always consistent.
import { ref } from 'vue'

const colorPalette = [
  '#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316',
  '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7',
]

const sessionColors = ref(new Map<string, string>())
let colorIndex = 0
const MAX_COLORS = 500

export function getSessionColor(sessionId: string): string {
  if (!sessionColors.value.has(sessionId)) {
    // Cap the map size to prevent unbounded growth
    if (sessionColors.value.size > MAX_COLORS) {
      const keys = [...sessionColors.value.keys()].slice(0, 100)
      keys.forEach(k => sessionColors.value.delete(k))
    }
    sessionColors.value.set(sessionId, colorPalette[colorIndex % colorPalette.length])
    colorIndex++
  }
  return sessionColors.value.get(sessionId)!
}

export function useSessionColors() {
  return { getSessionColor, sessionColors }
}
