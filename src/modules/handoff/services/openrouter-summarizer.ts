import { parseSummarizerModelOutput } from "../models/handoff-document.js";

export interface OpenRouterSummarizerConfig {
  apiKey: string;
  model: string;
  providerOrder: string[];
  systemPrompt: string;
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

export async function generateSummaryViaOpenRouter(
  userPrompt: string,
  config: OpenRouterSummarizerConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<OpenRouterSummaryResult> {
  const startedAt = Date.now();
  const baseUrl = (config.baseUrl ?? "https://openrouter.ai/api/v1").replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 30_000);

  try {
    const payload: Record<string, unknown> = {
      model: config.model.trim(),
      reasoning: { enabled: false },
      temperature: 0.2,
      max_tokens: 2200,
      messages: [
        { role: "system", content: config.systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };

    const providers = config.providerOrder.map((p) => p.trim()).filter(Boolean);
    if (providers.length > 0) {
      payload.provider = {
        order: providers,
        allow_fallbacks: true,
      };
    }

    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey.trim()}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://getbb.app",
        "X-Title": "BB Context Handoff",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return {
        ok: false,
        reason: `OpenRouter HTTP ${response.status}`,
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
        reason: "OpenRouter returned empty or unparseable handoff blocks",
        latencyMs,
      };
    }

    return {
      ok: true,
      currentState: parsed.currentState,
      milestone: parsed.milestone,
      provider: typeof json.provider === "string" ? json.provider : null,
      model: typeof json.model === "string" ? json.model : null,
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
  config: Pick<OpenRouterSummarizerConfig, "apiKey" | "model" | "providerOrder" | "baseUrl">,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  provider: string | null;
  model: string | null;
  latencyMs: number;
  message: string;
}> {
  const res = await generateSummaryViaOpenRouter(
    "Сформируй тестовый ответ:\n<current_state>\n### Цель треда\n- Проверка связи\n</current_state>\n<milestone>\n- Связь с моделью успешно проверена.\n</milestone>",
    {
      ...config,
      systemPrompt:
        "Верни строго два XML-блока <current_state>...</current_state> и <milestone>...</milestone> на русском языке.",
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
    message: `OK (${res.provider ?? "OpenRouter"} · ${res.model ?? config.model} · ${res.latencyMs} ms)`,
  };
}
