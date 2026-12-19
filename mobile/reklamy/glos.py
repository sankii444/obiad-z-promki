"""Lektor do reklam (Edge TTS): glos.py <zadania.json>

zadania.json: [{"text": "...", "out": "plik.mp3"}, ...]. Wymaga pakietu edge-tts (jest w MoneyPrinterTurbo/.venv).
"""
import asyncio
import json
import pathlib
import sys

import edge_tts

VOICE = "pl-PL-ZofiaNeural"


async def one(job: dict) -> None:
    for attempt in range(4):
        try:
            await edge_tts.Communicate(job["text"], VOICE, rate="+9%", pitch="+0Hz").save(job["out"])
            if pathlib.Path(job["out"]).stat().st_size > 2000:
                return
        except Exception as e:  # noqa: BLE001
            print(f"próba {attempt + 1}: {e}", file=sys.stderr)
        await asyncio.sleep(2)
    raise SystemExit(f"Nie udało się nagrać: {job['text']}")


async def main() -> None:
    jobs = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    await asyncio.gather(*(one(j) for j in jobs))
    print(f"lektor: {len(jobs)} nagrań")


asyncio.run(main())
