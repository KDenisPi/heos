"""Stream format of the current track: codec, bitrate, sample rate, bit depth.

The HEOS CLI does not report the format, but the amp's UPnP AVTransport
service does (port 60006, ``GetPositionInfo``). Its ``TrackMetaData`` is
DIDL-Lite with ``<res bitrate=.. sampleFrequency=.. bitsPerSample=..>`` and a
Denon ``<desc id="audioFormat">`` (AAC, FLAC, MP3, ...). Checked on PM7000N
firmware 3.139.175: an Amazon stream reports AAC, 253816 bit/s, 44100 Hz.

Reads only. The info is re-read a moment after each track change and on
play, since the renderer updates its metadata a little after the HEOS event.
The track URI in the same response carries an account token; it is never
stored or logged.
"""

from __future__ import annotations

import asyncio
import contextlib
import html
import logging
import re
import xml.etree.ElementTree as ET
from collections.abc import Callable
from typing import Any

import httpx

from ..heos.client import HeosClient
from ..heos.protocol import HeosMessage
from .events import EventBus
from .players import PlayerService

log = logging.getLogger(__name__)

SERVICE = "urn:schemas-upnp-org:service:AVTransport:1"
CONTROL_PATH = "/upnp/control/renderer_dvc/AVTransport"
DIDL_NS = "{urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/}"
# Seconds after a change at which the metadata is read again.
READ_DELAYS = (1.5, 5.0)


def _int(value: str | None) -> int | None:
    try:
        number = int(str(value).strip())
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def parse_position_info(text: str) -> dict[str, Any] | None:
    """Stream format from a GetPositionInfo response; None if it has none."""
    match = re.search(r"<TrackMetaData>(.*?)</TrackMetaData>", text, re.S)
    if not match:
        return None
    didl = html.unescape(match.group(1)).strip()
    if not didl or didl == "NOT_IMPLEMENTED":
        return None
    try:
        root = ET.fromstring(didl)
    except ET.ParseError:
        return None
    item = root.find(f"{DIDL_NS}item")
    if item is None:
        return None
    res = item.find(f"{DIDL_NS}res")
    attrs = res.attrib if res is not None else {}
    codec = None
    for desc in item.findall(f"{DIDL_NS}desc"):
        if desc.get("id") == "audioFormat" and (desc.text or "").strip():
            codec = desc.text.strip().upper()
    if codec is None:
        # Fall back to the MIME type in protocolInfo ("http-get:*:audio/flac:*").
        parts = attrs.get("protocolInfo", "").split(":")
        mime = parts[2] if len(parts) > 2 else ""
        if mime.startswith("audio/"):
            codec = mime.removeprefix("audio/").removeprefix("x-").upper() or None
    bitrate = _int(attrs.get("bitrate"))
    info = {
        "codec": codec,
        # Denon reports bit/s here (253816 for a 256 kbit/s AAC stream).
        "bitrate_kbps": round(bitrate / 1000) if bitrate else None,
        "sample_rate": _int(attrs.get("sampleFrequency")),
        "bit_depth": _int(attrs.get("bitsPerSample")),
        "channels": _int(attrs.get("nrAudioChannels")),
    }
    return info if any(v is not None for v in info.values()) else None


class StreamInfoService:
    def __init__(
        self,
        players: PlayerService,
        client: HeosClient,
        bus: EventBus,
        device_ip: Callable[[int], str | None],
        *,
        port: int = 60006,
        read_delays: tuple[float, ...] = READ_DELAYS,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.players = players
        self.bus = bus
        self.device_ip = device_ip
        self.port = port
        self.read_delays = read_delays
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._tasks: dict[int, asyncio.Task[None]] = {}
        self._errors: dict[int, str] = {}
        client.add_event_listener(self._on_event)
        client.add_connection_listener(self._on_connection)

    async def start(self) -> None:
        self._http = httpx.AsyncClient(timeout=4.0, transport=self._transport)
        for pid, player in self.players.players.items():
            if player.online:
                self.schedule(pid)

    async def stop(self) -> None:
        tasks = list(self._tasks.values())
        self._tasks.clear()
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        if self._http:
            await self._http.aclose()
            self._http = None

    # ---------------------------------------------------------------- events
    async def _on_connection(self, connected: bool) -> None:
        if connected:
            for pid in list(self.players.players):
                self.schedule(pid)

    async def _on_event(self, msg: HeosMessage) -> None:
        name = msg.command.removeprefix("event/")
        if name == "player_now_playing_changed" or (
            name == "player_state_changed" and msg.params.get("state") == "play"
        ):
            try:
                pid = int(msg.params.get("pid", ""))
            except ValueError:
                return
            self.schedule(pid)

    def schedule(self, pid: int) -> None:
        """(Re)start the delayed reads for one player; an earlier round is dropped."""
        if self._http is None:
            return
        old = self._tasks.pop(pid, None)
        if old:
            old.cancel()
        self._tasks[pid] = asyncio.create_task(self._rounds(pid), name=f"stream-info-{pid}")

    async def _rounds(self, pid: int) -> None:
        waited = 0.0
        for delay in self.read_delays:
            await asyncio.sleep(max(0.0, delay - waited))
            waited = delay
            await self.refresh(pid)

    # ------------------------------------------------------------------ read
    async def read(self, pid: int) -> dict[str, Any] | None:
        ip = self.device_ip(pid)
        if not ip or self._http is None:
            return None
        body = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
            f'<u:GetPositionInfo xmlns:u="{SERVICE}"><InstanceID>0</InstanceID></u:GetPositionInfo>'
            "</s:Body></s:Envelope>"
        )
        headers = {"Content-Type": 'text/xml; charset="utf-8"', "SOAPACTION": f'"{SERVICE}#GetPositionInfo"'}
        try:
            resp = await self._http.post(f"http://{ip}:{self.port}{CONTROL_PATH}", content=body.encode(), headers=headers)
        except httpx.HTTPError as err:
            self._note_error(pid, f"{err or type(err).__name__}")
            return None
        if resp.status_code != 200:
            self._note_error(pid, f"HTTP {resp.status_code}")
            return None
        self._errors.pop(pid, None)
        return parse_position_info(resp.text)

    def _note_error(self, pid: int, error: str) -> None:
        if self._errors.get(pid) != error:
            log.info("stream info of %s unavailable: %s", pid, error)
        self._errors[pid] = error

    async def refresh(self, pid: int) -> dict[str, Any] | None:
        player = self.players.players.get(pid)
        if player is None:
            return None
        # External inputs (phono, aux, ...) have no stream to describe.
        info = None if player.input else await self.read(pid)
        if info != player.stream:
            player.stream = info
            log.debug("stream info of %s: %s", pid, info)
            self.bus.publish("stream", pid, {"stream": info})
        return info
