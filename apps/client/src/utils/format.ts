/** Format a session ID for display (strip common prefixes, truncate). */
export function formatSessionId(id: string): string {
  if (!id) return 'unknown'
  return id.replace(/^session-/, '').replace(/^sess-/, '').substring(0, 8)
}

/** Format a large number with K/M suffixes. */
export function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(Math.round(n))
}

/** Truncate a string to n characters with ellipsis. */
export function truncate(s: string | undefined | null, n: number): string {
  if (!s) return ''
  return s.length > n ? s.substring(0, n) + '\u2026' : s
}

/** Format milliseconds as human-readable duration. */
export function formatDuration(ms: number): string {
  if (!ms || ms < 0) return '0ms'
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`
}

/** Map raw event type strings to display names. */
export function formatEventType(type: string): string {
  const names: Record<string, string> = {
    'tool.execute.before':  'PreToolUse',
    'tool.execute.after':   'PostToolUse',
    'session.created':      'SessionCreated',
    'session.deleted':      'SessionDeleted',
    'session.idle':         'SessionIdle',
    'session.error':        'SessionError',
    'session.compacted':    'SessionCompacted',
    'session.status':       'SessionStatus',
    'session.updated':      'SessionUpdated',
    'session.diff':         'SessionDiff',
    'message.updated':      'MessageUpdated',
    'message.part.updated': 'PartUpdated',
    'todo.updated':         'TodoUpdated',
    'stop':                 'Stop',
    'permission.replied':   'PermissionReplied',
    'notification':         'Notification',
  }
  return names[type] || type.replace(/\./g, ' ').replace(/\b\w/g, l => l.toUpperCase())
}

/** Format a relative time like "5m ago". */
export function relativeTime(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}
