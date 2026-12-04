import { app, session } from 'electron';
import { clearCertApprovals, clearClosedTabs, clearTabsSessionData } from './tab-manager';
import { clearAiSessionData } from './ai-panel-manager';
import { resetPermissionMemory } from './permissions';
import { clearSessionStore } from './session-store';
import { cleanupLegacyInternalPages } from './null-protocol';

let downloadsClearer: (() => void) | null = null;

export function setDownloadsClearer(fn: () => void): void {
  downloadsClearer = fn;
}

async function clearDefaultSessionData(): Promise<void> {
  const ses = session.defaultSession;
  if (!ses) return;
  await Promise.allSettled([
    ses.clearStorageData(),
    ses.clearCache(),
    ses.clearHostResolverCache(),
  ]);
}

export async function clearPrivacyData(): Promise<void> {
  resetPermissionMemory();
  clearSessionStore();
  clearClosedTabs();
  clearCertApprovals();
  try {
    downloadsClearer?.();
  } catch {
    /* ignore */
  }
  await Promise.allSettled([
    clearTabsSessionData(),
    clearAiSessionData(),
    clearDefaultSessionData(),
    cleanupLegacyInternalPages(),
  ]);
}

export async function cleanupOnQuit(): Promise<void> {
  try {
    await clearPrivacyData();
  } catch {
    /* ignore */
  }
  try {
    app.releaseSingleInstanceLock?.();
  } catch {
    /* ignore */
  }
}
