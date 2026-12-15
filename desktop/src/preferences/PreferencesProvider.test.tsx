import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";
import { usePreferences, useT } from "./context";
import { defaultPreferences, STORAGE_KEY } from "./preferences";
import { PreferencesProvider } from "./PreferencesProvider";

function Probe() {
  const { preferences, update, reset } = usePreferences();
  const t = useT();
  return (
    <>
      <p>{t("nav.settings")}</p>
      <p>scale {preferences.textScale}</p>
      <button onClick={() => update({ language: "fr", textScale: 1.4, colorFilter: "protanopia" })}>change</button>
      <button onClick={reset}>reset</button>
    </>
  );
}

beforeEach(() => localStorage.clear());

it("applies, saves and resets the preferences", async () => {
  const user = userEvent.setup();
  const { container } = render(
    <PreferencesProvider initial={{ ...defaultPreferences(), language: "en" }}>
      <Probe />
    </PreferencesProvider>,
  );
  expect(screen.getByText("Settings")).toBeInTheDocument();
  expect(container.querySelectorAll("filter")).toHaveLength(4);

  await user.click(screen.getByRole("button", { name: "change" }));
  expect(screen.getByText("Paramètres")).toBeInTheDocument();
  expect(document.documentElement.lang).toBe("fr");
  expect(document.documentElement.style.fontSize).toBe("140%");
  expect(document.documentElement.style.filter).toContain("dk-filter-protanopia");
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ language: "fr", textScale: 1.4 });

  await user.click(screen.getByRole("button", { name: "reset" }));
  expect(screen.getByText("scale 1")).toBeInTheDocument();
  expect(document.documentElement.style.filter).toBe("");
});

it("works without a provider", async () => {
  render(<Probe />);
  await userEvent.click(screen.getByRole("button", { name: "change" }));
  expect(screen.getByText("scale 1")).toBeInTheDocument();
});
