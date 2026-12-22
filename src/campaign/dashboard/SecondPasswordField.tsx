import { useId, type Ref } from "react";

type SecondPasswordFieldProps = { value: string; onChange: (value: string) => void; error: string; disabled: boolean; ref?: Ref<HTMLInputElement> };

/** Second-level password input with its own error; used before an import and before a deletion. */
export function SecondPasswordField({ value, onChange, error, disabled, ref }: SecondPasswordFieldProps) {
  const errorId = useId();
  return <div className="dashboard-second-password">
    <label>Mật khẩu cấp 2<input ref={ref} name="second-password" type="password" autoComplete="new-password" value={value} onChange={event => onChange(event.target.value)} required maxLength={128} disabled={disabled} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} /></label>
    {error && <p id={errorId} className="dashboard-error" role="alert">{error}</p>}
  </div>;
}
