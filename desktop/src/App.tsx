import { useState } from "react";
import { PermissionDialog } from "./plugins/PermissionDialog";
import { NowPlaying } from "./plugins/NowPlaying";
import { PluginsPanel } from "./plugins/PluginsPanel";
import { SettingsDialog } from "./plugins/SettingsDialog";
import { SourcesPanel } from "./plugins/SourcesPanel";
import { Slot } from "./plugins/ui/Slot";
import { usePlugins } from "./plugins/usePlugins";
import { PairingQRCode } from "@/components/PairingQRCode";
import { withKeys } from "@/lib/keys";
import { useRemoteControl } from "@/lib/remote";
import { VideoPlayer } from "./player/VideoPlayer";

// The active theme chooses how many columns the home screen has.
const HOME_COLUMNS = {
  grid: "grid grid-cols-1 gap-3 sm:grid-cols-2",
  list: "grid grid-cols-1 gap-3",
  wide: "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3",
};

const SECTIONS = {
  videos: "Vidéos",
  extensions: "Extensions et appairage",
} as const;
type Section = keyof typeof SECTIONS;

export default function App() {
  const plugins = usePlugins();
  const [section, setSection] = useState<Section>("videos");
  useRemoteControl(() => setSection("videos"));

  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col gap-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <Slot name="header.left" className="flex items-center gap-3" />
        <h1 className="text-3xl font-bold">DokKodi</h1>
        <Slot name="header.right" className="flex items-center gap-3" />
      </header>

      <div role="status" aria-live="polite">
        {plugins.errors.length > 0 && (
          <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
            {withKeys(plugins.errors, (e) => e).map(({ key, item }) => (
              <p key={key}>{item}</p>
            ))}
            <button className="text-sm underline" onClick={plugins.clearErrors}>
              Masquer les messages
            </button>
          </div>
        )}
      </div>

      <nav aria-label="Sections" className="flex gap-2 border-b">
        {(Object.keys(SECTIONS) as Section[]).map((s) => (
          <button
            key={s}
            aria-current={section === s ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 ${section === s ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}
            onClick={() => setSection(s)}
          >
            {SECTIONS[s]}
          </button>
        ))}
      </nav>

      {/* hidden, not unmounted: the player keeps playing and the panels keep their state across sections */}
      <main className="flex flex-1 flex-col gap-6">
        <div hidden={section !== "videos"} className="flex flex-col gap-6">
          <Slot name="home.top" className="flex flex-col gap-3" />
          <Slot
            name="home.main"
            className={HOME_COLUMNS[plugins.activeTheme?.homeLayout ?? "grid"]}
          />
          <Slot name="home.bottom" className="flex flex-col gap-3" />
          <VideoPlayer />
          <NowPlaying />
          <SourcesPanel installed={plugins.installed} />
        </div>
        <div hidden={section !== "extensions"} className="flex flex-col gap-6">
          <PluginsPanel plugins={plugins} />
          <PairingQRCode />
        </div>
      </main>

      <footer>
        <Slot name="footer" className="flex flex-wrap items-center gap-3" />
      </footer>

      {plugins.pending && (
        <PermissionDialog
          manifest={plugins.pending}
          onAccept={() => void plugins.approve()}
          onRefuse={plugins.refuse}
        />
      )}
      {plugins.editing && (
        <SettingsDialog
          manifest={plugins.editing}
          onSave={(values) =>
            void plugins.saveSettings(plugins.editing!, values)
          }
          onClose={() => plugins.editSettings(null)}
        />
      )}
    </div>
  );
}
