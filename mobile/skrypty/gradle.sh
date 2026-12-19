#!/usr/bin/env bash
# Gradle z ponowieniem: bash skrypty/gradle.sh bundleRelease
# Maven Central czasem odmawia wspólnym adresom GitHuba („429 Too Many Requests”). Wtedy czekamy i próbujemy jeszcze
# raz: to, co już się pobrało, zostaje. Błąd w kodzie kończy od razu. GRADLE_PRZERWA = pierwsza przerwa w sekundach.
set -uo pipefail
cd "$(dirname "$0")/../android"
DZIENNIK=$(mktemp)
for PROBA in 1 2 3 4; do
  bash ./gradlew --no-daemon "$@" 2>&1 | tee "$DZIENNIK"
  KOD=${PIPESTATUS[0]}
  [ "$KOD" = 0 ] && exit 0
  grep -qE "Received status code (429|5[0-9]{2})|Could not (GET|HEAD) |Read timed out|Connection reset" "$DZIENNIK" || exit "$KOD"
  [ "$PROBA" = 4 ] && exit "$KOD"
  PRZERWA=$((PROBA * ${GRADLE_PRZERWA:-60}))
  echo "Nie udało się pobrać bibliotek (próba $PROBA z 4), kolejna za $PRZERWA s"
  sleep "$PRZERWA"
done
