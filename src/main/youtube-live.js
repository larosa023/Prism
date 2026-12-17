// YouTube live streams in Prism's lightweight player.
//
// A YouTube tile used to load YouTube's embedded player: a whole web page,
// with its own browser process and several MB of player code, for each tile.
// For a live stream, YouTube's watch page also lists a plain HLS address for
// the video (the same kind of stream Twitch and Kick send), so Prism can play
// it in its own <video> + hls.js, in the main window, like Twitch and Kick.
//
// The watch page is read with your YouTube session (so members-only streams
// you can watch still work). Anything that isn't live right now (a past video,
// a premiere that hasn't started, a stream that ended), or a page YouTube
// won't serve, goes back to YouTube's own player.
const { ipcMain, session } = require('electron');

const ID = /^[\w-]{11}$/;

// The JSON object that starts at `start` (a '{'), read with strings in mind,
// so a "}" inside a title doesn't end it early.
function readObject(text, start) {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function playerResponse(html) {
  const m = /ytInitialPlayerResponse\s*=\s*\{/.exec(html);
  if (!m) return null;
  const json = readObject(html, m.index + m[0].length - 1);
  if (!json) return null;
  try { return JSON.parse(json); } catch { return null; }
}

// What the watch page says about the video: { url } for a live stream Prism
// can play, otherwise { notLive, why }.
function liveFromHtml(html) {
  const pr = playerResponse(html);
  if (!pr) return { notLive: true, why: 'no player data' };
  const status = pr.playabilityStatus?.status;
  if (status && status !== 'OK') return { notLive: true, why: status.toLowerCase() };
  const live = !!pr.videoDetails?.isLive;
  const url = pr.streamingData?.hlsManifestUrl;
  if (!live) return { notLive: true, why: 'not live' };
  if (!url) return { notLive: true, why: 'no live stream address' };
  let host = '';
  try { host = new URL(url).hostname; } catch {}
  if (!/(^|\.)googlevideo\.com$/.test(host)) return { notLive: true, why: 'unexpected stream address' };
  return { url, latency: pr.videoDetails?.latencyClass || '' };
}

async function live(id) {
  if (!ID.test(String(id || ''))) return { notLive: true, why: 'not a video id' };
  try {
    const ses = session.fromPartition('persist:youtube');
    const res = await ses.fetch(`https://www.youtube.com/watch?v=${id}&hl=en`, {
      headers: { 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return { error: 'YouTube answered ' + res.status };
    return liveFromHtml(await res.text());
  } catch (e) {
    return { error: String(e?.message || e) };
  }
}

// The video comes from googlevideo.com. Prism's window isn't a youtube.com
// page, so the browser would refuse to hand the player those responses
// (YouTube only allows its own pages). Allow it, for Prism's own windows
// only (the default session; YouTube's own pages use their own session).
function allowGooglevideo(ses) {
  ses.webRequest.onHeadersReceived({ urls: ['https://*.googlevideo.com/*'] }, (d, cb) => {
    const headers = {};
    for (const [k, v] of Object.entries(d.responseHeaders || {})) {
      if (/^access-control-allow-(origin|credentials)$/i.test(k)) continue;
      headers[k] = v;
    }
    headers['Access-Control-Allow-Origin'] = ['*'];
    cb({ responseHeaders: headers });
  });
}

function init() {
  ipcMain.handle('youtube:live', (_e, id) => live(id));
  allowGooglevideo(session.defaultSession);
}

module.exports = { init, liveFromHtml, readObject };
