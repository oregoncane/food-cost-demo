/**
 * Pure invoice helpers: pack-size parsing, unit conversion, fuzzy ingredient
 * matching, CSV parsing, and review-line building. No I/O and no imports, so
 * it is unit tested here and copied verbatim into the public standalone demo.
 *
 * Terminology:
 *  - "purchase unit": what the supplier sells (a 10 lb case, a 48-count bag).
 *  - "base unit": the ingredient's unit in our ledger (lb, each, qt, head).
 *  - Invoice quantity is in purchase units; unit price is per purchase unit.
 */

export interface InvoiceLine {
  description: string;
  /** Pack text such as "10 lb", "4/5 lb", "24 ct". Optional; also searched in the description. */
  pack?: string | null;
  /** Number of purchase units (cases, bags, lb, ...). */
  quantity: number;
  /** Purchase unit such as "case", "lb", "each". Optional. */
  unit?: string | null;
  /** Price per purchase unit. */
  unitPrice: number;
  /** Extended (line total). Optional; computed from quantity x unitPrice when absent. */
  extended?: number | null;
}

export interface ParsedInvoice {
  supplier: string;
  invoiceNumber?: string | null;
  /** ISO date YYYY-MM-DD. */
  invoiceDate?: string | null;
  lines: InvoiceLine[];
}

export interface MatchableIngredient {
  id: string;
  name: string;
  baseUnit: string;
}

/* ------------------------------------------------------------------ units */

type UnitKind = "weight" | "volume" | "count" | "container";
interface UnitDef {
  kind: UnitKind;
  /** Multiplier into the kind's reference unit (weight: lb, volume: qt, count: each). */
  factor: number;
}

const UNIT_TABLE: Record<string, UnitDef> = {
  lb: { kind: "weight", factor: 1 },
  lbs: { kind: "weight", factor: 1 },
  "#": { kind: "weight", factor: 1 },
  pound: { kind: "weight", factor: 1 },
  pounds: { kind: "weight", factor: 1 },
  oz: { kind: "weight", factor: 1 / 16 },
  ounce: { kind: "weight", factor: 1 / 16 },
  ounces: { kind: "weight", factor: 1 / 16 },
  kg: { kind: "weight", factor: 2.2046226 },
  g: { kind: "weight", factor: 0.0022046226 },
  qt: { kind: "volume", factor: 1 },
  quart: { kind: "volume", factor: 1 },
  quarts: { kind: "volume", factor: 1 },
  gal: { kind: "volume", factor: 4 },
  gallon: { kind: "volume", factor: 4 },
  gallons: { kind: "volume", factor: 4 },
  pt: { kind: "volume", factor: 0.5 },
  pint: { kind: "volume", factor: 0.5 },
  pints: { kind: "volume", factor: 0.5 },
  cup: { kind: "volume", factor: 0.25 },
  cups: { kind: "volume", factor: 0.25 },
  l: { kind: "volume", factor: 1.0566882 },
  liter: { kind: "volume", factor: 1.0566882 },
  liters: { kind: "volume", factor: 1.0566882 },
  litre: { kind: "volume", factor: 1.0566882 },
  litres: { kind: "volume", factor: 1.0566882 },
  ml: { kind: "volume", factor: 0.0010566882 },
  each: { kind: "count", factor: 1 },
  ea: { kind: "count", factor: 1 },
  ct: { kind: "count", factor: 1 },
  count: { kind: "count", factor: 1 },
  pc: { kind: "count", factor: 1 },
  pcs: { kind: "count", factor: 1 },
  piece: { kind: "count", factor: 1 },
  pieces: { kind: "count", factor: 1 },
  head: { kind: "count", factor: 1 },
  heads: { kind: "count", factor: 1 },
  bun: { kind: "count", factor: 1 },
  dz: { kind: "count", factor: 12 },
  doz: { kind: "count", factor: 12 },
  dozen: { kind: "count", factor: 12 },
  case: { kind: "container", factor: 1 },
  cs: { kind: "container", factor: 1 },
  bag: { kind: "container", factor: 1 },
  box: { kind: "container", factor: 1 },
  tub: { kind: "container", factor: 1 },
  pack: { kind: "container", factor: 1 },
  pk: { kind: "container", factor: 1 },
};

const cleanUnit = (raw?: string | null): string => (raw ?? "").trim().toLowerCase().replace(/\.$/, "");

/** Look up a unit by name; returns null for unknown units. */
export function unitInfo(raw?: string | null): (UnitDef & { name: string }) | null {
  const key = cleanUnit(raw);
  const def = UNIT_TABLE[key];
  return def ? { ...def, name: key } : null;
}

/** Convert between two measurable units of the same kind (weight, volume or count); null otherwise. */
export function convertUnits(quantity: number, from: string, to: string): number | null {
  const a = unitInfo(from);
  const b = unitInfo(to);
  if (!a || !b || a.kind !== b.kind || a.kind === "container") return null;
  return (quantity * a.factor) / b.factor;
}

export const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

/* ------------------------------------------------------------------ packs */

export interface ParsedPack {
  /** Units per case, e.g. 4 in "4/5 lb". 1 for a plain "10 lb". */
  count: number;
  /** Size of each unit, e.g. 5 in "4/5 lb". */
  size: number;
  /** Unit as written, lowercased (lb, oz, ct, qt, #, ...). */
  unit: string;
  /** count x size in `unit`. */
  total: number;
}

const UNIT_ALT = "(?:#|(?:lbs?|pounds?|oz|ounces?|kg|g|qt|quarts?|gal|gallons?|pt|pints?|l|liters?|litres?|ml|cups?|ct|count|ea|each|pcs?|pieces?|heads?|dz|doz|dozen)(?![a-z]))";
const MULTI_PACK = new RegExp(`(\\d+)\\s*(?:/|x|\u00d7)\\s*(\\d+(?:\\.\\d+)?)\\s*(${UNIT_ALT})`, "i");
const SINGLE_PACK = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${UNIT_ALT})`, "i");

/** Parse a pack size out of free text: "10# case" -> 10 lb, "4/5 lb" -> 4 x 5 lb, "48 ct" -> 48 each. */
export function parsePack(text?: string | null): ParsedPack | null {
  if (!text) return null;
  const multi = MULTI_PACK.exec(text);
  if (multi) {
    const count = Number(multi[1]);
    const size = Number(multi[2]);
    if (count > 0 && size > 0) return { count, size, unit: multi[3].toLowerCase(), total: count * size };
  }
  const single = SINGLE_PACK.exec(text);
  if (single) {
    const size = Number(single[1]);
    if (size > 0) return { count: 1, size, unit: single[2].toLowerCase(), total: size };
  }
  return null;
}

/* ------------------------------------------------------------- conversion */

export type LineConversion =
  | { ok: true; baseQty: number; baseUnitCost: number; basis: string }
  | { ok: false; reason: string };

/**
 * Convert an invoice line to the ingredient's base unit:
 * baseQty = quantity x (base units per purchase unit), baseUnitCost = unitPrice / (base units per purchase unit).
 * Example: 3 x "10 lb case" at $54.90 into base "lb" -> 30 lb at $5.49/lb.
 */
export function convertLine(line: InvoiceLine, baseUnit: string): LineConversion {
  const unit = unitInfo(line.unit);
  const measuredUnit = unit && unit.kind !== "container" ? unit : null;
  const pack = parsePack(line.pack) ?? null;
  const descPack = parsePack(line.description);

  let perPurchaseUnit: number | null = null;
  let basis = "";

  const fromPack = (p: ParsedPack) => {
    const v = convertUnits(p.total, p.unit, baseUnit);
    if (v === null) return null;
    basis = `${p.count > 1 ? `${p.count}/${p.size}` : p.size} ${p.unit} per ${line.unit && !measuredUnit ? line.unit : "unit"} = ${round4(v)} ${baseUnit}`;
    return v;
  };

  if (pack) {
    perPurchaseUnit = fromPack(pack);
    if (perPurchaseUnit === null) return { ok: false, reason: `Pack "${line.pack}" cannot be converted to ${baseUnit}` };
  } else if (measuredUnit) {
    perPurchaseUnit = convertUnits(1, measuredUnit.name, baseUnit);
    if (perPurchaseUnit === null) return { ok: false, reason: `Unit "${line.unit}" cannot be converted to ${baseUnit}` };
    basis = `priced per ${measuredUnit.name} = ${round4(perPurchaseUnit)} ${baseUnit}`;
  } else if (descPack) {
    perPurchaseUnit = fromPack(descPack);
    if (perPurchaseUnit === null) return { ok: false, reason: `Pack size in description cannot be converted to ${baseUnit}` };
  } else {
    return { ok: false, reason: "No pack size found. Enter the quantity and unit cost in " + baseUnit + " manually." };
  }

  if (!(perPurchaseUnit > 0) || !(line.quantity >= 0) || !(line.unitPrice >= 0)) {
    return { ok: false, reason: "Invalid quantity or price" };
  }
  return {
    ok: true,
    baseQty: round4(line.quantity * perPurchaseUnit),
    baseUnitCost: round4(line.unitPrice / perPurchaseUnit),
    basis,
  };
}

/* --------------------------------------------------------------- matching */

const STOP = new Set([
  "case", "cs", "bag", "box", "tub", "pack", "pk", "lb", "lbs", "oz", "ct", "count", "each", "ea", "fresh",
  "grade", "usda", "choice", "premium", "select", "natural", "brand", "the", "and", "of", "in", "for", "with",
  "ply", "avg", "approx", "bulk", "style", "type", "pc", "pcs", "dz", "doz", "gal", "qt",
]);

const SYNONYMS: Record<string, string> = {
  parmigiano: "parmesan",
  reggiano: "parmesan",
  parm: "parmesan",
  parmigiana: "parmesan",
};

const stem = (w: string): string => {
  if (w.length > 4 && w.endsWith("oes")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
};

/** Lowercased, stemmed, de-noised word tokens (numbers and pack words dropped). */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().replace(/[^a-z]+/g, " ").split(" ")) {
    if (raw.length < 2 || STOP.has(raw)) continue;
    const s = stem(raw);
    if (STOP.has(s)) continue;
    out.push(SYNONYMS[s] ?? s);
  }
  return out;
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 4 || b.length < 4) return 0;
  const ratio = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  return ratio >= 0.8 ? ratio * 0.95 : 0;
}

/** Stable key for remembering "this supplier description is that ingredient". */
export function aliasKey(description: string): string {
  return description.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export interface MatchResult {
  ingredientId: string | null;
  /** 0..1 */
  confidence: number;
  method: "alias" | "fuzzy" | "none";
}

export const MATCH_THRESHOLD = 0.7;

/** Match a supplier description to an ingredient: remembered alias first, then fuzzy token coverage. */
export function matchIngredient(
  description: string,
  ingredients: MatchableIngredient[],
  aliases: Record<string, string> = {},
): MatchResult {
  const remembered = aliases[aliasKey(description)];
  if (remembered && ingredients.some((i) => i.id === remembered)) {
    return { ingredientId: remembered, confidence: 1, method: "alias" };
  }
  const descTokens = tokenize(description);
  if (descTokens.length === 0) return { ingredientId: null, confidence: 0, method: "none" };

  let best: { id: string; score: number; coverage: number } | null = null;
  for (const ing of ingredients) {
    const ingTokens = tokenize(ing.name);
    if (ingTokens.length === 0) continue;
    let sum = 0;
    let hits = 0;
    for (const t of ingTokens) {
      const sim = Math.max(0, ...descTokens.map((d) => tokenSimilarity(t, d)));
      sum += sim;
      if (sim > 0) hits += 1;
    }
    const coverage = sum / ingTokens.length;
    const score = coverage * 0.9 + 0.1 * (hits / descTokens.length);
    if (!best || score > best.score) best = { id: ing.id, score, coverage };
  }
  if (best && best.coverage >= MATCH_THRESHOLD) {
    return { ingredientId: best.id, confidence: Math.min(1, best.score), method: "fuzzy" };
  }
  return { ingredientId: null, confidence: best?.score ?? 0, method: "none" };
}

/* ----------------------------------------------------------------- review */

export interface ReviewLine extends InvoiceLine {
  key: string;
  ingredientId: string | null;
  method: MatchResult["method"] | "manual";
  /** Converted quantity in the ingredient's base unit (editable in the UI). */
  baseQty: number | null;
  /** Converted cost per base unit (editable in the UI). */
  baseUnitCost: number | null;
  /** Human-readable conversion note. */
  basis?: string;
  /** Why this line can't be posted yet. */
  issue?: string;
}

/** Recompute conversion for a line whose ingredient has just been chosen or changed. */
export function applyIngredient(line: ReviewLine, ingredient: MatchableIngredient | undefined, method: ReviewLine["method"]): ReviewLine {
  if (!ingredient) {
    return { ...line, ingredientId: null, method: "none", baseQty: null, baseUnitCost: null, basis: undefined, issue: "No ingredient matched" };
  }
  const conv = convertLine(line, ingredient.baseUnit);
  if (conv.ok) {
    return { ...line, ingredientId: ingredient.id, method, baseQty: conv.baseQty, baseUnitCost: conv.baseUnitCost, basis: conv.basis, issue: undefined };
  }
  return { ...line, ingredientId: ingredient.id, method, baseQty: null, baseUnitCost: null, basis: undefined, issue: conv.reason };
}

/** Auto-match every line and convert it to base units. */
export function buildReview(
  lines: InvoiceLine[],
  ingredients: MatchableIngredient[],
  aliases: Record<string, string> = {},
): ReviewLine[] {
  return lines.map((l, i) => {
    const base: ReviewLine = { ...l, key: `line-${i}`, ingredientId: null, method: "none", baseQty: null, baseUnitCost: null, issue: "No ingredient matched" };
    const m = matchIngredient(l.description, ingredients, aliases);
    if (!m.ingredientId) return base;
    return applyIngredient(base, ingredients.find((x) => x.id === m.ingredientId), m.method);
  });
}

export function lineIsPostable(l: ReviewLine): boolean {
  return !!l.ingredientId && l.baseQty !== null && l.baseUnitCost !== null && l.baseQty >= 0 && l.baseUnitCost >= 0 && !l.issue;
}

/** Percent change as a fraction (0.12 = up 12%), or null when there is no prior cost. */
export function priceChange(oldCost: number, newCost: number): number | null {
  return oldCost > 0 ? (newCost - oldCost) / oldCost : null;
}

/** "Salmon fillet up 12%", "Potatoes down 5%", or "Rice unchanged". */
export function describePriceChange(name: string, oldCost: number, newCost: number): string {
  const c = priceChange(oldCost, newCost);
  if (c === null) return `${name}: first price recorded`;
  const rounded = Math.round(Math.abs(c) * 100);
  if (rounded === 0) return `${name} unchanged`;
  return `${name} ${c > 0 ? "up" : "down"} ${rounded}%`;
}

export const lineTotal = (l: InvoiceLine): number => l.extended ?? Math.round(l.quantity * l.unitPrice * 100) / 100;

/* -------------------------------------------------------------------- CSV */

export const CSV_TEMPLATE_HEADER = "supplier,invoice_number,invoice_date,description,pack,quantity,unit,unit_price,extended";

export const CSV_TEMPLATE = `${CSV_TEMPLATE_HEADER}
Sample Foods Distributing,SFD-48213,2026-12-01,Beef Ground 80/20 10# case,10 lb,3,case,54.90,164.70
Sample Foods Distributing,SFD-48213,2026-12-01,Salmon Atlantic Fillet Skin-On,,20,lb,12.88,257.60
Sample Foods Distributing,SFD-48213,2026-12-01,Cream Heavy 36% 12/1 qt case,12/1 qt,1,case,51.60,51.60
`;

/** RFC 4180-style CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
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

const HEADER_ALIASES: Record<string, string[]> = {
  supplier: ["supplier", "vendor", "distributor"],
  invoiceNumber: ["invoice_number", "invoice_no", "invoice", "invoice_#", "number"],
  invoiceDate: ["invoice_date", "date"],
  description: ["description", "item", "item_description", "product"],
  pack: ["pack", "pack_size", "size"],
  quantity: ["quantity", "qty", "ordered", "units"],
  unit: ["unit", "uom"],
  unitPrice: ["unit_price", "price", "unit_cost", "cost"],
  extended: ["extended", "ext", "total", "amount", "line_total"],
};

const num = (v: string | undefined): number | null => {
  if (v === undefined) return null;
  const cleaned = v.replace(/[$,\s]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

const toIsoDate = (v: string | undefined): string | null => {
  if (!v) return null;
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return null;
};

export type CsvResult = { ok: true; invoice: ParsedInvoice; warnings: string[] } | { ok: false; error: string };

/** Parse an invoice CSV (see CSV_TEMPLATE). Header names are matched case-insensitively with common aliases. */
export function parseInvoiceCsv(text: string): CsvResult {
  const rows = parseCsv(text);
  if (rows.length < 2) return { ok: false, error: "The CSV needs a header row and at least one line." };
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const col: Record<string, number> = {};
  for (const [field, names] of Object.entries(HEADER_ALIASES)) {
    const idx = header.findIndex((h) => names.includes(h));
    if (idx >= 0) col[field] = idx;
  }
  for (const required of ["description", "quantity", "unitPrice"]) {
    if (col[required] === undefined) {
      return { ok: false, error: `Missing a "${required === "unitPrice" ? "unit_price" : required}" column. Download the template to see the expected columns.` };
    }
  }
  const warnings: string[] = [];
  const lines: InvoiceLine[] = [];
  let supplier = "";
  let invoiceNumber: string | null = null;
  let invoiceDate: string | null = null;
  rows.slice(1).forEach((r, i) => {
    const get = (f: string) => (col[f] !== undefined ? r[col[f]]?.trim() : undefined);
    if (!supplier && get("supplier")) supplier = get("supplier")!;
    if (!invoiceNumber && get("invoiceNumber")) invoiceNumber = get("invoiceNumber")!;
    if (!invoiceDate) invoiceDate = toIsoDate(get("invoiceDate"));
    const description = get("description") ?? "";
    const quantity = num(get("quantity"));
    const unitPrice = num(get("unitPrice"));
    if (!description || quantity === null || unitPrice === null || quantity < 0 || unitPrice < 0) {
      warnings.push(`Row ${i + 2} skipped: needs a description, quantity and unit_price.`);
      return;
    }
    lines.push({
      description,
      pack: get("pack") || null,
      quantity,
      unit: get("unit") || null,
      unitPrice,
      extended: num(get("extended")),
    });
  });
  if (lines.length === 0) return { ok: false, error: "No valid lines found in the CSV." };
  return { ok: true, invoice: { supplier: supplier || "Unknown supplier", invoiceNumber, invoiceDate, lines }, warnings };
}
