import type { IncomingMessage, ServerResponse } from "node:http";
import {
  VoiceService,
  voiceConfiguration,
  voiceSessionSchema,
  voiceEvaluationSchema,
  voiceClosingSchema,
  voiceTranscribeSchema,
  voiceStudySchema,
  assistantSchema,
  learnSchema,
} from "./voice";
import { VOICE_MAX_AUDIO_BASE64 } from "../../shared/voice";
import { PAPER_MAX_PDF_BASE64, PAPER_MAX_TEXT } from "../../shared/paper";
import { paperSchema } from "./paper";
import { ownerOf } from "./auth";
import { HttpError, describeError } from "../lambda/lib/http";
import { geminiFailure } from "../lambda/lib/gemini/client";
const service = new VoiceService();

export async function handleVoiceRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  headers: Record<string, string>,
): Promise<boolean> {
  const path = req.url?.split("?")[0];
  if (!path?.startsWith("/api/v1/voice/")) return false;
  const reply = (status: number, body: unknown) => {
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  };
  try {
    if (path === "/api/v1/voice/config" && req.method === "GET") {
      reply(200, voiceConfiguration());
      return true;
    }
    const owner = await ownerOf(req);
    if (
      req.method !== "POST" ||
      ![
        "/api/v1/voice/session",
        "/api/v1/voice/evaluate",
        "/api/v1/voice/conversation/evaluate",
        "/api/v1/voice/closing",
        "/api/v1/voice/transcribe",
        "/api/v1/voice/study",
        "/api/v1/voice/quiz",
        "/api/v1/voice/assistant",
        "/api/v1/voice/learn",
        "/api/v1/voice/paper",
      ].includes(path)
    ) {
      reply(404, { error: "not_found" });
      return true;
    }
    if (!req.headers["content-type"]?.startsWith("application/json"))
      throw new HttpError(
        415,
        "json_required",
        "Send a JSON voice-session request.",
      );
    const chunks: Buffer[] = [];
    let bytes = 0;
    const limit =
      path === "/api/v1/voice/transcribe"
        ? VOICE_MAX_AUDIO_BASE64 + 16_000
        : path === "/api/v1/voice/paper"
          ? PAPER_MAX_PDF_BASE64 + PAPER_MAX_TEXT * 4 + 256_000
          : 512_000;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > limit)
        throw new HttpError(
          413,
          "request_too_large",
          path === "/api/v1/voice/transcribe"
            ? "This recording is too long. Record a shorter answer."
            : path === "/api/v1/voice/paper"
              ? "This paper is too large. Upload a PDF under 8 MB."
              : "This voice transcript is too long. Start a new question.",
        );
      chunks.push(chunk);
    }
    let raw: unknown;
    try {
      raw = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      throw new HttpError(
        400,
        "invalid_json",
        "Invalid voice-session request.",
      );
    }
    if (path === "/api/v1/voice/transcribe") {
      const parsed = voiceTranscribeSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Send a supported recording with consent and a supported language.",
        );
      reply(200, { result: await service.transcribe(owner, parsed.data) });
    } else if (path === "/api/v1/voice/assistant") {
      const parsed = assistantSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Ask a question of 2 to 2000 characters with consent.",
        );
      reply(200, { result: await service.ask(owner, parsed.data) });
    } else if (path === "/api/v1/voice/paper") {
      const parsed = paperSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Send the paper's text or PDF with consent and your courses.",
        );
      reply(200, { result: await service.paper(owner, parsed.data) });
    } else if (path === "/api/v1/voice/learn") {
      const parsed = learnSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Provide the concept and its notes with consent.",
        );
      reply(200, { result: await service.learn(owner, parsed.data.context) });
    } else if (path === "/api/v1/voice/quiz") {
      const parsed = voiceSessionSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Provide the topic and its notes with consent.",
        );
      reply(200, { result: await service.quiz(owner, parsed.data.context) });
    } else if (path === "/api/v1/voice/study") {
      const parsed = voiceStudySchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Provide the topic, its notes and the assessed gaps with consent.",
        );
      const { context, answer, assessment } = parsed.data;
      reply(200, {
        result: await service.study(owner, context, answer, assessment),
      });
    } else if (path.endsWith("/session")) {
      const parsed = voiceSessionSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Choose a supported language and allow Gemini audio processing before starting.",
        );
      reply(200, await service.session(owner, parsed.data.context));
    } else if (path.endsWith("/closing")) {
      const parsed = voiceClosingSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Provide a readable reply and the practice context.",
        );
      reply(200, {
        result: await service.closing(
          owner,
          parsed.data.context,
          parsed.data.transcript,
        ),
      });
    } else {
      const parsed = voiceEvaluationSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Provide the question, source, supported language and a readable answer with consent.",
        );
      const { context, transcript, turns } = parsed.data;
      reply(200, {
        result:
          path === "/api/v1/voice/conversation/evaluate"
            ? await service.conversation(owner, context, transcript, turns)
            : await service.evaluate(owner, context, transcript, turns),
      });
    }
  } catch (error) {
    console.warn(`[voice] ${describeError(error)}`);
    const safe = error instanceof HttpError ? error : geminiFailure(error);
    reply(safe.status, { error: safe.code, message: safe.message });
  }
  return true;
}
