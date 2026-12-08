// A "source" plugin answers search(query) with playable, LEGALLY free contents.
// Every result must carry a license, and its streamUrl must be on a host declared in the manifest.

function licenseName(url) {
  if (/publicdomain/i.test(url)) return "Domaine public";
  const m = /creativecommons\.org\/licenses\/([a-z-]+)\/([\d.]+)/i.exec(url);
  return m ? `CC ${m[1].toUpperCase()} ${m[2]}` : null;
}

const VIDEO_EXTENSIONS = [".mp4", ".webm", ".ogv", ".mkv"];

async function toResult(doc) {
  const license = licenseName(String(doc.licenseurl || ""));
  if (!license) return null; // no clear license => not offered
  const meta = await epikodi.fetchJson(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`);
  const files = (meta && meta.files) || [];
  for (const ext of VIDEO_EXTENSIONS) {
    const file = files.find((f) => String(f.name).toLowerCase().endsWith(ext));
    if (file) {
      return {
        id: doc.identifier,
        title: String(doc.title),
        year: Number(doc.year) || undefined,
        streamUrl: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(file.name)}`,
        license,
        credit: "Internet Archive",
      };
    }
  }
  return null;
}

epikodi.register({
  async search(query) {
    const q = String(query).replace(/["()\\]/g, " ").trim();
    if (!q) return [];
    const params = new URLSearchParams({
      q: `title:(${q}) AND mediatype:movies AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)`,
      rows: "8",
      output: "json",
    });
    for (const f of ["identifier", "title", "year", "licenseurl"]) params.append("fl[]", f);

    const answer = await epikodi.fetchJson(`https://archive.org/advancedsearch.php?${params}`);
    const docs = (answer.response && answer.response.docs) || [];
    const results = await Promise.all(docs.map((d) => toResult(d).catch(() => null)));
    return results.filter(Boolean);
  },
});
