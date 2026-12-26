import { useEffect, useId, useRef, type ReactNode } from "react";

const FOCUSABLE = "button, input, select, textarea, [href], [tabindex]:not([tabindex='-1'])";

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Element focused on open; defaults to the first focusable one. */
  initialFocus?: string;
};

/** Accessible modal: labelled, focus kept inside, Escape closes, focus restored on close. */
export function Modal({ title, onClose, children, initialFocus }: Readonly<Props>) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = ref.current!;
    const target = (initialFocus && root.querySelector<HTMLElement>(initialFocus)) || root.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus();
    return () => previous?.focus?.();
  }, [initialFocus]);

  // React's handler, not addEventListener: WebKitGTK names Shift+Tab "Unidentified" and React corrects it.
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const items = [...ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <dialog
        ref={ref}
        open
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="static m-0 w-full max-w-lg space-y-4 rounded-xl bg-card p-6 text-card-foreground shadow-xl"
      >
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        {children}
      </dialog>
    </div>
  );
}
