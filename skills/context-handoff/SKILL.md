---
name: context-handoff
description: "Maintain and reload the thread-isolated rolling handoff summary (.bb/chats/<threadId>/notes/handoff.md) across context compactions, preserving owner-pinned notes, accumulating architectural decisions, and reloading root + workspace AGENTS.md."
---

# Thread Context Handoff (`.bb/chats/<threadId>/notes/handoff.md`)

Every BB thread owns an isolated handoff file inside its workspace:
`<workspace>/.bb/chats/<threadId>/notes/handoff.md` (where `<threadId>` is `$BB_THREAD_ID`, e.g. `thr_...`).
Parallel threads working in the same repository never share or overwrite each other's handoff file.

## Document Structure (3 Mandatory Zones)

1. **`## Закреплено владельцем`** *(wrapped in `<!-- owner-pinned:start -->` … `<!-- owner-pinned:end -->`)*:
   - **Read-only for agents.** Never delete, rewrite, or reformat text inside `owner-pinned`. Always follow instructions pinned there by the owner.
2. **`## Текущее состояние задачи`** *(wrapped in `<!-- current-state:start -->` … `<!-- current-state:end -->`)*:
   - `### Цель треда` — original user objective for this specific thread (preserved across all compactions).
   - `### Принятые решения и ограничения` — **cumulative** architectural decisions, user constraints, rejected approaches, and verified facts from Compaction `#1 .. #N`. Keep all still-valid decisions; append newly agreed ones.
   - `### Активный статус и следующий шаг` — **refreshed** to the current reality: move completed items out of active work so you never repeat finished tasks; state exact next step, active blockers, or background PIDs/tasks.
   - `### Ключевые затронутые файлы` — exact relative or absolute paths created, modified, or central to this thread.
3. **`## Хронология этапов`** *(wrapped in `<!-- compact-history:start -->` … `<!-- compact-history:end -->`)*:
   - **Append-only** per compaction (`### Этап #1 (...)`, `### Этап #2 (...)`, `### Этап #3 (...)`): 3–5 factual bullet points per stage summarizing what was completed and verified during that segment.
   - Previous full snapshots live in `.bb/chats/<threadId>/notes/handoff-history/compact-00N.md`.

## Post-Compaction Protocol (Mandatory)

Immediately after a context compaction:
1. Re-read the global `~/AGENTS.md`, `~/.agents/skills/i-have-adhd/SKILL.md` (keeping `i-have-adhd` output rules active unless explicitly turned off by the owner), and the project `<workspace>/AGENTS.md` (if present) so all workspace rules are fresh in context.
2. Read `<workspace>/.bb/chats/$BB_THREAD_ID/notes/handoff.md`.
3. Check whether any critical detail from your immediate pre-compaction work (exact file path, subtle root cause, pending verification, command output, or user constraint) is missing from `## Текущее состояние задачи`. If anything was missed, update **only** the `<!-- current-state:start -->...<!-- current-state:end -->` block of `handoff.md` concisely — leaving `owner-pinned` and `compact-history` intact.
4. Continue the task seamlessly from `### Активный статус и следующий шаг`.
