import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { rpcContract, saveSettingsInputSchema } from "./contract.js";
import { HandoffOrchestrator } from "./src/modules/handoff/services/handoff-orchestrator.js";

export { rpcContract } from "./contract.js";

const MANUAL_KEY_KV_FALLBACK = "secret:openrouter-api-key";
const MANUAL_JEV_KEY_KV_FALLBACK = "secret:typesafe-api-key";

function createNamedSecretAccessor(
  bb: BbPluginApi,
  filename: string,
  kvFallbackKey: string,
): {
  getKey: () => Promise<string>;
  setKey: (val: string) => Promise<void>;
} {
  const dataDir = (bb.server as unknown as { experimental_dataDir?: string })?.experimental_dataDir;
  if (typeof dataDir === "string" && dataDir.trim()) {
    const secretDir = path.join(dataDir, "secrets");
    const secretFile = path.join(secretDir, filename);
    return {
      async getKey() {
        try {
          if (!existsSync(secretFile)) return "";
          return readFileSync(secretFile, "utf8").trim();
        } catch {
          return "";
        }
      },
      async setKey(val: string) {
        mkdirSync(secretDir, { recursive: true, mode: 0o700 });
        writeFileSync(secretFile, val.trim(), { mode: 0o600 });
      },
    };
  }
  return {
    async getKey() {
      return ((await bb.storage.kv.get<string>(kvFallbackKey)) ?? "").trim();
    },
    async setKey(val: string) {
      if (!val.trim()) {
        await bb.storage.kv.delete(kvFallbackKey);
      } else {
        await bb.storage.kv.set(kvFallbackKey, val.trim());
      }
    },
  };
}

export default async function plugin(bb: BbPluginApi) {
  const summarySecret = createNamedSecretAccessor(bb, "openrouter_api_key", MANUAL_KEY_KV_FALLBACK);
  const jevSecret = createNamedSecretAccessor(bb, "typesafe_api_key", MANUAL_JEV_KEY_KV_FALLBACK);
  const orchestrator = new HandoffOrchestrator(bb, {
    getManualKey: summarySecret.getKey,
    setManualKey: summarySecret.setKey,
    getManualJevKey: jevSecret.getKey,
    setManualJevKey: jevSecret.setKey,
  });
  await orchestrator.init();

  bb.events.on("thread.idle", ({ thread }) => {
    void orchestrator.handleThreadSettled(thread.id, "idle").catch((error: unknown) => {
      bb.log.warn(
        `arc: idle handler failed for ${thread.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  });

  bb.events.on("thread.failed", ({ thread }) => {
    void orchestrator.handleThreadSettled(thread.id, "failed").catch((error: unknown) => {
      bb.log.warn(
        `arc: failed handler error for ${thread.id}: ${error instanceof Error ? error.message : String(error)}`,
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
    testJevConnection: async () => orchestrator.testJevConnection(),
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
    "  bb arc status [--json]",
    "  bb arc show [thread-id] [--json]",
    "  bb arc refresh [thread-id] [--json]",
    "  bb arc compact [thread-id] [--json]",
  ].join("\n");

  bb.cli.register({
    name: "arc",
    summary: "ARC (Auto-Reload & Compact): manage per-thread summary_<id>.md and Jev auto-compaction",
    commands: [
      {
        name: "status",
        summary: "Show current ARC (Auto-Reload & Compact) settings",
        usage: "bb arc status [--json]",
      },
      {
        name: "show",
        summary: "Show a thread's isolated summary_<id>.md status and content",
        usage: "bb arc show [thread-id] [--json]",
      },
      {
        name: "refresh",
        summary: "Generate or update the thread's rolling summary_<id>.md via Qwen4-35B",
        usage: "bb arc refresh [thread-id] [--json]",
      },
      {
        name: "compact",
        summary: "Update summary_<id>.md and trigger native CLI compaction immediately",
        usage: "bb arc compact [thread-id] [--json]",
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
          compactionEngine: s.compactionEngine,
          jevKeySource: s.jevKeySource,
          postCompactInjectEnabled: s.postCompactInjectEnabled,
          injectMode: s.injectMode,
          summaryBackend: s.summaryBackend,
          summaryBaseUrl: s.summaryBaseUrl,
          model: s.openRouterModel,
          provider: s.openRouterProvider,
          keySource: s.keySource,
        };
        return {
          exitCode: 0,
          stdout: json
            ? JSON.stringify(summary, null, 2)
            : [
                `auto-compact: ${s.autoCompactEnabled ? "on" : "off"} (threshold ${s.thresholdPercent}%, cooldown ${s.cooldownMinutes}m, engine: ${s.compactionEngine})`,
                `jev: ${s.jevModel} @ ${s.jevBaseUrl} (key: ${s.jevKeySource}, sync-hosts: ${s.syncJevKeyToHosts ? "on" : "off"})`,
                `post-compact inject: ${s.postCompactInjectEnabled ? `on (${s.injectMode})` : "off"}`,
                `summarizer: [${s.summaryBackend}] ${s.openRouterModel} @ ${s.summaryBaseUrl} (key: ${s.keySource})`,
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
                view.fullMarkdown || "(summary file not created yet)",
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
