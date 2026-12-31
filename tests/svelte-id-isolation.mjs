import assert from "node:assert/strict";
import { artwork, button, query, withChromium } from "./svelte-harness.mjs";

// Artwork is part of the host page. Its IDs must not shadow the host's, or the
// other way round, but stay as they are in exports.
const ns = 'xmlns="http://www.w3.org/2000/svg"';
const gradient = (id, color) =>
  `<defs><linearGradient id="${id}"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>`;
const source = `<svg ${ns} id="host-root" width="40mm" height="40mm" viewBox="0 0 40 40"><rect id="host-portal" width="40" height="40" fill="url(#host-paint)" stroke="url(#host-paint)"/><g id="unusedGlobal"><circle id="nested" r="4"/></g>${gradient("host-paint", "#ff0000")}</svg>`;
const host = (id) =>
  `<svg ${ns} id="${id}" width="20" height="20" style="position:fixed;z-index:9;top:0;left:0">${gradient("host-paint", "#0000ff")}<rect width="20" height="20" fill="url(#host-paint)"/></svg>`;

await withChromium(async ({ click, download, drop, open, run, send }) => {
  await open();
  /** Color in the middle of an element, from a real screenshot. */
  const color = async (selector) => {
    const [x, y] = await run(
      `(()=>{const r=${query(selector)}.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`,
    );
    const { data } = await send("Page.captureScreenshot", {
      format: "png",
      clip: { x, y, width: 1, height: 1, scale: 1 },
    });
    return run(
      `(async()=>{const i=new Image();i.src='data:image/png;base64,${data}';await i.decode();const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d');g.drawImage(i,0,0);return Array.from(g.getImageData(0,0,1,1).data.slice(0,3))})()`,
    );
  };
  for (const place of ["afterbegin", "beforeend"]) {
    await run(
      `document.body.insertAdjacentHTML('${place}',${JSON.stringify(
        `<div class="host-test"><b id="host-portal"></b><b id="host-root"></b>${host("host-icon")}</div>`,
      )})`,
    );
    await drop(`ids-${place}.svg`, source);
    assert.deepEqual(
      await run(
        `['host-portal','host-root'].map(id=>!!document.getElementById(id).closest('.host-test'))`,
      ),
      [true, true],
      `${place}: the host finds its own elements`,
    );
    assert.equal(
      await run("typeof window.unusedGlobal+typeof window.nested"),
      "undefinedundefined",
      "artwork adds no globals",
    );
    assert.deepEqual(await color("#host-icon rect"), [0, 0, 255], place);
    assert.deepEqual(await color(`${artwork} rect`), [255, 0, 0], place);
    await run("document.querySelector('.host-test').remove()");
  }
  await click(button("Export SVG copy"));
  const exported = await download("ids-beforeend-edited.svg");
  for (const id of ["host-root", "host-portal", "unusedGlobal", "host-paint"])
    assert.ok(exported.includes(`id="${id}"`), `export keeps ${id}`);
  assert.match(exported, /fill="url\(#host-paint\)"/);
  console.log("PASS IDs: artwork and host page stay apart, exports keep names");
});
