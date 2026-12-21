import { tick } from "svelte";
import { mountEditor } from "./mount.js";

const target = document.querySelector("main");
const dispose = mountEditor(target);

if (new URL(location.href).searchParams.has("check")) {
  const circle = target.querySelector("circle");
  const [move, undo] = target.querySelectorAll("button");
  const initial = circle.getAttribute("cx");
  move.click();
  await tick();
  const moved =
    circle.getAttribute("cx") === String(Number(initial) + 20) &&
    !undo.disabled;
  undo.click();
  await tick();
  const restored = circle.getAttribute("cx") === initial && undo.disabled;
  const styled =
    getComputedStyle(target.querySelector("section")).display === "grid";
  await dispose();
  target.dataset.check =
    moved && restored && styled && !target.querySelector("svg")
      ? "pass"
      : "fail";
}
