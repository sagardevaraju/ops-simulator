/** Import boundaries from the design. See "Rules for every agent" in CLAUDE.md. */
module.exports = {
  forbidden: [
    {
      name: "core-imports-only-itself",
      severity: "error",
      from: { path: "^src/core(/|$)" },
      to: { pathNot: "^src/core(/|$)" },
    },
    {
      name: "methods-import-only-themselves-and-core",
      severity: "error",
      from: { path: "^src/methods(/|$)" },
      to: { pathNot: "^src/(methods|core)(/|$)" },
    },
    {
      name: "methods-take-only-types-from-core",
      severity: "error",
      from: { path: "^src/methods(/|$)" },
      to: { path: "^src/core(/|$)", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "server-does-not-reach-methods-or-board",
      severity: "error",
      from: { path: "^(src/server|api)(/|$)" },
      to: { path: "^src/(methods|board|ui)(/|$)", reachable: true },
    },
    {
      name: "browser-code-does-not-import-server",
      severity: "error",
      from: { path: "^src/", pathNot: "^src/server(/|$)" },
      to: { path: "^src/server(/|$)" },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.web.json" },
    doNotFollow: { path: "node_modules" },
  },
};
