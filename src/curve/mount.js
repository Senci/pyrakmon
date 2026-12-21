import { mount, unmount } from "svelte";
import Editor from "./Editor.svelte";

export function mountEditor(target) {
  const editor = mount(Editor, { target });
  return () => unmount(editor);
}
