import { mount } from "svelte";
import {
  applyBooleanSelection,
  inspectBooleanSelection,
} from "../src/geometry/svg-command";
import { bindSelection } from "../src/document/selection";
import { beginDraft, createSession, undo } from "../src/document/session";
import {
  exportDocument,
  importDocument,
  makeMandala,
  mandalaDefaults,
  readSnapshot,
  snapshotSVG,
} from "../src/document/svg";
import Fixture from "./svelte-boolean-fixture.svelte";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
const rect = '<rect width="10" height="10" fill="crimson"/>';
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const session = (body: string) =>
  createSession(importDocument("fixture.svg", svg(body)));
const nodePaths = [[0], [1]];
const reimport = (text: string) =>
  readSnapshot(importDocument("round-trip.svg", text));
function contains(element: Element, x: number, y: number, inRoot = false) {
  assert(element instanceof SVGGeometryElement, "expected SVG geometry");
  document.body.append(
    element.ownerDocument === document
      ? element
      : document.importNode(element.ownerDocument.documentElement, true),
  );
  try {
    // Chromium computes hit-tests for connected SVG. The geometry point is local.
    const liveRoot = document.body.lastElementChild!;
    const path = [...element.ownerDocument.querySelectorAll("path")].indexOf(
      element,
    );
    const live = liveRoot.querySelectorAll("path")[path];
    const point = new DOMPoint(x, y);
    if (!inRoot) return live.isPointInFill(point);
    const screen = point.matrixTransform(
      (liveRoot as SVGSVGElement).getScreenCTM()!,
    );
    return live.isPointInFill(
      screen.matrixTransform(live.getScreenCTM()!.inverse()),
    );
  } finally {
    document.body.lastElementChild?.remove();
  }
}

try {
  for (const [body, paths, hint] of [
    [rect + '<path d="M0 0 L10 0 L5 10"/>', nodePaths, /closed/i],
    [rect + '<ellipse rx="4" ry="6" fill="none"/>', nodePaths, /fill/i],
    [rect + '<rect width="20%" height="7"/>', nodePaths, /unitless/i],
    [
      rect +
        '<rect width="7" height="7" transform="translate(2), rotate(nope)"/>',
      nodePaths,
      /transform/i,
    ],
    [
      rect + '<g opacity=".5"><rect width="2" height="2"/></g>',
      [[0], [1, 0]],
      /group.*opacity/i,
    ],
    [
      rect + '<g opacity=".5"><rect width="2" height="2"/></g>',
      [[0], [1]],
      /group.*opacity/i,
    ],
    [
      rect + '<g transform="scale(0)"><rect width="2" height="2"/></g>',
      [[0], [1, 0]],
      /transform/i,
    ],
    [
      rect + '<rect width="7" height="7" transform="scale(1 1e-12)"/>',
      nodePaths,
      /unstable.*transform/i,
    ],
    [
      rect + '<rect x="10000001" width="7" height="7"/>',
      nodePaths,
      /coordinates.*range/i,
    ],
    [rect + "<g/>", [[1]], /selected group is empty/i],
    [
      rect + '<g><rect width="2" height="2"/></g>',
      [[1], [1, 0]],
      /ancestor|overlap/i,
    ],
  ] as const) {
    const prior = session(body);
    const rejected = applyBooleanSelection(
      prior,
      bindSelection(prior.committed, paths),
      "add",
    );
    assert(
      rejected.status === "rejected" &&
        rejected.session === prior &&
        hint.test(rejected.reason),
      `expected rejection: ${JSON.stringify(rejected)}`,
    );
    const eligibility = inspectBooleanSelection(
      readSnapshot(prior.committed),
      paths,
    );
    assert(
      eligibility.count === 0 && eligibility.reason === rejected.reason,
      "preflight disagrees with command refusal",
    );
  }
  const disjoint = session(rect + '<circle cx="30" cy="30" r="3"/>');
  const bound = bindSelection(disjoint.committed, nodePaths);
  const noOp = applyBooleanSelection(disjoint, bound, "subtract");
  assert(
    noOp.status === "unchanged" &&
      noOp.session === disjoint &&
      noOp.selection === bound,
    "disjoint subtraction changed original",
  );
  const draft = beginDraft(disjoint);
  assert(
    applyBooleanSelection(draft, bound, "add").session === draft,
    "in-flight draft changed",
  );
  assert(
    applyBooleanSelection(nextCopy(), bound, "add").status === "rejected",
    "accepted stale snapshot paths",
  );
  function nextCopy() {
    return createSession(disjoint.committed);
  }
  for (const [attribute, pattern] of [
    ["data-vs-mandala", /linked/i],
    ["href", /reference/i],
    ["clip-path", /reference|mask|filter/i],
  ] as const) {
    const detached = readSnapshot(disjoint.committed);
    detached.children[1].setAttribute(attribute, "#seed");
    const internal = createSession(snapshotSVG("internal.svg", detached));
    const rejected = applyBooleanSelection(
      internal,
      bindSelection(internal.committed, nodePaths),
      "add",
    );
    assert(
      rejected.status === "rejected" &&
        rejected.session === internal &&
        pattern.test(rejected.reason),
      `accepted ${attribute}`,
    );
    assert(
      inspectBooleanSelection(detached, nodePaths).reason === rejected.reason,
      `preflight did not reject ${attribute}`,
    );
  }
  const siblingShapes = rect + '<rect x="5" width="10" height="10"/>';
  const unsafeEdits: string[] = [];
  for (const [label, prior, paths, hint] of [
    [
      "singular common parent",
      session(`<g transform="scale(0)">${siblingShapes}</g>`),
      [
        [0, 0],
        [0, 1],
      ],
      /singular.*transform/i,
    ],
    [
      "singular ancestor above common parent",
      session(`<g transform="scale(0)"><g>${siblingShapes}</g></g>`),
      [
        [0, 0, 0],
        [0, 0, 1],
      ],
      /singular.*transform/i,
    ],
    [
      "unstable combined ancestor transforms",
      session(
        `<g transform="scale(1 .000001)"><g transform="scale(1 .000001)">${siblingShapes}</g></g>`,
      ),
      [
        [0, 0, 0],
        [0, 0, 1],
      ],
      /unstable.*transform/i,
    ],
    [
      "singular SVG root",
      createSession(
        importDocument(
          "root.svg",
          svg(siblingShapes).replace("<svg ", '<svg transform="scale(0)" '),
        ),
      ),
      nodePaths,
      /singular.*transform/i,
    ],
    [
      "intervening unselected layer",
      session(
        `<g>${rect}</g><g><circle cx="7" cy="5" r="3"/><rect x="5" width="10" height="10"/></g>`,
      ),
      [
        [0, 0],
        [1, 1],
      ],
      /unselected.*layer/i,
    ],
  ] as const) {
    const selection = bindSelection(prior.committed, paths);
    const preflight = inspectBooleanSelection(
      readSnapshot(prior.committed),
      paths,
    );
    const result = applyBooleanSelection(prior, selection, "add");
    if (
      result.status !== "rejected" ||
      result.session !== prior ||
      result.selection !== selection ||
      preflight.count !== 0 ||
      preflight.reason !== result.reason ||
      !hint.test(result.reason)
    )
      unsafeEdits.push(
        `${label}: preflight=${preflight.count} ${preflight.reason}; command=${result.status}`,
      );
  }
  assert(!unsafeEdits.length, unsafeEdits.join("; "));
  const withMandala = session(
    `<g>${rect}<rect x="3" width="9" height="5"/></g>${rect}`,
  );
  const mandalaRoot = makeMandala(
    readSnapshot(withMandala.committed),
    [1],
    mandalaDefaults,
  ).svg;
  const linkedArtwork = mandalaRoot.children[1].outerHTML;
  const linkedSession = createSession(snapshotSVG("linked.svg", mandalaRoot));
  const eligibility = inspectBooleanSelection(mandalaRoot, [[0]]);
  assert(
    eligibility.count === 2 && !eligibility.reason,
    "ordinary group next to Mandala must be eligible",
  );
  assert(
    /linked/i.test(inspectBooleanSelection(mandalaRoot, [[1]]).reason),
    "preflight did not protect Mandala",
  );
  const nextToMandala = applyBooleanSelection(
    linkedSession,
    bindSelection(linkedSession.committed, [[0]]),
    "add",
  );
  assert(
    nextToMandala.status === "applied" &&
      readSnapshot(nextToMandala.session.committed).children[1].outerHTML ===
        linkedArtwork,
    "Boolean changed unselected linked artwork",
  );
  const overlapping = session(
    rect + '<rect x="5" width="10" height="10" fill="navy"/>',
  );
  const divide = applyBooleanSelection(
    overlapping,
    bindSelection(overlapping.committed, [[1], [0]]),
    "divide",
  );
  assert(
    divide.status === "applied" &&
      divide.selection.paths.length === 3 &&
      divide.selection.snapshot === divide.session.committed,
    "Divide selection was not remapped",
  );
  const divided = reimport(exportDocument(divide.session));
  assert(
    divided.children[0].getAttribute("fill") === "crimson" &&
      divided.children[1].getAttribute("fill") === "navy" &&
      divided.children[2].getAttribute("fill") === "navy",
    "Divide lost upper paint",
  );
  assert(!contains(divided.children[0], 7, 5), "back piece includes overlap");
  assert(
    [...divided.children].slice(1).filter((piece) => contains(piece, 7, 5))
      .length === 1,
    "upper piece does not uniquely own overlap",
  );
  assert(
    undo(divide.session).committed === overlapping.committed,
    "Divide took more than one undo",
  );
  const grouped = session(
    '<g id="back" transform="translate(10 5) scale(2 1)" fill="purple" fill-opacity=".6"><g transform="translate(1 0)"><rect width="8" height="10"/></g></g>' +
      '<g id="front" transform="translate(22 5) rotate(90)" fill="teal"><rect x="0" y="-12" width="10" height="12"/></g>' +
      '<rect id="unselected" x="22" width="2" height="20"/>',
  );
  const groupedDivision = applyBooleanSelection(
    grouped,
    bindSelection(grouped.committed, [[1, 0], [0]]),
    "divide",
  );
  if (groupedDivision.status !== "applied") throw Error(groupedDivision.reason);
  const groupExport = reimport(exportDocument(groupedDivision.session));
  const backFace = groupExport.querySelector("#back path")!;
  const frontFaces = [...groupExport.querySelectorAll("#front path")];
  assert(
    Array.from(groupExport.children, (node) => node.id).join() ===
      "back,front,unselected" &&
      backFace.getAttribute("fill") === "purple" &&
      backFace.getAttribute("fill-opacity") === "0.6" &&
      frontFaces.length === 2 &&
      frontFaces.every((face) => face.getAttribute("fill") === "teal") &&
      contains(backFace, 14, 8, true) &&
      !contains(backFace, 25, 8, true) &&
      frontFaces.filter((face) => contains(face, 25, 8, true)).length === 1 &&
      frontFaces.filter((face) => contains(face, 32, 8, true)).length === 1 &&
      JSON.stringify(groupedDivision.selection.paths) ===
        "[[0,0,0],[1,0],[1,1]]" &&
      exportDocument(undo(groupedDivision.session)) === exportDocument(grouped),
    "grouped Divide lost region, donor slot, paint, selection, or one-step undo",
  );
  const outlines = session(
    '<g fill="none" stroke="crimson" stroke-width="2"><rect width="10" height="10"/><rect x="5" width="10" height="10" stroke="navy"/><rect x="10" width="10" height="10"/></g>',
  );
  const combined = applyBooleanSelection(
    outlines,
    bindSelection(outlines.committed, [
      [0, 2],
      [0, 0],
      [0, 1],
    ]),
    "add",
  );
  if (combined.status !== "applied")
    throw Error(`Three drawn outlines: ${combined.reason}`);
  const outlined = reimport(exportDocument(combined.session));
  const outline = outlined.querySelector("path")!;
  assert(
    outlined.querySelectorAll("rect").length === 0 &&
      outline.getAttribute("fill") === "none" &&
      outline.getAttribute("stroke") === "crimson" &&
      outline.parentElement?.getAttribute("stroke-width") === "2" &&
      contains(outline, 18, 5) &&
      !contains(outline, 21, 5) &&
      undo(combined.session).committed === outlines.committed,
    "Unfilled Add lost the bottom outline, region, or single undo",
  );
  Object.assign(window, {
    checkBooleanExport(text: string) {
      const exported = reimport(text);
      const group = exported.firstElementChild!;
      const output = group.firstElementChild!;
      assert(
        exported.getAttribute("width") === "40mm" &&
          exported.getAttribute("height") === "3cm" &&
          exported.getAttribute("viewBox") === "-5 0 50 30",
        "physical dimensions changed",
      );
      assert(
        group.children.length === 2 &&
          group.lastElementChild?.id === "untouched" &&
          group.getAttribute("transform") === "translate(1 2)",
        "document order or parent transform changed",
      );
      assert(
        output.tagName === "path" &&
          output.getAttribute("d")?.includes("A") &&
          !output.hasAttribute("transform"),
        "rounded rectangle did not retain an arc when baked",
      );
      assert(
        output.getAttribute("fill") === "crimson" &&
          output.getAttribute("fill-opacity") === "0.6" &&
          output.getAttribute("stroke") === "none",
        "result style is not the bottom fill",
      );
      assert(
        contains(output, 15, 5) &&
          contains(output, 35, 5) &&
          !contains(output, 10.1, 0.1) &&
          !contains(output, 42, 5),
        "round-trip rendered union is incorrect",
      );
      return true;
    },
  });
  mount(Fixture, { target: document.querySelector("main")! });
  document.querySelector("#result")!.textContent = "PASS";
} catch (error) {
  document.querySelector("#result")!.textContent = String(error);
}
