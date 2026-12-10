# AGENTS.md — `bb-plugin-context-handoff`

## Purpose
Maintains an isolated rolling handoff document at `<workspace>/.bb/chats/<threadId>/notes/handoff.md` across 1..N compactions, triggers native CLI compaction (`bb.sdk.threads.compact`, invoking fast Jev inside each CLI) once context usage reaches the configured threshold, and automatically delivers `handoff.md` + `AGENTS.md` reload instructions after compaction.

## Structure
- `contract.ts` — Zod RPC contract between `server.ts` and `app.tsx`.
- `src/modules/handoff/models/` — pure rolling handoff Markdown parser/merger (`handoff-document.ts`) and OpenRouter / agent prompt templates (`handoff-prompt.ts`).
- `src/modules/handoff/repositories/` — cross-OS file repository (`workspace-handoff-repo.ts`) using `bb.sdk.files` (`POSIX` and `Windows` paths) + `handoff-history/compact-XXX.md` revision snapshots.
- `src/modules/handoff/services/` — OpenRouter `qwen/qwen4-35b-a3b` (`primeintellect/fp8`) summarizer (`openrouter-summarizer.ts`) and lifecycle orchestrator (`handoff-orchestrator.ts`).
- `src/modules/handoff/ui/` — Pokecut (`ch-`) styles and UI components.
- `skills/context-handoff/SKILL.md` — bundled skill guiding agents when reading or supplementing `handoff.md`.

## Verification
Run `npm run typecheck`, `npm test`, `bb plugin build`, and `test-bench .` across Linux, macOS, and Windows before tagging a GitHub release.
