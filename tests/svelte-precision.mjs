import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const dir = await mkdtemp(join(tmpdir(), "svelte-precision-"));
const chrome = spawn(
  "chromium",
  [
    "--headless",
    "--disable-frame-rate-limit",
    "--disable-gpu",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--remote-debugging-port=0",
    `--user-data-dir=${dir}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const exited = once(chrome, "exit");
let socket;
try {
  const waitFor = async (test, label) => {
    for (let i = 0; i < 100; i++) {
      const value = await test();
      if (value) return value;
      await delay(30);
    }
    assert.fail(label);
  };
  const port = await waitFor(
    async () =>
      (
        await readFile(join(dir, "DevToolsActivePort"), "utf8").catch(() => "")
      ).split("\n")[0],
    "Chromium debug port",
  );
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  socket = new WebSocket(
    targets.find((target) => target.type === "page").webSocketDebuggerUrl,
  );
  await once(socket, "open", { signal: AbortSignal.timeout(5000) });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const reply = JSON.parse(event.data);
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  });
  async function send(method, params = {}) {
    const reply = await new Promise((ok, reject) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(
          Error(`Chromium did not answer ${method}: ${JSON.stringify(params)}`),
        );
      }, 5000);
      pending.set(requestId, (value) => {
        clearTimeout(timer);
        ok(value);
      });
      socket.send(JSON.stringify({ id: requestId, method, params }));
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
  const stage = "[data-pyrakmon-canvas]";
  const artwork = `${stage} .paper > svg`;
  const query = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const button = (label) => `button[aria-label=${JSON.stringify(label)}]`;
  const frame = () =>
    run(
      "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
    );
  const mouse = (type, [x, y], buttons, modifiers = 0) =>
    send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      buttons,
      modifiers,
      button:
        buttons === 4
          ? "middle"
          : type === "mouseMoved" && !buttons
            ? "none"
            : "left",
      clickCount: 1,
    });
  async function move([x, y], buttons) {
    await run("window.lastMove = null");
    // CDP occasionally coalesces moves around pointer capture. Retry only an
    // absolute move, and require delivery of the native event before asserting.
    let failed;
    for (let retry = 0; retry < 3; retry++) {
      void mouse("mouseMoved", [x, y], buttons).catch((error) => {
        failed = error;
      });
      for (let check = 0; check < 8; check++) {
        if (failed) throw failed;
        if (
          await run(
            `!!lastMove && lastMove[2] === ${buttons} && Math.hypot(lastMove[0]-(${x}),lastMove[1]-(${y})) < 1`,
          )
        )
          return;
        await delay(15);
      }
    }
    assert.fail(`Trusted pointer move to ${x}, ${y} was not delivered`);
  }
  async function click(selector, modifiers = 0) {
    const hit = await run(
      `(()=>{const n=${query(selector)};if(!n)return null;n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();const x=r.x+r.width*0.33,y=r.y+r.height*0.33;return [x,y,n.contains(document.elementFromPoint(x,y))]})()`,
    );
    assert.ok(
      hit?.[2],
      `trusted pointer can reach ${selector}: ${JSON.stringify(hit)}`,
    );
    await mouse("mousePressed", hit, 1, modifiers);
    await mouse("mouseReleased", hit, 0, modifiers);
    await frame();
  }
  const alt = (down) =>
    send("Input.dispatchKeyEvent", {
      type: down ? "rawKeyDown" : "keyUp",
      key: "Alt",
      code: "AltLeft",
      windowsVirtualKeyCode: 18,
      modifiers: down ? 1 : 0,
    });
  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="84mm" height="6cm" viewBox="3 -7 100 80"><g id="parent" transform="translate(15 7)"><g id="nested" transform="rotate(90) scale(2 1)"><rect id="a" width="4" height="5" fill="#d5b6fe" transform="translate(0 0)"/></g></g><rect id="b" x="35" y="23" width="9" height="6" fill="#92e4cf"/><rect id="c" x="72" y="44" width="6" height="10" fill="#f2cb87"/></svg>';
  function drop(svg, name) {
    return run(
      `(()=>{const dataTransfer=new DataTransfer();dataTransfer.items.add(new File([${JSON.stringify(svg)}],${JSON.stringify(name)},{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer}))})()`,
    );
  }
  const bounds = (id) =>
    run(
      `(()=>{const n=${query(`${artwork} [id$=":${id}"]`)},r=${query(artwork)},b=n.getBBox(),m=r.getScreenCTM().inverse().multiply(n.getScreenCTM());const ps=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(m));const xs=ps.map(p=>p.x),ys=ps.map(p=>p.y);return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)].map(x=>Math.round(x*100)/100)})()`,
    );
  const geometry = () => Promise.all(["a", "b", "c"].map(bounds));
  const svg = () => run(`${query(artwork)}.outerHTML`);
  const screen = (x, y) =>
    run(
      `(()=>{const p=new DOMPoint(${x},${y}).matrixTransform(${query(artwork)}.getScreenCTM());return [p.x,p.y]})()`,
    );
  async function checkGridOrigin() {
    const dot = await run(`(()=>{
      const p=${query("svg.overlay pattern")}, circle=p.firstElementChild;
      const matrix=p.patternTransform.baseVal.getItem(0).matrix;
      const screen=p.ownerSVGElement.getScreenCTM();
      const point=new DOMPoint(p.x.baseVal.value+circle.cx.baseVal.value,p.y.baseVal.value+circle.cy.baseVal.value).matrixTransform(matrix).matrixTransform(screen);
      return [point.x,point.y];
    })()`);
    const origin = await screen(3, -7);
    assert.ok(
      Math.hypot(dot[0] - origin[0], dot[1] - origin[1]) < 0.1,
      "visible grid follows the document origin",
    );
  }
  const screenshots = process.env.PYRAKMON_SCREENSHOTS;
  const screenshot = async (name) => {
    if (!screenshots) return;
    await mkdir(screenshots, { recursive: true });
    const { data } = await send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    await writeFile(
      join(screenshots, name + ".png"),
      Buffer.from(data, "base64"),
    );
  };
  const initial = [
    [10, 7, 15, 15],
    [35, 23, 44, 29],
    [72, 44, 78, 54],
  ];
  for (const width of [400, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", {
      url: pathToFileURL(
        resolve(process.argv[2] ?? "build/pyrakmon/browser/index.html"),
      ).href,
    });
    await send("Page.bringToFront");
    await waitFor(
      () => run(`${query(stage)}?.dataset.tool`),
      "production editor mounts",
    );
    if (await run(`!!${query(button("Close guide"))}`))
      await click(button("Close guide"));
    await run(
      `window.inputTrust=[]; for(const type of ['pointerdown','pointermove','pointerup','click','keydown','keyup']) document.addEventListener(type,e=>{if(!e.target.matches?.('a[download]'))inputTrust.push([type,e.isTrusted])},true)`,
    );
    await run(
      `${query(stage)}.addEventListener('pointerdown', e => window.canvasPointerId = e.pointerId, true)`,
    );
    await run(
      `document.addEventListener('pointermove', e => { if(e.isTrusted) window.lastMove=[e.clientX,e.clientY,e.buttons] }, true)`,
    );
    await drop(source, `precision-${width}.svg`);
    await waitFor(
      () => run(`!!${query(`${artwork} [id$=":a"]`)}`),
      "precision fixture loads",
    );
    assert.deepEqual(await geometry(), initial);
    const original = await svg();
    for (const [id, modifiers] of [
      ["c", 0],
      ["a", 9],
      ["b", 8],
    ])
      await click(`${artwork} [id$=":${id}"]`, modifiers);
    assert.equal(
      await run(
        `document.querySelectorAll('.layers [aria-pressed="true"]').length`,
      ),
      3,
    );
    const openRight = button("Open right sidebar");
    if (await run(`!!${query(openRight)}`)) await click(openRight);
    const snap = button("Snap moves to grid");
    assert.equal(
      await run(`${query(snap)}.getAttribute("aria-pressed")`),
      "false",
      "grid snap is opt-in",
    );
    await click(button("Align top"));
    assert.deepEqual(await geometry(), [
      [10, 7, 15, 15],
      [35, 7, 44, 13],
      [72, 7, 78, 17],
    ]);
    await click(button("Undo"));
    assert.equal(await svg(), original);
    for (const [label, expected] of [
      [
        "Align horizontal centers",
        [
          [41.5, 7, 46.5, 15],
          [39.5, 23, 48.5, 29],
          [41, 44, 47, 54],
        ],
      ],
      [
        "Align right",
        [
          [73, 7, 78, 15],
          [69, 23, 78, 29],
          [72, 44, 78, 54],
        ],
      ],
      [
        "Align vertical centers",
        [
          [10, 26.5, 15, 34.5],
          [35, 27.5, 44, 33.5],
          [72, 25.5, 78, 35.5],
        ],
      ],
      [
        "Align bottom",
        [
          [10, 46, 15, 54],
          [35, 48, 44, 54],
          [72, 44, 78, 54],
        ],
      ],
    ]) {
      await click(button(label));
      assert.deepEqual(await geometry(), expected, label);
      await click(button("Undo"));
      assert.equal(await svg(), original);
    }
    await click(button("Align left"));
    assert.deepEqual(await geometry(), [
      [10, 7, 15, 15],
      [10, 23, 19, 29],
      [10, 44, 16, 54],
    ]);
    await click(button("Align left"));
    await click(button("Undo"));
    assert.equal(
      await svg(),
      original,
      "already aligned does not add a history step",
    );
    await click(button("Distribute horizontally"));
    assert.deepEqual(await geometry(), [
      [10, 7, 15, 15],
      [39, 23, 48, 29],
      [72, 44, 78, 54],
    ]);
    await click(button("Undo"));
    assert.equal(await svg(), original);
    await click(button("Distribute vertically"));
    assert.deepEqual(await geometry(), [
      [10, 7, 15, 15],
      [35, 26.5, 44, 32.5],
      [72, 44, 78, 54],
    ]);
    await click(button("Undo"));
    assert.equal(await svg(), original);
    await click(snap);
    await checkGridOrigin();
    assert.match(
      await run(`${query(".snap-indicator")}.textContent`),
      /Grid snap on/,
    );
    await screenshot(`${width}-precision-controls`);
    if (width === 400) await click(button("Collapse right sidebar"));
    const clearSelection = await screen(50, 58);
    await mouse("mousePressed", clearSelection, 1);
    await mouse("mouseReleased", clearSelection, 0);
    await frame();
    const start = await screen(37, 24.5),
      end = await screen(44, 30.5);
    const earlier = await screen(40, 28.5);
    assert.equal(
      await run(
        `document.elementFromPoint(${start[0]},${start[1]}).id.split(':').pop()`,
      ),
      "b",
    );
    await mouse("mousePressed", start, 1);
    await move(earlier, 1);
    await move(end, 1);
    await frame();
    assert.deepEqual(
      await bounds("b"),
      [43, 33, 52, 39],
      "snapped artwork updates before release",
    );
    assert.ok(await run(`!!${query(".snap-guide")}`));
    await screenshot(`${width}-snapped-drag-preview`);
    assert.ok(
      await run(`${query(stage)}.hasPointerCapture(canvasPointerId)`),
      "drag still owns pointer capture before release",
    );
    await mouse("mouseReleased", end, 0);
    await frame();
    assert.deepEqual(
      await bounds("b"),
      [43, 33, 52, 39],
      "pointer release commits the snap preview",
    );
    assert.ok(await run(`!${query(".snap-guide")}`));
    const downloads = join(dir, `downloads-${width}`);
    await mkdir(downloads);
    await send("Page.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloads,
    });
    await click(button("Export SVG copy"));
    const exported = await waitFor(
      () =>
        readFile(
          join(downloads, `precision-${width}-edited.svg`),
          "utf8",
        ).catch(() => null),
      "downloaded precision export",
    );
    assert.match(exported, /width="84mm" height="6cm" viewBox="3 -7 100 80"/);
    assert.match(exported, /translate\(8 10\)/);
    assert.doesNotMatch(exported, /snap-|pyrakmon|class="overlay"/);
    await click(button("Undo"));
    assert.equal(await svg(), original, "one Undo restores pre-drag SVG");
    assert.equal(
      await run(`${query(button("Undo"))}.disabled`),
      true,
      "draft frames add no history",
    );

    await click(button("Zoom in"));
    const zoomedStart = await screen(37, 24.5);
    assert.notDeepEqual(zoomedStart, start, "zoom changes the screen mapping");
    const panStart = await screen(52, 50),
      panEnd = [panStart[0] + 21, panStart[1] + 15];
    await mouse("mousePressed", panStart, 4);
    await move(panEnd, 4);
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: panEnd[0],
      y: panEnd[1],
      button: "middle",
      buttons: 0,
      clickCount: 1,
    });
    await frame();
    assert.notDeepEqual(
      await screen(37, 24.5),
      zoomedStart,
      "middle-button pan changes the screen mapping",
    );
    await checkGridOrigin();
    const movedStart = await screen(37, 24.5),
      movedEnd = await screen(44, 30.5);
    await mouse("mousePressed", movedStart, 1);
    await move(movedEnd, 1);
    await frame();
    assert.deepEqual(
      await bounds("b"),
      [43, 33, 52, 39],
      "same document snap under pan/zoom",
    );
    await alt(true);
    await frame();
    const bypass = await bounds("b");
    assert.ok(
      Math.abs(bypass[0] - 42) < 0.2 && Math.abs(bypass[1] - 29) < 0.2,
      `Alt temporarily bypasses snapping: ${bypass}`,
    );
    assert.ok(await run(`!${query(".snap-guide")}`));
    await alt(false);
    await frame();
    assert.deepEqual(
      await bounds("b"),
      [43, 33, 52, 39],
      "releasing Alt resumes snap in the same gesture",
    );
    await mouse("mouseReleased", movedEnd, 0);
    await frame();
    await click(button("Undo"));
    assert.equal(await svg(), original);
    const nestedStart = await screen(11.5, 9),
      nestedEnd = await screen(16.5, 13);
    await mouse("mousePressed", nestedStart, 1, 1); // Alt drills into the nested groups.
    await move(nestedEnd, 1);
    await frame();
    assert.deepEqual(
      await bounds("a"),
      [13, 13, 18, 21],
      "nested shape snaps in document units",
    );
    await mouse("mouseReleased", nestedEnd, 0);
    await frame();
    assert.deepEqual(await bounds("a"), [13, 13, 18, 21]);
    await click(button("Undo"));
    assert.equal(await svg(), original);
    for (const [id, modifiers] of [
      ["c", 0],
      ["a", 9],
      ["b", 8],
    ])
      await click(`${artwork} [id$=":${id}"]`, modifiers);
    if (width === 400) await click(openRight);
    await click(button("Distribute horizontally"));
    assert.deepEqual(
      await geometry(),
      [
        [10, 7, 15, 15],
        [39, 23, 48, 29],
        [72, 44, 78, 54],
      ],
      "distribution ignores pan, zoom and grid snap",
    );
    const distributed = await svg();
    await click(button("Undo"));
    assert.equal(await svg(), original);
    await click(button("Redo"));
    assert.equal(
      await svg(),
      distributed,
      "Redo restores distributed geometry",
    );
    await click(button("Undo"));
    assert.equal(await svg(), original);
    await drop(exported, `reopened-${width}.svg`);
    await waitFor(
      async () => (await bounds("b"))[0] === 43,
      "committed snapped geometry survives reopen",
    );
    assert.equal(
      await run(
        `${query(artwork)}.getAttribute('width') + ' × ' + ${query(artwork)}.getAttribute('height')`,
      ),
      "84mm × 6cm",
    );
    const trusted = await run("inputTrust");
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "click",
      "keydown",
      "keyup",
    ])
      assert.ok(
        trusted.some(([event, isTrusted]) => event === type && isTrusted),
      );
    assert.ok(
      trusted.every(([, isTrusted]) => isTrusted),
      "no synthetic mouse/pointer events",
    );
    console.log(
      `PASS precision ${width}×760: trusted controls, nested geometry, equal gaps, live snap and Alt bypass, pan/zoom, physical SVG export/reopen and Undo`,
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
