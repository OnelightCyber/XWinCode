import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { t } from "../../i18n";
import { motionOff } from "./PreviewMotion";
import type { WebInput } from "../../lib/ipc";
import { cssColor } from "../../lib/preview/colors";
import { SfIcon } from "./PreviewSymbol";
import type { Mod, PreviewEvent, ViewNode } from "../../lib/preview/types";
import { useBox } from "./PreviewExtras";
import { useDrag, type Draw } from "./PreviewLayers";
import { addPhotos, photoLibrary, type Photo } from "./photos";

export interface NativeApi {
  tile(z: number, x: number, y: number): Promise<string | null>;
  media(url: string): Promise<string | null>;
  web: {
    open(request: { url: string | null; html: string | null; width: number; height: number; dark: boolean }, onFrame: (data: string) => void): Promise<{ id: number; close: () => void }>;
    load(id: number, url: string | null, html: string | null): Promise<void>;
    size(id: number, width: number, height: number): Promise<void>;
    input(id: number, value: WebInput): Promise<void>;
  };
}

interface NativeEnv {
  dark: boolean;
  tint: string;
  dispatch: (ev: PreviewEvent) => void;
  native?: NativeApi;
}

interface Props {
  node: ViewNode;
  env: NativeEnv;
  draw: Draw;
  edge?: number;
}

const lastMod = <K extends Mod["m"]>(n: ViewNode, kind: K) => n.mods?.filter((m): m is Extract<Mod, { m: K }> => m.m === kind).pop();

function Glyph({ name, size = "1em" }: { name: string; size?: string | number }) {
  return <SfIcon name={name} size={size === "1em" ? 1 : typeof size === "number" ? `${size}px` : size} style={{ display: "block" }} />;
}

interface Region {
  lat: number;
  lon: number;
  dLat: number;
  dLon: number;
}

interface Camera {
  lat: number;
  lon: number;
  zoom: number;
}

const RAD = Math.PI / 180;
const TILE = 256;
const MIN_ZOOM = 1.2;
const MAX_ZOOM = 19;
const yOf = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * RAD) / 2)) / (2 * Math.PI);
const latOf = (y: number) => (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) / RAD;
const xOf = (lon: number) => lon / 360 + 0.5;
const lonOf = (x: number) => (x - 0.5) * 360;
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

function cameraFor(r: Region, w: number, h: number): Camera {
  const tall = Math.abs(yOf(r.lat - r.dLat / 2) - yOf(r.lat + r.dLat / 2)) || 1e-6;
  return { lat: r.lat, lon: r.lon, zoom: clampZoom(Math.min(Math.log2(w / (TILE * (r.dLon / 360))), Math.log2(h / (TILE * tall)))) };
}

function regionFor(c: Camera, w: number, h: number): Region {
  const world = TILE * 2 ** c.zoom;
  const y = yOf(c.lat);
  return { lat: c.lat, lon: c.lon, dLat: latOf(y - h / world / 2) - latOf(y + h / world / 2), dLon: (w / world) * 360 };
}

function Tile({ native, z, x, y, size, left, top }: { native?: NativeApi; z: number; x: number; y: number; size: number; left: number; top: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void native?.tile(z, x, y).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [native, z, x, y]);
  return url ? <img className="pv-map-tile" src={url} alt="" draggable={false} style={{ width: size + 0.5, height: size + 0.5, transform: `translate(${left}px, ${top}px)` }} /> : null;
}


export function MapView({ node, env, draw, edge: sides = 0 }: Props) {
  const region = node.props.region as Region | null | undefined;
  const [ref, box] = useBox();
  const [camera, setCamera] = useState<Camera | null>(null);
  const cameraRef = useRef<Camera | null>(null);
  cameraRef.current = camera;
  const start = useRef<Camera | null>(null);
  const flight = useRef(0);
  const reported = useRef("");
  const report = useRef(0);
  const byUser = useRef(false);
  const dispatch = useRef(env.dispatch);
  dispatch.current = env.dispatch;
  const event = node.event;
  const wanted = region ? [region.lat, region.lon, region.dLat, region.dLon].map((n) => n.toFixed(5)).join() : "";

  const move = useCallback((next: Camera) => {
    cancelAnimationFrame(flight.current);
    byUser.current = true;
    setCamera({ lat: Math.max(-84, Math.min(84, next.lat)), lon: lonOf((((xOf(next.lon) % 1) + 1) % 1)), zoom: clampZoom(next.zoom) });
  }, []);

  useEffect(() => {
    if (!box.w || !box.h || wanted === reported.current) return;
    const to = region ? cameraFor(region, box.w, box.h) : { lat: 25, lon: 8, zoom: MIN_ZOOM };
    const from = cameraRef.current;
    reported.current = wanted;
    byUser.current = false;
    cancelAnimationFrame(flight.current);
    if (!from || motionOff()) return setCamera(to);
    const began = performance.now();
    const far = Math.max(0, Math.min(3, Math.log2(Math.hypot(xOf(to.lon) - xOf(from.lon), yOf(to.lat) - yOf(from.lat)) * 2 ** Math.min(from.zoom, to.zoom) * 0.6 + 1)));
    const step = () => {
      const k = Math.min(1, (performance.now() - began) / 700);
      const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      setCamera({ lat: latOf(yOf(from.lat) + (yOf(to.lat) - yOf(from.lat)) * e), lon: from.lon + (to.lon - from.lon) * e, zoom: clampZoom(from.zoom + (to.zoom - from.zoom) * e - far * Math.sin(Math.PI * k)) });
      if (k < 1) flight.current = requestAnimationFrame(step);
    };
    flight.current = requestAnimationFrame(step);
  }, [wanted, box.w, box.h]);

  useEffect(() => () => cancelAnimationFrame(flight.current), []);

  useEffect(() => {
    if (!camera || !event || !box.w) return;
    window.clearTimeout(report.current);
    report.current = window.setTimeout(() => {
      const now = regionFor(camera, box.w, box.h);
      if (byUser.current) reported.current = [now.lat, now.lon, now.dLat, now.dLon].map((n) => n.toFixed(5)).join();
      dispatch.current({ id: event, kind: "set", value: { ...now, width: box.w, height: box.h, user: byUser.current } });
    }, 180);
    return () => window.clearTimeout(report.current);
  }, [camera, event, box.w, box.h]);

  const live = node.props.interactive !== false;
  const drag = useDrag(
    (dx, dy) => {
      const c = start.current;
      if (!c) return;
      const world = TILE * 2 ** c.zoom;
      move({ lat: latOf(yOf(c.lat) - dy / world), lon: lonOf(xOf(c.lon) - dx / world), zoom: c.zoom });
    },
    (_dx, _dy, vx, vy) => {
      start.current = null;
      if (Math.hypot(vx, vy) < 80 || motionOff()) return;
      const c = cameraRef.current;
      if (!c) return;
      const world = TILE * 2 ** c.zoom;
      const began = performance.now();
      const glide = () => {
        const k = Math.min(1, (performance.now() - began) / 600);
        const d = 0.18 * (1 - (1 - k) ** 3);
        setCamera({ lat: Math.max(-84, Math.min(84, latOf(yOf(c.lat) - (vy * d) / world))), lon: lonOf(xOf(c.lon) - (vx * d) / world), zoom: c.zoom });
        if (k < 1) flight.current = requestAnimationFrame(glide);
      };
      flight.current = requestAnimationFrame(glide);
    },
  );

  const zoomAt = useCallback(
    (clientX: number, clientY: number, by: number) => {
      const el = ref.current;
      const c = cameraRef.current;
      if (!el || !c) return;
      const r = el.getBoundingClientRect();
      const k = r.width / Math.max(1, el.offsetWidth);
      const dx = (clientX - r.left) / k - el.offsetWidth / 2;
      const dy = (clientY - r.top) / k - el.offsetHeight / 2;
      const zoom = clampZoom(c.zoom + by);
      const a = TILE * 2 ** c.zoom;
      const b = TILE * 2 ** zoom;
      move({ lat: latOf(yOf(c.lat) + dy / a - dy / b), lon: lonOf(xOf(c.lon) + dx / a - dx / b), zoom });
    },
    [move, ref],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || !live) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      zoomAt(e.clientX, e.clientY, -e.deltaY / 260);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [live, zoomAt, ref]);

  const world = camera ? TILE * 2 ** camera.zoom : 1;
  const place = (lat: number, lon: number): [number, number] => {
    if (!camera) return [0, 0];
    let dx = xOf(lon) - xOf(camera.lon);
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;
    return [box.w / 2 + dx * world, box.h / 2 + (yOf(lat) - yOf(camera.lat)) * world];
  };

  const tiles: ReactNode[] = [];
  if (camera && box.w) {
    const z = Math.max(1, Math.min(19, Math.round(camera.zoom)));
    const count = 2 ** z;
    const size = world / count;
    const cx = xOf(camera.lon) * world;
    const cy = yOf(camera.lat) * world;
    for (let y = Math.max(0, Math.floor((cy - box.h / 2) / size)); y <= Math.min(count - 1, Math.floor((cy + box.h / 2) / size)); y++)
      for (let x = Math.floor((cx - box.w / 2) / size); x <= Math.floor((cx + box.w / 2) / size); x++)
        tiles.push(<Tile key={`${z}/${x}/${y}`} native={env.native} z={z} x={((x % count) + count) % count} y={y} size={size} left={x * size - cx + box.w / 2} top={y * size - cy + box.h / 2} />);
  }

  const items = node.children ?? [];
  const ink = (n: ViewNode, fallback: string) => cssColor((lastMod(n, "stroke") ?? lastMod(n, "foreground") ?? lastMod(n, "tint"))?.color, env.dark) ?? fallback;
  const wash = (n: ViewNode) => cssColor(lastMod(n, "foreground")?.color ?? { name: "blue", opacity: 0.25 }, env.dark);

  return (
    <div
      ref={ref}
      className={`pv-map${env.dark ? " dark" : ""}${sides & 1 ? " over-top" : ""}${sides & 2 ? " over-bottom" : ""}`}
      onPointerDown={(e) => {
        if (!live) return;
        e.stopPropagation();
        cancelAnimationFrame(flight.current);
        start.current = cameraRef.current;
        drag(e);
      }}
      onDoubleClick={(e) => live && zoomAt(e.clientX, e.clientY, 1)}
    >
      <div className="pv-map-tiles">{tiles}</div>
      {camera && (
        <svg className="pv-map-shapes" width={box.w} height={box.h}>
          {items.map((n) => {
            const p = n.props;
            if (p.kind === "circle") {
              const [x, y] = place(Number(p.lat), Number(p.lon));
              const r = (Number(p.radius) / (40075016.7 * Math.cos(Number(p.lat) * RAD))) * world;
              const edge = lastMod(n, "stroke");
              return <circle key={n.id} cx={x} cy={y} r={r} fill={wash(n)} stroke={edge ? ink(n, env.tint) : "none"} strokeWidth={edge?.width ?? 0} />;
            }
            if (p.kind !== "line" && p.kind !== "polygon") return null;
            const points = (p.points as [number, number][]).map(([a, b]) => place(a, b).map((v) => v.toFixed(1)).join()).join(" ");
            const edge = lastMod(n, "stroke");
            if (p.kind === "polygon") return <polygon key={n.id} points={points} fill={wash(n)} stroke={edge ? ink(n, env.tint) : "none"} strokeWidth={edge?.width ?? 0} strokeLinejoin="round" />;
            return <polyline key={n.id} points={points} fill="none" stroke={ink(n, env.tint)} strokeWidth={edge?.width ?? 4} strokeDasharray={edge?.dash?.join(" ")} strokeLinecap="round" strokeLinejoin="round" />;
          })}
        </svg>
      )}
      {camera &&
        items.map((n) => {
          const p = n.props;
          if (p.kind === "circle" || p.kind === "line" || p.kind === "polygon") return null;
          const [x, y] = place(Number(p.lat), Number(p.lon));
          if (x < -160 || y < -160 || x > box.w + 160 || y > box.h + 160) return null;
          const style = { transform: `translate(${x}px, ${y}px)`, "--pin": cssColor(lastMod(n, "tint")?.color ?? { name: "red" }, env.dark) } as CSSProperties;
          if (p.kind === "user")
            return (
              <div key={n.id} className="pv-map-item" style={style}>
                <i className="pv-map-user" />
              </div>
            );
          const title = p.title ? <span className="pv-map-title">{String(p.title)}</span> : null;
          if (p.kind === "view")
            return (
              <div key={n.id} className="pv-map-item" style={style}>
                <div className={`pv-map-note ${String(p.anchor)}`}>
                  {draw(n.children ?? [], "y")}
                  {title}
                </div>
              </div>
            );
          return (
            <div key={n.id} className="pv-map-item" style={style}>
              <button
                className={`pv-map-pin${p.selected ? " on" : ""}`}
                onClick={(e) => {
                  if (!n.event) return;
                  e.stopPropagation();
                  env.dispatch({ id: n.event, kind: "tap" });
                }}
              >
                <span className="pv-map-balloon">
                  <svg viewBox="0 0 34 41" width="34" height="41">
                    <path d="M17 41 L11.6 32.6 A16.6 16.6 0 1 1 22.4 32.6 Z" />
                  </svg>
                  <b>{p.monogram ? String(p.monogram) : <Glyph name={String(p.system ?? "mappin")} size={17} />}</b>
                </span>
                {title}
              </button>
            </div>
          );
        })}
      <span className="pv-map-credit">© OpenStreetMap</span>
    </div>
  );
}

const clock = (s: number) => {
  const n = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};

export function VideoView({ node, env, draw }: Props) {
  const p = node.props;
  const address = String(p.url ?? "");
  const video = useRef<HTMLVideoElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [shown, setShown] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const hide = useRef(0);
  const native = env.native;
  const send = (value: { playing?: boolean; position?: number }) => node.event && env.dispatch({ id: node.event, kind: "set", value });

  useEffect(() => {
    let live = true;
    setSrc(null);
    setBroken(false);
    setTime(0);
    setLength(0);
    if (!address) return;
    void Promise.resolve(native?.media(address) ?? null).then((u) => {
      if (!live) return;
      if (u) setSrc(u);
      else setBroken(true);
    });
    return () => {
      live = false;
    };
  }, [address, native]);

  useEffect(() => {
    const el = video.current;
    if (!el || !src) return;
    if (!p.playing) return el.pause();
    el.play().catch((e: DOMException) => {
      if (e.name !== "NotAllowedError") return;
      el.muted = true;
      void el.play().catch(() => undefined);
    });
  }, [p.playing, src]);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.muted = !!p.muted;
    el.volume = Math.max(0, Math.min(1, Number(p.volume ?? 1)));
  }, [p.muted, p.volume, src]);

  useEffect(() => {
    if (video.current && Number(p.jumps) > 0) video.current.currentTime = Number(p.position ?? 0);
  }, [p.jumps]);

  const reveal = useCallback(() => {
    setShown(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setShown(false), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(hide.current), []);

  const seek = (to: number) => {
    if (!video.current) return;
    video.current.currentTime = Math.max(0, Math.min(length || 0, to));
    setTime(video.current.currentTime);
    reveal();
  };
  const last = useRef(0);
  const visible = shown || !p.playing;
  return (
    <div className="pv-video" onClick={(e) => (e.stopPropagation(), visible && p.playing ? setShown(false) : reveal())}>
      {src && (
        <video
          ref={video}
          src={src}
          loop={!!p.loops}
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
          onTimeUpdate={(e) => {
            const now = e.currentTarget.currentTime;
            setTime(now);
            if (p.watched && Math.abs(now - last.current) >= 0.2) {
              last.current = now;
              send({ position: now });
            }
          }}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => setBuffering(false)}
          onCanPlay={() => setBuffering(false)}
          onEnded={() => send({ playing: false })}
          onError={() => setBroken(true)}
        />
      )}
      {node.children?.length ? <div className="pv-video-over">{draw(node.children, "z")}</div> : null}
      {broken ? (
        <span className="pv-video-off">
          <Glyph name="play.slash" size={40} />
        </span>
      ) : p.controls ? (
        <div className={`pv-video-ui${visible ? " on" : ""}`} onClick={(e) => visible && e.target !== e.currentTarget && e.stopPropagation()}>
          <div className="pv-video-mid">
            <button onClick={() => seek(time - 10)}>
              <Glyph name="gobackward.10" size={24} />
            </button>
            <button className="big" onClick={() => (send({ playing: !p.playing }), reveal())}>
              {buffering && p.playing ? <i className="pv-video-wait" /> : <Glyph name={p.playing ? "pause.fill" : "play.fill"} size={34} />}
            </button>
            <button onClick={() => seek(time + 10)}>
              <Glyph name="goforward.10" size={24} />
            </button>
          </div>
          <div className="pv-video-bar">
            <span>{clock(time)}</span>
            <input type="range" min={0} max={length || 1} step={0.05} value={time} style={{ "--at": `${length ? (time / length) * 100 : 0}%` } as CSSProperties} onChange={(e) => seek(Number(e.target.value))} />
            <span>-{clock(length - time)}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function TableView({ node, env, draw }: Props) {
  const heads = node.label ?? [];
  const compact = !!node.props.compact;
  const template = heads
    .map((h) => {
      const { width, min, max } = h.props as { width?: number; min?: number; max?: number };
      return width ? `${width}px` : `minmax(${min ?? 60}px, ${max ? `${max}px` : "1fr"})`;
    })
    .join(" ");
  return (
    <div className={`pv-table${compact ? " compact" : ""}`} style={{ background: cssColor({ name: "systemBackground" }, env.dark), "--line": cssColor({ name: "separator" }, env.dark), "--pick": cssColor({ name: "systemFill" }, env.dark), "--dim": cssColor({ name: "secondary" }, env.dark) } as CSSProperties}>
      {!compact && (
        <div className="pv-table-head" style={{ gridTemplateColumns: template }}>
          {heads.map((h) => (
            <button key={h.id} className={h.props.sorted ? "on" : ""} disabled={!h.event} onClick={() => h.event && env.dispatch({ id: h.event, kind: "tap" })}>
              <span>{String(h.props.title ?? "")}</span>
              {h.props.sorted ? <Glyph name={h.props.sorted === "up" ? "chevron.up" : "chevron.down"} size={12} /> : null}
            </button>
          ))}
        </div>
      )}
      <div className="pv-table-rows">
        {(node.children ?? []).map((row) => (
          <div key={row.id} className={`pv-table-row${row.props.on ? " on" : ""}`} style={{ gridTemplateColumns: compact ? "1fr" : template, cursor: row.event ? "pointer" : undefined }} onClick={() => row.event && env.dispatch({ id: row.event, kind: "tap" })}>
            {(row.children ?? []).map((cell) => (
              <div key={cell.id} className="pv-table-cell">
                {draw(cell.children ?? [], "x")}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PhotoGrid({ node, env }: Props) {
  const many = !!node.props.many;
  const limit = Number(node.props.limit ?? 0) || Infinity;
  const [photos, setPhotos] = useState<Photo[]>(photoLibrary);
  const [picked, setPicked] = useState<string[]>([]);
  const input = useRef<HTMLInputElement | null>(null);
  const choose = (list: string[]) => node.event && env.dispatch({ id: node.event, kind: "set", value: list });
  const press = (src: string) => {
    if (!many) return choose([src]);
    setPicked((old) => (old.includes(src) ? old.filter((s) => s !== src) : old.length < limit ? [...old, src] : old));
  };
  const add = async (files: FileList | null) => {
    const added = await addPhotos([...(files ?? [])]);
    setPhotos(photoLibrary());
    if (!many && added.length === 1) choose(added);
  };
  const order = useMemo(() => new Map(picked.map((s, i) => [s, i + 1])), [picked]);
  return (
    <div className="pv-photos" style={{ color: cssColor({ name: "label" }, env.dark), "--tint": env.tint } as CSSProperties}>
      <div className="pv-photos-top">
        <button className="pv-photos-pc" onClick={() => input.current?.click()}>
          {t("canvas.photoFromPc")}
        </button>
        <b>Photos</b>
        <button className="pv-photos-add" disabled={!many || !picked.length} style={{ visibility: many ? undefined : "hidden" }} onClick={() => choose(picked)}>
          Add
        </button>
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => void add(e.target.files)} />
      <div className="pv-photos-grid">
        {photos.map((photo) => (
          <button key={photo.src} className={order.has(photo.src) ? "on" : ""} aria-label={photo.src} onClick={() => press(photo.src)}>
            <img src={photo.url} alt="" draggable={false} />
            {order.has(photo.src) && <i>{order.get(photo.src)}</i>}
          </button>
        ))}
      </div>
    </div>
  );
}

const VK: Record<string, number> = { Backspace: 8, Tab: 9, Enter: 13, Escape: 27, " ": 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 };

export function WebPageView({ node, env }: Props) {
  const url = node.props.url ? String(node.props.url) : null;
  const html = typeof node.props.html === "string" ? node.props.html : null;
  const [ref, box] = useBox();
  const [frame, setFrame] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const page = useRef<{ id: number; url: string | null; html: string | null } | null>(null);
  const native = env.native;
  const { dark } = env;
  const sized = box.w > 0 && box.h > 0;
  const wanted = useRef({ url, html, w: box.w, h: box.h });
  wanted.current = { url, html, w: box.w, h: box.h };
  const blank = !url && html === null;

  useEffect(() => {
    if (!sized || !native || blank) return;
    let live = true;
    let stop: () => void = () => undefined;
    setFailed(false);
    const { url: address, html: body, w, h } = wanted.current;
    native.web.open({ url: address, html: body, width: w, height: h, dark }, (data) => live && setFrame(data)).then(
      (opened) => {
        if (!live) return opened.close();
        stop = opened.close;
        page.current = { id: opened.id, url: address, html: body };
        const now = wanted.current;
        if (now.url !== address || now.html !== body) void native.web.load(opened.id, now.url, now.html);
        if (now.w !== w || now.h !== h) void native.web.size(opened.id, now.w, now.h);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      page.current = null;
      stop();
    };
  }, [sized, native, dark, blank]);

  useEffect(() => {
    const at = page.current;
    if (!at || !native || (at.url === url && at.html === html)) return;
    page.current = { id: at.id, url, html };
    void native.web.load(at.id, url, html);
  }, [url, html, native]);

  useEffect(() => {
    const at = page.current;
    if (!at || !native || !sized) return;
    const timer = window.setTimeout(() => void native.web.size(at.id, box.w, box.h), 120);
    return () => window.clearTimeout(timer);
  }, [box.w, box.h, native, sized]);

  const at = (e: { clientX: number; clientY: number }) => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const k = r.width / Math.max(1, el.offsetWidth) || 1;
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };
  const input = (value: WebInput) => page.current && void native?.web.input(page.current.id, value);
  const from = useRef({ x: 0, y: 0, dx: 0, dy: 0 });
  const drag = useDrag(
    (dx, dy) => {
      const f = from.current;
      input({ kind: "scroll", x: f.x, y: f.y, dx: f.dx - dx, dy: f.dy - dy });
      f.dx = dx;
      f.dy = dy;
    },
    () => undefined,
  );
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      input({ kind: "scroll", ...at(e), dx: e.deltaX, dy: e.deltaY });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });

  return (
    <div
      ref={ref}
      className="pv-web"
      tabIndex={0}
      onPointerDown={(e) => {
        e.stopPropagation();
        from.current = { ...at(e), dx: 0, dy: 0 };
        drag(e);
      }}
      onClick={(e) => {
        e.stopPropagation();
        input({ kind: "tap", ...at(e) });
      }}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const printable = e.key.length === 1;
        if (!printable && !VK[e.key]) return;
        e.preventDefault();
        e.stopPropagation();
        input({ kind: "key", key: e.key, code: e.code, vk: VK[e.key] ?? e.keyCode, text: printable ? e.key : e.key === "Enter" ? "\r" : null });
      }}
    >
      {frame && !blank ? <img src={`data:image/jpeg;base64,${frame}`} alt="" draggable={false} /> : failed ? <Glyph name="wifi.slash" size={30} /> : blank ? null : <i className="pv-video-wait" />}
    </div>
  );
}
