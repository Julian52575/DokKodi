import { useEffect, useRef } from "react";

type Props = { src: string; captions?: string };

/** Plays one media, with its captions on from the start. */
export function MediaPlayer({ src, captions }: Readonly<Props>) {
  const ref = useRef<HTMLVideoElement>(null);

  // WebKitGTK ignores the track's `default` attribute, then disables the track again, at no fixed
  // moment, when it finds the ones embedded in the file. So its changes are undone until the user
  // touches the player: from then on, a change is their choice.
  useEffect(() => {
    const video = ref.current!;
    const track = video.querySelector("track")?.track;
    if (!track) return;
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
    <video ref={ref} src={src} crossOrigin="anonymous" controls autoPlay className="w-full rounded-lg bg-black">
      {captions && <track kind="captions" label="Sous-titres" src={captions} default />}
    </video>
  );
}
