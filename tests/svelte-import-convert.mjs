import assert from "node:assert/strict";
import {
  artwork,
  button,
  query,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const ns = 'xmlns="http://www.w3.org/2000/svg"';
const inkscape = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<svg ${ns} xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:xlink="http://www.w3.org/1999/xlink" width="100mm" height="80mm" viewBox="0 0 100 80" id="svg1" inkscape:version="1.3">
<sodipodi:namedview id="base" pagecolor="#fff"/>
<metadata id="m"><rdf/></metadata>
<defs id="defs1"><circle id="dot" r="2"/><linearGradient id="unused"/></defs>
<g inkscape:label="Cut" inkscape:groupmode="layer" id="layer1" style="display:inline" transform="translate(5,5)">
<path style="fill:none;stroke:#ff0000;stroke-width:0.2;stroke-opacity:1" d="M 10,10 H 60 V 40 Z" id="outline" sodipodi:nodetypes="cccc"/>
<use xlink:href="#dot" x="20" y="30" id="hole1" style="fill:#0000ff"/>
<use xlink:href="#dot" transform="translate(40 30)"/>
</g></svg>`;
const illustrator = `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" id="Layer_1" ${ns} x="0px" y="0px" viewBox="0 0 40 20" style="enable-background:new 0 0 40 20;" xml:space="preserve">
<style type="text/css">.st0{fill:#E30613;} g .st0{stroke:#1D1D1B;stroke-width:0.5} #top{fill:lime!important} rect{fill:blue}</style>
<g><rect id="low" class="st0" x="2" y="2" width="8" height="8"/><rect id="top" class="st0" x="14" y="2" width="8" height="8" style="fill:black"/></g>
<rect id="plain" x="26" y="2" width="8" height="8"/></svg>`;
const lossy = `<svg ${ns} width="40mm" height="20mm" viewBox="0 0 40 20"><defs><pattern id="g" width="2" height="2" patternUnits="userSpaceOnUse"><circle r="1"/></pattern></defs><rect id="fade" width="20" height="10" fill="url(#g)"/><text x="2" y="18">Hi</text></svg>`;
const hostile = `<svg ${ns} viewBox="0 0 10 10" onload="errors.push('ran')"><script>errors.push('ran')</script><style>@import url(http://127.0.0.1:9/x.css);rect{fill:red}</style><rect onclick="errors.push('ran')" id="r" width="5" height="5"/><use href="http://127.0.0.1:9/x.svg#a"/></svg>`;
const loop = `<svg ${ns} viewBox="0 0 10 10"><defs><g id="a"><rect width="1" height="1"/><use href="#b"/></g><g id="b"><use href="#a"/></g></defs><use href="#a"/></svg>`;
const bomb = `<svg ${ns} viewBox="0 0 10 10"><defs><g id="n0"><rect width="1" height="1"/></g>${Array.from({ length: 12 }, (_, i) => `<g id="n${i + 1}">${`<use href="#n${i}"/>`.repeat(10)}</g>`).join("")}</defs><use href="#n12"/></svg>`;

await withChromium(async (page) => {
  const {
    click,
    drop,
    frames,
    key,
    markup,
    open,
    resize,
    run,
    status,
    waitFor,
  } = page;
  const attr = (id, name) =>
    run(
      `${query(`${artwork} [id$=":${id}"]`)}.getAttribute(${JSON.stringify(name)})`,
    );
  const rawDrop = (name, text) =>
    run(
      `(()=>{const t=new DataTransfer();t.items.add(new File([${JSON.stringify(text)}],${JSON.stringify(name)},{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t}))})()`,
    );
  const dialog = 'dialog[aria-label="Unsupported SVG content"][open]';
  const filename = () => run(`${query(".filename")}.textContent`);

  await open();
  await drop("inkscape.svg", inkscape);
  assert.match(await status(), /converted to editable attributes/);
  assert.equal(await attr("outline", "stroke"), "#ff0000");
  assert.equal(await attr("outline", "fill"), "none");
  assert.equal(await attr("outline", "stroke-width"), "0.2");
  assert.deepEqual(
    await run(
      `['width','height','viewBox'].map(n=>${query(artwork)}.getAttribute(n))`,
    ),
    ["100mm", "80mm", "0 0 100 80"],
  );
  assert.equal(
    await run(`${query(artwork)}.querySelectorAll('circle').length`),
    2,
    "each use becomes its own editable shape",
  );
  assert.equal(await attr("hole1", "fill"), "#0000ff");
  assert.equal(
    await run(`${query('.layers button[title="Cut"]')} !== null`),
    true,
    "Inkscape layer names survive",
  );
  await click(button("Export SVG copy"));
  const exported = await page.download("inkscape-edited.svg");
  assert.doesNotMatch(exported, /style=|inkscape|sodipodi|<use|metadata/);
  const imported = await markup();
  await drop("again.svg", exported);
  assert.equal(await status(), "SVG document", "exports reopen strictly");
  assert.equal(await markup(), imported);

  // Hidden layers stay in the file, hidden, without a question.
  await drop(
    "hidden.svg",
    `<svg ${ns} viewBox="0 0 20 10"><g id="off" style="display:none"><rect id="in" width="4" height="4"/></g><g visibility="hidden"><rect id="dark" width="4" height="4"/><rect id="lit" visibility="visible" x="8" width="4" height="4"/></g></svg>`,
  );
  assert.equal(await attr("off", "display"), "none");
  assert.equal(await attr("in", "display"), null);
  assert.equal(await attr("dark", "display"), "none");
  assert.equal(await attr("lit", "display"), null);

  await drop("illustrator.svg", illustrator);
  assert.equal(await attr("low", "fill"), "#e30613", "class beats element");
  assert.equal(await attr("low", "stroke"), "#1d1d1b");
  assert.equal(await attr("top", "fill"), "#00ff00", "!important beats inline");
  assert.equal(await attr("plain", "fill"), "#0000ff");

  for (const width of [1280, 400]) {
    await resize(width);
    await drop(
      "start.svg",
      `<svg ${ns} viewBox="0 0 9 9"><rect width="3" height="3"/></svg>`,
    );
    const before = await markup();
    await rawDrop("lossy.svg", lossy);
    await waitFor(() => run(`!!${query(dialog)}`), "asks first");
    const text = await run(`${query(dialog)}.textContent`);
    assert.match(text, /patterns/);
    assert.match(text, /text/);
    assert.equal(await markup(), before, "nothing changes before consent");
    assert.equal(
      await run("document.activeElement.textContent.trim()"),
      "Open without it",
    );
    await key("Escape");
    await frames();
    assert.equal(await filename(), "start.svg");
    await rawDrop("lossy.svg", lossy);
    await waitFor(() => run(`!!${query(dialog)}`), "asks again");
    await click(`${dialog} .workflow-primary`);
    await waitFor(async () => (await filename()) === "lossy.svg", "opens");
    assert.equal(await attr("fade", "fill"), "#808080");
    assert.match(await status(), /Opened without patterns.*text/);
  }

  await resize(1280);
  await rawDrop("hostile.svg", hostile);
  await waitFor(() => run(`!!${query(dialog)}`), "external link is reported");
  assert.match(await run(`${query(dialog)}.textContent`), /external/);
  await click(`${dialog} .workflow-primary`);
  await waitFor(async () => (await filename()) === "hostile.svg", "opens");
  assert.equal(await attr("r", "fill"), "#ff0000");
  assert.equal(await attr("r", "onclick"), null);
  assert.deepEqual(await run("errors"), [], "no script ran");

  const kept = await markup();
  await drop("loop.svg", loop);
  assert.equal(
    await run(`${query(artwork)}.querySelectorAll('rect').length`),
    1,
  );
  await rawDrop("bomb.svg", bomb);
  await waitFor(
    async () => /up to 1,500 elements/.test(await status()),
    "expansion is bounded",
  );
  assert.equal(await filename(), "loop.svg");
  assert.notEqual(await markup(), kept);
});
console.log(
  "PASS import conversion: Inkscape and Illustrator styles, reuse, consent before loss, strict re-export, inert scripts and bounded expansion",
);
