import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

export const stage = "[data-pyrakmon-canvas]";
export const artwork = `${stage} .paper > svg`;
export const button = (label) => `button[aria-label="${label}"]`;
export const query = (selector) =>
  `document.querySelector(${JSON.stringify(selector)})`;
export const editorUrl = pathToFileURL(
  resolve("build/pyrakmon/browser/index.html"),
).href;

const keyCodes = {
  Enter: 13,
  Escape: 27,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Delete: 46,
};
export const ctrl = 2;
export const shift = 8;

/** Run one isolated Chromium page with trusted input, and always clean it up. */
export async function withChromium(test) {
  const dir = await mkdtemp(join(tmpdir(), "pyrakmon-test-"));
  const chrome = spawn(
    "chromium",
    [
      "--headless",
      // Headless frames can otherwise stall to one per second on a busy machine.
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
    const waitFor = async (check, label) => {
      for (let i = 0; i < 120; i++) {
        const value = await check();
        if (value) return value;
        await delay(30);
      }
      assert.fail(`Timed out: ${label}`);
    };
    const port = await waitFor(
      () =>
        readFile(join(dir, "DevToolsActivePort"), "utf8").then(
          (text) => text.split("\n")[0],
          () => null,
        ),
      "Chromium debug port",
    );
    const targets = await (
      await fetch(`http://127.0.0.1:${port}/json/list`)
    ).json();
    socket = new WebSocket(
      targets.find((target) => target.type === "page").webSocketDebuggerUrl,
    );
    await once(socket, "open");
    let id = 0;
    const pending = new Map();
    const dialogs = [];
    socket.addEventListener("message", (event) => {
      const reply = JSON.parse(event.data);
      if (reply.method === "Page.javascriptDialogOpening") {
        dialogs.push(reply.params.type);
        void send("Page.handleJavaScriptDialog", { accept: true });
      }
      pending.get(reply.id)?.(reply);
      pending.delete(reply.id);
    });
    socket.addEventListener("close", () => {
      for (const ok of pending.values())
        ok({ error: { message: "Chromium closed the debug connection" } });
      pending.clear();
    });
    async function send(method, params = {}) {
      const reply = await new Promise((ok) => {
        pending.set(++id, ok);
        socket.send(JSON.stringify({ id, method, params }));
      });
      if (reply.error) throw Error(`${method}: ${reply.error.message}`);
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
    const frames = () =>
      run(
        "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))",
      );
    async function key(name, modifiers = 0, { hold = 0, commands } = {}) {
      const letter = /^[a-z]$/i.test(name);
      const params = {
        key: modifiers & shift && letter ? name.toUpperCase() : name,
        code: letter
          ? `Key${name.toUpperCase()}`
          : /^\d$/.test(name)
            ? `Digit${name}`
            : name,
        windowsVirtualKeyCode:
          keyCodes[name] ?? name.toUpperCase().charCodeAt(0),
        modifiers,
      };
      for (let i = 0; i <= hold; i++)
        await send("Input.dispatchKeyEvent", {
          ...(name === "Enter"
            ? { type: "keyDown", text: "\r" }
            : { type: "rawKeyDown" }),
          autoRepeat: i > 0,
          commands,
          ...params,
        });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
      await frames();
    }
    async function mouse(type, x, y, buttons = 0, modifiers = 0) {
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: type === "mouseMoved" && !buttons ? "none" : "left",
        buttons,
        clickCount: type === "mouseMoved" ? 0 : 1,
        modifiers,
      });
    }
    async function click(selector, modifiers = 0) {
      const [x, y, hit] = await run(
        // Panels resize over several frames on a busy machine; aim at a still target.
        `(async()=>{const end=performance.now()+3000;for(let last,info=[0,0,'missing'];;last=String(info)){const n=${query(selector)};if(n){n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2,top=document.elementFromPoint(x,y);info=[x,y,n.contains(top)||(${selector.includes(".paper")}&&!!top?.closest(${JSON.stringify(stage)}))||top?.outerHTML.slice(0,120)]}if((info[2]===true&&last===String(info))||performance.now()>end)return info;await new Promise(requestAnimationFrame)}})()`,
      );
      assert.equal(hit, true, `pointer reaches ${selector}; got ${hit}`);
      await mouse("mouseMoved", x, y, 0, modifiers);
      await mouse("mousePressed", x, y, 1, modifiers);
      await mouse("mouseReleased", x, y, 0, modifiers);
      await frames();
    }
    async function drag(from, to, modifiers = 0) {
      await mouse("mouseMoved", ...from, 0, modifiers);
      await mouse("mousePressed", ...from, 1, modifiers);
      for (const t of [0.3, 0.7, 1])
        await mouse(
          "mouseMoved",
          from[0] + (to[0] - from[0]) * t,
          from[1] + (to[1] - from[1]) * t,
          1,
          modifiers,
        );
      await mouse("mouseReleased", ...to, 0, modifiers);
      await frames();
    }
    async function resize(width, height = 760) {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await frames();
    }
    /** Drop SVG text on the canvas, accepting replacement of an edited document. */
    async function drop(name, text) {
      await run(
        `(()=>{const t=new DataTransfer();t.items.add(new File([${JSON.stringify(text)}],${JSON.stringify(name)},{type:'image/svg+xml'}));${query(stage)}.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t}))})()`,
      );
      const discard = "dialog[open] .replacement-discard";
      const loaded = `${query(".filename")}?.textContent===${JSON.stringify(name)}`;
      if (
        (await waitFor(
          () => run(`${loaded}?1:${query(discard)}?2:0`),
          `drop ${name}`,
        )) === 2
      )
        await click(discard);
      await waitFor(() => run(loaded), `load ${name}`);
      await frames();
    }
    /** Open the named sidebar if it is closed; compact widths show one at a time. */
    async function sidebar(side) {
      const toggle = button(`Open ${side} sidebar`);
      if (await run(`!!${query(toggle)}`)) await click(toggle);
    }
    const mounted = () =>
      waitFor(
        () =>
          run(`!window.beforeReload && ${query(stage)}?.dataset.tool`).catch(
            () => null,
          ),
        "production editor mounts",
      );
    async function reload() {
      await run("window.beforeReload=true");
      await send("Page.reload");
      await mounted();
      await frames();
    }
    async function open(url = editorUrl) {
      await send("Page.navigate", { url });
      await mounted();
      await frames();
      // Don't inject storage access before load: Chromium then serves stale data.
      if (await run(`!!${query(button("Close guide"))}`)) {
        await run("localStorage.setItem('pyrakmon.guide','false')");
        await click(button("Close guide"));
      }
    }
    const downloads = join(dir, "downloads");
    await mkdir(downloads);
    await send("Page.enable");
    await send("Page.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloads,
    });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.errors=[];addEventListener('error',e=>errors.push(e.message));addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))`,
    });
    await test({
      click,
      delay,
      dialogs,
      drag,
      drop,
      frames,
      key,
      open,
      reload,
      resize,
      run,
      send,
      sidebar,
      waitFor,
      download: (name) =>
        waitFor(
          () => readFile(join(downloads, name), "utf8").catch(() => null),
          `download ${name}`,
        ),
      /** The rendered artwork, without the ID prefix that changes with every mount. */
      markup: () =>
        run(`${query(artwork)}.outerHTML.replace(/pyrakmon-c\\d+:/g,'')`),
      status: () => run(`${query(".status-message")}.textContent.trim()`),
      layers: () =>
        run(
          `Array.from(document.querySelectorAll('.layers [aria-pressed="true"]'),n=>n.title)`,
        ),
    });
    assert.deepEqual(await run("window.errors"), []);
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
}
