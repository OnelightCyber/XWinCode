import { useEffect, useRef, useState } from "react";
import { Boxes, CircleAlert, Hammer, Package } from "lucide-react";
import { t, tn, type TKey } from "../i18n";
import { pickFolder } from "../lib/dialogs";
import { api, errorMessage, on } from "../lib/ipc";
import { useStore } from "../lib/store";
import type { CloneSource, XcodeSummary } from "../lib/types";
import { Select } from "./Controls";
import "./import.css";

export function CloneSheet() {
  const [text, setText] = useState("");
  const [source, setSource] = useState<CloneSource | null>(null);
  const [location, setLocation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ percent: number; detail: string } | null>(null);
  const running = useRef(false);

  useEffect(() => {
    void api.defaultProjectsDir().then(setLocation);
    const off = on<{ percent: number | null; detail: string }>("clone://progress", (p) => running.current && setProgress({ percent: p.percent ?? 0, detail: p.detail }));
    return () => {
      void off.then((f) => f());
      if (running.current) void api.cloneCancel();
    };
  }, []);

  useEffect(() => {
    let live = true;
    void api
      .cloneRead(text)
      .catch(() => null)
      .then((s) => live && setSource(s));
    return () => {
      live = false;
    };
  }, [text]);

  const close = () => useStore.getState().openSheet(null);

  const start = async () => {
    if (!source || running.current) return;
    running.current = true;
    setError(null);
    setProgress({ percent: 0, detail: "" });
    try {
      const path = await api.cloneStart(text, location);
      running.current = false;
      close();
      await useStore.getState().openProject(path);
    } catch (e) {
      running.current = false;
      setError(errorMessage(e));
      setProgress(null);
    }
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !running.current && close()}>
      <div className="sheet" style={{ width: 560 }}>
        <div className="sheet-head">
          <h2>{t("clone.title")}</h2>
          <p>{t("clone.hint")}</p>
        </div>
        <div className="sheet-body">
          <div className="form-grid">
            <label>{t("clone.link")}</label>
            <input
              className="input"
              autoFocus
              spellCheck={false}
              value={text}
              disabled={!!progress}
              placeholder="https://github.com/owner/repo"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void start()}
            />
            <label>{t("np.location")}</label>
            <div className="row">
              <input className="input grow" value={location} disabled={!!progress} onChange={(e) => setLocation(e.target.value)} />
              <button
                className="btn"
                disabled={!!progress}
                onClick={async () => {
                  const dir = await pickFolder(t("np.locationDialog"), location);
                  if (dir) setLocation(dir);
                }}
              >
                {t("common.choose")}
              </button>
            </div>
            <span />
            <span className="faint import-small">
              {source ? t("np.willCreate", { path: `${location}\\${source.name}` }) : text.trim() ? t("clone.badLink") : t("clone.private")}
              {source?.branch ? ` · ${source.branch}` : ""}
            </span>
          </div>
          {progress && (
            <div className="import-progress">
              <div className="track">
                <div className="fill" style={{ width: `${Math.max(2, progress.percent)}%` }} />
              </div>
              <span className="faint import-small ellipsis">{progress.detail || t("clone.starting")}</span>
            </div>
          )}
          {error && <div className="form-error import-error">{error}</div>}
        </div>
        <div className="sheet-foot">
          <button className="btn" onClick={() => (running.current ? void api.cloneCancel() : close())}>
            {t("common.cancel")}
          </button>
          <span className="grow" />
          <button className="btn primary" disabled={!source || !!progress} onClick={() => void start()}>
            {progress ? t("clone.running") : t("clone.go")}
          </button>
        </div>
      </div>
    </div>
  );
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

function Fact({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="import-fact">
      <strong className="ellipsis" title={String(value)}>
        {value}
      </strong>
      <span>{label}</span>
    </div>
  );
}

export function XcodeSheet() {
  const found = useStore((s) => s.found);
  const close = () => useStore.getState().openSheet(null);
  const [path, setPath] = useState<string | null>(found?.projects[0] ?? null);
  const [target, setTarget] = useState<string | null>(null);
  const [summary, setSummary] = useState<XcodeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!path) return;
    let live = true;
    setError(null);
    void api.xcodeInspect(path, target).then(
      (s) => live && setSummary(s),
      (e) => {
        if (!live) return;
        setSummary(null);
        setError(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [path, target]);

  if (!found) return null;

  const go = async () => {
    if (!path || !summary || busy) return;
    setBusy(true);
    try {
      const info = await api.xcodeImport(path, summary.target);
      close();
      await useStore.getState().setProject(info);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const openPackage = async (dir: string) => {
    close();
    await useStore.getState().openProject(dir);
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet" style={{ width: 620 }}>
        <div className="sheet-head">
          <h2>{path ? t("xc.title") : t("xc.pickTitle")}</h2>
          <p>{path ? t("xc.hint") : t("xc.pickHint")}</p>
        </div>
        <div className="sheet-body import-body">
          {path && (
            <div className="form-grid">
              <label>{t("xc.project")}</label>
              {found.projects.length > 1 ? (
                <Select
                  value={path}
                  options={found.projects.map((p) => ({ value: p, label: baseName(p) }))}
                  onChange={(p) => {
                    setTarget(null);
                    setPath(p);
                  }}
                />
              ) : (
                <span className="import-name">
                  <Hammer size={14} /> {baseName(path)}
                </span>
              )}
              {summary && summary.targets.length > 1 && (
                <>
                  <label>{t("xc.target")}</label>
                  <Select value={summary.target} options={summary.targets.map((x) => ({ value: x, label: x }))} onChange={setTarget} />
                </>
              )}
            </div>
          )}
          {summary && (
            <>
              <div className="import-facts">
                <Fact value={summary.swiftFiles} label={t("xc.files")} />
                <Fact value={`iOS ${summary.minIos}`} label={t("xc.minimum")} />
                <Fact value={summary.images + summary.colors} label={t("xc.assets")} />
                <Fact value={summary.languages.length} label={t("xc.languages")} />
                <Fact value={summary.packages.length + summary.modules.length} label={t("xc.packages")} />
                <Fact value={summary.extensions.length} label={t("xc.extensions")} />
              </div>
              {summary.notes.length > 0 && (
                <div className="import-notes">
                  <h3>{t("xc.notesTitle")}</h3>
                  {summary.notes.map((n) => (
                    <div key={n.code} className="import-note">
                      <CircleAlert size={14} />
                      <span>
                        {t(`xc.note.${n.code}` as TKey)}
                        <em title={n.items.join("\n")}>{n.items.slice(0, 3).join(", ") + (n.items.length > 3 ? ` +${n.items.length - 3}` : "")}</em>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p className="faint import-small">{summary.imported ? t("xc.again") : t("xc.adds")}</p>
            </>
          )}
          {error && <div className="form-error import-error">{error}</div>}
          {(!path || error) && found.packages.length > 0 && (
            <div className="import-list">
              {found.packages.map((p) => (
                <button key={p} onClick={() => void openPackage(p)}>
                  <Package size={15} />
                  <span className="ellipsis">{baseName(p)}</span>
                  <span className="faint ellipsis">{p}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="sheet-foot">
          <button className="btn" onClick={close}>
            {t("common.cancel")}
          </button>
          <span className="grow" />
          {path && found.packages.length > 0 && !error && (
            <button className="btn" onClick={() => setPath(null)}>
              <Boxes size={14} /> {tn("xc.packagesToo", found.packages.length)}
            </button>
          )}
          {path && (
            <button className="btn primary" disabled={!summary || busy} onClick={() => void go()}>
              {summary?.imported ? t("xc.sync") : t("common.open")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
