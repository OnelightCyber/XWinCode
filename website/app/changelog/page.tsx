import {
  AiMagicIcon,
  ArrowDown01Icon,
  ArrowUpRight01Icon,
  Bug01Icon,
  CodeFolderIcon,
  GitBranchIcon,
  Package01Icon,
  PlayIcon,
  RssIcon,
  Settings01Icon,
  SmartPhone01Icon,
  SourceCodeIcon,
  SparklesIcon,
  SquareLock01Icon,
  TestTube01Icon,
  WindowsNewIcon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import type { CSSProperties } from "react";
import large from "@/assets/sky/day-2880.avif";
import largeJpg from "@/assets/sky/day-1672.jpg";
import small from "@/assets/sky/day-900.avif";
import { SkyTop } from "@/components/sky-top";
import { Breadcrumbs } from "@/components/structured-data";
import { anchor, formatDate, getChangelog, releasePage, type ChangelogEntry, type Kind } from "@/lib/changelog";
import { getRelease, isOut } from "@/lib/github";
import { pageMetadata } from "@/lib/metadata";
import { STORIES, type Story } from "@/lib/releases";
import { srcSet } from "@/lib/shots";
import { base } from "@/lib/site";
import { Inline } from "./inline";
import styles from "./changelog.module.css";

export const metadata = pageMetadata({
  title: "Changelog",
  description: "Everything new in XWinCode, the free Swift and SwiftUI IDE for Windows, version by version: new features, changes, fixes and security updates.",
  path: "/changelog",
});

const AREAS: Record<string, IconSvgElement> = {
  Projects: CodeFolderIcon,
  Project: CodeFolderIcon,
  Canvas: SmartPhone01Icon,
  Phone: SmartPhone01Icon,
  iPhone: SmartPhone01Icon,
  "Live on iPhone": SmartPhone01Icon,
  Assistant: AiMagicIcon,
  "AI assistant": AiMagicIcon,
  Tests: TestTube01Icon,
  Editor: SourceCodeIcon,
  Debugger: Bug01Icon,
  "Source control": GitBranchIcon,
  "Swift packages": Package01Icon,
  "Build and run": PlayIcon,
  App: WindowsNewIcon,
  Changed: Settings01Icon,
  Fixed: Wrench01Icon,
  Security: SquareLock01Icon,
};

const KINDS: { kind: Kind; icon: IconSvgElement; label: string }[] = [
  { kind: "Added", icon: SparklesIcon, label: "new" },
  { kind: "Changed", icon: Settings01Icon, label: "changed" },
  { kind: "Fixed", icon: Wrench01Icon, label: "fixed" },
  { kind: "Security", icon: SquareLock01Icon, label: "security" },
];

function Cover({ cover }: { cover: Story["cover"] }) {
  const crop = { "--zoom": cover.zoom, "--x": `${cover.x}%`, "--y": `${cover.y}%` } as CSSProperties;
  return (
    <div className={styles.cover} data-night={cover.night || undefined}>
      <div className={styles.window} style={crop}>
        <picture>
          <source type="image/avif" srcSet={srcSet(cover.shot)} sizes="(min-width: 1000px) 1800px, 200vw" />
          <img src={cover.shot.fallback.src} alt={cover.alt} width={1440} height={843} loading="lazy" decoding="async" />
        </picture>
      </div>
    </div>
  );
}

function Entry({ entry, latest, out, download }: { entry: ChangelogEntry; latest: boolean; out: boolean; download: string }) {
  const story = STORIES[entry.version];
  const total = Object.values(entry.counts).reduce((sum, count) => sum + count, 0);
  return (
    <li id={anchor(entry.version)} className={styles.entry} data-latest={latest || undefined}>
      <header className={styles.meta}>
        <a href={`#${anchor(entry.version)}`} className={styles.version}>
          {entry.version}
        </a>
        {out && entry.date ? <time dateTime={entry.date}>{formatDate(entry.date)}</time> : <span className={styles.soon}>In development</span>}
        {latest ? <span className={styles.badge}>Latest</span> : out ? null : <span className={styles.badge}>Coming next</span>}
      </header>

      <article className={styles.card} data-reveal="fade">
        {story ? <Cover cover={story.cover} /> : null}
        <div className={styles.body}>
          <h2>{story?.title ?? `Version ${entry.version}`}</h2>
          {story ? <p className={styles.summary}>{story.summary}</p> : null}
          {story ? (
            <ul className={styles.highlights}>
              {story.highlights.map((item) => (
                <li key={item.title}>
                  <span className={styles.tile}>
                    <HugeiconsIcon icon={item.icon} size={21} strokeWidth={1.5} aria-hidden />
                  </span>
                  <p>
                    <b>{item.title}</b>
                    <span>{item.body}</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : null}

          <details className={styles.all}>
            <summary>
              <span>All {total} changes</span>
              <span className={styles.counts}>
                {KINDS.filter(({ kind }) => entry.counts[kind] > 0).map(({ kind, icon, label }) => (
                  <span key={kind}>
                    <HugeiconsIcon icon={icon} size={14} strokeWidth={1.8} aria-hidden />
                    {entry.counts[kind]} {label}
                  </span>
                ))}
              </span>
              <HugeiconsIcon icon={ArrowDown01Icon} size={18} strokeWidth={1.8} className={styles.chevron} aria-hidden />
            </summary>
            {entry.groups.map((group) => (
              <section key={`${group.kind}-${group.area}`} className={styles.group}>
                <h3>
                  <HugeiconsIcon icon={AREAS[group.area] ?? SparklesIcon} size={17} strokeWidth={1.7} aria-hidden />
                  {group.area}
                </h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item}>
                      <Inline text={item} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </details>

          {out ? (
            <div className={styles.links}>
              {latest ? (
                <a href={download} className={styles.primary}>
                  <HugeiconsIcon icon={WindowsNewIcon} size={16} strokeWidth={1.8} aria-hidden />
                  Download {entry.version}
                </a>
              ) : null}
              <a href={releasePage(entry.version)} className={styles.secondary}>
                View on GitHub
                <HugeiconsIcon icon={ArrowUpRight01Icon} size={15} strokeWidth={1.8} aria-hidden />
              </a>
            </div>
          ) : null}
        </div>
      </article>
    </li>
  );
}

export default async function Changelog() {
  const release = await getRelease();
  const entries = getChangelog();
  const latest = entries.find((entry) => entry.date && isOut(release, entry.version))?.version;
  return (
    <>
      <Breadcrumbs title="Changelog" path="/changelog" />
      <SkyTop />
      <section className={styles.top}>
        <picture className={styles.sky}>
          <source type="image/avif" media="(max-width: 720px)" srcSet={small.src} />
          <source type="image/avif" srcSet={large.src} />
          <img src={largeJpg.src} alt="" fetchPriority="high" />
        </picture>
        <div className={`container-page ${styles.intro}`}>
          <h1>What&apos;s new</h1>
          <p>Every version of XWinCode, from the newest to the first.</p>
          <nav aria-label="Versions" className={styles.versions}>
            {entries.map((entry) => (
              <a key={entry.version} href={`#${anchor(entry.version)}`} data-latest={entry.version === latest || undefined}>
                {entry.version}
              </a>
            ))}
            <a href={`${base}/changelog.xml`} aria-label="RSS feed">
              <HugeiconsIcon icon={RssIcon} size={16} strokeWidth={1.8} aria-hidden />
            </a>
          </nav>
        </div>
      </section>
      <ol className={`container-page ${styles.entries}`}>
        {entries.map((entry) => (
          <Entry key={entry.version} entry={entry} latest={entry.version === latest} out={Boolean(entry.date) && isOut(release, entry.version)} download={release.url} />
        ))}
      </ol>
    </>
  );
}
