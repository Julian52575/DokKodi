const now = () => new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

epikodi.ui.set("header.right", {
  type: "stack", direction: "row", align: "center", gap: 2, label: "Heure",
  children: [
    { type: "icon", name: "clock", tone: "muted" },
    { type: "text", id: "time", text: now(), size: "lg", bold: true },
  ],
});

// ui.update changes ONE node (found by its id) instead of redrawing everything
setInterval(() => epikodi.ui.update("header.right", "time", { text: now() }), 15_000);
