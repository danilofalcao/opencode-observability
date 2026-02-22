export interface EventRecord {
  id: number;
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
  sourceApps?: string[];
  sessionIds?: string[];
  eventTypes?: string[];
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
  | 'notification'
