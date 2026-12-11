// The Gemini prompt, JSON repair, retry, skills and comparison code is reused
// unchanged from Synapse commit 8b8b85846e634affccbc92456e6fd78032fc4358.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { extractConcepts } from "../lambda/lib/gemini/extract";
import { tagSkills } from "../lambda/lib/gemini/skills";
import { compareCourses } from "../lambda/lib/gemini/compare";
import { modelName } from "../lambda/lib/gemini/client";
import { extractText } from "../lambda/lib/aws/textract";
import { assertOwnsKey } from "../lambda/lib/aws/s3";
import { HttpError, describeError } from "../lambda/lib/http";
import type {
  CourseIngestionInput,
  CourseIngestionJob,
  CourseIngestionResult,
} from "../../shared/courseIngestion";

export const ingestionSchema = z
  .object({
    courseId: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    sources: z
      .array(
        z
          .object({
            name: z.string().min(1).max(256),
            text: z.string().max(150_000),
            type: z.string().max(100).optional(),
            s3Key: z.string().max(512).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(5),
    otherCourses: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            name: z.string().max(100),
            concepts: z
              .array(
                z
                  .object({
                    id: z.string().max(100),
                    label: z.string().max(100),
                    summary: z.string().max(6000),
                  })
                  .strict(),
              )
              .max(60),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

export function ingestionConfiguration() {
  const textProvider =
    process.env.INGEST_TEXT_PROVIDER === "textract" ? "textract" : "browser";
  if (
    process.env.AI_PROVIDER !== "gemini" ||
    !process.env.GEMINI_API_KEY ||
    !process.env.GEMINI_MODEL
  )
    return {
      ready: false,
      message:
        "Course mapping needs Gemini. Configure AI_PROVIDER=gemini, GEMINI_API_KEY and GEMINI_MODEL in the root .env, then restart npm run dev:ai.",
    };
  if (process.env.GEMINI_FREE_TIER_ACK !== "true")
    return {
      ready: false,
      message:
        "Gemini is configured but not enabled. After verifying paid billing is disabled, set GEMINI_FREE_TIER_ACK=true in the root .env and restart npm run dev:ai.",
    };
  if (textProvider === "textract" && !process.env.UPLOADS_BUCKET)
    return {
      ready: false,
      message:
        "Synapse AWS mode needs UPLOADS_BUCKET, AWS_REGION and AWS credentials. Or use INGEST_TEXT_PROVIDER=browser for local PDF/OCR reading.",
    };
  return {
    ready: true,
    message: "Gemini course mapping is configured.",
    model: modelName(),
    textProvider,
  };
}

export const synapseSteps = { extractConcepts, tagSkills, compareCourses };
type Steps = typeof synapseSteps & { extractText?: typeof extractText };

export async function processCourse(
  input: CourseIngestionInput,
  progress: (stage: string) => void,
  steps: Steps = synapseSteps,
  now = Date.now,
): Promise<CourseIngestionResult> {
  const started = now();
  let sources = input.sources;
  if (sources.some((s) => s.s3Key)) {
    progress("Reading uploaded files with AWS Textract");
    sources = await Promise.all(
      sources.map(async (s) => ({
        ...s,
        text: s.s3Key
          ? await (steps.extractText ?? extractText)(s.s3Key, s.type, {
              deadlineMs: 100_000,
            })
          : s.text,
      })),
    );
  }
  const sourceText = sources
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join("\n\n");
  if (sourceText.length < 200)
    throw new HttpError(
      400,
      "not_enough_text",
      "We could not find enough readable text in those files to build a concept map. Try clearer or longer notes.",
    );
  progress("Finding concepts and dependencies with Gemini");
  const extracted = await steps.extractConcepts(sourceText, input.name);
  const result: CourseIngestionResult = {
    ...extracted,
    industrySkills: [],
    skillsSummary: "",
    links: [],
    warnings: [],
    model: modelName(),
    sourceChars: sourceText.length,
    usedChars: Math.min(60_000, sourceText.length),
    ...(input.sources.some((s) => s.s3Key)
      ? {
          extractedSources: sources.map((s) => ({
            name: s.name,
            text: s.text.slice(0, 60_000),
          })),
        }
      : {}),
  };
  // Match upstream: optional enrichment cannot fail an otherwise valid graph.
  if (now() - started < 240_000) {
    progress("Tagging industry skills and connecting existing courses");
    const labels = extracted.concepts
      .filter((c) => !c.parentKey)
      .map((c) => c.label);
    const course = {
      id: input.courseId,
      name: input.name,
      concepts: extracted.concepts.map((c) => ({
        id: c.key,
        label: c.label,
        summary: c.summary,
      })),
    };
    const [skills, linking] = await Promise.all([
      Promise.allSettled([steps.tagSkills(input.name, labels)]),
      Promise.allSettled(
        input.otherCourses
          .filter((c) => c.id !== input.courseId)
          .map((other) => steps.compareCourses(course, other)),
      ),
    ]);
    if (skills[0].status === "fulfilled")
      Object.assign(result, skills[0].value);
    else
      result.warnings.push(
        "Industry skill tagging was unavailable. Your concept map is complete.",
      );
    for (const link of linking) {
      if (link.status === "fulfilled") result.links.push(...link.value);
      else result.warnings.push("A cross-course comparison was unavailable.");
    }
  } else
    result.warnings.push(
      "Skill tagging and cross-course linking were skipped after the processing time budget.",
    );
  return result;
}

export class CourseIngestionJobs {
  private jobs = new Map<
    string,
    { owner: string; at: number; fingerprint: string; job: CourseIngestionJob }
  >();
  private usage = new Map<string, number>();
  constructor(private steps: Steps = synapseSteps) {}
  start(owner: string, input: CourseIngestionInput): CourseIngestionJob {
    const config = ingestionConfiguration();
    if (!config.ready)
      throw new HttpError(503, "gemini_not_configured", config.message);
    for (const source of input.sources) {
      if (config.textProvider === "textract")
        assertOwnsKey(owner, source.s3Key);
      else if (source.s3Key)
        throw new HttpError(
          400,
          "wrong_reader",
          "AWS OCR is not configured for this local server.",
        );
    }
    const at = Date.now();
    for (const [id, record] of this.jobs)
      if (at - record.at > 60 * 60_000 && record.job.status !== "processing")
        this.jobs.delete(id);
    const fingerprint = JSON.stringify(input);
    const duplicate = [...this.jobs.values()].find(
      (r) =>
        r.owner === owner &&
        r.fingerprint === fingerprint &&
        r.job.status !== "failed",
    );
    if (duplicate) return { ...duplicate.job };
    if (
      this.jobs.size >= 100 ||
      [...this.jobs.values()].filter((r) => r.job.status === "processing")
        .length >= 2
    )
      throw new HttpError(
        429,
        "busy",
        "Two courses are already being processed. Please retry shortly.",
      );
    const day = new Date(at).toISOString().slice(0, 10);
    for (const key of this.usage.keys())
      if (!key.startsWith(day)) this.usage.delete(key);
    const usageKey = day + ":" + owner;
    const limit = Math.min(
      8,
      Math.max(1, Number(process.env.INGEST_DAILY_LIMIT) || 8),
    );
    if ((this.usage.get(usageKey) ?? 0) >= limit)
      throw new HttpError(
        429,
        "daily_limit",
        "The daily course upload limit has been reached.",
      );
    this.usage.set(usageKey, (this.usage.get(usageKey) ?? 0) + 1);
    const job: CourseIngestionJob = {
      id: randomUUID(),
      status: "processing",
      stage: "Starting concept extraction",
    };
    this.jobs.set(job.id, { owner, at, fingerprint, job });
    void processCourse(
      input,
      (stage) => {
        job.stage = stage;
      },
      this.steps,
    )
      .then((result) => {
        job.result = result;
        job.status = "ready";
        job.stage = "Map ready";
      })
      .catch((error) => {
        console.warn(`[course-ingestion] ${describeError(error)}`);
        job.status = "failed";
        job.stage = "Processing failed";
        job.error =
          error instanceof HttpError
            ? error.message
            : "Something went wrong while processing this course. Please try again.";
      });
    return { ...job };
  }
  get(owner: string, id: string): CourseIngestionJob {
    const record = this.jobs.get(id);
    if (!record || record.owner !== owner)
      throw new HttpError(
        404,
        "not_found",
        "That processing job was not found. The local AI server may have restarted.",
      );
    return { ...record.job };
  }
}
