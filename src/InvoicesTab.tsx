import { useMemo, useState } from "react";
import InvoiceReceiving, { type InvoiceMeta, type PostedLine } from "./InvoiceReceiving";
import { guideActions, useGuideState } from "./guide-store";
import { type PostedInvoice, daysBetween, priceAlertsFromInvoices } from "./order-guide";
import { Badge, badgeWarn, card, money, prettyDate, qtyText } from "./ui";

export default function InvoicesTab() {
  const s = useGuideState();
  const [message, setMessage] = useState<string | null>(null);

  const ingredients = useMemo(
    () => s.products.map((p) => ({ id: p.id, name: p.name, baseUnit: p.unit, currentCost: p.price / p.packSize })),
    [s.products],
  );
  const invoices = useMemo(() => [...s.invoices].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)), [s.invoices]);
  const alerts = useMemo(() => priceAlertsFromInvoices(s.products, s.invoices, s.settings.priceAlertPct), [s.products, s.invoices, s.settings.priceAlertPct]);

  const onPost = (lines: PostedLine[], meta: InvoiceMeta) => {
    const duplicate = meta.invoiceNumber && s.invoices.some((i) => i.supplier === meta.supplier && i.invoiceNumber === meta.invoiceNumber);
    if (duplicate) {
      setMessage(`Invoice ${meta.invoiceNumber} from ${meta.supplier} is already posted, so it was not added again. Delete the earlier one first if you need to replace it.`);
      return;
    }
    const date = meta.invoiceDate ?? s.asOf;
    const inv: PostedInvoice = {
      id: `inv-${date}-${Date.now().toString(36)}`,
      supplier: meta.supplier,
      invoiceNumber: meta.invoiceNumber,
      date,
      lines: lines.map((l) => ({ productId: l.ingredientId, description: s.products.find((p) => p.id === l.ingredientId)?.name ?? l.ingredientId, baseQty: l.baseQty, baseUnitCost: l.baseUnitCost })),
    };
    const newAlerts = guideActions.postInvoice(inv);
    const total = inv.lines.reduce((a, l) => a + l.baseQty * l.baseUnitCost, 0);
    const late = daysBetween(date, s.asOf) < 0 ? " It is dated after the order date, so it will count as received once that date arrives." : "";
    setMessage(
      `Posted ${meta.supplier}${meta.invoiceNumber ? ` #${meta.invoiceNumber}` : ""} dated ${prettyDate(date)}: ${inv.lines.length} lines, ${money(total)} received. Pack prices were updated${newAlerts.length ? ` and ${newAlerts.length} price ${newAlerts.length === 1 ? "alert" : "alerts"} raised (${newAlerts.map((a) => `${a.name} up ${Math.round(a.change * 1000) / 10}%`).join(", ")})` : ""}. The order guide now counts these as received.${late}`,
    );
  };

  return (
    <div className="space-y-6">
      <InvoiceReceiving
        ingredients={ingredients}
        onPost={onPost}
        lastPosted={message}
        sample={s.pendingInvoice}
        alertPct={s.settings.priceAlertPct}
        allowPaste
        heading="Receive an invoice"
        intro="Load a supplier invoice (CSV, pasted rows, or the sample), check how each line was matched to your products, and post it. Quantities are converted to your count unit and added to what was received since the last count. Prices update the catalog. Increases of 5% or more are flagged."
      />

      {alerts.length > 0 && (
        <section className={card} aria-labelledby="inv-alerts-h">
          <h2 id="inv-alerts-h" className="text-lg font-semibold">Price increases of {Math.round(s.settings.priceAlertPct * 100)}% or more</h2>
          <ul className="mt-3 divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {alerts.map((a) => (
              <li key={a.productId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{a.name}</span> <span className="text-zinc-500 dark:text-zinc-400">#{a.invoiceNumber ?? "n/a"}, {prettyDate(a.date)}</span>
                </span>
                <span className="tabular-nums">
                  {money(a.oldPrice)} to {money(a.newPrice)} <Badge className={badgeWarn}>up {Math.round(a.change * 1000) / 10}%</Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={card} aria-labelledby="inv-posted-h">
        <h2 id="inv-posted-h" className="text-lg font-semibold">Posted invoices</h2>
        <div className="mt-3 max-h-96 overflow-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Supplier</th>
                <th className="py-2 pr-3 font-medium">Number</th>
                <th className="py-2 pr-3 text-right font-medium">Lines</th>
                <th className="py-2 pr-3 text-right font-medium">Value</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td className="py-2 pr-3">{prettyDate(i.date)}</td>
                  <td className="py-2 pr-3">{i.supplier}</td>
                  <td className="py-2 pr-3 text-zinc-500 dark:text-zinc-400">{i.invoiceNumber ?? ""}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{i.lines.length}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{money(i.lines.reduce((a, l) => a + l.baseQty * l.baseUnitCost, 0))}</td>
                  <td className="py-2 text-right">
                    <button className="text-xs font-medium text-red-700 hover:underline dark:text-red-400" onClick={() => guideActions.deleteInvoice(i.id)} aria-label={`Delete invoice ${i.invoiceNumber ?? i.id}`}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          {invoices.length} invoices, {qtyText(invoices.reduce((a, i) => a + i.lines.length, 0))} lines. Deleting an invoice removes its received quantities but leaves the catalog prices as they are.
        </p>
      </section>
    </div>
  );
}
