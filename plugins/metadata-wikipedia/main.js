// A "metadata" plugin answers getMetadata({ title, year, kind }) with what it knows, or null.

async function summary(title) {
  const page = encodeURIComponent(title.replace(/ /g, "_"));
  try {
    const s = await epikodi.fetchJson(`https://fr.wikipedia.org/api/rest_v1/page/summary/${page}`);
    return s && s.type === "standard" && s.extract ? s : null;
  } catch {
    return null;
  }
}

epikodi.register({
  async getMetadata({ title, year }) {
    // "Sintel (film)" is more precise than "Sintel": try it first
    const candidates = year ? [`${title} (film, ${year})`, `${title} (film)`, title] : [`${title} (film)`, title];
    for (const name of candidates) {
      const s = await summary(name);
      if (!s) continue;
      let poster;
      if (s.thumbnail && s.thumbnail.source) {
        try {
          poster = await epikodi.fetchImage(s.thumbnail.source);
        } catch {
          poster = undefined; // the text is still useful without the picture
        }
      }
      return { title: s.title, overview: s.extract, poster, cast: [], genres: [], credit: "Wikipédia, CC BY-SA" };
    }
    return null;
  },
});
