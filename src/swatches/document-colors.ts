import { resolveColor } from "./color";
import type { Palette, Swatch } from "./palettes";

const shapes = "rect,circle,ellipse,line,polyline,polygon,path";
export const derivedColorLimit = 128;
const ns = "http://www.w3.org/2000/svg";
const html = "http://www.w3.org/1999/xhtml";
const unsupported = "unsupported";

// CSS Color 4 named sRGB colors, excluding contextual and system keywords.
const names = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(
    " ",
  ),
);

export function isStandalonePaint(raw: string) {
  const value = raw.trim().toLowerCase();
  return (
    names.has(value) ||
    /^(none|transparent|inherit|initial|unset)$/.test(value) ||
    (/^(?:#|rgba?\(|hsla?\()/.test(value) && CSS.supports("color", value))
  );
}

function inherited(node: Element, attribute: string, initial: string) {
  for (let at: Element | null = node; at; at = at.parentElement) {
    const raw = at.getAttribute(attribute);
    if (raw === null) continue;
    if (raw.length > 128) return unsupported;
    const value = raw.trim().toLowerCase();
    if (/^(inherit|unset)$/.test(value)) continue;
    return value === "initial" ? initial : value;
  }
  return initial;
}

function paintOpacity(value: string) {
  if (!/^[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?%?$/.test(value)) return null;
  const number = value.endsWith("%")
    ? Number(value.slice(0, -1)) / 100
    : Number(value);
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : null;
}

function readSolid(document: Document) {
  const style = document.createElementNS(html, "span").style;
  let context: CanvasRenderingContext2D | null | undefined;
  return (value: string) => {
    if (value === "none" || value === "transparent") return null;
    if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(value))
      return resolveColor("hex", value);
    if (names.has(value)) {
      if (context === undefined) {
        const canvas = document.createElementNS(
          html,
          "canvas",
        ) as HTMLCanvasElement;
        context = canvas.getContext("2d");
      }
      if (!context) return unsupported;
      // An ignored assignment must not reuse the previous color, even black.
      context.fillStyle = "#010203";
      context.fillStyle = value;
      const hex = context.fillStyle;
      return typeof hex === "string" &&
        /^#[\da-f]{6}$/.test(hex) &&
        hex !== "#010203"
        ? resolveColor("hex", hex)
        : unsupported;
    }
    if (!/^(?:rgba?|hsla?)\([\d.,%+\-/\s]+\)$/.test(value)) return unsupported;
    style.color = "";
    style.color = value;
    const match = style.color.match(
      /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/,
    );
    if (!match) return unsupported;
    const { hex } = resolveColor("rgb", match.slice(1, 4).join(" "));
    return { hex, alpha: match[4] === undefined ? 1 : Number(match[4]) };
  };
}

/** Snapshot paint, not a pixel histogram: presentation attributes only. */
export function deriveDocumentPalette(root: SVGSVGElement, name: string) {
  const nodes = root.querySelectorAll(shapes);
  if (nodes.length > 1500)
    throw Error("Document colors support up to 1,500 shapes.");
  const solid = readSolid(root.ownerDocument);
  const swatches: Swatch[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const node of nodes) {
    if (
      node.namespaceURI !== ns ||
      node.closest('[data-vs-instance]:not([data-vs-instance="0"])')
    )
      continue;
    for (const target of ["fill", "stroke"] as const) {
      if (target === "fill" && node.localName === "line") continue;
      const color = solid(
        inherited(node, target, target === "fill" ? "#000000" : "none"),
      );
      if (!color) continue;
      const opacity = paintOpacity(inherited(node, `${target}-opacity`, "1"));
      if (color === unsupported || opacity === null) {
        skipped++;
        continue;
      }
      const alpha = (color.alpha ?? 1) * opacity;
      if (!alpha) continue;
      const key = `${color.hex}:${alpha}`;
      if (seen.has(key)) continue;
      if (swatches.length === derivedColorLimit)
        throw Error(
          `Document colors are limited to ${derivedColorLimit} distinct paints. No palette was created.`,
        );
      seen.add(key);
      swatches.push({
        name: `${color.hex} · ${swatches.length + 1}`,
        hex: color.hex,
        alpha,
      });
    }
  }
  if (!swatches.length)
    throw Error(
      `No eligible solid fill or stroke colors.${skipped ? ` Skipped ${skipped} unsupported paint values.` : ""}`,
    );
  const palette: Palette = { name, swatches };
  return { palette, skipped };
}
