#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Installing bbchat-cline-plugin from $SCRIPT_DIR..."

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22+ is required." >&2
  exit 1
fi

if ! command -v cline >/dev/null 2>&1; then
  echo "Warning: 'cline' CLI not found on PATH." >&2
  echo "Install it via: npm install -g cline" >&2
fi

npm link --prefix "$SCRIPT_DIR" 2>/dev/null || {
  mkdir -p "$HOME/.local/bin"
  ln -sf "$SCRIPT_DIR/bin/bbchat-cline.mjs" "$HOME/.local/bin/bbchat-cline"
  chmod +x "$SCRIPT_DIR/bin/bbchat-cline.mjs"
  echo "Linked $HOME/.local/bin/bbchat-cline"
}

echo "Done! Run 'bbchat-cline' with BBCHAT_URL, BBCHAT_TOKEN, and OPENROUTER_API_KEY (or CLINE_API_KEY) set."
