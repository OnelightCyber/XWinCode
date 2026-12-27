import type { monaco } from "./monacoSetup";
import { editorApi } from "./monaco";

export type MarkKind = "mark" | "todo" | "fixme";

export interface CodeMark {
  kind: MarkKind;
  text: string;
  line: number;
  column: number;
  length: number;
  separator: boolean;
}

const KEYWORD = /^(?:\/\/+|\/\*+|\*)\s*(MARK|TODO|FIXME)\b(?:\([^)]*\))?\s*:?\s*(-\s*)?(.*)$/;

function commentStart(line: string): number {
  let quote = false;
  for (let i = 0; i < line.length - 1; i++) {
    const c = line[i];
    if (quote && c === "\\") {
      i++;
      continue;
    }
    if (c === '"') quote = !quote;
    else if (!quote && c === "/" && (line[i + 1] === "/" || line[i + 1] === "*")) return i;
  }
  const trimmed = line.trimStart();
  return trimmed.startsWith("*") ? line.length - trimmed.length : -1;
}

export function parseMark(lineText: string, line = 0): CodeMark | null {
  const start = commentStart(lineText);
  if (start < 0) return null;
  const rest = lineText.slice(start);
  const m = KEYWORD.exec(rest);
  if (!m) return null;
  return {
    kind: m[1].toLowerCase() as MarkKind,
    text: m[3].replace(/\*\/\s*$/, "").trim(),
    line,
    column: start + rest.indexOf(m[1]) + 1,
    length: m[1].length,
    separator: !!m[2],
  };
}

export function scanMarks(model: monaco.editor.ITextModel): CodeMark[] {
  const out: CodeMark[] = [];
  const count = model.getLineCount();
  for (let line = 1; line <= count; line++) {
    const text = model.getLineContent(line);
    if (!/MARK|TODO|FIXME/.test(text)) continue;
    const mark = parseMark(text, line);
    if (mark) out.push(mark);
  }
  return out;
}

export function markDecorations(marks: CodeMark[]): monaco.editor.IModelDeltaDecoration[] {
  return marks.map((m) => ({
    range: new editorApi.Range(m.line, m.column, m.line, m.column + m.length),
    options: {
      inlineClassName: `mk-kw mk-${m.kind}`,
      stickiness: editorApi.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      overviewRuler: m.kind === "mark" ? undefined : { color: m.kind === "fixme" ? "#ff5f57" : "#e5b54a", position: editorApi.editor.OverviewRulerLane.Right },
    },
  }));
}
