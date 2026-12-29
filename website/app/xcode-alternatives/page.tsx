import Link from "next/link";
import styles from "@/components/guide.module.css";
import { PageShell, Prose } from "@/components/page-shell";
import { Breadcrumbs } from "@/components/structured-data";
import { getRelease } from "@/lib/github";
import { pageMetadata } from "@/lib/metadata";

const title = "Xcode alternatives for Windows";
const path = "/xcode-alternatives";

export const metadata = pageMetadata({
  title: "Xcode alternatives for Windows, compared",
  description:
    "Six ways to work on iPhone apps from a Windows PC: XWinCode, CrossCode, xtool, VS Code, Expo and a cloud Mac. What each one does, and when to choose it.",
  path,
});

const OPTIONS: { name: string; href?: string; what: string; choose: string }[] = [
  {
    name: "XWinCode",
    what: "A free, open-source Swift IDE for Windows, with a live SwiftUI preview. Builds, signs and installs on your iPhone.",
    choose: "You want an Xcode-style app for Swift and SwiftUI.",
  },
  {
    name: "CrossCode",
    href: "https://github.com/nab138/crosscode",
    what: "An open-source iOS Swift IDE for Windows and Linux. Its author describes it as alpha.",
    choose: "You are on Linux, or want a lighter IDE.",
  },
  {
    name: "xtool",
    href: "https://github.com/xtool-org/xtool",
    what: "An open-source command-line tool that builds, signs and installs iPhone apps on Linux, WSL and macOS. XWinCode uses it.",
    choose: "You prefer the terminal and your own editor.",
  },
  {
    name: "VS Code with the Swift extension",
    href: "https://www.swift.org/documentation/articles/getting-started-with-vscode-swift.html",
    what: "Swift's own extension, with completion and debugging. It does not make iPhone apps by itself.",
    choose: "You write Swift for servers, tools or Windows.",
  },
  {
    name: "Expo with EAS Build",
    href: "https://docs.expo.dev/build/introduction/",
    what: "React Native apps in JavaScript or TypeScript, compiled on Expo's Macs. Running on an iPhone this way needs a paid Apple Developer account.",
    choose: "You want iOS and Android from one codebase, without Swift.",
  },
  {
    name: "A Mac in the cloud",
    what: "A rented Mac you control from your PC, with the real Xcode and the Simulator.",
    choose: "You need to publish on the App Store, or use a feature only Xcode has.",
  },
];

export default async function XcodeAlternatives() {
  const release = await getRelease();
  return (
    <>
      <Breadcrumbs title={title} path={path} />
      <PageShell title={title} lede="Xcode only runs on macOS. These are the main ways to work on iPhone apps from a PC. We make XWinCode, so it comes first, but it is not the right choice for everyone.">
        <div className={styles.table}>
          <table>
            <thead>
              <tr>
                <th scope="col">Tool</th>
                <th scope="col">What it is</th>
              </tr>
            </thead>
            <tbody>
              {OPTIONS.map((option) => (
                <tr key={option.name}>
                  <th scope="row">{option.href ? <a href={option.href}>{option.name}</a> : option.name}</th>
                  <td>
                    {option.what} <strong>Choose it if:</strong> {option.choose.charAt(0).toLowerCase() + option.choose.slice(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Prose>
          <h2>Swift, or another language?</h2>
          <p>
            This is the first thing to decide. If you want to learn Swift and SwiftUI, choose a Swift tool. If you already know JavaScript and also want Android, Expo is a good fit.
          </p>
          <h2>Do you want to publish, or run it on your phone?</h2>
          <p>
            For your own iPhone, XWinCode, CrossCode and xtool work with a free Apple ID. For the App Store you need the paid Apple Developer Program, and most people finish on a Mac, often
            a rented one.
          </p>
          <h2>Is there an official Xcode for Windows?</h2>
          <p>
            No, and Apple has never released one. <Link href="/xcode-for-windows">See what you can do on Windows today</Link>.
          </p>
          <h2>Try XWinCode</h2>
          <p>
            <a href={release.url}>Download it for free</a>, or read <Link href="/ios-app-without-mac">how to build an iPhone app without a Mac</Link> first.
          </p>
        </Prose>
      </PageShell>
    </>
  );
}
