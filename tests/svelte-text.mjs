import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  artwork,
  button,
  editorUrl,
  query,
  shift,
  stage,
  withChromium,
} from "./svelte-harness.mjs";
import { withSvgTable } from "./svelte-svg-font.mjs";

const files = "node_modules/@fontsource/inter/files/inter-latin-400-normal";
const woff = resolve(`${files}.woff`);
const source = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 200 100"><rect id="plate" width="200" height="100" fill="none" stroke="#111"/></svg>`;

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
    send,
    waitFor,
  } = page;
  const dialog = 'dialog[aria-label="Add text"][open]';
  const field = (label) => `${dialog} [aria-label="${label}"]`;
  const add = `${dialog} .workflow-primary`;
  const ready = () => run(`!${query(add)}.disabled`);
  const problem = () => run(`${query(`${dialog} .problem`)}.textContent`);
  const type = async (label, text) => {
    await click(field(label));
    await run(`${query(field(label))}.select()`);
    await send("Input.insertText", { text });
    await frames();
  };
  const font = async (path) => {
    const { root } = await send("DOM.getDocument", { depth: -1 });
    const { nodeId } = await send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: `${dialog} input[type="file"]`,
    });
    await send("DOM.setFileInputFiles", { nodeId, files: [path] });
  };

  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`text-${width}.svg`, source);
    const original = await markup();
    await run(`${query(stage)}.focus()`);
    await key("t", shift);
    assert.equal(
      await run(`document.activeElement.getAttribute('aria-label')`),
      "Text",
      "ready to type",
    );
    await send("Input.insertText", { text: "AVATo fi\nHÄ" });
    if (width === 1280) {
      assert.equal(await ready(), false, "needs a font first");
      await font(resolve("package.json"));
      await waitFor(problem, "bad font is explained");
      assert.match(await problem(), /no usable outlines/);
      await font(resolve(`${files}.woff2`));
      await waitFor(async () => /WOFF2/.test(await problem()), "names WOFF2");
      await font(woff);
    }
    await waitFor(ready, "font loads and stays for the next text");
    await type("Capital letter height", "10");
    await click(add);
    assert.deepEqual(await layers(), ["AVATo-fi-HÄ"]);
    assert.equal(
      await run(`document.activeElement === ${query(stage)}`),
      true,
      "back on the canvas",
    );

    // Compare with Chromium drawing the same font as live text.
    const match = await run(`(async()=>{
      const bytes=Uint8Array.from(atob(${JSON.stringify((await readFile(woff)).toString("base64"))}),c=>c.charCodeAt(0));
      const face=new FontFace('reference',bytes);await face.load();document.fonts.add(face);
      const node=${query(artwork)}.lastElementChild,box=node.getBBox(),d=node.getAttribute('d');
      const em=20/(1490/2048),k=4; // Inter: capitals are 1490 of 2048 units; 10 mm = 20 user units
      const draw=(paint)=>{const c=document.createElement('canvas');c.width=900;c.height=400;const g=c.getContext('2d',{willReadFrequently:true});paint(g);return g.getImageData(0,0,900,400).data};
      const a=draw(g=>{g.setTransform(k,0,0,k,10,100);g.fill(new Path2D(d))});
      const b=draw(g=>{g.setTransform(k,0,0,k,10,100);g.font=em+'px reference';g.fontKerning='normal';g.letterSpacing='0.0001px';g.textRendering='geometricPrecision';g.fillText('AVATo fi',0,0);g.fillText('HÄ',0,em*1.3)});
      let off=0,ink=0;for(let i=3;i<a.length;i+=4){off+=Math.abs(a[i]-b[i]);ink+=b[i]}
      const h=node.getScreenCTM().a/${query(artwork)}.getScreenCTM().a;
      return {error:off/ink,ink,scale:h,center:[box.x+box.width/2+node.transform.baseVal[0].matrix.e,box.y+box.height/2+node.transform.baseVal[0].matrix.f]};
    })()`);
    assert.ok(match.ink > 0);
    assert.ok(match.error < 0.05, `outline matches live text: ${match.error}`);
    assert.ok(
      Math.abs(match.center[0] - 100) < 0.01 &&
        Math.abs(match.center[1] - 50) < 0.01,
      `centred on the artboard: ${match.center}`,
    );
    const added = await markup();
    await click(button("Export SVG copy"));
    const exported = await page.download(`text-${width}-edited.svg`);
    assert.doesNotMatch(exported, /<text|font-family/);
    await click(button("Undo"));
    assert.equal(await markup(), original, "one Undo removes it");
    await drop(`reopened-${width}.svg`, exported);
    assert.equal(
      await run(`${query(artwork)}.lastElementChild.getAttribute('d')`),
      added.match(/ d="([^"]+)"/)[1],
    );

    // Refuse what can't be drawn correctly.
    await run(`${query(stage)}.focus()`);
    await key("t", shift);
    for (const [text, reason] of [
      ["שלום", /writing system/],
      ["漢字", /no 漢 字/],
      ["ok ☃", /no ☃/],
    ]) {
      await type("Text", text);
      assert.match(await problem(), reason);
      assert.equal(await ready(), false);
    }
    await type("Text", "ok");
    assert.equal(await ready(), true);
    await type("Capital letter height", "0");
    assert.equal(await ready(), false);
    await type("Capital letter height", "5");
    await key("Escape");
    await frames();
    assert.equal(await run(`${query(dialog)}`), null);
  }

  // A font may carry an SVG document per glyph. It must never reach the page.
  const scratch = await mkdtemp(join(tmpdir(), "pyrakmon-font-"));
  try {
    const path = join(scratch, "svg-glyphs.ttf");
    await writeFile(
      path,
      await withSvgTable(
        woff,
        `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10" onload="window.fontMarkupRan=true"><rect class="from-font" width="10" height="10"/></svg>`,
      ),
    );
    await open();
    await resize(1280);
    await drop("svg-font.svg", source);
    await run(`(()=>{
      window.fontMarkup=0;
      const seen=(node)=>node.nodeType===1&&(node.matches('.from-font,[onload]')||node.querySelector('.from-font,[onload]'));
      new MutationObserver(records=>{for(const {addedNodes} of records)for(const node of addedNodes)if(seen(node))window.fontMarkup++})
        .observe(document,{childList:true,subtree:true});
    })()`);
    await run(`${query(stage)}.focus()`);
    await key("t", shift);
    await font(path);
    await send("Input.insertText", { text: "HI" });
    await waitFor(ready, "a font with SVG glyphs still gives outlines");
    await click(add);
    assert.deepEqual(await layers(), ["HI"]);
    // Glyph images would be decoded and inserted asynchronously.
    await run("new Promise(ok=>setTimeout(ok,300))");
    assert.equal(await run("window.fontMarkup"), 0, "no markup from the font");
    assert.equal(await run("window.fontMarkupRan"), undefined);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }

  // Installed fonts, where the browser allows it.
  await send("Browser.grantPermissions", {
    permissions: ["localFonts"],
  }).catch(() => {});
  await open(editorUrl);
  await resize(1280);
  await run(`${query(stage)}.focus()`);
  await key("t", shift);
  await waitFor(
    () =>
      run(
        `${query(`${dialog} select[aria-label="Font"]`)}?.options.length > 0`,
      ),
    "installed fonts are listed once permitted",
  );
  await send("Input.insertText", { text: "Hi" });
  await waitFor(ready, "an installed font works");
});
console.log(
  "PASS text: outlines match live text, physical letter height, installed and file fonts, no markup from SVG fonts, refusals, export and Undo at 1280 and 400 px",
);
