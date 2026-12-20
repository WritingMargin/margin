import StudioGroups, { partName } from "./StudioGroups";
import { useState } from "react";
import { canHide, partsFor, type StudioPart } from "../../shared/studio-components";
import type { Studio, StudioNode } from "../../shared/design-studio";
import Accordion from "../Accordion";
import SelectField from "./SelectField";
import { Toggle } from "./controls";

type Props = { node: StudioNode; studio: Studio; change: (patch: Partial<StudioNode>) => void };
export function NativeParts({ node, studio, change }: Props) {
  const [selection, select] = useState<StudioPart>();
  const options = partsFor(node.kind);
  if (!options.length) return null;
  const part = selection && options.includes(selection) ? selection : options[0];
  const hidden = node.hiddenParts ?? [];
  const styles = Object.keys(studio.styles ?? {});
  function setVisible(value: boolean) {
    const next = value ? hidden.filter(key => key !== part) : [...hidden, part];
    change({ hiddenParts: next.length ? next : undefined });
  }
  return <>
    <StudioGroups node={node} studio={studio} change={change} />
    <Accordion title="Component parts">
    <div className="studio-fields">
      <SelectField label="Part" options={options} value={part} format={partName} onChange={select} />
      {canHide(part) && <Toggle label={"Show " + partName(part).toLowerCase()} value={!hidden.includes(part)} onChange={setVisible} />}
      <SelectField label="Part style" value={node.parts?.[part] ?? ""} options={["", ...styles]} format={name => name || "Default"}
        onChange={name => change({ parts: { ...node.parts, [part]: name || undefined } })} />
      {!styles.length && <p>Create a shared style to apply it to individual parts.</p>}
    </div>
  </Accordion>
  </>;
}

type Reader = NonNullable<Studio["reader"]>;
export function GuideControls({ studio = { version: 1 }, save }: { studio?: Studio; save: (studio: Studio) => void }) {
  const reader = studio.reader ?? {};
  const update = (patch: Reader) => save({ ...studio, reader: { ...reader, ...patch } });
  return <fieldset className="page-layout-controls"><legend>Guide companion</legend>
    <SelectField label="Initial view" value={reader.guideStart ?? "open"} options={["open", "collapsed"]}
      format={key => key === "open" ? "Expanded" : "Collapsed"} onChange={guideStart => update({ guideStart })} />
    <SelectField label="Position" value={reader.guidePosition ?? "right"} options={["left", "right"]}
      format={key => key === "left" ? "Bottom left" : "Bottom right"} onChange={guidePosition => update({ guidePosition })} />
  </fieldset>;
}
