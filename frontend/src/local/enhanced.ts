import { assess, type Assessment } from "../../../shared/intelligence";
import type { LocalConcept } from "./types";
import { aiUrl } from "../lib/urls";
import { auth } from "../auth";
import { workspaceId } from "./identity";
export async function enhancedAssessment(
  answer: string,
  concept: LocalConcept,
  signal: AbortSignal,
): Promise<{ result: Assessment; notice: string }> {
  const fallback = () => ({
    result: assess(answer, concept.keyIdeas, concept.label),
    notice:
      "Enhanced evaluation is temporarily unavailable. Your progress is preserved; approximate local assessment is available.",
  });
  try {
    const token = await auth.getIdToken();
    const response = await fetch(aiUrl("/api/v1/intelligence"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token
          ? { Authorization: `Bearer ${token}` }
          : { "X-ReCall-Workspace": workspaceId() }),
      },
      body: JSON.stringify({
        task: "assessment",
        consent: true,
        title: concept.label,
        text: concept.description,
        answer,
        ideas: concept.keyIdeas,
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) return fallback();
    const body = await response.json(),
      r = body.result;
    if (
      typeof r?.score !== "number" ||
      r.score < 0 ||
      r.score > 1 ||
      !["deterministic", "gemini", "local-model"].includes(r.method) ||
      ![r.covered, r.missing, r.misconceptions].every(
        (a) => Array.isArray(a) && a.every((x) => typeof x === "string"),
      ) ||
      typeof r.feedback !== "string" ||
      typeof r.followUp !== "string" ||
      typeof r.evidenceConfidence !== "number"
    )
      return fallback();
    return { result: r, notice: body.notice ?? "" };
  } catch {
    if (signal.aborted)
      throw new DOMException("Assessment cancelled.", "AbortError");
    return fallback();
  }
}
