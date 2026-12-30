"use client";

/**
 * Shared storefront CMS subscriptions: settings/menus, settings/modules
 * and published pages. One Firestore listener per source is shared by
 * every consumer (header, footer, product cards...) via a refcounted
 * cache, so gating a card does not open a listener per card.
 * Missing/unreadable docs resolve to the pure defaults in
 * lib/cms/storefront.ts — guests always get a working storefront.
 */
import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firestore/firebase";
import {
  HOME_PAGE_SLUGS, filterMenuForModules, normalizeModules, pageSections,
  pickPublishedPage, resolveMenus,
} from "./storefront";

const cache = new Map(); // key -> { value, loaded, listeners:Set, unsub }

function subscribe(key, start) {
  let entry = cache.get(key);
  if (!entry) {
    entry = { value: null, loaded: false, listeners: new Set(), unsub: null };
    cache.set(key, entry);
    const emit = (value) => {
      entry.value = value;
      entry.loaded = true;
      entry.listeners.forEach((fn) => fn(value));
    };
    entry.unsub = db ? start(emit) : (emit(null), null);
  }
  return entry;
}

function useShared(key, start) {
  const [state, setState] = useState(() => {
    const entry = cache.get(key);
    return { value: entry?.value ?? null, loaded: !!entry?.loaded };
  });
  useEffect(() => {
    const entry = subscribe(key, start);
    const listener = (value) => setState({ value, loaded: true });
    entry.listeners.add(listener);
    if (entry.loaded) listener(entry.value);
    return () => {
      entry.listeners.delete(listener);
      if (entry.listeners.size === 0) {
        entry.unsub?.();
        cache.delete(key);
      }
    };
    // start is a stable module-level factory per key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

const docSource = (id) => (emit) =>
  onSnapshot(
    doc(db, "settings", id),
    (snap) => emit(snap.exists() ? snap.data() : null),
    () => emit(null)
  );

const menusSource = docSource("menus");
const modulesSource = docSource("modules");
// Rules only allow public read of published pages, so the query itself
// must constrain status (Firestore rules are not filters).
const publishedPagesSource = (emit) =>
  onSnapshot(
    query(collection(db, "pages"), where("status", "==", "published")),
    (snap) => emit(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    () => emit([])
  );

/** Module toggles with defaults applied; `isLoading` until first snapshot. */
export function useModules() {
  const { value, loaded } = useShared("settings/modules", modulesSource);
  const modules = useMemo(() => normalizeModules(value), [value]);
  return { modules, isLoading: !loaded };
}

export function useModule(key) {
  const { modules, isLoading } = useModules();
  return { enabled: modules[key] === true, modules, isLoading };
}

/** Header/footer menus from settings/menus, module-filtered, with defaults. */
export function useMenus() {
  const { value, loaded } = useShared("settings/menus", menusSource);
  const { modules } = useModules();
  const menus = useMemo(() => {
    const resolved = resolveMenus(value);
    return {
      header: filterMenuForModules(resolved.header, modules),
      footer: filterMenuForModules(resolved.footer, modules),
    };
  }, [value, modules]);
  return { menus, isLoading: !loaded };
}

/** All published CMS pages (raw docs), [] when none/unreadable. */
export function usePublishedPages() {
  const { value, loaded } = useShared("pages/published", publishedPagesSource);
  return { pages: value || [], isLoading: !loaded };
}

/**
 * Published CMS page for a slug (or alias list) plus its renderable
 * sections. `page` is null when no published page matches — callers then
 * render their static fallback. Draft pages never reach the storefront.
 */
export function useCmsPage(slugs) {
  const { pages, isLoading } = usePublishedPages();
  const key = (Array.isArray(slugs) ? slugs : [slugs]).join(",");
  const page = useMemo(
    () => pickPublishedPage(pages, key ? key.split(",") : []),
    [pages, key]
  );
  const sections = useMemo(() => pageSections(page), [page]);
  return { page, sections, isLoading };
}

/** Published homepage CMS sections (slug home/homepage/index), if any. */
export function useHomepageCms() {
  return useCmsPage(HOME_PAGE_SLUGS);
}
