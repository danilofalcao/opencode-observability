// ─── Configuration ────────────────────────────────────────────────────────────
const SERVER_URL = process.env.OPENCODE_OBSERVABILITY_URL || 'http://localhost:4000';

// Privacy modes:
//   full       – send all data as-is (default)
//   anonymized – keep metadata (event types, tool names, model IDs, costs, tokens,
//                durations, session structure) but redact all content fields
//   disabled   – send nothing; plugin becomes a no-op
const VALID_PRIVACY_MODES = ['full', 'anonymized', 'disabled'] as const;
type PrivacyMode = (typeof VALID_PRIVACY_MODES)[number];

function resolvePrivacyMode(): PrivacyMode {
  const raw = (process.env.OPENCODE_OBSERVABILITY_PRIVACY || 'full').toLowerCase().trim();
  if (VALID_PRIVACY_MODES.includes(raw as PrivacyMode)) return raw as PrivacyMode;
  console.warn(`[Observability] Invalid OPENCODE_OBSERVABILITY_PRIVACY="${raw}". Must be full|anonymized|disabled. Defaulting to full.`);
  return 'full';
}

const PRIVACY_MODE = resolvePrivacyMode();

// Per-process pseudonym salt — deterministic within a process lifetime but not
// persisted across restarts, so session IDs cannot be linked across runs.
const PSEUDONYM_SALT = Math.random().toString(36).substring(2) + Math.random().toString(36).substring(2);

// ─── Types ────────────────────────────────────────────────────────────────────
export interface EventPayload {
  source_app:     string;
  session_id:     string;
  event_type:     string;
  tool_name?:     string;
  tool_input?:    any;
  tool_output?:   any;
  call_id?:       string;
  model_id?:      string;
  provider_id?:   string;
  agent?:         string;
  cost?:          number;
  tokens_input?:  number;
  tokens_output?: number;
  payload?:       any;
  timestamp?:     number;
}

// ─── Buffering (Phase 3) ──────────────────────────────────────────────────────
const eventBuffer: EventPayload[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function flushBuffer(): Promise<void> {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (eventBuffer.length === 0) return;
  const batch = eventBuffer.splice(0, eventBuffer.length);
  try {
    const response = await fetch(`${SERVER_URL}/events/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
    });
    if (!response.ok) {
      console.error(`[Observability] Batch flush failed: ${response.status}`);
    }
  } catch (error) {
    console.error('[Observability] Error flushing event batch:', error);
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(flushBuffer, 100);
}

// Flush remaining events on process exit
try {
  process.on('beforeExit', () => { flushBuffer(); });
  process.on('SIGTERM', () => { flushBuffer(); });
} catch {
  // Ignore if process events are not available
}

// ─── Privacy / Anonymization ──────────────────────────────────────────────────

// Fields whose string values are safe to keep in anonymized mode.
// Everything else is redacted regardless of length.
const SAFE_FIELDS = new Set([
  // Event structure
  'event_type', 'eventType', 'type', 'source_app', 'sourceApp',
  // Tool metadata
  'tool_name', 'toolName', 'name',
  // Model metadata
  'model_id', 'modelId', 'provider_id', 'providerId', 'agent',
  // Identifiers (already pseudonymized or opaque)
  'id', 'call_id', 'callId', 'partId', 'messageId',
  // Structural / enum values
  'status', 'state', 'priority', 'role', 'vcs', 'version',
]);

/** Simple non-cryptographic hash for pseudonymizing session IDs. */
function pseudonymize(value: string): string {
  const input = PSEUDONYM_SALT + value;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = (hash * 0x01000193) >>> 0;
  }
  return 'anon-' + hash.toString(16).padStart(8, '0');
}

/** Recursively redact an object using an allowlist approach:
 *  - Numbers and booleans always pass through.
 *  - Strings only pass through if the parent key is in SAFE_FIELDS.
 *  - Arrays are summarized beyond depth 1.
 *  - Objects are recursed up to a max depth. */
function redactValue(val: any, key: string, depth: number): any {
  if (val === null || val === undefined) return val;
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    if (SAFE_FIELDS.has(key)) return val;
    return `[redacted:${val.length}chars]`;
  }
  if (Array.isArray(val)) {
    if (depth > 1) return `[array:${val.length}]`;
    return val.map((item, i) => redactValue(item, String(i), depth + 1));
  }
  if (typeof val === 'object') {
    if (depth > 3) return '{...}';
    const result: Record<string, any> = {};
    for (const k of Object.keys(val)) {
      result[k] = redactValue(val[k], k, depth + 1);
    }
    return result;
  }
  return val;
}

function anonymizePayload(payload: EventPayload): EventPayload {
  return {
    // Redact source_app (may contain project directory path)
    source_app:     pseudonymize(payload.source_app),
    event_type:     payload.event_type,
    tool_name:      payload.tool_name,
    // Pseudonymize session and call IDs for correlation without reversibility
    session_id:     pseudonymize(payload.session_id),
    call_id:        payload.call_id ? pseudonymize(payload.call_id) : undefined,
    model_id:       payload.model_id,
    provider_id:    payload.provider_id,
    agent:          payload.agent,
    cost:           payload.cost,
    tokens_input:   payload.tokens_input,
    tokens_output:  payload.tokens_output,
    timestamp:      payload.timestamp,

    // Redact content fields
    tool_input:     payload.tool_input  ? { redacted: true, type: typeof payload.tool_input }  : undefined,
    tool_output:    payload.tool_output ? { redacted: true, type: typeof payload.tool_output } : undefined,

    // Redact payload content using allowlist-based approach
    payload: payload.payload ? redactValue(payload.payload, 'payload', 0) : undefined,
  };
}

// ─── Main send function ───────────────────────────────────────────────────────

export async function sendEvent(payload: EventPayload): Promise<void> {
  if (PRIVACY_MODE === 'disabled') return;

  const stamped: EventPayload = { ...payload, timestamp: Date.now() };
  const final = PRIVACY_MODE === 'anonymized' ? anonymizePayload(stamped) : stamped;

  eventBuffer.push(final);

  // Flush immediately if buffer is full, otherwise schedule a batched flush
  if (eventBuffer.length >= 50) {
    await flushBuffer();
  } else {
    scheduleFlush();
  }
}

export function generateSessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}
