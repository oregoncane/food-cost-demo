/**
 * Order guide demo state: one object kept in localStorage (so the phone count page and the desk page
 * share it) and exposed through useSyncExternalStore. All the math lives in order-guide.ts.
 */
import { useSyncExternalStore } from "react";
import {
  type Category,
  type CountSheet,
  type DailyDriver,
  type PostedInvoice,
  type PriceAlert,
  type Product,
  type Settings,
  type Vendor,
  DEFAULT_SETTINGS,
  applyInvoicePrices,
  buildOrderGuide,
  isIsoDate,
  receiptsFromInvoices,
  sanitizeSettings,
} from "./order-guide";
import { buildOrderGuideSample, type OrderGuideSample, type PendingInvoice } from "./sample-order-guide";

export interface GuideState {
  v: 1;
  asOf: string;
  categories: Category[];
  vendors: Vendor[];
  products: Product[];
  days: DailyDriver[];
  sheets: CountSheet[];
  invoices: PostedInvoice[];
  settings: Settings;
  /** Forecast sales for the order week ($), typed by the user. */
  forecastSales: number;
  forecastGuests: number | null;
  leadSales: number | null;
  /** Remembered "supplier description -> product id" matches. */
  aliases: Record<string, string>;
  /** The unposted sample invoice for the Invoices tab; null once posted. */
  pendingInvoice: PendingInvoice | null;
}

const KEY = "food-cost-demo.order-guide.v1";
let sample: OrderGuideSample | null = null;
const getSample = () => (sample ??= buildOrderGuideSample());

export function freshState(): GuideState {
  const s = getSample();
  return {
    v: 1,
    asOf: s.asOf,
    categories: s.categories,
    vendors: s.vendors,
    products: s.products,
    days: s.days,
    sheets: s.sheets,
    invoices: s.invoices,
    settings: DEFAULT_SETTINGS,
    forecastSales: s.forecastSales,
    forecastGuests: null,
    leadSales: null,
    aliases: {},
    pendingInvoice: s.pendingInvoice,
  };
}

const isArr = (x: unknown): x is unknown[] => Array.isArray(x);
const numOrNull = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);

/** Read saved state; anything malformed falls back to the sample so a bad save can never break the page. */
export function parseSaved(raw: string | null): GuideState {
  const base = freshState();
  if (!raw) return base;
  try {
    const r = JSON.parse(raw) as Partial<GuideState>;
    if (r.v !== 1 || !isArr(r.products) || !isArr(r.categories) || !isArr(r.vendors) || !isArr(r.sheets) || !isArr(r.invoices) || !isArr(r.days)) return base;
    if (!r.products.length || !isIsoDate(r.asOf)) return base;
    return {
      ...base,
      asOf: r.asOf,
      products: r.products as Product[],
      categories: r.categories as Category[],
      vendors: r.vendors as Vendor[],
      sheets: r.sheets as CountSheet[],
      invoices: r.invoices as PostedInvoice[],
      days: r.days as DailyDriver[],
      settings: sanitizeSettings(r.settings),
      forecastSales: numOrNull(r.forecastSales) ?? base.forecastSales,
      forecastGuests: numOrNull(r.forecastGuests),
      leadSales: numOrNull(r.leadSales),
      aliases: r.aliases && typeof r.aliases === "object" ? (r.aliases as Record<string, string>) : {},
      pendingInvoice: r.pendingInvoice === null ? null : base.pendingInvoice,
    };
  } catch {
    return base;
  }
}

let state: GuideState | null = null;
const listeners = new Set<() => void>();

function load(): GuideState {
  if (state) return state;
  let raw: string | null = null;
  try {
    raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
  } catch {
    raw = null;
  }
  state = parseSaved(raw);
  return state;
}

function commit(next: GuideState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode or full: keep working in memory */
  }
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      state = parseSaved(e.newValue);
      listeners.forEach((l) => l());
    }
  });
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const useGuideState = (): GuideState => useSyncExternalStore(subscribe, load, () => freshState());
export const getGuideState = load;

/* ------------------------------------------------------------------ actions */

export const guideActions = {
  update(patch: Partial<GuideState> | ((s: GuideState) => Partial<GuideState>)) {
    const cur = load();
    commit({ ...cur, ...(typeof patch === "function" ? patch(cur) : patch) });
  },
  reset() {
    commit(freshState());
  },
  setSettings(patch: Partial<Settings>) {
    guideActions.update((s) => ({ settings: sanitizeSettings({ ...s.settings, ...patch }) }));
  },
  setCategory(id: string, patch: Partial<Category>) {
    guideActions.update((s) => ({ categories: s.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  },
  setProduct(id: string, patch: Partial<Product>) {
    guideActions.update((s) => ({ products: s.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  },
  setVendor(id: string, patch: Partial<Vendor>) {
    guideActions.update((s) => ({ vendors: s.vendors.map((v) => (v.id === id ? { ...v, ...patch } : v)) }));
  },
  /** Save a count sheet; a sheet for the same date and scope is replaced. */
  saveSheet(sheet: CountSheet) {
    guideActions.update((s) => ({ sheets: [...s.sheets.filter((x) => !(x.date === sheet.date && x.scope === sheet.scope)), sheet].sort((a, b) => a.date.localeCompare(b.date)) }));
  },
  deleteSheet(id: string) {
    guideActions.update((s) => ({ sheets: s.sheets.filter((x) => x.id !== id) }));
  },
  /** Post an invoice: add it to received, update pack prices, and keep any price alerts. */
  postInvoice(inv: PostedInvoice, aliases: Record<string, string> = {}): PriceAlert[] {
    let alerts: PriceAlert[] = [];
    guideActions.update((s) => {
      const applied = applyInvoicePrices(s.products, inv, s.settings.priceAlertPct);
      alerts = applied.alerts;
      const isPending = s.pendingInvoice && s.pendingInvoice.invoiceNumber === inv.invoiceNumber && s.pendingInvoice.supplier === inv.supplier;
      return {
        products: applied.products,
        invoices: [...s.invoices, inv],
        aliases: { ...s.aliases, ...aliases },
        pendingInvoice: isPending ? null : s.pendingInvoice,
      };
    });
    return alerts;
  },
  deleteInvoice(id: string) {
    guideActions.update((s) => ({ invoices: s.invoices.filter((x) => x.id !== id) }));
  },
};

/** The guide for the current state. */
export const guideFor = (s: GuideState) =>
  buildOrderGuide({
    asOf: s.asOf,
    products: s.products,
    categories: s.categories,
    vendors: s.vendors,
    sheets: s.sheets,
    receipts: receiptsFromInvoices(s.invoices),
    days: s.days,
    settings: s.settings,
    forecast: { sales: s.forecastSales, guests: s.forecastGuests, leadSales: s.leadSales },
  });
