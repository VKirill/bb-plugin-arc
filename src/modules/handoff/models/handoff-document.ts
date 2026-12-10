export const OWNER_PINNED_START = "<!-- owner-pinned:start -->";
export const OWNER_PINNED_END = "<!-- owner-pinned:end -->";
export const CURRENT_STATE_START = "<!-- current-state:start -->";
export const CURRENT_STATE_END = "<!-- current-state:end -->";
export const COMPACT_HISTORY_START = "<!-- compact-history:start -->";
export const COMPACT_HISTORY_END = "<!-- compact-history:end -->";

const EMPTY_OWNER_PLACEHOLDERS = new Set([
  "_(empty — pin permanent constraints for this thread here)_",
  "_(пусто — добавьте сюда несгораемые заметки или ограничения для этого треда)_",
]);

const EMPTY_HISTORY_PLACEHOLDERS = new Set([
  "_(stages recorded on first compaction)_",
  "_(этапы появятся при первом обновлении саммери)_",
]);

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
    resolvedCurrentState = markdown.trim();
  }

  const cleanOwner = EMPTY_OWNER_PLACEHOLDERS.has(ownerPinned) ? "" : ownerPinned;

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
    args.ownerPinned.trim() || "_(empty — pin permanent constraints for this thread here)_";
  const stateContent = args.currentState.trim() || "### Goal\n- _(pending)_";
  const historyContent =
    args.historyEntries.trim() || "_(stages recorded on first compaction)_";
  const titleSuffix = args.threadTitle?.trim() ? ` — ${args.threadTitle.trim()}` : "";

  return [
    `# Thread Summary · \`${args.threadId}\`${titleSuffix}`,
    ``,
    `- thread_id: ${args.threadId}`,
    `- revision: ${args.revision}`,
    `- updated_at: ${args.updatedAt}`,
    ``,
    `## Owner Pinned`,
    OWNER_PINNED_START,
    ownerContent,
    OWNER_PINNED_END,
    ``,
    `## Current Task State`,
    CURRENT_STATE_START,
    stateContent,
    CURRENT_STATE_END,
    ``,
    `## Milestone Log`,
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
 * - `historyEntries` keeps all prior stages `#1..#(N-1)` and appends `### Stage #N`.
 */
export function mergeRollingHandoff(args: MergeRollingHandoffArgs): MergedHandoffResult {
  const nowIso = args.nowIso ?? new Date().toISOString();
  const prev = parseHandoffDocument(args.previousMarkdown ?? "", args.threadId);
  const nextRevision = prev.revision + 1;

  const cleanPriorHistory = EMPTY_HISTORY_PLACEHOLDERS.has(prev.historyEntries.trim())
    ? ""
    : prev.historyEntries.trim();

  const stamp = nowIso.replace("T", " ").replace(/\.\d+Z$/, " UTC");
  const cleanBullets = args.newMilestoneBullets.trim() || "- Completed pre-compaction segment.";
  const stageBlock = `### Stage #${nextRevision} (${stamp})\n${cleanBullets}`;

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
      milestone: milestoneMatch?.[1]?.trim() || "- Updated task state prior to compaction.",
    };
  }

  if (
    stripped.includes("### Goal") ||
    stripped.includes("### Active Status") ||
    stripped.includes("### Цель треда")
  ) {
    return {
      currentState: stripped.replace(/^```(?:markdown|md)?\s*|\s*```$/gi, "").trim(),
      milestone: "- Updated task state prior to compaction.",
    };
  }

  return null;
}

/**
 * Deterministic English fallback builder used when OpenRouter is unconfigured or offline,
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
    "Continue current thread task";
  const latestUser =
    args.recentUserPrompts[args.recentUserPrompts.length - 1]?.trim().slice(0, 600) ||
    "(no recent user prompt)";
  const latestAssistant =
    args.lastAssistantReply?.trim().slice(0, 900) ||
    "(no recent assistant output)";

  const priorDecisionsMatch =
    /### (?:Decisions & Constraints|Принятые решения и ограничения)\s*([\s\S]*?)(?=\n### |\s*$)/i.exec(
      args.previousCurrentState,
    );
  const preservedDecisions =
    priorDecisionsMatch?.[1]?.trim() ||
    "- Follow root and workspace `AGENTS.md` standards.";

  const currentState = [
    `### Goal`,
    `- ${goal.replace(/\n+/g, " ")}`,
    ``,
    `### Decisions & Constraints`,
    preservedDecisions,
    ``,
    `### Active Status & Next Step`,
    `- **Latest owner prompt:** ${latestUser.replace(/\n+/g, " ")}`,
    `- **Latest agent status:** ${latestAssistant.replace(/\n+/g, " ")}`,
  ].join("\n");

  const milestone = `- Deterministic pre-compaction snapshot: "${latestUser.replace(/\n+/g, " ").slice(0, 140)}".`;
  return { currentState, milestone };
}
