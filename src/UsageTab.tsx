import { useMemo, useState } from "react";
import {
  type CountCsvResult,
  type CountScope,
  countSheetCsv,
  countsDue,
  isIsoDate,
  parseCountCsv,
  productsForScope,
  receiptsFromInvoices,
  usagePeriods,
  usageRate,
} from "./order-guide";
import { guideActions, useGuideState } from "./guide-store";
import { countHref } from "./route";
import { Badge, badgeBad, badgeGood, badgeMeat, badgeOther, badgeWarn, btn, btnPrimary, card, downloadText, field, prettyDate, qtyText } from "./ui";

export default function UsageTab() {
  const s = useGuideState();
  const due = useMemo(() => countsDue(s.asOf, s.sheets, s.settings), [s.asOf, s.sheets, s.settings]);
  const receipts = useMemo(() => receiptsFromInvoices(s.invoices), [s.invoices]);
  const [scope, setScope] = useState<CountScope>("meat");
  const [date, setDate] = useState(s.asOf);
  const [upload, setUpload] = useState<{ name: string; result: CountCsvResult } | null>(null);
  const [upScope, setUpScope] = useState<CountScope>("meat");
  const [upDate, setUpDate] = useState(s.asOf);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [meatOnly, setMeatOnly] = useState(false);

  const catById = Object.fromEntries(s.categories.map((c) => [c.id, c]));
  const rows = useMemo(
    () =>
      s.products
        .map((p) => {
          const periods = usagePeriods(p.id, s.sheets, receipts, s.days, s.settings.driver);
          const latest = periods[periods.length - 1];
          const r = usageRate(periods, p, s.settings);
          return { p, latest, periods, r };
        })
        .filter((x) => !meatOnly || catById[x.p.categoryId]?.isMeat),
    [s.products, s.sheets, receipts, s.days, s.settings, meatOnly], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setMsg(null);
    if (file.size > 1_000_000) {
      setMsg({ tone: "err", text: "That file is too large for the demo (1 MB max)." });
      return;
    }
    const result = parseCountCsv(await file.text(), s.products);
    setUpload({ name: file.name, result });
    if (result.date) setUpDate(result.date);
    if (!result.ok) setMsg({ tone: "err", text: result.error ?? "Could not read that file." });
    else {
      // a sheet that has every product is a full count; otherwise a meat count when it only has meat
      const meatIds = new Set(productsForScope(s.products, s.categories, "meat").map((p) => p.id));
      const onlyMeat = Object.keys(result.lines).every((id) => meatIds.has(id));
      setUpScope(Object.keys(result.lines).length >= s.products.length * 0.9 || !onlyMeat ? "full" : "meat");
    }
    setFileKey((k) => k + 1);
  };

  const saveUpload = () => {
    if (!upload?.result.ok) return;
    if (!isIsoDate(upDate)) {
      setMsg({ tone: "err", text: "Choose the date of the count." });
      return;
    }
    guideActions.saveSheet({ id: `count-${upDate}-${upScope}`, date: upDate, scope: upScope, lines: upload.result.lines });
    setMsg({ tone: "ok", text: `Saved a ${upScope} count for ${prettyDate(upDate)} with ${upload.result.matched} products. The order guide is updated.` });
    setUpload(null);
  };

  const sheetsDesc = [...s.sheets].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="space-y-6">
      <section className={card} aria-labelledby="us-sched-h">
        <h2 id="us-sched-h" className="text-lg font-semibold">Count schedule</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Every product is counted once a month. Meat proteins are counted twice a month. Days are set in Catalog &amp; settings (now: full on day {s.settings.fullCountDays.join(", ")}, meat on days {s.settings.meatCountDays.join(", ")}).
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {([
            ["Full count", "all products", due.full, "full"],
            ["Meat protein count", "beef, poultry, pork, seafood", due.meat, "meat"],
          ] as const).map(([title, sub, d, sc]) => (
            <div key={sc} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">{title}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">{sub}</div>
                </div>
                <Badge className={d.overdue ? badgeBad : badgeGood}>{d.overdue ? "Overdue" : "Up to date"}</Badge>
              </div>
              <div className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                Last counted {d.lastCounted ? `${prettyDate(d.lastCounted)} (${d.daysSinceLast} days ago)` : "never"} · scheduled {d.scheduled ? prettyDate(d.scheduled, false) : "n/a"} · next {d.next ? prettyDate(d.next, false) : "n/a"}
              </div>
              <a className={`${btnPrimary} mt-3`} href={countHref(sc)}>Count on your phone</a>
            </div>
          ))}
        </div>
      </section>

      <section className={card} aria-labelledby="us-csv-h">
        <h2 id="us-csv-h" className="text-lg font-semibold">Count sheets (CSV)</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Download a sheet, fill in the count column in a spreadsheet or print it for the walk-in, then upload it. Products are matched by id, or by name.
        </p>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Download</h3>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="text-sm">
                Sheet
                <select className={`${field} mt-1`} value={scope} onChange={(e) => setScope(e.target.value as CountScope)}>
                  <option value="meat">Meat protein only</option>
                  <option value="full">All products</option>
                </select>
              </label>
              <label className="text-sm">
                Count date
                <input className={`${field} mt-1`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <button
                className={btn}
                onClick={() => downloadText(`count-sheet-${scope}-${date}.csv`, countSheetCsv({ products: s.products, categories: s.categories, vendors: s.vendors, sheets: s.sheets, scope, date }))}
              >
                Download count sheet
              </button>
            </div>
          </div>
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Upload a filled sheet</h3>
            <label className={`${btn} mt-2 cursor-pointer`}>
              Choose CSV
              <input key={fileKey} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            {upload?.result.ok && (
              <div className="mt-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950/50 dark:text-sky-200">
                <div>
                  <strong>{upload.name}</strong>: {upload.result.matched} counts read{upload.result.blank ? `, ${upload.result.blank} blank` : ""}.
                </div>
                {upload.result.warnings.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {upload.result.warnings.slice(0, 5).map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                    {upload.result.warnings.length > 5 && <li>and {upload.result.warnings.length - 5} more</li>}
                  </ul>
                )}
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="text-xs">
                    Type
                    <select className={`${field} mt-1`} value={upScope} onChange={(e) => setUpScope(e.target.value as CountScope)}>
                      <option value="meat">Meat protein count</option>
                      <option value="full">Full count</option>
                    </select>
                  </label>
                  <label className="text-xs">
                    Count date
                    <input className={`${field} mt-1`} type="date" value={upDate} onChange={(e) => setUpDate(e.target.value)} />
                  </label>
                  <button className={btnPrimary} onClick={saveUpload}>Save count</button>
                  <button className={btn} onClick={() => setUpload(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        </div>
        {msg && (
          <div
            role={msg.tone === "err" ? "alert" : "status"}
            className={`mt-4 rounded-xl p-3 text-sm ${msg.tone === "err" ? "bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-200" : "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"}`}
          >
            {msg.text}
          </div>
        )}
      </section>

      <section className={card} aria-labelledby="us-sheets-h">
        <h2 id="us-sheets-h" className="text-lg font-semibold">Counts on file</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Type</th>
                <th className="py-2 pr-3 text-right font-medium">Products</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {sheetsDesc.map((sh) => (
                <tr key={sh.id}>
                  <td className="py-2 pr-3">{prettyDate(sh.date)}</td>
                  <td className="py-2 pr-3">{sh.scope === "full" ? "Full count" : "Meat protein count"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{Object.keys(sh.lines).length}</td>
                  <td className="py-2 text-right">
                    <button className="text-xs font-medium text-red-700 hover:underline dark:text-red-400" onClick={() => guideActions.deleteSheet(sh.id)} aria-label={`Delete count from ${sh.date}`}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={card} aria-labelledby="us-usage-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="us-usage-h" className="text-lg font-semibold">Usage from counts and invoices</h2>
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={meatOnly} onChange={(e) => setMeatOnly(e.target.checked)} /> Meat protein only
          </label>
        </div>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Usage = opening count + received − closing count, for the latest count period. The rate is usage per {s.settings.driver === "sales" ? "$1,000 of sales" : "guest"}, pooled over the last {s.settings.rateWindow} good periods.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Product</th>
                <th className="py-2 pr-3 font-medium">Latest period</th>
                <th className="py-2 pr-2 text-right font-medium">Open</th>
                <th className="py-2 pr-2 text-right font-medium">+ Received</th>
                <th className="py-2 pr-2 text-right font-medium">− Close</th>
                <th className="py-2 pr-2 text-right font-medium">= Usage</th>
                <th className="py-2 text-right font-medium">Rate used</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map(({ p, latest, r }) => (
                <tr key={p.id} className={latest && !latest.valid ? "bg-amber-50/70 dark:bg-amber-950/20" : ""}>
                  <td className="py-2 pr-3">
                    <span className="font-medium">{p.name}</span>{" "}
                    <Badge className={catById[p.categoryId]?.isMeat ? badgeMeat : badgeOther}>{catById[p.categoryId]?.name}</Badge>
                  </td>
                  <td className="py-2 pr-3 text-zinc-500 dark:text-zinc-400">{latest ? `${prettyDate(latest.from, false)} to ${prettyDate(latest.to, false)}` : "needs 2 counts"}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{latest ? qtyText(latest.open) : ""}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{latest ? qtyText(latest.received) : ""}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{latest ? qtyText(latest.close) : ""}</td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">
                    {latest ? qtyText(latest.usage) : ""} {latest && !latest.valid && <Badge className={badgeWarn}>Check</Badge>}
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {r.rate === null ? "none" : `${r.rate < 0.1 ? r.rate.toFixed(3) : r.rate.toFixed(2)} ${p.unit}`}
                    {r.source === "manual" && <span className="ml-1 text-xs text-zinc-500">(typed)</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
