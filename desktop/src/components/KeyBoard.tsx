import { useEffect, useRef, useState } from "react";
import * as KeyboardModule from "simple-keyboard";
import * as NavigationModule from "simple-keyboard-key-navigation";

import "simple-keyboard/build/css/index.css";

// Récupération des exports, y compris les exports CommonJS imbriqués.
const resolveExport = (module: any) => {
  const candidates = [
    module.default?.default,
    module.default,
    module.Keyboard,
    module,
  ];

  return candidates.find((candidate) => typeof candidate === "function");
};

const Keyboard = resolveExport(KeyboardModule);
const keyNavigation = resolveExport(NavigationModule);

if (!Keyboard) {
  throw new Error("Impossible de récupérer le constructeur simple-keyboard.");
}

if (!keyNavigation) {
  throw new Error("Impossible de récupérer le module key-navigation.");
}

interface VirtualKeyboardProps {
  value?: string;
  onChange?: (input: string) => void;
  onEnter?: (value: string) => void;
  onEscape?: () => void;
}

const VirtualKeyboard = ({
  value,
  onChange,
  onEnter,
  onEscape,
}: VirtualKeyboardProps) => {
  const keyboardRef = useRef<any>(null);
  const [layoutName, setLayoutName] = useState<"default" | "shift">("default");

  useEffect(() => {
    keyboardRef.current?.setInput(value || "");
  }, [value]);

  useEffect(() => {
    const keyboard = new Keyboard({
      layoutName: layoutName,
      layout: {
        default: [
          "{escape} & é \" ' ( - è _ ç à ) = {bksp}",
          "{tab} a z e r t y u i o p ^ $",
          "{lock} q s d f g h j k l m ù * {enter}",
          "{shift} < w x c v b n , ; : ! {shift}",
          "{ctrl} {alt} {space} {altgr}",
        ],
        shift: [
          "{escape} 1 2 3 4 5 6 7 8 9 0 ° + {bksp}",
          "{tab} A Z E R T Y U I O P ¨ £",
          "{lock} Q S D F G H J K L M % µ {enter}",
          "{shift} > W X C V B N ? . / § {shift}",
          "{ctrl} {alt} {space} {altgr}",
        ],
      },
      onChange: (input: string) => {
        if (onChange) {
          onChange(input);
        }
      },

      onKeyPress: (button: string) => {
        if (button === "{shift}" || button === "{lock}") {
          setLayoutName((previous) => {
            const next = previous === "default" ? "shift" : "default";

            keyboardRef.current?.setOptions({
              layoutName: next,
            });

            return next;
          });
        }
        if (button === "{enter}" && onEnter) {
          const currentValue = keyboardRef.current?.getInput() ?? "";
          onEnter(currentValue);
        }
        if (button === "{escape}" && onEscape) {
          onEscape();
        }
      },

      useMouseEvents: true,
      enableKeyNavigation: true,
      modules: [keyNavigation],
      display: {
        "{bksp}": "⌫",
        "{enter}": "↵",
        "{shift}": "⇧",
        "{lock}": "⇪",
        "{tab}": "⇥",
        "{space}": "Espace",
        "{up}": "↑",
        "{down}": "↓",
        "{left}": "←",
        "{right}": "→",
        "{ctrl}": "Ctrl",
        "{alt}": "Alt",
        "{altgr}": "AltGr",
        "{escape}": "Esc",
      },
    });

    keyboardRef.current = keyboard;

    const handleKeyDown = (event: KeyboardEvent) => {
      const navigation = keyboard.modules?.keyNavigation;

      if (!navigation) return;

      const actions: Record<string, () => void> = {
        ArrowUp: () => navigation.up(),
        ArrowDown: () => navigation.down(),
        ArrowLeft: () => navigation.left(),
        ArrowRight: () => navigation.right(),
        Enter: () => {
          const selectedButton = document.querySelector<HTMLElement>(
            ".hg-button.hg-keyMarker",
          );

          if (selectedButton) {
            selectedButton.animate(
              [
                {
                  transform: "scale(1)",
                  filter: "brightness(1)",
                },
                {
                  transform: "scale(0.9)",
                  filter: "brightness(0.65)",
                },
                {
                  transform: "scale(1)",
                  filter: "brightness(1)",
                },
              ],
              {
                duration: 180,
                easing: "ease-out",
              },
            );
          }

          navigation.press();
        },
      };

      const action = actions[event.key];

      if (action) {
        event.preventDefault();
        action();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      keyboard.destroy();
      keyboardRef.current = null;
    };
  }, []);

  return <div className="simple-keyboard" />;
};

export default VirtualKeyboard;
