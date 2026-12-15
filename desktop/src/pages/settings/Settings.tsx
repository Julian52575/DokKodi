import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Minus, Plus, RotateCcw } from "lucide-react";
import { LANGUAGES } from "@/i18n/messages";
import { usePreferences, useT } from "@/preferences/context";
import { clampTextScale, COLOR_FILTERS, FONTS, TEXT_SCALE, type Preferences } from "@/preferences/preferences";
import "@/styles/dokkodi.css";
import "./Settings.css";

type Option<T> = { value: T; label: string; hint?: string };

/** A labelled group of radio buttons: one native control per choice, so arrows, Tab and screen readers just work. */
function Choice<T extends string | number>({ legend, hint, name, options, value, onChange }: { legend: string; hint?: string; name: string; options: Option<T>[]; value: T; onChange: (v: T) => void }) {
  const hintId = useId();
  return (
    <fieldset className="dk-settings__group" aria-describedby={hint ? hintId : undefined}>
      <legend>{legend}</legend>
      {hint && (
        <p id={hintId} className="dk-settings__hint">
          {hint}
        </p>
      )}
      <div className="dk-settings__options">
        {options.map((o) => (
          <label key={String(o.value)} className="dk-option">
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className="dk-option__text">
              <span className="dk-option__label">{o.label}</span>
              {o.hint && <span className="dk-option__hint">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="dk-option dk-option--toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="dk-option__text">
        <span className="dk-option__label">{label}</span>
        <span className="dk-option__hint">{hint}</span>
      </span>
    </label>
  );
}

/**
 * Text size slider, with −/+ buttons for remotes. A mouse drag only applies on release: the whole
 * page (slider included) grows with the text, which would move the slider under the pointer.
 * The preview follows the drag meanwhile. The keyboard applies each step at once.
 */
function TextSizeSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const t = useT();
  const id = useId();
  const [draft, setDraft] = useState(value);
  const dragging = useRef(false);
  useEffect(() => setDraft(value), [value]);

  const label = (v: number) => t("settings.textSize.value", { percent: Math.round(v * 100) });
  const commit = (v: number) => {
    const next = clampTextScale(v);
    setDraft(next);
    if (next !== value) onChange(next);
  };
  const release = () => {
    if (!dragging.current) return;
    dragging.current = false;
    commit(draft);
  };

  return (
    <fieldset className="dk-settings__group">
      <legend>{t("settings.textSize")}</legend>
      <p id={`${id}-hint`} className="dk-settings__hint">
        {t("settings.textSize.hint")}
      </p>
      <div className="dk-slider">
        <button type="button" className="dk-btn dk-btn--icon" onClick={() => commit(draft - TEXT_SCALE.step)} disabled={draft <= TEXT_SCALE.min} aria-label={t("settings.textSize.decrease")}>
          <Minus aria-hidden="true" />
        </button>
        <input
          id={id}
          type="range"
          className="dk-slider__input"
          min={TEXT_SCALE.min}
          max={TEXT_SCALE.max}
          step={TEXT_SCALE.step}
          value={draft}
          aria-label={t("settings.textSize")}
          aria-describedby={`${id}-hint`}
          aria-valuetext={label(draft)}
          style={{ "--dk-slider-fill": `${((draft - TEXT_SCALE.min) / (TEXT_SCALE.max - TEXT_SCALE.min)) * 100}%` } as CSSProperties}
          onPointerDown={() => {
            dragging.current = true;
          }}
          onPointerUp={release}
          onBlur={release}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (dragging.current) setDraft(v);
            else commit(v);
          }}
        />
        <button type="button" className="dk-btn dk-btn--icon" onClick={() => commit(draft + TEXT_SCALE.step)} disabled={draft >= TEXT_SCALE.max} aria-label={t("settings.textSize.increase")}>
          <Plus aria-hidden="true" />
        </button>
        <output htmlFor={id} className="dk-slider__value" aria-live="polite">
          {label(draft)}
        </output>
        <button type="button" className="dk-btn dk-btn--ghost" onClick={() => commit(TEXT_SCALE.default)} disabled={draft === TEXT_SCALE.default}>
          {t("settings.textSize.reset")}
        </button>
      </div>
      <div className="dk-settings__preview" role="group" aria-label={t("settings.preview")}>
        <p className="dk-settings__preview-title">{t("settings.preview")}</p>
        {/* rem already includes the applied size: scale by draft / applied to show the drag. */}
        <p style={{ fontSize: `calc(var(--dk-text-body) * ${draft / value})` }}>{t("settings.previewText")}</p>
      </div>
    </fieldset>
  );
}

/** Accessibility and language settings, applied as soon as they change. */
export default function Settings({ onBack }: { onBack: () => void }) {
  const { preferences: p, update, reset, t } = usePreferences();
  const set =
    <K extends keyof Preferences>(key: K) =>
    (value: Preferences[K]) =>
      update({ [key]: value } as Partial<Preferences>);

  return (
    <div className="dk-page dk-settings">
      <header className="dk-settings__header">
        <button type="button" className="dk-btn dk-btn--ghost" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {t("nav.back")}
        </button>
      </header>

      <main className="dk-settings__main">
        <h1>{t("settings.title")}</h1>
        <p className="dk-settings__subtitle">{t("settings.subtitle")}</p>

        <Choice
          legend={t("settings.language")}
          name="language"
          value={p.language}
          onChange={set("language")}
          options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))}
        />

        <TextSizeSlider value={p.textScale} onChange={set("textScale")} />
        <Choice
          legend={t("settings.font")}
          name="font"
          value={p.font}
          onChange={set("font")}
          options={FONTS.map((f) => ({ value: f, label: t(`settings.font.${f}`), hint: t(`settings.font.${f}.hint`) }))}
        />

        <Choice
          legend={t("settings.colorFilter")}
          hint={t("settings.colorFilter.hint")}
          name="colorFilter"
          value={p.colorFilter}
          onChange={set("colorFilter")}
          options={COLOR_FILTERS.map((f) => ({ value: f, label: t(`settings.colorFilter.${f}`) }))}
        />
        <div className="dk-settings__swatches" aria-hidden="true">
          {["--dk-blue", "--dk-amber", "--dk-red", "--dk-white", "--dk-gray"].map((c) => (
            <span key={c} style={{ background: `var(${c})` }} />
          ))}
        </div>

        <fieldset className="dk-settings__group">
          <legend>{t("settings.display")}</legend>
          <div className="dk-settings__options">
            <Toggle label={t("settings.highContrast")} hint={t("settings.highContrast.hint")} checked={p.highContrast} onChange={set("highContrast")} />
            <Toggle label={t("settings.reduceMotion")} hint={t("settings.reduceMotion.hint")} checked={p.reduceMotion} onChange={set("reduceMotion")} />
          </div>
        </fieldset>

        <button type="button" className="dk-btn dk-btn--ghost dk-settings__reset" onClick={reset}>
          <RotateCcw aria-hidden="true" />
          {t("settings.reset")}
        </button>
      </main>
    </div>
  );
}
