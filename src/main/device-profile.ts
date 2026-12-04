import { app, type Session, type WebContentsView } from 'electron';
import { DEVICE_PROFILES } from '../shared/config';
import { defaultDeviceProfileId, type ClientHintsMeta, type DeviceProfile } from '../shared/types';
import { getSetting } from './settings-store';

const ACCEPT_LANGUAGES = 'en-US,en';
const attachedSessions = new WeakSet<Session>();

/** Resolves the active device profile, falling back to the host OS default. */
export function getActiveDeviceProfile(): DeviceProfile {
  const id = getSetting('deviceProfile');
  return DEVICE_PROFILES[id] ?? DEVICE_PROFILES[defaultDeviceProfileId()] ?? DEVICE_PROFILES.linux;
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
      syncClientHintHeaders(requestHeaders, profile.clientHints);
      callback({ requestHeaders });
    });
  } catch {
    /* session may not support webRequest */
  }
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
}
