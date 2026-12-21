export const recentStorageKey = "pyrakmon.swatches.recent.v1";
export const recentLimit = 12;

export function canonicalHex(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);
}

export function decodeRecent(text: string | null): string[] {
  if (text === null) return [];
  if (text.length <= 1 + recentLimit * 10) {
    const value: unknown = JSON.parse(text);
    if (
      Array.isArray(value) &&
      value.length <= recentLimit &&
      value.every(canonicalHex) &&
      new Set(value).size === value.length
    )
      return value;
  }
  throw Error("Invalid recent colors storage.");
}

export function promoteRecent(colors: readonly string[], hex: string) {
  return [hex, ...colors.filter((item) => item !== hex)].slice(0, recentLimit);
}
