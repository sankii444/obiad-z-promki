"""Czy pliki XML i plist projektów na Androida i iPhone'a dają się wczytać: python testy/sprawdz_xml.py"""
import pathlib
import plistlib
import sys
from xml.dom import minidom

root = pathlib.Path(__file__).resolve().parent.parent
bad = n = 0
for p in sorted([*root.glob("android/app/src/**/*.xml"), *root.glob("ios/App/App/**/*")]):
    if p.suffix not in {".xml", ".plist", ".xcprivacy", ".storyboard"}:
        continue
    n += 1
    try:
        raw = p.read_bytes()
        minidom.parseString(raw)
        if p.suffix in {".plist", ".xcprivacy"}:
            plistlib.loads(raw)
    except Exception as e:  # noqa: BLE001
        bad += 1
        print(f"BŁĄD {p.relative_to(root)}: {e}")
print(f"{n} plików XML i plist, błędów: {bad}")
sys.exit(bool(bad))
