import type { Affine } from "./fill";

const number = /[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?/iy;

/** Unitless SVG coordinate list, with optional implicit sign/decimal separators. */
function numbers(text: string, label: string, implicit = false): number[] {
  const values: number[] = [];
  let i = 0;
  while (i < text.length) {
    number.lastIndex = i;
    const match = number.exec(text);
    if (!match || !Number.isFinite(Number(match[0])))
      throw Error(`Invalid ${label}; use unitless SVG numbers.`);
    values.push(Number(match[0]));
    if (values.length > 800) throw Error(`Too many ${label} coordinates.`);
    i = number.lastIndex;
    if (i === text.length) break;
    const separator = /^[\t\n\r ]*,[\t\n\r ]*|^[\t\n\r ]+/.exec(text.slice(i));
    if (separator) i += separator[0].length;
    else if (!implicit || !/[+\-.]/.test(text[i]))
      throw Error(`Invalid ${label} separator.`);
    if (i === text.length) throw Error(`Trailing ${label} separator.`);
  }
  return values;
}

const identity: Affine = [1, 0, 0, 1, 0, 0];
export function composeAffine(
  [a, b, c, d, e, f]: Affine,
  [x, y, z, w, tx, ty]: Affine,
): Affine {
  return [
    a * x + c * y,
    b * x + d * y,
    a * z + c * w,
    b * z + d * w,
    a * tx + c * ty + e,
    b * tx + d * ty + f,
  ];
}

export function svgAffine(raw: string): Affine {
  let rest = raw.trim();
  let result = identity;
  let count = 0;
  while (rest) {
    const match = /^([a-zA-Z]+)\s*\(([^()]*)\)/.exec(rest);
    if (!match || ++count > 32)
      throw Error("Unsupported or malformed SVG transform.");
    const values = numbers(match[2].trim(), "transform");
    const [a, b, c, d, e, f] = values;
    const n = values.length;
    const op = match[1];
    let next: Affine;
    if (op === "matrix" && n === 6) next = [a, b, c, d, e, f];
    else if (op === "translate" && (n === 1 || n === 2))
      next = [1, 0, 0, 1, a, b ?? 0];
    else if (op === "scale" && (n === 1 || n === 2))
      next = [a, 0, 0, b ?? a, 0, 0];
    else if (op === "rotate" && (n === 1 || n === 3)) {
      const radians = ((a % 360) * Math.PI) / 180;
      const cos = Math.cos(radians),
        sin = Math.sin(radians);
      const x = b ?? 0,
        y = c ?? 0;
      next = [
        cos,
        sin,
        -sin,
        cos,
        x - cos * x + sin * y,
        y - sin * x - cos * y,
      ];
    } else if (
      (op === "skewX" || op === "skewY") &&
      n === 1 &&
      Math.abs(a % 180) !== 90
    ) {
      const skew = Math.tan(((a % 180) * Math.PI) / 180);
      next = op === "skewX" ? [1, 0, skew, 1, 0, 0] : [1, skew, 0, 1, 0, 0];
    } else throw Error("Unsupported or malformed SVG transform.");
    result = composeAffine(result, next);
    rest = rest.slice(match[0].length).trimStart();
    if (rest.startsWith(",")) {
      rest = rest.slice(1).trimStart();
      if (!rest) throw Error("Trailing SVG transform separator.");
    }
  }
  return result;
}

function length(node: Element, attr: string, fallback = 0) {
  const raw = node.getAttribute(attr);
  if (raw === null) return fallback;
  const text = raw.trim();
  number.lastIndex = 0;
  const match = number.exec(text);
  if (!match || match[0] !== text || !Number.isFinite(Number(text)))
    throw Error(`Use a unitless SVG number for ${node.localName} ${attr}.`);
  return Number(text);
}

export function shapePath(node: Element): string {
  switch (node.localName) {
    case "path":
      return node.getAttribute("d") ?? "";
    case "polygon": {
      const points = numbers(
        (node.getAttribute("points") ?? "").trim(),
        "polygon",
        true,
      );
      if (points.length < 6 || points.length % 2)
        throw Error("Polygon needs at least three complete points.");
      const segments: string[] = [];
      for (let i = 0; i < points.length; i += 2)
        segments.push(`${i === 0 ? "M" : "L"}${points[i]} ${points[i + 1]}`);
      return segments.join(" ") + " Z";
    }
    case "circle":
    case "ellipse": {
      const x = length(node, "cx"),
        y = length(node, "cy");
      const rx = length(node, node.localName === "circle" ? "r" : "rx"),
        ry = node.localName === "circle" ? rx : length(node, "ry");
      if (rx <= 0 || ry <= 0) throw Error("Ellipse radii must be positive.");
      const arc = ` A${rx} ${ry} 0 0 1 `;
      return `M${x + rx} ${y}${arc}${x} ${y + ry}${arc}${x - rx} ${y}${arc}${x} ${y - ry}${arc}${x + rx} ${y} Z`;
    }
    case "rect": {
      const x = length(node, "x"),
        y = length(node, "y");
      const width = length(node, "width"),
        height = length(node, "height");
      if (width <= 0 || height <= 0)
        throw Error("Rectangle dimensions must be positive.");
      const ryOrZero = length(node, "ry");
      const rawX = length(node, "rx", ryOrZero);
      const rawY = node.hasAttribute("ry") ? ryOrZero : rawX;
      if (rawX < 0 || rawY < 0)
        throw Error("Rectangle radii cannot be negative.");
      const rx = Math.min(rawX, width / 2),
        ry = Math.min(rawY, height / 2);
      const r = x + width,
        b = y + height;
      if (!rx || !ry) return `M${x} ${y} H${r} V${b} H${x} Z`;
      const arc = ` A${rx} ${ry} 0 0 1 `;
      return `M${x + rx} ${y} H${r - rx}${arc}${r} ${y + ry} V${b - ry}${arc}${r - rx} ${b} H${x + rx}${arc}${x} ${b - ry} V${y + ry}${arc}${x + rx} ${y} Z`;
    }
    default:
      throw Error(
        `Unsupported Boolean operand: <${node.localName}>. Choose closed shapes, not lines or open curves.`,
      );
  }
}
