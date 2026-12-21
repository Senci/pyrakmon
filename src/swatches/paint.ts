export type PaintTarget = "fill" | "stroke";
export type Paint = { literal: string | null; value: string; opacity: string };
export type ArtworkPaintPick = {
  target: PaintTarget;
  trigger: HTMLButtonElement;
  apply: (hex: string, alpha: number) => boolean;
};

function inherited(
  node: Element | undefined,
  attribute: string,
  fallback: string,
) {
  for (
    let current: Element | null = node ?? null;
    current;
    current = current.parentElement
  ) {
    const value = current.getAttribute(attribute);
    if (value?.trim() && value.trim().toLowerCase() !== "inherit") return value;
  }
  return fallback;
}

export function readPaint(
  node: Element | undefined,
  target: PaintTarget,
): Paint {
  return {
    literal: node?.getAttribute(target) ?? null,
    value: inherited(node, target, target === "fill" ? "#000000" : "none"),
    opacity: inherited(node, `${target}-opacity`, "1"),
  };
}
