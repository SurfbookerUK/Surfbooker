// Exports the built site (run the netlify-build steps first) as a static preview for
// GitHub Pages at https://surfbooker.github.io/surfbooker-draft/.
//   node scripts/export-draft.mjs /path/to/surfbooker-draft
// - root links ("/x") are rewritten to "/surfbooker-draft/x"
// - only pages and the assets they reference are copied
// - Netlify 200 rewrites in _redirects are recreated as copies; 301s are not
// - every page is marked noindex so the preview is not indexed as a duplicate
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";

const root = process.cwd();
const out = process.argv[2];
const BASE = "/surfbooker-draft";
if (!out || !existsSync(join(out, ".git"))) {
  console.error("Usage: node scripts/export-draft.mjs <path to surfbooker-draft clone>");
  process.exit(1);
}

const SKIP_DIRS = new Set([".git", ".github", ".claude", "scripts", "data", "netlify", "node_modules", "morgan-oates-preview", "dist", "outputs", "__pycache__"]);
const TEXT = new Set([".html", ".css", ".js"]);

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(root, full);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(rel.split("/")[0])) walk(full, files);
    } else files.push(rel);
  }
  return files;
}

const rewrite = (text, ext) => {
  // Quoted root paths in attributes, inline JS and JS files: "/x" -> "/surfbooker-draft/x"
  text = text.replace(/(["'`])\/(?=[A-Za-z0-9_%])/g, `$1${BASE}/`);
  text = text.replace(/\b(href|src|action)="\/"/g, `$1="${BASE}/"`); // bare "/" (home link)
  // CSS url(/x)
  text = text.replace(/url\(\s*\/(?!\/)/g, `url(${BASE}/`);
  if (ext === ".html") {
    // Later entries in srcset lists: ", /x 2x"
    text = text.replace(/(srcset="[^"]*)/g, (m) => m.replace(/,\s*\/(?!\/)/g, `, ${BASE}/`));
    // Preview must not be indexed.
    text = text.replace(/<meta name="robots"[^>]*>/g, "");
    text = text.replace(/<head>/, `<head>\n  <meta name="robots" content="noindex,nofollow">`);
  }
  return text;
};

const all = walk(root);
const textFiles = all.filter((f) => TEXT.has(extname(f).toLowerCase()));
const pages = all.filter((f) => extname(f).toLowerCase() === ".html");

// Clear the old preview (keep .git and README).
for (const name of readdirSync(out)) if (![".git", "README.md"].includes(name)) rmSync(join(out, name), { recursive: true, force: true });

const write = (rel, data) => { const p = join(out, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };

// Text files: rewrite and collect referenced paths.
const refs = new Set();
for (const rel of textFiles) {
  const ext = extname(rel).toLowerCase();
  const text = rewrite(readFileSync(join(root, rel), "utf8"), ext);
  write(rel, text);
  for (const m of text.matchAll(new RegExp(`${BASE}/([^"'\`)\\s?#,]+)`, "g"))) {
    try { refs.add(decodeURIComponent(m[1])); } catch { refs.add(m[1]); }
  }
}

// Assets referenced by the pages, CSS and JS.
let assets = 0;
for (const ref of refs) {
  const src = join(root, ref);
  if (!existsSync(src) || statSync(src).isDirectory()) continue;
  if (ref.startsWith("scripts/") && extname(ref) === ".js") { write(ref, rewrite(readFileSync(src, "utf8"), ".js")); continue; } // browser scripts pages load
  if (TEXT.has(extname(ref).toLowerCase()) || SKIP_DIRS.has(ref.split("/")[0])) continue;
  cpSync(src, join(out, ref));
  assets += 1;
}
for (const f of ["favicon.ico", "favicon-48x48.png", "favicon-96x96.png", "apple-touch-icon.png"]) if (existsSync(join(root, f))) cpSync(join(root, f), join(out, f));

// Netlify 200 rewrites (e.g. /guides/surfing-croyde-bay/* -> /guides/Croyde/:splat 200) become copies.
let rewrites = 0;
for (const line of readFileSync(join(root, "_redirects"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^(\/\S+?)\/\*\s+(\/\S+?)\/:splat\s+200\b/);
  if (m && existsSync(join(out, m[2]))) { cpSync(join(out, m[2]), join(out, m[1]), { recursive: true }); rewrites += 1; }
}

writeFileSync(join(out, ".nojekyll"), "");
writeFileSync(join(out, "robots.txt"), "User-agent: *\nDisallow: /\n");
console.log(`Draft exported: ${pages.length} pages, ${textFiles.length} text files, ${assets} assets, ${rewrites} rewrites.`);
