"""F6.6: Amazon / Favorites unavailable (HEOS account signed out, or the Amazon link expired)."""

from tests.conftest import PID, wait_for

AMAZON, FAVORITES = 13, 1028


async def sources(http):
    return {s["sid"]: s for s in (await http.get("/library/sources")).json()["sources"]}


async def test_expired_amazon_link_is_listed_greyed_out(app_env, fake):
    _, svc, http = app_env
    assert (await sources(http))[AMAZON]["available"] is True  # seen once: remembered
    assert "1" not in svc.storage.state.data.known_services  # never-linked Pandora is not
    fake.amazon_linked = False
    fake.emit("sources_changed", "")
    await wait_for(lambda: not svc.library._cache)
    src = await sources(http)
    amazon = src[AMAZON]
    assert (amazon["available"], amazon["reason"], amazon["account"]) == (False, "service_signed_out", None)
    assert "HEOS app" in amazon["message"]
    assert 1 not in src and src[FAVORITES]["available"] is True


async def test_heos_signed_out_gives_that_reason(app_env, fake):
    _, svc, http = app_env
    await sources(http)  # remember Amazon and Favorites
    await http.post("/account/sign-out")
    await wait_for(lambda: svc.players.account.get("signed_in") is False)
    src = await sources(http)
    for sid in (AMAZON, FAVORITES):
        assert (src[sid]["available"], src[sid]["reason"]) == (False, "heos_signed_out")
        assert "Settings" in src[sid]["message"]
    assert src[111]["available"] is True  # DLNA is unaffected


async def test_plays_on_unavailable_service_are_refused_clearly(app_env, fake):
    _, svc, http = app_env
    await sources(http)
    fake.amazon_linked = False
    svc.library.clear_cache()
    sent = len(fake.received)
    r = await http.post(f"/players/{PID}/play-stream", json={"sid": AMAZON, "mid": "catalog/albums/X/#chunk", "name": "X"})
    assert r.status_code == 409
    err = r.json()["error"]
    assert (err["code"], err["sid"], err["reason"]) == ("service_unavailable", AMAZON, "service_signed_out")
    r = await http.post(f"/players/{PID}/queue", json={"items": [{"sid": AMAZON, "cid": "c", "mid": "m"}], "mode": "end"})
    assert r.status_code == 409
    r = await http.get(f"/sources/{AMAZON}/browse")
    assert r.status_code == 409
    assert not any("play_stream" in c or "add_to_queue" in c for c in fake.received[sent:])


async def test_favorites_refused_when_signed_out(app_env, fake):
    _, svc, http = app_env
    await sources(http)
    await http.post("/account/sign-out")
    await wait_for(lambda: svc.players.account.get("signed_in") is False)
    r = await http.post(f"/players/{PID}/play-favorite", json={"mid": "anything"})
    assert r.status_code == 409 and r.json()["error"]["reason"] == "heos_signed_out"


async def test_playlist_load_refused_before_touching_queue(app_env, fake):
    _, svc, http = app_env
    await sources(http)
    m3u = '#EXTM3U\n#EXTINF:-1,T\n#EXTHEOS:{"sid":13,"cid":"c","mid":"m","title":"T"}\nheos://13/c/m\n'
    pl = (await http.post("/playlists/import", params={"name": "Amazon mix"}, content=m3u.encode())).json()
    fake.amazon_linked = False
    svc.library.clear_cache()
    sent = len(fake.received)
    r = await http.post(f"/playlists/{pl['id']}/load", json={"pid": PID, "mode": "replace"})
    assert r.status_code == 409
    assert not any("clear_queue" in c or "add_to_queue" in c for c in fake.received[sent:])


async def test_relinked_service_comes_back(app_env, fake):
    _, svc, http = app_env
    await sources(http)
    fake.amazon_linked = False
    svc.library.clear_cache()
    assert (await sources(http))[AMAZON]["available"] is False
    fake.amazon_linked = True
    fake.emit("sources_changed", "")
    await wait_for(lambda: not svc.library._cache)
    assert (await sources(http))[AMAZON]["available"] is True
