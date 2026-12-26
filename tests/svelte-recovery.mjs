import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import {
  artwork,
  button,
  query,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const recoveryKey = "pyrakmon.recovery.v1";
const plate = `<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="6cm" viewBox="0 0 80 60"><rect id="plate" x="5" y="5" width="70" height="50" fill="none" stroke="#123456"/></svg>`;

await withChromium(async (page) => {
  const { click, drag, drop, key, markup, open, reload, run, status, waitFor } =
    page;
  const filename = () => run(`${query(".filename")}.textContent`);
  const draw = async () => {
    await key("4");
    const [x, y] = await run(
      `(()=>{const r=${query(stage)}.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`,
    );
    await drag([x - 60, y - 40], [x + 20, y + 30]);
  };

  await open();
  const fresh = await markup();
  await reload();
  assert.equal(await markup(), fresh, "an untouched starter stays the starter");

  // Reload in the same turn as the edit: only pagehide can have saved it.
  await draw();
  const edited = await markup();
  assert.notEqual(edited, fresh);
  await reload();
  assert.equal(await markup(), edited, "reload keeps the drawn shape");
  assert.match(await status(), /Reopened rosette\.svg/);
  assert.ok(
    await run(`!!${query(`${artwork} [data-vs-mandala]`)}`),
    "the Mandala is still linked",
  );
  assert.deepEqual(page.dialogs, [], "saved work doesn't block leaving");

  await click(button("Samples"));
  await run(
    `Array.from(document.querySelectorAll('.samples button')).find(n=>n.textContent==='Laser tag sample').click()`,
  );
  await waitFor(
    () => run(`!!${query('dialog[aria-label="Unsaved SVG edits"][open]')}`),
    "recovered edits keep the replacement guard",
  );
  await key("Escape");

  await drop("plate.svg", plate);
  const opened = await markup();
  await page.delay(600);
  assert.match(
    await run(`localStorage.getItem('${recoveryKey}')`),
    /plate\.svg/,
    "saves without waiting for the page to close",
  );
  await reload();
  assert.equal(await markup(), opened, "an opened file comes back too");
  assert.equal(await filename(), "plate.svg");
  assert.equal(
    await run(
      `['width','height','viewBox'].map(n=>${query(artwork)}.getAttribute(n)).join('|')`,
    ),
    "80mm|6cm|0 0 80 60",
  );

  await draw();
  await key("z");
  await reload();
  assert.equal(await markup(), opened, "undone work isn't resurrected");

  // Another tab replaces only the shared copy, which a new tab opens.
  const shared = await run(`localStorage.getItem('${recoveryKey}')`);
  const other = shared.replaceAll("plate.svg", "other.svg");
  await run(`localStorage.setItem('${recoveryKey}',${JSON.stringify(other)})`);
  await reload();
  assert.equal(await filename(), "plate.svg", "a reload keeps this tab's work");
  await run(
    `sessionStorage.removeItem('${recoveryKey}');localStorage.setItem('${recoveryKey}',${JSON.stringify(other)})`,
  );
  await reload();
  assert.equal(
    await filename(),
    "other.svg",
    "a new tab opens the latest work",
  );
  await drop("plate.svg", plate);
  await key("Escape");
  if (await run(`!!${query('dialog[aria-label="Unsaved SVG edits"][open]')}`))
    await run(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(n=>/Discard/.test(n.textContent)).click()`,
    );
  await page.delay(600);

  // A full or blocked store must not lose work silently.
  await run(
    `Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')};true`,
  );
  await draw();
  await waitFor(
    async () => /can't be restored after closing/.test(await status()),
    "says recovery is unavailable",
  );
  assert.equal(
    await run(`!dispatchEvent(new Event('beforeunload',{cancelable:true}))`),
    true,
    "asks before discarding work it could not save",
  );
  await reload();
  assert.ok(page.dialogs.includes("beforeunload"));

  await run(
    `sessionStorage.removeItem('${recoveryKey}');localStorage.setItem('${recoveryKey}','{"edited":true,"project":"{}"}')`,
  );
  await reload();
  assert.equal(
    await filename(),
    "rosette.svg",
    "damaged data can't block start",
  );
  assert.match(await status(), /Could not reopen/);
});

await withChromium(
  async ({ open, reload, run, click, markup, key, drag, delay }) => {
    await open();
    const fresh = await markup();
    await click(button("Settings"));
    await run(
      `Array.from(document.querySelectorAll('dialog[open] label')).find(n=>n.textContent.includes('Reopen last artwork')).querySelector('input').click()`,
    );
    await key("Escape");
    await key("4");
    await drag([560, 300], [640, 380]);
    assert.notEqual(await markup(), fresh);
    await reload();
    assert.equal(await markup(), fresh, "the setting turns recovery off");
    assert.equal(await run(`localStorage.getItem('${recoveryKey}')`), null);

    // Off and on again must save the artwork that is already open.
    const toggle = async () => {
      await click(button("Settings"));
      await run(
        `Array.from(document.querySelectorAll('dialog[open] label')).find(n=>n.textContent.includes('Reopen last artwork')).querySelector('input').click()`,
      );
      await key("Escape");
    };
    await toggle();
    await key("4");
    await drag([560, 300], [640, 380]);
    const edited = await markup();
    await delay(600);
    await toggle();
    await toggle();
    await reload();
    assert.equal(
      await markup(),
      edited,
      "turning it on again saves right away",
    );
  },
);

// Hermes unmounts the route on navigation, without any page lifecycle event.
const plugin = await readFile("build/pyrakmon/hermes/plugin.js");
const files = {
  "/": [
    "text/html",
    `<!doctype html><script type="importmap">{"imports":{"react":"/react.js","@hermes/plugin-sdk":"/sdk.js"}}</script><body style="margin:0;height:700px"><div id="host" style="height:700px"></div><script type="module">
import plugin from "/plugin.js";
import { mountRoute } from "/react.js";
let route; plugin.register({register(entry){if(entry.id==="page")route=entry}});
window.showRoute=()=>{window.leaveRoute=mountRoute(route.render(),document.querySelector("#host"))};showRoute();
</script>`,
  ],
  "/react.js": [
    "text/javascript",
    `const effects=[];const ref={current:null};
export const createElement=(type,props)=>({type,props});
export const useRef=()=>ref;
export const useEffect=(run)=>effects.push(run);
export function mountRoute(element,host){const {props}=element.type();ref.current=host;const dispose=effects.splice(0).map(run=>run());return ()=>{dispose.forEach(stop=>stop?.());host.replaceChildren()}}`,
  ],
  "/sdk.js": [
    "text/javascript",
    `export const PALETTE_AREA="p",ROUTES_AREA="r",SIDEBAR_NAV_AREA="s",host={navigate(){}};export const useActiveComposerClaim=()=>({holds:()=>false});`,
  ],
  "/plugin.js": ["text/javascript", plugin],
};
const server = createServer((request, response) => {
  const [type, body] = files[request.url] ?? ["text/plain", ""];
  response.writeHead(200, { "content-type": type }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
try {
  await withChromium(async ({ open, run, markup, key, drag, frames }) => {
    await open(`http://127.0.0.1:${server.address().port}/`);
    await key("4");
    await drag([560, 300], [640, 380]);
    const edited = await markup();
    await run("leaveRoute()");
    assert.equal(await run(`${query(stage)}`), null, "route is gone");
    await run("showRoute()");
    await frames();
    assert.equal(await markup(), edited, "returning to the route keeps work");
    assert.equal(
      await run(`dispatchEvent(new Event('beforeunload',{cancelable:true}))`),
      true,
      "the plugin never blocks the Hermes window from closing",
    );
  });
} finally {
  server.close();
}
console.log(
  "PASS recovery: reload, opened files, Undo, damaged and full storage, opt-out, and Hermes route changes",
);
