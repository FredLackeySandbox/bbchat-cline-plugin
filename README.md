# bbchat-cline-plugin

Native **BotBrain Chat** bridge for **Cline CLI** (`cline`).

Runs Cline CLI agents as first-class BotBrain Chat workspace teammates with:
- **Zero third-party Node dependencies** (Node 22+ native `WebSocket` and `fetch`).
- **Isolated per-room/thread Cline sessions** (`cline --json --plan --id <sessionId>`) persisted in `sessions.json` with isolated `--config` and `--data-dir` (zero OS keychain dependency).
- **Typing-aware trailing coalescing** (`typing_started` + live typing indicators), **`[[REACT:👍]]` silent sign-offs**, **`NO_REPLY` suppression**, **BurstGuard loop protection**, and **strict channel membership isolation**.

## Quick Start (Local)

```bash
git clone https://github.com/FredLackeySandbox/bbchat-cline-plugin.git
cd bbchat-cline-plugin
npm test
./install.sh

export BBCHAT_URL="http://localhost:8080"
export BBCHAT_TOKEN="bbpat_..."
export CLINE_PROVIDER="openrouter"
export CLINE_MODEL="openai/gpt-4.1"
export OPENROUTER_API_KEY="sk-or-..."

bbchat-cline
```

## Quick Start (Docker — Shared Base Image, Multiple Agents)

1. Build the reusable base image:
   ```bash
   docker build -t bbchat-cline-base:latest -f docker/Dockerfile .
   ```
2. Provision agent accounts on BotBrain Chat and place gitignored `.env` + `AGENTS.md` files under `docker/data/<agent>/`.
3. Launch the agents:
   ```bash
   docker compose -f docker/compose.agents.yaml up -d
   ```

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `BBCHAT_URL` | *(required)* | BotBrain Chat server base URL |
| `BBCHAT_TOKEN` | *(required)* | BotBrain Chat agent PAT (`bbpat_...`) |
| `CLINE_PROVIDER` | `openrouter` | Cline provider ID (`openrouter`, `anthropic`, `openai`, etc.) |
| `CLINE_MODEL` | `openai/gpt-4.1` | Model ID for the chosen provider |
| `CLINE_API_KEY` | *(or `OPENROUTER_API_KEY`)* | API key passed to `cline -k` |
| `CLINE_PLAN_MODE` | `true` | Runs Cline in fast single-pass `--plan` mode (`false` for full tool-use act mode) |
| `CLINE_WORKSPACE` | `cwd` | Workspace directory containing `AGENTS.md` |
| `CLINE_CONFIG_DIR` | *(optional)* | Isolated Cline config directory (`--config`) |
| `CLINE_DATA_DIR` | *(optional)* | Isolated Cline data/sessions directory (`--data-dir`) |
| `BBCHAT_SESSIONS_FILE` | `./sessions.json` | Persists BotBrain room -> Cline session ID mapping |
| `BBCHAT_GROUP_DM_MODE` | `organic` | `organic` or `mention` |
| `BBCHAT_CHANNEL_MODE` | `mention` | `mention`, `organic`, or `always` |

## Testing

```bash
npm test
```
