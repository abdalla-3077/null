import React from 'react';
import { useSessionStore, useSettingsStore, useUIStore } from '../stores';
import { DEVICE_PROFILES, SEARCH_ENGINES, SEARCH_ENGINE_ORDER, PRIVACY_LABEL, TRANSLATE_LANGUAGES, isValidHttpUrl } from '../../shared/config';
import { DEFAULT_SETTINGS, type AIProvider, type AppSettings } from '../../shared/types';
import { randomUUID } from '../uuid';
import { Icon, type IconName } from './icons';
import { BrandMark } from './BrandMark';

const WALLPAPERS = [
  { id: 'none', name: 'None', scene: 'none' },
  { id: 'coastal-dusk', name: 'Coastal dusk', scene: 'coastal' },
  { id: 'alpine-fog', name: 'Alpine fog', scene: 'alpine' },
  { id: 'desert-night', name: 'Desert night', scene: 'desert' },
  { id: 'forest-canopy', name: 'Forest canopy', scene: 'forest' },
  { id: 'arctic-glow', name: 'Arctic glow', scene: 'arctic' },
  { id: 'city-rain', name: 'City rain', scene: 'city' },
  { id: 'lavender-dusk', name: 'Lavender dusk', scene: 'lavender' },
  { id: 'fjord-morning', name: 'Fjord morning', scene: 'fjord' },
  { id: 'canyon-glow', name: 'Canyon glow', scene: 'canyon' },
  { id: 'aurora-mesh', name: 'Aurora mesh', scene: 'aurora' },
  { id: 'ink-tide', name: 'Ink tide', scene: 'ink' },
  { id: 'nebula-drift', name: 'Nebula drift', scene: 'nebula' },
] as const;

export type SettingsSectionId = 'general' | 'appearance' | 'search' | 'privacy' | 'browsing' | 'ai' | 'advanced';

export interface SettingsSectionDef {
  id: SettingsSectionId;
  label: string;
  icon: IconName;
  description: string;
}

export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  { id: 'general', label: 'General', icon: 'home', description: 'Homepage, new-tab content and translation.' },
  { id: 'appearance', label: 'Appearance', icon: 'moon', description: 'Colors, wallpaper and site skins.' },
  { id: 'search', label: 'Search', icon: 'search', description: 'Choose where your searches go. Ranked most private first.' },
  { id: 'privacy', label: 'Privacy & Security', icon: 'lock', description: 'Temporary session, connection warnings and emergency options.' },
  { id: 'browsing', label: 'Browsing', icon: 'globe', description: 'Tabs, bookmarks bar and downloads.' },
  { id: 'ai', label: 'AI', icon: 'plus', description: 'AI services and the side panel.' },
  { id: 'advanced', label: 'Advanced', icon: 'sliders', description: 'Shortcuts, developer options and reset.' },
];

interface SettingMeta {
  id: string;
  section: SettingsSectionId;
  key?: keyof AppSettings;
  label: string;
  hint: string;
  keywords?: string;
}

const SETTINGS_META: SettingMeta[] = [
  // General
  { id: 'homepage', section: 'general', key: 'homepage', label: 'Homepage', hint: 'Opened by the Home button.', keywords: 'start page home url' },
  { id: 'newTabShowAI', section: 'general', key: 'newTabShowAI', label: 'AI shortcuts on New Tab', hint: 'Quick pills for your providers.', keywords: 'new tab ai providers pills' },
  { id: 'widgetWeather', section: 'general', key: 'widgetWeather', label: 'Weather card', hint: 'Live conditions on the new-tab dashboard.', keywords: 'new tab weather widget' },
  { id: 'widgetCity', section: 'general', key: 'widgetCity', label: 'Weather city', hint: 'Used by the home-screen weather card (Open-Meteo, no key, no tracking).', keywords: 'new tab weather location city' },
  { id: 'widgetCrypto', section: 'general', key: 'widgetCrypto', label: 'Crypto card', hint: 'BTC, ETH and SOL prices with 24h change.', keywords: 'new tab crypto bitcoin ethereum sol widget' },
  { id: 'translateLanguage', section: 'general', key: 'translateLanguage', label: 'Translate language', hint: 'Default target for the toolbar translate button.', keywords: 'translation language' },
  // Appearance
  { id: 'theme', section: 'appearance', key: 'theme', label: 'Color theme', hint: 'Identity and accent color.', keywords: 'graphite cobalt ember color accent identity' },
  { id: 'appearance', section: 'appearance', key: 'appearance', label: 'Appearance', hint: 'Follows the app chrome.', keywords: 'dark light mode color scheme' },
  { id: 'newTabWallpaper', section: 'appearance', key: 'newTabWallpaper', label: 'New-tab wallpaper', hint: 'Choose a scene or use your theme background.', keywords: 'background new tab scene' },
  { id: 'darkReader', section: 'appearance', key: 'darkReader', label: 'Force dark mode on sites', hint: 'Dark Reader-style invert filter applied to every web page.', keywords: 'dark reader invert web page site theme' },
  { id: 'youtubeTheme', section: 'appearance', key: 'youtubeTheme', label: 'Custom YouTube theme', hint: 'Dark violet Null skin injected into YouTube pages.', keywords: 'youtube site skin' },
  { id: 'googleTheme', section: 'appearance', key: 'googleTheme', label: 'Custom Google theme', hint: 'Dark violet Null skin injected into Google search pages.', keywords: 'google site skin' },
  // Search
  { id: 'searchEngine', section: 'search', key: 'searchEngine', label: 'Default search engine', hint: 'Used by the address bar and the new-tab search box. Ranked most private first.', keywords: 'search engine google bing brave duckduckgo startpage qwant mojeek ecosia' },
  { id: 'googlePrivacyBanner', section: 'search', key: 'googlePrivacyBanner', label: 'Privacy notice on Google / Bing', hint: 'Warns that these engines profile you, even though Null forgets everything.', keywords: 'search privacy banner google bing warning' },
  { id: 'searchEnginePrivacy', section: 'search', label: 'Search engine privacy', hint: 'Privacy tier and notes for every engine.', keywords: 'privacy engine list notes google bing duckduckgo brave mojeek startpage qwant ecosia' },
  // Privacy & Security
  { id: 'clearSession', section: 'privacy', label: 'Clear session data now', hint: 'Cookies, storage, cache, history, bookmarks, downloads and permissions for all tabs. This cannot be undone.', keywords: 'wipe clear delete cookies cache storage session data' },
  { id: 'clearBookmarks', section: 'privacy', label: 'Saved bookmarks', hint: 'Bookmarks saved this session.', keywords: 'bookmarks clear delete' },
  { id: 'clearHistory', section: 'privacy', label: 'Browsing history', hint: 'History entries this session.', keywords: 'history clear delete' },
  { id: 'warnOnInsecureHttp', section: 'privacy', key: 'warnOnInsecureHttp', label: 'Warn before opening HTTP pages', hint: 'Ask before loading a page that is not secured with HTTPS.', keywords: 'http insecure warning https' },
  { id: 'httpsOnly', section: 'privacy', key: 'httpsOnly', label: 'Upgrade connections to HTTPS', hint: 'Try the secure version of a site first, falling back only if it is unavailable.', keywords: 'https upgrade secure connection' },
  { id: 'warnSensitiveSites', section: 'privacy', key: 'warnSensitiveSites', label: 'Warn before sensitive sites', hint: 'Show a category-specific warning for porn, gambling and alcohol sites.', keywords: 'sensitive sites warning' },
  { id: 'warnPorn', section: 'privacy', key: 'warnPorn', label: 'Pornography warnings', hint: 'Adult and explicit sexual content.', keywords: 'porn adult sensitive warning' },
  { id: 'warnGambling', section: 'privacy', key: 'warnGambling', label: 'Gambling warnings', hint: 'Real-money betting, casinos and poker.', keywords: 'gambling betting casino sensitive warning' },
  { id: 'warnAlcohol', section: 'privacy', key: 'warnAlcohol', label: 'Alcohol warnings', hint: 'Sites selling or promoting alcohol.', keywords: 'alcohol sensitive warning' },
  { id: 'trustedSensitiveHosts', section: 'privacy', key: 'trustedSensitiveHosts', label: 'Trusted sensitive sites', hint: 'Saved on this device. These hosts open without a warning.', keywords: 'trusted hosts sensitive sites allowlist exceptions' },
  { id: 'deviceProfile', section: 'privacy', key: 'deviceProfile', label: 'Device profile', hint: 'Sets the User-Agent presented to websites. This is identification only — not full fingerprint resistance.', keywords: 'user agent device identity fingerprint' },
  { id: 'emergencyDestination', section: 'privacy', key: 'emergencyDestination', label: 'Emergency destination', hint: 'Where emergency mode lands.', keywords: 'emergency mode exit destination' },
  { id: 'emergencyCustomUrl', section: 'privacy', key: 'emergencyCustomUrl', label: 'Custom emergency URL', hint: 'Used when the emergency destination is a custom URL.', keywords: 'emergency custom url' },
  { id: 'emergencyConfirm', section: 'privacy', key: 'emergencyConfirm', label: 'Confirm before emergency mode', hint: 'Ask before clearing data and resetting.', keywords: 'emergency confirm' },
  // Browsing
  { id: 'tabLayout', section: 'browsing', key: 'tabLayout', label: 'Tab position', hint: 'Top, side or bottom strip.', keywords: 'tabs position layout top side bottom' },
  { id: 'restoreClosedTabs', section: 'browsing', key: 'restoreClosedTabs', label: 'Allow reopening closed tabs', hint: 'Keep a 25-tab restore stack.', keywords: 'closed tabs reopen restore' },
  { id: 'showBookmarkBar', section: 'browsing', key: 'showBookmarkBar', label: 'Show the bookmarks bar', hint: 'A quick strip of saved pages under the address bar.', keywords: 'bookmarks bar toolbar' },
  { id: 'downloadLocation', section: 'browsing', key: 'downloadLocation', label: 'Download location', hint: 'Folder where downloads are saved.', keywords: 'downloads folder directory save location' },
  { id: 'askWhereToSave', section: 'browsing', key: 'askWhereToSave', label: 'Ask where to save each file', hint: 'Show a save dialog before each download.', keywords: 'downloads save dialog ask' },
  // AI
  { id: 'aiPanelWidth', section: 'ai', key: 'aiPanelWidth', label: 'AI panel width', hint: 'Width of the AI side panel in pixels.', keywords: 'ai panel width side' },
  { id: 'aiProviders', section: 'ai', key: 'aiProviders', label: 'AI providers', hint: 'Buttons in the toolbar open these in the side panel. They also appear as pills on the new-tab page.', keywords: 'providers chatgpt claude gemini qwen add edit remove reorder' },
  // Advanced
  { id: 'shortcuts', section: 'advanced', label: 'Keyboard shortcuts', hint: 'Everything in Null is reachable from the keyboard.', keywords: 'keyboard shortcuts hotkeys keys new tab close reload zoom find history downloads palette' },
  { id: 'devMode', section: 'advanced', key: 'devMode', label: 'Developer mode', hint: 'Enables Inspect element.', keywords: 'developer inspect devtools' },
  { id: 'resetAll', section: 'advanced', label: 'Reset all settings', hint: 'Restore every preference in this dialog to its default.', keywords: 'reset defaults restore factory' },
];

const SETTING_BY_ID: Record<string, SettingMeta> = Object.fromEntries(SETTINGS_META.map((m) => [m.id, m]));

const SECTION_KEYS = SETTINGS_SECTIONS.reduce((acc, s) => {
  acc[s.id] = SETTINGS_META.filter((m) => m.section === s.id && m.key).map((m) => m.key as keyof AppSettings);
  return acc;
}, {} as Record<SettingsSectionId, (keyof AppSettings)[]>);

const ALL_SETTING_KEYS = Array.from(new Set<keyof AppSettings>(SETTINGS_META.flatMap((m) => (m.key ? [m.key] : []))));

const SHORTCUTS: [string, string][] = [
  ['New tab', 'Ctrl/⌘ + T'],
  ['New window', 'Ctrl/⌘ + N'],
  ['Close tab', 'Ctrl/⌘ + W'],
  ['Reopen closed tab', 'Ctrl/⌘ + Shift + T'],
  ['Focus address bar', 'Ctrl/⌘ + L'],
  ['Reload', 'Ctrl/⌘ + R'],
  ['Hard reload', 'Ctrl/⌘ + Shift + R'],
  ['Next tab', 'Ctrl/⌘ + Tab'],
  ['Previous tab', 'Ctrl/⌘ + Shift + Tab'],
  ['Find in page', 'Ctrl/⌘ + F'],
  ['Command palette', 'Ctrl/⌘ + K'],
  ['Full screen', 'F11'],
  ['Search tabs', 'Ctrl/⌘ + Shift + A'],
  ['Bookmark this page', 'Ctrl/⌘ + D'],
  ['History', 'Ctrl/⌘ + H'],
  ['Downloads', 'Ctrl/⌘ + J'],
  ['Zoom in / out / reset', 'Ctrl/⌘ + + / - / 0'],
  ['Clear session data', 'Ctrl/⌘ + Shift + Del'],
  ['Search settings', 'Ctrl/⌘ + F or /'],
  ['Stop / dismiss', 'Esc'],
];

function isSectionId(value: string | null | undefined): value is SettingsSectionId {
  return !!value && SETTINGS_SECTIONS.some((s) => s.id === value);
}

function sectionMeta(id: SettingsSectionId): SettingsSectionDef {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0];
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function searchHaystack(meta: SettingMeta): string {
  const section = SETTINGS_SECTIONS.find((s) => s.id === meta.section);
  return `${meta.label} ${meta.hint} ${meta.keywords ?? ''} ${section?.label ?? ''} ${section?.description ?? ''}`.toLowerCase();
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const SettingsHighlightContext = React.createContext<string | null>(null);

function SettingRow({ id, hint, children, className }: { id: string; hint?: string; children: React.ReactNode; className?: string }): React.ReactElement {
  const meta = SETTING_BY_ID[id];
  const hintId = `${id}-hint`;
  const highlighted = React.useContext(SettingsHighlightContext) === id;
  const child = React.isValidElement<{ 'aria-describedby'?: string }>(children) ? children : null;
  const content = child
    ? React.cloneElement(child, {
        'aria-describedby': [child.props['aria-describedby'], hintId].filter(Boolean).join(' '),
      })
    : children;
  return (
    <div className={`row-line${highlighted ? ' row-highlight' : ''}${className ? ` ${className}` : ''}`} data-setting={id}>
      <span className="row-label">
        {meta.label}
        <span className="row-hint" id={hintId}>
          {hint ?? meta.hint}
        </span>
      </span>
      {content}
    </div>
  );
}

function SettingBlock({ id, hint, aside, children }: { id: string; hint?: string; aside?: React.ReactNode; children: React.ReactNode }): React.ReactElement {
  const meta = SETTING_BY_ID[id];
  const highlighted = React.useContext(SettingsHighlightContext) === id;
  return (
    <div className={`setting-block${highlighted ? ' row-highlight' : ''}`} data-setting={id}>
      <div className="setting-block-head">
        <span className="row-label">
          {meta.label}
          <span className="row-hint" id={`${id}-hint`}>
            {hint ?? meta.hint}
          </span>
        </span>
        {aside}
      </div>
      {children}
    </div>
  );
}

function ConfirmBar({
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  danger,
}: {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
}): React.ReactElement {
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    cancelRef.current?.focus();
  }, []);
  return (
    <div className={`confirm-bar${danger ? ' danger' : ''}`} role="group" aria-label="Confirm action">
      <p>{message}</p>
      <div className="confirm-actions">
        <button ref={cancelRef} type="button" className="btn sm ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={`btn sm${danger ? ' danger' : ' primary'}`} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

export function SettingsPage(): React.ReactElement {
  const settings = useSettingsStore((s) => s.settings);
  const bookmarks = useSessionStore((s) => s.bookmarks);
  const history = useSessionStore((s) => s.history);
  const setUI = useUIStore((s) => s.set);

  const initialUi = useUIStore.getState();
  const initialSetting = initialUi.settingsSetting;
  const initialMeta = initialSetting ? SETTING_BY_ID[initialSetting] : undefined;
  const initialCandidate = initialMeta?.section ?? initialUi.settingsSection;
  const [section, setSection] = React.useState<SettingsSectionId>(isSectionId(initialCandidate) ? initialCandidate : 'general');
  const [query, setQuery] = React.useState('');
  const [highlight, setHighlight] = React.useState<string | null>(initialSetting ?? null);
  const [resetConfirm, setResetConfirm] = React.useState<'section' | 'all' | null>(null);
  const [clearConfirm, setClearConfirm] = React.useState(false);
  const [emergencyUrl, setEmergencyUrl] = React.useState(settings.emergencyCustomUrl);
  const [urlError, setUrlError] = React.useState('');

  const dialogRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const navListRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const escapeGuardRef = React.useRef<() => boolean>(() => false);

  const set = window.nullSettings.set;

  React.useEffect(() => {
    const ui = useUIStore.getState();
    if (ui.settingsSection !== null || ui.settingsSetting !== null) {
      ui.set({ settingsSection: null, settingsSetting: null });
    }
  }, []);

  React.useEffect(() => {
    setEmergencyUrl(settings.emergencyCustomUrl);
    setUrlError('');
  }, [settings.emergencyCustomUrl]);

  React.useEffect(() => {
    const onFocusSearch = (): void => {
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener('null-focus-settings-search', onFocusSearch);
    return () => window.removeEventListener('null-focus-settings-search', onFocusSearch);
  }, []);

  React.useEffect(() => {
    if (!highlight) return;
    const target = bodyRef.current?.querySelector<HTMLElement>(`[data-setting="${highlight}"]`);
    target?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setHighlight(null), 2400);
    return () => clearTimeout(timer);
  }, [highlight, section]);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const getFocusable = (): HTMLElement[] => {
      if (!dialog) return [];
      return Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length > 0);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (escapeGuardRef.current()) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key === '/' && !isTypingTarget(event.target)) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key !== 'Tab') return;
      if (!dialog) return;
      const items = getFocusable();
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && dialog.contains(active);
      if (event.shiftKey) {
        if (!inside || active === first || active === dialog) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    dialog?.focus();
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  const selectSection = (id: SettingsSectionId): void => {
    setSection(id);
    setQuery('');
    setHighlight(null);
    setResetConfirm(null);
    setClearConfirm(false);
  };

  const close = (): void => {
    setUI({ settingsOpen: false, settingsSection: null, settingsSetting: null });
  };

  const sectionDef = sectionMeta(section);
  const sectionKeys = SECTION_KEYS[section];
  const isDefault = (key: keyof AppSettings): boolean => sameValue(settings[key], DEFAULT_SETTINGS[key]);
  const dirtyKeys = (keys: (keyof AppSettings)[]): (keyof AppSettings)[] => keys.filter((k) => !isDefault(k));
  const sectionDirty = dirtyKeys(sectionKeys);
  const allDirty = dirtyKeys(ALL_SETTING_KEYS);

  const applyReset = async (keys: (keyof AppSettings)[]): Promise<void> => {
    for (const key of keys) {
      if (isDefault(key)) continue;
      await set(key, DEFAULT_SETTINGS[key]);
    }
  };

  escapeGuardRef.current = () => {
    if (resetConfirm) {
      const scope = resetConfirm;
      setResetConfirm(null);
      window.setTimeout(() => {
        const sel = scope === 'all' ? '[data-reset-trigger="all"]' : '[data-reset-trigger="section"]';
        bodyRef.current?.querySelector<HTMLButtonElement>(sel)?.focus();
      }, 0);
      return true;
    }
    if (clearConfirm) {
      setClearConfirm(false);
      window.setTimeout(() => bodyRef.current?.querySelector<HTMLButtonElement>('[data-clear-session-trigger]')?.focus(), 0);
      return true;
    }
    if (query.trim()) {
      setQuery('');
      return true;
    }
    return false;
  };

  const startReset = (scope: 'section' | 'all'): void => {
    setClearConfirm(false);
    setResetConfirm(scope);
  };

  const cancelReset = (): void => {
    const scope = resetConfirm;
    setResetConfirm(null);
    window.setTimeout(() => {
      const sel = scope === 'all' ? '[data-reset-trigger="all"]' : '[data-reset-trigger="section"]';
      bodyRef.current?.querySelector<HTMLButtonElement>(sel)?.focus();
    }, 0);
  };

  const confirmResetSection = (): void => {
    const keys = SECTION_KEYS[section];
    setResetConfirm(null);
    void applyReset(keys);
  };

  const confirmResetAll = (): void => {
    setResetConfirm(null);
    void applyReset(ALL_SETTING_KEYS);
  };

  const startClearSession = (): void => {
    setResetConfirm(null);
    setClearConfirm(true);
  };

  const cancelClearSession = (): void => {
    setClearConfirm(false);
    window.setTimeout(() => bodyRef.current?.querySelector<HTMLButtonElement>('[data-clear-session-trigger]')?.focus(), 0);
  };

  const confirmClearSession = (): void => {
    setClearConfirm(false);
    void window.nullBrowser.clearSession();
  };

  const trimmedQuery = query.trim();
  const results = React.useMemo(() => {
    const tokens = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return SETTINGS_META.filter((meta) => {
      const hay = searchHaystack(meta);
      return tokens.every((token) => hay.includes(token));
    });
  }, [trimmedQuery]);
  const resultGroups = SETTINGS_SECTIONS.map((s) => ({ section: s, items: results.filter((m) => m.section === s.id) })).filter((g) => g.items.length > 0);

  const goToResult = (meta: SettingMeta): void => {
    let targetId = meta.id;
    if (targetId === 'emergencyCustomUrl' && settings.emergencyDestination !== 'custom') targetId = 'emergencyDestination';
    if (
      (targetId === 'warnPorn' || targetId === 'warnGambling' || targetId === 'warnAlcohol' || targetId === 'trustedSensitiveHosts') &&
      !settings.warnSensitiveSites
    ) {
      targetId = 'warnSensitiveSites';
    }
    setQuery('');
    setSection(meta.section);
    setHighlight(targetId);
    setResetConfirm(null);
    setClearConfirm(false);
  };

  const onNavKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (direction === 0 && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const current = SETTINGS_SECTIONS.findIndex((item) => item.id === section);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? SETTINGS_SECTIONS.length - 1 : (current + direction + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
    const target = SETTINGS_SECTIONS[next];
    selectSection(target.id);
    window.requestAnimationFrame(() => {
      navListRef.current?.querySelectorAll<HTMLButtonElement>('.settings-nav-item')[next]?.focus();
    });
  };

  const onWallpaperKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (direction === 0 && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const current = WALLPAPERS.findIndex((item) => item.id === settings.newTabWallpaper);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? WALLPAPERS.length - 1 : (current + direction + WALLPAPERS.length) % WALLPAPERS.length;
    const choice = WALLPAPERS[next];
    void set('newTabWallpaper', choice.id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.wallpaper-choice')[next]?.focus();
  };

  return (
    <div className="overlay settings-overlay">
      <div
        ref={dialogRef}
        className="dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        aria-describedby="settings-description"
        tabIndex={-1}
      >
        <div className="dialog-head settings-header">
          <BrandMark size={28} />
          <div className="settings-title-wrap">
            <h2 id="settings-title">Settings</h2>
            <p id="settings-description">Tune Null to work the way you do.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close settings" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="settings-page">
          <nav className="settings-nav" aria-label="Settings sections">
            <div className="settings-search">
              <Icon name="search" size={14} />
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder="Search settings"
                aria-label="Search settings"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setResetConfirm(null);
                  setClearConfirm(false);
                }}
              />
              {query ? (
                <button
                  type="button"
                  className="settings-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                >
                  <Icon name="close" size={12} />
                </button>
              ) : (
                <kbd className="kbd settings-search-kbd">/</kbd>
              )}
            </div>
            <div ref={navListRef} className="settings-nav-list" onKeyDown={onNavKeyDown}>
              {SETTINGS_SECTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`settings-nav-item${section === s.id && !trimmedQuery ? ' active' : ''}`}
                  tabIndex={section === s.id ? 0 : -1}
                  aria-current={section === s.id && !trimmedQuery ? 'page' : undefined}
                  aria-label={`${s.label}: ${s.description}`}
                  onClick={() => selectSection(s.id)}
                >
                  <Icon name={s.icon} size={15} />
                  <span className="settings-nav-copy">
                    <span>{s.label}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="settings-persistence-note">
              <Icon name="check" size={12} />
              <span>Preferences are saved on this device. Session data clears when Null closes.</span>
            </div>
          </nav>
          <div className="settings-body" ref={bodyRef}>
            <SettingsHighlightContext.Provider value={highlight}>
            <p className="sr-only" role="status">
              {trimmedQuery ? `Search results for ${trimmedQuery}` : `${sectionDef.label} settings`}
            </p>
            {trimmedQuery ? (
              <section className="settings-search-results" aria-label="Search results">
                <div className="settings-section-head">
                  <div>
                    <h2>Search results</h2>
                    <p className="settings-desc">
                      {results.length === 0 ? `No settings match “${trimmedQuery}”.` : `${results.length} ${results.length === 1 ? 'setting' : 'settings'} match “${trimmedQuery}”.`}
                    </p>
                  </div>
                </div>
                {results.length === 0 ? (
                  <p className="settings-empty">Try “theme”, “privacy”, “downloads” or “shortcuts”.</p>
                ) : (
                  resultGroups.map(({ section: sec, items }) => (
                    <div key={sec.id} className="search-group">
                      <h3 className="settings-group-title">{sec.label}</h3>
                      {items.map((meta) => (
                        <button key={meta.id} type="button" className="search-result" onClick={() => goToResult(meta)}>
                          <span className="search-result-copy">
                            <span className="search-result-label">{meta.label}</span>
                            <span className="search-result-hint">{meta.hint}</span>
                          </span>
                          <span className="search-result-section">{sec.label}</span>
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </section>
            ) : (
              <section key={section} aria-labelledby={`settings-section-${section}`}>
                <div className="settings-section-head">
                  <div>
                    <h2 id={`settings-section-${section}`}>{sectionDef.label}</h2>
                    <p className="settings-desc">{sectionDef.description}</p>
                  </div>
                  {sectionKeys.length > 0 && (
                    <button
                      type="button"
                      className="btn sm ghost"
                      data-reset-trigger="section"
                      disabled={sectionDirty.length === 0}
                      onClick={() => startReset('section')}
                    >
                      Reset section
                    </button>
                  )}
                </div>
                {resetConfirm === 'section' && (
                  <ConfirmBar
                    danger
                    message={`Reset ${sectionDirty.length} ${sectionDirty.length === 1 ? 'setting' : 'settings'} in ${sectionDef.label} to ${sectionDirty.length === 1 ? 'its' : 'their'} default${sectionDirty.length === 1 ? '' : 's'}?`}
                    confirmLabel="Reset section"
                    onConfirm={confirmResetSection}
                    onCancel={cancelReset}
                  />
                )}

                {section === 'general' && (
                  <>
                    <SettingRow id="homepage">
                      <input id="homepage" type="text" value={settings.homepage} onChange={(e) => void set('homepage', e.target.value)} aria-label="Homepage" />
                    </SettingRow>
                    <h3 className="settings-group-title">New tab</h3>
                    <SettingRow id="newTabShowAI">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.newTabShowAI}
                        onChange={(e) => void set('newTabShowAI', e.target.checked)}
                        aria-label="Show AI shortcuts on New Tab"
                      />
                    </SettingRow>
                    <SettingRow id="widgetWeather">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.widgetWeather}
                        onChange={(e) => void set('widgetWeather', e.target.checked)}
                        aria-label="Show weather card"
                      />
                    </SettingRow>
                    <SettingRow id="widgetCity">
                      <input
                        id="widget-city"
                        type="text"
                        placeholder="e.g. Cairo"
                        value={settings.widgetCity}
                        onChange={(e) => void set('widgetCity', e.target.value)}
                        aria-label="Weather city"
                      />
                    </SettingRow>
                    <SettingRow id="widgetCrypto">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.widgetCrypto}
                        onChange={(e) => void set('widgetCrypto', e.target.checked)}
                        aria-label="Show crypto card"
                      />
                    </SettingRow>
                    <h3 className="settings-group-title">Language</h3>
                    <SettingRow id="translateLanguage">
                      <select value={settings.translateLanguage} onChange={(e) => void set('translateLanguage', e.target.value)} aria-label="Translate language">
                        {TRANSLATE_LANGUAGES.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </SettingRow>
                  </>
                )}

                {section === 'appearance' && (
                  <>
                    <h3 className="settings-group-title">Theme</h3>
                    <SettingRow id="theme">
                      <select value={settings.theme} onChange={(e) => void set('theme', e.target.value as never)} aria-label="Color theme">
                        <option value="neutral">Graphite</option>
                        <option value="blue">Cobalt</option>
                        <option value="red">Ember</option>
                      </select>
                    </SettingRow>
                    <SettingRow id="appearance">
                      <select value={settings.appearance} onChange={(e) => void set('appearance', e.target.value as never)} aria-label="Appearance">
                        <option value="dark">Dark</option>
                        <option value="light">Light</option>
                      </select>
                    </SettingRow>
                    <h3 className="settings-group-title">New-tab wallpaper</h3>
                    <SettingBlock
                      id="newTabWallpaper"
                      aside={<span className="wallpaper-current">{WALLPAPERS.find((wallpaper) => wallpaper.id === settings.newTabWallpaper)?.name ?? 'None'}</span>}
                    >
                      <div className="wallpaper-grid" role="radiogroup" aria-label="New-tab wallpaper">
                        {WALLPAPERS.map((wallpaper) => (
                          <button
                            key={wallpaper.id}
                            type="button"
                            className={`wallpaper-choice${settings.newTabWallpaper === wallpaper.id ? ' selected' : ''}`}
                            role="radio"
                            aria-checked={settings.newTabWallpaper === wallpaper.id}
                            tabIndex={settings.newTabWallpaper === wallpaper.id ? 0 : -1}
                            aria-label={wallpaper.name}
                            onKeyDown={onWallpaperKeyDown}
                            onClick={() => void set('newTabWallpaper', wallpaper.id)}
                          >
                            <span className={`wallpaper-preview scene-${wallpaper.scene}`} aria-hidden="true" />
                            <span className="wallpaper-name">{wallpaper.name}</span>
                          </button>
                        ))}
                      </div>
                    </SettingBlock>
                    <h3 className="settings-group-title">Site themes</h3>
                    <SettingRow id="darkReader">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.darkReader}
                        onChange={(e) => void set('darkReader', e.target.checked)}
                        aria-label="Force dark mode on sites"
                      />
                    </SettingRow>
                    <SettingRow id="youtubeTheme">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.youtubeTheme}
                        onChange={(e) => void set('youtubeTheme', e.target.checked)}
                        aria-label="Custom YouTube theme"
                      />
                    </SettingRow>
                    <SettingRow id="googleTheme">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.googleTheme}
                        onChange={(e) => void set('googleTheme', e.target.checked)}
                        aria-label="Custom Google theme"
                      />
                    </SettingRow>
                  </>
                )}

                {section === 'search' && (
                  <>
                    <SettingRow id="searchEngine">
                      <select value={settings.searchEngine} onChange={(e) => void set('searchEngine', e.target.value as never)} aria-label="Search engine">
                        {SEARCH_ENGINE_ORDER.map((id) => {
                          const e = SEARCH_ENGINES[id];
                          return (
                            <option key={e.id} value={e.id}>
                              {e.name} — {PRIVACY_LABEL[e.privacy]}
                            </option>
                          );
                        })}
                      </select>
                    </SettingRow>
                    <SettingRow id="googlePrivacyBanner">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.googlePrivacyBanner}
                        onChange={(e) => void set('googlePrivacyBanner', e.target.checked)}
                        aria-label="Privacy notice on Google and Bing"
                      />
                    </SettingRow>
                    <SettingBlock id="searchEnginePrivacy">
                      {SEARCH_ENGINE_ORDER.map((id) => {
                        const e = SEARCH_ENGINES[id];
                        return (
                          <div className="row-line" key={e.id}>
                            <span className="row-label">
                              {e.name}
                              <span className="row-hint">
                                {PRIVACY_LABEL[e.privacy]} · {e.privacyNote}
                              </span>
                            </span>
                            {settings.searchEngine === e.id && <span className="kbd">Default</span>}
                          </div>
                        );
                      })}
                    </SettingBlock>
                  </>
                )}

                {section === 'privacy' && (
                  <>
                    <h3 className="settings-group-title">
                      Session data <span className="settings-group-hint">Cleared when Null closes</span>
                    </h3>
                    <SettingRow id="clearSession">
                      <button type="button" className="btn sm danger" data-clear-session-trigger onClick={startClearSession}>
                        Clear session data
                      </button>
                    </SettingRow>
                    {clearConfirm && (
                      <ConfirmBar
                        danger
                        message="Clears cookies, localStorage, cache, history, bookmarks, downloads, closed tabs, site permissions and certificate approvals for every tab. This cannot be undone."
                        confirmLabel="Clear session data"
                        onConfirm={confirmClearSession}
                        onCancel={cancelClearSession}
                      />
                    )}
                    <SettingRow id="clearBookmarks" hint={`${bookmarks.length} saved this session`}>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={bookmarks.length === 0}
                        onClick={() => void window.nullBrowser.clearBookmarks()}
                      >
                        Clear bookmarks
                      </button>
                    </SettingRow>
                    <SettingRow id="clearHistory" hint={`${history.length} entries this session`}>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={history.length === 0}
                        onClick={() => void window.nullBrowser.clearHistory()}
                      >
                        Clear history
                      </button>
                    </SettingRow>

                    <h3 className="settings-group-title">Connection</h3>
                    <SettingRow id="warnOnInsecureHttp">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.warnOnInsecureHttp}
                        onChange={(e) => void set('warnOnInsecureHttp', e.target.checked)}
                        aria-label="Warn before opening HTTP pages"
                      />
                    </SettingRow>
                    <SettingRow id="httpsOnly">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.httpsOnly}
                        onChange={(e) => void set('httpsOnly', e.target.checked)}
                        aria-label="Upgrade connections to HTTPS"
                      />
                    </SettingRow>

                    <h3 className="settings-group-title">Sensitive sites</h3>
                    <SettingRow id="warnSensitiveSites">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.warnSensitiveSites}
                        onChange={(e) => void set('warnSensitiveSites', e.target.checked)}
                        aria-label="Warn before sensitive sites"
                      />
                    </SettingRow>
                    {settings.warnSensitiveSites && (
                      <>
                        <SettingRow id="warnPorn">
                          <input
                            type="checkbox"
                            className="switch"
                            role="switch"
                            checked={settings.warnPorn}
                            onChange={(e) => void set('warnPorn', e.target.checked)}
                            aria-label="Pornography warnings"
                          />
                        </SettingRow>
                        <SettingRow id="warnGambling">
                          <input
                            type="checkbox"
                            className="switch"
                            role="switch"
                            checked={settings.warnGambling}
                            onChange={(e) => void set('warnGambling', e.target.checked)}
                            aria-label="Gambling warnings"
                          />
                        </SettingRow>
                        <SettingRow id="warnAlcohol">
                          <input
                            type="checkbox"
                            className="switch"
                            role="switch"
                            checked={settings.warnAlcohol}
                            onChange={(e) => void set('warnAlcohol', e.target.checked)}
                            aria-label="Alcohol warnings"
                          />
                        </SettingRow>
                        <SettingBlock id="trustedSensitiveHosts">
                          {settings.trustedSensitiveHosts.length === 0 ? (
                            <p className="settings-empty-inline">No trusted sites yet.</p>
                          ) : (
                            <div className="trusted-list">
                              {settings.trustedSensitiveHosts.map((host) => (
                                <div className="row-line trusted-row" key={host}>
                                  <span>{host}</span>
                                  <button
                                    type="button"
                                    className="btn sm ghost"
                                    onClick={() => void set('trustedSensitiveHosts', settings.trustedSensitiveHosts.filter((h) => h !== host))}
                                    aria-label={`Remove ${host} from trusted sites`}
                                  >
                                    Remove
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          {settings.trustedSensitiveHosts.length > 0 && (
                            <button type="button" className="btn sm danger" onClick={() => void set('trustedSensitiveHosts', [])}>
                              Clear all trusted sites
                            </button>
                          )}
                        </SettingBlock>
                      </>
                    )}

                    <h3 className="settings-group-title">Device identity</h3>
                    <SettingRow id="deviceProfile">
                      <select value={settings.deviceProfile} onChange={(e) => void set('deviceProfile', e.target.value as never)} aria-label="Device profile">
                        {Object.values(DEVICE_PROFILES).map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </SettingRow>

                    <h3 className="settings-group-title">Emergency mode</h3>
                    <SettingRow id="emergencyDestination">
                      <select
                        value={settings.emergencyDestination}
                        onChange={(e) => void set('emergencyDestination', e.target.value as never)}
                        aria-label="Emergency destination"
                      >
                        <option value="google">Google</option>
                        <option value="blank">Blank page</option>
                        <option value="custom">Custom URL</option>
                      </select>
                    </SettingRow>
                    {settings.emergencyDestination === 'custom' && (
                      <SettingRow id="emergencyCustomUrl">
                        <div className="field-inline">
                          <input
                            id="custom-emergency-url"
                            type="url"
                            value={emergencyUrl}
                            placeholder="https://example.com/"
                            aria-label="Custom emergency URL"
                            aria-describedby="emergencyCustomUrl-hint"
                            onChange={(e) => {
                              const v = e.target.value;
                              setEmergencyUrl(v);
                              const trimmed = v.trim();
                              if (trimmed && !isValidHttpUrl(trimmed)) {
                                setUrlError('Enter a valid http(s) URL.');
                                return;
                              }
                              setUrlError('');
                              void set('emergencyCustomUrl', trimmed);
                            }}
                          />
                          {urlError && (
                            <p className="error" role="alert">
                              {urlError}
                            </p>
                          )}
                        </div>
                      </SettingRow>
                    )}
                    <SettingRow id="emergencyConfirm">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.emergencyConfirm}
                        onChange={(e) => void set('emergencyConfirm', e.target.checked)}
                        aria-label="Confirm emergency"
                      />
                    </SettingRow>
                  </>
                )}

                {section === 'browsing' && (
                  <>
                    <h3 className="settings-group-title">Tabs</h3>
                    <SettingRow id="tabLayout">
                      <select value={settings.tabLayout} onChange={(e) => void set('tabLayout', e.target.value as never)} aria-label="Tab position">
                        <option value="top">Top</option>
                        <option value="side">Side</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </SettingRow>
                    <SettingRow id="restoreClosedTabs">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.restoreClosedTabs}
                        onChange={(e) => void set('restoreClosedTabs', e.target.checked)}
                        aria-label="Restore closed tabs"
                      />
                    </SettingRow>
                    <SettingRow id="showBookmarkBar">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.showBookmarkBar}
                        onChange={(e) => void set('showBookmarkBar', e.target.checked)}
                        aria-label="Show bookmarks bar"
                      />
                    </SettingRow>
                    <h3 className="settings-group-title">Downloads</h3>
                    <SettingRow id="downloadLocation" hint={settings.downloadLocation || 'System default'}>
                      <span className="inline-actions">
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => void window.nullBrowser.pickDownloadDir().then((d) => { if (d) void set('downloadLocation', d); })}
                        >
                          <Icon name="folder" size={14} /> Choose
                        </button>
                        {settings.downloadLocation && (
                          <button type="button" className="btn sm ghost" onClick={() => void set('downloadLocation', '')}>
                            Use default
                          </button>
                        )}
                      </span>
                    </SettingRow>
                    <SettingRow id="askWhereToSave">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.askWhereToSave}
                        onChange={(e) => void set('askWhereToSave', e.target.checked)}
                        aria-label="Ask where to save"
                      />
                    </SettingRow>
                  </>
                )}

                {section === 'ai' && (
                  <>
                    <SettingRow id="aiPanelWidth">
                      <span className="range-wrap">
                        <input
                          type="range"
                          className="slider"
                          min={240}
                          max={600}
                          value={settings.aiPanelWidth}
                          onChange={(e) => void set('aiPanelWidth', Number(e.target.value))}
                          aria-label="AI panel width"
                          aria-describedby="aiPanelWidth-hint"
                        />
                        <span className="range-value">{settings.aiPanelWidth}px</span>
                      </span>
                    </SettingRow>
                    <AiProviders />
                  </>
                )}

                {section === 'advanced' && (
                  <>
                    <SettingBlock id="shortcuts">
                      <div className="shortcut-list">
                        {SHORTCUTS.map(([action, keys]) => (
                          <div className="shortcut-row" key={keys}>
                            <span>{action}</span>
                            <kbd className="kbd">{keys}</kbd>
                          </div>
                        ))}
                      </div>
                    </SettingBlock>
                    <SettingRow id="devMode">
                      <input
                        type="checkbox"
                        className="switch"
                        role="switch"
                        checked={settings.devMode}
                        onChange={(e) => void set('devMode', e.target.checked)}
                        aria-label="Developer mode"
                      />
                    </SettingRow>
                    <h3 className="settings-group-title">Reset</h3>
                    <SettingRow id="resetAll">
                      <button
                        type="button"
                        className="btn sm danger"
                        data-reset-trigger="all"
                        disabled={allDirty.length === 0}
                        onClick={() => startReset('all')}
                      >
                        Reset all settings
                      </button>
                    </SettingRow>
                    {resetConfirm === 'all' && (
                      <ConfirmBar
                        danger
                        message="Restore every preference in this dialog to its default? This cannot be undone."
                        confirmLabel="Reset all settings"
                        onConfirm={confirmResetAll}
                        onCancel={cancelReset}
                      />
                    )}
                  </>
                )}
              </section>
            )}
            </SettingsHighlightContext.Provider>
          </div>
        </div>
      </div>
    </div>
  );
}

function AiProviders(): React.ReactElement {
  const settings = useSettingsStore((s) => s.settings);
  const set = window.nullSettings.set;
  const [name, setName] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [err, setErr] = React.useState('');
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editUrl, setEditUrl] = React.useState('');
  const [editErr, setEditErr] = React.useState('');

  React.useEffect(() => {
    if (!editingId) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setEditingId(null);
      setEditErr('');
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [editingId]);

  const move = (id: string, dir: -1 | 1): void => {
    const list = [...settings.aiProviders];
    const i = list.findIndex((p) => p.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    void set('aiProviders', list);
  };

  const add = (): void => {
    const trimmedName = name.trim();
    const trimmedUrl = url.trim();
    if (!trimmedName || !isValidHttpUrl(trimmedUrl)) {
      setErr('Enter a name and a valid http(s) URL.');
      return;
    }
    const provider: AIProvider = { id: `custom-${randomUUID().slice(0, 8)}`, name: trimmedName, url: trimmedUrl, builtin: false };
    void set('aiProviders', [...settings.aiProviders, provider]);
    setName('');
    setUrl('');
    setErr('');
  };

  const startEdit = (provider: AIProvider): void => {
    setEditingId(provider.id);
    setEditName(provider.name);
    setEditUrl(provider.url);
    setEditErr('');
  };

  const cancelEdit = (): void => {
    setEditingId(null);
    setEditErr('');
  };

  const saveEdit = (id: string): void => {
    const trimmedName = editName.trim();
    const trimmedUrl = editUrl.trim();
    if (!trimmedName || !isValidHttpUrl(trimmedUrl)) {
      setEditErr('Enter a name and a valid http(s) URL.');
      return;
    }
    void set(
      'aiProviders',
      settings.aiProviders.map((p) => (p.id === id ? { ...p, name: trimmedName, url: trimmedUrl } : p)),
    );
    setEditingId(null);
    setEditErr('');
  };

  return (
    <SettingBlock id="aiProviders">
      <div className="provider-list">
        {settings.aiProviders.map((p) =>
          editingId === p.id ? (
            <div className="row-line provider-row provider-row-editing" key={p.id}>
              <div className="provider-edit">
                <label className="sr-only" htmlFor={`provider-edit-name-${p.id}`}>
                  Provider name
                </label>
                <input
                  id={`provider-edit-name-${p.id}`}
                  type="text"
                  value={editName}
                  placeholder="Name"
                  onChange={(e) => setEditName(e.target.value)}
                />
                <label className="sr-only" htmlFor={`provider-edit-url-${p.id}`}>
                  Provider URL
                </label>
                <input
                  id={`provider-edit-url-${p.id}`}
                  type="url"
                  value={editUrl}
                  placeholder="https://service.example"
                  onChange={(e) => setEditUrl(e.target.value)}
                />
                <button type="button" className="btn sm primary" onClick={() => saveEdit(p.id)}>
                  Save
                </button>
                <button type="button" className="btn sm ghost" onClick={cancelEdit}>
                  Cancel
                </button>
                {editErr && (
                  <p className="error" role="alert">
                    {editErr}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="row-line provider-row" key={p.id}>
              <span className="row-label">
                {p.name}
                <span className="row-hint">{p.url}</span>
              </span>
              <span className="provider-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => move(p.id, -1)}
                  disabled={settings.aiProviders[0]?.id === p.id}
                  aria-label={`Move ${p.name} up`}
                >
                  <Icon name="chevronUp" size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => move(p.id, 1)}
                  disabled={settings.aiProviders[settings.aiProviders.length - 1]?.id === p.id}
                  aria-label={`Move ${p.name} down`}
                >
                  <Icon name="chevronDown" size={14} />
                </button>
                <button type="button" className="btn sm ghost" onClick={() => startEdit(p)} aria-label={`Edit ${p.name}`}>
                  Edit
                </button>
                {!p.builtin && (
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => void set('aiProviders', settings.aiProviders.filter((x) => x.id !== p.id))}
                    aria-label={`Remove ${p.name}`}
                  >
                    Remove
                  </button>
                )}
              </span>
            </div>
          ),
        )}
      </div>
      <div className="field provider-form">
        <h3>Add a provider</h3>
        <div className="provider-fields">
          <label className="sr-only" htmlFor="provider-name">
            Provider name
          </label>
          <input id="provider-name" type="text" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <label className="sr-only" htmlFor="provider-url">
            Provider URL
          </label>
          <input id="provider-url" type="url" placeholder="https://service.example" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button type="button" className="btn sm primary" onClick={add}>
            Add provider
          </button>
        </div>
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
      </div>
    </SettingBlock>
  );
}
