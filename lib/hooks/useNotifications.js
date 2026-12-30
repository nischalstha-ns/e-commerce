"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firestore/firebase";

/**
 * Real admin notifications from live Firestore counts (no mock data):
 * pending orders, low-stock / out-of-stock active products, pending reviews.
 * Read/dismissed state is kept in localStorage keyed by a signature that
 * includes the count, so a notification re-appears unread when its count
 * grows. Same return API as before, plus `counts` for sidebar badges.
 */

const READ_KEY = "admin-notifications-read-v1";
export const LOW_STOCK_THRESHOLD = 5;

function loadRead() {
  try {
    return JSON.parse(localStorage.getItem(READ_KEY) || "{}");
  } catch {
    return {};
  }
}

export function useNotifications() {
  const [counts, setCounts] = useState({
    pendingOrders: 0,
    lowStock: 0,
    outOfStock: 0,
    pendingReviews: 0,
  });
  const [latestOrderAt, setLatestOrderAt] = useState(null);
  const [readMap, setReadMap] = useState({});
  const [dismissed, setDismissed] = useState({});
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setReadMap(loadRead());
    if (!db) return undefined;
    const unsubs = [];
    const safe = (q, fn) => {
      try {
        unsubs.push(onSnapshot(q, fn, () => {}));
      } catch {
        /* collection/rules unavailable -> count stays 0 */
      }
    };
    safe(query(collection(db, "orders"), where("status", "==", "pending")), (snap) => {
      let latest = null;
      snap.forEach((d) => {
        const t = d.data()?.timestampCreate;
        const date = typeof t?.toDate === "function" ? t.toDate() : t ? new Date(t) : null;
        if (date && (!latest || date > latest)) latest = date;
      });
      setLatestOrderAt(latest);
      setCounts((c) => ({ ...c, pendingOrders: snap.size }));
    });
    safe(query(collection(db, "products"), where("stock", "<=", LOW_STOCK_THRESHOLD)), (snap) => {
      let low = 0;
      let out = 0;
      snap.forEach((d) => {
        const p = d.data();
        if (p.status && p.status !== "active") return;
        if (Number(p.stock) <= 0) out++;
        else low++;
      });
      setCounts((c) => ({ ...c, lowStock: low, outOfStock: out }));
    });
    safe(query(collection(db, "reviews"), where("status", "==", "pending")), (snap) => {
      setCounts((c) => ({ ...c, pendingReviews: snap.size }));
    });
    return () => unsubs.forEach((u) => u());
  }, []);

  const persistRead = useCallback((next) => {
    setReadMap(next);
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  const notifications = useMemo(() => {
    const list = [];
    const push = (n) => {
      if (dismissed[n.id]) return;
      list.push({ ...n, read: Boolean(readMap[n.id]) });
    };
    if (counts.pendingOrders > 0) {
      push({
        id: `pending-orders-${counts.pendingOrders}`,
        type: "success",
        category: "order",
        title: "Pending orders",
        message: `${counts.pendingOrders} order${counts.pendingOrders > 1 ? "s" : ""} waiting to be accepted`,
        timestamp: latestOrderAt || new Date(),
        actionUrl: "/admin/orders",
      });
    }
    if (counts.outOfStock > 0) {
      push({
        id: `out-of-stock-${counts.outOfStock}`,
        type: "warning",
        category: "inventory",
        title: "Out of stock",
        message: `${counts.outOfStock} active product${counts.outOfStock > 1 ? "s are" : " is"} out of stock`,
        timestamp: new Date(),
        actionUrl: "/admin/products?stock=out",
      });
    }
    if (counts.lowStock > 0) {
      push({
        id: `low-stock-${counts.lowStock}`,
        type: "warning",
        category: "inventory",
        title: "Low stock alert",
        message: `${counts.lowStock} product${counts.lowStock > 1 ? "s are" : " is"} at ${LOW_STOCK_THRESHOLD} or fewer in stock`,
        timestamp: new Date(),
        actionUrl: "/admin/products?stock=low",
      });
    }
    if (counts.pendingReviews > 0) {
      push({
        id: `pending-reviews-${counts.pendingReviews}`,
        type: "info",
        category: "review",
        title: "Reviews pending",
        message: `${counts.pendingReviews} review${counts.pendingReviews > 1 ? "s are" : " is"} waiting for approval`,
        timestamp: new Date(),
        actionUrl: "/admin/reviews",
      });
    }
    return list;
  }, [counts, latestOrderAt, readMap, dismissed]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAsRead = useCallback(
    (id) => persistRead({ ...loadRead(), [id]: Date.now() }),
    [persistRead]
  );
  const markAllAsRead = useCallback(() => {
    const next = { ...loadRead() };
    notifications.forEach((n) => {
      next[n.id] = Date.now();
    });
    persistRead(next);
  }, [notifications, persistRead]);
  const removeNotification = useCallback((id) => {
    setDismissed((d) => ({ ...d, [id]: true }));
  }, []);
  const clearAll = useCallback(() => {
    setDismissed((d) => {
      const next = { ...d };
      notifications.forEach((n) => {
        next[n.id] = true;
      });
      return next;
    });
  }, [notifications]);

  return {
    notifications: mounted ? notifications : [],
    unreadCount: mounted ? unreadCount : 0,
    counts,
    markAsRead,
    markAllAsRead,
    removeNotification,
    clearAll,
  };
}
