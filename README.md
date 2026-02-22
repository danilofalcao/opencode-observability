# OpenCode Observability

Real-time monitoring and visualization for [OpenCode](https://opencode.ai) agents.

![Dashboard](docs/dashboard-preview.png)

## Quick Start

### 1. Install Bun

```bash
curl -fsSL https://bun.sh/install | bash
```

### 2. Install the Plugin

```bash
./scripts/setup.sh
```

### 3. Start the System

```bash
./scripts/start-system.sh
```

- Dashboard: http://localhost:5173
- API: http://localhost:4000
- WebSocket: ws://localhost:4000/stream

This installs a **global plugin** that tracks ALL your OpenCode sessions across ALL projects. **Restart OpenCode** to activate.

## Requirements

- **Bun** 1.0+
- **OpenCode** (the AI coding assistant)
- **Linux, WSL, or macOS**

## What It Tracks

| Category | Events |
|---|---|
| Tool executions | `tool.execute.before`, `tool.execute.after` (with input/output, call ID, duration) |
| Session lifecycle | `session.created`, `session.updated`, `session.idle`, `session.error`, `session.deleted`, `session.diff`, `session.compacted`, `session.status` |
| Messages | `message.updated`, `message.part.updated` |
| Permissions | `permission.replied` |
| Tasks | `todo.updated` |

Every event captures: model ID, provider, agent, cost, token counts (input/output), and session context.

## Dashboard Views

| View | URL | Description |
|---|---|---|
| Event Stream | `/` | Live feed of all events with filtering, search, and detail panel |
| Sessions | `/sessions` | All sessions with cost, token, and tool-call summaries |
| Session Detail | `/sessions/:id` | Timeline and tool breakdown for a single session |
| Cost Dashboard | `/costs` | Spend over time by model and session |
| Model Analytics | `/models` | Per-model tool usage, success rates, and Shannon entropy diversity score |

## Architecture

```
OpenCode --> Plugin --> HTTP POST (batched) --> Bun Server --> SQLite --> WebSocket --> Vue Dashboard
```

### Data Flow

1. **OpenCode fires a hook** (`tool.execute.*`, `chat.params`, `event`)
2. **Plugin** (`plugins/opencode-observability/`) extracts session ID, model context, builds payload
3. **Sender** buffers events (100ms / 50-event flush) and POSTs to the server
4. **Server** validates, inserts into SQLite (WAL mode), upserts session, broadcasts via WebSocket
5. **Dashboard** receives events in real-time, renders across 5 views with Vue Router

### Privacy Modes

The plugin supports three privacy modes via `OPENCODE_OBSERVABILITY_PRIVACY`:

| Mode | Behavior |
|---|---|
| `full` (default) | All data captured including tool inputs/outputs |
| `anonymized` | Metadata only; content redacted via allowlist, session IDs pseudonymized, source_app hashed |
| `disabled` | Plugin is a no-op (no data sent) |

In `anonymized` mode, only allowlisted field names (like `eventType`, `toolName`, `modelId`, `status`) pass through as strings. All other string values are replaced with `[redacted:Nchars]`.

### Data Retention

Events older than `RETENTION_DAYS` (default: 30) are automatically purged on server startup and every 6 hours. Set to `0` to disable.

## Configuration

### Plugin (`.env.opencode.observability`)

```bash
OPENCODE_OBSERVABILITY_URL=http://localhost:4000
OPENCODE_OBSERVABILITY_PRIVACY=full
# OPENCODE_OBSERVABILITY_APP=my-project
```

### Server (`apps/server/.env`)

```bash
PORT=4000
DB_PATH=./data/events.db
CORS_ORIGIN=*
RETENTION_DAYS=30
```

### Client (`apps/client/.env`)

```bash
VITE_API_URL=http://localhost:4000
VITE_WS_URL=ws://localhost:4000/stream
VITE_MAX_EVENTS_TO_DISPLAY=100
```

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness check |
| `POST` | `/events` | Ingest a single event |
| `POST` | `/events/batch` | Ingest a batch of events (array, max 200) |
| `POST` | `/events/summarize` | Update an event's summary |
| `GET` | `/events/recent` | Recent events (offset pagination) |
| `GET` | `/events/list` | Events with cursor/keyset pagination |
| `GET` | `/events/timeseries` | Event counts bucketed by time |
| `GET` | `/events/filter-options` | Available filter values (cached) |
| `GET` | `/events/:id` | Single event by ID |
| `GET` | `/sessions` | All sessions with aggregates |
| `GET` | `/sessions/active` | Currently active sessions |
| `GET` | `/sessions/:id` | Single session with events |
| `GET` | `/sessions/:id/stats` | Aggregated stats for a session |
| `GET` | `/sessions/:id/tools` | Tool calls within a session |
| `GET` | `/models/stats` | Per-model aggregates |
| `GET` | `/models/:id/tools` | Tool usage breakdown for a model |
| `WS` | `/stream` | WebSocket broadcast of live events |

### Input Validation

All POST endpoints require `Content-Type: application/json`. Events are validated:
- `event_type` must be a recognized type (see types list above)
- String fields are length-capped (200 chars for IDs, 500 for tool names, 2000 for summaries)
- JSON content fields are capped at 100KB each
- Numeric fields must be finite and non-negative
- Request body limit: 1MB

## Docker

```bash
docker compose up
```

Persists SQLite data in a named volume (`server-data`).

## Credits

Inspired by [claude-code-hooks-multi-agent-observability](https://github.com/disler/claude-code-hooks-multi-agent-observability) by [@disler](https://github.com/disler).

## License

MIT
