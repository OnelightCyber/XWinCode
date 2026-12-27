import {
  CodeFolderIcon,
  ComputerTerminal01Icon,
  DashboardSquare01Icon,
  GithubIcon,
  LanguageCircleIcon,
  Package01Icon,
  PaintBoardIcon,
  Wifi01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import type { CSSProperties } from "react";
import { Soon } from "@/components/soon";
import { isOut, type Release } from "@/lib/github";
import { shots, srcSet } from "@/lib/shots";
import styles from "./work.module.css";

const ABILITIES: { icon: IconSvgElement; title: string; body: string; since?: string }[] = [
  { icon: CodeFolderIcon, title: "Xcode projects.", since: "2.3.0", body: "Open an .xcodeproj. XWinCode prepares it for Windows without changing it." },
  { icon: GithubIcon, title: "Clone and go.", since: "2.3.0", body: "Paste a GitHub link, and the project opens when the download ends." },
  { icon: DashboardSquare01Icon, title: "Widgets.", since: "2.3.0", body: "Add one from the File menu and see it on the Home Screen." },
  { icon: PaintBoardIcon, title: "Colors and icons.", since: "2.3.0", body: "Edit your asset catalog and draw an app icon without another tool." },
  { icon: Wifi01Icon, title: "Network.", since: "2.3.0", body: "Read every request of the preview, then try it slow or offline." },
  { icon: LanguageCircleIcon, title: "Languages.", body: "Preview your app in any language of its catalog." },
  { icon: ComputerTerminal01Icon, title: "iPhone console.", body: "The live log of your phone, filtered to your app." },
  { icon: Package01Icon, title: "Swift packages.", body: "Add one from its link, at the version you want." },
];

export function Canvas({ release }: { release: Release }) {
  return (
    <section id="canvas" className={styles.section} aria-labelledby="canvas-title">
      <div className="container-page">
        <header className={styles.head}>
          <h2 id="canvas-title" data-reveal>
            Every screen, at once.
          </h2>
          <p data-reveal style={{ "--delay": "0.08s" } as CSSProperties}>
            Put screen sizes, light and dark, or text sizes side by side, and watch them all follow your code.
          </p>
        </header>
      </div>
      <figure className={styles.showcase}>
        <div className={styles.canvas} data-reveal="fade">
          <picture>
            <source type="image/avif" srcSet={srcSet(shots.variants)} sizes="(min-width: 1360px) 1600px, 130vw" />
            <img src={shots.variants.fallback.src} alt="XWinCode showing the same SwiftUI view on several screen sizes beside its code." width={1440} height={843} loading="lazy" decoding="async" />
          </picture>
        </div>
      </figure>
      <div className="container-page">
        <ul className={styles.abilities}>
          {ABILITIES.map((ability, index) => (
            <li key={ability.title} data-reveal style={{ "--delay": `${(index % 4) * 0.06}s` } as CSSProperties}>
              <span className={styles.tile}>
                <HugeiconsIcon icon={ability.icon} size={24} strokeWidth={1.5} aria-hidden />
              </span>
              <p>
                <b>{ability.title}</b> {ability.body}{" "}
                {ability.since && !isOut(release, ability.since) ? <Soon version={ability.since} /> : null}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
