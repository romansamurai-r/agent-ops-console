#!/bin/zsh
set -euo pipefail

# Installs macOS LaunchAgents for Agent Ops Console (and optionally Cloudflare Tunnel).
# Run from the repository root: ./templates/install-autostart.sh

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
AGENTS_DIR="$HOME/Library/LaunchAgents"
NODE_BIN="$(which node)"
LABEL_PREFIX="${OPS_LAUNCHD_PREFIX:-com.example}"

mkdir -p "$AGENTS_DIR" "$SCRIPT_DIR/data/logs"

is_label_in_use() {
  local label="$1"
  local plist="$AGENTS_DIR/${label}.plist"
  if [[ -f "$plist" ]]; then
    return 0
  fi
  if launchctl list "$label" >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

pick_available_label() {
  local base="$1"
  if ! is_label_in_use "$base"; then
    echo "$base"
    return 0
  fi
  local n=1
  while is_label_in_use "${base}-${n}"; do
    n=$((n + 1))
  done
  echo "${base}-${n}"
}

CONSOLE_BASE_LABEL="${LABEL_PREFIX}.agent-ops-console"
CONSOLE_LABEL="$(pick_available_label "$CONSOLE_BASE_LABEL")"
if [[ "$CONSOLE_LABEL" != "$CONSOLE_BASE_LABEL" ]]; then
  echo "LaunchAgent '$CONSOLE_BASE_LABEL' is already in use; using '$CONSOLE_LABEL' instead."
fi
CONSOLE_PLIST="$AGENTS_DIR/${CONSOLE_LABEL}.plist"
cat > "$CONSOLE_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${CONSOLE_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${SCRIPT_DIR}/server.mjs</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${SCRIPT_DIR}/data/logs/console.out.log</string>
  <key>StandardErrorPath</key>
  <string>${SCRIPT_DIR}/data/logs/console.err.log</string>
</dict>
</plist>
EOF

launchctl load -w "$CONSOLE_PLIST"
echo "Installed & started LaunchAgent: $CONSOLE_PLIST"

if [[ -f "$SCRIPT_DIR/data/tunnel.token" ]]; then
  CLOUDFLARED_BIN="$(which cloudflared || echo /opt/homebrew/bin/cloudflared)"
  TUNNEL_BASE_LABEL="${LABEL_PREFIX}.agent-ops-tunnel"
  TUNNEL_LABEL="$(pick_available_label "$TUNNEL_BASE_LABEL")"
  if [[ "$TUNNEL_LABEL" != "$TUNNEL_BASE_LABEL" ]]; then
    echo "LaunchAgent '$TUNNEL_BASE_LABEL' is already in use; using '$TUNNEL_LABEL' instead."
  fi
  TUNNEL_SUFFIX="${TUNNEL_LABEL#${TUNNEL_BASE_LABEL}}"
  TOKEN_DEST="$HOME/.cloudflared/agent-ops${TUNNEL_SUFFIX}.token"
  mkdir -p "$HOME/.cloudflared"
  cp "$SCRIPT_DIR/data/tunnel.token" "$TOKEN_DEST"
  chmod 600 "$TOKEN_DEST"

  TUNNEL_PLIST="$AGENTS_DIR/${TUNNEL_LABEL}.plist"
  cat > "$TUNNEL_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${TUNNEL_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${CLOUDFLARED_BIN}</string>
    <string>tunnel</string>
    <string>--no-autoupdate</string>
    <string>run</string>
    <string>--token-file</string>
    <string>${TOKEN_DEST}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${SCRIPT_DIR}/data/logs/tunnel.out.log</string>
  <key>StandardErrorPath</key>
  <string>${SCRIPT_DIR}/data/logs/tunnel.err.log</string>
</dict>
</plist>
EOF
  launchctl load -w "$TUNNEL_PLIST"
  echo "Installed & started Tunnel LaunchAgent: $TUNNEL_PLIST"
fi
