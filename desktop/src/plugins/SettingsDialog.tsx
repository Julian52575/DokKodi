import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "./Modal";
import { loadSettings } from "./settings";
import type { Manifest, SettingValue } from "./types";

type Props = {
  manifest: Manifest;
  onSave: (values: Record<string, SettingValue>) => void;
  onClose: () => void;
};

export function SettingsDialog({ manifest, onSave, onClose }: Readonly<Props>) {
  const [values, setValues] = useState(() => loadSettings(manifest));
  const fields = manifest.settings ?? [];

  return (
    <Modal title={`Réglages de « ${manifest.name} »`} onClose={onClose}>
      <div className="space-y-3">
        {fields.map((f) => {
          const id = `setting-${f.key}`;
          const v = values[f.key];
          return (
            <div key={f.key} className="flex items-center gap-3">
              <label htmlFor={id} className="w-40 text-sm">
                {f.label}
              </label>
              {f.type === "boolean" ? (
                <input
                  id={id}
                  type="checkbox"
                  className="size-5"
                  checked={v === true}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })}
                />
              ) : (
                <input
                  id={id}
                  type={f.type === "number" ? "number" : "text"}
                  className="h-9 flex-1 rounded-md border bg-background px-2"
                  value={String(v)}
                  onChange={(e) =>
                    setValues({ ...values, [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value })
                  }
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Annuler
        </Button>
        <Button onClick={() => onSave(values)}>Enregistrer</Button>
      </div>
    </Modal>
  );
}
