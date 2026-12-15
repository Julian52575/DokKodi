import { createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { cropToSquare } from "@/lib/imageResize";
import { AVATAR_COLORS } from "@/lib/profileAvatar";
import { PreferencesProvider } from "@/preferences/PreferencesProvider";
import { defaultPreferences } from "@/preferences/preferences";
import ProfilePages from "./ProfilePages";

vi.mock("@/lib/imageResize", () => ({ cropToSquare: vi.fn(async () => "data:image/webp;base64,SQUARE") }));

const png = () => new File([new Uint8Array(32)], "me.png", { type: "image/png" });

function renderPages() {
  const onSelectProfile = vi.fn();
  const onCreateProfile = vi.fn();
  render(
    <PreferencesProvider initial={{ ...defaultPreferences(), language: "en" }}>
      <ProfilePages onSelectProfile={onSelectProfile} onCreateProfile={onCreateProfile} />
    </PreferencesProvider>,
  );
  return { user: userEvent.setup(), onSelectProfile, onCreateProfile };
}

async function openCreation(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Add a profile" }));
  return screen.getByTestId("avatar-dropzone");
}

/** A drag event carrying files, as the webview sends it. */
function drag(zone: HTMLElement, type: "dragEnter" | "dragOver" | "dragLeave" | "drop", files: File[] = [], relatedTarget: Node | null = null) {
  const event = createEvent[type](zone);
  Object.defineProperty(event, "dataTransfer", { value: { types: files.length ? ["Files"] : [], files, dropEffect: "none" } });
  Object.defineProperty(event, "relatedTarget", { value: relatedTarget });
  fireEvent(zone, event);
  return event;
}

const preview = (zone: HTMLElement) => zone.querySelector<HTMLElement>("[data-avatar]")!;

beforeEach(() => vi.mocked(cropToSquare).mockClear());

it("lists the profiles and selects one", async () => {
  const { user, onSelectProfile } = renderPages();
  expect(screen.getByRole("heading", { name: "Who is watching DokKodi?" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Select profile Antoine" }));
  expect(onSelectProfile).toHaveBeenCalledWith(expect.objectContaining({ name: "Antoine" }));
});

it("shows the initial of the name on a random solid color by default", async () => {
  const { user } = renderPages();
  const zone = await openCreation(user);
  expect(preview(zone)).toHaveTextContent("?");
  expect(preview(zone)).toHaveAttribute("data-avatar", "initial");
  const color = preview(zone).style.getPropertyValue("--avatar-color");
  expect(AVATAR_COLORS).toContain(color);

  await user.type(screen.getByLabelText("Profile name"), "élodie");
  expect(preview(zone)).toHaveTextContent("É");

  await user.click(within(zone).getByRole("button", { name: "Another color" }));
  const next = preview(zone).style.getPropertyValue("--avatar-color");
  expect(AVATAR_COLORS).toContain(next);
  expect(next).not.toBe(color);
});

it("creates a profile with the initial and color when no picture is given", async () => {
  const { user, onCreateProfile } = renderPages();
  await openCreation(user);
  expect(screen.getByRole("button", { name: "Create profile" })).toBeDisabled();
  await user.type(screen.getByLabelText("Profile name"), "  Zoé ");
  await user.click(screen.getByRole("checkbox", { name: /Child profile/ }));
  await user.click(screen.getByRole("button", { name: "Create profile" }));

  const created = onCreateProfile.mock.calls[0][0];
  expect(created).toMatchObject({ name: "Zoé", isChild: true });
  expect(created).not.toHaveProperty("image");
  expect(AVATAR_COLORS).toContain(created.color);
  const card = screen.getByRole("button", { name: "Select profile Zoé (child)" });
  expect(card).toHaveTextContent("Z");
  expect(card).toHaveTextContent("Child");
});

it("takes a dropped image as the avatar", async () => {
  const { user, onCreateProfile } = renderPages();
  const zone = await openCreation(user);

  const over = drag(zone, "dragOver", [png()]);
  expect(over.defaultPrevented).toBe(true);
  expect(zone).toHaveClass("is-dragging");
  drag(zone, "dragLeave", [png()], preview(zone));
  expect(zone).toHaveClass("is-dragging"); // still over a child
  drag(zone, "dragLeave", [png()], document.body);
  expect(zone).not.toHaveClass("is-dragging");

  drag(zone, "dragEnter", [png()]);
  drag(zone, "drop", [png()]);
  expect(zone).not.toHaveClass("is-dragging");
  await waitFor(() => expect(preview(zone).querySelector("img")).toHaveAttribute("src", "data:image/webp;base64,SQUARE"));
  expect(screen.getByRole("status")).toHaveTextContent("Picture added.");

  await user.type(screen.getByLabelText("Profile name"), "Ana");
  await user.click(screen.getByRole("button", { name: "Create profile" }));
  expect(onCreateProfile).toHaveBeenCalledWith(expect.objectContaining({ name: "Ana", image: "data:image/webp;base64,SQUARE" }));
  expect(screen.getByRole("button", { name: "Select profile Ana" }).querySelector("img")).toHaveAttribute("src", "data:image/webp;base64,SQUARE");
});

it("ignores drags that carry no file", async () => {
  const { user } = renderPages();
  const zone = await openCreation(user);
  expect(drag(zone, "dragOver").defaultPrevented).toBe(false);
  expect(zone).not.toHaveClass("is-dragging");
  drag(zone, "drop");
  expect(cropToSquare).not.toHaveBeenCalled();
});

it("chooses an image with the button, and removes it", async () => {
  const { user } = renderPages();
  const zone = await openCreation(user);
  const input = screen.getByTestId<HTMLInputElement>("avatar-file-input");
  const click = vi.spyOn(input, "click");
  await user.click(within(zone).getByRole("button", { name: "Choose an image" }));
  expect(click).toHaveBeenCalled();

  await user.upload(input, png());
  await waitFor(() => expect(preview(zone)).toHaveAttribute("data-avatar", "image"));
  expect(input.value).toBe("");

  await user.click(within(zone).getByRole("button", { name: "Remove the picture" }));
  expect(preview(zone)).toHaveAttribute("data-avatar", "initial");
  expect(within(zone).getByRole("button", { name: "Another color" })).toBeInTheDocument();
});

it("explains why a file is refused", async () => {
  const { user } = renderPages();
  const zone = await openCreation(user);

  drag(zone, "drop", [new File(["%PDF"], "doc.pdf", { type: "application/pdf" })]);
  expect(await screen.findByRole("alert")).toHaveTextContent("This file is not a supported image.");
  expect(zone).toHaveClass("has-error");

  drag(zone, "drop", [new File([new Uint8Array(11 * 1024 * 1024)], "big.png", { type: "image/png" })]);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This image is too large (10 MB max)."));

  vi.mocked(cropToSquare).mockRejectedValueOnce(new Error("decode"));
  drag(zone, "drop", [png()]);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This image cannot be read."));

  drag(zone, "drop", [png()]);
  await waitFor(() => expect(preview(zone)).toHaveAttribute("data-avatar", "image"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(zone).not.toHaveClass("has-error");
});

it("goes back to the list, and starts the next creation afresh", async () => {
  const { user } = renderPages();
  let zone = await openCreation(user);
  drag(zone, "drop", [png()]);
  await waitFor(() => expect(preview(zone)).toHaveAttribute("data-avatar", "image"));
  await user.click(screen.getByRole("button", { name: /Back/ }));
  zone = await openCreation(user);
  expect(preview(zone)).toHaveAttribute("data-avatar", "initial");
});

it("moves between profiles with the arrow keys", async () => {
  const { user } = renderPages();
  screen.getByRole("button", { name: "Select profile Arthur" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("button", { name: "Select profile Antoine" })).toHaveFocus();
  await user.keyboard("{ArrowLeft}{ArrowLeft}{Enter}");
  expect(screen.getByRole("button", { name: "Select profile Arthur" })).toHaveFocus();
});
