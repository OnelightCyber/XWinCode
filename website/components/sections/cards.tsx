"use client";

import {
  ArrowTurnDownIcon,
  SunCloud02Icon,
  FileCodeIcon,
  GitBranchIcon,
  Moon02Icon,
  MoonCloudIcon,
  PlayIcon,
  RefreshIcon,
  SmartPhone01Icon,
  SmartWatch01Icon,
  Sun03Icon,
  Tablet01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useInView } from "@/components/motion/use-in-view";
import styles from "./cards.module.css";

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const WELL_IN = "0px 0px -30% 0px";

type Device = { name: string; short: string; icon: IconSvgElement; width: number; height: number; radius: number; cut: "island" | "bar" | "none"; watch?: boolean };

const DEVICES: Device[] = [
  { name: "iPhone 18 Pro Max", short: "Pro Max", icon: SmartPhone01Icon, width: 113, height: 246, radius: 19, cut: "island" },
  { name: "iPhone SE", short: "SE", icon: SmartPhone01Icon, width: 112, height: 199, radius: 3, cut: "bar" },
  { name: "iPad Pro 13-inch", short: "iPad", icon: Tablet01Icon, width: 184, height: 246, radius: 8, cut: "none" },
  { name: "Apple Watch Ultra 3", short: "Watch", icon: SmartWatch01Icon, width: 128, height: 156, radius: 36, cut: "none", watch: true },
];

export function Devices() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, WELL_IN);
  const [at, setAt] = useState(0);
  const [taken, setTaken] = useState(false);
  const [night, setNight] = useState(false);
  const device = DEVICES[at];

  useEffect(() => {
    if (!seen || taken || still()) return;
    const timer = window.setTimeout(() => setAt((value) => (value + 1) % DEVICES.length), 2400);
    return () => window.clearTimeout(timer);
  }, [seen, taken, at]);

  return (
    <div ref={ref} className={`${styles.panel} ${styles.devices}`}>
      <div className={styles.bench}>
        <div
          className={styles.device}
          data-watch={device.watch || undefined}
          data-night={night || undefined}
          style={{ "--dw": `${device.width}px`, "--dh": `${device.height}px`, "--dr": `${device.radius}px` } as CSSProperties}
        >
          <span className={styles.cut} data-cut={device.cut} />
          <span className={styles.weather}>
            <HugeiconsIcon icon={night ? MoonCloudIcon : SunCloud02Icon} size={device.watch ? 34 : 40} strokeWidth={1.5} aria-hidden />
            <b>{night ? "14°" : "23°"}</b>
          </span>
        </div>
      </div>
      <div className={styles.picker}>
        <header>
          <b>{device.name}</b>
          <button type="button" className={styles.round} aria-label={night ? "Show the day" : "Show the night"} onClick={() => setNight((value) => !value)}>
            <HugeiconsIcon icon={night ? Sun03Icon : Moon02Icon} size={15} strokeWidth={1.8} aria-hidden />
          </button>
        </header>
        <div role="radiogroup" aria-label="Preview device" className={styles.choices}>
          {DEVICES.map((item, index) => (
            <button
              key={item.name}
              type="button"
              role="radio"
              aria-checked={index === at}
              onClick={() => {
                setTaken(true);
                setAt(index);
              }}
            >
              <HugeiconsIcon icon={item.icon} size={17} strokeWidth={1.7} aria-hidden />
              {item.short}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  { name: "Compile", detail: "Swift 6" },
  { name: "Sign", detail: "Your Apple ID" },
  { name: "Install", detail: "USB or Wi-Fi" },
  { name: "Open", detail: "On your iPhone" },
];

export function Build() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, WELL_IN);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(0);

  useEffect(() => {
    if (!seen) return;
    const quick = still();
    const timers = STEPS.map((_, index) => window.setTimeout(() => setDone(index + 1), quick ? 0 : 700 + index * 780));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [seen, round]);

  const finished = done === STEPS.length;
  return (
    <div ref={ref} className={`${styles.panel} ${styles.build}`}>
      <header>
        <span className={styles.app}>
          <i>
            <HugeiconsIcon icon={SunCloud02Icon} size={17} strokeWidth={1.8} aria-hidden />
          </i>
          <span>
            <b>Weather</b>
            <small>{finished ? "Running on iPhone" : "Building for iPhone"}</small>
          </span>
        </span>
        <button
          type="button"
          className={styles.round}
          data-lit
          aria-label="Run again"
          onClick={() => {
            setDone(0);
            setRound((value) => value + 1);
          }}
        >
          <HugeiconsIcon icon={finished ? RefreshIcon : PlayIcon} size={15} strokeWidth={1.9} aria-hidden />
        </button>
      </header>
      <ol className={styles.steps}>
        {STEPS.map((step, index) => (
          <li key={step.name} data-state={index < done ? "done" : index === done && seen ? "now" : "wait"}>
            <i>{index < done ? <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={2.6} aria-hidden /> : null}</i>
            <span>{step.name}</span>
            <small>{step.detail}</small>
          </li>
        ))}
      </ol>
      <span className={styles.progress} style={{ "--done": done / STEPS.length } as CSSProperties} aria-hidden="true" />
    </div>
  );
}

const LINES = ["let week = [21, 24, 27]", "var total = 0", "for high in week {", "    total += high", "}", "let average = total / week.count"];

const STOPS: { line: number; values: [string, string][] }[] = [
  { line: 3, values: [["high", "21"], ["total", "0"]] },
  { line: 3, values: [["high", "24"], ["total", "21"]] },
  { line: 3, values: [["high", "27"], ["total", "45"]] },
  { line: 5, values: [["average", "24"], ["total", "72"]] },
];

export function Debug() {
  const [at, setAt] = useState(0);
  const stop = STOPS[at];
  return (
    <div className={`${styles.panel} ${styles.debug}`}>
      <header>
        <b>Paused</b>
        <button type="button" className={styles.pill} onClick={() => setAt((value) => (value + 1) % STOPS.length)}>
          <HugeiconsIcon icon={ArrowTurnDownIcon} size={14} strokeWidth={1.9} aria-hidden />
          Continue
        </button>
      </header>
      <pre>
        <code>
          {LINES.map((line, index) => (
            <span key={line + index} data-on={index === stop.line || undefined} data-dot={index === 3 || index === 5 || undefined}>
              {line}
            </span>
          ))}
        </code>
      </pre>
      <dl aria-live="polite">
        {stop.values.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd key={value}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const FILES = [
  { name: "ContentView.swift", kind: "M" },
  { name: "HourRow.swift", kind: "A" },
  { name: "Assets.xcassets", kind: "M" },
];

export function Git() {
  const [staged, setStaged] = useState([true, true, false]);
  const [sent, setSent] = useState(false);
  const count = staged.filter(Boolean).length;

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(false), 2200);
    return () => window.clearTimeout(timer);
  }, [sent]);

  return (
    <div className={`${styles.panel} ${styles.git}`}>
      <header>
        <b>Changes</b>
        <small className={styles.branch}>
          <HugeiconsIcon icon={GitBranchIcon} size={13} strokeWidth={1.8} aria-hidden />
          main
        </small>
      </header>
      <ul>
        {FILES.map((file, index) => (
          <li key={file.name}>
            <button
              type="button"
              role="checkbox"
              aria-checked={staged[index]}
              aria-label={`Stage ${file.name}`}
              onClick={() => setStaged((list) => list.map((value, n) => (n === index ? !value : value)))}
            >
              <i>{staged[index] ? <HugeiconsIcon icon={Tick02Icon} size={11} strokeWidth={3} aria-hidden /> : null}</i>
            </button>
            <HugeiconsIcon icon={FileCodeIcon} size={16} strokeWidth={1.6} aria-hidden />
            <span>{file.name}</span>
            <small data-kind={file.kind}>{file.kind}</small>
          </li>
        ))}
      </ul>
      <p className={styles.message}>Add the hourly forecast</p>
      <button type="button" className={styles.commit} disabled={!count || sent} onClick={() => setSent(true)}>
        {sent ? "Committed" : count ? `Commit ${count} ${count === 1 ? "file" : "files"}` : "Nothing staged"}
      </button>
    </div>
  );
}

const TESTS = [
  { name: "Reads the forecast", time: "0.02 s" },
  { name: "Rounds the degrees", time: "0.01 s" },
  { name: "Switches to the night", time: "0.03 s" },
  { name: "Works offline", time: "0.12 s" },
];

export function Tests() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, WELL_IN);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(0);

  useEffect(() => {
    if (!seen) return;
    const quick = still();
    const timers = TESTS.map((_, index) => window.setTimeout(() => setDone(index + 1), quick ? 0 : 500 + index * 420));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [seen, round]);

  return (
    <div ref={ref} className={`${styles.panel} ${styles.tests}`}>
      <header>
        <b>Tests</b>
        <button
          type="button"
          className={styles.pill}
          onClick={() => {
            setDone(0);
            setRound((value) => value + 1);
          }}
        >
          <HugeiconsIcon icon={PlayIcon} size={13} strokeWidth={2} aria-hidden />
          Run all
        </button>
      </header>
      <div className={styles.score}>
        <b>{done}</b>
        <span>of {TESTS.length} passed</span>
      </div>
      <ul>
        {TESTS.map((test, index) => (
          <li key={test.name} data-done={index < done || undefined}>
            <i>{index < done ? <HugeiconsIcon icon={Tick02Icon} size={11} strokeWidth={3} aria-hidden /> : null}</i>
            <span>{test.name}</span>
            <small>{index < done ? test.time : ""}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
