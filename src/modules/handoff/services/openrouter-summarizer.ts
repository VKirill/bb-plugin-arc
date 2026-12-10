import type { SummaryBackend } from "../../../../contract.js";
import { parseSummarizerModelOutput } from "../models/handoff-document.js";

export const SUMMARY_BACKEND_DEFAULT_URLS: Record<
  Exclude<SummaryBackend, "disabled">,
  string
> = {
  openrouter: "https://openrouter.ai/api/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openai: "https://api.openai.com/v1",
  custom: "http://127.0.0.1:11434/v1",
};

export interface OpenRouterSummarizerConfig {
  apiKey: string;
  model: string;
  providerOrder: string[];
  systemPrompt: string;
  backend?: SummaryBackend;
  timeoutMs?: number;
  baseUrl?: string;
}

export interface OpenRouterSummaryOutcome {
  ok: true;
  currentState: string;
  milestone: string;
  provider: string | null;
  model: string | null;
  latencyMs: number;
}

export interface OpenRouterSummaryFailure {
  ok: false;
  reason: string;
  latencyMs: number;
}

export type OpenRouterSummaryResult = OpenRouterSummaryOutcome | OpenRouterSummaryFailure;

function resolveEffectiveBaseUrl(backend?: SummaryBackend, baseUrl?: string): string {
  const cleaned = (baseUrl ?? "").trim().replace(/\/+$/, "");
  if (cleaned) return cleaned;
  if (backend && backend !== "disabled") {
    return SUMMARY_BACKEND_DEFAULT_URLS[backend];
  }
  return SUMMARY_BACKEND_DEFAULT_URLS.openrouter;
}

export async function generateSummaryViaOpenRouter(
  userPrompt: string,
  config: OpenRouterSummarizerConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<OpenRouterSummaryResult> {
  const startedAt = Date.now();
  const baseUrl = resolveEffectiveBaseUrl(config.backend, config.baseUrl);
  const isOpenRouter =
    config.backend === "openrouter" ||
    (!config.backend && baseUrl.includes("openrouter.ai")) ||
    baseUrl.includes("openrouter.ai");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 30_000);

  try {
    const payload: Record<string, unknown> = {
      model: config.model.trim(),
      temperature: 0.2,
      max_tokens: 2200,
      messages: [
        { role: "system", content: config.systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };

    if (isOpenRouter) {
      payload.reasoning = { enabled: false };
      const providers = config.providerOrder.map((p) => p.trim()).filter(Boolean);
      if (providers.length > 0) {
        payload.provider = {
          order: providers,
          allow_fallbacks: true,
        };
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (config.apiKey.trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }
    if (isOpenRouter) {
      headers["HTTP-Referer"] = "https://getbb.app";
      headers["X-Title"] = "BB ARC";
    }

    const endpoint = baseUrl.endsWith("/chat/completions")
      ? baseUrl
      : `${baseUrl}/chat/completions`;

    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      const errText = (await response.text().catch(() => "")).slice(0, 180);
      return {
        ok: false,
        reason: `LLM HTTP ${response.status}${errText ? `: ${errText}` : ""}`,
        latencyMs,
      };
    }

    const json = (await response.json()) as {
      provider?: string;
      model?: string;
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const rawContent = json.choices?.[0]?.message?.content ?? "";
    const parsed = parseSummarizerModelOutput(rawContent);
    if (!parsed) {
      return {
        ok: false,
        reason: "Endpoint returned empty or unparseable <current_state> blocks",
        latencyMs,
      };
    }

    const fallbackProviderLabel =
      config.backend === "gemini"
        ? "Gemini"
        : config.backend === "openai"
          ? "OpenAI"
          : config.backend === "custom"
            ? "Custom"
            : "OpenRouter";

    return {
      ok: true,
      currentState: parsed.currentState,
      milestone: parsed.milestone,
      provider: typeof json.provider === "string" ? json.provider : fallbackProviderLabel,
      model: typeof json.model === "string" ? json.model : config.model.trim(),
      latencyMs,
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeOpenRouterModel(
  config: Pick<
    OpenRouterSummarizerConfig,
    "apiKey" | "model" | "providerOrder" | "baseUrl" | "backend"
  >,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  provider: string | null;
  model: string | null;
  latencyMs: number;
  message: string;
}> {
  const res = await generateSummaryViaOpenRouter(
    "Return a connectivity test block:\n<current_state>\n### Goal\n- Connectivity probe\n</current_state>\n<milestone>\n- Verified endpoint.\n</milestone>",
    {
      ...config,
      systemPrompt:
        "Return strictly two XML blocks <current_state>...</current_state> and <milestone>...</milestone> in concise English.",
      timeoutMs: 15_000,
    },
    fetchImpl,
  );
  if (!res.ok) {
    return {
      ok: false,
      provider: null,
      model: null,
      latencyMs: res.latencyMs,
      message: res.reason,
    };
  }
  return {
    ok: true,
    provider: res.provider,
    model: res.model,
    latencyMs: res.latencyMs,
    message: `OK (${res.provider ?? "LLM"} · ${res.model ?? config.model} · ${res.latencyMs} ms)`,
  };
}
