import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";

/** Turn a WOFF file into a TTF whose every glyph also has this SVG document. */
export async function withSvgTable(path, markup) {
  const woff = await readFile(path);
  const count = woff.readUInt16BE(12);
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 44 + i * 20;
    const offset = woff.readUInt32BE(at + 4);
    const packed = woff.subarray(offset, offset + woff.readUInt32BE(at + 8));
    const size = woff.readUInt32BE(at + 12);
    return {
      tag: woff.toString("latin1", at, at + 4),
      data: packed.length < size ? inflateSync(packed) : packed,
    };
  });
  const glyphs = tables.find(({ tag }) => tag === "maxp").data.readUInt16BE(4);
  const text = Buffer.from(markup);
  // Header, then a list with one document that covers all glyphs.
  const head = Buffer.alloc(24);
  head.writeUInt32BE(10, 2);
  head.writeUInt16BE(1, 10);
  head.writeUInt16BE(glyphs - 1, 14);
  head.writeUInt32BE(14, 16);
  head.writeUInt32BE(text.length, 20);
  tables.push({ tag: "SVG ", data: Buffer.concat([head, text]) });
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));

  const directory = Buffer.alloc(12 + tables.length * 16);
  woff.copy(directory, 0, 4, 8); // sfnt version
  const power = Math.floor(Math.log2(tables.length));
  directory.writeUInt16BE(tables.length, 4);
  directory.writeUInt16BE(16 << power, 6);
  directory.writeUInt16BE(power, 8);
  directory.writeUInt16BE((tables.length - (1 << power)) * 16, 10);
  const parts = [directory];
  let offset = directory.length;
  for (const [i, { tag, data }] of tables.entries()) {
    const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4);
    data.copy(padded);
    let sum = 0;
    for (let at = 0; at < padded.length; at += 4)
      sum = (sum + padded.readUInt32BE(at)) >>> 0;
    const entry = 12 + i * 16;
    directory.write(tag, entry, "latin1");
    directory.writeUInt32BE(sum, entry + 4);
    directory.writeUInt32BE(offset, entry + 8);
    directory.writeUInt32BE(data.length, entry + 12);
    parts.push(padded);
    offset += padded.length;
  }
  return Buffer.concat(parts);
}
