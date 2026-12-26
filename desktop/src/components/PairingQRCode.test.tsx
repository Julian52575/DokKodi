import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { PairingQRCode } from "./PairingQRCode";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it("reports a failure, then shows the QR code after a retry", async () => {
  vi.mocked(invoke).mockResolvedValue({ apiPort: 4242 });
  const session = { type: "epikodi_pairing", version: 1, host: "192.168.1.5", port: 4242, token: "t" };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue(new Response(JSON.stringify(session))),
  );
  render(<PairingQRCode />);

  expect(await screen.findByText("Impossible de contacter le serveur EpiKodi.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  expect(await screen.findByText("192.168.1.5:4242")).toBeInTheDocument();
});
