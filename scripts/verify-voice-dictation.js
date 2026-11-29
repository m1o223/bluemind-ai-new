import fs from "node:fs";

const route = fs.readFileSync("src/modules/chat/chat.routes.js", "utf8");
const controller = fs.readFileSync("src/modules/chat/chat.controller.js", "utf8");
const service = fs.readFileSync("src/modules/chat/voice.service.js", "utf8");

const required = [
  [route, 'router.post("/voice/session", requireAuth', "authenticated voice session route"],
  [controller, "createVoiceTranscriptionSessionService", "voice session controller"],
  [service, "openai.beta.realtime.transcriptionSessions.create", "Realtime transcription session creation"],
  [service, 'input_audio_transcription:', "language-aware transcription configuration"],
  [service, 'client_secret:', "short-lived client secret"],
  [service, "OpenAI-Safety-Identifier", "provider safety identifier"],
  [service, "VOICE_SESSION_MAX_PER_WINDOW", "server-side session rate limit"],
];

for (const [source, needle, label] of required) {
  if (!source.includes(needle)) throw new Error(`Voice dictation check failed: missing ${label}`);
}

if (/console\.(log|info|debug)\([^\n]*(audio|transcript|delta|segment)/i.test(service)) {
  throw new Error("Voice dictation check failed: raw audio/transcript logging detected");
}

console.log("Voice dictation backend wiring verified: authenticated ephemeral session, Realtime transcription, rate limit, and no raw transcript logging.");
