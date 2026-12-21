import lcmsBase64 from "./lcms-base64.txt?raw";

export const profiles = {
  "FOGRA39L_coated.icc": [
    122152,
    "e22b6867d931269cdd4f50c5a1f34c653cbd6ea7e71b803f18c276da0dd10164",
  ],
  "FOGRA47L_uncoated.icc": [
    122088,
    "60ecd0315352ad316bc378b696cb3e9eacf7aa2e4dc4bcd89cfa0e2e9c28fdf5",
  ],
} as const;
export const intents = ["Perceptual", "Media-relative colorimetric"] as const;
type Profile = keyof typeof profiles;
type Intent = 0 | 1;
export interface Conversion {
  cmyk: number[];
  profile: Profile;
  sha256: string;
  intent: Intent;
  srgb255: number[];
  clipped: boolean;
  hex: string;
}

type Engine = {
  memory: WebAssembly.Memory;
  _initialize: () => void;
  engine_version: () => number;
  profile_ptr: () => number;
  input_ptr: () => number;
  output_ptr: () => number;
  convert: (size: number, intent: Intent, count: number) => number;
};
let engine: Promise<Engine> | undefined;

async function getEngine() {
  try {
    const module = await WebAssembly.compile(
      Uint8Array.from(atob(lcmsBase64), (c) => c.charCodeAt(0)),
    );
    if (WebAssembly.Module.imports(module).length)
      throw Error("Unexpected WASM imports.");
    const { exports } = await WebAssembly.instantiate(module);
    const wasm = exports as unknown as Engine;
    wasm._initialize();
    if (wasm.engine_version() !== 2200)
      throw Error("Unexpected Little CMS version.");
    return wasm;
  } catch {
    throw Error(
      "Little CMS could not initialize (WebAssembly or host policy).",
    );
  }
}

export function prepareCmyk() {
  if (!globalThis.crypto?.subtle)
    throw Error(
      "Secure-context Web Crypto is unavailable; cannot verify profile.",
    );
  return (engine ??= getEngine());
}

export async function convertCmyk(
  file: File | undefined,
  profile: string,
  intent: string,
  values: string,
): Promise<Conversion> {
  if (!Object.hasOwn(profiles, profile))
    throw Error("Select a supported profile identity.");
  if (intent !== "0" && intent !== "1")
    throw Error("Select a supported rendering intent.");
  if (!(file instanceof File)) throw Error("Select a local ICC profile file.");
  const name = profile as Profile;
  const which = intent === "0" ? 0 : 1;
  const parts = values.length <= 4096 ? values.trim().split(/\s+/) : [];
  const cmyk = parts.map(Number);
  if (
    parts.length !== 4 ||
    parts.some(
      (value, i) =>
        !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ||
        !Number.isFinite(cmyk[i]) ||
        cmyk[i] < 0 ||
        cmyk[i] > 100,
    )
  )
    throw Error(
      "Enter four CMYK percentages from 0 to 100, separated by spaces.",
    );

  const [size, expected] = profiles[name];
  if (file.size < 132 || file.size > 131072)
    throw Error("ICC file size outside bounds (132–131072 bytes).");
  if (file.size !== size)
    throw Error("Unsupported or mismatched ICC profile bytes.");
  if (!globalThis.crypto?.subtle)
    throw Error(
      "Secure-context Web Crypto is unavailable; cannot verify profile.",
    );
  const bytes = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = Array.from(digest, (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  if (sha256 !== expected)
    throw Error("Unsupported or mismatched ICC profile bytes.");

  const wasm = await prepareCmyk();
  // No awaits while sharing the fixed WASM buffers. Unmatched bytes never enter WASM.
  const profileBuffer = new Uint8Array(
    wasm.memory.buffer,
    wasm.profile_ptr(),
    size,
  );
  const inputBuffer = new Float64Array(wasm.memory.buffer, wasm.input_ptr(), 4);
  try {
    profileBuffer.set(new Uint8Array(bytes));
    inputBuffer.set(cmyk);
    const status = wasm.convert(size, which, 1);
    if (status) throw Error(`Little CMS rejected the transform (${status}).`);
    const raw = Array.from(
      new Float64Array(wasm.memory.buffer, wasm.output_ptr(), 3),
    );
    const srgb255 = raw.map((v) => Math.min(1, Math.max(0, v)) * 255);
    return {
      cmyk,
      profile: name,
      sha256,
      intent: which,
      srgb255,
      clipped: raw.some((v) => v < 0 || v > 1),
      hex:
        "#" +
        srgb255
          .map((v) => Math.round(v).toString(16).padStart(2, "0"))
          .join(""),
    };
  } finally {
    profileBuffer.fill(0);
    inputBuffer.fill(0);
  }
}
