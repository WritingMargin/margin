import InnerTabs, { type InnerTab } from "../components/InnerTabs";
import { Button } from "../components/Button";
import type { DesignerController } from "./useDesigner";
import DesignJSONEditor from "./DesignJSONEditor";
import "./design-config.css";

type Mode = DesignerController["config"]["mode"];

export function activeMode({ section, config }: DesignerController): Mode {
  if (section === "comments" && config.mode !== "json") return "controls";
  if (section === "footer" && config.mode === "templates") return "controls";
  return config.mode;
}

export function DesignMode({ state }: { state: DesignerController }) {
  const { config, section } = state;
  const mode = activeMode(state);
  const tabs: InnerTab<Mode>[] = [];
  if (section !== "comments") tabs.push({ value: "layout", label: "Layout" });
  tabs.push({ value: "controls", label: "Customize" });
  if (section !== "comments" && section !== "footer") tabs.push({ value: "templates", label: "Templates" });
  tabs.push({ value: "json", label: "JSON" });
  return <InnerTabs
    label="Configuration mode"
    idPrefix="designer-tab"
    numbered={false}
    panelId={() => "design-controls-panel"}
    value={mode}
    onChange={config.setMode}
    tabs={tabs.map(tab => ({ ...tab, disabled: state.busy && tab.value !== mode }))}
  />;
}

export default function DesignConfig({ state }: { state: DesignerController }) {
  const { config, saving } = state;
  return <div className="design-config">
    <p id="design-json-help">Expand a section to edit it. Preview your changes before switching tools.</p>
    <DesignJSONEditor value={config.text} onChange={config.edit} disabled={saving} invalid={!!config.error} />
    {config.pending && <div className="proof-json-actions">
      <p id="design-json-status" role="status" className={config.error ? "error-box" : "muted"}>{config.error || "Valid JSON. Ready to preview."}</p>
      <div className="design-config-actions">
        <Button disabled={saving} onClick={config.discard}>Discard JSON edits</Button>
        <Button variant="primary" disabled={!!config.error || saving} onClick={config.apply}>Preview changes</Button>
      </div>
    </div>}
  </div>;
}
