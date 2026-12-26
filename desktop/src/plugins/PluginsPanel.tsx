import { Button } from "@/components/ui/button";
import { statusOf, type Status } from "./loader";
import type { usePlugins } from "./usePlugins";

const STATUS_LABEL: Record<Status, string> = {
  running: "Active",
  "needs-approval": "À activer (permissions à accepter)",
  stopped: "Arrêtée",
};
const TYPE_LABEL = { widget: "Widget", source: "Source de contenus", metadata: "Métadonnées", theme: "Thème" } as const;

/** What the catalog button does, given the version already installed (if any). */
function catalogAction(installed: string | undefined, offered: string) {
  if (installed === undefined) return "Installer";
  return installed === offered ? "Installée" : "Mettre à jour";
}

type Props = { plugins: ReturnType<typeof usePlugins> };

export function PluginsPanel({ plugins: p }: Readonly<Props>) {
  const extensions = p.installed.filter((x) => x.manifest.type !== "theme");
  const themes = p.installed.filter((x) => x.manifest.type === "theme");

  return (
    <section aria-labelledby="plugins-title" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="plugins-title" className="text-xl font-semibold">
          Extensions
        </h2>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void p.browseCatalog()}>
            Parcourir un catalogue…
          </Button>
          <Button onClick={() => void p.install()}>Installer une extension…</Button>
        </div>
      </div>

      {p.catalog && (
        <section className="space-y-2 rounded-xl border p-3" aria-label="Catalogue">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">Catalogue ({p.catalog.length})</h3>
            <Button variant="ghost" onClick={p.closeCatalog}>
              Fermer le catalogue
            </Button>
          </div>
          {p.catalog.length === 0 && <p className="text-muted-foreground">Aucune extension (.epkg) dans ce dossier.</p>}
          <ul className="space-y-2">
            {p.catalog.map((e) => {
              const have = p.installed.find((x) => x.manifest.id === e.manifest.id);
              const action = catalogAction(have?.manifest.version, e.manifest.version);
              return (
                <li key={e.path} className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {e.manifest.name} <span className="text-sm text-muted-foreground">v{e.manifest.version} · {TYPE_LABEL[e.manifest.type]}</span>
                    </p>
                    <p className="text-sm text-muted-foreground">{e.manifest.description}</p>
                  </div>
                  <Button
                    variant="outline"
                    disabled={action === "Installée"}
                    aria-label={`${action} ${e.manifest.name}`}
                    onClick={() => void p.installFromCatalog(e)}
                  >
                    {action}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {extensions.length === 0 ? (
        <p className="text-muted-foreground">Aucune extension installée.</p>
      ) : (
        <ul className="space-y-2">
          {extensions.map(({ manifest: m }) => {
            const status = statusOf(m);
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {m.name} <span className="text-sm text-muted-foreground">v{m.version} · {TYPE_LABEL[m.type]}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">{STATUS_LABEL[status]}</p>
                </div>
                {status === "running" ? (
                  <Button variant="outline" onClick={() => void p.deactivate(m.id)}>
                    Désactiver
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => p.askApproval(m)}>
                    Activer
                  </Button>
                )}
                {(m.settings?.length ?? 0) > 0 && (
                  <Button variant="outline" onClick={() => p.editSettings(m)}>
                    Réglages
                  </Button>
                )}
                <Button variant="destructive" onClick={() => void p.remove(m.id)}>
                  Désinstaller
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Thèmes</h2>
        <ul className="space-y-2">
          <li className="flex items-center gap-2 rounded-lg border p-3">
            <span className="flex-1 font-medium">Thème par défaut</span>
            <Button variant={p.themeId === null ? "default" : "outline"} aria-pressed={p.themeId === null} onClick={() => p.selectTheme(null)}>
              {p.themeId === null ? "Utilisé" : "Utiliser"}
            </Button>
          </li>
          {themes.length === 0 && (
            <li className="text-sm text-muted-foreground">
              Aucun autre thème installé. Les thèmes s'installent comme les extensions : « Parcourir un catalogue… », puis le
              dossier <code>plugins/dist</code> (créé par <code>just plugins-pack</code>).
            </li>
          )}
          {themes.map(({ manifest: m }) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{m.name}</p>
                <p className="text-sm text-muted-foreground">{m.description}</p>
              </div>
              <Button variant={p.themeId === m.id ? "default" : "outline"} aria-pressed={p.themeId === m.id} onClick={() => p.selectTheme(m.id)}>
                {p.themeId === m.id ? "Utilisé" : "Utiliser"}
              </Button>
              <Button variant="destructive" onClick={() => void p.remove(m.id)}>
                Désinstaller
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
