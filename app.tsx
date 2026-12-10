import { useCallback, useEffect, useState } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type {
  HandoffSettingsView,
  InjectMode,
  ThreadHandoffView,
} from "./contract";
import { detectLocale, t, useLocale } from "./i18n";
import type { rpcContract } from "./server";
import { CH_POKECUT_CSS } from "./src/modules/handoff/ui/styles";

const THRESHOLD_OPTIONS = [60, 65, 70, 75, 80, 85, 90];

function PokecutStyleTag() {
  return <style>{CH_POKECUT_CSS}</style>;
}

function ContextHandoffSettings() {
  const locale = useLocale();
  const rpc = useRpc<typeof rpcContract>();
  const [settings, setSettings] = useState<HandoffSettingsView | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testOutcome, setTestOutcome] = useState<string | null>(null);
  const [editingManualKey, setEditingManualKey] = useState(false);
  const [manualKeyDraft, setManualKeyDraft] = useState("");

  const load = useCallback(async () => {
    try {
      const view = await rpc.call("getSettings", {});
      setSettings(view);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }, [rpc]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!settings) {
    return (
      <div data-ch-root className="max-w-5xl text-sm text-muted-foreground py-4">
        <PokecutStyleTag />
        Loading…
      </div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: Parameters<typeof rpc.call<"saveSettings">>[1] = {
        autoCompactEnabled: settings.autoCompactEnabled,
        thresholdPercent: settings.thresholdPercent,
        cooldownMinutes: settings.cooldownMinutes,
        postCompactInjectEnabled: settings.postCompactInjectEnabled,
        injectMode: settings.injectMode,
        skipHiddenThreads: settings.skipHiddenThreads,
        openRouterModel: settings.openRouterModel,
        openRouterProvider: settings.openRouterProvider,
        openRouterKeyCatalog: settings.openRouterKeyCatalog,
        systemPrompt: settings.systemPrompt,
      };
      if (editingManualKey && manualKeyDraft.trim()) {
        payload.manualApiKey = manualKeyDraft.trim();
      }
      const updated = await rpc.call("saveSettings", payload);
      setSettings(updated);
      setEditingManualKey(false);
      setManualKeyDraft("");
      toast.success(t("savedToast", locale));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTestModel = async () => {
    setTesting(true);
    setTestOutcome(null);
    try {
      const res = await rpc.call("testModelConnection", {});
      setTestOutcome(res.message);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestOutcome(msg);
      toast.error(msg);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div data-ch-root className="max-w-5xl flex flex-col gap-5 py-2 text-sm">
      <PokecutStyleTag />

      {/* 1. Auto-Compact & Post-Compact Reload */}
      <div className="ch-panel">
        <div className="ch-panel-head">
          <h2 className="text-sm font-medium">{t("sectionTitle", locale)}</h2>
          <span
            className={`ch-pill ${settings.autoCompactEnabled ? "ch-pill-success" : "ch-pill-neutral"}`}
          >
            {settings.autoCompactEnabled
              ? `Auto · ${settings.thresholdPercent}%`
              : "Manual"}
          </span>
        </div>
        <div className="ch-panel-body flex flex-col gap-3">
          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">{t("autoCompactLabel", locale)}</span>
              <span className="text-xs text-muted-foreground">
                {t("autoCompactHint", locale)}
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.autoCompactEnabled}
              onChange={(e) =>
                setSettings({ ...settings, autoCompactEnabled: e.target.checked })
              }
              className="mt-1 h-4 w-4"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">
                {t("thresholdLabel", locale)}
              </label>
              <select
                value={settings.thresholdPercent}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    thresholdPercent: Number(e.target.value),
                  })
                }
                className="ch-raised px-2.5 py-1.5 text-sm font-mono tabular-nums"
              >
                {THRESHOLD_OPTIONS.map((pct) => (
                  <option key={pct} value={pct}>
                    {pct}%
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">
                {t("cooldownLabel", locale)}
              </label>
              <input
                type="number"
                min={1}
                max={120}
                value={settings.cooldownMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    cooldownMinutes: Math.max(1, Number(e.target.value) || 10),
                  })
                }
                className="ch-raised px-2.5 py-1.5 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <hr className="border-border/60" />

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="font-medium">{t("postInjectLabel", locale)}</span>
            <input
              type="checkbox"
              checked={settings.postCompactInjectEnabled}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  postCompactInjectEnabled: e.target.checked,
                })
              }
              className="h-4 w-4"
            />
          </label>

          <div className="flex flex-col gap-1">
            <label className="text-xs text-muted-foreground">
              {t("injectModeLabel", locale)}
            </label>
            <select
              value={settings.injectMode}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  injectMode: e.target.value as InjectMode,
                })
              }
              className="ch-raised px-2.5 py-1.5 text-sm"
            >
              <option value="immediate">{t("injectImmediate", locale)}</option>
              <option value="next_turn">{t("injectNextTurn", locale)}</option>
            </select>
          </div>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm">{t("skipHiddenLabel", locale)}</span>
            <input
              type="checkbox"
              checked={settings.skipHiddenThreads}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  skipHiddenThreads: e.target.checked,
                })
              }
              className="h-4 w-4"
            />
          </label>
        </div>
      </div>

      {/* 2. OpenRouter Model, Provider & Env Catalog Key */}
      <div className="ch-panel">
        <div className="ch-panel-head">
          <h2 className="text-sm font-medium">{t("modelSectionTitle", locale)}</h2>
          <span
            className={`ch-pill ${settings.hasResolvedKey ? "ch-pill-success" : "ch-pill-warning"}`}
          >
            {settings.keySource === "catalog"
              ? `${t("keyFromCatalog", locale)}: ${settings.openRouterKeyCatalog}`
              : settings.keySource === "manual"
                ? t("keySavedManual", locale)
                : settings.keySource === "env"
                  ? "ENV"
                  : "Fallback"}
          </span>
        </div>
        <div className="ch-panel-body flex flex-col gap-3">
          {settings.envCatalogAvailable ? (
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">
                {t("keySourceTitle", locale)}
              </label>
              <select
                value={settings.openRouterKeyCatalog}
                onChange={(e) => {
                  const val = e.target.value;
                  setSettings({ ...settings, openRouterKeyCatalog: val });
                  if (!val) setEditingManualKey(true);
                }}
                className="ch-raised px-2.5 py-1.5 text-sm font-mono"
              >
                <option value="">{t("keyManualOption", locale)}</option>
                {settings.envCatalogVariables.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {!settings.openRouterKeyCatalog ? (
            <div className="flex flex-col gap-1.5">
              {settings.hasManualKey && !editingManualKey ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    ✓ {t("keySavedManual", locale)} (••••••••)
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingManualKey(true)}
                    className="ch-raised px-2.5 py-1 text-xs"
                  >
                    {t("replaceKey", locale)}
                  </button>
                </div>
              ) : (
                <input
                  type="password"
                  placeholder="sk-or-v1-..."
                  value={manualKeyDraft}
                  onChange={(e) => setManualKeyDraft(e.target.value)}
                  className="ch-raised px-2.5 py-1.5 text-sm font-mono"
                />
              )}
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">
              ✓ {t("keySavedCatalog", locale)}{" "}
              <code className="font-mono">{settings.openRouterKeyCatalog}</code>
            </span>
          )}

          {!settings.hasResolvedKey ? (
            <span className="text-xs text-muted-foreground">
              {t("keyMissing", locale)}
            </span>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">
                {t("modelIdLabel", locale)}
              </label>
              <input
                type="text"
                value={settings.openRouterModel}
                onChange={(e) =>
                  setSettings({ ...settings, openRouterModel: e.target.value })
                }
                className="ch-raised px-2.5 py-1.5 text-sm font-mono"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">
                {t("providerIdLabel", locale)}
              </label>
              <input
                type="text"
                value={settings.openRouterProvider}
                placeholder="primeintellect/fp8"
                onChange={(e) =>
                  setSettings({ ...settings, openRouterProvider: e.target.value })
                }
                className="ch-raised px-2.5 py-1.5 text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTestModel()}
              className="ch-raised px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              {testing ? t("testingConnection", locale) : t("testConnection", locale)}
            </button>
            {testOutcome ? (
              <span className="text-xs font-mono text-muted-foreground">
                {testOutcome}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* 3. System Prompt Instruction */}
      <div className="ch-panel">
        <div className="ch-panel-head">
          <h2 className="text-sm font-medium">{t("promptSectionTitle", locale)}</h2>
          <button
            type="button"
            onClick={() =>
              setSettings({
                ...settings,
                systemPrompt: settings.defaultSystemPrompt,
              })
            }
            className="ch-raised px-2.5 py-1 text-xs"
          >
            {t("resetPrompt", locale)}
          </button>
        </div>
        <div className="ch-panel-body flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">{t("promptHint", locale)}</p>
          <textarea
            rows={14}
            value={settings.systemPrompt}
            onChange={(e) =>
              setSettings({ ...settings, systemPrompt: e.target.value })
            }
            className="ch-raised w-full p-2.5 text-xs font-mono leading-relaxed"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="ch-accent px-4 py-2 text-sm disabled:opacity-50"
        >
          {saving ? t("saving", locale) : t("saveSettings", locale)}
        </button>
      </div>
    </div>
  );
}

function useThreadHandoff(threadId: string) {
  const rpc = useRpc<typeof rpcContract>();
  const [view, setView] = useState<ThreadHandoffView | null>(null);
  const [busyAction, setBusyAction] = useState<"refresh" | "compact" | "save" | null>(
    null,
  );

  const reload = useCallback(async () => {
    try {
      const next = await rpc.call("getThreadHandoff", { threadId });
      setView(next);
    } catch {
      // ignore transient errors
    }
  }, [rpc, threadId]);

  useEffect(() => {
    void reload();
    const timer = setInterval(() => void reload(), 15_000);
    return () => clearInterval(timer);
  }, [reload]);

  const refreshNow = useCallback(async () => {
    setBusyAction("refresh");
    try {
      const res = await rpc.call("refreshHandoffNow", { threadId });
      if (res.handoff) setView(res.handoff);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }, [rpc, threadId]);

  const compactNow = useCallback(async () => {
    setBusyAction("compact");
    try {
      const res = await rpc.call("compactWithHandoffNow", { threadId });
      if (res.handoff) setView(res.handoff);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }, [rpc, threadId]);

  const saveOwner = useCallback(
    async (ownerPinned: string) => {
      setBusyAction("save");
      try {
        const res = await rpc.call("saveOwnerNotes", { threadId, ownerPinned });
        if (res.handoff) setView(res.handoff);
        if (res.ok) toast.success(res.message);
        else toast.error(res.message);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setBusyAction(null);
      }
    },
    [rpc, threadId],
  );

  const saveRaw = useCallback(
    async (markdown: string) => {
      setBusyAction("save");
      try {
        const res = await rpc.call("saveHandoffMarkdown", { threadId, markdown });
        if (res.handoff) setView(res.handoff);
        if (res.ok) toast.success(res.message);
        else toast.error(res.message);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setBusyAction(null);
      }
    },
    [rpc, threadId],
  );

  return { view, busyAction, reload, refreshNow, compactNow, saveOwner, saveRaw };
}

function ThreadHandoffInfoSection({ threadId }: { threadId: string }) {
  const locale = useLocale();
  const { view, busyAction, refreshNow, compactNow, saveOwner, saveRaw } =
    useThreadHandoff(threadId);
  const [ownerDraft, setOwnerDraft] = useState("");
  const [ownerDirty, setOwnerDirty] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [rawDraft, setRawDraft] = useState("");

  useEffect(() => {
    if (view && !ownerDirty) {
      setOwnerDraft(view.ownerPinned);
    }
  }, [view, ownerDirty]);

  useEffect(() => {
    if (view && showRaw) {
      setRawDraft(view.fullMarkdown);
    }
  }, [view, showRaw]);

  if (!view) return null;

  const pctText =
    view.usagePercent !== null ? `${view.usagePercent.toFixed(0)}%` : "—";
  const nearThreshold =
    view.usagePercent !== null && view.usagePercent >= view.thresholdPercent - 5;

  return (
    <div data-ch-root className="flex flex-col gap-2.5 py-2 text-xs">
      <PokecutStyleTag />
      <div className="ch-panel">
        <div className="ch-panel-head">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-medium text-xs truncate">
              {t("infoSectionTitle", locale)}
            </span>
            <span className="ch-pill ch-pill-info font-mono tabular-nums">
              #{view.revision}
            </span>
          </div>
          <span
            className={`ch-pill font-mono tabular-nums ${
              nearThreshold ? "ch-pill-warning" : "ch-pill-neutral"
            }`}
          >
            {pctText} / {view.thresholdPercent}%
          </span>
        </div>

        <div className="ch-panel-body flex flex-col gap-2.5">
          {!view.handoffPath ? (
            <p className="text-muted-foreground">{t("noWorkspace", locale)}</p>
          ) : (
            <>
              <div className="text-[11px] font-mono text-muted-foreground break-all">
                {view.handoffPath}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void refreshNow()}
                  className="ch-raised px-2.5 py-1 text-xs font-medium disabled:opacity-50"
                >
                  {busyAction === "refresh"
                    ? t("refreshingSummary", locale)
                    : t("refreshSummary", locale)}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void compactNow()}
                  className="ch-accent px-2.5 py-1 text-xs disabled:opacity-50"
                >
                  {busyAction === "compact"
                    ? t("compacting", locale)
                    : t("compactWithSummary", locale)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawDraft(view.fullMarkdown);
                    setShowRaw((prev) => !prev);
                  }}
                  className="ch-raised px-2 py-1 text-xs"
                >
                  {showRaw
                    ? t("hideRawMarkdown", locale)
                    : t("editRawMarkdown", locale)}
                </button>
              </div>

              {/* Owner-pinned indestructible section */}
              <div className="flex flex-col gap-1 pt-1">
                <label className="text-[11px] font-medium text-muted-foreground">
                  {t("ownerPinnedTitle", locale)}
                </label>
                <textarea
                  rows={3}
                  placeholder={t("ownerPinnedPlaceholder", locale)}
                  value={ownerDraft}
                  onChange={(e) => {
                    setOwnerDraft(e.target.value);
                    setOwnerDirty(true);
                  }}
                  className="ch-raised w-full p-2 text-xs font-mono"
                />
                {ownerDirty ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        void saveOwner(ownerDraft).then(() => setOwnerDirty(false));
                      }}
                      className="ch-raised px-2.5 py-1 text-xs font-medium"
                    >
                      {t("saveOwnerNotes", locale)}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Current state preview or raw editor */}
              {showRaw ? (
                <div className="flex flex-col gap-1.5 pt-1">
                  <textarea
                    rows={14}
                    value={rawDraft}
                    onChange={(e) => setRawDraft(e.target.value)}
                    className="ch-raised w-full p-2 text-xs font-mono leading-relaxed"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void saveRaw(rawDraft)}
                      className="ch-accent px-2.5 py-1 text-xs"
                    >
                      {t("saveRawMarkdown", locale)}
                    </button>
                  </div>
                </div>
              ) : view.exists && view.currentState ? (
                <pre className="ch-raised p-2 text-[11px] font-mono whitespace-pre-wrap max-h-64 overflow-y-auto">
                  {view.currentState}
                </pre>
              ) : (
                <p className="text-muted-foreground">{t("noHandoffYet", locale)}</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ThreadSegmentSummary({
  threadId,
  isExpanded,
  onToggle,
}: {
  threadId: string;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const { view } = useThreadHandoff(threadId);
  if (!view || !view.handoffPath) return null;

  const pct =
    view.usagePercent !== null ? `${view.usagePercent.toFixed(0)}%` : "—";

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isExpanded}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground font-mono tabular-nums"
    >
      <span>Handoff</span>
      <span>#{view.revision}</span>
      <span>·</span>
      <span>{pct}</span>
    </button>
  );
}

function ThreadSegmentDetails({
  threadId,
  isExpanded,
  onToggle,
}: {
  threadId: string;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const locale = useLocale();
  const { view, busyAction, refreshNow, compactNow } = useThreadHandoff(threadId);
  if (!isExpanded || !view || !view.handoffPath) return null;

  return (
    <div
      data-ch-root
      className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-2 text-xs"
    >
      <PokecutStyleTag />
      <span className="font-mono text-[11px] text-muted-foreground truncate max-w-md">
        {view.handoffPath}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void refreshNow().then(() => onToggle())}
          className="ch-raised px-2 py-0.5 text-xs disabled:opacity-50"
        >
          {busyAction === "refresh"
            ? t("refreshingSummary", locale)
            : t("refreshSummary", locale)}
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void compactNow().then(() => onToggle())}
          className="ch-accent px-2.5 py-0.5 text-xs disabled:opacity-50"
        >
          {busyAction === "compact"
            ? t("compacting", locale)
            : t("compactWithSummary", locale)}
        </button>
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  const locale = detectLocale();

  app.slots.settingsSection({
    id: "context-handoff-settings",
    title: t("sectionTitle", locale),
    description: t("sectionDescription", locale),
    component: ContextHandoffSettings,
  });

  app.slots.experimental_threadInfoSection({
    id: "context-handoff-info",
    group: "context-handoff",
    component: ThreadHandoffInfoSection,
  });

  app.slots.experimental_threadContextSegment({
    id: "context-handoff-segment",
    title: t("badgeTitle", locale),
    group: "context-handoff",
    summary: ThreadSegmentSummary,
    details: ThreadSegmentDetails,
  });
});
