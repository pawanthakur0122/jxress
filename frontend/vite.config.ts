import { offlineShell } from "./scripts/offline-plugin.ts";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  base: loadEnv(mode, ".", "VITE_").VITE_BASE_PATH || "/",
  plugins: [react(), offlineShell()],
  // amazon-cognito-identity-js (via its buffer dependency) expects a Node-style `global`.
  define: { global: "globalThis" },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api/v1": "http://127.0.0.1:4050" },
  },
}));
