import { Add01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { QUESTIONS } from "@/lib/faq";
import styles from "./faq.module.css";

export function Faq() {
  return (
    <section id="faq" className={`container-page ${styles.section}`} aria-labelledby="faq-title">
      <h2 id="faq-title" data-reveal>
        Questions, answered.
      </h2>
      <div className={styles.list}>
        {QUESTIONS.map((item, index) => (
          <details key={item.q} data-reveal style={{ "--delay": `${index * 0.04}s` } as CSSProperties}>
            <summary>
              {item.q}
              <HugeiconsIcon icon={Add01Icon} size={18} strokeWidth={1.7} aria-hidden />
            </summary>
            <p>
              {item.a}
              {item.more ? (
                <>
                  {" "}
                  {item.more.href.startsWith("/") ? <Link href={item.more.href}>{item.more.label}</Link> : <a href={item.more.href}>{item.more.label}</a>}.
                </>
              ) : null}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
