# Food Cost Tracker — Live Demo

Interactive demo of a real-time food cost and inventory tracker for restaurants.
Receive a sample supplier invoice (or a CSV) and watch ingredient costs and stock update, ring up a dinner service, log waste, change supplier prices, and watch plate costs,
food cost %, stock levels, and reorder alerts update instantly.

**Live demo:** https://oregoncane.github.io/food-cost-demo/

Companion demos: [Labor Tracker](https://oregoncane.github.io/labor-tracker-demo/), [Churrasco Meat Cost](https://oregoncane.github.io/churrasco-meat-cost-demo/), [Churrasco Labor Tracker](https://oregoncane.github.io/churrasco-labor-tracker-demo/).

All data is sample data for a made-up bistro. Everything runs in your browser; nothing is saved or sent anywhere.

## Run locally

```bash
npm install
npm run dev
```

Built with Vite, React, TypeScript, and Tailwind CSS. Deploy with `./scripts/deploy.sh`, which builds and publishes `dist/` to the `gh-pages` branch that GitHub Pages serves. (`scripts/deploy.yml.example` is an optional GitHub Actions equivalent.)
