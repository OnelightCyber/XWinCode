import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { t } from "../i18n";
import { drawIcon, squareIcon, type IconDesign } from "../lib/assets";
import { pickFile } from "../lib/dialogs";
import { api, errorMessage } from "../lib/ipc";
import { symbolNames } from "../lib/preview/sf";
import { useStore } from "../lib/store";
import { SfIcon } from "./canvas/PreviewSymbol";
import { Seg, Slider, Switch } from "./Controls";
import "@fontsource-variable/inter/opsz.css";
import "./canvas/canvas.css";
import "./assets.css";

const PAINTS: [string, string][] = [
  ["#4facfe", "#0061ff"],
  ["#5ee7df", "#0f9b8e"],
  ["#7ee787", "#1f9d3a"],
  ["#ffd34e", "#ff9500"],
  ["#ff9a5a", "#ff3b30"],
  ["#ff7eb3", "#e0245e"],
  ["#b18cff", "#5e35d8"],
  ["#4a4a4f", "#0b0b0d"],
  ["#ffffff", "#e3e3e8"],
];
const SHOWN = 160;

function Paint({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="as-well" title={label} style={{ ["--c" as string]: value }}>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function IconSheet() {
  const project = useStore((s) => s.project);
  const [design, setDesign] = useState<IconDesign>({ kind: "symbol", symbol: "bolt.fill", text: project?.name.slice(0, 1).toUpperCase() ?? "A", ink: "#ffffff", from: PAINTS[0][0], to: PAINTS[0][1], size: 0.56 });
  const [search, setSearch] = useState("");
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const big = useRef<HTMLCanvasElement>(null);
  const small = useRef<HTMLCanvasElement>(null);
  const close = () => useStore.getState().openSheet(null);
  const patch = (next: Partial<IconDesign>) => setDesign((d) => ({ ...d, ...next }));

  useEffect(() => {
    if (project) void api.readProjectConfig(project.root).then((c) => setCurrent(c.icon ?? null), () => undefined);
  }, [project]);

  useEffect(() => {
    if (big.current) void drawIcon(big.current, design, 400);
    if (small.current) void drawIcon(small.current, design, 120);
  }, [design]);

  const names = useMemo(() => {
    const words = search.toLowerCase().split(/[\s.]+/).filter(Boolean);
    const all = symbolNames();
    const fits = words.length ? all.filter((n) => words.every((w) => n.includes(w))) : all.filter((n) => n.endsWith(".fill") && !/\.(circle|square|rectangle)\.fill$/.test(n));
    return fits.slice(0, SHOWN);
  }, [search]);

  if (!project) return null;

  const use = async (make: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.setProjectIcon(project.root, await make());
      const st = useStore.getState();
      close();
      st.toast("success", t("ps.icon.saved"));
      void st.refreshTree();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  const drawn = async () => {
    const canvas = document.createElement("canvas");
    await drawIcon(canvas, design, 1024);
    return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
  };
  const picture = async () => {
    const path = await pickFile(t("ps.icon.dialog"), ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"], t("ps.icon.images"));
    if (path) await use(async () => squareIcon(await api.readImageDataUrl(path)));
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="sheet" style={{ width: 720 }}>
        <div className="sheet-head">
          <h2>{t("ic.title")}</h2>
          <p>{t("ic.hint")}</p>
        </div>
        <div className="sheet-body ic-body">
          <div className="ic-stage">
            <canvas ref={big} className="ic-big" />
            <div className="ic-row">
              <figure>
                <canvas ref={small} className="ic-small" />
                <figcaption>{t("ic.new")}</figcaption>
              </figure>
              {current && (
                <figure>
                  <img src={current} alt="" className="ic-small" draggable={false} />
                  <figcaption>{t("ic.now")}</figcaption>
                </figure>
              )}
            </div>
          </div>
          <div className="ic-controls">
            <Seg
              value={design.kind}
              options={[
                { value: "symbol", label: t("ic.symbol") },
                { value: "text", label: t("ic.text") },
              ]}
              onChange={(kind) => patch({ kind })}
            />
            {design.kind === "symbol" ? (
              <>
                <input className="input" autoFocus spellCheck={false} placeholder={t("ic.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
                <div className="ic-symbols" role="listbox" aria-label={t("ic.symbol")}>
                  {names.map((n) => (
                    <button key={n} role="option" aria-selected={design.symbol === n} title={n} className={design.symbol === n ? "on" : ""} onClick={() => patch({ symbol: n })}>
                      <SfIcon name={n} size="20px" />
                    </button>
                  ))}
                  {!names.length && <p className="faint">{t("ic.nothing")}</p>}
                </div>
              </>
            ) : (
              <input className="input ic-text" autoFocus spellCheck={false} maxLength={6} value={design.text} onChange={(e) => patch({ text: e.target.value })} />
            )}
            <div className="ic-paints">
              {PAINTS.map(([from, to]) => (
                <button key={from} aria-label={`${from} ${to}`} className={design.from === from && design.to === to ? "on" : ""} style={{ background: `linear-gradient(${from}, ${to})` }} onClick={() => patch({ from, to, ink: from === "#ffffff" ? "#1c1c1e" : "#ffffff" })} />
              ))}
            </div>
            <div className="as-option">
              <span>{t("ic.back")}</span>
              <Paint label={t("ic.top")} value={design.from} onChange={(from) => patch(design.from === design.to ? { from, to: from } : { from })} />
              {design.from !== design.to && <Paint label={t("ic.bottom")} value={design.to} onChange={(to) => patch({ to })} />}
            </div>
            <div className="as-option">
              <span>{t("ic.plain")}</span>
              <Switch on={design.from === design.to} onChange={(on) => patch({ to: on ? design.from : PAINTS.find(([f]) => f === design.from)?.[1] ?? "#000000" })} />
            </div>
            <div className="as-option">
              <span>{t("ic.ink")}</span>
              <Paint label={t("ic.ink")} value={design.ink} onChange={(ink) => patch({ ink })} />
            </div>
            <div className="as-option">
              <span>{t("ic.size")}</span>
              <Slider value={Math.round(design.size * 100)} min={25} max={85} onChange={(v) => patch({ size: v / 100 })} format={(v) => `${v} %`} />
            </div>
          </div>
          {error && <div className="form-error">{error}</div>}
        </div>
        <div className="sheet-foot">
          <button className="btn" disabled={busy} onClick={() => void picture()}>
            <ImagePlus size={13} /> {t("ps.icon.choose")}
          </button>
          <span className="grow" />
          <button className="btn" disabled={busy} onClick={close}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" disabled={busy || (design.kind === "text" && !design.text.trim())} onClick={() => void use(drawn)}>
            {t("ic.use")}
          </button>
        </div>
      </div>
    </div>
  );
}
