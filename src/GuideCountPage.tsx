/** Phone-friendly count entry: big number fields, grouped by category, with a draft that survives a reload. */
import { useEffect, useMemo, useState } from "react";
import { guideActions, useGuideState } from "./guide-store";
import { type CountScope, countsDue, productCounts, productsForScope } from "./order-guide";
import { guideHref } from "./route";
import { Badge, badgeGood, badgeWarn, btn, btnPrimary, field, prettyDate, qtyText } from "./ui";

const DRAFT_KEY = "food-cost-demo.order-guide.count-draft.v1";
type Draft = { scope: CountScope; date: string; values: Record<string, string> };

function loadDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
    return d && (d.scope === "meat" || d.scope === "full") && typeof d.date === "string" && d.values && typeof d.values === "object" ? d : null;
  } catch {
    return null;
  }
}

export default function GuideCountPage({ scope: scopeParam }: { scope: CountScope | null }) {
  const s = useGuideState();
  const due = useMemo(() => countsDue(s.asOf, s.sheets, s.settings), [s.asOf, s.sheets, s.settings]);
  const initial = useMemo<Draft>(() => {
    const saved = loadDraft();
    const scope = scopeParam ?? saved?.scope ?? (due.full.overdue ? "full" : "meat");
    if (saved && saved.scope === scope) return saved;
    return { scope, date: s.asOf, values: {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [scope, setScope] = useState<CountScope>(initial.scope);
  const [date, setDate] = useState(initial.date);
  const [values, setValues] = useState<Record<string, string>>(initial.values);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState<{ count: number; scope: CountScope; date: string } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ scope, date, values }));
    } catch {
      /* ignore */
    }
  }, [scope, date, values]);

  const products = useMemo(() => productsForScope(s.products, s.categories, scope), [s.products, s.categories, scope]);
  const counted = products.filter((p) => values[p.id] !== undefined && values[p.id] !== "").length;
  const bad = products.filter((p) => values[p.id] && !(Number(values[p.id]) >= 0)).length;
  const q = query.trim().toLowerCase();

  const changeScope = (next: CountScope) => {
    setScope(next);
    setValues({});
    setSaved(null);
  };

  const save = () => {
    const lines: Record<string, number> = {};
    for (const p of products) {
      const raw = values[p.id];
      if (raw === undefined || raw === "") continue;
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) lines[p.id] = n;
    }
    if (!Object.keys(lines).length) return;
    guideActions.saveSheet({ id: `count-${date}-${scope}`, date, scope, lines });
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    setSaved({ count: Object.keys(lines).length, scope, date });
    setValues({});
  };

  if (saved) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10 text-center">
        <div className="text-4xl" aria-hidden>&#10003;</div>
        <h1 className="mt-2 text-2xl font-bold">Count saved</h1>
        <p className="mt-2 text-zinc-600 dark:text-zinc-400">
          {saved.count} products counted for {prettyDate(saved.date)} ({saved.scope === "full" ? "full count" : "meat protein count"}). The suggested order is updated.
        </p>
        <a className={`${btnPrimary} mt-6`} href={guideHref()}>See the order guide</a>
        <button className={`${btn} mt-3`} onClick={() => setSaved(null)}>Count more</button>
      </div>
    );
  }

  const categories = s.categories.filter((c) => products.some((p) => p.categoryId === c.id));
  return (
    <div className="mx-auto min-h-screen max-w-xl pb-28">
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
        <div className="flex items-center justify-between gap-2">
          <a href={guideHref("usage")} className="text-sm font-medium text-emerald-700 dark:text-emerald-400">&larr; Counts</a>
          <h1 className="text-base font-bold">Count stock</h1>
          <span className="text-sm tabular-nums text-zinc-500 dark:text-zinc-400" aria-live="polite">{counted}/{products.length}</span>
        </div>
        <div role="tablist" aria-label="Count type" className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
          {(["meat", "full"] as const).map((sc) => (
            <button
              key={sc}
              role="tab"
              aria-selected={scope === sc}
              onClick={() => changeScope(sc)}
              className={`rounded-md px-3 py-2 text-sm font-semibold ${scope === sc ? "bg-white shadow-sm dark:bg-zinc-700" : "text-zinc-600 dark:text-zinc-400"}`}
            >
              {sc === "meat" ? "Meat protein" : "Full count"}
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
          <input className={field} type="search" placeholder="Search products" aria-label="Search products" value={query} onChange={(e) => setQuery(e.target.value)} />
          <input className={`${field} w-auto`} type="date" aria-label="Count date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Count what is on the shelf at the end of the day. {scope === "meat" ? `Meat count: ${due.meat.overdue ? "due now" : `next ${due.meat.next ? prettyDate(due.meat.next, false) : ""}`}.` : `Full count: ${due.full.overdue ? "due now" : `next ${due.full.next ? prettyDate(due.full.next, false) : ""}`}.`}
        </p>
      </header>

      <main className="px-4">
        {categories.map((c) => {
          const list = products.filter((p) => p.categoryId === c.id && (!q || p.name.toLowerCase().includes(q)));
          if (!list.length) return null;
          return (
            <section key={c.id} className="mt-5" aria-labelledby={`cnt-${c.id}`}>
              <h2 id={`cnt-${c.id}`} className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{c.name}</h2>
              <ul className="mt-2 divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                {list.map((p) => {
                  const last = productCounts(s.sheets, p.id).pop();
                  const v = values[p.id] ?? "";
                  const invalid = v !== "" && !(Number(v) >= 0);
                  return (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <label htmlFor={`c-${p.id}`} className="min-w-0 flex-1">
                        <div className="truncate font-medium">{p.name}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {last ? `last ${qtyText(last.qty)} ${p.unit} on ${prettyDate(last.date, false)}` : "never counted"}
                        </div>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id={`c-${p.id}`}
                          className={`w-24 rounded-lg border px-2 py-2 text-right text-lg font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-emerald-600 dark:bg-zinc-800 ${invalid ? "border-red-500" : "border-zinc-300 dark:border-zinc-700"}`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder="0"
                          value={v}
                          onChange={(e) => setValues({ ...values, [p.id]: e.target.value.replace(/,/g, ".") })}
                        />
                        <span className="w-9 text-xs text-zinc-500 dark:text-zinc-400">{p.unit}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </main>

      <div className="fixed inset-x-0 bottom-0 border-t border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="flex-1 text-sm">
            {bad > 0 ? <Badge className={badgeWarn}>{bad} invalid</Badge> : counted === products.length ? <Badge className={badgeGood}>All counted</Badge> : <span className="text-zinc-500 dark:text-zinc-400">{products.length - counted} left. Blank items keep their last count.</span>}
          </div>
          <button className={btnPrimary} disabled={counted === 0 || bad > 0} onClick={save}>Save count ({counted})</button>
        </div>
      </div>
    </div>
  );
}
