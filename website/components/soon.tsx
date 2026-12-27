import styles from "./soon.module.css";

export function Soon({ version }: { version: string }) {
  return <span className={styles.soon}>Coming in {version.replace(/\.0$/, "")}</span>;
}
