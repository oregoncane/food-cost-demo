/**
 * Pure costing logic. No I/O, no framework imports: safe to unit test and to
 * reuse in route handlers, server components, and background jobs.
 *
 * Conventions (mirrors supabase/migrations/0001_init.sql):
 *  - Ingredient costs are per base unit; quantities passed in are in base units
 *    unless you run them through `convertQuantity` first.
 *  - Ledger rows of type "count" carry the ABSOLUTE counted quantity (a baseline).
 *    All other types carry SIGNED quantities (sales/waste negative, purchases positive).
 */

export type LedgerType = "sale" | "purchase" | "waste" | "adjustment" | "count";

export interface Ingredient {
  id: string;
  name: string;
  baseUnit: string;
  /** Current cost per base unit. */
  unitCost: number;
}

export interface RecipeItem {
  ingredientId: string;
  quantity: number;
  unit: string;
}

export interface UnitConversion {
  /** Null/undefined means an org-wide conversion (e.g. 16 oz = 1 lb). */
  ingredientId?: string | null;
  fromUnit: string;
  toUnit: string;
  factor: number;
}

export interface LedgerEntry {
  ingredientId: string;
  type: LedgerType;
  /** Base units. Absolute for "count", signed for everything else. */
  quantity: number;
  /** Anything sortable by Date.parse, e.g. an ISO string, or a number. */
  occurredAt: string | number;
}

export type StockStatus = "OK" | "Below par" | "Critical" | "Out";

const ts = (v: string | number): number => (typeof v === "number" ? v : Date.parse(v));

/** Round to 4 decimals to match numeric(12,4) columns and hide float noise. */
export const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

/**
 * Convert a quantity between units. Ingredient-specific conversions win over
 * org-wide ones. Tries the inverse of a conversion if no direct one exists.
 * Throws if no conversion is known, so bad data fails loudly instead of
 * silently wrecking plate cost.
 */
export function convertQuantity(
  quantity: number,
  fromUnit: string,
  toUnit: string,
  conversions: UnitConversion[] = [],
  ingredientId?: string,
): number {
  if (fromUnit === toUnit) return quantity;
  const find = (from: string, to: string) =>
    conversions.find(
      (c) => c.fromUnit === from && c.toUnit === to && ingredientId !== undefined && c.ingredientId === ingredientId,
    ) ?? conversions.find((c) => c.fromUnit === from && c.toUnit === to && !c.ingredientId);

  const direct = find(fromUnit, toUnit);
  if (direct) return quantity * direct.factor;
  const inverse = find(toUnit, fromUnit);
  if (inverse && inverse.factor !== 0) return quantity / inverse.factor;
  throw new Error(`No unit conversion from "${fromUnit}" to "${toUnit}"`);
}

/** Recipe quantity expressed in the ingredient's base unit. */
export function recipeQuantityInBase(
  item: RecipeItem,
  ingredient: Ingredient,
  conversions: UnitConversion[] = [],
): number {
  return convertQuantity(item.quantity, item.unit, ingredient.baseUnit, conversions, ingredient.id);
}

/**
 * Plate cost: sum of (recipe qty in base unit x current unit cost) over the recipe.
 * `costOverrides` lets callers ask "what if salmon were $14/lb?" without mutating data.
 */
export function plateCost(
  items: RecipeItem[],
  ingredients: Record<string, Ingredient>,
  conversions: UnitConversion[] = [],
  costOverrides: Record<string, number> = {},
): number {
  const total = items.reduce((sum, item) => {
    const ing = ingredients[item.ingredientId];
    if (!ing) throw new Error(`Unknown ingredient "${item.ingredientId}" in recipe`);
    const cost = costOverrides[ing.id] ?? ing.unitCost;
    return sum + recipeQuantityInBase(item, ing, conversions) * cost;
  }, 0);
  return round4(total);
}

/** Food cost as a fraction (0.30 = 30%). Returns 0 when there is no price. */
export function foodCostPct(cost: number, price: number): number {
  return price > 0 ? cost / price : 0;
}

/** Price that would hit a target food cost fraction for a given plate cost. */
export function priceForTarget(plate: number, targetPct: number): number {
  return targetPct > 0 ? plate / targetPct : Infinity;
}

/**
 * On-hand from the ledger: latest "count" baseline for the ingredient plus the
 * sum of every non-count row that happened strictly after it. With no count,
 * it is the sum of all rows. Never goes negative in the display sense; use
 * `onHandRaw` if you need to surface negative stock as a data-quality signal.
 */
export function onHandRaw(ledger: LedgerEntry[], ingredientId: string): number {
  const rows = ledger.filter((r) => r.ingredientId === ingredientId);
  let baseline: LedgerEntry | undefined;
  for (const r of rows) {
    if (r.type === "count" && (!baseline || ts(r.occurredAt) >= ts(baseline.occurredAt))) baseline = r;
  }
  const since = baseline ? ts(baseline.occurredAt) : -Infinity;
  const delta = rows
    .filter((r) => r.type !== "count" && ts(r.occurredAt) > since)
    .reduce((s, r) => s + r.quantity, 0);
  return round4((baseline?.quantity ?? 0) + delta);
}

export function onHand(ledger: LedgerEntry[], ingredientId: string): number {
  return Math.max(0, onHandRaw(ledger, ingredientId));
}

/** Below par -> order enough to get back to 2x par (same rule as the demo). */
export function reorderQty(onHandQty: number, par: number): number {
  return onHandQty < par ? Math.ceil(par * 2 - onHandQty) : 0;
}

export function stockStatus(onHandQty: number, par: number): StockStatus {
  if (onHandQty <= 0) return "Out";
  const ratio = par > 0 ? onHandQty / par : Infinity;
  if (ratio < 0.5) return "Critical";
  if (ratio < 1) return "Below par";
  return "OK";
}

export interface FoodCostSummary {
  revenue: number;
  /** Recipe COGS only. */
  theoreticalCogs: number;
  wasteCost: number;
  theoreticalPct: number;
  /** (recipe COGS + waste) / revenue. */
  actualPct: number;
}

export function summarizeFoodCost(revenue: number, theoreticalCogs: number, wasteCost: number): FoodCostSummary {
  return {
    revenue: round4(revenue),
    theoreticalCogs: round4(theoreticalCogs),
    wasteCost: round4(wasteCost),
    theoreticalPct: foodCostPct(theoreticalCogs, revenue),
    actualPct: foodCostPct(theoreticalCogs + wasteCost, revenue),
  };
}

/** Theoretical ingredient usage (base units) for a set of sales: { ingredientId: qty }. */
export function ingredientUsage(
  sales: { items: RecipeItem[]; sold: number }[],
  ingredients: Record<string, Ingredient>,
  conversions: UnitConversion[] = [],
): Record<string, number> {
  const usage: Record<string, number> = {};
  for (const { items, sold } of sales) {
    for (const item of items) {
      const ing = ingredients[item.ingredientId];
      if (!ing) throw new Error(`Unknown ingredient "${item.ingredientId}" in recipe`);
      usage[ing.id] = (usage[ing.id] ?? 0) + recipeQuantityInBase(item, ing, conversions) * sold;
    }
  }
  for (const k of Object.keys(usage)) usage[k] = round4(usage[k]);
  return usage;
}
