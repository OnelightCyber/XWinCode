import { CableIcon, Download04Icon, Key01Icon, PlayIcon, Settings01Icon, SmartPhone01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import styles from "@/components/guide.module.css";
import { PageShell, Prose } from "@/components/page-shell";
import { Breadcrumbs } from "@/components/structured-data";
import { getRelease } from "@/lib/github";
import { pageMetadata } from "@/lib/metadata";
import { site } from "@/lib/site";

const title = "Build your first iPhone app on Windows";

export const metadata = pageMetadata({
  title,
  description:
    "Step by step: install XWinCode, add the Swift and iOS toolchain, plug in your iPhone and run your first SwiftUI app from a Windows PC. No Mac required.",
  path: "/setup",
});

export default async function Setup() {
  const release = await getRelease();
  const steps = [
    {
      icon: Download04Icon,
      title: "Install XWinCode",
      body: (
        <>
          <a href={release.url}>Download the installer</a> and open it. It needs no administrator rights. The installer is not code-signed yet, so Windows may show a warning the
          first time: choose More info, then Run anyway.
        </>
      ),
    },
    {
      icon: Settings01Icon,
      title: "Add the tools",
      body: "Open Settings, then Tools & SDKs. XWinCode checks Swift, the Visual Studio Build Tools, WSL and xtool, and installs what is missing.",
    },
    {
      icon: Key01Icon,
      title: "Get the iOS SDK",
      body: (
        <>
          Download Xcode.xip from <a href="https://developer.apple.com/download/all/?q=Xcode">Apple&apos;s developer site</a> with your free Apple ID. The iOS SDK is taken from that
          file. Then sign in with your Apple ID in xtool&apos;s own window. Your password never goes through XWinCode.
        </>
      ),
    },
    {
      icon: CableIcon,
      title: "Plug in your iPhone",
      body: "Unlock it and trust this computer. Then turn on Developer Mode in Settings, Privacy & Security. The phone restarts once.",
    },
    {
      icon: SmartPhone01Icon,
      title: "Create a project",
      body: "Choose the iPhone app template. The preview shows your app right away, even while the tools are still installing.",
    },
    {
      icon: PlayIcon,
      title: "Press Ctrl+R",
      body: "XWinCode compiles your app, signs it and opens it on your iPhone.",
    },
  ];

  return (
    <>
      <Breadcrumbs title={title} path="/setup" />
      <PageShell title={title} lede="One command installs everything. Or follow the steps yourself.">
        <div className={styles.command}>
          <code>{site.script}</code>
          <CopyButton text={site.script} label="Copy the setup command" />
        </div>
        <p className={styles.hint}>Paste it in PowerShell. It asks for administrator rights once, and you can run it again at any time: finished steps are skipped.</p>

        <ol className={styles.steps}>
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className={styles.icon}>
                <HugeiconsIcon icon={step.icon} size={23} strokeWidth={1.5} aria-hidden />
              </span>
              <h2>
                {index + 1}. {step.title}
              </h2>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>

        <Prose>
          <h2>What you need</h2>
          <ul>
            <li>A PC with Windows 10 (build 19041 or later) or Windows 11, x64.</li>
            <li>An iPhone and its cable. Once it is set up, you can also install over Wi-Fi.</li>
            <li>An Apple ID. A free one is enough to run apps on your own iPhone.</li>
          </ul>
          <h2>What the setup installs</h2>
          <ul>
            <li>Swift for Windows and the Visual Studio C++ Build Tools, for Windows programs.</li>
            <li>The Apple Devices app, so Windows sees your iPhone.</li>
            <li>WSL with Ubuntu, Swift for Linux and xtool, the open-source toolchain that builds the iPhone app.</li>
          </ul>
          <h2>Good to know</h2>
          <p>
            Apps signed with a free Apple ID stop opening after seven days. XWinCode reminds you before that and reinstalls them in one click. Apple&apos;s license only allows the iOS
            SDK on Apple computers, so using it on a PC is your decision.
          </p>
          <p>
            Curious about what is supported? See <Link href="/xcode-for-windows">Xcode for Windows, honestly</Link>. Stuck on a step?{" "}
            <a href={site.issues}>Open an issue on GitHub</a>.
          </p>
        </Prose>
      </PageShell>
    </>
  );
}
