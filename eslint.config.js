import js from "@eslint/js";
import tseslint from "typescript-eslint";

const banned = [
  { object: "Math", property: "random", message: "The engine owns all random values." },
  { object: "Math", property: "log", message: "May differ by browser, so results could not replay." },
  { object: "Math", property: "pow", message: "May differ by browser, so results could not replay." },
];

export default tseslint.config(
  { ignores: [".dependency-cruiser.cjs", "dist/", "coverage/", "prototype/", "references/", "probe/", ".vercel/", "playwright-report/", "test-results/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/core/**/*.ts", "src/methods/**/*.ts"],
    rules: {
      "no-restricted-properties": ["error", ...banned],
      "no-restricted-globals": ["error", "Date", "window", "document", "fetch"],
    },
  },
);
