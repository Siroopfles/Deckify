import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@decky/manifest": fileURLToPath(new URL("./src/test/deckyManifestMock.ts", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // Cap worker fan-out to prevent CPU/RAM spikes and desktop freezes on Windows hosts.
    maxWorkers: 1,
    fileParallelism: false,
    coverage: {
      provider: "v8",
      perFile: true,
      include: [
        "src/app/**/*.{ts,tsx}",
        "src/contracts/**/*.{ts,tsx}",
        "src/core/**/*.{ts,tsx}",
        "src/features/**/*.{ts,tsx}",
        "src/i18n/**/*.{ts,tsx}",
        "src/shared/**/*.{ts,tsx}",
        "src/index.tsx",
        "src/utils.ts",
      ],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/**/*.d.ts",
      ],
      thresholds: {
        lines: 100,
        functions: 100,
        statements: 100,
        branches: 100,
        "src/contracts/**/*.{ts,tsx}": {
          lines: 100,
          functions: 100,
          statements: 100,
          branches: 100,
        },
      },
    },
  },
});
