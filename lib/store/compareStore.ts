import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { toggleCompare } from "@/lib/shop/discovery";

export interface CompareItem {
  id: string; name: string; price: number; salePrice?: number | null;
  imageURL: string; stock?: number; categoryName?: string; brandName?: string;
  sizes?: string[]; colors?: string[]; sku?: string | null;
  rating?: number; reviewCount?: number; description?: string;
}

interface CompareStore {
  items: CompareItem[];
  /** Returns "added" | "removed" | "full" so the UI can toast honestly. */
  toggleItem: (item: CompareItem) => "added" | "removed" | "full";
  removeItem: (id: string) => void;
  clearCompare: () => void;
  isComparing: (id: string) => boolean;
}

export const useCompareStore = create<CompareStore>()(
  persist(
    (set, get) => ({
      items: [],
      toggleItem: (item) => {
        const { ids, added, full } = toggleCompare(
          get().items.map((i) => i.id), item.id);
        if (full) return "full";
        set({
          items: added
            ? [...get().items, item]
            : get().items.filter((i) => ids.includes(i.id)),
        });
        return added ? "added" : "removed";
      },
      removeItem: (id) =>
        set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
      clearCompare: () => set({ items: [] }),
      isComparing: (id) => get().items.some((i) => i.id === id),
    }),
    { name: "compare-storage", storage: createJSONStorage(() => localStorage) },
  ),
);
