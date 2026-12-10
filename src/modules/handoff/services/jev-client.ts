export const DEFAULT_JEV_BASE_URL = "https://api.typesafe.ai/v1/systemone";
export const DEFAULT_JEV_MODEL = "jev-latest";

const JEV_STATE_CONTEXT =
  "A coding assistant conversation is being compacted to free context. Each question asks whether one tool call or its full output still needs to stay in the history verbatim.";

export interface JevApiConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
}

export interface TimelineToolOperation {
  id: string;
  title: string;
  output: string;
}

export async function probeJevApi(
  config: JevApiConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  model: string;
  latencyMs: number;
  message: string;
}> {
  const startedAt = Date.now();
  const url = (config.baseUrl?.trim() || DEFAULT_JEV_BASE_URL).replace(/\/+$/, "");
  const model = config.model?.trim() || DEFAULT_JEV_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 12_000);

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        state: {
          context: JEV_STATE_CONTEXT,
          goal: "Verify Jev API connectivity",
          history: [
            { role: "user", text: "Run connectivity check" },
            {
              role: "assistant",
              tool_calls: [{ id: "probe_1", tool: "bash", input: "echo ok", result: "ok (2 chars)" }],
            },
          ],
        },
        questions: {
          call_probe_1: {
            type: "noul",
            instructions: "Tool call probe_1 (bash) should stay in the history",
          },
        },
      }),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    const text = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        model,
        latencyMs,
        message: `Jev HTTP ${response.status}: ${text.slice(0, 160)}`,
      };
    }

    const parsed = JSON.parse(text) as {
      answers?: Record<string, { noul?: number }>;
    };
    const score = parsed?.answers?.call_probe_1?.noul;
    if (typeof score !== "number" || !Number.isFinite(score)) {
      return {
        ok: false,
        model,
        latencyMs,
        message: "Jev returned unexpected JSON (missing answers.call_probe_1.noul)",
      };
    }

    return {
      ok: true,
      model,
      latencyMs,
      message: `OK (${model} · noul=${score.toFixed(2)} · ${latencyMs} ms)`,
    };
  } catch (error) {
    return {
      ok: false,
      model,
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function pruneTimelineOperationsWithJev(
  operations: TimelineToolOperation[],
  goal: string,
  config: JevApiConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  keptMarkdown: string;
  keptCount: number;
  totalCount: number;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const candidates = operations.slice(-24);
  if (candidates.length === 0 || !config.apiKey.trim()) {
    return { keptMarkdown: "", keptCount: 0, totalCount: candidates.length, latencyMs: 0 };
  }

  const url = (config.baseUrl?.trim() || DEFAULT_JEV_BASE_URL).replace(/\/+$/, "");
  const model = config.model?.trim() || DEFAULT_JEV_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 10_000);

  try {
    const questions: Record<string, { type: "noul"; instructions: string }> = {};
    for (const op of candidates) {
      questions[`keep_${op.id}`] = {
        type: "noul",
        instructions: `Operation ${op.id} (${op.title.slice(0, 120)}, ${op.output.length} chars) and its output still matter verbatim for continuing the task`,
      };
    }

    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        state: {
          context: JEV_STATE_CONTEXT,
          goal: goal.slice(0, 1200),
          history: candidates.map((op) => ({
            id: op.id,
            op: op.title.slice(0, 240),
            preview: op.output.slice(0, 320),
          })),
        },
        questions,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        keptMarkdown: "",
        keptCount: 0,
        totalCount: candidates.length,
        latencyMs: Date.now() - startedAt,
      };
    }

    const parsed = (await response.json()) as {
      answers?: Record<string, { noul?: number }>;
    };
    const kept: TimelineToolOperation[] = [];
    for (const op of candidates) {
      const score = parsed?.answers?.[`keep_${op.id}`]?.noul;
      if (typeof score === "number" && score >= 0.5) {
        kept.push(op);
      }
    }

    const lines = kept.map(
      (op) => `### \`${op.title.slice(0, 160)}\`\n\`\`\`\n${op.output.slice(0, 1800)}\n\`\`\``,
    );
    return {
      keptMarkdown: lines.join("\n\n"),
      keptCount: kept.length,
      totalCount: candidates.length,
      latencyMs: Date.now() - startedAt,
    };
  } catch {
    return {
      keptMarkdown: "",
      keptCount: 0,
      totalCount: candidates.length,
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}
