import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@decky/manifest": fileURLToPath(new URL("./src/test/deckyManifestMock.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // Cap worker fan-out to prevent CPU/RAM spikes and desktop freezes on Windows hosts.
    maxWorkers: 1,
    fileParallelism: false,
    coverage: {
      provider: "v8",
      include: ["src/core/**", "src/contracts/**"],
      thresholds: {
        lines: 95,
        functions: 95,
        statements: 95,
      },
    },
  },
});
