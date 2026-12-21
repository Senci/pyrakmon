import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { svgCore } from "../scripts/svg-core.mjs";
const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  root,
  plugins: [svgCore(), svelte()],
  build: {
    rollupOptions: { input: resolve(root, "svelte-canvas.html") },
    outDir: resolve(root, "../build/svelte-canvas-test"),
    emptyOutDir: true,
  },
});
