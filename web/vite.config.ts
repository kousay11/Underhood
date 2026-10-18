import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// U-05: the thin UI talks only to the backend service (port 8011) — the old
// /api (retrieval), /media (perception) and /llm (llama-swap) proxy entries are gone:
// the backend owns perception, retrieval-over-HTTP and the LLM client.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/diag": { target: "http://localhost:8011", changeOrigin: true },
    },
  },
});
