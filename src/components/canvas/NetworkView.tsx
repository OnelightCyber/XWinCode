import { useMemo, useState } from "react";
import { Copy, RotateCcw, Trash2 } from "lucide-react";
import { t, type TKey } from "../../i18n";
import { useNetwork, type NetworkCall, type NetworkMode } from "../../lib/network";
import { useStore } from "../../lib/store";
import { Seg, Select } from "../Controls";

const MODES: NetworkMode[] = ["normal", "slow", "offline", "timeout", "error"];
const MAX_TEXT = 60_000;

function sizeText(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function timeText(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function nameOf(url: string): { name: string; host: string } {
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop();
    return { name: decodeURIComponent(last ?? "/") + u.search, host: u.host };
  } catch {
    return { name: url, host: "" };
  }
}

function textOf(base64: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

const typeOf = (call: NetworkCall) => Object.entries(call.headers).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";

function Headers({ title, list }: { title: string; list: Record<string, string> }) {
  const rows = Object.entries(list);
  if (!rows.length) return null;
  return (
    <div className="net-headers">
      <h4>{title}</h4>
      {rows.map(([k, v]) => (
        <div key={k}>
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
}

function Detail({ call }: { call: NetworkCall }) {
  const [part, setPart] = useState<"reply" | "headers" | "request">("reply");
  const type = typeOf(call);
  const image = /^image\//i.test(type) && !!call.body;
  const reply = useMemo(() => (image || !call.body ? null : textOf(call.body)), [call.body, image]);
  const shown = useMemo(() => (reply === null ? null : pretty(reply)), [reply]);
  const sent = useMemo(() => (call.payload ? textOf(call.payload) : null), [call.payload]);
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => useStore.getState().toast("success", t("net.copied")));
  return (
    <div className="net-detail">
      <div className="net-bar">
        <Seg
          value={part}
          options={[
            { value: "reply", label: t("net.reply") },
            { value: "headers", label: t("net.headers") },
            { value: "request", label: t("net.request") },
          ]}
          onChange={setPart}
        />
        <span className="grow" />
        {part === "reply" && shown && (
          <button className="icon-btn" title={t("net.copy")} onClick={() => copy(shown)}>
            <Copy size={13} />
          </button>
        )}
      </div>
      <div className="net-body">
        {part === "reply" &&
          (call.error ? (
            <p className="net-error">URLError.{call.error}</p>
          ) : call.ms === null ? (
            <p className="faint">{t("net.waiting")}</p>
          ) : image ? (
            <img src={`data:${type.split(";")[0]};base64,${call.body}`} alt="" />
          ) : shown ? (
            <pre>{shown.length > MAX_TEXT ? `${shown.slice(0, MAX_TEXT)}\n…` : shown}</pre>
          ) : (
            <p className="faint">{call.size ? t("net.binary", { size: sizeText(call.size) }) : t("net.empty")}</p>
          ))}
        {part === "headers" && (Object.keys(call.headers).length ? <Headers title={t("net.replyHeaders")} list={call.headers} /> : <p className="faint">{t("net.empty")}</p>)}
        {part === "request" && (
          <>
            <p className="net-url">
              <strong>{call.method}</strong> {call.url}
            </p>
            <Headers title={t("net.headers")} list={call.sent} />
            {call.payload && <pre>{sent === null ? t("net.binary", { size: sizeText(Math.floor((call.payload.length * 3) / 4)) }) : pretty(sent)}</pre>}
          </>
        )}
      </div>
    </div>
  );
}

export function NetworkView({ onReload }: { onReload: () => void }) {
  const calls = useNetwork((s) => s.calls);
  const mode = useNetwork((s) => s.mode);
  const [picked, setPicked] = useState<number | null>(null);
  const call = calls.find((c) => c.id === picked) ?? null;
  return (
    <div className="net">
      <div className="net-tools">
        <span className="faint">{t("net.simulate")}</span>
        <Select
          width={170}
          value={mode}
          options={MODES.map((m) => ({ value: m, label: t(`net.mode.${m}` as TKey) }))}
          onChange={(m) => {
            useNetwork.getState().setMode(m);
            onReload();
          }}
        />
        <span className="grow" />
        <button className="icon-btn" title={t("net.reload")} onClick={onReload}>
          <RotateCcw size={13} />
        </button>
        <button className="icon-btn" title={t("net.clear")} disabled={!calls.length} onClick={() => useNetwork.getState().clear()}>
          <Trash2 size={13} />
        </button>
      </div>
      {calls.length === 0 ? (
        <div className="dock-empty">{t("net.none")}</div>
      ) : (
        <div className="net-panes">
          <div className="net-list">
            {[...calls].reverse().map((c) => {
              const { name, host } = nameOf(c.url);
              const bad = !!c.error || (c.status ?? 0) >= 400;
              return (
                <button key={c.id} className={`net-row${c.id === picked ? " on" : ""}`} title={c.url} onClick={() => setPicked(c.id === picked ? null : c.id)}>
                  <span className={`net-status${bad ? " bad" : c.ms === null ? " wait" : ""}`}>{c.error ? "!" : (c.status ?? "···")}</span>
                  <span className="net-name">
                    <span>{name}</span>
                    <em>{host}</em>
                  </span>
                  <span className="net-info">
                    {c.method !== "GET" && <b>{c.method}</b>}
                    {c.ms !== null && timeText(c.ms)}
                    {c.size > 0 && ` · ${sizeText(c.size)}`}
                  </span>
                </button>
              );
            })}
          </div>
          {call && <Detail key={call.id} call={call} />}
        </div>
      )}
    </div>
  );
}
