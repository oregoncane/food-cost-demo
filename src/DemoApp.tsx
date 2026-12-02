"use client";

/**
 * Interactive food cost demo. Sample data only; runs entirely in the browser.
 * Self-contained apart from the pure costing module, so it can be shipped as a
 * standalone static site.
 */
import { useMemo, useState } from "react";
import {
  foodCostPct,
  ingredientUsage,
  plateCost,
  priceForTarget,
  reorderQty,
  stockStatus,
  summarizeFoodCost,
  type Ingredient,
  type RecipeItem,
  type StockStatus,
} from "./costing";
import InvoiceReceiving, { type InvoiceMeta, type PostedLine } from "./InvoiceReceiving";

type DemoIngredient = Ingredient & { start: number; par: number };
type Dish = { id: string; name: string; short: string; price: number; recipe: Record<string, number> };

const mk = (id: string, name: string, baseUnit: string, unitCost: number, start: number, par: number): DemoIngredient => ({
  id,
  name,
  baseUnit,
  unitCost,
  start,
  par,
});

const INGREDIENTS: DemoIngredient[] = [
  mk("beef", "Ground beef", "lb", 5.2, 40, 20),
  mk("bun", "Brioche buns", "each", 0.55, 120, 60),
  mk("cheddar", "Cheddar", "lb", 4.8, 12, 6),
  mk("chicken", "Chicken breast", "lb", 3.9, 35, 15),
  mk("lettuce", "Romaine", "head", 1.75, 30, 12),
  mk("salmon", "Salmon fillet", "lb", 11.5, 18, 8),
  mk("potato", "Russet potatoes", "lb", 0.65, 60, 25),
  mk("pasta", "Fettuccine", "lb", 1.6, 25, 10),
  mk("cream", "Heavy cream", "qt", 3.8, 14, 6),
  mk("parm", "Parmesan", "lb", 12, 6, 3),
  mk("rice", "Jasmine rice", "lb", 1.1, 30, 10),
];

const DISHES: Dish[] = [
  { id: "burger", name: "Classic Burger & Fries", short: "Burgers", price: 15, recipe: { beef: 0.375, bun: 1, cheddar: 0.06, lettuce: 0.1, potato: 0.5 } },
  { id: "caesar", name: "Grilled Chicken Caesar", short: "Caesars", price: 14, recipe: { chicken: 0.4, lettuce: 0.5, parm: 0.05 } },
  { id: "salmon", name: "Seared Salmon Bowl", short: "Salmon Bowls", price: 22, recipe: { salmon: 0.5, rice: 0.3, lettuce: 0.1 } },
  { id: "alfredo", name: "Chicken Alfredo", short: "Alfredos", price: 18, recipe: { pasta: 0.3, cream: 0.25, parm: 0.1, chicken: 0.25 } },
];

const SERVICE_MIX: Record<string, number> = { burger: 18, caesar: 10, salmon: 8, alfredo: 12 };

type Scenario = "normal" | "salmon" | "beef" | "dairy";
const SCENARIOS: { id: Scenario; label: string; mult: Record<string, number> }[] = [
  { id: "normal", label: "Normal week", mult: {} },
  { id: "salmon", label: "Salmon +25%", mult: { salmon: 1.25 } },
  { id: "beef", label: "Beef +20%", mult: { beef: 1.2 } },
  { id: "dairy", label: "Dairy +30%", mult: { cream: 1.3, cheddar: 1.3, parm: 1.3 } },
];

const TARGETS = [28, 30, 32, 35];
const EMPTY_SOLD: Record<string, number> = { burger: 0, caesar: 0, salmon: 0, alfredo: 0 };

const money = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const qty = (n: number) => String(Math.round(n * 100) / 100);

const statusStyle: Record<StockStatus, string> = {
  OK: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  "Below par": "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  Critical: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  Out: "bg-red-200 text-red-900 dark:bg-red-900 dark:text-red-100",
};

const card = "rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900";
const btn =
  "inline-flex items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-50 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700";
const btnPrimary =
  "inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";
const field =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100";

function Metric({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "warn" | "good" }) {
  const color = tone === "warn" ? "text-amber-600 dark:text-amber-400" : tone === "good" ? "text-emerald-600 dark:text-emerald-400" : "";
  return (
    <div className={card}>
      <div className="text-sm text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums sm:text-3xl ${color}`}>{value}</div>
      {detail && <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{detail}</div>}
    </div>
  );
}

function Badge({ children, className }: { children: React.ReactNode; className: string }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${className}`}>{children}</span>;
}

export default function DemoApp() {
  const [sold, setSold] = useState<Record<string, number>>(EMPTY_SOLD);
  const [waste, setWaste] = useState<Record<string, number>>({});
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [editId, setEditId] = useState("salmon");
  const [target, setTarget] = useState(30);
  // Costs and stock changed by posting invoices ("last price" wins over the base cost and scenarios).
  const [posted, setPosted] = useState<Record<string, number>>({});
  const [received, setReceived] = useState<Record<string, number>>({});
  const [postLog, setPostLog] = useState<{ key: string; title: string; detail: string; meta: string; danger: boolean }[]>([]);
  const [lastPosted, setLastPosted] = useState<string | null>(null);
  const targetPct = target / 100;

  // Effective ingredient costs: scenario multiplier, then any manual invoice price.
  const effective = useMemo(() => {
    const mult = SCENARIOS.find((s) => s.id === scenario)?.mult ?? {};
    const map: Record<string, DemoIngredient> = {};
    for (const i of INGREDIENTS) {
      map[i.id] = { ...i, unitCost: overrides[i.id] ?? posted[i.id] ?? i.unitCost * (mult[i.id] ?? 1) };
    }
    return map;
  }, [scenario, overrides, posted]);

  const recipeItems = (d: Dish): RecipeItem[] =>
    Object.entries(d.recipe).map(([ingredientId, quantity]) => ({ ingredientId, quantity, unit: effective[ingredientId].baseUnit }));

  const dishStats = DISHES.map((d) => {
    const plate = plateCost(recipeItems(d), effective);
    return { dish: d, plate, fc: foodCostPct(plate, d.price), margin: d.price - plate };
  });

  const usage = ingredientUsage(
    DISHES.map((d) => ({ items: recipeItems(d), sold: sold[d.id] ?? 0 })),
    effective,
  );

  const inventory = INGREDIENTS.map((i) => {
    const used = (usage[i.id] ?? 0) + (waste[i.id] ?? 0);
    const got = received[i.id] ?? 0;
    const onHandQty = Math.max(0, i.start + got - used);
    return {
      ing: i,
      used,
      got,
      onHandQty,
      status: stockStatus(onHandQty, i.par),
      reorder: reorderQty(onHandQty, i.par),
      value: onHandQty * effective[i.id].unitCost,
    };
  });

  const revenue = DISHES.reduce((s, d) => s + d.price * (sold[d.id] ?? 0), 0);
  const cogs = dishStats.reduce((s, x) => s + x.plate * (sold[x.dish.id] ?? 0), 0);
  const wasteCost = INGREDIENTS.reduce((s, i) => s + (waste[i.id] ?? 0) * effective[i.id].unitCost, 0);
  const summary = summarizeFoodCost(revenue, cogs, wasteCost);
  const plates = Object.values(sold).reduce((s, n) => s + n, 0);
  const inventoryValue = inventory.reduce((s, x) => s + x.value, 0);
  const lowCount = inventory.filter((x) => x.status !== "OK").length;

  const sell = (id: string, n: number) => setSold((p) => ({ ...p, [id]: (p[id] ?? 0) + n }));
  const runService = () => setSold((p) => Object.fromEntries(Object.keys(EMPTY_SOLD).map((k) => [k, (p[k] ?? 0) + (SERVICE_MIX[k] ?? 0)])));
  const logWaste = () => setWaste((p) => ({ ...p, lettuce: (p.lettuce ?? 0) + 2, salmon: (p.salmon ?? 0) + 1 }));
  const reset = () => {
    setSold(EMPTY_SOLD);
    setWaste({});
    setOverrides({});
    setScenario("normal");
    setPosted({});
    setReceived({});
    setPostLog([]);
    setLastPosted(null);
    setDraft(null);
  };

  const postInvoice = (lines: PostedLine[], meta: InvoiceMeta) => {
    const nextCost: Record<string, number> = {};
    const qtyAdd: Record<string, number> = {};
    for (const l of lines) {
      nextCost[l.ingredientId] = l.baseUnitCost; // last price wins
      qtyAdd[l.ingredientId] = (qtyAdd[l.ingredientId] ?? 0) + l.baseQty;
    }
    const costAfter = (id: string) => nextCost[id] ?? effective[id].unitCost;
    const afterMap: Record<string, DemoIngredient> = {};
    for (const i of INGREDIENTS) afterMap[i.id] = { ...i, unitCost: costAfter(i.id) };

    const label = meta.invoiceNumber ? `Invoice ${meta.invoiceNumber}` : "Invoice";
    const entries: typeof postLog = [];
    const changedIds = Object.keys(nextCost).filter((id) => Math.abs(nextCost[id] - effective[id].unitCost) > 0.00005);
    entries.push({
      key: `inv-${postLog.length}`,
      title: `${label} from ${meta.supplier} posted`,
      detail: `${lines.length} ${lines.length === 1 ? "line" : "lines"} received into inventory and ${changedIds.length} ingredient ${changedIds.length === 1 ? "cost" : "costs"} updated.${meta.skipped ? ` ${meta.skipped} unmatched ${meta.skipped === 1 ? "line was" : "lines were"} skipped.` : ""}`,
      meta: "Posted",
      danger: false,
    });
    for (const d of DISHES) {
      const items = Object.entries(d.recipe).map(([ingredientId, quantity]) => ({ ingredientId, quantity, unit: afterMap[ingredientId].baseUnit }));
      const beforePlate = plateCost(recipeItems(d), effective);
      const afterPlate = plateCost(items, afterMap);
      const before = foodCostPct(beforePlate, d.price);
      const after = foodCostPct(afterPlate, d.price);
      if (before <= targetPct && after > targetPct) {
        entries.push({
          key: `inv-over-${d.id}-${postLog.length}`,
          title: `${d.name} is now over target after ${label.replace(/^Invoice/, "invoice")}`,
          detail: `Plate cost rose from ${money(beforePlate)} to ${money(afterPlate)} (${pct(before)} to ${pct(after)}). Raising the price to ${money(priceForTarget(afterPlate, targetPct))} restores a ${target}% food cost.`,
          meta: pct(after),
          danger: false,
        });
      }
    }

    setPosted((p) => ({ ...p, ...nextCost }));
    setOverrides((p) => {
      const n = { ...p };
      for (const id of Object.keys(nextCost)) delete n[id];
      return n;
    });
    setDraft(null);
    setReceived((p) => {
      const n = { ...p };
      for (const [id, q] of Object.entries(qtyAdd)) n[id] = (n[id] ?? 0) + q;
      return n;
    });
    setPostLog((p) => [...entries, ...p]);
    setLastPosted(`${label} posted. ${entries[0].detail}${entries.length > 1 ? " See the alerts below." : ""}`);
  };

  const editing = effective[editId];
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const editText = draft && draft.id === editId ? draft.text : editing.unitCost.toFixed(2);

  const alerts: { key: string; title: string; detail: string; meta: string; danger: boolean }[] = [];
  for (const x of dishStats) {
    if (x.fc > targetPct) {
      alerts.push({
        key: `dish-${x.dish.id}`,
        title: `${x.dish.name} is over target`,
        detail: `Plate cost ${money(x.plate)} on a ${money(x.dish.price)} price. Raising the price to ${money(priceForTarget(x.plate, targetPct))} restores a ${target}% food cost.`,
        meta: pct(x.fc),
        danger: false,
      });
    }
  }
  for (const x of inventory) {
    if (x.status !== "OK") {
      alerts.push({
        key: `inv-${x.ing.id}`,
        title: `${x.ing.name} ${x.status.toLowerCase()}`,
        detail: `On hand ${qty(x.onHandQty)} ${x.ing.baseUnit} against a par of ${x.ing.par}. Suggested order: ${x.reorder} ${x.ing.baseUnit}.`,
        meta: x.status,
        danger: x.status !== "Below par",
      });
    }
  }

  const barsSorted = [...dishStats].sort((a, b) => b.fc - a.fc);
  const barMax = Math.max(0.5, ...dishStats.map((x) => x.fc));

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className={card} aria-labelledby="sim-h">
        <h2 id="sim-h" className="text-lg font-semibold">Simulate the kitchen</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Each sale depletes ingredients by its recipe, the way a POS integration would in production. Logging waste adds 2 heads of romaine and 1 lb of salmon to the waste total.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={btnPrimary} onClick={runService}>Run dinner service (48 plates)</button>
          {DISHES.map((d) => (
            <button key={d.id} className={btn} onClick={() => sell(d.id, 5)}>Sell 5 {d.short}</button>
          ))}
          <button className={btn} onClick={logWaste}>Log waste</button>
          <button className={btn} onClick={reset}>Reset demo</button>
        </div>
      </section>

      <InvoiceReceiving
        ingredients={INGREDIENTS.map((i) => ({ id: i.id, name: i.name, baseUnit: i.baseUnit, currentCost: effective[i.id].unitCost }))}
        onPost={postInvoice}
        lastPosted={lastPosted}
      />

      <section aria-labelledby="snap-h">
        <h2 id="snap-h" className="text-lg font-semibold">Service snapshot</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400" aria-live="polite">
          {plates > 0
            ? `${plates} plates sold so far. Actual food cost includes logged waste; theoretical is what the recipes say it should be.`
            : "No sales yet. Run a service to see live numbers."}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Sales" value={money(summary.revenue)} detail={`${plates} plates`} />
          <Metric
            label="Actual food cost"
            value={pct(summary.actualPct)}
            detail={`Theoretical ${pct(summary.theoreticalPct)}`}
            tone={revenue > 0 ? (summary.actualPct > targetPct ? "warn" : "good") : undefined}
          />
          <Metric label="Inventory on hand" value={money(inventoryValue)} detail={`Waste so far ${money(wasteCost)}`} />
          <Metric label="Items below par" value={String(lowCount)} tone={lowCount > 0 ? "warn" : undefined} />
        </div>
      </section>

      <section className={card} aria-labelledby="price-h">
        <h2 id="price-h" className="text-lg font-semibold">Supplier prices</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Pick a price-shock scenario or type a new invoice price for any ingredient. Every plate cost recalculates.
        </p>
        <div role="group" aria-label="Price scenario" className="mt-4 flex flex-wrap gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
          {SCENARIOS.map((s) => (
            <button
              key={s.id}
              aria-pressed={scenario === s.id}
              onClick={() => {
                setScenario(s.id);
                setOverrides({});
                setDraft(null);
              }}
              className={`flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                scenario === s.id
                  ? "bg-white text-emerald-700 shadow-sm dark:bg-zinc-950 dark:text-emerald-400"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600 dark:text-zinc-400">Ingredient</span>
            <select className={field} value={editId} onChange={(e) => setEditId(e.target.value)}>
              {INGREDIENTS.map((i) => (
                <option key={i.id} value={i.id}>{i.name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600 dark:text-zinc-400">Cost per {editing.baseUnit} ($)</span>
            <input
              className={field}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.05"
              value={editText}
              onChange={(e) => {
                setDraft({ id: editId, text: e.target.value });
                const n = parseFloat(e.target.value);
                setOverrides((p) => ({ ...p, [editId]: Number.isNaN(n) || n < 0 ? 0 : n }));
              }}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600 dark:text-zinc-400">Target food cost</span>
            <select className={field} value={target} onChange={(e) => setTarget(Number(e.target.value))}>
              {TARGETS.map((t) => (
                <option key={t} value={t}>{t}%</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2 sm:gap-8">
        <section className={card} aria-labelledby="menu-h">
          <h2 id="menu-h" className="text-lg font-semibold">Menu costing</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[26rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Dish</th>
                  <th className="py-2 pr-3 text-right font-medium">Price</th>
                  <th className="py-2 pr-3 text-right font-medium">Plate cost</th>
                  <th className="py-2 pr-3 text-right font-medium">Margin</th>
                  <th className="py-2 text-right font-medium">Food cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {dishStats.map((x) => (
                  <tr key={x.dish.id}>
                    <td className="py-2 pr-3 font-medium">{x.dish.name}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(x.dish.price)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(x.plate)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(x.margin)}</td>
                    <td className="py-2 text-right">
                      <Badge className={x.fc > targetPct ? statusStyle["Below par"] : statusStyle.OK}>{pct(x.fc)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={card} aria-labelledby="bars-h">
          <h2 id="bars-h" className="text-lg font-semibold">Food cost by dish</h2>
          <ul className="mt-4 space-y-3">
            {barsSorted.map((x, idx) => (
              <li key={x.dish.id}>
                <div className="mb-1 flex justify-between gap-2 text-sm">
                  <span>{x.dish.name}</span>
                  <span className="font-medium tabular-nums">{pct(x.fc)}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      x.fc > targetPct ? "bg-amber-500" : idx === 0 ? "bg-emerald-600" : "bg-emerald-400 dark:bg-emerald-700"
                    }`}
                    style={{ width: `${Math.min(100, (x.fc / barMax) * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">Amber bars are over your {target}% target.</p>
        </section>
      </div>

      <section className={card} aria-labelledby="inv-h">
        <h2 id="inv-h" className="text-lg font-semibold">Live inventory</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Ingredient</th>
                <th className="py-2 pr-3 font-medium">Unit</th>
                <th className="py-2 pr-3 text-right font-medium">Start</th>
                <th className="py-2 pr-3 text-right font-medium">Received</th>
                <th className="py-2 pr-3 text-right font-medium">Used</th>
                <th className="py-2 pr-3 text-right font-medium">On hand</th>
                <th className="py-2 pr-3 text-right font-medium">Par</th>
                <th className="py-2 pr-3 text-right font-medium">Value</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {inventory.map((x) => (
                <tr key={x.ing.id}>
                  <td className="py-2 pr-3 font-medium">{x.ing.name}</td>
                  <td className="py-2 pr-3 text-zinc-500 dark:text-zinc-400">{x.ing.baseUnit}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{x.ing.start}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{x.got > 0 ? qty(x.got) : "\u2014"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{qty(x.used)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{qty(x.onHandQty)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{x.ing.par}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{money(x.value)}</td>
                  <td className="py-2"><Badge className={statusStyle[x.status]}>{x.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {(alerts.length > 0 || postLog.length > 0) && (
        <section className={card} aria-labelledby="alerts-h">
          <h2 id="alerts-h" className="text-lg font-semibold">Alerts</h2>
          <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
            {[...postLog, ...alerts].map((a) => (
              <li key={a.key} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div>
                  <div className="font-medium">{a.title}</div>
                  <div className="text-sm text-zinc-600 dark:text-zinc-400">{a.detail}</div>
                </div>
                <Badge className={`shrink-0 self-start ${a.danger ? statusStyle.Critical : statusStyle["Below par"]}`}>{a.meta}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={card} aria-labelledby="more-h">
        <h2 id="more-h" className="text-lg font-semibold">What the full product adds</h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-2">
          {[
            ["POS sync", "Square, Toast, or Clover sales deplete inventory automatically as tickets close."],
            ["Invoice capture", "Snap a photo of a delivery invoice and supplier prices update across every recipe."],
            ["Weekly count and variance", "Compare the physical count to theoretical usage to spot waste, theft, and over-portioning."],
            ["Reorder lists", "Generate supplier orders from par levels in one tap."],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{i + 1}</span>
              <div>
                <div className="font-medium">{t}</div>
                <div className="text-sm text-zinc-600 dark:text-zinc-400">{d}</div>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          <strong>The idea:</strong> most independent restaurants find out their food cost at month end. This shows it after every service.
        </p>
      </section>
    </div>
  );
}
