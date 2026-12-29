const origin = "https://onelightcyber.github.io";
const repo = "https://github.com/OnelightCyber/XWinCode";

export const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const site = {
  name: "XWinCode",
  origin,
  url: `${origin}/XWinCode`,
  title: "XWinCode: build iPhone apps on Windows, an Xcode-style Swift IDE",
  tagline: "An Xcode-style IDE for Swift and SwiftUI on Windows.",
  description:
    "XWinCode is a free, open-source Swift IDE for Windows. Write SwiftUI, see it in a live preview, then build, sign and install real apps on your iPhone. No Mac required.",
  repo,
  releases: `${repo}/releases`,
  latest: `${repo}/releases/latest`,
  issues: `${repo}/issues`,
  license: `${repo}/blob/main/LICENSE`,
  security: `${repo}/blob/main/SECURITY.md`,
  contributing: `${repo}/blob/main/CONTRIBUTING.md`,
  source: `${repo}/tree/main/website`,
  winget: "winget install OnelightCyber.XWinCode",
  script: "irm https://raw.githubusercontent.com/OnelightCyber/XWinCode/main/scripts/install.ps1 | iex",
} as const;

export function absolute(path: string) {
  const [page, hash] = path.split("#");
  const slash = page.endsWith("/") || page.includes(".") ? "" : "/";
  return `${site.url}${page}${slash}${hash ? `#${hash}` : ""}`;
}
