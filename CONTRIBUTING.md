# Contributing to XWinCode

Thanks for wanting to help. XWinCode is maintained by one person in their free time, so small, focused changes are the easiest to review and merge.

## Before you start

- **Bugs:** open an issue with the [bug form](https://github.com/OnelightCyber/XWinCode/issues/new?template=bug_report.yml). Include your XWinCode version (Settings › About), your Windows version, and the steps to reproduce.
- **Ideas:** open an issue with the [feature form](https://github.com/OnelightCyber/XWinCode/issues/new?template=feature_request.yml) before writing a large change, so we can agree on the approach first.
- **Security problems:** never in a public issue. See [SECURITY.md](SECURITY.md).

## Set up

You need Node.js 22, Rust (stable) and the Tauri prerequisites for Windows (WebView2 and the MSVC build tools).

```powershell
git clone https://github.com/OnelightCyber/XWinCode.git
cd XWinCode
npm ci
npm run tauri dev
```

Building and installing iOS apps also needs WSL, xtool and the iOS SDK. XWinCode installs them for you from **Settings › Tools & SDKs**.

## Check your change

Run these before opening a pull request. CI runs the same commands on every push.

```powershell
npx tsc --noEmit
npm run check:preview
npx vite build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

If you change the SwiftUI preview, add a case to `tests/preview/` so `npm run check:preview` covers it.

## Code style

- **No comments in source files.** Names and small functions carry the meaning. Only tool directives such as `// swift-tools-version` are allowed.
- TypeScript and React in `src/`, Rust in `src-tauri/src/`. Follow the style of the file you are editing; Prettier settings are in the repository.
- Every string the user sees goes through `t("key")` and lives in all eight files of `src/i18n/locales/`. English is the reference; add the other languages too, or leave them in English and say so in the pull request.
- Keep the Rust backend strict: validate identifiers and paths before they reach a shell, and keep project paths inside the project.

## Pull requests

- One topic per pull request, with a short description of what changes for the user.
- Add a line under `## [Unreleased]` in `CHANGELOG.md`.
- Screenshots help a lot for interface changes, in both the light and the dark theme.

## Translations

See [Translations](README.md#translations) in the README.

## License

By contributing, you agree that your contribution is licensed under the [GNU GPL v3](LICENSE), like the rest of the project.
