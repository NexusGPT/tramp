import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "../Icon/Icon";
import "./Button.css";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary = the one cyan action of a region; secondary = a raised white pill; ghost = an outlined pill;
   *  link = words only; reject = the decision against (Reject, Send back): a neutral outlined pill, never red. */
  variant?: "primary" | "secondary" | "ghost" | "link" | "reject";
  /** m = 44 px (page and panel actions); s = 32 px (actions inside a card or a row). */
  size?: "m" | "s";
  icon?: IconName;
  iconEnd?: IconName;
  children?: ReactNode;
}

/** A button of the look (look-base.css .b, hand.css .sbt). One primary per region. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "m", icon, iconEnd, children, className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={className ? `tk-btn ${className}` : "tk-btn"}
      data-variant={variant}
      data-size={size}
      {...rest}
    >
      {icon && <Icon name={icon} size="s" />}
      {children}
      {iconEnd && <Icon name={iconEnd} size="s" />}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: IconName;
  /** Said by a screen reader and shown as the tooltip: the icon is the only sign. */
  label: string;
  /** raised = the round 44 px button of the bar (.rb); ring = the outlined 40 px button of a table bar (.ib4);
   *  plain = the 32 px square of a menu fold or a copy button (.cp). */
  variant?: "raised" | "ring" | "plain";
  /** A red dot for something new (notifications). */
  dot?: boolean;
}

/** A button that shows only an icon; its name is required. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, variant = "ring", dot, className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={className ? `tk-ibtn ${className}` : "tk-ibtn"}
      data-variant={variant}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon name={icon} size={variant === "raised" ? "m" : "s"} />
      {dot && <span className="tk-ibtn-dot" aria-hidden="true" />}
    </button>
  );
});
