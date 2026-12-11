import { auth } from "../auth";
import { USE_SUPABASE } from "../config";
import { workspaceId } from "./identity";
import { mutate, readWorkspace } from "./store";
import { applyImportedGraph } from "./courseGraph";
import { contentTypeOf } from "../api/types";
import { aiUrl } from "../lib/urls";
import type { Source, Workspace } from "./types";
import type {
  CourseIngestionJob,
  CourseIngestionInput,
} from "../../../shared/courseIngestion";

async function request<T>(
  path: string,
  signal: AbortSignal,
  body?: unknown,
): Promise<T> {
  const token = await auth.getIdToken();
  if (USE_SUPABASE && !token)
    throw new Error("Sign in again before uploading a course.");
  let response: Response;
  try {
    response = await fetch(aiUrl(`/api/v1/course-ingestions${path}`), {
      method: body ? "POST" : "GET",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(token
          ? { Authorization: `Bearer ${token}` }
          : { "X-ReCall-Workspace": workspaceId() }),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Error(
      "The local processing server is unavailable. Start npm run dev:ai and retry.",
    );
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      "The local processing server is unavailable. Start npm run dev:ai and retry.",
    );
  }
  if (!response.ok)
    throw new Error(
      data.message ??
        "The local processing server could not process this request.",
    );
  return data as T;
}

export async function checkCourseImport(signal: AbortSignal) {
  const config = await request<{
    ready: boolean;
    message: string;
    textProvider?: "browser" | "textract";
  }>("/config", signal);
  if (!config.ready) throw new Error(config.message);
  return config;
}

export async function uploadCourseFiles(
  files: File[],
  signal: AbortSignal,
  progress: (message: string) => void,
): Promise<Omit<Source, "id" | "createdAt">[]> {
  const sources: Omit<Source, "id" | "createdAt">[] = [];
  for (const [index, file] of files.entries()) {
    progress(`Uploading ${index + 1} of ${files.length} to S3`);
    const type = contentTypeOf(file);
    const { uploadUrl, s3Key } = await request<{
      uploadUrl: string;
      s3Key: string;
    }>("/uploads", signal, { name: file.name, size: file.size, type });
    const response = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": type },
      body: file,
      signal,
    });
    if (!response.ok)
      throw new Error(`Could not upload ${file.name}. Please retry.`);
    sources.push({ name: file.name, type, text: "", s3Key });
  }
  return sources;
}

export async function startCourseImport(
  name: string,
  semester: string,
  sources: Omit<Source, "id" | "createdAt">[],
  signal: AbortSignal,
) {
  const owner = workspaceId();
  const courseId = crypto.randomUUID();
  const workspace = await readWorkspace(owner);
  const input = courseInput(workspace, courseId, name, sources);
  const job = await request<CourseIngestionJob>("", signal, input);
  // Register the original sources and processing state atomically, before polling.
  await mutate((ws) => {
    const at = new Date().toISOString();
    const saved = sources.map((s) => ({
      ...s,
      id: crypto.randomUUID(),
      createdAt: at,
    }));
    ws.sources.push(...saved);
    ws.courses.push({
      id: courseId,
      name,
      semester: semester || null,
      status: "processing",
      error: null,
      createdAt: at,
      conceptCount: 0,
      industrySkills: [],
      skillsSummary: "",
    });
    ws.courseImports ??= {};
    ws.courseImports[courseId] = {
      sourceIds: saved.map((s) => s.id),
      jobId: job.id,
    };
  }, owner);
  return { courseId, jobId: job.id };
}

function courseInput(
  workspace: Workspace,
  courseId: string,
  name: string,
  sources: Omit<Source, "id" | "createdAt">[],
): CourseIngestionInput {
  return {
    courseId,
    name,
    sources: sources.map((s) => ({
      name: s.name,
      text: s.text,
      type: s.type,
      s3Key: s.s3Key,
    })),
    otherCourses: workspace.courses
      .filter((c) => c.status === "ready" && c.id !== courseId)
      .map((c) => ({
        id: c.id,
        name: c.name,
        concepts: workspace.concepts
          .filter((n) => n.courseId === c.id)
          .slice(0, 60)
          .map((n) => ({ id: n.id, label: n.label, summary: n.description })),
      })),
  };
}

/**
 * A failed import leaves nothing behind: its empty course, the files saved for it
 * and its import record are removed. A course that somehow has concepts is kept.
 */
function discardImport(ws: Workspace, courseId: string) {
  if (ws.concepts.some((c) => c.courseId === courseId)) return;
  const sourceIds = new Set(ws.courseImports?.[courseId]?.sourceIds ?? []);
  ws.sources = ws.sources.filter((s) => !sourceIds.has(s.id));
  ws.courses = ws.courses.filter((c) => c.id !== courseId);
  if (ws.courseImports) delete ws.courseImports[courseId];
}

/** Clears failed uploads left by earlier versions, which kept them as empty "failed" courses. */
export async function removeFailedImports() {
  await mutate((ws) => {
    for (const course of ws.courses.filter((c) => c.status === "failed"))
      discardImport(ws, course.id);
  });
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 2000);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function finishCourseImport(
  courseId: string,
  jobId: string,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const owner = workspaceId();
  let misses = 0;
  for (;;) {
    signal.throwIfAborted();
    let job: CourseIngestionJob;
    try {
      job = await request<CourseIngestionJob>("/" + jobId, signal);
      misses = 0;
    } catch (e) {
      if (signal.aborted || ++misses >= 5) throw e;
      progress("Connection interrupted. Checking the running import again…");
      await pause(signal);
      continue;
    }
    progress(job.stage);
    if (job.status === "failed") {
      await mutate((ws) => discardImport(ws, courseId), owner);
      throw new Error(job.error ?? "Course processing failed. Try again.");
    }
    if (job.status === "ready") {
      if (!job.result)
        throw new Error("The course processor returned no graph.");
      await mutate(
        (ws) => applyImportedGraph(ws, courseId, job.result!),
        owner,
      );
      return;
    }
    await pause(signal);
  }
}
