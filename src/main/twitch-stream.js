// Backend for Prism's lightweight Twitch player.
// Instead of loading player.twitch.tv (a whole web app per stream), Prism asks
// Twitch for the stream's playlist directly and plays it with hls.js inside
// the main window. Playlists pass through here so ads can be handled the same
// way TwitchAdSolutions does it: when Twitch stitches in an ad, switch to a
// backup playlist that has none, or drop the ad segments as a last resort.
const { ipcMain, net, session } = require('electron');
const crypto = require('crypto');

const CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const TOKEN_HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
const MAIN_PLAYER_TYPE = 'popout';
// Ad-free backups, in the order Twitch is least likely to put ads on them
// (checked Dec 2026: signed-out "site" and "popout" had no pre-rolls while
// "embed" and "autoplay" had them on about half the top channels). Backups
// are always fetched signed out: a signed-in viewer without a sub gets ads on
// every kind.
const BACKUP_PLAYER_TYPES = ['site', 'popout', 'embed', 'picture-by-picture', 'autoplay'];

const newDeviceId = () => crypto.randomBytes(16).toString('hex');
const deviceId = newDeviceId();
const channels = new Map(); // login -> { variants: Map(url -> {res, bw}), backups: Map(type -> {master, at}), inAd }

const twitchSession = () => session.fromPartition('persist:twitch');

async function authToken() {
  const [c] = await twitchSession().cookies.get({ url: 'https://www.twitch.tv', name: 'auth-token' }).catch(() => []);
  return c ? c.value : null;
}

async function accessToken(login, playerType, withAuth = true, device = deviceId) {
  const headers = { 'Client-Id': CLIENT_ID, 'X-Device-Id': device, 'Content-Type': 'text/plain' };
  const auth = withAuth ? await authToken() : null;
  if (auth) headers.Authorization = 'OAuth ' + auth; // signed in: subs and Turbo stay ad-free
  const body = {
    operationName: 'PlaybackAccessToken',
    variables: { isLive: true, login, isVod: false, vodID: '', playerType, platform: playerType === 'autoplay' ? 'android' : 'web' },
    extensions: { persistedQuery: { version: 1, sha256Hash: TOKEN_HASH } }
  };
  const res = await net.fetch('https://gql.twitch.tv/gql', { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  const json = await res.json().catch(() => null);
  const tok = json?.data?.streamPlaybackAccessToken;
  if (!tok && auth) return accessToken(login, playerType, false, device); // sign-in rejected: try without it
  if (!tok) throw new Error('Twitch did not return a stream token');
  return tok;
}

function usherUrl(login, tok) {
  const u = new URL(`https://usher.ttvnw.net/api/channel/hls/${encodeURIComponent(login)}.m3u8`);
  const p = u.searchParams;
  p.set('allow_source', 'true');
  p.set('allow_audio_only', 'true');
  p.set('fast_bread', 'true');
  p.set('player_backend', 'mediaplayer');
  p.set('playlist_include_framerate', 'true');
  p.set('reassignments_supported', 'true');
  p.set('supported_codecs', 'h264');
  p.set('cdm', 'wv');
  p.set('p', String(Math.floor(Math.random() * 1e7)));
  p.set('sig', tok.signature);
  p.set('token', tok.value);
  return u.toString();
}

// Parse a master playlist into [{ url, res, bw, name }].
function parseMaster(text) {
  const out = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
    const res = (lines[i].match(/RESOLUTION=(\d+x\d+)/) || [])[1] || '';
    const bw = Number((lines[i].match(/BANDWIDTH=(\d+)/) || [])[1] || 0);
    const url = (lines[i + 1] || '').trim();
    if (url && !url.startsWith('#')) out.push({ url, res, bw });
  }
  return out;
}

function closestVariant(variants, target) {
  if (!variants.length) return null;
  const [tw, th] = (target.res || '0x0').split('x').map(Number);
  let best = variants[0], score = Infinity;
  for (const v of variants) {
    const [w, h] = (v.res || '0x0').split('x').map(Number);
    const s = Math.abs(w * h - tw * th) + Math.abs(v.bw - target.bw) / 1000;
    if (s < score) { score = s; best = v; }
  }
  return best;
}

async function fetchText(url) {
  // A request that never finishes would freeze the stream, so give up after
  // 10 seconds and let the player ask again.
  const res = await net.fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  return { status: res.status, text: res.status === 200 ? await res.text() : '' };
}

// The ad-free backup streams' lists of qualities, kept ready so an ad break
// doesn't have to wait for them (each takes a Twitch pass plus a request).
async function backupMaster(login, state, type) {
  let b = state.backups.get(type);
  if (b && Date.now() - b.at < 4 * 60 * 1000) return b;
  if (b?.pending) return b.pending;
  const pending = (async () => {
    try {
      // Each backup is its own signed-out viewer with its own device id.
      // With several streams open, every backup asked for under one id could
      // run into Twitch's limit on passes per viewer: those tiles then found
      // no backup and had to wait out the break. A refused pass is asked for
      // once more under a new id.
      let tok;
      try { tok = await accessToken(login, type, false, newDeviceId()); }
      catch { await new Promise((r) => setTimeout(r, 250)); tok = await accessToken(login, type, false, newDeviceId()); }
      const m = await fetchText(usherUrl(login, tok));
      if (m.status !== 200) { note(state, type, 'list HTTP ' + m.status); return null; }
      const fresh = { variants: parseMaster(m.text), at: Date.now() };
      state.backups.set(type, fresh);
      return fresh;
    } catch (e) { note(state, type, /token/i.test(e.message) ? 'no pass' : 'error'); return null; } finally { if (state.backups.get(type)?.pending) state.backups.delete(type); }
  })();
  state.backups.set(type, { ...(b || {}), pending, at: b?.at || 0 });
  return pending;
}
function prewarmBackups(login, state) {
  for (const type of BACKUP_PLAYER_TYPES) backupMaster(login, state, type).catch(() => {});
}

// One backup's media playlist at the quality being played, if it has no ads.
// Like TwitchAdSolutions: if the copy we already had shows a mid-roll too, a
// new viewing session of the same kind is opened straight away and checked in
// the same go (a viewer who joins mid-break is often spared that break).
// A session's own opening ad (a pre-roll) is different: every new session
// starts with one, so opening another each time only ever found ads. That
// session is kept, and its opening ad is counted as played in the background
// (one piece per check, never shown) until it's through.
async function tryBackup(login, state, type, target) {
  for (let i = 0; i < 2; i++) {
    const before = state.backups.get(type);
    const fresh = !before || !before.variants || Date.now() - (before.at || 0) > 4 * 60 * 1000;
    const b = await backupMaster(login, state, type);
    const v = b?.variants && closestVariant(b.variants, target);
    if (!v) return null;
    const media = await fetchText(v.url);
    if (media.status !== 200) { note(state, type, 'HTTP ' + media.status); state.backups.delete(type); if (fresh) return null; continue; }
    if (!hasAds(media.text)) { note(state, type, 'clean'); return { type, text: media.text, url: v.url }; }
    if (isPreroll(media.text)) {
      note(state, type, 'opening ad');
      playThroughPreroll(state, media.text, v.url);
      return null;
    }
    note(state, type, 'mid-roll');
    // This session has the break: forget it so the next try starts a new one.
    if (state.backups.get(type) === b) state.backups.delete(type);
    if (fresh) return null; // a brand-new session already had one: try again next time
  }
  return null;
}

// Between breaks, each backup's opening ad is played through in the
// background (one backup every few seconds, at its smallest size, never
// shown), so a backup is ready the moment a break starts instead of having
// to sit out its own opening ad first.
async function warmBackupPreroll(state) {
  if (state.warming || Date.now() - (state.warmedAt || 0) < 6000) return;
  state.warming = true; state.warmedAt = Date.now();
  try {
    const types = BACKUP_PLAYER_TYPES.filter((t) => state.backups.get(t)?.variants && !state.backups.get(t).clean);
    if (!types.length) return;
    const type = types[(state.warmTurn = ((state.warmTurn || 0) + 1)) % types.length];
    const b = state.backups.get(type);
    const v = closestVariant(b.variants, { res: '0x0', bw: 0 });
    const media = v && await fetchText(v.url);
    if (!media || media.status !== 200) return;
    if (!hasAds(media.text)) b.clean = true;
    else if (isPreroll(media.text)) playThroughPreroll(state, media.text, v.url, 3);
  } catch {} finally { state.warming = false; }
}

// ---- Ad-break report ---------------------------------------------------------
// What each check during an ad break found, kept for the last few hundred
// checks so a break that goes wrong can be looked at (Settings → Copy ad-break
// report). Nothing here leaves the computer unless you copy it.
const adLog = [];
function note(state, type, what) { if (state.poll) state.poll[type] = state.poll[type] ? state.poll[type] + ' > ' + what : what; }
function logPoll(login, state, mainKind, outcome) {
  const t = new Date().toTimeString().slice(0, 8);
  const parts = Object.entries(state.poll || {}).map(([k, v]) => k + ': ' + v);
  adLog.push(`${t} ${login} [${mainKind}] -> ${outcome}${parts.length ? ' | ' + parts.join(', ') : ''}`);
  if (adLog.length > 400) adLog.splice(0, adLog.length - 400);
  state.poll = null;
}
ipcMain.handle('twitch:ad-log', () => adLog.join('\n'));
const isPreroll = (text) => /ROLL-TYPE="?PREROLL/i.test(text) || (/"preroll"/i.test(text) && !/"midroll"/i.test(text));

// The ad-free backup to play during an ad break.
//  - The backup already playing in this break is asked first, and kept while
//    it stays ad-free: every change of copy is another join in the video.
//  - Otherwise every backup is asked at once and the first ad-free one (in
//    order of preference) is taken, without waiting on a slow one for more
//    than a few seconds (the player only has a few seconds of video left).
const BACKUP_DEADLINE = 4000;
// The answer of a try, or undefined if it hasn't come by the deadline.
function byDeadline(job, deadline) {
  let timer;
  const late = new Promise((res) => { timer = setTimeout(() => res(undefined), Math.max(0, deadline - Date.now())); });
  return Promise.race([job, late]).finally(() => clearTimeout(timer));
}
async function backupMediaPlaylist(login, state, currentUrl) {
  const target = state.variants.get(currentUrl) || { res: '', bw: 0 };
  const deadline = Date.now() + BACKUP_DEADLINE;
  // The backup already in use gets a head start of 1.5 s. If it's slow or
  // has caught the ad too, the others are asked as well (it can still win
  // if it answers in time). Before, a slow one ended the search for that
  // poll, and a tile could be left with no backup at all.
  let sticky = null;
  if (state.adBackup) {
    sticky = tryBackup(login, state, state.adBackup, target).catch(() => null);
    const r = await byDeadline(sticky, Math.min(deadline, Date.now() + 1500));
    if (r) return r;
  }
  const types = BACKUP_PLAYER_TYPES.filter((t) => t !== state.adBackup);
  const results = new Array(types.length), done = new Array(types.length).fill(false);
  let stickyResult = null;
  await byDeadline(new Promise((resolve) => {
    // Settled once the backup in use, or the most preferred one that has
    // answered with nothing better still pending, is ad-free (or all are in).
    const check = () => {
      if (stickyResult) return resolve();
      for (let i = 0; i < types.length; i++) { if (!done[i]) return; if (results[i]) return resolve(); }
      if (!sticky || sticky.settled) resolve();
    };
    if (sticky) sticky.then((r) => { stickyResult = r; sticky.settled = true; check(); });
    types.forEach((type, i) => tryBackup(login, state, type, target).catch(() => null).then((r) => { results[i] = r; done[i] = true; check(); }));
  }), deadline);
  return stickyResult || results.find((r) => r) || null;
}

// ---- One smooth stream out of two ------------------------------------------
// During an ad break the player is fed a different copy of the stream (the
// ad-free backup). The shared splicer (src/shared/hls-splice.js) gives every
// segment Prism's own running number, skips video already shown, marks each
// switch, drops ad segments and lists Twitch's early ("prefetch") segments.
const { splice, markAds, levelState, parsePlaylist, hasAds, isAdInf, mapUri } = require('../shared/hls-splice');

function stateFor(login) {
  let s = channels.get(login);
  if (!s) { s = { variants: new Map(), backups: new Map(), levels: new Map(), inAd: false, recent: [], seen: new Set() }; channels.set(login, s); }
  return s;
}

// Remember the last ~2 minutes of video segments the player was given, for clips.
const KEEP_SECONDS = 130;
function rememberSegments(state, text, base) {
  const abs = (u) => { try { return new URL(u, base).href; } catch { return u; } };
  for (const sg of parsePlaylist(text, false).segs) {
    if (sg.ad) continue; // never save an ad into a clip
    const uri = abs(sg.uri);
    if (state.seen.has(uri)) continue;
    state.seen.add(uri);
    const m = mapUri(sg.map);
    state.recent.push({ uri, dur: sg.dur, at: Date.now(), map: m ? abs(m) : null });
  }
  let total = state.recent.reduce((a, x) => a + x.dur, 0);
  while (total > KEEP_SECONDS && state.recent.length) {
    const x = state.recent.shift();
    state.seen.delete(x.uri);
    total -= x.dur;
  }
}

// The streams in multi-view are asked for as soon as Prism starts, while its
// window is still opening, so they don't wait on Twitch once the player asks.
const early = new Map(); // login -> { job, at }
function fetchMaster(login) {
  return accessToken(login, MAIN_PLAYER_TYPE).then((tok) => fetchText(usherUrl(login, tok)));
}
function warm(logins) {
  for (const l of logins) {
    const login = String(l).toLowerCase();
    if (!/^\w{2,25}$/.test(login) || early.has(login)) continue;
    const job = fetchMaster(login);
    job.catch(() => {});
    early.set(login, { job, at: Date.now() });
  }
}

ipcMain.handle('twitch:stream-master', async (_e, login, opts = {}) => {
  login = String(login).toLowerCase();
  try {
    // A reconnect (the picture froze, the connection dropped, the tile came
    // back from the background) carries on in the viewing session it already
    // had. A new session starts with an ad of its own, and the ad-free
    // backups that were ready got thrown away too, so a stall of a few
    // seconds became a black tile until that ad was through.
    const had = channels.get(login);
    if (opts.reuse && had?.masterText && Date.now() - had.masterAt < 10 * 60 * 1000) {
      had.levels.clear();
      had.inAd = false;
      had.lastBackup = null;
      return { master: had.masterText };
    }
    // A playlist asked for at start-up is used once, if it's under 15 s old.
    const e = early.get(login);
    early.delete(login);
    const m = e && Date.now() - e.at < 15000 ? await e.job.catch(() => fetchMaster(login)) : await fetchMaster(login);
    if (m.status === 404 || m.status === 403) return { offline: true };
    if (m.status !== 200) return { error: 'HTTP ' + m.status };
    const state = stateFor(login);
    state.masterText = m.text;
    state.masterAt = Date.now();
    state.variants.clear();
    state.backups.clear();
    state.levels.clear();
    state.inAd = false;
    state.adBackup = null;
    state.lastBackup = null;
    for (const v of parseMaster(m.text)) state.variants.set(v.url, v);
    // Get the ad-free backups ready, so an ad break doesn't wait on them (a
    // few seconds in, so they don't hold up the streams that are starting).
    setTimeout(() => { if (channels.get(login) === state) prewarmBackups(login, state); }, 4000);
    return { master: m.text };
  } catch (e) {
    return { error: e.message };
  }
});

// Like TwitchAdSolutions: during an ad that opens a viewing session (not a
// mid-roll), one ad piece per playlist check is downloaded in the background
// and thrown away, never shown. Twitch moves a session past its opening ad as
// the ad is fetched; with nothing fetched, that session could sit in its ad
// for minutes, and the picture had nothing to show but black.
function playThroughPreroll(state, text, base, max = 1) {
  if (/"midroll"/i.test(text)) return;
  let n = 0;
  const seen = state.adFetched || (state.adFetched = new Set());
  const lines = text.split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    const l = lines[i].trim();
    if (!l.startsWith('#EXTINF') || !isAdInf(l)) continue;
    let uri = lines[i + 1].trim();
    try { uri = new URL(uri, base).href; } catch { continue; }
    if (seen.has(uri)) continue;
    seen.add(uri);
    if (seen.size > 200) seen.delete(seen.values().next().value);
    net.fetch(uri, { cache: 'no-store', signal: AbortSignal.timeout(10000) }).then((res) => res.arrayBuffer()).catch(() => {});
    if (++n >= max) break;
  }
}

ipcMain.handle('twitch:stream-playlist', async (_e, login, url, opts) => {
  const prefetch = !!opts?.prefetch;
  login = String(login).toLowerCase();
  if (!/^https:\/\/[\w.-]+\.(ttvnw\.net|twitch\.tv|cloudfront\.net|live-video\.net)\//.test(url)) return { error: 'blocked url' };
  const state = stateFor(login);
  try {
    const r = await fetchText(url);
    if (r.status !== 200) return { status: r.status };
    const lvl = levelState(state, url);
    if (!hasAds(r.text)) {
      const adEnded = state.inAd;
      if (adEnded) { adLog.push(`${new Date().toTimeString().slice(0, 8)} ${login} break over`); if (adLog.length > 400) adLog.shift(); }
      state.inAd = false;
      state.adBackup = null;
      state.lastBackup = null;
      rememberSegments(state, r.text, url);
      // Keep the backups fresh for the next ad break.
      if (BACKUP_PLAYER_TYPES.some((t) => Date.now() - (state.backups.get(t)?.at || 0) > 4 * 60 * 1000)) prewarmBackups(login, state);
      else warmBackupPreroll(state);
      const text = splice(lvl, r.text, 'main', prefetch);
      if (!text) return { wait: true };
      return adEnded ? { text, adEnded: true } : { text };
    }
    state.inAd = true;
    state.poll = {};
    const mainKind = isPreroll(r.text) ? 'opening ad' : 'mid-roll';
    playThroughPreroll(state, r.text, url);
    const backup = await backupMediaPlaylist(login, state, url);
    // An early segment from the main copy may have been the first ad. Only
    // that is checked here: the main copy's own video must not be mixed in
    // while the backup plays (each switch between copies is a join where the
    // player can stall, and doing it every few seconds froze the picture).
    markAds(lvl, r.text);
    if (backup) {
      state.adBackup = backup.type;
      state.lastBackup = { text: backup.text, type: backup.type, at: Date.now() };
      rememberSegments(state, backup.text, backup.url);
      const flush = lvl.flush.splice(0);
      logPoll(login, state, mainKind, 'backup ' + backup.type);
      return { text: splice(lvl, backup.text, 'backup:' + backup.type, prefetch), ad: 'swapped', flush };
    }
    // The backup in use didn't answer this time: hand the player the same
    // list again (it simply asks again) rather than switching copies.
    const last = state.lastBackup;
    if (last && Date.now() - last.at < 12000) {
      const flush = lvl.flush.splice(0);
      logPoll(login, state, mainKind, 'same backup again (' + last.type + ' slow)');
      return { text: splice(lvl, last.text, 'backup:' + last.type, false), ad: 'swapped', flush };
    }
    // No backup without ads: drop the ad segments (the picture waits). If
    // nothing but ads has come yet (a pre-roll), the player is told to wait
    // and ask again rather than being handed the ad.
    const text = splice(lvl, r.text, 'main');
    const flush = lvl.flush.splice(0);
    logPoll(login, state, mainKind, text ? 'ads cut, picture waits' : 'nothing but ads yet, black');
    return text ? { text, ad: 'stripped', flush } : { wait: true, ad: 'stripped' };
  } catch (e) {
    return { error: e.message };
  }
});

// Save the last N seconds of a stream as a video file (MPEG-TS, plays in
// Windows Media Player, VLC and most editors).
ipcMain.handle('twitch:clip', async (_e, login, seconds) => {
  const { app } = require('electron');
  const fs = require('fs');
  const path = require('path');
  login = String(login).toLowerCase();
  const state = channels.get(login);
  if (!state || !state.recent.length) return { error: "Nothing to clip yet. Let the stream play for a bit first." };
  const want = Math.max(10, Math.min(120, Number(seconds) || 60));
  const picked = [];
  let total = 0;
  for (let i = state.recent.length - 1; i >= 0 && total < want; i--) { picked.unshift(state.recent[i]); total += state.recent[i].dur; }
  const dir = clipDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  // Newer Twitch streams are fragmented MP4 (an "init" piece, then the
  // video); those are saved as .mp4, the older kind as .ts. Either plays in
  // Windows' Media Player, VLC and most editors.
  const mp4 = picked.some((sg) => sg.map);
  if (mp4) {
    // Only the newest stretch that shares one init piece (a quality change
    // in the middle would otherwise break the file).
    const m = picked[picked.length - 1].map;
    let i = picked.length;
    while (i > 0 && picked[i - 1].map === m) i--;
    picked.splice(0, i);
  }
  const file = path.join(dir, `${login} ${stamp}.${mp4 ? 'mp4' : 'ts'}`);
  const out = fs.createWriteStream(file);
  let saved = 0;
  let lastMap = null;
  try {
    for (const seg of picked) {
      if (mp4 && !seg.map) continue;
      if (seg.map && seg.map !== lastMap) {
        if (lastMap) break;
        const init = await net.fetch(seg.map);
        if (!init.ok) continue;
        out.write(Buffer.from(await init.arrayBuffer()));
        lastMap = seg.map;
      }
      const res = await net.fetch(seg.uri);
      if (!res.ok) continue; // a segment that's no longer available is skipped
      out.write(Buffer.from(await res.arrayBuffer()));
      saved += seg.dur;
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  if (!saved) { try { fs.unlinkSync(file); } catch {} return { error: "Twitch didn't hand back the video for that clip." }; }
  return { file, seconds: Math.round(saved) };
});
ipcMain.handle('clip:show', (_e, file) => require('electron').shell.showItemInFolder(file));
// Where clips go: the folder picked in Settings, or Videos → Prism Clips.
// (On many PCs Windows keeps Videos in OneDrive, so clips would sync there.)
function clipDir() {
  const { app } = require('electron');
  const picked = require('./settings').get().clipFolder;
  if (picked) {
    try { require('fs').mkdirSync(picked, { recursive: true }); return picked; } catch {}
  }
  return require('path').join(app.getPath('videos'), 'Prism Clips');
}
ipcMain.handle('clip:folder', () => {
  const { shell } = require('electron');
  const dir = clipDir();
  require('fs').mkdirSync(dir, { recursive: true });
  return shell.openPath(dir);
});
ipcMain.handle('clip:where', () => clipDir());
ipcMain.handle('clip:choose-folder', async (e) => {
  const { dialog, BrowserWindow } = require('electron');
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Save Prism clips in…', defaultPath: clipDir(), properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return null;
  require('./settings').set({ clipFolder: r.filePaths[0] });
  return r.filePaths[0];
});

ipcMain.on('twitch:stream-forget', (_e, login) => channels.delete(String(login).toLowerCase()));

module.exports = { parseMaster, warm };
