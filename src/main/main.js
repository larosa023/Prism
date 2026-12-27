const { app, BrowserWindow, ipcMain, session, shell, Menu, net } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const settings = require('./settings');
const adblock = require('./adblock');
const updater = require('./updater');
const twitchAds = require('./twitch-ads');
const twitchStream = require('./twitch-stream');
const twitchLive = require('./twitch-live');
const twitchVods = require('./twitch-vods');
const twitchPoints = require('./twitch-points');
const twitchInteract = require('./twitch-interact');
const extras = require('./extras');
const npLocations = require('./np-locations');
const youtubeLive = require('./youtube-live');
const hooks = require('./request-hooks');

// ---------------------------------------------------------------------------
// Platforms. Each one gets its own saved session so sign-ins stick.
// ---------------------------------------------------------------------------
const PLATFORMS = {
  twitch:  { partition: 'persist:twitch',  home: 'https://www.twitch.tv/',  domains: ['twitch.tv', 'ttvnw.net', 'jtvnw.net'] },
  youtube: { partition: 'persist:youtube', home: 'https://www.youtube.com/', domains: ['youtube.com', 'youtu.be', 'google.com', 'googlevideo.com', 'ytimg.com'] },
  tiktok:  { partition: 'persist:tiktok',  home: 'https://www.tiktok.com/', domains: ['tiktok.com', 'tiktokv.com', 'tiktokcdn.com'] },
  kick:    { partition: 'persist:kick',    home: 'https://kick.com/',       domains: ['kick.com'] }
};

// Domains that sign-in popups are allowed to open in.
const AUTH_HOSTS = [
  'accounts.google.com', 'id.twitch.tv', 'passport.twitch.tv', 'www.twitch.tv',
  'appleid.apple.com', 'www.facebook.com', 'm.facebook.com', 'twitter.com', 'x.com',
  'api.twitter.com', 'www.tiktok.com', 'kick.com', 'discord.com', 'login.live.com'
];

const TWITCH_PLAYER_PRELOAD = path.join(__dirname, '..', 'preload', 'twitch-player.js');

// Look like regular Chrome (Google refuses sign-in from browsers that say "Electron").
const CHROME_UA = app.userAgentFallback
  .replace(/\s?Electron\/\S+/i, '')
  .replace(/\s?prism\/\S+/i, '');
app.userAgentFallback = CHROME_UA;

// Lighter on memory: no spare renderer, no cached copies of pages you left.
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,CalculateNativeWinOcclusion,BackForwardCache,AudioServiceOutOfProcess');
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');

// Window and title-bar button colors for each theme.
const THEMES = {
  midnight: { bg: '#0e0e12', symbol: '#c9c4d6' },
  oled: { bg: '#000000', symbol: '#c9c4d6' },
  slate: { bg: '#11151c', symbol: '#c3cad6' },
  forest: { bg: '#0d1210', symbol: '#c4d1c8' },
  sunset: { bg: '#140f0e', symbol: '#d8c9c4' },
  rose: { bg: '#130e13', symbol: '#d8c6d4' },
  light: { bg: '#f4f3f8', symbol: '#3a3646' }
};
const themeColors = () => THEMES[settings.get().theme] || THEMES.midnight;

let win = null;
if (process.platform === 'win32') app.setAppUserModelId('com.larosa.prism');

// Never show a crash dialog for a background hiccup (a failed download,
// a dropped connection); log it and keep the app running.
process.on('uncaughtException', (e) => console.error('[prism] uncaught', e));
process.on('unhandledRejection', (e) => console.error('[prism] unhandled', e));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

function hostMatches(host, list) {
  return list.some((d) => host === d || host.endsWith('.' + d));
}

// Google refuses sign-in from embedded browsers ("This browser or app may not
// be secure"). Prism runs on Chrome's engine, so on Google's sign-in pages it
// presents itself as regular Google Chrome, consistently: "Google Chrome" in
// the brand list Chrome sends with each request (Electron leaves it out), and
// the same in what the page's scripts see (the google-signin preload). That
// includes the extra files and security check the sign-in page loads from
// other Google addresses.
const GOOGLE_SIGNIN_HOST = /^https:\/\/(accounts\.google\.com|accounts\.youtube\.com)\//;
const GOOGLE_SIGNIN_HELPERS = ['https://*.gstatic.com/*', 'https://www.google.com/*', 'https://play.google.com/*', 'https://apis.google.com/*', 'https://ssl.gstatic.com/*'];
const frameUrl = (d) => { try { return d.frame?.url || ''; } catch { return ''; } };
// '"Chromium";v="142", "Not_A Brand";v="24"' -> adds '"Google Chrome";v="142"'
function withChromeBrand(value) {
  if (!value || /Google Chrome/.test(value)) return value;
  const m = /"Chromium";v="([^"]+)"/.exec(value);
  return m ? `${value}, "Google Chrome";v="${m[1]}"` : value;
}
function googleSignInFix(ses) {
  hooks.onBeforeSendHeaders(ses, ['https://accounts.google.com/*', 'https://accounts.youtube.com/*', ...GOOGLE_SIGNIN_HELPERS], (d, headers) => {
    const fromSignIn = GOOGLE_SIGNIN_HOST.test(d.url) ||
      GOOGLE_SIGNIN_HOST.test(d.referrer || '') || GOOGLE_SIGNIN_HOST.test(headers.Referer || headers.referer || '') ||
      GOOGLE_SIGNIN_HOST.test(frameUrl(d));
    if (!fromSignIn) return;
    headers['User-Agent'] = CHROME_UA;
    for (const k of Object.keys(headers)) {
      if (/^sec-ch-ua$/i.test(k) || /^sec-ch-ua-full-version-list$/i.test(k)) headers[k] = withChromeBrand(headers[k]);
    }
  });
  try {
    ses.registerPreloadScript({ type: 'frame', id: 'prism-google-signin', filePath: path.join(__dirname, '..', 'preload', 'google-signin.js') });
  } catch {
    ses.setPreloads([...ses.getPreloads(), path.join(__dirname, '..', 'preload', 'google-signin.js')]);
  }
}

const YOUTUBE_PRELOAD = path.join(__dirname, '..', 'preload', 'youtube.js');
const KICK_CHAT_PRELOAD = path.join(__dirname, '..', 'preload', 'kick-chat.js');
const KICK_PLAYER_PRELOAD = path.join(__dirname, '..', 'preload', 'kick-player.js');
function setupSession(ses, key) {
  ses.setUserAgent(CHROME_UA);
  googleSignInFix(ses);
  if (key === 'youtube') {
    try { ses.registerPreloadScript({ type: 'frame', id: 'prism-youtube', filePath: YOUTUBE_PRELOAD }); }
    catch { ses.setPreloads([...ses.getPreloads(), YOUTUBE_PRELOAD]); }
  }
  if (key === 'kick') {
    try { ses.registerPreloadScript({ type: 'frame', id: 'prism-kick-chat', filePath: KICK_CHAT_PRELOAD }); }
    catch { ses.setPreloads([...ses.getPreloads(), KICK_CHAT_PRELOAD]); }
    try { ses.registerPreloadScript({ type: 'frame', id: 'prism-kick-player', filePath: KICK_PLAYER_PRELOAD }); }
    catch { ses.setPreloads([...ses.getPreloads(), KICK_PLAYER_PRELOAD]); }
  }
  ses.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['fullscreen', 'clipboard-sanitized-write', 'pointerLock'].includes(permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) => ['fullscreen', 'clipboard-sanitized-write'].includes(permission));
  adblock.attach(ses, { skipCsp: key === 'youtube' });
}

// Kick's pages ask whether to cut out the ads Kick stitches into its video.
const KICK_AD_SCRIPT = require('../shared/ad-hook').pageScript({ hosts: 'live-video\\.net|kick\\.com|amazonaws\\.com|cloudfront\\.net' });
ipcMain.on('kick:ads-config', (e) => { e.returnValue = settings.get().kickAds !== false ? { block: true, script: KICK_AD_SCRIPT } : { block: false }; });

// Settings the YouTube page script needs before the page starts.
ipcMain.on('youtube:config', (e) => {
  const s = settings.get();
  e.returnValue = { ads: s.youtubeAds, codec: s.youtubeCodec, av1Hardware: s.av1Hardware !== false, ambient: !!s.youtubeAmbient };
});

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  const s = settings.get();
  win = new BrowserWindow({
    width: s.bounds?.width || 1440,
    height: s.bounds?.height || 880,
    x: s.bounds?.x,
    y: s.bounds?.y,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: themeColors().bg,
    title: 'Prism',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: themeColors().bg, symbolColor: themeColors().symbol, height: 36 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'app.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
      backgroundThrottling: true,
      v8CacheOptions: 'bypassHeatCheck' // keep compiled app code, so later launches start faster
    }
  });

  win.once('ready-to-show', () => {
    // Opened by Windows at sign-in with "start minimized": sit in the taskbar.
    if (process.argv.includes('--hidden')) {
      if (s.maximized) win.maximize();
      win.showInactive();
      win.minimize();
      return;
    }
    if (s.maximized) win.maximize();
    win.show();
  });

  const saveBounds = () => {
    if (!win || win.isDestroyed()) return;
    const maximized = win.isMaximized();
    settings.set(maximized ? { maximized } : { maximized, bounds: win.getBounds() });
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { query: { theme: settings.get().theme || 'midnight' } });

  // Keep the app window itself from navigating anywhere.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// Lock down every <webview> the UI creates.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (event, prefs, params) => {
    const allowed = Object.values(PLATFORMS).map((p) => p.partition);
    if (!allowed.includes(params.partition)) return event.preventDefault();
    if (prefs.preload) {
      const norm = (p) => decodeURIComponent(String(p)).replace(/^file:\/+/i, '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (norm(prefs.preload) !== norm(TWITCH_PLAYER_PRELOAD)) delete prefs.preload;
    }
    prefs.nodeIntegration = false;
    prefs.nodeIntegrationInSubFrames = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    prefs.backgroundThrottling = true;
  });

  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      let host = '';
      try { host = new URL(url).hostname; } catch {}
      // Sign-in popups open in a small in-app window that shares the session.
      if (hostMatches(host, AUTH_HOSTS)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520, height: 720, autoHideMenuBar: true, backgroundColor: '#0e0e12',
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
          }
        };
      }
      // Links to the same platform stay in the tab; everything else goes to your browser.
      const sameSite = Object.values(PLATFORMS).some((p) => hostMatches(host, p.domains));
      if (sameSite) contents.loadURL(url);
      else if (/^https?:/.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });

    contents.on('context-menu', (_ev, params) => {
      const items = [
        { label: 'Back', enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
        { label: 'Reload', click: () => contents.reload() },
        { type: 'separator' }
      ];
      if (params.linkURL) items.push({ label: 'Open link in browser', click: () => shell.openExternal(params.linkURL) },
                                     { label: 'Copy link', click: () => require('electron').clipboard.writeText(params.linkURL) });
      if (params.selectionText) items.push({ role: 'copy' });
      if (params.isEditable) items.push({ role: 'cut' }, { role: 'paste' });
      Menu.buildFromTemplate(items).popup();
    });
  }
});

// ---------------------------------------------------------------------------
// IPC for the UI
// ---------------------------------------------------------------------------
const ADBLOCK_KEYS = ['filterLists', 'customFilters', 'allowlist'];

ipcMain.handle('settings:get', () => settings.get());
ipcMain.handle('theme:set', (_e, name) => {
  if (!THEMES[name]) return false;
  settings.set({ theme: name });
  const c = THEMES[name];
  if (win && !win.isDestroyed()) {
    win.setBackgroundColor(c.bg);
    try { win.setTitleBarOverlay({ color: c.bg, symbolColor: c.symbol, height: 36 }); } catch {}
  }
  return true;
});
// "Start with Windows": Windows opens Prism when you sign in (optionally
// minimized). Only for the installed app, not a development copy.
function applyLoginItem(s = settings.get()) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!s.startWithWindows, path: process.execPath, args: s.startMinimized !== false ? ['--hidden'] : [] });
  } catch {}
}

ipcMain.handle('settings:set', async (_e, patch) => {
  const s = settings.set(patch);
  if ('startWithWindows' in patch || 'startMinimized' in patch) applyLoginItem(s);
  if ('adblockEnabled' in patch) adblock.setEnabled(s.adblockEnabled);
  if ('twitchAdScriptUrl' in patch) twitchAds.refresh(true).then((st) => send('twitch:adscript-status', st));
  if (ADBLOCK_KEYS.some((k) => k in patch)) adblock.rebuild(false).then((st) => send('adblock:status', st));
  return s;
});
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, p]) => [k, { partition: p.partition, home: p.home }])),
  twitchPreload: pathToFileURL(TWITCH_PLAYER_PRELOAD).href
}));

ipcMain.handle('adblock:lists', () => adblock.lists());
ipcMain.handle('adblock:status', () => adblock.getStatus());
ipcMain.handle('adblock:update', async () => {
  const st = await adblock.rebuild(true);
  send('adblock:status', st);
  return st;
});

ipcMain.handle('updater:check', () => updater.check());
ipcMain.handle('updater:install', () => updater.install());
ipcMain.handle('updater:state', () => updater.getState());

ipcMain.handle('open-external', (_e, url) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
});

// Who is signed in on each platform (read from that platform's own cookies).
const SIGNED_IN_COOKIE = {
  twitch: { url: 'https://www.twitch.tv', name: 'auth-token' },
  youtube: { url: 'https://www.youtube.com', name: 'LOGIN_INFO' },
  tiktok: { url: 'https://www.tiktok.com', name: 'sessionid' },
  kick: { url: 'https://kick.com', name: 'session_token' }
};

ipcMain.handle('accounts:status', async () => {
  const out = {};
  for (const [k, c] of Object.entries(SIGNED_IN_COOKIE)) {
    const ses = session.fromPartition(PLATFORMS[k].partition);
    const found = await ses.cookies.get({ url: c.url, name: c.name }).catch(() => []);
    out[k] = found.length > 0;
  }
  const login = await session.fromPartition(PLATFORMS.twitch.partition).cookies.get({ url: 'https://www.twitch.tv', name: 'login' }).catch(() => []);
  out.twitchLogin = login[0]?.value || null;
  return out;
});

ipcMain.handle('accounts:signout', async (_e, platform) => {
  const p = PLATFORMS[platform];
  if (!p) return false;
  await session.fromPartition(p.partition).clearStorageData();
  return true;
});

// Twitch chat signs in with the same account you use on twitch.tv.
ipcMain.handle('twitch:chat-auth', async () => {
  const ses = session.fromPartition(PLATFORMS.twitch.partition);
  const [token] = await ses.cookies.get({ url: 'https://www.twitch.tv', name: 'auth-token' }).catch(() => []);
  const [login] = await ses.cookies.get({ url: 'https://www.twitch.tv', name: 'login' }).catch(() => []);
  if (!token || !login) return null;
  return { token: token.value, login: decodeURIComponent(login.value) };
});

const TWITCH_WEB_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

// Channel suggestions for the "Add a stream" box.
// Asks Twitch three ways at once (exact name, search suggestions, channel
// search) and merges whatever comes back, so one failing doesn't break it.
const SEARCH_QUERIES = {
  exact: `query($login: String!) { user(login: $login) {
    login displayName profileImageURL(width: 50) stream { viewersCount game { displayName } } } }`,
  suggest: `query($q: String!, $id: ID!) { searchSuggestions(queryFragment: $q, requestID: $id, withOfflineChannelContent: true) {
    edges { node { text content { __typename ... on SearchSuggestionChannel {
      login isLive profileImageURL(width: 50) user { displayName stream { viewersCount game { displayName } } } } } } } } }`,
  search: `query($q: String!) { searchFor(userQuery: $q, platform: "web") { channels { items {
    login displayName profileImageURL(width: 50) stream { viewersCount game { displayName } } } } } }`
};

async function gql(query, variables) {
  const res = await net.fetch('https://gql.twitch.tv/gql', {
    method: 'POST',
    headers: { 'Client-Id': TWITCH_WEB_CLIENT_ID, 'Content-Type': 'text/plain' },
    body: JSON.stringify({ query, variables })
  });
  const json = await res.json();
  return json?.data || null;
}

ipcMain.handle('twitch:search', async (_e, q) => {
  q = String(q || '').trim().replace(/^@/, '');
  if (q.length < 2 || q.length > 40) return [];
  const login = q.toLowerCase().replace(/\s+/g, '');
  const id = crypto.randomUUID();
  const [exact, suggest, search] = await Promise.all([
    /^\w{2,25}$/.test(login) ? gql(SEARCH_QUERIES.exact, { login }).catch(() => null) : null,
    gql(SEARCH_QUERIES.suggest, { q, id }).catch(() => null),
    gql(SEARCH_QUERIES.search, { q }).catch(() => null)
  ]);
  const out = new Map();
  const add = (c) => {
    if (!c || !c.login || out.has(c.login.toLowerCase())) return;
    out.set(c.login.toLowerCase(), {
      login: c.login.toLowerCase(),
      name: c.name || c.login,
      avatar: c.avatar || '',
      live: !!c.live,
      viewers: c.viewers || 0,
      game: c.game || ''
    });
  };
  const fromUser = (u) => u && ({
    login: u.login, name: u.displayName, avatar: u.profileImageURL,
    live: !!u.stream, viewers: u.stream?.viewersCount, game: u.stream?.game?.displayName
  });
  add(fromUser(exact?.user));
  for (const edge of suggest?.searchSuggestions?.edges || []) {
    const c = edge?.node?.content;
    if (c?.__typename !== 'SearchSuggestionChannel') continue;
    add({ login: c.login, name: c.user?.displayName || edge.node.text, avatar: c.profileImageURL,
          live: c.isLive || !!c.user?.stream, viewers: c.user?.stream?.viewersCount, game: c.user?.stream?.game?.displayName });
  }
  for (const u of search?.searchFor?.channels?.items || []) add(fromUser(u));
  // Exact match first, then live channels by viewers, then the rest.
  return [...out.values()]
    .sort((a, b) => (b.login === login) - (a.login === login) || (b.live - a.live) || (b.viewers - a.viewers))
    .slice(0, 8);
});

// Turn a YouTube @handle or channel link into the video that's live right now.
ipcMain.handle('youtube:resolve-live', async (_e, url) => {
  if (!/^https:\/\/(www\.|m\.)?youtube\.com\//.test(url)) return null;
  const target = /\/live\/?$/.test(url) ? url : url.replace(/\/$/, '') + '/live';
  try {
    const res = await session.fromPartition(PLATFORMS.youtube.partition).fetch(target);
    const html = await res.text();
    const m = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
});

// ---------------------------------------------------------------------------
app.whenReady().then(async () => {
  applyLoginItem(); // keep Windows' list in step with the setting (and the app's current location)
  settings.load();
  // Ask Twitch for the multi-view streams now, while the window opens.
  if (settings.get().twitchPlayer !== 'embed') twitchStream.warm((settings.get().streams || []).filter((x) => x.platform === 'twitch' && !x.popped && x.player !== 'embed').map((x) => x.id));
  for (const [k, p] of Object.entries(PLATFORMS)) setupSession(session.fromPartition(p.partition), k);
  session.defaultSession.setUserAgent(CHROME_UA);

  twitchAds.init();
  createWindow();
  extras.init({ send });
  npLocations.init({ send });
  twitchPoints.init({ send });
  twitchInteract.init();
  twitchVods.init();
  youtubeLive.init();
  twitchLive.init({
    send,
    focus: () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }
  });
  updater.init(send);

  // Build the ad blocker in the background; streams start right away.
  adblock.rebuild(false).then((st) => send('adblock:status', st));
});

app.on('window-all-closed', () => app.quit());
