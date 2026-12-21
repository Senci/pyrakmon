export const palettes = {
  Graphite: {
    panel: "#161b20",
    text: "#eef2f6",
    muted: "#b7c3ce",
    accent: "#82e9ce",
  },
  Dusk: {
    panel: "#241e31",
    text: "#f7f2ff",
    muted: "#c9bddd",
    accent: "#e4aeff",
  },
  Marine: {
    panel: "#102335",
    text: "#f0f8ff",
    muted: "#acc9de",
    accent: "#7fdcff",
  },
  Ember: {
    panel: "#281d1b",
    text: "#fff5ed",
    muted: "#d9bfb7",
    accent: "#ffb479",
  },
  Forest: {
    panel: "#18281e",
    text: "#f2faef",
    muted: "#bdd0ba",
    accent: "#9de68b",
  },
  Brass: {
    panel: "#292419",
    text: "#fff7e6",
    muted: "#d2c5a7",
    accent: "#f4d36e",
  },
  Rose: {
    panel: "#2d1c26",
    text: "#fff1f6",
    muted: "#d9bfce",
    accent: "#ffa9cb",
  },
  Cobalt: {
    panel: "#191f38",
    text: "#f0f3ff",
    muted: "#bcc8e6",
    accent: "#a4baff",
  },
  Lagoon: {
    panel: "#102a2b",
    text: "#edfafa",
    muted: "#b0cecc",
    accent: "#6eebe3",
  },
  Monochrome: {
    panel: "#212121",
    text: "#f7f7f7",
    muted: "#c2c2c2",
    accent: "#eeeeee",
  },
};
export type Colors = typeof palettes.Graphite;
export const fields = ["panel", "text", "muted", "accent"] as const;
export const label = (key: string) => key[0].toUpperCase() + key.slice(1);
export const isHex = (v: unknown): v is string =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const x = parseInt(hex.slice(start, start + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function problem(colors: Colors) {
  for (const field of fields)
    if (!isHex(colors[field]))
      return `${label(field)} needs #RRGGBB, for example #82E9CE.`;
  const base = luminance(colors.panel);
  if (base > 0.07) return "Choose a darker panel for the dark editor controls.";
  for (const key of ["text", "muted", "accent"] as const) {
    const ratio = (luminance(colors[key]) + 0.05) / (base + 0.05);
    if (ratio < 4.5)
      return `${label(key)} contrast is ${ratio.toFixed(2)}:1. Lighten it or darken Panel to reach 4.5:1.`;
  }
  return "";
}
const storageKey = "pyrakmon.theme.v1";
export function encode(colors: Colors) {
  return JSON.stringify({ version: 1, colors }, null, 2);
}
function record(
  value: unknown,
  keys: readonly string[],
): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error(`Expected an object with ${keys.join(", ")}.`);
  for (const key of Object.keys(value))
    if (!keys.includes(key))
      throw Error(`Unsupported field: ${key.slice(0, 40)}.`);
  for (const key of keys)
    if (!Object.hasOwn(value, key)) throw Error(`Missing field: ${key}.`);
}
export function decode(text: string): Colors {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("Invalid JSON. Choose a Pyrakmon theme file.");
  }
  record(data, ["version", "colors"]);
  if (data.version !== 1)
    throw Error("Unsupported theme version. Expected version 1.");
  record(data.colors, fields);
  const colors = data.colors as Colors;
  const error = problem(colors);
  if (error) throw Error(error);
  return colors;
}
export function restore() {
  try {
    const data = localStorage.getItem(storageKey);
    if (data) return decode(data);
  } catch {
    /* Blocked storage or invalid saved data. */
  }
  return palettes.Graphite;
}
export function persist(colors: Colors) {
  try {
    localStorage.setItem(storageKey, encode(colors));
    return "Theme saved.";
  } catch {
    return "Applied for this session only. Storage is unavailable.";
  }
}
