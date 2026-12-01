from __future__ import annotations

import asyncio
import html
from collections.abc import AsyncIterator, Callable, Awaitable
from pathlib import Path

import re

import httpx
import pytest

from heos_home.api.app import build_services, create_app
from heos_home.heos.client import HeosClient
from heos_home.heos.fake import FakeHeosServer
from heos_home.settings import Settings

PID = -1234


async def wait_for(predicate: Callable[[], bool], timeout: float = 3.0) -> None:
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout
    while not predicate():
        if loop.time() > deadline:
            raise AssertionError("condition not met in time")
        await asyncio.sleep(0.01)


class FakeAct:
    """Mocked UPnP services on port 60006: ACT power (counts every
    SetDevicePowerState call) and AVTransport GetPositionInfo (stream format)."""

    def __init__(self, power: str = "ON") -> None:
        self.power = power
        self.set_calls: list[str] = []
        self.get_calls = 0
        self.position_calls = 0
        self.reachable = True
        # DIDL-Lite returned as TrackMetaData; None answers NOT_IMPLEMENTED.
        self.track_metadata: str | None = None
        # The amp's settings page (https://<ip>/ajax/get_config), as on the PM7000N.
        self.web_reachable = True
        self.cli_port_flag = "1"
        self.cli_disable_flag = "0"
        self.config_reads: list[int] = []

    def transport(self) -> httpx.MockTransport:
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.scheme == "https":
                return self._web(request)
            if not self.reachable:
                raise httpx.ConnectError("connection refused", request=request)
            assert request.url.port == 60006
            action = request.headers["SOAPACTION"].strip('"').split("#")[1]
            if request.url.path == "/upnp/control/renderer_dvc/AVTransport":
                assert action == "GetPositionInfo"
                self.position_calls += 1
                meta = html.escape(self.track_metadata) if self.track_metadata else "NOT_IMPLEMENTED"
                return httpx.Response(200, text=(
                    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
                    '<u:GetPositionInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">'
                    f"<Track>1</Track><TrackMetaData>{meta}</TrackMetaData><TrackURI>x</TrackURI>"
                    "</u:GetPositionInfoResponse></s:Body></s:Envelope>"))
            assert request.url.path == "/ACT/control"
            body = request.content.decode()
            if action == "GetDevicePowerState":
                self.get_calls += 1
                inner = f"<devicePower>{self.power}</devicePower>"
            elif action == "SetDevicePowerState":
                value = re.search(r"<devicePower>(\w+)</devicePower>", body).group(1)
                self.set_calls.append(value)
                self.power = value
                inner = ""
            else:
                return httpx.Response(500)
            xml = (f'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
                   f'<u:{action}Response xmlns:u="urn:schemas-denon-com:service:ACT:1">{inner}'
                   f'</u:{action}Response></s:Body></s:Envelope>')
            return httpx.Response(200, text=xml)

        return httpx.MockTransport(handler)

    def _web(self, request: httpx.Request) -> httpx.Response:
        if not self.web_reachable:
            raise httpx.ConnectError("connection refused", request=request)
        assert request.url.path == "/ajax/get_config"
        type_ = int(request.url.params["type"])
        self.config_reads.append(type_)
        answers = {
            6: ('<listNetworkConfigurations><networkConfiguration id="1" dhcpOn="1" enabled="true"><Name>eth0</Name>'
                "<Type>LAN</Type><IP>0.0.0.0</IP><Netmask>0.0.0.0</Netmask><Gateway>0.0.0.0</Gateway>"
                "<DNS1>0.0.0.0</DNS1><DNS2>0.0.0.0</DNS2><DNS3>0.0.0.0</DNS3><gwMac></gwMac></networkConfiguration>"
                '<networkConfiguration id="2" dhcpOn="1" enabled="true"><Name>wlan0</Name><Type>WLAN</Type>'
                "<IP>192.0.2.10</IP><Netmask>255.255.255.0</Netmask><Gateway>192.0.2.1</Gateway><DNS1>192.0.2.1</DNS1>"
                "<DNS2>0.0.0.0</DNS2><DNS3>0.0.0.0</DNS3><gwMac>000000000000</gwMac>"
                '<wirelessProfile SSID="Home"><wirelessSecurity enabled="true"><Mode>WPA2-AES</Mode></wirelessSecurity>'
                "</wirelessProfile></networkConfiguration></listNetworkConfigurations>"),
            7: "<networkConfigurationId>2</networkConfigurationId>",
            11: "<wirelessState>LINK_READY</wirelessState>\n",
            34: f"<cliDisableFlag>{self.cli_disable_flag}</cliDisableFlag>",
            35: f"<cliPortFlag>{self.cli_port_flag}</cliPortFlag>",
        }
        return httpx.Response(200, text=answers[type_])


@pytest.fixture(autouse=True)
def no_add_pacing(monkeypatch):
    """The real 1 s pacing between playlist adds; tests that need it set it themselves."""
    import heos_home.services.playlists as playlists_mod
    monkeypatch.setattr(playlists_mod, "ADD_GAP", 0.0)


@pytest.fixture
def act() -> FakeAct:
    return FakeAct()


@pytest.fixture
async def fake() -> AsyncIterator[FakeHeosServer]:
    server = await FakeHeosServer().start()
    yield server
    await server.stop()


def fast_client(port: int, host: str | None = "127.0.0.1") -> HeosClient:
    return HeosClient(host, port, command_timeout=1.0, heartbeat_interval=0.2,
                      backoff_min=0.05, backoff_max=0.2, connect_timeout=1.0)


@pytest.fixture
async def client(fake: FakeHeosServer) -> AsyncIterator[HeosClient]:
    c = fast_client(fake.port)
    await c.start()
    assert await c.wait_connected(3)
    yield c
    await c.stop()


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(data_dir=tmp_path / "data", discovery=False, hosts=["127.0.0.1"], key_file=tmp_path / "etc" / "key")


@pytest.fixture
async def app_env(fake: FakeHeosServer, settings: Settings, act: FakeAct):
    """A started app wired to the fake device and fake ACT service, plus an HTTP client."""
    svc = build_services(settings, fast_client(fake.port, host=None))
    svc.power._transport = act.transport()
    svc.power.settle_timeout = 2.0
    svc.stream._transport = act.transport()
    svc.stream.read_delays = (0.05,)
    svc.amp_web._transport = act.transport()
    svc.amp_web.diagnose_after = 0.05
    app = create_app(settings, svc)
    async with app.router.lifespan_context(app):
        assert await svc.client.wait_connected(3)
        await wait_for(lambda: PID in svc.players.players and svc.storage.config.data.devices != [])
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test/api/v1") as http:
            yield app, svc, http
