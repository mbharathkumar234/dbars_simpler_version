import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), {
    name: "offline-search",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(path =>
        /^assets\/.*\.(css|js)$/.test(path) && !/Dashboard|VotePage|SharedTripView/.test(path)
      );
      const source = readFileSync("src/sw.js", "utf8").replace("__PUBLIC_FILES__", JSON.stringify(files));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  }],
  optimizeDeps: {
    entries: ["src/main.tsx"],
  },
  server: {
    port: 5173,
    watch: {
      ignored: ["**/dist/**"]
    }
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      output: {
        manualChunks: { timetable: ["./src/services/paths.json"] }
      }
    },
    chunkSizeWarningLimit: 2000
  }
});
