import { createSession } from "../document/session";
import type { DocumentSession } from "../document/session";
import { exportDocument, importDocument } from "../document/svg";

export const svgAccept = ".svg,image/svg+xml";

export type FileChange = "import" | "resize" | "blank";

export interface SvgCopy {
  readonly name: string;
  readonly text: string;
}

export async function readSvgFile(file: File): Promise<DocumentSession> {
  if (file.size > 1_500_000) throw Error("SVG exceeds the 1.5 MB limit.");
  return createSession(importDocument(file.name, await file.text()));
}

export function svgCopy(session: DocumentSession): SvgCopy {
  return {
    name: `${session.committed.name.replace(/\.svg$/i, "")}-edited.svg`,
    text: exportDocument(session),
  };
}

/** Optional browser adapter; other hosts can consume the copy as text. */
export function downloadSvgCopy(copy: SvgCopy, doc: Document = document): void {
  const url = URL.createObjectURL(
    new Blob([copy.text], { type: "image/svg+xml" }),
  );
  const link = doc.createElement("a");
  link.href = url;
  link.download = copy.name;
  doc.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export function rounded(value: number): number {
  return Number(value.toFixed(7));
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
