"""Ścieżka dźwiękowa reklamy: dzwiek.py <opis.json> <wynik.wav>

Muzyka i odgłosy są liczone tutaj (numpy), więc nie mają cudzych praw autorskich. Pod lektorem muzyka cichnie.
opis.json: {"dur": s, "voice": [{"wav": plik, "t": s}], "taps": [s], "cuts": [s], "seed": n}
"""
import json
import pathlib
import sys
import wave

import numpy as np

SR = 48000
BPM = 108
BEAT = 60 / BPM


def read(path: str) -> np.ndarray:
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768
        return x.reshape(-1, w.getnchannels()).mean(axis=1)


def env(n: int, attack: float, decay: float) -> np.ndarray:
    t = np.arange(n) / SR
    return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-t / decay)


def lowpass(x: np.ndarray, cut: float) -> np.ndarray:
    f = np.fft.rfft(x)
    hz = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(f / (1 + (hz / cut) ** 4), len(x))


def highpass(x: np.ndarray, cut: float) -> np.ndarray:
    f = np.fft.rfft(x)
    hz = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(f * (hz / cut) ** 4 / (1 + (hz / cut) ** 4), len(x))


def midi(m: float) -> float:
    return 440 * 2 ** ((m - 69) / 12)


class Track:
    def __init__(self, dur: float) -> None:
        self.l = np.zeros(int((dur + 2) * SR))
        self.r = np.zeros_like(self.l)

    def add(self, x: np.ndarray, t: float, gain: float = 1.0, pan: float = 0.0) -> None:
        i = int(t * SR)
        if i < 0 or i >= len(self.l):
            return
        x = x[: len(self.l) - i]
        self.l[i:i + len(x)] += x * gain * min(1, 1 - pan)
        self.r[i:i + len(x)] += x * gain * min(1, 1 + pan)


def marimba(m: float, length: float = 0.9) -> np.ndarray:
    n = int(length * SR)
    t = np.arange(n) / SR
    f = midi(m)
    return (np.sin(2 * np.pi * f * t) * env(n, 0.002, 0.26) + 0.32 * np.sin(2 * np.pi * f * 3.93 * t) * env(n, 0.001, 0.07)
            + 0.1 * np.sin(2 * np.pi * f * 9.2 * t) * env(n, 0.001, 0.025))


def bass(m: float, length: float) -> np.ndarray:
    n = int(length * SR)
    t = np.arange(n) / SR
    f = midi(m)
    x = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
    e = np.minimum(1, t / 0.008) * np.exp(-t / 0.5) * np.minimum(1, (length - t) / 0.03)
    return x * e


def pad(notes: list, length: float) -> np.ndarray:
    n = int(length * SR)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for m in notes:
        for det in (-0.06, 0.05):
            f = midi(m + det)
            x += sum(np.sin(2 * np.pi * f * k * t + k) / k ** 2 for k in (1, 3, 5))
    return x * np.minimum(1, t / 0.25) * np.minimum(1, (length - t) / 0.3)


def kick() -> np.ndarray:
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    ph = 2 * np.pi * (48 * t + 92 * 0.045 * (1 - np.exp(-t / 0.045)))
    return np.sin(ph) * np.exp(-t / 0.11)


def music(dur: float, rng: np.random.Generator) -> Track:
    tr = Track(dur)
    noise = rng.standard_normal(SR)
    clap = highpass(lowpass(noise[: int(0.2 * SR)], 6500), 900)
    clap = clap / np.abs(clap).max() * env(len(clap), 0.001, 0.045)
    hat = highpass(noise[: int(0.08 * SR)], 7500)
    hat = hat / np.abs(hat).max() * env(len(hat), 0.001, 0.016)
    k = kick()
    # G – D/F# – Em7 – Cadd9; melodia z nut akordu, lekko synkopowana
    chords = [([67, 71, 74], 43), ([66, 69, 74], 42), ([67, 71, 76], 40), ([67, 72, 74], 36)]
    steps = [0, 1.5, 2, 3, 3.5]
    bar = 4 * BEAT
    end = dur - 1.6
    b = 0
    while b * bar < dur:
        notes, root = chords[b % 4]
        t0 = b * bar
        tr.add(pad([x - 12 for x in notes], min(bar + 0.2, dur - t0 + 1)), t0, 0.016)
        for i, s in enumerate(steps):
            if t0 + s * BEAT > end:
                continue
            m = notes[(i * 2 + b) % 3] + (12 if (i + b) % 4 == 1 else 0)
            tr.add(marimba(m), t0 + s * BEAT, 0.15, (-1) ** i * 0.28)
            if i in (0, 3):
                tr.add(marimba(notes[0] - 12), t0 + s * BEAT, 0.09, 0.1)
        for s, ln in ((0, 1.4), (1.5, 0.9), (2.5, 1.2)):
            if t0 + s * BEAT <= end:
                tr.add(bass(root, ln * BEAT), t0 + s * BEAT, 0.2)
        for s in range(4):
            t = t0 + s * BEAT
            if t > end:
                break
            if s in (0, 2):
                tr.add(k, t, 0.5)
            else:
                tr.add(clap, t, 0.13, 0.06)
            for h in (0.0, 0.5):
                tr.add(hat, t + (h + (0.04 if h else 0)) * BEAT, 0.045 if h else 0.026, -0.22)
        b += 1
    for i, m in enumerate((67, 71, 74, 79)):  # domknięcie na planszy końcowej
        tr.add(marimba(m, 1.8), end + 0.05 + i * 0.07, 0.16, -0.2 + i * 0.13)
    tr.add(bass(43, 1.5), end + 0.05, 0.2)
    # krótki pogłos
    n = int(0.9 * SR)
    for side in ("l", "r"):
        ir = lowpass(rng.standard_normal(n), 5200) * np.exp(-np.arange(n) / SR / 0.2)
        ir /= np.sqrt((ir ** 2).sum())
        x = getattr(tr, side)
        size = len(x) + n
        wet = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[: len(x)]
        setattr(tr, side, x + 0.16 * wet)
    return tr


def main() -> None:
    spec = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    rng = np.random.default_rng(spec.get("seed", 7))
    dur = spec["dur"]
    tr = music(dur, rng)
    n = len(tr.l)
    calm = 0.06 / np.sqrt(np.mean(tr.l[: int(dur * SR)] ** 2))  # muzyka ok. 8 dB ciszej niż głos (0,16), pod głosem jeszcze ciszej
    tr.l, tr.r = tr.l * calm, tr.r * calm

    voice = np.zeros(n)
    for v in spec["voice"]:
        x = read(v["wav"])
        i = int(v["t"] * SR)
        voice[i:i + len(x)] += x[: n - i]
    level = np.sqrt(np.mean(voice[np.abs(voice) > 0.01] ** 2)) if np.any(np.abs(voice) > 0.01) else 1
    voice *= 0.16 / level
    # muzyka cichnie pod głosem: obwiednia głosu wygładzona w 0,18 s
    win = int(0.18 * SR)
    loud = np.convolve((np.abs(voice) > 0.012).astype(float), np.ones(win) / win, "same")
    duck = 1 - 0.62 * np.minimum(1, loud * 1.6)
    out = np.stack([tr.l * duck + voice, tr.r * duck + voice])

    click = np.sin(2 * np.pi * 1750 * np.arange(int(0.05 * SR)) / SR) * env(int(0.05 * SR), 0.001, 0.009)
    for t in spec["taps"]:
        i = int(t * SR)
        out[:, i:i + len(click)] += 0.14 * click[: n - i]
    swoosh = lowpass(highpass(rng.standard_normal(int(0.4 * SR)), 500), 3800)
    swoosh = swoosh / np.abs(swoosh).max() * np.hanning(len(swoosh))
    for t in spec["cuts"]:
        i = max(0, int((t - 0.2) * SR))
        if t > 0.1:
            out[:, i:i + len(swoosh)] += 0.07 * swoosh[: n - i]

    out = out[:, : int(dur * SR)]
    fade = int(0.35 * SR)
    out[:, -fade:] *= np.linspace(1, 0, fade)
    out = np.tanh(out * 1.35) / 1.35
    out *= 0.89 / max(0.89, np.abs(out).max())
    with wave.open(sys.argv[2], "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((out.T * 32767).astype(np.int16).tobytes())
    print(f"dźwięk: {dur:.1f} s, szczyt {np.abs(out).max():.2f}, głos na {float((loud > 0.2).mean()):.0%} czasu")


main()
