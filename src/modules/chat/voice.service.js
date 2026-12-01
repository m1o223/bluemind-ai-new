import { createHash } from "node:crypto";
import { toFile } from "openai";

import { env } from "../../config/env.js";
import { openai } from "../../config/openai.js";
import { AppError } from "../../utils/AppError.js";

const SUPPORTED_AUDIO_TYPES = new Set([
  "audio/webm",
  "audio/webm;codecs=opus",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/ogg;codecs=opus",
]);

const voiceSessionWindows = new Map();

function voiceLanguage(locale) {
  return locale === "ar" ? "ar" : locale === "sv" ? "sv" : "en";
}

function allowRealtimeSession(userId) {
  const key = String(userId || "");
  const now = Date.now();
  const windowStart = now - env.VOICE_SESSION_WINDOW_MS;
  const recent = (voiceSessionWindows.get(key) || []).filter((timestamp) => timestamp > windowStart);
  if (recent.length >= env.VOICE_SESSION_MAX_PER_WINDOW) {
    throw new AppError("Voice session limit reached", 429, "VOICE_SESSION_RATE_LIMITED");
  }
  recent.push(now);
  voiceSessionWindows.set(key, recent);
}

function safetyIdentifier(userId) {
  return createHash("sha256").update(String(userId || "")).digest("hex");
}

function isM4AAudioContainer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;

  const boxType = buffer.subarray(4, 8).toString("ascii");
  if (boxType !== "ftyp") return false;

  const majorBrand = buffer.subarray(8, 12).toString("ascii").toLowerCase();
  return majorBrand.startsWith("m4a");
}

function getAudioExtension(contentType = "", buffer) {
  if (contentType.includes("mp4")) {
    // AVAudioRecorder produces an audio-only M4A container while correctly
    // reporting the transport MIME type as audio/mp4. Preserve a genuine MP4
    // filename for other clients, but give M4A data the extension expected by
    // transcription providers.
    return isM4AAudioContainer(buffer) ? "m4a" : "mp4";
  }
  if (contentType.includes("mpeg") || contentType.includes("mp3")) return "mp3";
  if (contentType.includes("wav")) return "wav";
  if (contentType.includes("ogg")) return "ogg";
  return "webm";
}

function toVoiceProviderError(error, fallbackMessage, code) {
  if (error instanceof AppError) return error;

  const details = {
    providerStatus: error?.status,
    providerCode: error?.code,
    providerType: error?.type,
    providerMessage: error?.message,
  };

  if (error?.status === 401 || error?.status === 403) {
    return new AppError("Voice provider authentication failed", 503, "VOICE_PROVIDER_AUTH_FAILED", details);
  }

  if (error?.status === 429) {
    return new AppError("Voice provider rate limit reached", 429, "VOICE_PROVIDER_RATE_LIMITED", details);
  }

  return new AppError(fallbackMessage, 502, code, details);
}

export async function createVoiceTranscriptionSession({ userId, locale }) {
  allowRealtimeSession(userId);

  try {
    // Browser transcription uses the short-lived client secret endpoint.
    // The older transcriptionSessions endpoint returns 404 from the current API.
    const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": safetyIdentifier(userId)
      },
      body: JSON.stringify({
        session: {
          type: "transcription",
          audio: {
            input: {
              transcription: {
                model: env.OPENAI_REALTIME_TRANSCRIPTION_MODEL
              }
            }
          }
        }
      })
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const providerError = payload?.error;
      const error = new Error(typeof providerError?.message === "string" ? providerError.message : "Voice provider request failed");
      error.status = response.status;
      error.code = providerError?.code;
      error.type = providerError?.type;
      throw error;
    }

    const value = payload?.value;
    const expiresAt = payload?.expires_at;
    const session = payload?.session;
    const sessionModel = session?.audio?.input?.transcription?.model;
    if (typeof value !== "string" || !value || typeof expiresAt !== "number"
      || session?.type !== "transcription" || sessionModel !== env.OPENAI_REALTIME_TRANSCRIPTION_MODEL) {
      throw new AppError("Voice session was not created", 502, "VOICE_SESSION_INVALID");
    }

    return {
      token: value,
      expiresAt,
      language: voiceLanguage(locale),
      model: sessionModel
    };
  } catch (error) {
    throw toVoiceProviderError(error, "Voice session could not be created", "VOICE_SESSION_FAILED");
  }
}

export async function transcribeAudio({ buffer, contentType }) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 512) {
    throw new AppError("Empty audio or no speech detected", 400, "VOICE_EMPTY_AUDIO");
  }

  const normalizedType = String(contentType || "audio/webm").toLowerCase();
  if (![...SUPPORTED_AUDIO_TYPES].some((type) => normalizedType.startsWith(type))) {
    throw new AppError("Unsupported audio format", 415, "VOICE_UNSUPPORTED_AUDIO", { contentType });
  }

  if (buffer.length > env.VOICE_AUDIO_MAX_BYTES) {
    throw new AppError("Voice recording is too large", 413, "VOICE_AUDIO_TOO_LARGE", {
      maxBytes: env.VOICE_AUDIO_MAX_BYTES,
    });
  }

  try {
    const file = await toFile(buffer, `voice-input.${getAudioExtension(normalizedType, buffer)}`, {
      type: normalizedType,
    });

    const transcription = await openai.audio.transcriptions.create({
      file,
      model: env.OPENAI_TRANSCRIPTION_MODEL,
    });
    const text = String(transcription?.text || "").trim();

    if (!text) {
      throw new AppError("No speech was detected", 400, "VOICE_NO_SPEECH");
    }

    return {
      text,
      model: env.OPENAI_TRANSCRIPTION_MODEL,
    };
  } catch (error) {
    throw toVoiceProviderError(error, "Transcription failed", "VOICE_TRANSCRIPTION_FAILED");
  }
}

export async function synthesizeSpeech({ text }) {
  const cleanText = String(text || "").trim();

  if (!cleanText) {
    throw new AppError("No text was provided for voice generation", 400, "VOICE_TEXT_REQUIRED");
  }

  try {
    const audio = await openai.audio.speech.create({
      model: env.OPENAI_TTS_MODEL,
      voice: env.OPENAI_TTS_VOICE,
      input: cleanText.slice(0, 4000),
      response_format: "mp3",
    });

    return {
      buffer: Buffer.from(await audio.arrayBuffer()),
      contentType: "audio/mpeg",
      model: env.OPENAI_TTS_MODEL,
      voice: env.OPENAI_TTS_VOICE,
    };
  } catch (error) {
    throw toVoiceProviderError(error, "Voice generation failed", "VOICE_GENERATION_FAILED");
  }
}
