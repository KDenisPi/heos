"""The amp's settings page (https://<ip>/settings/): network details and the CLI diagnosis."""

from heos_home.services.amp_web import READ_TYPES
from tests.conftest import PID, wait_for


async def test_network_details(app_env, act):
    _, svc, http = app_env
    r = await http.get(f"/devices/{PID}/network")
    assert r.status_code == 200
    body = r.json()
    ip = svc.power.device_ip(PID)
    assert body == {
        "settings_url": f"https://{ip}/settings/",
        "interface": "wifi", "name": "wlan0", "dhcp": True, "ip": "192.0.2.10", "netmask": "255.255.255.0",
        "gateway": "192.0.2.1", "dns": ["192.0.2.1"], "ssid": "Home", "security": "WPA2-AES",
        "wireless_state": "LINK_READY", "cli_port": True,
    }


async def test_only_harmless_types_are_read(app_env, act):
    _, _, http = app_env
    await http.get(f"/devices/{PID}/network")
    assert set(act.config_reads) <= set(READ_TYPES.values())
    assert 10 not in READ_TYPES.values() and 26 not in READ_TYPES.values()  # Wi-Fi / AirPlay passwords


async def test_network_page_unreachable_is_502(app_env, act):
    _, _, http = app_env
    act.web_reachable = False
    r = await http.get(f"/devices/{PID}/network")
    assert r.status_code == 502 and r.json()["error"]["code"] == "amp_web_error"


async def test_unknown_device_is_404(app_env):
    _, _, http = app_env
    assert (await http.get("/devices/999/network")).status_code == 404


async def test_diagnosis_cli_port_off(app_env, act, fake):
    _, svc, _ = app_env
    act.cli_port_flag = "0"
    queue = svc.bus.subscribe()
    fake.refuse_connections = True
    await fake.drop_connections()
    await wait_for(lambda: svc.amp_web.diagnosis is not None, timeout=5)
    d = svc.amp_web.diagnosis
    assert d["code"] == "cli_port_off" and d["settings_url"].endswith("/settings/")
    events = []
    while not queue.empty():
        events.append(queue.get_nowait())
    assert any(e["type"] == "diagnosis" and e["data"]["diagnosis"] == d for e in events)
    # Back on: the diagnosis clears.
    fake.refuse_connections = False
    await wait_for(lambda: svc.client.connected, timeout=5)
    await wait_for(lambda: svc.amp_web.diagnosis is None)


async def test_diagnosis_amp_unreachable(app_env, act, fake):
    _, svc, _ = app_env
    act.web_reachable = False
    fake.refuse_connections = True
    await fake.drop_connections()
    await wait_for(lambda: svc.amp_web.diagnosis is not None, timeout=5)
    assert svc.amp_web.diagnosis["code"] == "amp_unreachable"


async def test_no_diagnosis_when_cli_port_is_on(app_env, act, fake):
    _, svc, _ = app_env
    fake.refuse_connections = True
    await fake.drop_connections()
    await wait_for(lambda: 35 in act.config_reads, timeout=5)
    assert svc.amp_web.diagnosis is None
