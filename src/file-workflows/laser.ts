import { documentPresets, parseGcode } from "../document/svg";
import { rounded } from "./workflows";

export const laserBeds = documentPresets["Laser Cutters"];
export const gcodeAccept = ".gcode,.gc,.nc,.tap,.txt";
export type Job =
  | { name: string; preview: ReturnType<typeof parseGcode> }
  | { name: string; error: string };

export async function readJob(file: File): Promise<Job> {
  if (file.size > 2_000_000) throw Error("G-code preview is limited to 2 MB.");
  return { name: file.name, preview: parseGcode(await file.text()) };
}

export function validBed(width: number, height: number): boolean {
  return [width, height].every(
    (n) => Number.isFinite(n) && n >= 1 && n <= 20_000,
  );
}

export function jobPaths(job: Job | null) {
  const mark: string[] = [];
  const travel: string[] = [];
  if (job && "preview" in job) {
    for (const move of job.preview.segments) {
      (move.mark ? mark : travel).push(
        `M${rounded(move.x0)} ${rounded(-move.y0)}L${rounded(move.x)} ${rounded(-move.y)}`,
      );
    }
  }
  return { mark: mark.join(" "), travel: travel.join(" ") };
}

export function bedPreview(width: number, height: number, job: Job | null) {
  if (!validBed(width, height))
    return {
      viewBox: null,
      status: "Set a valid bed width and height.",
      error: true,
    };
  const preview = job && "preview" in job ? job.preview : null;
  const b = preview?.bounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const right = Math.max(width, b.maxX);
  const top = Math.max(height, b.maxY);
  const spanX = right - b.minX;
  const spanY = top - b.minY;
  const pad = Math.max(spanX, spanY) * 0.06;
  const viewBox = `${b.minX - pad} ${-top - pad} ${spanX + 2 * pad} ${spanY + 2 * pad}`;
  if (!job)
    return {
      viewBox,
      status: "Open a .gcode, .gc or .nc file to check the XY toolpath.",
      error: false,
    };
  if ("error" in job)
    return { viewBox, status: `${job.name} · ${job.error}`, error: true };
  const { segments, problem, hasUnits, hasDistance } = job.preview;
  const outside =
    b.minX < -0.00001 ||
    b.minY < -0.00001 ||
    b.maxX > width + 0.00001 ||
    b.maxY > height + 0.00001;
  const parts = [job.name, `${segments.length} moves`];
  if (segments.length)
    parts.push(
      `X ${rounded(b.minX)} to ${rounded(b.maxX)}, Y ${rounded(b.minY)} to ${rounded(b.maxY)} mm`,
    );
  if (outside) parts.push("movement outside the bed");
  else if (!segments.length) parts.push("no supported XY moves");
  else if (!problem) parts.push("shown XY moves fit the selected bed");
  if (!hasUnits || !hasDistance)
    parts.push(
      "missing explicit units or positioning mode; assumed mm and absolute unless changed",
    );
  if (problem)
    parts.push(`partial preview: line ${problem.line} — ${problem.message}`);
  return { viewBox, status: parts.join(" · "), error: outside || !!problem };
}

export function exampleJob(): Job {
  return {
    name: "Illustrative path",
    preview: parseGcode(
      "G21 G90\nG0 X30 Y30\nM4 S100\nG1 X150 Y30 F1200\nX150 Y110\nX30 Y110\nX30 Y30\nM5\nG0 X0 Y0\nM2",
    ),
  };
}
