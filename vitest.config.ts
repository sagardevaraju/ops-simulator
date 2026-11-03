import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The root is this folder, so a run from a worktree never picks up another checkout's tests.
    root: fileURLToPath(new URL(".", import.meta.url)),
    include: ["tests/core/**/*.test.ts", "tests/methods/**/*.test.ts", "tests/oracle/**/*.test.ts", "tests/experiments/**/*.test.ts", "tests/ui/**/*.test.ts"],
    passWithNoTests: true,
    // Several runner tests simulate 50,000 rounds or more. On a busy machine they pass in about 8
    // seconds against the default limit of 5, so the limit is raised and no test is changed.
    testTimeout: 120_000,
    coverage: { provider: "v8", include: ["src/core/**", "src/methods/**"], thresholds: { branches: 90 } },
  },
});
