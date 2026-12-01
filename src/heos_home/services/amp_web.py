"""The amp's own settings web page (``https://<ip>/settings/``), read-only.

Found on the PM7000N (firmware 3.139.175): nginx with a self-signed
certificate serves the "Network Settings" page the HEOS app shows; http
redirects to https and every other path is 403. The page reads its values with
``GET /ajax/get_config?type=N`` (XML) and saves with ``POST /ajax/set_config``.

This module only reads, and only the types in ``READ_TYPES``: some other types
return secrets (10 = the Wi-Fi passphrase, 26 = the AirPlay password) and are
never requested. Settings are changed on the amp's page itself, which the app
links to.

Uses:

* network details of a device (interface, SSID, IP, DHCP, Wi-Fi state);
* the diagnosis when the HEOS CLI stays unreachable: is the amp's CLI port
  switched off on that page, or does the amp not answer at all?
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import xml.etree.ElementTree as ET
from collections.abc import Callable
from typing import Any

import httpx

from ..heos.client import HeosClient
from .events import EventBus

log = logging.getLogger(__name__)

SETTINGS_PATH = "/settings/"
# The only get_config types ever read (names from the page's ServerInterface.js).
READ_TYPES = {
    "network_list": 6,
    "active_network": 7,
    "wireless_state": 11,
    "cli_disable_flag": 34,
    "cli_port_flag": 35,
}
DIAGNOSE_AFTER = 8.0  # seconds without a CLI connection before the amp's page is checked


class AmpWebError(Exception):
    """The amp's settings page did not answer."""


def settings_url(ip: str) -> str:
    return f"https://{ip}{SETTINGS_PATH}"


def _xml(text: str) -> ET.Element:
    try:
        return ET.fromstring(text.strip())
    except ET.ParseError as err:
        raise AmpWebError(f"unexpected answer from the amp's settings page: {err}") from err


def _flag(text: str) -> bool | None:
    try:
        value = (_xml(text).text or "").strip()
    except AmpWebError:
        return None
    return {"1": True, "0": False, "true": True, "false": False}.get(value.lower())


def parse_network(network_list: str, active_id: str | None, wireless_state: str | None) -> dict[str, Any]:
    """The active interface from get_config types 6, 7 and 11."""
    root = _xml(network_list)
    configs = root.findall("networkConfiguration")
    active = next((c for c in configs if c.get("id") == (active_id or "").strip()), None)
    if active is None:  # fall back to the interface that has an address
        active = next((c for c in configs if (c.findtext("IP") or "0.0.0.0") != "0.0.0.0"), None)
    if active is None:
        return {"interface": None}
    kind = (active.findtext("Type") or "").upper()
    profile = active.find("wirelessProfile")
    security = profile.find("wirelessSecurity") if profile is not None else None
    dns = [active.findtext(f"DNS{i}") or "" for i in (1, 2, 3)]
    info: dict[str, Any] = {
        "interface": "wifi" if kind == "WLAN" else "ethernet" if kind == "LAN" else kind.lower() or None,
        "name": active.findtext("Name"),
        "dhcp": active.get("dhcpOn") == "1",
        "ip": active.findtext("IP"),
        "netmask": active.findtext("Netmask"),
        "gateway": active.findtext("Gateway"),
        "dns": [d for d in dns if d and d != "0.0.0.0"],
        "ssid": profile.get("SSID") if profile is not None else None,
        "security": (security.findtext("Mode") if security is not None and security.get("enabled") == "true" else None),
        "wireless_state": None,
    }
    if wireless_state and kind == "WLAN":
        with contextlib.suppress(AmpWebError):
            info["wireless_state"] = (_xml(wireless_state).text or "").strip() or None
    return info


class AmpWebService:
    def __init__(
        self,
        client: HeosClient,
        bus: EventBus,
        device_ip: Callable[[int], str | None],
        *,
        diagnose_after: float = DIAGNOSE_AFTER,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.client = client
        self.bus = bus
        self.device_ip = device_ip
        self.diagnose_after = diagnose_after
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._task: asyncio.Task[None] | None = None
        self.diagnosis: dict[str, Any] | None = None
        client.add_connection_listener(self._on_connection)

    async def start(self) -> None:
        # The amp's certificate is self-signed, so it cannot be verified.
        self._http = httpx.AsyncClient(timeout=5.0, verify=False, transport=self._transport)

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
        if self._http:
            await self._http.aclose()
            self._http = None

    # ------------------------------------------------------------------ read
    async def get_config(self, ip: str, name: str) -> str:
        type_ = READ_TYPES[name]  # KeyError for anything not on the list
        if self._http is None:
            raise AmpWebError("not started")
        try:
            resp = await self._http.get(f"https://{ip}/ajax/get_config", params={"type": type_})
        except httpx.HTTPError as err:
            raise AmpWebError(f"the amp's settings page does not answer: {err or type(err).__name__}") from err
        if resp.status_code != 200:
            raise AmpWebError(f"the amp's settings page answered HTTP {resp.status_code}")
        return resp.text

    async def network(self, pid: int) -> dict[str, Any]:
        ip = self.device_ip(pid)
        if not ip:
            raise KeyError(pid)
        network_list = await self.get_config(ip, "network_list")
        active = await self.get_config(ip, "active_network")
        active_id = _xml(active).text if active.strip() else None
        try:
            wireless = await self.get_config(ip, "wireless_state")
        except AmpWebError:
            wireless = None
        info = parse_network(network_list, active_id, wireless)
        info["cli_port"] = await self.cli_port_enabled(ip)
        return {"settings_url": settings_url(ip), **info}

    async def cli_port_enabled(self, ip: str) -> bool | None:
        """False if the page shows the CLI (port 1255) switched off; None if unknown."""
        disabled = _flag(await self.get_config(ip, "cli_disable_flag"))
        port = _flag(await self.get_config(ip, "cli_port_flag"))
        if disabled is True or port is False:
            return False
        if disabled is None and port is None:
            return None
        return True

    # ------------------------------------------------------------- diagnosis
    async def _on_connection(self, connected: bool) -> None:
        if self._task:
            self._task.cancel()
            self._task = None
        if connected:
            self._set_diagnosis(None)
        elif self._http is not None:
            self._task = asyncio.create_task(self._diagnose_later(), name="amp-web-diagnose")

    async def _diagnose_later(self) -> None:
        await asyncio.sleep(self.diagnose_after)
        if not self.client.connected and self.client.host:
            self._set_diagnosis(await self.diagnose(self.client.host))

    async def diagnose(self, host: str) -> dict[str, Any] | None:
        """Why the HEOS CLI on ``host`` does not answer, if the amp's page can tell."""
        url = settings_url(host)
        try:
            enabled = await self.cli_port_enabled(host)
        except AmpWebError:
            return {
                "code": "amp_unreachable",
                "host": host,
                "settings_url": None,
                "message": (f"The amp at {host} does not answer at all (neither HEOS control nor its settings page). "
                            "Check that it is powered and on the network. After a factory reset it has to be set "
                            "up again: connect an Ethernet cable, or use the HEOS app."),
            }
        if enabled is False:
            return {
                "code": "cli_port_off",
                "host": host,
                "settings_url": url,
                "message": ("The amp's control port is switched off. Open the amp's settings page and set "
                            "\"Enable CLI Port\" to On, then save."),
            }
        return None  # the amp is up and its CLI port is on: probably restarting

    def _set_diagnosis(self, diagnosis: dict[str, Any] | None) -> None:
        if diagnosis != self.diagnosis:
            self.diagnosis = diagnosis
            if diagnosis:
                log.warning("HEOS connection diagnosis: %s", diagnosis["code"])
            self.bus.publish("diagnosis", data={"diagnosis": diagnosis})
