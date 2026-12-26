import { Button } from "@/components/ui/button";
import { Modal } from "./Modal";
import { SLOTS, type Manifest, type Permission } from "./types";

export const PERMISSION_LABELS: Record<Permission, (m: Manifest) => string> = {
  network: (m) => `Accéder à Internet (uniquement : ${m.network?.hosts.join(", ") || "aucun site"})`,
  storage: () => "Enregistrer ses propres données",
  settings: () => "Lire ses réglages",
  "library.read": () => "Lire votre médiathèque (titres, pas les fichiers)",
  "playback.control": () => "Contrôler la lecture (pause, reprise, arrêt, position)",
  "playback.events": () => "Savoir ce que vous lisez (début, pause, fin)",
  ui: (m) => `Afficher du contenu dans : ${(m.slots ?? []).map((s) => SLOTS[s]).join(", ")}`,
};

type Props = { manifest: Manifest; onAccept: () => void; onRefuse: () => void };

export function PermissionDialog({ manifest, onAccept, onRefuse }: Readonly<Props>) {
  return (
    <Modal title={`« ${manifest.name} » demande l'autorisation de :`} onClose={onRefuse} initialFocus="[data-refuse]">
      <p className="text-sm text-muted-foreground">
        {manifest.description} (v{manifest.version}, {manifest.author})
      </p>
      {manifest.permissions.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5">
          {manifest.permissions.map((p) => (
            <li key={p}>{PERMISSION_LABELS[p](manifest)}</li>
          ))}
        </ul>
      ) : (
        <p>Aucune permission particulière.</p>
      )}
      <p className="text-sm">Tout le reste lui sera refusé.</p>
      <div className="flex justify-end gap-2">
        <Button data-refuse variant="outline" onClick={onRefuse}>
          Refuser
        </Button>
        <Button onClick={onAccept}>Accepter et activer</Button>
      </div>
    </Modal>
  );
}
