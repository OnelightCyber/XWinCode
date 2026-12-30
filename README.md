<p align="center">
  <img src="assets/app-icon.svg" width="112" alt="XWinCode logo" />
</p>

<h1 align="center">XWinCode</h1>

<p align="center">
  <b>Make iPhone apps on Windows. No Mac.</b><br />
  Write SwiftUI, see it live as you type, and run it on your own iPhone. One app.<br />
  Free and open source. Not Apple's Xcode, and not a copy of it.
</p>

<p align="center">
  <a href="https://github.com/OnelightCyber/XWinCode/releases/latest"><img src="https://img.shields.io/badge/Download_for_Windows-0A84FF?style=for-the-badge" alt="Download for Windows" /></a>
  &nbsp;
  <a href="https://onelightcyber.github.io/XWinCode/"><img src="https://img.shields.io/badge/Website-6E6E73?style=for-the-badge" alt="Website" /></a>
</p>

<p align="center">
  <a href="https://github.com/OnelightCyber/XWinCode/releases/latest"><img src="https://img.shields.io/github/v/release/OnelightCyber/XWinCode?style=flat-square&color=6E6E73&label=release" alt="Latest release" /></a>
  <img src="https://img.shields.io/badge/Windows-10%20%C2%B7%2011-6E6E73?style=flat-square" alt="Windows 10 and 11" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-6E6E73?style=flat-square" alt="GPL-3.0 license" /></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/hero-light.png" />
  <img src="docs/hero-dark.png" alt="XWinCode on Windows: SwiftUI code on the left, the live preview of the app on an iPhone 18 Pro on the right" />
</picture>

> [!TIP]
> XWinCode is made by one person. If it helps you, [a star](https://github.com/OnelightCyber/XWinCode) helps other people find it.

## Coming in 3.0: a real iPhone, in a window

<table>
  <tr>
    <td width="34%" align="center"><img src="docs/ios-27.png" width="230" alt="The lock screen of iOS 27, running on a Windows PC in the development version of XWinCode" /></td>
    <td>
      <h3>This is iOS 27, running on a Windows PC.</h3>
      <p>Not a drawing, not a simulator: Apple's real system, with its real SwiftUI, in a window of XWinCode. The picture was taken on the development version.</p>
      <ul>
        <li><b>No iPhone needed.</b> Try your app on a real iOS, even if you do not own one.</li>
        <li><b>Use it like a phone.</b> Tap, scroll and type with your mouse and keyboard.</li>
        <li><b>Straight from Apple.</b> Each PC downloads iOS from Apple's servers. XWinCode never ships it.</li>
      </ul>
      <p><b>Not in the current release yet.</b> It needs Windows 11, an NVIDIA graphics card and, today, about 10 GB of free memory. It has only been tried on one PC so far. The App Store, iCloud and Apple ID sign-in do not work on it.</p>
      <p>To know when it is out: <b>Watch → Custom → Releases</b>, at the top of this page.</p>
    </td>
  </tr>
</table>

## Why XWinCode

Apple only makes Xcode for the Mac. XWinCode brings the same way of working to a Windows PC: one window to write the code, see the app, build it and send it to your phone.

<table>
  <tr>
    <td width="30%"><b>See your app as you type</b></td>
    <td>A live SwiftUI preview with 32 iPhones, 6 iPads and 5 Apple Watches. It reacts to clicks, plays animations and makes real network requests.</td>
  </tr>
  <tr>
    <td width="30%"><b>Run it on your iPhone</b></td>
    <td>Press <code>Ctrl+R</code>: the app is built, signed with your Apple ID and installed, over USB or Wi-Fi.</td>
  </tr>
  <tr>
    <td width="30%"><b>Follow what happens on the phone</b></td>
    <td>The live console of the plugged-in iPhone, filtered to your app. A debugger with breakpoints and variables is there too, as a beta.</td>
  </tr>
  <tr>
    <td width="30%"><b>Open what you already have</b></td>
    <td>Open an <code>.xcodeproj</code>, or paste a GitHub link. The original project is never modified.</td>
  </tr>
  <tr>
    <td width="30%"><b>Describe an app, get an app</b></td>
    <td>The assistant writes the code, builds it and checks the preview, with Claude, OpenAI, Gemini, a local model and others.</td>
  </tr>
  <tr>
    <td width="30%"><b>Nothing to pay, nothing to sign up for</b></td>
    <td>A free Apple ID is enough. No XWinCode account, no telemetry.</td>
  </tr>
</table>

<p align="center">
  <img src="docs/canvas-demo.gif" alt="The live preview: toggles and a text field react as you click and type, variants show light and dark and three screen sizes, and selection mode jumps from a view to its code" />
</p>

## Get started

**1. Install XWinCode.** [Download the installer](https://github.com/OnelightCyber/XWinCode/releases/latest), or use winget:

```powershell
winget install OnelightCyber.XWinCode
```

It installs for your user only, without administrator rights, and keeps itself up to date. The installer is not code-signed yet, so Windows may warn you the first time: choose **More info → Run anyway**.

**2. Install the tools.** Open **Settings → Tools & SDKs**. XWinCode checks what is missing (Swift, WSL, xtool, the iOS SDK, your Apple account) and installs it for you.

**3. Create a project and press `Ctrl+R`.** Plug in your iPhone with **Developer Mode** on, choose it as the destination, and your app opens on it.

Step-by-step guide: [Set up XWinCode](https://onelightcyber.github.io/XWinCode/setup/).

> [!IMPORTANT]
> The iOS SDK comes from the `Xcode.xip` you download from Apple. Apple's agreement only allows its use on Apple-branded computers: read it before you start.

**Stuck during the setup?** [Tell me where it stopped](https://github.com/OnelightCyber/XWinCode/issues/new/choose). One sentence and a screenshot are enough, and it helps the next person too.

<details>
<summary><b>Set up everything in one line</b></summary>

<br />

Open PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/OnelightCyber/XWinCode/main/scripts/install.ps1 | iex
```

From a clone of this repository, double-click `install.cmd` instead. The script asks for administrator rights once, can be run again at any time (finished steps are skipped), and installs:

| Step | What you get |
| --- | --- |
| Swift for Windows | The official toolchain and the Visual Studio C++ Build Tools, to build Windows programs |
| Apple Devices | Apple's USB driver, so Windows sees your iPhone |
| WSL and Ubuntu 24.04 | Placed on the drive with the most free space |
| Swift for Linux, xtool | The open-source iOS toolchain, plus libimobiledevice for the iPhone console |
| iOS SDK | Extracted from the `Xcode.xip` you download from Apple with your Apple ID |
| Apple account | Signed in through xtool's own window: your password never goes through XWinCode |
| XWinCode | The latest release, with its desktop shortcut |

Options: `-Yes` (accept every default), `-SkipWindowsToolchain`, `-SkipIos`, `-SkipApp`, `-Distro <name>`, `-Xip <path to Xcode.xip>`.

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/OnelightCyber/XWinCode/main/scripts/install.ps1))) -Xip "$HOME\Downloads\Xcode.xip"
```

</details>

## Good to know first

- **Free Apple ID:** Apple makes these apps stop after 7 days. XWinCode warns you before, and reinstalls them in one click.
- **App Store:** XWinCode exports an `.ipa` file, but does not send it to Apple yet. Publishing also needs Apple's paid developer program.
- **The preview is a drawing:** it runs your code in a built-in interpreter, so some views differ from the real iPhone. "Live on iPhone" shows the same screen with Apple's own SwiftUI on your phone.
- **Still needs a Mac:** storyboards and Core Data models.
- **Apple's license:** the Xcode and Apple SDKs agreement only allows their use on Apple-branded computers. XWinCode ships no Apple software: you download `Xcode.xip` yourself. Make that call knowingly.

## Features

<details>
<summary><b>Live preview (Canvas)</b></summary>

- **Live SwiftUI preview** (`Ctrl+Alt+Enter`) next to the code, redrawn as you type. A built-in Swift interpreter runs your views, `#Preview` blocks and `PreviewProvider`s, with `@State`, bindings, `@Observable` models, navigation, tabs, lists, forms and controls that respond to clicks.
- **32 iPhones, 6 iPads and 5 Apple Watches**, from iPhone 11 to iPhone 18 Pro Max and the foldable iPhone Duo: real screen sizes, safe areas, Dynamic Island or notch, portrait or landscape, light and dark, every Dynamic Type size. Each model comes with a frame-time estimate against its chip and refresh rate.
- **Your whole project**: views, models, themes and colors from every file are used, and files changed outside the editor are picked up. Swift Charts, `Path`, custom shapes, `Canvas`, gradients, Liquid Glass and toolbars are drawn.
- **Animations and assets**: `withAnimation`, `.animation` and `.transition` play as you click; colors, SVG images and custom fonts come from your project.
- **Live on iPhone**: the free XWinCode Preview app draws the same preview with Apple's real SwiftUI on your iPhone, over USB or Wi-Fi, sends your taps back, and reports real fps, memory, CPU and thermal state. One click installs it from the Canvas. Take a screenshot of the iPhone or record a video of the preview without leaving the Canvas.
- **Selection mode**: click a view in the preview to jump to its code, and see the view under the cursor outlined. The **view inspector** changes its font, colors, padding, frame or text and rewrites the code for you. **Variants** show light and dark, several screen sizes, text sizes, orientations or every `#Preview` side by side.
- **iPhone Screen**: the real screen of your plugged-in iPhone right in the Canvas. Run on Save rebuilds and reopens your app on the phone each time you save.
- **Network**: the preview makes the real requests of your app. See each one with its response, and try a slow connection, no connection or a server error.
- **View tree and state**: browse the views of the preview, and change its `@State` values to see every case without touching the code. Preview the app in any language of your `.xcstrings` catalog.

</details>

<details>
<summary><b>Build, run and debug</b></summary>

- **iPhone apps**: built, signed and installed by [xtool](https://github.com/xtool-org/xtool) in WSL, over USB or Wi-Fi.
- **Windows programs**: Swift packages built with the official toolchain (`swift build`, `run`, `test`). Errors land in the editor, progress is live, and the console takes standard input.
- **Debugger** for Windows programs, built on LLDB. It also connects to apps on a plugged-in iPhone (iOS 17 or later), but that part is a **beta**: it was only tested against a simulated iPhone so far. You get breakpoints in the gutter (`F9`), conditional breakpoints and logpoints, watch expressions, variables, call stack, Continue (`F5`), Step Over (`F10`), Step Into (`F11`) and Step Out (`Shift+F11`).
- **Test navigator** (`Ctrl+6`): XCTest and swift-testing tests, run all of them, a suite or a single test, with pass, fail and duration.
- **Swift packages**: add a dependency from its URL with a version rule, remove it, resolve or update, and see every resolved version.
- **Project templates**: iPhone app, app with tabs, saved data with SwiftData, web API, Windows command-line tool, library with tests.
- **Xcode projects**: open a `.xcodeproj` and XWinCode prepares it for Windows without modifying it, with its packages at their pinned versions, colors, images, translations and extensions.
- **Asset catalogs**: edit colors and images, draw an app icon from a symbol or letters, and use them in the app as in Xcode. SVG images are converted to PNG in one click.
- **Clone from GitHub**: paste a link, and the project opens when the download ends.
- **Widgets**: add one from the File menu with three designs to start from, and see it on the Home Screen in the Canvas. **Beta**: widgets build and get signed, but were not tried on a real iPhone yet.
- **Project settings**: bundle ID, display name, version and build, app icon (drop any image, it is cropped to 1024 × 1024), privacy permissions, minimum iOS version, devices, orientations, capabilities (HealthKit, App Groups, push…) and background modes, without touching `Info.plist` or the entitlements file by hand.

</details>

<details>
<summary><b>iPhone</b></summary>

- **Native detection** over usbmuxd and lockdown, with no extra tool on Windows.
- **Windows → WSL bridge** for usbmuxd through WSL interop: no usbipd, no open network port, no firewall rule.
- **iPhone console** (`Ctrl+Shift+C`): live device logs, filtered to your app or not.
- **Installed apps**: launch, reinstall or uninstall them from the Devices window.
- **Take Screenshot**: the whole iPhone screen at full resolution, saved in Pictures › XWinCode, on iOS 17 and later too. XWinCode downloads [go-ios](https://github.com/danielpaulus/go-ios) the first time, checks it against its SHA-256 and runs it without administrator rights.
- **7-day reminder**: apps signed with a free Apple ID stop working after seven days. XWinCode tells you before they expire and reinstalls them in one click.

</details>

<details>
<summary><b>Editor</b></summary>

- **Monaco** with a monochrome or Xcode theme, tabs, minimap, a jump bar that follows the symbol under the cursor, Quick Open (`Ctrl+P`) and the Command Palette (`Ctrl+Shift+P`).
- **SourceKit-LSP**: completion, hover help, go to definition, rename and live diagnostics. WSL warms up in the background at launch, so it is ready when you are.
- **Format on save** with SourceKit-LSP, and **search and replace** across the whole project (`Ctrl+Shift+F`), with whole words and regular expressions.
- **Split editor** (`Ctrl+\`): the same file or another one side by side. Quick Open also finds types and functions across the project.
- **Images** open in a viewer, and new files start from a template: SwiftUI view with its preview, Swift file, observable model.
- **SwiftUI Library** (`Ctrl+Shift+L`): about sixty views, modifiers and snippets, inserted with tab stops.
- **Local history**: every save keeps a snapshot you can compare and restore. A task list gathers the `TODO:`, `FIXME:` and `MARK:` comments, tabs come back with the project, and every shortcut can be changed.

</details>

<details>
<summary><b>AI assistant</b></summary>

- **Ask about your code** (`Ctrl+Shift+I`): the assistant reads and searches the project, then proposes edits you review as a diff before applying them. "Fix with AI" on build errors.
- **Describe an app**: the assistant writes it, builds it and opens its preview.
- **Autopilot**: the assistant builds the project, runs the tests, looks at the preview and corrects what it finds, with undo for each file or for everything.
- **Translate an app** into several languages from one sheet.
- **Ten providers**: Claude, OpenAI, Gemini, Mistral, DeepSeek, Grok, Groq, OpenRouter, a local model with Ollama or LM Studio, or any OpenAI-compatible server. Keys are encrypted with Windows DPAPI.

</details>

<details>
<summary><b>Source control</b></summary>

- **Git built in** (`Ctrl+2`): stage, commit, switch or create branches, fetch, pull and push, and browse the history.
- **Changes at a glance**: a letter on changed files in the navigator, colored bars in the editor gutter, and a side-by-side comparison with the last commit where each change can be reverted.
- **Inline blame** on the current line, and **stash** to put changes aside and bring them back.

</details>

<details>
<summary><b>Look, languages and security</b></summary>

- **Liquid glass, in monochrome**: an Xcode 26 style toolbar, glass panels over Mica, Mica Alt or Acrylic, light and dark themes that follow Windows, and a build HUD.
- **Integrated terminal** (ConPTY): PowerShell, Command Prompt or WSL.
- **8 languages**: English, Français, Español, Deutsch, Português (Brasil), Italiano, 简体中文, 日本語. XWinCode follows the Windows language until you pick one.
- **Automatic updates**, signed, straight from GitHub Releases.
- **Secure by default**: Restricted Mode for projects you have not trusted yet, strict Content Security Policy, signed and version-bound updates, no open network port, and your Apple ID password never passes through XWinCode. See [SECURITY.md](SECURITY.md).

</details>

<table>
  <tr>
    <td width="50%"><img src="docs/welcome.png" alt="Welcome window: new project, describe your app, open or clone" /></td>
    <td width="50%"><img src="docs/library.png" alt="SwiftUI Library with views, modifiers and snippets" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Start from a template, a description, an Xcode project or a GitHub link</sub></td>
    <td align="center"><sub>SwiftUI Library: drop views and modifiers right at the cursor</sub></td>
  </tr>
</table>

## How it works

Apple only ships its iOS tools for macOS. Outside a Mac, the one open-source toolchain that works is [xtool](https://github.com/xtool-org/xtool), on Linux: hence WSL, which XWinCode sets up and drives for you.

| You build | XWinCode uses |
| --- | --- |
| An iPhone app | xtool in WSL, Swift for Linux, the iOS SDK extracted from `Xcode.xip`, signing with your Apple ID |
| A Windows program | Official Swift for Windows (swift.org), with MSVC and the Windows SDK |
| The link to your iPhone | Apple Mobile Device service (Apple Devices app), relayed into WSL by `socat` and `xwincode.exe --usbmux-stdio` |

## Requirements

- Windows 10 (build 19041 or later) or Windows 11, x64
- **For iPhone apps:** WSL 2 with Ubuntu, Swift for Linux ([swiftly](https://www.swift.org/install/linux/)), [xtool](https://github.com/xtool-org/xtool/releases), `Xcode.xip` from [developer.apple.com](https://developer.apple.com/download/all/?q=Xcode), the **Apple Devices** app, and **Developer Mode** turned on on the iPhone
- **For Windows programs:** Swift for Windows and the Visual Studio Build Tools with the C++ tools and the Windows SDK

The setup script and **Settings → Tools & SDKs** take care of all of it.

<details>
<summary><b>Keyboard shortcuts</b></summary>

<br />

| Action | Shortcut |
| --- | --- |
| Build | `Ctrl+B` |
| Run | `Ctrl+R` / `F5` |
| Stop | `Ctrl+.` / `Shift+F5` |
| Test | `Ctrl+U` |
| Clean | `Ctrl+Shift+K` |
| Archive (.ipa) | `Ctrl+Shift+A` |
| Quick Open | `Ctrl+P` |
| Command Palette | `Ctrl+Shift+P` |
| Find in Project | `Ctrl+Shift+F` |
| Source Control | `Ctrl+2` |
| Test Navigator | `Ctrl+6` |
| AI Assistant | `Ctrl+Shift+I` |
| Split Editor | `Ctrl+\` |
| SwiftUI Library | `Ctrl+Shift+L` |
| Canvas | `Ctrl+Alt+Enter` |
| Toggle Breakpoint | `F9` |
| Continue / Step Over / Step Into / Step Out | `F5` / `F10` / `F11` / `Shift+F11` |
| iPhone Console | `Ctrl+Shift+C` |
| New Terminal | `Ctrl+Shift+T` |
| Devices | `Ctrl+Shift+2` |
| Settings | `Ctrl+,` |
| Navigator / Debug Area / Inspector | `Ctrl+0` / `Ctrl+Shift+Y` / `Ctrl+Alt+0` |

</details>

## Privacy

XWinCode has no account, no telemetry and no server of its own. It goes online for:

- **Updates and tools**: GitHub Releases, and the tools you install from Settings. Files XWinCode downloads by itself (go-ios, OpenAppleMacros) are checked against a SHA-256 written in the app.
- **The Canvas**: the requests your own code makes, and map tiles from OpenStreetMap when a view shows a `Map`.
- **The AI assistant**, once you set up a provider: your messages, the files it reads and, in Autopilot, pictures of the Canvas go to the provider you chose. With Ollama or LM Studio they stay on your PC.

## Contributing

Bug reports, ideas, translations and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, the checks to run and the code style, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for how we treat each other. Found a security issue? Please report it privately, as described in [SECURITY.md](SECURITY.md).

<details>
<summary><b>Build from source</b></summary>

<br />

You need [Node.js](https://nodejs.org) 20 or later, [Rust](https://rustup.rs) (stable, MSVC) and the Visual Studio C++ Build Tools.

```powershell
git clone https://github.com/OnelightCyber/XWinCode
cd XWinCode
npm install
npm run tauri dev      # desktop app with hot reload
npm run dev            # interface only, in the browser, with a mocked backend
npm run tauri build    # installer in src-tauri/target/release/bundle/nsis
```

Stack: [Tauri 2](https://tauri.app) (Rust), React 19, TypeScript, Monaco Editor, xterm.js.

</details>

<details>
<summary><b>Where the code is</b></summary>

<br />

```
src/                  React interface
  components/         toolbar, navigator, editor, consoles, sheets
  i18n/               translations, one JSON file per language, shared with Rust
  lib/                state (zustand), IPC, LSP client, commands, SwiftUI library
  lib/preview/        Swift interpreter for the Canvas (lexer, parser, runtime, iPhone models)
  components/canvas/  Canvas panel and SwiftUI renderer
src-tauri/src/
  builder.rs          scheme actions (build, run, test, archive)
  xcode.rs, pbx.rs    Xcode project import
  catalogs.rs         asset catalogs for iPhone builds
  macros.rs           SwiftData and #Predicate for iPhone builds
  widget.rs           widget targets
  process.rs          streamed tasks and diagnostics
  device.rs           iPhone discovery (usbmuxd and lockdown)
  bridge.rs           usbmuxd bridge from Windows to WSL (stdio interop)
  idevice.rs          iPhone console and installed apps
  preview.rs          Live on iPhone link (usbmuxd tunnel to XWinCode Preview)
  capture.rs          iPhone screenshots (go-ios, verified and run on demand)
  dap.rs              debugger bridge (lldb-dap)
  phonedebug.rs       debugger connection to the iPhone
  installs.rs         installed apps and their expiry dates
  projcfg.rs          project settings (xtool.yml, Info.plist, icon)
  lsp.rs              SourceKit-LSP bridge (Windows or WSL)
  pty.rs              ConPTY terminals
  toolchain.rs        toolchain checks and installers
  trust.rs            Restricted Mode (trusted projects)
  i18n.rs             backend translations
src-tauri/preview-app/  XWinCode Preview, the companion iPhone app (SwiftUI, built with xtool)
website/                The website (Next.js, exported as static pages)
scripts/
  install.ps1         one-line setup
  release.mjs         changelog, version bump and release tag
  publish-release.mjs draft release and update manifest (CI)
```

</details>

<details>
<summary><b>Releases and updates</b></summary>

<br />

Write what changed under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), commit, then run:

```powershell
npm run release -- 0.2.0
```

The script turns `Unreleased` into the `0.2.0` section, bumps the version everywhere, tags `v0.2.0` with those notes and pushes. GitHub Actions builds the installer, signs it in a separate job that never sees the project's dependencies, writes `latest.json` and opens a draft release with the changelog as its notes: publish it, and every installed copy of XWinCode offers the update.

For a fork, generate your own signing key with `npx tauri signer generate`, put the public key in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`), and add the private key and its password as the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets.

</details>

<details>
<summary><b>Add a language</b></summary>

<br />

Every string lives in `src/i18n/locales/<language>.json`, one flat file per language, read by both the interface and the Rust backend. English is the reference: a missing key falls back to English.

To add a language:

1. Copy `en.json` to `<code>.json` and translate the values. Keep `{placeholders}` as they are, and translate both halves of `_one` / `_other` plural pairs.
2. Register the code in `LANGUAGES` and `DICTS` in `src/i18n/index.ts`, and in `locales!` in `src-tauri/src/i18n.rs`.
3. Run `cargo test --manifest-path src-tauri/Cargo.toml`: it checks that every file parses and keeps the English placeholders.

Fixes to existing translations are just as welcome.

</details>

## Third-party work

Symbols are drawn from [Material Symbols](https://github.com/google/material-design-icons) (Apache 2.0) and [Framework7 Icons](https://github.com/framework7io/framework7-icons) (MIT). Maps in the Canvas are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). iPhone builds rely on [xtool](https://github.com/xtool-org/xtool) and [OpenAppleMacros](https://github.com/xtool-org/OpenAppleMacros) (MIT), and screenshots on [go-ios](https://github.com/danielpaulus/go-ios) (MIT).

## License

XWinCode is free software, released under the [GNU General Public License, version 3](LICENSE) or any later version (GPL-3.0-or-later). You can use, study, change and share it, as long as every version you distribute stays under the same license and comes with its source code.

The website in [`website/`](website) is the exception: it is under the [Mozilla Public License 2.0](website/LICENSE).

XWinCode does not contain or distribute any Apple software: the iOS SDK is extracted from the `Xcode.xip` that you download yourself with your own Apple ID.

---

<sub>XWinCode is not affiliated with or endorsed by Apple. Xcode, iPhone, iOS and Swift are trademarks of Apple Inc.</sub>
