import { GithubIcon, WindowsNewIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Lockup } from "@/components/brand";
import { FooterMark } from "@/components/footer-mark";
import type { Release } from "@/lib/github";
import { site } from "@/lib/site";
import styles from "./site-footer.module.css";

const columns = (release: Release) => [
  {
    title: "Product",
    links: [
      { href: "/#features", label: "Features" },
      { href: "/#ai", label: "AI assistant" },
      { href: release.url, label: "Download" },
      { href: "/changelog", label: "Changelog" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/setup", label: "Set up for iPhone" },
      { href: "/xcode-for-windows", label: "Xcode for Windows" },
      { href: "/ios-app-without-mac", label: "iPhone apps without a Mac" },
      { href: "/swiftui-on-windows", label: "SwiftUI on Windows" },
      { href: "/xcode-alternatives", label: "Xcode alternatives" },
      { href: "/#faq", label: "FAQ" },
      { href: site.issues, label: "Report an issue" },
    ],
  },
  {
    title: "Source",
    links: [
      { href: site.repo, label: "App source" },
      { href: site.source, label: "Website source" },
      { href: site.license, label: "License" },
      { href: site.security, label: "Security" },
    ],
  },
];

export function SiteFooter({ release }: { release: Release }) {
  return (
    <footer className={styles.footer}>
      <section className={`container-page ${styles.cta}`} aria-labelledby="cta-title">
        <h2 id="cta-title" data-reveal>
          Your next iPhone app.
          <span> Built on Windows.</span>
        </h2>
        <div className={styles.get} data-reveal style={{ "--delay": "0.08s" } as CSSProperties}>
          <div className={styles.downloads}>
            <a href={release.url}>
              <HugeiconsIcon icon={WindowsNewIcon} size={17} strokeWidth={1.8} aria-hidden />
              Download for Windows
            </a>
            <a href={site.repo}>
              <HugeiconsIcon icon={GithubIcon} size={17} strokeWidth={1.8} aria-hidden />
              Star on GitHub
            </a>
          </div>
          <p className={styles.note}>
            Free and open source, for Windows 10 and 11.
            {release.size ? ` The installer is only ${release.size}.` : ""}
          </p>
        </div>
      </section>

      <FooterMark />

      <div className={`container-page ${styles.top}`}>
        <div className={styles.brand}>
          <Lockup />
          <p>{site.tagline}</p>
          <ul className={styles.social}>
            <li>
              <a href={site.repo} aria-label="XWinCode on GitHub">
                <HugeiconsIcon icon={GithubIcon} size={17} strokeWidth={1.7} aria-hidden />
              </a>
            </li>
          </ul>
        </div>
        {columns(release).map((column) => (
          <nav key={column.title} aria-label={column.title} className={styles.column}>
            <h2>{column.title}</h2>
            <ul>
              {column.links.map((link) => (
                <li key={link.label}>{link.href.startsWith("/") ? <Link href={link.href}>{link.label}</Link> : <a href={link.href}>{link.label}</a>}</li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className={`container-page ${styles.base}`}>
        <p>© {new Date().getFullYear()} XWinCode, under GPL-3.0.</p>
        <p>Not affiliated with Apple. Xcode, Swift, iPhone and Apple Watch are trademarks of Apple Inc.</p>
      </div>
    </footer>
  );
}
