# Music stops at 25 seconds

## Confirmed on the configured node

On 7 October 2026, a real Discord voice test of Post Malone's **Sunflower (Spider-Man: Into the Spider-Verse)** reproduced two separate failures:

1. SoundCloud returned an identifier ending in `/preview/hls` but reported the full duration as 158,067 ms. Audio progressed to 24,780 ms and then stayed there through the 60-second test. Discord voice remained connected and Lavalink reported `paused: false`; no track-end/stuck event arrived during that window.
2. After excluding the preview, both matching YouTube recordings failed with `AllClientsFailedException` and `Client [WEB] failed: This video requires login.` This is a node/source failure. Deezer catalogue search and the Activity tunnel do not carry the voice audio.

The node reported Lavalink **4.2.2**, youtube-plugin **1.18.2**, and lavasrc-plugin **4.8.3**. Changing the Activity OAuth secret or Discord bot permissions does not address these source failures.

## Activity fixes

- Preview identifiers are rejected even when metadata advertises a full song.
- Source exceptions, stalled streams and premature completion try another matching full recording at the last confirmed position.
- A watchdog checks a connected, unpaused player whose position has not advanced for 15 seconds. Pauses are preserved.
- Recovery is bounded to five distinct recordings, keeps the same queue, and ignores stale events from a replaced song.
- Recordings that fail are avoided for ten minutes. Exhausted YouTube login failures appear as an actionable node error instead of claiming the song is playing.
- Logs contain source, position, end reason and sanitized exception details, without credentials or stream URLs.

## Node changes required

The supplied configuration already enables several streaming-capable YouTube clients and sets `lavalink.server.soundcloudFilterOutPreviewTracks: true`. That preview setting is valid in Lavalink 4.2.2. The operator confirmed this file was saved **without restarting the node**. The live node was still returning preview identifiers and reported over three days of uptime during diagnosis. Restart the node with the saved file first, then retest before applying any optional authentication changes. Do not assume changing a buffer value or adding more of the same clients fixes authentication.

The operator subsequently restarted the node, verified by uptime falling to 76 seconds. Retesting Sunflower still failed on both matching full YouTube recordings: `WEB`, `MWEB`, and `ANDROID_VR` reported login required, and `WEB_EMBEDDED_PLAYER` reported the video unavailable. A restart alone did not resolve the upstream restriction; authentication or another accessible full-recording source remains required. Successful full playback has not been claimed.

Inspect the existing `plugins.youtube` and `clientOptions` sections in the node's `application.yml`. [The baseline example](../config/lavalink-youtube.example.yml) provides the expected nesting while preserving your other node settings. `MUSIC` supports search, not playback; it must be paired with streaming-capable clients. Ensure playback has not been disabled for those clients.

The client list follows the [installed plugin's 1.18.2 documentation](https://github.com/lavalink-devs/youtube-source/blob/1.18.2/README.md#plugin). It is not a guaranteed cure for a YouTube IP/login restriction. If the node still reports login-required failures, its operator needs the plugin's documented authentication setup or an audio source that supplies accessible full recordings. The [available-clients table](https://github.com/lavalink-devs/youtube-source/blob/1.18.2/README.md#available-clients) identifies which clients support OAuth; enabling OAuth alongside a client that does not support it is insufficient. Authentication belongs on the node and is separate from Discord OAuth. Keep tokens in the node configuration.

For the documented OAuth path, merge [the OAuth patch](../config/lavalink-youtube-oauth.example.yml). It adds the OAuth-capable `TV` client and enables the node's device-login flow. Restart the node, complete the Google login shown in its console, and store the resulting refresh token privately on the node for future restarts. Use a dedicated account, following the plugin author's guidance. Do not leave `skipInitialization: true` enabled without an existing valid refresh token. This remains subject to source availability and upstream restrictions; the configuration is prepared but has not been applied to the remote host.

### Capture the token locally and generate the complete node configuration

The optional helper uses the exact device-login OAuth client from youtube-plugin 1.18.2. Google authorization is completed by the account owner in a regular browser; no Google password is entered into Lavatify.

```powershell
node --env-file=.env.local scripts/youtube-oauth.mjs begin
node --env-file=.env.local scripts/youtube-oauth.mjs poll --apply-node
```

Open the verification URL printed by `begin`, enter its user code, and complete authorization. `poll` respects Google's polling interval and expiry. After authorization it saves the refresh token privately in `.run/youtube-oauth/token.json` and generates `.run/lavalink/application.yml` using the current Lavalink password and the settings supplied by the operator. The complete file adds `TV`, enables OAuth, and sets `skipInitialization: true` only alongside the received refresh token. The script never prints the refresh/access token or configuration contents.

`--apply-node` also attempts the plugin's authenticated runtime OAuth update endpoint. Its status is reported without credentials. If the endpoint is unavailable (the current host returned HTTP 503), upload the generated `application.yml` to the node's existing configuration location and restart the node. Even a successful runtime token update cannot add `TV` to an already-loaded client list; the file still needs to be applied if that client is missing. All generated credentials/configuration are in the git-ignored `.run` folder and must not be published.

```powershell
node --env-file=.env.local scripts/youtube-oauth.mjs status
```

If the user code expires, run `begin` again and start a fresh `poll` process. Keep only one poller for each device login.

No node configuration has been modified remotely: the provided Lavalink REST credentials grant music API access, not access to the host's configuration file or service manager.

## Verify after restarting the node

### OAuth succeeds but TVHTML5 says “The page needs to be reloaded”

The operator applied the OAuth file and restarted the node, but live Believer and Sunflower requests still failed on youtube-plugin 1.18.2. Logs explicitly reported `Client [TVHTML5] failed: The page needs to be reloaded` followed by login-required failures from the non-OAuth clients. Repeating Google login does not address that TV client defect.

Upstream [fix #233](https://github.com/lavalink-devs/youtube-source/pull/233) is merged. The complete configuration template now pins the official published snapshot `f45bbb7aebfcbc1c553769e04af6cd43afa8b7c3`, which contains that fix and content-length recovery. Its artifact was verified at the official Maven repository. Regenerate the private file with `node --env-file=.env.local scripts/youtube-oauth.mjs config`, upload it, and restart the node. Preserve the existing refresh token; no new Google login is needed. Confirm the new plugin version in `/v4/info` before testing. This remains a snapshot, so return to a stable release once one includes these fixes.

Lavatify now searches both YouTube Music and ordinary YouTube for official-channel recordings, requires matching artist metadata or ISRC, and excludes unrequested tribute, instrumental, live, remix and other alternate versions. An artist name embedded in a fan upload title no longer proves recording identity. Unavailable original audio produces an error rather than a substituted cover. Manual retries are allowed after source repairs, and reconnecting to the node clears cached failures.

### TV OAuth works, but “Must find sig function from script” remains

The first real Sunflower test on the fixed snapshot reached signature processing, then failed on player script `f2999a12`. All three original recordings were affected. This is a different failure from OAuth or the TV user-agent issue. Lavatify reports signature-decoder failure separately rather than misleadingly requesting another Google login.

The complete configuration now includes the [yt-cipher maintainer's documented public service](https://github.com/kikkia/yt-cipher#lavalink) at `https://cipher.kikkia.dev/`. Its `/get_sts` and `/decrypt_signature` endpoints returned HTTP 200 for that player script during setup. It receives player-script/cipher data, not the Google refresh token or Discord credentials. Upload the regenerated configuration and restart the node. The public service has a documented rate limit and no uptime guarantee; self-host yt-cipher for a production deployment. A successful cipher probe does not substitute for the full voice playback test.

### Confirmed voice results after the operator applied both node fixes

On 2026-10-07, the requesting account's existing Discord voice channel was used for two separate 60-second checks. Sunflower by Post Malone (`z9VMaLxg9Ok`) advanced to 57,900 ms; Believer by Imagine Dragons (`Kx7B-XvmFtE`) advanced to 57,660 ms. Both players remained voice-connected and unpaused, with no source exceptions, early stops or substituted recordings. The test stopped each recording and restored the normal Activity/bot process afterward. This verifies these recordings beyond the reported 25-second cutoff; it does not guarantee every catalogue entry is available or that a public cipher service will always be online.

### Catalogue matches and collaborations

Dracula (with JENNIE) was rejected because the catalogue uses `with` and YouTube Music uses `feat.`. The app now normalizes those credits while rejecting the solo Dracula recording. Song details supply authoritative contributor credits before resolution, so Alone, Pt. II can match a recording attributed to collaborator Ava Max. Exact normalized titles prevent Alone from being replaced by Better Off (Alone, Pt. III); preview and alternate-version checks remain enforced.

After this app change, three separate 60-second voice checks on 2026-10-07 passed: Dracula (with JENNIE), `DXO288FnB-A`, reached 58,680 ms; Alone, `aZwklvDdaVw`, reached 59,120 ms; Alone, Pt. II, `ciwx8yJPX54`, reached 55,080 ms. All remained connected and unpaused, without recovery or early-stop events. These matching failures required an app update, not another node configuration change.

```powershell
npx tsx --env-file=.env.local scripts/check-node.ts
```

For a real voice test, stop the Activity's bot instance first, keep the requesting account in its server voice channel, and run:

```powershell
$env:LAVATIFY_TEST_USER_ID='your_discord_user_id'
$env:LAVATIFY_TEST_SECONDS='60'
npx tsx --env-file=.env.local scripts/check-playback.ts 'Post Malone Sunflower'
```

The test requires playback to stay connected and advance beyond 30 seconds; a track-start event alone does not pass. It joins only that account's existing channel and disconnects afterwards. Restart the Activity when the test finishes.
