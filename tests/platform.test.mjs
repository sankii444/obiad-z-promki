// „Udostępnij” na stronie: kiedy app.js ma zamiast tego skopiować link.
import test from "node:test";
import assert from "node:assert/strict";
import { share } from "../app/platform.js";

const browser = (nav) => Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
const refuse = (name) => ({ share: () => Promise.reject(Object.assign(new Error(name), { name })) });

test("udostępnianie: okno systemu wystarcza, także zamknięte bez wysłania", async () => {
  browser({ share: async () => {} });
  assert.equal(await share({}), true);
  browser(refuse("AbortError"));
  assert.equal(await share({}), true);
});

test("udostępnianie: bez okna systemu albo po odmowie przeglądarki link się kopiuje", async () => {
  browser({});
  assert.equal(await share({}), false);
  browser(refuse("NotAllowedError"));
  assert.equal(await share({}), false);
});
