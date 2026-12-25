import { createElement, useEffect, useRef } from "react";
import {
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  host,
  useActiveComposerClaim,
} from "@hermes/plugin-sdk";
import { mountEditor } from "./mount.js";

const id = "pyrakmon";
const label = "Pyrakmon";
const path = `/${id}`;

// In a split, Hermes claims printable keys for the chat unless this surface holds
// the active-composer key. It then calls `focus` during the same keydown event, or
// just after it for Enter, which carries no character.
let yielded = false;

function Host() {
  const ref = useRef(null);
  const { holds } = useActiveComposerClaim(ref, {
    target: id,
    escape: true,
    focus(typeChar) {
      if (!ref.current?.contains(document.activeElement))
        ref.current?.querySelector("[data-pyrakmon-canvas]")?.focus();
      if (!typeChar) return;
      yielded = true;
      setTimeout(() => (yielded = false));
    },
  });
  useEffect(() => {
    const dispose = mountEditor(ref.current, {
      hostReservedKeys: true,
      hostYieldedKey: (event) => yielded || (event.key === "Enter" && holds()),
      // Electron would silently refuse to close the whole window.
      confirmUnload: false,
    });
    return () => {
      void dispose();
    };
  }, []);
  return createElement("main", {
    ref,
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
