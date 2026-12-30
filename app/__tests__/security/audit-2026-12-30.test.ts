import { csvCell } from "@/lib/admin/bulk";
import { clientIp, readCappedJson } from "@/lib/security/rateLimit";
import { resolveOwnedTenant } from "@/lib/saas/billingGuard";
import * as fs from "fs";
import * as path from "path";

test("csvCell neutralises spreadsheet formula injection", () => {
  expect(csvCell("=2+2")).toBe("'=2+2");
  expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  expect(csvCell("normal")).toBe("normal");
  expect(csvCell('a"b')).toBe('"a""b"');
});

test("clientIp ignores spoofed x-forwarded-for without a trusted proxy", () => {
  const old = { VERCEL: process.env.VERCEL, TRUST_PROXY: process.env.TRUST_PROXY };
  delete process.env.VERCEL; delete process.env.TRUST_PROXY;
  const h = new Headers({ "x-forwarded-for": "1.2.3.4" });
  expect(clientIp(h)).toBe("unknown");
  process.env.TRUST_PROXY = "1";
  expect(clientIp(h)).toBe("1.2.3.4");
  expect(clientIp(new Headers({ "x-forwarded-for": "not-an-ip!" }))).toBe("unknown");
  if (old.VERCEL) process.env.VERCEL = old.VERCEL; else delete process.env.VERCEL;
  if (old.TRUST_PROXY) process.env.TRUST_PROXY = old.TRUST_PROXY; else delete process.env.TRUST_PROXY;
});

test("readCappedJson enforces byte (not char) cap", async () => {
  const body = JSON.stringify({ x: "é".repeat(100) }); // 2 bytes each
  const fake = (b: string) => ({ headers: new Headers(), text: async () => b }) as any;
  expect(await readCappedJson(fake(body), 150)).toBeNull();
  expect(await readCappedJson(fake('{"x":1}'), 150)).toEqual({ x: 1 });
});

test("resolveOwnedTenant rejects a forged tenant pointer", async () => {
  const db = { collection: (name: string) => ({ doc: (id: string) => ({
    get: async () => name === "users"
      ? { exists: true, data: () => ({ tenantId: "victim-shop" }) }
      : { exists: true, ref: { id }, data: () => ({ ownerId: "someone-else" }) },
  }) }) };
  expect(await resolveOwnedTenant(db, "attacker")).toBeNull();
  const db2 = { collection: (name: string) => ({ doc: (id: string) => ({
    get: async () => name === "users"
      ? { exists: true, data: () => ({ tenantId: "my-shop" }) }
      : { exists: true, ref: { id }, data: () => ({ ownerId: "me" }) },
  }) }) };
  expect((await resolveOwnedTenant(db2, "me"))?.tenantId).toBe("my-shop");
});

test("tenant creation never grants a staff role or unpaid paid plan", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "app/api/tenants/create/route.ts"), "utf8");
  expect(src).not.toMatch(/role:\s*"shop"/);
  expect(src).toMatch(/plan:\s*"free"/);
  expect(src).toMatch(/requestedPlan/);
});

test("no unsigned Cloudinary preset upload remains", () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true })
    .flatMap((e) => e.isDirectory() && e.name !== "__tests__"
      ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const dir of ["app", "lib"]) {
    for (const f of walk(path.join(process.cwd(), dir))) {
      if (!/\.(ts|tsx|js|jsx)$/.test(f)) continue;
      expect(fs.readFileSync(f, "utf8")).not.toMatch(/upload_preset|UPLOAD_PRESET/);
    }
  }
});

test("firestore rules freeze linkage and hide coupons", () => {
  const rules = fs.readFileSync(path.join(process.cwd(), "firestore.rules"), "utf8");
  expect(rules).toMatch(/linkageUnchanged/);
  expect(rules).toMatch(/match \/coupons\/\{couponId\} \{\s*\n(?:.*\n)*?\s*allow read: if isManager\(\);/);
});
