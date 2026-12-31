import assert from "node:assert/strict";
import {
  artwork,
  button,
  ctrl,
  query,
  shift,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="200mm" viewBox="0 0 200 200">${body}</svg>`;
const rects = svg(
  ["a", "b", "c"]
    .map(
      (id, i) =>
        `<rect id="${id}" x="${20 + i * 60}" y="80" width="30" height="30" fill="#ddd" stroke="#111111"/>`,
    )
    .join("") +
    `<g id="one"><rect id="in1" x="5" y="5" width="4" height="4"/></g><g id="two"><rect id="in2" x="15" y="5" width="4" height="4"/></g>`,
);

await withChromium(async (page) => {
  const {
    click,
    drag,
    drop,
    frames,
    key,
    layers,
    markup,
    open,
    resize,
    run,
    send,
    sidebar,
  } = page;
  const row = (id) => `.layers .layer[title="${id}"]`;
  const input = (label) => `.inspector input[aria-label="${label}"]`;
  const undo = () => click(button("Undo"));
  const focusStage = () => run(`${query(stage)}.focus()`);
  const rows = () =>
    run(`Array.from(document.querySelectorAll('.layers .layer'),n=>n.title)`);
  const center = (id) =>
    run(
      `(()=>{const r=${query(`${artwork} [id$=":${id}"]`)}.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`,
    );
  const attr = (id, name) =>
    run(
      `${query(`${artwork} [id$=":${id}"]`)}.getAttribute(${JSON.stringify(name)})`,
    );

  await open();
  await resize(1280);

  // Sizes follow the outline, not a rotated bounding box.
  const sizes = {
    '<circle id="s" cx="50" cy="50" r="20" transform="rotate(45 50 50)"/>': [
      30, 30, 40, 40,
    ],
    '<g id="s"><circle cx="50" cy="50" r="20" transform="rotate(30 50 50)"/></g>':
      [30, 30, 40, 40],
    // Half-extents sqrt((30 cos)^2 + (10 sin)^2) at 30 degrees.
    '<ellipse id="s" cx="100" cy="100" rx="30" ry="10" transform="rotate(30 100 100)"/>':
      [73.542, 82.679, 52.915, 34.641],
    '<path id="s" d="M0 0L40 0L0 40Z" transform="translate(100 100) rotate(45)"/>':
      [71.716, 100, 56.569, 28.284],
    // A cubic with extrema at t = 1/2: 3/4 of the control height.
    '<path id="s" d="M20 60C20 20 60 20 60 60" transform="skewX(0.0001)"/>': [
      20, 30, 40, 30,
    ],
    '<path id="s" d="M0 0A20 10 0 0 1 40 0" transform="translate(60 60) rotate(90)"/>':
      [60, 60, 10, 40],
  };
  for (const [shape, expected] of Object.entries(sizes)) {
    await drop("size.svg", svg(shape));
    await click(row("s"));
    const shown = await run(
      `${JSON.stringify(["X position", "Y position", "Width", "Height"].map(input))}.map(s=>Number(document.querySelector(s).value))`,
    );
    shown.forEach((value, i) =>
      assert.ok(
        Math.abs(value - expected[i]) < 0.002,
        `${shape}: ${shown} instead of ${expected}`,
      ),
    );
  }
  await drop("size.svg", svg(Object.keys(sizes)[0]));
  await click(row("s"));
  await click(input("Width"));
  await run(`${query(input("Width"))}.select()`);
  await send("Input.insertText", { text: "20" });
  await key("Enter");
  const wide = await run(
    `(()=>{const n=${query(`${artwork} [id$=":s"]`)},m=${query(artwork)}.getScreenCTM().inverse().multiply(n.getScreenCTM()),l=n.getTotalLength(),x=[];for(let i=0;i<2000;i++)x.push(n.getPointAtLength(l*i/2000).matrixTransform(m).x);return Math.max(...x)-Math.min(...x)})()`,
  );
  assert.ok(Math.abs(wide - 20) < 0.01, `really 20 mm wide: ${wide}`);

  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`edges-${width}.svg`, rects);
    await sidebar("left");
    const original = await markup();

    // Hidden objects stay put.
    await click(row("b"));
    await key("H", shift);
    const hidden = await markup();
    await click(row("a"), ctrl);
    assert.deepEqual((await layers()).sort(), ["a", "b"]);
    const from = await center("a");
    await drag(from, [from[0] + 20, from[1] + 10]);
    assert.notEqual(await attr("a", "transform"), null);
    assert.equal(await attr("b", "transform"), null, "hidden b stays put");
    await focusStage();
    await key("ArrowRight");
    assert.equal(await attr("b", "transform"), null);
    await undo();
    await undo();
    assert.equal(await markup(), hidden);
    await undo();
    assert.equal(await markup(), original);
    await sidebar("left");

    // Leaving a rename keeps the focus where the click went.
    await click(row("a"));
    await key("F2");
    await send("Input.insertText", { text: "zed" });
    if (width === 1280) {
      await click(input("X position"));
      await frames();
      assert.equal(
        await run("document.activeElement.getAttribute('aria-label')"),
        "X position",
      );
    } else await click(row("c"));
    await frames();
    assert.ok((await rows()).includes("zed"));
    await undo();
    assert.equal(await markup(), original);

    // Folding and the range anchor survive edits.
    await click(button("Collapse one"));
    await click(button("Collapse two"));
    await click(row("a"));
    await key("H", shift);
    await click(row("c"), shift);
    assert.deepEqual(await layers(), ["a", "b", "c"], "range after an edit");
    assert.ok(!(await rows()).some((name) => /^in/.test(name)), "still folded");
    await undo();
    assert.equal(await markup(), original);

    // Nudging back to the start leaves nothing to undo.
    await click(row("a"));
    const undoable = await run(`!${query(button("Undo"))}.disabled`);
    await focusStage();
    await key("ArrowRight");
    await key("ArrowLeft");
    assert.equal(await markup(), original);
    assert.equal(await run(`!${query(button("Undo"))}.disabled`), undoable);
    await key("ArrowRight");
    await key("ArrowRight");
    await undo();
    assert.equal(await markup(), original, "the next run is its own step");
  }

  await resize(1280);
  await sidebar("left");
  await sidebar("right");
  await drop("edges.svg", rects);
  const original = await markup();

  // A new selection starts a new Undo step, wherever it was made.
  await click(row("b"));
  await focusStage();
  await key("ArrowRight");
  const first = await markup();
  await click(button("Laser Prep"));
  await run(
    `Array.from(document.querySelectorAll('dialog[open] button')).find(n=>/preflight/i.test(n.textContent)).click()`,
  );
  await frames();
  await click('dialog[open] button[aria-label="Select #111111 shapes"]');
  await focusStage();
  await key("ArrowDown");
  await undo();
  assert.equal(await markup(), first);
  await undo();
  assert.equal(await markup(), original);

  // A typed value commits when the canvas is clicked, as one step.
  const strokeWidth = await run(
    `Array.from(document.querySelectorAll('.inspector input')).find(n=>/stroke.width/i.test(n.getAttribute('aria-label')??n.name)&&n.type!=='range')?.getAttribute('aria-label')`,
  );
  assert.ok(strokeWidth, "finds the stroke width field");
  await click(row("a"));
  await click(input(strokeWidth));
  await run(`${query(input(strokeWidth))}.select()`);
  await send("Input.insertText", { text: "4" });
  const c = await center("c");
  await drag(c, c);
  assert.equal(await attr("a", "stroke-width"), "4");
  assert.equal(await attr("c", "stroke-width"), null);
  assert.deepEqual(await layers(), ["c"], "the click still selects");
  await undo();
  assert.equal(await markup(), original);

  // Equal names fold separately.
  await drop(
    "twins.svg",
    svg(
      '<g id="g"><rect id="x" width="5" height="5"/></g><g id="g"><rect id="y" x="9" width="5" height="5"/></g>',
    ),
  );
  await click(button("Collapse g"));
  assert.deepEqual(await rows(), ["Document", "g", "g", "y"]);
});
console.log(
  "PASS editing edges: true outline sizes, hidden objects, rename focus, folding, nudge steps and typed values at 1280 and 400 px",
);
