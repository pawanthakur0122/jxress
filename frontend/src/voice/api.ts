import { auth } from "../auth";
import { USE_SUPABASE } from "../config";
import { workspaceId } from "../local/identity";
import { aiUrl } from "../lib/urls";
import { isPaperAnalysis, type PaperAnalysis } from "../../../shared/paper";
import {
  isVoiceAssessment,
  isConversationAssessment,
  isAssistantReply,
  isReviewQuiz,
  type AssistantReply,
  isVoiceStudyPack,
  type ReviewQuizQuestion,
  isVoiceTranscription,
  type VoiceAssessment,
  type VoiceContext,
  type VoiceLanguage,
  type VoiceStudyPack,
  type VoiceTranscription,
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
    response = await fetch(aiUrl(`/api/v1/voice/${path}`), {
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

export async function transcribeRecording(
  input: {
    audio: string;
    language: VoiceLanguage;
    title?: string;
    keyTerms?: string[];
  },
  signal: AbortSignal,
): Promise<VoiceTranscription> {
  const data = await request(
    "transcribe",
    {
      consent: true,
      mimeType: "audio/wav",
      audio: input.audio,
      language: input.language,
      title: input.title?.slice(0, 100),
      keyTerms: (input.keyTerms ?? [])
        .slice(0, 12)
        .map((t) => t.slice(0, 200)),
    },
    AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  );
  if (!isVoiceTranscription(data.result))
    throw new VoiceRequestError(
      "Gemini returned an unusable transcript. Record again or type your answer.",
    );
  return data.result;
}

export async function requestStudyPack(
  context: VoiceContext,
  answer: string,
  assessment: Pick<
    VoiceAssessment,
    "score" | "covered" | "missing" | "misconceptions"
  >,
  signal: AbortSignal,
): Promise<VoiceStudyPack> {
  const data = await request(
    "study",
    {
      consent: true,
      context,
      answer: answer.slice(0, 20000),
      assessment: {
        score: assessment.score,
        covered: assessment.covered.slice(0, 20),
        missing: assessment.missing.slice(0, 20),
        misconceptions: assessment.misconceptions.slice(0, 20),
      },
    },
    AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
  );
  if (!isVoiceStudyPack(data.result))
    throw new VoiceRequestError(
      "Gemini returned unusable study material. Please retry.",
    );
  return data.result;
}

export async function requestReviewQuiz(
  context: VoiceContext,
  signal: AbortSignal,
): Promise<ReviewQuizQuestion[]> {
  const data = await request(
    "quiz",
    { consent: true, context },
    AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
  );
  if (!isReviewQuiz(data.result))
    throw new VoiceRequestError(
      "Gemini returned unusable quiz questions. Please retry.",
    );
  return data.result;
}

export async function askAssistant(
  input: {
    question: string;
    general: boolean;
    history: { role: "user" | "assistant"; text: string }[];
    notes: { conceptId: string; title: string; course: string; text: string }[];
    memory: {
      conceptId: string;
      title: string;
      course: string;
      retention: number;
    }[];
  },
  signal: AbortSignal,
): Promise<AssistantReply> {
  const data = await request(
    "assistant",
    { consent: true, ...input },
    AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  );
  if (!isAssistantReply(data.result))
    throw new VoiceRequestError("Gemini returned an unusable answer. Please retry.");
  return data.result;
}

export async function requestLearnPack(
  context: VoiceContext,
  signal: AbortSignal,
): Promise<VoiceStudyPack> {
  const data = await request(
    "learn",
    { consent: true, context },
    AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
  );
  if (!isVoiceStudyPack(data.result) || data.result.practiceQuestions.length < 3)
    throw new VoiceRequestError(
      "Gemini returned unusable learning material. Please retry.",
    );
  return data.result;
}

/** ReCall AI reads an exam paper (text, or the PDF itself when scanned) and finds the concepts it tests. */
export async function analyzePaper(
  input: {
    name: string;
    text: string;
    pdf?: string;
    courses: { id: string; name: string }[];
    concepts: { id: string; title: string; courseId: string }[];
  },
  signal: AbortSignal,
): Promise<PaperAnalysis> {
  const data = await request(
    "paper",
    { consent: true, ...input },
    AbortSignal.any([signal, AbortSignal.timeout(100_000)]),
  );
  if (!isPaperAnalysis(data.result))
    throw new VoiceRequestError(
      "ReCall AI returned an unusable reading of this paper. Please retry.",
    );
  return data.result;
}
