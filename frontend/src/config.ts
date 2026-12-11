// Device mode is the default. Legacy fixtures and cloud are explicit opt-ins.
export const APP_MODE = import.meta.env.VITE_APP_MODE ?? "local";
export const USE_LOCAL = APP_MODE === "local";
export const USE_FIXTURES = APP_MODE === "demo";
export const USE_MOCK_AUTH =
  USE_LOCAL || USE_FIXTURES || import.meta.env.VITE_MOCK_AUTH === "true";
