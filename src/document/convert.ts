import { cleanName, uniqueName } from "./names";
import { artBox, parseSVG, svgLength, svgTextLimit } from "./svg";

export interface ConvertedSVG {
  readonly root: SVGSVGElement;
  /** Content that can't be kept, in plain words. Empty when nothing visible changes. */
  readonly omitted: readonly string[];
}

const svgNS = "http://www.w3.org/2000/svg";
const inkscapeNS = "http://www.inkscape.org/namespaces/inkscape";
const elementLimit = 1500;
const geometry: Readonly<Record<string, readonly string[]>> = {
  svg: ["width", "height", "viewBox", "preserveAspectRatio", "version"],
  g: [],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  polyline: ["points"],
  polygon: ["points"],
  path: ["d"],
};
const presentation = [
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "opacity",
  "vector-effect",
];
/** Appearance the editor has no equivalent for, unless it is the default value. */
const effects: Readonly<Record<string, string>> = {
  "clip-path": "clipping",
  mask: "masks",
  filter: "filters",
  "marker-start": "line markers",
  "marker-mid": "line markers",
  "marker-end": "line markers",
  "mix-blend-mode": "blend modes",
  "transform-origin": "CSS transforms",
};
const containers = new Set(["g", "a", "svg", "symbol", "switch"]);
/** Definitions and data that draw nothing where they stand. */
const silent = new Set([
  "defs",
  "metadata",
  "style",
  "script",
  "symbol",
  "linearGradient",
  "radialGradient",
  "pattern",
  "clipPath",
  "mask",
  "filter",
  "marker",
  "view",
  "cursor",
  "font",
  "font-face",
  "color-profile",
  "namedview",
]);
const named: Readonly<Record<string, string>> = {
  text: "text",
  flowRoot: "text",
  image: "images",
  foreignObject: "embedded HTML",
};

interface Rule {
  readonly selector: string;
  readonly weight: number;
  readonly style: CSSStyleDeclaration;
}
interface Context {
  readonly color: string;
  /** Paints inherited as the keyword `currentColor`. */
  readonly current: ReadonlySet<string>;
  readonly hidden: boolean;
  readonly filled: boolean;
  readonly stroked: boolean;
  /** Inside `use`: IDs would repeat, and references can loop. */
  readonly uses: readonly Element[];
}

/** Strict files open untouched; anything else is converted, or rejected with the reason. */
export function openSVG(
  text: string,
): ConvertedSVG & { readonly converted: boolean } {
  let refusal: unknown;
  try {
    return { root: parseSVG(text), omitted: [], converted: false };
  } catch (error) {
    refusal = error;
  }
  const result = convertSVG(text);
  if (!result.root.querySelector(Object.keys(geometry).slice(2).join(",")))
    throw refusal;
  return { ...result, converted: true };
}

/** Turn foreign but valid SVG into the editor's subset. Never loads or runs anything. */
export function convertSVG(text: string): ConvertedSVG {
  if (text.length > svgTextLimit || /<!ENTITY|<!DOCTYPE[^>]*\[/i.test(text))
    throw Error("SVG is too large or defines its own entities.");
  const plain = text
    .replace(/<!DOCTYPE[^>]*>/i, "")
    // Hand-written files often leave out the namespace that <svg> implies.
    .replace(/<svg(?=[\s>])(?![^>]*\sxmlns\s*=)/i, `<svg xmlns="${svgNS}"`);
  const source = new DOMParser().parseFromString(plain, "image/svg+xml");
  const svg = source.documentElement;
  if (
    svg.namespaceURI !== svgNS ||
    svg.localName !== "svg" ||
    source.querySelector("parsererror")
  )
    throw Error("Not a valid SVG document.");
  const output = source.implementation.createDocument(svgNS, "svg");
  const omitted = new Set<string>();
  const rules = readRules(source, omitted);
  let count = 0;
  const names = new Set(
    Array.from(source.querySelectorAll("[id]"), (node) => node.id),
  );

  const defs = output.createElementNS(svgNS, "defs");
  const gradients = new Map<Element, string | null>();
  const signatures = new Map<string, string>();

  function make(name: string) {
    if (++count > elementLimit)
      throw Error(`This editor supports up to 1,500 elements.`);
    return output.createElementNS(svgNS, name);
  }

  function byReference(value: string | null) {
    const id = value?.match(/^\s*(?:url\(\s*)?["']?#([^"')]+)["']?\s*\)?/)?.[1];
    return id ? source.getElementById(decodeURIComponentSafe(id)) : null;
  }

  function solid(value: string, property: string): string {
    const paint = value.match(/^url\([^)]*\)\s*(.*)$/i);
    if (!paint) {
      if (/^context-/i.test(value) || /var\(/i.test(value)) {
        omitted.add("CSS variables");
        return property === "stroke" ? "none" : "#808080";
      }
      return simpleColor(value);
    }
    const target = byReference(value);
    if (!target) return simpleColor(paint[1].trim() || "none");
    if (/Gradient$/.test(target.localName)) {
      const id = gradient(target);
      return id ? `url(#${id})` : "none";
    }
    omitted.add("patterns (replaced by gray)");
    return "#808080";
  }

  /** Flatten links, styles and percentages into one self-contained gradient. */
  function gradient(target: Element): string | null {
    const known = gradients.get(target);
    if (known !== undefined) return known;
    const chain: Element[] = [];
    for (
      let at: Element | null = target;
      at && !chain.includes(at) && /Gradient$/.test(at.localName);
      at = byReference(
        at.getAttribute("href") ??
          at.getAttributeNS("http://www.w3.org/1999/xlink", "href"),
      )
    )
      chain.push(at);
    const stops = chain
      .map((item) =>
        Array.from(item.children).filter(
          ({ localName }) => localName === "stop",
        ),
      )
      .find((items) => items.length);
    if (!stops) {
      gradients.set(target, null);
      return null;
    }
    const kind = target.localName;
    const read = (key: string) =>
      chain
        .find((item) => item.hasAttribute(key))
        ?.getAttribute(key)
        ?.trim();
    const next = output.createElementNS(svgNS, kind);
    const absolute = read("gradientUnits") === "userSpaceOnUse";
    if (absolute) next.setAttribute("gradientUnits", "userSpaceOnUse");
    const [, , width, height] = artBox(svg as unknown as SVGSVGElement);
    const across = {
      x: width,
      y: height,
      r: Math.hypot(width, height) / Math.SQRT2,
    };
    const defaults: Record<string, string | undefined> =
      kind === "linearGradient"
        ? { x1: "0%", y1: "0%", x2: "100%", y2: "0%" }
        : {
            cx: "50%",
            cy: "50%",
            r: "50%",
            fx: undefined,
            fy: undefined,
            fr: undefined,
          };
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = read(key) ?? (absolute ? fallback : undefined);
      if (!value) continue;
      // The document can be resized later, so percentages become numbers now.
      const axis = /x/.test(key) ? "x" : /y/.test(key) ? "y" : "r";
      next.setAttribute(
        key,
        !absolute
          ? value
          : value.endsWith("%")
            ? String((Number.parseFloat(value) / 100) * across[axis])
            : String(pixels(value)),
      );
    }
    for (const key of ["gradientTransform", "spreadMethod"]) {
      const value = read(key);
      if (value) next.setAttribute(key, value);
    }
    for (const stop of stops) {
      const css = cascade(stop, rules);
      const item = output.createElementNS(svgNS, "stop");
      item.setAttribute("offset", stop.getAttribute("offset")?.trim() || "0");
      let color = css.get("stop-color") ?? "#000000";
      if (/^currentcolor$/i.test(color)) {
        color = "#000000";
        for (let at: Element | null = stop; at; at = at.parentElement) {
          const own = cascade(at, rules).get("color");
          if (!own || /^(?:inherit|currentcolor|unset)$/i.test(own)) continue;
          color = own;
          break;
        }
      }
      item.setAttribute("stop-color", solid(color, "stop-color"));
      const opacity = css.get("stop-opacity");
      if (opacity) item.setAttribute("stop-opacity", opacity);
      next.append(item);
    }
    const signature = new XMLSerializer().serializeToString(next);
    let id = signatures.get(signature);
    if (!id) {
      id = uniqueName("gradient", names);
      names.add(id);
      next.id = id;
      signatures.set(signature, id);
      defs.append(next);
    }
    gradients.set(target, id);
    return id;
  }

  function convert(
    node: Element,
    parent: Element,
    context: Context,
    depth: number,
  ) {
    if (node.namespaceURI !== svgNS) return;
    const name = node.localName;
    if (depth > 30) throw Error("SVG groups are nested too deeply.");
    if (silent.has(name) && !(name === "symbol" && context.uses.length)) return;
    if (name === "title" || name === "desc") {
      const label = make(name);
      label.textContent = node.textContent;
      parent.append(label);
      return;
    }
    if (/^(?:animate|set$)/.test(name)) {
      omitted.add("animation");
      return;
    }
    const css = cascade(node, rules);
    const visibility = css.get("visibility");
    const hidden = visibility
      ? visibility === "hidden" || visibility === "collapse"
      : context.hidden;
    const container = containers.has(name);
    if (!container && name !== "use" && !geometry[name]) {
      omitted.add(named[name] ?? `unsupported <${name}> elements`);
      return;
    }

    const next = make(geometry[name] && name !== "svg" ? name : "g");
    if (!context.uses.length) {
      const label = cleanName(node.getAttributeNS(inkscapeNS, "label") ?? "");
      // Layer names such as "Cut" say more than the generated "layer1".
      if (label) next.id = uniqueName(label, names);
      else if (node.id) next.id = node.id;
      names.add(next.id);
    }
    for (const key of geometry[name] ?? []) {
      const value = node.getAttribute(key);
      if (value !== null && name !== "svg") next.setAttribute(key, value);
    }
    // Shapes in a hidden group can turn themselves visible, so leaves decide.
    if (css.get("display") === "none" || (hidden && next.localName !== "g"))
      next.setAttribute("display", "none");
    const inner = paint(node, next, css, context, hidden);
    const steps = [node.getAttribute("transform")?.trim() ?? ""];
    if (name === "use" || name === "svg") {
      const x = pixels(node.getAttribute("x")),
        y = pixels(node.getAttribute("y"));
      if (x || y) steps.push(`translate(${x} ${y})`);
    }
    if (name === "svg" && context.uses.at(-1) !== node)
      steps.push(viewport(node, node));

    if (name === "use") {
      const href =
        node.getAttribute("href") ??
        node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      const target = byReference(href);
      if (!target) {
        if (href && !href.trim().startsWith("#"))
          omitted.add("linked external content");
        return;
      }
      if (context.uses.includes(target) || target.contains(node)) return;
      const nested = { ...inner, uses: [...context.uses, target] };
      if (target.localName === "symbol" || target.localName === "svg")
        steps.push(viewport(target, node));
      convert(target, next, nested, depth + 1);
    } else if (container) {
      const children =
        name === "switch" ? switchChild(node) : Array.from(node.children);
      for (const child of children) convert(child, next, inner, depth + 1);
    } else
      for (const child of node.children) convert(child, next, inner, depth + 1);
    const transform = steps.filter(Boolean).join(" ");
    if (transform) next.setAttribute("transform", transform);
    parent.append(next);
  }

  /** Scale a nested viewport into place. Its clipping has no equivalent. */
  function viewport(node: Element, size: Element) {
    const box = node
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    const clips = !/visible|auto/.test(
      cascade(node, rules).get("overflow") ?? "",
    );
    if (clips) omitted.add("clipping of nested drawings");
    if (box?.length !== 4 || !box.every(Number.isFinite)) return "";
    const width = pixels(
        size.getAttribute("width") ?? node.getAttribute("width"),
      ),
      height = pixels(
        size.getAttribute("height") ?? node.getAttribute("height"),
      );
    if (!width || !height || box[2] <= 0 || box[3] <= 0) {
      if (box[0] || box[1]) return `translate(${-box[0]} ${-box[1]})`;
      return "";
    }
    const fit = node.getAttribute("preserveAspectRatio") ?? "xMidYMid";
    const scales = [width / box[2], height / box[3]];
    if (!/none/.test(fit)) {
      const scale = /slice/.test(fit)
        ? Math.max(...scales)
        : Math.min(...scales);
      scales.fill(scale);
    }
    const align = (axis: string, free: number) =>
      new RegExp(`${axis}Min`, "i").test(fit) || /none/.test(fit)
        ? 0
        : new RegExp(`${axis}Max`, "i").test(fit)
          ? free
          : free / 2;
    const x = align("x", width - box[2] * scales[0]) - box[0] * scales[0],
      y = align("Y", height - box[3] * scales[1]) - box[1] * scales[1];
    return `translate(${x} ${y}) scale(${scales[0]} ${scales[1]})`;
  }

  function paint(
    node: Element,
    next: Element,
    css: ReadonlyMap<string, string>,
    context: Context,
    hidden: boolean,
  ): Context {
    const own = css.get("color");
    const color =
      own && !/^(?:inherit|currentcolor|unset)$/i.test(own)
        ? simpleColor(own)
        : context.color;
    const current = new Set(context.current);
    for (const key of presentation) {
      const value = css.get(key);
      if (!value || /^(?:inherit|unset|revert|revert-layer)$/i.test(value)) {
        if (current.has(key) && color !== context.color)
          next.setAttribute(key, color);
        continue;
      }
      if (key === "fill" || key === "stroke") {
        if (/^currentcolor$/i.test(value)) {
          current.add(key);
          next.setAttribute(key, color);
        } else {
          current.delete(key);
          next.setAttribute(key, solid(value, key));
        }
      } else next.setAttribute(key, value);
    }
    for (const [key, label] of Object.entries(effects)) {
      const value = css.get(key);
      if (!value || /^(?:none|normal|inherit)$/i.test(value)) continue;
      if (/^url/i.test(value) && !byReference(value)) continue;
      omitted.add(label);
    }
    if (css.has("transform:css")) omitted.add("CSS transforms");
    const shows = (key: "fill" | "stroke", inherited: boolean) =>
      css.has(key) ? !/^(?:none|transparent)$/i.test(css.get(key)!) : inherited;
    const filled = shows("fill", context.filled),
      stroked = shows("stroke", context.stroked);
    // Order only shows where a fill and a stroke overlap.
    if (
      filled &&
      stroked &&
      /^(?:stroke|markers stroke)/.test(css.get("paint-order") ?? "")
    )
      omitted.add("custom paint order");
    return { color, current, hidden, filled, stroked, uses: context.uses };
  }

  const root = output.documentElement;
  const base: Context = {
    color: "#000000",
    current: new Set(),
    hidden: false,
    filled: true,
    stroked: false,
    uses: [],
  };
  const css = cascade(svg, rules);
  if (css.get("display") === "none") throw Error("The whole SVG is hidden.");
  for (const key of geometry.svg) {
    const value = svg.getAttribute(key);
    if (value === null) continue;
    if ((key === "width" || key === "height") && !svgLength(value)) continue;
    root.setAttribute(key, value);
  }
  if (svg.id) root.id = svg.id;
  const transform = svg.getAttribute("transform");
  if (transform) root.setAttribute("transform", transform);
  const inner = paint(
    svg,
    root,
    css,
    base,
    /hidden|collapse/.test(css.get("visibility") ?? ""),
  );
  for (const child of svg.children) convert(child, root, inner, 1);
  if (defs.children.length) root.prepend(defs);
  // The strict importer stays the only way in.
  return {
    root: parseSVG(new XMLSerializer().serializeToString(root)),
    omitted: [...omitted],
  };
}

function decodeURIComponentSafe(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** CSS pixels for a use/viewport offset; percentages have no fixed meaning here. */
function pixels(value: string | null) {
  const match = value?.trim().match(/^(-?)(.+)$/);
  if (!match) return 0;
  if (/^[\d.]+(?:e[-+]?\d+)?$/i.test(match[2])) return Number(value);
  const length = svgLength(match[2]);
  const factor = {
    px: 1,
    mm: 96 / 25.4,
    cm: 96 / 2.54,
    in: 96,
    pt: 4 / 3,
    pc: 16,
  };
  return length ? length.value * factor[length.unit] * (match[1] ? -1 : 1) : 0;
}

/** Keep authored names and hex; CSSOM turns hex into rgb(). */
function simpleColor(value: string) {
  const rgb = value.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  return rgb
    ? `#${rgb
        .slice(1)
        .map((part) => Number(part).toString(16).padStart(2, "0"))
        .join("")}`
    : value;
}

/** `switch` shows its first usable child; Illustrator puts private data first. */
function switchChild(node: Element) {
  const child = Array.from(node.children).find(
    (item) =>
      item.namespaceURI === svgNS &&
      item.localName !== "foreignObject" &&
      !item.getAttribute("requiredExtensions"),
  );
  return child ? [child] : [];
}

function readRules(source: Document, omitted: Set<string>) {
  const rules: Rule[] = [];
  for (const node of source.getElementsByTagNameNS(svgNS, "style")) {
    const media = node.getAttribute("media");
    if (media && !/^(?:all|screen)$/i.test(media.trim())) continue;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(node.textContent ?? "");
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule)) {
        if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule)
          omitted.add("conditional CSS");
        continue;
      }
      for (const selector of rule.selectorText.split(/,(?![^(]*\))/))
        rules.push({
          selector: selector.trim(),
          weight: specificity(selector),
          style: rule.style,
        });
    }
  }
  return rules.sort((a, b) => a.weight - b.weight);
}

function specificity(selector: string) {
  const count = (pattern: RegExp) => selector.match(pattern)?.length ?? 0;
  return (
    count(/#[\w-]+/g) * 10_000 +
    count(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) * 100 +
    count(/(?:^|[\s>+~])[a-z][\w-]*/gi)
  );
}

const relevant = [
  "stop-color",
  "stop-opacity",
  ...presentation,
  ...Object.keys(effects),
  "color",
  "display",
  "visibility",
  "overflow",
  "paint-order",
];

/** Attribute, then style sheet, then inline style, then !important. */
function cascade(node: Element, rules: readonly Rule[]) {
  const values = new Map<string, string>();
  for (const key of relevant) {
    const value = node.getAttribute(key)?.trim();
    if (value) values.set(key, value);
  }
  const important = new Map<string, string>();
  const take = (style: CSSStyleDeclaration) => {
    // Shorthands such as `marker` and `mask` only list their longhands.
    for (const key of relevant) {
      const value =
        style.getPropertyValue(key) ||
        (key.startsWith("marker-") ? style.getPropertyValue("marker") : "");
      if (!value) continue;
      values.set(key, value);
      if (style.getPropertyPriority(key)) important.set(key, value);
    }
    if (
      ["transform", "translate", "rotate", "scale"].some((key) => {
        const value = style.getPropertyValue(key);
        return value && value !== "none";
      })
    )
      values.set("transform:css", "1");
  };
  for (const { selector, style } of rules) {
    let hit: boolean;
    try {
      hit = node.matches(selector);
    } catch {
      continue;
    }
    if (hit) take(style);
  }
  if (node instanceof SVGElement) take(node.style);
  for (const [key, value] of important) values.set(key, value);
  return values;
}
