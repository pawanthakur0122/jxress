import type { Assessment } from "./intelligence";

export const VOICE_LANGUAGES = [
  { code: "en-IN", name: "English", native: "English" },
  { code: "hi-IN", name: "Hindi", native: "हिन्दी" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు" },
] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number]["code"];
export interface VoiceTopicContext {
  conceptId: string;
  title: string;
  question: string;
  sourceText: string;
  keyIdeas: string[];
}
export interface VoiceConversationAssessment {
  topics: { conceptId: string; answer: string; assessment: VoiceAssessment }[];
  feedback: string;
}
export interface VoiceContext {
  topics?: VoiceTopicContext[];
  category?: VoiceCategory;
  conceptId: string;
  title: string;
  question: string;
  sourceText: string;
  keyIdeas: string[];
  language: VoiceLanguage;
}
export interface VoiceTurn {
  role: "user" | "assistant";
  text: string;
}
export interface VoiceAssessment extends Assessment {
  assistanceUsed: boolean;
}
export interface VoiceSessionToken {
  inputMode: "conversation";
  token: string;
  model: string;
  expiresAt: string;
  maxDurationSeconds: number;
}
export function voiceLanguage(value: string): VoiceLanguage {
  return (
    VOICE_LANGUAGES.find(
      (l) => l.code === value || l.code.slice(0, 2) === value.slice(0, 2),
    )?.code ?? "en-IN"
  );
}
export function voiceQuestion(title: string, language: VoiceLanguage): string {
  switch (language) {
    case "hi-IN":
      return `अपने नोट्स देखे बिना, ${title} और इसके मुख्य विचार अपने शब्दों में समझाइए।`;
    case "kn-IN":
      return `ನಿಮ್ಮ ಟಿಪ್ಪಣಿಗಳನ್ನು ನೋಡದೆ, ${title} ಮತ್ತು ಅದರ ಮುಖ್ಯ ವಿಚಾರಗಳನ್ನು ನಿಮ್ಮ ಮಾತಿನಲ್ಲಿ ವಿವರಿಸಿ.`;
    case "te-IN":
      return `మీ నోట్స్ చూడకుండా, ${title} మరియు దాని ముఖ్య భావాలను మీ సొంత మాటల్లో వివరించండి.`;
    default:
      return `Without looking at your notes, explain ${title} and its key ideas.`;
  }
}
export function isVoiceAssessment(value: unknown): value is VoiceAssessment {
  if (!value || typeof value !== "object") return false;
  const a = value as Record<string, unknown>;
  return (
    a.method === "gemini" &&
    typeof a.score === "number" &&
    Number.isFinite(a.score) &&
    a.score >= 0 &&
    a.score <= 1 &&
    typeof a.evidenceConfidence === "number" &&
    Number.isFinite(a.evidenceConfidence) &&
    a.evidenceConfidence >= 0 &&
    a.evidenceConfidence <= 1 &&
    [a.covered, a.missing, a.misconceptions].every(
      (v) =>
        Array.isArray(v) &&
        v.length <= 20 &&
        v.every((s) => typeof s === "string" && s.length <= 3000),
    ) &&
    typeof a.feedback === "string" &&
    a.feedback.length <= 4000 &&
    typeof a.followUp === "string" &&
    a.followUp.length <= 1000 &&
    typeof a.assistanceUsed === "boolean"
  );
}

export const VOICE_CATEGORIES = [
  {
    id: "exam",
    label: "Exam preparation",
    instruction:
      "Explain the key points and reasoning you would include in an exam answer.",
  },
  {
    id: "viva",
    label: "Viva practice",
    instruction:
      "Give a concise oral explanation, including how and why it works.",
  },
  {
    id: "interview",
    label: "Technical interview",
    instruction:
      "Explain its practical use and any tradeoffs supported by your notes.",
  },
  {
    id: "revision",
    label: "Concept revision",
    instruction:
      "Teach the idea simply, using an example if your notes support one.",
  },
] as const;
export type VoiceCategory = (typeof VOICE_CATEGORIES)[number]["id"];
export interface VoicePracticeTopic {
  conceptId: string;
  label: string;
  question: string;
  answer: string;
  assessment: VoiceAssessment;
  attempts: number;
  reviewId: string;
}
export interface VoicePracticeSession {
  feedback?: string;
  id: string;
  category: VoiceCategory;
  courseId: string;
  courseName: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  status: "in-progress" | "completed" | "ended";
  selectedTopics: { conceptId: string; label: string }[];
  topics: VoicePracticeTopic[];
  confusionChecked: boolean;
}
export interface VoiceClosingResult {
  hasConfusion: boolean | null;
  reply: string;
}
export function voiceAnswerIsCorrect(result: VoiceAssessment): boolean {
  return (
    result.score >= 0.9 &&
    result.evidenceConfidence >= 0.65 &&
    !result.missing.length &&
    !result.misconceptions.length
  );
}
export function voiceSessionSummary(session: VoicePracticeSession) {
  return {
    score: session.topics.length
      ? session.topics.reduce((sum, topic) => sum + topic.assessment.score, 0) /
        session.topics.length
      : 0,
    correct: session.topics.filter((topic) =>
      voiceAnswerIsCorrect(topic.assessment),
    ).length,
    assessed: session.topics.length,
    planned: session.selectedTopics.length,
  };
}
export function voicePracticeQuestion(
  title: string,
  category: VoiceCategory,
  language: VoiceLanguage,
): string {
  const suffixes: Record<VoiceLanguage, Record<VoiceCategory, string>> = {
    "en-IN": Object.fromEntries(
      VOICE_CATEGORIES.map((c) => [c.id, c.instruction]),
    ) as Record<VoiceCategory, string>,
    "hi-IN": {
      exam: "परीक्षा के उत्तर के मुख्य बिंदु और तर्क बताइए।",
      viva: "संक्षेप में बताइए कि यह कैसे और क्यों काम करता है।",
      interview: "अपने नोट्स के आधार पर इसका व्यावहारिक उपयोग और सीमाएँ बताइए।",
      revision: "इसे सरल भाषा में समझाइए और नोट्स में हो तो उदाहरण दीजिए।",
    },
    "kn-IN": {
      exam: "ಪರೀಕ್ಷೆಯ ಉತ್ತರದ ಮುಖ್ಯ ಅಂಶಗಳು ಮತ್ತು ಕಾರಣಗಳನ್ನು ವಿವರಿಸಿ.",
      viva: "ಇದು ಹೇಗೆ ಮತ್ತು ಏಕೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ ಎಂದು ಸಂಕ್ಷಿಪ್ತವಾಗಿ ಹೇಳಿ.",
      interview: "ನಿಮ್ಮ ಟಿಪ್ಪಣಿಗಳ ಆಧಾರದಲ್ಲಿ ಇದರ ಬಳಕೆ ಮತ್ತು ಮಿತಿಗಳನ್ನು ವಿವರಿಸಿ.",
      revision: "ಸರಳವಾಗಿ ವಿವರಿಸಿ; ಟಿಪ್ಪಣಿಗಳಲ್ಲಿ ಇದ್ದರೆ ಉದಾಹರಣೆ ನೀಡಿ.",
    },
    "te-IN": {
      exam: "పరీక్ష సమాధానంలో ముఖ్య అంశాలు మరియు కారణాలను వివరించండి.",
      viva: "ఇది ఎలా, ఎందుకు పనిచేస్తుందో సంక్షిప్తంగా చెప్పండి.",
      interview: "మీ నోట్స్ ఆధారంగా దీని ఉపయోగం మరియు పరిమితులను వివరించండి.",
      revision: "సులభంగా వివరించండి; నోట్స్‌లో ఉంటే ఉదాహరణ ఇవ్వండి.",
    },
  };
  return `${voiceQuestion(title, language)} ${suffixes[language][category]}`;
}
export function voiceClosingQuestion(language: VoiceLanguage): string {
  return {
    "en-IN":
      "Do you have any confusion about the topics we practised? Say no if you are ready to see your results, or tell me what you would like clarified.",
    "hi-IN":
      "क्या अभ्यास किए विषयों में कोई उलझन है? परिणाम देखने के लिए नहीं कहें, या अपना सवाल बताइए।",
    "kn-IN":
      "ನಾವು ಅಭ್ಯಾಸ ಮಾಡಿದ ವಿಷಯಗಳ ಬಗ್ಗೆ ಏನಾದರೂ ಗೊಂದಲವಿದೆಯೇ? ಫಲಿತಾಂಶ ನೋಡಲು ಇಲ್ಲ ಎಂದು ಹೇಳಿ ಅಥವಾ ನಿಮ್ಮ ಪ್ರಶ್ನೆ ತಿಳಿಸಿ.",
    "te-IN":
      "మనం సాధన చేసిన అంశాలపై ఏమైనా సందేహాలున్నాయా? ఫలితాల కోసం లేదు అని చెప్పండి లేదా మీ సందేహం వివరించండి.",
  }[language];
}

export function isConversationAssessment(
  value: unknown,
): value is VoiceConversationAssessment {
  if (!value || typeof value !== "object") return false;
  const v = value as VoiceConversationAssessment;
  return (
    typeof v.feedback === "string" &&
    v.feedback.length <= 4000 &&
    Array.isArray(v.topics) &&
    v.topics.length <= 5 &&
    v.topics.every(
      (t) =>
        !!t &&
        typeof t === "object" &&
        typeof t.conceptId === "string" &&
        typeof t.answer === "string" &&
        t.answer.trim().length > 0 &&
        t.answer.length <= 20000 &&
        isVoiceAssessment(t.assessment),
    )
  );
}
