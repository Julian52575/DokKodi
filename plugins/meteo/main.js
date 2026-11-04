// WMO weather code -> [icon, label]
function describe(code) {
  if (code === 0) return ["sun", "Ciel dégagé"];
  if (code <= 2) return ["cloud-sun", "Partiellement nuageux"];
  if (code === 3) return ["cloud", "Couvert"];
  if (code <= 48) return ["cloud-fog", "Brouillard"];
  if (code <= 57) return ["cloud-drizzle", "Bruine"];
  if (code <= 67) return ["cloud-rain", "Pluie"];
  if (code <= 77) return ["cloud-snow", "Neige"];
  if (code <= 82) return ["cloud-rain", "Averses"];
  return ["cloud-lightning", "Orage"];
}

// The plugin owns its UI: it tells the app WHAT to draw and WHERE (slots), the app draws it.
function draw({ place, temp, code, offline }) {
  const [icon, label] = describe(code);
  const label2 = `${place} : ${temp} °C, ${label}${offline ? " (hors connexion)" : ""}`;

  // top-left of the header: a small icon + the temperature
  epikodi.ui.set("header.left", {
    type: "stack", direction: "row", align: "center", gap: 2, label: "Météo",
    children: [
      { type: "icon", name: offline ? "wifi-off" : icon, size: "lg", tone: "primary", label },
      { type: "text", text: `${temp} °C`, size: "lg", bold: true },
    ],
  });

  // a card on the home screen
  epikodi.ui.set("home.main", {
    type: "stack", card: true, direction: "column", gap: 3, label: label2,
    children: [
      {
        type: "stack", direction: "row", align: "center", gap: 3,
        children: [
          { type: "icon", name: icon, size: "xl", tone: "primary" },
          {
            type: "stack", direction: "column", gap: 0,
            children: [
              { type: "text", text: `${place} : ${temp} °C`, size: "lg", bold: true },
              { type: "text", text: label, tone: "muted" },
            ],
          },
        ],
      },
      { type: "text", text: offline ? "Hors connexion : dernières données connues" : "Données Open-Meteo", size: "sm", tone: "muted" },
      { type: "button", label: "Actualiser", action: "refresh", icon: "refresh" },
    ],
  });
}

async function refresh() {
  try {
    const { city } = await epikodi.settings.get();
    const geo = await epikodi.fetchJson(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr`,
    );
    const found = geo.results && geo.results[0];
    if (!found) {
      epikodi.ui.set("home.main", {
        type: "stack", card: true, direction: "column", gap: 2,
        children: [{ type: "text", text: `Ville introuvable : ${city}`, tone: "warning" }],
      });
      return;
    }
    const w = await epikodi.fetchJson(
      `https://api.open-meteo.com/v1/forecast?latitude=${found.latitude}&longitude=${found.longitude}&current=temperature_2m,weather_code`,
    );
    const data = { place: found.name, temp: Math.round(w.current.temperature_2m), code: w.current.weather_code };
    await epikodi.storage.set("last", JSON.stringify(data)); // cache for offline mode
    draw(data);
  } catch {
    const cached = await epikodi.storage.get("last");
    if (cached) draw({ ...JSON.parse(cached), offline: true });
  }
}

epikodi.register({
  onAction: (action) => (action === "refresh" ? refresh() : undefined),
  onSettingsChanged: () => refresh(),
});

refresh();
setInterval(refresh, 10 * 60 * 1000);
