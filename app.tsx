import { useCallback, useEffect, useState } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type {
  CompactionEngine,
  HandoffSettingsView,
  InjectMode,
  SummaryBackend,
} from "./contract";
import { detectLocale, t, useLocale } from "./i18n";
import type { rpcContract } from "./server";
import { CH_POKECUT_CSS } from "./src/modules/handoff/ui/styles";

const THRESHOLD_OPTIONS = [60, 65, 70, 75, 80, 85, 90];

const BACKEND_PRESET_DEFAULTS: Record<
  Exclude<SummaryBackend, "disabled">,
  { baseUrl: string; model: string; catalogHint: string }
> = {
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "qwen/qwen4-35b-a3b",
    catalogHint: "OPENROUTER_API_KEY",
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    catalogHint: "GEMINI_API_KEY",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-5-mini",
    catalogHint: "OPENAI_API_KEY",
  },
  custom: {
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen4-35b-a3b",
    catalogHint: "",
  },
};

function PokecutStyleTag() {
  return <style>{CH_POKECUT_CSS}</style>;
}

function ArcSettings() {
  const locale = useLocale();
  const rpc = useRpc<typeof rpcContract>();
  const [settings, setSettings] = useState<HandoffSettingsView | null>(null);
  const [saving, setSaving] = useState(false);

  const [testingModel, setTestingModel] = useState(false);
  const [modelTestOutcome, setModelTestOutcome] = useState<string | null>(null);
  const [editingManualKey, setEditingManualKey] = useState(false);
  const [manualKeyDraft, setManualKeyDraft] = useState("");

  const [testingJev, setTestingJev] = useState(false);
  const [jevTestOutcome, setJevTestOutcome] = useState<string | null>(null);
  const [editingManualJevKey, setEditingManualJevKey] = useState(false);
  const [manualJevKeyDraft, setManualJevKeyDraft] = useState("");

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

  const handleBackendChange = (nextBackend: SummaryBackend) => {
    if (nextBackend === "disabled") {
      setSettings({ ...settings, summaryBackend: nextBackend });
      return;
    }
    const preset = BACKEND_PRESET_DEFAULTS[nextBackend];
    const hasHintInCatalog =
      preset.catalogHint && settings.envCatalogVariables.includes(preset.catalogHint);
    setSettings({
      ...settings,
      summaryBackend: nextBackend,
      summaryBaseUrl: preset.baseUrl,
      openRouterModel: preset.model,
      openRouterKeyCatalog: hasHintInCatalog
        ? preset.catalogHint
        : nextBackend === "custom"
          ? ""
          : settings.openRouterKeyCatalog,
    });
  };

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
        compactionEngine: settings.compactionEngine,
        jevBaseUrl: settings.jevBaseUrl,
        jevModel: settings.jevModel,
        jevKeyCatalog: settings.jevKeyCatalog,
        syncJevKeyToHosts: settings.syncJevKeyToHosts,
        summaryBackend: settings.summaryBackend,
        summaryBaseUrl: settings.summaryBaseUrl,
        openRouterModel: settings.openRouterModel,
        openRouterProvider: settings.openRouterProvider,
        openRouterKeyCatalog: settings.openRouterKeyCatalog,
        systemPrompt: settings.systemPrompt,
      };
      if (editingManualKey && manualKeyDraft.trim()) {
        payload.manualApiKey = manualKeyDraft.trim();
      }
      if (editingManualJevKey && manualJevKeyDraft.trim()) {
        payload.manualJevApiKey = manualJevKeyDraft.trim();
      }
      const updated = await rpc.call("saveSettings", payload);
      setSettings(updated);
      setEditingManualKey(false);
      setManualKeyDraft("");
      setEditingManualJevKey(false);
      setManualJevKeyDraft("");
      toast.success(t("savedToast", locale));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTestModel = async () => {
    setTestingModel(true);
    setModelTestOutcome(null);
    try {
      const res = await rpc.call("testModelConnection", {});
      setModelTestOutcome(res.message);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setModelTestOutcome(msg);
      toast.error(msg);
    } finally {
      setTestingModel(false);
    }
  };

  const handleTestJev = async () => {
    setTestingJev(true);
    setJevTestOutcome(null);
    try {
      const res = await rpc.call("testJevConnection", {});
      setJevTestOutcome(res.message);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setJevTestOutcome(msg);
      toast.error(msg);
    } finally {
      setTestingJev(false);
    }
  };

  const usesJev = settings.compactionEngine !== "native_cli";

  return (
    <div data-ch-root className="max-w-5xl flex flex-col gap-5 py-2 text-sm">
      <PokecutStyleTag />

      {/* 1. Auto-Compact Threshold & Post-Compact Reload */}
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

      {/* 2. Compaction System & TypeSafe Jev Key */}
      <div className="ch-panel">
        <div className="ch-panel-head">
          <h2 className="text-sm font-medium">{t("compactionSectionTitle", locale)}</h2>
          <span
            className={`ch-pill ${
              !usesJev
                ? "ch-pill-neutral"
                : settings.hasResolvedJevKey
                  ? "ch-pill-success"
                  : "ch-pill-warning"
            }`}
          >
            {!usesJev
              ? "Native CLI"
              : settings.jevKeySource === "catalog"
                ? `${t("keyFromCatalog", locale)}: ${settings.jevKeyCatalog}`
                : settings.jevKeySource === "manual"
                  ? t("keySavedManual", locale)
                  : settings.jevKeySource === "env"
                    ? "ENV"
                    : "No Jev Key"}
          </span>
        </div>
        <div className="ch-panel-body flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-muted-foreground">
              {t("compactionEngineLabel", locale)}
            </label>
            <select
              value={settings.compactionEngine}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  compactionEngine: e.target.value as CompactionEngine,
                })
              }
              className="ch-raised px-2.5 py-1.5 text-sm"
            >
              <option value="jev_cli">{t("engineJevCli", locale)}</option>
              <option value="native_cli">{t("engineNativeCli", locale)}</option>
              <option value="arc_clear">{t("engineArcClear", locale)}</option>
            </select>
          </div>

          {usesJev ? (
            <>
              {settings.envCatalogAvailable ? (
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    {t("jevKeyTitle", locale)}
                  </label>
                  <select
                    value={settings.jevKeyCatalog}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSettings({ ...settings, jevKeyCatalog: val });
                      if (!val) setEditingManualJevKey(true);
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
              ) : (
                <label className="text-xs text-muted-foreground">
                  {t("jevKeyTitle", locale)}
                </label>
              )}

              {!settings.envCatalogAvailable || !settings.jevKeyCatalog ? (
                <div className="flex flex-col gap-1.5">
                  {settings.hasManualJevKey && !editingManualJevKey ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        ✓ {t("keySavedManual", locale)} (••••••••)
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingManualJevKey(true)}
                        className="ch-raised px-2.5 py-1 text-xs"
                      >
                        {t("replaceKey", locale)}
                      </button>
                    </div>
                  ) : (
                    <input
                      type="password"
                      placeholder="ts_..."
                      value={manualJevKeyDraft}
                      onChange={(e) => setManualJevKeyDraft(e.target.value)}
                      className="ch-raised px-2.5 py-1.5 text-sm font-mono"
                    />
                  )}
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">
                  ✓ {t("keySavedCatalog", locale)}{" "}
                  <code className="font-mono">{settings.jevKeyCatalog}</code>
                </span>
              )}

              {!settings.hasResolvedJevKey ? (
                <span className="text-xs text-muted-foreground">
                  {t("jevKeyMissing", locale)}
                </span>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    {t("jevUrlLabel", locale)}
                  </label>
                  <input
                    type="text"
                    value={settings.jevBaseUrl}
                    placeholder="https://api.typesafe.ai/v1/systemone"
                    onChange={(e) =>
                      setSettings({ ...settings, jevBaseUrl: e.target.value })
                    }
                    className="ch-raised px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    {t("jevModelLabel", locale)}
                  </label>
                  <input
                    type="text"
                    value={settings.jevModel}
                    placeholder="jev-latest"
                    onChange={(e) =>
                      setSettings({ ...settings, jevModel: e.target.value })
                    }
                    className="ch-raised px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 cursor-pointer pt-1">
                <span className="text-xs text-muted-foreground">
                  {t("jevSyncHostsLabel", locale)}
                </span>
                <input
                  type="checkbox"
                  checked={settings.syncJevKeyToHosts}
                  onChange={(e) =>
                    setSettings({ ...settings, syncJevKeyToHosts: e.target.checked })
                  }
                  className="h-4 w-4"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={testingJev}
                  onClick={() => void handleTestJev()}
                  className="ch-raised px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  {testingJev ? t("testingJev", locale) : t("testJev", locale)}
                </button>
                {jevTestOutcome ? (
                  <span className="text-xs font-mono text-muted-foreground">
                    {jevTestOutcome}
                  </span>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* 3. Summary Generator (OpenRouter / Gemini / OpenAI-Codex / Custom URL) */}
      <div className="ch-panel">
        <div className="ch-panel-head">
          <h2 className="text-sm font-medium">{t("modelSectionTitle", locale)}</h2>
          <span
            className={`ch-pill ${
              settings.summaryBackend === "disabled"
                ? "ch-pill-neutral"
                : settings.hasResolvedKey || settings.summaryBackend === "custom"
                  ? "ch-pill-success"
                  : "ch-pill-warning"
            }`}
          >
            {settings.summaryBackend === "disabled"
              ? "Offline"
              : settings.keySource === "catalog"
                ? `${t("keyFromCatalog", locale)}: ${settings.openRouterKeyCatalog}`
                : settings.keySource === "manual"
                  ? t("keySavedManual", locale)
                  : settings.keySource === "env"
                    ? "ENV"
                    : settings.summaryBackend === "custom"
                      ? "Custom URL"
                      : "Fallback"}
          </span>
        </div>
        <div className="ch-panel-body flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-muted-foreground">
              {t("summaryBackendLabel", locale)}
            </label>
            <select
              value={settings.summaryBackend}
              onChange={(e) => handleBackendChange(e.target.value as SummaryBackend)}
              className="ch-raised px-2.5 py-1.5 text-sm"
            >
              <option value="openrouter">{t("backendOpenRouter", locale)}</option>
              <option value="gemini">{t("backendGemini", locale)}</option>
              <option value="openai">{t("backendOpenAi", locale)}</option>
              <option value="custom">{t("backendCustom", locale)}</option>
              <option value="disabled">{t("backendDisabled", locale)}</option>
            </select>
          </div>

          {settings.summaryBackend !== "disabled" ? (
            <>
              <div className="flex flex-col gap-1">
                <label className="text-xs text-muted-foreground">
                  {t("summaryBaseUrlLabel", locale)}
                </label>
                <input
                  type="text"
                  value={settings.summaryBaseUrl}
                  placeholder="https://openrouter.ai/api/v1"
                  onChange={(e) =>
                    setSettings({ ...settings, summaryBaseUrl: e.target.value })
                  }
                  className="ch-raised px-2.5 py-1.5 text-sm font-mono"
                />
              </div>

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
              ) : (
                <label className="text-xs text-muted-foreground">
                  {t("keySourceTitle", locale)}
                </label>
              )}

              {!settings.envCatalogAvailable || !settings.openRouterKeyCatalog ? (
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
                      placeholder="sk-..."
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

              {!settings.hasResolvedKey && settings.summaryBackend !== "custom" ? (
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

                {settings.summaryBackend === "openrouter" ? (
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
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={testingModel}
                  onClick={() => void handleTestModel()}
                  className="ch-raised px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  {testingModel
                    ? t("testingConnection", locale)
                    : t("testConnection", locale)}
                </button>
                {modelTestOutcome ? (
                  <span className="text-xs font-mono text-muted-foreground">
                    {modelTestOutcome}
                  </span>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* 4. System Prompt Instruction */}
      {settings.summaryBackend !== "disabled" ? (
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
      ) : null}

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
    id: "arc-settings",
    title: t("sectionTitle", locale),
    description: t("sectionDescription", locale),
    component: ArcSettings,
  });
});
