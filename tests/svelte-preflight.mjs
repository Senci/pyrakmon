import assert from "node:assert/strict";
import { artwork, button, query, withChromium } from "./svelte-harness.mjs";

// Two user units per millimetre, so every length is checked against real mm.
const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 200 100" fill="none">
<rect id="cut" x="20" y="20" width="40" height="20" stroke="red"/>
<g stroke="#FF0000" transform="translate(100 20) scale(2 1)"><rect id="wide" width="20" height="20"/></g>
<circle id="score" cx="40" cy="70" r="10" stroke="rgb(0,0,255)"/>
<path id="edge" d="M190 50H210" stroke="#00f"/>
<rect id="fill" x="150" y="60" width="10" height="10" fill="#000"/>
<rect id="ghost" x="5" y="5" width="4" height="4"/>
</svg>`;

await withChromium(async (page) => {
  const { click, drop, frames, layers, markup, open, resize, run } = page;
  const dialog = 'dialog[aria-label="Laser preflight"][open]';
  const openPreflight = async () => {
    await click(button("Laser Prep"));
    await run(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(n=>/preflight/i.test(n.textContent)).click()`,
    );
    await frames();
  };
  const colors = () =>
    run(
      `Array.from(document.querySelectorAll('${dialog} .colors li'),n=>n.innerText.replace(/\\s+/g,' ').replace(/ Select$/,''))`,
    );
  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`job-${width}.svg`, source);
    const before = await markup();
    await openPreflight();
    assert.deepEqual(await colors(), [
      "#ff0000 2 shapes · 120.0 mm",
      `#0000ff 2 shapes · ${(Math.PI * 10 + 10).toFixed(1)} mm`,
      "No stroke, fill only 1 shape · 20.0 mm",
    ]);
    assert.match(
      await run(`${query(dialog)}.innerText`),
      /1 object outside the artboard/,
    );
    assert.equal(
      await run(`document.querySelectorAll('body > div[inert]').length`),
      0,
      "the measuring copy is removed",
    );
    await click(`${dialog} button[aria-label="Select #ff0000 shapes"]`);
    assert.deepEqual(
      (await layers()).sort(),
      ["cut", "wide"],
      "selects the shapes of one operation",
    );
    assert.equal(await markup(), before, "preflight never edits");
  }
  await resize(1280);
  await drop(
    "unitless.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0H5" stroke="red"/></svg>`,
  );
  await openPreflight();
  assert.deepEqual(await colors(), ["#ff0000 1 shape"], "no invented mm");
  await run(`${query(dialog)}.close()`);

  // Hidden work isn't counted, but is mentioned.
  await drop(
    "hidden.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10" stroke="red"><path d="M0 0H5V5Z" display="none"/><path d="M1 1H5"/></svg>`,
  );
  await openPreflight();
  assert.deepEqual(await colors(), ["#ff0000 1 shape · 4.0 mm"]);
  const review = await run(`${query(dialog)}.innerText`);
  assert.match(review, /1 hidden object\n/);
  assert.match(review, /1 open path\n/);
  await run(`${query(dialog)}.close()`);

  // Tiny holes and rounded corners stay accurate, also when squeezed.
  await drop(
    "holes.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100" fill="none" stroke="#111111">${'<circle cx="50" cy="50" r="0.5"/>'.repeat(100)}<g stroke="#222222" transform="scale(100 50)"><circle cx=".5" cy="1" r=".2"/></g></svg>`,
  );
  await openPreflight();
  const [holes, ellipse] = (await colors()).map((text) =>
    Number(text.match(/· ([\d.]+) mm/)[1]),
  );
  assert.ok(Math.abs(holes - 100 * Math.PI) < 0.3, `holes: ${holes}`);
  // Ramanujan's ellipse perimeter, semi-axes 20 and 10.
  const h = (10 / 30) ** 2;
  const exact = Math.PI * 30 * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  assert.ok(Math.abs(ellipse - exact) < 0.1, `ellipse: ${ellipse} ${exact}`);
  await run(`${query(dialog)}.close()`);

  // Many outlines in one path, scaled unevenly: every subpath counts.
  const ellipsePerimeter = (a, b) => {
    const h = ((a - b) / (a + b)) ** 2;
    return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  };
  const circles = Array.from(
    { length: 200 },
    (_, i) =>
      `M${(i % 20) * 4} ${Math.floor(i / 20) * 4 + 2}a1 1 0 0 1 2 0a1 1 0 0 1-2 0z`,
  ).join("");
  const lines = Array.from({ length: 300 }, (_, i) => `M${i / 4} 0V1`).join("");
  await drop(
    "uneven.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100" fill="none"><path transform="scale(1 2)" stroke="#111111" d="${circles}"/><path transform="scale(1 2)" stroke="#222222" d="${lines}"/><rect width="9" height="9" stroke="transparent" fill="red"/></svg>`,
  );
  await openPreflight();
  const uneven = await colors();
  assert.equal(uneven.length, 3);
  const [round, straight] = uneven.map((text) =>
    Number(text.match(/· ([\d.]+) mm/)[1]),
  );
  const target = 200 * ellipsePerimeter(1, 2);
  assert.ok(Math.abs(round - target) < 0.5, `${round} instead of ${target}`);
  assert.equal(straight, 600);
  assert.match(uneven[2], /^No stroke, fill only/, "transparent is no cut");
  await run(`${query(dialog)}.close()`);
  await drop(
    "percent.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm"><rect width="100%" height="100%" fill="none" stroke="red"/></svg>`,
  );
  await openPreflight();
  assert.deepEqual(await colors(), ["#ff0000 1 shape · 400.0 mm"]);
  await run(`${query(dialog)}.close()`);

  // Generated copies count, and lead to their editable Mandala.
  await click(button("Samples"));
  await run(
    `Array.from(document.querySelectorAll('.samples button')).find(n=>n.textContent==='Rosette sample').click()`,
  );
  await frames();
  await openPreflight();
  const total = await run(
    `Array.from(document.querySelectorAll('${dialog} .colors li'),n=>Number.parseInt(n.children[2].textContent)).reduce((a,b)=>a+b)`,
  );
  assert.equal(
    total,
    await run(
      `${query(artwork)}.querySelectorAll('path,circle,rect,ellipse').length`,
    ),
  );
});
console.log(
  "PASS preflight: colors, physical cut length, transforms, outside artwork, selection and unitless files at 1280 and 400 px",
);
