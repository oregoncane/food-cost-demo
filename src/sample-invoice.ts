import type { ParsedInvoice } from "./invoices";

/** A fictional supplier invoice for the Sample Bistro demo. Descriptions intentionally differ from ingredient names. */
export const SAMPLE_INVOICE: ParsedInvoice & { supplierAddress: string; billTo: string; terms: string } = {
  supplier: "Sample Foods Distributing",
  supplierAddress: "100 Sample Way, Anytown, USA",
  billTo: "Sample Bistro",
  terms: "Net 14",
  invoiceNumber: "SFD-48213",
  invoiceDate: "2026-12-01",
  lines: [
    { description: "Beef Ground 80/20 10# case", quantity: 3, unit: "case", unitPrice: 54.9, extended: 164.7 },
    { description: "Salmon Atlantic Fillet Skin-On 10# case", quantity: 2, unit: "case", unitPrice: 128.8, extended: 257.6 },
    { description: "Chicken Breast Boneless Skinless 40# case", quantity: 1, unit: "case", unitPrice: 159.2, extended: 159.2 },
    { description: "Lettuce Romaine Hearts 24 ct case", quantity: 1, unit: "case", unitPrice: 43.2, extended: 43.2 },
    { description: "Cream Heavy Whipping 36% 12/1 qt case", quantity: 1, unit: "case", unitPrice: 51.6, extended: 51.6 },
    { description: "Cheese Parmigiano Reggiano Grated 5# tub", quantity: 2, unit: "tub", unitPrice: 61.5, extended: 123 },
    { description: "Potato Russet 50# bag", quantity: 1, unit: "bag", unitPrice: 31, extended: 31 },
    { description: "Buns Brioche Burger 4in 48 ct pack", quantity: 3, unit: "pack", unitPrice: 25.92, extended: 77.76 },
    { description: "Napkins Dinner 2-ply 3000 ct case", quantity: 1, unit: "case", unitPrice: 38.5, extended: 38.5 },
  ],
};
