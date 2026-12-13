// Page-side ad removal for Twitch's and Kick's own web players (the Twitch
// "Prism built-in" option, and Kick's pages). Both sites' players fetch their
// playlists in a Web Worker (or the page). fetch is wrapped in both: segments
// a stream marks as ads (titled with an ad id instead of "live") are cut out
// of each playlist before the player sees it, and the picture waits where the
// ad would have played.
//
// Cutting segments out shifts the numbers of the ones after them, which
// players hate (they'd skip or repeat video), so every segment keeps a stable
// number: its own number minus the ads already cut before it.

// Runs in the page and, as text, at the start of each worker the page starts.
function prismAdHook(opts) {
  if (self.__prismAdHook) return;
  self.__prismAdHook = true;
  const hosts = new RegExp(opts.hosts);
  const realFetch = self.fetch;
  const adInf = (line) => {
    const i = line.indexOf(',');
    const title = i < 0 ? '' : line.slice(i + 1).trim();
    return title !== '' && title !== 'live';
  };
  const hasAd = (t) => /#EXT-X-DATERANGE[^\n]*stitched/i.test(t) || t.split('\n').some((l) => l.startsWith('#EXTINF') && adInf(l.trim()));
  const lists = new Map(); // playlist (without query) -> { ads: Set(seq), last: text }

  function strip(url, text) {
    const key = url.split('?')[0];
    let st = lists.get(key);
    if (!st) { st = { ads: new Set(), last: '' }; lists.set(key, st); }
    const lines = text.replace(/\r/g, '').split('\n');
    const head = [];
    const segs = []; // { seq, lines, ad }
    let seq = 0;
    let block = [];
    let started = false;
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith('#EXT-X-MEDIA-SEQUENCE:')) { seq = parseInt(t.slice(22), 10) || 0; head.push(line); continue; }
      if (/^#EXT-X-(TWITCH-)?PREFETCH:/.test(t)) continue; // early segments can be ads too
      if (t.startsWith('#EXT-X-DATERANGE') && /stitched/i.test(t)) continue;
      if (!started && !t.startsWith('#EXTINF') && !t.startsWith('#EXT-X-PROGRAM-DATE-TIME') && t !== '#EXT-X-DISCONTINUITY') { head.push(line); continue; }
      started = true;
      if (!t) continue;
      block.push(line);
      if (!t.startsWith('#')) {
        segs.push({ seq: seq++, lines: block, ad: block.some((l) => l.trim().startsWith('#EXTINF') && adInf(l.trim())) });
        block = [];
      }
    }
    const tail = block; // e.g. #EXT-X-ENDLIST
    for (const s of segs) if (s.ad) st.ads.add(s.seq);
    const kept = segs.filter((s) => !s.ad);
    if (!kept.length) return st.last || text; // only ads so far: keep showing the last good list
    const before = (n) => { let c = 0; for (const a of st.ads) if (a < n) c++; return c; };
    const first = kept[0].seq - before(kept[0].seq);
    const out = head.map((l) => (l.trim().startsWith('#EXT-X-MEDIA-SEQUENCE:') ? '#EXT-X-MEDIA-SEQUENCE:' + first : l));
    for (const s of segs) {
      // An ad's "discontinuity" lines stay (the stream's count of them must
      // not change); its other lines go.
      if (s.ad) out.push(...s.lines.filter((l) => l.trim() === '#EXT-X-DISCONTINUITY'));
      else out.push(...s.lines);
    }
    out.push(...tail);
    // Forget ads that scrolled out long ago.
    if (st.ads.size > 400) for (const a of [...st.ads].slice(0, 200)) st.ads.delete(a);
    st.last = out.join('\n') + '\n';
    if (lists.size > 50) lists.delete(lists.keys().next().value);
    return st.last;
  }

  self.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || String(input || '');
    const res = await realFetch.call(this, input, init);
    if (!/\.m3u8(\?|$)/.test(url) || !hosts.test(url) || !res.ok) return res;
    let text;
    try { text = await res.clone().text(); } catch { return res; }
    if (!text.includes('#EXTINF')) return res;
    const key = url.split('?')[0];
    if (!hasAd(text) && !(lists.get(key)?.ads.size)) return res;
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    return new Response(strip(url, text), { status: res.status, statusText: res.statusText, headers });
  };
}

// The script to run in a page: hooks the page itself and every worker it starts.
function pageScript(opts) {
  return `(() => {
  const opts = ${JSON.stringify(opts)};
  const hook = ${prismAdHook.toString()};
  hook(opts);
  const HOOK = '(' + hook.toString() + ')(' + JSON.stringify(opts) + ');';
  const RealWorker = window.Worker;
  window.Worker = class extends RealWorker {
    constructor(url, options) {
      if (options && options.type === 'module') { super(url, options); return; }
      let blobUrl = null;
      try {
        const absolute = new URL(String(url), location.href).href;
        blobUrl = URL.createObjectURL(new Blob([HOOK + '\\nimportScripts(' + JSON.stringify(absolute) + ');'], { type: 'application/javascript' }));
      } catch {}
      super(blobUrl || url, options);
    }
  };
})();`;
}

module.exports = { prismAdHook, pageScript };
