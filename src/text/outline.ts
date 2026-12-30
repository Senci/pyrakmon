import { curveText, type CurveSegment } from "../document/svg";
import type { LoadedFont } from "./fonts";

export type TextAlign = "left" | "center" | "right";
export interface TextOptions {
  readonly text: string;
  /** Height of a capital letter, in the units of the result. */
  readonly capHeight: number;
  /** Extra space between letters, in percent of the font size. */
  readonly spacing: number;
  readonly align: TextAlign;
}
export interface TextOutline {
  readonly d: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const svgNS = "http://www.w3.org/2000/svg";
const lineHeight = 1.3;
export const textLimit = 500;
/** These need contextual shaping or right-to-left layout, not letter by letter. */
const shaped =
  /[\p{M}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Tibetan}\p{Script=Myanmar}\p{Script=Khmer}]/u;

/** Only the plain outline: never the font's own SVG documents or color layers. */
function glyphOutline(
  { font, variation }: LoadedFont,
  character: string,
  x: number,
  y: number,
  size: number,
) {
  return font.charToGlyph(character).getPath(
    x,
    y,
    size,
    {
      drawSVG: false,
      drawLayers: false,
      ...(variation ? { variation } : {}),
    },
    font,
  ).commands;
}

/**
 * Outline text exactly where the browser would place each letter, kerning
 * included. Throws instead of drawing letters it can't lay out correctly.
 */
export function outlineText(
  loaded: LoadedFont,
  options: TextOptions,
): TextOutline | null {
  const text = options.text.normalize("NFC").replace(/\t/g, " ");
  if (!text.trim()) return null;
  if (text.length > textLimit)
    throw Error(`Use at most ${textLimit} characters.`);
  if (shaped.test(text))
    throw Error(
      "This writing system needs layout that isn't supported yet, such as right-to-left or joined letters.",
    );
  const { font } = loaded;
  const missing = new Set(
    Array.from(text).filter(
      (character) => /\S/.test(character) && !font.charToGlyph(character).index,
    ),
  );
  if (missing.size)
    throw Error(`This font has no ${Array.from(missing).join(" ")}`);

  const size = options.capHeight / capRatio(loaded);
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const placed = placeLetters(loaded, lines, options.spacing);
  const widest = Math.max(...placed.map(({ width }) => width));
  const segments: CurveSegment[] = [];
  const share = { left: 0, center: 0.5, right: 1 }[options.align];
  // Keep about five significant digits at any scale.
  const digits = Math.min(7, Math.max(0, 4 - Math.floor(Math.log10(size))));
  const number = (value = 0) => Number(value.toFixed(digits));
  for (const [i, line] of placed.entries()) {
    const start = (widest - line.width) * share;
    for (const { character, x } of line.letters) {
      const commands = glyphOutline(
        loaded,
        character,
        (start + x) * size,
        i * lineHeight * size,
        size,
      );
      for (const { type, x, y, x1, y1, x2, y2 } of commands) {
        const v =
          type === "Z"
            ? []
            : type === "C"
              ? [x1, y1, x2, y2, x, y]
              : type === "Q"
                ? [x1, y1, x, y]
                : [x, y];
        segments.push({ k: type, v: v.map(number) });
      }
    }
  }
  if (!segments.length) return null;
  const d = curveText(segments);
  return { d, ...pathBox(d) };
}

/** Capital height as a share of the font size. */
function capRatio(loaded: LoadedFont) {
  const { font } = loaded;
  const commands = glyphOutline(loaded, "H", 0, 0, 1000);
  const ys = commands.flatMap(({ y }) => (y === undefined ? [] : [y]));
  const drawn = ys.length ? (Math.max(...ys) - Math.min(...ys)) / 1000 : 0;
  return drawn || (font.tables.os2?.sCapHeight ?? 0) / font.unitsPerEm || 0.7;
}

/** Letter positions in font sizes, measured by the browser's own text layout. */
function placeLetters(
  { family, variation }: LoadedFont,
  lines: readonly string[],
  spacing: number,
) {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText =
    "position:fixed;width:1px;height:1px;visibility:hidden;pointer-events:none";
  document.body.append(svg);
  try {
    return lines.map((line) => {
      const node = document.createElementNS(svgNS, "text");
      Object.assign(node.style, {
        fontFamily: family,
        fontSize: "1000px",
        fontWeight: "normal",
        fontStyle: "normal",
        fontKerning: "normal",
        // Ligatures replace letters, which would no longer match their outlines.
        fontVariantLigatures: "none",
        fontOpticalSizing: "none",
        fontVariationSettings: variation
          ? Object.entries(variation)
              .map(([axis, value]) => `"${axis}" ${value}`)
              .join(",")
          : "normal",
        letterSpacing: `${spacing * 10}px`,
        textRendering: "geometricPrecision",
        whiteSpace: "pre",
        direction: "ltr",
        textAnchor: "start",
      });
      node.textContent = line;
      svg.append(node);
      let unit = 0;
      const letters = Array.from(line, (character) => {
        const x = node.getStartPositionOfChar(unit).x / 1000;
        unit += character.length;
        return { character, x };
      }).filter(({ character }) => /\S/.test(character));
      const width = line
        ? (node.getComputedTextLength() - spacing * 10) / 1000
        : 0;
      return { letters, width };
    });
  } finally {
    svg.remove();
  }
}

function pathBox(d: string) {
  const svg = document.createElementNS(svgNS, "svg");
  svg.style.cssText = "position:fixed;visibility:hidden;pointer-events:none";
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("d", d);
  svg.append(path);
  document.body.append(svg);
  const { x, y, width, height } = path.getBBox();
  svg.remove();
  return { x, y, width, height };
}
