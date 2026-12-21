import { test, expect } from "bun:test";
import { decode, encode, palettes, problem } from "../src/theme/palette";

test("theme presets offer distinct, readable palettes and survive JSON round trips", () => {
  const choices = Object.values(palettes);
  expect(choices.length).toBeGreaterThanOrEqual(10);
  expect(new Set(choices.map(({ panel }) => panel)).size).toBe(choices.length);
  expect(new Set(choices.map(({ accent }) => accent)).size).toBe(
    choices.length,
  );
  for (const [name, palette] of Object.entries(palettes)) {
    expect(problem(palette), name).toBe("");
    expect(decode(encode(palette))).toEqual(palette);
  }
});
