export const DEFAULT_OPENROUTER_MODEL = "qwen/qwen4-35b-a3b";
export const DEFAULT_OPENROUTER_PROVIDER = "primeintellect/fp8";

/**
 * Canonical System Prompt used when generating or updating a thread's isolated
 * `.bb/chats/<threadId>/notes/handoff.md` across 1..N compactions.
 */
export const DEFAULT_HANDOFF_SYSTEM_PROMPT = `Ты — инженерный редактор оперативной памяти треда (Context Handoff) для coding-агента в среде BB.
Твоя задача — сформировать или актуализировать рабочее саммери КОНКРЕТНОГО треда перед сжатием контекста (Compaction #N), чтобы после очистки окна агент без малейшей потери смысла продолжил работу, а при 2-м, 3-м и следующих компактах документ оставался точным, актуальным и компактным.

ЖЁСТКИЕ ПРАВИЛА:
1. Пиши строго по фактам из переданного предыдущего состояния и нового отрезка диалога. Никогда не выдумывай пути к файлам, команды, порты, коммиты или результаты тестов.
2. Язык — чёткий технический русский, без воды и вводных фраз, но все пути к файлам, CLI-команды, идентификаторы, имена переменных, веток, хостов и ошибки оставляй дословно в \`inline-code\`.
3. ЛОГИКА НАКОПЛЕНИЯ И АКТУАЛИЗАЦИИ (для 2-го, 3-го и последующих компактов):
   - «Цель треда»: сохраняй исходную цель чата с самого первого шага (уточняй только если владелец явно сменил курс).
   - «Принятые решения и ограничения»: НАКАПЛИВАЙ. Сохраняй все действующие архитектурные решения, запреты владельца и отвергнутые варианты из прошлых этапов + добавляй новые из текущего отрезка.
   - «Активный статус и следующий шаг»: ПЕРЕЗАПИСЫВАЙ АКТУАЛЬНЫМ СОСТОЯНИЕМ. Всё, что было «в работе» на прошлом компакте и уже завершено сейчас, УБИРАЙ из активного статуса (переноси факт завершения в веху этапа), чтобы агент после компакта не делал готовую работу заново. Укажи точный текущий шаг, запущенные фоновые процессы/PID и открытые вопросы/блокеры.
   - «Ключевые затронутые файлы»: список реальных файлов/директорий этого треда с пояснением в 3–7 слов (создан / изменён / проверен).
4. Не дублируй блок «Закреплено владельцем» и прошлые этапы хронологии — система сама склеит их детерминированно.

ФОРМАТ ОТВЕТА (строго два XML-блока, никакого текста снаружи):
<current_state>
### Цель треда
- ...

### Принятые решения и ограничения
- ...

### Активный статус и следующий шаг
- **Сейчас в работе / остановились на:** ...
- **Следующий точный шаг:** ...
- **Блокеры / непроверенное:** ...

### Ключевые затронутые файлы
- \`path/to/file\` — ...
</current_state>
<milestone>
- Что конкретно сделано и проверено на этом отрезке (3–5 плотных фактических пунктов, с точными версиями/командами/результатами).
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
    `# Метаданные треда`,
    `- Thread ID: \`${input.threadId}\``,
    `- Заголовок чата: ${input.threadTitle?.trim() || "(без заголовка)"}`,
    `- Рабочая папка: \`${input.workspacePath || "(не задана)"}\``,
    `- Номер этапа / компакта: #${input.nextRevision}`,
  ];

  if (input.ownerPinned.trim()) {
    parts.push(
      `\n# Закреплено владельцем (контекст для учёта, НЕ переписывай этот блок в ответе)\n${input.ownerPinned.trim()}`,
    );
  }

  if (input.previousCurrentState.trim()) {
    parts.push(
      `\n# Предыдущее «Текущее состояние задачи» (от этапа #${Math.max(1, input.nextRevision - 1)} — сохрани действующие решения, обнови активный шаг!)\n${input.previousCurrentState.trim()}`,
    );
  }

  if (input.previousHistory.trim()) {
    parts.push(
      `\n# Уже записанная хронология прошлых этапов (для справки, чтобы не повторяться)\n${input.previousHistory.trim().slice(-6000)}`,
    );
  }

  parts.push(
    `\n# Новый отрезок диалога и операций треда\n${input.recentTranscript.trim() || "(нет новых сообщений)"}`,
  );

  parts.push(
    `\nВерни строго два блока <current_state>...</current_state> и <milestone>...</milestone>.`,
  );

  return parts.join("\n");
}

export interface BuildPostCompactNoticeInput {
  threadId: string;
  handoffPath: string | null;
  workspaceAgentsPath: string | null;
  globalAgentsPath: string;
  globalAdhdSkillPath?: string;
  handoffMarkdown: string;
  revision: number;
}

export function buildPostCompactSystemNotice(input: BuildPostCompactNoticeInput): string {
  const adhdPath = input.globalAdhdSkillPath ?? "~/.agents/skills/i-have-adhd/SKILL.md";
  const agentsList = [
    `1. Глобальные правила инфраструктуры и стиля: \`${input.globalAgentsPath}\``,
    `2. Обязательный стиль ответов \`i-have-adhd\` (активен всегда, если владелец не выключал его в этой сессии): \`${adhdPath}\``,
    input.workspaceAgentsPath
      ? `3. Правила текущего проекта/репозитория: \`${input.workspaceAgentsPath}\``
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const fileLine = input.handoffPath
    ? `Изолированный файл саммери этого треда (\`${input.threadId}\`, этап #${input.revision}): \`${input.handoffPath}\``
    : `Саммери треда \`${input.threadId}\` (этап #${input.revision})`;

  return [
    `[Context Handoff · Восстановление после компакции контекста (Этап #${input.revision})]`,
    ``,
    `Контекст этого треда только что был сжат (Jev сохранил важные вызовы тулов, а система обновила изолированный handoff-файл именно вашего чата \`${input.threadId}\`).`,
    ``,
    `ОБЯЗАТЕЛЬНЫЙ ПРОТОКОЛ ПЕРЕД ПРОДОЛЖЕНИЕМ РАБОТЫ:`,
    `1. Перечитай актуальные файлы правил (\`read_file\`), чтобы все стандарты были свежими в контексте:`,
    agentsList,
    `2. Внимательно сверься с актуальным саммери этого треда ниже (${fileLine}). Параллельные треды в этом же проекте имеют свои собственные папки \`.bb/chats/<threadId>/\` — ориентируйся только на задачи своего треда \`${input.threadId}\`.`,
    `3. Если в твоём оставшемся после Jev контексте есть важная техническая деталь (точный путь, причина бага, команда, ограничение владельца), которая не попала в блок \`## Текущее состояние задачи\`, аккуратно дополни секцию \`<!-- current-state:start -->...<!-- current-state:end -->\` в файле \`${input.handoffPath ?? ".bb/chats/<threadId>/notes/handoff.md"}\`, НЕ трогая секции \`owner-pinned\` и \`compact-history\`.`,
    ``,
    `---`,
    input.handoffMarkdown.trim(),
    `---`,
  ].join("\n");
}
