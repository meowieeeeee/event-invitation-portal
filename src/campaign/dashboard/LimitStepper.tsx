import { useEffect, useRef } from "react";
import { Minus, Plus } from "lucide-react";
import { MAX_GENERATION_LIMIT, type Employee } from "../../activate/employees/types";

type StepperProps = { value: number; min: number; onChange: (value: number) => void; disabled?: boolean; compact?: boolean }
  & ({ labelledBy: string; label?: never } | { label: string; labelledBy?: never });

export function LimitStepper({ value, min, onChange, disabled, labelledBy, label, compact }: StepperProps) {
  // Track the latest value across clicks that land before React re-renders.
  const current = useRef(value);
  useEffect(() => { current.current = value; }, [value]);
  const step = (delta: number) => {
    const next = Math.min(MAX_GENERATION_LIMIT, Math.max(min, current.current + delta));
    if (next === current.current) return;
    current.current = next; onChange(next);
  };
  return <div className={`dashboard-stepper ${compact ? "is-compact" : ""}`} role="group" aria-labelledby={labelledBy} aria-label={label}>
    <button type="button" aria-label="Giảm số ảnh" disabled={disabled || value <= min} onClick={() => step(-1)}><Minus size={16} /></button>
    <output aria-live="polite" aria-atomic="true">{value}</output>
    <button type="button" aria-label="Tăng số ảnh" disabled={disabled || value >= MAX_GENERATION_LIMIT} onClick={() => step(1)}><Plus size={16} /></button>
  </div>;
}

type LimitCellProps = { person: Employee; defaultLimit: number; onChange: (limit: number | null) => void };
export function LimitCell({ person, defaultLimit, onChange }: LimitCellProps) {
  return <div className="dashboard-limit-cell">
    <div className="dashboard-row-limit"><span><strong>{person.generated}</strong> /</span><LimitStepper compact label={`Số ảnh tối đa của ${person.name} (${person.code})`} value={person.limit ?? defaultLimit} min={0} onChange={onChange} /></div>
    {person.generationLimit !== undefined && <small>Giới hạn riêng. <button type="button" className="dashboard-link-button" onClick={() => onChange(null)}>Dùng mặc định</button></small>}
    {person.pending > 0 && <small className="dashboard-pending">Đang tạo {person.pending} ảnh</small>}
  </div>;
}
