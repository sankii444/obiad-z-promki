"""HTTP z uprzejmym tempem (min. odstęp między zapytaniami do jednego hosta) i cache obrazów."""
from __future__ import annotations

import hashlib
import io
import pathlib
import threading
import time
from dataclasses import dataclass, field
from urllib.parse import urlparse

import requests
from PIL import Image

Image.MAX_IMAGE_PIXELS = None


@dataclass
class Page:
    number: int
    image_url: str | None = None          # obraz strony (pobierany i zmniejszany)
    jpeg: bytes | None = None             # albo gotowy obraz (np. wyrenderowany PDF)
    text: str | None = None               # tekst strony, jeśli źródło go udostępnia
    view_url: str | None = None           # link do tej strony dla człowieka
    offers: list | None = None            # gotowe oferty ze źródła (format jak z odczytu modelem)


@dataclass
class Leaflet:
    store: str
    id: str
    title: str
    url: str
    valid_from: "object"                  # datetime.date
    valid_to: "object"
    pages: list[Page] = field(default_factory=list)
    has_text: bool = False                # czy strony mają tekst (wtedy filtrujemy strony po tekście)
    dates_confirmed: bool = True          # False = daty zgadnięte, warto potwierdzić z okładki
    direct: bool = False                  # oferty podane wprost przez sklep (Page.offers) - bez odczytu modelem


class Net:
    def __init__(self, user_agent: str, cache_dir: pathlib.Path, min_interval: float = 1.0):
        self.s = requests.Session()
        self.s.headers.update({"User-Agent": user_agent, "Accept-Language": "pl-PL,pl;q=0.9"})
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.min_interval = min_interval
        self._host_locks: dict[str, threading.Lock] = {}
        self._last: dict[str, float] = {}
        self._guard = threading.Lock()

    def _polite(self, url: str) -> threading.Lock:
        host = urlparse(url).netloc
        with self._guard:
            lock = self._host_locks.setdefault(host, threading.Lock())
        return lock

    def get(self, url: str, timeout: int = 40) -> requests.Response:
        host = urlparse(url).netloc
        last_exc = None
        for attempt in range(3):
            lock = self._polite(url)
            with lock:
                wait = self._last.get(host, 0) + self.min_interval - time.monotonic()
                if wait > 0:
                    time.sleep(wait)
                try:
                    r = self.s.get(url, timeout=timeout)
                except requests.RequestException as e:
                    last_exc = e
                    r = None
                finally:
                    self._last[host] = time.monotonic()
            if r is not None and r.status_code < 400:
                return r
            if r is not None and r.status_code not in (429, 500, 502, 503, 504):
                r.raise_for_status()
            time.sleep(5 * (attempt + 1))
        if last_exc:
            raise last_exc
        r.raise_for_status()
        return r

    def text(self, url: str) -> str:
        r = self.get(url)
        r.encoding = r.encoding if r.encoding and r.encoding.lower() != "iso-8859-1" else "utf-8"
        return r.text

    def json(self, url: str):
        return self.get(url).json()

    def page_jpeg(self, url: str, max_side: int = 1600) -> bytes:
        """Pobiera obraz strony raz, zmniejsza do max_side i trzyma w cache jako JPEG."""
        key = hashlib.sha1(f"{url}|{max_side}".encode()).hexdigest()
        p = self.cache_dir / f"{key}.jpg"
        if p.exists() and p.stat().st_size > 0:
            return p.read_bytes()
        raw = self.get(url, timeout=120).content
        data = to_jpeg(raw, max_side)
        p.write_bytes(data)
        return data


def to_jpeg(raw: bytes, max_side: int = 1600, quality: int = 85) -> bytes:
    im = Image.open(io.BytesIO(raw))
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[-1])
        im = bg
    else:
        im = im.convert("RGB")
    w, h = im.size
    s = max_side / max(w, h)
    if s < 1:
        im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
    out = io.BytesIO()
    im.save(out, "JPEG", quality=quality, optimize=True)
    return out.getvalue()


def thumb(jpeg: bytes, max_side: int = 640) -> bytes:
    return to_jpeg(jpeg, max_side, quality=70)
