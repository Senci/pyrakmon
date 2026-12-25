export const hermesImports = [
  "react",
  "react/jsx-runtime",
  "@hermes/plugin-sdk",
];

// Svelte seeds undefined caches on Element.prototype and Text.prototype to speed up
// property lookups. The Hermes catalog bars prototype writes, and reads work without them.
export function leavePrototypesAlone() {
  let found = false;
  return {
    name: "leave-prototypes-alone",
    transform: {
      filter: { id: /svelte\/src\/internal\/client\/dom\/operations\.js$/ },
      handler(code) {
        const parts = code.split(
          /if \(is_extensible\((?:element|text)_prototype\)\)/,
        );
        if (parts.length !== 3)
          this.error("Svelte's prototype seeding changed; review this patch.");
        found = true;
        return { code: parts.join("if (false)"), map: null };
      },
    },
    generateBundle() {
      if (!found) this.error("Svelte's DOM operations were not transformed.");
    },
  };
}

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
