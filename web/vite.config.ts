import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

// llama-swap API key: read server-side only (dev proxy), never sent to the browser.
function llamaKey(): string {
  try {
    const raw = fs.readFileSync(path.join(os.homedir(), ".config", "llama-swap", "api_key.env"), "utf8");
    const m = raw.match(/^\s*(?:export\s+)?[A-Za-z_]*KEY[A-Za-z_]*\s*=\s*(.+?)\s*$/m);
    return (m ? m[1] : raw.trim()).replace(/^["']|["']$/g, "");
  } catch {
    return "";
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    host: true,
    port: 5173,
    proxy: {
      // Retrieval API (handoff embed_api.py)
      "/api": { target: "http://localhost:8010", changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, "") },
      // Perception API — U-05 deleted media_api from the backend; the old UI degrades
      // gracefully on the 404 (perception optional in the chat flow).
      "/media": { target: "http://localhost:8011", changeOrigin: true, rewrite: (p) => p.replace(/^\/media/, "") },
      // Local LLM (llama-swap, OpenAI-compatible); Authorization injected here.
      "/llm": {
        target: "http://localhost:8080/v1",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/llm/, ""),
        configure: (proxy) =>
          proxy.on("proxyReq", (pr) => {
            const k = llamaKey();
            if (k) pr.setHeader("authorization", `Bearer ${k}`);
          }),
      },
      // U-05+ backend service (thin-client endpoints; the UnderHood UI on branch
      // u07-underhood-ui talks only to this).
      "/diag": { target: "http://localhost:8011", changeOrigin: true },
    },
  },
});
