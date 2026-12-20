import Select from "../components/Select";

type Props<Value extends string> = {
  label: string;
  value: Value;
  options: readonly Value[];
  format?: (value: Value) => string;
  onChange: (value: Value) => void;
};

/** A labelled, single-choice field. Keep stored values independent of display names. */
export default function SelectField<const Value extends string>({
  label, value, options, format, onChange,
}: Props<Value>) {
  return (
    <label>
      {label}
      <Select value={value} onChange={event => onChange(event.currentTarget.value as Value)}>
        {options.map(option => (
          <option key={option} value={option}>{format ? format(option) : option}</option>
        ))}
      </Select>
    </label>
  );
}
