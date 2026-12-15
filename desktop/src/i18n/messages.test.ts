import { expect, it } from "vitest";
import { createTranslator, errorMessage, MESSAGES } from "./messages";

it("defines every key in every language, none empty", () => {
  const keys = Object.keys(MESSAGES.en).sort();
  for (const messages of Object.values(MESSAGES)) {
    expect(Object.keys(messages).sort()).toEqual(keys);
    expect(Object.values(messages).every((m) => m.trim().length > 0)).toBe(true);
  }
});

it("fills placeholders and leaves unknown ones", () => {
  const t = createTranslator("fr");
  expect(t("home.greeting", { name: "Ana" })).toBe("Bonjour Ana");
  expect(t("home.greeting")).toBe("Bonjour {name}");
  expect(createTranslator("en")("card.watched", { percent: 40 })).toBe("40% watched");
});

it("translates error codes, with a fallback for unknown ones", () => {
  const t = createTranslator("en");
  expect(errorMessage(t, { code: "timeout" })).toBe("The server took too long to answer.");
  expect(errorMessage(t, { code: "http_418" })).toBe("Unexpected error (http_418).");
});
