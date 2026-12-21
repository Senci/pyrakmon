import { expect, test } from "bun:test";
import { exportAse, importAse, maxAseSize } from "../src/swatches/ase";
import { sampleAse, sampleSwatches } from "./svelte-ase-fixture.mjs";

const palette = { name: "Twilight", swatches: sampleSwatches };
const changed = (edit: (bytes: Buffer) => void) => {
  const bytes = sampleAse();
  edit(bytes);
  return bytes;
};

test("imports original RGB bytes (including a view offset) and preserves order and names", () => {
  const withOffset = Buffer.concat([Buffer.alloc(10), sampleAse()]);
  expect(importAse(withOffset.subarray(10), palette.name)).toEqual(palette);
  expect(
    importAse(new Uint8Array(exportAse(palette, false)), palette.name),
  ).toEqual(palette);
});

test("rejects every truncated prefix, unconsumed bytes and malformed bounds", () => {
  const bytes = sampleAse();
  for (let i = 0; i < bytes.length; i++) {
    expect(() => importAse(bytes.subarray(0, i), palette.name)).toThrow(
      /^ASE:/,
    );
  }
  const cases: [Uint8Array, RegExp][] = [
    [new Uint8Array(maxAseSize + 1), /1 MiB/],
    [Buffer.concat([bytes, Buffer.alloc(1)]), /trailing/],
    [changed((b) => b.writeUInt32BE(0, 0)), /signature/],
    [changed((b) => b.writeUInt16BE(1, 6)), /version/],
    [changed((b) => b.writeUInt32BE(513, 8)), /512/],
    [changed((b) => b.writeUInt32BE(0xffffffff, 14)), /block length/],
    [changed((b) => b.writeUInt32BE(1, 14)), /color block length/],
    [changed((b) => b.writeUInt32BE(29, 14)), /RGB block length/],
    [changed((b) => b.writeUInt16BE(66, 18)), /UTF-16 units/],
    [changed((b) => b.writeUInt16BE(20, 18)), /truncated swatch name/],
    [changed((b) => b.writeUInt16BE(65, 28)), /terminator/],
    [changed((b) => b.writeUInt16BE(0xd800, 20)), /invalid UTF-16BE/],
    [changed((b) => b.writeUInt16BE(0, 20)), /controls/],
    [changed((b) => b.writeUInt16BE(0x20, 20)), /whitespace/],
    [changed((b) => b.writeFloatBE(NaN, 34)), /finite/],
    [changed((b) => b.writeFloatBE(Infinity, 34)), /finite/],
    [changed((b) => b.writeFloatBE(-0.2, 34)), /finite/],
    [changed((b) => b.writeFloatBE(1.2, 34)), /finite/],
  ];
  for (const [file, error] of cases)
    expect(() => importAse(file, palette.name)).toThrow(error);
});

test("rejects unsupported blocks, models and flags even after a valid first swatch", () => {
  const cases: [Uint8Array, RegExp][] = [
    [changed((b) => b.writeUInt16BE(0xc001, 48)), /groups/],
    [
      Buffer.concat([
        sampleAse().subarray(0, 48),
        Buffer.from("c00200000000", "hex"),
      ]),
      /groups/,
    ],
    [changed((b) => b.writeUInt16BE(5, 48)), /block type/],
    [changed((b) => b.write("CMYK", 72)), /CMYK/],
    [changed((b) => b.write("LAB ", 72)), /Lab/],
    [changed((b) => b.write("Gray", 72)), /only RGB/],
    [
      changed((b) => b.writeUInt16BE(0, b.length - 2)),
      /global flag is not a Pyrakmon document paint link/,
    ],
    [changed((b) => b.writeUInt16BE(1, b.length - 2)), /spot/],
    [changed((b) => b.writeUInt16BE(3, b.length - 2)), /unknown color type/],
    [
      Buffer.concat([
        sampleAse().subarray(0, 48),
        sampleAse().subarray(12, 48),
      ]),
      /distinct/,
    ],
  ];
  for (const [file, error] of cases)
    expect(() => importAse(file, palette.name)).toThrow(error);
});

test("refuses alpha, Lab source values, bindings, unknown metadata and ill-formed names on export", () => {
  const [, base] = palette.swatches;
  expect(() => exportAse(palette, true)).toThrow(/paint links/);
  for (const [swatch, error] of [
    [{ ...base, alpha: 0 }, /opacity/],
    [{ ...base, alpha: 0.99999 }, /opacity/],
    [{ ...base, labD50: [0, 0, 0], hex: "#000000" }, /Lab source/],
    [{ ...base, profile: "other" }, /fields/],
    [{ ...base, name: "\ud800" }, /invalid UTF-16/],
  ] as const) {
    expect(() =>
      exportAse({ ...palette, swatches: [palette.swatches[0], swatch] }, false),
    ).toThrow(error);
  }
});
