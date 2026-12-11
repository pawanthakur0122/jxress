import { auth } from "../auth";
import { USE_SUPABASE } from "../config";
import { workspaceId } from "../local/identity";
import {
  isVoiceAssessment,
  isConversationAssessment,
  type VoiceContext,
  type VoiceSessionToken,
  type VoiceTurn,
} from "../../../shared/voice";

export class VoiceRequestError extends Error {}
async function request(path: string, body: unknown, signal: AbortSignal) {
  const token = await auth.getIdToken();
  if (USE_SUPABASE && !token)
    throw new VoiceRequestError("Sign in again before using Voice Studio.");
  let response: Response;
  try {
    response = await fetch(`/api/v1/voice/${path}`, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token
          ? { Authorization: `Bearer ${token}` }
          : { "X-ReCall-Workspace": workspaceId() }),
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new VoiceRequestError(
      "The local AI server is unavailable. Start or restart npm run dev:ai, then retry. Your transcript is kept.",
    );
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new VoiceRequestError(
      "Restart npm run dev:ai to load the Voice Studio endpoints, then retry.",
    );
  }
  if (!response.ok)
    throw new VoiceRequestError(
      data.message ??
        "Voice Studio could not complete the request. Restart the AI server and retry.",
    );
  return data;
}
export async function requestVoiceSession(
  context: VoiceContext,
  signal: AbortSignal,
): Promise<VoiceSessionToken> {
  const data = await request("session", { consent: true, context }, signal);
  if (data.inputMode !== "conversation")
    throw new VoiceRequestError(
      "Restart npm run dev:ai to enable continuous conversation, then reconnect. Your transcript is kept.",
    );
  if (
    typeof data.token !== "string" ||
    !data.token ||
    typeof data.model !== "string" ||
    typeof data.maxDurationSeconds !== "number" ||
    data.maxDurationSeconds < 1 ||
    data.maxDurationSeconds > 300
  )
    throw new VoiceRequestError(
      "The AI server returned an invalid voice session. Please retry.",
    );
  return data;
}
export async function evaluateVoice(
  context: VoiceContext,
  transcript: string,
  turns: VoiceTurn[],
  signal: AbortSignal,
) {
  const data = await request(
    "evaluate",
    {
      consent: true,
      context,
      transcript,
      turns: turns
        .slice(-50)
        .map((t) => ({ ...t, text: t.text.slice(0, 4000) })),
    },
    AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
  );
  if (!isVoiceAssessment(data.result))
    throw new VoiceRequestError(
      "Gemini returned an invalid assessment. Your answer is kept; please retry.",
    );
  return data.result;
}

export async function resolveVoiceConfusion(
  context: VoiceContext,
  transcript: string,
  signal: AbortSignal,
): Promise<import("../../../shared/voice").VoiceClosingResult> {
  const data = await request(
    "closing",
    { consent: true, context, transcript },
    AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  );
  const result = data.result;
  if (
    !result ||
    ![true, false, null].includes(result.hasConfusion) ||
    typeof result.reply !== "string" ||
    result.reply.length > 4000
  )
    throw new VoiceRequestError(
      "Gemini could not interpret the closing reply. Please retry or use the on-screen choices.",
    );
  return result;
}

export async function evaluateConversation(
  context: VoiceContext,
  transcript: string,
  turns: VoiceTurn[],
  signal: AbortSignal,
) {
  const data = await request(
    "conversation/evaluate",
    {
      consent: true,
      context,
      transcript,
      turns: turns
        .slice(-50)
        .map((t) => ({ ...t, text: t.text.slice(0, 4000) })),
    },
    AbortSignal.any([signal, AbortSignal.timeout(50000)]),
  );
  if (!isConversationAssessment(data.result))
    throw new VoiceRequestError(
      "Gemini returned an invalid conversation assessment. Your transcript is kept; please retry.",
    );
  return data.result;
}
