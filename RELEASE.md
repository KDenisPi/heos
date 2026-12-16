# Releases

One section per release, newest first. The version is in `pyproject.toml`,
`src/heos_home/__init__.py` and `web/package.json`; the package is
`heos-home_<version>_all.deb` (see README → Deployment). Spec references
(F…) point to `HEOS-Home-Controller-Specification.md`.

## 0.2.5 — 2026-12-15

Branch `disc-track-sort`. Install the new `.deb` over 0.2.4.

- **Sort by disc + track** (Queue menu and saved playlists). Puts multi-disc
  albums in order 1-1, 1-2 … 2-1, 2-2. HEOS reports no track or disc numbers,
  so the disc is taken from the album name ("Album 1/2", "Album (Disc 2)",
  "Album CD1"), and tracks keep their current order within a disc. Albums stay
  where they first appear; tracks without an album go last. This fixes
  playlists from the QNAP NAS that arrive with the discs interleaved (its DLNA
  server sorts them by track number and ignores the disc, although Music
  Station shows them in the right order).
  Checked on the real amp: the NAS playlist "Magic Fluite Karl Bohm" (two
  discs, 15 + 21 tracks) plays in the right order after this sort.
- Not done yet (idea, on hold): show disc and track numbers in the lists and
  in "Now playing".

## 0.2.4 — 2026-12-01

Branch `release_0-2-2`. Install the new `.deb` over 0.2.3.

- **Long track names on the Playing screen.** The title wraps to two lines
  instead of being cut after one (on a phone the cover shrinks a little, so
  nothing scrolls). Tap the title or the artist line to open "Now playing"
  with the full title, station, artist, album and stream format. The
  mini-player is unchanged.

## 0.2.3 — 2026-12-01

Branch `release_0-2-2` (0.2.2 was not released on its own).

- **Settings → HEOS account simplified.** It shows the amp's sign-in, Sign
  out, the note to sign the amp in with the HEOS app and the Denon account
  page button. The password controls (sign in through the amp, save the
  password on the server) are behind an "Advanced" link: the amp refuses the
  password of newer HEOS accounts, so they only help with accounts it accepts.
  Code and tests are unchanged.

## 0.2.1 — 2026-12-01

Branch `release_0-2-1`. Install the new `.deb` over 0.2.0; no
`setup-env.sh` needed.

- **HEOS sign-in: clear message when the amp refuses the password.** On the
  PM7000N the amp's CLI refused the account's correct password (eid 6
  "Invalid credentials") while the HEOS app's browser login worked, also with
  a password of only letters, digits and `-`. Special characters were ruled
  out. Settings now says, on that error and under the sign-in forms, that
  newer HEOS accounts can only be signed in with the HEOS app.
- **Denon account page button.** Settings → HEOS account (signed out) has
  "Denon account page", opening `https://www.denon.com/en-us/login?rurl=1` in
  the external browser for managing the account. That website session is
  independent of the amp (signing out there leaves the amp signed in), so the
  card says to sign the amp in with the HEOS app. The CLI form is behind
  "Sign in through the amp".
- **Show password** box on the password fields.
- Source: the greyed Amazon / Favorites tile (HEOS account signed out) says
  to sign the amp in with the HEOS app, with the Denon account page button.
- README and spec (F7.2) record the finding.

## 0.2.0 — 2026-12-01

Branch `release_0-2-0`. Install the new `.deb` over 0.1.x; `setup-env.sh`
does not need to run again (requirements unchanged). Data, settings and the
saved password are kept.

Changes:

- **Phone, Playing screen fits without scrolling.** The cover shrinks to the
  space left above the title, progress, transport and volume. Tablet layout
  unchanged.
- **Stream format on the Playing screen** (F3.4a): codec, bitrate, sample
  rate and bit depth (`AAC · 254 kbit · 44.1 KHz`), next to the progress bar,
  while playing or paused. Read from the amp's UPnP AVTransport
  (`GetPositionInfo`), since the HEOS CLI does not report it. New WebSocket
  event `stream`.
- **Save the HEOS password while the amp is already signed in** (F7.2).
  Settings → HEOS account shows a password field and "Save on server"; the
  amp checks the password before it is stored encrypted. Also "Change saved
  password".
- **Amazon and HEOS Favorites shown greyed out when unavailable** (F6.6),
  with the reason: the HEOS account is signed out (link to Settings; automatic
  sign-in fixes it) or the Amazon login in the HEOS account expired (re-link in
  the HEOS app). Plays, browsing, queue adds and playlist loads on them are
  refused with that reason (409 `service_unavailable`) before the queue is
  touched. Only services that worked once are listed; never-linked ones stay
  hidden.
- **Amp settings page** (F8.3, F8.4, F8.6). The amp's own page
  `https://<amp-ip>/settings/`: Devices → "Amp settings page" opens it in the
  default browser (on an installed Android app through an intent), "Copy link"
  copies it. Devices shows the amp's network read from that page (Wi-Fi
  network, IP, DHCP, gateway, DNS, CLI port). When the HEOS connection stays
  down, the banner says why: "Enable CLI Port" is off on the amp, or the amp
  does not answer at all (with the factory-reset hint). New endpoint
  `GET /devices/{pid}/network`, new WebSocket event `diagnosis`.
- README: new section on the amp's settings page and factory reset.

Checked on the real amp (PM7000N, firmware 3.139.175), read-only: stream
format of an Amazon stream, the settings page and its network/CLI values.
Not yet checked on real devices: the phone Playing screen, the Android
"default browser" button, the greyed Amazon tile.

## 0.1.1 — 2026-11-26

- Log folder `/var/log/heos-home` readable by all users (0755), so logs can
  be read without sudo.

## 0.1.0 — 2026-11-26

First release for the Raspberry Pi 3 Model B (Raspbian 13 trixie).

- HEOS CLI client: one connection, serialized commands, events, heartbeat,
  reconnect; SSDP discovery, manual IPs, IP override.
- Playback: transport, volume (slider, − / +, maximum from Settings), mute,
  shuffle / repeat, inputs, now playing with progress.
- Queue: list, add (now / next / end / replace), drag reorder, remove, clear;
  sort by title, artist, album or random.
- Power on / standby and power state via UPnP ACT.
- DLNA library: browsing with paging, play and queue tracks and folders,
  search where supported, pinned folders, last folder.
- Amazon Music and HEOS Favorites: browse, play, add / remove Favorites.
- Local playlists (M3U8): save queue, load, edit, sort, import / export.
- HEOS account sign-in from the app; password saved encrypted; automatic
  re-sign-in after an amp reboot.
- Tablet PWA (both orientations) and phone layout (portrait); on the phone
  the volume changes only by dragging the slider handle.
- Logging: plain text, daily rotated file, 7 days kept.
- Debian package `heos-home_<version>_all.deb` and the one-time
  `setup-env.sh` for the Python environment.
