import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { forgetServerInfo } from "@/services/api/client";
import { STORAGE_KEY } from "@/preferences/preferences";
import { fakeMediaServer, nas, nasMedia } from "@/test-utils/mediaServer";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
// The plugin host has its own tests (MediaCenter tests); here only the route matters.
vi.mock("@/MediaCenter", () => ({ default: () => <p>Media center</p> }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ language: "en" }));
  forgetServerInfo();
  vi.mocked(invoke).mockResolvedValue({ apiPort: 4242, mediaPort: 5555 });
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas], media: { s1: nasMedia } }));
  window.location.hash = "";
});
afterEach(() => vi.unstubAllGlobals());

it("goes from the profile to the home screen, plays a video and comes back", async () => {
  const user = userEvent.setup();
  render(<App />);

  await user.click(await screen.findByRole("button", { name: "Select profile Rulian" }));
  const hero = await screen.findByRole("region", { name: "Big Buck Bunny" });
  expect(screen.getByRole("button", { name: "Change profile (Rulian)" })).toBeInTheDocument();
  expect(JSON.parse(sessionStorage.getItem("dokkodi.activeProfile")!)).toMatchObject({ name: "Rulian" });

  await user.click(within(hero).getByRole("button", { name: "Play" }));
  expect(await screen.findByRole("heading", { name: "Big Buck Bunny" })).toBeInTheDocument();
  expect(window.location.hash).toBe("#/watch/s1/64%241");
  expect(await screen.findByLabelText("Video player — Big Buck Bunny")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Back to home" }));
  expect(await screen.findByRole("region", { name: "Big Buck Bunny" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Change profile (Rulian)" }));
  expect(await screen.findByRole("heading", { name: "Who is watching DokKodi?" })).toBeInTheDocument();
  expect(sessionStorage.getItem("dokkodi.activeProfile")).toBeNull();
});

it("opens the settings and the sources from the home screen", async () => {
  sessionStorage.setItem("dokkodi.activeProfile", JSON.stringify({ id: "1", name: "Arthur", color: "#3B82F6", isChild: false }));
  const user = userEvent.setup();
  render(<App />);

  await user.click(await screen.findByRole("button", { name: "Settings" }));
  await user.click(screen.getByRole("radio", { name: "Français" }));
  await user.click(screen.getByRole("button", { name: "Retour" }));

  await user.click(await screen.findByRole("button", { name: "Sources et extensions" }));
  expect(screen.getByText("Media center")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Retour" }));
  expect(await screen.findByRole("searchbox", { name: "Rechercher une vidéo" })).toBeInTheDocument();
});

it("sends pages that need a profile to the profile choice", async () => {
  window.location.hash = "#/watch/s1/1";
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Who is watching DokKodi?" })).toBeInTheDocument();
});

it("leaves the settings back to the profiles without a profile, and shows a 404 for unknown pages", async () => {
  const user = userEvent.setup();
  window.location.hash = "#/settings";
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByRole("heading", { name: "Who is watching DokKodi?" })).toBeInTheDocument();

  window.location.hash = "#/nowhere";
  await user.click(await screen.findByRole("button", { name: "Back to profiles" }));
  expect(await screen.findByRole("heading", { name: "Who is watching DokKodi?" })).toBeInTheDocument();
});

it("survives a corrupted saved profile", async () => {
  sessionStorage.setItem("dokkodi.activeProfile", "{bad");
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Who is watching DokKodi?" })).toBeInTheDocument();
});
