# ARC (Auto-Reload & Compact) — Overview

Maintains a thread-isolated token-lean English summary at `<workspace>/.bb/chats/<threadId>/notes/summary_<threadId>.md` across repeated context compactions, runs automatic threshold compaction on idle/failed threads, and re-injects `summary_<threadId>.md` + `AGENTS.md` reload instructions immediately after compaction.

## Requirements

- BB `>= 0.46` and Plugin SDK `>= 0.6.49`.
- An OpenRouter API key (`OPENROUTER_API_KEY` in `bb-plugin-env-catalog` or entered directly in Settings) for automatic summary updates via `qwen/qwen4-35b-a3b` (`primeintellect/fp8`); falls back to deterministic local extraction if OpenRouter is unconfigured or offline.
