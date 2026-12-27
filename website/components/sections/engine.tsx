import type { CSSProperties } from "react";
import { siLinux, siRust, siSwift } from "simple-icons";
import type { Release } from "@/lib/github";
import styles from "./engine.module.css";

const STACK = [
  { path: siSwift.path, name: "Swift", body: "The official toolchain, for Windows programs and for iPhone apps." },
  { path: siRust.path, name: "Rust", body: "A small native core, with no browser packed inside." },
  { path: siLinux.path, name: "Linux, out of sight", body: "iPhone builds run in WSL with xtool. XWinCode sets it up for you." },
];

export function Engine({ release }: { release: Release }) {
  const figures = [
    { value: release.size ?? "Small", label: "to download" },
    { value: "43", label: "devices in the preview" },
    { value: "8", label: "languages" },
    { value: "$0", label: "free and open source" },
  ];
  return (
    <section className={`container-page ${styles.engine}`} aria-labelledby="engine-title">
      <div className={styles.top}>
        <h2 id="engine-title" data-reveal>
          Light, all the way through.
        </h2>
        <p data-reveal style={{ "--delay": "0.08s" } as CSSProperties}>
          XWinCode is written in Rust and uses the web engine Windows already ships. Your iPhone apps are compiled by Swift itself, then signed and installed by
          xtool, an open-source toolchain. No remote Mac, no virtual machine to rent.
        </p>
      </div>
      <ul className={styles.stack}>
        {STACK.map((item, index) => (
          <li key={item.name} data-reveal style={{ "--delay": `${index * 0.06}s` } as CSSProperties}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={item.path} />
            </svg>
            <b>{item.name}</b>
            <span>{item.body}</span>
          </li>
        ))}
      </ul>
      <dl className={styles.figures}>
        {figures.map((figure, index) => (
          <div key={figure.label} data-reveal style={{ "--delay": `${index * 0.06}s` } as CSSProperties}>
            <dt>{figure.value}</dt>
            <dd>{figure.label}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
