// Override any local backend settings so this command never needs API keys.
import { createServer } from "vite";

process.env.VITE_USE_FIXTURES = "true";
process.env.VITE_APP_MODE = "demo";
const server = await createServer({ server: { host: "127.0.0.1", open: "/login" } });
await server.listen();
server.printUrls();
