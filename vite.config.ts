import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths, so the built site also opens from any folder or static host.
  base: "./",
  build: { outDir: "dist", target: "es2022" },
  // The batch runner and the checks run in module workers, so they may share code with the page.
  worker: { format: "es" },
  preview: { port: 4173, strictPort: true },
});
