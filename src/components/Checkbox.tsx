import type { ReactNode } from "react";
import { Check } from "lucide-react";

type CheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
};

export function Checkbox({ checked, onChange, children }: CheckboxProps) {
  return (
    <label className="margin-checkbox">
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
      <span className="margin-checkbox-box" aria-hidden="true"><Check size={15} /></span>
      <span>{children}</span>
    </label>
  );
}
