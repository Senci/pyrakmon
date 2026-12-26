import { createSession } from "../document/session";
import type { DocumentSession } from "../document/session";
import { openSVG } from "../document/convert";
import { exportDocument, snapshotSVG } from "../document/svg";
import {
  decodeProject,
  encodeProject,
  projectLimit,
} from "../document/project";

export const svgAccept = ".svg,image/svg+xml";

export type FileChange = "import" | "resize" | "blank" | "project";

export interface SvgCopy {
  readonly name: string;
  readonly text: string;
}

export interface OpenedSvg {
  readonly session: DocumentSession;
  readonly converted: boolean;
  /** Content the editor can't keep. Ask before opening when it isn't empty. */
  readonly omitted: readonly string[];
}

export async function readSvgFile(file: File): Promise<OpenedSvg> {
  if (file.size > 1_500_000) throw Error("SVG exceeds the 1.5 MB limit.");
  const { root, converted, omitted } = openSVG(await file.text());
  return {
    session: createSession(snapshotSVG(file.name, root)),
    converted,
    omitted,
  };
}

export function svgCopy(session: DocumentSession): SvgCopy {
  return {
    name: `${session.committed.name.replace(/\.svg$/i, "")}-edited.svg`,
    text: exportDocument(session),
  };
}

export async function readProjectFile(file: File): Promise<DocumentSession> {
  if (file.size > projectLimit) throw Error("Project exceeds the 5 MB limit.");
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("Project must contain valid UTF-8 text.");
  }
  return createSession(decodeProject(text));
}

export function downloadProject(session: DocumentSession) {
  downloadCopy(
    {
      name: `${session.committed.name.replace(/\.svg$/i, "")}.pyrakmon.json`,
      text: encodeProject(session.committed),
    },
    "application/json",
    document,
  );
}

/** Optional browser adapter; other hosts can consume the copy as text. */
export function downloadSvgCopy(copy: SvgCopy, doc: Document = document): void {
  downloadCopy(copy, "image/svg+xml", doc);
}

function downloadCopy(copy: SvgCopy, type: string, doc: Document) {
  const url = URL.createObjectURL(new Blob([copy.text], { type }));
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
