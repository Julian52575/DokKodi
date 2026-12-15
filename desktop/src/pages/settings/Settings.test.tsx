import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { PreferencesProvider } from "@/preferences/PreferencesProvider";
import { defaultPreferences, STORAGE_KEY } from "@/preferences/preferences";
import Settings from "./Settings";

beforeEach(() => localStorage.clear());

function renderSettings() {
  const onBack = vi.fn();
  render(
    <PreferencesProvider initial={{ ...defaultPreferences(), language: "en", highContrast: false, reduceMotion: false }}>
      <Settings onBack={onBack} />
    </PreferencesProvider>,
  );
  return { onBack, user: userEvent.setup() };
}

const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!);

it("changes the interface language at once", async () => {
  const { user } = renderSettings();
  expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "Français" }));
  expect(screen.getByRole("heading", { level: 1, name: "Paramètres" })).toBeInTheDocument();
  expect(document.documentElement.lang).toBe("fr");
});

it("sets text size, font, color filter, contrast and motion", async () => {
  const { user } = renderSettings();
  const slider = screen.getByRole("slider", { name: "Text size" });
  fireEvent.change(slider, { target: { value: "1.4" } });
  expect(document.documentElement.style.fontSize).toBe("140%");
  expect(slider).toHaveAttribute("aria-valuetext", "140%");

  await user.click(screen.getByRole("radio", { name: /Dyslexia-friendly/ }));
  expect(document.documentElement.dataset.dkFont).toBe("dyslexic");

  await user.click(screen.getByRole("radio", { name: "Deuteranopia (green)" }));
  expect(document.documentElement.style.filter).toContain("dk-filter-deuteranopia");

  await user.click(screen.getByRole("switch", { name: /High contrast/ }));
  await user.click(screen.getByRole("switch", { name: /Reduce motion/ }));
  expect(document.documentElement.dataset).toMatchObject({ dkContrast: "high", dkMotion: "reduced" });
  expect(saved()).toMatchObject({ textScale: 1.4, font: "dyslexic", colorFilter: "deuteranopia", highContrast: true, reduceMotion: true });

  await user.click(screen.getByRole("button", { name: "Reset to defaults" }));
  expect(screen.getByRole("slider", { name: "Text size" })).toHaveValue("1");
  expect(screen.getByRole("radio", { name: "None" })).toBeChecked();
});

it("steps the text size with the buttons and the arrow keys", async () => {
  const { user } = renderSettings();
  const slider = screen.getByRole("slider", { name: "Text size" });
  const smaller = screen.getByRole("button", { name: "Smaller text" });
  await user.click(screen.getByRole("button", { name: "Larger text" }));
  await user.click(screen.getByRole("button", { name: "Larger text" }));
  expect(document.documentElement.style.fontSize).toBe("110%");
  expect(screen.getByText("110%", { selector: "output" })).toBeInTheDocument();

  await user.click(smaller);
  await user.click(smaller);
  await user.click(smaller);
  expect(slider).toHaveValue("0.95");
  await user.click(smaller);
  expect(slider).toHaveValue("0.9");
  expect(smaller).toBeDisabled();

  fireEvent.change(slider, { target: { value: "2" } });
  expect(screen.getByRole("button", { name: "Larger text" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Normal size" }));
  expect(document.documentElement.style.fontSize).toBe("100%");
  expect(screen.getByRole("button", { name: "Normal size" })).toBeDisabled();
});

it("applies a mouse drag only on release, previewing meanwhile", () => {
  renderSettings();
  const slider = screen.getByRole("slider", { name: "Text size" });
  fireEvent.pointerDown(slider);
  fireEvent.change(slider, { target: { value: "1.5" } });
  expect(document.documentElement.style.fontSize).toBe("100%");
  expect(screen.getByText(/Discover your movies/)).toHaveStyle({ fontSize: "calc(var(--dk-text-body) * 1.5)" });
  fireEvent.pointerUp(slider);
  expect(document.documentElement.style.fontSize).toBe("150%");
  fireEvent.blur(slider); // already released: nothing more
  expect(saved()).toMatchObject({ textScale: 1.5 });
});

it("goes back", async () => {
  const { user, onBack } = renderSettings();
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(onBack).toHaveBeenCalled();
});
