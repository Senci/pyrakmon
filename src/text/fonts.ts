import { parse, type Font } from "opentype.js";

export const fontAccept = ".ttf,.otf,.woff,font/ttf,font/otf,font/woff";
const fontLimit = 30_000_000;

/** One font face, both as outlines and registered with the browser for layout. */
export interface LoadedFont {
  readonly font: Font;
  readonly label: string;
  /** Private CSS family, so an installed font of the same name can't step in. */
  readonly family: string;
  readonly variation?: Readonly<Record<string, number>>;
  dispose(): void;
}

export interface InstalledFont {
  readonly family: string;
  readonly fullName: string;
  readonly style: string;
  readonly postscriptName: string;
  blob(): Promise<Blob>;
}

let serial = 0;

export async function loadFont(
  data: Blob,
  label?: string,
  style?: string,
): Promise<LoadedFont> {
  if (data.size > fontLimit) throw Error("Font exceeds the 30 MB limit.");
  const bytes = await data.arrayBuffer();
  let font: Font;
  try {
    font = parse(bytes);
  } catch (error) {
    const head = new TextDecoder().decode(bytes.slice(0, 4));
    if (head === "wOF2")
      throw Error("WOFF2 isn't supported. Use a TTF, OTF or WOFF file.", {
        cause: error,
      });
    if (head === "ttcf")
      throw Error(
        "Font collections aren't supported. Use a single font file.",
        {
          cause: error,
        },
      );
    throw Error("This font has no usable outlines.", { cause: error });
  }
  // opentype.js would insert these documents into the page to measure them.
  delete font.tables.svg;
  const family = `pyrakmon-text-${++serial}`;
  const face = new FontFace(family, bytes);
  await face.load();
  document.fonts.add(face);
  // A variable font file holds every style; pick the installed one by name.
  const variation = font.tables.fvar?.instances.find(({ name }) =>
    Object.values(name).includes(style ?? "Regular"),
  )?.coordinates;
  return {
    font,
    label:
      label ||
      font.getEnglishName("fullName") ||
      font.getEnglishName("fontFamily") ||
      "Font",
    family,
    ...(variation ? { variation } : {}),
    dispose: () => document.fonts.delete(face),
  };
}

type FontQuery = () => Promise<InstalledFont[]>;
const query = () =>
  (window as Window & { queryLocalFonts?: FontQuery }).queryLocalFonts;

export const canListFonts = () => !!query();

/** Needs a click: the browser asks for permission the first time. */
export async function listFonts() {
  const fonts = await query()!.call(window);
  return fonts.sort((a, b) => a.fullName.localeCompare(b.fullName));
}
