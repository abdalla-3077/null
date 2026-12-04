import { app, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { getSetting } from './settings-store';
import { SITE_ICONS } from './site-icon-data';
import {
  NULL_ERROR_PREFIX,
  NULL_NEWTAB,
  PRIVACY_LABEL,
  SEARCH_ENGINES,
  SEARCH_ENGINE_ORDER,
  isValidHttpUrl,
} from '../shared/config';
import type { SearchEngineId, WallpaperId } from '../shared/types';

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function isNewTabUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'null:' && u.hostname === 'newtab';
  } catch {
    return false;
  }
}

export function buildErrorUrl(code: string, desc: string, url: string): string {
  const params = new URLSearchParams({ code, desc, url });
  return `${NULL_ERROR_PREFIX}?${params.toString()}`;
}

type ThemeName = 'blue' | 'red' | 'neutral';

interface Palette {
  bg: string;
  surface: string;
  surfaceHover: string;
  border: string;
  borderStrong: string;
  text: string;
  muted: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
}

function normalizeTheme(t: unknown): ThemeName {
  return t === 'blue' || t === 'red' ? t : 'neutral';
}

function currentTheme(): { theme: ThemeName; appearance: 'light' | 'dark' } {
  try {
    return {
      theme: normalizeTheme(getSetting('theme')),
      appearance: getSetting('appearance') === 'light' ? 'light' : 'dark',
    };
  } catch {
    return { theme: 'neutral', appearance: 'dark' };
  }
}

function palette(theme: ThemeName, appearance: 'light' | 'dark'): Palette {
  if (appearance === 'light') {
    if (theme === 'red') {
      return { bg: '#fff6f6', surface: '#ffecec', surfaceHover: '#fbdcdc', border: '#f0c9c9', borderStrong: '#dda9a9', text: '#161114', muted: '#7d4f4f', accent: '#c9302f', accentHover: '#a82726', accentSoft: 'rgba(201,48,47,0.14)' };
    }
    if (theme === 'neutral') {
      return { bg: '#ffffff', surface: '#f5f5f7', surfaceHover: '#ebebef', border: '#dcdce2', borderStrong: '#c4c4ce', text: '#111114', muted: '#63636d', accent: '#3f3f47', accentHover: '#2b2b31', accentSoft: 'rgba(63,63,71,0.12)' };
    }
    return { bg: '#f6f8ff', surface: '#e9efff', surfaceHover: '#dce6ff', border: '#c9d6f5', borderStrong: '#a9bde9', text: '#0e1220', muted: '#4f5d7d', accent: '#3d68e0', accentHover: '#2f55c4', accentSoft: 'rgba(61,104,224,0.14)' };
  }
  if (theme === 'red') {
    return { bg: '#140f12', surface: '#1e1519', surfaceHover: '#2a1d22', border: '#3d2b32', borderStrong: '#553c45', text: '#faf2f3', muted: '#9a8b90', accent: '#e5484d', accentHover: '#c93a3e', accentSoft: 'rgba(229,72,77,0.16)' };
  }
  if (theme === 'blue') {
    return { bg: '#0d1120', surface: '#141a2e', surfaceHover: '#1c2440', border: '#2b3554', borderStrong: '#3b476e', text: '#f2f4fa', muted: '#8b93ad', accent: '#4f7cff', accentHover: '#3d68e0', accentSoft: 'rgba(79,124,255,0.16)' };
  }
  return { bg: '#0e0e11', surface: '#151518', surfaceHover: '#1d1d22', border: '#28282e', borderStrong: '#3a3a42', text: '#ededf0', muted: '#8c8c96', accent: '#6d6d78', accentHover: '#5a5a64', accentSoft: 'rgba(109,109,120,0.22)' };
}

const TILES: { name: string; url: string; icon: string }[] = [
  { name: 'GitHub', url: 'https://github.com', icon: SITE_ICONS['github.svg'] },
  { name: 'YouTube', url: 'https://www.youtube.com', icon: SITE_ICONS['youtube.png'] },
  { name: 'Wikipedia', url: 'https://www.wikipedia.org', icon: SITE_ICONS['wikipedia.png'] },
  { name: 'MDN Web Docs', url: 'https://developer.mozilla.org', icon: SITE_ICONS['mdn.png'] },
  { name: 'Hacker News', url: 'https://news.ycombinator.com', icon: SITE_ICONS['hn.svg'] },
  { name: 'Stack Overflow', url: 'https://stackoverflow.com', icon: SITE_ICONS['stackoverflow.png'] },
];

const ENGINE_ICONS: Record<SearchEngineId, string> = {
  google: SITE_ICONS['google.png'],
  bing: SITE_ICONS['bing.png'],
  duckduckgo: SITE_ICONS['duckduckgo.png'],
  brave: SITE_ICONS['brave.svg'],
  startpage: SITE_ICONS['startpage.svg'],
  qwant: SITE_ICONS['qwant.svg'],
  ecosia: SITE_ICONS['ecosia.svg'],
  mojeek: SITE_ICONS['mojeek.svg'],
};

const CRYPTO_ICONS: Record<string, string> = {
  BTC: SITE_ICONS['btc.svg'],
  ETH: SITE_ICONS['eth.svg'],
  SOL: SITE_ICONS['sol.svg'],
};

export interface NewTabOptions {
  providers?: { name: string; url: string }[];
  showAI?: boolean;
  wallpaper?: WallpaperId;
  widgetCity?: string;
  widgetWeather?: boolean;
  widgetCrypto?: boolean;
}

const WALLPAPERS: { id: WallpaperId; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'coastal-dusk', name: 'Coastal dusk' },
  { id: 'alpine-fog', name: 'Alpine fog' },
  { id: 'desert-night', name: 'Desert night' },
  { id: 'forest-canopy', name: 'Forest canopy' },
  { id: 'arctic-glow', name: 'Arctic glow' },
  { id: 'city-rain', name: 'City rain' },
  { id: 'lavender-dusk', name: 'Lavender dusk' },
  { id: 'fjord-morning', name: 'Fjord morning' },
  { id: 'canyon-glow', name: 'Canyon glow' },
  { id: 'aurora-mesh', name: 'Aurora mesh' },
  { id: 'ink-tide', name: 'Ink tide' },
  { id: 'nebula-drift', name: 'Nebula drift' },
];

const wallpaperCache = new Map<WallpaperId, { file: string; mtimeMs: number; dataUri: string }>();

function wallpaperDataUri(id: WallpaperId): string {
  if (id === 'none') return '';
  try {
    const root = app.isPackaged ? process.resourcesPath : app.getAppPath();
    const file = path.join(root, app.isPackaged ? 'wallpapers' : 'assets/wallpapers', `${id}.svg`);
    const stat = fs.statSync(file);
    const cached = wallpaperCache.get(id);
    if (cached && cached.file === file && cached.mtimeMs === stat.mtimeMs) {
      return cached.dataUri;
    }
    const dataUri = `data:image/svg+xml;base64,${fs.readFileSync(file).toString('base64')}`;
    wallpaperCache.set(id, { file, mtimeMs: stat.mtimeMs, dataUri });
    return dataUri;
  } catch {
    wallpaperCache.delete(id);
    return '';
  }
}

function currentNewTabOptions(): NewTabOptions {
  try {
    const wallpaper = getSetting('newTabWallpaper');
    return {
      providers: (getSetting('aiProviders') as { name: string; url: string }[]).map((p) => ({
        name: p.name,
        url: p.url,
      })),
      showAI: getSetting('newTabShowAI') !== false,
      wallpaper: WALLPAPERS.some((item) => item.id === wallpaper) ? wallpaper : 'coastal-dusk',
      widgetCity: String(getSetting('widgetCity') ?? ''),
      widgetWeather: getSetting('widgetWeather') !== false,
      widgetCrypto: getSetting('widgetCrypto') !== false,
    };
  } catch {
    return { providers: [], showAI: false, wallpaper: 'coastal-dusk', widgetCity: '', widgetWeather: true, widgetCrypto: true };
  }
}

function currentEngine(): SearchEngineId {
  try {
    const e = getSetting('searchEngine');
    if (e && SEARCH_ENGINES[e as SearchEngineId]) return e as SearchEngineId;
    return 'google';
  } catch {
    return 'google';
  }
}

function shortcutModifier(): string {
  return process.platform === 'darwin' ? '⌘' : 'Ctrl';
}

function greetingFor(d: Date): string {
  const h = d.getHours();
  if (h < 5) return 'Good night.';
  if (h < 12) return 'Good morning.';
  if (h < 18) return 'Good afternoon.';
  return 'Good evening.';
}

export function newTabHtml(theme?: unknown, appearance?: unknown, opts?: NewTabOptions): string {
  const t = normalizeTheme(theme ?? currentTheme().theme);
  const a = (appearance ?? currentTheme().appearance) === 'light' ? 'light' : 'dark';
  const o = opts ?? currentNewTabOptions();
  const p = palette(t, a);
  const wallpaper = WALLPAPERS.find((item) => item.id === o.wallpaper)?.id ?? 'coastal-dusk';
  const wallpaperImage = wallpaper === 'none' ? '' : wallpaperDataUri(wallpaper);
  const darkHome = wallpaper !== 'none' || a === 'dark';
  const homeText = wallpaper === 'none' ? p.text : '#fff';
  const homeMuted = wallpaper === 'none' ? p.muted : 'rgba(255,255,255,.82)';
  const homeSurface = wallpaper === 'none' ? p.surface : 'rgba(14,18,28,.80)';
  const homeHover = wallpaper === 'none' ? p.surfaceHover : 'rgba(255,255,255,.15)';
  const homeBorder = wallpaper === 'none' ? p.border : 'rgba(255,255,255,.3)';
  const homeFocus = wallpaper === 'none' ? p.accent : '#fff';
  const upColor = darkHome ? '#4be096' : '#137333';
  const downColor = darkHome ? '#ff7b80' : '#b3261e';
  const engine = currentEngine();
  const engineName = SEARCH_ENGINES[engine].name;
  const mod = shortcutModifier();
  const greeting = greetingFor(new Date());
  const tiles = TILES.map(
    (tile) =>
      `<li><a class="site" href="null://go?to=${encodeURIComponent(tile.url)}" title="${escapeHtml(tile.url)}"><span class="site-icon"><img src="${tile.icon}" alt="" width="19" height="19" draggable="false" loading="eager"></span><span class="site-name">${escapeHtml(tile.name)}</span></a></li>`,
  ).join('');
  const engineOptions = SEARCH_ENGINE_ORDER
    .map((id) => {
      const active = id === engine;
      const info = SEARCH_ENGINES[id];
      return `<option value="${id}" data-name="${escapeHtml(info.name)}"${active ? ' selected' : ''}><img src="${ENGINE_ICONS[id]}" alt="" width="16" height="16"><span class="eng-opt-text"><span class="eng-opt-name">${escapeHtml(info.name)}<span class="visually-hidden"> — </span></span><span class="eng-opt-priv">${escapeHtml(PRIVACY_LABEL[info.privacy])}</span></span></option>`;
    })
    .join('');
  const aiRow =
    o.showAI !== false && o.providers && o.providers.length > 0
      ? `<nav class="ai" aria-label="AI shortcuts"><ul>${o.providers
          .slice(0, 6)
          .map((pr) => `<li><a href="null://go?to=${encodeURIComponent(pr.url)}">${escapeHtml(pr.name)}</a></li>`)
          .join('')}</ul></nav>`
      : '';
  const widgetCity = (o.widgetCity ?? '').trim();
  const showWeather = o.widgetWeather !== false;
  const showCrypto = o.widgetCrypto !== false;
  const showDash = showWeather || showCrypto;
  const dashHtml = showDash
    ? `<section class="dash" aria-label="Today at a glance">${
        showWeather
          ? `<div class="wcard" aria-label="Weather"><h2>Weather</h2><div class="wtemp" id="wxTemp">--</div><div class="wsub" id="wxSub">Loading…</div><div class="wmeta" id="wxMeta" hidden></div></div>`
          : ''
      }${
        showCrypto
          ? `<div class="wcard" aria-label="Crypto prices"><h2>Crypto</h2><div class="crypto" id="cx"><div class="werr">Loading prices…</div></div></div>`
          : ''
      }</section>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="${a}"><title>New Tab</title>
<style>
:root{color-scheme:${a};accent-color:${p.accent};interpolate-size:allow-keywords;scrollbar-color:${homeBorder} transparent}
*{box-sizing:border-box}
::selection{background:${p.accent};color:#fff}
.visually-hidden:where(:not(:focus-within,:active)){position:absolute!important;clip-path:inset(50%)!important;overflow:hidden!important;width:1px!important;height:1px!important;margin:-1px!important;padding:0!important;border:0!important;white-space:nowrap!important}
body{margin:0;min-block-size:100vh;min-block-size:100dvb;display:flex;flex-direction:column;background:${p.bg}${wallpaperImage ? ` url("${wallpaperImage}") center/cover fixed` : ''};color:${homeText};font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:14px;-webkit-font-smoothing:antialiased;isolation:isolate}
body::before{content:"";position:fixed;inset:0;z-index:-1;background:${wallpaperImage ? 'linear-gradient(90deg,rgba(7,10,18,.76),rgba(7,10,18,.44) 58%,rgba(7,10,18,.22)),linear-gradient(0deg,rgba(7,10,18,.5),transparent 45%)' : 'none'}}
a{color:inherit}
:focus-visible{outline:2px solid ${homeFocus};outline-offset:3px;border-radius:6px}
.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-block:20px;padding-inline:32px;border-bottom:1px solid ${wallpaperImage ? 'rgba(255,255,255,.18)' : p.border};color:${homeText}}
.lockup{display:flex;align-items:center;gap:9px;font-weight:700;letter-spacing:.34em;font-size:12px}
.lockup svg{display:block;flex:none}
.clock{display:flex;align-items:baseline;gap:10px;color:${homeMuted};font-size:12px}
.clock time{font-size:13px;font-variant-numeric:tabular-nums;color:${homeText};font-weight:600}
main{flex:1;display:flex;align-items:center;justify-content:flex-start;padding:8dvb 8vi 7dvb}
.col{container:home-col / inline-size;inline-size:100%;max-inline-size:720px}
.greet{margin:0 0 8px;font-size:clamp(34px,4.2vw,54px);font-weight:600;letter-spacing:-.045em;line-height:1.06;color:${homeText};text-shadow:${wallpaperImage ? '0 2px 24px rgba(0,0,0,.2)' : 'none'}}
.sub{margin:0 0 28px;font-size:14px;color:${homeMuted};line-height:1.5}
form.search{display:flex;gap:10px;align-items:stretch}
.inp{position:relative;flex:1;min-inline-size:0;display:flex;align-items:center;gap:4px;padding-inline:7px;border:1px solid ${wallpaperImage ? 'rgba(255,255,255,.36)' : p.border};border-radius:14px;background:${homeSurface};backdrop-filter:blur(18px);box-shadow:0 12px 40px rgba(0,0,0,.18);transition:border-color .18s ease,box-shadow .18s ease}
.inp:focus-within{border-color:${homeFocus};box-shadow:0 0 0 3px ${wallpaperImage ? 'rgba(255,255,255,.2)' : p.accentSoft},0 12px 40px rgba(0,0,0,.18)}
.eng,.eng::picker(select){appearance:base-select}
.eng{flex:none;display:inline-flex;align-items:center;gap:7px;min-block-size:36px;padding:7px 9px;border:0;border-radius:9px;background:transparent;color:${homeMuted};font:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:background .15s ease,color .15s ease}
.eng:hover,.eng:open{background:${homeHover};color:${homeText}}
.eng selectedcontent{display:inline-flex;align-items:center;gap:7px;min-inline-size:0}
.eng selectedcontent .eng-opt-priv{display:none}
.eng selectedcontent .eng-opt-name{max-inline-size:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.eng img,.eng option img{inline-size:16px;block-size:16px;border-radius:50%;background:#fff;display:block;flex:none}
.eng::picker-icon{font-size:10px;opacity:.75;margin-inline-start:2px}
.eng::picker(select){min-inline-size:224px;padding:6px;margin-block-start:8px;border:1px solid ${homeBorder};border-radius:14px;background:${wallpaperImage ? 'rgba(14,18,28,.94)' : p.surface};color:${homeText};backdrop-filter:blur(20px);box-shadow:0 20px 48px rgba(0,0,0,.34);opacity:0;transition-property:opacity,transform,display,overlay;transition-duration:.18s;transition-timing-function:ease;transition-behavior:allow-discrete}
.eng:open::picker(select){opacity:1}
@starting-style{.eng:open::picker(select){opacity:0}}
.eng option{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:9px;color:${homeText};font:inherit;font-size:13px;font-weight:600;cursor:pointer;transition:background .12s ease}
.eng option:hover,.eng option:focus-visible{background:${homeHover}}
.eng option:checked{background:${wallpaperImage ? 'rgba(255,255,255,.16)' : p.accentSoft};font-weight:700}
.eng option::checkmark{order:2;margin-inline-start:auto;color:${homeFocus};font-size:12px}
.eng-opt-text{flex:1;min-inline-size:0;display:flex;flex-direction:column;gap:1px}
.eng-opt-priv{font-size:10.5px;font-weight:400;color:${homeMuted}}
.inp input{flex:1;min-inline-size:0;padding:14px 7px;border:0;background:transparent;color:${homeText};font:inherit;font-size:15px;outline:none}
.inp input::placeholder{color:${homeMuted}}
.go{min-inline-size:64px;min-block-size:44px;padding-inline:22px;border:1px solid ${wallpaperImage ? 'rgba(255,255,255,.22)' : p.accent};border-radius:14px;background:${wallpaperImage ? '#fff' : p.accent};color:${wallpaperImage ? '#171920' : '#fff'};font:inherit;font-size:14px;font-weight:700;cursor:pointer;transition:background .18s ease}
.go:hover{background:${wallpaperImage ? '#e9edf4' : p.accentHover}}
.hints{margin:14px 0 0;font-size:12px;color:${homeMuted}}
.hints kbd{border:1px solid ${wallpaperImage ? 'rgba(255,255,255,.26)' : p.border};border-radius:5px;padding:1px 6px;font:inherit;font-size:11px;background:${wallpaperImage ? 'rgba(10,14,22,.38)' : p.surface};color:${homeText}}
.clear{flex:none;display:inline-flex;align-items:center;justify-content:center;min-inline-size:28px;min-block-size:28px;margin-inline-end:2px;border:0;border-radius:50%;background:transparent;color:${homeMuted};font:inherit;font-size:14px;line-height:1;cursor:pointer;transition:background .15s ease,color .15s ease}
.clear:hover{background:${homeHover};color:${homeText}}
.clear[hidden]{display:none}
@keyframes null-nudge{0%,100%{transform:translateX(0)}20%{transform:translateX(-3px)}40%{transform:translateX(3px)}60%{transform:translateX(-2px)}80%{transform:translateX(2px)}}
.ai ul{list-style:none;margin:24px 0 0;padding:0;display:flex;flex-wrap:wrap;flex-wrap:balance;gap:8px}
.ai a{display:inline-flex;align-items:center;min-block-size:32px;padding:6px 13px;border:1px solid ${homeBorder};border-radius:999px;background:${wallpaperImage ? 'rgba(10,14,22,.32)' : p.surface};backdrop-filter:blur(10px);color:${homeText};text-decoration:none;font-size:12px;font-weight:600;transition:background .15s ease,border-color .15s ease}
.ai a:hover{background:${homeHover};border-color:${wallpaperImage ? 'rgba(255,255,255,.65)' : p.borderStrong}}
.sites ul{list-style:none;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin:30px 0 0;padding:20px 0 0;border-top:1px solid ${homeBorder}}
.site{display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 4px;border-radius:12px;text-decoration:none;color:${homeMuted};min-inline-size:0;transition:background .15s ease,color .15s ease}
.site:hover{background:${homeHover};color:${homeText}}
.site-icon{inline-size:40px;block-size:40px;display:flex;align-items:center;justify-content:center;border:1px solid ${homeBorder};border-radius:12px;background:${wallpaperImage ? 'rgba(10,14,22,.52)' : p.surface};backdrop-filter:blur(12px)}
.site-icon img{inline-size:19px;block-size:19px;object-fit:contain;display:block}
.site-name{inline-size:100%;text-align:center;font-size:11.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.foot{display:flex;align-items:center;justify-content:center;gap:8px;padding:16px;border-top:1px solid ${homeBorder};color:${homeMuted};font-size:12px;text-align:center}
.foot .dot{inline-size:5px;block-size:5px;border-radius:50%;background:${wallpaperImage ? '#fff' : p.accent};flex:none}
.dash{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:10px;margin:26px 0 0}
.wcard{contain:layout style paint;border:1px solid ${homeBorder};border-radius:14px;background:${homeSurface};backdrop-filter:blur(18px);padding:14px 16px;min-inline-size:0}
.wcard h2{margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${homeMuted}}
.wtemp{font-size:30px;font-weight:600;letter-spacing:-.03em;line-height:1;color:${homeText};font-variant-numeric:tabular-nums}
.wsub{margin-block-start:6px;font-size:12.5px;color:${homeText};overflow-wrap:anywhere}
.wmeta{display:flex;flex-wrap:wrap;gap:12px;margin-block-start:8px;font-size:11.5px;color:${homeMuted}}
.crypto{display:flex;flex-direction:column;gap:6px}
.cxrow{display:flex;align-items:center;gap:10px;padding:7px 4px;border-radius:9px}
.cxrow+.cxrow{border-top:1px solid ${homeBorder}}
.cxicon{inline-size:20px;block-size:20px;border-radius:50%;flex:none;display:block}
.cxcoin{font-size:12.5px;font-weight:700;color:${homeText};min-inline-size:38px}
.cxprice{flex:1;font-size:13px;font-weight:600;color:${homeText};text-align:end;font-variant-numeric:tabular-nums}
.cxchg{font-size:11.5px;font-weight:700;min-inline-size:62px;text-align:end;font-variant-numeric:tabular-nums}
.cxchg.up{color:${upColor}}.cxchg.down{color:${downColor}}
.werr{font-size:12px;color:${homeMuted}}
@container home-col (inline-size < 520px){.dash{grid-template-columns:minmax(0,1fr)}}
@container home-col (inline-size < 460px){.sites ul{grid-template-columns:repeat(3,minmax(0,1fr));margin-block-start:22px}.eng selectedcontent .eng-opt-name{max-inline-size:70px}}
@media(prefers-reduced-motion:no-preference){
  .eng::picker-icon{transition:transform .2s ease}
  .eng:open::picker-icon{transform:rotate(180deg)}
  .eng::picker(select){transform:translateY(-4px)}
  .eng:open::picker(select){transform:translateY(0)}
  @starting-style{.eng:open::picker(select){transform:translateY(-4px)}}
  .go,.site{transition:background .18s ease,color .18s ease,transform .18s ease}
  .go:hover{transform:translateY(-1px)}
  .site:hover{transform:translateY(-2px)}
  .inp.nudge{border-color:${homeFocus};animation:null-nudge .34s ease}
}
@media(prefers-reduced-motion:reduce){
  .eng::picker(select){transition-duration:.1s}
  .inp.nudge{border-color:${homeFocus}}
}
@media(max-width:700px){main{padding:8dvb 22px 6dvb}.bar{padding:16px 20px}.greet{font-size:34px}.go{padding-inline:16px}.clock{gap:6px}}
@media(max-width:420px){.clock #date{display:none}.eng{padding:7px 4px}.hints{line-height:1.9}}
@media(forced-colors:active){
  .inp,.wcard,.site-icon,.ai a,.eng::picker(select),.hints kbd{border:1px solid CanvasText;box-shadow:none}
  .eng option:checked{outline:2px solid Highlight}
}
</style></head><body>
<header class="bar"><span class="lockup"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="18.5" y1="5.5" x2="5.5" y2="18.5" stroke-linecap="round"/></g></svg>NULL</span><span class="clock"><time id="clock">--:--</time><span id="date"></span></span></header>
<main><div class="col">
<h1 class="greet" id="greet">${greeting}</h1>
<p class="sub">This window forgets everything when it closes.</p>
<search><form class="search" id="f" action="null://go" method="GET"><div class="inp"><label class="visually-hidden" for="eng">Search engine</label><select class="eng" id="eng" name="engine"><button type="button"><selectedcontent></selectedcontent></button>${engineOptions}</select><label class="visually-hidden" id="qLabel" for="q">Search ${escapeHtml(engineName)} or enter address</label><input id="q" name="to" type="search" placeholder="Search ${escapeHtml(engineName)} or enter address" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="go"><button type="button" class="clear" id="clear" aria-label="Clear search" hidden>✕</button></div><button class="go" type="submit">Go</button></form></search>
<p class="hints"><kbd>${mod}</kbd> + <kbd>L</kbd> address &nbsp;&middot;&nbsp; <kbd>${mod}</kbd> + <kbd>T</kbd> new tab &nbsp;&middot;&nbsp; <kbd>${mod}</kbd> + <kbd>F</kbd> find</p>
${dashHtml}
${aiRow}
<nav class="sites" aria-label="Quick links"><ul>${tiles}</ul></nav>
</div></main>
<footer class="foot"><span class="dot" aria-hidden="true"></span>Private session. History, cookies and storage are cleared when Null closes.</footer>
<script>
const f=document.getElementById('f'),q=document.getElementById('q'),qLabel=document.getElementById('qLabel');
const eng=document.getElementById('eng'),clear=document.getElementById('clear');
q.focus();
eng.addEventListener('change',()=>{
  const opt=eng.selectedOptions&&eng.selectedOptions[0];
  const nm=(opt&&opt.dataset.name)||eng.value;
  const labelText='Search '+nm+' or enter address';
  q.placeholder=labelText;
  if(qLabel)qLabel.textContent=labelText;
  q.focus();
  location.href='null://set-engine?id='+encodeURIComponent(eng.value);
});
function syncClear(){clear.hidden=!q.value;}
q.addEventListener('input',syncClear);syncClear();
clear.addEventListener('click',()=>{q.value='';syncClear();q.focus();});
f.addEventListener('submit',e=>{
  e.preventDefault();
  const v=q.value.trim();
  if(!v){
    const box=document.querySelector('.inp');
    box.classList.remove('nudge');void box.offsetWidth;box.classList.add('nudge');
    q.focus();return;
  }
  location.href='null://go?to='+encodeURIComponent(v);
});
const c=document.getElementById('clock'),d=document.getElementById('date'),g=document.getElementById('greet');
function tick(){try{const n=new Date();c.textContent=n.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});c.dateTime=n.toISOString();d.textContent=n.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'});const h=n.getHours();g.textContent=h<5?'Good night.':h<12?'Good morning.':h<18?'Good afternoon.':'Good evening.';}catch{}}
tick();setInterval(tick,30000);
const NULL_CITY=${JSON.stringify(widgetCity)};
const NULL_WX=${showWeather ? '1' : '0'},NULL_CX=${showCrypto ? '1' : '0'};
const NULL_ICONS=${JSON.stringify(CRYPTO_ICONS)};
function cxIcon(label){return NULL_ICONS[label]||'';}
function wxCode(code){code=Number(code);if(code===0)return 'Clear sky';if(code===1)return 'Mostly clear';if(code===2)return 'Partly cloudy';if(code===3)return 'Overcast';if(code===45||code===48)return 'Fog';if(code>=51&&code<=57)return 'Drizzle';if(code>=61&&code<=67)return 'Rain';if(code>=71&&code<=77)return 'Snow';if(code>=80&&code<=82)return 'Showers';if(code===95||code===96||code===99)return 'Thunderstorm';return 'Cloudy';}
async function loadWx(){
  if(!NULL_WX)return;
  const t=document.getElementById('wxTemp'),s=document.getElementById('wxSub'),m=document.getElementById('wxMeta');
  if(!t||!s||!m)return;
  if(!NULL_CITY){s.textContent='Set a city in Settings → General.';return;}
  try{
    const g=await(await fetch('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(NULL_CITY)+'&count=1&language=en&format=json')).json();
    const loc=g&&g.results&&g.results[0];
    if(!loc){s.textContent='City not found. Check Settings → General.';return;}
    const w=await(await fetch('https://api.open-meteo.com/v1/forecast?latitude='+loc.latitude+'&longitude='+loc.longitude+'&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto')).json();
    const cur=w&&w.current;
    if(!cur){s.textContent='Weather unavailable.';return;}
    t.textContent=Math.round(cur.temperature_2m)+'°';
    s.textContent=wxCode(cur.weather_code)+' · '+(loc.name||NULL_CITY)+(loc.country?' '+loc.country:'');
    const hum=document.createElement('span');hum.textContent='Humidity '+cur.relative_humidity_2m+'%';
    const wind=document.createElement('span');wind.textContent='Wind '+Math.round(cur.wind_speed_10m)+' km/h';
    m.hidden=false;m.replaceChildren(hum,wind);
  }catch{s.textContent='Weather unavailable offline.';}
}
function fmtPrice(px){return px>=1000?px.toLocaleString('en-US',{maximumFractionDigits:0}):px>=10?px.toLocaleString('en-US',{maximumFractionDigits:2}):String(px);}
function renderCrypto(box,items){
  const frag=document.createDocumentFragment();
  for(const item of items){
    const row=document.createElement('div');row.className='cxrow';
    const img=document.createElement('img');img.className='cxicon';img.src=cxIcon(item.label);img.alt='';img.width=20;img.height=20;
    const coin=document.createElement('span');coin.className='cxcoin';coin.textContent=item.label;
    const price=document.createElement('span');price.className='cxprice';price.textContent='$'+fmtPrice(item.px);
    const chg=document.createElement('span');chg.className='cxchg '+(item.chg>=0?'up':'down');chg.textContent=(item.chg>=0?'+':'')+item.chg.toFixed(2)+'%';
    row.append(img,coin,price,chg);
    frag.appendChild(row);
  }
  box.replaceChildren(frag);
}
function showCryptoErr(box,msg){const el=document.createElement('div');el.className='werr';el.textContent=msg;box.replaceChildren(el);}
async function loadCx(){
  if(!NULL_CX)return;
  const box=document.getElementById('cx');if(!box)return;
  try{
    const coins=[['BTCUSDT','BTC'],['ETHUSDT','ETH'],['SOLUSDT','SOL']];
    const settled=await Promise.allSettled(coins.map(async([sym,label])=>{
      const res=await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol='+sym);
      if(!res.ok)throw new Error('http');
      const r=await res.json();
      return{label,px:Number(r.lastPrice),chg:Number(r.priceChangePercent)};
    }));
    const items=[];
    for(const item of settled){
      if(item.status!=='fulfilled')continue;
      const{label,px,chg}=item.value;
      if(!Number.isFinite(px)||!Number.isFinite(chg))continue;
      items.push({label,px,chg});
    }
    if(!items.length)throw new Error('empty');
    renderCrypto(box,items);
  }catch{
    try{
      const ids=['bitcoin','ethereum','solana'];
      const r=await(await fetch('https://api.coingecko.com/api/v3/simple/price?ids='+ids.join(',')+'&vs_currencies=usd&include_24hr_change=true')).json();
      const labels={bitcoin:'BTC',ethereum:'ETH',solana:'SOL'};
      const items=[];
      for(const id of ids){
        if(!r[id])continue;
        const px=Number(r[id].usd),chg=Number(r[id].usd_24h_change||0);
        if(!Number.isFinite(px)||!Number.isFinite(chg))continue;
        items.push({label:labels[id],px,chg});
      }
      if(!items.length)throw new Error('empty');
      renderCrypto(box,items);
    }catch{showCryptoErr(box,'Prices unavailable offline.');}
  }
}
loadWx();loadCx();setInterval(()=>{loadWx();loadCx();},600000);
</script></body></html>`;
}

export function errorHtml(code: string, desc: string, url: string, theme?: unknown, appearance?: unknown): string {
  const t = normalizeTheme(theme ?? currentTheme().theme);
  const a = (appearance ?? currentTheme().appearance) === 'light' ? 'light' : 'dark';
  const p = palette(t, a);
  const rawCode = code.trim();
  const codeBadge = rawCode
    ? /^-?\d+$/.test(rawCode)
      ? `ERROR ${rawCode}`
      : rawCode.toUpperCase()
    : 'CONNECTION ERROR';
  const retryUrl = isValidHttpUrl(url) ? url : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="${a}"><title>Cannot reach page</title>
<style>
*{box-sizing:border-box}
::selection{background:${p.accent};color:#fff}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:${p.bg};color:${p.text};font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;padding:20px}
.card{width:min(520px,94vw);background:${p.surface};border:1px solid ${p.border};border-radius:16px;padding:32px}
.code-big{font-size:13px;font-weight:800;letter-spacing:.3em;color:${p.muted};margin-bottom:12px}
h1{font-size:24px;margin:0 0 8px;letter-spacing:-.01em}
p{color:${p.muted};font-size:14px;line-height:1.6;margin:0}
.url{font-size:12px;color:${p.muted};margin-top:14px;word-break:break-all;border-top:1px solid ${p.border};padding-top:14px}
.row{display:flex;gap:8px;margin-top:22px;flex-wrap:wrap}
button{padding:10px 18px;border-radius:10px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;border:1px solid ${p.border};background:${p.surfaceHover};color:${p.text}}
button:hover{border-color:${p.borderStrong}}
button.primary{background:${p.accent};border-color:${p.accent};color:#fff}
button:focus-visible{outline:2px solid ${p.accent};outline-offset:3px}
</style></head><body><div class="card">
<div class="code-big">${escapeHtml(codeBadge)}</div>
<h1>This page can't be reached</h1>
<p>${escapeHtml(desc) || 'The connection failed.'}</p>
<div class="url">${escapeHtml(url)}</div>
<div class="row"><button class="primary" data-retry="${escapeHtml(retryUrl)}" onclick="const u=this.dataset.retry;if(u)location.href=u;else location.reload()">Retry</button><button onclick="history.back()">Go back</button><button onclick="location.href='${NULL_NEWTAB}'">New tab</button></div>
</div></body></html>`;
}

const INTERNAL_HTML_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
};

function handleNullProtocolRequest(request: Request): Response {
  let u: URL;
  try {
    u = new URL(request.url);
  } catch {
    return new Response('Bad request', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  const { theme, appearance } = currentTheme();
  const host = u.hostname || u.host;
  if (host === 'error') {
    return new Response(
      errorHtml(
        u.searchParams.get('code') ?? '',
        u.searchParams.get('desc') ?? '',
        u.searchParams.get('url') ?? '',
        theme,
        appearance,
      ),
      { headers: INTERNAL_HTML_HEADERS },
    );
  }
  if (host === 'go' || host === 'set-engine') {
    return new Response(null, { status: 204 });
  }
  if (host === 'newtab') {
    try {
      return new Response(newTabHtml(theme, appearance), {
        headers: INTERNAL_HTML_HEADERS,
      });
    } catch {
      return new Response('New tab', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  }
  return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

let sessionHookRegistered = false;

export function registerNullProtocolForSession(ses: Electron.Session): void {
  try {
    if (ses.protocol.isProtocolHandled('null')) return;
    ses.protocol.handle('null', (request) => handleNullProtocolRequest(request));
  } catch {
    /* already registered or session destroyed */
  }
}

export function registerNullProtocol(): void {
  registerNullProtocolForSession(session.defaultSession);
  if (!sessionHookRegistered) {
    sessionHookRegistered = true;
    app.on('session-created', (ses) => {
      registerNullProtocolForSession(ses);
    });
  }
}

export async function cleanupLegacyInternalPages(): Promise<void> {
  try {
    const dir = path.join(app.getPath('userData'), 'null-pages');
    await fs.promises.rm(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
