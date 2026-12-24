#!/usr/bin/env node
import { loadConfigFromEnv, startBridge } from "../src/bridge.mjs";

try {
  const cfg = loadConfigFromEnv();
  await startBridge(cfg);
} catch (err) {
  console.error("bbchat-cline fatal error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
}
