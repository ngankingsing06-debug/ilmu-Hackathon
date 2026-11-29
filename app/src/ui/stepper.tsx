"use client";

import { Icon } from "./icons";

/** "− number +" stepper (DESIGN.md §4): keys ≥ 48 px; a changed value gets the thicker frame. */
export function Stepper({
  value,
  onChange,
  label,
  changed,
  disabled = false,
  step = 1,
  max,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  changed: boolean;
  disabled?: boolean;
  /** 1 for pieces; 0.5 for kg and litres. */
  step?: number;
  max?: number;
}) {
  const round = (v: number) => Math.round(v * 100) / 100;
  return (
    <span className={changed ? "stepper changed" : "stepper"} role="group" aria-label={label}>
      <button type="button" aria-label={`One less ${label}`} disabled={disabled || value <= 0} onClick={() => onChange(round(Math.max(0, value - step)))}>
        <Icon name="minus" stroke={2.5} />
      </button>
      <output className="num" aria-live="polite">
        {value}
      </output>
      <button
        type="button"
        aria-label={`One more ${label}`}
        disabled={disabled || (max !== undefined && value >= max)}
        onClick={() => onChange(round(max === undefined ? value + step : Math.min(max, value + step)))}
      >
        <Icon name="plus" stroke={2.5} />
      </button>
    </span>
  );
}
