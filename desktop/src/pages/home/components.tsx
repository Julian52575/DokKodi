import { useId, type CSSProperties, type Ref } from "react";
import { Film, Play, RefreshCw, RotateCcw, TriangleAlert } from "lucide-react";
import { errorMessage } from "@/i18n/messages";
import { useT } from "@/preferences/context";
import type { ApiError } from "@/services/api/errors";
import type { VideoItem } from "@/services/api/library";
import type { WatchProgress } from "@/services/api/progress";
import { formatTime, initials, percent, posterBackground } from "./format";

export type PlayOptions = { fromStart: boolean };
type OnPlay = (item: VideoItem, options: PlayOptions) => void;

const posterStyle = (item: VideoItem) => ({ "--dk-poster": posterBackground(item.title) }) as CSSProperties;

function ProgressBar({ progress, label }: { progress: WatchProgress; label: string }) {
  const value = percent(progress.position, progress.duration);
  return (
    <div className="dk-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <span style={{ width: `${value}%` }} />
    </div>
  );
}

/** The "Featured / In progress" banner: the upper third of the screen, resumes the last video. */
export function HeroBanner({ item, progress, onPlay, playRef }: { item: VideoItem; progress: WatchProgress | null; onPlay: OnPlay; playRef?: Ref<HTMLButtonElement> }) {
  const t = useT();
  const titleId = useId();
  return (
    <section className="dk-hero" aria-labelledby={titleId} data-nav-row>
      <div className="dk-hero__backdrop" style={posterStyle(item)} aria-hidden="true">
        {item.backdropUrl && <img src={item.backdropUrl} alt="" />}
      </div>
      <div className="dk-hero__content">
        <p className="dk-hero__eyebrow">{progress ? t("home.inProgress") : t("home.featured")}</p>
        <h2 id={titleId} className="dk-hero__title">
          {item.title}
        </h2>
        <p className="dk-hero__meta">
          <span className="dk-tag">{item.format}</span>
          <span>{item.sourceName}</span>
          {item.year != null && <span>{item.year}</span>}
          {!!item.durationSeconds && <span>{formatTime(item.durationSeconds)}</span>}
        </p>
        {item.synopsis && <p className="dk-hero__synopsis">{item.synopsis}</p>}
        {progress && (
          <div className="dk-hero__progress">
            <ProgressBar progress={progress} label={t("card.watched", { percent: percent(progress.position, progress.duration) })} />
            <span>{t("home.resumeAt", { time: formatTime(progress.position) })}</span>
          </div>
        )}
        <div className="dk-hero__actions">
          <button ref={playRef} type="button" className="dk-btn dk-btn--primary dk-btn--large" data-nav-item onClick={() => onPlay(item, { fromStart: false })}>
            <Play aria-hidden="true" fill="currentColor" />
            {progress ? t("home.resume") : t("home.play")}
          </button>
          {progress && (
            <button type="button" className="dk-btn dk-btn--large" data-nav-item onClick={() => onPlay(item, { fromStart: true })}>
              <RotateCcw aria-hidden="true" />
              {t("home.startOver")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function MediaCard({ item, progress, onPlay }: { item: VideoItem; progress?: WatchProgress; onPlay: OnPlay }) {
  const t = useT();
  const watched = progress ? t("card.watched", { percent: percent(progress.position, progress.duration) }) : null;
  const label = t("card.label", { title: item.title, format: item.format, source: item.sourceName });
  return (
    <button type="button" className="dk-card" data-nav-item aria-label={watched ? `${label}, ${watched}` : label} onClick={() => onPlay(item, { fromStart: false })}>
      <span className="dk-card__poster" style={posterStyle(item)}>
        {item.posterUrl ? (
          <img src={item.posterUrl} alt="" loading="lazy" />
        ) : (
          <span className="dk-card__initials" aria-hidden="true">
            {initials(item.title)}
          </span>
        )}
        <span className="dk-tag dk-card__format" aria-hidden="true">
          {item.format}
        </span>
        {progress && (
          <span className="dk-card__progress" aria-hidden="true">
            <span style={{ width: `${percent(progress.position, progress.duration)}%` }} />
          </span>
        )}
      </span>
      <span className="dk-card__title" aria-hidden="true">
        {item.title}
      </span>
      <span className="dk-card__meta" aria-hidden="true">
        {watched ?? item.sourceName}
      </span>
    </button>
  );
}

/** A horizontal carousel. */
export function MediaRow({ title, items, progress, onPlay }: { title: string; items: VideoItem[]; progress: Map<string, WatchProgress>; onPlay: OnPlay }) {
  const titleId = useId();
  return (
    <section className="dk-row" aria-labelledby={titleId}>
      <h2 id={titleId} className="dk-row__title">
        {title}
      </h2>
      <ul className="dk-row__list" data-nav-row>
        {items.map((item) => (
          <li key={item.key}>
            <MediaCard item={item} progress={progress.get(item.key)} onPlay={onPlay} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LoadingState() {
  const t = useT();
  return (
    <div className="dk-loading">
      <p role="status" className="dk-sr-only">
        {t("home.loading")}
      </p>
      <div className="dk-skeleton dk-skeleton--hero" aria-hidden="true" />
      {[0, 1].map((row) => (
        <div key={row} className="dk-skeleton-row" aria-hidden="true">
          <div className="dk-skeleton dk-skeleton--title" />
          <div className="dk-skeleton-row__cards">
            {[0, 1, 2, 3, 4].map((c) => (
              <div key={c} className="dk-skeleton dk-skeleton--card" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const t = useT();
  return (
    <div className="dk-state">
      <div className="dk-alert" role="alert">
        <TriangleAlert aria-hidden="true" />
        <div>
          <p className="dk-state__title">{t("home.error.title")}</p>
          <p>{errorMessage(t, error)}</p>
        </div>
      </div>
      <button type="button" className="dk-btn dk-btn--primary" onClick={onRetry} autoFocus>
        <RefreshCw aria-hidden="true" />
        {t("home.retry")}
      </button>
    </div>
  );
}

export function EmptyState({ onAddSource }: { onAddSource: () => void }) {
  const t = useT();
  return (
    <div className="dk-state dk-state--empty">
      <Film aria-hidden="true" className="dk-state__icon" />
      <h2 className="dk-state__title">{t("home.empty.title")}</h2>
      <p>{t("home.empty.body")}</p>
      <button type="button" className="dk-btn dk-btn--primary" onClick={onAddSource} autoFocus>
        {t("home.empty.action")}
      </button>
    </div>
  );
}
