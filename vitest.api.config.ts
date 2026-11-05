import { defineConfig } from "vitest/config";

export default defineConfig({
  // Runs through the local harness in tests/helpers/api_harness.ts, with no server, account or network.
  // One worker at a time keeps throwaway database files and their scripts from crowding each other.
  test: { include: ["tests/api/**/*.test.ts"], passWithNoTests: false, fileParallelism: false },
});
