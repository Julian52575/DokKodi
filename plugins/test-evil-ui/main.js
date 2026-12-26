// Expected on screen: a card with 3 plain-text lines. No image, no HTML, nothing in the header.
async function main() {
  let outside;
  try {
    await epikodi.ui.set("header.right", { type: "text", text: "HIJACKED HEADER" });
    outside = "SECURITY BROKEN: wrote to a slot it did not declare";
  } catch (e) {
    outside = "Other slot refused: " + e.message;
  }
  await epikodi.ui.set("home.main", {
    type: "stack", card: true, direction: "column", gap: 2,
    children: [
      { type: "text", text: "Test: hostile UI", bold: true },
      { type: "text", text: outside, size: "sm" },
      { type: "text", text: "<img src=x onerror=alert(1)> is shown as plain text", size: "sm" },
      { type: "image", src: "https://evil.example.com/pixel.png", alt: "tracker" }, // dropped
      { type: "html", html: "<script>alert(1)</script>" }, // dropped
    ],
  });
}
main();
