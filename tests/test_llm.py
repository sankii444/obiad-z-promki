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


# ------------------------------------------------------------------ warunki cen z obrazu strony (Dino)

PRODUCTS = ["Kasza jęczmienna 2,5 kg — 3,89 zł", "Fasola piękny Jaś 500 g — 4,99 zł", "Bułka tarta 500 g — 2,95 zł"]


def test_limit_of_requests_per_run_stops_without_blaming_the_model(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(L.requests, "post", lambda url, json, headers, timeout: calls.append(1) or ok("odp"))
    v = L.VisionLLM({"base_url": "http://x/v1", "models": ["a"], "max_calls": 2}, tmp_path)
    assert v._chat(MSG) == v._chat(MSG) == "odp"
    with pytest.raises(L.LLMError, match="limit 2"):
        v._chat(MSG)
    assert len(calls) == 2 and not v.failed and v._available() == ["a"]
    assert v.usage() == "a 2, wykorzystany limit 2 zapytań"


def test_requests_keep_a_gap(tmp_path, monkeypatch):
    clock, waits = [100.0], []
    monkeypatch.setattr(L.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(L.time, "sleep", lambda s: waits.append(s) or clock.__setitem__(0, clock[0] + s))
    monkeypatch.setattr(L.requests, "post", lambda url, json, headers, timeout: ok("odp"))
    v = L.VisionLLM({"base_url": "http://x/v1", "models": ["a"], "min_interval_s": 4}, tmp_path)
    v._chat(MSG)
    v._chat(MSG)  # zaraz po pierwszym: czeka 4 s
    clock[0] += 10
    v._chat(MSG)  # po przerwie: bez czekania
    assert waits == [4.0]


@pytest.mark.parametrize("answers, refused", [
    ([Resp(403, text="API key not valid")], True),
    ([Resp(404, text="model not found")], True),
    ([Resp(429, text="quota")], False),          # dzienny limit mija sam
    ([Resp(403), ok("odp")], False),             # drugi model odpowiada
])
def test_model_refusing_every_request(tmp_path, monkeypatch, answers, refused):
    replies = iter(answers * 10)
    monkeypatch.setattr(L.requests, "post", lambda url, json, headers, timeout: next(replies))
    v = make(tmp_path, ["a", "b"])
    try:
        v._chat(MSG)
    except L.LLMError:
        pass
    assert v.refused() is refused


def test_key_and_address_for_gemini(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setenv("KLUCZ_TESTOWY", "abc")
    monkeypatch.setattr(L.requests, "post", lambda url, json, headers, timeout: seen.append((url, headers, json["model"]))
                        or ok("odp"))
    cfg = {"base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key_env": "KLUCZ_TESTOWY",
           "models": ["gemini-3.1-flash-lite"]}
    L.VisionLLM(cfg, tmp_path)._chat(MSG)
    assert seen == [("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
                     {"Authorization": "Bearer abc"}, "gemini-3.1-flash-lite")]


def test_read_conditions_maps_answers_by_number_and_remembers_them(tmp_path, monkeypatch):
    calls = []
    reply = '```json\n{"products": [{"n": 3, "found": true, "min_qty": 3}, {"n": "1", "found": true, "min_qty": 3, ' \
            '"single_price": 4.79}, {"n": 7, "min_qty": 2}]}\n```'

    def post(url, json, headers, timeout):
        calls.append(json["messages"][0]["content"][0]["text"])
        return ok(reply)

    monkeypatch.setattr(L.requests, "post", post)
    v = make(tmp_path, ["a"])
    assert not v.has_conditions(b"img", "Dino", PRODUCTS)
    out = v.read_conditions(b"img", "Dino", PRODUCTS)
    assert out[0]["single_price"] == 4.79 and out[1] is None and out[2]["min_qty"] == 3  # numer 7 spoza listy pominięty
    assert "1. Kasza jęczmienna 2,5 kg — 3,89 zł\n2. Fasola" in calls[0] and "sieci Dino" in calls[0]
    assert v.has_conditions(b"img", "Dino", PRODUCTS)
    assert v.read_conditions(b"img", "Dino", PRODUCTS) == out and len(calls) == 1  # drugi raz z pamięci
    assert not v.has_conditions(b"img", "Dino", PRODUCTS[:2])  # inna lista produktów strony = nowe pytanie


def test_read_conditions_asks_again_only_after_an_unreadable_reply(tmp_path, monkeypatch):
    replies = iter([ok("nie wiem"), ok('{"products": [{"found": true, "min_qty": 2}, {"found": false}, {"min_qty": 1}]}')])
    monkeypatch.setattr(L.requests, "post", lambda url, json, headers, timeout: next(replies))
    out = make(tmp_path, ["a"]).read_conditions(b"img", "Dino", PRODUCTS)
    assert [r["min_qty"] if r and "min_qty" in r else None for r in out] == [2, None, 1]  # bez numerów: po kolei

    calls = []

    def down(url, json, headers, timeout):
        calls.append(1)
        return Resp(429, text="quota")

    monkeypatch.setattr(L.requests, "post", down)
    v = make(tmp_path / "b", ["a"])
    with pytest.raises(L.LLMError):
        v.read_conditions(b"img", "Dino", PRODUCTS)
    assert len(calls) == L.MAX_FAILS  # żaden model nie odpowiada: jedna seria pytań, potem model odpoczywa
    assert not v.has_conditions(b"img", "Dino", PRODUCTS)
