import assert from "node:assert/strict";
import {
  artwork,
  ctrl,
  query,
  shift,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const source = `<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="60mm" viewBox="0 0 84 60" stroke="#233344">
<title>Plate</title>
<rect id="a" x="6" y="6" width="20" height="10" fill="red"/>
<g id="turned" transform="translate(40 20) rotate(90)" fill="#27a" opacity="0.5"><rect id="inner" x="2" y="1" width="12" height="8"/></g>
<circle id="c" cx="65" cy="40" r="6" fill="none"/>
</svg>`;
// Same paper size, but four user units per millimetre.
const fine = `<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="60mm" viewBox="0 0 336 240"><rect id="a" x="1" y="1" width="4" height="4" fill="lime"/></svg>`;

await withChromium(async (page) => {
  const { click, drop, key, layers, markup, open, resize, run, status } = page;
  const layer = (id) => `.layers button[title="${id}"]`;
  const ids = () =>
    run(
      `Array.from(${query(artwork)}.children,n=>n.id.split(':').pop()).filter(Boolean)`,
    );
  /** Painted box in millimetres from the artboard corner, not editor pixels. */
  const box = (selector) =>
    run(
      `(()=>{const svg=${query(artwork)},n=svg.querySelector(${JSON.stringify(selector)}),m=svg.getScreenCTM().inverse().multiply(n.getScreenCTM()),b=n.getBBox(),k=84/svg.viewBox.baseVal.width;const p=[[b.x,b.y],[b.x+b.width,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(m));const r=v=>Math.round(v*k*1000)/1000;return [r(Math.min(p[0].x,p[1].x)),r(Math.min(p[0].y,p[1].y)),r(Math.abs(p[0].x-p[1].x)),r(Math.abs(p[0].y-p[1].y))]})()`,
    );
  /** Trusted Ctrl+C/X/V through Chromium's editing commands and clipboard. */
  const clip = (letter, command) => key(letter, ctrl, { commands: [command] });
  const copy = () => clip("c", "copy");
  const cut = () => clip("x", "cut");
  const paste = () => clip("v", "paste");

  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    if (await run(`!!${query('button[aria-label="Open left sidebar"]')}`))
      await click('button[aria-label="Open left sidebar"]');
    await drop(`everyday-${width}.svg`, source);
    const original = await markup();

    // Nudge
    await click(layer("a"));
    await run(`${query(stage)}.focus()`);
    await key("ArrowRight");
    assert.deepEqual(await box('[id$=":a"]'), [7, 6, 20, 10], "one unit right");
    await key("ArrowDown", shift);
    assert.deepEqual(
      await box('[id$=":a"]'),
      [7, 16, 20, 10],
      "ten units down",
    );
    assert.deepEqual(await layers(), ["a"], "nudging keeps the selection");
    await key("z");
    assert.equal(await markup(), original, "one Undo covers a nudge run");
    assert.deepEqual(await layers(), ["a"]);
    await key("ArrowLeft", 0, { hold: 30 });
    assert.deepEqual(
      await box('[id$=":a"]'),
      [-25, 6, 20, 10],
      "holding repeats",
    );
    await key("z");
    assert.equal(await markup(), original, "a held key is one Undo step");
    await click(layer("inner"));
    await run(`${query(stage)}.focus()`);
    const turned = await box('[id$=":inner"]');
    await key("ArrowRight");
    assert.deepEqual(
      await box('[id$=":inner"]'),
      [turned[0] + 1, ...turned.slice(1)],
      "moves along the page, not the rotated parent",
    );
    await key("z");

    // Select all
    await key("Escape");
    await key("a", ctrl);
    assert.deepEqual(await layers(), ["a", "turned", "c"]);
    await key("ArrowUp");
    assert.deepEqual(await box('[id$=":c"]'), [59, 33, 12, 12]);
    await key("z");
    assert.equal(await markup(), original);

    // Copy and paste
    await copy();
    assert.match(await status(), /Copied 3 objects/);
    await paste();
    assert.deepEqual(await ids(), [
      "a",
      "turned",
      "c",
      "a-copy",
      "turned-copy",
      "c-copy",
    ]);
    assert.deepEqual(await layers(), ["a-copy", "turned-copy", "c-copy"]);
    assert.deepEqual(
      await box('[id$=":turned-copy"]'),
      await box('[id$=":turned"]'),
    );
    await key("z");
    assert.equal(await markup(), original, "paste is one Undo step");
    await key("y", ctrl);
    assert.equal((await ids()).length, 6, "Ctrl+Y redoes");
    await key("z");

    // A nested object keeps its transform, inherited fill and opacity.
    await click(layer("inner"));
    await copy();
    await run(`${query(stage)}.focus()`);
    await paste();
    assert.deepEqual(
      await box('[id$=":inner-copy"]'),
      await box('[id$=":inner"]'),
    );
    assert.equal(
      await run(
        `getComputedStyle(${query(`${artwork} [id$=":inner-copy"]`)}).fill`,
      ),
      "rgb(34, 119, 170)",
    );
    assert.equal(
      await run(
        `${query(`${artwork} [id$=":inner-copy"]`)}.parentElement.getAttribute('opacity')`,
      ),
      "0.5",
    );
    await key("z");
    assert.equal(await markup(), original);

    // Cut, then paste into a document with another scale.
    await click(layer("a"));
    await run(`${query(stage)}.focus()`);
    await cut();
    assert.deepEqual(await ids(), ["turned", "c"]);
    await drop(`fine-${width}.svg`, fine);
    await paste();
    assert.deepEqual(
      await box('[id$=":a-copy"]'),
      [6, 6, 20, 10],
      "physical size and place survive another scale",
    );
    assert.equal(
      await run(
        `getComputedStyle(${query(`${artwork} [id$=":a-copy"]`)}).stroke`,
      ),
      "rgb(35, 51, 68)",
      "paint inherited from the source document survives",
    );

    // Foreign or unsafe clipboard content changes nothing.
    const before = await markup();
    const pasteText = (text) =>
      run(
        `(()=>{const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(text)});return ${query(stage)}.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}))})()`,
      );
    await pasteText("just words");
    assert.match(await status(), /no SVG artwork/i);
    await pasteText(
      `<svg xmlns="http://www.w3.org/2000/svg"><script>errors.push('ran')</script></svg>`,
    );
    assert.match(await status(), /Unsupported SVG element/);
    assert.equal(await markup(), before);
    assert.equal(
      await run(
        `(()=>{const i=document.createElement('input');${query(".editor")}.append(i);const d=new DataTransfer();d.setData('text/plain','<svg/>');const ok=i.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));i.remove();return ok})()`,
      ),
      true,
      "fields keep their own paste",
    );
  }

  // A linked Mandala stays protected from Cut but can be copied as plain shapes.
  await resize(1280);
  await click('button[aria-label="Samples"]');
  await run(
    `Array.from(document.querySelectorAll('.samples button')).find(n=>n.textContent==='Rosette sample').click()`,
  );
  await click("dialog[open] .replacement-discard");
  const rosette = await markup();
  await click(layer("Mandala"));
  await run(`${query(stage)}.focus()`);
  await cut();
  assert.equal(await markup(), rosette);
  assert.match(await status(), /protected/);
  await copy();
  await paste();
  assert.equal(
    await run(`${query(artwork)}.querySelectorAll('[data-vs-mandala]').length`),
    1,
  );
  assert.equal(
    await run(`${query(artwork)}.lastElementChild.children.length`),
    12,
  );
  await key("z");
  assert.equal(await markup(), rosette);

  // Node mode keeps its own arrow keys and selects every node.
  await click(layer("path"));
  await run(`${query(stage)}.focus()`);
  await key("2");
  await key("a", ctrl);
  assert.equal(
    (await run(
      `document.querySelectorAll('.anchor.active, [data-handle="anchor"][data-active="true"], [data-handle="anchor"].active').length`,
    )) > 1,
    true,
    "Ctrl+A selects all nodes",
  );
  await key("ArrowRight", 0, { hold: 5 });
  await key("z");
  assert.equal(await markup(), rosette, "held node nudges undo together");

  await key("s", ctrl);
  const project = JSON.parse(await page.download("rosette.pyrakmon.json"));
  assert.equal(project.format, "pyrakmon-project");
});
console.log(
  "PASS everyday: nudge, Select all, copy/cut/paste across documents, Ctrl+Y and Ctrl+S at 1280 and 400 px",
);
