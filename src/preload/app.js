const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('prism', {
  info: () => ipcRenderer.invoke('app:info'),
  setTheme: (name) => ipcRenderer.invoke('theme:set', name),
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch)
  },
  adblock: {
    lists: () => ipcRenderer.invoke('adblock:lists'),
    status: () => ipcRenderer.invoke('adblock:status'),
    update: () => ipcRenderer.invoke('adblock:update'),
    onStatus: on('adblock:status')
  },
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    install: () => ipcRenderer.invoke('updater:install'),
    state: () => ipcRenderer.invoke('updater:state'),
    onState: on('updater:state')
  },
  accounts: {
    status: () => ipcRenderer.invoke('accounts:status'),
    signOut: (platform) => ipcRenderer.invoke('accounts:signout', platform)
  },
  twitchChatAuth: () => ipcRenderer.invoke('twitch:chat-auth'),
  twitchAdScript: {
    status: () => ipcRenderer.invoke('twitch:adscript-status'),
    refresh: () => ipcRenderer.invoke('twitch:adscript-refresh'),
    onStatus: on('twitch:adscript-status')
  },
  twitchStream: {
    master: (login, opts) => ipcRenderer.invoke('twitch:stream-master', login, opts),
    playlist: (login, url, opts) => ipcRenderer.invoke('twitch:stream-playlist', login, url, opts),
    forget: (login) => ipcRenderer.send('twitch:stream-forget', login),
    clip: (login, seconds) => ipcRenderer.invoke('twitch:clip', login, seconds),
    showClip: (file) => ipcRenderer.invoke('clip:show', file),
    adLog: () => ipcRenderer.invoke('twitch:ad-log')
  },
  twitchSearch: (q) => ipcRenderer.invoke('twitch:search', q),
  twitchFollowing: () => ipcRenderer.invoke('twitch:following'),
  kickFollowing: () => ipcRenderer.invoke('kick:following'),
  twitchLiveCheck: (logins) => ipcRenderer.invoke('twitch:live-check', logins),
  onFollowingUpdate: on('twitch:following-update'),
  twitchStreamInfo: (logins) => ipcRenderer.invoke('twitch:stream-info', logins),
  twitchUserIds: (logins) => ipcRenderer.invoke('twitch:user-ids', logins),
  twitchVideos: (login) => ipcRenderer.invoke('twitch:videos', login),
  twitchVodMaster: (id) => ipcRenderer.invoke('twitch:vod-master', id),
  twitchClipUrl: (slug) => ipcRenderer.invoke('twitch:clip-url', slug),
  twitchChatExtras: (login) => ipcRenderer.invoke('twitch:chat-extras', login),
  twitchChatAssets: (login) => ipcRenderer.invoke('twitch:chat-assets', login),
  twitchInteract: (login) => ipcRenderer.invoke('twitch:interact-state', login),
  twitchPredict: (arg) => ipcRenderer.invoke('twitch:predict', arg),
  twitchPollVote: (arg) => ipcRenderer.invoke('twitch:poll-vote', arg),
  twitchMod: (arg) => ipcRenderer.invoke('twitch:mod', arg),
  twitchCategoryStreams: (game, force) => ipcRenderer.invoke('twitch:category-streams', game, force),
  nopixelStreams: (force) => ipcRenderer.invoke('nopixel:streams', force),
  nopixelRemove: (login) => ipcRenderer.invoke('nopixel:remove', login),
  nopixelAdd: (login) => ipcRenderer.invoke('nopixel:add', login),
  nopixelLocate: (logins) => ipcRenderer.invoke('nopixel:locate', logins),
  onNopixelLocation: on('nopixel:location'),
  onNopixelProgress: on('nopixel:progress'),
  onNopixelLocateStatus: on('nopixel:locate-status'),
  nopixelLocateStatus: () => ipcRenderer.invoke('nopixel:locate-status'),
  nopixelTogetherAlert: (a) => ipcRenderer.invoke('nopixel:together-alert', a),
  onNopixelShowArea: on('nopixel:show-area'),
  onAddStream: on('stream:add'),
  kick: { playback: (slug) => ipcRenderer.invoke('kick:playback', slug) },
  points: {
    all: () => ipcRenderer.invoke('twitch:points-all'),
    check: () => ipcRenderer.invoke('twitch:points-check'),
    onUpdate: on('twitch:points-update'),
    onClaimed: on('twitch:points-claimed')
  },
  mini: {
    open: (stream) => ipcRenderer.invoke('mini:open', stream),
    close: () => ipcRenderer.invoke('mini:close'),
    backToMultiview: (key) => ipcRenderer.invoke('mini:return', key),
    onClosed: on('mini:closed'),
    onReturn: on('mini:return')
  },
  youtubeResolveLive: (url) => ipcRenderer.invoke('youtube:resolve-live', url),
  youtubeLive: (id) => ipcRenderer.invoke('youtube:live', id),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openClipsFolder: () => ipcRenderer.invoke('clip:folder'),
  clipWhere: () => ipcRenderer.invoke('clip:where'),
  chooseClipFolder: () => ipcRenderer.invoke('clip:choose-folder')
});
