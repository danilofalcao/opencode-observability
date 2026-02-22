import type { Plugin } from '@opencode-ai/plugin';
import { sendEvent, generateSessionId } from './sender';

interface SessionState {
  sessionId: string;
  startTime: number;
}

const sessions = new Map<string, SessionState>();

// In-memory map of sessionID → current model context (updated by chat.params hook)
const sessionModelMap = new Map<string, { modelId: string; providerId: string; agent: string }>();

// Periodic cleanup counter — prune stale entries every 100 events
let eventCounter = 0;
const SESSION_STALE_MS = 60 * 60 * 1000; // 1 hour

function pruneStaleEntries() {
  eventCounter++;
  if (eventCounter < 100) return;
  eventCounter = 0;

  const cutoff = Date.now() - SESSION_STALE_MS;
  for (const [id, state] of sessions) {
    if (state.startTime < cutoff) {
      sessions.delete(id);
      sessionModelMap.delete(id);
    }
  }
}

function getOrCreateSessionId(input: any): string {
  const sessionId = input.sessionID || input.session_id || input.sessionId;

  if (sessionId) {
    if (!sessions.has(sessionId)) {
      sessions.set(sessionId, {
        sessionId,
        startTime: Date.now(),
      });
    }
    return sessionId;
  }

  const newSessionId = generateSessionId();
  sessions.set(newSessionId, {
    sessionId: newSessionId,
    startTime: Date.now(),
  });
  return newSessionId;
}

/**
 * Extract session ID from an SDK event's properties object.
 * Each event type places the session ID differently inside properties.
 */
function getSessionIdFromEventProperties(event: any): string {
  const props = event.properties;
  if (!props) return generateSessionId();

  // session.created / session.deleted / session.updated: properties.info.id
  // session.idle / session.error / session.compacted / session.status: properties.sessionID
  // message.updated: properties.info.sessionID
  // message.part.updated: properties.part.sessionID
  // todo.updated / session.diff: properties.sessionID
  // permission.replied: properties.sessionID
  const sessionId =
    props.sessionID ||
    props.info?.id ||
    props.info?.sessionID ||
    props.part?.sessionID ||
    null;

  if (sessionId) {
    if (!sessions.has(sessionId)) {
      sessions.set(sessionId, {
        sessionId,
        startTime: Date.now(),
      });
    }
    return sessionId;
  }

  return generateSessionId();
}

export const ObservabilityPlugin: Plugin = async ({ client, project }) => {
  // Project.name does not exist in the SDK type — use id (project directory path)
  // or fall back to the OPENCODE_OBSERVABILITY_APP env var / default.
  const sourceApp = process.env.OPENCODE_OBSERVABILITY_APP || project?.id || 'opencode-project';

  return {
    // ─── Model context capture ────────────────────────────────────────────────
    // Fires before every LLM call; update the in-memory model map so tool hooks
    // can attach model info to their events.
    'chat.params': async (input, _output) => {
      try {
        sessionModelMap.set(input.sessionID, {
          modelId:    input.model.id,
          providerId: input.model.providerID,
          agent:      input.agent,
        });
      } catch (err) {
        console.error('[Observability] chat.params hook error:', (err as Error).message);
      }
    },

    // ─── Tool hooks ───────────────────────────────────────────────────────────
    'tool.execute.before': async (input, output) => {
      try {
        const sessionId = getOrCreateSessionId(input);
        pruneStaleEntries();
        const modelCtx = sessionModelMap.get(input.sessionID || sessionId);

        await sendEvent({
          source_app:  sourceApp,
          session_id:  sessionId,
          event_type:  'tool.execute.before',
          tool_name:   input.tool,
          tool_input:  output.args,
          call_id:     input.callID,
          model_id:    modelCtx?.modelId,
          provider_id: modelCtx?.providerId,
          agent:       modelCtx?.agent,
          payload: {
            worktree: (input as any).worktree,
          },
        });
      } catch (err) {
        console.error('[Observability] tool.execute.before hook error:', (err as Error).message);
      }
    },

    'tool.execute.after': async (input, result) => {
      try {
        const sessionId = getOrCreateSessionId(input);
        pruneStaleEntries();
        const modelCtx = sessionModelMap.get(input.sessionID || sessionId);

        await sendEvent({
          source_app:  sourceApp,
          session_id:  sessionId,
          event_type:  'tool.execute.after',
          tool_name:   input.tool,
          tool_input:  (input as any).args,
          tool_output: result,
          call_id:     input.callID,
          model_id:    modelCtx?.modelId,
          provider_id: modelCtx?.providerId,
          agent:       modelCtx?.agent,
          payload: {
            duration: (result as any)?.duration,
          },
        });
      } catch (err) {
        console.error('[Observability] tool.execute.after hook error:', (err as Error).message);
      }
    },

    // ─── Event stream ─────────────────────────────────────────────────────────
    'event': async ({ event }) => {
      try {
        const sessionId = getSessionIdFromEventProperties(event);
        const props = (event as any).properties;

        switch (event.type) {
          // ── Session lifecycle ──────────────────────────────────────────────
          case 'session.created':
            sessions.set(sessionId, {
              sessionId,
              startTime: Date.now(),
            });
            await sendEvent({
              source_app: sourceApp,
              session_id: sessionId,
              event_type: 'session.created',
              payload:    props,
            });
            break;

          case 'session.deleted':
            await sendEvent({
              source_app: sourceApp,
              session_id: sessionId,
              event_type: 'session.deleted',
              payload:    props,
            });
            sessions.delete(sessionId);
            sessionModelMap.delete(sessionId);
            break;

          case 'session.idle':
            await sendEvent({
              source_app: sourceApp,
              session_id: sessionId,
              event_type: 'session.idle',
              payload:    props,
            });
            break;

          case 'session.error':
            await sendEvent({
              source_app: sourceApp,
              session_id: sessionId,
              event_type: 'session.error',
              payload:    props,
            });
            break;

          case 'session.compacted':
            await sendEvent({
              source_app: sourceApp,
              session_id: sessionId,
              event_type: 'session.compacted',
              payload:    props,
            });
            break;

          case 'session.status': {
            await sendEvent({
              source_app: sourceApp,
              session_id: sessionId,
              event_type: 'session.status',
              payload: {
                status: props?.status,
              },
            });
            break;
          }

          case 'session.updated': {
            const info = props?.info;
            await sendEvent({
              source_app: sourceApp,
              session_id: info?.id || sessionId,
              event_type: 'session.updated',
              payload: {
                title:   info?.title,
                version: info?.version,
                summary: info?.summary,
              },
            });
            break;
          }

          case 'session.diff': {
            const diff: any[] = Array.isArray(props?.diff) ? props.diff : [];
            await sendEvent({
              source_app: sourceApp,
              session_id: props?.sessionID || sessionId,
              event_type: 'session.diff',
              payload: {
                files:     diff.length,
                additions: diff.reduce((s: number, f: any) => s + (f.additions ?? 0), 0),
                deletions: diff.reduce((s: number, f: any) => s + (f.deletions ?? 0), 0),
                diff: diff.map((f: any) => ({
                  file:      f.file,
                  additions: f.additions,
                  deletions: f.deletions,
                })),
              },
            });
            break;
          }

          // ── Messages ───────────────────────────────────────────────────────
          case 'message.updated': {
            const info = props?.info;
            const isAssistant = info?.role === 'assistant';
            await sendEvent({
              source_app:    sourceApp,
              session_id:    sessionId,
              event_type:    'message.updated',
              model_id:      isAssistant ? info.modelID    : undefined,
              provider_id:   isAssistant ? info.providerID : undefined,
              agent:         isAssistant ? info.agent      : undefined,
              cost:          isAssistant ? info.cost       : undefined,
              tokens_input:  isAssistant ? info.tokens?.input  : undefined,
              tokens_output: isAssistant ? info.tokens?.output : undefined,
              payload:       props,
            });
            break;
          }

          case 'message.part.updated': {
            const part = props?.part;
            if (part?.type === 'tool') {
              const state = part.state;
              const duration =
                state?.time?.end && state?.time?.start
                  ? state.time.end - state.time.start
                  : undefined;

              await sendEvent({
                source_app: sourceApp,
                session_id: part.sessionID || sessionId,
                event_type: 'message.part.updated',
                tool_name:  part.tool,
                call_id:    part.callID,
                payload: {
                  partId:    part.id,
                  messageId: part.messageID,
                  state:     state?.status,
                  duration,
                },
              });
            }
            break;
          }

          // ── Todos ──────────────────────────────────────────────────────────
          case 'todo.updated': {
            await sendEvent({
              source_app: sourceApp,
              session_id: props?.sessionID || sessionId,
              event_type: 'todo.updated',
              payload: {
                todos: props?.todos,
              },
            });
            break;
          }

          // ── Permissions ────────────────────────────────────────────────────
          case 'permission.replied':
            await sendEvent({
              source_app: sourceApp,
              session_id: sessionId,
              event_type: 'permission.replied',
              payload:    props,
            });
            break;
        }
      } catch (err) {
        console.error('[Observability] event hook error:', (err as Error).message);
      }
    },
  };
};

export default ObservabilityPlugin;
