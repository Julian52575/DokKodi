import { Button } from "@/components/ui/button";
import { MediaPlayer } from "@/player/MediaPlayer";
import { useStream } from "@/player/stream";
import { getServices, usePlayerState } from "./services";

const UNREADABLE = "Lecture impossible : format non pris en charge ou flux interrompu.";

/** The app's only player: whatever is played, from a NAS or a plugin, is shown here. */
export function NowPlaying() {
  const state = usePlayerState();
  const { src, error, fail } = useStream(state.origin);

  if (state.status === "stopped") {
    return (
      error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )
    );
  }
  const { player } = getServices();
  return (
    <section aria-label="Lecture en cours" className="flex flex-col gap-3 rounded-xl border bg-card p-3 text-card-foreground">
      {src ? (
        // key: a new <video> per stream, so the old one's buffer is dropped.
        <MediaPlayer key={src} src={src} captions={state.captions} onError={() => fail(UNREADABLE)} />
      ) : (
        <p className="text-sm text-muted-foreground">Ouverture du flux…</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{state.title}</p>
          <p className="text-sm text-muted-foreground">{state.status === "playing" ? "En lecture" : "En pause"}</p>
        </div>
        {state.status === "playing" ? (
          <Button variant="outline" onClick={() => player.pause()}>
            Pause
          </Button>
        ) : (
          <Button variant="outline" onClick={() => player.resume()}>
            Reprendre
          </Button>
        )}
        <Button variant="outline" onClick={() => player.stop()}>
          Arrêter
        </Button>
      </div>
    </section>
  );
}
