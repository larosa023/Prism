// Prism bench: run.js starts Electron on a small launcher folder whose
// boot.js loads this file, then Prism's own main.js (BENCH_APP). It
//  - gives Prism a fresh settings folder with four Twitch streams in
//    multi-view,
//  - sends every address to the stand-in Twitch (bench/server.js, started by
//    run.js), so no real site is ever reached,
//  - measures how long the tiles take to play, then memory and CPU.
// Results are printed as one line: BENCH {json}.
// Extra looks, by environment variable: BENCH_PROFILE=1 (where the window's
// JavaScript spends its time), BENCH_TRACE=1 (the first tile's start, every
// 25 ms), BENCH_RATE=1 (its playback speed for 30 s), BENCH_SETTINGS='{json}'.
const { app, session, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const T0 = Number(process.env.BENCH_T0) || Date.now();
const CHANNELS = (process.env.BENCH_CHANNELS || 'aurora,fractal,petri,lattice').split(',');
const W = Number(process.env.BENCH_W) || 2560, H = Number(process.env.BENCH_H) || 1400;
const MODE = process.env.BENCH_MODE || 'measure'; // 'measure' | 'show' (stays open, for recording)

// ---- Settings: a fresh profile with the four streams -----------------------
const dataDir = process.env.BENCH_DATA;
app.setPath('userData', dataDir);
fs.mkdirSync(dataDir, { recursive: true });
const version = require(path.join(process.env.BENCH_APP, 'package.json')).version;
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({
  streams: CHANNELS.map((id, i) => ({ platform: 'twitch', id, label: (process.env.BENCH_LABELS || '').split(',')[i] || id })),
  lastView: 'multiview',
  layout: process.env.BENCH_LAYOUT || 'grid',
  chatVisible: true, // as by default (the chat panel opens with the first stream anyway)
  bounds: { width: W, height: H, x: 0, y: 0 },
  maximized: false,
  lastSeenVersion: version,
  autoUpdate: false,
  liveAlerts: false,
  ...(process.env.BENCH_SETTINGS ? JSON.parse(process.env.BENCH_SETTINGS) : {})
}, null, 2));

// ---- Every address goes to the stand-in Twitch (bench/server.js) ----------
app.commandLine.appendSwitch('host-resolver-rules', `MAP * 127.0.0.1:${process.env.BENCH_PORT}`);
app.commandLine.appendSwitch('no-proxy-server');
const stats = () => require('electron').net.fetch('https://bench.stats/').then((r) => r.json()).catch(() => ({}));

app.whenReady().then(() => {
  const sessions = [session.defaultSession, ...['twitch', 'youtube', 'tiktok', 'kick'].map((p) => session.fromPartition('persist:' + p))];
  // The stand-in server's certificate is its own.
  for (const s of sessions) s.setCertificateVerifyProc((_req, cb) => cb(0));
  if (MODE === 'show') show().catch((e) => { console.log('NOTE show failed ' + e); app.exit(1); });
  if (MODE === 'measure') measure().catch((e) => { console.log('BENCH ' + JSON.stringify({ error: String(e && e.stack || e) })); app.exit(1); });
});

// ---- Measuring -------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function measure() {
  let win;
  while (!(win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html')))) await sleep(20);
  const shownAt = await new Promise((r) => (win.isVisible() ? r(Date.now()) : win.once('show', () => r(Date.now()))));
  const probe = `(() => { const v = [...document.querySelectorAll('#tiles video, video')]; return v.map((x) => x.currentTime > 0.3 && !x.paused && x.readyState >= 3); })()`;
  let first = 0, all = 0;
  // Counts each time a tile's picture has to wait for video (a stall).
  const countStalls = `(() => { for (const v of document.querySelectorAll('video')) if (!v.__stallWatch) { v.__stallWatch = 1; v.addEventListener('waiting', () => { window.__stalls = (window.__stalls || 0) + 1; }); } return window.__stalls || 0; })()`;
  const trace = [];
  const tprobe = `(() => { const v = document.querySelector('video'); if (!v) return null; const b = v.buffered; return [v.currentTime.toFixed(2), b.length ? b.start(0).toFixed(2) + '-' + b.end(b.length - 1).toFixed(2) : '', v.readyState, v.paused]; })()`;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const r = await win.webContents.executeJavaScript(probe).catch(() => []);
    win.webContents.executeJavaScript(countStalls).catch(() => {});
    const n = r.filter(Boolean).length;
    if (process.env.BENCH_TRACE) trace.push([((Date.now() - T0) / 1000).toFixed(2), await win.webContents.executeJavaScript(tprobe).catch(() => null)]);
    if (n && !first) first = Date.now();
    if (n >= CHANNELS.length && !all) all = Date.now();
    if (all && (!process.env.BENCH_TRACE || Date.now() - all > 4000)) break;
    await sleep(25);
  }
  const timeline = await win.webContents.executeJavaScript(`(() => {
    const o = performance.timeOrigin;
    const r = performance.getEntriesByType('resource').filter((e) => /ttvnw|hls/.test(e.name)).slice(0, 14)
      .map((e) => [e.name.replace(/^.*\\//, '').slice(0, 40), Math.round(o + e.startTime), Math.round(o + e.responseStart), Math.round(o + e.responseEnd)]);
    const nav = performance.getEntriesByType('navigation')[0];
    return { origin: Math.round(o), dcl: Math.round(o + nav.domContentLoadedEventEnd), r };
  })()`).catch((e) => String(e));
  if (timeline.r) { const rel = (t) => +((t - T0) / 1000).toFixed(3); timeline.origin = rel(timeline.origin); timeline.dcl = rel(timeline.dcl); timeline.r = timeline.r.map(([n, a, b, c]) => [n, rel(a), rel(b), rel(c)]); }
  const res = { trace: process.env.BENCH_TRACE ? trace.filter((x, i) => i % 4 === 0) : undefined, timeline, version, window: `${W}x${H}`, shown: (shownAt - T0) / 1000, firstTile: first ? (first - T0) / 1000 : null, allTiles: all ? (all - T0) / 1000 : null };

  async function sample(label, settleMs, ms) {
    await sleep(settleMs);
    app.getAppMetrics(); // starts the CPU counters
    const mem = [], cpu = [], perProc = {}, perMem = {};
    const before = await stats();
    const stalls0 = await win.webContents.executeJavaScript(countStalls).catch(() => 0);
    const vf0 = await win.webContents.executeJavaScript(`[...document.querySelectorAll('video')].map((v) => { const q = v.getVideoPlaybackQuality(); return [q.totalVideoFrames, q.droppedVideoFrames]; })`).catch(() => []);
    const end = Date.now() + ms;
    while (Date.now() < end) {
      await sleep(2000);
      const m = app.getAppMetrics();
      mem.push(m.reduce((a, p) => a + p.memory.workingSetSize, 0) / 1024);
      cpu.push(m.reduce((a, p) => a + p.cpu.percentCPUUsage, 0));
      for (const p of m) { const k = p.type + (p.name ? ':' + p.name : ''); (perProc[k] ||= []).push(p.cpu.percentCPUUsage); (perMem[k] ||= []).push(p.memory.workingSetSize / 1024); }
    }
    const vf1 = await win.webContents.executeJavaScript(`[...document.querySelectorAll('video')].map((v) => { const q = v.getVideoPlaybackQuality(); return [q.totalVideoFrames, q.droppedVideoFrames]; })`).catch(() => []);
    const playing = await win.webContents.executeJavaScript(probe).catch(() => []);
    const after = await stats();
    const stalls = (await win.webContents.executeJavaScript(countStalls).catch(() => 0)) - stalls0;
    const procs = app.getAppMetrics().map((p) => `${p.type}${p.name ? ':' + p.name : ''}=${Math.round(p.memory.workingSetSize / 1024)}`);
    const frames = vf1.map((f, i) => (vf0[i] ? f[0] - vf0[i][0] : 0));
    const dropped = vf1.map((f, i) => (vf0[i] ? f[1] - vf0[i][1] : 0));
    res[label] = {
      stalls,
      startupStalls: stalls0,
      memMB: Math.round(mem.reduce((a, b) => a + b, 0) / mem.length),
      memPeakMB: Math.round(Math.max(...mem)),
      cpuPct: Math.round(cpu.reduce((a, b) => a + b, 0) / cpu.length),
      playing: playing.filter(Boolean).length,
      framesPerSec: frames.map((f) => Math.round(f / (ms / 1000))),
      dropped,
      segmentMB: +(((after.segmentBytes || 0) - (before.segmentBytes || 0)) / 1048576).toFixed(1),
      playlists: (after.playlists || 0) - (before.playlists || 0),
      procs,
      memByProc: Object.fromEntries(Object.entries(perMem).map(([k, v]) => [k, Math.round(v.reduce((a, b) => a + b, 0) / v.length)])),
      memSeries: mem.map(Math.round),
      cpuByProc: Object.fromEntries(Object.entries(perProc).map(([k, v]) => [k, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)]))
    };
  }
  if (process.env.BENCH_PROFILE) {
    // Where the window's JavaScript spends its time, 15 s of playing.
    await sleep(8000);
    const d = win.webContents.debugger;
    d.attach('1.3');
    await d.sendCommand('Profiler.enable');
    await d.sendCommand('Profiler.setSamplingInterval', { interval: 200 });
    await d.sendCommand('Profiler.start');
    await sleep(15000);
    const { profile } = await d.sendCommand('Profiler.stop');
    d.detach();
    const dt = {};
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    for (let i = 0; i < profile.samples.length; i++) {
      const n = byId.get(profile.samples[i]);
      const k = n.callFrame.functionName + ' ' + n.callFrame.url.split('/').slice(-1)[0] + ':' + n.callFrame.lineNumber;
      dt[k] = (dt[k] || 0) + (profile.timeDeltas[i] || 0);
    }
    const total = profile.endTime - profile.startTime;
    res.profile = Object.entries(dt).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${(v / total * 100).toFixed(1)}% ${k}`);
  }
  if (process.env.BENCH_RATE) {
    // Playback speed of the first tile and how much video it has ahead, for 30 s.
    res.rate = [];
    for (let i = 0; i < 30; i++) {
      res.rate.push(await win.webContents.executeJavaScript(`(() => { const v = document.querySelector('video'); const b = v.buffered; return [((Date.now() - ${T0}) / 1000).toFixed(0), v.playbackRate.toFixed(2), b.length ? (b.end(b.length - 1) - v.currentTime).toFixed(2) : 0]; })()`).catch(() => null));
      await sleep(1000);
    }
  }
  // BENCH_BUSY=ms: keeps the window's thread busy that long every 100 ms
  // (like a fast chat with lots of emotes), to see whether video keeps up.
  if (process.env.BENCH_BUSY) await win.webContents.executeJavaScript(`setInterval(() => { const t = performance.now(); while (performance.now() - t < ${Number(process.env.BENCH_BUSY)}); }, 100); 1`).catch(() => {});
  await sample('muted', 15000, 20000);
  res.heaps = {
    renderJSMB: Math.round((await win.webContents.executeJavaScript('performance.memory.usedJSHeapSize').catch(() => 0)) / 1048576),
    mainJSMB: Math.round(process.memoryUsage().heapUsed / 1048576),
    mainModules: Object.keys(require.cache).length,
    animations: await win.webContents.executeJavaScript(`document.getAnimations().map((a) => (a.animationName || a.constructor.name) + ':' + (a.effect?.target?.className || ''))`).catch((e) => String(e)),
    videos: await win.webContents.executeJavaScript(`[...document.querySelectorAll('video')].map((v) => v.videoWidth + 'x' + v.videoHeight + ' in ' + v.clientWidth + 'x' + v.clientHeight + (v.muted ? ' muted' : ''))`).catch((e) => String(e))
  };
  // Sound on the first stream (hotkey 1), like listening to one.
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: '1' });
  win.webContents.sendInputEvent({ type: 'char', keyCode: '1' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: '1' });
  await sample('oneWithSound', 8000, 20000);
  res.unmuted = await win.webContents.executeJavaScript(`[...document.querySelectorAll('video')].filter((v) => !v.muted).length`).catch(() => -1);
  console.log('BENCH ' + JSON.stringify(res));
  app.exit(0);
}

// ---- Preview clip (bench/preview.js records the screen meanwhile) ----------
async function show() {
  let win;
  while (!(win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html')))) await sleep(20);
  const probe = `[...document.querySelectorAll('video')].filter((x) => x.currentTime > 0.5 && !x.paused).length`;
  while ((await win.webContents.executeJavaScript(probe).catch(() => 0)) < CHANNELS.length) await sleep(100);
  await sleep(1500);
  const centers = () => win.webContents.executeJavaScript(`[...document.querySelectorAll('.tile')].map((t) => { const r = t.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })`);
  const move = async (x, y, steps = 12) => {
    const from = move.at || [x - 200, y + 120];
    for (let i = 1; i <= steps; i++) {
      win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(from[0] + (x - from[0]) * i / steps), y: Math.round(from[1] + (y - from[1]) * i / steps) });
      await sleep(25);
    }
    move.at = [x, y];
  };
  const key = (k) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); win.webContents.sendInputEvent({ type: 'char', keyCode: k }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); };
  console.log('NOTE playing');
  await sleep(1500);
  let c = await centers();
  await move(c[0][0], c[0][1]);
  await sleep(1500);
  key('1');                       // sound on the first stream
  await sleep(2000);
  await move(c[1][0], c[1][1]);
  await sleep(700);
  key('f');                       // focus on the second stream
  await sleep(3200);
  c = await centers();
  await move(c[0][0] + 120, c[0][1] + 60);
  await sleep(600);
  key('g');                       // back to the grid
  await sleep(2600);
  console.log('NOTE done');
  await sleep(500);
  app.exit(0);
}
