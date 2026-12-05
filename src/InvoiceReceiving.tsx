"use client";

/**
 * "Receive an invoice" flow for the demo: load a sample invoice or a CSV, review the
 * auto-matched lines, then post. Everything stays in the browser; no files are uploaded anywhere.
 */
import { useState } from "react";
import {
  CSV_TEMPLATE,
  applyIngredient,
  buildReview,
  describePriceChange,
  lineIsPostable,
  lineTotal,
  parseInvoiceCsv,
  priceChange,
  type MatchableIngredient,
  type ParsedInvoice,
  type ReviewLine,
} from "./invoices";
import { SAMPLE_INVOICE } from "./sample-invoice";

export interface PostedLine {
  ingredientId: string;
  baseQty: number;
  baseUnitCost: number;
}

export interface InvoiceMeta {
  supplier: string;
  invoiceNumber: string | null;
  invoiceDate?: string | null;
  lineCount: number;
  skipped: number;
}

interface Props {
  ingredients: (MatchableIngredient & { currentCost: number })[];
  onPost: (lines: PostedLine[], meta: InvoiceMeta) => void;
  /** Message from the last successful post, shown after the form resets. */
  lastPosted: string | null;
  /** Sample invoice for the "Load sample invoice" button (defaults to the bistro sample). null hides the button. */
  sample?: (ParsedInvoice & { supplierAddress?: string; billTo?: string; terms?: string }) | null;
  heading?: string;
  intro?: string;
  /** Flag price increases at or above this fraction (0.05 = 5%) as alerts. */
  alertPct?: number;
  /** Show a "Paste CSV" box next to the file upload. */
  allowPaste?: boolean;
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const btn =
  "inline-flex items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700";
const btnPrimary =
  "inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";
const field =
  "w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100";


type Loaded = { invoice: ParsedInvoice; source: "sample" | "csv"; fileName?: string };

export default function InvoiceReceiving({ ingredients, onPost, lastPosted, sample = SAMPLE_INVOICE, heading = "Receive an invoice", intro, alertPct, allowPaste = false }: Props) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [review, setReview] = useState<ReviewLine[]>([]);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [fileKey, setFileKey] = useState(0);

  const byId = Object.fromEntries(ingredients.map((i) => [i.id, i]));

  const load = (l: Loaded, warnings: string[] = []) => {
    setLoaded(l);
    setReview(buildReview(l.invoice.lines, ingredients));
    setNotice(warnings.length ? { tone: "info", text: warnings.join(" ") } : null);
  };

  const loadSample = () => sample && load({ invoice: sample, source: "sample" });

  const readPasted = () => {
    const result = parseInvoiceCsv(pasteText);
    if (!result.ok) {
      setNotice({ tone: "error", text: result.error });
      return;
    }
    load({ invoice: result.invoice, source: "csv", fileName: "pasted text" }, result.warnings);
    setPasteOpen(false);
    setPasteText("");
  };

  const clear = () => {
    setLoaded(null);
    setReview([]);
    setNotice(null);
    setFileKey((k) => k + 1);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (file.type.startsWith("image/") || file.type === "application/pdf" || /\.(png|jpe?g|webp|gif|heic|pdf)$/.test(name)) {
      setNotice({
        tone: "info",
        text: "Reading photos and PDFs of invoices is a feature of the full product. This demo has no image or PDF reading, and nothing was uploaded. Try the sample invoice or a CSV instead.",
      });
      setFileKey((k) => k + 1);
      return;
    }
    if (file.type === "text/csv" || /\.(csv|txt)$/.test(name)) {
      if (file.size > 1_000_000) {
        setNotice({ tone: "error", text: "That file is too large for the demo (1 MB max)." });
        return;
      }
      const result = parseInvoiceCsv(await file.text());
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error });
        return;
      }
      load({ invoice: result.invoice, source: "csv", fileName: file.name }, result.warnings);
      return;
    }
    setNotice({ tone: "error", text: "Unsupported file type. Upload a CSV, or use the sample invoice." });
    setFileKey((k) => k + 1);
  };

  const setMatch = (idx: number, ingredientId: string) => {
    setReview((rows) =>
      rows.map((r, i) =>
        i === idx
          ? applyIngredient(r, ingredients.find((x) => x.id === ingredientId), "manual")
          : r,
      ),
    );
  };

  const setNumber = (idx: number, key: "baseQty" | "baseUnitCost", raw: string) => {
    const n = raw === "" ? null : Number(raw);
    setReview((rows) =>
      rows.map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, [key]: n !== null && Number.isFinite(n) && n >= 0 ? n : null, method: "manual" as const };
        const ok = next.ingredientId && next.baseQty !== null && next.baseUnitCost !== null;
        return { ...next, issue: ok ? undefined : next.ingredientId ? "Enter quantity and unit cost" : next.issue };
      }),
    );
  };

  const postable = review.filter(lineIsPostable);
  const skipped = review.length - postable.length;

  const changes = postable
    .map((l) => ({ l, ing: byId[l.ingredientId!], c: priceChange(byId[l.ingredientId!].currentCost, l.baseUnitCost!) }))
    .filter((x) => x.c !== null && Math.abs(x.c) >= 0.005);

  const isAlert = (c: number | null) => alertPct !== undefined && c !== null && c >= alertPct - 1e-9;
  const alerts = changes.filter((x) => isAlert(x.c));

  const post = () => {
    if (!loaded || postable.length === 0) return;
    onPost(
      postable.map((l) => ({ ingredientId: l.ingredientId!, baseQty: l.baseQty!, baseUnitCost: l.baseUnitCost! })),
      { supplier: loaded.invoice.supplier, invoiceNumber: loaded.invoice.invoiceNumber ?? null, invoiceDate: loaded.invoice.invoiceDate ?? null, lineCount: postable.length, skipped },
    );
    clear();
  };

  const invoice = loaded?.invoice;
  const total = invoice ? invoice.lines.reduce((s, l) => s + lineTotal(l), 0) : 0;
  const extras = loaded?.source === "sample" && sample?.billTo ? { supplierAddress: sample.supplierAddress ?? "", billTo: sample.billTo, terms: sample.terms ?? "" } : null;

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900" aria-labelledby="inv-recv-h">
      <h2 id="inv-recv-h" className="text-lg font-semibold">{heading}</h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        {intro ?? "Skip the manual entry. Load a supplier invoice, check how each line was matched, and post it. On-hand quantities, ingredient costs, plate costs and food cost % all update."}
      </p>

      {lastPosted && !loaded && (
        <div role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {lastPosted}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {sample && <button className={btnPrimary} onClick={loadSample}>Load sample invoice</button>}
        <label className={`${btn} cursor-pointer`}>
          Upload CSV
          <input key={`csv-${fileKey}`} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <label className={`${btn} cursor-pointer`}>
          Upload photo or PDF
          <input key={`img-${fileKey}`} type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        {allowPaste && (
          <button className={btn} onClick={() => setPasteOpen((o) => !o)} aria-expanded={pasteOpen}>
            Paste CSV
          </button>
        )}
        <a
          className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`}
          download="invoice-template.csv"
        >
          Download CSV template
        </a>
      </div>
      {allowPaste && pasteOpen && (
        <div className="mt-3">
          <label className="text-sm font-medium" htmlFor="inv-paste">Paste invoice rows (same columns as the CSV template)</label>
          <textarea
            id="inv-paste"
            className={`${field} mt-1 h-32 font-mono text-xs`}
            placeholder={CSV_TEMPLATE}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <button className={`${btnPrimary} mt-2`} disabled={!pasteText.trim()} onClick={readPasted}>Read pasted invoice</button>
        </div>
      )}
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Files are read in your browser. Nothing is uploaded or stored.</p>

      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`mt-4 rounded-xl p-3 text-sm ${
            notice.tone === "error"
              ? "bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-200"
              : "bg-sky-50 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200"
          }`}
        >
          {notice.text}
          {notice.tone === "info" && !loaded && /photos and PDFs/.test(notice.text) && (
            <button className="ml-2 font-semibold underline" onClick={loadSample}>Use the sample invoice</button>
          )}
        </div>
      )}

      {invoice && (
        <div className="mt-6 space-y-6">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              1. Invoice {loaded?.source === "csv" ? `(from ${loaded.fileName})` : "(sample)"}
            </h3>
            <div className="mt-2 rounded-xl border border-zinc-300 bg-zinc-50 p-4 text-sm dark:border-zinc-700 dark:bg-zinc-950">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-base font-bold">{invoice.supplier}</div>
                  {extras && <div className="text-zinc-500 dark:text-zinc-400">{extras.supplierAddress}</div>}
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold tracking-widest text-zinc-400">INVOICE</div>
                  <div># {invoice.invoiceNumber ?? "n/a"}</div>
                  <div className="text-zinc-500 dark:text-zinc-400">{invoice.invoiceDate ?? "date not given"}</div>
                </div>
              </div>
              {extras && (
                <div className="mt-2 text-zinc-500 dark:text-zinc-400">
                  Bill to: {extras.billTo} · Terms: {extras.terms}
                </div>
              )}
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[34rem] text-left">
                  <thead className="border-b border-zinc-300 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">Item</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Qty</th>
                      <th className="py-1.5 pr-3 font-medium">Unit</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Unit price</th>
                      <th className="py-1.5 text-right font-medium">Extended</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {invoice.lines.map((l, i) => (
                      <tr key={i}>
                        <td className="py-1.5 pr-3">
                          {l.description}
                          {l.pack && <span className="text-zinc-500 dark:text-zinc-400"> · {l.pack}</span>}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{l.quantity}</td>
                        <td className="py-1.5 pr-3 text-zinc-500 dark:text-zinc-400">{l.unit ?? ""}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{money(l.unitPrice)}</td>
                        <td className="py-1.5 text-right tabular-nums">{money(lineTotal(l))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-zinc-300 font-semibold dark:border-zinc-700">
                      <td colSpan={4} className="py-2 pr-3 text-right">Total</td>
                      <td className="py-2 text-right tabular-nums">{money(total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">2. Review matches</h3>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Each line is matched to an ingredient and its case or bag size is converted to the unit you track (10# case becomes 10 lb). Change a match or edit the converted numbers if something is off. Lines without a match are skipped.
            </p>
            {alerts.length > 0 && (
              <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                <strong>Price alert ({Math.round((alertPct ?? 0) * 100)}% or more):</strong>{" "}
                {alerts.map(({ ing, l }, i) => (
                  <span key={l.key}>
                    {i > 0 && " · "}
                    {describePriceChange(ing.name, ing.currentCost, l.baseUnitCost!)}
                  </span>
                ))}
                . Check the invoice against the price you agreed before you post it.
              </div>
            )}
            {changes.length > 0 && (
              <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <strong>Price changes:</strong>{" "}
                {changes.map(({ ing, l }, i) => (
                  <span key={l.key}>
                    {i > 0 && " · "}
                    {describePriceChange(ing.name, ing.currentCost, l.baseUnitCost!)}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[52rem] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Invoice item</th>
                    <th className="py-2 pr-3 font-medium">Matched ingredient</th>
                    <th className="py-2 pr-3 font-medium">Qty received</th>
                    <th className="py-2 pr-3 font-medium">Cost per unit</th>
                    <th className="py-2 pr-3 font-medium">Vs. current</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {review.map((r, i) => {
                    const ing = r.ingredientId ? byId[r.ingredientId] : undefined;
                    const c = ing && r.baseUnitCost !== null ? priceChange(ing.currentCost, r.baseUnitCost) : null;
                    const unmatched = !r.ingredientId;
                    const ok = lineIsPostable(r);
                    return (
                      <tr key={r.key} className={unmatched || !ok ? "bg-amber-50/70 dark:bg-amber-950/20" : ""}>
                        <td className="py-2 pr-3 align-top">
                          <div className="font-medium">{r.description}</div>
                          {r.basis && <div className="text-xs text-zinc-500 dark:text-zinc-400">{r.basis}</div>}
                        </td>
                        <td className="py-2 pr-3 align-top">
                          <select
                            className={field}
                            aria-label={`Ingredient for ${r.description}`}
                            value={r.ingredientId ?? ""}
                            onChange={(e) => setMatch(i, e.target.value)}
                          >
                            <option value="">No match (skip)</option>
                            {ingredients.map((x) => (
                              <option key={x.id} value={x.id}>{x.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 pr-3 align-top">
                          <div className="flex items-center gap-1.5">
                            <input
                              className={`${field} w-24`}
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              aria-label={`Quantity received for ${r.description}`}
                              disabled={!ing}
                              value={r.baseQty ?? ""}
                              onChange={(e) => setNumber(i, "baseQty", e.target.value)}
                            />
                            <span className="text-zinc-500 dark:text-zinc-400">{ing?.baseUnit}</span>
                          </div>
                        </td>
                        <td className="py-2 pr-3 align-top">
                          <div className="flex items-center gap-1.5">
                            <span className="text-zinc-500 dark:text-zinc-400">$</span>
                            <input
                              className={`${field} w-24`}
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              aria-label={`Cost per unit for ${r.description}`}
                              disabled={!ing}
                              value={r.baseUnitCost ?? ""}
                              onChange={(e) => setNumber(i, "baseUnitCost", e.target.value)}
                            />
                            {ing && <span className="text-zinc-500 dark:text-zinc-400">/{ing.baseUnit}</span>}
                          </div>
                        </td>
                        <td className="py-2 pr-3 align-top">
                          {ing ? (
                            <div>
                              <div className="text-xs text-zinc-500 dark:text-zinc-400">was {money(ing.currentCost)}</div>
                              {c !== null && Math.abs(c) >= 0.005 ? (
                                <span
                                  className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                                    isAlert(c)
                                      ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                                      : c > 0
                                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                  }`}
                                >
                                  {c > 0 ? "up" : "down"} {Math.round(Math.abs(c) * 100)}%{isAlert(c) ? " · alert" : ""}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            "\u2014"
                          )}
                        </td>
                        <td className="py-2 align-top">
                          {ok ? (
                            <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                              {r.method === "manual" ? "Edited" : "Matched"}
                            </span>
                          ) : (
                            <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              {unmatched ? "Needs a match" : "Needs attention"}
                            </span>
                          )}
                          {r.issue && !unmatched && <div className="mt-1 max-w-[14rem] text-xs text-amber-700 dark:text-amber-400">{r.issue}</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button className={btnPrimary} disabled={postable.length === 0} onClick={post}>
                Post invoice ({postable.length} {postable.length === 1 ? "line" : "lines"})
              </button>
              <button className={btn} onClick={clear}>Cancel</button>
              {skipped > 0 && (
                <span className="text-sm text-amber-700 dark:text-amber-400">
                  {skipped} {skipped === 1 ? "line needs" : "lines need"} a match and will be skipped.
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
