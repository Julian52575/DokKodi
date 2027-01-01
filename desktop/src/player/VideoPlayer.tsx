import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getServices, usePlayerState } from "@/plugins/services";
import {
  addSource,
  captionsUrl,
  listMedia,
  listSources,
  mediaBase,
  removeSource,
  restoreSources,
  SourceError,
  type MediaEntry,
  type MediaSource,
} from "./mediaSources";

/** The dev NAS (`just nas-up`). */
const DEFAULT_ADDRESS = "http://127.0.0.1:8200";

const message = (e: unknown) => (e instanceof SourceError ? e.message : "Erreur inattendue.");

/** Media sources the user adds (a NAS's DLNA server), and their catalog. Playing one is the player's job (`NowPlaying`). */
export function VideoPlayer() {
  const [base, setBase] = useState<string | null>(null);
  const [sources, setSources] = useState<MediaSource[]>([]);
  const [address, setAddress] = useState(DEFAULT_ADDRESS);
  const [adding, setAdding] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [selected, setSelected] = useState<MediaSource | null>(null);
  const [media, setMedia] = useState<MediaEntry[] | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const { origin } = usePlayerState();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const b = await mediaBase();
        const { sources: restored, failed } = await restoreSources();
        if (cancelled) return;
        setBase(b);
        setSources(restored);
        if (failed.length > 0) {
          setFeedback({ ok: false, text: failed.map((f) => `${f.address} : ${f.error.message}`).join("\n") });
        }
      } catch (e) {
        if (!cancelled) setFeedback({ ok: false, text: message(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function select(source: MediaSource) {
    setSelected(source);
    setMedia(null);
    setMediaError(null);
    try {
      setMedia(await listMedia(source.id));
    } catch (e) {
      setMediaError(message(e));
    }
  }

  async function add() {
    setAdding(true);
    setFeedback(null);
    try {
      const source = await addSource(address);
      setSources((s) => [...s, source]);
      setAddress("");
      setFeedback({ ok: true, text: `« ${source.name} » ajouté : serveur DLNA valide, ${source.mediaCount} média(s).` });
      void select(source);
    } catch (e) {
      setFeedback({ ok: false, text: message(e) });
      // The server has it, so the list here is stale: show it again.
      if (e instanceof SourceError && e.code === "already_added") setSources(await listSources().catch(() => sources));
    } finally {
      setAdding(false);
    }
  }

  async function remove(source: MediaSource) {
    if (origin?.kind === "nas" && origin.sourceId === source.id) getServices().player.stop();
    await removeSource(source).catch(() => undefined);
    setSources((s) => s.filter((x) => x.id !== source.id));
    if (selected?.id === source.id) {
      setSelected(null);
      setMedia(null);
    }
  }

  const feedbackLine =
    feedback &&
    (feedback.ok ? (
      <output className="block whitespace-pre-line text-sm">{feedback.text}</output>
    ) : (
      <p role="alert" className="whitespace-pre-line text-sm text-destructive">
        {feedback.text}
      </p>
    ));
  const isPlaying = (source: MediaSource, m: MediaEntry) =>
    origin?.kind === "nas" && origin.sourceId === source.id && origin.mediaId === m.id;
  // Nothing to add sources to until the media server answers.
  if (!base) return feedbackLine;

  const play = (source: MediaSource, m: MediaEntry) =>
    getServices().player.play({
      title: m.title,
      origin: { kind: "nas", sourceId: source.id, mediaId: m.id },
      captions: m.captions ? captionsUrl(base, source.id, m.id) : undefined,
    });

  return (
    <section aria-label="Lecteur vidéo" className="flex flex-col gap-3 rounded-xl border bg-card p-3 text-card-foreground">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label className="flex-1">
          <span className="sr-only">Adresse du serveur de médias</span>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Adresse du NAS (DLNA), ex. http://192.168.1.20:8200"
            className="h-11 w-full rounded-lg border bg-background px-3 outline-none focus-visible:ring-4 focus-visible:ring-ring"
          />
        </label>
        <Button type="submit" disabled={adding || !address.trim()}>
          {adding ? "Vérification…" : "Ajouter la source"}
        </Button>
      </form>

      <div aria-live="polite">{feedbackLine}</div>

      {sources.length > 0 && (
        <ul aria-label="Sources" className="flex flex-wrap gap-2">
          {sources.map((s) => (
            <li key={s.id} className="flex items-center gap-1">
              <Button variant={selected?.id === s.id ? "default" : "outline"} onClick={() => void select(s)}>
                {s.name}
              </Button>
              <Button variant="ghost" aria-label={`Retirer ${s.name}`} onClick={() => void remove(s)}>
                ✕
              </Button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <div aria-label={`Médias de ${selected.name}`} className="flex flex-col gap-2">
          {mediaError && <p role="alert" className="text-sm text-destructive">{mediaError}</p>}
          {!media && !mediaError && <p className="text-sm text-muted-foreground">Chargement du catalogue…</p>}
          {media?.length === 0 && <p className="text-sm text-muted-foreground">Aucun média sur cette source.</p>}
          {media && media.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {media.map((m) => (
                <li key={m.id}>
                  <Button variant={isPlaying(selected, m) ? "default" : "outline"} onClick={() => play(selected, m)} title={m.mime}>
                    {m.title}
                    <span className="text-xs text-muted-foreground">{m.mime.split("/")[1]}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
