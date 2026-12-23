import { ipcRenderer, webFrame } from 'electron';
import { buildProfilePatchScript } from './shared/profile-patch';
import type { ProfilePatch } from './shared/types';

/**
 * Runs in every frame of tab/AI-panel web contents (main frame + iframes).
 * Patches the page-visible browser identity before page scripts execute so
 * cross-origin challenge iframes see the same UA/platform/Client Hints as the
 * top-level page. Do not expose anything through contextBridge here.
 */
try {
  const profile = ipcRenderer.sendSync('null:profile:get') as ProfilePatch | null;
  if (profile) {
    void webFrame.executeJavaScript(buildProfilePatchScript(profile)).catch(() => undefined);
  }
} catch {
  /* profile bridge unavailable: pages keep the native identity */
}
