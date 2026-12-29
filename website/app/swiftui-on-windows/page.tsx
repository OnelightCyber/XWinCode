import Link from "next/link";
import styles from "@/components/guide.module.css";
import { GuideFigure } from "@/components/guide-figure";
import { PageShell, Prose } from "@/components/page-shell";
import { Breadcrumbs } from "@/components/structured-data";
import { getRelease } from "@/lib/github";
import { pageMetadata } from "@/lib/metadata";
import { shots } from "@/lib/shots";

const title = "SwiftUI on Windows";
const path = "/swiftui-on-windows";

export const metadata = pageMetadata({
  title: "SwiftUI on Windows: write it, preview it, run it on iPhone",
  description:
    "Swift runs on Windows, but Apple's SwiftUI does not. Here is how to write SwiftUI on a PC with a live preview, then run it with the real SwiftUI on your iPhone.",
  path,
});

const SAMPLE = `import SwiftUI

struct ContentView: View {
    @State private var count = 0

    var body: some View {
        VStack(spacing: 16) {
            Text("\\(count)")
                .font(.system(size: 64, weight: .bold))
            Button("Add one") {
                count += 1
            }
            .buttonStyle(.borderedProminent)
        }
    }
}`;

export default async function SwiftUIOnWindows() {
  const release = await getRelease();
  return (
    <>
      <Breadcrumbs title={title} path={path} />
      <PageShell title={title} lede="Swift runs on Windows. Apple's SwiftUI does not. You can still write SwiftUI on a PC, see it as you type, and run the real thing on your iPhone.">
        <GuideFigure
          shot={shots.editor}
          alt="XWinCode with a SwiftUI weather app: the code in the middle and a live iPhone preview on the right."
          caption="SwiftUI code and its live preview, on Windows."
        />
        <Prose>
          <h2>Why SwiftUI does not run on Windows</h2>
          <p>
            Swift is open source and has <a href="https://www.swift.org/install/windows/">an official Windows version</a>. SwiftUI is a separate Apple framework, and it only exists on
            Apple&apos;s systems. A plain Swift install on Windows cannot find it when your code says <strong>import SwiftUI</strong>.
          </p>

          <h2>How XWinCode shows it anyway</h2>
          <p>
            XWinCode reads your SwiftUI code with its own interpreter and draws it beside the editor. Buttons, lists, navigation, sheets, animations and gestures respond when you click. It
            is a close approximation, not Apple&apos;s renderer, so small details can differ.
          </p>

          <h2>Try it</h2>
          <p>
            <a href={release.url}>Download XWinCode</a>, create an iPhone app and paste this into ContentView.swift. The preview works before you install the iOS tools.
          </p>
          <pre className={styles.sample} tabIndex={0}>
            <code>{SAMPLE}</code>
          </pre>

          <h2>See it with Apple&apos;s SwiftUI</h2>
          <p>
            For the exact result, run the app on your iPhone. XWinCode compiles it, signs it with your Apple ID and installs it, and there it uses the real SwiftUI.{" "}
            <Link href="/ios-app-without-mac">Here is how that works without a Mac</Link>.
          </p>

          <h2>Can you make Windows apps with SwiftUI?</h2>
          <p>
            No. XWinCode builds iPhone apps from SwiftUI code. For Windows, it builds Swift programs that do not use Apple&apos;s frameworks, such as command-line tools.
          </p>

          <h2>What works and what does not</h2>
          <p>
            <Link href="/xcode-for-windows">Xcode for Windows, honestly</Link> lists every task, including the ones that still need a Mac.
          </p>
        </Prose>
      </PageShell>
    </>
  );
}
