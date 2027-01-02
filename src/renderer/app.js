/* global prism, parseStream, PrismChat */
(async function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids) if (kid != null) el.append(kid);
    return el;
  };

  const info = await prism.info();
  let S = await prism.settings.get();
  if ((S.streams || []).length) window.NativeTwitchPlayer?.preload();
  window.PRISM_MOTION = S.animations !== false;
  const PLAT_NAMES = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', kick: 'Kick', vod: 'Twitch' };

  let toastTimer;
  function toast(msg, action, ms) {
    const t = $('#toast');
    t.textContent = msg;
    if (action) {
      t.append(h('button', { class: 'toast-act', text: action.label, onclick: () => { t.hidden = true; action.run(); } }));
    }
    const was = t.hidden;
    t.hidden = false;
    if (was) Motion.drawer(t, 'bottom');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms || (action ? 6000 : 2600));
  }

  const save = (patch) => prism.settings.set(patch).then((s) => (S = s));

  // Site icons: each platform's own favicon (as shown on its browser tab).
  // Uses the icon the site itself reports once its tab has loaded, and a
  // favicon lookup before that. Falls back to the short text if offline.
  const SITE_DOMAINS = { twitch: 'twitch.tv', youtube: 'youtube.com', tiktok: 'tiktok.com', kick: 'kick.com' };
  const FALLBACK_TEXT = { twitch: 'TW', youtube: 'YT', tiktok: 'TT', kick: 'K' };
  const iconUrl = (p) => (S.favicons || {})[p] || `https://www.google.com/s2/favicons?domain=${SITE_DOMAINS[p]}&sz=64`;
  function siteIcon(p, cls = 'fav') {
    if (p === 'vod') p = 'twitch';
    const img = h('img', { class: cls, src: iconUrl(p), alt: PLAT_NAMES[p], 'data-fav-img': p, draggable: 'false' });
    img.addEventListener('error', () => {
      const t = h('span', { class: cls + ' fav-text p-' + p, text: FALLBACK_TEXT[p] });
      img.replaceWith(t);
    }, { once: true });
    return img;
  }
  function paintSidebarIcons() {
    for (const el of $$('.ic[data-fav]')) {
      el.textContent = '';
      el.append(siteIcon(el.dataset.fav));
    }
  }
  function rememberFavicon(p, url) {
    if (!/^https:\/\//.test(url) || (S.favicons || {})[p] === url) return;
    S.favicons = { ...(S.favicons || {}), [p]: url };
    save({ favicons: S.favicons });
    for (const img of $$(`img[data-fav-img="${p}"]`)) img.src = url;
  }
  const keyOf = (s) => s.platform + ':' + s.id;

  // =========================================================================
  // Views
  // =========================================================================
  let currentView = null;
  function showView(name) {
    if (name === 'kick' && !S.showKick) name = 'multiview';
    if (currentView === name) return;
    const prev = currentView;
    currentView = name;
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    $('#add-form').style.visibility = name === 'multiview' || name === 'rp' ? 'visible' : 'hidden';
    if (Browse[name]) Browse[name].show();
    if (prev && Browse[prev]) Browse[prev].hide();
    if (name === 'settings') renderSettings();
    if (name === 'rp') RP.show(); else RP.hide();
    if (prev === 'twitch') refreshChatAuth(); // you may have just signed in
    if (name === 'multiview') requestAnimationFrame(layout);
    backgroundMultiview(name !== 'multiview');
    if (name !== 'rp') npCloseCard();
    save({ lastView: name === 'settings' ? S.lastView : name });
  }
  $$('.nav-btn').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

  // =========================================================================
  // Browse tabs (full Twitch / YouTube / TikTok / Kick sites, signed in)
  // =========================================================================
  const Browse = {};
  for (const platform of ['twitch', 'youtube', 'tiktok', 'kick']) {
    const root = $('#view-' + platform);
    const p = info.platforms[platform];
    let wv = null;
    let lastUrl = p.home;
    let unloadTimer = null;
    // TikTok starts muted (videos autoplay as you scroll); the speaker button
    // turns sound on for this visit.
    let muted = platform === 'tiktok' && S.tiktokMuted !== false;
    const soundBtn = h('button', { class: 'icon-btn sound-btn', onclick: () => { muted = !muted; applySound(); } });
    function applySound() {
      soundBtn.textContent = muted ? '🔇' : '🔊';
      soundBtn.title = muted ? 'Sound off — click to hear this tab' : 'Sound on — click to mute this tab';
      soundBtn.classList.toggle('off', muted);
      try { wv?.setAudioMuted(muted); } catch {}
    }
    applySound();

    const urlEl = h('div', { class: 'url' });
    const addBtn = h('button', { class: 'btn btn-accent', text: '+ Multi-view', hidden: true, onclick: () => {
      const parsed = parseStream(lastUrl);
      if (parsed) { addStream(parsed); showView('multiview'); }
    } });
    const bar = h('div', { class: 'browse-bar' },
      h('button', { class: 'icon-btn', title: 'Back', text: '←', onclick: () => wv?.canGoBack() && wv.goBack() }),
      h('button', { class: 'icon-btn', title: 'Forward', text: '→', onclick: () => wv?.canGoForward() && wv.goForward() }),
      h('button', { class: 'icon-btn', title: 'Reload', text: '⟳', onclick: () => wv?.reload() }),
      h('button', { class: 'icon-btn', title: 'Home', text: '⌂', onclick: () => wv?.loadURL(p.home) }),
      urlEl,
      soundBtn,
      platform === 'tiktok' ? null : addBtn
    );
    root.append(bar);

    const onNav = () => {
      if (!wv) return;
      lastUrl = wv.getURL();
      urlEl.textContent = lastUrl.replace(/^https?:\/\//, '');
      const parsed = parseStream(lastUrl);
      addBtn.hidden = !(parsed && parsed.platform === platform && (parsed.id || parsed.resolve));
      // Google still refused sign-in inside the app: say what else works.
      if (/accounts\.google\.com\/v3\/signin\/rejected/.test(lastUrl)) {
        const site = { kick: 'Kick', twitch: 'Twitch', tiktok: 'TikTok', youtube: 'YouTube' }[platform];
        toast(platform === 'youtube'
          ? 'Google refused sign-in inside the app. Press "Try again" once; Google sometimes lets it through the second time.'
          : `Google refused sign-in inside the app. You can sign in to ${site} with your email and password instead: on ${site}'s login, use "Forgot password" to set one for your Google-made account.`, null, 15000);
      }
    };

    function load() {
      if (wv) return;
      const attrs = { partition: p.partition, src: lastUrl, allowpopups: true, webpreferences: 'backgroundThrottling=yes' };
      if (platform === 'twitch') attrs.preload = info.twitchPreload; // ad handling on the full site too
      wv = h('webview', attrs);
      wv.addEventListener('did-navigate', onNav);
      wv.addEventListener('page-favicon-updated', (e) => {
        const url = (e.favicons || []).find((u) => /^https:/.test(u) && !/\.svg(\?|$)/i.test(u)) || (e.favicons || [])[0];
        if (url) rememberFavicon(platform, url);
      });
      wv.addEventListener('did-navigate-in-page', onNav);
      wv.addEventListener('dom-ready', onNav, { once: true });
      wv.addEventListener('dom-ready', applySound);
      if (platform === 'youtube') wv.addEventListener('dom-ready', applyYouTubeRows);
      root.append(wv);
    }

    function unload() {
      if (!wv) return;
      if (wv.isCurrentlyAudible?.()) { unloadTimer = setTimeout(unload, 60000); return; }
      try { lastUrl = wv.getURL() || lastUrl; } catch {}
      wv.remove();
      wv = null;
    }

    // YouTube Row Fixer: choose how many videos sit in each row.
    let rowCssKey = null;
    async function applyYouTubeRows() {
      if (!wv || platform !== 'youtube') return;
      try {
        if (rowCssKey) { await wv.removeInsertedCSS(rowCssKey); rowCssKey = null; }
        const n = Number(S.youtubeRowCount) || 0;
        if (!n) return;
        rowCssKey = await wv.insertCSS(`
          ytd-rich-grid-renderer {
            --ytd-rich-grid-items-per-row: ${n} !important;
            --ytd-rich-grid-posts-per-row: ${n} !important;
            --ytd-rich-grid-slim-items-per-row: ${n + 1} !important;
            --ytd-rich-grid-game-cards-per-row: ${n + 1} !important;
          }
          ytd-rich-grid-row, ytd-rich-grid-row > #contents { display: contents !important; }
        `);
      } catch {}
    }

    Browse[platform] = {
      applyYouTubeRows,
      show() { clearTimeout(unloadTimer); load(); },
      hide() {
        clearTimeout(unloadTimer);
        if (S.unloadInactiveTabs) unloadTimer = setTimeout(unload, 120000);
      },
      reload() { if (wv) wv.reload(); },
      destroy() { clearTimeout(unloadTimer); lastUrl = p.home; if (wv) { wv.remove(); wv = null; } }
    };
  }

  // =========================================================================
  // Multi-view
  // =========================================================================
  const stage = $('#stage');
  const tiles = new Map(); // key -> { el, wv, stream, ready }
  let streams = Array.isArray(S.streams) ? S.streams : [];
  // Streams start muted: click a tile's speaker (or press 1–9 then M) to hear one.
  if (S.startMuted) for (const x of streams) { x.muted = true; x.ducked = false; }
  let focusKey = streams[0] ? keyOf(streams[0]) : null;
  let chatKey = null;
  const MERGED = 'merged:all'; // chatKey of the merged chat (every Twitch chat in one list)
  let sendTo = null;           // channel a message typed in merged chat goes to

  const visibleStreams = () => streams.filter((s) => s.platform !== 'kick' || S.showKick);
  // Past broadcasts and clips have no live chat.
  const chatStreams = () => visibleStreams().filter((s) => !s.chatOff && s.platform !== 'vod');
  const persistStreams = () => save({ streams: streams.map(({ forceEmbed, popped, ...rest }) => rest) });

  function playerUrl(s) {
    if (s.platform === 'twitch') return `https://player.twitch.tv/?channel=${encodeURIComponent(s.id)}&parent=twitch.tv&autoplay=true&muted=false`;
    if (s.platform === 'youtube') return `https://www.youtube.com/embed/${encodeURIComponent(s.id)}?autoplay=1&playsinline=1&rel=0&iv_load_policy=3`;
    if (s.platform === 'kick') return `https://player.kick.com/${encodeURIComponent(s.id)}?autoplay=true&muted=false`;
    if (s.platform === 'vod') return s.id.startsWith('clip-')
      ? `https://clips.twitch.tv/embed?clip=${encodeURIComponent(s.id.slice(5))}&parent=twitch.tv&autoplay=true`
      : `https://player.twitch.tv/?video=${encodeURIComponent(s.id)}&parent=twitch.tv&autoplay=true`;
  }

  // Start players one after another (the one with sound first), so the first
  // stream appears quickly instead of all of them loading at once.
  const startQueue = [];
  let starting = false;
  function queueStart(player, first) {
    if (first) startQueue.unshift(player); else startQueue.push(player);
    if (starting) return;
    starting = true;
    const next = () => {
      const p = startQueue.shift();
      if (!p) { starting = false; return; }
      if (!p.destroyed) p.start();
      setTimeout(next, 120);
    };
    requestAnimationFrame(next);
  }

  const useNative = (s) => !s.forceEmbed && s.player !== 'embed' && window.NativeTwitchPlayer && (window.Hls ? window.Hls.isSupported() : !!window.MediaSource) &&
    ((s.platform === 'twitch' && S.twitchPlayer !== 'embed') || (s.platform === 'kick' && S.kickPlayer !== 'embed') ||
     (s.platform === 'youtube' && S.youtubePlayer !== 'embed') || s.platform === 'vod');
  // Streams shown in the grid (popped-out ones play in their own window).
  const stageStreams = () => visibleStreams().filter((s) => !s.popped);

  // ---- Past broadcasts and clips in multi-view ------------------------------
  const fmtClock = (sec) => {
    sec = Math.max(0, Math.floor(sec));
    const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
    return (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
  };
  let posSaveTimer = null;
  function rememberVodPosition(id, sec, dur) {
    const all = { ...(S.vodPositions || {}) };
    if (dur && sec > dur - 30) delete all[id]; else all[id] = Math.floor(sec);
    const keys = Object.keys(all);
    if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete all[k];
    S.vodPositions = all;
    clearTimeout(posSaveTimer);
    posSaveTimer = setTimeout(() => save({ vodPositions: S.vodPositions }), 3000);
  }
  // Play/pause, a seek bar and the time, for a past broadcast or clip tile.
  function vodControls(s, player, vodId, isClip) {
    const play = h('button', { class: 'tile-btn', title: 'Play / pause · Space', text: '❚❚' });
    const bar = h('input', { type: 'range', class: 'vod-seek', min: 0, max: 1, step: 1, value: 0, title: 'Seek' });
    const time = h('span', { class: 'vod-time', text: '0:00' });
    let dragging = false;
    play.onclick = () => { player.togglePause(); paint(); };
    bar.addEventListener('input', () => { dragging = true; time.textContent = fmtClock(bar.value) + ' / ' + fmtClock(player.duration()); });
    bar.addEventListener('change', () => { player.seekTo(Number(bar.value)); dragging = false; });
    const v = player.video;
    function paint() {
      const dur = player.duration(), pos = player.position();
      play.textContent = v.paused ? '▶' : '❚❚';
      if (!dragging) { bar.max = Math.max(1, Math.floor(dur)); bar.value = Math.floor(pos); time.textContent = fmtClock(pos) + (dur ? ' / ' + fmtClock(dur) : ''); }
      bar.style.setProperty('--fill', dur ? (pos / dur) * 100 + '%' : '0%');
    }
    v.addEventListener('timeupdate', () => {
      paint();
      if (vodId && !isClip && player.position() > 5) rememberVodPosition(vodId, player.position(), player.duration());
    });
    v.addEventListener('play', paint); v.addEventListener('pause', paint); v.addEventListener('loadedmetadata', paint);
    return h('div', { class: 'vod-controls' }, play, bar, time);
  }
  // The list of a channel's past broadcasts, highlights and clips.
  let vodData = null, vodTab = 'videos';
  async function openVodBrowser(login) {
    $('#vods').hidden = false;
    $('#vods-title').textContent = login + ' · past broadcasts & clips';
    $('#vods-tabs').textContent = '';
    $('#vods-list').textContent = '';
    $('#vods-list').append(h('div', { class: 'rp-empty', text: 'Loading…' }));
    const r = await prism.twitchVideos(login).catch((e) => ({ error: String(e) }));
    if ($('#vods').hidden) return;
    if (r.error) { $('#vods-list').textContent = ''; $('#vods-list').append(h('div', { class: 'rp-empty', text: r.error })); return; }
    vodData = { ...r, login };
    $('#vods-title').textContent = (r.name || login) + ' · past broadcasts & clips';
    vodTab = r.videos.length ? 'videos' : 'clipsWeek';
    renderVods();
  }
  function renderVods() {
    const d = vodData;
    const tabs = [['videos', 'Broadcasts', d.videos], ['highlights', 'Highlights', d.highlights], ['clipsWeek', 'Clips this week', d.clipsWeek], ['clipsAll', 'Top clips', d.clipsAll]];
    const bar = $('#vods-tabs');
    bar.textContent = '';
    for (const [k, label, list] of tabs) {
      bar.append(h('button', { class: k === vodTab ? 'on' : '', text: `${label} (${list.length})`, onclick: () => { vodTab = k; renderVods(); } }));
    }
    const list = $('#vods-list');
    list.textContent = '';
    const items = tabs.find((x) => x[0] === vodTab)[2];
    if (!items.length) { list.append(h('div', { class: 'rp-empty', text: vodTab.startsWith('clips') ? 'No clips here.' : 'Nothing saved here. (Some streamers don\'t keep past broadcasts.)' })); return; }
    const isClip = vodTab.startsWith('clips');
    const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
    for (const v of items) {
      const id = isClip ? v.slug : v.id;
      const pos = !isClip && (S.vodPositions || {})[v.id];
      const card = h('button', { class: 'vod-card', title: v.title, onclick: () => {
        $('#vods').hidden = true;
        openVod({ type: isClip ? 'clip' : 'vod', id, channel: d.login, channelName: d.name, title: v.title });
      } },
      h('div', { class: 'vod-thumb' },
        v.thumb ? h('img', { src: v.thumb, loading: 'lazy', alt: '' }) : h('div', { class: 'vod-nothumb', text: 'Processing' }),
        h('span', { class: 'vod-len', text: fmtClock(v.seconds) }),
        pos && v.seconds ? h('span', { class: 'vod-progress', style: `width:${Math.min(100, (pos / v.seconds) * 100)}%` }) : null),
      h('div', { class: 'vod-title', text: v.title }),
      h('div', { class: 'vod-meta', text: [ago(v.at), fmtViewers(v.views) + ' views', isClip && v.by ? 'clipped by ' + v.by : v.game].filter(Boolean).join(' · ') }));
      list.append(card);
    }
  }
  $('#vods-close').addEventListener('click', () => ($('#vods').hidden = true));
  $('#vods').addEventListener('click', (e) => { if (e.target.id === 'vods') $('#vods').hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#vods').hidden = true; });

  function openVod(item) {
    const id = item.type === 'clip' ? 'clip-' + item.id : 'v' + String(item.id).replace(/^v/, '');
    const key = 'vod:' + id;
    if (streams.some((x) => keyOf(x) === key)) { showView('multiview'); return toast('Already in multi-view.'); }
    const anyUnmuted = streams.some((x) => !x.muted && (x.platform !== 'kick' || S.showKick));
    streams.push({ platform: 'vod', id, channel: item.channel, label: `${item.channelName || item.channel} · ${item.title || (item.type === 'clip' ? 'Clip' : 'Past broadcast')}`.slice(0, 80),
      muted: !!S.startMuted || (S.singleAudio && anyUnmuted) });
    persistStreams();
    renderStage();
    showView('multiview');
    const pos = item.type !== 'clip' && (S.vodPositions || {})[String(item.id).replace(/^v/, '')];
    toast(pos ? `Picking up where you left off (${fmtClock(pos)}).` : item.type === 'clip' ? 'Playing the clip.' : 'Playing the past broadcast.');
  }

  function makeTile(s) {
    const key = keyOf(s);
    const muteBtn = h('button', { class: 'tile-btn', title: 'Sound', onclick: () => setMuted(key, !s.muted) });
    const mutedTag = h('div', { class: 'tile-muted', text: 'Muted' });
    const statusEl = h('div', { class: 'tile-status', hidden: true });
    const infoEl = h('div', { class: 'tile-info' });
    const extra = h('div', { class: 'tile-extra' });
    const t = { el: null, stream: s, ready: false, muteBtn, mutedTag, statusEl, infoEl };

    let media;
    if (useNative(s)) {
      // Lightweight player: a <video> in this window, no extra browser process.
      const isClip = s.platform === 'vod' && s.id.startsWith('clip-');
      const vodId = s.platform === 'vod' ? (isClip ? s.id.slice(5) : s.id.replace(/^v/, '')) : null;
      const player = new NativeTwitchPlayer(vodId || s.id, {
        kind: s.platform === 'vod' ? (isClip ? 'clip' : 'vod') : s.platform,
        startAt: vodId && !isClip ? Number((S.vodPositions || {})[vodId]) || 0 : 0,
        rewindSeconds: Number(S.rewindSeconds) || 0,
        onStatus: (msg) => {
          if (msg === statusEl.dataset.msg) return;
          statusEl.dataset.msg = msg || '';
          statusEl.textContent = msg; statusEl.hidden = !msg;
          if (/^Ad break/.test(msg || '')) Motion.shield(statusEl);
        },
        onLive: (live) => setTileOffline(t, !live),
        onLevels: (levels) => {
          const opts = [['auto', 'Auto (fit tile)'], ['source', 'Source']];
          const seen = new Set();
          for (const l of levels.sort((a, b) => b.height - a.height)) {
            if (!l.height || seen.has(l.height)) continue;
            seen.add(l.height);
            opts.push([String(l.height), l.height + 'p' + (l.fps > 30 ? l.fps : '')]);
          }
          quality.textContent = '';
          for (const [v, label] of opts) quality.append(h('option', { value: v, text: label }));
          const q = s.quality || S.defaultQuality || 'source';
          quality.value = opts.some(([v]) => v === q) ? q : 'source';
        },
        onFatal: (why, { quiet } = {}) => {
          // Fall back to the site's own player for this stream. Quiet: a
          // YouTube video that isn't live right now, which YouTube's player
          // shows (a past video, a premiere, a stream that just ended).
          if (!quiet) toast(`Switched ${s.label || s.id} to ${PLAT_NAMES[s.platform]}'s player (${why}).`);
          s.forceEmbed = true;
          t.destroy();
          tiles.delete(key);
          renderStage();
        }
      });
      const quality = h('select', { class: 'tile-select', title: 'Quality', onchange: () => {
        s.quality = quality.value; player.setQuality(s.quality); persistStreams();
      } }, h('option', { value: 'auto', text: 'Auto' }));
      const volume = volumeSlider(s, 'tile-volume', () => {
        if (s.muted && s.volume > 0) setMuted(key, false);
        else applyMute(t, { fromSlider: true });
        if (!$('#mixer-panel').hidden) renderMixer();
      });
      if (s.platform === 'vod') extra.append(vodControls(s, player, vodId, isClip));
      extra.append(volume, quality);
      // Rewind / go live / clip
      if (Number(S.rewindSeconds) > 0 && s.platform !== 'vod') {
        extra.append(h('button', { class: 'tile-btn', title: 'Rewind 10s (Shift: 30s) · ←', text: '⟲',
          onclick: (e) => {
            const before = player.behind();
            player.seekBy(e.shiftKey ? -30 : -10);
            paintBehind(t);
            if (player.behind() - before < 1) toast('Nothing to rewind yet: Prism keeps the last ' + (S.rewindSeconds || 60) + ' seconds once a stream has played that long.');
          } }));
      }
      if (s.platform === 'twitch') extra.append(h('button', { class: 'tile-btn', title: `Save the last ${S.clipSeconds || 60}s as a clip · K`, text: '✂', onclick: () => saveClip(s) }));
      t.behindEl = h('button', { class: 'tile-behind', hidden: true, title: 'Jump back to live · L', onclick: () => { player.goLive(); paintBehind(t); Motion.live(t.el); } });
      player.setQuality(s.quality || S.defaultQuality || 'source');
      player.setVolume(s.volume ?? 1);
      media = player.video;
      media.className = 'tile-video';
      media.addEventListener('dblclick', () => (document.fullscreenElement ? document.exitFullscreen() : t.el.requestFullscreen().catch(() => {})));
      t.ready = true;
      t.player = player;
      t.setAudio = (muted) => player.setMuted(muted);
      t.setVol = (v) => player.setVolume(v);
      if (S.evenVolume) player.setEven(true);
      t.reload = () => player.start();
      t.destroy = () => { player.destroy(); t.el.remove(); };
      queueStart(player, !s.muted && !s.ducked);
    } else {
      const wvAttrs = { partition: info.platforms[s.platform].partition, src: playerUrl(s), webpreferences: 'backgroundThrottling=no' };
      if (s.platform === 'twitch') wvAttrs.preload = info.twitchPreload;
      if (s.platform === 'youtube') wvAttrs.httpreferrer = 'https://www.youtube.com/';
      const wv = h('webview', wvAttrs);
      media = wv;
      t.wv = wv;
      t.setAudio = (muted) => { if (t.ready) try { wv.setAudioMuted(muted); } catch {} };
      t.setVol = (v) => {
        t.wantVol = v;
        if (t.ready) wv.executeJavaScript(`document.querySelectorAll('video').forEach((el) => { el.volume = ${Math.max(0, Math.min(1, v))}; })`).catch(() => {});
      };
      t.reload = () => wv.reload();
      t.destroy = () => t.el.remove();
      if (s.platform === 'youtube') {
        // While multi-view is in the background, a muted YouTube video pauses
        // (like the lightweight player's streams); back in multi-view it
        // plays again, at live for a live stream.
        t.suspend = () => {
          if (t.suspended || !t.ready) return;
          t.suspended = true;
          wv.executeJavaScript(`document.querySelectorAll('video').forEach((v) => v.pause())`).catch(() => {});
        };
        t.resume = () => {
          if (!t.suspended) return;
          t.suspended = false;
          wv.executeJavaScript(`(() => {
            const p = document.getElementById('movie_player');
            try { if (p && p.getVideoData && p.getVideoData().isLive && p.seekToLiveHead) p.seekToLiveHead(); } catch {}
            try { if (p && p.playVideo) return p.playVideo(); } catch {}
            document.querySelectorAll('video').forEach((v) => v.play().catch(() => {}));
          })()`).catch(() => {});
        };
      }
      wv.addEventListener('dom-ready', () => { t.ready = true; t.suspended = false; applyMute(t); });
      wv.addEventListener('media-started-playing', () => { if (t.wantVol != null) t.setVol(t.wantVol); });
    }

    const bar = h('div', { class: 'tile-bar' },
      h('span', { class: 'tile-grip', title: 'Drag to move' , text: '⠿' }),
      h('span', { class: 'tile-label', title: PLAT_NAMES[s.platform] }, siteIcon(s.platform, 'fav fav-sm'), s.label || s.id),
      h('div', { class: 'grow' }),
      extra,
      muteBtn,
      h('button', { class: 'tile-btn', title: 'More', text: '⋯', onclick: (e) => openTileMenu(e, key) }),
      // Makes this the big one; on the one that's already big, full screen.
      h('button', { class: 'tile-btn tile-expand', title: 'Make main (Focus layout)', text: '⤢', onmouseenter: (e) => {
        e.currentTarget.title = S.layout === 'focus' && focusKey === key ? 'Full screen (double-click the video too)' : 'Make main (Focus layout)';
      }, onclick: () => {
        if (S.layout === 'focus' && focusKey === key) { document.fullscreenElement ? document.exitFullscreen() : t.el.requestFullscreen().catch(() => {}); return; }
        focusKey = key;
        if (S.layout !== 'focus') setLayout('focus');
    else { const before = Motion.snap([...tiles.values()].map((x) => x.el)); layout(); Motion.flip(before, [...tiles.values()].map((x) => x.el)); }
      } }),
      h('button', { class: 'tile-btn', title: 'Show this chat', text: 'Chat', onclick: () => setChat(key) }),
      h('button', { class: 'tile-btn', title: 'Reload', text: '⟳', onclick: () => t.reload() }),
      h('button', { class: 'tile-btn', title: 'Remove', text: '✕', onclick: () => removeStream(key) })
    );
    // Shown over the tile when the streamer is offline.
    t.offEl = h('div', { class: 'tile-offline', hidden: true },
      h('div', { class: 'off-badge', text: 'OFFLINE' }),
      h('div', { class: 'off-name', text: s.label || s.id }),
      h('div', { class: 'off-when' }),
      h('div', { class: 'off-fill', hidden: true }),
      h('div', { class: 'off-actions' },
        h('button', { class: 'btn', text: 'Check now', onclick: () => t.reload() }),
        h('button', { class: 'btn off-keep', hidden: true, text: 'Keep waiting', title: "Don't switch this tile to another channel", onclick: () => { s.keepWaiting = true; persistStreams(); AutoFill.paint(t); } }),
        h('button', { class: 'btn off-now', hidden: true, text: 'Switch now', onclick: () => AutoFill.fill(t, true) }),
        s.platform === 'twitch' ? h('button', { class: 'btn', text: 'Past broadcasts', onclick: () => openVodBrowser(s.id) }) : null,
        h('button', { class: 'btn', text: 'Remove', onclick: () => removeStream(key) })));
    t.el = h('div', { class: 'tile', 'data-key': key }, media, t.offEl, bar, infoEl, statusEl, mutedTag, t.behindEl || null);
    t.el.addEventListener('mouseenter', () => (hoveredKey = key));
    t.el.addEventListener('mouseleave', () => { if (hoveredKey === key) hoveredKey = null; });
    // Drag to move: anywhere on a lightweight player's video, or by the name / ⠿ handle.
    bar.querySelector('.tile-label').addEventListener('pointerdown', (e) => startTileDrag(e, key));
    bar.querySelector('.tile-grip').addEventListener('pointerdown', (e) => startTileDrag(e, key));
    if (media.tagName === 'VIDEO') {
      media.draggable = false;
      media.addEventListener('pointerdown', (e) => startTileDrag(e, key));
    }
    // Ctrl + click: make this the priority stream (big, with sound and its chat).
    // Site players (YouTube, Twitch's player) take their own clicks, so for
    // those Ctrl + click works on the tile's top bar.
    const prioClick = (e) => {
      if (!e.ctrlKey || e.button !== 0) return;
      if (e.target.closest('button, input, select')) return;
      e.preventDefault();
      e.stopPropagation();
      setPriority(key);
    };
    t.el.addEventListener('pointerdown', prioClick, true);
    paintTileInfo(t);
    tiles.set(key, t);
    applyMute(t);
    return t;
  }

  // While another tab is in front (YouTube, say), multi-view streams you can't
  // hear stop downloading and decoding, so they don't slow that tab down.
  // Streams you're listening to keep playing. Back in multi-view, they resume
  // at live.
  let bgTimer = null;
  function backgroundMultiview(away) {
    clearInterval(bgTimer);
    if (!away) { for (const t of tiles.values()) { t.player?.resume(); t.resume?.(); } return; }
    // Checked every few seconds, so streams that start while you're away
    // (at launch, say) are caught too.
    let first = Date.now();
    bgTimer = setInterval(() => {
      if (Date.now() - first < 8000) return;
      for (const t of tiles.values()) {
        if (!t.stream.muted) continue;
        if (t.player) t.player.suspend(); else t.suspend?.();
      }
    }, 4000);
  }

  // What a stream sounds like: muted, "ducked" (quiet in the background
  // while another stream has the sound), or at its own volume.
  const duckLevel = () => Math.max(0.05, Math.min(0.6, Number(S.duckLevel) || 0.2));
  function applyMute(t, opts = {}) {
    const st = t.stream;
    const ducked = !st.muted && st.ducked;
    t.muteBtn.textContent = st.muted ? '🔇' : ducked ? '🔉' : '🔊';
    t.mutedTag.hidden = !st.muted && !ducked;
    t.mutedTag.textContent = st.muted ? 'Muted' : 'Quiet';
    t.setAudio(!!st.muted);
    if (!st.muted && t.player?.suspended) t.player.resume();
    if (!st.muted && t.suspended) t.resume?.();
    t.setVol?.((st.volume ?? 1) * (ducked ? duckLevel() : 1));
    // Full rewind buffer only for the stream you're listening to (or the
    // priority one); the rest keep 15 seconds, which saves a lot of memory.
    if (t.player) {
      const full = Number(S.rewindSeconds) || 0;
      const hasSound = !st.muted && !st.ducked;
      let prio = null;
      try { prio = prioKey; } catch {} // not set up yet during start-up
      t.player.setBackBuffer(hasSound || keyOf(st) === prio ? full : Math.min(full, 15));
      // Muted streams play the quality that fits their tile (Settings → Performance).
      t.player.setQuiet(S.quietFit !== false && !hasSound && keyOf(st) !== prio);
    }
    if (!opts.fromSlider && typeof renderMixer === 'function' && !$('#mixer-panel').hidden) renderMixer();
    syncSliders(t);
  }
  // Give one stream the sound; the others are muted or turned down,
  // depending on Settings → "Other streams".
  function soloSound(key) {
    const duck = S.backgroundAudio === 'duck';
    for (const x of streams) {
      if (keyOf(x) === key) { x.muted = false; x.ducked = false; }
      else if (duck) { x.muted = false; x.ducked = true; }
      else { x.muted = true; x.ducked = false; }
    }
    for (const t of tiles.values()) applyMute(t);
    persistStreams();
  }

  function setMuted(key, muted) {
    const st = streams.find((x) => keyOf(x) === key);
    if (!st) return;
    if (!muted && S.singleAudio) return soloSound(key);
    st.muted = muted;
    st.ducked = false;
    for (const t of tiles.values()) applyMute(t);
    persistStreams();
  }

  let staged = false;
  function renderStage() {
    try { Raids.syncSoon(); } catch {} // (not set up yet during startup)
    const before = staged ? Motion.snap([...tiles.values()].map((x) => x.el)) : null;
    const vis = stageStreams();
    const keys = new Set(vis.map(keyOf));
    for (const [k, t] of tiles) if (!keys.has(k)) { t.destroy(); tiles.delete(k); }
    vis.forEach((s, i) => {
      const k = keyOf(s);
      let t = tiles.get(k);
      if (!t) { t = makeTile(s); stage.append(t.el); }
      t.el.style.order = i; // reorder with CSS so players never reload
    });
    if (!focusKey || !keys.has(focusKey)) focusKey = vis[0] ? keyOf(vis[0]) : null;
    $('#empty').hidden = vis.length > 0;
    // Nothing playing: no empty chat column or stream-only buttons.
    document.body.classList.toggle('no-streams', !vis.length);
    const count = vis.length ? `${vis.length} stream${vis.length > 1 ? 's' : ''}` : '';
    if (staged && count && count !== $('#stage-count').textContent) requestAnimationFrame(() => Motion.bump($('#stage-count')));
    $('#stage-count').textContent = count;
    renderChatTabs();
    renderSideLive();
    layout();
    Motion.flip(before, [...tiles.values()].map((x) => x.el), { enterNew: true });
    staged = true;
  }

  function layout() {
    // Only lay out streams whose player tile exists (a resize can fire mid-update).
    const vis = stageStreams().filter((s) => tiles.has(keyOf(s)));
    const n = vis.length;
    const W = stage.clientWidth - 20;
    const H = stage.clientHeight - 10;
    const gap = 6;
    stage.classList.toggle('focus', S.layout === 'focus' && n > 1);
    for (const t of tiles.values()) {
      t.el.classList.toggle('chat-target', keyOf(t.stream) === (chatKey === MERGED ? 'twitch:' + mergedTarget() : chatKey) && n > 1);
      t.el.classList.remove('main');
      t.el.style.width = t.el.style.height = t.el.style.gridRow = t.el.style.gridColumn = '';
    }
    if (!n || W <= 0 || H <= 0) return;

    if (S.layout === 'focus' && n > 1) {
      const sideW = Math.max(220, Math.min(W * 0.24, 420));
      stage.style.gridTemplateColumns = `1fr ${sideW}px`;
      stage.style.gridTemplateRows = '';
      stage.style.alignContent = 'start';
      stage.style.overflowY = 'auto';
      let side = 0;
      vis.forEach((s) => {
        const t = tiles.get(keyOf(s));
        if (keyOf(s) === focusKey) {
          t.el.classList.add('main');
          t.el.style.gridColumn = '1';
          t.el.style.gridRow = `1 / span ${n - 1}`;
          t.el.style.height = H + 'px';
          t.el.style.order = -1;
        } else {
          t.el.style.gridColumn = '2';
          t.el.style.order = ++side;
        }
      });
      return;
    }

    // Grid: choose the column count that makes each 16:9 tile as big as possible.
    let best = { cols: 1, w: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const w = Math.min((W - gap * (cols - 1)) / cols, ((H - gap * (rows - 1)) / rows) * 16 / 9);
      if (w > best.w) best = { cols, w };
    }
    stage.style.gridTemplateColumns = `repeat(${best.cols}, ${Math.floor(best.w)}px)`;
    stage.style.gridTemplateRows = '';
    stage.style.alignContent = 'center';
    stage.style.overflowY = 'hidden';
    vis.forEach((s, i) => { tiles.get(keyOf(s)).el.style.order = i; });
  }
  new ResizeObserver(() => layout()).observe(stage);

  function setLayout(mode) {
    S.layout = mode;
    setTimeout(() => paintPriority?.(), 0);
    $$('#layout-seg button').forEach((b) => b.classList.toggle('on', b.dataset.layout === mode));
    save({ layout: mode });
    const before = Motion.snap([...tiles.values()].map((x) => x.el));
    layout();
    Motion.flip(before, [...tiles.values()].map((x) => x.el));
  }
  $$('#layout-seg button').forEach((b) => b.addEventListener('click', () => setLayout(b.dataset.layout)));

  async function addStream(parsed) {
    if (!parsed) return toast("That doesn't look like a Twitch name or a Twitch / YouTube / Kick link.");
    if (parsed.platform === 'vod') return openVod({ type: parsed.type, id: parsed.id, channel: parsed.channel || '', title: '' });
    if (parsed.platform === 'kick' && !S.showKick) return toast('Turn on Kick in Settings to add Kick streams.');
    if (parsed.resolve) {
      toast('Finding the live stream…');
      const id = await prism.youtubeResolveLive(parsed.resolve);
      if (!id) return toast("That channel isn't live right now.");
      parsed = { platform: 'youtube', id, label: decodeURIComponent(parsed.resolve.split('/').pop()) };
    }
    const key = keyOf(parsed);
    if (streams.some((s) => keyOf(s) === key)) { setChat(key); return toast('Already in multi-view.'); }
    const anyUnmuted = streams.some((s) => !s.muted && (s.platform !== 'kick' || S.showKick));
    const s = { platform: parsed.platform, id: parsed.id, label: parsed.label || parsed.id, muted: !!S.startMuted || (S.singleAudio && anyUnmuted) };
    streams.push(s);
    persistStreams();
    if (s.platform === 'twitch') joinChat(s.id);
    renderStage();
    // With merged chat on, a new Twitch stream joins the All tab instead.
    setChat(s.platform === 'twitch' && canMerge() ? MERGED : key);
    if (s.platform !== 'youtube') refreshStreamInfo();
    if (s.platform === 'twitch') setTimeout(() => prism.points.check().catch(() => {}), 5000);
    markLive();
  }

  function removeStream(key) {
    const s = streams.find((x) => keyOf(x) === key);
    if (!s) return;
    streams = streams.filter((x) => x !== s);
    persistStreams();
    if (s.platform === 'twitch') { chat.part(s.id); dropChatPane('twitch:' + s.id); userLogs.delete(s.id); logTotals.delete(s.id); }
    dropChatPane(key);
    if (chatKey === key) chatKey = null;
    renderStage();
    markLive();
  }

  setInterval(() => {
    for (const t of tiles.values()) if (t.wv && t.wantVol != null && t.wantVol < 0.99) t.setVol(t.wantVol);
  }, 4000);

  // ---- Smooth volume sliders ---------------------------------------------------
  // Fine steps, a filled track, and at most one volume change per frame.
  function volumeSlider(st, cls, onMove) {
    const el = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: st.volume ?? 1, class: 'vol-slider ' + cls, 'data-key': keyOf(st), title: 'Volume' });
    const fill = () => el.style.setProperty('--fill', Math.round(Number(el.value) * 100) + '%');
    fill();
    let pending = false;
    el.addEventListener('input', () => {
      st.volume = Number(el.value);
      fill();
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; onMove(); });
    });
    el.addEventListener('change', () => persistStreams());
    return el;
  }
  function syncSliders(t) {
    const key = keyOf(t.stream);
    for (const el of document.querySelectorAll(`.vol-slider[data-key="${CSS.escape(key)}"]`)) {
      if (document.activeElement === el) continue; // the one being dragged
      el.value = t.stream.volume ?? 1;
      el.style.setProperty('--fill', Math.round((t.stream.volume ?? 1) * 100) + '%');
    }
  }

  // ---- Volume mixer ------------------------------------------------------------
  const mixer = $('#mixer-panel');
  $('#mixer-btn').addEventListener('click', (e) => { e.stopPropagation(); mixer.hidden = !mixer.hidden; if (!mixer.hidden) { renderMixer(); Motion.drawer(mixer); } });
  // (A click on a control that was just redrawn isn't a click outside.)
  document.addEventListener('click', (e) => { if (!mixer.hidden && e.target.isConnected && !e.target.closest('.mixer-wrap')) mixer.hidden = true; });
  function renderMixer() {
    mixer.textContent = '';
    const vis = stageStreams();
    if (!vis.length) { mixer.append(h('div', { class: 'sug-hint', text: 'Add some streams first.' })); return; }
    for (const st of vis) {
      const key = keyOf(st);
      const t = tiles.get(key);
      const ducked = !st.muted && st.ducked;
      const pct = h('span', { class: 'mx-pct' });
      const muteBtn = h('button', { class: 'icon-btn', onclick: () => setMuted(key, !st.muted) });
      const row = h('div', { class: 'mx-row' + (tiles.get(key)?.offline ? ' is-offline' : ''), 'data-key': key });
      const slider = volumeSlider(st, 'mx-vol', () => {
        if (st.muted && st.volume > 0) st.muted = false;
        if (t) applyMute(t, { fromSlider: true });
        paintRow();
      });
      // Update just this row while dragging, so the slider never gets rebuilt.
      const paintRow = () => {
        const d = !st.muted && st.ducked;
        row.className = 'mx-row' + (st.muted ? ' muted' : d ? ' ducked' : '');
        pct.textContent = st.muted ? 'off' : Math.round((st.volume ?? 1) * (d ? duckLevel() : 1) * 100) + '%';
        muteBtn.textContent = st.muted ? '🔇' : d ? '🔉' : '🔊';
        muteBtn.title = st.muted ? 'Unmute' : 'Mute';
      };
      paintRow();
      mixer.append(row);
      row.append(
        siteIcon(st.platform, 'fav fav-sm'),
        h('span', { class: 'mx-name', text: st.label || st.id }),
        muteBtn,
        slider,
        pct,
        h('button', { class: 'btn mx-solo', title: 'Only this one at full volume', text: 'Solo', onclick: () => soloSound(key) }));
    }
    const seg = h('div', { class: 'seg' },
      ...[['mute', 'Muted'], ['duck', 'Quiet']].map(([v, label]) => h('button', { class: (S.backgroundAudio || 'mute') === v ? 'on' : '', text: label,
        onclick: async () => {
          await save({ backgroundAudio: v });
          // Re-apply to whatever is currently backgrounded.
          for (const x of streams) {
            if (v === 'duck' && x.muted && streams.some((y) => !y.muted && !y.ducked)) { x.muted = false; x.ducked = true; }
            else if (v === 'mute' && x.ducked) { x.ducked = false; x.muted = true; }
          }
          for (const tt of tiles.values()) applyMute(tt);
          persistStreams();
          renderMixer();
        } })));
    mixer.append(h('div', { class: 'mx-foot' }, h('span', { class: 'muted small', text: 'Other streams when one has the sound:' }), seg,
      h('button', { class: 'btn', text: 'Mute all', onclick: () => { for (const x of streams) { x.muted = true; x.ducked = false; } for (const tt of tiles.values()) applyMute(tt); persistStreams(); } })));
  }

  // ---- Rewind and clips -------------------------------------------------------
  const fmtBehind = (sec) => `−${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  // ---- Raids ---------------------------------------------------------------
  // Twitch announces raids on its notification feed (the same one twitch.tv
  // uses, no sign-in needed). When a streamer in multi-view raids someone, the
  // tile shows it during the countdown, then switches to the raided channel
  // (or offers to, depending on Settings).
  const Raids = (() => {
    let ws = null, topics = new Map(), pingTimer = null, delay = 2000, syncTimer = null;
    const pending = new Map(); // source login -> raid
    const dismissed = new Set(); // raid ids you chose to stay for
    const send = (type, ids) => { try { ws.send(JSON.stringify({ type, nonce: Math.random().toString(36).slice(2), data: { topics: ids.map((i) => 'raid.' + i) } })); } catch {} };
    async function sync() {
      const logins = streams.filter((x) => x.platform === 'twitch').map((x) => x.id.toLowerCase());
      if (S.raidMode === 'ignore' || !logins.length) { topics = new Map(); if (ws) { try { ws.close(); } catch {} ws = null; } return; }
      const ids = await prism.twitchUserIds(logins).catch(() => ({}));
      if (ids.error) return;
      const want = new Map(Object.entries(ids).map(([l, id]) => [id, l]));
      const add = [...want.keys()].filter((id) => !topics.has(id));
      const drop = [...topics.keys()].filter((id) => !want.has(id));
      topics = want;
      if (!ws || ws.readyState > 1) return connect();
      if (ws.readyState === 1) { if (add.length) send('LISTEN', add); if (drop.length) send('UNLISTEN', drop); }
    }
    function connect() {
      if (!topics.size) return;
      ws = new WebSocket('wss://pubsub-edge.twitch.tv/v1');
      ws.onopen = () => {
        delay = 2000;
        send('LISTEN', [...topics.keys()]);
        clearInterval(pingTimer);
        pingTimer = setInterval(() => { try { ws.send('{"type":"PING"}'); } catch {} }, 4 * 60 * 1000);
      };
      ws.onmessage = (m) => {
        let d; try { d = JSON.parse(m.data); } catch { return; }
        if (d.type === 'RECONNECT') { try { ws.close(); } catch {} return; }
        if (d.type !== 'MESSAGE' || !d.data?.topic?.startsWith('raid.')) return;
        let msg; try { msg = JSON.parse(d.data.message); } catch { return; }
        const login = topics.get(d.data.topic.slice(5));
        if (login && msg.raid) onRaid(login, msg.type, msg.raid);
      };
      ws.onclose = () => {
        clearInterval(pingTimer);
        const me = ws;
        setTimeout(() => { if (ws === me && topics.size) connect(); }, delay);
        delay = Math.min(60000, delay * 2);
      };
    }
    function onRaid(login, type, raid) {
      const t = tiles.get('twitch:' + login);
      const target = { login: String(raid.target_login || '').toLowerCase(), name: raid.target_display_name || raid.target_login, viewers: raid.viewer_count || 0 };
      if (!target.login) return;
      if (type === 'raid_cancel_v2') { pending.delete(login); paint(t, null); return; }
      if (type === 'raid_update_v2') { pending.set(login, { ...target, id: raid.id }); paint(t, pending.get(login)); return; }
      if (type === 'raid_go_v2') {
        pending.delete(login);
        paint(t, null);
        if (dismissed.has(raid.id)) return;
        const src = streams.find((x) => x.platform === 'twitch' && x.id.toLowerCase() === login);
        if (!src) return;
        if (S.raidMode === 'ask') {
          toast(`${src.label || login} raided ${target.name}.`, { label: 'Follow raid', run: () => follow(login, target) });
        } else follow(login, target);
      }
    }
    // The banner on the raiding streamer's tile during the countdown.
    function paint(t, r) {
      if (!t) return;
      t.raidEl?.remove();
      t.raidEl = null;
      if (!r) return;
      const auto = S.raidMode !== 'ask';
      t.raidEl = h('div', { class: 'tile-raid' },
        h('span', { class: 'raid-txt', text: `Raiding ${r.name}${r.viewers ? ` with ${fmtViewers(r.viewers)} viewers` : ''}` + (auto ? ' · following when it starts' : '') }),
        h('button', { class: 'btn btn-accent', text: 'Follow now', onclick: () => { dismissed.add(r.id); follow(t.stream.id.toLowerCase(), r); } }),
        h('button', { class: 'btn', text: 'Stay', onclick: () => { dismissed.add(r.id); paint(t, null); } }));
      t.el.append(t.raidEl);
    }
    // Swap the raiding streamer's tile for the raided channel, in the same spot.
    function follow(login, target, quiet) {
      const s = streams.find((x) => x.platform === 'twitch' && x.id.toLowerCase() === login);
      if (!s) return;
      const oldKey = keyOf(s);
      const newKey = 'twitch:' + target.login;
      const wasChat = chatKey === oldKey;
      paint(tiles.get(oldKey), null);
      if (streams.some((x) => keyOf(x) === newKey)) {
        removeStream(oldKey);
        if (!quiet) toast(`${s.label || login} raided ${target.name}, who's already here.`);
        return;
      }
      const t = tiles.get(oldKey);
      if (t) { t.destroy(); tiles.delete(oldKey); }
      chat.part(s.id); dropChatPane('twitch:' + s.id); userLogs.delete(s.id);
      const back = { login: s.id, name: s.label || s.id };
      s.id = target.login;
      s.label = target.name;
      persistStreams();
      if (!s.chatOff) joinChat(s.id);
      renderStage();
      if (wasChat) setChat(newKey);
      refreshStreamInfo();
      if (!quiet) toast(`Followed the raid: ${back.name} → ${target.name}`, { label: 'Undo', run: () => follow(target.login, back, true) });
    }
    return {
      syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync().catch(() => {}), 1500); }
    };
  })();
  Raids.syncSoon();

  // Offline: a clear "OFFLINE" card over the tile, the name greyed in the
  // mixer and chat tabs, and a notice when someone goes offline mid-stream
  // (or comes back).
  function setTileOffline(t, offline) {
    if (!t.offEl || t.offline === offline) return;
    const was = t.offline;
    t.offline = offline;
    const name = t.stream.label || t.stream.id;
    if (offline) {
      t.offSince = was === false ? Date.now() : 0;
      t.offEl.querySelector('.off-when').textContent = t.offSince
        ? `Went offline at ${new Date(t.offSince).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Prism checks every 30 seconds and picks them back up when they go live.`
        : 'Not live right now. Prism checks every 30 seconds and starts the stream when they go live.';
      if (was === false) toast(`${name} went offline.`);
    } else if (was === true) {
      toast(`${name} is live again.`);
    }
    t.offEl.hidden = !offline;
    if (!offline) t.stream.keepWaiting = false;
    AutoFill.paint(t);
    t.el?.classList.toggle('is-offline', offline);
    document.querySelectorAll(`[data-key="${CSS.escape(keyOf(t.stream))}"]`).forEach((el) => { if (el !== t.el) el.classList.toggle('is-offline', offline); });
  }

  // ---- Auto-fill offline tiles -------------------------------------------------
  // A streamer who goes offline while you watch leaves their tile on OFFLINE.
  // After a short wait (they often restart), the tile switches in place to
  // the most-watched live channel you follow that isn't already on screen,
  // one in the same game first. When the original is live again, a toast
  // offers to switch back. Streams that were already offline when you added
  // them are left alone (you're waiting for those on purpose).
  const AutoFill = (() => {
    const delay = () => (Number(S.autoFillDelay) || 120) * 1000;
    const on = () => S.autoFill !== false;
    const eligible = (t) => on() && t.offline && t.offSince && !t.stream.keepWaiting && !t.stream.popped &&
      (t.stream.platform === 'twitch' || t.stream.platform === 'kick');
    function pick(t) {
      const inView = new Set(streams.map(keyOf));
      const skip = new Set(t.stream.filledFrom || []);
      const options = [];
      for (const e of liveMerged()) {
        for (const pf of ['twitch', 'kick']) {
          const c = e[pf];
          if (!c) continue;
          const k = pf + ':' + c.login.toLowerCase();
          if (inView.has(k) || skip.has(k)) continue;
          options.push({ platform: pf, id: c.login.toLowerCase(), label: c.name || c.login, game: c.game || e.game || '', viewers: c.viewers || 0 });
          break; // one per person (Twitch first)
        }
      }
      if (!options.length) return null;
      const game = (t.lastGame || '').toLowerCase();
      return (game && options.find((o) => o.game.toLowerCase() === game)) || options[0];
    }
    function paint(t) {
      if (!t?.offEl) return;
      const fillEl = t.offEl.querySelector('.off-fill');
      const keep = t.offEl.querySelector('.off-keep');
      const now = t.offEl.querySelector('.off-now');
      const show = eligible(t);
      fillEl.hidden = keep.hidden = now.hidden = !show;
      if (!show) return;
      const left = Math.max(0, Math.ceil((t.offSince + delay() - Date.now()) / 1000));
      const next = pick(t);
      fillEl.textContent = next
        ? `Switching to ${next.label}${next.game ? ' (' + next.game + ')' : ''} in ${left >= 60 ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : left + 's'}.`
        : 'No one else you follow is live to switch to.';
      now.hidden = !next;
    }
    function fill(t, force) {
      if (!eligible(t) || (!force && Date.now() - t.offSince < delay())) return;
      const next = pick(t);
      if (!next) return;
      const old = t.stream;
      const oldKey = keyOf(old);
      const i = streams.indexOf(old);
      if (i < 0) return;
      const s = {
        platform: next.platform, id: next.id, label: next.label,
        muted: old.muted, ducked: old.ducked, volume: old.volume,
        // Who this tile was for (to offer switching back), and who it has
        // already been, so it never bounces between the same channels.
        filledFor: old.filledFor || { platform: old.platform, id: old.id, label: old.label || old.id },
        filledFrom: [...(old.filledFrom || []), oldKey].slice(-10)
      };
      const key = keyOf(s);
      streams[i] = s;
      persistStreams();
      if (old.platform === 'twitch') { chat.part(old.id); dropChatPane('twitch:' + old.id); userLogs.delete(old.id); logTotals.delete(old.id); }
      dropChatPane(oldKey);
      if (s.platform === 'twitch') joinChat(s.id);
      if (focusKey === oldKey) focusKey = key;
      const chatWas = chatKey === oldKey;
      if (chatWas) chatKey = null;
      renderStage();
      if (chatWas) setChat(s.platform === 'twitch' && canMerge() ? MERGED : key);
      refreshStreamInfo();
      markLive();
      toast(`${old.label || old.id} is offline, so that tile now shows ${s.label}.`, { label: 'Undo', run: () => swap(key, { ...old, keepWaiting: true }) });
    }
    // Put a stream back in another one's place (Undo, Switch back).
    function swap(fromKey, target) {
      const i = streams.findIndex((x) => keyOf(x) === fromKey);
      if (i < 0) return;
      const cur = streams[i];
      if (streams.some((x, j) => j !== i && keyOf(x) === keyOf(target))) return toast(`${target.label || target.id} is already in multi-view.`);
      const s = { platform: target.platform, id: target.id, label: target.label || target.id, muted: cur.muted, ducked: cur.ducked, volume: cur.volume, keepWaiting: !!target.keepWaiting };
      streams[i] = s;
      persistStreams();
      if (cur.platform === 'twitch') { chat.part(cur.id); dropChatPane('twitch:' + cur.id); userLogs.delete(cur.id); logTotals.delete(cur.id); }
      dropChatPane(fromKey);
      if (s.platform === 'twitch') joinChat(s.id);
      if (focusKey === fromKey) focusKey = keyOf(s);
      if (chatKey === fromKey) chatKey = null;
      renderStage();
      refreshStreamInfo();
      markLive();
    }
    // The streamer a tile was filled for is live again: offer to switch back.
    function checkReturns() {
      const live = new Set();
      for (const e of liveMerged()) for (const pf of ['twitch', 'kick']) if (e[pf]) live.add(pf + ':' + e[pf].login.toLowerCase());
      for (const s of streams) {
        const f = s.filledFor;
        if (!f || s.returnOffered) continue;
        const k = keyOf(f);
        if (!live.has(k) || streams.some((x) => keyOf(x) === k)) continue;
        s.returnOffered = true;
        persistStreams();
        toast(`${f.label || f.id} is live again.`, { label: 'Switch back', run: () => swap(keyOf(s), f) }, 15000);
      }
    }
    setInterval(() => {
      for (const t of [...tiles.values()]) { paint(t); fill(t); }
      checkReturns();
    }, 5000);
    return { paint, fill, pick };
  })();
  // For checking things from the developer tools.
  window.PrismDebug = { tiles, streams: () => streams, setTileOffline, AutoFill };

  function paintBehind(t) {
    if (!t?.behindEl || !t.player) return;
    const b = t.player.behind();
    const show = b > 4 && !t.player.video.paused;
    t.behindEl.hidden = !show;
    if (show) t.behindEl.textContent = `${fmtBehind(b)} · Go live`;
  }
  setInterval(() => { for (const t of tiles.values()) paintBehind(t); }, 1000);

  async function saveClip(s) {
    toast(`Saving the last ${S.clipSeconds || 60}s of ${s.label || s.id}…`);
    const stopRec = Motion.rec(tiles.get(keyOf(s))?.el);
    const r = await prism.twitchStream.clip(s.id, S.clipSeconds || 60).catch((e) => ({ error: String(e) }));
    stopRec();
    if (r.error) return toast(r.error);
    toast(`Saved a ${r.seconds}s clip of ${s.label || s.id}.`, { label: 'Show in folder', run: () => prism.twitchStream.showClip(r.file) });
  }
  // The stream hotkeys act on: under the mouse, else the priority, else the one with sound.
  // ---- Theater mode: hide everything but the streams, full screen ----------
  let peekTimer = null;
  function setTheater(on) {
    if (on === document.body.classList.contains('theater')) return;
    if (on && currentView !== 'multiview') showView('multiview');
    document.body.classList.toggle('theater', on);
    if (on) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      toast('Theater mode · press T or Esc to leave');
      document.body.classList.add('theater-peek');
      clearTimeout(peekTimer);
      peekTimer = setTimeout(() => document.body.classList.remove('theater-peek'), 2500);
    } else if (document.fullscreenElement === document.documentElement) {
      document.exitFullscreen().catch(() => {});
    }
    requestAnimationFrame(layout);
  }
  $('#theater-btn').addEventListener('click', () => setTheater(true));
  $('#theater-exit').addEventListener('click', () => setTheater(false));
  // Leaving full screen (Esc, or the window's own controls) ends theater mode.
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('theater')) setTheater(false); });
  document.addEventListener('mousemove', (e) => {
    if (!document.body.classList.contains('theater') || e.clientY > 60) return;
    document.body.classList.add('theater-peek');
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => document.body.classList.remove('theater-peek'), 2000);
  });

  function targetTile() {
    const key = hoveredKey || prioKey || keyOf(stageStreams().find((x) => !x.muted) || {});
    return tiles.get(key);
  }

  // ---- Priority stream (Ctrl + click) -------------------------------------
  let prioKey = null;
  function setPriority(key) {
    const s = streams.find((x) => keyOf(x) === key);
    if (!s) return;
    if (prioKey === key && S.layout === 'focus') {
      // Ctrl + click the priority stream again: back to the grid.
      prioKey = null;
      setLayout('grid');
      paintPriority();
      toast('Back to the grid.');
      return;
    }
    prioKey = key;
    focusKey = key;
    soloSound(key);
    if (S.layout !== 'focus') setLayout('focus'); else layout();
    if (!s.chatOff) {
      // In merged chat, stay there and send to the priority stream instead.
      if (chatKey === MERGED && s.platform === 'twitch') setSendTo(s.id.toLowerCase()); else setChat(key);
    }
    paintPriority();
    toast(`${s.label || s.id} is now the priority stream.`);
  }
  function paintPriority() {
    for (const [k, t] of tiles) t.el.classList.toggle('prio', k === prioKey && S.layout === 'focus');
  }

  // ---- Drag a tile's name to move it -------------------------------------
  let hoveredKey = null;
  function startTileDrag(e, key) {
    if (e.button !== 0 || e.ctrlKey) return;
    if (e.target.closest('button, input, select') && !e.target.closest('.tile-grip')) return;
    if (visibleStreams().filter((x) => !x.popped).length < 2) return; // nothing to swap with
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    let dragging = false, target = null, shield = null, ghost = null;
    const src = tiles.get(key);
    const move = (ev) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        dragging = true;
        shield = h('div', { class: 'drag-shield move' });
        ghost = h('div', { class: 'drag-ghost', text: src.stream.label || src.stream.id });
        document.body.append(shield, ghost);
        src.el.classList.add('dragging');
      }
      ghost.style.left = ev.clientX + 12 + 'px';
      ghost.style.top = ev.clientY + 12 + 'px';
      let found = null;
      for (const [k, t] of tiles) {
        if (k === key) continue;
        const r = t.el.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) found = k;
      }
      if (found !== target) {
        if (target) tiles.get(target)?.el.classList.remove('drop-target');
        target = found;
        if (target) tiles.get(target).el.classList.add('drop-target');
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!dragging) return;
      shield.remove(); ghost.remove();
      src.el.classList.remove('dragging');
      if (target) {
        tiles.get(target)?.el.classList.remove('drop-target');
        if (S.layout === 'focus' && target === focusKey) focusKey = key; // dropped on the big one
        else {
          const a = streams.findIndex((s) => keyOf(s) === key);
          const b = streams.findIndex((s) => keyOf(s) === target);
          [streams[a], streams[b]] = [streams[b], streams[a]];
        }
        persistStreams();
        renderStage();
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // ---- Tile menu: pop out, choose the player ------------------------------
  const tileMenu = h('div', { class: 'tile-menu', hidden: true });
  document.body.append(tileMenu);
  document.addEventListener('click', (e) => { if (!tileMenu.hidden && !tileMenu.contains(e.target)) tileMenu.hidden = true; });
  function openTileMenu(e, key) {
    e.stopPropagation();
    const s = streams.find((x) => keyOf(x) === key);
    if (!s) return;
    tileMenu.textContent = '';
    const item = (label, sub, fn) => tileMenu.append(h('button', { class: 'tm-item', onclick: () => { tileMenu.hidden = true; fn(); } },
      h('span', { text: label }), sub ? h('small', { text: sub }) : null));
    item('Pop out', 'Always-on-top mini player  ·  P', () => popOut(key));
    if (s.platform === 'twitch' || s.platform === 'kick' || s.platform === 'youtube') {
      const site = PLAT_NAMES[s.platform];
      const globalEmbed = { twitch: S.twitchPlayer, kick: S.kickPlayer, youtube: S.youtubePlayer }[s.platform] === 'embed';
      if (!globalEmbed) {
        if (s.player === 'embed' || s.forceEmbed) item('Use the lightweight player', s.platform === 'youtube' ? 'Less memory (live streams)' : 'Less memory', () => setStreamPlayer(key, 'native'));
        else item(`Use ${site}'s player`, s.platform === 'twitch' ? 'Earns channel points and watch time' : 'The official player', () => setStreamPlayer(key, 'embed'));
      }
    }
    if (s.platform === 'twitch') item('Past broadcasts & clips', 'Watch earlier streams here, ads skipped', () => openVodBrowser(s.id));
    if (s.platform === 'vod' && s.channel) item('More from ' + s.channel, 'Past broadcasts & clips', () => openVodBrowser(s.channel));
    item('Open on ' + PLAT_NAMES[s.platform], '', () => prism.openExternal(
      s.platform === 'twitch' ? `https://www.twitch.tv/${s.id}` : s.platform === 'kick' ? `https://kick.com/${s.id}`
        : s.platform === 'vod' ? (s.id.startsWith('clip-') ? `https://clips.twitch.tv/${s.id.slice(5)}` : `https://www.twitch.tv/videos/${s.id.slice(1)}`)
          : `https://www.youtube.com/watch?v=${s.id}`));
    const r = e.target.getBoundingClientRect();
    tileMenu.hidden = false;
    tileMenu.style.left = Math.min(r.left, window.innerWidth - tileMenu.offsetWidth - 8) + 'px';
    tileMenu.style.top = r.bottom + 4 + 'px';
  }
  function setStreamPlayer(key, which) {
    const s = streams.find((x) => keyOf(x) === key);
    if (!s) return;
    if (which === 'embed') s.player = 'embed'; else { delete s.player; delete s.forceEmbed; }
    persistStreams();
    const t = tiles.get(key);
    if (t) { t.destroy(); tiles.delete(key); }
    renderStage();
  }
  function popOut(key) {
    const s = streams.find((x) => keyOf(x) === key);
    if (!s || s.popped) return;
    s.popped = true;
    const { forceEmbed, popped, ...plain } = s;
    prism.mini.open({ ...plain, player: forceEmbed ? 'embed' : s.player });
    renderStage();
  }
  prism.mini.onClosed((key) => {
    const s = streams.find((x) => keyOf(x) === key);
    if (s && s.popped) { s.popped = false; renderStage(); }
  });
  prism.mini.onReturn(() => { if (currentView !== 'multiview') showView('multiview'); });

  // ---- Saved layouts --------------------------------------------------------
  const layoutsPanel = $('#layouts-panel');
  $('#layouts-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    layoutsPanel.hidden = !layoutsPanel.hidden;
    if (!layoutsPanel.hidden) { renderPresets(); $('#preset-name').focus(); }
  });
  document.addEventListener('click', (e) => { if (!layoutsPanel.hidden && !e.target.closest('.layouts-wrap')) layoutsPanel.hidden = true; });

  function renderPresets() {
    const list = $('#preset-list');
    list.textContent = '';
    const presets = S.presets || [];
    if (!presets.length) { list.append(h('div', { class: 'sug-hint', text: 'No saved layouts yet. Set up your streams, name it above and Save.' })); return; }
    presets.forEach((p, i) => {
      const names = p.streams.map((s) => s.label || s.id);
      list.append(h('div', { class: 'preset' },
        h('div', { class: 'preset-main', title: 'Open this layout', onclick: () => loadPreset(i) },
          h('b', { text: p.name }),
          h('span', { text: `${p.streams.length} stream${p.streams.length === 1 ? '' : 's'} · ${p.layout === 'focus' ? 'Focus' : 'Grid'} · ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}` })),
        h('button', { class: 'icon-btn', title: 'Update with what\'s on screen now', text: '⟲', onclick: () => savePreset(p.name, i) }),
        h('button', { class: 'icon-btn', title: 'Delete', text: '✕', onclick: () => {
          S.presets = presets.filter((_, j) => j !== i);
          save({ presets: S.presets });
          renderPresets();
        } })));
    });
  }
  function savePreset(name, index) {
    if (!streams.length) return toast('Add some streams first.');
    const preset = {
      name,
      streams: streams.map(({ platform, id, label, muted, volume, quality, chatOff }) => ({ platform, id, label, muted, volume, quality, chatOff })),
      layout: S.layout,
      focus: focusKey
    };
    const presets = [...(S.presets || [])];
    const existing = index ?? presets.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
    if (existing >= 0) presets[existing] = preset; else presets.push(preset);
    S.presets = presets;
    save({ presets });
    renderPresets();
    toast(existing >= 0 ? `Updated "${name}".` : `Saved "${name}".`);
  }
  $('#preset-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#preset-name').value.trim();
    if (!name) return $('#preset-name').focus();
    savePreset(name);
    $('#preset-name').value = '';
  });
  function loadPreset(i) {
    const p = (S.presets || [])[i];
    if (!p) return;
    for (const s of [...streams]) removeStream(keyOf(s));
    streams = p.streams.map((s) => ({ ...s }));
    focusKey = p.focus || null;
    persistStreams();
    for (const s of streams) if (s.platform === 'twitch' && !s.chatOff) joinChat(s.id);
    if (p.layout && p.layout !== S.layout) setLayout(p.layout);
    renderStage();
    refreshStreamInfo();
    layoutsPanel.hidden = true;
    toast(`Opened "${p.name}".`);
  }

  // ---- Hotkeys ---------------------------------------------------------------
  let lastSoundKey = null;
  document.addEventListener('keydown', (e) => {
    if (currentView !== 'multiview' || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const vis = stageStreams();
    const k = e.key.toLowerCase();
    if (/^[1-9]$/.test(k)) {
      const s = vis[Number(k) - 1];
      if (!s) return;
      soloSound(keyOf(s));
      toast(`Sound: ${s.label || s.id}`);
    } else if (k === 'm') {
      const playing = vis.find((s) => !s.muted);
      if (playing) { lastSoundKey = keyOf(playing); for (const x of streams) { x.muted = true; x.ducked = false; } toast('Muted'); }
      else {
        const back = vis.find((s) => keyOf(s) === lastSoundKey) || vis[0];
        if (back) { soloSound(keyOf(back)); toast(`Sound: ${back.label || back.id}`); }
      }
      for (const t of tiles.values()) applyMute(t);
      persistStreams();
    } else if (k === 'f') {
      if (S.layout === 'focus' && (!hoveredKey || hoveredKey === focusKey)) setLayout('grid');
      else { if (hoveredKey) focusKey = hoveredKey; setLayout('focus'); }
    } else if (k === 'g') {
      setLayout(S.layout === 'focus' ? 'grid' : 'focus');
    } else if (k === 'c') {
      $('#toggle-chat').click();
    } else if (k === ' ' && targetTile()?.stream.platform === 'vod') {
      targetTile().player.togglePause();
    } else if (k === 'arrowleft' || k === 'arrowright') {
      const t = targetTile();
      if (!t?.player || (!(Number(S.rewindSeconds) > 0) && t.stream.platform !== 'vod')) return;
      t.player.seekBy((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 30 : 10));
      paintBehind(t);
    } else if (k === 'l') {
      const t = targetTile();
      if (t?.player) { t.player.goLive(); paintBehind(t); Motion.live(t.el); }
    } else if (k === 'k') {
      const t = targetTile();
      if (t?.stream.platform === 'twitch' && t.player) saveClip(t.stream);
      else toast('Clips work on Twitch streams in the lightweight player.');
    } else if (k === 'p') {
      if (hoveredKey) popOut(hoveredKey);
    } else if (k === 'r') {
      if (hoveredKey) tiles.get(hoveredKey)?.reload();
    } else if (k === 't') {
      setTheater(!document.body.classList.contains('theater'));
    } else if (k === 'escape') {
      layoutsPanel.hidden = true;
      if (document.body.classList.contains('theater')) setTheater(false);
    } else return;
    e.preventDefault();
  });

  // ---- Add box with channel suggestions ----------------------------------
  const addInput = $('#add-input');
  const sugBox = $('#suggest');
  let sugItems = [];
  let sugIndex = -1;
  let sugTimer = null;
  let sugSeq = 0;
  let followingCache = [];
  let npLiveList = () => [];
  let npLocOf = () => null;
  let npCloseCard = () => {};

  // ---- Quick search (Ctrl + K): jump anywhere, add anyone ------------------
  const Palette = (() => {
    const box = h('div', { class: 'pal', hidden: true });
    const input = h('input', { class: 'pal-in', placeholder: 'Search streams, follows, NoPixel, pages and actions…', spellcheck: false });
    const list = h('div', { class: 'pal-list' });
    box.append(h('div', { class: 'pal-card' }, input, list, h('div', { class: 'pal-foot', text: '↑ ↓ to move · Enter to pick · Esc to close' })));
    document.body.append(box);
    let items = [], pick = 0;
    const has = (login) => streams.some((x) => x.platform === 'twitch' && x.id.toLowerCase() === login.toLowerCase());
    const addTwitch = (login, name) => { addStream({ platform: 'twitch', id: login.toLowerCase(), label: name || login }); showView('multiview'); };
    function all(q) {
      const out = [];
      const views = [['multiview', 'Multi-view'], ['twitch', 'Twitch'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['rp', 'NoPixel'], ['settings', 'Settings']];
      if (S.showKick) views.push(['kick', 'Kick']);
      for (const [v, n] of views) out.push({ kind: 'Go to', text: n, run: () => showView(v) });
      out.push({ kind: 'Action', text: 'Theater mode', hint: 'T', run: () => setTheater(true) });
      out.push({ kind: 'Action', text: 'Mixer', run: () => { showView('multiview'); setTimeout(() => $('#mixer-btn').click(), 50); } });
      out.push({ kind: 'Action', text: "What's new", run: () => openNews() });
      out.push({ kind: 'Action', text: 'Check for updates', run: () => { prism.updater.check(); toast('Checking for updates…'); } });
      out.push({ kind: 'Action', text: 'NoPixel map', run: () => { showView('rp'); setTimeout(() => $('#rp-view button[data-v=map]')?.click(), 50); } });
      for (const x of stageStreams()) {
        const name = x.label || x.id;
        out.push({ kind: 'In multi-view', text: name, sub: 'Give it the sound', run: () => { showView('multiview'); soloSound(keyOf(x)); for (const t of tiles.values()) applyMute(t); toast('Sound: ' + name); } });
        if (x.platform === 'twitch') out.push({ kind: 'In multi-view', text: name + ': past broadcasts & clips', run: () => openVodBrowser(x.id) });
      }
      for (const c of followingCache) {
        if (has(c.login)) continue;
        out.push({ kind: 'Live · following', text: c.name || c.login, sub: [c.game, c.viewers ? fmtViewers(c.viewers) + ' watching' : ''].filter(Boolean).join(' · '), run: () => addTwitch(c.login, c.name) });
      }
      for (const x of npLiveList()) {
        if (has(x.login)) continue;
        const loc = npLocOf(x.login);
        out.push({ kind: 'Live · NoPixel', text: x.name, sub: [loc?.area, x.title].filter(Boolean).join(' · ').slice(0, 90), run: () => addTwitch(x.login, x.name) });
      }
      if (q) {
        const parsed = window.parseStream ? window.parseStream(q) : null;
        if (/^[a-z0-9_]{3,25}$/i.test(q) && !has(q)) out.push({ kind: 'Add', text: `Add ${q} to multi-view`, run: () => addTwitch(q) });
        else if (parsed) out.push({ kind: 'Add', text: 'Add this link', run: () => { addStream(parsed); showView('multiview'); } });
      }
      return out;
    }
    function score(it, q) {
      if (!q) return 1;
      const t = (it.text + ' ' + (it.sub || '') + ' ' + it.kind).toLowerCase();
      const i = t.indexOf(q);
      if (i === 0) return 3;
      if (i > 0) return t[i - 1] === ' ' ? 2.5 : 2;
      // letters in order ("kcn" finds "kaicenat")
      let j = 0; for (const ch of t) if (ch === q[j]) j++;
      return j === q.length ? 1 : 0;
    }
    function paint() {
      const q = input.value.trim().toLowerCase();
      items = all(q).map((it) => ({ it, sc: score(it, q) })).filter((x) => x.sc > 0 || x.it.kind === 'Add')
        .sort((a, b) => (a.it.kind === 'Add') - (b.it.kind === 'Add') || b.sc - a.sc).slice(0, 40).map((x) => x.it);
      if (!q) items = items.filter((it) => it.kind !== 'Add');
      pick = Math.min(pick, Math.max(0, items.length - 1));
      list.textContent = '';
      items.forEach((it, i) => list.append(h('button', { class: 'pal-it' + (i === pick ? ' on' : ''), onmousemove: () => { if (pick !== i) { pick = i; paint(); } }, onclick: () => run(i) },
        h('span', { class: 'pal-kind', text: it.kind }), h('span', { class: 'pal-text' }, h('b', { text: it.text }), it.sub ? h('small', { text: it.sub }) : null),
        it.hint ? h('kbd', { text: it.hint }) : null)));
      if (!items.length) list.append(h('div', { class: 'pal-none', text: 'Nothing matches.' }));
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    }
    function run(i) { const it = items[i]; close(); it?.run(); }
    function open() { box.hidden = false; input.value = ''; pick = 0; paint(); input.focus(); }
    function close() { box.hidden = true; }
    input.addEventListener('input', () => { pick = 0; paint(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { pick = Math.min(items.length - 1, pick + 1); paint(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { pick = Math.max(0, pick - 1); paint(); e.preventDefault(); }
      else if (e.key === 'Enter') run(pick);
      else if (e.key === 'Escape') close();
      e.stopPropagation();
    });
    box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.hidden ? open() : close(); }
    });
    return { open };
  })();
  const searchCache = new Map();

  const fmtViewers = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'K' : String(n));
  const looksLikeLink = (v) => /[/:.]/.test(v) && !/^@/.test(v);

  function hideSuggest() { sugBox.hidden = true; sugItems = []; sugIndex = -1; }

  function renderSuggest(q, items, loading) {
    sugItems = items;
    if (sugIndex >= items.length) sugIndex = items.length - 1;
    sugBox.textContent = '';
    const added = new Set(streams.filter((s) => s.platform === 'twitch').map((s) => s.id));
    items.forEach((c, i) => {
      sugBox.append(h('div', { class: 'sug' + (i === sugIndex ? ' on' : ''),
        onmousedown: (e) => { e.preventDefault(); pickSuggestion(i); },
        onmouseenter: () => { sugIndex = i; $$('.sug', sugBox).forEach((el, j) => el.classList.toggle('on', j === i)); } },
        c.avatar ? h('img', { src: c.avatar, alt: '' }) : h('div', { class: 'ph' }),
        h('div', { class: 'meta' }, h('div', { class: 'n', text: c.name }), h('div', { class: 'g', text: c.live ? (c.game || 'Live') : c.login })),
        added.has(c.login) ? h('span', { class: 'added', text: 'In multi-view' })
          : c.live ? h('span', { class: 'v', text: fmtViewers(c.viewers) }) : h('span', { class: 'off', text: 'Offline' })));
    });
    if (!items.length) sugBox.append(h('div', { class: 'sug-hint', text: loading ? 'Searching…' : `No channels found. Press Enter to add "${q}" anyway.` }));
    else if (loading) sugBox.append(h('div', { class: 'sug-hint', text: 'Searching…' }));
    sugBox.hidden = false;
  }

  function localMatches(q) {
    const l = q.toLowerCase();
    return followingCache.filter((c) => c.login.includes(l) || c.name.toLowerCase().includes(l))
      .map((c) => ({ login: c.login.toLowerCase(), name: c.name, avatar: c.avatar, live: true, viewers: c.viewers, game: c.game }));
  }

  function merge(a, b) {
    const seen = new Set();
    return [...a, ...b].filter((c) => (seen.has(c.login) ? false : seen.add(c.login))).slice(0, 8);
  }

  addInput.addEventListener('input', () => {
    clearTimeout(sugTimer);
    const q = addInput.value.trim();
    sugIndex = -1;
    if (q.length < 2 || looksLikeLink(q)) return hideSuggest();
    const local = localMatches(q);
    if (searchCache.has(q.toLowerCase())) return renderSuggest(q, merge(local, searchCache.get(q.toLowerCase())), false);
    renderSuggest(q, local, true);
    const seq = ++sugSeq;
    sugTimer = setTimeout(async () => {
      const res = await prism.twitchSearch(q).catch(() => []);
      searchCache.set(q.toLowerCase(), res);
      if (seq !== sugSeq || addInput.value.trim() !== q) return;
      renderSuggest(q, merge(localMatches(q), res), false);
    }, 180);
  });

  addInput.addEventListener('keydown', (e) => {
    if (sugBox.hidden || !sugItems.length) { if (e.key === 'Escape') hideSuggest(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = sugItems.length;
      sugIndex = e.key === 'ArrowDown' ? (sugIndex + 1) % n : (sugIndex <= 0 ? n - 1 : sugIndex - 1);
      $$('.sug', sugBox).forEach((el, j) => el.classList.toggle('on', j === sugIndex));
    } else if (e.key === 'Tab' && sugIndex < 0) {
      e.preventDefault();
      sugIndex = 0;
      $$('.sug', sugBox).forEach((el, j) => el.classList.toggle('on', j === 0));
    } else if (e.key === 'Escape') {
      hideSuggest();
    }
  });
  addInput.addEventListener('blur', () => setTimeout(hideSuggest, 120));
  addInput.addEventListener('focus', () => { if (addInput.value.trim().length >= 2) addInput.dispatchEvent(new Event('input')); });

  function pickSuggestion(i) {
    const c = sugItems[i];
    if (!c) return;
    addStream({ platform: 'twitch', id: c.login, label: c.name });
    addInput.value = '';
    hideSuggest();
  }

  $('#add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!sugBox.hidden && sugIndex >= 0) return pickSuggestion(sugIndex);
    const v = addInput.value.trim();
    if (!v) return;
    addStream(parseStream(v));
    addInput.value = '';
    hideSuggest();
  });

  $('#toggle-chat').addEventListener('click', () => {
    S.chatVisible = !S.chatVisible;
    applyChatVisible();
    save({ chatVisible: S.chatVisible });
  });
  function applyChatVisible() {
    const before = Motion.snap([...tiles.values()].map((x) => x.el));
    document.body.classList.toggle('hide-chat', !S.chatVisible);
    $('#toggle-chat').textContent = S.chatVisible ? 'Hide chat' : 'Show chat';
    requestAnimationFrame(() => {
      layout();
      Motion.flip(before, [...tiles.values()].map((x) => x.el));
      if (S.chatVisible) Motion.drawer($('#chat'), 'right');
    });
  }

  // =========================================================================
  // Chat
  // =========================================================================
  const panes = new Map(); // key -> { el, kind, stick, queue, roomId }
  const chatBody = $('#chat-body');
  let globalEmotes = new Map();
  let selfLogin = null;

  const chat = new PrismChat.TwitchChat({
    onState: ({ signedIn }) => { if (signedIn !== undefined) updateChatInput(); },
    onAuthFailed: () => { selfLogin = null; updateChatInput(); },
    onMessage: (ch, m) => {
      const hide = chatHidden(m);
      if (hide === 'user') return; // people you've hidden: not shown or kept
      logUserMessage(ch, m); learnEmotes(m); checkMention(m);
      if (hide) return;
      const at = Date.now();
      queue('twitch:' + ch, () => decorate(PrismChat.renderMessage(m, msgOpts(ch)), m, at, ch));
    },
    onNotice: (ch, m) => {
      const msg = { tags: m.tags, nick: m.tags.login, text: m.text };
      if (m.text) {
        if (chatHidden(msg) === 'user') return;
        logUserMessage(ch, msg);
      }
      queue('twitch:' + ch, () => noticeLine(ch, m, msg));
    },
    onSystem: (ch, text) => ch && queue('twitch:' + ch, () => h('div', { class: 'msg system', text })),
    onRoom: (ch, roomId) => {
      const p = twitchPane(ch);
      p.roomId = roomId;
      if (S.thirdPartyEmotes) PrismChat.roomEmotes(roomId).then((m) => (p.emotes = m));
    },
    onClear: (ch, { user }) => {
      if (user) markUserLog(ch, user, () => true);
      const mp = panes.get(MERGED);
      if (user && mp) $$(`.msg[data-ch="${CSS.escape(ch)}"][data-user="${CSS.escape(user)}"]`, mp.el).forEach((m) => m.classList.add('deleted'));
      const p = panes.get('twitch:' + ch);
      if (!p) return;
      if (user) $$(`.msg[data-user="${CSS.escape(user)}"]`, p.el).forEach((m) => m.classList.add('deleted'));
      else queue('twitch:' + ch, () => h('div', { class: 'msg system', text: 'Chat was cleared by a moderator.' }));
    },
    onDelete: (ch, id) => {
      markMessageLog(ch, id);
      for (const p of [panes.get('twitch:' + ch), panes.get(MERGED)]) if (p && id) $(`.msg[data-id="${CSS.escape(id)}"]`, p.el)?.classList.add('deleted');
    }
  });

  // Subs, gifts, raids and announcements, drawn like Twitch's own notices.
  const ANNOUNCE = { PRIMARY: '#9147ff', BLUE: '#00d6d6', GREEN: '#00db84', ORANGE: '#ffb31a', PURPLE: '#9147ff' };
  function noticeLine(ch, m, msg) {
    const id = m.tags['msg-id'] || '';
    const sys = m.tags['system-msg'] || '';
    const el = h('div', { class: 'msg notice' });
    if (id === 'announcement') {
      el.classList.add('announce');
      el.style.setProperty('--ann', ANNOUNCE[m.tags['msg-param-color']] || ANNOUNCE.PRIMARY);
      el.append(h('div', { class: 'notice-head', text: '📣 Announcement' }));
    } else {
      el.classList.add(/sub|gift|upgrade/.test(id) ? 'n-sub' : id === 'raid' ? 'n-raid' : 'n-other');
      const head = h('div', { class: 'notice-head' });
      const who = m.tags['display-name'] || '';
      if (who && sys.startsWith(who)) head.append(h('b', { text: who }), sys.slice(who.length));
      else head.textContent = sys;
      el.append(head);
    }
    if (m.text) el.append(decorate(PrismChat.renderMessage(msg, msgOpts(ch)), msg, Date.now()));
    return el;
  }

  // ---- Chat filters, highlights and timestamps ---------------------------------
  const BOTS = new Set(['nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'wizebot', 'sery_bot', 'soundalerts', 'botrixoficial', 'pokemoncommunitygame',
    'streamstickers', 'kofistreambot', 'commanderroot', 'own3d', 'tangiabot', 'blerp', 'botisimo', 'deepbot', 'phantombot', 'coebot', 'ankhbot', 'vivbot', 'lumiastream',
    'creatisbot', 'frostytoolsdotcom', 'buttsbot', 'dixperbro', 'songlistbot', 'streamholics', 'sumbot', 'supibot', 'thepositivebot', 'restreambot', 'tipeeebot', 'jeffbot']);
  const listOf = (v) => String(v || '').split(/[,\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  let filterCache = null;
  function filters() {
    const key = [S.chatHideUsers, S.chatHideWords, S.chatHighlight].join('|');
    if (filterCache?.key === key) return filterCache;
    const rx = (words) => (words.length ? new RegExp('(^|[^\\p{L}\\p{N}])(' + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')($|[^\\p{L}\\p{N}])', 'iu') : null);
    filterCache = { key, users: new Set(listOf(S.chatHideUsers).map((u) => u.replace(/^@/, ''))), hide: rx(listOf(S.chatHideWords)), hl: rx(listOf(S.chatHighlight)) };
    return filterCache;
  }
  // 'user' (hidden person), true (hidden for another reason) or false
  function chatHidden(m) {
    const login = (m.tags.login || m.nick || '').toLowerCase();
    const f = filters();
    if (f.users.has(login)) return 'user';
    if (S.chatHideBots && BOTS.has(login)) return true;
    if (f.hide && f.hide.test(m.text || '')) return true;
    return false;
  }
  const clockFmt = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
  // ---- Mod tools (channels you moderate) ---------------------------------------
  const isMod = (ch) => /(^|,)(moderator|broadcaster)\//.test(chat.userState?.[ch]?.badges || '');
  const isStaffish = (badges) => /(^|,)(moderator|broadcaster|staff|admin)\//.test(badges || '');
  const MOD_ICONS = {
    del: '<svg viewBox="0 0 20 20"><path fill="currentColor" d="M12 2H8v1H3v2h14V3h-5V2zM4 7v9a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7h-2v9H6V7H4zm7 0H9v8h2V7z"/></svg>',
    time: '<svg viewBox="0 0 20 20"><path fill="currentColor" d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 14a6 6 0 1 1 0-12 6 6 0 0 1 0 12zm1-10H9v5l4 2.4 1-1.7-3-1.7V6z"/></svg>',
    ban: '<svg viewBox="0 0 20 20"><path fill="currentColor" d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm-6 8c0-1.3.4-2.5 1.1-3.5l8.4 8.4A6 6 0 0 1 4 10zm10.9 3.5L6.5 5.1A6 6 0 0 1 14.9 13.5z"/></svg>'
  };
  const fmtDur = (sec) => (sec >= 86400 ? sec / 86400 + 'd' : sec >= 3600 ? sec / 3600 + 'h' : sec >= 60 ? sec / 60 + 'm' : sec + 's');
  async function modAction(ch, a) {
    const channelId = panes.get('twitch:' + ch)?.roomId;
    if (!channelId) return toast('Chat is still connecting, try again in a moment.');
    const r = await prism.twitchMod({ ...a, channelId });
    if (!r.ok) return toast(r.error || 'Twitch refused.');
    if (a.action === 'delete') toast('Message deleted.');
    else if (a.action === 'unban') toast(`Unbanned ${a.name || a.user}.`);
    else toast(a.action === 'ban' ? `Banned ${a.name || a.user}.` : `Timed out ${a.name || a.user} for ${fmtDur(a.seconds)}.`,
      { label: 'Undo', run: () => modAction(ch, { action: 'unban', user: a.user, name: a.name }) });
  }
  function modIcons(ch, m) {
    const user = (m.tags.login || m.nick || '').toLowerCase();
    if (!user || user === selfLogin || isStaffish(m.tags.badges)) return null;
    const name = m.tags['display-name'] || user;
    const b = (k, title, a) => {
      const x = h('button', { class: 'mod-i mod-' + k, title });
      x.innerHTML = MOD_ICONS[k];
      x.onclick = (e) => { e.stopPropagation(); modAction(ch, { ...a, user, name }); };
      return x;
    };
    return h('span', { class: 'mod-icons' },
      m.tags.id ? b('del', 'Delete message', { action: 'delete', messageId: m.tags.id }) : null,
      b('time', `Time out ${name} for 10 minutes`, { action: 'timeout', seconds: 600 }),
      b('ban', `Ban ${name}`, { action: 'ban' }));
  }

  function decorate(el, m, at, ch) {
    if (ch && S.chatModIcons !== false && chat.signedIn && isMod(ch)) {
      const icons = modIcons(ch, m);
      if (icons) { const ref = el.querySelector(':scope > .reply-ref'); ref ? ref.after(icons) : el.prepend(icons); }
    }
    const f = filters();
    if (f.hl && f.hl.test(m.text || '')) el.classList.add('hl-word');
    if (S.chatFirstTime && m.tags['first-msg'] === '1') { el.classList.add('first-msg'); el.title = 'First message in this chat'; }
    if (S.chatTimestamps) {
      const ts = document.createElement('span');
      ts.className = 'ts';
      ts.textContent = clockFmt.format(at || Date.now()).replace(/\s?[AP]M$/i, '');
      const ref = el.querySelector(':scope > .reply-ref');
      ref ? ref.after(ts) : el.prepend(ts);
    }
    return el;
  }

  // Real Twitch badge pictures and cheer emotes for each chat.
  const chatAssets = new Map(); // ch -> { badges, cheers, colors }
  function loadChatAssets(ch) {
    if (chatAssets.has(ch)) return chatAssets.get(ch).ready;
    const a = { badges: null, cheers: null, colors: [] };
    a.ready = prism.twitchChatAssets(ch).then((r) => {
      if (!r || r.error) return;
      a.badges = { ...r.global.badges, ...r.channel.badges };
      a.cheers = { ...r.global.cheers, ...r.channel.cheers };
      a.colors = r.global.colors || [];
    }).catch(() => {});
    chatAssets.set(ch, a);
    return a.ready;
  }
  function msgOpts(ch) {
    const p = panes.get('twitch:' + ch);
    const a = chatAssets.get(ch);
    return {
      selfLogin,
      extraEmote: S.thirdPartyEmotes ? (w) => p?.emotes?.get(w) || globalEmotes.get(w) : null,
      badge: a?.badges ? (key) => a.badges[key] : null,
      cheers: a?.cheers, cheerColors: a?.colors,
      light: document.documentElement.dataset.theme === 'light'
    };
  }

  function joinChat(ch) {
    if (chat.channels.has(ch)) return;
    chat.join(ch);
    loadHistory(ch);
  }

  // Recent chat on join: the last messages from before you opened the stream,
  // from the public recent-messages service (Twitch itself doesn't provide them).
  async function loadHistory(ch) {
    if (!S.recentMessages) return;
    let lines = [];
    try {
      const r = await fetch(`https://recent-messages.robotty.de/api/v2/recent-messages/${encodeURIComponent(ch)}?limit=60`);
      if (r.ok) lines = (await r.json()).messages || [];
    } catch { return; }
    if (!chat.channels.has(ch) || !lines.length) return;
    await Promise.race([loadChatAssets(ch), new Promise((r) => setTimeout(r, 2500))]);
    const p = twitchPane(ch);
    const seen = new Set([...p.el.querySelectorAll('.msg[data-id]')].map((m) => m.dataset.id));
    const items = [];
    for (const raw of lines) {
      const m = PrismChat.parseLine(raw);
      const at = Number(m.tags['rm-received-ts']) || Date.now();
      if (m.command === 'PRIVMSG') {
        if (m.tags.id && seen.has(m.tags.id)) continue;
        if (chatHidden({ tags: m.tags, nick: m.nick, text: m.trailing || '' })) continue;
        items.push({ at, msg: { tags: m.tags, nick: m.nick, text: m.trailing || '' }, deleted: m.tags['rm-deleted'] === '1' });
      } else if (m.command === 'USERNOTICE' && m.tags['system-msg']) {
        items.push({ at, notice: m.tags['system-msg'] });
      }
    }
    if (!items.length) return;
    const frag = document.createDocumentFragment();
    for (const it of items) {
      const el = it.notice ? h('div', { class: 'msg notice', text: it.notice }) : decorate(PrismChat.renderMessage(it.msg, msgOpts(ch)), it.msg, it.at, ch);
      el.classList.add('history');
      if (it.deleted) el.classList.add('deleted');
      frag.append(el);
    }
    frag.append(h('div', { class: 'history-sep', text: 'Earlier messages above · live chat below' }));
    p.el.querySelector('.chat-empty')?.remove();
    p.el.prepend(frag);
    const max = Number(S.chatMaxLines) || 250;
    while (p.el.childElementCount > max + 1) p.el.firstElementChild.remove();
    if (p.stick) p.el.scrollTop = p.el.scrollHeight;
    // Add them to the name cards too, oldest first, ahead of anything said live.
    for (const it of items.filter((x) => x.msg).reverse()) logUserMessage(ch, it.msg, { at: it.at, history: true, deleted: it.deleted });
  }

  function twitchPane(ch) {
    const key = 'twitch:' + ch;
    let p = panes.get(key);
    if (p) return p;
    const el = h('div', { class: 'chat-pane', 'data-ch': ch }, h('div', { class: 'chat-empty', text: `Joined #${ch}` }));
    p = { el, kind: 'twitch', stick: true, queue: [], emotes: null, ready: false };
    const go = () => { if (p.ready) return; p.ready = true; if (p.queue.length && !flushScheduled) { flushScheduled = true; requestAnimationFrame(flush); } };
    loadChatAssets(ch).then(go);
    setTimeout(go, 2500);
    followBottom(p, key);
    chatBody.append(el);
    panes.set(key, p);
    return p;
  }

  // Keeping chat at the newest message. Only *you* scrolling up stops it:
  // emotes and badges loading, old lines being removed, or the pinned message
  // appearing all change the size of the chat, and used to make it think you'd
  // scrolled away (so it got stuck until you scrolled back down).
  function followBottom(p, key) {
    const el = p.el;
    let userAt = 0;
    const mark = () => { userAt = performance.now(); };
    el.addEventListener('wheel', mark, { passive: true });
    el.addEventListener('touchmove', mark, { passive: true });
    el.addEventListener('pointerdown', mark); // dragging the scrollbar
    el.addEventListener('keydown', mark);
    const atEnd = () => el.scrollTop + el.clientHeight >= el.scrollHeight - 60;
    el.addEventListener('scroll', () => {
      const byUser = performance.now() - userAt < 400;
      if (byUser) p.stick = atEnd();
      else if (p.stick && !atEnd()) el.scrollTop = el.scrollHeight; // something grew: stay at the bottom
      if (p.stick && chatKey === key) $('#chat-more').hidden = true;
    });
    // Pause on hover: new messages wait while the mouse is over the chat.
    el.addEventListener('mouseenter', () => { p.hover = true; });
    el.addEventListener('mouseleave', () => {
      p.hover = false;
      paintPaused(p);
      if (p.queue.length && !flushScheduled) { flushScheduled = true; requestAnimationFrame(flush); }
    });
    // images (emotes, badges) finishing loading make lines taller
    el.addEventListener('load', () => { if (p.stick) el.scrollTop = el.scrollHeight; }, true);
    // the chat box changing size (pinned message, hype train, resizing the window)
    new ResizeObserver(() => { if (p.stick) el.scrollTop = el.scrollHeight; }).observe(el);
  }

  // "Chat paused" note while the mouse holds the chat still.
  function paintPaused(p) {
    const note = $('#chat-paused');
    const on = !!(p.hover && p.stick && S.chatPauseOnHover && p.queue.length && panes.get(chatKey) === p);
    note.hidden = !on;
    if (on) note.textContent = `Chat paused · ${p.queue.length} new`;
  }

  // Batch new messages once per frame so busy chats stay smooth.
  let flushScheduled = false;
  function queue(key, build) {
    if (key.startsWith('twitch:') && !chat.channels.has(key.slice(7))) return;
    const p = key.startsWith('twitch:') ? twitchPane(key.slice(7)) : panes.get(key);
    if (!p) return;
    p.queue.push(build);
    // Merged chat gets the same line, tagged with its channel. Only the chat
    // you're looking at is drawn, so this costs almost nothing extra.
    const m = key.startsWith('twitch:') && panes.get(MERGED);
    if (m) { const ch = key.slice(7); m.queue.push(() => tagLine(ch, build())); }
    if (!flushScheduled) { flushScheduled = true; requestAnimationFrame(flush); }
  }

  // ---- Merged chat: every Twitch chat in multi-view in one list --------------
  const TAG_COLORS = ['#a970ff', '#2fb5ff', '#00c48c', '#ffb31a', '#ff6b81', '#4dd4d4', '#ff8c42', '#b3e05c', '#e879f9', '#7c9cff'];
  // Twitch chats that would go in the merged list (open, chat on).
  const mergedChannels = () => chatStreams().filter((s) => s.platform === 'twitch').map((s) => s.id.toLowerCase());
  const canMerge = () => !!S.chatMerged && mergedChannels().length >= 2;
  function tagColor(ch) {
    const i = streams.filter((s) => s.platform === 'twitch').findIndex((s) => s.id.toLowerCase() === ch);
    if (i >= 0) return TAG_COLORS[i % TAG_COLORS.length];
    let h = 0;
    for (const c of ch) h = (h * 31 + c.charCodeAt(0)) | 0;
    return TAG_COLORS[Math.abs(h) % TAG_COLORS.length];
  }
  function tagLine(ch, el) {
    el.dataset.ch = ch;
    const s = streams.find((x) => x.platform === 'twitch' && x.id.toLowerCase() === ch);
    const tag = h('span', { class: 'ch-tag', text: s?.label || ch, title: `#${ch} · click to send your messages here` });
    tag.style.setProperty('--c', tagColor(ch));
    const ref = el.querySelector(':scope > .reply-ref');
    ref ? ref.after(tag) : el.prepend(tag);
    return el;
  }
  function mergedPane() {
    let p = panes.get(MERGED);
    if (p) return p;
    const el = h('div', { class: 'chat-pane merged' }, h('div', { class: 'chat-empty', text: 'All Twitch chats in one list. New messages show up here.' }));
    p = { el, kind: 'twitch', merged: true, stick: true, queue: [], ready: true };
    followBottom(p, MERGED);
    chatBody.append(el);
    panes.set(MERGED, p);
    return p;
  }
  // Where a message typed in merged chat goes.
  function mergedTarget() {
    const list = mergedChannels();
    if (sendTo && list.includes(sendTo)) return sendTo;
    for (const k of [prioKey, focusKey]) {
      const s = k && streams.find((x) => keyOf(x) === k);
      if (s?.platform === 'twitch' && list.includes(s.id.toLowerCase())) return s.id.toLowerCase();
    }
    return list[0] || null;
  }
  function setSendTo(ch) {
    sendTo = ch;
    updateChatInput();
    paintPoints();
    layout();
  }
  function flush() {
    flushScheduled = false;
    const max = Number(S.chatMaxLines) || 250;
    for (const [key, p] of panes) {
      if (!p.queue.length) continue;
      // Chats you can't see aren't drawn: their newest messages wait (only
      // as many as the chat keeps) and are drawn when you switch to it.
      if (p.kind === 'twitch' && (!p.ready || !p.el.classList.contains('on'))) { if (p.queue.length > max) p.queue.splice(0, p.queue.length - max); continue; }
      // Paused while the mouse is over the chat (so you can read and click).
      if (p.hover && p.stick && S.chatPauseOnHover) { if (p.queue.length > max * 2) p.queue.splice(0, p.queue.length - max * 2); paintPaused(p); continue; }
      const items = p.queue.splice(0, p.queue.length).slice(-max);
      const frag = document.createDocumentFragment();
      for (const b of items) frag.append(b());
      if (p.stick && key === chatKey) Motion.lines([...frag.childNodes]);
      p.el.querySelector('.chat-empty')?.remove();
      p.el.append(frag);
      if (p.stick) {
        while (p.el.childElementCount > max) p.el.firstElementChild.remove();
        p.el.scrollTop = p.el.scrollHeight;
      } else {
        // Scrolled up to read: keep what you're looking at in place (lines
        // aren't removed above you until there are far too many).
        if (p.el.childElementCount > max * 4) {
          const before = p.el.scrollHeight;
          while (p.el.childElementCount > max * 3) p.el.firstElementChild.remove();
          p.el.scrollTop -= before - p.el.scrollHeight;
        }
        if (key === chatKey) $('#chat-more').hidden = false;
      }
    }
  }
  $('#chat-more').addEventListener('click', () => {
    const p = panes.get(chatKey);
    if (p) {
      p.stick = true;
      const max = Number(S.chatMaxLines) || 250;
      while (p.el.childElementCount > max) p.el.firstElementChild.remove();
      p.el.scrollTop = p.el.scrollHeight;
    }
    $('#chat-more').hidden = true;
  });

  chatBody.addEventListener('click', (e) => {
    // "Replying to @someone": jump to the message it answers, if it's still in
    // the chat; otherwise show that person's messages.
    const ref = e.target.closest('.msg .reply-ref');
    if (ref) {
      const pane = ref.closest('.chat-pane');
      const parent = ref.dataset.parent && pane?.querySelector(`.msg[data-id="${CSS.escape(ref.dataset.parent)}"]`);
      if (parent) {
        parent.scrollIntoView({ block: 'center', behavior: 'smooth' });
        parent.classList.add('flash');
        setTimeout(() => parent.classList.remove('flash'), 1400);
      } else {
        const ch = ref.closest('.msg')?.dataset.ch || pane?.dataset.ch;
        const who = ref.dataset.login;
        if (ch && who) openUserCard(ch, who);
      }
      e.stopPropagation();
      return;
    }
    const name = e.target.closest('.msg .name');
    if (name) {
      const msg = name.closest('.msg');
      const pane = name.closest('.chat-pane');
      const ch = msg?.dataset.ch || pane?.dataset.ch;
      if (msg?.dataset.user && ch) { e.stopPropagation(); openUserCard(ch, msg.dataset.user); }
      return;
    }
    // Merged chat: a channel tag picks where your messages go.
    const tag = e.target.closest('.msg > .ch-tag');
    if (tag) {
      const ch = tag.parentElement.dataset.ch;
      if (ch) { setSendTo(ch); $('#chat-input').focus(); }
      return;
    }
    const a = e.target.closest('a[data-url]');
    if (a) { e.preventDefault(); prism.openExternal(a.dataset.url); }
  });

  // ---- Per-user message history (click a name to see everything they said)
  // Kept separately from the visible chat so it survives the chat's line cap.
  const USER_LOG_MAX = 60;        // messages kept per person
  const USER_LOG_USERS = 800;     // people kept per channel (least recent dropped)
  const USER_LOG_TOTAL = 6000;    // messages kept per channel in all (busy chats add up fast)
  const KEEP_TAGS = ['id', 'login', 'display-name', 'color', 'badges', 'emotes', 'reply-parent-display-name', 'reply-parent-msg-body', 'reply-parent-user-login', 'reply-parent-msg-id'];
  // Keep only what's needed to show the message again (the full tags were
  // several times bigger, which added up in long sessions on busy channels).
  const slimMsg = (m) => {
    const tags = {};
    for (const k of KEEP_TAGS) if (m.tags[k] !== undefined && m.tags[k] !== '') tags[k] = m.tags[k];
    return { tags, nick: m.nick, text: m.text };
  };
  const logTotals = new Map(); // channel -> messages kept
  const userLogs = new Map();     // channel -> Map(login -> { name, color, badges, msgs: [] })
  let userCard = null;            // { ch, login }

  function logUserMessage(ch, m, opt = {}) {
    const login = (m.tags.login || m.nick || '').toLowerCase();
    if (!login) return;
    let byUser = userLogs.get(ch);
    if (!byUser) { byUser = new Map(); userLogs.set(ch, byUser); }
    let u = byUser.get(login);
    if (opt.history) {
      // Older messages go in front, and don't count as recent activity.
      if (!u) { u = { msgs: [] }; byUser.set(login, u); }
      u.name = u.name || m.tags['display-name'] || m.nick || login;
      u.color = u.color || m.tags.color;
      u.badges = u.badges || m.tags.badges;
      if (u.msgs.length < USER_LOG_MAX) { u.msgs.unshift({ at: opt.at, m: slimMsg(m), deleted: !!opt.deleted, history: true }); logTotals.set(ch, (logTotals.get(ch) || 0) + 1); }
      if (userCard && userCard.ch === ch && userCard.login === login) renderUserCard(false);
      return;
    }
    if (u) byUser.delete(login); // re-insert: most recent last
    else u = { msgs: [] };
    u.name = m.tags['display-name'] || m.nick || login;
    u.color = m.tags.color;
    u.badges = m.tags.badges;
    u.msgs.push({ at: Date.now(), m: slimMsg(m), deleted: false });
    let total = (logTotals.get(ch) || 0) + 1;
    if (u.msgs.length > USER_LOG_MAX) { u.msgs.shift(); total--; }
    byUser.set(login, u);
    // Too many people or messages: forget the least recently active people.
    while (byUser.size > USER_LOG_USERS || (total > USER_LOG_TOTAL && byUser.size > 1)) {
      const oldest = byUser.keys().next().value;
      total -= byUser.get(oldest).msgs.length;
      byUser.delete(oldest);
    }
    logTotals.set(ch, total);
    if (userCard && userCard.ch === ch && userCard.login === login) renderUserCard(true);
  }
  function markUserLog(ch, login, test) {
    const u = userLogs.get(ch)?.get(String(login).toLowerCase());
    if (!u) return;
    for (const x of u.msgs) if (test(x)) x.deleted = true;
    if (userCard && userCard.ch === ch && userCard.login === String(login).toLowerCase()) renderUserCard(false);
  }
  function markMessageLog(ch, id) {
    if (!id) return;
    for (const [login, u] of userLogs.get(ch) || []) {
      if (u.msgs.some((x) => x.m.tags.id === id)) { markUserLog(ch, login, (x) => x.m.tags.id === id); return; }
    }
  }

  const cardEl = h('div', { class: 'user-card', hidden: true });
  $('#chat').append(cardEl);

  function openUserCard(ch, login) {
    userCard = { ch, login: login.toLowerCase() };
    renderUserCard(false, true);
  }
  function closeUserCard() {
    if (userCard?.kick) { try { userCard.wv.send('prism-kick-card-closed'); } catch {} }
    userCard = null; cardEl.hidden = true; cardEl.textContent = '';
  }

  // Kick: the same kind of card, from what Kick's chat page heard.
  const KICK_BADGE = { broadcaster: 'LIVE', moderator: 'MOD', vip: 'VIP', og: 'OG', founder: 'FOUNDER', subscriber: 'SUB', sub_gifter: 'GIFTER', verified: '✓', staff: 'STAFF' };
  function kickText(raw) {
    const out = document.createDocumentFragment();
    let last = 0;
    for (const m of raw.matchAll(/\[emote:(\d+):([^\]]*)\]/g)) {
      if (m.index > last) out.append(raw.slice(last, m.index));
      out.append(h('img', { class: 'emote', src: `https://files.kick.com/emotes/${m[1]}/fullsize`, alt: m[2], title: m[2] }));
      last = m.index + m[0].length;
    }
    if (last < raw.length) out.append(raw.slice(last));
    return out;
  }
  function openKickCard(wv, d, fresh) {
    const list = cardEl.querySelector('.uc-list');
    const nearBottom = !list || list.scrollTop + list.clientHeight >= list.scrollHeight - 30;
    userCard = { kick: true, wv, login: d.login };
    const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const nameEl = h('b', { class: 'uc-name', text: d.name });
    const sample = PrismChat.renderMessage({ tags: { color: d.color || '' }, nick: d.login, text: '' }, {});
    nameEl.style.color = sample.querySelector('.name').style.color;
    const badges = h('span', { class: 'uc-badges' }, ...(d.badges || []).filter((b) => KICK_BADGE[b.type]).map((b) =>
      h('span', { class: 'badge b-' + (b.type === 'broadcaster' ? 'broadcaster' : b.type === 'moderator' ? 'moderator' : b.type === 'vip' ? 'vip' : 'subscriber'),
        text: KICK_BADGE[b.type], title: b.text + (b.count ? ` (${b.count} months)` : '') })));
    const newList = h('div', { class: 'uc-list' });
    for (const m of d.msgs || []) newList.append(h('div', { class: 'msg' }, h('span', { class: 'uc-time', text: fmtTime(m.at) }), h('span', { class: 'text' }, kickText(m.raw))));
    if (!d.msgs?.length) newList.append(h('div', { class: 'chat-empty', text: `No recent messages from ${d.name}.` }));
    const n = d.msgs?.length || 0;
    cardEl.textContent = '';
    cardEl.append(
      h('div', { class: 'uc-head' },
        h('div', { class: 'uc-who' }, badges, nameEl, h('span', { class: 'uc-count', text: `${n}${n >= 60 ? '+' : ''} message${n === 1 ? '' : 's'}` })),
        h('button', { class: 'icon-btn', title: 'Close', text: '✕', onclick: closeUserCard })),
      newList,
      h('div', { class: 'uc-actions' },
        h('button', { class: 'btn', text: 'Kick profile', onclick: () => prism.openExternal(`https://kick.com/${encodeURIComponent(d.login)}`) }),
        h('span', { class: 'uc-ch muted', text: 'Kick · ' + d.slug })));
    cardEl.style.top = ($('#chat-tabs').offsetHeight + 6) + 'px';
    cardEl.style.bottom = '6px';
    cardEl.hidden = false;
    if (fresh || nearBottom) newList.scrollTop = newList.scrollHeight;
  }

  function renderUserCard(appendOnly, scrollToEnd) {
    if (!userCard || userCard.kick) return;
    const { ch, login } = userCard;
    const u = userLogs.get(ch)?.get(login);
    const list = cardEl.querySelector('.uc-list');
    const nearBottom = list ? list.scrollTop + list.clientHeight >= list.scrollHeight - 30 : true;
    const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const canMod = chat.signedIn && isMod(ch) && login !== selfLogin && !isStaffish(u?.badges);
    const row = (x) => {
      const line = PrismChat.renderMessage(x.m, msgOpts(ch));
      line.querySelector('.name')?.remove();
      line.querySelectorAll('.badge, .badge-img').forEach((b) => b.remove());
      if (line.firstChild?.nodeType === 3) line.firstChild.remove(); // the ": " after the name
      line.prepend(h('span', { class: 'uc-time', text: fmtTime(x.at) }));
      if (x.history) line.classList.add('history');
      if (x.deleted) line.classList.add('deleted');
      if (canMod && x.m.tags.id && !x.deleted) {
        const del = h('button', { class: 'mod-i mod-del uc-del', title: 'Delete this message' });
        del.innerHTML = MOD_ICONS.del;
        del.onclick = (e) => { e.stopPropagation(); modAction(ch, { action: 'delete', messageId: x.m.tags.id }); };
        line.append(del);
      }
      return line;
    };

    if (appendOnly && list && u) {
      list.querySelector('.chat-empty')?.remove();
      list.append(row(u.msgs[u.msgs.length - 1]));
      while (list.childElementCount > USER_LOG_MAX) list.firstElementChild.remove();
      cardEl.querySelector('.uc-count').textContent = countText(u);
      if (nearBottom) list.scrollTop = list.scrollHeight;
      return;
    }

    cardEl.textContent = '';
    const name = u?.name || login;
    const badges = h('span', { class: 'uc-badges' });
    for (const b of (u?.badges || '').split(',')) {
      const key = b.split('/')[0];
      const label = { broadcaster: 'LIVE', moderator: 'MOD', vip: 'VIP', subscriber: 'SUB', partner: '✓' }[key];
      if (label) badges.append(h('span', { class: 'badge b-' + key, text: label }));
    }
    const nameEl = h('b', { class: 'uc-name', text: name });
    const sample = PrismChat.renderMessage({ tags: { color: u?.color || '' }, nick: login, text: '' }, {});
    nameEl.style.color = sample.querySelector('.name').style.color;

    const newList = h('div', { class: 'uc-list' });
    if (u?.msgs.length) for (const x of u.msgs) newList.append(row(x));
    else newList.append(h('div', { class: 'chat-empty', text: `No recent messages from ${name} in #${ch}.` }));

    cardEl.append(
      h('div', { class: 'uc-head' },
        h('div', { class: 'uc-who' }, badges, nameEl, h('span', { class: 'uc-count', text: u ? countText(u) : '' })),
        h('button', { class: 'icon-btn', title: 'Close', text: '✕', onclick: closeUserCard })),
      newList,
      h('div', { class: 'uc-actions' },
        h('button', { class: 'btn', text: '@ Mention', hidden: !chat.signedIn, onclick: () => {
          const input = $('#chat-input');
          if (chatKey === MERGED) setSendTo(ch);
          input.value = (input.value ? input.value.replace(/\s*$/, ' ') : '') + '@' + name + ' ';
          closeUserCard();
          input.focus();
        } }),
        h('button', { class: 'btn', text: 'Twitch profile', onclick: () => prism.openExternal(`https://www.twitch.tv/${login}`) }),
        h('button', { class: 'btn', text: 'Hide in chat', title: 'Stop showing their messages (undo in Settings → Chat)', onclick: async () => {
          const list = listOf(S.chatHideUsers);
          if (!list.includes(login)) list.push(login);
          await save({ chatHideUsers: list.join(', ') });
          for (const m of $$(`.chat-pane .msg[data-user="${CSS.escape(login)}"]`)) m.remove();
          closeUserCard();
          toast(`Hidden ${name} in chat`);
        } }),
        h('span', { class: 'uc-ch muted', text: '#' + ch })),
      canMod ? h('div', { class: 'uc-mod' },
        h('span', { class: 'muted small', text: 'Time out' }),
        ...[[60, '1m'], [600, '10m'], [3600, '1h'], [86400, '1d'], [604800, '1w']].map(([sec, label]) =>
          h('button', { class: 'chip', text: label, title: `Time out ${name} for ${label}`, onclick: (e) => { e.stopPropagation(); modAction(ch, { action: 'timeout', seconds: sec, user: login, name }); } })),
        h('button', { class: 'chip danger', text: 'Ban', onclick: (e) => { e.stopPropagation(); modAction(ch, { action: 'ban', user: login, name }); } }),
        h('button', { class: 'chip', text: 'Unban', onclick: (e) => { e.stopPropagation(); modAction(ch, { action: 'unban', user: login, name }); } })) : null);
    // Sit between the (possibly wrapped) tabs and the message box.
    const footer = [$('#chat-form'), $('#chat-signin')].find((el) => !el.hidden);
    cardEl.style.top = ($('#chat-tabs').offsetHeight + 6) + 'px';
    cardEl.style.bottom = ((footer ? footer.offsetHeight : 0) + 6) + 'px';
    cardEl.hidden = false;
    if (scrollToEnd || nearBottom) newList.scrollTop = newList.scrollHeight;
  }
  function countText(u) {
    const n = u.msgs.length;
    return `${n}${n >= USER_LOG_MAX ? '+' : ''} message${n === 1 ? '' : 's'}`;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && userCard) closeUserCard(); });
  document.addEventListener('click', (e) => { if (userCard && !cardEl.contains(e.target)) closeUserCard(); });

  // ---- Chat typing helpers ---------------------------------------------------
  // Twitch emotes seen in chat (their names come with each message).
  const seenTwitchEmotes = new Map(); // name -> url
  function learnEmotes(m) {
    const tag = m.tags.emotes;
    if (!tag) return;
    const chars = Array.from(m.text);
    for (const group of tag.split('/')) {
      const [id, pos] = group.split(':');
      if (!pos) continue;
      const [a, b] = pos.split(',')[0].split('-').map(Number);
      const name = chars.slice(a, b + 1).join('');
      if (!name || seenTwitchEmotes.has(name)) continue;
      seenTwitchEmotes.set(name, `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0`);
      if (seenTwitchEmotes.size > 800) seenTwitchEmotes.delete(seenTwitchEmotes.keys().next().value);
    }
  }

  // @mention chime
  let audioCtx = null, lastChime = 0;
  function checkMention(m) {
    if (!S.mentionSound || !selfLogin) return;
    if ((m.tags.login || m.nick || '').toLowerCase() === selfLogin) return;
    if (!new RegExp(`(^|[^\\w])@?${selfLogin}([^\\w]|$)`, 'i').test(m.text)) return;
    if (Date.now() - lastChime < 3000) return;
    lastChime = Date.now();
    try {
      audioCtx = audioCtx || new AudioContext();
      const t0 = audioCtx.currentTime;
      for (const [f, at] of [[880, 0], [1320, 0.12]]) {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + at);
        g.gain.exponentialRampToValueAtTime(0.18, t0 + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.25);
        o.connect(g).connect(audioCtx.destination);
        o.start(t0 + at); o.stop(t0 + at + 0.3);
      }
    } catch {}
  }

  function currentTwitchChannel() {
    if (chatKey === MERGED) return mergedTarget();
    const s = chatStreams().find((x) => keyOf(x) === chatKey);
    return s?.platform === 'twitch' ? s.id : null;
  }
  // Emotes you can use in this chat: channel (7TV/BTTV/FFZ), global, and Twitch ones seen in chat.
  function emoteSets(ch) {
    const sets = [];
    const room = panes.get('twitch:' + ch)?.emotes;
    if (S.thirdPartyEmotes && room?.size) sets.push(['This channel', room]);
    if (seenTwitchEmotes.size) sets.push(['Twitch (seen in chat)', seenTwitchEmotes]);
    if (S.thirdPartyEmotes && globalEmotes.size) sets.push(['Global 7TV / BTTV', globalEmotes]);
    return sets;
  }

  // Tab completion: emotes and recent chatters (start with @ for names only).
  const chatInput = $('#chat-input');
  let completion = null; // { start, end, list, i }
  for (const ev of ['input', 'blur', 'mousedown']) chatInput.addEventListener(ev, () => (completion = null));
  chatInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') { if (e.key !== 'Shift') completion = null; return; }
    e.preventDefault();
    const ch = currentTwitchChannel();
    if (!ch) return;
    if (!completion) {
      const caret = chatInput.selectionStart;
      const before = chatInput.value.slice(0, caret);
      const m = before.match(/(\S+)$/);
      if (!m) return;
      const word = m[1];
      const start = caret - word.length;
      const atName = word.startsWith('@');
      const q = (atName ? word.slice(1) : word).toLowerCase();
      const list = [];
      const seen = new Set();
      const push = (v) => { const k = v.toLowerCase(); if (!seen.has(k) && k.startsWith(q) && k !== q) { seen.add(k); list.push(v); } };
      if (!atName) for (const [, set] of emoteSets(ch)) for (const name of set.keys()) push(name);
      // Recent chatters, most recent first.
      const emoteCount = list.length;
      const users = [...(userLogs.get(ch) || new Map()).values()].reverse();
      for (const u of users) push(u.name);
      // Emotes sorted shortest-first; names keep most-recent-first order.
      const emotes = list.slice(0, emoteCount).sort((a, b) => a.length - b.length || a.localeCompare(b));
      const names = list.slice(emoteCount).map((n) => (atName ? '@' + n : n));
      const all = [...emotes, ...names];
      if (!all.length) return;
      completion = { start, end: caret, list: all, i: -1 };
    }
    const c = completion;
    c.i = (c.i + (e.shiftKey ? -1 : 1) + c.list.length) % c.list.length;
    const pick = c.list[c.i] + ' ';
    chatInput.value = chatInput.value.slice(0, c.start) + pick + chatInput.value.slice(c.end);
    c.end = c.start + pick.length;
    chatInput.setSelectionRange(c.end, c.end);
  });

  // Emote picker
  const picker = $('#emote-picker');
  $('#emote-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    picker.hidden = !picker.hidden;
    if (!picker.hidden) { $('#emote-search').value = ''; renderEmotePicker(); $('#emote-search').focus(); }
  });
  $('#emote-search').addEventListener('input', renderEmotePicker);
  $('#emote-search').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { picker.hidden = true; chatInput.focus(); }
    if (e.key === 'Enter') { e.preventDefault(); $('#emote-grid .eg-emote')?.click(); } // Enter picks the first match
  });
  document.addEventListener('click', (e) => { if (!picker.hidden && !picker.contains(e.target)) picker.hidden = true; });
  function renderEmotePicker() {
    const grid = $('#emote-grid');
    grid.textContent = '';
    const ch = currentTwitchChannel();
    const q = $('#emote-search').value.trim().toLowerCase();
    let shown = 0;
    for (const [title, set] of emoteSets(ch)) {
      const names = [...set.keys()].filter((n) => !q || n.toLowerCase().includes(q)).slice(0, 300);
      if (!names.length) continue;
      grid.append(h('div', { class: 'eg-title', text: `${title} · ${names.length}` }));
      const row = h('div', { class: 'eg-set' });
      for (const name of names) {
        row.append(h('button', { type: 'button', class: 'eg-emote', title: name, onclick: () => {
          const v = chatInput.value;
          chatInput.value = v + (v && !v.endsWith(' ') ? ' ' : '') + name + ' ';
          chatInput.focus();
        } }, h('img', { src: set.get(name), alt: name, loading: 'lazy' })));
        shown++;
      }
      grid.append(row);
    }
    if (!shown) grid.append(h('div', { class: 'sug-hint', text: q ? 'No emotes match.' : 'Emotes show up here once the chat has loaded.' }));
  }

  // YouTube and Kick chats are their own pages; only the one you're viewing stays loaded.
  function webChatUrl(s) {
    if (s.platform === 'youtube') return `https://www.youtube.com/live_chat?is_popout=1&dark_theme=1&v=${encodeURIComponent(s.id)}`;
    if (s.platform === 'kick') return `https://kick.com/popout/${encodeURIComponent(s.id)}/chat`;
  }
  function webPane(key, s) {
    let p = panes.get(key);
    if (p) return p;
    const wv = h('webview', { partition: info.platforms[s.platform].partition, src: webChatUrl(s), webpreferences: 'backgroundThrottling=yes' });
    const el = h('div', { class: 'chat-pane web' }, wv);
    p = { el, kind: 'web', stick: true, queue: [] };
    // Kick: clicking a message opens that person's chat history (from the
    // Kick chat page's helper, see preload/kick-chat.js).
    if (s.platform === 'kick') {
      wv.addEventListener('ipc-message', (e) => {
        if (e.channel === 'prism-kick-user' && e.args[0]) openKickCard(wv, e.args[0], true);
        else if (e.channel === 'prism-kick-user-update' && e.args[0] && userCard?.kick && userCard.login === e.args[0].login) openKickCard(wv, e.args[0], false);
      });
    }
    chatBody.append(el);
    panes.set(key, p);
    return p;
  }
  function dropChatPane(key) {
    const p = panes.get(key);
    if (!p) return;
    p.el.remove();
    panes.delete(key);
  }

  function setChat(key) {
    const merged = key === MERGED;
    if (merged && !canMerge()) return;
    const s = merged ? null : visibleStreams().find((x) => keyOf(x) === key);
    if (!merged && !s) return;
    if (s?.chatOff) { setChatOff(key, false); return; }
    if (!S.chatVisible) { S.chatVisible = true; applyChatVisible(); save({ chatVisible: true }); }
    chatKey = key;
    if (userCard) closeUserCard();
    for (const [k, p] of panes) {
      if (p.kind === 'web' && k !== key) dropChatPane(k);
    }
    const p = merged ? mergedPane() : s.platform === 'twitch' ? twitchPane(s.id) : webPane(key, s);
    for (const x of panes.values()) x.el.classList.toggle('on', x === p);
    if (p.queue?.length && !flushScheduled) { flushScheduled = true; requestAnimationFrame(flush); } // draw what waited while hidden
    if (p.kind === 'twitch') paintPaused(p); else $('#chat-paused').hidden = true;
    if (p.kind === 'twitch' && p.stick) p.el.scrollTop = p.el.scrollHeight;
    $('#chat-more').hidden = true;
    ChatTop.show(s?.platform === 'twitch' ? s.id.toLowerCase() : null);
    renderChatTabs();
    updateChatInput();
    paintPoints();
    layout();
  }

  // ---- Above chat: the pinned message and a running hype train --------------
  const ChatTop = (() => {
    let login = null, data = null, timer = null, tick = null, act = null, actTimer = null;
    const hidden = new Set(); // pinned messages you closed
    const folded = new Set(); // prediction / poll cards you folded
    const voted = new Map();  // poll id -> choice you voted for
    let amount = 100;         // points to predict with (remembered)
    let busy = false;
    async function load() {
      const l = login;
      if (!l) return;
      const r = await prism.twitchChatExtras(l).catch(() => null);
      if (l !== login || !r || r.error) return;
      data = r;
      paint();
    }
    // Predictions and polls: checked every 30 s, every 4 s while one is open.
    async function loadAct() {
      clearTimeout(actTimer);
      const l = login;
      if (!l) return;
      const r = await prism.twitchInteract(l).catch(() => null);
      if (l !== login) return;
      if (r && !r.error) { act = r; if (!busy) paint(); }
      const open = act?.prediction?.status === 'ACTIVE' || act?.prediction?.status === 'LOCKED' || act?.poll?.status === 'ACTIVE';
      actTimer = setTimeout(loadAct, document.hidden ? 60000 : open ? 4000 : 30000);
    }
    const PRED_COLORS = { BLUE: '#387aff', PINK: '#f5009b' };
    const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n));
    function card(kind, id, head, right, body, summary) {
      const el = h('div', { class: kind + (folded.has(id) ? ' folded' : '') },
        h('div', { class: 'act-head', title: 'Fold / unfold', onclick: () => { folded.has(id) ? folded.delete(id) : folded.add(id); el.classList.toggle('folded'); } },
          h('span', { text: head }), h('span', { class: 'act-sum', text: summary || '' }), right, h('span', { class: 'act-chev', text: '▾' })),
        body);
      return el;
    }
    function predictionCard(p) {
      const total = p.outcomes.reduce((a, o) => a + o.points, 0);
      const users = p.outcomes.reduce((a, o) => a + o.users, 0);
      const left = h('span', { class: 'act-left' });
      const timeText = () => {
        if (p.status === 'ACTIVE') {
          const end = new Date(p.createdAt).getTime() + p.window * 1000;
          const ms = end - Date.now();
          return ms > 0 ? 'Closes in ' + fmtClock(ms / 1000) : 'Closing…';
        }
        return { LOCKED: 'Locked · waiting for the result', RESOLVED: 'Result is in', CANCELED: 'Canceled · points refunded', RESOLVE_PENDING: 'Deciding…' }[p.status] || p.status;
      };
      left.textContent = timeText();
      const canBet = p.status === 'ACTIVE' && act.signedIn;
      const amt = h('input', { class: 'pred-amt', type: 'number', min: 1, step: 10, value: amount, title: 'Points to predict' });
      amt.addEventListener('input', () => { amount = Math.max(1, Math.floor(Number(amt.value) || 0)); });
      amt.addEventListener('focus', () => { busy = true; });
      amt.addEventListener('blur', () => { busy = false; });
      const rows = p.outcomes.map((o, i) => {
        const color = PRED_COLORS[o.color] || (i ? PRED_COLORS.PINK : PRED_COLORS.BLUE);
        const pct = total ? Math.round((o.points / total) * 100) : 0;
        const ratio = o.points ? '1:' + (total / o.points).toFixed(2) : '—';
        const mine = p.mine?.outcome === o.id;
        const won = p.winner === o.id;
        const btn = canBet && (!p.mine || mine) ? h('button', { class: 'pred-go', style: `background:${color}`, text: mine ? 'Add' : 'Predict', onclick: async (e) => {
          e.stopPropagation();
          const pts = Math.min(amount, act.balance ?? amount);
          if (!(pts > 0)) return toast("You don't have any channel points here yet.");
          e.target.disabled = true;
          const r = await prism.twitchPredict({ eventId: p.id, outcomeId: o.id, points: pts });
          if (r.ok) { folded.add(p.id); toast(`Predicted ${pts.toLocaleString()} points on "${o.title}".`); } else toast(r.error || "Couldn't predict.");
          loadAct();
        } }) : null;
        return h('div', { class: 'pred-o' + (won ? ' won' : '') + (p.winner && !won ? ' lost' : '') + (mine ? ' mine' : ''), style: `--oc:${color}` },
          h('div', { class: 'pred-o-top' },
            h('b', { class: 'pred-o-t', text: (won ? '✓ ' : '') + o.title }),
            h('span', { class: 'pred-pct', text: pct + '%' })),
          h('div', { class: 'pred-bar' }, h('i', { style: `width:${pct}%` })),
          h('div', { class: 'pred-o-meta' },
            h('span', { text: `${short(o.points)} pts · ${short(o.users)} people · ${ratio}` }),
            mine ? h('span', { class: 'pred-mine', text: `You: ${p.mine.points.toLocaleString()}` }) : o.top ? h('span', { class: 'muted', text: `Top: ${o.top.name} ${short(o.top.points)}` }) : null,
            btn));
      });
      const foot = canBet ? h('div', { class: 'pred-foot' },
        h('span', { class: 'muted', text: act.balance != null ? `You have ${act.balance.toLocaleString()} points` : '' }),
        h('div', { class: 'pred-quick' }, ...[10, 100, 1000, 5000].map((n) => h('button', { class: 'chip', text: short(n), onclick: (e) => { e.stopPropagation(); amount = n; amt.value = n; } })),
          act.balance ? h('button', { class: 'chip', text: 'All', onclick: (e) => { e.stopPropagation(); amount = act.balance; amt.value = act.balance; } }) : null, amt))
        : p.status === 'ACTIVE' && !act.signedIn ? h('div', { class: 'muted small', text: 'Sign in on the Twitch tab to predict.' }) : null;
      if (p.mine && p.winner) {
        const won = p.mine.outcome === p.winner;
        const winPts = p.outcomes.find((o) => o.id === p.winner)?.points || 1;
        rows.push(h('div', { class: 'pred-result ' + (won ? 'good' : 'bad'), text: won ? `You won ${Math.floor(p.mine.points * (total / winPts)).toLocaleString()} points!` : `You lost ${p.mine.points.toLocaleString()} points.` }));
      }
      const sum = p.title + ' · ' + p.outcomes.map((o) => `${o.title} ${total ? Math.round((o.points / total) * 100) : 0}%`).join(' / ');
      const el = card('pred', p.id, '🔮', left, h('div', { class: 'act-body' }, h('div', { class: 'act-title', text: p.title }), ...rows, foot,
        h('div', { class: 'muted small', text: `${short(total)} points from ${short(users)} people` })), sum);
      return { el, tick: () => { left.textContent = timeText(); } };
    }
    function pollCard(p) {
      const left = h('span', { class: 'act-left' });
      const timeText = () => (p.status === 'ACTIVE' && p.endsAt ? (p.endsAt - Date.now() > 0 ? fmtClock((p.endsAt - Date.now()) / 1000) + ' left' : 'Ending…') : 'Ended');
      left.textContent = timeText();
      const total = p.choices.reduce((a, c) => a + c.votes, 0);
      const top = Math.max(...p.choices.map((c) => c.votes));
      const mine = voted.get(p.id);
      const can = p.status === 'ACTIVE' && act.signedIn && !mine;
      const rows = p.choices.map((c) => {
        const pct = total ? Math.round((c.votes / total) * 100) : 0;
        return h('button', { class: 'poll-c' + (mine === c.id ? ' mine' : '') + (p.status !== 'ACTIVE' && c.votes === top && top ? ' won' : ''), disabled: !can,
          title: can ? 'Vote for this' : '', onclick: async (e) => {
            e.stopPropagation();
            const r = await prism.twitchPollVote({ pollId: p.id, choiceId: c.id });
            if (r.ok || /already/i.test(r.error || '')) { voted.set(p.id, c.id); folded.add(p.id); toast(r.ok ? `Voted "${c.title}".` : r.error); paint(); } else toast(r.error || "Couldn't vote.");
            loadAct();
          } },
          h('i', { class: 'poll-fill', style: `width:${pct}%` }),
          h('span', { class: 'poll-t', text: (mine === c.id ? '✓ ' : '') + c.title }),
          h('span', { class: 'poll-n', text: `${pct}% (${short(c.votes)})` }));
      });
      const lead = [...p.choices].sort((a, b) => b.votes - a.votes)[0];
      const el = card('poll', p.id, '📊', left, h('div', { class: 'act-body' }, h('div', { class: 'act-title', text: p.title }), ...rows,
        h('div', { class: 'muted small', text: `${short(p.total || total)} voters` + (p.status === 'ACTIVE' && !act.signedIn ? ' · sign in on the Twitch tab to vote' : '') })),
        p.title + (lead && total ? ` · ${lead.title} ${Math.round((lead.votes / total) * 100)}%` : ''));
      return { el, tick: () => { left.textContent = timeText(); } };
    }
    function paint() {
      const el = $('#chat-top');
      el.textContent = '';
      clearInterval(tick); tick = null;
      const ticks = [];
      const hype = data?.hype && (!data.hype.endsAt || new Date(data.hype.endsAt) > Date.now()) ? data.hype : null;
      const pin = data?.pinned && !hidden.has(data.pinned.id) && (!data.pinned.endsAt || new Date(data.pinned.endsAt) > Date.now()) ? data.pinned : null;
      if (hype) {
        const pct = Math.max(0, Math.min(100, Math.round((hype.progress / Math.max(1, hype.goal)) * 100)));
        const left = h('span', { class: 'hype-left' });
        const upd = () => {
          const ms = hype.endsAt ? new Date(hype.endsAt) - Date.now() : 0;
          if (hype.endsAt && ms <= 0) { paint(); return; }
          left.textContent = hype.endsAt ? fmtClock(ms / 1000) + ' left' : '';
        };
        upd();
        ticks.push(upd);
        el.append(h('div', { class: 'hype' + (hype.golden ? ' golden' : '') },
          h('div', { class: 'hype-row' }, h('b', { text: (hype.golden ? 'Golden Kappa Train' : 'Hype Train') + ` · Level ${hype.level}` }), h('span', { text: pct + '%' }), left),
          h('div', { class: 'hype-bar' }, h('i', { style: `width:${pct}%` }))));
      }
      if (pin) {
        const text = h('div', { class: 'pin-text' }, h('b', { text: pin.name + ': ', style: pin.color ? `color:${pin.color}` : '' }), pin.text);
        text.onclick = () => text.classList.toggle('open');
        el.append(h('div', { class: 'pin' },
          h('div', { class: 'pin-head' }, h('span', { text: '📌 Pinned' + (pin.by ? ' by ' + pin.by : '') }),
            h('button', { class: 'pin-x', title: 'Hide', text: '✕', onclick: () => { hidden.add(pin.id); paint(); } })),
          text));
      }
      if (act?.prediction) { const c = predictionCard(act.prediction); el.append(c.el); ticks.push(c.tick); }
      if (act?.poll) { const c = pollCard(act.poll); el.append(c.el); ticks.push(c.tick); }
      if (ticks.length) tick = setInterval(() => { for (const f of ticks) f(); }, 1000);
      el.hidden = !el.childElementCount;
    }
    return {
      // Called when the chat being shown changes.
      show(newLogin) {
        if (newLogin === login) return;
        login = newLogin;
        data = null; act = null;
        paint();
        clearInterval(timer); clearTimeout(actTimer);
        if (!login) return;
        load();
        loadAct();
        timer = setInterval(load, 30000);
      }
    };
  })();

  function renderChatTabs() {
    const vis = visibleStreams();
    const on = chatStreams();
    const tabs = $('#chat-tabs');
    tabs.textContent = '';
    if (!on.length) {
      chatKey = null;
      ChatTop.show(null);
      chatBody.querySelectorAll('.chat-pane').forEach((p) => p.classList.remove('on'));
      $('#chat-form').hidden = true;
      $('#chat-signin').hidden = true;
      if (vis.length) tabs.append(h('button', { class: 'chat-tab more', text: 'All chats are off · turn some on', onclick: toggleChatManage }));
      return;
    }
    // Merged chat: an "All" tab first, while two or more Twitch chats are on.
    const merge = canMerge();
    if (!merge && panes.has(MERGED)) { dropChatPane(MERGED); if (chatKey === MERGED) chatKey = null; }
    if (!chatKey || (chatKey === MERGED ? !merge : !on.some((s) => keyOf(s) === chatKey))) { setChat(merge ? MERGED : keyOf(on[0])); return; }
    if (merge) {
      const n = mergedChannels().length;
      tabs.append(h('button', { class: 'chat-tab all' + (chatKey === MERGED ? ' on' : ''), 'data-key': MERGED, title: `All ${n} Twitch chats in one list`, onclick: () => setChat(MERGED) },
        h('span', { class: 'tl', text: 'All' }),
        h('span', { class: 'x', text: '✕', title: 'Turn merged chat off', onclick: (e) => { e.stopPropagation(); setMerged(false); } })));
    }
    for (const s of on) {
      const k = keyOf(s);
      tabs.append(h('button', { class: 'chat-tab' + (k === chatKey ? ' on' : '') + (tiles.get(k)?.offline ? ' is-offline' : ''), 'data-key': k, title: `${s.label || s.id} · ${PLAT_NAMES[s.platform]}`, onclick: () => setChat(k) },
        h('span', { class: 'tl', text: s.label || s.id }),
        h('span', { class: 'x', text: '✕', title: 'Turn this chat off', onclick: (e) => { e.stopPropagation(); setChatOff(k, true); } })));
    }
    const off = vis.length - on.length;
    tabs.append(h('button', { class: 'chat-tab more', text: off ? `+${off} off` : '⋯', title: 'Choose which chats are on', onclick: toggleChatManage }));
  }

  // Turning a chat off leaves the channel and frees its memory.
  function setChatOff(key, off) {
    const s = streams.find((x) => keyOf(x) === key);
    if (!s) return;
    s.chatOff = off;
    if (s.platform === 'twitch') {
      if (off) { chat.part(s.id); dropChatPane('twitch:' + s.id); userLogs.delete(s.id); logTotals.delete(s.id); } else joinChat(s.id);
    } else if (off) dropChatPane(key);
    persistStreams();
    if (!off) { chatKey = key; setChat(key); }
    else { if (chatKey === key) chatKey = null; renderChatTabs(); updateChatInput(); }
    if (!$('#chat-manage').hidden) renderChatManage();
  }

  function renderChatManage() {
    const box = $('#chat-manage');
    box.textContent = '';
    box.append(h('label', { class: 'merge-row', title: 'Every Twitch chat in one list, in an "All" tab' },
      h('input', { type: 'checkbox', checked: !!S.chatMerged, onchange: (e) => setMerged(e.target.checked) }),
      'Merged chat (All tab)'));
    box.append(h('div', { class: 'h', text: 'Chats shown' }));
    for (const s of visibleStreams()) {
      const k = keyOf(s);
      box.append(h('label', {},
        h('input', { type: 'checkbox', checked: !s.chatOff, onchange: (e) => setChatOff(k, !e.target.checked) }),
        s.label || s.id,
        h('span', { class: 'p', title: PLAT_NAMES[s.platform] }, siteIcon(s.platform, 'fav fav-sm'))));
    }
  }
  function toggleChatManage(e) {
    e?.stopPropagation();
    const box = $('#chat-manage');
    box.hidden = !box.hidden;
    if (!box.hidden) renderChatManage();
  }
  document.addEventListener('click', (e) => {
    const box = $('#chat-manage');
    if (!box.hidden && !box.contains(e.target)) box.hidden = true;
  });

  function updateChatInput() {
    const merged = chatKey === MERGED;
    const s = merged ? null : chatStreams().find((x) => keyOf(x) === chatKey);
    const ch = merged ? mergedTarget() : s?.platform === 'twitch' ? s.id : null;
    $('#chat-form').hidden = !(ch && chat.signedIn);
    $('#chat-signin').hidden = !(ch && !chat.signedIn);
    if (ch) $('#chat-input').placeholder = `Send a message to #${ch}` + (selfLogin ? ` as ${selfLogin}` : '');
    // Merged chat: pick which channel your message goes to.
    const to = $('#chat-to');
    to.hidden = !(merged && ch);
    if (!to.hidden) {
      const list = mergedChannels();
      if (to.dataset.list !== list.join(',')) {
        to.textContent = '';
        for (const c of list) {
          const x = streams.find((y) => y.platform === 'twitch' && y.id.toLowerCase() === c);
          to.append(h('option', { value: c, text: x?.label || c }));
        }
        to.dataset.list = list.join(',');
      }
      to.value = ch;
      to.style.setProperty('--c', tagColor(ch));
    }
  }
  $('#chat-to').addEventListener('change', (e) => { setSendTo(e.target.value); $('#chat-input').focus(); });

  // Merged chat on or off (Settings → Chat, or the chat's ⋯ menu).
  async function setMerged(on) {
    await save({ chatMerged: !!on });
    applyMerged();
    const box = $('[data-setting="chatMerged"]');
    if (box) box.checked = !!S.chatMerged;
  }
  function applyMerged() {
    if (S.chatMerged && canMerge()) setChat(MERGED);
    else {
      if (S.chatMerged) toast('Merged chat shows up once two or more Twitch chats are open.');
      renderChatTabs();
      updateChatInput();
    }
    if (!$('#chat-manage').hidden) renderChatManage();
  }

  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#chat-input');
    const s = chatKey === MERGED ? streams.find((x) => x.platform === 'twitch' && x.id.toLowerCase() === mergedTarget())
      : visibleStreams().find((x) => keyOf(x) === chatKey);
    if (!s || s.platform !== 'twitch') return;
    const text = input.value;
    if (chat.send(s.id, text)) {
      const us = chat.userState[s.id] || {};
      const mine = { tags: { ...us, emotes: '', 'display-name': us['display-name'] || selfLogin, login: selfLogin }, nick: selfLogin, text };
      logUserMessage(s.id, mine);
      const at = Date.now();
      queue('twitch:' + s.id, () => decorate(PrismChat.renderMessage(mine, msgOpts(s.id)), mine, at));
      const p = panes.get(chatKey === MERGED ? MERGED : 'twitch:' + s.id);
      if (p) p.stick = true;
      input.value = '';
    }
  });

  let lastAuthToken = undefined;
  async function refreshChatAuth() {
    const auth = await prism.twitchChatAuth();
    const token = auth?.token || null;
    if (token === lastAuthToken) return;
    lastAuthToken = token;
    selfLogin = auth?.login?.toLowerCase() || null;
    chat.connect(auth);
    updateChatInput();
    setTimeout(refreshPoints, 1500);
  }

  // =========================================================================
  // Following (live channels on Twitch)
  // =========================================================================
  const livePanel = $('#live-panel');
  $('#live-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    livePanel.hidden = !livePanel.hidden;
    if (!livePanel.hidden) loadFollowing();
  });
  $('#live-refresh').addEventListener('click', loadFollowing);
  document.addEventListener('click', (e) => { if (!livePanel.contains(e.target)) livePanel.hidden = true; });

  async function loadFollowing() {
    const list = $('#live-list');
    list.textContent = '';
    list.append(h('div', { class: 'chat-empty', text: 'Loading…' }));
    const [res] = await Promise.all([prism.twitchFollowing(), refreshKickFollowing(true)]);
    followingCache = res.live || [];
    await checkOtherSite();
    renderSideLive();
    list.textContent = '';
    const all = liveMerged();
    const goTab = (v, label) => h('a', { href: '#', text: label, onclick: (e) => { e.preventDefault(); livePanel.hidden = true; showView(v); } });
    if (!res.signedIn) {
      if (res.error) list.append(h('div', { class: 'err-detail', text: res.error }));
      list.append(h('div', { class: 'chat-empty' }, 'Sign in on the ', goTab('twitch', 'Twitch tab'), ' to see who you follow on Twitch.'));
    }
    if (S.showKick && kickSignedIn === false) list.append(h('div', { class: 'chat-empty small' }, 'Sign in on the ', goTab('kick', 'Kick tab'), ' to see who you follow on Kick too.'));
    if (!all.length) {
      if (res.signedIn) list.append(h('div', { class: 'chat-empty' },
        res.error ? "Couldn't load your follows from Twitch. Try Refresh." : 'Nobody you follow is live right now.',
        res.error ? h('div', { class: 'err-detail', text: 'Twitch said: ' + res.error }) : null));
      return;
    }
    for (const e of all) {
      const pfs = ['twitch', 'kick'].filter((pf) => e[pf]);
      list.append(h('div', { class: 'live-item', 'data-keys': pfs.map((pf) => pf + ':' + e[pf].login.toLowerCase()).join(' '), title: liveTip(e), onclick: () => openLive(e, 'twitch') },
        h('img', { src: e.avatar || '', alt: '' }),
        h('div', { class: 'meta' },
          h('div', {}, h('span', { class: 'pf-badges' }, ...pfs.map((pf) => logo(pf, pfs.length > 1 ? `Open on ${pf === 'kick' ? 'Kick' : 'Twitch'}` : null, (ev) => { ev.stopPropagation(); openLive(e, pf); }))),
            h('b', { text: e.name }), e.game ? ' · ' + e.game : ''),
          h('div', { class: 't', text: e.title })),
        h('div', { class: 'v', text: e.viewers >= 1000 ? (e.viewers / 1000).toFixed(1) + 'K' : String(e.viewers) })));
    }
    markLive();
  }
  function markLive() {
    const added = new Set(streams.map((s) => s.platform + ':' + s.id));
    $$('.live-item').forEach((el) => el.classList.toggle('added', (el.dataset.keys || '').split(' ').some((k) => added.has(k))));
  }

  // =========================================================================
  // Settings
  // =========================================================================
  const lists = await prism.adblock.lists();
  $('#filter-lists').append(...lists.map((l) =>
    h('label', {}, h('input', { type: 'checkbox', 'data-list': l.id }), l.name)));

  // ---- Themes ---------------------------------------------------------------
  const THEMES = [
    ['midnight', 'Midnight', ['#0e0e12', '#15151b', '#9b6bff']],
    ['oled', 'OLED black', ['#000000', '#0a0a0c', '#9b6bff']],
    ['slate', 'Slate', ['#11151c', '#171c25', '#4f8cff']],
    ['forest', 'Forest', ['#0d1210', '#131a17', '#34b878']],
    ['sunset', 'Sunset', ['#140f0e', '#1c1514', '#ff7a45']],
    ['rose', 'Rose', ['#130e13', '#1b141b', '#ff5fa8']],
    ['light', 'Light', ['#f4f3f8', '#ffffff', '#7c4dff']]
  ];
  function renderThemes() {
    const box = $('#themes');
    box.textContent = '';
    for (const [id, name, [bg, panel, accent]] of THEMES) {
      box.append(h('button', { class: 'theme-opt' + ((S.theme || 'midnight') === id ? ' on' : ''), title: name, onclick: () => setTheme(id) },
        (() => {
          const prev = h('span', { class: 'theme-prev' });
          prev.style.background = bg;
          const side = h('i'); side.style.background = panel;
          const main = h('i'); main.style.background = panel; main.style.boxShadow = `inset 0 -10px 0 ${accent}`;
          const chat = h('i'); chat.style.background = panel;
          prev.append(side, main, chat);
          return prev;
        })(),
        h('span', { class: 'theme-name', text: name })));
    }
  }
  async function setTheme(id) {
    S.theme = id;
    document.documentElement.dataset.theme = id;
    await prism.setTheme(id);
    renderThemes();
    // Chat name colors are tuned for the background, so repaint visible names.
    for (const el of $$('.msg .name')) el.style.color = PrismChat.recolor(el.style.color);
  }

  // Clip folder (Settings): show where clips go, pick another, or go back.
  function paintClipFolder() {
    prism.clipWhere().then((p) => { $('#clip-where').textContent = p; $('#clip-where').title = p; }).catch(() => {});
    $('#clip-reset').hidden = !S.clipFolder;
  }
  $('#clip-choose').onclick = async () => {
    const p = await prism.chooseClipFolder().catch(() => null);
    if (!p) return;
    S.clipFolder = p;
    paintClipFolder();
    toast('Clips will be saved in ' + p);
  };
  $('#clip-open').onclick = () => prism.openClipsFolder();
  $('#clip-reset').onclick = async () => { await save({ clipFolder: '' }); paintClipFolder(); };

  function renderSettings() {
    paintClipFolder();
    renderThemes();
    $$('[data-setting]').forEach((el) => {
      const v = S[el.dataset.setting];
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v;
    });
    $$('[data-list]').forEach((el) => (el.checked = !!S.filterLists[el.dataset.list]));
    $('#allowlist').value = (S.allowlist || []).join('\n');
    $('#auto-add').value = (S.autoAddChannels || []).join('\n');
    $('#custom-filters').value = S.customFilters || '';
    $('#version').textContent = `Prism ${info.version}`;
    renderAccounts();
    renderAdScript();
    prism.adblock.status().then(showAdblockStatus);
    prism.updater.state().then(showUpdater);
  }

  $$('[data-setting]').forEach((el) => el.addEventListener('change', async () => {
    const k = el.dataset.setting;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if ('number' in el.dataset) v = Number(v);
    await save({ [k]: v });
    applySetting(k);
  }));
  $$('[data-list]').forEach((el) => el.addEventListener('change', () => {
    save({ filterLists: { [el.dataset.list]: el.checked } });
    $('#adblock-status').textContent = 'Rebuilding filters…';
  }));

  $('#copy-adlog')?.addEventListener('click', async () => {
    const log = await prism.twitchStream.adLog().catch(() => '');
    if (!log) return toast('No ad breaks yet since Prism started.');
    try { await navigator.clipboard.writeText(`Prism ${info.version} ad-break report\n${log}`); toast('Ad-break report copied. Paste it to Claude.'); }
    catch { toast("Couldn't copy the report."); }
  });

  function applySetting(k) {
    if (k === 'showKick') { applyKick(); renderAccounts(); }
    if (k === 'liveAlerts') paintBell();
    if (k === 'evenVolume') for (const t of tiles.values()) t.player?.setEven(!!S.evenVolume);
    if (k === 'chatFontSize') document.documentElement.style.setProperty('--chat-font', S.chatFontSize + 'px');
    if (k === 'defaultQuality') for (const t of tiles.values()) if (t.player && !t.stream.quality) t.player.setQuality(S.defaultQuality);
    if (k === 'quietFit') for (const t of tiles.values()) applyMute(t);
    if (k === 'animations') window.PRISM_MOTION = S.animations !== false;
    if (k === 'lowLatency') window.PRISM_LOW_LATENCY = S.lowLatency !== false;
    if (k === 'kickAds') {
      window.PRISM_KICK_ADS = S.kickAds !== false;
      Browse.kick?.reload?.();
      toast(S.kickAds ? 'Kick ads removed.' : 'Kick ad blocking off.');
    }
    if (k === 'chatStyle') document.body.classList.toggle('tw-chat', S.chatStyle !== 'prism');
    if (k === 'chatMerged') applyMerged();
    if (k === 'backgroundAudio' || k === 'duckLevel') {
      for (const x of streams) {
        if (S.backgroundAudio === 'duck' && x.muted && streams.some((y) => !y.muted && !y.ducked)) { x.muted = false; x.ducked = true; }
        else if (S.backgroundAudio !== 'duck' && x.ducked) { x.ducked = false; x.muted = true; }
      }
      for (const t of tiles.values()) applyMute(t);
      persistStreams();
    }
    if (k === 'rewindSeconds') {
      for (const [key, t] of tiles) if (t.player) { t.destroy(); tiles.delete(key); }
      renderStage();
    }
    if (k === 'twitchPlayer' || k === 'kickPlayer' || k === 'youtubePlayer') {
      const plat = { twitchPlayer: 'twitch', kickPlayer: 'kick', youtubePlayer: 'youtube' }[k];
      for (const [key, t] of tiles) if (t.stream.platform === plat) { delete t.stream.forceEmbed; t.destroy(); tiles.delete(key); }
      renderStage();
    }
    if (k === 'youtubeRowCount') Browse.youtube.applyYouTubeRows();
    if (k === 'raidMode') Raids.syncSoon();
    if (['youtubeAds', 'youtubeCodec', 'youtubeAmbient'].includes(k)) {
      reloadYouTube();
      if (k === 'youtubeAds') toast({ remove: 'YouTube ads removed.', skip: 'YouTube ads skipped as they start.', off: 'YouTube ad blocking off.' }[S.youtubeAds]);
    }
    if (k === 'twitchPreviews') { Browse.twitch.reload(); toast('Twitch tab reloaded with the new preview setting.'); }
    if (k === 'twitchAdMethod') {
      reloadTwitch();
      toast({ tas: 'Using TwitchAdSolutions for Twitch ads.', builtin: "Using Prism's built-in Twitch ad skip.", off: 'Twitch ad skipping off.' }[S.twitchAdMethod]);
      renderAdScript();
    }
    if (k === 'thirdPartyEmotes' && S.thirdPartyEmotes) loadEmotes();
    if (k === 'adblockEnabled') { toast(S.adblockEnabled ? 'Ad blocking on.' : 'Ad blocking off.'); prism.adblock.status().then(showAdblockStatus); }
  }

  function reloadYouTube() {
    for (const t of tiles.values()) if (t.stream.platform === 'youtube' && t.wv) t.wv.reload();
    Browse.youtube.reload();
  }

  // Can this PC's graphics card play AV1 video? If not, YouTube is asked for
  // VP9 instead, so videos aren't decoded on the CPU.
  if (navigator.mediaCapabilities) {
    navigator.mediaCapabilities.decodingInfo({ type: 'media-source', video: { contentType: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, bitrate: 4000000, framerate: 30 } })
      .then((r) => { const hw = !!(r.supported && r.powerEfficient); if (S.av1Hardware !== hw) save({ av1Hardware: hw }); })
      .catch(() => {});
  }

  function reloadTwitch() {
    for (const t of tiles.values()) if (t.stream.platform === 'twitch' && t.wv) t.wv.reload();
    Browse.twitch.reload();
  }

  async function renderAdScript(st) {
    st = st || await prism.twitchAdScript.status();
    const urlBox = $('#ad-script-url');
    if (document.activeElement !== urlBox) urlBox.value = S.twitchAdScriptUrl || st.defaultUrl;
    $('#ad-script-box').hidden = S.twitchAdMethod !== 'tas';
    const el = $('#ad-script-status');
    if (st.error && !st.loaded) el.textContent = "Couldn't load the script: " + st.error;
    else if (st.loaded && st.bundled) el.textContent = `Using Prism's built-in copy${st.version ? ' (script v' + st.version + ')' : ''}` + (st.error ? ` · download failed: ${st.error}` : '');
    else if (st.loaded) el.textContent = `Loaded${st.version ? ' (script v' + st.version + ')' : ''} · updated ${new Date(st.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` + (st.error ? ` · last update failed: ${st.error}` : '');
    else el.textContent = 'Downloading the script…';
  }
  prism.twitchAdScript.onStatus((st) => { renderAdScript(st); reloadTwitch(); });
  $('#ad-script-save').addEventListener('click', async () => {
    const v = $('#ad-script-url').value.trim();
    if (!/^https:\/\//.test(v)) return toast('The script address must start with https://');
    await save({ twitchAdScriptUrl: v });
    $('#ad-script-status').textContent = 'Downloading the script…';
  });
  $('#ad-script-reset').addEventListener('click', async () => {
    const st = await prism.twitchAdScript.status();
    $('#ad-script-url').value = st.defaultUrl;
    await save({ twitchAdScriptUrl: st.defaultUrl });
    $('#ad-script-status').textContent = 'Downloading the script…';
  });
  $('#ad-script-refresh').addEventListener('click', async () => {
    $('#ad-script-status').textContent = 'Downloading the script…';
    renderAdScript(await prism.twitchAdScript.refresh());
    reloadTwitch();
  });

  function applyKick() {
    $('.nav-btn.kick').hidden = !S.showKick;
    if (!S.showKick) {
      Browse.kick.destroy();
      for (const [k, p] of panes) if (k.startsWith('kick:')) dropChatPane(k);
      if (currentView === 'kick') showView('multiview');
    }
    renderStage();
  }

  $('#save-auto-add').addEventListener('click', async () => {
    const list = $('#auto-add').value.split(/[\s,]+/).map((v) => (parseStream(v)?.platform === 'twitch' ? parseStream(v).id : null)).filter(Boolean);
    await save({ autoAddChannels: [...new Set(list)] });
    $('#auto-add').value = S.autoAddChannels.join('\n');
    toast(S.autoAddChannels.length ? `Auto-add saved for ${S.autoAddChannels.length} channel${S.autoAddChannels.length > 1 ? 's' : ''}.` : 'Auto-add cleared.');
  });
  $('#save-filters').addEventListener('click', async () => {
    const allow = $('#allowlist').value.split(/\s+/).map((d) => d.trim().toLowerCase()
      .replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean);
    await save({ allowlist: [...new Set(allow)], customFilters: $('#custom-filters').value });
    $('#allowlist').value = S.allowlist.join('\n');
    $('#adblock-status').textContent = 'Rebuilding filters…';
  });
  $('#update-lists').addEventListener('click', async () => {
    $('#adblock-status').textContent = 'Downloading the latest lists…';
    showAdblockStatus(await prism.adblock.update());
  });

  function showAdblockStatus(st) {
    const el = $('#adblock-status');
    if (!st) return;
    if (st.error) el.textContent = 'Filter error: ' + st.error;
    else if (!st.ready) el.textContent = 'Loading filter lists…';
    else el.textContent = `${S.adblockEnabled ? 'Active' : 'Paused'} · ${st.rules.toLocaleString()} rules · updated ${new Date(st.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  prism.adblock.onStatus(showAdblockStatus);

  async function renderAccounts() {
    const st = await prism.accounts.status();
    const box = $('#accounts');
    box.textContent = '';
    for (const p of ['twitch', 'youtube', 'tiktok', 'kick']) {
      if (p === 'kick' && !S.showKick) continue;
      const on = st[p];
      const label = on ? (p === 'twitch' && st.twitchLogin ? `Signed in as ${st.twitchLogin}` : 'Signed in') : 'Not signed in';
      box.append(h('div', { class: 'account' },
        h('span', { class: 'name', text: PLAT_NAMES[p] }),
        h('span', { class: 'state' + (on ? ' on' : ''), text: label }),
        on
          ? h('button', { class: 'btn', text: 'Sign out', onclick: async () => {
              if (!confirm(`Sign out of ${PLAT_NAMES[p]} in Prism?`)) return;
              await prism.accounts.signOut(p);
              Browse[p].destroy();
              for (const t of tiles.values()) if (t.stream.platform === p) t.reload();
              if (p === 'twitch') refreshChatAuth();
              renderAccounts();
            } })
          : h('button', { class: 'btn btn-accent', text: 'Sign in', onclick: () => showView(p) })));
    }
  }

  // =========================================================================
  // Updates
  // =========================================================================
  function showUpdater(st) {
    const pill = $('#update-pill');
    const status = $('#update-status');
    const install = $('#install-update');
    install.hidden = st.status !== 'ready';
    pill.hidden = !['downloading', 'ready'].includes(st.status);
    if (st.status === 'downloading') pill.textContent = `Updating ${st.percent || 0}%`;
    if (st.status === 'ready') pill.textContent = `Restart for ${st.available}`;
    const text = {
      dev: 'Updates are checked in the installed app.',
      idle: '',
      checking: 'Checking…',
      'up-to-date': "You're on the latest version.",
      downloading: `Downloading ${st.available} (${st.percent || 0}%)…`,
      ready: `Version ${st.available} is ready.`,
      error: "Couldn't check for updates" + (st.error ? `: ${st.error}` : '.')
    }[st.status] || '';
    status.textContent = text;
  }
  prism.updater.onState(showUpdater);
  $('#check-updates').addEventListener('click', () => prism.updater.check());
  $('#install-update').addEventListener('click', () => prism.updater.install());
  $('#update-pill').addEventListener('click', () => {
    prism.updater.state().then((st) => (st.status === 'ready' ? prism.updater.install() : showView('settings')));
  });

  // =========================================================================
  // Stream info on tiles (title, game, viewers, uptime)
  // =========================================================================
  const streamInfo = new Map(); // login -> info
  const fmtUptime = (iso) => {
    if (!iso) return '';
    const m = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 60000));
    return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
  };
  function paintTileInfo(t) {
    const el = t.infoEl;
    if (!el) return;
    el.textContent = '';
    if (t.stream.platform === 'youtube') { el.hidden = true; return; }
    const i = streamInfo.get(t.stream.platform === 'kick' ? 'kick:' + t.stream.id : t.stream.id);
    if (i && !i.live) { el.hidden = false; el.append(h('div', { class: 'ti-meta', text: 'Offline' })); return; }
    if (i) {
      if (i.game) t.lastGame = i.game;
      el.append(
        h('div', { class: 'ti-title', text: i.title || '', title: i.title || '' }),
        h('div', { class: 'ti-meta' },
          i.game ? h('span', { text: i.game }) : null,
          h('span', { class: 'ti-viewers', text: fmtViewers(i.viewers) + ' viewers' }),
          i.startedAt ? h('span', { text: 'Live ' + fmtUptime(i.startedAt) }) : null));
    }
    // NoPixel: where they are, and who else is in the same scene.
    let rp = null;
    try { rp = RP; } catch {} // not set up yet on the very first paint
    if (t.stream.platform === 'twitch' && rp) {
      const loc = rp.location(t.stream.id);
      const sc = rp.sceneFor(t.stream.id);
      const inView = new Set(streams.filter((x) => x.platform === 'twitch').map((x) => x.id));
      const others = sc ? sc.people.filter((x) => x.login !== t.stream.id) : [];
      const missing = others.filter((x) => !inView.has(x.login));
      if (loc?.area) {
        el.append(h('div', { class: 'ti-scene' },
          h('span', { text: '📍 ' + loc.area + (others.length ? ` · with ${others.slice(0, 3).map((x) => x.name).join(', ')}${others.length > 3 ? ` +${others.length - 3}` : ''}` : '') }),
          missing.length ? h('button', { class: 'ti-scene-add', text: `+ Add ${missing.length} from this scene`, onclick: (e) => {
            e.stopPropagation();
            for (const x of missing) addStream({ platform: 'twitch', id: x.login, label: x.name });
            toast(`Added ${missing.length} from ${loc.area}.`);
          } }) : null));
      }
      t.el.classList.toggle('in-scene', missing.length > 0);
    }
    el.hidden = !el.childElementCount;
  }
  function paintAllTileInfo() { for (const t of tiles.values()) paintTileInfo(t); }
  function absorbInfo(list) {
    for (const c of list || []) {
      const prev = streamInfo.get(c.login) || {};
      streamInfo.set(c.login, { ...prev, live: true, title: c.title, viewers: c.viewers, game: c.game, startedAt: c.startedAt || prev.startedAt, name: c.name, avatar: c.avatar });
    }
  }
  async function refreshStreamInfo() {
    const logins = streams.filter((s) => s.platform === 'twitch').map((s) => s.id);
    if (logins.length) {
      const res = await prism.twitchStreamInfo(logins).catch(() => ({}));
      for (const [login, i] of Object.entries(res)) streamInfo.set(login, i);
      // Site-player tiles (no lightweight player to tell us): use the info.
      for (const t of tiles.values()) {
        if (t.player || t.stream.platform !== 'twitch') continue;
        const i = res[t.stream.id.toLowerCase()] || res[t.stream.id];
        if (i && typeof i.live === 'boolean') setTileOffline(t, !i.live);
      }
    }
    for (const s of streams.filter((x) => x.platform === 'kick' && S.showKick)) {
      const r = await prism.kick.playback(s.id).catch(() => null);
      if (r && !r.error) streamInfo.set('kick:' + s.id, { live: !r.offline, title: r.title, viewers: r.viewers, game: r.game, startedAt: r.startedAt });
    }
    paintAllTileInfo();
  }
  setInterval(refreshStreamInfo, 60000);
  setInterval(paintAllTileInfo, 30000); // keep uptime ticking

  // Follow list pushed from the main process (also drives go-live alerts).
  prism.onFollowingUpdate((r) => {
    followingCache = r.live || [];
    absorbInfo(followingCache);
    renderSideLive();
    paintAllTileInfo();
    markLive();
  });
  // A go-live alert was clicked, or an auto-add channel went live.
  prism.onAddStream((p) => {
    const key = p.platform + ':' + p.id;
    if (p.auto && streams.some((s) => keyOf(s) === key)) return;
    addStream({ platform: p.platform, id: p.id, label: p.label });
    if (currentView !== 'multiview') showView('multiview');
    if (p.auto) toast(`${p.label} went live and was added to multi-view.`);
  });

  // =========================================================================
  // Channel points (balance for the open chat, bonus auto-claim)
  // =========================================================================
  const pointsEl = $('#points');
  const points = new Map(); // login -> { balance, channelId, claimId }
  const fmtPoints = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'K' : n >= 1000 ? (n / 1000).toFixed(1) + 'K' : String(n));
  function paintPoints() {
    const ch = currentTwitchChannel();
    const p = ch && points.get(ch);
    if (!p || p.balance == null) { pointsEl.hidden = true; return; }
    const s = streams.find((x) => x.platform === 'twitch' && x.id === ch);
    const lightweight = s && useNative(s);
    pointsEl.hidden = false;
    pointsEl.textContent = '◆ ' + fmtPoints(p.balance);
    pointsEl.classList.toggle('warn', !!lightweight);
    pointsEl.title = `${p.balance.toLocaleString()} channel points in #${ch}` +
      (p.claimed ? `\nBonuses claimed automatically this session: +${p.claimed.toLocaleString()}` : '') +
      (lightweight ? `\nThe lightweight player doesn't earn points. Use "${PLAT_NAMES.twitch}'s player" from the stream's ⋯ menu to earn them.` : '');
  }
  pointsEl.addEventListener('click', () => {
    const ch = currentTwitchChannel();
    const s = streams.find((x) => x.platform === 'twitch' && x.id === ch);
    if (s && useNative(s)) setStreamPlayer(keyOf(s), 'embed'), toast(`${s.label || s.id} now uses Twitch's player and earns points.`);
  });
  // The claimer runs in the background (main process); this just shows it.
  function absorbPoints(all) {
    for (const [login, p] of Object.entries(all || {})) points.set(login, p);
    paintPoints();
  }
  async function refreshPoints() {
    if (!chat.signedIn) { pointsEl.hidden = true; return; }
    absorbPoints(await prism.points.all().catch(() => ({})));
  }
  prism.points.onUpdate(absorbPoints);
  prism.points.onClaimed((c) => {
    const p = points.get(c.login) || {};
    points.set(c.login, { ...p, balance: c.balance ?? p.balance, claimed: c.total });
    paintPoints();
    if (currentTwitchChannel() === c.login) {
      pointsEl.classList.add('flash');
      pointsEl.dataset.gain = '+' + c.gained;
      setTimeout(() => pointsEl.classList.remove('flash'), 2500);
    }
  });

  // =========================================================================
  // NoPixel tab: every NoPixel streamer. Live ones are found across Twitch's
  // whole GTA V directory by "NoPixel" in their title or tags; offline ones
  // come from Prism's roster of everyone it has seen live on NoPixel.
  // =========================================================================
  const RP = (() => {
    let live = [], offline = [], fetchedAt = 0, timer = null, loading = false, error = '';
    let scan = { scanned: 0, partial: false, sources: null }, scanning = 0; // last full search, and progress of the current one
    let locStatus = null; // area reading progress
    let view = 'streamers';
    npLiveList = () => live;
    npLocOf = (l) => locations.get(l);
    const locations = new Map(); // login -> { area, region, at, stale }
    // Where each streamer has been in the last hour (for the map's trails),
    // kept across restarts.
    const TRAIL_MS = 60 * 60 * 1000;
    const trails = new Map(); // login -> [{ area, street, at }]
    try { for (const [l, pts] of Object.entries(JSON.parse(localStorage.getItem('prism-np-trails') || '{}'))) trails.set(l, pts); } catch {}
    let trailSave = null;
    function noteTrail(login, loc) {
      if (!loc?.area || loc.stale) return;
      const now = Date.now();
      const pts = (trails.get(login) || []).filter((p) => now - p.at < TRAIL_MS);
      const last = pts[pts.length - 1];
      if (last && last.area === loc.area && (last.street || null) === (loc.street || null)) last.at = loc.at || now;
      else pts.push({ area: loc.area, street: loc.street || null, at: loc.at || now });
      trails.set(login, pts.slice(-40));
      clearTimeout(trailSave);
      trailSave = setTimeout(() => {
        const keep = {};
        for (const [l, ps] of trails) { const f = ps.filter((p) => Date.now() - p.at < TRAIL_MS); if (f.length) keep[l] = f; else trails.delete(l); }
        try { localStorage.setItem('prism-np-trails', JSON.stringify(keep)); } catch {}
      }, 5000);
    }
    const trailOf = (login) => (trails.get(login) || []).filter((p) => Date.now() - p.at < TRAIL_MS);

    // "Together" alerts: people you follow, live on NoPixel, in the same area.
    const Together = (() => {
      const alerted = new Map(); // "a,b,c" -> time
      let timer = null, primed = false;
      function followedLive() {
        const fol = new Set((followingCache || []).map((x) => x.login));
        return live.filter((x) => fol.has(x.login));
      }
      function run() {
        if (!S.npTogetherAlerts || !S.liveAlerts) return;
        const now = Date.now();
        const byArea = new Map();
        for (const x of followedLive()) {
          const l = locations.get(x.login);
          if (!l?.area || l.stale || now - (l.at || 0) > 6 * 60 * 1000) continue;
          if (!byArea.has(l.area)) byArea.set(l.area, []);
          byArea.get(l.area).push(x);
        }
        for (const [area, people] of byArea) {
          if (people.length < 2) continue;
          people.sort((a, b) => b.viewers - a.viewers);
          const key = people.map((p) => p.login).sort().join(',');
          // Someone new joining the group counts as news; the same group
          // moving around together doesn't, for 45 minutes.
          if (now - (alerted.get(key) || 0) < 45 * 60 * 1000) continue;
          alerted.set(key, now);
          if (!primed) continue; // groups already together when Prism opened: no alert
          const names = people.map((p) => p.char ? `${p.name} (${p.char})` : p.name);
          const list = names.length > 3 ? names.slice(0, 3).join(', ') + ` and ${names.length - 3} more` : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
          prism.nopixelTogetherAlert({ title: `Together in ${area}`, body: `${list} are in ${area} right now. Click to see them on the map.`, avatar: people[0].avatar, area, logins: people.map((p) => p.login) });
          toast(`${people.length} people you follow are together in ${area}.`, { label: 'Show', run: () => showArea(area) });
        }
        primed = true;
      }
      return { check() { clearTimeout(timer); timer = setTimeout(run, 3000); }, followedLive };
    })();
    function showArea(area) {
      showView('rp');
      view = 'map';
      mapSel = area;
      render();
      const pos = window.NPMap.place(area);
      if (pos) setTimeout(() => window.NPMap.view()?.flyTo(pos[0], pos[1], null, 0.45), 120);
    }
    prism.onNopixelShowArea((d) => showArea(d.area));
    const NP = /no\s*pixel|\bnp\s*(?:v|5\.0|4\.0|wl|public)\b|\[np\]|\|\s*np\b/i;
    const REGION_ORDER = ['Los Santos', 'Vinewood Hills & west coast', 'Blaine County', 'Paleto & north', 'At sea'];

    // "Swan DeLeur | NoPixel V | !socials" -> "Swan DeLeur"
    function character(title, login) {
      const parts = String(title || '').split(/\s[|•·—–-]\s|\s*\|\s*/).map((p) => p.replace(/[\[\]()]/g, '').trim()).filter(Boolean);
      for (const p of parts) {
        if (NP.test(p)) continue;
        if (/[!@#]|https?:|\b(day|ep|episode|sub|giveaway|drops|rp|gta|nopixel|stream|live)\b/i.test(p)) continue;
        if (p.length > 28 || p.split(/\s+/).length > 4 || !/^[\p{Lu}]/u.test(p)) continue;
        if (p.toLowerCase().replace(/\s+/g, '') === login) continue;
        // Crew tags and server names, not characters: "SBS", "CARBON", "ResonantRP", "GTARP Week".
        if (/^[A-Z0-9]{2,6}$/.test(p) || /rp\b|\bweek\b|\bpov\b|\bwl\b|server|\d\.\d/i.test(p)) continue;
        return p;
      }
      return '';
    }
    const ago = (t) => {
      if (!t) return 'not seen live yet';
      const m = Math.floor((Date.now() - t) / 60000);
      if (m < 60) return `${Math.max(1, m)}m ago`;
      const hrs = Math.floor(m / 60);
      if (hrs < 24) return `${hrs}h ago`;
      const d = Math.floor(hrs / 24);
      return d === 1 ? 'yesterday' : `${d} days ago`;
    };
    const matches = (x, q) => !q || x.login.includes(q) || (x.name || '').toLowerCase().includes(q) ||
      (x.title || x.lastTitle || '').toLowerCase().includes(q) || (x.char || '').toLowerCase().includes(q) ||
      (locations.get(x.login)?.area || '').toLowerCase().includes(q);
    const groups = () => S.npGroups || [];
    const saveGroups = (g) => { S.npGroups = g; save({ npGroups: g }); };
    const liveSet = () => new Set(live.map((x) => x.login));
    const inMultiview = () => new Set(streams.filter((x) => x.platform === 'twitch').map((x) => x.id));
    function watchAll(logins, label) {
      const on = live.filter((x) => logins.includes(x.login));
      if (!on.length) return toast('Nobody there is live right now.');
      for (const x of on) addStream({ platform: 'twitch', id: x.login, label: x.name });
      toast(`Added ${on.length} stream${on.length > 1 ? 's' : ''}${label ? ' from ' + label : ''} to multi-view.`);
      showView('multiview');
    }

    // ---- Card menu: groups, remove ------------------------------------------
    const menu = $('#rp-menu');
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
    function openMenu(e, x) {
      e.stopPropagation();
      menu.textContent = '';
      const item = (label, sub, fn) => menu.append(h('button', { class: 'tm-item', onclick: (ev) => { ev.stopPropagation(); fn(); } },
        h('span', { text: label }), sub ? h('small', { text: sub }) : null));
      menu.append(h('div', { class: 'tm-head', text: x.name }));
      for (const g of groups()) {
        const has = g.members.includes(x.login);
        item((has ? '✓ ' : '+ ') + g.name, has ? 'In this group (click to take out)' : 'Add to this group', () => {
          saveGroups(groups().map((y) => y.id !== g.id ? y : { ...y, members: has ? y.members.filter((l) => l !== x.login) : [...y.members, x.login] }));
          menu.hidden = true; render();
        });
      }
      const nameInput = h('input', { class: 'tm-input', placeholder: 'New group name, then Enter', maxlength: 30 });
      nameInput.addEventListener('click', (ev) => ev.stopPropagation());
      nameInput.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' || !nameInput.value.trim()) return;
        saveGroups([...groups(), { id: 'g' + Date.now(), name: nameInput.value.trim(), members: [x.login] }]);
        menu.hidden = true; render();
      });
      menu.append(nameInput);
      item('Open on Twitch', '', () => { menu.hidden = true; prism.openExternal(`https://www.twitch.tv/${x.login}`); });
      item('Not on NoPixel', 'Take them off this list', async () => {
        menu.hidden = true;
        await prism.nopixelRemove(x.login);
        live = live.filter((y) => y.login !== x.login); offline = offline.filter((y) => y.login !== x.login);
        render(); toast(`Took ${x.name} off the NoPixel list.`);
      });
      const r = e.target.getBoundingClientRect();
      menu.hidden = false;
      menu.style.left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 8) + 'px';
      menu.style.top = Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8) + 'px';
    }

    const areaChip = (login) => {
      const l = locations.get(login);
      if (!l?.area) return null;
      return h('span', { class: 'rp-area' + (l.stale ? ' stale' : ''), title: `Read from their stream ${ago(l.at)}`, text: '📍 ' + l.area });
    };

    // ---- Scenes: 2+ NoPixel streamers in the same area right now ---------------
    function scenes() {
      const byArea = new Map();
      for (const x of live) {
        const l = locations.get(x.login);
        if (!l?.area || l.stale || Date.now() - (l.at || 0) > 12 * 60 * 1000) continue;
        if (!byArea.has(l.area)) byArea.set(l.area, { area: l.area, region: l.region, people: [] });
        byArea.get(l.area).people.push(x);
      }
      return [...byArea.values()].filter((a) => a.people.length >= 2)
        .sort((a, b) => b.people.length - a.people.length || b.people.reduce((n, x) => n + x.viewers, 0) - a.people.reduce((n, x) => n + x.viewers, 0));
    }
    function renderScenes(body) {
      const list = scenes();
      if (!list.length) return;
      body.append(h('h2', { class: 'rp-section', text: `Scenes now · ${list.length}` }));
      const row = h('div', { class: 'rp-scenes' });
      for (const sc of list.slice(0, 12)) {
        const people = sc.people.sort((a, b) => b.viewers - a.viewers);
        row.append(h('div', { class: 'rp-scene' },
          h('div', { class: 'rp-g-top' }, h('b', { text: '📍 ' + sc.area }), h('span', { class: 'muted small', text: `${people.length} streamers` })),
          h('div', { class: 'rp-g-av' }, ...people.slice(0, 8).map((x) => x.avatar ? h('img', { src: x.avatar, title: x.name, alt: '' }) : h('span', { title: x.name }))),
          h('div', { class: 'rp-sc-names', text: people.map((x) => x.name).join(', ') }),
          h('div', { class: 'rp-g-act' }, h('button', { class: 'btn btn-accent', text: 'Watch scene', onclick: () => watchAll(people.map((x) => x.login), sc.area) }))));
      }
      body.append(row);
    }

    // ---- Groups --------------------------------------------------------------
    function renderGroups(body, q) {
      const gs = groups();
      if (!gs.length) return;
      const ls = liveSet();
      body.append(h('h2', { class: 'rp-section', text: `Groups · ${gs.length}` }));
      const row = h('div', { class: 'rp-groups' });
      for (const g of gs) {
        if (q && !g.name.toLowerCase().includes(q) && !g.members.some((m) => m.includes(q))) continue;
        const online = g.members.filter((m) => ls.has(m));
        const avatars = h('div', { class: 'rp-g-av' });
        for (const m of online.slice(0, 8)) {
          const x = live.find((y) => y.login === m);
          avatars.append(x?.avatar ? h('img', { src: x.avatar, title: x.name, alt: '' }) : h('span', { title: m }));
        }
        if (online.length > 8) avatars.append(h('em', { text: '+' + (online.length - 8) }));
        row.append(h('div', { class: 'rp-group' + (online.length ? '' : ' off') },
          h('div', { class: 'rp-g-top' }, h('b', { text: g.name }), h('span', { class: 'muted small', text: `${online.length} of ${g.members.length} online` }),
            h('button', { class: 'icon-btn', title: 'Delete group', text: '✕', onclick: () => { saveGroups(gs.filter((y) => y.id !== g.id)); render(); } })),
          avatars,
          h('div', { class: 'rp-g-act' },
            h('button', { class: 'btn btn-accent', text: 'Watch all', disabled: !online.length, onclick: () => watchAll(online, g.name) }))));
      }
      body.append(row);
    }

    // ---- Live cards ----------------------------------------------------------
    function liveCard(x, followed, added, bust) {
      const card = h('div', { class: 'rp-card' + (added ? ' added' : ''), title: x.title, 'data-login': x.login },
        h('div', { class: 'rp-thumb' },
          h('img', { src: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${x.login}-440x248.jpg?t=${bust}`, alt: '', loading: 'lazy' }),
          h('span', { class: 'rp-live', text: fmtViewers(x.viewers) }),
          x.startedAt ? h('span', { class: 'rp-up', text: fmtUptime(x.startedAt) }) : null,
          h('span', { class: 'rp-add', text: added ? '✓ In multi-view' : '+ Multi-view' })),
        h('div', { class: 'rp-meta' },
          x.avatar ? h('img', { class: 'rp-av', src: x.avatar, alt: '', loading: 'lazy' }) : h('span', { class: 'rp-av' }),
          h('div', { class: 'rp-text' },
            h('div', { class: 'rp-who' }, h('b', { text: x.name }), followed ? h('span', { class: 'rp-fol', text: 'Following' }) : null),
            x.char ? h('div', { class: 'rp-char', text: 'as ' + x.char }) : null,
            h('span', { class: 'rp-locslot' }, areaChip(x.login)),
            h('div', { class: 'rp-t', text: x.title })),
          h('button', { class: 'icon-btn rp-more', title: 'Groups and more', text: '⋯', onclick: (e) => openMenu(e, x) })));
      card.addEventListener('click', (e) => {
        if (e.target.closest('.rp-more')) return;
        if (added) { setChat('twitch:' + x.login); showView('multiview'); return; }
        addStream({ platform: 'twitch', id: x.login, label: x.name });
        toast(`Added ${x.name} to multi-view.`);
        render();
      });
      return card;
    }

    function sorted(L) {
      const sort = $('#rp-sort').value;
      const t = (x) => (x.startedAt ? new Date(x.startedAt).getTime() : 0);
      return L.sort(sort === 'newest' ? (a, b) => t(b) - t(a) : sort === 'longest' ? (a, b) => t(a) - t(b)
        : sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.viewers - a.viewers);
    }

    function render() {
      const body = $('#rp-body');
      const keepScroll = $('#view-rp').scrollTop;
      body.textContent = '';
      $$('#rp-view button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
      paintUpdated();
      if (error && !live.length && !offline.length) {
        body.append(h('div', { class: 'rp-empty' }, "Couldn't load live streams from Twitch.", h('div', { class: 'err-detail', text: 'Twitch said: ' + error })));
        return;
      }
      if (!fetchedAt) { body.append(h('div', { class: 'rp-empty', id: 'rp-first', text: firstText() })); return; }

      const q = $('#rp-search').value.trim().toLowerCase();
      const onlyFollowing = $('#rp-following').checked;
      const followed = new Set(followingCache.map((c) => c.login.toLowerCase()));
      const added = inMultiview();
      const located = live.filter((x) => locations.get(x.login)?.area).length;
      $('#rp-stats').textContent = `${live.length} live · ${fmtViewers(live.reduce((a, x) => a + x.viewers, 0))} watching` +
        (offline.length ? ` · ${offline.length} offline` : '') + (located ? ` · ${located} located` : '');
      const src = scan.sources;
      $('#rp-stats').title = scan.scanned ? `Checked all ${scan.scanned.toLocaleString()} live GTA V streams on Twitch.` +
        (src ? `\n${src.title} say NoPixel in their title, ${src.tag} in their tags, and ${src.known} are streamers seen on NoPixel before (or that you follow or added).` : '') +
        (src?.otherServer ? `\n${src.otherServer} usual NoPixel streamers are left out because their title names another server.` : '') : '';
      if (scan.partial) body.append(h('div', { class: 'rp-warn' }, "Twitch only showed Prism part of the GTA V directory this time, so some streamers may be missing. ",
        h('button', { class: 'linkish', text: 'Try again', onclick: () => load(true) })));
      const L = sorted(live.map((x) => ({ ...x, char: character(x.title, x.login) })).filter((x) => matches(x, q) && (!onlyFollowing || followed.has(x.login))));
      const bust = Math.floor(Date.now() / 120000);

      if (view !== 'map') closeMapCard();
      if (view === 'areas') {
        renderAreas(body, L, added);
      } else if (view === 'map') {
        renderMap(body, L, added);
      } else {
        if (!q) renderScenes(body);
        renderGroups(body, q);
        body.append(h('h2', { class: 'rp-section', text: `Live now · ${L.length}` }));
        const grid = h('div', { class: 'rp-grid' });
        if (!L.length) grid.append(h('div', { class: 'rp-empty', text: live.length ? 'No live streams match your filters.' : 'Nobody is live on NoPixel right now.' }));
        for (const x of L) grid.append(liveCard(x, followed.has(x.login), added.has(x.login), bust));
        body.append(grid);

        if ($('#rp-offline').checked) {
          const O = offline.map((x) => ({ ...x, char: character(x.lastTitle, x.login) }))
            .filter((x) => matches(x, q) && (!onlyFollowing || followed.has(x.login)))
            .sort($('#rp-sort').value === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.lastSeen - a.lastSeen);
          body.append(h('h2', { class: 'rp-section', text: `Offline · ${O.length}` }));
          const list = h('div', { class: 'rp-offline' });
          if (!O.length) list.append(h('div', { class: 'rp-empty small', text: offline.length ? 'No offline streamers match your filters.'
            : 'Streamers show up here after Prism has seen them live on NoPixel. The list grows each time this tab updates.' }));
          for (const x of O) {
            list.append(h('div', { class: 'rp-off', title: x.lastTitle || '', onclick: () => prism.openExternal(`https://www.twitch.tv/${x.login}`) },
              x.avatar ? h('img', { class: 'rp-av', src: x.avatar, alt: '', loading: 'lazy' }) : h('span', { class: 'rp-av' }),
              h('div', { class: 'rp-text' },
                h('div', { class: 'rp-who' }, h('b', { text: x.name }), followed.has(x.login) ? h('span', { class: 'rp-fol', text: 'Following' }) : null),
                x.char ? h('div', { class: 'rp-char', text: x.char }) : null,
                h('div', { class: 'rp-t', text: 'Last live ' + ago(x.lastSeen) })),
              h('button', { class: 'icon-btn rp-more', title: 'Groups and more', text: '⋯', onclick: (e) => { e.stopPropagation(); openMenu(e, x); } })));
          }
          body.append(list);
        }
      }
      $('#view-rp').scrollTop = keepScroll;
    }

    // ---- Live map: a dot for each area with streamers in it ------------------
    let mapSel = null;
    // ---- Groups: police, EMS, legal, mechanics, crews (from titles) ------------
    const ROLE_RULES = [
      ['police', 'Police', '#3b82f6', /\b(pd|lspd|bcso|sast|sasp|sheriff|deputy|trooper|officer|cop|cadet|sergeant|sgt|lieutenant|lt\.?|captain|chief|ranger|detective|police|corrections|doc)\b/i],
      ['ems', 'EMS & doctors', '#ef4444', /\b(ems|paramedic|doctor|dr\.|nurse|medic|surgeon|pillbox|hospital|fire ?fighter|lsfd)\b/i],
      ['legal', 'Lawyers & city', '#a78bfa', /\b(lawyer|attorney|judge|doj|da|prosecutor|mayor|council|city hall|public defender)\b/i],
      ['mech', 'Mechanics & tow', '#f59e0b', /\b(mechanic|mech|tow|tuner|bennys|benny's|hayes)\b/i],
      ['biz', 'Business & jobs', '#14b8a6', /\b(business|owner|ceo|taxi|uber|news|reporter|weazel|burger|uwu|cafe|restaurant|realtor|real estate|dealer(ship)?|bank(er)?|delivery|trucker|fisher(man)?|miner|hunter)\b/i]
    ];
    // Words that mark a title part as stream info rather than a crew name.
    const STOP = new Set(['nopixel', 'pixel', 'np', 'npv', 'wl', 'whitelist', 'public', 'green', 'purple', 'discord', 'multi', 'multistream', 'socials', 'social',
      'sub', 'subs', 'subathon', 'goal', 'drops', 'giveaway', 'day', 'days', 'part', 'ep', 'episode', 'stream', 'streams', 'live', 'v', 'rp', 'gta', 'gtarp', 'roleplay',
      'pov', 'english', 'español', 'espanol', 'new', 'first', 'last', 'hours', 'hrs', 'ad', 'sponsored', 'merch', 'code', 'prime', 'youtube', 'tiktok', 'twitter', 'insta',
      'later', 'today', 'tonight', 'chill', 'vibes', 'music', 'server', 'city', 'grind', 'grinding', 'cops', 'crime', 'criminal', 'funny', 'variety', 'minecraft']);
    const CREW_COLORS = ['#22c55e', '#e879f9', '#f97316', '#06b6d4', '#facc15', '#fb7185', '#84cc16', '#c084fc', '#2dd4bf', '#fda4af'];
    const GENERIC = /^(nopixel|no pixel|npv|np|nopixel ?v|nopixel ?5(\.0)?|nopixel ?wl|wl|gta|gta ?v|gta ?rp|gtarp|rp|pov|live|english|day \d+|subathon.*|.*!\w+.*|\d+|ad|sponsored|music|new|chill|chilling|stream|streaming|grinding|grind|vibes)$/i;
    // Crews: a name in two or more streamers' titles ("THE COLLECTIVE", "Kings of Paleto").
    function findCrews(list) {
      const count = new Map();
      for (const x of list) {
        const seen = new Set();
        for (let part of String(x.title || '').split(/[|•·\-–—\/\\[\](){}:+,~]+/)) {
          part = part.replace(/[^\p{L}\p{N}' &]/gu, ' ').replace(/\s+/g, ' ').trim();
          if (part.length < 3 || part.length > 28 || part.split(' ').length > 4 || GENERIC.test(part)) continue;
          if (part.toLowerCase().split(' ').some((w) => STOP.has(w)) || !/\p{L}{3}/u.test(part)) continue;
          if (x.char && part.toLowerCase() === x.char.toLowerCase()) continue;
          if (part.toLowerCase() === x.login || part.toLowerCase() === String(x.name).toLowerCase()) continue;
          if (ROLE_RULES.some((r) => r[3].test(part) && part.split(' ').length <= 2)) continue;
          const k = part.toLowerCase();
          if (seen.has(k)) continue;
          seen.add(k);
          const c = count.get(k) || { label: part, n: 0, logins: [] };
          c.n++; c.logins.push(x.login);
          count.set(k, c);
        }
      }
      return [...count.values()].filter((c) => c.n >= 2).sort((a, b) => b.n - a.n).slice(0, CREW_COLORS.length)
        .map((c, i) => ({ key: 'crew:' + c.label.toLowerCase(), label: c.label, color: CREW_COLORS[i], logins: new Set(c.logins) }));
    }
    function groupOf(x, crews) {
      for (const g of groups()) if (g.members.includes(x.login)) return { key: 'mine:' + g.id, label: g.name, color: '#ffffff' };
      for (const c of crews) if (c.logins.has(x.login)) return c;
      const text = x.title + ' ' + (x.char || '');
      for (const [key, label, color, rx] of ROLE_RULES) if (rx.test(text)) return { key, label, color };
      return { key: 'civ', label: 'Everyone else', color: '#9ca3af' };
    }
    let mapGroupFilter = null; // only show one group
    let mapPopup = null;       // { login, player }

    // ---- Live map: pictures for streamers, a live list beside it -------------
    function renderMap(body, L, added) {
      const crews = findCrews(live);
      const tagged = L.map((x) => { const g = groupOf(x, crews); return { ...x, group: g, color: g.color }; });
      const byGroup = new Map();
      for (const x of tagged) { const k = x.group.key; if (!byGroup.has(k)) byGroup.set(k, { ...x.group, n: 0 }); byGroup.get(k).n++; }
      const shownList = tagged.filter((x) => !mapGroupFilter || x.group.key === mapGroupFilter);

      const byArea = new Map();
      const spots = new Map(); // area + street -> people (one marker each)
      const hidden = [];
      for (const x of shownList) {
        const l = locations.get(x.login);
        if (!l?.area) { hidden.push(x); continue; }
        if (!byArea.has(l.area)) byArea.set(l.area, { area: l.area, region: l.region, people: [] });
        byArea.get(l.area).people.push(x);
        const k = l.area + '|' + (l.street || '');
        if (!spots.has(k)) spots.set(k, { area: l.area, street: l.street || null, people: [] });
        spots.get(k).people.push(x);
      }
      if (mapSel && !byArea.has(mapSel)) mapSel = null;

      // Group legend: click one to show only that group.
      const legend = h('div', { class: 'npm-legend' });
      const chip = (k, label, color, n) => legend.append(h('button', { class: 'npm-chip' + (mapGroupFilter === k ? ' on' : ''), title: mapGroupFilter === k ? 'Show everyone' : 'Show only ' + label,
        onclick: () => { mapGroupFilter = mapGroupFilter === k ? null : k; render(); } }, h('i', { style: `background:${color}` }), label, h('b', { text: String(n) })));
      for (const g of [...byGroup.values()].sort((a, b) => (a.key === 'civ') - (b.key === 'civ') || b.n - a.n)) chip(g.key, g.label, g.color, g.n);

      const host = h('div', { class: 'npm-host' });
      const side = h('div', { class: 'npm-side' });
      const wrap = h('div', { class: 'npm' }, host, side);
      body.append(h('div', { class: 'npm-top-row' }, legend, h('div', { class: 'rp-locstatus', id: 'rp-locstatus', text: locText() })), wrap);

      const listRows = new Map();
      const hoverRows = (logins, on) => { for (const l of logins) listRows.get(l)?.classList.toggle('hl', on); };
      const drawn = window.NPMap.draw(host, [...spots.values()], {
        selected: mapSel,
        onSelect: (a) => { mapSel = a; render(); },
        onPick: (spot, person, pos) => openMapCard(person, pos, spot),
        onHover: hoverRows
      });

      // The live list: everyone shown, those on the map first.
      const where = (x) => { const l = locations.get(x.login); return l?.area ? (l.street ? l.street + ', ' : '') + l.area : 'HUD hidden'; };
      const row = (x) => {
        const r = h('div', { class: 'npm-li' + (added.has(x.login) ? ' added' : '') + (mapPopup?.login === x.login ? ' on' : ''), title: x.title, 'data-login': x.login,
          onmouseenter: () => window.NPMap.view()?.highlight([x.login], true), onmouseleave: () => window.NPMap.view()?.highlight([x.login], false),
          onclick: () => {
            const v = window.NPMap.view(); const f = v?.find(x.login);
            if (f?.pos) { v.noSelectOnFly = true; v.flyTo(f.pos[0], f.pos[1], null, Math.max(v.s, 0.45)); setTimeout(() => { v.noSelectOnFly = false; openMapCard(x, f.pos); }, 470); }
            else openMapCard(x, null);
          } },
          h('div', { class: 'npm-li-th' }, h('img', { src: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${x.login}-160x90.jpg?t=${Math.floor(fetchedAt / 120000)}`, alt: '', loading: 'lazy' }),
            h('span', { class: 'npm-li-v', text: fmtViewers(x.viewers) })),
          h('div', { class: 'npm-li-tx' },
            h('div', { class: 'npm-li-n' }, h('i', { class: 'npm-li-dot', style: `background:${x.color}` }), h('b', { text: x.name }), x.char ? h('span', { text: x.char }) : null),
            h('div', { class: 'npm-li-w', text: where(x) })));
        listRows.set(x.login, r);
        return r;
      };
      const onMap = shownList.filter((x) => locations.get(x.login)?.area).filter((x) => !mapSel || locations.get(x.login).area === mapSel);
      const head = h('div', { class: 'npm-side-head' },
        mapSel ? h('b', { text: mapSel }) : h('b', { text: `${shownList.length} live${mapGroupFilter ? ' · ' + (byGroup.get(mapGroupFilter)?.label || '') : ''}` }),
        mapSel ? h('button', { class: 'linkish small', text: 'All areas', onclick: () => { mapSel = null; render(); } }) : h('span', { class: 'muted small', text: `${shownList.length - hidden.length} on the map` }));
      side.append(head);
      if (mapSel && onMap.length) side.append(h('button', { class: 'btn btn-accent npm-watch', text: onMap.length > 1 ? `Watch all ${onMap.length} here` : 'Watch', onclick: () => watchAll(onMap.map((p) => p.login), mapSel) }));
      const list = h('div', { class: 'npm-list' }, ...onMap.sort((a, b) => b.viewers - a.viewers).map(row));
      if (!mapSel && hidden.length) list.append(h('div', { class: 'npm-sub', text: `HUD hidden right now (${hidden.length})` }), ...hidden.sort((a, b) => b.viewers - a.viewers).map(row));
      if (!list.childElementCount) list.append(h('div', { class: 'muted small', text: 'Reading where everyone is…' }));
      side.append(list);
      // Grey ("everyone else") trails vanish on the map: give those a bright color of their own.
      const VIVID = ['#ff4d6d', '#ffb703', '#2ec4b6', '#8338ec', '#fb5607', '#3a86ff', '#06d6a0', '#ff006e'];
      const trailColor = (x) => (x.group?.key === 'civ' ? VIVID[[...x.login].reduce((a, c) => a + c.charCodeAt(0), 0) % VIVID.length] : x.color);
      const paintTrails = () => window.NPMap.view()?.setTrails(shownList.map((x) => ({ login: x.login, color: trailColor(x), pts: trailOf(x.login) })), !!S.npTrails);
      drawn.then(paintTrails);
      legend.append(h('button', { class: 'npm-chip npm-trails-btn' + (S.npTrails ? ' on' : ''), title: "Show where everyone has been in the last hour (hover anyone to see just theirs)",
        onclick: async (e) => { const b = e.currentTarget; await save({ npTrails: !S.npTrails }); b.classList.toggle('on', !!S.npTrails); paintTrails(); } }, '〰 Trails'));
      drawn.then((off) => { if (off.length && !mapSel) side.append(h('div', { class: 'muted small npm-off', text: 'Not on the map: ' + off.map((a) => `${a.area} (${a.people.length})`).join(', ') })); });
    }

    // ---- The watch card: a small live player pinned to the streamer's spot ------
    function closeMapCard() {
      if (!mapPopup) return;
      mapPopup.player?.destroy();
      mapPopup.el.remove();
      const v = window.NPMap.view();
      if (v) { v.popupLogin = null; v.setPopup(null); v.renderTrails(); }
      document.querySelectorAll('.npm-li.on').forEach((r) => r.classList.remove('on'));
      mapPopup = null;
    }
    function openMapCard(x, pos, spot) {
      if (mapPopup?.login === x.login) return;
      closeMapCard();
      const inMv = streams.some((y) => y.platform === 'twitch' && y.id === x.login);
      const status = h('div', { class: 'npm-card-st', text: 'Loading…' });
      const video = h('div', { class: 'npm-card-vid' }, status);
      const soundBtn = h('button', { class: 'btn', text: '🔇 Sound', title: 'Turn the sound on or off' });
      const others = spot && spot.people.length > 1 ? h('div', { class: 'npm-card-others' }, 'Also here: ',
        ...spot.people.filter((p) => p.login !== x.login).slice(0, 8).map((p) => h('button', { class: 'linkish', text: p.name, onclick: () => openMapCard(p, pos, spot) }))) : null;
      const l = locations.get(x.login);
      const el = h('div', { class: 'npm-card' },
        h('div', { class: 'npm-card-head' },
          x.avatar ? h('img', { src: x.avatar, alt: '' }) : null,
          h('div', { class: 'npm-card-who' }, h('b', { text: x.name }), h('span', { text: [x.char, fmtViewers(x.viewers) + ' watching'].filter(Boolean).join(' · ') })),
          h('button', { class: 'npm-card-x', title: 'Close', text: '✕', onclick: closeMapCard })),
        video,
        h('div', { class: 'npm-card-title', text: x.title }),
        l?.area ? h('div', { class: 'npm-card-where', text: '📍 ' + (l.street ? l.street + ', ' : '') + l.area + (x.group ? ' · ' + x.group.label : '') }) : null,
        others,
        h('div', { class: 'npm-card-actions' },
          h('button', { class: 'btn btn-accent', text: inMv ? '✓ In multi-view' : '+ Multi-view', disabled: inMv, onclick: (e) => { addStream({ platform: 'twitch', id: x.login, label: x.name }); e.target.textContent = '✓ In multi-view'; e.target.disabled = true; toast(`Added ${x.name} to multi-view.`); } }),
          soundBtn,
          h('button', { class: 'btn', text: 'Open on Twitch', onclick: () => prism.openExternal('https://www.twitch.tv/' + x.login) })));
      const player = window.NativeTwitchPlayer ? new NativeTwitchPlayer(x.login, {
        onStatus: (m) => { status.textContent = m; status.hidden = !m; },
        onFatal: (m) => { status.textContent = "Couldn't play: " + m; status.hidden = false; },
        rewindSeconds: 0
      }) : null;
      if (player) {
        player.video.className = 'npm-card-video';
        video.prepend(player.video);
        player.setQuality('360');
        player.setMuted(true);
        player.start();
        soundBtn.onclick = () => { const m = !player.video.muted; player.setMuted(m); if (!m) player.setVolume(0.6); soundBtn.textContent = m ? '🔇 Sound' : '🔊 Sound on'; };
      }
      mapPopup = { login: x.login, player, el };
      listRowsOn(x.login);
      const v = window.NPMap.view();
      if (v) { v.popupLogin = x.login; v.renderTrails(); }
      const tr = trailOf(x.login);
      if (tr.length > 1) {
        const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m + 'm ago'; };
        el.insertBefore(h('div', { class: 'npm-card-trail', title: 'Where they have been in the last hour' },
          '〰 ', ...tr.slice(-4).flatMap((p, i, arr) => [h('span', { text: p.area, title: (p.street ? p.street + ', ' : '') + p.area + ' · ' + ago(p.at) }), i < arr.length - 1 ? ' → ' : ''])),
          el.querySelector('.npm-card-actions'));
      }
      if (pos && v) v.setPopup(el, pos);
      else { el.classList.add('npm-card-free'); document.querySelector('.npm-host .npm-map')?.append(el); }
    }
    const listRowsOn = (login) => document.querySelectorAll('.npm-li').forEach((r) => r.classList.toggle('on', r.dataset.login === login));
    npCloseCard = closeMapCard;
    // close the card when leaving the map
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mapPopup) closeMapCard(); });

    // ---- Areas board: who's where, by part of the map -------------------------
    function renderAreas(body, L, added) {
      const byArea = new Map();
      const unknown = [];
      for (const x of L) {
        const l = locations.get(x.login);
        if (!l?.area) { unknown.push(x); continue; }
        const key = l.region + '|' + l.area;
        if (!byArea.has(key)) byArea.set(key, { region: l.region, area: l.area, people: [] });
        byArea.get(key).people.push(x);
      }
      body.append(h('p', { class: 'muted small rp-note', text: "Areas are read from each stream's HUD (the street name by the minimap) in its Twitch preview, which updates every few minutes. They're estimates, and streams with the HUD hidden (a phone, map or menu open) show as unknown." }));
      body.append(h('div', { class: 'rp-locstatus', id: 'rp-locstatus', text: locText() }));
      for (const region of REGION_ORDER) {
        const areas = [...byArea.values()].filter((a) => a.region === region).sort((a, b) => b.people.length - a.people.length);
        if (!areas.length) continue;
        body.append(h('h2', { class: 'rp-section', text: `${region} · ${areas.reduce((n, a) => n + a.people.length, 0)}` }));
        const grid = h('div', { class: 'rp-areas' });
        for (const a of areas) {
          const list = h('div', { class: 'rp-a-list' });
          for (const x of a.people.sort((p, q) => q.viewers - p.viewers)) {
            list.append(h('div', { class: 'rp-a-who' + (added.has(x.login) ? ' added' : ''), title: x.title, onclick: () => {
              if (!added.has(x.login)) { addStream({ platform: 'twitch', id: x.login, label: x.name }); toast(`Added ${x.name} to multi-view.`); render(); }
            } },
              x.avatar ? h('img', { src: x.avatar, alt: '' }) : h('span', { class: 'ph' }),
              h('span', { class: 'n', text: x.name }), x.char ? h('span', { class: 'c', text: x.char }) : null,
              h('span', { class: 'v', text: fmtViewers(x.viewers) })));
          }
          grid.append(h('div', { class: 'rp-a' },
            h('div', { class: 'rp-a-top' }, h('b', { text: a.area }), h('span', { class: 'muted small', text: `${a.people.length} here` }),
              h('button', { class: 'btn', text: 'Watch all', onclick: () => watchAll(a.people.map((p) => p.login), a.area) })),
            list));
        }
        body.append(grid);
      }
      if (unknown.length) {
        body.append(h('h2', { class: 'rp-section', text: `Location unknown · ${unknown.length}` }));
        body.append(h('div', { class: 'rp-unknown' }, ...unknown.map((x) => h('span', { title: x.title, text: x.name }))));
      }
      if (!byArea.size && !locStatus?.error) body.append(h('div', { class: 'rp-empty', text: 'Reading where everyone is… this takes a minute or two the first time.' }));
    }

    async function load(force) {
      if (loading) return;
      loading = true;
      render();
      scanning = 0;
      const r = await prism.nopixelStreams(force).catch((e) => ({ live: [], offline: [], error: String(e) }));
      loading = false;
      error = r.error || '';
      if (r.live?.length || r.offline?.length || !fetchedAt) {
        live = r.live || []; offline = r.offline || []; fetchedAt = r.at || Date.now();
        scan = { scanned: r.scanned || 0, partial: !!r.partial, sources: r.sources || null };
      }
      render();
      // Read everyone's area in the background, biggest streams first.
      const known = await prism.nopixelLocate([...live].sort((a, b) => b.viewers - a.viewers).map((x) => x.login)).catch(() => ({}));
      for (const [l, v] of Object.entries(known || {})) { locations.set(l, v); noteTrail(l, v); }
      locStatus = await prism.nopixelLocateStatus().catch(() => locStatus);
      render();
    }

    // ---- Progress text ---------------------------------------------------------
    const firstText = () => scanning ? `Finding everyone live on NoPixel… checked ${scanning.toLocaleString()} GTA V streams so far` : 'Finding everyone live on NoPixel…';
    function paintUpdated() {
      const el = $('#rp-updated');
      if (loading) el.textContent = (fetchedAt ? 'Updating' : 'Searching Twitch') + (scanning ? ` · ${scanning.toLocaleString()} streams checked` : '…');
      else el.textContent = fetchedAt ? 'Updated ' + new Date(fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
      const first = $('#rp-first');
      if (first) first.textContent = firstText();
    }
    prism.onNopixelProgress((p) => { if (!loading) return; scanning = p.scanned || 0; if (currentView === 'rp') paintUpdated(); });
    function locText() {
      const st = locStatus;
      if (!st) return '';
      if (st.error && !st.found) return "Couldn't read areas: " + st.error;
      if (st.running || st.left) return `Reading areas… ${st.done} of ${st.total} streams checked · ${st.found} found`;
      return st.total ? `Areas read ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · found ${st.found} of ${st.total} (the rest have their HUD hidden)` : '';
    }
    prism.onNopixelLocateStatus((st) => {
      locStatus = st;
      const el = $('#rp-locstatus');
      if (el) { el.textContent = locText(); el.classList.toggle('err', !!(st.error && !st.found)); }
    });

    let renderTimer = null;
    prism.onNopixelLocation((d) => {
      locations.set(d.login, d);
      noteTrail(d.login, d);
      Together.check();
      if (typeof paintAllTileInfo === 'function') paintAllTileInfo();
      if (currentView !== 'rp') return;
      // Streamers view: just update that card's area (rebuilding the whole
      // list for every area read made the tab stutter). Scenes catch up a bit later.
      if (view === 'streamers') {
        const slot = document.querySelector(`#rp-body .rp-card[data-login="${CSS.escape(d.login)}"] .rp-locslot`);
        if (slot) { slot.textContent = ''; const c = areaChip(d.login); if (c) slot.append(c); }
        clearTimeout(renderTimer);
        renderTimer = setTimeout(render, 6000);
        return;
      }
      clearTimeout(renderTimer);
      renderTimer = setTimeout(render, view === 'map' ? 1200 : 800);
    });

    // Keep reading areas in the background (for scene chips in multi-view),
    // when you're watching Twitch streams and it's turned on in Settings.
    async function background() {
      if (currentView === 'rp') return;
      const wantAll = S.npBackgroundAreas && streams.some((x) => x.platform === 'twitch');
      const wantFollowed = S.npTogetherAlerts && S.liveAlerts && (followingCache || []).length > 1;
      if (!wantAll && !wantFollowed) return;
      const r = await prism.nopixelStreams(false).catch(() => null);
      if (!r || r.error) return;
      live = r.live || live; offline = r.offline || offline; fetchedAt = r.at || fetchedAt;
      // Just the people you follow, unless scene chips need everyone.
      const who = wantAll ? live : Together.followedLive();
      if (who.length < (wantAll ? 1 : 2)) return;
      const known = await prism.nopixelLocate([...who].sort((a, b) => b.viewers - a.viewers).map((x) => x.login)).catch(() => ({}));
      for (const [l, v] of Object.entries(known || {})) { locations.set(l, v); noteTrail(l, v); }
      Together.check();
      if (typeof paintAllTileInfo === 'function') paintAllTileInfo();
    }
    setTimeout(background, 20000);
    setInterval(background, 4 * 60 * 1000);

    $('#rp-search').addEventListener('input', render);
    $('#rp-sort').addEventListener('change', () => { save({ rpSort: $('#rp-sort').value }); render(); });
    $('#rp-following').addEventListener('change', render);
    $('#rp-offline').addEventListener('change', render);
    $('#rp-refresh').addEventListener('click', () => load(true));
    $$('#rp-view button').forEach((b) => b.addEventListener('click', () => { view = b.dataset.v; render(); }));
    $('#rp-add-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      menu.textContent = '';
      const input = h('input', { class: 'tm-input', placeholder: 'Twitch name or link, then Enter' });
      input.addEventListener('click', (ev) => ev.stopPropagation());
      input.addEventListener('keydown', async (ev) => {
        if (ev.key !== 'Enter') return;
        const p = parseStream(input.value);
        if (!p || p.platform !== 'twitch') return toast('Enter a Twitch name or link.');
        await prism.nopixelAdd(p.id);
        menu.hidden = true;
        toast(`Added ${p.id} to the NoPixel list.`);
        load(true);
      });
      menu.append(h('div', { class: 'tm-head', text: 'Add someone who plays on NoPixel' }), input);
      const r = e.target.getBoundingClientRect();
      menu.hidden = false;
      menu.style.left = Math.min(r.left, window.innerWidth - 280) + 'px';
      menu.style.top = r.bottom + 4 + 'px';
      input.focus();
    });

    return {
      location: (login) => locations.get(login),
      sceneFor(login) { return scenes().find((sc) => sc.people.some((x) => x.login === login)) || null; },
      show() {
        $('#rp-sort').value = S.rpSort || 'viewers';
        if (Date.now() - fetchedAt > 60000) load(false); else render();
        clearInterval(timer);
        timer = setInterval(() => load(true), 120000); // refresh every 2 minutes while open
      },
      hide() { clearInterval(timer); timer = null; }
    };
  })();

  // =========================================================================
  // Resizable sidebar and chat
  // =========================================================================
  function applyPanelSizes() {
    const side = S.sidebarWidth || 56;
    document.body.style.setProperty('--sidebar', side + 'px');
    document.body.classList.toggle('side-wide', side >= 120);
    document.documentElement.style.setProperty('--chat-w', (S.chatWidth || 340) + 'px');
    renderSideLive();
    requestAnimationFrame(layout);
  }

  function makeResizer(el, { get, set, min, max, snap, dir }) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = get();
      // A shield keeps the drag going even when the pointer passes over a video page.
      const shield = h('div', { class: 'drag-shield' });
      document.body.append(shield);
      el.classList.add('dragging');
      const move = (ev) => {
        let w = startW + (ev.clientX - startX) * dir;
        w = Math.max(min, Math.min(max, w, Math.round(window.innerWidth * 0.6)));
        set(snap ? snap(w) : w, false);
      };
      const up = () => {
        shield.remove();
        el.classList.remove('dragging');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        set(get(), true);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    el.addEventListener('dblclick', () => set(null, true)); // double-click: back to default
  }

  makeResizer($('#side-resizer'), {
    get: () => S.sidebarWidth || 56,
    set: (w, done) => {
      S.sidebarWidth = w == null ? 56 : Math.round(w);
      applyPanelSizes();
      if (done) save({ sidebarWidth: S.sidebarWidth });
    },
    min: 56, max: 300, dir: 1,
    snap: (w) => (w < 110 ? 56 : w)   // in between snaps back to icons only
  });
  makeResizer($('#chat-resizer'), {
    get: () => S.chatWidth || 340,
    set: (w, done) => {
      S.chatWidth = w == null ? 340 : Math.round(w);
      applyPanelSizes();
      if (done) save({ chatWidth: S.chatWidth });
    },
    min: 240, max: 900, dir: -1
  });

  // Live channels you follow, in the sidebar (avatars when narrow, names when wide).
  // ---- Who you follow that's live, on Twitch and Kick ---------------------
  // Twitch follows come from your Twitch sign-in, Kick follows from the Kick
  // tab's. Someone live on both shows once, with both logos. People you
  // follow on one site are also checked on the other (same name).
  let kickLiveCache = [], kickSignedIn = null, kickAt = 0;
  const otherSite = new Map(); // 'kick:name' / 'twitch:name' -> { at, live }
  const LOGO = {
    twitch: '<svg viewBox="0 0 24 24"><path fill="#9146ff" d="M4 2 2.5 5.5V20h5v2.5h2.8L13 20h4l5-5V2H4zm16 12-3 3h-5l-2.7 2.7V17H5.5V4H20v10z"/><path fill="#9146ff" d="M16 7h2v5.5h-2zm-5 0h2v5.5h-2z"/></svg>',
    kick: '<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#53fc18"/><path fill="#0b0e0f" d="M5.5 4.5h4.2v4.3h1.9V6.6h2.1V4.5h4.8v5.2h-2.1v2.1h-2.1v.4h2.1v2.1h2.1v5.2h-4.8v-2.1h-2.1v-2.2H9.7v4.3H5.5z"/></svg>'
  };
  const logo = (pf, title, onclick) => {
    const el = h('span', { class: 'pf-logo pf-' + pf, title: title || (pf === 'kick' ? 'Live on Kick' : 'Live on Twitch'), onclick });
    el.innerHTML = LOGO[pf];
    return el;
  };
  const normName = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function liveMerged() {
    const map = new Map();
    const put = (pf, c) => {
      const k = normName(c.login);
      let e = map.get(k);
      if (!e) { e = { name: c.name, avatar: c.avatar, title: c.title, game: c.game, viewers: 0, twitch: null, kick: null }; map.set(k, e); }
      if (e[pf]) return;
      e[pf] = c;
      e.viewers += c.viewers || 0;
      if (!e.avatar) e.avatar = c.avatar;
    };
    for (const c of followingCache) put('twitch', c);
    if (S.showKick) {
      for (const c of kickLiveCache) put('kick', c);
      for (const [k, v] of otherSite) if (v.live) put(k.split(':')[0], v.live);
    }
    return [...map.values()].sort((a, b) => b.viewers - a.viewers);
  }
  async function refreshKickFollowing(force) {
    if (!S.showKick) { kickLiveCache = []; return; }
    if (!force && Date.now() - kickAt < 60000) return;
    kickAt = Date.now();
    const r = await prism.kickFollowing().catch(() => null);
    if (r) { kickSignedIn = r.signedIn; if (r.signedIn) kickLiveCache = r.live || []; else kickLiveCache = []; }
    await checkOtherSite();
    renderSideLive();
  }
  // Followed on one site, also live on the other?
  let otherCheck = null;
  function checkOtherSite() {
    if (!otherCheck) otherCheck = checkOtherSiteNow().finally(() => { otherCheck = null; });
    return otherCheck;
  }
  async function checkOtherSiteNow() {
    if (!S.showKick) return;
    const now = Date.now();
    const fresh = (k) => now - (otherSite.get(k)?.at || 0) < 5 * 60 * 1000;
    const kickNames = new Set(kickLiveCache.map((c) => normName(c.login)));
    const twitchNames = new Set(followingCache.map((c) => normName(c.login)));
    // Twitch check: one request for everyone.
    const needTwitch = kickLiveCache.filter((c) => !twitchNames.has(normName(c.login)) && /^[a-z0-9_]+$/.test(c.login.replace(/-/g, '_')) && !fresh('twitch:' + normName(c.login)));
    if (needTwitch.length) {
      const r = await prism.twitchLiveCheck(needTwitch.map((c) => c.login.replace(/-/g, '_'))).catch(() => ({}));
      for (const c of needTwitch) {
        const hit = r[c.login.replace(/-/g, '_')];
        otherSite.set('twitch:' + normName(c.login), { at: now, live: hit ? { ...hit, platform: 'twitch', id: hit.login } : null });
      }
    }
    // Kick check: one request per person, a few at a time, cached 5 minutes.
    const needKick = followingCache.filter((c) => !kickNames.has(normName(c.login)) && !fresh('kick:' + normName(c.login))).slice(0, 25);
    for (let i = 0; i < needKick.length; i += 5) {
      await Promise.all(needKick.slice(i, i + 5).map(async (c) => {
        const slug = c.login.toLowerCase().replace(/_/g, '-');
        const r = await prism.kick.playback(slug).catch(() => null);
        const live = r && !r.error && !r.offline ? { platform: 'kick', login: slug, id: slug, name: c.name, avatar: c.avatar, viewers: r.viewers || 0, title: r.title, game: r.game } : null;
        otherSite.set('kick:' + normName(c.login), { at: now, live });
      }));
    }
  }
  function openLive(e, pf) {
    const c = e[pf] || e.twitch || e.kick;
    const platform = e[pf] ? pf : e.twitch ? 'twitch' : 'kick';
    addStream({ platform, id: c.login.toLowerCase(), label: c.name });
    if (currentView !== 'multiview') showView('multiview');
  }
  const liveTip = (e) => `${e.name}${e.game ? ' · ' + e.game : ''}\n` +
    ['twitch', 'kick'].filter((pf) => e[pf]).map((pf) => `${pf === 'kick' ? 'Kick' : 'Twitch'}: ${fmtViewers(e[pf].viewers)} viewers`).join(' · ') +
    `\n${e.title || ''}`;
  function renderSideLive() {
    const box = $('#side-live');
    box.textContent = '';
    const list = liveMerged();
    if (!list.length) return;
    box.append(h('div', { class: 'head', text: 'Following · live' }));
    const inView = new Set(streams.map((s) => s.platform + ':' + s.id));
    for (const e of list) {
      const shown = (e.twitch && inView.has('twitch:' + e.twitch.login.toLowerCase())) || (e.kick && inView.has('kick:' + e.kick.login.toLowerCase()));
      const both = e.twitch && e.kick;
      box.append(h('div', {
        class: 'live-ch' + (shown ? ' in-view' : ''),
        title: liveTip(e) + (both ? '\n(click opens Twitch; pick a logo for Kick)' : ''),
        onclick: () => openLive(e, 'twitch')
      },
        e.avatar ? h('img', { src: e.avatar, alt: '' }) : h('div', { class: 'ph' }),
        h('span', { class: 'dot' }),
        h('span', { class: 'pf-badges' }, ...['twitch', 'kick'].filter((pf) => e[pf]).map((pf) => logo(pf, null, (ev) => { ev.stopPropagation(); openLive(e, pf); }))),
        h('div', { class: 'meta' }, h('b', { text: e.name }), h('span', { text: e.game || 'Live' })),
        h('span', { class: 'vc', text: fmtViewers(e.viewers) })));
    }
  }
  async function refreshFollowing() {
    try {
      const r = await prism.twitchFollowing();
      followingCache = r.live || [];
      absorbInfo(followingCache);
      paintAllTileInfo();
    } catch {}
    renderSideLive();
    refreshKickFollowing();
  }
  setTimeout(() => refreshKickFollowing(true), 4000);
  setInterval(refreshFollowing, 120000);

  // =========================================================================
  // Notifications bell (quick on/off)
  // =========================================================================
  const BELL_ON = '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';
  const BELL_OFF = '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8"/><path d="M10 20.5a2 2 0 0 0 4 0"/><path d="M4 4l16 16"/></svg>';
  function paintBell() {
    const b = $('#bell-btn');
    b.innerHTML = S.liveAlerts ? BELL_ON : BELL_OFF;
    b.classList.toggle('off', !S.liveAlerts);
    b.title = S.liveAlerts ? 'Go-live notifications are on (click to turn off)' : 'Go-live notifications are off (click to turn on)';
  }
  $('#bell-btn').addEventListener('click', async () => {
    await save({ liveAlerts: !S.liveAlerts });
    paintBell();
    if (currentView === 'settings') renderSettings();
    toast(S.liveAlerts ? 'Notifications on.' : 'Notifications off.');
  });

  // =========================================================================
  // Drag sidebar tabs to rearrange them
  // =========================================================================
  const navTabs = $('#nav-tabs');
  function applyNavOrder() {
    const order = S.navOrder || [];
    const btns = [...navTabs.children];
    btns.sort((a, b) => {
      const ia = order.indexOf(a.dataset.view), ib = order.indexOf(b.dataset.view);
      return (ia < 0 ? 99 + btns.indexOf(a) : ia) - (ib < 0 ? 99 + btns.indexOf(b) : ib);
    });
    for (const b of btns) navTabs.append(b);
  }
  let dragBtn = null;
  for (const b of navTabs.children) {
    b.draggable = true;
    b.addEventListener('dragstart', (e) => { dragBtn = b; b.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.dataset.view); });
    b.addEventListener('dragend', () => {
      b.classList.remove('dragging');
      dragBtn = null;
      save({ navOrder: [...navTabs.children].map((x) => x.dataset.view) });
    });
  }
  navTabs.addEventListener('dragover', (e) => {
    if (!dragBtn) return;
    e.preventDefault();
    const after = [...navTabs.children].filter((x) => x !== dragBtn && !x.hidden).find((x) => {
      const r = x.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    if (after) navTabs.insertBefore(dragBtn, after); else navTabs.append(dragBtn);
  });
  navTabs.addEventListener('drop', (e) => e.preventDefault());

  // =========================================================================
  // What's new (patch notes): opens once after each update
  // =========================================================================
  function renderNews() {
    const list = $('#news-list');
    list.textContent = '';
    const log = window.PRISM_CHANGELOG || [];
    log.forEach((v, i) => {
      const current = v.version === info.version;
      const entry = h(i < 2 ? 'div' : 'details', { class: 'news-ver' + (current ? ' current' : '') },
        h(i < 2 ? 'div' : 'summary', { class: 'news-title' },
          h('b', { text: 'Version ' + v.version }),
          current ? h('span', { class: 'news-tag', text: "You're on this" }) : null,
          h('span', { class: 'muted small', text: v.date })),
        h('ul', {}, ...v.items.map((t) => h('li', { text: t }))));
      list.append(entry);
    });
  }
  function openNews() {
    renderNews();
    $('#news').hidden = false;
    $('.news-dot').hidden = true;
    save({ lastSeenVersion: info.version });
  }
  $('#news-btn').addEventListener('click', openNews);
  $('#open-news').addEventListener('click', openNews);
  $('#open-clips').addEventListener('click', () => prism.openClipsFolder());
  $('#news-close').addEventListener('click', () => ($('#news').hidden = true));
  $('#news').addEventListener('click', (e) => { if (e.target.id === 'news') $('#news').hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#news').hidden = true; });

  // =========================================================================
  // Shortcuts & start-up
  // =========================================================================
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-goto]');
    if (a) { e.preventDefault(); showView(a.dataset.goto); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); showView('multiview'); $('#add-input').focus(); }
    if (e.key === 'Escape') livePanel.hidden = true;
  });

  async function loadEmotes() {
    globalEmotes = await PrismChat.globalEmotes();
    for (const p of panes.values()) if (p.roomId && !p.emotes) PrismChat.roomEmotes(p.roomId).then((m) => (p.emotes = m));
  }

  document.documentElement.style.setProperty('--chat-font', S.chatFontSize + 'px');
  document.body.classList.toggle('tw-chat', S.chatStyle !== 'prism');
  window.PRISM_LOW_LATENCY = S.lowLatency !== false;
  window.PRISM_KICK_ADS = S.kickAds !== false;
  $('.nav-btn.kick').hidden = !S.showKick;
  $$('#layout-seg button').forEach((b) => b.classList.toggle('on', b.dataset.layout === S.layout));
  applyChatVisible();
  for (const s of streams) if (s.platform === 'twitch' && !s.chatOff) joinChat(s.id);
  renderStage();
  showView(S.lastView && S.lastView !== 'settings' ? S.lastView : 'multiview');
  refreshChatAuth();
  if (S.thirdPartyEmotes) loadEmotes();
  paintSidebarIcons();
  applyNavOrder();
  // Just updated (or first launch)? Show what's new once.
  if (S.lastSeenVersion !== info.version && (window.PRISM_CHANGELOG || []).some((v) => v.version === info.version)) setTimeout(openNews, 800);
  paintBell();
  applyPanelSizes();
  // Let the streams start first; the rest can wait a moment.
  setTimeout(() => { refreshFollowing(); refreshStreamInfo(); }, 1500);
  prism.updater.state().then(showUpdater);
})();
