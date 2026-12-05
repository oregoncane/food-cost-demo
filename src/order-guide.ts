/**
 * Weekly suggested order guide. Pure logic: no I/O, no framework imports, no dependencies.
 * Unit tested in the private repo (lib/order-guide.test.ts) and copied verbatim into the public demo
 * (src/order-guide.ts), like lib/invoices.ts.
 *
 * The model, in plain words
 * -------------------------
 *  - Products have a category. Meat-protein categories (beef, poultry, pork, seafood) are counted twice a
 *    month; everything else once a month. A full count covers every product, a meat count only the meats.
 *  - A count is the stock at the END of its date. Invoices dated after a count are "received since".
 *  - Usage in a count period = opening count + received (invoices dated inside the period) - closing count.
 *  - The usage RATE is usage per driver unit: per $1,000 of sales (default) or per guest. It pools the last
 *    few valid periods (sum of usage / sum of driver), so a 15-day meat period and a 30-day dry-goods period
 *    are comparable.
 *  - Estimated on hand today = last count + received since - rate x driver since the last count.
 *  - Suggested order = max(rate x driver over (days until delivery + the 7-day order week) x (1 + buffer),
 *    par minimum) - estimated on hand, rounded UP to whole packs, never negative.
 *  - Buffers: 10% for meat protein and 20% for everything else by default; editable globally and per category.
 */

/* ------------------------------------------------------------------ types */

export type Driver = "sales" | "guests";

export interface Category {
  id: string;
  name: string;
  /** Meat protein: counted twice monthly and uses the meat buffer. */
  isMeat: boolean;
  /** Per-category buffer (0.15 = 15%) overriding the global meat/other buffer. */
  buffer?: number | null;
}

export interface Vendor {
  id: string;
  name: string;
  /** Delivery weekday, 0 = Sunday ... 6 = Saturday. */
  deliveryDow: number;
}

export interface Product {
  id: string;
  name: string;
  categoryId: string;
  vendorId: string;
  /** The unit counts and usage are kept in (lb, each, qt, gal, ...). */
  unit: string;
  /** Count units in one pack (10 for a 10 lb case). Orders are rounded up to whole packs. */
  packSize: number;
  /** "10 lb case", "48 ct pack". */
  packLabel: string;
  /** Price per pack. */
  price: number;
  /** Par minimum: never plan to be below this many count units after the delivery. */
  parMin?: number | null;
  /** Typed usage rate (count units per $1,000 sales, or per guest) that overrides the measured rate. */
  rateOverride?: number | null;
}

export interface Settings {
  driver: Driver;
  /** Fractions: 0.10 = 10%. */
  bufferMeat: number;
  bufferOther: number;
  /** Days of the month a full count (all products) is scheduled. */
  fullCountDays: number[];
  /** Days of the month a meat-protein count is scheduled. */
  meatCountDays: number[];
  /** How many of the most recent valid count periods feed the usage rate. */
  rateWindow: number;
  /** Warn when an invoice price is at least this fraction above the current price (0.05 = 5%). */
  priceAlertPct: number;
}

export const DEFAULT_SETTINGS: Settings = {
  driver: "sales",
  bufferMeat: 0.1,
  bufferOther: 0.2,
  fullCountDays: [1],
  meatCountDays: [1, 16],
  rateWindow: 3,
  priceAlertPct: 0.05,
};

export interface DailyDriver {
  date: string;
  sales: number;
  guests: number;
}

export type CountScope = "full" | "meat";

export interface CountSheet {
  id: string;
  /** Business date; the count is the stock at the end of this day. */
  date: string;
  scope: CountScope;
  /** Counted quantity by product id, in each product's count unit. */
  lines: Record<string, number>;
  sample?: boolean;
}

/** One received product line of a posted invoice, already converted to the product's count unit. */
export interface Receipt {
  invoiceId: string;
  date: string;
  productId: string;
  qty: number;
  /** Cost per count unit. */
  unitCost: number;
}

export interface PostedInvoiceLine {
  productId: string;
  description: string;
  /** Quantity in count units. */
  baseQty: number;
  /** Cost per count unit. */
  baseUnitCost: number;
}

export interface PostedInvoice {
  id: string;
  supplier: string;
  invoiceNumber: string | null;
  date: string;
  lines: PostedInvoiceLine[];
  sample?: boolean;
}

export interface ForecastInput {
  /** Forecast sales for the order week ($). */
  sales: number;
  /** Forecast guests for the week; derived from sales and the recent average check when absent. */
  guests?: number | null;
  /** Forecast sales for the days until delivery; defaults to the weekly daily average x lead days. */
  leadSales?: number | null;
}

/* ------------------------------------------------------------------ dates */

const DAY_MS = 86_400_000;
export const isIsoDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
export const toDayNumber = (iso: string): number => Math.round(Date.parse(iso + "T00:00:00Z") / DAY_MS);
export const fromDayNumber = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number): string => fromDayNumber(toDayNumber(iso) + n);
export const daysBetween = (a: string, b: string): number => toDayNumber(b) - toDayNumber(a);
/** 0 = Sunday. */
export const weekdayOf = (iso: string): number => new Date(iso + "T00:00:00Z").getUTCDay();
const daysInMonth = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate();
const dayOfMonth = (iso: string) => Number(iso.slice(8, 10));
/** A scheduled day-of-month of 31 means "the last day" in shorter months. */
const isScheduled = (iso: string, days: number[]) => days.some((d) => Math.min(d, daysInMonth(iso)) === dayOfMonth(iso));

/** Days from `asOf` to the next delivery on `dow`: 1..7 (a delivery today is too late to order for). */
export function leadDaysTo(dow: number, asOf: string): number {
  return (((dow - weekdayOf(asOf)) % 7) + 7) % 7 || 7;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;
const EPS = 1e-9;

/* -------------------------------------------------------------- categories */

export const categoryOf = (p: Product, categories: Category[]): Category | undefined => categories.find((c) => c.id === p.categoryId);
export const isMeatProduct = (p: Product, categories: Category[]): boolean => categoryOf(p, categories)?.isMeat ?? false;

/** The buffer for a product: its category's own buffer, else the global meat or other buffer. */
export function bufferFor(p: Product, categories: Category[], s: Settings): number {
  const c = categoryOf(p, categories);
  if (c && typeof c.buffer === "number" && Number.isFinite(c.buffer) && c.buffer >= 0) return c.buffer;
  return c?.isMeat ? s.bufferMeat : s.bufferOther;
}

/* ------------------------------------------------------------------ driver */

const driverUnits = (d: DailyDriver, driver: Driver) => (driver === "sales" ? d.sales / 1000 : d.guests);

/**
 * Driver total over (fromExclusive, toInclusive]. Days with no sales row are filled with the average
 * of the 28 days of data before `toInclusive` and counted in `missing`.
 */
export function driverBetween(days: DailyDriver[], fromExclusive: string, toInclusive: string, driver: Driver): { value: number; missing: number; days: number } {
  const n = daysBetween(fromExclusive, toInclusive);
  if (n <= 0) return { value: 0, missing: 0, days: 0 };
  const byDate = new Map(days.map((d) => [d.date, d]));
  let sum = 0;
  let missing = 0;
  for (let i = 1; i <= n; i++) {
    const d = byDate.get(addDays(fromExclusive, i));
    if (d) sum += driverUnits(d, driver);
    else missing++;
  }
  if (missing > 0) {
    const trail: number[] = [];
    for (let i = 0; i < 28; i++) {
      const d = byDate.get(addDays(toInclusive, -i));
      if (d) trail.push(driverUnits(d, driver));
    }
    const avg = trail.length ? trail.reduce((a, b) => a + b, 0) / trail.length : 0;
    sum += avg * missing;
  }
  return { value: sum, missing, days: n };
}

/** Average check from the 28 days ending `asOf` (null when there are no guests). */
export function averageCheck(days: DailyDriver[], asOf: string): number | null {
  let sales = 0;
  let guests = 0;
  for (const d of days) {
    if (d.date <= asOf && daysBetween(d.date, asOf) < 28) {
      sales += d.sales;
      guests += d.guests;
    }
  }
  return guests > 0 ? sales / guests : null;
}

/**
 * A simple forecast for the 7 days starting at `weekStart`: for each weekday, the mean of the last four
 * same-weekday actuals before `weekStart`. (The full product uses the labor tracker's forecast.)
 */
export function forecastWeekFromHistory(days: DailyDriver[], weekStart: string): { sales: number; guests: number } {
  let sales = 0;
  let guests = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    const same = days.filter((d) => d.date < weekStart && weekdayOf(d.date) === weekdayOf(date)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
    if (!same.length) continue;
    sales += same.reduce((a, b) => a + b.sales, 0) / same.length;
    guests += same.reduce((a, b) => a + b.guests, 0) / same.length;
  }
  return { sales: Math.round(sales), guests: Math.round(guests) };
}

/** Sum a day-by-day forecast (the labor tracker forecast has `value` and `covers` per day) into a week. */
export function weekFromDailyForecast(points: { value?: number; sales?: number; covers?: number | null; guests?: number | null }[]): { sales: number; guests: number | null } {
  let sales = 0;
  let guests = 0;
  let haveGuests = true;
  for (const p of points) {
    sales += p.value ?? p.sales ?? 0;
    const g = p.covers ?? p.guests;
    if (g == null) haveGuests = false;
    else guests += g;
  }
  return { sales: Math.round(sales), guests: haveGuests && points.length ? Math.round(guests) : null };
}

/* ------------------------------------------------------------ counts/usage */

export type ProductCount = { date: string; qty: number; sheetId: string; scope: CountScope };

/** All counts of one product, oldest first. Two sheets on one date: the later sheet in the list wins. */
export function productCounts(sheets: CountSheet[], productId: string): ProductCount[] {
  const byDate = new Map<string, ProductCount>();
  for (const s of [...sheets].sort((a, b) => a.date.localeCompare(b.date))) {
    const q = s.lines[productId];
    if (typeof q === "number" && Number.isFinite(q) && q >= 0) byDate.set(s.date, { date: s.date, qty: q, sheetId: s.id, scope: s.scope });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export interface UsagePeriod {
  from: string;
  to: string;
  days: number;
  open: number;
  received: number;
  close: number;
  /** open + received - close. */
  usage: number;
  /** Driver units in the period ($1,000s of sales, or guests). */
  driver: number;
  /** usage / driver. */
  rate: number | null;
  /** false when usage is negative or there is no driver: left out of the rate. */
  valid: boolean;
  flag?: string;
  missingDays: number;
}

export const receivedBetween = (receipts: Receipt[], productId: string, fromExclusive: string | null, toInclusive: string): number => {
  let q = 0;
  for (const r of receipts) {
    if (r.productId !== productId || r.date > toInclusive) continue;
    if (fromExclusive !== null && r.date <= fromExclusive) continue;
    q += r.qty;
  }
  return round4(q);
};

/** Usage for every pair of consecutive counts of a product. */
export function usagePeriods(productId: string, sheets: CountSheet[], receipts: Receipt[], days: DailyDriver[], driver: Driver): UsagePeriod[] {
  const counts = productCounts(sheets, productId);
  const out: UsagePeriod[] = [];
  for (let i = 1; i < counts.length; i++) {
    const a = counts[i - 1];
    const b = counts[i];
    const received = receivedBetween(receipts, productId, a.date, b.date);
    const usage = round4(a.qty + received - b.qty);
    const drv = driverBetween(days, a.date, b.date, driver);
    let flag: string | undefined;
    if (usage < 0) flag = "Closing count is higher than opening plus received. Recount or add a missing invoice.";
    else if (drv.value <= 0) flag = "No sales data in this period.";
    out.push({
      from: a.date,
      to: b.date,
      days: drv.days,
      open: a.qty,
      received,
      close: b.qty,
      usage,
      driver: round4(drv.value),
      rate: drv.value > 0 && usage >= 0 ? usage / drv.value : null,
      valid: usage >= 0 && drv.value > 0,
      flag,
      missingDays: drv.missing,
    });
  }
  return out;
}

export type RateSource = "counts" | "manual" | "none";

/** Usage rate per driver unit: the typed override, else the pooled rate of the last `rateWindow` valid periods. */
export function usageRate(periods: UsagePeriod[], p: Product, s: Settings): { rate: number | null; source: RateSource; periods: number } {
  if (typeof p.rateOverride === "number" && p.rateOverride > 0) return { rate: p.rateOverride, source: "manual", periods: 0 };
  const valid = periods.filter((x) => x.valid).slice(-Math.max(1, s.rateWindow));
  if (!valid.length) return { rate: null, source: "none", periods: 0 };
  const usage = valid.reduce((a, b) => a + b.usage, 0);
  const drv = valid.reduce((a, b) => a + b.driver, 0);
  return { rate: drv > 0 ? usage / drv : null, source: "counts", periods: valid.length };
}

/* ----------------------------------------------------------- count cadence */

export interface CountDue {
  scope: CountScope;
  /** Most recent scheduled date on or before asOf. */
  scheduled: string | null;
  /** Next scheduled date after asOf. */
  next: string | null;
  lastCounted: string | null;
  /** True when the most recent scheduled count has not been done. */
  overdue: boolean;
  daysSinceLast: number | null;
}

function scheduledBefore(daysOfMonth: number[], asOf: string): string | null {
  for (let i = 0; i <= 62; i++) {
    const d = addDays(asOf, -i);
    if (isScheduled(d, daysOfMonth)) return d;
  }
  return null;
}
function scheduledAfter(daysOfMonth: number[], asOf: string): string | null {
  for (let i = 1; i <= 62; i++) {
    const d = addDays(asOf, i);
    if (isScheduled(d, daysOfMonth)) return d;
  }
  return null;
}

/** Which scheduled counts are done, overdue or coming. A full count satisfies a meat count; not the other way round. */
export function countsDue(asOf: string, sheets: CountSheet[], s: Settings): { full: CountDue; meat: CountDue } {
  const lastOf = (scope: CountScope | "any") => sheets.filter((x) => x.date <= asOf && (scope === "any" || x.scope === scope)).map((x) => x.date).sort().pop() ?? null;
  const mk = (scope: CountScope, daysOfMonth: number[], last: string | null): CountDue => {
    const scheduled = scheduledBefore(daysOfMonth, asOf);
    return {
      scope,
      scheduled,
      next: scheduledAfter(daysOfMonth, asOf),
      lastCounted: last,
      overdue: scheduled !== null && (last === null || last < scheduled),
      daysSinceLast: last === null ? null : daysBetween(last, asOf),
    };
  };
  return { full: mk("full", s.fullCountDays, lastOf("full")), meat: mk("meat", s.meatCountDays, lastOf("any")) };
}

/** Products a count sheet of this scope covers. */
export const productsForScope = (products: Product[], categories: Category[], scope: CountScope): Product[] =>
  scope === "full" ? products : products.filter((p) => isMeatProduct(p, categories));

/* ------------------------------------------------------------- order guide */

export type LineStatus = "order" | "stocked" | "needs_count";

export interface OrderLine {
  productId: string;
  name: string;
  categoryId: string;
  categoryName: string;
  isMeat: boolean;
  vendorId: string;
  vendorName: string;
  unit: string;
  packSize: number;
  packLabel: string;
  price: number;
  buffer: number;
  rate: number | null;
  rateSource: RateSource;
  ratePeriods: number;
  lastCountDate: string | null;
  lastCount: number | null;
  /** Received since the last count. */
  received: number;
  /** Estimated use since the last count (rate x driver). */
  estUsage: number;
  /** Estimated on hand today, never below zero. */
  onHand: number | null;
  leadDays: number;
  coverDays: number;
  /** Expected use over the cover period, before the buffer. */
  demand: number;
  /** demand x (1 + buffer), or the par minimum when that is higher. */
  target: number;
  parMin: number | null;
  parBound: boolean;
  need: number;
  packs: number;
  /** packs x packSize, in count units. */
  qty: number;
  cost: number;
  status: LineStatus;
  flags: string[];
}

export interface VendorGroup {
  vendor: Vendor;
  deliveryDate: string;
  leadDays: number;
  lines: OrderLine[];
  /** Lines with packs > 0. */
  orderLines: OrderLine[];
  total: number;
}

export interface OrderGuide {
  asOf: string;
  driver: Driver;
  /** Driver units for the order week and the days until delivery per vendor are in the lines. */
  weekDriver: number;
  weekSales: number;
  weekGuests: number;
  groups: VendorGroup[];
  lines: OrderLine[];
  totals: { cost: number; meatCost: number; otherCost: number; orderLines: number; packs: number; needsCount: number };
  due: { full: CountDue; meat: CountDue };
  warnings: string[];
}

export interface GuideInput {
  asOf: string;
  products: Product[];
  categories: Category[];
  vendors: Vendor[];
  sheets: CountSheet[];
  receipts: Receipt[];
  days: DailyDriver[];
  settings: Settings;
  forecast: ForecastInput;
}

const STALE_MEAT_DAYS = 21;
const STALE_OTHER_DAYS = 45;

export function buildOrderGuide(input: GuideInput): OrderGuide {
  const { asOf, products, categories, vendors, sheets, receipts, days, settings, forecast } = input;
  const warnings: string[] = [];
  const sales = Math.max(0, Number.isFinite(forecast.sales) ? forecast.sales : 0);
  const check = averageCheck(days, asOf);
  const guests = forecast.guests != null && forecast.guests >= 0 ? forecast.guests : check ? sales / check : 0;
  if (settings.driver === "guests" && forecast.guests == null && !check) warnings.push("No guest history, so forecast guests could not be derived. Enter forecast guests.");
  const weekDriver = settings.driver === "sales" ? sales / 1000 : guests;
  const dailyDriver = weekDriver / 7;
  const leadDriverOverride =
    forecast.leadSales != null && forecast.leadSales >= 0 ? (settings.driver === "sales" ? forecast.leadSales / 1000 : check ? forecast.leadSales / check : null) : null;

  const lines: OrderLine[] = [];
  let missingSalesDays = 0;
  for (const p of products) {
    const cat = categoryOf(p, categories);
    const vendor = vendors.find((v) => v.id === p.vendorId);
    const lead = leadDaysTo(vendor?.deliveryDow ?? 1, asOf);
    const periods = usagePeriods(p.id, sheets, receipts, days, settings.driver);
    const { rate, source, periods: nPeriods } = usageRate(periods, p, settings);
    const counts = productCounts(sheets, p.id).filter((c) => c.date <= asOf);
    const last = counts[counts.length - 1] ?? null;
    const buffer = bufferFor(p, categories, settings);
    const flags: string[] = [];
    const isMeat = cat?.isMeat ?? false;

    let received = 0;
    let estUsage = 0;
    let onHand: number | null = null;
    if (last) {
      received = receivedBetween(receipts, p.id, last.date, asOf);
      const drv = driverBetween(days, last.date, asOf, settings.driver);
      missingSalesDays = Math.max(missingSalesDays, drv.missing);
      estUsage = rate === null ? 0 : rate * drv.value;
      const raw = last.qty + received - estUsage;
      if (raw < 0 && rate !== null) flags.push("Estimated stock fell below zero. An invoice may be missing, or recount.");
      onHand = Math.max(0, raw);
      const age = daysBetween(last.date, asOf);
      if (age > (isMeat ? STALE_MEAT_DAYS : STALE_OTHER_DAYS)) flags.push(`Last counted ${age} days ago.`);
    } else {
      flags.push("Never counted. Count it to get a suggestion.");
    }
    const latest = periods[periods.length - 1];
    if (latest && !latest.valid && latest.flag) flags.push(latest.flag);
    if (last && rate === null) flags.push("No usage rate yet (needs two counts). Using par only.");

    const coverDays = lead + 7;
    const leadDriver = leadDriverOverride ?? dailyDriver * lead;
    const demand = rate === null ? 0 : rate * (weekDriver + leadDriver);
    const parMin = typeof p.parMin === "number" && p.parMin > 0 ? p.parMin : null;
    const buffered = demand * (1 + buffer);
    const parBound = parMin !== null && parMin > buffered + EPS;
    const target = parBound ? parMin! : buffered;
    const need = onHand === null ? 0 : Math.max(0, target - onHand);
    const packSize = p.packSize > 0 ? p.packSize : 1;
    const packs = need > EPS ? Math.ceil(need / packSize - EPS) : 0;
    const qty = round4(packs * packSize);
    const status: LineStatus = onHand === null ? "needs_count" : packs > 0 ? "order" : "stocked";

    lines.push({
      productId: p.id,
      name: p.name,
      categoryId: p.categoryId,
      categoryName: cat?.name ?? "Other",
      isMeat,
      vendorId: p.vendorId,
      vendorName: vendor?.name ?? "No vendor",
      unit: p.unit,
      packSize,
      packLabel: p.packLabel,
      price: p.price,
      buffer,
      rate,
      rateSource: source,
      ratePeriods: nPeriods,
      lastCountDate: last?.date ?? null,
      lastCount: last?.qty ?? null,
      received,
      estUsage: round4(estUsage),
      onHand: onHand === null ? null : round4(onHand),
      leadDays: lead,
      coverDays,
      demand: round4(demand),
      target: round4(target),
      parMin,
      parBound,
      need: round4(need),
      packs,
      qty,
      cost: round2(packs * p.price),
      status,
      flags,
    });
  }
  if (missingSalesDays > 0) warnings.push(`${missingSalesDays} day${missingSalesDays === 1 ? "" : "s"} since a count have no sales row; the recent average was used.`);

  const catIndex = new Map(categories.map((c, i) => [c.id, i]));
  const sortLines = (a: OrderLine, b: OrderLine) => (catIndex.get(a.categoryId) ?? 99) - (catIndex.get(b.categoryId) ?? 99) || a.name.localeCompare(b.name);
  const groups: VendorGroup[] = [];
  const vendorIds = [...vendors.map((v) => v.id), ...new Set(lines.map((l) => l.vendorId).filter((id) => !vendors.some((v) => v.id === id)))];
  for (const id of vendorIds) {
    const vLines = lines.filter((l) => l.vendorId === id).sort(sortLines);
    if (!vLines.length) continue;
    const vendor = vendors.find((v) => v.id === id) ?? { id, name: "No vendor", deliveryDow: 1 };
    const lead = leadDaysTo(vendor.deliveryDow, asOf);
    const orderLines = vLines.filter((l) => l.packs > 0);
    groups.push({ vendor, deliveryDate: addDays(asOf, lead), leadDays: lead, lines: vLines, orderLines, total: round2(orderLines.reduce((a, l) => a + l.cost, 0)) });
  }
  const ordered = lines.filter((l) => l.packs > 0);
  const meatCost = round2(ordered.filter((l) => l.isMeat).reduce((a, l) => a + l.cost, 0));
  const cost = round2(ordered.reduce((a, l) => a + l.cost, 0));
  return {
    asOf,
    driver: settings.driver,
    weekDriver,
    weekSales: sales,
    weekGuests: guests,
    groups,
    lines,
    totals: { cost, meatCost, otherCost: round2(cost - meatCost), orderLines: ordered.length, packs: ordered.reduce((a, l) => a + l.packs, 0), needsCount: lines.filter((l) => l.status === "needs_count").length },
    due: countsDue(asOf, sheets, settings),
    warnings,
  };
}

/* ---------------------------------------------------------------- invoices */

export const receiptsFromInvoices = (invoices: PostedInvoice[]): Receipt[] =>
  invoices.flatMap((inv) => inv.lines.map((l) => ({ invoiceId: inv.id, date: inv.date, productId: l.productId, qty: l.baseQty, unitCost: l.baseUnitCost })));

export const priceChangeFrac = (oldPrice: number, newPrice: number): number | null => (oldPrice > 0 ? (newPrice - oldPrice) / oldPrice : null);

export interface PriceAlert {
  productId: string;
  name: string;
  oldPrice: number;
  newPrice: number;
  /** 0.08 = up 8%. */
  change: number;
  invoiceNumber: string | null;
  date: string;
}

/**
 * Apply an invoice's prices to the catalog (last price wins; the pack price is the count-unit cost x pack
 * size) and report increases at or above the alert threshold.
 */
export function applyInvoicePrices(products: Product[], inv: PostedInvoice, alertPct: number): { products: Product[]; alerts: PriceAlert[] } {
  const alerts: PriceAlert[] = [];
  const next = products.map((p) => {
    const lines = inv.lines.filter((l) => l.productId === p.id);
    if (!lines.length) return p;
    const last = lines[lines.length - 1];
    const price = round2(last.baseUnitCost * p.packSize);
    const change = priceChangeFrac(p.price, price);
    if (change !== null && change >= alertPct - EPS && price > p.price) alerts.push({ productId: p.id, name: p.name, oldPrice: p.price, newPrice: price, change, invoiceNumber: inv.invoiceNumber, date: inv.date });
    return { ...p, price };
  });
  return { products: next, alerts };
}

/**
 * Price increases at or above the threshold between each product's last two distinct invoice prices.
 * Used for the alert list on a catalog that was already updated from its invoices.
 */
export function priceAlertsFromInvoices(products: Product[], invoices: PostedInvoice[], alertPct: number): PriceAlert[] {
  const sorted = [...invoices].sort((a, b) => a.date.localeCompare(b.date));
  const out: PriceAlert[] = [];
  for (const p of products) {
    const seen: { price: number; inv: PostedInvoice }[] = [];
    for (const inv of sorted) {
      for (const l of inv.lines) if (l.productId === p.id) seen.push({ price: round2(l.baseUnitCost * p.packSize), inv });
    }
    const distinct = seen.filter((s, i) => i === 0 || Math.abs(s.price - seen[i - 1].price) > 0.004);
    if (distinct.length < 2) continue;
    const a = distinct[distinct.length - 2];
    const b = distinct[distinct.length - 1];
    const change = priceChangeFrac(a.price, b.price);
    if (change !== null && change >= alertPct - EPS) out.push({ productId: p.id, name: p.name, oldPrice: a.price, newPrice: b.price, change, invoiceNumber: b.inv.invoiceNumber, date: b.inv.date });
  }
  return out.sort((x, y) => y.change - x.change);
}

/* --------------------------------------------------------------------- CSV */

/** RFC 4180-style CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

/** CSV text with quoting; cells that start with = + - @ are prefixed so spreadsheets do not run them as formulas. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export const COUNT_SHEET_HEADER = ["product_id", "product", "category", "vendor", "unit", "pack", "last_count", "last_count_date", "count_date", "count"];

/** A count sheet to fill in: one row per product in scope, `count` left blank. */
export function countSheetCsv(input: { products: Product[]; categories: Category[]; vendors: Vendor[]; sheets: CountSheet[]; scope: CountScope; date: string }): string {
  const rows: (string | number | null)[][] = [COUNT_SHEET_HEADER];
  const list = productsForScope(input.products, input.categories, input.scope);
  const catIndex = new Map(input.categories.map((c, i) => [c.id, i]));
  const sorted = [...list].sort((a, b) => (catIndex.get(a.categoryId) ?? 99) - (catIndex.get(b.categoryId) ?? 99) || a.name.localeCompare(b.name));
  for (const p of sorted) {
    const last = productCounts(input.sheets, p.id).pop();
    rows.push([p.id, p.name, categoryOf(p, input.categories)?.name ?? "", input.vendors.find((v) => v.id === p.vendorId)?.name ?? "", p.unit, p.packLabel, last?.qty ?? "", last?.date ?? "", input.date, ""]);
  }
  return toCsv(rows);
}

const COUNT_ALIASES: Record<string, string[]> = {
  id: ["product_id", "id", "sku", "item_id"],
  name: ["product", "name", "item", "description", "product_name"],
  count: ["count", "counted", "qty", "quantity", "on_hand", "ending", "closing", "closing_count"],
  date: ["count_date", "date", "counted_on"],
};

export interface CountCsvResult {
  ok: boolean;
  error?: string;
  lines: Record<string, number>;
  date: string | null;
  matched: number;
  blank: number;
  warnings: string[];
}

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const parseDate = (v: string | undefined): string | null => {
  const t = (v ?? "").trim();
  if (isIsoDate(t)) return t;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) {
    const iso = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    return isIsoDate(iso) ? iso : null;
  }
  return null;
};

/** Read a filled count sheet (our template, or any CSV with a product and a count column). */
export function parseCountCsv(text: string, products: Product[]): CountCsvResult {
  const fail = (error: string): CountCsvResult => ({ ok: false, error, lines: {}, date: null, matched: 0, blank: 0, warnings: [] });
  const rows = parseCsvRows(text);
  if (rows.length < 2) return fail("The CSV needs a header row and at least one product.");
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const col: Record<string, number> = {};
  for (const [field, names] of Object.entries(COUNT_ALIASES)) {
    const idx = header.findIndex((h) => names.includes(h));
    if (idx >= 0) col[field] = idx;
  }
  if (col.count === undefined) return fail('Missing a "count" column. Download a count sheet to see the expected columns.');
  if (col.id === undefined && col.name === undefined) return fail('Missing a "product_id" or "product" column.');
  const byId = new Map(products.map((p) => [p.id, p]));
  const byName = new Map(products.map((p) => [normName(p.name), p]));
  const lines: Record<string, number> = {};
  const warnings: string[] = [];
  let blank = 0;
  let date: string | null = null;
  rows.slice(1).forEach((r, i) => {
    const rowNo = i + 2;
    if (!date && col.date !== undefined) date = parseDate(r[col.date]);
    const id = col.id !== undefined ? r[col.id]?.trim() : "";
    const name = col.name !== undefined ? r[col.name]?.trim() : "";
    const p = (id && byId.get(id)) || (name && byName.get(normName(name))) || null;
    const raw = (r[col.count] ?? "").replace(/[,\s]/g, "");
    if (!p) {
      warnings.push(`Row ${rowNo}: "${name || id}" is not in the catalog and was skipped.`);
      return;
    }
    if (raw === "") {
      blank++;
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) {
      warnings.push(`Row ${rowNo}: "${r[col.count]}" is not a valid count for ${p.name} and was skipped.`);
      return;
    }
    if (p.id in lines) warnings.push(`Row ${rowNo}: ${p.name} appears twice. The last value was used.`);
    lines[p.id] = n;
  });
  const matched = Object.keys(lines).length;
  if (matched === 0) return { ok: false, error: "No counts were found. Fill in the count column and upload again.", lines, date, matched, blank, warnings };
  return { ok: true, lines, date, matched, blank, warnings };
}

export const ORDER_CSV_HEADER = ["vendor", "delivery_date", "category", "product", "pack", "unit", "order_packs", "order_qty", "price_per_pack", "est_cost", "est_on_hand", "target_stock", "buffer_pct"];

/** The suggested order as CSV: one row per product to order, grouped by vendor, with a total row. */
export function orderGuideCsv(guide: OrderGuide): string {
  const rows: (string | number | null)[][] = [ORDER_CSV_HEADER];
  for (const g of guide.groups) {
    for (const l of g.orderLines) rows.push([g.vendor.name, g.deliveryDate, l.categoryName, l.name, l.packLabel, l.unit, l.packs, round2(l.qty), l.price.toFixed(2), l.cost.toFixed(2), l.onHand === null ? "" : round2(l.onHand), round2(l.target), Math.round(l.buffer * 100)]);
  }
  rows.push(["TOTAL", "", "", "", "", "", guide.totals.packs, "", "", guide.totals.cost.toFixed(2), "", "", ""]);
  return toCsv(rows);
}

/* --------------------------------------------------------------- sanitizers */

const num = (x: unknown, lo = 0, hi = 1e9, fallback = 0) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback);

/** Fill missing settings and clamp junk (saved state and links are untrusted). */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Settings>;
  const days = (v: unknown, fb: number[]) => {
    const list = Array.isArray(v) ? v.filter((d): d is number => typeof d === "number" && Number.isInteger(d) && d >= 1 && d <= 31) : [];
    return list.length ? [...new Set(list)].sort((a, b) => a - b).slice(0, 6) : fb;
  };
  return {
    driver: r.driver === "guests" ? "guests" : "sales",
    bufferMeat: num(r.bufferMeat, 0, 1, DEFAULT_SETTINGS.bufferMeat),
    bufferOther: num(r.bufferOther, 0, 1, DEFAULT_SETTINGS.bufferOther),
    fullCountDays: days(r.fullCountDays, DEFAULT_SETTINGS.fullCountDays),
    meatCountDays: days(r.meatCountDays, DEFAULT_SETTINGS.meatCountDays),
    rateWindow: Math.round(num(r.rateWindow, 1, 12, DEFAULT_SETTINGS.rateWindow)),
    priceAlertPct: num(r.priceAlertPct, 0, 1, DEFAULT_SETTINGS.priceAlertPct),
  };
}
