import { gradientId } from "../document/gradients";
import type { DocumentSession } from "../document/session";
import { exportDocument, parseSVG, serializeSVG } from "../document/svg";
import { isStandalonePaint } from "../swatches/document-colors";
import { inverse, project, svgNS, type Point } from "./scene";

const standaloneOpacity =
  /^(?:inherit|initial|unset|[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?%?)$/i;

/** Rasterize one CSS pixel of an isolated, validated committed artwork export. */
export async function sampleArtwork(
  session: DocumentSession,
  graphic: SVGSVGElement,
  point: Point,
) {
  const paper = graphic.parentElement!.getBoundingClientRect();
  const { x, y } = point;
  if (x < paper.left || x >= paper.right || y < paper.top || y >= paper.bottom)
    throw Error("Outside the artboard. No color picked.");

  const matrix = inverse(graphic);
  if (!matrix) throw Error("Unsupported artwork coordinates. No color picked.");
  const local = project(matrix, point);
  const view = graphic.viewBox.baseVal;
  if (
    local.x < view.x ||
    local.x >= view.x + view.width ||
    local.y < view.y ||
    local.y >= view.y + view.height
  )
    throw Error("Outside the artboard. No color picked.");

  // Do not feed imported bytes, editor DOM, private attributes or draft artwork
  // to the image decoder. The SVG allowlist excludes styles, links and resources.
  const art = parseSVG(exportDocument(session));
  if (art.hasAttribute("transform"))
    throw Error("Unsupported SVG root transform. No color picked.");
  for (const element of [
    art,
    ...art.querySelectorAll(
      "[fill], [stroke], [opacity], [fill-opacity], [stroke-opacity]",
    ),
  ]) {
    for (const key of [
      "fill",
      "stroke",
      "opacity",
      "fill-opacity",
      "stroke-opacity",
    ]) {
      const value = element.getAttribute(key);
      if (
        value !== null &&
        !(key.endsWith("opacity")
          ? standaloneOpacity.test(value.trim())
          : isStandalonePaint(value) || gradientId(value))
      )
        throw Error(`Unsupported SVG paint (${key}). No color picked.`);
    }
  }

  // Retain the mounted viewport and its viewBox mapping for strokes, percentages
  // and nested transforms. Shift only the outer one-pixel image window.
  const viewport = graphic.getBoundingClientRect();
  art.setAttribute("width", String(viewport.width));
  art.setAttribute("height", String(viewport.height));
  art.setAttribute(
    "viewBox",
    [view.x, view.y, view.width, view.height].join(" "),
  );
  const crop = art.ownerDocument.createElementNS(svgNS, "svg");
  crop.setAttribute("width", "1");
  crop.setAttribute("height", "1");
  crop.setAttribute(
    "viewBox",
    `${x - viewport.left - 0.5} ${y - viewport.top - 0.5} 1 1`,
  );
  crop.append(art);

  const pixel = document.createElement("canvas");
  pixel.width = pixel.height = 1;
  const context = pixel.getContext("2d");
  if (!context) throw Error("Artwork rasterization is unavailable.");
  const url = URL.createObjectURL(
    new Blob([serializeSVG(crop)], { type: "image/svg+xml" }),
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    context.drawImage(image, 0, 0);
  } catch {
    throw Error("Unsupported artwork rasterization. No color picked.");
  } finally {
    URL.revokeObjectURL(url);
  }
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  if (!a) throw Error("Artwork is transparent here. No color picked.");
  return {
    hex: "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join(""),
    alpha: Number((a / 255).toFixed(7)),
  };
}
