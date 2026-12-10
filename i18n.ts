import { useEffect, useState } from "react";

export type Locale = "ru" | "en";

const COPY = {
  ru: {
    sectionTitle: "Context Handoff и Авто-компакт",
    sectionDescription:
      "По-тредовое саммери (.bb/chats/<threadId>/notes/summary_<threadId>.md на английском через Qwen4-35B на PrimeIntellect FP8), авто-компакт по порогу с Jev и перезагрузка AGENTS.md после сжатия.",
    infoSectionTitle: "Саммери чата (Context Handoff)",
    badgeTitle: "Саммери и компакт контекста",
    autoCompactLabel: "Авто-компакт на idle по порогу окна",
    autoCompactHint:
      "Когда ход завершён и заполнение окна достигло порога, плагин обновляет summary_<threadId>.md и вызывает штатный Jev-компакт CLI.",
    thresholdLabel: "Порог заполнения контекста (%)",
    cooldownLabel: "Кулдаун между авто-компактами (мин)",
    postInjectLabel: "Авто-подгрузка summary_<threadId>.md + AGENTS.md после компакта",
    injectModeLabel: "Режим подачи после компакта",
    injectImmediate: "Сразу системным уведомлением (агент перечитывает AGENTS.md и дополняет)",
    injectNextTurn: "Пассивно при следующем вашем сообщении",
    skipHiddenLabel: "Пропускать фоновые скрытые воркер-треды",
    modelSectionTitle: "Генератор саммери (OpenRouter)",
    keySourceTitle: "API-ключ OpenRouter",
    keyFromCatalog: "Из Env Catalog",
    keyManualOption: "Ввести ключ вручную",
    keySavedCatalog: "Подключён ключ из Env Catalog:",
    keySavedManual: "Сохранён ручной ключ (0600)",
    keySavedEnv: "Используется OPENROUTER_API_KEY из окружения",
    keyMissing: "Ключ не задан (работает локальный детерминированный фоллбэк)",
    replaceKey: "Заменить",
    modelIdLabel: "Модель OpenRouter",
    providerIdLabel: "Провайдер OpenRouter (provider.order)",
    testConnection: "Проверить модель",
    testingConnection: "Проверка…",
    promptSectionTitle: "Инструкция формирования summary_<threadId>.md (System Prompt)",
    promptHint:
      "Используется моделью Qwen4-35B при каждом обновлении саммери перед компактом (#1 → #2 → #3). Блок «Закреплено владельцем» защищён в коде и никогда не перезаписывается.",
    resetPrompt: "Сбросить к эталону",
    saveSettings: "Сохранить настройки",
    saving: "Сохранение…",
    savedToast: "Настройки Context Handoff сохранены",
    refreshSummary: "Обновить саммери",
    refreshingSummary: "Генерация…",
    compactWithSummary: "Саммери + Компакт",
    compacting: "Сжатие…",
    ownerPinnedTitle: "Закреплено владельцем (не перезаписывается при компактах)",
    ownerPinnedPlaceholder:
      "Запишите важные ограничения, ветку, порты или правила для этого чата — они сохранятся через любое число компактов…",
    saveOwnerNotes: "Сохранить заметку",
    editRawMarkdown: "Полный handoff.md",
    hideRawMarkdown: "Скрыть полный текст",
    saveRawMarkdown: "Сохранить handoff.md",
    noWorkspace: "У этого треда пока нет рабочей директории для .bb/chats/<id>/notes/handoff.md.",
    noHandoffYet: "Файл handoff.md ещё не создан — он появится автоматически перед первым компактом или по кнопке «Обновить саммери».",
    revisionLabel: "Этап",
    contextLabel: "Контекст",
  },
  en: {
    sectionTitle: "Context Handoff & Auto-Compact",
    sectionDescription:
      "Thread-isolated rolling summary (.bb/chats/<threadId>/notes/handoff.md via Qwen4-35B on PrimeIntellect FP8), Jev-backed threshold auto-compaction, and post-compact AGENTS.md reload.",
    infoSectionTitle: "Thread Handoff Summary",
    badgeTitle: "Context Handoff & Compact",
    autoCompactLabel: "Auto-compact idle threads at context threshold",
    autoCompactHint:
      "Once a turn finishes and context usage meets the threshold, updates the thread's handoff.md and triggers native CLI Jev compaction.",
    thresholdLabel: "Context threshold (%)",
    cooldownLabel: "Per-thread cooldown (min)",
    postInjectLabel: "Auto-inject handoff.md + AGENTS.md reload after compaction",
    injectModeLabel: "Post-compaction delivery mode",
    injectImmediate: "Immediate system notice (agent reloads AGENTS.md & supplements missed details)",
    injectNextTurn: "Passive on your next message",
    skipHiddenLabel: "Skip hidden worker threads",
    modelSectionTitle: "Summary Generator (OpenRouter)",
    keySourceTitle: "OpenRouter API Key",
    keyFromCatalog: "From Env Catalog",
    keyManualOption: "Enter key manually",
    keySavedCatalog: "Bound to Env Catalog secret:",
    keySavedManual: "Manual secret key saved (0600)",
    keySavedEnv: "Using OPENROUTER_API_KEY from server environment",
    keyMissing: "No key configured (using deterministic local fallback)",
    replaceKey: "Replace",
    modelIdLabel: "OpenRouter model",
    providerIdLabel: "OpenRouter provider (provider.order)",
    testConnection: "Test model",
    testingConnection: "Testing…",
    promptSectionTitle: "Handoff Authoring System Prompt",
    promptHint:
      "Sent to Qwen4-35B on every rolling summary update (#1 → #2 → #3). Owner-pinned notes are preserved in code and never overwritten.",
    resetPrompt: "Reset to default",
    saveSettings: "Save settings",
    saving: "Saving…",
    savedToast: "Context Handoff settings saved",
    refreshSummary: "Refresh summary",
    refreshingSummary: "Generating…",
    compactWithSummary: "Summary + Compact",
    compacting: "Compacting…",
    ownerPinnedTitle: "Pinned by owner (never overwritten across compactions)",
    ownerPinnedPlaceholder:
      "Pin hard constraints, ports, branch rules, or notes for this specific thread — preserved intact across any number of compactions…",
    saveOwnerNotes: "Save pinned note",
    editRawMarkdown: "Full handoff.md",
    hideRawMarkdown: "Hide full markdown",
    saveRawMarkdown: "Save handoff.md",
    noWorkspace: "This thread has no workspace folder for .bb/chats/<id>/notes/handoff.md yet.",
    noHandoffYet: "No handoff.md file yet — it will be generated automatically before the first compaction or when you click Refresh summary.",
    revisionLabel: "Stage",
    contextLabel: "Context",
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
