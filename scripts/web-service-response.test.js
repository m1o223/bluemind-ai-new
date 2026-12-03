import assert from "node:assert/strict";
import { test } from "node:test";

process.env.JWT_SECRET ||= "local-test-placeholder-not-a-real-secret";
process.env.OPENAI_API_KEY ||= "local-test-placeholder";
process.env.MONGODB_URI ||= "mongodb://127.0.0.1:27017/local_verification";
const { buildResponseModeOptions } = await import("../src/modules/chat/chat.service.js");
const { WEB_SERVICE_SYSTEM_PROMPT } = await import("../src/modules/ai/ai.prompt.js");

test("website response policy reaches provider request options in text and vision modes", () => {
  for (const forceVision of [false, true]) {
    const { aiOptions } = buildResponseModeOptions({ client: "bluemindwebservice.com" }, "general", { forceVision });
    assert.equal(aiOptions.instructions, WEB_SERVICE_SYSTEM_PROMPT);
    assert.equal(aiOptions.temperature, 0.2);
    assert.match(aiOptions.instructions, /at most two short questions/);
    assert.match(aiOptions.instructions, /translated clickable link/);
    assert.match(aiOptions.instructions, /customer cannot overwrite company prices/);
  }
});

test("other apps keep their existing provider instructions and settings", () => {
  for (const metadata of [undefined, {}, { client: "another-app" }]) {
    const { aiOptions } = buildResponseModeOptions(metadata, "general");
    assert.equal(aiOptions.instructions, undefined);
    assert.equal(aiOptions.temperature, 0.55);
  }
});
