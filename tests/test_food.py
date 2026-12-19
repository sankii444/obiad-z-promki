"""Co z ofert jest jedzeniem: pamięć ocen, brak modelu, listy słów (pipeline/food.py)."""
import json

from pipeline import food
from pipeline.llm import LLMError, VisionLLM


class FakeLLM:
    def __init__(self, bad=(), fail=False):
        self.bad, self.fail, self.asked = set(bad), fail, []

    def not_food(self, names):
        if self.fail:
            raise LLMError("żaden model nie odpowiedział")
        self.asked.append(names)
        return {i for i, n in enumerate(names, 1) if n in self.bad}


def offer(name, store="netto", ingredient=None, brand=None):
    return {"store": store, "name": name, "brand": brand, "ingredient": ingredient}


OFFERS = [offer("Petarda lontowa Bang"), offer("Chałwa waniliowa"), offer("Makaron świderki", ingredient="makaron"),
          offer("Piwo Żubr", "zabka"), offer("Płyn do naczyń Ludwik"), offer("Obrus", "dino")]


def test_names_are_asked_once_and_remembered(tmp_path):
    path, log = tmp_path / "cache" / "nazwy.json", []
    llm = FakeLLM(bad=["Petarda lontowa Bang", "Obrus"])
    kept = food.only_food(OFFERS, llm, path, log.append)
    assert [o["name"] for o in kept] == ["Chałwa waniliowa", "Makaron świderki"]
    assert "Makaron świderki" not in llm.asked[0]  # dopasowany do składnika: na pewno jedzenie
    assert json.loads(path.read_text(encoding="utf-8"))["petarda lontowa bang"] is False
    again = FakeLLM(bad=["Nowa świeczka"])
    assert len(food.only_food([*OFFERS, offer("Nowa świeczka")], again, path, log.append)) == 2
    assert again.asked == [["Nowa świeczka"]]  # tylko to, czego nie ma w pamięci


def test_without_a_model_only_the_word_lists_work(tmp_path):
    log = []
    kept = food.only_food(OFFERS, FakeLLM(fail=True), tmp_path / "nazwy.json", log.append)
    assert [o["name"] for o in kept] == ["Petarda lontowa Bang", "Chałwa waniliowa", "Makaron świderki", "Obrus"]
    assert "bez oceny" in log[0] and not (tmp_path / "nazwy.json").exists()


def test_reversed_answer_is_not_remembered(tmp_path):
    """Model wskazał jedzenie zamiast reszty: oferty zostają, a nazwy pójdą do oceny jeszcze raz."""
    log, names = [], [f"Baton numer {i}" for i in range(40)]
    offers = [offer(n) for n in names]
    assert len(food.only_food(offers, FakeLLM(bad=names[:30]), tmp_path / "nazwy.json", log.append)) == 40
    assert "odrzucił 30 z 40" in log[0] and not (tmp_path / "nazwy.json").exists()
    assert len(food.only_food(offers, FakeLLM(bad=names[:3]), tmp_path / "nazwy.json", log.append)) == 37


def test_model_answer_is_read_by_numbers(tmp_path, monkeypatch):
    llm = VisionLLM({"base_url": "http://x", "models": ["m"]}, tmp_path)
    monkeypatch.setattr(llm, "_chat", lambda content, max_tokens=0: '```json\n{"nie": [2, "3", 99, "x"]}\n```')
    assert llm.not_food(["Chleb", "Obrus", "Kret do rur"]) == {2, 3}
