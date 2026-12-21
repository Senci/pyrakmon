import { resolve } from "node:path";
import { svgCore } from "../../scripts/svg-core.mjs";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const here = import.meta.dirname;
import { hermesImports, verifyArtifact } from "../../scripts/host-artifact.mjs";

export default defineConfig(({ mode }) => {
  const curve = mode.startsWith("curve-");
  const hermes = mode.endsWith("hermes");
  const target = hermes ? "hermes" : "browser";
  const root = resolve(here, "../..");
  return {
    plugins: [
      svgCore(),
      svelte({ emitCss: false }),
      verifyArtifact(
        hermes,
        curve
          ? "Pyrakmon · Linked curves"
          : "Vector Studio · Svelte host check",
      ),
    ],
    build: {
      outDir: resolve(
        root,
        "build",
        curve ? "svelte-curve" : "svelte-host",
        target,
      ),
      emptyOutDir: true,
      lib: {
        entry: resolve(
          curve ? resolve(root, "src/curve") : here,
          target + ".js",
        ),
        formats: ["es"],
        fileName: () => "plugin.js",
      },
      rolldownOptions: {
        external: hermes ? hermesImports : [],
        output: { codeSplitting: false },
      },
    },
  };
});
