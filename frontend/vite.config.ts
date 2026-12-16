import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), {
    name: "offline-search",
    apply: "build",
    enforce: "post",
    transformIndexHtml(_, { bundle }) {
      // Start the public search downloads alongside React on a direct visit.
      // Leave login, dashboards and voting free of the timetable dependency.
      const page = Object.values(bundle ?? {}).find(chunk =>
        chunk.type === "chunk" && chunk.name === "PredictPage"
      );
      if (!page || page.type !== "chunk") return;
      const paths = [page.fileName, ...page.imports].map(file => "/" + file);
      return [{
        tag: "script",
        injectTo: "head",
        children: `if (location.pathname === "/predict") {
          for (const href of ${JSON.stringify(paths)}) {
            const link = document.createElement("link");
            link.rel = "modulepreload";
            link.href = href;
            document.head.appendChild(link);
          }
        }`,
      }];
    },
    generateBundle(_, bundle) {
      // Keep the old URL for existing clients. Render serves .json with a JSON MIME type.
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: readFileSync("public/manifest.json") });
      const files = Object.keys(bundle).filter(path =>
        /^assets\/.*\.(css|js)$/.test(path) && !/Dashboard|SharedTripView/.test(path)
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
