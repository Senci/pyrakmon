import { artBox, svgLength, unitsPx, type Unit } from "./svg";

/** CSS pixels per user unit, or 1 when the root has no physical size. */
export function unitSize(root: SVGSVGElement) {
  const [, , width, height] = artBox(root);
  const sizes = [
    [root.getAttribute("width"), width],
    [root.getAttribute("height"), height],
  ].flatMap(([raw, units]) => {
    const length = svgLength(raw as string | null);
    return length
      ? [(length.value * unitsPx[length.unit]) / (units as number)]
      : [];
  });
  return sizes.length ? Math.min(...sizes) : 1;
}

export interface PaperUnit {
  readonly unit: Unit;
  /** Paper units per SVG user unit. */
  readonly perUser: number;
}

/** The unit the document is sized in; px when it has no physical size. */
export function paperUnit(root: SVGSVGElement): PaperUnit {
  const unit =
    (
      svgLength(root.getAttribute("width")) ??
      svgLength(root.getAttribute("height"))
    )?.unit ?? "px";
  return { unit, perUser: unitSize(root) / unitsPx[unit] };
}

/** Read "12.5", "12,5" or "1in" as paper units. `null` if it isn't a length. */
export function parseLength(text: string, unit: Unit): number | null {
  const match = text
    .trim()
    .replace(",", ".")
    .match(/^([-+]?(?:\d+\.?\d*|\.\d+))\s*([a-z]*)$/i);
  if (!match) return null;
  const from = (match[2].toLowerCase() || unit) as Unit;
  if (!Object.hasOwn(unitsPx, from)) return null;
  const value = (Number(match[1]) * unitsPx[from]) / unitsPx[unit];
  return Math.abs(value) <= 100_000 ? value : null;
}
