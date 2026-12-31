import type { RemoteCommand } from "@/lib/remote";
import { useEffect, useRef } from "react";
import * as KeyboardModule from "simple-keyboard";
import * as NavigationModule from "simple-keyboard-key-navigation";

import "simple-keyboard/build/css/index.css";

// Récupération des exports, y compris les exports CommonJS imbriqués.
const resolveExport = (module: any) => {
  const candidates = [module.default?.default, module.default, module.Keyboard, module];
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

const COMMANDS: Record<string, RemoteCommand> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "ok",
  Escape: "back",
};

const isKeyboardActive = () => !!document.activeElement?.closest("[data-remote-keyboard]");

/** Index of the key lying under (or over) `from`: the nearest one horizontally, then the best centred. */
export function closestKey(from: { left: number; width: number }, keys: { left: number; width: number }[]) {
  const x = from.left + from.width / 2;
  const gap = (k: { left: number; width: number }) => Math.max(k.left - x, x - (k.left + k.width), 0);
  const off = (k: { left: number; width: number }) => Math.abs(k.left + k.width / 2 - x);
  let best = 0;
  keys.forEach((key, i) => {
    if (gap(key) - gap(keys[best]) < 0 || (gap(key) === gap(keys[best]) && off(key) < off(keys[best]))) best = i;
  });
  return best;
}

interface VirtualKeyboardProps {
  value?: string;
  onChange?: (input: string) => void;
  onEnter?: (value: string) => void;
  onEscape?: () => void;
}

const VirtualKeyboard = ({ value, onChange, onEnter, onEscape }: VirtualKeyboardProps) => {
  const keyboardRef = useRef<any>(null);

  // Le clavier n'est créé qu'une fois : la ref lui donne toujours les dernières fonctions.
  const handlers = useRef({ onChange, onEnter, onEscape });
  handlers.current = { onChange, onEnter, onEscape };

  useEffect(() => {
    keyboardRef.current?.setInput(value || "");
  }, [value]);

  useEffect(() => {
    const keyboard = new Keyboard({
      layoutName: "default",
      layout: {
        default: [
          "{escape} & é \" ' ( - è _ ç à ) = {bksp}",
          "a z e r t y u i o p ^ $",
          "{lock} q s d f g h j k l m ù * {enter}",
          "{shift} < w x c v b n , ; : ! {shift}",
          "@ . / {space} - _",
        ],
        shift: [
          "{escape} 1 2 3 4 5 6 7 8 9 0 ° + {bksp}",
          "A Z E R T Y U I O P ¨ £",
          "{lock} Q S D F G H J K L M % µ {enter}",
          "{shift} > W X C V B N ? . / § {shift}",
          "@ . / {space} - _",
        ],
      },
      onChange: (input: string) => handlers.current.onChange?.(input),
      onKeyPress: (button: string) => {
        if (button === "{shift}" || button === "{lock}") {
          const next = keyboardRef.current?.options.layoutName === "shift" ? "default" : "shift";
          keyboardRef.current?.setOptions({ layoutName: next });
        }
        if (button === "{enter}") {
          handlers.current.onEnter?.(keyboardRef.current?.getInput() ?? "");
        }
        if (button === "{escape}") handlers.current.onEscape?.();
      },
      useMouseEvents: true,
      enableKeyNavigation: true,
      modules: [keyNavigation],
      display: {
        "{bksp}": "⌫",
        "{enter}": "↵",
        "{shift}": "⇧",
        "{lock}": "⇪",
        "{space}": "Espace",
        "{escape}": "Esc",
      },
    });

    keyboardRef.current = keyboard;
    keyboard.setInput(value || "");

    // Le module garde le même numéro de touche d'une rangée à l'autre : on vise plutôt la touche du dessous.
    const moveRow = (step: 1 | -1) => {
      const rows = [...keyboard.keyboardDOM.querySelectorAll(".hg-row")] as HTMLElement[];
      const marked = keyboard.keyboardDOM.querySelector(".hg-keyMarker") as HTMLElement | null;
      const row = rows.findIndex((r) => marked && r.contains(marked));
      const next = rows[row + step];
      if (row < 0 || !next) return;
      const keys = [...next.querySelectorAll<HTMLElement>(".hg-button")];
      const index = closestKey(marked!.getBoundingClientRect(), keys.map((k) => k.getBoundingClientRect()));
      keyboard.modules.keyNavigation.setMarker(row + step, index);
    };

    const executeNavigation = (command: RemoteCommand) => {
      const navigation = keyboard.modules?.keyNavigation;
      if (!navigation) return;

      if (command === "back") handlers.current.onEscape?.();
      else if (command === "ok") navigation.press();
      else if (command === "up") moveRow(-1);
      else if (command === "down") moveRow(1);
      else navigation[command]();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const command = COMMANDS[event.key];
      if (!command || !isKeyboardActive()) return;

      event.preventDefault();
      if (command === "ok") {
        const selectedButton = document.querySelector<HTMLElement>(".simple-keyboard .hg-keyMarker");
        if (selectedButton?.getAttribute("data-skbtn") === "{bksp}") {
          selectedButton.click();
          return;
        }
      }
      executeNavigation(command);
    };

    const handleRemoteCommand = (event: Event) => {
      if (isKeyboardActive()) executeNavigation((event as CustomEvent<RemoteCommand>).detail);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("virtual-keyboard-remote-command", handleRemoteCommand);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("virtual-keyboard-remote-command", handleRemoteCommand);
      keyboard.destroy();
      keyboardRef.current = null;
    };
  }, []);

  return <div className="simple-keyboard" />;
};

export default VirtualKeyboard;