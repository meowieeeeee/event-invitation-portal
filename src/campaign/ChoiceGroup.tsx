import { useId } from "react";

export interface ChoiceOption<T extends string> { value: T; label: string; description?: string; image?: string }
interface ChoiceGroupProps<T extends string> {
  legend: string;
  name: string;
  options: readonly ChoiceOption<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
  disabled?: boolean;
  required?: boolean;
}

/** Native radio group styled as segmented buttons: keyboard (arrows/Tab) and screen-reader support come from the platform. */
export function ChoiceGroup<T extends string>({ legend, name, options, value, onChange, disabled = false, required = false }: ChoiceGroupProps<T>) {
  const id = useId();
  return <fieldset className={`campaign-field campaign-choice-field ${options.some(option => option.image) ? "campaign-pose-field" : ""}`} disabled={disabled}>
    <legend id={`${id}-legend`}>{legend}</legend>
    <div className="campaign-choice-options" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(option => <label key={option.value} className={`campaign-choice ${value === option.value ? "is-selected" : ""}`} title={option.description}>
        <input type="radio" name={name} value={option.value} checked={value === option.value} required={required} onChange={() => onChange(option.value)}
          aria-label={option.description ? `${option.label}: ${option.description}` : option.label} />
        {option.image && <img className="campaign-choice-image" src={option.image} alt="" loading="lazy" />}
        <span>{option.label}</span>
      </label>)}
    </div>
  </fieldset>;
}
