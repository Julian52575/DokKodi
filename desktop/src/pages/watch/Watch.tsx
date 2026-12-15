import { useEffect, useRef, useState } from "react";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { errorMessage } from "@/i18n/messages";
import { useT } from "@/preferences/context";
import { toApiError, type ApiError } from "@/services/api/errors";
import { itemKey, streamUrl } from "@/services/api/library";
import { getProgress, saveProgress } from "@/services/api/progress";
import "@/styles/dokkodi.css";
import "./Watch.css";

export type WatchProps = {
  profileId: string;
  sourceId: string;
  mediaId: string;
  /** Shown above the player; the id stands in when the page is opened without it. */
  title?: string;
  /** Ignore the saved position. */
  fromStart?: boolean;
  onBack: () => void;
};

/** How often the position is saved while playing. */
const SAVE_EVERY_S = 5;

/** Plays one video full screen and remembers where the profile stops. */
export default function Watch({ profileId, sourceId, mediaId, title, fromStart = false, onBack }: WatchProps) {
  const t = useT();
  // Kept after unmount (a plain ref is cleared first), so leaving the page can still save.
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [startAt, setStartAt] = useState(0);
  const [error, setError] = useState<ApiError | "playback" | null>(null);
  const lastSaved = useRef(0);
  const key = itemKey(sourceId, mediaId);
  const name = title ?? mediaId;

  useEffect(() => {
    let cancelled = false;
    Promise.all([streamUrl(sourceId, mediaId), fromStart ? null : getProgress(profileId, key)]).then(
      ([url, progress]) => {
        if (cancelled) return;
        setStartAt(progress?.position ?? 0);
        setSrc(url);
      },
      (e: unknown) => {
        if (!cancelled) setError(toApiError(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sourceId, mediaId, profileId, key, fromStart]);

  const save = () => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    lastSaved.current = v.currentTime;
    void saveProgress(profileId, { key, sourceId, mediaId, title: name, position: v.currentTime, duration: v.duration });
  };
  // Leaving the page saves where the video was.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => () => saveRef.current(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  return (
    <div className="dk-page dk-watch">
      <header className="dk-watch__bar">
        <button type="button" className="dk-btn dk-btn--ghost" onClick={onBack} autoFocus={!!error}>
          <ArrowLeft aria-hidden="true" />
          {t("watch.back")}
        </button>
        <h1 className="dk-watch__title">{name}</h1>
      </header>

      <main className="dk-watch__stage">
        {error ? (
          <div className="dk-alert" role="alert">
            <TriangleAlert aria-hidden="true" />
            <p>
              {t("watch.error")} {error !== "playback" && errorMessage(t, error)}
            </p>
          </div>
        ) : src ? (
          <video
            ref={(el) => {
              if (el) videoRef.current = el;
            }}
            src={src}
            controls
            autoPlay
            aria-label={`${t("watch.player")} — ${name}`}
            className="dk-watch__video"
            onLoadedMetadata={(e) => {
              if (startAt > 0 && startAt < e.currentTarget.duration) e.currentTarget.currentTime = startAt;
            }}
            onTimeUpdate={(e) => {
              if (Math.abs(e.currentTarget.currentTime - lastSaved.current) >= SAVE_EVERY_S) save();
            }}
            onPause={save}
            onEnded={save}
            onError={() => setError("playback")}
          />
        ) : (
          <p role="status" className="dk-watch__loading">
            {t("watch.loading")}
          </p>
        )}
      </main>
    </div>
  );
}
