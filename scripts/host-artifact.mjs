export const hermesImports = [
  "react",
  "react/jsx-runtime",
  "@hermes/plugin-sdk",
];

export function verifyArtifact(hermes, title) {
  return {
    name: "verify-single-host-artifact",
    generateBundle(_options, bundle) {
      const entries = Object.values(bundle);
      if (entries.length !== 1 || entries[0].type !== "chunk")
        this.error("Expected one JS entry and no assets.");
      const [entry] = entries;
      const allowed = hermes ? hermesImports : [];
      if (
        entry.dynamicImports.length ||
        entry.imports.some((id) => !allowed.includes(id))
      ) {
        this.error("Unexpected runtime imports in host artifact.");
      }
      if (!hermes) {
        delete bundle[entry.fileName];
        this.emitFile({
          type: "asset",
          fileName: "index.html",
          source:
            '<!doctype html><html lang="en"><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width, initial-scale=1">' +
            `<title>${title}</title>${title === "Pyrakmon" ? "<style>html,body,#pyrakmon{height:100%;margin:0}</style>" : ""}<main id="pyrakmon"></main>` +
            '<script type="module">' +
            entry.code.replace(/<\/script/gi, "<\\/script") +
            "</script></html>",
        });
      }
    },
  };
}
