// Loaded into Kick's pages (the Kick tab and Kick's own embedded player).
// Kick streams run on Amazon IVS, which since 2026 stitches ads into the video
// itself; the ad-removal script (src/shared/ad-hook.js, handed over by the
// main process) cuts them out of the playlists Kick's player fetches.
const { webFrame, ipcRenderer } = require('electron');

if (/(^|\.)kick\.com$/.test(location.hostname)) {
  let cfg = { block: false };
  try { cfg = ipcRenderer.sendSync('kick:ads-config'); } catch {}
  if (cfg.block && cfg.script) webFrame.executeJavaScript(cfg.script).catch(() => {});
}
