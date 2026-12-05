import CatalogTab from "./CatalogTab";
import InvoicesTab from "./InvoicesTab";
import OrderGuideTab from "./OrderGuideTab";
import UsageTab from "./UsageTab";
import { countHref, guideHref, type GuideTab } from "./route";
import { btn } from "./ui";

const TABS: { id: GuideTab; label: string }[] = [
  { id: "guide", label: "Order guide" },
  { id: "usage", label: "Counts & usage" },
  { id: "invoices", label: "Invoices" },
  { id: "catalog", label: "Catalog & settings" },
];

export default function OrderGuidePage({ tab }: { tab: GuideTab }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-zinc-200 bg-white print:hidden dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="#/" className="flex items-center gap-2.5">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
            <span className="text-lg font-semibold tracking-tight">Food Cost Tracker</span>
          </a>
          <a className={btn} href={countHref()}>Count on phone</a>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <a href="#/" className="text-sm font-medium text-emerald-700 hover:underline print:hidden dark:text-emerald-400">&larr; Back to the demo</a>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Weekly order guide</h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-600 sm:text-base dark:text-zinc-400 print:hidden">
          Monthly counts for every product, twice-monthly counts for meat protein, and the invoices you received give each product&rsquo;s real usage. Set the sales forecast for the week and get a suggested order by vendor, with a 10% buffer on meat protein and 20% on everything else.
        </p>
        <nav aria-label="Order guide sections" className="mt-5 flex gap-1 overflow-x-auto border-b border-zinc-200 print:hidden dark:border-zinc-800">
          {TABS.map((t) => (
            <a
              key={t.id}
              href={guideHref(t.id)}
              aria-current={t.id === tab ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                t.id === tab
                  ? "border-emerald-600 text-emerald-700 dark:text-emerald-400"
                  : "border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              {t.label}
            </a>
          ))}
        </nav>
        <div className="mt-6">
          {tab === "guide" && <OrderGuideTab />}
          {tab === "usage" && <UsageTab />}
          {tab === "invoices" && <InvoicesTab />}
          {tab === "catalog" && <CatalogTab />}
        </div>
      </main>
      <footer className="border-t border-zinc-200 py-5 text-center text-xs text-zinc-500 print:hidden dark:border-zinc-800 dark:text-zinc-400">
        Demo with sample data for a made-up bistro. Everything is kept in this browser only; nothing is uploaded.
      </footer>
    </div>
  );
}
