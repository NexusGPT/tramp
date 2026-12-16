import { ICONS, type IconName } from "./icons";
import { MARKS, type MarkName } from "./marks";
import "./Icon.css";

export type { IconName } from "./icons";
export type { MarkName } from "./marks";

export interface IconProps {
  name: IconName;
  /** s = 16 px (in rows, chips and small buttons); m = 20 px (the default); xs = 12 px (in a path). */
  size?: "xs" | "s" | "m";
  /** A name for a screen reader when the icon carries meaning alone. Leave it out when a word sits beside it. */
  label?: string;
  className?: string;
}

/** One lucide icon at stroke 1.8, coloured by the text around it. */
export function Icon({ name, size = "m", label, className }: IconProps) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true as const };
  return (
    <svg
      className={className ? `tk-icon ${className}` : "tk-icon"}
      data-size={size}
      viewBox="0 0 24 24"
      focusable="false"
      {...a11y}
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}

export interface MarkProps {
  name?: MarkName;
  /** Height in px; the width follows the mark. */
  height?: number;
  label?: string;
}

/** The tramp mark or logo, in the colour of the text around it. */
export function Mark({ name = "mark", height = 12, label = "tramp" }: MarkProps) {
  const m = MARKS[name];
  const [, , w, h] = m.viewBox.split(" ").map(Number);
  const width = Math.round((height * (w ?? 1)) / (h ?? 1));
  return (
    <svg
      className="tk-mark"
      viewBox={m.viewBox}
      width={width}
      height={height}
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: m.body }}
    />
  );
}
