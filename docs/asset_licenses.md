# Asset Licences

What the site ships that someone else made, and the licence for each. Taken from `src/ui/fonts/` and the `dependencies` in `package.json`, at the versions in `package-lock.json`.

## Fonts

Both are bundled as WOFF2 files in `src/ui/fonts/`, loaded by `@font-face` rules in `src/ui/styles.css`, with their licence text beside them.

| Font | Files | Copyright | Licence | Licence file |
| --- | --- | --- | --- | --- |
| Archivo, variable | `archivo-variable.woff2` | 2020 The Archivo Project Authors, https://github.com/Omnibus-Type/Archivo | SIL Open Font License 1.1 | `src/ui/fonts/LICENSE-Archivo.txt` |
| Atkinson Hyperlegible Next, variable, roman and italic | `atkinson-hyperlegible-next-variable.woff2`, `atkinson-hyperlegible-next-variable-italic.woff2` | 2020 to 2024 The Atkinson Hyperlegible Next Project Authors, https://github.com/googlefonts/atkinson-hyperlegible-next | SIL Open Font License 1.1 | `src/ui/fonts/LICENSE-AtkinsonHyperlegibleNext.txt` |

The OFL lets the fonts be bundled with the site and served from it, as long as the licence travels with them and the fonts are not sold on their own.

The deck, `deck/hold_the_line.pptx`, uses Arial, so Google Slides and PowerPoint need no embedded font.

## Code bundled into the site or functions

| Package | Version | Licence | Where it runs |
| --- | --- | --- | --- |
| `three` | 0.187.0 | MIT | The 3D board in Play, Watch and the home page, `src/board/three/` |
| `uplot` | 1.6.32 | MIT | The charts, `src/ui/charts.ts` |
| `@libsql/client` | 0.18.0 | MIT | The server's database client, `src/server/db.ts`, and `scripts/apply_schema.ts`. It is not in the browser bundle |

Everything under `devDependencies` (Vite, Vitest, TypeScript, ESLint, Playwright and dependency cruiser) is used to build and test, and none of it ships in the site.

## Art

There is no third party art. Every 3D model, material and texture is drawn in code, in `src/board/three/kit.ts`, `models.ts` and `stage.ts`, including the canvas painted textures. The flat board, `src/ui/floor.svg`, is SVG written by hand in this repository, and the header icons are SVG paths in `src/entries/main.ts`. Neither names an outside source.

The screenshots in `docs/design_screens/` are captures of this site, and the PNG files in `deck/preview/` are renders of the deck, which reuses those screenshots.

## Course material

`references/` holds the course's slides, workbooks and textbook. It is ignored by git and is not ours to publish, so none of it ships in the site, the repository or the deck. The deck cites slide numbers and does not copy slide content.
