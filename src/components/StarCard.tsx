import { Star, X } from "lucide-react";
import { useEffect } from "react";
import { t } from "../i18n";
import { useStar, watchForStar } from "../lib/star";
import { useStore } from "../lib/store";

export function StarCard() {
  const root = useStore((s) => s.project?.root);
  const covered = useStore((s) => s.sheet !== null);
  const { asking, accept, postpone, refuse } = useStar();

  useEffect(() => (root ? watchForStar() : undefined), [root]);

  if (!asking || covered) return null;
  return (
    <aside className="star-card" aria-label={t("star.title")}>
      <button className="star-close" title={t("star.never")} aria-label={t("star.never")} onClick={refuse}>
        <X size={13} />
      </button>
      <h3>
        <Star size={15} fill="currentColor" />
        {t("star.title")}
      </h3>
      <p>{t("star.text")}</p>
      <div className="star-actions">
        <button className="btn small ghost" onClick={postpone}>
          {t("star.later")}
        </button>
        <button className="btn small primary" onClick={() => void accept()}>
          {t("star.give")}
        </button>
      </div>
    </aside>
  );
}
