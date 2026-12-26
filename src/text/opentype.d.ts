/** The small part of opentype.js that Pyrakmon uses. */
declare module "opentype.js" {
  export interface PathCommand {
    readonly type: "M" | "L" | "C" | "Q" | "Z";
    readonly x?: number;
    readonly y?: number;
    readonly x1?: number;
    readonly y1?: number;
    readonly x2?: number;
    readonly y2?: number;
  }
  export interface Glyph {
    readonly index: number;
    getPath(
      x: number,
      y: number,
      fontSize: number,
      options?: { variation?: Readonly<Record<string, number>> },
      font?: Font,
    ): { readonly commands: readonly PathCommand[] };
  }
  export interface FontVariations {
    readonly instances: readonly {
      readonly name: Readonly<Record<string, string>>;
      readonly coordinates: Readonly<Record<string, number>>;
    }[];
  }
  export interface Font {
    readonly unitsPerEm: number;
    readonly names: unknown;
    readonly tables: {
      readonly os2?: { readonly sCapHeight?: number };
      readonly fvar?: FontVariations;
    };
    charToGlyph(character: string): Glyph;
    getEnglishName(name: string): string | undefined;
  }
  export function parse(buffer: ArrayBuffer): Font;
}
