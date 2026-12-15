import { useEffect, useMemo, useRef, useState } from "react";
import { HardDrive, Search, Settings, TriangleAlert, X } from "lucide-react";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { errorMessage } from "@/i18n/messages";
import { handleArrowKeys } from "@/lib/spatialNavigation";
import { usePreferences } from "@/preferences/context";
import type { VideoItem } from "@/services/api/library";
import type { WatchProgress } from "@/services/api/progress";
import type { Profile } from "@/types/profile";
import { EmptyState, ErrorState, HeroBanner, LoadingState, MediaRow, type PlayOptions } from "./components";
import { normalize } from "./format";
import { useHomeData } from "./useHomeData";
import "@/styles/dokkodi.css";
import "./Home.css";

export type HomeProps = {
  profile: Profile | null;
  onPlay: (item: VideoItem, options: PlayOptions) => void;
  onChangeProfile: () => void;
  onOpenSettings: () => void;
  onOpenSources: () => void;
};

/** The home screen: a featured banner, then carousels to pick the video to watch. */
export default function Home({ profile, onPlay, onChangeProfile, onOpenSettings, onOpenSources }: HomeProps) {
  const { preferences, t } = usePreferences();
  const { data, reload } = useHomeData(profile?.id ?? "default");
  const [query, setQuery] = useState("");
  const [warningsHidden, setWarningsHidden] = useState(false);
  const playRef = useRef<HTMLButtonElement>(null);

  const view = useMemo(() => {
    if (data.status !== "ready") return null;
    const all = data.library.sources.flatMap((s) => s.items);
    const byKey = new Map(all.map((i) => [i.key, i]));
    const progress = new Map<string, WatchProgress>(data.progress.filter((p) => byKey.has(p.key)).map((p) => [p.key, p]));
    const continueItems = [...progress.values()].map((p) => byKey.get(p.key)!);
    const featured = continueItems[0] ?? all[0];
    return { all, progress, continueItems, featured };
  }, [data]);

  // A remote has no mouse: start with the focus on the main action.
  const ready = data.status === "ready";
  useEffect(() => {
    if (ready && (document.activeElement === document.body || document.activeElement === null)) playRef.current?.focus();
  }, [ready]);

  const trimmed = query.trim();
  const results = view && trimmed ? view.all.filter((i) => normalize(i.title).includes(normalize(trimmed))) : null;

  return (
    <div className="dk-page dk-home">
      <header className="dk-topbar">
        <div className="dk-logo">
          <span className="dk-logo__symbol" aria-hidden="true">
            D
          </span>
          <span className="dk-logo__name">
            Dok<span>Kodi</span>
          </span>
        </div>

        <form role="search" className="dk-search" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="dk-search-input" className="dk-sr-only">
            {t("home.searchLabel")}
          </label>
          <Search aria-hidden="true" className="dk-search__icon" />
          <input
            id="dk-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
            placeholder={t("home.searchPlaceholder")}
            autoComplete="off"
            disabled={!view}
          />
          {query && (
            <button type="button" className="dk-search__clear" aria-label={t("home.clearSearch")} onClick={() => setQuery("")}>
              <X aria-hidden="true" />
            </button>
          )}
        </form>

        <nav aria-label={t("nav.main")} className="dk-topbar__actions">
          <button type="button" className="dk-btn dk-btn--ghost" onClick={onOpenSources}>
            <HardDrive aria-hidden="true" />
            <span className="dk-topbar__label">{t("nav.sources")}</span>
          </button>
          <button type="button" className="dk-btn dk-btn--ghost dk-btn--icon" onClick={onOpenSettings} aria-label={t("nav.settings")} title={t("nav.settings")}>
            <Settings aria-hidden="true" />
          </button>
          {profile && (
            <button type="button" className="dk-profile-chip" onClick={onChangeProfile} aria-label={`${t("nav.changeProfile")} (${profile.name})`} title={t("nav.changeProfile")}>
              <ProfileAvatar name={profile.name} color={profile.color} image={profile.image} className="dk-profile-chip__avatar" />
              <span className="dk-profile-chip__name">{t("home.greeting", { name: profile.name })}</span>
              {profile.isChild && <span className="dk-profile-chip__badge">{t("home.childBadge")}</span>}
            </button>
          )}
        </nav>
      </header>

      <main className="dk-home__main" aria-busy={data.status === "loading"} onKeyDown={(e) => handleArrowKeys(e, { smooth: !preferences.reduceMotion })}>
        <h1 className="dk-sr-only">{t("home.title")}</h1>

        {data.status === "loading" && <LoadingState />}
        {data.status === "error" && <ErrorState error={data.error} onRetry={reload} />}

        {data.status === "ready" && view && (
          <>
            {data.library.failures.length > 0 && !warningsHidden && (
              <div className="dk-alert dk-home__warning" role="alert">
                <TriangleAlert aria-hidden="true" />
                <div>
                  <p>{t("home.partial")}</p>
                  <ul>
                    {data.library.failures.map((f) => (
                      <li key={f.source}>
                        <strong>{f.source}</strong> — {errorMessage(t, f.error)}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="dk-home__warning-actions">
                  <button type="button" className="dk-btn dk-btn--ghost" onClick={reload}>
                    {t("home.retry")}
                  </button>
                  <button type="button" className="dk-btn dk-btn--ghost" onClick={() => setWarningsHidden(true)}>
                    {t("home.dismiss")}
                  </button>
                </div>
              </div>
            )}

            {view.all.length === 0 ? (
              <EmptyState onAddSource={onOpenSources} />
            ) : results ? (
              results.length > 0 ? (
                <MediaRow title={t("home.rows.results", { query: trimmed })} items={results} progress={view.progress} onPlay={onPlay} />
              ) : (
                <p className="dk-home__no-results" role="status">
                  {t("home.noResults", { query: trimmed })}
                </p>
              )
            ) : (
              <>
                <HeroBanner item={view.featured} progress={view.progress.get(view.featured.key) ?? null} onPlay={onPlay} playRef={playRef} />
                {view.continueItems.length > 0 && <MediaRow title={t("home.rows.continue")} items={view.continueItems} progress={view.progress} onPlay={onPlay} />}
                {data.library.sources
                  .filter((s) => s.items.length > 0)
                  .map((s) => (
                    <MediaRow key={s.id} title={t("home.rows.source", { name: s.name })} items={s.items} progress={view.progress} onPlay={onPlay} />
                  ))}
                <p className="dk-home__hint">{t("home.hint")}</p>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
