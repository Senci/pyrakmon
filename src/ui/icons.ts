// Individual Lucide icons from Iconify @iconify-json/lucide 1.2.168. See LUCIDE-LICENSE.md.
import { editingIcons } from "./editing-icons";

export type Shape = readonly [
  "g" | "path" | "rect" | "circle" | "line" | "polyline" | "ellipse",
  Readonly<Record<string, string>>,
  ...Shape[],
];

export const icons = {
  ...editingIcons,
  "flip-horizontal-2": [
    ["path", { d: "m3 7l5 5l-5 5zm18 0l-5 5l5 5zm-9 13v2m0-8v2m0-8v2m0-8v2" }],
  ],
  "flip-vertical-2": [
    [
      "path",
      { d: "m17 3l-5 5l-5-5zm0 18l-5-5l-5 5zM4 12H2m8 0H8m8 0h-2m8 0h-2" },
    ],
  ],
  "rotate-cw": [
    ["path", { d: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" }],
    ["path", { d: "M21 3v5h-5" }],
  ],
  "link-2": [
    ["path", { d: "M9 17H7A5 5 0 0 1 7 7h2m6 0h2a5 5 0 1 1 0 10h-2m-7-5h8" }],
  ],
  "trash-2": [
    [
      "path",
      {
        d: "M10 11v6m4-6v6m5-11v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
      },
    ],
  ],
  "align-start-vertical": [
    ["rect", { width: "9", height: "6", x: "6", y: "14", rx: "2" }],
    ["rect", { width: "16", height: "6", x: "6", y: "4", rx: "2" }],
    ["path", { d: "M2 2v20" }],
  ],
  "align-center-vertical": [
    [
      "path",
      {
        d: "M12 2v20M8 10H4a2 2 0 0 1-2-2V6c0-1.1.9-2 2-2h4m8 6h4a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-4M8 20H7a2 2 0 0 1-2-2v-2c0-1.1.9-2 2-2h1m8 0h1a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-1",
      },
    ],
  ],
  "align-end-vertical": [
    ["rect", { width: "16", height: "6", x: "2", y: "4", rx: "2" }],
    ["rect", { width: "9", height: "6", x: "9", y: "14", rx: "2" }],
    ["path", { d: "M22 22V2" }],
  ],
  "align-start-horizontal": [
    ["rect", { width: "6", height: "16", x: "4", y: "6", rx: "2" }],
    ["rect", { width: "6", height: "9", x: "14", y: "6", rx: "2" }],
    ["path", { d: "M22 2H2" }],
  ],
  "align-center-horizontal": [
    [
      "path",
      {
        d: "M2 12h20m-12 4v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4m6-8V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v4m16 8v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-1m0-8V7c0-1.1.9-2 2-2h2a2 2 0 0 1 2 2v1",
      },
    ],
  ],
  "align-end-horizontal": [
    ["rect", { width: "6", height: "16", x: "4", y: "2", rx: "2" }],
    ["rect", { width: "6", height: "9", x: "14", y: "9", rx: "2" }],
    ["path", { d: "M22 22H2" }],
  ],
  "align-horizontal-space-between": [
    ["rect", { width: "6", height: "14", x: "3", y: "5", rx: "2" }],
    ["rect", { width: "6", height: "10", x: "15", y: "7", rx: "2" }],
    ["path", { d: "M3 2v20M21 2v20" }],
  ],
  "align-vertical-space-between": [
    ["rect", { width: "14", height: "6", x: "5", y: "15", rx: "2" }],
    ["rect", { width: "10", height: "6", x: "7", y: "3", rx: "2" }],
    ["path", { d: "M2 21h20M2 3h20" }],
  ],
  save: [
    [
      "path",
      {
        d: "M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
      },
    ],
    [
      "path",
      { d: "M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7M7 3v4a1 1 0 0 0 1 1h7" },
    ],
  ],
  "repeat-2": [
    ["path", { d: "m2 9l3-3l3 3" }],
    ["path", { d: "M13 18H7a2 2 0 0 1-2-2V6m17 9l-3 3l-3-3" }],
    ["path", { d: "M11 6h6a2 2 0 0 1 2 2v10" }],
  ],
  "ruler-dimension-line": [
    ["path", { d: "M10 15v-3m4 3v-3m4 3v-3M2 8V4m20 2H2m20 2V4M6 15v-3" }],
    ["rect", { width: "20", height: "8", x: "2", y: "12", rx: "2" }],
  ],
  magnet: [
    [
      "path",
      {
        d: "m12 15l4 4M2.352 10.648a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l6.029-6.029a1 1 0 1 1 3 3l-6.029 6.029a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l6.365-6.367A1 1 0 0 0 8.716 4.282zM5 8l4 4",
      },
    ],
  ],
  "mouse-pointer-2": [
    [
      "path",
      {
        d: "M13.97 15.76a3 3 0 0 1 1.8-1.8l5.71-2.08a1 1 0 0 0-.1-1.8l-17-7a1 1 0 0 0-1.3 1.3l7 17a1 1 0 0 0 1.86-.04z",
      },
    ],
  ],
  "pen-tool": [
    [
      "path",
      {
        d: "m18 13l-.654-4.736a4 4 0 0 0-2.756-3.266l-9.163-2.9a2 2 0 0 0-2.017.493l-.82.819a2 2 0 0 0-.492 2.017l2.9 9.163a4 4 0 0 0 3.266 2.756L13 18",
      },
    ],
    [
      "path",
      {
        d: "M18.648 12.352a1.205 1.205 0 0 1 1.704 0l1.296 1.296a1.205 1.205 0 0 1 0 1.704l-6.296 6.296a1.205 1.205 0 0 1-1.704 0l-1.296-1.296a1.205 1.205 0 0 1 0-1.704zM3 3l6.586 6.586",
      },
    ],
    ["circle", { cx: "11", cy: "11", r: "2" }],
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
  "redo-2": [
    ["path", { d: "M15 14l5-5-5-5" }],
    ["path", { d: "M20 9H9.5a5.5 5.5 0 0 0 0 11H13" }],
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
