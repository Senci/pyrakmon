export type ColorModel = "hex" | "rgb" | "hsl" | "gray" | "oklch" | "lab";
export type LabD50 = readonly [l: number, a: number, b: number];
export type ColorResult = {
  hex: string;
  alpha?: number;
  mapped: boolean;
  labD50?: LabD50;
};

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const hue = (n: number) => ((n % 360) + 360) % 360;
const hex = (rgb: readonly number[]) =>
  `#${rgb
    .map((n) =>
      Math.round(clamp(n) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

function channels(text: string, count: number, scientific = false) {
  const tokens = text.trim().split(/(?:\s*,\s*|\s+)/);
  const pattern = scientific
    ? /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
    : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (tokens.length !== count || tokens.some((x) => !pattern.test(x)))
    throw Error(`Enter ${count} numeric ${count === 1 ? "value" : "values"}.`);
  const numeric = tokens.map(Number);
  if (numeric.some((x) => !Number.isFinite(x)))
    throw Error("Enter finite values.");
  return numeric;
}

function bounded(n: number, max: number, label: string) {
  if (n < 0 || n > max) throw Error(`${label} must be between 0 and ${max}.`);
  return n / max;
}

const encode = (n: number) =>
  n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055;
const inGamut = (rgb: number[]) =>
  rgb.every((n) => n >= -1e-7 && n <= 1 + 1e-7);

// CSS Color 4 §§10.11 and 19: inverse CIELAB with the D50 white,
// Bradford adaptation to D65, then the XYZ D65 to linear sRGB matrix.
export function resolveLab(l: number, a: number, b: number) {
  if (
    !Number.isFinite(l) ||
    l < 0 ||
    l > 100 ||
    !Number.isFinite(a) ||
    Math.abs(a) > 125 ||
    !Number.isFinite(b) ||
    Math.abs(b) > 125
  )
    throw Error(
      "Lab D50 requires L* from 0 to 100 and a*/b* from −125 to 125.",
    );
  const inverse = (f: number) =>
    f > 6 / 29 ? f ** 3 : 3 * (6 / 29) ** 2 * (f - 4 / 29);
  const fy = (l + 16) / 116;
  const x = (0.3457 / 0.3585) * inverse(fy + a / 500);
  const y = inverse(fy);
  const z = ((1 - 0.3457 - 0.3585) / 0.3585) * inverse(fy - b / 200);
  const d65x = 0.9554734215 * x - 0.0230984549 * y + 0.0632592432 * z;
  const d65y = -0.0283697093 * x + 1.0099953981 * y + 0.0210414412 * z;
  const d65z = 0.0123140149 * x - 0.0205076493 * y + 1.3303659262 * z;
  const rgb = [
    3.2409699419 * d65x - 1.5373831776 * d65y - 0.4986107603 * d65z,
    -0.9692436363 * d65x + 1.8759675015 * d65y + 0.0415550574 * d65z,
    0.0556300797 * d65x - 0.2039769589 * d65y + 1.0569715142 * d65z,
  ];
  // This is channel clipping for SVG, not perceptual gamut mapping or proofing.
  const labD50: LabD50 = Object.freeze([l || 0, a || 0, b || 0]);
  return {
    hex: hex(rgb.map((n) => encode(clamp(n)))),
    mapped: !inGamut(rgb),
    labD50,
  };
}

// CSS Color 4 OKLab-to-linear-sRGB transform, composed from the published matrices.
function linearRgb(l: number, c: number, h: number) {
  const angle = (h * Math.PI) / 180;
  const a = c * Math.cos(angle),
    b = c * Math.sin(angle);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
}

function oklch(l: number, c: number, h: number): ColorResult {
  let rgb = linearRgb(l, c, h);
  const mapped = !inGamut(rgb);
  if (mapped) {
    // Fixed-iteration reduction in chroma, preserving the requested lightness and hue.
    let lo = 0,
      hi = c;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(linearRgb(l, mid, h))) lo = mid;
      else hi = mid;
    }
    rgb = linearRgb(l, lo, h);
  }
  return {
    hex: hex(rgb.map(encode)),
    mapped,
  };
}

export function resolveColor(model: ColorModel, text: string): ColorResult {
  if (model === "hex") {
    let digits = text
      .trim()
      .toLowerCase()
      .match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/)?.[1];
    if (!digits) throw Error("Enter #RGB, #RGBA, #RRGGBB, or #RRGGBBAA.");
    if (digits.length < 6) digits = [...digits].map((x) => x + x).join("");
    return {
      hex: `#${digits.slice(0, 6)}`,
      mapped: false,
      ...(digits.length === 8
        ? { alpha: parseInt(digits.slice(6), 16) / 255 }
        : {}),
    };
  }
  if (model === "gray") {
    const [value] = channels(text, 1);
    const gray = bounded(value, 100, "Gray");
    return { hex: hex([gray, gray, gray]), mapped: false };
  }
  const [a, b, c] = channels(text, 3, model === "lab");
  if (model === "lab") return resolveLab(a, b, c);
  if (model === "rgb")
    return {
      hex: hex([a, b, c].map((n) => bounded(n, 255, "RGB channel"))),
      mapped: false,
    };
  if (model === "oklch") {
    bounded(b, 1, "Chroma");
    return oklch(bounded(a, 100, "Lightness"), b, hue(c));
  }
  const h = hue(a) / 30,
    s = bounded(b, 100, "Saturation"),
    l = bounded(c, 100, "Lightness");
  const channel = (n: number) => {
    const k = (n + h) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return { hex: hex([channel(0), channel(8), channel(4)]), mapped: false };
}

export function opacityFromPercent(text: string) {
  return bounded(channels(text, 1)[0], 100, "Paint opacity");
}
