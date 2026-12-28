import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { PairingQRCode } from "./PairingQRCode";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
let onPaired: () => void;
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_event: string, handler: () => void) => {
    onPaired = handler;
    return () => undefined;
  }),
}));

it("reports a failure, then shows the QR code after a retry", async () => {
  const session = { type: "epikodi_pairing", version: 1, host: "192.168.1.5", port: 4242, token: "t", expiresInMs: 120_000 };
  vi.mocked(invoke).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(session);
  render(<PairingQRCode />);

  expect(await screen.findByText("Impossible de contacter le serveur EpiKodi.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  expect(await screen.findByText("192.168.1.5:4242")).toBeInTheDocument();
});

it("renews the code by itself when it expires", async () => {
  vi.useFakeTimers();
  vi.mocked(invoke)
    .mockReset()
    .mockResolvedValue({ type: "epikodi_pairing", version: 1, host: "h", port: 1, token: "t", expiresInMs: 2000 });
  render(<PairingQRCode />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1000");
  expect(invoke).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "0");
  vi.useRealTimers();
});

it("replaces the code as soon as a phone has used it", async () => {
  const code = { type: "epikodi_pairing", version: 1, host: "h", port: 1, expiresInMs: 120_000 };
  vi.mocked(invoke).mockReset().mockResolvedValueOnce({ ...code, token: "a" }).mockResolvedValue({ ...code, token: "b" });
  render(<PairingQRCode />);
  await screen.findByRole("progressbar");
  await act(async () => onPaired());
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("status")).toHaveTextContent("Téléphone connecté");
});
