export interface EventRecord {
  id?: number;
  timestamp: number;
  sourceApp: string;
  sessionId: string;
  eventType: string;
  toolName?: string;
  toolInput?: any;
  toolOutput?: any;
  summary?: string;
  chatTranscript?: any;
  payload?: any;
  // Model analytics fields
  callId?: string;
  modelId?: string;
  providerId?: string;
  agent?: string;
  cost?: number;
  tokensInput?: number;
  tokensOutput?: number;
}

export interface FilterOptions {
  sourceApp?: string;
  sessionId?: string;
  eventTypes?: string[];
  sourceApps?: string[];
  sessionIds?: string[];
}

export interface WebSocketMessage {
  type: 'event' | 'filterOptions' | 'ping' | 'pong' | 'connected';
  data?: any;
}

export type EventType =
  | 'tool.execute.before'
  | 'tool.execute.after'
  | 'session.created'
  | 'session.deleted'
  | 'session.idle'
  | 'session.error'
  | 'session.compacted'
  | 'session.status'
  | 'session.updated'
  | 'session.diff'
  | 'message.updated'
  | 'message.part.updated'
  | 'todo.updated'
  | 'stop'
  | 'permission.replied'
  | 'notification';

// ─── Stats types ──────────────────────────────────────────────────────────────

export interface SessionStats {
  eventCount: number;
  toolCallCount: number;
  errorCount: number;
  totalCost: number;
  totalTokensInput: number;
  totalTokensOutput: number;
  startTime: number;
  lastEventTime: number;
  modelsUsed: number;
  toolsUsed: number;
}

export interface SessionListItem {
  sessionId: string;
  sourceApp: string;
  status: string;
  eventCount: number;
  toolCallCount: number;
  errorCount: number;
  totalCost: number;
  totalTokensInput: number;
  totalTokensOutput: number;
  startTime: number;
  endTime: number | null;
  modelsUsed: string; // JSON array string in DB, parsed to string[] by server
}

export interface ModelStat {
  modelId: string;
  providerId: string;
  sessionCount: number;
  toolCallCount: number;
  uniqueTools: number;
  totalCost: number;
  totalTokensInput: number;
  totalTokensOutput: number;
}

export interface ToolUsageStat {
  toolName: string;
  callCount: number;
  successCount: number;
}

export interface TimeSeriesPoint {
  bucket: number;
  eventType: string;
  count: number;
}

export interface EventListItem {
  id: number;
  timestamp: number;
  sourceApp: string;
  sessionId: string;
  eventType: string;
  toolName?: string;
  summary?: string;
  modelId?: string;
  providerId?: string;
  agent?: string;
  cost?: number;
  tokensInput?: number;
  tokensOutput?: number;
  callId?: string;
}
