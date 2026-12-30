"use client";

import { useCallback, useEffect, useState } from "react";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { GripVertical, Eye, EyeOff, Settings2, RotateCcw } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firestore/firebase";
import {
  DEFAULT_WIDGETS, normalizeWidgets, toggleWidget, moveWidget, widgetLabel,
} from "@/lib/admin/dashboard";

const LS_KEY = "admin-dashboard-widgets";

/**
 * Dashboard widget layout: show/hide + drag order. Persisted to localStorage
 * (instant, per-device) AND settings/dashboard in Firestore (shared), so the
 * layout survives devices. Firestore doc wins on load when present.
 */
export function useDashboardWidgets() {
  const [widgets, setWidgets] = useState(DEFAULT_WIDGETS);

  useEffect(() => {
    try {
      const local = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if (local) setWidgets(normalizeWidgets(local));
    } catch { /* ignore corrupt local copy */ }
    if (!db) return;
    getDoc(doc(db, "settings", "dashboard"))
      .then((snap) => { if (snap.exists()) setWidgets(normalizeWidgets(snap.data())); })
      .catch(() => { /* rules may not allow settings/dashboard yet; local copy still works */ });
  }, []);

  const save = useCallback(async (next) => {
    const normalized = normalizeWidgets(next);
    setWidgets(normalized);
    try { localStorage.setItem(LS_KEY, JSON.stringify(normalized)); } catch { /* private mode */ }
    if (!db) return;
    try {
      await setDoc(doc(db, "settings", "dashboard"), { widgets: normalized, updatedAt: serverTimestamp() }, { merge: true });
    } catch (err) {
      toast.error(`Widget layout saved on this device only: ${err.message}`);
    }
  }, []);

  return { widgets, save };
}

export function DashboardWidgetConfig({ widgets, onSave }) {
  const [open, setOpen] = useState(false);
  const [dragged, setDragged] = useState(null);

  return (
    <div>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-2 px-3 py-2 text-sm font-medium bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200"
      >
        <Settings2 className="w-4 h-4" /> Customize dashboard
      </button>
      {open && (
        <div className="mt-3 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-2 max-w-xl">
          <p className="text-sm text-gray-500">Drag to reorder, eye to show/hide. Saved to this device and Firestore (settings/dashboard).</p>
          {widgets.map((w, i) => (
            <div
              key={w.key}
              draggable
              onDragStart={() => setDragged(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged !== null && dragged !== i) onSave(moveWidget(widgets, dragged, i));
                setDragged(null);
              }}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 ${dragged === i ? "opacity-50" : ""}`}
            >
              <GripVertical className="w-4 h-4 text-gray-400 cursor-grab" />
              <span className={`flex-1 font-medium ${w.visible ? "text-gray-900 dark:text-white" : "text-gray-400 line-through"}`}>
                {widgetLabel(w.key)}
              </span>
              <button
                onClick={() => onSave(toggleWidget(widgets, w.key))}
                aria-label={`${w.visible ? "Hide" : "Show"} ${widgetLabel(w.key)}`}
                className="p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
              >
                {w.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
            </div>
          ))}
          <button
            onClick={() => { onSave(DEFAULT_WIDGETS); toast.success("Dashboard layout reset"); }}
            className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium bg-gray-100 dark:bg-gray-700 rounded-lg"
          >
            <RotateCcw className="w-4 h-4" /> Reset layout
          </button>
        </div>
      )}
    </div>
  );
}
