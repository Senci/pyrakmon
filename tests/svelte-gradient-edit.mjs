import assert from "node:assert/strict";
import {
  artwork,
  button,
  ctrl,
  query,
  withChromium,
} from "./svelte-harness.mjs";

const source = `<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="40mm" viewBox="0 0 80 40"><defs><linearGradient id="shared" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="80" y2="0" spreadMethod="reflect"><stop offset="0" stop-color="red"/><stop offset="100%" stop-color="rgba(0, 0, 255, 0.5)"/></linearGradient></defs><rect id="plain" x="2" y="2" width="20" height="20" fill="#336699"/><rect id="one" x="28" y="2" width="20" height="20" fill="url(#shared)"/><rect id="two" x="54" y="2" width="20" height="20" fill="url(#shared)"/></svg>`;

await withChromium(async (page) => {
  const { click, drop, frames, key, markup, open, resize, run, send, sidebar } =
    page;
  const field = (label) => `.inspector [aria-label="${label}"]`;
  const row = (id) => `.layers .layer[title="${id}"]`;
  const undo = () => click(button("Undo"));
  const type = async (label, text) => {
    await click(field(label));
    await run(`${query(field(label))}.select()`);
    await send("Input.insertText", { text });
    await key("Enter");
    await frames();
  };
  const shown = (label) => run(`${query(field(label))}.value`);
  /** Attributes of the gradient an object is filled with, and its stops. */
  const fill = (id) =>
    run(
      `(()=>{const svg=${query(artwork)},read=n=>Object.fromEntries(Array.from(n.attributes,a=>[a.name,a.value]).filter(([k])=>k!=='id')),g=svg.querySelector('#'+CSS.escape(svg.querySelector('[id$=":${id}"]').getAttribute('fill').slice(5,-1)));return [g.localName,read(g),Array.from(g.children,read)]})()`,
    );
  const definitions = () =>
    run(`${query(artwork)}.querySelectorAll('defs > *').length`);
  const pickColor = (label, color, event) =>
    run(
      `(()=>{const n=${query(field(label))};n.value='${color}';n.dispatchEvent(new Event('${event}',{bubbles:true}))})()`,
    ).then(frames);

  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`stops-${width}.svg`, source);
    const original = await markup();
    const select = async (id, modifiers) => {
      await sidebar("left");
      await click(row(id), modifiers);
      await sidebar("right");
    };

    // From a solid color
    await select("plain");
    await click(button("Gradient fill"));
    assert.deepEqual(await fill("plain"), [
      "linearGradient",
      {},
      [
        { offset: "0", "stop-color": "#336699" },
        { offset: "1", "stop-color": "#ffffff" },
      ],
    ]);
    await type("fill gradient angle", "90");
    assert.deepEqual((await fill("plain"))[1], {
      x1: "0.5",
      y1: "0",
      x2: "0.5",
      y2: "1",
    });
    assert.equal(await shown("fill gradient angle"), "90°");
    await type("fill gradient angle", "45");
    assert.deepEqual((await fill("plain"))[1], {
      x1: "0",
      y1: "0",
      x2: "1",
      y2: "1",
    });
    await undo();
    await undo();
    await undo();
    assert.equal(await markup(), original, "one Undo per change");

    // Shared gradients: only the selected object changes, geometry stays.
    await select("one");
    const other = await fill("two");
    assert.equal(await shown("fill gradient angle"), "");
    assert.equal(await shown("fill stop 2 opacity"), "50%");
    await type("fill stop 1 position", "25%");
    assert.deepEqual(await fill("one"), [
      "linearGradient",
      {
        gradientUnits: "userSpaceOnUse",
        x1: "0",
        y1: "0",
        x2: "80",
        y2: "0",
        spreadMethod: "reflect",
      },
      [
        { offset: "0.25", "stop-color": "#ff0000" },
        { offset: "1", "stop-color": "#0000ff", "stop-opacity": "0.5" },
      ],
    ]);
    assert.deepEqual(await fill("two"), other);
    assert.equal(await definitions(), 2);
    await undo();
    assert.equal(await markup(), original);

    // Values that change nothing leave no step; bad ones are put back.
    for (const text of ["0", "0%", "-5", "101", "wide", ""]) {
      await type("fill stop 1 position", text);
      assert.equal(await markup(), original, `"${text}" changes nothing`);
      assert.equal(await shown("fill stop 1 position"), "0%");
    }

    // Dragging in the picker previews; closing it commits once.
    await pickColor("fill stop 1 color", "#00ff00", "input");
    await pickColor("fill stop 1 color", "#00aa00", "input");
    assert.equal((await fill("one"))[2][0]["stop-color"], "#00aa00");
    await pickColor("fill stop 1 color", "#00aa00", "change");
    assert.equal((await fill("one"))[2][0]["stop-color"], "#00aa00");
    await undo();
    assert.equal(await markup(), original);

    // Both objects at once, then stops, order and kind.
    await select("two", ctrl);
    await click(button("Add fill stop"));
    assert.deepEqual(await fill("one"), await fill("two"));
    assert.equal(await definitions(), 1, "unused definitions are dropped");
    assert.deepEqual((await fill("one"))[2][1], {
      offset: "0.5",
      "stop-color": "#800080",
      "stop-opacity": "0.75",
    });
    await type("fill stop 2 position", "20");
    await click(button("Reverse fill gradient"));
    assert.deepEqual(
      (await fill("one"))[2].map((stop) => [stop.offset, stop["stop-color"]]),
      [
        ["0", "#0000ff"],
        ["0.8", "#800080"],
        ["1", "#ff0000"],
      ],
    );
    await click(button("Remove fill stop 2"));
    assert.equal((await fill("one"))[2].length, 2);
    assert.equal(
      await run(`${query(field("Remove fill stop 1"))}.disabled`),
      true,
      "two stops remain",
    );
    await run(
      `Array.from(document.querySelectorAll('.inspector [aria-label="fill gradient"] button')).find(n=>n.textContent.trim()==='Radial').click()`,
    );
    await frames();
    assert.equal((await fill("one"))[0], "radialGradient");
    assert.equal(await run(`${query(field("fill gradient angle"))}`), null);

    // Survives export and strict reopening.
    const edited = await markup();
    await click(button("Export SVG copy"));
    const exported = await page.download(`stops-${width}-edited.svg`);
    for (let i = 0; i < 5; i++) await undo();
    assert.equal(await markup(), original);
    await drop(`reopened-${width}.svg`, exported);
    assert.equal(await markup(), edited);
  }

  // Every copy of a linked Mandala follows its seed.
  await resize(1280);
  await drop(
    "seed.svg",
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path id="petal" d="M50 45L55 20L60 45Z" fill="#336699"/></svg>',
  );
  await sidebar("left");
  await sidebar("right");
  await click(row("petal"));
  await click('.inspector button[aria-label="Mandala"]');
  await run(
    `Array.from(document.querySelectorAll('.inspector button')).find(n=>/^(?:Create|Apply|Make)/.test(n.textContent.trim())).click()`,
  );
  await frames();
  await click(row("petal"));
  await click('.inspector button[aria-label="Properties"]');
  await click(button("Gradient fill"));
  const copies = await run(
    `Array.from(${query(artwork)}.querySelectorAll('[data-vs-instance] path'),n=>n.getAttribute('fill'))`,
  );
  assert.ok(copies.length > 1);
  assert.equal(new Set(copies).size, 1);
  assert.match(copies[0], /^url\(#[\w-]+:gradient/);
});
console.log(
  "PASS gradient editing: create, angle, stops, preview, shared and linked objects, export and one Undo at 1280 and 400 px",
);
