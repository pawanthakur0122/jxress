import type { IncomingMessage } from "node:http";
import { HttpError } from "../lambda/lib/http";
import { requiresHostedAuth } from "./hosting";

export async function ownerOf(req: IncomingMessage): Promise<string> {
  const authorization = req.headers.authorization;
  if (authorization?.startsWith("Bearer ")) {
    const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
    const key =
      process.env.SUPABASE_PUBLISHABLE_KEY ??
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key)
      throw new HttpError(
        503,
        "auth_not_configured",
        "Configure the Supabase URL and publishable key in the root .env for authenticated AI requests.",
      );
    let response: Response;
    try {
      response = await fetch(new URL("/auth/v1/user", url), {
        headers: { apikey: key, Authorization: authorization },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new HttpError(
        503,
        "auth_unavailable",
        "Could not verify your Supabase session. Please retry.",
      );
    }
    if (!response.ok)
      throw new HttpError(
        401,
        "unauthorized",
        "Sign in again before using AI features.",
      );
    const user = (await response.json()) as { id?: string };
    if (!user.id)
      throw new HttpError(
        401,
        "unauthorized",
        "Sign in again before using AI features.",
      );
    return "supabase:" + user.id;
  }
  if (requiresHostedAuth())
    throw new HttpError(
      401,
      "unauthorized",
      "Sign in to your Supabase account before using hosted AI features.",
    );
  // Device workspaces are single-browser local storage, not hosted accounts.
  const device = req.headers["x-recall-workspace"];
  if (typeof device === "string" && /^personal-[a-f0-9-]{36}$/.test(device))
    return "device:" + device;
  throw new HttpError(
    401,
    "unauthorized",
    "Open a personal workspace or sign in before using AI features.",
  );
}
