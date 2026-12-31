import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { svgCore } from "./scripts/svg-core.mjs";
import {
  hermesImports,
  leavePrototypesAlone,
  verifyArtifact,
} from "./scripts/host-artifact.mjs";
import { verifiedNotices } from "./scripts/cmyk/assemble.mjs";

const notices = [
  "./LICENSE",
  "./node_modules/svelte/LICENSE.md",
  "./src/geometry/THIRD_PARTY_NOTICES.md",
  "./src/ui/LUCIDE-LICENSE.md",
  "./src/ui/TABLER-LICENSE.md",
  "./src/swatches/TAILWIND-LICENSE.md",
  "./src/text/OPENTYPE-LICENSE.md",
]
  .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
  .join("\n");

export default defineConfig(({ mode }) => {
  const hermes = mode === "hermes";
  const target = hermes ? "hermes" : "browser";
  const cmyk = process.env.PYRAKMON_CMYK === "1";
  const linkedNotices = cmyk
    ? `\n${verifiedNotices().replaceAll("*/", "* /")}`
    : "";
  return {
    define: { "import.meta.env.PYRAKMON_CMYK": JSON.stringify(cmyk) },
    plugins: [
      svgCore(),
      leavePrototypesAlone(),
      svelte({ emitCss: false }),
      verifyArtifact(hermes, "Pyrakmon"),
    ],
    build: {
      // People review the committed Hermes bundle, so keep its names.
      minify: hermes ? false : undefined,
      outDir: `build/pyrakmon/${target}`,
      emptyOutDir: true,
      lib: {
        entry: `src/editor/${target}.js`,
        formats: ["es"],
        fileName: () => "plugin.js",
      },
      rolldownOptions: {
        external: hermes ? hermesImports : [],
        output: {
          codeSplitting: false,
          // Keep licenses; the documentation of the libraries is not needed there.
          comments: hermes
            ? { legal: true, annotation: false, jsdoc: false }
            : undefined,
          banner: `/*!\n${notices}${linkedNotices}*/`,
        },
      },
    },
  };
});
