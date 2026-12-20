import type { ComponentPropsWithRef } from "react";

type NativeButton = ComponentPropsWithRef<"button">;

export function Button({
  variant = "secondary",
  className = "",
  type = "button",
  ...props
}: NativeButton & { variant?: "primary" | "secondary" | "text" }) {
  const style = { primary: "button primary", secondary: "button", text: "text-link" }[variant];
  return <button {...props} type={type} className={`${style} ${className}`.trim()} />;
}

export function IconButton({
  label,
  title = label,
  className = "",
  type = "button",
  ...props
}: Omit<NativeButton, "aria-label"> & { label: string }) {
  return (
    <button {...props} type={type} title={title} aria-label={label}
      className={`icon-button ${className}`.trim()} />
  );
}
