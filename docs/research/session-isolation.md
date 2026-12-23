# Session Isolation: shared profile, containers, and third-party cookie blocking

- **Ticket:** [#11](https://github.com/abdalla-3077/null/issues/11) — Research Electron session isolation: shared profile, containers, third-party cookie blocking
- **Repo / branch:** `abdalla-3077/null` @ `research/session-isolation` (throwaway research branch, no PR)
- **Date:** 2026-12-23
- **Scope:** Architecture research only; no app code changed.
- **Baseline:** Electron `^44.4.5` (`package.json`) → Electron v44.4.5 ships Chromium **152.0.7977.130**, Node 24.21.0, V8 15.2.124.28 [S1].

This note lives in `docs/research/` because the repo had no existing research-notes convention.

---

## TL;DR recommendation

1. **Default to one shared, in-memory session for normal tabs** — a named partition without `persist:` (for example `null-default`), resolved through `session.fromPartition()`. This gives Chrome-style cookie/login sharing across tabs while remaining RAM-only for the process lifetime, matching Null's "forgets everything when it closes" premise. Do **not** use `session.defaultSession` for web content: it is persistent [S2].
2. **Model opt-in containers as a small set of named in-memory sessions** (`null-container-<id>`), one `Session` per container, shared by all tabs assigned to that container. Do **not** create one session per tab (current code) or one session per origin; a `WebContents`' session is fixed at construction and cannot be swapped during navigation [S3][S4].
3. **Block third-party cookies by default with Chromium 152's internal feature** `ForceThirdPartyCookieBlockingEnabled`, enabled before `app` is ready via `app.commandLine.appendSwitch('enable-features', 'ForceThirdPartyCookieBlockingEnabled')` [S8][S10][S11][S12]. Storage partitioning and CHIPS are already on by default in Chromium 152 [S10][S13][S14]. Treat this internal feature as a compatibility risk: pin it with an integration test because it is not an Electron public API.
4. **Use `webRequest` only as a fallback or for per-site exceptions**, never as the primary third-party cookie blocker: it cannot intercept `document.cookie`/Storage Access API, it is per-request overhead, and it is brittle across redirects/frames/service workers [S6].
5. **Fix OAuth popups in `setWindowOpenHandler`**: stop denying `window.open` and creating a new tab in a new partition. Allow valid popups with `action: 'allow'` and override their `webPreferences` to use the opener's exact `Session` (and security flags), so cookies and `window.opener`/`postMessage` survive [S5].
6. **Centralize per-session concerns** (permission handlers, download handler, `null://` protocol, clearing, webRequest listeners) in a session registry. Electron Sessions can only hold one `setPermissionRequestHandler`, one `setPermissionCheckHandler`, and one listener per `webRequest` event [S2][S6]; the current per-tab attachment breaks when tabs share a session.
7. **Persist logins only behind an explicit setting** (e.g. `rememberLogins`, default off → `persist:null-default`), documented in PR + README per `AGENTS.md` privacy invariant. Changing it requires a restart because a session's partition/options are fixed at creation [S2][S3].

---

## 1. Current Null implementation (facts from this worktree)

| Area | Current behavior | Reference |
|---|---|---|
| Tab session | Every tab creates its own `WebContentsView` with `webPreferences.partition = null-tab-${id}` — an in-memory partition unique per tab. No cookies or storage are shared between any two tabs, even same-site. | `src/main/tab-manager.ts:688-696` |
| Default session | Main `BrowserWindow` chrome uses the default session (persistent). `session.defaultSession` also has a separate `will-download` listener and is cleared in privacy manager. | `src/main/window-manager.ts` (`BrowserWindow` without `partition`), `src/main/ipc/index.ts:384`, `src/main/privacy-manager.ts:15-25` |
| AI panel | Single shared in-memory partition `null-ai`; no permission handlers attached to it in this file. | `src/main/ai-panel-manager.ts:36,83` |
| Permissions | `attachPermissionHandlers(view.webContents.session, id)` is called per tab; handler closes over one `tabId`; the decisions map is process-global keyed by origin+permission. | `src/main/tab-manager.ts:701`, `src/main/permissions.ts:32,89-133` |
| Popups/OAuth | `setWindowOpenHandler` always returns `{ action: 'deny' }` and calls `createTab(url, true)`, which creates a *new* per-tab partition and no `window.opener` relationship. `main.ts` also globally denies window opens for every created `WebContents`. | `src/main/tab-manager.ts:603-630`, `src/main.ts:15-20` |
| Navigation hooks | `will-navigate`, `will-redirect`, `did-navigate`, `did-navigate-in-page` implement warnings/upgrades; no container routing. | `src/main/tab-manager.ts:479-602` |
| Clearing | `clearTabsSessionData()` builds partitions only from **currently open** tabs (`null-tab-${r.id}`), calls `clearStorageData` with a hand-written storage list, `clearCache`, `clearHostResolverCache`. | `src/main/tab-manager.ts:1049-1072`, `src/main/privacy-manager.ts:30-39` |
| Internal protocol | `null://` registered on `defaultSession` and on any new session via `app.on('session-created')`; also called per tab. | `src/main/null-protocol.ts:466-482`, `src/main/tab-manager.ts:698` |
| Perf setting | Every tab sets `backgroundThrottling: false` both in `webPreferences` and on the `WebContents`. Electron notes this affects the whole window when any WebContents disables it. | `src/main/tab-manager.ts:694,697`, [S3] |

Consequences today: logging into a site in one tab does not carry to another tab; an OAuth popup opened with `window.open` loses the opener and gets a separate cookie jar; each tab pays for an independent cookie store/cache/network context.

---

## 2. Electron 44 session semantics (primary sources)

### 2.1 `session.fromPartition(partition[, options])`

From Electron v44.4.5 `session` docs [S2]:

- Same partition string returns the **same** `Session` instance; otherwise a new one is created.
- Prefix `persist:` → persistent session stored on disk, available to all pages with the same partition.
- No `persist:` prefix → **in-memory/temporary session**; `ses.isPersistent()` is `false` and `ses.storagePath`/`getStoragePath()` returns `null`.
- Empty string → app default session (`session.defaultSession`), which is persistent (`isPersistent()` docs: "The default webContents session of a BrowserWindow is persistent").
- Options (`cache`) are frozen on first creation; there is no way to change them afterwards.
- `WebPreferences` accepts either `session` (Session object) or `partition` string; if both are supplied, `session` wins [S3].
- `WebContents.session` is readonly; `session`/`partition` are constructor-time `WebPreferences` [S3][S4]. There is no Electron API to change a live `WebContents`' session.
- Electron exposes no documented API to destroy a `Session`; every distinct partition string is effectively a process-lifetime object (bounded container set is therefore important).

**Implication:** named non-`persist:` partitions are the supported way to get Chrome-style shared cookies while keeping Null's no-disk promise. `defaultSession` is persistent and should be reserved for app chrome/internal pages, not browsing tabs.

### 2.2 Storage clearing APIs

Electron 44 exposes both APIs [S2]:

- `ses.clearStorageData([options])`: optional `origin`, `storages` (`cookies`, `filesystem`, `indexdb`, `localstorage`, `shadercache`, `serviceworkers`, `cachestorage`). Clears whole session unless `origin` given.
- `ses.clearData([options])`: documented as "more thorough than `clearStorageData`"; supports `dataTypes` (`backgroundFetch`, `cache`, `cookies`, `downloads`, `fileSystems`, `indexedDB`, `localStorage`, `serviceWorkers`, `webSQL` and potentially more via Chromium `BrowsingDataRemover`), `origins`/`excludeOrigins`, `avoidClosingConnections`, `originMatchingMode`.
  - `originMatchingMode` defaults to `third-parties-included` (origin in first-party, top-level site in third-party contexts).
  - Cookies are stored at registrable-domain scope: clearing by origin clears cookies at eTLD+1 scope (e.g. origin on `a.example.com` clears `example.com` cookies).
  - Clearing cache also clears the shared dictionary cache.
- `ses.clearCache()`, `ses.clearHostResolverCache()`, `ses.clearAuthCache()` remain separate.
- `session.cookies` supports `get/set/remove/flushStore`; `flushStore()` matters for persistent sessions (writes are batched every ~30 s or 512 ops) [S7]. There is no cookie content-setting API and no `partitionKey`/third-party policy parameter in Electron 44's `cookies.set`.

**Implication:** use `ses.clearData()` (or a deliberate superset of current storage list) from a session registry, not a list derived from open tabs. For per-origin clearing inside a container, remember cookie clearing widens to registrable domain.

### 2.3 Navigation lifecycle hooks and why session switching is not a live operation

Electron 44 `webContents` docs [S4]:

- Document navigation order: `did-start-navigation` → `will-frame-navigate` → `will-navigate` (main frame only) → `will-redirect` (server redirects) → `did-redirect-navigation` → `did-frame-navigate` → `did-navigate` (main frame only). Subsequent events do not fire if a cancellable event is `preventDefault()`ed.
- `will-navigate` fires only for user/page-initiated main-frame navigation; it does **not** fire for `webContents.loadURL()`, `webContents.back()`, or in-page navigation. `did-navigate` runs after commit.
- `will-frame-navigate` covers subframes too; `will-redirect` is cancellable; `did-redirect-navigation` is not.
- `webRequest` (`onBeforeRequest`, `onBeforeSendHeaders`, `onHeadersReceived`, …) can inspect/cancel/modify requests including resource type `mainFrame`/`subFrame`/`webSocket` and has `url`, `initiatorOrigin`, `frame`, `webContents`, `referrer` [S6]. `frame` is a `WebFrameMain | null` with `url`, `origin`, and `top` (top frame) [S9]. Only the **last** listener per event is used [S6].

**Implication:** container membership must be decided *before* `new WebContentsView({webPreferences: {session/partition}})` or `window.open` creates a view. You cannot "route" an in-flight navigation to another session; the only options are to cancel and recreate a view/tab in the target container's session (losing document state), or to route only at tab creation and link-open boundaries. `will-navigate` alone is insufficient as an enforcement choke point because redirects and programmatic loads can bypass it; `will-redirect`/`will-frame-navigate` or creation-time routing are needed.

---

## 3. Third-party cookie blocking in Electron 44 / Chromium 152

### 3.1 Chromium 152 baseline

Electron 44.4.5 ships Chromium 152.0.7977.130 [S1]. In that exact Chromium tag:

- `kThirdPartyStoragePartitioning` is `FEATURE_ENABLED_BY_DEFAULT` (`net/base/features.cc`) [S10]. Chrome docs say Network State Partitioning shipped by default in Chrome 114 and Storage Partitioning for all users in Chrome 115, partitioning Local Storage, IndexedDB, Cache Storage, Service Workers, Shared Workers, Web Locks, BroadcastChannel, etc. by top-level site (plus an ancestor bit for chained iframes) [S13]. Blob URL partitioning shipped in Chrome 137 [S13].
- `kThirdPartyPartitionedStorageAllowedByDefault` is also enabled by default: partitioned storage remains allowed even when third-party cookies are blocked by default (unless blocked by a specific rule) [S10].
- CHIPS (partitioned cookies) supported by default since Chrome 114; Storage Access API supported by default since Chrome 119 [S14].
- Chrome/Chromium **does not block third-party cookies by default** in regular profiles: Google's April 22, 2025 announcement says Chrome will "maintain our current approach to offering users third-party cookie choice" in Privacy and Security settings, and will not roll out a new standalone prompt; only Incognito blocks third-party cookies by default [S15]. Privacy Sandbox ad APIs (Topics, Protected Audience, Attribution Reporting, etc.) are deprecated/removed; storage/network partitioning, CHIPS, Storage Access, FedCM, bounce tracking mitigations remain "Continue to support" as of the 2026-12-17 status page [S14].
- Chromium's `CookieSettings` uses `CookieControlsMode` (`kBlockThirdParty`, `kIncognitoOnly`, `kOff`) plus `is_incognito_`; normal profiles default to not blocking [S12][S20]. Electron's in-memory sessions are temporary profiles, not Chrome Incognito mode, so do not assume in-memory partitions automatically block third-party cookies — enable the feature explicitly if you want blocking.

**Net:** Null gets storage partitioning/CHIPS "for free" from Chromium 152, but third-party cookies still flow unless Null opts in to blocking. Because Electron's default session is persistent while tabs use RAM-only partitions, both the browsing session and cookie policy need Explicit Null configuration.

### 3.2 Option A (recommended): force third-party cookie blocking via Chromium feature

Chromium 152 source defines an internal feature specifically to enable third-party cookie blocking from the command line [S10][S11][S12]:

```cpp
// net/base/features.cc (152.0.7977.130)
BASE_FEATURE(kForceThirdPartyCookieBlocking,
             "ForceThirdPartyCookieBlockingEnabled",
             base::FEATURE_DISABLED_BY_DEFAULT);
```

`net::cookie_util::IsForceThirdPartyCookieBlockingEnabled()` returns true only when both `kForceThirdPartyCookieBlocking` **and** `kThirdPartyStoragePartitioning` are enabled [S11]. `kThirdPartyStoragePartitioning` is enabled by default [S10], so enabling the feature name is sufficient. `CookieSettings` then initializes `block_third_party_cookies_` from it and `ShouldBlockThirdPartyCookiesInternal()` returns `true` unconditionally when enabled [S12].

Enable in Electron before `app` ready:

```ts
// main-process startup, before app.whenReady()/ready
app.commandLine.appendSwitch('enable-features', 'ForceThirdPartyCookieBlockingEnabled');
```

Electron docs recommend `app.commandLine.appendSwitch` before the `ready` event; Chromium flags are generally passed as `--enable-features=` (Electron notes there is no documented complete switch list, and to match Chromium versions) [S8].

**Pros**
- Enforced in Chromium's cookie settings/network stack, so it covers HTTP requests, `document.cookie`, iframes, service workers, redirects, and WebSockets consistently.
- Works per `Session`/profile automatically; no request interception overhead.
- Complements existing storage partitioning and CHIPS [S10][S13][S14].

**Cons / risks**
- Internal, undocumented Chromium feature (not in Electron's supported switch list). It can be renamed/removed on an Electron/Chromium upgrade; must be covered by an integration test.
- All-or-nothing: Electron 44 exposes no per-site cookie content-settings API or UI. Chrome's per-site "allow third-party cookies" affordance is not available; Storage Access API/CHIPS remain the site-facing escape hatches, but some embedded SSO/payment iframes may break with no exception UI.
- Toggle must be read before `app` ready; changing the setting at runtime requires app restart (or a restart prompt).
- Must not also pass `--disable-features=ThirdPartyStoragePartitioning`, because the force helper requires partitioning enabled [S11].
- Still must test third-party iframe/logout/OAuth-embedded flows; Google's own status says tracking protections are still evolving (Incognito enhancements; Privacy Sandbox changes) [S14][S15].

### 3.3 Option B: `webRequest` cookie stripping (fallback / exceptions only)

Electron's `session.webRequest` can register one listener per event per session [S6]:

- `onBeforeSendHeaders`: inspect `details.url`, `details.resourceType`, `details.frame`/`frame.top`, `details.initiatorOrigin`; strip `Cookie` header for cross-site requests.
- `onHeadersReceived`: strip `Set-Cookie` headers from third-party responses.
- `onBeforeRequest`: optionally cancel third-party resource types outright (more breaking).

Trade-offs:
- Only last listener per event per session, and it is a JS callback on the request path — overhead proportional to request volume [S6].
- Determining "third-party" requires a registrable-domain/site comparison between request URL and top-level frame (`details.frame?.top?.url`/`origin`) [S9]; `details.frame` can be `null` (e.g. browser-initiated or destroyed frame), so fail-open/fail-closed policy is needed.
- Only intercepts network requests. It does **not** stop renderer JS from reading/writing cookies via `document.cookie` or storage, nor govern Storage Access API, Cache Storage, IndexedDB, service workers, etc. Using it alone can leave cookie jar state accessible in third-party frames.
- Header mutation for cookies has historically been fragile in Electron (e.g. issue #3898); recent work (#49226, merged 2025-12-19) fixed reserved header modification for `net`-module requests, not a guarantee for cookie semantics. Verify against Electron 44 if used.
- **Useful narrowly**: if the product needs per-site "allow third-party cookies for this site" exceptions that Electron's cookie settings API lacks, implement an exception list in a webRequest layer on top of Chromium-level blocking? Note that a webRequest layer can only *not strip* headers; once Chromium's flag blocks cookies at the network layer, webRequest cannot re-enable them. So exceptions would require replacing the feature flag with a webRequest-only implementation, which is weaker. Document this trade-off; probably ship without per-site exceptions first and rely on Storage Access API.

### 3.4 Option C: rely on Chromium defaults only

- Storage partitioning + CHIPS still prevent many cross-site tracking vectors [S13][S14], but third-party cookies with `SameSite=None; Secure` still work, matching desktop Chrome default (user choice) [S15]. This does not match the ticket's "third-party cookie blocking" goal; keep as a setting fallback if blocking breaks too many sites.

---

## 4. How Chrome and Tor Browser compare

| Browser | Isolation model | Third-party cookies | Notes |
|---|---|---|---|
| **Chrome / Chromium 152** | Storage + network state partitioning keyed by top-level site (plus ancestor bit); CHIPS partitioned cookies; Storage Access API; no per-tab/per-origin profile by default. | Allowed by default in regular profiles; user can block in settings; Incognito blocks by default. Google abandoned mandatory deprecation and standalone prompt (2025); ad Privacy Sandbox APIs removed; partitioning/CHIPS/Storage Access continue [S14][S15]. | Partitioning shipped Chrome 114/115; Blob URL partitioning Chrome 137; `--disable-features=ThirdPartyStoragePartitioning` only for testing [S13]. |
| **Tor Browser** | **First-Party Isolation (FPI)**: all identifier sources scoped to the URL-bar origin (eTLD+1), "double-keyed" with third-party origin. Implemented inside one Firefox profile via `privacy.firstparty.isolate=true`; covers cookies, cache, HTTP auth, DOM storage, IndexedDB (when enabled), SharedWorkers, Blob URLs, BroadcastChannel, OCSP, favicons, speculative connections, etc. Third-party cookies disabled in Private Browsing default [S16][S17]. | Disabled by default (Private Browsing mode; `network.cookie.cookieBehavior=1` per design doc) [S16]. | FPI is not a manual container UI; it isolates per top-level site automatically. Heavy compatibility cost; design doc notes site breakage and piecemeal patches. |
| **Firefox Total Cookie Protection** | "Separate cookie jar for each website" (state partitioning/dFPI), evolution of Tor's FPI; limited exception for cross-site cookies needed for non-tracking purposes such as third-party login providers [S18]. | Third-party cookies confined to per-site cookie jars rather than globally usable. | Firefox built TCP into the browser rather than Electron's manual session/container primitive. |

**Lesson for Null:** Electron has no built-in dFPI/FPI keyed per top-level site within one profile. The equivalents are:
- Chromium storage partitioning + CHIPS + third-party cookie blocking (coarse, browser-level; matches Chrome).
- Separate `Session` partitions for user-chosen containers (coarse, explicit; matches Firefox Multi-Account Containers, not automatic FPI).
- Automatic per-URL-bar-origin isolation would require one `Session` per top-level site and view recreation on navigation — not supported natively and infeasible without huge memory cost and breakage (see §5.2).

---

## 5. Container patterns and session-switching feasibility

### 5.1 Recommended: static container → Session mapping

- Partition strings: default `null-default` (or `null-container-default`), containers `null-container-<stableId>`. No `persist:` for default behavior.
- `TabRecord` gains `containerId` (and optionally `profileId`). `getSessionForContainer(containerId)` calls `session.fromPartition(partition)`; same string returns the same `Session`, so all tabs/popups in a container share cookies, storage, cache, and service workers [S2].
- All tabs in the same container share the session; different containers are fully isolated (own cookie jar/storage partition/cache).
- Default container is the shared profile. Link clicks/open-in-new-tab/popups inherit the opener's container (unless user explicitly opens in another container).
- Explicit "open in container" or URL rules apply at **tab creation** (and for navigation, by recreating the tab view in the target container's session if product wants auto-routing). Keep container set small and user-managed; no dynamic session per URL.
- Browser-level third-party blocking and storage partitioning still apply within each container; containers add a second isolation axis (separate first-party cookie jars, e.g. work vs personal Google accounts).
- Clearing a container: iterate its session with `ses.clearData()` (and `clearCache`/`clearHostResolverCache` as needed); clearing whole app: iterate registry of every created container/default/AI/default sessions [S2]. Do not derive partitions from open tabs.

### 5.2 Not recommended: dynamic per-origin session switching in a live tab

Why it is not feasible cleanly:
- `Session` is a constructor-time `WebPreferences` choice; `WebContents.session` is readonly; no runtime `setSession` [S3][S4].
- `will-navigate` does not fire for programmatic loads (`loadURL`) or back/forward, and redirects need `will-redirect`/`will-frame-navigate`; `did-navigate` is post-commit [S4]. OAuth flows are redirect-heavy and would be misrouted.
- Implementing switching means replacing the `WebContentsView` on navigation: loses DOM/JS state, POST bodies, history semantics, form state, and breaks opener relationships; also causes flicker and process churn. It cannot preserve `window.opener` across OAuth popup/redirect chains reliably.
- One `Session` per origin would create an unbounded number of storage partitions/network contexts with no Electron API to destroy sessions; memory cost grows with every visited site and destroys shared cache/connection reuse. Tor's FPI achieves this inside Firefox's profile keying, which Electron does not expose.

**Verdict:** route at tab/popup creation boundaries; treat containers as explicit profiles. For automatic per-site isolation, rely on Chromium storage partitioning + third-party cookie blocking rather than per-origin Electron sessions.

### 5.3 Current model: one session per tab (status quo)

- Strongest isolation between tabs, but breaks multi-tab logins, OAuth popups, shared cache, and service-worker continuity; maximizes number of sessions/cookie jars. It is effectively a separate ephemeral profile per tab, not Chrome-style shared profile + containers.
- Keeping a bounded number of containers + shared default is a significant reduction in session count vs. one per tab.

---

## 6. OAuth and `setWindowOpenHandler` behavior

Current behavior (`src/main/tab-manager.ts:603-630`): every `window.open(url)`/`target=_blank` is denied and opens a new tab via `createTab(url, true)`:

- `createTab` assigns a brand-new partition `null-tab-${newId}` [tab-manager.ts:693] → popup and opener have separate cookie jars; the identity provider's session and the callback site's login cookie land in different sessions.
- Denying the native window means `window.open()` returns `null` and there is no `window.opener` in the new document (no opener relationship); OAuth popup libraries that rely on `postMessage` to opener, polling `window.closed`, or callback to opener break. Electron's `did-create-window` and `contents.opener` only apply to allowed child windows [S4][S5].
- `main.ts:15-20` globally denies `window.open` for all created `WebContents`; tab-manager overrides it on tab webContents, but popup children created via `allow` would inherit the global deny for their own nested popups (usually acceptable, but should be deliberate).

Recommended behavior:
- In `setWindowOpenHandler({ url, disposition, features })`:
  - Keep blocking `null:` URLs except explicit internal flows, `file:` and non-http(s) schemes, and blocked/sensitive destinations (or show warning inside the popup).
  - For valid http(s) (and `about:blank` used by popup forms), return:
    ```ts
    {
      action: 'allow',
      overrideBrowserWindowOptions: {
        // same Session object as opener, so cookies/storage are shared in the same container
        webPreferences: {
          session: wc.session,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
        },
      },
    }
    ```
  - Electron docs state `overrideBrowserWindowOptions` is merged with parsed `window.open` features and security-related `webPreferences` inherited from parent, with `setWindowOpenHandler` having final precedence; `session` takes precedence over `partition` [S3][S5]. `WindowOpenHandlerResponse` also supports `outlivesOpener` and custom `createWindow` [S5].
  - For `about:blank`, Electron copies parent `WebPreferences` and cannot override them because Chromium skips browser-side navigation [S5]; a shared-session parent therefore gives the popup the same session automatically, and the popup can navigate to the provider URL.
  - Ensure palette/preload constraints: popup should be a plain sandboxed window with no Null preload (or deliberate minimal preload) and `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`; consider `outlivesOpener: false` default so popup closes with tab.
- Result: provider cookies live in the same container session as the opener; callback sets the app-site cookie in that same session; `window.opener`/`postMessage` works as on the normal web.
- With third-party cookie blocking on, **top-level** OAuth redirects/popups remain first-party at each hop and should work; **embedded iframe** SSO/silent-auth/check-session flows are third-party contexts and may break. Chrome/Chromium supports Storage Access API/CHIPS [S13][S14], but Electron 44 has no per-site cookie exception API; plan an integration test and a setting fallback to disable blocking if needed.
- Session persistence across app restarts is separate: default in-memory shared profile still logs the user out on app quit (Null's promise); opt-in persistent profile is needed for "remember me" across restarts.

---

## 7. Shared in-memory default vs opt-in persistence

| Aspect | Shared in-memory default (`null-default`) | Persistent opt-in (`persist:null-default`) |
|---|---|---|
| Disk writes | None for session data (`storagePath === null`, `isPersistent() === false`); cookies/cache/storage vanish on process exit | Writes cookies/storage/cache under userData partition dir; survives restarts; flush with `cookies.flushStore()` / `flushStorageData()` [S2][S7] |
| Privacy promise | Matches Null's "forgets when it closes"; no README caveat needed beyond current docs | Must be behind explicit setting + documented in PR/README per `AGENTS.md` §2 |
| Cross-tab logins | Shared within a run | Shared across runs |
| Switching setting | Partition string must differ (`null-default` vs `persist:null-default`); session choice fixed at view creation and options fixed per session [S2][S3] → apply at startup; prompt restart | Same |
| macOS lifecycle | In-memory data survives closing all windows while app stays alive; clear on last-window-close/quit if "close = forget" is intended | Persisted anyway; explicit "clear data" needed |

Recommendation: implement shared in-memory default first. Add a `rememberLogins` (name TBD) setting later; read it before `ready` to choose the partition string, clear/ignore the other session appropriately, and update README + privacy note. Keep container metadata session-only unless there is an explicit reason to persist it (names are user data too).

---

## 8. Memory and performance caveats

- **Per-session cost:** each `Session` is an isolated storage/network partition with its own cookie jar, HTTP cache, storage buckets, service worker registrations, and request context; `clearCache`/`cookies` operate per session [S2]. Electron does not publish a bytes-per-session figure; official docs only expose `app.getAppMetrics()`/`process.getProcessMemoryInfo()` for measurement [S19]. Treat per-session overhead as real but secondary to renderer process memory; benchmark before/after (e.g. 10 tabs same site in one shared session vs 10 per-tab sessions).
- **Sharing default session** reduces session count from one per tab to one per container (plus default), enables shared HTTP cache/connection reuse across same-site tabs, and avoids N cookie jars. It does not merge renderer processes; Chromium site isolation still creates renderer processes per site/process model.
- **Containers** each add a full session. Keep them bounded (user-created, small fixed set) and reused; avoid per-tab/per-URL dynamic partitions. There is no documented Electron API to destroy a `Session`, so dynamic partition names accumulate process-lifetime objects.
- **Background throttling:** Null sets `backgroundThrottling: false` on every tab `WebContents` (`tab-manager.ts:694,697`). Electron docs warn that when one `WebContents` in a `BrowserWindow` disables background throttling, frames are drawn/swapped for the whole window and other WebContents; this is a likely larger CPU/GPU cost than session count [S3]. Consider enabling throttling for background tabs or limiting it to the active tab.
- **Current per-tab partitions** also prevent reuse of cache/network state between tabs and make `clearTabsSessionData` incomplete for closed tabs (it only enumerates live tab records) [tab-manager.ts:1049-1053].
- **Per-session handlers:** sharing a session means per-tab `attachPermissionHandlers` (`permissions.ts:89`) would overwrite the session's single permission handler each time a tab is created, so prompts would close over the wrong `tabId` (or no tab). Same for `webRequest` listeners ("only last attached listener") [S6]. Centralize in a session manager and resolve tab by `webContents.id`; ensure AI panel/container sessions also get handlers if they load web content.

---

## 9. Architecture options and trade-offs

| Option | Description | Third-party cookies | Pros | Cons | Verdict |
|---|---|---|---|---|---|
| **A. Shared in-memory default + explicit container sessions + Chromium 3P cookie blocking** | Default tabs use `null-default`; containers use `null-container-*`; `ForceThirdPartyCookieBlockingEnabled` at startup | Blocked globally via Chromium | Chrome-like logins; RAM-only; containers; browser-level TPC enforcement; minimal request overhead; aligns with storage partitioning/CHIPS | Internal Chromium flag risk; no per-site exceptions; embedded SSO may break; requires per-session handler refactor | **Recommended** |
| **B. Per-tab session (status quo)** | One in-memory partition per tab | None (unless feature flag) | Strong tab isolation | Broken logins/OAuth across tabs; N cookie jars/caches; no shared profile; clearing incomplete | Replace |
| **C. Dynamic per-origin session switching** | Create/recreate views per URL-bar site | N/A/optional | Approximates Tor FPI | Session immutable on live view; navigation hooks miss redirects/loadURL; breaks state/opener; unbounded sessions/memory | Reject |
| **D. Shared persistent profile default** | `persist:null-default` for all tabs | Optional | Stays logged in across restarts | Violates default privacy promise; disk writes by default; needs explicit opt-in/docs | Reject as default; keep as opt-in setting |
| **E. webRequest-only TPC blocking** | Strip Cookie/Set-Cookie on cross-site requests; maybe allowlist | Heuristic at network layer | Per-site allowlist possible; no internal flag | Doesn't cover document.cookie/Storage Access API; per-request JS overhead; frame/redirect edge cases; cookies still stored/readable in renderer | Fallback only |

---

## 10. Recommended implementation contract (for follow-up issue)

1. **Session manager module** (e.g. `src/main/session-manager.ts`):
   - `DEFAULT_CONTAINER_ID = 'default'`; partition naming: `null-default` for default in-memory profile, `null-container-${containerId}` for containers; persistent mode switches prefix to `persist:` only when setting enabled at startup.
   - `getSession(containerId): Session` via `session.fromPartition(partition)`; cache Session objects; registry of live container IDs.
   - Container model: `{ id, name, color }` in memory/session store; default container cannot be deleted; deleting a container closes its tabs or reassigns them and clears its session data.
   - Startup reads settings before `app.whenReady` (and before any view creation) to decide partition namespace and TPC feature flag; settings requiring session changes must prompt for restart.
2. **Tab creation & routing**:
   - `TabRecord` stores `containerId` + `partition`; `createTab` accepts `containerId` and passes `partition`/`session` in `webPreferences`.
   - Default new tab opens in default container. Links opened from a tab (`window.open`, context-menu "open in new tab") inherit opener's container. Provide explicit UI/action "Open in container" to choose another; if navigating an existing tab to a URL mapped to another container, either open a new tab in target container or explicitly recreate the view (never mutate session mid-navigation).
   - Do not auto-create a session per site/tab.
3. **OAuth/popup contract**:
   - Rework `setWindowOpenHandler` in `tab-manager.ts` and the global `web-contents-created` handler in `main.ts`: keep deny for `file:`, invalid URLs, `null:` (except internal flows), and blocked cross-container opens; allow valid http(s)/`about:blank` popups with `action: 'allow'` and `overrideBrowserWindowOptions.webPreferences` pinning `session: wc.session`, `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`; no preload or Null IPC exposure in popups.
   - Ensure popups inherit container/session and keep `window.opener` intact; add regression test with a mock OAuth popup calling `postMessage` back to opener and checking a cookie set in popup is visible in opener.
4. **Third-party cookie setting**:
   - Add setting `blockThirdPartyCookies` (default true) read before ready; when true append `enable-features=ForceThirdPartyCookieBlockingEnabled` once (merge with any other `enable-features` value instead of overwriting). Provide restart-required UX if changed.
   - Keep Chromium storage partitioning enabled (never add `--disable-features=ThirdPartyStoragePartitioning`).
   - Add integration test pages/iframe fixture: first-party cookie present/sent; third-party iframe cookie neither sent nor readable (`document.cookie` empty) when enabled; storage partitioning isolates `localStorage`/IndexedDB between two top-level sites when allowed.
   - On Electron upgrades, verify `ForceThirdPartyCookieBlockingEnabled` still exists and works; if it disappears, fall back to documented Electron `webRequest` shim with documented limitations or a setting to disable (do not silently lose protection).
   - If per-site exceptions become required, evaluate a custom webRequest policy layer instead of the Chromium flag (accepting its weaker coverage); do not delay default protection for an exception UI unless product requires it.
5. **Per-session handler centralization**:
   - `permissions.ts`: attach `setPermissionRequestHandler`/`setPermissionCheckHandler` once per Session (not per tab); identify requesting tab via `webContents.id` → tab record / container; key remembered decisions by `(containerId, origin, permission)` and clear them on container clear; ensure every web-loading session (tabs, containers, AI panel) gets the deny-by-default handlers.
   - `download-manager.ts`: attach a single `will-download` listener per session (idempotent per Session; avoid `removeAllListeners` clobbering other listeners); `null-protocol.ts` already hooks `session-created` to register `null://` on new sessions [null-protocol.ts:476-481].
   - `privacy-manager.ts`: replace `clearTabsSessionData()` open-tab partition enumeration with registry-driven `clearData()` across default container, all containers, AI session, and `defaultSession`; clear permission decisions for all containers. Consider clearing on last-window-close on macOS if "closing Null forgets" is expected despite app remaining resident.
   - Remove dead/typo helper `trackPartionOf` in `tab-manager.ts` during implementation if still unused.
6. **Persistence opt-in (separate ticket/PR)**:
   - Add setting (default off) choosing `persist:null-default`; document disk writes in PR + README (`AGENTS.md` requirement). Do not persist bookmarks/history (session-only invariant unchanged).
7. **Performance validation**:
   - Measure using `app.getAppMetrics()` [S19]: tabs in shared default vs current per-tab partitions; container count impact; review `backgroundThrottling: false` as a separate perf improvement.

---

## 11. Open questions / verification needed

- Does `ForceThirdPartyCookieBlockingEnabled` behave identically in Electron 44's in-memory and persistent sessions (not just Chrome profiles)? Verify with a runtime test; source shows `CookieSettings` constructed per profile with the helper [S12][S20].
- Does Electron/Chromium 152's Storage Access API surface any prompt/handler in Electron (or auto-grant/deny)? It affects embedded login compatibility; test.
- Exact memory delta per extra `Session` is not documented; benchmark before deciding container limits.
- Product question: should "close window" on macOS clear the in-memory shared session even while the process remains alive? Current `cleanupOnQuit` runs on non-darwin `window-all-closed` only [privacy-manager.ts, main.ts].
- OAuth providers that open popups from a `sensitive` domain: decide whether to allow with warning or keep existing sensitive-warning flow; current `setWindowOpenHandler` opens a pending tab + warning for sensitive URLs [tab-manager.ts:622-627], which must not regress.

---

## Sources

All primary sources accessed 2026-12-23.

- **[S1]** Electron v44.4.5 release metadata — Chromium 152.0.7977.130, Node 24.21.0, V8 15.2.124.28, released 2026-09-23. https://releases.electronjs.org/release/v44.4.5
- **[S2]** Electron v44.4.5 `session` API docs (also https://www.electronjs.org/docs/latest/api/session) — `fromPartition` in-memory vs `persist:`, default session persistent, `isPersistent`/`storagePath`, `clearStorageData`, `clearData`, `cookies`, `webRequest`, no session destroy API. https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/session.md
- **[S3]** Electron v44.4.5 `WebPreferences` docs — `session`/`partition` options, `backgroundThrottling` window-wide effect. https://www.electronjs.org/docs/latest/api/structures/web-preferences (raw: https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/structures/web-preferences.md)
- **[S4]** Electron v44.4.5 `webContents` docs — navigation event order, `will-navigate` limits, `did-navigate`, readonly `session`, `opener`, `did-create-window`. https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/web-contents.md
- **[S5]** Electron `window.open` / `setWindowOpenHandler` docs — action allow/deny, `overrideBrowserWindowOptions`, `createWindow`, `outlivesOpener`, `about:blank` WebPreferences copy; `WindowOpenHandlerResponse` structure. https://www.electronjs.org/docs/latest/api/window-open and https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/structures/window-open-handler-response.md
- **[S6]** Electron `WebRequest` docs — details fields (`url`, `initiatorOrigin`, `frame`, `webContents`, `resourceType`), only last listener per event. https://www.electronjs.org/docs/latest/api/web-request
- **[S7]** Electron v44.4.5 `Cookies` docs — get/set/remove/flushStore and flush batching (30 s / 512 ops). https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/cookies.md and https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/structures/cookie.md
- **[S8]** Electron command-line docs — `app.commandLine.appendSwitch` before ready; Chromium flags via `--enable-features=`; note no documented complete Chromium switch list and version-matching. https://www.electronjs.org/docs/latest/api/command-line-switches and https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/command-line.md
- **[S9]** Electron v44.4.5 `WebFrameMain` docs — `frame.url`, `frame.origin`, `frame.top`. https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/web-frame-main.md
- **[S10]** Chromium 152.0.7977.130 `net/base/features.cc` — `kThirdPartyStoragePartitioning` ENABLED_BY_DEFAULT; `kForceThirdPartyCookieBlocking` ("ForceThirdPartyCookieBlockingEnabled") DISABLED_BY_DEFAULT; `kThirdPartyPartitionedStorageAllowedByDefault` ENABLED_BY_DEFAULT. https://raw.githubusercontent.com/chromium/chromium/152.0.7977.130/net/base/features.cc
- **[S11]** Chromium 152 `net/cookies/cookie_util.cc` — `IsForceThirdPartyCookieBlockingEnabled()` requires both `kForceThirdPartyCookieBlocking` and `kThirdPartyStoragePartitioning`. https://raw.githubusercontent.com/chromium/chromium/152.0.7977.130/net/cookies/cookie_util.cc
- **[S12]** Chromium 152 `components/content_settings/core/browser/cookie_settings.cc` — initializes and forces `ShouldBlockThirdPartyCookiesInternal()` true when force flag is enabled. https://raw.githubusercontent.com/chromium/chromium/152.0.7977.130/components/content_settings/core/browser/cookie_settings.cc
- **[S13]** Privacy Sandbox — Storage Partitioning (implementation status, affected APIs, chained iframes, Blob URL partitioning Chrome 137, disable flag for testing). https://privacysandbox.google.com/cookies/storage-partitioning (also https://developer.chrome.com/docs/privacy-security/storage-partitioning)
- **[S14]** Privacy Sandbox feature status, last updated 2026-12-17 — storage/network state partitioning and CHIPS/Storage Access continue to support; Privacy Sandbox ad APIs deprecated/removed; site is historical archive for deprecated APIs. https://privacysandbox.google.com/overview/status
- **[S15]** Privacy Sandbox blog, "Next steps for Privacy Sandbox and tracking protections in Chrome", April 22, 2025 — maintain third-party cookie choice in Chrome, no standalone 3P cookie prompt, Incognito already blocks third-party cookies by default. https://privacysandbox.google.com/blog/privacy-sandbox-next-steps (see also https://blog.google/products-and-platforms/products/chrome/privacy-sandbox-tracking-protection/ for earlier 1% Tracking Protection test context)
- **[S16]** Tor Browser Design and Implementation, §4.5 Cross-Origin Identifier Unlinkability — first-party isolation scoped to URL-bar domain, double-keying cookies, `privacy.firstparty.isolate=true`, third-party cookies disabled (`network.cookie.cookieBehavior=1`), per-identifier isolation list. https://2019.www.torproject.org/projects/torbrowser/design/ (canonical: https://www.torproject.org/projects/torbrowser/design/)
- **[S17]** Tor Project Support — Fingerprinting protections: first-party isolation. https://support.torproject.org/tor-browser/features/fingerprinting-protections/
- **[S18]** Mozilla Security Blog, "Firefox 86 Introduces Total Cookie Protection", 2021-02-23 — separate cookie jar per website, evolution of Tor Browser's First-Party-Isolation, limited exception for third-party login providers. https://blog.mozilla.org/security/2021/02/23/total-cookie-protection/
- **[S19]** Electron v44.4.5 `app` docs — `app.getAppMetrics()` process memory/CPU statistics suitable for benchmarking. https://raw.githubusercontent.com/electron/electron/v44.4.5/docs/api/app.md
- **[S20]** Chromium 152 `chrome/browser/content_settings/cookie_settings_factory.cc` — `CookieSettings` receives `profile->IsIncognitoProfile()`; normal profile behavior follows `kCookieControlsMode` pref (not Chrome Incognito). https://raw.githubusercontent.com/chromium/chromium/152.0.7977.130/chrome/browser/content_settings/cookie_settings_factory.cc
- **Null code references** (this worktree at `origin/main`): `src/main/tab-manager.ts:455-458,479-630,688-701,1049-1072`; `src/main/permissions.ts:32,89-133`; `src/main/main.ts:15-20`; `src/main/null-protocol.ts:466-482`; `src/main/ai-panel-manager.ts:36,40,83`; `src/main/download-manager.ts:62-66`; `src/main/privacy-manager.ts:15-39`; `src/main/ipc/index.ts:384`.
