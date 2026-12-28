import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { MetadataAnswer, SourceAnswer } from "./loader";
import { resolveMetadata, searchSources, statusOf } from "./loader";
import type { SourceResult } from "./hooks";
import { getServices, type LibraryItem } from "./services";
import type { Installed } from "./types";
import { ItemList } from "./ui/ItemList";
import InputWithKeyboard from "@/components/InputWithKeyboard";

const sub = (r: SourceResult) =>
  [r.year, r.license].filter(Boolean).join(" · ");

/** Search through the `source` plugins, details from the `metadata` plugins, play or add to the library. */
export function SourcesPanel({
  installed,
}: Readonly<{ installed: Installed[] }>) {
  const sources = installed.filter(
    (p) => p.manifest.type === "source" && statusOf(p.manifest) === "running",
  );
  const [query, setQuery] = useState("");
  const [answers, setAnswers] = useState<SourceAnswer[] | null>(null);
  const [picked, setPicked] = useState<SourceResult | null>(null);
  const [meta, setMeta] = useState<MetadataAnswer | null>(null);
  const [library, setLibrary] = useState<LibraryItem[]>([]);

  useEffect(() => {
    const { library: lib } = getServices();
    const load = () => void lib.query({ limit: 50 }).then(setLibrary);
    load();
    return lib.subscribe(load);
  }, []);

  async function search(que: string) {
    setPicked(null);
    setMeta(null);
    setAnswers(await searchSources(que));
  }

  async function pick(r: SourceResult) {
    setPicked(r);
    setMeta(null);
    setMeta(
      await resolveMetadata({ title: r.title, year: r.year, kind: "movie" }),
    );
  }

  const results = answers?.flatMap((a) => a.results) ?? [];

  return (
    <section aria-labelledby="sources-title" className="space-y-3">
      <h2 id="sources-title" className="text-xl font-semibold">
        Contenus
      </h2>
      {sources.length === 0 ? (
        <p className="text-muted-foreground">
          Aucune source active. Installez et activez une extension de type «
          Source de contenus ».
        </p>
      ) : (
        <>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void search(query);
            }}
          >
            <label className="flex-1">
              <span className="sr-only">Rechercher un film</span>
              <InputWithKeyboard
                value={query}
                onChange={setQuery}
                onEnter={(value) => {
                  void search(value);
                }}
                placeholder="Rechercher un film libre de droits…"
              />
            </label>
            <Button type="submit">Rechercher</Button>
          </form>

          {answers
            ?.filter((a) => a.error)
            .map((a) => (
              <p key={a.pluginId} className="text-sm text-destructive">
                Source « {a.name} » indisponible : {a.error}
              </p>
            ))}
          {answers && results.length === 0 && !answers.some((a) => a.error) && (
            <p className="text-muted-foreground">Aucun résultat.</p>
          )}
          {results.length > 0 && (
            <ItemList
              label="Résultats"
              columns={1}
              items={results.map((r) => ({
                title: r.title,
                subtitle: sub(r),
                image: r.poster,
                action: r.id,
              }))}
              onActivate={(it) =>
                void pick(results.find((r) => r.id === it.action)!)
              }
            />
          )}
        </>
      )}

      {picked && (
        <article
          aria-label={`Détails de ${picked.title}`}
          className="space-y-2 rounded-xl border bg-card p-4 text-card-foreground"
        >
          <div className="flex gap-4">
            {(meta?.metadata.poster ?? picked.poster) && (
              <img
                src={meta?.metadata.poster ?? picked.poster}
                alt={`Affiche de ${picked.title}`}
                className="h-40 rounded"
              />
            )}
            <div className="space-y-1">
              <h3 className="text-lg font-semibold">{picked.title}</h3>
              <p className="text-sm text-muted-foreground">
                Licence : {picked.license}
                {picked.credit ? ` · ${picked.credit}` : ""}
              </p>
              {meta ? (
                <>
                  {meta.metadata.overview && <p>{meta.metadata.overview}</p>}
                  {meta.metadata.genres.length > 0 && (
                    <p className="text-sm">
                      Genres : {meta.metadata.genres.join(", ")}
                    </p>
                  )}
                  {meta.metadata.cast.length > 0 && (
                    <p className="text-sm">
                      Casting : {meta.metadata.cast.join(", ")}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Informations : {meta.name}
                    {meta.metadata.credit ? ` (${meta.metadata.credit})` : ""}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Pas d'informations complémentaires.
                </p>
              )}
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() =>
                getServices().player.play({
                  title: picked.title,
                  url: picked.streamUrl,
                })
              }
            >
              Lire
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void getServices().library.add({
                  id: picked.id,
                  title: picked.title,
                  kind: "movie",
                  year: picked.year,
                  url: picked.streamUrl,
                })
              }
            >
              Ajouter à la médiathèque
            </Button>
          </div>
        </article>
      )}

      {library.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-medium">Ma médiathèque ({library.length})</h3>
          <ItemList
            label="Médiathèque"
            columns={2}
            items={library.map((i) => ({
              title: i.title,
              subtitle: i.year ? String(i.year) : undefined,
              action: i.id,
            }))}
            onActivate={(it) => {
              const item = library.find((i) => i.id === it.action)!;
              if (item.url)
                getServices().player.play({ title: item.title, url: item.url });
            }}
          />
        </div>
      )}
    </section>
  );
}
