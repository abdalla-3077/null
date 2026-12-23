# Tor-style hardening primitives in Electron 44 / Chromium 152

- **Ticket:** [#12](https://github.com/abdalla-3077/null/issues/12) — "Research Tor-style hardening primitives in Electron: fingerprinting, tracker blocking, network privacy"
- **Date:** 2026-12-23
- **Repo baseline:** `abdalla-3077/null` commit `a6da8dd29f60bd26674de925e0f44f0c42886290` (`origin/main`)
- **Runtime baseline:** Electron `44.4.5` (resolved in `package-lock.json`) on Chromium `152.0.7977.130`, Node `v24.21.0` [E1][E2]
- **Scope exclusions:** auto-update/signing (separate ticket), building an actual Tor network/anonymity proxy, and any app-code changes.

## TL;DR — Recommendation

1. **Electron 44 can implement a meaningful "Tor-style" hardening layer, but not Tor Browser's RFP.** Chromium/Electron has no documented equivalent of Gecko's `privacy.resistFingerprinting` patches, no font-system whitelist, no native canvas/audio fingerprint override, and no Electron `declarativeNetRequest` API. JS/CDP monkey-patching is feasible but detectable and weaker than engine-level patches.
2. **Adopt a Tor-like two-tier model: Standard (default) + Strict.**
   - **Standard** should be Tor-Standard-like on content (JS/media/WebGL enabled) plus always-on, low-breakage privacy defaults: uniform UA *and* Client Hints matching Chromium 152, per-tab in-memory sessions, `clearData()` wipe, all-session permission handlers that deny unknown permissions by default, WebRTC `disable_non_proxied_udp`, tracker/ad blocking with a compiled subset of EasyList/EasyPrivacy, and DoH in `automatic` mode.
   - **Strict** should approximate **Tor Safer**, not Tor Safest: JavaScript only on HTTPS (with per-site allowlist), media click-to-play, WebGL off, uniform UTC/en-US/hardwareConcurrency/screen bucket, canvas/audio readback noise or blanking, strong font/remote-font restrictions, DoH `secure`, QUIC disabled, local-network/loopback access denied, and all optional permissions auto-denied. Tor **Safest**-style "JS off everywhere + images off" should be a third "Maximum" preset later, because it breaks most modern sites.
3. **Tor's anti-fingerprinting is uniform, not per-visit randomized.** The Tor design document explicitly prefers uniformity over randomization: randomization is hard to evaluate, can provide false confidence, and unless exhaustive can become its own fingerprint [T1]. Per-session random values are *not* an RFP substitute; use fixed, popular, internally consistent values.
4. **Do not rely on `chrome.declarativeNetRequest` in Electron.** Electron's documented extension support lists `chrome.webRequest` (and a subset of other APIs) but not `chrome.declarativeNetRequest`, and `Session` exposes `webRequest`, not DNR [E4][E9]. Build blocking on `session.webRequest` with a precompiled domain/URL index; do not linearly scan EasyList's ~59k network rules on every request [F1].
5. **Fix two concrete gaps found in current Null:**
   - `CHROME_VERSION = '144.0.0.0'` in `src/shared/config.ts` while Electron 44.4.5 ships Chromium `152.0.7977.130` [E1]; and `webContents.setUserAgent()` alone does not update Client Hints (`userAgentMetadata` is a CDP field) [C3].
   - Cleanup is only wired to `window-all-closed` and is skipped on macOS; Electron emits `will-quit` (not `window-all-closed`) for `Cmd+Q`/`app.quit()` [E8]. In-memory tab sessions disappear on process exit anyway, but the default session/persistent state and legacy page cleanup may not run. Hook `before-quit`/`will-quit` with async cleanup.

## Current Null baseline (commit `a6da8dd`)

| Area | Present in Null | Gap / implication |
|---|---|---|
| Tab views | `WebContentsView` with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, ephemeral `partition: null-tab-${id}` (`src/main/tab-manager.ts` `createTab`) | Good baseline. Non-`persist:` partitions are in-memory sessions [E4]. No webRequest blocking, no WebRTC IP policy, no CDP overrides, no strict prefs (`webgl`, `javascript`, `images`, `autoplayPolicy`, `safeDialogs`, `spellcheck`, `enableWebSQL` left at Electron defaults) [E3]. |
| Main window | `BrowserWindow` with preload, `contextIsolation`, `sandbox`, `nodeIntegration: false`; default session (`src/main/window-manager.ts`) | Default session is persistent per Electron docs [E4]; cleanup depends on `window-all-closed` (see below). Default prefs leave `webgl`, `autoplayPolicy`, `safeDialogs`, `spellcheck`, `enableWebSQL` at defaults [E3]. |
| New windows / webview | `app.on('web-contents-created')` denies `will-attach-webview` and all `setWindowOpenHandler` (`src/main.ts`) | Good security invariant; keep. |
| Permissions | `attachPermissionHandlers` prompts for media/geolocation/notifications/clipboard-read/midi/display-capture; unknown/other permissions denied; `setPermissionCheckHandler` checks remembered answer or false (`src/main/permissions.ts`) | Only attached to tab sessions. The AI panel (`partition: 'null-ai'`) and default session do not get these handlers; `setDisplayMediaRequestHandler` is not installed. Electron forwards all Chromium permission types, including `local-fonts`, `local-network`, `loopback-network`, `storage-access`, etc. [E4]. |
| UA | `webContents.setUserAgent()` from 7 user-selectable `DEVICE_PROFILES`; hardcoded `Chrome/144.0.0.0` (`src/shared/config.ts`, `src/main/tab-manager.ts`) | Version mismatch with bundled Chromium 152; `setUserAgent` does not mention Client Hints; user-selectable OS/device spoofing increases uniqueness (Tor explicitly warns against offering OS choice) [T3]. |
| HTTPS | App-level `upgradeUrl()` for `httpsOnly`, local-network bypass, `did-fail-load` fallback to HTTP (`src/main/tab-manager.ts`) | Reasonable HTTPS-first approximation; Electron has no documented built-in HTTPS-first session API. Local-network bypass is an intentional usability exception but is also a localhost/LAN fingerprinting path (Tor proxies/blocks local addresses) [T1]. |
| Storage / clear | Per-tab in-memory partitions; `clearTabsSessionData()` calls `clearStorageData` + `clearCache` + `clearHostResolverCache`; `clearPrivacyData()` also clears default session and AI panel; `cleanupOnQuit()` on `window-all-closed` (`src/main/privacy-manager.ts`, `src/main/tab-manager.ts`, `src/main.ts`) | `clearStorageData` is less thorough than Electron 44's `clearData()` [E4]; list omits `filesystem`/`shadercache` (though cache clear may cover some). Quit event gap: `window-all-closed` is skipped for `Cmd+Q`/`app.quit()`, which emit `will-quit` [E8]; macOS `window-all-closed` handler does nothing. |
| Network | No `setProxy`, `configureHostResolver`, DoH config, WebRTC policy, or QUIC/HTTP2 flags | Entire network privacy layer is unimplemented in app code. |
| Security modes | `httpsOnly`, warnings, device profile only (`src/shared/types.ts`) | No Standard/Strict mode setting; some prefs are creation-time `webPreferences` and will need view recreation or CDP runtime toggles. |

## Feasibility matrix

Legend: **Breakage** = risk of site/functionality breakage; **Std** / **Strict** = recommended behavior in each Null mode.

### A. Fingerprinting / browser surface

| Feature | Electron 44 / Chromium 152 primitive | Feasibility & robustness | Breakage | Std | Strict |
|---|---|---|---|---|---|
| User-Agent string | `webContents.setUserAgent(ua)` / `session.setUserAgent(ua, acceptLanguages)` [E6][E4] | High for the string itself, but string-only spoofing is inconsistent with UA-CH, TLS, and JS feature detection. Use one fixed value matching actual Chromium major. | Low | Uniform Chromium-152 UA per OS; remove free-form OS/device choice (or mark as advanced warning) [T3] | Same + fixed `Accept-Language` (`en-US,en`) |
| Client Hints / UA-CH | CDP `Emulation.setUserAgentOverride` with `userAgentMetadata` (required for Client Hint headers) [C3] | Medium-high native override; needs CDP attach and metadata consistent with UA/platform. | Low | Yes, coherent with UA | Yes |
| `hardwareConcurrency` | CDP `Emulation.setHardwareConcurrencyOverride` [C3] | High native override. | Low | Fixed popular value (e.g. 4) | Fixed (e.g. 2 or 4), same for all users |
| `navigator.deviceMemory` | No CDP override in protocol JSON; requires JS injection via `Page.addScriptToEvaluateOnNewDocument` [C3] | Low-medium: JS getter patch is detectable; no native API. | Low | Optional/leave | Patch to fixed value via injected script |
| Screen / window / DPR | CDP `Emulation.setDeviceMetricsOverride` (screen dims, inner/outer size, DPR, media queries) [C3]; window sizing via Electron `screen`/`BrowserWindow` | Native override works, but must be consistent across CSS media queries, screen, and actual view bounds. Tor-style letterboxing requires UI/rendering work (margins/buckets). | Medium-high (responsive layout, canvas coords, input) | Leave physical layout; document dimensions as a known leak | Bucketed/letterboxed viewport (multiple of 200x100) + DPR 1 + matching screen override; reapply on resize [T1][T3] |
| Timezone | CDP `Emulation.setTimezoneOverride` [C3] | High native override. | Low-medium (clocks/calendars) | Follow OS (or UTC for privacy-first default; trade-off) | `UTC` |
| Locale | CDP `Emulation.setLocaleOverride`; `session.setUserAgent(ua, acceptLanguages)`; `--lang` switch [C3][E4][E11] | High via CDP; global `--lang` affects whole app. | Low-medium | Fixed `en-US` Accept-Language; OS locale otherwise | `en-US` locale + Accept-Language |
| Canvas readback | No native Electron/CDP canvas override. Use `Page.addScriptToEvaluateOnNewDocument` to patch `HTMLCanvasElement.toDataURL`/`getImageData`/`toBlob`, or offscreen contexts; or restore Tor behavior (blank/white unless allowed) [C3][T1] | Low-medium robustness: JS-visible patch, bypassable/detectable (prototype/descriptor/toString checks; WebGL readback separate unless WebGL disabled). Native Gecko patch is unavailable. | Medium-high (maps, charts, image editors, CAPTCHA, canvas apps) | Leave enabled; optionally block readback for cross-site subframes only | Patch readback to uniform blank/noise + per-site allow; disable WebGL too |
| WebGL | `webPreferences.webgl: false` at view creation [E3]; or injected mask over `getParameter`/`getSupportedExtensions` | Disabling is clean/native but static per view; masking via JS is weaker. No native CDP WebGL spoof. | Medium (masking) / high (disabled) | Mask `UNMASKED_VENDOR_WEBGL`/`RENDERER` + reduce extensions via script? (assess detection/usability) | `webgl: false` (recreate view) |
| WebAudio / audio fingerprint | No native toggle. Inject patch over `AudioContext`/`OfflineAudioContext`/`AnalyserNode`/`AudioBuffer` via CDP pre-script | Low-medium: JS patch detectable; media playback (`<audio>`/`<video>`) unaffected if only WebAudio objects are touched. | Low-medium (WebAudio apps, games) | Off | Add uniform perturbation or zeroed buffers; block fingerprinting probes |
| Fonts | `webPreferences.defaultFontFamily` only sets generic CSS families [E3]; `local-fonts` permission can be denied [E4]; no `font.system.whitelist` equivalent. Block remote fonts with `webRequest` or injected CSS. | Low for Tor-grade: CSS/JS can still probe OS fonts via layout/font metrics and `document.fonts.check`. Tor bundles a font whitelist via Firefox patches [T1]; Electron cannot match without engine/bundling work. | Medium-high if blocking remote fonts/icon fonts | Deny `local-fonts`; keep system fonts | Deny `local-fonts`, block `resourceType: 'font'` or limit remote fonts; document residual system-font leak |
| JavaScript | `webPreferences.javascript: false` at creation [E3]; CDP `Emulation.setScriptExecutionDisabled` for runtime toggling [C3] | High (native), but per-site allowlist needs runtime toggle or view recreation. | Medium (non-HTTPS only) / high (all sites) | On (HTTPS-first already) | Tor Safer-style: off on HTTP, allow on HTTPS with per-site allowlist; optional "Safest" preset = off by default |
| Images / media autoplay | `webPreferences.images: false`, `webPreferences.autoplayPolicy: 'document-user-activation-required'` [E3]; `setAudioMuted` [E6] | Native; click-to-play policy is straightforward. | Low (autoplay) / high (images off) | `autoplayPolicy: 'document-user-activation-required'` (recommended) | Click-to-play enforced; optional images-off only in a future Maximum preset |
| Plugins / MIME / WebSQL / spellcheck / dialogs | `plugins` default false, `webviewTag` default false [E3]; `enableWebSQL: false`, `spellcheck: false`, `safeDialogs: true`, `disableDialogs: true` [E3] | Native low-risk hardening. Spellchecker can download dictionaries from Chromium CDN unless disabled/overridden [E4]. | Low-medium (spellcheck UX, dialogs) | `enableWebSQL:false`, `safeDialogs:true`, `spellcheck:false` on remote tabs | Same + `disableDialogs:true` |
| Permissions / device enumeration | `setPermissionRequestHandler` + `setPermissionCheckHandler` + `setDisplayMediaRequestHandler` [E4] | Native, complete if handlers attached to every session. Electron lists ~40 permission types including sensors/HID/USB/serial/local-network [E4]. | Medium (camera/video calls) | Attach handlers to all sessions (incl. AI panel/default); prompt for explicit list, deny unknown | Auto-deny all prompts except maybe fullscreen/pointer lock; deny `local-network`/`loopback-network` |
| WebRTC local IP | `webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')` [E6] | Native and documented: "Does not expose public or local IPs"; WebRTC only uses TCP unless proxy supports UDP [E6]. Tor disables WebRTC entirely [T1]; Electron has no documented complete WebRTC-disable pref. | Low-medium (WebRTC apps needing UDP) | Apply to every WebContents | Same + deny media/display capture; optionally block WebRTC via script for maximum |
| Timing / JIT / WebAssembly | No per-view Electron/CDP toggle found; Tor disables JIT/WASM via Gecko prefs/NoScript [T4]. `--js-flags` is global and experimental [E11]. | Low/infeasible per-tab without global engine flags; not recommended for first implementation. | High if global | Not mitigated | Document residual gap; do not promise Tor parity |

### B. Tracker / ad blocking

| Feature | Electron 44 / Chromium 152 primitive | Feasibility & robustness | Breakage | Std | Strict |
|---|---|---|---|---|---|
| Network blocking | `session.webRequest.onBeforeRequest(filter, listener)` with `{cancel: true}`; filter supports URL match patterns and resource types (`mainFrame`, `script`, `image`, `xhr`, `font`, `media`, `webSocket`, ...) [E5][E14] | High feasibility. Only the **last** attached listener per event is used; attach once per session and dispatch inside it [E5]. Since Null creates one session per tab, either attach in `app.on('session-created')` or when creating each tab. | Low-medium (false positives, anti-adblock) | Curated EasyList/EasyPrivacy subset (hostname + path + resource type, exceptions) | Same + stricter third-party tracker/privacy lists |
| `declarativeNetRequest` | Not exposed in Electron `Session`; Electron extension support documentation lists `chrome.webRequest` but not `chrome.declarativeNetRequest`; Electron says full Chrome extension compatibility is a non-goal [E4][E9] | Not available without loading a Chrome extension and even then DNR is not in the documented supported APIs. Do not design around it. | — | No | No |
| Filter-list format | EasyList is Adblock Plus-compatible network + cosmetic filters; current `easylist.txt` (2026-12-23) is 2.2 MB, 84,673 lines, 84,395 rules: 59,430 network, 24,965 cosmetic (counts computed from the fetched list) [F1] | Parsing a subset is feasible; full uBlock syntax is large (`$third-party`, `$domain=`, exceptions, redirects, scriptlets, procedural cosmetic filters) [F3]. Need a compiled matcher. | Low-medium | Ship curated hostname/network subset; compile to domain-indexed maps and token sets | Same + optional EasyPrivacy + larger subset |
| Cosmetic filtering | `webContents.insertCSS(css)` (returns key; apply after load/navigation) [E6]; or inject style via CDP pre-script | Plain CSS cosmetic filters feasible; procedural `:has-text`/scriptlets need JS injection (detectable, higher breakage) [F3]. | Low (CSS hiding) / medium-high (scriptlets) | Plain CSS cosmetic filters from list, per-origin scoped | Same + limited scriptlets? (not recommended initially) |
| Performance | `webRequest` listener runs in main-process JS for matching requests; filter callback per request [E5]. uBlock notes pure hostname filters are most efficient; pattern filters need tokenization/narrowing [F3]. Chrome DNR docs also note rule-evaluation overhead and impose limits (≥30k static rules, 1k regex) [C4]. | With 59k network rules, linear regex scan is not acceptable. Use: compile `||domain^` to suffix-host hash/set; separate generic pattern tokens; precompute `urls` filter? (match patterns are coarse); evaluate exceptions first; cache decisions; measure with main-process timings. | Medium (CPU if naive) | Precompiled hostname set + token index; block first, allow/exception list; cap/curate list | Same with larger list and regular update path |
| Licensing / updates | EasyList is dual-licensed GPLv3+ / CC BY-SA 3.0 [F2] | Bundling a list has attribution/share-alike implications in an MIT repo; plan license notice or runtime user-fetched list with attribution. | Low | Curated/derived list with attribution; document update policy | Same |

### C. Cookies and storage

| Feature | Electron 44 mechanism | Feasibility & robustness | Breakage | Std | Strict |
|---|---|---|---|---|---|
| Session-per-tab isolation | `partition: 'null-tab-${id}'` (non-`persist:` => in-memory session) [E4]; already in Null | Native, strong across tabs. Within one tab, all navigations still share that tab's cookie jar. | Low | Keep | Keep |
| Third-party cookie blocking | No documented Electron `Session`/`WebPreferences` toggle. Options: (a) `webRequest.onBeforeSendHeaders` strip `Cookie` on cross-site requests using `initiatorOrigin`/resource metadata; (b) `onHeadersReceived` strip `Set-Cookie`; (c) experimental CDP `Network.setCookieControls({enableThirdPartyCookieRestriction:true})`, page reload required; (d) `cookies.on('changed')` + `cookies.remove` (racy) [E5][E6][C3] | Medium: header stripping is deterministic but must define same-site/first-party correctly and handle redirects/frames; CDP option is experimental. Chromium storage partitioning is already on by default since Chrome 115 [C5], but that partitions storage and does not equal blocking all third-party cookies. | High for SSO/embedded auth/payment iframes | Leave 3P cookies allowed within a tab (session ends on close) or offer opt-in blocking | Block 3P cookies via header filtering or CDP; add per-site exception UI |
| Storage clearing | `ses.clearStorageData([options])` supports cookies/filesystem/indexdb/localstorage/shadercache/serviceworkers/cachestorage [E4]; `ses.clearData([options])` is documented as **more thorough**, supports types (backgroundFetch, cache, cookies, downloads, fileSystems, indexedDB, localStorage, serviceWorkers, webSQL), origins/excludeOrigins, `originMatchingMode` [E4] | Native. Prefer `clearData()` default/all types for wipe; cookie origin filtering deletes at registrable-domain level (documented) [E4]. | Low | Upgrade `clearTabsSessionData`/quit wipe to `clearData()` + `clearCache()` + `clearHostResolverCache()` | Same |
| Clear-on-exit | Hook `before-quit`/`will-quit`; `window-all-closed` does not fire for `Cmd+Q`/`app.quit()` [E8] | Native. Ensure async wipe completes (preventDefault -> await -> `app.quit()`) and cover every session including default + AI panel. In-memory tab sessions are process-lifetime only [E4], but default session is persistent [E4]. | Low | Fix lifecycle hook; clear all sessions | Same |
| Cache-free sessions | `session.fromPartition(partition, { cache: false })` must be set before session is first used [E4]; or global `--disable-http-cache` [E11] | Native. Good for privacy; may slow repeat loads. | Low | Optional / keep session cache in memory | Disable cache or set `cache:false` |
| `document.cookie` / partition storage | CDP `Emulation.setDocumentCookieDisabled` (experimental), `Network.setCookieControls` (experimental) [C3]; not in Electron public API | Experimental; avoid relying on alone. | Medium | No | Optional defense-in-depth with test coverage |

### D. Network privacy

| Feature | Electron 44 mechanism | Feasibility & robustness | Breakage | Std | Strict |
|---|---|---|---|---|---|
| DNS-over-HTTPS | `app.configureHostResolver({ secureDnsMode: 'off'\|'automatic'\|'secure', secureDnsServers: [...], enableBuiltInResolver })`; call after `ready` [E8] | First-class, native. Default is `automatic` (DoH first if available, insecure fallback) [E8]. In `secure` mode only DoH is used; docs recommend supplying servers in case system config has no DoH provider [E8]. Also `session.resolveHost` has per-request `secureDnsPolicy` [E4]. | Low (captive portals/local resolvers) | `automatic` (or explicit provider list) | `secure` with explicit provider(s); document provider trust/choice |
| Proxy | `session.setProxy({ mode, proxyRules, proxyBypassRules, pacScript })`; supports `socks5://` and scheme-specific rules; call `ses.closeAllConnections()` after change to avoid pooled sockets reusing old proxy [E4][E12]. `app.setProxy` only affects sessionless/utility/internal requests [E8]. | Native per-session. Useful for user-configured SOCKS/HTTP proxy; not a Tor implementation. Ensure bypass rules do not silently expose local/LAN if strict. | Low-medium (proxy auth/support, PAC) | Optional user proxy setting per session (or default session) | Same + require proxy use? / close connections on change |
| WebRTC IP leak | `webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')`; `setWebRTCUDPPortRange` [E6] | Native documented anti-leak policy; default policy exposes public and local IPs [E6]. Tor disables WebRTC entirely [T1]. | Low-medium | Apply policy to every WebContents | Same + deny media/display capture |
| QUIC / HTTP/3 | Chromium 152 `net/base/features.cc` has `kTryQuicByDefault` enabled by default [C1]; Chromium flag metadata lists `enable-quic` [C2]. Electron exposes Chromium flags through `app.commandLine.appendSwitch` and documents `--enable-features`/`--disable-features` style flags [E11] | Feasible globally with `--disable-features=TryQuicByDefault` (test exact flag against bundled Chromium 152); global, requires restart. Also `--disable-http2` is an Electron-documented switch [E11]. | Low-medium (perf/latency; HTTP/3-only sites rare) | Leave QUIC/HTTP2 on | Disable QUIC globally (and optionally HTTP/2 for fewer protocol differences) |
| HTTPS-first | Current Null app-level upgrade (`httpsOnly`) with failed-upgrade fallback (`src/main/tab-manager.ts`); Electron docs do not expose a first-class HTTPS-First session API; Chromium has `https-first-*` / `https-upgrades` flags in metadata [C2] | App-level upgrade is workable and already implemented; Chromium flags are internal/expiring and not documented as stable Electron API [C2]. | Low (local HTTP exceptions already exist) | Keep existing upgrade + fallback | Keep upgrade, tighten fallback (warn/deny after failure, per-site exception) |
| Local host / LAN access | Electron 44 permission types include `local-network`, `loopback-network` [E4]; `webRequest` can block URL/host patterns; `isLocalNetworkInput()` currently allows local HTTP (`src/shared/config.ts`) | Medium: local-network permission API is newer Chromium behavior; explicit `webRequest` blocking of private IP literals/hostnames is deterministic. Tor forces localhost/LAN through proxy and blocks it [T1]. | Medium-high (local dev servers, routers, intranet) | Allow + prompt where Chromium asks | Deny `local-network`/`loopback-network`; optionally block private IPs via webRequest with explicit allowlist |
| DoH provider notes | `secureDnsServers` accepts RFC 8484 templates [E8] | Provider choice is a trust decision (Cloudflare/Google/Quad9/custom); docs note some providers auto-upgrade even without server list [E8]. With a proxy, verify whether DNS is resolved by proxy or locally; `configureHostResolver` controls Chromium's resolver, not remote proxy resolution [E8][E12]. | Low | User-selectable provider / system automatic | Fixed documented provider(s) or user-configured; avoid silent fallback |

## Anti-fingerprinting: uniform vs randomization, and how to inject

### Uniformity is the Tor model

Tor's design document rejects per-visit randomization as the primary strategy:

- "so far striving for uniformity has generally proved to be a better strategy for Tor Browser" [T1]
- incomplete randomization "may also provide a false sense of security"; sophisticated fingerprinters can ignore or average randomized values [T1]
- randomization adds performance cost and, if imperfect, "might introduce a new fingerprinting vector" [T1]

Tor also states that user-configurable privacy knobs are the most severe fingerprinting source and discourages fine-grained customization [T1]. Current Null's user-selectable `deviceProfile` (Windows/macOS/Linux/iPhone/iPad/Android) conflicts with this: Tor deliberately does not let users choose an OS to spoof because "any option to choose would only make them more unique" [T3]. Recommendation: default to one uniform platform profile matching the actual OS/Chromium major, or clearly mark alternate profiles as an advanced feature that reduces blending.

### Injection path in Electron

- **Preload scripts are not enough for page-world overrides when `contextIsolation: true`**: Electron documents that the preload runs in a separate JS context invisible to the loaded page [E3]. Null must keep `contextIsolation: true` (security invariant in `AGENTS.md`).
- **Use CDP `Page.addScriptToEvaluateOnNewDocument`** via `webContents.debugger`: the protocol description is "Evaluates given script in every frame upon creation (before loading frame's scripts)" [C3]. Electron exposes `webContents.debugger.attach()/sendCommand()` [E7].
- **Prefer native `Emulation.*` overrides where they exist**: `setUserAgentOverride` (with `userAgentMetadata`), `setTimezoneOverride`, `setLocaleOverride`, `setHardwareConcurrencyOverride`, `setDeviceMetricsOverride`, `setGeolocationOverride`, `setTouchEmulationEnabled`, `setDisabledImageTypes`, `setSensorOverrideEnabled` [C3]. These are harder to detect than JS getter monkey-patches.
- **Use JS injection only for gaps** (canvas, WebAudio, WebGL strings, deviceMemory, font probing): it is detectable via prototypes/descriptors/`toString`/timing and can be bypassed by workers or new APIs unless the script covers workers/subframes too.
- **Debugger detach caveat**: Electron's `debugger` emits `detach` when DevTools is invoked for the attached WebContents [E7]. Null has an in-app DevTools dialog; any CDP-based protections must reattach/reapply after DevTools closes, or be designed so opening DevTools cannot silently disable hardening.
- **`executeJavaScript` is not a substitute**: it evaluates code in the page [E6] but does not have the documented pre-script guarantee of `Page.addScriptToEvaluateOnNewDocument` [C3]. Do not use it for fingerprint overrides.
- **Static `webPreferences` caveat**: `javascript`, `webgl`, `images`, `plugins`, `webviewTag` are set when the `WebContentsView` is created [E3]. Toggling Standard/Strict or adding a per-site JS/WebGL allowance either recreates the tab view (preserve URL, zoom, pinned state, history if possible) or uses CDP runtime toggles (`Emulation.setScriptExecutionDisabled` [C3]) for JS only. Plan state migration in the implementation ticket.

### What Electron cannot match from Tor RFP

- **Engine patches**: Tor's Gecko patches cover canvas permission prompts/white data, font whitelisting (`font.system.whitelist`), screen/window spoofing, keyboard layout, timing normalization, WebGL capability minimization, and more [T1]. Chromium/Electron exposes no `privacy.resistFingerprinting` equivalent in the docs reviewed; Electron's `WebPreferences` only exposes coarse toggles (`javascript`, `images`, `webgl`, `defaultFontFamily`, etc.) [E3].
- **Full WebRTC disable**: Tor disables `media.peerconnection`/`media.navigator` [T1]; Electron documents IP-handling policy, not a complete kill switch [E6]. `disable_non_proxied_udp` prevents IP exposure but WebRTC APIs remain present.
- **System font isolation**: Tor bundles/restricts fonts [T1]; Electron has `defaultFontFamily` only [E3].
- **Per-tab JIT/WASM controls**: Tor turns off JIT/native regexp/asm.js/WASM via prefs/NoScript at Safer/Safest [T4]; no per-view Electron toggle was found (global `--js-flags` is experimental/global [E11]).
- **Native canvas/audio defense**: Tor patches canvas (blank unless permitted) [T1]; Electron requires detectable JS patches unless WebGL/JS is disabled.

These limits should be stated in UI/docs; do not market Null's Standard/Strict as equivalent to Tor Browser's RFP.

## Tracker / ad blocking feasibility details

1. **No DNR in Electron.** `Session` API documents `webRequest` and no `declarativeNetRequest`; Electron's Chrome Extension Support lists `chrome.webRequest` (all features) and explicitly says full Chrome extension compatibility is a non-goal, with only the listed APIs supported [E4][E9]. Chrome's DNR API itself is declarative, browser-evaluated, and has rule limits because of evaluation overhead (≥30,000 guaranteed static rules, max 1,000 regex rules per ruleset, etc.) [C4]; none of that API surface is exposed in Electron's main-process `Session`.
2. **Use `session.webRequest.onBeforeRequest`** [E5]:
   - Attach a single listener per session (only the last listener is used [E5]).
   - Null creates per-tab sessions (`null-tab-${id}`), so register in `app.on('session-created')` like `registerNullProtocol()` does (`src/main/null-protocol.ts`) and also for `defaultSession`/`null-ai`.
   - Filter with `WebRequestFilter` (`urls`, `excludeUrls`, `types`) where possible [E14]; inside the listener, parse host once and look up an indexed rule set.
   - Return `callback({ cancel: true })` for blocks; call callback promptly to avoid delaying requests.
3. **Filter-list parsing** [F1][F3]:
   - EasyList 2026-12-23: 59,430 network rules and 24,965 cosmetic rules in 2.2 MB; includes third-party/resource options, exceptions (`@@`), and site-specific rules.
   - Start with a curated subset of high-confidence network rules: `||domain^` hostname blocks, simple wildcard path blocks, `$script/$image/$third-party` options, and `@@` exceptions; ignore `$redirect`, `$csp`, `$removeparam`, and procedural/scriptlet cosmetic filters initially.
   - Compile rules at build/startup into:
     - exact/suffix hostname map for `||domain^` (O(label count) lookup),
     - token→pattern list for non-host patterns (tokenized as uBlock recommends [F3]),
     - exception/allow list checked first.
   - Do **not** run 59k regexes per request.
4. **Cosmetic filtering**:
   - Generate CSS per site from generic + domain-specific `##selector` rules and hide elements with `webContents.insertCSS` [E6]. Reapply after navigation; `insertCSS` returns a key for `removeInsertedCSS` [E6]. This is page CSS and can break sites if selectors are too broad/false-positive.
   - Procedural filters (`:has-text`, `:upward`, etc.) and scriptlets require JS injection; skip them in the first version [F3].
5. **Performance expectations**:
   - Main-process JS callback per matching request has real overhead; measure with a synthetic page and Electron main-process timings. Keep the matcher allocation-light (parse host without `new URL` if possible; avoid regex for hostname set).
   - Blocking ads/trackers reduces page network/CPU load, which often offsets callback overhead, but verify on low-end hardware.
   - Consider blocking only high-confidence tracker/ad domains in Standard and offering full list in Strict; track exception UX.
6. **Licensing**: EasyList is GPLv3+/CC BY-SA 3.0 [F2]. If bundling, include attribution and comply; alternatively ship own curated list or user-supplied lists downloaded at runtime with clear attribution. Note this only affects list distribution, not parsing code.

## Cookie / storage hardening details

- **Per-tab ephemeral sessions already provide strong baseline**: non-`persist:` partitions are in-memory [E4], so cookies/storage live only for process lifetime. However, within a tab all navigations share the session, and third-party iframes share the tab's cookie jar unless blocked/partitioned.
- **Replace/upgrade wipe logic**:
  - `clearStorageData()` clears only the listed storage types and is documented as less thorough than `clearData()` [E4].
  - Use `ses.clearData()` (default clears all data; or explicit dataTypes) for all sessions; keep `clearCache()`/`clearHostResolverCache()` where needed. Note origin-filtered cookie clearing deletes at registrable-domain level [E4].
  - Consider `session.fromPartition(partition, { cache: false })` for remote tab sessions to avoid disk cache, but note options must be fixed before first use [E4].
- **Third-party cookies**:
  - Chromium 152 inherits Chromium's Storage Partitioning (enabled by default since Chrome 115) [C5], which isolates third-party storage by top-level site, but Electron docs expose no third-party cookie block toggle.
  - Practical Electron paths: strip `Cookie`/`Set-Cookie` on cross-site requests via `webRequest.onBeforeSendHeaders`/`onHeadersReceived` [E5], with correct site comparison and exception list; or use experimental CDP `Network.setCookieControls` with reload [C3]. Header stripping is more transparent/testable; test iframe logins, OAuth, payments, embedded media.
  - Cross-reference session-isolation research for site-scoped sessions; if that lands, 3P cookie blocking becomes less critical and per-tab navigation leakage is reduced.
- **Clear-on-exit correctness**:
  - Current `cleanupOnQuit()` is triggered from `window-all-closed`, which Electron does not emit for `Cmd+Q`/`app.quit()`; those emit `will-quit` [E8].
  - Implement `before-quit` with `event.preventDefault()`, await `cleanupOnQuit()`, then call `app.quit()` again with a guard; also handle `will-quit` as a last resort. This guarantees persistent default-session state and internal pages are wiped on all platforms.
- **Permissions parity**: attach permission handlers to every session (`defaultSession`, tab sessions, `null-ai`) via `session-created`; add `setDisplayMediaRequestHandler` deny/handle path; Strict denies `local-network`/`loopback-network`/`local-fonts`/sensors/etc. by default [E4].

## Network privacy notes

- **DoH** is first-class via `app.configureHostResolver` [E8]. Default `automatic` tries DoH then falls back; `secure` forbids fallback and requires DoH server templates if system config lacks one [E8]. Call after `ready`. For Strict, configure explicit RFC 8484 template(s), and document provider trust. If a proxy is configured, verify whether hostnames resolve at proxy or via Chromium DoH; `configureHostResolver` configures Chromium's resolver, while `session.setProxy` configures proxy routing [E8][E12].
- **Proxy** per session with `ses.setProxy()`; after proxy changes call `ses.closeAllConnections()` to avoid reusing pooled sockets through the old proxy [E4]. `ProxyConfig` supports `fixed_servers`, `pac_script`, `auto_detect`, `system`, `direct`, `proxyRules` with `http`/`https`/`ftp`/`socks`, and `proxyBypassRules` [E12]. `app.setProxy` is only for requests without an associated Session (utility/internal) [E8]. Ensure bypass rules don't expose local addresses if Strict blocks LAN.
- **WebRTC**: default policy exposes public and local IPs; `disable_non_proxied_udp` prevents both and restricts to TCP unless proxy supports UDP [E6]. Apply in `web-contents-created` globally so tab views and AI panel are covered. Optionally set `setWebRTCUDPPortRange`; deny media/display-capture permissions in Strict.
- **QUIC/HTTP2**: Chromium 152 enables QUIC by default (`TryQuicByDefault` ENABLED_BY_DEFAULT) [C1]; Electron exposes Chromium feature flags through `app.commandLine` [E11]. Strict can pass `--disable-features=TryQuicByDefault` before `ready` (verify exact feature string with bundled Chromium 152) and optionally `--disable-http2` (documented Electron switch) [E11]. Global restart required.
- **HTTPS-first**: keep Null's app-level upgrade/fallback; local-network HTTP bypass should be documented and, in Strict, replaced with a prompt/deny unless allowlisted. Chromium's `https-first-*`/`https-upgrades` flags appear in flag metadata [C2], but are internal/expiring browser flags, not a documented Electron session API; don't depend on them.
- **Local network / localhost**: Tor sends localhost/LAN through proxy and blocks access to avoid open-port/LAN fingerprinting [T1]. Electron 44 permission types expose `local-network`/`loopback-network` [E4]; Strict can deny them and optionally block private IP literals in `webRequest`, with an explicit local-development allowlist. Standard should keep local access usable (existing behavior).
- **Provider/DNS leak checklist** (derived from the APIs above):
  1. DoH mode is `secure` or explicit `automatic` provider list; no silent insecure fallback in Strict [E8].
  2. Proxy changes close old pooled connections [E4].
  3. WebRTC policy applied to every WebContents [E6].
  4. QUIC disabled if UDP transport/protocol difference is undesirable [C1].
  5. Local-network/loopback permission denied in Strict [E4].
  6. Host resolver cache cleared on wipe [E4].

## Security levels: Tor matrix and proposed Null Standard/Strict

### Current Tor Browser levels (primary source: current `SecurityLevel.sys.mjs` + manual)

Tor Browser's security levels change content/engine restrictions; fingerprinting defenses like letterboxing/UA spoofing/canvas extraction protection apply independently of the level (Tor design/fingerprinting docs) [T1][T3]. Current levels are defined in `SecurityLevel.sys.mjs` (`kSecuritySettings`, NoScript capability arrays) [T4] and documented in the Tor Browser manual [T2]. Changing level requires restarting Tor Browser [T2].

| Tor level | Slider index [T4] | JavaScript / engine | Media / WebGL / fonts / other | Known breakage [T2] |
|---|---|---|---|---|
| **Standard** | 4 (`low`) | JS on; JIT (`ion`, `baselinejit`, `native_regexp`) on; asm.js off; WASM allowed via NoScript max capabilities | All NoScript capabilities on all sites (including media, WebGL, fonts); MathML/SVG/Graphite/OpenType SVG enabled | None from level; normal browser features |
| **Safer** | 2 (`medium`) | JS only on HTTPS (HTTP sites marked untrusted: no script/fetch/media/WebGL); JIT/native regexp off; WASM off via NoScript | HTTPS default caps allow fetch/font/script; media and WebGL not allowed; MathML/Graphite/OpenType SVG off; SVG still enabled; HTML5 audio/video click-to-play | "May cause some sites to lose functionality"; JS broken on HTTP sites; media requires click |
| **Safest** | 1 (`high`) | JS off by default all sites (NoScript default caps only `frame`, `other`, `noscript`); JIT/native regexp off; WASM off | No fetch/font/script/media/WebGL; MathML/Graphite/OpenType SVG off; SVG disabled; icon/font/math symbol/image restrictions per manual; HTML5 media click-to-play | "Only allows website features required for static sites and basic services"; breaks logins/SPAs/media/fonts/icons |

Note: the archived 2019 design doc describes the older Low/Medium/High slider (Medium = no JIT/native regexp/WebAudio/MathML/OpenType SVG, HTTPS-only JS, click-to-play media; High = additionally no remote fonts, no JS, no SVG) [T1]. The current source/manual is authoritative for today's Standard/Safer/Safest names and exact prefs/caps [T2][T4].

### Proposed Null mapping

| Null mode | Approximate Tor analogue | Content rules | Fingerprinting / network | Breakage risk |
|---|---|---|---|---|
| **Standard (default)** | Tor Standard privacy baseline | JS on; images on; WebGL on; media allowed (recommend click-to-play autoplay policy); HTTPS-only upgrade with fallback; tracker/ad blocking (curated); unknown permissions denied; `safeDialogs`, WebSQL off, spellcheck off on remote tabs | Uniform UA + UA-CH matching Chromium 152; fixed `hardwareConcurrency`; `Accept-Language` fixed; WebRTC `disable_non_proxied_udp`; DoH automatic; ephemeral per-tab sessions; `clearData()` wipe; no random per-session spoofing | Medium-low: adblock false positives, UA fixed may affect rare site sniffing, autoplay click |
| **Strict** | Tor Safer (+ stronger RFP-lite) | JS only on HTTPS with per-site allowlist (HTTP blocked; current HTTPS-upgrade already helps); media click-to-play; WebGL off (`webgl:false`); remote/custom font requests restricted or blocked; `images` still on (Safest-style images-off deferred to optional Maximum); dialogs disabled | UTC timezone, `en-US` locale, fixed hardwareConcurrency, screen bucket/letterbox + DPR 1, canvas readback blank/noise + per-site allow, WebAudio noise/zero, font/local-network/loopback permissions denied, DoH secure, QUIC off, optional proxy, all prompt permissions denied, 3P cookie blocking | Medium-high: JS allowlist UX, WebGL/maps/games break, canvas/charts/CAPTCHA break, UTC clocks, fonts/icons break, SSO/iframe logins if 3P cookies blocked, media click-to-play |
| *(future) Maximum* | Tor Safest | JS off by default everywhere (`javascript:false` or `setScriptExecutionDisabled`), images optionally off, all fonts/remote fonts restricted, media click-to-play, WebGL off | Same as Strict + stricter | High; warn users explicitly; should not be the default "Strict" because it breaks most sites |

**Recommendation:** ship **Standard** as default and **Strict ≈ Tor Safer**. Keep Tor Safest parity as a future opt-in "Maximum" tier. Tor itself warns both Safer and Safest cause sites to lose functionality [T2]; in Null, Strict should preserve HTTPS usability and media via click-to-play, while making high-entropy fingerprinting APIs (canvas, WebGL, audio, fonts, screen/timezone) uniform or disabled.

## Suggested implementation sequence (for follow-up tickets)

1. **Policy plumbing**: add `securityLevel: 'standard' | 'strict'` to settings; centralize a `hardenSession(ses)`/`hardenWebContents(wc)` layer hooked from `app.on('session-created')`, `app.on('web-contents-created')`, and tab/AI creation; keep existing security invariants (`contextIsolation`, `sandbox`, `nodeIntegration:false`, unknown permission deny, preload-only IPC).
2. **Quick wins (both modes)**: fix UA/CH to Chromium 152 uniform profile + CDP `setUserAgentOverride`; apply WebRTC `disable_non_proxied_udp` globally; attach permission handlers to all sessions incl. `null-ai`; replace wipe with `clearData()`; fix quit hooks (`before-quit`/`will-quit`); disable WebSQL/spellcheck on remote tabs; configure DoH; add tracker blocking engine.
3. **Tracker engine**: parse curated EasyList/EasyPrivacy subset into hostname/token index; attach `webRequest.onBeforeRequest` per session; add cosmetic CSS via `insertCSS`; add exceptions/toggle and metrics; test performance.
4. **CDP fingerprint layer**: debugger attach per remote WebContents; native `Emulation.*` overrides; `Page.addScriptToEvaluateOnNewDocument` for canvas/audio/deviceMemory/WebGL masking; reattach after DevTools detach; apply Strict prefs at view creation; handle resize/navigation.
5. **Strict mode UX**: per-site allow UI (JS/WebGL/canvas/fonts/3P cookies/local network), clear warnings about breakage; tests for DevTools detach, navigation, new tabs, AI panel, quit wipe.
6. **Verification**: write an in-repo fingerprint test page covering the vectors above and run it before/after; measure EasyList matcher CPU and page load; verify DoH/QUIC/proxy/WebRTC behavior with packet capture or Chromium netlog; verify no disk persistence in userData for tab sessions.

## Open questions / caveats

- **Exact Chromium flag names** for QUIC/HTTP2/HTTPS-first should be validated against the bundled Electron 44.4.5 binary (`about://version` / `app.commandLine`); Chromium flag metadata entries can expire [C2].
- **CDP debugger attachment** may affect renderer behavior/performance; measure. Opening Null's DevTools detaches the debugger [E7]; design reattach behavior and test.
- **Fingerprint robustness**: JS-level patches can be detected; do not claim Tor RFP equivalence. Where a native `Emulation.*` override exists, use it; where not, document residual entropy.
- **Legal/licensing** of bundled filter lists (EasyList GPLv3+/CC BY-SA 3.0 [F2]) needs a decision before distribution.
- **Session-isolation cross-reference**: if per-site/ephemeral-per-navigation isolation lands, re-evaluate 3P cookie blocking and in-tab cookie carryover; this doc did not modify session-isolation design.
- **Auto-update/signing** intentionally excluded per ticket.

## Sources (accessed 2026-12-23)

### Electron 44.4.5 (version-pinned docs/source)

- [E1] Electron `v44.4.5` `DEPS` (Chromium `152.0.7977.130`, Node `v24.21.0`): https://github.com/electron/electron/blob/v44.4.5/DEPS
- [E2] Electron `v44.4.5` release (published 2026-09-23) and repo `package.json`/`package-lock.json` (`electron` resolved `44.4.5`): https://github.com/electron/electron/releases/tag/v44.4.5
- [E3] `WebPreferences` docs (web-preferences, safeDialogs, disableDialogs, javascript, webgl, images, autoplayPolicy, spellcheck, enableWebSQL, plugins, partition, sandbox, contextIsolation, defaultFontFamily): https://github.com/electron/electron/blob/v44.4.5/docs/api/structures/web-preferences.md
- [E4] `Session` docs (fromPartition, clearStorageData, clearData, setProxy, closeAllConnections, clearHostResolverCache, resolveHost, setPermissionRequestHandler/CheckHandler, setDisplayMediaRequestHandler, setUserAgent, registerPreloadScript, clearData, cookies, webRequest, isPersistent, spellchecker, permission type list): https://github.com/electron/electron/blob/v44.4.5/docs/api/session.md
- [E5] `WebRequest` docs (only last listener, onBeforeRequest, onBeforeSendHeaders, onHeadersReceived, filter patterns): https://github.com/electron/electron/blob/v44.4.5/docs/api/web-request.md
- [E6] `WebContents` docs (setUserAgent, insertCSS/removeInsertedCSS, executeJavaScript, setWindowOpenHandler, setWebRTCIPHandlingPolicy, setWebRTCUDPPortRange, setAudioMuted, debugger property): https://github.com/electron/electron/blob/v44.4.5/docs/api/web-contents.md
- [E7] `Debugger` docs (attach/sendCommand, detach when DevTools invoked): https://github.com/electron/electron/blob/v44.4.5/docs/api/debugger.md
- [E8] `app` docs (configureHostResolver, setProxy, commandLine, before-quit/will-quit/window-all-closed events): https://github.com/electron/electron/blob/v44.4.5/docs/api/app.md
- [E9] Chrome Extension Support docs (supported APIs list includes chrome.webRequest; DNR not listed; full Chrome extension compatibility non-goal): https://github.com/electron/electron/blob/v44.4.5/docs/api/extensions.md
- [E10] `Cookies` docs (get/set/remove, changed event): https://github.com/electron/electron/blob/v44.4.5/docs/api/cookies.md
- [E11] Supported Command Line Switches (`--disable-http2`, `--disable-http-cache`, `--js-flags`, Chromium flags section): https://github.com/electron/electron/blob/v44.4.5/docs/api/command-line-switches.md
- [E12] `ProxyConfig` docs (modes, proxyRules incl. socks, bypass rules): https://github.com/electron/electron/blob/v44.4.5/docs/api/structures/proxy-config.md
- [E13] `PreloadScriptRegistration` docs: https://github.com/electron/electron/blob/v44.4.5/docs/api/structures/preload-script-registration.md
- [E14] `WebRequestFilter` docs (`urls`, `excludeUrls`, `types`): https://github.com/electron/electron/blob/v44.4.5/docs/api/structures/web-request-filter.md

### Chromium 152 / CDP / Chrome docs

- [C1] Chromium `152.0.7977.130` `net/base/features.cc` (`kTryQuicByDefault` ENABLED_BY_DEFAULT; DoH-related features): https://github.com/chromium/chromium/blob/152.0.7977.130/net/base/features.cc
- [C2] Chromium `152.0.7977.130` `chrome/browser/flag-metadata.json` (`enable-quic`, `https-first-*`, `https-upgrades` flags/expiry): https://github.com/chromium/chromium/blob/152.0.7977.130/chrome/browser/flag-metadata.json
- [C3] Chrome DevTools Protocol schema (Emulation/Page/Network commands used above): https://github.com/ChromeDevTools/devtools-protocol/blob/master/json/browser_protocol.json and protocol docs https://chromedevtools.github.io/devtools-protocol/tot/Emulation/
- [C4] Chrome `declarativeNetRequest` API docs (declarative rules, evaluation, rule limits, performance overhead): https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest
- [C5] Chrome Storage Partitioning (enabled by default for all users since Chrome 115): https://developer.chrome.com/docs/privacy-security/storage-partitioning

### Tor Browser / Tor Project

- [T1] Tor Browser Design and Implementation (archived official spec; §§4.6–4.8: fingerprinting defenses, uniformity vs randomization, canvas, fonts, screen, WebGL, WebRTC, user agent, security slider): https://2019.www.torproject.org/projects/torbrowser/design/ (canonical redirect: https://spec.torproject.org/torbrowser-design)
- [T2] Tor Browser Manual / Support — Security Levels (Standard/Safer/Safest descriptions and breakage warning): https://support.torproject.org/tor-browser/features/security-levels/ (mirror: https://tb-manual.torproject.org/security-settings/)
- [T3] Tor Browser Fingerprinting Protections (letterboxing, UA/OS spoofing, why user-selectable OS spoofing is discouraged): https://support.torproject.org/tor-browser/features/fingerprinting-protections/
- [T4] Tor Browser `SecurityLevel.sys.mjs` at tag `tor-browser-153.9.0esr-16.0-1-build1` (NoScript caps, `kSecuritySettings`, slider mapping): https://gitlab.torproject.org/tpo/applications/tor-browser/-/blob/tor-browser-153.9.0esr-16.0-1-build1/toolkit/components/securitylevel/SecurityLevel.sys.mjs

### Filter lists

- [F1] EasyList overview and current list (fetched 2026-12-23; computed counts: 84,673 lines, 84,395 rules — 59,430 network, 24,965 cosmetic): https://easylist.to/ and https://easylist.to/easylist/easylist.txt
- [F2] EasyList Repository Licence (GPLv3+ or CC BY-SA 3.0): https://easylist.to/pages/licence.html
- [F3] uBlock Origin static filter syntax, filter performance, and network filtering engine overview: https://github.com/gorhill/uBlock/wiki/Static-filter-syntax , https://github.com/gorhill/uBlock/wiki/Filter-Performance , https://github.com/uBlockOrigin/uBlock-Issues/wiki/Overview-of-uBlock%27s-network-filtering-engine:-details

### Current Null source (baseline commit `a6da8dd29f60bd26674de925e0f44f0c42886290`)

- `src/main.ts` (privileged `null://` scheme, web-contents-created deny handlers, quit/window-all-closed handling)
- `src/main/window-manager.ts` (`BrowserWindow` webPreferences)
- `src/main/tab-manager.ts` (`createTab`, `upgradeUrl`, per-tab partition, `clearTabsSessionData`)
- `src/main/permissions.ts` (permission prompt kinds, silent allowlist, session handlers)
- `src/main/privacy-manager.ts` (`clearPrivacyData`, `cleanupOnQuit`)
- `src/main/null-protocol.ts` (`registerNullProtocolForSession`, session-created hook)
- `src/main/ai-panel-manager.ts` (`null-ai` partition)
- `src/shared/config.ts` (`CHROME_VERSION`, `DEVICE_PROFILES`, `isLocalNetworkInput`)
- `src/shared/types.ts` (`AppSettings` — no security level setting)
