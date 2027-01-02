// What's new in each version, newest first. Shown in the "What's new" window.
window.PRISM_CHANGELOG = [
  {
    version: '0.20.8',
    date: 'Jan 2, 2027',
    items: [
      'Fixed short freezes turning into long ones. When a stream froze or lost its connection, Prism reconnected with a brand-new Twitch viewing session. Twitch starts every new session with an ad, and the ad-free copies Prism had ready were thrown away, so a few seconds of freeze became a black tile until that ad was through. A reconnect now carries on in the same session.',
      'Streams freeze less on a shaky connection. Prism now plays Twitch 6 s behind live instead of 4, which rides out a piece of video arriving a second or two late (about half the pauses in testing). After a pause it stays a little further back for 10 minutes instead of 45 seconds, so the same pause doesn\'t come straight back.'
    ]
  },
  {
    version: '0.20.7',
    date: 'Jan 1, 2027',
    items: [
      'New: offline tiles fill themselves. When a streamer goes offline while you watch, their tile counts down 2 minutes (they often restart), then switches in place to the most-watched live channel you follow that isn\'t already on screen, one in the same game first. It keeps the tile\'s spot and volume, and the toast has Undo.',
      'When the original streamer is live again, a toast offers "Switch back".',
      'The OFFLINE card says who it will switch to and when, with "Switch now" and "Keep waiting" (stays on that streamer). Streams that were already offline when you added them are left alone, since you\'re waiting for those on purpose.',
      'Settings → Performance: "Fill offline tiles" turns it off, and "Wait before filling" picks 1, 2, 5 or 10 minutes.'
    ]
  },
  {
    version: '0.20.6',
    date: 'Dec 30, 2026',
    items: [
      'Streams start sooner. Twitch sends its newest video while it is still being made, and Prism used to wait for a whole 2-second piece before showing any of it. Now the picture starts as soon as part of it is in. In a 4-stream test, the first stream showed in 1.2 s instead of 2.0 s, and all 4 in 1.5 s instead of 2.1 s.',
      'Less memory in multi-view: video is unpacked by Prism\'s window itself instead of by a separate background helper for every stream. In the same test, Prism went from about 820 MB to 780 MB with 4 muted streams.',
      'The window opens a little sooner: the updater and the ad blocker\'s library now load just after it instead of before it.'
    ]
  },
  {
    version: '0.20.5',
    date: 'Dec 28, 2026',
    items: [
      'Fixed streams going black for a whole ad break. To dodge a break, Prism switches to an ad-free copy of the stream, and when a copy also had the break it opened a new one. Every new copy starts with an ad of its own, so it kept opening new copies and never found a clean one. Now a new copy is kept and its opening ad is counted as played in the background (never shown), so it is ready a few seconds later.',
      'Between breaks, Prism also clears those opening ads ahead of time, so an ad-free copy is usually ready the moment a break starts.',
      'New in Settings, Ad blocking: "Copy report" copies what Prism saw during recent Twitch ad breaks. If a stream still freezes or goes black, paste it to Claude.'
    ]
  },
  {
    version: '0.20.4',
    date: 'Dec 28, 2026',
    items: [
      'Fixed a stream going black during an ad break (a mistake in 0.20.3). A stream whose picture stood still for a minute of a break was reconnected, and Twitch opens every new connection with an ad of its own, so it went black for the rest of the break. It no longer reconnects during a break.',
      'When a stream opens straight into an ad, Prism now lets Twitch count that ad as played in the background, like TwitchAdSolutions does (you never see or hear it), so the stream starts sooner.'
    ]
  },
  {
    version: '0.20.3',
    date: 'Dec 28, 2026',
    items: [
      'Fixed a stream freezing for minutes on "Ad break: ads removed, stream resumes shortly". Twitch says how long a break may run and keeps saying it after the ads end; Prism went by that and cut out real video, and turned down ad-free backups that carried the same note. Now only real ad pieces are cut, so the stream (or its backup) plays as soon as the ads stop.',
      'If a picture still stands still for a whole minute of an ad break, Prism reconnects the stream once.'
    ]
  },
  {
    version: '0.20.2',
    date: 'Dec 27, 2026',
    items: [
      'Ad breaks: a backup stream that answers slowly no longer leaves a tile frozen on "ads removed" for the rest of the break. Prism asks the other backups too, and each backup asks Twitch as its own viewer, so 4 streams in a break at once all stay on a backup.',
      'Less memory in multi-view: streams you aren\'t listening to play the smallest quality that still fills their tile, so they look the same (Settings → Performance → Muted streams fit their tile). Sound now runs inside Prism instead of its own process. In a 4-stream test, Prism went from about 1,060 MB to 830 MB.',
      'Faster start: Prism asks Twitch for your multi-view streams while its window is still opening, and tiles start closer together. In the same test, all 4 streams were playing in about 1 second instead of 1.7. Chat badges show sooner too.',
      'Animations from the animation hub: tiles glide when the layout changes, a new stream slides in, the stream count swells, a LIVE chip pops when you catch up, a shield comes in with ad notes, a REC frame shows while a clip saves, and chat and the mixer slide open. Switch them off in Settings → Performance → Animations.'
    ]
  },
  {
    version: '0.20.1',
    date: 'Dec 17, 2026',
    items: [
      'Live YouTube streams in multi-view now play in Prism\'s lightweight player, like Twitch and Kick, instead of a YouTube page with its own browser process per tile. You get the same volume, quality and rewind controls as Twitch tiles, and your YouTube sign-in still counts (members-only streams too).',
      'Past videos and premieres still use YouTube\'s player, and a live stream that won\'t play in the lightweight player switches to YouTube\'s player by itself. Settings → Performance → YouTube player switches back for all streams; a single stream\'s ⋯ menu does it for one.',
      'Muted YouTube tiles that use YouTube\'s player now pause while you\'re on another tab, and pick up again (at live) when you come back.'
    ]
  },
  {
    version: '0.20.0',
    date: 'Dec 17, 2026',
    items: [
      'New: merged chat for multi-view. Turn it on in Settings → Chat, or from the ⋯ at the end of the chat tabs. With two or more Twitch chats open, an "All" tab shows every one of them in one list, and each message has a small colored tag with its channel\'s name.',
      'In the All tab, the picker next to the chat box says which channel your message goes to. Clicking a channel\'s tag, mentioning someone from their name card, or making a stream the priority one also picks it. The tile it goes to is outlined.',
      'Kick and YouTube chats keep their own tabs. Merged chat is off unless you turn it on, and the ✕ on the All tab turns it off again.'
    ]
  },
  {
    version: '0.19.3',
    date: 'Dec 16, 2026',
    items: [
      'Fixed the black screen during Twitch ad breaks ("ads removed, stream resumes shortly" for the whole break). When a streamer runs a break, the ad-free backup streams Prism already had open got the break too, and Prism waited 10 seconds before opening a new one. Now it opens a new one right away, like TwitchAdSolutions, so the picture switches to an ad-free stream instead of waiting.',
      'Ad-free backups are made ready as soon as a stream opens, and a slow one is given up to 4 seconds.'
    ]
  },
  {
    version: '0.19.2',
    date: 'Dec 16, 2026',
    items: [
      'Fixed streams freezing during ad breaks in multi-view (a mistake in 0.19.1). While the ad-free backup stream played, every couple of seconds of video was treated as a fresh join, and the player could stall at each one. Now there\'s one smooth switch into the backup and one back out.',
      'When an ad has to be cut out and the picture waits, Prism no longer mistakes that for a frozen stream and reloads it. The reload often brought a brand-new ad with it. Once the break ends, a stream that doesn\'t pick up by itself is nudged back to live within a couple of seconds.',
      'During an ad break Prism sticks with one backup stream and never waits more than 3 seconds on a slow one.'
    ]
  },
  {
    version: '0.19.1',
    date: 'Dec 13, 2026',
    items: [
      'Fixed ads still playing in multi-view on Twitch and Kick. When a stream opened straight into an ad (a pre-roll), there was no real video to fall back on yet, so the ad was passed through. Now the player waits with a note on screen and starts on the stream itself; you never see the ad.',
      'Mid-rolls: changing quality during an ad break could let the ad through. Fixed. Also, the first second or two of an ad that low latency had already fetched is now thrown away before it plays.',
      'Twitch: the ad-free backup streams are now fetched signed out (Twitch gives signed-in viewers without a sub ads on every kind) and tried in the order that\'s cleanest right now. If they all happen to have an ad, Prism keeps trying fresh ones.',
      'Ad breaks are also recognised by the time span Twitch and Kick announce, not just by how each piece is labelled.'
    ]
  },
  {
    version: '0.19.0',
    date: 'Dec 12, 2026',
    items: [
      'Kick ads are blocked again. Kick started putting ads inside the video itself (like Twitch does), which filter lists can\'t catch. Prism now cuts them out, in its own player and on the Kick tab. The picture pauses briefly where an ad would have played, with a note saying so. Settings → Ad blocking → Kick ads turns it off.',
      'Twitch ad blocking updated for Twitch\'s latest ad format: ads are spotted by the newer markers, and the ad-free backup stream Twitch is least likely to put ads on is tried first.',
      'The Twitch tab now uses the newest TwitchAdSolutions script (vaft). The project stopped updating in March, so a copy now ships with Prism and is used if the download ever fails. If you were on the old default script, you\'re moved over automatically.',
      'Clips work with Twitch\'s newer stream format (saved as .mp4), and ad segments are never saved into a clip.',
      'Polish: with nothing playing, multi-view hides the empty chat column and the stream-only buttons; the TwitchAdSolutions script address now sits right under the Twitch ads setting.'
    ]
  },
  {
    version: '0.18.9',
    date: 'Dec 5, 2026',
    items: [
      'Choose where clips are saved: Settings → Clip folder → Choose… (Open shows the folder, "Use default" goes back to Videos → Prism Clips). Handy when Windows keeps your Videos folder in OneDrive.'
    ]
  },
  {
    version: '0.18.8',
    date: 'Nov 28, 2026',
    items: [
      'Fixed the "Live" timer on Kick streams in multi-view (it showed "Live 0m"). Kick sends its start time without a time zone; Prism now reads it as the UTC time it is, instead of your local time.'
    ]
  },
  {
    version: '0.18.7',
    date: 'Nov 24, 2026',
    items: [
      'Stream buttons, checked one by one on Twitch and Kick streams: volume, sound, quality, rewind, Go live, the ⋯ menu (pop out, site player and back), make main, chat, reload and remove.',
      'Changing quality no longer empties the stream\'s saved video, so rewind right after a quality change goes back the full 10 seconds (it only went back a few). The switch is also smoother: it happens at the next piece of video, without a pause.',
      'The ⤢ button on the stream that\'s already main now goes full screen (click again to leave). It used to do nothing there.',
      'Rewind tells you when there\'s nothing to rewind yet (just after a stream starts) instead of doing nothing.'
    ]
  },
  {
    version: '0.18.6',
    date: 'Nov 22, 2026',
    items: [
      'Twitch streams now play each piece of video while it\'s still arriving, the way twitch.tv does, instead of waiting for it to finish downloading. With a slightly smaller cushion (4 seconds), streams sat about 2 seconds behind live in testing (was about 3).',
      'Kick streams get the same treatment when Kick lists video early.',
      'Streams that fall behind catch up faster (up to 10% faster playback instead of 5%).',
      'If a server won\'t hand out early video, that stream switches to normal playback after one short pause instead of stuttering.'
    ]
  },
  {
    version: '0.18.5',
    date: 'Nov 22, 2026',
    items: [
      'Twitch streams now play about as close to live as twitch.tv (about 3 seconds behind instead of 6 in testing). Prism picks up Twitch\'s early "prefetch" video like Twitch\'s own player does. The earlier attempt at this (0.17.3) caused "Reconnecting…": the same piece of video was listed under two different addresses, which made the player give up. That\'s fixed, and a piece that isn\'t ready yet is simply asked for again a moment later.',
      'If early video keeps failing on a stream, that stream quietly goes back to normal playback instead of reconnecting.'
    ]
  },
  {
    version: '0.18.4',
    date: 'Nov 22, 2026',
    items: [
      'Streams stay closer to live. Every small hiccup used to make the player sit a little further behind for the rest of the session (up to 6 seconds more on Twitch). Now it goes back to normal after 45 seconds of smooth playing. Catching up also kicks in sooner (2.5 seconds behind instead of 6).',
      'Twitch streams sit about 5 seconds behind live (was 6) and Kick about 3 (was 3.5). The player also checks for new video more often, since Twitch claims its pieces are 6 seconds long when they\'re really 2.',
      'Kick chat: click a message (or a name) to see that person\'s recent messages in this chat, like Twitch chat, with their badges and a link to their Kick profile.'
    ]
  },
  {
    version: '0.18.3',
    date: 'Nov 22, 2026',
    items: [
      'New in Settings → Startup: "Start Prism with Windows" opens Prism when you sign in to your PC. With "Start minimized" (on by default) it waits in the taskbar instead of popping up over everything.'
    ]
  },
  {
    version: '0.18.2',
    date: 'Nov 21, 2026',
    items: [
      'Fixed Twitch streams freezing for ~10 seconds when an ad break starts. Prism now has the ad-free backup stream ready before any ad (instead of fetching it one option at a time when the ad hits), and joins the backup and the stream together smoothly, skipping the few seconds the backup repeats. In testing the freeze went from about 6 seconds to none.',
      'The end of an ad break is smooth too: no more reload (and short hitch) when the stream comes back.'
    ]
  },
  {
    version: '0.18.1',
    date: 'Nov 21, 2026',
    items: [
      'Kick streams in multi-view now play about as close to live as kick.com: about 3.5 seconds of cushion instead of 9, and they catch up after a hiccup like Twitch streams do. (Turning off "Low latency" in Settings brings back a bigger cushion.)'
    ]
  },
  {
    version: '0.18.0',
    date: 'Nov 21, 2026',
    items: [
      'The live list ("Following" button and the sidebar) now shows everyone you follow on Twitch and on Kick who is live, with a Twitch or Kick logo on each. (Kick follows come from the Kick tab, so sign in there.)',
      'Someone live on both shows once with both logos and their combined viewers (hover for each site\'s count). Click them to open Twitch, or click a logo to open that site.',
      'People you follow on one site are also checked on the other, so a Twitch follow who is live on Kick (or the other way round) shows both logos too.'
    ]
  },
  {
    version: '0.17.6',
    date: 'Nov 21, 2026',
    items: [
      'Another go at "Sign in with Google" on Kick: on Google\'s sign-in pages Prism now presents itself as regular Google Chrome (it runs on Chrome\'s engine), filling in the few things Chrome has that apps built like Prism leave out, instead of pretending to be Firefox.',
      'If Google still refuses sign-in, Prism now says what else works: signing in to that site with email and password ("Forgot password" sets one for an account made with Google).'
    ]
  },
  {
    version: '0.17.5',
    date: 'Nov 21, 2026',
    items: [
      'Fixed "Sign in with Google" on Kick (and made Google sign-in on YouTube sturdier): Google said "This browser or app may not be secure". On Google\'s sign-in pages Prism now looks like a regular Firefox browser all the way through, including the extra files and security check the page loads, instead of a mix of Firefox and Chrome that Google refused.'
    ]
  },
  {
    version: '0.17.4',
    date: 'Nov 20, 2026',
    items: [
      'Fixed streams showing "Reconnecting…", stuttering and coming back blurry since 0.17.3. The early "prefetch" video that 0.17.3 used doesn\'t work reliably outside Twitch\'s own player, so it\'s gone. Streams still play much closer to live than before 0.17.3 (about 6 seconds of cushion instead of ~18).',
      'Catching up to live no longer jumps ahead into video that hasn\'t downloaded yet (which caused short stops). It only skips through video that\'s already there.',
      'After a reconnect, the stream starts at the quality you picked instead of a blurry low one.'
    ]
  },
  {
    version: '0.17.3',
    date: 'Nov 20, 2026',
    items: [
      'Twitch streams play much closer to live, about where twitch.tv is (they could run 20–30 seconds behind). Prism now picks up Twitch\'s early "prefetch" video like Twitch\'s own player does, and keeps about 5 seconds of cushion instead of ~18.',
      'If a stream falls behind (after a stall or a slow network moment), it speeds up very slightly to catch up, and jumps back to live if it\'s more than a few seconds behind for 8 seconds. Streams you rewound on purpose are left alone.',
      'After an ad break, the stream also jumps back to live (the ad-free backup can run a little behind).',
      'New setting "Low latency" (on by default). If streams pause to load a lot on a slow connection, turn it off for a bigger cushion.'
    ]
  },
  {
    version: '0.17.2',
    date: 'Nov 20, 2026',
    items: [
      'Fixed streams set to 1080p dropping to a lower picture (while the menu still said 1080p) until you switched to Source and back. During an ad break Prism plays Twitch\'s ad-free backup stream, which is usually 480p at most. Now the stream reloads at your quality as soon as the ad break ends.',
      'If a stream\'s picture ever stays well below the quality you picked for 15 seconds, Prism reloads it at that quality by itself.'
    ]
  },
  {
    version: '0.17.1',
    date: 'Nov 20, 2026',
    items: [
      'Fixed TikTok messages: names and profile pictures were missing and conversations wouldn\'t open, because the privacy filter lists were blocking some of TikTok\'s own servers (including the one that keeps you signed in). TikTok\'s own servers are no longer blocked; ads in the TikTok feed and other companies\' trackers still are.'
    ]
  },
  {
    version: '0.17.0',
    date: 'Nov 20, 2026',
    items: [
      'Predictions in chat: when a streamer starts a prediction it shows at the top of their chat with each side\'s percent, points, people, payout ratio and top predictor, plus a countdown. Pick an amount (10, 100, 1K, 5K, All or your own) and press Predict. You can add more later, and you\'ll see what you won or lost.',
      'Polls in chat: vote with one click and watch the results fill in.',
      'Prediction and poll cards fold to one line (click the header) and fold by themselves once you\'ve predicted or voted.',
      'Mod tools: in channels you moderate, each message has delete, 10-minute time out and ban buttons, like on Twitch. Time outs and bans can be undone from the message that pops up. The name card has 1m, 10m, 1h, 1d and 1w time outs, Ban, Unban, and a delete button on each of their messages. (Settings → Chat to turn the buttons off.)',
      'NoPixel map trails: see where a streamer has been in the last hour. Hover anyone on the map or in the list to see their trail, or turn on "Trails" to see everyone\'s. The watch card lists their last few areas too.',
      'NoPixel "together" alerts: get a notification when two or more NoPixel streamers you follow are live in the same area. Click it to jump to them on the map. (Settings → NoPixel to turn it off.)'
    ]
  },
  {
    version: '0.16.2',
    date: 'Nov 17, 2026',
    items: [
      'Streams now open at their highest quality (Source) instead of "Auto (fit tile)". To save your graphics card on small tiles, set "Stream quality when opened" to "Fit tile" in Settings. You can still pick a quality on each stream, and Prism remembers it.'
    ]
  },
  {
    version: '0.16.1',
    date: 'Nov 16, 2026',
    items: [
      'The Twitch-style chat now uses your theme\'s colors (Midnight, OLED, Slate, Forest, Sunset, Rose or Light) for its background, text, message box and Chat button, instead of Twitch\'s fixed grey.'
    ]
  },
  {
    version: '0.16.0',
    date: 'Nov 16, 2026',
    items: [
      'Twitch chat now looks like Twitch\'s own chat: the real badge pictures (sub badges with months, mod, VIP, bits, event badges and more), Twitch\'s Inter font, spacing, colors and emote sizes, in dark and light themes.',
      'Name colors are adjusted the way Twitch does it, so dark names (black, navy) are readable, and people without a color get one of Twitch\'s defaults.',
      'Subs, gift subs and raids show with Twitch\'s colored edge, announcements in their colored box, "Highlight my message" in purple, and cheers with the cheer picture and the bits amount.',
      'Replies show "Replying to @name" like on Twitch, @mentions are bold, deleted messages read "<message deleted>", and names in other alphabets show the login after them.',
      'The message box looks like Twitch\'s, with a purple Chat button and your channel points under it.',
      'Prefer the old compact chat? Settings → Chat → Chat look → Prism.'
    ]
  },
  {
    version: '0.15.0',
    date: 'Nov 16, 2026',
    items: [
      'Streams start muted: when Prism opens and when you add a stream, nothing plays sound until you click a stream\'s speaker. (Turn this off with "Streams start muted" in Settings.)',
      'TikTok starts muted, with a new speaker button at the top of the TikTok tab to turn sound on. Every Browse tab (Twitch, YouTube, Kick) has the same button to mute that tab.',
      'Lighter chat: chats you aren\'t looking at are no longer drawn in the background. Their newest messages wait and appear the moment you switch to them, so several streams with busy chats use much less CPU and memory.',
      'Chat pauses while your mouse is over it, so you can read and click names without the chat running away ("Chat paused · 12 new"). It catches up as soon as you move the mouse away.',
      'Chat bots (Nightbot, StreamElements, Streamlabs, Moobot, Fossabot and others) are hidden by default.',
      'New in Settings → Chat: the time on each message, words to highlight (your character, your crew), words to hide, and people to hide. "Hide in chat" on someone\'s name card hides them in one click.',
      'Someone\'s first message in a chat is marked with a green edge.',
      'Even out volume (in Settings): loud and quiet Twitch streams sound about the same level.',
      'NoPixel map: zoom in a bit and streamers\' character names appear under their pictures.'
    ]
  },
  {
    version: '0.14.1',
    date: 'Nov 12, 2026',
    items: [
      'Chat keeps up again: it stays on the newest message unless you scroll up yourself. Emotes loading, old lines being removed or the pinned message appearing no longer make it think you scrolled away and get stuck.',
      'While you\'re scrolled up reading, what you\'re looking at stays put as new messages come in. "New messages below" takes you back down.'
    ]
  },
  {
    version: '0.14.0',
    date: 'Nov 11, 2026',
    items: [
      'NoPixel map has a new light "Atlas" look, styled like the game\'s own map: shallow water that lightens toward the coast, grassland, forest on the hills (darker on the high ground), desert sand around Sandy Shores, beaches, the golf course, lakes and rivers, built-up towns in white, and hill shading over all of it.',
      'Roads are drawn in blue-grey like the game\'s map (freeways thickest), the railway in purple, and labels in dark text that\'s easy to read on the light map.',
      'Prefer the old look? "Dark map" on the map switches back (and "Light map" returns). Prism remembers which you picked.'
    ]
  },
  {
    version: '0.13.0',
    date: 'Nov 11, 2026',
    items: [
      'NoPixel map: streamers show as their Twitch pictures on the map (up to three stacked when they\'re in the same spot, with a count), ringed in their group\'s color.',
      'A live list beside the map: everyone live with a preview, character and street, busiest first. Hover a row to light them up on the map, or a picture to find them in the list.',
      'Click a streamer (on the map or in the list) to open a small live player right there, muted to start: turn the sound on, add them to multi-view, or see who else is in the same spot.',
      'Groups: streamers are sorted into Police, EMS & doctors, Lawyers & city, Mechanics, Business & jobs, crews named in two or more titles, and your own groups. Click a group above the map to show only them.'
    ]
  },
  {
    version: '0.12.0',
    date: 'Nov 10, 2026',
    items: [
      'NoPixel map, much more detail: city blocks between the streets, parks, farm fields, docks, quarries and the airport grounds, rivers and the Vespucci canals, ATMs, bus stops and oil fields up close, and street names placed about twice as often.',
      'Smoother map: while you drag or zoom, the map moves instantly and redraws sharply the moment you stop. Only the part of the map on screen is drawn in full detail, and hovering no longer does heavy work on every mouse move.',
      'Less memory in long sessions: chat keeps a much smaller copy of each message for the "click a name" history (about a third of the size), with a limit per channel, so busy chats no longer pile up memory over hours.',
      'The video player library now loads when the first stream starts, not when Prism opens.'
    ]
  },
  {
    version: '0.11.0',
    date: 'Nov 10, 2026',
    items: [
      'Quick search: press Ctrl + K anywhere to jump to a page, give a stream the sound, open past broadcasts, or add any live follow or live NoPixel streamer (with their area) to multi-view. Type a channel name to add it.',
      'NoPixel map: a Find box (find a streamer, street, place or area and the map glides there), height lines on the hills, land colored by what it is (desert, forest, farmland, beach, city), and street and place names showing earlier as you zoom in.',
      'Smoother NoPixel tab: when an area is read, only that streamer\'s card updates instead of the whole list being rebuilt, which removes most of the stutter while areas load.',
      'Lighter pages: cards, chat messages and lists that are off screen aren\'t drawn until you scroll to them.'
    ]
  },
  {
    version: '0.10.3',
    date: 'Nov 10, 2026',
    items: [
      'NoPixel map, zoomed out: every road and dirt track shows (thin), area names fill in as space allows, places show as small colored dots (hover for the name), and the area borders are clearer.',
      'No more flash when you click a dot or an area on the map.',
      'Removed the stray roads in the bottom corner of the map (they belonged to North Yankton).'
    ]
  },
  {
    version: '0.10.2',
    date: 'Nov 10, 2026',
    items: [
      'The NoPixel map is much more detailed: hills and mountains, street names along the roads, railways, and over 140 places (police stations, hospitals, banks, 24/7s, gas stations, Ammu-Nation, clothing, barbers, tattoo shops, mechanics, bars and more), all from GTA V\'s game data. Turn kinds of places on or off with Places ▾.',
      'More shows the closer you zoom: small roads, dirt tracks, place names and street names. Up close, roads are drawn at their real width. Hover anything to see its name, or click an area to see who\'s there.',
      'Streamers are placed on their street, not just their area: the street is read from their HUD too. Dots with a dashed edge are ones where only the area could be read.',
      'Much faster: the map is drawn once and reused, and moving or zooming redraws only what changed, so it stays smooth.'
    ]
  },
  {
    version: '0.10.1',
    date: 'Nov 10, 2026',
    items: [
      'The NoPixel map is now built from GTA V\'s own game data: the real coastline, the Alamo Sea, every road (freeways highlighted), and the outline of every area as the game defines it. Streamer dots sit in the right spot for each area.',
      'Area names appear as you zoom in (the big ones always show), dots and text stay the same size at any zoom, and the area you pick is outlined.',
      'Zoom buttons, plus quick jumps to Los Santos, Blaine County and Paleto. Double-click to zoom in.',
      'A few more areas are recognized from the HUD: Bolingbroke Penitentiary, Braddock Tunnel, Baytree Canyon, Galileo Park and Galileo Observatory.'
    ]
  },
  {
    version: '0.10.0',
    date: 'Nov 10, 2026',
    items: [
      'Raids: when a streamer in multi-view raids someone, their tile shows it during the countdown, then switches to the raided channel in the same spot (with Undo). Choose Follow, Ask me or Do nothing in Settings → Performance.',
      'Pinned messages and Hype Trains show at the top of chat: the train\'s level, progress and time left, and the pinned message (click to read all of it, ✕ to hide it).',
      'Past broadcasts & clips: ⋯ → Past broadcasts & clips on any Twitch stream (or the button on an offline stream) lists their broadcasts, highlights and clips. They play in multi-view in the lightweight player, ads skipped, with a seek bar, Space to pause and ← → to skip. Broadcasts pick up where you left off. You can also paste a twitch.tv/videos or clip link into the Add box.',
      'Theater mode: the Theater button (or T) goes full screen with only the streams. Move the mouse to the top for the exit button, or press T or Esc.',
      'NoPixel map: a new Map view in the NoPixel tab shows a dot for each area with streamers in it, sized by how many are there, updating live. Click a dot to see who\'s there and Watch all. Scroll to zoom and drag to move. (A drawn sketch of the map, so positions are approximate.)'
    ]
  },
  {
    version: '0.9.1',
    date: 'Nov 9, 2026',
    items: [
      'Frozen streams fix themselves: each stream in multi-view is watched, and if its picture stops moving it\'s nudged back to live after 6 seconds, reset after 12, and reloaded after 20. Requests to Twitch that never answer now time out instead of leaving a stream stuck.',
      'Offline is obvious: an offline stream shows a big OFFLINE card with the streamer\'s name (instead of a black or frozen picture), its name is greyed out in the tile, chat tabs and Mixer, and you get a notice when someone goes offline and when they\'re live again. Prism checks every 30 seconds and starts the stream by itself when they come back.',
      'Update checks: when GitHub doesn\'t respond, Prism says so in one line and tries again by itself after 1, 3, 10 and 30 minutes.'
    ]
  },
  {
    version: '0.9.0',
    date: 'Nov 9, 2026',
    items: [
      'YouTube ad blocking: ads are removed from videos before they load, ad boxes are hidden around the site, and any ad that still starts plays muted and is skipped right away. Also closes YouTube\'s "Ad blockers are not allowed" box. Works in multi-view YouTube tiles too. Settings → Ad blocking → YouTube ads.',
      'YouTube is faster: the ad blocker no longer watches every change on the page (on YouTube that ran constantly and piled up work the longer you browsed). YouTube is handled by Prism\'s own lighter ad blocker instead.',
      'Less work while a video plays: ambient mode\'s glow is off, and PCs whose graphics card can\'t play AV1 video get VP9 instead, so video isn\'t decoded on the CPU. Both are in Settings → Site tweaks, plus an "H.264 only" option for older PCs.',
      'While you\'re in another tab, muted multi-view streams stop downloading and playing, so they don\'t slow YouTube (or anything else) down. The stream you\'re listening to keeps playing, and the rest pick up at live when you go back.',
      'Video downloads no longer pass through Prism on their way in; only the few requests that need it do.'
    ]
  },
  {
    version: '0.8.5',
    date: 'Nov 5, 2026',
    items: ['Chat replies show who they\'re answering and what that person said ("↳ Replying to @name: …"). Click it to jump to the original message, or see that person\'s messages if it has scrolled away. Replies to you are highlighted like mentions.']
  },
  {
    version: '0.8.4',
    date: 'Nov 5, 2026',
    items: [
      'NoPixel tab now checks every live GTA V stream on Twitch (over 2,000 at a time), not just the first 100, so it finds everyone streaming NoPixel. It also looks at NoPixel tags, and the count at the top shows how many streams were checked.',
      'People whose title names another server (Prodigy, ONX and others) are left out, even if they were on NoPixel before.',
      'Areas load again in the installed app. A missing part of the text reader stopped them from ever showing up.',
      'Areas are read faster (the next preview downloads while one is being read), also pick up house addresses, and the Areas view shows progress ("12 of 49 checked") or what went wrong.',
      'Character names are guessed better: crew tags and server names in titles are skipped.'
    ]
  },
  {
    version: '0.8.3',
    date: 'Nov 5, 2026',
    items: [
      'Much faster start: the window opens in well under a second (it used to take around 6), and the app no longer freezes for a few seconds while it starts.',
      'Less memory: about 150 MB less right after launch. Ad blocking is prepared once and saved, instead of being rebuilt from the filter lists every time Prism opens.',
      'Muted streams keep 15 seconds of rewind; the stream you\'re listening to (or the priority one) keeps the full amount. That saves around 40 MB or more per muted stream.',
      'Streams start one after another, with the one you\'re listening to first, so it shows up sooner.',
      'The area-reading engine for the NoPixel tab shuts down when it\'s not needed, freeing about 50 MB.'
    ]
  },
  {
    version: '0.8.2',
    date: 'Nov 5, 2026',
    items: ['Volume sliders (in the Mixer and on each stream) now move smoothly, in fine 1% steps, with a filled track that shows the level.']
  },
  {
    version: '0.8.1',
    date: 'Nov 5, 2026',
    items: [
      'Channel-point bonuses are claimed automatically in the background, every minute, for the Twitch streams in multi-view. If Twitch refuses Prism\'s claim, it clicks "Claim Bonus" on Twitch\'s own chat page instead, so it keeps working.',
      'The points pill next to the chat box flashes +50 when a bonus is claimed, and its tooltip shows how much was claimed this session.'
    ]
  },
  {
    version: '0.8.0',
    date: 'Nov 4, 2026',
    items: [
      'Rewind: jump back on any stream with ⟲ (or ← and →, Shift for 30 seconds). A "Go live" button appears while you\'re behind; press L to jump back. Set how much to keep in Settings → Rewind & clips.',
      'Clips: ✂ on a Twitch stream (or K) saves the last minute as a video in Videos → Prism Clips.',
      'Scenes: when several NoPixel streamers are in the same area, the NoPixel tab shows the scene with Watch scene, and multi-view tiles show who else is there with a button to add them.',
      'Mixer: sliders for every stream, Solo, and Mute all. Choose whether the other streams are muted or quiet in the background when one has the sound.'
    ]
  },
  {
    version: '0.7.1',
    date: 'Nov 4, 2026',
    items: [
      'Ctrl + click a stream in multi-view to make it the priority: it goes big, gets the sound, and its chat opens. Ctrl + click it again to go back to the grid.',
      'This "What\'s new" window: it opens once after each update, and any time from the ✨ button at the top or Settings → Updates.'
    ]
  },
  {
    version: '0.7.0',
    date: 'Nov 4, 2026',
    items: [
      'NoPixel tab finds far more streamers: anyone seen on NoPixel before, your follows playing GTA V, and people you add with "+ Add streamer". Take anyone off with ⋯ → Not on NoPixel.',
      'Locations: each NoPixel streamer shows their area (read from the street name on their HUD every few minutes), and the Areas view groups everyone by part of the map.',
      'Groups: make your own groups from a streamer\'s ⋯ menu, see who\'s online, and Watch all.',
      'Signing in to YouTube with Google works inside Prism.',
      'Bell button at the top turns go-live notifications on or off.',
      'Drag the tabs on the left into any order.'
    ]
  },
  {
    version: '0.6.1',
    date: 'Nov 4, 2026',
    items: [
      'NoPixel tab: NoPixel only, searches every GTA V stream (down to 0 viewers), and lists offline streamers with their last character.'
    ]
  },
  {
    version: '0.6.0',
    date: 'Nov 4, 2026',
    items: ['New tab of who\'s live on NoPixel, with previews, viewers, uptime and the character each streamer is playing.']
  },
  {
    version: '0.5.4',
    date: 'Nov 4, 2026',
    items: ['Following works even when Twitch refuses Prism\'s own requests (it reads your Following page instead).']
  },
  {
    version: '0.5.3',
    date: 'Nov 4, 2026',
    items: ['Grab a stream anywhere on its video (or the ⠿ handle) and drop it on another tile to swap them.']
  },
  {
    version: '0.5.2',
    date: 'Nov 4, 2026',
    items: ['Themes: Midnight, OLED black, Slate, Forest, Sunset, Rose and Light.', 'New gear icon for Settings.']
  },
  {
    version: '0.5.0',
    date: 'Nov 4, 2026',
    items: [
      'Pop-out mini player: an always-on-top window for one stream (⋯ → Pop out, or P).',
      'Channel points balance next to the chat box, with bonus auto-claim when Twitch allows it.',
      'Kick streams use the lightweight player too.'
    ]
  },
  {
    version: '0.4.0',
    date: 'Nov 4, 2026',
    items: [
      'Go-live alerts, plus an auto-add list for channels that should join multi-view on their own.',
      'Hover a stream for its title, game, viewers and uptime.',
      'Chats open with recent messages.',
      'Saved layouts, drag to rearrange, and hotkeys (1–9, M, F, G, C, R).',
      'Tab completion for emotes and @names, an emote picker, and a chime when you\'re mentioned.'
    ]
  },
  {
    version: '0.3.4',
    date: 'Nov 4, 2026',
    items: ['Click a name in chat to see everything that person has said.']
  },
  {
    version: '0.3.2',
    date: 'Nov 4, 2026',
    items: ['Drag the sidebar and chat edges to resize them; a wide sidebar shows your live follows.', 'Chat tabs no longer cut off names, and each chat can be turned off.']
  },
  {
    version: '0.3.0',
    date: 'Nov 4, 2026',
    items: ['New lightweight Twitch player: far less memory with several streams open, and it skips ads.', 'Suggestions as you type a channel name.']
  },
  {
    version: '0.2.0',
    date: 'Nov 4, 2026',
    items: ['TwitchAdSolutions ad skipping built in.', 'Twitch sidebar hover previews and a YouTube videos-per-row setting.']
  },
  {
    version: '0.1.0',
    date: 'Nov 4, 2026',
    items: ['First release: multi-view, lean Twitch chat, built-in ad blocking, sign-in for each site, and the auto-updater.']
  }
];
