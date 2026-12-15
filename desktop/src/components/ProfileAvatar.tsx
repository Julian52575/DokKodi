import type { CSSProperties, ReactNode } from "react";
import { profileInitial } from "@/lib/profileAvatar";

type Props = {
  name: string;
  color: string;
  image?: string;
  className?: string;
  /** Overlays, such as the child badge. */
  children?: ReactNode;
};

/**
 * A profile's picture, or the first letter of its name on its color. Decorative: the name is
 * always written next to it, so it is hidden from screen readers.
 */
export function ProfileAvatar({ name, color, image, className, children }: Props) {
  return (
    <span className={className} style={{ "--avatar-color": color } as CSSProperties} data-avatar={image ? "image" : "initial"} aria-hidden="true">
      {image ? <img src={image} alt="" className="dk-avatar-image" draggable={false} /> : <span>{profileInitial(name)}</span>}
      {children}
    </span>
  );
}
