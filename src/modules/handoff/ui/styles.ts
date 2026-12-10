export const CH_POKECUT_CSS = `
[data-ch-root] {
  --ch-well: var(--pk-well, color-mix(in oklab, var(--muted) 45%, var(--card)));
  --ch-card: var(--pk-card, var(--card));
  --ch-outline: var(--pk-outline, var(--input));
  --ch-hairline: var(--pk-hairline, var(--border));
  --ch-drop: var(--pk-drop, 0 1px 2px rgb(0 0 0 / 0.06));
  --ch-accent: var(--pk-accent-gradient, linear-gradient(var(--primary), var(--primary)));
  --ch-accent-edge: var(--pk-accent-edge, none);
  --ch-success: var(--success, #3fae4a);
  --ch-success-text: var(--diff-added, #2f8a45);
  --ch-info: var(--timeline-accent, #3e7be8);
  --ch-warning: var(--warning, #e8a33d);
  --ch-warning-text: var(--warning-text, #b4540f);
  --ch-danger-text: var(--destructive-text, var(--destructive));
}

.ch-panel {
  min-width: 0;
  max-width: 100%;
  padding: 4px;
  border: 1px solid var(--ch-hairline);
  border-radius: 16px;
  background-color: var(--ch-well);
}

.ch-panel-head {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
}

.ch-panel-body {
  min-width: 0;
  max-width: 100%;
  padding: 12px;
  border: 1px solid var(--ch-hairline);
  border-radius: 12px;
  background-color: var(--ch-card);
  box-shadow: var(--ch-drop);
}

.ch-raised {
  border: 1px solid var(--ch-outline);
  border-radius: 8px;
  background-color: var(--ch-card);
  box-shadow: var(--ch-drop);
  color: var(--foreground);
}

.ch-accent {
  border: 1px solid transparent;
  border-radius: 8px;
  background-color: var(--primary);
  background-image: var(--ch-accent);
  box-shadow: var(--ch-accent-edge);
  color: #ffffff;
  font-weight: 500;
}

.ch-accent:hover:not(:disabled) {
  filter: brightness(1.05) saturate(1.05);
}

.ch-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}

.ch-pill-success { background-color: color-mix(in oklab, var(--ch-success) 14%, transparent); color: var(--ch-success-text); }
.ch-pill-info { background-color: color-mix(in oklab, var(--ch-info) 13%, transparent); color: var(--ch-info); }
.ch-pill-warning { background-color: color-mix(in oklab, var(--ch-warning) 16%, transparent); color: var(--ch-warning-text); }
.ch-pill-neutral { background-color: var(--ch-card); box-shadow: inset 0 0 0 1px var(--ch-outline); color: var(--foreground); }
`;
