import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type {
  ActionResult,
  CompactionEngine,
  HandoffSettingsView,
  InjectMode,
  SaveSettingsInput,
  SummaryBackend,
  ThreadHandoffView,
} from "../../../../contract.js";
import {
  buildDeterministicFallbackUpdate,
  joinRemote,
  mergeRollingHandoff,
  parseHandoffDocument,
  updateOwnerPinnedSection,
} from "../models/handoff-document.js";
import {
  buildPostCompactSystemNotice,
  buildSummarizerUserPrompt,
  DEFAULT_HANDOFF_SYSTEM_PROMPT,
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_PROVIDER,
  LEGACY_RU_SYSTEM_PROMPT_PREFIX,
} from "../models/handoff-prompt.js";
import { WorkspaceHandoffRepository } from "../repositories/workspace-handoff-repo.js";
import {
  DEFAULT_JEV_BASE_URL,
  DEFAULT_JEV_MODEL,
  probeJevApi,
  pruneTimelineOperationsWithJev,
  type TimelineToolOperation,
} from "./jev-client.js";
import {
  generateSummaryViaOpenRouter,
  probeOpenRouterModel,
  SUMMARY_BACKEND_DEFAULT_URLS,
} from "./openrouter-summarizer.js";

const SETTINGS_KV_KEY = "settings:v1";
const LAST_COMPACT_KV_PREFIX = "last-compact:";
const UNSUPPORTED_COMPACT_KV_PREFIX = "unsupported-compact:v2:";
const HANDLED_COMPACT_SEQ_KV_PREFIX = "handled-compact-seq:";
const LAST_SUMMARY_META_KV_PREFIX = "summary-meta:";
const PENDING_NEXT_TURN_NOTICE_KV_PREFIX = "pending-notice:";
const PENDING_SLASH_COMPACT_KV_PREFIX = "pending-slash-compact:";
const PENDING_ARC_CLEAR_JEV_KV_PREFIX = "pending-arc-clear-jev:";

interface StoredPluginSettings {
  autoCompactEnabled: boolean;
  thresholdPercent: number;
  cooldownMinutes: number;
  postCompactInjectEnabled: boolean;
  injectMode: InjectMode;
  skipHiddenThreads: boolean;
  compactionEngine: CompactionEngine;
  jevBaseUrl: string;
  jevModel: string;
  jevKeyCatalog: string;
  syncJevKeyToHosts: boolean;
  summaryBackend: SummaryBackend;
  summaryBaseUrl: string;
  openRouterModel: string;
  openRouterProvider: string;
  openRouterKeyCatalog: string;
  systemPrompt: string;
}

interface SummaryMeta {
  updatedAtMs: number;
  source: string;
  latencyMs: number;
}

function defaultStoredSettings(): StoredPluginSettings {
  return {
    autoCompactEnabled: true,
    thresholdPercent: 75,
    cooldownMinutes: 10,
    postCompactInjectEnabled: true,
    injectMode: "immediate",
    skipHiddenThreads: true,
    compactionEngine: "jev_cli",
    jevBaseUrl: DEFAULT_JEV_BASE_URL,
    jevModel: DEFAULT_JEV_MODEL,
    jevKeyCatalog: "TYPESAFE_API_KEY",
    syncJevKeyToHosts: true,
    summaryBackend: "openrouter",
    summaryBaseUrl: SUMMARY_BACKEND_DEFAULT_URLS.openrouter,
    openRouterModel: DEFAULT_OPENROUTER_MODEL,
    openRouterProvider: DEFAULT_OPENROUTER_PROVIDER,
    openRouterKeyCatalog: "OPENROUTER_API_KEY",
    systemPrompt: DEFAULT_HANDOFF_SYSTEM_PROMPT,
  };
}

function parseFieldByField(raw: unknown): StoredPluginSettings {
  const defaults = defaultStoredSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaults;
  const obj = raw as Record<string, unknown>;
  const summaryBackend: SummaryBackend =
    obj.summaryBackend === "openrouter" ||
    obj.summaryBackend === "gemini" ||
    obj.summaryBackend === "openai" ||
    obj.summaryBackend === "custom" ||
    obj.summaryBackend === "disabled"
      ? obj.summaryBackend
      : defaults.summaryBackend;
  const fallbackBaseUrl =
    summaryBackend === "disabled"
      ? SUMMARY_BACKEND_DEFAULT_URLS.openrouter
      : SUMMARY_BACKEND_DEFAULT_URLS[summaryBackend];

  return {
    autoCompactEnabled:
      typeof obj.autoCompactEnabled === "boolean"
        ? obj.autoCompactEnabled
        : defaults.autoCompactEnabled,
    thresholdPercent:
      typeof obj.thresholdPercent === "number" &&
      Number.isFinite(obj.thresholdPercent) &&
      obj.thresholdPercent >= 50 &&
      obj.thresholdPercent <= 95
        ? Math.round(obj.thresholdPercent)
        : defaults.thresholdPercent,
    cooldownMinutes:
      typeof obj.cooldownMinutes === "number" &&
      Number.isFinite(obj.cooldownMinutes) &&
      obj.cooldownMinutes >= 1 &&
      obj.cooldownMinutes <= 120
        ? Math.round(obj.cooldownMinutes)
        : defaults.cooldownMinutes,
    postCompactInjectEnabled:
      typeof obj.postCompactInjectEnabled === "boolean"
        ? obj.postCompactInjectEnabled
        : defaults.postCompactInjectEnabled,
    injectMode:
      obj.injectMode === "immediate" || obj.injectMode === "next_turn"
        ? obj.injectMode
        : defaults.injectMode,
    skipHiddenThreads:
      typeof obj.skipHiddenThreads === "boolean"
        ? obj.skipHiddenThreads
        : defaults.skipHiddenThreads,
    compactionEngine:
      obj.compactionEngine === "jev_cli" ||
      obj.compactionEngine === "native_cli" ||
      obj.compactionEngine === "arc_clear"
        ? obj.compactionEngine
        : defaults.compactionEngine,
    jevBaseUrl:
      typeof obj.jevBaseUrl === "string" && obj.jevBaseUrl.trim()
        ? obj.jevBaseUrl.trim()
        : defaults.jevBaseUrl,
    jevModel:
      typeof obj.jevModel === "string" && obj.jevModel.trim()
        ? obj.jevModel.trim()
        : defaults.jevModel,
    jevKeyCatalog:
      typeof obj.jevKeyCatalog === "string"
        ? obj.jevKeyCatalog.trim()
        : defaults.jevKeyCatalog,
    syncJevKeyToHosts:
      typeof obj.syncJevKeyToHosts === "boolean"
        ? obj.syncJevKeyToHosts
        : defaults.syncJevKeyToHosts,
    summaryBackend,
    summaryBaseUrl:
      typeof obj.summaryBaseUrl === "string" && obj.summaryBaseUrl.trim()
        ? obj.summaryBaseUrl.trim()
        : fallbackBaseUrl,
    openRouterModel:
      typeof obj.openRouterModel === "string" && obj.openRouterModel.trim()
        ? obj.openRouterModel.trim()
        : defaults.openRouterModel,
    openRouterProvider:
      typeof obj.openRouterProvider === "string"
        ? obj.openRouterProvider.trim()
        : defaults.openRouterProvider,
    openRouterKeyCatalog:
      typeof obj.openRouterKeyCatalog === "string"
        ? obj.openRouterKeyCatalog.trim()
        : defaults.openRouterKeyCatalog,
    systemPrompt:
      typeof obj.systemPrompt === "string" && obj.systemPrompt.trim()
        ? obj.systemPrompt
        : defaults.systemPrompt,
  };
}

function isUnsupportedCompactionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /does not support .*compaction/i.test(msg);
}

export class HandoffOrchestrator {
  private readonly repo: WorkspaceHandoffRepository;
  private readonly inFlightCompactions = new Set<string>();
  private readonly inFlightSummaries = new Map<string, Promise<ActionResult>>();
  private cachedSettings: StoredPluginSettings = defaultStoredSettings();
  private cachedCatalogKey: string | null = null;
  private cachedJevCatalogKey: string | null = null;
  private manualJevFallback = "";

  constructor(
    private readonly bb: BbPluginApi,
    private readonly secretApiKeyAccessor: {
      getManualKey: () => Promise<string>;
      setManualKey: (val: string) => Promise<void>;
      getManualJevKey?: () => Promise<string>;
      setManualJevKey?: (val: string) => Promise<void>;
    },
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.repo = new WorkspaceHandoffRepository(bb);
  }

  private async getManualJevKey(): Promise<string> {
    if (this.secretApiKeyAccessor.getManualJevKey) {
      return (await this.secretApiKeyAccessor.getManualJevKey()).trim();
    }
    return this.manualJevFallback;
  }

  private async setManualJevKey(val: string): Promise<void> {
    const cleaned = val.trim();
    this.manualJevFallback = cleaned;
    if (this.secretApiKeyAccessor.setManualJevKey) {
      await this.secretApiKeyAccessor.setManualJevKey(cleaned);
    }
  }

  async init(): Promise<void> {
    const raw = await this.bb.storage.kv.get<unknown>(SETTINGS_KV_KEY);
    this.cachedSettings = parseFieldByField(raw);
    if (this.cachedSettings.systemPrompt.trimStart().startsWith(LEGACY_RU_SYSTEM_PROMPT_PREFIX)) {
      this.cachedSettings.systemPrompt = DEFAULT_HANDOFF_SYSTEM_PROMPT;
      await this.bb.storage.kv.set(SETTINGS_KV_KEY, this.cachedSettings);
    }
    await this.refreshCatalogKeyCache();
  }

  private async listEnvCatalogVariables(): Promise<{
    available: boolean;
    names: string[];
  }> {
    try {
      const res = await this.bb.sdk.plugins.callRpc({
        pluginId: "env-catalog",
        method: "env_list",
        input: {},
        outputSchema: z.object({
          variables: z.array(z.object({ name: z.string() }).passthrough()),
        }),
      });
      return {
        available: true,
        names: res.variables.map((v) => v.name).sort(),
      };
    } catch {
      return { available: false, names: [] };
    }
  }

  private async fetchCatalogValue(name: string): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const res = await this.bb.sdk.plugins.callRpc({
        pluginId: "env-catalog",
        method: "env_get_value",
        input: { name: trimmed },
        outputSchema: z.object({ value: z.string().nullable().optional() }).passthrough(),
      });
      const val = typeof res.value === "string" ? res.value.trim() : "";
      return val || null;
    } catch {
      return null;
    }
  }

  private async refreshCatalogKeyCache(): Promise<void> {
    const [summaryVal, jevVal] = await Promise.all([
      this.fetchCatalogValue(this.cachedSettings.openRouterKeyCatalog),
      this.fetchCatalogValue(this.cachedSettings.jevKeyCatalog),
    ]);
    this.cachedCatalogKey = summaryVal;
    this.cachedJevCatalogKey = jevVal;
  }

  private async resolveOpenRouterKey(): Promise<{
    key: string | null;
    source: "catalog" | "manual" | "env" | "none";
  }> {
    if (this.cachedSettings.openRouterKeyCatalog) {
      if (!this.cachedCatalogKey) {
        this.cachedCatalogKey = await this.fetchCatalogValue(
          this.cachedSettings.openRouterKeyCatalog,
        );
      }
      if (this.cachedCatalogKey) {
        return { key: this.cachedCatalogKey, source: "catalog" };
      }
    }
    const manual = (await this.secretApiKeyAccessor.getManualKey()).trim();
    if (manual) {
      return { key: manual, source: "manual" };
    }
    const envVal =
      (this.cachedSettings.summaryBackend === "gemini"
        ? process.env.GEMINI_API_KEY?.trim()
        : this.cachedSettings.summaryBackend === "openai"
          ? process.env.OPENAI_API_KEY?.trim()
          : process.env.OPENROUTER_API_KEY?.trim()) ||
      process.env.OPENROUTER_API_KEY?.trim();
    if (envVal) {
      return { key: envVal, source: "env" };
    }
    return { key: null, source: "none" };
  }

  private async resolveJevKey(): Promise<{
    key: string | null;
    source: "catalog" | "manual" | "env" | "none";
  }> {
    if (this.cachedSettings.jevKeyCatalog) {
      if (!this.cachedJevCatalogKey) {
        this.cachedJevCatalogKey = await this.fetchCatalogValue(
          this.cachedSettings.jevKeyCatalog,
        );
      }
      if (this.cachedJevCatalogKey) {
        return { key: this.cachedJevCatalogKey, source: "catalog" };
      }
    }
    const manual = await this.getManualJevKey();
    if (manual) {
      return { key: manual, source: "manual" };
    }
    const envVal = process.env.TYPESAFE_API_KEY?.trim();
    if (envVal) {
      return { key: envVal, source: "env" };
    }
    return { key: null, source: "none" };
  }

  async syncJevKeyAcrossConnectedHosts(jevKey: string): Promise<number> {
    const cleaned = jevKey.trim();
    if (!cleaned) return 0;
    const hostsArea = (
      this.bb.sdk as unknown as {
        hosts?: {
          list?: () => Promise<Array<{ id?: string; status?: string; online?: boolean }>>;
          directory?: (args: { hostId: string }) => Promise<{ directory?: string }>;
        };
      }
    ).hosts;
    if (!hostsArea?.list || !hostsArea?.directory) return 0;

    let synced = 0;
    try {
      const hosts = await hostsArea.list();
      for (const host of hosts) {
        const hostId = typeof host?.id === "string" ? host.id : "";
        if (!hostId) continue;
        if (host.status === "offline" || host.online === false) continue;
        try {
          const listing = await hostsArea.directory({ hostId });
          const homeDir = typeof listing?.directory === "string" ? listing.directory.trim() : "";
          if (!homeDir) continue;
          const targetFile = joinRemote(homeDir, ".typesafe_key");
          await this.bb.sdk.files.write({
            hostId,
            rootPath: homeDir,
            path: targetFile,
            content: `${cleaned}\n`,
            mode: 0o600,
          });
          synced += 1;
        } catch {
          // Skip offline or read-only host gracefully
        }
      }
    } catch {
      return synced;
    }
    return synced;
  }

  async getSettingsView(): Promise<HandoffSettingsView> {
    const [catalog, manual, resolved, manualJev, resolvedJev] = await Promise.all([
      this.listEnvCatalogVariables(),
      this.secretApiKeyAccessor.getManualKey(),
      this.resolveOpenRouterKey(),
      this.getManualJevKey(),
      this.resolveJevKey(),
    ]);
    return {
      ...this.cachedSettings,
      hasManualKey: manual.trim().length > 0,
      hasResolvedKey: Boolean(resolved.key),
      keySource: resolved.source,
      hasManualJevKey: manualJev.length > 0,
      hasResolvedJevKey: Boolean(resolvedJev.key),
      jevKeySource: resolvedJev.source,
      envCatalogAvailable: catalog.available,
      envCatalogVariables: catalog.names,
      defaultSystemPrompt: DEFAULT_HANDOFF_SYSTEM_PROMPT,
    };
  }

  async saveSettings(input: SaveSettingsInput): Promise<HandoffSettingsView> {
    const nextBackend = input.summaryBackend ?? this.cachedSettings.summaryBackend;
    const defaultUrlForBackend =
      nextBackend === "disabled"
        ? this.cachedSettings.summaryBaseUrl
        : SUMMARY_BACKEND_DEFAULT_URLS[nextBackend];

    const next: StoredPluginSettings = {
      ...this.cachedSettings,
      ...(input.autoCompactEnabled !== undefined
        ? { autoCompactEnabled: input.autoCompactEnabled }
        : {}),
      ...(input.thresholdPercent !== undefined
        ? { thresholdPercent: input.thresholdPercent }
        : {}),
      ...(input.cooldownMinutes !== undefined
        ? { cooldownMinutes: input.cooldownMinutes }
        : {}),
      ...(input.postCompactInjectEnabled !== undefined
        ? { postCompactInjectEnabled: input.postCompactInjectEnabled }
        : {}),
      ...(input.injectMode !== undefined ? { injectMode: input.injectMode } : {}),
      ...(input.skipHiddenThreads !== undefined
        ? { skipHiddenThreads: input.skipHiddenThreads }
        : {}),
      ...(input.compactionEngine !== undefined
        ? { compactionEngine: input.compactionEngine }
        : {}),
      ...(input.jevBaseUrl !== undefined
        ? { jevBaseUrl: input.jevBaseUrl.trim() || DEFAULT_JEV_BASE_URL }
        : {}),
      ...(input.jevModel !== undefined
        ? { jevModel: input.jevModel.trim() || DEFAULT_JEV_MODEL }
        : {}),
      ...(input.jevKeyCatalog !== undefined
        ? { jevKeyCatalog: input.jevKeyCatalog.trim() }
        : {}),
      ...(input.syncJevKeyToHosts !== undefined
        ? { syncJevKeyToHosts: input.syncJevKeyToHosts }
        : {}),
      ...(input.summaryBackend !== undefined ? { summaryBackend: input.summaryBackend } : {}),
      ...(input.summaryBaseUrl !== undefined
        ? { summaryBaseUrl: input.summaryBaseUrl.trim() || defaultUrlForBackend }
        : input.summaryBackend !== undefined && input.summaryBackend !== "disabled"
          ? { summaryBaseUrl: SUMMARY_BACKEND_DEFAULT_URLS[input.summaryBackend] }
          : {}),
      ...(input.openRouterModel !== undefined
        ? { openRouterModel: input.openRouterModel.trim() || DEFAULT_OPENROUTER_MODEL }
        : {}),
      ...(input.openRouterProvider !== undefined
        ? { openRouterProvider: input.openRouterProvider.trim() }
        : {}),
      ...(input.openRouterKeyCatalog !== undefined
        ? { openRouterKeyCatalog: input.openRouterKeyCatalog.trim() }
        : {}),
      ...(input.systemPrompt !== undefined
        ? {
            systemPrompt:
              input.systemPrompt.trim() || DEFAULT_HANDOFF_SYSTEM_PROMPT,
          }
        : {}),
    };

    if (input.manualApiKey !== undefined) {
      const cleaned = (input.manualApiKey ?? "").trim();
      await this.secretApiKeyAccessor.setManualKey(cleaned);
      if (cleaned) {
        next.openRouterKeyCatalog = "";
      }
    }

    if (input.manualJevApiKey !== undefined) {
      const cleaned = (input.manualJevApiKey ?? "").trim();
      await this.setManualJevKey(cleaned);
      if (cleaned) {
        next.jevKeyCatalog = "";
      }
    }

    this.cachedSettings = next;
    await this.bb.storage.kv.set(SETTINGS_KV_KEY, next);
    await this.refreshCatalogKeyCache();

    if (next.syncJevKeyToHosts && next.compactionEngine !== "native_cli") {
      const resolvedJev = await this.resolveJevKey();
      if (resolvedJev.key) {
        await this.syncJevKeyAcrossConnectedHosts(resolvedJev.key);
      }
    }

    return this.getSettingsView();
  }

  async testModelConnection(): Promise<{
    ok: boolean;
    provider: string | null;
    model: string | null;
    latencyMs: number;
    message: string;
  }> {
    if (this.cachedSettings.summaryBackend === "disabled") {
      return {
        ok: true,
        provider: "offline",
        model: "deterministic",
        latencyMs: 0,
        message: "Offline deterministic mode is active (no external LLM calls).",
      };
    }
    const resolved = await this.resolveOpenRouterKey();
    if (!resolved.key && this.cachedSettings.summaryBackend !== "custom") {
      return {
        ok: false,
        provider: null,
        model: null,
        latencyMs: 0,
        message: "Summary API key is not configured.",
      };
    }
    return probeOpenRouterModel(
      {
        apiKey: resolved.key ?? "",
        backend: this.cachedSettings.summaryBackend,
        baseUrl: this.cachedSettings.summaryBaseUrl,
        model: this.cachedSettings.openRouterModel,
        providerOrder: this.cachedSettings.openRouterProvider
          ? this.cachedSettings.openRouterProvider.split(",").map((s) => s.trim())
          : [],
      },
      this.fetchImpl,
    );
  }

  async testJevConnection(): Promise<{
    ok: boolean;
    model: string | null;
    latencyMs: number;
    syncedHosts: number;
    message: string;
  }> {
    const resolved = await this.resolveJevKey();
    if (!resolved.key) {
      return {
        ok: false,
        model: null,
        latencyMs: 0,
        syncedHosts: 0,
        message: "TypeSafe Jev API key is not configured.",
      };
    }
    const probe = await probeJevApi(
      {
        apiKey: resolved.key,
        baseUrl: this.cachedSettings.jevBaseUrl,
        model: this.cachedSettings.jevModel,
      },
      this.fetchImpl,
    );
    let syncedHosts = 0;
    if (probe.ok && this.cachedSettings.syncJevKeyToHosts) {
      syncedHosts = await this.syncJevKeyAcrossConnectedHosts(resolved.key);
    }
    return {
      ok: probe.ok,
      model: probe.model,
      latencyMs: probe.latencyMs,
      syncedHosts,
      message:
        probe.ok && syncedHosts > 0
          ? `${probe.message} · synced ~/.typesafe_key to ${syncedHosts} host(s)`
          : probe.message,
    };
  }

  async readUsage(threadId: string): Promise<{
    percent: number | null;
    usedTokens: number | null;
    modelContextWindow: number | null;
    rows: unknown[];
  }> {
    try {
      const timeline = await this.bb.sdk.threads.timeline({ threadId });
      const used = timeline.contextWindowUsage?.usedTokens;
      const win = timeline.contextWindowUsage?.modelContextWindow;
      const percent =
        typeof used === "number" &&
        typeof win === "number" &&
        Number.isFinite(used) &&
        Number.isFinite(win) &&
        win > 0 &&
        used >= 0
          ? (used / win) * 100
          : null;
      const rows = Array.isArray((timeline as unknown as { rows?: unknown[] }).rows)
        ? ((timeline as unknown as { rows: unknown[] }).rows ?? [])
        : [];
      return {
        percent,
        usedTokens: used ?? null,
        modelContextWindow: win ?? null,
        rows,
      };
    } catch {
      return {
        percent: null,
        usedTokens: null,
        modelContextWindow: null,
        rows: [],
      };
    }
  }

  private async extractTranscriptDigest(threadId: string, rows: unknown[]): Promise<{
    transcript: string;
    firstUserPrompt: string | null;
    recentUserPrompts: string[];
    lastAssistantReply: string | null;
  }> {
    const lines: string[] = [];
    let firstUserPrompt: string | null = null;
    const recentUserPrompts: string[] = [];
    let lastAssistantReply: string | null = null;

    try {
      const outline = await this.bb.sdk.threads.conversationOutline({ threadId });
      const items = (outline as unknown as { items?: Array<Record<string, unknown>> }).items ?? [];
      for (const item of items) {
        const role = String(item.role ?? item.author ?? "message");
        const preview = String(item.preview ?? item.text ?? "").trim();
        if (!preview) continue;
        if (role === "user" || role === "owner") {
          if (!firstUserPrompt) firstUserPrompt = preview;
          recentUserPrompts.push(preview);
        } else if (role === "assistant") {
          lastAssistantReply = preview;
        }
      }
    } catch {
      // Optional outline read
    }

    for (const rawRow of rows.slice(-40)) {
      if (!rawRow || typeof rawRow !== "object") continue;
      const row = rawRow as Record<string, unknown>;
      const kind = String(row.kind ?? "");
      if (kind === "conversation") {
        const role = String(row.role ?? row.speaker ?? "message");
        const text = String(row.text ?? "").trim();
        if (!text) continue;
        if (role === "user") {
          if (!firstUserPrompt) firstUserPrompt = text;
          recentUserPrompts.push(text);
        } else if (role === "assistant") {
          lastAssistantReply = text;
        }
        lines.push(`[${role.toUpperCase()}]\n${text.slice(0, 2400)}`);
      } else if (kind === "command" || kind === "tool" || kind === "operation") {
        const title = String(row.title ?? row.command ?? row.toolName ?? kind).trim();
        const detail = String(row.output ?? row.summary ?? row.message ?? "").trim();
        lines.push(`[OP: ${title}]${detail ? ` -> ${detail.slice(0, 400)}` : ""}`);
      }
    }

    if (!lastAssistantReply) {
      try {
        const out = await this.bb.sdk.threads.output({ threadId });
        const text = (out as unknown as { text?: string }).text?.trim();
        if (text) {
          lastAssistantReply = text;
          lines.push(`[ASSISTANT LATEST OUTPUT]\n${text.slice(0, 3000)}`);
        }
      } catch {
        // Optional output read
      }
    }

    if (lines.length === 0 && recentUserPrompts.length > 0) {
      for (const p of recentUserPrompts.slice(-8)) {
        lines.push(`[USER]\n${p}`);
      }
      if (lastAssistantReply) {
        lines.push(`[ASSISTANT]\n${lastAssistantReply}`);
      }
    }

    const joined = lines.join("\n\n");
    const capped = joined.length > 26_000 ? joined.slice(-26_000) : joined;

    return {
      transcript: capped,
      firstUserPrompt,
      recentUserPrompts: recentUserPrompts.slice(-6),
      lastAssistantReply,
    };
  }

  async getThreadHandoffView(threadId: string): Promise<ThreadHandoffView> {
    const [loc, usage, lastCompactMs, meta] = await Promise.all([
      this.repo.resolveLocation(threadId),
      this.readUsage(threadId),
      this.bb.storage.kv.get<number>(`${LAST_COMPACT_KV_PREFIX}${threadId}`),
      this.bb.storage.kv.get<SummaryMeta>(`${LAST_SUMMARY_META_KV_PREFIX}${threadId}`),
    ]);

    if (!loc) {
      return {
        threadId,
        workspacePath: null,
        handoffPath: null,
        exists: false,
        revision: 0,
        updatedAt: null,
        ownerPinned: "",
        currentState: "",
        historyMarkdown: "",
        fullMarkdown: "",
        usagePercent: usage.percent,
        usedTokens: usage.usedTokens,
        modelContextWindow: usage.modelContextWindow,
        thresholdPercent: this.cachedSettings.thresholdPercent,
        autoCompactEnabled: this.cachedSettings.autoCompactEnabled,
        lastCompactAt:
          typeof lastCompactMs === "number" ? new Date(lastCompactMs).toISOString() : null,
        lastSummarySource: meta?.source ?? null,
        lastSummaryLatencyMs: meta?.latencyMs ?? null,
      };
    }

    const file = await this.repo.readHandoff(loc);
    return {
      threadId,
      workspacePath: loc.workspacePath,
      handoffPath: loc.handoffPath,
      exists: file.exists,
      revision: file.parsed.revision,
      updatedAt: file.parsed.updatedAt,
      ownerPinned: file.parsed.ownerPinned,
      currentState: file.parsed.currentState,
      historyMarkdown: file.parsed.historyEntries,
      fullMarkdown: file.markdown,
      usagePercent: usage.percent,
      usedTokens: usage.usedTokens,
      modelContextWindow: usage.modelContextWindow,
      thresholdPercent: this.cachedSettings.thresholdPercent,
      autoCompactEnabled: this.cachedSettings.autoCompactEnabled,
      lastCompactAt:
        typeof lastCompactMs === "number" ? new Date(lastCompactMs).toISOString() : null,
      lastSummarySource: meta?.source ?? null,
      lastSummaryLatencyMs: meta?.latencyMs ?? null,
    };
  }

  async saveOwnerNotes(threadId: string, ownerPinned: string): Promise<ActionResult> {
    const loc = await this.repo.resolveLocation(threadId);
    if (!loc) {
      return { ok: false, message: "Thread has no writable workspace directory." };
    }
    const current = await this.repo.readHandoff(loc);
    const updatedMarkdown = updateOwnerPinnedSection(
      current.exists ? current.markdown : null,
      threadId,
      ownerPinned,
      loc.threadTitle,
    );
    await this.repo.writeHandoff(loc, updatedMarkdown);
    return {
      ok: true,
      message: "Owner-pinned notes saved.",
      handoff: await this.getThreadHandoffView(threadId),
    };
  }

  async saveHandoffMarkdown(threadId: string, markdown: string): Promise<ActionResult> {
    const loc = await this.repo.resolveLocation(threadId);
    if (!loc) {
      return { ok: false, message: "Thread has no writable workspace directory." };
    }
    const current = await this.repo.readHandoff(loc);
    // Guarantee owner-pinned section is never accidentally deleted if user omitted markers
    const incomingParsed = parseHandoffDocument(markdown, threadId);
    let toWrite = markdown;
    if (!markdown.includes("<!-- owner-pinned:start -->") && current.parsed.ownerPinned) {
      toWrite = updateOwnerPinnedSection(
        markdown,
        threadId,
        current.parsed.ownerPinned,
        loc.threadTitle,
      );
    } else if (incomingParsed.revision === 0 && current.parsed.revision > 0) {
      toWrite = markdown;
    }
    await this.repo.writeHandoff(loc, toWrite);
    return {
      ok: true,
      message: `summary_${threadId}.md saved.`,
      handoff: await this.getThreadHandoffView(threadId),
    };
  }

  async refreshHandoffSummary(threadId: string): Promise<ActionResult> {
    const existingInFlight = this.inFlightSummaries.get(threadId);
    if (existingInFlight) return existingInFlight;

    const job = this.doRefreshHandoffSummary(threadId).finally(() => {
      this.inFlightSummaries.delete(threadId);
    });
    this.inFlightSummaries.set(threadId, job);
    return job;
  }

  private async doRefreshHandoffSummary(threadId: string): Promise<ActionResult> {
    const loc = await this.repo.resolveLocation(threadId);
    if (!loc) {
      return { ok: false, message: "Thread has no workspace directory for handoff.md." };
    }

    const [current, usage, resolvedKey] = await Promise.all([
      this.repo.readHandoff(loc),
      this.readUsage(threadId),
      this.resolveOpenRouterKey(),
    ]);

    const digest = await this.extractTranscriptDigest(threadId, usage.rows);
    const nextRevision = current.parsed.revision + 1;

    let newCurrentState = "";
    let newMilestone = "";
    let summarySource = "fallback-deterministic";
    let latencyMs = 0;

    if (
      this.cachedSettings.summaryBackend !== "disabled" &&
      (resolvedKey.key || this.cachedSettings.summaryBackend === "custom")
    ) {
      const userPrompt = buildSummarizerUserPrompt({
        threadId,
        threadTitle: loc.threadTitle,
        workspacePath: loc.workspacePath,
        nextRevision,
        ownerPinned: current.parsed.ownerPinned,
        previousCurrentState: current.parsed.currentState,
        previousHistory: current.parsed.historyEntries,
        recentTranscript: digest.transcript,
      });

      const llmRes = await generateSummaryViaOpenRouter(
        userPrompt,
        {
          apiKey: resolvedKey.key ?? "",
          backend: this.cachedSettings.summaryBackend,
          baseUrl: this.cachedSettings.summaryBaseUrl,
          model: this.cachedSettings.openRouterModel,
          providerOrder: this.cachedSettings.openRouterProvider
            ? this.cachedSettings.openRouterProvider.split(",").map((s) => s.trim())
            : [],
          systemPrompt: this.cachedSettings.systemPrompt,
        },
        this.fetchImpl,
      );

      latencyMs = llmRes.latencyMs;
      if (llmRes.ok) {
        newCurrentState = llmRes.currentState;
        newMilestone = llmRes.milestone;
        summarySource = `${llmRes.provider ?? "OpenRouter"}/${llmRes.model ?? this.cachedSettings.openRouterModel}`;
      } else {
        this.bb.log.warn(
          `arc: OpenRouter summary fallback on ${threadId}: ${llmRes.reason}`,
        );
      }
    }

    if (!newCurrentState) {
      const fallback = buildDeterministicFallbackUpdate({
        threadTitle: loc.threadTitle,
        previousCurrentState: current.parsed.currentState,
        firstUserPrompt: digest.firstUserPrompt,
        recentUserPrompts: digest.recentUserPrompts,
        lastAssistantReply: digest.lastAssistantReply,
      });
      newCurrentState = fallback.currentState;
      newMilestone = fallback.milestone;
    }

    const merged = mergeRollingHandoff({
      previousMarkdown: current.exists ? current.markdown : null,
      threadId,
      threadTitle: loc.threadTitle,
      newCurrentState,
      newMilestoneBullets: newMilestone,
    });

    await this.repo.writeHandoff(
      loc,
      merged.markdown,
      current.exists
        ? {
            previousMarkdown: current.markdown,
            previousRevision: merged.previousRevision,
          }
        : undefined,
    );

    await this.bb.storage.kv.set(`${LAST_SUMMARY_META_KV_PREFIX}${threadId}`, {
      updatedAtMs: Date.now(),
      source: summarySource,
      latencyMs,
    } satisfies SummaryMeta);

    return {
      ok: true,
      message: `Updated summary_${threadId}.md (stage #${merged.document.revision}, ${summarySource}${latencyMs ? `, ${latencyMs}ms` : ""})`,
      handoff: await this.getThreadHandoffView(threadId),
    };
  }

  private async canFallbackToAgentSlashCompact(threadId: string): Promise<boolean> {
    try {
      const headFn = (
        this.bb.sdk.threads as unknown as {
          experimental_headState?: (args: { threadId: string }) => Promise<{
            providerCommands?: Array<{ name?: string }> | null;
          }>;
        }
      ).experimental_headState;
      if (typeof headFn === "function") {
        const head = await headFn({ threadId });
        if (
          Array.isArray(head?.providerCommands) &&
          head.providerCommands.some((cmd) => cmd?.name === "compact")
        ) {
          return true;
        }
      }
    } catch {
      // Fall back to providerId inspection
    }
    try {
      const thread = (await this.bb.sdk.threads.get({ threadId })) as unknown as {
        providerId?: string;
      };
      const pid = String(thread?.providerId ?? "");
      return /antigravity|agy|devin/i.test(pid);
    } catch {
      return false;
    }
  }

  async compactWithHandoffNow(threadId: string, trigger = "manual"): Promise<ActionResult> {
    if (this.inFlightCompactions.has(threadId)) {
      return { ok: false, message: "Compaction is already running for this thread." };
    }

    this.inFlightCompactions.add(threadId);
    try {
      const summaryRes = await this.refreshHandoffSummary(threadId);
      if (this.cachedSettings.compactionEngine === "arc_clear") {
        const clearFn = (
          this.bb.sdk.threads as unknown as {
            clearContext?: (args: { threadId: string }) => Promise<unknown>;
          }
        ).clearContext;
        if (typeof clearFn === "function") {
          const [loc, usage, jevResolved] = await Promise.all([
            this.repo.resolveLocation(threadId),
            this.readUsage(threadId),
            this.resolveJevKey(),
          ]);
          if (loc && jevResolved.key) {
            const ops: TimelineToolOperation[] = [];
            let opIdx = 0;
            for (const rawRow of usage.rows) {
              if (!rawRow || typeof rawRow !== "object") continue;
              const row = rawRow as Record<string, unknown>;
              const kind = String(row.kind ?? "");
              if (kind === "command" || kind === "tool" || kind === "operation") {
                opIdx += 1;
                const title = String(row.title ?? row.command ?? row.toolName ?? kind).trim();
                const output = String(row.output ?? row.summary ?? row.message ?? "").trim();
                if (title || output) {
                  ops.push({ id: `op_${opIdx}`, title, output });
                }
              }
            }
            if (ops.length > 0) {
              const pruned = await pruneTimelineOperationsWithJev(
                ops,
                summaryRes.handoff?.currentState || loc.threadTitle || "",
                {
                  apiKey: jevResolved.key,
                  baseUrl: this.cachedSettings.jevBaseUrl,
                  model: this.cachedSettings.jevModel,
                },
                this.fetchImpl,
              );
              if (pruned.keptMarkdown) {
                const jevPath = joinRemote(
                  loc.workspacePath,
                  ".bb/chats",
                  threadId,
                  `notes/jev_${threadId}.md`,
                );
                await this.bb.sdk.files.write({
                  hostId: loc.hostId,
                  rootPath: loc.workspacePath,
                  path: jevPath,
                  content: `# Jev Preserved Operations · \`${threadId}\`\n\n${pruned.keptMarkdown}\n`,
                  createParents: true,
                });
                await this.bb.storage.kv.set(
                  `${PENDING_ARC_CLEAR_JEV_KV_PREFIX}${threadId}`,
                  pruned.keptMarkdown,
                );
              }
            }
          }
          await this.bb.storage.kv.set(
            `${PENDING_SLASH_COMPACT_KV_PREFIX}${threadId}`,
            Date.now(),
          );
          await clearFn({ threadId });
          await this.bb.storage.kv.set(`${LAST_COMPACT_KV_PREFIX}${threadId}`, Date.now());
          await this.checkAndDeliverPostCompactNotice(threadId);
          return {
            ok: true,
            message: `${summaryRes.message} -> ARC full compaction (clearContext + reload) completed.`,
            handoff: await this.getThreadHandoffView(threadId),
          };
        }
      }

      let usedSlashFallback = false;
      try {
        await this.bb.sdk.threads.compact({ threadId });
      } catch (error) {
        if (isUnsupportedCompactionError(error)) {
          const sendFn = (
            this.bb.sdk.threads as unknown as {
              send?: (args: {
                threadId: string;
                input: Array<{
                  type: "text";
                  text: string;
                  visibility?: "agent-only";
                  mentions: never[];
                }>;
              }) => Promise<unknown>;
            }
          ).send;

          if (
            typeof sendFn === "function" &&
            (await this.canFallbackToAgentSlashCompact(threadId))
          ) {
            await this.bb.storage.kv.set(
              `${PENDING_SLASH_COMPACT_KV_PREFIX}${threadId}`,
              Date.now(),
            );
            await sendFn({
              threadId,
              input: [
                {
                  type: "text",
                  text: "/compact",
                  visibility: "agent-only",
                  mentions: [],
                },
              ],
            });
            usedSlashFallback = true;
          } else {
            await this.bb.storage.kv.set(
              `${UNSUPPORTED_COMPACT_KV_PREFIX}${threadId}`,
              Date.now(),
            );
            return {
              ok: false,
              message: `Summary updated, but provider does not support manual compaction.`,
              handoff: summaryRes.handoff,
            };
          }
        } else {
          return {
            ok: false,
            message: `Summary updated, compaction failed: ${error instanceof Error ? error.message : String(error)}`,
            handoff: summaryRes.handoff,
          };
        }
      }

      await this.bb.storage.kv.set(`${LAST_COMPACT_KV_PREFIX}${threadId}`, Date.now());
      this.bb.log.info(
        `arc: compacted ${threadId} (${trigger}${usedSlashFallback ? ", slash-fallback" : ""}).`,
      );
      return {
        ok: true,
        message: `${summaryRes.message} -> ${usedSlashFallback ? "ACP /compact fallback" : "Jev compaction"} triggered.`,
        handoff: await this.getThreadHandoffView(threadId),
      };
    } finally {
      this.inFlightCompactions.delete(threadId);
    }
  }

  async handleThreadSettled(threadId: string, trigger: "idle" | "failed"): Promise<string> {
    // First check if a compaction event just finished on this thread!
    await this.checkAndDeliverPostCompactNotice(threadId);

    if (!this.cachedSettings.autoCompactEnabled) {
      return "skipped: auto-compact disabled";
    }
    if (this.inFlightCompactions.has(threadId)) {
      return "skipped: compaction in progress";
    }

    const loc = await this.repo.resolveLocation(threadId);
    if (loc?.isHidden && this.cachedSettings.skipHiddenThreads) {
      return "skipped: hidden worker thread";
    }

    const cooldownMs = this.cachedSettings.cooldownMinutes * 60_000;
    const unsupportedAt = await this.bb.storage.kv.get<number>(
      `${UNSUPPORTED_COMPACT_KV_PREFIX}${threadId}`,
    );
    if (typeof unsupportedAt === "number" && Date.now() - unsupportedAt < cooldownMs) {
      return "skipped: provider does not support compaction";
    }

    const lastCompact = await this.bb.storage.kv.get<number>(
      `${LAST_COMPACT_KV_PREFIX}${threadId}`,
    );
    if (typeof lastCompact === "number" && Date.now() - lastCompact < cooldownMs) {
      return "skipped: cooldown active";
    }

    const usage = await this.readUsage(threadId);
    if (usage.percent === null) return "skipped: usage unavailable";
    if (usage.percent < this.cachedSettings.thresholdPercent) {
      return `ok: ${usage.percent.toFixed(1)}% < ${this.cachedSettings.thresholdPercent}%`;
    }

    const res = await this.compactWithHandoffNow(threadId, `auto-${trigger}`);
    return res.message;
  }

  async checkAndDeliverPostCompactNotice(threadId: string): Promise<boolean> {
    if (!this.cachedSettings.postCompactInjectEnabled) return false;

    let latestCompactSeq: number | null = null;
    try {
      const eventsRes = await this.bb.sdk.threads.events.list({
        threadId,
        types: ["thread/compacted", "thread/context/cleared"],
        order: "desc",
        limit: "3",
      });
      const items = Array.isArray(eventsRes)
        ? (eventsRes as Array<{ seq?: number; sequence?: number }>)
        : ((eventsRes as unknown as { events?: Array<{ seq?: number; sequence?: number }> })
            .events ?? []);
      for (const ev of items) {
        const seq =
          typeof ev.seq === "number"
            ? ev.seq
            : typeof ev.sequence === "number"
              ? ev.sequence
              : null;
        if (seq !== null) {
          latestCompactSeq =
            latestCompactSeq === null ? seq : Math.max(latestCompactSeq, seq);
        }
      }
    } catch {
      // Ignore event list error and still check pending slash-compact fallback below
    }

    let triggeredBySlashFallback = false;
    if (latestCompactSeq === null) {
      const pendingSlashAt = await this.bb.storage.kv.get<number>(
        `${PENDING_SLASH_COMPACT_KV_PREFIX}${threadId}`,
      );
      if (typeof pendingSlashAt === "number" && Date.now() - pendingSlashAt < 5 * 60_000) {
        await this.bb.storage.kv.delete(`${PENDING_SLASH_COMPACT_KV_PREFIX}${threadId}`);
        triggeredBySlashFallback = true;
      } else {
        return false;
      }
    }

    if (!triggeredBySlashFallback && latestCompactSeq !== null) {
      const alreadyHandled = await this.bb.storage.kv.get<number>(
        `${HANDLED_COMPACT_SEQ_KV_PREFIX}${threadId}`,
      );
      if (typeof alreadyHandled === "number" && alreadyHandled >= latestCompactSeq) {
        return false;
      }

      // Mark handled immediately to prevent duplicate firing on concurrent events
      await this.bb.storage.kv.set(
        `${HANDLED_COMPACT_SEQ_KV_PREFIX}${threadId}`,
        latestCompactSeq,
      );
    } else {
      await this.bb.storage.kv.delete(`${PENDING_SLASH_COMPACT_KV_PREFIX}${threadId}`);
    }

    const loc = await this.repo.resolveLocation(threadId);
    if (!loc) return false;
    if (loc.isHidden && this.cachedSettings.skipHiddenThreads) return false;

    // If compaction happened externally (e.g. user typed `/compact` manually or Claude Code
    // auto-compacted internally at 60%), refresh handoff.md right now if older than 45s!
    const meta = await this.bb.storage.kv.get<SummaryMeta>(
      `${LAST_SUMMARY_META_KV_PREFIX}${threadId}`,
    );
    const isFresh = typeof meta?.updatedAtMs === "number" && Date.now() - meta.updatedAtMs < 45_000;
    if (!isFresh) {
      await this.refreshHandoffSummary(threadId);
    }

    const file = await this.repo.readHandoff(loc);
    if (!file.exists || !file.markdown.trim()) return false;

    const pendingJevOps = await this.bb.storage.kv.get<string>(
      `${PENDING_ARC_CLEAR_JEV_KV_PREFIX}${threadId}`,
    );
    if (pendingJevOps) {
      await this.bb.storage.kv.delete(`${PENDING_ARC_CLEAR_JEV_KV_PREFIX}${threadId}`);
    }

    const baseNoticeText = buildPostCompactSystemNotice({
      threadId,
      handoffPath: loc.handoffPath,
      workspaceAgentsPath: loc.workspaceAgentsPath,
      globalAgentsPath: loc.globalAgentsPath,
      globalAdhdSkillPath: loc.globalAdhdSkillPath,
      handoffMarkdown: file.markdown,
      revision: file.parsed.revision,
    });
    const noticeText = pendingJevOps
      ? `${baseNoticeText}\n\n## Jev Preserved Tool Operations\n${pendingJevOps}`
      : baseNoticeText;

    const vkNoticeFn = (
      this.bb.sdk.threads as unknown as {
        experimental_vkSystemNotice?: (args: {
          threadId: string;
          text: string;
          label?: string;
          mode?: "queue" | "steer";
        }) => Promise<boolean>;
      }
    ).experimental_vkSystemNotice;

    const sendFn = (
      this.bb.sdk.threads as unknown as {
        send?: (args: {
          threadId: string;
          input: Array<{
            type: "text";
            text: string;
            visibility?: "agent-only";
            mentions: never[];
          }>;
        }) => Promise<unknown>;
      }
    ).send;

    if (this.cachedSettings.injectMode === "immediate") {
      if (typeof vkNoticeFn === "function") {
        try {
          await vkNoticeFn({
            threadId,
            text: noticeText,
            label: `ARC · Stage #${file.parsed.revision} + AGENTS.md`,
            mode: "queue",
          });
          await this.bb.storage.kv.set(`${LAST_COMPACT_KV_PREFIX}${threadId}`, Date.now());
          return true;
        } catch (error) {
          this.bb.log.warn(
            `arc: vkSystemNotice failed for ${threadId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      } else if (typeof sendFn === "function") {
        try {
          await sendFn({
            threadId,
            input: [
              {
                type: "text",
                text: noticeText,
                visibility: "agent-only",
                mentions: [],
              },
            ],
          });
          await this.bb.storage.kv.set(`${LAST_COMPACT_KV_PREFIX}${threadId}`, Date.now());
          return true;
        } catch (error) {
          this.bb.log.warn(
            `arc: fallback send failed for ${threadId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    // Passive fallback: stash for next turn / vkSystemNotice on next dispatch
    await this.bb.storage.kv.set(`${PENDING_NEXT_TURN_NOTICE_KV_PREFIX}${threadId}`, {
      text: noticeText,
      revision: file.parsed.revision,
    });
    return true;
  }

  async flushPendingNextTurnNotice(threadId: string): Promise<void> {
    const pending = await this.bb.storage.kv.get<{ text: string; revision: number }>(
      `${PENDING_NEXT_TURN_NOTICE_KV_PREFIX}${threadId}`,
    );
    if (!pending?.text) return;
    await this.bb.storage.kv.delete(`${PENDING_NEXT_TURN_NOTICE_KV_PREFIX}${threadId}`);

    const vkNoticeFn = (
      this.bb.sdk.threads as unknown as {
        experimental_vkSystemNotice?: (args: {
          threadId: string;
          text: string;
          label?: string;
          mode?: "queue" | "steer";
        }) => Promise<boolean>;
      }
    ).experimental_vkSystemNotice;

    if (typeof vkNoticeFn === "function") {
      try {
        await vkNoticeFn({
          threadId,
          text: pending.text,
          label: `ARC · Stage #${pending.revision} + AGENTS.md`,
          mode: "steer",
        });
      } catch {
        // Non-fatal
      }
    }
  }
}
