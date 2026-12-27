"use client";

import { ArrowRight01Icon, GithubIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { DownloadMenu } from "@/components/download-menu";
import { CHAPTERS, MAX_RATE, SCENE_SCREENS, SCROLL, cameraAt, clockAt, flagsAt, pointerAt, restAt, sameFlags, WORLD } from "@/lib/film";
import type { Release } from "@/lib/github";
import { site } from "@/lib/site";
import { Clouds } from "./clouds";
import { ProductWindow } from "./product-window";
import styles from "./scene.module.css";

const COMPACT = "(max-width: 720px)";
const TITLE = "Build iPhone apps on Windows, no Mac required.";
const COMMA = TITLE.split(" ").findIndex((word) => word.endsWith(","));

const CAPTIONS = [
  "Write SwiftUI and see it as you type.",
  "Tap the preview. It answers.",
  "Check every screen, down to your wrist.",
  "Ask for a change, read it, apply it.",
  "Then run it on your own iPhone.",
  "Stop on any line and look inside.",
];

function useCompact() {
  return useSyncExternalStore(
    (change) => {
      const query = window.matchMedia(COMPACT);
      query.addEventListener("change", change);
      return () => query.removeEventListener("change", change);
    },
    () => window.matchMedia(COMPACT).matches,
    () => false,
  );
}

export function Scene({ release }: { release: Release }) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const compact = useCompact();
  const [flags, setFlags] = useState(() => flagsAt(0));

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const intros = stage.querySelectorAll<HTMLElement>("[data-intro]");
    const exits = stage.querySelectorAll<HTMLElement>("[data-exit]");
    const lens = stage.querySelector<HTMLElement>("[data-camera]");
    const pointer = stage.querySelector<HTMLElement>("[data-pointer]");
    const written = new Map<string, string>();
    const put = (key: string, value: string, targets: Iterable<HTMLElement | null>) => {
      if (written.get(key) === value) return;
      written.set(key, value);
      for (const target of targets) target?.style.setProperty(key, value);
    };

    const goal = { p: 0, intro: 0, exit: 0 };
    const now = { p: -1, intro: 0, exit: 0 };
    let shown = flagsAt(0);
    let settled = "";
    let frame = 0;
    let last = 0;

    const write = () => {
      const camera = cameraAt(now.p, compact);
      const hand = pointerAt(now.p);
      put("--intro", now.intro.toFixed(4), intros);
      put("--exit", now.exit.toFixed(4), exits);
      put("--cx", `${((-camera.x / WORLD.width) * 100).toFixed(3)}%`, [lens]);
      put("--cy", `${((-camera.y / WORLD.height) * 100).toFixed(3)}%`, [lens]);
      put("--zoom", camera.zoom.toFixed(4), [lens]);
      put("--px", `${((hand.x / WORLD.width) * 100).toFixed(3)}%`, [pointer]);
      put("--py", `${((hand.y / WORLD.height) * 100).toFixed(3)}%`, [pointer]);
      put("--shown", hand.shown.toFixed(3), [pointer]);
      put("--press", hand.press.toFixed(3), [pointer]);
      const ready = now.intro > 0.98 ? "true" : "false";
      if (ready !== settled) {
        settled = ready;
        stage.dataset.settled = settled;
      }
      const next = flagsAt(now.p);
      if (!sameFlags(next, shown)) {
        shown = next;
        setFlags(next);
      }
    };

    const tick = (time: number) => {
      const dt = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
      last = time;
      if (still || now.p < 0) {
        Object.assign(now, goal);
      } else {
        const step = (goal.p - now.p) * (1 - Math.exp(-dt * 7));
        const cap = MAX_RATE * dt;
        now.p += Math.max(-cap, Math.min(cap, step));
        now.intro += (goal.intro - now.intro) * (1 - Math.exp(-dt * 9));
        now.exit += (goal.exit - now.exit) * (1 - Math.exp(-dt * 9));
      }
      const moving =
        Math.abs(goal.p - now.p) > 0.0005 || Math.abs(goal.intro - now.intro) > 0.0005 || Math.abs(goal.exit - now.exit) > 0.0005;
      if (!moving) {
        Object.assign(now, goal);
        last = 0;
      }
      write();
      frame = moving ? requestAnimationFrame(tick) : 0;
    };

    let sky: boolean | null = null;
    let screen = stage.clientHeight || window.innerHeight;
    const read = () => {
      const screens = Math.max(0, -section.getBoundingClientRect().top) / screen;
      goal.intro = Math.min(1, screens / SCROLL.intro);
      goal.p = clockAt(screens);
      const exitFrom = SCENE_SCREENS - 1 - SCROLL.exit;
      goal.exit = Math.min(1, Math.max(0, (screens - exitFrom) / SCROLL.exit));
      const onSky = goal.exit < 0.3;
      if (onSky !== sky) {
        sky = onSky;
        document.documentElement.toggleAttribute("data-sky", onSky);
      }
      if (!frame) frame = requestAnimationFrame(tick);
    };

    let wide = window.innerWidth;
    let high = window.innerHeight;
    const resize = () => {
      if (window.innerWidth === wide && (compact || window.innerHeight === high)) return;
      wide = window.innerWidth;
      high = window.innerHeight;
      screen = stage.clientHeight || window.innerHeight;
      read();
    };

    const sight = new IntersectionObserver(([entry]) => {
      stage.toggleAttribute("data-paused", !entry?.isIntersecting);
    });
    sight.observe(stage);

    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", resize);
    return () => {
      sight.disconnect();
      cancelAnimationFrame(frame);
      document.documentElement.removeAttribute("data-sky");
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", resize);
    };
  }, [compact]);

  const go = useCallback((chapter: number) => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: section.offsetTop + stage.clientHeight * restAt(chapter), behavior: reduce ? "auto" : "smooth" });
  }, []);

  return (
    <section ref={sectionRef} className={styles.scene} style={{ "--screens": SCENE_SCREENS } as CSSProperties} aria-labelledby="hero-title">
      <div ref={stageRef} className={styles.stage}>
        <Clouds className={styles.sky} />

        <div className={styles.copy} data-intro>
          <Link href="/changelog" className={styles.chip}>
            {release.version ? `Version ${release.version} is out` : "What is new"}
            <HugeiconsIcon icon={ArrowRight01Icon} size={13} strokeWidth={2} aria-hidden />
          </Link>
          <h1 id="hero-title" className={styles.title} aria-label={TITLE}>
            {TITLE.split(" ").map((word, index) => (
              <Fragment key={`${word}-${index}`}>
                <span className={styles.word} style={{ "--i": index } as CSSProperties} data-line={index <= COMMA ? 1 : 2} aria-hidden="true">
                  {word}{" "}
                </span>
                {word.endsWith(",") ? <br className={styles.break} /> : null}
              </Fragment>
            ))}
          </h1>
          <p className={styles.lede}>
            XWinCode is a free, Xcode-style IDE for Swift. Write it, preview it and install it on your own iPhone, right from your PC.
          </p>
          <div className={styles.actions}>
            <DownloadMenu variant="hero" release={release} />
            <a href={site.repo} className={styles.secondary}>
              <HugeiconsIcon icon={GithubIcon} size={17} strokeWidth={1.7} aria-hidden />
              Star on GitHub
            </a>
          </div>
        </div>

        <div className={styles.frame} data-intro>
          <a href="#features" className={styles.skip}>
            Skip the demo
          </a>
          <ProductWindow layer={flags.layer} />
        </div>

        <div className={styles.under} data-intro>
          <p className={styles.caption} aria-live="polite">
            {CAPTIONS.map((text, index) => (
              <span key={text} data-on={index === flags.chapter || undefined} aria-hidden={index !== flags.chapter}>
                {text}
              </span>
            ))}
          </p>
          <nav className={styles.steps} aria-label="Chapters of the demo">
            {CHAPTERS.map((chapter, index) => (
              <button
                key={chapter}
                type="button"
                data-on={index === flags.chapter || undefined}
                data-past={index < flags.chapter || undefined}
                aria-label={`Chapter ${index + 1} of ${CHAPTERS.length}`}
                aria-current={index === flags.chapter ? "step" : undefined}
                onClick={() => go(index)}
              />
            ))}
          </nav>
        </div>

        <span className={styles.dusk} aria-hidden="true" data-exit />
      </div>
    </section>
  );
}
