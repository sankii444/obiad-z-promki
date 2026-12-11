"""Poglądowe zdjęcia dań (AI): Wan 2.2 TI2V-5B lokalnie przez ComfyUI, jedna klatka na danie.

Wynik: app/img/dania/<id>.webp (960x528, karta dnia i przepis) oraz <id>-m.webp (192x192, lista),
a app/data/photos.json mówi aplikacji, które dania mają zdjęcie (reszta pokazuje emoji).
Surowe PNG (1280x704) zostają w cache/zdjecia/ (poza gitem), żeby dało się przeliczyć WebP bez generowania.
Opisy dań i styl są w tools/zdjecia_dan.json; danie bez opisu zostaje przy emoji.

Wymaga ComfyUI z modelem Wan 2.2 (Spiderfoot\\LocalVideoTools\\start_comfyui.cmd, port 8188).
Ok. 20 s na zdjęcie na RTX 4060 (model bazowy, 20 kroków, cfg 5; wersja z LoRA FastWan wychodzi rozmyta).

Uruchom:
  .venv\\Scripts\\python.exe tools\\zdjecia_dan.py                  # tylko dania bez zdjęcia
  .venv\\Scripts\\python.exe tools\\zdjecia_dan.py --only id1,id2   # wygeneruj te od nowa
  .venv\\Scripts\\python.exe tools\\zdjecia_dan.py --webp-only      # przelicz WebP z surowych PNG
Inne ujęcie dania: dopisz mu "seed" w zdjecia_dan.json i uruchom z --only.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
import uuid
import zlib
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / "tools" / "zdjecia_dan.json"
RAW = ROOT / "cache" / "zdjecia"
OUT = ROOT / "app" / "img" / "dania"
PHOTOS = ROOT / "app" / "data" / "photos.json"
COMFY = "http://127.0.0.1:8188"
COMFY_OUT = Path(r"C:\Users\msank\Desktop\Spiderfoot\LocalVideo\ComfyUI_windows_portable\ComfyUI\output")
LARGE, THUMB = (960, 528), 192


def seed_for(rid: str, spec: dict) -> int:
    return int(spec.get("seed", zlib.crc32(rid.encode()) % 1_000_000))


def workflow(prompt: str, negative: str, seed: int, prefix: str) -> dict:
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "Wan2_2-TI2V-5B_fp8_e4m3fn_scaled_KJ.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "wan2.2_vae.safetensors"}},
        "5": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": 5}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"text": negative, "clip": ["2", 0]}},
        "8": {"class_type": "Wan22ImageToVideoLatent", "inputs": {"vae": ["3", 0], "width": 1280, "height": 704, "length": 1, "batch_size": 1}},
        "9": {"class_type": "KSampler", "inputs": {"model": ["5", 0], "seed": seed, "steps": 20, "cfg": 5, "sampler_name": "uni_pc",
              "scheduler": "simple", "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["8", 0], "denoise": 1.0}},
        # Pełny VAE bez kafelków potrafi wywrócić serwer przy dużych klatkach, więc zawsze kafelkami.
        "10": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["9", 0], "vae": ["3", 0], "tile_size": 512, "overlap": 64,
               "temporal_size": 64, "temporal_overlap": 8}},
        "11": {"class_type": "SaveImage", "inputs": {"images": ["10", 0], "filename_prefix": prefix}},
    }


def generate(rid: str, prompt: str, negative: str, seed: int) -> Path:
    body = json.dumps({"prompt": workflow(prompt, negative, seed, f"ozp/{rid}"), "client_id": str(uuid.uuid4())}).encode()
    req = urllib.request.Request(COMFY + "/prompt", data=body, headers={"Content-Type": "application/json"})
    pid = json.load(urllib.request.urlopen(req, timeout=30))["prompt_id"]
    deadline = time.time() + 600
    while time.time() < deadline:
        hist = json.load(urllib.request.urlopen(f"{COMFY}/history/{pid}", timeout=30))
        if pid in hist:
            if hist[pid].get("status", {}).get("status_str") == "error":
                raise RuntimeError(f"ComfyUI: błąd dla {rid}")
            imgs = [i for node in hist[pid]["outputs"].values() for i in node.get("images", [])]
            if imgs:
                src = COMFY_OUT / imgs[0].get("subfolder", "") / imgs[0]["filename"]
                RAW.mkdir(parents=True, exist_ok=True)
                dst = RAW / f"{rid}.png"
                dst.write_bytes(src.read_bytes())
                return dst
        time.sleep(1)
    raise TimeoutError(f"ComfyUI: brak wyniku dla {rid} po 10 min")


def to_webp(rid: str) -> tuple[int, int]:
    im = Image.open(RAW / f"{rid}.png").convert("RGB")
    OUT.mkdir(parents=True, exist_ok=True)
    big = im.resize(LARGE, Image.LANCZOS)
    big.save(OUT / f"{rid}.webp", "WEBP", quality=74, method=6)
    side = min(im.size)  # kwadrat ze środka: talerz jest zwykle pośrodku kadru
    left = (im.width - side) // 2
    thumb = im.crop((left, 0, left + side, side)).resize((THUMB, THUMB), Image.LANCZOS)
    thumb.save(OUT / f"{rid}-m.webp", "WEBP", quality=72, method=6)
    return (OUT / f"{rid}.webp").stat().st_size, (OUT / f"{rid}-m.webp").stat().st_size


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--only", help="lista id po przecinku: generuj od nowa tylko te")
    ap.add_argument("--webp-only", action="store_true", help="bez generowania, tylko WebP z surowych PNG")
    a = ap.parse_args()
    spec = json.loads(SPEC.read_text(encoding="utf-8"))
    recipes = json.loads((ROOT / "app" / "data" / "recipes.json").read_text(encoding="utf-8"))
    recipes = recipes["recipes"] if isinstance(recipes, dict) else recipes
    ids = [r["id"] for r in recipes]
    missing = [i for i in ids if i not in spec["dania"]]
    if missing:
        print("bez opisu (zostaną przy emoji):", ", ".join(missing))
    todo = [i for i in ids if i in spec["dania"]]
    if a.only:
        todo = [i for i in a.only.split(",") if i in spec["dania"]]
    elif not a.webp_only:
        todo = [i for i in todo if not (OUT / f"{i}.webp").exists()]
    total = 0
    for n, rid in enumerate(todo, 1):
        t = time.time()
        if not a.webp_only:
            d = spec["dania"][rid]
            generate(rid, f'{spec["styl"]} {d["opis"]}', spec["negatyw"], seed_for(rid, d))
        big, small = to_webp(rid)
        total += big + small
        print(f"[{n}/{len(todo)}] {rid}: {big // 1024} + {small // 1024} KB, {time.time() - t:.0f} s", flush=True)
    have = [i for i in ids if (OUT / f"{i}.webp").exists() and (OUT / f"{i}-m.webp").exists()]
    PHOTOS.write_text(json.dumps({"version": 1, "ids": have}, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(f"gotowe: {len(todo)} dań, {total // 1024} KB WebP; zdjęcie ma {len(have)}/{len(ids)} przepisów")
    return 0


if __name__ == "__main__":
    sys.exit(main())
