import { SourceCodeIcon, SquareLock02Icon, ViewOffSlashIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { CSSProperties } from "react";
import { site } from "@/lib/site";
import { ModelWheel } from "./model-wheel";
import styles from "./privacy.module.css";

export function Ai() {
  return (
    <section id="ai" className={`container-page ${styles.section}`} aria-labelledby="ai-title">
      <div className={styles.head}>
        <h2 id="ai-title" data-reveal>
          AI is optional.
          <br />
          Bring your own key.
          <br />
          Or run it on your PC.
        </h2>
        <p data-reveal style={{ "--delay": "0.08s" } as CSSProperties}>
          It reads your project, proposes changes and waits for your yes. Pick any provider, or none at all.
        </p>
      </div>
      <div className={styles.wheel} data-reveal="fade" style={{ "--delay": "0.12s" } as CSSProperties}>
        <ModelWheel />
      </div>
      <dl className={styles.facts} data-reveal style={{ "--delay": "0.16s" } as CSSProperties}>
        <div>
          <dt>
            <HugeiconsIcon icon={ViewOffSlashIcon} size={18} strokeWidth={1.6} aria-hidden />
            No account, no telemetry
          </dt>
          <dd>XWinCode has no server of its own.</dd>
        </div>
        <div>
          <dt>
            <HugeiconsIcon icon={SquareLock02Icon} size={18} strokeWidth={1.6} aria-hidden />
            Your keys stay on your PC
          </dt>
          <dd>They are encrypted by Windows and never shown again.</dd>
        </div>
        <div>
          <dt>
            <HugeiconsIcon icon={SourceCodeIcon} size={18} strokeWidth={1.6} aria-hidden />
            Open source
          </dt>
          <dd>
            Every line is <a href={site.repo}>on GitHub</a>, under GPL-3.0.
          </dd>
        </div>
      </dl>
    </section>
  );
}
