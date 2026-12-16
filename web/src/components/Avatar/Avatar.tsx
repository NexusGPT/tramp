import "./Avatar.css";

export interface AvatarProps {
  /** Two letters: "DT" for Delvaux Transport. */
  initials: string;
  /** m = 36 px (rows, steps); l = 44 px (page and panel heads). */
  size?: "m" | "l";
  /** The full name, said by a screen reader. Leave it out when the name is written beside the initials. */
  label?: string;
}

/** Initials in one grey circle: the look gives no person or supplier its own colour. */
export function Avatar({ initials, size = "m", label }: AvatarProps) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true as const };
  return (
    <span className="tk-avatar" data-size={size} {...a11y}>
      {initials.slice(0, 2).toUpperCase()}
    </span>
  );
}
