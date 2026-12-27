import type { monaco } from "./monacoSetup";

let current: monaco.editor.ICodeEditor | null = null;

export function setMainEditor(editor: monaco.editor.ICodeEditor | null) {
  current = editor;
}

export function mainSelection(): { start: number; end: number; text: string } | null {
  const model = current?.getModel();
  const selection = current?.getSelection();
  if (!current || !model || !selection || selection.isEmpty()) return null;
  return { start: selection.startLineNumber, end: selection.endLineNumber, text: model.getValueInRange(selection) };
}
