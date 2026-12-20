import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { Button } from "../components/Button";

type Props = Omit<ComponentPropsWithoutRef<"button">, "children"> & {
  label: string;
  artwork: ReactNode;
  description?: string;
  indicator?: ReactNode;
};

/** One selectable sample for a layout, template or type specimen. */
export default function DesignChoice({ label, artwork, description, indicator, className = "", ...props }: Props) {
  return <Button variant="text" className={`design-choice ${className}`.trim()} aria-label={label} {...props}>
    {artwork}
    <span>
      <strong>{label}</strong>
      {description && <small>{description}</small>}
    </span>
    {indicator}
  </Button>;
}
