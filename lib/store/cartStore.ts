import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

/**
 * Cart line contract (shared with checkout / order API):
 * { id, name, price, salePrice, qty, image, size, color, variantSku }
 * `quantity`/`imageURL` are synced aliases for older code that reads them.
 * A line is id + size + color + variantSku: same product, two sizes = two lines.
 */
export interface CartItem {
  id: string;
  name: string;
  price: number;
  salePrice?: number | null;
  qty: number;
  quantity: number;
  image: string;
  imageURL: string;
  size?: string | null;
  color?: string | null;
  variantSku?: string | null;
  sizes?: string[];
  colors?: string[];
  stock?: number | null;
  categoryId?: string | null;
  hasVariants?: boolean;
}

type CartItemInput = Partial<CartItem> & { id: string; name: string; price: number };

interface CartStore {
  items: CartItem[];
  addItem: (item: CartItemInput) => void;
  removeItem: (keyOrId: string) => void;
  updateQuantity: (keyOrId: string, quantity: number) => void;
  updateVariant: (
    keyOrId: string,
    variant: { size?: string | null; color?: string | null; variantSku?: string | null }
  ) => void;
  clearCart: () => void;
  getTotalItems: () => number;
  getTotalPrice: () => number;
}

export function cartLineKey(
  item: Pick<CartItem, 'id' | 'size' | 'color' | 'variantSku'>
): string {
  return [item.id, item.size || '', item.color || '', item.variantSku || ''].join('|');
}

function normalizeItem(item: CartItemInput): CartItem | null {
  if (!item?.id || !item?.name) return null;
  const price = Number(item.price) || 0;
  const sale = Number(item.salePrice);
  const qty = Math.min(99, Math.max(1, Math.floor(Number(item.qty ?? item.quantity)) || 1));
  const image = item.image || item.imageURL || '/placeholder.svg';
  return {
    id: String(item.id),
    name: String(item.name),
    price,
    salePrice: sale > 0 && sale < price ? sale : null,
    qty,
    quantity: qty,
    image,
    imageURL: image,
    size: item.size ? String(item.size) : null,
    color: item.color ? String(item.color) : null,
    variantSku: item.variantSku ? String(item.variantSku) : null,
    sizes: Array.isArray(item.sizes) ? item.sizes.map(String) : undefined,
    colors: Array.isArray(item.colors) ? item.colors.map(String) : undefined,
    stock: item.stock == null ? null : Number(item.stock),
    categoryId: item.categoryId ? String(item.categoryId) : null,
    hasVariants: Boolean(item.hasVariants),
  };
}

/** Same purchasable variant: id + size + colour (sku is an attribute of it). */
function sameVariant(a: CartItem, b: CartItem): boolean {
  if (a.id !== b.id) return false;
  if ((a.size || '') !== (b.size || '') || (a.color || '') !== (b.color || '')) return false;
  if (a.size || a.color || b.size || b.color) return true;
  return (a.variantSku || '') === (b.variantSku || '');
}

function withQty(item: CartItem, qty: number): CartItem {
  const capped = item.stock != null && item.stock > 0 ? Math.min(qty, item.stock) : qty;
  const finalQty = Math.min(99, Math.max(0, Math.floor(capped) || 0));
  return { ...item, qty: finalQty, quantity: finalQty };
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],

      addItem: (input) =>
        set((state) => {
          const item = normalizeItem(input);
          if (!item) return state;
          const index = state.items.findIndex((i) => sameVariant(i, item));
          if (index >= 0) {
            const items = [...state.items];
            items[index] = withQty(
              {
                ...items[index],
                ...item,
                sizes: item.sizes || items[index].sizes,
                colors: item.colors || items[index].colors,
              },
              items[index].qty + item.qty
            );
            return { items };
          }
          return { items: [...state.items, withQty(item, item.qty)] };
        }),

      removeItem: (keyOrId) =>
        set((state) => {
          const hasKey = state.items.some((i) => cartLineKey(i) === keyOrId);
          return {
            items: state.items.filter((i) =>
              hasKey ? cartLineKey(i) !== keyOrId : i.id !== keyOrId
            ),
          };
        }),

      updateQuantity: (keyOrId, quantity) =>
        set((state) => {
          if (!Number.isFinite(quantity) || quantity < 0) return state;
          const hasKey = state.items.some((i) => cartLineKey(i) === keyOrId);
          return {
            items: state.items
              .map((i) =>
                (hasKey ? cartLineKey(i) === keyOrId : i.id === keyOrId)
                  ? withQty(i, quantity)
                  : i
              )
              .filter((i) => i.qty > 0),
          };
        }),

      updateVariant: (keyOrId, variant) =>
        set((state) => {
          const index = state.items.findIndex(
            (i) => cartLineKey(i) === keyOrId || i.id === keyOrId
          );
          if (index < 0) return state;
          const current = state.items[index];
          const size = variant.size !== undefined ? variant.size : current.size;
          const color = variant.color !== undefined ? variant.color : current.color;
          const base =
            (current.variantSku || current.id).split('-')[0] || current.id;
          const variantSku =
            variant.variantSku !== undefined
              ? variant.variantSku
              : current.hasVariants
                ? null // server matches tracked variants by size+colour
                : [base, size, color]
                  .filter(Boolean)
                  .join('-')
                  .toUpperCase()
                  .replace(/[^A-Z0-9-]+/g, '-');
          const updated: CartItem = { ...current, size, color, variantSku };
          const clash = state.items.findIndex(
            (i, idx) => idx !== index && sameVariant(i, updated)
          );
          if (clash >= 0) {
            return {
              items: state.items
                .map((i, idx) => (idx === clash ? withQty(i, i.qty + current.qty) : i))
                .filter((_, idx) => idx !== index),
            };
          }
          const items = [...state.items];
          items[index] = updated;
          return { items };
        }),

      clearCart: () => set({ items: [] }),

      getTotalItems: () =>
        get().items.reduce(
          (total, item) => total + (Number(item.qty ?? item.quantity) || 0),
          0
        ),

      getTotalPrice: () =>
        get().items.reduce((total, item) => {
          const price = Number(item.price) || 0;
          const sale = Number(item.salePrice);
          const unit = sale > 0 && sale < price ? sale : price;
          return total + unit * (Number(item.qty ?? item.quantity) || 0);
        }, 0),
    }),
    {
      name: 'cart-storage',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      migrate: (persisted: any) => ({
        items: Array.isArray(persisted?.items)
          ? persisted.items
              .map((i: any) => normalizeItem(i))
              .filter(Boolean)
          : [],
      }),
    }
  )
);
