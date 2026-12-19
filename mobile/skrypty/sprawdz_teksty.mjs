// Limity tekstów do sklepów: node skrypty/sprawdz_teksty.mjs
// Czyta sklep/TEKSTY.md: nagłówek „### … (do N znaków…)” albo „(do N bajtów…)” i blok kodu pod nim.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "sklep", "TEKSTY.md");
const CHAINS = /biedronk|lidl|żabk|kaufland|netto|\baldi\b|\bdino\b|carrefour|auchan|stokrotk/i;
let bad = 0, shop = "";
for (const part of readFileSync(file, "utf8").split(/^(?=##)/m)) {
  const head = part.split("\n", 1)[0];
  if (/^## /.test(head)) shop = head.slice(3).trim();
  const limit = head.match(/do (\d+) (znaków|bajtów)/), text = part.match(/```\n([\s\S]*?)\n```/)?.[1];
  if (!/^### /.test(head) || text === undefined) continue;
  const n = limit?.[2] === "bajtów" ? Buffer.byteLength(text) : [...text].length;
  const errors = [];
  if (limit && n > Number(limit[1])) errors.push(`za długie o ${n - limit[1]}`);
  if (CHAINS.test(text)) errors.push("nazwa sieci handlowej");
  if (shop === "App Store" && /android|google play/i.test(text)) errors.push("wzmianka o innym systemie");
  if (shop === "Google Play" && /iphone|app store|\bios\b/i.test(text)) errors.push("wzmianka o innym systemie");
  bad += errors.length;
  console.log(`${errors.length ? "BŁĄD" : "OK  "} ${shop}: ${head.slice(4).replace(/ \(.*/, "")} — ${n}${limit ? ` z ${limit[1]} ${limit[2]}` : " znaków"}${errors.length ? `: ${errors.join(", ")}` : ""}`);
}
process.exit(bad ? 1 : 0);
