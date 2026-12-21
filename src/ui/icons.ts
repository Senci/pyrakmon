// Individual Lucide icons from Iconify @iconify-json/lucide 1.2.168. See LUCIDE-LICENSE.md.
import { editingIcons } from "./editing-icons";

export type Shape = readonly [
  "g" | "path" | "rect" | "circle" | "line" | "polyline" | "ellipse",
  Readonly<Record<string, string>>,
  ...Shape[],
];

export const icons = {
  ...editingIcons,
  "mouse-pointer-2": [
    [
      "path",
      {
        d: "M13.97 15.76a3 3 0 0 1 1.8-1.8l5.71-2.08a1 1 0 0 0-.1-1.8l-17-7a1 1 0 0 0-1.3 1.3l7 17a1 1 0 0 0 1.86-.04z",
      },
    ],
  ],
  spline: [
    [
      "circle",
      {
        cx: "19",
        cy: "5",
        r: "2",
      },
    ],
    [
      "circle",
      {
        cx: "5",
        cy: "19",
        r: "2",
      },
    ],
    [
      "path",
      {
        d: "M5 17A12 12 0 0 1 17 5",
      },
    ],
  ],
  hand: [
    [
      "path",
      {
        d: "M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2m0 4V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2m0 4.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8",
      },
    ],
    [
      "path",
      {
        d: "M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15",
      },
    ],
  ],
  square: [
    [
      "rect",
      {
        width: "18",
        height: "18",
        x: "3",
        y: "3",
        rx: "2",
      },
    ],
  ],
  circle: [
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "10",
      },
    ],
  ],
  "undo-2": [
    [
      "path",
      {
        d: "M9 14L4 9l5-5",
      },
    ],
    [
      "path",
      {
        d: "M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11",
      },
    ],
  ],
  copy: [
    [
      "rect",
      {
        width: "14",
        height: "14",
        x: "8",
        y: "8",
        rx: "2",
        ry: "2",
      },
    ],
    [
      "path",
      {
        d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",
      },
    ],
  ],
  images: [
    [
      "path",
      {
        d: "m22 11l-1.296-1.296a2.4 2.4 0 0 0-3.408 0L11 16",
      },
    ],
    [
      "path",
      {
        d: "M4 8a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2",
      },
    ],
    [
      "circle",
      {
        cx: "13",
        cy: "7",
        r: "1",
        fill: "currentColor",
      },
    ],
    [
      "rect",
      {
        width: "14",
        height: "14",
        x: "8",
        y: "2",
        rx: "2",
      },
    ],
  ],
  "folder-open": [
    [
      "path",
      {
        d: "m6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
      },
    ],
  ],
  "scan-line": [
    [
      "path",
      {
        d: "M3 7V5a2 2 0 0 1 2-2h2m10 0h2a2 2 0 0 1 2 2v2m0 10v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2m4-5h10",
      },
    ],
  ],
  crosshair: [
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "10",
      },
    ],
    [
      "path",
      {
        d: "M22 12h-4M6 12H2m10-6V2m0 20v-4",
      },
    ],
  ],
  download: [
    [
      "path",
      {
        d: "M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
      },
    ],
    [
      "path",
      {
        d: "m7 10l5 5l5-5",
      },
    ],
  ],
  settings: [
    [
      "path",
      {
        d: "M9.671 4.136a2.34 2.34 0 0 1 4.659 0a2.34 2.34 0 0 0 3.319 1.915a2.34 2.34 0 0 1 2.33 4.033a2.34 2.34 0 0 0 0 3.831a2.34 2.34 0 0 1-2.33 4.033a2.34 2.34 0 0 0-3.319 1.915a2.34 2.34 0 0 1-4.659 0a2.34 2.34 0 0 0-3.32-1.915a2.34 2.34 0 0 1-2.33-4.033a2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915",
      },
    ],
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "3",
      },
    ],
  ],
  "circle-question-mark": [
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "10",
      },
    ],
    [
      "path",
      {
        d: "M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5m0 4h.01",
      },
    ],
  ],
  layers: [
    [
      "path",
      {
        d: "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",
      },
    ],
    [
      "path",
      {
        d: "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12",
      },
    ],
    [
      "path",
      {
        d: "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17",
      },
    ],
  ],
  "sliders-horizontal": [
    [
      "path",
      {
        d: "M10 5H3m9 14H3M14 3v4m2 10v4m5-9h-9m9 7h-5m5-14h-7m-6 5v4m0-2H3",
      },
    ],
  ],
  "chevron-left": [
    [
      "path",
      {
        d: "m15 18l-6-6l6-6",
      },
    ],
  ],
  "chevron-right": [
    [
      "path",
      {
        d: "m9 18l6-6l-6-6",
      },
    ],
  ],
  x: [
    [
      "path",
      {
        d: "M18 6L6 18M6 6l12 12",
      },
    ],
  ],
  "grid-2x2": [
    [
      "path",
      {
        d: "M12 3v18m-9-9h18",
      },
    ],
    [
      "rect",
      {
        width: "18",
        height: "18",
        x: "3",
        y: "3",
        rx: "2",
      },
    ],
  ],
  "rotate-ccw": [
    [
      "path",
      {
        d: "M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8",
      },
    ],
    [
      "path",
      {
        d: "M3 3v5h5",
      },
    ],
  ],
  minus: [
    [
      "path",
      {
        d: "M5 12h14",
      },
    ],
  ],
  plus: [
    [
      "path",
      {
        d: "M5 12h14m-7-7v14",
      },
    ],
  ],
  maximize: [
    [
      "path",
      {
        d: "M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3",
      },
    ],
  ],
  pencil: [
    [
      "path",
      {
        d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4",
      },
    ],
  ],
} as const satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof icons;
