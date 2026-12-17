import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import {
  ANKI_TIMEOUT_MS, ankiEndpoint, chooseName, createAnkiClient,
  parseTags, plainTextToHtml, savedSelection, vocabularyNote,
} from "../src/modules/anki/anki.ts";

test("only accepts a local port, with a useful default", () => {
  assert.equal(ankiEndpoint(), "http://127.0.0.1:8765/");
  assert.equal(ankiEndpoint(" "), ankiEndpoint());
  assert.equal(ankiEndpoint(" 12345 "), "http://127.0.0.1:12345/");
  for (const value of ["0", "65536", "-1", "8765/path", "https://example.com", "1.5", "1e3"]) {
    assert.throws(() => ankiEndpoint(value), /between 1 and 65535/);
  }
});

test("plain-text vocabulary uses actual model fields and cannot inject HTML", () => {
  assert.equal(plainTextToHtml(`  café <b>& "뜻"</b>\r\none\rtwo\nthree '  `),
    "café &lt;b&gt;&amp; &quot;뜻&quot;&lt;/b&gt;<br>one<br>two<br>three &#39;");
  assert.deepEqual(vocabularyNote("English::Words", "Custom", ["Expression", "Meaning", "Example"], {
    Expression: "  take into account  ", Meaning: "고려하다\nconsider", ignored: "not sent",
  }, "english, vocabulary english\tphrases::verbs"), {
    deckName: "English::Words", modelName: "Custom",
    fields: { Expression: "take into account", Meaning: "고려하다<br>consider", Example: "" },
    tags: ["english", "vocabulary", "phrases::verbs"], options: { allowDuplicate: false },
  });
  assert.equal(vocabularyNote("Default", "Cloze", ["Text"], { Text: "{{c1::word}}" }, "").fields.Text, "{{c1::word}}");
  assert.deepEqual(parseTags(" \n, "), []);
  assert.throws(() => vocabularyNote("Default", "Basic", ["Front", "Back"], { Front: " \n " }, ""), /Front/);
  assert.throws(() => vocabularyNote("", "Basic", ["Front"], { Front: "word" }, ""), /Choose/);
  assert.throws(() => vocabularyNote("Default", "Empty", [], {}, ""), /Choose/);
});

test("saved choices tolerate missing, damaged, and removed names", () => {
  for (const raw of [undefined, "{bad", "null", "[]", "42"]) assert.deepEqual(savedSelection(raw), {});
  assert.deepEqual(savedSelection('{"deckName":42,"modelName":false}'), {});
  assert.equal(chooseName(["Words", "Default"], "Words", "Default"), "Words");
  assert.equal(chooseName(["Words", "Default"], "Deleted", "Default"), "Default");
  assert.equal(chooseName(["Localized"], undefined, "Basic"), "Localized");
  assert.equal(chooseName([], undefined, "Default"), "");
});

test("custom field names never inherit JavaScript object properties", () => {
  assert.throws(() => vocabularyNote("Default", "Custom", ["constructor"], {}, ""), /Enter a value/);
  const note = vocabularyNote("Default", "Custom", ["Front", "toString", "__proto__"], { Front: "word" }, "");
  assert.deepEqual(Object.entries(note.fields), [["Front", "word"], ["toString", ""], ["__proto__", ""]]);
});

test("version-6 requests use the real HTTP entry point for listing, saving, and browsing", async (t) => {
  const requests = [];
  const server = createServer(async (request, response) => {
    let data = "";
    for await (const chunk of request) data += chunk;
    const body = JSON.parse(data);
    requests.push({ method: request.method, contentType: request.headers["content-type"], body });
    const results = {
      deckNames: ["Default", "English::Words"], modelNames: ["Basic", "Vocabulary"],
      modelFieldNames: ["Front", "Back"], addNote: 1496198395707, guiBrowse: [1496198395708],
    };
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ result: results[body.action], error: null }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const client = createAnkiClient({ port: String(server.address().port), apiKey: "fixture-key" });
  assert.deepEqual(await client.deckNames(), ["Default", "English::Words"]);
  assert.deepEqual(await client.modelNames(), ["Basic", "Vocabulary"]);
  assert.deepEqual(await client.modelFieldNames("Basic"), ["Front", "Back"]);
  const note = vocabularyNote("Default", "Basic", ["Front", "Back"], { Front: "café", Back: "coffee shop" }, "english");
  assert.equal(await client.addNote(note), 1496198395707);
  await client.browseNote(1496198395707);
  for (const request of requests) {
    assert.equal(request.method, "POST");
    assert.equal(request.contentType, "application/json");
    assert.equal(request.body.version, 6);
    assert.equal(request.body.key, "fixture-key");
  }
  assert.deepEqual(requests[2].body.params, { modelName: "Basic" });
  assert.deepEqual(requests[3].body.params, { note });
  assert.deepEqual(requests[4].body.params, { query: "nid:1496198395707" });
});

test("requests are bounded, reject redirects, and omit absent authentication", async (t) => {
  let request;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    request = { url, init };
    return Response.json({ result: ["Default"], error: null });
  });
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const timeouts = [];
  t.mock.method(AbortSignal, "timeout", (ms) => { timeouts.push(ms); return timeout(ms); });
  await createAnkiClient().deckNames();
  assert.equal(request.url, ankiEndpoint());
  assert.equal(request.init.redirect, "error");
  assert.equal(request.init.signal.aborted, false);
  assert.deepEqual(timeouts, [ANKI_TIMEOUT_MS]);
  assert.ok(!("key" in JSON.parse(request.init.body)));
  await assert.rejects(createAnkiClient({ port: "invalid" }).deckNames(), /Port/);
});

test("API errors, invalid responses, null IDs, and connection failures never report success", async (t) => {
  let response;
  let failure;
  t.mock.method(globalThis, "fetch", async () => {
    if (failure) throw failure;
    return response();
  });
  const client = createAnkiClient();
  for (const body of [null, [], { result: [] }, { error: null }]) {
    response = () => Response.json(body);
    await assert.rejects(client.deckNames(), /Invalid AnkiConnect response/);
  }
  for (const error of ["cannot create note because it is a duplicate", "collection is not available", "valid api key must be provided"]) {
    response = () => Response.json({ result: null, error });
    await assert.rejects(client.addNote({}), (e) => e.message === error);
  }
  for (const result of [null, 0, -1, "123", 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    response = () => Response.json({ result, error: null });
    await assert.rejects(client.addNote({}), /did not confirm/);
  }
  for (const result of [null, {}, ["Valid", 42], [""]]) {
    response = () => Response.json({ result, error: null });
    await assert.rejects(client.modelNames(), /invalid list/);
  }
  response = () => Response.json({ result: ["Basic", "Basic"], error: null });
  assert.deepEqual(await client.modelNames(), ["Basic"]);
  for (const reply of [
    () => new Response("not JSON"),
    () => new Response("", { status: 503 }),
  ]) {
    response = reply;
    await assert.rejects(client.addNote({}), /may have been saved/);
  }
  failure = new DOMException("Timed out", "TimeoutError");
  await assert.rejects(client.deckNames(), /Open Anki/);
  await assert.rejects(client.addNote({}), /check Anki before retrying/);
});
