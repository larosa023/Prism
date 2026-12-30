# Prism

A lightweight, ad-light stream client for Windows. Twitch comes first, with YouTube, TikTok, and (optionally) Kick alongside.

![Prism playing four streams in multi-view: hovering a tile, giving one the sound, switching to Focus and back to the grid](docs/preview.gif)

*Four streams in multi-view at Prism's normal window size. The streams in this clip are generated sample video, not real channels.*

## Features

- **Lightweight Twitch player**: Twitch streams play in Prism's own video player (hls.js) instead of a separate player.twitch.tv page per stream, so several streams use a fraction of the memory. Quality fits the tile size automatically (or pick one per stream), only a few seconds of video are buffered, and ad breaks switch to Twitch's ad-free backup stream. If a stream won't play, that tile falls back to Twitch's own player. *Settings → Performance → Twitch player* switches back to Twitch's player for all streams.
- **Multi-view**: watch several streams at once in a Grid or Focus layout (one big, the rest stacked). Mute, focus, reload, or remove each one from its hover bar. *One stream with sound* keeps audio from piling up.
- **Lean Twitch chat**: a native chat that uses one connection for every channel, keeps a capped history, and shows Twitch, 7TV, BTTV and FFZ emotes. It's much lighter than loading twitch.tv's chat page per stream. If you're signed in, you can chat from it.
- **Following**: see which Twitch channels you follow are live (in the sidebar and the Following panel) and add them with one click.
- **NoPixel tab**: every NoPixel streamer. Live ones are found across Twitch's whole GTA V directory: by "NoPixel" in the title or tags, or because they're on Prism's NoPixel roster (seen there before, your follows playing GTA V, or added by you). Each shows the character they're playing and their area (read from the HUD in their Twitch preview every few minutes). An **Areas** view groups everyone by part of the map; **Groups** you make show who's online and open them all in multi-view. Offline streamers show their last character and when they were last live.
- **Go-live alerts**: a Windows notification when someone you follow goes live; click it to watch. Channels on your auto-add list join multi-view by themselves.
- **Stream info on tiles**: hover a Twitch tile for its title, game, viewers and uptime.
- **Saved layouts**: save a set of streams and its layout under a name and reopen it in one click.
- **Rewind & clips**: ⟲ or ←/→ to jump back on a stream, L for live; ✂ or K saves the last minute of a Twitch stream to Videos → Prism Clips.
- **Mixer**: volume for every stream, Solo, Mute all, and background streams muted or quiet.
- **NoPixel scenes**: see when several streamers are in the same area and watch every POV at once.
- **Priority stream**: Ctrl + click a stream to make it the big one, with the sound and its chat; Ctrl + click again for the grid.
- **What's new**: patch notes open once after each update, and any time from the ✨ button or Settings → Updates.
- **Drag to rearrange**: grab a stream (anywhere on the video, or its ⠿ handle) and drop it on another tile to swap them (onto the big one in Focus to make it the main stream).
- **Pop-out mini player**: pop any stream into a small always-on-top window (⋯ menu or `P`); drag it anywhere, close it to put it back.
- **Channel points**: your balance next to the chat box, with bonus auto-claim when Twitch allows it. Twitch only counts points and watch time in its own player, so switch a stream to "Twitch's player" from its ⋯ menu to earn them.
- **Lightweight Kick player**: Kick streams use the same light player as Twitch (when Kick is on).
- **Lightweight YouTube live player**: live YouTube streams in multi-view play in the same light player too, instead of a YouTube page and browser process per tile (signed-in, so members-only streams still work). Past videos and premieres use YouTube's player, and a live stream that won't play in the light player falls back to it by itself. Muted YouTube tiles pause while you're on another tab. *Settings → Performance → YouTube player* switches back to YouTube's player.
- **Hotkeys**: `1`–`9` sound for that stream, `M` mute, `F` focus, `G` grid/focus, `C` chat, `R` reload, `P` pop out.
- **Chat extras**: recent messages when a chat opens, click a name to see everything they said, Tab completion for emotes and @names, an emote picker, and a chime when you're @mentioned.
- **Built-in ad blocking**: uBlock Origin's filter lists (Ads, Badware, Privacy, Quick fixes, Unbreak) plus EasyList and EasyPrivacy. You can turn lists on or off, allow specific sites, and add your own rules in uBO syntax.
- **Twitch ads**: by default Prism runs pixeltris's [TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions) `video-swap-new` script on every Twitch page and player. It's the same script uBlock Origin loads with `userResourcesLocation` + `twitch.tv##+js(twitch-videoad)`. You can point it at another script (such as `vaft`), switch to Prism's simple built-in method, or turn it off.
- **Twitch sidebar previews**: hover a live channel in Twitch's left sidebar to see a live video or thumbnail preview.
- **YouTube videos per row**: a built-in YouTube Row Fixer for the home and subscriptions pages.
- **Stays signed in**: each platform has its own saved session. You sign in on that platform's tab, and you can sign out from Settings.
- **Platform tabs**: full Twitch, YouTube, TikTok and Kick sites. Use **+ Multi-view** on any channel or video page. Idle tabs unload after 2 minutes to free memory, unless they're playing sound.
- **Kick toggle**: Kick stays hidden until you turn on *Settings → Platforms → Show Kick*.
- **Google sign-in**: signing in to YouTube (or anything using Google) works inside Prism.
- **Sidebar order**: drag the tabs on the left into any order. The bell at the top turns go-live notifications on or off.
- **Themes**: Midnight, OLED black, Slate, Forest, Sunset, Rose and Light (*Settings → Theme*). Chat name colors adjust so they stay readable.
- **Built-in updater**: checks GitHub Releases, downloads in the background, and installs on restart.

## Adding streams

Type into the bar at the top (or press `Ctrl+L`):

| You type | Opens |
|---|---|
| `xqc` or `twitch.tv/xqc` | Twitch channel |
| `youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/live/…` | YouTube video or live stream |
| `youtube.com/@handle` or `@handle` | That channel's current live stream |
| `kick.com/name` or `kick:name` | Kick channel (when Kick is on) |

## Develop

```bash
npm install
npm start
npm test        # ad-break tests for the lightweight Twitch player
```

### Bench

`bench/` measures start-up, memory and CPU with four Twitch tiles playing generated sample video from a stand-in Twitch on your own computer (no real streams are used). It runs Electron in a virtual screen, so it needs Linux with `xvfb`, `ffmpeg` and `openssl`.

```bash
bench/make-video.sh                  # once: makes the sample video in bench/media
node bench/run.js --runs 3           # this checkout
node bench/run.js --app ../old-prism # another copy, to compare
SET=preview DUR=40 bench/make-video.sh && node bench/preview.js   # re-records docs/preview.gif
```

## Release a new version

Bump `version` in `package.json`, add an entry at the top of `src/renderer/changelog.js`, and push to `main`. The Release workflow runs the tests, builds the installer and publishes it when the version is newer than every release; pushes that don't raise the version build nothing. Installed copies update themselves.

To build locally without publishing, run `npm run dist`; the installer lands in `dist/`.
