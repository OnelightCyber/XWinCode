import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import styles from "@/components/guide.module.css";
import { PageShell, Prose } from "@/components/page-shell";
import { Breadcrumbs } from "@/components/structured-data";
import { Soon } from "@/components/soon";
import { getRelease, isOut } from "@/lib/github";
import { pageMetadata } from "@/lib/metadata";
import { site } from "@/lib/site";

const title = "Xcode for Windows, honestly";

export const metadata = pageMetadata({
  title: "Xcode for Windows: what works without a Mac",
  description:
    "There is no official Xcode for Windows. Here is what you can do on a PC today with XWinCode, a free Xcode alternative for Swift and SwiftUI, and what still needs a Mac.",
  path: "/xcode-for-windows",
});

const ROWS: { task: string; works: boolean; note: string; since?: string }[] = [
  { task: "Write Swift and SwiftUI", works: true, note: "Completion, live errors, rename and go to definition, with Swift's own language server." },
  { task: "Preview your views", works: true, note: "A live preview for iPhone, iPad and Apple Watch. It is a close approximation, not Apple's renderer." },
  { task: "Run on your iPhone", works: true, note: "Compiled, signed and installed over USB or Wi-Fi, with a free Apple ID." },
  { task: "Open an Xcode project", works: true, since: "2.3.0", note: "An .xcodeproj is prepared for Windows without being changed." },
  { task: "Swift packages", works: true, note: "Add them from a link, at the version you want." },
  { task: "Widgets", works: true, since: "2.3.0", note: "Add one from the File menu and preview it on the Home Screen." },
  { task: "Tests", works: true, note: "XCTest and Swift Testing, for code that builds on Windows." },
  { task: "iOS Simulator", works: false, note: "It only runs on macOS. Use the preview, or your own iPhone." },
  { task: "Storyboards and Core Data models", works: false, note: "Their compilers only exist on macOS." },
  { task: "App Store uploads", works: false, note: "XWinCode exports an .ipa file, but does not send it to Apple." },
];

export default async function XcodeForWindows() {
  const release = await getRelease();
  return (
    <>
      <Breadcrumbs title={title} path="/xcode-for-windows" />
      <PageShell
        title={title}
        lede="Apple does not make Xcode for Windows. XWinCode is a free, independent alternative that covers most of the daily work. Here is exactly how much."
      >
        <div className={styles.table}>
          <table>
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">On Windows with XWinCode</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.task} data-no={row.works ? undefined : ""}>
                  <th scope="row">{row.task}</th>
                  <td>
                    <span>
                      <HugeiconsIcon icon={row.works ? Tick02Icon : Cancel01Icon} size={18} strokeWidth={2} role="img" aria-label={row.works ? "Works" : "Needs a Mac"} />
                      <span>
                        {row.note} {row.since && !isOut(release, row.since) ? <Soon version={row.since} /> : null}
                      </span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Prose>
          <h2>Can you install Xcode on Windows?</h2>
          <p>
            No. Xcode is a macOS app, and Apple has never released a Windows version. Websites that offer an Xcode download for Windows are not Apple, so be careful with those files.
          </p>
          <h2>How can a PC build an iPhone app, then?</h2>
          <p>
            Swift is open source, and its compiler runs on Linux. Windows includes Linux through WSL. XWinCode uses it with <a href="https://github.com/xtool-org/xtool">xtool</a>, an
            open-source toolchain that compiles, signs and installs iPhone apps. You stay in one Windows app the whole time.
          </p>
          <h2>When do you still need a Mac?</h2>
          <p>
            For the Simulator, for storyboards and Core Data models, and to publish on the App Store. You can write and test on your PC, then borrow or rent a Mac for the last step.
          </p>
          <h2>Is it allowed?</h2>
          <p>
            XWinCode contains no Apple software. The iOS SDK comes from the Xcode file you download yourself, and Apple&apos;s license only allows it on Apple computers. That decision is
            yours.
          </p>
          <h2>Try it</h2>
          <p>
            <a href={release.url}>Download XWinCode</a>, follow <Link href="/setup">the setup guide</Link>, or read <a href={site.repo}>the source on GitHub</a>. It is free.
          </p>
        </Prose>
      </PageShell>
    </>
  );
}
