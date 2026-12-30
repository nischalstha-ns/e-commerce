// Shipping zones (pure, unit-tested).
//
// Zones live in settings/shop as `shippingZones: ShippingZone[]` and are
// edited in Admin > Settings. Matching order at checkout:
//   1. a zone whose cities[] contains the customer's city/area
//   2. a zone whose districts[] contains the customer's district
//   3. a catch-all zone (districts contains "*")
//   4. null -> caller falls back to the flat deliveryFee settings
// A matched zone's fee/freeThreshold replace the flat settings entirely.

export interface ShippingZone {
  id: string;
  name: string;
  districts: string[];
  cities: string[];
  fee: number;
  /** Subtotal (after discount) at/above which this zone ships free. 0 = never. */
  freeThreshold: number;
  etaDays: string;
  active: boolean;
}

export interface ShippingLocation {
  district?: string | null;
  city?: string | null;
}

const num = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
};
const list = (v: any): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,|]/) : [])
    .map((x) => String(x).trim())
    .filter(Boolean)
    .slice(0, 100);

export function slugifyZoneId(value: any): string {
  return (
    String(value || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "zone"
  );
}

/** Validate + normalise raw settings data; invalid zones are dropped. */
export function normalizeShippingZones(raw: any): ShippingZone[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const zones: ShippingZone[] = [];
  for (const entry of raw.slice(0, 50)) {
    if (!entry || typeof entry !== "object") continue;
    const name = String(entry.name || "").trim().slice(0, 80);
    if (!name) continue;
    let id = slugifyZoneId(entry.id || name);
    let i = 2;
    while (seen.has(id)) id = `${slugifyZoneId(entry.id || name)}-${i++}`;
    seen.add(id);
    zones.push({
      id,
      name,
      districts: list(entry.districts),
      cities: list(entry.cities),
      fee: num(entry.fee ?? entry.deliveryFee),
      freeThreshold: num(entry.freeThreshold ?? entry.freeDeliveryThreshold),
      etaDays: String(entry.etaDays || entry.eta || "").trim().slice(0, 40),
      active: entry.active !== false,
    });
  }
  return zones;
}

const norm = (v: any) => String(v || "").trim().toLowerCase();

export function matchShippingZone(
  zones: ShippingZone[] | null | undefined,
  location: ShippingLocation | null | undefined
): ShippingZone | null {
  const active = (zones || []).filter((z) => z.active);
  if (!active.length) return null;
  const city = norm(location?.city);
  const district = norm(location?.district);
  if (city) {
    const byCity = active.find((z) => z.cities.some((c) => norm(c) === city));
    if (byCity) return byCity;
  }
  if (district) {
    const byDistrict = active.find((z) =>
      z.districts.some((d) => norm(d) === district)
    );
    if (byDistrict) return byDistrict;
  }
  return active.find((z) => z.districts.some((d) => d.trim() === "*")) || null;
}

export interface DeliveryQuote {
  fee: number;
  threshold: number;
  remainingForFree: number;
  isFree: boolean;
  zone: ShippingZone | null;
}

/**
 * Delivery quote for a subtotal. With a matched zone, zone fee/threshold
 * win; without one, the flat settings fee/threshold apply (legacy path).
 */
export function quoteDelivery(
  subtotal: number,
  flat: { deliveryFee?: number; freeDeliveryThreshold?: number },
  zones?: ShippingZone[] | null,
  location?: ShippingLocation | null
): DeliveryQuote {
  const zone = matchShippingZone(zones, location);
  const fee = zone ? zone.fee : num(flat?.deliveryFee);
  const threshold = zone ? zone.freeThreshold : num(flat?.freeDeliveryThreshold);
  const sub = Number(subtotal) || 0;
  if (fee <= 0 || sub <= 0)
    return { fee: 0, threshold, remainingForFree: 0, isFree: true, zone };
  if (threshold > 0 && sub >= threshold)
    return { fee: 0, threshold, remainingForFree: 0, isFree: true, zone };
  return {
    fee,
    threshold,
    remainingForFree: threshold > 0 ? Math.max(0, threshold - sub) : 0,
    isFree: false,
    zone,
  };
}
