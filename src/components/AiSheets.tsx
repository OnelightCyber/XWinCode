import { useEffect, useState } from "react";
import { Check, KeyRound, Sparkles } from "lucide-react";
import { locale, t, type TKey } from "../i18n";
import { describeApp, needsSetup, translateApp } from "../lib/ai";
import { api, errorMessage } from "../lib/ipc";
import { useStore } from "../lib/store";
import type { AiKeyStatus } from "../lib/types";
import "./assistant.css";

const LANGUAGES = ["en", "fr", "es", "de", "it", "pt-BR", "pt-PT", "nl", "pl", "sv", "tr", "ru", "uk", "ar", "he", "hi", "id", "vi", "th", "ko", "ja", "zh-Hans", "zh-Hant"];
const IDEAS: TKey[] = ["ai.describe.idea.habits", "ai.describe.idea.budget", "ai.describe.idea.recipes"];

function useMissingKey(): boolean {
  const settings = useStore((s) => s.settings);
  const [keys, setKeys] = useState<AiKeyStatus | null>(null);
  const [known, setKnown] = useState(false);
  useEffect(() => {
    void api
      .aiKeys()
      .then(setKeys)
      .catch(() => setKeys(null))
      .finally(() => setKnown(true));
  }, []);
  return known && !!settings && needsSetup(settings, keys);
}

function SetupCard() {
  return (
    <div className="card ai-setup">
      <span>{t("ai.sheet.needsKey")}</span>
      <button className="btn small primary" onClick={() => useStore.getState().openSheet("settings", "ai")}>
        <KeyRound size={13} /> {t("ai.setup")}
      </button>
    </div>
  );
}

function suggestName(text: string): string {
  const words = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[A-Za-z][A-Za-z0-9]{3,}/g);
  const picked = (words ?? []).filter((w) => !/^(une|avec|pour|dans|appli|application|that|with|from|this|app|which|make|create|want|track|suivre|veux|fais|crée)$/i.test(w)).slice(0, 2);
  return picked.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join("");
}

export function DescribeSheet() {
  const close = () => useStore.getState().openSheet(null);
  const settings = useStore((s) => s.settings);
  const missing = useMissingKey();
  const [text, setText] = useState("");
  const [name, setName] = useState<string | null>(null);
  const [location, setLocation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const finalName = name ?? (suggestName(text) || "MyApp");
  const valid = /^[A-Za-z_][A-Za-z0-9_-]*$/.test(finalName);

  useEffect(() => {
    void api.defaultProjectsDir().then(setLocation);
  }, []);

  const create = async () => {
    if (!text.trim() || busy || missing) return;
    if (!valid) return setError(t("np.invalidName"));
    setBusy(true);
    setError(null);
    try {
      const info = await api.createProject({ template: "iosApp", name: finalName, organizationId: settings?.organizationId ?? "com.example", location });
      close();
      await useStore.getState().setProject(info);
      if (useStore.getState().project?.root === info.root) await describeApp(text.trim());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet" style={{ width: 600 }}>
        <div className="sheet-head">
          <h2>{t("ai.describe.title")}</h2>
          <p>{t("ai.describe.hint")}</p>
        </div>
        <div className="sheet-body ai-sheet">
          <textarea
            className="input ai-describe"
            autoFocus
            value={text}
            placeholder={t("ai.describe.placeholder")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.ctrlKey) void create();
            }}
          />
          <div className="ai-ideas">
            {IDEAS.map((k) => (
              <button key={k} onClick={() => setText(t(k))}>
                {t(k)}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <label>{t("np.productName")}</label>
            <input className="input" value={finalName} onChange={(e) => setName(e.target.value)} />
            <span />
            <span className="faint" style={{ fontSize: 11.5 }}>
              {t("np.willCreate", { path: `${location}\\${finalName}` })}
            </span>
          </div>
          {missing && <SetupCard />}
          {error && <span className="form-error">{error}</span>}
        </div>
        <div className="sheet-foot">
          <button className="btn" onClick={close}>
            {t("common.cancel")}
          </button>
          <span className="grow" />
          <button className="btn primary" disabled={!text.trim() || !valid || busy || missing} onClick={() => void create()}>
            <Sparkles size={13} /> {busy ? t("np.creating") : t("ai.describe.go")}
          </button>
        </div>
      </div>
    </div>
  );
}

function nameOf(code: string, inLocale: string): string {
  const name = new Intl.DisplayNames([inLocale], { type: "language" }).of(code) ?? code;
  return name[0].toLocaleUpperCase(inLocale) + name.slice(1);
}

export function TranslateSheet() {
  const close = () => useStore.getState().openSheet(null);
  const root = useStore((s) => s.project?.root);
  const busy = useStore((s) => s.task?.status === "running");
  const missing = useMissingKey();
  const [picked, setPicked] = useState<string[]>([]);
  const [present, setPresent] = useState<string[]>([]);

  useEffect(() => {
    if (!root) return;
    void api
      .listFiles(root)
      .then((files) => setPresent([...new Set(files.flatMap((f) => /([^\\/]+)\.lproj[\\/][^\\/]+\.strings$/i.exec(f)?.[1] ?? []))]))
      .catch(() => undefined);
  }, [root]);

  const toggle = (code: string) => setPicked((old) => (old.includes(code) ? old.filter((c) => c !== code) : [...old, code]));

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet" style={{ width: 600 }}>
        <div className="sheet-head">
          <h2>{t("ai.translate.title")}</h2>
          <p>{t("ai.translate.hint")}</p>
        </div>
        <div className="sheet-body ai-sheet">
          <div className="ai-langs">
            {LANGUAGES.map((code) => {
              const on = picked.includes(code);
              return (
                <button key={code} role="checkbox" aria-checked={on} className={on ? "on" : ""} onClick={() => toggle(code)}>
                  <span className="box">{on && <Check size={11} strokeWidth={3} />}</span>
                  <span className="nm">{nameOf(code, locale())}</span>
                  {present.includes(code) && <span className="ai-badge">{t("ai.translate.present")}</span>}
                </button>
              );
            })}
          </div>
          {missing && <SetupCard />}
        </div>
        <div className="sheet-foot">
          <button className="btn" onClick={close}>
            {t("common.cancel")}
          </button>
          <span className="grow" />
          <button
            className="btn primary"
            disabled={!picked.length || missing || busy}
            onClick={() => {
              close();
              void translateApp(picked.map((code) => ({ code, name: nameOf(code, "en") })), picked.map((code) => nameOf(code, locale())).join(", "));
            }}
          >
            <Sparkles size={13} /> {t("ai.translate.go")}
          </button>
        </div>
      </div>
    </div>
  );
}
