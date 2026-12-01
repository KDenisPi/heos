# HEOS Home Controller – Specification

Nov 20, 2026 · Denis

## 1. Goal and scope

This is a local-only controller for the HEOS devices at home. It replaces the unreliable Denon HEOS app for daily use: discovery, power, input and volume, queue and playlist management, DLNA browsing and Amazon Music. Nothing depends on Denon's cloud for control.

**Devices in scope**

- Marantz PM7000N (primary target)
- Any other HEOS device found on the LAN (same CLI, port 1255)

**Clients**

| Phase | Client | Viewport | Notes |
| --- | --- | --- | --- |
| 1 | Samsung Android tablet | 1920 x 1200 (1280 x 800 dp) | Primary, wall or couch use; landscape and portrait |
| 2 | Android smartphone | ~412 x 915 dp, portrait | Same web app, phone layout; portrait only (locked in the installed PWA) |

**Out of scope for v1**

- A Raspberry Pi 4 touchscreen client (dropped: a second tablet serves that purpose)
- Initial Wi-Fi onboarding and firmware installation: done on the amp's front panel (see F8.5)
- Multi-room grouping UI (the API supports it; it can come later)
- Not planned: LAN-only by design (no access from outside the home network)
- Streaming services other than Amazon Music (the only one in use today); the source layer stays generic so a lossless service can be added later (F6.5)

## 2. Architecture overview

The system is a local service on the home network with a web client (PWA). All logic and state live in the service; the clients only display and send commands.

- **Service:** `heos-home` on a Raspberry Pi (Pi 3 Model B in production). It owns the single HEOS CLI connection, receives all change events, runs discovery and power control, and stores settings in JSON files and playlists as M3U8 files (section 5).
- **Clients:** the Samsung tablet and the phone run the same PWA in the browser, installed to the home screen. They hold no state and talk only to the service, over REST + WebSocket.
- **Integrations:** the same API can later feed MCP, MQTT or Home Assistant.
- **Availability:** the service runs under systemd with `Restart=always` on the always-on Pi; clients show an offline banner and reconnect when it comes back.
- **Native wrapper (optional, later):** a TWA or Capacitor shell around the PWA, if a launcher icon or kiosk features are needed.

Components, ports and data flow are in section 3.

## 3. System architecture

One Python service on the Pi holds the only HEOS connection, stores all state, and serves the web UI. Clients only talk to that service.

![System architecture](heos-architecture.png)

Same diagram as Mermaid (renders on GitHub, GitLab, Obsidian, VS Code):

```mermaid
flowchart TB
  subgraph Clients
    T["Samsung Tab · PWA<br/>primary, 1920 x 1200"]
    P["Android phone · PWA<br/>phase 2"]
  end
  subgraph S["heos-home service · Raspberry Pi · Python asyncio"]
    API["API layer<br/>FastAPI: REST /api/v1, WebSocket /ws,<br/>serves the PWA; SSDP discovery"]
    PL["Player service<br/>queue, sort, inputs<br/>volume, now playing"]
    CLI["HEOS CLI client<br/>1 socket :1255<br/>heartbeat, events"]
    PW["Power drivers<br/>UPnP ACT :60006<br/>state poll 30 s"]
    ST["Playlist store<br/>M3U8 files<br/>config.json"]
    API --> PL
    API --> CLI
    API --> PW
    API --> ST
  end
  T -->|REST + WebSocket| API
  P -->|REST + WebSocket| API
  CLI -->|TCP 1255, JSON| AMP["Marantz PM7000N<br/>HEOS CLI :1255<br/>+ UPnP ACT power :60006"]
  DLNA["DLNA servers<br/>NAS / PC media<br/>UPnP AV"] -->|UPnP| AMP
  AM["Amazon Music<br/>cloud service<br/>login kept in HEOS account"] -->|amp streams directly from Amazon| AMP
  style CLI stroke-width:2px
```

The amp fetches media itself, from DLNA servers and from Amazon using the Amazon login stored in the HEOS account. The service only tells it what to play, so audio never passes through the Pi.

| Link | Protocol | Port |
| --- | --- | --- |
| Client to service | HTTP REST + WebSocket | 8080 (LAN) |
| Service to HEOS device | HEOS CLI, ASCII + `\r\n`, JSON responses | TCP 1255 |
| Discovery | SSDP M-SEARCH | UDP 1900 multicast |
| Power on/off and power state | UPnP SOAP, ACT service (`GetDevicePowerState` / `SetDevicePowerState`) | TCP 60006 |

## 4. Functional requirements

Priority: **M** = must (v1), **S** = should (v1 if time allows), **C** = could (later).

### F1. Device discovery

| ID | Requirement | Pri |
| --- | --- | --- |
| F1.1 | Discover HEOS devices by SSDP M-SEARCH, `ST: urn:schemas-denon-com:device:ACT-Denon:1`, at service startup | M |
| F1.2 | Allow a manual IP per device as an override (for when multicast fails) | M |
| F1.3 | Hold one CLI connection to one device; `player/get_players` returns all players and their `pid` | M |
| F1.4 | Show a device list: name, model, IP, firmware, online/offline, network (wired/wifi) | M |
| F1.5 | Re-discover on request: a "Re-discover" button on the Devices screen (`POST /devices/discover`), used after a device IP change or reboot | S |

### F2. Power on/off

| ID | Requirement | Pri |
| --- | --- | --- |
| F2.1 | Power on and to standby through the UPnP ACT service the HEOS app uses (`SetDevicePowerState` ON/OFF, port 60006; verified on PM7000N, see section 9). Gentle: a request for the current state does nothing, and switches are at least 10 s apart | M |
| F2.3 | Wake by starting playback / `play_input` when the amp is in network standby | S |
| F2.4 | Show power state (`on` / `standby` / `unknown`) from `GetDevicePowerState`: read at connect, polled every 30 s, re-read when a HEOS volume event hints at a change. The HEOS CLI itself answers in standby, so CLI reachability is not power state | M |
| F2.5 | Pluggable power driver per device: `auto` (default: `upnp_act` if the device answers it), `upnp_act`, `none`. Telnet port 23 (`PW?`, `PWON`, `PWSTANDBY`) is a possible fallback driver | S |

### F3. Player and queue

| ID | Requirement | Pri |
| --- | --- | --- |
| F3.1 | Transport: play, pause, stop, next, previous; shuffle and repeat | M |
| F3.2 | Volume slider, − / + step buttons (step 1, 2 or 5), mute. A maximum volume set in Settings (default 50) caps every volume change made through the service; the slider ends at it. The amp's remote and the official app are not limited | M |
| F3.3 | Input select: phono, CD, line, optical 1/2, coax; list read from the device, not hard-coded | M |
| F3.4 | Now playing: title, artist, album, cover art, source, progress bar (from `player_now_playing_progress` events) | M |
| F3.4a | Stream format of the current track: codec, bitrate, sample rate, bit depth. Not in the HEOS CLI; read from the amp's UPnP AVTransport `GetPositionInfo` (port 60006) a moment after each track change and on play. Shown next to the progress bar while playing or paused, not for external inputs | S |
| F3.5 | Show the current HEOS queue; remove items; move items (`player/move_queue_item`); clear | M |
| F3.6 | Add items from any source to the queue: play now, play next, add to end, replace and play (`add_to_queue` aid 1–4) | M |
| F3.7 | Sort the queue by rule: title, artist, album, random; ascending/descending; ties keep their current order (album tracks stay in sequence). Runs on the server as single-item `move_queue_item` calls, moving only items outside the longest already-ordered run. Track number, duration and date added are not possible: `get_queue` does not report them, and clear + re-add is not possible because queue items carry no source id | M |
| F3.8 | Multi-select in the queue for bulk remove/move | S |

### F4. Local playlists

| ID | Requirement | Pri |
| --- | --- | --- |
| F4.1 | Save the current queue as a named local playlist, stored on the server; the only question asked is the name (a clash is reported in the dialog). The HEOS queue has no source id, so each track's sid + container is taken from what this service queued (remembered in `cache/track-sources.json`) or traced through its `album_id` container on the DLNA servers; tracks that cannot be traced are saved but marked unresolved | M |
| F4.2 | List, rename, duplicate, delete local playlists | M |
| F4.3 | Load a playlist: add and play, replace queue and play, add to end (append). Unresolved tracks are skipped and counted. The PM7000N acknowledges an add in ~80 ms but applies it ~1 s later, rejects more than ~14 pending adds (eid 9), and holds queue reads until single adds are applied (a whole-container add does not). So the load appends everything at the end (whole containers in one command when the playlist holds all their tracks, other tracks paced at 1 s and retried), waits for the queue count, puts the block into playlist order with the fewest moves, then moves it after the current track and plays (add and play) or plays track 1 (replace). Queue events are held back until it is done. Measured: 48 tracks of one NAS container in another order, 1 add + 12 moves, 6.9 s | M |
| F4.4 | Edit a playlist without playing it: add, remove, reorder, sort by rule | S |
| F4.5 | Import / export: playlists are already .m3u8 files; download or upload them from the UI | S |
| F4.6 | Mark items that cannot be resolved any more (DLNA file gone, streaming ID expired, or source never traced); offer re-match by title/artist search. v1: marked and skipped; re-match later (the NAS in use has no search) | S |
| F4.7 | Optionally also save to HEOS (`player/save_queue`) | C |

### F5. DLNA / UPnP media servers

| ID | Requirement | Pri |
| --- | --- | --- |
| F5.1 | List DLNA servers the HEOS device sees (`browse/browse?sid=1024`, "Local Music", lists each server with its own sid) | M |
| F5.2 | Browse containers page by page (`browse/browse` with `range`), breadcrumb navigation | M |
| F5.3 | Play or queue a single track (`cid` + `mid`), a folder, or a whole container (`add_to_queue` with `cid`). A folder holding tracks is listed as `playable: no` by its parent, but browsing it returns option 21 "Playable Container"; that option decides whether "Play all" is offered | M |
| F5.4 | Search within a server, where the server supports it (`browse/search`). The NAS in use answers every search with eid 12, so the UI falls back to filtering the loaded folder | S |
| F5.5 | Server-side cache of browse results (TTL 10 min) to make the UI fast | S |
| F5.6 | Recursive add of a folder tree (server walks it, queues in batches) | C |
| F5.7 | Folder shortcuts: pin favourite folders per server, and reopen at the last browsed folder | S |

Navigation is folder-based, through the standard DLNA browse the HEOS CLI exposes. The music is already organized by folder on the server, so no server-specific tag indexing is needed. On the NAS in use the path is server → Music → Folder → share (e.g. `music`) → folders; Music also offers the server's own views (Songs, Artist, Album, Genre, …), which stay browsable. Pages take 30–110 ms on the PM7000N.

### F6. External services: Amazon Music

| ID | Requirement | Pri |
| --- | --- | --- |
| F6.1 | Amazon Music, played by the HEOS device. The Amazon login is entered once in the official app and stored in the HEOS account (its "keychain" of service logins); the device must be signed in to that HEOS account (F7). Our app never handles Amazon credentials | M |
| F6.2 | Browse what the CLI exposes for Amazon: Playlists, Prime Stations, Charts, Recommended, New, My Music (Playlists, Artists, Albums, Tracks, Genres, Purchased). The root's upsell entry fails with "User account error" and is hidden. Search: not available (no criteria; `browse/search` answers eid 12) | M |
| F6.3 | Play and queue Amazon items. Catalog albums, playlists and stations are single `station` items (`…/#chunk`): they play with `browse/play_stream` and replace what is playing; they cannot be queued. "My Music" albums are containers of tracks: tracks queue like DLNA tracks, and the album's cid queues the whole album in one command. If the amp ever rejects a container, its tracks are added one by one | M |
| F6.4 | HEOS Favorites (sid 1028): list, play with `browse/play_preset` (position read fresh before playing), add a station / Amazon album / playlist from Source or the playing station from Playing (`set_service_option` option 19), remove (option 20). Favorites live in the HEOS account, so the official app sees the same list; the amp sends no event when they change, so the app refreshes after its own changes and other changes appear within the cache time or on reload | S |
| F6.5 | Generic source layer: the Source screen lists HEOS Favorites, every available `music_service` and the DLNA servers; each item carries `play` = `queue` / `stream` / `favorite`, so adding a second service is configuration, not new code | M |
| F6.6 | Service sign-in state. Streaming logins (Amazon) live in the HEOS account, so the amp needs only to be signed in to it; there is no Amazon login in this app or in the CLI. A service seen available once is remembered (`state.json`) and, when `get_music_sources` reports it unavailable, shown greyed out on the Source screen with the reason: HEOS account signed out (link to Settings; F7.3 signs in again) or the service login in the account expired (re-link in the HEOS app). Browse, play, queue, Favorites and playlist loads on it answer 409 `service_unavailable` with that reason, before anything changes on the amp. Services never linked stay hidden. The screen refreshes on `sources_changed` and on HEOS sign-in / sign-out | S |
| F6.6 | Candidate lossless service for classical, not chosen yet. HEOS supports Qobuz natively and through Qobuz Connect (since 2025), plus TIDAL and Deezer | C |

Amazon is only available through the HEOS device's own integration; the app never talks to Amazon directly. What the CLI offers for Amazon was measured on the PM7000N (F6.2, F6.3, R2).

### F7. HEOS account

| ID | Requirement | Pri |
| --- | --- | --- |
| F7.1 | Show sign-in state (`system/check_account`) | M |
| F7.2 | Sign in / out from Settings (`system/sign_in`, `system/sign_out`). Optional "Remember": credentials stored encrypted on the server (Fernet, `secrets.json` mode 600, key in `/etc/heos-home/key` mode 600), never in the browser, never logged. Signing out in the app forgets them. While the amp is already signed in, Settings can still save (or change) the password; the service signs in again with it, so the amp checks it before it is stored. Finding (PM7000N fw 3.139.175, 2026-12-01): the CLI `system/sign_in` refused a correct password (eid 6) for an account that signs in with the HEOS app's browser login, whatever the characters; so on eid 6 the card says that newer HEOS accounts can only be signed in with the HEOS app. The card shows the amp's sign-in only. A "Denon account page" button opens `https://www.denon.com/en-us/login?rurl=1` in the external browser for account management; that website session is independent of the amp (signing out there leaves the amp signed in), so the card says to sign the amp in with the HEOS app. The CLI form is behind "Sign in through the amp". Password fields have "Show password"; a saved password is never sent back to the browser. The password controls (CLI sign-in, save on server) are behind an "Advanced" link | M |
| F7.3 | Re-sign-in automatically after a device reboot (on reconnect) or after a sign-out by another app (`event/user_changed`), at most once a minute; a rejected password (eid 6/10) stops the retries and is shown in Settings | S |

### F8. Device settings and information

The HEOS CLI only reads device information. Network settings live in the amp itself: in its front-panel Setup menu, and in the settings page the official app shows. That page looks like the amp's own web UI, served by the device and embedded by the app.

| ID | Requirement | Pri |
| --- | --- | --- |
| F8.1 | Device info page: name, model, firmware version, IP, network (wired/wifi), serial, from `player/get_player_info` | M |
| F8.2 | Firmware: show the installed version; check for an update (`player/check_update`, if this model supports it); show how to install it from the front panel (Setup → General → Firmware) | S |
| F8.3 | Native settings page: the amp's own settings UI (the one the HEOS app embeds) is `https://<amp-ip>/settings/` (PM7000N fw 3.139.175; self-signed certificate, no login; http redirects there, other paths are 403). Devices shows a button that opens it in the default browser (on an installed Android PWA through an `intent:` URL, so it leaves the in-app tab) and a "Copy link" button. No proxy: settings are changed on the amp's page itself | S |
| F8.4 | Network information, read-only, from the page's own API `GET /ajax/get_config?type=N`: interface (Wi-Fi / Ethernet), SSID and security mode, IP, DHCP or manual, gateway, DNS, Wi-Fi state, CLI port switch. Only types 6, 7, 11, 34, 35 are ever read (10 = Wi-Fi passphrase and 26 = AirPlay password are never requested). Writing (`POST /ajax/set_config`) is not done by this app | S |
| F8.6 | Connection diagnosis: when the HEOS CLI stays unreachable for 8 s, the service reads the amp's page. "Enable CLI Port" off (types 34/35) → error banner telling to switch it on, with the button to the page; page not answering either → "amp does not answer at all" with the factory-reset hint (Ethernet cable, or the HEOS app). Pushed as `diagnosis` event and in the snapshot; cleared on reconnect | S |
| F8.5 | Help panel for front-panel-only tasks: Wi-Fi join (Wi-Fi scan, WPS, Apple WAC), DHCP/static IP, network reset | S |

Recommended network setup: wired Ethernet, DHCP reservation on the router, Network Control = On.

## 5. Data model and storage

There is no database. Settings live in JSON files and each playlist is its own M3U8 file, so everything can be read, edited, backed up and copied with ordinary tools.

```text
/var/lib/heos-home/
├── config.json      # devices, power drivers, settings, folder shortcuts
├── state.json       # last browsed folder per server, last used device
├── secrets.json     # HEOS credentials, encrypted, mode 600
└── playlists/
    ├── evening-jazz.m3u8
    └── bach-cantatas.m3u8
```

**config.json**

```json
{
  "version": 2,
  "default_pid": -1234,
  "devices": [
    {"pid": -1234, "name": "Living room", "model": "Marantz PM7000N",
     "ip": "192.168.1.50", "ip_override": null,
     "power": {"driver": "auto", "config": {}}}
  ],
  "volume": {"max": 50, "step": 1},
  "folder_shortcuts": [
    {"name": "Classical", "sid": 1, "cid": "64$1$3"}
  ],
  "ui": {"theme": "dark"}
}
```

**Playlist format: extended M3U8 (UTF-8)**, one file per playlist:

```text
#EXTM3U
#PLAYLIST:Bach Cantatas
#EXTINF:-1,J.S. Bach - Cantata BWV 140: I. Chorus
#EXTALB:Cantatas Vol. 1
#EXTART:J.S. Bach
#EXTHEOS:{"sid":1,"cid":"64$1$3","mid":"64$1$3$7","title":"Cantata BWV 140: I. Chorus","artist":"J.S. Bach","album":"Cantatas Vol. 1"}
heos://1/64%241%243/64%241%243%247
```

- `#EXTINF` / `#EXTALB` / `#PLAYLIST` are standard extended-M3U tags, so any text editor or M3U tool shows the list correctly.
- `#EXTHEOS` holds the HEOS IDs needed to queue the item; other tools ignore unknown `#` lines.
- The location line is a `heos://` URI. The HEOS CLI does not expose the DLNA file path or URL, so other players can read the list but cannot play it directly.
- Title, artist and album are stored with each item, so an item whose ID no longer resolves can still be shown and re-matched (F4.6). The HEOS queue reports no durations, so `#EXTINF` carries -1.
- An item whose source could not be traced is written with `heos://unresolved/<mid>` and skipped when loading.

**Rules**

- File name = slug of the playlist name; the display name comes from `#PLAYLIST`. Rename = rewrite the tag + rename the file.
- Every write is atomic: write a temp file, fsync, rename. The service is the only writer while it runs.
- The service scans `playlists/` at startup and on request, so files copied in by hand appear in the app.
- Backup = copy the whole `/var/lib/heos-home/` folder.

## 6. Backend API

REST handles commands and queries, and one WebSocket pushes state. Base path `/api/v1`, JSON, OpenAPI generated by FastAPI at `/docs`.

| Method | Path | Purpose | Req |
| --- | --- | --- | --- |
| GET | `/devices` | List devices + state | F1.4 |
| POST | `/devices/discover` | Force rediscovery | F1.1, F1.5 |
| PATCH | `/devices/{pid}` | IP override, power driver config | F1.2, F2.5 |
| GET | `/devices/{pid}/power` | Read power state now ("Test power") | F2.4 |
| POST | `/devices/{pid}/power` | `{"state":"on"\|"off"}`; 429 if switched < 10 s ago | F2.1 |
| GET | `/players/{pid}/state` | Play state, volume, mute, input, now playing | F3 |
| POST | `/players/{pid}/transport` | `{"action":"play\|pause\|stop\|next\|prev"}` | F3.1 |
| PUT | `/players/{pid}/volume` | `{"level":0-100}` or `{"step":±n}`; capped at the maximum, answer has `max` and `limited` | F3.2 |
| GET/PATCH | `/settings` | `{"volume_max":1-100,"volume_step":1-10}` (default 50 / 1); pushed as `settings` events | F3.2 |
| PUT | `/players/{pid}/mute` | `{"state":true}` | F3.2 |
| PUT | `/players/{pid}/play-mode` | `{"shuffle":…,"repeat":…}` | F3.1 |
| GET | `/players/{pid}/inputs` | Available inputs | F3.3 |
| PUT | `/players/{pid}/input` | `{"input":"inputs/phono"}` | F3.3 |
| GET | `/players/{pid}/queue` | Current queue | F3.5 |
| POST | `/players/{pid}/queue` | Add items `{"items":[…],"mode":"now\|next\|end\|replace"}` | F3.6 |
| DELETE | `/players/{pid}/queue` | Remove `{"qids":[…]}` or clear all | F3.5 |
| POST | `/players/{pid}/queue/move` | `{"qids":[…],"to":n}` | F3.5 |
| POST | `/players/{pid}/queue/sort` | `{"by":"title\|artist\|album\|random","order":"asc\|desc"}`; progress as `queue_sort` events | F3.7 |
| GET | `/sources` | Music sources incl. DLNA servers, Amazon | F5.1, F6 |
| GET | `/library/servers` | DLNA servers | F5.1 |
| GET | `/library/sources` | Library home: Favorites, streaming services, DLNA servers; unavailable known services with `available: false`, `reason`, `message` | F6.5, F6.6 |
| POST | `/players/{pid}/play-stream` | `{sid, mid, name}`: play an Amazon album/playlist/station | F6.3 |
| POST | `/players/{pid}/play-favorite` | `{mid}`: play a HEOS Favorite | F6.4 |
| GET/POST/DELETE | `/favorites` | Favorite media ids; add `{sid, mid, name}`; remove `?mid=` | F6.4 |
| POST | `/players/{pid}/favorite-now-playing` | Add the playing station to HEOS Favorites | F6.4 |
| GET | `/sources/{sid}/browse?cid=&start=&count=&refresh=` | Browse a container; `playable` = the container can be queued whole | F5.2, F5.5 |
| GET | `/sources/{sid}/search?q=&criteria=` | Search; 501 if the server does not support it | F5.4, F6.2 |
| GET | `/sources/{sid}/search-criteria` | Search criteria (scid) | F5.4 |
| GET/POST/DELETE | `/library/shortcuts[/{id}]` | Pinned folders | F5.7 |
| GET/PUT | `/library/last-folder/{sid}` | Last browsed folder per server | F5.7 |
| GET/POST | `/playlists` | List / create; `{"name":…,"from_queue":pid}` saves the current queue (409 if the name exists) | F4.1–F4.2 |
| POST | `/playlists/{id}/duplicate`, `/playlists/{id}/sort` | Duplicate; sort by title/artist/album/random | F4.2, F4.4 |
| POST | `/playlists/import` | Upload an .m3u8 file (request body) | F4.5 |
| GET/PATCH/DELETE | `/playlists/{id}` | Read, rename, edit items, delete | F4.2, F4.4 |
| POST | `/playlists/{id}/load` | `{"pid":…,"mode":"now\|replace\|end"}` (`append` = `end`); progress as `playlist_load` events | F4.3 |
| GET | `/playlists/{id}/export` | Download the .m3u8 file | F4.5 |
| GET | `/account` | Status: signed in, user, password saved, auto sign-in, last error | F7.1 |
| POST | `/account/sign-in`, `/account/sign-out` | `{username, password, remember}`; 401 with the amp's reason | F7.2 |
| DELETE | `/account/credentials` | Forget the saved password, stay signed in | F7.3 |
| GET | `/health` | Liveness + CLI connection state | NFR |

Device settings endpoints (F8):

| Method | Path | Purpose | Req |
| --- | --- | --- | --- |
| GET | `/devices/{pid}/info` | Model, firmware, IP, network, serial | F8.1 |
| GET | `/devices/{pid}/firmware` | Installed version + update available | F8.2 |
| GET | `/devices/{pid}/network` | Network details from the amp's own settings page (read-only) and its `settings_url`; 502 if the page does not answer | F8.3, F8.4 |

**WebSocket `/api/v1/ws`** pushes typed events. Clients never poll:

```json
{"type":"player_state",   "pid":-1234, "data":{"state":"play"}}
{"type":"volume",         "pid":-1234, "data":{"level":28,"mute":false}}
{"type":"now_playing",    "pid":-1234, "data":{"song":"…","artist":"…","image_url":"…"}}
{"type":"progress",       "pid":-1234, "data":{"cur_pos":81000,"duration":240000}}
{"type":"queue_changed",  "pid":-1234}
{"type":"power",          "pid":-1234, "data":{"state":"standby"}}
{"type":"device_online" | "device_offline", "pid":-1234}
```

The events map one-to-one to HEOS change events (`event/player_state_changed`, `event/player_volume_changed`, `event/player_now_playing_changed`, `event/player_now_playing_progress`, `event/player_queue_changed`, `event/players_changed`).

## 7. UI / UX

The primary layout is tablet landscape (1920 x 1200 px, about 1280 x 800 dp at the Tab's density). It is a navigation rail plus one view at a time. Playback is a view of its own ("Playing"), not a permanent panel, so every other screen gets the full width and the same structure works on a phone. Style: Material 3 (Android-native look), dark theme default, light optional, large touch targets (min 48 dp).

**Tablet layout (landscape)**

| Pane | Width | Content |
| --- | --- | --- |
| Left rail | 80 dp | Device switcher (each device listed with its own power button and state), nav icons: Playing, Queue, Source, Playlists, Inputs, Devices, Settings |
| Main | flexible | Current view, one column each. Playing: now playing (cover, title, transport, progress, volume). Queue: the current HEOS queue. Others: Source (DLNA / Amazon / Favorites), playlist editor, inputs grid, devices, settings |

**Screens**

1. **Playing** (nav item, start screen): large cover art, transport, a seek bar that only displays progress (HEOS has no seek command), volume slider with − / + and mute, shuffle/repeat.
1a. **Queue** (nav item): the current HEOS queue on its own screen: tap to play an item, drag to reorder, remove, clear, a sort menu and "Save as playlist". Playing and Queue are separate screens so each is a single column, ready for the phone layout.
2. **Source / Browse:** the list of media servers and streaming services (each DLNA server, Amazon Music, HEOS Favorites) and pinned folders, then a list of containers with a breadcrumb. Selecting never plays anything by itself: tapping a track selects it, tapping a folder opens it, and a folder's radio selects the folder. An action bar applies to the selected item, or to the whole open folder when nothing is selected: **Add and play**, **Replace queue and play**, **Add to end of queue** (later also Add to playlist…).
3. **Search:** one box per source, results grouped by type (artist / album / track).
4. **Playlists:** list of local playlists with item count and duration. Detail view supports inline editing, sort, load (replace/append), export.
5. **Inputs:** a large-tile grid (Phono, CD, Line, Optical 1, Optical 2, Coax, Network). One tap switches input and powers on if the amp is in standby.
6. **Devices:** discovered devices, "Re-discover" button, status, a power button per device, IP override, power driver config, "Test power", device info and firmware, "Open native settings" (F8).

Power is always per device: there is no app-wide power button, since each HEOS device has its own power state.
7. **Settings:** HEOS account sign-in, theme, default device, backup/restore of config and playlists, about/version.

**Phone layout:** a device whose shortest screen side is under 600 dp is a phone (tablets keep the rail in both orientations). Phones are portrait only: the installed PWA locks the orientation, a browser tab turned sideways shows "turn your phone upright". Layout: top bar with the device switcher (per-device power) and Devices / Settings buttons, the current screen, a mini-player bar (cover, title, play/pause, next; tap opens Playing; hidden on Playing) and bottom navigation (Playing · Queue · Source · Playlists · Inputs). On the phone, Playing fits the screen without scrolling: the cover shrinks to the space left above the title, progress, transport and volume.

**Interaction rules**

- Optimistic UI: update the slider or state immediately, then reconcile with the WebSocket event
- Volume slider: send at most every 150 ms while dragging (throttle), always send the final value. On phones a touch on the bar does nothing; only dragging the handle (or − / +) changes the volume, so a near-miss on the bottom navigation or a swipe cannot make it jump
- Offline banner when the WebSocket drops; reconnect automatically with backoff
- PWA: installable, full-screen, screen-wake lock option for wall-mounted use

## 8. Non-functional requirements

| Area | Requirement |
| --- | --- |
| Latency | UI action to amp response < 300 ms on LAN; event to UI update < 200 ms |
| Reliability | CLI socket auto-reconnect with exponential backoff (1 s to 30 s); `heart_beat` every 30 s; re-register for change events after reconnect |
| Concurrency | One CLI connection owned by the server; HEOS commands serialized per connection (responses are matched by command name; "command under process" handled) |
| Startup | Service ready < 10 s after boot; systemd unit with `Restart=always` |
| Security | LAN only, bound to the home subnet; optional shared PIN / token for write actions; HEOS credentials encrypted at rest (key from `/etc/heos-home/key`, mode 600); no telemetry |
| Footprint | Runs on a Pi 3 Model B: < 150 MB RAM, < 5 % CPU idle |
| Logging | Plain-text lines (`time level logger: message`, JSON optional) to the console and to `/var/log/heos-home/heos-home.log`, rotated daily, 7 days kept; raw CLI traffic at DEBUG level for protocol work |
| Backup | Nightly copy of `/var/lib/heos-home` (config + playlists) to a dated archive, keep 14 |
| Deployment | Docker Compose (`heos-home` container, host networking for SSDP) or plain venv + systemd |
| Testing | Fake HEOS CLI server (asyncio, replays recorded JSON) for unit/integration tests; Playwright smoke tests for the UI |

**Tech stack**

- Backend: Python 3.12, asyncio, FastAPI + uvicorn, `pyheos` or a custom CLI client (section 5 of HEOS.md), `async-upnp-client` for SSDP; storage = JSON + M3U8 files on disk (no database)
- Frontend: TypeScript, React or Svelte, Material 3 components (MUI or Material Web), Vite, `vite-plugin-pwa`
- Host: Raspberry Pi 3 Model B, Raspbian 13 (trixie), 32-bit (a Pi 4 if it ever falls short); always on. Installed as a Debian package (`heos-home_<version>_all.deb`) without a Python environment inside: the Python libraries are Debian's `python3-*` packages (package dependencies; lowest tested versions in `deploy/requirements.txt`) and `/opt/heos-home/setup-env.sh` creates the environment once. The GB10 is reserved for AI workloads; it can later host an MCP bridge to the same API.

## 9. Risks, open questions, roadmap

Power control was the biggest unknown; it is now solved through the amp's UPnP ACT service (R1, Q1). Everything else uses the documented HEOS CLI.

**Risks and open questions**

| # | Item | Impact | Mitigation / next step |
| --- | --- | --- | --- |
| R1 | Power on/off path is undocumented | No app power control in v1 | **Resolved 2026-11-23:** UPnP ACT `SetDevicePowerState` on port 60006 switches ON/OFF in ~1 s, no auth (PM7000N, firmware 3.139.175). Avoid frequent power cycling |
| R2 | Amazon Music browse/search through CLI may be partial | F6 reduced | **Answered 2026-11-23:** browse works (0.7–2.2 s per page, cached); search is not available; catalog albums/playlists play only as streams; My Music albums and tracks can be queued |
| R3 | Streaming `mid`s in saved playlists may expire | F4 items unplayable | Store metadata; re-match by search (F4.6) |
| R4 | HEOS queue sort has no native command; many `move_queue_item` calls on long queues | Slow sort (>500 items) | **Measured 2026-11-23 (PM7000N, 19 items):** 6–9 moves in 1.5–2.8 s. A multi-item move keeps queue order, so a sort is single moves; the planner moves only items outside the longest ordered run (n − LIS). The amp confirms a move before it has finished reordering: a move sent right after it is rejected with eid 12 (syserrno -2) and succeeds when repeated (also a move with source = destination fails with eid 12; the planner never sends one). So moves are paced (0.15 s) and each is retried while busy (0.3–2 s backoff); re-plan (3 attempts) is the last resort, and the final order is verified. 48 items sorted in 2.6 s with no rejections |
| R5 | Firmware update changes CLI behaviour | Breakage | Pin tested firmware version in the README; integration tests against recorded responses |
| R6 | HEOS CLI connection limit per device | Server competes with official app | Keep one connection; test with the official app open at the same time |
| R7 | Native settings page may need a token, use self-signed HTTPS, or block framing | F8.3 / F8.4 reduced | Reverse proxy in the service; if it needs the app's token, fall back to the F8.5 help panel |
| Q1 | Does PM7000N expose any of 23 / 8080 / 10443? | Picks the power driver | **Answered:** open ports 23, 80, 443, 1255, 10101, 60006; 8080 and 10443 closed; 80/443 answer 403. Telnet 23 works (`PW?` → `PWON`/`PWSTANDBY`) |
| Q2 | Does `play_input` wake the amp from network standby? | F2.3 | Test with Network Control = On |
| Q3 | What URL and protocol does the official app use for the native settings page? Can it also be the power path? | F8.3, F8.4, maybe F2 | Capture it in the same PCAPdroid session as R1 (open Settings → device → advanced in the app) |

**Roadmap**

| Phase | Content | Exit criteria |
| --- | --- | --- |
| 0. Spike (1 week) | Port probe, traffic capture, CLI test script for every command used; Amazon browse test; capture the native settings page URL | Power path investigated (not blocking); R1, R2, R7, Q1–Q3 answered |
| 1. Core (2–3 weeks) | Server: discovery, CLI connection, events, player, inputs, power driver; tablet UI: now playing, queue, inputs | Daily use replaces the official app for playback control |
| 2. Source / library (2 weeks) | DLNA browse/search, Amazon browse, add to queue modes, queue sort | Any track from DLNA or Amazon queued in < 4 taps |
| 3. Playlists (1–2 weeks) | Local playlists, edit, sort, import/export, re-match | Playlist survives a HEOS sign-out and a device reboot |
| 4. Phone + extras | Responsive phone layout, PWA polish, device settings (F8), MCP / Home Assistant bridge | Usable on phone one-handed |
