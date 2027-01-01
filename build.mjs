// Prepares the files that do not come from the database: styles, scripts, the search page,
// the "not found" page and the dashboard. Articles are added by netlify/functions/site.mts.
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, "dist");
const from = (file) => path.join(ROOT, file);
const to = (file) => path.join(OUT, file);

await rm(OUT, { recursive: true, force: true });
await mkdir(to("admin"), { recursive: true });
await mkdir(to("search"), { recursive: true });

for (const file of ["styles.css", "script.js", "search.js", "admin/index.html", "admin/admin.css"]) await cp(from(file), to(file));

// These two pages share the site's header and footer, so they use the same templates.
const { outputFiles } = await build({ entryPoints: [from("site/pages.ts")], bundle: true, format: "esm", platform: "node", write: false });
const pages = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
await writeFile(to("search/index.html"), pages.searchPage());
await writeFile(to("404.html"), pages.notFoundPage());

await build({ entryPoints: [from("admin/admin.ts")], outfile: to("admin/admin.js"), bundle: true, format: "esm", minify: true, target: "es2022" });
console.log("Built the static files into dist.");
