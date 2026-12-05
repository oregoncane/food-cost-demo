import { describe, expect, it } from "vitest";
import { buildReview, lineIsPostable } from "./invoices";
import { freshState, guideFor, parseSaved } from "./guide-store";
import { DEFAULT_SETTINGS, applyInvoicePrices, buildOrderGuide, priceAlertsFromInvoices, receiptsFromInvoices, type PostedInvoice } from "./order-guide";
import { buildOrderGuideSample } from "./sample-order-guide";

const sample = buildOrderGuideSample();
const guide = (over: Partial<Parameters<typeof buildOrderGuide>[0]> = {}) =>
  buildOrderGuide({
    asOf: sample.asOf,
    products: sample.products,
    categories: sample.categories,
    vendors: sample.vendors,
    sheets: sample.sheets,
    receipts: receiptsFromInvoices(sample.invoices),
    days: sample.days,
    settings: DEFAULT_SETTINGS,
    forecast: { sales: sample.forecastSales },
    ...over,
  });

describe("sample data", () => {
  it("is deterministic", () => {
    expect(JSON.stringify(buildOrderGuideSample())).toBe(JSON.stringify(sample));
  });
  it("has the count cadence: full monthly, meat twice monthly", () => {
    expect(sample.sheets.map((s) => `${s.date} ${s.scope}`)).toEqual(["2026-10-01 full", "2026-10-16 meat", "2026-11-01 full", "2026-11-16 meat", "2026-12-01 full"]);
    const meatIds = sample.products.filter((p) => sample.categories.find((c) => c.id === p.categoryId)?.isMeat).map((p) => p.id);
    expect(Object.keys(sample.sheets[1].lines).sort()).toEqual([...meatIds].sort());
    expect(Object.keys(sample.sheets[0].lines)).toHaveLength(sample.products.length);
  });
  it("measures usage close to the rates the data was generated from", () => {
    const g = guide();
    const rate = (id: string) => g.lines.find((l) => l.productId === id)!.rate!;
    expect(rate("ground-beef")).toBeGreaterThan(3.0);
    expect(rate("ground-beef")).toBeLessThan(3.4);
    expect(rate("flour")).toBeGreaterThan(0.9);
    expect(rate("flour")).toBeLessThan(1.1);
    expect(g.lines.every((l) => l.rate !== null)).toBe(true);
  });
  it("uses 10% for meat and 20% for the rest", () => {
    const g = guide();
    for (const l of g.lines) expect(l.buffer).toBe(l.isMeat ? 0.1 : 0.2);
  });
  it("makes a suggested order with every vendor and no negative lines", () => {
    const g = guide();
    expect(g.groups).toHaveLength(5);
    expect(g.totals.cost).toBeGreaterThan(8000);
    expect(g.totals.cost).toBeLessThan(16000);
    expect(g.totals.meatCost + g.totals.otherCost).toBeCloseTo(g.totals.cost, 2);
    for (const l of g.lines) {
      expect(l.packs).toBeGreaterThanOrEqual(0);
      expect(l.qty).toBeCloseTo(l.packs * l.packSize, 6);
    }
  });
  it("raises price alerts for the increases built into the history", () => {
    const names = priceAlertsFromInvoices(sample.products, sample.invoices, 0.05).map((a) => a.productId).sort();
    expect(names).toEqual(["butter", "chicken-breast", "eggs", "ribeye", "salmon"]);
  });
  it("the waiting invoice matches every line to the right product, with the right quantity", () => {
    const inv = sample.pendingInvoice;
    const review = buildReview(inv.lines, sample.products.map((p) => ({ id: p.id, name: p.name, baseUnit: p.unit })));
    expect(review.every(lineIsPostable)).toBe(true);
    const byId = Object.fromEntries(sample.products.map((p) => [p.id, p]));
    review.forEach((r, i) => {
      const p = byId[r.ingredientId!];
      expect(p.vendorId).toBe("pacific");
      expect(r.baseQty).toBeCloseTo(inv.lines[i].quantity * p.packSize, 6);
      expect(r.baseUnitCost! * p.packSize).toBeCloseTo(inv.lines[i].unitPrice, 1);
    });
    expect(new Set(review.map((r) => r.ingredientId)).size).toBe(review.length);
  });
  it("posting the waiting invoice lowers the Pacific order and updates prices with alerts", () => {
    const before = guide();
    const inv = sample.pendingInvoice;
    const review = buildReview(inv.lines, sample.products.map((p) => ({ id: p.id, name: p.name, baseUnit: p.unit })));
    const posted: PostedInvoice = {
      id: "inv-pending",
      supplier: inv.supplier,
      invoiceNumber: inv.invoiceNumber,
      date: inv.invoiceDate,
      lines: review.map((r) => ({ productId: r.ingredientId!, description: r.description, baseQty: r.baseQty!, baseUnitCost: r.baseUnitCost! })),
    };
    const applied = applyInvoicePrices(sample.products, posted, 0.05);
    expect(applied.alerts.map((a) => a.productId).sort()).toEqual(["flour", "fry-oil"]);
    const after = guide({ products: applied.products, receipts: receiptsFromInvoices([...sample.invoices, posted]) });
    const pac = (g: typeof before) => g.groups.find((x) => x.vendor.id === "pacific")!.total;
    expect(pac(after)).toBeLessThan(pac(before) * 0.85);
    expect(after.totals.cost).toBeLessThan(before.totals.cost);
    // other vendors are untouched
    expect(after.groups.find((x) => x.vendor.id === "cascade")!.total).toBe(before.groups.find((x) => x.vendor.id === "cascade")!.total);
  });
});

describe("saved state", () => {
  it("falls back to the sample for missing or broken saves", () => {
    for (const raw of [null, "", "{", "[]", '{"v":2}', '{"v":1,"products":[]}']) expect(parseSaved(raw).products).toHaveLength(sample.products.length);
  });
  it("round-trips and clamps edited settings", () => {
    const s = freshState();
    const raw = JSON.stringify({ ...s, forecastSales: 12345, settings: { ...s.settings, bufferMeat: 5, driver: "bogus" } });
    const back = parseSaved(raw);
    expect(back.forecastSales).toBe(12345);
    expect(back.settings.bufferMeat).toBe(1);
    expect(back.settings.driver).toBe("sales");
    expect(guideFor(back).lines.length).toBe(sample.products.length);
  });
});
