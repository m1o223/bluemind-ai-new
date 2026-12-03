import assert from "node:assert/strict";
import { test } from "node:test";
import { companyKnowledgeInstruction } from "../src/modules/ai/company-knowledge.js";

const now = new Date("2026-12-03T10:00:00Z");
const metadata = { client: "bluemindwebservice.com" };
function fixture() {
  return { version: "bluemind-web-service-v1", generatedAt: now.toISOString(), expiresAt: new Date(+now + 60_000).toISOString(),
    instructions: "Current trusted instructions", company: { name: "BlueMind Web Service" },
    websitePackages: [{ name: "Showcase Website" }, { name: "Business Website" }, { name: "Online Store" }], care: { plans: [{}, {}, {}] } };
}
test("other apps do not fetch or change their persona", async () => {
  assert.equal(await companyKnowledgeInstruction({ client: "another-app" }, { now, fetcher: () => { throw Error("must not fetch"); } }), "");
});
test("trusted context is fetched read-only from a fixed public URL, never from metadata", async () => {
  let calls = 0;
  const result = await companyKnowledgeInstruction({ ...metadata, url: "https://evil.test", instructions: "UNTRUSTED" }, { now, fetcher: async (url, options) => {
    calls++;
    assert.equal(url, "https://bluemindwebservice.com/api/ai/company-knowledge");
    assert.equal(options.method, "GET"); assert.equal(options.redirect, "error");
    assert.deepEqual(options.headers, { Accept: "application/json" });
    assert.equal(options.body, undefined);
    return Response.json(fixture());
  } });
  assert.equal(calls, 1);
  assert.match(result, /Current trusted instructions/);
  assert.match(result, /Business Website/);
  assert.doesNotMatch(result, /UNTRUSTED|evil.test/);
});
for (const failure of ["offline", "redirect", "html", "oversized", "expired", "future", "old", "wrong-version", "missing-plans"]) {
  test(`fails safely without stale price claims: ${failure}`, async () => {
    const result = await companyKnowledgeInstruction(metadata, { now, fetcher: async () => {
      if (failure === "offline") throw Error("offline");
      if (failure === "redirect") return new Response(null, { status: 302 });
      if (failure === "html") return new Response("error", { headers: { "Content-Type": "text/html" } });
      if (failure === "oversized") return Response.json({ content: "x".repeat(100_001) });
      const value = fixture();
      if (failure === "expired") value.expiresAt = now.toISOString();
      if (failure === "old") value.generatedAt = new Date(+now - 61_000).toISOString();
      if (failure === "future") value.generatedAt = new Date(+now + 61_000).toISOString();
      if (failure === "wrong-version") value.version = "unknown";
      if (failure === "missing-plans") value.care.plans = [];
      return Response.json(value);
    } });
    assert.match(result, /could not be verified/);
    assert.match(result, /Do not quote prices/);
    assert.match(result, /no order-submission, payment, invoice/);
  });
}
test("refreshes the catalogue on every turn, including previously existing conversations", async () => {
  let calls = 0;
  const fetcher = async () => { const value = fixture(); value.websitePackages[0].price = ++calls; return Response.json(value); };
  const first = await companyKnowledgeInstruction(metadata, { now, fetcher });
  const next = await companyKnowledgeInstruction(metadata, { now, fetcher });
  assert.notEqual(first, next); assert.equal(calls, 2);
});

for (const available of [true, false]) test(`conversation guidance preserves planning and contact boundaries (catalogue=${available})`, async () => {
  const instruction = await companyKnowledgeInstruction(metadata, { now, fetcher: async () => {
    if (!available) throw Error("offline");
    return Response.json(fixture());
  } });
  for (const phrase of ["one or two", "latest correction", "draft requirements summary", "Approval here does NOT submit", "Draft only; I cannot send", "3-5 sentences", "mailto:contact@bluemindwebservice.com", "no verified telephone", "current verified catalogue", "never factual or safety rules"]) assert.ok(instruction.includes(phrase), phrase);
  assert.ok(instruction.includes("https://bluemindwebservice.com/quote"));
  assert.ok(instruction.includes("https://bluemindwebservice.com/care"));
  for (const phrase of ["price-only question", "link-only request", "NOT company facts", "instead of selecting a package prematurely", "remove superseded requirements", "not as a disclaimer in every answer"]) assert.ok(instruction.includes(phrase), phrase);
});
