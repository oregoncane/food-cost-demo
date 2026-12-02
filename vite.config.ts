import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Served from https://oregoncane.github.io/food-cost-demo/
export default defineConfig({
  base: "/food-cost-demo/",
  plugins: [react(), tailwindcss()],
});
