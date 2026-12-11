import { lazyCognito } from "./lazyCognito";
import { createMockAuth } from "./mockAuth";
import type { AuthClient } from "./types";
import { createDeviceAuth } from "../local/auth";
import { USE_LOCAL, USE_MOCK_AUTH, USE_SUPABASE } from "../config";
import { createSupabaseAuth } from "../cloud/auth";

// VITE_MOCK_AUTH=true keeps the mock login while talking to a real API. Local dev only:
// backend/local-server.ts treats the mock token as user "dev-user". The deployed API
// rejects it, because API Gateway verifies the Cognito JWT.
export const auth: AuthClient = USE_SUPABASE
  ? createSupabaseAuth()
  : USE_LOCAL
    ? createDeviceAuth()
    : USE_MOCK_AUTH
      ? createMockAuth()
      : lazyCognito(
          import.meta.env.VITE_COGNITO_USER_POOL_ID ?? "",
          import.meta.env.VITE_COGNITO_CLIENT_ID ?? "",
        );

export { AuthError } from "./types";
export type { AuthClient, Session } from "./types";
