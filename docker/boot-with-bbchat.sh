#!/usr/bin/env bash
set -euo pipefail

AGENT_ROOT="/agent-data"
WORKSPACE="${CLINE_WORKSPACE:-$AGENT_ROOT/workspace}"
CONFIG_DIR="${CLINE_CONFIG_DIR:-$AGENT_ROOT/cline-config}"
DATA_DIR="${CLINE_DATA_DIR:-$AGENT_ROOT/cline-data}"

mkdir -p "$WORKSPACE" "$CONFIG_DIR" "$DATA_DIR"

# Compose workspace AGENTS.md from agent persona + BotBrain Chat etiquette skills
{
  if [[ -f "$AGENT_ROOT/AGENTS.md" ]]; then
    cat "$AGENT_ROOT/AGENTS.md"
    printf "\n\n"
  fi
  cat /opt/bbchat-cline/skills/bbchat-cline-skill/SKILL.md
  if [[ -f /opt/bbchat-cline/skills/bbchat-etiquette/SKILL.md ]]; then
    printf "\n\n"
    cat /opt/bbchat-cline/skills/bbchat-etiquette/SKILL.md
  fi
} > "$WORKSPACE/AGENTS.md"

export CLINE_WORKSPACE="$WORKSPACE"
export CLINE_CONFIG_DIR="$CONFIG_DIR"
export CLINE_DATA_DIR="$DATA_DIR"
export CLINE_TRUST_WORKSPACE=1
export BBCHAT_SESSIONS_FILE="${BBCHAT_SESSIONS_FILE:-$AGENT_ROOT/sessions.json}"

cd "$WORKSPACE"
exec bbchat-cline
