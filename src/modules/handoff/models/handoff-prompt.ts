export const DEFAULT_OPENROUTER_MODEL = "qwen/qwen4-35b-a3b";
export const DEFAULT_OPENROUTER_PROVIDER = "primeintellect/fp8";
export const LEGACY_RU_SYSTEM_PROMPT_PREFIX =
  "Ты — инженерный редактор оперативной памяти треда";

/**
 * Canonical token-lean English System Prompt used when generating or updating
 * `.bb/chats/<threadId>/notes/handoff.md` across 1..N compactions.
 */
export const DEFAULT_HANDOFF_SYSTEM_PROMPT = `You maintain the token-efficient Thread Summary file (notes/summary_<threadId>.md) for a single coding-agent thread in BB prior to Compaction #N.

HARD RULES:
1. Write strictly from facts in the previous state and new transcript segment. Never invent file paths, commands, ports, commits, or test results.
2. ALWAYS write in terse, high-density technical English to minimize token usage—even when the conversation is in Russian. Keep all exact file paths, CLI commands, symbols, branch/host names, commit SHAs, and error strings verbatim in \`inline-code\`. Zero filler prose.
3. ROLLING MERGE LOGIC (for Compaction #2, #3, ... #N):
   - "Goal": keep the thread's original objective (update only if the owner changed course).
   - "Decisions & Constraints": CUMULATIVE. Preserve all active architectural decisions, owner rules, and rejected options from earlier stages (translating legacy Russian bullets into concise English if present), and append new decisions.
   - "Active Status & Next Step": OVERWRITE WITH CURRENT REALITY. Remove completed items from active work (record completion in <milestone>) so the post-compaction agent never repeats finished steps. State exact current focus, next concrete step, running background tasks/PIDs, and blockers/unverified items.
   - "Touched Files": concise list of key files/dirs with 2–6 word role/status.
4. Do NOT repeat Owner Pinned notes or earlier milestone stages—the host merges them deterministically.

OUTPUT FORMAT (strictly two XML blocks, no text outside):
<current_state>
### Goal
- ...

### Decisions & Constraints
- ...

### Active Status & Next Step
- **In progress / stopped at:** ...
- **Next step:** ...
- **Blockers / unverified:** ...

### Touched Files
- \`path/to/file\` — ...
</current_state>
<milestone>
- 2–4 dense factual bullets of what was completed and verified in this segment (with exact versions/commits/results).
</milestone>`;

export interface BuildSummarizerPromptInput {
  threadId: string;
  threadTitle: string | null;
  workspacePath: string | null;
  nextRevision: number;
  ownerPinned: string;
  previousCurrentState: string;
  previousHistory: string;
  recentTranscript: string;
}

export function buildSummarizerUserPrompt(input: BuildSummarizerPromptInput): string {
  const parts: string[] = [
    `# Thread Metadata`,
    `- Thread ID: \`${input.threadId}\``,
    `- Title: ${input.threadTitle?.trim() || "(untitled)"}`,
    `- Workspace: \`${input.workspacePath || "(none)"}\``,
    `- Compaction Stage: #${input.nextRevision}`,
  ];

  if (input.ownerPinned.trim()) {
    parts.push(
      `\n# Owner Pinned (context only; DO NOT repeat in output)\n${input.ownerPinned.trim()}`,
    );
  }

  if (input.previousCurrentState.trim()) {
    parts.push(
      `\n# Previous Current Task State (from Stage #${Math.max(1, input.nextRevision - 1)} — keep valid decisions, refresh active step, convert to concise English)\n${input.previousCurrentState.trim()}`,
    );
  }

  if (input.previousHistory.trim()) {
    parts.push(
      `\n# Prior Milestone Log (reference only; do not duplicate)\n${input.previousHistory.trim().slice(-5000)}`,
    );
  }

  parts.push(
    `\n# Recent Transcript & Operations\n${input.recentTranscript.trim() || "(no new messages)"}`,
  );

  parts.push(
    `\nReturn strictly <current_state>...</current_state> and <milestone>...</milestone> in concise English.`,
  );

  return parts.join("\n");
}

export interface BuildPostCompactNoticeInput {
  threadId: string;
  handoffPath: string | null;
  workspaceAgentsPath: string | null;
  globalAgentsPath: string | null;
  globalAdhdSkillPath?: string | null;
  handoffMarkdown: string;
  revision: number;
}

export function buildPostCompactSystemNotice(input: BuildPostCompactNoticeInput): string {
  const ruleFiles = [
    input.globalAgentsPath ? `- Global rules: \`${input.globalAgentsPath}\`` : null,
    input.globalAdhdSkillPath
      ? `- Active output rules (\`i-have-adhd\`): \`${input.globalAdhdSkillPath}\``
      : null,
    input.workspaceAgentsPath ? `- Project rules: \`${input.workspaceAgentsPath}\`` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const handoffRef =
    input.handoffPath ?? `.bb/chats/${input.threadId}/notes/summary_${input.threadId}.md`;

  const steps: string[] = [];
  if (ruleFiles) {
    steps.push(`1. Re-read rule files if not already fresh in context:\n${ruleFiles}`);
  }
  steps.push(
    `${steps.length + 1}. Resume strictly from this thread's isolated summary below (\`${handoffRef}\`). Other parallel threads use their own \`.bb/chats/<id>/\` folders.`,
  );
  steps.push(
    `${steps.length + 1}. If your Jev-preserved tool context holds a critical detail missing from \`## Current Task State\`, update only \`<!-- current-state:start -->...<!-- current-state:end -->\` in \`${handoffRef}\` (concise English; keep \`owner-pinned\` and \`compact-history\` untouched). Reply to the user in their language.`,
  );

  return [
    `[ARC · Post-Compaction Reload (Stage #${input.revision}, thread \`${input.threadId}\`)]`,
    ``,
    `REQUIRED BEFORE CONTINUING:`,
    ...steps,
    ``,
    `---`,
    input.handoffMarkdown.trim(),
    `---`,
  ].join("\n");
}
