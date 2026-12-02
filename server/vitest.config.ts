import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["src/test/**/*.test.ts"],
    setupFiles: ["src/test/setup.ts"],
    testTimeout: 20000,
    // Test files share one real MongoDB test database with a global afterEach
    // that clears all collections — running files in parallel lets one file's
    // cleanup race another file's in-flight requests. Keep it sequential.
    fileParallelism: false,
  },
});
