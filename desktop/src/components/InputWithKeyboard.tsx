import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import VirtualKeyboard from "./KeyBoard";
import { cn } from "@/lib/utils";

interface InputWithKeyboardProps {
  placeholder?: string;
  value?: string;
  onChange?: (value: string) => void;
  onEnter?: (value: string) => void;
  className?: string;
}

const InputWithKeyboard = ({
  placeholder = "Écrire quelque chose...",
  value: externalValue,
  onChange,
  onEnter,
  className,
}: InputWithKeyboardProps) => {
  const [internalValue, setInternalValue] = useState("");
  const [isOpen, setIsOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  const value = externalValue ?? internalValue;

  const handleChange = (newValue: string) => {
    if (externalValue === undefined) {
      setInternalValue(newValue);
    }
    onChange?.(newValue);
  };

  const handleEnter = (currentValue: string) => {
    onEnter?.(currentValue);
    handleEscape();
  };

  const handleEscape = () => {
    setIsOpen(false);
    inputRef.current?.blur();
  };

  return (
    <>
      <Input
        ref={inputRef}
        type="text"
        value={value}
        placeholder={placeholder}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
          }
        }}
        className={cn(`
          w-full h-11 rounded-lg border bg-background px-3 outline-none focus-visible:ring-4 focus-visible:ring-ring
          ${className}
        `)}
      />

      <div
        className={`
                    fixed bottom-0 left-0 z-50 w-full
                    border-t bg-background shadow-lg
                    p-3
                    transition-transform duration-150 ease-out
                    ${
                      isOpen
                        ? "translate-y-0"
                        : "translate-y-full pointer-events-none"
                    }
                `}
      >
        <div
          className="mx-auto w-full max-w-screen-2xl"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.preventDefault()}
        >
          <VirtualKeyboard
            value={value}
            onChange={handleChange}
            onEnter={handleEnter}
            onEscape={handleEscape}
          />
        </div>
      </div>
    </>
  );
};

export default InputWithKeyboard;
