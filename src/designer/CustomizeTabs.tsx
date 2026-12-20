import { useState, type ReactNode } from "react";
import Select from "../components/Select";

export default function CustomizeTabs({ layout, content, style }: { layout: ReactNode; content: ReactNode; style: ReactNode }) {
  const [active, setActive] = useState("layout");
  return <div className="customize-sections">
    <Select aria-label="Customize settings" value={active} onChange={event => setActive(event.target.value)}>
      <option value="layout">Page settings</option>
      <option value="content">Content</option>
      <option value="style">Colors &amp; type</option>
    </Select>
    <div hidden={active !== "layout"}>{layout}</div>
    <div hidden={active !== "content"}>{content}</div>
    <div hidden={active !== "style"}>{style}</div>
  </div>;
}
