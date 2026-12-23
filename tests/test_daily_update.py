"""Publikacja ofert z laptopa (tools/daily_update.py) i z serwera GitHuba (tools/github_update.py) na tymczasowych
repozytoriach git (bez sieci: "GitHub" to folder obok)."""
import datetime as dt
import importlib.util
import io
import json
import pathlib
import shutil
import subprocess
import sys

import pytest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "tools" / "daily_update.py"
spec = importlib.util.spec_from_file_location("daily_update", SCRIPT)
du = importlib.util.module_from_spec(spec)
spec.loader.exec_module(du)
sys.modules["daily_update"] = du  # github_update korzysta z tych samych funkcji (i z podmienionego ROOT)
sys.path.insert(0, str(SCRIPT.parent))
import github_update as gu  # noqa: E402

BASE = {"generated_at": "2026-12-09T10:00", "today": "2026-12-09", "stores": {"lidl": {"name": "Lidl"}},
        "offers": [{"store": "lidl", "name": "Masło"}]}


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True, encoding="utf-8")


@pytest.fixture
def repo(tmp_path, monkeypatch):
    git(tmp_path, "init", "-q", "-b", "main")
    for k, v in (("user.name", "test"), ("user.email", "test@example.com"), ("commit.gpgsign", "false")):
        git(tmp_path, "config", k, v)
    f = tmp_path / "app" / "data" / "offers.json"
    f.parent.mkdir(parents=True)
    f.write_text(json.dumps(BASE, ensure_ascii=False), encoding="utf-8")
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-q", "-m", "start")
    monkeypatch.setattr(du, "ROOT", tmp_path)
    monkeypatch.setattr(du, "_log", io.StringIO())
    return tmp_path, f


def save(f, data):
    f.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8", newline="\r\n")


def offers(*names, when="2026-12-10T09:30", **stores):
    return {"generated_at": when, "today": when[:10], "stores": stores or BASE["stores"],
            "offers": [{"store": "lidl", "name": n, "price": i} for i, n in enumerate(names)]}


@pytest.fixture
def github(repo, tmp_path_factory):
    """Zdalne repozytorium i jego drugi klon, z którego commituje serwer GitHuba."""
    path, f = repo
    (path / "pipeline").mkdir()
    (path / "pipeline" / "nazwy.json").write_text('{\n"maslo": true\n}', encoding="utf-8")
    (path / "README.md").write_text("Opis\n", encoding="utf-8")
    shutil.copy(SCRIPT.parents[1] / ".gitattributes", path)
    save(f, offers(*[f"Produkt {i}" for i in range(40)], when="2026-12-09T10:00"))
    git(path, "add", "-A")
    git(path, "commit", "-q", "-m", "dane")
    remote, server = tmp_path_factory.mktemp("zdalne"), tmp_path_factory.mktemp("serwer")
    git(remote, "init", "-q", "--bare", "-b", "main")
    git(path, "remote", "add", "origin", str(remote))
    git(path, "push", "-q", "origin", "main")
    git(server, "clone", "-q", str(remote), ".")
    for k, v in (("user.name", "serwer"), ("user.email", "s@example.com"), ("commit.gpgsign", "false")):
        git(server, "config", k, v)
    return path, f, server


def server_commit(server, name, data):
    f = server / name
    f.write_text(data, encoding="utf-8") if isinstance(data, str) else save(f, data)
    git(server, "commit", "-q", "-am", "z GitHuba")
    git(server, "push", "-q", "origin", "main")


def on_github(server, name):
    git(server, "pull", "-q", "--ff-only", "origin", "main")
    return (server / name).read_bytes()


def commits(path):
    return int(git(path, "rev-list", "--count", "HEAD").stdout)


def test_unchanged_file_gives_no_commit(repo):
    path, _ = repo
    assert du.publish(push=False) == 0
    assert commits(path) == 1


def test_another_reading_on_the_same_day_is_dropped(repo):
    path, f = repo
    f.write_text(json.dumps(dict(BASE, generated_at="2026-12-09T17:59")), encoding="utf-8")
    assert du.publish(push=False) == 0
    assert commits(path) == 1
    assert git(path, "status", "--porcelain").stdout == ""  # plik przywrócony z repo


def test_first_reading_of_a_day_is_saved_even_without_new_offers(repo):
    """Po dacie odczytu aplikacja i zadanie GitHuba poznają, że dzisiejszy odczyt już był."""
    path, f = repo
    day = dict(BASE, generated_at="2026-12-10T09:30", today="2026-12-10", stores={"lidl": {"name": "Lidl", "checked": "2026-12-10T09:30"}})
    f.write_text(json.dumps(day), encoding="utf-8")
    assert du.publish(push=False) == 0 and commits(path) == 2
    f.write_text(json.dumps(dict(day, generated_at="2026-12-10T12:00", stores={"lidl": {"name": "Lidl", "checked": "2026-12-10T12:00"}})),
                 encoding="utf-8")
    assert du.publish(push=False) == 0 and commits(path) == 2


def test_changed_offers_are_committed_alone(repo):
    path, f = repo
    (path / "notatki.txt").write_text("cudze zmiany")
    git(path, "add", "notatki.txt")  # coś już dodanego do indeksu nie może trafić do commita z ofertami
    f.write_text(json.dumps(dict(BASE, offers=BASE["offers"] + [{"store": "lidl", "name": "Jajka"}]),
                            ensure_ascii=False), encoding="utf-8")
    assert du.publish(push=False) == 0
    assert commits(path) == 2
    subject = git(path, "log", "-1", "--format=%s").stdout.strip()
    assert subject.startswith("Oferty z gazetek ") and subject.endswith(": Lidl 2")
    assert git(path, "show", "--name-only", "--format=", "HEAD").stdout.split() == ["app/data/offers.json"]
    assert "A  notatki.txt" in git(path, "status", "--porcelain").stdout


def test_names_are_committed_even_without_new_offers(github):
    path, f, _ = github
    (path / "pipeline" / "nazwy.json").write_text('{\n"maslo": true,\n"petarda": false\n}', encoding="utf-8")
    save(f, offers(*[f"Produkt {i}" for i in range(40)], when="2026-12-09T15:00"))  # te same oferty, nowy czas
    assert du.publish(push=False) == 0
    assert git(path, "show", "--name-only", "--format=%s", "HEAD").stdout.split("\n")[0].startswith("Nazwy produktów")
    assert git(path, "show", "--name-only", "--format=", "HEAD").stdout.split() == ["pipeline/nazwy.json"]


def test_update_made_by_github_is_taken_before_reading(github):
    path, f, server = github
    (path / "README.md").write_text("Opis w trakcie pisania\n", encoding="utf-8")
    server_commit(server, "app/data/offers.json", offers("Świeże z Netto"))
    du.sync()
    assert json.loads(f.read_text(encoding="utf-8"))["offers"][0]["name"] == "Świeże z Netto"
    assert (path / "README.md").read_text(encoding="utf-8") == "Opis w trakcie pisania\n"  # cudze zmiany zostają
    du.sync()  # nic nowego: bez zmian i bez błędu
    assert commits(path) == 3


def test_our_fuller_data_win_when_github_saved_the_same_file(github):
    """GitHub zmienił początek listy, laptop koniec: scalenie linia po linii dałoby mieszankę dwóch plików."""
    path, f, server = github
    names = [f"Produkt {i}" for i in range(40)]
    server_commit(server, "app/data/offers.json", offers("Z GitHuba", *names[1:]))
    server_commit(server, "README.md", "Opis poprawiony na GitHubie\n")
    save(f, offers(*names[:-1], "Z laptopa"))
    (path / "pipeline" / "nazwy.json").write_text('{\n"maslo": true,\n"kalendarz": false\n}', encoding="utf-8")
    mine = f.read_bytes()
    assert du.publish(push=True) == 0
    assert f.read_bytes() == mine == on_github(server, "app/data/offers.json")
    assert b"kalendarz" in on_github(server, "pipeline/nazwy.json")
    assert on_github(server, "README.md").decode("utf-8").strip() == "Opis poprawiony na GitHubie"
    assert commits(path) == 5 and git(path, "status", "--porcelain").stdout == ""


def test_two_days_without_a_push_are_also_joined(github):
    path, f, server = github
    for day in ("Dzień 1", "Dzień 2"):
        save(f, offers(day))
        assert du.publish(push=False) == 0
    server_commit(server, "app/data/offers.json", offers("Z GitHuba"))
    save(f, offers("Dzień 3"))
    assert du.publish(push=True) == 0
    assert "Dzień 3".encode() in on_github(server, "app/data/offers.json")


def test_conflict_in_another_file_is_left_for_a_human(github):
    path, f, server = github
    server_commit(server, "README.md", "Opis z GitHuba\n")
    (path / "README.md").write_text("Opis z laptopa\n", encoding="utf-8")
    git(path, "commit", "-q", "-am", "opis")
    save(f, offers("Z laptopa"))
    assert du.publish(push=True) == 1
    assert "Nie udało się połączyć" in du._log.getvalue()
    assert on_github(server, "README.md").decode("utf-8").strip() == "Opis z GitHuba"
    assert "rebase" not in git(path, "status").stdout and "Opis z laptopa" in (path / "README.md").read_text(encoding="utf-8")


@pytest.fixture
def offline(github, monkeypatch):
    """Brak internetu: folder udający GitHuba znika, a wraca w trakcie pierwszego czekania."""
    path = github[0]
    remote = pathlib.Path(git(path, "remote", "get-url", "origin").stdout.strip())
    hidden = remote.with_name(remote.name + "-bez-sieci")
    waits = []

    def back(seconds=0):
        waits.append(seconds)
        if hidden.exists():
            hidden.rename(remote)
    monkeypatch.setattr(du.time, "sleep", back)
    return lambda: remote.rename(hidden), back, waits


def test_reading_waits_for_the_network_after_the_laptop_wakes_up(github, offline):
    path, f, server = github
    server_commit(server, "app/data/offers.json", offers("Świeże z Netto"))
    disconnect, _, waits = offline
    disconnect()
    du.sync()
    assert len(waits) == 1 and "Świeże z Netto" in f.read_text(encoding="utf-8")


def test_push_waits_for_a_broken_connection(github, offline):
    path, f, server = github
    save(f, offers("Z laptopa"))
    disconnect, _, waits = offline
    disconnect()
    assert du.publish(push=True) == 0
    assert len(waits) == 1 and "Z laptopa".encode() in on_github(server, "app/data/offers.json")


def test_offers_not_sent_before_are_sent_even_without_new_ones(github, offline, monkeypatch):
    path, f, server = github
    save(f, offers("Z laptopa"))
    disconnect, back, _ = offline
    disconnect()
    monkeypatch.setattr(du, "NET_WAIT_S", -1)
    assert du.publish(push=True) == 1 and commits(path) == 3  # commit zostaje na laptopie
    back()
    du.sync()
    save(f, offers("Z laptopa", when="2026-12-10T12:00"))  # drugi odczyt: te same oferty
    assert du.publish(push=True) == 0
    assert "Z laptopa".encode() in on_github(server, "app/data/offers.json")
    assert du.publish(push=True) == 0 and "Nic do wysłania" in du._log.getvalue()


# ------------------------------------------------------------------ zapasowa aktualizacja na serwerze GitHuba
NOW = dt.datetime.now().isoformat(timespec="minutes")


@pytest.fixture(autouse=True)
def no_key(monkeypatch):
    """Bez sekretu GEMINI_API_KEY, jak na laptopie; testy z kluczem ustawiają go same."""
    monkeypatch.delenv(gu.KEY, raising=False)


def store(name, checked=None, **kw):
    return {"name": name, "leaflets": [], "error": None, "checked": checked, **kw}


@pytest.fixture
def server(github, monkeypatch):
    """Serwer GitHuba: gu działa w klonie, a odczyt gazetek i start publikacji strony są udawane."""
    laptop, _, clone = github
    f = clone / "app" / "data" / "offers.json"
    git(laptop, "config", "user.name", "laptop")
    monkeypatch.setattr(du, "ROOT", clone)
    calls = {"read": [], "site": 0}

    def serve(before, after, meanwhile=lambda: None, rc=0):
        save(f, before)
        git(clone, "commit", "-q", "-am", "stan przed")
        git(clone, "push", "-q", "origin", "main")
        git(laptop, "pull", "-q", "--ff-only", "origin", "main")

        def read(stores, trial=False):
            calls["read"].append(stores)
            if rc in (0, 4):
                save(f, after)
            meanwhile()
            return rc, "przebieg odczytu"
        monkeypatch.setattr(gu, "read", read)
        monkeypatch.setattr(gu, "publish_site", lambda: calls.__setitem__("site", calls["site"] + 1))
        monkeypatch.setattr(gu, "site_time", lambda: before["generated_at"])
        return calls
    return serve, laptop, clone


def remote_main(laptop):
    git(laptop, "fetch", "-q", "origin")
    data = json.loads(git(laptop, "show", "origin/main:app/data/offers.json").stdout)
    return data, git(laptop, "log", "-1", "--format=%an: %s", "origin/main").stdout.strip()


@pytest.mark.parametrize("now, checked, due", [
    ("2026-12-21T10:20", "2026-12-20T09:38", False),  # laptop mógł dopiero co wstać: do 11:00 czekamy na niego
    ("2026-12-21T11:05", "2026-12-20T09:38", True),
    ("2026-12-21T23:50", "2026-12-21T09:38", False),
    ("2026-12-22T02:12", "2026-12-21T09:38", False),  # noc po zwykłym dniu
    ("2026-12-22T02:12", "2026-12-20T09:38", True),   # wczoraj nie czytał nikt (zegar GitHuba ominął dzień)
    ("2026-12-22T02:12", None, True),
])
def test_when_github_stands_in_for_the_laptop(now, checked, due):
    data = offers("A", **{s: store(s, checked) for s in gu.DIRECT})
    assert gu.to_refresh(data, dt.datetime.fromisoformat(now)) == (list(gu.DIRECT) if due else [])


ALL = list(gu.DIRECT + gu.WITH_MODEL)


@pytest.mark.parametrize("key, due", [("", list(gu.DIRECT)), (" ", list(gu.DIRECT)), ("klucz", ALL)])
def test_with_a_key_github_also_reads_leaflets_with_the_model(monkeypatch, key, due):
    monkeypatch.setenv(gu.KEY, key)
    data = offers("A", **{s: store(s, "2026-12-20T09:38") for s in ALL})
    assert gu.to_refresh(data, dt.datetime.fromisoformat("2026-12-21T12:00")) == due


@pytest.mark.parametrize("now, valid_to, due", [
    ("2026-12-21T12:00", "2026-12-24", True),
    ("2026-12-21T10:00", "2026-12-24", False),  # do 11:00 doczyta ją laptop
    ("2026-12-21T12:00", "2026-12-20", False),  # gazetka już nieważna
])
def test_leaflet_read_in_part_is_finished_the_same_day(monkeypatch, now, valid_to, due):
    monkeypatch.setenv(gu.KEY, "klucz")
    data = offers("A", **{s: store(s, "2026-12-21T09:38") for s in ALL})
    data["stores"]["lidl"]["leaflets"] = [
        {"id": "a", "title": "A", "valid_from": "2026-12-17", "valid_to": valid_to, "read": False},
        {"id": "b", "title": "B", "valid_from": "2026-12-17", "valid_to": "2026-12-24", "read": True}]
    assert gu.to_refresh(data, dt.datetime.fromisoformat(now)) == (["lidl"] if due else [])


@pytest.mark.parametrize("key, trial, extra", [
    ("", False, ["--cache-only"]), ("", True, ["--cache-only"]), ("klucz", False, []),
    ("klucz", True, ["--max-pages", "6"])])
def test_command_for_reading(monkeypatch, key, trial, extra):
    monkeypatch.setenv(gu.KEY, key)
    seen = []
    monkeypatch.setattr(gu.subprocess, "run", lambda cmd, **kw: seen.append(cmd) or subprocess.CompletedProcess(cmd, 0, "log"))
    assert gu.read(["lidl", "dino"], trial=trial) == (0, "log")
    assert seen[0][3:] == ["-m", "pipeline.run", "--only", "lidl,dino", "--github", *extra]


def test_trial_with_a_key_reads_the_newest_leaflets_again(server, monkeypatch):
    serve, laptop, _ = server
    monkeypatch.setenv(gu.KEY, "klucz")
    every = {s: store(s, NOW) for s in ALL}
    every["lidl"]["leaflets"] = [
        {"id": "s", "title": "Stara", "valid_from": "2026-12-14", "valid_to": "2026-12-30", "read": True},
        {"id": "n", "title": "Nowa", "valid_from": "2026-12-17", "valid_to": "2026-12-30", "read": True}]
    before = offers("A", **every)
    before["offers"] += [{"store": "lidl", "name": "Ze starej", "leaflet": "Stara"},
                         {"store": "lidl", "name": "Z nowej", "leaflet": "Nowa"}]
    serve(before, offers("B", **every))
    read, seen = gu.read, {}

    def spy(stores, trial=False):
        data = gu.load()
        seen.update(stores=stores, trial=trial, names=[o["name"] for o in data["offers"]],
                    read={m["id"]: m["read"] for m in data["stores"]["lidl"]["leaflets"]})
        return read(stores, trial)
    monkeypatch.setattr(gu, "read", spy)
    assert gu.main(["--proba", "testy/promocje-9"]) == 0
    assert seen == {"stores": ALL, "trial": True, "names": ["A", "Ze starej"], "read": {"s": True, "n": False}}
    assert remote_main(laptop)[1].endswith("stan przed")


def test_github_stays_idle_after_the_laptop(server):
    serve, laptop, _ = server
    calls = serve(offers("A", netto=store("Netto", NOW), aldi=store("Aldi", NOW), dino=store("Dino", NOW)), offers("B"))
    assert gu.main([]) == 0
    assert calls == {"read": [], "site": 0} and remote_main(laptop)[1].endswith("stan przed")


def test_github_reads_only_stores_nobody_checked_today(server):
    serve, laptop, _ = server
    old = "2026-12-09T09:38"
    calls = serve(offers("A", netto=store("Netto", NOW), aldi=store("Aldi", old), dino=store("Dino"), lidl=store("Lidl", old)),
                  offers("B", netto=store("Netto", NOW), aldi=store("Aldi", NOW), dino=store("Dino", NOW), lidl=store("Lidl", old)))
    assert gu.main([]) == 0
    assert calls == {"read": [["aldi", "dino"]], "site": 1}
    data, commit = remote_main(laptop)
    assert data["offers"][0]["name"] == "B" and commit.startswith("github-actions[bot]: Oferty z gazetek ")
    assert commit.endswith("(GitHub: aldi, dino)")
    assert gu.main([]) == 0 and len(calls["read"]) == 1  # drugie uruchomienie tego dnia nie ma już nic do zrobienia


def test_failed_publication_of_the_site_is_repeated(server, monkeypatch):
    serve, laptop, _ = server
    data = offers("A", **{s: store(s, NOW) for s in gu.DIRECT})  # laptop zrobił dziś swoje
    calls = serve(data, offers("B"))
    for shown, published in ((data["generated_at"], 0), ("", 0), ("2026-12-10T07:15", 1)):  # aktualna, nie odpowiada, stara
        monkeypatch.setattr(gu, "site_time", lambda: shown)
        assert gu.main([]) == 0
        assert calls == {"read": [], "site": published}


def test_reading_without_new_offers_is_still_saved_once_a_day(server, monkeypatch):
    """Zadanie rusza wiele razy na dobę: bez zapisanej daty czytałoby sklepy za każdym razem od nowa."""
    serve, laptop, _ = server
    calls = serve(offers("A", netto=store("Netto")), offers("A", when=NOW, **{s: store(s, NOW) for s in gu.DIRECT}))
    monkeypatch.setattr(gu, "site_time", lambda: NOW)
    assert gu.main([]) == 0 and gu.main([]) == 0
    assert calls == {"read": [["netto", "aldi", "dino"]], "site": 1}
    assert remote_main(laptop)[1].endswith("(GitHub: netto, aldi, dino)")


def test_site_time_comes_from_the_live_file(monkeypatch):
    monkeypatch.setattr(du, "_log", io.StringIO())
    asked = []
    monkeypatch.setattr(gu.urllib.request, "urlopen", lambda url, timeout: asked.append(url) or io.BytesIO(json.dumps(BASE).encode()))
    assert gu.site_time() == BASE["generated_at"] and asked[0].startswith(gu.SITE + "?t=")  # ?t= omija pamięć podręczną

    def offline(url, timeout):
        raise OSError("brak sieci")
    monkeypatch.setattr(gu.urllib.request, "urlopen", offline)
    assert gu.site_time() == "" and "brak sieci" in du._log.getvalue()


def test_check_tells_the_workflow_what_is_left(server, monkeypatch, tmp_path):
    serve, _, _ = server
    out = tmp_path / "output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    calls = serve(offers("A", netto=store("Netto", NOW), aldi=store("Aldi", "2026-12-09T09:38"), dino=store("Dino")), offers("B"))
    assert gu.main(["--sprawdz"]) == 0 and out.read_text() == "sklepy=aldi,dino\n"
    serve(offers("A2", **{s: store(s, NOW) for s in gu.DIRECT}), offers("B"))
    out.unlink()
    assert gu.main(["--sprawdz"]) == 0 and out.read_text() == "sklepy=\n"  # pusta lista: dalsze kroki się nie uruchomią
    assert calls == {"read": [], "site": 0}


def test_later_step_uses_the_list_from_the_check(server):
    """Biblioteki instalują się według listy z --sprawdz; gdyby w międzyczasie wybiła 11:00, odczyt ruszyłby bez nich."""
    serve, _, _ = server
    calls = serve(offers("A"), offers("B", aldi=store("Aldi", NOW)))
    assert gu.main(["--sklepy", ""]) == 0 and calls["read"] == []
    assert gu.main(["--sklepy", "aldi"]) == 0 and calls["read"] == [["aldi"]]


def test_laptop_wins_when_it_saves_during_reading(server):
    serve, laptop, _ = server
    f = laptop / "app" / "data" / "offers.json"

    def meanwhile():
        save(f, offers("Z laptopa", netto=store("Netto", NOW)))
        git(laptop, "commit", "-q", "-am", "Oferty z laptopa")
        git(laptop, "push", "-q", "origin", "main")
    calls = serve(offers("A", netto=store("Netto")), offers("B", netto=store("Netto", NOW)), meanwhile)
    assert gu.main([]) == 0
    data, commit = remote_main(laptop)
    assert data["offers"][0]["name"] == "Z laptopa" and commit == "laptop: Oferty z laptopa" and calls["site"] == 0


def test_other_change_during_reading_is_kept(server):
    serve, laptop, _ = server

    def meanwhile():
        (laptop / "README.md").write_text("Nowy opis\n", encoding="utf-8")
        git(laptop, "commit", "-q", "-am", "opis")
        git(laptop, "push", "-q", "origin", "main")
    calls = serve(offers("A", netto=store("Netto")), offers("B", netto=store("Netto", NOW)), meanwhile)
    assert gu.main([]) == 0
    data, _ = remote_main(laptop)
    assert data["offers"][0]["name"] == "B" and calls["site"] == 1
    assert git(laptop, "show", "origin/main:README.md").stdout.strip() == "Nowy opis"


@pytest.mark.parametrize("days, code", [(2, 0), (3, 1), (4, 0)])
def test_no_answer_from_stores_gives_an_email_only_on_the_third_day(server, days, code):
    serve, laptop, _ = server
    last = (dt.datetime.now() - dt.timedelta(days=days)).isoformat(timespec="minutes")
    failed = {s: store(s, last, error="HTTPError: 403", stale=True) for s in gu.DIRECT}
    calls = serve(offers("A", **{s: store(s, last) for s in gu.DIRECT}), offers("A", **failed), rc=3)
    assert gu.main([]) == code
    assert calls["site"] == 0 and remote_main(laptop)[1].endswith("stan przed")


def test_model_refusing_requests_is_reported_after_saving_the_rest(server):
    serve, laptop, _ = server
    calls = serve(offers("A", netto=store("Netto")), offers("B", **{s: store(s, NOW) for s in gu.DIRECT}), rc=4)
    assert gu.main([]) == 1
    assert calls["site"] == 1 and remote_main(laptop)[1].endswith("(GitHub: netto, aldi, dino)")


def test_model_refusing_requests_is_reported_once_a_day(server, monkeypatch):
    serve, laptop, _ = server
    monkeypatch.setenv(gu.KEY, "zły")
    today = offers("A", **{s: store(s, NOW) for s in ALL})
    calls = serve(today, today, rc=4)
    assert gu.main(["--sklepy", "lidl"]) == 0  # sklep sprawdzony już dziś: tylko doczytanie gazetki, e-mail już był
    assert calls["read"] == [["lidl"]]


def test_crash_is_reported_at_once(server):
    serve, laptop, _ = server
    serve(offers("A2", netto=store("Netto")), offers("B"), rc=1)
    assert gu.main([]) == 1 and remote_main(laptop)[1].endswith("stan przed")


def test_trial_goes_to_its_own_branch(server, monkeypatch):
    serve, laptop, _ = server
    every = {s: store(s, NOW) for s in gu.DIRECT}
    before = offers("A", **every)
    before["offers"].append({"store": "dino", "name": "Z Dino", "price": 1.0})
    calls = serve(before, offers("B", **every))
    read, seen = gu.read, []
    monkeypatch.setattr(gu, "read", lambda stores, trial=False: seen.extend(o["name"] for o in gu.load()["offers"])
                        or read(stores, trial))
    assert gu.main(["--proba", "testy/oferty-7"]) == 0
    assert calls["read"] == [["netto", "aldi", "dino"]]
    assert seen == ["A"]  # produkty Dino udają nowe: próba ma sprawdzić też OCR
    assert remote_main(laptop)[1].endswith("stan przed")
    assert "przebieg odczytu" in git(laptop, "log", "-1", "--format=%B", "origin/testy/oferty-7").stdout


def test_other_branch_is_not_used(repo):
    path, f = repo
    git(path, "checkout", "-q", "-b", "proba")
    f.write_text(json.dumps(dict(BASE, offers=[])), encoding="utf-8")
    assert du.publish(push=False) == 1
    assert commits(path) == 1
