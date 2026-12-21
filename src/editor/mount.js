import { mount, unmount } from "svelte";
import Editor from "./Editor.svelte";

export function mountEditor(target, props = {}) {
  const editor = mount(Editor, { target, props });
  return () => unmount(editor);
}
