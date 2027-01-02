// Ad-break tests for the lightweight Twitch player's backend
// (src/main/twitch-stream.js), run with `npm test` (plain Node, no Electron).
//
// A stand-in Twitch hands out stream passes, quality lists and live
// playlists. Each viewing session (one pass) can be given an ad break, so the
// cases below replay the ad breaks that went wrong in 0.19 to 0.20.4:
//   - a break on the main copy is swapped for an ad-free backup at once,
//   - a mid-roll on every open session: a new backup session is opened in the
//     same check (0.19.3),
//   - a slow backup doesn't leave the tile without one (0.20.2),
//   - Twitch's announced break span outlasting the ads doesn't cut live video
//     (0.20.3),
//   - new backup sessions that open with their own ad are kept and played
//     through, so a backup is found (0.20.5),
//   - with ads on every copy, ads are cut and nothing else is reloaded.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const path = require('path');

// ---- Stand-in Electron --------------------------------------------------------
const handlers = new Map();
let server = null; // set per test
const electron = {
  ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), on: (ch, fn) => handlers.set(ch, fn) },
  session: { fromPartition: () => ({ cookies: { get: async () => [] } }) },
  net: { fetch: (url, opts) => server.fetch(String(url), opts || {}) },
  app: { getPath: () => '/tmp' },
  shell: {}, dialog: {}, BrowserWindow: {}
};
const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electron;
  if (request === './settings' && /twitch-stream/.test(parent?.filename || '')) return { get: () => ({}) };
  return realLoad.call(this, request, parent, isMain);
};
require(path.join(__dirname, '..', 'src', 'main', 'twitch-stream.js'));
const call = (ch, ...args) => handlers.get(ch)({}, ...args);

// ---- Stand-in Twitch ----------------------------------------------------------
// The live edge moves one 2 s segment per poll (the test clock), not by real
// time. A session's ad break: { from, to } in segment numbers, kind
// 'midroll' or 'preroll'. A preroll lasts until `need` of its ad segments have
// been fetched (Twitch moves a session past its opening ad as it's fetched).
const PDT0 = Date.UTC(2026, 11, 28, 20, 0, 0);
const json = (o) => ({ status: 200, json: async () => o, text: async () => JSON.stringify(o) });
const txt = (s, status = 200) => ({ status, ok: status === 200, text: async () => s, arrayBuffer: async () => new ArrayBuffer(8) });
function makeServer(opts) {
  const s = {
    seq: 100, sessions: new Map(), n: 0, tokens: 0, segFetches: 0, delays: opts.delays || {},
    newSession(login, type) {
      const id = 's' + (++s.n);
      const sess = { id, login, type, born: s.seq, fetchedAds: new Set() };
      opts.onSession?.(sess, s);
      s.sessions.set(id, sess);
      return sess;
    },
    async fetch(url, o) {
      if (url === 'https://gql.twitch.tv/gql') {
        const body = JSON.parse(o.body);
        s.tokens++;
        const sess = s.newSession(body.variables.login, body.variables.playerType);
        return json({ data: { streamPlaybackAccessToken: { value: sess.id, signature: 'x' } } });
      }
      let m = /usher\.ttvnw\.net\/api\/channel\/hls\/(\w+)\.m3u8\?.*token=(\w+)/.exec(url);
      if (m) {
        const id = m[2];
        return txt(['#EXTM3U',
          '#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080,FRAME-RATE=60', `https://weaver.ttvnw.net/v1/playlist/${id}_1080.m3u8`,
          '#EXT-X-STREAM-INF:BANDWIDTH=1400000,RESOLUTION=852x480,FRAME-RATE=30', `https://weaver.ttvnw.net/v1/playlist/${id}_480.m3u8`].join('\n'));
      }
      m = /weaver\.ttvnw\.net\/v1\/playlist\/(\w+)_(\d+)\.m3u8/.exec(url);
      if (m) {
        const sess = s.sessions.get(m[1]);
        const d = s.delays[sess.type];
        if (d) await new Promise((r) => setTimeout(r, d));
        return txt(s.media(sess, m[2]));
      }
      m = /edge\.ttvnw\.net\/(\w+)\/ad(\d+)\.ts/.exec(url);
      if (m) { const sess = s.sessions.get(m[1]); sess?.fetchedAds.add(Number(m[2])); return txt('ad'); }
      s.segFetches++;
      return txt('seg');
    },
    adAt(sess, n) {
      const b = sess.ad;
      if (!b) return false;
      if (b.kind === 'preroll') return b.need ? sess.fetchedAds.size < b.need : n < b.to;
      return n >= b.from && n < b.to;
    },
    media(sess, q) {
      const out = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6', `#EXT-X-MEDIA-SEQUENCE:${s.seq - 5}`];
      if (sess.ad || opts.announce) {
        const b = sess.ad || opts.announce;
        const roll = b.kind === 'preroll' ? 'PREROLL' : 'MIDROLL';
        out.push(`#EXT-X-DATERANGE:ID="stitched-ad-${sess.id}",CLASS="twitch-stitched-ad",START-DATE="${new Date(PDT0 + (b.from ?? sess.born) * 2000).toISOString()}",DURATION=${b.span || 30},X-TV-TWITCH-AD-ROLL-TYPE="${roll}"`);
      }
      let adN = 0;
      for (let n = s.seq - 5; n <= s.seq; n++) {
        out.push(`#EXT-X-PROGRAM-DATE-TIME:${new Date(PDT0 + n * 2000).toISOString()}`);
        if (s.adAt(sess, n)) {
          const k = sess.ad.kind === 'preroll' ? adN++ : n;
          out.push('#EXTINF:2.000,Amazon|123', `https://edge.ttvnw.net/${sess.id}/ad${k}.ts`);
        } else out.push('#EXTINF:2.000,live', `https://edge.ttvnw.net/${q}/${n}.ts`);
      }
      out.push(`#EXT-X-TWITCH-PREFETCH:https://edge.ttvnw.net/${q}/${s.seq + 1}.ts`);
      return out.join('\n') + '\n';
    }
  };
  return s;
}

// Plays `polls` playlist checks of one stream, one segment apart, and says
// what the player got each time: M main, B backup, S ads cut (stripped),
// W waiting (nothing but ads yet). Also returns the segments the player saw.
async function play(login, polls, between) {
  const r = await call('twitch:stream-master', login);
  assert.ok(r.master, 'quality list: ' + JSON.stringify(r));
  const url = /\n(https:[^\n]+_1080\.m3u8)/.exec(r.master)[1];
  let trace = '', adSeen = false;
  for (let i = 0; i < polls; i++) {
    await between?.(i);
    const p = await call('twitch:stream-playlist', login, url, { prefetch: true });
    if (p.wait) trace += 'W';
    else if (p.ad === 'swapped') trace += 'B';
    else if (p.ad === 'stripped') trace += 'S';
    else if (p.text) trace += 'M';
    else trace += '?';
    if (p.text && /ad\d+\.ts/.test(p.text)) adSeen = true;
    server.seq++;
  }
  call('twitch:stream-forget', login);
  return { trace, adSeen };
}

const withServer = (opts) => { server = makeServer(opts); return server; };
// The main copy (player type "popout", signed in) gets a mid-roll on polls 3-12.
const mainBreak = (sess, s) => { if (sess.type === 'popout' && sess.born < 101) sess.ad = { kind: 'midroll', from: s.seq + 3, to: s.seq + 13 }; };

test('no ads: plays the main copy, never a backup', async () => {
  withServer({});
  const { trace, adSeen } = await play('normal', 8);
  assert.equal(trace, 'MMMMMMMM');
  assert.equal(adSeen, false);
});

test('mid-roll on the main copy: ad-free backup from the first check, main again after', async () => {
  withServer({ onSession: mainBreak });
  const { trace, adSeen } = await play('midroll', 22, () => new Promise((r) => setTimeout(r, 4500 / 22)));
  assert.match(trace, /^MMMB{15}M+$/);
  assert.equal(adSeen, false);
});

test('mid-roll lands on every open session: a new backup session is opened in the same check', async () => {
  // Sessions that exist when the break starts all get it; new ones are spared.
  withServer({ onSession: (sess, s) => { if (s.seq < 103) sess.ad = { kind: 'midroll', from: 103, to: 113 }; } });
  const { trace, adSeen } = await play('everyone', 22, async (i) => { if (i === 0) await new Promise((r) => setTimeout(r, 4300)); });
  assert.match(trace, /^MMMB{15}M+$/, trace);
  assert.equal(adSeen, false);
});

test('slow backup in use: another backup takes over, never a stripped break', async () => {
  const s = withServer({ onSession: mainBreak });
  const { trace } = await play('stickyslow', 22, async (i) => {
    if (i === 0) await new Promise((r) => setTimeout(r, 4300));
    if (i === 5) s.delays.site = 2500; // the preferred backup ("site") turns slow mid-break
  });
  assert.match(trace, /^MMMB{15}M+$/, trace);
});

test("Twitch's announced break span outlasting the ads: live video keeps playing (0.20.3)", async () => {
  // Every copy carries a 120 s announcement, but its segments are all live.
  withServer({ announce: { kind: 'midroll', from: 100, span: 120 } });
  const { trace, adSeen } = await play('plannedlong', 10);
  assert.equal(trace, 'MMMMMMMMMM');
  assert.equal(adSeen, false);
});

test('backups open with their own ad: kept and played through, so a backup is found (0.20.5)', async () => {
  // Old sessions all get the mid-roll; every new session opens with a
  // pre-roll that ends once 3 of its ad segments have been fetched.
  withServer({ onSession: (sess, s) => {
    if (s.seq < 103) sess.ad = { kind: 'midroll', from: 103, to: 120 };
    else sess.ad = { kind: 'preroll', need: 3 };
  } });
  const { trace, adSeen } = await play('prerolls', 20, async (i) => { if (i === 0) await new Promise((r) => setTimeout(r, 4300)); });
  const firstB = trace.indexOf('B');
  assert.ok(firstB >= 0 && firstB <= 3 + 4, 'backup within a few checks of the break: ' + trace);
  assert.equal(adSeen, false);
});

test('ads on every copy: ads are cut out, never shown', async () => {
  withServer({ onSession: (sess) => { sess.ad = { kind: 'midroll', from: 103, to: 110 }; } });
  const { trace, adSeen } = await play('allads', 18, async (i) => { if (i === 0) await new Promise((r) => setTimeout(r, 4300)); });
  assert.match(trace, /^MMMS+M+$/, trace);
  assert.equal(adSeen, false);
});

test('ad-break report records each check of a break', async () => {
  const log = await call('twitch:ad-log');
  assert.match(log, /midroll \[mid-roll\] -> backup /);
  assert.match(log, /allads \[mid-roll\] -> ads cut/);
});

test('a reconnect keeps the viewing session, so it opens with no ad of its own (0.20.8)', async () => {
  // Every new main session (player type "popout") opens with an ad.
  withServer({ onSession: (sess, s) => { if (sess.type === 'popout') sess.ad = { kind: 'preroll', need: 3 }; } });
  const first = await call('twitch:stream-master', 'again');
  const sessions = server.n;
  const again = await call('twitch:stream-master', 'again', { reuse: true });
  assert.equal(again.master, first.master, 'same quality list, same session');
  assert.equal(server.n, sessions, 'no new session opened');
  const fresh = await call('twitch:stream-master', 'again');
  assert.notEqual(fresh.master, first.master, 'a plain start still opens a new session');
  call('twitch:stream-forget', 'again');
});
