import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import "./Field.css";

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  /** The field's name above it: "Name", "Reaches". */
  label: string;
  /** One grey line under the field. */
  hint?: ReactNode;
  /** The field's error, in red under it; the field is marked invalid. */
  error?: string;
  /** true writes the value in the code font (an id, a key, a scope). */
  mono?: boolean;
}

/** A labelled text field of the look: a 44 px well that turns white with a cyan ring when in use
 *  (look-ramp.css .inp · hand.css .fld label, .inp.typed). */
export function Field({ label, hint, error, mono, className, ...rest }: FieldProps) {
  const id = useId();
  const hintId = useId();
  const describedBy = error || hint ? hintId : undefined;
  return (
    <div className={className ? `tk-field ${className}` : "tk-field"}>
      <label htmlFor={id} className="tk-field-label">
        {label}
      </label>
      <input
        id={id}
        className="tk-field-input"
        data-mono={mono ? "" : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {(error || hint) && (
        <p id={hintId} className="tk-field-hint" data-error={error ? "" : undefined}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
