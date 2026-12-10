import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { rpcContract, saveSettingsInputSchema } from "./contract.js";
import { HandoffOrchestrator } from "./src/modules/handoff/services/handoff-orchestrator.js";

export { rpcContract } from "./contract.js";

const MANUAL_KEY_KV_FALLBACK = "secret:openrouter-api-key";

function createSecretKeyAccessor(bb: BbPluginApi): {
  getManualKey: () => Promise<string>;
  setManualKey: (val: string) => Promise<void>;
} {
  const dataDir = (bb.server as unknown as { experimental_dataDir?: string })?.experimental_dataDir;
  if (typeof dataDir === "string" && dataDir.trim()) {
    const secretDir = path.join(dataDir, "secrets");
    const secretFile = path.join(secretDir, "openrouter_api_key");
    return {
      async getManualKey() {
        try {
          if (!existsSync(secretFile)) return "";
          return readFileSync(secretFile, "utf8").trim();
        } catch {
          return "";
        }
      },
      async setManualKey(val: string) {
        mkdirSync(secretDir, { recursive: true, mode: 0o700 });
        writeFileSync(secretFile, val.trim(), { mode: 0o600 });
      },
    };
  }
  return {
    async getManualKey() {
      return ((await bb.storage.kv.get<string>(MANUAL_KEY_KV_FALLBACK)) ?? "").trim();
    },
    async setManualKey(val: string) {
      if (!val.trim()) {
        await bb.storage.kv.delete(MANUAL_KEY_KV_FALLBACK);
      } else {
        await bb.storage.kv.set(MANUAL_KEY_KV_FALLBACK, val.trim());
      }
    },
  };
}

export default async function plugin(bb: BbPluginApi) {
  const secretAccessor = createSecretKeyAccessor(bb);
  const orchestrator = new HandoffOrchestrator(bb, secretAccessor);
  await orchestrator.init();

  bb.events.on("thread.idle", ({ thread }) => {
    void orchestrator.handleThreadSettled(thread.id, "idle").catch((error: unknown) => {
      bb.log.warn(
        `context-handoff: idle handler failed for ${thread.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  });

  bb.events.on("thread.failed", ({ thread }) => {
    void orchestrator.handleThreadSettled(thread.id, "failed").catch((error: unknown) => {
      bb.log.warn(
        `context-handoff: failed handler error for ${thread.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  });

  bb.events.on("experimental_thread.events", ({ thread }) => {
    if (thread.status === "idle" || thread.status === "error") {
      void orchestrator.checkAndDeliverPostCompactNotice(thread.id).catch(() => {
        // Best-effort post-compaction watcher
      });
    }
  });

  bb.events.on("thread.active", ({ thread }) => {
    void orchestrator.flushPendingNextTurnNotice(thread.id).catch(() => {
      // Best-effort passive notice delivery
    });
  });

  bb.rpc.register(rpcContract, {
    getSettings: async () => orchestrator.getSettingsView(),
    saveSettings: async (rawInput) => {
      const parsed = saveSettingsInputSchema.parse(rawInput);
      return orchestrator.saveSettings(parsed);
    },
    testModelConnection: async () => orchestrator.testModelConnection(),
    getThreadHandoff: async ({ threadId }) => orchestrator.getThreadHandoffView(threadId),
    saveOwnerNotes: async ({ threadId, ownerPinned }) =>
      orchestrator.saveOwnerNotes(threadId, ownerPinned),
    saveHandoffMarkdown: async ({ threadId, markdown }) =>
      orchestrator.saveHandoffMarkdown(threadId, markdown),
    refreshHandoffNow: async ({ threadId }) => orchestrator.refreshHandoffSummary(threadId),
    compactWithHandoffNow: async ({ threadId }) =>
      orchestrator.compactWithHandoffNow(threadId, "rpc"),
  });

  const usageText = [
    "Usage:",
    "  bb context-handoff status [--json]",
    "  bb context-handoff show [thread-id] [--json]",
    "  bb context-handoff refresh [thread-id] [--json]",
    "  bb context-handoff compact [thread-id] [--json]",
  ].join("\n");

  bb.cli.register({
    name: "context-handoff",
    summary: "Manage thread-isolated rolling handoff.md summaries and Jev auto-compaction",
    commands: [
      {
        name: "status",
        summary: "Show current Context Handoff & Auto-Compact settings",
        usage: "bb context-handoff status [--json]",
      },
      {
        name: "show",
        summary: "Show a thread's isolated handoff.md status and content",
        usage: "bb context-handoff show [thread-id] [--json]",
      },
      {
        name: "refresh",
        summary: "Generate or update the thread's rolling handoff.md via Qwen4-35B",
        usage: "bb context-handoff refresh [thread-id] [--json]",
      },
      {
        name: "compact",
        summary: "Update handoff.md and trigger native CLI compaction immediately",
        usage: "bb context-handoff compact [thread-id] [--json]",
      },
    ],
    async run(argv, ctx) {
      const json = argv.includes("--json");
      const [cmd, ...rest] = argv.filter((a) => a !== "--json");

      if (!cmd || cmd === "help" || cmd === "--help") {
        return { exitCode: 0, stdout: usageText };
      }

      if (cmd === "status") {
        const s = await orchestrator.getSettingsView();
        const summary = {
          autoCompactEnabled: s.autoCompactEnabled,
          thresholdPercent: s.thresholdPercent,
          cooldownMinutes: s.cooldownMinutes,
          postCompactInjectEnabled: s.postCompactInjectEnabled,
          injectMode: s.injectMode,
          model: s.openRouterModel,
          provider: s.openRouterProvider,
          keySource: s.keySource,
        };
        return {
          exitCode: 0,
          stdout: json
            ? JSON.stringify(summary, null, 2)
            : [
                `auto-compact: ${s.autoCompactEnabled ? "on" : "off"} (threshold ${s.thresholdPercent}%, cooldown ${s.cooldownMinutes}m)`,
                `post-compact inject: ${s.postCompactInjectEnabled ? `on (${s.injectMode})` : "off"}`,
                `summarizer: ${s.openRouterModel} via ${s.openRouterProvider || "auto"} (key: ${s.keySource})`,
              ].join("\n"),
        };
      }

      const threadId = rest[0] ?? ctx.threadId ?? undefined;
      if (!threadId) {
        return { exitCode: 1, stderr: `Thread ID required.\n${usageText}` };
      }

      if (cmd === "show") {
        const view = await orchestrator.getThreadHandoffView(threadId);
        return {
          exitCode: 0,
          stdout: json
            ? JSON.stringify(view, null, 2)
            : [
                `Thread: ${view.threadId}`,
                `File: ${view.handoffPath ?? "(no workspace)"}`,
                `Stage: #${view.revision} · Context: ${view.usagePercent !== null ? `${view.usagePercent.toFixed(1)}%` : "n/a"}`,
                "",
                view.fullMarkdown || "(handoff.md not created yet)",
              ].join("\n"),
        };
      }

      if (cmd === "refresh") {
        const res = await orchestrator.refreshHandoffSummary(threadId);
        return {
          exitCode: res.ok ? 0 : 1,
          stdout: json ? JSON.stringify(res, null, 2) : res.message,
        };
      }

      if (cmd === "compact") {
        const res = await orchestrator.compactWithHandoffNow(threadId, "cli");
        return {
          exitCode: res.ok ? 0 : 1,
          stdout: json ? JSON.stringify(res, null, 2) : res.message,
        };
      }

      return { exitCode: 1, stderr: usageText };
    },
  });
}
