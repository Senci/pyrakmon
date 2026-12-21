import { mountEditor } from "./mount.js";

const target = document.querySelector("main");
document.body.style.margin = "0";
target.style.height = "100dvh";
mountEditor(target);
