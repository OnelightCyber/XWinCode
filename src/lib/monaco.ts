type Setup = typeof import("./monacoSetup");

export let editorApi: Setup["monaco"];

let loading: Promise<void> | null = null;
let theme = "xwincode-mono-dark";

export function loadEditor(): Promise<void> {
  loading ??= import("./monacoSetup").then(
    (setup) => {
      editorApi = setup.monaco;
      editorApi.editor.setTheme(theme);
    },
    (e) => {
      loading = null;
      throw e;
    },
  );
  return loading;
}

export function setEditorTheme(name: string) {
  theme = name;
  editorApi?.editor.setTheme(name);
}
