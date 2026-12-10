import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const INJECT_MODES = ["immediate", "next_turn"] as const;
export type InjectMode = (typeof INJECT_MODES)[number];

export const COMPACTION_ENGINES = ["jev_cli", "native_cli", "arc_clear"] as const;
export type CompactionEngine = (typeof COMPACTION_ENGINES)[number];

export const SUMMARY_BACKENDS = [
  "openrouter",
  "gemini",
  "openai",
  "custom",
  "disabled",
] as const;
export type SummaryBackend = (typeof SUMMARY_BACKENDS)[number];

export const handoffSettingsViewSchema = z.object({
  autoCompactEnabled: z.boolean(),
  thresholdPercent: z.number().int().min(50).max(95),
  cooldownMinutes: z.number().int().min(1).max(120),
  postCompactInjectEnabled: z.boolean(),
  injectMode: z.enum(INJECT_MODES),
  skipHiddenThreads: z.boolean(),
  // Compaction system & Jev settings
  compactionEngine: z.enum(COMPACTION_ENGINES),
  jevBaseUrl: z.string(),
  jevModel: z.string(),
  jevKeyCatalog: z.string(),
  hasManualJevKey: z.boolean(),
  hasResolvedJevKey: z.boolean(),
  jevKeySource: z.enum(["catalog", "manual", "env", "none"]),
  syncJevKeyToHosts: z.boolean(),
  // Summary LLM backend & URL settings
  summaryBackend: z.enum(SUMMARY_BACKENDS),
  summaryBaseUrl: z.string(),
  openRouterModel: z.string(),
  openRouterProvider: z.string(),
  openRouterKeyCatalog: z.string(),
  hasManualKey: z.boolean(),
  hasResolvedKey: z.boolean(),
  keySource: z.enum(["catalog", "manual", "env", "none"]),
  envCatalogAvailable: z.boolean(),
  envCatalogVariables: z.array(z.string()),
  systemPrompt: z.string(),
  defaultSystemPrompt: z.string(),
});

export type HandoffSettingsView = z.infer<typeof handoffSettingsViewSchema>;

export const saveSettingsInputSchema = z.object({
  autoCompactEnabled: z.boolean().optional(),
  thresholdPercent: z.number().int().min(50).max(95).optional(),
  cooldownMinutes: z.number().int().min(1).max(120).optional(),
  postCompactInjectEnabled: z.boolean().optional(),
  injectMode: z.enum(INJECT_MODES).optional(),
  skipHiddenThreads: z.boolean().optional(),
  compactionEngine: z.enum(COMPACTION_ENGINES).optional(),
  jevBaseUrl: z.string().max(400).optional(),
  jevModel: z.string().max(120).optional(),
  jevKeyCatalog: z.string().max(200).optional(),
  manualJevApiKey: z.string().max(500).nullable().optional(),
  syncJevKeyToHosts: z.boolean().optional(),
  summaryBackend: z.enum(SUMMARY_BACKENDS).optional(),
  summaryBaseUrl: z.string().max(400).optional(),
  openRouterModel: z.string().min(1).max(200).optional(),
  openRouterProvider: z.string().max(200).optional(),
  openRouterKeyCatalog: z.string().max(200).optional(),
  manualApiKey: z.string().max(500).nullable().optional(),
  systemPrompt: z.string().max(20_000).optional(),
});

export type SaveSettingsInput = z.infer<typeof saveSettingsInputSchema>;

export const threadHandoffViewSchema = z.object({
  threadId: z.string(),
  workspacePath: z.string().nullable(),
  handoffPath: z.string().nullable(),
  exists: z.boolean(),
  revision: z.number().int().min(0),
  updatedAt: z.string().nullable(),
  ownerPinned: z.string(),
  currentState: z.string(),
  historyMarkdown: z.string(),
  fullMarkdown: z.string(),
  usagePercent: z.number().nullable(),
  usedTokens: z.number().nullable(),
  modelContextWindow: z.number().nullable(),
  thresholdPercent: z.number(),
  autoCompactEnabled: z.boolean(),
  lastCompactAt: z.string().nullable(),
  lastSummarySource: z.string().nullable(),
  lastSummaryLatencyMs: z.number().nullable(),
});

export type ThreadHandoffView = z.infer<typeof threadHandoffViewSchema>;

export const actionResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  handoff: threadHandoffViewSchema.optional(),
});

export type ActionResult = z.infer<typeof actionResultSchema>;

export const rpcContract = defineRpcContract({
  getSettings: {
    input: z.object({}).strict(),
    output: handoffSettingsViewSchema,
  },
  saveSettings: {
    input: saveSettingsInputSchema,
    output: handoffSettingsViewSchema,
  },
  testModelConnection: {
    input: z.object({}).strict(),
    output: z.object({
      ok: z.boolean(),
      provider: z.string().nullable(),
      model: z.string().nullable(),
      latencyMs: z.number(),
      message: z.string(),
    }),
  },
  testJevConnection: {
    input: z.object({}).strict(),
    output: z.object({
      ok: z.boolean(),
      model: z.string().nullable(),
      latencyMs: z.number(),
      syncedHosts: z.number(),
      message: z.string(),
    }),
  },
  getThreadHandoff: {
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: threadHandoffViewSchema,
  },
  saveOwnerNotes: {
    input: z.object({
      threadId: z.string().min(1),
      ownerPinned: z.string().max(20_000),
    }).strict(),
    output: actionResultSchema,
  },
  saveHandoffMarkdown: {
    input: z.object({
      threadId: z.string().min(1),
      markdown: z.string().max(100_000),
    }).strict(),
    output: actionResultSchema,
  },
  refreshHandoffNow: {
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: actionResultSchema,
  },
  compactWithHandoffNow: {
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: actionResultSchema,
  },
});
