import { cleanName, uniqueName } from "./names";
import { readStyles, type Declared } from "./svg-styles";
import { artBox, parseSVG, svgLength, svgViewBox, svgTextLimit } from "./svg";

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
  "mask-image": "masks",
  filter: "filters",
  "marker-start": "line markers",
  "marker-mid": "line markers",
  "marker-end": "line markers",
  "mix-blend-mode": "blend modes",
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

interface Size {
  readonly width: number;
  readonly height: number;
}
interface Context {
  /** Size of the nearest viewport in user units, for percentages. */
  readonly viewport: Size;
  /** Width and height set on `use`, which override those of its target. */
  readonly size?: readonly [string | null, string | null];
  readonly order: string;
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
    return { root: usableSize(parseSVG(text)), omitted: [], converted: false };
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
  const styles = readStyles(source, omitted);
  let count = 0;
  const names = new Set(
    Array.from(source.querySelectorAll("[id]"), (node) => node.id),
  );

  const [, , pageWidth, pageHeight] = artBox(svg as unknown as SVGSVGElement);
  const page: Size = { width: pageWidth, height: pageHeight };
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
      if (/^context-/i.test(value)) {
        omitted.add("context paint");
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
      next.setAttribute(
        key,
        absolute ? String(userLength(key, value, page)) : value,
      );
    }
    for (const key of ["gradientTransform", "spreadMethod"]) {
      const value = read(key);
      if (value) next.setAttribute(key, value);
    }
    for (const stop of stops) {
      const css = styles(stop);
      const item = output.createElementNS(svgNS, "stop");
      item.setAttribute("offset", stop.getAttribute("offset")?.trim() || "0");
      let color = css.get("stop-color") ?? "#000000";
      if (/^currentcolor$/i.test(color)) {
        color = "#000000";
        for (let at: Element | null = stop; at; at = at.parentElement) {
          const own = styles(at).get("color");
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
    const css = styles(node);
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
    for (const key of name === "svg" ? [] : (geometry[name] ?? [])) {
      const styled = css.get(key);
      const value =
        key === "d"
          ? (styled?.match(/^path\("(.*)"\)$/)?.[1] ?? node.getAttribute(key))
          : (styled ?? node.getAttribute(key));
      if (value === null || value === "auto") continue;
      next.setAttribute(
        key,
        value.endsWith("%")
          ? String(userLength(key, value, context.viewport))
          : value,
      );
    }
    // Shapes in a hidden group can turn themselves visible, so leaves decide.
    if (css.get("display") === "none" || (hidden && next.localName !== "g"))
      next.setAttribute("display", "none");
    let inner = paint(node, next, css, context, hidden);
    const steps = [placement(node, css)];
    if (name === "use" || name === "svg") {
      const [x, y] = ["x", "y"].map((key) =>
        userLength(
          key,
          css.get(key) ?? node.getAttribute(key),
          context.viewport,
        ),
      );
      if (x || y) steps.push(`translate(${x} ${y})`);
    }
    if (name === "svg" || name === "symbol") {
      const { transform, size } = viewport(node, css, context);
      steps.push(transform);
      inner = { ...inner, viewport: size };
    }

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
      const nested: Context = {
        ...inner,
        uses: [...context.uses, target],
        size: [node.getAttribute("width"), node.getAttribute("height")],
      };
      convert(target, next, nested, depth + 1);
    } else if (container) {
      const children =
        name === "switch"
          ? switchChild(node, omitted)
          : Array.from(node.children);
      for (const child of children) convert(child, next, inner, depth + 1);
    } else
      for (const child of node.children) convert(child, next, inner, depth + 1);
    const transform = steps.filter(Boolean).join(" ");
    if (transform) next.setAttribute("transform", transform);
    parent.append(next);
  }

  /** The transform attribute, unless CSS replaces it. */
  function placement(node: Element, css: Declared) {
    if (["translate", "rotate", "scale"].some((key) => css.has(key)))
      omitted.add("CSS transforms");
    const styled = css.get("transform");
    if (styled === undefined)
      return node.getAttribute("transform")?.trim() ?? "";
    if (styled === "none") return "";
    const matrix = styled.match(/^matrix\(([^)]*)\)$/)?.[1].split(",");
    if (!matrix) {
      omitted.add("CSS transforms");
      return node.getAttribute("transform")?.trim() ?? "";
    }
    const [x = 0, y = 0] = (css.get("transform-origin") ?? "")
      .split(" ")
      .map(Number.parseFloat)
      .filter(Number.isFinite);
    const plain = `matrix(${matrix.map(Number).join(" ")})`;
    return x || y
      ? `translate(${x} ${y}) ${plain} translate(${-x} ${-y})`
      : plain;
  }

  /** Scale a nested viewport into place. Its clipping has no equivalent. */
  function viewport(
    node: Element,
    css: Declared,
    { viewport: outer, size: [ownWidth, ownHeight] = [null, null] }: Context,
  ): { transform: string; size: Size } {
    const box = node
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (!/visible|auto/.test(css.get("overflow") ?? ""))
      omitted.add("clipping of nested drawings");
    const read = (key: "width" | "height", own: string | null) => {
      const raw = own ?? css.get(key) ?? node.getAttribute(key);
      return userLength(key, raw && raw !== "auto" ? raw : "100%", outer);
    };
    const width = read("width", ownWidth),
      height = read("height", ownHeight);
    if (box?.length !== 4 || !box.every(Number.isFinite))
      return { transform: "", size: { width, height } };
    const size = { width: box[2], height: box[3] };
    // An empty viewport draws nothing.
    if (!(width > 0 && height > 0 && box[2] > 0 && box[3] > 0))
      return { transform: "scale(0)", size };
    const [scaleX, scaleY, x, y] = fitBox(
      box,
      width,
      height,
      node.getAttribute("preserveAspectRatio"),
    );
    return {
      transform: `translate(${x} ${y}) scale(${scaleX} ${scaleY})`,
      size,
    };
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
      } else
        next.setAttribute(
          key,
          /^stroke-(?:width|dashoffset)$/.test(key) && value.endsWith("%")
            ? String(userLength(key, value, context.viewport))
            : value,
        );
    }
    for (const [key, label] of Object.entries(effects)) {
      const value = css.get(key);
      if (!value || /^(?:none|normal|inherit)$/i.test(value)) continue;
      if (/^url/i.test(value) && !byReference(value)) continue;
      omitted.add(label);
    }
    const shows = (key: "fill" | "stroke", inherited: boolean) =>
      css.has(key) ? !/^(?:none|transparent)$/i.test(css.get(key)!) : inherited;
    const filled = shows("fill", context.filled),
      stroked = shows("stroke", context.stroked);
    const order = css.get("paint-order") ?? context.order;
    // Order only shows where a fill and a stroke overlap.
    if (filled && stroked && /^(?:stroke|markers stroke)/.test(order))
      omitted.add("custom paint order");
    return {
      color,
      current,
      hidden,
      filled,
      stroked,
      order,
      uses: context.uses,
      viewport: context.viewport,
    };
  }

  const root = output.documentElement;
  const base: Context = {
    color: "#000000",
    current: new Set(),
    hidden: false,
    filled: true,
    stroked: false,
    uses: [],
    order: "normal",
    viewport: page,
  };
  const css = styles(svg);
  if (css.get("display") === "none") throw Error("The whole SVG is hidden.");
  for (const key of geometry.svg) {
    const styled =
      key === "width" || key === "height"
        ? (svg as unknown as SVGSVGElement).style.getPropertyValue(key)
        : "";
    const value = svgLength(styled) ? styled : svg.getAttribute(key);
    if (value !== null) root.setAttribute(key, value);
  }
  if (svg.id) root.id = svg.id;
  const transform = placement(svg, css);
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
    root: usableSize(parseSVG(new XMLSerializer().serializeToString(root))),
    omitted: [...omitted],
  };
}

/** Sizes such as "100%" describe a web page, not a document; projects need real ones. */
function usableSize(root: SVGSVGElement) {
  for (const key of ["width", "height"])
    if (!svgLength(root.getAttribute(key))) root.removeAttribute(key);
  if (!svgViewBox(root.getAttribute("viewBox") ?? ""))
    root.removeAttribute("viewBox");
  return root;
}

/** How a viewBox lands in its viewport: scale x, scale y, move x, move y. */
export function fitBox(
  [left, top, boxWidth, boxHeight]: readonly number[],
  width: number,
  height: number,
  ratio: string | null,
): [number, number, number, number] {
  const fit = ratio ?? "xMidYMid";
  let scaleX = width / boxWidth,
    scaleY = height / boxHeight;
  if (!/none/.test(fit))
    scaleX = scaleY = /slice/.test(fit)
      ? Math.max(scaleX, scaleY)
      : Math.min(scaleX, scaleY);
  const align = (axis: "x" | "Y", free: number) =>
    /none/.test(fit) || fit.includes(`${axis}Min`)
      ? 0
      : fit.includes(`${axis}Max`)
        ? free
        : free / 2;
  return [
    scaleX,
    scaleY,
    align("x", width - boxWidth * scaleX) - left * scaleX,
    align("Y", height - boxHeight * scaleY) - top * scaleY,
  ];
}

/** Resolve a length or percentage against the viewport it stands in. */
export function userLength(
  key: string,
  value: string | null,
  { width, height }: Size,
) {
  if (!value?.trim().endsWith("%")) return pixels(value);
  const whole = /^(?:x\d?|cx|fx|rx|width)$/.test(key)
    ? width
    : /^(?:y\d?|cy|fy|ry|height)$/.test(key)
      ? height
      : Math.hypot(width, height) / Math.SQRT2;
  return Number(((Number.parseFloat(value) / 100) * whole).toFixed(7));
}

function decodeURIComponentSafe(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** User units (CSS pixels) of an absolute length. */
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

/** Names and legacy syntax stay readable; newer color spaces become sRGB hex. */
function simpleColor(value: string) {
  const rgb = value.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  if (rgb) return hexColor(rgb.slice(1).map(Number));
  if (!/^[a-z-]+\(/i.test(value) || /^rgba?\(/.test(value)) return value;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d");
  if (!context || !CSS.supports("color", value)) return value;
  context.fillStyle = value;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return a === 255
    ? hexColor([r, g, b])
    : `rgba(${r}, ${g}, ${b}, ${Number((a / 255).toFixed(3))})`;
}

const hexColor = (parts: readonly number[]) =>
  `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`;

/** `switch` shows its first usable child; Illustrator puts private data first. */
function switchChild(node: Element, omitted: Set<string>) {
  const child = Array.from(node.children).find(
    (item) =>
      item.namespaceURI === svgNS &&
      item.localName !== "foreignObject" &&
      !item.getAttribute("requiredExtensions"),
  );
  if (!child && node.querySelector("foreignObject"))
    omitted.add("embedded HTML");
  return child ? [child] : [];
}
