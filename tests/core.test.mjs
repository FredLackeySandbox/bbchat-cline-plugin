import assert from "node:assert/strict";
import test from "node:test";

import {
  BurstGuard,
  GroupCoalescer,
  extractReactionDirective,
  formatRoomContext,
  isInternalNotice,
  isMentioned,
  isSilentNoReply,
  markdownToRichText,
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

test("GroupCoalescer fires leading edge immediately and holds trailing bursts while peer types", async () => {
  const flushes = [];
  let peerTyping = true;
  const coalescer = new GroupCoalescer(
    40,
    (key, items) => flushes.push({ key, count: items.length }),
    { typingHoldMaxMs: 160, typingStepMs: 30, isPeerTyping: () => peerTyping },
  );

  coalescer.push("room-1", { msgId: "1" });
  assert.equal(flushes.length, 1);

  coalescer.push("room-1", { msgId: "2" });
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(flushes.length, 1);
  peerTyping = false;
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(flushes.length, 2);
  coalescer.clear();
});

test("isMentioned, BurstGuard, and markdownToRichText work", () => {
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
