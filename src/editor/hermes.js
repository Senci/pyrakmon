import { createElement, useEffect, useRef } from "react";
import {
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  host,
} from "@hermes/plugin-sdk";
import { mountEditor } from "./mount.js";

const id = "pyrakmon-svelte";
const label = "Pyrakmon";
const path = `/${id}`;

function Host() {
  const ref = useRef(null);
  useEffect(() => {
    const dispose = mountEditor(ref.current, {
      hostReservedUndo: true,
      // Electron would silently refuse to close the whole window.
      confirmUnload: false,
    });
    return () => {
      void dispose();
    };
  }, []);
  return createElement("main", {
    ref,
    "data-hermes-keyboard-surface": "",
    style: { height: "100%", minHeight: 0, overflow: "hidden" },
  });
}

export default {
  id,
  name: label,
  register(ctx) {
    ctx.register({
      id: "page",
      area: ROUTES_AREA,
      data: { path },
      render: () => createElement(Host),
    });
    ctx.register({
      id: "nav",
      area: SIDEBAR_NAV_AREA,
      data: { path, label, codicon: "symbol-color" },
    });
    ctx.register({
      id: "open",
      area: PALETTE_AREA,
      data: {
        id: `${id}.open`,
        label: `Open ${label}`,
        run: () => host.navigate(path),
      },
    });
  },
};
