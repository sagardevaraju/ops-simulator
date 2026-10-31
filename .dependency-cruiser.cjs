/** Import boundaries from the design. See "Rules for every agent" in CLAUDE.md. */
module.exports = {
  forbidden: [
    {
      name: "core-imports-only-itself",
      severity: "error",
      from: { path: "^src/core" },
      to: { pathNot: "^src/core" },
    },
    {
      name: "methods-import-only-themselves-and-core",
      severity: "error",
      from: { path: "^src/methods" },
      to: { pathNot: "^src/(methods|core)" },
    },
    {
      name: "server-does-not-load-methods-or-board",
      severity: "error",
      from: { path: "^(src/server|api)" },
      to: { path: "^src/(methods|board|ui)" },
    },
  ],
  options: { tsConfig: { fileName: "tsconfig.web.json" }, doNotFollow: { path: "node_modules" } },
};
