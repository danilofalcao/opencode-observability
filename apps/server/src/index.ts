import { DatabaseManager } from "./db";
import type { EventRecord, EventType, WebSocketMessage } from "./types";

const PORT        = process.env.PORT        || 4000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

const db = new DatabaseManager();

// ─── Valid event types (for input validation) ─────────────────────────────────
const VALID_EVENT_TYPES = new Set<string>([
  'tool.execute.before', 'tool.execute.after',
  'session.created', 'session.deleted', 'session.idle', 'session.error',
  'session.compacted', 'session.status', 'session.updated', 'session.diff',
  'message.updated', 'message.part.updated',
  'todo.updated', 'stop', 'permission.replied', 'notification',
]);

// ─── Field length limits ──────────────────────────────────────────────────────
const MAX_STRING_SHORT  = 200;   // sourceApp, sessionId, callId, modelId, etc.
const MAX_STRING_MEDIUM = 500;   // toolName
const MAX_STRING_LONG   = 2000;  // summary
const MAX_JSON_BYTES    = 102_400; // 100 KB per JSON field
const MAX_BATCH_SIZE    = 200;

// ─── CORS headers ─────────────────────────────────────────────────────────────
const CORS_HEADERS = {
  "Access-Control-Allow-Origin":  CORS_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age":       "86400",
};

function jsonResponse(data: any, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

function preflightResponse(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

// ─── Input validation helpers ─────────────────────────────────────────────────

function truncStr(val: unknown, maxLen: number): string | undefined {
  if (val == null) return undefined;
  const s = String(val);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampJson(val: unknown): string | undefined {
  if (val == null) return undefined;
  try {
    const s = typeof val === 'string' ? val : JSON.stringify(val);
    return s.length > MAX_JSON_BYTES ? s.slice(0, MAX_JSON_BYTES) : s;
  } catch {
    return undefined;
  }
}

function safePositiveNumber(val: unknown): number | undefined {
  if (val == null) return undefined;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

function safeInt(raw: string | null, fallback: number, min = 0, max = 100_000): number {
  if (!raw) return fallback;
  const n = parseInt(raw, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(n, max));
}

function requireJson(req: Request): boolean {
  const ct = req.headers.get("content-type") || "";
  return ct.includes("application/json");
}

// ─── Server ───────────────────────────────────────────────────────────────────
const server = Bun.serve({
  port: PORT,
  maxRequestBodySize: 1_048_576, // 1 MB

  async fetch(req, server) {
    const url      = new URL(req.url);
    const pathname = url.pathname;
    const method   = req.method;

    // Handle CORS preflight for all routes
    if (method === "OPTIONS") return preflightResponse();

    // ── Health ──────────────────────────────────────────────────────────────
    if (pathname === "/health") {
      return jsonResponse({ status: "ok", timestamp: Date.now() });
    }

    // ── Events ──────────────────────────────────────────────────────────────
    if (pathname === "/events" && method === "POST") {
      return handlePostEvent(req);
    }

    if (pathname === "/events/batch" && method === "POST") {
      return handlePostEventBatch(req);
    }

    if (pathname === "/events/recent" && method === "GET") {
      return handleGetRecentEvents(url);
    }

    if (pathname === "/events/list" && method === "GET") {
      return handleGetEventsList(url);
    }

    if (pathname === "/events/filter-options" && method === "GET") {
      return handleGetFilterOptions();
    }

    if (pathname === "/events/summarize" && method === "POST") {
      return handleSummarize(req);
    }

    if (pathname === "/events/timeseries" && method === "GET") {
      return handleGetTimeSeries(url);
    }

    // /events/:id
    const eventsIdMatch = pathname.match(/^\/events\/(\d{1,15})$/);
    if (eventsIdMatch && method === "GET") {
      return handleGetEventById(parseInt(eventsIdMatch[1], 10));
    }

    // ── Sessions ─────────────────────────────────────────────────────────────
    if (pathname === "/sessions" && method === "GET") {
      return handleGetSessions(url);
    }

    if (pathname === "/sessions/active" && method === "GET") {
      return handleGetActiveSessions();
    }

    // /sessions/:id
    const sessionsIdMatch = pathname.match(/^\/sessions\/([^/]+)$/);
    if (sessionsIdMatch && method === "GET") {
      return handleGetSession(decodeURIComponentSafe(sessionsIdMatch[1]));
    }

    // /sessions/:id/stats
    const sessionsStatsMatch = pathname.match(/^\/sessions\/([^/]+)\/stats$/);
    if (sessionsStatsMatch && method === "GET") {
      return handleGetSessionStats(decodeURIComponentSafe(sessionsStatsMatch[1]));
    }

    // /sessions/:id/tools
    const sessionsToolsMatch = pathname.match(/^\/sessions\/([^/]+)\/tools$/);
    if (sessionsToolsMatch && method === "GET") {
      return handleGetSessionTools(decodeURIComponentSafe(sessionsToolsMatch[1]));
    }

    // ── Models ───────────────────────────────────────────────────────────────
    if (pathname === "/models/stats" && method === "GET") {
      return handleGetModelStats(url);
    }

    // /models/:id/tools
    const modelsToolsMatch = pathname.match(/^\/models\/([^/]+)\/tools$/);
    if (modelsToolsMatch && method === "GET") {
      return handleGetModelTools(decodeURIComponentSafe(modelsToolsMatch[1]));
    }

    // ── WebSocket upgrade ────────────────────────────────────────────────────
    if (pathname === "/stream") {
      const success = server.upgrade(req);
      if (success) return undefined;
      return jsonResponse({ error: "WebSocket upgrade failed" }, 400);
    }

    return jsonResponse({ error: "Not found" }, 404);
  },

  websocket: {
    maxPayloadLength: 4096,   // limit inbound WS messages
    open(ws) {
      ws.subscribe("events");
      ws.send(JSON.stringify({ type: "connected" }));
    },
    message(ws, message) {
      try {
        const data = JSON.parse(message as string) as WebSocketMessage;
        if (data.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
        }
      } catch {
        ws.send(JSON.stringify({ error: "Invalid message format" }));
      }
    },
    close(ws) {
      ws.unsubscribe("events");
    },
  },
});

// ─── Safe URI decode ──────────────────────────────────────────────────────────

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// ─── Event ingestion ──────────────────────────────────────────────────────────

function buildEventRecord(body: any): EventRecord | null {
  if (!body || typeof body !== 'object') return null;

  const eventType = String(body.event_type || body.eventType || "");
  if (!eventType || !VALID_EVENT_TYPES.has(eventType)) return null;

  const sourceApp = truncStr(body.source_app || body.sourceApp || "unknown", MAX_STRING_SHORT)!;
  const sessionId = truncStr(body.session_id || body.sessionId || "default", MAX_STRING_SHORT)!;

  return {
    timestamp:      Date.now(),
    sourceApp,
    sessionId,
    eventType,
    toolName:       truncStr(body.tool_name || body.toolName, MAX_STRING_MEDIUM),
    toolInput:      body.tool_input ?? body.toolInput,
    toolOutput:     body.tool_output ?? body.toolOutput,
    summary:        truncStr(body.summary, MAX_STRING_LONG),
    chatTranscript: body.chat_transcript ?? body.chatTranscript,
    payload:        body.payload,
    callId:         truncStr(body.call_id || body.callId, MAX_STRING_SHORT),
    modelId:        truncStr(body.model_id || body.modelId, MAX_STRING_SHORT),
    providerId:     truncStr(body.provider_id || body.providerId, MAX_STRING_SHORT),
    agent:          truncStr(body.agent, MAX_STRING_SHORT),
    cost:           safePositiveNumber(body.cost),
    tokensInput:    safePositiveNumber(body.tokens_input ?? body.tokensInput),
    tokensOutput:   safePositiveNumber(body.tokens_output ?? body.tokensOutput),
  };
}

async function handlePostEvent(req: Request): Promise<Response> {
  if (!requireJson(req)) {
    return jsonResponse({ error: "Content-Type must be application/json" }, 415);
  }
  try {
    const body  = await req.json();
    const event = buildEventRecord(body);
    if (!event) return jsonResponse({ error: "Invalid or missing event_type" }, 400);

    const eventId = db.insertEvent(event);

    // Close session on terminal event types
    if (event.eventType === "session.deleted" || event.eventType === "session.idle") {
      db.closeSession(event.sessionId);
    }

    server.publish("events", JSON.stringify({ type: "event", data: { ...event, id: eventId } }));

    return jsonResponse({ success: true, id: eventId }, 201);
  } catch (error) {
    console.error("Error handling event:", (error as Error).message);
    return jsonResponse({ error: "Invalid event data" }, 400);
  }
}

async function handlePostEventBatch(req: Request): Promise<Response> {
  if (!requireJson(req)) {
    return jsonResponse({ error: "Content-Type must be application/json" }, 415);
  }
  try {
    const body = await req.json();
    if (!Array.isArray(body)) {
      return jsonResponse({ error: "Expected an array of events" }, 400);
    }
    if (body.length > MAX_BATCH_SIZE) {
      return jsonResponse({ error: `Batch too large (max ${MAX_BATCH_SIZE})` }, 400);
    }

    const events: EventRecord[] = [];
    for (const raw of body) {
      const event = buildEventRecord(raw);
      if (event) events.push(event);
    }

    if (events.length === 0) {
      return jsonResponse({ error: "No valid events in batch" }, 400);
    }

    const ids = db.insertEventsBatch(events);

    // Broadcast each event with its assigned ID; close sessions for terminal events
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (event.eventType === "session.deleted" || event.eventType === "session.idle") {
        db.closeSession(event.sessionId);
      }
      server.publish("events", JSON.stringify({ type: "event", data: { ...event, id: ids[i] } }));
    }

    return jsonResponse({ success: true, count: events.length }, 201);
  } catch (error) {
    console.error("Error handling event batch:", (error as Error).message);
    return jsonResponse({ error: "Invalid batch data" }, 400);
  }
}

// ─── Event queries ────────────────────────────────────────────────────────────

function handleGetRecentEvents(url: URL): Response {
  const limit      = safeInt(url.searchParams.get("limit"),  100, 1, 1000);
  const offset     = safeInt(url.searchParams.get("offset"), 0,   0, 100_000);
  const sourceApp  = url.searchParams.get("source_app")  || undefined;
  const sessionId  = url.searchParams.get("session_id")  || undefined;
  const eventTypes = url.searchParams.get("event_types")?.split(",").filter(Boolean).slice(0, 50) || undefined;

  const events = db.getRecentEvents(limit, offset, { sourceApp, sessionId, eventTypes });
  return jsonResponse({ events });
}

function handleGetEventsList(url: URL): Response {
  const limit      = safeInt(url.searchParams.get("limit"), 100, 1, 1000);
  const cursorRaw  = url.searchParams.get("cursor");
  const cursor     = cursorRaw ? safeInt(cursorRaw, 0, 0, Number.MAX_SAFE_INTEGER) : undefined;
  const sourceApp  = url.searchParams.get("source_app") || undefined;
  const sessionId  = url.searchParams.get("session_id") || undefined;
  const eventTypes = url.searchParams.get("event_types")?.split(",").filter(Boolean).slice(0, 50) || undefined;

  const events = db.getEventsList(limit, cursor, { sourceApp, sessionId, eventTypes });
  const nextCursor = events.length === limit ? events[events.length - 1].id : null;
  return jsonResponse({ events, nextCursor });
}

function handleGetEventById(id: number): Response {
  const event = db.getEventById(id);
  if (!event) return jsonResponse({ error: "Event not found" }, 404);
  return jsonResponse({ event });
}

function handleGetFilterOptions(): Response {
  return jsonResponse(db.getFilterOptions());
}

async function handleSummarize(req: Request): Promise<Response> {
  if (!requireJson(req)) {
    return jsonResponse({ error: "Content-Type must be application/json" }, 415);
  }
  try {
    const { eventId, summary } = await req.json();
    if (typeof eventId !== 'number' || !Number.isFinite(eventId)) {
      return jsonResponse({ error: "eventId must be a number" }, 400);
    }
    if (typeof summary !== 'string' || summary.length === 0 || summary.length > MAX_STRING_LONG) {
      return jsonResponse({ error: "summary must be a non-empty string (max 2000 chars)" }, 400);
    }
    db.updateSummary(eventId, summary);
    return jsonResponse({ success: true });
  } catch (error) {
    console.error("Error updating summary:", (error as Error).message);
    return jsonResponse({ error: "Failed to update summary" }, 500);
  }
}

function handleGetTimeSeries(url: URL): Response {
  const interval = safeInt(url.searchParams.get("interval"), 1, 1, 1440);  // 1 min to 24 hours
  const window   = safeInt(url.searchParams.get("window"),  60, 1, 10080); // 1 min to 7 days
  const points   = db.getTimeSeries(interval, window);
  return jsonResponse({ points });
}

// ─── Session endpoints ────────────────────────────────────────────────────────

function handleGetSessions(url: URL): Response {
  const sourceApp = url.searchParams.get("source_app") || undefined;
  const sessions  = db.getSessionsList(sourceApp);
  return jsonResponse({ sessions });
}

function handleGetActiveSessions(): Response {
  return jsonResponse({ sessions: db.getActiveSessions() });
}

function handleGetSession(sessionId: string): Response {
  const stats  = db.getSessionStats(sessionId);
  const events = db.getEventsList(200, undefined, { sessionId });
  return jsonResponse({ sessionId, stats, events });
}

function handleGetSessionStats(sessionId: string): Response {
  return jsonResponse(db.getSessionStats(sessionId));
}

function handleGetSessionTools(sessionId: string): Response {
  return jsonResponse({ tools: db.getSessionTools(sessionId) });
}

// ─── Model endpoints ──────────────────────────────────────────────────────────

function handleGetModelStats(url: URL): Response {
  const sourceApp = url.searchParams.get("source_app") || undefined;
  return jsonResponse({ models: db.getModelStats(sourceApp) });
}

function handleGetModelTools(modelId: string): Response {
  return jsonResponse({ tools: db.getModelToolUsage(modelId) });
}

// ─── Startup ──────────────────────────────────────────────────────────────────

console.log(`Server running on http://localhost:${PORT}`);
console.log(`WebSocket stream at ws://localhost:${PORT}/stream`);

process.on("SIGINT",  () => { db.close(); server.stop(); process.exit(0); });
process.on("SIGTERM", () => { db.close(); server.stop(); process.exit(0); });
