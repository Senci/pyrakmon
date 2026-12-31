import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  artwork,
  button,
  ctrl,
  query,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const N = 'xmlns="http://www.w3.org/2000/svg"';
const requests = [];
const server = createServer((request, response) => {
  requests.push(request.url);
  response.writeHead(200, { "access-control-allow-origin": "*" }).end("x");
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const remote = `http://127.0.0.1:${server.address().port}`;

try {
  await withChromium(async (page) => {
    const {
      click,
      delay,
      drop,
      frames,
      markup,
      open,
      reload,
      resize,
      run,
      status,
      waitFor,
    } = page;
    const paste = async (text) => {
      const ms = await run(
        `(()=>{${query(stage)}.focus();const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(text)});const t=performance.now();${query(stage)}.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));return performance.now()-t})()`,
      );
      await frames();
      return ms;
    };
    /** Millimetres on a 100 mm page, measured on screen. */
    const box = (selector) =>
      run(
        `(()=>{const p=${query(".paper")}.getBoundingClientRect(),r=${query(`${artwork} ${selector}`)}.getBoundingClientRect(),k=100/${query(artwork)}.getBoundingClientRect().width,o=${query(artwork)}.getBoundingClientRect();return [r.x-o.x,r.y-o.y,r.width,r.height].map(n=>Math.round(n*k*100)/100)})()`,
      );
    const near = (actual, expected, label) =>
      actual.forEach((value, i) =>
        assert.ok(
          Math.abs(value - expected[i]) <= 0.05,
          `${label}: ${actual} instead of ${expected}`,
        ),
      );

    await open();
    await resize(1280);
    const target = `<svg ${N} width="100mm" height="100mm" viewBox="0 0 100 100"><rect id="own" width="1" height="1"/></svg>`;
    const square = '<rect id="p" width="80" height="80"/>';
    for (const [label, source, expected] of [
      [
        "root transform",
        `<svg ${N} width="100mm" height="100mm" viewBox="0 0 100 100" transform="scale(.5)">${square}</svg>`,
        [0, 0, 40, 40],
      ],
      [
        "stretched page",
        `<svg ${N} width="100mm" height="50mm" viewBox="0 0 100 100" preserveAspectRatio="none">${square}</svg>`,
        [0, 0, 80, 40],
      ],
      [
        "cropped page",
        `<svg ${N} width="100mm" height="50mm" viewBox="0 0 100 100" preserveAspectRatio="xMidYMin slice">${square}</svg>`,
        [0, 0, 80, 80],
      ],
      [
        "centred page",
        `<svg ${N} width="100mm" height="50mm" viewBox="0 0 100 100">${square}</svg>`,
        [25, 0, 40, 40],
      ],
      [
        "percentages",
        `<svg ${N} width="50mm" height="50mm" viewBox="0 0 50 50"><rect id="p" width="100%" height="50%"/></svg>`,
        [0, 0, 50, 25],
      ],
      [
        "fine units",
        `<svg ${N} width="100mm" height="100mm" viewBox="0 0 2540000 2540000"><rect id="p" width="2540000" height="1270000"/></svg>`,
        [0, 0, 100, 50],
      ],
    ]) {
      await drop(`${label}.svg`, target);
      await paste(source);
      near(await box('[id$=":p"]'), expected, label);
    }

    // A copy inside one document looks like the original.
    await drop(
      "faded.svg",
      `<svg ${N} width="100mm" height="100mm" viewBox="0 0 100 100" opacity="0.5"><rect id="p" width="20" height="20"/></svg>`,
    );
    const faded = await markup();
    await paste(faded);
    assert.equal(
      await run(
        `${query(`${artwork} [id$=":p-copy"]`)}.parentElement===${query(artwork)}`,
      ),
      true,
      "page opacity isn't applied twice",
    );

    assert.ok((await paste("<!--a-->".repeat(5000) + "<p>hi</p>")) < 1000);
    assert.match(await status(), /no SVG artwork/i);

    // Page-relative sizes aren't document sizes: such files must stay savable.
    await drop(
      "web.svg",
      `<svg ${N} width="100%" height="100%" viewBox="0 0 100 100"><rect id="p" width="20" height="20"/></svg>`,
    );
    await click('.layers .layer[title="p"]');
    await run(`${query(stage)}.focus()`);
    await page.key("ArrowRight");
    const edited = await markup();
    await page.key("s", ctrl);
    assert.match(await page.download("web.pyrakmon.json"), /pyrakmon-project/);
    await delay(500);
    await reload();
    assert.equal(await markup(), edited, "and recoverable");

    // Nothing in a file may reach the network, however it is spelled.
    const url = (path) => `${remote}/${path}`;
    await run(
      `(()=>{const t=new DataTransfer();t.items.add(new File([${JSON.stringify(
        `<svg ${N} viewBox="0 0 10 10" style="background:url(${url("root")})"><style>@import url(${url("import")});@font-face{font-family:z;src:url(${url("font")})}
rect{filter:url(${url("filter.svg#a")});clip-path:url(${url("clip.svg#a")});mask:url(${url("mask.svg#a")});fill:url(${url("fill.svg#a")});cursor:url(${url("cursor")}),auto;font-family:z}
rect{--u:u\\72l(${url("var")});mask-image:u\\72l(${url("escaped")});background:var(--u)}rect::before{content:url(${url("content")})}</style>
<image href="${url("image")}" width="5" height="5"/><use href="${url("use.svg#a")}"/><rect width="5" height="5"/><text>z</text></svg>`,
      )}],'remote.svg',{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t}))})()`,
    );
    const dialog = 'dialog[aria-label="Unsupported SVG content"][open]';
    await waitFor(() => run(`!!${query(dialog)}`), "lists the loss");
    await click(`${dialog} .workflow-primary`);
    await delay(500);
    assert.deepEqual(requests, []);
    assert.equal(await run(`document.querySelectorAll("iframe").length`), 0);

    // Large style sheets are the browser's job, not a loop over every shape.
    const rules = Array.from(
      { length: 20000 },
      (_, i) => `.c${i}{fill:#123}`,
    ).join("");
    const shapes = Array.from(
      { length: 1400 },
      (_, i) =>
        `<rect class="c${i}" x="${i % 50}" y="${i % 28}" width="1" height="1"/>`,
    ).join("");
    const start = Date.now();
    await drop(
      "rules.svg",
      `<svg ${N} viewBox="0 0 50 28"><style>${rules}</style>${shapes}</svg>`,
    );
    const took = Date.now() - start;
    assert.ok(took < 15000, `20,000 rules took ${took} ms`);
    console.log(`1,400 shapes with 20,000 rules: ${took} ms`);
    assert.equal(
      await run(`${query(button("Export SVG copy"))} !== null`),
      true,
    );
  });
} finally {
  server.close();
}
console.log(
  "PASS import limits: paste between unequal pages, page-relative sizes, no network access and large style sheets",
);
