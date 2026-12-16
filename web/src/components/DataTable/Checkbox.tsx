import { useEffect, useRef } from "react";
import { Icon } from "../Icon/Icon";

export interface CheckboxProps {
  checked: boolean;
  /** Some but not all rows ticked: the box shows a dash. */
  mixed?: boolean;
  onChange: () => void;
  /** Said by a screen reader: "Tick Delvaux Transport, DT-2026-121". */
  label: string;
}

/** The 16 px tick box of a table row, with a 44 px area for the finger (look-ramp.css .ck · hand.css .r4 .ck::after). */
export function Checkbox({ checked, mixed = false, onChange, label }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed && !checked;
  }, [mixed, checked]);
  return (
    <label className="tk-check" onClick={(e) => e.stopPropagation()}>
      <input
        ref={ref}
        type="checkbox"
        className="tk-check-input"
        checked={checked}
        onChange={onChange}
        aria-label={label}
      />
      <span className="tk-check-box" aria-hidden="true">
        {checked && <Icon name="check" size="xs" />}
        {mixed && !checked && <Icon name="minus" size="xs" />}
      </span>
    </label>
  );
}
