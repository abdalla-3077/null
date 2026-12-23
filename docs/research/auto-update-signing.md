# Signed Auto-Update Architecture for Null (Electron Forge)

- **Date:** 2026-12-23
- **Issue:** [#15 — Research signed auto-update architecture for Electron Forge on Windows, macOS and Linux](https://github.com/abdalla-3077/null/issues/15)
- **Scope:** Research only. No application code changed. Branch `research/auto-update-signing`.

## TL;DR recommendation

1. **Windows and macOS auto-update:** use Electron's built-in `autoUpdater` (Squirrel.Windows / Squirrel.Mac), fed by the existing GitHub Releases via **`update.electronjs.org` + `update-electron-app`**. The repo is public, releases are already published to GitHub Releases, and macOS/Windows are the only platforms Electron's `autoUpdater` supports. ([Electron autoUpdater platform notices](https://www.electronjs.org/docs/latest/api/auto-updater#platform-notices), [update.electronjs.org requirements](https://github.com/electron/update.electronjs.org#requirements))
2. **Windows signing:** use **Azure Artifact Signing (formerly Azure Trusted Signing)** or an EV certificate through a cloud-signing provider (e.g. DigiCert KeyLocker), wired through `windowsSign` in `forge.config.ts`. Plain OV/PFX certificates no longer avoid SmartScreen and since June 2023 private keys must live on an HSM. ([Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing#signing-windows-builds), [Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows))
3. **macOS signing:** buy Apple Developer Program membership, sign with a **Developer ID Application** certificate and notarize + staple with **notarytool (App Store Connect API key preferred)**. Signing is a hard prerequisite for Squirrel.Mac auto-updates and for clean Gatekeeper behavior from macOS 10.15. ([Electron autoUpdater macOS](https://www.electronjs.org/docs/latest/api/auto-updater#macos), [Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos))
4. **Linux:** Electron has **no built-in auto-updater on Linux**; the documented recommendation is the distribution's package manager. Do not fake a Squirrel updater on Linux. Ship deb/rpm as today, add an in-app/manual "new version available" affordance (download + user install, or distro repo), and optionally add Flatpak later. ([Electron autoUpdater platform notices](https://www.electronjs.org/docs/latest/api/auto-updater#platform-notices))
5. **Privacy:** make update checks explicit (manual menu item and/or opt-in setting), check on startup at most, and never add identifiers. Document the outbound calls (IP + platform/arch/app version to GitHub/update.electronjs.org) in README/Settings. Do not use `update-electron-app`'s default 10-minute background poll blindly. The module does not generate a client ID, but it sends `User-Agent: update-electron-app/<ver> (<platform>: <arch>)`, and any server/CDN sees the user's IP. ([update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts))
6. **Current gaps in Null:** `release.yml` passes `WINDOWS_CERTIFICATE_FILE` / `WINDOWS_CERTIFICATE_PASSWORD` but `forge.config.ts` never consumes them; macOS has no signing/notarization config or secrets; no updater dependency or main-process wiring; no `repository` field in `package.json` (needed by `update-electron-app` default repo discovery); no `app.setAppUserModelId` for Squirrel.Windows shortcut identity. These are follow-up implementation tasks, not done here.

---

## 1. Current state in this repo

| Area | Current state | Gap / implication |
|---|---|---|
| `forge.config.ts` makers | `MakerSquirrel` (setupIcon only), `MakerZIP([], ['darwin'])`, `MakerRpm`, `MakerDeb` | Correct maker set for Squirrel.Windows + Squirrel.Mac ZIP; no macOS DMG (optional); no Linux self-update mechanism (expected). |
| `forge.config.ts` packagerConfig | `asar: true`, icon, extraResource; fuses: `RunAsNode:false`, `EnableCookieEncryption:true`, `NodeOptions:false`, `NodeCliInspect:false`, `EnableEmbeddedAsarIntegrityValidation:true`, `OnlyLoadAppFromAsar:true` | No `windowsSign`, no `osxSign`, no `osxNotarize`. Fuses are already hardened for production and applied before signing. ([Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)) |
| `forge.config.ts` publishers | none | Release is published by `softprops/action-gh-release` in the workflow instead of `electron-forge publish`; that is fine for GitHub Releases. |
| `.github/workflows/release.yml` | Matrix `ubuntu/windows/macos-latest`; `npm run make`; passes `WINDOWS_CERTIFICATE_FILE` and `WINDOWS_CERTIFICATE_PASSWORD` env to make; uploads artifacts; creates GitHub Release with `.exe/.nupkg/.RELEASES/.zip/.deb/.rpm` | Windows secrets are **not read** by `forge.config.ts`; macOS has no signing/notarization env or keychain import step; no asset renaming to update.electronjs.org naming rules; no checksums; no updater runtime code. |
| `src/main.ts` | Already calls `electron-squirrel-startup` early (`if (started) { app.quit(); }`) and cleans up on quit | Squirrel startup events handled. Missing `app.setAppUserModelId('com.squirrel.<pkg>.<exe>')` recommended by Electron/Forge Squirrel docs. No `autoUpdater` wiring. |
| `package.json` | `private: true`, no `repository`, Electron `^44.4.5`, Forge `^7.11.2`, `electron-squirrel-startup` present | `update-electron-app` not installed; `repository` absent, so pass `repo: 'abdalla-3077/null'` explicitly if using `update-electron-app`. |

Release workflow triggers on tags `v*.*.*` and marks tags containing `-` as prereleases (`prerelease: ${{ contains(github.ref_name, '-') }}`). This matters because update.electronjs.org ignores draft and prerelease releases. ([update-electron-app release states](https://github.com/electron/update-electron-app#how-does-this-module-handle-github-release-states), [update.electronjs.org README](https://github.com/electron/update.electronjs.org#requirements))

---

## 2. Platform architecture

### 2.1 Windows — Squirrel.Windows + Squirrel.Windows autoUpdater

- **What Electron supports:** `autoUpdater` on Windows detects Squirrel.Windows installs (created by `electron-winstaller` / Forge's Squirrel.Windows maker) and updates through Squirrel.Windows; MSIX is the alternative path if packaged as MSIX. ([Electron autoUpdater Windows](https://www.electronjs.org/docs/latest/api/auto-updater#windows))
- **Artifacts already produced:** `{appName} Setup.exe`, `{appName}-{version}-full.nupkg`, and `RELEASES` metadata. Updates require `RELEASES`, `*-full.nupkg`, and the installer `.exe` on every release; delta `.nupkg` is optional. ([Forge Squirrel.Windows maker](https://www.electronforge.io/config/makers/squirrel.windows), [update-electron-app FAQ](https://github.com/electron/update-electron-app#what-kinds-of-assets-do-i-need-to-build))
- **Feed contract (if self-hosting):** Squirrel.Windows requests `<feed>/RELEASES` and compares the running version against the version in `RELEASES`; the server should return `RELEASES` even when no update is available. ([Electron updating apps — Windows spec](https://www.electronjs.org/docs/latest/tutorial/updates#windows))
- **Startup quirk:** immediately after install Squirrel launches the app with `--squirrel-firstrun` and holds a file lock; update checks can fail for a few seconds. Skip checks when `process.argv` includes `--squirrel-firstrun` or delay ~10 s. ([Electron autoUpdater Squirrel.Windows notes](https://www.electronjs.org/docs/latest/api/auto-updater#squirrelwindows))
- **AppUserModelID:** Squirrel creates shortcuts with AUMID `com.squirrel.PACKAGE_ID.YOUR_EXE_WITHOUT_DOT_EXE`; the app must call `app.setAppUserModelId` with the same ID for taskbar pinning to work. ([Electron autoUpdater](https://www.electronjs.org/docs/latest/api/auto-updater#squirrelwindows), [Forge Squirrel.Windows](https://www.electronforge.io/config/makers/squirrel.windows#spaces-in-the-app-name))
- **Signing (production blocker for trust):**
  - Since June 2023, Microsoft requires **EV code signing certificates** for SmartScreen reputation; OV/software certificates are treated like unsigned apps and show warnings. EV private keys must live on a FIPS 140 Level 2 / Common Criteria EAL 4+ HSM, so a downloadable `.pfx` on CI is not a valid long-term path. ([Electron code signing — traditional certificates](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-traditional-certificates), [Forge Windows signing warning](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-traditional-certificates))
  - Recommended: **Azure Artifact Signing** (cloud, cheapest, removes SmartScreen warnings). As of October 2025 it is available to US/Canada organizations with 3+ years of verifiable business history and US/Canada individual developers; check current eligibility. ([Electron code signing — Azure](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-azure-artifact-signing), [Forge Windows signing — Azure Trusted Signing](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-azure-trusted-signing))
  - Alternative: EV certificate from DigiCert/GlobalSign/Sectigo/SSL.com with cloud-signing tooling (e.g. DigiCert KeyLocker); any provider with a CLI works with `@electron/windows-sign`. ([Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-traditional-certificates))
  - **Forge wiring:** `@electron/windows-sign` signs the app and Squirrel installer; configure `packagerConfig.windowsSign` and `MakerSquirrel({ windowsSign })`. ([Forge Windows signing — Azure](https://www.electronforge.io/guides/code-signing/code-signing-windows#adjusting-your-forgeconfigts), [Electron code signing — Forge](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-electron-forge-1))
  - **Deliverable path:** prefer signing the packaged app (`windowsSign`) and Squirrel outputs so the installer, app exe, and update packages carry the same publisher identity. Note: Squirrel.Windows itself validates update package hashes from `RELEASES`; code signing is what gives users/OS publisher trust and protects executables.
  - **Firewall/rollback note:** `autoUpdater` downloads in background and applies on restart; `quitAndInstall()` exits all windows and calls `app.quit()` without the normal `before-quit` ordering (use `before-quit-for-update`). ([Electron autoUpdater events/methods](https://www.electronjs.org/docs/latest/api/auto-updater#event-before-quit-for-update))
- **What works unsigned:** local `npm run make`, Squirrel install/update on a dev machine (expect SmartScreen warnings), and `npm start` (no updater). Production distribution unsigned/OV is a trust blocker, not a technical updater blocker; update.electronjs.org requires code signing only for macOS and MSIX. ([update.electronjs.org requirements](https://github.com/electron/update.electronjs.org#requirements), [update-electron-app requirements](https://github.com/electron/update-electron-app#requirements))

### 2.2 macOS — ZIP + Squirrel.Mac + Developer ID + notarization

- **What Electron supports:** `autoUpdater` on macOS is built on Squirrel.Mac; the app **must be signed** for automatic updates to work at all. Squirrel.Mac downloads the ZIP update, verifies code signature, and replaces the app; the server can return JSON with `url` (required) plus optional `name`, `notes`, `pub_date`, `sha256`, `size`, `delta`. ([Electron autoUpdater macOS](https://www.electronjs.org/docs/latest/api/auto-updater#macos), [Squirrel.Mac server support](https://github.com/Squirrel/Squirrel.Mac#server-support))
- **Artifacts:** the Forge ZIP maker on `darwin` is the correct update artifact. A DMG can be distributed for first install, but auto-update requires the ZIP (and the S3/static guide explicitly says to also make a ZIP if distributing DMG). ([Forge ZIP maker](https://www.electronforge.io/config/makers/zip), [Forge S3 publisher — DMG note](https://www.electronforge.io/config/publishers/s3#auto-updating-from-s3), [Forge DMG maker](https://www.electronforge.io/config/makers/dmg))
- **Signing + notarization requirements:**
  - Apple Developer Program membership, Xcode on the macOS runner, Developer ID Application certificate for distribution outside the Mac App Store (Developer ID Installer is for installer/pkg/MAS use cases). ([Electron code signing — macOS](https://www.electronjs.org/docs/latest/tutorial/code-signing#signing--notarizing-macos-builds), [Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos#obtaining-signing-certificates))
  - From macOS 10.15 (Catalina), apps must be **both signed and notarized** to run without bypassing OS security checks; notarization submits the app to Apple's automated malware scan. Verify with `stapler validate`. ([Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos), [@electron/notarize README](https://github.com/electron/notarize#validating-app-notarization))
  - Notary authentication: **App Store Connect API key** (`appleApiKey`, `appleApiKeyId`, `appleApiIssuer`) or app-specific password (`appleId`, `appleIdPassword`, `teamId`) or keychain profile. API key is safer to rotate in CI; app-specific passwords must be regenerated when Apple ID password changes. ([Forge macOS signing — notarize options](https://www.electronforge.io/guides/code-signing/code-signing-macos#osxnotarize-options), [@electron/notarize README](https://github.com/electron/notarize#usage-with-app-store-connect-api-key))
  - Forge wiring: `packagerConfig.osxSign` (object must exist even if empty; custom entitlements via `optionsForFile`) and `packagerConfig.osxNotarize`. Forge uses `@electron/osx-sign` and `@electron/notarize`. ([Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos#configuring-forge))
  - Signing also matters for Null's existing `EnableCookieEncryption` fuse and Keychain consistency; unsigned builds can prompt for Keychain permission after every update. ([Electron code signing — macOS APIs](https://www.electronjs.org/docs/latest/tutorial/code-signing#macos-apis-that-require-code-signing), [Electron fuses — cookieEncryption](https://www.electronjs.org/docs/latest/tutorial/fuses#cookieencryption))
- **Static/storage feed:** if not using update.electronjs.org, ZIP maker supports `macUpdateManifestBaseUrl` to generate `RELEASES.json`; `update-electron-app` uses `serverType: 'json'` for `RELEASES.json` on darwin. Squirrel.Mac only compares `currentRelease` against the running version and won't auto-downgrade. ([Forge ZIP maker — static file auto-updates](https://www.electronforge.io/config/makers/zip#static-file-auto-updates-macos), [update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts), [Squirrel.Mac update file JSON](https://github.com/Squirrel/Squirrel.Mac#update-file-json-format))
- **Architecture/asset naming:** update.electronjs.org's macOS asset heuristics require a `.zip` whose name includes `-mac`, `-darwin`, or `-osx`, with optional `-arm64`/`-x64`/`-universal` (defaults to `-x64` when absent). Ensure the release matrix builds and names per-arch ZIPs (`arm64`, `x64`) accordingly, since Apple Silicon and Intel builds are distinct. ([update.electronjs.org asset naming](https://github.com/electron/update.electronjs.org#macos-assets))
- **What works unsigned:** `npm start` / local packaging, but Squirrel.Mac updates **do not work** without a valid signature; Gatekeeper blocks/quarantines unsigned/not-notarized downloads on macOS 10.15+. ([Electron autoUpdater macOS](https://www.electronjs.org/docs/latest/api/auto-updater#macos), [Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos))

### 2.3 Linux — no built-in auto-updater; use package manager or explicit prompt

- **Primary-source fact:** Electron's `autoUpdater` supports only macOS and Windows; "There is no built-in support for auto-updater on Linux, so it is recommended to use the distribution's package manager to update your app." ([Electron autoUpdater platform notices](https://www.electronjs.org/docs/latest/api/auto-updater#platform-notices)) `update-electron-app` explicitly exits early on Linux for this reason. ([update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts))
- **Current Null Linux artifacts:** Forge deb/rpm are standard package formats for Debian/Ubuntu and Fedora/RHEL, built on Linux; they do not self-update. Users install with `dpkg`/`rpm` today (release notes show manual commands). ([Forge deb maker](https://www.electronforge.io/config/makers/deb), [Forge rpm maker](https://www.electronforge.io/config/makers/rpm))
- **Recommended architecture:**
  - **Near term (matches Null's privacy posture):** no silent self-update on Linux. Offer an explicit "Check for updates" action that queries GitHub Releases (or a static JSON) over HTTPS, shows the new version/changelog, and opens the release download link / downloads package + checksum for the user to install. Keep manual deb/rpm updates; this works without root privileges or background phoning home. GitHub-released assets and `RELEASES` are already present.
  - **If true Linux auto-update is later required:** publish a signed APT/DNF repository (GPG-signed `Release`/`InRelease` metadata for apt; signed `repomd.xml` for dnf) and package signing; user's package manager then handles updates. This requires hosting/ops and GPG key management.
  - **Flatpak alternative:** Forge has an official `@electron-forge/maker-flatpak` (requires `flatpak`, `flatpak-builder`, `eu-strip`, Flathub runtime remote); distributing via a Flatpak remote lets the ostree/Flatpak machinery handle updates and sandboxing. More packaging work and Flathub submission policy considerations. ([Forge Flatpak maker](https://www.electronforge.io/config/makers/flatpak))
  - **AppImage zsync note:** AppImages can embed update information (`zsync|<url>.zsync`) and be updated by AppImageUpdate/libappimageupdate; the AppImage docs recommend not downloading without consent, respecting "do not check" flags, and note signature validation is not fully implemented yet. Forge has no built-in AppImage maker in the current core maker set; using electron-builder's updater would be a build-system change, so not recommended for Null. ([AppImage making AppImages updateable](https://docs.appimage.org/packaging-guide/optional/updates.html))
- **What works unsigned:** user can install `.deb`/`.rpm` locally (`dpkg -i`, `rpm -i`) and our workflow already produces unsigned packages. Repo-based auto-updates require signed repo metadata/packages; Flatpak/Flathub requires store signing/verification. A manual in-app release check can work unsigned.

---

## 3. Update feed hosting options

| Option | How it works | Fit for Null | Notes / sources |
|---|---|---|---|
| **GitHub Releases + update.electronjs.org + `update-electron-app`** (recommended) | Public GitHub releases; `update.electronjs.org` is a free open-source service maintained by Electron; `update-electron-app` configures `autoUpdater` for you and shows a native restart dialog after background download. | **Best fit:** repo is public, tags/releases already automated, no extra infra/secrets. | Requirements: macOS/Windows, public GitHub repo, builds on GitHub Releases, code-signed (macOS and MSIX); only non-draft, non-prerelease semver releases are served. ([Electron updating apps — update.electronjs.org](https://www.electronjs.org/docs/latest/tutorial/updates#using-updateelectronjsorg), [update-electron-app README](https://github.com/electron/update-electron-app), [update.electronjs.org README](https://github.com/electron/update.electronjs.org)) |
| **Static storage (S3/GCS/Cloudflare R2/CDN) + Forge publishers** | `@electron-forge/publisher-s3` uploads `{prefix}/{platform}/{arch}/{file}`; ZIP maker generates `RELEASES.json` via `macUpdateManifestBaseUrl`; Squirrel maker uses `remoteReleases` for delta/update metadata; `update-electron-app` uses `UpdateSourceType.StaticStorage`. | Good fallback if you need private releases, rollout control, or want to leave GitHub-hosted feed; requires bucket + credentials + static-site workflow. | Requires `**/{platform}/{arch}/{artifact}` layout; S3 publisher warns overwrites if multiple arch builds publish same version without `keyResolver`. ([Forge S3 publisher](https://www.electronforge.io/config/publishers/s3), [Forge ZIP static updates](https://www.electronforge.io/config/makers/zip#static-file-auto-updates-macos), [Electron updating apps — cloud storage](https://www.electronjs.org/docs/latest/tutorial/updates#using-cloud-object-storage-serverless)) |
| **Self-hosted update server (Hazel/Nuts/Nucleus/electron-release-server)** | Point `autoUpdater.setFeedURL` at a server returning Squirrel formats; enables percentage rollout, auth, channels. | Overkill for current Null; useful if update analytics/rollout control becomes a requirement. | Server spec and list of servers in Electron docs. ([Electron updating apps](https://www.electronjs.org/docs/latest/tutorial/updates#using-other-update-services)) |

**Asset naming / release hygiene for update.electronjs.org:**

- macOS: `.zip` with `-mac`/`-darwin`/`-osx` and arch token (`-arm64`, `-x64`, `-universal`; default `-x64`). ([update.electronjs.org README](https://github.com/electron/update.electronjs.org#macos-assets))
- Windows Squirrel: `.exe`/`.zip` with `-win32`/arch identifiers; `.exe` without arch/platform assumed `-x64`. Keep `RELEASES`, `*-full.nupkg`, and `*.exe` on every GitHub Release. ([update.electronjs.org README](https://github.com/electron/update.electronjs.org#windows-assets-squirrel), [update-electron-app FAQ](https://github.com/electron/update-electron-app#what-kinds-of-assets-do-i-need-to-build))
- `release.yml` already uploads `.exe`, `.nupkg`, `.RELEASES`, `.zip`; add a rename step if Forge's filenames don't satisfy the heuristics (verify on an actual tag build), and keep prereleases marked prerelease so beta tags don't hit stable users. ([update-electron-app release states](https://github.com/electron/update-electron-app#how-does-this-module-handle-github-release-states))

---

## 4. Required configuration changes (follow-up implementation)

### 4.1 `forge.config.ts`

1. **macOS signing/notarization** (packaging step):
   ```ts
   packagerConfig: {
     asar: true,
     // existing icon/extraResource...
     osxSign: {}, // object must exist even if empty; customize entitlements if needed
     osxNotarize: process.env.APPLE_API_KEY
       ? {
           appleApiKey: process.env.APPLE_API_KEY,       // path to .p8
           appleApiKeyId: process.env.APPLE_API_KEY_ID,
           appleApiIssuer: process.env.APPLE_API_ISSUER,
         }
       : {
           appleId: process.env.APPLE_ID,
           appleIdPassword: process.env.APPLE_PASSWORD, // app-specific password
           teamId: process.env.APPLE_TEAM_ID,
         },
   }
   ```
   Check whether you prefer env/app-specific password or API key; do not store credentials in config. ([Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos#osxnotarize-options), [Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing#signing--notarizing-macos-builds))
2. **Windows signing** (make step + packager):
   - Azure Artifact Signing route (recommended): add `windowsSign` config (`signToolPath` from `SIGNTOOL_PATH`, `signWithParams: \`/v /debug /dlib ${AZURE_CODE_SIGNING_DLIB} /dmdf ${AZURE_METADATA_JSON}\``, `timestampServer: 'http://timestamp.acs.microsoft.com'`, `hashes: ['sha256']`, per Forge guide), import in `forge.config.ts`, set on `packagerConfig.windowsSign` and `MakerSquirrel({ windowsSign })`. ([Forge Windows signing — Azure](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-azure-trusted-signing))
   - Traditional certificate route (if using a provider's `.pfx`/cloud signing): pass `certificateFile`/`certificatePassword` to `MakerSquirrel` and/or `windowsSign` to packager; but remember HSM/EV requirement means prefer cloud signing. ([Forge Squirrel.Windows](https://www.electronforge.io/config/makers/squirrel.windows#usage), [Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows#configuring-electron-forge))
   - If using static storage, add `remoteReleases: \`https://<host>/.../win32/${arch}\`` to `MakerSquirrel`; for update.electronjs.org this is not needed. ([Forge S3 publisher](https://www.electronforge.io/config/publishers/s3#auto-updating-from-s3))
3. **Fuses:** keep current fuses; `EnableEmbeddedAsarIntegrityValidation` + `OnlyLoadAppFromAsar` are supported on macOS (Electron ≥16) and Windows (≥30), and Forge/packager populate the integrity hash automatically when `asar: true` (Forge ≥7.4). Fuses are flipped before signing, so code signing protects them. ([Electron ASAR integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), [Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses))
4. **Optional:** add `MakerDMG` for macOS first-install UX, keeping `MakerZIP` for updates; add `@electron-forge/maker-flatpak` only if pursuing Flathub.

### 4.2 `package.json`

- Add `update-electron-app` as a runtime dependency (it runs in main process) and/or implement custom wiring with `electron.autoUpdater`. If using `update-electron-app` default repo resolution, add `repository: { type: 'git', url: 'https://github.com/abdalla-3077/null.git' }`; otherwise pass `repo: 'abdalla-3077/null'` explicitly. ([update-electron-app README](https://github.com/electron/update-electron-app#usage))

### 4.3 Main process (follow-up code task, not done here)

- Gate updater with `app.isPackaged` (docs explicitly warn update code must only run in packaged app; `update-electron-app` already does this, but custom wiring must check it). ([Electron updating apps](https://www.electronjs.org/docs/latest/tutorial/updates#step-2-receiving-updates-in-your-app))
- Call `app.setAppUserModelId('com.squirrel.null.null')` (verify exact package/exe casing with actual build) so Windows taskbar pinning matches Squirrel shortcut AUMID. ([Electron autoUpdater Squirrel.Windows](https://www.electronjs.org/docs/latest/api/auto-updater#squirrelwindows), [Forge Squirrel.Windows](https://www.electronforge.io/config/makers/squirrel.windows#spaces-in-the-app-name))
- Skip / delay first update check under `--squirrel-firstrun`. ([Electron autoUpdater Squirrel.Windows](https://www.electronjs.org/docs/latest/api/auto-updater#squirrelwindows))
- Trigger Null's existing quit cleanup on `autoUpdater.on('before-quit-for-update', ...)` as well as normal quit, because `quitAndInstall()` closes windows and calls `app.quit()` without normal `before-quit` ordering. This preserves the "forgets everything when it closes" privacy guarantee. ([Electron autoUpdater before-quit-for-update](https://www.electronjs.org/docs/latest/api/auto-updater#event-before-quit-for-update))
- Wire update UX:
  - Manual/opt-in check from app menu → `autoUpdater.checkForUpdates()` (or `update-electron-app` with `onNotifyUser` custom callback / `notifyUser: false`; `stopUpdates()` available if you start its poller and want to stop it). ([update-electron-app API](https://github.com/electron/update-electron-app#api))
  - On `update-downloaded`, show non-blocking UI/dialog offering "Restart & install" / "Later"; only call `quitAndInstall()` on user consent; a downloaded update applies on next launch even without calling `quitAndInstall()`. ([Electron autoUpdater events](https://www.electronjs.org/docs/latest/api/auto-updater#event-update-downloaded))
  - Handle `error` silently (no crash, no telemetry), and surface a manual download link as fallback.
  - On macOS, prefer custom UI over default native prompt if Null wants privacy wording; update-electron-app exposes `onNotifyUser` and dialog string options.
  - Linux: no `autoUpdater`; implement manual check against GitHub Releases API or release page and show "download/update via package manager" message. Do not call `update-electron-app` on Linux (it no-ops with a log on unsupported platform). ([Electron autoUpdater Linux](https://www.electronjs.org/docs/latest/api/auto-updater#platform-notices), [update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts))

### 4.4 `.github/workflows/release.yml`

1. **Windows `make` step:** provide signing env/config:
   - Azure Artifact Signing: inject `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID` from secrets, plus non-secret `AZURE_METADATA_JSON`/`SIGNTOOL_PATH`/dlib path or write `metadata.json` in the job; install `@electron/windows-sign` ≥1.2.2 (Forge docs); ensure `dotenv`/env loading for `.env.trustedsigning` if following Forge guide. Signing happens during `npm run make`. ([Forge Windows signing — Azure](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-azure-trusted-signing), [Electron code signing — Azure](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-azure-artifact-signing))
   - Existing `WINDOWS_CERTIFICATE_FILE`/`WINDOWS_CERTIFICATE_PASSWORD` env names are already passed but unused; either remove/replace them with Azure secrets or decode a base64 PFX to a temp file and pass to `windowsSign.certificateFile` (only if provider permits PFX; HSM caveat applies). Do not commit certs. ([AGENTS.md](AGENTS.md), [Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-traditional-certificates))
2. **macOS job:** add steps to import Developer ID Application cert into a temporary keychain (e.g., `apple-actions/import-codesign-certs` or `security create-keychain`/`security import` script) and set env consumed by `osxNotarize`:
   - API key route: `APPLE_API_KEY` (base64 `.p8` decoded to temp file or secret written to file), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`.
   - Or Apple ID route: `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), `APPLE_TEAM_ID`.
   - Verify `security find-identity -p codesigning -v`; run `npm run make` on `macos-latest` (Xcode/notarytool required); optionally verify notarization with `xcrun stapler validate`. ([Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos), [@electron/notarize README](https://github.com/electron/notarize#prerequisites))
3. **Asset naming/upload:** after `npm run make`, verify release asset names match update.electronjs.org heuristics (`null-mac-arm64-<ver>.zip`, etc.) and keep `RELEASES`, `*-full.nupkg`, `*.exe` uploaded; Forge Squirrel output names may need a rename/copy step (test on a tag build). Add SHA256SUMS for manual/Linux users if desired. ([update.electronjs.org asset naming](https://github.com/electron/update.electronjs.org#asset-naming-convention), [update-electron-app FAQ](https://github.com/electron/update-electron-app#what-kinds-of-assets-do-i-need-to-build))
4. **Release hygiene:** keep semver tags matching `package.json` version (already enforced by `npm version` workflow in AGENTS.md), mark prerelease tags as prereleases (already done via `contains(github.ref_name, '-')`), and never publish a draft release into the update feed. update.electronjs.org only serves non-draft/non-prerelease valid SemVer releases. ([update-electron-app release states](https://github.com/electron/update-electron-app#how-does-this-module-handle-github-release-states), [AGENTS.md](AGENTS.md))
5. **Security:** signing secrets must only be exposed to tag/release jobs, not `pull_request` from forks; consider GitHub Environments with required reviewers and OIDC for Azure where supported. Keep `permissions: contents: write` scoped as today. ([Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-azure-trusted-signing), [Electron security](https://www.electronjs.org/docs/latest/tutorial/security))

---

## 5. Update UX and privacy notes

### Update UX

- **Default recommendation for Null:** manual "Check for Updates…" menu item plus an optional, persisted "Check for updates on launch" setting (default off or explicitly disclosed). No 10-minute background polling; `update-electron-app` defaults to checking at startup then every 10 minutes and minutes can be set via `updateInterval` (minimum 5 minutes) or you can call `autoUpdater` directly. ([update-electron-app README](https://github.com/electron/update-electron-app), [update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts))
- When an update is available: show version + release notes; download only after consent (or background download after consent); when downloaded show "Restart to update" with "Later"; never force-restart mid-browsing. On Windows/macOS `autoUpdater` applies a downloaded update on next app start even if `quitAndInstall()` is not called. ([Electron autoUpdater update-downloaded](https://www.electronjs.org/docs/latest/api/auto-updater#event-update-downloaded))
- Restart flow must preserve Null's privacy cleanup (`before-quit-for-update` hook, see above) and avoid holding session data in update logs.
- Linux: check returns release info and a download link; explain packages are updated via distro/package manager. ([Electron autoUpdater Linux](https://www.electronjs.org/docs/latest/api/auto-updater#platform-notices))
- Update failures must be silent/non-blocking (log to stderr only), with fallback to release page link; no crash loop.

### Privacy analysis

- **Network calls with `update.electronjs.org`:**
  - Feed URL pattern: `https://update.electronjs.org/<owner>/<repo>/<platform>-<arch>/<version>` (or explicit feed URL), constructed from app version/platform/arch; `update-electron-app` sends header `User-Agent: update-electron-app/<pkgVersion> (<os.platform()>: <os.arch()>)`. ([update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts))
  - The service itself is open source; requests necessarily reveal IP address, timestamp, platform/arch, app version, and user agent to update.electronjs.org and the underlying GitHub/CDN hosting. No persistent client ID is generated by the library, but server logs/CDN may correlate IP; this is not anonymous.
  - Downloaded updates come from GitHub Releases/assets; GitHub sees the downloader's IP.
- **Privacy guardrails for Null:**
  - Do **not** add machine IDs, install IDs, hashes, cookies, or query-string identity tokens to update requests.
  - Prefer manual check or explicit opt-in; if automatic check is enabled, do it at startup at most, with a clear setting that persists only the boolean preference (document per AGENTS.md privacy invariant: any persistence behind explicit setting, documented in PR + README).
  - Pin feed to `https://update.electronjs.org` (or your static host/domain) over HTTPS, validate any redirects; never disable TLS checks.
  - Document in README/Settings exactly what is sent and to whom ("Update check contacts update.electronjs.org and GitHub, sending your IP address, OS, CPU architecture, and Null version; it does not include a device identifier or browsing data").
  - No update-related telemetry/error reporting; keep logger off or local-only (do not pipe update errors to a remote service).
- **Existing invariants to respect:** Null already has no telemetry/account/cloud claims in release notes and session-only data; update checks are a new outbound network path and should be disclosed explicitly. ([AGENTS.md](AGENTS.md), [README](README.md))

---

## 6. Credential / account provisioning checklist

> Names only below; never commit values. Marked **[existing]** if the workflow already references it, **[new]** for follow-up provisioning.

### Accounts / external services

- [ ] GitHub public repo `abdalla-3077/null` with Releases (already present) and `GITHUB_TOKEN` workflow permission `contents: write` **[existing]**.
- [ ] update.electronjs.org: no account/secret required; app must be public on GitHub Releases and macOS build code-signed. Verify repo remains public. ([update.electronjs.org README](https://github.com/electron/update.electronjs.org#requirements))
- [ ] **Apple Developer Program** membership (annual fee) and Team ID; create **Developer ID Application** certificate (distribution outside MAS). **[new]**
- [ ] **App Store Connect API key** (Team Key, App Manager access) with `.p8`, Key ID, Issuer ID; or app-specific password for Apple ID (prefer API key for CI). **[new]** ([Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos#osxnotarize-options), [@electron/notarize](https://github.com/electron/notarize#prerequisites))
- [ ] **Windows signing:** Azure subscription with **Azure Artifact Signing (Trusted Signing)** account + certificate profile + `metadata.json` + Azure App Registration (client ID/secret/tenant ID), subject to country/eligibility rules; OR EV code-signing certificate via cloud-signing provider (e.g. DigiCert KeyLocker) with provider account and CLI. **[new/partially existing env names]** ([Electron code signing — Azure](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-azure-artifact-signing), [Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-azure-trusted-signing))
- [ ] Optional Linux repo/Flatpak: GPG signing key for APT/DNF repo and packages if self-hosting updates; Flathub/Flatpak account if using Flatpak. **[new, only if chosen]** ([Forge Flatpak maker](https://www.electronforge.io/config/makers/flatpak))

### GitHub Actions secrets / variables (repository or `release` environment)

| Name | Purpose | Status |
|---|---|---|
| `GITHUB_TOKEN` | Release assets + changelog push (workflow `permissions: contents: write`) | Provided by Actions **[existing]** |
| `WINDOWS_CERTIFICATE_FILE` | Base64 `.pfx` or certificate file for Squirrel/Windows signing | Referenced in `release.yml` but **not consumed** by `forge.config.ts`; keep only if using PFX path **[existing name, needs wiring]** |
| `WINDOWS_CERTIFICATE_PASSWORD` | Password for above `.pfx` | Same **[existing name, needs wiring]** |
| `AZURE_CLIENT_ID` | Azure App Registration client ID (Azure Artifact Signing) | **[new]** ([Forge Azure guide](https://www.electronforge.io/guides/code-signing/code-signing-windows#creating-the-envtrustedsigning-file)) |
| `AZURE_CLIENT_SECRET` | Azure App Registration client secret | **[new]** |
| `AZURE_TENANT_ID` | Azure tenant ID | **[new]** |
| `AZURE_CODE_SIGNING_DLIB` / `AZURE_METADATA_JSON` / `SIGNTOOL_PATH` | Paths to Azure dlib/metadata/signtool (non-secret env or job setup; metadata.json may contain trusted-signing profile info) | **[new]** |
| `MAC_CERTIFICATE` | Base64 `.p12` containing Developer ID Application cert + private key | **[new]** (provision via Apple Developer portal + export from Keychain) |
| `MAC_CERTIFICATE_PASSWORD` | Password for `.p12` | **[new]** |
| `KEYCHAIN_PASSWORD` | Temporary CI keychain password | **[new]** |
| `APPLE_API_KEY` | App Store Connect `.p8` private key (base64 or file content; decode in job) | **[new, recommended]** |
| `APPLE_API_KEY_ID` | 10-char API key ID | **[new]** |
| `APPLE_API_ISSUER` | Issuer UUID | **[new]** |
| `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` | Alternative to API key for `osxNotarize` (app-specific password, not Apple ID password) | **[new, alternative]** |
| `LINUX_GPG_PRIVATE_KEY` / `LINUX_GPG_PASSPHRASE` | GPG key/passphrase for APT/DNF repo metadata/package signing | **[new, only if repo-based Linux updates]** |

Sources for env/config key names: [Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos#osxnotarize-options), [Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows#creating-the-envtrustedsigning-file), [@electron/notarize](https://github.com/electron/notarize), [Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing).

---

## 7. What works unsigned in development vs what blocks production

| Context | Unsigned behavior | Production requirement |
|---|---|---|
| `npm start` / `electron-forge start` | Works; `update-electron-app` explicitly aborts updates when `!app.isPackaged`; Electron docs warn auto-update code must run only in packaged builds. | `app.isPackaged` gate; test updates using built installers. ([update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts), [Electron updating apps](https://www.electronjs.org/docs/latest/tutorial/updates#step-2-receiving-updates-in-your-app)) |
| Windows Squirrel installer/update | Installer and Squirrel update can be produced/run unsigned locally, but SmartScreen warns; OV/unsigned treated as unsigned for SmartScreen since June 2023. | EV cert or Azure Artifact Signing; `windowsSign` wired; HSM/cloud signing; signed app + installer. ([Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing#signing-windows-builds), [Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows)) |
| macOS Squirrel.Mac update | **Blocked:** Squirrel.Mac requires signed app; unsigned/not-notarized app triggers Gatekeeper from 10.15 and auto-update will not work. Keychain/cookie encryption fuse also behaves inconsistently unsigned. | Apple Developer ID Application signature + notarization/stapling; `osxSign` + `osxNotarize`; signed ZIP update artifact. ([Electron autoUpdater macOS](https://www.electronjs.org/docs/latest/api/auto-updater#macos), [Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos), [Electron code signing — macOS APIs](https://www.electronjs.org/docs/latest/tutorial/code-signing#macos-apis-that-require-code-signing)) |
| Linux deb/rpm | Local `dpkg -i`/`rpm -i` works unsigned; no built-in auto-updater. Wasteful background update attempt does nothing. | No signing needed for manual installs, but distro repo updates require signed repo metadata/GPG; Flatpak requires store verification. ([Electron autoUpdater Linux](https://www.electronjs.org/docs/latest/api/auto-updater#platform-notices), [Forge deb](https://www.electronforge.io/config/makers/deb), [Forge rpm](https://www.electronforge.io/config/makers/rpm)) |
| ASAR integrity / fuses | Works in packaged builds on macOS ≥16, Windows ≥30; Forge ≥7.4 populates header hash with `asar: true`; mismatch forcefully terminates app. Null's fuses already set. Not supported on Linux per ASAR integrity docs. | Keep fuses on; sign after fuses are flipped; test updated builds with integrity validation. ([Electron ASAR integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), [Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)) |

---

## 8. Rollback, integrity and signature verification

- **macOS:** Squirrel.Mac verifies the downloaded ZIP / delta by code signing before installing; a mismatch fails and falls back to full ZIP when delta is used; server JSON can include `sha256` + `size` to reject tampered downloads. Squirrel.Mac only updates when `currentRelease` > running version (numeric compare), so **automatic downgrade is not supported** in static JSON mode. ([Electron autoUpdater macOS](https://www.electronjs.org/docs/latest/api/auto-updater#macos), [Squirrel.Mac server support](https://github.com/Squirrel/Squirrel.Mac#server-support), [Squirrel.Mac update file JSON](https://github.com/Squirrel/Squirrel.Mac#update-file-json-format))
- **Windows:** Squirrel.Windows reads `RELEASES` and compares versions; update downloads rely on package metadata in `RELEASES`; code signature on exe/installer provides publisher trust. Signing is not strictly required by update.electronjs.org for Squirrel.Windows, but is a production trust requirement. ([Electron updating apps — Windows spec](https://www.electronjs.org/docs/latest/tutorial/updates#windows), [update.electronjs.org requirements](https://github.com/electron/update.electronjs.org#requirements))
- **ASAR integrity:** With Null's `EnableEmbeddedAsarIntegrityValidation` + `OnlyLoadAppFromAsar`, Electron validates the header hash at runtime on macOS/Windows and forcefully terminates on mismatch; fuses sit in the signed binary so OS code-signing validation protects them from being flipped back. ([Electron ASAR integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), [Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses))
- **Rollback strategy (no automated downgrade):**
  - Treat releases as forward-fix; keep previous installers/releases on GitHub for manual reinstall.
  - To stop distributing a bad version: mark the GitHub Release as draft/prerelease or delete its tag/release assets so update.electronjs.org no longer serves it; then publish a hotfix patch release (semver). Because Squirrel doesn't auto-downgrade, clients already on the bad build need a newer version to move. ([update-electron-app release states](https://github.com/electron/update-electron-app#how-does-this-module-handle-github-release-states), [Squirrel.Mac update file JSON](https://github.com/Squirrel/Squirrel.Mac#update-file-json-format))
  - With a static storage feed you can control rollout/staging (update `RELEASES`/`RELEASES.json`), but Squirrel.Mac still won't auto-downgrade; MSIX has an `allowAnyVersion` downgrade option, not Squirrel.Windows. ([Electron autoUpdater setFeedURL](https://www.electronjs.org/docs/latest/api/auto-updater#autoupdatersetfeedurloptions), [Forge S3 publisher](https://www.electronforge.io/config/publishers/s3#auto-updating-from-s3))
  - Keep `CHANGELOG.md` release notes in the update dialog/notes so users understand fixes. ([AGENTS.md](AGENTS.md))

---

## 9. Risks and open questions

1. **update.electronjs.org dependency:** free third-party service (Electron team) with no SLA; available only for public GitHub repos and non-prerelease semver releases; no staged rollout/rollback controls; CDN/GitHub limits apply. Mitigation: keep manual release download path; move to static storage/Hazel/Nucleus if rollout control or SLA needed. ([Electron updating apps](https://www.electronjs.org/docs/latest/tutorial/updates#using-updateelectronjsorg), [update.electronjs.org README](https://github.com/electron/update.electronjs.org))
2. **Windows certificate cost/eligibility:** Azure Artifact Signing has country/eligibility restrictions (as of Oct 2025 US/Canada orgs with 3+ years and US/Canada individuals); traditional EV certs require HSM/cloud signing and cost; OV certs don't help SmartScreen. Budget and lead time required. ([Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-azure-trusted-signing), [Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing#using-traditional-certificates))
3. **macOS certificate/notarization ops:** Developer ID cert expiry/renewal, API key/app-specific password rotation, notarization latency/failures, keychain setup on CI; must avoid printing secrets. ([Forge macOS signing](https://www.electronforge.io/guides/code-signing/code-signing-macos), [@electron/notarize README](https://github.com/electron/notarize))
4. **Squirrel.Windows maintenance:** Squirrel.Windows README asks for contributors and notes project maintenance concerns; Electron currently still supports Squirrel.Windows and MSIX as alternative (`electron-windows-msix`). Watch for Electron deprecation; MSIX path is a possible future migration. ([Squirrel.Windows README](https://github.com/Squirrel/Squirrel.Windows), [Electron autoUpdater Windows](https://www.electronjs.org/docs/latest/api/auto-updater#msix-packages), [update.electronjs.org MSIX routes](https://github.com/electron/update.electronjs.org#routes))
5. **Linux update story:** no built-in Electron updater; repo signing/Flatpak/AppImage each add maintenance. In-app manual check is honest and low-risk; avoid implementing ad-hoc self-replacing binaries that bypass package manager. ([Electron autoUpdater Linux](https://www.electronjs.org/docs/latest/api/auto-updater#platform-notices), [AppImage updates](https://docs.appimage.org/packaging-guide/optional/updates.html))
6. **Privacy regression risk:** automatic background checks would add recurring network calls, IP exposure, and possibly version/platform fingerprinting; ensure explicit consent/manual check and document in README per AGENTS.md privacy invariant. `update-electron-app` sends User-Agent with app version/platform/arch; no client ID generated. ([update-electron-app source](https://github.com/electron/update-electron-app/blob/main/src/index.ts), [AGENTS.md](AGENTS.md))
7. **Supply-chain risk:** CI secrets available to workflow runs; restrict signing jobs to release tags/protected environment, pin Actions/minimize permissions, never run signing on fork PRs; use short-lived Azure OIDC credentials if possible. ([Electron security](https://www.electronjs.org/docs/latest/tutorial/security), [Forge Windows signing](https://www.electronforge.io/guides/code-signing/code-signing-windows#using-azure-trusted-signing))
8. **Asset naming mismatch risk:** Forge output names may not match update.electronjs.org heuristics (macOS `-mac`/`-darwin`/`-osx` + arch; Windows `-win32`/arch); add a normalization/rename step and verify on a real tag release. ([update.electronjs.org asset naming](https://github.com/electron/update.electronjs.org#asset-naming-convention))
9. **Quit-cleanup regression risk:** `quitAndInstall()` bypasses `before-quit` for windows and calls `app.quit()`; if Null doesn't hook `before-quit-for-update`, session cleanup could be skipped during update restarts, violating "forgets everything when it closes". ([Electron autoUpdater before-quit-for-update](https://www.electronjs.org/docs/latest/api/auto-updater#event-before-quit-for-update))
10. **Fuses/asar integrity:** already enabled; changing signing/packaging order could break integrity hash generation or prevent fuses from being protected by signature; keep packaging order: fuses → ASAR integrity → sign → notarize. ([Electron ASAR integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), [Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses))

---

## 10. Sources

- Electron — `autoUpdater` API (platform notices, macOS/Squirrel.Windows/MSIX, events/methods): https://www.electronjs.org/docs/latest/api/auto-updater
- Electron — Updating Applications (update.electronjs.org, static storage, update server spec, Windows/macOS feed formats): https://www.electronjs.org/docs/latest/tutorial/updates
- Electron — Code Signing (macOS sign+notarize, Windows Authenticode/EV/HSM/Azure Artifact Signing, `@electron/windows-sign`): https://www.electronjs.org/docs/latest/tutorial/code-signing
- Electron — Electron Fuses (fuse behavior, cookieEncryption, ASAR integrity, signed-binary protection): https://www.electronjs.org/docs/latest/tutorial/fuses
- Electron — ASAR Integrity (macOS ≥16 / Windows ≥30, Forge/packager automatic hash): https://www.electronjs.org/docs/latest/tutorial/asar-integrity
- Electron — Security checklist: https://www.electronjs.org/docs/latest/tutorial/security
- Electron Forge — Auto Update guide (update.electronjs.org, static storage, self-hosted servers, macOS signing prerequisite): https://www.electronforge.io/advanced/auto-update
- Electron Forge — GitHub Publisher (auth, auto updating from GitHub): https://www.electronforge.io/config/publishers/github
- Electron Forge — S3 Publisher (static auto-update layout, S3 keys, DMG+ZIP note): https://www.electronforge.io/config/publishers/s3
- Electron Forge — Squirrel.Windows Maker (artifacts, startup events, AppUserModelID, signing config): https://www.electronforge.io/config/makers/squirrel.windows
- Electron Forge — ZIP Maker (macOS static RELEASES.json): https://www.electronforge.io/config/makers/zip
- Electron Forge — DMG Maker (ZIP needed for auto-updates): https://www.electronforge.io/config/makers/dmg
- Electron Forge — deb Maker: https://www.electronforge.io/config/makers/deb
- Electron Forge — RPM Maker: https://www.electronforge.io/config/makers/rpm
- Electron Forge — Flatpak Maker: https://www.electronforge.io/config/makers/flatpak
- Electron Forge — Signing a Windows app (traditional PFX, Azure Trusted Signing setup, `windowsSign`, env vars): https://www.electronforge.io/guides/code-signing/code-signing-windows
- Electron Forge — Signing a macOS app (Developer ID certs, `osxSign`, `osxNotarize` options, API key/app password/keychain): https://www.electronforge.io/guides/code-signing/code-signing-macos
- update-electron-app — README (requirements, defaults, options, asset FAQ, release states): https://github.com/electron/update-electron-app
- update-electron-app — source (`src/index.ts`, platform gates, User-Agent, feed URLs, static `RELEASES.json`): https://github.com/electron/update-electron-app/blob/main/src/index.ts
- update.electronjs.org — README (routes, asset naming conventions, MSIX): https://github.com/electron/update.electronjs.org
- Squirrel.Mac — README (server JSON format, static JSON format, sha256/size/delta verification, no downgrade): https://github.com/Squirrel/Squirrel.Mac
- Squirrel.Windows — README (NuGet-based installer/updates, project maintenance note): https://github.com/Squirrel/Squirrel.Windows
- @electron/notarize — README (prerequisites, API key vs app password, keychain, stapler validation): https://github.com/electron/notarize
- AppImage — Making AppImages updateable (zsync/AppImageUpdate, UX/privacy golden rules, signature caveat): https://docs.appimage.org/packaging-guide/optional/updates.html
- Null repo — `AGENTS.md` (commit/release rules, privacy invariant, secrets names): `AGENTS.md`
- Null repo — `forge.config.ts`, `.github/workflows/release.yml`, `package.json`, `src/main.ts`: repository files at `origin/main` (`a6da8dd`)
