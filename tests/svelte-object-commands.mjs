import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const dir = await mkdtemp(join(tmpdir(), "svelte-object-"));
const chrome = spawn(
  "chromium",
  [
    "--headless",
    "--disable-frame-rate-limit",
    "--disable-gpu",
    "--remote-debugging-port=0",
    `--user-data-dir=${dir}`,
    "--window-size=1280,800",
    "about:blank",
  ],
  { stdio: "ignore" },
);
const exited = once(chrome, "exit");
let socket;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    try {
      [port] = (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split(
        "\n",
      );
    } catch {
      await delay(40);
    }
  }
  assert.ok(port, "Chromium debug port");
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  socket = new WebSocket(
    targets.find((target) => target.type === "page").webSocketDebuggerUrl,
  );
  await once(socket, "open");
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const reply = JSON.parse(event.data);
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  });
  async function send(method, params = {}) {
    const reply = await new Promise((ok) => {
      pending.set(++id, ok);
      socket.send(JSON.stringify({ id, method, params }));
    });
    if (reply.error) throw Error(reply.error.message);
    return reply.result;
  }
  async function run(expression) {
    const reply = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (reply.exceptionDetails)
      throw Error(
        reply.exceptionDetails.exception?.description ??
          reply.exceptionDetails.text,
      );
    return reply.result.value;
  }
  const waitFor = async (test, label) => {
    for (let i = 0; i < 100; i++) {
      const value = await test();
      if (value) return value;
      await delay(30);
    }
    assert.fail(label);
  };
  const stage = "[data-pyrakmon-canvas]";
  const artwork = `${stage} .paper > svg`;
  const query = (selector) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const key = async (key, windowsVirtualKeyCode, modifiers = 0, code = key) => {
    for (const type of ["rawKeyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
      });
  };
  await send("Page.navigate", {
    url: pathToFileURL(
      resolve(process.argv[2] ?? "build/pyrakmon/browser/index.html"),
    ).href,
  });
  await waitFor(
    () => run(`${query(stage)}?.dataset.tool`),
    "production editor mounts",
  );
  const clickAt = async (selector, modifiers = 0, button = "left") => {
    const [x, y, hit, hitTag] = await run(
      `(()=>{const n=${query(selector)};n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return [x,y,${JSON.stringify(selector)}.includes('.paper')?!!hit?.closest(${JSON.stringify(stage)}):n.contains(hit),hit?.outerHTML?.slice(0,120)]})()`,
    );
    assert.equal(
      hit,
      true,
      `real pointer reaches ${selector} at ${x},${y}; got ${hitTag}`,
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      modifiers,
    });
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button,
        buttons: type === "mousePressed" ? (button === "right" ? 2 : 1) : 0,
        clickCount: 1,
        modifiers,
      });
  };
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="6cm" viewBox="12 -4 84 60" stroke="#233344">
  <rect id="a" x="22" y="4" width="20" height="10" fill="red"/>
  <rect id="b" x="38" y="4" width="20" height="10" fill="blue"/>
  <rect id="c" x="54" y="4" width="20" height="10" fill="lime"/>
  <rect id="d" x="70" y="4" width="20" height="10" fill="orange"/>
  <g id="parent" transform="translate(3 5) scale(1.1)">
    <g id="container" transform="translate(12 21) rotate(12)" fill="#27a" stroke-width="2" opacity="1">
      <rect id="inner" x="10" y="0" width="11" height="7" transform="scale(1.25 .9)" fill="inherit" stroke-width="invalid"/>
      <g id="nested" fill="#e92"><circle id="dot" cx="33" cy="4" r="3"/></g>
    </g>
    <g id="effect" opacity="0.5"><rect id="back" x="52" y="24" width="15" height="10"/><rect id="face" x="57" y="27" width="14" height="10"/></g>
  </g>
</svg>`;
  const layer = (id) => `.layers button[title="${id}"]`;
  const art = (id) => `${artwork} [id$=":${id}"]`;
  const button = (label) => `button[aria-label="${label}"]`;
  const item = (label) => `[role="menuitem"][aria-label="${label}"]`;
  const menu = '[role="menu"][aria-label="Canvas and Layers actions"]';
  const selected = () =>
    run(
      `Array.from(document.querySelectorAll('.layers [aria-pressed="true"]'), n => n.title)`,
    );
  const children = (sel) =>
    run(`Array.from(${query(sel)}.children, n => n.id.split(':').pop())`);
  const markup = () => run(`${query(artwork)}.outerHTML`);
  const focused = (sel) => run(`document.activeElement === ${query(sel)}`);
  const load = async (svg, name) => {
    await run(
      `(()=>{const t=new DataTransfer();t.items.add(new File([${JSON.stringify(svg)}],${JSON.stringify(name)},{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t}))})()`,
    );
    if (name.startsWith("reopened-")) {
      const discard = "dialog[open] .replacement-discard";
      await waitFor(() => run(`!!${query(discard)}`), "guarded reopen");
      await clickAt(discard);
    }
    await waitFor(
      () =>
        run(`${query(".filename")}?.textContent === ${JSON.stringify(name)}`),
      `load ${name}`,
    );
  };
  const afterFrames = () =>
    run(
      "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
    );
  async function activate(label) {
    assert.ok(await run(`!${query(item(label))}.disabled`), `${label} enabled`);
    await clickAt(item(label));
    await afterFrames();
  }
  async function undo(before, selection) {
    await key("z", 90, 0, "KeyZ");
    assert.equal(await markup(), before, "one keyboard Undo restores SVG");
    assert.deepEqual(await selected(), selection, "Undo restores selection");
  }
  const chord = {
    duplicate: ["d", 68, 2, "KeyD"],
    ungroup: ["G", 71, 10, "KeyG"],
    raise: ["]", 221, 2, "BracketRight"],
    lower: ["[", 219, 2, "BracketLeft"],
    front: ["}", 221, 10, "BracketRight"],
    back: ["{", 219, 10, "BracketLeft"],
  };
  const screenshotDir = process.env.PYRAKMON_SCREENSHOTS;
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  async function shot(width, label) {
    if (!screenshotDir) return;
    await afterFrames();
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(
      join(screenshotDir, `${width}-${label}.png`),
      Buffer.from(data, "base64"),
    );
  }
  const downloads = join(dir, "downloads");
  await mkdir(downloads);
  await send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  function readExport(name) {
    return waitFor(
      () => readFile(join(downloads, name), "utf8").catch(() => null),
      name,
    );
  }
  const exportCopy = () => clickAt(button("Export SVG copy"));
  const paint = () =>
    run(
      `['inner','dot'].map(id=>{const el=document.querySelector(${JSON.stringify(artwork)}+' [id$=":'+id+'"]');const m=el.getCTM(),s=getComputedStyle(el);return [[m.a,m.b,m.c,m.d,m.e,m.f].map(x=>Math.round(x*1e4)/1e4),s.fill,s.stroke,s.strokeWidth]})`,
    );
  const topAtOverlap = () =>
    run(
      `(()=>{const p=new DOMPoint(40,9).matrixTransform(${query(artwork)}.getScreenCTM());return document.elementsFromPoint(p.x,p.y).find(n=>n instanceof SVGRectElement && n.closest('.paper'))?.id.split(':').pop()})()`,
    );
  for (const width of [400, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await afterFrames();
    const closeGuide = button("Close guide");
    if (await run(`!!${query(closeGuide)}`)) await clickAt(closeGuide);
    await load(source, `objects-${width}.svg`);
    await afterFrames();
    await exportCopy();
    const baseline = await readExport(`objects-${width}-edited.svg`);
    await rm(join(downloads, `objects-${width}-edited.svg`));

    await clickAt(art("a"), 0, "right");
    assert.deepEqual(await selected(), ["a"]);
    assert.ok(
      await run(`!!${query(item("Duplicate"))}`),
      "canvas menu offers Duplicate",
    );
    await shot(width, "canvas-menu");
    const beforeDuplicate = await markup();
    await activate("Duplicate");
    assert.ok(await focused(stage), "canvas menu returns focus to canvas");
    assert.deepEqual(await selected(), ["a-copy"]);
    assert.deepEqual(await children(artwork), [
      "a",
      "a-copy",
      "b",
      "c",
      "d",
      "parent",
    ]);
    const duplicated = await markup();
    await undo(beforeDuplicate, ["a"]);
    await key("Z", 90, 8, "KeyZ");
    assert.equal(
      await markup(),
      duplicated,
      "Redo restores duplicated artwork",
    );
    assert.deepEqual(await selected(), ["a-copy"], "Redo selects the copy");
    await undo(beforeDuplicate, ["a"]);
    await key(...chord.duplicate);
    assert.equal(await markup(), duplicated, "Duplicate shortcut matches menu");
    assert.ok(
      await run(`${query(button("Redo"))}.disabled`),
      "new edit clears Redo",
    );
    await undo(beforeDuplicate, ["a"]);

    const openLeft = button("Open left sidebar");
    if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
    await clickAt(layer("container"));
    const beforeGroupCopy = await markup();
    await key(...chord.duplicate);
    assert.deepEqual(await selected(), ["container-copy"]);
    assert.deepEqual(await children(art("container-copy")), [
      "inner-copy",
      "nested-copy",
    ]);
    assert.deepEqual(await children(art("nested-copy")), ["dot-copy"]);
    const groupCopy = await markup();
    await clickAt(layer("container"));
    await key(...chord.duplicate);
    assert.deepEqual(await selected(), ["container-copy-2"]);
    assert.deepEqual(await children(art("container-copy-2")), [
      "inner-copy-2",
      "nested-copy-2",
    ]);
    await undo(groupCopy, ["container"]);
    await undo(beforeGroupCopy, ["container"]);
    await clickAt(layer("container"), 0, "right");
    const beforeUngroup = await markup();
    const beforePaint = await paint();
    await activate("Ungroup");
    assert.deepEqual(await children(art("parent")), [
      "inner",
      "nested",
      "effect",
    ]);
    assert.deepEqual(await selected(), ["inner", "nested"]);
    assert.deepEqual(
      await paint(),
      beforePaint,
      "effective CTMs and paint are unchanged",
    );
    assert.ok(
      await focused(layer("inner")),
      "Layers action focuses first result, not a stale row",
    );
    await shot(width, "ungroup");
    const ungrouped = await markup();
    await undo(beforeUngroup, ["container"]);
    await key(...chord.ungroup);
    assert.equal(await markup(), ungrouped, "Ungroup shortcut matches menu");
    await undo(beforeUngroup, ["container"]);

    await clickAt(layer("effect"), 0, "right");
    assert.ok(await run(`${query(item("Ungroup"))}.disabled`));
    assert.match(await run(`${query(menu)}.innerText`), /group opacity/i);
    await key("Escape", 27);
    assert.ok(
      await focused(layer("effect")),
      "Escape restores invoking Layers row",
    );
    await key(...chord.ungroup);
    assert.equal(
      await markup(),
      beforeUngroup,
      "shortcut also refuses group opacity",
    );
    assert.match(
      await run(`${query(".status")}.textContent`),
      /group opacity/i,
    );

    // Close the compact Layers overlay so real canvas pointers can reach the art.
    const closeLeft = button("Close left sidebar");
    if (width === 400 && (await run(`!!${query(closeLeft)}`)))
      await clickAt(closeLeft);
    await clickAt(art("a"));
    await clickAt(art("c"), 8);
    const beforeStack = await markup();
    assert.deepEqual(await selected(), ["a", "c"]);
    assert.equal(await topAtOverlap(), "b", "later SVG sibling paints above a");
    await key("F10", 121, 8);
    await key("End", 35);
    await key("ArrowUp", 38);
    await key("ArrowUp", 38);
    await key("ArrowUp", 38);
    assert.ok(
      await focused(item("Bring forward")),
      "menu arrow keys reach stacking commands",
    );
    await key("Enter", 13);
    assert.deepEqual(await children(artwork), ["b", "a", "d", "c", "parent"]);
    assert.deepEqual(await selected(), ["a", "c"]);
    assert.ok(await focused(stage));
    assert.equal(
      await topAtOverlap(),
      "a",
      "Bring forward changes the topmost paint at overlap",
    );
    await shot(width, "stacking");
    const raised = await markup();
    await undo(beforeStack, ["a", "c"]);
    await key(...chord.raise);
    assert.equal(await markup(), raised, "stacking shortcut matches menu");
    await undo(beforeStack, ["a", "c"]);
    await key(...chord.lower);
    assert.deepEqual(await children(artwork), ["a", "c", "b", "d", "parent"]);
    await undo(beforeStack, ["a", "c"]);
    await key(...chord.back);
    assert.deepEqual(await children(artwork), ["a", "c", "b", "d", "parent"]);
    await undo(beforeStack, ["a", "c"]);
    await key(...chord.front);
    assert.deepEqual(await children(artwork), ["b", "d", "parent", "a", "c"]);
    assert.deepEqual(await selected(), ["a", "c"]);
    const atFront = await markup();
    await key(...chord.front);
    assert.equal(await markup(), atFront, "stacking at limit is a no-op");
    await undo(beforeStack, ["a", "c"]);
    await exportCopy();
    assert.equal(
      await readExport(`objects-${width}-edited.svg`),
      baseline,
      "one-step Undo exports byte-identical SVG",
    );
    await rm(join(downloads, `objects-${width}-edited.svg`));

    await clickAt(art("c"));
    await clickAt(art("c"), 0, "right");
    await activate("Duplicate");
    await clickAt(art("a"));
    await clickAt(art("inner"), 9); // Alt+Shift drills into a different parent.
    await key("F10", 121, 8);
    assert.ok(await run(`${query(item("Bring forward"))}.disabled`));
    assert.match(await run(`${query(menu)}.innerText`), /same parent/i);
    await key("Escape", 27);
    if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
    await clickAt(layer("container"), 0, "right");
    await activate("Ungroup");
    await exportCopy();
    const edited = await readExport(`objects-${width}-edited.svg`);
    assert.match(edited, /width="84mm" height="6cm" viewBox="12 -4 84 60"/);
    assert.match(edited, /id="c-copy"/);
    assert.doesNotMatch(edited, /id="container"|data-pyrakmon|class=|style=/);
    const afterPaint = await paint();
    await load(edited, `reopened-${width}.svg`);
    assert.deepEqual(
      await paint(),
      afterPaint,
      "reopened artwork preserves transform and paint",
    );
    assert.deepEqual(await children(artwork), [
      "a",
      "b",
      "c",
      "c-copy",
      "d",
      "parent",
    ]);
    assert.deepEqual(await children(art("parent")), [
      "inner",
      "nested",
      "effect",
    ]);
    await clickAt(button("Samples"));
    await clickAt(".samples button:first-child");
    await waitFor(
      () => run(`!!${query(`${artwork} [data-vs-mandala]`)}`),
      "linked rosette loads",
    );
    await key("F10", 121, 8);
    for (const command of [
      "Duplicate",
      "Ungroup",
      "Bring forward",
      "Send backward",
      "Bring to front",
      "Send to back",
    ]) {
      assert.ok(
        await run(`${query(item(command))}.disabled`),
        `${command} protects linked artwork`,
      );
    }
    assert.match(
      await run(`${query(menu)}.innerText`),
      /Linked Mandala artwork/,
    );
    await key("Escape", 27);
    assert.ok(await focused(stage));
    if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
    await clickAt(layer("Center"), 0, "right");
    const linked = await markup();
    assert.ok(await run(`${query(item("Bring forward"))}.disabled`));
    assert.match(
      await run(`${query(menu)}.innerText`),
      /cannot cross linked Mandala/,
    );
    await key("Escape", 27);
    await key(...chord.front);
    assert.equal(
      await markup(),
      linked,
      "stacking a sibling cannot cross the linked group",
    );
    console.log(
      `PASS ${width}×760: canvas/Layers commands, shortcuts, focus, selection, paint/CTMs, byte-exact Undo, physical export and reopen`,
    );
  }
} finally {
  socket?.close();
  chrome.kill();
  await exited;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
