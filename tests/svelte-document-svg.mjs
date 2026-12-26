import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Run directly with Bun; use real browser SVG/XML APIs rather than a DOM mock.
import { build } from "vite";
import { svgCore } from "../scripts/svg-core.mjs";
const fixture = String.raw`
import { createSession, beginDraft, updateDraft, visibleDocument, commitDraft, undo } from '/src/document/session.ts';
import { importDocument, readSnapshot, exportDocument, snapshotSVG, parseSVG, makeMandala, curveText, dragCurve, parseCurve, editSVG, refreshMandala, repeatSVG, resizeDocument, parseGcode, inspectLaser, splitCurve, svgTextLimit } from '/src/document/svg.ts';
import { decodeProject, encodeProject } from '/src/document/project.ts';
import { bindSelection } from '/src/document/selection.ts';
import { setGeneratedShapeRemoved } from '/src/document/mandala-overrides.ts';
import { bindPaint, updateBindings } from '/src/swatches/global.ts';
import { applyExpandStroke } from '/src/geometry/stroke-command.ts';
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
  const palettes = [{name:'Workshop', swatches:[{name:'Ink',hex:'#123456',alpha:.4}]}];
  const project = createSession({...applied.committed, palettes});
  const json = encodeProject(project.committed);
  const restored = decodeProject(json);
  assert(encodeProject(restored) === json, 'byte-exact editable project reopen');
  assert(exportDocument(createSession(restored)) === exportedText, 'project preserves linked art and units');
  assert(readSnapshot(restored).querySelectorAll('[data-vs-instance]').length === 8, 'project keeps editable linked seed');
  const editedAgain = editSVG(readSnapshot(restored), seedPath, 'd', original);
  refreshMandala(editedAgain, linked.path, options);
  assert(paths(editedAgain).length === 8 && paths(editedAgain).every(d => d === original), 'reopened seed still edits all copies');
  const envelope = JSON.parse(json);
  for (const bad of [
    {...envelope, version: 2}, {...envelope, unexpected: true},
    {...envelope, palettes: [...palettes, ...palettes]},
    {...envelope, artwork: envelope.artwork.replace('<path ', '<path style="fill:red" ')},
    {...envelope, artwork: envelope.artwork.replace('<path ', '<path data-vs-unknown="1" ')},
    {...envelope, artwork: envelope.artwork.replace('data-vs-instance="1"', 'data-vs-instance="0"')},
    {...envelope, artwork: envelope.artwork.replace(/(data-vs-instance="1" transform=")[^"]+/, '$1translate(999)')},
    {...envelope, artwork: envelope.artwork.replace(new RegExp('(id="seed-r1-2" d=")[^"]+'), '$1M0 0 L1 1')},
    {...envelope, artwork: '<?xml-stylesheet href="remote.css"?>' + envelope.artwork},
    {...envelope, artwork: envelope.artwork.replace('width="40mm"', 'width="url(https://example.invalid/)"')},
    {...envelope, artwork: envelope.artwork.replace('width="40mm"', 'width="40oops"')},
    {...envelope, artwork: envelope.artwork.replace('width="40mm"', 'width="' + '9'.repeat(307) + 'in"')},
    {...envelope, artwork: envelope.artwork.replace('viewBox="-5 0 40 30"', 'viewBox="0,0,,40,30"')},
    {...envelope, artwork: envelope.artwork.replace('viewBox="-5 0 40 30"', 'viewBox="0 0 0 30"')},
    {...envelope, artwork: '<!DOCTYPE svg>' + envelope.artwork},
  ]) {
    let rejected = false;
    try { decodeProject(JSON.stringify(bad)); } catch { rejected = true; }
    assert(rejected, 'reject unsafe or invalid project: ' + JSON.stringify(bad).slice(0,200));
  }
  const omit = 'data-vs-omit';
  const suppressed = readSnapshot(restored);
  assert(setGeneratedShapeRemoved(suppressed, { seedPath, slot: 2 }, true), 'remove an entire generated single-leaf seed');
  const suppressedProject = encodeProject({...snapshotSVG('omission.svg', suppressed), palettes});
  const suppressedEnvelope = JSON.parse(suppressedProject);
  assert(encodeProject(decodeProject(suppressedProject)) === suppressedProject, 'empty generated slot round trips without losing its index or transform');
  const rejectsOmission = (mutate, description) => {
    const bad = readSnapshot(decodeProject(suppressedProject));
    const at = slot => bad.querySelector('[data-vs-instance="' + slot + '"]');
    mutate(bad, at(0).firstElementChild, at);
    let rejected = false;
    try { decodeProject(JSON.stringify({...suppressedEnvelope, artwork: snapshotSVG('bad.svg', bad).artwork})); }
    catch { rejected = true; }
    assert(rejected, 'reject Mandala omission tampering: ' + description);
  };
  for (const raw of ['', '0', '-1', '02', '2 ', '2,', '2,,3', '2.0', '2e0', '2,2', '3,2', '8', '142', '99999999999999999999999']) {
    rejectsOmission((_, seed) => seed.setAttribute(omit, raw), JSON.stringify(raw));
  }
  rejectsOmission((root) => root.setAttribute(omit, '2'), 'root metadata');
  rejectsOmission((_, seed) => seed.closest('[data-vs-mandala]').setAttribute(omit, '2'), 'pattern metadata');
  rejectsOmission((_, seed) => seed.parentNode.setAttribute(omit, '2'), 'wrapper metadata');
  rejectsOmission((_, __, at) => at(1).firstElementChild.setAttribute(omit, '2'), 'replica metadata');
  rejectsOmission((root, seed) => root.append(seed.cloneNode(true)), 'ordinary shape metadata');
  rejectsOmission((_, seed) => {
    const desc = seed.ownerDocument.createElementNS(seed.namespaceURI, 'desc');
    desc.setAttribute(omit, '2');
    seed.append(desc);
  }, 'non-geometry metadata inside seed');
  rejectsOmission((_, __, at) => at(1).firstElementChild.remove(), 'extra leaf missing');
  rejectsOmission((_, __, at) => at(2).append(at(1).firstElementChild.cloneNode(true)), 'suppressed leaf still present');
  rejectsOmission((_, __, at) => at(1).firstElementChild.setAttribute('d', 'M0 0 L1 1'), 'different generated geometry');
  rejectsOmission((_, __, at) => at(2).setAttribute('transform', 'translate(999)'), 'empty wrapper transform changed');
  const unrelated = wrapProbe => '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1" ' + wrapProbe + '/></svg>';
  let externalError;
  try { parseSVG(unrelated(omit + '="2"')); } catch (error) { externalError = error; }
  assert(externalError?.message.includes('Unsupported SVG attribute: ' + omit), 'external SVG allowlist still rejects Mandala omission metadata');
  const wrap = description => '<svg xmlns="http://www.w3.org/2000/svg">' + description + '</svg>';
  const nearLimit = wrap('<desc>' + 'a'.repeat(svgTextLimit - wrap('<desc></desc>').length) + '</desc>');
  const canonical = decodeProject(JSON.stringify({...envelope, artwork: nearLimit}));
  assert(decodeProject(encodeProject(canonical)).artwork === nearLimit, 'accepted artwork limit still saves and reopens');
  const expands = wrap("<rect id='" + '"'.repeat(svgTextLimit / 4) + "'/>");
  let sizeError;
  try { decodeProject(JSON.stringify({...envelope, artwork: expands})); } catch (error) { sizeError = error; }
  assert(sizeError?.message.includes('Serialized project SVG'), 'reject artwork that grows past the limit after XML serialization');
  const circle = parseSVG('<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="3cm"><circle r="10" stroke-width="2"/></svg>');
  bindPaint(circle.firstElementChild, 'fill', 'Workshop', palettes[0].swatches[0]);
  bindPaint(circle.firstElementChild, 'stroke', 'Workshop', palettes[0].swatches[0]);
  const bound = createSession({...snapshotSVG('circle.svg', circle), palettes});
  const boundEnvelope = JSON.parse(encodeProject(bound.committed));
  for (const bad of [
    {...boundEnvelope, palettes: []},
    {...boundEnvelope, artwork: boundEnvelope.artwork.replace('fill="#123456"', 'fill="#000000"')},
  ]) {
    let rejected = false;
    try { decodeProject(JSON.stringify(bad)); } catch { rejected = true; }
    assert(rejected, 'reject dangling or mismatched global binding');
  }
  const expanded = applyExpandStroke(bound, bindSelection(bound.committed, [[0]]));
  assert(expanded.status === 'applied', 'expand bound stroke');
  const expandedRoot = readSnapshot(decodeProject(encodeProject(expanded.session.committed)));
  assert(expandedRoot.querySelectorAll('[data-vs-global-fill]').length === 1 && !expandedRoot.querySelector('[data-vs-global-stroke]'), 'expand detaches consumed stroke but preserves fill link');
  assert(undo(expanded.session).committed === bound.committed, 'undo restores both original links');

  const arcData = 'M10 0 A10 10 0 0 1 0 10';
  const arcRoot = parseSVG(wrap('<g transform="translate(10 10)"><path id="arc" d="' + arcData + '" stroke-width="2"/><path id="neighbor" d="M0 0 L5 5" fill="none"/></g>'));
  const [arc, neighbor] = arcRoot.querySelectorAll('path');
  bindPaint(arc, 'fill', 'Workshop', palettes[0].swatches[0]);
  bindPaint(arc, 'stroke', 'Workshop', palettes[0].swatches[0]);
  bindPaint(neighbor, 'stroke', 'Workshop', palettes[0].swatches[0]);
  const arcSession = createSession({...snapshotSVG('arc.svg', arcRoot), palettes});
  const arcBefore = encodeProject(arcSession.committed);
  const arcExpanded = applyExpandStroke(arcSession, bindSelection(arcSession.committed, [[0, 0]]));
  assert(arcExpanded.status === 'applied', 'expand bound circular arc: ' + arcExpanded.reason);
  assert(encodeProject(undo(arcExpanded.session).committed) === arcBefore, 'arc Undo restores the original project and all bindings byte-for-byte');
  const arcProject = encodeProject(arcExpanded.session.committed);
  const reopenedArc = decodeProject(arcProject);
  assert(encodeProject(reopenedArc) === arcProject, 'expanded arc project re-saves byte-for-byte');
  const reopenedArcRoot = readSnapshot(reopenedArc);
  const [originalFill, outline] = reopenedArcRoot.querySelector('#arc').children;
  const reopenedNeighbor = reopenedArcRoot.querySelector('#neighbor');
  assert(originalFill.getAttribute('d') === arcData && originalFill.getAttribute('stroke') === 'none', 'arc retains source fill geometry without its stroke');
  assert(outline.getAttribute('d').includes('A11 11') && outline.getAttribute('fill-opacity') === '0.4', 'arc outline uses the resolved stroke paint and opacity');
  assert(reopenedArcRoot.querySelectorAll('[data-vs-global-stroke]').length === 1 && reopenedNeighbor.hasAttribute('data-vs-global-stroke'), 'consumed stroke link is gone; unrelated stroke link survives');
  updateBindings(reopenedArcRoot, [{name:'Workshop', swatches:[{name:'Ink',hex:'#abcdef',alpha:.6}]}]);
  assert(attrs(originalFill, ['fill','fill-opacity']) === '#abcdef|0.6' && attrs(reopenedNeighbor, ['stroke','stroke-opacity']) === '#abcdef|0.6', 'reopened arc fill and neighboring stroke still follow the global swatch');
  assert(attrs(outline, ['fill','fill-opacity']) === '#123456|0.4', 'expanded stroke stays at its last resolved paint');
  assert(!/data-vs-global-/.test(exportDocument(createSession(reopenedArc))), 'plain SVG strips arc project bindings');
  result.textContent = 'PASS: linked and global paint project round trips, strict omission and geometry validation, circular arc binding consumption and Undo, rejected invalid artwork/references, physical SVG';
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
      "--disable-frame-rate-limit",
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
