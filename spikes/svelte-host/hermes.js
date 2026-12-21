import { createElement, useEffect, useRef } from "react";
import {
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  host,
} from "@hermes/plugin-sdk";
import { mountEditor } from "./mount.js";

function Host() {
  const ref = useRef(null);
  useEffect(() => {
    const dispose = mountEditor(ref.current);
    return () => {
      void dispose();
    };
  }, []);
  return createElement("main", { ref });
}

export default {
  id: "vector-studio-svelte-spike",
  name: "Vector Studio Svelte Check",
  register(ctx) {
    const path = "/vector-studio-svelte-spike";
    ctx.register({
      id: "page",
      area: ROUTES_AREA,
      data: { path },
      render: () => createElement(Host),
    });
    ctx.register({
      id: "nav",
      area: SIDEBAR_NAV_AREA,
      data: {
        path,
        label: "Vector Studio Svelte Check",
        codicon: "symbol-color",
      },
    });
    ctx.register({
      id: "open",
      area: PALETTE_AREA,
      data: {
        id: "vector-studio-svelte-spike.open",
        label: "Open Vector Studio Svelte Check",
        keywords: ["svg", "vector"],
        run: () => host.navigate(path),
      },
    });
  },
};
