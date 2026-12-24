/**
 * Native Cline CLI runner (`cline --json --plan -- <prompt>`).
 * Because Cline CLI 3.x `--id` resume is TUI-only (incompatible with `--json`),
 * this client maintains persistent per-room rolling turn memory in `sessions.json`
 * and passes compact prior turns to each headless `cline --json` invocation.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { parseClineJsonOutput } from "./core.mjs";

export class ClineClient {
  constructor({
    clineBin = "cline",
    workspaceDir = process.cwd(),
    configDir = "",
    dataDir = "",
    provider = "openrouter",
    model = "openai/gpt-4.1",
    apiKey = "",
    systemPrompt = "",
    planMode = true,
    sessionsFile = "",
    maxHistoryTurns = 16,
    timeoutMs = 180_000,
  }) {
    this.clineBin = clineBin;
    this.workspaceDir = path.resolve(workspaceDir);
    this.configDir = configDir ? path.resolve(configDir) : "";
    this.dataDir = dataDir ? path.resolve(dataDir) : "";
    this.provider = provider;
    this.model = model;
    this.apiKey = apiKey;
    this.systemPrompt = systemPrompt;
    this.planMode = planMode;
    this.sessionsFile = sessionsFile;
    this.maxHistoryTurns = Math.max(2, maxHistoryTurns);
    this.timeoutMs = timeoutMs;
    this.history = this.#loadHistory();
  }

  #loadHistory() {
    if (!this.sessionsFile || !fs.existsSync(this.sessionsFile)) return new Map();
    try {
      const raw = JSON.parse(fs.readFileSync(this.sessionsFile, "utf8"));
      const map = new Map();
      for (const [k, v] of Object.entries(raw || {})) {
        if (Array.isArray(v)) map.set(k, v);
      }
      return map;
    } catch {
      return new Map();
    }
  }

  #saveHistory() {
    if (!this.sessionsFile) return;
    fs.mkdirSync(path.dirname(this.sessionsFile), { recursive: true });
    fs.writeFileSync(
      this.sessionsFile,
      JSON.stringify(Object.fromEntries(this.history), null, 2) + "\n",
      "utf8",
    );
  }

  async verifyBinary() {
    const out = await this.#exec(["--version"], 15_000);
    return out.stdout.trim();
  }

  #exec(args, timeoutMs = this.timeoutMs) {
    return new Promise((resolve, reject) => {
      const env = {
        ...process.env,
        CLINE_TRUST_WORKSPACE: "1",
      };

      const child = spawn(this.clineBin, args, {
        cwd: this.workspaceDir,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });

      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        if (timedOut) {
          reject(new Error(`cline timed out after ${timeoutMs}ms`));
          return;
        }
        resolve({ code: code ?? 0, stdout, stderr });
      });
    });
  }

  #buildArgs(promptText) {
    const args = ["--json", "-c", this.workspaceDir];
    if (this.planMode) args.push("--plan");
    if (this.configDir) args.push("--config", this.configDir);
    if (this.dataDir) args.push("--data-dir", this.dataDir);
    if (this.provider) args.push("-P", this.provider);
    if (this.model) args.push("-m", this.model);
    if (this.apiKey) args.push("-k", this.apiKey);
    if (this.systemPrompt) args.push("-s", this.systemPrompt);
    args.push("--", promptText);
    return args;
  }

  async promptRoom(roomKey, promptText) {
    const prior = this.history.get(roomKey) || [];
    let fullPrompt = promptText;
    if (prior.length > 0) {
      const transcript = prior
        .map((t) => `${t.role === "assistant" ? "[you already replied]" : "[earlier]"} ${t.text}`)
        .join("\n");
      fullPrompt = `[conversation history in this room]\n${transcript}\n\n[latest inbound]\n${promptText}`;
    }

    const res = await this.#exec(this.#buildArgs(fullPrompt));
    const parsed = parseClineJsonOutput(res.stdout, res.stderr);
    if (res.code !== 0 && !parsed.reply) {
      const detail = parsed.error || res.stderr.trim() || res.stdout.trim();
      throw new Error(`cline exited ${res.code}: ${detail.slice(0, 300)}`);
    }
    if (parsed.error && !parsed.reply) {
      throw new Error(`cline error: ${parsed.error}`);
    }

    const updated = [...prior, { role: "user", text: promptText }];
    if (parsed.reply) {
      updated.push({ role: "assistant", text: parsed.reply });
    }
    this.history.set(roomKey, updated.slice(-this.maxHistoryTurns));
    this.#saveHistory();

    return {
      sessionId: parsed.conversationId || roomKey,
      reply: parsed.reply,
    };
  }
}
