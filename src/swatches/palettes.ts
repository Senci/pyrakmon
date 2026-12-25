import { resolveLab, type LabD50 } from "./color";
import { families, shades } from "./tailwind";

export type Swatch = Readonly<{
  name: string;
  hex: string;
  alpha: number;
  labD50?: LabD50;
}>;
export type Palette = Readonly<{ name: string; swatches: readonly Swatch[] }>;
export const storageKey = "pyrakmon.swatches.application.v1";
export const maxJsonSize = 1_000_000;

export const seed: Palette = Object.freeze({
  name: "Tailwind CSS 3.4.17",
  swatches: Object.freeze(
    [
      { name: "black", hex: "#000000", alpha: 1 },
      { name: "white", hex: "#ffffff", alpha: 1 },
      { name: "transparent", hex: "#000000", alpha: 0 },
      ...Object.entries(families).flatMap(([family, values]) =>
        values.split(" ").map((hex, i) => ({
          name: `${family}-${shades[i]}`,
          hex: `#${hex}`,
          alpha: 1,
        })),
      ),
    ].map((item) => Object.freeze(item)),
  ),
});

export function exactRecord(
  value: unknown,
  keys: readonly string[],
  label: string,
) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  )
    throw Error(`Unexpected ${label} fields.`);
  return value as Record<string, unknown>;
}

const record = (value: unknown, keys: string[]) =>
  exactRecord(value, keys, "palette JSON");

function name(value: unknown, label: string) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > 64 ||
    /\p{Cc}/u.test(value)
  )
    throw Error(
      `${label} needs a name of 1–64 characters without control characters.`,
    );
  return value.trim();
}

function unique(names: string[], label: string) {
  if (new Set(names.map((x) => x.toLowerCase())).size !== names.length)
    throw Error(`${label} names must be distinct.`);
}

export function validatePalette(value: unknown): Palette {
  const { name: title, swatches } = record(value, ["name", "swatches"]);
  if (!Array.isArray(swatches) || swatches.length > 512)
    throw Error("A palette supports up to 512 swatches.");
  const items = swatches.map((item): Swatch => {
    const keys = ["name", "hex", "alpha"];
    if (item && typeof item === "object" && Object.hasOwn(item, "labD50"))
      keys.push("labD50");
    const swatch = record(item, keys);
    if (
      typeof swatch.hex !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(swatch.hex) ||
      typeof swatch.alpha !== "number" ||
      !Number.isFinite(swatch.alpha) ||
      swatch.alpha < 0 ||
      swatch.alpha > 1
    )
      throw Error("A swatch requires six-digit hex and opacity from 0 to 1.");
    const hex = swatch.hex.toLowerCase();
    let labD50: LabD50 | undefined;
    if (Object.hasOwn(swatch, "labD50")) {
      const source = swatch.labD50;
      if (
        !Array.isArray(source) ||
        source.length !== 3 ||
        source.some((n: unknown) => typeof n !== "number")
      )
        throw Error("A Lab D50 swatch needs three numeric coordinates.");
      const resolved = resolveLab(source[0], source[1], source[2]);
      if (resolved.hex !== hex)
        throw Error("A Lab D50 swatch must match its resolved sRGB hex.");
      labD50 = resolved.labD50;
    }
    return {
      name: name(swatch.name, "Swatch"),
      hex,
      alpha: swatch.alpha,
      ...(labD50 ? { labD50 } : {}),
    };
  });
  unique(
    items.map((item) => item.name),
    "Swatch",
  );
  return { name: name(title, "Palette"), swatches: items };
}

function validatedLibrary(value: unknown, application = true) {
  if (!Array.isArray(value) || value.length > 32)
    throw Error("A library supports up to 32 palettes.");
  const items = value.map(validatePalette);
  unique(
    [...(application ? [seed.name] : []), ...items.map((item) => item.name)],
    "Palette",
  );
  return items;
}

export function validateDocumentPalettes(value: unknown): readonly Palette[] {
  const items = validatedLibrary(value, false);
  sized(JSON.stringify(items));
  return Object.freeze(
    items.map(({ name, swatches }) =>
      Object.freeze({
        name,
        swatches: Object.freeze(
          swatches.map((swatch) => Object.freeze(swatch)),
        ),
      }),
    ),
  );
}

function sized(text: string) {
  if (text.length > maxJsonSize)
    throw Error("Palette JSON exceeds the 1 MB limit.");
  return text;
}

function envelope(text: string, format: string, field: string) {
  const value = record(JSON.parse(sized(text)), ["format", "version", field]);
  if (value.format !== format || value.version !== 1)
    throw Error("Unsupported palette JSON format or version.");
  return value[field];
}

export function decodePalette(text: string) {
  return validatePalette(envelope(text, "pyrakmon-palette", "palette"));
}

export function encodePalette(palette: Palette) {
  return sized(
    JSON.stringify(
      {
        format: "pyrakmon-palette",
        version: 1,
        palette: validatePalette(palette),
      },
      null,
      2,
    ),
  );
}

export function decodeLibrary(text: string) {
  return validatedLibrary(
    envelope(text, "pyrakmon-palette-library", "palettes"),
  );
}

export function encodeLibrary(palettes: readonly Palette[]) {
  return sized(
    JSON.stringify({
      format: "pyrakmon-palette-library",
      version: 1,
      palettes: validatedLibrary(palettes),
    }),
  );
}
