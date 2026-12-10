# AGENTS.md — `bb-plugin-arc` (`ARC` — Auto-Reload & Compact)

## Purpose
Maintains an isolated token-lean English summary at `<workspace>/.bb/chats/<threadId>/notes/summary_<threadId>.md` across 1..N compactions, triggers native CLI compaction (`bb.sdk.threads.compact`, invoking fast Jev inside each CLI) once context usage reaches the configured threshold, and automatically delivers `summary_<threadId>.md` + `AGENTS.md` reload instructions after compaction.

## Structure
- `contract.ts` — Zod RPC contract between `server.ts` and `app.tsx`.
- `src/modules/handoff/models/` — pure rolling Markdown parser/merger (`handoff-document.ts`) and OpenRouter / agent prompt templates (`handoff-prompt.ts`).
- `src/modules/handoff/repositories/` — cross-OS file repository (`workspace-handoff-repo.ts`) using `bb.sdk.files` (`POSIX` and `Windows` paths) + `summary-history/compact-XXX.md` revision snapshots.
- `src/modules/handoff/services/` — OpenRouter `qwen/qwen4-35b-a3b` (`primeintellect/fp8`) summarizer (`openrouter-summarizer.ts`) and lifecycle orchestrator (`handoff-orchestrator.ts`).
- `skills/arc/SKILL.md` — bundled `arc` skill guiding agents when reading or supplementing `summary_<threadId>.md`.

## Verification
Run `npm run typecheck`, `npm test`, `bb plugin build`, and `test-bench .` across Linux, macOS, and Windows before tagging a GitHub release.
