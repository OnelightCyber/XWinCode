import { ArrowUpRight01Icon, Bug01Icon, GitPullRequestIcon, GithubIcon, Rocket01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import type { CSSProperties } from "react";
import night1200 from "@/assets/sky/night-1200.avif";
import night2200 from "@/assets/sky/night-2200.avif";
import nightJpg from "@/assets/sky/night-1200.jpg";
import { site } from "@/lib/site";
import styles from "./community.module.css";

const PLACES = [
  { icon: GithubIcon, name: "Source", note: "Read every line, and leave a star", href: site.repo },
  { icon: Rocket01Icon, name: "Changelog", note: "What changed in each version", href: "/changelog" },
  { icon: Bug01Icon, name: "Issues", note: "Tell us what broke or what is missing", href: site.issues },
  { icon: GitPullRequestIcon, name: "Contribute", note: "Set it up and send your first change", href: site.contributing },
];

export function Community() {
  return (
    <section id="community" className={styles.section} aria-labelledby="community-title">
      <picture className={styles.sky}>
        <source type="image/avif" srcSet={`${night1200.src} 1200w, ${night2200.src} 2200w`} sizes="100vw" />
        <img src={nightJpg.src} alt="" loading="lazy" decoding="async" />
      </picture>
      <div className={`container-page ${styles.grid}`}>
        <div className={styles.intro}>
          <h2 id="community-title" data-reveal>
            Built in the open.
          </h2>
          <p data-reveal style={{ "--delay": "0.08s" } as CSSProperties}>
            XWinCode is made in public, for everyone who wants to build for iPhone from a PC. A star helps other people find it.
          </p>
        </div>
        <ul className={styles.places}>
          {PLACES.map((place, index) => (
            <li key={place.name} data-reveal style={{ "--delay": `${index * 0.05}s` } as CSSProperties}>
              <Link href={place.href} className={styles.place}>
                <HugeiconsIcon icon={place.icon} size={21} strokeWidth={1.6} className={styles.icon} aria-hidden />
                <b>{place.name}</b>
                <span>{place.note}</span>
                <HugeiconsIcon icon={ArrowUpRight01Icon} size={18} strokeWidth={1.6} className={styles.go} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
