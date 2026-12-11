import type {
  CrossCourseLink,
  ExtractedConcept,
  ExtractedDependency,
} from "../backend/lambda/lib/contracts";

export interface CourseIngestionInput {
  courseId: string;
  name: string;
  sources: { name: string; text: string; type?: string; s3Key?: string }[];
  otherCourses: {
    id: string;
    name: string;
    concepts: { id: string; label: string; summary: string }[];
  }[];
}
export interface CourseIngestionResult {
  extractedSources?: { name: string; text: string }[];
  concepts: ExtractedConcept[];
  dependencies: ExtractedDependency[];
  industrySkills: string[];
  skillsSummary: string;
  links: CrossCourseLink[];
  warnings: string[];
  model: string;
  sourceChars: number;
  usedChars: number;
}
export interface CourseIngestionJob {
  id: string;
  status: "processing" | "ready" | "failed";
  stage: string;
  result?: CourseIngestionResult;
  error?: string;
}
