---
name: arc
description: "ARC (Auto-Reload & Compact): maintain and reload the thread-isolated rolling English summary (.bb/chats/<threadId>/notes/summary_<threadId>.md) across context compactions, preserving owner-pinned notes, accumulating decisions, and reloading root + workspace AGENTS.md."
---

# ARC — Auto-Reload & Compact (`.bb/chats/<threadId>/notes/summary_<threadId>.md`)

Every BB thread owns an isolated summary file inside its workspace:
`<workspace>/.bb/chats/<threadId>/notes/summary_<threadId>.md` (where `<threadId>` is `$BB_THREAD_ID`, e.g. `summary_thr_x2xr3t39eb.md`).
Parallel threads in the same repository never share or overwrite each other's summary file.
Always write `summary_<threadId>.md` in **terse, token-efficient technical English** (even if the chat is in Russian).

## Document Structure (3 Mandatory Zones)

1. **`## Owner Pinned`** *(wrapped in `<!-- owner-pinned:start -->` … `<!-- owner-pinned:end -->`)*:
   - **Read-only for agents.** Never delete, rewrite, or reformat text inside `owner-pinned`.
2. **`## Current Task State`** *(wrapped in `<!-- current-state:start -->` … `<!-- current-state:end -->`)*:
   - `### Goal` — original user objective for this thread (preserved across compactions).
   - `### Decisions & Constraints` — **cumulative** architectural decisions, owner rules, rejected options, and verified facts across Compactions `#1 .. #N`.
   - `### Active Status & Next Step` — **refreshed** to current reality: remove completed items so finished work is never repeated; state exact next step, blockers, or background PIDs/tasks.
   - `### Touched Files` — exact file/directory paths with a 2–6 word status.
3. **`## Milestone Log`** *(wrapped in `<!-- compact-history:start -->` … `<!-- compact-history:end -->`)*:
   - **Append-only** per compaction (`### Stage #1 (...)`, `### Stage #2 (...)`, …): 2–4 dense factual bullets per stage.
   - Full snapshots are archived in `.bb/chats/<threadId>/notes/summary-history/compact-00N.md`.

## Post-Compaction Protocol (Mandatory)

Immediately after a context compaction:
1. Re-read global `~/AGENTS.md` and project `<workspace>/AGENTS.md` (if present), and keep `i-have-adhd` output rules active (`~/.gemini/config/plugins/i-have-adhd/rules/AGENTS.md`) unless turned off by the owner.
2. Read `<workspace>/.bb/chats/$BB_THREAD_ID/notes/summary_$BB_THREAD_ID.md`.
3. If your Jev-preserved tool context contains a critical detail (exact path, root cause, command output, or constraint) missing from `## Current Task State`, update **only** `<!-- current-state:start -->...<!-- current-state:end -->` in concise English—leaving `owner-pinned` and `compact-history` intact.
4. Resume seamlessly from `### Active Status & Next Step` (responding to the user in their language).
