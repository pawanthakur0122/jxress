import type { ConceptNode, Course, Edge } from "../contracts";
import type { Assessment, PaperMatch } from "../../../shared/intelligence";
export interface Source {
  id: string;
  name: string;
  text: string;
  type: string;
  createdAt: string;
  pages?: { page: number; text: string }[];
}
export interface LocalConcept extends ConceptNode {
  description: string;
  keyIdeas: string[];
  sourceId: string;
  excerpt: string;
  page?: number;
  initial: number;
  createdAt: string;
  nextReview: string;
}
export type ReviewMethod =
  | "typed-recall"
  | "voice-recall"
  | "quiz"
  | "teach-back"
  | "viva"
  | "interview"
  | "self-review";
export interface ReviewEvent {
  id: string;
  userId: string;
  conceptId: string;
  method: ReviewMethod;
  at: string;
  score: number;
  hints: number;
  revealed: boolean;
  previousStability: number;
  updatedStability: number;
  predicted: number;
  evaluation: Assessment["method"] | "self-assessed";
  evidenceConfidence: number;
  duration: number;
  answer: string;
}
export interface Examination {
  id: string;
  title: string;
  category: string;
  date: string;
  courseIds: string[];
  syllabus: string;
  dailyMinutes: number;
}
export interface Capture {
  id: string;
  text: string;
  at: string;
}
export interface Preferences {
  goal: string;
  target: number;
  dailyMinutes: number;
  quietStart: number;
  quietEnd: number;
  notifications: boolean;
  snoozedUntil: string;
  fontScale: number;
  language: string;
  playbackRate: number;
  provider: "deterministic" | "enhanced";
}
export interface Workspace {
  version: 1;
  id: string;
  demo: boolean;
  courses: Course[];
  concepts: LocalConcept[];
  edges: Edge[];
  sources: Source[];
  reviews: ReviewEvent[];
  exams: Examination[];
  questions: PaperMatch[];
  captures: Capture[];
  draft: string;
  deferrals?: Record<string, string>;
  preferences: Preferences;
}
export const DEFAULT_PREFERENCES: Preferences = {
  goal: "",
  target: 0.7,
  dailyMinutes: 10,
  quietStart: 22,
  quietEnd: 8,
  notifications: false,
  snoozedUntil: "",
  fontScale: 1,
  language: "en-US",
  playbackRate: 1,
  provider: "deterministic",
};
