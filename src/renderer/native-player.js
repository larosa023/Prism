/* global Hls, prism */ // Hls is loaded on demand (loadHls)
// Lightweight Twitch player: a <video> + hls.js in the main window, instead of
// a separate player.twitch.tv web page (and browser process) per stream.
(function () {
  const MASTER_PREFIX = 'prism-twitch://';

  function emptyStats() {
    const now = performance.now();
    return {
      aborted: false, loaded: 0, retry: 0, total: 0, chunkCount: 0, bwEstimate: 0,
      loading: { start: now, first: 0, end: 0 },
      parsing: { start: 0, end: 0 },
      buffering: { start: 0, first: 0, end: 0 }
    };
  }

  // Playlists (master + media) load through Prism's backend, which handles
  // tokens and ads. Video segments load directly.
  // Seconds behind the newest video to play at, and to jump back from.
  // Kick (Amazon IVS) makes short, steady segments and its own site plays ~3 s
  // behind, so Kick can sit closer than Twitch.
  const liveSync = (kind) => {
    const low = window.PRISM_LOW_LATENCY !== false;
    if (kind === 'kick') return low ? 3 : 8;
    // Twitch with early video, played while it arrives. 4 s was smooth on a
    // steady connection, but a network having a bad moment (a piece arriving
    // a second or two late) froze the picture; 6 s rides that out (about half
    // the pauses in testing) and is still closer than twitch.tv's normal mode.
    return low ? (window.PRISM_TWITCH_SYNC || 6) : 9;
  };
  const LIVE_MAX_BEHIND = 16;
  // YouTube's live segments are longer (often 5 s) and vary by stream, so
  // YouTube keeps hls.js's own distance (3 segments behind) and no fixed cap.
  const maxBehind = (kind) => (kind === 'youtube' ? undefined : LIVE_MAX_BEHIND);

  // Kick's playlists, before the player sees them. Kick runs on Amazon IVS,
  // which stitches ads into the stream itself (since 2026): those segments
  // are dropped (the shared splicer, src/shared/hls-splice.js, also lists
  // early "prefetch" segments and gives the real segment length as the
  // "target duration", which paces playlist checks).
  function makeKickLoader(Base, player) {
    const state = player.kickState || (player.kickState = { levels: new Map() });
    const abs = (u, base) => { try { return new URL(u, base).href; } catch { return u; } };
    // A wrapper around hls.js's own loader: when nothing but ads has arrived
    // yet (a pre-roll), it asks Kick again every 2 s (a fresh request each
    // time) instead of handing the player the ad.
    return class KickPlaylistLoader {
      constructor(cfg) { this.cfg = cfg; this.inner = new Base(cfg); this.timer = 0; this.dead = false; }
      get stats() { return this.inner.stats; }
      get context() { return this.inner.context; }
      abort() { this.dead = true; clearTimeout(this.timer); this.inner.abort(); }
      destroy() { this.dead = true; clearTimeout(this.timer); this.inner.destroy(); }
      getCacheAge() { return this.inner.getCacheAge ? this.inner.getCacheAge() : null; }
      getResponseHeader(name) { return this.inner.getResponseHeader ? this.inner.getResponseHeader(name) : null; }
      load(context, config, callbacks) {
        const waitStart = Date.now();
        const attempt = () => {
          this.inner.load(context, config, { ...callbacks, onSuccess: (response, stats, ctx, net) => {
            if (this.dead) return;
            if (typeof response.data === 'string' && response.data.includes('#EXTINF')) {
              const base = context.url;
              // Full addresses, so the same segment always has the same name.
              const text = response.data.split('\n').map((raw) => {
                const line = raw.trim();
                if (line && !line.startsWith('#')) return abs(line, base);
                const pf = /^(#EXT-X-(?:TWITCH-)?PREFETCH:)(.+)$/.exec(line);
                if (pf) return pf[1] + abs(pf[2].trim(), base);
                return raw.replace(/^(#EXT-X-MAP:.*URI=")([^"]+)/, (_m, a, u) => a + abs(u, base));
              }).join('\n');
              const prefetch = window.PRISM_LOW_LATENCY !== false && !player.noPrefetch;
              if (prefetch && /#EXT-X-(?:TWITCH-)?PREFETCH:/.test(text) && !player.earlyKick) {
                // Kick has early segments too: same cushion as Twitch.
                player.earlyKick = true;
                try { player.hls.targetLatency = liveSync('twitch'); } catch {}
              }
              const block = window.PRISM_KICK_ADS !== false;
              const ads = block && PrismSplice.hasAds(text);
              const out = PrismSplice.splice(PrismSplice.levelState(state, base), text, 'kick', prefetch, !block);
              if (ads && !player.kickInAd) { player.kickInAd = true; player.adNotice('stripped'); }
              else if (!ads && player.kickInAd) { player.kickInAd = false; player.adNotice('ended'); }
              if (ads) player.adHold = Date.now(); // still cutting ads out: the picture is meant to wait
              if (out === null) {
                if (Date.now() - waitStart > 180000) return callbacks.onError({ code: 0, text: 'still only ads after 3 minutes' }, context, net, stats);
                this.timer = setTimeout(() => {
                  if (this.dead) return;
                  try { this.inner.destroy(); } catch {}
                  this.inner = new Base(this.cfg);
                  attempt();
                }, 2000);
                return;
              }
              response.data = out;
              const lvl = PrismSplice.levelState(state, base);
              if (lvl.flush.length) player.dropAd(lvl.flush.splice(0), context.level);
            }
            callbacks.onSuccess(response, stats, ctx, net);
          } });
        };
        attempt();
      }
    };
  }

  // Segments Twitch listed early (see the main process's PREFETCH_MARK): if
  // Twitch says one isn't ready yet, ask again shortly instead of failing.
  // A stream where that keeps going wrong stops using them (player.noPrefetch).
  function makeFragLoader(Base, player) {
    return class extends Base {
      load(context, config, callbacks) {
        if (!context.url.includes('#prism-prefetch')) return super.load(context, config, callbacks);
        const started = performance.now();
        const attempt = () => {
          const fail = (...args) => {
            if (this.aborted || player.destroyed) return;
            // A server that turns early requests away (instead of holding
            // them until the video is ready) makes early video stutter: stop
            // using it on this stream and keep a normal cushion.
            player.prefetchRetries = (player.prefetchRetries || 0) + 1;
            if (player.prefetchRetries > 6 && !player.noPrefetch) {
              player.noPrefetch = true;
              try { player.hls.targetLatency = player.kind === 'kick' ? 3 : 5; } catch {}
            }
            if (performance.now() - started < 8000) { setTimeout(() => { if (!this.aborted) { this.inner = new Base(config); this.inner.load(context, config, cbs); } }, 350); return; }
            player.prefetchFails = (player.prefetchFails || 0) + 1;
            if (player.prefetchFails >= 3) player.noPrefetch = true;
            (callbacks.onError || callbacks.onTimeout)(...args);
          };
          const cbs = { ...callbacks, onError: fail, onTimeout: (stats, ctx, net) => fail({ code: 0, text: 'timeout' }, ctx, net, stats) };
          this.inner = new Base(config);
          this.inner.load(context, config, cbs);
        };
        attempt();
      }
      abort() { this.aborted = true; this.inner?.abort(); super.abort?.(); }
      destroy() { this.aborted = true; this.inner?.destroy(); super.destroy?.(); }
      // While retrying, each attempt is its own loader; report its numbers.
      get stats() { return this.inner ? this.inner.stats : this._stats; }
      set stats(v) { this._stats = v; }
    };
  }

  // hls.js's own streaming (fetch) loader; it only hands it out via config.
  let FetchLoaderClass = null;
  function streamingLoader() {
    if (window.PRISM_LOW_LATENCY === false) return Hls.DefaultConfig.loader;
    if (!FetchLoaderClass) {
      try { const tmp = new Hls({ progressive: true }); FetchLoaderClass = tmp.config.loader; tmp.destroy(); } catch {}
      if (!FetchLoaderClass) FetchLoaderClass = Hls.DefaultConfig.loader;
    }
    return FetchLoaderClass;
  }

  function makePlaylistLoader(login, onAd, player) {
    return class PrismPlaylistLoader {
      constructor() { this.stats = emptyStats(); this.context = null; this.aborted = false; }
      destroy() { this.aborted = true; }
      abort() { this.aborted = true; this.stats.aborted = true; }
      load(context, _config, callbacks) {
        this.context = context;
        const stats = this.stats;
        stats.loading.start = performance.now();
        // If the backend never answers, report a timeout so hls.js asks again
        // (otherwise the stream would sit frozen waiting forever).
        let settled = false;
        let timer = 0;
        const armTimer = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (settled || this.aborted) return;
            settled = true;
            callbacks.onTimeout ? callbacks.onTimeout(stats, context, null) : callbacks.onError({ code: 0, text: 'timeout' }, context, null, stats);
          }, 12000);
        };
        const waitStart = Date.now();
        const ask = () => {
          armTimer();
          return context.url.startsWith(MASTER_PREFIX)
            ? prism.twitchStream.master(login, { reuse: !!player?.reconnecting }).then((r) => { if (player) player.reconnecting = false; return r.master ? { text: r.master } : r; })
            : prism.twitchStream.playlist(login, context.url, { prefetch: window.PRISM_LOW_LATENCY !== false && !player?.noPrefetch });
        };
        // Nothing but ads so far (a pre-roll, with no ad-free copy to swap
        // to): keep asking every 2 s instead of handing the player the ad.
        const settle = (r) => {
          if (this.aborted || settled) { clearTimeout(timer); return; }
          if (r?.wait && Date.now() - waitStart < 180000) {
            if (r.ad) onAd(r.ad);
            clearTimeout(timer);
            setTimeout(() => { if (!this.aborted && !settled) ask().then(settle, fail); }, 2000);
            return;
          }
          clearTimeout(timer);
          if (r?.wait) r = { error: 'still only ads after 3 minutes' };
          settled = true;
          stats.loading.first = stats.loading.end = performance.now();
          if (r.offline) return callbacks.onError({ code: 404, text: 'offline' }, context, null, stats);
          if (!r.text) return callbacks.onError({ code: r.status || 0, text: r.error || 'failed' }, context, null, stats);
          if (r.ad) onAd(r.ad);
          else if (r.adEnded) onAd('ended');
          if (r.flush?.length) player?.dropAd(r.flush, context.level);
          stats.loaded = stats.total = r.text.length;
          callbacks.onSuccess({ url: context.url, data: r.text }, stats, context, null);
        };
        const fail = (e) => {
          clearTimeout(timer);
          if (this.aborted || settled) return;
          settled = true;
          callbacks.onError({ code: 0, text: String(e) }, context, null, stats);
        };
        ask().then(settle, fail);
      }
    };
  }

  // The video library is loaded the first time a stream plays, not at start-up.
  let hlsJob = null;
  function loadHls() {
    if (window.Hls) return Promise.resolve();
    return (hlsJob ||= new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = '../../node_modules/hls.js/dist/hls.light.min.js';
      el.onload = resolve;
      el.onerror = () => { hlsJob = null; reject(new Error("couldn't load the video player")); };
      document.head.append(el);
    }));
  }

  // Past broadcasts: the playlist comes from Prism's backend (it needs a
  // token); the rest loads directly like any web video.
  function makeVodLoader(id) {
    const Base = Hls.DefaultConfig.loader;
    return class PrismVodLoader extends Base {
      load(context, config, callbacks) {
        if (!context.url.startsWith('prism-vod://')) return super.load(context, config, callbacks);
        const stats = this.stats || emptyStats();
        stats.loading.start = performance.now();
        prism.twitchVodMaster(id).then((r) => {
          stats.loading.first = stats.loading.end = performance.now();
          if (!r.master) return callbacks.onError({ code: 0, text: r.error || 'failed' }, context, null, stats);
          stats.loaded = stats.total = r.master.length;
          callbacks.onSuccess({ url: context.url, data: r.master }, stats, context, null);
        }).catch((e) => callbacks.onError({ code: 0, text: String(e) }, context, null, stats));
      }
    };
  }

  // Plays Twitch (kind 'twitch', playlists through Prism's backend for tokens
  // and ad handling), Kick (kind 'kick', direct playback URL) or a live
  // YouTube stream (kind 'youtube', the HLS address from its watch page).
  // onFatal(why, { quiet }) hands the stream to the site's own player; quiet
  // means nothing went wrong (a YouTube video that isn't live right now).
  class NativeTwitchPlayer {
    constructor(login, { onStatus, onFatal, onLevels, onLive, kind = 'twitch', rewindSeconds = 60, startAt = 0 } = {}) {
      this.startAt = startAt;
      this.onLive = onLive || (() => {});
      this.live = null; // true / false once known
      this.rewindSeconds = rewindSeconds;
      this.login = login;
      this.kind = kind;
      this.onStatus = onStatus || (() => {});
      this.onFatal = onFatal || (() => {});
      this.onLevels = onLevels || (() => {});
      this.video = document.createElement('video');
      this.video.playsInline = true;
      this.video.autoplay = true;
      this.video.muted = true;
      this.hls = null;
      this.retryTimer = null;
      this.fatalCount = 0;
      this.quality = 'auto';
      this.adTimer = null;
      this.destroyed = false;
    }

    async start() {
      if (this.destroyed || this.suspended) return;
      this.stopHls();
      this.onStatus('Loading…');
      if (this.kind !== 'clip') {
        try { await loadHls(); } catch (e) { return this.onFatal(e.message); }
        if (this.destroyed || this.suspended) return;
      }
      let source = MASTER_PREFIX + this.login;
      if (this.kind === 'clip') return this.startClip();
      if (this.kind === 'kick') {
        const r = await prism.kick.playback(this.login).catch((e) => ({ error: String(e) }));
        if (this.destroyed) return;
        if (r.offline) return this.wentOffline();
        if (!r.url) return this.onFatal(r.error || "couldn't get the Kick stream");
        source = r.url;
        this.kickState = null; // a fresh start numbers segments afresh
        this.kickInAd = false;
      }
      if (this.kind === 'youtube') {
        const r = await prism.youtubeLive(this.login).catch((e) => ({ error: String(e) }));
        if (this.destroyed || this.suspended) return;
        // Not live (a past video, a premiere, a stream that just ended):
        // YouTube's own player shows those.
        if (r.notLive) return this.onFatal(r.why || 'not live', { quiet: true });
        if (!r.url) {
          // Couldn't read YouTube just now: try again a couple of times, then
          // let YouTube's player have it.
          this.ytFails = (this.ytFails || 0) + 1;
          if (this.ytFails >= 3 || !this.everPlayed) return this.onFatal(r.error || "couldn't read YouTube");
          this.onStatus('Reconnecting…');
          this.retryTimer = setTimeout(() => this.start(), 5000 * this.ytFails);
          return;
        }
        this.ytFails = 0;
        source = r.url;
      }
      if (this.kind === 'vod') source = 'prism-vod://' + this.login;
      const vod = this.kind === 'vod';
      const yt = this.kind === 'youtube';
      const hls = new Hls({
        // Twitch, low latency: play each piece of video while it's still
        // arriving (like twitch.tv), not only once it's fully downloaded.
        ...(this.kind === 'twitch' ? { pLoader: makePlaylistLoader(this.login, (kind) => this.adNotice(kind), this), fLoader: makeFragLoader(streamingLoader(), this),
          progressive: window.PRISM_LOW_LATENCY !== false } : {}),
        ...(this.kind === 'kick' ? { pLoader: makeKickLoader(Hls.DefaultConfig.loader, this), fLoader: makeFragLoader(streamingLoader(), this),
          progressive: window.PRISM_LOW_LATENCY !== false } : {}),
        ...(vod ? { loader: makeVodLoader(this.login), startPosition: this.startAt || -1 } : {}),
        // Video is unpacked on the window's own thread rather than in a
        // separate worker per stream: four streams meant four extra
        // JavaScript engines (about 45 MB) for a job that takes the window
        // well under 1% of its time.
        enableWorker: false,
        // Low latency: lets the player speed up a touch to stay near live.
        lowLatencyMode: (this.kind === 'twitch' || this.kind === 'kick') && window.PRISM_LOW_LATENCY !== false,
        // Keep only a few seconds of video in memory per stream (YouTube's
        // segments are longer, so a little more there).
        maxBufferLength: vod ? 20 : yt ? 12 : 8,
        maxMaxBufferLength: vod ? 30 : yt ? 20 : 16,
        maxBufferSize: 16 * 1000 * 1000,
        // Video kept behind the playhead, so you can rewind (0 = no rewind).
        backBufferLength: vod ? 10 : this.rewindSeconds,
        // How far behind live to play, in seconds. (Not in "segments": Twitch
        // says its segments are up to 6 s long though they're 2 s, which used
        // to put Prism ~18 s behind and only catch up at ~48 s.)
        ...(vod || yt ? {} : { liveSyncDuration: liveSync(this.kind), liveMaxLatencyDuration: LIVE_MAX_BEHIND }),
        // Drifted behind (after a stall): play a little faster to catch up,
        // or jump ahead if it's more than LIVE_MAX_BEHIND.
        maxLiveSyncPlaybackRate: 1.1,
        // A hiccup adds this much delay (hls.js default: 1 s each, up to a
        // whole segment, and it never gives it back; see relaxLatency()).
        liveSyncOnStallIncrease: 1,
        // Pick a quality that fits the tile, so small tiles don't decode 1080p.
        capLevelToPlayerSize: this.quality === 'auto',
        startLevel: -1,
        manifestLoadingMaxRetry: 1,
        levelLoadingMaxRetry: 4,
        fragLoadingMaxRetry: 6
      });
      this.hls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        this.fatalCount = 0;
        this.setLive(true);
        this.onStatus('');
        this.onLevels(data.levels.map((l, i) => ({ i, height: l.height, fps: Math.round(l.frameRate || 0), name: l.name })));
        // Start at the picked quality (not a low guess that looks blurry at first).
        if (this.quality !== 'auto') { try { hls.startLevel = this.wantedLevel(); } catch {} }
        this.applyQuality();
        this.video.play().catch(() => {});
      });
      hls.on(Hls.Events.FRAG_BUFFERED, () => { this.everPlayed = true; if (this.fatalCount) this.fatalCount = 0; });
      // Twitch's (and Kick's) newest piece of video arrives while it's still
      // being made, 2 s at a time. hls.js only shows the picture once that
      // whole piece is in, so a starting stream stayed black for up to 2 s
      // with video already there. Start as soon as 0.8 s of it is in: no
      // closer to live than Prism plays anyway, and it no longer has to
      // speed up afterwards to catch up.
      if ((this.kind === 'twitch' || this.kind === 'kick') && window.PRISM_LOW_LATENCY !== false && !this.startAt) {
        const early = () => {
          const v = this.video, b = v.buffered;
          if (this.hls !== hls || !b.length) return;
          const start = b.start(0), end = b.end(b.length - 1);
          if (v.currentTime < start - 0.05 && end - start < 0.8) return;
          hls.off(Hls.Events.BUFFER_APPENDED, early);
          if (v.currentTime >= start - 0.05) return; // already started
          try { v.currentTime = start + 0.05; } catch {}
          v.play().catch(() => {});
        };
        hls.on(Hls.Events.BUFFER_APPENDED, early);
      }
      // The stream ended (the playlist stopped being live): check whether
      // they're offline now.
      hls.on(Hls.Events.LEVEL_LOADED, (_e, data) => {
        if (this.isLive() && data.details && data.details.live === false && !this.endCheck) {
          this.endCheck = setTimeout(() => { this.endCheck = null; this.start(); }, 4000);
        }
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.details === 'bufferStalledError') this.lastStall = Date.now();
        if (data.response && data.response.text === 'offline') return this.wentOffline();
        if (vod && data.fatal && data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) return this.onFatalVod(data.response?.text);
        if (!data.fatal) return;
        this.fatalCount++;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.fatalCount <= 2) { hls.recoverMediaError(); return; }
        // A YouTube stream that never got going in this player (YouTube
        // turned the video requests away, say): YouTube's own player instead
        // of reconnecting forever.
        if (yt && !this.everPlayed && this.fatalCount >= 2) return this.onFatal(data.details || data.type);
        // Network trouble: keep reconnecting (a stream ending looks like this
        // too; the reconnect finds out they went offline). Only odd media
        // problems hand the stream to the site's own player.
        if (this.fatalCount <= 3 || data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          this.onStatus('Reconnecting…');
          // The first tries keep the same viewing session; if that keeps
          // failing (it may have run out), a new one.
          this.reconnecting = this.fatalCount <= 2;
          this.retryTimer = setTimeout(() => this.start(), Math.min(15000, 2000 * this.fatalCount));
          return;
        }
        this.onFatal(data.details || data.type);
      });
      hls.loadSource(source);
      hls.attachMedia(this.video);
      this.watch();
    }

    isLive() { return this.kind === 'twitch' || this.kind === 'kick' || this.kind === 'youtube'; }

    // A clip is a plain video file.
    async startClip() {
      const r = await prism.twitchClipUrl(this.login).catch((e) => ({ error: String(e) }));
      if (this.destroyed) return;
      if (!r.url) { this.onStatus(r.error || "Couldn't open that clip"); return; }
      this.onStatus('');
      this.video.loop = true;
      this.video.src = r.url;
      this.video.play().catch(() => {});
      this.setLive(true);
    }
    onFatalVod(text) {
      this.stopHls();
      this.onStatus(text || "Couldn't play this broadcast");
    }
    // Past broadcasts and clips: position and length.
    position() { return this.video.currentTime || 0; }
    duration() { return isFinite(this.video.duration) ? this.video.duration : 0; }
    seekTo(sec) { this.video.currentTime = Math.max(0, Math.min(this.duration() || sec, sec)); }
    togglePause() { if (this.video.paused) this.video.play().catch(() => {}); else this.video.pause(); return this.video.paused; }

    setLive(live) {
      if (this.live === live) return;
      this.live = live;
      this.onLive(live);
    }

    wentOffline() {
      this.stopHls();
      // Clear the picture so the last frame doesn't look like a frozen stream.
      this.video.removeAttribute('src');
      try { this.video.load(); } catch {}
      this.setLive(false);
      this.onStatus('');
      this.retryTimer = setTimeout(() => this.start(), 30000); // checks again every 30 s
    }

    // ---- Freeze watchdog --------------------------------------------------
    // Every 2 seconds: is the picture still moving? If a stream has been stuck
    // for 6 s it's nudged to the live edge, at 12 s the decoder is reset, and
    // at 20 s the stream is reloaded.
    //
    // Not while an ad break is being cut out (the picture is meant to wait
    // then, like TwitchAdSolutions' own buffering fix stands down while it
    // strips ads). Reloading there started a fresh viewing session, which
    // Twitch often opens with a new ad, so the stream could freeze again and
    // again. Right after such a break, a stream that doesn't pick up by itself
    // is nudged to live after 2 s instead of 6.
    watch() {
      clearInterval(this.watchTimer);
      this.stuckSince = 0;
      this.lastPos = -1;
      this.lastFrames = -1;
      this.nudged = 0;
      this.watchTimer = setInterval(() => { this.checkFrozen(); this.checkQuality(); this.checkDrift(); this.checkFit(); }, 2000);
    }
    checkFrozen() {
      const v = this.video;
      if (!this.hls || this.destroyed || this.suspended || this.live === false || !v.isConnected || (!this.isLive() && (v.paused || v.ended))) { this.stuckSince = 0; return; }
      const visible = document.visibilityState === 'visible' && v.offsetParent !== null;
      const frames = visible && v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().totalVideoFrames : -1;
      const pos = v.currentTime;
      // Moving if time advanced and (when we can see it) new frames were drawn.
      const moving = pos !== this.lastPos && (frames < 0 || this.lastFrames < 0 || frames !== this.lastFrames);
      this.lastPos = pos;
      this.lastFrames = frames;
      if (moving) { this.stuckSince = 0; this.nudged = 0; return; }
      // Not while an ad break is being cut out (see above). A reload here
      // opens a fresh viewing session, which Twitch starts with an ad of its
      // own: the picture went from still to black for the rest of the break.
      if (this.holdingForAd()) { this.stuckSince = 0; this.nudged = 0; return; }
      if (!this.stuckSince) { this.stuckSince = Date.now(); return; }
      const stuck = Date.now() - this.stuckSince;
      const justAfterAd = this.holdEnded && Date.now() - this.holdEnded < 20000;
      if (stuck >= 20000) {
        this.onStatus('Stream froze, reloading…');
        this.stuckSince = 0;
        if (!this.isLive()) this.startAt = v.currentTime;
        this.reconnecting = true;
        this.start();
      } else if (stuck >= 12000 && this.nudged < 2) {
        this.nudged = 2;
        try { this.hls.recoverMediaError(); } catch {}
        v.play().catch(() => {});
      } else if (stuck >= (justAfterAd ? 2000 : 6000) && this.nudged < 1) {
        this.nudged = 1;
        if (this.isLive()) this.goLive(); else v.currentTime += 0.2;
        try { this.hls.startLoad(-1); } catch {}
      }
    }

    // Fell behind live without you rewinding (after a stall): skip ahead,
    // but only through video that's already downloaded, so it never has to
    // stop and load. (Much further behind, the player jumps by itself.)
    checkDrift() {
      const v = this.video;
      this.relaxLatency();
      if (!this.hls || !this.isLive() || this.rewound || this.suspended || v.paused || this.destroyed) { this.driftSince = 0; return; }
      if (this.adUntil && Date.now() < this.adUntil) { this.driftSince = 0; return; }
      if (this.behind() < 2.5) { this.driftSince = 0; return; }
      if (!this.driftSince) { this.driftSince = Date.now(); return; }
      if (Date.now() - this.driftSince < 6000) return;
      this.driftSince = 0;
      const b = v.buffered;
      const end = b.length ? b.end(b.length - 1) : 0;
      const target = Math.min(this.liveEdge(), end - 1.5);
      if (target > v.currentTime + 1) v.currentTime = target;
    }

    // Each hiccup makes the player sit a little further behind live, and it
    // never gives that back by itself. After 10 minutes of smooth playing, go back
    // to the normal distance (it then catches up gently). It was 45 s, which brought back the
    // same pause a minute later on a connection that was still shaky.
    relaxLatency() {
      const hls = this.hls;
      if (!hls || !this.isLive() || this.rewound) return;
      const lc = hls.latencyController;
      if (!lc || !lc.stallCount || this.kind === 'youtube') return;
      if (Date.now() - (this.lastStall || 0) < 10 * 60 * 1000) return;
      try { hls.targetLatency = liveSync(this.kind); } catch {}
    }

    // An ad break whose ads are being cut out (no ad-free copy to play): the
    // picture waits until the stream comes back. Kept fresh by every playlist
    // that still has the ad; 3 minutes at most, like the wait for a pre-roll.
    holdingForAd() {
      if (!this.adHold) return false;
      if (Date.now() - this.adHold < 15000 && Date.now() - (this.adHoldSince || 0) < 180000) return true;
      this.adHold = 0;
      return false;
    }

    adNotice(kind) {
      if (kind === 'stripped') {
        if (!this.adHold) this.adHoldSince = Date.now();
        this.adHold = Date.now();
      } else {
        if (this.adHold) this.holdEnded = Date.now();
        this.adHold = 0;
      }
      if (kind === 'ended') {
        // The ad break is over. The stream carries on from the backup without
        // a reload (Prism joins the two smoothly); if the picture stays at the
        // backup's lower quality, checkQuality() brings yours back.
        this.adUntil = Date.now() + 4000;
        clearTimeout(this.adTimer);
        this.onStatus('');
        return;
      }
      this.adUntil = Date.now() + 12000;
      this.onStatus(kind === 'swapped' ? 'Ad break: playing an ad-free backup stream' : 'Ad break: ads removed, stream resumes shortly');
      clearTimeout(this.adTimer);
      if (kind !== 'stripped') { this.adTimer = setTimeout(() => this.onStatus(''), 6000); return; }
      // An ad that's cut out leaves the picture waiting once the video already
      // here runs out: keep saying so until it plays again.
      const since = Date.now();
      let waited = false;
      const check = () => {
        if (this.destroyed) return;
        const v = this.video;
        if (v.readyState < 3) waited = true;
        if ((waited && v.readyState >= 3 && !v.paused) || Date.now() - since > 180000) return this.onStatus('');
        this.adTimer = setTimeout(check, 500);
      };
      this.adTimer = setTimeout(check, 500);
    }

    // Segments (by number) that turned out to be ads after the player had
    // already fetched them early: throw away what's buffered from there on,
    // so the ad never plays. The playlist marks them as gaps, so they aren't
    // fetched again; the player steps over the hole.
    // Numbers are per quality (each has its own list), so only the quality the
    // list came from is searched: another quality's piece with the same
    // number is other video, and flushing from there could throw away
    // everything ahead and stall the picture.
    dropAd(seqs, level) {
      setTimeout(() => {
        const hls = this.hls;
        if (!hls || this.destroyed) return;
        const lv = hls.levels?.[level ?? hls.loadLevel];
        let start = Infinity;
        for (const f of lv?.details?.fragments || []) if (seqs.includes(f.sn)) start = Math.min(start, f.start);
        if (!isFinite(start)) return;
        const now = this.video.currentTime;
        const from = Math.max(start, now + 0.05);
        try { hls.trigger(Hls.Events.BUFFER_FLUSHING, { startOffset: from, endOffset: Infinity, type: null }); } catch {}
      }, 50);
    }

    setQuality(q) { this.quality = q; this.lowSince = 0; this.applyQuality(); }

    // A picked quality that quietly slipped (after an ad break or a network
    // hiccup): if the picture stays well below it for 15 seconds, reload at
    // the picked quality, like switching to Source and back by hand.
    checkQuality() {
      const hls = this.hls;
      if (!hls || this.quality === 'auto' || !this.isLive() || this.video.paused || this.suspended) { this.lowSince = 0; return; }
      if (this.adUntil && Date.now() < this.adUntil) { this.lowSince = 0; return; }
      const want = this.wantedLevel();
      const lvl = want >= 0 ? hls.levels[want] : null;
      const h = this.video.videoHeight;
      const slipped = (hls.currentLevel !== want && hls.loadLevel !== want) || (lvl?.height && h && h < lvl.height * 0.8);
      if (!slipped) { this.lowSince = 0; return; }
      if (!this.lowSince) { this.lowSince = Date.now(); return; }
      if (Date.now() - this.lowSince < 15000 || Date.now() - (this.lastRelock || 0) < 60000) return;
      this.lowSince = 0;
      this.lastRelock = Date.now();
      this.applyQuality();
    }
    // The tile changed size (layout, chat, window): pick the fitting quality again.
    checkFit() {
      if (!this.hls || !this.quiet || this.quality !== 'source' || !this.hls.levels.length) return;
      const want = this.fittedLevel();
      if (want !== this.fitLevel) { this.fitLevel = want; this.applyQuality(); }
    }
    wantedLevel() {
      const hls = this.hls;
      if (!hls || !hls.levels.length || this.quality === 'auto') return -1;
      if (this.quality === 'source' && this.quiet) return this.fittedLevel();
      if (this.quality === 'source') return hls.levels.reduce((b, l, i) => (l.bitrate > hls.levels[b].bitrate ? i : b), 0);
      const want = Number(this.quality);
      return hls.levels.reduce((b, l, i) => (Math.abs(l.height - want) < Math.abs(hls.levels[b].height - want) ? i : b), 0);
    }
    // A stream you're not listening to plays the smallest quality that still
    // has at least as many pixels as its tile shows (and the highest frame
    // rate at that size): it looks the same, but decoding 1080p for a small
    // muted tile was most of Prism's memory in multi-view. The stream with
    // the sound and the priority stream stay at Source.
    setQuiet(quiet) {
      quiet = !!quiet;
      if (this.quiet === quiet) return;
      this.quiet = quiet;
      this.lowSince = 0;
      this.applyQuality();
    }
    fittedLevel() {
      const levels = this.hls.levels, v = this.video, dpr = window.devicePixelRatio || 1;
      const top = levels.reduce((b, l, i) => (l.bitrate > levels[b].bitrate ? i : b), 0);
      const w = v.clientWidth * dpr, h = v.clientHeight * dpr;
      if (!w || !h) return top;
      // The picture's size inside the tile (16:9 unless the stream says otherwise).
      const ar = (levels[top].width && levels[top].height) ? levels[top].width / levels[top].height : 16 / 9;
      const showH = Math.min(h, w / ar);
      let best = -1;
      levels.forEach((l, i) => {
        if (!l.height || l.height < showH * 0.95) return;
        const b = best < 0 ? null : levels[best];
        if (!b || l.height < b.height || (l.height === b.height && (l.frameRate || 0) > (b.frameRate || 0))) best = i;
      });
      return best < 0 ? top : best;
    }
    applyQuality() {
      const hls = this.hls;
      if (!hls || !hls.levels.length) return;
      // Once video is playing, switch at the next piece of video rather than
      // throwing away what's loaded: no pause, and the video kept for rewind
      // stays (a hard switch emptied it, so rewind barely went back).
      const playing = this.video.buffered.length > 0;
      const want = this.quality === 'auto' ? -1 : this.wantedLevel();
      hls.capLevelToPlayerSize = this.quality === 'auto';
      if (playing) hls.nextLevel = want; else hls.currentLevel = want;
    }

    // ---- Rewind ----------------------------------------------------------
    liveEdge() { return this.hls?.liveSyncPosition ?? (this.video.buffered.length ? this.video.buffered.end(this.video.buffered.length - 1) : 0); }
    earliest() { return this.video.buffered.length ? this.video.buffered.start(0) : this.video.currentTime; }
    behind() { return this.isLive() ? Math.max(0, this.liveEdge() - this.video.currentTime) : 0; }
    seekBy(sec) {
      if (!this.isLive()) { this.seekTo(this.video.currentTime + sec); return 0; }
      if (!this.hls) return 0;
      const target = Math.max(this.earliest() + 0.5, Math.min(this.liveEdge(), this.video.currentTime + sec));
      // While rewound, don't let the player jump back to live by itself.
      this.hls.config.liveMaxLatencyDuration = Infinity;
      this.rewound = true;
      this.video.currentTime = target;
      this.video.play().catch(() => {});
      if (this.behind() < 2) this.goLive();
      return this.behind();
    }
    goLive() {
      if (!this.hls || !this.isLive()) return;
      this.hls.config.liveMaxLatencyDuration = maxBehind(this.kind);
      this.rewound = false;
      this.driftSince = 0;
      const edge = this.hls.liveSyncPosition;
      if (edge) this.video.currentTime = edge;
      this.video.play().catch(() => {});
    }
    // How much video to keep behind the playhead (can change while playing).
    setBackBuffer(sec) {
      this.rewindSeconds = sec;
      if (this.hls) this.hls.config.backBufferLength = sec;
    }
    canRewind() { return this.rewindSeconds > 0 && this.video.currentTime - this.earliest() > 3; }

    // Stop downloading and decoding while nobody can see or hear it (multi-view
    // is in the background); pick up again at live when it's back.
    suspend() {
      if (this.suspended || this.destroyed) return;
      this.suspended = Date.now();
      clearTimeout(this.retryTimer);
      if (this.hls) { try { this.hls.stopLoad(); } catch {} }
      this.video.pause();
    }
    resume() {
      if (!this.suspended || this.destroyed) return;
      const away = Date.now() - this.suspended;
      this.suspended = 0;
      // Briefly away: carry on from where the download stopped. Longer: reload
      // at live (the old position is long gone from Twitch's playlist).
      if (!this.isLive()) { if (this.hls) try { this.hls.startLoad(); } catch {} this.video.play().catch(() => {}); this.watch(); return; }
      if (!this.hls || away > 20000) { this.reconnecting = away < 5 * 60 * 1000; return this.start(); }
      try { this.hls.startLoad(-1); } catch {}
      this.goLive();
      this.watch();
    }

    setMuted(m) { this.video.muted = m; }
    setVolume(v) {
      this.vol = Math.max(0, Math.min(1, v));
      if (this.audio) { this.video.volume = 1; this.audio.gain.gain.value = this.vol; }
      else this.video.volume = this.vol;
    }

    // "Even out volume": a gentle compressor so loud streams and quiet
    // streams sit at about the same level. Built only when turned on.
    setEven(on) {
      if (!on && !this.audio) return;
      if (!this.audio) {
        const ctx = NativeTwitchPlayer.audioCtx || (NativeTwitchPlayer.audioCtx = new AudioContext());
        const src = ctx.createMediaElementSource(this.video);
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -28; comp.knee.value = 24; comp.ratio.value = 4;
        comp.attack.value = 0.01; comp.release.value = 0.3;
        const makeup = ctx.createGain(); makeup.gain.value = 1.6;
        const gain = ctx.createGain();
        gain.connect(ctx.destination);
        this.audio = { ctx, src, comp, makeup, gain, on: null };
        this.setVolume(this.vol ?? this.video.volume);
      }
      const a = this.audio;
      if (a.on === on) return;
      a.on = on;
      try { a.src.disconnect(); a.comp.disconnect(); a.makeup.disconnect(); } catch {}
      if (on) { a.src.connect(a.comp); a.comp.connect(a.makeup); a.makeup.connect(a.gain); }
      else a.src.connect(a.gain);
      if (a.ctx.state === 'suspended') a.ctx.resume().catch(() => {});
    }

    stopHls() {
      clearTimeout(this.retryTimer);
      clearTimeout(this.endCheck); this.endCheck = null;
      clearInterval(this.watchTimer);
      if (this.hls) { try { this.hls.destroy(); } catch {} this.hls = null; }
    }

    destroy() {
      this.destroyed = true;
      clearTimeout(this.adTimer);
      this.stopHls();
      if (this.audio) { try { this.audio.src.disconnect(); this.audio.gain.disconnect(); } catch {} this.audio = null; }
      this.video.removeAttribute('src');
      try { this.video.load(); } catch {}
      if (this.kind === 'twitch') prism.twitchStream.forget(this.login);
    }
  }

  window.NativeTwitchPlayer = NativeTwitchPlayer;
  // Start reading the video library early when streams are about to play.
  NativeTwitchPlayer.preload = () => loadHls().catch(() => {});
})();
