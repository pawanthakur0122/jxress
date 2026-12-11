// One place that talks to Gemini. Every call asks for structured JSON, validates and
// repairs the result in code, and retries transient failures with bounded backoff.
// Permanent access/model errors and quota errors are reported without an immediate retry.

import {
  GoogleGenAI,
  type GenerateContentParameters,
  type Schema,
} from "@google/genai";
import { HttpError, describeError } from "../http";

export { Type } from "@google/genai";
export type { Schema } from "@google/genai";

/** Thrown by a validator when the model's JSON cannot be repaired into a valid result. */
export class InvalidOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidOutputError";
  }
}

export interface GenerateJsonOptions<T> {
  /** Short name used in logs, e.g. "extractConcepts". */
  name: string;
  system: string;
  prompt: string;
  /** Multimodal request contents (for example inline audio). Replaces prompt when given. */
  contents?: GenerateContentParameters["contents"];
  schema: Schema;
  /** Validates and repairs the parsed JSON. Throw InvalidOutputError to trigger the retry. */
  validate: (raw: unknown) => T;
  /** Total time allowed across all attempts and retry delays. Default 20 s. */
  budgetMs?: number;
  /** Cap for a single attempt. Defaults to whatever is left of the budget. */
  attemptTimeoutMs?: number;
  temperature?: number;
  maxOutputTokens?: number;
  /** Overrides GEMINI_MODEL for this call (for example a faster speech-to-text model). */
  model?: string;
}

const DEFAULT_BUDGET_MS = 20_000;
/** Do not start a second attempt with less than this much time left. */
const MIN_ATTEMPT_MS = 4_000;

let client: GoogleGenAI | null = null;
/** Numeric thinking-budget compatibility is used only for Gemini 2.5 models. */
let sendThinkingConfig = true;

export function modelName(): string {
  return process.env.GEMINI_MODEL ?? "gemini-flash-latest";
}

function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

function isThinkingConfigRejection(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  const message = err instanceof Error ? err.message : "";
  return status === 400 && /thinking/i.test(message);
}

async function callOnce<T>(
  opts: GenerateJsonOptions<T>,
  timeoutMs: number,
): Promise<T> {
  const model = opts.model || modelName();
  // The numeric budget belongs to Gemini 2.5. Newer models can reject it with
  // a generic INVALID_ARGUMENT response, without mentioning thinking at all.
  const withThinkingConfig = sendThinkingConfig && /^gemini-2\.5-/.test(model);
  const request = (withThinkingConfig: boolean) =>
    getClient().models.generateContent({
      model,
      contents: opts.contents ?? opts.prompt,
      config: {
        systemInstruction: opts.system,
        responseMimeType: "application/json",
        responseSchema: opts.schema,
        temperature: opts.temperature ?? 0.4,
        maxOutputTokens: opts.maxOutputTokens ?? 8192,
        ...(withThinkingConfig
          ? { thinkingConfig: { thinkingBudget: 0 } }
          : {}),
        abortSignal: AbortSignal.timeout(timeoutMs),
        // The SDK would otherwise retry up to 5 times on its own and blow the time budget.
        httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } },
      },
    });

  let response;
  try {
    response = await request(withThinkingConfig);
  } catch (err) {
    if (!withThinkingConfig || !isThinkingConfigRejection(err)) throw err;
    sendThinkingConfig = false;
    response = await request(false);
  }

  const text = response.text;
  if (!text || text.trim().length === 0) {
    throw new InvalidOutputError("empty response");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(text));
  } catch {
    throw new InvalidOutputError("response is not valid JSON");
  }
  return opts.validate(parsed);
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1] : trimmed;
}

function upstreamStatus(error: unknown): number | undefined {
  const value = error as { status?: unknown; statusCode?: unknown } | null;
  const status = Number(value?.status ?? value?.statusCode);
  return Number.isFinite(status) ? status : undefined;
}

/** Map provider failures to safe, actionable messages without echoing upstream data. */
export function geminiFailure(error: unknown): HttpError {
  const status = upstreamStatus(error);
  if (status === 401 || status === 403)
    return new HttpError(
      502,
      "gemini_access_denied",
      "Gemini rejected the API key or project permissions. Check the server's Gemini key and project access.",
    );
  if (status === 404)
    return new HttpError(
      502,
      "gemini_model_unavailable",
      "The configured Gemini model is unavailable for this project. Update GEMINI_MODEL in the root .env and restart the AI server.",
    );
  if (status === 429)
    return new HttpError(
      429,
      "gemini_quota_exhausted",
      "Gemini quota or rate limit reached. Wait before retrying and check your project's limits in Google AI Studio.",
    );
  if (status === 400)
    return new HttpError(
      502,
      "gemini_request_rejected",
      "Gemini rejected the request settings. Check that the configured model supports this request.",
    );
  if (status === 503)
    return new HttpError(
      503,
      "gemini_unavailable",
      "Gemini is temporarily unavailable. Please try again shortly.",
    );
  if (error instanceof InvalidOutputError)
    return new HttpError(
      502,
      "gemini_invalid_output",
      "The AI service returned an unusable answer. Please try again.",
    );
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (
    status === 408 ||
    status === 504 ||
    ["AbortError", "TimeoutError"].includes(name) ||
    /timed?\s*out|deadline exceeded/i.test(message)
  )
    return new HttpError(
      504,
      "gemini_timeout",
      "The AI service did not respond in time. Please try again.",
    );
  return new HttpError(
    502,
    "gemini_failed",
    "The Gemini request failed. Check the local AI server logs and try again.",
  );
}

/**
 * Retries transient failures up to twice with exponential backoff and jitter.
 * Invalid output gets one repair retry; all work shares the existing time budget.
 * Errors distinguish access, model, quota, invalid output and actual timeouts.
 * Client-facing messages never contain upstream payloads.
 */
export async function generateJson<T>(
  opts: GenerateJsonOptions<T>,
): Promise<T> {
  const deadline = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < MIN_ATTEMPT_MS && attempt > 1) break;
    const startedAt = Date.now();
    try {
      const timeoutMs = Math.min(
        Math.max(remaining, 1_000),
        opts.attemptTimeoutMs ?? Number.MAX_SAFE_INTEGER,
      );
      const result = await callOnce(opts, timeoutMs);
      console.log(
        `[gemini] ${opts.name} ok attempt=${attempt} ms=${Date.now() - startedAt}`,
      );
      return result;
    } catch (err) {
      lastError = err;
      console.warn(
        `[gemini] ${opts.name} failed attempt=${attempt} ms=${Date.now() - startedAt}: ${describeError(err)}`,
      );
      // Repeating the same key, unavailable model, quota or invalid request cannot
      // repair these errors. Thinking-setting compatibility is handled in callOnce.
      if ([400, 401, 403, 404, 429].includes(upstreamStatus(err) ?? 0))
        throw geminiFailure(err);
      if (attempt === 3 || (err instanceof InvalidOutputError && attempt >= 2))
        break;
      const delay =
        err instanceof InvalidOutputError
          ? 0
          : 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
      // Never extend the course's processing budget just to make another attempt.
      if (deadline - Date.now() - delay < MIN_ATTEMPT_MS) break;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw geminiFailure(lastError);
}

// ---------- small validation helpers shared by the prompt modules ----------

export function asObject(
  value: unknown,
  what: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InvalidOutputError(`${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

export function asArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value))
    throw new InvalidOutputError(`${what} is not an array`);
  return value;
}

/** Trimmed string, or "" when the value is not a string. */
export function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function clip(text: string, maxChars: number): string {
  return text.length <= maxChars
    ? text
    : `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

/** Fisher-Yates shuffle, returns a new array. `random` is injectable for tests. */
export function shuffle<T>(
  items: readonly T[],
  random: () => number = Math.random,
): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
