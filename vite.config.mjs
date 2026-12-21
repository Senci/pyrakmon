import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { svgCore } from "./scripts/svg-core.mjs";
import { hermesImports, verifyArtifact } from "./scripts/host-artifact.mjs";

const notices = [
  "./LICENSE",
  "./node_modules/svelte/LICENSE.md",
  "./src/geometry/THIRD_PARTY_NOTICES.md",
  "./src/ui/LUCIDE-LICENSE.md",
  "./src/ui/TABLER-LICENSE.md",
]
  .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
  .join("\n");

export default defineConfig(({ mode }) => {
  const hermes = mode === "hermes";
  const target = hermes ? "hermes" : "browser";
  return {
    plugins: [
      svgCore(),
      svelte({ emitCss: false }),
      verifyArtifact(hermes, "Pyrakmon"),
    ],
    build: {
      outDir: `build/pyrakmon/${target}`,
      emptyOutDir: true,
      lib: {
        entry: `src/editor/${target}.js`,
        formats: ["es"],
        fileName: () => "plugin.js",
      },
      rolldownOptions: {
        external: hermes ? hermesImports : [],
        output: { codeSplitting: false, banner: `/*!\n${notices}*/` },
      },
    },
  };
});
