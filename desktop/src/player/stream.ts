import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { getServices, type MediaOrigin } from "@/plugins/services";
import { SourceError } from "./mediaSources";

type Stream = { id: string; url: string };

async function openStream(origin: MediaOrigin): Promise<Stream> {
  try {
    return await invoke<Stream>("open_stream", { origin });
  } catch (e) {
    const { error, detail } = (e ?? {}) as { error?: string; detail?: string };
    throw new SourceError(error ?? "stream_failed", detail);
  }
}

const closeStream = (s: Stream) => void invoke("close_stream", { id: s.id }).catch(() => undefined);

/** Keeps one stream of the Rust player open for as long as `origin` is being played. */
export function useStream(origin: MediaOrigin | undefined) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fail = (message: string) => {
    setError(message);
    getServices().player.stop();
  };

  useEffect(() => {
    if (!origin) return;
    let stream: Stream | null = null;
    let over = false;
    setError(null);
    openStream(origin).then(
      (s) => {
        if (over) return closeStream(s); // stopped, or replaced, while it was opening
        stream = s;
        setSrc(s.url);
      },
      (e: unknown) => {
        if (!over) fail((e as SourceError).message);
      },
    );
    return () => {
      over = true;
      setSrc(null);
      if (stream) closeStream(stream);
    };
  }, [origin]);

  return { src, error, fail };
}
