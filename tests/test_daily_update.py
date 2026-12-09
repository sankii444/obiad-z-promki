"""Logika publikacji z tools/daily_update.py na tymczasowym repozytorium git (bez sieci, bez push)."""
import importlib.util
import io
import json
import pathlib
import subprocess

import pytest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "tools" / "daily_update.py"
spec = importlib.util.spec_from_file_location("daily_update", SCRIPT)
du = importlib.util.module_from_spec(spec)
spec.loader.exec_module(du)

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


def commits(path):
    return int(git(path, "rev-list", "--count", "HEAD").stdout)


def test_unchanged_file_gives_no_commit(repo):
    path, _ = repo
    assert du.publish(push=False) == 0
    assert commits(path) == 1


def test_timestamp_only_change_is_dropped(repo):
    path, f = repo
    f.write_text(json.dumps(dict(BASE, generated_at="2026-12-10T09:30", today="2026-12-10")), encoding="utf-8")
    assert du.publish(push=False) == 0
    assert commits(path) == 1
    assert git(path, "status", "--porcelain").stdout == ""  # plik przywrócony z repo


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


def test_other_branch_is_not_used(repo):
    path, f = repo
    git(path, "checkout", "-q", "-b", "proba")
    f.write_text(json.dumps(dict(BASE, offers=[])), encoding="utf-8")
    assert du.publish(push=False) == 1
    assert commits(path) == 1
