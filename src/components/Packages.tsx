import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Copy, ExternalLink, FolderOpen, Package as PackageIcon, Plus, RefreshCw, Trash2 } from "lucide-react";
import { t } from "../i18n";
import { confirmAsk } from "../lib/dialogs";
import { api, errorMessage } from "../lib/ipc";
import { openExternal, revealInExplorer } from "../lib/links";
import { useStore } from "../lib/store";
import type { PackageDep, PackageInfo, PackageRule } from "../lib/types";
import { Select } from "./Controls";
import { useMenu, type MenuEntry } from "./Menu";

function pinLabel(d: PackageDep): string {
  if (d.local) return t("pkg.local");
  if (d.version) return d.version;
  if (d.branch) return d.revision ? `${d.branch} · ${d.revision.slice(0, 7)}` : d.branch;
  if (d.revision) return d.revision.slice(0, 7);
  return t("pkg.unresolved");
}

function webUrl(location: string): string | null {
  const ssh = /^git@([^:]+):(.+?)(\.git)?$/.exec(location);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  return /^https?:\/\//.test(location) ? location.replace(/\.git$/, "") : null;
}

export function PackagesSection() {
  const root = useStore((s) => s.project!.root);
  const dirtyTick = useStore((s) => s.dirtyTick);
  const taskTick = useStore((s) => (s.task && s.task.status !== "running" ? s.task.id : 0));
  const running = useStore((s) => s.task?.status === "running");
  const [info, setInfo] = useState<PackageInfo | null>(null);
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const [tick, setTick] = useState(0);
  const menu = useMenu();

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api
        .packageInfo(root)
        .then((i) => !cancelled && setInfo(i))
        .catch(() => !cancelled && setInfo(null));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [root, dirtyTick, taskTick, tick]);

  if (!info?.manifest) return null;
  const direct = info.dependencies.filter((d) => d.direct);
  const indirect = info.dependencies.filter((d) => !d.direct);

  const remove = async (d: PackageDep) => {
    if (!(await confirmAsk(t("pkg.removeConfirm", { name: d.name }), t("pkg.remove")))) return;
    try {
      await api.packageRemove(root, d.identity);
      await useStore.getState().syncDisk();
      setTick((n) => n + 1);
      useStore.getState().toast("success", t("pkg.removed", { name: d.name }));
    } catch (e) {
      useStore.getState().toast("error", errorMessage(e));
    }
  };

  const context = (e: React.MouseEvent, d: PackageDep) => {
    e.preventDefault();
    const web = webUrl(d.location);
    const entries: MenuEntry[] = [];
    if (web) entries.push({ type: "item", label: t("pkg.openRepo"), icon: <ExternalLink size={14} />, onSelect: () => void openExternal(web) });
    if (d.local) entries.push({ type: "item", label: t("ctx.showInExplorer"), icon: <FolderOpen size={14} />, onSelect: () => void revealInExplorer(d.location) });
    entries.push({ type: "item", label: t("pkg.copyUrl"), icon: <Copy size={14} />, onSelect: () => void navigator.clipboard.writeText(d.location) });
    if (d.direct) entries.push({ type: "separator" }, { type: "item", label: t("pkg.remove"), icon: <Trash2 size={14} />, danger: true, onSelect: () => void remove(d) });
    menu.open({ x: e.clientX, y: e.clientY, entries });
  };

  const row = (d: PackageDep) => (
    <div key={d.identity} className={`tree-row pkg-row${d.direct ? "" : " indirect"}`} title={`${d.location}${d.requirement ? `\n${d.requirement}` : ""}`} onContextMenu={(e) => context(e, d)} onDoubleClick={() => { const w = webUrl(d.location); if (w) void openExternal(w); }}>
      <PackageIcon size={14} className="pkg-icon" />
      <span className="name ellipsis">{d.name}</span>
      <span className={`pkg-pin${d.version || d.branch || d.revision || d.local ? "" : " missing"}`}>{pinLabel(d)}</span>
    </div>
  );

  return (
    <div className="pkgs">
      <div className="pkgs-head">
        <button className="tasks-head" onClick={() => setOpen(!open)}>
          <ChevronRight size={12} className={`chev${open ? " open" : ""}`} />
          <span className="ellipsis">{t("pkg.title")}</span>
          {direct.length > 0 && <span className="tasks-count">{direct.length}</span>}
        </button>
        <button className="icon-btn" title={t("pkg.add")} onClick={() => setAdding(true)}>
          <Plus size={13} />
        </button>
        <button className="icon-btn" title={t("pkg.update")} disabled={running || !info.dependencies.length} onClick={() => void useStore.getState().build("update")}>
          <RefreshCw size={12} className={running ? "spin" : undefined} />
        </button>
      </div>
      {open && (
        <>
          {!direct.length && <div className="tasks-empty">{t("pkg.none")}</div>}
          {direct.map(row)}
          {indirect.length > 0 && <div className="pkg-sub">{t("pkg.indirect")}</div>}
          {indirect.map(row)}
        </>
      )}
      {menu.node}
      {adding &&
        createPortal(
          <AddPackageSheet
            targets={info.targets}
            onClose={() => setAdding(false)}
            onAdded={() => {
              setAdding(false);
              setTick((n) => n + 1);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

const RULES: PackageRule[] = ["from", "minor", "exact", "branch", "revision"];

function AddPackageSheet({ targets, onClose, onAdded }: { targets: string[]; onClose: () => void; onAdded: () => void }) {
  const root = useStore((s) => s.project!.root);
  const [url, setUrl] = useState("");
  const [rule, setRule] = useState<PackageRule>("from");
  const [value, setValue] = useState("1.0.0");
  const [target, setTarget] = useState(targets.find((n) => !/Tests$/.test(n)) ?? targets[0] ?? "");
  const [product, setProduct] = useState("");
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (edited) return;
    const trimmed = url.trim();
    if (!trimmed) return setProduct("");
    let cancelled = false;
    void api.packageSuggest(trimmed).then((p) => !cancelled && setProduct(p));
    return () => {
      cancelled = true;
    };
  }, [url, edited]);

  const ruleLabel = (r: PackageRule) => t(`pkg.rule.${r}` as "pkg.rule.from");
  const placeholder = rule === "branch" ? "main" : rule === "revision" ? "a1b2c3d" : "1.0.0";

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.packageAdd(root, { url: url.trim(), rule, value: value.trim(), product: target ? product.trim() : "", target });
      const store = useStore.getState();
      await store.syncDisk();
      store.toast("success", t("pkg.added"));
      onAdded();
      void store.build("resolve");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="sheet" style={{ width: 560 }}>
        <div className="sheet-head">
          <h2>{t("pkg.addTitle")}</h2>
          <p>{t("pkg.addHint")}</p>
        </div>
        <div className="sheet-body">
          <div className="form-grid">
            <label>{t("pkg.url")}</label>
            <input className="input mono" autoFocus spellCheck={false} placeholder="https://github.com/apple/swift-collections" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void submit()} />
            <label>{t("pkg.rule")}</label>
            <div className="row" style={{ gap: 8 }}>
              <Select
                value={rule}
                width={220}
                options={RULES.map((r) => ({ value: r, label: ruleLabel(r) }))}
                onChange={(r) => {
                  setRule(r);
                  setValue(r === "branch" ? "main" : r === "revision" ? "" : "1.0.0");
                }}
              />
              <input className="input mono grow" spellCheck={false} placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void submit()} />
            </div>
            {targets.length > 0 && (
              <>
                <label>{t("pkg.target")}</label>
                <Select value={target} options={[...targets.map((n) => ({ value: n, label: n })), { value: "", label: t("pkg.noTarget") }]} onChange={setTarget} />
                {target && (
                  <>
                    <label>{t("pkg.product")}</label>
                    <input
                      className="input mono"
                      spellCheck={false}
                      value={product}
                      onChange={(e) => {
                        setEdited(true);
                        setProduct(e.target.value);
                      }}
                    />
                  </>
                )}
              </>
            )}
            {error && (
              <>
                <span />
                <span className="form-error">{error}</span>
              </>
            )}
          </div>
        </div>
        <div className="sheet-foot">
          <span className="faint" style={{ fontSize: 11.5 }}>
            {t("pkg.resolveNote")}
          </span>
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" disabled={busy || !url.trim() || !value.trim()} onClick={() => void submit()}>
            {t("pkg.addButton")}
          </button>
        </div>
      </div>
    </div>
  );
}
