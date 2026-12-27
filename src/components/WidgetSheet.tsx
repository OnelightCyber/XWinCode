import { useState } from "react";
import { CalendarDays, Check, Quote } from "lucide-react";
import { t, type TKey } from "../i18n";
import { api, errorMessage } from "../lib/ipc";
import { useStore } from "../lib/store";
import "./import.css";

const DESIGNS = ["day", "countdown", "note"] as const;
const SIZES = ["systemSmall", "systemMedium", "systemLarge", "accessoryCircular", "accessoryRectangular"];
const NAMES: Record<string, string> = { day: "DayWidget", countdown: "CountdownWidget", note: "NoteWidget" };

function Sample({ design }: { design: (typeof DESIGNS)[number] }) {
  if (design === "day")
    return (
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="21" className="ring" />
        <circle cx="32" cy="32" r="21" className="arc" pathLength={100} strokeDasharray="62 100" />
        <text x="32" y="37">
          62%
        </text>
      </svg>
    );
  if (design === "countdown")
    return (
      <span className="wg-count">
        <CalendarDays size={15} />
        <strong>10</strong>
      </span>
    );
  return (
    <span className="wg-note">
      <Quote size={14} />
      <i />
      <i />
      <i />
    </span>
  );
}

export function WidgetSheet() {
  const project = useStore((s) => s.project);
  const [design, setDesign] = useState<(typeof DESIGNS)[number]>("day");
  const [name, setName] = useState(NAMES.day);
  const [sizes, setSizes] = useState(["systemSmall", "systemMedium", "accessoryCircular"]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => useStore.getState().openSheet(null);

  if (!project) return null;

  const pick = (next: (typeof DESIGNS)[number]) => {
    if (Object.values(NAMES).includes(name)) setName(NAMES[next]);
    setDesign(next);
  };

  const add = async () => {
    if (busy || !name.trim() || !sizes.length) return;
    setBusy(true);
    setError(null);
    const st = useStore.getState();
    try {
      await st.saveAll();
      const made = await api.widgetAdd(project.root, { name: name.trim(), design, families: SIZES.filter((s) => sizes.includes(s)) });
      close();
      await st.refreshTree();
      await st.openFile(made.file);
      if (!useStore.getState().canvas) st.toggleCanvas(true);
      st.toast("success", t("wg.done", { name: name.trim() }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="sheet" style={{ width: 560 }}>
        <div className="sheet-head">
          <h2>{t("wg.title")}</h2>
          <p>{t("wg.hint")}</p>
        </div>
        <div className="sheet-body import-body">
          <div className="wg-designs" role="radiogroup" aria-label={t("wg.design")}>
            {DESIGNS.map((d) => (
              <button key={d} role="radio" aria-checked={design === d} className={design === d ? "on" : ""} onClick={() => pick(d)}>
                <span className="wg-sample">
                  <Sample design={d} />
                </span>
                {t(`wg.design.${d}` as TKey)}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <label>{t("wg.name")}</label>
            <input className="input" autoFocus spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} />
            <label>{t("wg.sizes")}</label>
            <div className="wg-sizes">
              {SIZES.map((s) => (
                <button key={s} role="checkbox" aria-checked={sizes.includes(s)} className={sizes.includes(s) ? "on" : ""} onClick={() => setSizes((all) => (all.includes(s) ? all.filter((x) => x !== s) : [...all, s]))}>
                  {sizes.includes(s) && <Check size={12} />}
                  {t(`wg.size.${s}` as TKey)}
                </button>
              ))}
            </div>
          </div>
          {error && <div className="form-error import-error">{error}</div>}
        </div>
        <div className="sheet-foot">
          <button className="btn" onClick={close} disabled={busy}>
            {t("common.cancel")}
          </button>
          <span className="grow" />
          <button className="btn primary" disabled={busy || !name.trim() || !sizes.length} onClick={() => void add()}>
            {t("wg.add")}
          </button>
        </div>
      </div>
    </div>
  );
}
