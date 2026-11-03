import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/core/**/*.test.ts", "tests/methods/**/*.test.ts", "tests/oracle/**/*.test.ts", "tests/experiments/**/*.test.ts"],
    passWithNoTests: true,
    coverage: { provider: "v8", include: ["src/core/**", "src/methods/**"], thresholds: { branches: 90 } },
  },
});
