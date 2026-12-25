import assert from "node:assert/strict";
import {
  artwork,
  button,
  ctrl,
  query,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const source = `<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="40mm" viewBox="0 0 60 40">
<rect id="a" x="4" y="4" width="16" height="10" fill="#ff0000" stroke="#111111" stroke-width="1"/>
<circle id="b" cx="36" cy="10" r="6" fill="#00ff00" stroke="#111111" stroke-width="2"/>
<g id="c"><rect id="d" x="4" y="24" width="16" height="10"/></g>
</svg>`;

await withChromium(async (page) => {
  const { click, drop, key, layers, markup, open, resize, run, send } = page;
  const attrs = (name) =>
    run(
      `['a','b','c'].map(id=>${query(artwork)}.querySelector('#'+id).getAttribute(${JSON.stringify(name)}))`,
    );
  const field = (label) => `.inspector input[aria-label="${label}"]`;
  const type = async (label, text) => {
    await click(field(label));
    await run(`${query(field(label))}.select()`);
    await send("Input.insertText", { text });
    await key("Enter");
  };
  const text = (label) =>
    run(
      `Array.from(document.querySelectorAll('.inspector button')).find(n=>n.textContent.trim()===${JSON.stringify(label)}).click()`,
    ).then(page.frames);

  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`paint-${width}.svg`, source);
    const original = await markup();
    await run(`${query(stage)}.focus()`);
    await key("a", ctrl);
    if (await run(`!!${query(button("Open right sidebar"))}`))
      await click(button("Open right sidebar"));

    assert.equal(
      await run(`${query(field("fill"))}.placeholder`),
      "Mixed",
      "differing fills are not shown as one value",
    );
    assert.equal(await run(`${query(field("stroke"))}.placeholder`), "Mixed");
    // Enter in an untouched mixed field must not clear every fill.
    await click(field("fill"));
    await key("Enter");
    assert.equal(await markup(), original);

    await type("fill", "#336699");
    assert.deepEqual(await attrs("fill"), ["#336699", "#336699", "#336699"]);
    assert.deepEqual(await layers(), ["a", "b", "c"], "selection stays");
    assert.equal(await run(`${query(field("fill"))}.value`), "#336699");
    await click(button("Undo"));
    assert.equal(await markup(), original, "one Undo restores every object");

    await type("fill", "url(#x)");
    assert.equal(await markup(), original, "invalid paint changes nothing");

    await text("No stroke");
    assert.deepEqual(await attrs("stroke"), ["none", "none", "none"]);
    await click(button("Undo"));

    await type("Stroke width", "3.5");
    assert.deepEqual(await attrs("stroke-width"), ["3.5", "3.5", "3.5"]);
    await click(button("Undo"));
    assert.equal(await markup(), original);

    await text("Color & Swatches");
    await click('input[aria-label="Color values"]');
    await send("Input.insertText", { text: "#ff880080" });
    await key("Enter");
    assert.deepEqual(await attrs("fill"), ["#ff8800", "#ff8800", "#ff8800"]);
    assert.equal(new Set(await attrs("fill-opacity")).size, 1);
    await click(button("Undo"));
    assert.equal(await markup(), original);
    await text("Properties");
  }

  // The same picker edits one object's stroke, previewing without history.
  await resize(1280);
  await drop("single.svg", source);
  const single = await markup();
  for (const side of ["left", "right"])
    if (await run(`!!${query(button(`Open ${side} sidebar`))}`))
      await click(button(`Open ${side} sidebar`));
  await click('.layers button[title="a"]');
  const pick = field("Pick stroke color");
  const emit = (event) =>
    run(
      `(()=>{const n=${query(pick)};n.value='#abcdef';n.dispatchEvent(new Event('${event}',{bubbles:true}))})()`,
    ).then(page.frames);
  await emit("input");
  assert.deepEqual(await attrs("stroke"), ["#abcdef", "#111111", null]);
  assert.equal(await run(`${query(button("Undo"))}.disabled`), true);
  await emit("change");
  assert.equal(await run(`${query(button("Undo"))}.disabled`), false);
  await click(button("Undo"));
  assert.equal(await markup(), single);
});
console.log(
  "PASS multi-paint: mixed values, fill, stroke, width and swatches on a selection with one Undo at 1280 and 400 px",
);
