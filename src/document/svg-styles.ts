const svgNS = "http://www.w3.org/2000/svg";

/**
 * Properties the importer reads, each with two different fallback values. A
 * result that follows the fallback was not declared on the element itself.
 */
const fallbacks: Readonly<Record<string, readonly [string, string]>> = {
  color: ["rgb(1, 1, 1)", "rgb(2, 2, 2)"],
  fill: ["rgb(3, 3, 3)", "rgb(4, 4, 4)"],
  "fill-opacity": ["0.25", "0.5"],
  "fill-rule": ["nonzero", "evenodd"],
  stroke: ["rgb(3, 3, 3)", "rgb(4, 4, 4)"],
  "stroke-width": ["3", "4"],
  "stroke-opacity": ["0.25", "0.5"],
  "stroke-linecap": ["round", "square"],
  "stroke-linejoin": ["round", "bevel"],
  "stroke-miterlimit": ["3", "4"],
  "stroke-dasharray": ["3", "4"],
  "stroke-dashoffset": ["3", "4"],
  opacity: ["0.25", "0.5"],
  "vector-effect": ["none", "non-scaling-stroke"],
  "stop-color": ["rgb(3, 3, 3)", "rgb(4, 4, 4)"],
  "stop-opacity": ["0.25", "0.5"],
  display: ["inline", "block"],
  visibility: ["visible", "hidden"],
  overflow: ["visible", "hidden"],
  "paint-order": ["normal", "stroke"],
  transform: ["translate(3px)", "translate(4px)"],
  x: ["3px", "4px"],
  y: ["3px", "4px"],
  cx: ["3px", "4px"],
  cy: ["3px", "4px"],
  r: ["3px", "4px"],
  rx: ["3px", "4px"],
  ry: ["3px", "4px"],
  width: ["3px", "4px"],
  height: ["3px", "4px"],
  d: ['path("M3 3")', 'path("M4 4")'],
};
/** Not inherited, or only worth a warning: the plain result is enough. */
const plain = [
  "clip-path",
  "mask-image",
  "filter",
  "marker-start",
  "marker-mid",
  "marker-end",
  "mix-blend-mode",
  "transform-origin",
  "translate",
  "rotate",
  "scale",
];
/** CSS can set these too, but as attributes they are geometry, not styling. */
const geometric = new Set(
  "transform x y cx cy r rx ry width height d".split(" "),
);
const hints = [
  ...Object.keys(fallbacks).filter((key) => !geometric.has(key)),
  "clip-path",
  "mask",
  "filter",
  "marker-start",
  "marker-mid",
  "marker-end",
  "font-size",
];

export type Declared = ReadonlyMap<string, string>;

/**
 * Let the browser resolve style sheets, inline styles and attributes, but keep
 * inheritance to the caller, because `use` moves artwork to other parents.
 *
 * The probe is a copy in a frame that may not load anything. Scripts, handlers
 * and references are left out of the copy.
 */
export function readStyles(source: Document, omitted: Set<string>) {
  const frame = document.createElement("iframe");
  frame.inert = true;
  frame.setAttribute("sandbox", "allow-same-origin"); // No scripts, forms or navigation.
  frame.style.cssText =
    "position:fixed;inset:0 auto auto 0;width:1000px;height:1000px;border:0;visibility:hidden;pointer-events:none";
  document.body.append(frame);
  try {
    const page = frame.contentDocument!;
    const view = frame.contentWindow as Window & typeof globalThis;
    page.open();
    // The doctype matters: quirks mode would ignore case in class names.
    page.write(
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    );
    page.close();

    const attributes = new view.CSSStyleSheet();
    // Presentation attributes rank below every author rule, layered or not.
    attributes.replaceSync("@layer pyr-fallback, pyr-attributes;");
    const layer = attributes.cssRules[
      attributes.insertRule("@layer pyr-attributes{}", 1)
    ] as CSSLayerBlockRule;
    const nodes: Element[] = [],
      copies: Element[] = [];

    function copy(node: Element): Element {
      const svg = node.namespaceURI === svgNS;
      // Animations would change the very values that are read here.
      const unsafe =
        /^(?:script|foreignObject|image|feImage|style|animate.*|set)$/i;
      const next = page.createElementNS(
        svgNS,
        svg && !unsafe.test(node.localName) ? node.localName : "g",
      );
      if (!svg) return next; // A placeholder keeps :nth-child counting right.
      for (const { namespaceURI, name, value } of node.attributes)
        if (
          !namespaceURI &&
          !/^(?:on|href$|style$|transform$|xmlns)/i.test(name)
        )
          next.setAttribute(name, value);
      const inline = node.getAttribute("style");
      if (inline) (next as SVGElement).style.cssText = inline;
      const id = String(nodes.length);
      next.setAttribute("data-pyr-node", id);
      let rule: CSSStyleRule | undefined;
      for (const key of hints) {
        const value = node.getAttribute(key)?.trim();
        if (!value) continue;
        rule ??= layer.cssRules[
          layer.insertRule(`[data-pyr-node="${id}"]{}`, layer.cssRules.length)
        ] as CSSStyleRule;
        rule.style.setProperty(
          key,
          key === "font-size" && /^[\d.]+$/.test(value)
            ? `${value}px`
            : value.replace(/\s+icc-color\(.*\)$/i, ""),
        );
      }
      nodes.push(node);
      copies.push(next);
      for (const child of node.children) next.append(copy(child));
      return next;
    }
    page.documentElement.replaceWith(copy(source.documentElement));

    const sheets = Array.from(
      source.getElementsByTagNameNS(svgNS, "style"),
      (node) => {
        const text = node.textContent ?? "";
        if (/@import/i.test(text)) omitted.add("linked external content");
        if (/@(?:media|container)[^{]*(?:width|height|size|ratio)/i.test(text))
          omitted.add("conditional CSS");
        const sheet = new view.CSSStyleSheet({
          media: node.getAttribute("media") ?? "",
        });
        sheet.replaceSync(text);
        return sheet;
      },
    );

    // Origins depend on the real geometry, so read these without fallbacks.
    page.adoptedStyleSheets = [attributes, ...sheets];
    const rootStyle = view.getComputedStyle(copies[0]);
    if (
      rootStyle.backgroundImage !== "none" ||
      !/^(?:transparent|rgba\(0, 0, 0, 0\))$/.test(rootStyle.backgroundColor)
    )
      omitted.add("page background");
    const effects = copies.map((node) => {
      const style = view.getComputedStyle(node);
      const values = plain.map((key) => style.getPropertyValue(key));
      const box = style.getPropertyValue("transform-box");
      if (/^(?:fill|content)-box$/.test(box) && "getBBox" in node) {
        // The browser reports this origin relative to the shape's own box.
        const { x, y } = (node as SVGGraphicsElement).getBBox();
        const [left, top] =
          values[plain.indexOf("transform-origin")].split(" ");
        values[plain.indexOf("transform-origin")] =
          `${Number.parseFloat(left) + x} ${Number.parseFloat(top) + y}`;
      }
      return values;
    });

    const keys = Object.keys(fallbacks);
    const read = (pass: 0 | 1) => {
      const base = new view.CSSStyleSheet();
      base.replaceSync(
        `@layer pyr-fallback{*{${Object.entries(fallbacks)
          .map(([key, values]) => `${key}:${values[pass]}`)
          .join(";")}}}`,
      );
      page.adoptedStyleSheets = [attributes, base, ...sheets];
      return copies.map((node) => {
        const style = view.getComputedStyle(node);
        return keys.map((key) => style.getPropertyValue(key));
      });
    };
    const first = read(0),
      second = read(1);
    const result = new Map<Element, Declared>();
    for (const [i, node] of nodes.entries()) {
      const values = new Map<string, string>();
      for (const [j, key] of keys.entries()) {
        const value = first[i][j],
          other = second[i][j];
        if (value === other) values.set(key, value.replace(/px\b/g, ""));
        else if (
          value === fallbacks.color[0] &&
          other === fallbacks.color[1] &&
          /^(?:fill|stroke|stop-color)$/.test(key)
        )
          values.set(key, "currentColor");
      }
      for (const [j, key] of plain.entries()) {
        const value = effects[i][j];
        if (value && !/^(?:none|normal)$/.test(value)) values.set(key, value);
      }
      result.set(node, values);
    }
    const none: Declared = new Map();
    return (node: Element): Declared => result.get(node) ?? none;
  } finally {
    frame.remove();
  }
}
