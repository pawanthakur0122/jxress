import { MEMORY, nextReview } from "../../../shared/memory";
import type { CourseIngestionResult } from "../../../shared/courseIngestion";
import type { LocalConcept, Source, Workspace } from "./types";

// Same 6,000-character window and 1,000-character lead as Synapse's excerptFor.
function excerptFor(text: string, label: string) {
  if (text.length <= 6000) return text;
  const needles = [label, label.replace(/\s*\(.*?\)\s*/g, " ").trim()].filter(
    Boolean,
  );
  const at =
    needles
      .map((n) => text.toLowerCase().indexOf(n.toLowerCase()))
      .find((n) => n >= 0) ?? -1;
  const start =
    at < 0 ? 0 : Math.max(0, Math.min(at - 1000, text.length - 6000));
  return text.slice(start, start + 6000);
}

/** Save concepts, child→parent edges, dependencies, cross-course edges and counts together. */
export function applyImportedGraph(
  ws: Workspace,
  courseId: string,
  result: CourseIngestionResult,
) {
  const course = ws.courses.find((c) => c.id === courseId);
  if (!course) throw new Error("The imported course no longer exists.");
  if (course.status === "ready") return; // A repeated poll must not reset review evidence.
  const record = ws.courseImports?.[courseId];
  if (result.extractedSources)
    result.extractedSources.forEach((extracted, i) => {
      const source = ws.sources.find((s) => s.id === record?.sourceIds[i]);
      if (source) source.text = extracted.text;
    });
  const sources = (record?.sourceIds ?? [])
    .map((id) => ws.sources.find((s) => s.id === id))
    .filter((s): s is Source => !!s);
  if (!sources.length)
    throw new Error("The uploaded course sources no longer exist.");
  if (
    !Array.isArray(result.concepts) ||
    result.concepts.length < 3 ||
    result.concepts.length > 40
  )
    throw new Error("Gemini did not return a usable concept map.");
  const at = new Date().toISOString();
  const ids = new Map(
    result.concepts.map((c) => [c.key, `${courseId}:${c.key}`]),
  );
  if (ids.size !== result.concepts.length)
    throw new Error("The concept map contains duplicate keys.");
  const fresh: LocalConcept[] = result.concepts.map((c) => {
    if (!c.key || !c.label || typeof c.summary !== "string")
      throw new Error("Invalid concept in the map.");
    const source =
      sources.find((s) =>
        s.text.toLowerCase().includes(c.label.toLowerCase()),
      ) ?? sources[0];
    const excerpt = excerptFor(source.text, c.label);
    return {
      id: ids.get(c.key)!,
      courseId,
      label: c.label,
      description: c.summary,
      keyIdeas: c.summary
        .split(/(?<=[.!?])\s+/)
        .filter(Boolean)
        .slice(0, 8),
      sourceId: source.id,
      excerpt,
      page: source.pages?.find((p) =>
        p.text.toLowerCase().includes(c.label.toLowerCase()),
      )?.page,
      parentId: c.parentKey ? ids.get(c.parentKey) : undefined,
      stability: MEMORY.initialStability,
      initial: 1,
      retention: 1,
      lastReviewed: at,
      createdAt: at,
      nextReview: nextReview(at, MEMORY.initialStability),
      confidence: null,
      confidenceSource: null,
      connectionCount: 0,
    };
  });
  const removed = new Set(
    ws.concepts.filter((c) => c.courseId === courseId).map((c) => c.id),
  );
  ws.concepts = [
    ...ws.concepts.filter((c) => c.courseId !== courseId),
    ...fresh,
  ];
  ws.edges = ws.edges.filter(
    (e) => !removed.has(e.source) && !removed.has(e.target),
  );
  const seen = new Set(
    ws.edges.map((e) => [e.source, e.target].sort().join("|")),
  );
  const connect = (
    source: string | undefined,
    target: string | undefined,
    relationType: "subconcept" | "prerequisite" | "related" | "cross-course",
  ) => {
    if (!source || !target || source === target) return;
    const pair = [source, target].sort().join("|");
    if (seen.has(pair)) return;
    seen.add(pair);
    ws.edges.push({
      source,
      target,
      relationType,
      isCrossCourse: relationType === "cross-course",
    });
  };
  for (const c of fresh)
    if (c.parentId) connect(c.id, c.parentId, "subconcept");
  for (const dep of result.dependencies)
    connect(
      ids.get(dep.from),
      ids.get(dep.to),
      dep.type === "prerequisite" ? "prerequisite" : "related",
    );
  ws.crossCourseLinks = (ws.crossCourseLinks ?? []).filter(
    (l) => l.sourceCourseId !== courseId && l.targetCourseId !== courseId,
  );
  for (const link of result.links) {
    if (link.sourceCourseId !== courseId && link.targetCourseId !== courseId)
      continue;
    const conceptIds = [
      ...new Set(link.sharedConceptIds.map((id) => ids.get(id) ?? id)),
    ].filter((id) => ws.concepts.some((c) => c.id === id));
    const a = conceptIds.filter(
      (id) =>
        ws.concepts.find((c) => c.id === id)?.courseId === link.sourceCourseId,
    );
    const b = conceptIds.filter(
      (id) =>
        ws.concepts.find((c) => c.id === id)?.courseId === link.targetCourseId,
    );
    if (!a.length || !b.length) continue;
    ws.crossCourseLinks.push({ ...link, sharedConceptIds: [...a, ...b] });
    for (const from of a) for (const to of b) connect(from, to, "cross-course");
  }
  for (const c of ws.concepts)
    c.connectionCount = ws.edges.filter(
      (e) => e.source === c.id || e.target === c.id,
    ).length;
  course.conceptCount = fresh.length;
  course.industrySkills = result.industrySkills;
  course.skillsSummary = result.skillsSummary;
  course.status = "ready";
  course.error = null;
  Object.assign(record!, {
    model: result.model,
    sourceChars: result.sourceChars,
    usedChars: result.usedChars,
    warnings: result.warnings,
  });
}
