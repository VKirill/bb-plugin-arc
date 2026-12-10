import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import {
  joinRemote,
  mergeRollingHandoff,
  parseHandoffDocument,
  parseSummarizerModelOutput,
  updateOwnerPinnedSection,
} from "../src/modules/handoff/models/handoff-document.js";
import {
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_PROVIDER,
} from "../src/modules/handoff/models/handoff-prompt.js";
import { HandoffOrchestrator } from "../src/modules/handoff/services/handoff-orchestrator.js";
import { generateSummaryViaOpenRouter } from "../src/modules/handoff/services/openrouter-summarizer.js";

function createFakeBbHarness() {
  const kv = new Map<string, unknown>();
  const files = new Map<string, string>();
  const compactedThreads: string[] = [];
  const sentMessages: Array<{ threadId: string; text: string }> = [];
  const vkNotices: Array<{ threadId: string; text: string; label?: string }> = [];
  let rejectManualCompact = false;
  const threadUsage = new Map<string, { usedTokens: number; modelContextWindow: number }>();
  const threadCompactEvents = new Map<string, Array<{ seq: number; type: string }>>();

  files.set("/repo/AGENTS.md", "# Project Rules\n");
  files.set("/Users/vechkasov/AGENTS.md", "# Global Rules\n");
  files.set(
    "/Users/vechkasov/.gemini/config/plugins/i-have-adhd/rules/AGENTS.md",
    "# ADHD Rules\n",
  );

  const bb = {
    log: {
      info() {},
      warn() {},
      error() {},
      debug() {},
    },
    storage: {
      kv: {
        async get<T>(key: string): Promise<T | undefined> {
          return kv.get(key) as T | undefined;
        },
        async set(key: string, value: unknown): Promise<void> {
          kv.set(key, value);
        },
        async delete(key: string): Promise<void> {
          kv.delete(key);
        },
      },
    },
    sdk: {
      plugins: {
        async callRpc({ method, input }: { pluginId: string; method: string; input: Record<string, unknown> }) {
          if (method === "env_list") {
            return {
              variables: [
                { name: "OPENROUTER_API_KEY" },
                { name: "TYPESAFE_API_KEY" },
                { name: "GEMINI_API_KEY" },
              ],
            };
          }
          if (method === "env_get_value" && input.name === "OPENROUTER_API_KEY") {
            return { value: "sk-or-test-key" };
          }
          if (method === "env_get_value" && input.name === "TYPESAFE_API_KEY") {
            return { value: "ts-jev-test-key" };
          }
          if (method === "env_get_value" && input.name === "GEMINI_API_KEY") {
            return { value: "gem-test-key" };
          }
          throw new Error("unknown rpc");
        },
      },
      threads: {
        async get({ threadId }: { threadId: string }) {
          return {
            id: threadId,
            title: `Task for ${threadId}`,
            environmentId: "env_shared_repo",
            status: "idle",
          };
        },
        async timeline({ threadId }: { threadId: string }) {
          const usage = threadUsage.get(threadId) ?? {
            usedTokens: 160_000,
            modelContextWindow: 200_000,
          };
          return {
            contextWindowUsage: usage,
            rows: [
              { kind: "conversation", role: "user", text: `Implement feature in ${threadId}` },
              { kind: "conversation", role: "assistant", text: `Working on ${threadId} files` },
            ],
          };
        },
        async conversationOutline({ threadId }: { threadId: string }) {
          return {
            items: [
              { role: "user", preview: `Implement feature in ${threadId}` },
              { role: "assistant", preview: `Completed step for ${threadId}` },
            ],
          };
        },
        async output({ threadId }: { threadId: string }) {
          return { text: `Latest output of ${threadId}` };
        },
        async compact({ threadId }: { threadId: string }) {
          if (rejectManualCompact) {
            throw new Error(`Provider "acp-antigravity" does not support manual context compaction`);
          }
          compactedThreads.push(threadId);
          return { ok: true };
        },
        async experimental_headState() {
          return {
            providerCommands: [{ name: "compact", source: "command" }],
          };
        },
        async send({
          threadId,
          input,
        }: {
          threadId: string;
          input: Array<{ text: string }>;
        }) {
          sentMessages.push({ threadId, text: input[0]?.text ?? "" });
          return { ok: true, delivery: "sent", messageSequence: 1 };
        },
        events: {
          async list({ threadId }: { threadId: string }) {
            return threadCompactEvents.get(threadId) ?? [];
          },
        },
        async experimental_vkSystemNotice(notice: {
          threadId: string;
          text: string;
          label?: string;
        }) {
          vkNotices.push(notice);
          return true;
        },
      },
      hosts: {
        async list() {
          return [{ id: "host_mini", status: "online", online: true }];
        },
        async directory() {
          return { directory: "/Users/vechkasov" };
        },
      },
      environments: {
        async get() {
          return {
            id: "env_shared_repo",
            hostId: "host_mini",
            path: "/Users/vechkasov/workspace/repo",
          };
        },
      },
      files: {
        async read({ path }: { path: string }) {
          if (path === "/Users/vechkasov/workspace/repo/AGENTS.md") {
            return { content: "# Workspace AGENTS\n" };
          }
          const val = files.get(path);
          if (val === undefined) throw new Error(`ENOENT: ${path} not found`);
          return { content: val };
        },
        async write({ path, content }: { path: string; content: string }) {
          files.set(path, content);
          return { outcome: "written" };
        },
      },
    },
  } as unknown as BbPluginApi;

  return {
    bb,
    files,
    compactedThreads,
    sentMessages,
    vkNotices,
    threadUsage,
    threadCompactEvents,
    setRejectManualCompact(val: boolean) {
      rejectManualCompact = val;
    },
  };
}

describe("handoff-document rolling updates & paths", () => {
  it("joins POSIX and Windows workspace paths cleanly", () => {
    assert.equal(
      joinRemote("/Users/vechkasov/repo", ".bb/chats", "thr_1", "notes/summary_thr_1.md"),
      "/Users/vechkasov/repo/.bb/chats/thr_1/notes/summary_thr_1.md",
    );
    assert.equal(
      joinRemote("C:\\Users\\lp-ci\\repo", ".bb/chats", "thr_1", "notes/summary_thr_1.md"),
      "C:\\Users\\lp-ci\\repo\\.bb\\chats\\thr_1\\notes\\summary_thr_1.md",
    );
  });

  it("accumulates stages #1 -> #2 -> #3 while preserving owner-pinned notes byte-for-byte", () => {
    const pinned = "НЕ менять порт 7340 и всегда проверять через test-bench!";
    const seed = updateOwnerPinnedSection(
      null,
      "thr_multi",
      pinned,
      "Multi-compact session",
      "2026-12-10T10:00:00Z",
    );

    const c1 = mergeRollingHandoff({
      previousMarkdown: seed,
      threadId: "thr_multi",
      threadTitle: "Multi-compact session",
      newCurrentState:
        "### Цель треда\n- Настроить индекс\n\n### Принятые решения и ограничения\n- Решение 1: Voyage Code 4\n\n### Активный статус и следующий шаг\n- В работе шаг 2",
      newMilestoneBullets: "- Закрыт этап 1: проверен конфиг.",
      nowIso: "2026-12-10T11:00:00Z",
    });
    assert.equal(c1.document.revision, 1);
    assert.equal(c1.document.ownerPinned, pinned);

    const c2 = mergeRollingHandoff({
      previousMarkdown: c1.markdown,
      threadId: "thr_multi",
      threadTitle: "Multi-compact session",
      newCurrentState:
        "### Цель треда\n- Настроить индекс\n\n### Принятые решения и ограничения\n- Решение 1: Voyage Code 4\n- Решение 2: RTK + DCG\n\n### Активный статус и следующий шаг\n- В работе шаг 3 (шаг 2 завершён)",
      newMilestoneBullets: "- Закрыт этап 2: подключён RTK.",
      nowIso: "2026-12-10T12:00:00Z",
    });
    assert.equal(c2.document.revision, 2);
    assert.equal(c2.document.ownerPinned, pinned);

    const c3 = mergeRollingHandoff({
      previousMarkdown: c2.markdown,
      threadId: "thr_multi",
      threadTitle: "Multi-compact session",
      newCurrentState:
        "### Цель треда\n- Настроить индекс\n\n### Принятые решения и ограничения\n- Решение 1: Voyage Code 4\n- Решение 2: RTK + DCG\n- Решение 3: Qwen4-35B PrimeIntellect FP8\n\n### Активный статус и следующий шаг\n- Финальная выкатка на хаб",
      newMilestoneBullets: "- Закрыт этап 3: собран плагин BB.",
      nowIso: "2026-12-10T13:00:00Z",
    });

    const parsed3 = parseHandoffDocument(c3.markdown, "thr_multi");
    assert.equal(parsed3.revision, 3);
    assert.equal(parsed3.ownerPinned, pinned);
    assert.match(parsed3.currentState, /Решение 1/);
    assert.match(parsed3.currentState, /Решение 2/);
    assert.match(parsed3.currentState, /Решение 3/);
    assert.match(parsed3.historyEntries, /### Stage #1/);
    assert.match(parsed3.historyEntries, /### Stage #2/);
    assert.match(parsed3.historyEntries, /### Stage #3/);
  });

  it("strips <think> tags when parsing Qwen model responses and migrates legacy RU placeholders", () => {
    const out = parseSummarizerModelOutput(
      "<think>internal reasoning</think>\n<current_state>\n### Goal\n- Test\n</current_state>\n<milestone>\n- Done\n</milestone>",
    );
    assert.ok(out);
    assert.equal(out.currentState, "### Goal\n- Test");
    assert.equal(out.milestone, "- Done");

    const legacyParsed = parseHandoffDocument(
      "# Context Handoff\n- revision: 2\n<!-- owner-pinned:start -->\n_(пусто — добавьте сюда несгораемые заметки или ограничения для этого треда)_\n<!-- owner-pinned:end -->\n<!-- current-state:start -->\n### Цель треда\n- Старый\n<!-- current-state:end -->",
      "thr_legacy",
    );
    assert.equal(legacyParsed.ownerPinned, "");
    assert.equal(legacyParsed.revision, 2);
  });
});

describe("OpenRouter summarizer & multi-thread HandoffOrchestrator", () => {
  it("sends qwen/qwen4-35b-a3b with primeintellect/fp8 and reasoning disabled", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          provider: "PrimeIntellect",
          model: DEFAULT_OPENROUTER_MODEL,
          choices: [
            {
              message: {
                content:
                  "<current_state>\n### Цель треда\n- Собрать плагин\n</current_state>\n<milestone>\n- Собран контракт\n</milestone>",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const res = await generateSummaryViaOpenRouter(
      "Диалог",
      {
        apiKey: "sk-test",
        model: DEFAULT_OPENROUTER_MODEL,
        providerOrder: [DEFAULT_OPENROUTER_PROVIDER],
        systemPrompt: "System prompt",
      },
      fakeFetch,
    );

    assert.equal(res.ok, true);
    assert.ok(capturedBody);
    assert.equal((capturedBody as Record<string, unknown>).model, "qwen/qwen4-35b-a3b");
    assert.deepEqual((capturedBody as Record<string, unknown>).reasoning, { enabled: false });
    assert.deepEqual((capturedBody as Record<string, unknown>).provider, {
      order: ["primeintellect/fp8"],
      allow_fallbacks: true,
    });
  });

  it("isolates simultaneous parallel threads, archives history, auto-compacts, and injects AGENTS.md + handoff", async () => {
    const harness = createFakeBbHarness();
    let callNum = 0;
    const fakeFetch = (async () => {
      callNum += 1;
      return new Response(
        JSON.stringify({
          provider: "PrimeIntellect",
          model: "qwen/qwen4-35b-a3b",
          choices: [
            {
              message: {
                content: `<current_state>\n### Цель треда\n- Задача вызова #${callNum}\n</current_state>\n<milestone>\n- Веха #${callNum}\n</milestone>`,
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    let manualKey = "";
    const orchestrator = new HandoffOrchestrator(
      harness.bb,
      {
        getManualKey: async () => manualKey,
        setManualKey: async (v) => {
          manualKey = v;
        },
      },
      fakeFetch,
    );
    await orchestrator.init();

    // Two parallel threads in the SAME repo: thr_alpha (80% -> should compact) and thr_beta (40% -> should not compact)
    await orchestrator.saveOwnerNotes("thr_alpha", "Pinned rule for ALPHA only");
    await orchestrator.saveOwnerNotes("thr_beta", "Pinned rule for BETA only");

    harness.threadUsage.set("thr_alpha", { usedTokens: 160_000, modelContextWindow: 200_000 });
    harness.threadUsage.set("thr_beta", { usedTokens: 80_000, modelContextWindow: 200_000 });

    const betaOutcome = await orchestrator.handleThreadSettled("thr_beta", "idle");
    assert.match(betaOutcome, /^ok: 40\.0% < 75%/);
    assert.deepEqual(harness.compactedThreads, []);

    const alphaOutcome = await orchestrator.handleThreadSettled("thr_alpha", "idle");
    assert.match(alphaOutcome, /Jev compaction triggered/);
    assert.deepEqual(harness.compactedThreads, ["thr_alpha"]);

    // Second manual refresh on thr_alpha -> archives compact-001.md and advances to stage #2
    await orchestrator.refreshHandoffSummary("thr_alpha");
    assert.ok(
      harness.files.has(
        "/Users/vechkasov/workspace/repo/.bb/chats/thr_alpha/notes/summary-history/compact-001.md",
      ),
    );
    assert.ok(
      harness.files.has(
        "/Users/vechkasov/workspace/repo/.bb/chats/thr_alpha/notes/summary_thr_alpha.md",
      ),
    );

    const alphaView = await orchestrator.getThreadHandoffView("thr_alpha");
    const betaView = await orchestrator.getThreadHandoffView("thr_beta");
    assert.equal(alphaView.revision, 2);
    assert.equal(alphaView.ownerPinned, "Pinned rule for ALPHA only");
    assert.equal(betaView.revision, 0);
    assert.equal(betaView.ownerPinned, "Pinned rule for BETA only");

    // Simulate compaction completed event on thr_alpha -> delivers vkSystemNotice with handoff.md + AGENTS.md
    harness.threadCompactEvents.set("thr_alpha", [{ seq: 42, type: "thread/compacted" }]);
    const injected = await orchestrator.checkAndDeliverPostCompactNotice("thr_alpha");
    assert.equal(injected, true);
    assert.equal(harness.vkNotices.length, 1);
    assert.equal(harness.vkNotices[0]!.threadId, "thr_alpha");
    assert.match(harness.vkNotices[0]!.text, /\/Users\/vechkasov\/AGENTS\.md/);
    assert.match(harness.vkNotices[0]!.text, /i-have-adhd\/rules\/AGENTS\.md/);
    assert.match(harness.vkNotices[0]!.text, /\/Users\/vechkasov\/workspace\/repo\/AGENTS\.md/);
    assert.match(harness.vkNotices[0]!.text, /Pinned rule for ALPHA only/);

    // Duplicate event check does not double-send for sequence 42
    const duplicate = await orchestrator.checkAndDeliverPostCompactNotice("thr_alpha");
    assert.equal(duplicate, false);
    assert.equal(harness.vkNotices.length, 1);

    // Plain google-antigravity-acp without antigravity-pool (supportsManualCompaction: false, but advertises /compact)
    harness.setRejectManualCompact(true);
    const plainAgyRes = await orchestrator.compactWithHandoffNow("thr_plain_agy");
    assert.equal(plainAgyRes.ok, true);
    assert.match(plainAgyRes.message, /ACP \/compact fallback triggered/);
    assert.deepEqual(harness.sentMessages, [{ threadId: "thr_plain_agy", text: "/compact" }]);

    // Once that /compact turn finishes on idle, ARC delivers post-compact notice automatically
    const postFallbackInjected = await orchestrator.checkAndDeliverPostCompactNotice("thr_plain_agy");
    assert.equal(postFallbackInjected, true);
    assert.equal(harness.vkNotices.length, 2);
    assert.equal(harness.vkNotices[1]!.threadId, "thr_plain_agy");
  });

  it("tests Jev API, syncs ~/.typesafe_key to connected hosts, and supports Gemini/Custom summary URLs", async () => {
    const harness = createFakeBbHarness();
    const seenRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      const body = JSON.parse(String(init?.body ?? "{}"));
      seenRequests.push({ url: urlStr, body });
      if (urlStr.includes("typesafe.ai")) {
        return new Response(
          JSON.stringify({ answers: { call_probe_1: { noul: 0.87 } } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          model: "gemini-2.5-flash",
          choices: [
            {
              message: {
                content:
                  "<current_state>\n### Goal\n- Test Gemini\n</current_state>\n<milestone>\n- OK\n</milestone>",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const orchestrator = new HandoffOrchestrator(
      harness.bb,
      {
        getManualKey: async () => "",
        setManualKey: async () => {},
      },
      fakeFetch,
    );
    await orchestrator.init();

    const jevProbe = await orchestrator.testJevConnection();
    assert.equal(jevProbe.ok, true);
    assert.equal(jevProbe.syncedHosts, 1);
    assert.equal(harness.files.get("/Users/vechkasov/.typesafe_key"), "ts-jev-test-key\n");

    await orchestrator.saveSettings({
      summaryBackend: "gemini",
      openRouterModel: "gemini-2.5-flash",
      openRouterKeyCatalog: "GEMINI_API_KEY",
    });
    const gemProbe = await orchestrator.testModelConnection();
    assert.equal(gemProbe.ok, true);
    const lastReq = seenRequests[seenRequests.length - 1]!;
    assert.equal(
      lastReq.url,
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    );
    // OpenRouter-only parameters must NOT be sent to strict Gemini/OpenAI endpoints
    assert.equal("reasoning" in lastReq.body, false);
    assert.equal("provider" in lastReq.body, false);
  });

  it("omits missing global AGENTS.md and i-have-adhd paths on another user's clean machine", async () => {
    const harness = createFakeBbHarness();
    harness.files.clear();
    // Simulate a clean external Linux user (/home/alice/my-app) with NO ~/AGENTS.md and NO i-have-adhd
    (harness.bb.sdk.environments as unknown as { get: () => Promise<unknown> }).get = async () => ({
      id: "env_alice",
      hostId: "host_linux",
      path: "/home/alice/my-app",
    });

    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          model: "qwen/qwen4-35b-a3b",
          choices: [
            {
              message: {
                content:
                  "<current_state>\n### Goal\n- Ship feature\n</current_state>\n<milestone>\n- Initial stage\n</milestone>",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;

    const orchestrator = new HandoffOrchestrator(
      harness.bb,
      {
        getManualKey: async () => "sk-manual-user-key",
        setManualKey: async () => {},
      },
      fakeFetch,
    );
    await orchestrator.init();

    await orchestrator.refreshHandoffSummary("thr_alice");
    harness.threadCompactEvents.set("thr_alice", [{ seq: 10, type: "thread/compacted" }]);
    const injected = await orchestrator.checkAndDeliverPostCompactNotice("thr_alice");
    assert.equal(injected, true);
    const notice = harness.vkNotices[0]!.text;
    assert.doesNotMatch(notice, /i-have-adhd/);
    assert.doesNotMatch(notice, /\/home\/alice\/AGENTS\.md/);
    assert.match(notice, /\/home\/alice\/my-app\/\.bb\/chats\/thr_alice\/notes\/summary_thr_alice\.md/);
  });
});
