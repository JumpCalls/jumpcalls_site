// Tests for the Vercel function api/chat.ts (the site chat widget's server route).
// They lock in its current behaviour: method check, missing-key error, how the
// conversation is trimmed before it is sent, and error pass-through.
// No network: globalThis.fetch is replaced by a stub. The key is a fake test value.
// Node 22.18+ runs the .ts import directly (built-in type stripping).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import handler from "../api/chat.ts";

const FAKE_KEY = "test-key-not-real";
const realFetch = globalThis.fetch;
const savedEnv = {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  VITE_OPENAI_API_KEY: process.env.VITE_OPENAI_API_KEY,
};
let fetchCalls;

function restoreEnv(name) {
  if (savedEnv[name] === undefined) delete process.env[name];
  else process.env[name] = savedEnv[name];
}

// Node-style response object, like the one Vercel passes as `res`.
function fakeRes() {
  const out = { statusCode: undefined, body: undefined };
  out.status = (code) => {
    out.statusCode = code;
    return { json: (body) => ((out.body = body), out) };
  };
  return out;
}

function stubOpenAi({ ok = true, status = 200, json, text } = {}) {
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url, init });
    return {
      ok,
      status,
      json: async () => json,
      text: async () => text,
    };
  };
}

beforeEach(() => {
  fetchCalls = [];
  process.env.OPENAI_API_KEY = FAKE_KEY;
  delete process.env.VITE_OPENAI_API_KEY;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  restoreEnv("OPENAI_API_KEY");
  restoreEnv("VITE_OPENAI_API_KEY");
});

test("api/chat rejects non-POST with 405 (Node res and Web Response)", async () => {
  const res = fakeRes();
  await handler({ method: "GET" }, res);
  assert.equal(res.statusCode, 405);
  assert.deepEqual(res.body, { error: "Method not allowed" });

  const webRes = await handler({ method: "GET" });
  assert.ok(webRes instanceof Response);
  assert.equal(webRes.status, 405);
  assert.deepEqual(await webRes.json(), { error: "Method not allowed" });
  assert.equal(fetchCalls.length, 0);
});

test("api/chat returns 500 when no OpenAI key is set (Node res and Web Response)", async () => {
  delete process.env.OPENAI_API_KEY;
  const res = fakeRes();
  await handler({ method: "POST", body: { messages: [] } }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: "OPENAI_API_KEY is not configured on server" });

  const webRes = await handler({ method: "POST", json: async () => ({ messages: [] }) });
  assert.equal(webRes.status, 500);
  assert.deepEqual(await webRes.json(), { error: "OPENAI_API_KEY is not configured on server" });
  assert.equal(fetchCalls.length, 0);
});

test("api/chat prefers OPENAI_API_KEY over VITE_OPENAI_API_KEY", async () => {
  process.env.VITE_OPENAI_API_KEY = "test-vite-key-not-real";
  stubOpenAi({ json: { choices: [{ message: { content: "hi" } }] } });
  await handler({ method: "POST", body: { messages: [] } }, fakeRes());
  assert.equal(fetchCalls[0].init.headers.Authorization, `Bearer ${FAKE_KEY}`);
});

test("api/chat falls back to VITE_OPENAI_API_KEY", async () => {
  delete process.env.OPENAI_API_KEY;
  process.env.VITE_OPENAI_API_KEY = FAKE_KEY;
  stubOpenAi({ json: { choices: [{ message: { content: "hi" } }] } });
  const res = fakeRes();
  await handler({ method: "POST", body: { messages: [] } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(fetchCalls[0].init.headers.Authorization, `Bearer ${FAKE_KEY}`);
});

test("api/chat sends only the last 8 user/assistant messages, each cut to 1000 chars", async () => {
  stubOpenAi({ json: { choices: [{ message: { content: "  Hello from Jumper  " } }] } });
  const messages = [
    { role: "system", content: "ignore me" },
    ...Array.from({ length: 10 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: `m${i}`,
    })),
    { role: "tool", content: "ignore me too" },
    { role: "user", content: "x".repeat(1500) },
  ];
  const res = fakeRes();
  // Body as a JSON string, the way some runtimes deliver it.
  await handler({ method: "POST", body: JSON.stringify({ messages }) }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { reply: "Hello from Jumper" });
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, "https://api.openai.com/v1/chat/completions");
  const sent = JSON.parse(fetchCalls[0].init.body);
  assert.equal(fetchCalls[0].init.method, "POST");
  assert.equal(fetchCalls[0].init.headers["Content-Type"], "application/json");
  assert.equal(fetchCalls[0].init.headers.Authorization, `Bearer ${FAKE_KEY}`);
  assert.equal(sent.model, "gpt-4o-mini");
  assert.equal(sent.max_tokens, 300);
  assert.equal(sent.temperature, 0.7);
  assert.equal(sent.messages[0].role, "system");
  assert.match(sent.messages[0].content, /You are Jumper/);
  const convo = sent.messages.slice(1);
  assert.equal(convo.length, 8);
  assert.deepEqual(
    convo.slice(0, 7).map((m) => m.content),
    ["m3", "m4", "m5", "m6", "m7", "m8", "m9"],
  );
  assert.equal(convo[7].content.length, 1000);
  assert.ok(convo.every((m) => m.role === "user" || m.role === "assistant"));
});

test("api/chat reads a Web Request body via req.json() and replies with a Response", async () => {
  stubOpenAi({ json: { choices: [{ message: { content: "ok" } }] } });
  const webRes = await handler({
    method: "POST",
    json: async () => ({ messages: [{ role: "user", content: "hi" }] }),
  });
  assert.equal(webRes.status, 200);
  assert.equal(webRes.headers.get("Content-Type"), "application/json");
  assert.deepEqual(await webRes.json(), { reply: "ok" });
});

test("api/chat passes an OpenAI error status and text through (Node res and Web Response)", async () => {
  stubOpenAi({ ok: false, status: 429, text: "rate limited" });
  const res = fakeRes();
  await handler({ method: "POST", body: { messages: [{ role: "user", content: "hi" }] } }, res);
  assert.equal(res.statusCode, 429);
  assert.deepEqual(res.body, { error: "rate limited" });

  const webRes = await handler({ method: "POST", json: async () => ({ messages: [] }) });
  assert.equal(webRes.status, 429);
  assert.deepEqual(await webRes.json(), { error: "rate limited" });
});

test("api/chat returns 500 with the error message when fetch throws (Node res and Web Response)", async () => {
  globalThis.fetch = async () => {
    throw new Error("network down");
  };
  const res = fakeRes();
  await handler({ method: "POST", body: { messages: [] } }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: "network down" });

  const webRes = await handler({ method: "POST", json: async () => ({ messages: [] }) });
  assert.equal(webRes.status, 500);
  assert.deepEqual(await webRes.json(), { error: "network down" });
});

// Records CURRENT behaviour, not a design choice: a non-array messages value hits a
// TypeError inside the try block and comes back as a 500 with the raw error text.
// If this is changed to a 400 later, update this test on purpose.
test("api/chat current behaviour: non-array messages gives a 500 and no OpenAI call", async () => {
  stubOpenAi({ json: { choices: [] } });
  const res = fakeRes();
  await handler({ method: "POST", body: { messages: "not a list" } }, res);
  assert.equal(res.statusCode, 500);
  assert.match(res.body.error, /filter is not a function/);
  assert.equal(fetchCalls.length, 0);
});

test("api/chat keeps an unparseable string body and replies with an empty conversation", async () => {
  stubOpenAi({ json: { choices: [{ message: { content: "hello" } }] } });
  const res = fakeRes();
  await handler({ method: "POST", body: "not json" }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { reply: "hello" });
  assert.equal(JSON.parse(fetchCalls[0].init.body).messages.length, 1);
});
