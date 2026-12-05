import { Fragment, useMemo, useState } from "react";
import {
  type OrderLine,
  addDays,
  daysBetween,
  forecastWeekFromHistory,
  leadDaysTo,
  orderGuideCsv,
  priceAlertsFromInvoices,
} from "./order-guide";
import { guideActions, guideFor, useGuideState } from "./guide-store";
import { countHref, guideHref } from "./route";
import { Badge, Metric, btn, btnPrimary, badgeBad, badgeGood, badgeMeat, badgeOther, badgeWarn, card, downloadText, field, money, money0, prettyDate, qtyText } from "./ui";

const pctText = (f: number) => `${Math.round(f * 1000) / 10}%`;

function explain(l: OrderLine, driverLabel: string): string {
  const parts: string[] = [];
  if (l.rate === null) parts.push("No usage rate yet, so only the par minimum applies.");
  else
    parts.push(
      `Usage ${l.rate < 0.1 ? l.rate.toFixed(3) : l.rate.toFixed(2)} ${l.unit} per ${driverLabel}` +
        (l.rateSource === "manual" ? " (typed in the catalog)." : ` (${l.ratePeriods} count ${l.ratePeriods === 1 ? "period" : "periods"}).`),
    );
  if (l.lastCountDate)
    parts.push(
      `Last count ${qtyText(l.lastCount ?? 0)} ${l.unit} on ${prettyDate(l.lastCountDate, false)}, plus ${qtyText(l.received)} received, minus ${qtyText(l.estUsage)} estimated used since = ${qtyText(l.onHand ?? 0)} on hand.`,
    );
  if (l.rate !== null) {
    parts.push(`Cover ${l.coverDays} days (${l.leadDays} until delivery + 7): expected use ${qtyText(l.demand)} ${l.unit}, plus ${pctText(l.buffer)} buffer = ${qtyText(l.demand * (1 + l.buffer))}.`);
  }
  if (l.parBound) parts.push(`Par minimum ${qtyText(l.parMin ?? 0)} is higher, so the target is ${qtyText(l.target)}.`);
  parts.push(l.packs > 0 ? `Need ${qtyText(l.need)} ${l.unit} = ${l.packs} × ${l.packLabel}.` : "Enough on hand.");
  return parts.join(" ");
}

export default function OrderGuideTab() {
  const s = useGuideState();
  const guide = useMemo(() => guideFor(s), [s]);
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const weekStart = addDays(s.asOf, leadDaysTo(1, s.asOf));
  const weekEnd = addDays(weekStart, 6);
  const driverLabel = s.settings.driver === "sales" ? "$1,000 of sales" : "guest";
  const hist = useMemo(() => forecastWeekFromHistory(s.days, weekStart), [s.days, weekStart]);
  const last7 = useMemo(() => {
    let sales = 0;
    for (const d of s.days) if (d.date <= s.asOf && daysBetween(d.date, s.asOf) < 7) sales += d.sales;
    return sales;
  }, [s.days, s.asOf]);
  const alerts = useMemo(
    () => priceAlertsFromInvoices(s.products, s.invoices, s.settings.priceAlertPct).filter((a) => daysBetween(a.date, s.asOf) <= 21 && daysBetween(a.date, s.asOf) >= 0),
    [s.products, s.invoices, s.settings.priceAlertPct, s.asOf],
  );
  const flagged = guide.lines.filter((l) => l.flags.length && l.status !== "needs_count");
  const needCount = guide.lines.filter((l) => l.status === "needs_count");
  const { full, meat } = guide.due;

  const setForecast = (v: number) => guideActions.update({ forecastSales: Math.max(0, Math.round(v)) });
  const pct = (f: number) => Math.round(f * 100);

  return (
    <div className="space-y-6">
      {s.pendingInvoice && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <strong>An invoice is waiting to be posted:</strong> {s.pendingInvoice.supplier} #{s.pendingInvoice.invoiceNumber}, {prettyDate(s.pendingInvoice.invoiceDate)}. Until it is posted, what it delivered is not counted as received, so these items look short and the guide asks for too much.{" "}
          <a className="font-semibold underline" href={guideHref("invoices")}>Review and post it</a>
        </div>
      )}

      <section className={`${card} print:hidden`} aria-labelledby="og-controls-h">
        <h2 id="og-controls-h" className="text-lg font-semibold">Forecast and buffers</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Type the sales you expect for the order week. The guide updates as you type: usage is measured from counts and invoices, then scaled by this forecast.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label htmlFor="og-forecast" className="text-sm font-medium">
              Forecast sales, week of {prettyDate(weekStart, false)} to {prettyDate(weekEnd, false)}
            </label>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-zinc-500">$</span>
              <input
                id="og-forecast"
                className={`${field} max-w-[10rem] text-lg font-semibold tabular-nums`}
                type="number"
                min="0"
                step="500"
                inputMode="numeric"
                value={s.forecastSales}
                onChange={(e) => setForecast(Number(e.target.value) || 0)}
              />
              <button className={btn} onClick={() => setForecast(s.forecastSales * 0.9)} aria-label="Lower forecast 10 percent">−10%</button>
              <button className={btn} onClick={() => setForecast(s.forecastSales * 1.1)} aria-label="Raise forecast 10 percent">+10%</button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Last 7 days: {money0(last7)}</span>
              <button className="font-medium text-emerald-700 hover:underline dark:text-emerald-400" onClick={() => guideActions.update({ forecastSales: hist.sales, forecastGuests: null })}>
                Use recent-weeks forecast ({money0(hist.sales)})
              </button>
              <span>In the full product this can come from the labor forecast.</span>
            </div>
          </div>
          <div>
            <div className="text-sm font-medium">Buffers</div>
            <div className="mt-1 flex items-center gap-3">
              <label className="text-sm">
                Meat protein
                <span className="mt-1 flex items-center gap-1">
                  <input
                    className={`${field} w-20`}
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    aria-label="Meat protein buffer percent"
                    value={pct(s.settings.bufferMeat)}
                    onChange={(e) => guideActions.setSettings({ bufferMeat: (Number(e.target.value) || 0) / 100 })}
                  />
                  %
                </span>
              </label>
              <label className="text-sm">
                Everything else
                <span className="mt-1 flex items-center gap-1">
                  <input
                    className={`${field} w-20`}
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    aria-label="Non-meat buffer percent"
                    value={pct(s.settings.bufferOther)}
                    onChange={(e) => guideActions.setSettings({ bufferOther: (Number(e.target.value) || 0) / 100 })}
                  />
                  %
                </span>
              </label>
            </div>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Per-category buffers are in Catalog &amp; settings.</p>
          </div>
          <div>
            <label htmlFor="og-asof" className="text-sm font-medium">Ordering on</label>
            <input
              id="og-asof"
              className={`${field} mt-1`}
              type="date"
              value={s.asOf}
              onChange={(e) => e.target.value && guideActions.update({ asOf: e.target.value })}
            />
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Stock is estimated at the end of this day.</p>
          </div>
        </div>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-zinc-700 dark:text-zinc-300">More options</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="text-sm">
              Usage driver
              <select className={`${field} mt-1`} value={s.settings.driver} onChange={(e) => guideActions.setSettings({ driver: e.target.value === "guests" ? "guests" : "sales" })}>
                <option value="sales">Per $1,000 of sales</option>
                <option value="guests">Per guest</option>
              </select>
            </label>
            {s.settings.driver === "guests" && (
              <label className="text-sm">
                Forecast guests (blank = from average check)
                <input
                  className={`${field} mt-1`}
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={s.forecastGuests ?? ""}
                  onChange={(e) => guideActions.update({ forecastGuests: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0) })}
                />
              </label>
            )}
            <label className="text-sm">
              Sales until the next delivery (blank = daily average)
              <input
                className={`${field} mt-1`}
                type="number"
                min="0"
                inputMode="numeric"
                value={s.leadSales ?? ""}
                onChange={(e) => guideActions.update({ leadSales: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0) })}
              />
            </label>
          </div>
        </details>
      </section>

      <section aria-labelledby="og-summary-h">
        <h2 id="og-summary-h" className="sr-only">Summary</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Suggested order" value={money0(guide.totals.cost)} detail={`${pctText(guide.totals.cost / Math.max(1, guide.weekSales))} of forecast sales`} />
          <Metric label="Products to order" value={`${guide.totals.orderLines}`} detail={`${guide.totals.packs} packs of ${guide.lines.length} products`} />
          <Metric label="Meat protein" value={money0(guide.totals.meatCost)} detail={`${pct(s.settings.bufferMeat)}% buffer`} />
          <Metric label="Everything else" value={money0(guide.totals.otherCost)} detail={`${pct(s.settings.bufferOther)}% buffer`} />
        </div>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <strong>Full count</strong> (all products, monthly)
            <Badge className={full.overdue ? badgeBad : badgeGood}>{full.overdue ? "Overdue" : "Done"}</Badge>
            <span className="text-zinc-500 dark:text-zinc-400">
              last {full.lastCounted ? prettyDate(full.lastCounted, false) : "never"}, next {full.next ? prettyDate(full.next, false) : "n/a"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <strong>Meat count</strong> (twice monthly)
            <Badge className={meat.overdue ? badgeBad : badgeGood}>{meat.overdue ? "Overdue" : "Done"}</Badge>
            <span className="text-zinc-500 dark:text-zinc-400">
              last {meat.lastCounted ? prettyDate(meat.lastCounted, false) : "never"}, next {meat.next ? prettyDate(meat.next, false) : "n/a"}
            </span>
          </div>
        </div>
        {(full.overdue || meat.overdue) && (
          <p className="mt-2 text-sm text-red-700 dark:text-red-400">
            A scheduled count is overdue, so estimates are running on old numbers. <a className="font-semibold underline" href={countHref(meat.overdue ? "meat" : "full")}>Count now</a>
          </p>
        )}
      </section>

      {(guide.warnings.length > 0 || alerts.length > 0 || flagged.length > 0 || needCount.length > 0) && (
        <section aria-labelledby="og-notes-h" className="space-y-2 text-sm">
          <h2 id="og-notes-h" className="sr-only">Things to check</h2>
          {guide.warnings.map((w) => (
            <div key={w} className="rounded-xl bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{w}</div>
          ))}
          {alerts.length > 0 && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              <strong>Price alerts ({Math.round(s.settings.priceAlertPct * 100)}% or more, last 3 weeks):</strong>{" "}
              {alerts.map((a, i) => (
                <span key={a.productId}>
                  {i > 0 && " · "}
                  {a.name} up {Math.round(a.change * 1000) / 10}% ({money(a.oldPrice)} to {money(a.newPrice)} on {prettyDate(a.date, false)})
                </span>
              ))}
            </div>
          )}
          {needCount.length > 0 && (
            <div className="rounded-xl bg-zinc-100 p-3 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              <strong>Never counted, no suggestion:</strong> {needCount.map((l) => l.name).join(", ")}. <a className="font-semibold underline" href={countHref("full")}>Enter a full count</a>
            </div>
          )}
          {flagged.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <strong>{flagged.length} {flagged.length === 1 ? "product has" : "products have"} a flag.</strong> Look for the warning marks in the table below.
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="og-guide-h" className="order-guide-print">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="og-guide-h" className="text-lg font-semibold">Suggested order guide</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Week of {prettyDate(weekStart, false)} to {prettyDate(weekEnd, false)} · forecast {money0(guide.weekSales)} · ordering {prettyDate(s.asOf)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show products with enough stock
            </label>
            <button className={btn} onClick={() => downloadText(`order-guide-${s.asOf}.csv`, orderGuideCsv(guide))}>Download CSV</button>
            <button className={btnPrimary} onClick={() => window.print()}>Print</button>
          </div>
        </div>

        <div className="mt-4 space-y-5">
          {guide.groups.map((g) => {
            const lines = showAll ? g.lines : g.orderLines;
            return (
              <div key={g.vendor.id} className="break-inside-avoid rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                  <div>
                    <h3 className="font-semibold">{g.vendor.name}</h3>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">Delivers {prettyDate(g.deliveryDate)} · {g.leadDays} {g.leadDays === 1 ? "day" : "days"} away · cover {g.leadDays + 7} days</div>
                  </div>
                  <div className="text-lg font-bold tabular-nums">{money(g.total)}</div>
                </div>
                {lines.length === 0 ? (
                  <p className="px-4 py-3 text-sm text-zinc-500 dark:text-zinc-400">Nothing to order from this vendor.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[40rem] text-left text-sm">
                      <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                        <tr>
                          <th className="px-4 py-2 font-medium">Product</th>
                          <th className="px-2 py-2 text-right font-medium">On hand (est.)</th>
                          <th className="px-2 py-2 text-right font-medium">Target</th>
                          <th className="px-2 py-2 text-right font-medium">Order</th>
                          <th className="px-2 py-2 text-right font-medium">Price</th>
                          <th className="px-4 py-2 text-right font-medium">Est. cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {lines.map((l) => (
                          <Fragment key={l.productId}>
                            <tr className={l.packs === 0 ? "text-zinc-400 dark:text-zinc-500" : ""}>
                              <td className="px-4 py-2 align-top">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-zinc-900 dark:text-zinc-100">{l.name}</span>
                                  <Badge className={l.isMeat ? badgeMeat : badgeOther}>{l.categoryName}</Badge>
                                  {l.flags.length > 0 && l.status !== "needs_count" && (
                                    <span title={l.flags.join(" ")} aria-label={`Flag: ${l.flags.join(" ")}`} className="cursor-help text-amber-600">&#9888;</span>
                                  )}
                                  <button
                                    className="text-xs font-medium text-emerald-700 hover:underline print:hidden dark:text-emerald-400"
                                    aria-expanded={open === l.productId}
                                    onClick={() => setOpen(open === l.productId ? null : l.productId)}
                                  >
                                    Why
                                  </button>
                                </div>
                                <div className="text-xs text-zinc-500 dark:text-zinc-400">{l.packLabel}</div>
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums align-top">{l.onHand === null ? "n/a" : `${qtyText(l.onHand)} ${l.unit}`}</td>
                              <td className="px-2 py-2 text-right tabular-nums align-top">{qtyText(l.target)} {l.unit}</td>
                              <td className="px-2 py-2 text-right align-top">
                                {l.packs > 0 ? (
                                  <>
                                    <div className="font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{l.packs} {l.packs === 1 ? "pack" : "packs"}</div>
                                    <div className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{qtyText(l.qty)} {l.unit}</div>
                                  </>
                                ) : (
                                  "none"
                                )}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums align-top">{money(l.price)}</td>
                              <td className="px-4 py-2 text-right font-semibold tabular-nums align-top">{l.packs > 0 ? money(l.cost) : ""}</td>
                            </tr>
                            {open === l.productId && (
                              <tr className="bg-zinc-50 dark:bg-zinc-950">
                                <td colSpan={6} className="px-4 py-2 text-xs text-zinc-600 dark:text-zinc-400">
                                  {explain(l, driverLabel)}
                                  {l.flags.length > 0 && <div className="mt-1 text-amber-700 dark:text-amber-400">{l.flags.join(" ")}</div>}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex items-baseline justify-between rounded-xl bg-zinc-900 px-4 py-3 text-white dark:bg-zinc-800">
          <span className="font-semibold">Total suggested order</span>
          <span className="text-2xl font-bold tabular-nums">{money(guide.totals.cost)}</span>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          Order = expected use until the delivery plus one week, plus the buffer, minus estimated on hand, rounded up to whole packs. Prices are the last invoice price.
        </p>
      </section>
    </div>
  );
}
