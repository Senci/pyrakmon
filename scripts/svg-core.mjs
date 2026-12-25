import { readFileSync } from "node:fs";
import { resolve } from "node:path";
export function svgCore() {
  const root = resolve(import.meta.dirname, "..");
  const prototype = resolve(root, "prototype/plugin.mjs");
  return {
    name: "shared-prototype-svg-core",
    resolveId: (id) => (id === "virtual:vector-svg-core" ? "\0" + id : null),
    load(id) {
      if (id !== "\0virtual:vector-svg-core") return;
      this.addWatchFile(prototype);
      const source = readFileSync(prototype, "utf8").match(
        /\/\/ CORE START\r?\n([\s\S]+?)\/\/ CORE END/,
      );
      if (!source) this.error("Missing shared SVG core in prototype.");
      return (
        source[1] +
        "\nexport { SAMPLE, rosetteSeed, mandalaDefaults, parseSVG, parseAllowedSVG, svgTextLimit, svgViewBox, parseCurve, curveText, dragCurve, makeMandala, mandalaTransform, mandalaOmitAttr, mandalaOmissions, applyMandalaOmissions, exportSVG, splitCurve, segmentPoints, changeNode, toggleSubpath, removeCurveNode, serializeSVG, nodeAt, editSVG, patternPath, refreshMandala, validateMandala, repeatSVG, unitsPx, documentPresets, svgLength, artBox, resizeDocument, blankDocument, inspectLaser, parseGcode };"
      );
    },
  };
}
