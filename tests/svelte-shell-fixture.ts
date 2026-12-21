import { mount } from "svelte";
import EditorShell from "../src/shell/EditorShell.svelte";
mount(EditorShell, {
  target: document.querySelector("#app")!,
  props: { title: "Shell fixture", status: "Ready" },
  children: () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 100 80");
    svg.setAttribute("width", "500");
    svg.setAttribute("height", "400");
    svg.setAttribute("aria-label", "Artwork");
    const rect = document.createElementNS(svg.namespaceURI, "rect");
    rect.setAttribute("width", "100");
    rect.setAttribute("height", "80");
    rect.setAttribute("fill", "#888");
    svg.append(rect);
    return svg;
  },
  left: () => "Layers",
  right: () => "Properties",
});
