import { useEffect, useState } from "react";

export type Locale = "ru" | "en";

const COPY = {
  ru: {
    sectionTitle: "ARC",
    sectionDescription:
      "ARC (Auto-Reload & Compact) — выбор системы компакта (TypeSafe Jev / штатный CLI / полный компакт ARC), настройка URL и ключей (OpenRouter, Gemini, OpenAI/Codex или свой URL), английское саммери summary_<id>.md и перезагрузка AGENTS.md.",
    autoCompactLabel: "Авто-компакт на idle по порогу окна",
    autoCompactHint:
      "Когда ход завершён и заполнение окна достигло порога, плагин обновляет summary_<threadId>.md и запускает выбранную систему компакта.",
    thresholdLabel: "Порог заполнения контекста (%)",
    cooldownLabel: "Кулдаун между авто-компактами (мин)",
    postInjectLabel: "Авто-подгрузка summary_<threadId>.md + AGENTS.md после компакта",
    injectModeLabel: "Режим подачи после компакта",
    injectImmediate: "Сразу системным уведомлением (агент перечитывает AGENTS.md и дополняет)",
    injectNextTurn: "Пассивно при следующем вашем сообщении",
    skipHiddenLabel: "Пропускать фоновые скрытые воркер-треды",
    // Compaction Engine & TypeSafe Jev
    compactionSectionTitle: "Система компакта и ключ TypeSafe Jev",
    compactionEngineLabel: "Движок сжатия контекста",
    engineJevCli: "TypeSafe Jev + штатный /compact агента (быстрая очистка тулов в CLI)",
    engineNativeCli: "Только штатный /compact самого агента (Codex / Gemini agy / Claude — без Jev)",
    engineArcClear: "Полный компакт силами ARC (clearContext + Jev / саммери без CLI-плагинов)",
    jevKeyTitle: "API-ключ TypeSafe Jev",
    jevUrlLabel: "URL Jev API",
    jevModelLabel: "Модель Jev",
    jevSyncHostsLabel: "Автоматически раскладывать ключ Jev в ~/.typesafe_key (0600) на машины BB",
    jevKeyMissing: "Ключ Jev не задан (в режиме CLI отработает стандартный /compact без Jev)",
    testJev: "Проверить Jev",
    testingJev: "Проверка Jev…",
    // Summary Generator (OpenRouter / Gemini / OpenAI-Codex / Custom URL)
    modelSectionTitle: "Генератор саммери (OpenRouter / Gemini / Codex / Свой URL)",
    summaryBackendLabel: "Система генерации саммери",
    backendOpenRouter: "OpenRouter (qwen/qwen4-35b-a3b и любые модели)",
    backendGemini: "Google Gemini API (OpenAI-совместимый URL)",
    backendOpenAi: "OpenAI / Codex API",
    backendCustom: "Свой OpenAI-совместимый URL (9router, LiteLLM, Cloud.ru, Ollama и др.)",
    backendDisabled: "Выключено — только локальный детерминированный снимок (без LLM)",
    summaryBaseUrlLabel: "Base URL эндпоинта (/chat/completions)",
    keySourceTitle: "API-ключ генератора саммери",
    keyFromCatalog: "Из Env Catalog",
    keyManualOption: "Ввести ключ вручную",
    keySavedCatalog: "Подключён секрет из Env Catalog:",
    keySavedManual: "Сохранён ручной ключ (0600)",
    keySavedEnv: "Используется ключ из переменных окружения сервера",
    keyMissing: "Ключ не задан (будет использован локальный детерминированный снимок)",
    replaceKey: "Заменить",
    modelIdLabel: "ID модели",
    providerIdLabel: "Провайдер OpenRouter (provider.order)",
    testConnection: "Проверить модель",
    testingConnection: "Проверка…",
    promptSectionTitle: "Инструкция формирования summary_<threadId>.md (System Prompt)",
    promptHint:
      "Отправляется выбранной модели при каждом обновлении саммери перед компактом (#1 → #2 → #3). Блок Owner Pinned защищён в коде и никогда не перезаписывается.",
    resetPrompt: "Сбросить к эталону",
    saveSettings: "Сохранить настройки",
    saving: "Сохранение…",
    savedToast: "Настройки ARC сохранены",
  },
  en: {
    sectionTitle: "ARC",
    sectionDescription:
      "ARC (Auto-Reload & Compact) — configurable compaction engine (TypeSafe Jev / Native CLI / ARC Clear), custom summary provider & Base URL (OpenRouter, Gemini, OpenAI/Codex, or Custom URL), English summary_<id>.md, and post-compact AGENTS.md reload.",
    autoCompactLabel: "Auto-compact idle threads at context threshold",
    autoCompactHint:
      "Once a turn finishes and context usage meets the threshold, updates summary_<threadId>.md and runs your chosen compaction engine.",
    thresholdLabel: "Context threshold (%)",
    cooldownLabel: "Per-thread cooldown (min)",
    postInjectLabel: "Auto-inject summary_<threadId>.md + AGENTS.md reload after compaction",
    injectModeLabel: "Post-compaction delivery mode",
    injectImmediate: "Immediate system notice (agent reloads AGENTS.md & supplements missed details)",
    injectNextTurn: "Passive on your next message",
    skipHiddenLabel: "Skip hidden worker threads",
    compactionSectionTitle: "Compaction System & TypeSafe Jev Key",
    compactionEngineLabel: "Compaction engine",
    engineJevCli: "TypeSafe Jev + Native CLI /compact (fast tool pruning inside CLI)",
    engineNativeCli: "Native CLI /compact only (Codex / Gemini agy / Claude — no Jev key)",
    engineArcClear: "ARC Managed Clear (clearContext + Jev / summary without CLI hooks)",
    jevKeyTitle: "TypeSafe Jev API Key",
    jevUrlLabel: "Jev API URL",
    jevModelLabel: "Jev model",
    jevSyncHostsLabel: "Auto-sync Jev key to ~/.typesafe_key (0600) across connected BB machines",
    jevKeyMissing: "No Jev key configured (CLI will run standard /compact without Jev)",
    testJev: "Test Jev",
    testingJev: "Testing Jev…",
    modelSectionTitle: "Summary Generator (OpenRouter / Gemini / Codex / Custom URL)",
    summaryBackendLabel: "Summary provider / preset",
    backendOpenRouter: "OpenRouter (qwen/qwen4-35b-a3b or any model)",
    backendGemini: "Google Gemini API (OpenAI-compatible URL)",
    backendOpenAi: "OpenAI / Codex API",
    backendCustom: "Custom OpenAI-compatible URL (9router, LiteLLM, Ollama, etc.)",
    backendDisabled: "Disabled — deterministic local snapshot only (no LLM calls)",
    summaryBaseUrlLabel: "Endpoint Base URL (/chat/completions)",
    keySourceTitle: "Summary API Key",
    keyFromCatalog: "From Env Catalog",
    keyManualOption: "Enter key manually",
    keySavedCatalog: "Bound to Env Catalog secret:",
    keySavedManual: "Manual secret key saved (0600)",
    keySavedEnv: "Using API key from server environment",
    keyMissing: "No key configured (using deterministic local fallback)",
    replaceKey: "Replace",
    modelIdLabel: "Model ID",
    providerIdLabel: "OpenRouter provider (provider.order)",
    testConnection: "Test model",
    testingConnection: "Testing…",
    promptSectionTitle: "Summary Authoring System Prompt (summary_<threadId>.md)",
    promptHint:
      "Sent to your chosen model on every rolling summary update (#1 → #2 → #3). Owner Pinned notes are preserved in code and never overwritten.",
    resetPrompt: "Reset to default",
    saveSettings: "Save settings",
    saving: "Saving…",
    savedToast: "ARC settings saved",
  },
} as const;

export type CopyKey = keyof typeof COPY.ru;

export function detectLocale(): Locale {
  if (typeof navigator !== "undefined") {
    const lang = (navigator.language || "").toLowerCase();
    if (lang.startsWith("ru")) return "ru";
  }
  if (typeof document !== "undefined") {
    const htmlLang = (document.documentElement.lang || "").toLowerCase();
    if (htmlLang.startsWith("ru")) return "ru";
  }
  return "ru";
}

export function t(key: CopyKey, locale: Locale = detectLocale()): string {
  return COPY[locale][key] ?? COPY.ru[key];
}

export function useLocale(): Locale {
  const [locale, setLocale] = useState<Locale>(() => detectLocale());
  useEffect(() => {
    setLocale(detectLocale());
  }, []);
  return locale;
}
