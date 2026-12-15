import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { PreferencesProvider } from "@/preferences/PreferencesProvider";
import { defaultPreferences } from "@/preferences/preferences";
import { forgetServerInfo } from "@/services/api/client";
import { getProgress, saveProgress } from "@/services/api/progress";
import Watch, { type WatchProps } from "./Watch";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const KEY = "s1/64$2";

function renderWatch(props: Partial<WatchProps> = {}) {
  const onBack = vi.fn();
  const view = render(
    <PreferencesProvider initial={{ ...defaultPreferences(), language: "en" }}>
      <Watch profileId="p1" sourceId="s1" mediaId="64$2" title="Sintel" onBack={onBack} {...props} />
    </PreferencesProvider>,
  );
  return { ...view, onBack, user: userEvent.setup() };
}

/** jsdom plays nothing: set what the element would report. */
function setMedia(video: HTMLVideoElement, { duration, currentTime }: { duration: number; currentTime?: number }) {
  Object.defineProperty(video, "duration", { configurable: true, value: duration });
  if (currentTime !== undefined) video.currentTime = currentTime;
}

beforeEach(() => {
  localStorage.clear();
  forgetServerInfo();
  vi.mocked(invoke).mockResolvedValue({ apiPort: 4242, mediaPort: 5555 });
});

it("plays the stream and resumes where the profile stopped", async () => {
  await saveProgress("p1", { key: KEY, sourceId: "s1", mediaId: "64$2", title: "Sintel", position: 120, duration: 600 });
  renderWatch();
  expect(screen.getByRole("status")).toHaveTextContent("Loading the video…");
  const video = (await screen.findByLabelText("Video player — Sintel")) as HTMLVideoElement;
  expect(video).toHaveAttribute("src", "http://127.0.0.1:5555/sources/s1/media/64%242");
  expect(screen.getByRole("heading", { name: "Sintel" })).toBeInTheDocument();

  setMedia(video, { duration: 600 });
  fireEvent.loadedMetadata(video);
  expect(video.currentTime).toBe(120);
});

it("starts over when asked", async () => {
  await saveProgress("p1", { key: KEY, sourceId: "s1", mediaId: "64$2", title: "Sintel", position: 120, duration: 600 });
  renderWatch({ fromStart: true });
  const video = (await screen.findByLabelText(/Video player/)) as HTMLVideoElement;
  setMedia(video, { duration: 600 });
  fireEvent.loadedMetadata(video);
  expect(video.currentTime).toBe(0);
});

it("saves the position while playing, on pause and when leaving", async () => {
  const { unmount } = renderWatch({ title: undefined });
  const video = (await screen.findByLabelText("Video player — 64$2")) as HTMLVideoElement;
  setMedia(video, { duration: 600, currentTime: 3 });
  fireEvent.timeUpdate(video);
  expect(await getProgress("p1", KEY)).toBeNull();

  video.currentTime = 30;
  fireEvent.timeUpdate(video);
  expect(await getProgress("p1", KEY)).toMatchObject({ position: 30, duration: 600, title: "64$2" });

  video.currentTime = 31;
  fireEvent.timeUpdate(video); // less than 5 s later: not saved
  expect(await getProgress("p1", KEY)).toMatchObject({ position: 30 });
  fireEvent.pause(video);
  expect(await getProgress("p1", KEY)).toMatchObject({ position: 31 });

  video.currentTime = 90;
  unmount();
  expect(await getProgress("p1", KEY)).toMatchObject({ position: 90 });
});

it("forgets a video watched to the end", async () => {
  await saveProgress("p1", { key: KEY, sourceId: "s1", mediaId: "64$2", title: "Sintel", position: 120, duration: 600 });
  renderWatch();
  const video = (await screen.findByLabelText(/Video player/)) as HTMLVideoElement;
  setMedia(video, { duration: 600, currentTime: 600 });
  fireEvent.ended(video);
  expect(await getProgress("p1", KEY)).toBeNull();
});

it("explains why a video cannot play, and goes back", async () => {
  const { user, onBack } = renderWatch();
  fireEvent.error(await screen.findByLabelText(/Video player/));
  expect(screen.getByRole("alert")).toHaveTextContent("This video cannot be played.");
  await user.click(screen.getByRole("button", { name: "Back to home" }));
  expect(onBack).toHaveBeenCalledTimes(1);
  await user.keyboard("{Escape}");
  expect(onBack).toHaveBeenCalledTimes(2);
});

it("reports a server that cannot be reached", async () => {
  vi.mocked(invoke).mockResolvedValue(null);
  renderWatch();
  expect(await screen.findByRole("alert")).toHaveTextContent("This video cannot be played. The app's media server is not responding.");
});
