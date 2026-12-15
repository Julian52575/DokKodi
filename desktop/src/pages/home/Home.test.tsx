import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { PreferencesProvider } from "@/preferences/PreferencesProvider";
import { defaultPreferences } from "@/preferences/preferences";
import { forgetServerInfo } from "@/services/api/client";
import { saveProgress } from "@/services/api/progress";
import { backup, backupMedia, fakeMediaServer, nas, nasMedia } from "@/test-utils/mediaServer";
import type { Profile } from "@/types/profile";
import Home, { type HomeProps } from "./Home";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const profile: Profile = { id: "p1", name: "Ana", color: "#3B82F6", isChild: true };

function renderHome(props: Partial<HomeProps> = {}) {
  const handlers = { onPlay: vi.fn(), onChangeProfile: vi.fn(), onOpenSettings: vi.fn(), onOpenSources: vi.fn() };
  render(
    <PreferencesProvider initial={{ ...defaultPreferences(), language: "en", reduceMotion: true }}>
      <Home profile={profile} {...handlers} {...props} />
    </PreferencesProvider>,
  );
  return { user: userEvent.setup(), ...handlers };
}

beforeEach(() => {
  localStorage.clear();
  forgetServerInfo();
  vi.mocked(invoke).mockResolvedValue({ apiPort: 4242, mediaPort: 5555 });
});
afterEach(() => vi.unstubAllGlobals());

it("features the first video and lists each source as a carousel", async () => {
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas, backup], media: { s1: nasMedia, s2: backupMedia } }));
  const { user, onPlay } = renderHome();

  expect(screen.getByRole("status")).toHaveTextContent("Loading your library…");
  const hero = await screen.findByRole("region", { name: "Big Buck Bunny" });
  expect(within(hero).getByText("Featured")).toBeInTheDocument();
  const play = within(hero).getByRole("button", { name: "Play" });
  await waitFor(() => expect(play).toHaveFocus());

  const nasRow = screen.getByRole("region", { name: "On Living-room NAS" });
  // Audio is left out: this screen picks a video.
  expect(within(nasRow).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "Big Buck Bunny, MP4, on Living-room NAS",
    "Sintel, MKV, on Living-room NAS",
  ]);
  expect(screen.getByRole("region", { name: "On Backup" })).toBeInTheDocument();

  await user.click(play);
  expect(onPlay).toHaveBeenLastCalledWith(expect.objectContaining({ key: "s1/64$1" }), { fromStart: false });
  await user.click(within(nasRow).getByRole("button", { name: /^Sintel/ }));
  expect(onPlay).toHaveBeenLastCalledWith(expect.objectContaining({ key: "s1/64$2" }), { fromStart: false });

  // Remote-style navigation: down from the banner lands on the first carousel.
  play.focus();
  await user.keyboard("{ArrowDown}{ArrowRight}");
  expect(within(nasRow).getByRole("button", { name: /^Sintel/ })).toHaveFocus();
});

it("resumes the last video in progress", async () => {
  await saveProgress("p1", { key: "s1/64$2", sourceId: "s1", mediaId: "64$2", title: "Sintel", position: 150, duration: 600 });
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas], media: { s1: nasMedia } }));
  const { user, onPlay } = renderHome();

  const hero = await screen.findByRole("region", { name: "Sintel" });
  expect(within(hero).getByText("In progress")).toBeInTheDocument();
  expect(within(hero).getByText("Resume at 2:30")).toBeInTheDocument();
  expect(within(hero).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
  await user.click(within(hero).getByRole("button", { name: "Start over" }));
  expect(onPlay).toHaveBeenLastCalledWith(expect.objectContaining({ key: "s1/64$2" }), { fromStart: true });
  await user.click(within(hero).getByRole("button", { name: "Resume" }));
  expect(onPlay).toHaveBeenLastCalledWith(expect.objectContaining({ key: "s1/64$2" }), { fromStart: false });

  const row = screen.getByRole("region", { name: "Continue watching" });
  expect(within(row).getByRole("button", { name: "Sintel, MKV, on Living-room NAS, 25% watched" })).toBeInTheDocument();
});

it("searches titles, ignoring case and accents", async () => {
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas, backup], media: { s1: nasMedia, s2: backupMedia } }));
  const { user } = renderHome();
  await screen.findByRole("region", { name: "Big Buck Bunny" });

  await user.type(screen.getByRole("searchbox", { name: "Search videos" }), "elep");
  const results = screen.getByRole("region", { name: "Results for “elep”" });
  expect(within(results).getAllByRole("button")).toHaveLength(1);
  expect(screen.queryByRole("region", { name: "Big Buck Bunny" })).not.toBeInTheDocument();

  await user.type(screen.getByRole("searchbox"), "zzz");
  expect(screen.getByText("No video matches “elepzzz”.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Clear search" }));
  expect(screen.getByRole("region", { name: "Big Buck Bunny" })).toBeInTheDocument();

  await user.type(screen.getByRole("searchbox"), "sin{Escape}");
  expect(screen.getByRole("searchbox")).toHaveValue("");
});

it("invites to add a source when there is no video", async () => {
  vi.stubGlobal("fetch", fakeMediaServer());
  const { user, onOpenSources } = renderHome();
  await user.click(await screen.findByRole("button", { name: "Add a media source" }));
  expect(onOpenSources).toHaveBeenCalled();
});

it("explains a failure and retries", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(null);
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas], media: { s1: nasMedia } }));
  const { user } = renderHome();

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Your library could not be loaded");
  expect(alert).toHaveTextContent("The app's media server is not responding.");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("region", { name: "Big Buck Bunny" })).toBeInTheDocument();
});

it("shows the sources that failed next to the ones that worked", async () => {
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas, backup], media: { s1: nasMedia }, fail: { "/sources/s2/media": "browse_failed" } }));
  const { user } = renderHome();
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Backup — The server refused to list its catalog.");
  expect(screen.getByRole("region", { name: "On Living-room NAS" })).toBeInTheDocument();
  await user.click(within(alert).getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("links to the profile, settings and sources", async () => {
  vi.stubGlobal("fetch", fakeMediaServer());
  const { user, onChangeProfile, onOpenSettings, onOpenSources } = renderHome();
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  expect(within(nav).getByText("Child")).toBeInTheDocument();
  await user.click(within(nav).getByRole("button", { name: "Change profile (Ana)" }));
  await user.click(within(nav).getByRole("button", { name: "Settings" }));
  await user.click(within(nav).getByRole("button", { name: "Sources & extensions" }));
  expect(onChangeProfile).toHaveBeenCalled();
  expect(onOpenSettings).toHaveBeenCalled();
  expect(onOpenSources).toHaveBeenCalled();
});

it("works without a profile", async () => {
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas], media: { s1: nasMedia } }));
  renderHome({ profile: null });
  expect(await screen.findByRole("region", { name: "Big Buck Bunny" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Change profile/ })).not.toBeInTheDocument();
});
