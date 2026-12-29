import Link from "next/link";
import { GuideFigure } from "@/components/guide-figure";
import { PageShell, Prose } from "@/components/page-shell";
import { Breadcrumbs } from "@/components/structured-data";
import { getRelease } from "@/lib/github";
import { pageMetadata } from "@/lib/metadata";
import { shots } from "@/lib/shots";
import { site } from "@/lib/site";

const title = "How to build an iPhone app without a Mac";
const path = "/ios-app-without-mac";

export const metadata = pageMetadata({
  title,
  description:
    "Build an iOS app on a Windows PC and run it on your own iPhone, with a free Apple ID. What you need, how it works, what it costs and what still needs a Mac.",
  path,
});

export default async function IosAppWithoutMac() {
  const release = await getRelease();
  return (
    <>
      <Breadcrumbs title={title} path={path} />
      <PageShell title={title} lede="You can write a real Swift app on a Windows PC and run it on your own iPhone. Publishing it is the part that still needs a Mac.">
        <GuideFigure
          shot={shots.run}
          alt="The XWinCode console while an app is compiled, signed and installed on an iPhone."
          caption="An app compiled on Windows, signed and installed on an iPhone."
        />
        <Prose>
          <h2>What you need</h2>
          <ul>
            <li>A PC with Windows 10 (build 19041 or later) or Windows 11, x64.</li>
            <li>An iPhone and its cable.</li>
            <li>An Apple ID. The free one is enough for your own phone.</li>
            <li>
              <a href={release.url}>XWinCode</a>, which is free and open source.
            </li>
          </ul>

          <h2>How it works</h2>
          <p>
            Swift is open source and its compiler runs on Linux, which Windows includes through WSL. XWinCode uses it with <a href="https://github.com/xtool-org/xtool">xtool</a>, an
            open-source toolchain that builds, signs and installs iPhone apps. You write your code and press Run in one Windows app.
          </p>

          <h2>The steps</h2>
          <ul>
            <li>
              <strong>Install XWinCode</strong> and let it add the tools it needs.
            </li>
            <li>
              <strong>Get the iOS SDK.</strong> You download the Xcode file from Apple with your Apple ID, and the SDK is taken from it.
            </li>
            <li>
              <strong>Plug in your iPhone</strong>, trust the computer and turn on Developer Mode.
            </li>
            <li>
              <strong>Create a project and press Ctrl+R.</strong> The app opens on your phone.
            </li>
          </ul>
          <p>
            Each step is explained in <Link href="/setup">the setup guide</Link>.
          </p>

          <h2>What does it cost?</h2>
          <p>
            Nothing to try it on your own iPhone. With a free Apple ID, Apple stops the app after seven days, and you install it again to keep using it. The paid Apple Developer Program
            removes that limit, and you need it to publish.
          </p>

          <h2>Can you publish on the App Store without a Mac?</h2>
          <p>
            Not with XWinCode today. It exports an .ipa file but does not send it to Apple. A common way is to do all the work on your PC, then rent a Mac in the cloud for the final build
            and the upload.
          </p>

          <h2>What about the iOS Simulator?</h2>
          <p>
            It only runs on macOS. On Windows you have <Link href="/swiftui-on-windows">a live SwiftUI preview</Link> while you write, and your own iPhone for the real result.
          </p>

          <h2>Before you start</h2>
          <p>
            Apple&apos;s license only allows the iOS SDK on Apple computers. XWinCode contains no Apple software, and using the SDK on a PC is your decision.
          </p>
          <p>
            Not sure this is the right tool? Compare <Link href="/xcode-alternatives">the Xcode alternatives for Windows</Link>, or read <a href={site.repo}>the source on GitHub</a>.
          </p>
        </Prose>
      </PageShell>
    </>
  );
}
