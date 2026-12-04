// Outside links the owner has approved, by page (path relative to the site root).
// Every other link to another website is stripped on deploy and fails verify-site.
export const APPROVED_LINKS = {
  "accommodation/stays/rwts-rooms-and-resto/index.html": ["newdawnorganicskinandhaircare.co.uk"]
};

export function isApprovedLink(rel, href) {
  let host;
  try { host = new URL(href.startsWith("//") ? "https:" + href : href).hostname.replace(/^www\./, ""); } catch { return false; }
  return (APPROVED_LINKS[rel.replace(/\\/g, "/")] || []).some((d) => host === d || host.endsWith("." + d));
}
