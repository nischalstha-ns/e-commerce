/** Pure dashboard-widget layout config. Persisted to localStorage and the
 * settings/dashboard Firestore doc as { widgets: WidgetConfig[] }. */

export interface WidgetDef { key: string; label: string }
export interface WidgetConfig { key: string; visible: boolean }

export const WIDGET_DEFS: WidgetDef[] = [
  { key: "stats", label: "Sales stats" },
  { key: "recentActivity", label: "Recent activity" },
  { key: "quickActions", label: "Quick actions" },
  { key: "systemHealth", label: "System health" },
];

export const DEFAULT_WIDGETS: WidgetConfig[] = WIDGET_DEFS.map((d) => ({ key: d.key, visible: true }));

/** Keep saved order/visibility, drop unknown keys, append new widgets. */
export function normalizeWidgets(raw: unknown): WidgetConfig[] {
  const list = Array.isArray(raw) ? raw : (raw as any)?.widgets;
  const known = new Set(WIDGET_DEFS.map((d) => d.key));
  const seen = new Set<string>();
  const out: WidgetConfig[] = [];
  if (Array.isArray(list)) {
    for (const w of list) {
      const key = typeof w === "string" ? w : w?.key;
      if (!known.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push({ key, visible: typeof w === "object" ? w.visible !== false : true });
    }
  }
  for (const d of WIDGET_DEFS) if (!seen.has(d.key)) out.push({ key: d.key, visible: true });
  return out;
}

export function toggleWidget(widgets: WidgetConfig[], key: string): WidgetConfig[] {
  return normalizeWidgets(widgets).map((w) => (w.key === key ? { ...w, visible: !w.visible } : w));
}

export function moveWidget(widgets: WidgetConfig[], from: number, to: number): WidgetConfig[] {
  const list = normalizeWidgets(widgets);
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [m] = next.splice(from, 1);
  next.splice(to, 0, m);
  return next;
}

export const widgetLabel = (key: string): string =>
  WIDGET_DEFS.find((d) => d.key === key)?.label || key;
