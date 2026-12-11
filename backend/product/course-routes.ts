import type { IncomingMessage, ServerResponse } from "node:http";
import {
  CourseIngestionJobs,
  ingestionConfiguration,
  ingestionSchema,
} from "./course-ingestion";
import { HttpError, describeError } from "../lambda/lib/http";
import { buildUploadKey, presignUpload } from "../lambda/lib/aws/s3";
import {
  ALLOWED_UPLOAD_TYPES,
  MAX_UPLOAD_BYTES,
} from "../lambda/lib/contracts";

import { ownerOf } from "./auth";

const jobs = new CourseIngestionJobs();

export async function handleCourseRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  headers: Record<string, string>,
): Promise<boolean> {
  const pathname = req.url?.split("?")[0] ?? "";
  if (!pathname.startsWith("/api/v1/course-ingestions")) return false;
  const reply = (status: number, body: unknown) => {
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  };
  try {
    if (
      pathname === "/api/v1/course-ingestions/config" &&
      req.method === "GET"
    ) {
      reply(200, ingestionConfiguration());
      return true;
    }
    const owner = await ownerOf(req);
    if (
      pathname === "/api/v1/course-ingestions/uploads" &&
      req.method === "POST"
    ) {
      const config = ingestionConfiguration();
      if (!config.ready || config.textProvider !== "textract")
        throw new HttpError(
          503,
          "aws_not_configured",
          "The Synapse S3/Textract reader is not enabled. Configure INGEST_TEXT_PROVIDER=textract and its AWS settings first.",
        );
      let body = "";
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 4096)
          throw new HttpError(
            413,
            "request_too_large",
            "Upload metadata is too large.",
          );
      }
      let value: { name?: string; type?: string; size?: number };
      try {
        value = JSON.parse(body);
      } catch {
        throw new HttpError(400, "invalid_json", "Invalid upload metadata.");
      }
      if (
        !value ||
        typeof value !== "object" ||
        typeof value.name !== "string" ||
        !value.name ||
        value.name.length > 256 ||
        typeof value.type !== "string" ||
        !ALLOWED_UPLOAD_TYPES.notes.includes(value.type) ||
        typeof value.size !== "number" ||
        value.size <= 0 ||
        value.size > MAX_UPLOAD_BYTES
      )
        throw new HttpError(
          400,
          "invalid_file",
          "Choose a PDF, PNG, JPG, TXT or MD file up to 10 MB.",
        );
      const s3Key = buildUploadKey(owner, "notes", value.name);
      reply(200, { s3Key, uploadUrl: await presignUpload(s3Key, value.type) });
      return true;
    }
    if (pathname === "/api/v1/course-ingestions" && req.method === "POST") {
      if (!req.headers["content-type"]?.startsWith("application/json"))
        throw new HttpError(415, "json_required", "Send JSON source text.");
      let bytes = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 8_000_000)
          throw new HttpError(
            413,
            "request_too_large",
            "The extracted notes are too large. Split them into smaller courses.",
          );
        chunks.push(chunk);
      }
      let raw: unknown;
      try {
        raw = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        throw new HttpError(
          400,
          "invalid_json",
          "The upload request was not valid JSON.",
        );
      }
      const parsed = ingestionSchema.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          "invalid_request",
          "Provide a course name and one to five readable source files.",
        );
      reply(202, jobs.start(owner, parsed.data));
      return true;
    }
    const id = /^\/api\/v1\/course-ingestions\/([a-f0-9-]{36})$/.exec(
      pathname,
    )?.[1];
    if (id && req.method === "GET") {
      reply(200, jobs.get(owner, id));
      return true;
    }
    reply(404, { error: "not_found" });
  } catch (error) {
    if (!(error instanceof HttpError))
      console.warn(`[course-route] ${describeError(error)}`);
    reply(error instanceof HttpError ? error.status : 500, {
      error: error instanceof HttpError ? error.code : "request_failed",
      message:
        error instanceof HttpError
          ? error.message
          : "Course processing could not be started. Please retry.",
    });
  }
  return true;
}
