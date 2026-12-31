import assert from "node:assert/strict";
import {
  artwork,
  button,
  ctrl,
  query,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const ns = 'xmlns="http://www.w3.org/2000/svg"';
// Inkscape style: linked stops, CSS, percentages, both unit systems, currentColor.
const source = `<svg ${ns} xmlns:xlink="http://www.w3.org/1999/xlink" width="80mm" height="40mm" viewBox="0 0 80 40"><style>.end{stop-color:#00f;stop-opacity:.5}</style><defs>
<linearGradient id="stops" color="lime"><stop offset="0" style="stop-color:red"/><stop offset="50%" stop-color="currentColor"/><stop offset="1" class="end"/></linearGradient>
<linearGradient id="page" xlink:href="#stops" gradientUnits="userSpaceOnUse" gradientTransform="rotate(20)"/>
<radialGradient id="ball" href="#stops" cx="30%" fx="20%" r="60%" spreadMethod="reflect"/>
<linearGradient id="same" href="#stops"/><linearGradient id="empty"/></defs>
<rect id="a" x="2" y="2" width="16" height="16" fill="url(#stops)"/>
<rect id="b" x="22" y="2" width="16" height="16" style="fill:url(#page)"/>
<g fill="url(#ball)" transform="translate(40 0) scale(1 2)"><circle id="c" cx="10" cy="5" r="4"/></g>
<rect id="d" x="62" y="2" width="16" height="16" fill="url(#same)" stroke="url(#ball)" stroke-width="2"/>
<rect id="e" x="2" y="22" width="16" height="16" fill="url(#empty)" stroke="red"/>
<rect id="f" x="22" y="22" width="10" height="10" fill="#123456"/><rect id="over" x="27" y="27" width="10" height="10" fill="#123456"/></svg>`;

await withChromium(async (page) => {
  const {
    click,
    drop,
    frames,
    key,
    layers,
    markup,
    open,
    resize,
    run,
    sidebar,
    status,
  } = page;
  const attr = (id, name) =>
    run(
      `${query(`${artwork} [id$=":${id}"]`)}.getAttribute(${JSON.stringify(name)})`,
    );
  /** Largest channel difference, and how many pixels carry ink. */
  const compare = (left, right) =>
    run(`(async()=>{
      const draw=async(text)=>{const i=new Image();i.src=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}));await i.decode();const c=document.createElement('canvas');c.width=640;c.height=320;const g=c.getContext('2d');g.drawImage(i,0,0,640,320);return g.getImageData(0,0,640,320).data};
      const a=await draw(${JSON.stringify(left)}),b=await draw(${JSON.stringify(right)});
      let worst=0,ink=0;for(let i=0;i<a.length;i++){worst=Math.max(worst,Math.abs(a[i]-b[i]));if(i%4===3&&a[i])ink++}
      return {worst,ink};
    })()`);
  const save = async (name) => {
    await click(button("Export SVG copy"));
    return page.download(name);
  };

  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`fade-${width}.svg`, source);
    assert.match(await status(), /converted to editable attributes/, "no loss");
    const original = await markup();
    assert.equal(
      await run(`${query(artwork)}.querySelectorAll('defs > *').length`),
      3,
      "equal gradients are stored once",
    );
    const exported = await save(`fade-${width}-edited.svg`);
    assert.doesNotMatch(exported, /href|style|%"\/><stop[^>]*currentColor/i);
    const same = await compare(source, exported);
    assert.ok(same.ink > 50_000 && same.worst <= 3, JSON.stringify(same));
    await drop(`again-${width}.svg`, exported);
    assert.equal(await status(), "SVG document", "exports reopen strictly");
    assert.equal(await markup(), original);

    await sidebar("left");
    assert.equal(
      await run(`${query('.layers button[title="defs"]')}`),
      null,
      "definitions are not layers",
    );
    await click('.layers .layer[title="a"]');
    await sidebar("right");
    assert.deepEqual(
      await run(
        `(({value,placeholder})=>[value,placeholder])(${query('[aria-label="Inspector"] input[name="fill"]')})`,
      ),
      ["", "Gradient"],
    );
    // Combining other shapes still works, and leaves the gradients alone.
    await sidebar("left");
    await click('.layers .layer[title="f"]');
    await click('.layers .layer[title="over"]', ctrl);
    await sidebar("right");
    await click('[aria-label="Boolean fill operations"] button');
    assert.equal(
      await run(`${query(artwork)}.querySelectorAll('defs > *').length`),
      3,
    );
    assert.notEqual(await markup(), original);
    await click(button("Undo"));
    assert.equal(await markup(), original);
  }

  // Paste into a document that uses the same name for another gradient.
  await resize(1280);
  await sidebar("left");
  await click('.layers .layer[title="d"]');
  await run(`${query(stage)}.focus()`);
  const copied = await run(
    `(()=>{const d=new DataTransfer();${query(stage)}.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:d}));return d.getData('text/plain')})()`,
  );
  assert.equal(copied.match(/<(?:linear|radial)Gradient/g).length, 2);
  await drop(
    "target.svg",
    `<svg ${ns} width="80mm" height="40mm" viewBox="0 0 80 40"><defs><linearGradient id="gradient"><stop offset="0" stop-color="black"/></linearGradient></defs><rect id="own" width="5" height="5" fill="url(#gradient)"/></svg>`,
  );
  const target = await markup();
  await run(`${query(stage)}.focus()`);
  const paste = () =>
    run(
      `(()=>{const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(copied)});${query(stage)}.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}))})()`,
    );
  await paste();
  await frames();
  assert.deepEqual(await layers(), ["d"]);
  assert.match(await attr("own", "fill"), /:gradient\)$/);
  assert.doesNotMatch(await attr("d", "fill"), /:gradient\)$/);
  const pasted = await save("target-edited.svg");
  const expected = source
    .replace(/<rect id="(?:[abef]|over)"[^>]*>/g, "")
    .replace(/<g .*<\/g>/, "")
    .replace("</svg>", '<rect width="5" height="5"/></svg>');
  const match = await compare(expected, pasted);
  assert.ok(match.worst <= 3, JSON.stringify(match));
  await paste();
  await frames();
  assert.equal(
    await run(`${query(artwork)}.querySelectorAll('defs > *').length`),
    3,
    "pasting again reuses the gradients",
  );
  await click(button("Undo"));
  await click(button("Undo"));
  assert.equal(await markup(), target);

  // Dangling and external references never get in.
  for (const paint of ["url(#nope)", "url(http://127.0.0.1:9/x.svg#g)"]) {
    await sidebar("right");
    await click('.layers .layer[title="own"]');
    await run(
      `(()=>{const n=${query('[aria-label="Inspector"] input[name="fill"]')};n.value=${JSON.stringify(paint)};n.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    await frames();
    assert.equal(await markup(), target);
  }

  // Laser preflight names gradient strokes instead of inventing a color.
  await drop("job.svg", source);
  await click(button("Laser Prep"));
  await run(
    `Array.from(document.querySelectorAll('dialog[open] button')).find(n=>/preflight/i.test(n.textContent)).click()`,
  );
  await frames();
  assert.match(
    await run(
      `${query('dialog[aria-label="Laser preflight"][open] .colors')}.innerText`,
    ),
    /Gradient\s+1 shape/,
  );
  await key("Escape");
});
console.log(
  "PASS gradients: pixel-equal import, strict reopen, Inspector, Boolean, paste with renaming, refusals and preflight at 1280 and 400 px",
);
