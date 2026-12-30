import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { pushRecentlyViewed } from "@/lib/shop/discovery";

export interface RecentlyViewedItem {
  id: string; name: string; price: number; salePrice?: number | null;
  imageURL: string; stock?: number; categoryId?: string | null;
  viewedAt: string;
}

interface RecentlyViewedStore {
  items: RecentlyViewedItem[];
  recordView: (item: Omit<RecentlyViewedItem, "viewedAt">) => void;
  clearRecentlyViewed: () => void;
}

export const useRecentlyViewedStore = create<RecentlyViewedStore>()(
  persist(
    (set) => ({
      items: [],
      recordView: (item) =>
        set((s) => ({
          items: pushRecentlyViewed(s.items, {
            ...item, viewedAt: new Date().toISOString(),
          }),
        })),
      clearRecentlyViewed: () => set({ items: [] }),
    }),
    {
      name: "recently-viewed-storage",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
