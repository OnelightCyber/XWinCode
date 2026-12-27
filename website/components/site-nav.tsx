"use client";

import { Cancel01Icon, Download04Icon, Menu01Icon, StarIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { siGithub } from "simple-icons";
import { Lockup } from "@/components/brand";
import { DownloadMenu } from "@/components/download-menu";
import { formatStars, type Release } from "@/lib/github";
import { site } from "@/lib/site";
import styles from "./site-nav.module.css";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/#ai", label: "AI" },
  { href: "/setup", label: "Setup" },
  { href: "/xcode-for-windows", label: "Xcode for Windows" },
  { href: "/changelog", label: "Changelog" },
  { href: "/#faq", label: "FAQ" },
];

export function SiteNav({ stars, release }: { stars: number; release: Release }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  return (
    <header className={styles.nav} data-open={open || undefined}>
      <div className={styles.bar}>
        <Link href="/" aria-label="XWinCode home" className={styles.home} onClick={() => setOpen(false)}>
          <Lockup />
        </Link>
        <nav aria-label="Primary" className={styles.links}>
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={styles.link}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className={styles.actions}>
          <a href={site.repo} className={styles.star} aria-label={stars ? `Star XWinCode on GitHub, ${stars} stars` : "Star XWinCode on GitHub"}>
            <HugeiconsIcon icon={StarIcon} size={15} strokeWidth={1.8} aria-hidden />
            <span className={styles.count}>{stars ? formatStars(stars) : "Star"}</span>
          </a>
          <DownloadMenu variant="nav" release={release} />
          <button
            type="button"
            className={styles.menu}
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((value) => !value)}
          >
            <HugeiconsIcon icon={open ? Cancel01Icon : Menu01Icon} size={18} strokeWidth={1.7} aria-hidden />
          </button>
        </div>
      </div>
      <nav id="site-menu" aria-label="Menu" className={styles.sheet} inert={!open}>
        {links.map((link) => (
          <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>
            {link.label}
          </Link>
        ))}
        <div className={styles.downloads}>
          <a href={release.url} onClick={() => setOpen(false)}>
            <HugeiconsIcon icon={Download04Icon} size={18} strokeWidth={1.8} aria-hidden />
            Download for Windows
          </a>
          <a href={site.repo} onClick={() => setOpen(false)}>
            <svg viewBox="0 0 24 24" className={styles.mark} aria-hidden="true">
              <path d={siGithub.path} />
            </svg>
            Source on GitHub
          </a>
        </div>
      </nav>
    </header>
  );
}
