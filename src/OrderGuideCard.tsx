import { useMemo } from "react";
import { guideFor, useGuideState } from "./guide-store";
import { countHref, guideHref } from "./route";
import { btn, btnPrimary, card, money0, prettyDate } from "./ui";

/** Promo section on the main demo page: live headline numbers and links into the order guide. */
export default function OrderGuideCard() {
  const s = useGuideState();
  const g = useMemo(() => guideFor(s), [s]);
  const top = g.groups.filter((x) => x.total > 0).sort((a, b) => b.total - a.total).slice(0, 5);
  return (
    <section id="order-guide" className={`${card} mb-8 sm:mb-10`} aria-labelledby="og-card-h">
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">New</span>
          <h2 id="og-card-h" className="mt-3 text-2xl font-bold tracking-tight">Weekly order guide</h2>
          <p className="mt-2 text-zinc-600 dark:text-zinc-400">
            Count every product once a month and meat protein twice a month, enter your invoices, and the guide works out what you really use per $1,000 of sales. Type in next week&rsquo;s sales forecast and get a suggested order by vendor with a 10% buffer on meat protein and 20% on everything else, rounded to whole cases.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a className={btnPrimary} href={guideHref()}>Open the order guide</a>
            <a className={btn} href={countHref("meat")}>Count on your phone</a>
            <a className={btn} href={guideHref("invoices")}>Receive invoices</a>
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Suggested order, ordering {prettyDate(s.asOf)}
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums">{money0(g.totals.cost)}</div>
          <div className="text-sm text-zinc-500 dark:text-zinc-400">
            on a {money0(g.weekSales)} forecast · {g.totals.orderLines} products · meat {money0(g.totals.meatCost)}
          </div>
          <ul className="mt-3 divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            {top.map((x) => (
              <li key={x.vendor.id} className="flex justify-between py-1.5">
                <span>{x.vendor.name} <span className="text-zinc-500 dark:text-zinc-400">· {prettyDate(x.deliveryDate)}</span></span>
                <span className="tabular-nums">{money0(x.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
