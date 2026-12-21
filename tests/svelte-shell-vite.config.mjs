import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  root,
  plugins: [svelte()],
  build: {
    rollupOptions: { input: resolve(root, "svelte-shell.html") },
    outDir: resolve(root, "../build/svelte-shell-test"),
    emptyOutDir: true,
  },
});
