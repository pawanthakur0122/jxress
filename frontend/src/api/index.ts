import { auth } from "../auth";
import { USE_FIXTURES, USE_WORKSPACE } from "../config";
import { createLocalApi } from "../local/api";
import { createFixtureApi } from "./fixtureApi";
import { createHttpApi } from "./httpApi";
import type { Api } from "./types";

export { USE_FIXTURES } from "../config";

/** Set by the app shell so a 401 from the real API drops the session and returns to /login. */
let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

export const api: Api = USE_WORKSPACE
  ? createLocalApi()
  : USE_FIXTURES
    ? createFixtureApi()
    : createHttpApi({
        baseUrl: import.meta.env.VITE_API_BASE_URL ?? "",
        getIdToken: () => auth.getIdToken(),
        onUnauthorized: () => unauthorizedHandler?.(),
      });

export { ApiRequestError, uploadFile, contentTypeOf } from "./types";
export type { Api } from "./types";
