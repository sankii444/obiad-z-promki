#!/usr/bin/env bash
# Wyniki testu na osobną gałąź testy/<system>-<numer przebiegu> (bez historii i bez plików projektu).
set -euo pipefail
cd "$1"
find . -size +6M -delete
for f in *.log; do [ -f "$f" ] && tail -c 60000 "$f" > "$f.skrot" && mv "$f.skrot" "$f"; done
git init -q -b wyniki .
git add -A .
git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -qm "Wyniki testu: $2, przebieg $GITHUB_RUN_NUMBER"
git push -q "https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/testy/$2-$GITHUB_RUN_NUMBER"
