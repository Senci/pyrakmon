import { parseSVG, serializeSVG, exportSVG } from "virtual:vector-svg-core";
import type { DocumentSession, DocumentSnapshot } from "./session";
export * from "virtual:vector-svg-core";

/** External input always passes through the prototype allowlist. */
export function importDocument(name: string, text: string): DocumentSnapshot {
  return snapshotSVG(name, parseSVG(text));
}

/** Encode detached editor artwork, never the mounted stage or overlays. */
export function snapshotSVG(
  name: string,
  root: SVGSVGElement,
): DocumentSnapshot {
  return Object.freeze({ name, artwork: serializeSVG(root) });
}

/** What counts toward the 1,500-element limit: artwork, not gradients. */
export const elementCount = (root: Element) =>
  root.querySelectorAll(":not(defs, defs *)").length;

/** Trusted internal SVG only: linked patterns have private attributes rejected on upload. */
export function readSnapshot(snapshot: DocumentSnapshot): SVGSVGElement {
  const doc = new DOMParser().parseFromString(
    snapshot.artwork,
    "image/svg+xml",
  );
  const root = doc.documentElement;
  if (!(root instanceof SVGSVGElement) || doc.querySelector("parsererror"))
    throw Error("Invalid internal SVG snapshot");
  return root;
}

export function exportDocument(session: DocumentSession): string {
  return exportSVG(readSnapshot(session.committed));
}
