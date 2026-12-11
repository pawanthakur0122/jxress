import { offlineShell } from "./scripts/offline-plugin.ts";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), offlineShell()],
  // amazon-cognito-identity-js (via its buffer dependency) expects a Node-style `global`.
  define: { global: "globalThis" },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api/v1/intelligence": "http://127.0.0.1:4050" },
  },
});
