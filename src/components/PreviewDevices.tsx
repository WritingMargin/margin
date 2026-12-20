import { Monitor, Smartphone } from "lucide-react";
import { IconButton } from "./Button";
import "./preview-devices.css";

export type PreviewDevice = "desktop" | "mobile";

type Props = {
  value: PreviewDevice;
  onChange: (value: PreviewDevice) => void;
};

export default function PreviewDevices({ value, onChange }: Props) {
  return (
    <div className="preview-devices" role="group" aria-label="Preview screen size">
      <IconButton label="Desktop preview" aria-pressed={value === "desktop"} onClick={() => onChange("desktop")}>
        <Monitor size={17} />
      </IconButton>
      <IconButton label="Mobile preview" aria-pressed={value === "mobile"} onClick={() => onChange("mobile")}>
        <Smartphone size={17} />
      </IconButton>
    </div>
  );
}
