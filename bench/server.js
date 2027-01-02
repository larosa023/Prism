// Stand-in Twitch for the Prism bench: an HTTPS server on this computer that
// answers Twitch's stream passes (gql.twitch.tv), quality lists
// (usher.ttvnw.net), live playlists and video segments from the stand-in
// video in bench/media (bench/make-video.sh). Prism is pointed here by
// bench/hook.js (every address resolves to this server), so no real site is
// reached and nothing real is streamed. Anything else gets "not found".
const https = require('https');
const fs = require('fs');
const path = require('path');

const SEG = 2;
const WINDOW = 6;
const QUALITIES = [
  { q: '1080p60', res: '1920x1080', bw: 6400000, fr: 60, name: '1080p60 (source)' },
  { q: '720p60', res: '1280x720', bw: 3300000, fr: 60, name: '720p60' },
  { q: '480p30', res: '852x480', bw: 1600000, fr: 30, name: '480p' }
];
const EDGE = 'https://video-edge-bench.abc.ttvnw.net/v1/segment';
const WEAVER = 'https://video-weaver.bench.hls.ttvnw.net/v1/playlist';

function start({ media, channels, key, cert, port = 0, chat = false }) {
  const segCount = {};
  for (const ch of channels) {
    const list = fs.readFileSync(path.join(media, ch, '480p30', 'index.m3u8'), 'utf8');
    segCount[ch] = (list.match(/#EXTINF:2\.0/g) || []).length; // whole 2 s pieces only
  }
  // The live edge: segment n is ready at clock0 + (n + 1) * SEG. Starts 14 s
  // in, so a few segments are already there. The stand-in video is 150 s
  // long, so a bench run never reaches its end.
  const clock0 = Date.now() - 14000;
  const PDT0 = Date.UTC(2026, 11, 30, 12, 0, 0);
  const liveSeq = () => Math.floor((Date.now() - clock0) / 1000 / SEG) - 1;
  const stats = { segments: 0, segmentBytes: 0, playlists: 0, tokens: 0 };

  const master = (ch) => {
    const out = ['#EXTM3U', '#EXT-X-TWITCH-INFO:NODE="bench",SERVING-ID="bench",CLUSTER="bench"'];
    for (const v of QUALITIES) {
      out.push(`#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="${v.q}",NAME="${v.name}",AUTOSELECT=YES,DEFAULT=YES`);
      out.push(`#EXT-X-STREAM-INF:BANDWIDTH=${v.bw},RESOLUTION=${v.res},CODECS="avc1.64002A,mp4a.40.2",VIDEO="${v.q}",FRAME-RATE=${v.fr}.000`);
      out.push(`${WEAVER}/${ch}_${v.q}.m3u8`);
    }
    return out.join('\n') + '\n';
  };
  const mediaList = (ch, q) => {
    const last = liveSeq();
    const first = Math.max(0, last - WINDOW + 1);
    const out = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6', `#EXT-X-MEDIA-SEQUENCE:${first}`,
      `#EXT-X-TWITCH-ELAPSED-SECS:${(first * SEG).toFixed(3)}`, `#EXT-X-TWITCH-TOTAL-SECS:${((last + 1) * SEG).toFixed(3)}`];
    for (let n = first; n <= last; n++) {
      out.push(`#EXT-X-PROGRAM-DATE-TIME:${new Date(PDT0 + n * SEG * 1000).toISOString()}`, '#EXTINF:2.000,live', `${EDGE}/${ch}/${q}/${n}.ts`);
    }
    out.push(`#EXT-X-TWITCH-PREFETCH:${EDGE}/${ch}/${q}/${last + 1}.ts`, `#EXT-X-TWITCH-PREFETCH:${EDGE}/${ch}/${q}/${last + 2}.ts`);
    return out.join('\n') + '\n';
  };

  const send = (res, status, body, type) => {
    res.writeHead(status, { 'content-type': type || 'text/plain', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(body);
  };
  const server = https.createServer({ key, cert }, (req, res) => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    const url = new URL(req.url, 'https://' + host);
    const full = url.origin + url.pathname;
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }); return res.end(); }
    if (host === 'bench.stats') return send(res, 200, JSON.stringify(stats), 'application/json');
    if (host === 'gql.twitch.tv') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        if (body.includes('PlaybackAccessToken')) {
          stats.tokens++;
          return send(res, 200, JSON.stringify({ data: { streamPlaybackAccessToken: { value: '{"bench":true}', signature: 'bench' } } }), 'application/json');
        }
        send(res, 200, body.trim().startsWith('[') ? '[]' : '{"data":{}}', 'application/json');
      });
      return;
    }
    if (host === 'usher.ttvnw.net') {
      const ch = (/\/hls\/(\w+)\.m3u8/.exec(url.pathname) || [])[1];
      return channels.includes(ch) ? send(res, 200, master(ch), 'application/vnd.apple.mpegurl') : send(res, 404, '');
    }
    if (full.startsWith(WEAVER)) {
      const m = /\/(\w+)_(\w+)\.m3u8$/.exec(url.pathname);
      if (!m || !channels.includes(m[1])) return send(res, 404, '');
      stats.playlists++;
      return send(res, 200, mediaList(m[1], m[2]), 'application/vnd.apple.mpegurl');
    }
    if (full.startsWith(EDGE)) {
      const m = /\/segment\/(\w+)\/(\w+)\/(\d+)\.ts$/.exec(url.pathname);
      if (!m || !channels.includes(m[1])) return send(res, 404, '');
      const n = Number(m[3]);
      // Like Twitch: a segment is made over its 2 s, and an early
      // ("prefetch") request gets its bytes as they're made (chunked).
      // BENCH_JITTER=ms: a quarter of the pieces arrive up to that much late,
      // like a real network having a bad moment.
      const J = Number(process.env.BENCH_JITTER) || 0, late = J && Math.random() < 0.25 ? Math.random() * J : 0;
      const begin = clock0 + n * SEG * 1000 + late, end = begin + SEG * 1000;
      if (begin - late - Date.now() > 6000) return send(res, 404, '');
      const file = path.join(media, m[1], m[2], `s${String(n % segCount[m[1]]).padStart(3, '0')}.ts`);
      fs.readFile(file, (err, b) => {
        if (err) return send(res, 404, '');
        stats.segments++; stats.segmentBytes += b.length;
        res.writeHead(200, { 'content-type': 'video/mp2t', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
        let sent = 0;
        const pump = () => {
          if (res.destroyed) return;
          const now = Date.now();
          // TS packets are 188 bytes: send whole ones.
          const upto = now >= end ? b.length : Math.floor((b.length * Math.max(0, now - begin) / (end - begin)) / 188) * 188;
          if (upto > sent) { res.write(b.subarray(sent, upto)); sent = upto; }
          if (sent >= b.length) return res.end();
          setTimeout(pump, now < begin ? begin - now : 100);
        };
        pump();
      });
      return;
    }
    send(res, 404, '');
  });
  // Stand-in Twitch chat (only when asked: chat=true), so the preview clip
  // shows chat moving. Invented names and lines; no emotes or badges.
  if (chat) server.on('upgrade', (req, socket) => {
    if (!/irc-ws\.chat\.twitch\.tv/.test(req.headers.host || '')) return socket.destroy();
    const accept = require('crypto').createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const sendText = (text) => {
      const b = Buffer.from(text);
      const head = b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]);
      if (!socket.destroyed) socket.write(Buffer.concat([head, b]));
    };
    const joined = new Set();
    let buf = Buffer.alloc(0);
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) {
        let len = buf[1] & 127, off = 2;
        if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
        if (buf.length < off + 4 + len) break;
        const mask = buf.subarray(off, off + 4), data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
        for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
        buf = buf.subarray(off + 4 + len);
        for (const line of data.toString().split('\r\n')) {
          const m = /^JOIN #(\w+)/.exec(line);
          if (m) { joined.add(m[1]); sendText(`:me!me@me.tmi.twitch.tv JOIN #${m[1]}\r\n@room-id=${100 + joined.size} :tmi.twitch.tv ROOMSTATE #${m[1]}\r\n`); }
        }
      }
    });
    const people = [['pixel_otter', '#8A2BE2'], ['quietlynx', '#1E90FF'], ['maple_runner', '#FF7F50'], ['nightowl_77', '#2E8B57'], ['citrus_cat', '#DAA520'],
      ['paperplane', '#FF69B4'], ['lowpoly_fan', '#00CED1'], ['tea_and_toast', '#D2691E'], ['orbitkid', '#9ACD32'], ['soft_static', '#B22222'], ['harbor_light', '#5F9EA0'], ['moss_and_stone', '#6A5ACD']];
    const lines = ['that color shift is so smooth', 'gg', 'lol', 'just got here, what did I miss?', 'chat is moving today', 'this one is my favorite',
      'the zoom on stream 2 is hypnotic', 'hi everyone', 'watching all four at once', 'clean', 'how is this so smooth', 'brb getting snacks',
      'the grid looks great', 'W', 'love the colors', 'nice', 'first time catching this live', 'that was close', 'ok that was cool', 'same here'];
    let n = 0;
    const timer = setInterval(() => {
      if (!joined.size) return;
      const ch = [...joined][n % joined.size];
      const [nick, color] = people[(n * 7 + Math.floor(n / 4) * 5) % people.length];
      const text = lines[(n * 5 + Math.floor(n / 3)) % lines.length];
      n++;
      sendText(`@badge-info=;badges=;color=${color};display-name=${nick};id=bench-${n};login=${nick};tmi-sent-ts=${Date.now()};user-id=${1000 + n} :${nick}!${nick}@${nick}.tmi.twitch.tv PRIVMSG #${ch} :${text}\r\n`);
    }, 260);
    socket.on('close', () => clearInterval(timer));
    socket.on('error', () => clearInterval(timer));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, stats })));
}

module.exports = { start };
