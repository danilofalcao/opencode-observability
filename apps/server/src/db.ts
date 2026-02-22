import { Database } from "bun:sqlite";
import type {
  EventRecord,
  FilterOptions,
  SessionStats,
  SessionListItem,
  ModelStat,
  ToolUsageStat,
  TimeSeriesPoint,
  EventListItem,
} from "./types";

const DB_PATH        = process.env.DB_PATH        || "./data/events.db";
const RETENTION_DAYS = parseInt(process.env.RETENTION_DAYS || "30", 10);

export class DatabaseManager {
  private db: Database;

  // ─── Cached prepared statements ──────────────────────────────────────────
  private stmtInsertEvent!: ReturnType<Database["prepare"]>;
  private stmtUpsertSession!: ReturnType<Database["prepare"]>;
  private stmtCloseSession!: ReturnType<Database["prepare"]>;
  private stmtUpdateSummary!: ReturnType<Database["prepare"]>;
  private stmtGetEventById!: ReturnType<Database["prepare"]>;

  // ─── Filter options cache ─────────────────────────────────────────────────
  private filterOptionsCache: { data: FilterOptions & { sourceApps: string[]; sessionIds: string[]; eventTypes: string[] }; expiresAt: number } | null = null;

  // ─── Retention timer ──────────────────────────────────────────────────────
  private retentionTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.db = new Database(DB_PATH, { create: true });
    this.init();
    this.migrate();
    this.prepareStatements();
    this.startRetentionCleanup();
  }

  // ─── Initialisation ───────────────────────────────────────────────────────

  private init() {
    // Performance PRAGMAs
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA synchronous = NORMAL;");

    // Core events table (includes all new columns from the start)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp       INTEGER NOT NULL,
        source_app      TEXT    NOT NULL,
        session_id      TEXT    NOT NULL,
        event_type      TEXT    NOT NULL,
        tool_name       TEXT,
        tool_input      TEXT,
        tool_output     TEXT,
        summary         TEXT,
        chat_transcript TEXT,
        payload         TEXT,
        call_id         TEXT,
        model_id        TEXT,
        provider_id     TEXT,
        agent           TEXT,
        cost            REAL,
        tokens_input    INTEGER,
        tokens_output   INTEGER,
        created_at      DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Indexes on columns that exist in the initial schema (safe for any DB age)
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_events_timestamp  ON events(timestamp);
      CREATE INDEX IF NOT EXISTS idx_events_session    ON events(session_id);
      CREATE INDEX IF NOT EXISTS idx_events_source     ON events(source_app);
      CREATE INDEX IF NOT EXISTS idx_events_type       ON events(event_type);
      CREATE INDEX IF NOT EXISTS idx_events_composite  ON events(source_app, session_id, timestamp);
    `);
    // Indexes on new columns (model_id, call_id, agent) are created in migrate()
    // AFTER the ALTER TABLE statements add those columns to existing databases.

    // Sessions table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        session_id   TEXT    PRIMARY KEY,
        source_app   TEXT    NOT NULL,
        start_time   INTEGER NOT NULL,
        end_time     INTEGER,
        status       TEXT    DEFAULT 'active',
        event_count  INTEGER DEFAULT 0,
        created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_sessions_source ON sessions(source_app);
      CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
    `);
  }

  /** Safe column additions for existing databases that pre-date new columns. */
  private migrate() {
    const newColumns: string[] = [
      "ALTER TABLE events ADD COLUMN call_id       TEXT",
      "ALTER TABLE events ADD COLUMN model_id      TEXT",
      "ALTER TABLE events ADD COLUMN provider_id   TEXT",
      "ALTER TABLE events ADD COLUMN agent         TEXT",
      "ALTER TABLE events ADD COLUMN cost          REAL",
      "ALTER TABLE events ADD COLUMN tokens_input  INTEGER",
      "ALTER TABLE events ADD COLUMN tokens_output INTEGER",
    ];

    for (const stmt of newColumns) {
      try {
        this.db.exec(stmt);
      } catch {
        // Column already exists — expected on fresh schema, safe to ignore
      }
    }

    // Ensure indexes exist on new columns (must come AFTER ALTER TABLE)
    try { this.db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_source ON sessions(source_app);"); } catch {}
    try { this.db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);"); } catch {}
    try { this.db.exec("CREATE INDEX IF NOT EXISTS idx_events_model   ON events(model_id);"); } catch {}
    try { this.db.exec("CREATE INDEX IF NOT EXISTS idx_events_call_id ON events(call_id);"); } catch {}
    try { this.db.exec("CREATE INDEX IF NOT EXISTS idx_events_agent   ON events(agent);"); } catch {}
  }

  private prepareStatements() {
    this.stmtInsertEvent = this.db.prepare(`
      INSERT INTO events (
        timestamp, source_app, session_id, event_type,
        tool_name, tool_input, tool_output, summary, chat_transcript, payload,
        call_id, model_id, provider_id, agent, cost, tokens_input, tokens_output
      ) VALUES (
        $timestamp, $sourceApp, $sessionId, $eventType,
        $toolName, $toolInput, $toolOutput, $summary, $chatTranscript, $payload,
        $callId, $modelId, $providerId, $agent, $cost, $tokensInput, $tokensOutput
      )
    `);

    this.stmtUpsertSession = this.db.prepare(`
      INSERT INTO sessions (session_id, source_app, start_time, status)
      VALUES ($sessionId, $sourceApp, $timestamp, 'active')
      ON CONFLICT(session_id) DO UPDATE SET
        event_count = event_count + 1,
        status      = CASE WHEN end_time IS NOT NULL THEN 'completed' ELSE 'active' END
    `);

    this.stmtCloseSession = this.db.prepare(`
      UPDATE sessions
      SET end_time = $endTime, status = 'completed'
      WHERE session_id = $sessionId
    `);

    this.stmtUpdateSummary = this.db.prepare(
      "UPDATE events SET summary = $summary WHERE id = $id"
    );

    this.stmtGetEventById = this.db.prepare(
      "SELECT * FROM events WHERE id = $id"
    );
  }

  // ─── Data retention ───────────────────────────────────────────────────────

  private startRetentionCleanup() {
    if (RETENTION_DAYS <= 0) return; // 0 = disabled
    // Run once on startup, then every 6 hours
    this.purgeOldData();
    this.retentionTimer = setInterval(() => this.purgeOldData(), 6 * 60 * 60 * 1000);
  }

  private purgeOldData() {
    if (RETENTION_DAYS <= 0) return;
    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    try {
      const result = this.db.prepare("DELETE FROM events WHERE timestamp < $cutoff").run({ $cutoff: cutoff });
      // Clean up completed sessions with no remaining events
      this.db.prepare(`
        DELETE FROM sessions WHERE status = 'completed'
        AND session_id NOT IN (SELECT DISTINCT session_id FROM events)
      `).run();
      const deleted = (result as any).changes ?? 0;
      if (deleted > 0) {
        console.log(`[Retention] Purged ${deleted} events older than ${RETENTION_DAYS} days`);
      }
    } catch (err) {
      console.error("[Retention] Purge failed:", (err as Error).message);
    }
  }

  // ─── Write operations ─────────────────────────────────────────────────────

  private safeJsonStringify(val: any, maxBytes = 102_400): string | null {
    if (val == null) return null;
    try {
      const s = JSON.stringify(val);
      return s.length > maxBytes ? s.slice(0, maxBytes) : s;
    } catch {
      return null;
    }
  }

  insertEvent(event: EventRecord): number {
    const doInsert = this.db.transaction(() => {
      const result = this.stmtInsertEvent.run({
        $timestamp:      event.timestamp,
        $sourceApp:      event.sourceApp,
        $sessionId:      event.sessionId,
        $eventType:      event.eventType,
        $toolName:       event.toolName       ?? null,
        $toolInput:      this.safeJsonStringify(event.toolInput),
        $toolOutput:     this.safeJsonStringify(event.toolOutput),
        $summary:        event.summary        ?? null,
        $chatTranscript: this.safeJsonStringify(event.chatTranscript),
        $payload:        this.safeJsonStringify(event.payload),
        $callId:         event.callId         ?? null,
        $modelId:        event.modelId        ?? null,
        $providerId:     event.providerId     ?? null,
        $agent:          event.agent          ?? null,
        $cost:           event.cost           ?? null,
        $tokensInput:    event.tokensInput    ?? null,
        $tokensOutput:   event.tokensOutput   ?? null,
      });

      this.stmtUpsertSession.run({
        $sessionId: event.sessionId,
        $sourceApp: event.sourceApp,
        $timestamp: event.timestamp,
      });

      return result.lastInsertRowid as number;
    });

    return doInsert();
  }

  /** Insert a batch and return the assigned IDs. */
  insertEventsBatch(events: EventRecord[]): number[] {
    const ids: number[] = [];
    const doInsert = this.db.transaction(() => {
      for (const event of events) {
        const result = this.stmtInsertEvent.run({
          $timestamp:      event.timestamp,
          $sourceApp:      event.sourceApp,
          $sessionId:      event.sessionId,
          $eventType:      event.eventType,
          $toolName:       event.toolName       ?? null,
          $toolInput:      this.safeJsonStringify(event.toolInput),
          $toolOutput:     this.safeJsonStringify(event.toolOutput),
          $summary:        event.summary        ?? null,
          $chatTranscript: this.safeJsonStringify(event.chatTranscript),
          $payload:        this.safeJsonStringify(event.payload),
          $callId:         event.callId         ?? null,
          $modelId:        event.modelId        ?? null,
          $providerId:     event.providerId     ?? null,
          $agent:          event.agent          ?? null,
          $cost:           event.cost           ?? null,
          $tokensInput:    event.tokensInput    ?? null,
          $tokensOutput:   event.tokensOutput   ?? null,
        });

        this.stmtUpsertSession.run({
          $sessionId: event.sessionId,
          $sourceApp: event.sourceApp,
          $timestamp: event.timestamp,
        });

        ids.push(result.lastInsertRowid as number);
      }
    });

    doInsert();
    // Invalidate filter cache after new data arrives
    this.filterOptionsCache = null;
    return ids;
  }

  closeSession(sessionId: string): void {
    this.stmtCloseSession.run({ $sessionId: sessionId, $endTime: Date.now() });
  }

  updateSummary(eventId: number, summary: string): void {
    this.stmtUpdateSummary.run({ $id: eventId, $summary: summary });
  }

  // ─── Read operations ──────────────────────────────────────────────────────

  getEventById(id: number): EventRecord | null {
    const row = this.stmtGetEventById.get({ $id: id }) as any;
    return row ? this.rowToEvent(row) : null;
  }

  /** Full event list with heavy JSON columns — used for event detail / recent feed. */
  getRecentEvents(limit = 100, offset = 0, filters?: FilterOptions): EventRecord[] {
    let query = "SELECT * FROM events WHERE 1=1";
    const params: any = { $limit: limit, $offset: offset };

    if (filters?.sourceApp) {
      query += " AND source_app = $sourceApp";
      params.$sourceApp = filters.sourceApp;
    }
    if (filters?.sessionId) {
      query += " AND session_id = $sessionId";
      params.$sessionId = filters.sessionId;
    }
    if (filters?.eventTypes && filters.eventTypes.length > 0) {
      const types = filters.eventTypes.slice(0, 50);
      query += ` AND event_type IN (${types.map((_, i) => `$type${i}`).join(",")})`;
      types.forEach((t, i) => { params[`$type${i}`] = t; });
    }

    query += " ORDER BY timestamp DESC LIMIT $limit OFFSET $offset";
    return (this.db.prepare(query).all(params) as any[]).map(this.rowToEvent);
  }

  /** Lightweight list — no heavy JSON columns. Suitable for list views. */
  getEventsList(limit = 100, cursor?: number, filters?: FilterOptions): EventListItem[] {
    let query = `
      SELECT id, timestamp, source_app, session_id, event_type, tool_name,
             summary, model_id, provider_id, agent, cost, tokens_input, tokens_output, call_id
      FROM events WHERE 1=1
    `;
    const params: any = { $limit: limit };

    if (cursor) {
      query += " AND id < $cursor";
      params.$cursor = cursor;
    }
    if (filters?.sourceApp) {
      query += " AND source_app = $sourceApp";
      params.$sourceApp = filters.sourceApp;
    }
    if (filters?.sessionId) {
      query += " AND session_id = $sessionId";
      params.$sessionId = filters.sessionId;
    }
    if (filters?.eventTypes && filters.eventTypes.length > 0) {
      const types = filters.eventTypes.slice(0, 50);
      query += ` AND event_type IN (${types.map((_, i) => `$type${i}`).join(",")})`;
      types.forEach((t, i) => { params[`$type${i}`] = t; });
    }

    query += " ORDER BY id DESC LIMIT $limit";
    return (this.db.prepare(query).all(params) as any[]).map((row) => ({
      id:           row.id,
      timestamp:    row.timestamp,
      sourceApp:    row.source_app,
      sessionId:    row.session_id,
      eventType:    row.event_type,
      toolName:     row.tool_name    ?? undefined,
      summary:      row.summary      ?? undefined,
      modelId:      row.model_id     ?? undefined,
      providerId:   row.provider_id  ?? undefined,
      agent:        row.agent        ?? undefined,
      cost:         row.cost         ?? undefined,
      tokensInput:  row.tokens_input ?? undefined,
      tokensOutput: row.tokens_output ?? undefined,
      callId:       row.call_id      ?? undefined,
    }));
  }

  getFilterOptions(): FilterOptions & { sourceApps: string[]; sessionIds: string[]; eventTypes: string[] } {
    const now = Date.now();
    if (this.filterOptionsCache && now < this.filterOptionsCache.expiresAt) {
      return this.filterOptionsCache.data;
    }

    const sourceApps = (this.db.prepare("SELECT DISTINCT source_app FROM events ORDER BY source_app LIMIT 500").all() as any[])
      .map((r) => r.source_app);
    const sessionIds = (this.db.prepare("SELECT DISTINCT session_id FROM events ORDER BY session_id DESC LIMIT 500").all() as any[])
      .map((r) => r.session_id);
    const eventTypes = (this.db.prepare("SELECT DISTINCT event_type FROM events ORDER BY event_type LIMIT 100").all() as any[])
      .map((r) => r.event_type);

    const data = { sourceApps, sessionIds, eventTypes };
    this.filterOptionsCache = { data, expiresAt: now + 10_000 };
    return data;
  }

  getActiveSessions(): { sessionId: string; sourceApp: string; eventCount: number; startTime: number }[] {
    return (this.db.prepare(`
      SELECT session_id, source_app, event_count, start_time
      FROM sessions WHERE status = 'active' ORDER BY start_time DESC LIMIT 100
    `).all() as any[]).map((r) => ({
      sessionId:  r.session_id,
      sourceApp:  r.source_app,
      eventCount: r.event_count,
      startTime:  r.start_time,
    }));
  }

  // ─── Session list + detail ────────────────────────────────────────────────

  getSessionsList(sourceApp?: string): SessionListItem[] {
    let query = `
      SELECT
        s.session_id,
        s.source_app,
        s.status,
        s.event_count,
        s.start_time,
        s.end_time,
        COALESCE(SUM(CASE WHEN e.event_type = 'tool.execute.after' THEN 1 ELSE 0 END), 0) AS tool_call_count,
        COALESCE(SUM(CASE WHEN e.event_type = 'session.error'      THEN 1 ELSE 0 END), 0) AS error_count,
        COALESCE(SUM(e.cost),          0) AS total_cost,
        COALESCE(SUM(e.tokens_input),  0) AS total_tokens_input,
        COALESCE(SUM(e.tokens_output), 0) AS total_tokens_output,
        GROUP_CONCAT(DISTINCT e.model_id)                                                   AS models_used
      FROM sessions s
      LEFT JOIN events e ON e.session_id = s.session_id
      WHERE 1=1
    `;
    const params: any = {};

    if (sourceApp) {
      query += " AND s.source_app = $sourceApp";
      params.$sourceApp = sourceApp;
    }

    query += " GROUP BY s.session_id ORDER BY s.start_time DESC LIMIT 200";

    return (this.db.prepare(query).all(params) as any[]).map((r) => ({
      sessionId:        r.session_id,
      sourceApp:        r.source_app,
      status:           r.status,
      eventCount:       r.event_count,
      toolCallCount:    r.tool_call_count,
      errorCount:       r.error_count,
      totalCost:        r.total_cost ?? 0,
      totalTokensInput: r.total_tokens_input ?? 0,
      totalTokensOutput: r.total_tokens_output ?? 0,
      startTime:        r.start_time,
      endTime:          r.end_time ?? null,
      modelsUsed:       r.models_used ?? "",
    }));
  }

  getSessionStats(sessionId: string): SessionStats {
    const row = this.db.prepare(`
      SELECT
        COUNT(*)                                                           AS event_count,
        COALESCE(SUM(CASE WHEN event_type = 'tool.execute.after' THEN 1 ELSE 0 END), 0) AS tool_call_count,
        COALESCE(SUM(CASE WHEN event_type = 'session.error'      THEN 1 ELSE 0 END), 0) AS error_count,
        COALESCE(SUM(cost),          0) AS total_cost,
        COALESCE(SUM(tokens_input),  0) AS total_tokens_input,
        COALESCE(SUM(tokens_output), 0) AS total_tokens_output,
        MIN(timestamp)                  AS start_time,
        MAX(timestamp)                  AS last_event_time,
        COUNT(DISTINCT model_id)        AS models_used,
        COUNT(DISTINCT tool_name)       AS tools_used
      FROM events WHERE session_id = $sessionId
    `).get({ $sessionId: sessionId }) as any;

    return {
      eventCount:        row?.event_count       ?? 0,
      toolCallCount:     row?.tool_call_count   ?? 0,
      errorCount:        row?.error_count       ?? 0,
      totalCost:         row?.total_cost        ?? 0,
      totalTokensInput:  row?.total_tokens_input ?? 0,
      totalTokensOutput: row?.total_tokens_output ?? 0,
      startTime:         row?.start_time        ?? 0,
      lastEventTime:     row?.last_event_time   ?? 0,
      modelsUsed:        row?.models_used       ?? 0,
      toolsUsed:         row?.tools_used        ?? 0,
    };
  }

  /** Tool call pairs: match tool.execute.before → tool.execute.after by call_id. */
  getSessionTools(sessionId: string): { toolName: string; callId: string; duration: number | null; status: string; modelId: string | null }[] {
    const afters = this.db.prepare(`
      SELECT tool_name, call_id, timestamp, model_id, tool_output
      FROM events
      WHERE session_id = $sessionId AND event_type = 'tool.execute.after' AND call_id IS NOT NULL
      ORDER BY timestamp DESC LIMIT 500
    `).all({ $sessionId: sessionId }) as any[];

    const befores = this.db.prepare(`
      SELECT call_id, timestamp
      FROM events
      WHERE session_id = $sessionId AND event_type = 'tool.execute.before' AND call_id IS NOT NULL
      LIMIT 500
    `).all({ $sessionId: sessionId }) as any[];

    const beforeMap = new Map<string, number>(befores.map((b) => [b.call_id, b.timestamp]));

    return afters.map((a) => {
      const beforeTs = beforeMap.get(a.call_id);
      let hasError = false;
      try {
        const output = a.tool_output ? JSON.parse(a.tool_output) : null;
        hasError = !!(output && (
          typeof output === 'string' && output.toLowerCase().includes('error') ||
          output?.error || output?.success === false
        ));
      } catch {
        // Malformed JSON — treat as non-error
      }
      return {
        toolName:  a.tool_name,
        callId:    a.call_id,
        duration:  beforeTs ? a.timestamp - beforeTs : null,
        status:    hasError ? 'error' : 'completed',
        modelId:   a.model_id ?? null,
      };
    });
  }

  // ─── Model analytics ──────────────────────────────────────────────────────

  getModelStats(sourceApp?: string): ModelStat[] {
    let query = `
      SELECT
        model_id,
        provider_id,
        COUNT(DISTINCT session_id)                                                          AS session_count,
        COALESCE(SUM(CASE WHEN event_type = 'tool.execute.after' THEN 1 ELSE 0 END), 0)    AS tool_call_count,
        COUNT(DISTINCT tool_name)                                                            AS unique_tools,
        COALESCE(SUM(cost),          0)                                                      AS total_cost,
        COALESCE(SUM(tokens_input),  0)                                                      AS total_tokens_input,
        COALESCE(SUM(tokens_output), 0)                                                      AS total_tokens_output
      FROM events
      WHERE model_id IS NOT NULL
    `;
    const params: any = {};

    if (sourceApp) {
      query += " AND source_app = $sourceApp";
      params.$sourceApp = sourceApp;
    }

    query += " GROUP BY model_id, provider_id ORDER BY total_cost DESC LIMIT 100";

    return (this.db.prepare(query).all(params) as any[]).map((r) => ({
      modelId:           r.model_id,
      providerId:        r.provider_id,
      sessionCount:      r.session_count,
      toolCallCount:     r.tool_call_count,
      uniqueTools:       r.unique_tools,
      totalCost:         r.total_cost ?? 0,
      totalTokensInput:  r.total_tokens_input ?? 0,
      totalTokensOutput: r.total_tokens_output ?? 0,
    }));
  }

  getModelToolUsage(modelId: string): ToolUsageStat[] {
    return (this.db.prepare(`
      SELECT
        tool_name,
        COUNT(*) AS call_count,
        COALESCE(SUM(CASE WHEN event_type = 'tool.execute.after' THEN 1 ELSE 0 END), 0) AS success_count
      FROM events
      WHERE model_id = $modelId AND tool_name IS NOT NULL
      GROUP BY tool_name
      ORDER BY call_count DESC
      LIMIT 100
    `).all({ $modelId: modelId }) as any[]).map((r) => ({
      toolName:     r.tool_name,
      callCount:    r.call_count,
      successCount: r.success_count,
    }));
  }

  // ─── Time-series ──────────────────────────────────────────────────────────

  getTimeSeries(intervalMinutes = 1, windowMinutes = 60): TimeSeriesPoint[] {
    const intervalMs = intervalMinutes * 60_000;
    const windowMs   = windowMinutes   * 60_000;
    const since      = Date.now() - windowMs;

    // Parameterize intervalMs to avoid SQL string interpolation
    return (this.db.prepare(`
      SELECT
        (timestamp / $interval) * $interval AS bucket,
        event_type,
        COUNT(*) AS count
      FROM events
      WHERE timestamp > $since
      GROUP BY bucket, event_type
      ORDER BY bucket ASC
    `).all({ $since: since, $interval: intervalMs }) as any[]).map((r) => ({
      bucket:    r.bucket,
      eventType: r.event_type,
      count:     r.count,
    }));
  }

  // ─── Legacy helpers ───────────────────────────────────────────────────────

  getEventsNeedingSummary(limit = 50): EventRecord[] {
    return (this.db.prepare(`
      SELECT * FROM events WHERE summary IS NULL ORDER BY timestamp DESC LIMIT $limit
    `).all({ $limit: limit }) as any[]).map(this.rowToEvent);
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  private rowToEvent(row: any): EventRecord {
    let toolInput, toolOutput, chatTranscript, payload;
    try { toolInput = row.tool_input ? JSON.parse(row.tool_input) : undefined; }
    catch { toolInput = row.tool_input; }
    try { toolOutput = row.tool_output ? JSON.parse(row.tool_output) : undefined; }
    catch { toolOutput = row.tool_output; }
    try { chatTranscript = row.chat_transcript ? JSON.parse(row.chat_transcript) : undefined; }
    catch { chatTranscript = row.chat_transcript; }
    try { payload = row.payload ? JSON.parse(row.payload) : undefined; }
    catch { payload = row.payload; }

    return {
      id:             row.id,
      timestamp:      row.timestamp,
      sourceApp:      row.source_app,
      sessionId:      row.session_id,
      eventType:      row.event_type,
      toolName:       row.tool_name        ?? undefined,
      toolInput,
      toolOutput,
      summary:        row.summary          ?? undefined,
      chatTranscript,
      payload,
      callId:         row.call_id          ?? undefined,
      modelId:        row.model_id         ?? undefined,
      providerId:     row.provider_id      ?? undefined,
      agent:          row.agent            ?? undefined,
      cost:           row.cost             ?? undefined,
      tokensInput:    row.tokens_input     ?? undefined,
      tokensOutput:   row.tokens_output    ?? undefined,
    };
  }

  close() {
    if (this.retentionTimer) clearInterval(this.retentionTimer);
    this.db.close();
  }
}
