import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Development server only. Vite serves React with hot reloading and forwards
// the paths the Go server owns. TICKETMAPSTER_API is an http:// URL, or
// unix:/path for a Go server listening on SERVE_SOCKET. Task sets these.
const api = process.env.TICKETMAPSTER_API || "http://127.0.0.1:8787";
const socket = api.startsWith("unix:") ? api.slice(5) : "";
// Local mode only accepts Host 127.0.0.1:8787, so rewrite Host for TCP targets.
const route = socket ? { target: { socketPath: socket } } : { target: api, changeOrigin: true };
const proxy = Object.fromEntries(["/api", "/auth", "/healthz"].map((path) => [path, route]));
// Behind Tailscale Serve the browser reaches the HMR socket on Serve's port.
const clientPort = Number(process.env.VITE_HMR_CLIENT_PORT) || undefined;

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.VITE_PORT) || 5187,
    strictPort: true,
    allowedHosts: [".ts.net"],
    hmr: clientPort ? { clientPort } : undefined,
    proxy,
  },
});
