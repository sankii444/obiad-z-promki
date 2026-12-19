// Klucz wysyłki do Google Play (uruchom raz): node mobile/skrypty/klucz_android.mjs
// Tworzy folder z kluczem i hasłem poza repozytorium i podpowiada, co wkleić do sekretów GitHuba.
// Właściwym kluczem aplikacji opiekuje się Google (Play App Signing); ten służy tylko do wysyłania wydań.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const at = process.argv.indexOf("--folder");
const dir = resolve(at > 0 ? process.argv[at + 1] : join(homedir(), "ObiadZPromki-klucz"));
const file = join(dir, "obiad-wysylka.p12");
if (existsSync(file)) {
  console.error(`Klucz już jest: ${file}\nNie tworzę nowego, bo Google Play przyjmuje wydania tylko z jednym kluczem wysyłki.`);
  process.exit(1);
}
const openssl = ["C:/Program Files/Git/mingw64/bin/openssl.exe", "C:/Program Files/Git/usr/bin/openssl.exe"].find(existsSync) || "openssl";
const run = (args, env = {}) => execFileSync(openssl, args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, MSYS2_ARG_CONV_EXCL: "*", ...env } });

mkdirSync(dir, { recursive: true });
const password = randomBytes(24).toString("base64url");
const key = join(dir, "tymczasowy-klucz.pem"), cert = join(dir, "tymczasowy-certyfikat.pem");
try {
  run(["req", "-x509", "-newkey", "rsa:4096", "-sha256", "-days", "10950", "-nodes", "-subj", "/CN=Obiad z Promki", "-keyout", key, "-out", cert]);
  run(["pkcs12", "-export", "-inkey", key, "-in", cert, "-name", "obiad", "-out", file, "-passout", "env:OZP_HASLO"], { OZP_HASLO: password });
} finally {
  for (const f of [key, cert]) rmSync(f, { force: true });
}
writeFileSync(join(dir, "ANDROID_HASLO.txt"), password);
writeFileSync(join(dir, "ANDROID_KLUCZ.txt"), readFileSync(file).toString("base64"));
console.log(`Gotowe. Folder z kluczem: ${dir}

1. Otwórz https://github.com/sankii444/obiad-z-promki/settings/secrets/actions/new
2. Dodaj sekret ANDROID_KLUCZ i wklej całą zawartość pliku ANDROID_KLUCZ.txt
3. Dodaj sekret ANDROID_HASLO i wklej całą zawartość pliku ANDROID_HASLO.txt
4. Skopiuj ten folder w bezpieczne miejsce (np. menedżer haseł). Nie wysyłaj go nikomu i nie wkładaj do repozytorium.`);
