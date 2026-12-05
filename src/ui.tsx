/** Shared class names and small components for the order guide screens. */
import type { ReactNode } from "react";

export const card = "rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900";
export const btn =
  "inline-flex items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700";
export const btnPrimary =
  "inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";
export const field =
  "w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100";
export const link = "font-medium text-emerald-700 hover:underline dark:text-emerald-400";

export const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const money0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
export const qtyText = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Tue Dec 8" from an ISO date. */
export const prettyDate = (iso: string, withDow = true) => {
  const d = new Date(iso + "T00:00:00Z");
  return `${withDow ? DAYS[d.getUTCDay()] + " " : ""}${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
export const DOW_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function Badge({ children, className }: { children: ReactNode; className: string }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>{children}</span>;
}
export const badgeMeat = "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300";
export const badgeOther = "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
export const badgeWarn = "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
export const badgeGood = "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300";
export const badgeBad = "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300";

export function Metric({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "warn" | "good" }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone === "warn" ? "text-amber-600 dark:text-amber-400" : tone === "good" ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{value}</div>
      {detail && <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{detail}</div>}
    </div>
  );
}

/** Save text as a file download (CSV) in the browser. */
export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
