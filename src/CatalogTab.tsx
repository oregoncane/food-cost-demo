import { useState } from "react";
import { guideActions, useGuideState } from "./guide-store";
import type { Product } from "./order-guide";
import { Badge, badgeMeat, badgeOther, btn, btnPrimary, card, DOW_NAMES, field } from "./ui";

const parseDays = (text: string): number[] =>
  text
    .split(/[ ,]+/)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);

function DaysInput({ label, days, onChange }: { label: string; days: number[]; onChange: (d: number[]) => void }) {
  const [text, setText] = useState(days.join(", "));
  return (
    <label className="text-sm">
      {label}
      <input
        className={`${field} mt-1`}
        value={text}
        inputMode="numeric"
        placeholder="1, 16"
        onChange={(e) => {
          setText(e.target.value);
          const d = parseDays(e.target.value);
          if (d.length) onChange(d);
        }}
      />
    </label>
  );
}

const num = (v: string): number => (v === "" ? 0 : Number(v));

export default function CatalogTab() {
  const s = useGuideState();
  const [draft, setDraft] = useState({ name: "", categoryId: "", vendorId: "", unit: "lb", packSize: "10", packLabel: "", price: "" });
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  const addProduct = () => {
    const packSize = Number(draft.packSize);
    const price = Number(draft.price);
    if (!draft.name.trim() || !(packSize > 0) || !(price >= 0) || draft.price === "") {
      setError("Enter a name, a pack size above zero, and a price per pack.");
      return;
    }
    const p: Product = {
      id: `p-${Date.now().toString(36)}`,
      name: draft.name.trim(),
      categoryId: draft.categoryId || s.categories[0].id,
      vendorId: draft.vendorId || s.vendors[0].id,
      unit: draft.unit.trim() || "each",
      packSize,
      packLabel: draft.packLabel.trim() || `${packSize} ${draft.unit.trim() || "each"} pack`,
      price,
      parMin: null,
    };
    guideActions.update({ products: [...s.products, p] });
    setDraft({ ...draft, name: "", price: "", packLabel: "" });
    setError(null);
  };

  const products = s.products.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-6">
      <section className={card} aria-labelledby="cat-set-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="cat-set-h" className="text-lg font-semibold">Settings</h2>
          <button
            className={btn}
            onClick={() => {
              if (window.confirm("Reset the order guide demo to the original sample data? Your counts, invoices and edits will be cleared.")) guideActions.reset();
            }}
          >
            Reset to sample data
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">
            Meat protein buffer (%)
            <input className={`${field} mt-1`} type="number" min="0" max="100" value={Math.round(s.settings.bufferMeat * 100)} onChange={(e) => guideActions.setSettings({ bufferMeat: num(e.target.value) / 100 })} />
          </label>
          <label className="text-sm">
            Everything else buffer (%)
            <input className={`${field} mt-1`} type="number" min="0" max="100" value={Math.round(s.settings.bufferOther * 100)} onChange={(e) => guideActions.setSettings({ bufferOther: num(e.target.value) / 100 })} />
          </label>
          <DaysInput label="Full count days of month" days={s.settings.fullCountDays} onChange={(d) => guideActions.setSettings({ fullCountDays: d })} />
          <DaysInput label="Meat count days of month" days={s.settings.meatCountDays} onChange={(d) => guideActions.setSettings({ meatCountDays: d })} />
          <label className="text-sm">
            Count periods in the usage rate
            <input className={`${field} mt-1`} type="number" min="1" max="12" value={s.settings.rateWindow} onChange={(e) => guideActions.setSettings({ rateWindow: num(e.target.value) || 1 })} />
          </label>
          <label className="text-sm">
            Price alert at (% increase)
            <input className={`${field} mt-1`} type="number" min="0" max="100" value={Math.round(s.settings.priceAlertPct * 100)} onChange={(e) => guideActions.setSettings({ priceAlertPct: num(e.target.value) / 100 })} />
          </label>
        </div>
      </section>

      <section className={card} aria-labelledby="cat-cat-h">
        <h2 id="cat-cat-h" className="text-lg font-semibold">Categories</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">Meat protein categories are counted twice a month and use the meat buffer. A category buffer overrides the global buffers above; leave it blank to use them.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Category</th>
                <th className="py-2 pr-3 font-medium">Meat protein</th>
                <th className="py-2 font-medium">Own buffer (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {s.categories.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 pr-3 font-medium">{c.name}</td>
                  <td className="py-2 pr-3">
                    <input type="checkbox" aria-label={`${c.name} is meat protein`} checked={c.isMeat} onChange={(e) => guideActions.setCategory(c.id, { isMeat: e.target.checked })} />
                  </td>
                  <td className="py-2">
                    <input
                      className={`${field} w-24`}
                      type="number"
                      min="0"
                      max="100"
                      placeholder={`${Math.round((c.isMeat ? s.settings.bufferMeat : s.settings.bufferOther) * 100)}`}
                      aria-label={`${c.name} buffer percent`}
                      value={c.buffer == null ? "" : Math.round(c.buffer * 100)}
                      onChange={(e) => guideActions.setCategory(c.id, { buffer: e.target.value === "" ? null : num(e.target.value) / 100 })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={card} aria-labelledby="cat-ven-h">
        <h2 id="cat-ven-h" className="text-lg font-semibold">Vendors and delivery days</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {s.vendors.map((v) => (
            <label key={v.id} className="text-sm">
              {v.name}
              <select className={`${field} mt-1`} value={v.deliveryDow} onChange={(e) => guideActions.setVendor(v.id, { deliveryDow: Number(e.target.value) })}>
                {DOW_NAMES.map((d, i) => (
                  <option key={d} value={i}>{d}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className={card} aria-labelledby="cat-prod-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="cat-prod-h" className="text-lg font-semibold">Products ({s.products.length})</h2>
          <input className={`${field} max-w-[14rem]`} placeholder="Filter products" aria-label="Filter products" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Par minimum is the least you want on the shelf after a delivery (blank for none). Usage rate override replaces the measured rate (units per {s.settings.driver === "sales" ? "$1,000 of sales" : "guest"}); blank uses the counts.
        </p>
        <div className="mt-3 max-h-[32rem] overflow-auto">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Product</th>
                <th className="py-2 pr-3 font-medium">Vendor</th>
                <th className="py-2 pr-3 font-medium">Pack</th>
                <th className="py-2 pr-3 font-medium">Pack size</th>
                <th className="py-2 pr-3 font-medium">Price / pack</th>
                <th className="py-2 pr-3 font-medium">Par min</th>
                <th className="py-2 pr-3 font-medium">Rate override</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {products.map((p) => {
                const cat = s.categories.find((c) => c.id === p.categoryId);
                return (
                  <tr key={p.id}>
                    <td className="py-2 pr-3">
                      <div className="font-medium">{p.name}</div>
                      <select className={`${field} mt-1 w-40`} aria-label={`Category for ${p.name}`} value={p.categoryId} onChange={(e) => guideActions.setProduct(p.id, { categoryId: e.target.value })}>
                        {s.categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>{" "}
                      <Badge className={cat?.isMeat ? badgeMeat : badgeOther}>{cat?.isMeat ? "meat" : "other"}</Badge>
                    </td>
                    <td className="py-2 pr-3">
                      <select className={`${field} w-44`} aria-label={`Vendor for ${p.name}`} value={p.vendorId} onChange={(e) => guideActions.setProduct(p.id, { vendorId: e.target.value })}>
                        {s.vendors.map((v) => (
                          <option key={v.id} value={v.id}>{v.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-3 text-zinc-500 dark:text-zinc-400">{p.packLabel}</td>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1">
                        <input className={`${field} w-20`} type="number" min="0" step="any" aria-label={`Pack size for ${p.name}`} value={p.packSize} onChange={(e) => guideActions.setProduct(p.id, { packSize: Math.max(0.0001, num(e.target.value)) })} />
                        <span className="text-xs text-zinc-500">{p.unit}</span>
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <input className={`${field} w-24`} type="number" min="0" step="0.01" aria-label={`Price per pack for ${p.name}`} value={p.price} onChange={(e) => guideActions.setProduct(p.id, { price: num(e.target.value) })} />
                    </td>
                    <td className="py-2 pr-3">
                      <input className={`${field} w-20`} type="number" min="0" step="any" aria-label={`Par minimum for ${p.name}`} value={p.parMin ?? ""} onChange={(e) => guideActions.setProduct(p.id, { parMin: e.target.value === "" ? null : num(e.target.value) })} />
                    </td>
                    <td className="py-2 pr-3">
                      <input className={`${field} w-20`} type="number" min="0" step="any" aria-label={`Usage rate override for ${p.name}`} value={p.rateOverride ?? ""} onChange={(e) => guideActions.setProduct(p.id, { rateOverride: e.target.value === "" ? null : num(e.target.value) })} />
                    </td>
                    <td className="py-2 text-right">
                      <button
                        className="text-xs font-medium text-red-700 hover:underline dark:text-red-400"
                        aria-label={`Remove ${p.name}`}
                        onClick={() => window.confirm(`Remove ${p.name} from the catalog? Its counts stay on file but it will not appear in the guide.`) && guideActions.update({ products: s.products.filter((x) => x.id !== p.id) })}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Add a product</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">Name<input className={`${field} mt-1`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label className="text-sm">
            Category
            <select className={`${field} mt-1`} value={draft.categoryId || s.categories[0]?.id} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}>
              {s.categories.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </label>
          <label className="text-sm">
            Vendor
            <select className={`${field} mt-1`} value={draft.vendorId || s.vendors[0]?.id} onChange={(e) => setDraft({ ...draft, vendorId: e.target.value })}>
              {s.vendors.map((v) => (<option key={v.id} value={v.id}>{v.name}</option>))}
            </select>
          </label>
          <label className="text-sm">Count unit<input className={`${field} mt-1`} value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} /></label>
          <label className="text-sm">Pack size (in count units)<input className={`${field} mt-1`} type="number" min="0" step="any" value={draft.packSize} onChange={(e) => setDraft({ ...draft, packSize: e.target.value })} /></label>
          <label className="text-sm">Pack label<input className={`${field} mt-1`} placeholder="10 lb case" value={draft.packLabel} onChange={(e) => setDraft({ ...draft, packLabel: e.target.value })} /></label>
          <label className="text-sm">Price per pack ($)<input className={`${field} mt-1`} type="number" min="0" step="0.01" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} /></label>
          <div className="flex items-end"><button className={btnPrimary} onClick={addProduct}>Add product</button></div>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
      </section>
    </div>
  );
}
