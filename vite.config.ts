import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev mirrors production: one origin, with /api routed to the local Convex backend
// (/api/auth to its HTTP actions port, everything else to its main port).
export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  server: {
    // The dev backend's origins are set to http://localhost:5173 (scripts/dev-backend.sh), so
    // fail loudly instead of moving to another port when 5173 is taken.
    port: 5173,
    strictPort: true,
    proxy: {
      "/api/auth": { target: "http://127.0.0.1:3211", changeOrigin: false },
      "/api/upload": { target: "http://127.0.0.1:3211", changeOrigin: false },
      "/api": { target: "http://127.0.0.1:3210", ws: true, changeOrigin: false },
    },
  },
  // Agent worktrees live in .claude/worktrees and hold full copies of the repo, tests included: do not count them.
  test: { environment: "node", exclude: ["**/node_modules/**", "**/dist/**", "**/.claude/**"] },
} as never);
