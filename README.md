# Lavatify

A shared music room for Discord, built with **Ludicord 4**, React, Discord.js and Lavalink. Browse songs, artists and albums while a bot plays music in your server voice channel.

## What it does

- Global music search with separate Songs, Artists and Albums filters.
- Artist pages put songs first, search that artist's songs and releases, and load more results in pages. Album filters search only the selected album.
- Song artwork served through the Activity's own origin for Discord compatibility.
- A queue shared across Activity windows in the same voice channel.
- Multiple bot accounts let separate voice channels in one server listen independently. Each room reserves an available bot; active rooms keep their bot, queue and controls.
- Click a song to play now as DJ; use the plus button to queue it. Listeners can request tracks and vote to skip.
- The first Activity listener becomes DJ. If that person leaves the Activity or voice channel, another connected listener takes over.
- Pause, seek, repeat, shuffle and shared volume; loading and playback failures appear in the room.
- Songs advance automatically when they finish. Recording failures are retried before skipping to the next request; automatic transitions try at most three unavailable queued songs, preserve the remaining queue, and stop on node/voice configuration errors. Repeat replays the current song; an empty queue stops playback.
- Full-recording checks reject SoundCloud preview streams even when their metadata claims a full duration. Interrupted or frozen playback tries another matching recording from the last confirmed position.
- Likes, imported albums/playlists, volume, shuffle and repeat saved per Discord account in `data/users.json`, synchronized across connected windows/devices.
- Play a complete catalogue/imported album, append an album to the room queue, or start a queue with all your liked songs. Album filters do not restrict full-album playback.
- Import public Spotify **albums and playlists**, plus Deezer / Apple Music albums. Inspect the songs before saving. Spotify playlist imports are explicitly labelled public snapshots: the embed may expose only part of a large playlist. Single-track links, shortened links and unreadable collections are rejected.
- A viewport-sized dark UI: music content scrolls independently while a compact borderless player stays visible, with bottom navigation on phones. A transparent header spans above the sidebar and content panels and shows the assigned bot's avatar and Discord global name (or username), with a separate listener card. Header search opens the Search screen with the entered query and hides there to avoid a duplicate field. Room details use accessible People, Playback and Activity tabs; only the selected content scrolls, leaving the close button and tabs visible. Previews and unassigned bots are identified explicitly.
- Discord safe-area spacing, keyboard focus states and reduced-motion support.
- A dark layout with separate outlined panels, blue and purple accents, locally bundled Manrope typography, real featured-album discovery, a compact mobile player and useful empty-room actions. Artist pages use a wide artwork header, first-song playback and navigation to releases; displayed song/release counts describe loaded results. Discovery stays cached while switching views; used icons load individually to avoid thousands of development requests. Manrope's SIL Open Font License is included in `public/fonts/OFL-Manrope.txt`.
- Discord's minimized/PiP view shows artwork, a two-line song title, artist, progress and DJ playback controls in a compact dark player. It adapts to small frames and safe insets, shows loading/error/paused states, and uses the full Activity's existing room connection.

Deezer supplies catalogue metadata. Lavalink resolves matching full-length recordings through YouTube Music and SoundCloud. Matching uses authoritative performer credits, normalizes `with`/`feat.` credits, and distinguishes titles such as Alone and Alone, Pt. II. Streams, short previews, mismatched artists and unrequested covers/remixes are rejected. Catalogue visibility does not guarantee a source can stream a track.

## Configure

Use Node.js 22 or later. Copy `.env.example` to `.env.local`, then set:

```dotenv
LUDICORD_DISCORD_CLIENT_ID=your_application_id
LUDICORD_DISCORD_CLIENT_SECRET=your_oauth_secret
LUDICORD_SESSION_SECRET=a_random_secret_of_at_least_32_characters
LUDICORD_DISCORD_BOT_TOKEN=your_bot_token
LAVALINK_URL=your_node_hostname:443
LAVALINK_PASSWORD=your_node_password
LAVALINK_SECURE=true
LAVATIFY_MODE=live
LUDICORD_DEV_FAKE_AUTH=false
```

Keep credentials in the local file. Add the application bot to the server with **View Channel, Connect and Speak** permissions. The bot uses the Guilds and Guild Voice States Gateway intents; privileged member/message intents are unnecessary. Launch the Activity from a normal server voice channel.

The Lavalink node must support current Discord voice connections and have YouTube Music and/or SoundCloud enabled. Lavalink 4.2+ supports Discord's DAVE voice protocol; this app's installed Shoukaku version sends the required channel ID.

## Run in Discord

```sh
npm install
npm run build
npm run start
cloudflared tunnel --url http://127.0.0.1:3216 --protocol http2 --no-autoupdate
```

Put the generated hostname in `LAVATIFY_PUBLIC_HOST`, then rebuild with `npm run build` and restart Lavatify: the production build includes the allowed-host list. In the Discord developer portal, enable Activities and set the URL Mapping prefix to `/`, with the tunnel hostname as the target, without `https://`. Reopen the Activity after changing the mapping. Quick Tunnel addresses change when the tunnel restarts.

Production serves the bundled client, which avoids thousands of development module requests over the tunnel. The bot starts with the server and joins voice when an authenticated participant opens the room. One bot can occupy only one voice channel per server at a time.

### Multiple music bots

Keep the primary Activity credentials and `LUDICORD_DISCORD_BOT_TOKEN`. Add additional **distinct bot accounts** in the private `.env.local` file:

```dotenv
LAVATIFY_EXTRA_BOT_TOKENS=["SECOND_BOT_TOKEN","THIRD_BOT_TOKEN"]
```

Create each secondary bot in the Discord developer portal and invite it to the servers that need concurrent rooms, with **View Channel, Connect and Speak** permissions. Secondary bots need no Activity URL Mapping or OAuth client secret. Every music bot connects to the configured Lavalink node with its own bot user ID. Restart the Activity after changing tokens; up to 20 distinct bots are supported. Never put tokens in frontend configuration, account data or source control.

Opening a voice-room Activity reserves a suitable bot and joins it to that channel. Simultaneous joins cannot take the same bot in one server. Multiple windows in the same channel reuse its reservation. A bot may independently serve one channel in each of several servers. Inaccessible, unavailable and externally occupied bots are skipped; a reserved bot is never moved to serve another channel. If all bots are busy, the room reports that and offers **Find available bot**. Additional capacity requires additional invited bots, not more tokens for the same account.

When the last human leaves voice, the room clears playback and releases its bot after the leave completes. Closing the Activity alone keeps a playing room alive. An idle or paused room with no Activity windows releases its bot after five minutes. Failed joins release unused reservations; failed disconnects retain reservations until cleanup succeeds. Pool reservations are local to one Lavatify server process, so run one process for these bot accounts. Startup logs show how many bots connected successfully; a failed spare does not stop healthy bots.

With the Activity stopped, `npm run check:bot` checks every configured bot's Gateway and Lavalink connection. Tests also simulate simultaneous rooms, duplicate joins, unavailable bots, pool exhaustion, release races and isolated playback/queue events. Real simultaneous audio testing needs at least two invited, configured bots and users in two accessible voice channels.

For a local UI preview, set `LAVATIFY_MODE=demo` and `LUDICORD_DEV_FAKE_AUTH=true`, supply local guild/channel IDs, and run `npm run dev`. Demo playback is silent and explicitly marked in the UI.

## Verification

```sh
npm test
npm run typecheck
npx ludicord routes
npx ludicord lint
npm run build
npm run check:bot
```

Tests cover room isolation, DJ permissions, concurrent queue changes, voting, automatic first-track playback, failure recovery, matching full recordings, voice-state compatibility, concurrent voice joins, full collection ordering, account isolation, atomic persistence, and album import validation.

For a real voice test, set `LAVATIFY_TEST_USER_ID` to the requesting account and run `npx tsx --env-file=.env.local scripts/check-playback.ts` (optionally followed by a song query). Stop the app's bot first so two instances do not control the same bot. The script joins only that user's existing voice channel, tests for 60 seconds, verifies connection and playback beyond 30 seconds, and disconnects. Without that user in voice it does not join a channel.

To verify automatic queue transitions, use `npx tsx --env-file=.env.local scripts/check-queue.ts` with the same test-user environment variable and the app's bot stopped. This uses isolated account data, seeks near each recording's end, checks two automatic transitions including a repeated queue entry, and verifies that an empty queue becomes idle. It reports a skipped test when the requesting account is absent from voice.

To verify player controls, use `npx tsx --env-file=.env.local scripts/check-controls.ts` under the same conditions. It uses real voice playback and an explicitly simulated unavailable entry to check that a rejected selection keeps the existing audio, controls never re-resolve it, and Next skips that entry and starts the following song. Preferences and library data are isolated from production accounts.

For playback that stops at about 25 seconds or a YouTube login-required error, see [the reproduced failure and node configuration guide](docs/node-playback.md). Run `npx tsx --env-file=.env.local scripts/check-node.ts` for read-only version, plugin and load diagnostics.

`scripts/youtube-oauth.mjs` provides `begin`/`poll` commands for the plugin's Google device login. After you authorize in your browser, it saves the refresh token and generates the complete node configuration privately under `.run/`; see [the OAuth instructions](docs/node-playback.md#capture-the-token-locally-and-generate-the-complete-node-configuration).

`scripts/check-ui.cjs` exercises artist → album browsing, album-only filtering, artwork and song selection at desktop/mobile sizes against a local preview on port 3217. It requires Playwright; `LAVATIFY_PLAYWRIGHT_PATH` can point to an existing installation.

`scripts/check-layout.cjs` checks ten desktop, compact and mobile viewports for scrolling, player overlap, reachable search, room dialog bounds, keyboard focus, and simulated Discord safe areas. Run it against the same isolated demo preview so UI checks do not alter a live room.

## Implementation

The server owns queues, playback, permissions and votes. Verified Ludicord sessions supply guild/channel/user identity; clients cannot choose a different room. Voice membership comes from current Gateway state, avoiding a REST lookup for every control.

Playback events are matched by their server-generated attempt tag and source/recording identity. Lavalink re-encodes tracks with their current position, so completion, recovery and REST progress checks do not depend on the encoded value staying identical to a search result. Repeated songs in an album advance independently; duplicate or late finish events cannot consume the next queue entry.

Next and natural completion skip up to three unavailable recordings per transition, retaining the rest of the queue. Connection or node configuration errors preserve the failing request for retry. A failed selection preserves the previous recording when it is still playing. Pause/resume, seek, volume, shuffle and repeat use the existing playback session; an old room error does not force them to search for or reload a recording.

Music metadata and search requests are cached. The image endpoint accepts only opaque keys registered by the server for an allowlist of image CDNs; it rejects redirects, active image formats and oversized responses. Tokens and encoded audio tracks never reach the browser.

Imported Spotify song covers use the exact track's public oEmbed thumbnail, with validated public player metadata as a fallback. Cover lookup does not require playable-song metadata or Spotify API credentials. Requests for the same song/image are coalesced, thumbnail lookups run with bounded concurrency, and successful metadata is cached for a day. Failed responses are not cached; the UI retries temporary failures twice and recovers expired image keys by stable track ID. Playlist covers are never substituted for individual song artwork. New Apple imports preserve the country in track IDs, and older saved Apple track IDs recover their country from their source link.

### International music discovery

Search automatically combines available music sources into one experience, with Songs, Artists and Albums filters. There are no catalogue or region selectors. Search in the artist's original language or their internationally used name. Provider credits distinguish artists with identical names. Artist filtering requires the provider's artist ID, so a name in a cover title does not establish ownership. Album pages play or queue the complete readable album in disc/track order.

Browse includes two real featured Lofi Girl collections: [Back to school](https://open.spotify.com/album/49s7rg9ucbGIgaLBUUYJPS) and [Secret Lair: beats to cast to](https://open.spotify.com/album/37VcLqNqI2fPvxC553WP2Z). Search “Lofi Girl,” “lofigirl,” or “ChilledCow” to find these releases alongside ordinary catalogue results. Their complete Spotify public track lists, original musician credits and covers are loaded without Spotify search credentials. Play or queue the full album even with a song filter active, or save it to your own library. Exact artist-name matches appear before similarly named artists. Featured metadata does not guarantee that every recording is playable on the connected node.

Apple uses the [official iTunes Search and Lookup API](https://performance-partners.apple.com/search-api). Search and artist lookup return at most 200 entries per query; refine a song/release name to reach other matches. These result sets are cached for ten minutes and paginated locally. A shared budget limits uncached Apple requests to 18 per minute. Other catalogues remain usable when one provider fails or reaches its request budget. Deezer uses its returned pagination cursors. Unified search uses the default Apple and Spotify market and preserves the market encoded in artist/album links; Deezer availability follows its API's catalogue.

Optional [official Spotify search](https://developer.spotify.com/documentation/web-api/reference/search) joins the unified results after setting `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` in the private server `.env.local` and restarting. It uses [Client Credentials](https://developer.spotify.com/documentation/web-api/tutorials/client-credentials-flow), with shared server-side token renewal and ten-result search pages compatible with current development-mode limits. Artist pages preserve collaborations by performer ID. Check [Spotify's current development-mode requirements](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide), including the app owner's Premium requirement; credentials alone do not grant unrestricted API access. Without credentials, the other search sources and public imports keep working.

`npx tsx scripts/check-catalogue.ts` performs read-only international catalogue, artist filtering and complete-album probes. `scripts/check-discovery.cjs` exercises Apple artist pagination/filtering, complete album playback and the queue on the isolated local demo preview; it does not alter a real Discord room.

No catalogue can guarantee every artist worldwide or a playable recording for every entry. These APIs supply music metadata and outbound provider links, never preview audio or a streaming subscription. The existing Lavalink recording matcher, availability errors and playback recovery remain responsible for full-song playback.

Account records are keyed by the verified Discord user ID. The server owns song metadata and import drafts; browsers cannot write another user's profile or inject audio URLs. Existing device-only likes are migrated after sign-in, and their local copy is removed only after a successful server save. Preferences initialize a new room for its first DJ; listeners do not overwrite a room's current settings.

`data/users.json` is private and git-ignored. Writes are serialized and use a temporary file followed by an atomic rename. Unreadable account data is preserved and reported instead of replaced with an empty file. Back up this directory when moving the backend. Artwork registrations are also retained so saved artwork works after restarts. The library supports 500 likes and 50 imported collections; albums support 200 songs, playlists and room queues support 500 songs. Existing saved albums require no migration. Playlists preserve repeated tracks and source order, and save snapshot notices with the account record.

Spotify imports read the public embed's structured album/playlist metadata and may fail if Spotify changes that format or hides a collection. Playlist completeness is not assumed: without an authoritative full-list count, the reviewed songs are saved as a public snapshot, and the UI states that other songs may be missing. Podcast episodes are skipped explicitly; malformed music entries reject the import. Artist credits normalize nonbreaking spaces. Track artwork can be recovered from its own public embed, without misusing a playlist cover as each song's cover. Public metadata is cached and requests for the same embed are coalesced.

Apple imports use the public iTunes lookup catalogue; Deezer imports read all album pages. Imports do not connect a streaming account, import private collections, download music, or play provider preview clips. Lavalink still resolves each full recording when played. A saved playlist is a snapshot; import/save the same link again to refresh its songs. Spotify's current official playlist-items API requires an authorized owner or collaborator ([reference](https://developer.spotify.com/documentation/web-api/reference/get-playlists-items)); a public snapshot does not claim to be a full account synchronization.

Queues and catalogue caches are process-local and reset when the server restarts. Use shared storage and one coordinated bot owner before running multiple replicas; the JSON account store assumes one server process. Saved song metadata remains available after a restart.

Recording searches retry temporary source/proxy failures up to twice with a short backoff. Empty results are not retried, and invalid node credentials need correction. Simultaneous requests for the same song share one search; a matching original from another source avoids further retries. Source failures preserve the queue instead of marking the song unavailable, and private server diagnostics identify the failed source without logging credentials.

[Ludicord documentation](https://github.com/mrcholer/ludicord/blob/main/docs/README.md) · [Lavalink API](https://lavalink.dev/api/rest) · [Deezer](https://www.deezer.com)


"# lavatify" 
