import {
  PALETTE_AREA,
  SIDEBAR_NAV_AREA,
  ROUTES_AREA,
  host,
} from "@hermes/plugin-sdk";
import { createElement, useEffect, useRef } from "react";
// CORE START
const NS = "http://www.w3.org/2000/svg";
const SAMPLE = `<svg xmlns="${NS}" width="120mm" height="70mm" viewBox="0 0 120 70" fill="none" stroke="#d45c3d" stroke-width="0.35">
  <rect id="outer-profile" x="12" y="10" width="96" height="50" rx="5"/>
  <circle id="left-hole" cx="23" cy="21" r="3"/>
  <circle id="right-hole" cx="97" cy="21" r="3"/>
  <path id="engraving" d="M43 40 L60 28 L77 40 M50 45 L60 38 L70 45" stroke="#287cbd"/>
</svg>`;
const geometry = new Map(
  Object.entries({
    svg: "width height viewBox preserveAspectRatio version",
    g: "",
    rect: "x y width height rx ry",
    circle: "cx cy r",
    ellipse: "cx cy rx ry",
    line: "x1 y1 x2 y2",
    polyline: "points",
    polygon: "points",
    path: "d",
    title: "",
    desc: "",
  }),
);
// Gradients live in one <defs> directly under the root, without links between them.
const gradientCommon = "id gradientUnits gradientTransform spreadMethod";
const definitions = new Map(
  Object.entries({
    defs: "",
    linearGradient: gradientCommon + " x1 y1 x2 y2",
    radialGradient: gradientCommon + " cx cy r fx fy fr",
    stop: "offset stop-color stop-opacity",
  }),
);
const paintReference = /^url\(#([\w.:-]+)\)$/;
const common =
  "id fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity display transform vector-effect".split(
    " ",
  );
function allowed(tag, key) {
  if (definitions.has(tag))
    return definitions.get(tag).split(" ").includes(key);
  return common.includes(key) || geometry.get(tag).split(" ").includes(key);
}
function checkValue(key, value) {
  if (
    (key === "stroke" || key === "fill" || key === "stop-color") &&
    !/^(?:[a-z]+|#[\da-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d.,%+\-/\s]+\))$/i.test(
      value.trim(),
    )
  )
    throw Error("Only solid colors or none are supported for " + key + ".");
  if (key === "display" && !/^(?:none|inline)$/.test(value.trim()))
    throw Error("Only display none or inline is supported.");
  if (/[\\<>]/.test(value) || /url\s*\(/i.test(value))
    throw Error("Unsupported value for " + key + ".");
}
function parseSVG(text) {
  return parseAllowedSVG(text);
}
const svgTextLimit = 1500000;
function parseAllowedSVG(text, projectAttribute) {
  if (text.length > svgTextLimit || /<!DOCTYPE|<!ENTITY/i.test(text))
    throw Error("SVG is too large or contains a document type.");
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = doc.documentElement;
  if (
    svg.namespaceURI !== NS ||
    svg.localName !== "svg" ||
    doc.querySelector("parsererror")
  )
    throw Error("Not a valid SVG document.");
  if (
    projectAttribute &&
    [...doc.childNodes].some((node) => node.nodeType === 7)
  )
    throw Error("Unsupported SVG processing instruction.");
  function walk(node, depth) {
    const definition = definitions.has(node.localName);
    const home = { defs: "svg", stop: "linearGradient radialGradient" };
    if (
      depth > 32 ||
      node.namespaceURI !== NS ||
      !(definition || geometry.has(node.localName)) ||
      (definition &&
        !(home[node.localName] ?? "defs")
          .split(" ")
          .includes(node.parentElement?.localName)) ||
      (depth && node.localName === "svg")
    )
      throw Error("Unsupported SVG element: " + node.localName);
    for (const attr of node.attributes) {
      if (node === svg && attr.name === "xmlns" && attr.value === NS) continue;
      if (!attr.namespaceURI && projectAttribute?.(node, attr)) continue;
      if (attr.namespaceURI || !allowed(node.localName, attr.name))
        throw Error("Unsupported SVG attribute: " + attr.name);
      const reference =
        (attr.name === "fill" || attr.name === "stroke") &&
        attr.value.match(paintReference);
      if (reference) {
        if (
          !/^(?:linear|radial)Gradient$/.test(
            doc.getElementById(reference[1])?.localName,
          )
        )
          throw Error("Missing gradient: " + reference[1]);
      } else checkValue(attr.name, attr.value);
    }
    for (const child of node.childNodes) {
      if (child.nodeType === 1) {
        if (
          !["svg", "g"].includes(node.localName) &&
          !["title", "desc"].includes(child.localName) &&
          !(definition && definitions.has(child.localName))
        )
          throw Error("Unsupported nested SVG shape.");
        walk(child, depth + 1);
      } else if (
        child.nodeType !== 8 &&
        !(
          child.nodeType === 3 &&
          (!child.textContent.trim() ||
            ["title", "desc"].includes(node.localName))
        )
      )
        throw Error("Unsupported SVG content.");
    }
  }
  walk(svg, 0);
  if (svg.querySelectorAll(":not(defs, defs *)").length > 1500)
    throw Error("This editor supports up to 1,500 elements.");
  if (svg.querySelectorAll("defs *").length > 5000)
    throw Error("This editor supports up to 5,000 gradients and stops.");
  return svg;
}
const nodeAt = (root, path) => path.reduce((n, i) => n?.children[i], root);
function editSVG(root, path, key, value) {
  const next = root.cloneNode(true),
    node = nodeAt(next, path);
  if (!node || !allowed(node.localName, key))
    throw Error("Property is not editable.");
  if (!value.trim()) node.removeAttribute(key);
  else {
    checkValue(key, value);
    node.setAttribute(key, value);
  }
  return next;
}
const serializeSVG = (root) => new XMLSerializer().serializeToString(root);
const VS_CSS =
  '.vector-studio{--vs-ink:#e7eeed;--vs-muted:#a0acab;--vs-accent:#a3f4dc;--vs-line:#aabfbb29;--vs-canvas:#14191c;--vs-glass:#0a0d10e6;height:100%;min-height:290px;overflow:hidden;color:var(--vs-ink);color-scheme:dark;font:13px/1.45 system-ui,sans-serif;container-type:inline-size}\n.vector-studio *{box-sizing:border-box}.vector-studio [hidden]{display:none!important}.vector-studio .vs-shell{position:relative;isolation:isolate;width:100%;height:100%;min-height:290px;background:var(--vs-canvas);overflow:hidden}.vector-studio .vs-stage{position:absolute;inset:0;outline:0;touch-action:none;overflow:hidden;background-image:radial-gradient(#a7bbb333 1px,transparent 1px);background-size:22px 22px;user-select:none}.vector-studio .vs-stage[data-tool=hand],.vector-studio .vs-stage[data-space=true]{cursor:grab}.vector-studio .vs-stage[data-drag=true]{cursor:grabbing}.vector-studio .vs-stage[data-tool=rect],.vector-studio .vs-stage[data-tool=circle]{cursor:crosshair}.vector-studio .vs-paper{position:absolute;transform:translate(-50%,-50%);border:1px solid #a7bbb34a;background:#192222cc;box-shadow:0 12px 45px #0005}.vector-studio .vs-graphic{display:block;position:absolute;inset:0;overflow:visible}.vector-studio .vs-stage[data-tool=select]:not([data-space=true]) [data-vs-path]{cursor:move}.vector-studio .vs-selected{filter:drop-shadow(0 0 2px var(--vs-accent))}.vector-studio .vs-ghost{opacity:.52;pointer-events:none;filter:drop-shadow(0 0 1px var(--vs-accent))}.vector-studio .vs-sketch{fill:#a3f4dc22;stroke:#a3f4dc;stroke-width:1;vector-effect:non-scaling-stroke;pointer-events:none}\n.vector-studio .vs-glass{background:var(--vs-glass);backdrop-filter:blur(15px);border:1px solid var(--vs-line);border-radius:11px;box-shadow:0 5px 20px #0004}.vector-studio .vs-header{position:absolute;z-index:3;top:11px;left:11px;right:11px;display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:start;pointer-events:none}.vector-studio .vs-header>*{pointer-events:auto}.vector-studio .vs-brand{min-width:0;max-width:180px;display:flex;align-items:center;gap:9px;padding:6px 10px}.vector-studio .vs-brand>svg{width:24px;height:24px;flex:none;color:var(--vs-accent);fill:none;stroke:currentColor;stroke-width:1.55}.vector-studio .vs-title{min-width:0}.vector-studio .vs-title strong,.vector-studio .vs-title small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vector-studio .vs-title strong{font-weight:650;letter-spacing:.015em}.vector-studio .vs-title small{font:10px/1.45 ui-monospace,monospace;color:var(--vs-muted)}.vector-studio .vs-tools,.vector-studio .vs-files,.vector-studio .vs-zoom{display:flex;align-items:center;gap:2px;padding:4px}.vector-studio .vs-files{position:relative;justify-self:end}.vector-studio .vs-divider{height:20px;border-left:1px solid var(--vs-line);margin:0 3px}.vector-studio .vs-button{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:30px;min-height:30px;padding:5px;border:1px solid transparent;border-radius:6px;background:transparent;color:inherit;font:inherit;line-height:1.2;cursor:pointer}.vector-studio .vs-button svg{width:17px;height:17px;flex:none;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}.vector-studio .vs-button:hover:not(:disabled){background:#a3f4dc15}.vector-studio .vs-button[aria-pressed=true]{color:var(--vs-accent);background:#99efd51a;border-color:#99efd53d}.vector-studio :is(button,input,select):focus-visible{outline:2px solid var(--vs-accent);outline-offset:1px}.vector-studio .vs-button:disabled{opacity:.34;cursor:default}.vector-studio .vs-menu{position:absolute;right:0;top:46px;padding:5px;min-width:156px;z-index:5}.vector-studio .vs-menu button{display:flex;justify-content:flex-start;width:100%;white-space:nowrap}\n.vector-studio .vs-side{position:absolute;top:65px;bottom:57px;display:flex;flex-direction:column;overflow:hidden;z-index:1}.vector-studio .vs-left{left:11px;width:min(174px,24%)}.vector-studio .vs-right{right:11px;width:min(241px,29%)}.vector-studio .vs-sidehead{display:flex;justify-content:space-between;align-items:center;padding:5px 7px 5px 11px;border-bottom:1px solid var(--vs-line);flex:none}.vector-studio .vs-sidehead h2{margin:0;text-transform:uppercase;letter-spacing:.12em;font-size:10px;color:var(--vs-muted);font-weight:700}.vector-studio .vs-sidehead button{min-width:26px;min-height:26px}.vector-studio .vs-layers,.vector-studio .vs-inspector{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:6px;min-height:0}.vector-studio .vs-layer{width:100%;min-height:28px;justify-content:flex-start;font-size:11px;text-align:left}.vector-studio .vs-layer svg{width:13px;height:13px;color:var(--vs-muted)}.vector-studio .vs-layer span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vector-studio .vs-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding-bottom:7px}.vector-studio .vs-tabs button{font-size:11px}.vector-studio .vs-object-title{overflow-wrap:anywhere;padding:4px 3px 8px;font-size:14px;font-weight:650}.vector-studio .vs-settinggrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:0}.vector-studio .vs-field{display:grid;gap:3px;color:var(--vs-muted);font:10px/1.3 ui-monospace,monospace}.vector-studio .vs-wide{grid-column:1/-1}.vector-studio .vs-field :is(input,select){width:100%;min-width:0;min-height:28px;padding:4px 6px;border:1px solid var(--vs-line);border-radius:5px;background:#ffffff0b;color:var(--vs-ink);font:12px/1.3 ui-monospace,monospace}.vector-studio .vs-field option{color:var(--vs-ink);background:#161b1f}.vector-studio .vs-stroke{padding-bottom:9px;margin-bottom:8px;border-bottom:1px solid var(--vs-line)}.vector-studio .vs-stroke input[type=range]{width:100%;margin:7px 0 0;accent-color:var(--vs-accent)}.vector-studio .vs-actions{display:flex;gap:4px;margin:7px 0}.vector-studio .vs-actions button,.vector-studio form button{font-size:11px;border-color:var(--vs-line)}.vector-studio .vs-help{font-size:11px;color:var(--vs-muted);margin:5px 0 8px}.vector-studio .vs-primary{background:var(--vs-accent);color:#112321;flex:1}.vector-studio .vs-primary:hover:not(:disabled){background:#cbffef}\n.vector-studio .vs-statusbar{position:absolute;z-index:2;bottom:10px;left:11px;right:11px;min-height:34px;padding-left:9px;display:flex;align-items:center;gap:12px;white-space:nowrap;font-size:10px;color:var(--vs-muted)}.vector-studio .vs-message{color:var(--vs-ink);overflow:hidden;text-overflow:ellipsis}.vector-studio .vs-message[data-error=true]{color:#ffb5a0}.vector-studio .vs-dims,.vector-studio .vs-zoom-label{font-family:ui-monospace,monospace}.vector-studio .vs-hints{margin-inline-start:auto}.vector-studio .vs-zoom{margin-inline-start:auto;flex:none;gap:0;padding:2px}.vector-studio .vs-zoom button{min-width:24px;min-height:24px}.vector-studio .vs-zoom svg{width:14px;height:14px}\n@container (max-width:760px){.vector-studio .vs-hints{display:none}}@container (max-width:650px){.vector-studio .vs-header{grid-template-columns:auto 1fr;gap:6px}.vector-studio .vs-brand{display:none}.vector-studio .vs-tools{justify-self:start}.vector-studio .vs-files{justify-self:end}.vector-studio .vs-left{width:min(170px,42%)}.vector-studio .vs-right{width:min(222px,48%)}}@container (max-width:430px){.vector-studio .vs-header{left:5px;right:5px;top:6px}.vector-studio .vs-tools,.vector-studio .vs-files{gap:0;padding:2px}.vector-studio .vs-tools .vs-button,.vector-studio .vs-files .vs-button{min-width:24px;padding:3px}.vector-studio .vs-divider{margin:0 1px}.vector-studio .vs-side{top:48px}.vector-studio .vs-left{left:5px}.vector-studio .vs-right{right:5px}.vector-studio .vs-dims{display:none}}\n\n.vector-studio .vs-side { top:57px; bottom:45px; border-block-width:1px; border-radius:0; background:rgba(7,11,13,var(--vs-panel-alpha,.72)); backdrop-filter:blur(8px); box-shadow:none; }\n.vector-studio .vs-left { left:0; width:min(190px,24%); border-left:0; }\n.vector-studio .vs-right { right:0; width:min(262px,32%); border-right:0; }\n.vector-studio .vs-left .vs-layers { display:flex; flex-direction:column; align-items:stretch; }\n.vector-studio .vs-layers .vs-layer { flex:none; }\n.vector-studio .vs-statusbar { bottom:0; left:0; right:0; border-radius:0; border-inline:0; }\n.vector-studio .vs-tabs { grid-template-columns:repeat(3,minmax(0,1fr)); }\n.vector-studio .vs-tabs button { font-size:10px; gap:4px; padding-inline:2px; min-width:0; }\n.vector-studio .vs-tabs svg { width:13px; height:13px; }\n.vector-studio .vs-stage[data-grid=false] { background-image:none; }\n.vector-studio .vs-paper[data-artboard=false] { background:transparent; border-color:transparent; box-shadow:none; }\n.vector-studio .vs-dialog { width:min(430px,calc(100% - 32px)); max-height:80%; overflow:auto; margin:auto; padding:16px; border-radius:10px; border:1px solid var(--vs-line); background:#101719; color:var(--vs-ink); }\n.vector-studio .vs-dialog::backdrop { background:#050b0db3; }\n.vector-studio .vs-dialog-head { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:10px; }\n.vector-studio .vs-dialog h2 { font-size:16px; margin:0; }\n.vector-studio .vs-pref-grid { display:grid; }\n.vector-studio .vs-pref-row { display:flex; align-items:center; justify-content:space-between; gap:16px; min-height:40px; border-bottom:1px solid var(--vs-line); }\n.vector-studio .vs-pref-row input { accent-color:var(--vs-accent); }\n.vector-studio .vs-preflight { margin-bottom:12px; }\n.vector-studio .vs-checkrow { display:block; padding:8px 0; border-bottom:1px solid var(--vs-line); margin:0; }\n.vector-studio .vs-dialog > button { border-color:var(--vs-line); }\n@container (max-width:760px) {\n  .vector-studio .vs-brand { display:none; }\n  .vector-studio .vs-header { grid-template-columns:auto 1fr; }\n}\n@container (max-width:650px) {\n  .vector-studio .vs-left { width:min(190px,55%); }\n  .vector-studio .vs-right { width:min(262px,72%); }\n}\n@container (max-width:515px) {\n  .vector-studio .vs-side { top:82px; }\n  .vector-studio .vs-header { left:6px; right:6px; top:5px; gap:4px; grid-template-columns:1fr; }\n  .vector-studio .vs-tools { justify-self:start; }\n  .vector-studio .vs-files { justify-self:end; }\n  .vector-studio .vs-tools,.vector-studio .vs-files { padding:2px; }\n}\n\n.vector-studio .vs-shell { --vs-rail-top:57px; --vs-rail-clearance:45px; --vs-glass:#0a0d108c; }\n.vector-studio .vs-side { top:var(--vs-rail-top); bottom:auto; height:auto; max-height:calc(100% - var(--vs-rail-top) - var(--vs-rail-clearance)); background:rgba(7,11,13,var(--vs-panel-alpha,.56)); }\n.vector-studio .vs-side .vs-layers,.vector-studio .vs-side .vs-inspector { flex:0 1 auto; min-height:0; overflow:auto; }\n.vector-studio .vs-edge.vs-button { position:absolute; top:var(--vs-rail-top); z-index:2; width:36px; height:36px; min-width:36px; background:var(--vs-glass); border-color:var(--vs-line); backdrop-filter:blur(8px); }\n.vector-studio .vs-edge-left.vs-button { left:0; border-left:0; border-radius:0 8px 8px 0; }\n.vector-studio .vs-edge-right.vs-button { right:0; border-right:0; border-radius:8px 0 0 8px; }\n.vector-studio .vs-edge.vs-button:hover { background:#14201fb3; color:var(--vs-accent); }\n.vector-studio .vs-edge.vs-button:focus-visible { outline-offset:-3px; }\n.vector-studio .vs-menu { max-height:min(320px,40vh); overflow:auto; overscroll-behavior:contain; }\n.vector-studio .vs-dialog { background:#101719d9; backdrop-filter:blur(12px); }\n@container (max-width:515px) { .vector-studio .vs-shell { --vs-rail-top:82px; } .vector-studio .vs-side { top:var(--vs-rail-top); } }\n\n.vector-studio .vs-header { grid-template-columns:1fr auto 1fr; }\n.vector-studio .vs-tools { grid-column:2; justify-self:center; }\n.vector-studio .vs-files { grid-column:3; }\n.vector-studio .vs-document-name { flex:0 1 auto; min-width:0; max-width:32%; overflow:hidden; text-overflow:ellipsis; font-family:ui-monospace,monospace; color:var(--vs-ink); }\n.vector-studio .vs-help-window { position:absolute; inset:58px 12px auto auto; margin:0; width:min(440px,calc(100% - 24px)); max-height:calc(100% - 106px); z-index:6; }\n.vector-studio .vs-guide-tabs { display:flex; border-bottom:1px solid var(--vs-line); gap:4px; padding-bottom:7px; margin-bottom:9px; }\n.vector-studio .vs-workflow { padding:8px 0; border-bottom:1px solid var(--vs-line); }\n.vector-studio .vs-workflow:last-child { border-bottom:0; }\n.vector-studio .vs-workflow p { margin:4px 0 0; color:var(--vs-muted); }\n.vector-studio .vs-shortcut-list { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }\n.vector-studio .vs-keys-block h3 { margin:0 0 4px; font-size:11px; color:var(--vs-accent); }\n.vector-studio .vs-key-row { display:flex; justify-content:space-between; align-items:center; gap:5px; padding:3px 0; font-size:11px; }\n.vector-studio .vs-key-row kbd { color:var(--vs-ink); white-space:nowrap; padding:2px 4px; border:1px solid var(--vs-line); border-radius:4px; background:#ffffff0b; }\n@container (max-width:760px) {\n  .vector-studio .vs-header { grid-template-columns:auto 1fr; }\n  .vector-studio .vs-tools { grid-column:1; justify-self:start; }\n  .vector-studio .vs-files { grid-column:2; }\n}\n@container (max-width:515px) {\n  .vector-studio .vs-header { grid-template-columns:1fr; }\n  .vector-studio .vs-files { grid-column:1; }\n  .vector-studio .vs-help-window { inset-block-start:82px; max-height:calc(100% - 124px); }\n}\n@container (max-width:390px) {\n  .vector-studio .vs-shortcut-list { grid-template-columns:1fr; }\n  .vector-studio .vs-message { display:none; }\n}\n\n.vector-studio .vs-guide-drag { cursor:grab; touch-action:none; user-select:none; }\n.vector-studio .vs-guide-drag[data-dragging=true] { cursor:grabbing; }\n.vector-studio .vs-guide-drag h2 { flex:1; }\n.vector-studio .vs-guide-drag h2:focus-visible { outline:2px solid var(--vs-accent); outline-offset:3px; }\n.vector-studio .vs-guide-startup { display:flex; align-items:center; gap:7px; padding-top:9px; margin-top:5px; border-top:1px solid var(--vs-line); color:var(--vs-muted); font-size:12px; cursor:pointer; }\n.vector-studio .vs-guide-startup input { accent-color:var(--vs-accent); }\n\n.vector-studio .vs-edit-overlay { position:absolute; inset:0; width:100%; height:100%; overflow:hidden; pointer-events:none; }\n.vector-studio .vs-selection-box, .vector-studio .vs-selection-stem { fill:none; stroke:var(--vs-accent); stroke-width:1; pointer-events:none; }\n.vector-studio .vs-tangent { stroke:#86bfff; stroke-width:1; opacity:.9; pointer-events:none; }\n.vector-studio .vs-edit-overlay :is(.vs-anchor-handle,.vs-control-handle,.vs-resize-handle,.vs-rotate-handle) { pointer-events:all; fill:#162225; stroke:var(--vs-accent); stroke-width:1.5; }\n.vector-studio .vs-edit-overlay .vs-control-handle { fill:#1b3d58; stroke:#a5d6ff; cursor:crosshair; }\n.vector-studio .vs-edit-overlay .vs-anchor-handle { fill:#d6fff1; stroke:#254b47; cursor:move; }\n.vector-studio .vs-edit-overlay .vs-rotate-handle { cursor:grab; }\n.vector-studio .vs-edit-overlay .vs-resize-handle { cursor:nwse-resize; }\n.vector-studio .vs-resize-handle[data-ix="0.5"] { cursor:ns-resize; }\n.vector-studio .vs-resize-handle[data-iy="0.5"] { cursor:ew-resize; }\n.vector-studio .vs-resize-handle[data-ix="0"][data-iy="1"],.vector-studio .vs-resize-handle[data-ix="1"][data-iy="0"] { cursor:nesw-resize; }\n.vector-studio .vs-stage[data-space=true] .vs-edit-overlay [data-handle] { pointer-events:none; }\n\n.vector-studio .vs-doc-dialog .vs-settinggrid { margin-top:10px; align-items:end; }\n.vector-studio .vs-doc-dialog .vs-settinggrid button { border-color:var(--vs-line); }\n.vector-studio .vs-laser-workspace { width:min(940px,calc(100% - 24px)); max-height:calc(100% - 24px); }\n.vector-studio .vs-prep-layout { display:grid; grid-template-columns:minmax(210px,270px) minmax(0,1fr); gap:16px; }\n.vector-studio .vs-prep-side .vs-settinggrid { margin:9px 0; }\n.vector-studio .vs-prep-plot { min-width:0; }\n.vector-studio .vs-gcode-map { width:100%; height:clamp(155px,41vh,420px); display:block; border:1px solid var(--vs-line); background:#080f12; border-radius:7px; }\n.vector-studio .vs-plot-bed { fill:#20302d; stroke:#71958b; stroke-width:1; vector-effect:non-scaling-stroke; }\n.vector-studio .vs-plot-travel,.vector-studio .vs-plot-mark { fill:none; stroke-width:1.2; vector-effect:non-scaling-stroke; }\n.vector-studio .vs-plot-travel { stroke:#89959a; stroke-dasharray:3 3; }\n.vector-studio .vs-plot-mark { stroke:var(--vs-accent); }\n.vector-studio .vs-gcode-status { overflow-wrap:anywhere; margin:4px 0; }\n.vector-studio .vs-gcode-status[data-error=true] { color:#ffb5a0; }\n@container (max-width:660px) { .vector-studio .vs-prep-layout { grid-template-columns:1fr; gap:4px; } }\n\n.vector-studio .vs-params { display:grid; gap:4px; }\n.vector-studio .vs-param { padding:5px 5px 1px; border-bottom:1px solid var(--vs-line); min-width:0; }\n.vector-studio .vs-param-head { display:flex; align-items:center; justify-content:space-between; gap:6px; min-height:25px; font-size:11px; }\n.vector-studio .vs-param-value { display:flex; align-items:center; justify-content:flex-end; padding:0 4px; border:1px solid var(--vs-line); border-radius:5px; background:#ffffff0b; flex:none; }\n.vector-studio .vs-param-exact { appearance:textfield; width:45px; text-align:right; padding:2px; min-height:23px; border:0; background:transparent; color:var(--vs-ink); font:11px/1.35 ui-monospace,monospace; }\n.vector-studio .vs-param-exact::-webkit-inner-spin-button,.vector-studio .vs-param-exact::-webkit-outer-spin-button { appearance:none; margin:0; }\n.vector-studio .vs-param-unit { color:var(--vs-muted); font:10px/1 ui-monospace,monospace; }\n.vector-studio .vs-param-slider { appearance:none; display:block; width:100%; height:24px; padding:0; margin:0; background:transparent; cursor:ew-resize; border-radius:4px; }\n.vector-studio .vs-param-slider::-webkit-slider-runnable-track { height:4px; border-radius:3px; background:linear-gradient(to right,#ffffff24 var(--vs-range-lo,0%),var(--vs-accent) var(--vs-range-lo,0%) var(--vs-range-hi,0%),#ffffff24 var(--vs-range-hi,0%)); }\n.vector-studio .vs-param-slider::-webkit-slider-thumb { appearance:none; width:13px; height:13px; border-radius:100%; background:var(--vs-accent); border:2px solid #15211e; margin-top:-4.5px; }\n.vector-studio .vs-param-slider::-moz-range-track { height:4px; border-radius:3px; background:linear-gradient(to right,#ffffff24 var(--vs-range-lo,0%),var(--vs-accent) var(--vs-range-lo,0%) var(--vs-range-hi,0%),#ffffff24 var(--vs-range-hi,0%)); }\n.vector-studio .vs-param-slider::-moz-range-thumb { width:10px; height:10px; border-radius:100%; background:var(--vs-accent); border:2px solid #15211e; }\n.vector-studio .vs-param-segment { display:flex; gap:3px; margin:8px 0; padding:3px; border:1px solid var(--vs-line); border-radius:7px; min-width:0; }\n.vector-studio .vs-param-segment legend { margin:0 3px; padding:0 3px; font-size:10px; color:var(--vs-muted); }\n.vector-studio .vs-param-segment label { flex:1; position:relative; cursor:pointer; }\n.vector-studio .vs-param-segment input { position:absolute; opacity:0; width:100%; height:100%; margin:0; cursor:pointer; }\n.vector-studio .vs-param-segment span { display:block; padding:5px; border:1px solid transparent; text-align:center; font-size:11px; border-radius:5px; }\n.vector-studio .vs-param-segment input:checked+span { color:var(--vs-accent); border-color:#99efd53d; background:#99efd51a; }\n.vector-studio .vs-param-segment input:focus-visible+span { outline:2px solid var(--vs-accent); }\n.vector-studio .vs-param-advanced { margin:6px 0; border-top:1px solid var(--vs-line); }\n.vector-studio .vs-param-advanced summary { padding:6px 3px; color:var(--vs-muted); cursor:pointer; min-height:24px; }\n.vector-studio .vs-param-advanced summary:focus-visible { outline:2px solid var(--vs-accent); }\n.vector-studio .vs-param-summary { color:var(--vs-muted); margin:4px 3px; font-size:10px; }\n.vector-studio .vs-param-presets { margin:2px 0 4px; }\n.vector-studio .vs-param-actions { margin-top:5px; }\n';
const unitsPx = {
  px: 1,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
  pt: 96 / 72,
  pc: 16,
};
const documentPresets = {
  Print: [
    ["a6", "A6", 105, 148, "mm"],
    ["a5", "A5", 148, 210, "mm"],
    ["a4", "A4", 210, 297, "mm"],
    ["a3", "A3", 297, 420, "mm"],
    ["a2", "A2", 420, 594, "mm"],
    ["letter", "US Letter", 8.5, 11, "in"],
    ["legal", "US Legal", 8.5, 14, "in"],
    ["tabloid", "Tabloid", 11, 17, "in"],
  ],
  "Press ready · size only": [
    ["press-a4", "A4", 210, 297, "mm"],
    ["press-a3", "A3", 297, 420, "mm"],
    ["card", "Business card", 85, 55, "mm"],
  ],
  Photo: [
    ["4x6", "4 × 6 in", 4, 6, "in"],
    ["5x7", "5 × 7 in", 5, 7, "in"],
    ["8x10", "8 × 10 in", 8, 10, "in"],
  ],
  "Web & screen": [
    ["hd", "HD", 1280, 720, "px"],
    ["fhd", "Full HD", 1920, 1080, "px"],
    ["qhd", "QHD", 2560, 1440, "px"],
    ["uhd", "4K UHD", 3840, 2160, "px"],
  ],
  Devices: [
    ["phone", "Phone portrait", 390, 844, "px"],
    ["tablet", "Tablet portrait", 768, 1024, "px"],
  ],
  Architectural: [
    ["a1", "A1", 594, 841, "mm"],
    ["a0", "A0", 841, 1189, "mm"],
    ["arch-d", "ARCH D", 24, 36, "in"],
    ["arch-e", "ARCH E", 36, 48, "in"],
  ],
  "Laser Cutters": [
    ["falcon", "Creality CR-Laser Falcon · 400 × 415 mm", 400, 415, "mm"],
    ["300x200", "Generic · 300 × 200 mm", 300, 200, "mm"],
    ["400x400", "Generic · 400 × 400 mm", 400, 400, "mm"],
    ["600x400", "Generic · 600 × 400 mm", 600, 400, "mm"],
    ["900x600", "Generic · 900 × 600 mm", 900, 600, "mm"],
    ["1200x900", "Generic · 1200 × 900 mm", 1200, 900, "mm"],
  ],
};
const namedSizes = new Map(
  Object.values(documentPresets)
    .flat()
    .map((r) => [r[0], r]),
);
function svgLength(raw) {
  const m = (raw || "")
    .trim()
    .match(/^(\d+\.?\d*|\.\d+)\s*(mm|cm|in|px|pt|pc)?$/i);
  return m && Number.isFinite(Number(m[1])) && Number(m[1]) > 0
    ? { value: Number(m[1]), unit: (m[2] || "px").toLowerCase() }
    : null;
}
function validSize(w, h, unit) {
  if (
    !Object.hasOwn(unitsPx, unit) ||
    ![w, h].every((n) => Number.isFinite(n) && n >= 0.01 && n <= 100000)
  )
    throw Error("Enter width and height between 0.01 and 100,000.");
}
function resizeDocument(svg, w, h, unit) {
  validSize(w, h, unit);
  const [x, y, vw, vh] = artBox(svg),
    ow = svgLength(svg.getAttribute("width")),
    oh = svgLength(svg.getAttribute("height"));
  const pxW = ow ? ow.value * unitsPx[ow.unit] : vw,
    pxH = oh ? oh.value * unitsPx[oh.unit] : vh;
  const out = svg.cloneNode(true);
  out.setAttribute("width", w + unit);
  out.setAttribute("height", h + unit);
  out.setAttribute(
    "viewBox",
    [x, y, (w * unitsPx[unit] * vw) / pxW, (h * unitsPx[unit] * vh) / pxH]
      .map(rounded)
      .join(" "),
  );
  return out;
}
function blankDocument(w, h, unit) {
  validSize(w, h, unit);
  return parseSVG(
    `<svg xmlns="${NS}" width="${w}${unit}" height="${h}${unit}" viewBox="0 0 ${w} ${h}"/>`,
  );
}
// Deliberately bounded, read-only GRBL-style XY preview. Never sends commands.
function parseGcode(text) {
  if (text.length > 2000000) throw Error("G-code preview is limited to 2 MB.");
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const segments = [];
  let x = 0,
    y = 0,
    mode = 0,
    mm = 1,
    absolute = true,
    laser = false,
    power = 0,
    ended = false,
    problem = null;
  let minX = 0,
    maxX = 0,
    minY = 0,
    maxY = 0,
    hasUnits = false,
    hasDistance = false;
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i]
      .replace(/\([^()]*\)/g, "")
      .split(";", 1)[0]
      .replace(/\s/g, "")
      .toUpperCase();
    if (!line || line === "%") continue;
    if (ended) {
      problem = { line: i + 1, message: "More commands after program end." };
      break;
    }
    try {
      const re = /([A-Z])([+-]?(?:\d*\.\d+|\d+\.?))/gy;
      const vals = {},
        g = [],
        m = [];
      for (let j = 0; j < line.length;) {
        re.lastIndex = j;
        const word = re.exec(line);
        if (!word) throw Error("Unrecognized syntax.");
        j = re.lastIndex;
        const [, k, v] = word,
          n = Number(v);
        if (!Number.isFinite(n) || Math.abs(n) > 1e8)
          throw Error("Number outside preview range.");
        if (k === "G") g.push(n);
        else if (k === "M") m.push(n);
        else {
          if (!"NXYFSP".includes(k) || Object.hasOwn(vals, k))
            throw Error("Unsupported or duplicate " + k + " word.");
          vals[k] = n;
        }
      }
      const modal = new Set();
      let dwell = false;
      function group(k) {
        if (modal.has(k)) throw Error("Conflicting modal commands.");
        modal.add(k);
      }
      for (const k of g) {
        if (k === 0 || k === 1) {
          group("motion");
          mode = k;
        } else if (k === 20 || k === 21) {
          group("units");
          mm = k === 20 ? 25.4 : 1;
          hasUnits = true;
        } else if (k === 90 || k === 91) {
          group("distance");
          absolute = k === 90;
          hasDistance = true;
        } else if (k === 17 || k === 94) continue;
        else if (k === 4) {
          group("motion");
          dwell = true;
        } else throw Error(`G${k} is outside this linear XY preview.`);
      }
      for (const k of m) {
        if (k === 3 || k === 4 || k === 5) {
          group("laser");
          laser = k !== 5;
        } else if (k === 2 || k === 30) {
          group("end");
          ended = true;
        } else if (k !== 7 && k !== 8 && k !== 9)
          throw Error(`M${k} is outside this preview.`);
      }
      if (vals.S !== undefined) {
        if (vals.S < 0) throw Error("Negative S value.");
        power = vals.S;
      }
      if (vals.X === undefined && vals.Y === undefined) {
        if (power > 0 && laser && dwell)
          throw Error("Powered dwell is not simulated.");
        continue;
      }
      if (dwell || ended || vals.P !== undefined)
        throw Error("Cannot interpret XY on this block.");
      const a = vals.X === undefined ? x : vals.X * mm + (absolute ? 0 : x),
        b = vals.Y === undefined ? y : vals.Y * mm + (absolute ? 0 : y);
      if (segments.length >= 30000)
        throw Error("Reached the 30,000-move preview limit.");
      if (a !== x || b !== y) {
        segments.push({
          x0: x,
          y0: y,
          x: a,
          y: b,
          mark: mode === 1 && laser && power > 0,
        });
        minX = Math.min(minX, a);
        minY = Math.min(minY, b);
        maxX = Math.max(maxX, a);
        maxY = Math.max(maxY, b);
      }
      x = a;
      y = b;
    } catch (error) {
      problem = { line: i + 1, message: error.message };
      break;
    }
  }
  return {
    segments,
    bounds: { minX, minY, maxX, maxY },
    problem,
    hasUnits,
    hasDistance,
  };
}

const pathArity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
function parseCurve(d, limit = 600) {
  const out = [],
    number = /[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?/iy;
  let i = 0,
    cmd = "",
    x = 0,
    y = 0,
    mx = 0,
    my = 0,
    previous = "";
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  function read(flag) {
    skip();
    if (flag) {
      const c = d[i++];
      if (c === "0" || c === "1") return Number(c);
      throw Error("Invalid arc flag.");
    }
    number.lastIndex = i;
    const m = number.exec(d);
    if (!m || !Number.isFinite(Number(m[0])))
      throw Error("Invalid path coordinate.");
    i = number.lastIndex;
    return Number(m[0]);
  }
  while (true) {
    skip();
    if (i === d.length) break;
    if (/[a-z]/i.test(d[i])) cmd = d[i++];
    const k = cmd.toUpperCase(),
      rel = k !== cmd;
    if (!out.length && k !== "M")
      throw Error("The path must start with a move.");
    if (k === "Z") {
      out.push({ k: "Z", v: [] });
      x = mx;
      y = my;
      previous = k;
      cmd = "";
      continue;
    }
    if (!Object.hasOwn(pathArity, k)) throw Error("Unsupported path command.");
    const v = Array.from({ length: pathArity[k] }, (_, j) =>
      read(k === "A" && (j === 3 || j === 4)),
    );
    let k2 = k,
      p = v;
    if (k === "A") {
      if (v[0] < 0 || v[1] < 0) throw Error("Invalid arc radius.");
      if (rel) {
        v[5] += x;
        v[6] += y;
      }
    } else if (k === "H") {
      k2 = "L";
      p = [v[0] + (rel ? x : 0), y];
    } else if (k === "V") {
      k2 = "L";
      p = [x, v[0] + (rel ? y : 0)];
    } else {
      if (rel)
        for (let j = 0; j < v.length; j += 2) {
          v[j] += x;
          v[j + 1] += y;
        }
      if (k === "S") {
        const last = out.at(-1)?.v;
        k2 = "C";
        p = (
          previous === "C" || previous === "S"
            ? [2 * x - last[2], 2 * y - last[3]]
            : [x, y]
        ).concat(v);
      }
      if (k === "T") {
        const last = out.at(-1)?.v;
        k2 = "Q";
        p = (
          previous === "Q" || previous === "T"
            ? [2 * x - last[0], 2 * y - last[1]]
            : [x, y]
        ).concat(v);
      }
    }
    if (p.some((value) => !Number.isFinite(value)))
      throw Error("This path has coordinates too large to edit.");
    [x, y] = p.slice(-2);
    if (k === "M") {
      mx = x;
      my = y;
      cmd = rel ? "l" : "L";
    }
    previous = k;
    out.push({ k: k2, v: p });
    if (out.length > limit)
      throw Error("Node editing supports up to 600 path segments.");
  }
  return out;
}
const endSlot = (c) => c.v.length - 2;
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
function dragCurve(curve, { index, slot }, x, y) {
  const next = curve.map(({ k, v }) => ({ k, v: [...v] })),
    hit = next[index],
    dx = x - hit.v[slot],
    dy = y - hit.v[slot + 1];
  const add = (c, j) => {
    c.v[j] += dx;
    c.v[j + 1] += dy;
  };
  if (slot !== endSlot(hit)) {
    add(hit, slot);
    return next;
  }
  let start = index;
  while (start > 0 && !["M", "Z"].includes(next[start].k)) start--;
  let finish = index;
  while (finish + 1 < next.length && !["M", "Z"].includes(next[finish + 1].k))
    finish++;
  const anchors = [index];
  if (
    start !== finish &&
    next[start].k === "M" &&
    next[finish + 1]?.k === "Z" &&
    samePoint(curve[start].v.slice(-2), curve[finish].v.slice(-2))
  ) {
    if (index === start) anchors.push(finish);
    else if (index === finish) anchors.push(start);
  }
  const changes = new Set();
  for (const j of anchors) {
    const c = next[j],
      after = next[j + 1];
    changes.add(`${j}:${endSlot(c)}`);
    if (c.k === "C") changes.add(`${j}:2`);
    if (c.k === "Q") changes.add(`${j}:0`);
    if (after?.k === "C" || after?.k === "Q") changes.add(`${j + 1}:0`);
  }
  for (const entry of changes) {
    const [j, s] = entry.split(":").map(Number);
    add(next[j], s);
  }
  return next;
}
const curveText = (curve) => curve.map((c) => c.k + c.v.join(" ")).join(" ");

const anchorPoint = (c) => c.v.slice(-2);
const lerpPoint = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const copyCurve = (curve) => curve.map(({ k, v }) => ({ k, v: [...v] }));
function segmentPoints(curve, index) {
  const c = curve[index],
    prev = curve[index - 1];
  if (!prev || prev.k === "Z" || !["L", "Q", "C"].includes(c?.k)) return null;
  const points = [anchorPoint(prev)];
  for (let j = 0; j < c.v.length; j += 2) points.push(c.v.slice(j, j + 2));
  return points;
}
function splitControls(points, t) {
  const left = [points[0]],
    right = [points.at(-1)];
  while (points.length > 1) {
    points = points.slice(1).map((b, i) => lerpPoint(points[i], b, t));
    left.push(points[0]);
    right.unshift(points.at(-1));
  }
  return [left, right];
}
function splitCurve(curve, index, t) {
  const points = segmentPoints(curve, index);
  if (!points || !(t > 0 && t < 1) || curve.length >= 600)
    throw Error("Choose a line or Bézier segment with room for another node.");
  const next = copyCurve(curve);
  next.splice(
    index,
    1,
    ...splitControls(points, t).map((p) => ({
      k: curve[index].k,
      v: p.slice(1).flat(),
    })),
  );
  return next;
}
function nodeNeighbors(curve, index) {
  let a = index,
    b = index + 1;
  if (curve[index]?.k === "M") {
    let end = b;
    while (curve[end] && !["M", "Z"].includes(curve[end].k)) end++;
    if (
      curve[end]?.k !== "Z" ||
      end <= b ||
      !samePoint(anchorPoint(curve[index]), anchorPoint(curve[end - 1]))
    )
      return null;
    a = end - 1;
  }
  if (!segmentPoints(curve, a) || !segmentPoints(curve, b)) return null;
  return [a, b];
}
function cubicSegment(curve, index) {
  const p = segmentPoints(curve, index),
    a = p[0],
    b = p.at(-1);
  if (p.length === 4) return p;
  return p.length === 3
    ? [a, lerpPoint(a, p[1], 2 / 3), lerpPoint(b, p[1], 2 / 3), b]
    : [a, lerpPoint(a, b, 1 / 3), lerpPoint(a, b, 2 / 3), b];
}
function changeNode(curve, index, kind) {
  const neighbors = nodeNeighbors(curve, index);
  if (!neighbors)
    throw Error("Select a node between two line or Bézier segments.");
  const [a, b] = neighbors,
    incoming = cubicSegment(curve, a),
    outgoing = cubicSegment(curve, b),
    p = incoming[3];
  const next = copyCurve(curve);
  if (kind === "corner") {
    incoming[2] = p;
    outgoing[1] = p;
  } else {
    let dx = outgoing[1][0] - incoming[2][0],
      dy = outgoing[1][1] - incoming[2][1];
    if (Math.hypot(dx, dy) < 1e-9) {
      dx = outgoing[3][0] - incoming[0][0];
      dy = outgoing[3][1] - incoming[0][1];
    }
    const length = Math.hypot(dx, dy);
    if (!length) throw Error("Coincident points have no tangent direction.");
    let ai =
      Math.hypot(p[0] - incoming[2][0], p[1] - incoming[2][1]) ||
      Math.hypot(p[0] - incoming[0][0], p[1] - incoming[0][1]) / 3;
    let bi =
      Math.hypot(p[0] - outgoing[1][0], p[1] - outgoing[1][1]) ||
      Math.hypot(p[0] - outgoing[3][0], p[1] - outgoing[3][1]) / 3;
    if (kind === "symmetric") ai = bi = (ai + bi) / 2;
    incoming[2] = [p[0] - (dx / length) * ai, p[1] - (dy / length) * ai];
    outgoing[1] = [p[0] + (dx / length) * bi, p[1] + (dy / length) * bi];
  }
  next[a] = { k: "C", v: incoming.slice(1).flat() };
  next[b] = { k: "C", v: outgoing.slice(1).flat() };
  return next;
}
function subpathRange(curve, index) {
  if (!curve[index] || curve[index].k === "Z") return null;
  let from = index;
  while (from > 0 && !["M", "Z"].includes(curve[from].k)) from--;
  if (curve[from].k !== "M") return null;
  let end = index + 1;
  while (curve[end] && !["M", "Z"].includes(curve[end].k)) end++;
  return { from, end, closed: curve[end]?.k === "Z" };
}
function toggleSubpath(curve, index) {
  const range = subpathRange(curve, index);
  if (!range || range.end - range.from < 2)
    throw Error("Select a subpath with at least two nodes.");
  const next = copyCurve(curve);
  if (range.closed) next.splice(range.end, 1);
  else next.splice(range.end, 0, { k: "Z", v: [] });
  return next;
}
function removeCurveNode(curve, index) {
  if (
    index < 1 ||
    !segmentPoints(curve, index) ||
    !segmentPoints(curve, index + 1)
  )
    throw Error("Select an interior line or Bézier node.");
  const next = copyCurve(curve),
    end = anchorPoint(curve[index + 1]);
  const merged =
    curve[index].k === "L" && curve[index + 1].k === "L"
      ? { k: "L", v: end }
      : {
          k: "C",
          v: [
            ...cubicSegment(curve, index)[1],
            ...cubicSegment(curve, index + 1)[2],
            ...end,
          ],
        };
  next.splice(index, 2, merged);
  return next;
}

const mandalaDefaults = {
  copies: 12,
  rings: 1,
  phase: 0,
  ratio: 0.7,
  twist: 15,
  cx: 60,
  cy: 60,
};
function patternPath(root, path) {
  for (let i = path.length; i > 0; i--) {
    const p = path.slice(0, i);
    if (nodeAt(root, p)?.hasAttribute("data-vs-mandala")) return p;
  }
  return null;
}
function validateMandala(o) {
  if (
    !Number.isInteger(o.copies) ||
    o.copies < 2 ||
    o.copies > 48 ||
    !Number.isInteger(o.rings) ||
    o.rings < 1 ||
    o.rings > 6 ||
    o.copies * o.rings > 144
  )
    throw Error("Use 2–48 petals, 1–6 rings, and at most 144 instances.");
  if (
    ![o.phase, o.ratio, o.twist, o.cx, o.cy].every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 1000000,
    ) ||
    o.ratio < 0.25 ||
    o.ratio > 1
  )
    throw Error("Ring scale must be 0.25–1. All fields need a number.");
}
function mandalaTransform(o, ring, copy) {
  const a = rounded((o.phase + o.twist * ring + (360 * copy) / o.copies) % 360),
    scale = rounded(o.ratio ** ring);
  return a === "0" && scale === "1"
    ? null
    : `translate(${rounded(o.cx)} ${rounded(o.cy)}) rotate(${a}) scale(${scale}) translate(${rounded(-o.cx)} ${rounded(-o.cy)})`;
}
const mandalaOmitAttr = "data-vs-omit";
function mandalaOmissions(node, count = 144) {
  const raw = node.getAttribute(mandalaOmitAttr);
  if (raw === null) return [];
  if (
    !shapeTags.includes(node.localName) ||
    node.localName === "g" ||
    raw.length > 575 ||
    !/^\d+(,\d+)*$/.test(raw)
  )
    throw Error("Invalid project Mandala omissions.");
  const slots = raw.split(",").map(Number);
  if (
    slots.join(",") !== raw ||
    slots.some(
      (slot, i) =>
        slot <= 0 || slot >= count || (i > 0 && slots[i - 1] >= slot),
    )
  )
    throw Error("Invalid project Mandala omissions.");
  return slots;
}
function applyMandalaOmissions(clone, slot) {
  for (const node of [
    clone,
    ...clone.querySelectorAll(`[${mandalaOmitAttr}]`),
  ]) {
    const omit = mandalaOmissions(node).includes(slot);
    node.removeAttribute(mandalaOmitAttr);
    if (omit) {
      if (node === clone) return false;
      node.remove();
    }
  }
  return true;
}
function refreshMandala(root, path, o) {
  validateMandala(o);
  const group = nodeAt(root, path),
    seed = group.firstElementChild.firstElementChild;
  if (
    seed.hasAttribute(mandalaOmitAttr) ||
    seed.querySelector(`[${mandalaOmitAttr}]`)
  ) {
    const previous = JSON.parse(group.getAttribute("data-vs-mandala"));
    if (previous.copies !== o.copies || previous.rings !== o.rings)
      throw Error(
        "Restore removed generated shapes before changing Petals or Rings.",
      );
  }
  for (const item of [...group.children].slice(1)) item.remove();
  const perInstance = 2 + seed.querySelectorAll("*").length;
  if (
    root.querySelectorAll("*").length + (o.copies * o.rings - 1) * perInstance >
    1500
  )
    throw Error("Too many SVG elements. Use a simpler seed or fewer petals.");
  const ids = new Set([...root.querySelectorAll("[id]")].map((e) => e.id));
  if (root.id) ids.add(root.id);
  group.setAttribute("data-vs-mandala", JSON.stringify(o));
  for (let ring = 0; ring < o.rings; ring++)
    for (let copy = 0; copy < o.copies; copy++) {
      const first = ring === 0 && copy === 0,
        w = first
          ? group.firstElementChild
          : root.ownerDocument.createElementNS(NS, "g");
      w.setAttribute("data-vs-instance", String(ring * o.copies + copy));
      const transform = mandalaTransform(o, ring, copy);
      if (transform === null) w.removeAttribute("transform");
      else w.setAttribute("transform", transform);
      if (!first) {
        const clone = seed.cloneNode(true);
        for (const n of [clone, ...clone.querySelectorAll("[id]")])
          if (n.id) {
            const base = n.id + `-r${ring + 1}-${copy + 1}`;
            let id = base,
              j = 1;
            while (ids.has(id)) id = base + "-" + j++;
            ids.add(id);
            n.id = id;
          }
        if (applyMandalaOmissions(clone, ring * o.copies + copy))
          w.append(clone);
        group.append(w);
      }
    }
}
const globalPaintAttrs = ["data-vs-global-fill", "data-vs-global-stroke"];
const globalPaintSelector = globalPaintAttrs.map((key) => `[${key}]`).join(",");
function makeMandala(root, path, options) {
  const active = patternPath(root, path),
    next = root.cloneNode(true);
  if (active) {
    refreshMandala(next, active, options);
    return { svg: next, path: active };
  }
  const seed = nodeAt(next, path);
  if (
    !path.length ||
    !seed ||
    !shapeTags.includes(seed.localName) ||
    seed.querySelector("[data-vs-mandala]")
  )
    throw Error("Select one shape or an ordinary group as your seed.");
  // Linked Mandala instances own their own regeneration; keep resolved seed paint only.
  for (const node of [seed, ...seed.querySelectorAll(globalPaintSelector)])
    for (const attr of globalPaintAttrs) node.removeAttribute(attr);
  const group = next.ownerDocument.createElementNS(NS, "g"),
    wrapper = next.ownerDocument.createElementNS(NS, "g");
  seed.replaceWith(group);
  wrapper.append(seed);
  group.append(wrapper);
  refreshMandala(next, path, options);
  return { svg: next, path };
}
function exportSVG(root) {
  const out = root.cloneNode(true);
  for (const e of out.querySelectorAll(
    "[data-vs-mandala],[data-vs-instance]",
  )) {
    e.removeAttribute("data-vs-mandala");
    e.removeAttribute("data-vs-instance");
  }
  for (const node of out.querySelectorAll(`[${mandalaOmitAttr}]`))
    node.removeAttribute(mandalaOmitAttr);
  for (const node of out.querySelectorAll(globalPaintSelector))
    for (const attr of globalPaintAttrs) node.removeAttribute(attr);
  return serializeSVG(out);
}
function inspectLaser(root) {
  const units = {
    mm: 1,
    cm: 10,
    in: 25.4,
    pt: 25.4 / 72,
    pc: 25.4 / 6,
    q: 0.25,
  };
  function physicalSize(key) {
    const m = (root.getAttribute(key) || "")
      .trim()
      .match(/^(\d*\.?\d+)\s*(mm|cm|in|pt|pc|q)$/i);
    return m && Number(m[1]) > 0
      ? Number(m[1]) * units[m[2].toLowerCase()]
      : null;
  }
  const w = physicalSize("width"),
    h = physicalSize("height"),
    open = [],
    duplicate = [],
    seen = new Set();
  function walk(n, path, transforms) {
    const t = n.getAttribute("transform")?.trim();
    const trail = t ? [...transforms, t] : transforms;
    if (shapeTags.includes(n.localName) && n.localName !== "g") {
      const tag = n.localName,
        data = (n.getAttribute("d") || "").trim();
      const subpaths = data.split(/(?=[Mm])/).filter((s) => s.trim());
      if (
        tag === "line" ||
        tag === "polyline" ||
        (tag === "path" && subpaths.some((p) => !/[Zz]\s*$/.test(p)))
      )
        open.push(path);
      const geom = geometry
        .get(tag)
        .split(" ")
        .map((k) => (n.getAttribute(k) || "").trim().replace(/\s+/g, " "));
      const sig = JSON.stringify([tag, trail, geom]);
      if (seen.has(sig)) duplicate.push(path);
      else seen.add(sig);
    }
    [...n.children].forEach((c, i) => walk(c, [...path, i], trail));
  }
  walk(root, [], []);
  return { physical: w && h ? [w, h] : null, open, duplicate };
}
const preferenceDefaults = {
  opacity: 56,
  grid: true,
  artboard: true,
  preflight: false,
  hints: true,
  shortcuts: true,
  guideOnStartup: true,
};
const preferenceKey = "vector-studio-settings-v1";
function loadPreferences(win) {
  try {
    const p = JSON.parse(win.localStorage.getItem(preferenceKey) || "{}") || {};
    return Object.fromEntries(
      Object.entries(preferenceDefaults).map(([k, v]) => [
        k,
        k === "opacity" && Number.isFinite(p[k])
          ? Math.min(92, Math.max(35, p[k]))
          : typeof p[k] === typeof v
            ? p[k]
            : v,
      ]),
    );
  } catch {
    return { ...preferenceDefaults };
  }
}

const rosetteSeed = `<svg xmlns="${NS}" width="120mm" height="120mm" viewBox="0 0 120 120" fill="none" stroke-width="0.24">
<circle id="Outer-ring" cx="60" cy="60" r="53" stroke="#344e52"/>
<circle id="Inner-ring" cx="60" cy="60" r="47" stroke="#344e52" stroke-dasharray="0.5 1.4"/>
<circle id="Center" cx="60" cy="60" r="3" stroke="#a4f6df"/>
<g id="Petal-seed" stroke="#82e9ce"><path d="M60 60 C46 48 46 27 60 15 C74 27 74 48 60 60 Z"/><path d="M60 55 Q51 37 60 22 Q69 37 60 55 Z" stroke="#487d76"/><circle cx="60" cy="10" r="1.25" stroke="#d7be8e"/></g></svg>`;
const rounded = (n) => String(Number(n.toFixed(7)));
const shapeTags = [
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
  "g",
];
function repeatSVG(
  root,
  path,
  { count, angle, scale, x, y, cx, cy, strokeDelta, branches = 1 },
) {
  const seed = nodeAt(root, path);
  if (patternPath(root, path) || seed?.querySelector("[data-vs-mandala]"))
    throw Error("Use the Mandala panel for linked patterns.");
  if (!path.length || !seed || !shapeTags.includes(seed.localName))
    throw Error("Select a shape or group to repeat.");
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 48 ||
    ![1, 2].includes(branches) ||
    ![angle, scale, x, y, cx, cy, strokeDelta].every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 1000000,
    ) ||
    scale <= 0 ||
    scale > 3 ||
    scale < 0.05
  )
    throw Error("Use 1–48 generations and a scale from 0.05 to 3.");
  const total = branches === 1 ? count : 2 ** (count + 1) - 2;
  if (
    total > 192 ||
    root.querySelectorAll("*").length +
      total * (1 + seed.querySelectorAll("*").length) >
      1500
  )
    throw Error("Too many copies. Reduce generations or branches.");
  const svg = root.cloneNode(true),
    base = nodeAt(svg, path),
    parent = base.parentElement;
  const ids = new Set([...svg.querySelectorAll("[id]")].map((n) => n.id));
  if (svg.id) ids.add(svg.id);
  const original = base.getAttribute("transform") || "";
  const transforms = [""];
  let final = path,
    frontier = transforms,
    serial = 0;
  let attr = seed;
  while (attr && !attr.hasAttribute("stroke-width")) attr = attr.parentElement;
  const width = attr?.getAttribute("stroke-width") || "1";
  const widthMatch = /^([\d.]+)([a-z%]*)$/i.exec(width.trim());
  if (strokeDelta && (!widthMatch || !Number.isFinite(Number(widthMatch[1]))))
    throw Error("Choose a numeric stroke width before using Stroke step.");
  for (let gen = 1; gen <= count; gen++) {
    const next = [];
    for (const previous of frontier)
      for (const dir of branches === 1 ? [1] : [-1, 1]) {
        const op = `translate(${rounded(x * dir)} ${rounded(y)}) translate(${rounded(cx)} ${rounded(cy)}) rotate(${rounded(angle * dir)}) scale(${rounded(scale)}) translate(${rounded(-cx)} ${rounded(-cy)})`;
        const transform = op + (previous ? " " + previous : "");
        next.push(transform);
        const clone = base.cloneNode(true);
        clone.setAttribute(
          "transform",
          transform + (original ? " " + original : ""),
        );
        serial++;
        for (const node of [clone, ...clone.querySelectorAll("[id]")]) {
          const stem =
            (node.getAttribute("id") || node.localName).replace(/\s+/g, "-") +
            "-g" +
            gen +
            (branches === 2 ? "-" + serial : "");
          let id = stem,
            i = 2;
          while (ids.has(id)) id = stem + "-" + i++;
          node.id = id;
          ids.add(id);
        }
        if (strokeDelta)
          clone.setAttribute(
            "stroke-width",
            rounded(Math.max(0, Number(widthMatch[1]) + gen * strokeDelta)) +
              widthMatch[2],
          );
        final = [...path.slice(0, -1), parent.children.length];
        parent.append(clone);
      }
    frontier = next;
  }
  return { svg, last: final, total };
}
function svgViewBox(raw) {
  const fields = raw.trim().split(/\s*,\s*|\s+/);
  if (
    fields.length !== 4 ||
    !fields.every((s) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s))
  )
    return null;
  const vb = fields.map(Number);
  return vb.every(Number.isFinite) &&
    vb[2] > 0 &&
    vb[3] > 0 &&
    Number.isFinite(vb[0] + vb[2]) &&
    Number.isFinite(vb[1] + vb[3])
    ? vb
    : null;
}
function artBox(svg) {
  const vb = svgViewBox(svg.getAttribute("viewBox") || "");
  if (vb) return vb;
  const length = (k) => {
    const parsed = svgLength(svg.getAttribute(k));
    const px = parsed ? parsed.value * unitsPx[parsed.unit] : 0;
    return Number.isFinite(px) ? px : 0;
  };
  return [0, 0, length("width") || 300, length("height") || 150];
}
const icons = {
  reset: "M4 10h5M4 10V5m0 5a8 8 0 1 1 2 9",
  corner: "M4 18 12 6l8 12M10 4h4v4h-4Z",
  smooth: "M3 18c5 0 6-12 10-12s5 5 8 5",
  symmetric: "M4 16h16M8 8l-4 4 4 4m8-8 4 4-4 4",
  curveAdd: "M12 5v14M5 12h14",
  curveRemove: "M5 12h14",
  curveClose: "M12 4a8 8 0 1 1-.01 0M10 2h4v4h-4Z",
  node: "M5 19C5 7 19 17 19 5M3 17h4v4H3ZM17 3h4v4h-4Z",
  collapseLeft: "m14 5-7 7 7 7",
  collapseRight: "m10 5 7 7-7 7",
  gear: "M10 3h4l1 3 3 1 3 3-1 2 1 2-3 3-3 1-1 3h-4l-1-3-3-1-3-3 1-2-1-2 3-3 3-1Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  laser:
    "M15.5 15.5 21 21M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0ZM7 10l2 2 4-4",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.1 9a3 3 0 1 1 4.5 2.6c-1.1.6-1.6 1.1-1.6 2.4m0 3h.01",
  open: "M3 19V5h7l2 3h9v3 M3 19l4-8h15l-4 8Z",
  save: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  undo: "M9 5 4 10l5 5M4 10h10a5 5 0 0 1 5 5v3",
  select: "M5 3l14 10-7 1-3 7Z",
  hand: "M7 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v8a5 5 0 0 1-5 5h-2c-2 0-3-1-4-2l-4-5c-1-2 1-3 3-2Z",
  rect: "M4 5h16v14H4Z",
  circle: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z",
  layers: "m3 8 9-5 9 5-9 5Z M3 12l9 5 9-5M3 16l9 5 9-5",
  inspect: "M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-5 0v6",
  repeat: "M20 8H5l4-4M5 16h15l-4 4",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  fit: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
  close: "m6 6 12 12M18 6 6 18",
  file: "M6 3h8l4 4v14H6Z M14 3v5h4",
  samples: "M12 3 14.5 9.5 21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z",
  check: "m5 12 4 4L19 6",
  eye: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
};
function mountStudio(root) {
  const doc = root.ownerDocument,
    win = doc.defaultView,
    prefs = loadPreferences(win);
  const el = (tag, text = "", cls = "") => {
    const n = doc.createElement(tag);
    n.textContent = text;
    n.className = cls;
    return n;
  };
  function icon(key) {
    const s = doc.createElementNS(NS, "svg"),
      p = doc.createElementNS(NS, "path");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    p.setAttribute("d", icons[key]);
    s.append(p);
    return s;
  }
  function button(label, key, fn, caption = "") {
    const b = el("button", "", "vs-button");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    if (key) b.append(icon(key));
    if (caption) b.append(el("span", caption));
    b.onclick = fn;
    return b;
  }
  const pressed = (b, val) => b.setAttribute("aria-pressed", String(val));
  const style = el(
    "style",
    VS_CSS +
      `
    .vector-studio .vs-node-tools{position:absolute;z-index:3;bottom:47px;left:50%;transform:translateX(-50%);display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:3px;padding:4px;width:max-content;max-width:calc(100% - 20px)}
    .vector-studio .vs-node-tools button{font-size:11px;padding-inline:7px}
    .vector-studio .vs-node-hint{min-width:0;margin-inline:6px;color:var(--vs-muted);font-size:11px}
    .vector-studio .vs-param-reset.vs-button{min-width:24px;min-height:24px;padding:3px;color:var(--vs-muted)}
    .vector-studio .vs-param-reset.vs-button svg{width:13px;height:13px}
    .vector-studio .vs-param-meta{display:flex;align-items:center;gap:3px}
    .vector-studio .vs-stroke .vs-param-meta>.vs-field{flex:1}
    .vector-studio .vs-edit-overlay .vs-active-anchor{fill:#fff0a5;stroke:#443508;stroke-width:2}
    .vector-studio .vs-origin-ring{fill:#172324;stroke:#ffd27f;stroke-width:1.5}
    .vector-studio .vs-origin-cross{fill:none;stroke:#ffd27f;stroke-width:1.25;pointer-events:none}
    .vector-studio .vs-edit-overlay .vs-pivot-hit{fill:transparent;pointer-events:all;cursor:grab}
    .vector-studio .vs-stage[data-space=true] .vs-edit-overlay .vs-pivot-hit{pointer-events:none}
    .vector-studio .vs-origin-label{fill:#ffd27f;stroke:#172324;stroke-width:3;paint-order:stroke;font:11px system-ui,sans-serif;pointer-events:none}
    @container (max-width:620px){.vector-studio .vs-node-hint{flex:1 0 90%;text-align:center}}
  `,
  );
  root.classList.add("vector-studio");
  const shell = el("section", "", "vs-shell"),
    stage = el("div", "", "vs-stage"),
    paper = el("div", "", "vs-paper");
  stage.tabIndex = 0;
  stage.setAttribute("aria-label", "Vector canvas");
  stage.append(paper);
  const header = el("header", "", "vs-header"),
    nameEl = el("span", "", "vs-document-name");
  const toolbox = el("div", "", "vs-tools vs-glass"),
    filebox = el("div", "", "vs-files vs-glass");
  const panelButtons = {};
  const instanceId = "vs-" + Math.random().toString(36).slice(2, 10);
  const sidebar = (side, label) => {
    const panel = el("aside", "", "vs-side vs-glass vs-" + side),
      head = el("div", "", "vs-sidehead");
    panel.id = instanceId + "-" + side;
    panel.setAttribute("aria-label", label);
    const collapse = button(
      "Collapse " + label,
      side === "left" ? "collapseLeft" : "collapseRight",
      () => setSidebar(side, false, true),
    );
    const edge = button(
      "Show " + label,
      side === "left" ? "layers" : "inspect",
      () => setSidebar(side, true, true),
    );
    edge.classList.add("vs-edge", "vs-edge-" + side);
    for (const control of [collapse, edge])
      control.setAttribute("aria-controls", panel.id);
    panelButtons[side] = { panel, collapse, edge };
    head.append(el("h2", label), collapse);
    panel.append(head);
    return panel;
  };
  const left = sidebar("left", "Layers"),
    right = sidebar("right", "Inspector"),
    list = el("div", "", "vs-layers"),
    body = el("div", "", "vs-inspector");
  left.append(list);
  right.append(body);
  const tabs = el("div", "", "vs-tabs"),
    props = el("div", "", "vs-props"),
    repeat = el("div", "", "vs-repeat");
  body.append(tabs, props, repeat);
  const footer = el("footer", "", "vs-statusbar vs-glass"),
    status = el("span", "", "vs-message"),
    dims = el("span", "", "vs-dims"),
    zoomLabel = el("span", "", "vs-zoom-label"),
    zoomTools = el("div", "", "vs-zoom");
  status.setAttribute("role", "status");
  let svg,
    selected,
    name,
    zoom = 1,
    pan = { x: 0, y: 0 },
    tool = "select",
    panel = "style",
    graphic,
    gesture = null,
    space = false,
    epoch = 0,
    ghost = false,
    mandalaDraft = null;
  const history = [],
    sliders = {};
  function focus() {
    stage.focus({ preventScroll: true });
  }
  function note(msg, error = false) {
    status.textContent = msg;
    status.dataset.error = String(error);
  }
  function setSidebar(side, open, moveFocus = false) {
    const { panel, collapse, edge } = panelButtons[side];
    panel.hidden = !open;
    edge.hidden = open;
    edge.setAttribute("aria-expanded", String(open));
    if (open && stage.clientWidth < 650)
      setSidebar(side === "left" ? "right" : "left", false);
    if (moveFocus) (open ? collapse : edge).focus({ preventScroll: true });
    layout();
  }
  function mode(t) {
    tool = t;
    stage.dataset.tool = t;
    for (const [k, b] of Object.entries(toolButtons)) pressed(b, k === t);
    if (t === "node") {
      const n = nodeAt(svg, selected || []);
      if (n?.localName === "path") {
        try {
          parseCurve(n.getAttribute("d") || "");
          note("Drag a square anchor or a round curve handle");
        } catch (e) {
          note(e.message, true);
        }
      } else note("Node tool: select an SVG path to edit its points");
    }
    displayOverlay();
    focus();
  }
  const toolButtons = {};
  for (const [key, label] of Object.entries({
    select: "Select (1)",
    node: "Node tool (2)",
    hand: "Pan (3)",
    rect: "Draw rectangle (4)",
    circle: "Draw ellipse (5)",
  })) {
    const b = button(label, key, () => mode(key));
    toolButtons[key] = b;
    toolbox.append(b);
  }
  const undo = button("Undo", "undo", () => {
    if (!history.length) return;
    ({ svg, selected, name } = history.pop());
    activeNode = null;
    mandalaDraft = null;
    render();
    note("Undid last change");
    focus();
  });
  const repeatButton = button("Repeat panel", "repeat", () => {
    if (right.hidden) setSidebar("right", true);
    setPanel(panel === "repeat" ? "style" : "repeat");
  });
  toolbox.append(el("i", "", "vs-divider"), undo, repeatButton);
  const upload = el("input");
  upload.type = "file";
  upload.accept = ".svg,image/svg+xml";
  upload.hidden = true;
  upload.onchange = async () => {
    const file = upload.files?.[0],
      ticket = ++epoch;
    upload.value = "";
    if (!file) return;
    try {
      if (file.size > 1500000) throw Error("SVG exceeds the 1.5 MB limit.");
      const next = parseSVG(await file.text());
      if (ticket === epoch) load(next, file.name, []);
    } catch (e) {
      if (ticket === epoch) note(e.message, true);
    }
  };
  function download() {
    const blob = new Blob([exportSVG(svg)], { type: "image/svg+xml" }),
      url = URL.createObjectURL(blob),
      a = el("a");
    a.href = url;
    a.download = name.replace(/\.svg$/i, "") + "-edited.svg";
    shell.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    note("Requested SVG download");
  }
  const menu = el("div", "", "vs-menu vs-glass");
  menu.hidden = true;
  const sampleButton = button("Samples", "samples", () => {
    menu.hidden = !menu.hidden;
    pressed(sampleButton, !menu.hidden);
  });
  function sample(label, fn) {
    menu.append(
      button(
        label,
        "file",
        () => {
          menu.hidden = true;
          pressed(sampleButton, false);
          ++epoch;
          fn();
        },
        label,
      ),
    );
  }
  sample("Rosette sample", rosette);
  sample("Laser tag sample", () =>
    load(parseSVG(SAMPLE), "sample-tag.svg", [0]),
  );
  const exportAction = () => (prefs.preflight ? openLaser() : download());
  const helpButton = button("Quick start and shortcuts", "help", toggleGuide);
  helpButton.title = "Quick start and shortcuts (?)";
  helpButton.setAttribute("aria-expanded", "false");
  filebox.append(
    sampleButton,
    button("Open SVG", "open", () => upload.click()),
    button("Document size", "file", openDocument),
    button("Laser Prep", "laser", openPrep),
    button("Export SVG copy", "save", exportAction),
    button("Settings", "gear", () => settingsDialog.showModal()),
    helpButton,
    upload,
    menu,
  );
  header.append(toolbox, filebox);
  function fit() {
    zoom = 1;
    pan = { x: 0, y: 0 };
    layout();
  }
  function zoomBy(factor, anchor) {
    const next = Math.max(0.12, Math.min(16, zoom * factor));
    const r = paper.getBoundingClientRect();
    if (anchor && r.width) {
      const ratio = next / zoom;
      pan.x += (anchor.x - (r.left + r.width / 2)) * (1 - ratio);
      pan.y += (anchor.y - (r.top + r.height / 2)) * (1 - ratio);
    }
    zoom = next;
    layout();
  }
  zoomTools.append(
    button("Zoom out", "minus", () => zoomBy(1 / 1.2)),
    zoomLabel,
    button("Zoom in", "plus", () => zoomBy(1.2)),
    button("Fit canvas", "fit", fit),
  );
  const keyHints = el(
    "span",
    "Space + drag to pan  ·  ? for shortcuts",
    "vs-hints",
  );
  footer.append(nameEl, dims, status, keyHints, zoomTools);
  function rosette() {
    const seed = parseSVG(rosetteSeed);
    load(makeMandala(seed, [3], mandalaDefaults).svg, "rosette.svg", [3]);
  }
  function load(next, label, path) {
    svg = next;
    selected = path;
    activeNode = null;
    customOrigin = null;
    name = label;
    history.length = 0;
    ghost = false;
    mandalaDraft = null;
    const [x, y, w, h] = artBox(svg);
    sliders.cx.value = rounded(x + w / 2);
    sliders.cy.value = rounded(y + h / 2);
    fit();
    render();
    note("SVG document");
  }
  function stash() {
    history.push({ svg, selected, name });
    if (history.length > 25) history.shift();
  }
  function commit(next, path = selected) {
    const p = patternPath(next, path);
    if (p && path[p.length] > 0) {
      draw();
      note("Generated copy: edit the linked seed instead.", true);
      return;
    }
    if (p && path.length > p.length && path[p.length] === 0)
      refreshMandala(
        next,
        p,
        JSON.parse(nodeAt(next, p).getAttribute("data-vs-mandala")),
      );
    stash();
    svg = next;
    selected = path;
    mandalaDraft = null;
    render();
  }
  function layout() {
    if (!svg) return;
    const [, , w, h] = artBox(svg);
    const cw = stage.clientWidth || 1,
      ch = stage.clientHeight || 1;
    const l = left.hidden || cw < 650 ? 0 : left.offsetWidth,
      r = right.hidden || cw < 650 ? 0 : right.offsetWidth;
    const f =
      Math.min(
        Math.max(120, cw - l - r - 48) / w,
        Math.max(100, ch - 142) / h,
      ) * zoom;
    Object.assign(paper.style, {
      width: w * f + "px",
      height: h * f + "px",
      left: (cw + l - r) / 2 + pan.x + "px",
      top: ch / 2 + 12 + pan.y + "px",
    });
    zoomLabel.textContent = Math.round(zoom * 100) + "%";
    displayOverlay();
  }
  const nodes = () =>
    [
      ...svg.querySelectorAll(
        "rect,circle,ellipse,line,polyline,polygon,path,g",
      ),
    ].length;
  const choose = (path) => {
    if (path.join(".") !== selected?.join(".")) {
      activeNode = null;
      customOrigin = null;
    }
    selected = path;
    ghost = false;
    mandalaDraft = null;
    render();
  };
  function settings() {
    return Object.fromEntries(
      Object.entries(sliders).map(([k, input]) => [
        k,
        input.value === "" ? NaN : Number(input.value),
      ]),
    );
  }
  function applyRepeat() {
    try {
      const result = repeatSVG(svg, selected, settings());
      ghost = false;
      commit(result.svg, result.last);
      note(
        `Added ${result.total} ${result.total === 1 ? "copy" : "copies"} · last copy selected`,
      );
      focus();
    } catch (e) {
      note(e.message, true);
    }
  }
  function setPanel(value) {
    const redraw =
      (value !== "repeat" && ghost) || (value !== "mandala" && mandalaDraft);
    panel = value;
    props.hidden = value !== "style";
    repeat.hidden = value !== "repeat";
    mandala.hidden = value !== "mandala";
    pressed(tabStyle, value === "style");
    pressed(tabRepeat, value === "repeat");
    pressed(tabMandala, value === "mandala");
    pressed(repeatButton, value === "repeat");
    if (value !== "repeat") ghost = false;
    if (value !== "mandala") mandalaDraft = null;
    if (redraw) draw();
  }
  const tabStyle = button(
      "Properties",
      "inspect",
      () => setPanel("style"),
      "Properties",
    ),
    tabRepeat = button("Repeat", "repeat", () => setPanel("repeat"), "Repeat");
  const tabMandala = button(
    "Mandala",
    null,
    () => setPanel("mandala"),
    "Mandala",
  );
  tabs.append(tabStyle, tabRepeat, tabMandala);
  function field(label, input) {
    const n = el("label", label, "vs-field");
    input.setAttribute("aria-label", label);
    n.append(input);
    return n;
  }
  function sliderControl({
    label,
    value,
    min,
    max,
    step = 1,
    exactStep = step,
    unit = "",
    central = false,
    onChange,
  }) {
    const row = el("div", "", "vs-param"),
      bar = el("div", "", "vs-param-head"),
      title = el("span", label),
      exact = el("input", "", "vs-param-exact"),
      valueBox = el("span", "", "vs-param-value"),
      track = el("input", "", "vs-param-slider");
    exact.type = "number";
    exact.step = exactStep;
    exact.inputMode = "decimal";
    exact.setAttribute("aria-label", label);
    track.type = "range";
    track.step = step;
    track.setAttribute("aria-label", label + " slider");
    valueBox.append(exact);
    if (unit) valueBox.append(el("span", unit, "vs-param-unit"));
    const meta = el("span", "", "vs-param-meta");
    meta.append(
      valueBox,
      resetControl(label, row, () => {
        exact.value = resetValue;
        update();
        onChange();
      }),
    );
    bar.append(title, meta);
    row.append(bar, track);
    let nominalMin = min,
      nominalMax = max,
      resetValue = value;
    function update() {
      const n = exact.valueAsNumber;
      if (!Number.isFinite(n)) return;
      const lo = Math.min(nominalMin, n),
        hi = Math.max(nominalMax, n);
      track.min = lo;
      track.max = hi;
      track.value = String(n);
      const pos = (100 * (track.valueAsNumber - lo)) / (hi - lo || 1),
        start = central ? (100 * (0 - lo)) / (hi - lo || 1) : 0;
      track.style.setProperty(
        "--vs-range-lo",
        Math.min(pos, Math.max(0, start)) + "%",
      );
      track.style.setProperty(
        "--vs-range-hi",
        Math.max(pos, Math.max(0, start)) + "%",
      );
      track.setAttribute(
        "aria-valuetext",
        `${track.value}${unit ? " " + unit : ""}`,
      );
    }
    track.oninput = () => {
      exact.value = track.value;
      update();
      onChange();
    };
    exact.oninput = () => {
      update();
      onChange();
    };
    exact.value = value;
    update();
    return {
      row,
      get value() {
        return exact.value;
      },
      set value(x) {
        exact.value = x;
        update();
      },
      get valueAsNumber() {
        return exact.valueAsNumber;
      },
      bounds(lo, hi, fallback) {
        nominalMin = lo;
        nominalMax = hi;
        if (fallback !== undefined) resetValue = rounded(fallback);
        update();
      },
    };
  }
  function resetControl(label, row, reset) {
    const action = button(`Reset ${label}`, "reset", reset);
    action.classList.add("vs-param-reset");
    row.ondblclick = (e) => {
      if (e.target.closest?.("button")) return;
      e.preventDefault();
      reset();
    };
    return action;
  }
  function segmented(label, options, onChange) {
    const row = el("fieldset", "", "vs-param-segment");
    row.append(el("legend", label));
    const inputs = [];
    const group = instanceId + "-" + label.toLowerCase().replace(/\W+/g, "-");
    for (const [v, title, aria] of options) {
      const a = el("label"),
        input = el("input");
      input.type = "radio";
      input.name = group;
      input.value = v;
      input.setAttribute("aria-label", aria || title);
      input.onchange = onChange;
      a.append(input, el("span", title));
      row.append(a);
      inputs.push(input);
    }
    inputs[0].checked = true;
    return {
      row,
      get value() {
        return inputs.find((i) => i.checked)?.value || "";
      },
      set value(v) {
        for (const i of inputs) i.checked = String(v) === i.value;
      },
    };
  }
  function parameterGroup(title) {
    const box = el("details", "", "vs-param-advanced"),
      inner = el("div", "", "vs-params");
    box.append(el("summary", title), inner);
    return { box, inner };
  }
  const settingsGrid = el("div", "", "vs-params"),
    advanced = parameterGroup("Advanced transforms");
  let liveRepeat = true;
  function repeatChanged() {
    if (panel === "repeat") {
      ghost = liveRepeat && !!selected.length;
      draw();
    }
    updateRepeatSummary();
  }
  for (const [key, label, value, min, max, step, unit, extra, central] of [
    ["count", "Generations", 1, 1, 48, 1, "", false, false],
    ["angle", "Rotation angle", 30, -180, 180, 0.5, "°", false, true],
    ["scale", "Scale", 1, 0.05, 3, 0.01, "×", false, false],
    ["x", "Offset X", 0, -60, 60, 0.1, "", true, true],
    ["y", "Offset Y", 0, -60, 60, 0.1, "", true, true],
    ["cx", "Pivot X", 60, 0, 120, 0.1, "", true, false],
    ["cy", "Pivot Y", 60, 0, 120, 0.1, "", true, false],
    ["strokeDelta", "Stroke step", 0, -2, 2, 0.01, "", true, true],
  ]) {
    const c = sliderControl({
      label,
      value,
      min,
      max,
      step,
      unit,
      central,
      exactStep: step === 1 ? 1 : "any",
      onChange: repeatChanged,
    });
    sliders[key] = c;
    (extra ? advanced.inner : settingsGrid).append(c.row);
  }
  sliders.branches = segmented(
    "Branches",
    [
      [1, "Single", "Single branch"],
      [2, "Mirror", "Mirrored branches"],
    ],
    repeatChanged,
  );
  const presets = el("div", "", "vs-actions vs-param-presets");
  function preset(values) {
    for (const [key, value] of Object.entries(values))
      sliders[key].value = value;
    repeatChanged();
  }
  presets.append(
    button(
      "Radial preset",
      "samples",
      () =>
        preset({
          count: 11,
          branches: 1,
          angle: 30,
          scale: 1,
          x: 0,
          y: 0,
          strokeDelta: 0,
        }),
      "Radial",
    ),
    button(
      "Branching preset",
      "repeat",
      () =>
        preset({
          count: 4,
          branches: 2,
          angle: 36,
          scale: 0.69,
          x: 5,
          y: -7,
          strokeDelta: 0,
        }),
      "Branch",
    ),
  );
  const preview = button(
    "Preview copies",
    "eye",
    () => {
      liveRepeat = !liveRepeat;
      repeatChanged();
    },
    "Live",
  );
  const apply = button("Apply repeat", "check", applyRepeat, "Apply repeat");
  apply.classList.add("vs-primary");
  const repeatSummary = el("p", "", "vs-param-summary");
  function updateRepeatSummary() {
    const o = settings(),
      n = o.branches === 2 ? 2 ** (o.count + 1) - 2 : o.count;
    const seed = nodeAt(svg, selected),
      locked =
        selected.length &&
        (patternPath(svg, selected) ||
          seed?.querySelector("[data-vs-mandala]"));
    let text = !selected.length
      ? "Select a shape or group to repeat."
      : locked
        ? "Use Mandala to edit this linked pattern."
        : !Number.isInteger(o.count) || o.count < 1 || o.count > 48
          ? "Enter 1–48 generations."
          : n > 192
            ? "Too many copies. Reduce generations or use Single."
            : `${n} ${n === 1 ? "copy" : "copies"} · ${liveRepeat ? "live preview" : "preview off"}`;
    const quote =
      n > 0 &&
      n <= 192 &&
      Number.isInteger(o.count) &&
      o.count >= 1 &&
      o.count <= 48;
    apply.disabled = !!locked || !selected.length || !quote;
    if (panel === "repeat" && ghost && apply.disabled) {
      ghost = false;
      draw();
    }
    repeatSummary.textContent = text;
    pressed(preview, liveRepeat);
  }
  const controls = el("div", "", "vs-actions vs-param-actions");
  controls.append(preview, apply);
  advanced.inner.append(
    el(
      "p",
      "Offsets and pivots are in the selected object’s parent coordinates.",
      "vs-help",
    ),
  );
  repeat.append(
    presets,
    settingsGrid,
    sliders.branches.row,
    advanced.box,
    repeatSummary,
    controls,
  );
  function syncParamBounds() {
    const [x, y, w, h] = artBox(svg);
    sliders.x.bounds(-w, w);
    sliders.y.bounds(-h, h);
    sliders.cx.bounds(x, x + w, x + w / 2);
    sliders.cy.bounds(y, y + h, y + h / 2);
    mfields.cx.bounds(x, x + w, x + w / 2);
    mfields.cy.bounds(y, y + h, y + h / 2);
  }
  const settingsDialog = el("dialog", "", "vs-dialog"),
    laserDialog = el("dialog", "", "vs-dialog");
  settingsDialog.setAttribute("aria-label", "Vector Studio settings");
  laserDialog.setAttribute("aria-label", "Laser SVG preflight");
  const settingsFields = el("div", "", "vs-pref-grid");
  const prefRow = (label, input) => {
    const row = el("label", label, "vs-pref-row");
    input.setAttribute("aria-label", label);
    row.append(input);
    settingsFields.append(row);
  };
  function dialogHeader(label, dlg) {
    const row = el("div", "", "vs-dialog-head");
    row.append(
      el("h2", label),
      button("Close " + label, "close", () => dlg.close()),
    );
    return row;
  }
  const opacity = el("input");
  opacity.type = "range";
  opacity.min = "35";
  opacity.max = "92";
  opacity.value = prefs.opacity;
  opacity.oninput = () => {
    prefs.opacity = opacity.valueAsNumber;
    savePrefs();
  };
  prefRow("Sidebar opacity", opacity);
  let gridPref;
  for (const [key, label] of [
    ["grid", "Show grid"],
    ["artboard", "Show artboard"],
    ["hints", "Show shortcut hints"],
    ["shortcuts", "Keyboard shortcuts enabled"],
    ["preflight", "Review laser preflight before export"],
  ]) {
    const input = el("input");
    input.type = "checkbox";
    input.checked = prefs[key];
    if (key === "grid") gridPref = input;
    input.onchange = () => {
      prefs[key] = input.checked;
      savePrefs();
    };
    prefRow(label, input);
  }
  settingsDialog.append(
    dialogHeader("Settings", settingsDialog),
    settingsFields,
  );
  function applyPrefs() {
    shell.style.setProperty("--vs-panel-alpha", String(prefs.opacity / 100));
    stage.dataset.grid = prefs.grid;
    paper.dataset.artboard = prefs.artboard;
    keyHints.hidden = !prefs.hints || !prefs.shortcuts;
  }
  function savePrefs() {
    applyPrefs();
    try {
      win.localStorage.setItem(preferenceKey, JSON.stringify(prefs));
    } catch {
      note("Settings apply for this session only.");
    }
  }
  function openLaser() {
    const report = inspectLaser(svg);
    const contents = el("div", "", "vs-preflight");
    contents.append(
      el(
        "p",
        "Design check only. Verify scale, layer modes, and the job preview in your laser software.",
        "vs-help",
      ),
    );
    contents.append(
      el(
        "p",
        report.physical
          ? "Artboard: " + report.physical.map(rounded).join(" × ") + " mm"
          : "No explicit physical size. Set width and height in mm or in under Document.",
        "vs-checkrow",
      ),
    );
    const issue = (paths, label, detail) => {
      const section = el("div", "", "vs-checkrow");
      section.append(
        el("strong", `${paths.length} ${label}`),
        el("p", detail, "vs-help"),
      );
      if (paths.length) {
        const picks = el("div", "", "vs-actions");
        for (const [i, path] of paths.slice(0, 5).entries())
          picks.append(
            button(
              "Select " + label + " " + (i + 1),
              "select",
              () => {
                laserDialog.close();
                choose(path);
                focus();
              },
              String(i + 1),
            ),
          );
        section.append(picks);
      }
      contents.append(section);
    };
    issue(
      report.open,
      "open or unclosed candidates",
      "Expected for scoring and some engraves; review before assigning fill or cut operations.",
    );
    issue(
      report.duplicate,
      "exact-geometry candidates",
      "Same SVG geometry and transform text. This does not detect every overlap or equivalent path.",
    );
    const action = button(
      "Export SVG copy anyway",
      "save",
      () => {
        laserDialog.close();
        download();
      },
      "Export SVG copy",
    );
    laserDialog.replaceChildren(
      dialogHeader("Laser preflight", laserDialog),
      contents,
      action,
    );
    laserDialog.showModal();
  }
  const mandala = el("div", "", "vs-mandala"),
    mandalaFields = el("div", "", "vs-params"),
    mandalaStatus = el("p", "", "vs-help");
  mandalaStatus.setAttribute("role", "status");
  const mfields = {};
  const readMandala = () =>
    Object.fromEntries(
      Object.entries(mfields).map(([k, input]) => [k, input.valueAsNumber]),
    );
  const mandalaAdvanced = parameterGroup("Advanced placement");
  function updateMandalaDraft() {
    try {
      mandalaDraft = makeMandala(svg, selected, readMandala());
      mandalaStatus.textContent = "Live preview · Apply to keep the pattern";
      applyMandala.disabled = false;
    } catch (e) {
      mandalaDraft = null;
      mandalaStatus.textContent = e.message;
      applyMandala.disabled = true;
    }
    draw();
  }
  for (const [key, label, value, min, max, step, unit, extra, central] of [
    ["copies", "Petals per ring", 12, 2, 48, 1, "", false, false],
    ["rings", "Rings", 1, 1, 6, 1, "", false, false],
    ["phase", "Pattern rotation", 0, -180, 180, 0.5, "°", false, true],
    ["ratio", "Ring scale", 0.7, 0.25, 1, 0.01, "×", true, false],
    ["twist", "Ring twist", 15, -180, 180, 0.5, "°", true, true],
    ["cx", "Center X", 60, 0, 120, 0.1, "", true, false],
    ["cy", "Center Y", 60, 0, 120, 0.1, "", true, false],
  ]) {
    const c = sliderControl({
      label,
      value,
      min,
      max,
      step,
      unit,
      central,
      exactStep: step === 1 ? 1 : "any",
      onChange: updateMandalaDraft,
    });
    mfields[key] = c;
    (extra ? mandalaAdvanced.inner : mandalaFields).append(c.row);
  }
  function syncMandala() {
    const group = patternPath(svg, selected);
    const [x, y, w, h] = artBox(svg);
    const o = group
      ? JSON.parse(nodeAt(svg, group).getAttribute("data-vs-mandala"))
      : { ...mandalaDefaults, cx: x + w / 2, cy: y + h / 2 };
    for (const [k, input] of Object.entries(mfields)) input.value = o[k];
    editSeed.hidden = !group;
    applyMandala.disabled = !selected.length;
    mandalaStatus.textContent = group
      ? "Linked pattern · edit the seed to change every petal."
      : selected.length
        ? "Adjust any field to preview a pattern."
        : "Select a shape or group to start.";
  }
  const applyMandala = button(
    "Apply mandala",
    "check",
    () => {
      try {
        const result = makeMandala(svg, selected, readMandala());
        mandalaDraft = null;
        commit(result.svg, result.path);
        note("Mandala updated");
      } catch (e) {
        mandalaStatus.textContent = e.message;
      }
    },
    "Apply",
  );
  applyMandala.classList.add("vs-primary");
  const editSeed = button(
    "Edit seed",
    "inspect",
    () => {
      const group = patternPath(svg, selected);
      if (group) {
        choose([...group, 0, 0]);
        setPanel("style");
      }
    },
    "Edit seed",
  );
  const mandalaActions = el("div", "", "vs-actions");
  mandalaActions.append(editSeed, applyMandala);
  mandala.append(
    mandalaFields,
    mandalaAdvanced.box,
    mandalaStatus,
    mandalaActions,
  );
  body.append(mandala);

  const documentDialog = el("dialog", "", "vs-dialog vs-doc-dialog"),
    prep = el("dialog", "", "vs-dialog vs-laser-workspace");
  documentDialog.setAttribute("aria-label", "Document size");
  prep.setAttribute("aria-label", "Laser Prep");
  const docPreset = el("select"),
    docUnit = el("select"),
    docWidth = el("input"),
    docHeight = el("input"),
    docStatus = el("p", "", "vs-message");
  docStatus.setAttribute("role", "status");
  function option(value, label) {
    const o = el("option", label);
    o.value = value;
    return o;
  }
  docPreset.append(option("", "Custom dimensions"));
  for (const [name, rows] of Object.entries(documentPresets)) {
    const group = el("optgroup");
    group.label = name;
    for (const [id, title, w, h, unit] of rows)
      group.append(
        option(
          id,
          name === "Laser Cutters" ? title : `${title} · ${w} × ${h} ${unit}`,
        ),
      );
    docPreset.append(group);
  }
  for (const u of Object.keys(unitsPx)) docUnit.append(option(u, u));
  for (const input of [docWidth, docHeight]) {
    input.type = "number";
    input.step = "any";
    input.min = ".01";
    input.max = "100000";
    input.required = true;
  }
  let currentUnit = "mm";
  function orient() {
    const v = docWidth.value;
    docWidth.value = docHeight.value;
    docHeight.value = v;
    docPreset.value = "";
  }
  docPreset.onchange = () => {
    const r = namedSizes.get(docPreset.value);
    if (!r) return;
    docWidth.value = r[2];
    docHeight.value = r[3];
    docUnit.value = currentUnit = r[4];
    docStatus.textContent = "";
  };
  docUnit.onchange = () => {
    const scale = unitsPx[currentUnit] / unitsPx[docUnit.value];
    for (const input of [docWidth, docHeight])
      if (input.value) input.value = rounded(input.valueAsNumber * scale);
    currentUnit = docUnit.value;
    docPreset.value = "";
  };
  docWidth.oninput = docHeight.oninput = () => {
    docPreset.value = "";
  };
  function openDocument() {
    const w = svgLength(svg.getAttribute("width")),
      h = svgLength(svg.getAttribute("height")),
      [, , vw, vh] = artBox(svg);
    currentUnit = w?.unit || h?.unit || "px";
    docUnit.value = currentUnit;
    docPreset.value = "";
    docWidth.value = rounded(
      w
        ? (w.value * unitsPx[w.unit]) / unitsPx[currentUnit]
        : vw / unitsPx[currentUnit],
    );
    docHeight.value = rounded(
      h
        ? (h.value * unitsPx[h.unit]) / unitsPx[currentUnit]
        : vh / unitsPx[currentUnit],
    );
    docStatus.textContent = "";
    documentDialog.showModal();
  }
  function changeDocument(makeBlank) {
    try {
      const args = [
        docWidth.valueAsNumber,
        docHeight.valueAsNumber,
        docUnit.value,
      ];
      if (makeBlank) {
        const next = blankDocument(...args);
        stash();
        svg = next;
        selected = [];
        name = "untitled.svg";
        ghost = false;
        mandalaDraft = null;
        render();
      } else {
        commit(resizeDocument(svg, ...args));
      }
      const [x, y, w, h] = artBox(svg);
      sliders.cx.value = rounded(x + w / 2);
      sliders.cy.value = rounded(y + h / 2);
      fit();
      documentDialog.close();
      note(
        makeBlank
          ? "Blank document created"
          : "Document size updated · artwork coordinates unchanged",
      );
    } catch (error) {
      docStatus.textContent = error.message;
      docStatus.dataset.error = "true";
    }
  }
  const docFields = el("div", "", "vs-settinggrid");
  docFields.append(
    field("Width", docWidth),
    field("Height", docHeight),
    field("Units", docUnit),
    button("Swap width and height", "repeat", orient, "Swap orientation"),
  );
  const docApply = button(
    "Apply document size",
    "check",
    () => changeDocument(false),
    "Resize canvas",
  );
  docApply.classList.add("vs-primary");
  const docActions = el("div", "", "vs-actions");
  docActions.append(
    button(
      "New blank document",
      "file",
      () => changeDocument(true),
      "New blank",
    ),
    docApply,
  );
  documentDialog.append(
    dialogHeader("Document size", documentDialog),
    field("Document preset", docPreset),
    docFields,
    el(
      "p",
      "Resize changes the canvas, not the artwork coordinates. New blank replaces the current canvas; Undo restores it. Presets cover page dimensions, not color profiles, bleed, or raster DPI.",
      "vs-help",
    ),
    docStatus,
    docActions,
  );

  const bedSize = el("select"),
    bedW = el("input"),
    bedH = el("input"),
    gcode = el("input", "", "vs-gcode-file");
  bedSize.append(option("", "Custom bed"));
  for (const [id, label] of documentPresets["Laser Cutters"])
    bedSize.append(option(id, label));
  for (const f of [bedW, bedH]) {
    f.type = "number";
    f.min = "1";
    f.max = "20000";
    f.step = "any";
  }
  bedSize.value = "falcon";
  bedW.value = "400";
  bedH.value = "415";
  gcode.type = "file";
  gcode.accept = ".gcode,.gc,.nc,.tap,.txt";
  gcode.hidden = true;
  const report = el("p", "", "vs-gcode-status");
  report.setAttribute("role", "status");
  const svgInfo = el("p", "", "vs-checkrow"),
    plot = doc.createElementNS(NS, "svg");
  plot.setAttribute("class", "vs-gcode-map");
  plot.setAttribute("role", "img");
  plot.setAttribute("aria-label", "G-code XY toolpath preview");
  let model = null,
    jobName = "",
    fileError = "",
    ticket = 0;
  const knownBed = () => [bedW.valueAsNumber, bedH.valueAsNumber];
  bedSize.onchange = () => {
    const r = namedSizes.get(bedSize.value);
    if (r) {
      bedW.value = r[2];
      bedH.value = r[3];
    }
    updatePrep();
  };
  bedW.oninput = bedH.oninput = () => {
    bedSize.value = "";
    updatePrep();
  };
  const loadJob = async (file) => {
    const t = ++ticket;
    if (!file) return;
    try {
      if (file.size > 2000000)
        throw Error("G-code preview is limited to 2 MB.");
      const next = parseGcode(await file.text());
      if (t !== ticket) return;
      model = next;
      jobName = file.name;
      fileError = "";
    } catch (e) {
      if (t !== ticket) return;
      fileError = e.message;
      model = null;
      jobName = file.name;
    }
    updatePrep();
  };
  gcode.onchange = () => {
    const file = gcode.files?.[0];
    gcode.value = "";
    if (file) loadJob(file);
  };
  function updatePrep() {
    const [w, h] = knownBed();
    plot.replaceChildren();
    const size = inspectLaser(svg).physical;
    svgInfo.textContent = size
      ? `SVG artboard: ${size.map(rounded).join(" × ")} mm${size[0] > w + 1e-6 || size[1] > h + 1e-6 ? " · larger than the selected bed" : ""}`
      : "SVG artboard has no explicit physical dimensions. Set mm or in under Document size.";
    report.dataset.error = "false";
    if (![w, h].every((n) => Number.isFinite(n) && n >= 1 && n <= 20000)) {
      report.textContent = "Set a valid bed width and height.";
      return;
    }
    const b = model?.bounds || { minX: 0, maxX: 0, minY: 0, maxY: 0 },
      x0 = Math.min(0, b.minX),
      y0 = Math.min(0, b.minY),
      x1 = Math.max(w, b.maxX),
      y1 = Math.max(h, b.maxY);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
    plot.setAttribute(
      "viewBox",
      `${x0 - pad} ${-y1 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`,
    );
    plot.append(
      overlayNode("rect", { x: 0, y: -h, width: w, height: h }, "vs-plot-bed"),
    );
    if (fileError) {
      report.dataset.error = "true";
      report.textContent = `${jobName} · ${fileError}`;
      return;
    }
    if (!model) {
      report.textContent =
        "Open a .gcode, .gc or .nc file to check the XY toolpath.";
      return;
    }
    const outside =
      b.minX < -0.00001 ||
      b.minY < -0.00001 ||
      b.maxX > w + 0.00001 ||
      b.maxY > h + 0.00001;
    const s = [[], []];
    for (const m of model.segments)
      s[m.mark ? 1 : 0].push(
        `M${rounded(m.x0)} ${rounded(-m.y0)}L${rounded(m.x)} ${rounded(-m.y)}`,
      );
    for (const [i, d] of s.entries())
      if (d.length)
        plot.append(
          overlayNode(
            "path",
            { d: d.join(" ") },
            i ? "vs-plot-mark" : "vs-plot-travel",
          ),
        );
    const assumption =
      !model.hasUnits || !model.hasDistance
        ? " · missing explicit units or positioning mode; assumed mm and absolute unless changed"
        : "";
    const range = model.segments.length
      ? ` · X ${rounded(b.minX)} to ${rounded(b.maxX)}, Y ${rounded(b.minY)} to ${rounded(b.maxY)} mm`
      : "";
    const verdict = outside
      ? " · movement outside the bed"
      : model.segments.length
        ? " · shown XY moves fit the selected bed"
        : " · no supported XY moves";
    report.dataset.error = String(outside || !!model.problem);
    report.textContent = `${jobName} · ${model.segments.length} moves${range}${verdict}${assumption}${model.problem ? " · partial preview: line " + model.problem.line + " — " + model.problem.message : ""}`;
  }
  function openPrep() {
    updatePrep();
    prep.showModal();
  }
  const prepSettings = el("div", "", "vs-prep-side"),
    prepFields = el("div", "", "vs-settinggrid"),
    prepPlot = el("div", "", "vs-prep-plot"),
    prepLayout = el("div", "", "vs-prep-layout");
  prepFields.append(
    field("Bed width (mm)", bedW),
    field("Bed height (mm)", bedH),
  );
  const prepActions = el("div", "", "vs-actions");
  prepActions.append(
    button("Open G-code", "open", () => gcode.click(), "Open G-code"),
    button(
      "Preview example",
      "samples",
      () => {
        ++ticket;
        model = parseGcode(
          "G21 G90\nG0 X30 Y30\nM4 S100\nG1 X150 Y30 F1200\nX150 Y110\nX30 Y110\nX30 Y30\nM5\nG0 X0 Y0\nM2",
        );
        jobName = "Illustrative path";
        fileError = "";
        updatePrep();
      },
      "Example",
    ),
  );
  const prepExport = el("div", "", "vs-actions");
  prepExport.append(
    button(
      "Check SVG geometry",
      "laser",
      () => {
        prep.close();
        openLaser();
      },
      "SVG preflight",
    ),
    button("Export SVG for laser software", "save", download, "Export SVG"),
  );
  prepSettings.append(
    field("Laser bed preset", bedSize),
    prepFields,
    prepActions,
    svgInfo,
    prepExport,
    gcode,
    el(
      "p",
      "Read-only linear XY preview. Uses the loaded file’s coordinates against a bed origin of 0,0; it does not simulate homing, offsets, dwell or machine behavior. Unsupported moves stop the preview.",
      "vs-help",
    ),
  );
  prepPlot.append(
    plot,
    el(
      "p",
      "Mint: commanded positive-power feed  ·  Gray: other travel",
      "vs-help",
    ),
    report,
  );
  prepLayout.append(prepSettings, prepPlot);
  prep.append(dialogHeader("Laser Prep", prep), prepLayout);
  function draw() {
    const copy = doc.importNode(mandalaDraft?.svg || svg, true);
    copy.classList.add("vs-graphic");
    copy.setAttribute("viewBox", artBox(svg).join(" "));
    copy.setAttribute("width", "100%");
    copy.setAttribute("height", "100%");
    function mark(n, path) {
      if (shapeTags.includes(n.localName) && n.localName !== "g") {
        const pp = patternPath(copy, path);
        n.dataset.vsPath = (pp && path[pp.length] > 0 ? pp : path).join(".");
        n.dataset.vsSourcePath = path.join(".");
        n.style.pointerEvents = "visiblePainted";
      }
      if (path.length && path.join(".") === selected.join("."))
        n.classList.add("vs-selected");
      [...n.children].forEach((child, i) => mark(child, [...path, i]));
    }
    mark(copy, []);
    if (ghost)
      try {
        const result = repeatSVG(svg, selected, settings()),
          key = selected.slice(0, -1),
          p = nodeAt(copy, key),
          old = nodeAt(svg, key).children.length,
          fresh = nodeAt(result.svg, key);
        for (const n of [...fresh.children].slice(old)) {
          const v = doc.importNode(n, true);
          v.removeAttribute("id");
          v.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
          v.classList.add("vs-ghost");
          p.append(v);
        }
      } catch (e) {
        note(e.message, true);
      }
    pressed(preview, liveRepeat);
    paper.replaceChildren(copy);
    graphic = copy;
    layout();
  }
  function render() {
    syncParamBounds();
    syncMandala();
    updateRepeatSummary();
    nameEl.textContent = name;
    nameEl.title = name;
    dims.textContent = `${svg.getAttribute("width") || "auto"} × ${svg.getAttribute("height") || "auto"} · ${nodes()} objects`;
    undo.disabled = !history.length;
    const fragment = doc.createDocumentFragment();
    function rows(node, path) {
      if (["title", "desc"].includes(node.localName)) return;
      const label = node.hasAttribute("data-vs-mandala")
        ? "Mandala"
        : path.length
          ? node.id || node.localName
          : "Document";
      const b = button(
        label,
        {
          svg: "file",
          rect: "rect",
          circle: "circle",
          ellipse: "circle",
          g: "layers",
        }[node.localName] || "select",
        () => choose(path),
        label,
      );
      b.classList.add("vs-layer");
      b.style.paddingInlineStart = 8 + Math.min(path.length, 4) * 10 + "px";
      pressed(b, path.join(".") === selected.join("."));
      fragment.append(b);
      if (node.hasAttribute("data-vs-mandala"))
        rows(node.firstElementChild.firstElementChild, [...path, 0, 0]);
      else [...node.children].forEach((child, i) => rows(child, [...path, i]));
    }
    const scroll = list.scrollTop;
    rows(svg, []);
    list.replaceChildren(fragment);
    list.scrollTop = scroll;
    const node = nodeAt(svg, selected),
      form = el("form", "", "vs-settinggrid");
    props.replaceChildren(
      el(
        "div",
        node.id || (selected.length ? node.localName : "Document"),
        "vs-object-title",
      ),
    );
    if (selected.length)
      props.append(
        button("Reset transform origin", "reset", resetOrigin, "Center pivot"),
      );
    const fields = new Map();
    if (selected.length) {
      let a = node;
      while (a && !a.hasAttribute("stroke-width")) a = a.parentElement;
      const inherit = a?.getAttribute("stroke-width") || "1";
      const numeric = Math.max(0, parseFloat(inherit) || 0);
      const stroke = el("div", "", "vs-stroke"),
        num = el("input"),
        range = el("input");
      num.type = "number";
      num.step = "any";
      num.min = "0";
      num.value = numeric;
      range.type = "range";
      range.min = "0";
      range.max = Math.max(10, numeric * 2);
      range.step = ".05";
      range.value = numeric;
      range.setAttribute("aria-label", "Stroke width slider");
      const unit = inherit.match(/[a-z%]+$/i)?.[0] || "";
      const live = (value) => {
        if (!Number.isFinite(value) || value < 0) return;
        const n = nodeAt(graphic, selected),
          pp = patternPath(graphic, selected);
        n?.setAttribute("stroke-width", value + unit);
        if (pp && selected.length > pp.length && selected[pp.length] === 0) {
          const pat = nodeAt(graphic, pp);
          for (const wrapper of [...pat.children].slice(1))
            nodeAt(wrapper, selected.slice(pp.length + 1))?.setAttribute(
              "stroke-width",
              value + unit,
            );
        }
      };
      const save = (value) => {
        if (!Number.isFinite(value) || value < 0) {
          draw();
          return;
        }
        const val = String(value) + unit;
        if (val !== node.getAttribute("stroke-width")) {
          commit(editSVG(svg, selected, "stroke-width", val));
          note("Stroke width " + val);
        }
      };
      range.oninput = () => {
        num.value = range.value;
        live(range.valueAsNumber);
      };
      num.oninput = () => {
        range.value = num.value;
        live(num.valueAsNumber);
      };
      range.onchange = () => save(range.valueAsNumber);
      num.onchange = () => save(num.valueAsNumber);
      const strokeMeta = el("div", "", "vs-param-meta");
      strokeMeta.append(
        field("Stroke width", num),
        resetControl("Stroke width", stroke, () => {
          if (node.hasAttribute("stroke-width")) {
            commit(editSVG(svg, selected, "stroke-width", ""));
            note("Stroke width reset to inherited value");
          }
        }),
      );
      stroke.append(strokeMeta, range);
      props.append(stroke);
    }
    const keys = [
      ...geometry
        .get(node.localName)
        .split(" ")
        .filter((k) => k && k !== "version"),
      ...(selected.length ? ["id", "fill", "stroke", "transform"] : []),
    ];
    for (const key of keys) {
      const input = el("input");
      input.type = "text";
      input.value = node.getAttribute(key) || "";
      const f = field(key, input);
      if (["transform", "d", "points", "viewBox", "id"].includes(key))
        f.classList.add("vs-wide");
      form.append(f);
      fields.set(key, input);
    }
    const saveFields = button(
      "Apply properties",
      "check",
      null,
      "Apply properties",
    );
    saveFields.type = "submit";
    saveFields.classList.add("vs-wide");
    form.append(saveFields);
    form.onsubmit = (e) => {
      e.preventDefault();
      try {
        let next = svg;
        for (const [key, input] of fields)
          if (input.value !== (node.getAttribute(key) || ""))
            next = editSVG(next, selected, key, input.value);
        if (next !== svg) {
          parseSVG(exportSVG(next));
          commit(next);
          note("Properties applied");
        }
      } catch (e) {
        note(e.message, true);
      }
    };
    props.append(form);
    setPanel(panel);
    draw();
  }
  const overlay = doc.createElementNS(NS, "svg");
  overlay.classList.add("vs-edit-overlay");
  overlay.setAttribute("aria-hidden", "true");
  stage.append(overlay);
  let activeNode = null;
  let customOrigin = null;
  const boxCenter = (b) => [b.x + b.width / 2, b.y + b.height / 2];
  function rotationOrigin(b) {
    return customOrigin?.path === nodeKey() ? customOrigin.point : boxCenter(b);
  }
  function resetOrigin() {
    customOrigin = null;
    displayOverlay();
    note("Transform origin centered");
    focus();
  }
  const nodeTools = el("div", "", "vs-node-tools vs-glass");
  nodeTools.setAttribute("role", "group");
  nodeTools.setAttribute("aria-label", "Curve and node actions");
  const nodeHint = el("span", "", "vs-node-hint");
  nodeHint.setAttribute("aria-live", "polite");
  function nodeCommand(label, caption, symbol, action) {
    const b = button(label, symbol, () => editActiveCurve(action), caption);
    nodeTools.append(b);
    return b;
  }
  const nodeType = ["Corner", "Smooth", "Symmetric"].map((kind) =>
    nodeCommand(`${kind} node`, kind, kind.toLowerCase(), (c, i) => [
      changeNode(c, i, kind.toLowerCase()),
      i,
    ]),
  );
  const nodeInsert = nodeCommand("Insert midpoint", "", "curveAdd", (c, i) => {
    const j = segmentPoints(c, i + 1) ? i + 1 : i;
    return [splitCurve(c, j, 0.5), j];
  });
  const nodeRemove = nodeCommand("Delete node", "", "curveRemove", (c, i) => [
    removeCurveNode(c, i),
    i - 1,
  ]);
  const nodeClose = nodeCommand(
    "Close or open subpath",
    "Close path",
    "curveClose",
    (c, i) => [toggleSubpath(c, i), i],
  );
  nodeTools.prepend(nodeHint);
  shell.append(nodeTools);
  const nodeKey = () => selected.join(".");
  function selectAnchor(index) {
    activeNode = { path: nodeKey(), index };
  }
  function activeIndex() {
    return activeNode?.path === nodeKey() ? activeNode.index : -1;
  }
  function syncNodeTools(curve) {
    nodeTools.hidden = tool !== "node" || !!mandalaDraft;
    const i = curve ? activeIndex() : -1,
      range = i >= 0 && subpathRange(curve, i);
    for (const b of nodeType) b.disabled = i < 0 || !nodeNeighbors(curve, i);
    nodeInsert.disabled =
      i < 0 || !(segmentPoints(curve, i + 1) || segmentPoints(curve, i));
    nodeRemove.disabled =
      i < 0 || !segmentPoints(curve, i) || !segmentPoints(curve, i + 1);
    nodeClose.disabled = !range || range.end - range.from < 2;
    nodeClose.lastElementChild.textContent = range?.closed
      ? "Open path"
      : "Close path";
    const hint = !curve
      ? "Select an SVG path"
      : !range
        ? "Select a node or double-click a segment"
        : `Node ${i - range.from + 1}`;
    if (nodeHint.textContent !== hint) nodeHint.textContent = hint;
  }
  function editActiveCurve(action) {
    try {
      const path = selected,
        i = activeIndex(),
        n = nodeAt(svg, path);
      if (tool !== "node" || i < 0 || n?.localName !== "path") return;
      const [next, j] = action(parseCurve(n.getAttribute("d") || ""), i);
      selectAnchor(j);
      commit(editSVG(svg, path, "d", curveText(next)), path);
      note("Curve edited");
      focus();
    } catch (error) {
      note(error.message, true);
    }
  }
  function insertAtPointer(event) {
    if (
      tool !== "node" ||
      mandalaDraft ||
      event.target.closest?.("[data-handle]")
    )
      return;
    const target = event.target.closest?.("[data-vs-path]");
    if (
      !target ||
      target.localName !== "path" ||
      canvasPath(target).join(".") !== nodeKey()
    )
      return;
    const n = nodeAt(svg, selected),
      matrix = target.getScreenCTM();
    if (!matrix || n?.localName !== "path") return;
    try {
      const curve = parseCurve(n.getAttribute("d") || "");
      let hit = null,
        best = 8;
      for (let j = 1; j < curve.length; j++) {
        const points = segmentPoints(curve, j)?.map(([x, y]) =>
          pt(matrix, x, y),
        );
        if (!points) continue;
        // Project on a short polyline to choose the split parameter. The actual split uses the original controls.
        let a = points[0];
        for (let sample = 1; sample <= 32; sample++) {
          let b = points.map((p) => [p.x, p.y]);
          for (let k = b.length - 1; k > 0; k--)
            b = b.slice(1).map((p, l) => lerpPoint(b[l], p, sample / 32));
          const [x, y] = b[0],
            dx = x - a.x,
            dy = y - a.y,
            len = dx * dx + dy * dy;
          const t = len
            ? Math.min(
                1,
                Math.max(
                  0,
                  ((event.clientX - a.x) * dx + (event.clientY - a.y) * dy) /
                    len,
                ),
              )
            : 0;
          const dist = Math.hypot(
              event.clientX - a.x - t * dx,
              event.clientY - a.y - t * dy,
            ),
            u = (sample - 1 + t) / 32;
          if (dist < best && u > 0.01 && u < 0.99) {
            best = dist;
            hit = [j, u];
          }
          a = { x, y };
        }
      }
      if (!hit) {
        note("Double-click a line or Bézier segment away from its endpoints.");
        return;
      }
      const next = splitCurve(curve, ...hit);
      selectAnchor(hit[0]);
      commit(editSVG(svg, selected, "d", curveText(next)));
      note("Node inserted");
    } catch (error) {
      note(error.message, true);
    }
  }
  const overlayNode = (tag, attrs, cls) => {
    const n = doc.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (cls) n.setAttribute("class", cls);
    return n;
  };
  const pt = (matrix, x, y) => new DOMPoint(x, y).matrixTransform(matrix);
  function canvasPath(target) {
    const path = (
      (tool === "node" && target.dataset.vsSourcePath) ||
      target.dataset.vsPath
    )
      .split(".")
      .map(Number);
    if (tool === "node") {
      const group = patternPath(svg, path);
      if (group && path[group.length] > 0)
        return [...group, 0, ...path.slice(group.length + 1)];
    }
    return path;
  }
  function displayOverlay() {
    if (
      !graphic ||
      !selected?.length ||
      mandalaDraft ||
      !["select", "node"].includes(tool)
    ) {
      syncNodeTools(null);
      overlay.replaceChildren();
      return;
    }
    const n = nodeAt(graphic, selected),
      nodeMatrix = n?.getScreenCTM?.(),
      overlayMatrix = overlay.getScreenCTM();
    if (!nodeMatrix || !overlayMatrix) {
      overlay.replaceChildren();
      return;
    }
    const map = overlayMatrix.inverse().multiply(nodeMatrix),
      drawAt = (x, y) => pt(map, x, y),
      items = doc.createDocumentFragment();
    const line = (a, b, cls) =>
      items.append(
        overlayNode("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, cls),
      );
    function handle(kind, x, y, extra = {}, radius = 4) {
      const p = drawAt(x, y),
        isCircle = kind === "control";
      const el = isCircle
        ? overlayNode(
            "circle",
            { cx: p.x, cy: p.y, r: radius },
            "vs-control-handle",
          )
        : overlayNode(
            "rect",
            {
              x: p.x - radius,
              y: p.y - radius,
              width: radius * 2,
              height: radius * 2,
            },
            kind === "anchor" ? "vs-anchor-handle" : "vs-resize-handle",
          );
      el.dataset.handle = kind;
      Object.assign(el.dataset, extra);
      items.append(el);
      return el;
    }
    if (tool === "node") {
      if (n.localName !== "path") {
        syncNodeTools(null);
        overlay.replaceChildren();
        return;
      }
      let curve;
      try {
        curve = parseCurve(n.getAttribute("d") || "");
      } catch {
        syncNodeTools(null);
        overlay.replaceChildren();
        return;
      }
      syncNodeTools(curve);
      const anchors = [],
        controls = [];
      let cursor = [0, 0],
        start = [0, 0];
      for (const [index, c] of curve.entries()) {
        if (c.k === "Z") {
          cursor = start;
          continue;
        }
        const end = c.v.slice(-2);
        if (c.k === "M") start = end;
        if (c.k === "C" || c.k === "Q") {
          const a = drawAt(...cursor),
            b = drawAt(...end),
            h = drawAt(c.v[0], c.v[1]);
          line(a, h, "vs-tangent");
          controls.push([index, 0]);
          if (c.k === "C") {
            line(b, drawAt(c.v[2], c.v[3]), "vs-tangent");
            controls.push([index, 2]);
          } else line(b, h, "vs-tangent");
        }
        if (
          c.k === "M" ||
          !samePoint(end, start) ||
          curve[index + 1]?.k !== "Z"
        )
          anchors.push([index, endSlot(c)]);
        cursor = end;
      }
      for (const [index, slot] of controls)
        handle("control", curve[index].v[slot], curve[index].v[slot + 1], {
          index,
          slot,
        });
      for (const [index, slot] of anchors) {
        const h = handle(
          "anchor",
          curve[index].v[slot],
          curve[index].v[slot + 1],
          { index, slot },
        );
        h.classList.toggle("vs-active-anchor", index === activeIndex());
      }
    } else {
      syncNodeTools(null);
      const b = n.getBBox();
      if (!b.width && !b.height) {
        overlay.replaceChildren();
        return;
      }
      const corners = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map(([x, y]) => drawAt(b.x + x * b.width, b.y + y * b.height));
      items.append(
        overlayNode(
          "polygon",
          { points: corners.map((p) => `${p.x},${p.y}`).join(" ") },
          "vs-selection-box",
        ),
      );
      const top = drawAt(b.x + b.width / 2, b.y),
        center = drawAt(b.x + b.width / 2, b.y + b.height / 2);
      let dx = top.x - center.x,
        dy = top.y - center.y;
      const length = Math.hypot(dx, dy);
      if (length) {
        dx /= length;
        dy /= length;
      } else dy = -1;
      const rot = { x: top.x + 20 * dx, y: top.y + 20 * dy };
      line(top, rot, "vs-selection-stem");
      const r = overlayNode(
        "circle",
        { cx: rot.x, cy: rot.y, r: 5 },
        "vs-rotate-handle",
      );
      r.dataset.handle = "rotate";
      items.append(r);
      for (const [ix, iy] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0.5, 0],
        [1, 0.5],
        [0.5, 1],
        [0, 0.5],
      ]) {
        if ((!b.width && ix !== 0.5) || (!b.height && iy !== 0.5)) continue;
        handle(
          "resize",
          b.x + ix * b.width,
          b.y + iy * b.height,
          { ix, iy },
          4.25,
        );
      }
      const resizing = gesture?.type === "resize",
        rotating = gesture?.type === "rotate";
      const p = drawAt(
        ...(resizing ? [gesture.ax, gesture.ay] : rotationOrigin(b)),
      );
      const marker = overlayNode(
        "g",
        { transform: `translate(${p.x} ${p.y})` },
        resizing ? "vs-resize-origin" : "vs-rotation-origin",
      );
      marker.append(
        overlayNode("circle", { r: 5 }, "vs-origin-ring"),
        overlayNode("path", { d: "M-8 0H8 M0 -8V8" }, "vs-origin-cross"),
      );
      if (!resizing) marker.dataset.handle = "pivot";
      if (!resizing && !rotating) {
        const title = overlayNode("title", {});
        title.textContent = "Transform origin — drag to set rotation pivot";
        marker.append(overlayNode("circle", { r: 9 }, "vs-pivot-hit"), title);
      } else {
        const label = overlayNode(
          "text",
          { x: p.x + 12, y: p.y - 9 },
          "vs-origin-label",
        );
        label.textContent = resizing ? "Fixed point" : "Rotation pivot";
        items.append(label);
      }
      items.append(marker);
    }
    overlay.replaceChildren(items);
  }
  function previewEdit(n, path, key, val) {
    n.setAttribute(key, val);
    const group = patternPath(graphic, path);
    if (group && path.length > group.length && path[group.length] === 0) {
      for (const wrapper of [...nodeAt(graphic, group).children].slice(1))
        nodeAt(wrapper, path.slice(group.length + 1))?.setAttribute(key, val);
    }
    displayOverlay();
  }
  function beginHandle(e, h) {
    const path = selected,
      n = nodeAt(graphic, path),
      matrix = n?.getScreenCTM?.();
    if (!matrix) return null;
    const g = {
      type: h.dataset.handle,
      path,
      n,
      x: e.clientX,
      y: e.clientY,
      transform: n.getAttribute("transform") || "",
      inverse: matrix.inverse(),
    };
    if (g.type === "pivot") {
      g.point = rotationOrigin(n.getBBox());
      g.start = pt(g.inverse, e.clientX, e.clientY);
      g.previousOrigin = customOrigin;
    } else if (g.type === "anchor" || g.type === "control") {
      try {
        g.curve = parseCurve(n.getAttribute("d") || "");
      } catch (err) {
        note(err.message, true);
        return null;
      }
      g.hit = { index: Number(h.dataset.index), slot: Number(h.dataset.slot) };
      g.start = pt(g.inverse, e.clientX, e.clientY);
      g.attr = "d";
      if (g.type === "anchor") {
        selectAnchor(g.hit.index);
        displayOverlay();
      }
    } else {
      const b = n.getBBox();
      g.attr = "transform";
      if (g.type === "resize") {
        const ix = Number(h.dataset.ix),
          iy = Number(h.dataset.iy);
        g.ax = b.x + (1 - ix) * b.width;
        g.ay = b.y + (1 - iy) * b.height;
        g.dx = ix === 0.5 ? 0 : (2 * ix - 1) * b.width;
        g.dy = iy === 0.5 ? 0 : (2 * iy - 1) * b.height;
        g.start = pt(g.inverse, e.clientX, e.clientY);
      } else {
        g.inverse = n.parentElement.getScreenCTM().inverse();
        g.center = pt(g.inverse.multiply(matrix), ...rotationOrigin(b));
        const start = pt(g.inverse, e.clientX, e.clientY);
        g.angle = Math.atan2(start.y - g.center.y, start.x - g.center.x);
      }
    }
    return g;
  }
  function updateHandle(g, e) {
    if (!g.value && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 1) return;
    const p = pt(g.inverse, e.clientX, e.clientY);
    if (g.type === "anchor" || g.type === "control") {
      const v = g.curve[g.hit.index].v,
        i = g.hit.slot;
      g.value = curveText(
        dragCurve(
          g.curve,
          g.hit,
          Number(rounded(v[i] + p.x - g.start.x)),
          Number(rounded(v[i + 1] + p.y - g.start.y)),
        ),
      );
    } else if (g.type === "resize") {
      let sx = g.dx ? Math.max(0.01, 1 + (p.x - g.start.x) / g.dx) : 1,
        sy = g.dy ? Math.max(0.01, 1 + (p.y - g.start.y) / g.dy) : 1;
      if (e.shiftKey) {
        const s = Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy;
        sx = sy = s;
      }
      g.value = `${g.transform ? g.transform + " " : ""}translate(${rounded(g.ax)} ${rounded(g.ay)}) scale(${rounded(sx)} ${rounded(sy)}) translate(${rounded(-g.ax)} ${rounded(-g.ay)})`;
    } else {
      let deg =
        ((Math.atan2(p.y - g.center.y, p.x - g.center.x) - g.angle) * 180) /
        Math.PI;
      deg = (((deg % 360) + 540) % 360) - 180;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      g.value = `rotate(${rounded(deg)} ${rounded(g.center.x)} ${rounded(g.center.y)})${g.transform ? " " + g.transform : ""}`;
    }
    previewEdit(g.n, g.path, g.attr, g.value);
  }

  const local = (event, node) =>
    new DOMPoint(event.clientX, event.clientY).matrixTransform(
      node.getScreenCTM().inverse(),
    );
  function addShape(tag, attrs) {
    const next = svg.cloneNode(true),
      shape = next.ownerDocument.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) shape.setAttribute(k, v);
    shape.setAttribute("fill", "none");
    shape.setAttribute("stroke", "#82e9ce");
    shape.setAttribute("stroke-width", rounded(artBox(svg)[2] / 340));
    next.append(shape);
    commit(next, [next.children.length - 1]);
    mode("select");
    note("Shape added");
  }
  function shapeAttrs(kind, a, b) {
    const x = Math.min(a.x, b.x),
      y = Math.min(a.y, b.y),
      w = Math.abs(b.x - a.x),
      h = Math.abs(b.y - a.y);
    return kind === "rect"
      ? { x: rounded(x), y: rounded(y), width: rounded(w), height: rounded(h) }
      : {
          cx: rounded(x + w / 2),
          cy: rounded(y + h / 2),
          rx: rounded(w / 2),
          ry: rounded(h / 2),
        };
  }
  stage.onpointerdown = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    focus();
    e.preventDefault();
    const p = e.target.closest?.("[data-vs-path]"),
      handle = e.target.closest?.("[data-handle]");
    if (space || tool === "hand" || e.button === 1) {
      gesture = {
        type: "pan",
        x: e.clientX,
        y: e.clientY,
        px: pan.x,
        py: pan.y,
      };
      stage.dataset.drag = "true";
    } else if (mandalaDraft) {
      note("Apply the mandala or switch tabs before drawing.");
      return;
    } else if (handle && ["select", "node"].includes(tool)) {
      gesture = beginHandle(e, handle);
      if (!gesture) return;
      if (gesture.type === "resize" || gesture.type === "rotate")
        displayOverlay();
    } else if (tool === "rect" || tool === "circle") {
      const kind = tool === "rect" ? "rect" : "ellipse",
        v = doc.createElementNS(NS, kind);
      v.classList.add("vs-sketch");
      graphic.append(v);
      gesture = { type: "draw", kind, at: local(e, graphic), v };
    } else if (p) {
      const path = canvasPath(p);
      if (tool !== "node" || path.join(".") !== nodeKey()) choose(path);
      const n = nodeAt(graphic, path),
        parent = n.parentElement;
      if (tool === "node") {
        if (n.localName === "path") {
          try {
            parseCurve(n.getAttribute("d") || "");
            note("Drag a square anchor or a round curve handle");
          } catch (err) {
            note(err.message, true);
          }
        } else note("Node tool edits SVG paths; use Select to resize shapes.");
        return;
      }
      gesture = {
        type: "move",
        path,
        n,
        parent,
        at: local(e, parent),
        transform: n.getAttribute("transform") || "",
        x: e.clientX,
        y: e.clientY,
      };
    } else {
      choose([]);
      return;
    }
    if (e.isTrusted) stage.setPointerCapture(e.pointerId);
  };
  stage.ondblclick = insertAtPointer;
  stage.onpointermove = (e) => {
    if (!gesture) return;
    const g = gesture;
    if (g.type === "pan") {
      pan.x = g.px + e.clientX - g.x;
      pan.y = g.py + e.clientY - g.y;
      layout();
    } else if (g.type === "draw") {
      g.attrs = shapeAttrs(g.kind, g.at, local(e, graphic));
      for (const [k, v] of Object.entries(g.attrs)) g.v.setAttribute(k, v);
    } else if (g.type === "pivot") {
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 1) return;
      const p = pt(g.inverse, e.clientX, e.clientY);
      g.moved = true;
      customOrigin = {
        path: nodeKey(),
        point: [g.point[0] + p.x - g.start.x, g.point[1] + p.y - g.start.y],
      };
      displayOverlay();
    } else if (g.attr) updateHandle(g, e);
    else if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 1 || g.value) {
      const p = local(e, g.parent);
      g.value = `translate(${rounded(p.x - g.at.x)} ${rounded(p.y - g.at.y)})${g.transform ? " " + g.transform : ""}`;
      previewEdit(g.n, g.path, "transform", g.value);
    }
  };
  stage.onpointerup = () => {
    const g = gesture;
    gesture = null;
    delete stage.dataset.drag;
    if (!g) return;
    if (g.type === "draw") {
      g.v.remove();
      if (
        g.attrs &&
        Number(g.attrs.width || g.attrs.rx) > 0 &&
        Number(g.attrs.height || g.attrs.ry) > 0
      )
        addShape(g.kind, g.attrs);
    }
    if (g.type === "move" && g.value) {
      commit(editSVG(svg, g.path, "transform", g.value), g.path);
      note("Shape moved");
    }
    if (g.attr && g.value) {
      commit(editSVG(svg, g.path, g.attr, g.value), g.path);
      note(
        g.attr === "d"
          ? "Curve edited"
          : g.type === "resize"
            ? "Shape resized"
            : "Shape rotated",
      );
    } else if (g.type === "resize" || g.type === "rotate") displayOverlay();
    if (g.type === "pivot" && g.moved)
      note("Rotation pivot moved · artwork unchanged");
  };
  stage.onpointercancel = () => {
    if (gesture?.type === "pivot") customOrigin = gesture.previousOrigin;
    gesture = null;
    delete stage.dataset.drag;
    draw();
  };
  stage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey)
        zoomBy(Math.exp(-e.deltaY * 0.008), { x: e.clientX, y: e.clientY });
      else {
        pan.x -= e.shiftKey ? e.deltaY : e.deltaX;
        pan.y -= e.shiftKey ? 0 : e.deltaY;
        layout();
      }
    },
    { passive: false },
  );
  const wheelValues = "input[type=range],input[type=number]";
  function wheelControl(e) {
    if (!e.deltaY || e.ctrlKey || e.metaKey || e.altKey || !e.cancelable)
      return;
    const row = e.target.closest?.(
      ".vs-param,.vs-stroke,.vs-field,.vs-pref-row",
    );
    const input =
      row?.querySelector("input[type=range]") ||
      e.target.closest?.(wheelValues) ||
      row?.querySelector(wheelValues);
    if (!input || input.disabled || input.readOnly) return;
    const direction = e.deltaY < 0 ? 1 : -1,
      before = input.value;
    e.preventDefault();
    if (input.step === "any") {
      const current = input.valueAsNumber;
      const min = input.min === "" ? -Infinity : Number(input.min),
        max = input.max === "" ? Infinity : Number(input.max);
      const next = Math.min(
        max,
        Math.max(min, (Number.isFinite(current) ? current : 0) + direction),
      );
      if (Number.isFinite(next)) input.value = rounded(next);
    } else if (direction > 0) input.stepUp();
    else input.stepDown();
    if (input.value !== before) {
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      input.dispatchEvent(new win.Event("change", { bubbles: true }));
    }
  }
  root.addEventListener("wheel", wheelControl, { passive: false });
  root.addEventListener("keydown", keys);
  root.addEventListener("keyup", keyup);
  stage.onblur = () => {
    space = false;
    delete stage.dataset.space;
  };
  function keys(e) {
    if (
      !prefs.shortcuts ||
      gesture ||
      settingsDialog.open ||
      laserDialog.open ||
      documentDialog.open ||
      prep.open ||
      e.defaultPrevented ||
      e.isComposing ||
      e.target.closest?.(
        "input,select,textarea,[contenteditable]:not([contenteditable=false]),dialog",
      )
    )
      return;
    if (e.altKey) return;
    const buttonTarget = e.target.closest?.("button");
    if (e.code === "Space" && !buttonTarget && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      space = true;
      stage.dataset.space = "true";
      return;
    }
    if (e.key === "Enter" && buttonTarget) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (
      k.startsWith("Arrow") &&
      (e.target !== stage || tool !== "node" || activeIndex() < 0)
    )
      return;
    const shifted = e.shiftKey && (/^[a-z]$/.test(k) || k.startsWith("Arrow"));
    const command =
      e.ctrlKey || e.metaKey
        ? !e.shiftKey && k === "z"
          ? commands.get("mod+z")
          : null
        : commands.get(shifted ? "shift+" + k : k);
    if (!command) return;
    e.preventDefault();
    if (!e.repeat || k === "+" || k === "=" || k === "-") command();
  }
  function keyup(e) {
    if (e.code === "Space") {
      space = false;
      delete stage.dataset.space;
    }
  }
  const guide = el("dialog", "", "vs-dialog vs-help-window"),
    guideTabs = el("nav", "", "vs-guide-tabs"),
    quick = el("section", "", "vs-quickstart"),
    cheat = el("section", "", "vs-shortcut-list");
  guide.setAttribute("aria-label", "Vector Studio guide");
  let guideReturn = null,
    guidePosition = null,
    guideDrag = null;
  function toggleGuide() {
    if (guide.open) {
      endGuideDrag();
      const old = guideReturn;
      if (guide.contains(doc.activeElement))
        (old?.isConnected ? old : stage).focus({ preventScroll: true });
      guide.close();
      helpButton.setAttribute("aria-expanded", "false");
      return;
    }
    guideReturn = doc.activeElement;
    showGuide();
    quickTab.focus({ preventScroll: true });
  }
  function showGuide() {
    guide.show();
    helpButton.setAttribute("aria-expanded", "true");
    fitGuide();
  }
  function placeGuide(x, y) {
    const bound = (v, max) => Math.min(Math.max(0, max), Math.max(0, v));
    guidePosition = {
      x: bound(x, shell.clientWidth - guide.offsetWidth),
      y: bound(y, shell.clientHeight - guide.offsetHeight),
    };
    Object.assign(guide.style, {
      left: guidePosition.x + "px",
      top: guidePosition.y + "px",
      right: "auto",
    });
  }
  function fitGuide() {
    if (guide.open && guidePosition)
      placeGuide(guidePosition.x, guidePosition.y);
  }
  function showGuideTab(tab) {
    quick.hidden = tab !== "quick";
    cheat.hidden = tab !== "keys";
    pressed(quickTab, !quick.hidden);
    pressed(shortcutTab, !cheat.hidden);
    fitGuide();
  }
  const quickTab = button(
      "Quick start",
      null,
      () => showGuideTab("quick"),
      "Quick start",
    ),
    shortcutTab = button(
      "Keyboard shortcuts",
      null,
      () => showGuideTab("keys"),
      "Keyboard shortcuts",
    );
  guideTabs.setAttribute("aria-label", "Guide sections");
  guideTabs.append(quickTab, shortcutTab);
  function workflow(title, description) {
    const row = el("div", "", "vs-workflow");
    row.append(el("strong", title), el("p", description));
    return row;
  }
  quick.append(
    workflow(
      "1. Draw or open an SVG",
      "Press 1–5 to switch tools and Q/W to step through objects or nodes. In Select (1), drag the gold crosshair to move the rotation pivot. In Node (2), double-click a segment to add a node, or use the floating curve controls.",
    ),
    workflow(
      "2. Build a pattern",
      "Select a shape or group and open Mandala. Change petal count and rings, then Apply. Use Edit seed to change every petal at once. For step-by-step duplicates, use Repeat.",
    ),
    workflow(
      "3. Export a copy",
      "Export keeps the artwork as SVG shapes, not a live mandala project. Use Document size to set the artboard. Laser Prep checks SVG and previews an existing G-code file; verify the final job in your laser software.",
    ),
  );
  function openInspector(tab) {
    if (right.hidden) setSidebar("right", true);
    setPanel(tab);
  }
  function toggleRail(side) {
    setSidebar(side, panelButtons[side].panel.hidden);
    focus();
  }
  function stepSelection(direction, objectsOnly = false) {
    const n = nodeAt(svg, selected);
    if (!objectsOnly && tool === "node" && n?.localName === "path") {
      try {
        const c = parseCurve(n.getAttribute("d") || ""),
          indices = [];
        let start = null;
        for (const [i, s] of c.entries()) {
          if (s.k === "Z") continue;
          const end = anchorPoint(s);
          if (s.k === "M") start = end;
          if (
            s.k !== "M" &&
            start &&
            c[i + 1]?.k === "Z" &&
            samePoint(end, start)
          )
            continue;
          indices.push(i);
        }
        if (indices.length) {
          const j = indices.indexOf(activeIndex());
          selectAnchor(
            indices[
              j < 0
                ? direction > 0
                  ? 0
                  : indices.length - 1
                : (j + direction + indices.length) % indices.length
            ],
          );
          displayOverlay();
          focus();
          return;
        }
      } catch (error) {
        note(error.message, true);
        return;
      }
    }
    const paths = [];
    function walk(node, path) {
      if (path.length && shapeTags.includes(node.localName)) paths.push(path);
      if (node.hasAttribute("data-vs-mandala"))
        walk(node.firstElementChild.firstElementChild, [...path, 0, 0]);
      else [...node.children].forEach((child, i) => walk(child, [...path, i]));
    }
    walk(svg, []);
    if (!paths.length) return;
    const j = paths.findIndex((p) => p.join(".") === nodeKey());
    choose(
      paths[
        j < 0
          ? direction > 0
            ? 0
            : paths.length - 1
          : (j + direction + paths.length) % paths.length
      ],
    );
    list
      .querySelector("[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest" });
    focus();
  }
  function nudgeAnchor(dx, dy) {
    editActiveCurve((c, i) => {
      const [x, y] = anchorPoint(c[i]);
      return [
        dragCurve(c, { index: i, slot: endSlot(c[i]) }, x + dx, y + dy),
        i,
      ];
    });
  }
  const shortcuts = [
    ["Tools", "1", "Select and transform", "1", () => mode("select")],
    ["Tools", "2", "Edit curve nodes", "2", () => mode("node")],
    ["Tools", "3", "Pan tool", "3", () => mode("hand")],
    ["Tools", "4", "Draw rectangle", "4", () => mode("rect")],
    ["Tools", "5", "Draw ellipse", "5", () => mode("circle")],
    [
      "Navigate",
      "Q / W",
      "Previous / next object or node",
      "q",
      () => stepSelection(-1),
    ],
    ["Navigate", "", "", "w", () => stepSelection(1)],
    [
      "Navigate",
      "Shift Q/W",
      "Previous / next object in any mode",
      "shift+q",
      () => stepSelection(-1, true),
    ],
    ["Navigate", "", "", "shift+w", () => stepSelection(1, true)],
    ["Navigate", "A", "Toggle Layers", "a", () => toggleRail("left")],
    ["Navigate", "S", "Toggle Inspector", "s", () => toggleRail("right")],
    [
      "Navigate",
      "Esc",
      "Clear selection",
      "Escape",
      () => {
        ghost = false;
        choose([]);
        mode("select");
      },
    ],
    ["Curves", "C", "Corner node", "c", () => nodeType[0].click()],
    ["Curves", "Shift C", "Smooth node", "shift+c", () => nodeType[1].click()],
    [
      "Curves",
      "Shift B",
      "Symmetric handles",
      "shift+b",
      () => nodeType[2].click(),
    ],
    ["Curves", "B", "Open / close subpath", "b", () => nodeClose.click()],
    ["Curves", "X", "Delete node", "x", () => nodeRemove.click()],
    [
      "Curves",
      "Arrows",
      "Nudge active node (Shift: ×10)",
      "ArrowLeft",
      () => nudgeAnchor(-1, 0),
    ],
    ["Edit", "Z / Ctrl Z", "Undo", "z", () => undo.click()],
    ["Edit", "", "", "mod+z", () => undo.click()],
    ["Edit", "R", "Open Repeat", "r", () => openInspector("repeat")],
    ["Edit", "T", "Open Mandala", "t", () => openInspector("mandala")],
    ["Edit", "Enter", "Apply repeat", "Enter", applyRepeat],
    ["Canvas", "Space + drag", "Temporarily pan", "Space", null],
    ["Canvas", "+ / −", "Zoom in / out", "+", () => zoomBy(1.2)],
    ["Canvas", "", "", "-", () => zoomBy(1 / 1.2)],
    ["Canvas", "F", "Fit canvas", "f", fit],
    [
      "Canvas",
      "G",
      "Toggle grid",
      "g",
      () => {
        prefs.grid = !prefs.grid;
        gridPref.checked = prefs.grid;
        savePrefs();
      },
    ],
    ["Files & help", "Shift E", "Open SVG", "shift+e", () => upload.click()],
    ["Files & help", "E", "Export SVG copy", "e", exportAction],
    ["Files & help", "D", "Document size", "d", openDocument],
    ["Files & help", "Shift G", "Laser Prep", "shift+g", openPrep],
    ["Files & help", ",", "Settings", ",", () => settingsDialog.showModal()],
    ["Files & help", "?", "Toggle guide", "?", toggleGuide],
  ];
  const commands = new Map(
    shortcuts.filter((row) => row[4]).map((row) => [row[3], row[4]]),
  );
  for (const [alias, key] of Object.entries({
    "=": "+",
    v: "1",
    n: "2",
    h: "3",
    o: "5",
    l: "a",
    i: "s",
    p: "r",
    m: "t",
    0: "f",
    u: "shift+e",
    k: "shift+g",
  }))
    commands.set(alias, commands.get(key));
  for (const [key, dx, dy] of [
    ["ArrowLeft", -1, 0],
    ["ArrowRight", 1, 0],
    ["ArrowUp", 0, -1],
    ["ArrowDown", 0, 1],
  ]) {
    commands.set(key, () => nudgeAnchor(dx, dy));
    commands.set("shift+" + key, () => nudgeAnchor(dx * 10, dy * 10));
  }
  const groups = new Map();
  for (const [group, badge, label] of shortcuts) {
    if (!badge) continue;
    if (!groups.has(group)) {
      const block = el("div", "", "vs-keys-block");
      block.append(el("h3", group));
      cheat.append(block);
      groups.set(group, block);
    }
    const row = el("div", "", "vs-key-row");
    row.append(el("span", label), el("kbd", badge));
    groups.get(group).append(row);
  }
  const guideHeader = el("div", "", "vs-dialog-head vs-guide-drag");
  guideHeader.title = "Drag to move the guide";
  const guideTitle = el("h2", "Vector Studio guide");
  guideTitle.tabIndex = 0;
  guideTitle.title = "Use arrow keys to move the guide";
  guideTitle.onkeydown = (e) => {
    const step = e.shiftKey ? 32 : 8,
      delta = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[e.key];
    if (!delta) return;
    e.preventDefault();
    placeGuide(guide.offsetLeft + delta[0], guide.offsetTop + delta[1]);
  };
  guideHeader.append(guideTitle, button("Close Guide", "close", toggleGuide));
  function endGuideDrag() {
    if (!guideDrag) return;
    guideDrag.listeners.abort();
    guideDrag = null;
    delete guideHeader.dataset.dragging;
  }
  guideHeader.onpointerdown = (e) => {
    if (e.button !== 0 || guideDrag || e.target.closest?.("button")) return;
    const box = shell.getBoundingClientRect(),
      listeners = new AbortController();
    const drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      left: guide.offsetLeft,
      top: guide.offsetTop,
      sx: shell.clientWidth / (box.width || 1),
      sy: shell.clientHeight / (box.height || 1),
      listeners,
    };
    guideDrag = drag;
    guideHeader.dataset.dragging = "true";
    e.preventDefault();
    guideHeader.setPointerCapture(e.pointerId);
    const opts = { signal: listeners.signal, capture: true };
    win.addEventListener(
      "pointermove",
      (p) => {
        if (p.pointerId === drag.id)
          placeGuide(
            drag.left + (p.clientX - drag.x) * drag.sx,
            drag.top + (p.clientY - drag.y) * drag.sy,
          );
      },
      opts,
    );
    for (const type of ["pointerup", "pointercancel"])
      win.addEventListener(
        type,
        (p) => {
          if (p.pointerId === drag.id) endGuideDrag();
        },
        opts,
      );
    win.addEventListener("blur", endGuideDrag, opts);
  };
  const startupRow = el("label", "", "vs-guide-startup"),
    startupCheck = el("input");
  startupCheck.type = "checkbox";
  startupCheck.setAttribute("aria-label", "Show on startup");
  startupCheck.checked = prefs.guideOnStartup;
  startupCheck.onchange = () => {
    prefs.guideOnStartup = startupCheck.checked;
    savePrefs();
  };
  startupRow.append(startupCheck, el("span", "Show on startup"));
  guide.append(guideHeader, guideTabs, quick, cheat, startupRow);
  showGuideTab("quick");
  guide.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || (prefs.shortcuts && e.key === "?")) {
      e.preventDefault();
      e.stopPropagation();
      toggleGuide();
    }
  });

  shell.append(
    stage,
    header,
    left,
    right,
    panelButtons.left.edge,
    panelButtons.right.edge,
    footer,
    settingsDialog,
    laserDialog,
    documentDialog,
    prep,
    guide,
  );
  root.replaceChildren(style, shell);
  applyPrefs();
  const showSidebars = root.clientWidth >= 650;
  setSidebar("left", showSidebars);
  setSidebar("right", showSidebars);
  mode("select");
  rosette();
  if (prefs.guideOnStartup) {
    guideReturn = stage;
    showGuide();
    focus();
  }
  const ro = new ResizeObserver(() => {
    layout();
    fitGuide();
  });
  ro.observe(stage);
  ro.observe(guide);
  return () => {
    ++epoch;
    endGuideDrag();
    ro.disconnect();
    root.removeEventListener("wheel", wheelControl);
    root.removeEventListener("keydown", keys);
    root.removeEventListener("keyup", keyup);
    root.replaceChildren();
    root.classList.remove("vector-studio");
  };
}
// CORE END
function Studio() {
  const ref = useRef(null);
  useEffect(() => mountStudio(ref.current), []);
  return createElement("div", {
    ref,
    style: { height: "100%", minHeight: 0, overflow: "auto" },
  });
}
export default {
  id: "vector-studio",
  name: "Vector Studio",
  register(ctx) {
    const path = "/vector-studio";
    ctx.register({
      id: "page",
      area: ROUTES_AREA,
      data: { path },
      render: () => createElement(Studio),
    });
    ctx.register({
      id: "nav",
      area: SIDEBAR_NAV_AREA,
      data: { path, label: "Vector Studio", codicon: "symbol-color" },
    });
    ctx.register({
      id: "open",
      area: PALETTE_AREA,
      data: {
        id: "vector-studio.open",
        label: "Open Vector Studio",
        keywords: ["svg", "vector", "laser"],
        run: () => host.navigate(path),
      },
    });
  },
};
