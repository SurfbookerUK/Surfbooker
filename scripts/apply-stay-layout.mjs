// Gives every accommodation stay page the same layout as the hand-built Rwts page:
//   hero:  title row, address underneath, back link, check-in / check-out / Check availability
//   then:  a heading, a paragraph on the place, then the stay's own photos (if it has any)
// Runs after run-accommodation (see netlify-build.mjs and build-all.bat). Safe to run twice.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set(["rwts-rooms-and-resto"]); // hand-built page that defines the layout
const MARKER = "stay-layout-hero";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (v) => String(v ?? "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return fallback; } };
const sentence = (t) => { const s = String(t || "").trim(); return !s ? "" : /[.!?]$/.test(s) ? s : `${s}.`; };

function fact(html, label) {
  const m = html.match(new RegExp(`<dt>${label}</dt><dd>([^<]*)</dd>`));
  return m ? unesc(m[1]).trim() : "";
}

function imageAlts(rootDir) {
  // Alt text for property photos, taken from the build script where each photo is described.
  const alts = new Map();
  const src = readFileSync(join(rootDir, "scripts/build-accommodation.mjs"), "utf8");
  for (const m of src.matchAll(/(?:src|file):\s*"(\/images\/accommodation\/properties\/[^"]+)",\s*alt:\s*"([^"]+)"/g)) alts.set(m[1], m[2]);
  return alts;
}

export function applyStayLayout(rootDir = process.cwd()) {
  const staysDir = join(rootDir, "accommodation/stays");
  const addresses = readJson(join(rootDir, "data/stay-addresses.json"), {});
  const bundle = readJson(join(rootDir, "data/stay-research-bundle.json"), {});
  const alts = imageAlts(rootDir);
  let changed = 0;

  for (const slug of readdirSync(staysDir)) {
    const file = join(staysDir, slug, "index.html");
    if (SKIP.has(slug) || !existsSync(file)) continue;
    let html = readFileSync(file, "utf8");
    if (html.includes(MARKER) || !html.includes('class="accommodation-hero-content"')) continue;

    const research = readJson(join(rootDir, "data/stay-research", `${slug}.json`), null) || bundle[slug] || {};
    const heroStart = html.indexOf('<section class="accommodation-hero');
    const heroEnd = html.indexOf("</section>", heroStart);
    let hero = html.slice(heroStart, heroEnd);
    const contentStart = hero.indexOf('<div class="accommodation-hero-content">');
    const heroContent = hero.slice(contentStart);

    const name = unesc((heroContent.match(/<h1>([^<]*)<\/h1>/) || [])[1] || "");
    if (!name) continue;
    const heroIntro = unesc((heroContent.match(/<\/h1>\s*<p>([^<]*)<\/p>/) || [])[1] || "");
    const oldAddress = unesc((heroContent.match(/property-hero-address[^"]*">([^<]*)<\/p>/) || [])[1] || "");
    const address = addresses[slug] || oldAddress;

    // Back link: reuse the page's own, wherever it is now.
    const backMatch = html.match(/<div class="property-back-row[^"]*"><a href="([^"]*)">([^<]*)<\/a><\/div>/);
    const back = backMatch ? `<div class="property-back-row stay-hero-back"><a href="${backMatch[1]}">${backMatch[2]}</a></div>` : "";
    if (backMatch) html = html.replace(backMatch[0], "");

    const newContent = `<div class="accommodation-hero-content">
        <div class="property-hero-title-row"><h1>${esc(name)}</h1></div>
        ${address ? `<p class="section-label property-hero-address property-hero-address-below">${esc(address)}</p>` : ""}
      </div>
      <div class="stay-hero-nav">
        ${back}
        <div class="stay-hero-avail">
          <label class="stay-hero-field"><span>Check-in</span><input type="date" class="stay-hero-date" id="stay-hero-checkin" aria-label="Check-in date"></label>
          <label class="stay-hero-field"><span>Check-out</span><input type="date" class="stay-hero-date" id="stay-hero-checkout" aria-label="Check-out date"></label>
          <a class="stay-hero-avail-btn" id="stay-hero-go" href="#enquiry">Check availability</a>
        </div>
      </div>
    `;
    hero = hero.slice(0, contentStart).replace('<section class="accommodation-hero', `<section class="accommodation-hero ${MARKER}`) + newContent;
    html = html.slice(0, heroStart) + hero + html.slice(heroEnd);

    // Intro: heading, paragraph on the place, then the stay's own photos.
    const pageContentTag = '<div class="property-page-content">';
    const at = html.indexOf(pageContentTag);
    const afterTag = html.slice(at + pageContentTag.length).trimStart();
    const hasIntro = /^<section class="accommodation-section">\s*<p class="section-label">Introduction<\/p>/.test(afterTag);
    if (at !== -1 && !hasIntro) {
      const stayType = fact(html, "Type of stay") || research.stayType || "";
      const town = (fact(html, "Location") || "").split(",")[0].trim();
      const typeClean = stayType.replace(/\s*\([^)]*\)/g, "").trim();
      let heading = typeClean || `Staying at ${name}`;
      if (typeClean && town && !typeClean.toLowerCase().includes(town.toLowerCase().split(" ")[0])) heading = `${typeClean} in ${town}`;
      heading = heading.charAt(0).toUpperCase() + heading.slice(1);

      const paragraph = heroIntro || [research.overview, research.beachAccess, research.surfTripFit]
        .map(sentence).filter(Boolean).filter((s, i, a) => a.indexOf(s) === i).join(" ");

      // Photos: move the first two out of the page's "Property gallery" (dropping the section if
      // that empties it); otherwise use the stay's own photos that the page doesn't show yet.
      let photoTags = [];
      const gallery = html.match(/<section class="accommodation-section"><p class="section-label">Property gallery<\/p><h2>[^<]*<\/h2><div class="property-gallery">((?:<img [^>]*>)+)<\/div><\/section>/);
      if (gallery) {
        const imgs = gallery[1].match(/<img [^>]*>/g);
        photoTags = imgs.slice(0, 2);
        const rest = imgs.slice(2);
        html = html.replace(gallery[0], rest.length ? gallery[0].replace(gallery[1], rest.join("")) : "");
      }
      const photoDir = join(rootDir, "images/accommodation/properties", slug);
      const heroSrc = (hero.match(/<img src="([^"]*)"/) || [])[1] || "";
      const photos = photoTags.length ? [] : existsSync(photoDir)
        ? readdirSync(photoDir).filter((f) => /\.(webp|jpe?g|png)$/i.test(f)).sort()
            .map((f) => `/images/accommodation/properties/${slug}/${f}`)
            .filter((src) => alts.has(src) && src !== heroSrc && !html.includes(`src="${src}"`) && !html.includes(`src="${encodeURI(src)}"`))
            .slice(0, 2)
        : [];

      if (!photoTags.length) photoTags = photos.map((src) => `<img src="${esc(src)}" alt="${esc(alts.get(src))}" loading="lazy">`);
      const intro = `<section class="accommodation-section stay-intro"><h2>${esc(sentence(heading))}</h2>${paragraph ? `<p>${esc(paragraph)}</p>` : ""}${photoTags.length ? `<div class="stay-intro-photos stay-intro-photos-${photoTags.length}">${photoTags.join("")}</div>` : ""}</section>`;
      html = html.slice(0, at + pageContentTag.length) + intro + html.slice(at + pageContentTag.length);
    }

    // Enquiry form: add the dates the hero fills in, if the form has none.
    if (!/name="checkIn"/.test(html)) {
      html = html.replace(/(\s*<label class="form-wide"><span>Your enquiry<\/span>)/, `
      <label><span>Check-in <small>(optional)</small></span><input type="date" name="checkIn"></label>
      <label><span>Check-out <small>(optional)</small></span><input type="date" name="checkOut"></label>$1`);
    }

    // Hero dates fill the form and jump to it.
    html = html.replace("</body>", `<script>
(() => {
  const ci = document.getElementById("stay-hero-checkin");
  const co = document.getElementById("stay-hero-checkout");
  const go = document.getElementById("stay-hero-go");
  const form = document.querySelector(".property-enquiry-form");
  if (!ci || !co || !go || !form) return;
  const today = new Date().toISOString().slice(0, 10);
  ci.min = today; co.min = today;
  ci.addEventListener("change", () => { co.min = ci.value || today; if (co.value && co.value < ci.value) co.value = ""; });
  go.addEventListener("click", () => {
    if (form.elements.checkIn) form.elements.checkIn.value = ci.value;
    if (form.elements.checkOut) form.elements.checkOut.value = co.value;
  });
})();
</script>
</body>`);

    writeFileSync(file, html, "utf8");
    changed += 1;
  }
  return changed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`Stay layout applied to ${applyStayLayout(process.cwd())} stay pages.`);
}
