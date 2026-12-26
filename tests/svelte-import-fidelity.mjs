import assert from "node:assert/strict";
import { query, stage, withChromium } from "./svelte-harness.mjs";

// Every case opens like Chromium draws it, or names what is missing.
const N = 'xmlns="http://www.w3.org/2000/svg"';
const R = `<svg ${N} width="100mm" height="100mm" viewBox="0 0 100 100"`;
const cases = {
  control: `${R}><style>.a{fill:red}</style><rect class="a" x="10" y="10" width="30" height="30"/></svg>`,
  symbolNoSize: `${R}><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol><use href="#s"/></svg>`,
  symbolSized: `${R}><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol><use href="#s" x="5" y="5" width="50" height="50"/></svg>`,
  usePercentXY: `${R}><defs><rect id="r" width="20" height="20"/></defs><use href="#r" x="50%" y="50%"/></svg>`,
  nestedNoSize: `${R}><svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg></svg>`,
  nestedPercent: `${R}><svg width="50%" height="50%" viewBox="0 0 10 10"><rect width="10" height="10"/></svg></svg>`,
  percentChildInNested: `${R}><svg x="10" y="10" width="20" height="20"><rect width="100%" height="100%"/></svg></svg>`,
  useSvgXY: `${R}><defs><svg id="s" x="5" y="5" width="20" height="20" viewBox="0 0 10 10"><rect width="10" height="10"/></svg></defs><use href="#s"/></svg>`,
  cssGeom: `${R}><circle cx="50" cy="50" style="r:30px"/><rect width="5" height="5"/></svg>`,
  cssGeomClass: `${R}><style>.k{width:60px;height:60px;x:20px;y:20px}</style><rect class="k"/><rect width="5" height="5"/></svg>`,
  cssD: `${R}><path style="d:path('M0 0H80V80H0Z')"/><rect width="5" height="5" style="fill:red"/></svg>`,
  rootCssSize: `<svg ${N} viewBox="0 0 100 100" style="width:100mm;height:100mm"><rect width="50" height="50"/></svg>`,
  paintOrderInherit: `${R}><g style="paint-order:stroke"><rect x="20" y="20" width="60" height="60" fill="red" stroke="blue" stroke-width="20"/></g></svg>`,
  switchFO: `${R}><rect width="5" height="5"/><switch><foreignObject width="80" height="80"><div xmlns="http://www.w3.org/1999/xhtml" style="background:red;height:80px">x</div></foreignObject></switch></svg>`,
  visInherit: `${R}><rect width="5" height="5"/><g visibility="hidden"><rect visibility="inherit" width="80" height="80"/></g></svg>`,
  cssNest: `${R}><style>g{rect{fill:red}}</style><g><rect width="80" height="80"/></g></svg>`,
  cssLayer: `${R}><style>@layer a{rect{fill:red}}</style><rect width="80" height="80"/></svg>`,
  varWidth: `${R}><style>rect{--w:20;stroke-width:var(--w)}</style><rect x="20" y="20" width="60" height="60" fill="none" stroke="red"/></svg>`,
  emWidth: `${R}><rect x="20" y="20" width="60" height="60" fill="none" stroke="red" style="font-size:40px;stroke-width:.5em"/></svg>`,
  specNot: `${R}><style>rect:not(#zz){fill:red}.a.b.c{fill:blue}</style><rect class="a b c" width="80" height="80"/></svg>`,
  specWhere: `${R}><style>:where(#q){fill:red}rect{fill:blue}</style><rect id="q" width="80" height="80"/></svg>`,
  specAttr: `${R}><style>[fill="#112233"]{fill:red}.a.b{fill:blue}</style><rect class="a b" fill="#112233" width="80" height="80"/></svg>`,
  transformNone: `${R}><rect width="30" height="30" transform="translate(50 50)" style="transform:none"/></svg>`,
  gradGroup: `${R}><linearGradient id="g"><stop stop-color="red"/></linearGradient><g fill="url(#g)"><rect width="80" height="80"/></g></svg>`,
  gradClass: `${R}><style>.s{stop-color:#f00}</style><linearGradient id="g"><stop class="s"/><stop offset="1" class="s"/></linearGradient><rect fill="url(#g)" width="80" height="80"/></svg>`,
  gradTransparent: `${R}><linearGradient id="g"><stop stop-color="red" stop-opacity="0"/><stop offset="1" stop-color="red" stop-opacity="0"/></linearGradient><rect fill="url(#g)" width="80" height="80"/></svg>`,
  curColor: `${R} color="red"><g fill="currentColor"><g color="blue"><rect width="80" height="80"/></g></g></svg>`,
  rootAttrs: `${R} style="fill:none;stroke:red;stroke-width:9;opacity:.5"><rect x="20" y="20" width="60" height="60"/></svg>`,
  rootTransform: `${R} transform="scale(.5)" style="fill:red"><rect x="20" y="20" width="60" height="60"/></svg>`,
  importCss: `${R}><style>@import url("x.css");</style><rect width="80" height="80"/></svg>`,
  iccColor: `${R}><rect width="80" height="80" style="fill:#ff0000 icc-color(a,0,1,1,0)"/></svg>`,
  iccAttr: `${R}><rect width="80" height="80" fill="#ff0000 icc-color(a,0,1,1,0)"/></svg>`,
  oklch: `${R}><rect width="80" height="80" style="fill:oklch(60% .2 30)"/></svg>`,
  hslDeg: `${R}><rect width="80" height="80" fill="hsl(120deg 50% 50%)"/></svg>`,
  rootVisHidden: `${R} style="visibility:hidden"><rect width="80" height="80"/><rect width="20" height="20" visibility="visible"/></svg>`,
  importantOrder: `${R}><style>rect{fill:red!important}#a{fill:blue}</style><rect id="a" style="fill:lime" width="80" height="80"/></svg>`,
  markerGroup: `${R}><marker id="m" markerWidth="5" markerHeight="5"><rect width="5" height="5"/></marker><g style="marker:url(#m)"><path d="M10 10H50V50" stroke="red"/></g></svg>`,
  textRef: `${R}><rect width="5" height="5"/><g><text y="50" font-size="40">Hi</text></g></svg>`,
  bgRoot: `${R} style="background:red"><rect width="5" height="5"/></svg>`,
  dashPct: `${R}><style>line{stroke:red;stroke-width:5%}</style><line x1="0" y1="50%" x2="100%" y2="50%"/></svg>`,
  useNestedColor: `${R}><defs><g id="i"><path d="M0 0H40V40H0Z" fill="currentColor"/></g></defs><use href="#i" color="red"/><use href="#i" x="50" style="color:blue"/></svg>`,
  useSymPar: `${R}><symbol id="s" viewBox="0 0 10 20" preserveAspectRatio="xMaxYMin slice" overflow="visible"><rect width="10" height="20"/></symbol><use href="#s" width="40" height="40" x="40" y="10"/></svg>`,
  useOfUseHidden: `${R}><g style="display:none"><rect id="r" width="50" height="50"/></g><use href="#r" x="20" y="20"/></svg>`,
  widthPercent: `<svg ${N} width="100%" height="100%" viewBox="0 0 100 100"><rect width="50" height="50"/></svg>`,

  cssTransformOrigin: `${R}><style>.t{transform:rotate(45deg) scale(.5);transform-origin:50px 50px}</style><rect class="t" x="20" y="20" width="60" height="60" fill="red"/></svg>`,
  cssTransformBox: `${R}><rect x="60" y="20" width="30" height="60" fill="red" style="transform-box:fill-box;transform-origin:center;transform:rotate(90deg)"/></svg>`,
  specIs: `${R}><style>:is(#none,rect){fill:red}rect.k{fill:blue}</style><rect class="k" width="80" height="80"/></svg>`,
  mediaPrint: `${R}><style>@media print{rect{fill:red}}@supports (fill:red){rect{stroke:blue;stroke-width:9}}</style><rect x="20" y="20" width="60" height="60"/></svg>`,
  useKeepsOrigin: `${R}><style>defs .k{fill:red}g .k{stroke:blue}</style><defs><rect id="r" class="k" width="40" height="40" stroke-width="9"/></defs><g stroke="lime"><use href="#r" x="30" y="30"/></g></svg>`,
  useViewportPercent: `${R}><symbol id="s"><rect width="50%" height="50%" fill="red"/></symbol><use href="#s" x="10" y="10" width="40" height="80"/></svg>`,
  emptyViewport: `${R}><rect width="20" height="20"/><svg width="0" viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/></svg></svg>`,
  gradInUse: `${R}><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x2="100%"><stop stop-color="red"/><stop offset="1" stop-color="hsl(240deg 100% 50%)"/></linearGradient><rect id="r" width="80" height="80" fill="url(#g)"/></defs><use href="#r" x="10" y="10"/></svg>`,
  animated: `${R}><rect width="50" height="50" fill="red"><set attributeName="fill" to="blue" begin="9s"/></rect></svg>`,
};
/** What the dialog has to name; the pixels may differ then. */
const lossy = {
  symbolNoSize: /clipping/,
  symbolSized: /clipping/,
  nestedNoSize: /clipping/,
  nestedPercent: /clipping/,
  percentChildInNested: /clipping/,
  useSvgXY: /clipping/,
  useViewportPercent: /clipping/,
  emptyViewport: /clipping/,
  paintOrderInherit: /custom paint order/,
  switchFO: /embedded HTML/,
  importCss: /linked external content/,
  markerGroup: /line markers/,
  textRef: /text/,
  bgRoot: /page background/,
  animated: /animation/,
  useKeepsOrigin: null, // Chromium drops `defs .k` in reused shapes; SVG 2 keeps it.
  iccAttr: null, // Chromium ignores the paint; SVG 1.1 asks for its sRGB color.
};
/** Named, but the visible result still has to match. */
const exact = new Set([
  "symbolNoSize",
  "symbolSized",
  "nestedNoSize",
  "nestedPercent",
  "percentChildInNested",
  "useSvgXY",
  "useViewportPercent",
  "emptyViewport",
  "importCss",
  "animated",
]);

await withChromium(async (page) => {
  const { click, frames, markup, open, run, waitFor } = page;
  const dialog = 'dialog[aria-label="Unsupported SVG content"][open]';
  await open();
  const failures = [];
  for (const [name, source] of Object.entries(cases)) {
    await run(
      `(()=>{const t=new DataTransfer();t.items.add(new File([${JSON.stringify(source)}],'${name}.svg',{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t}))})()`,
    );
    const opened = `${query(".filename")}.textContent==='${name}.svg'`;
    const state = await waitFor(
      () =>
        run(
          `${opened}?'open':${query(dialog)}?.innerText||(${query(".status")}.className.includes('error')?'error: '+${query(".status")}.textContent:'')`,
        ),
      name,
    );
    if (state !== "open") {
      if (state.startsWith("error")) {
        failures.push(`${name}: ${state}`);
        continue;
      }
      await click(`${dialog} .workflow-primary`);
      await waitFor(() => run(opened), `${name} opens`);
      await frames();
    }
    if (lossy[name] ? !lossy[name].test(state) : state !== "open")
      failures.push(`${name}: listed ${JSON.stringify(state)}`);
    if (name in lossy && !exact.has(name)) continue;
    const different = await run(`(async()=>{
      const draw=async(text)=>{const i=new Image();i.src=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}));await i.decode();const c=document.createElement('canvas');c.width=c.height=400;const g=c.getContext('2d');g.drawImage(i,0,0,400,400);return g.getImageData(0,0,400,400).data};
      const a=await draw(${JSON.stringify(source)}),b=await draw(${JSON.stringify(await markup())});
      let n=0;for(let i=0;i<a.length;i+=4)if([0,1,2,3].some(k=>Math.abs(a[i+k]-b[i+k])>40))n++;return n})()`);
    if (different > 40)
      failures.push(`${name}: ${different} pixels differ\n${await markup()}`);
  }
  assert.equal(await run("document.querySelectorAll('iframe').length"), 0);
  assert.deepEqual(failures, [], failures.join("\n"));
});
console.log(
  `PASS import fidelity: ${Object.keys(cases).length} CSS, viewport, reuse and gradient cases match Chromium or name the loss`,
);
