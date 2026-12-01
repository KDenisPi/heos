import html

from heos_home.services.stream_info import parse_position_info
from tests.conftest import PID, wait_for

# Shape of the real PM7000N answer (fw 3.139.175) for an Amazon station track.
AMAZON_DIDL = (
    '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" '
    'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="B0F8P7W5SC" parentID="playqueue" restricted="1">'
    "<dc:title>Impromptus, D. 935: No. 2</dc:title>"
    '<res protocolInfo="http-get:*:*:*" size="0" bitrate="253816" sampleFrequency="44100" duration="00:08:17">'
    "aiosws://amazon/station/x/?userinfo=SECRET</res>"
    '<desc id="audioFormat" nameSpace="urn:schemas-denon-com:metadata/" '
    'xmlns:aios="urn:schemas-denon-com:metadata/">AAC</desc>'
    "<upnp:class>object.item.audioItem.musicTrack.amazon</upnp:class></item></DIDL-Lite>"
)

FLAC_DIDL = (
    '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/">'
    '<item id="1" parentID="0" restricted="1"><dc:title>Track</dc:title>'
    '<res protocolInfo="http-get:*:audio/x-flac:*" sampleFrequency="96000" bitsPerSample="24" '
    'nrAudioChannels="2">http://nas/track.flac</res></item></DIDL-Lite>'
)


def response(didl: str) -> str:
    return f"<s:Envelope><s:Body><u:GetPositionInfoResponse><TrackMetaData>{html.escape(didl)}</TrackMetaData>" \
           "<TrackURI>x</TrackURI></u:GetPositionInfoResponse></s:Body></s:Envelope>"


def test_parse_amazon_stream():
    assert parse_position_info(response(AMAZON_DIDL)) == {
        "codec": "AAC", "bitrate_kbps": 254, "sample_rate": 44100, "bit_depth": None, "channels": None,
    }


def test_parse_codec_from_mime_type():
    assert parse_position_info(response(FLAC_DIDL)) == {
        "codec": "FLAC", "bitrate_kbps": None, "sample_rate": 96000, "bit_depth": 24, "channels": 2,
    }


def test_parse_nothing():
    assert parse_position_info("<TrackMetaData>NOT_IMPLEMENTED</TrackMetaData>") is None
    assert parse_position_info("<TrackMetaData></TrackMetaData>") is None
    assert parse_position_info("<TrackMetaData>&lt;broken</TrackMetaData>") is None
    assert parse_position_info("no metadata") is None


async def test_stream_info_follows_playback(app_env, act):
    _, svc, http = app_env
    act.track_metadata = AMAZON_DIDL
    queue = svc.bus.subscribe()
    await http.post(f"/players/{PID}/transport", json={"action": "play"})
    await wait_for(lambda: svc.players.players[PID].stream is not None)
    stream = (await http.get(f"/players/{PID}/state")).json()["stream"]
    assert stream["codec"] == "AAC" and stream["bitrate_kbps"] == 254
    events = []
    while not queue.empty():
        events.append(queue.get_nowait())
    assert any(e["type"] == "stream" and e["data"]["stream"] == stream for e in events)
    assert "SECRET" not in str(events)


async def test_no_stream_info_for_inputs(app_env, act):
    _, svc, http = app_env
    act.track_metadata = AMAZON_DIDL
    await http.post(f"/players/{PID}/transport", json={"action": "play"})
    await wait_for(lambda: svc.players.players[PID].stream is not None)
    r = await http.put(f"/players/{PID}/input", json={"input": "inputs/phono"})
    assert r.status_code < 300
    await wait_for(lambda: svc.players.players[PID].input == "inputs/phono")
    await wait_for(lambda: svc.players.players[PID].stream is None)
