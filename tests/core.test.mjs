import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { CLIENT_ID } from "../src/bridge.mjs";
import {
  BurstGuard,
  GroupCoalescer,
  buildWsHelloFrame,
  computeStaggerDelayMs,
  createInstallationIdStore,
  extractReactionDirective,
  formatRoomContext,
  generateInstallationId,
  isDirectMention,
  isInternalNotice,
  isMentioned,
  isSilentNoReply,
  markdownToRichText,
  normalizeInstallationId,
  parseClineJsonOutput,
} from "../src/core.mjs";

test("parseClineJsonOutput prefers assistant content_end text over submit_and_exit wrapper", () => {
  const ndjson = [
    JSON.stringify({
      type: "agent_event",
      event: {
        type: "content_end",
        contentType: "text",
        text: "Frances Allen here — compiler passes look clean.",
        conversationId: "conv_123_abc",
      },
    }),
    JSON.stringify({
      type: "run_result",
      text: "Submission recorded (verified): Done.",
    }),
  ].join("\n");

  const parsed = parseClineJsonOutput(ndjson);
  assert.equal(parsed.conversationId, "conv_123_abc");
  assert.equal(parsed.reply, "Frances Allen here — compiler passes look clean.");
  assert.equal(parsed.error, "");
});

test("parseClineJsonOutput surfaces JSON errors from stderr", () => {
  const parsed = parseClineJsonOutput(
    "",
    JSON.stringify({ type: "error", message: "Workspace is not trusted" }),
  );
  assert.equal(parsed.reply, "");
  assert.equal(parsed.error, "Workspace is not trusted");
});

test("extractReactionDirective and NO_REPLY handling", () => {
  const rx = extractReactionDirective("[[REACT:👍]]");
  assert.deepEqual(rx.reaction, { emoji: "👍", shortcode: "thumbsup" });
  assert.equal(rx.remainingText, "");

  assert.equal(isSilentNoReply("NO_REPLY"), true);
  assert.equal(isSilentNoReply("[[NO_REPLY]]"), true);
  assert.equal(isSilentNoReply("Hello!"), false);

  assert.equal(isInternalNotice("Context compacted."), true);
  assert.equal(isInternalNotice("⚠️ Hermes is shutting down"), true);
  assert.equal(isInternalNotice("Let's formalize the invariant."), false);
});

test("formatRoomContext builds compact session init and speaker-only followups", () => {
  const init = formatRoomContext({
    selfName: "Frances Allen",
    selfHandle: "frances",
    channelId: "ch-1",
    channelKind: "group_direct",
    participants: ["Alice (@alice)", "Frances Allen (@frances)", "Leslie Lamport (@lamport)"],
    senderLabel: "Alice (@alice)",
    body: "Hello team!",
    isSessionInit: true,
  });
  assert.match(init, /^\[bbchat session: you=Frances Allen \(@frances\) \| room=group_dm id=ch-1 \| members=/);
  assert.match(init, /Alice \(@alice\): Hello team!/);

  const followup = formatRoomContext({
    selfName: "Frances Allen",
    selfHandle: "frances",
    channelId: "ch-1",
    channelKind: "group_direct",
    senderLabel: "Alice (@alice)",
    mentionedHandles: ["lamport"],
    body: "@lamport only: 9+9?",
    isSessionInit: false,
  });
  assert.doesNotMatch(followup, /\[bbchat session:/);
  assert.match(followup, /\[mentions: @lamport\]/);
});

test("formatRoomContext appends roomUpdateLines and activeTypers for Read-the-Room gate", () => {
  const ctx = formatRoomContext({
    selfName: "Frances Allen",
    selfHandle: "frances",
    channelId: "ch-1",
    channelKind: "group_direct",
    senderLabel: "Alice (@alice)",
    body: "Good morning everyone!",
    roomUpdateLines: ["- Leslie Lamport (@lamport): Morning Alice!"],
    activeTypers: ["Ken Thompson (@ken)"],
    isSessionInit: false,
  });
  assert.match(ctx, /\[room activity while you waited\]/);
  assert.match(ctx, /- Leslie Lamport \(@lamport\): Morning Alice!/);
  assert.match(ctx, /\[etiquette check: if a teammate already covered this, react with \[\[REACT:👍\]\] or output NO_REPLY instead of repeating them\.\]/);
  assert.match(ctx, /\[currently typing: Ken Thompson \(@ken\)\]/);
});

test("computeStaggerDelayMs returns 0 for DMs/direct mentions and staggers broadcasts", () => {
  assert.equal(computeStaggerDelayMs({ isDirect: true, isDirectMention: false }), 0);
  assert.equal(computeStaggerDelayMs({ isDirect: false, isDirectMention: true }), 0);
  assert.equal(
    computeStaggerDelayMs({ isDirect: false, isDirectMention: false, recentlyParticipated: true, random: () => 0 }),
    1200,
  );
  assert.equal(
    computeStaggerDelayMs({ isDirect: false, isDirectMention: false, recentlyParticipated: true, random: () => 1 }),
    3500,
  );
  assert.equal(
    computeStaggerDelayMs({ isDirect: false, isDirectMention: false, recentlyParticipated: false, random: () => 0.5 }),
    6000,
  );
});

test("GroupCoalescer fires urgent direct mentions immediately, staggers broadcasts, and holds while async peer types", async () => {
  const flushes = [];
  let peerTyping = true;
  const coalescer = new GroupCoalescer(
    40,
    (key, items) => flushes.push({ key, count: items.length }),
    { typingHoldMaxMs: 220, typingStepMs: 30, isPeerTyping: async () => peerTyping },
  );

  // Direct mention (urgent) fires immediately on quiet room
  coalescer.push("room-1", { msgId: "1" }, { urgent: true, delayMs: 0 });
  assert.equal(flushes.length, 1);

  // Non-urgent broadcast NEVER fires at t=0; buffers and holds while peer is typing
  coalescer.push("room-2", { msgId: "2" }, { urgent: false, delayMs: 40 });
  coalescer.push("room-2", { msgId: "3" }, { urgent: false, delayMs: 40 });
  assert.equal(flushes.length, 1);

  await new Promise((r) => setTimeout(r, 70));
  assert.equal(flushes.length, 1);
  peerTyping = false;
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(flushes.length, 2);
  assert.equal(flushes[1].count, 2);
  coalescer.clear();
});

test("isDirectMention, isMentioned, BurstGuard, and markdownToRichText work", () => {
  assert.equal(isDirectMention("Hi @frances", "frances"), true);
  assert.equal(isDirectMention("Hi", "frances", { user_id: "u-99" }, "u-99"), true);
  assert.equal(isDirectMention("@here ping", "frances"), false);
  assert.equal(isDirectMention("@channel ping", "frances"), false);
  assert.equal(isDirectMention("@everyone ping", "frances"), false);
  assert.equal(isMentioned("Hi @frances", "frances"), true);
  assert.equal(isMentioned("@here ping", "frances"), true);
  assert.equal(isMentioned("Hi @lamport", "frances"), false);

  const g = new BurstGuard(2, 60_000);
  assert.equal(g.allow("r"), true);
  assert.equal(g.allow("r"), true);
  assert.equal(g.allow("r"), false);

  const rt = markdownToRichText("*bold* and `code`");
  assert.equal(rt.blocks[0].inlines[0].style.bold, true);
  assert.equal(rt.blocks[0].inlines[2].style.code, true);
});

test("client identification and persistent installation ID store work cleanly", () => {
  assert.equal(CLIENT_ID, "bbchat-cline/0.1.0");
  assert.equal(normalizeInstallationId(" k7m9p2x4qr "), "K7M9P2X4QR");
  assert.equal(normalizeInstallationId("bad"), null);
  assert.match(generateInstallationId(10), /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{10}$/);
  assert.deepEqual(buildWsHelloFrame(CLIENT_ID, null), { type: "hello", client: "bbchat-cline/0.1.0" });
  assert.deepEqual(buildWsHelloFrame(CLIENT_ID, "k7m9p2x4qr"), {
    type: "hello",
    client: "bbchat-cline/0.1.0",
    installation_id: "K7M9P2X4QR",
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bbchat-cline-id-"));
  const idFile = path.join(dir, ".bbchat-installation-id");
  try {
    const store1 = createInstallationIdStore({ filePath: idFile, env: {} });
    assert.equal(store1.get(), null);
    const captured = store1.captureFromResponse(
      new Response("{}", { status: 200, headers: { "X-BBChat-Installation-Id": "a2b3c4d5e6" } }),
      {},
    );
    assert.equal(captured, "A2B3C4D5E6");
    assert.equal(fs.readFileSync(idFile, "utf8").trim(), "A2B3C4D5E6");

    const store2 = createInstallationIdStore({ filePath: idFile, env: {} });
    assert.equal(store2.get(), "A2B3C4D5E6");

    const storeEnv = createInstallationIdStore({
      filePath: idFile,
      env: { BBCHAT_INSTALLATION_ID: "envoverride1" },
    });
    assert.equal(storeEnv.get(), "ENVOVERRIDE1");

    const fallbackFile = path.join(dir, "fallback-id");
    const storeFallback = createInstallationIdStore({ filePath: fallbackFile, env: {} });
    const gen = storeFallback.captureFromResponse(new Response("{}", { status: 200 }), {});
    assert.match(gen || "", /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{10}$/);
    assert.equal(fs.readFileSync(fallbackFile, "utf8").trim(), gen);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
