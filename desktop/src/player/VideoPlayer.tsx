import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";

type Subtitle = { id: string; lang: string; label: string };
export type MediaEntry = { id: string; title: string; subtitles: Subtitle[] };

/** Plays the media server's files: WebKitGTK cannot play video from asset:// URLs. */
export function VideoPlayer() {
  const [base, setBase] = useState<string | null>(null);
  const [media, setMedia] = useState<MediaEntry[]>([]);
  const [current, setCurrent] = useState<MediaEntry | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const info = await invoke<{ mediaPort: number } | null>("server_info");
        if (!info) throw new Error("serveur non démarré");
        const url = `http://127.0.0.1:${info.mediaPort}/media`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const list = (await res.json()) as MediaEntry[];
        if (cancelled) return;
        setBase(url);
        setMedia(list);
      } catch {
        if (!cancelled) setError("Impossible de contacter le serveur de médias.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p role="alert">{error}</p>;
  if (!base) return null;

  return (
    <section aria-label="Lecteur vidéo" className="flex flex-col gap-3 rounded-xl border bg-card p-3 text-card-foreground">
      {current && (
        // key: a new <video> per media, so the old one's tracks and buffer are dropped.
        // crossOrigin: the subtitles come from another origin and need CORS to load.
        <video key={current.id} src={`${base}/${current.id}`} controls autoPlay crossOrigin="anonymous" className="w-full rounded-lg bg-black">
          {current.subtitles.map((s) => (
            <track key={s.id} kind="subtitles" src={`${base}/${s.id}`} srcLang={s.lang} label={s.label} />
          ))}
        </video>
      )}
      <ul className="flex flex-wrap gap-2">
        {media.map((m) => (
          <li key={m.id}>
            <Button variant={current?.id === m.id ? "default" : "outline"} onClick={() => setCurrent(m)}>
              {m.title}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
