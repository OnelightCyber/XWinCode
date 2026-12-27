import type { CSSProperties, ReactNode } from "react";
import { shots } from "@/lib/shots";
import { Build, Debug, Devices, Git, Tests } from "./cards";
import styles from "./browser.module.css";

function Card({ title, children, visual, desk, className, delay = 0 }: { title: string; children: ReactNode; visual: ReactNode; desk: string; className?: string; delay?: number }) {
  return (
    <article className={`${styles.card} ${className ?? ""}`} data-reveal="fade" style={{ "--delay": `${delay}s` } as CSSProperties}>
      <div className={styles.visual} data-desk style={{ "--at": desk } as CSSProperties}>
        {visual}
      </div>
      <div className={styles.foot}>
        <p className={styles.line}>
          <b>{title}</b> {children}
        </p>
      </div>
    </article>
  );
}

export function Features() {
  return (
    <section id="features" className={`container-page ${styles.section}`} aria-labelledby="features-title">
      <header className={styles.head}>
        <h2 id="features-title" data-reveal>
          First, a real IDE.
        </h2>
        <p data-reveal style={{ "--delay": "0.08s" } as CSSProperties}>
          The layout and the shortcuts you know from Xcode, in a fast Windows app.
        </p>
      </header>

      <div className={styles.grid}>
        <Card className={styles.seven} title="43 devices, true to size." visual={<Devices />} desk="12% 80%">
          iPhone, iPad and Apple Watch, with their real corners, cutouts and safe areas.
        </Card>
        <Card className={styles.five} title="One key, and it is on your iPhone." visual={<Build />} desk="92% 30%" delay={0.08}>
          Press Ctrl+R. XWinCode does the rest.
        </Card>

        <article className={`${styles.card} ${styles.wide} ${styles.split}`} data-reveal="fade">
          <div className={styles.splitText}>
            <h3>Everything, one shortcut away.</h3>
            <p>Find a command, a file or a function without leaving the keyboard.</p>
            <span className={styles.keys} aria-label="Control, Shift, P">
              <kbd>Ctrl</kbd>
              <kbd>Shift</kbd>
              <kbd>P</kbd>
            </span>
          </div>
          <div className={styles.launcher} data-desk style={{ "--at": "60% 40%" } as CSSProperties}>
            <img src={shots.palette.src} alt="The command palette of XWinCode, listing commands with their shortcuts." width={shots.palette.width} height={shots.palette.height} loading="lazy" decoding="async" />
          </div>
        </article>
      </div>
    </section>
  );
}

export function Everyday() {
  return (
    <section id="everyday" className={`container-page ${styles.section} ${styles.later}`} aria-labelledby="everyday-title">
      <header className={styles.head}>
        <h2 id="everyday-title" data-reveal>
          The daily work, covered.
        </h2>
        <p data-reveal style={{ "--delay": "0.08s" } as CSSProperties}>
          Debug, commit and test without leaving the window. Go on, press the buttons.
        </p>
      </header>
      <div className={styles.grid}>
        <Card className={styles.four} title="Stop where it matters." visual={<Debug />} desk="0% 100%">
          Breakpoints, watched values and the call stack, built on LLDB.
        </Card>
        <Card className={styles.four} title="Git, built in." visual={<Git />} desk="50% 100%" delay={0.08}>
          Stage, commit, branch and push, with blame right on the line.
        </Card>
        <Card className={styles.four} title="Tests at a glance." visual={<Tests />} desk="100% 100%" delay={0.16}>
          XCTest and Swift Testing, one by one or all together.
        </Card>
      </div>
    </section>
  );
}
