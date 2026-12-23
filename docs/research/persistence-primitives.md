# Secure opt-in persistence primitives for browser data

Date: 2026-12-23
Issue: [#14](https://github.com/abdalla-3077/null/issues/14)
Status: research findings (no app code changed)

## Question

What primitives can Null use to persist opt-in user data (bookmarks, history,
passwords/passkeys, extensions, per-site "remember me", downloads list)
securely across Windows, macOS and Linux, while preserving the session-only
default and avoiding silent persistent identifiers?

## Current Null baseline (for constraints)

- Bookmarks and history are in-memory only (`src/main/session-store.ts:1-12`);
  history is capped at 500 entries (`src/main/session-store.ts:10`).
- Downloads list is an in-memory `Map` (`src/main/download-manager.ts:43-45`).
- Settings are persisted through `electron-store` as one JSON file
  (`src/main/settings-store.ts:1-13`).
- Privacy wipe clears in-memory stores, closes tab/AI session data, and clears
  the default session's storage/cache/host-resolver cache
  (`src/main/privacy-manager.ts:13-38`). On quit it calls the same wipe
  (`src/main/privacy-manager.ts:40-47`).
- Tabs use non-`persist:` partitions, e.g. `partition: null-tab-${id}`
  (`src/main/tab-manager.ts:693`); AI panel uses `partition: 'null-ai'`
  (`src/main/ai-panel-manager.ts:36`). Electron treats partitions without the
  `persist:` prefix as in-memory sessions; the default `BrowserWindow`
  session is persistent ([Electron v44.4.5 session docs](https://github.com/electron/electron/blob/v44.4.5/docs/api/session.md)).
- `settings-store.ts` (existing preferences) is already a persistent file; the
  opt-in persistence feature should not add browsing data to it.

## Findings

### 1. Electron `safeStorage` (the OS-backed key primitive)

Electron 44.4.5 (Chromium 152.0.7977.130, Node v24.21.0 — see
[`DEPS`](https://github.com/electron/electron/blob/v44.4.5/DEPS)) exposes both
synchronous and asynchronous `safeStorage` APIs. The v44.4.5 docs explicitly
recommend the async API (`encryptStringAsync` / `decryptStringAsync`) because it
is non-blocking, supports key rotation (`shouldReEncrypt`), and handles
temporary unavailability ([safe-storage.md](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md);
implementation in [`electron_api_safe_storage.cc`](https://github.com/electron/electron/blob/v44.4.5/shell/browser/api/electron_api_safe_storage.cc)).
Later docs mark the synchronous API deprecated for removal in Electron 46
([latest safe-storage docs](https://www.electronjs.org/docs/latest/api/safe-storage)),
so new code should use the async API now.

Platform backends and threat model (all from
[Electron v44.4.5 safe-storage.md](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md)):

- **macOS**: key is stored in Keychain Access; protects content from other
  users and other apps in the same userspace. Access can block to collect user
  input. macOS should be consistently **code signed**; without a stable
  signature, macOS may treat updates as a different app and re-prompt for
  Keychain access ([v44.4.5 safe-storage.md](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md#platform-specific-key-providers);
  [code-signing docs](https://github.com/electron/electron/blob/v44.4.5/docs/tutorial/code-signing.md#macos-apis-that-require-code-signing)).
- **Windows**: key is protected with DPAPI (`CryptProtectData`). Microsoft
  documents that typically only a user with the same logon credentials on the
  same computer can decrypt, and DPAPI adds an integrity MAC
  ([Microsoft Learn CryptProtectData](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)).
  Electron's doc is explicit that this protects from other users on the
  machine, **not from other apps running in the same userspace**.
- **Linux**: uses a secret store (`kwallet`, `kwallet5`, `kwallet6`,
  `gnome-libsecret`, and in the async API the portal Secret D-Bus service /
  Secret Service API with a fallback provider). If no secret store is
  available, Electron documents that values are encrypted with a hardcoded
  plaintext password and `safeStorage.getSelectedStorageBackend()` returns
  `basic_text`; the same backend is selected with
  `--password-store="basic"`. The v44.4.5 docs also note Linux calls can block
  if a password manager is available ([safe-storage.md](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md);
  [v44.4.5 docs, Linux platform providers](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md#platform-specific-key-providers)).
  `setUsePlainTextEncryption()` explicitly forces this Linux fallback; it is a
  no-op elsewhere ([safe-storage.md](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md#safestoragegetselectedstoragebackend-linux)).

Timing / lifecycle:

- `safeStorage` must be used after `app` is `ready`; before that
  `isEncryptionAvailable()` returns `false`, `getSelectedStorageBackend()`
  returns `unknown`, and the synchronous encrypt/decrypt calls throw
  "cannot be used before app is ready" ([v44.4.5 source](https://github.com/electron/electron/blob/v44.4.5/shell/browser/api/electron_api_safe_storage.cc)).
- The async encryptor initializes lazily on first
  `isAsyncEncryptionAvailable()` / `encryptStringAsync()` /
  `decryptStringAsync()` after ready; initialization is async and can resolve
  false before ready ([v44.4.5 source](https://github.com/electron/electron/blob/v44.4.5/shell/browser/api/electron_api_safe_storage.cc)).
- `decryptStringAsync` resolves `{ result, shouldReEncrypt }`; when
  `shouldReEncrypt` is true (key rotation or better key available), callers
  should re-encrypt and persist the new ciphertext. It can reject with
  "temporarily unavailable", which should be treated as a locked store, not
  data corruption ([safe-storage.md](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md)).
- `safeStorage` encrypts/decrypts **strings**, returns a `Buffer`; it is not a
  database, does not provide per-record access control, and there is no
  Electron API to enumerate/delete the underlying OS key. On Windows and Linux
  it is primarily protection at rest against other OS users/offline disk
  access; malware running as the same user can call it too.

**Implication:** `safeStorage` is the right primitive for wrapping an
application data-encryption key (or small secrets), not for encrypting every
row/file directly.

### 2. Storage engine choices

| Option | Fit | Key constraints / sources |
|---|---|---|
| `electron-store` (current settings store) | Small settings only | README says it is not a database, reads/writes the whole JSON file on every change, and is very slow with even ~1 MB+; the `encryptionKey` option is "not intended for security purposes" because the key is in plaintext Node.js app code (obfuscation only), default cipher is `aes-256-cbc` (unauthenticated) ([electron-store v8.2.0 README](https://github.com/sindresorhus/electron-store/blob/v8.2.0/readme.md)). Keep it for preferences, not browser data/vault. |
| SQLite (e.g. Node's built-in `node:sqlite`) | Recommended for bookmarks/history/downloads/per-site metadata/password vault records (possibly large, queryable, transactional) | Electron 44.4.5 ships Node v24.21.0 ([DEPS](https://github.com/electron/electron/blob/v44.4.5/DEPS)); `node:sqlite` has existed since Node v22.5.0 and is a release candidate in Node v24.15+ ([Node v24.21.0 sqlite docs](https://raw.githubusercontent.com/nodejs/node/v24.21.0/doc/api/sqlite.md)). SQLite is designed as an application file format and avoids a server, but allows one writer at a time; it is a poor fit for very large data (> single file / high concurrency) ([SQLite Appropriate Uses](https://www.sqlite.org/whentouse.html)). Public SQLite does **not** encrypt database files by itself; see [SQLite security docs](https://www.sqlite.org/security.html) and encrypt sensitive columns/records at the app layer. |
| SQLCipher (SQLite fork) | Optional if whole-file SQLCipher encryption is required | Adds 256-bit AES on-the-fly encryption, tamper detection, memory sanitization, KDF; linking requires a native library build with a crypto provider ([SQLCipher README](https://github.com/sqlcipher/sqlcipher/blob/master/README.md)). Adds native-module packaging/rebuild cost across Windows/macOS/Linux; still needs a key source (wrap with `safeStorage`). |
| Flat files / blobs (favicons, attachments, extension dirs) | Blobs/assets alongside SQLite metadata | Store under an app-specific subdirectory of `app.getPath('userData')`, not directly in `userData` (Electron warns Chromium also owns subdirs like `Cache`, `GPUCache`, `Local Storage`, and `userData` may be backed up to cloud storage) ([Electron v44.4.5 app docs](https://github.com/electron/electron/blob/v44.4.5/docs/api/app.md#appgetpathname)). Set restrictive owner-only permissions on POSIX (`0600` files / `0700` dirs) and validate paths. Write atomically (temp + rename) for non-SQLite files. |
| Chromium/Electron session storage (`localStorage`, IndexedDB, cookies via `persist:` partition) | Only for opted-in site state actually needed by Chromium | Managed by Chromium under `session.getStoragePath()` / `sessionData`; need the `persist:` partition prefix for a persistent session ([session docs](https://github.com/electron/electron/blob/v44.4.5/docs/api/session.md)). Electron offers no field-level encryption or schema control there; treat as plaintext-on-disk session data, and wipe with `ses.clearData()` / `clearStorageData()` plus `clearCache()` and `clearAuthCache()`. |
| `keytar` (native OS credential store) | Do **not** adopt | Upstream repo is archived/read-only since Dec 15, 2022 ([atom/node-keytar](https://github.com/atom/node-keytar)); it is a native module and duplicates what `safeStorage` already provides. |

Recommended encryption-at-rest pattern (envelope encryption):

1. On explicit opt-in, generate a random 32-byte data-encryption key (DEK)
   (`crypto.randomBytes`, [Node v24 crypto docs](https://nodejs.org/docs/latest-v24.x/api/crypto.html)).
2. Wrap the DEK as a base64 string with `safeStorage.encryptStringAsync()`
   after `app.whenReady()`; persist the wrapped DEK in a small metadata file /
   row. Use `decryptStringAsync()` and handle `shouldReEncrypt`; if temporarily
   unavailable, fail closed and show a locked state.
3. Encrypt sensitive records/fields with AES-256-GCM (random 96-bit nonce,
   auth tag, AAD binding schema version/table/row id/origin) using Node
   `crypto` ([Node v24 crypto docs](https://nodejs.org/docs/latest-v24.x/api/crypto.html)).
   Do not call `safeStorage` per row (async/keychain round-trips, string-only,
   key rotation awkwardness).
4. For higher-risk secrets (passwords), support a user-passphrase-derived
   unlock key (`crypto.scrypt`) as an alternative/additional wrapper; that
   avoids depending on a weak Linux desktop secret store and gives a lock
   screen. Never auto-fallback to `basic_text` silently.
5. On Linux after ready, check `safeStorage.getSelectedStorageBackend()`.
   `basic_text` (or unavailable) must mean **"not encrypted at rest"**: deny
   sensitive persistence by default, or offer explicit user acknowledgment /
   passphrase mode. Never call `setUsePlainTextEncryption(true)` as a silent
   fallback.
6. On macOS, plan for stable code signing/notarization from the start; unsigned
   or ad-hoc builds cause repeated Keychain prompts across updates
   ([safe-storage.md](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md)).

### 3. Passkeys / WebAuthn in Electron

- **Electron 44.4.5 macOS**: `app.configureWebAuthn(options)` supports only
  `touchID` (`keychainAccessGroup`, optional `promptReason`). Until called,
  `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`
  resolves false and platform-authenticator requests are not serviced.
  Credentials are stored in the macOS Keychain, bound to the Secure Enclave,
  are **device-bound and not synced via iCloud Keychain**, and require a Mac
  with Secure Enclave plus the matching `keychain-access-groups` entitlement.
  Electron generates/persists a per-session metadata secret in prefs
  ([app.md v44.4.5](https://github.com/electron/electron/blob/v44.4.5/docs/api/app.md#appconfigurewebauthnoptions-macos)).
- **macOS caveat for ephemeral sessions**: because the metadata secret is
  persisted in prefs, a passkey created in a non-persistent session is written
  permanently to Keychain/Secure Enclave while its metadata secret is lost on
  quit, leaving an orphaned credential and keychain item; the same issue notes
  this happens globally once `touchID` is configured
  ([electron/electron#52302](https://github.com/electron/electron/issues/52302)).
  Do not enable `configureWebAuthn` in Null's session-only mode.
- **Newer macOS platform passkeys**: `app.configureWebAuthn({ platformPasskeys:
  true })` (served by any system credential provider, iCloud Keychain,
  1Password, etc.) and `select-webauthn-authenticator` were added after/around
  Electron 45 ([PR #51563](https://github.com/electron/electron/pull/51563);
  main-branch docs/API mention it), with follow-up bug fixes such as
  [PR #52682](https://github.com/electron/electron/pull/52682) (labeled 45-x-y,
  no backport) and an open UV bug
  ([#56080](https://github.com/electron/electron/issues/56080)). This API is
  not in the pinned Electron 44.4.5 surface; treat platform passkeys as a
  future-upgrade item, not v1.
- **Windows**: Chromium/Electron delegates WebAuthn to Windows' native
  authenticator (`webauthn.dll` / Windows Hello); the system "Windows
  Security" passkey dialog appears for requests, and Electron cannot manage
  those credentials. There are known UX/behavior issues around conditional
  mediation and premature prompts ([#41472](https://github.com/electron/electron/issues/41472),
  [PR #56372](https://github.com/electron/electron/pull/56372),
  [#27355](https://github.com/electron/electron/issues/27355)). Credentials
  live in Windows' store, not Null's.
- **Linux**: no system WebAuthn UI/platform authenticator; external security
  keys are limited, PIN-protected keys/blocked resident passkeys hit missing
  PIN UI and even a crash issue ([#54317](https://github.com/electron/electron/issues/54317),
  [PR #55426](https://github.com/electron/electron/pull/55426) adds a PIN event
  in late 2026; [#24573](https://github.com/electron/electron/issues/24573)).
  Do not promise passkeys on Linux.
- **App-managed passkeys / credentials**: Electron exposes WebAuthn request
  routing (`select-webauthn-account` session event, account metadata only) but
  no public API to create, list, export, or delete passkeys in an app-owned
  store; Chromium's credential manager is not shipped. `PasswordCredential`
  style credentials fail with `NotSupportedError` without the password-manager
  integration ([electron/electron#48406](https://github.com/electron/electron/issues/48406)).
  Building a custom WebAuthn authenticator/vault is not a small API task; for
  v1 rely on OS authenticators (and accept OS-owned storage) or defer
  passkeys.
- **Wipe consequence**: OS-managed passkeys are outside Electron's
  `clearStorageData`/`clearData` and survive Null's wipe/profile clear; only
  the user can remove them via OS settings/keychain. This conflicts with a
  "wipe everything" promise unless the feature clearly states the boundary.

### 4. Chromium password manager / autofill in Electron

- Electron does not ship Chromium's `//chrome` layer, including Chrome's
  password manager UI/save prompt and autofill credential storage. Maintainers
  closed requests as won't-do: [#33803](https://github.com/electron/electron/issues/33803)
  ("Electron does not expose any of Chromiums `//chrome` layer…"), and
  [#34902](https://github.com/electron/electron/issues/34902) ("Electron won't
  be hooking or exposing Chrome's password manager functionality").
- `navigator.credentials` password/public-key support that depends on the
  credential manager is not wired up; users see `NotSupportedError` for
  public-key credentials in Electron where Chromium/Chrome works
  ([#48406](https://github.com/electron/electron/issues/48406)).
- macOS system Password AutoFill providers (1Password, Apple Passwords, etc.)
  for inline HTML credential fields are also not provided by Electron as of
  Sep 2026 ([#54142](https://github.com/electron/electron/issues/54142)).
- **Implication**: if Null persists passwords, it must implement its own save
  prompt, reveal/copy UI, vault, and import/export. There is no built-in
  save-prompt or Chrome password-manager import/export API. Export should be
  explicit, user-confirmed, and encrypted (or hard-warned if clear text);
  import should be an explicit file picker + parser, never silent scanning of
  other browsers' profiles. Keep passwords behind the strongest opt-in
  (passphrase-derived key) and do not imply browser autofill parity.
- For extensions: Electron must call `loadExtension` on every boot; it does not
  remember loaded extensions across restarts and does not support packed
  `.crx`; loading into in-memory sessions is unsupported/throws
  ([session docs v44.4.5](https://github.com/electron/electron/blob/v44.4.5/docs/api/session.md)).
  Persisting extension files/settings is therefore app-managed and high-risk;
  keep it a separate explicit opt-in with integrity checks and no silent
  auto-load.

### 5. Wipe semantics and limits

- **Per-item wipe**: delete the record and blob; in SQLite enable
  `PRAGMA secure_delete=ON` or run `VACUUM` after deletes, and checkpoint WAL
  so deleted content is not left in `-wal`/freelist pages
  ([SQLite PRAGMA docs](https://www.sqlite.org/pragma.html#pragma_secure_delete)).
  The pragma only covers ordinary tables (shadow tables need separate
  handling) and is best-effort; also clear search/index caches, logs, and
  thumbnails. For Chromium-managed data, `ses.clearData([options])` is
  documented as more thorough than `clearStorageData()`; note clearing cookies
  by origin operates at the registrable-domain level
  ([session docs v44.4.5](https://github.com/electron/electron/blob/v44.4.5/docs/api/session.md)).
- **Clear-all wipe**: close DB handles, delete the wrapped DEK first (or
  delete DB + wrapped DEK together), delete DB/WAL/SHM/journal and blob
  directory, then clear persistent session data (`clearData()`,
  `clearStorageData()`, `clearCache()`, `clearAuthCache()`, cookies). Destroying
  the wrapped DEK is cryptographic erase for app ciphertext; NIST SP 800-88r2
  describes cryptographic erase as a purge sanitization technique requiring
  sanitization of all copies of target keys and notes it cannot sanitize
  plaintext that was previously stored unencrypted
  ([NIST SP 800-88r2, Sep 2025](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-88r2.pdf),
  §§3.1.2, 3.2). NIST SP 800-88 Rev. 1 is withdrawn (superseded by Rev. 2 on
  2025-09-26) ([NIST CSRC](https://csrc.nist.gov/pubs/sp/800/88/r2/final)).
- **SSD/secure-erase reality**: NIST SP 800-88r2 says overwriting is not a
  reliable sanitization method for SSDs with overprovisioning/wear leveling;
  it cannot address all cells through the standard read/write interface, and
  dedicated vendor sanitize commands or cryptographic erase/purge are needed
  for stronger assurances (§3.1.1-3.1.2). An Electron app cannot issue
  ATA/NVMe sanitize or guarantee physical purge; SQLite `secure_delete` and
  file deletion are logical/best-effort only. Do not market wipe as
  forensic-grade secure erase; document "removes app access and destroys the
  app-wrapped key; underlying storage/backups/OS snapshots may retain
  remnants." Also note OS-managed passkey/keychain material is outside app
  wipe.
- **Preserve session-only default / no silent identifiers**:
  - Keep bookmarks, history, downloads list, cookies/site storage, extensions,
    and vaults in memory by default; create persistent files only after an
    explicit per-category setting is enabled. Do not write any persistent
    record (including "first run" markers, telemetry IDs, or derived machine
    IDs) on startup.
  - Use non-`persist:` partitions for browsing sessions; only create a
    `persist:` partition when "remember me"/site persistence is opted in, and
    wipe it when the setting is turned off. Store the setting itself in
    `settings-store` only; do not store browsing history there.
  - Avoid storing the same sensitive data in multiple places (e.g., both
    encrypted SQLite and plaintext Chromium session storage); choose one owner
    per data type so wipe is complete and auditable.
  - Existing `privacy-manager.cleanupOnQuit` only runs on normal quit; a crash
    can leave persistent default-session artifacts, so new opt-in stores must
    not rely on quit-time wipe and should avoid inheriting default-session
    persistence.

## Recommendation (constraints to carry into implementation)

1. **Default deny / explicit opt-in per data type**, with one schema-versioned
   store and clear data-ownership map. No persistent identifiers; no writes
   before toggle.
2. **SQLite via `node:sqlite`** (Electron 44.4.5 ships Node v24.21.0) for
   bookmarks/history/downloads/per-site metadata/password vault records; blobs
   in an app-specific directory under `userData` with owner-only permissions.
   Keep `electron-store` for small settings only. Do not adopt `keytar`
   (archived).
3. **Envelope encryption**: random per-install DEK wrapped by
   `safeStorage.encryptStringAsync()` after `app.whenReady()`, AES-256-GCM
   (random nonce + AAD) for sensitive fields/records. Handle
   `shouldReEncrypt`, temporary unavailability, and backend changes; rotate by
   re-wrapping DEK. Require `isAsyncEncryptionAvailable()` to resolve true and
   deny persistent sensitive data on Linux `basic_text` unless the user
   explicitly opts into a passphrase-derived key mode (or clearly labeled
   unencrypted mode). Consistent macOS code signing is a release prerequisite.
4. **Passwords**: no Chromium password manager/autofill; any vault is custom
   and should be gated by a user passphrase unlock. No built-in save prompt;
   implement app-owned UI and explicit encrypted export/import. Do not claim
   Chrome autofill parity.
5. **Passkeys**: do not ship app-managed passkeys in v1. If added later,
   enable only an explicit persistent profile using OS platform authenticators
   (`configureWebAuthn` macOS Touch ID in 44.4.5; newer platform-passkeys API
   needs an Electron upgrade; Windows uses OS store; Linux unsupported). Never
   enable it in ephemeral sessions; document that OS credentials survive Null
   wipe and must be removed in OS settings. Verify Linux/PIN/conditional-UI
   issues are fixed in the chosen Electron version before promising support.
6. **Wipe semantics**: per-item delete with SQLite `secure_delete` + WAL
   checkpoint + blob deletion; clear-all closes DB, destroys wrapped DEK, deletes
   DB/WAL/SHM/blobs, and clears persistent Chromium session data with
   `clearData()`/`clearCache()`/`clearAuthCache()`. Document best-effort SSD
   limits (NIST SP 800-88r2) and OS-owned passkey limits; do not call it
   forensic secure erase.
7. **Preserve session-only default**: in-memory `Map`/arrays until opt-in;
   non-`persist:` partitions; no default-session persistence for browser data;
   disabling a feature wipes that feature's store immediately; crash-safe design
   cannot depend on quit-time cleanup.

## Sources (primary)

- Electron v44.4.5 [`safe-storage.md`](https://github.com/electron/electron/blob/v44.4.5/docs/api/safe-storage.md), [`electron_api_safe_storage.cc`](https://github.com/electron/electron/blob/v44.4.5/shell/browser/api/electron_api_safe_storage.cc), [`DEPS`](https://github.com/electron/electron/blob/v44.4.5/DEPS), [`app.md`](https://github.com/electron/electron/blob/v44.4.5/docs/api/app.md), [`session.md`](https://github.com/electron/electron/blob/v44.4.5/docs/api/session.md), [`code-signing.md`](https://github.com/electron/electron/blob/v44.4.5/docs/tutorial/code-signing.md)
- Electron latest `safeStorage` API notes ([electronjs.org](https://www.electronjs.org/docs/latest/api/safe-storage))
- Electron issues/PRs: [#33803](https://github.com/electron/electron/issues/33803), [#34902](https://github.com/electron/electron/issues/34902), [#41472](https://github.com/electron/electron/issues/41472), [#48406](https://github.com/electron/electron/issues/48406), [#52302](https://github.com/electron/electron/issues/52302), [#54142](https://github.com/electron/electron/issues/54142), [#54317](https://github.com/electron/electron/issues/54317), [#55426](https://github.com/electron/electron/pull/55426), [#56080](https://github.com/electron/electron/issues/56080), [#56372](https://github.com/electron/electron/pull/56372), [#24573](https://github.com/electron/electron/issues/24573), [#27355](https://github.com/electron/electron/issues/27355), [PR #51563](https://github.com/electron/electron/pull/51563), [PR #52682](https://github.com/electron/electron/pull/52682)
- Microsoft Learn: [`CryptProtectData`](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)
- `electron-store` v8.2.0 [README](https://github.com/sindresorhus/electron-store/blob/v8.2.0/readme.md); [`atom/node-keytar`](https://github.com/atom/node-keytar) (archived 2022-12-15)
- Node v24.21.0 [`sqlite.md`](https://raw.githubusercontent.com/nodejs/node/v24.21.0/doc/api/sqlite.md), [`crypto` docs](https://nodejs.org/docs/latest-v24.x/api/crypto.html)
- SQLite: [Appropriate Uses](https://www.sqlite.org/whentouse.html), [Security](https://www.sqlite.org/security.html), [PRAGMA](https://www.sqlite.org/pragma.html); SQLCipher [README](https://github.com/sqlcipher/sqlcipher/blob/master/README.md)
- NIST SP 800-88 Rev. 2 (Sep 2025) [PDF](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-88r2.pdf), [publication page](https://csrc.nist.gov/pubs/sp/800/88/r2/final)
