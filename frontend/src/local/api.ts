import type { Api } from "../api/types";
import { ApiRequestError } from "../api/types";
import type { GuideEntry } from "../contracts";
import { assess } from "../../../shared/intelligence";
import { nextReview } from "../../../shared/memory";
import { commitReview, deleteWorkspace, snapshot } from "./store";
import type { LocalConcept, Workspace } from "./types";
function entry(c: LocalConcept, w: Workspace): GuideEntry {
  return {
    conceptId: c.id,
    label: c.label,
    courseId: c.courseId,
    courseName: w.courses.find((x) => x.id === c.courseId)?.name ?? "",
    retention: c.retention,
    stability: c.stability,
    lastReviewed: c.lastReviewed,
    confidence: c.confidence,
    confidenceSource: c.confidenceSource,
    predictedForgetAt: nextReview(c.lastReviewed, c.stability, c.initial, 0.5),
    zScore: null,
    anomalous: false,
    urgency: 1 - c.retention,
    summary: c.description,
    explanation: c.description,
    resources: [],
    generatedAt: null,
  };
}
const unsupported = async (): Promise<never> => {
  throw new ApiRequestError(
    400,
    "local_workflow",
    "Use the local Library import or Review workspace for this action.",
  );
};
export function createLocalApi(): Api {
  return {
    async getGraph(courseId) {
      const w = await snapshot();
      if (courseId && !w.courses.some((c) => c.id === courseId))
        throw new ApiRequestError(404, "not_found", "Course not found.");
      const nodes = w.concepts.filter(
          (c) => !courseId || c.courseId === courseId,
        ),
        ids = new Set(nodes.map((n) => n.id));
      return {
        courses: w.courses.filter((c) => !courseId || c.id === courseId),
        nodes,
        edges: w.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
        crossCourseLinks: [],
      };
    },
    async getGuide() {
      const w = await snapshot();
      return {
        entries: w.concepts
          .map((c) => entry(c, w))
          .sort((a, b) => b.urgency - a.urgency),
      };
    },
    async getGuideEntry(id) {
      const w = await snapshot(),
        c = w.concepts.find((c) => c.id === id);
      if (!c) throw new ApiRequestError(404, "not_found", "Concept not found.");
      return { entry: entry(c, w) };
    },
    async postReview(req) {
      const c = (await snapshot()).concepts.find((c) => c.id === req.conceptId);
      if (!c) throw new Error("Concept not found.");
      const result = assess("", c.keyIdeas, c.label);
      const node = await commitReview({
        id: crypto.randomUUID(),
        conceptId: c.id,
        method: "self-review",
        result,
        answer: "Self-assessed recall",
        hints: 0,
        revealed: false,
        duration: 0,
        selfScore: req.rating === "got-it" ? 1 : 0,
      });
      return { node };
    },
    async getCourse(id) {
      const w = await snapshot(),
        course = w.courses.find((c) => c.id === id);
      if (!course)
        throw new ApiRequestError(404, "not_found", "Course not found.");
      return { course };
    },
    async getCourseSkills(id) {
      const w = await snapshot();
      if (!w.courses.some((c) => c.id === id))
        throw new Error("Course not found.");
      return { courseId: id, industrySkills: [], skillsSummary: "" };
    },
    getDecayStatus: unsupported,
    generateQuiz: unsupported,
    submitQuiz: unsupported,
    uploadQuiz: unsupported,
    linkCourses: unsupported,
    presign: unsupported,
    putFile: unsupported,
    createCourse: unsupported,
    async deleteAccount() {
      await deleteWorkspace();
      return { deleted: true };
    },
  };
}
