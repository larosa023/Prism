// Tiny JSON settings store kept in the user's AppData folder.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  // Look
  navOrder: [],             // sidebar tab order (data-view names)
  theme: 'midnight',        // midnight, oled, slate, forest, sunset, rose, light

  // RP tab
  rpSort: 'viewers',
  npAdded: [],              // streamers you added to the NoPixel list
  npRemoved: [],            // streamers you took off it
  npGroups: [],             // your groups: [{ id, name, members: [login] }]
  npBackgroundAreas: true,  // keep reading NoPixel areas in the background (scene chips in multi-view)

  // Platforms
  showKick: false,          // Kick is hidden until turned on in Settings

  // Ad blocking (uBlock Origin filter lists)
  adblockEnabled: true,
  twitchAdMethod: 'tas',    // 'tas' = TwitchAdSolutions script, 'builtin' = Prism's own, 'off'
  kickAds: true,            // drop the ads Kick stitches into its streams
  twitchAdScriptUrl: 'https://raw.githubusercontent.com/pixeltris/TwitchAdSolutions/master/vaft/vaft-ublock-origin.js',
  filterLists: {
    'ubo-filters': true,
    'ubo-badware': true,
    'ubo-privacy': true,
    'ubo-quick-fixes': true,
    'ubo-unbreak': true,
    easylist: true,
    easyprivacy: true,
    'peter-lowe': false
  },
  customFilters: '',        // user's own filter rules, one per line (uBO syntax)
  allowlist: [],            // sites where ad blocking is turned off

  // Site tweaks (built-in versions of popular extensions)
  twitchPreviews: 'video',  // hover previews in Twitch's sidebar: 'video' | 'image' | 'off'
  raidMode: 'follow',       // when a multi-view streamer raids: 'follow', 'ask' or 'ignore'
  youtubeAds: 'remove',     // 'remove' = strip ads from video data + skip leftovers, 'skip' = only fast-skip, 'off'
  youtubeCodec: 'auto',     // 'auto' = no AV1 unless the GPU decodes it, 'h264' = H.264 only, 'any'
  youtubeAmbient: false,    // YouTube's ambient-mode glow around the video
  av1Hardware: true,        // measured by the app: can this PC decode AV1 in hardware?
  youtubeRowCount: 5,       // videos per row on YouTube (0 = YouTube's default)

  // Alerts
  liveAlerts: true,         // Windows notification when someone you follow goes live
  liveAlertSound: true,
  autoAddChannels: [],      // logins that join multi-view on their own when they go live

  // Rewind & clips
  rewindSeconds: 60,        // video kept for rewinding each lightweight-player stream (0 = off)
  clipSeconds: 60,          // length of a saved clip

  // Performance
  twitchPlayer: 'native',   // 'native' = Prism's lightweight player, 'embed' = Twitch's own player
  kickPlayer: 'native',     // 'native' = lightweight player for Kick too, 'embed' = Kick's player
  youtubePlayer: 'native',  // 'native' = lightweight player for live YouTube streams, 'embed' = YouTube's player
  autoClaimPoints: true,    // claim Twitch channel-point bonuses automatically (when Twitch allows it)
  unloadInactiveTabs: true, // free RAM from browse tabs you're not looking at
  singleAudio: true,        // only one multi-view stream plays sound at a time
  backgroundAudio: 'mute',  // the others: 'mute' or 'duck' (quiet)
  duckLevel: 0.2,           // how quiet 'duck' is
  chatMaxLines: 250,
  chatFontSize: 13,
  chatStyle: 'twitch',      // 'twitch' (looks like Twitch's own chat) or 'prism'
  chatModIcons: true,       // delete / time out / ban buttons on chat lines (channels you moderate)
  npTrails: false,          // NoPixel map: show everyone's last hour
  npTogetherAlerts: true,   // NoPixel: tell me when people I follow are in the same area
  chatPauseOnHover: true,   // hold chat still while the mouse is over it
  chatMerged: false,        // multi-view: an "All" chat with every Twitch chat in one list, each line tagged by channel
  chatTimestamps: false,
  chatHideBots: true,       // Nightbot, StreamElements and other bots
  chatFirstTime: true,      // mark someone's first message in a chat
  chatHighlight: '',        // words to highlight (comma separated)
  chatHideWords: '',        // messages with these words are hidden
  chatHideUsers: '',        // people whose messages are hidden
  startWithWindows: false,  // open Prism when you sign in to Windows
  startMinimized: true,     // ...minimized to the taskbar, not over everything
  clipFolder: '',           // where clips are saved ('' = Videos → Prism Clips)
  lowLatency: true,         // play Twitch streams as close to live as twitch.tv does
  defaultQuality: 'source', // quality new streams open at: 'source' (highest) or 'auto' (fit the tile)
  animations: true,         // short animations (tiles rearranging, a stream joining, chat opening…)
  quietFit: true,           // streams you aren't listening to play the quality that fits their tile (looks the same, far less memory)
  autoFill: true,           // a tile whose streamer went offline switches to a live channel you follow
  autoFillDelay: 120,       // ...after this many seconds
  startMuted: true,         // streams start muted (pick one to hear)
  tiktokMuted: true,        // TikTok starts muted
  evenVolume: false,        // even out loud and quiet streams
  thirdPartyEmotes: true,   // 7TV + BTTV emotes in Twitch chat
  mentionSound: true,       // chime when someone @mentions you
  recentMessages: true,     // load the last messages when a chat opens (recent-messages.robotty.de)

  // Updates
  autoUpdate: true,

  // Saved multi-view
  streams: [],              // [{ platform, id, label }]
  presets: [],              // saved layouts: [{ name, streams, layout, focus }]
  layout: 'grid',           // 'grid' | 'focus'
  chatVisible: true,
  chatWidth: 340,           // px, drag the chat panel's edge
  sidebarWidth: 56,         // px, drag the sidebar's edge (wider shows names + live list)
  lastView: 'multiview',
  favicons: {},
  lastSeenVersion: '',      // last version whose What's new was shown
  miniBounds: null          // where the pop-out player was last              // each site's own icon, picked up from its tab
};

let file;
let data = null;

function load() {
  file = path.join(app.getPath('userData'), 'settings.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = { ...DEFAULTS, ...raw, filterLists: { ...DEFAULTS.filterLists, ...(raw.filterLists || {}) } };
    // 0.1.x had an on/off switch; carry "off" over.
    if (raw.twitchAdSkip === false && !raw.twitchAdMethod) data.twitchAdMethod = 'off';
    delete data.twitchAdSkip;
  } catch {
    data = structuredClone(DEFAULTS);
  }
  return data;
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
      fs.renameSync(file + '.tmp', file);
    } catch (e) {
      console.error('settings save failed', e);
    }
  }, 150);
}

function get() {
  return data || load();
}

function set(patch) {
  get();
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in DEFAULTS)) continue;
    data[k] = k === 'filterLists' ? { ...data.filterLists, ...v } : v;
  }
  save();
  return data;
}

module.exports = { get, set, load, DEFAULTS };
