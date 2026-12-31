import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import VirtualKeyboard from "./KeyBoard";
import { cn } from "@/lib/utils";

interface InputWithKeyboardProps {
  type?: "text" | "password" | "url";
  placeholder?: string;
  value?: string;
  onChange?: (value: string) => void;
  onEnter?: (value: string) => void;
  className?: string;
}

const InputWithKeyboard = ({
  type = "text",
  placeholder = "Écrire quelque chose...",
  value: externalValue,
  onChange,
  onEnter,
  className,
}: InputWithKeyboardProps) => {
  const [internalValue, setInternalValue] = useState("");
  const [isOpen, setIsOpen] = useState(false);

  // Le clavier reste monté le temps de redescendre, et n'est « affiché » qu'après un premier rendu en bas.
  const [isMounted, setIsMounted] = useState(false);
  const [isShown, setIsShown] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setIsMounted(true);
      const timer = setTimeout(() => setIsShown(true), 20);
      return () => clearTimeout(timer);
    }
    setIsShown(false);
    const timer = setTimeout(() => setIsMounted(false), 150);
    return () => clearTimeout(timer);
  }, [isOpen]);

  const value = externalValue ?? internalValue;

  const handleChange = (newValue: string) => {
    if (externalValue === undefined) setInternalValue(newValue);
    onChange?.(newValue);
  };

  const close = () => setIsOpen(false);

  const handleEnter = (currentValue: string) => {
    onEnter?.(currentValue);
    close();
  };

  return (
    <>
      <Input
        data-remote-keyboard={isOpen ? "active" : undefined}
        type={type}
        value={value}
        placeholder={placeholder}
        onClick={() => setIsOpen(true)}
        onBlur={close}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (!isOpen) {
              setIsOpen(true);
              event.stopPropagation();
            }
          }
          if (event.key === "Escape" && isOpen) {
            event.preventDefault();
            close();
          }
        }}
        className={cn(
          "w-full h-11 rounded-lg border bg-background px-3 outline-none focus-visible:ring-4 focus-visible:ring-ring",
          className,
        )}
      />

      {isMounted && (
        <div
          className={cn(
            "fixed bottom-0 left-0 z-50 w-full border-t bg-background p-3 shadow-lg",
            "transition-transform duration-150 ease-out motion-reduce:transition-none",
            isShown ? "translate-y-0" : "pointer-events-none translate-y-full",
          )}
        >
          <div
            className="mx-auto w-full max-w-screen-2xl"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => e.preventDefault()}
          >
            <VirtualKeyboard value={value} onChange={handleChange} onEnter={handleEnter} onEscape={close} />
          </div>
        </div>
      )}
    </>
  );
};

export default InputWithKeyboard;