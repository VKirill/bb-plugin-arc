import { useCallback, useEffect, useState } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { HandoffSettingsView, InjectMode } from "./contract";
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

export default definePluginApp((app) => {
  const locale = detectLocale();

  app.slots.settingsSection({
    id: "context-handoff-settings",
    title: t("sectionTitle", locale),
    description: t("sectionDescription", locale),
    component: ContextHandoffSettings,
  });
});
