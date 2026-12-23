import type { SensitiveCategory } from './sensitive-sites';

export type TabLayout = 'top' | 'side' | 'bottom';
export type ThemeName = 'blue' | 'red' | 'neutral';
export type AppearanceMode = 'light' | 'dark';
export type WallpaperId = 'none' | 'coastal-dusk' | 'alpine-fog' | 'desert-night' | 'forest-canopy' | 'arctic-glow' | 'city-rain' | 'lavender-dusk' | 'fjord-morning' | 'canyon-glow' | 'aurora-mesh' | 'ink-tide' | 'nebula-drift';
export type SearchEngineId = 'google' | 'bing' | 'duckduckgo' | 'brave' | 'startpage' | 'qwant' | 'ecosia' | 'mojeek';
export type DeviceProfileId =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'iphone'
  | 'ipad'
  | 'android-phone'
  | 'android-tablet';
export type EmergencyDestination = 'google' | 'blank' | 'custom';

export interface TabInfo {
  id: string;
  url: string;
  title: string;
  favicon: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  audible: boolean;
  muted: boolean;
  pinned: boolean;
  certError: boolean;
  active: boolean;
  zoom: number;
  translated: boolean;
  originalUrl: string;
}

export type TabSecurity = 'secure' | 'insecure' | 'warning' | 'internal' | 'unknown';

export interface PageMetaTag {
  label: string;
  value: string;
}

export interface PageMetaCounts {
  links: number;
  images: number;
  scripts: number;
  stylesheets: number;
  forms: number;
  iframes: number;
}

export interface PageMeta {
  title: string;
  description: string;
  canonical: string;
  lang: string;
  charset: string;
  viewport: string;
  robots: string;
  author: string;
  generator: string;
  themeColor: string;
  openGraph: PageMetaTag[];
  twitter: PageMetaTag[];
  other: PageMetaTag[];
  counts: PageMetaCounts;
  cookies: number;
  localStorageKeys: number;
  readyState: string;
  contentType: string;
}

export interface TabDevInfo {
  tabId: string;
  url: string;
  title: string;
  host: string;
  origin: string;
  protocol: string;
  security: TabSecurity;
  userAgent: string;
  deviceProfile: string;
  processId: number | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  devToolsOpen: boolean;
  zoom: number;
  muted: boolean;
  meta: PageMeta | null;
  metaError: string;
  fetchedAt: number;
}

export interface SiteImageResult {
  url: string;
  ok: boolean;
  dataUrl: string;
  contentType: string;
  bytes: number;
  error: string;
}

export type SiteResourceKind = 'robots' | 'sitemap';

export interface SiteResourceResult {
  kind: SiteResourceKind;
  url: string;
  ok: boolean;
  status: number;
  contentType: string;
  bytes: number;
  body: string;
  truncated: boolean;
  sitemapUrls: string[];
  error: string;
  fetchedAt: number;
}

export type SearchPrivacy = 'max' | 'high' | 'medium' | 'low';

export interface SearchEngine {
  id: SearchEngineId;
  name: string;
  searchUrl: string;
  privacy: SearchPrivacy;
  privacyNote: string;
}

export interface AIProvider {
  id: string;
  name: string;
  url: string;
  builtin: boolean;
}

export interface ClientHintsMeta {
  brand: string;
  fullVersionList: string;
  mobile: '?0' | '?1';
  platform: string;
  arch?: string;
}

export interface UserAgentDataBrand {
  brand: string;
  version: string;
}

export interface UserAgentDataMeta {
  brands: UserAgentDataBrand[];
  fullVersionList: UserAgentDataBrand[];
  mobile: boolean;
  platform: string;
  platformVersion: string;
  architecture: string;
  bitness: string;
  model: string;
  wow64: boolean;
  fullVersion: string;
}

export interface DeviceProfile {
  id: DeviceProfileId;
  name: string;
  userAgent: string;
  /** Chromium Client Hints matching this profile, or null for non-Chromium browsers (Safari). */
  clientHints: ClientHintsMeta | null;
  /** navigator.platform value for this profile. */
  platform: string;
  /** navigator.userAgentData values matching this profile, or null for non-Chromium browsers. */
  userAgentData: UserAgentDataMeta | null;
}

export interface ProfilePatch {
  userAgent: string;
  platform: string;
  userAgentData: UserAgentDataMeta | null;
}

export interface DownloadItem {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted';
  startTime: number;
}

export interface FindResult {
  activeMatchOrdinal: number;
  matches: number;
  tabId: string;
}

export interface BookmarkItem {
  id: string;
  url: string;
  title: string;
  favicon: string;
  addedAt: number;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  favicon: string;
  visitedAt: number;
}

export type PermissionKind =
  | 'media'
  | 'geolocation'
  | 'notifications'
  | 'clipboard-read'
  | 'midi'
  | 'display-capture';

export interface PermissionRequestInfo {
  id: string;
  tabId: string;
  origin: string;
  host: string;
  kind: PermissionKind;
  label: string;
  detail: string;
}

export interface InsecureWarningInfo {
  tabId: string;
  url: string;
}

export interface CertificateWarningInfo {
  tabId: string;
  url: string;
  host: string;
  error: string;
  issuer: string;
}

export type { SensitiveCategory };

export interface SensitiveWarningInfo {
  tabId: string;
  url: string;
  host: string;
  category: SensitiveCategory;
}

export interface AppSettings {
  setupDone: boolean;
  tabLayout: TabLayout;
  theme: ThemeName;
  appearance: AppearanceMode;
  searchEngine: SearchEngineId;
  deviceProfile: DeviceProfileId;
  deviceProfileMigrated: boolean;
  homepage: string;
  newTabWallpaper: WallpaperId;
  newTabShowAI: boolean;
  darkReader: boolean;
  youtubeTheme: boolean;
  googleTheme: boolean;
  translateLanguage: string;
  widgetCity: string;
  widgetWeather: boolean;
  widgetCrypto: boolean;
  aiProviders: AIProvider[];
  aiPanelWidth: number;
  aiPanelOpen: boolean;
  aiActiveProvider: string;
  emergencyDestination: EmergencyDestination;
  emergencyCustomUrl: string;
  emergencyConfirm: boolean;
  downloadLocation: string;
  askWhereToSave: boolean;
  restoreClosedTabs: boolean;
  showBookmarkBar: boolean;
  httpsOnly: boolean;
  warnOnInsecureHttp: boolean;
  warnSensitiveSites: boolean;
  warnPorn: boolean;
  warnGambling: boolean;
  warnAlcohol: boolean;
  trustedSensitiveHosts: string[];
  googlePrivacyBanner: boolean;
  devMode: boolean;
}

export const DEFAULT_AI_PROVIDERS: AIProvider[] = [
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chat.openai.com/', builtin: true },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/', builtin: true },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/', builtin: true },
  { id: 'qwen', name: 'Qwen', url: 'https://chat.qwen.ai/', builtin: true },
];

export function defaultDeviceProfileId(): DeviceProfileId {
  if (typeof process !== 'undefined') {
    if (process.platform === 'win32') return 'windows';
    if (process.platform === 'darwin') return 'macos';
  }
  return 'linux';
}

export const DEFAULT_SETTINGS: AppSettings = {
  setupDone: false,
  tabLayout: 'top',
  theme: 'neutral',
  appearance: 'dark',
  searchEngine: 'google',
  deviceProfile: defaultDeviceProfileId(),
  deviceProfileMigrated: false,
  homepage: 'null://newtab',
  newTabWallpaper: 'coastal-dusk',
  newTabShowAI: true,
  darkReader: false,
  youtubeTheme: true,
  googleTheme: true,
  translateLanguage: 'en',
  widgetCity: '',
  widgetWeather: true,
  widgetCrypto: true,
  aiProviders: DEFAULT_AI_PROVIDERS,
  aiPanelWidth: 360,
  aiPanelOpen: false,
  aiActiveProvider: 'chatgpt',
  emergencyDestination: 'google',
  emergencyCustomUrl: '',
  emergencyConfirm: true,
  downloadLocation: '',
  askWhereToSave: true,
  restoreClosedTabs: true,
  showBookmarkBar: true,
  httpsOnly: true,
  warnOnInsecureHttp: true,
  warnSensitiveSites: true,
  warnPorn: true,
  warnGambling: true,
  warnAlcohol: true,
  trustedSensitiveHosts: [],
  googlePrivacyBanner: true,
  devMode: false,
};
