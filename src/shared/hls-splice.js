// One smooth live playlist out of whatever the stream hands us, shared by the
// main process (Twitch) and the player (Kick).
//
//  - Ads: Twitch and Kick (Amazon IVS) both stitch ads into the stream. An ad
//    break is announced by an EXT-X-DATERANGE whose class contains "stitched"
//    ("twitch-stitched-ad", "live-video-net-stitched-ad"), and every ad
//    segment's #EXTINF title is something other than "live" (or its time
//    falls inside the announced break). Ad segments are dropped here. When
//    nothing but ads has arrived yet (a pre-roll), splice() returns null: the
//    caller waits and asks again instead of showing the ad.
//  - Switching copies of a stream (Twitch's ad-free backup during an ad):
//    every segment gets Prism's own running number, video already shown (by
//    its timestamp) is skipped, and a "discontinuity" marks each switch so the
//    player carries on without stalling.
//  - Early ("prefetch") segments are listed as ordinary segments, marked so
//    the player knows to wait for them.
//  - Newer streams send fragmented MP4 (an #EXT-X-MAP "init" segment before
//    the video segments); each segment keeps the init segment it belongs to.
(function (root) {
  const PREFETCH_MARK = '#prism-prefetch';
  const STITCHED = /^#EXT-X-DATERANGE[^\n]*stitched/i;

  // Content segments are titled "live"; ad segments carry an ad id instead.
  // (Playlists that don't title segments at all have no ads to find.)
  const infTitle = (inf) => { const i = inf.indexOf(','); return i < 0 ? '' : inf.slice(i + 1).trim(); };
  function isAdInf(inf) {
    const title = infTitle(inf);
    return title !== '' && title !== 'live';
  }
  // Ads in this playlist: a segment titled as an ad, or an untitled one
  // (Kick) inside an announced break. A segment titled "live" is never an
  // ad, even inside a break's announced time span: Twitch announces how long
  // a break may run (and keeps the announcement in the playlist after it),
  // and the stream often comes back before that. Going by the span alone cut
  // real video out for minutes, and turned down ad-free backups that only
  // carried the announcement, so the picture froze until it ran out.
  function hasAds(text) {
    const announced = /#EXT-X-DATERANGE[^\n]*stitched/i.test(text);
    let titled = false;
    for (const m of text.matchAll(/^#EXTINF:[^\n]*/gm)) { if (isAdInf(m[0])) return true; if (infTitle(m[0])) titled = true; }
    if (!announced || titled) return false;
    return parsePlaylist(text, false).segs.some((sg) => sg.ad);
  }

  // The time spans of announced ad breaks: [start, end] in ms.
  function adRanges(text) {
    const out = [];
    for (const m of text.matchAll(/^#EXT-X-DATERANGE:[^\n]*/gm)) {
      const line = m[0];
      if (!/stitched/i.test(line)) continue;
      const start = Date.parse((/START-DATE="([^"]+)"/.exec(line) || [])[1] || '');
      const dur = parseFloat((/(?:^|,)(?:PLANNED-)?DURATION=([\d.]+)/.exec(line.slice(17)) || [])[1]);
      if (start && dur > 0) out.push([start, start + dur * 1000]);
    }
    return out;
  }

  function parsePlaylist(text, withPrefetch) {
    const ranges = adRanges(text);
    const inBreak = (pdt) => !!pdt && ranges.some(([a, b]) => pdt >= a - 100 && pdt < b - 100);
    const lines = text.split('\n');
    const header = [];
    const segs = [];
    let tags = [];
    let started = false;
    let map = null; // the #EXT-X-MAP line in effect (fragmented MP4)
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (/^#EXT-X-(TWITCH-)?PREFETCH:/.test(line)) {
        const last = segs[segs.length - 1];
        if (!withPrefetch || !last) continue;
        const url = line.slice(line.indexOf(':') + 1).trim();
        const pdt = last.pdt ? last.pdt + last.dur * 1000 : 0;
        // An early segment inside an announced break may be the first ad
        // (it has no title yet): leave it out until it arrives in full.
        if (last.ad || inBreak(pdt)) continue;
        segs.push({ uri: url + PREFETCH_MARK, key: url, prefetch: true, dur: last.dur, pdt, ad: false, map: last.map,
          tags: [...(pdt ? [`#EXT-X-PROGRAM-DATE-TIME:${new Date(pdt).toISOString()}`] : []), `#EXTINF:${last.dur.toFixed(3)},live`] });
        continue;
      }
      if (/^#EXT-X-(MEDIA-SEQUENCE|DISCONTINUITY-SEQUENCE|DISCONTINUITY$|ENDLIST)/.test(line)) continue;
      if (STITCHED.test(line)) continue;
      if (line.startsWith('#EXT-X-MAP:')) { map = line; continue; }
      if (!started && !line.startsWith('#EXTINF') && !line.startsWith('#EXT-X-PROGRAM-DATE-TIME')) { header.push(line); continue; }
      started = true;
      if (!line.startsWith('#')) {
        const inf = tags.find((t) => t.startsWith('#EXTINF')) || '';
        const pdtTag = tags.find((t) => t.startsWith('#EXT-X-PROGRAM-DATE-TIME:'));
        const pdt = pdtTag ? Date.parse(pdtTag.slice(25)) || 0 : 0;
        segs.push({ uri: line, key: line, tags, map, dur: parseFloat(inf.slice(8)) || 2, pdt, ad: isAdInf(inf) || (!infTitle(inf) && inBreak(pdt)) });
        tags = [];
      } else tags.push(line);
    }
    return { header, segs };
  }

  // An early segment handed out just before the break can turn out to be the
  // first ad: mark it a "gap" (the player won't load it again) and queue its
  // number in lvl.flush, so the caller throws away what was downloaded.
  function markAd(lvl, sg) {
    const e = lvl.seqOf.has(sg.key) && lvl.segs.find((x) => x.key === sg.key);
    if (e && !e.gap) { e.gap = true; e.prefetch = false; lvl.flush.push(e.seq); }
  }
  // Only that check, for a copy of the stream that isn't being played from
  // right now (the main copy while its ad-free backup plays). It adds nothing
  // and marks no gap, so the backup's video carries on without a break.
  function markAds(lvl, text) {
    if (!hasAds(text)) return;
    for (const sg of parsePlaylist(text, false).segs) if (sg.ad) markAd(lvl, sg);
  }

  function splice(lvl, text, src, withPrefetch, keepAds) {
    const ads = !keepAds && hasAds(text);
    const { header, segs } = parsePlaylist(text, withPrefetch && !ads);
    // Ads after the newest video already taken leave a gap in the stream:
    // the video after them gets a "discontinuity" so the player jumps the gap.
    let lastKnown = -1;
    segs.forEach((sg, i) => { if (lvl.seqOf.has(sg.key)) lastKnown = i; });
    segs.forEach((sg, i) => { if (ads && sg.ad && i > lastKnown && lvl.segs.length) lvl.adGap = true; });
    for (const sg of segs) {
      if (sg.ad && !keepAds) { markAd(lvl, sg); continue; }
      if (lvl.seqOf.has(sg.key)) {
        // A segment listed early is now finished: take its real details
        // (length and time), but keep the address the player already knows
        // (a changed address for the same segment makes it give up).
        if (!sg.prefetch) {
          const e = lvl.segs.find((x) => x.key === sg.key);
          if (e?.prefetch) { e.prefetch = false; e.tags = sg.tags; }
        }
        continue;
      }
      // Already played this moment (from the other copy of the stream)?
      if (sg.pdt && lvl.lastPdt && sg.pdt <= lvl.lastPdt + 250) continue;
      const seq = lvl.next++;
      lvl.seqOf.set(sg.key, seq);
      if ((lvl.src && lvl.src !== src) || lvl.adGap) lvl.disc.push(seq);
      lvl.src = src;
      lvl.adGap = false;
      if (sg.pdt) lvl.lastPdt = sg.pdt;
      lvl.segs.push({ seq, key: sg.key, uri: sg.uri, tags: sg.tags, map: sg.map, prefetch: !!sg.prefetch });
    }
    // Keep the newest ~30 s worth, and forget older numbers.
    while (lvl.segs.length > 15) lvl.seqOf.delete(lvl.segs.shift().key);
    const win = lvl.segs.slice(-8);
    if (!win.length) return null; // only ads so far: the caller waits
    const first = win[0].seq;
    const discBefore = lvl.disc.filter((d) => d < first).length;
    // Twitch says segments can be 6 s though they're 2 s; the player paces
    // playlist checks by this, so give it the real length.
    const longest = Math.max(1, ...win.map((sg) => parseFloat((sg.tags.find((t) => t.startsWith('#EXTINF')) || '').slice(8)) || 2));
    const fmp4 = win.some((sg) => sg.map);
    const head = header.filter((l) => l !== '#EXTM3U').map((l) => {
      if (l.startsWith('#EXT-X-TARGETDURATION:')) return `#EXT-X-TARGETDURATION:${Math.ceil(longest)}`;
      if (fmp4 && /^#EXT-X-VERSION:[0-5]$/.test(l)) return '#EXT-X-VERSION:6';
      return l;
    });
    const out = [...head, `#EXT-X-MEDIA-SEQUENCE:${first}`, `#EXT-X-DISCONTINUITY-SEQUENCE:${discBefore}`];
    let lastMap = null;
    for (const sg of win) {
      if (lvl.disc.includes(sg.seq)) { out.push('#EXT-X-DISCONTINUITY'); lastMap = null; }
      if (sg.map && sg.map !== lastMap) { out.push(sg.map); lastMap = sg.map; }
      if (sg.gap) out.push('#EXT-X-GAP');
      out.push(...sg.tags, sg.uri);
    }
    return '#EXTM3U\n' + out.join('\n') + '\n';
  }

  function newLevel() { return { seqOf: new Map(), segs: [], disc: [], next: 1, lastPdt: 0, src: null, adGap: false, flush: [] }; }
  function levelState(state, url) {
    let lvl = state.levels.get(url);
    if (!lvl) { lvl = newLevel(); state.levels.set(url, lvl); }
    return lvl;
  }
  const mapUri = (mapLine) => { const m = /URI="([^"]+)"/.exec(mapLine || ''); return m ? m[1] : null; };

  const api = { PREFETCH_MARK, isAdInf, hasAds, adRanges, parsePlaylist, splice, markAds, newLevel, levelState, mapUri };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PrismSplice = api;
})(typeof self !== 'undefined' ? self : this);
