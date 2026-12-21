import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Run directly with Bun; use real browser SVG/XML APIs rather than a DOM mock.
import { build } from "vite";
import { svgCore } from "../scripts/svg-core.mjs";
const fixture = String.raw`
import { createSession, beginDraft, updateDraft, visibleDocument, commitDraft, undo } from '/src/document/session.ts';
import { importDocument, readSnapshot, exportDocument, snapshotSVG, parseSVG, makeMandala, curveText, dragCurve, parseCurve, editSVG, refreshMandala, repeatSVG, resizeDocument, parseGcode, inspectLaser, splitCurve } from '/src/document/svg.ts';
const result = document.getElementById('result');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const paths = root => Array.from(root.querySelectorAll('path'), path => path.getAttribute('d'));
const attrs = (root, keys) => keys.map(key => root.getAttribute(key)).join('|');
try {
  const original = 'M20 20 C15 15 15 5 20 2 C25 5 25 15 20 20 Z';
  const source = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="3cm" viewBox="-5 0 40 30"><g transform="translate(3 4) rotate(12)"><path id="seed" d="' + original + '" transform="scale(0.5)"/></g></svg>';
  const imported = readSnapshot(importDocument('original.svg',source));
  assert(resizeDocument(imported,80,6,'cm').getAttribute('viewBox')==='-5 0 800 60','physical resize');
  assert(inspectLaser(imported).physical.join('|')==='40|30','physical preflight');
  assert(parseGcode('G21 G90\nG1 X1\nG2 X2').problem.line===3,'unsupported motion reported');
  assert(splitCurve(parseCurve(original),1,.5).length===5,'shared split');
  assert(repeatSVG(imported,[0,0],{count:1,angle:10,scale:1,x:0,y:0,cx:0,cy:0,strokeDelta:0}).svg.querySelectorAll('path').length===2,'shared repeat');
  const options = { copies: 4, rings: 2, phase: 10, ratio: 0.6, twist: 22, cx: 20, cy: 20 };
  const linked = makeMandala(imported, [0, 0], options);
  const base = createSession(snapshotSVG('pattern.svg',linked.svg));
  const draft = beginDraft(base);
  const seedPath = [...linked.path, 0, 0];
  const changed = curveText(dragCurve(parseCurve(original), { index: 1, slot: 2 }, 14, 6));
  assert(changed !== original, 'control point actually changed');
  const next = editSVG(readSnapshot(draft.committed), seedPath, 'd', changed);
  refreshMandala(next, linked.path, options);
  const preview = updateDraft(draft, draft.draft.token, snapshotSVG(draft.committed.name,next));
  const livePaths = paths(readSnapshot(visibleDocument(preview)));
  assert(livePaths.length === 8 && livePaths.every(d => d === changed), 'all eight linked shapes update in the preview');
  assert(paths(parseSVG(exportDocument(preview))).every(d => d === original), 'export during a preview uses original committed geometry');
  const applied = commitDraft(preview, draft.draft.token);
  const exportedText = exportDocument(applied);
  const roundTrip = parseSVG(exportedText);
  assert(!/data-vs-|editor-controls|vs-ghost/.test(exportedText), 'no internal metadata or overlays in export');
  assert(attrs(roundTrip, ['width', 'height', 'viewBox']) === '40mm|3cm|-5 0 40 30', 'physical units and viewBox round trip');
  assert(roundTrip.firstElementChild.getAttribute('transform') === 'translate(3 4) rotate(12)', 'nested parent transform survives');
  assert(paths(roundTrip).length === 8 && paths(roundTrip).every(d => d === changed), 'linked output reimports as ordinary SVG');
  assert(new Set(Array.from(roundTrip.querySelectorAll('[id]'), n => n.id)).size === 8, 'generated IDs are distinct');
  assert(undo(applied).committed === base.committed, 'one undo restores the entire linked document');
  assert(paths(imported).length === 1 && paths(imported)[0] === original, 'imported source remains unchanged');
  result.textContent = 'PASS: linked draft isolation, committed export round trip, and undo';
} catch (error) {
  result.textContent = 'FAIL: ' + error.message;
}
`;

const dir = await mkdtemp(join(tmpdir(), "svelte-document-svg-"));
try {
  const page = join(dir, "fixture.html");
  const output = await build({
    configFile: false,
    plugins: [
      svgCore(),
      {
        name: "fixture",
        resolveId: (id) => (id === "fixture" ? id : null),
        load: (id) => (id === "fixture" ? fixture : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: "fixture" } },
  });
  const script = output.output[0].code.replace(/<\/script/gi, "<\\/script");
  await Bun.write(
    page,
    `<!doctype html><meta charset="utf-8"><pre id="result">FAIL: not run</pre><script type="module">${script}</script>`,
  );
  const chrome = Bun.spawn(
    [
      "chromium",
      "--headless",
      "--disable-gpu",
      "--no-first-run",
      `--user-data-dir=${join(dir, "profile")}`,
      "--dump-dom",
      pathToFileURL(page).href,
    ],
    { stdout: "pipe", stderr: "pipe", timeout: 15_000 },
  );
  const [html, stderr, status] = await Promise.all([
    new Response(chrome.stdout).text(),
    new Response(chrome.stderr).text(),
    chrome.exited,
  ]);
  const result = html.match(/<pre id="result">(.*?)<\/pre>/s)?.[1];
  if (status !== 0 || !result?.startsWith("PASS:"))
    throw new Error(result ?? `Chromium exited ${status}: ${stderr}`);
  console.log(result);
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
