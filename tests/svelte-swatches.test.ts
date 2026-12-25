import { expect, test } from "bun:test";
import { resolveColor } from "../src/swatches/color";
import {
  decodePalette,
  decodeLibrary,
  encodePalette,
  encodeLibrary,
  seed,
  validateDocumentPalettes,
} from "../src/swatches/palettes";
import {
  decodeRecent,
  promoteRecent,
  recentLimit,
} from "../src/swatches/recent";

test("recent color storage is canonical, unique and newest-first within its cap", () => {
  expect(decodeRecent(null)).toEqual([]);
  const colors = Array.from(
    { length: recentLimit },
    (_, i) => `#${i.toString(16).padStart(6, "0")}`,
  );
  expect(decodeRecent(JSON.stringify(colors))).toEqual(colors);
  const updated = promoteRecent(colors, "#aabbcc");
  expect(updated).toEqual(["#aabbcc", ...colors.slice(0, -1)]);
  expect(promoteRecent(updated, "#000003")).toEqual([
    "#000003",
    ...updated.filter((color) => color !== "#000003"),
  ]);
  for (const invalid of [
    "{",
    "{}",
    '["#ABCDEF"]',
    '["none"]',
    '["#abcdef", "#abcdef"]',
    JSON.stringify([...colors, "#aabbcc"]),
  ])
    expect(() => decodeRecent(invalid)).toThrow();
});

test("color models produce deterministic SVG-safe sRGB", () => {
  expect(resolveColor("hex", "#AbC8")).toEqual({
    hex: "#aabbcc",
    alpha: 136 / 255,
    mapped: false,
  });
  expect(resolveColor("rgb", "255 128 0").hex).toBe("#ff8000");
  expect(resolveColor("hsl", "-120 100 50").hex).toBe("#0000ff");
  expect(resolveColor("gray", "50").hex).toBe("#808080");
  expect(resolveColor("oklch", "50 0 0").hex).toBe("#636363");
  expect(resolveColor("oklch", "62.7955 0.257683 29.2339").hex).toBe("#ff0000");
  const mapped = resolveColor("oklch", "70 0.4 40");
  expect(mapped).toEqual({ hex: "#ff682c", mapped: true });
  for (const [model, text] of [
    ["hex", "#12345"],
    ["rgb", "256 0 0"],
    ["rgb", "  "],
    ["hsl", "0 101 50"],
    ["oklch", "50 -0.1 0"],
    ["gray", "Infinity"],
  ] as const) {
    expect(() => resolveColor(model, text)).toThrow();
  }
});

test("D50 Lab matches published neutral and chromatic vectors with bounded clipping", () => {
  // CSS Color 4 §9.1 neutral endpoints, §2 leaf, and §11.1 wide blue.
  // The wide-gamut blue has extended sRGB (0.3475, 0.4707, 1.146),
  // clipped by Pyrakmon (not the CSS gamut mapper).
  for (const [coordinates, hex, mapped] of [
    ["0 0 0", "#000000", false],
    ["100 0 0", "#ffffff", false],
    ["51.2345, -13.6271, 16.2401", "#6a805d", false],
    ["56.03 32.3 -88.58", "#5978ff", true],
  ] as const) {
    expect(resolveColor("lab", coordinates)).toEqual({
      hex,
      mapped,
      labD50: coordinates.split(/,? /).map(Number),
    });
  }
  expect(resolveColor("lab", "50 -125 125")).toMatchObject({
    hex: "#009a00",
    mapped: true,
  });
  for (const coordinates of [
    "0 0",
    "50 0 0 / 0.5",
    "50% 0 0",
    "-1 0 0",
    "101 0 0",
    "50 -125.001 0",
    "50 0 126",
    "50 0 1e999",
  ]) {
    expect(() => resolveColor("lab", coordinates)).toThrow();
  }
});

test("Lab source coordinates survive palette, library and project validation", () => {
  const swatch = {
    name: "Blue",
    hex: "#5978ff",
    alpha: 0.35,
    labD50: [56.03, 32.3, -88.58] as const,
  };
  const palette = {
    name: "Mixed",
    swatches: [swatch, { name: "Legacy", hex: "#123456", alpha: 0.2 }],
  };
  expect(decodePalette(encodePalette(palette))).toEqual(palette);
  expect(decodeLibrary(encodeLibrary([palette]))).toEqual([palette]);
  const document = validateDocumentPalettes([palette]);
  expect(document).toEqual([palette]);
  expect(Object.isFrozen(document[0].swatches[0].labD50)).toBe(true);
  const tiny = resolveColor("lab", "0 1e-8 -1e-8");
  expect(resolveColor("lab", tiny.labD50!.join(" "))).toEqual(tiny);
  for (const bad of [
    { ...swatch, hex: "#ffffff" },
    { ...swatch, labD50: [56.03, "32.3", -88.58] },
    { ...swatch, labD50: [56.03, 32.3, -126] },
    { ...swatch, labD50: [56.03, 32.3] },
    { ...swatch, labD50: null },
    { ...swatch, profile: "fake" },
  ]) {
    expect(() =>
      validateDocumentPalettes([{ name: "Bad", swatches: [bad] }]),
    ).toThrow();
  }
});

test("immutable seed and versioned palette and library round trips", () => {
  expect(seed.name).toBe("Tailwind CSS 3.4.17");
  expect(seed.swatches).toHaveLength(245);
  expect(seed.swatches.find(({ name }) => name === "blue-500")?.hex).toBe(
    "#3b82f6",
  );
  expect([seed, seed.swatches, seed.swatches[0]].every(Object.isFrozen)).toBe(
    true,
  );
  const palette = {
    name: "Proof",
    swatches: [
      { name: "Clear red", hex: "#ff0000", alpha: 0 },
      { name: "Blue", hex: "#0000ff", alpha: 1 },
    ],
  };
  expect(decodePalette(encodePalette(palette))).toEqual(palette);
  expect(decodeLibrary(encodeLibrary([palette]))).toEqual([palette]);
  for (const text of [
    "{",
    "{}",
    encodePalette(palette).replace('"version": 1', '"version": 2'),
    encodePalette(palette).replace("#ff0000", "url(hi)"),
    encodePalette(palette).replace('"alpha": 0', '"alpha": -1'),
    encodePalette(palette).replace('"Clear red"', '"   "'),
    encodePalette(palette).replace('"Blue"', '"clear red"'),
    " ".repeat(1_000_001),
  ]) {
    expect(() => decodePalette(text)).toThrow();
  }
  expect(() =>
    encodeLibrary([palette, { ...palette, name: "proof" }]),
  ).toThrow();
});
