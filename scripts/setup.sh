#!/bin/bash

set -e

echo "Setting up OpenCode Observability plugin..."
echo ""

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$SCRIPT_DIR/.."

# Determine OS and config directory
if [[ "$OSTYPE" == "darwin"* ]]; then
    CONFIG_DIR="$HOME/Library/Application Support/opencode"
elif [[ "$OSTYPE" == "linux-gnu"* ]]; then
    CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"
else
    CONFIG_DIR="$HOME/.config/opencode"
fi

PLUGIN_DIR="$CONFIG_DIR/plugins"
mkdir -p "$PLUGIN_DIR"

# ── Step 1: Build the real plugin ────────────────────────────────────────────

echo "Building plugin..."
(cd "$PROJECT_ROOT/plugins/opencode-observability" && bun install && bun run build)

# ── Step 2: Copy compiled output to global plugins dir ───────────────────────

DIST_DIR="$PROJECT_ROOT/plugins/opencode-observability/dist"
if [ ! -d "$DIST_DIR" ]; then
    echo "ERROR: Plugin dist/ directory not found. Build may have failed."
    exit 1
fi

echo "Installing plugin to: $PLUGIN_DIR"
cp "$DIST_DIR/index.js" "$PLUGIN_DIR/opencode-observability.js"
cp "$DIST_DIR/sender.js" "$PLUGIN_DIR/opencode-observability-sender.js" 2>/dev/null || true

# ── Step 3: Ensure global package.json has the SDK peer dep ──────────────────

mkdir -p "$CONFIG_DIR"
if [ ! -f "$CONFIG_DIR/package.json" ]; then
cat > "$CONFIG_DIR/package.json" << 'EOF'
{
  "dependencies": {
    "@opencode-ai/plugin": "latest"
  }
}
EOF
fi

# ── Step 4: Copy env config if missing ───────────────────────────────────────

ENV_FILE="$CONFIG_DIR/.env.opencode.observability"
if [ ! -f "$ENV_FILE" ]; then
    cp "$PROJECT_ROOT/.env.opencode.observability" "$ENV_FILE" 2>/dev/null || true
fi

echo ""
echo "Plugin installed successfully!"
echo ""
echo "Location: $PLUGIN_DIR/opencode-observability.js"
echo ""
echo "Next steps:"
echo "  1. Start the observability server:"
echo "     $PROJECT_ROOT/scripts/start-system.sh"
echo ""
echo "  2. Restart any running OpenCode sessions"
echo ""
echo "  3. Open dashboard: http://localhost:5173"
echo ""
echo "Environment variables (optional — set in $ENV_FILE):"
echo "  OPENCODE_OBSERVABILITY_URL=http://localhost:4000"
echo "  OPENCODE_OBSERVABILITY_PRIVACY=full|anonymized|disabled"
echo ""
echo "Troubleshooting:"
echo "  - Check server is running: curl http://localhost:4000/health"
echo "  - Check events arriving: curl http://localhost:4000/events/recent"
