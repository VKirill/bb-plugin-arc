# Context Handoff & Auto-Compact (`bb-plugin-context-handoff`)

Thread-isolated rolling handoff summaries (`.bb/chats/<threadId>/notes/handoff.md`), threshold auto-compaction triggering native CLI Jev hooks, and post-compaction `AGENTS.md` + handoff reload for [BB](https://getbb.app).

## Features

- **Parallel-thread safe:** Each BB thread writes and reads its own `<workspace>/.bb/chats/<threadId>/notes/handoff.md` (with revision backups in `notes/handoff-history/compact-00N.md`), so 2–4 simultaneous threads in the same project never collide.
- **Rolling cumulative updates across 2–3+ compactions:**
  - `## Закреплено владельцем` (`owner-pinned`) is preserved byte-for-byte in code and never overwritten.
  - `## Текущее состояние задачи` (`current-state`) accumulates architectural decisions and constraints while refreshing active status, next steps, and key touched files.
  - `## Хронология этапов` (`compact-history`) appends a concise 3–5 bullet milestone entry (`Этап #1`, `Этап #2`, `Этап #3`, …) on every compaction.
- **Fast OpenRouter generation:** Uses `qwen/qwen4-35b-a3b` routed to `primeintellect/fp8` (`reasoning.enabled: false`), resolving `OPENROUTER_API_KEY` automatically from `bb-plugin-env-catalog` or manual plugin secret storage.
- **Hybrid Jev compaction + Post-compact reload:** Triggers native `bb.sdk.threads.compact` once idle context usage reaches your configured `%` threshold (invoking fast Jev inside each CLI), then delivers the refreshed `handoff.md` plus mandatory instructions to re-read root `~/AGENTS.md` and workspace `<workspace>/AGENTS.md` (and supplement `handoff.md` if any nuance was missed).

## CLI

```sh
bb context-handoff status [--json]
bb context-handoff show [thread-id] [--json]
bb context-handoff refresh [thread-id] [--json]
bb context-handoff compact [thread-id] [--json]
```

## Development

```sh
npm ci
npm run typecheck
npm test
bb plugin build
```
