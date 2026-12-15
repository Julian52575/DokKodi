import { useEffect, useState } from "react";
import { ApiError, toApiError } from "@/services/api/errors";
import { getVideoLibrary, type VideoLibrary } from "@/services/api/library";
import { listProgress, type WatchProgress } from "@/services/api/progress";

export type HomeData =
  | { status: "loading" }
  | { status: "error"; error: ApiError }
  | { status: "ready"; library: VideoLibrary; progress: WatchProgress[] };

/** The library and the profile's progress; `reload` asks again (after an error). */
export function useHomeData(profileId: string) {
  const [data, setData] = useState<HomeData>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setData({ status: "loading" });
    Promise.all([getVideoLibrary(controller.signal), listProgress(profileId)]).then(
      ([library, progress]) => {
        if (!controller.signal.aborted) setData({ status: "ready", library, progress });
      },
      (e: unknown) => {
        if (!controller.signal.aborted) setData({ status: "error", error: toApiError(e) });
      },
    );
    return () => controller.abort();
  }, [profileId, attempt]);

  return { data, reload: () => setAttempt((a) => a + 1) };
}
