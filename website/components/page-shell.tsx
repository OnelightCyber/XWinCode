import type { ReactNode } from "react";
import styles from "./prose.module.css";

export function PageShell({ title, lede, children }: { title: string; lede: string; children: ReactNode }) {
  return (
    <section className={`container-page ${styles.shell}`}>
      <header className={styles.head}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.lede}>{lede}</p>
      </header>
      {children}
    </section>
  );
}

export function Prose({ children }: { children: ReactNode }) {
  return <article className={styles.prose}>{children}</article>;
}
