import assert from "node:assert/strict";
import {
  artwork,
  button,
  ctrl,
  query,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

// Two user units per millimetre and an offset viewBox: fields must show paper mm.
const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="60mm" viewBox="-10 20 200 120">
<rect id="a" x="10" y="40" width="40" height="20" fill="#ff0000"/>
<g transform="translate(100 60) rotate(90)"><rect id="turned" x="0" y="0" width="20" height="10"/></g>
<line id="flat" x1="0" y1="130" x2="40" y2="130" stroke="#000"/>
</svg>`;

await withChromium(async (page) => {
  const { click, drop, key, markup, open, resize, run, send, sidebar, status } =
    page;
  const field = (label) => `.inspector input[aria-label="${label}"]`;
  const labels = ["X position", "Y position", "Width", "Height"];
  const fields = () =>
    run(
      `${JSON.stringify(labels.map(field))}.map(s=>document.querySelector(s).value)`,
    );
  /** Rendered box in millimetres, measured independently of the editor. */
  const box = (id) =>
    run(
      `(()=>{const svg=${query(artwork)},n=svg.querySelector('[id$=":${id}"]'),m=svg.getScreenCTM().inverse().multiply(n.getScreenCTM()),b=n.getBBox(),v=svg.viewBox.baseVal,k=100/v.width;const p=[[b.x,b.y],[b.x+b.width,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(m)),r=n=>Math.round(n*1000)/1000;const x=p.map(q=>(q.x-v.x)*k),y=p.map(q=>(q.y-v.y)*k);return [Math.min(...x),Math.min(...y),Math.abs(x[0]-x[1]),Math.abs(y[0]-y[1])].map(r)})()`,
    );
  const type = async (label, text, commit = "Enter") => {
    await click(field(label));
    await run(`${query(field(label))}.select()`);
    await send("Input.insertText", { text });
    await key(commit);
  };
  const undo = () => click(button("Undo"));

  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`fields-${width}.svg`, source);
    const original = await markup();
    const select = async (id) => {
      await sidebar("left");
      await click(`.layers button[title="${id}"]`);
      await sidebar("right");
    };

    await select("a");
    assert.deepEqual(await fields(), ["10", "10", "20", "10"]);
    await type("X position", "12,5");
    assert.deepEqual(await box("a"), [12.5, 10, 20, 10], "decimal comma");
    await undo();
    assert.equal(await markup(), original, "one Undo per field");
    await type("Width", "1in");
    assert.deepEqual(await box("a"), [10, 10, 25.4, 10], "converts units");
    assert.deepEqual(await fields(), ["10", "10", "25.4", "10"]);
    await undo();

    await click(button("Keep proportions"));
    await type("Height", "5");
    assert.deepEqual(await box("a"), [10, 10, 10, 5]);
    await undo();
    await click(button("Keep proportions"));

    for (const bad of ["0", "-4", "wide", "1e9"]) {
      await type("Width", bad);
      assert.equal(await markup(), original, `${bad} changes nothing`);
      assert.equal((await fields())[2], "20", "field returns to the real size");
    }
    await type("Width", "33", "Escape");
    assert.equal(await markup(), original, "Escape cancels");
    // Leaving an unedited field must not write a rounded value back.
    await click(field("X position"));
    await key("Enter");
    assert.equal(await markup(), original);

    await click(button("Rotate 90° clockwise"));
    assert.deepEqual(
      await box("a"),
      [15, 5, 10, 20],
      "rotates about its centre",
    );
    for (let i = 0; i < 3; i++) await click(button("Rotate 90° clockwise"));
    assert.equal(
      await run(`${query(`${artwork} [id$=":a"]`)}.hasAttribute('transform')`),
      false,
      "a full turn leaves no residue",
    );
    for (let i = 0; i < 4; i++) await undo();
    assert.equal(await markup(), original);

    // A rotated parent: values stay in page axes.
    await select("turned");
    assert.deepEqual(await fields(), ["50", "20", "5", "10"]);
    await type("Height", "20");
    assert.deepEqual(await box("turned"), [50, 20, 5, 20]);
    await undo();

    await select("flat");
    assert.equal(await run(`${query(field("Height"))}.disabled`), true);
    await type("Width", "30");
    assert.deepEqual(await box("flat"), [5, 55, 30, 0]);
    await undo();

    // Several objects move and flip as one box.
    await run(`${query(stage)}.focus()`);
    await key("a", ctrl);
    await sidebar("right");
    assert.deepEqual(await fields(), ["5", "10", "50", "45"]);
    await click(button("Flip horizontally"));
    assert.deepEqual(await box("a"), [30, 10, 20, 10]);
    assert.deepEqual(await box("flat"), [35, 55, 20, 0]);
    await click(button("Flip horizontally"));
    assert.equal(
      await run(`${query(`${artwork} [id$=":a"]`)}.hasAttribute('transform')`),
      false,
    );
    await undo();
    await undo();
    await type("Y position", "0");
    assert.deepEqual(await box("a"), [10, 0, 20, 10]);
    await undo();
    assert.equal(await markup(), original);
  }

  // Held nudges fold into one translation instead of a list per key repeat.
  await resize(1280);
  await sidebar("left");
  await sidebar("right");
  await click('.layers button[title="a"]');
  await run(`${query(stage)}.focus()`);
  await key("ArrowRight", 0, { hold: 20 });
  assert.equal(
    await run(`${query(`${artwork} [id$=":a"]`)}.getAttribute('transform')`),
    "translate(21 0)",
  );

  // Resizing a linked seed updates every generated copy.
  await click(button("Samples"));
  await run(
    `Array.from(document.querySelectorAll('.samples button')).find(n=>n.textContent==='Rosette sample').click()`,
  );
  await click("dialog[open] .replacement-discard");
  const before = await markup();
  await run(`${query(stage)}.focus()`);
  await run(
    `Array.from(document.querySelectorAll('.inspector button')).find(n=>n.textContent.trim()==='Mandala').click()`,
  );
  await page.frames();
  await run(
    `Array.from(document.querySelectorAll('.inspector button')).find(n=>n.textContent.trim()==='Edit seed').click()`,
  );
  await page.frames();
  await type("Width", "20");
  const copies = await run(
    `Array.from(${query(artwork)}.querySelectorAll('[data-vs-mandala] > g > g > :first-child'),n=>n.getAttribute('transform')??n.parentElement.getAttribute('transform'))`,
  );
  assert.equal(copies.length, 12);
  assert.notEqual(await markup(), before);
  await undo();
  assert.equal(await markup(), before);
  assert.doesNotMatch(await status(), /could not/i);
});
console.log(
  "PASS transform fields: paper units, rotated parents, proportions, rotate, flip, multi-selection and one Undo at 1280 and 400 px",
);
