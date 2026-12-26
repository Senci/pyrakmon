/** Names live in the SVG `id`, so they survive export. `null` means nothing usable. */
export function cleanName(text: string): string | null {
  const name = text
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_.:-]/gu, "")
    .slice(0, 80);
  if (!name) return null;
  return /^[\p{L}_]/u.test(name) ? name : `_${name}`;
}

export function uniqueName(name: string, taken: ReadonlySet<string>) {
  let result = name;
  for (let i = 2; taken.has(result); i++) result = `${name}-${i}`;
  return result;
}
