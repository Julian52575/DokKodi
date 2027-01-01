import { useEffect, useRef } from "react";
import { getServices } from "@/plugins/services";

type Props = { src: string; captions?: string; onError?: () => void };

/** Below this, a `seeking` event is the echo of a seek the player already knows. */
const SEEK_ECHO_SECONDS = 1;

/** Plays one stream in step with the player service, with its captions on from the start. */
export function MediaPlayer({ src, captions, onError }: Readonly<Props>) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current!;
    const { player } = getServices();
    const start = () =>
      video.play().catch((e: unknown) => {
        // The webview wants a click first: say that it is paused.
        if (e instanceof DOMException && e.name === "NotAllowedError") player.pause();
      });

    // Removed on cleanup: a <video> taken off the page still fires `pause`, which would pause the next one.
    const stop = new AbortController();
    const on = (type: string, fn: () => void) => video.addEventListener(type, fn, { signal: stop.signal });
    on("play", () => player.resume());
    on("pause", () => {
      if (!video.ended) player.pause(); // the end fires `pause` then `ended`
    });
    on("ended", () => player.ended());
    on("timeupdate", () => player.progress(video.currentTime));
    on("seeking", () => {
      if (Math.abs(video.currentTime - player.state().position) > SEEK_ECHO_SECONDS) player.seek(video.currentTime);
    });

    const unsubscribe = player.subscribe(({ kind, position }) => {
      if (kind === "pause" && !video.paused) video.pause();
      if (kind === "resume" && video.paused) void start();
      if (kind === "seek" && Math.abs(video.currentTime - position) > 0.01) video.currentTime = position;
    });

    // It may have been paused or moved while the stream was opening.
    const { status, position } = player.state();
    if (position > 0) video.currentTime = position;
    if (status === "playing") void start();
    return () => {
      stop.abort();
      unsubscribe();
    };
  }, []);

  // WebKitGTK ignores the track's `default` attribute, then disables the track again, at no fixed
  // moment, when it finds the ones embedded in the file. So its changes are undone until the user
  // touches the player: from then on, a change is their choice.
  useEffect(() => {
    const video = ref.current!;
    const track = video.querySelector("track")?.track;
    if (!captions || !track) return;
    const show = () => {
      if (track.mode !== "showing") track.mode = "showing";
    };
    const stop = new AbortController();
    const letUserChoose = () => stop.abort();
    video.textTracks.addEventListener("change", show, { signal: stop.signal });
    video.addEventListener("pointerdown", letUserChoose, { signal: stop.signal });
    video.addEventListener("keydown", letUserChoose, { signal: stop.signal });
    show();
    return () => stop.abort();
  }, [captions]);

  return (
    // crossOrigin: a <track> from another origin (the media server) is refused without it.
    <video ref={ref} src={src} crossOrigin="anonymous" controls onError={onError} className="w-full rounded-lg bg-black">
      {/* always there, so that the menu says when a media has no captions */}
      <track kind="captions" label={captions ? "Sous-titres" : "Aucun sous-titre"} src={captions} default={!!captions} />
    </video>
  );
}
