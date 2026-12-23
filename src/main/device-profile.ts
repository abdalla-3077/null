import path from 'node:path';
import { app, session, type Session, type WebContentsView } from 'electron';
import { DEVICE_PROFILES } from '../shared/config';
import { buildProfilePatchScript } from '../shared/profile-patch';
import { defaultDeviceProfileId, type ClientHintsMeta, type DeviceProfile, type DeviceProfileId, type ProfilePatch } from '../shared/types';
import { getSetting, setSetting } from './settings-store';

const ACCEPT_LANGUAGES = 'en-US,en';
const attachedSessions = new WeakSet<Session>();

/** Resolves the active device profile, falling back to the host OS default. */
export function getActiveDeviceProfile(): DeviceProfile {
  const id = getSetting('deviceProfile');
  return DEVICE_PROFILES[id] ?? DEVICE_PROFILES[defaultDeviceProfileId()] ?? DEVICE_PROFILES.linux;
}

/**
 * Older builds hard-coded the Linux profile for everyone. A desktop OS
 * profile that does not match the real host creates a UA/Client-Hints/JS
 * platform contradiction that breaks Cloudflare Turnstile and similar checks.
 * Migrate mismatched desktop selections once; users can still opt in again.
 */
export function migrateDeviceProfile(): void {
  try {
    if (getSetting('deviceProfileMigrated')) return;
    const host = defaultDeviceProfileId();
    const current = getSetting('deviceProfile');
    const desktopProfiles: DeviceProfileId[] = ['windows', 'macos', 'linux'];
    if (desktopProfiles.includes(current) && current !== host) {
      setSetting('deviceProfile', host);
    }
    setSetting('deviceProfileMigrated', true);
  } catch {
    /* settings unavailable */
  }
}

/** Keeps Electron's global fallback UA free of app/Electron brand tokens. */
export function syncAppUserAgentFallback(): void {
  try {
    app.userAgentFallback = getActiveDeviceProfile().userAgent;
  } catch {
    /* ignore */
  }
}

function replaceHeader(
  headers: Record<string, string | string[]>,
  targetName: string,
  value: string,
): void {
  const lower = targetName.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) delete headers[key];
  }
  headers[targetName] = value;
}

function syncClientHintHeaders(
  headers: Record<string, string | string[]>,
  hints: ClientHintsMeta | null,
  url: string,
): void {
  const hintMap: Record<string, string | undefined> = hints
    ? {
        'sec-ch-ua': hints.brand,
        'sec-ch-ua-full-version-list': hints.fullVersionList,
        'sec-ch-ua-mobile': hints.mobile,
        'sec-ch-ua-platform': hints.platform,
        'sec-ch-ua-arch': hints.arch,
      }
    : {};

  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (!lower.startsWith('sec-ch-ua')) continue;
    const replacement = hintMap[lower];
    if (replacement !== undefined) {
      headers[key] = replacement;
    } else if (!hints || lower === 'sec-ch-ua-platform-version' || lower === 'sec-ch-ua-model') {
      delete headers[key];
    }
  }

  // Electron omits low-entropy Sec-CH-UA headers on navigations, OOPIF iframes,
  // and Worker requests; ensure HTTPS requests send them consistently.
  if (hints && /^https:\/\//i.test(url)) {
    replaceHeader(headers, 'Sec-CH-UA', hints.brand);
    replaceHeader(headers, 'Sec-CH-UA-Mobile', hints.mobile);
    replaceHeader(headers, 'Sec-CH-UA-Platform', hints.platform);
  }
}

function attachSessionHeaderHook(ses: Session): void {
  if (attachedSessions.has(ses)) return;
  attachedSessions.add(ses);
  try {
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      const profile = getActiveDeviceProfile();
      const requestHeaders = { ...details.requestHeaders };
      // Align UA and Client Hints across navigations, iframes, and Web/Service Workers
      // so security verifiers do not see Electron/version mismatches.
      replaceHeader(requestHeaders, 'User-Agent', profile.userAgent);
      syncClientHintHeaders(requestHeaders, profile.clientHints, details.url);
      callback({ requestHeaders });
    });
  } catch {
    /* session may not support webRequest */
  }
}

/**
 * Configures a partition's Session before creating a WebContentsView so
 * cross-origin OOPIF iframes and Workers inherit the profile UA from creation.
 */
export function prepareDeviceProfileSession(partition: string): Session {
  const ses = session.fromPartition(partition);
  const profile = getActiveDeviceProfile();
  try {
    ses.setUserAgent(profile.userAgent, ACCEPT_LANGUAGES);
  } catch {
    /* ignore */
  }
  attachSessionHeaderHook(ses);
  return ses;
}

/** Payload the tab preload uses to patch the page-visible identity. */
export function getActiveProfilePatch(): ProfilePatch {
  const profile = getActiveDeviceProfile();
  return {
    userAgent: profile.userAgent,
    platform: profile.platform,
    userAgentData: profile.userAgentData,
  };
}

export function tabPreloadPath(): string {
  return path.join(__dirname, 'tab-preload.js');
}

/** Applies the active device profile to both the WebContents and its Session. */
export function applyDeviceProfileToView(view: WebContentsView): void {
  const profile = getActiveDeviceProfile();
  try {
    view.webContents.session.setUserAgent(profile.userAgent, ACCEPT_LANGUAGES);
  } catch {
    /* ignore */
  }
  try {
    view.webContents.setUserAgent(profile.userAgent);
  } catch {
    /* ignore */
  }
  attachSessionHeaderHook(view.webContents.session);
  try {
    const script = buildProfilePatchScript(getActiveProfilePatch());
    for (const frame of view.webContents.mainFrame.framesInSubtree) {
      void frame.executeJavaScript(script, false).catch(() => undefined);
    }
  } catch {
    /* ignore */
  }
}
