# HEOS Home Controller

Local-only controller for HEOS devices (Marantz PM7000N first). One Python
service on the Raspberry Pi holds the only HEOS CLI connection and serves a
REST + WebSocket API (and, later, the PWA). See
[HEOS-Home-Controller-Specification.md](HEOS-Home-Controller-Specification.md).
Changes per release: [RELEASE.md](RELEASE.md).

## Status

Phase 1 backend (core):

| Area | Done | Spec |
| --- | --- | --- |
| HEOS CLI client: one socket, serialized commands, "command under process", events, heartbeat 30 s, reconnect 1–30 s backoff, re-register | ✅ | §8 |
| SSDP discovery, manual IPs, device list, IP override, re-discover | ✅ | F1 |
| Transport, volume (slider, − / +, maximum from Settings, default 50), mute, shuffle/repeat | ✅ | F3.1, F3.2 |
| Inputs read from the device, input select | ✅ | F3.3 |
| Now playing + progress, pushed over WebSocket | ✅ | F3.4 |
| Stream format (codec, bitrate, sample rate, bit depth) via UPnP AVTransport | ✅ | F3.4a |
| Queue: list, add (now/next/end/replace), move, remove, clear, play item | ✅ | F3.5, F3.6 |
| Power on/standby and power state via UPnP ACT (`auto` / `upnp_act` / `none` drivers) | ✅ | F2.1, F2.4, F2.5 |
| Device info, firmware check, HEOS account status | ✅ | F7.1, F8.1, F8.2 |
| Amp settings page: open in the default browser, network details, CLI port / unreachable diagnosis | ✅ | F8.3, F8.4, F8.6 |
| Local cache for source logos and input icons | ✅ | §1 (no cloud dependency) |
| Tablet PWA (React + MUI): now playing, volume, transport, queue with drag reorder, inputs, devices, power, settings | ✅ | §7 |
| Queue sort: title / artist / album / random, asc/desc, fewest moves, retry on rejected moves | ✅ | F3.7 |
| DLNA library: servers, folder browsing with paging and breadcrumb, play/queue tracks and folders, search where supported (filter fallback), 10 min cache, pinned folders, last folder | ✅ | F5.1–F5.5, F5.7 |
| Amazon Music (browse, play streams, queue My Music tracks and albums) and HEOS Favorites (play, add, remove); greyed out with the reason when signed out or expired | ✅ | F6.1–F6.6 |
| Local playlists: save queue (name only), list, load (3 modes), edit, sort, rename, duplicate, delete, import/export .m3u8 | ✅ | F4.1–F4.5 |
| HEOS account: sign in / out from Settings, password saved encrypted (optional), automatic re-sign-in after an amp reboot | ✅ | F7.1–F7.3 |
| Re-match unresolved playlist items, phone layout | next | F4.6, phase 4 |

## Tested devices

HEOS firmware updates can change CLI behaviour (risk R5). Record each device
and firmware the service is checked against here.

| Model | Firmware | Network | Checked | What was checked |
| --- | --- | --- | --- | --- |
| Marantz PM7000N | 3.139.175 | Wi-Fi | 2026-11-23 | SSDP discovery, CLI connect, `player/get_players`; power state read and on/off switch via UPnP ACT (port 60006); `move_queue_item` semantics and queue sort; DLNA browse, paging, add folder/track to queue (NAS: search unsupported, eid 12); settings page `https://<ip>/settings/` and `get_config` types 6/7/11/34/35; `system/sign_in` refuses the account's correct password (eid 6) while the HEOS app signs in; Amazon browse, Favorites, queue Amazon track and album; station playback confirmed by ear; add/remove HEOS Favorite; stream format via AVTransport `GetPositionInfo` (Amazon: AAC, 253816 bit/s, 44.1 kHz) |

The fake device (`heos_home/heos/fake.py`) reports firmware 3.84.410; that is a
placeholder, not a tested real version.

## Development

Requires Python 3.11+ (Raspberry Pi OS Bookworm ships 3.11).

```bash
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
.venv/bin/pytest
```

Run against the fake HEOS device (no amp needed):

```bash
.venv/bin/python -m heos_home.heos.fake --port 21255 &
HEOS_HOME_DATA_DIR=./data HEOS_HOME_HOSTS=127.0.0.1 HEOS_HOME_HEOS_PORT=21255 \
HEOS_HOME_DISCOVERY=off .venv/bin/heos-home
# API docs: http://localhost:8080/docs
```

Run against the real amp:

```bash
HEOS_HOME_DATA_DIR=./data HEOS_HOME_HOSTS=192.168.1.50 HEOS_HOME_LOG_LEVEL=DEBUG \
.venv/bin/heos-home
```

`DEBUG` logs every raw CLI line (`heos_home.wire`), which is useful for the
phase-0 protocol checks.

All settings are environment variables; see `src/heos_home/settings.py`.

## Frontend (web/)

React + MUI (Material 3 look), TypeScript, Vite, installable PWA. Needs
Node 20+ (here: Node 22 in `~/.local/node`, so `export PATH=$HOME/.local/node/bin:$PATH`).

```bash
cd web
npm ci
npm run dev        # http://localhost:5173, proxies /api to heos-home on :8080
                   # (another API: HEOS_API=http://127.0.0.1:18081 npm run dev)
npm test           # reducer unit tests (vitest)
npm run build      # -> web/dist, served by heos-home at / automatically
```

Layout: tablet landscape (>= 1000 px) shows three panes: navigation rail,
current view, and now playing + queue. Narrower screens fold now playing into
a "Playing" view. State comes only from the WebSocket (snapshot, then events);
the UI updates optimistically and reconciles with the next event. The volume
slider sends at most every 150 ms while dragging, plus the final value.

## API quick reference

Base path `/api/v1`. Full OpenAPI at `/docs`.

```bash
curl localhost:8080/api/v1/health
curl localhost:8080/api/v1/devices
curl -X PUT  localhost:8080/api/v1/players/-1234/volume    -H 'content-type: application/json' -d '{"level":25}'
curl -X PUT  localhost:8080/api/v1/players/-1234/input     -H 'content-type: application/json' -d '{"input":"inputs/phono"}'
curl -X POST localhost:8080/api/v1/players/-1234/transport -H 'content-type: application/json' -d '{"action":"pause"}'
```

Power (F2): the HEOS CLI keeps answering in standby, so power uses the UPnP
"ACT" service the HEOS app uses (port 60006). `GET /devices/{pid}/power` only
reads; `POST` switches, but does nothing if the amp is already in that state
and refuses (429) a second switch within 10 s, to spare the hardware.

```bash
curl localhost:8080/api/v1/devices/-1234/power
curl -X POST localhost:8080/api/v1/devices/-1234/power -H 'content-type: application/json' -d '{"state":"off"}'
```

Queue sort (F3.7) runs on the service as single `move_queue_item` calls; the
request returns when done, with progress pushed as `queue_sort` events:

```bash
curl -X POST localhost:8080/api/v1/players/-1234/queue/sort -H 'content-type: application/json' -d '{"by":"album","order":"asc"}'
```

WebSocket `/api/v1/ws` sends a `snapshot` first, then events:
`player_state`, `volume`, `now_playing`, `progress`, `stream`, `queue_changed`,
`play_mode`, `playback_error`, `power`, `queue_sort`, `playlists_changed`, `playlist_load`, `favorites_changed`, `settings`, `player_full`, `device_online`,
`device_offline`, `devices_changed`, `players_changed`, `sources_changed`,
`account`, `connection`, `diagnosis`. Send `{"type":"ping"}` to get a `pong`.

Images: `image_url` values from the device (source logos, input icons) point
at Denon's cloud. The service rewrites them to `/api/v1/images/{key}`, keeps the
original as `image_url_remote`, downloads each image once into
`<data dir>/cache/images/` and serves it from there (LRU, 100 MB cap). Only URLs
the device returned can be fetched, so the endpoint is not an open proxy. The
cache is safe to delete and does not need backing up.

Errors are JSON `{"error":{"code","message",…}}`: 404 unknown id, 400 bad
value, 503 amp not connected, 504 amp timeout, 502 HEOS `fail` (with `eid`)
or power request failed, 501 no power driver, 429 power switched too recently.

## HEOS account and saved password

Settings → HEOS account shows the **amp's** HEOS sign-in (`system/check_account`
and `user_changed` events); Sign out signs the amp out. To sign the amp in,
use the HEOS app; the card updates by itself. "Denon account page" opens
`https://www.denon.com/en-us/login?rurl=1` in the external browser, for
managing the account and its password: that website session is independent
of the amp (checked: signing out there leaves the amp signed in). "Sign in
through the amp" shows the CLI form (`system/sign_in`) for accounts the amp
accepts. Password fields have a "Show password" box; a saved password is
never sent back to the browser. All password controls (sign in through the
amp, save on server) are behind an "Advanced" link, since the amp refuses the
password of newer HEOS accounts.

**Checked 2026-12-01 on the PM7000N (fw 3.139.175):** the amp's CLI refused
our account's correct password (eid 6 "Invalid credentials"), also with a
password of only letters, digits and `-`, while the HEOS app's browser login
worked. So newer HEOS accounts may have to be signed in with the HEOS app;
Settings then says so when the amp refuses a password. Special characters
were ruled out as the cause (`+` sent raw, as `%2B`, `%2b`, `\+`, `%252B`).
A failed CLI sign-in does not sign the amp out. If the
amp is already signed in (for example by the HEOS app), enter the password
there and press "Save on server": the service signs in again with it, so a
wrong password is rejected before anything is stored. With "Remember" (or
"Save on server"), username and password are stored encrypted (Fernet) in
`<data dir>/secrets.json` (mode 600) with the key in a separate file,
`/etc/heos-home/key` (`HEOS_HOME_KEY_FILE`). If that file cannot be created
(development), the key goes to `<data dir>/heos-home.key` and a warning is
logged; then a copy of the data folder contains both, so keep backups private.
After an amp reboot, or a sign-out by another app, the service signs in again;
a rejected password stops the retries until you sign in by hand. Signing out
in this app forgets the saved password. Amazon logins are never handled here:
they live in the HEOS account.

Amazon (and HEOS Favorites) work only while the amp is signed in to the HEOS
account, because the Amazon link is stored in that account. When the amp says
a service is unavailable, the Source screen shows it greyed out with the
reason, and plays on it are refused (409 `service_unavailable`) before the
queue is touched:

* "HEOS account signed out": sign in under Settings; with the password saved,
  the service does it by itself within a minute.
* "Sign-in expired": the Amazon link in the HEOS account was revoked (for
  example after an Amazon password change). Sign in to Amazon again in the
  HEOS app (Music → Amazon); the tile comes back by itself.

Only services that worked here once are shown; ones never linked stay hidden.

## The amp's own settings page

The amp serves its network settings page (the one the HEOS app shows) at
`https://<amp-ip>/settings/`. The certificate is self-signed, so the browser
warns once, and the page has no login. Devices → "Amp settings page" opens it
in the default browser; "Copy link" copies the address. It also has the port
switches: **"Enable CLI Port" must stay On**, or heos-home cannot connect.

The Devices screen shows the amp's network (Wi-Fi network, IP, DHCP, gateway,
DNS, CLI port) read from that page; this app never changes those settings.
When the HEOS connection stays down, the service checks the page and the
banner says why: the CLI port is off (with the button to the page), or the
amp does not answer at all.

After a factory reset the amp is not on your Wi-Fi any more. Connect an
Ethernet cable: it gets an address by DHCP, heos-home finds it, and the
settings page works again (also to set up Wi-Fi). Without a cable, set it up
with the HEOS app.

## Deployment (Debian package)

Tested target: Raspberry Pi 3 Model B, Raspbian 13 (trixie), 32-bit. The
package is architecture-independent (`_all.deb`): it holds our code, the built
web app, the systemd unit and the install scripts, but no Python environment.
The Python libraries come from Debian (`python3-fastapi`, ... are package
dependencies, so `apt` installs them), and `setup-env.sh` creates the
environment once.

Build (on the PC; needs Node for the web app):

```bash
deploy/build-deb.sh               # -> build/heos-home_0.2.4_all.deb
deploy/build-deb.sh --skip-web    # reuse the existing web/dist
```

Install on the Pi:

```bash
sudo apt install ./heos-home_0.2.4_all.deb   # user, folders, key, service
sudo /opt/heos-home/setup-env.sh             # once: Python environment, starts the service
```

| What | Where |
| ---- | ----- |
| Code, web app, `requirements.txt`, `setup-env.sh` | `/opt/heos-home` |
| Python environment (made by `setup-env.sh`) | `/opt/heos-home/.venv` |
| Settings (kept across upgrades) | `/etc/heos-home/env` |
| Key for the saved HEOS password (made on first install) | `/etc/heos-home/key` |
| Playlists, settings, cache | `/var/lib/heos-home` |
| Logs | `/var/log/heos-home` |

Update: install the newer `.deb` the same way; the service restarts and data,
settings and the key stay. Run `setup-env.sh` again only when
`requirements.txt` changed. `sudo apt remove heos-home` removes the program;
`purge` also removes `/etc/heos-home`, the logs and the saved password, but
keeps playlists in `/var/lib/heos-home`.

Backup: `/var/lib/heos-home` and `/etc/heos-home/key`, kept apart (together
they unlock the saved HEOS password).

Logs: plain text (`time level logger: message`) to the journal and to
`/var/log/heos-home/heos-home.log`. The file is rotated once a day
(`heos-home.log.2026-11-25`, ...) and 7 days are kept. Change it with
`HEOS_HOME_LOG_FILE` / `HEOS_HOME_LOG_BACKUP_COUNT` in `/etc/heos-home/env`;
`HEOS_HOME_LOG_JSON=on` writes JSON lines instead.

```bash
tail -f /var/log/heos-home/heos-home.log     # or: journalctl -u heos-home -f
```

## Layout

```text
src/heos_home/
  heos/protocol.py    wire format, escaping, errors
  heos/client.py      the single CLI connection
  heos/discovery.py   SSDP M-SEARCH
  heos/fake.py        fake HEOS device for tests and UI work
  services/players.py player state cache, events, player and queue commands
  services/devices.py discovery, overrides, choice of CLI host
  services/power.py   power drivers (UPnP ACT) and power state polling
  services/stream_info.py  codec / bitrate of the current track (UPnP AVTransport)
  services/amp_web.py the amp's settings page: network details, CLI port diagnosis
  services/library.py DLNA / Amazon / Favorites browsing
  services/playlists.py local M3U8 playlists and track-source memory
  api/                FastAPI app, REST routes, WebSocket
  storage.py          config.json / state.json, atomic writes
tests/                protocol, client and API tests against the fake device
```
