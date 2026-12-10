export const OWNER_PINNED_START = "<!-- owner-pinned:start -->";
export const OWNER_PINNED_END = "<!-- owner-pinned:end -->";
export const CURRENT_STATE_START = "<!-- current-state:start -->";
export const CURRENT_STATE_END = "<!-- current-state:end -->";
export const COMPACT_HISTORY_START = "<!-- compact-history:start -->";
export const COMPACT_HISTORY_END = "<!-- compact-history:end -->";

export interface ParsedHandoffDocument {
  threadId: string;
  revision: number;
  updatedAt: string | null;
  ownerPinned: string;
  currentState: string;
  historyEntries: string;
}

export function isWindowsPath(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
}

/**
 * Joins path segments respecting the target host's separator (POSIX `/` or Windows `\`).
 */
export function joinRemote(base: string, ...parts: string[]): string {
  const win = isWindowsPath(base);
  const sep = win ? "\\" : "/";
  const trimmedBase = base.replace(/[\\/]+$/, "");
  const cleanedParts = parts
    .map((part) => part.replace(/^[\\/]+|[\\/]+$/g, ""))
    .filter((part) => part.length > 0)
    .map((part) => (win ? part.replace(/\//g, "\\") : part.replace(/\\/g, "/")));
  if (cleanedParts.length === 0) return trimmedBase || (win ? base : "/");
  return [trimmedBase, ...cleanedParts].join(sep);
}

function extractBetween(text: string, startMarker: string, endMarker: string): string | null {
  const startIdx = text.indexOf(startMarker);
  if (startIdx === -1) return null;
  const from = startIdx + startMarker.length;
  const endIdx = text.indexOf(endMarker, from);
  if (endIdx === -1) return null;
  return text.slice(from, endIdx).trim();
}

export function parseHandoffDocument(
  markdown: string,
  fallbackThreadId: string,
): ParsedHandoffDocument {
  if (!markdown || !markdown.trim()) {
    return {
      threadId: fallbackThreadId,
      revision: 0,
      updatedAt: null,
      ownerPinned: "",
      currentState: "",
      historyEntries: "",
    };
  }

  const revMatch = /^(?:-\s*)?revision:\s*(\d+)\s*$/im.exec(markdown);
  const updatedMatch = /^(?:-\s*)?updated_at:\s*(.+?)\s*$/im.exec(markdown);
  const threadMatch = /^(?:-\s*)?thread_id:\s*([^\s`]+)\s*$/im.exec(markdown);

  const ownerPinned = extractBetween(markdown, OWNER_PINNED_START, OWNER_PINNED_END) ?? "";
  const currentState = extractBetween(markdown, CURRENT_STATE_START, CURRENT_STATE_END);
  const historyEntries = extractBetween(markdown, COMPACT_HISTORY_START, COMPACT_HISTORY_END) ?? "";

  let resolvedCurrentState = currentState ?? "";
  if (currentState === null) {
    // Graceful import if a user or agent created a free-form handoff.md without markers.
    resolvedCurrentState = markdown.trim();
  }

  const cleanOwner =
    ownerPinned === "_(пусто — добавьте сюда несгораемые заметки или ограничения для этого треда)_"
      ? ""
      : ownerPinned;

  return {
    threadId: threadMatch?.[1]?.replace(/`/g, "") || fallbackThreadId,
    revision: revMatch ? Number.parseInt(revMatch[1]!, 10) || 0 : 0,
    updatedAt: updatedMatch?.[1]?.trim() || null,
    ownerPinned: cleanOwner,
    currentState: resolvedCurrentState,
    historyEntries,
  };
}

export interface SerializeHandoffArgs {
  threadId: string;
  threadTitle?: string | null;
  revision: number;
  updatedAt: string;
  ownerPinned: string;
  currentState: string;
  historyEntries: string;
}

export function serializeHandoffDocument(args: SerializeHandoffArgs): string {
  const ownerContent =
    args.ownerPinned.trim() ||
    "_(пусто — добавьте сюда несгораемые заметки или ограничения для этого треда)_";
  const stateContent =
    args.currentState.trim() || "### Цель треда\n- _(ещё не зафиксирована)_";
  const historyContent =
    args.historyEntries.trim() || "_(этапы появятся при первом обновлении саммери)_";
  const titleSuffix = args.threadTitle?.trim() ? ` — ${args.threadTitle.trim()}` : "";

  return [
    `# Context Handoff · \`${args.threadId}\`${titleSuffix}`,
    ``,
    `- thread_id: ${args.threadId}`,
    `- revision: ${args.revision}`,
    `- updated_at: ${args.updatedAt}`,
    ``,
    `## Закреплено владельцем`,
    OWNER_PINNED_START,
    ownerContent,
    OWNER_PINNED_END,
    ``,
    `## Текущее состояние задачи`,
    CURRENT_STATE_START,
    stateContent,
    CURRENT_STATE_END,
    ``,
    `## Хронология этапов`,
    COMPACT_HISTORY_START,
    historyContent,
    COMPACT_HISTORY_END,
    ``,
  ].join("\n");
}

export interface MergeRollingHandoffArgs {
  previousMarkdown: string | null;
  threadId: string;
  threadTitle?: string | null;
  newCurrentState: string;
  newMilestoneBullets: string;
  nowIso?: string;
}

export interface MergedHandoffResult {
  document: ParsedHandoffDocument;
  markdown: string;
  previousRevision: number;
}

/**
 * Deterministically merges a new compaction update into an existing `handoff.md`:
 * - `ownerPinned` is preserved byte-for-byte from `previousMarkdown`.
 * - `currentState` is updated to `newCurrentState`.
 * - `historyEntries` keeps all prior `### Этап #1..#(N-1)` entries and appends `### Этап #N`.
 */
export function mergeRollingHandoff(args: MergeRollingHandoffArgs): MergedHandoffResult {
  const nowIso = args.nowIso ?? new Date().toISOString();
  const prev = parseHandoffDocument(args.previousMarkdown ?? "", args.threadId);
  const nextRevision = prev.revision + 1;

  const cleanPriorHistory =
    prev.historyEntries === "_(этапы появятся при первом обновлении саммери)_"
      ? ""
      : prev.historyEntries.trim();

  const stamp = nowIso.replace("T", " ").replace(/\.\d+Z$/, " UTC");
  const cleanBullets = args.newMilestoneBullets.trim() || "- Выполнен очередной этап работы перед компактом.";
  const stageBlock = `### Этап #${nextRevision} (${stamp})\n${cleanBullets}`;

  const combinedHistory = cleanPriorHistory
    ? `${cleanPriorHistory}\n\n${stageBlock}`
    : stageBlock;

  const updatedState = args.newCurrentState.trim() || prev.currentState;

  const markdown = serializeHandoffDocument({
    threadId: args.threadId,
    threadTitle: args.threadTitle,
    revision: nextRevision,
    updatedAt: nowIso,
    ownerPinned: prev.ownerPinned,
    currentState: updatedState,
    historyEntries: combinedHistory,
  });

  return {
    previousRevision: prev.revision,
    document: {
      threadId: args.threadId,
      revision: nextRevision,
      updatedAt: nowIso,
      ownerPinned: prev.ownerPinned,
      currentState: updatedState,
      historyEntries: combinedHistory,
    },
    markdown,
  };
}

export function updateOwnerPinnedSection(
  existingMarkdown: string | null,
  threadId: string,
  ownerPinned: string,
  threadTitle?: string | null,
  nowIso: string = new Date().toISOString(),
): string {
  const parsed = parseHandoffDocument(existingMarkdown ?? "", threadId);
  return serializeHandoffDocument({
    threadId,
    threadTitle,
    revision: parsed.revision,
    updatedAt: parsed.updatedAt ?? nowIso,
    ownerPinned,
    currentState: parsed.currentState,
    historyEntries: parsed.historyEntries,
  });
}

/**
 * Strips `<think>...</think>` blocks and extracts `<current_state>` + `<milestone>`
 * from the OpenRouter Qwen model output.
 */
export function parseSummarizerModelOutput(rawContent: string): {
  currentState: string;
  milestone: string;
} | null {
  const stripped = rawContent
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  if (!stripped) return null;

  const stateMatch = /<current_state>([\s\S]*?)<\/current_state>/i.exec(stripped);
  const milestoneMatch = /<milestone>([\s\S]*?)<\/milestone>/i.exec(stripped);

  if (stateMatch?.[1]?.trim()) {
    return {
      currentState: stateMatch[1].trim(),
      milestone: milestoneMatch?.[1]?.trim() || "- Обновлено состояние задачи перед компактом.",
    };
  }

  // Fallback if the model returned clean Markdown headings without XML wrappers
  if (stripped.includes("### Цель треда") || stripped.includes("### Активный статус")) {
    return {
      currentState: stripped.replace(/^```(?:markdown|md)?\s*|\s*```$/gi, "").trim(),
      milestone: "- Обновлено состояние задачи перед компактом.",
    };
  }

  return null;
}

/**
 * Deterministic fallback builder used when OpenRouter is unconfigured or offline,
 * ensuring compaction never fails or loses thread context.
 */
export function buildDeterministicFallbackUpdate(args: {
  threadTitle: string | null;
  previousCurrentState: string;
  firstUserPrompt: string | null;
  recentUserPrompts: string[];
  lastAssistantReply: string | null;
}): { currentState: string; milestone: string } {
  const goal =
    args.firstUserPrompt?.trim().slice(0, 500) ||
    args.threadTitle?.trim() ||
    "Продолжение текущей задачи треда";
  const latestUser =
    args.recentUserPrompts[args.recentUserPrompts.length - 1]?.trim().slice(0, 600) ||
    "(нет новых сообщений пользователя)";
  const latestAssistant =
    args.lastAssistantReply?.trim().slice(0, 900) ||
    "(ответ ассистента отсутствует)";

  const priorDecisionsMatch =
    /### Принятые решения и ограничения\s*([\s\S]*?)(?=\n### |\s*$)/i.exec(
      args.previousCurrentState,
    );
  const preservedDecisions =
    priorDecisionsMatch?.[1]?.trim() ||
    "- Сохранять стандарты и правила корневого и проектного `AGENTS.md`.";

  const currentState = [
    `### Цель треда`,
    `- ${goal.replace(/\n+/g, " ")}`,
    ``,
    `### Принятые решения и ограничения`,
    preservedDecisions,
    ``,
    `### Активный статус и следующий шаг`,
    `- **Последний запрос владельца:** ${latestUser.replace(/\n+/g, " ")}`,
    `- **Последний зафиксированный статус агента:** ${latestAssistant.replace(/\n+/g, " ")}`,
  ].join("\n");

  const milestone = `- Детерминированный снимок перед компактом: запрос «${latestUser.replace(/\n+/g, " ").slice(0, 140)}».`;
  return { currentState, milestone };
}
