import { useCallback, useState } from "react";
import { HashRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import ProfilePages from "../pages/profiles/ProfilePages";
import Home from "../pages/home/Home";
import Settings from "../pages/settings/Settings";
import Watch from "../pages/watch/Watch";
import NotFound from "../pages/NotFound";
import MediaCenter from "../MediaCenter";
import { useT } from "@/preferences/context";
import type { Profile } from "@/types/profile";

export const ROUTES = {
    PROFILES: "/profiles",
    HOME: "/home",
    SETTINGS: "/settings",
    SOURCES: "/sources",
    WATCH: "/watch/:sourceId/:mediaId",
} as const;

export const watchPath = (sourceId: string, mediaId: string) =>
    `/watch/${encodeURIComponent(sourceId)}/${encodeURIComponent(mediaId)}`;

type WatchState = { title?: string; fromStart?: boolean } | null;

const PROFILE_KEY = "dokkodi.activeProfile";

/** The profile chosen for this session: survives a reload, not a restart. */
function useActiveProfile() {
    const [profile, setProfile] = useState<Profile | null>(() => {
        try {
            return JSON.parse(sessionStorage.getItem(PROFILE_KEY) ?? "null") as Profile | null;
        } catch {
            return null;
        }
    });
    const select = useCallback((p: Profile | null) => {
        if (p) sessionStorage.setItem(PROFILE_KEY, JSON.stringify(p));
        else sessionStorage.removeItem(PROFILE_KEY);
        setProfile(p);
    }, []);
    return [profile, select] as const;
}

function WatchRoute({ profile }: { profile: Profile }) {
    const navigate = useNavigate();
    const { sourceId = "", mediaId = "" } = useParams();
    const state = useLocation().state as WatchState;
    const back = useCallback(() => navigate(ROUTES.HOME), [navigate]);
    return (
        <Watch
            key={`${sourceId}/${mediaId}`}
            profileId={profile.id}
            sourceId={sourceId}
            mediaId={mediaId}
            title={state?.title}
            fromStart={state?.fromStart}
            onBack={back}
        />
    );
}

/** The sources, extensions and pairing panels, until each gets its own page. */
function SourcesRoute() {
    const navigate = useNavigate();
    const t = useT();
    return (
        <>
            <div className="mx-auto flex max-w-4xl px-6 pt-4">
                <button type="button" className="flex items-center gap-2 text-sm underline" onClick={() => navigate(ROUTES.HOME)}>
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    {t("nav.back")}
                </button>
            </div>
            <MediaCenter />
        </>
    );
}

function AppRoutes() {
    const navigate = useNavigate();
    const [profile, setProfile] = useActiveProfile();

    return (
        <Routes>
            <Route path="/" element={<Navigate to={profile ? ROUTES.HOME : ROUTES.PROFILES} replace />} />

            <Route
                path={ROUTES.PROFILES}
                element={
                    <ProfilePages
                        onSelectProfile={(p) => {
                            setProfile(p);
                            navigate(ROUTES.HOME);
                        }}
                    />
                }
            />

            <Route
                path={ROUTES.HOME}
                element={
                    profile ? (
                        <Home
                            profile={profile}
                            onPlay={(item, { fromStart }) =>
                                navigate(watchPath(item.sourceId, item.mediaId), {
                                    state: { title: item.title, fromStart } satisfies WatchState,
                                })
                            }
                            onChangeProfile={() => {
                                setProfile(null);
                                navigate(ROUTES.PROFILES);
                            }}
                            onOpenSettings={() => navigate(ROUTES.SETTINGS)}
                            onOpenSources={() => navigate(ROUTES.SOURCES)}
                        />
                    ) : (
                        <Navigate to={ROUTES.PROFILES} replace />
                    )
                }
            />

            <Route
                path={ROUTES.WATCH}
                element={profile ? <WatchRoute profile={profile} /> : <Navigate to={ROUTES.PROFILES} replace />}
            />

            <Route
                path={ROUTES.SETTINGS}
                element={<Settings onBack={() => navigate(profile ? ROUTES.HOME : ROUTES.PROFILES)} />}
            />

            <Route path={ROUTES.SOURCES} element={<SourcesRoute />} />

            <Route path="*" element={<NotFound />} />
        </Routes>
    );
}

export default function AppRouter() {
    return (
        <HashRouter>
            <AppRoutes />
        </HashRouter>
    );
}
