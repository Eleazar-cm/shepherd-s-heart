import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { componentTagger } from "lovable-tagger";

function collectFiles(dir: string, base = ""): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return collectFiles(path.join(dir, entry.name), rel);
    return [rel];
  });
}

/**
 * Writes dist/sw.js after the build with the exact list of built files, so the
 * service worker precaches the hashed app shell and updates when the build changes.
 */
function serviceWorkerPlugin(): Plugin {
  let outDir = path.resolve(__dirname, "dist");
  return {
    name: "cbc-service-worker",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = collectFiles(outDir)
        .filter((file) => file !== "sw.js")
        .sort();
      if (!files.includes("index.html")) return;

      const hash = crypto.createHash("sha256");
      for (const file of files) {
        hash.update(file);
        hash.update(fs.readFileSync(path.join(outDir, file)));
      }
      const version = hash.digest("hex").slice(0, 12);
      const precache = ["/", ...files.map((file) => `/${file}`)];

      const templatePath = path.resolve(__dirname, "scripts/service-worker.template.js");
      const source = fs
        .readFileSync(templatePath, "utf8")
        .replace("__PRECACHE_URLS__", JSON.stringify(precache, null, 2))
        .replace("__CACHE_VERSION__", version);
      fs.writeFileSync(path.join(outDir, "sw.js"), source);
      console.log(`[service-worker] wrote sw.js with ${precache.length} precached URLs (${version})`);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger(), serviceWorkerPlugin()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
