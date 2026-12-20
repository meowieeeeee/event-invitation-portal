import { ChoiceGroup, type ChoiceOption } from "./ChoiceGroup";
import { LOCATIONS, type EventLocation } from "./locations";

const LOCATION_OPTIONS: readonly ChoiceOption<EventLocation>[] = (Object.keys(LOCATIONS) as EventLocation[]).map(location => ({ value: location, label: LOCATIONS[location].label }));

interface LocationPickerProps { value: EventLocation | undefined; onChange: (location: EventLocation) => void; disabled?: boolean }

export function LocationPicker({ value, onChange, disabled = false }: LocationPickerProps) {
  return <ChoiceGroup legend="Địa điểm" name="campaign-location" options={LOCATION_OPTIONS} value={value} onChange={onChange} disabled={disabled} required />;
}
