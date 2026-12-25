import { validatePalette, type Palette, type Swatch } from "./palettes";

export const maxAseSize = 1024 * 1024;
const headerSize = 12;
const blockHeaderSize = 6;
const rgbTailSize = 18; // model, three float32 channels, color type
const normal = 2;
const signature = 0x41534546; // ASEF
const rgbModel = 0x52474220; // RGB + space
const names = new TextDecoder("utf-16be", { fatal: true, ignoreBOM: true });

function refuse(reason: string): never {
  throw Error(`ASE: ${reason}`);
}

/** Import only standalone RGB colors; an ASE global flag is not an artwork link. */
export function importAse(bytes: Uint8Array, title: string): Palette {
  if (bytes.length > maxAseSize) refuse("file exceeds 1 MiB.");
  if (bytes.length < headerSize) refuse("truncated header.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== signature) refuse("invalid signature.");
  if (view.getUint16(4) !== 1 || view.getUint16(6) !== 0)
    refuse("only version 1.0 is supported.");
  const count = view.getUint32(8);
  if (count > 512) refuse("at most 512 swatch blocks are supported.");

  const swatches: Swatch[] = [];
  let at = headerSize;
  for (let i = 0; i < count; i++) {
    if (at + blockHeaderSize > bytes.length) refuse("truncated block header.");
    const kind = view.getUint16(at);
    const size = view.getUint32(at + 2);
    at += blockHeaderSize;
    if (size > bytes.length - at) refuse("invalid block length.");
    if (kind === 0xc001 || kind === 0xc002) refuse("groups are not supported.");
    if (kind !== 1) refuse("unsupported block type.");
    if (size < 2 || size > 2 + 65 * 2 + rgbTailSize + 4)
      refuse("invalid color block length.");
    const end = at + size;
    const units = view.getUint16(at);
    if (units < 2 || units > 65) refuse("swatch names need 1–64 UTF-16 units.");
    const model = at + 2 + units * 2;
    if (model + 4 > end) refuse("truncated swatch name or model.");
    if (view.getUint16(model - 2) !== 0) refuse("missing name terminator.");
    let name;
    try {
      name = names.decode(bytes.subarray(at + 2, model - 2));
    } catch {
      refuse("invalid UTF-16BE swatch name.");
    }
    if (name !== name.trim() || /\p{Cc}/u.test(name))
      refuse("swatch names cannot contain controls or surrounding whitespace.");
    const tag = view.getUint32(model);
    if (tag === 0x434d594b) refuse("CMYK colors are not supported.");
    if (tag === 0x4c414220) refuse("Lab colors are not supported.");
    if (tag !== rgbModel) refuse("only RGB colors are supported.");
    if (model + rgbTailSize !== end) refuse("incorrect RGB block length.");
    const type = view.getUint16(end - 2);
    if (type === 0)
      refuse(
        "global swatches are not supported. An ASE global flag is not a Pyrakmon document paint link.",
      );
    if (type === 1) refuse("spot colors are not supported.");
    if (type !== normal) refuse("unknown color type.");
    let hex = "#";
    for (let channel = model + 4; channel < end - 2; channel += 4) {
      const value = view.getFloat32(channel);
      if (!Number.isFinite(value) || value < 0 || value > 1)
        refuse("RGB channels must be finite and in [0, 1].");
      hex += Math.round(value * 255)
        .toString(16)
        .padStart(2, "0");
    }
    swatches.push({ name, hex, alpha: 1 });
    at = end;
  }
  if (at !== bytes.length) refuse("unexpected trailing bytes.");
  return validatePalette({ name: title, swatches });
}

/** Export ordinary opaque RGB swatches only. ASE does not encode Pyrakmon links. */
export function exportAse(palette: Palette, hasDocumentLinks: boolean) {
  if (hasDocumentLinks)
    refuse(
      "document paint links cannot be exported. Save an editable project to keep them.",
    );
  const { swatches } = validatePalette(palette);
  const payloadSize = (name: string) => 2 + 2 * (name.length + 1) + rgbTailSize;
  let length = headerSize;
  for (const { name, alpha, labD50 } of swatches) {
    if (labD50)
      refuse("Lab source coordinates cannot be exported. Use palette JSON.");
    if (alpha !== 1)
      refuse("swatch opacity cannot be exported. Use palette JSON.");
    if (/[\uD800-\uDFFF]/u.test(name)) refuse("invalid UTF-16 swatch name.");
    length += blockHeaderSize + payloadSize(name);
  }

  const buffer = new ArrayBuffer(length);
  const view = new DataView(buffer);
  view.setUint32(0, signature);
  view.setUint16(4, 1);
  view.setUint32(8, swatches.length);
  let at = headerSize;
  for (const { name, hex } of swatches) {
    view.setUint16(at, 1);
    view.setUint32(at + 2, payloadSize(name));
    view.setUint16(at + 6, name.length + 1);
    at += 8;
    for (let i = 0; i < name.length; i++, at += 2)
      view.setUint16(at, name.charCodeAt(i));
    at += 2; // NUL terminator
    view.setUint32(at, rgbModel);
    at += 4;
    for (const start of [1, 3, 5]) {
      view.setFloat32(at, parseInt(hex.slice(start, start + 2), 16) / 255);
      at += 4;
    }
    view.setUint16(at, normal);
    at += 2;
  }
  return buffer;
}
