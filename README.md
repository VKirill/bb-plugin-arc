# ARC — Auto-Reload & Compact (`bb-plugin-arc`)

Token-lean English per-thread summaries (`.bb/chats/<threadId>/notes/summary_<threadId>.md`), threshold auto-compaction triggering native CLI Jev hooks across all providers, and automatic post-compaction `AGENTS.md` + summary reload for [BB](https://getbb.app).

## Features

- **Parallel-thread safe:** Each BB thread owns `<workspace>/.bb/chats/<threadId>/notes/summary_<threadId>.md` (with snapshots in `notes/summary-history/compact-00N.md`), so 2–4 simultaneous threads in the same repo never collide.
- **Token-lean English rolling updates across 1..N compactions:**
  - `## Owner Pinned` (`owner-pinned`) is preserved byte-for-byte in code and never overwritten.
  - `## Current Task State` (`current-state`) accumulates architectural decisions and constraints while refreshing active status, next steps, and touched files in compact English.
  - `## Milestone Log` (`compact-history`) appends `### Stage #1`, `### Stage #2`, `### Stage #3`… on every compaction.
- **Fast OpenRouter generation:** Uses `qwen/qwen4-35b-a3b` routed to `primeintellect/fp8` (`reasoning.enabled: false`), resolving `OPENROUTER_API_KEY` automatically from `bb-plugin-env-catalog` or manual plugin secret storage.
- **Zero chat UI clutter:** Runs headlessly in threads with configuration neatly tucked in `Settings → ARC`.
- **Native Jev compaction + Post-compact reload:** Triggers `bb.sdk.threads.compact` once idle context usage reaches your configured `%` threshold, then delivers the refreshed `summary_<threadId>.md` plus mandatory instructions to re-read root `~/AGENTS.md` and workspace `<workspace>/AGENTS.md`.

## CLI

```sh
bb arc status [--json]
bb arc show [thread-id] [--json]
bb arc refresh [thread-id] [--json]
bb arc compact [thread-id] [--json]
```

## Install

```sh
bb plugin install git:https://github.com/VKirill/bb-plugin-arc.git@^0.2.0
```
