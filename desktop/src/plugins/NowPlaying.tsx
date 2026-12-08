import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getServices } from "./services";

/** What the player is doing. The in-memory player plays nothing yet: the state and the events are real. */
export function NowPlaying() {
  const [state, setState] = useState(() => getServices().player.state());
  useEffect(() => {
    const { player } = getServices();
    setState(player.state());
    return player.subscribe(() => setState(player.state()));
  }, []);

  if (state.status === "stopped") return null;
  const { player } = getServices();
  return (
    <section aria-label="Lecture en cours" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 text-card-foreground">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{state.title}</p>
        <p className="text-sm text-muted-foreground">{state.status === "playing" ? "En lecture" : "En pause"} (lecteur simulé)</p>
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
    </section>
  );
}
