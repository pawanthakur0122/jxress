import { createServer } from "vite";
process.env.VITE_APP_MODE = "local";
const server = await createServer({
  server: { host: "127.0.0.1", open: "/login" },
});
await server.listen();
server.printUrls();
