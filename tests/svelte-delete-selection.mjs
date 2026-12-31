import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const dir = await mkdtemp(join(tmpdir(), "svelte-delete-"));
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
  let picker;
  socket.addEventListener("message", (event) => {
    const reply = JSON.parse(event.data);
    if (reply.method === "Page.fileChooserOpened") picker = reply.params;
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
  await run(`${query('button[aria-label="Close guide"]')}.click()`);
  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="12 -4 40 30"><rect id="first" x="20" y="0" width="5" height="4"/><circle id="second" cx="35" cy="10" r="3"/><rect id="third" x="43" y="18" width="5" height="5"/><path id="curve" d="M 14 2 L 17 2 L 17 5 L 14 5 Z"/></svg>';
  await run(
    `(()=>{const t=new DataTransfer();t.items.add(new File([${JSON.stringify(source)}],'delete.svg',{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t}))})()`,
  );
  await waitFor(
    () => run(`!!${query(`${artwork} [id$=":first"]`)}`),
    "deletion fixture loads",
  );
  const clickAt = async (
    selector,
    modifiers = 0,
    button = "left",
    exactHit = false,
  ) => {
    const [x, y, hit, hitTag] = await run(
      `(()=>{const n=${query(selector)};n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();if(${exactHit}){for(let y=Math.floor(r.top);y<=r.bottom+1;y++)for(let x=Math.floor(r.left);x<=r.right+1;x++)if(document.elementFromPoint(x,y)===n)return [x,y,true,n.outerHTML];return [r.x,r.y,false,n.outerHTML];}const x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return [x,y,${JSON.stringify(selector)}.includes('.paper')?!!hit?.closest(${JSON.stringify(stage)}):n.contains(hit),hit?.outerHTML?.slice(0,120)]})()`,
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
  await run(`${query(stage)}.focus()`);
  await clickAt(`${artwork} [id$=":first"]`);
  const beforeFirst = await run(`${query(artwork)}.outerHTML`);
  assert.equal(
    await run(`${query(`${artwork} [id$=":first"]`)}.isConnected`),
    true,
    "real pointer selects target before delete",
  );
  for (const [label, setup, options] of [
    ["prevented", "event.preventDefault();", ""],
    ["modified", "", ", ctrlKey: true"],
    ["shifted", "", ", shiftKey: true"],
    ["unfocused", "target.blur();", ""],
  ]) {
    await run(`(() => {
      const target = ${query(stage)};
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Delete' ${options} });
      ${setup}
      target.dispatchEvent(event);
    })()`);
    assert.equal(
      await run(`${query(artwork)}.outerHTML`),
      beforeFirst,
      `${label} Delete leaves artwork intact`,
    );
  }
  await run(`${query(stage)}.focus()`);
  await key("Delete", 46);
  assert.equal(
    await run(`!!${query(`${artwork} [id$=":first"]`)}`),
    false,
    "Delete removes selected SVG object",
  );
  assert.match(
    await run(`${query(".status")}.textContent`),
    /Deleted 1 object\./,
  );
  await run(`${query('button[aria-label="Undo"]')}.click()`);
  assert.equal(
    await run(`${query(artwork)}.outerHTML`),
    beforeFirst,
    "one Undo restores identical geometry",
  );
  assert.equal(
    await run(`${query('.layers [aria-pressed="true"]')}.textContent.trim()`),
    "first",
    "Undo restores selection",
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 400,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await run(
    "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
  );
  await clickAt(`${artwork} [id$=":third"]`, 0, "right");
  assert.equal(
    await run(`${query('.layers [aria-pressed="true"]')}.title`),
    "third",
    "canvas context target selects an eligible unselected item",
  );
  await run(
    `${query('[role="menuitem"][aria-label="Delete selection"]')}.click()`,
  );
  assert.equal(await run(`!!${query(`${artwork} [id$=":third"]`)}`), false);
  await run(`${query('button[aria-label="Undo"]')}.click()`);
  assert.equal(await run(`!!${query(`${artwork} [id$=":third"]`)}`), true);
  await clickAt(`${artwork} [id$=":first"]`);
  await clickAt(`${artwork} [id$=":second"]`, 8);
  assert.equal(
    await run(
      `document.querySelectorAll('.layers [aria-pressed="true"]').length`,
    ),
    2,
    "real Shift pointer selects siblings",
  );
  const beforePair = await run(`${query(artwork)}.outerHTML`);
  const activeText = () => run(`document.activeElement.textContent.trim()`);
  await key("F10", 121, 8);
  assert.equal(
    await activeText(),
    "Delete selection",
    "Shift+F10 opens the canvas menu",
  );
  await key("ArrowDown", 40);
  assert.equal(await activeText(), "Group selection");
  await key("ArrowDown", 40);
  assert.equal(
    await run("document.activeElement.getAttribute('aria-label')"),
    "Duplicate",
  );
  await key("End", 35);
  assert.equal(
    await run("document.activeElement.getAttribute('aria-label')"),
    "Bring to front",
  );
  await key("ArrowDown", 40);
  assert.equal(await activeText(), "Delete selection", "menu navigation wraps");
  await key("Home", 36);
  assert.equal(await activeText(), "Delete selection");
  await key("ArrowDown", 40);
  await key("Enter", 13);
  assert.equal(
    await run(`${query(`${artwork} [id$=":first"]`)}.parentElement.localName`),
    "g",
    "Enter activates the focused Group action",
  );
  await key("z", 90, 0, "KeyZ");
  assert.equal(
    await run(`${query(artwork)}.outerHTML`),
    beforePair,
    "one Undo restores identical geometry after keyboard grouping",
  );
  await clickAt(`${artwork} [id$=":first"]`, 0, "right");
  assert.equal(
    await run(
      `document.querySelectorAll('.layers [aria-pressed="true"]').length`,
    ),
    2,
    "canvas context target keeps multi-selection",
  );
  assert.equal(
    await run(`${query('[role="menu"]')}.getAttribute('aria-label')`),
    "Canvas and Layers actions",
  );
  await send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  assert.equal(
    await run(`!!${query('[role="menu"]')}`),
    false,
    "Escape closes canvas context menu",
  );
  assert.equal(
    await run(`document.activeElement.matches(${JSON.stringify(stage)})`),
    true,
    "Escape restores canvas focus",
  );
  await clickAt(`${artwork} [id$=":first"]`, 0, "right");
  await run(
    `${query('[role="menuitem"][aria-label="Delete selection"]')}.click()`,
  );
  assert.equal(await run(`!!${query(`${artwork} [id$=":first"]`)}`), false);
  assert.equal(
    await run(`!!${query(`${artwork} [id$=":second"]`)}`),
    false,
    "canvas menu deletes full multi-selection",
  );
  await run(`${query('button[aria-label="Undo"]')}.click()`);
  assert.equal(
    await run(`${query(artwork)}.outerHTML`),
    beforePair,
    "one Undo restores multi-selection geometry",
  );
  assert.equal(
    await run(
      `document.querySelectorAll('.layers [aria-pressed="true"]').length`,
    ),
    2,
    "one Undo restores multi-selection",
  );
  const thirdLayer = '.layers button[title="third"]';
  const openLeft = 'button[aria-label="Open left sidebar"]';
  if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
  const firstLayer = '.layers button[title="first"]';
  await clickAt(firstLayer, 0, "right");
  assert.equal(
    await run(
      `document.querySelectorAll('.layers [aria-pressed="true"]').length`,
    ),
    2,
    "Layers keeps a multi-selection when right-clicking a selected row",
  );
  await key("Escape", 27);
  assert.equal(
    await run(`document.activeElement === ${query(firstLayer)}`),
    true,
  );
  await run(`${query(thirdLayer)}.focus()`);
  await key("ContextMenu", 93);
  assert.equal(
    await activeText(),
    "Delete selection",
    "Menu key opens a focused Layers row",
  );
  await key("Escape", 27);
  assert.equal(
    await run(`document.activeElement === ${query(thirdLayer)}`),
    true,
  );
  await key("ContextMenu", 93);
  await key("Tab", 9);
  assert.equal(
    await run(`!!${query('[role="menu"]')}`),
    false,
    "Tab dismisses the menu",
  );
  assert.equal(
    await run(
      `document.activeElement === ${query('.layers button[title="curve"]')}`,
    ),
    true,
    "Tab resumes from the invoking row",
  );
  await clickAt(thirdLayer, 0, "right");
  assert.equal(
    await run(
      `document.querySelectorAll('.layers [aria-pressed="true"]').length`,
    ),
    1,
    "right-clicking an unselected Layers row targets it",
  );
  assert.equal(
    await run(`${query('.layers [aria-pressed="true"]')}.title`),
    "third",
  );
  assert.equal(
    await run(`${query('button[aria-label="Delete selection"]')}.disabled`),
    false,
  );
  await run(
    `${query('[role="menuitem"][aria-label="Delete selection"]')}.click()`,
  );
  assert.equal(
    await run(`!!${query(`${artwork} [id$=":third"]`)}`),
    false,
    "Layers menu deletes its targeted row",
  );
  await run(`${query('button[aria-label="Undo"]')}.click()`);
  assert.equal(
    await run(`!!${query(`${artwork} [id$=":third"]`)}`),
    true,
    "Undo restores Layers deletion",
  );
  assert.equal(
    await run(`${query('.layers [aria-pressed="true"]')}.title`),
    "third",
  );
  await run(`${query('button[aria-label="Delete selection"]')}.click()`);
  assert.equal(
    await run(`!!${query(`${artwork} [id$=":third"]`)}`),
    false,
    "visible Delete button invokes shared command",
  );
  await run(`${query('button[aria-label="Undo"]')}.click()`);
  assert.equal(
    await run(`!!${query(`${artwork} [id$=":third"]`)}`),
    true,
    "visible-button deletion is undoable",
  );
  await clickAt('.layers button[title="Document"]', 0, "right");
  assert.equal(
    await run(`document.activeElement.getAttribute('role')`),
    "menu",
    "unavailable menu action still receives keyboard focus context",
  );
  assert.equal(
    await run(
      `${query('[role="menuitem"][aria-label="Delete selection"]')}.disabled`,
    ),
    true,
    "root is protected in Layers context menu",
  );
  assert.match(await run(`${query('[role="menu"]')}.innerText`), /SVG root/);
  await send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await run(
    "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
  );
  await clickAt(`${artwork} [id$=":first"]`);
  await clickAt(`${artwork} [id$=":third"]`, 8);
  assert.deepEqual(
    await run(
      `Array.from(document.querySelectorAll('.layers [aria-pressed="true"]'), row => row.title).sort()`,
    ),
    ["first", "third"],
    "pointer selects both nonadjacent siblings before opening the menu",
  );
  await clickAt(`${artwork} [id$=":first"]`, 0, "right");
  assert.equal(
    await run(
      `[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent.trim() === 'Group selection').disabled`,
    ),
    true,
    "Group is disabled for nonadjacent siblings",
  );
  assert.match(await run(`${query('[role="menu"]')}.innerText`), /paint order/);
  await key("Escape", 27);
  await waitFor(
    () => run(`!${query('[role="menu"]')}`),
    "menu dismissed before selecting curve",
  );
  await clickAt('.layers button[title="curve"]');
  await waitFor(
    () => run(`${query('.layers [aria-pressed="true"]')}?.title === "curve"`),
    "pointer selects curve in Layers before switching tools",
  );
  for (const type of ["rawKeyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", {
      type,
      key: "2",
      code: "Digit2",
      windowsVirtualKeyCode: 50,
    });
  await waitFor(
    () => run(`${query(stage)}.dataset.tool === "node"`),
    "Node tool activates",
  );
  assert.equal(
    await run(`${query('.layers [aria-pressed="true"]')}.title`),
    "curve",
    "Node tool targets the selected path",
  );
  await waitFor(
    () =>
      run(`document.querySelectorAll('[data-handle="anchor"]').length === 4`),
    "Node anchors render",
  );
  await clickAt('[data-handle="anchor"][data-index="1"]');
  for (const type of ["rawKeyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", {
      type,
      key: "Delete",
      code: "Delete",
      windowsVirtualKeyCode: 46,
    });
  assert.equal(
    await run(`document.querySelectorAll('[data-handle="anchor"]').length`),
    3,
    "physical Delete keeps Node anchor deletion",
  );
  assert.ok(
    await run(`${query(`${artwork} [id$=":curve"]`)}.getAttribute('d')`),
    "Node Delete edits curve, not the SVG object",
  );
  await run(`${query('button[aria-label="Undo"]')}.click()`);
  await clickAt('[data-handle="anchor"][data-index="1"]');
  await run(`${query('button[aria-label="Node tool"]')}.focus()`);
  await key("Delete", 46);
  assert.equal(
    await run(`document.querySelectorAll('[data-handle="anchor"]').length`),
    4,
    "Delete outside canvas focus leaves Node anchors intact",
  );
  await run(`${query(stage)}.focus()`);
  await key("Backspace", 8);
  assert.equal(
    await run(`document.querySelectorAll('[data-handle="anchor"]').length`),
    3,
    "Backspace retains the standalone Canvas Node shortcut",
  );
  await run(`${query('button[aria-label="Select tool"]')}.click()`);
  await clickAt(thirdLayer);
  await run(`${query('button[aria-label="Delete selection"]')}.click()`);
  assert.equal(await run(`!!${query(`${artwork} [id$=":third"]`)}`), false);
  const downloads = join(dir, "downloads");
  await mkdir(downloads);
  await send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  await run(`${query('button[aria-label="Export SVG copy"]')}.click()`);
  const exported = await waitFor(
    async () =>
      readFile(join(downloads, "delete-edited.svg"), "utf8").catch(() => null),
    "committed deleted SVG export",
  );
  assert.match(exported, /width="40mm"/);
  assert.match(exported, /viewBox="12 -4 40 30"/);
  assert.match(exported, /id="first"/);
  assert.match(exported, /id="second"/);
  assert.doesNotMatch(exported, /id="third"/);
  await send("Page.enable");
  await send("Page.setInterceptFileChooserDialog", { enabled: true });
  const evidence = process.env.PYRAKMON_DELETE_EVIDENCE;
  if (evidence) await mkdir(evidence, { recursive: true });
  const screen = async (name) => {
    if (!evidence) return;
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(evidence, `${name}.png`), Buffer.from(data, "base64"));
  };
  const discard = "dialog[open] .replacement-discard";
  const settle = () =>
    run(
      "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
    );
  const labeled = (label) => `button[aria-label=${JSON.stringify(label)}]`;
  const openFile = async (button, path) => {
    picker = undefined;
    await clickAt(button);
    const { backendNodeId } = await waitFor(
      () => picker,
      `real file chooser: ${button}`,
    );
    await send("DOM.setFileInputFiles", { backendNodeId, files: [path] });
  };
  const sameArtwork = (expected) =>
    run(
      `(() => {
      const expected = new DOMParser().parseFromString(${JSON.stringify(expected)}, 'image/svg+xml').documentElement;
      const actual = ${query(artwork)}.cloneNode(true);
      for (const root of [expected, actual]) for (const el of [root, ...root.querySelectorAll('g')])
        for (const child of [...el.childNodes]) if (child.nodeType === Node.TEXT_NODE && !child.data.trim()) child.remove();
      for (const root of [expected, actual]) for (const el of root.querySelectorAll('[id]')) el.id = el.id.split(':').pop();
      return expected.isEqualNode(actual);
    })()`,
    );
  for (const width of [1280, 400]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await settle();
    const widthDownloads = join(downloads, String(width));
    await mkdir(widthDownloads);
    await send("Page.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: widthDownloads,
    });
    await clickAt(labeled("Samples"));
    const sampleButton = await run(
      `Array.from(document.querySelectorAll('.samples button')).findIndex(button => button.textContent.trim() === 'Rosette sample') + 1`,
    );
    assert.ok(sampleButton, "Rosette sample menu entry");
    await clickAt(`.samples button:nth-of-type(${sampleButton})`);
    await waitFor(
      () =>
        run(
          `!!${query(discard)} || !!${query(`${artwork} [data-vs-mandala]`)}`,
        ),
      "sample opens or requests replacement",
    );
    if (await run(`!!${query(discard)}`)) await clickAt(discard);
    await waitFor(
      () => run(`document.querySelectorAll('[data-vs-mandala]').length > 0`),
      "linked rosette sample loads",
    );
    const linkedCount = await run(
      `document.querySelectorAll('[data-vs-mandala]').length`,
    );
    assert.equal(
      await run(`${query('button[aria-label="Delete selection"]')}.disabled`),
      true,
      "linked mandala selection is protected",
    );
    for (const type of ["rawKeyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key: "Delete",
        code: "Delete",
        windowsVirtualKeyCode: 46,
      });
    assert.equal(
      await run(`document.querySelectorAll('[data-vs-mandala]').length`),
      linkedCount,
      "physical Delete does not break linked mandala",
    );
    const mandalaLayer = '.layers button[title="Mandala"]';
    const deleteOne = '[role="menuitem"][aria-label="Remove generated shape"]';
    if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
    const seedLayer = '.layers .row:has(button[title="Mandala"]) + .row .layer';
    await clickAt(seedLayer, 0, "right");
    assert.match(
      await run(`${query('[role="menu"]')}.innerText`),
      /Linked Mandala|right-click it/,
    );
    assert.equal(
      await run(
        `${query('[role="menuitem"][aria-label="Delete selection"]')}.disabled`,
      ),
      true,
      "directly targeting a linked seed cannot delete it",
    );
    await key("Escape", 27);
    await clickAt(mandalaLayer);
    if (await run(`!!${query('button[aria-label="Close left sidebar"]')}`))
      await clickAt('button[aria-label="Close left sidebar"]');
    const pattern = `${artwork} [data-vs-mandala]`;
    const original = await run(`${query(artwork)}.outerHTML`);
    const circle = `${pattern} [data-vs-instance="2"] circle`;
    await clickAt(circle, 0, "right", true);
    assert.ok(
      await run(`!!${query(deleteOne)}`),
      `linked circle offers individual deletion: ${await run(`${query('[role="menu"]')}?.innerText`)}`,
    );
    await clickAt(deleteOne);
    assert.ok(
      await run(`(() => {
    const root = new DOMParser().parseFromString(${JSON.stringify(original)}, 'image/svg+xml').documentElement;
    const group = root.querySelector('[data-vs-mandala]');
    group.querySelector('[data-vs-instance="2"] circle').remove();
    const actual = ${query(artwork)}.cloneNode(true);
    actual.querySelector('[data-vs-omit]')?.removeAttribute('data-vs-omit');
    return root.isEqualNode(actual);
  })()`),
      "only the clicked circle is removed; all other geometry and transforms remain",
    );
    await run(`${query('button[aria-label="Undo"]')}.click()`);
    assert.equal(
      await run(
        `new DOMParser().parseFromString(${JSON.stringify(original)}, 'image/svg+xml').documentElement.isEqualNode(${query(artwork)})`,
      ),
      true,
      "one Undo restores the circle and Mandala link",
    );
    await key("Z", 90, 10, "KeyZ");
    assert.equal(
      await run(`!!${query(circle)}`),
      false,
      "Redo removes the same generated leaf",
    );
    if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
    const slotSelect = 'select[aria-label="Generated copy"]';
    if (!(await run(`!!${query(slotSelect)}`)))
      await clickAt('button[aria-label="Generated shapes for Mandala"]');
    await clickAt(slotSelect);
    await key("End", 35);
    await key("Home", 36);
    await key("ArrowDown", 40);
    await key("Enter", 13);
    const row = 'button[title="circle (removed)"]';
    await waitFor(
      () => run(`!!${query(row)}`),
      "removed leaf has a Layers row for the chosen copy",
    );
    await clickAt(row, 0, "right");
    const restore = '[role="menuitem"][aria-label="Restore generated shape"]';
    await clickAt(restore);
    assert.ok(
      await run(`!!${query(circle)}`),
      "Layers restores precisely the removed leaf",
    );
    await clickAt('button[title="circle"][data-generated-shape]');
    assert.equal(
      await run(`document.activeElement?.getAttribute('aria-label')`),
      "Remove generated shape",
    );
    await key("Enter", 13);
    assert.equal(
      await run(`!!${query(circle)}`),
      false,
      "keyboard menu activation removes the generated leaf",
    );
    await clickAt(mandalaLayer, 0, "right");
    await clickAt('[role="menuitem"][aria-label="Unlink Mandala"]');
    assert.equal(
      await run(`!!${query(pattern)}`),
      false,
      "Unlink is a separate explicit action",
    );
    assert.equal(
      await run(
        `document.querySelectorAll(${JSON.stringify(`${artwork} circle`)}).length`,
      ),
      14,
      "Unlink does not restore omitted shapes",
    );
    await key("z", 90, 2, "KeyZ");
    assert.ok(
      await run(`!!${query(pattern)}`),
      "Undo Unlink restores the link",
    );
    assert.equal(
      await run(`!!${query(circle)}`),
      false,
      "Undo Unlink restores the removal too",
    );
    const projectDialog = 'dialog[aria-label="Editable project"]';
    await clickAt(labeled("Editable project"));
    await clickAt(`${projectDialog} .workflow-primary`);
    assert.equal(
      await run(`${query(`${projectDialog} [role="status"]`)}?.textContent`),
      "Requested project download.",
      "Save project accepts a linked Mandala with an omitted generated shape",
    );
    const projectPath = join(widthDownloads, "rosette.pyrakmon.json");
    const saved = await waitFor(async () => {
      const text = await readFile(projectPath, "utf8").catch(() => null);
      return text?.endsWith("}") && text;
    }, "completed linked project download");
    assert.match(JSON.parse(saved).artwork, /data-vs-omit="2"/);
    const omittedArtwork = await run(`${query(artwork)}.outerHTML`);
    await openFile(
      `${projectDialog} .workflow-actions button:first-child`,
      projectPath,
    );
    await waitFor(() => run(`!!${query(discard)}`), "guarded project reopen");
    await clickAt(discard);
    assert.ok(
      await sameArtwork(omittedArtwork),
      "project reopen preserves transforms, links, and exact omissions",
    );
    assert.ok(
      await run(`${query(labeled("Undo"))}.disabled`),
      "project reopen starts fresh history",
    );
    await screen(`project-reopened-${width}`);
    const seedCircleLayer =
      '.layers button[title="circle"]:not([data-generated-shape])';
    if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
    await clickAt(seedCircleLayer);
    const openRight = labeled("Open right sidebar");
    if (await run(`!!${query(openRight)}`)) await clickAt(openRight);
    const radius = '[aria-label="Inspector"] input[aria-label="r"]';
    await clickAt(radius);
    assert.equal(await run(`${query(radius)}.value`), "1.25");
    await key("a", 65, 2, "KeyA");
    await send("Input.insertText", { text: "2.5" });
    await key("Enter", 13);
    const radii = () =>
      run(
        `Array.from(document.querySelectorAll(${JSON.stringify(`${pattern} circle`)}), node => node.getAttribute('r'))`,
      );
    assert.deepEqual(
      await radii(),
      Array(11).fill("2.5"),
      "editing the reopened seed refreshes every visible linked circle, but does not restore the omission",
    );
    assert.ok(!(await run(`!!${query(circle)}`)));
    const editedOmission = await run(`${query(artwork)}.outerHTML`);
    if (await run(`!!${query(openLeft)}`)) await clickAt(openLeft);
    const generated = labeled("Generated shapes for Mandala");
    if (!(await run(`!!${query(slotSelect)}`))) await clickAt(generated);
    await run(`${query(slotSelect)}.focus()`);
    await key("Home", 36);
    await key("ArrowDown", 40);
    await waitFor(
      () => run(`!!${query(row)}`),
      "reopened removal can be restored in Layers",
    );
    await clickAt(row, 0, "right");
    await clickAt(restore);
    assert.equal(
      await run(`${query(circle)}.getAttribute('r')`),
      "2.5",
      "restoring uses the edited seed geometry, not the pre-delete geometry",
    );
    assert.deepEqual(await radii(), Array(12).fill("2.5"));
    await clickAt(labeled("Undo"));
    assert.ok(
      await sameArtwork(editedOmission),
      "one Undo restores edited seed and linked omission",
    );
    await screen(`edited-omission-${width}`);
    await clickAt(labeled("Export SVG copy"));
    const flatPath = join(widthDownloads, "rosette-edited.svg");
    const flat = await waitFor(async () => {
      const text = await readFile(flatPath, "utf8").catch(() => null);
      return text?.trimEnd().endsWith("</svg>") && text;
    }, "completed plain SVG download");
    assert.doesNotMatch(flat, /data-vs-|editor-controls|vs-ghost/);
    const expectedFlat = await run(`(() => {
    const root = new DOMParser().parseFromString(${JSON.stringify(editedOmission.replaceAll(/pyrakmon-c\d+:/g, ""))}, 'image/svg+xml').documentElement;
    for (const el of root.querySelectorAll('[data-vs-mandala], [data-vs-instance], [data-vs-omit]'))
      for (const attr of ['data-vs-mandala', 'data-vs-instance', 'data-vs-omit']) el.removeAttribute(attr);
    return new XMLSerializer().serializeToString(root);
  })()`);
    const proof = await run(`(() => {
    const root = new DOMParser().parseFromString(${JSON.stringify(flat)}, 'image/svg+xml').documentElement;
    const expected = new DOMParser().parseFromString(${JSON.stringify(expectedFlat)}, 'image/svg+xml').documentElement;
    for (const svg of [root, expected]) for (const el of [svg, ...svg.querySelectorAll('g')])
      for (const child of [...el.childNodes]) if (child.nodeType === Node.TEXT_NODE && !child.data.trim()) child.remove();
    return { sizes: ['width', 'height', 'viewBox'].map(n => root.getAttribute(n)), circles: root.querySelectorAll('circle[r="2.5"]').length, equal: root.isEqualNode(expected) };
  })()`);
    assert.deepEqual(
      proof,
      { sizes: ["120mm", "120mm", "0 0 120 120"], circles: 11, equal: true },
      "plain SVG has exact physical geometry (including the omission), without project state",
    );
    if (evidence) await writeFile(join(evidence, `rosette-${width}.svg`), flat);
    await openFile(labeled("Open SVG"), flatPath);
    await waitFor(() => run(`!!${query(discard)}`), "guarded SVG reopen");
    await clickAt(discard);
    assert.ok(
      await sameArtwork(flat),
      "actual downloaded SVG reopens as identical ordinary geometry",
    );
    assert.equal(await run(`!!${query(pattern)}`), false);
    await screen(`plain-svg-reopened-${width}`);
    console.log(
      `PASS: Mandala project download/reopen, edited seed and restore/Undo, physical plain SVG download/reopen at ${width}px`,
    );
  }
  console.log(
    "PASS: Delete guards and actions, keyboard/pointer canvas and Layers menus, focus, Group eligibility, Node and linked-art safeguards, one-step Undo, committed SVG export at desktop and 400px split width",
  );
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
