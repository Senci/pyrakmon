import assert from "node:assert/strict";
import {
  artwork,
  button,
  ctrl,
  query,
  shift,
  stage,
  withChromium,
} from "./svelte-harness.mjs";

const source = `<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="40mm" viewBox="0 0 60 40">
<rect id="a" x="2" y="2" width="8" height="8"/><g id="box"><rect id="b" x="12" y="2" width="8" height="8"/><g id="deep"><rect id="c" x="22" y="2" width="8" height="8"/></g></g>
<rect x="32" y="2" width="8" height="8"/><rect id="e" x="42" y="2" width="8" height="8"/></svg>`;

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
    sidebar,
    status,
  } = page;
  const row = (title) => `.layers button.layer[title="${title}"]`;
  const rows = () =>
    run(`Array.from(document.querySelectorAll('.layers .layer'),n=>n.title)`);
  const focused = () => run("document.activeElement.title");
  const rename = async (text, commit = "Enter") => {
    assert.equal(
      await run("document.activeElement.matches('.layers input')"),
      true,
      "the name is ready to type",
    );
    await send("Input.insertText", { text });
    await key(commit);
  };

  await open();
  for (const width of [1280, 400]) {
    await resize(width);
    await drop(`layers-${width}.svg`, source);
    await sidebar("left");
    const original = await markup();
    const all = ["Document", "a", "box", "b", "deep", "c", "rect", "e"];
    assert.deepEqual(await rows(), all);

    // Select several rows
    await click(row("a"));
    await click(row("e"), ctrl);
    assert.deepEqual(await layers(), ["a", "e"]);
    await click(row("a"), ctrl);
    assert.deepEqual(await layers(), ["e"]);
    await click(row("a"));
    await click(row("rect"), shift);
    assert.deepEqual(
      await layers(),
      ["a", "box", "rect"],
      "a range takes a group once, not its children too",
    );

    // Fold
    await click(button("Collapse box"));
    assert.deepEqual(await rows(), ["Document", "a", "box", "rect", "e"]);
    await click(row("box"));
    await key("ArrowRight");
    assert.deepEqual(await rows(), all);
    await key("ArrowDown");
    assert.equal(await focused(), "b");
    assert.deepEqual(await layers(), ["b"]);
    await click(button("Collapse box"));
    assert.deepEqual(
      await layers(),
      ["box"],
      "folding never hides the selection",
    );
    await run(`${query(stage)}.focus()`);
    await click(button("Expand box"));
    await click(row("a"));
    await key("ArrowDown", shift);
    assert.deepEqual(await layers(), ["a", "box"]);
    assert.equal(await markup(), original, "selection never edits artwork");

    // Rename
    await click(row("rect"));
    await key("F2");
    await rename("Cut line, 3 mm");
    assert.equal(await focused(), "Cut-line-3-mm");
    assert.equal(
      await run(`${query(`${artwork} [id$=":Cut-line-3-mm"]`)}.localName`),
      "rect",
    );
    assert.deepEqual(await layers(), ["Cut-line-3-mm"]);
    await key("F2");
    await rename("a");
    assert.equal(await focused(), "a-2", "names stay unique");
    await key("F2");
    await rename("nope", "Escape");
    assert.equal(await focused(), "a-2");
    await key("F2");
    await rename("***");
    assert.match(await status(), /at least one letter/);
    await click(button("Undo"));
    await click(button("Undo"));
    assert.equal(await markup(), original);
    await run(`${query(stage)}.focus()`);
    await key("F2");
    await rename("From-canvas");
    assert.deepEqual(await layers(), ["From-canvas"]);
    await click(button("Undo"));
    assert.equal(await markup(), original);

    // Hide
    const painted = (id) =>
      run(
        `${query(artwork)}.querySelector('[id$=":${id}"]').getBoundingClientRect().width > 0`,
      );
    await click(row("a"));
    await click(button("Hide a"));
    assert.equal(await painted("a"), false);
    assert.deepEqual(await layers(), ["a"], "still selected, to show it again");
    await run(`${query(stage)}.focus()`);
    const hiddenMarkup = await markup();
    await key("ArrowRight");
    assert.equal(
      await markup(),
      hiddenMarkup,
      "hidden artwork can't be nudged",
    );
    await key("a", ctrl);
    assert.deepEqual(
      await layers(),
      ["box", "rect", "e"],
      "Select all skips hidden objects",
    );
    await click(button("Export SVG copy"));
    const exported = await page.download(`layers-${width}-edited.svg`);
    assert.match(exported, /id="a"[^>]*display="none"/);
    await click(row("a"));
    await run(`${query(stage)}.focus()`);
    await key("h", shift);
    assert.equal(await painted("a"), true);
    await click(button("Undo"));
    await click(button("Undo"));
    assert.equal(await markup(), original);

    await click(row("box"));
    await click(button("Hide box"));
    assert.equal(await painted("c"), false, "a group hides its children");
    assert.equal(
      await run(
        `${query(row("b"))}.closest('.row').classList.contains('dimmed')`,
      ),
      true,
    );
    await click(button("Undo"));
    assert.equal(await markup(), original);
    await frames();
  }
});
console.log(
  "PASS layers: Ctrl/Shift selection, folding, arrow keys, renaming, hiding and Undo at 1280 and 400 px",
);
