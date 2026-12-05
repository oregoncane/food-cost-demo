# Food Cost Tracker — Live Demo

Interactive demo of a real-time food cost and inventory tracker for restaurants.
Receive a sample supplier invoice (or a CSV) and watch ingredient costs and stock update, ring up a dinner service, log waste, change supplier prices, and watch plate costs,
food cost %, stock levels, and reorder alerts update instantly.

**Live demo:** https://oregoncane.github.io/food-cost-demo/

Companion demos: [Labor Tracker](https://oregoncane.github.io/labor-tracker-demo/), [Churrasco Meat Cost](https://oregoncane.github.io/churrasco-meat-cost-demo/), [Churrasco Labor Tracker](https://oregoncane.github.io/churrasco-labor-tracker-demo/).

All data is sample data for a made-up bistro. Everything runs in your browser and nothing is sent anywhere. The main demo keeps nothing; the order guide keeps your counts, invoices and edits in this browser's local storage (Catalog & settings has a reset button).

## Weekly order guide

`#/order-guide` ([live](https://oregoncane.github.io/food-cost-demo/#/order-guide)): a suggested weekly order built from counts and invoices.

- Monthly full counts for every product, meat protein counted twice a month (days are settings). Enter counts on a phone (`#/order-guide/count`) or download and upload a count sheet CSV.
- Invoices (CSV, pasted rows or the sample) add received quantities and update pack prices. Increases of 5% or more are flagged. Photos and PDFs are not read.
- Usage = opening count + received - closing count, turned into a rate per $1,000 of sales (or per guest).
- Order = rate x forecast over (days until delivery + 7) x (1 + buffer), or the par minimum if higher, minus estimated on hand, rounded up to whole packs. Buffers: 10% meat protein, 20% everything else, editable globally and per category.
- Grouped by vendor with delivery dates, CSV export and a print view.

The math is in `src/order-guide.ts` (pure, tested with `npm test`); the same file is used by the private Food Cost Tracker app.

## Run locally

```bash
npm install
npm run dev
npm test
```

Built with Vite, React, TypeScript, and Tailwind CSS. Deploy with `./scripts/deploy.sh`, which builds and publishes `dist/` to the `gh-pages` branch that GitHub Pages serves. (`scripts/deploy.yml.example` is an optional GitHub Actions equivalent.)
