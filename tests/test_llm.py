"""Przełączanie modeli w kliencie LLM (bez sieci: requests.post i zegar są podmienione)."""
import pytest

from pipeline import llm as L


class Resp:
    def __init__(self, status, payload=None, text=""):
        self.status_code = status
        self._payload = payload
        self.text = text

    def json(self):
        if self._payload is None:
            raise ValueError("brak JSON")
        return self._payload


def ok(text):
    return Resp(200, {"choices": [{"message": {"content": text}}]})


MSG = [{"type": "text", "text": "x"}]


def make(tmp_path, models):
    return L.VisionLLM({"base_url": "http://x/v1", "models": models, "timeout_s": 5}, tmp_path)


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    monkeypatch.setattr(L.time, "sleep", lambda s: None)


def test_falls_back_and_rests_failing_model(tmp_path, monkeypatch):
    calls = []

    def post(url, json, headers, timeout):
        calls.append(json["model"])
        return Resp(502, text="queue budget") if json["model"] == "a" else ok("odp")

    monkeypatch.setattr(L.requests, "post", post)
    v = make(tmp_path, ["a", "b"])
    assert [v._chat(MSG) for _ in range(3)] == ["odp"] * 3
    # po MAX_FAILS porażkach z rzędu "a" odpoczywa, więc trzecie zapytanie idzie od razu do "b"
    assert calls == ["a", "b", "a", "b", "b"]
    assert v.used["b"] == 3 and v.failed["a"] == 2 and v.calls == 3
    assert v.usage() == "a 0 (2 błędów), b 3"


def test_all_models_failing_gives_error_quickly(tmp_path, monkeypatch):
    calls = []

    def post(url, json, headers, timeout):
        calls.append(json["model"])
        return Resp(429, text="quota")

    monkeypatch.setattr(L.requests, "post", post)
    v = make(tmp_path, ["a", "b"])
    with pytest.raises(L.LLMError):
        v._chat(MSG)
    assert calls == ["a", "b", "a", "b"]
    with pytest.raises(L.LLMError):
        v._chat(MSG)
    assert len(calls) == 4  # odpoczywające modele nie są wołane, błąd przychodzi od razu


def test_resting_model_comes_back_after_cooldown(tmp_path, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(L.time, "monotonic", lambda: clock[0])
    broken = {"a"}
    calls = []

    def post(url, json, headers, timeout):
        calls.append(json["model"])
        return Resp(503) if json["model"] in broken else ok(json["model"])

    monkeypatch.setattr(L.requests, "post", post)
    v = make(tmp_path, ["a", "b"])
    v._chat(MSG)
    v._chat(MSG)
    assert v._chat(MSG) == "b" and calls[-1] == "b"
    broken.clear()
    clock[0] += L.MODEL_COOLDOWN_S + 1
    assert v._chat(MSG) == "a"


def test_rest_grows_each_time(tmp_path, monkeypatch):
    clock = [0.0]
    monkeypatch.setattr(L.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(L.requests, "post",
                        lambda url, json, headers, timeout: Resp(503) if json["model"] == "a" else ok("b"))
    v = make(tmp_path, ["a", "b"])
    v._chat(MSG)
    v._chat(MSG)  # "a" zawodzi dwa razy -> pierwszy odpoczynek
    assert v._resting["a"] == L.FIRST_COOLDOWN_S
    clock[0] = L.FIRST_COOLDOWN_S + 1
    v._chat(MSG)
    v._chat(MSG)  # po powrocie znowu dwa razy -> odpoczynek dwa razy dłuższy
    assert v._resting["a"] == clock[0] + 2 * L.FIRST_COOLDOWN_S
    for _ in range(10):
        clock[0] = v._resting["a"] + 1
        v._chat(MSG)
        v._chat(MSG)
    assert v._resting["a"] - clock[0] == L.MODEL_COOLDOWN_S  # nie dłużej niż limit


def test_single_model_setting_still_works(tmp_path):
    v = L.VisionLLM({"base_url": "http://x/v1", "model": "auto"}, tmp_path)
    assert v.models == ["auto"]
