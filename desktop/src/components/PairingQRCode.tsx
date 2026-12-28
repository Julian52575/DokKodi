"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface PairingPayload {
  type: string;
  version: number;
  host: string;
  port: number;
  token: string;
  /** Validity announced by the server, for the screen only: not part of the QR code. */
  expiresInMs: number;
}

export function PairingQRCode() {
  const [payload, setPayload] = useState<PairingPayload | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [paired, setPaired] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generateQR() {
    try {
      setError(null);

      const data = await invoke<PairingPayload>("create_pairing_session");

      setElapsed(0);
      setPayload(data);
    } catch {
      setPayload(null);
      setError("Impossible de contacter le serveur EpiKodi.");
    }
  }

  useEffect(() => {
    void generateQR();
  }, []);

  // A code works once: replace it as soon as a phone has used it.
  useEffect(() => {
    const stop = listen("device-paired", () => {
      setPaired(true);
      void generateQR();
    });
    // Outside Tauri (tests, plain browser) there are no events to listen to.
    stop.catch(() => undefined);
    return () => void stop.then((unlisten) => unlisten()).catch(() => undefined);
  }, []);

  // Fills the bar, then asks for a new code once this one has expired.
  useEffect(() => {
    if (!payload) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const spent = Math.min(Date.now() - start, payload.expiresInMs);
      setElapsed(spent);
      if (spent >= payload.expiresInMs) {
        clearInterval(timer);
        void generateQR();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [payload]);

  if (error) {
    return (
      <div>
        <p>{error}</p>
        <button onClick={generateQR}>Réessayer</button>
      </div>
    );
  }

  if (!payload) return <p>Génération du QR code...</p>;

  const { expiresInMs, ...code } = payload;

  return (
    <div className="flex flex-col items-center gap-4">
      <QRCodeSVG
        value={JSON.stringify(code)}
        size={240}
        level="H"
      />

      <progress
        className="h-2 w-60"
        aria-label="Temps écoulé avant l'expiration du QR code"
        max={expiresInMs}
        value={elapsed}
      />
      <p>Nouveau code dans {Math.ceil((expiresInMs - elapsed) / 1000)} s</p>

      <p role="status">{paired && "Téléphone connecté. Ce nouveau code servira au prochain appairage."}</p>

      <p>Scannez ce QR code avec EpiKodi Mobile.</p>

      <p>
        {payload.host}:{payload.port}
      </p>

      <button onClick={generateQR}>
        Régénérer le QR code
      </button>
    </div>
  );
}