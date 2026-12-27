import { useCallback, useEffect, useRef, useState } from "react";
import { AppWindow, Copy, ImagePlus, Palette, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import { t, tn } from "../i18n";
import { addPictures, assetsChanged, cssShade, everyScale, freeName, hexOf, oneScale, PICTURES, shadeOf } from "../lib/assets";
import { confirmAsk, pickFile } from "../lib/dialogs";
import { api, errorMessage, isTauri } from "../lib/ipc";
import { basename, dirname, extname, samePath } from "../lib/paths";
import { useStore } from "../lib/store";
import type { AssetCatalog, AssetColor, AssetImage, NewPicture, Shade } from "../lib/types";
import { Select, Slider, Switch } from "./Controls";
import { useMenu } from "./Menu";
import "./assets.css";

const isVector = (path: string) => !["png", "jpg", "jpeg"].includes(extname(path));
const fail = (e: unknown) => useStore.getState().toast("error", errorMessage(e));

function usePicture(path: string | undefined, stamp: number) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!path) setUrl(null);
    else
      void api.readImageDataUrl(path).then(
        (data) => live && setUrl(data),
        () => live && setUrl(null),
      );
    return () => {
      live = false;
    };
  }, [path, stamp]);
  return url;
}

function Swatch({ color }: { color: AssetColor }) {
  const light = color.light ? cssShade(color.light) : "transparent";
  const dark = color.dark ? cssShade(color.dark) : light;
  return <span className="as-swatch" style={{ background: `linear-gradient(135deg, ${light} 50%, ${dark} 50%)` }} />;
}

function Thumb({ image, stamp }: { image: AssetImage; stamp: number }) {
  const url = usePicture(image.pictures[0]?.path, stamp);
  return <span className="as-thumb">{url && <img src={url} alt="" draggable={false} />}</span>;
}

function Name({ value, onRename }: { value: string; onRename: (name: string) => Promise<void> }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = text.trim();
    if (!next || next === value) setText(value);
    else void onRename(next).catch((e) => (fail(e), setText(value)));
  };
  return (
    <input
      className="input as-name"
      aria-label={t("as.name")}
      spellCheck={false}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setText(value);
      }}
    />
  );
}

function CodeLine({ code }: { code: string }) {
  return (
    <div className="as-code">
      <code>{code}</code>
      <button className="icon-btn" title={t("common.copy")} onClick={() => void navigator.clipboard.writeText(code).then(() => useStore.getState().toast("info", t("as.copied")))}>
        <Copy size={13} />
      </button>
    </div>
  );
}

function ShadeRow({ label, shade, onChange }: { label: string; shade: Shade; onChange: (next: Shade) => void }) {
  const hex = hexOf(shade);
  const [text, setText] = useState(hex);
  useEffect(() => setText(hex), [hex]);
  return (
    <div className="as-shade">
      <span>{label}</span>
      <label className="as-well" style={{ ["--c" as string]: cssShade(shade) }}>
        <input type="color" aria-label={label} value={hex} onChange={(e) => onChange(shadeOf(e.target.value, shade[3]) ?? shade)} />
      </label>
      <input
        className="input mono"
        aria-label={`${label} hex`}
        spellCheck={false}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const next = e.target.value.trim().replace(/^#/, "").length === 6 ? shadeOf(e.target.value, shade[3]) : null;
          if (next) onChange(next);
        }}
        onBlur={() => {
          const next = shadeOf(text, shade[3]);
          if (next) onChange(next);
          else setText(hex);
        }}
      />
      <span className="as-opacity" title={t("as.opacity")}>
        <Slider value={Math.round(shade[3] * 100)} min={0} max={100} onChange={(v) => onChange([shade[0], shade[1], shade[2], v / 100])} format={(v) => `${v} %`} />
      </span>
    </div>
  );
}

function ColorDetail({ root, color, onRename, onDelete }: { root: string; color: AssetColor; onRename: (name: string) => Promise<void>; onDelete: () => void }) {
  const start: Shade = color.light ?? [0.5, 0.5, 0.5, 1];
  const [light, setLight] = useState<Shade>(start);
  const [dark, setDark] = useState<Shade | null>(color.dark);
  const timer = useRef(0);
  const waiting = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      waiting.current?.();
    },
    [],
  );
  useEffect(() => {
    if (waiting.current) return;
    if (color.light) setLight(color.light);
    setDark(color.dark);
  }, [color]);
  const save = (l: Shade, d: Shade | null) => {
    setLight(l);
    setDark(d);
    window.clearTimeout(timer.current);
    waiting.current = () => {
      waiting.current = null;
      void api.assetColor(root, color.path, l, d, false).then(assetsChanged, fail);
    };
    timer.current = window.setTimeout(() => waiting.current?.(), 220);
  };
  return (
    <>
      <div className="as-head">
        <Name value={basename(color.path).replace(/\.colorset$/i, "")} onRename={onRename} />
        <button className="btn small ghost danger" onClick={onDelete}>
          <Trash2 size={13} /> {t("as.delete")}
        </button>
      </div>
      <div className="as-samples">
        {([["light", light], ["dark", dark ?? light]] as const).map(([mode, shade]) => (
          <div key={mode} className={`as-sample ${mode}`}>
            <span className="as-pill" style={{ background: cssShade(shade) }} />
            <strong style={{ color: cssShade(shade) }}>Aa</strong>
            <em>{t(mode === "light" ? "as.light" : "as.dark")}</em>
          </div>
        ))}
      </div>
      <ShadeRow label={dark ? t("as.light") : t("as.color")} shade={light} onChange={(c) => save(c, dark)} />
      {dark && <ShadeRow label={t("as.dark")} shade={dark} onChange={(c) => save(light, c)} />}
      <div className="as-option">
        <span>{t("as.ownDark")}</span>
        <Switch on={!!dark} onChange={(on) => save(light, on ? light : null)} />
      </div>
      <CodeLine code={`Color("${color.name}")`} />
    </>
  );
}

function Well({ scale, path, stamp, onPick, onClear }: { scale: number; path?: string; stamp: number; onPick: () => void; onClear: () => void }) {
  const url = usePicture(path, stamp);
  const [size, setSize] = useState("");
  return (
    <div className="as-slot">
      <button className={`as-picture${url ? "" : " empty"}`} title={t("as.pick")} onClick={onPick}>
        {url ? <img src={url} alt="" draggable={false} onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)} /> : <Plus size={18} />}
      </button>
      <span className="as-slot-foot">
        <strong>{scale}x</strong>
        <em>{url ? size : t("as.none")}</em>
        {path && (
          <button className="icon-btn" title={t("as.clear")} onClick={onClear}>
            <X size={12} />
          </button>
        )}
      </span>
    </div>
  );
}

function ImageDetail({ root, image, stamp, onRename, onDelete }: { root: string; image: AssetImage; stamp: number; onRename: (name: string) => Promise<void>; onDelete: () => void }) {
  const [busy, setBusy] = useState(false);
  const save = async (template: boolean, make: () => Promise<NewPicture[]> | NewPicture[]) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.assetImage(root, image.path, template, await make(), false);
      assetsChanged();
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const choose = () => pickFile(t("as.pick"), PICTURES, t("ps.icon.images"));
  const pick = async (scale: number) => {
    const path = await choose();
    if (path) await save(image.template, async () => [await oneScale(await api.readImageDataUrl(path), scale)]);
  };
  const pickAll = async () => {
    const path = await choose();
    if (path) await save(image.template, async () => everyScale(await api.readImageDataUrl(path)));
  };
  const odd = image.pictures.find((p) => isVector(p.path));
  const convertible = odd && extname(odd.path) !== "pdf" && extname(odd.path) !== "heic";
  return (
    <>
      <div className="as-head">
        <Name value={basename(image.path).replace(/\.imageset$/i, "")} onRename={onRename} />
        <button className="btn small ghost danger" onClick={onDelete}>
          <Trash2 size={13} /> {t("as.delete")}
        </button>
      </div>
      {odd && (
        <div className="as-warning">
          <TriangleAlert size={15} />
          <span>{t("as.vector", { kind: extname(odd.path).toUpperCase() })}</span>
          {convertible && (
            <button className="btn small" disabled={busy} onClick={() => void save(image.template, async () => everyScale(await api.readImageDataUrl(odd.path)))}>
              {t("as.convert")}
            </button>
          )}
        </div>
      )}
      <div className="as-slots">
        {[1, 2, 3].map((scale) => (
          <Well key={scale} scale={scale} path={image.pictures.find((p) => p.scale === scale)?.path} stamp={stamp} onPick={() => void pick(scale)} onClear={() => void save(image.template, () => [{ scale, data: null }])} />
        ))}
      </div>
      <div className="as-option">
        <span>
          {t("as.fill")}
          <em>{t("as.fillHint")}</em>
        </span>
        <button className="btn small" disabled={busy} onClick={() => void pickAll()}>
          {t("common.choose")}
        </button>
      </div>
      <div className="as-option">
        <span>
          {t("as.template")}
          <em>{t("as.templateHint")}</em>
        </span>
        <Switch on={image.template} disabled={busy} onChange={(on) => void save(on, () => [])} />
      </div>
      <CodeLine code={`Image("${image.name}")`} />
    </>
  );
}

export function AssetView({ path }: { path: string }) {
  const project = useStore((s) => s.project);
  const stamp = useStore((s) => s.assetsTick);
  const disk = useStore((s) => s.fsTick);
  const [catalogs, setCatalogs] = useState<AssetCatalog[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const menu = useMenu();
  const root = project?.root ?? "";

  useEffect(() => {
    let live = true;
    void api.assetCatalogs(root).then(
      (found) => live && setCatalogs(found),
      (e) => live && (fail(e), setCatalogs([])),
    );
    return () => {
      live = false;
    };
  }, [root, stamp, disk]);

  const catalog = catalogs?.find((c) => samePath(c.path, path)) ?? null;
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  const color = catalog?.colors.find((c) => chosen && samePath(c.path, chosen));
  const image = catalog?.images.find((i) => chosen && samePath(i.path, chosen));

  useEffect(() => {
    if (catalog && !color && !image) setChosen(catalog.colors[0]?.path ?? catalog.images[0]?.path ?? null);
  }, [catalog, color, image]);

  const addFiles = useCallback(
    async (paths: string[]) => {
      if (!catalogRef.current) return;
      try {
        const made = await addPictures(root, catalogRef.current, paths);
        if (!made.length) return;
        setChosen(made[0]);
        assetsChanged();
        useStore.getState().toast("success", tn("as.added", made.length));
      } catch (e) {
        fail(e);
      }
    },
    [root],
  );

  useEffect(() => {
    if (!isTauri) return;
    let live = true;
    let stop: (() => void) | undefined;
    void import("@tauri-apps/api/webview").then(async ({ getCurrentWebview }) => {
      const off = await getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type === "leave" || useStore.getState().sheet) return setDropping(false);
        const { x, y } = e.payload.position;
        const box = host.current?.getBoundingClientRect();
        const k = window.devicePixelRatio;
        const over = !!box && x / k >= box.left && x / k <= box.right && y / k >= box.top && y / k <= box.bottom;
        setDropping(over && e.payload.type !== "drop");
        if (over && e.payload.type === "drop") void addFiles(e.payload.paths);
      });
      if (live) stop = off;
      else off();
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [addFiles]);

  if (!project || !catalogs) return <div className="as-view" ref={host} />;
  if (!catalog)
    return (
      <div className="as-view" ref={host}>
        <div className="as-empty">{t("as.gone")}</div>
      </div>
    );

  const newColor = async () => {
    const name = freeName("NewColor", catalog.colors.map((c) => c.name));
    const set = `${catalog.path}\\${name}.colorset`;
    try {
      await api.assetColor(root, set, [0.04, 0.52, 1, 1], null, true);
      setChosen(set);
      assetsChanged();
    } catch (e) {
      fail(e);
    }
  };
  const newImage = async () => {
    const file = await pickFile(t("as.pick"), PICTURES, t("ps.icon.images"));
    if (file) await addFiles([file]);
  };
  const rename = (from: string, kind: string) => async (name: string) => {
    const to = `${dirname(from)}\\${name}.${kind}`;
    if (/[<>:"/\\|?*%]/.test(name) || name.startsWith(".")) throw t("err.assetName");
    await api.renamePath(from, to);
    setChosen(to);
    assetsChanged();
  };
  const remove = (target: string, name: string) => async () => {
    if (!(await confirmAsk(t("as.deleteAsk", { name }), t("as.delete")))) return;
    try {
      await api.deletePath(target);
      setChosen(null);
      assetsChanged();
    } catch (e) {
      fail(e);
    }
  };
  const row = (target: string, name: string, art: React.ReactNode) => (
    <button key={target} className={`as-row${chosen && samePath(chosen, target) ? " on" : ""}`} onClick={() => setChosen(target)}>
      {art}
      <span className="ellipsis">{name}</span>
    </button>
  );

  return (
    <div className={`as-view${dropping ? " dropping" : ""}`} ref={host}>
      <aside className="as-list">
        <div className="as-tools">
          {catalogs.length > 1 ? (
            <Select value={catalog.path} options={catalogs.map((c) => ({ value: c.path, label: `${basename(dirname(c.path))} / ${c.name.replace(/\.xcassets$/i, "")}` }))} onChange={(p) => void useStore.getState().openFile(p)} />
          ) : (
            <strong>{catalog.name.replace(/\.xcassets$/i, "")}</strong>
          )}
          <button
            className="icon-btn"
            title={t("as.add")}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              menu.toggle({
                x: r.left,
                y: r.bottom + 4,
                entries: [
                  { type: "item", label: t("as.newColor"), icon: <Palette size={14} />, onSelect: () => void newColor() },
                  { type: "item", label: t("as.newImage"), icon: <ImagePlus size={14} />, onSelect: () => void newImage() },
                ],
              });
            }}
          >
            <Plus size={15} />
          </button>
        </div>
        <div className="as-rows">
          {project.kind === "iosApp" && (
            <button className="as-row" onClick={() => useStore.getState().openSheet("icon")}>
              <span className="as-thumb">
                <AppWindow size={14} />
              </span>
              {t("cmd.appIcon")}
            </button>
          )}
          {catalog.colors.length > 0 && <h4>{t("as.colors")}</h4>}
          {catalog.colors.map((c) => row(c.path, c.name, <Swatch color={c} />))}
          {catalog.images.length > 0 && <h4>{t("as.images")}</h4>}
          {catalog.images.map((i) => row(i.path, i.name, <Thumb image={i} stamp={stamp} />))}
        </div>
      </aside>
      <section className="as-detail">
        {color ? (
          <ColorDetail key={color.path} root={root} color={color} onRename={rename(color.path, "colorset")} onDelete={() => void remove(color.path, color.name)()} />
        ) : image ? (
          <ImageDetail key={image.path} root={root} image={image} stamp={stamp} onRename={rename(image.path, "imageset")} onDelete={() => void remove(image.path, image.name)()} />
        ) : (
          <div className="as-empty">
            <Palette size={26} strokeWidth={1.5} />
            <strong>{t("as.empty")}</strong>
            <p>{t("as.emptyHint")}</p>
            <span>
              <button className="btn small" onClick={() => void newColor()}>
                {t("as.newColor")}
              </button>
              <button className="btn small" onClick={() => void newImage()}>
                {t("as.newImage")}
              </button>
            </span>
          </div>
        )}
      </section>
      {menu.node}
    </div>
  );
}
