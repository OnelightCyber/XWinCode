"use client";

import { ArrowDown01Icon, ArrowUpRight01Icon, CommandLineIcon, Download04Icon, Settings01Icon, Tick02Icon, WindowsNewIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useCopy } from "@/components/copy-button";
import type { Release } from "@/lib/github";
import { site } from "@/lib/site";
import styles from "./download-menu.module.css";

const EDGE = 12;

export function DownloadMenu({ variant, release }: { variant: "nav" | "hero"; release: Release }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [up, setUp] = useState(false);
  const { copied, copy } = useCopy(site.winget);
  const id = useId();

  const items = useCallback(() => Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []), []);

  const place = useCallback(() => {
    const box = root.current?.getBoundingClientRect();
    const width = menu.current?.offsetWidth;
    const height = menu.current?.offsetHeight;
    if (!box || !width || !height) return;
    const below = window.innerHeight - box.bottom - EDGE - 8;
    setUp(below < height && box.top - EDGE - 8 >= height);
    const wanted = variant === "hero" ? box.left + box.width / 2 - width / 2 : box.right - width;
    setLeft(Math.min(Math.max(wanted, EDGE), window.innerWidth - EDGE - width) - box.left);
  }, [variant]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    items()[0]?.focus({ preventScroll: true });
  }, [open, place, items]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      list[(index + list.length) % list.length]?.focus();
    };
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(list.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      toggle.current?.focus();
    } else if (event.key === "Tab") setOpen(false);
  }

  const detail = [release.version ? `Version ${release.version}` : null, release.size].filter(Boolean).join(", ") || "Latest version";

  return (
    <div
      ref={root}
      className={styles.root}
      data-variant={variant}
      data-menu-open={open || undefined}
      data-up={up || undefined}
      onBlur={(event) => {
        if (event.relatedTarget && !root.current?.contains(event.relatedTarget as Node)) setOpen(false);
      }}
    >
      <a href={release.url} className={styles.main}>
        <HugeiconsIcon icon={WindowsNewIcon} size={variant === "hero" ? 17 : 15} strokeWidth={1.8} aria-hidden />
        <span>
          Download<span className={styles.for}> for Windows</span>
        </span>
      </a>
      <button
        ref={toggle}
        type="button"
        className={styles.toggle}
        aria-label="More ways to install"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <HugeiconsIcon icon={ArrowDown01Icon} size={15} strokeWidth={2} aria-hidden />
      </button>

      <div
        ref={menu}
        id={id}
        role="menu"
        aria-label="Ways to install"
        className={styles.menu}
        style={left === null ? undefined : { left, right: "auto" }}
        inert={!open}
        onKeyDown={onMenuKey}
      >
        <a href={release.url} role="menuitem" tabIndex={-1} className={styles.item} onClick={() => setOpen(false)}>
          <HugeiconsIcon icon={Download04Icon} size={20} strokeWidth={1.7} aria-hidden />
          <span className={styles.text}>
            <span className={styles.name}>Installer</span>
            <span className={styles.detail}>{detail}</span>
          </span>
        </a>
        <button type="button" role="menuitem" tabIndex={-1} className={styles.item} onClick={copy}>
          <HugeiconsIcon icon={copied ? Tick02Icon : CommandLineIcon} size={20} strokeWidth={1.7} aria-hidden />
          <span className={styles.text}>
            <span className={styles.name}>winget</span>
            <span className={styles.detail}>{copied ? "Command copied" : "Copy the install command"}</span>
          </span>
        </button>
        <Link href="/setup" role="menuitem" tabIndex={-1} className={styles.item} onClick={() => setOpen(false)}>
          <HugeiconsIcon icon={Settings01Icon} size={20} strokeWidth={1.7} aria-hidden />
          <span className={styles.text}>
            <span className={styles.name}>Set up for iPhone</span>
            <span className={styles.detail}>Everything, step by step</span>
          </span>
        </Link>
        <hr className={styles.rule} />
        <a href={site.releases} role="menuitem" tabIndex={-1} className={styles.plain} onClick={() => setOpen(false)}>
          All versions on GitHub
          <HugeiconsIcon icon={ArrowUpRight01Icon} size={15} strokeWidth={1.8} aria-hidden />
        </a>
      </div>
    </div>
  );
}
