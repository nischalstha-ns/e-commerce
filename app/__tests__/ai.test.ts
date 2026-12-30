/**
 * Optional AI features: pure rule-based fallback, provider mock
 * (OpenAI-compatible), service fallback-on-failure, and validators.
 * No network, no real key.
 */
import {
  generateDescriptionFallback,
  smartSearchFallback,
  recommendFallback,
  forecastSalesFallback,
  restockSuggestionsFallback,
  levenshtein,
} from "@/lib/ai/fallback";
import {
  getAiProvider,
  normalizeBaseUrl,
  readAiConfig,
  aiProviderStatus,
} from "@/lib/ai/provider";
import {
  generateProductDescription,
  forecastWithInsight,
  restockWithInsight,
  smartSearch,
} from "@/lib/ai/service";
import {
  validateDescriptionInput,
  validateSmartSearchInput,
  validateForecastInput,
  validateRestockInput,
  validateRecommendationsInput,
} from "@/lib/ai/validate";
import type { AiProvider, AiProduct } from "@/lib/ai/types";

const products: AiProduct[] = [
  { id: "1", name: "Cotton Kurti Set", category: "Women", brand: "NFS", price: 2500, salePrice: 1999, stock: 10, status: "active", tags: ["kurti", "cotton"], description: "Soft cotton kurti" },
  { id: "2", name: "Silk Saree", category: "Women", price: 8000, stock: 3, status: "active", tags: ["saree"] },
  { id: "3", name: "Men Running Shoes", category: "Men", price: 3500, stock: 0, status: "active", tags: ["shoes"] },
  { id: "4", name: "Draft Kurti", category: "Women", price: 1500, stock: 5, status: "draft", tags: ["kurti"] },
  { id: "5", name: "Cotton Kurta Men", category: "Men", brand: "NFS", price: 2200, stock: 8, status: "active", tags: ["kurta", "cotton"] },
];

describe("description fallback (template from attributes)", () => {
  test("uses only supplied facts", () => {
    const text = generateDescriptionFallback({
      name: "Cotton Kurti Set", category: "Women", brand: "NFS",
      price: 2500, salePrice: 1999, sizes: ["M", "L"], colors: ["Red"],
      attributes: { material: "cotton" },
    });
    expect(text).toContain("Cotton Kurti Set");
    expect(text).toContain("material: cotton");
    expect(text).toContain("Red");
    expect(text).toContain("M, L");
    expect(text).toContain("1,999");
    expect(text.toLowerCase()).not.toContain("silk");
    expect(text.toLowerCase()).not.toContain("warranty");
  });
  test("short tone is shorter; no price invented when absent", () => {
    const short = generateDescriptionFallback({ name: "Plain Tee", tone: "short" });
    expect(short).toContain("Plain Tee");
    expect(short).not.toContain("Rs.");
  });
});

describe("smart search fallback (token/fuzzy/synonym)", () => {
  test("exact + synonym + fuzzy ranking, drafts excluded", () => {
    expect(smartSearchFallback("kurti", products)[0].id).toBe("1");
    // synonym: sari -> saree
    expect(smartSearchFallback("sari", products)[0].id).toBe("2");
    // fuzzy typo: kurty ~ kurti/kurta
    const fuzzy = smartSearchFallback("kurty", products);
    expect(fuzzy.length).toBeGreaterThan(0);
    expect(fuzzy.map((h) => h.id)).not.toContain("4");
    // multi-token: cotton kurti ranks the kurti set first
    expect(smartSearchFallback("cotton kurti", products)[0].id).toBe("1");
    expect(smartSearchFallback("zzzzzz", products)).toEqual([]);
    expect(smartSearch("kurti", products)).toMatchObject({ source: "fallback", reason: "deterministic" });
  });
  test("levenshtein", () => {
    expect(levenshtein("kurti", "kurti")).toBe(0);
    expect(levenshtein("kurti", "kurty")).toBe(1);
  });
});

describe("recommendations fallback", () => {
  test("category/price/co-purchase, excludes seed and drafts", () => {
    const recs = recommendFallback({
      productId: "1",
      products,
      orders: [
        { items: [{ productId: "1" }, { productId: "2" }] },
        { items: [{ productId: "1" }, { productId: "2" }] },
      ],
    });
    expect(recs.map((r) => r.id)).not.toContain("1");
    expect(recs.map((r) => r.id)).not.toContain("4");
    expect(recs[0].id).toBe("2"); // same category + bought together twice
    expect(recs[0].reasons.join(" ")).toMatch(/bought together/);
  });
  test("cold start without seed still returns in-stock items", () => {
    const recs = recommendFallback({ products });
    expect(recs.length).toBeGreaterThan(0);
    expect(recs[0].id).not.toBe("3"); // out of stock never first
  });
});

describe("forecast fallback (moving average + trend)", () => {
  test("flat series forecasts the average", () => {
    const f = forecastSalesFallback(Array(14).fill(1000), 7);
    expect(f.daily).toHaveLength(7);
    expect(f.total).toBeCloseTo(7000, 0);
    expect(f.trendDirection).toBe("flat");
    expect(f.confidence).toBe("high");
    expect(f.source).toBe("fallback");
  });
  test("rising series trends up, never negative, empty is honest", () => {
    const rising = forecastSalesFallback([100, 200, 300, 400, 500, 600, 700, 800], 7);
    expect(rising.trendDirection).toBe("up");
    expect(rising.daily.every((v) => v >= 0)).toBe(true);
    const empty = forecastSalesFallback([], 7);
    expect(empty).toMatchObject({ total: 0, basedOnPoints: 0, confidence: "low" });
    const falling = forecastSalesFallback([900, 800, 700, 600, 500, 400, 300, 200, 100, 50], 30);
    expect(falling.daily.every((v) => v >= 0)).toBe(true);
  });
});

describe("restock fallback (stock vs velocity)", () => {
  test("urgency + suggested qty; no-sales and well-stocked excluded", () => {
    const s = restockSuggestionsFallback([
      { id: "a", name: "Fast Kurti", stock: 2, soldInPeriod: 60, periodDays: 30 }, // 2/day, 1 day cover
      { id: "b", name: "Out Saree", stock: 0, soldInPeriod: 30, periodDays: 30 }, // 1/day, out
      { id: "c", name: "Dead Stock", stock: 1, soldInPeriod: 0, periodDays: 30 },
      { id: "d", name: "Plenty Shoes", stock: 500, soldInPeriod: 30, periodDays: 30 },
    ]);
    expect(s.map((x) => x.id)).toEqual(["b", "a"]); // critical first
    expect(s[0]).toMatchObject({ urgency: "critical", suggestedQty: 21 }); // 1*(7+14)-0
    expect(s[1].urgency).toBe("high");
    expect(s[1].suggestedQty).toBe(40); // 2*21-2
  });
});

describe("provider (mock fetch, no real key)", () => {
  const okFetch = (content: string) =>
    jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
    })) as unknown as typeof fetch;

  test("no key => no provider, status hides secrets", () => {
    expect(getAiProvider({})).toBeNull();
    expect(readAiConfig({ AI_API_KEY: "  " })).toBeNull();
    expect(aiProviderStatus({})).toEqual({ configured: false, model: null });
    const status = aiProviderStatus({ AI_API_KEY: "secret-value", AI_MODEL: "m1" });
    expect(status).toEqual({ configured: true, model: "m1" });
    expect(JSON.stringify(status)).not.toContain("secret-value");
  });

  test("base URL validation: https or localhost only, no credentials", () => {
    expect(normalizeBaseUrl("https://api.openai.com/v1/")).toBe("https://api.openai.com/v1");
    expect(normalizeBaseUrl("http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
    expect(normalizeBaseUrl("http://evil.example.com/v1")).toBeNull();
    expect(normalizeBaseUrl("https://user:pass@example.com/v1")).toBeNull();
    expect(normalizeBaseUrl("not a url")).toBeNull();
  });

  test("complete() sends bearer key to base URL and parses content", async () => {
    const fetchImpl = okFetch("  A lovely kurti description here.  ");
    const provider = getAiProvider(
      { AI_API_KEY: "test-key", AI_BASE_URL: "https://example.test/v1", AI_MODEL: "test-model" },
      fetchImpl
    )!;
    expect(provider.model).toBe("test-model");
    const text = await provider.complete({ system: "s", user: "u" });
    expect(text).toBe("A lovely kurti description here.");
    const [url, init] = (fetchImpl as jest.Mock).mock.calls[0];
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(JSON.parse(init.body).model).toBe("test-model");
  });

  test("provider HTTP error throws without echoing body/key", async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: false, status: 500, json: async () => ({ error: "test-key leaked?" }),
    })) as unknown as typeof fetch;
    const provider = getAiProvider({ AI_API_KEY: "test-key" }, fetchImpl)!;
    await expect(provider.complete({ system: "s", user: "u" })).rejects.toThrow(/500/);
    await expect(provider.complete({ system: "s", user: "u" })).rejects.not.toThrow(/test-key/);
  });

  test("timeout aborts", async () => {
    const fetchImpl = jest.fn(
      (_url: string, init: any) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            const e: any = new Error("aborted");
            e.name = "AbortError";
            reject(e);
          });
        })
    ) as unknown as typeof fetch;
    const provider = getAiProvider(
      { AI_API_KEY: "k", AI_TIMEOUT_MS: "1000" },
      fetchImpl
    )!;
    await expect(provider.complete({ system: "s", user: "u" })).rejects.toThrow(/timed out/);
  }, 5000);
});

describe("service orchestration (honest source, fallback on failure)", () => {
  const mockProvider = (impl: () => Promise<string>): AiProvider => ({
    name: "mock", model: "mock-1", isConfigured: true, complete: impl,
  });

  test("description: no key => fallback/no-key", async () => {
    const r = await generateProductDescription({ name: "Kurti" }, { provider: null });
    expect(r).toMatchObject({ source: "fallback", reason: "no-key", suggestionOnly: true });
    expect(r.description).toContain("Kurti");
  });

  test("description: provider success => provider + model", async () => {
    const r = await generateProductDescription(
      { name: "Kurti" },
      { provider: mockProvider(async () => "A provider-written description that is long enough.") }
    );
    expect(r).toMatchObject({ source: "provider", model: "mock-1" });
  });

  test("description: provider failure/empty => fallback with reason", async () => {
    const failed = await generateProductDescription(
      { name: "Kurti" },
      { provider: mockProvider(async () => { throw new Error("boom"); }) }
    );
    expect(failed).toMatchObject({ source: "fallback", reason: "provider-error" });
    const empty = await generateProductDescription(
      { name: "Kurti" },
      { provider: mockProvider(async () => "short") }
    );
    expect(empty).toMatchObject({ source: "fallback", reason: "provider-empty" });
  });

  test("forecast/restock numbers stay rule-based even with provider narrative", async () => {
    const provider = mockProvider(async () => "Summary written by the provider for the owner.");
    const f = await forecastWithInsight(Array(14).fill(1000), 7, { provider });
    expect(f.source).toBe("fallback");
    expect(f.narrativeSource).toBe("provider");
    expect(f.total).toBeCloseTo(7000, 0);

    const noKey = await forecastWithInsight(Array(14).fill(1000), 7, { provider: null });
    expect(noKey.narrativeSource).toBe("fallback");
    expect(noKey.narrativeReason).toBe("no-key");
    expect(noKey.narrative).toContain("forecast");

    const r = await restockWithInsight(
      [{ id: "a", name: "Kurti", stock: 0, soldInPeriod: 30, periodDays: 30 }],
      { provider: null }
    );
    expect(r.suggestions).toHaveLength(1);
    expect(r).toMatchObject({ source: "fallback", narrativeSource: "fallback", suggestionOnly: true });
  });
});

describe("validators (caps + sanitisation)", () => {
  test("description requires name, drops unknown fields", () => {
    expect(validateDescriptionInput({}).ok).toBe(false);
    const v = validateDescriptionInput({ name: "Kurti", evil: "x", price: "2500", tone: "bogus" });
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.value.price).toBe(2500);
      expect(v.value.tone).toBeUndefined();
      expect((v.value as any).evil).toBeUndefined();
    }
  });

  test("public inputs cap arrays and strip product fields", () => {
    const tooMany = Array.from({ length: 301 }, (_, i) => ({ id: String(i), name: "P" }));
    expect(validateSmartSearchInput({ query: "x", products: tooMany }).ok).toBe(false);
    const v = validateSmartSearchInput({
      query: "kurti",
      products: [{ id: "1", name: "Kurti", costPrice: 100, supplier: "secret" }],
    });
    expect(v.ok).toBe(true);
    if (v.ok) expect((v.value.products[0] as any).costPrice).toBeUndefined();
    expect(validateRecommendationsInput({ products: "nope" }).ok).toBe(false);
  });

  test("forecast/restock validation", () => {
    expect(validateForecastInput({ series: [1, -5] }).ok).toBe(false);
    const f = validateForecastInput({ series: [{ value: 10 }, { total: 20 }], horizonDays: 999 });
    expect(f.ok).toBe(true);
    if (f.ok) expect(f.value).toEqual({ series: [10, 20], horizonDays: 30 });
    expect(validateRestockInput({ items: [{ id: "1", name: "X" }] }).ok).toBe(false);
    expect(validateRestockInput({ items: [{ id: "1", name: "X", stock: 3 }] }).ok).toBe(true);
  });
});
