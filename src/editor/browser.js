import { mountEditor } from "./mount.js";
mountEditor(document.querySelector("#pyrakmon"), {
  showCoasterGallery:
    location.hash === "#coasters" ||
    location.pathname.endsWith("/coasters.html"),
});
