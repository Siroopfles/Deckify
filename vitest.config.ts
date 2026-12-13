import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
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
