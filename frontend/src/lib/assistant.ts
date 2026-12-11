// Ask AI helpers: language detection, the "what am I forgetting" intent,
// localized interface text and the hand-off of studied concepts to Review.
import type { VoiceLanguage } from "../../../shared/voice";
import type { LocalConcept, Workspace } from "../local/types";
import { shortCourse } from "../features/presentation";

/** Below this estimated retention a concept is "at risk" and offered for learning. */
export const AT_RISK_RETENTION = 0.4;

const NEPALI_MARKERS =
  /(छ|छन्|छु|हो\?|मेरो|मलाई|कुन|के हो|बिर्स|गर्न|भएको|हुन्छ|सक्छु|पर्छ)/;

/** Guesses the question's language from its script; Gemini refines this when it answers. */
export function detectLanguage(text: string): VoiceLanguage {
  if (/[ಀ-೿]/.test(text)) return "kn-IN";
  if (/[ఀ-౿]/.test(text)) return "te-IN";
  if (/[ऀ-ॿ]/.test(text)) return NEPALI_MARKERS.test(text) ? "ne-NP" : "hi-IN";
  return "en-IN";
}

const FORGETTING = [
  // English
  /\b(forget|forgetting|forgot|fading|fade|weakest|weak (concepts?|topics?|areas?)|losing|slipping|low retention|retention (level|score)s?|about to forget|need(s)? (to be )?revis(ed|ion|e)|what should i revise)\b/i,
  // Hindi / romanized Hindi
  /(भूल|कमज़ोर|कमजोर|याद नहीं|दोहरा|\bbhool|\bbhul|\bkamzor|\bkamjor)/i,
  // Kannada / romanized Kannada
  /(ಮರೆ|ದುರ್ಬಲ|ನೆನಪಿನಿಂದ|ಪುನರಾವರ್ತ|\bmarey|\bmarethu)/i,
  // Nepali / romanized Nepali
  /(बिर्स|सम्झना कम|दोहोर्या|\bbirs)/i,
  // Telugu
  /(మర్చి|బలహీన|మరిచి)/,
];
export function isForgettingQuestion(text: string): boolean {
  return FORGETTING.some((r) => r.test(text));
}

type Key =
  | "title"
  | "intro"
  | "none"
  | "retention"
  | "openMap"
  | "learn"
  | "learnTitle"
  | "learnIntro"
  | "notNow"
  | "review"
  | "preparing"
  | "studied"
  | "learnWeak"
  | "showMore"
  | "showFewer"
  | "generating"
  | "consentLearn"
  | "allowLearn"
  | "cancel";
const TEXT: Record<VoiceLanguage, Record<Key, string>> = {
  "en-IN": {
    title: "Concepts you’re about to forget",
    intro: "From your Knowledge Map, across all courses, weakest first:",
    none: "Nothing is below your review target right now. Your memory looks healthy.",
    retention: "estimated retention",
    openMap: "Open weak concepts on the Knowledge Map",
    learn: "Learn",
    learnTitle: "Some concepts are fading fast",
    learnIntro:
      "These are below 40% retention. Pick one to learn it again now:",
    notNow: "Not now",
    review: "Review your understanding",
    preparing: "ReCall AI is preparing material to learn",
    generating: "ReCall AI is generating your answer",
    studied: "You studied",
    learnWeak: "Learn the weakest concepts",
    showMore: "Show {n} more",
    showFewer: "Show fewer",
    consentLearn:
      "Learning this uses Gemini: the concept’s notes are sent to Google Gemini to write material for you.",
    allowLearn: "Allow Gemini and learn",
    cancel: "Cancel",
  },
  "hi-IN": {
    title: "जो अवधारणाएँ आप भूलने वाले हैं",
    intro: "आपके नॉलेज मैप से, सभी कोर्स में, सबसे कमज़ोर पहले:",
    none: "अभी कुछ भी आपके रिव्यू लक्ष्य से नीचे नहीं है। आपकी याददाश्त ठीक है।",
    retention: "अनुमानित याद",
    openMap: "नॉलेज मैप पर कमज़ोर अवधारणाएँ खोलें",
    learn: "सीखें",
    learnTitle: "कुछ अवधारणाएँ तेज़ी से भूल रही हैं",
    learnIntro: "ये 40% से कम याद में हैं। अभी दोबारा सीखने के लिए एक चुनें:",
    notNow: "अभी नहीं",
    review: "अपनी समझ जाँचें",
    preparing: "ReCall AI सीखने की सामग्री तैयार कर रहा है",
    generating: "ReCall AI आपका उत्तर तैयार कर रहा है",
    studied: "आपने पढ़ा",
    learnWeak: "सबसे कमज़ोर अवधारणाएँ सीखें",
    showMore: "{n} और दिखाएँ",
    showFewer: "कम दिखाएँ",
    consentLearn:
      "यह सीखने के लिए Gemini का उपयोग होता है: आपके लिए सामग्री लिखने हेतु इस अवधारणा के नोट्स Google Gemini को भेजे जाते हैं।",
    allowLearn: "Gemini की अनुमति दें और सीखें",
    cancel: "रद्द करें",
  },
  "kn-IN": {
    title: "ನೀವು ಮರೆಯಲಿರುವ ಪರಿಕಲ್ಪನೆಗಳು",
    intro: "ನಿಮ್ಮ ಜ್ಞಾನ ನಕ್ಷೆಯಿಂದ, ಎಲ್ಲಾ ಕೋರ್ಸ್‌ಗಳಲ್ಲಿ, ಅತ್ಯಂತ ದುರ್ಬಲವಾದವು ಮೊದಲು:",
    none: "ಈಗ ಯಾವುದೂ ನಿಮ್ಮ ಪುನರಾವಲೋಕನ ಗುರಿಗಿಂತ ಕಡಿಮೆ ಇಲ್ಲ. ನಿಮ್ಮ ನೆನಪು ಚೆನ್ನಾಗಿದೆ.",
    retention: "ಅಂದಾಜು ನೆನಪು",
    openMap: "ದುರ್ಬಲ ಪರಿಕಲ್ಪನೆಗಳನ್ನು ಜ್ಞಾನ ನಕ್ಷೆಯಲ್ಲಿ ತೆರೆಯಿರಿ",
    learn: "ಕಲಿಯಿರಿ",
    learnTitle: "ಕೆಲವು ಪರಿಕಲ್ಪನೆಗಳು ವೇಗವಾಗಿ ಮರೆಯಾಗುತ್ತಿವೆ",
    learnIntro: "ಇವು 40% ಕ್ಕಿಂತ ಕಡಿಮೆ ನೆನಪಿನಲ್ಲಿವೆ. ಈಗ ಮತ್ತೆ ಕಲಿಯಲು ಒಂದನ್ನು ಆರಿಸಿ:",
    notNow: "ಈಗ ಬೇಡ",
    review: "ನಿಮ್ಮ ತಿಳುವಳಿಕೆಯನ್ನು ಪರಿಶೀಲಿಸಿ",
    preparing: "ReCall AI ಕಲಿಕೆಯ ವಿಷಯವನ್ನು ಸಿದ್ಧಪಡಿಸುತ್ತಿದೆ",
    generating: "ReCall AI ನಿಮ್ಮ ಉತ್ತರವನ್ನು ಸಿದ್ಧಪಡಿಸುತ್ತಿದೆ",
    studied: "ನೀವು ಓದಿದ್ದು",
    learnWeak: "ಅತ್ಯಂತ ದುರ್ಬಲ ಪರಿಕಲ್ಪನೆಗಳನ್ನು ಕಲಿಯಿರಿ",
    showMore: "ಇನ್ನೂ {n} ತೋರಿಸಿ",
    showFewer: "ಕಡಿಮೆ ತೋರಿಸಿ",
    consentLearn:
      "ಇದನ್ನು ಕಲಿಯಲು Gemini ಬಳಸಲಾಗುತ್ತದೆ: ನಿಮಗಾಗಿ ವಿಷಯ ಬರೆಯಲು ಈ ಪರಿಕಲ್ಪನೆಯ ಟಿಪ್ಪಣಿಗಳನ್ನು Google Gemini ಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ.",
    allowLearn: "Gemini ಗೆ ಅನುಮತಿಸಿ ಮತ್ತು ಕಲಿಯಿರಿ",
    cancel: "ರದ್ದುಮಾಡಿ",
  },
  "te-IN": {
    title: "మీరు మర్చిపోబోతున్న భావనలు",
    intro: "మీ నాలెడ్జ్ మ్యాప్ నుండి, అన్ని కోర్సుల్లో, బలహీనమైనవి ముందు:",
    none: "ప్రస్తుతం ఏదీ మీ రివ్యూ లక్ష్యం కంటే తక్కువగా లేదు.",
    retention: "అంచనా జ్ఞాపకం",
    openMap: "బలహీన భావనలను నాలెడ్జ్ మ్యాప్‌లో తెరవండి",
    learn: "నేర్చుకోండి",
    learnTitle: "కొన్ని భావనలు వేగంగా మరుగవుతున్నాయి",
    learnIntro:
      "ఇవి 40% కంటే తక్కువ జ్ఞాపకంలో ఉన్నాయి. ఇప్పుడు మళ్లీ నేర్చుకోవడానికి ఒకటి ఎంచుకోండి:",
    notNow: "ఇప్పుడు కాదు",
    review: "మీ అవగాహనను పరీక్షించండి",
    preparing: "ReCall AI నేర్చుకునే విషయం సిద్ధం చేస్తోంది",
    generating: "ReCall AI మీ సమాధానాన్ని సిద్ధం చేస్తోంది",
    studied: "మీరు చదివింది",
    learnWeak: "బలహీనమైన భావనలను నేర్చుకోండి",
    showMore: "మరో {n} చూపించు",
    showFewer: "తక్కువ చూపించు",
    consentLearn:
      "దీన్ని నేర్చుకోవడానికి Gemini ఉపయోగిస్తారు: మీ కోసం విషయం రాయడానికి ఈ భావన నోట్స్ Google Geminiకి పంపబడతాయి.",
    allowLearn: "Geminiకి అనుమతించి నేర్చుకోండి",
    cancel: "రద్దు చేయి",
  },
  "ne-NP": {
    title: "तपाईंले बिर्सन लागेका अवधारणाहरू",
    intro: "तपाईंको नलेज म्यापबाट, सबै कोर्समा, सबैभन्दा कमजोर पहिले:",
    none: "अहिले कुनै पनि तपाईंको समीक्षा लक्ष्यभन्दा तल छैन। तपाईंको सम्झना राम्रो छ।",
    retention: "अनुमानित सम्झना",
    openMap: "कमजोर अवधारणाहरू नलेज म्यापमा खोल्नुहोस्",
    learn: "सिक्नुहोस्",
    learnTitle: "केही अवधारणाहरू छिट्टै बिर्सिँदै छन्",
    learnIntro: "यी 40% भन्दा कम सम्झनामा छन्। अहिले फेरि सिक्न एउटा छान्नुहोस्:",
    notNow: "अहिले होइन",
    review: "आफ्नो बुझाइ जाँच्नुहोस्",
    preparing: "ReCall AI ले सिक्ने सामग्री तयार गर्दै छ",
    generating: "ReCall AI ले तपाईंको उत्तर तयार गर्दै छ",
    studied: "तपाईंले पढ्नुभयो",
    learnWeak: "सबैभन्दा कमजोर अवधारणाहरू सिक्नुहोस्",
    showMore: "थप {n} देखाउनुहोस्",
    showFewer: "कम देखाउनुहोस्",
    consentLearn:
      "यो सिक्न Gemini प्रयोग हुन्छ: तपाईंका लागि सामग्री लेख्न यस अवधारणाका नोटहरू Google Gemini मा पठाइन्छ।",
    allowLearn: "Gemini लाई अनुमति दिनुहोस् र सिक्नुहोस्",
    cancel: "रद्द गर्नुहोस्",
  },
};
export function askText(language: VoiceLanguage, key: Key): string {
  return TEXT[language]?.[key] ?? TEXT["en-IN"][key];
}

export interface ForgettingGroup {
  courseId: string;
  course: string;
  concepts: { id: string; label: string; retention: number }[];
}
/** Weak concepts grouped by course (all categories), weakest first. */
export function forgettingReport(
  data: Workspace,
  question: string,
): { groups: ForgettingGroup[]; atRisk: string[] } {
  const lower = question.toLowerCase();
  const mentioned = data.courses.find(
    (c) =>
      lower.includes(c.name.toLowerCase()) ||
      lower.includes(shortCourse(c.name).toLowerCase()),
  );
  const weak = data.concepts
    .filter(
      (c) =>
        (!mentioned || c.courseId === mentioned.id) &&
        c.retention < data.preferences.target,
    )
    .sort((a, b) => a.retention - b.retention);
  const groups: ForgettingGroup[] = [];
  for (const course of data.courses) {
    const concepts = weak
      .filter((c) => c.courseId === course.id)
      .map((c) => ({ id: c.id, label: c.label, retention: c.retention }));
    if (concepts.length)
      groups.push({ courseId: course.id, course: course.name, concepts });
  }
  groups.sort((a, b) => a.concepts[0].retention - b.concepts[0].retention);
  return {
    groups,
    atRisk: weak
      .filter((c) => c.retention < AT_RISK_RETENTION)
      .map((c) => c.id)
      .slice(0, 8),
  };
}

/** Memory estimates sent to Gemini so it can answer "what am I forgetting" in any language. */
export function memorySummary(data: Workspace) {
  return data.concepts
    .slice()
    .sort((a, b) => a.retention - b.retention)
    .slice(0, 80)
    .map((c) => ({
      conceptId: c.id,
      title: c.label.slice(0, 100),
      course: (data.courses.find((x) => x.id === c.courseId)?.name ?? "").slice(
        0,
        120,
      ),
      retention: Math.min(1, Math.max(0, c.retention)),
    }));
}

export function noteFor(data: Workspace, c: LocalConcept) {
  return {
    conceptId: c.id,
    title: c.label.slice(0, 100),
    course: (data.courses.find((x) => x.id === c.courseId)?.name ?? "").slice(
      0,
      120,
    ),
    text: [c.description, ...c.keyIdeas, c.excerpt]
      .filter(Boolean)
      .join("\n")
      .slice(0, 3000),
  };
}

// ---- Hand-off to Review: what was studied in Ask AI and the questions to check it.
const STUDY_KEY = "recall.ask-study";
export interface AskStudy {
  [conceptId: string]: { questions: string[]; at: string };
}
export function loadAskStudy(): AskStudy {
  try {
    const value = JSON.parse(sessionStorage.getItem(STUDY_KEY) ?? "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
export function rememberAskStudy(conceptId: string, questions: string[]) {
  const all = loadAskStudy();
  all[conceptId] = {
    questions: questions.slice(0, 3).map((q) => q.slice(0, 1000)),
    at: new Date().toISOString(),
  };
  sessionStorage.setItem(STUDY_KEY, JSON.stringify(all));
}
export function reviewLinkFor(conceptIds: string[]) {
  return `/app/review?method=voice-recall&from=ask&concepts=${conceptIds
    .map(encodeURIComponent)
    .join(",")}`;
}

/** The topic context Gemini needs for questions, grading and learning material. */
export function topicContext(
  c: LocalConcept,
  question: string,
  language: VoiceLanguage,
): import("../../../shared/voice").VoiceContext {
  return {
    conceptId: c.id,
    title: c.label.slice(0, 100),
    question: question.slice(0, 1000),
    sourceText: (c.excerpt || c.description || c.label).slice(0, 12000),
    keyIdeas: c.keyIdeas.slice(0, 8).map((k) => k.slice(0, 3000)),
    language,
    category: "revision",
  };
}
