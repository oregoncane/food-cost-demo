import { describe, expect, it } from "vitest";
import {
  type Category,
  type CountSheet,
  type DailyDriver,
  type GuideInput,
  type PostedInvoice,
  type Product,
  type Receipt,
  type Vendor,
  DEFAULT_SETTINGS,
  addDays,
  applyInvoicePrices,
  buildOrderGuide,
  bufferFor,
  countSheetCsv,
  countsDue,
  driverBetween,
  forecastWeekFromHistory,
  leadDaysTo,
  orderGuideCsv,
  parseCountCsv,
  parseCsvRows,
  priceAlertsFromInvoices,
  receiptsFromInvoices,
  sanitizeSettings,
  toCsv,
  usagePeriods,
  usageRate,
  weekFromDailyForecast,
  weekdayOf,
} from "./order-guide";

const categories: Category[] = [
  { id: "beef", name: "Beef", isMeat: true },
  { id: "dry", name: "Dry goods", isMeat: false },
];
const vendors: Vendor[] = [{ id: "v1", name: "Cascade", deliveryDow: 2 }]; // Tuesday
const beef: Product = { id: "beef1", name: "Ground beef", categoryId: "beef", vendorId: "v1", unit: "lb", packSize: 10, packLabel: "10 lb chub", price: 50 };
const flour: Product = { id: "flour1", name: "Flour", categoryId: "dry", vendorId: "v1", unit: "lb", packSize: 10, packLabel: "10 lb bag", price: 8 };

/** $2,000 of sales every day from Nov 1 to Dec 5, 50 guests a day. */
const flatDays = (from = "2026-11-01", to = "2026-12-05", sales = 2000): DailyDriver[] => {
  const out: DailyDriver[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, sales, guests: 50 });
  return out;
};
const sheet = (id: string, date: string, scope: "full" | "meat", lines: Record<string, number>): CountSheet => ({ id, date, scope, lines });
const receipt = (productId: string, date: string, qty: number): Receipt => ({ invoiceId: `i-${date}`, date, productId, qty, unitCost: 5 });

/** Beef: 40 lb on Nov 16, 100 lb received Nov 20, 20 lb on Dec 1 -> 120 lb used over 15 days x $2k = 30 driver units -> 4 lb per $1,000. */
function guideInput(over: Partial<GuideInput> = {}): GuideInput {
  return {
    asOf: "2026-12-05", // Saturday
    products: [beef],
    categories,
    vendors,
    sheets: [sheet("a", "2026-11-16", "meat", { beef1: 40 }), sheet("b", "2026-12-01", "full", { beef1: 20 })],
    receipts: [receipt("beef1", "2026-11-20", 100), receipt("beef1", "2026-12-03", 50)],
    days: flatDays(),
    settings: DEFAULT_SETTINGS,
    forecast: { sales: 14000 },
    ...over,
  };
}

describe("dates", () => {
  it("counts days to the next delivery, never zero", () => {
    expect(weekdayOf("2026-12-05")).toBe(6);
    expect(leadDaysTo(2, "2026-12-05")).toBe(3); // Sat -> Tue
    expect(leadDaysTo(6, "2026-12-05")).toBe(7); // delivery today is too late
    expect(leadDaysTo(0, "2026-12-05")).toBe(1);
  });
});

describe("usage", () => {
  it("is opening + received - closing, per period", () => {
    const [p] = usagePeriods("beef1", guideInput().sheets, guideInput().receipts, flatDays(), "sales");
    expect(p).toMatchObject({ from: "2026-11-16", to: "2026-12-01", open: 40, received: 100, close: 20, usage: 120, days: 15, valid: true });
    expect(p.driver).toBeCloseTo(30, 6);
    expect(p.rate).toBeCloseTo(4, 6);
  });
  it("counts an invoice dated on the closing count date, but not one dated on the opening date", () => {
    const sheets = [sheet("a", "2026-11-16", "meat", { beef1: 40 }), sheet("b", "2026-12-01", "full", { beef1: 20 })];
    const receipts = [receipt("beef1", "2026-11-16", 999), receipt("beef1", "2026-12-01", 10)];
    const [p] = usagePeriods("beef1", sheets, receipts, flatDays(), "sales");
    expect(p.received).toBe(10);
    expect(p.usage).toBe(30);
  });
  it("flags a closing count above opening + received and leaves it out of the rate", () => {
    const sheets = [sheet("a", "2026-11-16", "meat", { beef1: 10 }), sheet("b", "2026-12-01", "full", { beef1: 50 })];
    const periods = usagePeriods("beef1", sheets, [], flatDays(), "sales");
    expect(periods[0].valid).toBe(false);
    expect(periods[0].usage).toBe(-40);
    expect(periods[0].flag).toMatch(/Recount/);
    expect(usageRate(periods, beef, DEFAULT_SETTINGS)).toEqual({ rate: null, source: "none", periods: 0 });
  });
  it("pools the last valid periods by driver, not by averaging rates", () => {
    const sheets = [
      sheet("a", "2026-11-01", "full", { beef1: 0 }),
      sheet("b", "2026-11-11", "meat", { beef1: 0 }), // 10 days: 40 lb used over 20 units = 2/unit
      sheet("c", "2026-12-01", "full", { beef1: 0 }), // 20 days: 160 lb over 40 units = 4/unit
    ];
    const receipts = [receipt("beef1", "2026-11-05", 40), receipt("beef1", "2026-11-20", 160)];
    const periods = usagePeriods("beef1", sheets, receipts, flatDays(), "sales");
    expect(periods.map((x) => Math.round(x.rate! * 100) / 100)).toEqual([2, 4]);
    expect(usageRate(periods, beef, DEFAULT_SETTINGS).rate).toBeCloseTo(200 / 60, 6); // 3.33, not the 3.0 average
    expect(usageRate(periods, { ...beef, rateOverride: 5 }, DEFAULT_SETTINGS)).toEqual({ rate: 5, source: "manual", periods: 0 });
  });
  it("fills days with no sales row from the recent average and says so", () => {
    const days = flatDays("2026-11-01", "2026-11-20").concat(flatDays("2026-11-23", "2026-12-05"));
    const r = driverBetween(days, "2026-11-16", "2026-12-01", "sales");
    expect(r.missing).toBe(2);
    expect(r.value).toBeCloseTo(30, 6);
    expect(driverBetween(days, "2026-12-01", "2026-12-01", "sales")).toEqual({ value: 0, missing: 0, days: 0 });
  });
  it("can use guests as the driver", () => {
    const [p] = usagePeriods("beef1", guideInput().sheets, guideInput().receipts, flatDays(), "guests");
    expect(p.driver).toBe(750);
    expect(p.rate).toBeCloseTo(0.16, 6);
  });
});

describe("buffers", () => {
  it("is 10% for meat protein and 20% for everything else by default", () => {
    expect(bufferFor(beef, categories, DEFAULT_SETTINGS)).toBe(0.1);
    expect(bufferFor(flour, categories, DEFAULT_SETTINGS)).toBe(0.2);
  });
  it("lets a category buffer beat the global default, and the global default be edited", () => {
    const cats = categories.map((c) => (c.id === "dry" ? { ...c, buffer: 0.3 } : c));
    expect(bufferFor(flour, cats, DEFAULT_SETTINGS)).toBe(0.3);
    expect(bufferFor(beef, categories, { ...DEFAULT_SETTINGS, bufferMeat: 0.15 })).toBe(0.15);
    expect(bufferFor(flour, categories.map((c) => (c.id === "dry" ? { ...c, buffer: 0 } : c)), DEFAULT_SETTINGS)).toBe(0);
  });
});

describe("buildOrderGuide", () => {
  it("matches the worked example: meat, 10% buffer, 3 days to delivery", () => {
    const g = buildOrderGuide(guideInput());
    const l = g.lines[0];
    expect(l.rate).toBeCloseTo(4, 6);
    expect(l.lastCountDate).toBe("2026-12-01");
    expect(l.received).toBe(50); // Dec 3 invoice only; the Nov 20 one is before the count
    expect(l.estUsage).toBeCloseTo(32, 4); // 4 days x $2k x 4 per $1k
    expect(l.onHand).toBeCloseTo(38, 4);
    expect(l.leadDays).toBe(3);
    expect(l.coverDays).toBe(10);
    expect(l.demand).toBeCloseTo(80, 4); // 4 x (14 + 3 x 2)
    expect(l.target).toBeCloseTo(88, 4);
    expect(l.need).toBeCloseTo(50, 4);
    expect(l.packs).toBe(5);
    expect(l.qty).toBe(50);
    expect(l.cost).toBe(250);
    expect(l.status).toBe("order");
    expect(g.totals).toMatchObject({ cost: 250, meatCost: 250, otherCost: 0, orderLines: 1, packs: 5 });
    expect(g.groups[0].deliveryDate).toBe("2026-12-08");
  });
  it("rounds up to whole packs", () => {
    const g = buildOrderGuide(guideInput({ forecast: { sales: 14100 } }));
    expect(g.lines[0].need).toBeGreaterThan(50);
    expect(g.lines[0].packs).toBe(6);
  });
  it("uses the 20% buffer for a non-meat product with the same usage", () => {
    const sheets = [sheet("a", "2026-11-16", "full", { flour1: 40 }), sheet("b", "2026-12-01", "full", { flour1: 20 })];
    const g = buildOrderGuide(guideInput({ products: [flour], sheets, receipts: [receipt("flour1", "2026-11-20", 100), receipt("flour1", "2026-12-03", 50)] }));
    expect(g.lines[0].target).toBeCloseTo(96, 4);
    expect(g.lines[0].need).toBeCloseTo(58, 4);
    expect(g.lines[0].packs).toBe(6);
  });
  it("adjusts live with forecast sales, and never goes negative", () => {
    const at = (sales: number) => buildOrderGuide(guideInput({ forecast: { sales } })).lines[0];
    expect(at(21000).packs).toBeGreaterThan(at(14000).packs);
    expect(at(7000).packs).toBeLessThan(at(14000).packs);
    expect(at(0).packs).toBe(0);
    expect(at(0).need).toBe(0);
    expect(at(0).status).toBe("stocked");
  });
  it("can drive the order from guests instead of sales", () => {
    const g = buildOrderGuide(guideInput({ settings: { ...DEFAULT_SETTINGS, driver: "guests" }, forecast: { sales: 14000, guests: 350 } }));
    // 0.16 lb per guest x (350 + 3 days x 50) x 1.1 = 88
    expect(g.lines[0].target).toBeCloseTo(88, 4);
  });
  it("derives guests from sales and the recent average check", () => {
    const g = buildOrderGuide(guideInput({ settings: { ...DEFAULT_SETTINGS, driver: "guests" }, forecast: { sales: 14000 } }));
    expect(g.weekGuests).toBeCloseTo(350, 6);
  });
  it("uses a typed lead-days forecast when given", () => {
    const g = buildOrderGuide(guideInput({ forecast: { sales: 14000, leadSales: 3000 } }));
    expect(g.lines[0].demand).toBeCloseTo(4 * (14 + 3), 4);
  });
  it("applies the par minimum when it is higher than the buffered demand", () => {
    const g = buildOrderGuide(guideInput({ products: [{ ...beef, parMin: 200 }] }));
    expect(g.lines[0].parBound).toBe(true);
    expect(g.lines[0].target).toBe(200);
    expect(g.lines[0].packs).toBe(17); // (200 - 38) / 10
  });
  it("does not order what was never counted, and says so", () => {
    const g = buildOrderGuide(guideInput({ products: [beef, flour] }));
    const f = g.lines.find((x) => x.productId === "flour1")!;
    expect(f.status).toBe("needs_count");
    expect(f.packs).toBe(0);
    expect(f.flags.join(" ")).toMatch(/Never counted/);
    expect(g.totals.needsCount).toBe(1);
  });
  it("with one count and no rate, orders only up to par", () => {
    const g = buildOrderGuide(guideInput({ products: [{ ...beef, parMin: 100 }], sheets: [sheet("b", "2026-12-01", "full", { beef1: 20 })], receipts: [] }));
    const l = g.lines[0];
    expect(l.rate).toBeNull();
    expect(l.onHand).toBe(20);
    expect(l.packs).toBe(8);
    expect(l.flags.join(" ")).toMatch(/No usage rate/);
  });
  it("adding a received invoice lowers the suggestion by the packs received", () => {
    const before = buildOrderGuide(guideInput({ receipts: [receipt("beef1", "2026-11-20", 100), receipt("beef1", "2026-12-03", 50)] })).lines[0];
    const after = buildOrderGuide(guideInput({ receipts: [receipt("beef1", "2026-11-20", 100), receipt("beef1", "2026-12-03", 50), receipt("beef1", "2026-12-04", 30)] })).lines[0];
    expect(before.packs - after.packs).toBe(3);
    expect(after.received).toBe(80);
  });
  it("floors a negative estimate at zero and flags it", () => {
    const g = buildOrderGuide(guideInput({ receipts: [receipt("beef1", "2026-11-20", 100)], asOf: "2026-12-05" }));
    expect(g.lines[0].onHand).toBe(0);
    expect(g.lines[0].flags.join(" ")).toMatch(/below zero/);
  });
  it("groups by vendor with delivery dates and totals", () => {
    const vs: Vendor[] = [...vendors, { id: "v2", name: "Dry Co", deliveryDow: 5 }];
    const dryFlour = { ...flour, vendorId: "v2" };
    const sheets = [sheet("a", "2026-11-16", "full", { beef1: 40, flour1: 40 }), sheet("b", "2026-12-01", "full", { beef1: 20, flour1: 20 })];
    const receipts = [receipt("beef1", "2026-11-20", 100), receipt("beef1", "2026-12-03", 50), receipt("flour1", "2026-11-20", 100), receipt("flour1", "2026-12-03", 50)];
    const g = buildOrderGuide(guideInput({ products: [beef, dryFlour], vendors: vs, sheets, receipts }));
    expect(g.groups.map((x) => x.vendor.name)).toEqual(["Cascade", "Dry Co"]);
    expect(g.groups[1].deliveryDate).toBe("2026-12-11");
    expect(g.groups[1].leadDays).toBe(6);
    expect(g.totals.cost).toBeCloseTo(g.groups[0].total + g.groups[1].total, 2);
    expect(g.totals.meatCost).toBe(g.groups[0].total);
  });
  it("warns when the as-of day has no sales row", () => {
    const g = buildOrderGuide(guideInput({ days: flatDays("2026-11-01", "2026-12-03") }));
    expect(g.warnings.join(" ")).toMatch(/2 days/);
  });
});

describe("count cadence", () => {
  const s = DEFAULT_SETTINGS;
  it("meat counts twice a month, full counts monthly", () => {
    const sheets = [sheet("a", "2026-12-01", "full", {})];
    const d = countsDue("2026-12-10", sheets, s);
    expect(d.full).toMatchObject({ scheduled: "2026-12-01", next: "2027-01-01", overdue: false });
    expect(d.meat).toMatchObject({ scheduled: "2026-12-01", next: "2026-12-16", overdue: false });
  });
  it("marks a missed count overdue, and a full count satisfies a meat count", () => {
    const sheets = [sheet("a", "2026-12-01", "full", {})];
    expect(countsDue("2026-12-17", sheets, s).meat.overdue).toBe(true);
    expect(countsDue("2026-12-17", sheets, s).full.overdue).toBe(false);
    expect(countsDue("2027-01-02", sheets, s).full.overdue).toBe(true);
    expect(countsDue("2026-12-17", [...sheets, sheet("b", "2026-12-16", "meat", {})], s).meat.overdue).toBe(false);
    // a meat count does not satisfy the monthly full count
    expect(countsDue("2027-01-02", [...sheets, sheet("b", "2026-12-16", "meat", {})], s).full.overdue).toBe(true);
  });
  it("treats a scheduled 31st as the last day of shorter months, and is configurable", () => {
    const d = countsDue("2027-02-28", [], { ...s, fullCountDays: [31] });
    expect(d.full.scheduled).toBe("2027-02-28");
    expect(countsDue("2026-12-10", [], { ...s, meatCountDays: [1, 10, 20] }).meat.scheduled).toBe("2026-12-10");
  });
});

describe("CSV count sheets", () => {
  const sheets = [sheet("a", "2026-12-01", "full", { beef1: 20, flour1: 30 })];
  const input = { products: [beef, flour], categories, vendors, sheets };
  it("downloads a sheet for the scope: meat only, or every product", () => {
    const meat = parseCsvRows(countSheetCsv({ ...input, scope: "meat", date: "2026-12-16" }));
    expect(meat).toHaveLength(2);
    expect(meat[1].slice(0, 2)).toEqual(["beef1", "Ground beef"]);
    expect(meat[1].slice(6, 9)).toEqual(["20", "2026-12-01", "2026-12-16"]);
    expect(parseCsvRows(countSheetCsv({ ...input, scope: "full", date: "2026-12-16" }))).toHaveLength(3);
  });
  it("reads the filled-in sheet back", () => {
    const csv = countSheetCsv({ ...input, scope: "full", date: "2026-12-16" });
    const lines = csv.trim().split(/\r?\n/);
    const filled = [lines[0], lines[1] + "12.5", lines[2] + "1040"].join("\n");
    const r = parseCountCsv(filled, [beef, flour]);
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual({ beef1: 12.5, flour1: 1040 });
    expect(r.date).toBe("2026-12-16");
  });
  it("matches by product name when there is no id, skips blanks, unknown and invalid rows", () => {
    const csv = "product,count\nground beef,8\nFlour,\nMystery item,4\nGround beef,abc\n";
    const r = parseCountCsv(csv, [beef, flour]);
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual({ beef1: 8 });
    expect(r.blank).toBe(1);
    expect(r.warnings.join(" ")).toMatch(/Mystery item/);
    expect(r.warnings.join(" ")).toMatch(/abc/);
  });
  it("rejects files with no count column or no counts", () => {
    expect(parseCountCsv("product,qty_x\nGround beef,3\n", [beef]).ok).toBe(false);
    expect(parseCountCsv("product,count\nGround beef,\n", [beef]).ok).toBe(false);
    expect(parseCountCsv("", [beef]).ok).toBe(false);
  });
  it("neutralizes spreadsheet formulas in exported text", () => {
    expect(toCsv([["=SUM(A1)", "ok", -3, "a,b"]])).toBe("'=SUM(A1),ok,-3,\"a,b\"\r\n");
  });
});

describe("order guide CSV", () => {
  it("lists only lines to order, grouped by vendor, with a total row", () => {
    const g = buildOrderGuide(guideInput());
    const rows = parseCsvRows(orderGuideCsv(g));
    expect(rows).toHaveLength(3);
    expect(rows[1].slice(0, 9)).toEqual(["Cascade", "2026-12-08", "Beef", "Ground beef", "10 lb chub", "lb", "5", "50", "50.00"]);
    expect(rows[1][9]).toBe("250.00");
    expect(rows[2][0]).toBe("TOTAL");
    expect(rows[2][9]).toBe("250.00");
  });
});

describe("invoice prices", () => {
  const inv = (price: number, date = "2026-12-04"): PostedInvoice => ({ id: `i${date}${price}`, supplier: "Cascade", invoiceNumber: "C-1", date, lines: [{ productId: "beef1", description: "Beef", baseQty: 20, baseUnitCost: price / 10 }] });
  it("updates the pack price and alerts at 5% or more", () => {
    const hit = applyInvoicePrices([beef], inv(52.5), 0.05);
    expect(hit.products[0].price).toBe(52.5);
    expect(hit.alerts).toHaveLength(1);
    expect(hit.alerts[0]).toMatchObject({ productId: "beef1", oldPrice: 50, newPrice: 52.5 });
    expect(hit.alerts[0].change).toBeCloseTo(0.05, 6);
    const miss = applyInvoicePrices([beef], inv(52.4), 0.05);
    expect(miss.products[0].price).toBe(52.4);
    expect(miss.alerts).toHaveLength(0);
  });
  it("does not alert on a decrease", () => {
    expect(applyInvoicePrices([beef], inv(40), 0.05).alerts).toHaveLength(0);
  });
  it("lists increases between the last two distinct invoice prices", () => {
    const alerts = priceAlertsFromInvoices([beef], [inv(50, "2026-11-01"), inv(50, "2026-11-08"), inv(53, "2026-11-15")], 0.05);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].change).toBeCloseTo(0.06, 6);
    expect(priceAlertsFromInvoices([beef], [inv(50, "2026-11-01"), inv(51, "2026-11-08")], 0.05)).toHaveLength(0);
  });
  it("flattens invoices to receipts", () => {
    expect(receiptsFromInvoices([inv(50)])).toEqual([{ invoiceId: "i2026-12-0450", date: "2026-12-04", productId: "beef1", qty: 20, unitCost: 5 }]);
  });
});

describe("forecast helpers", () => {
  it("averages the last four same-weekday actuals for each day of the week", () => {
    const days = flatDays("2026-11-01", "2026-12-06", 3000);
    expect(forecastWeekFromHistory(days, "2026-12-07")).toEqual({ sales: 21000, guests: 350 });
    expect(forecastWeekFromHistory([], "2026-12-07")).toEqual({ sales: 0, guests: 0 });
  });
  it("sums a labor-tracker style daily forecast", () => {
    expect(weekFromDailyForecast([{ value: 1000, covers: 20 }, { value: 2500.4, covers: 55 }])).toEqual({ sales: 3500, guests: 75 });
    expect(weekFromDailyForecast([{ value: 1000, covers: null }]).guests).toBeNull();
  });
});

describe("sanitizeSettings", () => {
  it("fills defaults and clamps junk", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ driver: "x", bufferMeat: -1, bufferOther: 9, fullCountDays: [0, 40, 15, 15], meatCountDays: "no", rateWindow: 99, priceAlertPct: "5" });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, bufferMeat: 0, bufferOther: 1, fullCountDays: [15], rateWindow: 12 });
  });
});
