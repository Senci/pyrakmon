import {
  applyMandalaOmissions,
  mandalaOmissions,
  mandalaOmitAttr,
  mandalaTransform,
  parseAllowedSVG,
  svgLength,
  svgTextLimit,
  svgViewBox,
  unitsPx,
} from "virtual:vector-svg-core";
import { bindingAttrs, validateBindings } from "../swatches/global";
import { exactRecord, validateDocumentPalettes } from "../swatches/palettes";
import type { DocumentSnapshot } from "./session";
import { snapshotSVG, validateMandala, type MandalaOptions } from "./svg";

export const projectLimit = 5_000_000;
const format = "pyrakmon-project";
const pattern = "data-vs-mandala";
const instance = "data-vs-instance";
const patternFields = [
  "copies",
  "rings",
  "phase",
  "ratio",
  "twist",
  "cx",
  "cy",
] as const;

function seedGeometry(node: Element) {
  const clone = node.cloneNode(true) as Element;
  // Generated IDs may differ to avoid collisions; they cannot affect rendering in this allowlist.
  for (const part of [clone, ...clone.querySelectorAll("[id]")])
    part.removeAttribute("id");
  return clone;
}

function projectArtwork(text: string) {
  const root = parseAllowedSVG(
    text,
    (_, attr) =>
      attr.name === pattern ||
      attr.name === instance ||
      attr.name === mandalaOmitAttr ||
      attr.name === bindingAttrs.fill ||
      attr.name === bindingAttrs.stroke,
  );
  for (const key of ["width", "height"]) {
    const raw = root.getAttribute(key);
    if (raw === null) continue;
    const length = svgLength(raw);
    if (!length || !Number.isFinite(length.value * unitsPx[length.unit]))
      throw Error(`Invalid project SVG ${key}.`);
  }
  const viewBox = root.getAttribute("viewBox");
  if (viewBox !== null && !svgViewBox(viewBox))
    throw Error("Invalid project SVG viewBox.");
  const omissionSelector = `[${mandalaOmitAttr}]`;
  const unclaimedOmissions = new Set(
    [root, ...root.querySelectorAll(omissionSelector)].filter((element) =>
      element.hasAttribute(mandalaOmitAttr),
    ),
  );
  for (const group of root.querySelectorAll(`[${pattern}]`)) {
    if (
      group.localName !== "g" ||
      group.hasAttribute(instance) ||
      group.parentElement?.closest(`[${pattern}]`)
    )
      throw Error("Invalid project Mandala group.");
    const raw = group.getAttribute(pattern)!;
    if (raw.length > 512) throw Error("Invalid project Mandala options.");
    const fields = exactRecord(
      JSON.parse(raw),
      patternFields,
      "Mandala options",
    );
    if (!patternFields.every((key) => typeof fields[key] === "number"))
      throw Error("Invalid project Mandala options.");
    const options = fields as unknown as MandalaOptions;
    validateMandala(options);
    const { copies, rings } = options;
    const count = copies * rings;
    if (group.children.length !== count)
      throw Error("Invalid project Mandala instance count.");
    let seed: Element | undefined;
    for (const [i, wrapper] of Array.from(group.children).entries()) {
      const shape = wrapper.firstElementChild;
      if (
        wrapper.getAttribute(instance) !== String(i) ||
        wrapper.localName !== "g" ||
        wrapper.children.length > 1 ||
        (shape && ["title", "desc"].includes(shape.localName)) ||
        wrapper
          .getAttributeNames()
          .some((key) => key !== instance && key !== "transform") ||
        wrapper.getAttribute("transform") !==
          mandalaTransform(options, Math.floor(i / copies), i % copies)
      )
        throw Error("Invalid project Mandala instance.");
      if (!i) {
        if (!shape) throw Error("Invalid project Mandala seed.");
        for (const part of [
          shape,
          ...shape.querySelectorAll(omissionSelector),
        ]) {
          mandalaOmissions(part, count);
          unclaimedOmissions.delete(part);
        }
        seed = seedGeometry(shape);
      } else {
        // Validate the actual generated geometry against exactly one seed projection.
        const expected = seed!.cloneNode(true) as Element;
        const present = applyMandalaOmissions(expected, i);
        if (
          present ? !shape || !expected.isEqualNode(seedGeometry(shape)) : shape
        )
          throw Error("Project Mandala copies must match their seed.");
      }
    }
  }
  if (unclaimedOmissions.size)
    throw Error("Invalid project Mandala omissions location.");
  for (const wrapper of root.querySelectorAll(`[${instance}]`)) {
    if (!wrapper.parentElement?.hasAttribute(pattern))
      throw Error("Invalid project Mandala instance.");
  }
  if (root.hasAttribute(pattern) || root.hasAttribute(instance))
    throw Error("Invalid project Mandala root.");
  return root;
}

function validateProject(
  name: unknown,
  artwork: unknown,
  palettes: unknown,
): DocumentSnapshot {
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 255 ||
    /[\p{Cc}/\\]/u.test(name)
  )
    throw Error("Invalid project document name.");
  if (typeof artwork !== "string")
    throw Error("Project artwork must be SVG text.");
  const library = validateDocumentPalettes(palettes);
  const root = projectArtwork(artwork);
  validateBindings(root, library);
  const snapshot = Object.freeze({
    ...snapshotSVG(name, root),
    palettes: library,
  });
  if (snapshot.artwork.length > svgTextLimit)
    throw Error("Serialized project SVG exceeds the artwork size limit.");
  return snapshot;
}

function bounded(text: string) {
  if (
    text.length > projectLimit ||
    new TextEncoder().encode(text).length > projectLimit
  )
    throw Error("Project exceeds the 5 MB limit.");
  return text;
}

function serializeProject({ name, artwork, palettes }: DocumentSnapshot) {
  return bounded(
    JSON.stringify({ format, version: 1, name, artwork, palettes }),
  );
}

/** Validate every upload, including files that look like our own downloads. */
export function decodeProject(text: string): DocumentSnapshot {
  const project = exactRecord(
    JSON.parse(bounded(text)),
    ["format", "version", "name", "artwork", "palettes"],
    "project JSON",
  );
  if (project.format !== format || project.version !== 1)
    throw Error("Unsupported project format or version.");
  const snapshot = validateProject(
    project.name,
    project.artwork,
    project.palettes,
  );
  serializeProject(snapshot);
  return snapshot;
}

/** Refuse to save a file that cannot be opened, rather than flattening it. */
export function encodeProject(snapshot: DocumentSnapshot): string {
  return serializeProject(
    validateProject(snapshot.name, snapshot.artwork, snapshot.palettes ?? []),
  );
}
